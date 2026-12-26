import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { badgeOrder, claimBadge, claimDeadline, claimDue, claimShipped, deadlineWhen, directBadge, dispatchSchedule, finiteDate, isDateOnly, missingBadge, nearestDeadline, orderDeadline, sameTime, selectBadge, stockUnconfirmed,
  type BadgeTask, type Claim, type Run } from "./home-task-facts.ts";
import type { S } from "./read-model.ts";

const at = (value: string) => new Date(value), asOf = "2026-12-24T06:00:00.000Z";
const later = at("2026-12-24T09:00:00.000Z"), dayEnd = at("2026-12-24T14:59:59.999Z");
const claim = (patch: Partial<Claim> = {}): Claim => ({ id: "c", order_item_id: "i", kind: "cancel", cancel_state: "감지됨", return_state: null, deadline_at: null, deadline_date_only: null, ...patch });
const run = (state: string, kind: "primary" | "replacement" = "primary") => ({ kind, state }) as Run;
const none = { deadlineKind: null, dueDateOnly: null };

describe("기한의 종류와 날짜만인지", () => {
  it("날짜만인 기한은 한국 시간 그날의 끝이고 1밀리초만 달라도 시각이다", () => {
    expect(isDateOnly(dayEnd)).toBe(true);
    expect(isDateOnly(at("2026-12-24T14:59:59.998Z"))).toBe(false);
    expect(isDateOnly(at("2026-12-24T23:59:59.999Z"))).toBe(false);
    expect(deadlineWhen(dayEnd, true)).toEqual({ precision: "date", date: "2026-12-24", at: null });
    // UTC로는 24일이지만 한국은 25일이다.
    expect(deadlineWhen(at("2026-12-24T15:00:00.000Z"), false)).toEqual({ precision: "datetime", date: "2026-12-25", at: "2026-12-24T15:00:00.000Z" });
  });
  it("원천의 기한과 같을 때만 발송 기한이라고 말한다", () => {
    expect(orderDeadline(later, later, run("송장오류"))).toEqual({ deadlineKind: "shipping", dueDateOnly: false });
    expect(orderDeadline(dayEnd, dayEnd, run("송장오류"))).toEqual({ deadlineKind: "shipping", dueDateOnly: true });
    expect(orderDeadline(later, dayEnd, run("송장오류"))).toEqual(none);
    expect(orderDeadline(later, null, run("송장오류"))).toEqual(none);
    expect(orderDeadline(null, later, run("송장오류"))).toEqual(none);
    expect(orderDeadline(later, later, undefined)).toEqual(none);
  });
  it("교환 재발송은 교환 처리 기한만 쓰고 원 주문의 발송 기한을 쓰지 않는다", () => {
    const exchange = claim({ kind: "exchange", cancel_state: null, deadline_at: later, deadline_date_only: false });
    expect(orderDeadline(later, later, run("송장오류", "replacement"), exchange)).toEqual({ deadlineKind: "exchange_claim", dueDateOnly: false });
    expect(orderDeadline(dayEnd, dayEnd, run("송장오류", "replacement"), exchange)).toEqual(none);
    expect(orderDeadline(later, later, run("송장오류", "replacement"))).toEqual(none);
  });
  it("발주 시각은 날짜만일 수 없다", () => {
    expect(dispatchSchedule(later)).toEqual({ deadlineKind: "dispatch_schedule", dueDateOnly: false });
    expect(dispatchSchedule(dayEnd)).toEqual(none);
    expect(dispatchSchedule(null)).toEqual(none);
  });
  it("클레임은 구분에 맞는 기한만 받고 취소만 발송 기한으로 물러선다", () => {
    expect(claimDeadline(later, claim({ deadline_at: later, deadline_date_only: false }), dayEnd, run("발주전송됨"))).toEqual({ deadlineKind: "cancel_claim", dueDateOnly: false });
    // 날짜만인지 기록되지 않은 기한은 종류만 알고 언제인지는 모른다.
    expect(claimDeadline(later, claim({ deadline_at: later }), null, undefined)).toEqual({ deadlineKind: "cancel_claim", dueDateOnly: null });
    expect(claimDeadline(dayEnd, claim(), dayEnd, run("송장수령"))).toEqual({ deadlineKind: "shipping", dueDateOnly: true });
    for (const kind of ["return", "exchange"] as const) expect(claimDeadline(dayEnd, claim({ kind }), dayEnd, run("송장수령"))).toEqual(none);
    expect(claimDeadline(dayEnd, claim(), dayEnd, run("송장수령", "replacement"))).toEqual(none);
    expect(claimDeadline(null, claim({ deadline_at: later }), null, undefined)).toEqual(none);
  });
  it("이미 판매처에서 발송 처리된 주문의 취소에는 발송 기한을 주지 않는다", () => {
    for (const state of ["발송처리완료", "수취인가림"]) expect(claimDeadline(dayEnd, claim(), dayEnd, run(state))).toEqual(none);
  });
});

