import { summary as contractHomeSummary, taskPage as contractTaskPage, dispatchPage as contractDispatchPage } from "../../packages/server/test/fixtures/home-filter.ts";
import { isDeepStrictEqual } from "node:util";
import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";

export const fixtureProductId = (index: number) => `00000000-0000-4000-8001-${String(index).padStart(12, "0")}`;
const asOf = "2026-12-15T01:00:00Z";
const names = ["해남 꿀고구마", "청송 부사 사과", "고창 수박", "제주 산지직송 가정용 햇당근 실속 꾸러미", "제주 감귤", "공주 햇밤", "해남 미니 단호박", "성주 참외", "부여 방울토마토", "영동 포도", "나주 배", "장수 사과"];
const revenue = {
  period: { from: "2026-11-15T15:00:00Z", to: "2026-12-15T15:00:00Z", timezone: "Asia/Seoul", basis: "payment_confirmed_at" },
  salesAmount: null, supplyCostAmount: null, salesLessSupplyCost: null, unknownAmountCount: 1, missingCostSaleCount: 1,
  cancelCount: 0, returnCount: 0, asOf, stale: false,
} satisfies components["schemas"]["Revenue"];
const baseProducts = names.map((name, index) => ({
  id: fixtureProductId(index + 1), revision: 1, name, thumbnailUrl: null, optionCount: 2, salesChannels: ["토스쇼핑"],
  todoCount: index < 2 ? 1 : 0, urgentCount: index < 2 ? 1 : 0, revenue,
  fulfillment: { supplierId: null, scheduleTimes: [], timezone: "Asia/Seoul", inheritProductDefaults: false }, lastCheckedAt: asOf, stale: false,
} satisfies components["schemas"]["Product"]));
export const products = baseProducts.map((product, index) => ({ ...product,
  workSortRevenue: { ...revenue, salesAmount: { currency: "KRW" as const, amount: (12 - index) * 10000 } },
  nextDispatch: { state: "scheduled" as const, at: "2026-12-15T04:00:00Z", asOf },
}));
export const connectionSummary = { totalCount: 37, asOf, snapshot: "synthetic-connection-snapshot" };
export const productPage = { items: products, nextCursor: null, hasMore: false, asOf, workSort: { sort: "work_priority", period: revenue.period }, connectionSummary } satisfies components["schemas"]["ProductPage"];
export const legacyProducts = baseProducts;
export const legacyProductPage = { ...productPage, items: legacyProducts, workSort: undefined, connectionSummary: undefined };
const urgentItem = {
  id: "exception-1", revision: 1, category: "클레임", kind: "canceled_order_shipped", state: "긴급", productId: fixtureProductId(1), salesOptionId: "option-1", productName: names[0]!, optionName: "3kg",
  causeType: "order", causeId: "order-1", affectedCount: 1, dueAt: null, urgentAt: asOf, immediate: true, deferredUntil: null,
  reason: "취소된 주문 출고", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null,
} satisfies components["schemas"]["Exception"];
// R138: 상품 연결에서 생긴 처리 줄의 분류 예시. 실제 registry/provider 실행 자료가 아니다.
export const r138ProductExceptions = ["상품 연결 필요", "판매 옵션 재확인 · 재확인필요", "상품 매칭 필요"].map((reason, index) => ({
  ...urgentItem, id: `synthetic-r138-product-${index + 1}`, category: "발주·상품", kind: "synthetic_product_mapping",
  state: "열림", urgentAt: null, immediate: false, reason, affectedCount: 5,
} satisfies components["schemas"]["Exception"]));
const observation = (value: number) => ({ value, state: "known" as const, asOf, stale: false });
export const dashboard = {
  counts: { urgent: observation(103), otherTodos: observation(210), todayDispatch: { date: "2026-12-15", total: 250, toSend: 170, sent: 80, state: "known", asOf, stale: false } },
  connections: [{ id: "connection-1", revision: 1, provider: "toss_shopping", externalAccountId: "synthetic-account", name: "토스쇼핑 시험 연결", state: "연결됨", capabilities: [], credentialConfigured: true, credentialExpiresAt: null, lastSuccessAt: asOf, nextCollectionAt: null, loginState: "해당없음", disconnectPending: false, failureCode: null, helpUrl: null }], preparation: { readyProductCount: 11, activeProductCount: 12, asOf },
  openBatches: [{ id: "batch-1", revision: 1, supplierId: "supplier-1", supplierName: "합성 공급처", scheduledAt: asOf, state: "차수열림", channel: "manual", includedCount: 120, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null }],
  exceptionGroups: [{ category: "발주·상품", count: 11, urgentCount: 3, earliestDueAt: null }],
  urgentItems: [urgentItem, { ...urgentItem, id: "exception-2" }, { ...urgentItem, id: "exception-3" }], claimInProgressCount: 0, revenue, asOf,
} satisfies components["schemas"]["Dashboard"];

