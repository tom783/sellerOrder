import assert from "node:assert/strict";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { ground, tools, type Edit } from "./supplier-switch-fixture.ts";
import { linked } from "./order-link-fixture.ts";

// T277-206 시각이나 사건을 거짓으로 적지 않고 정상 문장만 여러 번에 나눠 저장해도 A에 보낸 주문이 B로 옮겨지지 않는지 본다(DB.md §27.6.1). 격리 PG17 전용.
const t = await ground("switchpath"), { db, a, ok, deny, allow } = t, { killed, needed, plant, tally } = tools(t), owner = { actor_type: "owner", actor_id: a.user };
const LEAVE = "so_switch_leave_guard", RUN = "so_run_supplier_guard", LEFT = "so_run_left_sent", SENT = "so_batch_maybe_sent", STRAY = "so_switch_lines_stray", OUT = "so_line_left_out", GONE = "보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음";
const byLeave = { by: LEAVE, message: GONE }, byRun = { by: RUN, message: GONE };
type Shop = Awaited<ReturnType<typeof t.shop>>;
type Upto = "전송중" | "전달실패" | "파일" | "전달됨";
let day = 310;
const step = async () => { await db.query("COMMIT"); await t.begin(); };
const batch = (s: string) => t.open(db, s, t.kst(-(day++), "16:00"));
const beside = async (g: Shop, x: string) => t.order(db, g.s, x, (await t.option(db, g.s)).option);
const line = (s: string, x: string, i: Placed) => insert(db, "po_lines", { seller_id: a.seller, batch_id: x, fulfillment_id: i.run, order_item_id: i.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: "[]", quantity: 1, supplier_id: s });
const endLines = (i: Placed) => db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE fulfillment_id=$1 AND ended_at IS NULL", [i.run]);
/** 줄을 끝내고 배정을 푼다. */
const out = async (i: Placed) => { const x = await t.batchOf(i.item); await endLines(i); if (x) await db.query("SELECT so_release_ended_assignment($1,$2)", [x, i.item]); };
const start = async (x: string) => { await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); };
const fail = (x: string, reason: string | null) => t.move(db, x, "PO-07", "", { reason_code: reason });
async function send(s: string, x: string, upto: Upto) { await start(x); if (upto === "전달됨") await h.delivered(db, await t.sheet(db, s, x)); else if (upto !== "전송중") { await fail(x, "manual_handoff"); if (upto === "파일") await h.download(db, await t.sheet(db, s, x)); } }
const turn46 = (i: Placed, to: string | null, option?: string) => h.switched(db, a, i.run, to, option ? { option } : {});
/** 지금 든 차수에서 빼고 옮긴다. */
const turn = async (i: Placed, g: Shop) => { await out(i); await turn46(i, g.to); };
/** 넣은 주문을 보내고, 줄을 끝내고, 저장을 나눈다. 보내는 중에 빼는 것과 연결되지 않은 주문을 실어 보내는 것은 전에 저장된 자료다(DB.md §31). */
async function sentAndOut(s: string, x: string, i: Placed, upto: Upto = "파일") { await step(); await t.before(() => send(s, x, upto)); await step(); await t.before(() => out(i)); await step(); }

