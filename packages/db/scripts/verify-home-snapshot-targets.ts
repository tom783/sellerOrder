import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import { environment, outcome } from "./g11-test-env.ts";
import { columns, components, fixture, name, publish, requiredExclusion, templateContext } from "./supplier-template-test.ts";
import { changed, readyKnown, readyOnly } from "./schedule-count-fixture.ts";

// T277-125 홈 할 일의 상품·판매 옵션 대상, 판매 중 고정, 나머지 N(DB.md §22). 격리 PG17 전용.
type Row = Record<string, unknown>;
const target = "20261224010000_home_snapshot_targets.sql";
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8");
// 계약 문서의 SQL을 그대로 실행한다. 문서와 시험이 따로 고쳐지는 것을 막는다.
// 변이는 그 글에서 조건 하나를 바꿔 만든다. 바꿀 자리가 하나가 아니면 멈춘다.
function documented(label: string, names: string[], change?: [from: string, to: string]) {
  const found = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(found.length, 2, label);
  let source = found[1]!.split("\n```")[0]!;
  // 준비됨을 고정한 열(T277-301)은 뒤의 판이 더한다. 이 시험은 그 앞 판에서 돌므로 그 조건만 빼고, 전체 식은 verify-ready-count.ts가 실행한다.
  if (label === "remaining") source = changed(source, readyKnown, readyOnly);
  if (change) { assert.equal(source.split(change[0]).length, 2, `변이 위치 하나 필요: ${change[0]}`); source = source.replace(change[0], () => change[1]); }
  const text = source.replace(/(?<!:):([a-z_]+)/g, (_, key: string) => { assert(names.includes(key), key); return `$${names.indexOf(key) + 1}`; });
  return (client: pg.Client, ...values: unknown[]) => client.query(text, values);
}
const onSaleSql = documented("on-sale", ["seller", "stopped"]);
const preparationSql = documented("preparation", ["seller", "on_sale_options", "waiting_items"]);
// 전달 경로 열은 다음 판(T277-140)이 더한다. 이 시험은 그 앞 판에서 돌므로 그 조건만 빼고, 전체 식은 verify-self-dispatch.ts가 실행한다.
const remainingSql = documented("remaining", ["seller", "snapshot"], ["\n                      AND coalesce(d.channel_snapshot, '') NOT IN ('trade_link', 'manual', 'self')", "\n                      AND false"]);

