import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { one, type Placed } from "./dispatch-calendar-fixture.ts";
import { flush, insert } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";
import * as h from "./manual-handoff-fixture.ts";
import * as r from "./snapshot-remaining-fixture.ts";
import { ground, type Plan, type Result } from "./supplier-switch-fixture.ts";

// T277-206 공급처나 상품 연결을 바꿔 보내지 않은 주문을 옮기는 저장(DB.md §27.6). 옮기는 것과 두는 것, 발주보류, 일부만 빠진 발주서, 교환 재발송, 세는 수. 격리 PG17 전용.
const t = await ground("switch"), { db, a, same, ok, NEXT } = t;
/** 실제처럼 단계마다 commit하고 새 transaction을 연다. */
const step = async () => { await db.query("COMMIT"); await t.begin(); };
type Shop = Awaited<ReturnType<typeof t.shop>>;
type Case = { x?: string; i: Placed; g?: Shop; was?: string };
/** 같은 자료에서 셋을 각각 돌리고 되돌린다: 공급처 변경, 상품 연결 변경, 연결 해제 */
const kinds = ["공급처 변경", "상품 연결 변경", "연결 해제"] as const;
type Want = { fate: "move" | "sent" | "chosen" | "resend" | "busy"; closes?: string; held?: boolean; place?: boolean; stays?: boolean; mapped?: Want };
let cells = 0; const table: string[] = [];
async function cell(label: string, wanted: Want, make: (g: Shop) => Promise<Case>, shop: { from?: string; to?: string; timed?: boolean } = {}) {
  const g0 = await t.shop(db, shop), k = await make(g0), g = k.g ?? g0; await step(); const got: string[] = [];
  for (const kind of kinds) {
    const want = kind !== "공급처 변경" && wanted.mapped || wanted; await db.query("SAVEPOINT kind"); const other = await t.option(db, g.to), plan: Plan = kind === "공급처 변경" ? t.supplierPlan(g, g.to, k.was ?? g.s) : kind === "상품 연결 변경" ? { ...t.mappingPlan(g, other.option, g.to), was: k.was ?? g.s } : { ...t.unlinkPlan(g), was: k.was ?? g.s };
    const name = `${label} · ${kind}`, before = { s: await t.supplierOf(k.i), l: await t.lines(k.i), v: await one(db, "SELECT version FROM fulfillment_runs WHERE id=$1", [k.i.run]) }, r = await outcome((async () => { const v = await t.change(db, plan); await flush(db); return v; })());
    if (want.fate === "busy") same(`${name}: 저장하지 않음`, "BUSY", r.error?.code);
    else {
      assert.equal(r.error, undefined, `${name}: ${r.error?.message}`); const v = r.value as Result, now = await t.lines(k.i), state = await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [k.i.run]);
      if (want.fate !== "move") { same(`${name}: 그대로 둠`, [want.fate, before.s, before.l, before.v, []], [v.fates[k.i.item] ?? "sent", await t.supplierOf(k.i), now, await one(db, "SELECT version FROM fulfillment_runs WHERE id=$1", [k.i.run]), v.closed]); }
      else {
        const off = kind === "연결 해제", place = !off && !want.held && want.place !== false;
        same(`${name}: 옮김`, ["move", off ? null : g.to, off ? "매칭필요" : want.held ? "발주보류" : "발주대기", place ? [g.to] : [], (await t.events(k.i.run)).at(-1)], [v.fates[k.i.item], await t.supplierOf(k.i), state, now.map(l => l.s), off ? want.held ? "ORD-36" : "ORD-35" : want.held ? "ORD-47" : "ORD-46"]);
        if (place) { same(`${name}: 새 공급처의 다음 발주`, NEXT, await t.where(k.i.item)); assert.notEqual(now[0]!.b, k.x); } else same(`${name}: 배정 없음`, null, await t.batchOf(k.i.item));
        if (k.x && want.closes) same(`${name}: 빈 차수`, [[k.x], "취소됨", want.closes, want.closes === "PO-42", { "공급처 변경": "supplier_changed", "상품 연결 변경": "mapping_changed", "연결 해제": "mapping_required" }[kind]], [v.closed, await t.state(k.x), (await t.events(k.x)).at(-1), await one(db, "SELECT slot_released FROM purchase_orders WHERE id=$1", [k.x]), await one(db, "SELECT reason_code FROM state_events WHERE batch_id=$1 ORDER BY aggregate_version DESC LIMIT 1", [k.x])]);
        else same(`${name}: 닫는 차수 없음`, [], v.closed);
        if (k.x && want.stays) assert.notEqual(await t.state(k.x), "취소됨", name);
      }
    }
    got.push(kind); cells++; await db.query("ROLLBACK TO SAVEPOINT kind");
  }
  const told = (w: Want) => w.fate === "move" ? `옮김${w.closes ? `, 빈 차수 ${w.closes}` : ""}` : w.fate === "busy" ? "저장하지 않음" : "둠"; table.push(`${label} | ${told(wanted)}${wanted.mapped ? `. 연결을 바꾸거나 풀면 ${told(wanted.mapped)}` : ""}`); void got;
}
const batchOf = async (p: Promise<{ x: string; items: Placed[] }>): Promise<Case> => { const v = await p; return { x: v.x, i: v.items[0]! }; };
/** 이 주문을 발주서에서 뺀 기록. 재확인에서 빠진 것과 같다. */
const exclude = (x: string, i: Placed) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: x, order_item_id: i.item, reason: "재조회 실패", checked_at: new Date() });
/** 품절로 돌아온 주문에 대체 공급처를 고른다(TRN-ORD-18). */
async function substitute(from: string, to: string, option: string) { const { x, items } = await t.past(db, from, option, 1, "전달됨"), i = items[0]!; await step(); await t.move(db, i.run, "ORD-16"); await t.release(db, x, i.item); const v = await t.turn(db, i.run, "ORD-18", `,supplier_id='${to}'`); await t.event(db, i.run, "ORD-18", v); await t.place(db, to, t.kst(4, "16:00"), i); return i; }

