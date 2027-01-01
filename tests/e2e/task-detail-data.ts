import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../apps/web/app/_shell/trade-api.generated.ts";
import { fixtureProductId, fixtureTaskSelection, fixtureApi, homeSummary, problem, products } from "./fixtures.ts";

type S = components["schemas"];
type Task = S["HomeTask"];
/** 합성 자료의 지금: 2026-12-24(목) 14:20. 확정 그림과 같은 날이다. */
export const now = "2026-12-24T05:20:00Z";
export const kst = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00+09:00`).toISOString();
const retimed = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(homeSummary.asOf, now).replaceAll(homeSummary.pendingDispatch.date, "2026-12-24")) as T;
export const summary = retimed(homeSummary);
export const mandarin = "[제주직송] 하우스 고당도 감귤 3kg 로얄과 선물세트";
export const longName = "[당일수확·산지직송] 해남 황토밭에서 키운 못난이 꿀고구마 한입 크기 가정용 실속 꾸러미 10kg 한 상자 (베니하루카 품종, 크기 섞음)";
// 사진 자리를 확인하는 합성 그림. 실제 상품 사진이 아니다.
const photo = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88"><rect width="88" height="88" fill="#f6c667"/><circle cx="44" cy="48" r="26" fill="#ee8a1d"/><path d="M44 22c4-8 12-8 16-6-2 6-8 10-16 6Z" fill="#3f8f4f"/></svg>')}`;
const money = (amount: number) => ({ currency: "KRW" as const, amount });
export const detailProduct = (patch: Partial<(typeof products)[number]> = {}, amount: number | null = 1248000) => ({ ...products[0]!, name: mandarin, thumbnailUrl: photo as string | null, optionCount: 1,
  nextDispatch: { state: "scheduled" as "scheduled" | "none" | "unknown", at: kst(24, "16:00") as string | null, asOf: now }, ...patch,
  revenue: { ...products[0]!.revenue, salesAmount: amount === null ? null : money(amount), unknownAmountCount: 0 } });

export const task = (id: string, patch: Partial<Task>): Task => ({ id, processingAction: "template_input", category: "발주·상품", urgent: false, relation: "product", state: "열림",
  target: { kind: "order_item", id: `order-${id}`, salesSourceId: null, listingIdentity: null },
  products: [{ productId: fixtureProductId(1), productName: mandarin, salesOptionId: "option-1", optionName: "로얄과 / 3kg" }],
  dueAt: null, reason: "필수 입력 칸을 확인해 주세요.", affectedCount: 1, actions: [], ...patch });
/** 발송 마감 상세로 여는 할 일. 제 상세가 따로 있는 종류(taskKind, 송장, 클레임)가 아닌 발송 마감 묶음이다. */
export const shipping = task("shipping", { group: "shipping_deadline", urgent: true, state: "긴급", dueAt: kst(24, "15:00") });
/** 송장 확인과 송장 반영 확인. 발송 마감 묶음에 있어도 제 종류로 연다. */
export const tracking = task("tracking", { group: "shipping_deadline", category: "송장", processingAction: "tracking_input", urgent: true, state: "긴급", dueAt: kst(24, "15:00"), reason: "송장을 확인해 주세요." });
export const trackingSent = task("tracking-sent", { ...tracking, id: "tracking-sent", processingAction: "tracking_confirmation", reason: "송장 반영을 확인해 주세요." });
/** 공급사 품절. 계약에 taskKind가 없다. */
export const soldOut = task("sold-out", { group: "stock_claim", processingAction: "supplier_resolution", urgent: true, state: "긴급", dueAt: kst(24, "15:00"), reason: "품절 상품의 발주를 확인해 주세요." });
export const lowStock = task("low-stock", { group: "connection_inventory", taskKind: "inventory_low_stock", category: "발주·상품", processingAction: "inventory",
  target: { kind: "sale_option", id: "option-1", salesSourceId: null, listingIdentity: null }, recommendedOrderQuantity: 24, reason: "안전재고 부족" });
export const claim = task("claim", { group: "stock_claim", category: "클레임", processingAction: "claim_confirmation", urgent: true, state: "긴급", dueAt: kst(24, "17:30"), reason: "취소 요청을 확인해 주세요" });
export const returned = task("returned", { group: "stock_claim", category: "클레임", processingAction: "claim_confirmation", dueAt: kst(26, "18:00"), reason: "반품 요청을 확인해 주세요" });
export const nameMissing = task("name-missing", { group: "shipping_deadline", taskKind: "supplier_item_name_missing", category: "발주·상품", processingAction: "mapping", urgent: true, state: "긴급",
  target: { kind: "sale_option", id: "option-1", salesSourceId: null, listingIdentity: null }, dueAt: kst(24, "16:00"), reason: "공급처 품목명을 확인해 주세요." });
export const others = task("other-product", { group: "stock_claim", category: "클레임", products: [{ productId: fixtureProductId(9), productName: "다른 상품", salesOptionId: null, optionName: null }] });

export const inventory = { optionId: "option-1", managementState: "active", quantity: 6, safetyStock: 10, targetStock: 30, manualOutOfStock: false, stockStatus: "low_stock",
  recommendation: { quantity: 24, currentStock: 6, safetyStock: 10, targetStock: 30, effectiveTarget: 30, pendingInbound: 0 }, revision: 1 } satisfies trade["schemas"]["OptionInventory"];

