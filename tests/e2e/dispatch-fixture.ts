import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { fixtureApi, homeSummary, problem, products } from "./fixtures.ts";

type S = components["schemas"];
type Row = S["HomeDispatchPage"]["items"][number];
type ProductDispatches = S["HomeProductDispatches"];
/** 확정 그림과 같은 날: 2026-12-24(목) 14:20. 값은 모두 합성이다. */
export const asOf = "2026-12-24T05:20:00Z";
const dueToday = "2026-12-24T07:00:00Z";
const catalog = [
  ["여수 돌산 갓김치 2kg", "overdue", 3, 0], ["여수 돌게장 1kg", "overdue", 1, 0],
  ["나주 신고배 선물세트 7.5kg", "today", 4, 0], ["통영 건멸치 1kg", "today", 3, 0], ["나주 도라지배즙 30포", "today", 2, 0],
  ["[제주직송] 하우스 고당도 감귤 3kg 로얄과 선물세트", "automatic", 0, 3], ["제주 한라봉 2kg", "automatic", 0, 2],
  ["해남 꿀고구마 3kg", "automatic", 0, 2], ["무안 햇양파 5kg", "automatic", 0, 1],
] as const;
export const dispatchProducts = catalog.map(([name, group, pendingOrderCount, automaticOrderCount], index) => ({ ...products[index]!, name, pendingDispatch: { group, pendingOrderCount, automaticOrderCount, archived: false } }));
const preview = (indexes: number[]): Row["productPreview"] => ({ products: indexes.map(index => ({ productId: dispatchProducts[index]!.id, name: dispatchProducts[index]!.name, orderCount: dispatchProducts[index]!.pendingDispatch.pendingOrderCount })), remainingProductCount: 0, remainingOrderCount: 0 });
export const row = (id: string, supplierName: string, group: Row["group"], includedOrderCount: number, extra: Partial<Row> = {}): Row => ({
  id, supplierId: `supplier-${id}`, supplierName, scheduledAt: dueToday, deliveredAt: null, mode: group === "automatic" ? "automatic" : "review", route: "trade_link", fileReceived: null,
  daysOverdue: group === "overdue" ? 1 : group === "future" ? null : 0, group, includedOrderCount, productPreview: null, ...extra,
});
export const overdue = row("yeosu", "여수예시수산", "overdue", 4, { scheduledAt: "2026-12-23T07:00:00Z", productPreview: preview([0, 1]) });
export const today = row("naju", "나주예시농원", "today", 6, { productPreview: preview([2, 4]) });
export const file = row("tongyeong", "통영예시수산", "today", 3, { route: "manual", productPreview: preview([3]) });
export const automatic = [row("jeju", "제주예시농원", "automatic", 5), row("haenam", "해남예시농산", "automatic", 3)];
export const future = [row("gangwon", "강원예시식품", "future", 4, { scheduledAt: "2026-12-25T00:00:00Z", mode: "automatic" }), row("yeosu-next", "여수예시수산", "future", 2, { scheduledAt: "2026-12-25T07:00:00Z" })];
export const sent = [row("sent-1", "강원예시식품", "sent_today", 21, { deliveredAt: "2026-12-24T00:05:00Z" }), row("sent-2", "여수예시수산", "sent_today", 42, { deliveredAt: "2026-12-24T02:10:00Z" }),
  row("sent-3", "경북예시과수", "sent_today", 9, { deliveredAt: "2026-12-24T00:05:00Z" })];
/** 서버처럼 예정 시각이 이른 순으로 준다. */
export const allRows = [overdue, ...sent, today, file, ...automatic, ...future];
export const counts: S["HomePendingDispatchSummary"] = { date: "2026-12-24", state: "known", asOf, pendingBatchCount: 3, pendingOrderCount: 13, overdueBatchCount: 1,
  automaticBatchCount: 2, automaticOrderCount: 8, sentTodayOrderCount: 72, sendButtonBatchCount: 2, unknownRouteBatchCount: 0, failedSources: [] };
export const unknownCounts: S["HomePendingDispatchSummary"] = { ...counts, state: "uncollected", asOf: null, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null,
  automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null, failedSources: null };
