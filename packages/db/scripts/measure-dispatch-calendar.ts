import assert from "node:assert/strict";
import { loadavg } from "node:os";
import type pg from "pg";
import { blocked } from "./g11-test-env.ts";
import { ALL, one, pid, stage } from "./dispatch-calendar-fixture.ts";

// T277-184 시간 측정: 공급처 50곳, 열린 발주서 50장, 주문 5,000건에서 모든 공급처의 쉬는 날을 저장하는 시간과 그동안 보내기가 기다린 시간(DB.md §27.6). db:verify에 넣지 않는다. 격리 PG17 전용.
// 저장은 두 방법으로 잰다. "묶음"은 표마다 한 문장으로 옮기고, "한 건씩"은 시험 동작이 주문마다 여러 번 오간다.
const SUPPLIERS = 50, ORDERS = 100, t = await stage("measure"), { db, app, rival, a, begin } = t;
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
try {
  const suppliers: string[] = []; let from = performance.now();
  for (let n = 0; n < SUPPLIERS; n++) { await begin(app); const s = await t.supplier(app), o = await t.option(app, s); await t.hours(app, { supplier_id: s }, [["16:00", ALL]]); await t.rest(app, s, 0, 3); const x = await t.open(app, s, t.kst(4, "16:00")); for (let k = 0; k < ORDERS; k++) await t.order(app, s, x, o.option); await app.query("COMMIT"); suppliers.push(s); }
  await db.query("ANALYZE"); process.stdout.write(`자료: 공급처 ${SUPPLIERS}곳, 발주서 ${SUPPLIERS}장, 주문 ${SUPPLIERS * ORDERS}건, ${seconds(from).toFixed(0)}초. fsync=${await one(db, "SHOW fsync")}, synchronous_commit=${await one(db, "SHOW synchronous_commit")}, 부하 ${loadavg().map(x => x.toFixed(1)).join(" ")}\n`); let day = 4;
  for (const [name, save, runs] of [["묶음", bulk, 5], ["한 건씩", (c: pg.Client, s: string[], change: () => Promise<unknown>) => t.save(c, s, change), 3]] as const) {
    const saved: number[] = [], waited: number[] = [], commits: number[] = [];
    for (let n = 0; n < runs; n++, day++) {
      const batch = await one(db, "SELECT id FROM purchase_orders WHERE supplier_id=$1 AND state='차수열림'", [suppliers[n]]) as string; await begin(app); await begin(rival); const mine = await pid(app), other = await pid(rival); from = performance.now(); let sent: Promise<string> | undefined, start = 0;
      await app.query("SELECT so_lock_dispatch_calendar(true)"); const list = (await app.query("SELECT supplier_id s FROM supplier_dispatch_sources WHERE source='seller' ORDER BY 1")).rows.map(r => r.s as string);
      // 공급처를 잠근 바로 뒤에 다른 화면이 보내기를 누른다.
      const moved = await save(app, list, async () => { start = performance.now(); sent = t.press(rival, suppliers[n]!, batch); await blocked(t.e.control, other, mine); await t.closed(app, t.dates(day, day, { scope: "all_suppliers" })); });
      const at = performance.now(); await app.query("COMMIT"); commits.push(seconds(at)); saved.push(seconds(from)); assert.equal(await sent, "취소됨"); waited.push(seconds(start)); await rival.query("ROLLBACK"); assert.equal(moved, SUPPLIERS * ORDERS);
      assert.equal(await one(db, "SELECT count(*)::int FROM po_assignments x JOIN purchase_orders b ON b.id=x.batch_id WHERE b.scheduled_at=$1", [t.kst(day + 1, "16:00")]), SUPPLIERS * ORDERS); await db.query("ANALYZE");
    }
    process.stdout.write(`${name} 저장 ${runs}번: ${show(saved)}, 그 가운데 commit ${show(commits)}, 보내기가 기다린 시간 ${show(waited)}, 부하 ${loadavg().map(x => x.toFixed(1)).join(" ")}\n`);
  }
} finally { await t.e.close(); }