try {
  await t.begin();
  { // ⑱ 옮기는 것
    await cell("차수열림, 발주 시각 전", { fate: "move", closes: "PO-42" }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00")); return { x, i: await t.order(db, g.s, x, g.option) }; });
    await cell("차수열림, 발주 시각이 지남", { fate: "move", closes: "PO-42" }, g => batchOf(t.past(db, g.s, g.option)));
    await cell("검토대기", { fate: "move", closes: "PO-35" }, g => batchOf(t.past(db, g.s, g.option, 1, "검토대기")));
    await cell("배정 없음", { fate: "move" }, async g => ({ i: await t.order(db, g.s, null, g.option) }));
    for (const reason of ["manual_handoff", "post_failed", "link_inactive"]) await cell(`전달실패, ${reason}`, { fate: "move", closes: "PO-36" }, g => batchOf(t.past(db, g.s, g.option, 1, "전달실패", reason)));
    await cell("연결이 끊겨 멈춤, 배정 없음", { fate: "move" }, async g => { const i = await t.order(db, g.s, null, g.option); await t.stop(db, g.option); return { i }; });
    await cell("연결이 끊겨 멈춤, 차수열림", { fate: "move", closes: "PO-42" }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await t.stop(db, g.option); return { x, i }; });
    await cell("발주보류, 배정 없음", { fate: "move", held: true }, async g => { const i = await t.order(db, g.s, null, g.option); await t.move(db, i.run, "ORD-05"); return { i }; });
    await cell("발주보류, 차수열림에 배정이 남음", { fate: "move", held: true, closes: "PO-42" }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await t.move(db, i.run, "ORD-05"); return { x, i }; });
    await cell("재확인에서 빠졌고 검토대기에 줄이 남음", { fate: "move", closes: "PO-35" }, async g => { const { x, items } = await t.past(db, g.s, g.option, 1, "전송전확인"), i = items[0]!; await exclude(x, i); await t.move(db, x, "PO-02"); return { i, x }; });
    await cell("재확인에서 빠졌고 남은 주문의 파일을 기다림", { fate: "move", stays: true }, async g => { const o = await t.option(db, g.s), { x } = await t.past(db, g.s, o.option), i = await t.order(db, g.s, x, g.option); await t.move(db, x, "PO-01"); await exclude(x, i); await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await t.move(db, x, "PO-07", "", { reason_code: "manual_handoff" }); return { x, i }; });
    await cell("연결이 끊긴 교환 재발송", { fate: "move" }, async g => { const i = await t.replacement(db, g.s, g.option); await t.stop(db, g.option); return { i }; });
    await cell("대체로 고른 공급처가 상품의 공급처가 된 뒤", { fate: "move" }, async g => { const mid = await t.partner(db), i = await substitute(g.s, mid, g.option); await t.release(db, (await t.batchOf(i.item))!, i.item); await db.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, mid]); return { i, was: mid }; });
    await cell("새 공급처에 발주 시각이 없음", { fate: "move", closes: "PO-42", place: false }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00")); return { x, i: await t.order(db, g.s, x, g.option) }; }, { timed: false });
    await cell("외부 공급처에서 자체 출고로", { fate: "move", closes: "PO-42" }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00")); return { x, i: await t.order(db, g.s, x, g.option) }; }, { to: "self" });
    await cell("자체 출고에서 외부 공급처로", { fate: "move", closes: "PO-42" }, async g => { const x = await t.open(db, g.s, t.kst(4, "16:00"), { channel_snapshot: "self" }); return { x, i: await t.order(db, g.s, x, g.option) }; }, { from: "self" });
    await cell("다른 상품의 주문이 남는 발주서", { fate: "move", stays: true }, async g => { const o = await t.option(db, g.s), x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await t.order(db, g.s, x, o.option); return { x, i }; });
  }
  for (const upto of ["PO-01", "전달됨"] as const) await cell(`옛 차수에서 이 주문만 다음 발주로 넘긴 뒤 옛 차수가 ${upto === "PO-01" ? "전송전확인" : "전달됨"}`, { fate: "move", closes: "PO-42" }, async g => { // 사건 없이 같은 공급처의 다른 차수로 간 주문
    const x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await t.order(db, g.s, x, (await t.option(db, g.s)).option); await step(); await t.release(db, x, i.item); const y = await t.open(db, g.s, t.kst(9, "16:00")); await t.assign(db, g.s, y, i); await step();
    await t.press(db, g.s, x); if (upto === "전달됨") { await step(); await t.move(db, x, "PO-03", ",frozen_at=clock_timestamp()"); await h.delivered(db, await t.sheet(db, g.s, x)); } return { x: y, i }; });
  { // ⑱ 두는 것과 저장하지 않는 것
    await cell("보냄", { fate: "sent" }, g => batchOf(t.past(db, g.s, g.option, 1, "전달됨")));
    await cell("발주 파일을 받음", { fate: "sent" }, async g => { const v = await batchOf(t.past(db, g.s, g.option, 1, "전달실패")); await h.download(db, await t.sheet(db, g.s, v.x!)); return v; });
    for (const reason of [null, "provider_timeout"]) await cell(`전달실패, 까닭 ${reason ?? "없음"}`, { fate: "sent" }, g => batchOf(t.past(db, g.s, g.option, 1, "전달실패", reason)));
    // 이미 나갔을 수 있는 차수에서 빠져 같은 공급처의 다음 발주에 있는 주문. 옮기면 두 곳에서 나가므로 둔다
    for (const reason of [null, "provider_timeout"]) await cell(`까닭 ${reason ?? "없는"} 전달실패에서 빠져 다음 발주에 있음(PO-39)`, { fate: "sent" }, async g => { const { x, i } = await batchOf(t.past(db, g.s, g.option, 1, "전달실패", reason)); await step(); await t.before(() => t.release(db, x!, i.item)); await t.move(db, x!, "PO-39", "", { actor_type: "owner", actor_id: a.user, reason_code: "removed_from_home" }); return { i, x: await t.place(db, g.s, NEXT, i) }; });
    // 보내는 중의 보류와 빼기는 이제 저장되지 않는다(DB.md §31). 전에 저장된 주문이 있을 때 옮기지 않는 것만 본다
    await cell("전송중에 보류됐다가 풀려 다음 발주에 있음, 앞 차수는 전달됨", { fate: "sent" }, async g => { const { x, i } = await batchOf(t.past(db, g.s, g.option, 1, "전송중")); await step(); await t.before(() => t.move(db, i.run, "ORD-05")); await h.delivered(db, await t.sheet(db, g.s, x!)); await step(); await t.move(db, i.run, "ORD-06"); await t.before(() => t.release(db, x!, i.item)); return { i, x: await t.place(db, g.s, NEXT, i) }; });
    await cell("대체 공급처를 따로 고름", { fate: "chosen", mapped: { fate: "move", closes: "PO-42" } }, async g => { const i = await substitute(g.s, await t.partner(db), g.option); return { i, x: (await t.batchOf(i.item))! }; });
    await cell("원래 공급처의 교환 재발송", { fate: "resend" }, async g => ({ i: await t.replacement(db, g.s, g.option) }));
    await cell("전송전확인", { fate: "busy" }, g => batchOf(t.past(db, g.s, g.option, 1, "전송전확인"))); await cell("전송중", { fate: "busy" }, g => batchOf(t.past(db, g.s, g.option, 1, "전송중")));
    for (const row of table) process.stdout.write(`표 ${row}\n`); ok(`SW01 옮기는 것과 두는 것 ${table.length}가지를 공급처 변경, 상품 연결 변경, 연결 해제로 ${cells}번`);
  }
  { // 공급처가 같은 상품으로 연결을 바꿈. 사건은 남고 나가는 상품이 달라진다
    const g = await t.shop(), o = await t.option(db, g.s), x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option), keep = await t.order(db, g.s, x, o.option); await step();
    await t.change(db, t.mappingPlan(g, o.option, g.s)); await step(); const e = (await db.query("SELECT reason_code r,switch_snapshot s FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-46'", [i.run])).rows[0]!;
    same("공급처가 같아도 옮긴 기록이 남음", ["mapping_changed", g.s, g.s, g.option, o.option, o.option, x, "차수열림"], [e.r, e.s.from.supplier_id, e.s.to.supplier_id, e.s.from.option_id, e.s.to.option_id, await one(db, "SELECT sale_option_id FROM order_items WHERE id=$1", [i.item]), await t.batchOf(i.item), await t.state(x)]); same("다른 주문은 그대로", x, await t.batchOf(keep.item));
    // 그때의 이름은 나중에 바꾸거나 보관해도 그대로 읽힌다
    const was = e.s; await db.query("UPDATE products SET name='새 이름' WHERE id=$1", [g.product]); await db.query("UPDATE sale_options SET name='새 옵션',retired_at=clock_timestamp() WHERE id=$1", [g.option]); await db.query("UPDATE suppliers SET name='새 공급처' WHERE id=$1", [g.s]); await step();
    same("이름이 바뀌고 보관돼도 그때의 이름", was, await one(db, "SELECT switch_snapshot FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-46'", [i.run])); assert.match(was.from.supplier_name, /^공급처 \d+$/); assert.match(was.from.product_name, /^상품 \d+$/);
    ok("SW02 공급처가 같은 연결 변경의 기록과 그때의 이름");
  }
  { // 여러 번 옮김: A → B → A. 옛 시각의 새 차수로 다시 들어간다
    const g = await t.shop(), x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await step(); await t.change(db, t.supplierPlan(g)); await step(); await t.change(db, t.supplierPlan(g, g.s, g.to)); await step();
    const back = await t.batchOf(i.item); assert.notEqual(back, x); same("42로 비운 시각에 새 차수가 들어감", [NEXT, g.s, 1, ["ORD-01", "ORD-46", "ORD-46"]], [await t.where(i.item), await t.supplierOf(i), (await t.lines(i)).length, await t.events(i.run)]);
    const p = await t.shop(), y = await t.past(db, p.s, p.option), at = await one(db, "SELECT scheduled_at::text FROM purchase_orders WHERE id=$1", [y.x]) as string; await step(); await t.change(db, t.supplierPlan(p)); await step(); same("발주 시각이 지난 42의 시각에도 새 차수가 들어감", "차수열림", await t.state(await t.open(db, p.s, at))); await step();
    // 35·36으로 닫힌 시각은 비우지 않는다
    for (const upto of ["검토대기", "전달실패"] as const) { const q = await t.shop(), z = await t.past(db, q.s, q.option, 1, upto), when = await one(db, "SELECT scheduled_at::text FROM purchase_orders WHERE id=$1", [z.x]) as string; await step(); await t.change(db, t.supplierPlan(q)); await step(); await t.deny(`${upto}에서 닫힌 시각은 다시 쓰지 못함`, { code: "23505", constraint: "purchase_orders_slot_once" }, () => t.open(db, q.s, when)); }
    ok("SW03 되돌아오기, 42로 비운 시각과 35·36으로 닫힌 시각");
  }
  { // ㉓ 보류가 풀리면 새 공급처로만 나간다
    const g = await t.shop(), x = await t.open(db, g.s, t.kst(4, "16:00")), i = await t.order(db, g.s, x, g.option); await t.move(db, i.run, "ORD-05"); await step(); await t.change(db, t.supplierPlan(g)); await step(); await t.move(db, i.run, "ORD-06"); await step();
    await t.deny("보류가 풀린 뒤 옛 공급처의 차수에 넣음", { by: "so_line_supplier_guard" }, () => t.place(db, g.s, t.kst(4, "16:00"), i)); await t.place(db, g.to, t.kst(4, "16:00"), i); await step(); same("㉓ 새 공급처의 차수에 하나", [{ b: await t.batchOf(i.item), s: g.to }], await t.lines(i)); ok("SW04 발주보류를 옮기고 풀면 옛 공급처로 나가지 않음");
  }
  { // ⑳ "아직 안 전했어요" 뒤 일부만 옮긴 발주서. 남은 주문은 새 파일로 나가고 옮긴 주문은 그 파일에 없다
    const g = await t.shop(), o = await t.option(db, g.s), { x, items: [i] } = await t.past(db, g.s, g.option), keep = await t.order(db, g.s, x, o.option), gone = await t.order(db, g.s, x, o.option); await t.move(db, x, "PO-01"); await t.move(db, x, "PO-02"); await t.move(db, x, "PO-04", ",frozen_at=clock_timestamp()"); await t.move(db, x, "PO-07", "", { reason_code: "manual_handoff" }); await step();
    const sheet = await t.sheet(db, g.s, x); await h.download(db, sheet); await step(); await h.detect(db, sheet, gone.item); await step(); same("묻는 중에는 두고 감", "sent", (await t.change(db, t.supplierPlan(g))).fates[i!.item]); await db.query("UPDATE products SET default_supplier_id=$2 WHERE id=$1", [g.product, g.s]);
    await h.notYet(db, sheet); await step(); await db.query("SAVEPOINT partial"); const r = await t.change(db, t.supplierPlan(g)); await flush(db); same("답한 뒤 새 파일을 받기 전에는 옮김", ["move", [], "전달실패"], [r.fates[i!.item], r.closed, await t.state(x)]);
    const left = await t.sheet(db, g.s, x); await h.download(db, left); await flush(db); const file = await h.current(db, left); same("⑳ 남은 주문의 새 파일에 옮긴 주문이 없음", [keep.item], (await db.query("SELECT order_item_id i FROM asset_order_items WHERE asset_id=$1", [file.asset_id])).rows.map(v => v.i)); await h.mark(db, left); await flush(db); same("⑳ 남은 주문만 나감", ["전달됨", "발주전송됨", "발주대기", g.to], [await t.state(x), await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [keep.run]), await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [i!.run]), (await t.lines(i!))[0]!.s]);
    await db.query("ROLLBACK TO SAVEPOINT partial"); await t.deny("⑳ 까닭 없이 뺀 새 파일", {}, async () => { await t.release(db, x, i!.item); const rest = await t.sheet(db, g.s, x); await h.download(db, rest); });
    // 연결을 풀거나 공급처가 같은 상품으로 바꿔 뺀 것도 근거가 된다
    for (const plan of [t.unlinkPlan(g), t.mappingPlan(g, o.option, g.s)]) { await db.query("SAVEPOINT why"); await t.change(db, plan); await flush(db); const rest = await t.sheet(db, g.s, x); await h.download(db, rest); await flush(db); same(`⑳ ${plan.reason}로 뺀 뒤의 새 파일`, [keep.item], await h.open(db, rest)); await db.query("ROLLBACK TO SAVEPOINT why"); }
    // 새 파일을 이미 받았으면 옮기지 않는다
    await h.download(db, await t.sheet(db, g.s, x)); await step(); same("새 파일을 받은 뒤에는 둠", "sent", (await t.change(db, t.supplierPlan(g))).fates[i!.item]); await step(); ok("SW05 일부만 빠진 발주서의 남은 주문이 새 파일로 나감");
  }
  { // ㉗ 연결이 끊긴 교환 재발송을 새 공급처의 차수에 넣어 보내기까지
    const g = await t.shop(), i = await t.replacement(db, g.s, g.option); await t.stop(db, g.option); await step(); await t.change(db, t.supplierPlan(g)); await step(); const n = (await t.batchOf(i.item))!; same("재발송이 새 공급처의 차수에", [g.to, NEXT], [(await t.lines(i))[0]!.s, await t.where(i.item)]); same("거래처 상품 예외가 닫힘", 0, await one(db, "SELECT count(*)::int FROM exceptions WHERE cause_id=$1 AND state<>'자동해소됨'", [g.option]));
    await t.press(db, g.to, n); await t.move(db, n, "PO-02"); await t.move(db, n, "PO-04", ",frozen_at=clock_timestamp()"); await t.move(db, n, "PO-07", "", { reason_code: "manual_handoff" }); const sheet = await t.sheet(db, g.to, n); await h.download(db, sheet); await step(); await h.mark(db, sheet); await step(); await h.confirm(db, sheet, sheet.items[0]!); await step();
    same("㉗ 재발송을 새 공급처가 확인", ["공급사확인", g.to, "전달됨"], [await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [i.run]), await t.supplierOf(i), await t.state(n)]); same("원래 이행은 옛 공급처에", g.s, await one(db, "SELECT supplier_id FROM fulfillment_runs WHERE order_item_id=$1 AND kind='primary'", [i.item])); ok("SW06 교환 재발송을 새 공급처로 보내기까지");
  }
  { // 자체 출고로 옮긴 주문이 새 차수의 출고 목록에 들고 끝까지 간다
    const g = await t.shop(db, { to: "self" }), i = await t.order(db, g.s, null, g.option); await step(); await t.change(db, t.supplierPlan(g)); await step(); const n = (await t.batchOf(i.item))!; await t.press(db, g.to, n); await t.move(db, n, "PO-30", ",frozen_at=clock_timestamp()"); await step(); await t.move(db, i.run, "ORD-37"); await step(); same("자체 출고의 목록", "확인완료", await t.state(n)); ok("SW07 자체 출고로 옮긴 주문의 출고");
  }
  await db.query("ROLLBACK");
  { // 수가 바뀌지 않음: 문서의 실제 문장. "오늘 보낸 주문"은 홈 스냅샷에서, "자리를 비운 동안"은 state_events에서 센다
    const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), documented = (label: string) => { const m = contract.split(`<!-- sql:${label} -->\n\`\`\`sql\n`); assert.equal(m.length, 2, label); const names: string[] = []; return { text: m[1]!.split("\n```")[0]!.replace(/(?<!:):([a-z_]+)/g, (_, k: string) => `$${names.includes(k) ? names.indexOf(k) + 1 : names.push(k)}`), names }; };
    const count = documented("home-count"); same("home-count의 인자", ["seller"], count.names); await t.begin(); const g = await t.shop();
    // 자동으로 어제 나간 주문 하나와 보류·대기인 주문. 기간은 사흘 앞부터 지금까지다
    const sent = await t.past(db, g.s, g.option, 1, "차수열림", null, { channel_snapshot: "trade_link", mode_snapshot: "automatic" }); await t.move(db, sent.x, "PO-01"); await t.move(db, sent.x, "PO-03", ",frozen_at=clock_timestamp()"); await h.delivered(db, await t.sheet(db, g.s, sent.x)); const wait = [await t.order(db, g.s, null, g.option), await t.order(db, g.s, null, g.option)]; await t.move(db, wait[1]!.run, "ORD-05"); await flush(db);
    await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM seller_home_visits WHERE seller_id=$1", [a.seller]); const end = await one(db, "SELECT (clock_timestamp()+interval '1 second')::text") as string; await db.query("INSERT INTO seller_home_visits(seller_id,last_opened_at,period_start_at,period_end_at) VALUES($1,$2,$3,$2)", [a.seller, end, t.kst(-3, "09:00")]); await db.query("SET LOCAL session_replication_role=origin"); await t.as("app");
    const tally = async () => { await db.query("SAVEPOINT tally"); assert.equal((await db.query(count.text, [a.seller])).rowCount, 1); const r = (await db.query("SELECT sent_day_counts s,shipped_day_counts p FROM seller_home_visits WHERE seller_id=$1", [a.seller])).rows[0]; await db.query("ROLLBACK TO SAVEPOINT tally"); return r; };
    const before = await tally(); same("자동으로 나간 주문 한 건", 1, before.s.reduce((p: number, q: number) => p + q, 0)); await t.change(db, t.supplierPlan(g)); await flush(db); same("옮긴 기록이 비운 동안의 수를 바꾸지 않음", before, await tally());
    // 기간의 처음과 끝, 그 바로 앞뒤에 걸친 옮긴 기록
    await db.query("RESET ROLE; SET LOCAL session_replication_role=replica"); for (const at of [t.kst(-3, "09:00"), `${t.day(-3)} 08:59:59.999999+09`, end]) { await db.query("UPDATE state_events SET occurred_at=$2,recorded_at=$2 WHERE fulfillment_id=ANY($1) AND transition_id IN ('TRN-ORD-46','TRN-ORD-47')", [wait.map(w => w.run), at]); same(`기간 경계 ${at}`, before, await tally()); } await db.query("SET LOCAL session_replication_role=origin"); await db.query("ROLLBACK");
    ok("SW08 '자리를 비운 동안'의 문장으로 세어도 옮긴 기록은 0건");
  }
  { // 오늘 보낸 주문: 옮기기 앞뒤에 홈 스냅샷을 새로 만들어 문서(§24.12)의 문장으로 세고 원본 표에서 센 수와 견준다
    await t.begin(); const g = await t.shop(), o = await t.option(db, g.s); await t.past(db, g.s, o.option, 2, "전달됨"); const wait = await t.past(db, g.s, g.option, 3), held = await t.order(db, g.s, null, g.option); await t.move(db, held.run, "ORD-05"); await db.query("COMMIT");
    const who = { ...a } as unknown as h.Batch, was = await r.save(db, who); await t.begin(); const moved = await t.change(db, t.supplierPlan(g)); await db.query("COMMIT"); const now = await r.save(db, who), total = (c: r.Counts) => c["합계"]!, sentIn = (c: r.Counts) => Object.values(c).reduce((n, v) => n + (v[1] ?? 0), 0);
    for (const v of [was, now]) same("스냅샷의 합계와 원본의 합계", total(v.source), total(v.stored)); same("옮긴 주문", 4, moved.moved); same("오늘 보낸 주문은 옮겨도 그대로", [total(was.stored)[1], sentIn(was.stored)], [total(now.stored)[1], sentIn(now.stored)]); assert(total(was.stored)[1]! >= 2);
    same("오늘 나갈 주문에서는 옮긴 세 건이 빠짐(새 공급처의 발주는 나흘 뒤)", 3, total(was.stored)[0]! - total(now.stored)[0]!); same("비게 된 발주서", "취소됨", await t.state(wait.x)); ok("SW09 '오늘 보낸 주문'의 문장으로 세어도 옮긴 기록은 0건");
  }
  process.stdout.write(`T277-206 옮기기 ${t.total()}건 통과\n`);
} finally { await t.e.close(); }