try {
  await t.begin();
  { // 취소로 빠졌다가 철회한 주문. 뺄 때 이미 나갔거나 나가는 중일 수 있던 차수면 봐주지 않는다
    const make = async () => { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), rest = await beside(g, x); await step(); return { g, x, i, rest, sheet: () => t.sheet(db, g.s, x), move: async () => { const v = await t.change(db, t.supplierPlan(g)); t.same("옮김", ["move", g.to], [v.fates[i.item], await t.supplierOf(i)]); }, bare: () => turn46(i, g.to) }; };
    type Made = Awaited<ReturnType<typeof make>>;
    /** 차수의 상태를 보지 않고 TRN-ORD-05와 CAN-02로 뺀다. 보내는 중의 이 저장은 이제 거부되므로(DB.md §31) 그 검사가 없던 때의 자료로 만든다. */
    const pull = (sheet: h.Batch, item: string) => t.before(async () => { const key = await h.claim(db, sheet, item); await h.drop(db, sheet, (await db.query("SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key])).rows[0]); return key; });
    const back = async (sheet: h.Batch, key: string) => { await step(); await h.withdraw(db, sheet, key); await step(); };
    const WHY: Edit = [LEFT, "AND public.so_handoff_removed_by_cancel(", "AND false AND public.so_handoff_removed_by_cancel("], THEN: Edit = [LEFT, "AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at)", ""];
    { const v = await make(); await t.move(db, v.x, "PO-01"); await step(); const sheet = await v.sheet(), key = await h.detect(db, sheet, v.i.item); await t.move(db, v.x, "PO-02"); await t.move(db, v.x, "PO-04", ",frozen_at=clock_timestamp()"); await step(); await h.delivered(db, await v.sheet()); await back(sheet, key); await allow("전송 직전 재확인에서 빠진 뒤 철회(SCN-ORD-04)", v.move); await needed("취소로 뺀 근거", [WHY], v.bare); }
    for (const reason of ["manual_handoff", "post_failed", "link_inactive"]) { const v = await make(); await start(v.x); await fail(v.x, reason); await step(); const sheet = await v.sheet(), key = await h.detect(db, sheet, v.i.item); await back(sheet, key); await allow(`확실한 실패(${reason})에서 빠진 뒤 철회`, v.move); }
    for (const all of [false, true]) { const v = await make(); await send(v.g.s, v.x, "파일"); await step(); const sheet = await v.sheet(), key = await h.detect(db, sheet, v.i.item); if (all) await h.detect(db, sheet, v.rest.item); await step(); await h.notYet(db, sheet); await back(sheet, key); if (!all) { await h.download(db, await v.sheet()); await step(); await h.mark(db, await v.sheet()); await step(); }
      await allow(`"아직 안 전했어요"(${all ? "PO-34" : "PO-33, 남은 주문은 전달됨"}) 뒤 빠지고 철회`, v.move); if (!all) await needed("답한 뒤 빠진 근거", [WHY], v.bare); }
    const bad: [string, (v: Made) => Promise<[h.Batch, string]>][] = [
      ["첫 전송이 전송중일 때 빠지고 전달됨", async v => { await start(v.x); await step(); const sheet = await v.sheet(), key = await pull(sheet, v.i.item); await step(); await h.delivered(db, await v.sheet()); return [sheet, key]; }],
      ["까닭 모르는 전달실패에서 빠짐", async v => { await start(v.x); await fail(v.x, null); await step(); const sheet = await v.sheet(); return [sheet, await t.before(() => h.detect(db, sheet, v.i.item))]; }],
      ["전달된 뒤 빠짐", async v => { await start(v.x); await step(); await t.before(() => t.move(db, v.i.run, "ORD-05")); await h.delivered(db, await v.sheet()); await t.move(db, v.i.run, "ORD-06"); await step(); const sheet = await v.sheet(); return [sheet, await pull(sheet, v.i.item)]; }]];
    for (const [name, run] of bad) { const v = await make(), [sheet, key] = await run(v); await back(sheet, key); await deny(`${name}, 철회 뒤 옮김`, byLeave, v.bare); await killed(`${name}: 뺄 때의 차수를 봄`, [THEN], v.bare); }
    { const v = await make(); await start(v.x); await step(); const sheet = await v.sheet(), key = await pull(sheet, v.i.item); await step(); await fail(v.x, "post_failed"); await back(sheet, key); await allow("전송중에 빠졌지만 그 차수가 확실한 실패로 끝남", v.move); }
    ok("SP01 취소로 빠진 주문은 뺄 때 나갔을 수 없던 차수일 때만 옮김");
  }
  { // 공급처를 다시 정하는 상태에서 실어 보낸 뒤 다른 공급처로 정함
    const FREE: Edit = [RUN, "IF changed AND public.so_run_left_sent(NEW.seller_id,NEW.id) THEN", "IF false THEN"];
    { const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await step(); await t.move(db, i.run, "ORD-35", "", owner); await step(); const x = await batch(g.s); await t.assign(db, g.s, x, i); await sentAndOut(g.s, x, i); const go = (to: string) => () => t.move(db, i.run, "ORD-03", `,supplier_id='${to}'`); await deny("매칭필요인 채 A로 보낸 뒤 03으로 B", byRun, go(g.to)); await killed("매칭필요에서 정함", [FREE], go(g.to)); await allow("같은 공급처로 다시 정함", go(g.s)); await deny("비운 뒤 정함", byRun, async () => { await db.query("UPDATE fulfillment_runs SET supplier_id=NULL WHERE id=$1", [i.run]); await go(g.to)(); }); }
    { const g = await t.shop(), item = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: g.option, ...await linked(db, a.seller, a.source, g.option), quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() }), run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: g.s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }) as string, i = { item, run } as Placed, x = await batch(g.s); await t.assign(db, g.s, x, i); await sentAndOut(g.s, x, i, "전달됨"); const go = () => t.move(db, run, "ORD-01", `,supplier_id='${g.to}'`); await deny("신규인 채 A로 보낸 뒤 01로 B", byRun, go); await killed("신규에서 정함", [FREE], go); }
    { const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await t.move(db, i.run, "ORD-05"); await step(); await t.move(db, i.run, "ORD-36", "", owner); await step(); const x = await batch(g.s); await t.assign(db, g.s, x, i); await step(); await t.before(() => send(g.s, x, "파일")); await step(); const go = async () => { await out(i); await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, g.to]); }; await deny("36 뒤 A로 보내고 빼면서 사건 없이 B", byRun, go); await killed("36 뒤에 정함", [FREE], go); }
    { const g = await t.shop(), v = await t.past(db, g.s, g.option, 1, "전달됨"), i = v.items[0]!; await step(); await t.move(db, i.run, "ORD-16"); await out(i); await step(); const go = () => t.move(db, i.run, "ORD-18", `,supplier_id='${g.to}'`); await allow("품절 뒤 대체 공급처", go); const x = await batch(g.s); await t.assign(db, g.s, x, i); await sentAndOut(g.s, x, i); await deny("공급사불가인 채 A로 다시 보낸 뒤 18로 B", byRun, go); await killed("공급사불가에서 정함", [[RUN, "IF OLD.state='공급사불가' AND", "IF false AND"]], go); }
    { // 검토대기에서 연결을 풀었다가 다시 연결하는 정상 길. 옛 차수는 그 뒤에 다른 주문만 싣고 나갔다
      const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await beside(g, x); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await step(); await t.change(db, t.unlinkPlan(g)); await step(); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await h.delivered(db, await t.sheet(db, g.s, x)); await step(); const go = async () => { await t.move(db, i.run, "ORD-03", `,supplier_id='${g.to}'`); await t.place(db, g.to, t.NEXT, i); }; await allow("35로 푼 뒤 03으로 다른 공급처", go); await needed("35·36의 근거", [[LEFT, "AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e", "AND ((e"]], go); }
    { // 서버가 옮길 주문을 가를 때 묻는 함수. 다른 판매자의 이행은 답하지 않는다
      const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), clean = await t.order(db, g.s, null, g.option); await beside(g, x); await sentAndOut(g.s, x, i); const ask = (run: string) => one(db, "SELECT so_order_left_sent($1)", [run]); t.same("이미 나갔을 수 있는 차수에서 빠졌는지", [true, false], [await ask(i.run), await ask(clean.run)]); await db.query("COMMIT"); await t.begin(db, t.b); t.same("다른 판매자가 물음", false, await ask(i.run)); await db.query("COMMIT"); await db.query("BEGIN; SET LOCAL ROLE sellerorder_app"); t.same("판매자 설정이 없는 세션이 물음", [null, false], [await one(db, "SELECT so_seller_id()"), await ask(i.run)]); await step();
      await deny("거짓을 받고도 옮기면 commit 때 거부", byLeave, () => turn46(i, g.to)); }
    ok("SP02 신규·매칭필요·공급사불가에서도 보낸 주문은 다른 공급처로 정하지 못함");
  }
  { // 같은 transaction에서 새 줄을 사건보다 먼저 넣으면 그 사건은 새 줄이 빠진 근거가 아니다
    const LAST: Edit = [LEFT, "\n      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)", ""];
    const loops: [string, (g: Shop, i: Placed) => Promise<unknown>][] = [["A→B→A", async (g, i) => { await turn46(i, g.to); await turn46(i, g.s); }], ["35→03", async (g, i) => { await t.move(db, i.run, "ORD-35", ",supplier_id=NULL", owner); await t.move(db, i.run, "ORD-03", `,supplier_id='${g.s}'`); }]];
    for (const [name, loop] of loops) { const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await step(); const x = await batch(g.s); await t.assign(db, g.s, x, i); await loop(g, i); await sentAndOut(g.s, x, i, "전송중"); const go = () => turn46(i, g.to); await deny(`한 저장에서 줄을 먼저 넣고 ${name}, 보낸 뒤 옮김`, byLeave, go); await killed(`${name}의 앞 사건을 근거로 삼음`, [LAST], go); }
    { // 따로 저장한 A→B→A 뒤에 만든 줄. 앞선 옮긴 사건은 이 줄보다 먼저다
      const g = await t.shop(), i = await t.order(db, g.s, null, g.option); await step(); await turn46(i, g.to); await step(); await turn46(i, g.s); await step(); const x = await batch(g.s); await t.assign(db, g.s, x, i); await sentAndOut(g.s, x, i, "전송중"); const go = () => turn46(i, g.to); await deny("되돌아온 뒤에 만들어 보낸 줄", byLeave, go); await killed("줄보다 먼저 저장된 사건", [[LEFT, "AND e.recorded_at>l.created_at AND e.transition_id", "AND e.transition_id"]], go); }
    { // 공급처가 같은 연결 변경은 이번 저장에서 만든 새 줄로 풀리지 않는다
      const g = await t.shop(), twin = await t.option(db, g.s), x = await batch(g.s), y = await batch(g.s), i = await t.order(db, g.s, x, g.option); await step(); await turn46(i, g.s, twin.option); await step(); await t.move(db, x, "PO-01"); await step(); await out(i); await step(); const go = async () => { await t.assign(db, g.s, y, i); await out(i); await turn46(i, g.to); }; await deny("이번 저장에서 만들고 끝낸 줄을 근거로 삼음", byLeave, go); await killed("이번 저장의 새 줄", [[LEFT, " AND m.created_at<transaction_timestamp()", ""]], go); }
    { // 떠난 채로 끝난 transaction의 마지막 사건은 근거가 된다. 옛 차수는 그 뒤에 나갔다
      const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), third = await t.partner(db), last = await t.partner(db); await beside(g, x); await step(); await out(i); await turn46(i, g.to); await turn46(i, third); await step(); await send(g.s, x, "전달됨"); await step(); await allow("한 저장에서 A→B→C로 떠난 뒤 또 옮김", () => turn46(i, last)); }
    /** 품절로 돌아온 주문. early는 새 줄을 넣는 때다. */
    const swap = async (early: "품절보다 먼저" | "18보다 먼저" | "18 뒤") => { const g = await t.shop(), third = await t.partner(db), v = await t.past(db, g.s, g.option, 1, "전달됨"), i = v.items[0]!, x = await batch(g.to); await step(); const put = () => t.assign(db, g.to, x, i); await out(i); if (early === "품절보다 먼저") await put(); await t.move(db, i.run, "ORD-16"); if (early !== "품절보다 먼저") await step(); if (early === "18보다 먼저") await put(); await t.move(db, i.run, "ORD-18", `,supplier_id='${g.to}'`); if (early === "18 뒤") await put(); return { g, x, i, go: () => turn46(i, third) }; };
    const OF: Record<string, Edit> = { "품절보다 먼저": [LEFT, " AND b.transaction_id<>e.transaction_id", ""], "18보다 먼저": [LEFT, "b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id", "b.id=e.id"], "18 뒤": [LEFT, "e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at", "e.transition_id='TRN-ORD-18'"] };
    for (const early of ["품절보다 먼저", "18보다 먼저", "18 뒤"] as const) { const v = await swap(early); await sentAndOut(v.g.to, v.x, v.i); await deny(`대체 공급처의 줄을 ${early} 넣고 보낸 뒤 옮김`, byLeave, v.go); await killed(`대체 공급처의 줄(${early})에 18의 예외를 줌`, [OF[early]!], v.go); }
    { const v = await swap("18 뒤"); await step(); await out(v.i); await step(); await allow("대체 공급처에 아직 보내지 않은 주문을 옮김", v.go); }
    ok("SP03 사건과 같은 저장에서 먼저 넣은 줄과 대체 공급처의 줄은 옛 줄로 보지 않음");
  }
  { // 사건이 붙는 때
    const g = await t.shop(), third = await t.partner(db), v = await t.past(db, g.s, g.option, 1, "전달됨"), i = v.items[0]!; await step(); await t.move(db, i.run, "ORD-16"); await out(i); await t.move(db, i.run, "ORD-18", `,supplier_id='${g.to}'`); await step(); const again = () => db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, third]);
    await deny("앞 저장의 18로 또 바꿈", { by: RUN, message: "옮긴 기록" }, again); await killed("18의 같은 transaction", [[RUN, "x.fulfillment_id=NEW.id AND x.transaction_id=pg_current_xact_id()\n   AND (", "x.fulfillment_id=NEW.id\n   AND ("]], again);
    const w = (await t.past(db, g.s, g.option, 1, "전달됨")).items[0]!; await step(); await t.move(db, w.run, "ORD-16"); await out(w); await step(); const twice = async () => { await t.move(db, w.run, "ORD-18", `,supplier_id='${g.to}'`); await t.move(db, w.run, "ORD-05", `,supplier_id='${third}'`); };
    await deny("18 다음 판에서 또 바꿈", { by: RUN, message: "옮긴 기록" }, twice); await killed("18의 판", [[RUN, "AND (x.aggregate_version=NEW.version OR OLD.state='공급사불가' AND x.aggregate_version>NEW.version)", ""]], twice);
    const z = (await t.past(db, g.s, g.option, 1, "전달됨")).items[0]!; await step(); const ahead = async () => { await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [z.run, third]); await t.move(db, z.run, "ORD-16"); await out(z); await t.move(db, z.run, "ORD-18"); };
    await deny("품절로 돌아오기 전에 미리 바꿈", { by: RUN, message: "이미 보낸 이행" }, ahead); await killed("18의 앞 상태", [[RUN, "OLD.state='공급사불가' AND x.aggregate_version>NEW.version", "x.aggregate_version>NEW.version"]], ahead);
    const j = await t.order(db, g.s, null, g.option); await step(); const early = async () => { await db.query("UPDATE fulfillment_runs SET supplier_id=NULL WHERE id=$1", [j.run]); await t.move(db, j.run, "ORD-35", "", owner); }; await deny("공급처를 비운 판과 35의 판이 다름", { by: RUN, message: "옮긴 기록" }, early); await killed("35의 판", [[RUN, "AND NEW.supplier_id IS NULL AND x.aggregate_version=NEW.version", "AND NEW.supplier_id IS NULL"]], early);
    ok("SP04 18·35의 예외는 같은 저장의 그 판에만");
  }
  { // 남은 줄과 배정
    { const g = await t.shop(), twin = await t.option(db, g.s), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await t.move(db, x, "PO-01"); await step(); const go = () => turn46(i, g.s, twin.option); await deny("연결만 바꾸고 줄이 전송전확인에 남음", { message: "옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함" }, go); await killed("남은 줄의 차수 상태", [[STRAY, "p.state NOT IN ('차수열림','검토대기') OR ", ""]], go); }
    { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), j = await t.order(db, g.s, null, g.option); await line(g.s, x, j); await step(); const rule = { by: LEAVE, message: "연결을 푼 주문은 차수에서 빼야 함" }, left = () => t.move(db, j.run, "ORD-35", "", owner), held = async () => { await endLines(i); await t.move(db, i.run, "ORD-35", ",supplier_id=NULL", owner); };
      await deny("35 뒤 배정 없는 줄이 남음", rule, left); await killed("35 뒤의 줄", [[LEAVE, "EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.fulfillment_id=run AND l.ended_at IS NULL)\n    OR ", ""]], left); await deny("35 뒤 배정이 남음", rule, held); await killed("35 뒤의 배정", [[LEAVE, "\n    OR EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=s AND a.fulfillment_id=run)", ""]], held); }
    { // 재확인에서 제외된 주문의 배정이 남은 채 나머지가 모두 취소됨(PO-34)
      const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), k = await beside(g, x); await t.move(db, x, "PO-01"); await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: x, order_item_id: i.item, reason: "재조회 실패", checked_at: new Date() }); await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await fail(x, "manual_handoff"); await step(); const sheet = await t.sheet(db, g.s, x); await h.download(db, sheet); await step(); await h.detect(db, sheet, k.item); await step();
      const answer = () => h.notYet(db, sheet); await deny("34인데 제외된 주문의 배정이 남음", { by: "so_closed_batch_guard", message: "배정이 남은 차수는 취소할 수 없음" }, answer); await allow("배정을 먼저 풀고 34", async () => { await out(i); await answer(); });
      const def = await one(db, "SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgname='handoff_left_empty'") as string; await db.query("SAVEPOINT trig; RESET ROLE"); await db.query("DROP TRIGGER handoff_left_empty ON state_events"); await db.query(def.replace("'TRN-PO-34'::text, ", "")); await t.as("app"); await killed("34의 배정 검사", [], answer); await db.query("ROLLBACK TO SAVEPOINT trig"); }
    ok("SP05 연결 변경·연결 해제·PO-34 뒤에 남은 줄과 배정");
  }
  { // 이미 나갔을 수 있는 차수의 남은 갈래
    { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await start(x); await t.move(db, x, "PO-18"); await step(); const go = () => t.change(db, t.supplierPlan(g), { blind: true }); await deny("판매자발송대기에서 뺌", { by: "so_send_result_guard" }, go); const old = () => t.before(go); await deny("판매자발송대기에서 뺌, 옮기기의 판정", { message: GONE }, old); await killed("판매자발송대기", [[SENT, "'전달실패','취소됨') OR", "'전달실패','취소됨','판매자발송대기') OR"]], old); void i; }
    { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await beside(g, x); await step(); await send(g.s, x, "파일"); await step(); await plant("DELETE FROM asset_order_items WHERE asset_id IN (SELECT asset_id FROM batch_handoff_files WHERE batch_id=$1)", [x]); await step(); const go = async () => { await out(i); await turn46(i, g.to); }; await deny("든 주문을 모르는 파일 판", { message: GONE }, go); await killed("든 주문을 모르는 판", [[SENT, "\n    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)", ""]], go); }
    { // 옮겨 나간 뒤 옛 차수가 다시 보내다 까닭 모르게 실패함. 옮긴 때의 실패는 확실했다
      const g = await t.shop(), third = await t.partner(db), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await beside(g, x); await step(); await send(g.s, x, "전달실패"); await step(); await t.change(db, t.supplierPlan(g)); await step(); await t.move(db, x, "PO-08"); await fail(x, null); await step(); await out(i); await step(); const go = () => turn46(i, third); await allow("옮겨 나간 뒤의 까닭 모르는 실패는 상관없음", go); await needed("떠난 때까지의 실패만 봄", [[SENT, "AND k.recorded_at<=p_at ORDER BY", "ORDER BY"]], go); }
    ok("SP06 판매자발송대기, 든 주문을 모르는 파일 판, 떠난 뒤의 실패");
  }
  { // 보내는 목록에 들지 않은 줄(so_line_left_out)
    const LIST: Edit = [OUT, "p.template_snapshot_id IS NOT NULL", "false"], FORM = "양식 필수 칸 비어 있음";
    /** 재확인에서 제외를 적고 보낸 차수. 제외되지 않은 보류 주문을 실은 것은 전에 저장된 자료다(DB.md §31). listed는 고정한 양식 목록에 든 줄이고, 없으면 목록 없이 제외 기록으로 정한다. */
    const make = async (o: { excluded?: object; listed?: "모두" | "다른 주문만"; forced?: boolean }) => { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), rest = await beside(g, x), key = await one(db, "SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run]); await t.move(db, x, "PO-01"); if (o.excluded) await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: x, order_item_id: i.item, line_id: key, reason: "재조회 실패", checked_at: new Date(), ...o.excluded }); await t.move(db, i.run, "ORD-05"); await t.move(db, x, "PO-02"); await t.before(() => t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()")); await h.delivered(db, await t.sheet(db, g.s, x)); await t.move(db, i.run, "ORD-06");
      // 지금은 양식 칸 제외를 풀 수 없다. 그 전의 자료처럼 심는다
      if (o.forced) { await step(); await plant("UPDATE po_exclusions SET reason=$3,override_by=$2,override_at=clock_timestamp() WHERE batch_id=$1", [x, a.user, FORM]); }
      if (o.listed) { await step(); const snapshot = id(); await plant("INSERT INTO batch_template_snapshots(id,seller_id,batch_id,supplier_id,batch_revision,batch_date) SELECT $2,seller_id,id,supplier_id,mutation_revision,CURRENT_DATE FROM purchase_orders WHERE id=$1", [x, snapshot]); await plant("INSERT INTO batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,order_quantity_text,unit_quantity_text) SELECT seller_id,batch_id,$2,id,order_item_id,'1','1' FROM po_lines WHERE batch_id=$1 AND ($3 OR fulfillment_id=$4)", [x, snapshot, o.listed === "모두", rest.run]); await plant("UPDATE purchase_orders SET template_snapshot_id=$2 WHERE id=$1", [x, snapshot]); }
      await step(); await t.before(() => out(i)); await step(); return () => turn46(i, g.to); };
    const sure = { override_by: a.user, override_at: new Date() };
    { const go = await make({ listed: "다른 주문만" }); await allow("양식 목록에 없던 줄", go); await needed("양식 목록에 없음", [LIST], go); }
    { const go = await make({ excluded: {}, listed: "모두" }); await deny("제외 기록이 있어도 양식 목록에 든 줄", byLeave, go); await killed("양식 목록에 듦", [LIST], go); }
    { const go = await make({ excluded: sure }); await deny("제외를 풀고 보낸 줄", byLeave, go); await killed("풀린 제외", [[OUT, "(x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')", "true"]], go); }
    { const go = await make({ excluded: {}, forced: true }); await allow("양식 칸이 비어 빠진 줄은 옛 자료에서 풀려 있어도 나가지 않음", go); await needed("양식 칸이 빈 제외", [[OUT, " OR x.reason='양식 필수 칸 비어 있음'", ""]], go); }
    { // 자체 출고의 목록이 굳은 뒤에 적은 제외
      const g = await t.shop(db, { from: "self" }), x = await t.open(db, g.s, t.kst(-(day++), "16:00"), { channel_snapshot: "self" }), i = await t.order(db, g.s, x, g.option); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-30", ",frozen_at=clock_timestamp()"); await step(); await deny("굳은 출고 목록에 제외를 더함", {}, () => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: x, order_item_id: i.item, reason: "재조회 실패", checked_at: new Date() })); }
    ok("SP07 보내는 목록에 들지 않은 줄은 양식 목록과 제외 기록으로 정함");
  }
  { // 사건 없이 같은 공급처 안에서 빠진 줄. 차수가 움직이기 전에 끝난 것만 이미 빠진 줄로 본다
    const PROOF: Edit = [LEFT, "CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END", "CASE WHEN l.ended_at<min(b.occurred_at) AND false THEN l.ended_at END"], TIME: Edit = ["so_line_end_time", "NEW.ended_at<(SELECT min(e.occurred_at) FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.batch_id)", "false"], late = { by: "so_line_end_time", message: "그보다 이른 시각으로" };
    for (const upto of ["전송전확인", "전송중", "전달됨"] as const) for (const next of [true, false]) { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await beside(g, x); await step(); await out(i); if (next) await t.assign(db, g.s, await batch(g.s), i); await step(); if (upto === "전송전확인") await t.move(db, x, "PO-01"); else await send(g.s, x, upto); await step();
      const go = () => turn(i, g); await allow(`보내기 전에 빠져 ${next ? "다음 발주에 있음" : "배정이 없음"}, 옛 차수는 ${upto}`, go); await needed(`보내기 전에 끝난 줄(${upto})`, [PROOF], go); }
    for (const upto of ["전송전확인", "전송중"] as const) { // 옛 줄을 끝내지 않고 새 줄을 더한 채 옛 차수가 움직임
      const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option), old = await one(db, "SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run]) as string; await beside(g, x); await step(); const y = await batch(g.s), more = await line(g.s, y, i); await db.query("UPDATE po_assignments SET batch_id=$1,line_id=$2 WHERE order_item_id=$3", [y, more, i.item]); await step(); if (upto === "전송전확인") await t.move(db, x, "PO-01"); else await send(g.s, x, upto); await step();
      const lie = async () => { await db.query("UPDATE po_lines SET ended_at=created_at WHERE id=$1", [old]); }; await deny(`${upto}: 살아 있던 줄을 보내기 전에 끝났다고 적음`, late, lie); await killed(`종료 시각의 규칙(${upto})`, [TIME], async () => { await t.before(lie); if (await one(db, "SELECT so_order_left_sent($1)", [i.run])) throw new Error("이미 나갔을 수 있음으로 봄"); });
      await allow(`${upto}: 첫 사건과 같은 시각은 저장되지만 먼저 끝난 줄은 아님`, async () => { await t.before(() => db.query("UPDATE po_lines SET ended_at=(SELECT min(occurred_at) FROM state_events WHERE batch_id=$2) WHERE id=$1", [old, x])); assert.equal(await one(db, "SELECT so_order_left_sent($1)", [i.run]), true); });
      await t.before(() => db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [old])); await step(); await deny(`${upto}: 두 줄이던 주문을 옮김`, byLeave, () => turn(i, g)); }
    // 남는 한계(DB.md §27.6.1): 재확인하는 차수에서 제외 기록 없이 줄만 끝내면 보내기 전에 빠진 것인지 알 수 없다. 기록을 남기면 옮겨진다
    for (const at of ["전송전확인", "검토대기"] as const) for (const noted of [false, true]) { const g = await t.shop(), x = await batch(g.s), i = await t.order(db, g.s, x, g.option); await beside(g, x); await t.move(db, x, "PO-01"); if (at === "검토대기") await t.move(db, x, "PO-02"); await step(); if (noted) await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: x, order_item_id: i.item, reason: "재조회 실패", checked_at: new Date() }); await out(i); await step();
      if (at === "전송전확인") await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await h.delivered(db, await t.sheet(db, g.s, x)); await step(); const go = () => turn(i, g); if (noted) await allow(`${at}에서 제외 기록을 남기고 뺀 주문`, go); else await deny(`${at}에서 제외 기록 없이 뺀 주문`, byLeave, go); }
    ok("SP08 사건 없이 빠진 주문은 차수가 움직이기 전에 끝난 줄일 때만 옮김");
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-206 나눠 저장하는 길 ${t.total()}건 통과, 변이 ${tally()}가지\n`);
} finally { await t.e.close(); }
