import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { blocked, environment, outcome } from "./g11-test-env.ts";
import { columns, fixture, publish, templateContext } from "./supplier-template-test.ts";
import { changed, readyKnown, readyOnly } from "./schedule-count-fixture.ts";
import { linked } from "./order-link-fixture.ts";

// T277-140 차수의 전송 방식·전달 경로 고정, 자체 출고 전이, 보낼 발주 할 일(DB.md §24). 격리 PG17 전용.
type Row = Record<string, unknown>;
type Refused = (Error & { code: string; constraint?: string; stdout?: string; stderr?: string }) | undefined;
const target = "20261224020000_self_dispatch.sql";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 계약 문서의 SQL을 그대로 실행한다. 변이는 조건 하나를 바꾸며 바꿀 자리가 하나가 아니면 멈춘다.
function documented(label: string, names: string[], change?: [from: string, to: string]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  let source = found[1]!.split("\n```")[0]!;
  // 준비됨을 고정한 열(T277-301)은 뒤의 판이 더한다. 이 시험은 그 앞 판에서 돌므로 그 조건만 빼고, 전체 식은 verify-ready-count.ts가 실행한다.
  if (label === "remaining") source = changed(source, readyKnown, readyOnly);
  if (change) { assert.equal(source.split(change[0]).length, 2, `변이 위치 하나 필요: ${change[0]}`); source = source.replace(change[0], () => change[1]); }
  const text = source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (client: pg.Client, ...values: unknown[]) => client.query(text, values);
}
const e = await environment("selfdispatch"), empty = await environment("selfempty");
const before = await mkdtemp(join(tmpdir(), "sellerorder-self-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-self-through-"));
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
const visibility = createHash("sha256").update("자체 출고 합성 가림").digest();
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await e.migrate(before);
  const db = await e.client(), app = await e.client("sellerorder_app"), rival = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await db.query("COMMIT");
  type Who = typeof a;
  async function begin(client: pg.Client = app, role = "sellerorder_app", who: { seller: string | null; user: string } = a, level = "READ COMMITTED") {
    await client.query(`BEGIN ISOLATION LEVEL ${level}; SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  const snapshotBegin = (client: pg.Client = app, role = "sellerorder_app") => begin(client, role, a, "REPEATABLE READ");
  const transitions = new Map<string, Row>();
  const loadRules = async () => { transitions.clear(); for (const r of (await db.query("SELECT * FROM so_transition_rules()")).rows) transitions.set(r.transition_id, r); };
  // 상태를 바꾸고 같은 transaction에 사건을 남긴다. 서버의 StateChanges와 같은 순서다.
  async function move(client: pg.Client, key: string, transition_id: string, extra: Row = {}, event: Row = {}, who: Who = a) {
    const r = transitions.get(transition_id) as Record<string, string> | undefined; assert(r, transition_id);
    const at = (event.occurred_at as Date | undefined) ?? new Date(), names = Object.keys(extra);
    const changed = await client.query(`UPDATE ${r.target_table} SET ${r.state_column}=$2,version=version+1${names.map((k, i) => `,${k}=$${i + 4}`).join("")} WHERE id=$1 AND ${r.state_column}=$3 RETURNING version`, [key, r.to_state, r.from_state, ...names.map(k => extra[k])]);
    assert.equal(changed.rowCount, 1, `${transition_id}: 앞 상태가 아님`);
    await insert(client, "state_events", { seller_id: who.seller, domain: r.domain, [r.event_column!]: key, transition_id, from_state: r.from_state, to_state: r.to_state, aggregate_version: changed.rows[0].version, actor_type: "system", occurred_at: at, policy_revision: "T277-140", correlation_id: id(), ...event });
  }
  async function supplier(client: pg.Client, kind = "self", who: Who = a) {
    return insert(client, "suppliers", { seller_id: who.seller, name: "합성 공급처", kind, contact_ref: "합성 참조", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" });
  }
  let minute = 0;
  type Batch = { batch: string; supplier: string; item: string; run: string; line: string; product: string };
  // 상품 하나, 주문 하나가 든 차수. 배정까지 만들고 상태는 처음 그대로 둔다.
  async function order(client: pg.Client, batch: { id: string; supplier: string }, who: Who = a, option = who.option, assign = true) {
    const s = { seller_id: who.seller };
    const item = await insert(client, "order_items", { ...s, order_id: who.order, sales_source_id: who.source, external_order_item_id: id(), sale_option_id: option, ...await linked(client, s.seller_id, who.source, option), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
    const run = await insert(client, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: batch.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    await move(client, run, "TRN-ORD-01", {}, {}, who);
    const line = await insert(client, "po_lines", { ...s, batch_id: batch.id, fulfillment_id: run, order_item_id: item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: batch.supplier });
    if (assign) await insert(client, "po_assignments", { ...s, order_item_id: item, fulfillment_id: run, batch_id: batch.id, line_id: line });
    return { item, run, line };
  }
  async function dispatch(client: pg.Client, channel: string, more: Row = {}, who: Who = a, option = who.option, assign = true): Promise<Batch> {
    const owner = (more.supplier_id as string | undefined) ?? await supplier(client, channel === "self" ? "self" : "supplier", who);
    const batch = await insert(client, "purchase_orders", { seller_id: who.seller, supplier_id: owner, scheduled_at: new Date(Date.UTC(2026, 11, 14, 0, ++minute)), channel_snapshot: channel, mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
    return { batch, supplier: owner, product: who.product, ...await order(client, { id: batch, supplier: owner }, who, option, assign) };
  }
  // 출고할 목록에 오른 자체 출고 주문
  async function shipping(client: pg.Client, who: Who = a) {
    const x = await dispatch(client, "self", {}, who); await move(client, x.batch, "TRN-PO-01", {}, {}, who);
    await move(client, x.batch, "TRN-PO-30", { frozen_at: new Date() }, {}, who); await move(client, x.run, "TRN-ORD-37", {}, {}, who); return x;
  }
  // 공급사에 보낸 주문. 전달 결과는 이 시험의 대상이 아니라서 전송중에서 멈춘다.
  async function sent(client: pg.Client, channel = "trade_link", who: Who = a) {
    const x = await dispatch(client, channel, {}, who); await move(client, x.batch, "TRN-PO-01", {}, {}, who);
    await move(client, x.batch, "TRN-PO-03", { frozen_at: new Date() }, {}, who); await move(client, x.run, "TRN-ORD-08", {}, {}, who); return x;
  }
  // 실제로 전달된 것으로 적는다. 전달 시도, 사건, 차수의 세 값이 같은 시각을 가리킨다.
  async function deliver(client: pg.Client, batch: string) {
    const at = new Date(), proof = await insert(client, "delivery_attempts", { seller_id: a.seller, batch_id: batch, channel: "합성", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at });
    await move(client, batch, "TRN-PO-06", {}, { occurred_at: at });
    await client.query("UPDATE purchase_orders SET delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=(SELECT id FROM state_events WHERE batch_id=$1 AND transition_id='TRN-PO-06') WHERE id=$1", [batch, at, proof]);
  }
  // 전달됨 → 무응답 → 다시 보내기 → 전달실패. steps로 중간에서 멈춘다. 앞선 전달 시각은 그대로 남는다.
  async function resent(client: pg.Client, channel: string, steps = 3) {
    const x = await sent(client, channel); await deliver(client, x.batch); for (const step of ["TRN-PO-12", "TRN-PO-14", "TRN-PO-07"].slice(0, steps)) await move(client, x.batch, step);
    return x;
  }
  const claim = (client: pg.Client, item: string, who: Who = a) => insert(client, "claims", { seller_id: who.seller, order_item_id: item, sales_source_id: who.source, external_claim_key: id(), origin: "channel", kind: "cancel", external_status_raw: "합성", observed_at: new Date(), cancel_state: "감지됨" });
  const flush = (client: pg.Client) => client.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED");
  // 한 시도를 되돌리며 결과만 본다. 지연 검사까지 실행한다.
  async function attempt(client: pg.Client, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT attempt"); const error = (await outcome((async () => { await run(); await flush(client); })())).error as Refused;
    await client.query("ROLLBACK TO SAVEPOINT attempt"); return error;
  }
  function refused(error: Refused, message: string, label: string, code = "23514") {
    assert(error, `${label}: 거부되지 않음`); assert.equal(error.code, code, `${label}: ${error.message}`); assert(error.message.includes(message) || error.constraint === message, `${label}: ${error.message}`);
  }
  // 설치된 함수 본문에서 한 곳을 바꾼다. 되돌리는 것은 부르는 쪽의 ROLLBACK이다.
  async function without(name: string, from: string, to: string) {
    const f = (await db.query("SELECT prosrc,prosecdef,proconfig FROM pg_proc WHERE proname=$1", [name])).rows[0]; assert.equal(f.prosrc.split(from).length, 2, `변이 위치 하나 필요: ${from}`);
    await db.query(`CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql ${f.prosecdef ? "SECURITY DEFINER" : ""} ${(f.proconfig ?? []).map((x: string) => `SET ${x.replace("=", " TO ")}`).join(" ")} AS $mutation$${f.prosrc.replace(from, () => to)}$mutation$`);
  }
  async function home(client: pg.Client, more: { on_sale?: boolean; coverage?: Row; products?: string[] } = {}) {
    const s = { seller_id: a.seller }, common = { ...s, actor_user_id: a.user, visibility_digest: visibility };
    const source = await insert(client, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) });
    await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: source, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false });
    const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
    const root = await insert(client, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
    await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" });
    for (const dataset of ["products", "tasks", "dispatches"]) {
      const state = more.coverage?.[dataset] ?? "complete";
      await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: root, dataset, state, observed_as_of: new Date(), stale: state !== "complete" });
    }
    const rows = (await client.query("SELECT id,name,retired_at FROM products WHERE seller_id=$2 AND ($1::uuid[] IS NULL OR id=ANY($1)) ORDER BY id", [more.products ?? null, a.seller])).rows;
    for (const [n, p] of rows.entries()) await insert(client, "read_snapshot_products", { ...s, snapshot_id: root, product_id: p.id, product_name: p.name, normalized_name: p.name, registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, on_sale: p.retired_at ? false : more.on_sale ?? true });
    return root;
  }
  let position = 0;
  const task = (client: pg.Client, root: string, more: Row) => insert(client, "read_snapshot_tasks", { seller_id: a.seller, snapshot_id: root, action_key: "send_batch", target_kind: "batch", category: "발주·상품", relation: "product", urgent: false, position: ++position, ...more });
  const store = async (client: pg.Client, root: string, batch: string, more: Row = {}) => {
    const row = (await client.query("SELECT scheduled_at::text,state,delivered_at::text,delivery_attempt_id,delivery_evidence_event_id FROM purchase_orders WHERE id=$1", [batch])).rows[0];
    return insert(client, "read_snapshot_dispatches", { seller_id: a.seller, snapshot_id: root, batch_id: batch, scheduled_at: row.scheduled_at, batch_state: row.state, sent: row.delivered_at !== null, delivered_at: row.delivered_at, delivery_attempt_id: row.delivery_attempt_id, delivery_event_id: row.delivery_evidence_event_id, ...more });
  };
  // db:verify 단계에는 PG17 pg_dump가 없을 수 있어 카탈로그로 구조를 비교한다. OID는 DB마다 달라 넣지 않는다.
  const structure = async (client: pg.Client) => {
    const found: Record<string, unknown[]> = {};
    for (const [key, sql] of Object.entries({
      columns: "SELECT c.relname,a.attnum-(SELECT count(*) FROM pg_attribute d WHERE d.attrelid=c.oid AND d.attnum>0 AND d.attnum<a.attnum AND d.attisdropped) n,a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,a.attgenerated,pg_get_expr(d.adbin,d.adrelid) def,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2",
      constraints: "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n' ORDER BY 1,2",
      indexes: "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1", functions: "SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text,obj_description(p.oid) note FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1",
      triggers: "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2", policies: "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      tables: "SELECT relname,pg_get_userbyid(relowner) owner,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','v') ORDER BY 1",
    })) { found[key] = (await client.query(sql)).rows; assert(found[key].length > 0, key); }
    return found;
  };
  const catalog = async () => ({
    functions: (await db.query("SELECT oid,proname,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname NOT IN ('so_self_dispatch_guard','so_read_snapshot_task_products') ORDER BY oid")).rows,
    policies: (await db.query("SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies ORDER BY 1,2")).rows,
    acl: (await db.query("SELECT relname,relacl,relowner,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY 1")).rows,
    triggers: (await db.query("SELECT oid,tgname,tgenabled FROM pg_trigger WHERE tgname NOT IN ('z_self_dispatch','read_snapshot_task_products') ORDER BY oid")).rows,
  });

  // SD01: 직전 판의 자료. 할 일 저장의 거부를 하나씩 기록해 둔다(⑯에서 guard를 나눈 뒤 같은지 본다).
  await loadRules(); await begin();
  const product = (label: string) => insert(app, "products", { seller_id: a.seller, name: label }), option = (owner: string) => insert(app, "sale_options", { seller_id: a.seller, product_id: owner, name: "합성 옵션" });
  const second = await product("둘째 상품"), secondOption = await option(second), third = await product("셋째 상품"), absent = await product("snapshot에 없는 상품"), absentOption = await option(absent), archived = await product("보관할 상품"), archivedOption = await option(archived);
  const exception = async (item: string, cause_domain = "order_item") => { const key = await insert(app, "exceptions", { seller_id: a.seller, kind: "synthetic", cause_domain, cause_id: item, category: "발주", immediate_action: false, state: "열림" }); return key; };
  const cause = await exception(a.item), legacy = await dispatch(app, "portal", { scheduled_at: new Date(Date.now() - 60000) });
  const listing = await insert(app, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), product_name_raw: "판매 줄", option_text_raw: "기본", mapping_state: "발견됨" });
  await app.query("COMMIT");
  await db.query("BEGIN"); await templateContext(db, b, "sellerorder_owner");
  const foreignCause = await insert(db, "exceptions", { seller_id: b.seller, kind: "synthetic", cause_domain: "order_item", cause_id: b.item, category: "발주", immediate_action: false, state: "열림" }); await db.query("COMMIT");
  const present = [a.product, second, third], itemTask = (more: Row = {}) => ({ action_key: "review", target_kind: "order_item", target_id: a.item, product_ids: [a.product], exception_ids: [cause], ...more });
  const probes: [string, Row][] = [
    ["정상", itemTask()], ["정상: 여러 상품", itemTask({ product_ids: present })], ["정상: 상품 없음", itemTask({ product_ids: [], relation: "unrelated" })], ["정상: 연결 줄", { action_key: "connect", target_kind: "mapping_group", product_ids: [], relation: "unlinked_sale", listing_ids: [listing] }],
    ["snapshot에 없는 상품", itemTask({ product_ids: [absent] })], ["있는 상품과 없는 상품", itemTask({ product_ids: [a.product, absent] })], ["다른 판매자의 상품", itemTask({ product_ids: [b.product] })], ["없는 상품 ID", itemTask({ product_ids: [id()] })],
    ["중복 상품", itemTask({ product_ids: [a.product, a.product] })], ["NULL이 든 상품 배열", itemTask({ product_ids: [a.product, null] })], ["NULL 상품 배열", itemTask({ product_ids: null })], ["NULL 예외 배열", itemTask({ exception_ids: null })], ["NULL 판매 줄 배열", itemTask({ listing_ids: null })], ["NULL 작업 배열", itemTask({ job_ids: null })],
    ["NULL이 든 예외 배열", itemTask({ exception_ids: [cause, null] })], ["중복 예외", itemTask({ exception_ids: [cause, cause] })], ["다른 판매자의 예외", itemTask({ exception_ids: [foreignCause] })], ["없는 예외", itemTask({ exception_ids: [id()] })], ["없는 판매 줄", itemTask({ listing_ids: [id()] })], ["없는 작업", itemTask({ job_ids: [id()] })],
    ["상품이 없는데 상품 관계", itemTask({ product_ids: [] })], ["상품이 있는데 무관", itemTask({ relation: "unrelated" })], ["없는 대상", itemTask({ target_id: id() })], ["다른 판매자의 대상", itemTask({ target_id: b.item })], ["근거 없음", itemTask({ exception_ids: [] })],
    ["연결 줄에 snapshot에 없는 상품", { action_key: "connect", target_kind: "mapping_group", product_ids: [absent], listing_ids: [listing] }], ["판매 옵션에 snapshot에 없는 상품", { action_key: "stock", target_kind: "sale_option", target_id: absentOption, product_ids: [absent], derived_on_read: true }],
    // 두 규칙을 함께 어긴 입력이다. 상품 대조가 문장 끝으로 옮겨져 먼저 걸리는 문구가 다르므로 코드만 비교한다.
    ["둘 다 틀림: 다른 상품의 판매 옵션", { action_key: "stock", target_kind: "sale_option", target_id: secondOption, product_ids: [absent], derived_on_read: true }],
  ];
  const probe = async () => {
    await snapshotBegin(); const root = await home(app, { products: present }), found: Record<string, unknown> = {};
    for (const [label, row] of probes) { const error = await attempt(app, () => task(app, root, row)); found[label] = error ? { code: error.code, ...(label.startsWith("둘 다") ? {} : { message: error.message, constraint: error.constraint }) } : "저장됨"; }
    // 같은 문장의 여러 줄 가운데 하나만 틀려도 모두 거부한다.
    const many = await attempt(app, () => app.query("INSERT INTO read_snapshot_tasks(seller_id,snapshot_id,action_key,target_kind,target_id,category,relation,urgent,position,product_ids,exception_ids) SELECT $1,$2,'many'||n,'order_item',$3,'발주·상품','product',false,10000+n,CASE WHEN n=3 THEN ARRAY[$4::uuid] ELSE ARRAY[$5::uuid] END,ARRAY[$6::uuid] FROM generate_series(1,5) n", [a.seller, root, a.item, absent, a.product, cause]));
    found["여러 줄 중 하나"] = { code: many?.code, message: many?.message }; await app.query("ROLLBACK"); return found;
  };
  const oldRefusals = await probe();
  assert.equal(Object.values(oldRefusals).filter(x => x === "저장됨").length, 4); assert.deepEqual(Object.entries(oldRefusals).filter(([k, v]) => k.startsWith("정상") !== (v === "저장됨")), []);
  await snapshotBegin(); const oldRoot = await home(app); await store(app, oldRoot, legacy.batch);
  await insert(app, "read_snapshot_dispatch_items", { seller_id: a.seller, snapshot_id: oldRoot, batch_id: legacy.batch, order_item_id: legacy.item, product_id: a.product, sale_option_id: a.option }); await app.query("COMMIT");
  const original = await catalog(), originalStructure = await structure(db);

  await e.migrate(through); await e.migrate(through); await loadRules();
  const upgraded = await catalog(), upgradedStructure = await structure(db);
  assert.deepEqual((await db.query("SELECT channel_snapshot FROM read_snapshot_dispatches WHERE snapshot_id=$1", [oldRoot])).rows, [{ channel_snapshot: null }], "이 판 전의 행은 확인 안 됨");
  for (const key of ["policies", "acl", "triggers"] as const) assert.deepEqual(upgraded[key], original[key], key);
  const changedFunctions = upgraded.functions.filter((f, i) => { const old = original.functions[i]; assert.deepEqual({ ...f, prosrc: "" }, { ...old, prosrc: "" }); return f.prosrc !== old.prosrc; }).map(f => f.proname as string).sort();
  assert.deepEqual(changedFunctions, ["so_read_snapshot_guard", "so_snapshot_immutable", "so_transition_rules", "so_unmatched_cancel_event"]);
  await down(); assert.deepEqual(await catalog(), original); assert.deepEqual(await structure(db), originalStructure); await e.migrate(through); assert.deepEqual(await catalog(), upgraded);
  await empty.migrate(through); const blank = await empty.client(); assert.deepEqual(await structure(blank), upgradedStructure); assert.deepEqual(await structure(db), upgradedStructure);
  process.stdout.write("통과 SD01 up/down/up, 빈 DB와 직전 판 upgrade의 구조 같음, 바뀐 기존 함수 넷뿐·속성과 권한 변경 0, 이전 snapshot의 전달 경로는 NULL\n");

  // SD02: 전송 방식은 처음부터, 나머지는 전과 같이 발송 확정 뒤에 고정한다.
  await begin(); const open = await dispatch(app, "manual"), other = await supplier(app, "supplier");
  const bare = await insert(app, "purchase_orders", { seller_id: a.seller, supplier_id: open.supplier, scheduled_at: new Date("2026-12-21T00:00:00Z"), channel_snapshot: "manual", mode_snapshot: "review", template_revision: 0, send_idempotency_key: id(), state: "차수열림" }); await app.query("COMMIT");
  const set = (column: string, value: unknown) => () => app.query(`UPDATE purchase_orders SET ${column}=$2 WHERE id=$1`, [open.batch, value]);
  const modeMessage = "차수 생성 때 고정한 전송 방식 변경 금지", frozenMessage = "발송 확정 차수 snapshot 변경 금지";
  await begin(); refused(await attempt(app, set("mode_snapshot", "automatic")), modeMessage, "열린 차수의 전송 방식");
  assert.equal(await attempt(app, set("mode_snapshot", "review")), undefined, "같은 값");
  const others: [string, unknown][] = [["supplier_id", other], ["scheduled_at", new Date("2026-12-20T00:00:00Z")], ["channel_snapshot", "trade_link"], ["template_revision", 3]];
  for (const [column, value] of others) assert.equal(await attempt(app, () => app.query(`UPDATE purchase_orders SET ${column}=$2 WHERE id=$1`, [column === "supplier_id" ? bare : open.batch, value])), undefined, `발송 확정 전 ${column}`);
  await app.query("UPDATE suppliers SET send_mode='automatic' WHERE id=$1", [open.supplier]); assert.equal((await app.query("SELECT mode_snapshot FROM purchase_orders WHERE id=$1", [open.batch])).rows[0].mode_snapshot, "review");
  await move(app, open.batch, "TRN-PO-01"); refused(await attempt(app, set("mode_snapshot", "automatic")), modeMessage, "전송전확인의 전송 방식");
  refused(await attempt(app, () => move(app, open.batch, "TRN-PO-02", { mode_snapshot: "automatic" })), modeMessage, "상태와 함께 바꾼 전송 방식");
  await app.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [open.batch]); await move(app, open.batch, "TRN-PO-02"); await flush(app);
  refused(await attempt(app, set("mode_snapshot", "automatic")), modeMessage, "확정 뒤 전송 방식");
  for (const [column, value] of [...others, ["frozen_at", null]] as [string, unknown][]) refused(await attempt(app, set(column, value)), frozenMessage, `발송 확정 뒤 ${column}`);
  await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_snapshot_immutable", "IF NEW.mode_snapshot IS DISTINCT FROM OLD.mode_snapshot THEN", "IF false THEN");
  assert.equal(await attempt(db, () => db.query("UPDATE purchase_orders SET mode_snapshot='automatic' WHERE id=$1", [open.batch])), undefined, "규칙을 빼도 거부가 남음"); await db.query("ROLLBACK");
  process.stdout.write("통과 SD02 열린 차수의 전송 방식 변경 거부(변이 1종), 같은 값·상태·발송 확정 허용, 공급처 전송 방식을 바꿔도 열린 차수 유지, 나머지 네 값은 전과 같이 확정 뒤에만 고정\n");

  // SD03: 홈 snapshot의 전달 경로
  await begin(); const routes = new Map<string, Batch>(); for (const channel of ["trade_link", "manual", "self", "portal_notification"]) routes.set(channel, await dispatch(app, channel)); await app.query("COMMIT");
  await snapshotBegin(); const pages = await home(app);
  // 이 열을 모르는 지금 서버의 INSERT(packages/server/src/read-snapshot.ts newHome). 열 목록을 그대로 옮겼다.
  await app.query("INSERT INTO read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id) SELECT b.seller_id,$1,b.id,b.scheduled_at,b.state,b.delivered_at IS NOT NULL,b.delivered_at,b.delivery_attempt_id,b.delivery_evidence_event_id FROM purchase_orders b WHERE b.id=ANY($2)", [pages, [routes.get("trade_link")!.batch, routes.get("self")!.batch]]);
  await store(app, pages, routes.get("manual")!.batch, { channel_snapshot: "manual" }); await store(app, pages, routes.get("portal_notification")!.batch);
  refused(await attempt(app, () => store(app, pages, open.batch, { channel_snapshot: "trade_link" })), "현재 차수 전달 경로 불일치", "원본과 다른 전달 경로");
  await app.query("COMMIT");
  const routeSql = documented("dispatch-route", ["seller", "snapshot"]);
  const page = async (offset: number) => { await begin(); const rows = (await app.query("SELECT batch_id,channel_snapshot,batch_state FROM read_snapshot_dispatches WHERE snapshot_id=$1 ORDER BY scheduled_at,batch_id LIMIT 2 OFFSET $2", [pages, offset])).rows; await app.query("COMMIT"); return rows; };
  const firstPages = [await page(0), await page(2)]; assert.deepEqual(firstPages.flat().map(x => x.channel_snapshot), ["trade_link", "manual", "self", "portal_notification"]);
  await begin(); assert.equal((await app.query("UPDATE purchase_orders SET channel_snapshot='manual' WHERE id=ANY($1) RETURNING id", [[routes.get("trade_link")!.batch, routes.get("portal_notification")!.batch]])).rowCount, 2); await app.query("COMMIT");
  assert.deepEqual([await page(0), await page(2)], firstPages, "원본이 바뀌어도 같은 snapshot");
  const route = async (root: string) => { await begin(); const rows = (await routeSql(app, a.seller, root)).rows; await app.query("COMMIT"); return new Map(rows.map(x => [x.batch_id as string, x.route as string])); };
  const known = await route(pages); assert.deepEqual([...routes].map(([, x]) => known.get(x.batch)), ["trade_link", "manual", "self", "unknown"]); assert.deepEqual([...(await route(oldRoot)).values()], ["unknown"]);
  await snapshotBegin(); const freshPages = await home(app); await store(app, freshPages, routes.get("trade_link")!.batch); await app.query("COMMIT"); assert.deepEqual([...(await route(freshPages)).values()], ["manual"]);
  await snapshotBegin(db, "sellerorder_owner"); await without("so_read_snapshot_guard", "IF NEW.channel_snapshot IS DISTINCT FROM b.channel_snapshot THEN", "IF false THEN"); const looseRoot = await home(db);
  assert.equal(await attempt(db, () => store(db, looseRoot, open.batch, { channel_snapshot: "trade_link" })), undefined, "규칙을 빼도 거부가 남음"); await db.query("ROLLBACK");
  process.stdout.write("통과 SD03 지금 서버의 INSERT는 원본 값으로 채움, 다른 값 거부(변이 1종), 두 페이지 사이 원본 변경에도 같은 값·새 snapshot만 반영, 이전 snapshot과 세 값 밖은 확인 안 됨\n");

  // SD04: 자체 출고 전용 전이와 금지 전이
  const shipOnly = "발송 확정한 자체 출고 차수의 주문만 가능한 전이", direct = "발송 확정한 자체 출고 차수만 바로 확인완료", noSend = "자체 출고 차수의 검토·전송 금지", noReturn = "자체 출고 주문의 발주전송됨 복귀 금지";
  // 변이: guard의 trigger를 끄면 같은 시도가 통과한다. 거부한 것이 이 guard임을 확인한다.
  const off = async (table: string) => { await db.query(`ALTER TABLE ${table} DISABLE TRIGGER z_self_dispatch`); };
  const cases: [string, string, "claims" | "fulfillment_runs" | "purchase_orders", string, (client: pg.Client) => Promise<() => Promise<unknown>>][] = [];
  for (const channel of ["trade_link", "manual", "portal"]) {
    cases.push([`${channel} TRN-PO-30`, direct, "purchase_orders", channel, async c => { const x = await dispatch(c, channel); await move(c, x.batch, "TRN-PO-01"); return () => move(c, x.batch, "TRN-PO-30", { frozen_at: new Date() }); }]);
    cases.push([`${channel} TRN-ORD-37`, shipOnly, "fulfillment_runs", channel, async c => { const x = await dispatch(c, channel, { frozen_at: null }); return () => move(c, x.run, "TRN-ORD-37"); }]);
    cases.push([`${channel} TRN-CAN-28`, shipOnly, "claims", channel, async c => { const x = await sent(c, channel), k = await claim(c, x.item); return () => move(c, k, "TRN-CAN-28"); }]);
    cases.push([`${channel} TRN-ORD-38`, shipOnly, "fulfillment_runs", channel, async c => { const x = await sent(c, channel); await move(c, x.run, "TRN-ORD-12"); return () => move(c, x.run, "TRN-ORD-38"); }]);
    cases.push([`${channel} TRN-ORD-39`, shipOnly, "fulfillment_runs", channel, async c => { const x = await sent(c, channel); await move(c, x.run, "TRN-ORD-12"); await move(c, x.run, "TRN-ORD-14"); return () => move(c, x.run, "TRN-ORD-39"); }]);
  }
  for (const [transition, message] of [["TRN-PO-02", noSend], ["TRN-PO-03", noSend]] as const) cases.push([`self ${transition}`, message, "purchase_orders", "self", async c => { const x = await dispatch(c, "self"); await move(c, x.batch, "TRN-PO-01"); return () => move(c, x.batch, transition); }]);
  cases.push(["self TRN-ORD-30", noReturn, "fulfillment_runs", "self", async c => { const x = await shipping(c); await move(c, x.run, "TRN-ORD-13"); return () => move(c, x.run, "TRN-ORD-30"); }]);
  cases.push(["self TRN-ORD-29", noReturn, "fulfillment_runs", "self", async c => { const x = await shipping(c); await move(c, x.run, "TRN-ORD-13"); await move(c, x.run, "TRN-ORD-14"); return () => move(c, x.run, "TRN-ORD-29"); }]);
  cases.push(["배정을 지운 self TRN-ORD-30", noReturn, "fulfillment_runs", "self", async c => { const x = await shipping(c); await move(c, x.run, "TRN-ORD-13"); await c.query("DELETE FROM po_assignments WHERE order_item_id=$1", [x.item]); return () => move(c, x.run, "TRN-ORD-30"); }]);
  cases.push(["배정을 지운 self TRN-ORD-38", shipOnly, "fulfillment_runs", "self", async c => { const x = await shipping(c); await move(c, x.run, "TRN-ORD-13"); await c.query("DELETE FROM po_assignments WHERE order_item_id=$1", [x.item]); return () => move(c, x.run, "TRN-ORD-38"); }]);
  cases.push(["차수에 없는 주문 TRN-ORD-37", shipOnly, "fulfillment_runs", "self", async c => { const x = await dispatch(c, "self", {}, a, a.option, false); return () => move(c, x.run, "TRN-ORD-37"); }]);
  cases.push(["차수에 없는 주문 TRN-CAN-28", shipOnly, "claims", "self", async c => { const x = await dispatch(c, "self", {}, a, a.option, false), k = await claim(c, x.item); return () => move(c, k, "TRN-CAN-28"); }]);
  // 발송 확정 전의 자체 출고. 확정하지 않으면 뒤에 경로를 바꿀 수 있다(SD05).
  cases.push(["확정 전 self TRN-PO-30", direct, "purchase_orders", "self", async c => { const x = await dispatch(c, "self"); await move(c, x.batch, "TRN-PO-01"); return () => move(c, x.batch, "TRN-PO-30"); }]);
  cases.push(["확정 전 self TRN-ORD-37", shipOnly, "fulfillment_runs", "self", async c => { const x = await dispatch(c, "self"); return () => move(c, x.run, "TRN-ORD-37"); }]);
  // 공급처의 지금 종류가 아니라 차수에 고정한 값으로 가른다.
  cases.push(["공급처를 자체 출고로 바꾼 manual TRN-PO-30", direct, "purchase_orders", "manual", async c => { const x = await dispatch(c, "manual"); await move(c, x.batch, "TRN-PO-01"); await c.query("UPDATE suppliers SET kind='self' WHERE id=$1", [x.supplier]); return () => move(c, x.batch, "TRN-PO-30", { frozen_at: new Date() }); }]);
  // 한 주문이 여러 차수를 거쳤으면 지금 배정된 차수로 가른다.
  const reassign = async (c: pg.Client, x: Batch, to: string) => {
    const next = await dispatch(c, to, {}, a, a.option, false);
    const line = await insert(c, "po_lines", { seller_id: a.seller, batch_id: next.batch, fulfillment_id: x.run, order_item_id: x.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: next.supplier });
    await c.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [x.item, next.batch, line]);
    await c.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [next.batch]); return next;
  };
  cases.push(["전에 self였고 지금은 manual TRN-ORD-37", shipOnly, "fulfillment_runs", "self", async c => { const x = await dispatch(c, "self"); await reassign(c, x, "manual"); return () => move(c, x.run, "TRN-ORD-37"); }]);
  for (const [label, message, table, , arrange] of cases) {
    // 배정 삭제는 앱 역할에 권한이 없어 owner로 만든다.
    const [client, role] = label.startsWith("배정을 지운") ? [db, "sellerorder_owner"] : [app, "sellerorder_app"];
    await begin(client, role); const run = await arrange(client); refused(await attempt(client, run), message, label); await client.query("ROLLBACK");
    await begin(db, "sellerorder_owner"); await off(table); const loose = await arrange(db); assert.equal((await outcome(loose())).error, undefined, `${label}: guard를 꺼도 거부가 남음`); await db.query("ROLLBACK");
  }
  // 통과해야 하는 흐름. 지연 검사를 모두 실행하고 commit한다.
  const flow = async (label: string, run: () => Promise<unknown>) => { await begin(); await run(); await flush(app); await app.query("COMMIT").catch((error: unknown) => { throw new Error(label, { cause: error }); }); };
  const states = async (x: Batch, k?: string) => (await db.query("SELECT p.state batch,f.state run,(SELECT cancel_state FROM claims WHERE id=$3) cancel FROM purchase_orders p,fulfillment_runs f WHERE p.id=$1 AND f.id=$2", [x.batch, x.run, k ?? null])).rows[0];
  let x!: Batch, k!: string;
  await flow("SCN-PO-19", async () => { x = await shipping(app); }); assert.deepEqual(await states(x), { batch: "확인완료", run: "공급사확인", cancel: null });
  assert.deepEqual((await db.query("SELECT delivered_at,confirmed_at,frozen_at IS NOT NULL frozen FROM purchase_orders WHERE id=$1", [x.batch])).rows[0], { delivered_at: null, confirmed_at: null, frozen: true });
  await flow("SCN-CAN-17", async () => { x = await shipping(app); k = await claim(app, x.item); await move(app, x.run, "TRN-ORD-13"); await move(app, k, "TRN-CAN-28"); await move(app, x.run, "TRN-ORD-14"); await move(app, k, "TRN-CAN-07"); }); assert.deepEqual(await states(x, k), { batch: "확인완료", run: "출고중지됨", cancel: "판매처처리가능" });
  await flow("답하기 전 철회", async () => { x = await shipping(app); k = await claim(app, x.item); await move(app, x.run, "TRN-ORD-13"); await move(app, k, "TRN-CAN-28"); await move(app, k, "TRN-CAN-30"); await move(app, x.run, "TRN-ORD-38"); }); assert.deepEqual(await states(x, k), { batch: "확인완료", run: "공급사확인", cancel: "고객철회됨" });
  await flow("SCN-ORD-21", async () => { x = await shipping(app); await move(app, x.run, "TRN-ORD-13"); await move(app, x.run, "TRN-ORD-14"); await move(app, x.run, "TRN-ORD-39"); await move(app, x.run, "TRN-ORD-11"); }); assert.equal((await states(x)).run, "송장수령");
  await flow("판매처가 이미 취소 완료", async () => { x = await shipping(app); k = await claim(app, x.item); const at = new Date(); await move(app, x.run, "TRN-ORD-13"); await move(app, k, "TRN-CAN-28"); await move(app, x.run, "TRN-ORD-14"); await move(app, x.run, "TRN-ORD-28", { stopped_at: at }, { occurred_at: at, terminal_time_source: "channel" }); await move(app, k, "TRN-CAN-29", { closed_at: at }, { occurred_at: at }); }); assert.deepEqual(await states(x, k), { batch: "확인완료", run: "이행중단", cancel: "취소완료" });
  await flow("외부 공급사 철회", async () => { x = await sent(app); await move(app, x.run, "TRN-ORD-12"); await move(app, x.run, "TRN-ORD-30"); await move(app, x.run, "TRN-ORD-12"); await move(app, x.run, "TRN-ORD-14"); await move(app, x.run, "TRN-ORD-29"); }); assert.equal((await states(x)).run, "발주전송됨");
  // CAN-29·30은 외부 공급사 주문에서도 된다.
  await begin(); x = await sent(app); k = await claim(app, x.item); await move(app, x.run, "TRN-ORD-12"); await move(app, k, "TRN-CAN-03"); await move(app, k, "TRN-CAN-06"); assert.equal(await attempt(app, () => move(app, k, "TRN-CAN-30")), undefined); await app.query("ROLLBACK");
  await begin(); x = await dispatch(app, "manual"); await reassign(app, x, "self"); assert.equal(await attempt(app, () => move(app, x.run, "TRN-ORD-37")), undefined, "전에 manual이었고 지금은 self"); await app.query("ROLLBACK");
  // 배정된 이행이 끝나고 새 이행이 생겼다. 배정은 아직 옛 이행의 것이라 새 이행을 자체 출고로 보지 않는다.
  const renewed = async (client: pg.Client) => {
    const old = await dispatch(client, "self"); await client.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [old.batch]); await move(client, old.run, "TRN-ORD-05"); const at = new Date(); await move(client, old.run, "TRN-ORD-07", { stopped_at: at }, { occurred_at: at, terminal_time_source: "channel" }); await flush(client); await client.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [old.run]);
    const run = await insert(client, "fulfillment_runs", { seller_id: a.seller, order_item_id: old.item, supplier_id: old.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await move(client, run, "TRN-ORD-01"); return run;
  };
  await begin(); const fresh = await renewed(app); refused(await attempt(app, () => move(app, fresh, "TRN-ORD-37")), shipOnly, "배정과 다른 이행"); await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_self_dispatch_guard", " AND (run IS NULL OR a.fulfillment_id=run)", ""); const freshLoose = await renewed(db); assert.equal(await attempt(db, () => move(db, freshLoose, "TRN-ORD-37")), undefined, "같은 이행 조건을 빼도 거부가 남음"); await db.query("ROLLBACK");
  // 배정이 없을 때 보는 옛 차수도 확정한 자체 출고만이다. 확정하지 않은 self 값은 뒤에 바뀔 수 있어 근거가 아니다.
  const unsettled = async (client: pg.Client) => {
    const y = await dispatch(client, "manual"); await move(client, y.run, "TRN-ORD-08"); await move(client, y.run, "TRN-ORD-12"); await client.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [y.batch]); await client.query("DELETE FROM po_assignments WHERE order_item_id=$1", [y.item]); return y.run;
  };
  await begin(db, "sellerorder_owner"); let returning = await unsettled(db); assert.equal(await attempt(db, () => move(db, returning, "TRN-ORD-30")), undefined, "확정하지 않은 옛 차수"); await db.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_self_dispatch_guard", "bool_or(p.channel_snapshot='self' AND p.frozen_at IS NOT NULL)", "bool_or(p.channel_snapshot='self')"); returning = await unsettled(db); refused(await attempt(db, () => move(db, returning, "TRN-ORD-30")), noReturn, "옛 차수의 확정 조건 변이가 드러나지 않음"); await db.query("ROLLBACK");
  // 다른 판매자의 자체 출고 차수는 이 판매자의 판정에 쓰이지 않는다.
  await begin(app, "sellerorder_app", b); const theirs = await shipping(app, b); await app.query("COMMIT");
  await begin(); const mine = await dispatch(app, "manual"); refused(await attempt(app, () => move(app, mine.run, "TRN-ORD-37")), shipOnly, "다른 판매자의 self"); assert.equal((await app.query("SELECT count(*)::int n FROM purchase_orders WHERE id=$1", [theirs.batch])).rows[0].n, 0);
  assert((await outcome(insert(app, "po_assignments", { seller_id: a.seller, order_item_id: mine.item, fulfillment_id: mine.run, batch_id: theirs.batch, line_id: theirs.line }))).error, "다른 판매자 차수에 배정됨"); await app.query("ROLLBACK");
  process.stdout.write(`통과 SD04 새 전이 7종의 흐름 commit, 거부 ${cases.length}종과 변이 ${cases.length}종(guard를 끄면 통과), 지금 배정된 차수와 같은 이행으로만 판정(변이 2종)·다른 판매자 비간섭\n`);

  // SD05: 발송 확정을 요구하지 않으면 출고할 목록에 오른 뒤 전달 경로가 바뀐다.
  await begin(); const settled = await shipping(app); refused(await attempt(app, () => app.query("UPDATE purchase_orders SET channel_snapshot='manual' WHERE id=$1", [settled.batch])), frozenMessage, "확인완료 뒤 경로 변경"); await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_self_dispatch_guard", "NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL", "NEW.channel_snapshot='self'");
  // 이 변이 안에서만 확인하는 빈틈이다. 설치된 guard는 위에서 거부한다.
  const gap = await dispatch(db, "self"); await move(db, gap.batch, "TRN-PO-01"); await move(db, gap.batch, "TRN-PO-30"); await flush(db);
  assert.equal(await attempt(db, () => db.query("UPDATE purchase_orders SET channel_snapshot='manual' WHERE id=$1", [gap.batch])), undefined, "빈틈이 재현되지 않음"); await db.query("ROLLBACK");
  // 발송 확정은 상태보다 먼저 하거나 한 UPDATE로 같이 한다(SD04의 흐름은 한 UPDATE).
  await begin(); const early = await dispatch(app, "self"); await app.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [early.batch]); await move(app, early.batch, "TRN-PO-01"); assert.equal(await attempt(app, () => move(app, early.batch, "TRN-PO-30")), undefined, "먼저 확정"); await app.query("ROLLBACK");
  // 양식이 등록된 자체 출고 공급처는 확정할 때 양식 snapshot이 있어야 한다.
  await begin(); const s = { seller_id: a.seller }, own = await supplier(app), made = await insert(app, "products", { ...s, name: "직접 보내는 상품", default_supplier_id: own }), madeOption = await option(made), sku = await insert(app, "skus", { ...s, code: id(), name: "직접 보내는 SKU", supplier_id: own });
  await insert(app, "option_components", { ...s, sale_option_id: madeOption, sku_id: sku, units: 1 }); const formed = await dispatch(app, "self", { supplier_id: own }, a, madeOption); await publish(app, formed.supplier, undefined, columns().map(c => ({ ...c, required: false }))); await move(app, formed.batch, "TRN-PO-01");
  refused(await attempt(app, () => move(app, formed.batch, "TRN-PO-30", { frozen_at: new Date() })), "동결 차수/양식판/날짜 snapshot 불일치", "양식 snapshot이 없는 자체 출고");
  const form = (await app.query("SELECT so_create_batch_template_snapshot($1,(SELECT mutation_revision FROM purchase_orders WHERE id=$1)) id", [formed.batch])).rows[0].id as string;
  await move(app, formed.batch, "TRN-PO-30", { frozen_at: new Date(), template_snapshot_id: form, template_revision: 1 }); await move(app, formed.run, "TRN-ORD-37"); await flush(app); await app.query("COMMIT");
  process.stdout.write("통과 SD05 TRN-PO-30 뒤에는 전달 경로 고정. 발송 확정 조건을 빼면 확인완료 차수의 경로가 바뀌는 것을 재현. 먼저 확정하거나 한 UPDATE로 같이 확정 가능, 양식이 있는 공급처는 양식 snapshot이 없으면 거부·있으면 통과\n");

  // SD06: 동시 변경. 상품주문→차수 순서로 잠그므로 뒤에 온 쪽이 기다리고, 기다린 뒤에는 앞 결과로 판정한다.
  const pid = async (client: pg.Client) => (await client.query("SELECT pg_backend_pid() pid")).rows[0].pid as number, [mePid, rivalPid] = [await pid(app), await pid(rival)];
  await begin(); const race = await dispatch(app, "self"); await move(app, race.batch, "TRN-PO-01"); await app.query("COMMIT");
  await begin(rival); await rival.query("UPDATE purchase_orders SET channel_snapshot='manual',frozen_at=clock_timestamp() WHERE id=$1", [race.batch]);
  await begin(); const waiting = outcome(move(app, race.run, "TRN-ORD-37")); await blocked(db, mePid, rivalPid); await rival.query("COMMIT"); refused((await waiting).error as Refused, shipOnly, "기다린 뒤 바뀐 경로"); await app.query("ROLLBACK");
  await begin(); const held = await shipping(app); await app.query("COMMIT");
  await begin(); await app.query("SELECT id FROM order_items WHERE id=$1 FOR UPDATE", [held.item]); await move(app, held.run, "TRN-ORD-13");
  await begin(rival); const cancel = claim(rival, held.item).then(key => move(rival, key, "TRN-CAN-28")); const cancelled = outcome(cancel); await blocked(db, rivalPid, mePid); await app.query("COMMIT"); assert.equal((await cancelled).error, undefined); await rival.query("COMMIT");
  // 같은 주문의 이행과 차수를 서로 다른 transaction이 바꾸는 왕복 20번에서 교착이 없다.
  await begin(); const busy = await shipping(app); await app.query("COMMIT");
  await Promise.all([(async () => { for (let n = 0; n < 20; n++) { await begin(); await app.query("SELECT id FROM order_items WHERE id=$1 FOR UPDATE", [busy.item]); await move(app, busy.run, n % 2 ? "TRN-ORD-38" : "TRN-ORD-13"); await app.query("COMMIT"); } })(),
    (async () => { for (let n = 0; n < 20; n++) { await begin(rival); await rival.query("SELECT id FROM order_items WHERE id=$1 FOR UPDATE", [busy.item]); await rival.query("UPDATE purchase_orders SET completed_at=clock_timestamp() WHERE id=$1", [busy.batch]); await rival.query("COMMIT"); } })()]);
  process.stdout.write("통과 SD06 동시 변경: 실제 PG 잠금 대기 뒤 앞 결과로 판정, 취소와 이행 동시 변경 직렬화, 왕복 20번 교착 0\n");

  // SD07: 상품 연결 전 취소(TRN-ORD-34)의 전송 이력에 자체 출고가 든다.
  const history = "동일 상품주문 전체 run 전송/전달/발송 이력 금지";
  async function unmatched(client: pg.Client, item?: string) {
    const s = { seller_id: a.seller }, at = new Date();
    const owned = item ?? await insert(client, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
    const run = await insert(client, "fulfillment_runs", { ...s, order_item_id: owned, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await move(client, run, "TRN-ORD-02");
    const key = await claim(client, owned); await move(client, key, "TRN-CAN-01", { closed_at: at }, { occurred_at: at }); await move(client, run, "TRN-ORD-34", { stopped_at: at }, { occurred_at: at, terminal_time_source: "channel" }); await client.query("SET CONSTRAINTS unmatched_cancel_event IMMEDIATE");
  }
  // 앞 이행이 출고할 목록에 올랐다가 끝난 주문. 주문이 오른 것과 차수가 오른 것을 따로 본다.
  const finished = async (client: pg.Client, listed: boolean) => {
    const y = await dispatch(client, "self"); await move(client, y.batch, "TRN-PO-01"); await move(client, y.batch, "TRN-PO-30", { frozen_at: new Date() });
    if (listed) { await move(client, y.run, "TRN-ORD-37"); await move(client, y.run, "TRN-ORD-17"); const at = new Date(); await move(client, y.run, "TRN-ORD-19", { stopped_at: at }, { occurred_at: at }); } else { await move(client, y.run, "TRN-ORD-05"); const at = new Date(); await move(client, y.run, "TRN-ORD-07", { stopped_at: at }, { occurred_at: at }); }
    await client.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [y.run]); return y.item;
  };
  const only = "SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id\n  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'", batchOnly = "AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'";
  const attemptUnmatched = async (client: pg.Client, item?: string) => { await client.query("SAVEPOINT attempt"); const error = (await outcome(unmatched(client, item))).error as Refused; await client.query("ROLLBACK TO SAVEPOINT attempt"); return error; };
  await begin(); assert.equal(await attemptUnmatched(app), undefined, "이력이 없는 주문"); for (const listed of [true, false]) refused(await attemptUnmatched(app, await finished(app, listed)), history, `자체 출고 이력 ${listed}`); await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_unmatched_cancel_event", batchOnly, "AND false"); assert.equal(await attemptUnmatched(db, await finished(db, false)), undefined, "차수 조건을 빼도 거부가 남음"); refused(await attemptUnmatched(db, await finished(db, true)), history, "주문 조건만 남김"); await db.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await without("so_unmatched_cancel_event", only, "SELECT 1 WHERE false"); await without("so_unmatched_cancel_event", batchOnly, "AND false"); assert.equal(await attemptUnmatched(db, await finished(db, true)), undefined, "두 조건을 빼도 거부가 남음"); await db.query("ROLLBACK");
  process.stdout.write("통과 SD07 상품 연결 전 취소: 자체 출고 이력이 있으면 거부(변이 2종), 이력이 없으면 전과 같음\n");

  // SD08: 보낼 발주 할 일
  await begin(); await app.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [archived]);
  const send = await dispatch(app, "manual"), extra = await order(app, { id: send.batch, supplier: send.supplier }, a, secondOption), kept = await dispatch(app, "manual", {}, a, archivedOption), linkedBatch = await dispatch(app, "trade_link"), dropped = await dispatch(app, "manual"), done = await shipping(app);
  await move(app, dropped.batch, "TRN-PO-01"); await move(app, dropped.batch, "TRN-PO-15"); const [answered, silent, resending, failedAgain, failedFile] = [await resent(app, "trade_link", 0), await resent(app, "trade_link", 1), await resent(app, "trade_link", 2), await resent(app, "trade_link"), await resent(app, "manual")];
  const failedFirst = await sent(app); await move(app, failedFirst.batch, "TRN-PO-07"); assert.equal((await app.query("SELECT count(*)::int n FROM purchase_orders WHERE id=ANY($1) AND delivered_at IS NOT NULL AND state='전달실패'", [[failedAgain.batch, failedFile.batch]])).rows[0].n, 2);
  const batchCause = await exception(done.batch, "batch"), oldCause = await exception(legacy.batch, "batch"); await app.query("COMMIT"); assert(extra.item);
  const work = (batch: string, more: Row = {}) => ({ target_id: batch, product_ids: [a.product], derived_on_read: true, ...more });
  await snapshotBegin(); const jobs = await home(app);
  for (const [label, row] of [["파일로 전할 발주", work(send.batch, { product_ids: [a.product, second] })], ["긴급과 기한", work(send.batch, { product_ids: [a.product, second], urgent: true, due_at: new Date() })], ["연결 거래", work(linkedBatch.batch)], ["보관한 상품이 든 발주", work(kept.batch, { product_ids: [archived] })], ["다시 보내다 실패한 연결 거래", work(failedAgain.batch)], ["다시 보내다 실패한 파일", work(failedFile.batch)], ["처음 보내다 실패", work(failedFirst.batch)], ["예외가 근거인 옛 경로", { target_id: legacy.batch, product_ids: [a.product], exception_ids: [oldCause] }]] as [string, Row][]) assert.equal(await attempt(app, () => task(app, jobs, row)), undefined, label);
  await app.query("ROLLBACK");
  const evidence = "read_snapshot_tasks_evidence", guardName = "so_read_snapshot_guard";
  const denials: [string, Row, string, [string, string]][] = [
    ["자체 출고", work(done.batch), "자체 출고 차수의 발주 할 일 금지", ["IF b.channel_snapshot='self' THEN", "IF false THEN"]],
    ["예외가 근거인 자체 출고", { target_id: done.batch, product_ids: [a.product], exception_ids: [batchCause] }, "자체 출고 차수의 발주 할 일 금지", ["IF b.channel_snapshot='self' THEN", "IF false THEN"]],
    ["경로를 모르는 차수", work(legacy.batch), "전달 경로를 확인한 차수만 보낼 발주로 저장", ["IF b.channel_snapshot NOT IN ('trade_link','manual') THEN", "IF false THEN"]],
    ["취소한 차수", work(dropped.batch), "이미 보냈거나 취소한 차수의 보낼 발주 금지", ["OR b.state='취소됨' THEN", "THEN"]],
    ["든 상품이 빠짐", work(send.batch), "보낼 발주에 든 상품 누락", [" AND NOT o.product_id=ANY(NEW.product_ids)", " AND false"]],
  ];
  const past = "이미 보냈거나 취소한 차수의 보낼 발주 금지", delivered: [string, string] = ["(b.delivered_at IS NOT NULL AND b.state<>'전달실패') OR", ""];
  denials.push(["전달됨", work(answered.batch), past, delivered], ["무응답", work(silent.batch), past, delivered], ["다시 보내는 중", work(resending.batch), past, delivered]);
  for (const [label, row, message, [from, to]] of denials) {
    await snapshotBegin(); const root = await home(app); refused(await attempt(app, () => task(app, root, row)), message, label); await app.query("ROLLBACK");
    await snapshotBegin(db, "sellerorder_owner"); await without(guardName, from, to); const loose = await home(db), rest = await attempt(db, () => task(db, loose, row)); assert(!rest?.message.includes(message), `${label}: 규칙을 빼도 같은 거부가 남음`); await db.query("ROLLBACK");
  }
  await snapshotBegin(); const strict = await home(app); refused(await attempt(app, () => task(app, strict, work(send.batch, { product_ids: [a.product, second], derived_on_read: false }))), evidence, "근거가 없음을 밝히지 않음");
  refused(await attempt(app, () => task(app, strict, { action_key: "review", target_kind: "order_item", target_id: a.item, product_ids: [a.product], derived_on_read: true })), evidence, "다른 기존 종류는 여전히 금지");
  refused(await attempt(app, () => task(app, strict, { action_key: "order_preparation", target_kind: "product", target_id: archived, product_ids: [archived], derived_on_read: true })), "보관한 상품의 읽기 판정 할 일 금지", "보관한 상품의 상품 할 일은 여전히 금지"); await app.query("ROLLBACK");
  await snapshotBegin(db, "sellerorder_owner"); await without(guardName, " AND b.state<>'전달실패'", ""); const strictAgain = await home(db); refused(await attempt(db, () => task(db, strictAgain, work(failedAgain.batch))), past, "전달실패 조건을 지운 변이가 드러나지 않음"); await db.query("ROLLBACK");
  // 남은 발주 줄(DB.md §23.1)의 상품만 요구한다. 각 차수에는 첫 상품과, 표의 까닭이 걸린 둘째 상품이 든다.
  const partial = async (change?: (batch: Batch, item: string, line: string) => Promise<unknown>) => { const y = await dispatch(app, "manual"), z = await order(app, { id: y.batch, supplier: y.supplier }, a, secondOption); await change?.(y, z.item, z.line); return y.batch; };
  const exclude = (batch: string, item: string, more: Row = {}) => insert(app, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: item, reason: "클레임 보류", checked_at: new Date(), ...more });
  const revived = { override_by: a.user, override_at: new Date() };
  await begin(); const formSupplier = await supplier(app, "supplier"), formOptions: string[] = [], formProducts: string[] = [];
  for (const label of ["양식 상품 하나", "양식 상품 둘"]) {
    const p = await insert(app, "products", { ...s, name: label, default_supplier_id: formSupplier }), o = await option(p), k = await insert(app, "skus", { ...s, code: id(), name: label, supplier_id: formSupplier }); await insert(app, "option_components", { ...s, sale_option_id: o, sku_id: k, units: 1 }); formProducts.push(p); formOptions.push(o);
  }
  await publish(app, formSupplier, undefined, columns().map(c => ({ ...c, required: false })));
  const formBatch = async (excludeAt: "확정 전" | "확정 뒤") => {
    const y = await dispatch(app, "manual", { supplier_id: formSupplier }, a, formOptions[0]!), z = await order(app, { id: y.batch, supplier: formSupplier }, a, formOptions[1]!); await move(app, y.batch, "TRN-PO-01"); if (excludeAt === "확정 전") await exclude(y.batch, z.item);
    const form = (await app.query("SELECT so_create_batch_template_snapshot($1,(SELECT mutation_revision FROM purchase_orders WHERE id=$1)) id", [y.batch])).rows[0].id as string;
    await move(app, y.batch, "TRN-PO-03", { frozen_at: new Date(), template_snapshot_id: form, template_revision: 1 }); await move(app, y.batch, "TRN-PO-07"); if (excludeAt === "확정 뒤") await exclude(y.batch, z.item); return y.batch;
  };
  let unfilledItem = ""; const closing = await option(second), lines = {
    ended: await partial((_, __, line) => app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line])), excluded: await partial((y, item) => exclude(y.batch, item)), revived: await partial((y, item) => exclude(y.batch, item, revived)),
    unfilled: await partial(async (_, item) => { unfilledItem = item; }), formExcluded: await formBatch("확정 전"), formLater: await formBatch("확정 뒤"), retired: await partial(async y => { await order(app, { id: y.batch, supplier: y.supplier }, a, closing); await app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1 AND order_item_id IN (SELECT id FROM order_items WHERE sale_option_id=$2)", [y.batch, secondOption]); }),
  };
  // 앞 차수에서 제외한 주문이 다음 차수에 다시 들어왔다. 그 차수에서는 남은 줄이다.
  const carried = await dispatch(app, "manual"), moved = await order(app, { id: carried.batch, supplier: carried.supplier }, a, secondOption, false); await exclude(carried.batch, moved.item);
  const nextBatch = await dispatch(app, "manual", { supplier_id: carried.supplier });
  await insert(app, "po_lines", { ...s, batch_id: nextBatch.batch, fulfillment_id: moved.run, order_item_id: moved.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: carried.supplier });
  await app.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE id=$1", [closing]); await app.query("COMMIT");
  // 필수 칸 누락을 되살린 행은 지금 trigger가 막는다. 그 trigger 전의 자료로만 있을 수 있어 trigger를 끄고 만든다.
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await insert(db, "po_exclusions", { ...s, batch_id: lines.unfilled, order_item_id: unfilledItem, reason: "양식 필수 칸 비어 있음", checked_at: new Date(), ...revived }); await db.query("COMMIT");
  const missing = "보낼 발주에 든 상품 누락", first = [a.product], formFirst = [formProducts[0]!];
  // [까닭, 차수, 첫 상품만 넣은 할 일이 거부되는가, 그 결과를 뒤집는 변이]
  const kept2: [string, string, string[], boolean, [string, string]][] = [
    ["끝난 줄", lines.ended, first, false, [" AND x.ended_at IS NULL", ""]], ["제외한 주문", lines.excluded, first, false, ["(e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')", "false"]],
    ["되살린 주문", lines.revived, first, true, ["(e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')", "true"]], ["되살렸어도 필수 칸이 빈 주문", lines.unfilled, first, false, [" OR e.reason='양식 필수 칸 비어 있음'", ""]],
    ["양식 snapshot에서 빠진 줄", lines.formExcluded, formFirst, false, [" AND t.line_id=x.id", ""]], ["확정한 뒤 더한 제외", lines.formLater, formFirst, true, ["CASE WHEN b.template_snapshot_id IS NOT NULL THEN", "CASE WHEN false THEN"]],
    ["앞 차수에서만 제외한 주문", nextBatch.batch, first, true, [" AND e.batch_id=x.batch_id", ""]], ["같은 차수의 다른 주문을 제외", lines.excluded, [second], true, [" AND e.order_item_id=x.order_item_id", ""]],
    ["판매 종료한 옵션의 남은 줄", lines.retired, first, true, ["WHERE x.seller_id=NEW.seller_id AND x.batch_id=NEW.target_id", "WHERE o.retired_at IS NULL AND x.seller_id=NEW.seller_id AND x.batch_id=NEW.target_id"]],
  ];
  for (const [label, batch, products, denied, [from, to]] of kept2) {
    await snapshotBegin(); const root = await home(app), error = await attempt(app, () => task(app, root, work(batch, { product_ids: products }))); if (denied) refused(error, missing, label); else assert.equal(error, undefined, label);
    assert.equal(await attempt(app, () => task(app, root, work(batch, { product_ids: batch === lines.formExcluded || batch === lines.formLater ? formProducts : [a.product, second] }))), undefined, `${label}: 모두 넣음`); await app.query("ROLLBACK");
    await snapshotBegin(db, "sellerorder_owner"); await without(guardName, from, to); const loose = await home(db), other2 = await attempt(db, () => task(db, loose, work(batch, { product_ids: products }))); if (denied) assert.equal(other2, undefined, `${label}: 변이가 드러나지 않음`); else refused(other2, missing, `${label}: 변이가 드러나지 않음`); await db.query("ROLLBACK");
  }
  // 배정은 같은 차수의 줄이 있어야 저장된다. 그래서 줄만 봐도 배정된 주문이 빠지지 않는다.
  await begin(); const lineless = await dispatch(app, "manual", {}, a, a.option, false); refused(await attempt(app, () => insert(app, "po_assignments", { ...s, order_item_id: lineless.item, fulfillment_id: lineless.run, batch_id: lineless.batch, line_id: id() })), "", "줄이 없는 배정", "23503"); await app.query("ROLLBACK");
  process.stdout.write(`통과 SD08 예외 없는 발주서 할 일 저장(긴급·기한·보관한 상품 포함), 거부 ${denials.length}종과 변이 ${denials.length}종, 다시 보내다 실패한 차수 허용(변이 1종), 남은 발주 줄의 상품만 요구 ${kept2.length}종과 변이 ${kept2.length}종, 다른 종류의 규칙 유지\n`);

  // SD09: 할 일 저장을 빠르게 바꾼 뒤에도 같은 입력에 같은 결과다.
  assert.deepEqual(await probe(), oldRefusals);
  await snapshotBegin(db, "sellerorder_owner"); await db.query("ALTER TABLE read_snapshot_tasks DISABLE TRIGGER read_snapshot_task_products"); const unguarded = await home(db, { products: present });
  assert.equal(await attempt(db, () => task(db, unguarded, itemTask({ product_ids: [absent] }))), undefined, "문장 검사를 꺼도 거부가 남음"); await db.query("ROLLBACK");
  // 한 문장이 두 snapshot에 넣어도 둘 다 본다. 어느 쪽이 먼저 읽히든 드러나게 틀린 쪽을 바꿔 두 번 넣는다.
  const pair = async (client: pg.Client) => {
    const roots = [await home(client, { products: present }), await home(client, { products: present })], errors: Refused[] = [];
    for (const wrong of [0, 1]) errors.push(await attempt(client, () => client.query("INSERT INTO read_snapshot_tasks(seller_id,snapshot_id,action_key,target_kind,target_id,category,relation,urgent,position,product_ids,exception_ids) SELECT $1,r,'pair','order_item',$3,'발주·상품','product',false,20000,ARRAY[CASE WHEN n=$4 THEN $5::uuid ELSE $6::uuid END],ARRAY[$7::uuid] FROM unnest($2::uuid[]) WITH ORDINALITY u(r,n)", [a.seller, roots, a.item, wrong + 1, absent, a.product, cause])));
    return errors;
  };
  await snapshotBegin(); for (const error of await pair(app)) refused(error, "처리 줄 전체 근거/상품 tenant 불일치", "두 snapshot 중 하나"); await app.query("ROLLBACK");
  await snapshotBegin(db, "sellerorder_owner"); await without("so_read_snapshot_task_products", "FROM added LOOP", "FROM added LIMIT 1 LOOP"); assert((await pair(db)).some(error => error === undefined), "첫 snapshot만 보는 변이가 드러나지 않음"); await db.query("ROLLBACK");
  process.stdout.write(`통과 SD09 할 일 저장 입력 ${probes.length + 1}종의 결과가 이전 판과 같음(코드·문구·제약 이름), 문장 검사를 끄면 드러남, 한 문장의 두 snapshot을 모두 봄(변이 1종)\n`);

  // SD10: 나머지 N
  const remainingSql = documented("remaining", ["seller", "snapshot"]);
  type Shelf = { tasks?: Row[]; batches?: [string, Row?][]; items?: [string, Batch | { item: string }, string, string][]; coverage?: Row };
  const stock = [a.product, second, third], today = new Date(Date.now() - 60000), tomorrow = new Date(Date.now() + 2 * 86400000);
  async function remaining(shelf: Shelf, query = remainingSql) {
    await snapshotBegin(); const root = await home(app, { products: stock, coverage: shelf.coverage }); for (const row of shelf.tasks ?? []) await task(app, root, row);
    for (const [batch, more] of shelf.batches ?? []) await store(app, root, batch, more);
    for (const [batch, line, productId, optionId] of shelf.items ?? []) await insert(app, "read_snapshot_dispatch_items", { seller_id: a.seller, snapshot_id: root, batch_id: batch, order_item_id: line.item, product_id: productId, sale_option_id: optionId });
    const value = (await query(app, a.seller, root)).rows[0].remaining; await app.query("ROLLBACK"); return value;
  }
  await begin(); const automatic = await dispatch(app, "trade_link", { scheduled_at: today, mode_snapshot: "automatic" }), mystery = await dispatch(app, "portal", { scheduled_at: today }), later = await dispatch(app, "portal", { scheduled_at: tomorrow }); const sendCause = await exception(send.batch, "batch");
  // 경로를 모르는 네 차수: 전달됨, 취소됨, 다시 보내다 실패, 그리고 mystery(안 보냄). 모두 예정일이 지났다.
  const unknownSent = await resent(app, "portal", 0), unknownFailed = await resent(app, "portal"), unknownDropped = await dispatch(app, "portal", { scheduled_at: today }); await move(app, unknownDropped.batch, "TRN-PO-01"); await move(app, unknownDropped.batch, "TRN-PO-15"); await app.query("COMMIT");
  // 두 주문을 보낸 뒤 둘째 줄이 끝났고, 다시 보내다 실패했다. 다시 보낼 것은 첫 상품뿐이고 둘째는 보낸 내역으로 남는다(§18.4 Q06).
  await begin(); const partly = await dispatch(app, "manual"), gone = await order(app, { id: partly.batch, supplier: partly.supplier }, a, secondOption); await move(app, partly.batch, "TRN-PO-01"); await move(app, partly.batch, "TRN-PO-03", { frozen_at: new Date() });
  for (const run of [partly.run, gone.run]) await move(app, run, "TRN-ORD-08");
  await deliver(app, partly.batch); await app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [gone.line]); for (const step of ["TRN-PO-12", "TRN-PO-14", "TRN-PO-07"]) await move(app, partly.batch, step); await app.query("COMMIT");
  const partlyShelf: Shelf = { tasks: [work(partly.batch)], batches: [[partly.batch]], items: [[partly.batch, partly, a.product, a.option], [partly.batch, gone, second, secondOption]] };
  const holding = (y: Batch): Shelf => ({ batches: [[y.batch]], items: [[y.batch, y, a.product, a.option]] });
  const both = work(send.batch, { product_ids: [a.product, second] }), sendItems: Shelf["items"] = [[send.batch, send, a.product, a.option], [send.batch, extra, second, secondOption]];
  assert.equal(await remaining({}), "3"); assert.equal(await remaining({ tasks: [both] }), "1", "보낼 발주에 든 상품");
  assert.equal(await remaining(partlyShelf), "2", "전달 뒤 끝난 줄의 상품은 빼지 않음"); assert.equal(await remaining({ ...partlyShelf, tasks: [work(partly.batch, { product_ids: [a.product, second] })] }), "1", "끝난 줄의 상품을 할 일에 더 넣으면 빠짐(서버가 지킬 것)");
  // 예외가 근거인 발주 할 일은 DB가 상품을 검사하지 않는다. N은 서버가 넣은 상품만 뺀다.
  const short: Shelf = { tasks: [{ target_id: send.batch, product_ids: [a.product], exception_ids: [sendCause] }], batches: [[send.batch]], items: sendItems };
  assert.equal(await remaining(short), "2"); assert.equal(await remaining({ ...short, tasks: [{ ...short.tasks![0], product_ids: [a.product, second] }] }), "1", "예외가 근거인 발주에 걸린 상품을 모두 넣음"); assert.equal(await remaining({ batches: [[send.batch]], items: sendItems }), "3", "할 일이 아닌 차수는 빼지 않음");
  assert.equal(await remaining({ batches: [[automatic.batch]], items: [[automatic.batch, automatic, a.product, a.option]] }), "3", "저절로 나갈 발주"); assert.equal(await remaining({ batches: [[done.batch]] }), "3", "자체 출고 차수");
  assert.equal(await remaining(holding(mystery)), null, "경로를 모르는 오늘 차수"); assert.equal(await remaining(holding(later)), "3", "경로를 모르는 내일 이후 차수");
  assert.equal(await remaining({ batches: [[mystery.batch]] }), "3", "주문이 0건인 차수의 모르는 경로"); assert.equal(await remaining(holding(unknownSent)), "3", "보낸 차수의 모르는 경로"); assert.equal(await remaining(holding(unknownDropped)), "3", "취소한 차수의 모르는 경로"); assert.equal(await remaining(holding(unknownFailed)), null, "다시 보내다 실패한 차수의 모르는 경로");
  assert.equal(await remaining({ ...holding(failedAgain), tasks: [work(failedAgain.batch)] }), "2", "다시 보내다 실패한 발주에 든 상품");
  // 전달 경로 열이 생기기 전의 snapshot은 경로가 NULL이다.
  const oldRemaining = async (query = remainingSql) => { await begin(); const value = (await query(app, a.seller, oldRoot)).rows[0].remaining; await app.query("ROLLBACK"); return value; };
  assert.equal(await oldRemaining(), null, "이 판 전의 snapshot"); assert.notEqual(await oldRemaining(documented("remaining", ["seller", "snapshot"], ["coalesce(d.channel_snapshot, '')", "d.channel_snapshot"])), null, "NULL 경로 변이가 드러나지 않음");
  for (const dataset of ["products", "tasks", "dispatches"]) assert.equal(await remaining({ coverage: { [dataset]: "partial" } }), null, dataset);
  const changes: [string, [string, string], Shelf, string | null][] = [
    ["차수에 든 상품으로도 뺌", ["WHERE t.seller_id = :seller AND t.snapshot_id = :snapshot) free)", "WHERE t.seller_id = :seller AND t.snapshot_id = :snapshot EXCEPT SELECT i.product_id FROM read_snapshot_dispatch_items i JOIN read_snapshot_tasks t ON t.seller_id = i.seller_id AND t.snapshot_id = i.snapshot_id AND t.target_kind = 'batch' AND t.target_id = i.batch_id WHERE i.seller_id = :seller AND i.snapshot_id = :snapshot) free)"], partlyShelf, "1"],
    ["다른 차수의 주문", [" AND i.batch_id = d.batch_id", ""], { ...holding(send), batches: [[mystery.batch], [send.batch]] }, null], ["경로 확인", [" NOT IN ('trade_link', 'manual', 'self')", " IS NULL"], holding(mystery), "3"],
    ["예정일", ["AND d.scheduled_at < (SELECT s.work_to FROM read_snapshots s WHERE s.seller_id = :seller AND s.id = :snapshot)", ""], holding(later), null],
    ["보낸 차수 제외", ["(NOT d.sent OR d.batch_state = '전달실패')", "true"], holding(unknownSent), null], ["다시 보내다 실패", [" OR d.batch_state = '전달실패'", ""], holding(unknownFailed), "3"], ["취소됨 제외", [" AND d.batch_state <> '취소됨'", ""], holding(unknownDropped), null],
    ["주문 0건", ["EXISTS (SELECT 1 FROM read_snapshot_dispatch_items i", "true OR EXISTS (SELECT 1 FROM read_snapshot_dispatch_items i"], { batches: [[mystery.batch]] }, null],
  ];
  for (const [label, change, shelf, wanted] of changes) { const value = await remaining(shelf, documented("remaining", ["seller", "snapshot"], change)); assert.equal(value, wanted, `${label} 변이`); assert.notEqual(value, await remaining(shelf), `${label}: 변이가 드러나지 않음`); }
  // 이전 식과 비교한다. 발주가 없는 자료에서는 양방향 차이가 0이다.
  const previous = (await readFile(new URL("fixtures/remaining-before-t277-140.sql", import.meta.url), "utf8")).trim();
  for (const tasksOnly of [[], [itemTask()], [itemTask({ product_ids: stock })], [itemTask({ product_ids: [], relation: "unrelated" })]]) {
    assert.equal(await remaining({ tasks: tasksOnly }), await remaining({ tasks: tasksOnly }, (client, ...values) => client.query(previous, values)));
  }
  process.stdout.write(`통과 SD10 나머지 N: 보낼 발주에 든 상품 제외, 저절로 나갈 발주·자체 출고 차수는 그대로, 다시 보내다 실패한 차수의 전달 뒤 끝난 줄은 빼지 않음, 경로를 모르는 오늘 차수와 못 읽은 발주는 NULL, 보낸·취소한·주문 없는 차수의 모르는 경로는 막지 않음, 다시 보내다 실패한 차수는 안 보낸 차수와 같음, 변이 ${changes.length + 1}종, 발주가 없으면 이전 식과 같음\n`);

  // SD11: 권한과 down
  for (const name of ["so_self_dispatch_guard", "so_read_snapshot_task_products"]) for (const role of ["sellerorder_app", "sellerorder_auth", "sellerorder_cleanup", "sellerorder_connector", "sellerorder_delivery"]) assert.equal((await db.query("SELECT has_function_privilege($1,$2||'()','EXECUTE') x", [role, name])).rows[0].x, false, `${role} ${name}`);
  await begin(app, "sellerorder_app", b); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_dispatches")).rows[0].n, 0); await app.query("ROLLBACK");
  const blockedDown = async (message: string) => { const error = (await outcome(down())).error as Refused, output = `${error?.stdout}\n${error?.stderr}`; assert(output.includes("55000") && output.includes(message), output); };
  await blockedDown("새 전이의 사건이 남아 있음"); assert.deepEqual(await structure(db), upgradedStructure);
  // 사건은 지울 수 없으므로 빈 쪽 DB에서 읽기 판정 발주만 남겨 두 번째 검사를 본다.
  const c = blank; await c.query("BEGIN"); const only2 = await fixture(c); await c.query("COMMIT; BEGIN; SET LOCAL session_replication_role=replica");
  const asOf = new Date(), fromAsOf = (ms: number) => new Date(asOf.getTime() + ms);
  const lone = await insert(c, "read_snapshots", { seller_id: only2.seller, actor_user_id: only2.user, kind: "connection_rows", visibility_digest: visibility, request_fingerprint_salt: randomBytes(32), request_fingerprint_version: 2, as_of: asOf, expires_at: fromAsOf(900000), forget_at: fromAsOf(87300000), work_from: fromAsOf(-86400000), work_to: asOf, build_xid: "1", mvcc_snapshot: "1:1:" });
  await insert(c, "read_snapshot_tasks", { seller_id: only2.seller, snapshot_id: lone, action_key: "send_batch", target_kind: "batch", target_id: only2.batch, target_key: randomBytes(32), category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: [only2.product], derived_on_read: true }); await c.query("COMMIT");
  const emptyDown = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: empty.env });
  const stuck = (await outcome(emptyDown())).error as Refused; assert(`${stuck?.stdout}${stuck?.stderr}`.includes("읽기에서 판정한 발주 할 일이 남아 있음"), stuck?.stderr);
  await c.query("BEGIN; SET LOCAL session_replication_role=replica; DELETE FROM read_snapshot_tasks; DELETE FROM read_snapshots; COMMIT");
  // 새 전이의 사건은 어느 하나만 남아도 막는다.
  const newRules = ["TRN-PO-30", "TRN-ORD-37", "TRN-ORD-38", "TRN-ORD-39", "TRN-CAN-28", "TRN-CAN-29", "TRN-CAN-30"];
  for (const name of newRules) {
    const r = transitions.get(name) as Record<string, string>; await c.query("BEGIN; SET LOCAL session_replication_role=replica");
    const event = await insert(c, "state_events", { seller_id: only2.seller, domain: r.domain, [r.event_column!]: id(), transition_id: name, from_state: r.from_state, to_state: r.to_state, aggregate_version: 1, actor_type: "system", occurred_at: new Date(), policy_revision: "T277-140", correlation_id: id() }); await c.query("COMMIT");
    const kept3 = (await outcome(emptyDown())).error as Refused; assert(`${kept3?.stdout}${kept3?.stderr}`.includes("새 전이의 사건이 남아 있음"), `${name}만 남은 down`);
    await c.query("BEGIN; SET LOCAL session_replication_role=replica"); await c.query("DELETE FROM state_events WHERE id=$1", [event]); await c.query("COMMIT");
  }
  await emptyDown(); assert.deepEqual(await structure(blank), originalStructure);
  await e.migrate(); await empty.migrate();
  process.stdout.write("통과 SD11 새 함수 실행 권한 없음, 다른 판매자 0행, 새 전이 일곱 개의 사건이 하나씩만 남아도·읽기 판정 발주가 남으면 down 55000, 비면 구조가 직전 판과 같음\n");
} finally { await e.close(); await empty.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
