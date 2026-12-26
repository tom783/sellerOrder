import assert from "node:assert/strict";
import { bench, day, judge, kinds, planted, said, without, type C, type Change, type Kind, type Order, type Run, type State } from "./cancel-close-fixture.ts";
import { id, insert } from "./g11-fixture.ts";
import { environment } from "./g11-test-env.ts";
import { sender } from "./send-result-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-253 "회수한 물건을 고객에게 돌려보내기"의 조건(DB.md §32.7)과 회수·교환이 있는 주문에 온 취소(§32.6). 격리 PG17 전용.
const e = await environment("exchangebeside");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  const b = bench(db, app); await b.load(); const { yes, no, keep, killed } = judge(db, b, a), t = sender(db, b, a), G = "so_send_back_guard", at = day(8);
  type Swap = Order & { swap: string };
  const claim = (c: C, o: { item: string }, kind: "return" | "exchange", more = {}) => insert(c, "claims", { seller_id: a.seller, order_item_id: o.item, sales_source_id: a.source, external_claim_key: id(), origin: "channel", kind, external_status_raw: "합성", observed_at: at, return_state: "접수감지", ...more });
  /** 새 반품이나 교환을 정한 전이까지 저장한다. */
  const add = (o: { item: string }, kind: "return" | "exchange", ...path: string[]) => b.save(a, async c => { const k = await claim(c, o, kind); for (const n of path) await b.move(c, a, k, n, at); return k; });
  const on = (key: string, ...names: string[]) => b.save(a, async c => { for (const n of names) await b.move(c, a, key, n, at); });
  const task = (cause: string, items: string[], more = {}): Run => async c => { const x = await insert(c, "exceptions", { seller_id: a.seller, kind: "send_back_to_customer", cause_domain: "claim", cause_id: cause, category: "클레임", immediate_action: false, state: "열림", ...more }); for (const i of items) await insert(c, "exception_targets", { seller_id: a.seller, exception_id: x, order_item_id: i }); return x; };
  const open = (cause: string, item: string) => b.save(a, task(cause, [item])) as Promise<string>, act = (x: string, ...names: string[]) => b.save(a, async c => { for (const n of names) await b.move(c, a, x, n, at, ["EXC-02", "EXC-04", "EXC-07", "EXC-11", "EXC-12"].includes(n) ? { resolved_at: at, ...(n === "EXC-02" ? { validation_result: { ok: true } } : {}) } : {}, n === "EXC-02" || n === "EXC-01" ? { actor_type: "owner", actor_id: a.user } : { reason_code: "반품이 다시 들어옴" }); });
  const msg = { state: "돌려보내기는 철회되거나 거부된 반품과 교환으로만 열림", target: "돌려보내기의 대상은 그 클레임의 상품주문 하나", one: "돌려보내기는 상품주문에 하나만 열림", none: "돌려보낼 물건의 도착이나 검수 기록이 없음" };
  const kept: Change = [G, "IF kept IS NULL OR kept<=gone THEN", "IF false THEN"], order = () => b.make(a, "manual", "발송처리완료");

  // SB01: 끝난 길마다. 도착이나 검수 기록이 있어야 연다.
  const ways: [string[], string][] = [[["RET-15"], msg.none], [["RET-17", "RET-23"], msg.none], [["RET-01", "RET-16"], msg.none], [["RET-01", "RET-02", "RET-24"], ""], [["RET-01", "RET-02", "RET-03", "RET-25"], ""], [["RET-01", "RET-02", "RET-03", "RET-09"], ""], [["RET-01", "RET-19", "RET-25"], ""], [["RET-01", "RET-19", "RET-09"], ""], [["RET-01", "RET-04", "RET-09"], msg.none],
    [["RET-01", "RET-02", "RET-03", "RET-05"], msg.state], [[], msg.state], [["RET-01", "RET-02"], msg.state], [["RET-01", "RET-02", "RET-03"], msg.state]];
  for (const kind of ["return", "exchange"] as const) for (const [path, want] of ways) { const o = await order(), k = await add(o, kind, ...path), label = `${kind} ${path.at(-1) ?? "접수감지"}`; if (!want) await yes(label, task(k, [o.item])); else await no(label, task(k, [o.item]), want, want === msg.none ? [kept] : [[G, "IF (c.return_state IN ('거부완료','고객철회됨')) IS NOT TRUE THEN", "IF false THEN"], kept]); }
  // 끝내는 저장과 여는 저장을 한 번에 해도 같다.
  { const o = await order(), k = await add(o, "return", "RET-01", "RET-02"); await yes("철회와 함께 엶", async c => { await b.move(c, a, k, "RET-24", at); await task(k, [o.item])(c); }); await yes("먼저 열고 철회", async c => { await task(k, [o.item])(c); await b.move(c, a, k, "RET-24", at); }); }
  process.stdout.write(`통과 SB01 끝난 길과 끝나지 않은 상태 ${ways.length}가지 × 종류 2개에서 열림과 거부\n`);

  // SB02: API.md §23의 표 네 줄과 저절로 닫힌 할 일의 전이 넷.
  const arrived = ["RET-01", "RET-02", "RET-24"], gone = ["RET-01", "RET-16"], auto: Change = [G, "e.to_state='해결됨'", "e.to_state IN ('해결됨','자동해소됨')"], done: Change = [G, "e.to_state='처리완료'", "false"];
  for (const kind of ["return", "exchange"] as const) for (const [last, ...path] of [["EXC-04"], ["EXC-07", "EXC-05"], ["EXC-11", "EXC-08"], ["EXC-12", "EXC-01"]] as const) { // 1줄: 할 일이 열린 채 새 반품이 들어와 저절로 닫힘(SCN-RET-20).
    const o = await order(), one = await add(o, kind, ...arrived), x = await open(one, o.item); const two = await add(o, "return"); if (path.length) await b.save(a, c => b.move(c, a, x, path[0]!, at, path[0] === "EXC-08" ? { urgent_at: day(20), snoozed_until: day(15) } : {}, path[0] === "EXC-01" ? { actor_type: "owner", actor_id: a.user } : {})); await act(x, last); await on(two, ...gone);
    await yes(`${kind} ${last}: 새 반품이 도착하지 않고 철회됨`, task(two, [o.item])); const r = said(await b.attempt(a, task(two, [o.item]), () => without(db, ...auto))); assert.equal(r, `23514 ${msg.none}`); killed(1);
  }
  { // 2·3줄: "돌려보냈어요"를 누른 뒤의 새 반품.
    const o = await order(), one = await add(o, "return", ...arrived), x = await open(one, o.item); await act(x, "EXC-01", "EXC-02"); await no("이미 돌려보낸 물건을 다시", task(one, [o.item]), msg.none, [kept]);
    const two = await add(o, "return", ...gone); await no("돌려보낸 뒤 새 반품이 도착하지 않음", task(two, [o.item]), msg.none, [[G, "e.to_state='해결됨'", "false"]]); const three = await add(o, "return", ...arrived); await yes("돌려보낸 뒤 새 반품이 도착함", task(three, [o.item])); }
  { // 4줄: 앞 교환이 처리완료로 끝났다. 판매처가 반품으로 바꿔 끝낸 교환(TRN-RET-05)과 정상 종료(TRN-RET-07)가 같다.
    const o = await order(); await add(o, "exchange", "RET-01", "RET-02", "RET-03", "RET-05"); const two = await add(o, "return", ...gone); await no("처리완료 뒤 새 반품이 도착하지 않음", task(two, [o.item]), msg.none, [done]); const three = await add(o, "return", ...arrived); await yes("처리완료 뒤 새 반품이 도착함", task(three, [o.item]));
    const p = await order(), s = await b.save(a, c => b.reship(c, a, p, p.supplier)); await b.save(a, c => b.finish(c, a, s, at)); await no("정상 종료한 교환", task(s.swap, [p.item]), msg.state); const back = await add(p, "return", ...gone); await no("정상 종료 뒤 새 반품이 도착하지 않음", task(back, [p.item]), msg.none, [done]); }
  process.stdout.write("통과 SB02 API.md §23의 표 네 줄(SCN-RET-20 포함), 저절로 닫힌 전이 4개는 돌려보낸 것으로 세지 않음\n");

  // SB03: 하나만 열리고, 대상과 원인이 맞아야 한다. 재발송대기에 남은 거부·철회는 열지 않는다.
  { const o = await order(), one = await add(o, "return", ...arrived), second = await add(o, "exchange", ...arrived), far = await order(); const only: Change = [G, "IS DISTINCT FROM ARRAY[c.order_item_id] THEN", "IS DISTINCT FROM ARRAY[c.order_item_id] AND false THEN"];
    await no("대상 없음", task(one, []), msg.target, [only]); await no("다른 상품주문", task(one, [far.item]), msg.target, [only]); await no("대상 둘", task(one, [o.item, far.item]), msg.target, [only]);
    await no("클레임이 아닌 원인", task(one, [o.item], { cause_domain: "order_item", cause_id: o.item }), msg.state); await no("없는 클레임이 원인", task(one, [o.item], { cause_id: id() }), "예외 원인 소속 불일치"); const c1 = await b.save(a, c => b.claim(c, a, far, at)); await no("취소가 원인", task(c1, [far.item]), msg.state);
    await no("한 번에 둘", async c => { await task(one, [o.item])(c); await task(second, [o.item])(c); }, msg.one, [[G, ")>1 THEN", ")>9 THEN"]]); const x = await open(one, o.item); await no("이미 열린 상품주문", task(second, [o.item]), msg.one, [[G, ")>1 THEN", ")>9 THEN"]]); await no("나중에 대상을 더함", c => insert(c, "exception_targets", { seller_id: a.seller, exception_id: x, order_item_id: far.item }), msg.target, [only]);
    await yes("다른 종류의 할 일은 보지 않음", c => insert(c, "exceptions", { seller_id: a.seller, kind: "claim_check", cause_domain: "claim", cause_id: one, category: "클레임", immediate_action: true, state: "열림" }));
    for (const v of ["rejected", "withdrawn", "returned", "done"]) { const p = await order(), s = await b.save(a, c => b.reship(c, a, p, p.supplier)); await b.save(a, c => c.query("UPDATE claims SET exchange_outcome=$2,exchange_outcome_at=$3 WHERE id=$1", [s.swap, v, at])); await no(`재발송대기에 남은 ${v}`, task(s.swap, [p.item]), msg.state); if (v === "rejected") { await b.save(a, async c => { await b.move(c, a, s.run, "ORD-16", at); await b.move(c, a, s.swap, "RET-08", at, { exchange_outcome: null, exchange_outcome_at: null }); }); await b.save(a, async c => { await b.move(c, a, s.swap, "RET-09", at); await b.move(c, a, s.run, "ORD-42", at); }); await yes("품절로 돌아온 뒤 거부된 교환", task(s.swap, [p.item])); } } }
  process.stdout.write("통과 SB03 대상과 원인이 틀린 것, 상품주문에 둘, 재발송대기에 남은 결과 4개를 거부\n");

  // CX01: 재발송이 앞에서 이미 이행중단으로 끝난 주문의 취소. 원 이행은 발송으로 끝났으므로 TRN-CAN-42로만 간다.
  const first = {} as Record<Kind, string>; for (const k of kinds) await b.save(a, async c => { first[k] = await b.supplier(c, a, k); });
  const reship = async (k: Kind, sentAlready = true): Promise<Swap> => { const o = await b.make(a, k, "발송처리완료"); return b.save(a, c => b.reship(c, a, o, first[k], day(6), sentAlready)); };
  const past = "이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음", spent: Change = ["so_cancel_fulfillment_guard", "IF shipping.kind='replacement' AND shipping.stopped_at IS NOT NULL AND NOT EXISTS", "IF false AND NOT EXISTS"], run = (o: Swap, ...names: string[]): Run => t.play(o, ...names.map(n => n.startsWith("ORD") ? b.step(o.kind, n) ?? n : n));
  // 취소가 열린 채 재발송만 먼저 끝내는 저장은 거부된다. 그렇게 남은 취소는 이 조건이 없던 판의 자료로만 심는다.
  const alone = "이행중단과 함께 처리하지 않은 취소가 남음", stops = "e.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28')", early: Change = ["so_cancel_fulfillment_guard", stops, "false"], before = (r: Run) => planted(db, a, early, r);
  let four = 0, asked = 0;
  for (const k of kinds) {
    const o = await reship(k); await b.save(a, async c => { await b.move(c, a, o.run, b.step(k, "ORD-16")!, at); await b.move(c, a, o.swap, "RET-08", at); }); await b.save(a, async c => { await b.move(c, a, o.swap, "RET-25", at); await b.move(c, a, o.run, "ORD-42", at); });
    for (const n of ["CAN-01", "CAN-02", "CAN-39"]) await no(`${k} 철회로 끝난 재발송: ${n}`, run(o, n), past, n === "CAN-39" ? [] : [spent]);
    // 이미 끝난 재발송의 출고 중지를 공급처에 묻거나 판매자에게 확인하지 않는다. 자체 출고의 넷과 CAN-28은 이 검사보다 먼저 so_self_dispatch_guard가 끝난 이행으로 거부한다. 철회와 거부는 받는다.
    for (const n of ["CAN-03", "CAN-20", "CAN-23", "CAN-28"]) { const own = n === "CAN-28" ? "출고할 목록에 오른 자체 출고 주문만 가능한 전이" : k === "self" ? "자체 출고 주문의 공급사 출고 중지 확인 금지" : null, leave = "t NOT IN ('TRN-CAN-17','TRN-CAN-32','TRN-CAN-42')"; asked++;
      await no(`${k} 철회로 끝난 재발송: ${n}`, run(o, n), own ?? past, own ? [] : [spent, [spent[0], leave, leave.replace("(", `('TRN-${n}',`)]]); }
    for (const n of ["CAN-17", "CAN-32"]) await yes(`${k} 철회로 끝난 재발송: ${n}`, run(o, n)); await yes(`${k} 철회로 끝난 재발송: CAN-42`, run(o, "CAN-42")); await b.save(a, async c => { o.claim = await run(o, "CAN-42")(c) as string; await b.move(c, a, o.claim, "CAN-38", at); });
    // 재발송을 지금 끝내는 취소와, 앞에서 따로 끝낸 뒤의 취소.
    for (const [label, sentAlready, ask, stop, close] of [["보내기 전", false, ["ORD-05", "CAN-02"], ["ORD-07"], "CAN-09"], ["보낸 뒤 멈춤", true, ["ORD-12", k === "self" ? "CAN-28" : "CAN-03"], ["ORD-14", "ORD-28"], k === "self" ? "CAN-29" : "CAN-21"]] as const) {
      const x = await reship(k, sentAlready); x.claim = await b.save(a, async c => { x.claim = await b.claim(c, a, x, at); return run(x, ...ask)(c); }) as string; await yes(`${k} ${label}: ${close}와 재발송의 끝을 함께`, run(x, "확인", ...stop.slice(0, -1), close, stop.at(-1)!));
      await no(`${k} ${label}: 재발송만 먼저 끝냄`, run(x, "확인", ...stop), alone, [early]); await before(run(x, "확인", ...stop)); await no(`${k} ${label}: 재발송이 앞에서 끝난 ${close}`, run(x, close), past, [spent]); four++;
    }
  }
  // CX04: 이 판 전에 재발송이 먼저 따로 끝난 취소(DB.md §32.9의 조회가 찾는 자료). 취소 완료로 닫히지 않고 남는 길이 이것뿐이다(§32.6).
  const every = [...b.rules.values()].filter(r => r.domain === "cancel") as { from_state: string; transition_id: string }[], left: Record<string, string[]> = { 판매처처리가능: ["CAN-18", "CAN-33"], 출고확인중: ["CAN-04", "CAN-05", "CAN-06", "CAN-19", "CAN-25", "CAN-26", "CAN-34"], 판매자전달대기: ["CAN-27", "CAN-35", "CAN-37"], 판매자확인필요: ["CAN-07", "CAN-08", "CAN-30", "CAN-36"] }; let stuck = 0;
  for (const [state, k, ask] of [["판매처처리가능", "manual", ["ORD-12", "ORD-14", "CAN-03", "CAN-04"]], ["출고확인중", "trade_link", ["ORD-12", "ORD-14", "CAN-03"]], ["판매자전달대기", "manual", ["ORD-12", "ORD-14", "CAN-23"]], ["판매자확인필요", "manual", ["ORD-12", "ORD-14", "CAN-03", "CAN-06"]], ["판매자확인필요", "self", ["ORD-12", "CAN-28", "ORD-14"]]] as [string, Kind, string[]][]) {
    const x = await reship(k); x.claim = await b.save(a, async c => { x.claim = await b.claim(c, a, x, at); return run(x, ...ask)(c); }) as string; await before(run(x, "확인", "ORD-28"));
    const open: string[] = []; for (const r of every.filter(r => r.from_state === state)) if (said(await b.attempt(a, run(x, r.transition_id.slice(4)))) === "저장됨") open.push(r.transition_id.slice(4)); assert.deepEqual(open.sort(), left[state], `${k} ${state}`); stuck++;
    for (const n of open.filter(n => ["CAN-05", "CAN-08", "CAN-26"].includes(n))) await yes(`${k} ${state}: ${n} 뒤 반송 처리로 닫음`, run(x, n, "CAN-22")); for (const n of open.filter(n => ["CAN-04", "CAN-07", "CAN-25"].includes(n))) await no(`${k} ${state}: ${n} 뒤의 취소 완료`, run(x, n, "CAN-09"), past, [spent]);
  }
  process.stdout.write(`통과 CX04 앞 판에서 재발송이 먼저 따로 끝난 취소 ${stuck}가지에서 남는 길이 정한 것뿐이고, 출고됨을 거치면 반송 처리로 닫힘\n`);
  process.stdout.write(`통과 CX01 끝난 재발송을 근거로 한 CAN-01·02·39·09·21·29와 공급처에 묻는 CAN-03·20·23·28(${asked}칸)을 거부하고 CAN-42·17·32와 재발송을 지금 끝내는 취소 ${four}가지는 저장(공급처 3종)\n`);

  // CX05: 취소가 열려 있으면 재발송만 먼저 끝낼 수 없다. 남은 취소의 상태 × 재발송을 끝내는 전이. RET는 교환을 옮긴다. |는 앞 저장과 이번 저장을 나눈다.
  const both = (o: Swap, names: readonly string[]): Run => async c => { const x = { ...o }; for (const n of names) if (n.startsWith("RET") || n === "ORD-42") await b.move(c, a, n === "ORD-42" ? x.run : x.swap, n, at); else x.claim = await run(x, n)(c) as string ?? x.claim; return x.claim; };
  const until = async (k: Kind, sentAlready: boolean, path: readonly string[]) => { const o = await reship(k, sentAlready); let part: string[] = []; for (const n of [...path, "|"]) if (n !== "|") part.push(n); else if (part.length) { o.claim = await b.save(a, both(o, part)) as string ?? o.claim; part = []; } return o; };
  const sold = ["ORD-16", "RET-08"], held = ["ORD-12", "ORD-14"], ask = (k: Kind) => k === "self" ? "CAN-28" : "CAN-03";
  const cases: [string, string, boolean, (k: Kind) => string[] | null][] = [
    ["ORD-07", "감지됨", false, () => ["감지", "ORD-05"]], ["ORD-07", "판매처처리가능", false, () => ["ORD-05", "CAN-02"]],
    ["ORD-28", "감지됨", true, () => ["감지", ...held]], ["ORD-28", "판매처처리가능", true, k => k === "self" ? [...held.slice(0, 1), "CAN-28", "|", "ORD-14", "CAN-07"] : [...held, "CAN-03", "CAN-04"]], ["ORD-28", "출고확인중", true, k => k === "self" ? null : [...held, "CAN-03"]], ["ORD-28", "판매자전달대기", true, k => k === "manual" ? [...held, "CAN-23"] : null], ["ORD-28", "판매자확인필요", true, k => k === "self" ? ["ORD-12", "CAN-28", "ORD-14"] : [...held, "CAN-03", "CAN-06"]],
    ["ORD-19", "감지됨", true, () => ["감지", ...sold]], ["ORD-19", "출고확인중", true, k => k === "self" ? null : ["CAN-03", "|", ...sold]], ["ORD-19", "판매처처리가능", true, k => k === "self" ? null : ["CAN-03", "|", ...sold, "|", "CAN-04"]]];
  const leftOpen = new Set<string>(); let barred = 0, joined = 0;
  for (const k of kinds) for (const [stop, state, sentAlready, path] of cases) {
    const names = path(k); if (!names) continue; const o = await until(k, sentAlready, names), label = `${k} ${state} ${stop}`; assert.equal((await db.query("SELECT cancel_state s FROM claims WHERE id=$1", [o.claim])).rows[0].s, state, label);
    await no(`${label}만`, run(o, "확인", stop), alone, [early]); const one: Change = [early[0], stops, stops.replace(new RegExp(`'TRN-${stop}',?`), "").replace(",)", ")")]; await no(`${label}: 그 전이만 뺀 변이`, run(o, "확인", stop), alone, [one]); leftOpen.add(`${stop} ${state}`); barred++;
    // 같은 자료에서 취소까지 함께 끝내면 받는다. 먼저 당겨 검사하면 그때는 취소가 남아 있으므로 거부한다.
    const close = ({ 감지됨: "CAN-01", 판매처처리가능: "CAN-09" } as Record<string, string>)[state] ?? null; if (close) { await yes(`${label}과 ${close}`, run(o, "확인", close, stop)); await yes(`${label} 뒤 ${close}`, run(o, "확인", stop, close)); await no(`${label}을 먼저 당김`, run(o, "확인", stop, "당김", close), alone, [early]); joined += 2; }
    // 출고됨으로 끝나는 취소는 반송 처리를 기다리며 남아도 된다.
    for (const out of state === "출고확인중" ? ["CAN-05", "CAN-26"] : state === "판매자확인필요" ? ["CAN-08"] : []) { await keep(`${label}과 ${out}`, run(o, "확인", out, stop), alone, [early[0], "AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN\n  RAISE EXCEPTION '이행중단과", "AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN\n  RAISE EXCEPTION '이행중단과"]); await yes(`${label}과 ${out}, 반송 처리까지`, run(o, "확인", out, stop, "CAN-22")); joined += 2; }
  }
  // 막지 않는 것: 열린 취소가 없는 재발송의 끝, 앞에서 출고됨이 된 취소가 남은 것, 닫힌 취소만 있는 것, 취소가 열린 채 교환이 끝나는 TRN-ORD-42.
  for (const k of kinds) {
    const o = await until(k, true, ["감지", ...sold]); for (const n of ["RET-05", "RET-09", "RET-25"]) await keep(`${k} 취소가 열린 채 ${n}+ORD-42`, both(o, [n, "ORD-42"]), alone, [early[0], stops, stops.replace(")", ",'TRN-ORD-42')")]);
    const out = await until(k, true, [...held, "CAN-42"]); await yes(`${k} 출고됨인 취소가 남은 재발송의 끝`, run(out, "확인", "ORD-28")); await b.save(a, run(out, "CAN-38")); await yes(`${k} 닫힌 취소만 있는 재발송의 끝`, run(out, "확인", "ORD-28")); joined += 5;
  }
  { const o = await until("manual", false, ["감지", "ORD-05"]); await b.save(a, run(o, "CAN-17")); await yes("취소가 철회된 뒤 멈춘 재발송의 끝", run(o, "확인", "ORD-07")); joined++; }
  assert.equal(leftOpen.size, cases.length); process.stdout.write(`통과 CX05 취소가 열린 채 재발송만 끝내는 저장 ${barred}칸(전이와 취소 상태 ${leftOpen.size}가지, 공급처 3종)을 거부하고, 함께 끝내거나 출고됨으로 끝나거나 교환이 끝나는 저장 ${joined}칸은 저장\n`);

  // CX02: 회수 중에 온 취소와, 교환이 철회·거부된 뒤에 온 취소. 원 이행의 상태마다 가는 길이 회수가 없을 때와 같다.
  const table: [State, string, string][] = [["송장수령", "CAN-42", "CAN-02"], ["송장오류", "CAN-42", "CAN-02"], ["송장반영중", "CAN-42", "CAN-01"], ["반영확인필요", "CAN-42", "CAN-02"], ["발송처리완료", "CAN-42", "CAN-02"], ["발송 뒤 가림", "CAN-42", "CAN-01"], ["이행중단", "CAN-43", "CAN-42"], ["중단 뒤 가림", "CAN-43", "CAN-01"]]; let cells = 0;
  for (const [state, way, wrong] of table) for (const [when, ...path] of [["접수감지"], ["회수진행", "RET-01"], ["검수대기", "RET-01", "RET-02"], ["판매처처리대기", "RET-01", "RET-02", "RET-03"], ["고객철회됨", "RET-01", "RET-02", "RET-24"], ["거부완료", "RET-01", "RET-02", "RET-03", "RET-09"]]) {
    const o = await b.make(a, "manual", state), swap = await add(o, "exchange", ...path), label = `${state} ${when}`; await yes(`${label} ${way}`, t.play(o, way)); const bad = said(await b.attempt(a, t.play(o, wrong))); assert.match(bad, /^23514 /, `${label} ${wrong}`); cells++;
    if (state !== "발송처리완료") continue; const key = await b.save(a, t.play(o, "CAN-42")) as string, open2 = when !== "고객철회됨" && when !== "거부완료"; await b.save(a, c => b.move(c, a, key, "CAN-38", day(9))); const due = (await b.facts(o)).mask_due_at; assert.equal(due === null, open2, `${label}: 회수가 열려 있으면 기한이 없음`); if (open2) { await b.save(a, async c => { for (const n of ({ 접수감지: ["RET-15"], 회수진행: ["RET-16"], 검수대기: ["RET-24"], 판매처처리대기: ["RET-25"] } as Record<string, string[]>)[when!]!) await b.move(c, a, swap, n, day(12)); }); assert.equal((await b.facts(o)).mask_due_at.getTime(), day(42).getTime(), `${label}: 늦게 끝난 회수부터 30일`); }
  }
  // 회차: 같은 번호를 쓰는 교환과 취소는 종류가 달라 서로의 회차를 막지 않는다. 취소의 회차는 취소만 본다.
  { const o = await order(), key = `K${o.item}`, k = { external_claim_key: key }, notYet = "같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능"; const swap = await b.save(a, c => claim(c, o, "exchange", k)); await no("교환만 있는 번호의 취소 2회차", c => b.claim(c, a, o, at, { ...k, claim_round: 2 }), notYet); const one = await b.save(a, c => b.claim(c, a, o, at, k)); await b.save(a, async c => { await b.move(c, a, one, "CAN-42", at); await b.move(c, a, one, "CAN-38", at); }); await yes("교환이 열린 채 취소 2회차", c => b.claim(c, a, o, at, { ...k, claim_round: 2 })); await on(swap, "RET-15"); await yes("교환 철회 뒤 취소 2회차", c => b.claim(c, a, o, at, { ...k, claim_round: 2 }));
    await no("같은 번호의 교환 2회차(T277-304)", c => claim(c, o, "exchange", { ...k, claim_round: 2 }), notYet); }
  process.stdout.write(`통과 CX02 회수 중과 철회·거부 뒤에 온 취소 ${cells}칸(원 이행 상태 ${table.length}개), 늦게 끝난 쪽부터 30일, 교환과 취소의 회차가 서로 막지 않음\n`);
  // 판매처가 교환을 반품으로 바꿔도 종류를 바꾸지 않는다. TRN-RET-05로 닫는다.
  { const o = await order(), k = await add(o, "exchange", "RET-01", "RET-02", "RET-03"); await no("교환의 종류를 반품으로", c => c.query("UPDATE claims SET kind='return' WHERE id=$1", [k]), "클레임의 판매처 번호·상품주문·종류·회차 변경 금지"); await on(k, "RET-05"); await no("반품으로 바뀌어 처리완료인 교환의 돌려보내기", task(k, [o.item]), msg.state); process.stdout.write("통과 CX03 반품으로 바뀐 교환은 종류를 바꾸지 않고 처리완료로 닫고 돌려보내기를 열지 않음\n"); }
  process.stdout.write(`통과 변이 ${killed()}종이 모두 드러남\n`);
} finally { await e.close(); }
