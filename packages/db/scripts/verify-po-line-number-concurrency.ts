import assert from "node:assert/strict";
import type pg from "pg";
import { one, pid } from "./dispatch-calendar-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { ASSIGN, drawing, numberGround, ONCE } from "./po-line-number-fixture.ts";

// T277-365 두 저장이 같은 번호를 뽑을 때(DB.md §16.6). 난수라 실제로는 드물어, 뽑는 함수를 정한 번호를 주는 것으로 바꿔 만든다. 격리 PG17 전용.
const t = await numberGround("linenumberrace"), { db, app, rival, a, begin, ok, same, step, waiting, put } = t, [X, Y, Z] = ["C2222222", "D3333333", "F4444444"];
const draws = async (...list: string[]) => { await db.query("BEGIN"); await drawing(db, list); await db.query("COMMIT"); };
/** 한 저장: 새 차수를 열고, 주문 하나를 싣고, 차수의 상태를 옮긴다. 줄이 거부되면 셋 다 남지 않아야 한다. */
type Job = Awaited<ReturnType<typeof job>>;
async function job() { await begin(); const w = await waiting(1); await step(); await db.query("COMMIT"); return w; }
async function save(c: pg.Client, w: Job) { const x = await t.open(c, w.g.s, t.past()); const r = await put({ ...w, x }, c); await t.move(c, x, "PO-01"); return { x, n: r[0]!.n }; }
/** 그 공급처의 차수, 줄, 배정, 차수의 사건 수. 주문마다 공급처가 따로다. */
const left = async (w: Job) => (await db.query("SELECT (SELECT count(*) FROM purchase_orders WHERE supplier_id=$1 AND id<>$2)::int batches,(SELECT count(*) FROM po_lines WHERE supplier_id=$1)::int lines,(SELECT count(*) FROM po_assignments WHERE order_item_id=$3)::int held,(SELECT count(*) FROM state_events e JOIN purchase_orders p ON p.id=e.batch_id WHERE p.supplier_id=$1)::int events", [w.g.s, w.x, w.items[0]!.item])).rows[0] as Record<string, number>;
const NONE = { batches: 0, lines: 0, held: 0, events: 0 }, WHOLE = { batches: 1, lines: 1, held: 1, events: 1 };
/** 앞이 번호를 넣고 끝내지 않은 사이에 뒤가 같은 번호를 넣는다. 뒤가 줄을 넣다가 앞을 기다리는 것을 본 뒤 앞을 끝낸다. */
async function race(end: "COMMIT" | "ROLLBACK", isolation: string) {
  const first = await job(), second = await job(); await draws(X, X, Y); await begin(app, a, isolation); await begin(rival, a, isolation); const p1 = await pid(app), p2 = await pid(rival);
  try {
    const mine = await save(app, first); assert.equal(mine.n, X); const later = outcome((async () => { const r = await save(rival, second); await rival.query("COMMIT"); return r; })()); await blocked(t.e.control, p2, p1);
    assert.match(await one(t.e.control, "SELECT query FROM pg_stat_activity WHERE pid=$1", [p2]) as string, /INSERT INTO po_lines/); await app.query(end); return { first, second, ...await later };
  } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); }
}
const clear = async () => { await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM po_lines WHERE line_number=ANY($1)", [[X, Y, Z]]); await db.query("COMMIT"); };
try {
  for (const isolation of ["READ COMMITTED", "REPEATABLE READ"]) {
    const won = await race("COMMIT", isolation); h.rejected(won.error, "앞이 commit한 같은 번호", { code: "23505", constraint: ONCE, message: "duplicate key" }); assert(!new RegExp(ASSIGN).test((won.error as h.Failure).where ?? ""), "찾아보기가 아니라 UNIQUE가 거부");
    same("거부된 저장에 남은 것", NONE, await left(won.second)); same("앞의 저장", WHOLE, await left(won.first));
    // 서버가 할 일: transaction 전체를 다시 한다. 이제는 앞의 번호가 보여 다시 뽑는다.
    await draws(X, Z); await begin(rival, a, isolation); const again = await save(rival, won.second); await rival.query("COMMIT"); same("다시 한 저장", [Z, WHOLE], [again.n, await left(won.second)]); await clear();
    const lost = await race("ROLLBACK", isolation); assert.equal(lost.error, undefined, lost.error?.message); same("앞이 되돌리면 그 번호로 저장", [X, WHOLE, NONE], [lost.value!.n, await left(lost.second), await left(lost.first)]); await clear();
    ok(`PR01 ${isolation}: 같은 번호를 앞이 commit하면 뒤는 23505와 ${ONCE}로 저장 전체가 거부되고 아무것도 남지 않음, 다시 하면 새 번호. 앞이 되돌리면 뒤는 그 번호로 저장`);
  }
  // 뒤가 먼저 시작했지만 줄을 넣기 전에 앞이 commit한 경우. 문장마다 새로 보는 격리에서는 찾아보기가 잡고, 시작할 때의 모습만 보는 격리에서는 UNIQUE가 잡는다.
  for (const [isolation, sees] of [["READ COMMITTED", true], ["REPEATABLE READ", false]] as const) {
    const first = await job(), second = await job(); await draws(X, X, Y); await begin(rival, a, isolation); await rival.query("SELECT count(*) FROM po_lines"); await begin(app, a, isolation); await save(app, first); await app.query("COMMIT"); const r = await outcome(save(rival, second));
    if (sees) { assert.equal(r.error, undefined, r.error?.message); assert.equal(r.value!.n, Y); await rival.query("COMMIT"); } else { h.rejected(r.error, "시작할 때 없던 번호", { code: "23505", constraint: ONCE }); await rival.query("ROLLBACK"); same("거부된 저장에 남은 것", NONE, await left(second)); } await clear();
  }
  ok("PR02 줄을 넣기 전에 앞이 commit하면 READ COMMITTED는 다시 뽑아 저장하고 REPEATABLE READ는 같은 23505로 거부");
  // 변이: UNIQUE가 없으면 두 저장이 같은 번호를 갖는다. 찾아보기만으로는 막지 못한다.
  { const def = await one(db, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname=$1", [ONCE]) as string; await db.query(`ALTER TABLE po_lines DROP CONSTRAINT ${ONCE}`); const first = await job(), second = await job(); await draws(X, X, Y); await begin(app); await begin(rival); await save(app, first); const r = await outcome(save(rival, second)); await app.query("COMMIT"); await rival.query("COMMIT"); assert.equal(r.error, undefined, r.error?.message); assert.equal(await one(db, "SELECT count(*)::int FROM po_lines WHERE line_number=$1", [X]), 2); await clear(); await db.query(`ALTER TABLE po_lines ADD CONSTRAINT ${ONCE} ${def}`); process.stdout.write("변이 UNIQUE를 뺌: 두 저장이 같은 번호로 저장됨\n"); }
} finally { await t.e.close(); }
