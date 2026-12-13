import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url); assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/); assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const db = new pg.Client({ connectionString: url });
const id = randomUUID, now = new Date(Date.now() - 1000), provider = new Date(now.getTime() - 3600000);
type Row = Record<string, unknown>;
async function insert(table: string, values: Row) {
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
async function flush() { await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
async function rejected(run: () => Promise<void>, codes = ["23514"]) {
  await db.query("SAVEPOINT rejected");
  try { await run(); await flush(); }
  catch (error) { await db.query("ROLLBACK TO SAVEPOINT rejected"); assert(codes.includes((error as { code: string }).code), (error as Error).message); return; }
  assert.fail("부적합 경로가 거부되지 않음");
}
async function tenant() {
  const user = await insert("users", { auth_subject: id(), display_name: "R58 합성" });
  for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "R58", action: n === 2 ? "decline" : "agree", occurred_at: now });
  const seller = await insert("sellers", { owner_user_id: user, name: "R58 합성", registered_at: now });
  await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
  const source = await insert("sales_sources", { seller_id: seller, kind: "toss", label: "합성" });
  const connection = await insert("channel_connections", { seller_id: seller, sales_source_id: source, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  return { seller, user, source, connection };
}
type Tenant = Awaited<ReturnType<typeof tenant>>;
async function context(t: Tenant) { await db.query("SET LOCAL ROLE sellerorder_app"); assert.equal((await db.query("SELECT current_user name")).rows[0].name, "sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [t.seller, t.user]); }
async function fixture(t: Tenant) {
  await context(t);
  const order = await insert("orders", { seller_id: t.seller, sales_source_id: t.source, external_order_id: id(), origin: "channel", ordered_at: now });
  const item = await insert("order_items", { seller_id: t.seller, order_id: order, sales_source_id: t.source, external_order_item_id: id(), quantity: 1, name_snapshot: "연결 전 합성", option_snapshot: "합성", external_status_raw: "CANCELLED", external_order_type: "SALE", external_observed_at: now });
  const run = await insert("fulfillment_runs", { seller_id: t.seller, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
  await db.query("UPDATE fulfillment_runs SET state='매칭필요',version=1 WHERE id=$1", [run]);
  await insert("state_events", { seller_id: t.seller, domain: "fulfillment", fulfillment_id: run, transition_id: "TRN-ORD-02", from_state: "신규", to_state: "매칭필요", aggregate_version: 1, actor_type: "system", occurred_at: now, policy_revision: "R58", correlation_id: id() });
  const claim = await insert("claims", { seller_id: t.seller, order_item_id: item, sales_source_id: t.source, connection_id: t.connection, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "CANCELLED", observed_at: now, cancel_state: "감지됨" });
  return { ...t, item, run, claim };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function cancel(f: Fixture, at: Date, actor = "system") {
  await context(f);
  await db.query("UPDATE claims SET cancel_state='취소완료',version=1,closed_at=$1 WHERE id=$2", [at, f.claim]);
  await insert("state_events", { seller_id: f.seller, domain: "cancel", claim_id: f.claim, transition_id: "TRN-CAN-01", from_state: "감지됨", to_state: "취소완료", aggregate_version: 1, actor_type: actor, actor_id: actor === "owner" ? f.user : null, occurred_at: at, policy_revision: "R58", correlation_id: id() });
}
async function stop(f: Fixture, extra: Row = {}, eventExtra: Row = {}, event = true) {
  await context(f);
  const values = { stopped_at: provider, ...extra }, keys = Object.keys(values);
  await db.query(`UPDATE fulfillment_runs SET state='이행중단',version=version+1,${keys.map((k, i) => `${k}=$${i + 2}`).join(",")} WHERE id=$1`, [f.run, ...Object.values(values)]);
  if (event) await insert("state_events", { seller_id: f.seller, domain: "fulfillment", fulfillment_id: f.run, transition_id: "TRN-ORD-34", from_state: "매칭필요", to_state: "이행중단", aggregate_version: Number((await db.query("SELECT version FROM fulfillment_runs WHERE id=$1", [f.run])).rows[0].version), actor_type: "system", occurred_at: provider, policy_revision: "R58", correlation_id: id(), terminal_time_source: "channel", ...eventExtra });
}
try {
  await db.connect(); assert.match((await db.query("SHOW server_version")).rows[0].server_version, /^17\./); assert.equal((await db.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
  assert.deepEqual((await db.query("SELECT * FROM so_transition_rules() WHERE transition_id='TRN-ORD-34'")).rows, [{ transition_id: "TRN-ORD-34", domain: "fulfillment", from_state: "매칭필요", to_state: "이행중단", target_table: "fulfillment_runs", state_column: "state", event_column: "fulfillment_id" }]);
  await db.query("BEGIN"); const a = await tenant(), b = await tenant();
  const normal = await fixture(a); await cancel(normal, provider); await stop(normal); await flush();
  await db.query("COMMIT");
  assert.equal((await db.query("SELECT state,stopped_at FROM fulfillment_runs WHERE id=$1", [normal.run])).rows[0].state, "이행중단");
  assert.equal((await db.query("SELECT retention_base_at FROM order_items WHERE id=$1", [normal.item])).rows[0].retention_base_at.getTime(), provider.getTime() + 720 * 3600000);
  process.stdout.write("통과 R58 정상 system/CAN01/현재 run/typed 판매처 원 시각 같은 transaction 실제 commit·가림 시계\n");
  await db.query("BEGIN"); const foreign = await fixture(b); await cancel(foreign, provider); await stop(foreign); await flush(); await db.query("COMMIT");
  await db.query("BEGIN");
  for (const [label, run] of [
    ["사건 누락", async (f: Fixture) => { await cancel(f, provider); await stop(f, {}, {}, false); }],
    ["원 시각 누락", async (f: Fixture) => { await cancel(f, provider); await stop(f, { stopped_at: null }); }],
    ["typed 출처 누락", async (f: Fixture) => { await cancel(f, provider); await stop(f, {}, { terminal_time_source: null }); }],
    ["원 시각 불일치", async (f: Fixture) => { await cancel(f, provider); await stop(f, {}, { occurred_at: now }); }],
    ["종료된 run", async (f: Fixture) => { await cancel(f, provider); await stop(f, { ended_at: now }); }],
    ["owner 행위자", async (f: Fixture) => { await cancel(f, provider); await stop(f, {}, { actor_type: "owner", actor_id: f.user }); }],
    ["판매처 취소 사건 없음", async (f: Fixture) => { await stop(f); }],
    ["취소 사건 owner", async (f: Fixture) => { await cancel(f, provider, "owner"); await stop(f); }],
    ["잘못된 선행 상태", async (f: Fixture) => {
      await db.query("UPDATE fulfillment_runs SET state='발주대기',version=2 WHERE id=$1", [f.run]);
      await insert("state_events", { seller_id: f.seller, domain: "fulfillment", fulfillment_id: f.run, transition_id: "TRN-ORD-03", from_state: "매칭필요", to_state: "발주대기", aggregate_version: 2, actor_type: "system", occurred_at: now, policy_revision: "R58", correlation_id: id() });
      await cancel(f, provider); await stop(f);
    }],
    ["저장된 전송 사실", async (f: Fixture) => {
      await insert("state_events", { seller_id: f.seller, domain: "fulfillment", fulfillment_id: f.run, transition_id: "TRN-ORD-08", from_state: "발주대기", to_state: "발주전송됨", aggregate_version: 0, actor_type: "system", occurred_at: now, policy_revision: "R58", correlation_id: id() });
      await cancel(f, provider); await stop(f);
    }],
  ] as const) { await rejected(async () => run(await fixture(a))); process.stdout.write(`통과 R58 부정 ${label}\n`); }
  await rejected(async () => { const f = await fixture(a); await stop(f); });
  process.stdout.write("통과 R58 타 seller의 CAN01은 이행 중단 근거가 되지 않음\n");
  await rejected(async () => { await fixture(a); await insert("state_events", { seller_id: a.seller, domain: "fulfillment", fulfillment_id: foreign.run, transition_id: "TRN-ORD-34", from_state: "매칭필요", to_state: "이행중단", aggregate_version: 3, actor_type: "system", occurred_at: provider, policy_revision: "R58", correlation_id: id(), terminal_time_source: "channel" }); }, ["23503", "23514", "42501"]);
  process.stdout.write("통과 R58 event/fulfillment tenant 교차 거부\n");
  const fallback = await fixture(a); await cancel(fallback, now);
  await db.query("UPDATE fulfillment_runs SET state='이행중단',version=2,stopped_at=$1 WHERE id=$2", [now, fallback.run]);
  await insert("state_events", { seller_id: a.seller, domain: "fulfillment", fulfillment_id: fallback.run, transition_id: "TRN-ORD-34", from_state: "매칭필요", to_state: "이행중단", aggregate_version: 2, actor_type: "system", occurred_at: now, policy_revision: "R58", correlation_id: id(), terminal_time_source: "collection_confirmation" });
  await flush(); await db.query("COMMIT");
  process.stdout.write("통과 R58 제공 시각 없음의 확인 수집 시각/typed 출처 정상 commit\n");
} finally { await db.query("ROLLBACK").catch(() => undefined); await db.end(); }