describe("기한이 적혀 있지 않은 클레임", () => {
  const forever = Infinity as unknown as Date;
  it("DB의 infinity는 모르는 기한이고 같은 시각이라고 하지 않는다", () => {
    expect(finiteDate(forever)).toBeNull(); expect(finiteDate(-Infinity as unknown as Date)).toBeNull(); expect(finiteDate(null)).toBeNull(); expect(finiteDate(later)).toBe(later);
    expect(sameTime(forever, forever)).toBe(false); expect(sameTime(later, forever)).toBe(false); expect(sameTime(later, new Date(later))).toBe(true);
    expect(claimDeadline(later, claim({ deadline_at: forever }), null, undefined)).toEqual(none);
  });
  it("아는 처리 기한을 쓰고, 취소만 그다음에 발송 기한을 쓴다 (R439)", () => {
    expect(claimDue(claim({ deadline_at: later }), dayEnd, run("발주전송됨"))).toBe(later);
    expect(claimDue(claim(), dayEnd, run("발주전송됨"))).toBe(dayEnd);
    expect(claimDue(claim({ deadline_at: forever }), dayEnd, run("발주전송됨"))).toBe(dayEnd);
    expect(claimDue(claim(), null, run("발주전송됨"))).toBeNull();
    for (const kind of ["return", "exchange"] as const) expect(claimDue(claim({ kind, deadline_at: forever }), dayEnd, run("발주전송됨"))).toBeNull();
    for (const state of ["발송처리완료", "수취인가림"]) expect(claimDue(claim(), dayEnd, run(state))).toBeNull();
    expect(claimDue(claim(), dayEnd, run("발주전송됨", "replacement"))).toBeNull(); expect(claimDue(claim(), dayEnd, undefined)).toBeNull();
  });
});

describe("클레임의 배지와 나갔는지", () => {
  it("나갔는지 모르면 나가지 않았다고 하지 않는다", () => {
    expect(claimShipped(claim(), run("발주전송됨"), true)).toBeNull();
    expect(claimShipped(claim(), run("발주대기"), true)).toBeNull();
    expect(claimShipped(claim(), undefined, false)).toBeNull();
    expect(claimShipped(claim(), run("발주대기"), false)).toBe(false);
    expect(claimShipped(claim({ cancel_state: "판매처처리가능" }), run("출고중지됨"), true)).toBe(false);
    for (const state of ["송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료", "수취인가림"]) expect(claimShipped(claim(), run(state), false), state).toBe(true);
    expect(claimShipped(claim({ cancel_state: "출고됨" }), run("발주전송됨"), true)).toBe(true);
  });
  it("취소는 상태로 가르고 가르지 못하면 모름이다", () => {
    const badge = (cancel_state: Claim["cancel_state"], shipped: boolean | null = null, state = "발주전송됨", sending = false) => claimBadge(claim({ cancel_state }), shipped, run(state), sending);
    for (const state of ["판매자전달대기", "판매자확인필요", "판매처처리가능"] as const) { expect(badge(state), state).toBe("cancel_block"); expect(badge(state, true), state).toBeNull(); }
    expect(badge("출고됨", true)).toBe("cancel_check");
    expect(badge("감지됨")).toBeNull();
    expect(badge("감지됨", null, "이행중단")).toBe("cancel_check");
    expect(badge("감지됨", null, "발주대기", true)).toBe("cancel_check");
    for (const state of ["출고확인중", "출고후취소확인", "취소완료", "취소거부됨", "고객철회됨"] as const) expect(badge(state), state).toBeNull();
    expect(claimBadge(claim({ kind: "return", cancel_state: null }), null, undefined, false)).toBe("return_check");
    expect(claimBadge(claim({ kind: "exchange", cancel_state: null }), null, undefined, false)).toBe("exchange_check");
  });
});