const groupOrder = ["shipping_deadline", "stock_claim", "connection_inventory", "other"];
/** 가운데 목록. 장면의 할 일을 묶음마다 한 줄로 모으고 다른 상품을 한 줄 더 둔다. */
function rowsPage(tasks: { group?: string; urgent?: boolean }[], name: string, asOf: string, partial: boolean) {
  const known = (value: number) => ({ value, state: "known" as const, asOf, stale: false });
  const row = (id: string, group: string, displayName: string, representativeProductId: string, taskCount: number, urgent: boolean) =>
    ({ id, kind: "product", group, displayName, representativeProductId, productCount: 1, matchedProductName: null, taskCount, urgent, sortRevenue: null });
  const items = groupOrder.flatMap(group => {
    const mine = tasks.filter(task => (task.group ?? "other") === group);
    return [...mine.length ? [row(`row-${group}`, group, name, fixtureProductId(1), mine.length, mine.some(task => task.urgent))] : [], ...group === "other" ? [row("row-another", group, "성주 참외 가정용 2kg", fixtureProductId(9), 1, false)] : []];
  });
  const counts = Object.fromEntries(groupOrder.map(group => [group, items.filter(item => item.group === group).reduce((sum, item) => sum + item.taskCount, 0)]).filter(([, count]) => count).map(([group, count]) => [group, known(count as number)]));
  return { view: "rows", snapshot: summary.snapshot, asOf, filter: "all", coverage: partial ? "partial" : "complete", items, hasMore: false, nextCursor: null, dispatchFold: null,
    total: partial ? { value: null, state: "uncollected", asOf: null, stale: true } : known(items.length), groupCounts: partial ? null : counts };
}

export type Scene = { /** 가운데 목록에 "다시 확인하기"가 보이는 때. */ partialList?: boolean; tasks?: unknown[]; product?: object | null; inventory?: object | null; /** 지금 서버처럼 재고를 읽는 길이 없다. */ noInventory?: boolean; coverage?: S["HomeTaskPage"]["coverage"]; failed?: boolean; pageSize?: number; scoped?: boolean };
export function fixtureTasksOf(tasks: unknown[], productId: string) {
  return (tasks as Task[]).filter(task => task.relation === "product" && task.group !== "pending_dispatch" && task.target?.kind !== "supplier"
    && task.products?.some(product => product.productId === productId));
}
/** 장면을 붙인다. 돌려준 객체를 고치면 다음 요청부터 바뀐다. */
export async function detailApi(page: Page, scene: Scene) {
  await page.clock.setFixedTime(now);
  await fixtureApi(page);
  const live = { asOf: now, snapshot: summary.snapshot, ...scene };
  const requests: string[] = [], productQueries: URLSearchParams[] = [], selectionQueries: URLSearchParams[] = [];
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...JSON.parse(JSON.stringify(summary).replaceAll(now, live.asOf)), snapshot: live.snapshot } }));
  await page.route(`**/v1/products/${fixtureProductId(1)}*`, route => route.fulfill(live.product === null ? { status: 503, json: problem("UNAVAILABLE", 503, true) } : { json: live.product ?? detailProduct() }));
  await page.route("**/v1/sales-options/*/inventory", route => { requests.push(new URL(route.request().url()).pathname); return route.fulfill(live.inventory === null ? live.noInventory ? { status: 404, json: problem("NOT_FOUND", 404, false) } : { status: 503, json: problem("UNAVAILABLE", 503, true) } : { json: live.inventory ?? inventory }); });
  await page.route("**/v1/home/tasks?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("view") === "rows") {
      const rows = (live.tasks ?? []) as { group?: string; urgent?: boolean }[];
      return route.fulfill({ json: { ...rowsPage(rows, (live.product as { name?: string } | null | undefined)?.name ?? mandarin, live.asOf, live.partialList ?? false), snapshot: live.snapshot } });
    }
    if (params.has("filter") || params.get("scope") === "unrelated") return route.fallback();
    const productId = params.get("productId");
    if (productId !== null) {
      productQueries.push(params);
      if (live.scoped === false) return route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400, false) });
    } else if (params.has("taskSelection")) selectionQueries.push(params);
    else requests.push(`tasks${params.has("cursor") ? ` ${params.get("cursor")}` : ""}`);
    if (live.failed) return route.fulfill({ status: 503, json: problem("UNAVAILABLE", 503, true) });
    const { items: rows, taskSelection } = fixtureTaskSelection(params, productId === null ? live.tasks ?? [] : fixtureTasksOf(live.tasks ?? [], productId));
    const coverage = live.coverage ?? "complete", size = live.pageSize ?? 100, start = Number(params.get("cursor") ?? 0), more = start + size < rows.length;
    return route.fulfill({ json: { items: rows.slice(start, start + size), nextCursor: more ? String(start + size) : null, hasMore: more, asOf: live.asOf, snapshot: live.snapshot, filter: "all", scope: "all", category: null, coverage, taskSelection, ...(productId !== null && { productId }),
      total: coverage === "complete" ? { value: rows.length, state: "known", asOf: live.asOf, stale: false } : { value: null, state: "uncollected", asOf: null, stale: true } } });
  });
  return Object.assign(live, { requests, productQueries, selectionQueries });
}