const e = await environment("hometargets");
const before = await mkdtemp(join(tmpdir(), "sellerorder-home-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-home-through-"));
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
const visibility = createHash("sha256").update("홈 합성 가림").digest();
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= target)) {
    await copyFile(`migrations/${file}`, join(through, file));
    if (file < target) await copyFile(`migrations/${file}`, join(before, file));
  }
  await e.migrate(before);
  const db = await e.client(), app = await e.client("sellerorder_app"), cleanup = await e.client("sellerorder_cleanup");
  await db.query("BEGIN"); const a = await fixture(db), b = await fixture(db); await templateContext(db, a, "sellerorder_owner");
  const s = { seller_id: a.seller! };
  const toss = await insert(db, "sales_sources", { ...s, kind: "toss", label: "토스 가" }), otherToss = await insert(db, "sales_sources", { ...s, kind: "toss", label: "토스 나" });
  const product = (label: string, more: Row = {}) => insert(db, "products", { ...s, name: label, ...more });
  const option = (owner: string, label: string, more: Row = {}) => insert(db, "sale_options", { ...s, product_id: owner, name: label, ...more });
  async function listing(more: Row = {}, linked?: string) {
    const external = String(more.external_product_id ?? id());
    const row = { ...s, sales_source_id: toss, source_listing_key: id(), external_product_id: external, product_name_raw: "판매 줄", option_text_raw: "기본", ...more, mapping_state: "발견됨" };
    const key = await insert(db, "sales_listings", row);
    if (linked) await insert(db, "mapping_rules", { ...s, listing_id: key, sales_source_id: row.sales_source_id, external_product_id: external, option_text_exact: row.option_text_raw, sale_option_id: linked, quantity_multiplier: 1, revision: 1, approved_by: a.user, approved_at: new Date() });
    const steps = linked ? [["TRN-MAP-02", "발견됨", "연결됨"], ...(more.mapping_state === "재확인필요" ? [["TRN-MAP-05", "연결됨", "재확인필요"]] : [])] : [];
    for (const [transition_id, from_state, to_state] of steps) {
      const version = (await db.query("UPDATE sales_listings SET mapping_state=$2,version=version+1 WHERE id=$1 RETURNING version", [key, to_state])).rows[0].version;
      await insert(db, "state_events", { ...s, domain: "listing", listing_id: key, transition_id, from_state, to_state, aggregate_version: version, actor_type: "system", occurred_at: new Date(), policy_revision: "T277-125", correlation_id: id(), reason_code: "home_target_fixture" });
    }
    return key;
  }
  async function exception(item = a.item) {
    const key = await insert(db, "exceptions", { ...s, kind: "template_required_missing", cause_domain: "order_item", cause_id: item, category: "발주", immediate_action: false, state: "열림" });
    await insert(db, "exception_targets", { ...s, exception_id: key, order_item_id: item }); return key;
  }
  const second = await product("둘째 상품"), secondOption = await option(second, "둘째 옵션");
  const connection = await insert(db, "channel_connections", { ...s, sales_source_id: toss, provider: "toss", external_account_id: id(), credential_generation: 1, state: "미연결" });
  const cause = await exception(), scheduled = new Date(), deadline = new Date(scheduled.getTime() + 1800000);
  const job = await insert(db, "jobs", { ...s, kind: "order.collect", read_write: "read", method: "api", execution_location: "server", connection_id: connection, scheduled_at: scheduled, available_at: scheduled, state: "예약됨", input_revision: 0, idempotency_key: id(), policy_revision: "T277-125" });
  await insert(db, "job_input_snapshots", { ...s, job_id: job, kind: "order.collect", input_revision: 0, policy_revision: "T277-125", initial_scheduled_at: scheduled, read_deadline_at: deadline, enqueue_cause: "scheduled", query_start: new Date(scheduled.getTime() - 3600000), query_end: scheduled, status_policy_revision: "T277-125" });
  const linked = [await listing({ external_product_id: "P1", option_text_raw: "빨강" }, a.option), await listing({ external_product_id: "P1", option_text_raw: "RED" }, a.option)];
  const elsewhere = await listing({}, secondOption), recheck = await listing({ mapping_state: "재확인필요" }, a.option);
  // 연결을 다른 옵션으로 바꾼 줄: 옛 규칙은 해제됐고 줄은 연결됨이다.
  const moved = await listing({ external_product_id: "옮긴 줄" }, a.option);
  await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE listing_id=$1", [moved]);
  await insert(db, "mapping_rules", { ...s, listing_id: moved, sales_source_id: toss, external_product_id: "옮긴 줄", option_text_exact: "기본", sale_option_id: secondOption, quantity_multiplier: 1, revision: 2, approved_by: a.user, approved_at: new Date() });
  const secret = "비밀 원문 상품명";
  const unlinked = await listing({ external_product_id: "같은 ID", product_name_raw: secret, option_text_raw: "파랑" });
  const twin = await listing({ sales_source_id: otherToss, external_product_id: "같은 ID", product_name_raw: secret, option_text_raw: "파랑" });
  await db.query("COMMIT");

  async function begin(client: pg.Client = app, role = "sellerorder_app", who: { seller: string | null; user: string } = a) {
    await client.query(`BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE ${role}`);
    await client.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
  }
  async function home(client: pg.Client, sale?: Map<string, boolean | null>, coverage: Row = {}, products?: string[]) {
    const common = { ...s, actor_user_id: a.user, visibility_digest: visibility };
    const source = await insert(client, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) });
    await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: source, dataset: "connection_rows", state: "complete", observed_as_of: new Date(), stale: false });
    const token = await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
    const root = await insert(client, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
    await insert(client, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" });
    for (const dataset of ["products", "tasks", "dispatches"]) {
      const state = coverage[dataset] ?? "complete"; if (state === "none") continue;
      await insert(client, "read_snapshot_coverage", { ...s, snapshot_id: root, dataset, state, observed_as_of: state === "uncollected" ? null : new Date(), stale: state !== "complete" });
    }
    const rows = (await client.query("SELECT id,name FROM products WHERE seller_id=$2 AND (id=ANY($1::uuid[]) OR ($1 IS NULL AND retired_at IS NULL)) ORDER BY id", [products ?? null, a.seller])).rows;
    for (const [n, p] of rows.entries()) await insert(client, "read_snapshot_products", { ...s, snapshot_id: root, product_id: p.id, product_name: p.name, normalized_name: p.name, registered_position: n + 1, urgent_position: n + 1, work_position: n + 1, ...(sale ? { on_sale: sale.get(p.id) } : {}) });
    return root;
  }
  let position = 0;
  const task = (client: pg.Client, root: string, more: Row) => insert(client, "read_snapshot_tasks", { ...s, snapshot_id: root, action_key: "order_preparation", category: "발주·상품", relation: "product", urgent: false, position: ++position, ...more });
  const preparation = (more: Row = {}) => ({ target_kind: "product", target_id: a.product, product_ids: [a.product], derived_on_read: true, ...more });
  const missing = (more: Row = {}) => ({ action_key: "mapping_missing_fields", target_kind: "sale_option", target_id: a.option, product_ids: [a.product], listing_ids: linked, ...more });
  const oldItem = (more: Row = {}) => ({ action_key: "review_order_item", target_kind: "order_item", target_id: a.item, product_ids: [a.product], exception_ids: [cause], ...more });
  const connect = (more: Row = {}) => ({ action_key: "review_connection", target_kind: "mapping_group", relation: "unlinked_sale", listing_ids: [unlinked], ...more });
  const tasks = async (root: string) => (await db.query("SELECT * FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [root])).rows;
  const catalog = async () => ({
    guard: (await db.query("SELECT oid,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE proname='so_read_snapshot_guard'")).rows,
    others: (await db.query("SELECT oid,prosrc,proacl,proowner,proconfig,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname<>'so_read_snapshot_guard' ORDER BY oid")).rows,
    policies: (await db.query("SELECT tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies ORDER BY tablename,policyname")).rows,
    acl: (await db.query("SELECT relname,relacl,relowner,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' ORDER BY relname")).rows,
    columnAcl: (await db.query("SELECT attrelid::regclass::text,attname,attacl FROM pg_attribute WHERE attacl IS NOT NULL ORDER BY 1,2")).rows,
    triggers: (await db.query("SELECT oid,tgname,tgenabled FROM pg_trigger ORDER BY oid")).rows,
    constraints: (await db.query("SELECT conname,pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid IN ('read_snapshot_tasks'::regclass,'read_snapshot_products'::regclass) ORDER BY conname")).rows,
  });

  // HT01: 기존 snapshot 행이 있는 직전 판에서 up → down → up
  await begin(); const legacy = await home(app); await task(app, legacy, oldItem()); await task(app, legacy, connect()); await app.query("COMMIT");
  const legacyTasks = await tasks(legacy), original = await catalog();
  await e.migrate(through); await e.migrate(through);
  const added = { derived_on_read: false, listing_source_id: null, listing_external_product_id: null, listing_product_name: null, option_name: null };
  assert.deepEqual(await tasks(legacy), legacyTasks.map(row => ({ ...row, ...added })));
  assert.deepEqual((await db.query("SELECT DISTINCT on_sale,archived FROM read_snapshot_products")).rows, [{ on_sale: null, archived: null }]);
  const upgraded = await catalog();
  for (const key of ["others", "policies", "acl", "columnAcl", "triggers"] as const) assert.deepEqual(upgraded[key], original[key], key);
  assert.deepEqual({ ...upgraded.guard[0], prosrc: "" }, { ...original.guard[0], prosrc: "" });
  await down(); assert.deepEqual(await tasks(legacy), legacyTasks); assert.deepEqual(await catalog(), original);
  await e.migrate(through); assert.deepEqual(await catalog(), upgraded);
  process.stdout.write("통과 HT01 기존 행이 있는 up/down/up: 기존 값·키 보존, 새 열은 모름, down 뒤 guard·제약 원상, 정책·권한·trigger 변경 0\n");

  // HT02: 옛 서버 방식 INSERT(새 열 없음)
  await begin(); const oldStyle = await home(app); await task(app, oldStyle, oldItem()); await task(app, oldStyle, connect()); await app.query("COMMIT");
  const [oldRow, oldGroup] = await tasks(oldStyle);
  assert.deepEqual([oldRow.target_key, oldGroup.target_key], legacyTasks.map(x => x.target_key));
  assert.equal(oldRow.option_name, null); assert.equal(oldGroup.listing_product_name, secret);
  assert.deepEqual((await db.query("SELECT DISTINCT on_sale,archived FROM read_snapshot_products WHERE snapshot_id=$1", [oldStyle])).rows, [{ on_sale: null, archived: false }]);
  await begin(); assert.equal((await remainingSql(app, a.seller, oldStyle)).rows[0].remaining, null); await app.query("COMMIT");
  // 매출용 snapshot도 보관 여부는 채워지고 판매 중은 모름이다. 다른 판매자의 상품은 전과 같이 거부된다.
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner"); const shelved = await product("매출만 남은 상품", { retired_at: new Date() }); await db.query("COMMIT");
  const plain = (root: string, key: string, at: number) => ({ ...s, snapshot_id: root, product_id: key, product_name: "상품", normalized_name: "상품", registered_position: at, urgent_position: at, work_position: at });
  await begin(); const sales = await insert(app, "read_snapshots", { ...s, actor_user_id: a.user, visibility_digest: visibility, kind: "sales", request_fingerprint_salt: randomBytes(32) });
  for (const [at, key] of [a.product, shelved].entries()) await insert(app, "read_snapshot_products", plain(sales, key, at + 1));
  assert.deepEqual((await app.query("SELECT product_id,on_sale,archived FROM read_snapshot_products WHERE snapshot_id=$1 ORDER BY registered_position", [sales])).rows, [{ product_id: a.product, on_sale: null, archived: false }, { product_id: shelved, on_sale: null, archived: true }]);
  assert.equal((await outcome(insert(app, "read_snapshot_products", plain(sales, b.product, 3)))).error?.code, "23503"); await app.query("ROLLBACK");
  process.stdout.write("통과 HT02 새 열을 모르는 INSERT 허용·대상 키 불변·연결 줄 이름과 보관 여부는 DB가 채움·판매 중 모름이면 N 없음·매출용 snapshot도 같음·다른 판매자의 상품 23503\n");

  // HT03: 새 대상 허용
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
  const pair = [await listing({ external_product_id: "묶음", product_name_raw: "이름 하나", option_text_raw: "같음" }), await listing({ external_product_id: "묶음", product_name_raw: "이름 둘", option_text_raw: "같음" })].sort();
  await db.query("COMMIT");
  const firstName = (await db.query("SELECT product_name_raw FROM sales_listings WHERE id=$1", [pair[0]])).rows[0].product_name_raw;
  await begin(); const allowed = await home(app);
  await task(app, allowed, preparation()); await task(app, allowed, missing());
  await task(app, allowed, missing({ action_key: "supplier_item_name_missing", listing_ids: [], exception_ids: [cause] }));
  await task(app, allowed, missing({ action_key: "inventory_reconfirmation", listing_ids: [], derived_on_read: true }));
  await task(app, allowed, missing({ action_key: "inventory_out_of_stock", listing_ids: [], exception_ids: [cause], urgent: true, due_at: new Date() }));
  // 판매 줄이 없는 직접 주문의 매칭 필요는 예외가 근거이고 긴급·기한을 가진다. 판매 줄과 예외가 함께 있어도 한 건이다.
  const due = new Date(), direct = missing({ target_id: secondOption, product_ids: [second], listing_ids: [], exception_ids: [cause], urgent: true, due_at: due });
  await task(app, allowed, direct); await app.query("SAVEPOINT derived");
  const urgentDerived = (await outcome(task(app, allowed, { ...direct, exception_ids: [], derived_on_read: true }))).error as (Error & { constraint?: string }) | undefined;
  assert.equal(urgentDerived?.constraint, "read_snapshot_tasks_catalog_target"); await app.query("ROLLBACK TO SAVEPOINT derived");
  await task(app, allowed, connect()); await task(app, allowed, connect({ listing_ids: [twin] })); await task(app, allowed, connect({ listing_ids: [pair[1], pair[0]] }));
  await app.query("COMMIT");
  const stored = await tasks(allowed); assert.equal(stored.length, 9);
  assert.deepEqual([stored[5].exception_ids, stored[5].listing_ids, stored[5].derived_on_read, stored[5].urgent, stored[5].due_at], [[cause], [], false, true, due]);
  const rows = stored.filter(row => row.id !== stored[5].id);
  await begin(); const both = await home(app); await task(app, both, missing({ exception_ids: [cause] })); await app.query("ROLLBACK");
  assert.deepEqual(rows[1].listing_ids, linked); assert.deepEqual(rows.slice(0, 5).map(x => x.option_name), [null, ...Array(4).fill("공급가 옵션")]);
  assert.deepEqual(rows.slice(0, 5).map(x => x.derived_on_read), [true, false, false, true, false]);
  const names = (row: Row) => [row.listing_source_id, row.listing_external_product_id, row.listing_product_name, row.option_name];
  assert.deepEqual(names(rows[5]), [toss, "같은 ID", secret, "파랑"]); assert.deepEqual(names(rows[6]), [otherToss, "같은 ID", secret, "파랑"]);
  assert.equal(rows[7].listing_product_name, firstName);
  process.stdout.write("통과 HT03 상품 대상(예외 없음)·옵션 대상(여러 줄이 한 건)·같은 옵션의 할 일 넷·판매 줄 없는 직접 주문의 매칭 필요(예외 근거, 긴급·기한)·같은 이름의 두 판매처 구분·대표 줄은 순서와 무관\n");

  // HT04: 거부와 변이. 규칙 하나를 빼면 같은 입력의 결과가 달라져야 한다.
  const drop = (constraint: string, table = "read_snapshot_tasks") => async () => { await db.query(`ALTER TABLE ${table} DROP CONSTRAINT ${constraint}`); };
  const without = (text: string, replacement = "") => async () => {
    const source = (await db.query("SELECT pg_get_functiondef('so_read_snapshot_guard()'::regprocedure) def")).rows[0].def as string;
    assert.equal(source.split(text).length, 2, `변이 위치 하나 필요: ${text}`); await db.query(source.replace(text, () => replacement));
  };
  // CHECK의 한 조건만 뺀다. 저장된 식의 해당 부분을 true로 바꿔 다시 건다.
  const loosen = (constraint: string, text: string) => async () => {
    const def = (await db.query("SELECT pg_get_constraintdef(oid) def FROM pg_constraint WHERE conname=$1 AND conrelid='read_snapshot_tasks'::regclass", [constraint])).rows[0].def as string;
    assert.equal(def.split(text).length, 2, `변이 위치 하나 필요: ${text}\n${def}`);
    await db.query(`ALTER TABLE read_snapshot_tasks DROP CONSTRAINT ${constraint}, ADD CONSTRAINT ${constraint} ${def.replace(text, "true")} NOT VALID`);
  };
  const productRule = without("IF NEW.target_kind='product' AND NEW.product_ids IS DISTINCT FROM ARRAY[NEW.target_id] THEN", "IF false THEN");
  const optionRule = without("IF NEW.product_ids IS DISTINCT FROM ARRAY[opt.product_id] THEN", "IF false THEN");
  const tenantRule = without("IF target IS NULL THEN RAISE", "IF false THEN RAISE");
  const evidence = "read_snapshot_tasks_evidence", catalogTarget = "read_snapshot_tasks_catalog_target", frozen = "read_snapshot_tasks_frozen_names";
  const refusals: [string, Row, string, string, () => Promise<void>][] = [
    ["다른 판매자의 상품", preparation({ target_id: b.product }), "23503", "처리 대상 tenant 불일치", tenantRule],
    ["다른 판매자의 옵션", missing({ target_id: b.option }), "23503", "처리 대상 tenant 불일치", tenantRule],
    ["없는 상품 ID", preparation({ target_id: id() }), "23503", "처리 대상 tenant 불일치", tenantRule],
    ["없는 옵션 ID", missing({ target_id: id() }), "23503", "처리 대상 tenant 불일치", tenantRule],
    ["상품 대상과 다른 상품", preparation({ product_ids: [second] }), "23514", "상품 대상과 걸린 상품 불일치", productRule],
    ["상품 대상에 상품 둘", preparation({ product_ids: [a.product, second] }), "23514", "상품 대상과 걸린 상품 불일치", productRule],
    ["옵션의 상품이 아님", missing({ product_ids: [second] }), "23514", "판매 옵션 대상과 걸린 상품 불일치", optionRule],
    ["옵션 대상에 다른 상품이 섞임", missing({ product_ids: [a.product, second] }), "23514", "판매 옵션 대상과 걸린 상품 불일치", optionRule],
    ["연결 안 된 줄", missing({ listing_ids: [unlinked] }), "23514", "판매 옵션에 연결된 판매 줄 필요", without("(m.mapping_state<>'연결됨'\n      OR NOT EXISTS(", "(false\n      AND NOT EXISTS(")],
    ["재확인할 줄", missing({ listing_ids: [recheck] }), "23514", "판매 옵션에 연결된 판매 줄 필요", without("m.mapping_state<>'연결됨'\n      OR", "false\n      OR")],
    ["다른 옵션의 줄", missing({ listing_ids: [elsewhere] }), "23514", "판매 옵션에 연결된 판매 줄 필요", without(" AND r.sale_option_id=NEW.target_id")],
    ["해제된 규칙만 이 옵션을 가리키는 줄", missing({ listing_ids: [moved] }), "23514", "판매 옵션에 연결된 판매 줄 필요", without("r.sale_option_id=NEW.target_id AND r.retired_at IS NULL", "r.sale_option_id=NEW.target_id")],
    ["모르는 종류", oldItem({ target_kind: "stock", target_id: connection }), "23514", "read_snapshot_tasks_target_kind_check", drop("read_snapshot_tasks_target_kind_check")],
    ["기존 종류에서 근거 없음", oldItem({ exception_ids: [] }), "23514", evidence, loosen(evidence, "(derived_on_read = ((cardinality(exception_ids) + cardinality(listing_ids)) = 0))")],
    ["기존 종류를 읽기 판정으로 표시", oldItem({ exception_ids: [], derived_on_read: true }), "23514", evidence, loosen(evidence, "(target_kind = ANY (ARRAY['product'::text, 'sale_option'::text]))")],
    ["새 종류에서 근거 없음을 밝히지 않음", missing({ listing_ids: [] }), "23514", evidence, drop(evidence)],
    ["근거가 있는데 읽기 판정", missing({ derived_on_read: true }), "23514", evidence, drop(evidence)],
    ["연결 줄 할 일에 판매 줄 없음", connect({ listing_ids: [], exception_ids: [cause] }), "23514", "연결 처리 줄의 정확키 원천 필요", without("IF cardinality(NEW.listing_ids)=0 THEN", "IF false THEN")],
    ["다른 분류", preparation({ category: "송장" }), "23514", catalogTarget, loosen(catalogTarget, "(category = '발주·상품'::text)")],
    ["작업 근거", missing({ job_ids: [job] }), "23514", catalogTarget, loosen(catalogTarget, "(cardinality(job_ids) = 0)")],
    ["상품 대상에 예외", preparation({ exception_ids: [cause], derived_on_read: false }), "23514", catalogTarget, loosen(catalogTarget, "((target_kind = 'sale_option'::text) OR derived_on_read)")],
    ["읽기 판정인데 긴급", preparation({ urgent: true }), "23514", catalogTarget, loosen(catalogTarget, "(NOT urgent)")],
    ["읽기 판정인데 기한", preparation({ due_at: new Date() }), "23514", catalogTarget, loosen(catalogTarget, "(due_at IS NULL)")],
    ["옵션 대상에 판매처 이름을 넣음", missing({ listing_product_name: "지어낸 이름" }), "23514", frozen, drop(frozen)],
    ["기존 종류에 이름을 넣음", oldItem({ option_name: "지어낸 이름" }), "23514", frozen, drop(frozen)],
  ];
  for (const [label, row, code, message, mutate] of refusals) {
    await begin(); const root = await home(app); const refused = (await outcome(task(app, root, row))).error as (Error & { code: string; constraint?: string }) | undefined; await app.query("ROLLBACK");
    assert.equal(refused?.code, code, `${label}: ${refused?.message ?? "거부되지 않음"}`); assert(refused.message.includes(message) || refused.constraint === message, `${label}: ${refused.message}`);
    await begin(db, "sellerorder_owner"); await mutate(); const mutated = await home(db);
    const loose = (await outcome(task(db, mutated, row))).error as (Error & { code: string; constraint?: string }) | undefined; await db.query("ROLLBACK");
    assert(!loose || !(loose.message.includes(message) || loose.constraint === message), `${label}: 규칙을 빼도 같은 거부가 남음`);
  }
  // 이름을 빈 채로 두는 변이: guard가 채우지 않으면 옵션 대상은 저장되지 않는다.
  await begin(db, "sellerorder_owner"); await without("NEW.option_name:=opt.name;")(); const unnamed = await home(db);
  assert.equal((await outcome(task(db, unnamed, missing()))).error?.code, "23514"); await db.query("ROLLBACK");
  // 연결 줄의 원문을 위조해 넣어도 DB 값으로 바뀐다. 채우는 문장을 빼면 위조한 값이 남는다.
  const truth: Row = { listing_source_id: toss, listing_external_product_id: "같은 ID", listing_product_name: secret, option_name: "파랑" };
  const forgedNames: Row = { listing_source_id: otherToss, listing_external_product_id: "위조 ID", listing_product_name: "위조 상품명", option_name: "위조 옵션" };
  const kept = async (client: pg.Client) => { const root = await home(client), key = await task(client, root, connect(forgedNames)); return (await client.query(`SELECT ${Object.keys(truth).join(",")} FROM read_snapshot_tasks WHERE id=$1`, [key])).rows[0] as Row; };
  await begin(); assert.deepEqual(await kept(app), truth); await app.query("ROLLBACK");
  for (const [column, source] of [["listing_source_id", "sales_source_id"], ["listing_external_product_id", "external_product_id"], ["listing_product_name", "product_name_raw"], ["option_name", "option_text_raw"]] as const) {
    await begin(db, "sellerorder_owner"); await without(`NEW.${column}:=l.${source};`)(); assert.deepEqual(await kept(db), { ...truth, [column]: forgedNames[column] }, column); await db.query("ROLLBACK");
  }
  await begin(); const twice = await home(app); await task(app, twice, missing()); await task(app, twice, missing({ action_key: "supplier_item_name_missing", listing_ids: [], exception_ids: [cause] }));
  for (const again of [missing(), missing({ listing_ids: [linked[0]!] })]) { await app.query("SAVEPOINT again"); assert.equal((await outcome(task(app, twice, again))).error?.code, "23505"); await app.query("ROLLBACK TO SAVEPOINT again"); }
  await app.query("ROLLBACK");
  assert.deepEqual(await catalog(), upgraded);
  process.stdout.write(`통과 HT04 거부 ${refusals.length}종과 변이 ${refusals.length}종(규칙을 빼면 거부가 사라짐)·이름 채움 변이·위조한 원문 네 칸은 DB 값으로 바뀜(변이 4종)·같은 할 일 중복 23505\n`);

  // HT05: 잘못된 연결 줄 입력의 오류에 판매처 원문이 남지 않는다.
  // RLS를 받는 역할에는 PostgreSQL이 실패 행을 숨기므로, 그 상세를 볼 수 있는 superuser 연결로 확인한다.
  const spill = async (more: Row) => {
    const root = await home(db); await db.query("RESET ROLE"); const error = (await outcome(task(db, root, connect(more)))).error; assert(error);
    assert(["23514", "23502"].includes(error.code), error.message); return JSON.stringify([error.message, (error as unknown as Row).detail, error.where]).includes(secret);
  };
  for (const more of [{ urgent: null }, { category: "없는 분류" }, { action_key: "잘못" }, { position: 0 }, { relation: "product" }, { operation_kind: "order.collect" }, { derived_on_read: true }]) { await begin(db, "sellerorder_owner"); assert.equal(await spill(more), false, JSON.stringify(more)); await db.query("ROLLBACK"); }
  await begin(db, "sellerorder_owner"); await without("AND NOT NEW.derived_on_read) IS NOT TRUE THEN", "AND NOT NEW.derived_on_read) IS NULL AND false THEN")();
  assert.equal(await spill({ urgent: null }), true, "변이에서 원문이 드러나지 않음"); await db.query("ROLLBACK");
  process.stdout.write("통과 HT05 잘못된 연결 줄 입력 7종의 오류에 판매처 원문 없음(검사를 빼면 드러남)\n");

  // HT06: 판매 중·발주 준비. 확인된 판매중지 값은 아직 없어 합성 값을 쓴다.
  const stop = "합성-확인된-판매중지";
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
  const expected = new Map<string, [string, boolean]>();
  async function sale(label: string, on: boolean, lines: Row[], direct = false) {
    const key = await product(label, { default_supplier_id: a.supplier }), owned = await option(key, label); expected.set(key, [label, on]);
    for (const line of lines) await listing(line, owned);
    if (direct) await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: owned, quantity: 1, name_snapshot: label, option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
    return { key, option: owned };
  }
  const gone = { missing_since: new Date() }, stopped = { sale_status_raw: stop }, there = { sales_source_id: otherToss };
  const oneSells = await sale("한 곳만 판매", true, [{ ...stopped }, { ...there, sale_status_raw: "SELLING" }]);
  const allStopped = await sale("모두 판매중지", false, [{ ...stopped }, { ...there, ...stopped }]);
  await sale("삭제", false, [gone]); await sale("삭제와 판매", true, [gone, { ...there, sale_status_raw: "SELLING" }]);
  await sale("삭제와 판매중지", false, [gone, { ...there, ...stopped }]);
  await sale("일시 품절", true, [{ sale_status_raw: "SOLD_OUT" }]); await sale("상태 불명", true, [{}]); await sale("처음 보는 값", true, [{ sale_status_raw: "NEW_VALUE" }]);
  await sale("재확인할 줄도 판매", true, [{ mapping_state: "재확인필요", sale_status_raw: "SELLING" }]);
  await sale("줄 없음", false, []); const directOnly = await sale("줄 없음+직접 주문", true, [], true);
  await sale("모두 중지+직접 주문", false, [stopped], true); await sale("보관된 줄", false, [{ retired_at: new Date() }]);
  await sale("직접 판매 줄만 있고 주문 없음", false, [{ sales_source_id: a.source }]);
  // 끊은 판매처, 해제한 규칙은 판매처 줄로 보지 않는다. 판매처 주문만 있는 옵션은 직접 주문이 아니다.
  const closedSource = await insert(db, "sales_sources", { ...s, kind: "toss", label: "끊은 토스", retired_at: new Date() });
  await sale("끊은 판매처에서만 판매", false, [{ sales_source_id: closedSource, sale_status_raw: "SELLING" }]);
  const released = await sale("해제한 규칙만 남음", false, [{ sale_status_raw: "SELLING" }]);
  await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE sale_option_id=$1", [released.option]);
  const marketOnly = await sale("판매처 주문만 있음", false, []);
  await insert(db, "order_items", { ...s, order_id: await insert(db, "orders", { ...s, sales_source_id: toss, external_order_id: id(), origin: "marketplace", ordered_at: new Date() }), sales_source_id: toss, external_order_item_id: id(), sale_option_id: marketOnly.option, quantity: 1, name_snapshot: "", option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const retiredLine = await sale("보관한 옵션만 판매처에서 판매", false, [{ sale_status_raw: "SELLING" }]); await option(retiredLine.key, "판매한 적 없는 옵션");
  await db.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE id=$1", [retiredLine.option]);
  const bare = await product("옵션이 없는 상품"); expected.set(bare, ["옵션이 없는 상품", false]);
  // 상품은 활성 옵션의 판정을 모은다. 보관한 옵션이 팔린 적이 있어도 상품을 판매 중으로 만들지 않는다.
  const mixed = await sale("다른 옵션만 직접 주문", true, [stopped]), directOption = await option(mixed.key, "직접 주문 옵션");
  const retiredDirect = await sale("보관한 옵션만 직접 주문", false, [], true); await option(retiredDirect.key, "팔린 적 없는 옵션");
  await db.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE id=$1", [retiredDirect.option]);
  await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: directOption, quantity: 1, name_snapshot: "직접", option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  await db.query("COMMIT");
  async function judge(client: pg.Client, values = [stop], query = onSaleSql) {
    const found = (await query(client, a.seller, values)).rows as { product_id: string; option_id: string | null; on_sale: boolean }[];
    return { products: new Map(found.filter(x => !x.option_id).map(x => [x.product_id, x.on_sale])), options: new Map(found.filter(x => x.option_id).map(x => [x.option_id!, x.on_sale])) };
  }
  await begin(); const judged = await judge(app), unconfirmed = await judge(app, []); await app.query("COMMIT");
  for (const [key, [label, on]] of expected) assert.equal(judged.products.get(key), on, label);
  assert.equal(judged.options.get(oneSells.option), true); assert.equal(judged.options.get(directOption), true); assert.equal(judged.options.get(mixed.option), false); assert.equal(judged.options.get(allStopped.option), false);
  assert.equal(unconfirmed.products.get(allStopped.key), true); assert(![...judged.products.keys()].includes(b.product));

  // 판매 중 SQL의 조건을 하나씩 빼면 바로 그 사례의 판정만 바뀐다.
  const saleMutations: [string, string, string, string[]][] = [
    ["끊은 판매처", "s.retired_at IS NULL AND s.kind <> 'manual'", "s.kind <> 'manual'", ["끊은 판매처에서만 판매"]],
    ["보관한 옵션", "WHERE o.seller_id = :seller AND o.retired_at IS NULL", "WHERE o.seller_id = :seller", ["보관한 옵션만 직접 주문", "보관한 옵션만 판매처에서 판매"]],
    ["해제한 규칙", "WHERE r.seller_id = :seller AND r.retired_at IS NULL", "WHERE r.seller_id = :seller", ["해제한 규칙만 남음"]],
    ["직접 주문의 판매처 종류", " AND s.kind = 'manual'", "", ["판매처 주문만 있음"]],
    ["보관된 줄", " AND l.retired_at IS NULL", "", ["보관된 줄"]],
    ["직접 판매 줄", " AND s.kind <> 'manual'", "", ["직접 판매 줄만 있고 주문 없음"]],
  ];
  for (const [label, from, to, flipped] of saleMutations) {
    await begin(); const mutated = (await judge(app, [stop], documented("on-sale", ["seller", "stopped"], [from, to]))).products; await app.query("COMMIT");
    assert.deepEqual([...expected].filter(([key, [, on]]) => mutated.get(key) !== on).map(([, [name]]) => name).sort(), [...flipped].sort(), `${label} 조건을 뺀 판정`);
  }

  process.stdout.write(`통과 HT06 DB.md의 판매 중 식 ${expected.size}종·옵션 판정·미확인 중지 값은 판매 중, 조건을 뺀 변이 ${saleMutations.length}종은 해당 사례만 바뀜\n`);

  // HT07: 나머지 N과 페이지 일관성
  const list = [a.product, second, oneSells.key, directOnly.key, allStopped.key];
  const flags = new Map<string, boolean | null>([[a.product, true], [second, true], [oneSells.key, true], [directOnly.key, true], [allStopped.key, false]]);
  async function remaining(work: Row[], sale: Map<string, boolean | null> | undefined = flags, coverage: Row = {}) {
    await begin(); const root = await home(app, sale, coverage, list); for (const row of work) await task(app, root, row);
    const value = (await remainingSql(app, a.seller, root)).rows[0].remaining; await app.query("ROLLBACK"); return value;
  }
  const wide = (products: string[]) => ({ action_key: "review_batch", target_kind: "batch", target_id: a.batch, product_ids: products, exception_ids: [cause] });
  const unrelated = { action_key: "review_connection_state", target_kind: "connection", target_id: connection, category: "연결·실행기", relation: "unrelated", exception_ids: [cause] };
  assert.equal(await remaining([]), "4"); assert.equal(await remaining([preparation()]), "3"); assert.equal(await remaining([preparation(), missing()]), "3");
  assert.equal(await remaining([wide([a.product, second])]), "2"); assert.equal(await remaining([wide([a.product, allStopped.key])]), "3"); assert.equal(await remaining([unrelated, connect()]), "4");
  assert.equal(await remaining([wide([a.product, second, oneSells.key, directOnly.key])]), "0");
  assert.equal(await remaining([], new Map([...flags, [allStopped.key, null]])), null);
  for (const dataset of ["products", "tasks", "dispatches"]) for (const state of ["partial", "uncollected"]) assert.equal(await remaining([], flags, { [dataset]: state }), null, `${dataset} ${state}`);

  // 차수에 든 뒤 보관한 상품. 열린 예외가 있어도 DB는 보관을 막지 않는다(DB.md §22.3).
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
  const orderItem = async (sale_option_id: string) => {
    const item = await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id, quantity: 1, name_snapshot: "보관", option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
    const run = await insert(db, "fulfillment_runs", { ...s, order_item_id: item, supplier_id: a.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    await insert(db, "po_lines", { ...s, batch_id: a.batch, fulfillment_id: run, order_item_id: item, product_snapshot: "보관", option_snapshot: "", sku_snapshot: [], quantity: 1, supplier_id: a.supplier });
    return { item, open: await exception(item) };
  };
  const archived = await product("보관할 상품"), archivedOption = await option(archived, "보관할 옵션"), closedOption = await option(second, "옵션만 보관");
  const archivedListing = await listing({ ...there, sale_status_raw: "SELLING", mapping_state: "재확인필요" }, archivedOption), held = await orderItem(archivedOption), closed = await orderItem(closedOption);
  await db.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [archived]); await db.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE id=ANY($1)", [[archivedOption, closedOption]]);
  await db.query("COMMIT");
  await begin(); const judgedArchive = await judge(app);
  assert.equal(judgedArchive.products.get(archived), false, "판매처에서 팔고 있어도 보관한 상품은 false"); assert.equal(judgedArchive.options.has(archivedOption), false); assert.equal(judgedArchive.options.has(closedOption), false);
  const heldTask = missing({ action_key: "supplier_item_name_missing", target_id: archivedOption, product_ids: [archived], listing_ids: [], exception_ids: [held.open] });
  // 보관한 상품이 없는 snapshot: 그 상품의 옵션 대상은 거부되고, 옵션만 보관한 경우는 저장된다.
  const activeOnly = await home(app, judgedArchive.products); await app.query("SAVEPOINT held");
  const refusedHeld = (await outcome(task(app, activeOnly, heldTask))).error; assert.equal(refusedHeld?.code, "23514"); assert(refusedHeld.message.includes("처리 줄 전체 근거/상품 tenant 불일치")); await app.query("ROLLBACK TO SAVEPOINT held");
  await task(app, activeOnly, missing({ action_key: "supplier_item_name_missing", target_id: closedOption, product_ids: [second], listing_ids: [], exception_ids: [closed.open] })); await app.query("COMMIT");
  // 보관한 상품을 넣은 snapshot: 주문이 걸린 할 일(옵션·주문·재확인할 연결 줄)을 담아도 N은 그대로다.
  const heldWork = [heldTask, oldItem({ target_id: held.item, product_ids: [archived], exception_ids: [held.open] }), connect({ action_key: "review_mapping", relation: "product", product_ids: [archived], listing_ids: [archivedListing] })];
  const archiveHome = async (withTask: boolean) => {
    await begin(); const root = await home(app, new Map([...flags, [archived, judgedArchive.products.get(archived)!]]), {}, [...list, archived]);
    await insert(app, "read_snapshot_dispatches", { ...s, snapshot_id: root, batch_id: a.batch, scheduled_at: "2026-12-14T15:00:00Z", batch_state: "차수열림", sent: false });
    await insert(app, "read_snapshot_dispatch_items", { ...s, snapshot_id: root, batch_id: a.batch, order_item_id: held.item, product_id: archived, sale_option_id: archivedOption });
    if (withTask) for (const row of heldWork) await task(app, root, row);
    const value = (await remainingSql(app, a.seller, root)).rows[0].remaining; await app.query("COMMIT");
    assert.deepEqual((await db.query("SELECT p.on_sale,p.archived,d.product_id FROM read_snapshot_products p JOIN read_snapshot_dispatch_items d ON d.snapshot_id=p.snapshot_id AND d.product_id=p.product_id WHERE p.snapshot_id=$1", [root])).rows, [{ on_sale: false, archived: true, product_id: archived }]);
    assert.deepEqual((await tasks(root)).map(x => x.product_ids), withTask ? heldWork.map(() => [archived]) : []); return value;
  };
  assert.equal(await remaining([]), "4"); assert.equal(await archiveHome(false), "4"); assert.equal(await archiveHome(true), "4");
  // 보관 여부는 넣은 값과 상관없이 DB가 채운다. 보관한 상품은 판매 중일 수 없고 읽기에서 판정한 할 일을 가질 수 없다.
  type Refused = (Error & { code: string; constraint?: string }) | undefined;
  const onSaleArchived = (client: pg.Client) => home(client, new Map([[archived, true]]), {}, [archived]);
  await begin(); const soldArchive = (await outcome(onSaleArchived(app))).error as Refused; await app.query("ROLLBACK");
  assert.deepEqual([soldArchive?.code, soldArchive?.constraint], ["23514", "read_snapshot_products_archived_not_on_sale"]);
  for (const mutate of [drop("read_snapshot_products_archived_not_on_sale", "read_snapshot_products"), without("  SELECT p.retired_at IS NOT NULL INTO NEW.archived FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_id;\n")]) {
    await begin(db, "sellerorder_owner"); await mutate(); assert.equal((await outcome(onSaleArchived(db))).error, undefined, "규칙을 빼도 거부가 남음"); await db.query("ROLLBACK");
  }
  const derivedHeld = [preparation({ target_id: archived, product_ids: [archived] }), missing({ action_key: "inventory_reconfirmation", target_id: archivedOption, product_ids: [archived], listing_ids: [], derived_on_read: true })];
  for (const row of derivedHeld) {
    const root = (client: pg.Client) => home(client, new Map([[archived, false]]), {}, [archived]);
    await begin(); const refused = (await outcome(task(app, await root(app), row))).error as Refused; await app.query("ROLLBACK");
    assert.equal(refused?.code, "23514"); assert(refused.message.includes("보관한 상품의 읽기 판정 할 일 금지"), refused.message);
    await begin(db, "sellerorder_owner"); await without("IF NEW.derived_on_read AND EXISTS(", "IF false AND EXISTS(")(); assert.equal((await outcome(task(db, await root(db), row))).error, undefined, "규칙을 빼도 거부가 남음"); await db.query("ROLLBACK");
  }
  // 다른 판매자가 상품을 보관해도 이 판매자의 읽기 판정 할 일은 그대로 저장되고, 남의 상품은 앞의 검사에서 거부된다.
  await db.query("BEGIN"); await templateContext(db, b, "sellerorder_owner"); await db.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [b.product]); await db.query("COMMIT");
  await begin(); const neighbour = await home(app); await task(app, neighbour, preparation());
  const foreign = (await outcome(task(app, neighbour, preparation({ target_id: b.product, product_ids: [b.product] })))).error as Refused; assert(foreign?.message.includes("처리 줄 전체 근거/상품 tenant 불일치"), foreign?.message); await app.query("ROLLBACK");
  await begin(); const forged = await home(app, new Map(), {}, []);
  await insert(app, "read_snapshot_products", { ...s, snapshot_id: forged, product_id: archived, product_name: "보관할 상품", normalized_name: "보관할 상품", registered_position: 1, urgent_position: 1, work_position: 1, on_sale: false, archived: false });
  assert.equal((await app.query("SELECT archived FROM read_snapshot_products WHERE snapshot_id=$1", [forged])).rows[0].archived, true); await app.query("ROLLBACK");
  assert.deepEqual(await catalog(), upgraded);

  await begin(); const page = await home(app, (await judge(app)).products); await task(app, page, preparation()); await task(app, page, missing()); await task(app, page, connect()); await task(app, page, preparation({ target_id: oneSells.key, product_ids: [oneSells.key] })); await app.query("COMMIT");
  const read = async (root: string) => {
    await begin(); const result = { tasks: (await app.query("SELECT * FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [root])).rows, products: (await app.query("SELECT * FROM read_snapshot_products WHERE snapshot_id=$1 ORDER BY registered_position", [root])).rows, remaining: (await remainingSql(app, a.seller, root)).rows[0].remaining };
    await app.query("COMMIT"); return result;
  };
  const first = await read(page); assert.notEqual(first.remaining, null);
  // 첫 페이지 뒤 보관할 두 상품: 하나는 할 일이 있고 하나는 나머지 N에 든다.
  const later = [oneSells.key, directOnly.key], shown = (rows: Row[]) => later.map(key => rows.find(x => x.product_id === key)).map(x => [x?.on_sale, x?.archived]);
  assert.deepEqual(shown(first.products), [[true, false], [true, false]]);
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
  await db.query("UPDATE sales_listings SET product_name_raw='바뀐 이름',option_text_raw='바뀐 옵션' WHERE id=$1", [unlinked]);
  await db.query("UPDATE sales_listings SET sale_status_raw=$1,missing_since=clock_timestamp() WHERE seller_id=$2", [stop, a.seller]);
  await db.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=ANY($1)", [later]);
  await db.query("UPDATE sale_options SET name='바뀐 옵션' WHERE id=$1", [a.option]); await db.query("COMMIT");
  assert.deepEqual(await read(page), first);
  await begin(); const now = (await judge(app)).products, fresh = await home(app, now, {}, [...now.keys()]); await task(app, fresh, connect()); await app.query("COMMIT");
  const next = await read(fresh); assert.equal(next.tasks[0].listing_product_name, "바뀐 이름"); assert(Number(next.remaining) < Number(first.remaining)); assert.deepEqual(shown(next.products), [[false, true], [false, true]]);
  process.stdout.write("통과 HT07 N: 단일·여러 상품·무관·모름·부분 확인·0·보관한 상품(차수와 주문이 걸린 할 일 셋을 담아도 N 불변)·보관 거부 2종과 변이, 첫 페이지 뒤 이름·상태 변경과 보관에도 같은 snapshot의 이름·순서·보관 표시·할 일·N 불변, 새 snapshot만 반영\n");

  // HT08: 권한·만료·정리·down
  for (const sql of ["UPDATE read_snapshot_products SET on_sale=true", "UPDATE read_snapshot_tasks SET option_name='x'", "DELETE FROM read_snapshot_tasks"]) { await begin(); assert.equal((await outcome(app.query(sql))).error?.code, "42501", sql); await app.query("ROLLBACK"); }
  for (const table of ["read_snapshot_products", "read_snapshot_tasks"]) {
    await begin(app, "sellerorder_app", b); assert.equal((await app.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n, 0); await app.query("ROLLBACK");
    await begin(app, "sellerorder_app", { seller: a.seller, user: b.user }); assert.equal((await app.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n, 0); await app.query("ROLLBACK");
  }
  await begin(db, "sellerorder_owner"); assert.equal((await outcome(db.query("UPDATE read_snapshot_products SET on_sale=NOT on_sale WHERE on_sale IS NOT NULL"))).error?.code, "23514"); await db.query("ROLLBACK");
  await begin(); assert.equal((await outcome(task(app, page, preparation({ action_key: "late" })))).error?.code, "23514"); await app.query("ROLLBACK");
  const lifetime = (await db.query("SELECT DISTINCT extract(epoch FROM expires_at-as_of)::int live,extract(epoch FROM forget_at-expires_at)::int forget FROM read_snapshots")).rows; assert.deepEqual(lifetime, [{ live: 900, forget: 86400 }]);
  async function blockedDown() {
    const error = (await outcome(down())).error as (Error & { stdout?: string; stderr?: string }) | undefined; assert(error, "down이 거부되지 않음");
    const output = `${error.stdout}\n${error.stderr}`; assert(output.includes("55000") && output.includes("상품·판매 옵션 대상 행이 남아 있음"), output);
  }
  await blockedDown(); assert.deepEqual(await catalog(), upgraded);
  // 검증 전용 시계 합성: 모든 snapshot의 만료를 지난 시각으로 옮긴다.
  async function age(seconds: number) {
    await db.query("BEGIN; ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await db.query("WITH t AS MATERIALIZED(SELECT clock_timestamp()-$1*interval '1 second' v) UPDATE read_snapshots SET as_of=t.v-interval '900 seconds',expires_at=t.v,forget_at=t.v+interval '86400 seconds',payload_purged_at=CASE WHEN payload_purged_at IS NOT NULL THEN t.v END FROM t", [seconds]);
    await db.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id");
    await db.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard; ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard; COMMIT");
  }
  const clean = async () => { await begin(cleanup, "sellerorder_cleanup"); await cleanup.query("SELECT so_cleanup_read_snapshots(1000)"); await cleanup.query("COMMIT"); };
  const left = async (table: string) => (await db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n as number;
  await clean(); assert.deepEqual(await read(page), first, "만료 전 정리는 지우지 않는다");
  await age(1); await clean();
  assert.equal(await left("read_snapshot_tasks"), 0); assert.equal(await left("read_snapshot_products"), 0); assert(await left("read_snapshots") > 0);
  const residue = (await db.query("SELECT coalesce(string_agg(to_jsonb(r)::text,''),'') text FROM (SELECT to_jsonb(s) FROM read_snapshots s UNION ALL SELECT to_jsonb(t) FROM read_snapshot_tokens t) r")).rows[0].text as string;
  for (const text of [secret, "공급가 옵션", "바뀐 이름"]) assert(!residue.includes(text));
  await age(86401); await clean(); assert.equal(await left("read_snapshots"), 0); assert.equal(await left("read_snapshot_tokens"), 0);
  // 새 종류가 한 가지만 남아도 down을 거부한다. 검사에서 그 종류를 빼면 55000이 나오지 않는다.
  const file = join(through, target), original_sql = await readFile(file, "utf8"), listed = "WHERE target_kind IN ('product','sale_option')) THEN";
  for (const [kind, row, rest] of [["sale_option", missing(), "'product'"], ["product", preparation(), "'sale_option'"]] as const) {
    await begin(); const only = await home(app); await task(app, only, row); await app.query("COMMIT");
    assert.deepEqual((await db.query("SELECT DISTINCT target_kind FROM read_snapshot_tasks")).rows, [{ target_kind: kind }]);
    await blockedDown(); assert.deepEqual(await catalog(), upgraded);
    assert.equal(original_sql.split(listed).length, 2); await writeFile(file, original_sql.replace(listed, `WHERE target_kind IN (${rest})) THEN`));
    const loose = (await outcome(down())).error as (Error & { stdout?: string; stderr?: string }) | undefined; assert(!`${loose?.stdout}${loose?.stderr}`.includes("55000"), `${kind} 검사를 빼도 55000`); await writeFile(file, original_sql);
    await age(86401); await clean(); assert.deepEqual(await catalog(), upgraded);
  }
  await down(); const restored = await catalog();
  for (const key of ["guard", "others", "policies", "acl", "columnAcl", "triggers", "constraints"] as const) assert.deepEqual(restored[key], original[key], key);
  await e.migrate();
  process.stdout.write("통과 HT08 다른 판매자·사용자 0행, 앱 수정 42501, 늦은 추가 거부, 900초·24시간, 만료 뒤 정리에서 새 값 제거, 새 종류가 남으면(둘 다, 상품만, 옵션만) down 55000·정리 뒤 down/up\n");

  // HT06의 발주 준비(DB.md §22.6)
  await db.query("BEGIN"); await templateContext(db, a, "sellerorder_owner");
  // 발주 준비의 SQL은 T277-184의 일정 표를 읽으므로 최신 판에서 돌린다. 기본 fixture의 상품은 공급처와 SKU만 있다. 한 칸씩 채우며 판정을 본다.
  async function check(option = a.option, query = preparationSql) { const row = (await query(db, a.seller, [option], [])).rows[0]; return [row.sku_missing, row.supplier_missing, row.schedule_missing, row.supplier_item_name_missing, row.excluded, row.schedule_counted_elsewhere]; }
  assert.deepEqual(await check(), [false, false, true, false, false, false]);
  const schedule = await insert(db, "product_schedules", { ...s, product_id: a.product, timezone: "Asia/Seoul", enabled: true, revision: 0 });
  await db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [schedule, a.product]); assert.equal((await check())[2], true, "시각 없는 스케줄");
  await insert(db, "schedule_slots", { ...s, schedule_id: schedule, local_time: "10:00", weekdays: 127 }); assert.deepEqual(await check(), [false, false, false, false, false, false]);
  const trial = async (sql: string, values: unknown[]) => { await db.query("SAVEPOINT trial"); await db.query(sql, values); const result = await check(); await db.query("ROLLBACK TO SAVEPOINT trial"); return result; };
  assert.equal((await trial("UPDATE product_schedules SET enabled=false WHERE id=$1", [schedule]))[2], true);
  assert.equal((await trial("DELETE FROM option_components WHERE sale_option_id=$1", [a.option]))[0], true);
  assert.equal((await trial("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [a.product]))[1], true);
  assert.equal((await trial("UPDATE skus SET supplier_id=$1 WHERE id=$2", [a.secondSupplier, a.sku]))[1], false, "SKU끼리 같으면 옵션의 공급처와 달라도 됨");
  await db.query("SAVEPOINT split"); await components(db, a, 2); assert.equal((await check())[1], false);
  assert.equal((await trial("UPDATE skus SET supplier_id=$1 WHERE id=$2", [a.secondSupplier, a.sku]))[1], true, "구성끼리 갈린 세트"); await db.query("ROLLBACK TO SAVEPOINT split");
  assert.equal((await trial("UPDATE skus SET supplier_id=NULL WHERE id=$1", [a.sku]))[1], false);
  await publish(db, a.supplier, undefined, columns().map(c => ({ ...c, required: c.position === 4 }))); assert.equal((await check())[3], false, "필수가 아닌 품목명");
  const version = await publish(db, a.supplier, undefined, columns().map(c => ({ ...c, required: c.required || c.position === 3 }))); assert.equal((await check())[3], true, "필수 품목명");
  await db.query("SAVEPOINT named"); await name(db, a, "공급처 품목"); assert.equal((await check())[3], false); await db.query("ROLLBACK TO SAVEPOINT named");
  assert.equal((await trial("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE id=$1", [a.fulfillment]))[4], true);
  // 주문에 옵션이 아직 없으면 연결 줄의 활성 규칙이 가리키는 옵션을 뺀다.
  await db.query("SAVEPOINT ruled");
  const ruled = await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), listing_id: linked[0], quantity: 1, name_snapshot: "", option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const waiting = await insert(db, "fulfillment_runs", { ...s, order_item_id: ruled, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); assert.equal((await check())[4], false);
  await db.query("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE id=$1", [waiting]); assert.equal((await check())[4], true, "규칙이 가리키는 옵션"); await db.query("ROLLBACK TO SAVEPOINT ruled");
  // 연결을 해제하면 주문에 옛 옵션이 남아도 그 옵션을 빼지 않는다. 판매 줄이 없는 직접 주문은 위의 시험처럼 주문의 옵션을 쓴다.
  await db.query("SAVEPOINT unlinked");
  const formerOption = await option(second, "해제할 옵션"), former = await listing({}, formerOption);
  const rule = (await db.query("SELECT id FROM mapping_rules WHERE listing_id=$1 AND retired_at IS NULL", [former])).rows[0].id;
  const returned = await insert(db, "order_items", { ...s, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), listing_id: former, sale_option_id: formerOption, mapping_rule_id: rule, quantity: 1, name_snapshot: "", option_snapshot: "", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const back = await insert(db, "fulfillment_runs", { ...s, order_item_id: returned, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  await db.query("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE id=$1", [back]); assert.equal((await check(formerOption))[4], true, "활성 규칙이 있음");
  await db.query("UPDATE sales_listings SET mapping_state='재확인필요',version=version+1 WHERE id=$1", [former]); assert.equal((await check(formerOption))[4], true, "재확인할 줄도 활성 규칙이 남음");
  await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [rule]);
  assert.equal((await db.query("SELECT sale_option_id FROM order_items WHERE id=$1", [returned])).rows[0].sale_option_id, formerOption); assert.equal((await check(formerOption))[4], false, "해제한 옛 옵션");
  await db.query("ROLLBACK TO SAVEPOINT unlinked");
  // 옵션이 따로 정한 공급처·스케줄, 끝난 매칭 필요, 다른 공급처의 품목명. 조건을 하나씩 빼면 그 칸의 판정이 뒤집힌다.
  const cell = { supplier: 1, schedule: 2, itemName: 3, excluded: 4 } as const;
  const lacking: [string, () => Promise<unknown>, number, boolean, string, string][] = [
    ["옵션의 공급처", async () => { await db.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [a.product]); await db.query("UPDATE sale_options SET supplier_override_id=$1 WHERE id=$2", [a.supplier, a.option]); }, cell.supplier, false, "coalesce(o.supplier_override_id, p.default_supplier_id)", "p.default_supplier_id"],
    ["옵션의 스케줄", async () => { await db.query("UPDATE products SET default_schedule_id=NULL WHERE id=$1", [a.product]); await db.query("UPDATE sale_options SET schedule_override_id=$1 WHERE id=$2", [schedule, a.option]); }, cell.schedule, false, "coalesce(o.schedule_override_id, p.default_schedule_id)", "p.default_schedule_id"],
    ["끝난 매칭 필요", () => db.query("UPDATE fulfillment_runs SET state='매칭필요',ended_at=clock_timestamp(),version=version+1 WHERE id=$1", [a.fulfillment]), cell.excluded, false, " AND f.ended_at IS NULL", ""],
    ["다른 공급처의 품목명", () => insert(db, "sale_option_supplier_items", { ...s, sale_option_id: a.option, supplier_id: a.secondSupplier, item_name: "다른 공급처 품목", confirmed_by_user_id: a.user }), cell.itemName, true, "\n                           AND n.supplier_id = t.supplier_id", ""],
  ];
  for (const [label, arrange, at, wanted, from, to] of lacking) {
    await db.query("SAVEPOINT lacking"); await arrange(); const kept = await check(); assert.equal(kept[at], wanted, label);
    const broken = await check(a.option, documented("preparation", ["seller", "on_sale_options", "waiting_items"], [from, to])); assert.equal(broken[at], !wanted, `${label} 조건을 뺀 판정`);
    await db.query("ROLLBACK TO SAVEPOINT lacking");
  }
  const resolve = (key: string) => db.query("UPDATE exceptions SET state='자동해소됨',version=version+1,resolved_at=clock_timestamp() WHERE id=$1", [key]);
  await resolve(cause); // 같은 주문의 열린 원인은 하나뿐이다. 이 transaction은 되돌린다.
  await db.query("SAVEPOINT units"); await requiredExclusion(db, a, version, 3); assert.equal((await check())[4], false, "품목명이 아닌 필수 칸"); await db.query("ROLLBACK TO SAVEPOINT units");
  await db.query("SAVEPOINT item"); const excluded = await requiredExclusion(db, a, version, 1); assert.equal((await check())[4], true, "품목명 필수 칸");
  await resolve(excluded.exception); assert.equal((await check())[4], false, "풀린 품목명 건"); await db.query("ROLLBACK TO SAVEPOINT item");
  // §22.6의 발주 시각 칸은 §27.3의 식과 같다. 한쪽만 고치면 여기서 멈춘다.
  const words = (label: string) => contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`)[1]!.split("\n```")[0]!.replace(/\s+/g, " ").match(/NOT EXISTS \(SELECT 1 FROM product_schedules.*? AS schedule_missing/)?.[0];
  assert(words("schedule-missing")); assert.equal(words("preparation"), words("schedule-missing"));
  // 공급처의 일정: 상품이 같게면 공급처를 따르고, 공급처가 모두 끄면 따로 정한 상품도 준비되지 않는다.
  await db.query("SAVEPOINT supplier"); const own = await insert(db, "product_schedules", { ...s, supplier_id: a.supplier, timezone: "Asia/Seoul", enabled: true, revision: 0 }), line = await insert(db, "schedule_slots", { ...s, schedule_id: own, local_time: "16:00", weekdays: 31 });
  await db.query("UPDATE products SET default_schedule_id=NULL WHERE id=$1", [a.product]); assert.equal((await check())[2], false, "공급처와 같게"); await db.query("UPDATE products SET default_schedule_id=$1 WHERE id=$2", [schedule, a.product]);
  await db.query("UPDATE schedule_slots SET enabled=false WHERE id=$1", [line]); assert.equal((await check())[2], true, "공급처의 시각을 모두 끔");
  // R315: 그 공급처에 열린 "발주 시각이 없어 기다리는 주문"이 있으면 발주 시각 칸은 거기서 센다. 다른 칸은 그대로 센다.
  const counted = (row: Row) => row.excluded === false && Boolean(row.sku_missing || row.supplier_missing || row.supplier_item_name_missing || row.schedule_missing && !row.schedule_counted_elsewhere);
  const count = async (query = preparationSql) => counted((await query(db, a.seller, [a.option], [])).rows[0]), wait = (supplier: string) => insert(db, "exceptions", { ...s, kind: "dispatch_time_missing", cause_domain: "supplier", cause_id: supplier, category: "발주", immediate_action: false, state: "열림" });
  await name(db, a, "공급처 품목"); assert.deepEqual([await count(), (await check())[5]], [true, false], "기다리는 주문이 없음");
  await wait(a.secondSupplier!); assert.deepEqual([await count(), (await check())[5]], [true, false], "다른 공급처의 할 일");
  const elsewhereCounted: [string, string, string][] = [["공급처", "\n                 AND w.cause_id = t.supplier_id", ""], ["할 일의 종류", "w.kind = 'dispatch_time_missing' AND ", ""], ["끝난 할 일", " AND w.state NOT IN ('해결됨', '자동해소됨')", ""]];
  const looser = (at: number) => documented("preparation", ["seller", "on_sale_options", "waiting_items"], [elsewhereCounted[at]![1], elsewhereCounted[at]![2]]);
  assert.equal(await count(looser(0)), false, "공급처 조건을 뺀 판정");
  const waitingTask = await wait(a.supplier!); assert.deepEqual([(await check())[2], await count()], [true, false], "같은 까닭은 한 번만 센다. 칸은 빠진 채다");
  await db.query("SAVEPOINT more"); await db.query("DELETE FROM option_components WHERE sale_option_id=$1", [a.option]); assert.equal(await count(), true, "SKU도 빠짐"); await db.query("ROLLBACK TO SAVEPOINT more");
  await resolve(waitingTask); assert.equal(await count(), true, "할 일이 닫혔는데 시각이 여전히 없음"); assert.equal(await count(looser(2)), false, "끝난 할 일 조건을 뺀 판정");
  await insert(db, "exceptions", { ...s, kind: "다른 할 일", cause_domain: "supplier", cause_id: a.supplier, category: "발주", immediate_action: false, state: "열림" }); assert.equal(await count(), true, "그 공급처의 다른 할 일"); assert.equal(await count(looser(1)), false, "종류 조건을 뺀 판정");
  await db.query("ROLLBACK TO SAVEPOINT supplier");
  await db.query("ROLLBACK");
  process.stdout.write(`통과 HT06 DB.md의 발주 준비 네 칸과 뺄 옵션(해제한 주문의 옛 옵션은 빼지 않음), 공급처의 일정, 기다리는 주문과 한 번만 셈(R315)·조건을 뺀 변이 ${lacking.length + elsewhereCounted.length}종은 해당 사례만 바뀜\n`);
} finally { await e.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
