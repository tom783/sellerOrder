import assert from "node:assert/strict";
import type { Placed } from "./dispatch-calendar-fixture.ts";
import { flush, id, insert } from "./g11-fixture.ts";
import { lineGround, type Goods, type Line } from "./mapping-line-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { bought, register } from "./quantity-multiplier-fixture.ts";
import { tools } from "./supplier-switch-fixture.ts";

// T277-174 상품 연결을 바꾸거나 해제할 때의 전이(DB.md §34). TRN-MAP-08·09, TRN-ORD-48, TRN-RET-27과 옮기고 두는 주문. 격리 PG17 전용.
const t = await lineGround("mapping"), { db, a, ok, same, deny, allow, step, owner } = t, { killed, needed, plant, tally } = tools(t);
const LINK = "so_order_link_guard", LINE = "so_listing_link_guard", LEFT = "so_line_left_order", ORDER = "so_left_order_guard", BACK = "so_unsent_return_guard", SHIPPED = "so_supplier_may_have_shipped";
const WHOLE: [string, string, string] = [LINE, "IF public.so_line_turned(s,rows) AND public.so_line_left_order(s,rows,NULL) THEN", "IF false THEN"], SINGLE: [string, string, string] = [ORDER, "IF public.so_line_turned(s,rows) AND public.so_line_left_order(s,rows,item) THEN", "IF false THEN"];
const stays = { by: LINE, message: "보내지 않은 주문이 남음" };
/** 모두 당겼으면 주문 하나만 보는 trigger가 막는다. 하나만 당겼으면 남은 줄 검사가 먼저 막을 수 있다. */
const pulled = (names: string) => ({ ...(names === "ALL" ? { by: ORDER } : {}), message: "보내지 않은 주문이 남음" });
/** 검사를 먼저 당긴 뒤 이어서 저장한다. */
const pull = async (names: string) => { await db.query(`SET CONSTRAINTS ${names} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); };
const both = async () => { const x = await t.goods(), y = await t.goods(); return { x, y }; };
const each = async (...items: Placed[]) => { const out = []; for (const i of items) out.push(await t.facts(i)); return out; };
const states = async (...items: Placed[]) => { const out: string[] = []; for (const i of items) out.push((await t.facts(i)).state); return out; };
/** 보내고 정한 답까지 받은 주문. */
async function answered(l: Line, s: string, ...names: string[]) { const i = await t.sale(db, l, { supplier: s }), x = await t.batch(db, s, [i], "전달됨"); await step(); for (const n of names) await t.move(db, i.run, n); await step(); return { i, x }; }
/** 품절로 답한 주문에 다른 공급처를 고른다(TRN-ORD-18). 옛 줄은 끝내고 새 공급처의 다음 발주에 싣는다. */
async function replace(i: Placed, x: string, to: string) { await t.release(db, x, i.item); await t.move(db, i.run, "ORD-18", `,supplier_id='${to}'`); return t.place(db, to, t.kst(4, "16:00"), i); }
async function substituted(l: Line, to: string) { const { i, x } = await answered(l, l.goods.s, "ORD-16"), y = await replace(i, x, to); await step(); return { i, x, y }; }
/** 지금 연결로 주문서 링크에서 산 접수. 등록은 돌려준 함수로 나중에 한다. 그때는 살 때의 연결을 따른다(§16.5). */
async function boughtNow(l: Line) {
  const who = { ...a, option: l.goods.option } as unknown as Parameters<typeof bought>[1], was = { ...l }; await db.query("COMMIT; BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); const form = await bought(db, who, [{ rule: { listing_id: l.rows[0]!, mapping_rule_id: l.rule }, quantity: 1 }]); await step();
  return async () => { const { items } = await register(db, who, form, [{ unit: "listing", quantity: 1, option: was.goods.option, rule: { listing_id: was.rows[0]!, mapping_rule_id: was.rule } }]), run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: items[0], supplier_id: was.goods.s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await t.move(db, run, "ORD-01"); return { item: items[0]!, run } as Placed; };
}

try {
  await t.begin();
  for (const [n, domain, from, to] of [["TRN-MAP-08", "listing", "연결됨", "연결됨"], ["TRN-MAP-09", "listing", "재확인필요", "발견됨"], ["TRN-ORD-48", "fulfillment", "매칭필요", "발주보류"], ["TRN-RET-27", "return", "접수감지", "판매처처리대기"]] as const) {
    const r = (await db.query("SELECT domain,from_state,to_state FROM so_transition_rules() WHERE transition_id=$1", [n])).rows; same(n, [{ domain, from_state: from, to_state: to }], r); }
  ok("MT01 더한 전이 넷이 전이표와 같음");

  { // SCN-MAP-06: 발견됨·재확인필요·연결됨이 섞인 줄을 다른 상품에 연결
    const { x, y } = await both(), self = await t.goods(db, "self"), l = await t.line(db, x, ["연결됨", "발견됨", "재확인필요"], 2);
    const old = await t.rule(db, id(), l.rows[1]!, x.option, 3); await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [old]);
    const follow: Placed[] = []; for (let n = 0; n < 4; n++) follow.push(await t.sale(db, l)); const before = await t.sale(db, l, {}); await db.query("UPDATE order_items SET listing_id=$2,mapping_rule_id=$3 WHERE id=$1", [before.item, l.rows[1], old]);
    const open = await t.batch(db, x.s, [follow[0]!, follow[1]!]), waits = [await t.sale(db, l, { waiting: true }), await t.sale(db, l, { waiting: true })], sent = await answered(l, x.s), direct = await t.sale(db, l, { unit: "sale_option" });
    const third = await t.partner(db), chosen = await substituted(l, third), listed = await t.sale(db, l, { supplier: self.s }); await t.batch(db, self.s, [listed], "차수열림", { channel_snapshot: "self" }).then(async b => { await t.move(db, b, "PO-01"); await t.move(db, b, "PO-30", ",frozen_at=clock_timestamp()"); });
    await step(); const kept = await each(sent.i, direct, listed); await db.query("SAVEPOINT cancel");
    const r = await t.relink(db, l, y); await flush(db); const live = r.line.rule;
    same("줄 전체가 연결됨", ["연결됨", "연결됨", "연결됨"], await t.mapped(l)); same("옮긴 주문", 6, r.moved); same("기다리던 주문도 Y로", ["ORD-03", "ORD-03"], Object.values(r.adopted));
    for (const i of [...follow, before, chosen.i, ...waits]) same("Y의 공급처와 새 연결", { state: "발주대기", s: y.s, o: y.option, r: live }, await t.facts(i)); same("비운 차수", ["취소됨", "취소됨"], [await t.state(open), await t.state(chosen.y)]);
    same("발주한 주문, 바로 고른 주문, 출고할 목록의 주문은 그대로", kept, await each(sent.i, direct, listed)); same("전 배수로 남아 있던 주문도 새 배수", 1, await t.multiplier(before));
    await db.query("ROLLBACK TO SAVEPOINT cancel"); same("취소하면 그대로", ["연결됨", "발견됨", "재확인필요"], await t.mapped(l)); same("취소하면 주문도 그대로", { state: "발주대기", s: x.s, o: x.option, r: l.rule }, await t.facts(follow[0]!));
    ok("MT02 SCN-MAP-06 섞인 줄을 다른 상품에 연결하면 줄 전체와 보내지 않은 주문이 따라가고 나머지는 그대로");
  }
  { // 연결을 바꾸는 저장의 거부
    const { x, y } = await both(), l = await t.line(db, x, ["연결됨"], 2), i = await t.sale(db, l), wait = await t.sale(db, l, { waiting: true }), mixed = await t.line(db, x, ["연결됨", "재확인필요"], 2), j = await t.sale(db, mixed); await step(); void wait;
    const system = () => t.relink(db, l, y, { twist: { actor: { actor_type: "system", actor_id: null } } }); await deny("시스템이 연결을 바꿈", { by: LINE, message: "판매자만 가능" }, system); await killed("연결을 바꾸는 행위자", [[LINE, "IF NEW.transition_id<>'TRN-MAP-06' AND NEW.actor_type<>'owner' THEN", "IF false THEN"]], system);
    const bare = () => t.move(db, l.rows[0]!, "MAP-08", "", owner); await deny("새 연결 없이 MAP-08", { by: LINE, message: "새 연결이 함께 필요" }, bare); await killed("새 연결", [[LINE, "IF (live.created_at>=transaction_timestamp()) IS NOT TRUE THEN", "IF false THEN"]], bare);
    const only = () => t.turnLine(db, l, x, 3, {}); await deny("재확인필요가 없는 줄의 배수만 바꿈", { by: LINE, message: "수량 배수만 바꾸려면" }, only); await killed("배수만 바꾸기", [[LINE, "IF live.sale_option_id=ALL(public.so_line_was(s,rows)) AND NOT", "IF false AND NOT"]], only);
    await allow("재확인필요가 섞인 줄은 배수를 고쳐 확인", () => t.turnLine(db, mixed, x, 3, {})); same("그 줄의 주문은 그대로", l.goods.option, (await t.facts(j)).o);
    const left = () => t.turnLine(db, l, y, 1, {}), rule = stays;
    await deny("주문을 두고 연결만 바꿈", rule, left); await killed("남은 주문", [WHOLE], left); const unlinkOnly = () => t.turnLine(db, l, null, 1, {}); await deny("주문을 두고 해제", rule, unlinkOnly);
    await deny("다른 상품으로 확인하면서 주문을 둠(TRN-MAP-06)", rule, async () => { await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [mixed.rule]); await t.rule(db, mixed.key, mixed.rows[0]!, y.option); await t.move(db, mixed.rows[1]!, "MAP-06", "", owner); });
    // 전 배수로 남은 주문(R467)
    const n = await t.line(db, x, ["재확인필요"], 2), two = await t.sale(db, n); await step(); const three = await t.confirm(db, n, 3); await step(); same("전 배수 그대로", [2, n.rule], [await t.multiplier(two), (await t.facts(two)).r]); const fresh = await t.sale(db, three.line); await step();
    for (const [to, state] of [[y, "발주대기"], [null, "매칭필요"]] as [Goods | null, string][]) { await db.query("SAVEPOINT m"); const r = await t.relink(db, three.line, to); await flush(db); same("전 배수 주문도 함께", [2, state, state, to?.option ?? null], [r.moved, ...await states(two, fresh), (await t.facts(two)).o]); await db.query("ROLLBACK TO SAVEPOINT m"); }
    await deny("전 배수 주문만 옛 상품에 남음", rule, () => t.relink(db, three.line, y, { twist: { after: () => t.point(db, [two.item], three.line, x.option, n.rule) } }));
    // 지금 규칙을 따르는 주문만 옮기고 전 배수 주문을 빠뜨린 저장
    const missed = async () => { const made = (await t.turnLine(db, three.line, y, 1, {}))!; await t.point(db, [fresh.item], three.line, y.option, made); await h.switched(db, a, fresh.run, y.s, { event: { reason_code: "supplier_changed" } }); }; await deny("전 배수 주문을 빠뜨림", rule, missed); await killed("전 배수 주문", [WHOLE], missed);
    // 먼저 당긴 뒤 되돌리기
    for (const c of ["listing_link_event", "ALL"]) { await deny(`${c}를 당긴 뒤 주문을 옛 상품으로`, pulled(c), async () => { await t.relink(db, l, y); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await t.point(db, [i.item], l, x.option, l.rule); });
      await deny(`${c}를 당긴 뒤 새 연결을 퇴역시킴`, { by: LINE, message: "새 연결이 함께 필요" }, async () => { const r = await t.relink(db, l, y); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [r.line.rule]); }); }
    await deny("상태보다 먼저 적은 사건", {}, async () => { const v = await db.query("SELECT version::int v FROM sales_listings WHERE id=$1", [l.rows[0]]); await t.event(db, l.rows[0]!, "MAP-08", v.rows[0].v + 1, owner); await db.query("SET CONSTRAINTS ALL IMMEDIATE"); });
    // 보내는 중이면 저장 전체를 받지 않는다(R321)
    for (const upto of ["전송전확인", "전송중"] as const) { const k = await t.line(db, x), b = await t.sale(db, k), free = await t.sale(db, k); await t.batch(db, x.s, [b], upto); await step(); for (const to of [y, null]) { await deny(`${upto}: 서버는 BUSY`, { code: "BUSY" }, () => t.relink(db, k, to)); await deny(`${upto}: 보내는 중인 주문만 두고 저장`, rule, async () => { await t.turnLine(db, k, to, 1, {}); await t.point(db, [free.item], k, to?.option ?? null, to ? (await db.query("SELECT id FROM mapping_rules WHERE listing_id=$1 AND retired_at IS NULL", [k.rows[0]])).rows[0].id : null); }); } }
    ok("MT03 연결 변경의 거부: 행위자, 새 연결, 배수만 바꾸기, 두고 간 주문(전 배수 포함), 보내는 중, 검사를 먼저 당긴 우회");
  }
  { // SCN-ORD-18과 섞인 줄의 해제
    const { x, y } = await both(), l = await t.line(db, x, ["연결됨", "재확인필요", "발견됨"]), waits = await t.sale(db, l), [early, late] = [await t.sale(db, l), await t.sale(db, l)], sent = await answered(l, x.s), filed = await t.sale(db, l), direct = await t.sale(db, l, { unit: "sale_option" }), idle = await t.sale(db, l, { waiting: true });
    const open = await t.batch(db, x.s, [waits, direct]), review = await t.batch(db, x.s, [early], "검토대기"); await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: review, order_item_id: early.item, reason: "재조회 실패", checked_at: new Date() }); await t.batch(db, x.s, [filed], "파일"); await step(); const kept = [await t.facts(sent.i), await t.facts(filed), await t.facts(direct), await t.facts(idle)];
    await db.query("SAVEPOINT off"); const r = await t.relink(db, l, null); await flush(db);
    same("줄에 예전 연결이 남지 않음", [["발견됨", "발견됨", "발견됨"], 0], [await t.mapped(l), (await db.query("SELECT 1 FROM mapping_rules WHERE listing_id=ANY($1) AND retired_at IS NULL", [l.rows])).rowCount]); same("푼 주문", 3, r.moved);
    for (const i of [waits, early, late]) same("매칭필요로 돌아가고 연결을 비움", { state: "매칭필요", s: null, o: null, r: null }, await t.facts(i)); same("SCN-ORD-18 제외 사유", ["매칭 필요"], await t.reasons(waits)); same("먼저 다른 까닭으로 뺀 기록은 그대로", ["재조회 실패"], await t.reasons(early)); same("차수에 없던 주문은 제외 기록이 없음", [], await t.reasons(late)); same("다른 주문이 남은 차수", "차수열림", await t.state(open)); same("비운 차수", "취소됨", await t.state(review));
    same("보낸 주문, 파일을 받은 주문, 바로 고른 주문, 이미 멈춘 주문은 그대로", kept, [await t.facts(sent.i), await t.facts(filed), await t.facts(direct), await t.facts(idle)]); await db.query("ROLLBACK TO SAVEPOINT off");
    const partly = (skip: string[]) => () => t.relink(db, l, null, { twist: { skipRows: skip } }), whole = { by: LINE, message: "줄 전체의 연결을 함께" }; await deny("재확인필요인 행을 남긴 해제", whole, partly([l.rows[1]!])); await deny("연결을 살려 둔 해제", whole, () => t.relink(db, l, null, { twist: { keepRule: true } })); await killed("줄 전체의 해제", [[LINE, "IF live.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.sales_listings l WHERE", "IF false AND EXISTS(SELECT 1 FROM public.sales_listings l WHERE"]], partly([l.rows[1]!]));
    const nine = { by: LINE, message: "재확인필요만 있는 줄" }, only = await t.line(db, x, ["재확인필요"]); await step(); const alone = () => t.turnLine(db, only, null, 1, {}); await deny("재확인필요만 있는 줄의 해제", nine, alone); await killed("TRN-MAP-07과 함께", [[LINE, "IF r.t='TRN-MAP-09' AND NOT", "IF false AND NOT"]], alone);
    await deny("연결된 행은 두고 재확인필요만 해제", {}, () => t.relink(db, l, null, { twist: { skipRows: [l.rows[0]!] } }));
    const reason = (value: string | null) => async () => { await t.relink(db, l, null); await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query(value ? "UPDATE po_exclusions SET reason=$2 WHERE order_item_id=$1" : "DELETE FROM po_exclusions WHERE order_item_id=$1 AND $2::text IS NULL", [waits.item, value]); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app"); };
    for (const v of [null, "재조회 실패"]) { await deny(`제외 사유 ${v ?? "없음"}`, { by: LINK, message: "제외 사유는 매칭 필요" }, reason(v)); await killed(`제외 사유 ${v ?? "없음"}`, [[LINK, "IF NEW.actor_type='owner' AND EXISTS(SELECT 1 FROM public.po_lines l", "IF false AND EXISTS(SELECT 1 FROM public.po_lines l"], ...(v ? [["so_unlink_exclusion_guard", "e.reason<>'매칭 필요' OR ", ""] as [string, string, string]] : [])], reason(v)); } // 사유는 T277-359의 검사도 함께 본다(§34.3).
    for (const c of ["listing_link_event", "ALL"]) await deny(`${c}를 당긴 뒤 연결을 되살림`, whole, async () => { await t.relink(db, l, null); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await t.rule(db, l.key, l.rows[0]!, y.option); });
    await deny("시스템이 해제", { by: LINE, message: "판매자만 가능" }, () => t.relink(db, l, null, { twist: { actor: { actor_type: "system", actor_id: null } } }));
    ok("MT04 SCN-ORD-18과 섞인 줄의 해제: 열린 차수에서 빠지고 제외 사유는 매칭 필요, 보냈거나 파일을 받은 주문은 그대로");
  }
  { // SCN-ORD-19: 보류된 주문의 해제와 다시 연결
    const { x, y } = await both(), l = await t.line(db, x), i = await t.sale(db, l), key = await t.claim(db, i.item); await t.move(db, i.run, "ORD-05"); await t.move(db, key, "CAN-02"); await step(); await t.relink(db, l, null); await step(); same("보류된 주문의 해제", ["매칭필요", "ORD-36"], [(await t.facts(i)).state, await t.last(i)]);
    await db.query("SAVEPOINT open"); let r = await t.connect(db, l, y); await flush(db); same("취소가 열린 채 다시 연결", ["ORD-48", { state: "발주보류", s: y.s, o: y.option, r: r.line.rule }], [r.adopted[i.item], await t.facts(i)]);
    await db.query("SAVEPOINT held"); await t.close(db, key, "CAN-18"); await t.move(db, i.run, "ORD-06"); await flush(db); same("철회되면 발주대기", "발주대기", (await t.facts(i)).state); await db.query("ROLLBACK TO SAVEPOINT held"); await t.halt(db, i.run, "ORD-07", await t.close(db, key, "CAN-09")); await flush(db); same("취소가 끝나면 이행중단", "이행중단", (await t.facts(i)).state); await db.query("ROLLBACK TO SAVEPOINT open");
    const go = (name: string, more = owner as Record<string, unknown>, to = y) => async () => { const made = (await t.turnLine(db, l, to, 1, {}))!; await t.point(db, [i.item], l, to.option, made); await t.move(db, i.run, name, `,supplier_id='${to.s}'`, more); };
    const three = { by: LINK, message: "클레임이 열린 주문은 연결해도" }; await deny("취소가 열렸는데 ORD-03", three, go("ORD-03")); await killed("열린 클레임", [[LINK, "IF r.t='TRN-ORD-03' AND EXISTS(SELECT 1 FROM public.claims c JOIN", "IF false AND EXISTS(SELECT 1 FROM public.claims c JOIN"]], go("ORD-03"));
    const system = go("ORD-48", { actor_type: "system" }); await deny("시스템의 ORD-48", { by: LINK, message: "판매자만 가능" }, system); await killed("ORD-48의 행위자", [[LINK, "IF r.actor<>'owner' THEN", "IF false THEN"]], system);
    const bare = (name: string, set = `,supplier_id='${y.s}'`) => () => t.move(db, i.run, name, set, owner), unlinked = { by: LINK, message: "연결하지 않은 주문은 매칭필요" }; await deny("연결하지 않고 ORD-48", unlinked, bare("ORD-48")); await killed("연결 필요", [[LINK, "IF r.t<>'TRN-ORD-06' AND NOT public.so_order_linked(s,item) THEN", "IF false THEN"]], bare("ORD-48"));
    const noSupplier = async () => { const made = (await t.turnLine(db, l, y, 1, {}))!; await t.point(db, [i.item], l, y.option, made); await t.move(db, i.run, "ORD-48", "", owner); }; await deny("공급처 없이 ORD-48", { by: LINK, message: "공급처 필요" }, noSupplier); await killed("공급처", [[LINK, "IF r.t IN ('TRN-ORD-03','TRN-ORD-48') AND r.supplier_id IS NULL THEN", "IF false THEN"]], noSupplier);
    await t.close(db, key, "CAN-18"); await step(); same("클레임이 끝나도 매칭필요 그대로", "매칭필요", (await t.facts(i)).state); await deny("다시 연결하지 않고 ORD-03", unlinked, bare("ORD-03")); const none = go("ORD-48"); await deny("열린 취소 없이 ORD-48", { by: LINK, message: "열린 취소가 없는 주문" }, none); await killed("열린 취소", [[LINK, "IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel'", "IF false AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel'"]], none);
    for (const c of ["order_link_event", "ALL"]) { await deny(`${c}를 당긴 뒤 취소가 들어옴`, three, async () => { await t.connect(db, l, y); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await t.claim(db, i.item); }); await deny(`${c}를 당긴 뒤 연결을 비움`, unlinked, async () => { await t.connect(db, l, y); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await t.point(db, [i.item], l, null, null); }); }
    r = await t.connect(db, l, y); await step(); same("SCN-ORD-19 다시 연결해야 발주대기", ["ORD-03", "발주대기"], [r.adopted[i.item], (await t.facts(i)).state]);
    const fresh = async (option: string | null) => { const item = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), listing_id: l.rows[0], sale_option_id: option, mapping_rule_id: option && r.line.rule, quantity: 1, name_snapshot: "합성", option_snapshot: "합성", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() }), run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: option && y.s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }); await t.claim(db, item); await t.move(db, run, "ORD-04"); };
    await allow("취소가 온 연결된 새 주문은 ORD-04", () => fresh(y.option)); await deny("연결 안 된 새 주문의 ORD-04", unlinked, () => fresh(null));
    ok("MT05 SCN-ORD-19 해제한 보류 주문은 클레임이 끝나도 매칭필요, 다시 연결할 때 열린 취소가 있으면 ORD-48, 없으면 ORD-03");
  }
  { // 연결 안 된 주문의 취소: 매칭필요를 유지하고, 끝나면 ORD-34
    const { x } = await both(), l = await t.line(db, x, ["발견됨"]); for (const [open, name] of [[false, "CAN-01"], [true, "CAN-09"]] as const) { const i = await t.sale(db, l, { waiting: true }), key = await t.claim(db, i.item); if (open) { await t.move(db, key, "CAN-02"); await step(); same("CAN-02 뒤에도 매칭필요", "매칭필요", (await t.facts(i)).state); } await t.halt(db, i.run, "ORD-34", await t.close(db, key, name)); await step(); same(`${name}과 ORD-34`, ["이행중단", "ORD-34"], [(await t.facts(i)).state, await t.last(i)]); }
    const i = await t.sale(db, l, { waiting: true }), key = await t.claim(db, i.item); await t.move(db, key, "CAN-02"); await step(); const approved = async () => { await t.halt(db, i.run, "ORD-34", await t.close(db, key, "CAN-09")); };
    const r = await t.mutant("so_unmatched_cancel_event", "ce.transition_id IN ('TRN-CAN-01','TRN-CAN-09') AND ce.actor_type='system'\n   AND ce.transaction_id=NEW.transaction_id\n", "ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'\n   AND ce.transaction_id=NEW.transaction_id\n", () => t.attempt(db, approved)); assert.match(r.error?.message ?? "", /CAN01·CAN09 필요/); await allow("판매자가 판매처에서 승인한 취소", approved);
    await deny("취소가 끝나지 않았는데 ORD-34", {}, async () => { await t.halt(db, i.run, "ORD-34", await h.now(db)); });
    ok("MT06 연결 안 된 주문은 CAN-02에서 매칭필요를 유지하고 CAN-01이나 CAN-09로 끝나면 ORD-34");
  }
  { // 반품이나 교환이 온 원 주문은 다시 발주하지 않는다. SCN-RET-19
    const { x, y } = await both(), l = await t.line(db, x, ["발견됨"]), stay = { by: LINK, message: "반품이나 교환이 들어온 원 주문" };
    for (const kind of ["return", "exchange"] as const) for (const end of ["RET-05", "RET-25"]) {
      if (kind === "exchange" && end === "RET-05") continue; const i = await t.sale(db, l, { waiting: true }), key = await t.claim(db, i.item, kind); await t.move(db, key, "RET-27"); await step(); same(`${kind} 접수를 바로 판매처 처리로`, "매칭필요", (await t.facts(i)).state); await t.close(db, key, end); await step();
      const go = async () => { const made = (await t.turnLine(db, l, y, 1, {}))!; await t.point(db, [i.item], l, y.option, made); await t.move(db, i.run, "ORD-03", `,supplier_id='${y.s}'`, owner); }; await deny(`${kind} ${end} 뒤 연결해 발주대기로`, stay, go); await killed(`${kind} ${end} 뒤`, [[LINK, "IF r.kind='primary' AND public.so_order_came_back(s,item) THEN", "IF false THEN"]], go);
      await db.query("SAVEPOINT adopt"); same("연결해도 그대로", "그대로", (await t.connect(db, l, y)).adopted[i.item]); await flush(db); await db.query("ROLLBACK TO SAVEPOINT adopt"); }
    const linked = await t.line(db, x), h1 = await t.sale(db, linked), cancel = await t.claim(db, h1.item); await t.move(db, h1.run, "ORD-05"); await t.move(db, cancel, "CAN-02"); const back = await t.claim(db, h1.item, "return"); await t.move(db, back, "RET-27"); await step(); await t.close(db, back, "RET-25"); await t.close(db, cancel, "CAN-18"); await step(); const six = () => t.move(db, h1.run, "ORD-06"); await deny("반품이 온 원 주문의 보류를 풂(ORD-06)", stay, six); await killed("ORD-06의 반품", [[LINK, "IF r.kind='primary' AND public.so_order_came_back(s,item) THEN", "IF false THEN"]], six);
    const again = await t.sale(db, l, { waiting: true, type: "EXCHANGE_REPLACEMENT" }), own = await t.claim(db, again.item, "exchange"); void own; await step(); await allow("판매처가 새로 만든 교환 재발송 주문은 연결하면 발주대기", async () => { const made = (await t.turnLine(db, l, y, 1, {}))!; await t.point(db, [again.item], l, y.option, made); await t.move(db, again.run, "ORD-03", `,supplier_id='${y.s}'`, owner); });
    const wait = await t.sale(db, l, { waiting: true }); await step(); for (const c of ["order_link_event", "ALL"]) await deny(`${c}를 당긴 뒤 반품이 들어옴`, stay, async () => { await t.connect(db, l, y); await db.query(`SET CONSTRAINTS ${c} IMMEDIATE`); await db.query("SET CONSTRAINTS ALL DEFERRED"); await t.claim(db, wait.item, "return"); });
    ok("MT07 SCN-RET-19 반품이나 교환이 들어온 원 주문은 끝나거나 철회돼도, 연결해도 발주대기로 가지 않음");
  }
  { // TRN-RET-27의 조건
    const { x } = await both(), self = await t.goods(db, "self"), l = await t.line(db, x), s = await t.line(db, self), unmatched = await t.line(db, x, ["발견됨"]), rule = { by: BACK, message: "공급처가 보냈을 수 있는" }; const back = (i: Placed, kind: "return" | "exchange" = "return", more = {}) => async () => { await t.move(db, await t.claim(db, i.item, kind), "RET-27", "", more); };
    for (const kind of ["return", "exchange"] as const) { await allow(`연결 안 된 주문의 ${kind}`, back(await t.sale(db, unmatched, { waiting: true }), kind)); const never = await t.sale(db, l); await t.batch(db, x.s, [never]); await step(); await allow(`발주한 적이 없는 주문의 ${kind}`, back(never, kind)); }
    await allow("품절로 답한 주문", back((await answered(l, x.s, "ORD-16")).i)); await allow("출고 중지된 주문", back((await answered(l, x.s, "ORD-12", "ORD-14")).i));
    const sent = await answered(l, x.s), sure = await answered(l, x.s, "ORD-09"), filed = await t.sale(db, l); await t.batch(db, x.s, [filed], "파일"); const flying = await t.sale(db, l); await t.batch(db, x.s, [flying], "전송중"); await step();
    for (const [n, i] of [["보냄", sent.i], ["공급처 확인", sure.i], ["파일을 받음", filed], ["보내는 중", flying]] as const) { await deny(`${n}: RET-27`, rule, back(i)); await killed(`${n}: 보냈을 수 있음`, [[BACK, "AND public.so_supplier_may_have_shipped(s,q.id)) THEN", "AND false) THEN"]], back(i)); }
    const sub = await substituted(l, await t.partner(db)); await allow("품절 뒤 다른 공급처에 아직 보내지 않음", back(sub.i)); await t.press(db, (await t.supplierOf(sub.i))!, sub.y); await t.move(db, sub.y, "PO-03", ",frozen_at=clock_timestamp()"); await h.delivered(db, await t.sheet(db, (await t.supplierOf(sub.i))!, sub.y)); await step(); await deny("품절 뒤 다른 공급처에 보냄", rule, back(sub.i));
    const mine = await t.sale(db, s); await step(); await deny("자체 출고 주문", { by: BACK, message: "자체 출고" }, back(mine)); await killed("자체 출고", [[BACK, "IF own THEN", "IF false THEN"]], back(mine)); const anyone = await t.sale(db, unmatched, { waiting: true }); await step(); await deny("대표가 누름", { by: BACK, message: "시스템이 판단" }, back(anyone, "return", owner)); await killed("RET-27의 행위자", [[BACK, "IF NEW.actor_type<>'system' THEN", "IF false THEN"]], back(anyone, "return", owner));
    // 판매자가 "공급처가 보낸 것이 아니에요"라고 답하면(TRN-ORD-60, 받는 사람을 가린 뒤에는 62) 앞의 판정을 이긴다. 판매처의 발송으로 끝난 뒤에만 답한다(DB.md §36)
    await plant("UPDATE orders SET ordered_at=ordered_at-interval '90 days' WHERE id=$1", [a.order]); await step();
    for (const n of ["ORD-60", "ORD-62"]) {
      const { i, x: b } = await answered(l, x.s), at = new Date(Date.now() - 60 * 864e5).toISOString(); await h.move(db, a.seller, "ORD-53", i.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: "dispatch_status" }, event: { terminal_time_source: "shipment_confirmation" } }); await t.release(db, b, i.item); await step(); await deny(`${n}을 답하기 전`, rule, back(i));
      if (n === "ORD-62") { await db.query("RESET ROLE; SET LOCAL ROLE sellerorder_cleanup"); await db.query("SELECT so_purge_pii('order_item',$1)", [i.item]); await step(); same("받는 사람을 가림", "수취인가림", (await t.facts(i)).state); } await h.move(db, a.seller, n, i.run, { owner: a.user }); await step(); await allow(`${n} 뒤에는 공급처가 보낸 것이 아님`, back(i)); await needed(`${n}의 답`, [[SHIPPED, `'TRN-${n}'`, "'없음'"]], back(i)); }
    ok("MT08 TRN-RET-27은 공급처가 보내지 않은 주문에만: 연결 없음, 발주한 적 없음, 품절, 출고 중지");
  }
  { // R464: 그 주문만 다른 공급처로 정한 주문의 네 경우
    const { x, y } = await both(), third = await t.partner(db), run = async (l: Line, act: (i: Placed) => Promise<unknown>, to = third) => { const { i } = await substituted(l, to); await act(i); await step(); return i; };
    const l1 = await t.line(db, x), moved = await run(l1, () => t.relink(db, l1, y)); same("옮김", [y.s, y.option, "ORD-46", [y.s]], [(await t.facts(moved)).s, (await t.facts(moved)).o, await t.last(moved), (await t.lines(moved)).map(r => r.s)]);
    const l2 = await t.line(db, x), off = await run(l2, () => t.relink(db, l2, null)); same("해제", ["매칭필요", null, "ORD-35"], [(await t.facts(off)).state, (await t.facts(off)).s, await t.last(off)]); await t.connect(db, l2, y); await step(); same("해제 뒤 다시 연결하면 연결한 상품의 공급처", ["발주대기", y.s], [(await t.facts(off)).state, (await t.facts(off)).s]); await t.place(db, y.s, t.NEXT, off); await step();
    const l3 = await t.line(db, x), soldOut = await t.goods(); await db.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [soldOut.product, x.s]); const again = await run(l3, () => t.relink(db, l3, { ...soldOut, s: x.s })); same("이미 품절로 답한 공급처로도 옮김", ["발주대기", x.s, [x.s]], [(await t.facts(again)).state, (await t.facts(again)).s, (await t.lines(again)).map(r => r.s)]);
    const l4 = await t.line(db, x), held = await run(l4, async i => { await t.claim(db, i.item); await t.move(db, i.run, "ORD-05"); await step(); await t.relink(db, l4, y); }); same("보류 중이면 47", ["발주보류", y.s, "ORD-47"], [(await t.facts(held)).state, (await t.facts(held)).s, await t.last(held)]);
    const l5 = await t.line(db, x), stay = await substituted(l5, third); await t.change(db, t.supplierPlan({ ...x, to: y.s }, y.s, x.s)); await step(); same("상품의 공급처만 바꾸면 그대로", [third, "ORD-18"], [(await t.facts(stay.i)).s, await t.last(stay.i)]);
    ok("MT09 그 주문만 다른 공급처로 정한 주문: 연결 변경은 옮김, 해제는 매칭필요, 다시 연결하면 새 상품의 공급처, 품절로 답한 곳도 됨. 공급처만 바꾸면 그대로");
  }
  { // 교환 재발송은 그대로 둔다(R466). 멈춘 재발송만 옮긴다
    const { x, y } = await both(), l = await t.line(db, x), third = await t.partner(db), make = async () => { const i = await t.replacement(db, x.s, x.option); await t.point(db, [i.item], l, x.option, l.rule); await step(); return i; };
    const plain = await make(), other = await make(); await db.query("SAVEPOINT r"); for (const to of [y, null]) { const was = await t.facts(plain), r = await t.relink(db, l, to); await flush(db); same("재발송은 그대로", [was, 0], [await t.facts(plain), r.moved]); await db.query("ROLLBACK TO SAVEPOINT r"); }
    await plant("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [other.run, third]); await step(); await db.query("SAVEPOINT s"); for (const to of [y, null]) { await t.relink(db, l, to); await flush(db); same("공급처를 따로 정한 재발송도 그대로", ["발주대기", third], [(await t.facts(other)).state, (await t.facts(other)).s]); await db.query("ROLLBACK TO SAVEPOINT s"); }
    await t.stop(db, x.option); await step(); await t.relink(db, l, y); await step(); same("거래처 상품 연결이 끊겨 멈춘 재발송은 옮김", [y.s, y.s], [(await t.facts(plain)).s, (await t.facts(other)).s]);
    ok("MT10 교환 재발송은 연결 변경과 해제에서 그대로, 거래처 상품 연결이 끊겨 멈춘 것만 옮김");
  }
  { // 연결 안 된 교환의 재발송은 매칭필요로 시작한다(TRN-RET-06)
    const { x, y } = await both(), l = await t.line(db, x), { i, x: sent } = await answered(l, x.s); await h.ship(db, { ...a } as never, { ...i, line: "" }); for (const n of ["ORD-10", "ORD-20"]) await t.move(db, i.run, n);
    /** 원 이행을 끝내고, 승인된 교환의 재발송을 매칭필요로 시작한다. */
    const restart = async (o: Placed, swap: string) => { await db.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]); await t.move(db, swap, "RET-06"); const run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: o.item, kind: "replacement", replacement_claim_id: swap, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await t.move(db, run, "ORD-02"); return { item: o.item, run } as Placed; };
    const out = async (o: Placed, name: string) => { const at = await h.now(db); await h.move(db, a.seller, name, o.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); };
    await out(i, "ORD-24"); await t.release(db, sent, i.item); await step(); await t.relink(db, l, null); await step(); const swap = await t.claim(db, i.item, "exchange"); await t.move(db, swap, "RET-01"); await t.move(db, swap, "RET-04"); await step(); const again = await restart(i, swap); await step(); same("재발송이 매칭필요로 시작", "매칭필요", (await t.facts(again)).state);
    // 연결된 적 없는 원 주문은 TRN-ORD-50으로 끝난 뒤에 재발송을 만든다. 끝낸 근거는 들어온 교환이다(DB.md §36)
    const gone = (o: Placed, name: string) => h.now(db).then(at => h.move(db, a.seller, name, o.run, { at, set: { dispatched_confirmed_at: at, marketplace_close_basis: "claim" }, event: { terminal_time_source: "shipment_confirmation" } }));
    await allow("연결된 적 없는 교환의 재발송", async () => { const never = await t.sale(db, l, { waiting: true }), k = await t.claim(db, never.item, "exchange"); await t.move(db, k, "RET-27"); await gone(never, "ORD-50"); await flush(db); const n = await restart(never, k); await flush(db); assert.equal((await t.facts(n)).state, "매칭필요"); assert.equal((await t.connect(db, l, y)).adopted[never.item], "ORD-03"); });
    // 연결할 때 취소가 열려 있어 발주보류로 간 주문에 반품·교환이 들어오면 취소가 닫혀도 보류에 남고(ORD-06이 막힘) TRN-ORD-52로 끝난다(R505)
    for (const kind of ["return", "exchange"] as const) await allow(`발주보류에 남은 ${kind} 원 주문을 끝냄`, async () => { const o = await t.sale(db, l, { waiting: true }), stop = await t.claim(db, o.item); await t.move(db, stop, "CAN-02"); assert.equal((await t.connect(db, l, y)).adopted[o.item], "ORD-48"); const k = await t.claim(db, o.item, kind); await t.move(db, k, "RET-27"); await flush(db); await t.close(db, stop, "CAN-18"); await flush(db); assert.equal((await t.facts(o)).state, "발주보류"); await gone(o, "ORD-52"); await flush(db); assert.deepEqual([(await t.facts(o)).state, await t.last(o)], ["발송처리완료", "ORD-52"]); });
    await db.query("SAVEPOINT open"); const r = await t.connect(db, l, y); await flush(db); same("연결하면 새 공급처로", ["ORD-03", "발주대기", y.s], [r.adopted[i.item], (await t.facts(again)).state, (await t.facts(again)).s]); await db.query("ROLLBACK TO SAVEPOINT open");
    const cancel = await t.claim(db, i.item, "cancel", { cancel_replacement_run_id: again.run }); await t.move(db, cancel, "CAN-02"); await step(); same("재발송에 취소가 와도 매칭필요", "매칭필요", (await t.facts(again)).state); await db.query("SAVEPOINT held"); same("취소가 열린 재발송을 연결", "ORD-48", (await t.connect(db, l, y)).adopted[i.item]); await flush(db); await db.query("ROLLBACK TO SAVEPOINT held");
    ok("MT11 연결 안 된 교환의 재발송은 매칭필요로 시작하고, 취소가 와도 매칭필요, 연결하면 발주대기나 발주보류");
  }
  { // 배수(R475)와 주문서 링크 주문
    const { x } = await both();
    const l = await t.line(db, x, ["연결됨"], 2), who = { ...a, option: x.option } as unknown as Parameters<typeof bought>[1]; await db.query("COMMIT; BEGIN; SET LOCAL ROLE sellerorder_owner"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); const intake = await bought(db, who, [{ rule: { listing_id: l.rows[0]!, mapping_rule_id: l.rule }, quantity: 1 }]); await step();
    const { items } = await register(db, who, intake, [{ unit: "listing", quantity: 1, option: x.option, rule: { listing_id: l.rows[0]!, mapping_rule_id: l.rule } }]), run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: items[0], supplier_id: x.s, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" }), linked = { item: items[0]!, run } as Placed; await t.move(db, run, "ORD-01"); const plain = await t.sale(db, l), direct = await t.sale(db, l, { unit: "sale_option", quantity: 4 }); await step(); same("살 때의 배수", [2, 2, 1], [await t.multiplier(linked), await t.multiplier(plain), await t.multiplier(direct)]);
    await db.query("SAVEPOINT two"); await t.relink(db, l, null); await flush(db); same("해제: 바로 고른 주문은 그대로", ["매칭필요", "매칭필요", "발주대기"], await states(linked, plain, direct)); await t.connect(db, l, x, 3); await flush(db); same("해제하고 3으로 다시 연결하면 주문서 링크 주문도 3", [3, 3, 1, "발주대기"], [await t.multiplier(linked), await t.multiplier(plain), await t.multiplier(direct), (await t.facts(linked)).state]); await db.query("ROLLBACK TO SAVEPOINT two");
    await t.move(db, l.rows[0]!, "MAP-05"); const waiting = await t.sale(db, l, { waiting: true }); await step(); same("재확인필요에서 바로 고른 주문은 멈추지 않음", "발주대기", (await t.facts(direct)).state); await t.confirm(db, l, 3); await step(); same("재확인필요에서 3으로 고쳐 확인하면 따르던 주문은 2, 기다리던 주문은 3", [2, 2, 3, 1], [await t.multiplier(linked), await t.multiplier(plain), await t.multiplier(waiting), await t.multiplier(direct)]);
    ok("MT12 해제하고 다른 배수로 다시 연결하면 주문서 링크 주문도 새 배수, 재확인필요에서 배수만 고치면 전 배수. 내 상품을 바로 고른 주문은 어느 쪽도 그대로");
  }
  { // 배수를 못 읽은 채 기다리던 주문의 해제(PR #355)
    const { x, y } = await both(), l = await t.line(db, x, ["연결됨"], 2), i = await t.sale(db, l, { rule: null }), open = await t.batch(db, x.s, [i]); await step(); await t.release(db, open, i.item); await t.move(db, i.run, "ORD-35", ",supplier_id=NULL", { actor_type: "system" }); await step(); same("옵션만 남은 매칭필요", { state: "매칭필요", s: null, o: x.option, r: null }, await t.facts(i));
    await t.relink(db, l, null); await t.point(db, [i.item], l, null, null); await step(); same("해제하며 함께 비움", { state: "매칭필요", s: null, o: null, r: null }, await t.facts(i)); const k = await t.sale(db, l, { waiting: true }); await db.query("UPDATE order_items SET sale_option_id=$2,mapping_rule_id=$3 WHERE id=$1", [k.item, x.option, l.rule]); await step(); await t.point(db, [k.item], l, null, null); await step(); same("옵션과 규칙이 모두 남은 매칭필요도 비움", null, (await t.facts(k)).r); await t.connect(db, l, y); await step(); same("다시 연결하면 발주대기", ["발주대기", "발주대기"], await states(i, k));
    ok("MT13 배수를 못 읽은 채 기다리던 주문의 옵션과 규칙을 해제할 때 비움");
  }
  { // 발주한 뒤 해제한 주문의 교환(R486)
    const { x, y } = await both(), l = await t.line(db, x), { i } = await answered(l, x.s, "ORD-09"), swap = await t.claim(db, i.item, "exchange"); await step(); const was = await t.facts(i); await t.relink(db, l, null); await step(); same("보낸 주문의 옵션과 공급처가 남음", { state: "공급사확인", s: x.s, o: x.option, r: l.rule }, was); same("해제한 뒤에도 같음", was, await t.facts(i));
    await deny("보낸 주문의 교환은 공급처의 확인이 필요", { by: BACK }, () => t.move(db, swap, "RET-27")); await t.move(db, swap, "RET-01"); await t.move(db, swap, "RET-04"); await step(); await t.connect(db, l, y); await step(); same("다른 상품에 연결해도 보낸 주문은 그대로", was, await t.facts(i));
    ok("MT14 발주한 뒤 해제한 주문은 보낸 공급처와 옛 상품을 그대로 두고 교환을 이어 감");
  }
  { // 두 번 전 연결의 상품으로 남은 주문(R507). ㉠ 바꾼 뒤에 등록한 주문서 링크 주문 ㉡ 바꿀 때 품절이었다가 대체 공급처를 정해 돌아온 주문
    const x = await t.goods(), y = await t.goods(), z = await t.goods(), third = await t.partner(db);
    const scene = async (kind: "㉠" | "㉡", to: Goods | null = y) => {
      const l = await t.line(db, x, ["연결됨"], 2), register = kind === "㉠" ? await boughtNow(l) : null, sold = kind === "㉡" ? await answered(l, x.s, "ORD-16") : null, now = await t.sale(db, l); await step();
      const line = (await t.relink(db, l, to)).line; await step(); let late!: Placed; await allow(`${kind} ${to ? "바꾼" : "해제한"} 줄에 옛 상품의 주문이 들어오는 저장`, async () => { late = register ? await register() : (await replace(sold!.i, sold!.x, third), sold!.i); await flush(db); await db.query("SAVEPOINT keep"); });
      // allow는 저장을 되돌린다. 자료로 쓰려고 한 번 더 저장한다.
      late = register ? await register() : (await replace(sold!.i, sold!.x, third), sold!.i); await step(); same(`${kind} 옛 상품으로 발주를 기다림`, ["발주대기", x.option, l.rule], [(await t.facts(late)).state, (await t.facts(late)).o, (await t.facts(late)).r]); return { l, line, late, now };
    };
    for (const kind of ["㉠", "㉡"] as const) {
      const { line, late, now, l } = await scene(kind);
      for (const [name, to] of [["Y→Z", z], ["해제", null]] as [string, Goods | null][]) {
        const leave = () => t.relink(db, line, to, { skip: [late.item] });
        await deny(`${kind} ${name}: 두고 감`, stays, leave); await killed(`${kind} ${name}: 두고 간 주문`, [WHOLE], leave);
        await db.query("SAVEPOINT s"); const r = await t.relink(db, line, to); await flush(db); same(`${kind} ${name}: 함께 옮기거나 비움`, [2, to ? "발주대기" : "매칭필요", to?.s ?? null, to?.option ?? null, to ? r.line.rule : null], [r.moved, (await t.facts(late)).state, (await t.facts(late)).s, (await t.facts(late)).o, (await t.facts(late)).r]); await db.query("ROLLBACK TO SAVEPOINT s");
      }
      // X→Y→X: 이미 X인 주문은 옮기지 않고 배수도 그대로다.
      await db.query("SAVEPOINT back"); const was = await t.facts(late), back = await t.relink(db, line, x, { multiplier: 3 }); await flush(db); same(`${kind} X→Y→X: 이미 X인 주문은 그대로`, [1, was, 2, 3], [back.moved, await t.facts(late), await t.multiplier(late), await t.multiplier(now)]); await db.query("ROLLBACK TO SAVEPOINT back");
      // 같은 상품으로 확인하거나 배수만 고치는 저장은 남은 주문을 보지 않는다.
      await t.move(db, line.rows[0]!, "MAP-05"); await step(); const plain = () => t.move(db, line.rows[0]!, "MAP-06", "", owner); await allow(`${kind} 같은 상품으로 확인`, plain); await allow(`${kind} 배수만 고쳐 확인`, () => t.confirm(db, line, 5));
      await needed(`${kind} 같은 상품으로 확인`, [["so_line_turned", "IF names && ARRAY['TRN-MAP-07','TRN-MAP-09'] THEN", "IF true THEN"]], plain);
      const swap = () => t.relink(db, line, z, { skip: [late.item] });
      await deny(`${kind} 다른 상품으로 확인하며 두고 감`, stays, swap); await db.query("SAVEPOINT six"); same(`${kind} 다른 상품으로 확인하며 함께 옮김`, 2, (await t.relink(db, line, z)).moved); await flush(db); await db.query("ROLLBACK TO SAVEPOINT six"); void l;
      const off = await scene(kind, null); same(`${kind} 해제한 줄에 들어온 주문`, "발주대기", (await t.facts(off.late)).state);
    }
    { // 두는 주문만 남은 줄은 받는다: 바로 고름, 교환 재발송, 나갔을 수 있음, 출고할 목록, 아직 품절
      const l = await t.line(db, x), self = await t.goods(db, "self"), direct = await t.sale(db, l, { unit: "sale_option" }), again = await t.replacement(db, x.s, x.option); await t.point(db, [again.item], l, x.option, l.rule); const filed = await t.sale(db, l), listed = await t.sale(db, l, { supplier: self.s }), sold = await answered(l, x.s, "ORD-16");
      await t.batch(db, x.s, [filed], "파일"); const b = await t.batch(db, self.s, [listed], "차수열림", { channel_snapshot: "self" }); await t.move(db, b, "PO-01"); await t.move(db, b, "PO-30", ",frozen_at=clock_timestamp()"); await step(); const all = [direct, again, filed, listed, sold.i], was = await each(...all);
      let line = l; for (const to of [y, z, null]) { const r = await t.relink(db, line, to); await step(); line = r.line; same(`두는 주문 다섯은 ${to ? "바꿔도" : "해제해도"} 그대로`, [0, was], [r.moved, await each(...all)]); }
    }
    { // 줄에 산 연결이 여럿이면 어느 하나의 상품과 같은 주문은 남은 것이 아니다
      const l = await t.line(db, x, ["연결됨", "재확인필요"]), second = await insert(db, "mapping_rules", { seller_id: a.seller, listing_id: l.rows[1], sales_source_id: a.source, external_product_id: l.key, option_text_exact: "옛 옵션 글", sale_option_id: y.option, quantity_multiplier: 1, revision: 900, approved_by: a.user, approved_at: new Date() }), i = await t.sale(db, l), k = await t.sale(db, l, { supplier: y.s, option: null, rule: null, waiting: true }); await db.query("UPDATE order_items SET listing_id=$2,sale_option_id=$3,mapping_rule_id=$4 WHERE id=$1", [k.item, l.rows[1], y.option, second]); await t.move(db, k.run, "ORD-03", `,supplier_id='${y.s}'`, owner); await step(); void i;
      const turn = (follow: boolean) => async () => { await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [second]); const made = await insert(db, "mapping_rules", { seller_id: a.seller, listing_id: l.rows[1], sales_source_id: a.source, external_product_id: l.key, option_text_exact: "옛 옵션 글", sale_option_id: z.option, quantity_multiplier: 1, revision: 901, approved_by: a.user, approved_at: new Date() }); if (follow) { await db.query("UPDATE order_items SET sale_option_id=$2,mapping_rule_id=$3 WHERE id=$1", [k.item, z.option, made]); await h.switched(db, a, k.run, z.s, { event: { reason_code: "supplier_changed" } }); } await t.move(db, l.rows[1]!, "MAP-06", "", owner); };
      await allow("산 연결 둘 가운데 하나를 바꾸면 다른 연결의 주문은 그대로", turn(true)); await deny("바꾼 연결의 주문은 남은 것", stays, turn(false));
      const keep = async () => { await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [l.rule]); await t.rule(db, l.key, l.rows[0]!, z.option); await t.point(db, [i.item], l, z.option, (await db.query("SELECT id FROM mapping_rules WHERE listing_id=$1 AND retired_at IS NULL", [l.rows[0]])).rows[0].id); await h.switched(db, a, i.run, z.s, { event: { reason_code: "supplier_changed" } }); await t.move(db, l.rows[0]!, "MAP-08", "", owner); };
      await deny("연결을 바꾸면서 산 연결을 둘 남김", { by: LINE, message: "연결은 하나여야" }, keep); await killed("산 연결 하나", [[LINE, "AND m.id<>live.id) THEN", "AND false) THEN"]], keep); await allow("하나로 맞춰 바꿈", async () => { same("두 연결의 주문이 함께", 2, (await t.relink(db, l, z)).moved); });
    }
    // 검사를 먼저 당긴 뒤 옛 상품의 주문을 만드는 길. 주문 하나만 보는 trigger가 막는다.
    for (const c of ["listing_link_event", "ALL"]) for (const to of [y, null]) {
      const l = await t.line(db, x), register = await boughtNow(l), sold = await answered(l, x.s, "ORD-16"), now = await t.sale(db, l), wait = await t.sale(db, l, { waiting: true }); await step(); void now; const name = `${c}를 당긴 뒤 ${to ? "바꾼" : "해제한"} 줄에`;
      const after = (act: () => Promise<unknown>) => async () => { await t.relink(db, l, to); await pull(c); await act(); }, acts: [string, () => Promise<unknown>][] = [["옛 상품으로 등록", register], ["대체 공급처를 정함", () => replace(sold.i, sold.x, third)]];
      if (!to) acts.push(["옛 상품으로 ORD-03", async () => { await t.point(db, [wait.item], l, x.option, l.rule); await t.move(db, wait.run, "ORD-03", `,supplier_id='${x.s}'`, owner); }]);
      for (const [what, act] of acts) { await deny(`${name} ${what}`, pulled(c), after(act)); if (c === "ALL") await killed(`${name} ${what}`, [SINGLE], after(act)); }
    }
    ok("MT15 두 번 전 연결의 상품으로 남은 주문은 함께 옮기거나 풀고, 두고 가면 거부. 등록과 대체 공급처 저장, 같은 상품 확인, X→Y→X는 받음");
  }
  { // 보낸 차수에서 제외돼 나가지 않은 주문. 줄이 끝나지 않았어도 남은 주문이다
    const { x, y } = await both(), l = await t.line(db, x), i = await t.sale(db, l), k = await t.sale(db, l), b = await t.batch(db, x.s, [i, k], "검토대기"), line = (await db.query("SELECT id FROM po_lines WHERE fulfillment_id=$1", [i.run])).rows[0].id as string;
    await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: b, order_item_id: i.item, line_id: line, reason: "재조회 실패", checked_at: new Date() }); await step(); await t.move(db, b, "PO-04", ",frozen_at=clock_timestamp()"); // 전달된 차수에서 제외되지 않은 주문만 발주전송됨으로 간다.
    { const at = await h.now(db), ev = id(), attempt = await insert(db, "delivery_attempts", { seller_id: a.seller, batch_id: b, channel: "portal", provider_app_ref: "합성", provider_event_id: id(), confirmation_kind: "webhook", confirmed_at: at }); await h.move(db, a.seller, "PO-06", b, { at, eventId: ev, set: { delivered_at: at, delivery_evidence_event_id: ev, delivery_attempt_id: attempt } }); await h.move(db, a.seller, "ORD-08", k.run, { at, set: { confirmation_wait_until: null } }); }
    await step(); same("한 주문만 나감", ["발주대기", "발주전송됨"], await states(i, k));
    for (const to of [y, null]) { const leave = () => t.turnLine(db, l, to, 1, {}); await deny(`나가지 않은 주문을 두고 ${to ? "바꿈" : "해제"}`, stays, leave); await killed(`제외된 줄 ${to ? "변경" : "해제"}`, [[LEFT, "AND NOT public.so_line_left_out(p_seller,l.id))", "AND NOT false)"]], leave); await allow("함께 옮기거나 품", async () => { same("나가지 않은 주문만", 1, (await t.relink(db, l, to)).moved); }); }
    ok("MT16 보낸 차수에서 제외돼 나가지 않은 주문은 줄이 남아 있어도 두고 갈 수 없음");
  }
  { // 같은 저장에서 연결한 뒤 취소가 들어와 보류로 끝난 주문
    const { x, y } = await both(), l = await t.line(db, x, ["발견됨"]), i = await t.sale(db, l, { waiting: true }); await step(); void x;
    const held = async () => { same("먼저 발주대기", "ORD-03", (await t.connect(db, l, y)).adopted[i.item]); const key = await t.claim(db, i.item); await t.move(db, i.run, "ORD-05"); await t.move(db, key, "CAN-02"); }; await allow("연결한 뒤 취소로 보류", held); await needed("보류로 끝난 연결", [[LINK, " OR r.state='발주보류' THEN CONTINUE", " THEN CONTINUE"]], held);
    ok("MT17 한 저장에서 연결한 뒤 취소가 들어와 보류로 끝난 주문은 받음");
  }
  { // TRN-RET-27: 나갔을 수 있는 차수에서 빠진 주문과, 재발송하지 않고 끝난 재발송
    const { x } = await both(), l = await t.line(db, x), back = (i: Placed) => async () => { await t.move(db, await t.claim(db, i.item, "return"), "RET-27"); };
    const i = await t.sale(db, l), b = await t.batch(db, x.s, [i], "전송중"); await step(); await t.before(() => t.move(db, i.run, "ORD-05")); await t.before(() => t.release(db, b, i.item)); await h.delivered(db, await t.sheet(db, x.s, b)); await t.move(db, i.run, "ORD-06"); await step(); same("빠진 주문의 이행에는 보낸 사건이 없음", ["발주대기", []], [(await t.facts(i)).state, await t.lines(i)]);
    await deny("나갔을 수 있는 차수에서 빠진 주문", { by: BACK, message: "공급처가 보냈을 수 있는" }, back(i)); await killed("나갔을 수 있는 차수에서 빠짐", [[SHIPPED, "AND public.so_run_left_sent(p_seller,p_run) THEN RETURN true", "AND false THEN RETURN true"]], back(i));
    const { i: o, x: sent } = await answered(l, x.s); await h.ship(db, { ...a } as never, { ...o, line: "" }); for (const n of ["ORD-10", "ORD-20"]) await t.move(db, o.run, n); { const at = await h.now(db); await h.move(db, a.seller, "ORD-24", o.run, { at, set: { dispatched_confirmed_at: at }, event: { terminal_time_source: "shipment_confirmation" } }); } await t.release(db, sent, o.item); await step();
    const swap = await t.claim(db, o.item, "exchange"); await t.move(db, swap, "RET-01"); await t.move(db, swap, "RET-04"); await step(); await db.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]); await t.move(db, swap, "RET-06");
    const again = { item: o.item, run: await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: o.item, supplier_id: x.s, kind: "replacement", replacement_claim_id: swap, prior_run_id: o.run, option_snapshot: {}, components_snapshot: [], state: "신규" }) } as Placed; await t.move(db, again.run, "ORD-01"); const rb = await t.batch(db, x.s, [again], "전달됨"); await step(); await t.move(db, again.run, "ORD-16"); await t.move(db, swap, "RET-08"); await step();
    await t.halt(db, again.run, "ORD-42", await t.close(db, swap, "RET-25")); await t.release(db, rb, again.item); await step(); same("재발송하지 않고 끝남", ["이행중단", "ORD-42"], [(await t.facts(again)).state, await t.last(again)]);
    await allow("재발송하지 않고 끝난 재발송이 마지막이면 서버가 가름", back(again)); await needed("TRN-ORD-42의 예외", [[BACK, "e.transition_id='TRN-ORD-42') THEN RETURN NULL", "e.transition_id='TRN-ORD-42' AND false) THEN RETURN NULL"]], back(again));
    ok("MT18 TRN-RET-27은 나갔을 수 있는 차수에서 빠진 주문에 거부, 재발송하지 않고 끝난 재발송이 마지막이면 받음");
  }
  { // 두는 것이 맞는 저장과 드문 갈래(R509)
    { // 보내는 중에 취소로 빠졌다가 풀려 돌아온 주문. 앞 차수로 이미 나갔을 수 있어 둔다(§27.6.1)
      const { x, y } = await both(), l = await t.line(db, x), i = await t.sale(db, l), go = await t.sale(db, l), b = await t.batch(db, x.s, [i], "전송중"); await step(); await t.before(() => t.move(db, i.run, "ORD-05")); await t.before(() => t.release(db, b, i.item)); await h.delivered(db, await t.sheet(db, x.s, b)); await t.move(db, i.run, "ORD-06"); await step(); const was = await t.facts(i); same("빠졌다가 돌아온 주문", ["발주대기", []], [was.state, await t.lines(i)]);
      for (const [name, to] of [["변경", y], ["해제", null]] as [string, Goods | null][]) { const keep = async () => { const r = await t.relink(db, l, to); same(`${name}: 다른 주문만 옮기고 나갔을 수 있는 주문은 그대로`, [1, was, to?.option ?? null], [r.moved, await t.facts(i), (await t.facts(go)).o]); };
        await allow(`나갔을 수 있는 차수에서 빠진 주문을 두고 ${name}`, keep); await needed(`나갔을 수 있는 차수에서 빠진 주문을 두고 ${name}`, [[LEFT, "IF public.so_run_left_sent(p_seller,o.run) THEN CONTINUE; END IF;", ""]], keep); }
    }
    { // 산 연결 X·Y 가운데 X를 골라 하나로 맞춤
      const { x, y } = await both(), l = await t.line(db, x, ["연결됨", "연결됨"]), i = await t.sale(db, l), other = (option: string, revision: number) => insert(db, "mapping_rules", { seller_id: a.seller, listing_id: l.rows[1], sales_source_id: a.source, external_product_id: l.key, option_text_exact: "옛 옵션 글", sale_option_id: option, quantity_multiplier: 1, revision, approved_by: a.user, approved_at: new Date() }); await other(y.option, 910); await step(); const was = await t.facts(i);
      const pick = async () => { await t.turnLine(db, l, x, 1, {}); same("산 연결은 새 규칙 하나, 이미 X인 주문은 그대로", [[x.option], was], [(await db.query("SELECT sale_option_id o FROM mapping_rules WHERE listing_id=ANY($1) AND retired_at IS NULL", [l.rows])).rows.map(r => r.o), await t.facts(i)]); };
      await allow("산 연결 둘 가운데 하나를 골라 새 규칙으로 맞춤", pick); await needed("산 연결 둘 가운데 하나를 고름", [[LINE, "live.sale_option_id=ALL(public.so_line_was(s,rows))", "live.sale_option_id=ANY(public.so_line_was(s,rows))"]], pick);
      const twice = async () => { await t.turnLine(db, l, x, 1, {}); await other(x.option, 911); }; await deny("같은 상품이어도 산 연결을 둘 남김", { by: LINE, message: "연결은 하나여야" }, twice); await killed("같은 상품의 산 연결 둘", [[LINE, "AND m.id<>live.id) THEN", "AND m.sale_option_id<>live.sale_option_id) THEN"]], twice);
    }
    { // 옛 옵션이 남은 채 기다리던 주문이, 해제한 저장에서 검사를 당긴 뒤 옛 상품으로 돌아옴. 연결 칸이 바뀌지 않아 이행의 사건만이 근거다
      const { x } = await both(), l = await t.line(db, x), i = await t.sale(db, l, { waiting: true }), c = await t.sale(db, l, { waiting: true }); await t.point(db, [i.item, c.item], l, x.option, l.rule); await t.claim(db, c.item); await step();
      for (const [k, name] of [[i, "ORD-03"], [c, "ORD-48"]] as const) { const back = async () => { await t.relink(db, l, null); await pull("ALL"); await t.move(db, k.run, name, `,supplier_id='${x.s}'`, owner); }; await deny(`해제 뒤 옛 옵션이 남은 주문의 ${name}`, pulled("ALL"), back); await killed(`해제 뒤 옛 옵션이 남은 주문의 ${name}`, [SINGLE], back); }
    }
    { // 앱이 퇴역 시각을 이 저장보다 이르게 적음
      const { x, y } = await both(), l = await t.line(db, x); await t.sale(db, l); await step(); const early = (to: Goods, multiplier: number) => async () => { await db.query("UPDATE mapping_rules SET retired_at=transaction_timestamp()-interval '1 second' WHERE id=$1", [l.rule]); await t.rule(db, l.key, l.rows[0]!, to.option, multiplier); await t.move(db, l.rows[0]!, "MAP-08", "", owner); }, was: [string, string, string] = ["so_line_was", "AND m.retired_at IS NOT NULL", "AND m.retired_at IS NOT NULL AND false"];
      await deny("이른 퇴역 시각으로 바꾸며 주문을 둠", stays, early(y, 1)); await killed("이른 퇴역 시각으로 바꾸며 주문을 둠", [was], early(y, 1)); await deny("이른 퇴역 시각으로 배수만 바꿈", { by: LINE, message: "수량 배수만" }, early(x, 3));
    }
    { // 새 규칙이 줄의 둘째 행에 놓임. 늦게 등록한 주문은 첫 행을 가리키므로 그 행만 보면 연결이 바뀐 것도, 지금 연결도 보이지 않는다
      const ROWS: [string, string, string] = [ORDER, "SELECT array_agg(l.id) INTO rows FROM public.so_listing_line(s,o.listing_id) l;", "rows:=ARRAY[o.listing_id];"], put = async (l: Line, to: Goods, at: number) => { await db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE listing_id=ANY($1) AND retired_at IS NULL", [l.rows]); await t.rule(db, l.key, l.rows[at]!, to.option); await t.turnLine(db, l, to, 1, { keepRule: true }); };
      { const { x, y } = await both(), z = await t.goods(), l = await t.line(db, x, ["연결됨", "연결됨"]), late = await boughtNow(l); await put(l, y, 1); await step();
        const left = async () => { await put(l, z, 1); await pull("ALL"); await late(); }; await deny("다른 행의 규칙을 바꾼 뒤 첫 행의 옛 주문을 등록", pulled("ALL"), left); await killed("다른 행의 규칙을 바꾼 뒤 첫 행의 옛 주문을 등록", [ROWS], left); }
      { const { x, y } = await both(), l = await t.line(db, x, ["연결됨", "연결됨"]), late = await boughtNow(l); await put(l, y, 0); await step();
        const back = async () => { await put(l, x, 1); await late(); }; await allow("규칙을 다른 행에 두고 돌아온 상품의 첫 행 주문을 등록", back); await needed("규칙을 다른 행에 두고 돌아온 상품의 첫 행 주문을 등록", [ROWS], back); }
    }
    ok("MT19 나갔을 수 있는 차수에서 빠진 주문을 두는 저장과 산 연결 둘 가운데 하나를 고르는 저장은 받음. 같은 상품의 산 연결 둘, 해제 뒤 옛 옵션으로 돌아온 주문, 이르게 적은 퇴역 시각은 거부. 주문이 가리키는 행이 아니라 줄 전체를 봄");
  }
  await db.query("ROLLBACK"); process.stdout.write(`상품 연결 변경과 해제 ${t.total()}건, 변이 ${tally()}개 검출\n`);
} finally { await t.e.close(); }
