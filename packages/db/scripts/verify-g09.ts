import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { usableFile } from "./file-asset-test.ts";
import { linked, withUnit } from "./order-link-fixture.ts";

// 합성 자료 전용 DB 제약 시험. 서비스/암호화/외부 API 실행 검증은 아니다.
const url = process.env.DB_VERIFY_DATABASE_URL;
assert(url && process.env.DB_VERIFY_ISOLATED === "1");
const parsed = new URL(url);
assert.match(parsed.pathname, /^\/sellerorder_verify[a-z_]*$/);
assert(parsed.searchParams.get("host")?.startsWith("/tmp/"));
const db = new pg.Client({ connectionString: url });
const id = randomUUID;
const now = new Date(Date.now() - 1000);
const past = new Date(now.getTime() - 86_400_000);
let passed = 0;
type Row = Record<string, unknown>;
async function insert(table: string, given: Row) {
  assert.match(table, /^[a-z_]+$/);
  const values = await withUnit(db, table, given);
  const keys = Object.keys(values);
  return (await db.query(`INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map((_, n) => `$${n + 1}`).join(",")}) RETURNING id`, Object.values(values))).rows[0].id as string;
}
async function value(sql: string, args: unknown[] = []) { return (await db.query(sql, args)).rows[0].v; }
async function flush() { await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED"); }
async function check(label: string, run: () => Promise<void>) {
  await run(); await flush(); process.stdout.write(`통과 G09-${++passed} ${label}\n`);
}
async function rejects(code: string, run: () => Promise<unknown>, pattern?: RegExp) {
  await db.query("SAVEPOINT rejected");
  try { await run(); await flush(); }
  catch (error) { await db.query("ROLLBACK TO SAVEPOINT rejected"); assert.equal((error as { code: string }).code, code, (error as Error).message); if (pattern) assert.match((error as Error).message,pattern); return; }
  throw new Error(`SQLSTATE ${code} 거부가 필요합니다.`);
}
async function context(seller: string, user: string) {
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller, user]);
}
async function owner() {
  const user = await insert("users", { auth_subject: id(), display_name: "G09 합성" });
  for (const [n, kind] of ["terms", "privacy_processing", "feature_news"].entries()) {
    await insert("user_consent_events", { user_id: user, sequence: n + 1, consent_kind: kind, policy_version: "G09 합성", action: n === 2 ? "decline" : "agree", occurred_at: now });
  }
  const seller = await insert("sellers", { owner_user_id: user, name: "G09 합성", registered_at: now });
  await db.query("UPDATE users SET signup_completed_at=$1 WHERE id=$2", [now, user]);
  const source = await insert("sales_sources", { seller_id: seller, kind: "manual", label: "합성" });
  return { user, seller, source };
}
async function event(seller: string, domain: string, column: string, target: string, transition: string, from: string, to: string, version: number, extra: Row = {}) {
  return insert("state_events", { seller_id: seller, domain, [column]: target, transition_id: transition, from_state: from, to_state: to, aggregate_version: version,
    actor_type: "system", occurred_at: now, policy_revision: "G09", correlation_id: id(), ...extra });
}
async function transition(seller: string, table: string, column: string, target: string, domain: string, eventColumn: string, code: string, from: string, to: string, extras: Row = {}, eventExtras: Row = {}) {
  const keys = Object.keys(extras);
  const row = (await db.query(`UPDATE ${table} SET ${column}=$1,version=version+1${keys.map((k, i) => `,${k}=$${i + 3}`).join("")} WHERE id=$2 RETURNING version`, [to, target, ...Object.values(extras)])).rows[0];
  return event(seller, domain, eventColumn, target, code, from, to, Number(row.version), eventExtras);
}

