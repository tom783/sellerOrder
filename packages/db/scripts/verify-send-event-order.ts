import assert from "node:assert/strict";
import { one } from "./dispatch-calendar-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { GONE, type Scene } from "./line-left-unsent-fixture.ts";
import { maybeGround } from "./maybe-sent-fixture.ts";

// T277-401 보내기의 결과를 기다리는지 보는 판정(so_send_result_open)이 아직 적지 않은 사건을 아는지 본다(DB.md §31.3). 상태를 바꾼 뒤 그 사건을 적기 전에 줄을 끝내거나 보류하거나 취소하는 차례를 모두 만든다. 격리 PG17 전용.
const t = await maybeGround("eventorder"), { db, ok, same, deny, allow, step, make, failed, mixed, end, shift } = t, nil = null as unknown as string, sure = { reason_code: "post_failed" };
type Act = (v: Scene) => Promise<unknown>;
type Turn = [name: string, more?: Record<string, unknown>];
const OPEN = "so_send_result_open", RESULT = "보내기의 결과가 나오기 전에는 ", WORD = { 뺌: "발주서에서 뺄 수 없음", 보류: "발주를 보류할 수 없음" };
const hold: Act = v => t.move(db, v.i.run, "ORD-05"), cancel: Act = async v => { const b = await t.sheet(v), key = await h.claim(db, b, v.i.item); await h.drop(db, b, (await db.query("SELECT id,order_item_id item,external_status_raw raw,observed_at::text at FROM claims WHERE id=$1", [key])).rows[0] as h.Cancel); };
/** act를 한 뒤 미룬 검사를 당긴다. 이름이 없으면 모두다. */
const pull = (act: Act, name = "ALL"): Act => async v => { await act(v); await db.query(`SET CONSTRAINTS ${name} IMMEDIATE`); await db.query(`SET CONSTRAINTS ${name} DEFERRED`); };
/** 아직 하지 않은 전이의 사건을 당겨 적고 act를 한 뒤 상태를 바꾼다. */
const early = (turns: Turn[], act: Act): Act => async v => { const n = BigInt(await one(db, "SELECT version FROM purchase_orders WHERE id=$1", [v.x])); for (const [k, [name, more]] of turns.entries()) await t.event(db, v.x, name, String(n + BigInt(k + 1)), more ?? {}); await act(v); for (const [name] of turns) await t.turn(db, v.x, name); };
/** 한 저장의 차례. 처음 보내기에서 모름 → 다시 → 확실, 확실한 실패 뒤의 같은 차례, 다시 보내 모름, 다시 보내 확실. */
const U4: Turn[] = [["PO-04"], ["PO-07"], ["PO-08"], ["PO-07", sure]], U8: Turn[] = [["PO-08"], ...U4.slice(1)], U2: Turn[] = [["PO-08"], ["PO-07"]], S2: Turn[] = [["PO-08"], ["PO-07", sure]];
const late = (turns: Turn[], first: number[], act: Act = end, miss: number[] = []): Act => v => mixed(v, first, turns, () => act(v), miss);
const resent = async () => { const v = await failed(); await t.start(v, "PO-08"); await step(); return v; };

