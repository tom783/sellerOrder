import { GONE, LASTONLY, LEFT } from "./line-left-unsent-fixture.ts";
import { maybeGround } from "./maybe-sent-fixture.ts";
import type { Edit } from "./supplier-switch-fixture.ts";

// T277-401 받았는지 모르는 실패가 있던 차수의 주문이라도, 품절로 답한 뒤에는 대체 공급처를 정할 수 있다(DB.md §31.2). 격리 PG17 전용.
const t = await maybeGround("maybesub"), { db, ok, same, deny, allow, step, needed, killedBy, shift } = t;
const gone = { by: GONE.by, message: GONE.message }, swapped = { by: "so_run_supplier_guard", message: GONE.message };
/** 전이 표의 TRN-ORD-19 한 줄 */
const RULE19 = "('TRN-ORD-19','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),\n";

try {
  await t.begin();
  { // 품절로 답한 뒤의 대체 공급처. 계약대로 실은 주문은 모르는 실패가 있던 차수여도 모두 저장된다. 교환 재발송 건도 같다
    const EXEMPT: Edit = [LEFT, "e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at", "false AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at"]; let n = 0;
    for (const [kind, ready] of [["주문", t.plain], ["교환 재발송 건", t.exchanged]] as const) for (const [path, run] of t.REACHED) {
      const v = await ready(); await run(v); const name = `${kind}, ${path}`, third = await t.partner(db); await step();
      await allow(`${name}: 품절과 대체를 한 저장에`, async () => { await t.soldOut(v); await t.substitute(v, v.g.to); }); await t.soldOut(v); await step(); await allow(`${name}: 품절 뒤 대체를 따로`, () => t.substitute(v, v.g.to)); await needed(`${name}: 품절로 돌아온 주문을 봐주지 않음`, [EXEMPT], () => t.substitute(v, v.g.to), swapped);
      await t.substitute(v, v.g.to); await step(); same(`${name}: 대체 공급처로 감`, ["발주대기", v.g.to, false], (await db.query("SELECT state,supplier_id,so_order_left_sent(id) l FROM fulfillment_runs WHERE id=$1", [v.i.run])).rows.flatMap(r => [r.state, r.supplier_id, r.l])); n++;
      if (path !== "모르는 실패, 확실한 실패, 다시 보내 받음") continue;
      // 대체 공급처에서도 같은 규칙이다. 앞 공급처의 일은 더 묻지 않는다
      const y = await t.open(db, v.g.to, t.past()), w = { ...v, x: y, g: { ...v.g, s: v.g.to } }; await t.assign(db, v.g.to, y, v.i); await t.order(db, v.g.to, y, (await t.option(db, v.g.to)).option); await step(); await allow(`${name}: 대체 공급처에 보내기 전에는 또 옮김`, () => shift(v, third));
      await t.move(db, y, "PO-01"); await step(); await t.move(db, y, "PO-02"); await step(); await t.sendOff(y); await t.maybe(y); await deny(`${name}: 대체 공급처의 차수에서 모르는 실패 뒤 확실히 실패`, gone, () => shift(v, third)); await killedBy(`${name}: 대체 공급처의 차수에서 모르는 실패 뒤 확실히 실패`, [LASTONLY], () => shift(v, third));
      await t.resend(y); await t.got(w, y); await allow(`${name}: 그 차수를 다시 보내 받은 뒤 품절과 또 다른 대체 공급처를 한 저장에`, async () => { await t.soldOut(v); await t.substitute(v, third); }); await t.soldOut(v); await step(); await allow(`${name}: 그 차수를 다시 보내 받은 뒤 품절, 또 다른 대체 공급처`, () => t.substitute(v, third)); await step(); }
    ok(`MS02 계약대로 실은 주문은 공급처가 받기까지의 길 ${n}가지 모두에서 품절 뒤 대체 공급처를 정함. 대체 공급처에서도 같은 규칙`);
  }
  { // 공급처가 이미 받은 주문을 같은 공급처의 다음 발주에 다시 실은 자료. 실을 수 있는 주문의 조건(§27.6)을 지키면 생기지 않는다
    { const v = await t.reloaded(true); await deny("품절로 답한 주문을 다시 실어 모르는 실패 뒤 확실히 실패, 대체", swapped, () => t.substitute(v, v.g.to)); await killedBy("품절로 답한 주문을 다시 실음: 마지막 실패만 봄", [LASTONLY], () => t.substitute(v, v.g.to));
      // 공급처를 바꾸지 않고 끝내는 길은 남는다. TRN-ORD-40은 전이 표에 아직 없어(T277-144) 사본에 넣고 본다
      await allow("판매처에서 품절 취소(TRN-ORD-19)", () => t.done(v, "ORD-19")); await allow("판매처에서 발송됨(TRN-ORD-55)", () => t.done(v, "ORD-55"));
      const row = t.rules.get("TRN-ORD-19")!; same("TRN-ORD-40은 전이 표에 없음", undefined, t.rules.get("TRN-ORD-40")); t.rules.set("TRN-ORD-40", { ...row, transition_id: "TRN-ORD-40", to_state: "공급사확인" }); const back = () => t.move(db, v.i.run, "ORD-40");
      await deny("전이 표에 없는 TRN-ORD-40", { message: "허용 전이" }, back); await t.mutant("so_transition_rules", RULE19, `${RULE19}${RULE19.replace("TRN-ORD-19", "TRN-ORD-40").replace("이행중단", "공급사확인")}`, () => allow("공급처가 보낼 수 있다고 고침(TRN-ORD-40)", back)); t.rules.delete("TRN-ORD-40"); await step(); }
    { const v = await t.reloaded(false), both = async () => { await t.soldOut(v); await t.substitute(v, v.g.to); }; await deny("받은 주문을 다시 실어 모르는 실패 뒤 확실히 실패, 품절과 대체를 한 저장에", swapped, both); await killedBy("받은 주문을 다시 실음: 마지막 실패만 봄", [LASTONLY], both); await t.soldOut(v); await step(); await allow("받은 주문을 다시 실음: 품절을 먼저 저장하고 대체를 따로", () => t.substitute(v, v.g.to)); }
    ok("MS04 이미 받은 주문을 다시 실은 발주가 모르는 실패 뒤 확실히 실패하면 대체 공급처를 정하지 못하고, 품절 취소·보낼 수 있음·판매처 발송은 남음");
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-401 품절 뒤 대체 공급처 ${t.total()}건 통과, 변이 ${t.kills()}가지\n`);
} finally { await t.e.close(); }
