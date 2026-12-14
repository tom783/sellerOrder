import { randomUUID } from "node:crypto";
import { sql, type Selectable, type Transaction } from "kysely";
import type { Database, SellerSessionsTable } from "@sellerorder/db";
import { authAccessError, tokenHash } from "./auth.ts";
import { newSessionToken, sessionCsrf, type SessionKind } from "./auth-cookies.ts";
import type { ConsentManifest, SignupConsent, Reconsent } from "./consent-manifest.ts";
import { ApiError } from "./problem.ts";

export type AuthSession = Selectable<SellerSessionsTable>;
export interface ConsentProof { userId: string; token: string }
export type SignupResult = { replayed: false; token: string; expiresAt: Date }
  | { replayed: true; nextAction: "useCurrentSession" | "loginRequired" }
  | { replayed: boolean; error: ApiError };

function authFailure(error: unknown, fallback: "SIGNUP_SESSION_INVALID" | "CONSENT_SESSION_INVALID" = "SIGNUP_SESSION_INVALID"): never {
  const failure = error as { code?: string; message?: string };
  const mapped = authAccessError(error);
  if (mapped instanceof ApiError) throw mapped.code === "UNAUTHENTICATED" ? new ApiError(fallback) : mapped;
  if (failure.code === "42501") {
    if (["so_confirm_consent_receipt: proof/현재 권한 무효", "so_confirm_consent_receipt: 잠금 후 proof TTL 무효"].includes(failure.message ?? "")) throw new ApiError(fallback);
    if (["so_confirm_consent_receipt: 현재 owner 재동의 필요", "so_confirm_consent_receipt: 성공 재확인의 현재 필수판 불충족"].includes(failure.message ?? "")) throw new ApiError("RECONSENT_REQUIRED");
    if (failure.message === "so_confirm_consent_receipt: 기존 동일 source 접수만 확인 가능") throw new ApiError("CONSENT_REPLAY_ONLY");
  }
  if (failure.code === "23514" && failure.message === "so_confirm_consent_receipt: 동일 키 digest 불일치") throw new ApiError("IDEMPOTENCY_KEY_REUSED");
  throw mapped;
}

/** All methods run on one request transaction and the constrained auth role. */
export class ConsentRepository {
  async identify(tx: Transaction<Database>, proof: ConsentProof, manifest: ConsentManifest, kind: SessionKind = "signup"): Promise<AuthSession> {
    await sql`set local role sellerorder_auth`.execute(tx);
    await sql`select set_config('app.user_id', ${proof.userId}, true),set_config('app.consent_manifest_digest', ${manifest.digest}, true)`.execute(tx);
    // This serializes same-user submissions before reading receipts; connection/session/fence follow.
    await tx.selectFrom("users").select("id").where("id", "=", proof.userId).forUpdate().executeTakeFirst();
    const session = await tx.selectFrom("seller_sessions").selectAll().where("user_id", "=", proof.userId)
      .where("token_hash", "=", tokenHash(proof.token)).where("session_kind", "=", kind).where("revoked_at", "is", null)
      .where("issued_at", "<=", sql<Date>`clock_timestamp()`).where("expires_at", ">", sql<Date>`clock_timestamp()`).executeTakeFirst();
    if (!session) throw new ApiError(kind === "owner" ? "UNAUTHENTICATED" : kind === "signup" ? "SIGNUP_SESSION_INVALID" : "CONSENT_SESSION_INVALID");
    return session;
  }

  async documents(tx: Transaction<Database>, session: AuthSession): Promise<void> {
    try { await sql`select so_assert_auth_access(${session.id}::uuid,'documents')`.execute(tx); }
    catch (error) { authFailure(error, session.session_kind === "reconsent" ? "CONSENT_SESSION_INVALID" : "SIGNUP_SESSION_INVALID"); }
  }

