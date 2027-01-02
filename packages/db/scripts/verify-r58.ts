import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { assertIsolatedVerificationDb } from "./isolated-verification.ts";
import { withUnit } from "./order-link-fixture.ts";

const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const db = new pg.Client({ connectionString: url });
const id = randomUUID, now = new Date(Date.now() - 1000), provider = new Date(now.getTime() - 3600000);
type Row = Record<string, unknown>;
type Expected = { code: string; message: string; guard?: string; constraint?: string };
const originGuard = "so_unmatched_cancel_event";
const required = "so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01·CAN09 필요";
const timeMismatch = "so_unmatched_cancel_event: CAN01·CAN09/ORD34 원 시각 불일치";
const sentHistory = "so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지";
const named = (message: string): Expected => ({ code: "23514", message, guard: originGuard });
async function insert(table: string, given: Row) {
  const values = await withUnit(db, table, given);
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
async function flush() { await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
async function rejected(label: string, run: () => Promise<void>, expected: Expected, forceGuard = false) {
  await db.query("BEGIN");
  await db.query("SAVEPOINT rejected");
  let found = false;
  try {
    await run();
    if (forceGuard) await db.query("SET CONSTRAINTS unmatched_cancel_event IMMEDIATE");
    await flush();
  } catch (error) {
    const e = error as Error & { code?: string; where?: string; constraint?: string };
    await db.query("ROLLBACK TO SAVEPOINT rejected");
    assert.equal(e.code, expected.code, `${label}: ${e.message}`);
    assert.equal(e.message, expected.message, label);
    if (expected.guard) assert(e.where?.includes(`function ${expected.guard}(`), `${label}: ${e.where}`);
    if (expected.constraint) assert.equal(e.constraint, expected.constraint, label);
    process.stdout.write(`통과 R59 부정 ${label}: ${e.code} / ${expected.guard ?? expected.constraint} / ${e.message}\n`);
    found = true;
  }
  assert(found, `${label}: 부적합 경로가 거부되지 않음`);
  await db.query("RELEASE SAVEPOINT rejected");
  await db.query("COMMIT");
}
async function tenant() {
  const user = await insert("users", { auth_subject: id(), display_name: "R59 합성" });
  for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) {
    await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "R59", action: n === 2 ? "decline" : "agree", occurred_at: now });
  }
  const seller = await insert("sellers", { owner_user_id: user, name: "R59 합성", registered_at: now });
  await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
  const source = await insert("sales_sources", { seller_id: seller, kind: "toss", label: "합성" });
  const connection = await insert("channel_connections", { seller_id: seller, sales_source_id: source, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  return { seller, user, source, connection };
}
type Tenant = Awaited<ReturnType<typeof tenant>>;
async function context(t: Tenant) {
  await db.query("SET LOCAL ROLE sellerorder_app");
  assert.equal((await db.query("SELECT current_user name")).rows[0].name, "sellerorder_app");
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [t.seller, t.user]);
}
async function fixture(t: Tenant) {
  await context(t);
  const order = await insert("orders", { seller_id: t.seller, sales_source_id: t.source, external_order_id: id(), origin: "channel", ordered_at: now });
  const item = await insert("order_items", { seller_id: t.seller, order_id: order, sales_source_id: t.source, external_order_item_id: id(), quantity: 1, name_snapshot: "연결 전 합성", option_snapshot: "합성", external_status_raw: "CANCELLED", external_order_type: "SALE", external_observed_at: now });
  const run = await insert("fulfillment_runs", { seller_id: t.seller, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
  await db.query("UPDATE fulfillment_runs SET state='매칭필요',version=1 WHERE id=$1", [run]);
  await event(t, { fulfillment_id: run, transition_id: "TRN-ORD-02", from_state: "신규", to_state: "매칭필요", aggregate_version: 1 });
  const claim = await insert("claims", { seller_id: t.seller, order_item_id: item, sales_source_id: t.source, connection_id: t.connection, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "CANCELLED", observed_at: now, cancel_state: "감지됨" });
  return { ...t, item, run, claim };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
async function event(t: Tenant, values: Row) {
  return insert("state_events", { seller_id: t.seller, domain: "fulfillment", actor_type: "system", occurred_at: now, policy_revision: "R59/R60", correlation_id: id(), ...values });
}
async function cancel(f: Fixture, at: Date, actor = "system") {
  await context(f);
  await db.query("UPDATE claims SET cancel_state='취소완료',version=1,closed_at=$1 WHERE id=$2", [at, f.claim]);
  await event(f, { domain: "cancel", claim_id: f.claim, transition_id: "TRN-CAN-01", from_state: "감지됨", to_state: "취소완료", aggregate_version: 1, actor_type: actor, actor_id: actor === "owner" ? f.user : null, occurred_at: at });
}
async function stop(f: Fixture, extra: Row = {}, eventExtra: Row = {}, withEvent = true) {
  await context(f);
  const values = { stopped_at: provider, ...extra }, keys = Object.keys(values);
  await db.query(`UPDATE fulfillment_runs SET state='이행중단',version=version+1,${keys.map((k, i) => `${k}=$${i + 2}`).join(",")} WHERE id=$1`, [f.run, ...Object.values(values)]);
  if (withEvent) {
    const version = (await db.query("SELECT version FROM fulfillment_runs WHERE id=$1", [f.run])).rows[0].version;
    await event(f, { fulfillment_id: f.run, transition_id: "TRN-ORD-34", from_state: "매칭필요", to_state: "이행중단", aggregate_version: version, occurred_at: provider, terminal_time_source: "channel", ...eventExtra });
  }
}
type History = "current_send" | "previous_send" | "previous_delivery" | "previous_dispatch" | "previous_dispatch_event" | "previous_dispatch_time";
// R60 명시 승인: 정상 그래프로 만들 수 없는 조합을 과거 직접 자료로만 구성한다.
// 대상 guard 시험 전 모든 user trigger를 복원한다. CHECK/UNIQUE/FK는 꺼 두지 않는다.
async function history(f: Fixture, kind: History) {
  await assertIsolatedVerificationDb(db, url, process.env.DB_VERIFY_ISOLATED);
  await flush();
  await db.query("RESET ROLE; SET LOCAL ROLE sellerorder_owner");
  const tables = ["fulfillment_runs", "state_events", "purchase_orders", "po_lines", "delivery_attempts"];
  const triggerSql = "SELECT tgrelid::regclass::text tab,tgname,tgenabled FROM pg_trigger WHERE NOT tgisinternal AND tgrelid=ANY($1::regclass[]) ORDER BY tab,tgname";
  const before = (await db.query(triggerSql, [tables])).rows;
  assert(before.every(t => t.tgenabled === (t.tgname === "po_line_number" ? "A" : "O")));
  for (const table of tables) await db.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
  // 줄의 번호는 비울 수 없고 이 trigger만 붙인다(DB.md §16.6).
  const numbered = "ALTER TABLE po_lines ENABLE ALWAYS TRIGGER po_line_number"; await db.query(numbered);
  let run = f.run;
  if (kind === "current_send") {
    // 기존 ORD02 v1과 겹치지 않고, 저장된 과거 사건 v2 <= 직접 이력의 v3이다.
    await db.query("UPDATE fulfillment_runs SET version=3 WHERE id=$1", [run]);
    await event(f, { fulfillment_id: run, transition_id: "TRN-ORD-08", from_state: "발주대기", to_state: "발주전송됨", aggregate_version: 2 });
  } else {
    const dispatchTime = kind === "previous_dispatch" || kind === "previous_dispatch_time";
    run = await insert("fulfillment_runs", { seller_id: f.seller, order_item_id: f.item, kind: "primary", state: dispatchTime ? "발송처리완료" : "이행중단", option_snapshot: {}, components_snapshot: [], version: 2, ended_at: now, dispatched_confirmed_at: dispatchTime ? provider : null, stopped_at: dispatchTime ? null : provider });
    if (kind === "previous_dispatch_time") {
      await event(f, { fulfillment_id: run, transition_id: "TRN-ORD-01", from_state: "신규", to_state: "발주대기", aggregate_version: 1 });
    } else {
      await event(f, { fulfillment_id: run, transition_id: kind === "previous_dispatch" ? "TRN-ORD-24" : "TRN-ORD-19", from_state: kind === "previous_dispatch" ? "송장반영중" : "공급사불가", to_state: kind === "previous_dispatch" ? "발송처리완료" : "이행중단", aggregate_version: 2, occurred_at: provider, terminal_time_source: kind === "previous_dispatch" ? "shipment_confirmation" : "channel" });
    }
    if (kind === "previous_dispatch_event") await event(f, { fulfillment_id: run, transition_id: "TRN-ORD-24", from_state: "송장반영중", to_state: "발송처리완료", aggregate_version: 1, occurred_at: provider, terminal_time_source: "shipment_confirmation" });
    if (kind === "previous_send") await event(f, { fulfillment_id: run, transition_id: "TRN-ORD-08", from_state: "발주대기", to_state: "발주전송됨", aggregate_version: 1 });
    if (kind === "previous_delivery") {
      const supplier = await insert("suppliers", { seller_id: f.seller, name: "합성", kind: "supplier", contact_ref: "비민감 참조", delivery_channel: "portal", send_mode: "manual", confirmation_due_rule: "합성" });
      const batch = id(), attempt = id(), evidence = id();
      await insert("purchase_orders", { id: batch, seller_id: f.seller, supplier_id: supplier, scheduled_at: now, channel_snapshot: "portal", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "전달됨", version: 3, delivered_at: provider, delivery_attempt_id: attempt, delivery_evidence_event_id: evidence });
      await insert("delivery_attempts", { id: attempt, seller_id: f.seller, batch_id: batch, channel: "portal", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: provider });
      await event(f, { id: evidence, domain: "batch", batch_id: batch, transition_id: "TRN-PO-06", from_state: "전송중", to_state: "전달됨", aggregate_version: 3, occurred_at: provider });
      await insert("po_lines", { seller_id: f.seller, batch_id: batch, fulfillment_id: run, order_item_id: f.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier });
    }
  }
  // 직접 과거 자료의 실제 FK/UNIQUE/CHECK를 먼저 끝낸다. 목표 guard는 아직 새 ORD34를 받지 않았다.
  await db.query("SET CONSTRAINTS ALL IMMEDIATE");
  for (const table of tables) await db.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
  await db.query(numbered);
  assert.deepEqual((await db.query(triggerSql, [tables])).rows, before);
  await db.query("SET CONSTRAINTS ALL DEFERRED");
  const facts = (await db.query("SELECT count(*)::int n FROM state_events e JOIN fulfillment_runs h ON h.seller_id=e.seller_id AND h.id=e.fulfillment_id WHERE h.id=$1 AND e.aggregate_version>0 AND e.aggregate_version<=h.version", [run])).rows[0].n;
  assert(facts > 0);
  await db.query("RESET ROLE");
  await context(f);
}
try {
  await db.connect();
  await assertIsolatedVerificationDb(db, url, process.env.DB_VERIFY_ISOLATED);
  assert.match((await db.query("SHOW server_version")).rows[0].server_version, /^17\./);
  assert.equal((await db.query("SHOW listen_addresses")).rows[0].listen_addresses, "");
  await db.query("BEGIN");
  const a = await tenant(), b = await tenant();
  await flush(); await db.query("COMMIT");
  await db.query("BEGIN");
  const normal = await fixture(a);
  await cancel(normal, provider); await stop(normal); await flush(); await db.query("COMMIT");
  assert.equal((await db.query("SELECT retention_base_at FROM order_items WHERE id=$1", [normal.item])).rows[0].retention_base_at.getTime(), provider.getTime() + 720 * 3600000);
  process.stdout.write("통과 R59 정상: 실제 app 역할의 CAN01=ORD34=stopped_at commit·가림 시계\n");
  const cases: [string, (f: Fixture) => Promise<void>, Expected, boolean?][] = [
    ["사건 누락", async f => { await cancel(f, provider); await stop(f, {}, {}, false); await db.query("SET CONSTRAINTS fulfillment_event IMMEDIATE"); }, { code: "23514", message: "상태 변경과 같은 transaction의 사건 필요", guard: "so_state_event_required" }],
    ["원 시각 누락", async f => { await cancel(f, provider); await stop(f, { stopped_at: null }); }, { code: "23514", message: "R51 유효 이행 종결/취소완료 원 사건·시각 불완전", guard: "so_terminal_integrity" }],
    ["typed 출처 누락", async f => { await cancel(f, provider); await stop(f, {}, { terminal_time_source: null }); await db.query("SET CONSTRAINTS terminal_integrity_event IMMEDIATE"); }, { code: "23514", message: "유효 이행/종결 시각 typed 출처 위반", guard: "so_terminal_integrity_trigger" }],
    ["CAN01과 일치하나 stopped_at 불일치", async f => { await cancel(f, provider); await stop(f, { stopped_at: now }); }, { code: "23514", message: "R51 유효 이행 종결/취소완료 원 사건·시각 불완전", guard: "so_terminal_integrity" }],
    ["동일 transaction CAN01 원 시각 불일치", async f => { await cancel(f, provider); await stop(f, { stopped_at: now }, { occurred_at: now }); }, named(timeMismatch), true],
    ["종료된 run", async f => { await cancel(f, provider); await stop(f, { ended_at: now }); }, named(required), true],
    ["owner 행위자", async f => { await cancel(f, provider); await stop(f, {}, { actor_type: "owner", actor_id: f.user }); }, named(required), true],
    ["판매처 취소 사건 없음", async f => { await stop(f); }, named(required), true],
    ["취소 사건 owner", async f => { await cancel(f, provider, "owner"); await stop(f); }, named(required), true],
    ["잘못된 선행 상태", async f => {
      await db.query("UPDATE fulfillment_runs SET state='발주대기',version=2 WHERE id=$1", [f.run]);
      await event(f, { fulfillment_id: f.run, transition_id: "TRN-ORD-03", from_state: "매칭필요", to_state: "발주대기", aggregate_version: 2 });
      await cancel(f, provider); await stop(f);
    }, { code: "23514", message: "허용 전이/버전 증분 위반", guard: "so_state_change_guard" }],
  ];
  for (const [label, run, expected, force] of cases) await rejected(label, async () => run(await fixture(a)), expected, force);
  for (const kind of ["current_send", "previous_send", "previous_delivery", "previous_dispatch", "previous_dispatch_event", "previous_dispatch_time"] as const) {
    await rejected(`직접 과거 이력 ${kind}`, async () => {
      const f = await fixture(a); await history(f, kind);
      await cancel(f, provider); await stop(f);
    }, named(sentHistory), true);
  }
  await rejected("같은 transaction의 다른 seller CAN01", async () => {
    const f = await fixture(a), foreign = await fixture(b);
    await cancel(foreign, provider); await stop(foreign);
    assert.equal((await db.query("SELECT count(*)::int n FROM state_events WHERE seller_id=$1 AND transition_id='TRN-CAN-01' AND transaction_id=pg_current_xact_id()", [b.seller])).rows[0].n, 1);
    await stop(f);
  }, named(required), true);
  await rejected("event/fulfillment tenant 교차", async () => {
    const f = await fixture(a), foreign = await fixture(b);
    await context(a);
    await event(a, { fulfillment_id: foreign.run, transition_id: "TRN-ORD-34", from_state: "매칭필요", to_state: "이행중단", aggregate_version: 2, occurred_at: provider, terminal_time_source: "channel" });
    assert(f.run !== foreign.run);
    await db.query("SET CONSTRAINTS fk_190 IMMEDIATE");
  }, { code: "23503", message: 'insert or update on table "state_events" violates foreign key constraint "fk_190"', constraint: "fk_190" });
  for (const other of [a, b]) for (const kind of ["previous_send", "previous_delivery", "previous_dispatch", "previous_dispatch_event", "previous_dispatch_time"] as const) {
    await db.query("BEGIN");
    const historyOwner = await fixture(other);
    await history(historyOwner, kind);
    const f = await fixture(a); await cancel(f, provider); await stop(f);
    await flush(); await db.query("COMMIT");
    process.stdout.write(`통과 R62 정상: ${other.seller === a.seller ? "같은 seller 다른 item" : "다른 seller"} ${kind} 비간섭\n`);
  }
  await db.query("BEGIN");
  const fallback = await fixture(a); await db.query("UPDATE order_items SET cancel_confirmed_at=$1 WHERE id=$2", [now, fallback.item]); await cancel(fallback, now);
  await stop(fallback, { stopped_at: now }, { occurred_at: now, terminal_time_source: "collection_confirmation" });
  await flush(); await db.query("COMMIT");
  process.stdout.write("통과 R59 정상: 제공 시각 없음의 CAN01 확인 수집 시각 commit\n");
} finally { await db.query("ROLLBACK").catch(() => undefined); await db.end(); }
