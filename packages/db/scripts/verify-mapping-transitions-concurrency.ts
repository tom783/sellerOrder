import assert from "node:assert/strict";
import type pg from "pg";
import { one, pid, type Placed } from "./dispatch-calendar-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import { lineGround, type Goods, type Line } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";

// T277-174 해제와 보내기 시작, 해제와 클레임 종료의 두 세션 시험(DB.md §34.6). 앞선 쪽의 잠금을 뒤가 실제로 기다린 것을 본 뒤 commit하고, 순서를 바꿔 둘 다 돈다. 격리 PG17 전용.
const t = await lineGround("mappingrace"), { db, app, rival, a, same, ok, begin, race } = t;
type C = pg.Client; type Run<T = unknown> = (c: C) => Promise<T>;
const setup = async <T>(run: () => Promise<T>) => { await begin(app); const v = await run(); await app.query("COMMIT"); return v; };
const again = (run: Run) => outcome(setup(() => run(app)));
const say = (name: string, code: string | undefined, next = "") => process.stdout.write(`경합 ${name}: 뒤는 ${code ?? "저장됨"}${next ? `, 다시 하면 ${next}` : ""}\n`);
const naive = { blind: true, stale: true };
type Scene = { x: Goods; l: Line; i: Placed; b: string; key: string };
/** 열린 차수에 든 주문 하나. held면 취소가 들어와 보류됐다. */
const scene = (held = false) => setup(async (): Promise<Scene> => { const x = await t.goods(app), l = await t.line(app, x), i = await t.sale(app, l), b = await t.batch(app, x.s, [i]); let key = ""; if (held) { key = await t.claim(app, i.item); await t.move(app, i.run, "ORD-05"); await t.move(app, key, "CAN-02"); } return { x, l, i, b, key }; });
const unlink = (v: Scene, bend = {}): Run => c => t.relink(c, v.l, null, { bend });
/** 취소를 끝내는 수집. 잠근 뒤 이행의 지금 상태를 읽고 정한다. withdrawn이면 철회, 아니면 취소 완료다. narrow는 상품주문만 잠그는 서버다. */
const finish = (v: Scene, withdrawn: boolean, narrow = false): Run => async c => {
  if (narrow) await t.lock(c, "order_items", [v.i.item]); else await t.guardClaim(c, v.i); const at = await t.close(c, v.key, withdrawn ? "CAN-18" : "CAN-09"), now = await one(c, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run]) as string;
  if (withdrawn) { if (now === "발주보류") await t.move(c, v.i.run, "ORD-06"); } else await t.halt(c, v.i.run, now === "매칭필요" ? "ORD-34" : "ORD-07", at); return now;
};
const end = async (v: Scene) => [(await t.facts(v.i)).state, await t.state(v.b), v.key ? await one(db, "SELECT cancel_state FROM claims WHERE id=$1", [v.key]) : null, (await t.mapped(v.l))[0]];
/** 표를 반대 순서로 잡는 쪽이 앞 표를 잡고, 해제가 그것을 기다리게 한 뒤 뒤 표를 잡는다. 둘 중 하나가 40P01로 진다. */
async function crossed(v: Scene, first: Run, then: Run) {
  await begin(app); await begin(rival); const p1 = await pid(app), p2 = await pid(rival);
  try { await first(app); const later = outcome((async () => { await unlink(v)(rival); await rival.query("COMMIT"); })()); await blocked(t.e.control, p2, p1); const front = await outcome((async () => { await then(app); await app.query("COMMIT"); })()); if (front.error) await app.query("ROLLBACK"); return [front.error?.code, (await later).error?.code]; }
  finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); }
}

