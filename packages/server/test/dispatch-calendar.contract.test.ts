import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { homeTaskPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { known } from "./fixtures/work-read.ts";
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
const next: Schemas["DispatchNextOccurrence"] = { state: "scheduled", at: "2026-12-25T07:00:00Z", asOf };
const noSlot: Schemas["DispatchNextOccurrence"] = { state: "no_enabled_time", at: null, asOf };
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
      closedDays: [{ id: "holiday-1", name: null, scope: "suppliers", supplierIds: ["supplier-1"], setBy: "counterparty", rule: { kind: "dates", startsOn: "2026-12-26", endsOn: "2026-12-27" } }] };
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
    const preview: Schemas["DispatchCalendarPreview"] = { target, asOf, before: next, after: noSlot,
      movedBatches: [{ batchId: "batch-1", orderCount: 2, nextDispatch: noSlot }], movedOrderCount: 2, lateOrderCount: 1,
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
  it("공급처 변경은 미리보기와 저장의 이동 수를 분리하고 파일을 받아 남는 수를 보인다", () => {
    const preview: Schemas["DispatchSupplierChangePreview"] = { asOf, movedOrderCount: 8, nextDispatch: next, lateOrderCount: 2, retainedFileOrderCount: 3 };
    const saved: Schemas["DispatchSupplierChangeResult"] = { target: { kind: "product", id: "product-1" }, supplierId: "new", actualMovedOrderCount: 9, nextDispatch: next, revision: 4 };
    check("DispatchSupplierChangePreview", preview);
    check("DispatchSupplierChangeResult", saved);
    const operation: keyof operations = "saveDispatchSupplierChange";
    expect(api.paths["/dispatch-supplier-change/save"].post.operationId).toBe(operation);
  });
  it("발송 기한의 날짜와 시각 정밀도 및 기다리기 가능 상태를 구분한다", () => {
    const attention: Schemas["DispatchAttention"] = { taskKind: "dispatch_after_due", scheduledAt: next.at!, urgentReason: "shipping_deadline", earliestDeadline: { precision: "date", date: "2026-12-25", at: null }, lateOrderCount: 2, canWait: true, urgentAgainAt: "2026-12-25T05:30:00Z" };
    check("DispatchAttention", attention);
    check("DispatchAttention", { ...attention, earliestDeadline: null }, false);
    check("DispatchAttention", { ...attention, urgentAgainAt: null }, false);
    check("DispatchDeadline", { precision: "datetime", date: "2026-12-25", at: "2026-12-25T03:00:00Z" });
    check("DispatchDeadline", { precision: "date", date: "2026-12-25", at: "2026-12-25T03:00:00Z" }, false);
  });
  it("홈의 공급처 대상 할 일은 계약에는 유효하고 이전 웹 전체 페이지 검사에는 실패한다", () => {
    const task = { id: "missing", processingAction: "dispatch_time_missing", taskKind: "dispatch_time_missing", target: { kind: "supplier", id: "supplier-1", salesSourceId: null, listingIdentity: null }, category: "발주·상품", group: "connection_inventory", urgent: false, relation: "product", products: [{ productId: "p1", productName: "사과", salesOptionId: null, optionName: null }], state: "열림", dueAt: null, reason: "발주 시각 없음", affectedCount: 2, actions: ["발주 시각 정하기", "지금 발주"] };
    check("HomeTask", task);
    const page = { items: [task], nextCursor: null, hasMore: false, asOf, snapshot: "snapshot", filter: "all", scope: "all", category: null, coverage: "complete", total: known(1) };
    check("HomeTaskPage", page);
    expect(homeTaskPageSchema.safeParse(page).success).toBe(false);
    const dispatchTask = { ...task, id: "pending", processingAction: "send", target: { ...task.target, kind: "batch", id: "batch-1" }, group: "pending_dispatch" };
    delete (dispatchTask as { taskKind?: string }).taskKind;
    check("HomeTask", dispatchTask);
    expect(homeTaskPageSchema.safeParse({ ...page, items: [dispatchTask] }).success).toBe(false);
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
    check("DispatchAdvanceRequest", { action: "send_now" });
    check("DispatchAdvanceRequest", { action: "receive_file" });
  });
  it("operationId와 문서가 일치하고 기한 경계 및 웹 선배포 조건을 기록한다", () => {
    const docs = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
    for (const name of ["getDispatchCalendar", "previewDispatchCalendar", "saveDispatchCalendar", "previewDispatchSupplierChange", "saveDispatchSupplierChange", "chooseDispatchWait", "advanceDispatchBatch"]) {
      expect(docs).toContain(`| ${name} |`);
      expect(Object.values(api.paths as Record<string, Record<string, { operationId?: string }>>).flatMap(entry => Object.values(entry)).filter(operation => operation.operationId === name)).toHaveLength(1);
    }
    for (const boundary of ["11:59 → 전날 15:00", "12:00 → 당일 09:00", "17:59 → 당일 09:00", "18:00 → 당일 15:00", "날짜만 → 당일 15:00"]) expect(docs).toContain(boundary);
    expect(docs).toContain("호환 웹을 먼저 배포");
    expect(docs).toContain("미리보기 뒤 주문이 늘어도");
    expect(docs).toContain("R317");
    expect(docs).toContain("R316");
  });

});
