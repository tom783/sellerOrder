import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { flush } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { ground } from "./supplier-switch-fixture.ts";
import { preflight } from "./supplier-switch-preflight.ts";

// T277-206 직전 판에서 어긋난 자료가 있는 upgrade, 되돌리기와 다시 올리기, 옮긴 기록의 파기(DB.md §27.6.1). 뒤에 더해질 migration과 상관없이 이 판까지만 본다. 격리 PG17 전용.
const first = "20261225020000_supplier_switch.sql", last = "20261225020100_supplier_switch_validate.sql", source = new URL("../migrations/", import.meta.url), execute = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "sellerorder-switch-")), upto = async (keep: (f: string) => boolean) => { const dir = await mkdtemp(join(work, "m-")); for (const f of (await readdir(source)).filter(f => f.endsWith(".sql") && keep(f))) await copyFile(new URL(f, source), join(dir, f)); return dir; };
const before = await upto(f => f < first), after = await upto(f => f <= last), t = await ground("switchupgrade", before), { e, db, app, a, same, ok, begin } = t;
const dump = async () => (await execute("pg_dump", ["--schema-only", "-d", e.target.toString()], { maxBuffer: 64e6 })).stdout.replace(/^\\(un)?restrict .*$/gm, "");
const rollback = () => execute("dbmate", ["--migrations-dir", after, "--no-dump-schema", "rollback"], { env: e.env });
const setup = async <T>(run: () => Promise<T>) => { await begin(app); const v = await run(); await app.query("COMMIT"); return v; };
const tables = ["order_items", "po_assignments", "po_lines", "purchase_orders", "fulfillment_runs", "state_events"], facts = async () => { const all: Record<string, unknown[]> = {}; for (const n of tables) all[n] = (await db.query(`SELECT to_jsonb(t)-'switch_snapshot' r FROM ${n} t ORDER BY 1::text`)).rows; return all; };
const files = async () => (await db.query("SELECT relname,relfilenode FROM pg_class WHERE relname=ANY($1) ORDER BY 1", [tables])).rows, wrong = async () => (await db.query(preflight)).rows.map(r => r.order_item_id as string).sort();
/** 파일의 본문을 한 transaction에서 돌려 보고 표에 잡은 가장 센 잠금을 읽은 뒤 되돌린다. */
const locks = async (name: string, down = false) => { const body = (await readFile(new URL(name, source), "utf8")).split("-- migrate:down")[down ? 1 : 0]!; await db.query("BEGIN"); try { await db.query(body); return Object.fromEntries((await db.query("SELECT c.relname rel,array_agg(DISTINCT l.mode ORDER BY l.mode) m FROM pg_locks l JOIN pg_class c ON c.oid=l.relation WHERE l.pid=pg_backend_pid() AND l.locktype='relation' AND c.relnamespace='public'::regnamespace AND c.relkind='r' AND l.mode NOT IN ('AccessShareLock','RowShareLock') GROUP BY 1 ORDER BY 1")).rows.map(r => [r.rel, r.m])); } finally { await db.query("ROLLBACK"); } };
const functions = async () => (await db.query("SELECT oid::int,proname name,md5(prosrc) body,proacl::text acl,proowner::int owner,proconfig::text config,prosecdef secure FROM pg_proc WHERE pronamespace='public'::regnamespace ORDER BY proname,oid")).rows as Record<string, unknown>[];
/** 이 판이 본문을 바꾼 기존 함수와 새로 더한 함수. migration을 고치면 여기도 함께 고친다. */
const CHANGED = ["so_dispatch_slot_guard", "so_handoff_event_guard", "so_handoff_item_removed", "so_line_end_time", "so_self_assignment_guard", "so_self_dispatch_guard", "so_self_list_guard", "so_slot_release_guard", "so_transition_rules"], ADDED = ["so_batch_maybe_sent", "so_line_left_out", "so_line_supplier_guard", "so_order_left_sent", "so_run_left_sent", "so_run_supplier_guard", "so_switch_leave_guard", "so_switch_lines_stray", "so_switch_snapshot_valid"];
try {
  // 직전 판의 자료: 상태마다 차수, 공급처만 바뀌고 옛 차수에 남은 주문(기다리는 것과 보내는 중), 사건 없이 제대로 옮긴 주문, 배정이 남은 채 닫힌 차수
  const g = await setup(() => t.shop(app)), twist = (i: Placed) => setup(() => app.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, g.to]));
  const make = (upto: Parameters<typeof t.past>[4]) => setup(() => t.past(app, g.s, g.option, 1, upto)), plain = await make("차수열림"), left = await make("차수열림"), sending = await make("전송중"), sent = await make("전달됨"), closed = await make("전달실패");
  await twist(left.items[0]!); await twist(sending.items[0]!);
  const quiet = await setup(async () => { const x = await t.open(app, g.s, t.kst(5, "16:00")), i = await t.order(app, g.s, x, g.option); await t.release(app, x, i.item); await app.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, g.to]); await t.place(app, g.to, t.NEXT, i); return i; });
  await setup(async () => { await app.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1", [closed.x]); await t.move(app, closed.x, "PO-36"); });
  const bad = [left.items[0]!.item, sending.items[0]!.item].sort(); same("적용 전 조회가 문서와 같음", preflight, /<!-- sql:supplier-switch-preflight -->\n```sql\n([\s\S]*?)```/.exec(await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"))?.[1]); same("적용 전 조회가 어긋난 둘을 찾음", bad, await wrong());
  const schema = await dump(), data = await facts(), disk = await files(), old = await functions();
  // 잠그는 표
  const heavy = await locks(first); process.stdout.write(`잠금 올리기 ${JSON.stringify(heavy)}\n`); assert.equal(await dump(), schema);
  await e.migrate(after); const upgraded = await dump(); assert.notEqual(upgraded, schema); assert.deepEqual(await facts(), data, "자료가 그대로"); assert.deepEqual(await files(), disk, "표를 다시 쓰지 않음"); same("옮긴 기록은 모두 비어 있음", 0, await one(db, "SELECT count(*)::int FROM state_events WHERE switch_snapshot IS NOT NULL")); same("어긋난 자료도 그대로 남음", bad, await wrong());
  { const now = await functions(), bare = (f: Record<string, unknown>) => ({ ...f, body: "" }), kept = now.filter(f => old.some(o => o.oid === f.oid)); same("바뀐 기존 함수", CHANGED, kept.filter(f => old.find(o => o.oid === f.oid)!.body !== f.body).map(f => f.name)); same("기존 함수의 권한과 설정은 그대로", old.map(bare), kept.map(bare)); same("새 함수", ADDED, now.filter(f => !old.some(o => o.oid === f.oid)).map(f => f.name)); }
  same("확인을 마친 CHECK", [true, true], (await db.query("SELECT convalidated v FROM pg_constraint WHERE conname LIKE 'state_events_switch_%' ORDER BY conname")).rows.map(r => r.v)); const light = await locks(last); same("CHECK 확인은 읽기와 쓰기를 막지 않음", { state_events: ["ShareUpdateExclusiveLock"] }, light);
  ok("SU01 어긋난 옛 자료가 있어도 올라가고 자료와 파일이 그대로");
  // 새 자료가 없으면 되돌려지고 다시 올라간다
  process.stdout.write(`잠금 되돌리기 ${JSON.stringify(await locks(first, true))}\n`); await rollback(); await rollback(); assert.equal(await dump(), schema, "되돌린 구조와 함수 본문이 직전 판과 다름"); same("so_line_end_time의 본문도 직전 판과 같음", old, await functions()); assert.deepEqual(await facts(), data); await e.migrate(after); assert.equal(await dump(), upgraded, "다시 올린 구조가 다름"); assert.deepEqual(await facts(), data); assert.deepEqual(await files(), disk); ok("SU02 되돌리면 직전 판과 글자까지 같고 다시 올리면 처음 올린 것과 같음");
  // 어긋난 옛 자료가 그 뒤에 어떻게 되는가
  await setup(() => app.query("UPDATE order_items SET quantity=quantity+1 WHERE id=$1", [left.items[0]!.item])); await setup(() => t.move(app, sending.x, "PO-07", "", { reason_code: "manual_handoff" })); ok("SU03 어긋난 주문도 수량과 차수의 상태는 저장됨");
  const stuck = await outcome(setup(() => app.query("INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT so_seller_id(),$1,$2,$3,'합성','합성','[]',1,$4", [plain.x, quiet.run, quiet.item, g.s]))); await app.query("ROLLBACK"); h.rejected(stuck.error, "옛 공급처의 줄을 새로 넣음", { by: "so_line_supplier_guard" });
  await setup(async () => { await app.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, g.to]); });
  const third = await setup(() => t.partner(app)), r = await setup(() => t.change(app, t.supplierPlan(g, third, g.to)));
  for (const i of [left.items[0]!, sending.items[0]!, quiet]) same("어긋난 주문과 사건 없이 옮긴 주문도 새 공급처 하나로", [["TRN-ORD-46"], third], [(await t.events(i.run)).slice(-1).map(x => `TRN-${x}`), await t.supplierOf(i)]); same("어긋난 자료가 사라짐", [], await wrong()); assert(r.moved >= 3); ok("SU04 어긋난 옛 자료는 공급처를 바꾸는 저장 한 번으로 바로잡힘");
  // 새 자료가 있으면 되돌리지 않는다
  const now = await dump(), rows = await facts(); await rollback(); const no = await outcome(rollback()); assert.match(String((no.error as unknown as { stderr?: string })?.stderr ?? no.error), /되돌릴 수 없는 자료: TRN-ORD-46/); await e.migrate(after); assert.equal(await dump(), now); assert.deepEqual(await facts(), rows); ok("SU05 옮긴 기록이 있으면 되돌리기를 55000으로 거부하고 아무것도 바꾸지 않음");
  // 파기: 옮긴 기록은 주문의 기록과 함께 지워지고, 다른 주문의 기록은 남는다
  { const i = left.items[0]!, kept = () => one(db, "SELECT count(*)::int FROM state_events WHERE switch_snapshot IS NOT NULL AND fulfillment_id<>$1", [i.run]), others = await kept(); same("파기 전", 1, await one(db, "SELECT count(*)::int FROM state_events WHERE switch_snapshot IS NOT NULL AND fulfillment_id=$1", [i.run]));
    await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("UPDATE order_items SET retention_base_at=now()-interval '6 years',record_purge_due_at=so_retention_five_years(now()-interval '6 years'),retention_basis='[]' WHERE id=$1", [i.item]); await db.query("COMMIT");
    await db.query("BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query("SELECT set_config('app.seller_id',$1,true)", [a.seller]); assert(await one(db, "SELECT so_purge_record_primitive('order_item',$1)::int", [i.item]) as number > 0); await flush(db); await db.query("COMMIT");
    same("주문 기록과 함께 옮긴 기록이 지워짐", [0, 0, others], [await one(db, "SELECT count(*)::int FROM state_events WHERE fulfillment_id=$1", [i.run]), await one(db, "SELECT count(*)::int FROM order_items WHERE id=$1", [i.item]), await kept()]);
    // 공급처와 상품은 옮긴 기록이 가리키지 않으므로(FK 없음) 지우는 순서를 바꾸지 않는다
    same("옮긴 기록에서 나가는 FK 없음", 0, await one(db, "SELECT count(*)::int FROM pg_constraint c JOIN pg_attribute x ON x.attrelid=c.conrelid AND x.attnum=ANY(c.conkey) WHERE c.contype='f' AND c.conrelid='state_events'::regclass AND x.attname='switch_snapshot'"));
    const account = await outcome(db.query("SELECT so_purge_account()")); assert.equal(account.error?.code, "55000"); ok("SU06 옮긴 기록은 주문 기록의 파기와 함께 지워지고 계정 파기는 아직 막혀 있음(GAP-11)"); }
  void sent; process.stdout.write(`T277-206 upgrade ${t.total()}건 통과\n`);
} finally { await e.close(); await rm(work, { recursive: true }); }