/** 판정의 조건을 하나씩 뺀 판. */
const COUNT = "\n  AND p.version=(SELECT count(*) FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.aggregate_version<=p.version)", LESS = {
  "사건 수": [COUNT, ""], "마지막 사건의 상태": ["(last_state=p.state\n  AND ", "("], "지금 판까지만 셈": [" AND e.aggregate_version<=p.version)", ")"], "둘 다": [" OR p.state IN ('전달실패','취소됨') AND (last_state=p.state", " OR false AND (last_state=p.state"],
} as const;
type Less = keyof typeof LESS;
/** opens: 그 조건을 빼면 저장되는 판. 비면 다른 검사도 막는다: 끝내 적지 않은 사건, 실패를 적은 저장에서 옮기기(DB.md §31.3). */
const rows: [no: string, name: string, word: keyof typeof WORD, ready: () => Promise<Scene>, act: Act, opens: Less[]][] = [
  ["L1", "첫 보내기에서 모름, 다시 보내 확실. 마지막 사건만 적고 뺌", "뺌", make, late(U4, [3]), ["사건 수", "둘 다"]],
  ["L2", "확실한 실패 뒤 L1과 같은 차례", "뺌", failed, late(U8, [3]), ["사건 수", "둘 다"]],
  ["L3", "다시 보내는 중인 차수: 모르는 실패로 상태만 바꾸고 뺀 뒤 사건을 적음", "뺌", resent, late([["PO-07"]], []), ["둘 다"]],
  ["L4", "확실한 실패 뒤 다시 보내 모름. 두 사건 전에 뺌", "뺌", failed, late(U2, []), ["사건 수", "둘 다"]],
  ["L4h", "L4의 차례에서 보류", "보류", failed, late(U2, [], hold), ["사건 수", "둘 다"]],
  ["L4c", "L4의 차례에서 취소 진행", "보류", failed, late(U2, [], cancel), ["사건 수", "둘 다"]],
  ["L5", "확실한 실패 뒤 다시 보내 또 확실. 두 사건 전에 뺌", "뺌", failed, late(S2, []), ["사건 수", "둘 다"]],
  ["L6", "L1의 차례에서 모르는 실패의 사건을 끝내 적지 않음", "뺌", make, late(U4, [0, 2, 3], end, [1]), []],
  ["L6m", "L1의 차례에서 모르는 실패의 사건만 뺀 뒤에 적음", "뺌", make, late(U4, [0, 2, 3]), ["사건 수", "둘 다"]],
  ["L7", "빠진 사건 수만큼 앞으로 할 전이의 사건을 당겨 적고 뺌", "뺌", failed, v => t.ahead(v), ["사건 수", "지금 판까지만 셈", "둘 다"]],
  ["L8", "L1의 차례에서 한 저장에 옮김까지", "뺌", make, late(U4, [3], shift), []],
  ["L8p", "L8에서 미룬 검사를 모두 당김", "뺌", make, late(U4, [3], pull(shift)), []],
  ["L8q", "L8에서 옮기는 검사만 당김", "뺌", make, late(U4, [3], pull(shift, "switch_leave")), []],
  ["L8r", "L4의 차례에서 한 저장에 옮기고 옮기는 검사만 당김", "뺌", failed, late(U2, [], pull(shift, "switch_leave")), ["사건 수", "둘 다"]],
  ["P3", "확실한 실패가 저장된 차수: 다시 보내기의 사건을 당겨 적고 뺌, 그 뒤 상태를 바꿈", "뺌", failed, early([["PO-08"]], end), ["마지막 사건의 상태", "둘 다"]],
  ["P3h", "P3의 차례에서 취소 진행", "보류", failed, early([["PO-08"]], cancel), ["마지막 사건의 상태", "둘 다"]],
];

