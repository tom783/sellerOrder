import assert from "node:assert/strict";
import { loadavg } from "node:os";
import pg from "pg";
import { one } from "./dispatch-calendar-fixture.ts";
import { flush } from "./g11-fixture.ts";
import { finished, install, spread } from "./state-event-fixture.ts";
import { ground } from "./supplier-switch-fixture.ts";

// 상품 하나의 공급처를 바꿔 옮기는 저장의 시간(DB.md §27.11, T277-206). 표마다 한 문장으로 옮기는 대역을 쓴다. db:verify에 넣지 않는다. 격리 PG17 전용.
//   node scripts/measure-supplier-switch.ts [주문 수=300,1500,5000] [재는 횟수=5] [함수별=1500] [방법=지금,끔,전] [같은 판매자의 옛 사건=0]
// 자료를 한 번 만들고, 잴 때마다 그 DB의 새 사본에서 저장 하나만 돌린다. 방법: 지금 · 끔(이번에 더한 검사 넷의 trigger를 뗀 것. 나머지는 원래 들던 시간) · 전(so_state_event_required를 색인을 타지 못하던 T277-245 앞의 본문으로 되돌린 것)
//   옛 사건은 끝난 다른 주문의 것이고 옮기는 주문과 같은 이행 domain에 몰린다(state-event-fixture.ts). 전은 1,500건부터 문장 한도를 넘으므로 이 연결에는 한도를 두지 않는다.
const SIZES = (process.argv[2] ?? "300,1500,5000").split(",").map(Number), RUNS = Number(process.argv[3] ?? 5), DETAIL = Number(process.argv[4] ?? 1500), WAYS = (process.argv[5] ?? "지금,끔,전").split(","), OLD = Number(process.argv[6] ?? 0), NEW = ["run_supplier", "line_supplier", "line_supplier_update", "switch_leave"], MINE = ["so_run_supplier_guard", "so_line_supplier_guard", "so_switch_leave_guard", "so_run_left_sent", "so_switch_lines_stray", "so_batch_maybe_sent", "so_line_left_out", "so_closed_batch_guard"];
const t = await ground("switchmeasure"), { app, db } = t, base = t.e.target.pathname.slice(1), user = app.user!;
const seconds = (from: number) => (performance.now() - from) / 1000, middle = (x: number[]) => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)]!, show = (x: number[]) => `중앙값 ${middle(x).toFixed(2)}초(${Math.min(...x).toFixed(2)}~${Math.max(...x).toFixed(2)})`, load = () => loadavg().map(x => x.toFixed(1)).join(" ");
type Shop = Awaited<ReturnType<typeof t.shop>>; type Took = { saved: number; commit: number }; let copies = 0;
/** 차수 하나에 주문을 표마다 한 문장으로 넣는다. 배정 한 건은 본보기로 하나씩 만든 것과 같은 모양이다. */
async function fill(g: Shop, count: number) {
  await t.begin(app); const x = await t.open(app, g.s, t.kst(4, "16:00")), i = await t.order(app, g.s, x, g.option); await app.query("COMMIT");
  const cols = async (table: string, skip: string[]) => (await db.query("SELECT quote_ident(attname) c FROM pg_attribute WHERE attrelid=$1::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='' AND attname<>ALL($2)", [table, skip])).rows.map(r => r.c as string).join(",");
  const [items, runs, lines, given, events] = [await cols("order_items", ["id", "external_order_item_id"]), await cols("fulfillment_runs", ["id", "order_item_id"]), await cols("po_lines", ["id", "order_item_id", "fulfillment_id", "line_number"]), await cols("po_assignments", ["id", "order_item_id", "fulfillment_id", "line_id"]), await cols("state_events", ["id", "fulfillment_id", "transaction_id"])];
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("CREATE TEMP TABLE made ON COMMIT DROP AS SELECT gen_random_uuid() item,gen_random_uuid() run,gen_random_uuid() line FROM generate_series(1,$1)", [count - 1]);
  await db.query(`INSERT INTO order_items(id,external_order_item_id,${items}) SELECT m.item,m.item::text,${items} FROM made m,order_items WHERE id=$1`, [i.item]); await db.query(`INSERT INTO fulfillment_runs(id,order_item_id,${runs}) SELECT m.run,m.item,${runs} FROM made m,fulfillment_runs WHERE id=$1`, [i.run]);
  await db.query(`INSERT INTO po_lines(id,order_item_id,fulfillment_id,${lines}) SELECT m.line,m.item,m.run,${lines} FROM made m,po_lines WHERE fulfillment_id=$1`, [i.run]); await db.query(`INSERT INTO po_assignments(order_item_id,fulfillment_id,line_id,${given}) SELECT m.item,m.run,m.line,${given} FROM made m,po_assignments WHERE order_item_id=$1`, [i.item]);
  await db.query(`INSERT INTO state_events(id,fulfillment_id,transaction_id,${events}) SELECT gen_random_uuid(),m.run,pg_current_xact_id(),${events} FROM made m,state_events WHERE fulfillment_id=$1`, [i.run]); await db.query("COMMIT");
  assert.equal(await one(db, "SELECT count(*)::int FROM po_assignments WHERE batch_id=$1", [x]), count); return x;
}
async function copy(g: Shop, count: number, way: string, extra: "없음" | "함수" | "계획" = "없음"): Promise<Took> {
  const name = `${base}_${"abcdefghijklmnopqrstuvwxyz"[copies++ % 26]}`; await t.e.control.query(`CREATE DATABASE ${name} TEMPLATE ${base} OWNER sellerorder_owner`); if (extra === "함수") await t.e.control.query(`ALTER DATABASE ${name} SET track_functions='all'`);
  const clients: pg.Client[] = [], connect = async (who?: string) => { const url = new URL(t.e.target); url.pathname = `/${name}`; if (who) url.searchParams.set("user", who); const c = new pg.Client({ connectionString: url.toString() }); await c.connect(); clients.push(c); return c; };
  try {
    const root = await connect(); if (way === "끔") for (const r of (await root.query("SELECT tgname n,c.relname r FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE tgname=ANY($1)", [NEW])).rows) await root.query(`DROP TRIGGER ${r.n} ON ${r.r}`);
    if (way === "전") await install(root, "전");
    if (extra === "계획") { await root.query("LOAD 'auto_explain'"); await root.query("SET auto_explain.log_min_duration=0; SET auto_explain.log_nested_statements=on; SET client_min_messages=log"); const scans = new Set<string>(), seen = new Set<string>(); root.on("notice", n => { const fn = /function (?:public\.)?(\w+)\(/.exec(n.where ?? "")?.[1]; if (!fn || !MINE.includes(fn)) return; seen.add(fn); for (const m of (n.message ?? "").matchAll(/Seq Scan on (\w+)/g)) scans.add(`${fn}: ${m[1]}`); }); const c = root; await t.begin(c); await t.change(c, t.supplierPlan(g)); await flush(c); await c.query("COMMIT"); process.stdout.write(`새 검사가 표를 통째로 훑은 곳(${count}건, 본 함수 ${[...seen].sort().join(" ")}): ${[...scans].sort().join(", ") || "없음"}\n`); return { saved: 0, commit: 0 }; }
    const c = await connect(user), from = performance.now(); await t.begin(c); const r = await t.change(c, t.supplierPlan(g)), at = performance.now(); await c.query("COMMIT"); const took = { saved: seconds(from), commit: seconds(at) }; assert.equal(r.moved, count); assert.equal(r.placed, count);
    if (extra === "함수") { await c.end(); await root.query("SELECT pg_sleep(0.3)"); process.stdout.write(`함수마다 돈 횟수와 시간(ms, ${count}건, 자체 시간의 위 12)\n`); for (const f of (await root.query("SELECT funcname f,calls,round(total_time)::int total,round(self_time)::int self FROM pg_stat_user_functions ORDER BY self_time DESC LIMIT 12")).rows) process.stdout.write(`  ${f.f} ${f.calls}번 전체 ${f.total} 자체 ${f.self}\n`); }
    return took;
  } finally { for (const c of clients) await c.end(); await t.e.control.query(`DROP DATABASE ${name} WITH (FORCE)`); }
}
try {
  const shops = new Map<number, Shop>(); for (const size of SIZES) { await t.begin(app); const g = await t.shop(app); await app.query("COMMIT"); await fill(g, size); shops.set(size, g); }
  if (OLD) { const made = await finished(t, OLD); process.stdout.write(`옛 사건: 끝난 주문 ${made.runs}건에 ${made.per}건씩. 사건 ${await spread(db)}\n`); }
  await db.query("VACUUM ANALYZE"); process.stdout.write(`자료: 상품마다 발주서 한 장, 주문 ${SIZES.join("·")}건. fsync=${await one(db, "SHOW fsync")}, shared_buffers=${await one(db, "SHOW shared_buffers")}, 부하 ${load()}\n`); for (const c of [t.app, t.rival, t.db]) await c.end();
  for (const [size, g] of shops) { const all = new Map<string, Took[]>(WAYS.map(w => [w, []])); for (let n = 0; n < RUNS; n++) for (const w of n % 2 ? [...WAYS].reverse() : WAYS) all.get(w)!.push(await copy(g, size, w)); for (const [w, x] of all) process.stdout.write(`${size}건 ${w}: 저장 ${show(x.map(y => y.saved))}, 그중 commit ${show(x.map(y => y.commit))}\n`); }
  const g = shops.get(DETAIL); if (g) { await copy(g, DETAIL, "지금", "함수"); await copy(g, DETAIL, "지금", "계획"); } process.stdout.write(`부하 ${load()}\n`); await t.e.control.query(`DROP DATABASE ${base} WITH (FORCE)`);
} finally { await t.e.close(); }