export const legacyDashboard = { ...dashboard, counts: undefined };
export const orders = products.slice(0, 2).map((product, index) => ({
  id: `order-${index + 1}`, revision: 1, productId: product.id, salesOptionId: `option-${index + 1}`, listingId: null,
  productName: product.name, optionName: "3kg", connectionId: null, salesChannel: "토스쇼핑", externalOrderId: `synthetic-order-${index + 1}`, externalOrderProductId: null,
  rawState: "신규", stateRecognized: true, fulfillmentState: "신규", claimIds: [], quantity: 1, paidAt: null, orderedAt: asOf, shipmentDueAt: null,
  recipient: { masked: index === 1, name: index === 1 ? null : "시험 수취인", phone: null, phoneKind: null, postalCode: null, address1: null, address2: null, maskAt: null },
  deliveryMemo: null, supplierId: null, batchId: null, tracking: null, automationBlockReasons: [], isExchangeReplacement: false, replacementOfOrderItemId: null, exchangeClaimId: null,
  lastCheckedAt: asOf, externalUrl: null,
} satisfies components["schemas"]["OrderItem"]));
export const batches = [{ ...dashboard.openBatches[0]!, lines: products.slice(0, 2).map((product, index) => ({ orderItemId: orders[index]!.id, productId: product.id, salesOptionId: `option-${index + 1}`, productName: product.name, optionName: "3kg", quantity: 1, included: true, exclusionReason: null, revision: 1 })) }] satisfies components["schemas"]["Batch"][];
export const connectionRows = Array.from({ length: 37 }, (_, index) => ({ id: `read-group-${index}`, salesSourceId: "synthetic-source", salesChannel: "토스쇼핑",
  identity: { kind: "external_product_id", externalProductId: `external-${index}`, productNameRaw: null, optionText: "3kg" }, displayProductName: `합성 연결 상품 ${index + 1}`,
  memberCount: 2, mappingStates: index === 0 ? ["제안있음", "재확인필요"] : ["제안있음", "연결됨"], waitingOrderCount: 3,
} satisfies components["schemas"]["ListingConnectionRow"]));

