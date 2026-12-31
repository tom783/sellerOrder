import { randomUUID } from "node:crypto";
import { sql, type Kysely, type RawBuilder, type Transaction } from "kysely";
import type { Database } from "@sellerorder/db";
import { authAccessError, tokenHash } from "./auth.ts";
import { newSessionToken, sessionCsrf, type IssuedSession } from "./auth-cookies.ts";
import type { ConsentManifest } from "./consent-manifest.ts";
import { writeTransaction } from "./transaction.ts";
import { withWriteDeadline, type RequestDeadline } from "./request-deadline.ts";

/** Server-verified facts, never accepted from an HTTP request body. */
export interface VerifiedIdentity { userId: string; subject: string; providerAppRef: string; displayName: string }
export interface IdentitySessionSource {
  create(tx: Transaction<Database>, identity: VerifiedIdentity, connection: { id: string; generation: string }, target: string): Promise<{
    id: string; column: "local_identity_verification_id" | "login_transaction_id"; timestamp: RawBuilder<Date>;
  }>;
  complete?(tx: Transaction<Database>, target: string): Promise<void>;
}

/** Shared first-login policy and issuance for every verified identity adapter. */
export class VerifiedIdentitySessions {
  readonly db: Kysely<Database>;
  readonly manifest: ConsentManifest;
  constructor(db: Kysely<Database>, manifest: ConsentManifest) { this.db = db; this.manifest = manifest; }
  async login(identity: VerifiedIdentity, source: IdentitySessionSource, deadline?: RequestDeadline): Promise<IssuedSession> {
    const issue = async (deadline: RequestDeadline) => {
      const run = () => writeTransaction(this.db, deadline, async tx => {
        await sql`set local role sellerorder_auth`.execute(tx);
        await sql`select set_config('app.user_id',${identity.userId},true),set_config('app.consent_manifest_digest',${this.manifest.digest},true)`.execute(tx);
        let user = await tx.selectFrom("users").selectAll().where("id", "=", identity.userId).forNoKeyUpdate().executeTakeFirst();
        if (!user) {
          await tx.insertInto("users").values({ id: identity.userId, auth_subject: identity.subject, display_name: identity.displayName }).execute();
          user = await tx.selectFrom("users").selectAll().where("id", "=", identity.userId).forNoKeyUpdate().executeTakeFirstOrThrow();
        }
        if (user.auth_subject !== identity.subject) throw new Error("검증 신원 namespace 불일치");
        if (!user.current_kakao_connection_id) {
          const connection = randomUUID();
          await tx.insertInto("kakao_connections").values({ id: connection, user_id: identity.userId, provider_app_ref: identity.providerAppRef,
            generation: "1", state: "linked", linked_at: sql<Date>`clock_timestamp()` }).execute();
          await tx.updateTable("users").set({ current_kakao_connection_id: connection }).where("id", "=", identity.userId).execute();
          user.current_kakao_connection_id = connection;
        }
        const connection = await tx.selectFrom("kakao_connections").selectAll().where("user_id", "=", identity.userId)
          .where("id", "=", user.current_kakao_connection_id).forUpdate().executeTakeFirstOrThrow();
        if (connection.provider_app_ref !== identity.providerAppRef) throw new Error("검증 연결 namespace 불일치");
        await sql`select so_lock_consent_fence(${this.manifest.digest})`.execute(tx);
        const seller = await tx.selectFrom("sellers").select("id").where("owner_user_id", "=", identity.userId).executeTakeFirst();
        if (Boolean(user.signup_completed_at) !== Boolean(seller)) throw new Error("기존 가입과 판매자 근거 불일치");
        const latest = await tx.selectFrom("user_consent_events").select(["consent_kind", "policy_version", "action"])
          .where("user_id", "=", identity.userId).where("consent_kind", "in", ["terms", "privacy_processing"])
          .distinctOn("consent_kind").orderBy("consent_kind").orderBy("sequence", "desc").execute();
        const agreed = latest.length === 2 && latest.every(event => event.action === "agree" && event.policy_version ===
          (event.consent_kind === "terms" ? this.manifest.documents.terms.version : this.manifest.documents.privacyPolicy.version));
        const kind = !seller ? "signup" : agreed ? "owner" : "reconsent";
        const sessionId = randomUUID(), token = newSessionToken(identity.userId);
        const verified = await source.create(tx, identity, connection, sessionId);
        // Materialize one source timestamp so even a volatile DB clock is evaluated once.
        const result = await sql<{ expires_at: Date }>`with issued as materialized (select ${verified.timestamp} as stamp)
          insert into seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,${sql.id(verified.column)})
          select ${sessionId}::uuid,${identity.userId}::uuid,${seller?.id ?? null}::uuid,${kind},${tokenHash(token)},${tokenHash(sessionCsrf(token))},
            stamp,stamp+${kind === "owner" ? "12 hours" : "15 minutes"}::interval,${verified.id}::uuid from issued returning expires_at`.execute(tx);
        if (result.rows.length !== 1) throw new Error("확인 사건의 결과 세션이 없습니다.");
        await source.complete?.(tx, sessionId);
        return { kind, token, expiresAt: result.rows[0]!.expires_at } satisfies IssuedSession;
      });
      try { return await run(); }
      catch (error) {
        const failure = error as { code?: string; constraint?: string };
        if (failure.code === "23505" && ["users_pkey", "users_auth_subject_key"].includes(failure.constraint ?? "")) return run();
        throw authAccessError(error);
      }
    };
    return deadline ? issue(deadline) : withWriteDeadline(undefined, issue);
  }
}
