import assert from "node:assert/strict";
import type pg from "pg";
import { one, pid, type Placed } from "./dispatch-calendar-fixture.ts";
import { flush } from "./g11-fixture.ts";
import { blocked, outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import { ground } from "./supplier-switch-fixture.ts";

// T277-206 옮기기와 다른 저장의 두 세션 시험(DB.md §27.6). 앞선 쪽의 잠금을 뒤가 실제로 기다린 것을 본 뒤 commit하고, 순서를 바꿔 둘 다 돈다. 격리 PG17 전용.
const t = await ground("switchrace"), { db, app, rival, same, ok, begin, race, kst } = t, NEXT = kst(4, "16:00");
type Run<T = unknown> = (c: pg.Client) => Promise<T>;
const setup = async <T>(run: () => Promise<T>) => { await begin(app); const v = await run(); await app.query("COMMIT"); return v; };
const again = (run: Run) => outcome(setup(() => run(app)));
/** 이 상품주문이 나갈 곳. 끝나지 않은 줄의 공급처와 이행의 공급처, 배정된 차수의 상태 */
const goes = async (i: Placed) => [(await t.lines(i)).map(l => l.s), await t.supplierOf(i), await one(db, "SELECT b.state FROM po_assignments a JOIN purchase_orders b ON b.id=a.batch_id WHERE a.order_item_id=$1", [i.item])];
/** 뒤가 진 까닭과, 다시 했을 때의 결과를 한 줄로 남긴다. */
const say = (name: string, code: string | undefined, next = "") => process.stdout.write(`경합 ${name}: 뒤는 ${code ?? "저장됨"}${next ? `, 다시 하면 ${next}` : ""}\n`);
const scene = () => setup(async () => { const g = await t.shop(app), x = await t.open(app, g.s, NEXT); return { g, x, i: await t.order(app, g.s, x, g.option), switched: (bend = {}) => (c: pg.Client) => t.change(c, t.supplierPlan(g), bend) }; });
/** 설치된 함수를 바꿔 commit해 두고 돌린 뒤 되돌린다. */
async function mutated(name: string, from: string, to: string, run: () => Promise<void>) { const def = await one(db, "SELECT pg_get_functiondef($1::regproc)", [name]) as string; assert.equal(def.split(from).length, 2, from); await db.query(def.replace(from, () => to)); try { await run(); } finally { await db.query(def); } }
/** 잠근 뒤 다시 읽지 않는 서버. DB가 막아야 한다. */
const naive = { blind: true, stale: true };
try {
  { // 보내기
    const v = await scene(), r = await race(v.switched(), c => t.press(c, v.g.s, v.x)); same("옮기기 → 보내기", [undefined, "취소됨", [[v.g.to], v.g.to, "차수열림"]], [r.error?.code, r.second, await goes(v.i)]); say("옮기기 → 보내기", undefined, "이미 닫힌 차수라 보내지 않음");
    const w = await scene(), q = await race(c => t.press(c, w.g.s, w.x), w.switched()); same("보내기 → 옮기기", ["RETRY", [[w.g.s], w.g.s, "전송전확인"]], [q.error?.code, await goes(w.i)]); const n = await again(w.switched()); same("다시 하면 지금 보내는 중", "BUSY", n.error?.code); say("보내기 → 옮기기", q.error?.code, "BUSY(저장 자체를 거부)");
    same("상품의 공급처도 그대로", w.g.s, await one(db, "SELECT default_supplier_id FROM products WHERE id=$1", [w.g.product]));
    const z = await scene(), e = await race(c => t.press(c, z.g.s, z.x), z.switched(naive)); h.rejected(e.error, "보내기 → 다시 읽지 않는 옮기기", { by: "so_switch_leave_guard", message: "보내는 중이거나 파일을 받은 차수" }); same("옛 공급처에만 나감", [[z.g.s], z.g.s, "전송전확인"], await goes(z.i)); say("보내기 → 다시 읽지 않는 옮기기", e.error?.code); ok("옮기기 ↔ 보내기");
  }
  { // 발주 파일 받기: 확실한 전달실패 차수에 다른 상품의 주문이 함께 있다
    const make = () => setup(async () => { const g = await t.shop(app), rest = await t.option(app, g.s), v = await t.past(app, g.s, g.option, 1, "전달실패", "manual_handoff", {}, rest.option); return { g, x: v.x, i: v.items[0]!, rest: v.items[1]!, sheet: await t.sheet(app, g.s, v.x), switched: (bend = {}) => (c: pg.Client) => t.change(c, t.supplierPlan(g), bend) }; });
    const inFile = async (x: string) => (await db.query("SELECT m.order_item_id i FROM batch_handoff_files f JOIN asset_order_items m ON m.asset_id=f.asset_id WHERE f.batch_id=$1 AND f.superseded_at IS NULL", [x])).rows.map(r => r.i as string);
    const v = await make(), r = await race(v.switched(), c => h.download(c, v.sheet)); same("옮기기 → 파일 받기", [undefined, [v.rest.item], [[v.g.to], v.g.to, "차수열림"]], [r.error?.code, await inFile(v.x), await goes(v.i)]); say("옮기기 → 파일 받기", undefined, "파일에는 남은 주문만 들어 있음");
    const w = await make(), q = await race(c => h.download(c, w.sheet), w.switched()); same("파일 받기 → 옮기기", ["RETRY", [[w.g.s], w.g.s, "전달실패"]], [q.error?.code, await goes(w.i)]); same("다시 하면 이 주문은 두고 저장", undefined, (await again(w.switched())).error?.code); same("파일에 든 주문은 옛 공급처에 남음", [[w.g.s], w.g.s, "전달실패"], await goes(w.i)); same("상품의 공급처는 바뀜", w.g.to, await one(db, "SELECT default_supplier_id FROM products WHERE id=$1", [w.g.product])); say("파일 받기 → 옮기기", q.error?.code, "저장됨(파일에 든 주문은 둠)");
    const z = await make(), e = await race(c => h.download(c, z.sheet), z.switched(naive)); h.rejected(e.error, "파일 받기 → 다시 읽지 않는 옮기기", { by: "so_switch_leave_guard", message: "보내는 중이거나 파일을 받은 차수" }); same("옛 공급처에만", [[z.g.s], z.g.s, "전달실패"], await goes(z.i)); say("파일 받기 → 다시 읽지 않는 옮기기", e.error?.code); ok("옮기기 ↔ 발주 파일 받기");
  }
  { // 보류 해제: 배정 없는 보류 주문을 다음 발주에 싣는다
    const make = async () => { const v = await scene(), held = await setup(async () => { const k = await t.order(app, v.g.s, null, v.g.option); await t.move(app, k.run, "ORD-05"); return k; }); return { ...v, held }; };
    const resume = (i: Placed, stale = false): Run => async c => {
      const s = await t.supplierOf(i, c) as string; await t.lock(c, "suppliers", [s]); await t.lock(c, "order_items", [i.item]); if (!stale && await t.supplierOf(i, c) !== s) throw new h.Stopped("RETRY", "잠근 뒤 공급처가 다름");
      await t.move(c, i.run, "ORD-06"); return t.place(c, s, await one(c, "SELECT so_order_dispatch_at(so_seller_id(),$1,NULL,clock_timestamp(),clock_timestamp())::text", [s]) as string, i); };
    const v = await make(), r = await race(v.switched(), resume(v.held)); same("옮기기 → 보류 해제", ["RETRY", [[], v.g.to, null]], [r.error?.code, await goes(v.held)]); same("다시 하면 새 공급처의 다음 발주에", undefined, (await again(resume(v.held))).error?.code); same("새 공급처에만", [[v.g.to], v.g.to, "차수열림"], await goes(v.held)); say("옮기기 → 보류 해제", r.error?.code, "새 공급처의 발주에 실림");
    const w = await make(), q = await race(resume(w.held), w.switched()); same("보류 해제 → 옮기기", ["RETRY", [[w.g.s], w.g.s, "차수열림"]], [q.error?.code, await goes(w.held)]); same("다시 하면 함께 옮김", undefined, (await again(w.switched())).error?.code); same("두 주문 모두 새 공급처에만", [[[w.g.to], w.g.to, "차수열림"], [[w.g.to], w.g.to, "차수열림"]], [await goes(w.held), await goes(w.i)]); say("보류 해제 → 옮기기", q.error?.code, "저장됨(함께 옮김)");
    const z = await make(), e = await race(z.switched(), resume(z.held, true)); h.rejected(e.error, "옮기기 → 다시 읽지 않는 보류 해제", { by: "so_line_supplier_guard" }); same("옛 공급처의 발주에 실리지 않음", [[], z.g.to, null], await goes(z.held)); say("옮기기 → 다시 읽지 않는 보류 해제", e.error?.code); ok("옮기기 ↔ 보류 해제");
  }
  { // 대체 공급처 지정: 품절로 돌아온 주문
    const make = () => setup(async () => { const g = await t.shop(app), v = await t.past(app, g.s, g.option, 1, "전달됨"), i = v.items[0]!, third = await t.partner(app); await t.move(app, i.run, "ORD-16"); return { g, x: v.x, i, third, switched: (c: pg.Client) => t.change(c, t.supplierPlan(g)) }; });
    const choose = (v: Awaited<ReturnType<typeof make>>): Run => async c => { await t.lock(c, "suppliers", [v.g.s, v.third].sort()); await t.lock(c, "order_items", [v.i.item]); await t.lock(c, "purchase_orders", [v.x]); await t.release(c, v.x, v.i.item); await t.move(c, v.i.run, "ORD-18", `,supplier_id='${v.third}'`); await t.place(c, v.third, NEXT, v.i); };
    const v = await make(), r = await race(v.switched, choose(v)); same("옮기기 → 대체 공급처 지정", [undefined, [[v.third], v.third, "차수열림"]], [r.error?.code, await goes(v.i)]); say("옮기기 → 대체 공급처 지정", undefined);
    const w = await make(), q = await race(choose(w), w.switched), n = q.error ? (await again(w.switched)).error?.code : undefined; same("대체 공급처 지정 → 옮기기", ["RETRY", undefined, [[w.third], w.third, "차수열림"]], [q.error?.code, n, await goes(w.i)]); say("대체 공급처 지정 → 옮기기", q.error?.code, "저장됨(고른 공급처는 둠)"); ok("옮기기 ↔ 대체 공급처 지정");
  }
  { // 같은 상품의 공급처를 두 세션이 함께 바꿈
    const v = await scene(), third = await setup(() => t.partner(app)), other: Run = c => t.change(c, t.supplierPlan(v.g, third)), r = await race(v.switched(), other); same("옮기기 → 옮기기", ["RETRY", [[v.g.to], v.g.to, "차수열림"]], [r.error?.code, await goes(v.i)]); same("다시 하면 지금 공급처에서 옮김", undefined, (await again(c => t.change(c, t.supplierPlan(v.g, third, v.g.to)))).error?.code); same("마지막 공급처에만", [[third], third, "차수열림"], await goes(v.i)); say("옮기기 → 옮기기", r.error?.code, "마지막 공급처로 옮겨짐");
    const w = await scene(), last = await setup(() => t.partner(app)), e = await race(w.switched(), c => t.change(c, t.supplierPlan(w.g, last), naive)); same("다시 읽지 않아도 줄은 하나", [undefined, [[last], last, "차수열림"]], [e.error?.code, await goes(w.i)]); ok("옮기기 ↔ 옮기기");
  }
  { // 여러 상품을 거꾸로 바꾸는 두 저장: 잠금 함수가 늘 같은 순서로 잠가 이 둘 사이에는 교착이 없다
    const v = await scene(), back = await setup(async () => { const o = await t.option(app, v.g.to), x = await t.open(app, v.g.to, kst(5, "16:00")); return { ...o, i: await t.order(app, v.g.to, x, o.option) }; }), r = await race(v.switched(), c => t.change(c, t.supplierPlan({ s: v.g.to, to: v.g.s, option: back.option, product: back.product }))); same("서로 맞바꾸는 두 저장", [undefined, [v.g.to], [v.g.s]], [r.error?.code, ...(await Promise.all([v.i, back.i].map(async i => (await t.lines(i)).map(l => l.s))))]); ok("공급처를 맞바꾸는 두 저장");
  }
  { // 옮긴 적 있는 주문을 다시 옮기거나 일정 저장으로 옮김. commit 때 외래 키 검사가 끝난 줄이 든 옛 차수의 공급처까지 잠그므로 처음에 함께 잠가야 한다. 확정한 차수(18)도 같다
    /** 지금 공급처는 g.to, 옛 공급처는 g.s. 다른 저장은 옛 공급처를 잠근 채 지금 공급처를 기다린다. */
    const cross = async (act: "옮기기" | "일정 저장", narrow: boolean, by18 = false) => {
      const { g, third } = await setup(async () => { const g = await t.shop(app); if (!by18) await t.order(app, g.s, await t.open(app, g.s, NEXT), g.option); return { g, third: await t.partner(app) }; }); if (!by18) await setup(() => t.change(app, t.supplierPlan(g)));
      else { const v = await setup(() => t.past(app, g.s, g.option, 1, "전달됨")), i = v.items[0]!; await setup(async () => { await t.move(app, i.run, "ORD-16"); await t.release(app, v.x, i.item); await t.move(app, i.run, "ORD-18", `,supplier_id='${g.to}'`); await t.place(app, g.to, NEXT, i); await app.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, g.to]); }); }
      await begin(app); await begin(rival); const mine = await pid(app), theirs = await pid(rival); let late: ReturnType<typeof outcome> | undefined;
      const save = async () => { if (act === "옮기기") await t.change(app, t.supplierPlan(g, third, g.to), { narrow, locked: other }); else await t.save(app, g.to, async () => { await other(); await t.rest(app, g.to, 4); }, { narrow }); await app.query("COMMIT"); };
      /** 이쪽이 처음 잠근 뒤에 다른 저장이 들어온다. */
      const other = async () => { late = outcome((async () => { await t.lock(rival, "suppliers", [g.s]); await t.lock(rival, "suppliers", [g.to]); await rival.query("COMMIT"); })()); await blocked(t.e.control, theirs, mine); };
      try { const r = await outcome(save()); if (r.error) await app.query("ROLLBACK"); const o = await late!; return [r, o].flatMap(v => v.error ? [v.error.code ?? v.error.message] : []); } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); } };
    for (const by18 of [false, true]) for (const act of ["옮기기", "일정 저장"] as const) { const name = `${by18 ? "18로 " : ""}옮긴 적 있는 주문의 ${act}`; same(`${name}: 옛 공급처까지 먼저 잠그면 둘 다 저장됨`, [], await cross(act, false, by18)); same(`${name}: 옛 공급처를 빠뜨리면 한쪽이 교착`, ["40P01"], await cross(act, true, by18)); process.stdout.write(`경합 ${name}, 옛 공급처를 빠뜨림: 교착(40P01)\n`); }
    ok("옮긴 적 있는 주문은 끝난 줄의 공급처까지 먼저 잠가야 교착하지 않음");
  }
  { // ㉔ 옮긴 주문과 TRN-ORD-18로 옮긴 주문을 나중에 고침. 끝난 줄의 옛 차수까지 번호가 오르지만 옛 공급처를 잠그지 않는다
    const make = async (kind: string) => {
      const base = await setup(async () => { const g = await t.shop(app), rest = await t.option(app, g.s), v = await t.past(app, g.s, g.option, 1, kind === "옮긴" ? "전달실패" : "전달됨", "manual_handoff", {}, rest.option); return { g, v, i: v.items[0]! }; }), { g, v, i } = base;
      return setup(async () => { if (kind === "옮긴") await t.change(app, t.supplierPlan(g)); else { await t.move(app, i.run, "ORD-16"); await t.release(app, v.x, i.item); await t.move(app, i.run, "ORD-18", `,supplier_id='${g.to}'`); await t.place(app, g.to, NEXT, i); } return { s: g.s, x: v.x, i }; }); };
    /** 한쪽은 옛 공급처를 잠근 뒤 옛 차수를, 한쪽은 주문을 고치며 옛 차수를 잠근다. */
    const cross = async (kind: string, first: "공급처" | "주문") => {
      const v = await make(kind); await begin(app); await begin(rival); const p1 = await pid(app), p2 = await pid(rival), edit = () => rival.query("UPDATE order_items SET quantity=quantity+1 WHERE id=$1", [v.i.item]);
      try {
        let late: ReturnType<typeof outcome> | undefined;
        if (first === "주문") { await edit(); late = outcome((async () => { await t.lock(app, "suppliers", [v.s]); await t.lock(app, "purchase_orders", [v.x]); await app.query("COMMIT"); })()); await blocked(t.e.control, p1, p2); const mine = await outcome(rival.query("COMMIT")); return [mine.error?.code, (await late).error?.code].filter(Boolean); }
        await t.lock(app, "suppliers", [v.s]); let done = false; const write = outcome(edit()).then(r => { done = true; return r; });
        // 고치기가 끝났거나 공급처를 기다리기 시작한 뒤에 옛 차수를 잠근다
        for (let n = 0; !done && n < 200; n++) { if ((await one(t.e.control, "SELECT cardinality(pg_blocking_pids($1))", [p2]) as number) > 0) break; await new Promise(r => setTimeout(r, 10)); }
        late = outcome((async () => { await t.lock(app, "purchase_orders", [v.x]); await app.query("COMMIT"); })()); if (done) await blocked(t.e.control, p1, p2); const w = await write; const mine = w.error ? w : await outcome((async () => { await rival.query("COMMIT"); })()); return [mine.error?.code, (await late).error?.code].filter(Boolean);
      } finally { await app.query("ROLLBACK"); await rival.query("ROLLBACK"); } };
    for (const kind of ["옮긴", "18로 옮긴"]) for (const first of ["공급처", "주문"] as const) same(`㉔ ${kind} 주문을 고침, ${first} 먼저`, [], await cross(kind, first));
    await mutated("so_template_binding_guard", "IF NEW.frozen_at IS NULL OR (TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL) THEN RETURN NEW; END IF;", "IF NEW.frozen_at IS NULL THEN RETURN NEW; END IF;", async () => { for (const kind of ["옮긴", "18로 옮긴"]) same(`변이 확정한 차수도 공급처를 잠금: ${kind} 주문에서 교착`, ["40P01"], await cross(kind, "공급처")); });
    process.stdout.write("변이 확정한 차수의 공급처 잠금: 교착(40P01)\n"); ok("㉔ 옮긴 주문을 나중에 고쳐도 교착 없음");
  }
  { // 줄 끝내기와 보내기 시작(TRN-PO-01). 종료 시각의 검사는 차수를 잠근 뒤에 사건을 읽어야 한다. 그래야 so_run_left_sent가 "첫 사건보다 먼저 끝난 줄"을 믿을 수 있다
    const EARLY = { by: "so_line_end_time", message: "보내기를 시작한 차수의 발주 줄은 그보다 이른 시각으로 끝낼 수 없음" }, stamp = (c: pg.Client) => one(c, "SELECT clock_timestamp()::text") as Promise<string>;
    /** 옮길 주문 하나와 그 차수에 남을 다른 상품의 주문 */
    const make = () => setup(async () => { const g = await t.shop(app), v = await t.past(app, g.s, g.option, 1, "차수열림", null, {}, (await t.option(app, g.s)).option); return { g, x: v.x, i: v.items[0]! }; });
    type Scene = Awaited<ReturnType<typeof make>>;
    const start = (v: Scene): Run => async c => { await t.lock(c, "purchase_orders", [v.x]); await t.move(c, v.x, "PO-01", "", { occurred_at: await stamp(c) }); };
    /** at이 없으면 서버 규칙대로 차수를 잠근 뒤 시각을 읽는다. 있으면 잠그지 않고 그 시각으로 끝낸다. */
    const finish = (v: Scene, at?: string): Run => async c => { if (!at) { await t.lock(c, "order_items", [v.i.item]); await t.lock(c, "purchase_orders", [v.x]); } await c.query("UPDATE po_lines SET ended_at=$2 WHERE fulfillment_id=$1 AND ended_at IS NULL", [v.i.run, at ?? await stamp(c)]); await c.query("SELECT so_release_ended_assignment($1,$2)", [v.x, v.i.item]); };
    const left = (v: Scene) => setup(() => one(app, "SELECT so_order_left_sent($1)", [v.i.run])) as Promise<boolean>, ended = (v: Scene) => one(db, "SELECT l.ended_at<min(e.occurred_at) FROM po_lines l JOIN state_events e ON e.batch_id=l.batch_id WHERE l.fulfillment_id=$1 GROUP BY l.ended_at", [v.i.run]) as Promise<boolean | null>;
    /** 보내기가 차수를 잡고 있는 동안, 그보다 먼저 읽은 시각으로 줄을 끝낸다. */
    const late = async () => { const v = await make(), at = await stamp(db), r = await race(start(v), finish(v, at)); return { v, error: r.error }; };
    const v = await late(); h.rejected(v.error, "보내기 시작 → 먼저 읽은 시각으로 줄 끝내기", EARLY); same("거부된 줄은 옛 차수에 그대로", [[v.v.g.s], v.v.g.s, "전송전확인"], await goes(v.v.i)); same("잠근 뒤의 시각으로 다시 하면 저장되고 이미 나갔을 수 있음", [undefined, true], [(await again(finish(v.v))).error?.code, await left(v.v)]); say("보내기 시작 → 먼저 읽은 시각으로 줄 끝내기", v.error?.code, "저장됨(이미 나갔을 수 있음)");
    const w = await make(), q = await race(finish(w), start(w)); same("줄 끝내기 → 보내기 시작: 둘 다 저장되고 나가지 않은 주문", [undefined, "전송전확인", true, false], [q.error?.code, await t.state(w.x), await ended(w), await left(w)]); same("이어서 46으로 옮김", undefined, (await again(c => t.change(c, t.supplierPlan(w.g)))).error?.code); same("새 공급처에만", [[[w.g.to], w.g.to, "차수열림"], "TRN-ORD-46"], [await goes(w.i), `TRN-${(await t.events(w.i.run)).at(-1)}`]); say("줄 끝내기 → 보내기 시작", q.error?.code, "46으로 옮겨짐");
    // 차수는 세 번 잠긴다: po_line_freeze와 po_line_left_unsent(둘 다 BEFORE, FOR SHARE), z_mutation_lock. 검사가 셋보다 먼저 돌 때만 틀린 시각이 저장된다
    const first = async (run: () => Promise<void>) => { await db.query("ALTER TRIGGER zz_po_line_end_time ON po_lines RENAME TO y_po_line_end_time"); try { await run(); } finally { await db.query("ALTER TRIGGER y_po_line_end_time ON po_lines RENAME TO zz_po_line_end_time"); } }, unshared = (run: () => Promise<void>) => mutated("so_freeze_guard", " FOR SHARE", "", () => mutated("so_line_left_unsent", " FOR SHARE", "", run));
    await first(async () => h.rejected((await late()).error, "검사가 z_mutation_lock보다 먼저: po_line_freeze가 기다리게 함", EARLY)); await unshared(async () => h.rejected((await late()).error, "BEFORE의 둘이 잠그지 않음: z_mutation_lock이 기다리게 함", EARLY));
    await unshared(() => first(async () => { const r = await late(); same("변이 검사가 차수 잠금보다 먼저: 틀린 시각이 저장되고 나가지 않은 주문으로 보임", [undefined, true, false], [r.error?.code, await ended(r.v), await left(r.v)]); })); process.stdout.write("변이 종료 시각의 검사를 차수 잠금보다 먼저: 저장됨\n"); ok("줄 끝내기 ↔ 보내기 시작");
  }
  await db.query("BEGIN"); await flush(db); await db.query("ROLLBACK"); process.stdout.write(`T277-206 경합 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
