import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { environment, outcome } from "./g11-test-env.ts";
import { fixture, templateContext } from "./supplier-template-test.ts";
import { id, insert } from "./g11-fixture.ts";

const e = await environment("productlistsnapshot");
const previous = await mkdtemp(join(tmpdir(), "sellerorder-list-before-"));
const saltStage = await mkdtemp(join(tmpdir(), "sellerorder-list-salt-"));
const target = "20261219050000_product_list_snapshots.sql";
const hash = (value: string) => createHash("sha256").update(value).digest();
const visibility = hash("일반 목록 현재 인가판");
const from = new Date("2026-11-01T00:00:00Z"), to = new Date("2026-12-01T00:00:00Z");
const revenue = (amount: number | null, unknown = 0) => ({ sales_amount: amount, supply_cost_amount: null, sales_less_supply_cost: null, unknown_amount_count: unknown, missing_cost_sale_count: 1, cancel_count: 0, return_count: 0, stale: false });
// DB 원시 자료의 합성 projection이다. 실제 BR-018 reader/HTTP 인수의 대체가 아니다.
const canonical = (namespace: string, q = "상품", sort = "work_priority") => JSON.stringify(["sellerOrder.read-request", 2, "listProducts", namespace, q, from.toISOString(), to.toISOString(), null, null, sort, null, null, null, null]);
const fingerprint = (salt: Buffer, namespace: string, q = "상품", sort = "work_priority") => createHash("sha256").update("sellerOrder.read-request.v2\0").update(salt).update(canonical(namespace, q, sort)).digest();
try {
  const migrations = (await readdir(new URL("../migrations/", import.meta.url))).filter(x => x.endsWith(".sql")).sort();
  assert(migrations.includes(target));
  const input = JSON.parse(await readFile(new URL("../../../docs/db/evidence/T277-99-inputs.json", import.meta.url), "utf8")) as { migrations: { file: string; sha256: string }[] };
  assert.equal(input.migrations.length, 14);
  for (const row of input.migrations) {
    const file = new URL("../migrations/" + row.file, import.meta.url);
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"), row.sha256);
    await copyFile(file, join(previous, row.file));
    if (row.file < "20261219040000") await copyFile(file, join(saltStage, row.file));
  }
  await e.migrate(saltStage);
  const catalogClient = await e.client();
  async function catalog(stage: string) {
    const tables = (await catalogClient.query("SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) owner,c.relacl FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND c.relname<>'schema_migrations' ORDER BY c.relname")).rows;
    const functions = (await catalogClient.query("SELECT proname,pg_get_function_identity_arguments(oid) args,pg_get_function_result(oid) result,pg_get_userbyid(proowner) owner,proacl,proconfig,prosecdef,encode(sha256(convert_to(prosrc,'UTF8')),'hex') body_sha256 FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('so_read_snapshot_guard','so_read_snapshot_complete','so_read_cursor_binding','so_lock_read_snapshot','so_cleanup_read_snapshots') ORDER BY proname")).rows;
    const history = (await catalogClient.query("SELECT version FROM schema_migrations ORDER BY version")).rows.map(x => x.version);
    assert(tables.every(t => t.relrowsecurity && t.relforcerowsecurity));
    process.stdout.write(`CATALOG-${stage}: ${JSON.stringify({ history, tableCount: tables.length, tables: tables.map(t => t.relname), readTables: tables.filter(t => t.relname.startsWith("read_snapshot")), functions })}\n`);
    return { tables, functions };
  }
  const catalog13 = await catalog("030000"); assert.equal(catalog13.tables.length, 107);
  await e.migrate(previous);
  const catalog14 = await catalog("040000"); assert.deepEqual(catalog14.tables, catalog13.tables);
  for (const fn of catalog13.functions) assert.deepEqual(catalog14.functions.find(x => x.proname === fn.proname), fn.proname === "so_read_snapshot_guard" ? { ...fn, body_sha256: catalog14.functions.find(x => x.proname === fn.proname)!.body_sha256 } : fn);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await templateContext(db, a, "sellerorder_owner");
  const secondProduct = await insert(db, "products", { seller_id: a.seller, name: "두 번째 상품" });
  await db.query("UPDATE orders SET paid_at=$2 WHERE id=$1", [a.order, from]);
  await db.query("UPDATE order_items SET gross_line_krw=100000,discount_line_krw=0 WHERE id=$1", [a.item]);
  const unknownItem = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: a.option, quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "DB 합성", external_order_type: "SALE", external_observed_at: new Date() });
  async function exception(item: string, urgent: boolean) {
    const key = await insert(db, "exceptions", { seller_id: a.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: item, category: "발주", immediate_action: urgent, state: "열림" });
    await insert(db, "exception_targets", { seller_id: a.seller, exception_id: key, order_item_id: item }); return key;
  }
  const firstException = await exception(a.item, true), secondException = await exception(unknownItem, false);
  const listing = await insert(db, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), product_name_raw: "최초 요약 상품", option_text_raw: "", mapping_state: "발견됨" });
  await db.query("COMMIT");
  async function begin(client = app, role = "sellerorder_app", who = a, isolation = "REPEATABLE READ") {
    assert(["REPEATABLE READ", "READ COMMITTED"].includes(isolation));
    assert(["sellerorder_app", "sellerorder_owner", "sellerorder_cleanup"].includes(role));
    await client.query(`BEGIN ISOLATION LEVEL ${isolation}`); await client.query(`SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function reject(client: pg.Client, code: string, run: () => Promise<unknown>) {
    await client.query("SAVEPOINT refused"); const result = await outcome(run());
    assert.equal(result.error?.code, code, result.error?.message ?? "거부 없음"); await client.query("ROLLBACK TO SAVEPOINT refused");
  }
  async function scr(client = app, complete = true) {
    const root = await insert(client, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "connection_rows", visibility_digest: visibility, request_fingerprint_salt: randomBytes(32) });
    const rows = (await client.query("SELECT id,product_name_raw,option_text_raw,mapping_state FROM sales_listings WHERE seller_id=$1 AND NOT EXISTS(SELECT 1 FROM mapping_rules r WHERE r.listing_id=sales_listings.id AND r.retired_at IS NULL) ORDER BY id", [a.seller])).rows;
    for (const [n, row] of rows.entries()) await insert(client, "read_snapshot_connection_rows", { seller_id: a.seller, snapshot_id: root, sales_source_id: a.source, key_domain: "raw_name", key_digest: hash("DB 발급 전"), representative_listing_id: row.id, display_product_name: row.product_name_raw, option_text: row.option_text_raw, position: n + 1, waiting_order_count: 0, external_product_id: null, members: JSON.stringify([{ listing_id: row.id, mapping_state: row.mapping_state }]) });
    await insert(client, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: root, dataset: "connection_rows", state: complete ? "complete" : "partial", observed_as_of: new Date(), stale: !complete });
    const token = await insert(client, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: root, kind: "listing_connection_rows" });
    return { root, token };
  }
  // 040000판의 실제 자료와 namespace를 보존한 채 신규 증분을 적용한다.
  await begin(); const legacy = await scr(); await app.query("COMMIT");
  const preserved = (await db.query("SELECT * FROM read_snapshots WHERE id=$1", [legacy.root])).rows[0];
  const oldFunctions = (await db.query("SELECT oid,proname,prosrc,proacl,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname NOT IN ('so_read_snapshot_guard','so_mutation_targets','so_relational_guard','so_read_snapshot_complete','so_cleanup_read_snapshots','so_snapshot_immutable','so_transition_rules','so_unmatched_cancel_event','so_finish_asset_purge','so_refresh_order_retention','so_retention_source_evidence','so_purge_pii','so_terminal_integrity', 'so_terminal_integrity_trigger','so_batch_facts','so_read_deadline_event','so_template_binding_guard','so_create_batch_template_snapshot','so_template_snapshot_guard','so_set_supplier_item_name','so_template_exclusion_identity','so_template_exclusion_guard','so_template_snapshot_complete','so_state_event_required','so_recipient_retention_guard','so_purge_record_primitive') ORDER BY oid")).rows;
  await e.migrate(); await e.migrate();
  const catalog15 = await catalog("050000"); assert.equal(catalog15.tables.length, 116);
  // T277-142(DB.md §25)가 오류 표를 더하고 file_assets의 앱 쓰기 권한만 거뒀다. T277-186(DB.md §28)은 홈 방문 표만, T277-157(§23)은 파일 판 표 둘을, T277-184(§27)는 쉬는 날 표 둘을, T277-259(§30)는 빠진 주문 표와 root의 수 하나를, T277-253(§32)은 교환 결과의 이력 표를 더했다.
  assert.deepEqual(catalog15.tables.filter(t => !["read_snapshot_product_list_items", "file_inspection_errors", "seller_home_visits", "batch_handoff_files", "batch_handoff_downloads", "supplier_closed_days", "supplier_closed_day_targets", "read_snapshot_excluded_orders", "claim_exchange_outcomes"].includes(t.relname)), catalog14.tables.map(t => t.relname === "file_assets" ? { ...t, relacl: t.relacl.replace("sellerorder_app=arw/", "sellerorder_app=r/") } : t));
  const changed = new Set(["so_read_snapshot_guard", "so_read_snapshot_complete", "so_cleanup_read_snapshots"]);
  for (const fn of catalog14.functions) {
    const current = catalog15.functions.find(x => x.proname === fn.proname)!;
    assert.deepEqual(changed.has(fn.proname) ? { ...current, body_sha256: fn.body_sha256 } : current, fn);
  }
  assert.deepEqual((await db.query("SELECT * FROM read_snapshots WHERE id=$1", [legacy.root])).rows[0], { ...preserved, excluded_order_count: null, next_dispatch_state: null, next_dispatch_at: null, next_dispatch_reason: null });
  const functions = (await db.query("SELECT oid,proname,prosrc,proacl,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace")).rows;
  for (const fn of oldFunctions) {
    const current = functions.find(x => x.oid === fn.oid);
    assert(current, fn.proname);
    // T277-332(§30.9)에서 조회 본문을 바꾼 함수도 OID와 보안 메타데이터를 비교한다.
    // T277-317(§35)은 인증의 users 잠금 한 낱말만 바꿨다. 그 문장만 바꿔 견줘 나머지 본문도 계속 본다.
    const expected = fn.proname === "so_auth_lock_user" ? { ...fn, prosrc: fn.prosrc.replace("WHERE id=p_user FOR UPDATE;", "WHERE id=p_user FOR NO KEY UPDATE;") } : fn;
    assert.deepEqual(fn.proname === "so_read_ids_valid" ? { ...current, prosrc: fn.prosrc } : current, expected, fn.proname);
  }
  assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n, migrations.length);
  process.stdout.write("통과 PL01 직전040000판 자료·솔트·기존 함수/ACL 보존·050000 이관/재실행\n");

  async function build() {
    const source = await scr(); const salt = randomBytes(32), token = id();
    const root = await insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "products", visibility_digest: visibility, request_fingerprint_salt: salt, display_from: from, display_to: to, connection_token_id: source.token });
    const digest = fingerprint(salt, token);
    await insert(app, "read_snapshot_tokens", { id: token, seller_id: a.seller, snapshot_id: root, kind: "product_list", request_digest: digest, sort: "work_priority" });
    for (const dataset of ["products", "sales"]) await insert(app, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: root, dataset, state: "complete", observed_as_of: new Date(), stale: false });
    const data = (await app.query("SELECT sum(i.gross_line_krw-i.discount_line_krw)::text amount,count(*) FILTER(WHERE i.gross_line_krw IS NULL OR i.discount_line_krw IS NULL)::int unknown FROM order_items i JOIN orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=$1 AND i.sale_option_id=$2 AND o.paid_at >= $3 AND o.paid_at < $4 AND i.cancel_confirmed_at IS NULL", [a.seller, a.option, from, to])).rows[0];
    const counts = (await app.query("SELECT count(DISTINCT x.id)::text todo,count(DISTINCT x.id) FILTER(WHERE x.immediate_action)::text urgent FROM exceptions x JOIN exception_targets t ON t.seller_id=x.seller_id AND t.exception_id=x.id JOIN order_items i ON i.seller_id=t.seller_id AND i.id=t.order_item_id WHERE x.seller_id=$1 AND i.sale_option_id=$2 AND x.state NOT IN ('해결됨','자동해소됨')", [a.seller, a.option])).rows[0];
    const row = { seller_id: a.seller, snapshot_id: root, product_id: a.product, product_name: "공급가 상품", normalized_name: "공급가 상품", registered_position: 1, urgent_position: 1, work_position: 1, todo_count: counts.todo, urgent_count: counts.urgent, work_revenue: revenue(80000, 1), display_revenue: revenue(data.amount === null ? null : Number(data.amount), data.unknown) };
    await insert(app, "read_snapshot_product_list_items", row);
    await insert(app, "read_snapshot_product_list_items", { ...row, product_id: secondProduct, product_name: "두 번째 상품", registered_position: 2, urgent_position: 2, work_position: 2, todo_count: 0, urgent_count: 0, display_revenue: revenue(null, 2) });
    const cursor = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: root, kind: "listProducts", scope_token_id: token, request_digest: digest, period_from: from, period_to: to, sort: "work_priority", after_position: 1 });
    return { root, source, salt, token, digest, cursor, row };
  }
  const lock = (cursor: string, digest: Buffer, scope = visibility, kind = "listProducts") => app.query("SELECT * FROM so_lock_read_snapshot($1,$2,$3,$4)", [cursor, kind, scope, digest]);
  const payload = (root: string) => db.query("SELECT product_id,product_name,registered_position,urgent_position,work_position,todo_count,urgent_count,work_revenue,display_revenue FROM read_snapshot_product_list_items WHERE snapshot_id=$1 ORDER BY work_position", [root]);
  await begin(app, "sellerorder_app", a, "READ COMMITTED"); await reject(app, "25001", () => build()); await app.query("ROLLBACK");
  await begin(); const first = await build();
  const header = (await app.query("SELECT as_of,expires_at,forget_at,display_from,display_to,work_from,work_to,connection_token_id,connection_row_count,build_xid FROM read_snapshots WHERE id=$1", [first.root])).rows[0];
  assert.equal(header.expires_at.getTime() - header.as_of.getTime(), 900000);
  assert.equal(header.forget_at.getTime() - header.expires_at.getTime(), 86400000);
  assert.equal(header.work_to.getTime() - header.work_from.getTime(), 30 * 86400000);
  assert.equal(header.connection_row_count, "1"); assert.equal(header.connection_token_id, first.source.token); assert.equal(header.display_from.getTime(), from.getTime());
  await reject(app, "23503", () => insert(app, "read_snapshot_product_list_items", { ...first.row, product_id: b.product, registered_position: 3, urgent_position: 3, work_position: 3 }));
  await reject(app, "23505", () => insert(app, "read_snapshot_product_list_items", { ...first.row, product_id: secondProduct }));
  for (const bad of [{ display_revenue: { ...revenue(0), recipient: "금지" } }]) {
    await reject(app, "23514", () => insert(app, "read_snapshot_product_list_items", { ...first.row, ...bad }));
  }
  await reject(app, "23502", () => insert(app, "read_snapshot_product_list_items", { ...first.row, todo_count: null }));
  await reject(app, "23502", () => insert(app, "read_snapshot_product_list_items", { ...first.row, urgent_count: null }));
  await reject(app, "23502", () => insert(app, "read_snapshot_product_list_items", { ...first.row, display_revenue: null }));
  await reject(app, "23502", () => insert(app, "read_snapshot_product_list_items", { ...first.row, work_revenue: null }));
  await reject(app, "23514", () => insert(app, "read_snapshot_product_list_items", { ...first.row, urgent_count: -1 }));
  await app.query("COMMIT"); const frozen = (await payload(first.root)).rows;
  assert.equal(frozen[0].display_revenue.unknown_amount_count, 1); assert.equal(frozen[1].display_revenue.sales_amount, null);
  assert.equal(frozen[0].todo_count, "2"); assert.equal(frozen[0].urgent_count, "1");
  process.stdout.write("통과 PL02 단일 RR·최초 기간·900초/+24시간·정렬/표시 매출·미상null·닫힌 payload·tenant FK/중복\n");

  await begin();
  const rootFields = { seller_id: a.seller, actor_user_id: a.user, kind: "products", visibility_digest: visibility, request_fingerprint_salt: randomBytes(32), display_from: from, display_to: to, connection_token_id: legacy.token };
  await reject(app, "23514", () => insert(app, "read_snapshots", rootFields));
  const partial = await scr(app, false);
  const partialRoot = await insert(app, "read_snapshots", { ...rootFields, connection_token_id: partial.token });
  assert.equal((await app.query("SELECT connection_row_count FROM read_snapshots WHERE id=$1", [partialRoot])).rows[0].connection_row_count, null);
  await app.query("ROLLBACK");
  await begin(); const same = await scr();
  await reject(app, "23514", () => insert(app, "read_snapshots", { ...rootFields, connection_token_id: same.token, visibility_digest: hash("다른 가림") }));
  await reject(app, "23514", () => insert(app, "read_snapshots", { ...rootFields, connection_token_id: first.token })); await app.query("ROLLBACK");
  // 동일 asOf만 같아도 다른 build_xid의 SCR은 거부한다. 격리 owner만 판 표식을 합성한다.
  await begin(db, "sellerorder_owner"); const differentBuild = await scr(db);
  await db.query("SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED");
  await db.query("ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard");
  await db.query("UPDATE read_snapshots SET build_xid='1'::xid8 WHERE id=$1", [differentBuild.root]);
  await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard");
  await reject(db, "23514", () => insert(db, "read_snapshots", { ...rootFields, connection_token_id: differentBuild.token })); await db.query("ROLLBACK");
  await begin(); const incomplete = await build(); await app.query("ROLLBACK");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [incomplete.root])).rows[0].n, 0);
  await begin(); const missing = await scr(); await insert(app, "read_snapshots", { ...rootFields, connection_token_id: missing.token });
  assert.equal((await outcome(app.query("COMMIT"))).error?.code, "23514");
  process.stdout.write("통과 PL02-SUMMARY 독립 SCR 최초 token/asOf/count·다른 판/종류/visibility 거부·동일asOf 다른build_xid 거부·partial은NULL·미완결commit 전체거부\n");

  await begin(); await reject(app, "23514", () => insert(app, "read_snapshot_product_list_items", first.row));
  for (const change of [{ period_from: new Date("2026-10-01T00:00:00Z") }, { sort: "registered" }, { request_digest: hash("다른 검색") }, { scope_token_id: legacy.token }]) {
    await reject(app, "23514", () => insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: first.root, kind: "listProducts", scope_token_id: first.token, request_digest: first.digest, period_from: from, period_to: to, sort: "work_priority", after_position: 1, ...change }));
  }
  for (const sql of ["UPDATE read_snapshots SET expires_at=expires_at+interval '1 second'", "UPDATE read_snapshot_product_list_items SET urgent_count=0", "DELETE FROM read_snapshots", "SELECT request_digest FROM read_snapshot_tokens", "SELECT so_cleanup_read_snapshots(1)"]) await reject(app, "42501", () => app.query(sql));
  await reject(app, "22023", () => lock(first.cursor, hash("다른 q")));
  await reject(app, "22023", () => lock(first.cursor, first.digest, hash("변경 가림")));
  await reject(app, "22023", () => lock(first.cursor, first.digest, visibility, "listHomeProductSales"));
  assert.equal((await lock(first.cursor, first.digest)).rows[0].after_position, "1");
  const next = await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: first.root, kind: "listProducts", scope_token_id: first.token, request_digest: first.digest, period_from: from, period_to: to, sort: "work_priority", after_position: 2 });
  assert.equal((await lock(next, first.digest)).rows[0].expires_at.getTime(), header.expires_at.getTime()); await app.query("COMMIT");
  await begin(app, "sellerorder_app", b); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [first.root])).rows[0].n, 0); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_product_list_items WHERE snapshot_id=$1", [first.root])).rows[0].n, 0); await reject(app, "22023", () => lock(first.cursor, first.digest)); await app.query("ROLLBACK");
  await begin(); await app.query("SELECT set_config('app.user_id',$1,true)", [b.user]); assert.equal((await app.query("SELECT count(*)::int n FROM read_snapshot_product_list_items WHERE snapshot_id=$1", [first.root])).rows[0].n, 0); await reject(app, "22023", () => lock(first.cursor, first.digest)); await app.query("ROLLBACK");
  await begin(db, "sellerorder_owner"); await reject(db, "23514", () => db.query("UPDATE read_snapshot_product_list_items SET display_revenue=$2 WHERE snapshot_id=$1", [first.root, revenue(0)])); await db.query("ROLLBACK");
  process.stdout.write("통과 PL03 늦은 payload 추가/갱신 거부·최초 query binding·scope/종류/actor/tenant·app 권한\n");

  await begin(db, "sellerorder_owner");
  await db.query("UPDATE order_items SET cancel_confirmed_at=clock_timestamp() WHERE id=$1", [a.item]);
  const addedItem = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: a.option, quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "DB 합성 추가", external_order_type: "SALE", external_observed_at: new Date() });
  const resolved = (await db.query("UPDATE exceptions SET state='자동해소됨',version=version+1,resolved_at=clock_timestamp() WHERE id=$1 RETURNING version", [firstException])).rows[0];
  await insert(db, "state_events", { seller_id: a.seller, domain: "exception", exception_id: firstException, transition_id: "TRN-EXC-04", from_state: "열림", to_state: "자동해소됨", aggregate_version: resolved.version, actor_type: "system", occurred_at: new Date(), policy_revision: "T277-99-DB", correlation_id: id(), reason_code: "snapshot_fixture_resolved" });
  await db.query("UPDATE exceptions SET immediate_action=true WHERE id=$1", [secondException]);
  await exception(a.item, false); await exception(addedItem, true);
  await db.query("UPDATE sales_listings SET product_name_raw='현재 바뀐 요약 이름' WHERE id=$1", [listing]);
  await insert(db, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: id(), product_name_raw: "추가 요약 상품", option_text_raw: "", mapping_state: "발견됨" });
  await db.query("UPDATE products SET name='바뀐 상품 이름' WHERE id=$1", [a.product]); await db.query("COMMIT");
  assert.deepEqual((await payload(first.root)).rows, frozen);
  const summary = (await db.query("SELECT as_of,connection_token_id,connection_row_count FROM read_snapshots WHERE id=$1", [first.root])).rows[0];
  assert.deepEqual(summary, { as_of: header.as_of, connection_token_id: first.source.token, connection_row_count: "1" });
  await begin(); const locked = (await lock(first.cursor, first.digest)).rows[0];
  const secondPage = (await app.query("SELECT product_id,work_position,todo_count,urgent_count,display_revenue FROM read_snapshot_product_list_items WHERE seller_id=$1 AND snapshot_id=$2 AND work_position>$3 ORDER BY work_position LIMIT 2", [a.seller, locked.snapshot_id, locked.after_position])).rows;
  assert.deepEqual(secondPage, [Object.fromEntries(["product_id", "work_position", "todo_count", "urgent_count", "display_revenue"].map(k => [k, frozen[1][k]]))]); await app.query("COMMIT");
  await begin(); const refreshed = await build(); await app.query("COMMIT");
  assert.equal((await payload(refreshed.root)).rows[0].display_revenue.unknown_amount_count, 2);
  assert.equal((await payload(refreshed.root)).rows[0].display_revenue.sales_amount, null);
  assert.equal((await payload(refreshed.root)).rows[0].todo_count, "3"); assert.equal((await payload(refreshed.root)).rows[0].urgent_count, "2");
  assert.equal((await db.query("SELECT connection_row_count FROM read_snapshots WHERE id=$1", [refreshed.root])).rows[0].connection_row_count, "2");
  assert.notEqual(refreshed.root, first.root); assert.notDeepEqual(refreshed.salt, first.salt);
  process.stdout.write("통과 PL04 주문 추가/확인취소·예외 추가/해결/긴급도 변경 뒤 최초 두 count·순번·매출 불변·새 root 변경 반영(실제 HTTP 미검증)\n");

  // 검증 전용 격리 owner의 시계 합성이다. 런타임 TTL override는 추가하지 않는다.
  async function move(root: string, seconds: number) {
    await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()+$2*interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds' FROM t WHERE id=$1", [root, seconds]);
    await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE s.id=$1 AND t.snapshot_id=s.id", [root]);
    await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  }
  await begin(); const home = await insert(app, "read_snapshots", { seller_id: a.seller, actor_user_id: a.user, kind: "home", visibility_digest: visibility, request_fingerprint_salt: randomBytes(32), connection_token_id: (await scr()).token });
  await insert(app, "read_snapshot_tokens", { seller_id: a.seller, snapshot_id: home, kind: "home" });
  for (const dataset of ["products", "tasks", "dispatches"]) await insert(app, "read_snapshot_coverage", { seller_id: a.seller, snapshot_id: home, dataset, state: "complete", observed_as_of: new Date(), stale: false });
  await reject(app, "23514", () => insert(app, "read_snapshot_product_list_items", { ...first.row, snapshot_id: home })); await app.query("COMMIT");
  await move(home, -86401); await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(1000)"); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshots WHERE id=$1", [home])).rows[0].n, 0);
  assert.deepEqual((await payload(first.root)).rows, frozen);
  await begin(); assert.equal((await lock(first.cursor, first.digest)).rows[0].expires_at.getTime(), header.expires_at.getTime()); await app.query("COMMIT");
  process.stdout.write("통과 PL05 home 표시매출 저장금지·home root 삭제/cleanup 뒤 일반 root/payload/수명 독립\n");

  await move(first.root, 0.5); await begin(); const live = (await lock(first.cursor, first.digest)).rows[0];
  await db.query("SELECT pg_sleep(greatest(0,extract(epoch FROM $1::timestamptz-clock_timestamp()))+0.01)", [live.expires_at]);
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n, 0); await cleanup.query("COMMIT");
  await reject(app, "P0002", () => lock(first.cursor, first.digest)); await app.query("COMMIT");
  await begin(cleanup, "sellerorder_cleanup", b); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n, 0); await cleanup.query("COMMIT");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  assert.equal((await payload(first.root)).rowCount, 0);
  const minimal = (await db.query("SELECT actor_user_id,visibility_digest,display_from,connection_token_id,octet_length(request_fingerprint_salt)::int salt,payload_purged_at IS NOT NULL purged FROM read_snapshots WHERE id=$1", [first.root])).rows[0];
  assert.deepEqual(minimal, { actor_user_id: null, visibility_digest: null, display_from: null, connection_token_id: null, salt: 32, purged: true });
  await begin(); const binding = (await app.query("SELECT * FROM so_read_cursor_binding($1,'listProducts',$2)", [first.cursor, visibility])).rows[0];
  assert.equal(binding.scope_token_id, first.token); assert.equal(binding.period_from.getTime(), from.getTime()); assert.equal(binding.sort, "work_priority"); assert.deepEqual(binding.request_fingerprint_salt, first.salt);
  await reject(app, "P0002", () => lock(first.cursor, fingerprint(binding.request_fingerprint_salt, binding.scope_token_id)));
  await reject(app, "22023", () => lock(first.cursor, fingerprint(first.salt, first.token, "別の検索"))); await app.query("COMMIT");
  await move(first.root, -86399.5); await begin(); await reject(app, "P0002", () => lock(first.cursor, first.digest));
  const forget = (await db.query("SELECT forget_at FROM read_snapshot_tokens WHERE id=$1", [first.cursor])).rows[0].forget_at;
  await db.query("SELECT pg_sleep(greatest(0,extract(epoch FROM $1::timestamptz-clock_timestamp()))+0.01)", [forget]);
  await reject(app, "22023", () => lock(first.cursor, first.digest)); await reject(app, "22023", () => app.query("SELECT * FROM so_read_cursor_binding($1,'listProducts',$2)", [first.cursor, visibility])); await app.query("COMMIT");
  await begin(cleanup, "sellerorder_cleanup"); assert.equal((await cleanup.query("SELECT so_cleanup_read_snapshots(1000) n")).rows[0].n, 1); await cleanup.query("COMMIT");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE id=$1", [first.cursor])).rows[0].n, 0);
  process.stdout.write("통과 PL06 fresh clock 경계·열람/lock 비연장·cleanup SKIP LOCKED/tenant·최소 tombstone/솔트·생략 복원·410/변경400/+24h400\n");
} finally { await e.close(); await rm(previous, { recursive: true }); await rm(saltStage, { recursive: true }); }
