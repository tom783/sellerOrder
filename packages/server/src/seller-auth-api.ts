import { sql, type Kysely } from "kysely";
import type { Database } from "@sellerorder/db";
import { OwnerSessions, ownerCredential, tokenHash } from "./auth.ts";
import { sessionCookie, sessionCsrf, serializeSessionCookie, expireSessionCookie } from "./auth-cookies.ts";
import { Commands, idempotencyKey, requestFingerprint } from "./commands.ts";
import { signupConsentSchema, reconsentSchema, type ConsentManifest, type SignupConsent } from "./consent-manifest.ts";
import { ConsentRepository } from "./consent-repository.ts";
import { ApiError, jsonResponse, problemResponse, requestId } from "./problem.ts";
import { inTenant, writeTransaction } from "./transaction.ts";
import { bodyLimits, readJsonBody } from "./request-body.ts";
import { withWriteDeadline } from "./request-deadline.ts";
import { readTransaction, withReadDeadline } from "./read-deadline.ts";

export class SellerAuthApi {
  readonly db: Kysely<Database>;
  readonly manifest: ConsentManifest;
  readonly sessions: OwnerSessions;
  readonly consents: ConsentRepository;
  readonly commands: Commands;
  constructor(db: Kysely<Database>, manifest: ConsentManifest,
    sessions = new OwnerSessions(manifest.digest), consents = new ConsentRepository(), commands = new Commands()) {
    this.db = db; this.manifest = manifest; this.sessions = sessions; this.consents = consents; this.commands = commands;
  }

