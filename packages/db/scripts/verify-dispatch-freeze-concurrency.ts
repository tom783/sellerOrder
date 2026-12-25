import assert from "node:assert/strict";
import type pg from "pg";
import { insert } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { additionalLine, templateContext } from "./supplier-template-test.ts";

// T277-176 닫기·확정과 넣기·옮기기의 경합(DB.md §23.7). 앱 역할의 실제 두 세션이고, 뒤쪽이 앞쪽을 기다리는 것을 pg_blocking_pids로 확인한 뒤 commit한다. 격리 PG17 전용.
const t = await h.bench("dispatchrace"), { e, app: first, make, run, state, count, ok } = t, seconds = Number(process.env.DISPATCH_MIX_SECONDS ?? 6);
type Act = (db: pg.Client) => Promise<unknown>;
const lineIn = { by: "so_self_list_guard", message: "취소된 차수에 발주 줄을 넣을 수 없음" }, assignIn = { by: "so_self_assignment_guard", message: "취소된 차수에 배정을 넣을 수 없음" }, movedOut = { by: "so_self_list_guard", message: "전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음" };
const linesLeft = { by: "so_closed_batch_guard", message: "남은 발주 줄이 있는 차수는 취소할 수 없음" }, assignLeft = { by: "so_closed_batch_guard", message: "배정이 남은 차수는 취소할 수 없음" };
const line = (db: pg.Client, x: h.Batch, i: h.Item, target: string, more: h.Row = {}) => insert(db, "po_lines", { seller_id: x.seller, batch_id: target, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: x.supplier, ...more });
const assignment = (db: pg.Client, x: h.Batch, i: h.Item, target: string, key: string) => insert(db, "po_assignments", { seller_id: x.seller, order_item_id: i.item, fulfillment_id: i.run, batch_id: target, line_id: key });
const shift = async (db: pg.Client, i: h.Item, target: string) => { await db.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [i.line, target]); await db.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [i.item, target, i.line]); };
/** 정한 순서(공급처 → 상품주문 → 차수)로 먼저 잠근다. null은 공급처를 건너뛴다. */
const roots = (db: pg.Client, supplier: string | null, items: string[], batches: string[]) => { const rows = [...(supplier ? [["suppliers", supplier]] : []), ...[...new Set(items)].sort().map(i => ["order_items", i]), ...[...new Set(batches)].sort().map(b => ["purchase_orders", b])]; return db.query("SELECT so_lock_mutation_roots($1,$2)", [rows.map(r => r[0]), rows.map(r => r[1])]); };
/** 같은 판매자·공급처의 열린 차수와 거기에 든 주문. loose면 줄을 끝내고 배정이 없는 주문이다. */
async function other(x: h.Batch, hour: number, loose: boolean) { return run(x, async db => { const batch = await h.another(db, x, x.supplier, hour), n = await additionalLine(db, { ...x, batch }), i: h.Item = { item: n.item, run: n.fulfillment, line: n.line }; await h.move(db, x.seller, "ORD-01", i.run); if (loose) await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [i.line]); else await assignment(db, x, i, batch, i.line); return { batch, i }; }); }
try {
  const second = await e.client("sellerorder_app"), pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(first), p2 = await pid(second);
  async function race(x: h.Batch, left: Act, right: Act, isolation?: string) {
    await first.query("BEGIN"); await templateContext(first, x); await left(first);
    const waits = outcome(h.tx(second, x, () => right(second), isolation)); await blocked(e.control, p2, p1); await first.query("COMMIT"); return waits as Promise<{ value?: unknown; error?: h.Failure }>;
  }
  /** 취소된 차수에 남은 주문이 없고, 배정은 언제나 자기 줄의 차수를 가리킨다. */
  const sound = async (seller: string | null, label: string) => { assert.equal(await count("purchase_orders p WHERE p.seller_id=$1 AND p.state='취소됨' AND (cardinality(so_handoff_open_items(p.seller_id,p.id))>0 OR EXISTS(SELECT 1 FROM po_assignments a WHERE a.batch_id=p.id))", [seller]), 0, `${label}: 취소된 차수에 남은 주문`); assert.equal(await count("po_assignments a JOIN po_lines l ON l.id=a.line_id WHERE a.seller_id=$1 AND l.batch_id<>a.batch_id", [seller]), 0, `${label}: 줄과 다른 차수의 배정`); };
  const cases = [["PO-05", "검토대기", ["줄과 배정", "옮겨 넣기", "배정만"]], ["PO-38", "차수열림", ["줄과 배정", "옮겨 넣기", "배정만"]], ["PO-39", "전달실패", ["배정만"]]] as [string, h.Stage, string[]][];

  // DC01 닫기 ↔ 넣기. 순서와 잠금 습관과 격리 수준을 모두 돌린다. 확정한 차수(PO-39)에는 줄이 들어가지 못하므로 배정만 본다.
  let tried = 0;
  for (const [name, upto, kinds] of cases) for (const kind of kinds) for (const locked of [true, false]) for (const isolation of ["READ COMMITTED", "REPEATABLE READ"]) for (const closing of ["먼저", "나중"]) {
    let spare = ""; const label = `${name} ${kind} · 닫기 ${closing} · ${locked ? "잠그고" : "잠금 없이"} · ${isolation}`;
    const x = await make(1, { upto: "차수열림" }), o = await other(x, 3, kind !== "옮겨 넣기");
    if (kind === "배정만") spare = await run(x, db => line(db, x, o.i, x.batch, { ended_at: new Date() }));
    if (upto === "검토대기") await run(x, async db => { await h.move(db, x.seller, "PO-01", x.batch); await h.move(db, x.seller, "PO-02", x.batch); });
    if (upto === "전달실패") await run(x, async db => { await h.move(db, x.seller, "PO-01", x.batch); await h.move(db, x.seller, "PO-03", x.batch, { set: { frozen_at: await h.now(db) } }); await h.fail(db, x); });
    const close: Act = async db => { if (locked) await roots(db, x.supplier, [x.items[0]!.item], [x.batch]); await h.carry(db, x); await h.move(db, x.seller, name, x.batch, name === "PO-05" ? {} : { owner: x.user, event: { reason_code: "removed_from_home" } }); };
    const put: Act = async db => { if (locked) await roots(db, x.supplier, [o.i.item], [x.batch, o.batch]); if (kind === "옮겨 넣기") return shift(db, o.i, x.batch); return assignment(db, x, o.i, x.batch, kind === "배정만" ? spare : await line(db, x, o.i, x.batch)); };
    const r = await (closing === "먼저" ? race(x, close, put, isolation) : race(x, put, close, isolation));
    if (isolation === "REPEATABLE READ") assert.equal(r.error?.code, "40001", `${label}: ${r.error?.code} ${r.error?.message}`);
    else h.rejected(r.error, label, closing === "먼저" ? kind === "배정만" ? assignIn : lineIn : kind === "배정만" ? assignLeft : linesLeft);
    assert.equal(await state(x), closing === "먼저" ? "취소됨" : upto, label); await sound(x.seller, label); tried++;
  }
  ok(`DC01 닫기와 넣기 ${tried}가지: 줄과 배정·옮겨 넣기·배정만, 두 순서, 잠금 순서를 지키든 아니든 진 쪽은 23514나 40001이고 교착 없음`);

  // DC02 확정 ↔ 줄 옮기기
  for (const self of [false, true]) for (const locked of [true, false]) {
    const build = async () => { const x = await make(2, { upto: "차수열림", ...(self ? { channel: "self" } : {}) }), next = await run(x, db => h.another(db, x, x.supplier, 5)); await run(x, db => h.move(db, x.seller, "PO-01", x.batch)); return { x, next, i: x.items[0]! }; };
    const freeze = (x: h.Batch): Act => async db => { if (locked) await roots(db, x.supplier, x.items.map(i => i.item), [x.batch]); await h.move(db, x.seller, self ? "PO-30" : "PO-03", x.batch, { set: { frozen_at: await h.now(db) } }); };
    const out = (x: h.Batch, i: h.Item, next: string): Act => async db => { if (locked) await roots(db, x.supplier, [i.item], [x.batch, next]); await shift(db, i, next); };
    { const { x, next, i } = await build(), r = await race(x, freeze(x), out(x, i, next)); h.rejected(r.error, `확정 → 옮기기 ${self ? "self" : "manual"}`, movedOut); assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 2); await sound(x.seller, "확정 → 옮기기"); }
    { const { x, next, i } = await build(), r = await race(x, out(x, i, next), freeze(x)); assert.ifError(r.error); assert.equal(await count("po_lines WHERE batch_id=$1", [x.batch]), 1); assert.equal(await count("po_lines WHERE batch_id=$1", [next]), 1); await sound(x.seller, "옮기기 → 확정"); }
  }
  ok("DC02 확정과 줄 옮기기. 확정이 먼저면 거부, 옮기기가 먼저면 옮긴 뒤의 목록으로 확정(manual·self)");

  // DC03 서로 엇갈려 옮기기. 정한 순서로 먼저 잠그면 기다렸다가 둘 다 저장된다.
  { const x = await make(1, { upto: "차수열림" }), o = await other(x, 3, false), i = x.items[0]!, go = (j: h.Item, target: string): Act => async db => { await roots(db, null, [j.item], [x.batch, o.batch]); await shift(db, j, target); };
    const r = await race(x, go(i, o.batch), go(o.i, x.batch)); assert.ifError(r.error); assert.equal(await count("po_assignments WHERE batch_id=$1 AND order_item_id=$2", [o.batch, i.item]), 1); assert.equal(await count("po_assignments WHERE batch_id=$1 AND order_item_id=$2", [x.batch, o.i.item]), 1); await sound(x.seller, "엇갈려 옮기기"); }
  ok("DC03 서로 엇갈려 옮기기");

  // DC04 여섯 연결이 옮기기·배정만 넣기·이월·닫기·확정을 섞어 돈다. 40P01은 하나도 없어야 한다.
  { const dbs = await Promise.all(Array.from({ length: 6 }, () => e.client("sellerorder_app"))), tally: Record<string, number> = {}, until = Date.now() + seconds * 1000; let rounds = 0;
    while (Date.now() < until) { const x = await make(4, { upto: "차수열림" }), more = [await run(x, db => h.another(db, x, x.supplier, 3)), await run(x, db => h.another(db, x, x.supplier, 5))], batches = [x.batch, ...more]; rounds++;
      await Promise.all(dbs.map(async (db, k) => { for (let n = 0; n < 6; n++) { const pick = (k * 5 + n * 3 + rounds) % 6, item = x.items[(n + k) % 4]!, target = batches[(k + n * 2 + rounds) % 3]!;
        const r = await outcome(h.tx(db, x, async () => {
          // 줄을 넣거나 옮기는 쪽은 공급처부터 잠근다. commit 때의 FK 검사가 공급처를 다시 잠그므로 건너뛰면 교착이 난다(DB.md §23.7).
          await roots(db, x.supplier, pick === 4 ? x.items.map(i => i.item) : [item.item], batches);
          const a = await h.one(db, "SELECT batch_id b,line_id l FROM po_assignments WHERE order_item_id=$1", [item.item]), now: h.Item = { ...item, line: a?.l };
          if (pick <= 1) { if (!a || a.b === target) throw new h.Stopped("SKIP", ""); await shift(db, now, target); }
          else if (pick === 2) { if (a) { await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [a.l]); await db.query("SELECT so_release_ended_assignment($1,$2)", [a.b, item.item]); }
            const old = await h.one(db, "SELECT id FROM po_lines WHERE batch_id=$1 AND order_item_id=$2 LIMIT 1", [target, item.item]); if (!old) throw new h.Stopped("SKIP", ""); await assignment(db, x, item, target, old.id); }
          else if (pick === 3) { if (!a) throw new h.Stopped("SKIP", ""); await h.release(db, { ...x, batch: a.b }, now); await h.assign(db, x, item, target, x.supplier); }
          else { const b = { ...x, batch: target }, s = (await h.one(db, "SELECT state s FROM purchase_orders WHERE id=$1", [target])).s; if (s !== "차수열림") throw new h.Stopped("SKIP", "");
            if (pick === 5) { await h.move(db, x.seller, "PO-01", target); await h.move(db, x.seller, "PO-03", target, { set: { frozen_at: await h.now(db) } }); return; }
            // 절반은 남은 주문을 넘기지 않고 닫아 본다.
            if (n % 2) { const held = (await db.query("SELECT order_item_id item,fulfillment_id run,line_id line FROM po_assignments WHERE batch_id=$1 ORDER BY 1", [target])).rows as h.Item[]; if (held.length) await h.carry(db, { ...b, items: held }, 11 + k); }
            await h.move(db, x.seller, "PO-38", target, { owner: x.user, event: { reason_code: "removed_from_home" } }); } }));
        const key = r.error ? r.error.code === "23514" ? `23514 ${r.error.message}` : `${r.error.code} ${r.error.code === "SKIP" ? "" : r.error.message}`.trim() : "성공"; tally[key] = (tally[key] ?? 0) + 1; } }));
      await sound(x.seller, "섞어 돌림"); }
    process.stdout.write(`섞어 돌림 ${seconds}초, 판매자 ${rounds}명: ${JSON.stringify(tally)}\n`);
    const known = new Set(["성공", "SKIP", ...[lineIn, assignIn, movedOut, linesLeft, assignLeft].map(r => `23514 ${r.message}`), "23514 전송 확정 차수의 포함 목록 수정 금지", "23514 보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음"]); for (const key of Object.keys(tally)) assert(known.has(key), `예상 밖 결과: ${key}`); assert(rounds > 0 && tally["성공"]); }
  ok("DC04 섞어 돌려도 교착이 없고 취소된 차수에 남는 주문이 없음");
  process.stdout.write(`통과 발송 확정 경합 ${t.total()}건\n`);
} finally { await t.e.close(); }