it("배지 순서는 계약의 순서와 같고 이름 없는 할 일은 모름이다", () => {
  const api = readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8");
  expect(badgeOrder).toEqual(api.match(/\n {4}HomeTaskBadgeKind:\n {6}type: string\n {6}enum: \[([^\]]+)\]/)![1]!.split(", "));
  for (const action of ["kakao_delivery_confirmation", "supplier_upload_manual", "order_preparation", "mapping", "새 종류"]) expect(directBadge(action, "발주·상품")).toBeNull();
  expect(directBadge("tracking_input", "송장")).toBe("tracking_check");
  expect(directBadge("tracking_input", "클레임")).toBeNull();
});
it("빠진 칸은 공급처, 발주 시각, 품목명, 상품 코드 순서로 처음 것이다", () => {
  const row = { supplier_missing: false, schedule_missing: false, supplier_item_name_missing: false, sku_missing: true };
  expect(missingBadge([row, { ...row, schedule_missing: true }])).toBe("missing_order_time");
  expect(missingBadge([{ ...row, supplier_missing: true, schedule_missing: true }])).toBe("missing_supplier");
  expect(missingBadge([{ ...row, supplier_item_name_missing: true }])).toBe("missing_item_name");
  expect(missingBadge([row])).toBe("missing_sku");
  expect(missingBadge([{ ...row, sku_missing: false }])).toBeNull(); expect(missingBadge([])).toBeNull();
});
it("거래처 원인과 기한을 함께 알 때만 급한 재고 품절을 저장한다", () => {
  const task = { action: "inventory_out_of_stock", urgent: true, dueAt: later, stockCauses: ["trading_partner"] };
  expect(stockUnconfirmed(task)).toBe(false);
  expect(stockUnconfirmed({ ...task, stockCauses: undefined })).toBe(true);
  expect(stockUnconfirmed({ ...task, stockCauses: ["own"] })).toBe(true);
  expect(stockUnconfirmed({ ...task, dueAt: null })).toBe(true);
  expect(stockUnconfirmed({ ...task, urgent: false, stockCauses: ["own"] })).toBe(true);
  expect(stockUnconfirmed({ ...task, urgent: false, dueAt: null, stockCauses: undefined })).toBe(false);
  expect(stockUnconfirmed({ ...task, action: "supplier_resolution", stockCauses: undefined })).toBe(false);
});

