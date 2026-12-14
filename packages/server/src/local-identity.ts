import { createHash, randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import type { Database } from "@sellerorder/db";
import { authAccessError, tokenHash } from "./auth.ts";
import { newSessionToken, sessionCsrf } from "./auth-cookies.ts";
import type { ConsentManifest } from "./consent-manifest.ts";
import type { LocalLoginService, VerifiedLocalSession } from "./local-test-login.ts";
import { limitTransaction } from "./transaction.ts";
import { ApiError } from "./problem.ts";

const provider = "local-test:auth-1";
export function localTestUserId(label: string): string {
  if (!/^[a-z0-9_-]{1,32}$/.test(label)) throw new ApiError("VALIDATION_FAILED");
  // Custom UUID namespace: server-selected and stable across restarts; never a Kakao sub.
  const bytes = createHash("sha256").update(`${provider}:sellerorder:${label}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 15) | 128; bytes[8] = (bytes[8]! & 63) | 128;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Only the identity verification source differs from OIDC; all later access uses G11. */
export class LocalIdentityLogin implements LocalLoginService {
  readonly db: Kysely<Database>;
  readonly manifest: ConsentManifest;
  constructor(db: Kysely<Database>, manifest: ConsentManifest) { this.db = db; this.manifest = manifest; }
  async login(label: string): Promise<VerifiedLocalSession> {
    const userId = localTestUserId(label), subject = `${provider}:${userId}`;
    const run = () => this.db.transaction().execute(async tx => {
      await limitTransaction(tx);
      await sql`set local role sellerorder_auth`.execute(tx);
      await sql`select set_config('app.user_id',${userId},true),set_config('app.consent_manifest_digest',${this.manifest.digest},true)`.execute(tx);
      let user = await tx.selectFrom("users").selectAll().where("id", "=", userId).forUpdate().executeTakeFirst();
      if (!user) {
        await tx.insertInto("users").values({ id: userId, auth_subject: subject, display_name: `시험 계정 ${label}` }).execute();
        user = await tx.selectFrom("users").selectAll().where("id", "=", userId).forUpdate().executeTakeFirstOrThrow();
      }
      if (user.auth_subject !== subject) throw new Error("시험용 신원 namespace 불일치");
      if (!user.current_kakao_connection_id) {
        const connection = randomUUID();
        await tx.insertInto("kakao_connections").values({ id: connection, user_id: userId, provider_app_ref: provider, generation: "1", state: "linked", linked_at: sql<Date>`clock_timestamp()` }).execute();
        await tx.updateTable("users").set({ current_kakao_connection_id: connection }).where("id", "=", userId).execute();
        user.current_kakao_connection_id = connection;
      }
      const connection = await tx.selectFrom("kakao_connections").selectAll().where("user_id", "=", userId).where("id", "=", user.current_kakao_connection_id).forUpdate().executeTakeFirstOrThrow();
      if (connection.provider_app_ref !== provider) throw new Error("시험용 연결 namespace 불일치");
      await sql`select so_lock_consent_fence(${this.manifest.digest})`.execute(tx);
      const seller = await tx.selectFrom("sellers").select("id").where("owner_user_id", "=", userId).executeTakeFirst();
      if (Boolean(user.signup_completed_at) !== Boolean(seller)) throw new Error("기존 가입과 판매자 근거 불일치");
      const latest = await tx.selectFrom("user_consent_events").select(["consent_kind", "policy_version", "action"])
        .where("user_id", "=", userId).where("consent_kind", "in", ["terms", "privacy_processing"])
        .distinctOn("consent_kind").orderBy("consent_kind").orderBy("sequence", "desc").execute();
      const agreed = latest.length === 2 && latest.every(event => event.action === "agree" && event.policy_version ===
        (event.consent_kind === "terms" ? this.manifest.documents.terms.version : this.manifest.documents.privacyPolicy.version));
      const kind = !seller ? "signup" : agreed ? "owner" : "reconsent";
      const verificationId = randomUUID(), sessionId = randomUUID(), token = newSessionToken(userId);
      // The verification trigger locks the local gate after the already-locked current connection.
      await sql`insert into local_identity_verifications(id,user_id,provider_app_ref,auth_subject,connection_id,connection_generation,result_session_id)
        values(${verificationId}::uuid,${userId}::uuid,${provider},${subject},${connection.id}::uuid,${connection.generation}::bigint,${sessionId}::uuid)`.execute(tx);
      // Preserve the DB's microseconds and the exact verification cause; no Date round trip.
      const result = await sql<{ expires_at: Date }>`insert into seller_sessions(id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,issued_at,expires_at,local_identity_verification_id)
        select ${sessionId}::uuid,user_id,${seller?.id ?? null}::uuid,${kind},${tokenHash(token)},${tokenHash(sessionCsrf(token))},
          verified_at,verified_at+${kind === "owner" ? "12 hours" : "15 minutes"}::interval,id
        from local_identity_verifications where id=${verificationId}::uuid and user_id=${userId}::uuid returning expires_at`.execute(tx);
      if (result.rows.length !== 1) throw new Error("확인 사건의 결과 세션이 없습니다.");
      return { kind, token, expiresAt: result.rows[0]!.expires_at } satisfies VerifiedLocalSession;
    });
    try { return await run(); }
    catch (error) {
      // A concurrent first login rolls back, then resolves the same stable user selector.
      const failure = error as { code?: string; constraint?: string };
      if (failure.code === "23505" && ["users_pkey", "users_auth_subject_key"].includes(failure.constraint ?? "")) return run();
      throw authAccessError(error);
    }
  }
}
