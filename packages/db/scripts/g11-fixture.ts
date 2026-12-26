import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import { withUnit } from "./order-link-fixture.ts";
export const id = randomUUID;
export const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export type Policy = { id: string; manifest: string; terms: string; privacy: string; news: string; revision: string };
export type Subject = { user: string; seller: string | null; connection: string };
export type Context = Subject & { session: string; kind: "signup" | "reconsent" | "owner"; policy: Policy };
type Row = Record<string, unknown>;
export async function insert(db: pg.Client, table: string, given: Row) {
  const values = await withUnit(db, table, given);
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
export async function flush(db: pg.Client) { await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
export async function context(db: pg.Client, subject: Subject, policy: Policy, role = "sellerorder_auth") {
  assert(["sellerorder_owner", "sellerorder_auth", "sellerorder_app", "sellerorder_cleanup"].includes(role));
  await db.query(`SET LOCAL ROLE ${role}`);
  await db.query("SELECT set_config('app.user_id',$1,true),set_config('app.seller_id',$2,true),set_config('app.consent_manifest_digest',$3,true)", [subject.user, subject.seller ?? "", policy.manifest]);
}
export async function activate(db: pg.Client, revision: string, terms = revision, privacy = revision, news = revision): Promise<Policy> {
  await db.query("SET LOCAL ROLE sellerorder_owner");
  const manifest = digest({ revision, terms, privacy, news });
  const key = (await db.query("SELECT so_activate_consent_snapshot($1,$2,$3,$4,$5,$6,$7,$8) id", [revision, manifest, terms, privacy, news, digest(terms), digest(privacy), digest(news)])).rows[0].id as string;
  return { id: key, manifest, terms, privacy, news, revision };
}
// 과거 가입/선택 동의 사실의 직접 합성 자료다. 런타임 endpoint를 대신하지 않는다.
export async function subject(db: pg.Client, policy: Policy, completed = true, generation = 1): Promise<Subject> {
  await db.query("SET LOCAL ROLE sellerorder_owner");
  const user = await insert(db, "users", { auth_subject: id(), display_name: "G11 합성" });
  const connection = await insert(db, "kakao_connections", { user_id: user, provider_app_ref: "G11-합성", generation: String(generation), state: "linked", linked_at: new Date() });
  await db.query("UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", [connection, user]);
  let seller: string | null = null;
  if (completed) {
    for (const [i, [kind, version]] of [["terms", policy.terms], ["privacy_processing", policy.privacy], ["feature_news", policy.news]].entries()) {
      await insert(db, "user_consent_events", { user_id: user, sequence: i + 1, consent_kind: kind, policy_version: version, action: "agree", occurred_at: new Date() });
    }
    seller = await insert(db, "sellers", { owner_user_id: user, name: "G11 합성", registered_at: new Date() });
    await db.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [user]);
  }
  // 과거 가입 사실을 먼저 검증한 뒤 별도 현재 재동의 사건을 만든다.
  await flush(db);
  return { user, seller, connection };
}
export async function login(db: pg.Client, who: Subject, policy: Policy, kind: Context["kind"], ttlMs?: number): Promise<Context> {
  await context(db, who, policy);
  const now = new Date(), ttl = ttlMs ?? (kind === "owner" ? 12 * 3600000 : 15 * 60000);
  const state = id(), cookie = id();
  await db.query("SELECT set_config('app.oidc_state_hash',$1,true),set_config('app.oidc_cookie_hash',$2,true)", [state, cookie]);
  const tx = await insert(db, "oidc_login_transactions", { provider_app_ref: "G11-합성", state_hash: state, nonce_hash: id(), login_cookie_hash: cookie, issued_at: now, expires_at: new Date(now.getTime() + 600000), state: "pending" });
  await db.query("UPDATE oidc_login_transactions SET state='exchanging',consumed_at=clock_timestamp(),verified_user_id=$1 WHERE id=$2 AND state='pending' AND expires_at>clock_timestamp()", [who.user, tx]);
  const session = await insert(db, "seller_sessions", { user_id: who.user, seller_id: kind === "signup" ? null : who.seller, session_kind: kind, token_hash: id(), csrf_secret_hash: id(), issued_at: now, expires_at: new Date(now.getTime() + ttl), login_transaction_id: tx });
  await db.query("UPDATE oidc_login_transactions SET state='completed',result_session_id=$1 WHERE id=$2", [session, tx]);
  return { ...who, session, kind, policy };
}
export async function submit(db: pg.Client, source: Context, current: Policy, terms = true, privacy = true, submitted = current, key = id(), sellerName: string | null = "G11 가입") {
  await context(db, source, current);
  const signup = source.kind === "signup", table = signup ? "signup_command_receipts" : "reconsent_command_receipts";
  const request = { terms: submitted.terms, privacy: submitted.privacy, news: signup ? submitted.news : undefined, termsAccepted: terms, privacyAccepted: privacy, newsAccepted: signup ? false : undefined };
  const requestDigest = digest(request);
  const receipt = await insert(db, table, { user_id: source.user, ...(signup ? { source_signup_session_id: source.session, operation_kind: "submitSignupConsents", product_updates_notice_version: submitted.news, product_updates_accepted: false } : { seller_id: source.seller, source_reconsent_session_id: source.session, operation_kind: "submitReconsents" }), idempotency_key: key, request_digest: requestDigest, policy_snapshot_id: current.id, terms_version: submitted.terms, terms_accepted: terms, privacy_policy_version: submitted.privacy, privacy_policy_accepted: privacy, state: "processing", received_at: new Date() });
  const mismatch = submitted.terms !== current.terms || submitted.privacy !== current.privacy || (signup && submitted.news !== current.news);
  let result: string | null = null;
  if (mismatch) {
    await db.query(`UPDATE ${table} SET state='rejected',http_status=409,result_code='CONSENT_VERSION_CONFLICT',completed_at=clock_timestamp() WHERE id=$1`, [receipt]);
  } else {
    let sequence = Number((await db.query("SELECT coalesce(max(sequence),0) n FROM user_consent_events WHERE user_id=$1", [source.user])).rows[0].n);
    const pairs: [string, string, boolean][] = [["terms", submitted.terms, terms], ["privacy_processing", submitted.privacy, privacy]];
    if (signup) pairs.push(["feature_news", submitted.news, false]);
    for (const [kind, version, accepted] of pairs) await insert(db, "user_consent_events", { user_id: source.user, sequence: ++sequence, [signup ? "source_signup_receipt_id" : "source_reconsent_receipt_id"]: receipt, consent_kind: kind, policy_version: version, action: accepted ? "agree" : "decline", occurred_at: new Date() });
    if (!terms || !privacy) {
      await db.query(`UPDATE ${table} SET state='rejected',http_status=422,result_code=$2,completed_at=clock_timestamp() WHERE id=$1`, [receipt, signup ? "SIGNUP_CONSENT_REQUIRED" : "RECONSENT_CONSENT_REQUIRED"]);
    } else {
      if (signup) {
        source.seller = await insert(db, "sellers", { owner_user_id: source.user, ...(sellerName === null ? {} : { name: sellerName }), registered_at: new Date() });
        await db.query("UPDATE users SET signup_completed_at=clock_timestamp() WHERE id=$1", [source.user]);
      }
      const now = new Date();
      result = await insert(db, "seller_sessions", { user_id: source.user, seller_id: source.seller, session_kind: "owner", token_hash: id(), csrf_secret_hash: id(), issued_at: now, expires_at: new Date(now.getTime() + 12 * 3600000), [signup ? "signup_receipt_id" : "reconsent_receipt_id"]: receipt });
      await db.query("UPDATE seller_sessions SET replaced_at=clock_timestamp(),replaced_by_session_id=$1 WHERE id=$2", [result, source.session]);
      await db.query(`UPDATE ${table} SET state='succeeded',http_status=204,result_session_id=$2,completed_at=clock_timestamp()${signup ? ",result_seller_id=$3" : ""} WHERE id=$1`, signup ? [receipt, result, source.seller] : [receipt, result]);
    }
  }
  return { receipt, result, key, requestDigest };
}
export async function closeAccount(db: pg.Client, source: Context) {
  await context(db, source, source.policy, "sellerorder_app");
  const ownerReceipt = (await db.query("SELECT so_insert_command_receipt('owner',$1,'requestAccountClosure',$2,'G11-closure') id", [source.user, id()])).rows[0].id;
  await context(db, source, source.policy);
  return insert(db, "account_closure_requests", { user_id: source.user, seller_id: source.seller, kakao_connection_id: source.connection, connection_generation: "1", source: "owner", reason: "withdrawal", state: "accepted", device_revoke_state: "not_required", provider_unlink_state: "pending", ledger_apply_state: "pending", owner_receipt_id: ownerReceipt, requested_at: new Date(), attempt_sequence: "0" });
}