describe("줄의 배지 고르기", () => {
  const deadline = (value: Date): S["HomeTaskDeadline"] => ({ kind: "shipping", when: deadlineWhen(value, isDateOnly(value)) });
  const task = (badgeKind: BadgeTask["badgeKind"], due: Date | null = null, urgent = false): BadgeTask => ({ urgent, badgeKind, dueAt: due?.toISOString() ?? null, deadline: due && deadline(due) });
  it("급한 것, 이른 기한, 표의 순서로 고르고 이름이 둘 이상이면 알린다", () => {
    expect(selectBadge("other", [task("tracking_check", later), task("order_sheet_blank", dayEnd, true)])).toEqual({ kind: "order_sheet_blank", multipleKinds: true, deadline: deadline(dayEnd) });
    expect(selectBadge("other", [task("tracking_check", dayEnd), task("order_sheet_blank", later)])).toMatchObject({ kind: "order_sheet_blank" });
    expect(selectBadge("other", [task("order_sheet_blank"), task("tracking_check", later)])).toMatchObject({ kind: "tracking_check" });
    expect(selectBadge("other", [task("order_sheet_blank"), task("tracking_check")])).toEqual({ kind: "tracking_check", multipleKinds: true, deadline: null });
    expect(selectBadge("other", [task("tracking_check"), task("tracking_check")])).toMatchObject({ multipleKinds: false });
  });
  it("종류를 모르는 할 일 때문에 결과가 달라질 수 있으면 모름이다", () => {
    expect(selectBadge("other", [task(null)])).toBeNull(); expect(selectBadge("other", [task(undefined)])).toBeNull();
    expect(selectBadge("other", [task("tracking_check", later), task(null)])).toBeNull();
    expect(selectBadge("other", [task("tracking_check", later), task("order_sheet_blank", later), task(null, later)])).toBeNull();
    expect(selectBadge("other", [task("tracking_check", later), task("order_sheet_blank"), task(null)])).toMatchObject({ kind: "tracking_check", multipleKinds: true });
  });
  it("발송 마감 임박 줄은 기한을 알아야 하고 클레임 줄은 구분을 함께 준다", () => {
    expect(selectBadge("shipping_deadline", [{ ...task("tracking_check", later, true), deadline: null }])).toBeNull();
    expect(selectBadge("shipping_deadline", [task("tracking_check", later, true)])).toMatchObject({ deadline: { kind: "shipping" } });
    expect(selectBadge("stock_claim", [task("cancel_block")])).toBeNull();
    expect(selectBadge("stock_claim", [{ ...task("cancel_block"), claim: { type: "cancel", shipped: null } }])).toEqual({ kind: "cancel_block", multipleKinds: false, deadline: null, claim: { type: "cancel", shipped: null } });
    expect(selectBadge("stock_claim", [{ ...task("out_of_stock"), claim: { type: "cancel", shipped: null } }])).not.toHaveProperty("claim");
    expect(selectBadge("connection_inventory", [task("low_stock")])).toEqual({ kind: "low_stock", multipleKinds: false, deadline: null, recommendedOrderQuantity: null });
  });
});

