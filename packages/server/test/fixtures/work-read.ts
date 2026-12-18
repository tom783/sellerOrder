import type { components, operations } from "../../../../apps/web/app/_shell/api.generated.ts";

type Schema = components["schemas"];
export const asOf = "2026-12-16T14:59:00Z";
export const sortPeriod = { from: "2026-11-16T15:00:00Z", to: "2026-12-16T15:00:00Z", timezone: "Asia/Seoul", basis: "payment_confirmed_at" } satisfies Schema["Period"];
export const displayPeriod = { ...sortPeriod, from: "2026-12-09T15:00:00Z" } satisfies Schema["Period"];
const money = (amount: number) => ({ amount, currency: "KRW" as const });
export function revenue(amount: number | null, unknownAmountCount = 0): Schema["Revenue"] {
  return { period: sortPeriod, salesAmount: amount === null ? null : money(amount), supplyCostAmount: null, salesLessSupplyCost: null,
    unknownAmountCount, missingCostSaleCount: 0, cancelCount: 0, returnCount: 0, asOf, stale: false };
}
export function product(id: string, name: string, amount: number | null, todoCount = 1, urgentCount = 0, unknown = 0): Schema["Product"] {
  return { id, revision: 1, name, thumbnailUrl: null, optionCount: 2, salesChannels: ["합성 판매처"], todoCount, urgentCount,
    revenue: { ...revenue(900), period: displayPeriod }, workSortRevenue: revenue(amount, unknown),
    fulfillment: { supplierId: null, scheduleTimes: [], timezone: "Asia/Seoul", inheritProductDefaults: false }, lastCheckedAt: asOf, stale: false };
}
// 입력 순서가 아니라 승인된 기대 순서다. 부분 확인10만 원은 전액 확인8만 원보다 앞선다.
export const orderedProducts = [
  product("urgent", "긴급 상품", null, 1, 1, 2),
  product("partial", "부분 확인 상품", 100000, 1, 0, 1),
  product("complete", "전액 확인 상품", 80000),
  product("tie-a", "가", 50000),
  product("tie-b", "가", 50000),
  product("zero", "영원 상품", 0),
  product("unknown-a", "가", null, 1, 0, 1),
  product("unknown-b", "나", null, 1, 0, 3),
  product("rest", "할 일 없음", 9999999, 0),
];
export const workPage = { items: orderedProducts, nextCursor: "opaque-snapshot-next", hasMore: true, asOf,
  workSort: { sort: "work_priority", period: sortPeriod } } satisfies Schema["ProductPage"];
export const cursorPage = { ...workPage, items: [product("next", "후속 페이지 상품", 1, 0)], nextCursor: null, hasMore: false } satisfies Schema["ProductPage"];
export const legacyPage = { items: orderedProducts.map(item => { const legacy = { ...item }; delete legacy.workSortRevenue; return legacy; }), nextCursor: null, hasMore: false, asOf } satisfies Schema["ProductPage"];

