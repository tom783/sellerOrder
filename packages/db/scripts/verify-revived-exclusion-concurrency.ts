import assert from "node:assert/strict";
import type pg from "pg";
import { blocked, outcome } from "./g11-test-env.ts";
import { lineGround } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./revived-exclusion-fixture.ts";
import { templateContext } from "./supplier-template-test.ts";
import * as t from "./template-supplier-fixture.ts";

// T277-359 다시 빼기와 되살리기·차수 확정·연결 해제가 겹치는 두 세션(DB.md §16.3.1). 뒤가 앞을 실제로 기다린 것을 본 뒤 앞을 commit한다. 격리 PG17 전용.
const b = await h.bench("revivedrace"), m = await lineGround("revivedunlink"), { e, root, app: first, run, ok } = b, F = t.required;
type Act = (db: pg.Client) => Promise<unknown>;
try {
  const second = await e.client("sellerorder_app"), pid = async (db: pg.Client) => (await h.one(db, "SELECT pg_backend_pid() p")).p as number, p1 = await pid(first), p2 = await pid(second);
  async function race(x: r.Revived, left: Act, right: Act) { await first.query("BEGIN"); await templateContext(first, x.a); await left(first); const later = outcome(h.tx(second, x.a, () => right(second))); await blocked(e.control, p2, p1); await first.query("COMMIT"); return (await later).error as h.Failure | undefined; }
  const end = async (x: r.Revived) => { const f = await r.fact(root, x.exclusion); return [f.reason, f.override_by !== null, f.last_override_by !== null, await b.state(x.a)]; };
  const ordered = (x: r.Revived, act: Act): Act => async db => { await r.lock(db, x); await act(db); }, again = (x: r.Revived) => ordered(x, db => r.again(db, x)), revive = (x: r.Revived) => ordered(x, db => r.revive(db, x)), freeze = (x: r.Revived) => ordered(x, db => r.freeze(db, x));
  const named = async (o = {}) => { const x = await r.revived(b, o); await run(x.a, db => r.names(db, x.a)); return x; };

  { const x = await r.revived(b); h.rejected(await race(x, again(x), revive(x)), "다시 빼기 → 되살리기", { by: "so_template_exclusion_identity", message: "필수 칸 누락을 강제 포함할 수 없음" }); assert.deepEqual(await end(x), [F, false, true, "차수열림"]);
    const y = await r.revived(b, { active: true }); assert.ifError(await race(y, revive(y), again(y))); assert.deepEqual(await end(y), [F, false, true, "차수열림"]);
    const z = await r.revived(b); await run(z.a, db => r.rewrite(db, z, r.RECHECK)); h.rejected(await race(z, ordered(z, db => r.rewrite(db, z, r.RECHECK, "")), again(z)), "되살리지 않은 줄 → 다시 빼기", { by: "so_template_exclusion_identity", message: "양식 제외 최초 transaction/종류 변경 금지" }); }
  ok("RC01 다시 빼기 ↔ 되살리기. 어느 순서든 빠진 채 끝나고 되살린 기록이 남음");
  { const x = await named(); assert.ifError(await race(x, again(x), freeze(x))); assert.deepEqual(await end(x), [F, false, true, "전송중"]); const snap = (await h.one(root, "SELECT template_snapshot_id s FROM purchase_orders WHERE id=$1", [x.a.batch])).s; assert.deepEqual(await t.saved(root, snap), [x.a.items[1]!.line], "확정한 고정본");
    const y = await named(); h.rejected(await race(y, freeze(y), again(y)), "확정 → 다시 빼기", { by: "so_template_exclusion_guard", message: "칸 근거 필요" }); assert.deepEqual(await end(y), [r.RECHECK, true, false, "전송중"]); }
  ok("RC02 다시 빼기 ↔ 차수 확정. 먼저 빼면 그 줄 없이 확정되고, 먼저 확정하면 빼기가 거부되며 되살린 채 나감");
  { // 순서를 어기고 행부터 고치면 확정과 교착할 수 있다. 어느 쪽이 져도 반쯤 저장되지 않는다.
    const x = await named(); await first.query("BEGIN"); await templateContext(first, x.a); await r.rewrite(first, x); const later = outcome(h.tx(second, x.a, () => freeze(x)(second))); await blocked(e.control, p2, p1);
    const mine = await outcome((async () => { await r.ground(first, x, await t.exception(first, x.a, x.i.item)); await first.query("COMMIT"); })()), theirs = await later; await first.query("ROLLBACK"); assert.deepEqual([mine.error, theirs.error].filter(Boolean).map(v => (v as h.Failure).code), ["40P01"]); assert.deepEqual(await end(x), theirs.error ? [F, false, true, "차수열림"] : [r.RECHECK, true, false, "전송중"]); }
  ok("RC03 서버 순서(공급처 → 상품주문 → 차수)로 먼저 잠그지 않으면 40P01로 한쪽만 실패");

  // RC04 연결 해제
  { const { db, app, a } = m, setup = async <T>(act: () => Promise<T>) => { await m.begin(app); const v = await act(); await app.query("COMMIT"); return v; };
    const scene = () => setup(async () => { const g = await m.goods(app), l = await m.line(app, g), i = await m.sale(app, l), batch = await m.batch(app, g.s, [i]), version = await t.template(app, g.s), line = (await app.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string, who = { ...a, supplier: g.s, batch, items: [{ ...i, line }] } as unknown as h.Batch, exclusion = await t.exclude(app, who, who.items[0]!, batch, { reason: r.RECHECK, line_id: line }), x: r.Revived = { a: who, i: who.items[0]!, exclusion, version }; await r.revive(app, x); return { x, l, i }; });
    /** 해제하는 서버: 되살린 줄은 같은 행의 사유를 "매칭 필요"로 바꾼다. */
    const unlink = (v: Awaited<ReturnType<typeof scene>>): Act => c => m.relink(c, v.l, null, { bend: { locked: () => c.query("UPDATE po_exclusions SET reason='매칭 필요',override_by=NULL,override_at=NULL,checked_at=clock_timestamp() WHERE id=$1 AND override_by IS NOT NULL", [v.x.exclusion]) } });
    const now = async (v: Awaited<ReturnType<typeof scene>>) => { const f = await r.fact(db, v.x.exclusion); return [f.reason, f.override_by, f.last_override_by, (await m.facts(v.i)).state]; };
    const v = await scene(), one = await m.race(again(v.x), unlink(v)); assert.ifError(one.error); assert.deepEqual(await now(v), [F, null, a.user, "매칭필요"]);
    const w = await scene(), two = await m.race(unlink(w), again(w.x)); h.rejected(two.error, "해제 → 다시 빼기", { by: "so_template_exclusion_identity", message: "양식 제외 최초 transaction/종류 변경 금지" }); assert.deepEqual(await now(w), ["매칭 필요", null, a.user, "매칭필요"]); }
  ok("RC04 다시 빼기 ↔ 연결 해제. 먼저 적은 까닭이 남고, 해제가 먼저면 빼기가 거부됨");
} finally { await e.close(); await m.e.close(); }