describe("가장 가까운 마감", () => {
  const base: S["HomeTask"] = { id: "t", processingAction: "tracking_input", target: { kind: "order_item", id: "i", salesSourceId: null, listingIdentity: null }, category: "송장", group: "shipping_deadline", urgent: true,
    relation: "product", products: [], state: "긴급", dueAt: null, reason: "합성", affectedCount: 1, actions: [] };
  const due = (value: Date, kind: S["HomeTaskDeadline"]["kind"] | null = "shipping", patch: Partial<S["HomeTask"]> = {}): S["HomeTask"] => ({ ...base, dueAt: value.toISOString(), deadline: kind && { kind, when: deadlineWhen(value, isDateOnly(value)) }, ...patch });
  const past = at("2026-12-24T05:00:00.000Z"), soon = at("2026-12-24T08:00:00.000Z"), unknown = { state: "uncollected", deadline: null };
  const nearest = (tasks: S["HomeTask"][], dispatches = new Map(), complete = true, sources: [string, number | null][] = [["t", 1]]) => nearestDeadline(tasks, dispatches, asOf, complete, new Map(sources));
  const batch = due(later, "shipping", { group: "pending_dispatch", target: { ...base.target, kind: "batch", id: "b" } });
  it("먼저 확인할 일의 기한만 견주고 날짜만인 기한은 그날 끝으로 견준다", () => {
    expect(nearest([due(dayEnd), due(later, "cancel_claim"), due(at("2026-12-24T07:00:00.000Z"), "shipping", { urgent: false })])).toEqual({ state: "scheduled", deadline: { kind: "cancel_claim", when: deadlineWhen(later, false) } });
    expect(nearest([due(dayEnd)])).toEqual({ state: "scheduled", deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-24", at: null } } });
  });
  it("이미 지난 기한은 넣지 않고 지금과 같은 시각도 지난 것이다", () => {
    expect(nearest([due(at(asOf))])).toEqual({ state: "none", deadline: null });
    expect(nearest([due(at("2026-12-24T06:00:00.001Z"))])).toMatchObject({ state: "scheduled" });
    expect(nearest([])).toEqual({ state: "none", deadline: null });
  });
  it("보낼 발주는 발주 시각과 발송 기한을 모두 견준다", () => {
    const one = (scheduledAt: Date, earliestDeadline: Date | null) => nearest([batch], new Map([["b", { scheduledAt, earliestDeadline }]]));
    expect(one(later, dayEnd)).toEqual({ state: "scheduled", deadline: { kind: "dispatch_schedule", when: deadlineWhen(later, false) } });
    expect(one(at("2026-12-24T05:00:00.000Z"), dayEnd)).toMatchObject({ deadline: { kind: "shipping", when: { precision: "date" } } });
    expect(one(at("2026-12-24T05:00:00.000Z"), null)).toEqual({ state: "none", deadline: null });
    expect(nearest([batch])).toEqual({ state: "uncollected", deadline: null });
  });
  it("모르면 앞으로 올 기한이 없다고 하지 않는다", () => {
    expect(nearest([], new Map(), false)).toEqual({ state: "uncollected", deadline: null });
    expect(nearest([due(later, null), due(dayEnd)])).toEqual({ state: "uncollected", deadline: null });
    expect(nearest([due(dayEnd, null), due(later)])).toMatchObject({ state: "scheduled", deadline: { kind: "shipping" } });
    expect(nearest([due(at("2026-12-24T05:00:00.000Z"), null)])).toEqual({ state: "none", deadline: null });
  });
  it("처음부터 기한을 모르는 급한 일은 빼고 아는 기한 가운데 가장 이른 것을 준다 (R439)", () => {
    expect(nearest([base])).toEqual({ state: "none", deadline: null });
    expect(nearest([base, { ...base, relation: "unrelated" }, { ...base, processingAction: "canceled_shipment" }])).toEqual({ state: "none", deadline: null });
    expect(nearest([base, due(dayEnd), due(later, "cancel_claim")])).toEqual({ state: "scheduled", deadline: { kind: "cancel_claim", when: deadlineWhen(later, false) } });
  });
  it("저장된 기한이 지났고 걸린 기한이 여럿이거나 몇 개인지 모르면 모름이다 (R435)", () => {
    const other = due(later, "shipping", { id: "other" });
    for (const count of [2, null]) {
      expect(nearest([due(past)], new Map(), true, [["t", count]]), String(count)).toEqual(unknown);
      // 아는 다른 기한이 있어도 숨은 기한이 더 이를 수 있다.
      expect(nearest([due(past), other], new Map(), true, [["t", count], ["other", 1]]), String(count)).toEqual(unknown);
    }
    expect(nearest([due(past)], new Map(), true, [])).toEqual(unknown);
    expect(nearest([due(past), other], new Map(), true, [["t", 1], ["other", 5]])).toMatchObject({ state: "scheduled", deadline: { when: deadlineWhen(later, false) } });
    // 가장 이른 기한이 아직 오지 않았으면 여럿이어도 그것이 답이다. 급하지 않은 일은 보지 않는다.
    expect(nearest([due(soon)], new Map(), true, [["t", 9]])).toMatchObject({ state: "scheduled", deadline: { when: deadlineWhen(soon, false) } });
    expect(nearest([due(past, "shipping", { urgent: false })], new Map(), true, [["t", 9]])).toEqual({ state: "none", deadline: null });
  });
  it("발주서의 발송 기한이 지났으면 발주 시각을 알아도 주문이 하나일 때만 답한다 (R435)", () => {
    const one = (count: number | null, scheduledAt = later) => nearest([batch], new Map([["b", { scheduledAt, earliestDeadline: past }]]), true, [["t", count]]);
    expect(one(2)).toEqual(unknown); expect(one(null)).toEqual(unknown);
    expect(one(1)).toEqual({ state: "scheduled", deadline: { kind: "dispatch_schedule", when: deadlineWhen(later, false) } });
    expect(one(1, past)).toEqual({ state: "none", deadline: null });
    // 기한을 모르는 발주서는 지난 기한을 숨기지 않는다.
    expect(nearest([batch], new Map([["b", { scheduledAt: past, earliestDeadline: null }]]), true, [["t", 4]])).toEqual({ state: "none", deadline: null });
  });
});