export const nextDispatchCases = [
  { state: "scheduled", at: "2026-12-16T15:00:00Z", asOf },
  { state: "none", at: null, asOf },
  { state: "unknown", at: null, asOf },
] satisfies Schema["NextDispatch"][];
export const scheduleFacts = {
  defaultScheduleId: "default",
  options: [
    { id: "inherited-without-listing", retired: false, override: null },
    { id: "override", retired: false, override: "override" },
    { id: "disabled", retired: false, override: "disabled" },
    { id: "retired", retired: true, override: "old" },
  ],
  occurrences: [
    { schedule: "default", at: "2026-12-16T16:00:00Z", current: true, enabled: true },
    { schedule: "override", at: "2026-12-16T15:00:00Z", current: true, enabled: true },
    { schedule: "override", at: "2026-12-16T14:00:00Z", current: true, enabled: true },
    { schedule: "override", at: asOf, current: false, enabled: true },
    { schedule: "disabled", at: asOf, current: true, enabled: false },
    { schedule: "old", at: asOf, current: true, enabled: true },
  ],
};
export const batchFacts = [
  { date: "2026-12-16T14:59:00Z", canceled: false, deliverySuccess: false, rows: [
    { id: "open-1", included: true, moved: false }, { id: "open-1", included: true, moved: false },
    { id: "held", included: false, moved: false }, { id: "moved", included: true, moved: true },
  ] },
  { date: "2026-12-15T15:00:00Z", canceled: false, deliverySuccess: true, rows: [
    { id: "sent-1", included: true, moved: false }, { id: "sent-2", included: true, moved: false },
  ] },
  { date: "2026-12-16T01:00:00Z", canceled: true, deliverySuccess: true, rows: [{ id: "canceled", included: true, moved: false }] },
  { date: "2026-12-16T15:00:00Z", canceled: false, deliverySuccess: false, rows: [{ id: "tomorrow", included: true, moved: false }] },
];
export const known = (value: number): Schema["CountObservation"] => ({ value, state: "known", asOf, stale: false });
export const uncollected = { value: null, state: "uncollected", asOf: null, stale: true } satisfies Schema["CountObservation"];
export const dashboard = {
  connections: [], preparation: { readyProductCount: 0, activeProductCount: 0, asOf }, openBatches: [], urgentItems: [], exceptionGroups: [],
  claimInProgressCount: 0, revenue: revenue(0), asOf,
  counts: { urgent: known(107), otherTodos: known(208), todayDispatch: { date: "2026-12-16", total: 350, toSend: 120, sent: 230, state: "known", asOf, stale: false } },
} satisfies Schema["Dashboard"];
export const uncollectedDashboard = {
  ...dashboard, counts: { urgent: uncollected, otherTodos: uncollected,
    todayDispatch: { date: "2026-12-16", total: null, toSend: null, sent: null, state: "uncollected", asOf: null, stale: true } },
} satisfies Schema["Dashboard"];

export const order = {
  id: "synthetic-order", revision: 1, productId: "partial", salesOptionId: "option-1", listingId: "listing-1", productName: "합성 상품", optionName: "3kg",
  connectionId: "connection-1", salesChannel: "합성 판매처", externalOrderId: "TEST-ORDER-001", externalOrderProductId: "TEST-LINE-001",
  rawState: "결제완료", stateRecognized: true, fulfillmentState: "발주대기", claimIds: [], quantity: 1,
  paidAt: asOf, orderedAt: asOf, shipmentDueAt: null,
  recipient: { masked: false, name: "합성수취인", phone: null, phoneKind: null, postalCode: null, address1: null, address2: null, maskAt: null },
  deliveryMemo: null, supplierId: null, batchId: null, tracking: null, automationBlockReasons: [], isExchangeReplacement: false,
  replacementOfOrderItemId: null, exchangeClaimId: null, lastCheckedAt: asOf, externalUrl: null,
} satisfies Schema["OrderItem"];
export const orderPage = { items: [order], nextCursor: null, hasMore: false, asOf } satisfies Schema["OrderPage"];
export const maskedOrder = { ...order, recipient: { ...order.recipient, masked: true, name: null, maskAt: asOf } } satisfies Schema["OrderItem"];

// 생성 operation 타입의 소비 예. 실제 HTTP/공급자 호출은 하지 않는다.
export const queries = {
  products: { sort: "work_priority", q: "상품", from: displayPeriod.from, to: displayPeriod.to },
  orders: { q: "합성수취인", productId: "partial", limit: 1 },
  batches: { productId: "partial" }, exceptions: { productId: "partial" }, listings: { productId: "partial" },
} satisfies {
  products: NonNullable<operations["listProducts"]["parameters"]["query"]>;
  orders: NonNullable<operations["listOrders"]["parameters"]["query"]>;
  batches: NonNullable<operations["listBatches"]["parameters"]["query"]>;
  exceptions: NonNullable<operations["listExceptions"]["parameters"]["query"]>;
  listings: NonNullable<operations["listListings"]["parameters"]["query"]>;
};
