import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { homeSummarySchema, homeTaskPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { known, uncollected } from "./fixtures/work-read.ts";
import { nextDispatch as calculateNext, earliestNewGap, type Calendar } from "../src/dispatch-calendar.ts";
import { summary, partialSummary } from "./fixtures/home-filter.ts";
import type { components, operations } from "../../../apps/web/app/_shell/dispatch-api.generated.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const root = "https://sellerorder.invalid/dispatch-calendar";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, valid = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(valid);
}
type Schemas = components["schemas"];
const asOf = "2026-12-24T00:00:00Z";
const next: Schemas["DispatchComputedNextOccurrence"] = { state: "scheduled", at: "2026-12-25T07:00:00Z", asOf };
const noSlot: Schemas["DispatchComputedNextOccurrence"] = { state: "no_enabled_time", at: null, asOf };
const target: Schemas["DispatchCalendarTarget"] = { kind: "supplier", id: "supplier-1" };

describe("발주 일정 공개 계약", () => {
  it("다음 시각·시각 없음·1년 안에 없음·확인 못 함은 다른 상태이며 시각 조합을 검사한다", () => {
    for (const state of ["no_enabled_time", "none_within_year", "unknown"]) check("DispatchNextOccurrence", { state, at: null, asOf });
    check("DispatchNextOccurrence", next);
    check("DispatchNextOccurrence", { ...next, at: null }, false);
    check("DispatchNextOccurrence", { ...noSlot, at: next.at }, false);
  });
  it("상대가 등록한 공급처는 읽기 전용이고 쉬는 날 이름을 노출하지 않는다", () => {
    const calendar: Schemas["DispatchCalendarRead"] = { target, revision: 3, source: "counterparty", editable: false, mode: "own",
      slots: [{ localTime: "16:00", weekdays: [1, 2, 3, 4, 5], enabled: true }], timezone: "Asia/Seoul", nextDispatch: next,
      separatelyScheduledProductCount: 0, closedDays: [{ id: "holiday-1", name: null, scope: "suppliers", supplierIds: ["supplier-1"], setBy: "counterparty", rule: { kind: "dates", startsOn: "2026-12-26", endsOn: "2026-12-27" } }] };
    check("DispatchCalendarRead", calendar);
    check("DispatchCalendarRead", { ...calendar, editable: true }, false);
    check("DispatchCalendarRead", { ...calendar, closedDays: [{ ...calendar.closedDays[0], name: "비공개" }] }, false);
    check("DispatchClosedDay", { ...calendar.closedDays[0], setBy: "seller", name: "가".repeat(40) });
    check("DispatchClosedDay", { ...calendar.closedDays[0], setBy: "seller", name: "가".repeat(41) }, false);
  });
  it("사업자명 요청을 닫으면 쉬는 날만 별도 요청하고 시각 변경을 포함하지 않는다", () => {
    const change: Schemas["DispatchCalendarMutation"] = { target, expectedRevision: 3, intent: "closed_days_only", mode: "unchanged", slots: [],
      closedDayChanges: [{ action: "create", id: null, name: "휴무", scope: "all_suppliers", supplierIds: [], rule: { kind: "month_day", day: 31 } }] };
    check("DispatchCalendarMutation", change);
    check("DispatchCalendarMutation", { ...change, mode: "own" }, false);
    check("DispatchCalendarMutation", { ...change, slots: [{ localTime: "10:00", weekdays: [1], enabled: true }] }, false);
    check("DispatchCalendarMutation", { ...change, target: { kind: "product", id: "p1" }, intent: "requested", mode: "inherit_product", closedDayChanges: [] }, false);
    check("DispatchCalendarMutation", { ...change, target: { kind: "sales_option", id: "o1" }, intent: "requested", mode: "inherit_product" }, false);
  });
  it("미리보기에는 공유 쉬는 날과 마지막 시각의 영향이 포함되며 상대 주문 수 필드는 허용하지 않는다", () => {
    const preview: Schemas["DispatchCalendarPreview"] = { target, asOf, before: next, after: next,
      movedBatches: [{ batchId: "batch-1", originalScheduledAt: "2026-12-25T07:00:00Z", orderCount: 2, nextDispatch: noSlot }], supplierChanges: [], movedOrderCount: 2, lateOrderCount: 1,
      waitingOrderCount: 2, affectedSupplierCount: 3, otherSupplierMovedOrderCount: 1,
      noOrderPeriod: { startsOn: "2026-12-25", endsOn: "2026-12-28" }, connectedCounterpartyCount: null };
    check("DispatchCalendarPreview", preview);
    check("DispatchCalendarPreview", { ...preview, otherSupplierMovedOrderCount: -1 }, false);
    check("DispatchCalendarPreview", { ...preview, target: { kind: "workplace", id: null }, connectedCounterpartyCount: 2, counterpartyOrderCount: 9 }, false);
    for (const path of ["/dispatch-calendar/preview", "/dispatch-supplier-change/preview"]) {
      expect(api.paths[path].post["x-state-changing"]).toBe(false);
      expect(api.paths[path].post.description).toMatch(/변경하지 않|변경하지 않고/);
    }
  });
  it("공급처 변경은 미리보기와 기존 저장의 실제 결과를 분리한다", () => {
    const preview: Schemas["DispatchSupplierChangePreview"] = { asOf, movedOrderCount: 8, nextDispatch: next, lateOrderCount: 2, retainedFileOrderCount: 3 };
    const saved: Schemas["DispatchSupplierChangeResult"] = { actualMovedOrderCount: 9, nextDispatch: next, retainedOrderCount: 3 };
    check("DispatchSupplierChangePreview", preview);
    check("DispatchSupplierChangeResult", saved);
    check("DispatchSupplierChange", { target: {kind: "sales_option", id: "o1"}, expectedRevision: 3, mode: "inherit_product", supplierId: null });
    check("DispatchSupplierChange", { target: {kind: "product", id: "p1"}, expectedRevision: 3, mode: "inherit_product", supplierId: null }, false);
    expect(api.paths["/dispatch-supplier-change/save"]).toBeUndefined();
    const operation: keyof operations = "previewDispatchSupplierChange";
    expect(api.paths["/dispatch-supplier-change/preview"].post.operationId).toBe(operation);
  });
  it("발송 기한의 날짜와 시각 정밀도 및 기다리기 가능 상태를 구분한다", () => {
    const attention: Schemas["DispatchAttention"] = { taskKind: "dispatch_after_due", scheduledAt: next.at!, urgentReason: "shipping_deadline", earliestDeadline: { precision: "date", date: "2026-12-25", at: null }, lateOrderCount: 2, canWait: true, urgentAgainAt: "2026-12-25T05:30:00Z" };
    check("DispatchAttention", attention);
    check("DispatchAttention", { ...attention, earliestDeadline: null }, false);
    check("DispatchAttention", { ...attention, urgentAgainAt: null });
    check("DispatchAttention", { ...attention, lateOrderCount: 0, canWait: false, urgentReason: "none", earliestDeadline: null });
    check("DispatchDeadline", { precision: "datetime", date: "2026-12-25", at: "2026-12-25T03:00:00Z" });
    check("DispatchDeadline", { precision: "date", date: "2026-12-25", at: "2026-12-25T03:00:00Z" }, false);
  });
  it("공급처 대상과 보낼 발주 줄을 함께 읽고 모르는 종류의 줄만 숨긴다", () => {
    const task = { id: "missing", processingAction: "dispatch_time_missing", taskKind: "dispatch_time_missing", target: { kind: "supplier", id: "supplier-1", salesSourceId: null, listingIdentity: null }, category: "발주·상품", group: "connection_inventory", urgent: false, relation: "product", products: [{ productId: "p1", productName: "사과", salesOptionId: null, optionName: null }], state: "열림", dueAt: null, reason: "발주 시각 없음", affectedCount: 2, actions: ["발주 시각 정하기", "지금 발주"] };
    check("HomeTask", task);
    const page = { items: [task], nextCursor: null, hasMore: false, asOf, snapshot: "snapshot", filter: "all", scope: "all", category: null, coverage: "complete", total: known(1) };
    check("HomeTaskPage", page);
    expect(homeTaskPageSchema.parse(page).items[0]!.unsupported).toBe(false);
    expect(homeTaskPageSchema.parse({ ...page, total: known(2), items: [task, { ...task, id: "later", taskKind: "later_kind" }] }).items.map(row => row.unsupported)).toEqual([false, true]);
    const dispatchTask = { ...task, id: "pending", processingAction: "send", target: { ...task.target, kind: "batch", id: "batch-1" }, group: "pending_dispatch" };
    delete (dispatchTask as { taskKind?: string }).taskKind;
    check("HomeTask", dispatchTask);
    expect(homeTaskPageSchema.parse({ ...page, items: [dispatchTask] }).items[0]!.unsupported).toBe(false);
    expect(api.components.schemas.HomeTaskGroup.enum).toContain("pending_dispatch");
    expect(api.components.schemas.HomeTaskTarget.properties.kind.enum).toContain("supplier");
  });
  it("보낼 발주 줄에는 같은 발주서의 기한 초과 정보가 붙고 필수 예정 시각을 보존한다", () => {
    const attention = { taskKind: "dispatch_after_due", scheduledAt: next.at, urgentReason: "shipping_deadline", earliestDeadline: { precision: "date", date: "2026-12-25", at: null }, lateOrderCount: 2, canWait: true, urgentAgainAt: "2026-12-25T05:30:00Z" };
    const row = { id: "b1", supplierId: "s1", supplierName: "농장", scheduledAt: next.at, deliveredAt: null, mode: "review", route: "manual", fileReceived: null, daysOverdue: null, group: "future", includedOrderCount: 2, productPreview: null, dispatchAttention: attention };
    check("HomeDispatchRow", row);
    check("HomeDispatchRow", { ...row, dispatchAttention: { ...attention, scheduledAt: null } }, false);
    const task = { id: "late", processingAction: "dispatch_after_due", taskKind: "dispatch_after_due", target: { kind: "batch", id: "b1", salesSourceId: null, listingIdentity: null }, category: "발주·상품", group: "shipping_deadline", urgent: true, relation: "product", products: [{ productId: "p1", productName: "사과", salesOptionId: null, optionName: null }], state: "긴급", dueAt: next.at, reason: "기한 초과", affectedCount: 2, actions: ["지금 보내기", "기다리기"], dispatchAttention: attention };
    check("HomeTask", task);
    check("HomeTask", { ...task, target: { ...task.target, kind: "supplier" } }, false);
  });
  it("미래 발주를 당긴 접수는 지금의 시각과 원래 시각을 분리한다", () => {
    const receipt: Schemas["DispatchAdvanceReceipt"] = { command: { commandId: "cmd", state: "accepted", resourceId: "batch-1", jobIds: [], acceptedAt: asOf }, batchId: "batch-1", scheduledAt: asOf, originalScheduledAt: "2026-12-25T07:00:00Z", originalSlotAvailable: true };
    check("DispatchAdvanceReceipt", receipt);
    check("DispatchAdvanceReceipt", { ...receipt, originalScheduledAt: null }, false);
    check("DispatchAdvanceReceipt", { ...receipt, originalSlotAvailable: false, originalScheduledAt: null });
    check("DispatchAdvanceRequest", { action: "send_now", comparison: { source: "home", homeSnapshot: "snapshot" } });
    check("DispatchAdvanceRequest", { action: "receive_file", comparison: { source: "detail", orderItemIds: ["order-1"] } });
    check("DispatchAdvanceRequest", { action: "send_now" }, false);
  });
  it("operationId와 문서가 일치하고 기한 경계 및 웹 선배포 조건을 기록한다", () => {
    const docs = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
    for (const name of ["getDispatchCalendar", "previewDispatchCalendar", "saveDispatchCalendar", "previewDispatchSupplierChange", "chooseDispatchWait", "advanceDispatchBatch"]) {
      expect(docs).toContain(`| ${name} |`);
      expect(Object.values(api.paths as Record<string, Record<string, { operationId?: string }>>).flatMap(entry => Object.values(entry)).filter(operation => operation.operationId === name)).toHaveLength(1);
    }
    for (const boundary of ["11:59 → 전날 15:00", "12:00 → 당일 09:00", "17:59 → 당일 09:00", "18:00 → 당일 15:00", "날짜만 → 당일 15:00"]) expect(docs).toContain(boundary);
    expect(docs).toContain("호환 웹을 먼저 배포");
    expect(docs).toContain("미리보기 뒤 주문이 늘어도");
    expect(docs).toContain("R321");
    expect(docs).toContain("R316");
    for (const [path, method] of [["/products/{productId}/fulfillment", "put"], ["/sales-options/{salesOptionId}/fulfillment", "put"], ["/mappings/bulk", "post"]] as const) expect(api.paths[path][method]["x-supplier-change-boundary"]).toContain("previewDispatchSupplierChange");
    expect(api.paths["/products/{productId}/fulfillment"].put.responses[200].content["application/json"].schema.$ref).toBe("#/components/schemas/ProductFulfillmentWriteResult");
    expect(api.paths["/sales-options/{salesOptionId}/fulfillment"].put.responses[200].content["application/json"].schema.$ref).toBe("#/components/schemas/OptionFulfillmentWriteResult");
  });

  it("R321 전송 중인 주문은 미리보기·저장·연결 변경과 해제에서 같은 409 사유를 준다", () => {
    const message = "지금 발주를 보내는 중이에요. 잠시 뒤 다시 눌러 주세요";
    const problem = { type: "about:blank", title: "상태 충돌", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false, errors: [{ path: "/supplierId", code: "DISPATCH_IN_PROGRESS", message }] };
    check("DispatchInProgressProblem", problem);
    check("DispatchInProgressProblem", { ...problem, errors: [{ ...problem.errors[0], code: "OTHER" }] }, false);
    check("DispatchInProgressProblem", { ...problem, errors: [{ ...problem.errors[0], message: "다른 안내" }] }, false);
    const validate = ajv.compile({ $ref: `${root}#/components/responses/DispatchChangeConflict409/content/application~1problem+json/schema` });
    expect(validate(problem), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...problem, status: 422 })).toBe(false);
    expect(validate({ ...problem, errors: [{ ...problem.errors[0], message: "다른 안내" }] })).toBe(false);
    for (const [path, method] of [["/dispatch-supplier-change/preview", "post"], ["/products/{productId}/fulfillment", "put"], ["/sales-options/{salesOptionId}/fulfillment", "put"], ["/listings/{listingId}/mapping", "put"], ["/listings/{listingId}/mapping", "delete"]] as const) {
      expect(api.paths[path][method].responses[409].$ref).toBe("#/components/responses/DispatchChangeConflict409");
    }
    const rejected = { rowId: "option-1", outcome: "rejected", revision: null, code: "INVALID_TRANSITION", errors: problem.errors };
    const accepted = { rowId: "option-2", outcome: "accepted", revision: 8, code: null, errors: [], supplierChangeResult: null };
    check("DispatchInProgressRowResult", rejected);
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [rejected, accepted] });
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [{ ...rejected, errors: [{ ...problem.errors[0], message: "다른 안내" }] }, accepted] }, false);
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [{ ...rejected, errors: [{ path: "/x", code: "OTHER", message: "다른 오류" }, ...problem.errors] }, accepted] }, false);
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [accepted, rejected] });
    const moved: Schemas["DispatchPreparedRowResult"] = { ...accepted, outcome: "accepted", supplierChangeResult: { actualMovedOrderCount: 9, nextDispatch: next, retainedOrderCount: 3 } };
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [rejected, moved, { ...moved, rowId: "option-3", supplierChangeResult: { actualMovedOrderCount: 0, nextDispatch: next, retainedOrderCount: 0 } }] });
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [{ ...moved, supplierChangeResult: { actualMovedOrderCount: -1, nextDispatch: next, retainedOrderCount: 0 } }] }, false);
    check("DispatchPreparationRowReceipt", { receiptId: "r1", acceptedAt: asOf, results: [{ ...rejected, supplierChangeResult: null }] }, false);
    check("DispatchInProgressRowResult", { ...rejected, outcome: "accepted" }, false);
    expect(api.paths["/mappings/bulk"].post["x-dispatch-in-progress-row"].$ref).toBe("#/components/schemas/DispatchInProgressRowResult");
  });
  it("R321 공급처 변경의 이동·보존·대체 공급처·파일 예외는 승인된 기준을 따른다", () => {
    const policy = api["x-dispatch-supplier-change-contract"];
    expect(policy.moves).toEqual(["open_including_elapsed", "review_pending", "failed_confirmed_not_received", "unassigned", "stopped_disconnected", "claim_held"]);
    expect(policy.retained).toEqual(["sent", "file_received"]);
    expect(policy.fileException).toBe("file_received_then_not_delivered_before_new_file_moves");
    expect(policy.alternateSupplier).toBe("equal_to_product_supplier_moves_otherwise_retained");
    expect(policy.blockedStates).toEqual(["pre_dispatch_check", "dispatching"]);
    expect(policy.bulk).toBe("rejected_row_only");
    expect(policy.previewMutates).toBe(false);
    expect(policy.actualCount).toBe("recomputed_on_save");
  });
  it("R325 전체와 남은 할 일의 모집단을 나누고 미확인에서는 둘 다 미확인으로 준다", () => {
    const all = { product: known(187), dispatch: known(63), connection: known(5) };
    const remaining = { product: known(100), dispatch: known(26), connection: known(2) };
    const complete = { ...summary, todoBreakdown: all, remainingTodoBreakdown: remaining };
    check("HomeSummary", complete);
    expect(Object.values(all).reduce((sum, row) => sum + row.value!, 0)).toBe(summary.urgent.value! + summary.remainingTodos.value!);
    expect(Object.values(remaining).reduce((sum, row) => sum + row.value!, 0)).toBe(summary.remainingTodos.value);
    // 둘 다 확인됐으면 발주 할 일과 보낼 발주의 수가 같다. 명세로는 견줄 수 없어 웹 파서로 확인한다.
    expect(all.dispatch.value).toBe(summary.pendingDispatch.pendingBatchCount);
    expect(homeSummarySchema.safeParse(complete).success).toBe(true);
    expect(homeSummarySchema.safeParse({ ...complete, todoBreakdown: { ...all, product: known(200), dispatch: known(50) } }).success).toBe(false);
    const unseen = { ...summary.pendingDispatch, state: "uncollected", asOf: null, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null };
    expect(homeSummarySchema.safeParse({ ...complete, dispatchCoverage: "partial", pendingDispatch: unseen, todoBreakdown: { ...all, product: known(200), dispatch: known(50) } }).success).toBe(true);
    check("HomeSummary", { ...summary, todoBreakdown: all }, false);
    const unknown = { product: uncollected, dispatch: uncollected, connection: uncollected };
    check("HomeSummary", { ...partialSummary, todoBreakdown: unknown, remainingTodoBreakdown: unknown });
    check("HomeSummary", { ...partialSummary, todoBreakdown: all, remainingTodoBreakdown: unknown }, false);
    check("HomeSummary", { ...partialSummary, todoBreakdown: unknown, remainingTodoBreakdown: remaining }, false);
    const text = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
    expect(text).toContain("둘 다 확인됐으면 `todoBreakdown.dispatch`와 `pendingDispatch.pendingBatchCount`가 같다");
    expect(text).toContain("송장과 클레임은 상품에 센다");
    expect(text).toContain("먼저 확인할 일에는 분류별 수를 추가하지 않는다");
  });

  it("R328 기간 시작과 종료에 서로 다른 1년 기준을 사용하고 1년 내 발주일이 없으면 기간을 비운다", () => {
    const before = { state: "scheduled", at: "2026-12-25T07:00:00Z", asOf };
    const base = { target, asOf, before, after: before, movedBatches: [], supplierChanges: [], movedOrderCount: 0, lateOrderCount: 0, waitingOrderCount: 0, affectedSupplierCount: 1, otherSupplierMovedOrderCount: 0, connectedCounterpartyCount: null };
    // 오늘 2026-12-24의 1년 경계는 2027-12-24지만, 시작일 2027-12-20에서 1년 안에 끝난 실제 종료일은 보존한다.
    check("DispatchCalendarPreview", { ...base, noOrderPeriod: { startsOn: "2027-12-20", endsOn: "2028-01-05" } });
    // 시작일부터 1년 안에 끝나지 않으면 종료일 없이 시작일만 표시한다.
    check("DispatchCalendarPreview", { ...base, noOrderPeriod: { startsOn: "2027-12-20", endsOn: null } });
    const noDay = { state: "none_within_year", at: null, asOf };
    check("DispatchCalendarPreview", { ...base, after: noDay, noOrderPeriod: null });
    const original: Calendar = {supplier: {kind: "set", slots: [{weekday: 1, minute: 600}]}, product: {kind: "same"}, closed: []};
    const changed: Calendar = { ...original, closed: [{kind: "range", from: "2026-12-22", to: "2027-12-21"}] };
    const now = new Date("2026-12-21T02:00:00Z");
    expect(calculateNext(changed, now, now)).toEqual({kind: "none-within-year"});
    expect(earliestNewGap(original, changed, now)).toEqual({from: "2026-12-22", to: null});
    // 월요일 10시 발주가 11시에 이미 지났고 화요일부터 1년 쉬면 발주일과 다음 시각은 다르다.
    const monday = "2026-12-21T02:00:00Z";
    check("DispatchCalendarPreview", { ...base, asOf: monday, after: { state: "none_within_year", at: null, asOf: monday }, noOrderPeriod: { startsOn: "2026-12-22", endsOn: null } });
    check("DispatchCalendarPreview", { ...base, after: { state: "no_enabled_time", at: null, asOf }, noOrderPeriod: { startsOn: "2026-12-25", endsOn: null } }, false);
    const rule = api.components.schemas.DispatchNoOrderPeriod["x-r328-period-rule"];
    expect(rule).toEqual({ startsWithin: "one_year_from_today", endsWithin: "one_year_from_period_start", beyondEndHorizon: "null_end", noDispatchDayWithinYear: "null_period", nextOccurrenceIsNotDispatchDay: true, openEndedCopy: "{날짜}부터 발주가 없어요" });
  });

  it("사업장의 마지막 시각 제거와 1년 내 발주일 없음은 서로 다른 422 사유다", () => {
    const base = { type: "about:blank", title: "설정 오류", status: 422, code: "VALIDATION_FAILED", traceId: "trace", retryable: false };
    const reason = (code: string) => ({ ...base, errors: [{ path: "/slots", code, message: "설정을 확인해 주세요" }] });
    check("DispatchWorkplaceValidationProblem", reason("WORKPLACE_LAST_ENABLED_TIME"));
    check("DispatchWorkplaceValidationProblem", reason("WORKPLACE_NO_DISPATCH_WITHIN_YEAR"));
    check("DispatchWorkplaceValidationProblem", reason("OTHER"), false);
    const validate = ajv.compile({ $ref: `${root}#/components/responses/DispatchCalendarValidation422/content/application~1problem+json/schema` });
    expect(validate(reason("WORKPLACE_LAST_ENABLED_TIME"))).toBe(true);
    expect(validate(reason("WORKPLACE_NO_DISPATCH_WITHIN_YEAR"))).toBe(true);
    expect(validate({ ...base, code: "BUSINESS_NAME_REQUIRED" })).toBe(true);
    expect(validate({ ...reason("WORKPLACE_LAST_ENABLED_TIME"), code: "BUSINESS_NAME_REQUIRED" })).toBe(false);
    for (const path of ["/dispatch-calendar/preview", "/dispatch-calendar/save"]) expect(api.paths[path].post.responses[422].$ref).toBe("#/components/responses/DispatchCalendarValidation422");
  });

  it("R333 직접 정하는 공급처 전체·시각 상속·CSRF·계산 실패를 구분한다", () => {
    const all = { kind: "all_suppliers", id: null };
    check("DispatchCalendarTarget", all);
    check("DispatchCalendarTarget", { ...all, id: "supplier" }, false);
    const allRead = { target: all, revision: 1, calendarVersion: "v1", source: "seller", editable: true, mode: "aggregate", slots: [], closedDays: [], nextDispatch: null, timezone: "Asia/Seoul", separatelyScheduledProductCount: 2, supplierCalendars: [{supplierId: "s1", revision: 1, nextDispatch: next}] };
    check("DispatchCalendarRead", allRead);
    const noVersion = { ...allRead } as Record<string, unknown>; delete noVersion.calendarVersion;
    check("DispatchCalendarRead", noVersion, false);
    check("DispatchCalendarRead", { ...allRead, nextDispatch: next }, false);
    const allPreview = { target: all, asOf, before: null, after: null, movedBatches: [], movedOrderCount: 0, lateOrderCount: 0, waitingOrderCount: 0, affectedSupplierCount: 1, otherSupplierMovedOrderCount: 0, noOrderPeriod: null, connectedCounterpartyCount: null, supplierChanges: [{supplierId: "s1", before: next, after: noSlot}] };
    check("DispatchCalendarPreview", allPreview);
    check("DispatchCalendarPreview", { ...allPreview, supplierChanges: [{supplierId: "s1", before: next, after: {state:"unknown",at:null,asOf}}] }, false);
    check("DispatchCalendarSaveResult", {calendar: allRead, actualMovedOrderCount: 0, movedBatches: [], savedPart: "requested"});
    const mutation = { target: all, expectedRevision: null, calendarVersion: "v1", intent: "closed_days_only", mode: "unchanged", slots: [], closedDayChanges: [{ action: "create", id: null, name: null, scope: "all_suppliers", supplierIds: [], rule: {kind: "month_day", day: 1} }] };
    check("DispatchCalendarMutation", mutation);
    check("DispatchCalendarMutation", { ...mutation, expectedRevision: 1 }, false);
    check("DispatchCalendarMutation", { ...mutation, closedDayChanges: [] }, false);
    check("DispatchCalendarMutation", { ...mutation, target: { kind: "sales_option", id: "o1" }, mode: "inherit_supplier", closedDayChanges: [] }, false);
    for (const path of ["/dispatch-calendar/preview", "/dispatch-calendar/save", "/dispatch-supplier-change/preview"]) expect(api.paths[path].post.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    for (const path of ["/dispatch-calendar/preview", "/dispatch-calendar/save", "/dispatch-supplier-change/preview"]) expect(api.paths[path].post.responses[503].$ref).toBe("#/components/responses/Error503");
    expect(api.paths["/dispatch-calendar/save"].post.parameters.some((p: { $ref?: string }) => p.$ref === "#/components/parameters/IdempotencyKey")).toBe(true);
    expect(api.paths["/batches/{batchId}/dispatch-wait"].post.parameters.some((p: { $ref?: string }) => p.$ref === "#/components/parameters/ExpectedRevision")).toBe(true);
    check("DispatchComputedNextOccurrence", { state: "unknown", at: null, asOf }, false);
    check("DispatchNextOccurrence", { state: "unknown", at: null, asOf });
    check("NextDispatch", { state: "unknown", at: null, asOf });
    check("NextDispatch", { state: "unknown", at: null, asOf, reason: "none_within_year" }, false);
    check("NextDispatch", { state: "none", at: null, asOf, reason: "none_within_year" });
    for (const weekdays of [[0], [8]]) check("DispatchTimeSlot", {localTime: "10:00", weekdays, enabled: true}, false);
  });

  it("R333 저장 결과, 실제 이동, 계산 실패와 원본 시각을 구분한다", () => {
    const actual = { actualMovedOrderCount: 9, nextDispatch: next, retainedOrderCount: 3 };
    check("DispatchSupplierChangeResult", actual);
    const missingCount = { ...actual } as Record<string, unknown>; delete missingCount.actualMovedOrderCount;
    check("DispatchSupplierChangeResult", missingCount, false);
    check("DispatchSupplierChangeResult", { ...actual, nextDispatch: {state: "unknown", at: null, asOf} }, false);
    const row = { rowId: "o1", outcome: "accepted", revision: 4, code: null, errors: [], supplierChangeResult: actual };
    check("DispatchPreparedRowResult", row);
    check("DispatchPreparedRowResult", { ...row, supplierChangeResult: null });
    const missing = { ...row } as Record<string, unknown>; delete missing.supplierChangeResult;
    check("DispatchPreparedRowResult", missing, false);
    const batch = { batchId: "b1", originalScheduledAt: "2026-12-25T07:00:00Z", orderCount: 1, nextDispatch: next };
    check("DispatchMovedBatch", batch);
    const absent = { ...batch } as Record<string, unknown>; delete absent.originalScheduledAt;
    check("DispatchMovedBatch", absent, false);
    expect(api.paths["/batches/{batchId}/handoff-file"].post["x-future-batch-guard"]).toContain("advanceDispatchBatch");
    expect(api["x-dispatch-supplier-change-contract"].transitions).toEqual(["TRN-ORD-46", "TRN-ORD-47"]);
    for (const [path, method] of [["/products/{productId}/fulfillment", "put"], ["/sales-options/{salesOptionId}/fulfillment", "put"], ["/mappings/bulk", "post"]] as const) expect(api.paths[path][method]["x-supplier-change-transitions"]).toEqual(["TRN-ORD-46", "TRN-ORD-47"]);
    expect(api["x-dispatch-supplier-change-contract"].exchangeResend).toBe("retain_original_unless_disconnected");
  });
  it("R333 정하지 않은 시각과 휴무 권한을 스키마에서 구분한다", () => {
    const base = { target, revision: 3, source: "seller", editable: true, mode: "own", slots: [], timezone: "Asia/Seoul", nextDispatch: noSlot, closedDays: [], separatelyScheduledProductCount: 0 };
    check("DispatchCalendarRead", base);
    check("DispatchCalendarRead", { ...base, mode: "unset", slots: [{localTime: "10:00", weekdays: [1], enabled: true}] }, false);
    check("DispatchCalendarRead", { ...base, nextDispatch: next }, false);
    check("DispatchCalendarRead", { ...base, source: "workplace", editable: true }, false);
    check("DispatchCalendarRead", { ...base, closedDays: [{id:"d1",name:null,scope:"workplace",supplierIds:[],setBy:"seller",rule:{kind:"month_last_day"}}] }, false);
    check("DispatchCalendarRead", { ...base, target: {kind:"sales_option",id:"o1"}, mode: "inherit_supplier" }, false);
    expect(api.components.schemas.DispatchCalendarRead.properties.closedDays.maxItems).toBe(5000);
  });

  it("R343 대상·쉬는 날·예상 판과 기다리기 모순을 거부한다", () => {
    const day = (scope: string) => ({ id: "d", name: null, scope, supplierIds: scope === "suppliers" ? ["s1"] : [], setBy: "seller", rule: { kind: "month_last_day" } });
    const change = (scope: string) => ({ action: "create", id: null, name: null, scope, supplierIds: scope === "suppliers" ? ["s1"] : [], rule: { kind: "month_last_day" } });
    const read = { revision: 1, source: "seller", editable: true, slots: [], timezone: "Asia/Seoul", separatelyScheduledProductCount: 0 };
    const mutation = { intent: "closed_days_only", mode: "unchanged", slots: [] };
    const attention = { taskKind: "dispatch_after_due", scheduledAt: next.at, urgentReason: "shipping_deadline", earliestDeadline: { precision: "date", date: "2026-12-25", at: null }, lateOrderCount: 0, canWait: true, urgentAgainAt: null };
    const cases: [string, unknown, boolean][] = [
      ["DispatchCalendarRead", { ...read, target: {kind: "all_suppliers", id: null}, mode: "aggregate", nextDispatch: null, calendarVersion: "v1", supplierCalendars: [], closedDays: [day("all_suppliers")] }, true],
      ["DispatchCalendarRead", { ...read, target: {kind: "all_suppliers", id: null}, mode: "aggregate", nextDispatch: null, calendarVersion: "v1", supplierCalendars: [], closedDays: [day("workplace")] }, false],
      ["DispatchCalendarRead", { ...read, target: {kind: "workplace", id: null}, mode: "own", nextDispatch: noSlot, closedDays: [day("workplace")] }, true],
      ...["all_suppliers", "suppliers"].map((scope): [string, unknown, boolean] => ["DispatchCalendarRead", { ...read, target: {kind: "workplace", id: null}, mode: "own", nextDispatch: noSlot, closedDays: [day(scope)] }, false]),
      ["DispatchCalendarMutation", { ...mutation, target: {kind: "all_suppliers", id: null}, expectedRevision: null, calendarVersion: "v1", closedDayChanges: [change("all_suppliers")] }, true],
      ["DispatchCalendarMutation", { ...mutation, target: {kind: "all_suppliers", id: null}, expectedRevision: null, calendarVersion: "v1", closedDayChanges: [change("workplace")] }, false],
      ["DispatchCalendarMutation", { ...mutation, target: {kind: "workplace", id: null}, expectedRevision: null, closedDayChanges: [change("workplace")] }, true],
      ...["all_suppliers", "suppliers"].map((scope): [string, unknown, boolean] => ["DispatchCalendarMutation", { ...mutation, target: {kind: "workplace", id: null}, expectedRevision: null, closedDayChanges: [change(scope)] }, false]),
      ...["supplier", "product", "sales_option"].map((kind): [string, unknown, boolean] => ["DispatchCalendarMutation", { target: {kind, id: "s1"}, expectedRevision: null, intent: "requested", mode: "unchanged", slots: [], closedDayChanges: [] }, false]),
      ...["supplier", "product", "sales_option"].map((kind): [string, unknown, boolean] => ["DispatchCalendarMutation", { target: {kind, id: "s1"}, expectedRevision: 1, intent: "requested", mode: "unchanged", slots: [], closedDayChanges: [] }, true]),
      ["DispatchAttention", attention, false],
      ["DispatchAttention", { ...attention, lateOrderCount: 1 }, true],
      ["DispatchAttention", { ...attention, canWait: false }, true],
    ];
    for (const [schema, value, valid] of cases) check(schema, value, valid);
    const mapping = api.paths["/listings/{listingId}/mapping"];
    expect(mapping.put["x-supplier-change-boundary"]).toContain("TRN-ORD-46·47");
    expect(mapping.delete["x-supplier-change-boundary"]).toContain("TRN-ORD-35·36");
    expect(mapping.delete["x-supplier-change-boundary"]).toContain("보류 표시");
    for (const method of ["put", "delete"]) expect(mapping[method].responses[409].$ref).toBe("#/components/responses/DispatchChangeConflict409");
  });

});
