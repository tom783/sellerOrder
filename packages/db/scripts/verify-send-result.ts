import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { bench, day, flush, judge, said, type C, type Change, type Kind, type Order, type Run } from "./cancel-close-fixture.ts";
import { homeRoot } from "./dispatch-calendar-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { another, assign, batch as handoffBatch, claim, current, delivered, detect, download, lock, mark, move as step, notYet, release, switched, tx, type Batch, type Item } from "./manual-handoff-fixture.ts";
import { refused, sender, sure, swapped, words } from "./send-result-fixture.ts";
import { fixture, snapshot, templateContext } from "./supplier-template-test.ts";

// T277-256 발주서를 보내는 중에 알게 된 취소는 저장만 한다(TRN-CAN-46, DB.md §31). 기대값은 직접 적는다. 격리 PG17 전용.
const e = await environment("sendresult");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const t = sender(db, b, a), { play, make, at, hold } = t, { yes, no, killed } = judge(db, b, a);
  const OPEN = "so_send_result_open", GUARD = "so_send_result_guard", CANCEL = "so_cancel_fulfillment_guard", START = "so_send_start_guard", ok = "저장됨", external = ["manual", "trade_link"] as const;
  const m = (fn: string, from: string, to: string): Change => [fn, from, to], FULL = "(last_state=p.state\n";
  const other = (k: Kind, name = "다음") => b.save(a, c => b.supplier(c, a, k, name));

  // SR01: 발주서의 모습 × 공급처 종류 × 전이. 처음 보내기와 다시 보내기를 나눈다.
  // 끝나지 않은 이행의 취소 완료는 기한 검사(R51)가 먼저 거부한다. 이행중단과 함께 쓴 것은 SR02에서 본다.
  const unfinished = "R51 유효 이행 종결/취소완료 원 사건·시각 불완전";
  type Sort = "보내기 전" | "결과를 기다림" | "받지 못한 것이 확실" | "이미 보냄";
  const first = ["PO-01", "PO-03"], shown: [string, Sort, string[]][] = [
    ["차수열림", "보내기 전", []], ["전송전확인", "보내기 전", ["PO-01"]], ["검토대기", "보내기 전", ["PO-01", "PO-02"]],
    ["전송중(처음, TRN-PO-03)", "결과를 기다림", first], ["전송중(처음, TRN-PO-04)", "결과를 기다림", ["PO-01", "PO-02", "PO-04"]],
    ["사람확인대기", "결과를 기다림", [...first, "PO-09"]], ["판매자발송대기", "결과를 기다림", [...first, "PO-18"]], ["방확인대기", "결과를 기다림", [...first, "PO-18", "PO-20"]],
    ...sure.map((r): [string, Sort, string[]] => [`전달실패(${r})`, "받지 못한 것이 확실", [...first, `PO-07:${r}`]]),
    ["전달실패(까닭 없음)", "결과를 기다림", [...first, "PO-07"]], ["전달실패(모르는 까닭)", "결과를 기다림", [...first, "PO-07:delivery_unknown"]], ["전달실패(사람 확인을 기다리다 끝남)", "결과를 기다림", [...first, "PO-09", "PO-16:manual_handoff"]],
    ["전송중(확실한 실패 뒤 다시)", "결과를 기다림", [...first, "PO-07:post_failed", "PO-08"]], ["전송중(모르는 실패 뒤 다시)", "결과를 기다림", [...first, "PO-07", "PO-08"]],
    ["전달실패(다시 보내다 확실히 실패)", "받지 못한 것이 확실", [...first, "PO-07:post_failed", "PO-08", "PO-07:post_failed"]], ["전달실패(확실한 실패 뒤 다시 보내다 모름)", "결과를 기다림", [...first, "PO-07:post_failed", "PO-08", "PO-07"]],
    // 앞 시도를 모른 채 다시 보내다 확실히 실패하면 앞 시도까지 받지 않은 것으로 읽힌다. 정상 서버는 모르는 실패를 적지 않는다(§31.2의 한계).
    ["전달실패(모르는 실패 뒤 다시 보내다 확실)", "받지 못한 것이 확실", [...first, "PO-07", "PO-08", "PO-07:post_failed"]],
    ["전달됨", "이미 보냄", [...first, "PO-06", "ORD-08"]], ["전달됨인데 발주대기", "결과를 기다림", [...first, "PO-06"]], ["전송중인데 발주전송됨", "결과를 기다림", [...first, "ORD-08"]], ["전달실패(까닭 없음)인데 발주전송됨", "결과를 기다림", [...first, "ORD-08", "PO-07"]],
    ["무응답", "이미 보냄", [...first, "PO-06", "ORD-08", "PO-12"]], ["전송중(전달된 뒤 다시, TRN-PO-14)", "이미 보냄", [...first, "PO-06", "ORD-08", "PO-12", "PO-14"]], ["전달실패(전달된 뒤 다시 보내다 모름)", "이미 보냄", [...first, "PO-06", "ORD-08", "PO-12", "PO-14", "PO-07"]],
    ["확인완료", "이미 보냄", [...first, "PO-06", "ORD-08", "ORD-09", "회신", "PO-11"]], ["링크잠김", "이미 보냄", [...first, "PO-06", "ORD-08", "ORD-09", "회신", "PO-11", "PO-26"]], ["링크만료", "이미 보냄", [...first, "PO-06", "ORD-08", "ORD-09", "회신", "PO-11", "PO-26", "PO-27"]],
  ];
  const asks = ["CAN-03", "CAN-20", "CAN-23"], acts: [string, (o: Order, waiting: boolean) => Run][] = [
    ["TRN-ORD-05", hold], ["빼기", o => t.drop(o)], ["TRN-CAN-01", (o, waiting) => play(o, "확인", "CAN-01", ...(waiting ? ["ORD-05", "ORD-07"] : []))], ["TRN-CAN-02", (o, waiting) => play(o, "CAN-02", ...(waiting ? ["ORD-05"] : []))],
    ...asks.map((n): [string, (o: Order) => Run] => [`TRN-${n}`, o => play(o, n)]), ["TRN-CAN-17", o => play(o, "CAN-17")], ["TRN-CAN-32", o => play(o, "CAN-32")]];
  const all3 = (x: string) => ({ "TRN-CAN-03": x, "TRN-CAN-20": x, "TRN-CAN-23": x }), free = { "TRN-CAN-17": ok, "TRN-CAN-32": ok };
  const early = { "TRN-ORD-05": ok, 빼기: ok, "TRN-CAN-01": ok, "TRN-CAN-02": ok, ...all3(refused(words.notSent)), ...free };
  const want: Record<Sort, Record<string, string>> = { "보내기 전": early, "받지 못한 것이 확실": early,
    "결과를 기다림": { "TRN-ORD-05": refused(words.hold), 빼기: refused(words.leave), "TRN-CAN-01": refused(words.cancel), "TRN-CAN-02": refused(words.cancel), ...all3(refused(words.cancel)), ...free },
    "이미 보냄": { "TRN-ORD-05": refused("허용 전이/버전 증분 위반"), 빼기: ok, "TRN-CAN-01": refused(unfinished), "TRN-CAN-02": refused(words.sent), ...all3(ok), ...free } };
  let cells = 0; const orders = new Map<string, Order>();
  for (const k of external) for (const [label, sort, steps] of shown) {
    const o = await make(k, ...steps); orders.set(`${k} ${label}`, o); const state = (await b.facts(o)).state as string, waiting = state === "발주대기";
    for (const [name, act] of acts) { let w = want[sort][name]!; if (name === "TRN-ORD-05" && !waiting) w = refused("허용 전이/버전 증분 위반"); assert.equal(said(await b.attempt(a, act(o, waiting))), w, `${label} / ${k} / ${name}`); cells++; }
  }
  // 자체 출고에는 보내는 중이 없다. 확정하면 곧 출고할 목록이다.
  const selfOnly = refused("자체 출고 주문의 공급사 출고 중지 확인 금지"), selfWant = { ...early, ...all3(selfOnly) };
  for (const [label, steps, w] of [["차수열림", [], selfWant], ["전송전확인", ["PO-01"], selfWant]] as [string, string[], Record<string, string>][]) { const o = await make("self", ...steps); for (const [name, act] of acts) { assert.equal(said(await b.attempt(a, act(o, true))), w[name], `자체 ${label} / ${name}`); cells++; } }
  { const o = await b.make(a, "self", "공급사확인"), w: Record<string, string> = { "TRN-ORD-05": refused("허용 전이/버전 증분 위반"), 빼기: refused("출고가 진행 중인 주문의 자체 출고 배정 변경 금지"), "TRN-CAN-01": refused(unfinished), "TRN-CAN-02": refused(words.sent), ...all3(selfOnly), ...free }; for (const [name, act] of acts) { assert.equal(said(await b.attempt(a, act(o, false))), w[name], `자체 출고할 목록 / ${name}`); cells++; } await yes("출고할 목록의 취소는 TRN-CAN-28", play(o, "ORD-13", "CAN-28")); }
  // 배정이 풀린 발주대기 주문과 취소된 차수.
  for (const k of external) { const o = await make(k, ...first, "PO-07:post_failed", "빼기", "PO-36"); for (const [name, act] of acts) if (name !== "빼기") { assert.equal(said(await b.attempt(a, act(o, true))), early[name as keyof typeof early], `취소된 차수에서 빠짐 / ${name}`); cells++; } }
  process.stdout.write(`통과 SR01 발주서의 모습 ${shown.length}가지 × 공급처 2종과 자체 출고 3가지 × 전이 ${acts.length}개 = ${cells}칸\n`);
  const O = (label: string, k: Kind = "manual") => { const o = orders.get(`${k} ${label}`); assert(o, label); return o; }, flying = O("전송중(처음, TRN-PO-03)"), unsure = O("전달실패(까닭 없음)");

  // SR02: 규칙마다 그 조건을 뺀 변이.
  const noHold = m(GUARD, "RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주를 보류할 수 없음' USING ERRCODE='23514'", "RETURN NULL"), noLeave = m(GUARD, "IF public.so_send_result_open(s,line) THEN", "IF false THEN"), noCancel = m(GUARD, "IF TG_TABLE_NAME='claims' THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'", "IF TG_TABLE_NAME='claims' THEN RETURN NULL");
  await no("보류", play(flying, "ORD-05"), words.hold, [noHold]); await no("빼기", t.drop(flying), words.leave, [noLeave]); await no("CAN-02와 ORD-05", play(flying, "CAN-02", "ORD-05"), words.cancel, [noCancel, noHold]);
  // 취소의 묻기는 두 함수가 함께 막는다. 쓰는 순간의 검사가 없어도 commit의 검사가 거부하고, 옛 예외가 살아나면 저장된다.
  const lateAsk = m(CANCEL, "IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN", "IF false THEN");
  for (const n of asks) { await no(`${n}: commit의 검사만`, play(flying, n), words.cancel, [noCancel], words.notSent); await no(`${n}: 둘 다 뺌`, play(flying, n), words.cancel, [noCancel, lateAsk]); }
  const states4 = ["전송중", "사람확인대기", "판매자발송대기", "방확인대기"], list = (x: string[]) => `ARRAY[${x.map(v => `'${v}'`).join(",")}]`;
  for (const [s, label] of [["전송중", "전송중(처음, TRN-PO-03)"], ["사람확인대기", "사람확인대기"], ["판매자발송대기", "판매자발송대기"], ["방확인대기", "방확인대기"]] as const) {
    // 발주대기인 주문은 "받은 차수"의 조건이 함께 막으므로 그것까지 빼야 드러난다. 상태 목록만 보는 것은 이행이 앞서 적힌 주문과 옛 보류다(SR06·SR08).
    await no(`상태 목록의 ${s}`, play(O(label), "ORD-05"), words.hold, [m(OPEN, list(states4), list(states4.filter(x => x !== s))), m(OPEN, " OR p.state NOT IN ('전달실패','취소됨'))", ")")]); }
  await no("전송중인데 발주전송됨: 상태 목록만", play(O("전송중인데 발주전송됨"), "CAN-03"), words.cancel, [m(OPEN, list(states4), list(states4.slice(1)))]);
  await no("전송중인데 발주전송됨: 한 번도 전달되지 않음", play(O("전송중인데 발주전송됨"), "CAN-03"), words.cancel, [m(OPEN, "ELSIF NOT (sending OR unsure) OR", "ELSIF true OR")]);
  await no("모르는 실패", play(unsure, "ORD-05"), words.hold, [m(OPEN, "sending OR unsure OR p.delivered_at", "sending OR p.delivered_at")]); await no("모르는 실패인데 발주전송됨", play(O("전달실패(까닭 없음)인데 발주전송됨"), "CAN-03"), words.cancel, [m(OPEN, "NOT (sending OR unsure) OR", "NOT sending OR")]);
  await no("이행을 고치기 전의 상태로 봄", play(unsure, "ORD-05"), words.hold, [m(GUARD, "so_send_result_open(s,l.id,was)", "so_send_result_open(s,l.id)")]);
  await no("사람 확인을 기다리다 끝난 실패", play(O("전달실패(사람 확인을 기다리다 끝남)"), "ORD-05"), words.hold, [m(OPEN, "k.transition_id='TRN-PO-07' AND ", "")]);
  await no("모르는 까닭", play(O("전달실패(모르는 까닭)"), "ORD-05"), words.hold, [m(OPEN, "AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')", "")]);
  await no("마지막 실패를 봄", play(O("전달실패(확실한 실패 뒤 다시 보내다 모름)"), "ORD-05"), words.hold, [m(OPEN, "k.from_state<>'전달실패' ORDER BY k.aggregate_version DESC", "k.from_state<>'전달실패' ORDER BY k.aggregate_version")]);
  await no("전달됨인데 발주대기", play(O("전달됨인데 발주대기"), "ORD-05"), words.hold, [m(OPEN, " OR p.delivered_at IS NOT NULL OR p.state NOT IN ('전달실패','취소됨'))", ")")]);
  /** 규칙이 없으면 통과해야 할 것이 막힌다. */
  const needed = async (label: string, run: Run, change: Change, message: string) => { await yes(label, run); const r = said(await b.attempt(a, run, () => swapped(db, ...change))); assert.equal(r, refused(message), `${label}: 변이에서 ${r}`); killed(1); };
  for (const r of sure) await needed(`확실한 실패 ${r}`, play(O(`전달실패(${r})`), "ORD-05", "CAN-02", "빼기"), m(OPEN, `IN (${sure.map(x => `'${x}'`).join(",")})`, `IN (${sure.map(x => x === r ? "'없음'" : `'${x}'`).join(",")})`), words.hold);
  await needed("전달된 뒤 다시 보내는 중", play(O("전송중(전달된 뒤 다시, TRN-PO-14)"), "CAN-03"), m(OPEN, "OR p.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.to_state='전달됨') THEN RETURN false", "THEN RETURN false"), words.cancel);
  for (const s of ["차수열림", "전송전확인", "검토대기"]) await needed(`${s}의 취소`, play(O(s), "CAN-02", "ORD-05", "빼기"), m(OPEN, "p.state IN ('차수열림','전송전확인','검토대기')", `p.state IN (${["차수열림", "전송전확인", "검토대기"].map(x => x === s ? "'없음'" : `'${x}'`).join(",")})`), words.cancel);
  { // 근거 시각을 남기지 않은 전달됨. 사건이 전달을 말한다.
    const o = await make("manual", ...first, "PO-06", "ORD-08", "PO-12", "PO-14"); await t.plant("UPDATE purchase_orders SET delivered_at=NULL,delivery_evidence_event_id=NULL,delivery_attempt_id=NULL WHERE id=$1", [o.batch]); await needed("전달 시각이 없는 옛 전달", play(o, "CAN-03"), m(OPEN, " OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.to_state='전달됨') THEN", " THEN"), words.cancel); }
  { // 이력이 아니라 지금 상태로 보는 TRN-CAN-01·02.
    const sentNow = O("전달됨"), sentRule = m(CANCEL, "IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN", "IF false THEN"); await no("보낸 뒤의 CAN-02", play(sentNow, "CAN-02"), words.sent, [sentRule]);
    await no("보낸 뒤의 CAN-01만", play(sentNow, "확인", "CAN-01"), unfinished); for (const n of ["CAN-02", "CAN-01"]) { const s = await b.make(a, "manual", "공급사불가"); await no(`품절 주문의 ${n}과 이행중단`, play(s, "확인", n, ...(n === "CAN-02" ? ["CAN-09"] : []), "ORD-19"), words.sent, [m(CANCEL, "WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state ", "")]); }
    const masked = await b.make(a, "manual", "발송 뒤 가림"); await no("발송 뒤 가린 주문의 CAN-02", play(masked, "CAN-02"), words.sent, [m(CANCEL, "WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;\n  IF reached NOT", "ELSE shipping.state END;\n  IF reached NOT")]);
    { // 끝난 이행만 남은 주문. 발송으로 끝나고 ended_at까지 찬 원 이행, 재발송까지 발송으로 끝난 주문도 보낸 주문이다. 살아 있는 이행만 보면 저장된다.
      const alive = m(CANCEL, "ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;\n  reached:=", "AND r.ended_at IS NULL ORDER BY r.created_at DESC,r.id LIMIT 1;\n  reached:="), end = (o: Order) => b.save(a, async c => { await b.free(c, o); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [o.run]); });
      for (const k of ["self", ...external] as const) for (const s of ["발송처리완료", "발송 뒤 가림"] as const) { const o = await b.make(a, k, s); await end(o); await no(`${k} ${s}, ended_at이 참: CAN-02`, play(o, "CAN-02"), words.sent, [alive]); await no(`${k} ${s}, ended_at이 참: CAN-01`, play(o, "확인", "CAN-01"), unfinished); await yes(`${k} ${s}, ended_at이 참: CAN-42`, play(o, "CAN-42")); }
      for (const k of external) { const o = await b.make(a, k, "발송처리완료"), to = await other(k), swap = await b.save(a, c => b.reship(c, a, o, to)); await b.save(a, c => b.finish(c, a, swap, day(8))); await no(`${k} 재발송도 발송: CAN-02`, play(swap, "CAN-02"), words.sent, [sentRule]); await end(swap); await no(`${k} 재발송도 발송, ended_at이 참: CAN-02`, play(swap, "CAN-02"), words.sent, [alive]); } }
    for (const [s, path] of [["매칭필요", ["CAN-02"]], ["매칭필요", ["확인", "CAN-01", "ORD-34"]], ["발주보류", ["CAN-02", "CAN-09", "ORD-07"]], ["발주보류", ["확인", "ORD-07", "CAN-01"]], ["신규", ["CAN-02", "ORD-04"]]] as const) { const o = await b.make(a, "manual", s); await yes(`${s}의 ${path.join(", ")}`, play(o, ...path)); } }
  { // 전달실패로 들어간 사건이 없는 옛 자료. 까닭을 모르므로 결과를 기다리는 것으로 본다. 보내기 전에 취소된 차수는 아니다.
    const rule = "ORDER BY k.aggregate_version DESC LIMIT 1),p.state='전달실패')", other = (v: string) => m(OPEN, rule, rule.replace("p.state='전달실패'", v));
    /** 검토대기의 차수를 정한 상태로 심는다. event를 주면 그 판의 사건도 심어 빠진 사건이 없게 한다. */
    const old = async (state: string, event?: [name: string, from: string]) => { const o = await make("manual", "PO-01", "PO-02"); await t.plant(`UPDATE purchase_orders SET state=$2${event ? ",version=version+1" : ""} WHERE id=$1`, [o.batch, state]); if (event) await t.plant("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) SELECT seller_id,'batch',id,$2,$3,state,version,'system',now(),'T277-401',gen_random_uuid() FROM purchase_orders WHERE id=$1", [o.batch, ...event]); return o; };
    await no("답한 사건만 있는 전달실패", play(await old("전달실패", ["TRN-PO-33", "전달실패"]), "ORD-05"), words.hold, [other("false")]);
    await needed("전달실패가 없던 취소된 차수", play(await old("취소됨", ["TRN-PO-35", "검토대기"]), "ORD-05"), other("true"), words.hold);
    // 사건이 빠졌으면 까닭을 읽기 전에 보내는 중으로 본다. 그 조건과 위의 기본값을 함께 빼야 저장된다.
    for (const s of ["전달실패", "취소됨"]) await no(`사건이 빠진 ${s}`, play(await old(s), "ORD-05"), words.hold, [m(OPEN, FULL, `false AND ${FULL}`), other("false")]); }
  process.stdout.write("통과 SR02 거부와 통과의 조건을 하나씩 뺀 변이가 드러남\n");

  // SR03: 결과와 뒤 전이를 한 transaction에 쓰는 차례. 결과를 먼저 쓰면 받고, 먼저 빼거나 보류하면 거부한다. 문장마다 검사를 당겨도 같다.
  const review = O("검토대기"), resend = O("전송중(확실한 실패 뒤 다시)"), flows: [string, Order, string[], string][] = [
    ["성공 뒤 CAN-03", flying, ["PO-06", "ORD-08", "CAN-03"], ok], ["성공 뒤 CAN-20", flying, ["감지", "PO-06", "ORD-08", "ORD-12", "CAN-20"], ok], ["성공 뒤 CAN-23", flying, ["PO-06", "ORD-08", "ORD-12", "CAN-23"], ok], ["이행을 성공보다 먼저", flying, ["ORD-08", "PO-06", "CAN-03"], ok],
    ["묻기를 성공보다 먼저", flying, ["ORD-08", "CAN-03", "PO-06"], refused(words.cancel)], ["묻기를 이행보다 먼저", flying, ["PO-06", "CAN-03", "ORD-08"], refused(words.cancel)], ["묻기를 맨 먼저", flying, ["CAN-03", "PO-06", "ORD-08"], refused(words.cancel)],
    ["성공 뒤 CAN-02", flying, ["PO-06", "ORD-08", "CAN-02"], refused(words.sent)],
    ["확실한 실패 뒤 보류", flying, ["PO-07:post_failed", "ORD-05", "CAN-02", "빼기"], ok], ["확실한 실패 뒤 취소를 먼저", flying, ["감지", "PO-07:manual_handoff", "CAN-02", "빼기", "ORD-05"], ok], ["확실한 실패 뒤 취소 완료", flying, ["확인", "PO-07:link_inactive", "ORD-05", "CAN-01", "ORD-07", "빼기"], ok],
    ["보류를 실패보다 먼저", flying, ["ORD-05", "PO-07:post_failed"], refused(words.hold)], ["빼기를 실패보다 먼저", flying, ["빼기", "PO-07:post_failed"], refused(words.leave)], ["취소를 실패보다 먼저", flying, ["CAN-02", "PO-07:post_failed", "ORD-05"], refused(words.cancel)],
    ["모르는 실패 뒤 보류", flying, ["PO-07", "ORD-05"], refused(words.hold)], ["모르는 실패 뒤 빼기", flying, ["PO-07", "빼기"], refused(words.leave)],
    ["보류·빼기 뒤 보내기 시작", review, ["ORD-05", "CAN-02", "빼기", "PO-04"], ok], ["빼기 뒤 보내기 시작", review, ["빼기", "PO-04"], ok], ["보내기 시작 뒤 보류", review, ["PO-04", "ORD-05"], refused(words.hold)], ["보내기 시작 뒤 빼기", review, ["PO-04", "빼기"], refused(words.leave)], ["보내기 시작 뒤 CAN-02", review, ["감지", "PO-04", "CAN-02"], refused(words.cancel)],
    ["줄을 남긴 보류 뒤 보내기 시작", review, ["ORD-05", "CAN-02", "PO-04"], refused(words.start)], ["보내기 시작 뒤 감지만", review, ["PO-04", "감지"], ok], ["감지 뒤 보내기 시작", review, ["감지", "PO-04"], ok],
    ["다시 보내기 시작 뒤 보류", O("전달실패(post_failed)"), ["PO-08", "ORD-05"], refused(words.hold)], ["다시 보내다 성공 뒤 CAN-03", resend, ["PO-06", "ORD-08", "CAN-03"], ok], ["다시 보내다 확실한 실패 뒤 보류", resend, ["PO-07:post_failed", "ORD-05", "CAN-02", "빼기"], ok], ["다시 보내는 중 철회", resend, ["CAN-17"], ok],
  ];
  for (const [label, o, names, w] of flows) { assert.equal(said(await b.attempt(a, play(o, ...names))), w, label); assert.equal(said(await b.attempt(a, play(o, ...names.flatMap(n => [n, "당김"])))).replace(/^23514 R51.*$/, "R51"), names.includes("CAN-01") ? "R51" : w, `${label}: 문장마다 당김`); }
  // 상태만 바꾸고 까닭이 든 사건을 뒤로 미룬 저장. 앞 시도의 확실한 까닭으로 지나가지 못한다.
  const half: Run = async c => { await c.query("UPDATE purchase_orders SET state='전달실패',version=version+1 WHERE id=$1", [resend.batch]); await play(resend, "ORD-05")(c); const v = (await c.query("SELECT version v FROM purchase_orders WHERE id=$1", [resend.batch])).rows[0].v; await insert(c, "state_events", { seller_id: a.seller, domain: "batch", batch_id: resend.batch, transition_id: "TRN-PO-07", from_state: "전송중", to_state: "전달실패", aggregate_version: v, actor_type: "system", occurred_at: at, policy_revision: "T277-256", correlation_id: id() }); };
  await no("사건보다 먼저 보류", half, words.hold, [m(OPEN, FULL, `false AND ${FULL}`)]);
  // 대표의 "빼기"(TRN-PO-39). 상태를 먼저 취소됨으로 바꿔도 모르는 실패면 줄을 끝내지 못한다.
  const owner = { actor_type: "owner", actor_id: a.user }, out = (o: Order, stateFirst: boolean, reason = "removed_from_home"): Run => async c => { const close = () => b.move(c, a, o.batch, "PO-39", at, {}, { ...owner, reason_code: reason }); if (stateFirst) await close(); await t.drop(o)(c); if (!stateFirst) await close(); };
  for (const k of external) for (const r of sure) { const o = O(`전달실패(${r})`, k); for (const f of [true, false]) await yes(`빼기 ${k} ${r} ${f}`, out(o, f)); }
  for (const f of [true, false]) await no("모르는 실패의 빼기(PO-39)", out(unsure, f), words.leave, [noLeave]); await no("모르는 실패에서 상태를 먼저 바꾼 빼기", out(unsure, true), words.leave, [m(OPEN, "IF NOT sending AND p.state IN ('전달실패','취소됨') THEN", "IF NOT sending AND p.state='전달실패' THEN")]);
  process.stdout.write(`통과 SR03 결과와 뒤 전이의 차례 ${flows.length}가지를 그대로와 문장마다 당겨서, 사건을 미룬 저장, 대표의 빼기\n`);

  // SR04: 카드 ③. 재확인에서 뺀 주문, 연결되지 않은 주문, 품절로 돌아온 주문, 교환 재발송.
  { const o = await make("manual", "PO-01", "제외", "PO-03"); await needed("재확인에서 제외된 주문의 취소", play(o, "CAN-02", "ORD-05", "빼기"), m(OPEN, "RETURN NOT public.so_line_left_out(p_seller,l.id)", "RETURN true"), words.cancel);
    const next = await other("manual"), sold = await make("manual", ...first, "PO-06", "ORD-08"); await b.save(a, play(sold, "ORD-16")); await b.save(a, async c => { await t.drop(sold)(c); await b.move(c, a, sold.run, "ORD-18", at, { supplier_id: next }); }); for (const n of ["PO-12", "PO-14"]) await b.save(a, play(sold, n));
    await yes("품절로 돌아온 주문의 취소(배정 없음)", play(sold, "CAN-02", "ORD-05")); const again = await b.save(a, c => b.place(c, a, sold, "manual", next)), moved = { ...sold, ...again }; await yes("대체 공급처의 열린 차수에서", play(moved, "CAN-02", "ORD-05", "빼기")); for (const n of first) await b.save(a, play(moved, n)); await no("대체 공급처로 보내는 중", play(moved, "CAN-02", "ORD-05"), words.cancel, [noCancel, noHold]);
    // 품절로 돌아왔는데 옛 줄이 살아 있는 자료. 지금은 공급처가 같을 때만 저장될 수 있어 심는다.
    const stay = await make("manual", ...first, "PO-06", "ORD-08"); await b.save(a, play(stay, "ORD-16")); await b.save(a, async c => { await t.drop(stay)(c); await b.move(c, a, stay.run, "ORD-18", at, { supplier_id: next }); }); await t.plant("UPDATE po_lines SET ended_at=NULL WHERE id=$1", [stay.line]); await needed("품절로 돌아온 주문의 옛 줄", t.line(stay), m(OPEN, "e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at) THEN RETURN false", "false) THEN RETURN false"), words.leave); }
  for (const k of external) {
    const to = await other(k), was = await b.make(a, k, "발송처리완료"), swap = await b.save(a, async c => { await b.free(c, was); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [was.run]); const claim = await insert(c, "claims", { seller_id: a.seller, order_item_id: was.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind: "exchange", external_status_raw: "합성", observed_at: at, return_state: "접수감지" }); await b.approve(c, a, claim, at); const run = await insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: was.item, supplier_id: to, kind: "replacement", replacement_claim_id: claim, prior_run_id: was.run, option_snapshot: {}, components_snapshot: [], state: "신규" }); await b.move(c, a, run, "ORD-01", at); return { ...was, run, swap: claim, ...await b.place(c, a, { item: was.item, run }, k, to) }; });
    await yes(`${k} 보내기 전 재발송의 보류`, play(swap, "감지", "ORD-05")); await no(`${k} 보내기 전 재발송에 CAN-42 거부`, play(swap, "CAN-42"), "송장을 받기 전의 취소는 교환 재발송의 이행으로 판단");
    for (const n of first) await b.save(a, play(swap, n)); await no(`${k} 보내는 중인 재발송의 보류`, play(swap, "감지", "ORD-05"), words.hold, [noHold]); await no(`${k} 보내는 중인 재발송의 빼기`, t.drop(swap), words.leave, [noLeave]);
    await no(`${k} 재발송을 보내는 중에 온 취소는 결과를 기다림(CAN-42)`, play(swap, "CAN-42"), words.cancel,
      [m(GUARD, "(TG_TABLE_NAME='claims' OR l.fulfillment_id=NEW.id)", `l.fulfillment_id='${was.run}'`)], "송장을 받기 전의 취소는 교환 재발송의 이행으로 판단"); await yes(`${k} 보내는 중의 철회`, play(swap, "CAN-17"));
    await no(`${k} 재발송을 보냈지만 송장 받기 전 CAN-42 거부`, play(swap, "PO-06", "ORD-08", "CAN-42"), "송장을 받기 전의 취소는 교환 재발송의 이행으로 판단"); await yes(`${k} 재발송이 확실히 실패한 뒤 보류`, play(swap, "감지", "PO-07:post_failed", "ORD-05", "빼기"));
    // 원 이행은 발송으로 끝나고 재발송은 앞에서 이미 이행중단으로 끝난 주문의 취소는 TRN-CAN-42로만 간다(DB.md §32.6).
    const past = "이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음", spent = m(CANCEL, "IF shipping.kind='replacement' AND shipping.stopped_at IS NOT NULL", "IF false");
    await b.save(a, play(swap, "PO-07:post_failed")); await b.save(a, async c => { const claim = await b.claim(c, a, swap, at);
      await b.move(c, a, swap.run, "ORD-05", at);
      await c.query("UPDATE claims SET observed_at=clock_timestamp(),replacement_cancel_confirmed_at=statement_timestamp() WHERE id=$1", [claim]);
      await b.move(c, a, claim, "CAN-01", at);
      await b.move(c, a, swap.swap, "RET-28", at);
      await b.move(c, a, swap.run, "ORD-07", at); }); for (const n of ["CAN-01", "CAN-02"]) await no(`${k} 재발송만 이행중단인 주문의 ${n}`, play(swap, n), past, [spent]); await yes(`${k} 재발송만 이행중단인 주문의 CAN-42`, play(swap, "CAN-42"));
    await b.save(a, async c => { await b.free(c, swap); await c.query("UPDATE fulfillment_runs SET ended_at=clock_timestamp() WHERE id=$1", [swap.run]); }); await no(`${k} 재발송만 이행중단이고 ended_at이 찬 주문의 CAN-02`, play(swap, "CAN-02"), past, [spent]);
  }
  process.stdout.write("통과 SR04 재확인에서 뺀 주문·연결되지 않은 주문·품절로 돌아온 주문은 통과, 교환 재발송도 같게 거부, 재발송만 이행중단인 주문의 취소는 CAN-42로만\n");

  /** 쓰는 순간의 검사만 본다. commit 때의 다른 규칙(이미 나간 발주서에서 온 줄)은 이 규칙과 상관없다. */
  const immediate = async (run: Run, change?: Change) => { await db.query("BEGIN"); try { if (change) await swapped(db, ...change); await db.query("SET LOCAL ROLE sellerorder_app"); await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); await run(db); return undefined; } catch (x) { return x as never; } finally { await db.query("ROLLBACK"); } };
  // SR05: ①을 돌아가는 다른 길.
  { const bad = (label: string, run: Run, message: string) => no(label, run, message), claim = (state: string, more = {}) => (c: C) => b.claim(c, a, flying, at, { cancel_state: state, ...more });
    for (const s of ["판매처처리가능", "출고확인중", "판매자전달대기", "취소완료", "출고됨"]) await bad(`취소를 ${s}로 바로 넣음`, claim(s), "최초 상태/버전 위반");
    await bad("이행을 발주보류로 바로 넣음", c => insert(c, "fulfillment_runs", { seller_id: a.seller, order_item_id: flying.item, supplier_id: flying.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "발주보류" }), "최초 상태/버전 위반");
    const spare = await b.make(a, "manual", "발주대기"); await b.save(a, c => t.drop(spare)(c)); const newLine = (c: C) => insert(c, "po_lines", { seller_id: a.seller, batch_id: spare.batch, fulfillment_id: flying.run, order_item_id: flying.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: flying.supplier });
    await no("줄을 남기고 배정만 다른 차수로", async c => c.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [flying.item, spare.batch, await newLine(c)]), words.leave, [noLeave]);
    { // 보내기 전에 끝난 줄의 배정은 보내는 중에도 옮겨도 된다. 줄을 끝낼 때 이미 봤다.
      const o = await b.make(a, "manual", "발주대기"), to = await b.make(a, "manual", "발주대기"); await b.save(a, t.drop(to)); for (const n of first) await b.save(a, play(o, n)); await t.plant("UPDATE po_lines SET ended_at=created_at WHERE id=$1", [o.line]);
      const carry: Run = async c => { const line = await insert(c, "po_lines", { seller_id: a.seller, batch_id: to.batch, fulfillment_id: o.run, order_item_id: o.item, product_snapshot: "합성", option_snapshot: "합성", sku_snapshot: [], quantity: 1, supplier_id: o.supplier }); await c.query("UPDATE po_assignments SET batch_id=$2,line_id=$3 WHERE order_item_id=$1", [o.item, to.batch, line]); };
      assert.equal(said(await immediate(carry)), ok, "끝난 줄의 배정 옮기기"); assert.equal(said(await immediate(carry, m(GUARD, "AND l.id=line AND l.ended_at IS NOT NULL) THEN RETURN NULL", "AND false) THEN RETURN NULL"))), refused(words.leave), "끝난 줄의 예외를 뺀 변이"); killed(1); }
    await no("줄의 배정을 지움", c => c.query("SELECT so_release_ended_assignment($1,$2)", [flying.batch, flying.item]), "끝난 줄의 배정 없음"); await no("줄을 다른 차수로 옮김", c => c.query("UPDATE po_lines SET batch_id=$2 WHERE id=$1", [flying.line, spare.batch]), "전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음");
    for (const table of ["po_lines", "po_assignments"]) assert.equal(said(await b.attempt(a, c => c.query(`DELETE FROM ${table} WHERE order_item_id=$1`, [flying.item]))), `42501 permission denied for table ${table}`);
    // 지금 적은 제외는 보내기를 시작한 뒤라 근거가 되지 않는다.
    const late = said(await b.attempt(a, async c => { await t.exclude(flying)(c); await t.drop(flying)(c); })); assert.equal(late, refused(words.leave)); }
  process.stdout.write("통과 SR05 다른 상태로 넣기, 배정만 옮기기, 지우기, 뒤늦은 제외로 돌아가지 못함\n");

  // SR06: 보류됐거나 연결되지 않은 주문이 남은 발주서의 보내기 시작(R403).
  const pair = async (k: Kind, fresh = false) => { const o = await b.make(a, k, "발주대기"), n = await b.save(a, async c => { const x = await b.order(c, a, []); await c.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [x.run, o.supplier]); if (!fresh) await b.move(c, a, x.run, "ORD-01", at); return { ...o, item: x.item, run: x.run, line: await t.put(c, x, o.batch, o.supplier) }; }); return [o, n] as [Order, Order]; };
  const noStart = m(START, "x.why IS NOT NULL", "false");
  for (const k of external) {
    const starts: [string, string[], string[]][] = [["TRN-PO-03", ["PO-01"], ["PO-03"]], ["TRN-PO-04", ["PO-01", "PO-02"], ["PO-04"]], ["TRN-PO-08", [...first, "PO-07:post_failed"], ["PO-08"]], ["TRN-PO-14", [...first, "PO-06", "ORD-08", "PO-12"], ["PO-14"]]];
    for (const [name, before, go] of starts) {
      const [o, held] = await pair(k); for (const n of before) await b.save(a, play(o, n));
      if (name === "TRN-PO-14") { // 전달된 뒤 품절로 돌아왔다가 보류된 주문. 옛 줄이 남은 자료를 심는다. 지금은 줄을 끝내야 대체 공급처를 정할 수 있다(so_line_supplier_guard).
        const next = await other(k); await b.save(a, play(held, "ORD-08")); await b.save(a, play(held, "ORD-16")); await no(`${k} 옛 줄을 남긴 대체 공급처`, c => b.move(c, a, held.run, "ORD-18", at, { supplier_id: next }), "끝나지 않은 발주 줄과 이행의 공급처가 다름"); await b.save(a, async c => { await t.drop(held)(c); await b.move(c, a, held.run, "ORD-18", at, { supplier_id: next }); }); await b.save(a, play(held, "ORD-05")); await t.plant("UPDATE po_lines SET ended_at=NULL WHERE id=$1", [held.line]); await insertAssignment(held); }
      else await b.save(a, play(held, "ORD-05"));
      const r = await b.attempt(a, play(o, ...go)) as { code: string; message: string; detail?: string } | undefined; assert.equal(said(r as never), refused(words.start), `${k} ${name}`); assert.equal(r!.detail, `order_item_id=${held.item}`); await no(`${k} ${name}`, play(o, ...go), words.start, [noStart]);
      await yes(`${k} ${name}: 줄 끝내기와 시작을 한 번에`, async c => { await t.drop(held)(c); await play(o, ...go)(c); }); await b.save(a, t.drop(held)); await b.save(a, play(o, ...go));
    }
    // 매칭필요. 연결을 풀면 줄도 함께 끝나야 하므로 줄이 남은 자료는 심는다.
    const [o, loose] = await pair(k); await b.save(a, play(o, "PO-01")); await t.plant("UPDATE fulfillment_runs SET state='매칭필요' WHERE id=$1", [loose.run]); await no(`${k} 매칭필요`, play(o, "PO-03"), words.start, [m(START, "'신규','매칭필요','발주보류'", "'신규','발주보류'")]); await b.save(a, t.drop(loose)); await b.save(a, play(o, "PO-03"));
    // 제외 기록이 있으면 보내는 목록에 없다. 보내기 시작과 한 transaction이어도 같다.
    const [p, left] = await pair(k); await b.save(a, play(p, "PO-01")); await needed(`${k} 제외한 보류 주문`, async c => { await play(left, "제외", "ORD-05")(c); await play(p, "PO-03")(c); }, m(START, "l.order_item_id<>ALL(going)", "false"), words.start);
    await no(`${k} 끝난 줄`, async c => { await play(left, "ORD-05")(c); await play(p, "PO-03")(c); }, words.start, [m(START, "'신규','매칭필요','발주보류'", "'신규','매칭필요'")]);
  }
  async function insertAssignment(o: Order) { await t.plant("INSERT INTO po_assignments(id,seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5)", [a.seller, o.item, o.run, o.batch, o.line]); }
  // R413: 취소가 끝나 이행중단이 된 주문, 신규, 다른 발주서로 나갔던 주문, 가린 주문, 다시 보내기 전에 제외한 주문.
  const closing = ["확인", "CAN-02", "ORD-05", "CAN-09", "ORD-07"], stopRule = (from: string, to: string) => m(START, from, to), sentStop = " AND NOT sent.yes THEN '중단'";
  const detail = async (label: string, run: Run, message: string, item: string) => { const r = await b.attempt(a, run) as { detail?: string } | undefined; assert.equal(said(r as never), refused(message), label); assert.equal(r!.detail, `order_item_id=${item}`, label); };
  for (const k of external) {
    for (const [name, before, go] of [["TRN-PO-03", ["PO-01"], "PO-03"], ["TRN-PO-04", ["PO-01", "PO-02"], "PO-04"], ["TRN-PO-08", [...first, "PO-07:post_failed"], "PO-08"]] as [string, string[], string][]) {
      const [o, n] = await pair(k), label = `${k} ${name} 이행중단`; for (const x of before) await b.save(a, play(o, x)); await b.save(a, async c => { n.claim = await play(n, "감지", "ORD-05")(c) as string; }); await no(`${label}: 보류인 동안`, play(o, go), words.start, [stopRule("'신규','매칭필요','발주보류'", "'신규','매칭필요'")]); await b.save(a, play(n, "확인", "CAN-02", "CAN-09", "ORD-07"));
      await detail(label, play(o, go), words.stopped, n.item); await no(label, play(o, go), words.stopped, [stopRule("f.state='이행중단' OR ", "")]); await yes(`${label}: 줄 끝내기와 시작을 한 번에`, async c => { await t.drop(n)(c); await play(o, go)(c); }); await b.save(a, t.drop(n)); await b.save(a, play(o, go, "PO-06", "ORD-08")); }
    { const [o, n] = await pair(k, true); await b.save(a, play(o, "PO-01")); await detail(`${k} 신규`, play(o, "PO-03"), words.start, n.item); await no(`${k} 신규`, play(o, "PO-03"), words.start, [stopRule("'신규','매칭필요','발주보류'", "'매칭필요','발주보류'")]); await yes(`${k} 신규를 발주대기로 옮긴 뒤`, async c => { await play(n, "ORD-01")(c); await play(o, "PO-03")(c); }); }
    { // 가. 앞 발주서로 나갔다가 품절로 돌아와 다음 발주서에 실린 주문. 앞의 발주전송됨은 이 줄이 생기기 전이다.
      const next = await other(k), was = await make(k, ...first, "PO-06"); await b.save(a, play(was, "ORD-08")); await b.save(a, play(was, "ORD-16")); const o = { ...was, ...await b.save(a, async c => { await t.drop(was)(c); await b.move(c, a, was.run, "ORD-18", at, { supplier_id: next }); return b.place(c, a, was, k, next); }) };
      await b.save(a, play(o, "PO-01")); await yes(`${k} 돌아온 주문을 그대로 보냄`, play(o, "PO-03", "PO-06", "ORD-08")); await b.save(a, play(o, ...closing)); await no(`${k} 앞 발주서로만 나간 주문의 이행중단`, play(o, "PO-03"), words.stopped, [stopRule(" AND e.recorded_at>l.created_at", "")]); }
    { // 나. 이행중단 뒤 가린 주문.
      const [o, n] = await pair(k); await b.save(a, play(o, "PO-01")); await b.save(a, play(n, ...closing)); await b.mask(a, n.item); assert.equal((await db.query("SELECT state FROM fulfillment_runs WHERE id=$1", [n.run])).rows[0].state, "수취인가림"); await no(`${k} 이행중단 뒤 가린 주문`, play(o, "PO-03"), words.stopped, [stopRule(" OR f.state='수취인가림' AND f.stopped_at IS NOT NULL", "")]);
      // 발송 뒤 가린 주문은 발송처리완료와 같다(T277-242, DB.md §36.4).
      await t.plant("UPDATE fulfillment_runs SET dispatched_confirmed_at=stopped_at,stopped_at=NULL WHERE id=$1", [n.run]); await no(`${k} 발송 뒤 가린 주문`, play(o, "PO-03"), "보내기 전에 판매처에서 발송된 주문이 남은 발주서는 보낼 수 없음", [stopRule(" OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL", "")]); }
    { // 보낸 뒤 취소가 끝난 주문이 든 발주서의 재알림. 가린 뒤에도 같다.
      const [o, n] = await pair(k); for (const x of first) await b.save(a, play(o, x)); await b.save(a, async c => { await play(o, "PO-06", "ORD-08")(c); await play(n, "ORD-08")(c); }); await b.save(a, async c => { n.claim = await play(n, "CAN-03", "ORD-12", "ORD-14")(c) as string; }); await b.save(a, play(n, "확인", "CAN-04", "CAN-09", "ORD-28")); await b.save(a, play(o, "PO-12"));
      const pass = (label: string) => needed(`${k} ${label}`, play(o, "PO-14"), stopRule(sentStop, " THEN '중단'"), words.stopped); await pass("보낸 뒤 취소가 끝난 주문의 재알림"); await yes(`${k} 재알림이 실패한 뒤 다시`, play(o, "PO-14", "PO-07:post_failed", "PO-08")); await b.mask(a, n.item); await pass("보낸 뒤 취소가 끝나고 가린 주문의 재알림"); }
    { // 다시 보내기 전에 제외했는데 줄이 살아 있다. 저장되면 이 주문은 보내지도 빼지도 못한다.
      const lateOut = [stopRule("WHEN fixed AND EXISTS", "WHEN false AND EXISTS")], [o, n] = await pair(k); for (const x of [...first, "PO-07:post_failed"]) await b.save(a, play(o, x)); await yes(`${k} 제외가 없는 다시 보내기`, play(o, "PO-08"));
      await b.save(a, play(n, "제외")); await detail(`${k} 다시 보내기 전에 제외`, play(o, "PO-08"), words.excluded, n.item); await no(`${k} 다시 보내기 전에 제외`, play(o, "PO-08"), words.excluded, lateOut); await no(`${k} 제외와 다시 보내기를 한 번에`, async c => { await play(o, "제외")(c); await t.drop(n)(c); await play(o, "PO-08")(c); }, words.excluded, lateOut);
      await no(`${k} 제외하고 보류`, async c => { await play(n, "ORD-05")(c); await play(o, "PO-08")(c); }, words.excluded, lateOut); await needed(`${k} 되살린 제외`, async c => { await c.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [n.line, a.user]); await play(o, "PO-08")(c); }, stopRule("(x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')", "true"), words.excluded);
      // 양식 필수 칸이 비어 뺀 주문은 판매자가 확인했어도 보내는 목록에 없다(so_handoff_open_items와 같은 조건).
      await t.plant("UPDATE po_exclusions SET reason='양식 필수 칸 비어 있음',override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [n.line, a.user]); await no(`${k} 양식 필수 칸이 비어 제외`, play(o, "PO-08"), words.excluded, [stopRule("(x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')", "x.override_by IS NULL")]);
      await needed(`${k} 제외한 주문의 줄 끝내기와 시작을 한 번에`, async c => { await t.drop(n)(c); await play(o, "PO-08")(c); }, stopRule(" AND l.ended_at IS NULL) x", ") x"), words.excluded); await b.save(a, t.drop(n)); await b.save(a, play(o, "PO-08", "PO-06", "ORD-08")); await yes(`${k} 뺀 주문은 다음 발주로`, c => b.place(c, a, n, k, n.supplier)); await yes(`${k} 뺀 주문의 취소`, play(n, "CAN-02", "ORD-05")); }
    { // 첫 보내기의 제외는 보내기와 한 transaction이어도 받고, 그 뒤 다시 보내도 받는다.
      const [o, n] = await pair(k), go: Run = async c => { await play(n, "제외")(c); await play(o, "PO-03")(c); }; await b.save(a, play(o, "PO-01")); await needed(`${k} 첫 보내기와 제외를 한 번에`, go, stopRule("WHEN fixed AND", "WHEN"), words.excluded); await b.save(a, go); await b.save(a, play(o, "PO-07:post_failed")); await needed(`${k} 첫 보내기에서 제외한 뒤 다시 보냄`, play(o, "PO-08"), stopRule(" AND NOT public.so_line_left_out(l.seller_id,l.id)", ""), words.excluded); await b.save(a, play(o, "PO-08", "PO-06", "ORD-08")); await yes(`${k} 제외한 주문의 빼기`, t.drop(n)); }
    { const o = await make(k, ...first, "PO-06"); await b.save(a, play(o, "ORD-08")); await b.save(a, play(o, "PO-12")); await b.save(a, play(o, "제외")); await needed(`${k} 이미 보낸 주문을 제외한 재알림`, play(o, "PO-14"), stopRule(" AND NOT sent.yes THEN '제외'", " THEN '제외'"), words.excluded); }
  }
  // 양식 고정본으로 확정한 차수. 보낼 주문은 고정본에 든 줄이라, 확정한 뒤에 적은 제외는 처음 보내기에서도 근거가 되지 않는다.
  for (const channel of external) for (const go of ["PO-03", "PO-04"]) {
    const label = `${channel} 고정본 ${go}`, form = (x: Batch) => async () => { const snap = await snapshot(app, x); await app.query("UPDATE purchase_orders SET template_snapshot_id=$2,frozen_at=clock_timestamp() WHERE id=$1", [x.batch, snap]); };
    const open2 = async () => { const x = await handoffBatch(db, 2, { channel, upto: "차수열림" }); await tx(app, x, async () => { await step(app, x.seller, "PO-01", x.batch); if (go === "PO-04") await step(app, x.seller, "PO-02", x.batch); }); return [x, x.items[0]!, x.items[1]!] as const; };
    const out = (x: Batch, i: Item) => (c: C) => insert(c, "po_exclusions", { seller_id: x.seller, batch_id: x.batch, order_item_id: i.item, line_id: i.line, reason: "재조회 실패", checked_at: new Date() }), send = (x: Batch, name = go) => (c: C) => step(c, x.seller, name, x.batch);
    const tried = async (x: Batch, run: Run, change?: Change) => { const c = change ? db : app; await c.query("BEGIN"); try { if (change) await swapped(db, ...change); await templateContext(c, x); await lock(c, x); await run(c); await flush(c); return undefined; } catch (r) { return r as Error & { detail?: string }; } finally { await c.query("ROLLBACK"); } };
    const pass = async (what: string, x: Batch, run: Run, change?: Change) => { assert.equal(said(await tried(x, run) as never), ok, `${label}: ${what}`); if (change) { assert.equal(said(await tried(x, run, change) as never), refused(words.excluded), `${label}: ${what}, 변이`); killed(1); } };
    const inSnap = stopRule(" AND NOT public.so_line_left_out(l.seller_id,l.id)", ""), sentRule2 = stopRule(" AND NOT sent.yes THEN '제외'", " THEN '제외'");
    { const [x, goes, left] = await open2(); await tx(app, x, form(x)); await pass("제외 없이", x, send(x)); await tx(app, x, () => out(x, left)(app));
      const r = await tried(x, send(x)); assert.equal(said(r as never), refused(words.excluded), `${label}: 확정한 뒤 제외`); assert.equal(r!.detail, `order_item_id=${left.item}`); assert.equal(said(await tried(x, send(x), stopRule("NEW.template_snapshot_id IS NOT NULL OR ", "")) as never), ok, `${label}: 고정본을 보지 않는 변이`); killed(1);
      await pass("되살린 제외", x, async c => { await c.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [left.line, x.user]); await send(x)(c); }, stopRule("(x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')", "true")); await pass("줄 끝내기와 시작을 한 번에", x, async c => { await release(c, x, left); await send(x)(c); });
      await tx(app, x, async () => { await lock(app, x); await release(app, x, left); await send(x)(app); }); await tx(app, x, () => delivered(app, x));
      // 확정한 뒤 보내기 전에 뺀 주문은 같은 공급처의 다음 발주와 보류가 되고, 나머지가 나간 뒤에도 다른 공급처로 옮겨진다(DB.md §27.6.1, T277-295). 줄에 적은 근거를 보지 않으면 고정본에 든 주문이라 막힌다.
      const to = await tx(app, x, () => insert(app, "suppliers", { seller_id: x.seller, name: "다음", kind: "supplier", contact_ref: "합성", delivery_channel: "manual", send_mode: "review", confirmation_due_rule: "합성" })); await pass("뺀 주문의 다음 발주", x, async c => assign(c, x, left, await another(c, x, x.supplier), x.supplier)); await pass("뺀 주문의 보류와 취소", x, async c => { const k = await claim(c, x, left.item); await step(c, x.seller, "ORD-05", left.run); await step(c, x.seller, "CAN-02", k); });
      const leave: Run = c => switched(c, x, left.run, to); await pass("뺀 주문의 공급처 바꾸기", x, leave); assert.equal(said(await tried(x, leave, ["so_run_left_sent", "l.left_unsent IS TRUE", "false"]) as never), refused("보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음"), `${label}: 줄에 적은 근거를 보지 않는 변이`); killed(1); await tx(app, x, () => step(app, x.seller, "PO-12", x.batch)); await tx(app, x, () => out(x, goes)(app)); await pass("이미 보낸 주문을 제외한 재알림", x, send(x, "PO-14"), sentRule2); }
    { const [x, , left] = await open2(); assert.equal(said(await tried(x, async c => { await form(x)(); await out(x, left)(c); await send(x)(c); }) as never), refused(words.excluded), `${label}: 확정, 제외, 시작을 한 번에`); }
    for (const reason of ["재조회 실패", "양식 필수 칸 비어 있음"]) { // 고정본을 만들기 전에 제외한 줄은 고정본에 없다.
      const [x, , left] = await open2(); await tx(app, x, () => out(x, left)(app)); if (reason !== "재조회 실패") await t.plant("UPDATE po_exclusions SET reason=$2 WHERE line_id=$1", [left.line, reason]); await tx(app, x, form(x)); assert.equal((await db.query("SELECT count(*)::int n FROM batch_template_line_snapshots WHERE batch_id=$1", [x.batch])).rows[0].n, 1);
      await pass(`고정본 전에 제외(${reason})`, x, send(x), inSnap); await tx(app, x, () => send(x)(app)); await tx(app, x, () => step(app, x.seller, "PO-07", x.batch, { event: { reason_code: "post_failed" } })); await pass(`고정본 전에 제외(${reason})한 뒤 다시 보냄`, x, send(x, "PO-08"), inSnap); }
    { // 고정본만 만들고 확정하기 전에 제외하면 전부터 있던 검사가 낡은 고정본을 거부한다. 고정본을 새로 만들면 보낸다.
      const [x, , left] = await open2(), snap = await tx(app, x, () => snapshot(app, x)); await tx(app, x, () => out(x, left)(app)); const at2 = new Date().toISOString(); assert.equal(said(await tried(x, c => step(c, x.seller, go, x.batch, { set: { template_snapshot_id: snap, frozen_at: at2 } })) as never), "40001 오래된 생성 snapshot 동결 금지", label); await tx(app, x, form(x)); await pass("고정본을 새로 만듦", x, send(x)); }
  }
  { // 전달함(TRN-PO-17)은 막지 않는다. 까닭을 모르는 실패에서는 줄을 먼저 끝낼 수 없어, 막으면 이미 전한 파일을 기록할 길이 없다. 확실한 실패에서는 줄을 끝낸 뒤 기록한다(DB.md §31.8).
    for (const [reason, dropped] of [["post_failed", ok], ["delivery_unknown", refused(words.leave)]] as const) {
      const m2 = await handoffBatch(db, 2, { bare: true, reason }), [goes, left] = m2.items as [Item, Item]; await tx(app, m2, async () => { await lock(app, m2); await insert(app, "po_exclusions", { seller_id: m2.seller, batch_id: m2.batch, order_item_id: left.item, line_id: left.line, reason: "재조회 실패", checked_at: new Date() }); }); await tx(app, m2, () => download(app, m2));
      const hand = async () => { const ev = id(), when = new Date(), attempt = await insert(app, "delivery_attempts", { seller_id: m2.seller, batch_id: m2.batch, channel: "manual", confirmation_kind: "seller_mark", confirmed_by: m2.user, confirmed_at: when, handoff_file_id: (await current(app, m2)).id, mark_event_id: ev }), when2 = when.toISOString(); await step(app, m2.seller, "PO-17", m2.batch, { owner: m2.user, at: when2, eventId: ev, set: { delivered_at: when2, delivery_evidence_event_id: ev, delivery_attempt_id: attempt } }); await step(app, m2.seller, "ORD-08", goes.run, { at: when2 }); };
      const tried = async (run: () => Promise<unknown>) => { await app.query("BEGIN"); try { await templateContext(app, m2); await lock(app, m2); await run(); await flush(app); return ok; } catch (x) { return said(x as never); } finally { await app.query("ROLLBACK"); } };
      assert.equal(await tried(() => release(app, m2, left)), dropped, `${reason}: 줄 끝내기`); assert.equal(await tried(hand), ok, `${reason}: 줄이 남은 전달함`); if (dropped === ok) assert.equal(await tried(async () => { await release(app, m2, left); await hand(); }), ok, "줄을 끝내고 전달함"); } }
  { // 까닭을 모르는 전달실패에 받은 파일과 취소가 겹치면 "이미 전했어요"와 고객 철회만 남는다(DB.md §31.2). 까닭을 알면 "아직 안 전했어요"도 된다.
    for (const [reason, not] of [["delivery_unknown", refused(words.hold)], ["post_failed", ok]] as const) {
      const q = await handoffBatch(db, 2, { bare: true, reason }), hit = q.items[0]!; await tx(app, q, () => download(app, q)); const c = await tx(app, q, () => detect(app, q, hit.item));
      const tried = async (run: () => Promise<unknown>) => { await app.query("BEGIN"); try { await templateContext(app, q); await run(); await flush(app); return ok; } catch (x) { return said(x as never); } finally { await app.query("ROLLBACK"); } };
      assert.equal(await tried(() => notYet(app, q)), not, `${reason}: 아직 안 전했어요`); assert.equal(await tried(async () => { await lock(app, q); await step(app, q.seller, "PO-08", q.batch); }), refused("받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음"), `${reason}: 다시 보내기`);
      assert.equal(await tried(() => mark(app, q)), ok, `${reason}: 이미 전했어요`); const at2 = new Date().toISOString(); assert.equal(await tried(() => step(app, q.seller, "CAN-17", c, { at: at2, set: { closed_at: at2 } })), ok, `${reason}: 고객 철회`); } }
  process.stdout.write("통과 SR06 보류됐거나 연결되지 않았거나 보내지 않고 중단된 주문, 다시 보내기 전이나 양식 고정본으로 확정한 뒤에 제외한 주문이 남은 발주서는 보내지 못하고 오류에 상품주문 ID가 있음, 줄을 끝내면 나머지를 보냄, 보낸 뒤 취소된 주문의 재알림은 저장\n");

  // SR07: 확인된 결과 뒤의 정상 경로를 실제로 저장한다(SCN-CAN-43).
  for (const k of external) for (const [label, before, after, claim, state] of [["받음", ["PO-06", "ORD-08"], ["ORD-12", k === "manual" ? "CAN-23" : "CAN-03"], k === "manual" ? "판매자전달대기" : "출고확인중", "출고중지요청"], ["받고 이미 취소 완료", ["PO-06", "ORD-08"], ["확인", "ORD-12", k === "manual" ? "CAN-23" : "CAN-20"], k === "manual" ? "판매자전달대기" : "출고확인중", "출고중지요청"], ["받지 않음", ["PO-07:post_failed"], ["ORD-05", "CAN-02", "빼기"], "판매처처리가능", "발주보류"], ["받지 않고 이미 취소 완료", ["PO-07:manual_handoff"], ["확인", "ORD-05", "CAN-01", "ORD-07", "빼기"], "취소완료", "이행중단"]] as [string, string[], string[], string, string][]) {
    const o = await make(k, ...first); o.claim = await b.save(a, play(o, "감지")) as string; assert.deepEqual([(await b.facts(o)).state, (await b.facts(o)).claims], ["발주대기", ["감지됨"]]); await b.save(a, async c => { for (const n of before) await play(o, n)(c); }); await b.save(a, play(o, ...after)); const f = await b.facts(o); assert.deepEqual([f.state, f.claims], [state, [claim]], `${k} ${label}`); }
  process.stdout.write("통과 SR07 저장만 해 둔 취소가 결과를 안 뒤 출고 중지 요청이나 발주보류로 감\n");

  // SR08: 전에 저장된 어긋난 자료(§31.7의 조회가 찾는 것)의 그 뒤 저장.
  { const make2 = async (...after: string[]) => { const o = await make("manual", ...first); await b.save(a, async c => { o.claim = await b.claim(c, a, o, at); }); await t.plant("UPDATE fulfillment_runs SET state='발주보류' WHERE id=$1", [o.run]); await t.plant("UPDATE claims SET cancel_state='판매처처리가능' WHERE id=$1", [o.claim]); for (const n of after) await b.save(a, play(o, n)); return o; };
    const now = await make2(); await no("전송중에 남은 옛 보류의 줄은 결과를 기다림", t.drop(now), words.leave, [m(OPEN, "IF NOT sending THEN RETURN false; END IF;", "RETURN false;")]); await yes("결과를 적음: 성공", play(now, "PO-06")); await yes("결과를 적음: 실패", play(now, "PO-07:post_failed")); await yes("철회하고 보류를 풂", play(now, "CAN-18", "ORD-06")); await yes("취소 완료 뒤 줄을 끝냄", play(now, "확인", "CAN-09", "ORD-07", "빼기"));
    for (const r of ["PO-06", "PO-07:post_failed", "PO-07"]) { const o = await make2(r); await yes(`${r} 뒤에는 옛 보류의 줄을 끝냄`, t.drop(o)); await yes(`${r} 뒤의 취소 완료`, play(o, "확인", "CAN-09", "ORD-07", "빼기")); }
    const asked = await make("manual", ...first); await b.save(a, async c => { asked.claim = await b.claim(c, a, asked, at); }); await t.plant("UPDATE claims SET cancel_state='출고확인중' WHERE id=$1", [asked.claim]); for (const path of [["PO-06", "ORD-08", "ORD-12", "ORD-14", "CAN-04"], ["CAN-19"], ["CAN-34"], ["CAN-06"]]) await yes(`전송중에 물은 옛 취소: ${path.join(", ")}`, play(asked, ...path)); }
  process.stdout.write("통과 SR08 전에 저장된 어긋난 자료도 결과 기록과 그 뒤 저장이 됨\n");
  // SR09: 할 일 "취소 확인"을 만드는 데 필요한 값(DB.md §31.6). 이번 보내기를 시작한 때를 앱 역할로 읽고, 할 일의 세 모양이 저장되고 닫히고 홈에 담긴다. 종류 이름은 시험용이다.
  const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), found = contract.split("<!-- sql:send-started-at -->\n```sql\n"); assert.equal(found.length, 2); const startedSql = found[1]!.split("\n```")[0]!.replaceAll(":seller", "$1").replaceAll(":batch", "$2");
  const started = (o: Order) => b.save(a, async c => (await c.query(startedSql, [a.seller, o.batch])).rows as { started_at: Date; send_version: string }[]), again = ["PO-07:post_failed", "PO-08"];
  for (const k of external) for (const [label, before, go, then] of [["TRN-PO-03", ["PO-01"], ["PO-03"], []], ["TRN-PO-04", ["PO-01", "PO-02"], ["PO-04"], []], ["TRN-PO-08", [...first, "PO-07:post_failed"], ["PO-08"], []], ["두 번째 TRN-PO-08", [...first, ...again, "PO-07:post_failed"], ["PO-08"], []], ["TRN-PO-14", [...first, "PO-06", "ORD-08", "PO-12"], ["PO-14"], []], ["TRN-PO-10", [...first, "PO-09"], ["PO-10"], []],
    ["사람확인대기", ["PO-01"], ["PO-03"], ["PO-09"]], ["방확인대기", ["PO-01"], ["PO-03"], ["PO-18", "PO-20"]]] as [string, string[], string[], string[]][]) {
    const o = await make(k, ...before); if (label !== "TRN-PO-10") assert.deepEqual(await started(o), [], `${label}: 보내기 전`); const from = Date.now(); await b.save(a, play(o, ...go)); const version = (await db.query("SELECT version v FROM purchase_orders WHERE id=$1", [o.batch])).rows[0].v; for (const n of then) await b.save(a, play(o, n)); const rows = await started(o);
    assert.equal(rows.length, 1, label); assert.equal(rows[0]!.send_version, version, `${label}: 이번 시도`); assert(rows[0]!.started_at.getTime() >= from - 5 && rows[0]!.started_at.getTime() <= Date.now() + 5, `${label}: DB가 적은 때`); if (!then.length) { await b.save(a, play(o, "PO-07:post_failed")); assert.deepEqual(await started(o), [], `${label}: 끝난 시도`); } }
  await db.query("BEGIN; SET LOCAL enable_seqscan=off"); const plan = JSON.stringify((await db.query(`EXPLAIN (FORMAT JSON) ${startedSql.replaceAll("$1", `'${a.seller}'`).replaceAll("$2", `'${flying.batch}'`)}`)).rows); await db.query("ROLLBACK"); assert.match(plan, /fk_state_events_129|state_event_version_once/); assert(!plan.includes('"Seq Scan"'), plan);
  const frozen = async (run: (c: C) => Promise<unknown>) => { await app.query("BEGIN ISOLATION LEVEL REPEATABLE READ; SET LOCAL ROLE sellerorder_app"); await app.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]); try { await run(app); await app.query("COMMIT"); } catch (e) { await app.query("ROLLBACK"); throw e; } };
  const home = (more: (key: string) => Record<string, unknown>, key: string) => frozen(async c => { const root = await homeRoot(c, { seller: a.seller!, user: a.user }); return insert(c, "read_snapshot_tasks", { seller_id: a.seller, snapshot_id: root, action_key: "cancel_check", target_kind: "claim", category: "클레임", relation: "unrelated", position: 1, ...more(key) }); });
  const hour = 3600000, limit = new Date(Date.now() + 30 * hour), shipBy = new Date(Date.now() + 50 * hour), shapes: [string, Date | null, Date | null][] = [["취소 처리 기한", limit, new Date(limit.getTime() - 4 * hour)], ["발송 기한으로 대신", shipBy, shipBy], ["둘 다 모름", null, null]];
  for (const [label, due_at, urgent_at] of shapes) { const o = await make("manual", ...first); o.claim = await b.save(a, play(o, "감지")) as string; const task: (c: C) => Promise<string> = c => insert(c, "exceptions", { seller_id: a.seller, kind: "cancel_check", cause_domain: "claim", cause_id: o.claim, category: "클레임", immediate_action: false, state: "열림", due_at, urgent_at });
    let key = await b.save(a, task); await no(`${label}: 같은 원인의 둘째`, task, 'duplicate key value violates unique constraint "exception_open_cause"', [], "저장됨", "23505"); await home(x => ({ target_id: o.claim, exception_ids: [x], urgent: false, due_at }), key);
    // 뒤에 기한을 알게 되거나 때가 되면 급한 일로 바꾼다. 바꾼 뒤에도 하나다.
    await b.save(a, async c => { if (!due_at) await c.query("UPDATE exceptions SET due_at=$2,urgent_at=$3 WHERE id=$1", [key, limit, new Date(limit.getTime() - 4 * hour)]); await b.move(c, a, key, "EXC-05", new Date()); }); await home(x => ({ target_id: o.claim, exception_ids: [x], urgent: true, due_at: due_at ?? limit }), key); await no(`${label}: 급한 일이 된 뒤의 둘째`, task, 'duplicate key value violates unique constraint "exception_open_cause"', [], "저장됨", "23505");
    // 결과를 알면 닫는다. 결과와 한 transaction에 써도 된다. 닫은 뒤 다시 보내다 또 모르면 새로 만든다.
    await b.save(a, async c => { await play(o, "PO-07:post_failed")(c); const now = new Date(); await b.move(c, a, key, "EXC-07", now, { resolved_at: now }, { reason_code: "send_result_known" }); }); await b.save(a, play(o, "PO-08")); key = await b.save(a, task); await b.save(a, c => { const now = new Date(); return b.move(c, a, key, "EXC-04", now, { resolved_at: now }, { reason_code: "send_result_known" }); }); assert.equal((await db.query("SELECT count(*)::int n FROM exceptions WHERE cause_id=$1 AND resolved_at IS NULL", [o.claim])).rows[0].n, 0, label); }
  process.stdout.write(`통과 SR09 이번 보내기의 시작 시각을 앱 역할로 전이 5가지와 멈춘 두 상태에서 읽음(색인을 탐), 할 일 "취소 확인"의 세 모양이 저장되고 둘째는 거부되고 급해지고 닫히고 홈에 담김\n`);
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