  async getConsentDocuments(request: Request): Promise<Response> {
    const traceId = requestId();
    try {
      return await withReadDeadline(request, async deadline => {
        const signup = sessionCookie(request, "signup"), reconsent = sessionCookie(request, "reconsent");
        if ((!signup && !reconsent) || (signup && reconsent)) throw new ApiError("CONSENT_SESSION_INVALID");
        const proof = signup ?? reconsent!;
        const body = await readTransaction(this.db, deadline, undefined, async tx => {
          const session = await this.consents.identify(tx, proof, this.manifest, signup ? "signup" : "reconsent");
          if (session.session_kind !== (signup ? "signup" : "reconsent")) throw new ApiError("CONSENT_SESSION_INVALID");
          await this.consents.documents(tx, session);
          const csrfToken = sessionCsrf(proof.token);
          if (tokenHash(csrfToken) !== session.csrf_secret_hash) throw new ApiError("TEMPORARILY_UNAVAILABLE");
          return { purpose: session.session_kind, documents: this.manifest.documents, csrfToken, expiresAt: session.expires_at.toISOString() };
        });
        return jsonResponse(body, traceId, 200, { "referrer-policy": "no-referrer" });
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async submitSignupConsents(request: Request): Promise<Response> {
    return this.submitConsents(request, "signup");
  }
  async submitReconsents(request: Request): Promise<Response> {
    return this.submitConsents(request, "reconsent");
  }
  private async submitConsents(request: Request, purpose: "signup" | "reconsent"): Promise<Response> {
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const owner = sessionCookie(request, "owner"), restricted = owner ? undefined : sessionCookie(request, purpose);
        const proof = owner ?? restricted;
        if (!proof) throw new ApiError(purpose === "signup" ? "SIGNUP_SESSION_INVALID" : "CONSENT_SESSION_INVALID");
        const key = idempotencyKey(request);
        const parsed = (purpose === "signup" ? signupConsentSchema : reconsentSchema).safeParse(await readJsonBody(request, { ...bodyLimits, signal: deadline.signal }));
        if (!parsed.success) throw new ApiError("VALIDATION_FAILED");
        const digest = requestFingerprint({ target: purpose === "signup" ? "/v1/auth/signup/consents" : "/v1/auth/reconsents", query: null, input: parsed.data, initialRevision: null, uploadIds: [] });
        const result = await writeTransaction(this.db, deadline, async tx => {
          const session = await this.consents.identify(tx, proof, this.manifest, owner ? "owner" : purpose);
          const headers = new Headers(request.headers);
          // A source proof cannot silently use an owner CSRF header or vice versa.
          headers.set("x-csrf-token", request.headers.get(owner ? "x-csrf-token" : purpose === "signup" ? "x-signup-csrf-token" : "x-reconsent-csrf-token") ?? "");
          this.sessions.verifyWrite(new Request(request.url, { method: request.method, headers }), session.csrf_secret_hash);
          return purpose === "signup" ? this.consents.signup(tx, session, key, digest, parsed.data as SignupConsent, this.manifest)
            : this.consents.reconsent(tx, session, key, digest, parsed.data, this.manifest);
        });
        if ("error" in result) {
          const response = problemResponse(result.error, traceId);
          response.headers.set("idempotency-replayed", String(result.replayed));
          return response;
        }
        if (result.replayed) return jsonResponse({ state: "succeeded", nextAction: result.nextAction }, traceId, 200,
          { "idempotency-replayed": "true", "referrer-policy": "no-referrer" });
        return new Response(null, { status: 204, headers: { "cache-control": "no-store", "x-request-id": traceId,
          "referrer-policy": "no-referrer", "idempotency-replayed": "false",
          "set-cookie": serializeSessionCookie("owner", result.token, result.expiresAt) } });
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async getSession(request: Request): Promise<Response> {
    const traceId = requestId();
    try {
      return await withReadDeadline(request, async deadline => {
        const credential = ownerCredential(request);
        const body = await readTransaction(this.db, deadline, undefined, async tx => {
          await sql`select set_config('app.consent_manifest_digest', ${this.manifest.digest}, true)`.execute(tx);
          const principal = await this.sessions.authenticate(tx, credential, "read");
          const proof = sessionCookie(request, "owner")!;
          const csrfToken = sessionCsrf(proof.token);
          if (tokenHash(csrfToken) !== principal.csrfHash) throw new ApiError("TEMPORARILY_UNAVAILABLE");
          const now = (await sql<{ now: Date }>`select clock_timestamp() now`.execute(tx)).rows[0]!.now;
          return { sellerId: principal.sellerId, principalId: principal.actor.id, role: "대표", csrfToken, serverTime: now.toISOString() };
        });
        return jsonResponse(body, traceId);
      });
    } catch (error) { return problemResponse(error, traceId); }
  }

  async logoutSeller(request: Request): Promise<Response> {
    const traceId = requestId();
    try {
      return await withWriteDeadline(request, async deadline => {
        const credential = ownerCredential(request), key = idempotencyKey(request);
        await writeTransaction(this.db, deadline, async tx => {
          await sql`select set_config('app.consent_manifest_digest', ${this.manifest.digest}, true)`.execute(tx);
          const principal = await this.sessions.authenticate(tx, credential);
          this.sessions.verifyWrite(request, principal.csrfHash);
          const session = await tx.selectFrom("seller_sessions").select("id")
            .where("token_hash", "=", tokenHash(sessionCookie(request, "owner")!.token)).executeTakeFirstOrThrow();
          await inTenant(tx, principal.sellerId, principal.actor, context => this.commands.execute(context, {
            operationId: "logoutSeller", key,
            digest: requestFingerprint({ target: "/v1/auth/logout", query: null, input: { sessionId: session.id }, initialRevision: null, uploadIds: [] }),
          }, async () => {
            await sql`set local role sellerorder_auth`.execute(tx);
            await sql`select so_logout_owner_session(${session.id}::uuid)`.execute(tx);
            await sql`set local role sellerorder_app`.execute(tx);
            return { httpStatus: 204, state: "succeeded", resourceId: null, jobIds: [], errors: [] };
          }));
        });
        return new Response(null, { status: 204, headers: { "cache-control": "no-store", "x-request-id": traceId,
          "referrer-policy": "no-referrer", "set-cookie": expireSessionCookie("owner") } });
      });
    } catch (error) { return problemResponse(error, traceId); }
  }
}

export async function routeSellerAuth(request: Request, api: () => SellerAuthApi): Promise<Response | undefined> {
  const path = new URL(request.url).pathname;
  try {
    if (request.method === "GET" && path === "/v1/session") return await api().getSession(request);
    if (request.method === "GET" && path === "/v1/auth/consents") return await api().getConsentDocuments(request);
    if (request.method === "POST" && path === "/v1/auth/signup/consents") return await api().submitSignupConsents(request);
    if (request.method === "POST" && path === "/v1/auth/reconsents") return await api().submitReconsents(request);
    if (request.method === "POST" && path === "/v1/auth/logout") return await api().logoutSeller(request);
  } catch (error) { return problemResponse(error); }
}
