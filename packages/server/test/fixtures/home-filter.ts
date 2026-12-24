import type { components, operations } from "../../../../apps/web/app/_shell/api.generated.ts";
import { asOf, known, product, sortPeriod, uncollected } from "./work-read.ts";

type S = components["schemas"];
export const snapshot = "opaque-home-read-snapshot";
export const date = "2026-12-16";
export const connectionSummary = { totalCount: 1, asOf, snapshot: "opaque-connection-read-snapshot" } satisfies S["ListingConnectionSummary"];
const number = (index: number) => String(index).padStart(3, "0");
const ref = (index: number): S["HomeTaskProduct"] => ({ productId: `p${number(index)}`, productName: "사과", salesOptionId: `option-${index}`, optionName: "3kg" });
const target = (index: number): S["HomeTaskTarget"] => ({ kind: "order_item", id: `order-${index}`, salesSourceId: null, listingIdentity: null });
export const mappingTarget = {
  kind: "listing_connection", id: null, salesSourceId: "source-current",
  listingIdentity: { kind: "external_product_id", externalProductId: "raw-id", productNameRaw: null, optionText: "3kg" },
} satisfies S["HomeTaskTarget"];
const task = (id: string, index: number, urgent: boolean, category: S["HomeTaskCategory"]): S["HomeTask"] => ({
  id, processingAction: urgent ? "claim_confirmation" : "tracking_input", target: target(index), category, urgent,
  relation: "product", products: [ref(index)], state: urgent ? "긴급" : "열림", dueAt: asOf,
  reason: "합성 처리 줄", affectedCount: 1, actions: [],
});
export const urgentTasks: S["HomeTask"][] = [
  { ...task("task-u-000", 0, true, "발주·상품"), processingAction: "mapping", target: mappingTarget, affectedCount: 5, reason: "판매 옵션 재확인" },
  ...Array.from({ length: 124 }, (_, i) => task(`task-u-${number(i + 1)}`, i + 1, true, "클레임")),
  task("task-u-125", 0, true, "클레임"),
  { ...task("task-u-126", 0, true, "연결·실행기"), processingAction: "connection_authentication", target: { kind: "connection", id: "connection-urgent", salesSourceId: null, listingIdentity: null }, relation: "unrelated", products: [] },
];
const categories = ["발주·상품", "송장", "클레임"] as const;
export const remainingTasks: S["HomeTask"][] = [
  ...Array.from({ length: 125 }, (_, i) => ({ ...task(`task-r-${number(i)}`, i, false, categories[i % 3]!), target: target(i + 1000), processingAction: ["template_input", "tracking_input", "claim_confirmation"][i % 3]! })),
  { ...task("task-r-125", 0, false, "발주·상품"), processingAction: "mapping", target: { ...mappingTarget, listingIdentity: { kind: "product_name", externalProductId: null, productNameRaw: "연결 전 사과", optionText: "" } }, relation: "unlinked_sale", products: [] },
  { ...task("task-r-126", 0, false, "연결·실행기"), processingAction: "connection_authentication", target: { kind: "connection", id: "connection-remaining", salesSourceId: null, listingIdentity: null }, relation: "unrelated", products: [] },
  { ...task("task-r-127", 0, false, "연결·실행기"), processingAction: "runner_connection", target: { kind: "device", id: "device-remaining", salesSourceId: null, listingIdentity: null }, relation: "unrelated", products: [] },
];

// 입력 근거는 페이지가 아닌 모집단이다. 그룹별 처리 ID는 fixture의 승인 기대값이다.
export type TaskFact = { evidenceId: string; seller: string; permitted: boolean; active: boolean; actionable: boolean; normalizedCause?: string; task: S["HomeTask"] };
export const fact = (row: S["HomeTask"], patch: Partial<TaskFact> = {}): TaskFact => ({ evidenceId: `evidence-${row.id}`, seller: "current", permitted: true, active: true, actionable: true, task: row, ...patch });
export const taskFacts: TaskFact[] = [
  ...urgentTasks.slice(1).map(row => fact(row)), ...remainingTasks.map(row => fact(row)),
  ...Array.from({ length: 5 }, (_, i) => fact({ ...urgentTasks[0]!, urgent: i === 4, state: i === 4 ? "긴급" : "열림" }, { evidenceId: `mapping-order-exception-${i}` })),
  fact(remainingTasks[125]!, { evidenceId: "same-connection-line-second-listing" }),
  fact(task("hidden-seller", 0, true, "클레임"), { seller: "other" }),
  fact(task("hidden-permission", 0, true, "클레임"), { permitted: false }),
  fact(task("retired", 0, true, "클레임"), { active: false }),
  fact(task("resolved", 0, true, "클레임"), { actionable: false }),
];

