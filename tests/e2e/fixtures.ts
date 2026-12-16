import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";

const asOf = "2026-12-15T01:00:00Z";
const names = ["해남 꿀고구마", "청송 부사 사과", "고창 수박", "제주 산지직송 가정용 햇당근 실속 꾸러미", "제주 감귤", "공주 햇밤", "해남 미니 단호박", "성주 참외", "부여 방울토마토", "영동 포도", "나주 배", "장수 사과"];
const revenue = {
  period: { from: "2026-11-15T15:00:00Z", to: "2026-12-15T15:00:00Z", timezone: "Asia/Seoul", basis: "payment_confirmed_at" },
  salesAmount: null, supplyCostAmount: null, salesLessSupplyCost: null, unknownAmountCount: 1, missingCostSaleCount: 1,
  cancelCount: 0, returnCount: 0, asOf, stale: false,
} satisfies components["schemas"]["Revenue"];
export const products = names.map((name, index) => ({
  id: `product-${index + 1}`, revision: 1, name, thumbnailUrl: null, optionCount: 2, salesChannels: ["토스쇼핑"],
  todoCount: index < 2 ? 1 : 0, urgentCount: index < 2 ? 1 : 0, revenue,
  fulfillment: { supplierId: null, scheduleTimes: [], timezone: "Asia/Seoul", inheritProductDefaults: false }, lastCheckedAt: asOf, stale: false,
} satisfies components["schemas"]["Product"]));
export const productPage = { items: products, nextCursor: null, hasMore: false, asOf } satisfies components["schemas"]["ProductPage"];
const urgentItem = {
  id: "exception-1", revision: 1, category: "클레임", kind: "canceled_order_shipped", state: "긴급", productId: "product-1", salesOptionId: "option-1", productName: names[0]!, optionName: "3kg",
  causeType: "order", causeId: "order-1", affectedCount: 1, dueAt: null, urgentAt: asOf, immediate: true, deferredUntil: null,
  reason: "취소된 주문 출고", actions: [], collectionScope: null, resolvedAt: null, resolutionReason: null,
} satisfies components["schemas"]["Exception"];
export const dashboard = {
  connections: [{ id: "connection-1", revision: 1, provider: "toss_shopping", externalAccountId: "synthetic-account", name: "토스쇼핑 시험 연결", state: "연결됨", capabilities: [], credentialConfigured: true, credentialExpiresAt: null, lastSuccessAt: asOf, nextCollectionAt: null, loginState: "해당없음", disconnectPending: false, failureCode: null, helpUrl: null }], preparation: { readyProductCount: 11, activeProductCount: 12, asOf },
  openBatches: [{ id: "batch-1", revision: 1, supplierId: "supplier-1", supplierName: "합성 공급처", scheduledAt: asOf, state: "차수열림", channel: "manual", includedCount: 120, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null }],
  exceptionGroups: [{ category: "발주·상품", count: 11, urgentCount: 3, earliestDueAt: null }],
  urgentItems: [urgentItem, { ...urgentItem, id: "exception-2" }, { ...urgentItem, id: "exception-3" }], claimInProgressCount: 0, revenue, asOf,
} satisfies components["schemas"]["Dashboard"];

export function problem(code: string, status: number, retryable = false) {
  return { type: "about:blank", title: code, code, status, retryable, traceId: "synthetic-shell-smoke" };
}
export async function fixtureApi(page: Page) {
  await page.route("**/v1/products/*", route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!);
    const product = products.find(item => item.id === id);
    return route.fulfill(product ? { json: product } : { status: 404, json: problem("NOT_FOUND", 404) });
  });
  await page.route("**/v1/products?*", async route => {
    const query = new URL(route.request().url()).searchParams.get("q");
    const items = query ? products.filter(item => item.name.includes(query)) : products;
    await route.fulfill({ json: { ...productPage, items } });
  });
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: dashboard }));
}
