import { describe, expect, it } from "vitest";
import { cancelAnswer, claimTask, replacementState, soldOutAnswer, type LastEvent } from "./home-claim-facts.ts";
import { claimBadge, type Claim, type Run } from "./home-task-facts.ts";

const at = new Date("2026-12-26T03:00:00.000Z"), later = new Date("2026-12-26T05:00:00.000Z");
const cancel = (state: string): Claim => ({ id: "c", order_item_id: "i", kind: "cancel", cancel_state: state as Claim["cancel_state"], return_state: null, deadline_at: null, deadline_date_only: null });
const back = (kind: "return" | "exchange", state: string): Claim => ({ ...cancel("감지됨"), kind, cancel_state: null, return_state: state as Claim["return_state"] });
const run = (state: string, kind = "primary") => ({ kind, state }) as Run;
const last = (transition: string): LastEvent => ({ transition, at });
type Facts = Parameters<typeof claimTask>[0];
const taskOf = (claim: Claim, more: Partial<Facts> = {}) => claimTask({ claim, badge: claimBadge(claim, more.shipped ?? null, more.run, more.sending ?? false), run: undefined, sending: false, canceled: false, shipped: null, last: undefined, unlinked: false, ...more });

describe("클레임 할 일의 종류", () => {
  it("취소는 상태와 판매처의 취소 확정, 보내는 중인지로 가른다", () => {
    for (const state of ["판매자전달대기", "판매자확인필요", "판매처처리가능"]) {
      expect(taskOf(cancel(state))).toBe("cancel_before_shipping");
      // 이미 나갔으면 막을 수 없다. 계약이 거부하는 조합을 만들지 않는다(R410).
      expect(taskOf(cancel(state), { shipped: true })).toBeNull();
    }
    expect(taskOf(cancel("출고됨"), { shipped: true })).toBe("already_shipped"); expect(taskOf(cancel("출고됨"), { shipped: true, canceled: true })).toBe("canceled_shipment");
    expect(taskOf(cancel("감지됨"), { sending: true })).toBe("cancel_while_sending"); expect(taskOf(cancel("감지됨"), { sending: true, shipped: true })).toBeNull();
    expect(taskOf(cancel("감지됨"), { run: run("이행중단") })).toBe("claim_check"); expect(taskOf(cancel("감지됨"), { run: run("발주전송됨") })).toBeNull(); expect(taskOf(cancel("출고확인중"))).toBeNull();
  });
  it("반품과 교환은 마지막 전이를 알 때만 회수 지연과 판매처 처리를 가른다", () => {
    expect(taskOf(back("return", "판매자회수안내대기"))).toBe("collection_notice");
    for (const [transition, kind] of [["TRN-RET-04", "collection_delayed"], ["TRN-RET-03", "marketplace_processing"], ["TRN-RET-08", "marketplace_processing"], ["TRN-RET-19", "marketplace_processing"], ["TRN-RET-20", "marketplace_processing"], ["TRN-RET-27", "marketplace_processing"], ["TRN-RET-99", null]] as const)
      expect(taskOf(back("return", "판매처처리대기"), { last: last(transition) }), transition).toBe(kind);
    expect(taskOf(back("return", "판매처처리대기"))).toBeNull(); expect(taskOf(back("return", "검수대기"))).toBeNull();
    expect(taskOf(back("exchange", "재발송대기"))).toBe("claim_check"); expect(taskOf(back("exchange", "재발송대기"), { last: last("TRN-RET-26") })).toBeNull(); expect(taskOf(back("return", "재발송대기"))).toBeNull();
  });
  it("연결되지 않은 주문에는 공급처가 있어야 하는 종류를 말하지 않는다", () => {
    expect(taskOf(cancel("판매처처리가능"), { unlinked: true })).toBe("cancel_before_shipping"); expect(taskOf(cancel("감지됨"), { unlinked: true, sending: true })).toBeNull();
    expect(taskOf(back("return", "판매자회수안내대기"), { unlinked: true })).toBeNull(); expect(taskOf(back("return", "판매처처리대기"), { unlinked: true, last: last("TRN-RET-04") })).toBeNull();
  });
});