try {
  await t.begin(); const alone: Record<string, string[]> = {}; let marks = 0;
  for (const [no, name, word, ready, act, opens] of rows) {
    const v = await ready(); await deny(`${no} ${name}`, { by: "so_send_result_guard", message: RESULT + WORD[word] }, () => act(v)); const got: string[] = [];
    for (const [less, [from, to]] of Object.entries(LESS)) { const r = await t.mutant(OPEN, from, to, () => t.attempt(db, () => act(v))) as { error?: h.Failure }; if (r.error) assert.equal(r.error.code, "23514", `${no} ${less}: ${r.error.message}`); else got.push(less); marks++; process.stdout.write(`변이 ${no} ${less}: ${r.error ? `거부 ${r.error.message}` : "저장됨"}\n`); }
    assert.deepEqual(got, opens, `${no}에서 조건을 빼면 저장되는 판`); for (const less of got) (alone[less] ??= []).push(no); await step();
  }
  same("조건마다 그것 하나만 빼도 저장되는 장면이 있음", Object.keys(LESS).sort(), Object.keys(alone).sort());
  ok(`SE01 사건을 늦게 적거나 당겨 적는 차례 ${rows.length}가지 모두 거부, 조건 셋을 하나씩 뺀 변이와 통째로 뺀 변이가 저마다 드러남`);
  { // 줄을 그대로 두어도 빠진 사건은 저장을 끝낼 때 거부된다
    const v = await make(); await deny("L6x 가운데 사건을 끝내 적지 않음, 줄은 그대로", { by: "so_state_event_required", message: "상태 변경과 같은 transaction의 사건 필요" }, () => late(U4, [0, 2, 3], async () => undefined, [1])(v)); await step();
    ok("SE02 끝내 적지 않은 사건은 저장을 끝낼 때 거부");
  }
  { // 상태를 여러 번 바꿨어도 사건을 모두 적은 뒤면 저장된다. 서버가 지킬 차례다
    for (const [name, act] of [["뺌", end], ["보류", hold], ["취소 진행", cancel]] as [string, Act][]) { const v = await failed(); await allow(`L9 확실한 실패 뒤 다시 보내 또 확실, 두 사건을 모두 적고 ${name}`, () => late(S2, [0, 1], act)(v)); const w = await make(); await allow(`L9 첫 보내기에서 모름, 다시 보내 확실, 네 사건을 모두 적고 ${name}`, () => late(U4, [0, 1, 2, 3], act)(w)); await step(); }
    ok("SE03 사건을 모두 적은 뒤에 빼거나 보류하거나 취소하면 저장");
  }
  { // 모르는 실패가 저장된 차수에서 다시 보내기와 확실한 실패의 사건을 당겨 적고 빼면 저장된다. 끝의 모습과 그 뒤의 판정이 보통 차례와 같다
    const look = async (v: Scene) => [(await db.query("SELECT state,version::int FROM purchase_orders WHERE id=$1", [v.x])).rows, (await db.query("SELECT transition_id,from_state,to_state,aggregate_version::int,reason_code FROM state_events WHERE batch_id=$1 ORDER BY aggregate_version", [v.x])).rows, (await db.query("SELECT ended_at IS NOT NULL ended,left_unsent FROM po_lines WHERE id=$1", [v.line])).rows, await one(db, "SELECT state FROM fulfillment_runs WHERE id=$1", [v.i.run])];
    for (const [name, act] of [["뺌", end], ["취소 진행", cancel]] as [string, Act][]) { const v = await failed(nil), w = await failed(nil); await early(S2, act)(v); await step(); await late(S2, [0, 1], act)(w); await step(); same(`P1 ${name}: 끝의 모습`, JSON.stringify(await look(w)), JSON.stringify(await look(v))); if (act === end) for (const x of [v, w]) await deny(`P1 ${name}: 그 뒤 옮김`, GONE, () => t.go(x)); }
    { const v = await failed(nil); await deny("P1 옮김까지 한 저장", GONE, () => early(S2, shift)(v)); await deny("P1 보류: 보류한 주문이 남아 다시 보내지 못함", { by: "so_send_start_guard", message: "보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음" }, () => early(S2, hold)(v)); await deny("P2 당겨 적고 상태는 끝내 바꾸지 않음", { by: "so_handoff_event_guard", message: "사건은 상태를 바꾼 뒤에 기록" }, async () => { const n = BigInt(await one(db, "SELECT version FROM purchase_orders WHERE id=$1", [v.x])); await t.event(db, v.x, "PO-08", String(n + 1n)); await t.event(db, v.x, "PO-07", String(n + 2n), sure); await end(v); }); }
    ok("SE04 사건을 당겨 적은 차례는 저장되어도 끝의 모습이 보통 차례와 같고, 옮기는 것은 똑같이 거부");
  }
  await db.query("ROLLBACK"); process.stdout.write(`T277-401 사건을 적는 차례 ${t.total()}건 통과, 변이 ${marks}가지\n`);
} finally { await t.e.close(); }