try {
  { // 해제 ↔ 보내기 시작
    const v = await scene(), r = await race(unlink(v), c => t.press(c, v.x.s, v.b)); same("해제 → 보내기", [undefined, "취소됨", ["매칭필요", "취소됨", null, "발견됨"], ["매칭 필요"]], [r.error?.code, r.second, await end(v), await t.reasons(v.i)]); say("해제 → 보내기", undefined, "이미 닫힌 차수라 보내지 않음");
    const w = await scene(), q = await race(c => t.press(c, w.x.s, w.b), unlink(w)); same("보내기 → 해제", ["RETRY", ["발주대기", "전송전확인", null, "연결됨"]], [q.error?.code, await end(w)]); same("다시 하면 지금 보내는 중", "BUSY", (await again(unlink(w))).error?.code); say("보내기 → 해제", q.error?.code, "BUSY(저장 자체를 거부)");
    const z = await scene(), e = await race(c => t.press(c, z.x.s, z.b), unlink(z, naive)); same("보내기 → 다시 읽지 않는 해제", ["23514", ["발주대기", "전송전확인", null, "연결됨"]], [e.error?.code, await end(z)]); say("보내기 → 다시 읽지 않는 해제", e.error?.code); ok("MTC01 해제 ↔ 보내기 시작");
  }
  { // 해제 ↔ 클레임 종료
    for (const withdrawn of [true, false]) {
      const name = withdrawn ? "철회" : "취소 완료", closed = withdrawn ? "고객철회됨" : "취소완료", v = await scene(true), r = await race(unlink(v), finish(v, withdrawn)); same(`해제 → ${name}`, [undefined, "매칭필요", [withdrawn ? "매칭필요" : "이행중단", "취소됨", closed, "발견됨"]], [r.error?.code, r.second, await end(v)]); say(`해제 → ${name}`, undefined, withdrawn ? "발주대기로 가지 않고 매칭필요" : "TRN-ORD-34로 끝남");
      const w = await scene(true), q = await race(finish(w, withdrawn), unlink(w)), n = q.error ? (await again(unlink(w))).error?.code : undefined; same(`${name} → 해제`, [withdrawn ? undefined : "RETRY", undefined, withdrawn ? "매칭필요" : "이행중단", withdrawn ? "ORD-35" : "ORD-07", closed, "발견됨"], [q.error?.code, n, (await t.facts(w.i)).state, await t.last(w.i), ...(await end(w)).slice(2)]); say(`${name} → 해제`, q.error?.code, withdrawn ? undefined : "끝난 주문은 그대로 두고 저장");
    }
    // 이행을 먼저 읽어 둔 수집. 상태를 견주는 갱신이 0건이라 되돌아간다
    const v = await scene(true), stale: Run = async c => { await t.guardClaim(c, v.i); await t.close(c, v.key, "CAN-18"); const k = await c.query("UPDATE fulfillment_runs SET state='발주대기',version=version+1 WHERE id=$1 AND state='발주보류'", [v.i.run]); if (!k.rowCount) throw new h.Stopped("RETRY", "상태가 다름"); }, r = await race(unlink(v), stale); same("해제 → 다시 읽지 않는 철회", ["RETRY", "매칭필요", "판매처처리가능"], [r.error?.code, (await end(v))[0], (await end(v))[2]]); same("다시 하면 클레임만 끝남", undefined, (await again(finish(v, true))).error?.code); same("매칭필요 그대로", ["매칭필요", "고객철회됨"], [(await end(v))[0], (await end(v))[2]]); ok("MTC02 해제 ↔ 클레임 종료");
  }
  { // 다시 연결 ↔ 새 취소
    const make = () => setup(async () => { const x = await t.goods(app), l = await t.line(app, x, ["발견됨"]), i = await t.sale(app, l, { waiting: true }); return { x, l, i }; }), arrive = (i: Placed): Run => async c => { await t.guardClaim(c, i); await t.claim(c, i.item); const now = await one(c, "SELECT state FROM fulfillment_runs WHERE id=$1", [i.run]); if (now === "발주대기") await t.move(c, i.run, "ORD-05"); return now; };
    const v = await make(), r = await race(c => t.connect(c, v.l, v.x), arrive(v.i)); same("연결 → 취소", [undefined, "발주대기", "발주보류"], [r.error?.code, r.second, (await t.facts(v.i)).state]); say("연결 → 취소", undefined, "발주보류");
    const w = await make(), q = await race(arrive(w.i), c => t.connect(c, w.l, w.x, 1, true)); h.rejected(q.error, "취소 → 앞서 읽은 연결", { by: "so_order_link_guard", message: "클레임이 열린 주문은 연결해도" }); const n = await again(c => t.connect(c, w.l, w.x)); same("다시 하면 ORD-48", [undefined, "발주보류", "ORD-48"], [n.error?.code, (await t.facts(w.i)).state, await t.last(w.i)]); say("취소 → 앞서 읽은 연결", q.error?.code, "ORD-48로 발주보류"); ok("MTC03 다시 연결 ↔ 새 취소");
  }
  { // 표를 반대 순서로 잡는 쪽과의 엇갈림. 교착은 나지만 어느 쪽이 져도 반쯤 저장되지 않는다
    const cases: [string, (v: Scene) => [Run, Run], boolean][] = [
      ["차수를 먼저 잡는 보내기", v => [c => t.lock(c, "purchase_orders", [v.b]) as Promise<unknown>, async c => { await t.lock(c, "order_items", [v.i.item]); await t.move(c, v.b, "PO-01"); }], false],
      ["차수를 먼저 잡는 클레임 종료", v => [c => t.lock(c, "purchase_orders", [v.b]) as Promise<unknown>, finish(v, true, true)], true],
      ["상품주문만 잠그는 클레임 종료", v => [finish(v, true, true), async () => undefined], true],
      ["상품주문을 먼저 잡고 공급처를 잡는 보내기", v => [c => t.lock(c, "order_items", [v.i.item]) as Promise<unknown>, async c => { await t.lock(c, "suppliers", [v.x.s]); await t.move(c, v.b, "PO-01"); }], false],
    ];
    for (const [name, make, held] of cases) { const v = await scene(held), codes = await crossed(v, ...make(v)); assert.deepEqual([...codes].sort(), ["40P01", undefined], `${name}: ${codes}`); const [state, batch, claim, line] = await end(v), off = !codes[1];
      if (off) same(`${name}: 해제만 저장됨`, ["매칭필요", "취소됨", held ? "판매처처리가능" : null, "발견됨"], [state, batch, claim, line]); else same(`${name}: 해제는 저장되지 않음`, ["발주대기", held ? "차수열림" : "전송전확인", held ? "고객철회됨" : null, "연결됨"], [state, batch, claim, line]); say(name, "40P01", off ? "진 쪽만 처음부터" : "해제를 처음부터"); }
    ok("MTC04 표를 반대 순서로 잡으면 40P01, 한쪽만 온전히 저장됨");
  }
  { // 같은 줄을 두 세션이 함께: 해제 ↔ 연결 변경
    const v = await scene(), y = await setup(() => t.goods(app)), r = await race(unlink(v), c => t.relink(c, v.l, y)); same("해제 → 연결 변경", ["RETRY", "매칭필요", "발견됨"], [r.error?.code, (await t.facts(v.i)).state, (await t.mapped(v.l))[0]]); say("해제 → 연결 변경", r.error?.code, "새로 연결");
    const w = await scene(), z = await setup(() => t.goods(app)), q = await race(c => t.relink(c, w.l, z), unlink(w)); same("연결 변경 → 해제", ["RETRY", ["발주대기", z.s], "연결됨"], [q.error?.code, [(await t.facts(w.i)).state, (await t.facts(w.i)).s], (await t.mapped(w.l))[0]]); say("연결 변경 → 해제", q.error?.code, "새 연결을 해제"); ok("MTC05 같은 줄의 해제 ↔ 연결 변경"); void a;
  }
  process.stdout.write(`두 세션 ${t.total()}건\n`);
} finally { await t.e.close(); }
