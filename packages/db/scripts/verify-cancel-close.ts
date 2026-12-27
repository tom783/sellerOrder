import assert from "node:assert/strict";
import { bench, day, flush, judge, kinds, said, states, type C, type Change, type Kind, type Order, type Run, type State, without } from "./cancel-close-fixture.ts";
import { insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-171 취소가 온 주문을 끝내는 전이와 가림 기한(DB.md §29). 거부마다 그 조건을 뺀 변이에서 저장되는지 함께 본다. 격리 PG17 전용.
const e = await environment("cancelclose");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const suppliers = {} as Record<Kind, Record<string, string>>;
  for (const k of kinds) suppliers[k] = await b.save(a, async c => ({ 처음: await b.supplier(c, a, k), 다음: await b.supplier(c, a, k, "다음"), 셋째: await b.supplier(c, a, k, "셋째") }));
  const { yes, no, killed } = judge(db, b, a), guard = "so_cancel_fulfillment_guard", at = day(5);
  const cancel = (c: C, o: Order, more = {}) => b.claim(c, a, o, day(3), more);
  /** 새 취소를 열고 차례로 옮긴다. "확인"은 취소 완료를 읽은 수집, ORD는 이행, "당김"은 그때까지의 검사를 먼저 돌리는 것이다. */
  const play = (o: Order, ...names: string[]): Run => async c => { const k = await cancel(c, o); for (const n of names) await walk(c, o, k, n); return k; };
  async function walk(c: C, o: Order, k: string, n: string) { if (n === "확인") await b.collect(c, o.item, at, true); else if (n === "당김") await flush(c); else if (n === "ORD-18") await switchTo(c, o, "다음"); else if (n.startsWith("ORD")) await b.move(c, a, o.run, n, at); else await b.move(c, a, k, n, at); }

  /** TRN-ORD-18. 끝나지 않은 줄의 공급처는 이행과 같아야 하므로 답한 줄을 먼저 끝낸다(DB.md §27.6.1). */
  async function switchTo(c: C, o: { run: string; kind: Kind; swap?: string }, name: string | null) { await b.free(c, o); if (o.swap) await b.move(c, a, o.swap, "RET-21", at); await b.move(c, a, o.run, "ORD-18", at, { supplier_id: name && suppliers[o.kind][name] }); }

  // CC01: 이번에 더하거나 넓힌 전이. 표를 읽어 만들지 않고 직접 적는다.
  const planned: [string, string, string][] = [["TRN-CAN-38", "출고됨", "고객철회됨"], ["TRN-CAN-39", "감지됨", "판매처처리가능"], ["TRN-CAN-40", "감지됨", "취소완료"], ["TRN-CAN-42", "감지됨", "출고됨"], ["TRN-CAN-43", "감지됨", "취소완료"], ["TRN-CAN-44", "감지됨", "감지됨"], ["TRN-ORD-19", "공급사불가", "이행중단"], ["TRN-ORD-43", "반영확인필요", "이행중단"], ["TRN-ORD-44", "송장오류", "이행중단"]];
  for (const [t, from, to] of planned) { const r = b.rules.get(t)!; assert.deepEqual([r?.from_state, r?.to_state, r?.domain], [from, to, t.startsWith("TRN-CAN") ? "cancel" : "fulfillment"], t); }
  for (const t of ["TRN-CAN-31", "TRN-CAN-41", "TRN-ORD-40", "TRN-ORD-41", "TRN-ORD-48", "TRN-RET-20", "TRN-RET-27"]) assert.equal(b.rules.get(t), undefined, `${t}: 다른 작업의 전이`);
  process.stdout.write(`통과 CC01 새 취소 전이 6개와 이행중단 전이 3개, 범위 밖 전이 8개는 아직 없음\n`);

  // CC02: 공급처 종류 × 이행 상태 × 취소가 갈 길. 저장되는 칸을 직접 적고 나머지는 이유까지 본다.
  const orders = new Map<string, Order>(); for (const k of kinds) for (const s of states) orders.set(k + s, await b.make(a, k, s));
  const of = (k: Kind, s: State) => orders.get(k + s)!;
  const before: State[] = ["신규", "매칭필요", "발주대기", "발주보류"], stopped: State[] = ["이행중단", "중단 뒤 가림"], tracked: State[] = ["송장수령", "송장오류", "송장반영중", "반영확인필요"], shipped: State[] = [...tracked, "발송처리완료", "발송 뒤 가림"];
  const live = states.filter(s => !stopped.includes(s)), onlyNew = "이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리", notSent = "발주를 보내기 전에는 출고 중지를 확인하지 않음", soldOut = "품절로 답한 주문의 취소는 출고 중지를 묻지 않음", invoiced = "송장을 받은 주문의 취소는 출고 중지를 묻지 않음", needInvoice = "송장을 받은 주문만 바로 출고됨으로 갈 수 있음", notNew = "이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이", r51 = "R51 유효 이행 종결/취소완료 원 사건·시각 불완전", selfOnly = "자체 출고 주문의 공급사 출고 중지 확인 금지", leaveOpen = "이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음", withStop = "취소 완료를 확인한 주문은 이행중단과 함께 저장", unsent = "발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음";
  type Row2 = [string, string[], (k: Kind) => State[], (s: State, k: Kind) => string];
  const table: Row2[] = [
    ["새 취소를 읽음", [], () => [...states], () => ""],
    ["판매처에서 처리(CAN-02)", ["CAN-02"], () => before, s => stopped.includes(s) ? onlyNew : unsent],
    ["고객 철회(CAN-17)", ["CAN-17"], () => live, () => onlyNew],
    ["거부(CAN-32)", ["CAN-32"], () => live, () => onlyNew],
    ["품절 주문의 처리(CAN-39)", ["CAN-39"], () => ["공급사불가"], () => "품절로 답한 주문만 바로 판매처 처리로 갈 수 있음"],
    ...["CAN-03", "CAN-20", "CAN-23"].map((t): Row2 => [`공급처에 묻기(${t})`, [t], k => k === "self" ? [] : ["발주전송됨", "공급사확인", "출고중지요청", "출고중지됨"], (s, k) => k === "self" && (s === "발주대기" || !before.includes(s)) ? selfOnly : before.includes(s) ? notSent : s === "공급사불가" ? soldOut : shipped.includes(s) ? invoiced : onlyNew]),
    ["송장을 받은 뒤(CAN-42)", ["CAN-42"], () => shipped, () => needInvoice],
    ["출고된 뒤 거부(CAN-42·10)", ["CAN-42", "CAN-10"], () => shipped, () => needInvoice],
    ["출고된 뒤 철회(CAN-42·38)", ["CAN-42", "CAN-38"], () => shipped, () => needInvoice],
    ["반송 처리(CAN-42·22)", ["CAN-42", "CAN-22"], () => ["발송처리완료", "발송 뒤 가림"], s => tracked.includes(s) ? leaveOpen : needInvoice],
    ["출고됨인데 취소 완료만 읽음(CAN-42)", ["CAN-42", "확인"], () => ["송장반영중", "발송처리완료", "발송 뒤 가림"], s => tracked.includes(s) ? withStop : needInvoice],
    ["끝난 주문의 새 취소 완료(CAN-43)", ["CAN-43"], () => stopped, () => r51],
    ["끝난 주문의 새 취소 요청(CAN-44)", ["CAN-44"], () => stopped, () => notNew],
  ];
  let cells = 0; for (const [label, path, ok, why] of table) for (const k of kinds) for (const s of states) { const r = await b.attempt(a, play(of(k, s), ...path)); assert.equal(said(r), ok(k).includes(s) ? "저장됨" : `23514 ${why(s, k)}`, `${label} / ${k} / ${s}`); cells++; }
  // 이행까지 함께 끝나는 묶음. 앞 상태가 하나라 그 칸만 본다.
  const stops: [string, State, string[]][] = [["TRN-ORD-19", "공급사불가", ["확인", "CAN-40", "ORD-19"]], ["TRN-ORD-31", "송장수령", ["확인", "CAN-42", "ORD-31"]], ["TRN-ORD-43", "반영확인필요", ["확인", "CAN-42", "ORD-43"]], ["TRN-ORD-44", "송장오류", ["확인", "CAN-42", "ORD-44"]]];
  for (const [t, s, path] of stops) for (const k of kinds) { await yes(`${t} ${k}`, play(of(k, s), ...path)); await yes(`${t} ${k}: 이행을 먼저 씀`, play(of(k, s), "확인", path[2]!, path[1]!)); }
  process.stdout.write(`통과 CC02 공급처 ${kinds.length}종 × 이행 상태 ${states.length}개 × 취소의 길 ${table.length}개 = ${cells}칸, 이행까지 끝나는 묶음 ${stops.length}개 × ${kinds.length}종 × 쓰는 차례 2개\n`);

  // CC03: 짝이 되는 전이를 한쪽만 저장하면 거부한다. 조건을 뺀 변이도 본다.
  const needStop = "품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장", needOut = "송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요", left = "이행중단과 함께 처리하지 않은 취소가 남음", ended = "취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음", early = "반송 처리 표시는 출고됨보다 이를 수 없음";
  const drop = (from: string, to: string): Change => [guard, from, to], O = (s: State, k: Kind = "manual") => of(k, s);
  const only = (o: Order, name: string, when = at): Run => c => b.move(c, a, o.run, name, when);
  const checkConfirmed = drop("confirmed IS NOT NULL AND EXISTS", "false AND EXISTS"), checkLeft = drop("IF (stop.id IS NOT NULL OR EXISTS", "IF (false OR EXISTS");
  for (const [t, s] of [["ORD-31", "송장수령"], ["ORD-43", "반영확인필요"], ["ORD-44", "송장오류"]] as const) await no(`${t}만`, only(O(s), t), needOut, [drop(`'TRN-${t}'${t === "ORD-44" ? ") THEN\n  -- 반송" : ",'TRN-ORD-4" + (t === "ORD-31" ? "3','TRN-ORD-44') THEN\n  -- 반송" : "4') THEN\n  -- 반송")}`, `'없음'${t === "ORD-44" ? ") THEN\n  -- 반송" : ",'TRN-ORD-4" + (t === "ORD-31" ? "3','TRN-ORD-44') THEN\n  -- 반송" : "4') THEN\n  -- 반송")}`)]);
  for (const [t, s] of [["ORD-31", "송장수령"], ["ORD-43", "반영확인필요"], ["ORD-44", "송장오류"]] as const) { await no(`취소 완료를 확인했는데 ${t} 없이 CAN-42만`, play(O(s), "확인", "CAN-42"), withStop, [checkConfirmed]); await no(`새 취소를 감지됨으로 둔 채 ${t}`, play(O(s), "확인", t), left, [drop("c.order_item_id=item AND c.cancel_state='출고됨') THEN\n   RAISE EXCEPTION '송장을", "c.order_item_id=item) THEN\n   RAISE EXCEPTION '송장을"), checkLeft]); }
  await no("CAN-40만", play(O("공급사불가"), "확인", "CAN-40"), r51); await no("CAN-40만: R51이 없어도", async c => { const k = await cancel(c, O("공급사불가")); await b.collect(c, O("공급사불가").item, at, true); await b.move(c, a, k, "CAN-40", at); await c.query("SET CONSTRAINTS cancel_fulfillment_event IMMEDIATE"); }, needStop, [drop("ELSIF t='TRN-CAN-40' THEN", "ELSIF t='없음' THEN")], r51);
  await no("CAN-40과 ORD-19의 시각이 다름", async c => { const o = O("공급사불가"), k = await cancel(c, o); await b.collect(c, o.item, at, true); await b.move(c, a, k, "CAN-40", day(4)); await b.move(c, a, o.run, "ORD-19", at); }, needStop, [drop("ARRAY['TRN-ORD-19'],NEW.occurred_at", "ARRAY['TRN-ORD-19'],NULL")]);
  await no("감지됨을 둔 채 ORD-19만", play(O("공급사불가"), "확인", "ORD-19"), left, [checkLeft]);
  const handling = await b.make(a, "manual", "공급사불가"); handling.claim = await b.save(a, play(handling, "CAN-39")) as string;
  await no("판매처에서 처리 중인 취소를 둔 채 ORD-19만", async c => { await b.collect(c, handling.item, at, true); await only(handling, "ORD-19")(c); }, left, [checkLeft]);
  await yes("취소 없이 ORD-19", async c => { await b.collect(c, O("공급사불가").item, at, true); await only(O("공급사불가"), "ORD-19")(c); });
  await yes("CAN-39 뒤 다음 수집의 CAN-09와 ORD-19", async c => { for (const n of ["확인", "CAN-09", "ORD-19"]) await walk(c, handling, handling.claim, n); });
  await yes("이행중단과 반송 처리를 한 번에", play(O("송장수령"), "확인", "CAN-42", "ORD-31", "CAN-22"));
  await no("이행 없이 반송 처리", play(O("송장수령"), "CAN-42", "CAN-22"), leaveOpen, [drop("IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0", "IF false")]);
  await no("반송 처리를 출고됨보다 이르게", async c => { const k = await play(O("발송처리완료"), "CAN-42")(c) as string; await b.move(c, a, k, "CAN-22", day(4)); }, early, [drop("IF NEW.occurred_at<(SELECT max(e.occurred_at)", "IF false AND NEW.occurred_at<(SELECT max(e.occurred_at)")]);
  const terminalOut = drop("OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL", "OR f.state='수취인가림'");
  await no("이행중단 뒤 가린 주문의 CAN-42", play(O("중단 뒤 가림"), "CAN-42"), needInvoice, [terminalOut], onlyNew);
  await no("이행중단 주문의 CAN-42", play(O("이행중단"), "CAN-42"), needInvoice, [drop("ELSIF t='TRN-CAN-42' THEN", "ELSIF t='없음' THEN"), drop("IF leaves AND f.stopped_at IS NOT NULL", "IF false AND f.stopped_at IS NOT NULL")]);
  for (const t of ["CAN-43", "CAN-44"]) await no(`이행중단과 같은 transaction의 ${t}`, async c => { const o = O("공급사불가"), k = await cancel(c, o); await b.collect(c, o.item, at, true); await b.move(c, a, o.run, "ORD-19", at); await b.move(c, a, k, t, at); }, t === "CAN-44" ? left : notNew, [drop("IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN", "IF f.stopped_at IS NULL THEN"), ...(t === "CAN-44" ? [checkLeft] : [])]);
  await no("발송 뒤 가린 주문의 CAN-44", play(O("발송 뒤 가림"), "CAN-44"), notNew, [drop("IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN", "IF stop.id IS NOT NULL THEN")]);
  await no("이행중단 주문의 CAN-17", play(O("이행중단"), "CAN-17"), onlyNew, [drop("IF leaves AND f.stopped_at IS NOT NULL", "IF false AND f.stopped_at IS NOT NULL")]);
  await no("품절이 아닌 주문의 CAN-39", play(O("공급사확인"), "CAN-39"), "품절로 답한 주문만 바로 판매처 처리로 갈 수 있음", [drop("IF (f.state='공급사불가') IS NOT TRUE", "IF false")]);
  for (const t of ["CAN-03", "CAN-20", "CAN-23"]) { await no(`배정 없는 주문의 ${t}`, play(O("발주보류"), t), notSent, [drop("t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23')", `t IN (${["CAN-03", "CAN-20", "CAN-23"].map(x => x === t ? "'없음'" : `'TRN-${x}'`).join(",")})`)]); await no(`차수에만 넣은 주문의 ${t}`, play(O("발주대기"), t), notSent, [drop("'매칭필요','발주대기','발주보류')) IS NOT FALSE THEN\n   IF", "'매칭필요','발주보류')) IS NOT FALSE THEN\n   IF")]); }
  // 품절이거나 송장을 받은 뒤에는 공급처에 묻지 않는다. 상태를 하나씩 뺀 변이, 한 transaction에 이행까지 옮기는 길, 검사를 당기는 길.
  const lateOnly = (x: string): Change => { const all = ["공급사불가", "송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료"], list = (v: string[]) => `late constant text[]:=ARRAY[${v.map(y => `'${y}'`).join(",")}]`; return drop(list(all), list(all.filter(y => y !== x))); };
  for (const s of ["공급사불가", ...shipped] as State[]) for (const t of ["CAN-03", "CAN-20", "CAN-23"]) await no(`${s} 주문의 ${t}`, play(O(s), t), s === "공급사불가" ? soldOut : invoiced, [s === "발송 뒤 가림" ? drop("CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END", "shipping.state") : lateOnly(s)]);
  const asking = (o: Order, ...names: string[]): Run => async c => { if (names.some(n => /^ORD-1[05]$/.test(n))) await b.ship(c, a, o.run, at); await play(o, ...names)(c); };
  const noStop = drop("FILTER (WHERE e.to_state='이행중단')", "FILTER (WHERE false)"), noBegan = drop("IF began=ANY(late) OR reached=ANY(late)", "IF reached=ANY(late)"), noAnswers = drop("answers:=NEW.domain='fulfillment' AND", "answers:=false AND");
  for (const k of ["manual", "trade_link"] as const) {
    const sent = O("발주전송됨", k), kept = O("공급사확인", k);
    // 출고 중지 요청과 "이미 출고" 답을 한 번에 저장. 쓰는 차례를 바꾸거나 문장마다 당겨도 같다.
    for (const [label, o, names] of [["ORD-12, CAN-20, ORD-15, CAN-05", sent, ["ORD-12", "CAN-20", "ORD-15", "CAN-05"]], ["묻기를 먼저 씀", sent, ["CAN-03", "ORD-12", "ORD-15", "CAN-05"]], ["이행을 먼저 씀", sent, ["ORD-12", "ORD-15", "CAN-20", "CAN-05"]], ["공급사확인", kept, ["ORD-13", "CAN-20", "ORD-15", "CAN-05"]], ["CAN-23", sent, ["ORD-12", "CAN-23", "ORD-15", "CAN-37"]], ["취소 완료까지", sent, ["확인", "ORD-12", "CAN-20", "ORD-15", "CAN-05", "ORD-31"]]] as [string, Order, string[]][]) {
      const run = asking(o, ...names); await yes(`${k} 묻기와 답을 한 번에: ${label}`, run); if (label !== "취소 완료까지") await yes(`${k} 문장마다 당김: ${label}`, asking(o, ...names.flatMap(n => [n, "당김"])));
      assert.equal(said(await b.attempt(a, run, () => without(db, guard, " AND asked IS NOT TRUE", ""))), `23514 ${invoiced}`, `${label}: 요청에 대한 답인지 보지 않는 변이`); killed(1);
    }
    // 묻지 않고 받은 답은 그 답 뒤의 상태다. 묻는 쪽의 검사를 먼저 당겨도, 이행중단까지 가도 같다.
    await no(`${k} CAN-03과 송장`, asking(sent, "CAN-03", "ORD-10"), invoiced); await no(`${k} CAN-03을 당긴 뒤 송장`, asking(sent, "CAN-03", "당김", "ORD-10"), invoiced, [noAnswers]);
    await no(`${k} CAN-03을 당긴 뒤 품절`, asking(sent, "CAN-03", "당김", "ORD-16"), soldOut, [noAnswers]); await no(`${k} CAN-03과 품절`, asking(sent, "ORD-16", "CAN-03"), soldOut);
    await no(`${k} 송장을 받고 이행중단까지`, asking(sent, "확인", "ORD-10", "CAN-20", "CAN-05", "ORD-31"), invoiced, [noStop]);
    for (const [s, stop] of [["송장수령", "ORD-31"], ["반영확인필요", "ORD-43"], ["송장오류", "ORD-44"]] as const) for (const names of [["CAN-20", "CAN-05", stop], [stop, "CAN-20", "CAN-05"]]) await no(`${k} ${s} 주문을 ${names.join(", ")}`, play(O(s, k), "확인", ...names), invoiced, [noBegan, noStop]);
    await no(`${k} 품절 주문을 CAN-20·21과 ORD-19로`, play(O("공급사불가", k), "확인", "CAN-20", "CAN-21", "ORD-19"), soldOut, [noBegan, noStop]);
    // 철회로 닫고 대체 공급처까지 정하면 끝날 때는 발주대기다. 들어올 때의 상태를 보지 않으면 이유가 틀린다.
    await no(`${k} 품절 주문에 묻고 철회한 뒤 대체 공급처`, play(O("공급사불가", k), "CAN-03", "CAN-19", "ORD-18"), soldOut, [noBegan], notSent);
    // 앞 transaction에서 묻기 시작한 취소가 있어도 송장과 품절의 답은 저장된다.
    const waiting = await b.make(a, k, "발주전송됨"); await b.save(a, play(waiting, "CAN-03"));
    for (const n of ["ORD-10", "ORD-16"]) { const run: Run = async c => { if (n === "ORD-10") await b.ship(c, a, waiting.run, at); await only(waiting, n)(c); }; await yes(`${k} 묻는 중의 ${n}`, run); assert.match(said(await b.attempt(a, run, () => without(db, guard, "IF answers AND NOT EXISTS(", "IF false AND NOT EXISTS("))), /^23514 (품절로|송장을)/, `${n}: 함께 물었는지 보지 않는 변이`); killed(1); }
    // 교환 재발송은 지금 보내는 이행으로 본다.
    const again = await b.make(a, k, "발송처리완료"), sentAgain = await b.save(a, c => b.reship(c, a, again, suppliers[k].다음!)); await yes(`${k} 보낸 재발송의 CAN-03`, play(sentAgain, "CAN-03"));
    await b.save(a, async c => { await b.ship(c, a, sentAgain.run, at); await only(sentAgain, "ORD-10")(c); }); await no(`${k} 송장을 받은 재발송의 CAN-03`, play(sentAgain, "CAN-03"), invoiced, [lateOnly("송장수령")]);
  }
  // 보내는 중(전송중)인 차수의 취소는 저장만 한다(TRN-CAN-46). 자세한 시험은 verify-send-result.ts에 있다.
  const leaving = await b.make(a, "manual", "발주대기"); await b.save(a, c => b.sending(c, a, leaving.batch, day(0))); for (const t of ["CAN-03", "CAN-20", "CAN-23"]) await no(`보내는 중의 ${t}`, play(leaving, t), "보내기의 결과가 나오기 전에는 취소를 진행할 수 없음");
  process.stdout.write("통과 CC03 짝이 되는 전이의 한쪽만 저장, 다른 시각, 같은 transaction의 이행중단과 새 취소를 거부. 품절과 송장을 받은 뒤에는 공급처에 묻지 않고, 묻기와 그 답을 한 번에 저장하는 것은 받음\n");

  // CC04: 앞의 검사를 IMMEDIATE로 당겨 지난 뒤 나머지를 바꾸는 길과 쓰는 차례.
  const openCancel = "열린 취소 요청이 있으면 대체 공급처를 정할 수 없음", again = "이 주문에 품절로 답한 공급처는 대체 공급처로 정할 수 없음", q = O("공급사불가"), only18 = (c: C) => switchTo(c, q, "다음");
  const claimTrigger = "DROP TRIGGER cancel_fulfillment_claim ON claims", confirmTrigger = "DROP TRIGGER cancel_fulfillment_confirmed ON order_items";
  const noTrigger = async (label: string, run: Run, message: string, sql: string) => { await no(label, run, message); assert.equal(said(await b.attempt(a, run, () => db.query(sql))), "저장됨", `${label}: trigger를 뺀 변이`); killed(1); };
  await noTrigger("대체 공급처를 정하고 당긴 뒤 새 취소", async c => { await only18(c); await flush(c); await cancel(c, q); }, openCancel, claimTrigger);
  await no("새 취소를 넣고 대체 공급처", play(q, "ORD-18"), openCancel, [drop("IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e", "IF false AND EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e")]);
  await noTrigger("이행중단을 당긴 뒤 새 취소", async c => { await b.collect(c, q.item, at, true); await only(q, "ORD-19")(c); await flush(c); await cancel(c, q); }, left, claimTrigger);
  await noTrigger("출고됨을 당긴 뒤 취소 완료를 확인", play(O("송장수령"), "CAN-42", "당김", "확인"), withStop, confirmTrigger);
  await no("이행중단을 당긴 뒤 철회", play(O("송장수령"), "확인", "CAN-42", "ORD-31", "당김", "CAN-38"), ended, [drop("ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN", "ELSIF false THEN")]);
  await no("이행중단을 당긴 뒤 거부", play(O("송장수령"), "확인", "CAN-42", "ORD-31", "당김", "CAN-10"), ended, [drop("ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN", "ELSIF false THEN")]);
  await yes("이행중단을 당긴 뒤 반송 처리", play(O("송장수령"), "확인", "CAN-42", "ORD-31", "당김", "CAN-22"));
  await no("CAN-39를 당긴 뒤 대체 공급처", play(q, "CAN-39", "당김", "ORD-18"), openCancel);
  await no("CAN-39를 당긴 뒤 이행중단만", play(q, "확인", "CAN-39", "당김", "ORD-19"), left, [checkLeft]);
  await no("CAN-02를 당긴 뒤 이행중단만", play(O("발주보류"), "확인", "CAN-02", "당김", "ORD-07"), left, [checkLeft]);
  await no("대체 공급처를 당긴 뒤 품절로 답한 공급처로 되돌림", async c => { await only18(c); await flush(c); await c.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [q.run, suppliers.manual.처음]); }, again, [["so_run_supplier_guard", "IF NEW.supplier_id IS NOT NULL THEN PERFORM", "IF false THEN PERFORM"]]);
  const oneRace = async (c: C) => { await only18(c); const k = await cancel(c, q); await b.move(c, a, k, "CAN-17", at); }; await yes("대체 공급처와 함께 이미 철회된 취소", oneRace);
  process.stdout.write("통과 CC04 앞의 검사를 IMMEDIATE로 당긴 뒤 새 취소·확인 시각·철회·거부·공급처 되돌리기를 거부, trigger를 하나씩 뺀 변이가 드러남\n");

  // CC05: 품절로 답한 공급처. 그 이행에서, 그때 나간 마지막 발주 줄의 공급처다.
  const unknown = "품절로 답한 공급처를 알 수 없어 대체 공급처를 정할 수 없음", history = "so_out_of_stock_suppliers";
  const sold = (k: Kind) => b.step(k, "ORD-16")!, blankAnswer: Change = ["so_replacement_supplier_check", "array_position(answered,NULL) IS NOT NULL", "false"], sameSupplier: Change = ["so_replacement_supplier_check", "OR chosen=ANY(answered)", ""];
  /** 품절 뒤 대체 공급처로 다시 보내고 그 공급처도 품절로 답한 주문. 정하기와 보내기는 실제처럼 따로 저장한다. */
  async function twice(k: Kind): Promise<Order> { const o = await b.save(a, c => b.make2(c, a, k)), n = await b.save(a, async c => { await switchTo(c, o, "다음"); return { ...o, ...await b.place(c, a, o, k, suppliers[k].다음!) }; }); await b.save(a, async c => { await b.send(c, a, n, k, at); await b.move(c, a, n.run, sold(k), at); }); return n; }
  for (const k of kinds) {
    const o = of(k, "공급사불가"); await yes(`${k}: 다른 공급처`, c => switchTo(c, o, "다음")); await no(`${k}: 품절로 답한 공급처`, c => switchTo(c, o, "처음"), again, [sameSupplier]);
    await no(`${k}: 공급처를 비움`, c => switchTo(c, o, null), again, [["so_replacement_supplier_check", "chosen IS NULL OR ", ""]]);
    // 대체 공급처도 품절이면 둘 다 고를 수 없다.
    const both = await twice(k);
    for (const name of ["처음", "다음"]) await no(`${k}: 두 번 품절 뒤 ${name}`, c => switchTo(c, both, name), again, [sameSupplier]); await yes(`${k}: 두 번 품절 뒤 셋째`, c => switchTo(c, both, "셋째"));
    // 판매자가 대신 적은 품절(TRN-ORD-17)은 자체 출고의 답이자 미가입 공급처의 대리 입력이다. 전이가 달라도 같은 품절이다.
  }
  await no("ORD-17을 세지 않는 변이", c => switchTo(c, of("self", "공급사불가"), "처음"), again, [[history, "('TRN-ORD-16','TRN-ORD-17')", "('TRN-ORD-16')"]]);
  await no("ORD-16을 세지 않는 변이", c => switchTo(c, q, "처음"), again, [[history, "('TRN-ORD-16','TRN-ORD-17')", "('TRN-ORD-17')"]]);
  const proxy = await b.save(a, async c => { const o = await b.make2(c, a, "manual", false); await b.move(c, a, o.run, "ORD-09", day(1)); await b.move(c, a, o.run, "ORD-17", day(1), {}, { actor_type: "owner", actor_id: a.user }); return o; });
  await no("판매자가 대신 적은 미가입 공급처의 품절", c => switchTo(c, proxy, "처음"), again, [sameSupplier]);
  // 품절 뒤에 넣은 대체 공급처의 줄은 답한 줄이 아니다.
  const waiting = await b.make(a, "manual", "공급사불가");
  await no("사건 뒤에 생긴 줄", async c => { await switchTo(c, waiting, "다음"); await b.place(c, a, waiting, "manual", suppliers.manual.다음!); await c.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [waiting.run, suppliers.manual.처음]); await c.query("SET CONSTRAINTS cancel_fulfillment_event IMMEDIATE"); }, again);
  // 품절보다 먼저 넣어 두었지만 보내지 않은 줄도 답한 줄이 아니다.
  const early2 = await b.save(a, async c => { const o = await b.make2(c, a, "manual", false); const p = await b.lineOnly(c, a, o, "manual", suppliers.manual.다음!); await c.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [p.line]); await b.move(c, a, o.run, "ORD-16", day(1)); return { ...o, spare: p }; });
  await yes("품절 전에 만들어 둔 줄의 공급처", c => switchTo(c, early2, "다음")); await no("품절 전에 만들어 둔 줄이 있어도 답한 공급처", c => switchTo(c, early2, "처음"), again, [[history, "AND public.so_batch_maybe_sent(l.seller_id,l.batch_id,l.order_item_id,e.recorded_at)", ""]]);
  // 만든 때가 같은 두 줄이면 어느 쪽이 답했는지 모르므로 모두 센다.
  const tie = await twice("manual");
  await db.query("BEGIN; SET LOCAL session_replication_role=replica"); await db.query("DELETE FROM state_events WHERE fulfillment_id=$1 AND transition_id='TRN-ORD-16' AND aggregate_version<(SELECT max(aggregate_version) FROM state_events WHERE fulfillment_id=$1)", [tie.run]); await db.query("UPDATE po_lines SET created_at='2019-06-01Z' WHERE fulfillment_id=$1", [tie.run]); await db.query("COMMIT");
  for (const name of ["처음", "다음"]) await no(`만든 때가 같은 두 줄: ${name}`, c => switchTo(c, tie, name), again, [sameSupplier]);
  // 줄이 없는 품절은 조용히 지나가지 않는다.
  const bare = await b.save(a, async c => { const o = await b.order(c, a, []); await c.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [o.run, suppliers.manual.처음]); for (const t of ["ORD-01", "ORD-08", "ORD-16"]) await b.move(c, a, o.run, t, day(1)); return { ...q, ...o, kind: "manual" as Kind }; });
  await no("발주 줄이 없는 품절", c => switchTo(c, bare as Order, "다음"), unknown, [blankAnswer]);
  // 교환 재발송은 그 재발송에서 답한 품절만 센다(R387). 교환만 열려 있으면 대체 공급처를 정할 수 있다.
  const sent = await b.save(a, c => b.make2(c, a, "manual")); await b.save(a, async c => { await switchTo(c, sent, "다음"); Object.assign(sent, await b.place(c, a, sent, "manual", suppliers.manual.다음!)); });
  await b.save(a, async c => { await b.send(c, a, sent, "manual", at); await b.finish(c, a, sent, at); });
  // 재발송의 품절은 교환 불가(TRN-RET-08)와, 대체 공급처는 TRN-RET-21과 함께 저장한다(DB.md §32.2).
  const outOfStock = async (c: C, o: { run: string; swap: string }) => { await b.move(c, a, o.run, "ORD-16", at); await b.move(c, a, o.swap, "RET-08", at); };
  const first = await b.save(a, c => b.reship(c, a, sent, suppliers.manual.다음!)); await b.save(a, c => outOfStock(c, first));
  await yes("원 주문에서 품절로 답한 공급처를 재발송에 고름", c => switchTo(c, first, "처음")); await no("재발송에서 품절로 답한 공급처", c => switchTo(c, first, "다음"), again, [sameSupplier]);
  await no("재발송 건에 열린 취소가 있으면", async c => { await cancel(c, first); await switchTo(c, first, "처음"); }, openCancel, [drop("IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e", "IF false AND EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e")]);
  await b.save(a, async c => { await switchTo(c, first, "셋째"); Object.assign(first, await b.place(c, a, first, "manual", suppliers.manual.셋째!)); }); await b.save(a, async c => { await b.send(c, a, first, "manual", at); await b.finish(c, a, first, at); });
  const second = await b.save(a, c => b.reship(c, a, first, suppliers.manual.셋째!)); await b.save(a, c => outOfStock(c, second));
  await yes("두 번째 재발송은 첫 재발송의 품절을 세지 않음", c => switchTo(c, second, "다음")); await no("두 번째 재발송의 품절", c => switchTo(c, second, "셋째"), again, [sameSupplier]);
  process.stdout.write("통과 CC05 품절 이력: 공급처 3종, 대체 공급처도 품절, 대신 적은 품절, 먼저 만든 줄·나중 줄·같은 때의 줄·줄 없음, 재발송은 그 재발송의 품절만\n");

  // CC05b(DB.md §19.29.9의 5d): 품절 → 취소 감지 → 철회나 거부 → 품절. 저장마다 열린 할 일이 1건이다. 종류가 다른 두 할 일이라 한 transaction에서 닫고 여는 것은 저장하는 쪽의 몫이다. 종류 이름은 시험용이다.
  for (const back of ["CAN-18", "CAN-33"]) {
    const o = await b.make(a, "manual", "공급사불가"), task = (c: C, kind: string) => insert(c, "exceptions", { seller_id: a.seller, kind, cause_domain: "order_item", cause_id: o.item, category: "발주", immediate_action: true, state: "열림" });
    const close = (c: C, key: string) => b.move(c, a, key, "EXC-04", new Date(), { resolved_at: new Date() }), open = async () => (await db.query("SELECT array_agg(kind) k FROM exceptions WHERE cause_id=$1 AND resolved_at IS NULL", [o.item])).rows[0].k as string[];
    const soldOut = await b.save(a, c => task(c, "supplier_sold_out")); assert.deepEqual(await open(), ["supplier_sold_out"]); let approve = "", k = "";
    await b.save(a, async c => { k = await play(o, "CAN-39")(c) as string; await close(c, soldOut); approve = await task(c, "cancel_approve"); }); assert.deepEqual(await open(), ["cancel_approve"]);
    await b.save(a, async c => { await b.move(c, a, k, back, at); await close(c, approve); await task(c, "supplier_sold_out"); }); assert.deepEqual(await open(), ["supplier_sold_out"]); assert.equal((await b.facts(o)).state, "공급사불가"); await yes(`${back} 뒤 대체 공급처`, c => switchTo(c, o, "다음"));
  }
  process.stdout.write("통과 CC05b 품절과 취소를 오가도 열린 할 일은 1건, 철회나 거부 뒤에는 대체 공급처를 정할 수 있음\n");
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
