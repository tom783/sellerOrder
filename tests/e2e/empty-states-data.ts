import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { automatic, counts, row as batch } from "./dispatch-fixture.ts";
import { fixtureProductId, dashboard, homeSummary, products, problem } from "./fixtures.ts";
import { counted, id, listApi, now, type ListScene } from "./task-list-data.ts";

type S = components["schemas"];
type Batch = S["HomeDispatchPage"]["items"][number];
const known = (value: number) => ({ value, state: "known" as const, asOf: now, stale: false });
/** 확정 그림(654:1190)의 오늘 보낸 발주. 서버처럼 보낸 순서가 아니라 예정 순서로 준다. 뒤의 두 장은 여섯 줄 밖이다. */
export const sentBatches = ([["동해예시수산", 10, "00:00"], ["경북예시과수", 11, "00:00"], ["이천예시상회", 9, "01:00"], ["제주예시농원", 12, "00:00"], ["해남예시농산", 13, "00:00"], ["강원예시식품", 17, "00:00"], ["보성예시농원", 4, "00:00"], ["완도예시수산", 4, "00:00"]] as const)
  .map(([name, orders, time], index) => batch(id(80 + index), name, "sent_today", orders, { deliveredAt: `2026-12-24T${time}:00Z` }));
export const quietCounts: S["HomePendingDispatchSummary"] = { ...counts, pendingBatchCount: 0, pendingOrderCount: 0, overdueBatchCount: 0, sendButtonBatchCount: 0, sentTodayOrderCount: 80 };
const names = ["횡성 한우 국거리 300g", "제주 은갈치 손질 4토막", "강릉 초당두부 500g 4팩", "포항 반건조 오징어 5미", "상주 곶감 1kg", "통영 생굴 1kg"];
export type SalesRow = S["HomeProductSalesRow"];
/** 상품 50개. 옵션은 상품마다 2개, 취소·반품은 첫 상품만 3건이다. */
export function salesRows(size = 50): SalesRow[] {
  return Array.from({ length: size }, (_, index) => {
    const revenue = { ...products[0]!.revenue, asOf: now, unknownAmountCount: 0, missingCostSaleCount: 0, salesAmount: { currency: "KRW" as const, amount: 3_222_000 - index * 60_000 }, cancelCount: index ? 0 : 1, returnCount: index ? 0 : 2 };
    return { productId: products[index]?.id ?? fixtureProductId(index + 1), productName: names[index] ?? `합성 상품 ${index + 1}`, coverage: "complete", revenue, workSortRevenue: revenue, lastCheckedAt: now, salesOptionCount: 2, salesChannels: [{ salesSourceId: "source-1", name: "토스쇼핑" }] };
  });
}
export type QuietScene = ListScene & { sales: SalesRow[] | "fail"; /** 한 쪽에 담는 상품 수 */ salesSize: number; /** 판매 현황의 둘째 쪽부터 읽지 못한다(fail). 만료되거나(expired) 자기 자신을 다음 쪽이라고 한다(loop). */ salesPart?: "fail" | "expired" | "loop"; count: S["HomePendingDispatchSummary"]; sent: Batch[]; auto: Batch[]; summary: "ok" | "fail" | "offline"; /** part는 보낸 발주 세 장만 주고 다음 쪽에서 실패한다. loop는 다음 쪽이 자기 자신을 다음 쪽이라고 한다. */ /** part의 첫 쪽에 담는 발주. 정하지 않으면 보낸 발주 세 장이다. */ first?: Batch[]; dispatch: "ok" | "fail" | "part" | "loop"; shops: S["Connection"][] | "fail" };
/** 할 일이 0건인 날(2026-12-24 목 14:20). 돌려준 장면을 고치면 다음 요청부터 바뀐다. items와 unrelated를 넣으면 할 일이 있는 날이다. */
export async function quietApi(page: Page, patch: Partial<QuietScene> = {}) {
  const scene = Object.assign(await listApi(page, { items: [], unrelated: [0, 0], automatic: 50, ...patch }), { sales: salesRows(), salesSize: 100, count: quietCounts, sent: sentBatches, auto: automatic, summary: "ok", dispatch: "ok",
    shops: [{ ...dashboard.connections[0]!, name: "토스쇼핑", lastSuccessAt: "2026-12-24T05:15:00Z" }] } satisfies Partial<QuietScene>, patch) as QuietScene;
  const asked = { summary: 0, sales: [] as URLSearchParams[], dashboard: 0 };
  await page.route("**/v1/home/summary", route => {
    asked.summary++;
    if (scene.summary === "offline") return route.abort("internetdisconnected");
    if (scene.summary === "fail") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    if (scene.items.length || scene.partial || scene.unrelated.some(Boolean)) return route.fallback();
    const none = counted(scene.stale)(0);
    return route.fulfill({ json: { ...homeSummary, snapshot: scene.snapshot, asOf: now, taskCheckState: "complete", taskCoverage: "complete", dispatchCoverage: scene.count.state === "known" ? "complete" : "partial", urgent: none, remainingTodos: none, unrelatedUrgent: none, unrelatedRemaining: none,
      remainingByCategory: { preparation: none, tracking: none, connection: none, claim: none }, automaticProductCount: counted(scene.stale)(scene.automatic), todoBreakdown: undefined, remainingTodoBreakdown: undefined, pendingDispatch: scene.count, connectionSummary: { ...homeSummary.connectionSummary, asOf: now } } });
  });
  await page.route("**/v1/home/dispatches?*", route => scene.dispatch === "fail" || scene.dispatch === "part" && route.request().url().includes("cursor=") ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })
    : scene.items.length || scene.partial ? route.fallback()
      : route.fulfill({ json: { ...scene.dispatch === "part" || scene.dispatch === "loop" ? { items: route.request().url().includes("cursor=") ? scene.sent.slice(3, 5) : scene.first ?? scene.sent.slice(0, 3), nextCursor: "rest", hasMore: true } : { items: [...scene.sent, ...scene.auto], nextCursor: null, hasMore: false }, asOf: now, snapshot: scene.snapshot, coverage: scene.count.state === "known" ? "complete" : "partial", pendingDispatch: scene.count } }));
  // 쌓는 폭에서 고른 칸의 목록. 0건이거나 다 확인하지 못한 날에는 이 칸에 넣을 할 일이 없다.
  await page.route("**/v1/home/tasks?*", route => {
    const params = new URL(route.request().url()).searchParams, filter = params.get("filter");
    if (params.get("view") === "rows" || params.get("scope") !== "all" || !filter || scene.items.length && !scene.partial) return route.fallback();
    return route.fulfill({ json: { items: [], nextCursor: null, hasMore: false, asOf: now, snapshot: params.get("homeSnapshot")!, filter: filter as "urgent" | "remaining_todos", scope: "all", category: null, coverage: scene.partial ? "partial" : "complete", total: scene.partial ? { value: null, state: "uncollected", asOf: null, stale: true } : counted(scene.stale)(0) } satisfies S["HomeTaskPage"] });
  });
  // 보낼 발주 칸의 목록. 0건인 날에는 담을 상품이 없다.
  await page.route("**/v1/products?*", route => {
    const checked = scene.count.state === "known", url = new URL(route.request().url());
    if (url.searchParams.get("homeFilter") !== "today_dispatch") return route.fallback();
    return route.fulfill({ json: { items: [], nextCursor: null, hasMore: false, asOf: now, workSort: { sort: "work_priority", period: products[0]!.revenue.period }, connectionSummary: { ...homeSummary.connectionSummary, asOf: now }, homeSelection: { filter: "today_dispatch", snapshot: scene.snapshot, asOf: now, date: scene.count.date, coverage: checked ? "complete" : "partial",
      total: checked ? known(0) : { value: null, state: "uncollected", asOf: null, stale: true }, unrelatedTodos: null } } });
  });
  await page.route("**/v1/home/product-sales?*", route => {
    const params = new URL(route.request().url()).searchParams, start = Number(params.get("cursor") ?? 0), end = start + scene.salesSize;
    asked.sales.push(params);
    if (start && scene.salesPart === "expired") return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
    if (scene.sales === "fail" || start && scene.salesPart === "fail") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    const all = scene.sales, sum = (pick: (row: SalesRow) => number) => all.reduce((total, row) => total + pick(row), 0), period = products[0]!.revenue.period;
    return route.fulfill({ json: { snapshot: "synthetic-sales", asOf: now, scope: "visible_products", period, sort: "work_priority", workSort: { sort: "work_priority", period }, productCount: known(all.length), coverage: "complete",
      totals: { ...products[0]!.revenue, asOf: now, unknownAmountCount: 0, missingCostSaleCount: 0, salesAmount: { currency: "KRW", amount: sum(row => row.revenue?.salesAmount?.amount ?? 0) }, cancelCount: sum(row => row.revenue?.cancelCount ?? 0), returnCount: sum(row => row.revenue?.returnCount ?? 0) },
      items: all.slice(start, end), hasMore: end < all.length, nextCursor: end < all.length ? String(start && scene.salesPart === "loop" ? start : end) : null } satisfies S["HomeProductSalesPage"] });
  });
  await page.route("**/v1/dashboard?*", route => { asked.dashboard++; return scene.shops === "fail" ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }) : route.fulfill({ json: { ...dashboard, connections: scene.shops } }); });
  return { scene, asked };
}