export const todayDispatch = { date, total: 125, toSend: 63, sent: 62, state: "known", asOf, stale: false } satisfies S["TodayDispatchCounts"];
export const pendingDispatch = { date, state: "known", asOf, pendingBatchCount: 63, pendingOrderCount: 63, overdueBatchCount: 0,
  automaticBatchCount: 0, automaticOrderCount: 0, sentTodayOrderCount: 62, sendButtonBatchCount: 0, unknownRouteBatchCount: 0, failedSources: [] } satisfies S["HomePendingDispatchSummary"];
export const summary = {
  snapshot, asOf, taskCoverage: "complete", dispatchCoverage: "complete", urgent: known(127), remainingTodos: known(128),
  remainingByCategory: { preparation: known(43), tracking: known(42), connection: known(2), claim: known(41) },
  unrelatedUrgent: known(1), unrelatedRemaining: known(2), pendingDispatch, connectionSummary,
} satisfies S["HomeSummary"];
export const partialSummary = {
  ...summary, taskCoverage: "partial", urgent: uncollected, remainingTodos: uncollected,
  remainingByCategory: { preparation: uncollected, tracking: uncollected, connection: uncollected, claim: uncollected },
  unrelatedUrgent: uncollected, unrelatedRemaining: uncollected,
} satisfies S["HomeSummary"];
export const zeroSummary = {
  ...summary, urgent: known(0), remainingTodos: known(0), unrelatedUrgent: known(0), unrelatedRemaining: known(0),
  remainingByCategory: { preparation: known(0), tracking: known(0), connection: known(0), claim: known(0) },
  pendingDispatch: { ...pendingDispatch, pendingBatchCount: 0, pendingOrderCount: 0, sentTodayOrderCount: 0 },
} satisfies S["HomeSummary"];

export const allProducts = Array.from({ length: 125 }, (_, i) => product(`p${number(i)}`, "사과", i === 124 ? null : i === 123 ? 2000 : 1000, 2, 1, i === 123 ? 2 : 0));
export const expectedProductIds = ["p123", ...Array.from({ length: 123 }, (_, i) => `p${number(i)}`), "p124"];
export function productPage(filter: S["HomeFilter"], offset = 0): S["ProductPage"] {
  const ids = expectedProductIds.slice(offset, offset + 100);
  return {
    items: ids.map(id => allProducts.find(row => row.id === id)!), asOf, nextCursor: offset === 0 ? `opaque-${filter}-next` : null, hasMore: offset === 0,
    workSort: { sort: "work_priority", period: sortPeriod }, connectionSummary,
    homeSelection: { filter, snapshot, asOf, date, coverage: "complete", total: known(125), unrelatedTodos: filter === "today_dispatch" ? null : filter === "urgent" ? known(1) : known(2) },
  };
}
export function taskPage(filter: "all" | "urgent" | "remaining_todos", offset = 0, scope: "all" | "unrelated" = "all"): S["HomeTaskPage"] {
  const rows = (filter === "all" ? [...urgentTasks, ...remainingTasks] : filter === "urgent" ? urgentTasks : remainingTasks).filter(row => scope === "all" || row.relation === "unrelated");
  return { items: rows.slice(offset, offset + 100), nextCursor: rows.length > offset + 100 ? `opaque-${filter}-${scope}-next` : null,
    hasMore: rows.length > offset + 100, asOf, snapshot, filter, scope, category: null, coverage: "complete", total: known(rows.length) };
}