  async signup(tx: Transaction<Database>, session: AuthSession, key: string, digest: string, input: SignupConsent, manifest: ConsentManifest): Promise<SignupResult> {
    return this.submit(tx, session, key, digest, input, manifest, "signup");
  }
  async reconsent(tx: Transaction<Database>, session: AuthSession, key: string, digest: string, input: Reconsent, manifest: ConsentManifest): Promise<SignupResult> {
    return this.submit(tx, session, key, digest, input, manifest, "reconsent");
  }
  private async submit(tx: Transaction<Database>, session: AuthSession, key: string, digest: string, input: Reconsent & Partial<SignupConsent>, manifest: ConsentManifest, purpose: "signup" | "reconsent"): Promise<SignupResult> {
    const table = purpose === "signup" ? "signup_command_receipts" : "reconsent_command_receipts";
    const operation = purpose === "signup" ? "submitSignupConsents" : "submitReconsents";
    const receipt = await tx.selectFrom(table).select("id").where("user_id", "=", session.user_id)
      .where("operation_kind", "=", operation).where("idempotency_key", "=", key).executeTakeFirst();
    if (receipt) {
      if (session.session_kind !== purpose && session.session_kind !== "owner") throw new ApiError("CONSENT_REPLAY_ONLY");
      let confirmation;
      try {
        confirmation = (await sql<{ state: string; result_code: string | null; auth_action: "useCurrentSession" | "loginRequired" }>`
          select * from so_confirm_consent_receipt(${session.id}::uuid,${purpose},${key}::uuid,${digest})`.execute(tx)).rows[0];
      } catch (error) { authFailure(error, purpose === "signup" ? "SIGNUP_SESSION_INVALID" : "CONSENT_SESSION_INVALID"); }
      if (!confirmation) throw new ApiError("CONSENT_REPLAY_ONLY");
      if (confirmation.state === "processing") return { replayed: true, error: new ApiError("CONSENT_SUBMISSION_PENDING") };
      if (confirmation.state === "rejected") return { replayed: true, error: new ApiError(confirmation.result_code === "CONSENT_VERSION_CONFLICT" ? "CONSENT_VERSION_CONFLICT" : purpose === "signup" ? "SIGNUP_CONSENT_REQUIRED" : "RECONSENT_CONSENT_REQUIRED") };
      return { replayed: true, nextAction: confirmation.auth_action };
    }
    if (session.session_kind !== purpose || session.replaced_at !== null) throw new ApiError("CONSENT_REPLAY_ONLY");
    await this.documents(tx, session);
    const receivedAt = (await sql<{ now: Date }>`select clock_timestamp() now`.execute(tx)).rows[0]!.now;
    const receiptId = randomUUID();
    const receiptValues = {
      id: receiptId, user_id: session.user_id, idempotency_key: key, request_digest: digest,
      terms_version: input.termsVersion, terms_accepted: input.termsAccepted,
      privacy_policy_version: input.privacyPolicyVersion, privacy_policy_accepted: input.privacyPolicyAccepted,
      policy_snapshot_id: sql<string>`(select id from auth_consent_snapshots where manifest_digest=${manifest.digest})`,
      state: "processing" as const, received_at: receivedAt,
    };
    if (purpose === "signup") {
      await tx.insertInto("signup_command_receipts").values({ ...receiptValues, operation_kind: operation, source_signup_session_id: session.id,
        product_updates_notice_version: input.productUpdatesNoticeVersion!, product_updates_accepted: input.productUpdatesAccepted! }).execute();
    } else {
      if (!session.seller_id) throw new ApiError("CONSENT_SESSION_INVALID");
      await tx.insertInto("reconsent_command_receipts").values({ ...receiptValues, operation_kind: operation, seller_id: session.seller_id, source_reconsent_session_id: session.id }).execute();
    }
    const versionAccepted = input.termsVersion === manifest.documents.terms.version && input.privacyPolicyVersion === manifest.documents.privacyPolicy.version
      && (purpose === "reconsent" || input.productUpdatesNoticeVersion === manifest.documents.productUpdates.version);
    if (versionAccepted) {
      const last = await tx.selectFrom("user_consent_events").select("sequence").where("user_id", "=", session.user_id).orderBy("sequence", "desc").limit(1).executeTakeFirst();
      let sequence = BigInt(last?.sequence ?? "0");
      const events: ["terms" | "privacy_processing" | "feature_news", string, boolean][] = [["terms", input.termsVersion, input.termsAccepted], ["privacy_processing", input.privacyPolicyVersion, input.privacyPolicyAccepted]];
      if (purpose === "signup") events.push(["feature_news", input.productUpdatesNoticeVersion!, input.productUpdatesAccepted!]);
      for (const [kind, version, accepted] of events) {
        await tx.insertInto("user_consent_events").values({ user_id: session.user_id, sequence: String(++sequence),
          ...(purpose === "signup" ? { source_signup_receipt_id: receiptId } : { source_reconsent_receipt_id: receiptId }),
          consent_kind: kind, policy_version: version, action: accepted ? "agree" : "decline", occurred_at: receivedAt }).execute();
      }
    }
    if (!versionAccepted || !input.termsAccepted || !input.privacyPolicyAccepted) {
      const code = !versionAccepted ? "CONSENT_VERSION_CONFLICT" : purpose === "signup" ? "SIGNUP_CONSENT_REQUIRED" : "RECONSENT_CONSENT_REQUIRED";
      await tx.updateTable(table).set({ state: "rejected", result_code: code, http_status: versionAccepted ? 422 : 409, completed_at: receivedAt }).where("id", "=", receiptId).execute();
      return { replayed: false, error: new ApiError(code) };
    }
    const user = await tx.selectFrom("users").select("display_name").where("id", "=", session.user_id).executeTakeFirstOrThrow();
    const sellerId = purpose === "signup" ? randomUUID() : session.seller_id!, sessionId = randomUUID(), token = newSessionToken(session.user_id);
    const expiresAt = new Date(receivedAt.getTime() + 12 * 60 * 60 * 1000);
    if (purpose === "signup") {
      await tx.insertInto("sellers").values({ id: sellerId, owner_user_id: session.user_id, name: user.display_name, registered_at: receivedAt }).execute();
      await tx.updateTable("users").set({ signup_completed_at: receivedAt }).where("id", "=", session.user_id).execute();
    }
    await tx.insertInto("seller_sessions").values({ id: sessionId, user_id: session.user_id, seller_id: sellerId, session_kind: "owner",
      token_hash: tokenHash(token), csrf_secret_hash: tokenHash(sessionCsrf(token)), issued_at: receivedAt, expires_at: expiresAt,
      ...(purpose === "signup" ? { signup_receipt_id: receiptId } : { reconsent_receipt_id: receiptId }) }).execute();
    await tx.updateTable("seller_sessions").set({ replaced_at: receivedAt, replaced_by_session_id: sessionId }).where("id", "=", session.id).execute();
    await tx.updateTable(table).set({ state: "succeeded", http_status: 204,
      ...(purpose === "signup" ? { result_seller_id: sellerId } : {}), result_session_id: sessionId, completed_at: receivedAt }).where("id", "=", receiptId).execute();
    return { replayed: false, token, expiresAt };
  }
}