describe("공급처의 답", () => {
  type Answer = Parameters<typeof cancelAnswer>[0];
  const answerOf = (state: string, more: Partial<Answer> = {}) => cancelAnswer({ task: state === "출고됨" ? "already_shipped" : "cancel_before_shipping", claim: cancel(state), last: undefined, supplier: { self: false, id: "s" }, replacement: false, unlinked: false, repliedAt: null, soldOutAt: null, ...more });
  const state = (value: string) => ({ state: value, result: null, answeredAt: null });
  it("전이를 모르면 답을 짐작하지 않는다", () => {
    for (const value of ["판매자확인필요", "판매처처리가능", "출고됨"]) { expect(answerOf(value)).toBeNull(); expect(answerOf(value, { last: last("TRN-CAN-99") })).toBeNull(); }
    expect(answerOf("판매자전달대기")).toEqual(state("needs_delivery"));
  });
  it("답한 시각은 회신한 때이고 없으면 전이한 때다. 답에는 늘 결과가 있다", () => {
    for (const transition of ["TRN-CAN-04", "TRN-CAN-07", "TRN-CAN-25"]) expect(answerOf("판매처처리가능", { last: last(transition) }), transition).toEqual({ state: "answered", result: "stopped", answeredAt: at });
    expect(answerOf("판매처처리가능", { last: last("TRN-CAN-04"), repliedAt: later })).toMatchObject({ answeredAt: later });
    expect(answerOf("판매처처리가능", { last: last("TRN-CAN-39"), soldOutAt: later })).toEqual({ state: "answered", result: "out_of_stock", answeredAt: later });
    for (const transition of ["TRN-CAN-05", "TRN-CAN-08", "TRN-CAN-26", "TRN-CAN-41"]) expect(answerOf("출고됨", { last: last(transition) }), transition).toEqual({ state: "answered", result: "already_shipped", answeredAt: at });
    for (const [transition, value] of [["TRN-CAN-06", "waiting"], ["TRN-CAN-47", "waiting"], ["TRN-CAN-27", "needs_delivery"], ["TRN-CAN-28", "self_ship"]] as const) expect(answerOf("판매자확인필요", { last: last(transition) }), transition).toEqual(state(value));
  });
  it("발주 전이라는 답은 교환 재발송에 주지 않고, 송장이 먼저 온 취소는 묻지 않은 것이다", () => {
    expect(answerOf("판매처처리가능", { last: last("TRN-CAN-02") })).toEqual(state("before_order")); expect(answerOf("판매처처리가능", { last: last("TRN-CAN-02"), replacement: true })).toBeNull();
    expect(answerOf("출고됨", { last: last("TRN-CAN-42"), supplier: { self: true, id: null } })).toEqual(state("not_asked"));
  });
  it("직접 출고는 판매자가 답한 것이고 연결되지 않은 주문은 물을 공급처가 없다", () => {
    for (const value of ["판매자전달대기", "판매처처리가능", "출고됨"]) expect(answerOf(value, { supplier: { self: true, id: null } }), value).toEqual(state("self_ship"));
    expect(answerOf("판매처처리가능", { unlinked: true })).toEqual(state("before_order")); expect(answerOf("판매자확인필요", { unlinked: true })).toBeNull(); expect(answerOf("출고됨", { unlinked: true })).toEqual(state("not_asked"));
    expect(soldOutAnswer({ self: true, id: null }, at)).toEqual(state("self_ship")); expect(soldOutAnswer({ self: false, id: null }, null)).toEqual({ state: "answered", result: "out_of_stock", answeredAt: null });
  });
});

it("교환 재발송은 보냈는지 확실할 때만 말하고, 멈춘 것은 교환이 승인 뒤 다르게 끝난 때만이다", () => {
  const state = (value: string | undefined, { hasReplacement = true, sending = false, otherOutcome = false, selfShip = false } = {}) =>
    replacementState(value === undefined ? undefined : run(value), { hasReplacement, sending, otherOutcome, selfShip });
  expect(state(undefined, { hasReplacement: false })).toBe("none"); expect(state(undefined)).toBeNull();
  for (const value of ["신규", "매칭필요", "발주대기"]) expect(state(value), value).toBe("none");
  for (const value of ["발주전송됨", "공급사확인", "송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료"]) expect(state(value, { otherOutcome: true }), value).toBe("shipped");
  for (const value of ["발주보류", "이행중단", "출고중지됨", "공급사불가"]) expect(state(value), value).toBeNull();
  expect(state("발주보류", { otherOutcome: true })).toBe("stopped"); expect(state("발주대기", { sending: true, otherOutcome: true })).toBeNull();
  expect(state("공급사확인", { selfShip: true })).toBe("self_ship_tracking_pending");
  for (const value of ["송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료"]) expect(state(value, { selfShip: true }), value).toBe("self_ship_shipped");
  expect(state("발주전송됨", { selfShip: true })).toBeNull();
});