export const dispatchRows: { batch: S["Batch"]; includedOrderCount: number; deliveryState: "to_send" | "sent" }[] = Array.from({ length: 125 }, (_, i) => ({
  batch: { id: `batch-${number(i)}`, revision: 1, supplierId: "supplier-1", supplierName: "합성 공급처", scheduledAt: "2026-12-15T15:00:00Z",
    state: i % 2 === 0 ? "차수열림" : "전달됨", channel: "manual", includedCount: 2, excludedCount: 1, lines: [],
    confirmationDueAt: null, deliveredAt: i % 2 === 0 ? null : asOf, confirmedAt: null, lockedAt: null, expiresAt: null,
    previewFileId: null, deliveryEvidence: i % 2 === 0 ? null : "seller_mark", previewBatchRevision: null },
  includedOrderCount: 1, deliveryState: i % 2 === 0 ? "to_send" : "sent",
}));
export const dispatchFacts = [
  ...dispatchRows.map((row, i) => ({ row, seller: "current", permitted: true, orders: [
    { id: `order-${i}`, productId: `p${number(i)}`, included: true, moved: false },
    { id: `order-${i}`, productId: `p${number(i)}`, included: true, moved: false },
    { id: `excluded-${i}`, productId: "excluded", included: false, moved: false },
    { id: `moved-${i}`, productId: "moved", included: true, moved: true },
  ] })),
  { row: { ...dispatchRows[0]!, batch: { ...dispatchRows[0]!.batch, id: "yesterday", scheduledAt: "2026-12-15T14:59:59Z" } }, seller: "current", permitted: true, orders: [{ id: "yesterday", productId: "yesterday", included: true, moved: false }] },
  { row: { ...dispatchRows[0]!, batch: { ...dispatchRows[0]!.batch, id: "tomorrow", scheduledAt: "2026-12-16T15:00:00Z" } }, seller: "current", permitted: true, orders: [{ id: "tomorrow", productId: "tomorrow", included: true, moved: false }] },
  { row: { ...dispatchRows[0]!, batch: { ...dispatchRows[0]!.batch, id: "canceled", state: "취소됨" as const } }, seller: "current", permitted: true, orders: [{ id: "canceled", productId: "canceled", included: true, moved: false }] },
  { row: dispatchRows[0]!, seller: "other", permitted: true, orders: [{ id: "other", productId: "other", included: true, moved: false }] },
];
export function dispatchPage(offset = 0): S["HomeDispatchPage"] {
  return { items: dispatchRows.slice(offset, offset + 100).map((row, i) => ({ id: row.batch.id, supplierId: row.batch.supplierId, supplierName: row.batch.supplierName,
    scheduledAt: row.batch.scheduledAt, deliveredAt: row.batch.deliveredAt, mode: "review", route: "manual", fileReceived: null, daysOverdue: 0,
    group: row.deliveryState === "sent" ? "sent_today" : "today", includedOrderCount: row.includedOrderCount,
    productPreview: row.deliveryState === "sent" ? null : { products: [{ productId: `p${number(offset + i)}`, name: "사과", orderCount: 1 }], remainingProductCount: 0, remainingOrderCount: 0 } })),
    nextCursor: offset === 0 ? "opaque-dispatch-next" : null, hasMore: offset === 0, asOf, snapshot, coverage: "complete", pendingDispatch };
}

// 기존·신규 생성 operation 타입을 함께 소비한다. 실제 HTTP 실행 코드는 아니다.
export const queries = {
  products: { q: " 사과 ", sort: "work_priority", homeFilter: "urgent", homeSnapshot: snapshot, limit: 100 },
  summary: { homeSnapshot: snapshot },
  tasks: { filter: "remaining_todos", scope: "unrelated", homeSnapshot: snapshot },
  dispatches: { homeSnapshot: snapshot, limit: 100 },
} satisfies {
  products: NonNullable<operations["listProducts"]["parameters"]["query"]>;
  summary: NonNullable<operations["getHomeSummary"]["parameters"]["query"]>;
  tasks: NonNullable<operations["listHomeTasks"]["parameters"]["query"]>;
  dispatches: NonNullable<operations["listHomeDispatches"]["parameters"]["query"]>;
};
