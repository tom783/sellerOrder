import assert from "node:assert/strict";
import { loadavg } from "node:os";
import pg from "pg";
import { blocked } from "./g11-test-env.ts";
import { ALL, everyRow, one, pid, stage } from "./dispatch-calendar-fixture.ts";

// 모든 공급처의 쉬는 날을 저장하는 시간과 그동안 보내기가 기다린 시간(DB.md §27.6·§27.11, T277-184·226). 공급처 50곳, 열린 발주서 50장. db:verify에 넣지 않는다. 격리 PG17 전용.
//   node scripts/measure-dispatch-calendar.ts [공급처마다 주문 수=30] [재는 횟수=5] [방법=뒤,전,끔] [미리 옮긴 횟수=0]
// 방법: 뒤(지금 판) · 전(T277-226을 되돌린 판) · 끔(판을 올리는 trigger가 없을 때. 줄일 수 있는 한계) · 뒤-한건씩, 전-한건씩(주문마다 여러 번 오감. 나머지는 표마다 한 문장)
// 한 번 옮길 때마다 끝난 줄이 쌓여 다음 저장이 느려진다. 그래서 자료를 한 번 만들고, 잴 때마다 그 DB의 새 사본에서 저장 하나만 돌린다. 방법은 번갈아 돌리고 차례도 회마다 뒤집는다.
const SUPPLIERS = 50, ORDERS = Number(process.argv[2] ?? 30), RUNS = Number(process.argv[3] ?? 5), WAYS = (process.argv[4] ?? "뒤,전,끔").split(","), MOVED = Number(process.argv[5] ?? 0), t = await stage("measure"), { a, begin } = t;
const seconds = (from: number) => (performance.now() - from) / 1000, middle = (x: number[]) => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)]!, show = (x: number[]) => `중앙값 ${middle(x).toFixed(2)}초(${Math.min(...x).toFixed(2)}~${Math.max(...x).toFixed(2)})`;
async function bulk(c: pg.Client, suppliers: string[], change: () => Promise<unknown>) {
  await t.lock(c, "suppliers", suppliers); await change();
  const batches = (await c.query("SELECT id FROM purchase_orders WHERE supplier_id=ANY($1) AND state='차수열림' AND frozen_at IS NULL AND scheduled_at>clock_timestamp() ORDER BY id", [suppliers])).rows.map(r => r.id as string);
  await t.lock(c, "order_items", (await c.query("SELECT order_item_id i FROM po_assignments WHERE batch_id=ANY($1) ORDER BY 1", [batches])).rows.map(r => r.i)); await t.lock(c, "purchase_orders", batches);
  await c.query(`CREATE TEMP TABLE moving ON COMMIT DROP AS SELECT x.batch_id old,x.order_item_id item,x.fulfillment_id run,b.supplier_id supplier,b.channel_snapshot channel,b.mode_snapshot mode,so_next_open_dispatch(b.seller_id,b.supplier_id,coalesce(o.schedule_override_id,p.default_schedule_id),f.created_at,clock_timestamp()) at,b.scheduled_at was
    FROM po_assignments x JOIN purchase_orders b ON b.id=x.batch_id JOIN order_items i ON i.id=x.order_item_id JOIN sale_options o ON o.id=i.sale_option_id JOIN products p ON p.id=o.product_id JOIN fulfillment_runs f ON f.id=x.fulfillment_id WHERE x.batch_id=ANY($1)`, [batches]);
  await c.query("DELETE FROM moving WHERE at IS NOT DISTINCT FROM was"); const moved = await one(c, "SELECT count(*)::int FROM moving") as number;
  await c.query("UPDATE po_lines l SET ended_at=clock_timestamp() FROM moving m WHERE l.batch_id=m.old AND l.order_item_id=m.item AND l.ended_at IS NULL"); await c.query("SELECT so_release_ended_assignment(old,item) FROM moving");
  await c.query("INSERT INTO purchase_orders(seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT so_seller_id(),supplier,at,min(channel),min(mode),0,gen_random_uuid(),'차수열림' FROM moving WHERE at IS NOT NULL GROUP BY supplier,at ON CONFLICT(seller_id,supplier_id,scheduled_at) WHERE NOT slot_released DO NOTHING");
  await c.query(`WITH line AS (INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT so_seller_id(),b.id,m.run,m.item,'합성','합성','[]',1,m.supplier FROM moving m JOIN purchase_orders b ON b.supplier_id=m.supplier AND b.scheduled_at=m.at AND NOT b.slot_released RETURNING seller_id,order_item_id,fulfillment_id,batch_id,id)
    INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT * FROM line`);
  for (const r of (await c.query("SELECT DISTINCT old FROM moving m WHERE NOT EXISTS(SELECT 1 FROM po_assignments x WHERE x.batch_id=m.old) ORDER BY 1")).rows) await t.change41(c, r.old, { actor_type: "owner", actor_id: a.user }); return moved;
}
const load = () => loadavg().map(x => x.toFixed(1)).join(" "), base = t.e.target.pathname.slice(1), copies: string[] = [];
type Took = { saved: number; commit: number; waited: number };
/** 저장 하나. 공급처를 잠근 바로 뒤에 다른 화면이 보내기를 누른다. */
async function once(db: pg.Client, app: pg.Client, rival: pg.Client, suppliers: string[], day: number, single = false): Promise<Took> {
  const pressed = suppliers[day % SUPPLIERS]!, batch = await one(db, "SELECT id FROM purchase_orders WHERE supplier_id=$1 AND state='차수열림'", [pressed]) as string; await begin(app); await begin(rival); const mine = await pid(app), other = await pid(rival), began = performance.now(); let sent: Promise<string> | undefined, start = 0;
  await app.query("SELECT so_lock_dispatch_calendar(true)"); const list = (await app.query("SELECT supplier_id s FROM supplier_dispatch_sources WHERE source='seller' ORDER BY 1")).rows.map(r => r.s as string);
  const change = async () => { start = performance.now(); sent = t.press(rival, pressed, batch); await blocked(t.e.control, other, mine); await t.closed(app, t.dates(day, day, { scope: "all_suppliers" })); };
  const moved = single ? await t.save(app, list, change) : await bulk(app, list, change), at = performance.now(); await app.query("COMMIT"); const commit = seconds(at), saved = seconds(began); assert.equal(await sent, "취소됨"); const waited = seconds(start); await rival.query("ROLLBACK"); assert.equal(moved, SUPPLIERS * ORDERS);
  assert.equal(await one(db, "SELECT count(*)::int FROM po_assignments x JOIN purchase_orders b ON b.id=x.batch_id WHERE b.scheduled_at=$1", [t.kst(day + 1, "16:00")]), SUPPLIERS * ORDERS); return { saved, commit, waited };
}
/** 자료 DB의 새 사본에서 저장 하나를 재고 사본을 지운다. functions면 표마다 다른 이름의 함수로 바꿔 붙여 표마다 몇 번 돌고 얼마를 쓰는지 본다. */
async function copy(way: string, functions = false) {
  const name = `${base}_${"abcdefghijklmnopqrstuvwxyz"[copies.length % 26]}`; copies.push(name); await t.e.control.query(`CREATE DATABASE ${name} TEMPLATE ${base} OWNER sellerorder_owner`); if (functions) await t.e.control.query(`ALTER DATABASE ${name} SET track_functions='all'`);
  const clients: pg.Client[] = [], connect = async (user?: string) => { const url = new URL(t.e.target); url.pathname = `/${name}`; if (user) url.searchParams.set("user", user); const c = new pg.Client({ connectionString: url.toString() }); await c.connect(); clients.push(c); return c; };
  try {
    const db = await connect(); if (way.startsWith("전")) await everyRow(db);
    const all = (await db.query("SELECT t.tgname name,c.relname rel,p.proname fn,pg_get_functiondef(p.oid) def,pg_get_triggerdef(t.oid) trg FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_proc p ON p.oid=t.tgfoid WHERE NOT t.tgisinternal AND p.proname IN ('so_mutation_propagate','so_mutation_propagate_rows','so_mutation_lock_rows') ORDER BY 2,1")).rows;
    if (way.startsWith("끔")) for (const r of all) await db.query(`DROP TRIGGER ${r.name} ON ${r.rel}`);
    else if (functions) for (const r of all) { const fn = `${r.fn.replace("so_mutation_", "")}__${r.rel}`; await db.query(r.def.replace(`public.${r.fn}(`, `public.${fn}(`)); await db.query(`ALTER FUNCTION ${fn}() OWNER TO sellerorder_owner; DROP TRIGGER ${r.name} ON ${r.rel}`); await db.query(r.trg.replace(`${r.fn}(`, `${fn}(`)); }
    const app = await connect(login.app), took = await once(db, app, await connect(login.rival), suppliers, 4 + MOVED, way.endsWith("-한건씩"));
    if (functions) {
      await app.end(); await db.query("SELECT pg_sleep(0.3)"); process.stdout.write(`${way}: 함수마다 돈 횟수와 시간(ms, 자체 시간의 위 14)\n`);
      for (const r of (await db.query("SELECT funcname f,calls,round(total_time)::int total,round(self_time)::int self FROM pg_stat_user_functions ORDER BY self_time DESC LIMIT 14")).rows) process.stdout.write(`  ${r.f} ${r.calls}번 전체 ${r.total} 자체 ${r.self}\n`);
    }
    return took;
  } finally { for (const c of clients) await c.end(); await t.e.control.query(`DROP DATABASE ${name} WITH (FORCE)`); }
}
const suppliers: string[] = [], login = { app: t.app.user!, rival: t.rival.user! };
try {
  const { app, db } = t, from = performance.now();
  for (let n = 0; n < SUPPLIERS; n++) { await begin(app); const s = await t.supplier(app), o = await t.option(app, s); await t.hours(app, { supplier_id: s }, [["16:00", ALL]]); await t.rest(app, s, 0, 3); const x = await t.open(app, s, t.kst(4, "16:00")); for (let k = 0; k < ORDERS; k++) await t.order(app, s, x, o.option); await app.query("COMMIT"); suppliers.push(s); }
  for (let n = 0; n < MOVED; n++) { await db.query("VACUUM ANALYZE"); await once(db, app, t.rival, suppliers, 4 + n); }
  await db.query("VACUUM ANALYZE"); process.stdout.write(`자료: 공급처 ${SUPPLIERS}곳, 발주서 ${SUPPLIERS}장, 주문 ${SUPPLIERS * ORDERS}건, 미리 옮긴 횟수 ${MOVED}, ${seconds(from).toFixed(0)}초. fsync=${await one(db, "SHOW fsync")}, synchronous_commit=${await one(db, "SHOW synchronous_commit")}, shared_buffers=${await one(db, "SHOW shared_buffers")}, 부하 ${load()}\n`);
  for (const c of [t.app, t.rival, t.db]) await c.end();
  const ways = new Map<string, Took[]>(WAYS.map(w => [w, []]));
  for (let n = 0; n < RUNS; n++) for (const w of n % 2 ? [...WAYS].reverse() : WAYS) { const x = await copy(w); ways.get(w)!.push(x); process.stdout.write(`${n + 1}회 ${w}: 저장 ${x.saved.toFixed(2)}초, commit ${x.commit.toFixed(2)}, 보내기 기다림 ${x.waited.toFixed(2)}, 부하 ${load()}\n`); }
  for (const [w, x] of ways) process.stdout.write(`${w} 저장 ${x.length}번: ${show(x.map(v => v.saved))}, 그 가운데 commit ${show(x.map(v => v.commit))}, 보내기가 기다린 시간 ${show(x.map(v => v.waited))}\n`);
  for (const w of WAYS.filter(x => !x.endsWith("-한건씩"))) await copy(w, true);
} finally { await t.e.close(); }
