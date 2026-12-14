import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { fixture } from "./pg-fixture.ts";
import { ConsentManifest } from "../src/consent-manifest.ts";
import { newSessionToken, sessionCsrf } from "../src/auth-cookies.ts";
import { tokenHash } from "../src/auth.ts";

export function syntheticManifest(version = "local-test-consent-v1") {
  return new ConsentManifest(`local-test:${version}`, {
    terms: { version: `${version}:terms`, content: "로컬 합성 시험용 이용약관입니다. 실제 약관이 아닙니다.", required: true },
    privacyPolicy: { version: `${version}:privacy`, content: "로컬 합성 시험용 개인정보 처리 안내입니다. 실제 방침이 아닙니다.", required: true },
    productUpdates: { version: `${version}:news`, content: "로컬 합성 시험용 선택 소식 안내입니다.", required: false },
  });
}

export async function authFixture() {
  const pg = await fixture();
  const manifest = syntheticManifest();
  async function activate(snapshot: ConsentManifest) {
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT so_activate_consent_snapshot($1,$2,$3,$4,$5,$6,$7,$8)", [snapshot.revision, snapshot.digest,
        snapshot.documents.terms.version, snapshot.documents.privacyPolicy.version, snapshot.documents.productUpdates.version,
        snapshot.digests.terms, snapshot.digests.privacyPolicy, snapshot.digests.productUpdates]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  }
  await activate(manifest);

  // Existing OIDC test source only: this is not the local-test login implementation.
  // AUTH-1's real local identity source is connected after T277-44 is merged.
  async function signupSource() {
    const userId = randomUUID(), connectionId = randomUUID(), transactionId = randomUUID(), sessionId = randomUUID();
    const token = newSessionToken(userId), csrf = sessionCsrf(token);
    await pg.db.transaction().execute(async tx => {
      await sql`set local role sellerorder_auth`.execute(tx);
      await sql`select set_config('app.user_id',${userId},true),set_config('app.consent_manifest_digest',${manifest.digest},true),
        set_config('app.oidc_state_hash',${tokenHash(transactionId)},true),set_config('app.oidc_cookie_hash',${tokenHash(sessionId)},true)`.execute(tx);
      await tx.insertInto("users").values({ id: userId, auth_subject: `fixture-oidc:${userId}`, display_name: "합성 가입 시험" }).execute();
      const now = (await sql<{ now: Date }>`select clock_timestamp() now`.execute(tx)).rows[0]!.now;
      await tx.insertInto("kakao_connections").values({ id: connectionId, user_id: userId, provider_app_ref: "fixture-oidc", generation: "1", state: "linked", linked_at: now }).execute();
      await tx.updateTable("users").set({ current_kakao_connection_id: connectionId }).where("id", "=", userId).execute();
      await tx.insertInto("oidc_login_transactions").values({ id: transactionId, provider_app_ref: "fixture-oidc", state_hash: tokenHash(transactionId), nonce_hash: tokenHash(randomUUID()),
        login_cookie_hash: tokenHash(sessionId), issued_at: now, expires_at: new Date(now.getTime() + 10 * 60_000), state: "pending" }).execute();
      await tx.updateTable("oidc_login_transactions").set({ state: "exchanging", consumed_at: now, verified_user_id: userId }).where("id", "=", transactionId).execute();
      await tx.insertInto("seller_sessions").values({ id: sessionId, user_id: userId, session_kind: "signup", token_hash: tokenHash(token), csrf_secret_hash: tokenHash(csrf),
        issued_at: now, expires_at: new Date(now.getTime() + 15 * 60_000), login_transaction_id: transactionId }).execute();
      await tx.updateTable("oidc_login_transactions").set({ state: "completed", result_session_id: sessionId }).where("id", "=", transactionId).execute();
    });
    return { userId, sessionId, token, csrf };
  }
  async function reconsentSource(userId: string, snapshot: ConsentManifest) {
    const transactionId = randomUUID(), sessionId = randomUUID(), token = newSessionToken(userId), csrf = sessionCsrf(token);
    await pg.db.transaction().execute(async tx => {
      await sql`set local role sellerorder_auth`.execute(tx);
      await sql`select set_config('app.user_id',${userId},true),set_config('app.consent_manifest_digest',${snapshot.digest},true),
        set_config('app.oidc_state_hash',${tokenHash(transactionId)},true),set_config('app.oidc_cookie_hash',${tokenHash(sessionId)},true)`.execute(tx);
      const seller = await tx.selectFrom("sellers").select("id").where("owner_user_id", "=", userId).executeTakeFirstOrThrow();
      const now = (await sql<{ now: Date }>`select clock_timestamp() now`.execute(tx)).rows[0]!.now;
      await tx.insertInto("oidc_login_transactions").values({ id: transactionId, provider_app_ref: "fixture-oidc", state_hash: tokenHash(transactionId), nonce_hash: tokenHash(randomUUID()),
        login_cookie_hash: tokenHash(sessionId), issued_at: now, expires_at: new Date(now.getTime() + 10 * 60_000), state: "pending" }).execute();
      await tx.updateTable("oidc_login_transactions").set({ state: "exchanging", consumed_at: now, verified_user_id: userId }).where("id", "=", transactionId).execute();
      await tx.insertInto("seller_sessions").values({ id: sessionId, user_id: userId, seller_id: seller.id, session_kind: "reconsent", token_hash: tokenHash(token), csrf_secret_hash: tokenHash(csrf),
        issued_at: now, expires_at: new Date(now.getTime() + 15 * 60_000), login_transaction_id: transactionId }).execute();
      await tx.updateTable("oidc_login_transactions").set({ state: "completed", result_session_id: sessionId }).where("id", "=", transactionId).execute();
    });
    return { userId, sessionId, token, csrf };
  }
  return { ...pg, manifest, activate, signupSource, reconsentSource };
}