export const productDispatches = (index: number): ProductDispatches => {
  const product = dispatchProducts[index]!, base = { salesOptionId: `option-${index}`, salesOptionName: "로얄과 / 3kg", mode: "review" as const, route: "trade_link" as const, deliveredAt: null };
  const batch = [overdue, today, file].find(item => item.productPreview!.products.some(line => line.productId === product.id));
  return { snapshot: homeSummary.snapshot, snapshotAsOf: asOf, valueAsOf: asOf, productName: product.name, coverage: "complete", items: batch
    ? [{ ...base, batchId: batch.id, supplierId: batch.supplierId, supplierName: batch.supplierName, scheduledAt: batch.scheduledAt, group: batch.group as "today", route: batch.route, orderCount: product.pendingDispatch.pendingOrderCount, quantity: product.pendingDispatch.pendingOrderCount }]
    : [{ ...base, batchId: "jeju", supplierId: "supplier-jeju", supplierName: "제주예시농원", scheduledAt: dueToday, mode: "automatic", group: "automatic", orderCount: 3, quantity: 4 },
      { ...base, batchId: "sent-jeju", supplierId: "supplier-jeju", supplierName: "제주예시농원", scheduledAt: "2026-12-24T00:00:00Z", deliveredAt: "2026-12-24T00:00:00Z", group: "sent_today", orderCount: 3, quantity: 3 }] };
};
export type Scene = { counts: S["HomePendingDispatchSummary"]; rows: Row[]; products: typeof dispatchProducts; snapshot: string; product: (index: number) => ProductDispatches; dispatches?: "fail" | "wait"; list?: "fail"; excluded?: S["HomeExcludedOrders"]; next?: S["NextDispatch"]; home?: "fail" | "wait" | "offline"; check?: "checking" | "failed" | "complete"; listCoverage?: "partial" };
/** 시험이 도중에 바꿀 수 있는 장면. 홈 요약·상품·발주·상품별 발주가 같은 기준으로 응답한다. */
export async function dispatchApi(page: Page, patch: Partial<Scene> = {}): Promise<Scene> {
  const scene: Scene = { counts, rows: allRows, products: dispatchProducts, snapshot: homeSummary.snapshot, product: productDispatches, ...patch };
  await page.clock.setFixedTime(asOf);
  await fixtureApi(page);
  const coverage = () => scene.counts.state === "known" ? "complete" as const : "partial" as const;
  const observed = (value: number) => scene.check === "checking" || scene.check === "failed" ? { value: null, state: "uncollected" as const, asOf: null, stale: true } : known(value);
  const known = (value: number) => ({ value, state: "known" as const, asOf, stale: false });
  await page.route("**/v1/home/summary", route => {
    if (scene.home === "wait") return;
    if (scene.home === "offline") return route.abort("internetdisconnected");
    if (scene.home === "fail") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    return route.fulfill({ json: { ...homeSummary, snapshot: scene.snapshot, asOf, taskCheckState: scene.check, taskCoverage: scene.check === "checking" || scene.check === "failed" ? "partial" : "complete", dispatchCoverage: coverage(), pendingDispatch: scene.counts,
      urgent: observed(4), remainingTodos: observed(7), unrelatedUrgent: observed(0), unrelatedRemaining: observed(0), remainingByCategory: { preparation: observed(3), tracking: observed(2), connection: observed(2), claim: observed(0) },
      connectionSummary: { ...homeSummary.connectionSummary, asOf } } });
  });
  await page.route("**/v1/home/dispatches?*", route => {
    if (scene.dispatches === "wait") return;
    if (scene.dispatches === "fail") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    return route.fulfill({ json: { items: scene.rows, nextCursor: null, hasMore: false, asOf, snapshot: scene.snapshot, coverage: coverage(), pendingDispatch: scene.counts, excludedOrders: scene.excluded, nextDispatch: scene.next } });
  });
  await page.route("**/v1/products?*", route => {
    if (scene.list === "fail") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    const params = new URL(route.request().url()).searchParams, query = params.get("q");
    const items = scene.products.filter(product => !query || product.name.includes(query));
    return route.fulfill({ json: { items, nextCursor: null, hasMore: false, asOf, workSort: { sort: "work_priority", period: products[0]!.revenue.period }, connectionSummary: { ...homeSummary.connectionSummary, asOf },
      ...(params.has("homeFilter") ? { homeSelection: { filter: params.get("homeFilter"), snapshot: scene.snapshot, asOf, date: scene.counts.date, coverage: scene.listCoverage ?? coverage(),
        total: (scene.listCoverage ?? coverage()) === "complete" ? known(items.length) : { value: null, state: "uncollected", asOf: null, stale: true }, unrelatedTodos: params.get("homeFilter") === "today_dispatch" ? null : known(0) } } : {}) } });
  });
  await page.route("**/v1/products/*", route => { const product = scene.products.find(item => new URL(route.request().url()).pathname.endsWith(`/${item.id}`)); return product ? route.fulfill({ json: product }) : route.fallback(); });
  await page.route("**/v1/home/products/*/dispatches?*", route => {
    const id = new URL(route.request().url()).pathname.split("/")[4];
    return route.fulfill({ json: { ...scene.product(scene.products.findIndex(product => product.id === id)), snapshot: scene.snapshot } });
  });
  return scene;
}
export const allSent: Partial<Scene> = { counts: { ...counts, pendingBatchCount: 0, pendingOrderCount: 0, overdueBatchCount: 0, sendButtonBatchCount: 0 }, rows: [...sent, ...automatic, ...future], products: dispatchProducts.slice(5) };
/** 이번에 읽은 발주가 하나도 없는 장면. */
export const nothingRead: Partial<Scene> = { counts: unknownCounts, rows: [], products: [] };
