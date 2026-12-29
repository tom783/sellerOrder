import assert from "node:assert/strict";
import { loadavg } from "node:os";
import type pg from "pg";
import { environment } from "./g11-test-env.ts";
import { flush } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { additionalLine, templateContext } from "./supplier-template-test.ts";

// T277-242 판매처의 발송으로 끝내는 검사가 한 번에 저장하는 주문 수의 곱으로 느려지지 않는지, 판매처 송장 번호를 색인으로 찾는지(DB.md §36.10). 표에 통계가 없을 때와 있을 때를 모두 본다. 격리 PG17 전용.
// 재기: node scripts/verify-marketplace-shipped-load.ts 대기:과거 [횟수]. 비교할 판은 MARKETPLACE_LOAD_MIGRATIONS에 그 판의 migrations 폴더를 준다. 새 전이가 없는 판이면 이어지던 저장만 잰다.
const [wait = 0, past = 0] = (process.argv[2] ?? "250:50").split(":").map(Number), times = Number(process.argv[3] ?? 1), LIMIT = 3;
const e = await environment("shippedload");
type Do = (c: pg.Client) => Promise<unknown>;
try {
  await e.migrate(process.env.MARKETPLACE_LOAD_MIGRATIONS); const db = await e.client();
  // 재는 사이에 autovacuum이 통계를 만들면 통계 없는 경우가 우연히 통과한다.
  await db.query("DO $$ DECLARE r record; BEGIN FOR r IN SELECT c.oid::regclass c FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' LOOP EXECUTE format('ALTER TABLE %s SET (autovacuum_enabled=false)',r.c); END LOOP; END $$");
  const fresh = !!(await db.query("SELECT 1 FROM so_transition_rules() WHERE transition_id='TRN-ORD-51'")).rowCount;
  // 지난 주문: 보내고 송장을 올려 발송처리완료로 끝났다. 대기 주문: 같은 공급처의 다음 차수에 들었다.
  const old = await h.batch(db, past, { upto: "전달됨" });
  await h.tx(db, old, async () => { for (const i of old.items) { await h.ship(db, old, i); for (const n of ["ORD-10", "ORD-20"]) await h.move(db, old.seller, n, i.run); const at = await h.now(db); await h.move(db, old.seller, "ORD-24", i.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); await h.release(db, old, i); } });
  await db.query("BEGIN"); await templateContext(db, old, "sellerorder_owner"); const a: h.Batch = { ...old, items: [], batch: await h.another(db, old, old.supplier) };
  for (let n = 0; n < wait; n++) { const i = await additionalLine(db, a), item = { item: i.item, run: i.fulfillment, line: i.line }; await h.move(db, a.seller, "ORD-01", item.run); await db.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)", [a.seller, item.item, item.run, a.batch, item.line]); a.items.push(item); }
  a.items.sort((p, q) => p.item < q.item ? -1 : 1); await db.query("COMMIT");

  const each = (run: (c: pg.Client, i: h.Item) => Promise<unknown>, items = a.items): Do => async c => { for (const i of items) await run(c, i); };
  const start: Do = async c => { await h.move(c, a.seller, "PO-01", a.batch); await h.move(c, a.seller, "PO-03", a.batch, { set: { frozen_at: await h.now(c) } }); };
  const end = (name: string, leave: boolean, items = a.items) => each(async (c, i) => { const at = await h.now(c); await h.move(c, a.seller, name, i.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: "dispatch_status" }, event: { terminal_time_source: "shipment_confirmation" } }); if (leave) { await c.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [i.line, at]); await c.query("SELECT so_release_ended_assignment($1,$2)", [a.batch, i.item]); } }, items);
  /** 받은 파일의 주문을 모두 묻는다. */
  const asked: Do = async c => { await start(c); await h.fail(c, a); await h.download(c, a); for (const i of a.items) await h.move(c, a.seller, "ORD-61", i.run, { event: { reason_code: "dispatch_status" } }); };
  const clear = each((c, i) => c.query("UPDATE order_items SET external_observed_at=t.t,undispatched_read_at=t.t FROM (SELECT clock_timestamp() t) t WHERE id=$1", [i.item]));
  const track = each(async (c, i) => { await c.query("UPDATE shipments SET superseded_at=clock_timestamp() WHERE fulfillment_id=$1", [i.run]); await c.query("WITH n AS (INSERT INTO shipments(seller_id,fulfillment_id,revision,tracking_number_raw,tracking_number_key,validation_result,source,observed_at) VALUES($1,$2,2,$3,$3,'{}','marketplace',clock_timestamp()) RETURNING id) UPDATE fulfillment_runs SET current_shipment_id=(SELECT id FROM n) WHERE id=$2", [a.seller, i.run, `판매처-${i.run}`]); });
  const ship = each(async (c, i) => { await h.ship(c, a, i); await h.move(c, a.seller, "ORD-10", i.run); });
  const upload = each(async (c, i) => { await h.move(c, a.seller, "ORD-20", i.run); const at = await h.now(c); await h.move(c, a.seller, "ORD-24", i.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); });
  /** 앞의 저장은 재지 않고, 이름이 붙은 저장의 문장과 commit 때의 검사를 따로 잰다. 모두 되돌린다. */
  const plans: [name: string, steps: [string | null, Do][]][] = [
    ["보류", [["발주보류로 옮기고 차수에서 뺌", each(async (c, i) => { await h.move(c, a.seller, "ORD-05", i.run); await h.release(c, a, i); })]]],
    ["보내기", [["보내기 시작", start], ["전달됨", c => h.delivered(c, a)], ["송장 받음", ship], ["판매처에 올려 끝냄(24)", upload]]],
    ["받은 파일", [[null, async c => { await start(c); await h.fail(c, a); }], ["파일 받기", c => h.download(c, a)]]],
    ...(fresh ? [["발주 전 끝냄", [["보내기 전에 끝냄(51)", end("ORD-51", true)]]], ["발주 뒤 끝냄", [[null, async c => { await start(c); await h.delivered(c, a); await ship(c); }], ["송장을 받은 뒤 끝냄(58)", end("ORD-58", false)], ["판매처 송장으로 바꿈", track]]],
      ["파일 뒤 끝냄", [[null, async c => { await start(c); await h.fail(c, a); await h.download(c, a); }], ["이미 발송됨을 물음(61)", each((c, i) => h.move(c, a.seller, "ORD-61", i.run, { event: { reason_code: "dispatch_status" } }))],
        ["모두 빼고 답함(34)", async c => { const f = await h.current(c, a), ev = crypto.randomUUID(); await c.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, ev]); await end("ORD-51", true)(c); await h.move(c, a.seller, "PO-34", a.batch, { owner: a.user, eventId: ev }); }]]],
      ["물음이 사라짐", [[null, asked], ["발송되지 않은 것으로 읽음", clear], ["다시 보내기(08)", c => h.move(c, a.seller, "PO-08", a.batch)]]],
      ["물음이 사라진 뒤 답함", [[null, async c => { await asked(c); await clear(c); }], ["하나만 빼고 답함(33)", async c => { const f = await h.current(c, a), ev = crypto.randomUUID(); await c.query("UPDATE batch_handoff_files SET superseded_event_id=$2 WHERE id=$1", [f.id, ev]); await end("ORD-51", true, a.items.slice(0, 1))(c); await h.move(c, a.seller, "PO-33", a.batch, { owner: a.user, eventId: ev }); }]]]] as [string, [string | null, Do][]][] : []),
  ];
  const show = (v: number[]) => { const o = [...v].sort((p, q) => p - q); return `${o[Math.floor(o.length / 2)]!.toFixed(2)}${o.length > 1 ? `(${o[0]!.toFixed(2)}~${o.at(-1)!.toFixed(2)})` : ""}`; };
  for (const analyzed of [false, true]) {
    if (analyzed) await db.query("VACUUM ANALYZE"); assert.equal((await db.query("SELECT count(*)::int n FROM pg_stats WHERE schemaname='public'")).rows[0].n > 0, analyzed, "통계가 있는지");
    const seen = new Map<string, { say: number[]; check: number[] }>();
    for (let n = 0; n < times; n++) for (const [, steps] of plans) {
      const c = await e.client("sellerorder_app"); await c.query("BEGIN"); await templateContext(c, a);
      for (const [name, run] of steps) { const from = performance.now(); await run(c); const at = performance.now(); await flush(c); const done = performance.now(); if (!name) continue; const r = seen.get(name) ?? { say: [], check: [] }; r.say.push((at - from) / 1000); r.check.push((done - at) / 1000); seen.set(name, r); }
      await c.query("ROLLBACK");
    }
    for (const [name, r] of seen) { process.stdout.write(`통계 ${analyzed ? "있음" : "없음"} 대기 ${wait} 과거 ${past} ${name}: 문장 ${show(r.say)}초 commit 때의 검사 ${show(r.check)}초 · 부하 ${loadavg()[0]!.toFixed(1)}\n`); if (process.argv.length < 3) assert(r.check[0]! < LIMIT, `${name}: commit 때의 검사 ${r.check[0]}초`); }
  }
  if (fresh) {
    // 사람이 넣는 번호가 다른 주문의 판매처 송장과 같은지 서버가 찾는 조회. DB는 막지 않는다(DB.md §36.6). 송장 2만 건에서 번호 색인을 탄다.
    await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("INSERT INTO shipments(seller_id,fulfillment_id,revision,tracking_number_raw,tracking_number_key,validation_result,source,observed_at) SELECT $1,$2,n,'번호-'||n,'번호-'||n,'{}','marketplace',clock_timestamp() FROM generate_series(100,20099) n", [a.seller, old.items[0]!.run]); await db.query("COMMIT; ANALYZE shipments");
    const c = await e.client("sellerorder_app"); await c.query("BEGIN"); await templateContext(c, a);
    const query = "SELECT f.order_item_id FROM shipments h JOIN fulfillment_runs f ON f.seller_id=h.seller_id AND f.id=h.fulfillment_id WHERE h.seller_id=$1 AND h.tracking_number_key=$2 AND h.source='marketplace' AND h.superseded_at IS NULL AND f.order_item_id<>$3", args = [a.seller, "번호-15000", a.items[0]!.item];
    assert.deepEqual((await c.query(query, args)).rows, [{ order_item_id: old.items[0]!.item }]);
    const plan = (await c.query(`EXPLAIN (ANALYZE,BUFFERS,COSTS OFF) ${query}`, args)).rows.map(r => r["QUERY PLAN"] as string).join("\n"); await c.query("ROLLBACK");
    assert.match(plan, /q09_number[\s\S]*Index Cond: \(\(seller_id = [^)]*\) AND \(tracking_number_key = /); assert.doesNotMatch(plan, /Seq Scan on shipments/); process.stdout.write(`${plan}\n`);
  }
  process.stdout.write("통과 ML01 한 번에 끝내는 주문이 많아도 commit 때의 검사가 통계 없이도 상한 안이고, 판매처 송장 번호는 색인으로 찾음\n");
} finally { await e.close(); }
