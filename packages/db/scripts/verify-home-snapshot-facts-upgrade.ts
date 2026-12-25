import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type pg from "pg";
import { attempt, begin, claimTask, excluded, files, home, looseTask, orderTask, shop, type Row, type Shop } from "./home-snapshot-facts-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment, guard, outcome } from "./g11-test-env.ts";

// T277-259 새 홈 조회 값(DB.md §30)의 upgrade, 되돌리기, 클레임 처리 기한과 처음 저장한 시각. 격리 PG17 전용.
const e = await environment("homefactsup"), empty = await environment("homefactsempty"), broken = await environment("homefactsbroken");
const before = await mkdtemp(join(tmpdir(), "sellerorder-facts-before-")), through = await mkdtemp(join(tmpdir(), "sellerorder-facts-through-"));
const ok = (label: string) => process.stdout.write(`통과 ${label}\n`);
const down = () => promisify(execFile)("dbmate", ["--migrations-dir", through, "--no-dump-schema", "--migration-lock", "rollback", "--strict"], { env: e.env });
try {
  for (const file of (await readdir("migrations")).filter(x => x.endsWith(".sql") && x <= files.at(-1)!)) { await copyFile(`migrations/${file}`, join(through, file)); if (file < files[0]!) await copyFile(`migrations/${file}`, join(before, file)); }
  await Promise.all([e.migrate(before), empty.migrate(through), broken.migrate(before)]);
  const db = await e.client(), app = await e.client("sellerorder_app"), blank = await empty.client();
  const a = await shop(db), b = await shop(db);
  const structure = async (client: pg.Client) => {
    const found: Record<string, Row[]> = {};
    for (const [key, sql] of Object.entries({
      columns: "SELECT c.relname,a.attnum-(SELECT count(*) FROM pg_attribute d WHERE d.attrelid=c.oid AND d.attnum>0 AND d.attnum<a.attnum AND d.attisdropped) n,a.attname,format_type(a.atttypid,a.atttypmod) type,a.attnotnull,pg_get_expr(d.adbin,d.adrelid) def,a.attacl::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY 1,2",
      constraints: "SELECT conrelid::regclass::text t,conname,pg_get_constraintdef(oid) def,convalidated FROM pg_constraint WHERE connamespace='public'::regnamespace AND contype<>'n' ORDER BY 1,2",
      indexes: "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1",
      functions: "SELECT p.oid::regprocedure::text f,pg_get_functiondef(p.oid) def,pg_get_userbyid(proowner) owner,proacl::text FROM pg_proc p WHERE pronamespace='public'::regnamespace ORDER BY 1",
      triggers: "SELECT tgrelid::regclass::text t,tgname,pg_get_triggerdef(oid) def,tgenabled FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1,2",
      policies: "SELECT * FROM pg_policies WHERE schemaname='public' ORDER BY tablename,policyname",
      tables: "SELECT relname,pg_get_userbyid(relowner) owner,relacl::text,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','v') ORDER BY 1",
    })) { found[key] = (await client.query(sql)).rows; assert(found[key].length > 0, key); }
    return found;
  };
  type Structure = Awaited<ReturnType<typeof structure>>;
  const only = (from: Structure, other: Structure, key: string) => { const has = new Set(other[key]!.map(x => JSON.stringify(x))); return from[key]!.filter(x => !has.has(JSON.stringify(x))); };
  const names = (from: Structure, other: Structure, key: string, ...fields: string[]) => only(from, other, key).map(x => fields.map(f => x[f]).join("."));

  // FU01 앞 판의 자료를 둔 채 올린다. 옛 서버의 할 일과 기한이 있는 클레임은 다시 쓰지 않는다.
  const plain = async (who: Shop) => { await begin(app, who); const made = await home(app, who, {}, [who.product]); const row = { ...who.s, snapshot_id: made.root, category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: [who.product], exception_ids: [who.cause], action_key: "template_input", target_kind: "order_item", target_id: who.linked }; await insert(app, "read_snapshot_tasks", row); await app.query("COMMIT"); return made.root; };
  const past = await plain(a);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE claims SET deadline_at='2026-12-15T14:00:00.123456+09:00',created_at='2026-12-01T00:00:00Z' WHERE id=$1", [a.cancel]); await db.query("COMMIT");
  const added = ["deadline_date_only", "excluded_order_count", "facts_version", "badge_kind", "deadline_kind", "due_date_only", "missing_fields", "ordered_at", "claim_type", "claim_state", "claim_shipped", "supplier_answer_state", "supplier_answer_result", "supplier_answered_at", "detail_supplier_id", "waiting_order_count", "earliest_shipping_due_at", "last_collected_at", "claim_task", "claim_id", "marketplace_dispatched", "replacement_state", "connection_check_reason", "shipment_id", "order_revision", "stock_causes"];
  async function rows() { const found: Record<string, { r: Row; xmin: string }[]> = {}; for (const name of ["claims", "read_snapshot_tasks", "read_snapshots", "order_items", "shipments"]) found[name] = (await db.query(`SELECT to_jsonb(x)-$1::text[] r,xmin::text FROM ${name} x ORDER BY id`, [added])).rows; return found; }
  const original = await structure(db), kept = await rows();
  await e.migrate(through); await e.migrate(through); const upgraded = await structure(db); assert.deepEqual(await rows(), kept, "기존 행은 다시 쓰지 않음"); assert.deepEqual(await structure(blank), upgraded, "빈 DB와 직전 판 upgrade의 구조");
  assert.equal((await db.query("SELECT num_nonnulls(facts_version,badge_kind,ordered_at,shipment_id) n FROM read_snapshot_tasks WHERE snapshot_id=$1", [past])).rows[0].n, 0); assert.equal((await db.query("SELECT count(*)::int n FROM claims WHERE deadline_date_only IS NOT NULL")).rows[0].n, 0);
  // 바뀐 것이 적어 둔 것뿐인지
  assert.deepEqual(names(upgraded, original, "tables", "relname"), ["read_snapshot_excluded_orders"]);
  assert.deepEqual([...new Set(names(upgraded, original, "columns", "relname"))], ["claims", "read_snapshot_excluded_orders", "read_snapshot_tasks", "read_snapshots"]);
  assert.deepEqual(names(upgraded, original, "functions", "f"), ["so_claim_created_at_guard()", "so_cleanup_read_snapshots(integer)", "so_read_order_listing(uuid,uuid)", "so_read_snapshot_excluded_guard()", "so_read_snapshot_excluded_limit()", "so_read_snapshot_excluded_total()", "so_read_snapshot_task_facts()"]);
  assert.deepEqual(names(upgraded, original, "triggers", "t", "tgname"), ["claims.claim_created_at_insert", "claims.claim_created_at_update", "claims.z_mutation_propagate", "read_snapshot_excluded_orders.read_snapshot_excluded_limit", "read_snapshot_excluded_orders.read_snapshot_guard", "read_snapshot_tasks.read_snapshot_task_facts", "read_snapshots.read_snapshot_excluded_total"]);
  assert.deepEqual([names(original, upgraded, "columns", "relname", "attname"), names(original, upgraded, "tables", "relname"), names(original, upgraded, "indexes", "indexname"), names(original, upgraded, "policies", "tablename", "policyname")], [[], [], [], []]);
  assert.deepEqual(names(original, upgraded, "constraints", "t", "conname"), ["read_snapshot_tasks.read_snapshot_tasks_frozen_names", "read_snapshot_tasks.read_snapshot_tasks_relation_check"]);
  assert.deepEqual(names(upgraded, original, "indexes", "indexname").filter(x => !x.startsWith("read_snapshot_excluded")), ["read_snapshot_products_zz_fk", "read_snapshot_tasks_zz_fk"]);
  // 통계가 없는 표에서 FK 검사와 같은 조회가 FK의 세 열을 모두 쓰는 색인을 고른다. 이 두 표에 색인을 더해 순서가 바뀌면 여기서 드러난다(DB.md §30.9).
  for (const [table, key] of [["tasks", "id"], ["products", "product_id"]]) { const plan = (await blank.query(`EXPLAIN (GENERIC_PLAN) SELECT 1 FROM ONLY read_snapshot_${table} x WHERE seller_id OPERATOR(pg_catalog.=) $1::uuid AND snapshot_id OPERATOR(pg_catalog.=) $2::uuid AND ${key} OPERATOR(pg_catalog.=) $3::uuid FOR KEY SHARE OF x`)).rows.map(x => x["QUERY PLAN"]).join("\n"); assert(plan.includes(`read_snapshot_${table}_zz_fk`) && !plan.includes("Filter:"), plan); }
  assert.equal(upgraded.constraints!.filter(x => !x.convalidated).length, 0); await plain(a);
  ok("FU01 앞 판의 할 일과 클레임은 그대로이고 새 값은 NULL, 빈 DB와 upgrade의 구조 같음, 바뀐 함수와 trigger와 제약은 적어 둔 것뿐, 옛 서버의 INSERT도 저장됨");

  // FU02 클레임의 처리 기한: 두 값은 함께 쓴다
  const due = "2026-12-15T14:00:00+09:00", day = "2026-12-15T23:59:59.999+09:00", form = "claim_deadline_precision", T = "claims";
  const put = (client: pg.Client, at: string | null, only: boolean | null) => insert(client, T, { ...a.s, order_item_id: a.linked, sales_source_id: a.toss, external_claim_key: id(), origin: "channel", kind: "return", external_status_raw: "합성", observed_at: new Date(), return_state: "접수감지", deadline_at: at, deadline_date_only: only });
  const set = async (at: string | null, only: boolean | null) => { const r = await app.query("UPDATE claims SET deadline_at=$2,deadline_date_only=$3 WHERE id=$1", [a.exchange, at, only]); assert.equal(r.rowCount, 1); };
  const good: [string | null, boolean | null][] = [[null, null], [due, null], [day, null], [due, false], [day, true]], bad: [string | null, boolean | null][] = [[null, true], [null, false], [due, true], [day, false], ["2026-12-15T14:00:00.5+09:00", false], ["2026-12-15T23:59:59.998+09:00", true], ["2026-12-15T23:59:59.999Z", true], ["infinity", true], ["infinity", false], ["-infinity", true], ["-infinity", false]];
  for (const zone of ["UTC", "Asia/Seoul"]) {
    await begin(app, a); await app.query("SELECT set_config('TimeZone',$1,true)", [zone]);
    for (const [at, only] of good) for (const run of [() => put(app, at, only), () => set(at, only)]) assert.equal(await attempt(app, run), undefined, `${zone} ${at} ${only}`);
    for (const [at, only] of bad) for (const run of [() => put(app, at, only), () => set(at, only)]) { const x = await attempt(app, run); assert.deepEqual([x?.code, x?.constraint, x?.table], ["23514", form, T], `${zone} ${at} ${only}`); }
    await app.query("ROLLBACK");
  }
  // 한쪽만 고치면: 종류가 달라지는 것은 거부되고, 같은 종류로 옮기면 저장된다.
  await begin(app, a); await set(due, false); const change = (sql: string) => attempt(app, () => app.query(`UPDATE claims SET ${sql} WHERE id='${a.exchange}'`));
  assert.deepEqual([(await change(`deadline_at='${day}'`))?.constraint, (await change("deadline_at=NULL"))?.constraint, (await change("deadline_date_only=true"))?.constraint, await change("deadline_at=deadline_at+interval '1 day'"), await change("deadline_date_only=NULL")], [form, form, form, undefined, undefined]); await app.query("ROLLBACK");
  // 날짜만인지가 정해지면 주문의 판이 오른다.
  const revision = async () => Number((await app.query("SELECT mutation_revision r FROM order_items WHERE id=$1", [a.linked])).rows[0].r);
  await begin(app, a); await set(due, null); const was = await revision(); await set(due, false); assert(await revision() > was, "판이 오르지 않음"); const again = await revision(); await set(due, false); assert.equal(await revision(), again, "같은 값이면 판이 그대로"); await app.query("ROLLBACK");
  ok(`FU02 클레임 기한 저장 ${good.length}종, 거부 ${bad.length}종이 INSERT와 UPDATE, 두 시간대에서 같음. 기한만 다른 종류로 바꾸면 거부, 날짜만인지가 정해지면 주문의 판이 오름`);

  // FU03 클레임을 처음 저장한 시각은 앱이 정하거나 바꾸지 못한다.
  await begin(app, a); const forged = await insert(app, T, { ...a.s, order_item_id: a.linked, sales_source_id: a.toss, external_claim_key: id(), origin: "channel", kind: "return", external_status_raw: "합성", observed_at: new Date(), return_state: "접수감지", created_at: "2020-01-01T00:00:00Z" });
  assert.equal((await app.query("SELECT created_at BETWEEN transaction_timestamp() AND clock_timestamp() n FROM claims WHERE id=$1", [forged])).rows[0].n, true);
  guard(await attempt(app, () => app.query("UPDATE claims SET created_at=created_at-interval '1 day' WHERE id=$1", [forged])), "23514", "so_claim_created_at_guard", "처음 저장한 시각 변경 금지"); assert.equal(await attempt(app, () => app.query("UPDATE claims SET created_at=created_at,external_status_raw='다시 읽음' WHERE id=$1", [forged])), undefined); await app.query("ROLLBACK");
  await begin(db, a, "sellerorder_owner"); guard(await attempt(db, () => db.query("UPDATE claims SET created_at=now() WHERE id=$1", [a.cancel])), "23514", "so_claim_created_at_guard", "처음 저장한 시각 변경 금지"); await db.query("ROLLBACK");
  ok("FU03 앱이 넣은 처음 저장한 시각은 지금으로 덮이고, 앱도 소유자도 고치지 못함");

  // FU04 어긋난 옛 값이 있어도 올라간다(새 열이 NULL이므로). 새 열을 채울 때 막힌다.
  const old = await broken.client(), c = await shop(old); await old.query("BEGIN; SET LOCAL session_replication_role=replica"); await old.query("UPDATE claims SET deadline_at='infinity'"); await old.query("COMMIT"); await broken.migrate(through); assert.deepEqual(await structure(old), upgraded);
  await begin(old, c, "sellerorder_owner"); assert.equal((await attempt(old, () => old.query("UPDATE claims SET deadline_date_only=false WHERE id=$1", [c.cancel])))?.constraint, form); await old.query("ROLLBACK");
  ok("FU04 초 아래가 있거나 무한대인 옛 처리 기한이 있어도 올라가고, 날짜만인지를 채울 때 거부");

  // FU05 새 값, 연결되지 않은 클레임, 빠진 주문이 있는 DB에서 되돌린다.
  await begin(app, a); const plainHome = await home(app, a, { excluded_order_count: 1 }, [a.product]), rowTask = await orderTask(app, a, plainHome.root, { badge_kind: "missing_sku", claim_type: "cancel", claim_id: a.cancel }); await claimTask(app, a, plainHome.root); await excluded(app, a, plainHome.root, { task_state: "available", task_id: rowTask }); await app.query("COMMIT");
  await begin(app, a); const looseHome = await home(app, a, { excluded_order_count: 1 }, [a.product]); await looseTask(app, a, looseHome.root); await excluded(app, a, looseHome.root); await app.query("COMMIT");
  await begin(app, b); const theirs = await home(app, b, { excluded_order_count: 0 }, [b.product]); await orderTask(app, b, theirs.root, { waiting_order_count: 3 }); await app.query("COMMIT");
  const roots = async () => (await db.query("SELECT id FROM read_snapshots WHERE kind='home' ORDER BY id")).rows.map(x => x.id as string), was5 = await roots(), survivors = (await rows()).read_snapshot_tasks!.filter(x => x.r.snapshot_id !== looseHome.root);
  const only3 = async () => { await down(); await down(); await down(); }; await only3(); assert.deepEqual(await structure(db), original, "되돌린 구조");
  assert.deepEqual(await roots(), was5.filter(x => x !== looseHome.root), "연결되지 않은 클레임이 든 홈만 지움"); assert.deepEqual((await rows()).read_snapshot_tasks, survivors, "나머지 할 일은 그대로");
  assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tokens WHERE snapshot_id=$1", [looseHome.root])).rows[0].n, 0); await plain(b);
  await e.migrate(through); assert.deepEqual(await structure(db), upgraded, "다시 올린 구조"); assert.deepEqual((await db.query("SELECT facts_version,badge_kind FROM read_snapshot_tasks WHERE id=$1", [rowTask])).rows, [{ facts_version: null, badge_kind: null }]);
  assert.deepEqual((await db.query("SELECT excluded_order_count n FROM read_snapshots WHERE id=$1", [plainHome.root])).rows, [{ n: null }], "되돌린 뒤 다시 올리면 모름"); await begin(app, a); assert.equal(await attempt(app, () => home(app, a, { excluded_order_count: 0 })), undefined); await app.query("ROLLBACK");
  ok("FU05 새 값이 있는 DB에서 되돌리면 구조가 직전 판과 같고, 연결되지 않은 클레임이 든 홈만 지워짐. 다시 올리면 새 값은 모름");

  // FU06 두 세션: 홈을 저장하는 중에(할 일을 넣기 전) 되돌리고 다시 올려도 둘 다 끝난다. 이관이 표를 다른 순서로 잡으면 40P01이다.
  const during = async (label: string, move: () => Promise<unknown>) => {
    await begin(app, a); const made = await home(app, a, {}, [a.product]), moving = outcome(move());
    const waiting = async () => Number((await blank.query("SELECT count(*) n FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=$1 AND NOT l.granted", [here])).rows[0].n) > 0;
    for (let n = 0; !await waiting(); n++) { assert(n < 200, `${label}: 이관이 기다리지 않음`); await new Promise(next => setTimeout(next, 20)); }
    const saved = await outcome((async () => { await insert(app, "read_snapshot_tasks", { ...a.s, snapshot_id: made.root, category: "발주·상품", relation: "product", urgent: false, position: 1, product_ids: [a.product], exception_ids: [a.cause], action_key: "template_input", target_kind: "order_item", target_id: a.linked }); await app.query("COMMIT"); })());
    if (saved.error) await app.query("ROLLBACK"); const moved = await moving; assert.deepEqual([saved.error?.message, moved.error?.message], [undefined, undefined], label);
    assert.equal((await db.query("SELECT count(*)::int n FROM read_snapshot_tasks WHERE snapshot_id=$1", [made.root])).rows[0].n, 1, label);
  };
  const here = (await db.query("SELECT current_database() d")).rows[0].d as string;
  await begin(app, a); const swept = await home(app, a, {}, [a.product]); await looseTask(app, a, swept.root); await app.query("COMMIT");
  await during("되돌리기", down); assert(!(await roots()).includes(swept.root)); await during("다시 올리기", () => e.migrate(through)); assert.deepEqual(await structure(db), upgraded);
  ok("FU06 홈을 저장하는 중에 되돌리고 올려도 교착하지 않고 둘 다 끝남");
} finally { await e.close(); await empty.close(); await broken.close(); await rm(before, { recursive: true }); await rm(through, { recursive: true }); }