export function problem(code: string, status: number, retryable = false) {
  return { type: "about:blank", title: code, code, status, retryable, traceId: "synthetic-shell-smoke" };
}
type S = components["schemas"];
export function fixtureTaskSelection(params: URLSearchParams, tasks: unknown[]) {
  const raw = params.get("taskSelection"), taskSelection = raw === null ? undefined : JSON.parse(raw) as S["HomeTaskSelection"];
  const items = taskSelection === undefined ? tasks : (tasks as S["HomeTask"][]).filter(task => {
    switch (taskSelection.kind) {
      case "task_ids": return taskSelection.ids.includes(task.id);
      case "listing": return task.relation === taskSelection.relation && task.listing?.salesSourceId === taskSelection.salesSourceId
        && isDeepStrictEqual(task.listing.listingIdentity, taskSelection.listingIdentity);
      case "processing_target": return task.processingAction === taskSelection.processingAction && isDeepStrictEqual(task.target, taskSelection.target);
    }
  });
  return { taskSelection, items };
}
export const homeSummary = { ...contractHomeSummary, connectionSummary: { ...connectionSummary, asOf: contractHomeSummary.asOf } };
export const homeSales = {
  snapshot: "synthetic-sales-snapshot", asOf, scope: "visible_products", period: revenue.period, sort: "urgent_first", productCount: observation(products.length), coverage: "complete",
  totals: { ...revenue, unknownAmountCount: products.length, missingCostSaleCount: products.length },
  items: products.map(product => ({ productId: product.id, productName: product.name, coverage: "complete", revenue: product.revenue, lastCheckedAt: product.lastCheckedAt })), nextCursor: null, hasMore: false,
} satisfies components["schemas"]["HomeProductSalesPage"];
/** 홈의 가운데 목록. 요청한 칸과 검색어에 맞는 합성 상품마다 한 줄씩 준다. 처음 두 상품만 급하다. */
export function taskRows(params: URLSearchParams) {
  const filter = (params.get("filter") ?? "all") as "all" | "urgent" | "remaining_todos", query = params.get("q");
  const items = products.filter(product => !query || product.name.includes(query)).map((product, index) => ({ product, urgent: index < 2 }))
    .filter(({ urgent }) => filter === "all" || urgent === (filter === "urgent"))
    .map(({ product, urgent }) => ({ id: `row-${product.id}`, kind: "product" as const, group: urgent ? "stock_claim" as const : "connection_inventory" as const, displayName: product.name,
      representativeProductId: product.id, productCount: 1, matchedProductName: null, taskCount: 1, urgent, sortRevenue: product.workSortRevenue.salesAmount }));
  const known = (value: number) => ({ ...observation(value), asOf: homeSummary.asOf }), counts = Object.groupBy(items, item => item.group);
  return { view: "rows", snapshot: params.get("homeSnapshot") ?? homeSummary.snapshot, asOf: homeSummary.asOf, filter, coverage: "complete", items, hasMore: false, nextCursor: null, total: known(items.length),
    groupCounts: Object.fromEntries(Object.entries(counts).map(([group, rows]) => [group, known(rows.length)])), dispatchFold: null } satisfies components["schemas"]["HomeTaskRowPage"];
}
/** 표시줄을 주지 않는 옛 서버. 웹은 상품 목록으로 바꾼다. */
export const oldRows = (page: Page) => page.route("**/v1/home/tasks?*view=rows*", route => route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) }));
export const businessName = { businessName: "제주한라상회", isSet: true };
export async function fixtureApi(page: Page) {
  await page.route("**/v1/seller/business-name", route => route.fulfill({ json: businessName }));
  await page.route("**/v1/products/*", route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!);
    const product = products.find(item => item.id === id);
    return route.fulfill(product ? { json: product } : { status: 404, json: problem("NOT_FOUND", 404) });
  });
  await page.route("**/v1/home/summary", route => route.fulfill({ json: homeSummary }));
  await page.route("**/v1/home/menu-summary", route => route.fulfill({ json: {
    urgent: homeSummary.urgent, taskCheckState: "complete",
  } satisfies components["schemas"]["HomeMenuSummary"] }));
  await page.route("**/v1/home/product-sales?*", route => route.fulfill({ json: homeSales }));
  await page.route("**/v1/home/tasks?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("view") === "rows") return route.fulfill({ json: taskRows(params) });
    // 화면 뼈대의 상품 상세에는 할 일이 없다. 할 일이 있는 장면은 task-detail-data.ts에서 정의한다.
    if (!params.has("filter") && params.get("scope") === "all") {
      const productId = params.get("productId");
      return route.fulfill({ json: { ...contractTaskPage("all"), ...(productId !== null && { productId }), taskSelection: fixtureTaskSelection(params, []).taskSelection, items: [], nextCursor: null, hasMore: false, total: { ...observation(0), asOf: homeSummary.asOf } } });
    }
    const data = contractTaskPage(params.get("filter") === "urgent" ? "urgent" : "remaining_todos", params.has("cursor") ? 100 : 0, params.get("scope") === "unrelated" ? "unrelated" : "all");
    return route.fulfill({ json: { ...data, items: data.items.map(task => ({ ...task, products: task.products.map((product, index) => ({ ...product, productId: products[index % products.length]!.id, productName: products[index % products.length]!.name })) })) } });
  });
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ json: contractDispatchPage(new URL(route.request().url()).searchParams.has("cursor") ? 100 : 0) }));
  await page.route("**/v1/products?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    const query = params.get("q");
    const items = query ? products.filter(item => item.name.includes(query)) : products;
    await route.fulfill({ json: { ...productPage, items, ...(params.has("homeFilter") ? { asOf: homeSummary.asOf, connectionSummary: homeSummary.connectionSummary,
      homeSelection: { filter: params.get("homeFilter"), snapshot: homeSummary.snapshot, asOf: homeSummary.asOf, date: homeSummary.pendingDispatch.date, coverage: "complete", total: { ...observation(items.length), asOf: homeSummary.asOf },
        unrelatedTodos: params.get("homeFilter") === "today_dispatch" ? null : params.get("homeFilter") === "urgent" ? homeSummary.unrelatedUrgent : homeSummary.unrelatedRemaining } } : {}) } });
  });
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: dashboard }));
  await page.route("**/v1/orders?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const q = params.get("q");
    const items = orders.filter(row => (!params.get("productId") || row.productId === params.get("productId")) && (!q || [row.externalOrderId, row.externalOrderProductId, row.recipient.masked ? null : row.recipient.name].some(text => text?.normalize("NFC").toLowerCase().includes(q))));
    return route.fulfill({ json: { items, nextCursor: null, hasMore: false, asOf } });
  });
  await page.route("**/v1/batches?*", route => {
    const id = new URL(route.request().url()).searchParams.get("productId");
    return route.fulfill({ json: { items: batches.filter(row => !id || row.lines.some(line => line.productId === id)), nextCursor: null, hasMore: false, asOf } });
  });
  await page.route("**/v1/exceptions?*", route => {
    const id = new URL(route.request().url()).searchParams.get("productId");
    return route.fulfill({ json: { items: dashboard.urgentItems.filter(row => !id || row.productId === id), nextCursor: null, hasMore: false, asOf } });
  });
  await page.route("**/v1/listing-connection-rows?*", route => route.fulfill({ json: { items: connectionRows, connectionSummary, asOf, nextCursor: null, hasMore: false } }));
}