try {
  await db.connect();
  const engine = (await db.query("SELECT current_setting('server_version') version,current_setting('listen_addresses') listener")).rows[0];
  assert.match(engine.version, /^17\./); assert.equal(engine.listener, "");
  process.stdout.write(`G09 직접 DB 시험 PostgreSQL ${engine.version}, TCP 없음\n`);
  await db.query("BEGIN");
  const a = await owner(), b = await owner(); await context(a.seller, a.user);
  const supplier = await insert("suppliers", { seller_id: a.seller, name: "합성 공급처", kind: "supplier", contact_ref: "변환하지 않는 참조", delivery_channel: "portal", send_mode: "manual", confirmation_due_rule: "기존 불투명 값" });
  const product = await insert("products", { seller_id: a.seller, name: "합성 상품", default_supplier_id: supplier });
  const option = await insert("sale_options", { seller_id: a.seller, product_id: product, name: "합성 옵션" });
  const overridden = await insert("sale_options", { seller_id: a.seller, product_id: product, name: "명시 옵션", supplier_override_id: supplier });
  const sku = await insert("skus", { seller_id: a.seller, code: id(), name: "합성 SKU" });
  const listing = await insert("sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), product_name_raw: "합성", option_text_raw: "옵션", mapping_state: "발견됨" });
  await insert("mapping_rules", { seller_id: a.seller, listing_id: listing, sales_source_id: a.source, external_product_id: "외부", option_text_exact: "옵션", sale_option_id: option, quantity_multiplier: 1, revision: 1, approved_by: a.user, approved_at: now });
  await flush();
  const rev = (t: string, key: string) => value(`SELECT mutation_revision v FROM ${t} WHERE id=$1`, [key]);
  await check("A 상태 version과 업무 root 분리·자식 SKU 구성→옵션/상품/활성 판매 전파", async () => {
    const before = [await rev("sale_options", option), await rev("products", product), await rev("sales_listings", listing)];
    await insert("option_components", { seller_id: a.seller, sale_option_id: option, sku_id: sku, units: 2 });
    const after = [await rev("sale_options", option), await rev("products", product), await rev("sales_listings", listing)];
    after.forEach((v, i) => assert(BigInt(v) > BigInt(before[i])));
    assert.equal(await value("SELECT version v FROM sales_listings WHERE id=$1", [listing]), "0");
  });
  await check("A 실제 기본 공급처 상속만 전파·동일 값/관측 시각 no-op", async () => {
    const inherited = await rev("sale_options", option), own = await rev("sale_options", overridden);
    await db.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [product]);
    assert(BigInt(await rev("sale_options", option)) > BigInt(inherited)); assert.equal(await rev("sale_options", overridden), own);
    const r = await rev("sales_listings", listing);
    await db.query("UPDATE sales_listings SET observed_at=clock_timestamp(),updated_at=clock_timestamp(),price_krw=price_krw WHERE id=$1", [listing]);
    assert.equal(await rev("sales_listings", listing), r);
  });
  await check("A 직접 revision overwrite/감소/새 root 재초기화·안전 정수 넘침 거부", async () => {
    await rejects("23514", () => db.query("UPDATE products SET mutation_revision=mutation_revision+1 WHERE id=$1", [product]));
    await rejects("23514", () => db.query("UPDATE products SET mutation_revision=0 WHERE id=$1", [product]));
    await rejects("23514", () => insert("products", { seller_id: a.seller, name: "거부", mutation_revision: 9 }));
    assert.equal(await value("SELECT so_mutation_next(9007199254740990) v"), "9007199254740991");
    await rejects("22003", () => db.query("SELECT so_mutation_next(9007199254740991)"));
  });
  const settings = await insert("schedule_settings", { seller_id: a.seller, timezone: "Asia/Seoul", start_local: "09:00", end_local: "18:00", ends_next_day: false });
  await db.query("SELECT so_set_schedule_defaults($1,0,ARRAY['14:00','09:00'])", [settings]);
  await check("B defaultTimes 요청 순서·동일 배열 no-op·순서 변경 증분·잘못된 배열 거부", async () => {
    const r = await rev("schedule_settings", settings);
    assert.equal(await value("SELECT so_set_schedule_defaults($1,$2,ARRAY['14:00','09:00']) v", [settings, r]), r);
    assert.deepEqual(await value("SELECT array_agg(to_char(local_time,'HH24:MI') ORDER BY position) v FROM schedule_default_slots WHERE settings_id=$1", [settings]), ["14:00", "09:00"]);
    assert.equal(BigInt(await value("SELECT so_set_schedule_defaults($1,$2,ARRAY['09:00','14:00']) v", [settings, r])), BigInt(r)+1n);
    const one = await rev("schedule_settings", settings);
    assert.equal(BigInt(await value("SELECT so_write_schedule_settings($1,$2,'10:00','19:00',false,ARRAY['15:00','10:00','17:00']) v", [settings,one])), BigInt(one)+1n);
    const current = await rev("schedule_settings", settings);
    for (const times of [[], ["09:00", "09:00"], ["9:00"], ["25:00"]]) await rejects("23514", () => db.query("SELECT so_set_schedule_defaults($1,$2,$3)", [settings, current, times]));
  });
  await check("B stale CAS/빈 일정·잘못된 창 거부", async () => {
    await rejects("40001", () => db.query("SELECT so_set_schedule_defaults($1,0,ARRAY['10:00'])", [settings]));
    await rejects("40001", () => db.query("SELECT so_write_schedule_settings(NULL,0,'09:00','18:00',false,ARRAY['10:00'])"));
    await rejects("23514", () => insert("schedule_settings", { seller_id: b.seller, timezone: "Asia/Seoul", start_local: "09:00", end_local: "18:00", ends_next_day: false }));
    await rejects("23514", () => db.query("UPDATE schedule_settings SET ends_next_day=true WHERE id=$1", [settings]));
  });
  await check("C 연락처 암호문 1:1·타 tenant FK·web SELECT 거부·DB 전파에 평문 복제 없음", async () => {
    const events = await value("SELECT count(*) v FROM state_events"), outbox = await value("SELECT count(*) v FROM outbox_events");
    const r = await rev("suppliers", supplier);
    await db.query("SET LOCAL ROLE sellerorder_connector");
    await insert("supplier_contacts", { seller_id: a.seller, supplier_id: supplier, encrypted_name: Buffer.from("암호문 합성 이름"), encrypted_phone: Buffer.from("암호문 합성 번호"), key_reference: "로컬 합성 키 참조" });
    await db.query("RESET ROLE");
    assert(BigInt(await rev("suppliers", supplier)) > BigInt(r));
    await db.query("SET LOCAL ROLE sellerorder_app");
    await rejects("42501", () => db.query("SELECT * FROM supplier_contacts")); await db.query("RESET ROLE");
    await rejects("23505", () => insert("supplier_contacts", { seller_id: a.seller, supplier_id: supplier, encrypted_name: Buffer.from("x"), encrypted_phone: Buffer.from("y"), key_reference: "합성" }));
    await rejects("23503", () => insert("supplier_contacts", { seller_id: b.seller, supplier_id: supplier, encrypted_name: Buffer.from("x"), encrypted_phone: Buffer.from("y"), key_reference: "합성" }));
    assert.equal(await value("SELECT count(*) v FROM state_events"), events); assert.equal(await value("SELECT count(*) v FROM outbox_events"), outbox);
    assert.equal(await value("SELECT contact_ref v FROM suppliers WHERE id=$1", [supplier]), "변환하지 않는 참조");
  });
  const sc = await insert("supplier_connections", { seller_id: a.seller, supplier_id: supplier, platform_name: "합성", external_account_id: null, state: "미확인", method: "manual" });
  await check("C 현재 연결 부분 UNIQUE·NULL 외부 ID·옛 scope 보존·확인분 범위", async () => {
    await rejects("23505", () => insert("supplier_connections", { seller_id: a.seller, supplier_id: supplier, platform_name: "다른 계정", state: "미확인", method: "browser" }));
    await db.query("UPDATE supplier_connections SET retired_at=clock_timestamp() WHERE id=$1", [sc]);
    await insert("supplier_connections", { seller_id: a.seller, supplier_id: supplier, platform_name: "다른 계정", state: "미확인", method: "browser" });
    assert.equal(await value("SELECT count(*) v FROM supplier_connections WHERE supplier_id=$1", [supplier]), "2");
    await rejects("23514", () => db.query("UPDATE suppliers SET confirmation_due_minutes=29 WHERE id=$1", [supplier]));
    await rejects("23514", () => db.query("UPDATE suppliers SET confirmation_due_minutes=1441 WHERE id=$1", [supplier]));
    await db.query("UPDATE suppliers SET confirmation_due_minutes=30 WHERE id=$1", [supplier]);
  });
  const channelSource = await insert("sales_sources", { seller_id: a.seller, kind: "toss", label: "합성 토스" });
  const connection = await insert("channel_connections", { seller_id: a.seller, sales_source_id: channelSource, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  const order = await insert("orders", { seller_id: a.seller, sales_source_id: channelSource, connection_id: connection, external_order_id: id(), origin: "manual", ordered_at: now });
  const item = await insert("order_items", { seller_id: a.seller, order_id: order, sales_source_id: channelSource, external_order_item_id: id(), sale_option_id: option, ...await linked(db, a.seller, channelSource, option), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: now });
  const run = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
  await check("B 연결별 설정만 연결 root 증분·공통 판 no-op·꺼짐 NULL/켬 필수 주기", async () => {
    const common = await rev("schedule_settings", settings), r = await rev("channel_connections", connection);
    const c = await insert("connection_collection_settings", { seller_id: a.seller, connection_id: connection });
    assert.equal(await value("SELECT optional_collection_enabled v FROM connection_collection_settings WHERE id=$1", [c]), false);
    await rejects("23514", () => db.query("UPDATE connection_collection_settings SET optional_collection_enabled=true WHERE id=$1", [c]));
    await db.query("UPDATE connection_collection_settings SET optional_collection_enabled=true,optional_collection_minutes=15 WHERE id=$1", [c]);
    assert(BigInt(await rev("channel_connections", connection)) > BigInt(r)); assert.equal(await rev("schedule_settings", settings), common);
    await insert("connection_operations", { seller_id: a.seller, connection_id: connection, operation_kind: "order.ack", method: "api", execution_location: "server", auto_ack_enabled: true, enabled: false, config_version: 0 });
    const old = await rev("channel_connections", connection);
    await db.query("UPDATE channel_connections SET last_success_at=clock_timestamp() WHERE id=$1", [connection]);
    assert.equal(await rev("channel_connections", connection), old);
    await transition(a.seller, "channel_connections", "state", connection, "connection", "connection_id", "TRN-CON-01", "미연결", "확인중");
    await rejects("40001", () => db.query("SELECT so_assert_mutation_revisions(ARRAY['channel_connections'],ARRAY[$1::uuid],ARRAY[$2::bigint])", [connection,old]));
  });
  // 줄의 공급처는 이행의 공급처와 같아야 한다(T277-206).
  await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [run, supplier]);
  const batch = await insert("purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: now, channel_snapshot: "portal", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
  const line = await insert("po_lines", { seller_id: a.seller, batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier });
  await check("A 줄·결제 변경→item/공통 batch 판", async () => {
    const i = await rev("order_items", item), b = await rev("purchase_orders", batch);
    await db.query("UPDATE po_lines SET quantity=2 WHERE id=$1", [line]);
    assert(BigInt(await rev("order_items", item)) > BigInt(i)); assert(BigInt(await rev("purchase_orders", batch)) > BigInt(b));
    const r = await rev("order_items", item);
    await db.query("UPDATE orders SET paid_at=$1 WHERE id=$2", [now, order]); assert(BigInt(await rev("order_items", item)) > BigInt(r));
  });
  async function readJob(kind = "order.collect", deadline = past) {
    const scheduled = new Date(deadline.getTime() - (kind === "product.list" ? 60 : 30) * 60_000);
    const job = await insert("jobs", { seller_id: a.seller, kind, read_write: "read", method: "api", execution_location: "server", connection_id: connection, scheduled_at: scheduled, available_at: scheduled, idempotency_key: id(), policy_revision: "G09", state: "예약됨", input_revision: 0 });
    await insert("job_input_snapshots", { seller_id: a.seller, job_id: job, kind, input_revision: 0, policy_revision: "G09", initial_scheduled_at: scheduled, read_deadline_at: deadline, enqueue_cause: "scheduled", ...(kind === "order.collect" ? { query_start: new Date(scheduled.getTime() - 3600000), query_end: scheduled, status_policy_revision: "G09 상태판" } : { full_scan: false }) });
    return job;
  }
  await db.query("INSERT INTO platform_control(singleton_key,recovery_epoch,recovery_state,applied_ledger_revision) VALUES('platform',1,'ready','G09') ON CONFLICT(singleton_key) DO NOTHING");
  const epoch = await value("SELECT recovery_epoch v FROM platform_control WHERE singleton_key='platform'");
  await check("C 서버 발급 점검 순서·현재 device/key/epoch/scope·완료 결과·역전 거부", async () => {
    const device = await insert("runner_devices", { seller_id: a.seller, public_key: "합성 공개키", key_generation: 1, device_name: "합성", os: "mac", app_version: "합성", min_version_seen: "합성", state: "연결됨" });
    const scope = await insert("execution_scopes", { seller_id: a.seller, connection_id: connection });
    async function command() {
      const c = await insert("runner_commands", { seller_id: a.seller, runner_device_id: device, device_key_generation: 1, recovery_epoch: epoch, kind: "session_check", scope_id: scope, issuance_key: id(), state: "pending", issued_at: now, not_after: new Date(now.getTime() + 3600000), effect_uncertain: false });
      return { id: c, sequence: await value("SELECT check_sequence v FROM runner_commands WHERE id=$1", [c]) };
    }
    const first = await command();
    const row = { seller_id: a.seller, scope_id: scope, device_id: device, key_generation: 1, recovery_epoch: epoch, command_id: first.id, check_sequence: first.sequence, state: "로그인됨" };
    await rejects("23514", () => insert("runner_scope_login_reports", row));
    await db.query("UPDATE runner_commands SET state='completed',completed_at=$1,result_code='SESSION_OK',session_check_state='로그인됨' WHERE id=$2", [now, first.id]);
    const report = await insert("runner_scope_login_reports", row);
    const second = await command(); await db.query("UPDATE runner_commands SET state='completed',completed_at=$1,result_code='SESSION_REQUIRED',session_check_state='로그인필요' WHERE id=$2", [now, second.id]);
    await db.query("UPDATE runner_scope_login_reports SET command_id=$1,check_sequence=$2,state='로그인필요' WHERE id=$3", [second.id, second.sequence, report]);
    await rejects("23514", () => db.query("UPDATE runner_scope_login_reports SET command_id=$1,check_sequence=$2 WHERE id=$3", [first.id, first.sequence, report]));
    await rejects("23514", () => db.query("UPDATE runner_commands SET check_sequence=check_sequence+100 WHERE id=$1", [first.id]));
    await rejects("23514", () => db.query("UPDATE runner_scope_login_reports SET key_generation=2 WHERE id=$1", [report]));
    const third = await command(); await db.query("UPDATE runner_commands SET state='completed',completed_at=$1,session_check_state='로그인필요' WHERE id=$2",[now,third.id]);
    await db.query("UPDATE platform_control SET recovery_state='recovering' WHERE singleton_key='platform'");
    await rejects("23514",()=>db.query("UPDATE runner_scope_login_reports SET command_id=$1,check_sequence=$2 WHERE id=$3",[third.id,third.sequence,report]));
    await db.query("UPDATE platform_control SET recovery_state='ready' WHERE singleton_key='platform'");
    await db.query("UPDATE runner_scope_login_reports SET command_id=$1,check_sequence=$2 WHERE id=$3",[third.id,third.sequence,report]);
    const observed = await value("SELECT accepted_at v FROM runner_scope_login_reports WHERE id=$1", [report]);
    assert.equal((observed as Date).getTime(), now.getTime());
  });
  await check("H target/양식/동결 판·attempt/결과·미리보기 비증분 및 stale", async () => {
    const file = async (purpose: string) => purpose === "batch_export" ? usableFile(db, { contains_pii: false }) : insert("file_assets", { seller_id: a.seller, purpose, object_key: id(), contains_pii: false, content_hash: "합성", inspection_state: "사용가능", verified_media_type: "application/pdf", verified_byte_size: 1, checked_at: now });
    const template = await file("supplier_template");
    // 앞의 판 시험이 고친 줄의 수량을 주문과 같게 되돌린다. 다르면 확정할 수 없다(DB.md §16.5).
    await db.query("UPDATE po_lines SET quantity=1 WHERE id=$1", [line]);
    await db.query("UPDATE purchase_orders SET frozen_at=$1 WHERE id=$2", [now, batch]);
    const batchRevision = await rev("purchase_orders", batch);
    const connectionId = await value("SELECT id v FROM supplier_connections WHERE supplier_id=$1 AND retired_at IS NULL", [supplier]);
    const upload = await insert("jobs", { seller_id: a.seller, kind: "supplier.upload", read_write: "write", method: "browser", execution_location: "runner", supplier_connection_id: connectionId, state: "예약됨", input_revision: 0, scheduled_at: now, available_at: now, idempotency_key: id(), policy_revision: "G09" });
    await insert("job_input_snapshots", { seller_id: a.seller, job_id: upload, input_revision: 0, kind: "supplier.upload", policy_revision: "G09", initial_scheduled_at: now, enqueue_cause: "selectedItems", batch_id: batch, batch_revision: batchRevision, template_file_id: template, template_revision: 0, frozen_at: now });
    const tracking = await insert("jobs", { seller_id: a.seller, kind: "supplier.tracking", read_write: "read", method: "browser", execution_location: "runner", supplier_connection_id: connectionId, state: "예약됨", input_revision: 0, scheduled_at: now, available_at: now, idempotency_key: id(), policy_revision: "G09" });
    await insert("job_input_snapshots", { seller_id: a.seller, job_id: tracking, input_revision: 0, kind: "supplier.tracking", policy_revision: "G09", initial_scheduled_at: now, enqueue_cause: "selectedItems", batch_id: batch, batch_revision: batchRevision });
    const target = await insert("job_input_targets", { seller_id: a.seller, job_id: tracking, input_revision: 0, order_item_id: item, item_revision: await rev("order_items", item), batch_id: batch });
    await flush();
    const until = new Date(now.getTime() + 3600000);
    await transition(a.seller, "jobs", "state", tracking, "job", "job_id", "TRN-JOB-01", "예약됨", "실행중", { not_after: until, recovery_epoch: epoch, attempt_count: 1, lease_generation: 1 });
    const lease = await insert("account_leases", { seller_id: a.seller, supplier_connection_id: connectionId, job_id: tracking, generation: 1, recovery_epoch: epoch, expires_at: until, external_write_uncertain: false });
    const attempt = await insert("job_attempts", { seller_id: a.seller, job_id: tracking, input_revision: 0, sequence: 1, lease_id: lease, lease_generation: 1, recovery_epoch: epoch, not_after: until, started_at: now });
    const result = { seller_id: a.seller, job_id: tracking, input_revision: 0, attempt_id: attempt, target_id: target, stage: "result", replay_key: id(), request_digest: "합성 결과", observed_at: now, result: "unknown" };
    await insert("job_target_observations", result);
    await rejects("23505", () => insert("job_target_observations", result));
    await rejects("23503", () => insert("job_target_observations", { ...result, replay_key: id(), target_id: id() }));
    await rejects("23514", () => insert("job_attempt_events", { seller_id: a.seller, attempt_id: attempt, event_kind: "progress", occurred_at: now, completed_items: -1 }));
    const preview = await file("batch_export"), before = await rev("purchase_orders", batch);
    await insert("batch_preview_assets", { seller_id: a.seller, batch_id: batch, batch_revision: before, asset_id: preview }); await flush();
    assert.equal(await rev("purchase_orders", batch), before);
    await db.query("UPDATE orders SET seller_confirmed_at=$1 WHERE id=$2", [now, order]);
    assert(BigInt(await rev("purchase_orders", batch)) > BigInt(before));
    assert.equal(await value("SELECT count(*) v FROM batch_preview_assets p JOIN purchase_orders b ON b.id=p.batch_id WHERE p.batch_id=$1 AND p.batch_revision<b.mutation_revision", [batch]), "1");
    await rejects("23514", () => db.query("UPDATE purchase_orders SET confirmed_at=$1 WHERE id=$2", [now, batch]));
  });

  const job = await readJob();
  await check("H 고정 기간/상태 정책·빈 상태 전체 의미·불변/예정 시각 연장 거부", async () => {
    await flush();
    await rejects("23514", () => db.query("UPDATE job_input_snapshots SET query_end=clock_timestamp() WHERE job_id=$1", [job]));
    await rejects("23514", () => db.query("UPDATE jobs SET scheduled_at=clock_timestamp() WHERE id=$1", [job]));
    await rejects("23514", () => db.query("UPDATE jobs SET input_revision=1 WHERE id=$1", [job]));
    for (const clause of ["connection_id=NULL","read_write='write'","method='browser'","execution_location='runner'","deadline_at=clock_timestamp()+interval '1 day'"]) await rejects("23514",()=>db.query(`UPDATE jobs SET ${clause} WHERE id=$1`,[job]));

  });
  await check("H 예약됨 만료 종결·잘못된 행위자/사유·아직 미도래 거부", async () => {
    const future = await readJob("product.list", new Date(now.getTime() + 3600000));
    await rejects("23514", () => transition(a.seller, "jobs", "state", future, "job", "job_id", "TRN-JOB-20", "예약됨", "건너뜀", {}, { reason_code: "read_deadline_passed" }));
    await rejects("23514", () => transition(a.seller, "jobs", "state", job, "job", "job_id", "TRN-JOB-20", "예약됨", "건너뜀", {}, { reason_code: "다른 사유" }));
    await transition(a.seller, "jobs", "state", job, "job", "job_id", "TRN-JOB-20", "예약됨", "건너뜀", {}, { reason_code: "read_deadline_passed" });
  });
  await check("H 재시도대기 실제 기한 도달 후 TRN-JOB-21·상한 불연장", async () => {
    const deadline = new Date(Date.now()+3000), retry = await readJob("product.list",deadline);
    await transition(a.seller,"jobs","state",retry,"job","job_id","TRN-JOB-01","예약됨","실행중",{not_after:deadline,recovery_epoch:epoch});
    await transition(a.seller,"jobs","state",retry,"job","job_id","TRN-JOB-09","실행중","재시도대기");
    await db.query("SELECT pg_sleep(3.1)");
    const at = await value("SELECT clock_timestamp() v");
    await transition(a.seller,"jobs","state",retry,"job","job_id","TRN-JOB-21","재시도대기","건너뜀",{},{reason_code:"read_deadline_passed",occurred_at:at});
    await rejects("23514",()=>db.query("UPDATE jobs SET not_after=clock_timestamp()+interval '1 hour' WHERE id=$1",[retry]));
  });
  await check("H 같은 전달 시도/성공 사건·전체 명시 확인 전이·최초 확인 시각 불변", async () => {
    // 발주서에는 발주대기인 주문만 실어 보낸다(TRN-ORD-01, DB.md §31.4). 이 이행은 뒤 시험이 신규로 쓰므로 여기서 옮긴 것은 끝에 되돌린다.
    await db.query("SAVEPOINT confirmation"); await transition(a.seller,"fulfillment_runs","state",run,"fulfillment","fulfillment_id","TRN-ORD-01","신규","발주대기");
    for (const [code,from,to] of [["TRN-PO-01","차수열림","전송전확인"],["TRN-PO-02","전송전확인","검토대기"],["TRN-PO-04","검토대기","전송중"]]) await transition(a.seller,"purchase_orders","state",batch,"batch","batch_id",code!,from!,to!);
    const attempt = await insert("delivery_attempts",{seller_id:a.seller,batch_id:batch,channel:"portal",provider_app_ref:"합성",provider_event_id:id(),confirmation_kind:"webhook",confirmed_at:now});
    await rejects("23514",()=>transition(a.seller,"purchase_orders","state",batch,"batch","batch_id","TRN-PO-06","전송중","전달됨"));
    const delivered = await transition(a.seller,"purchase_orders","state",batch,"batch","batch_id","TRN-PO-06","전송중","전달됨");
    await db.query("UPDATE purchase_orders SET delivered_at=$1,delivery_evidence_event_id=$2,delivery_attempt_id=$3 WHERE id=$4",[now,delivered,attempt,batch]); await flush();
    // T277-157부터 확인완료는 줄의 지금 상태를 센다(DB.md §19.29.1). 여기서만 확인까지 보낸다.
    for (const [code,from,to] of [["TRN-ORD-08","발주대기","발주전송됨"],["TRN-ORD-09","발주전송됨","공급사확인"]]) await transition(a.seller,"fulfillment_runs","state",run,"fulfillment","fulfillment_id",code!,from!,to!);
    await rejects("23514",()=>transition(a.seller,"purchase_orders","state",batch,"batch","batch_id","TRN-PO-11","전달됨","확인완료",{confirmed_at:now}));
    const key=id(),receipt=await value("SELECT so_insert_command_receipt('owner',$1,'recordSupplierFact',$2,'G09-complete') v",[a.user,key]);
    await insert("supplier_replies",{seller_id:a.seller,batch_id:batch,line_id:line,order_item_id:item,receipt_id:receipt,reply_kind:"confirm",reply_source:"owner",actor_user_id:a.user,client_request_uuid:key,request_digest:"G09-complete",occurred_at:now,result:"confirmed"});
    await rejects("23514",()=>transition(a.seller,"purchase_orders","state",batch,"batch","batch_id","TRN-PO-11","전달됨","확인완료"));
    await transition(a.seller,"purchase_orders","state",batch,"batch","batch_id","TRN-PO-11","전달됨","확인완료",{confirmed_at:now}); await flush();
    await rejects("23514",()=>db.query("UPDATE purchase_orders SET confirmed_at=NULL WHERE id=$1",[batch]));
    await db.query("ROLLBACK TO SAVEPOINT confirmation");
  });

  await check("R51 중단 state/event만 있고 시각 NULL이면 거부·정상 동일 원 시각", async () => {
    await transition(a.seller, "fulfillment_runs", "state", run, "fulfillment", "fulfillment_id", "TRN-ORD-04", "신규", "발주보류");
    await rejects("23514", () => transition(a.seller, "fulfillment_runs", "state", run, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", {}, { terminal_time_source: "channel" }));
    await rejects("23514", () => transition(a.seller, "fulfillment_runs", "state", run, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", { stopped_at: now }));
    await transition(a.seller, "fulfillment_runs", "state", run, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", { stopped_at: now }, { terminal_time_source: "channel" });
    await flush();
    assert.equal((await value("SELECT retention_base_at v FROM order_items WHERE id=$1", [item]) as Date).getTime(), now.getTime() + 720 * 3600000);
    await rejects("23514", () => db.query("UPDATE fulfillment_runs SET stopped_at=$1 WHERE id=$2", [past, run]));
  });
  await check("H 나머지 task4종·선택 빈값/송장 단일 대상·참조 송장 동결", async () => {
    const shipment = await insert("shipments", { seller_id: a.seller, fulfillment_id: run, revision: 1, carrier_code: "합성 택배", tracking_number_raw: "합성 번호", tracking_number_key: id(), validation_result: {}, submitted_by: a.user, source: "owner", observed_at: now });
    for (const kind of ["order.ack", "shipment.write", "shipment.update", "claim.read"]) {
      const build = async (empty: boolean) => {
        const j = await insert("jobs", { seller_id: a.seller, kind, read_write: kind === "claim.read" ? "read" : "write", method: "api", execution_location: "server", connection_id: connection, state: "예약됨", input_revision: 0, scheduled_at: now, available_at: now, deadline_at: new Date(now.getTime() + 3600000), idempotency_key: id(), policy_revision: "G09" });
        await insert("job_input_snapshots", { seller_id: a.seller, job_id: j, kind, input_revision: 0, policy_revision: "G09", initial_scheduled_at: now, enqueue_cause: "selectedItems", ...(kind === "claim.read" ? { query_start: past, query_end: now, query_scope: "selectedItems" } : {}) });
        if (!empty) await insert("job_input_targets", { seller_id: a.seller, job_id: j, input_revision: 0, order_item_id: item, item_revision: await rev("order_items", item), ...(kind.startsWith("shipment.") ? { fulfillment_id: run, shipment_id: shipment } : {}) });
      };
      await rejects("23514", () => build(true)); await build(false); await flush();
    }
    await rejects("23514", () => db.query("UPDATE shipments SET tracking_number_raw='다른 값' WHERE id=$1", [shipment]));
    await rejects("23514", () => insert("account_leases", { seller_id: a.seller, supplier_connection_id: sc, job_id: job, generation: 1, recovery_epoch: epoch, expires_at: new Date(now.getTime() + 3600000), external_write_uncertain: false }));
  });
  await check("R47 발생 근거2·다른 kind/중복 거부·담당중 일반 EXC12 자동 해소", async () => {
    const second = await readJob();
    const e2 = await transition(a.seller, "jobs", "state", second, "job", "job_id", "TRN-JOB-20", "예약됨", "건너뜀", {}, { reason_code: "read_deadline_passed" });
    const e1 = await value("SELECT id v FROM state_events WHERE job_id=$1 AND transition_id='TRN-JOB-20'", [job]);
    const base = { seller_id: a.seller, kind: "collection_delayed", cause_domain: "connection", cause_id: connection, category: "연결·실행기", read_operation_kind: "order.collect", immediate_action: false, state: "열림" };
    await rejects("23514", () => insert("exceptions", { ...base, category: "연결/실행기" }));
    await rejects("23514", async () => {
      const e = await insert("exceptions", base);
      await insert("exception_job_evidence", { seller_id: a.seller, exception_id: e, job_id: job, state_event_id: e1, role: "opening_skip" });
    });
    const exception = await insert("exceptions", base);
    await insert("exception_job_evidence", { seller_id: a.seller, exception_id: exception, job_id: job, state_event_id: e1, role: "opening_skip" });
    await insert("exception_job_evidence", { seller_id: a.seller, exception_id: exception, job_id: second, state_event_id: e2, role: "opening_skip" }); await flush();
    await rejects("23505", () => insert("exceptions", base));
    await rejects("23514", () => insert("exceptions", { ...base, read_operation_kind: "미승인" }));
    await transition(a.seller, "exceptions", "state", exception, "exception", "exception_id", "TRN-EXC-01", "열림", "담당중");
    await rejects("23514", () => transition(a.seller, "exceptions", "state", exception, "exception", "exception_id", "TRN-EXC-12", "담당중", "자동해소됨"));
    const recovery = await readJob("order.collect", new Date(now.getTime() + 3600000));
    await transition(a.seller, "jobs", "state", recovery, "job", "job_id", "TRN-JOB-01", "예약됨", "실행중", { not_after: new Date(now.getTime() + 1800000), recovery_epoch: epoch });
    const success = await transition(a.seller, "jobs", "state", recovery, "job", "job_id", "TRN-JOB-07", "실행중", "성공");
    await insert("exception_job_evidence", { seller_id: a.seller, exception_id: exception, job_id: recovery, state_event_id: success, role: "resolving_success" });
    await transition(a.seller, "exceptions", "state", exception, "exception", "exception_id", "TRN-EXC-12", "담당중", "자동해소됨", { resolved_at: now }, { reason_code: "합성 원인 재검증 완료" });
    const general = await insert("exceptions", { ...base, kind: "기존 연결 예외", read_operation_kind: null });
    await transition(a.seller, "exceptions", "state", general, "exception", "exception_id", "TRN-EXC-01", "열림", "담당중");
    await transition(a.seller, "exceptions", "state", general, "exception", "exception_id", "TRN-EXC-12", "담당중", "자동해소됨", { resolved_at: now }, { reason_code: "합성 일반 원인 해소" });
  });
  await check("R51 최초 취소 수집 fallback·취소완료 교차 축·과거 run 대체 거부", async () => {
    const other = await insert("order_items", { seller_id: a.seller, order_id: order, sales_source_id: channelSource, external_order_item_id: id(), sale_option_id: option, ...await linked(db, a.seller, channelSource, option), quantity: 1, name_snapshot: "취소 합성", option_snapshot: "합성", external_status_raw: "CANCELLED", external_order_type: "SALE", external_observed_at: now, cancel_confirmed_at: now });
    const f = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: other, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
    const claim = await insert("claims", { seller_id: a.seller, order_item_id: other, sales_source_id: channelSource, connection_id: connection, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "CANCELLED", observed_at: now, cancel_state: "감지됨" });
    await rejects("23514", () => transition(a.seller, "claims", "cancel_state", claim, "cancel", "claim_id", "TRN-CAN-01", "감지됨", "취소완료", { closed_at: now }));
    await transition(a.seller, "fulfillment_runs", "state", f, "fulfillment", "fulfillment_id", "TRN-ORD-04", "신규", "발주보류");
    await transition(a.seller, "fulfillment_runs", "state", f, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", { stopped_at: now }, { terminal_time_source: "collection_confirmation" });
    await transition(a.seller, "claims", "cancel_state", claim, "cancel", "claim_id", "TRN-CAN-01", "감지됨", "취소완료", { closed_at: now }); await flush();
    assert.equal((await value("SELECT retention_base_at v FROM order_items WHERE id=$1", [other]) as Date).getTime(), now.getTime() + 720 * 3600000);
    await rejects("23514", async () => {
      await db.query("UPDATE fulfillment_runs SET ended_at=$1 WHERE id=$2", [now, f]);
      await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: other, kind: "primary", state: "신규", prior_run_id: f, option_snapshot: {}, components_snapshot: [] });
    });
    const old = await rev("order_items", item);
    await db.query("UPDATE fulfillment_runs SET ended_at=$1 WHERE id=$2", [now, run]);
    await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: item, kind: "primary", state: "신규", prior_run_id: run, option_snapshot: {}, components_snapshot: [] });
    assert(BigInt(await rev("order_items", item)) > BigInt(old));
  });
  await check("R49 owner closure receipt 공유는 재귀 진입 전55000·후보에 포함된 부모도 차단", async () => {
    const at = new Date("2018-12-01T01:00:00Z");
    const o = await insert("orders", { seller_id: a.seller, sales_source_id: a.source, external_order_id: id(), origin: "manual", ordered_at: at });
    const i = await insert("order_items", { seller_id: a.seller, order_id: o, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: option, ...await linked(db, a.seller, a.source, option), quantity: 1, name_snapshot: "기록 합성", option_snapshot: "합성", external_status_raw: "CANCELLED", external_order_type: "SALE", external_observed_at: at });
    const f = await insert("fulfillment_runs", { seller_id: a.seller, order_item_id: i, supplier_id: supplier, kind: "primary", state: "신규", option_snapshot: {}, components_snapshot: [] });
    await transition(a.seller, "fulfillment_runs", "state", f, "fulfillment", "fulfillment_id", "TRN-ORD-04", "신규", "발주보류", {}, { occurred_at: at });
    await transition(a.seller, "fulfillment_runs", "state", f, "fulfillment", "fulfillment_id", "TRN-ORD-07", "발주보류", "이행중단", { stopped_at: at }, { occurred_at: at, terminal_time_source: "channel" });
    const bt = await insert("purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: at, channel_snapshot: "portal", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
    const li = await insert("po_lines", { seller_id: a.seller, batch_id: bt, fulfillment_id: f, order_item_id: i, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: supplier });
    const key = id(), receipt = await value("SELECT so_insert_command_receipt('owner',$1,'requestAccountClosure',$2,'G09-owner') v", [a.user, key]);
    await insert("supplier_replies", { seller_id: a.seller, batch_id: bt, line_id: li, order_item_id: i, receipt_id: receipt, reply_kind: "confirm", reply_source: "owner", actor_user_id: a.user, client_request_uuid: key, request_digest: "G09-owner", occurred_at: at, result: "confirmed" });
    const kakao = await insert("kakao_connections", { user_id: a.user, provider_app_ref: id(), generation: 1, state: "linked", linked_at: now });
    await db.query("UPDATE users SET current_kakao_connection_id=$1 WHERE id=$2", [kakao, a.user]);
    // 계정 종료 receipt의 공유 참조 차단을 보는 직접 합성 자료다.
    const closure = await insert("account_closure_requests", { user_id: a.user, kakao_connection_id: kakao, connection_generation: 1, seller_id: a.seller, source: "owner", reason: "withdrawal", state: "accepted", device_revoke_state: "pending", provider_unlink_state: "pending", ledger_apply_state: "pending", owner_receipt_id: receipt, requested_at: now });
    await insert("account_closure_attempts", { user_id: a.user, closure_request_id: closure, sequence: 1, stage: "provider", started_at: now, outcome: "running" }); await flush();
    assert((await value("SELECT record_purge_due_at v FROM order_items WHERE id=$1", [i]) as Date) < now);
    await db.query("SET LOCAL ROLE sellerorder_owner");
    const count = await value("SELECT count(*) v FROM account_closure_requests");
    await rejects("55000", () => db.query("SELECT so_purge_record_primitive('order_item',$1)", [i]), /계정 종료/);
    assert.equal(await value("SELECT count(*) v FROM account_closure_requests"), count);
    assert.equal(await value("SELECT count(*) v FROM order_items WHERE id=$1", [i]), "1");
    await db.query("CREATE TEMP TABLE so_retention_delete_scope(table_name text,id uuid) ON COMMIT DROP");
    await db.query("INSERT INTO pg_temp.so_retention_delete_scope VALUES('account_closure_requests',$1)", [closure]);
    await rejects("55000", () => db.query("SELECT so_assert_retention_account_boundary($1)", [a.seller]), /계정 종료/);
    await db.query("DROP TABLE pg_temp.so_retention_delete_scope; RESET ROLE");
  });

  await check("R49 실제 FK NO ACTION catalog·동일 키 재삽입 허용/누락23503", async () => {
    assert.deepEqual((await db.query("SELECT confdeltype,condeferrable,condeferred FROM pg_constraint WHERE conrelid='order_items'::regclass AND conname='fk_071'")).rows[0], { confdeltype: "a", condeferrable: true, condeferred: true });
    const row = (await db.query("SELECT * FROM orders WHERE id=$1", [order])).rows[0];
    await rejects("23503", () => db.query("DELETE FROM orders WHERE id=$1", [order]));
    await db.query("DELETE FROM orders WHERE id=$1", [order]); await insert("orders", row); await flush();
  });
  await check("tenant 직접 root 잠금/설정·공개 전체 파기 gate", async () => {
    await db.query("SET LOCAL ROLE sellerorder_app"); await context(b.seller, b.user);
    await rejects("42501", () => db.query("SELECT so_lock_mutation_roots(ARRAY['products'],ARRAY[$1::uuid])", [product]));
    await rejects("42501", () => db.query("SELECT so_set_schedule_defaults($1,0,ARRAY['10:00'])", [settings]));
    await db.query("RESET ROLE"); await context(a.seller, a.user);
    await rejects("55000", () => db.query("SELECT so_purge_record('order_item',$1)", [item]));
  });
  await db.query("ROLLBACK");
  process.stdout.write(`G09 DB 직접 제약 ${passed}개 완료, 자료 rollback. 별도 실제 로그인/경합 시험과 BE/운영 실증은 구분합니다.\n`);
} finally { await db.end(); }
