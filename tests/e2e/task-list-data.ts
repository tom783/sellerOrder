import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { automatic, counts, dispatchApi, future, row as batch, sent, type Scene as DispatchScene } from "./dispatch-fixture.ts";
import { fixtureProductId, fixtureTaskSelection, homeSummary, problem } from "./fixtures.ts";
import { detailProduct, fixtureTasksOf, kst, longName, mandarin, now } from "./task-detail-data.ts";

type S = components["schemas"];
type Row = S["HomeTaskRow"];
type Badge = NonNullable<Row["badge"]>;
type Task = S["HomeTask"];
/** 확정 그림(02_상품 · 발주 요약 · PC, 13_업무 홈 · 많은 발주)과 같은 날의 합성 목록이다. 2026-12-24(목) 14:20. */
export { now };
const money = (amount: number | null) => amount === null ? null : { currency: "KRW" as const, amount };
const badge = (kind: Badge["kind"], patch: Partial<Badge> = {}): Badge => ({ kind, multipleKinds: false, deadline: null, ...patch });
const known = (value: number) => ({ value, state: "known" as const, asOf: now, stale: false });
/** 읽었지만 최근 값이 아닌 수(stale). 서버는 그 값을 확인한 때를 함께 준다. */
export const counted = (stale = false) => (value: number) => stale ? { ...known(value), asOf: kst(24, "13:50"), stale } : known(value);
const unknown = { value: null, state: "uncollected" as const, asOf: null, stale: true };
export const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
export const due = (kind: NonNullable<Badge["deadline"]>["kind"], day: number, time: string | null) => ({ kind, when: { precision: time ? "datetime" as const : "date" as const, date: `2026-12-${day}`, at: time ? kst(day, time) : null } });

/** 상품 줄. 같은 상품이 묶음마다 한 줄씩 있을 수 있어 id에 묶음도 넣는다. */
export const productRow = (index: number, displayName: string, group: Row["group"], amount: number | null, patch: Partial<Row> = {}): Row => ({ id: `row-${group}-${index}`, kind: "product", group, displayName, representativeProductId: fixtureProductId(index),
  productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: money(amount), badge: null, ...patch });
export const batchRow = (dispatch: NonNullable<Row["dispatch"]>, urgent = dispatch.group === "overdue"): Row => ({ id: `row-${dispatch.id}`, kind: "dispatch", group: "pending_dispatch", displayName: dispatch.supplierName, representativeProductId: null, productCount: 0,
  matchedProductName: null, taskCount: 1, urgent, sortRevenue: null, dispatch });
const connectionTarget = (index: number, optionText: string) => ({ kind: "listing_connection" as const, id: null, salesSourceId: "source-1", listingIdentity: { kind: "external_product_id" as const, externalProductId: `external-${index}`, productNameRaw: null, optionText } });

export const deadlineRow = productRow(1, mandarin, "shipping_deadline", 1248000, { urgent: true, badge: badge("tracking_check", { deadline: due("shipping", 24, "15:00") }) });
export const batches = [
  batch(id(1), "여수예시수산", "overdue", 4, { scheduledAt: kst(23, "16:00"), productPreview: { products: [{ productId: fixtureProductId(1), name: "여수 돌산 갓김치 2kg", orderCount: 4 }], remainingProductCount: 0, remainingOrderCount: 0 } }),
  batch(id(2), "나주예시농원", "today", 6, { productPreview: { products: [{ productId: fixtureProductId(3), name: "나주 신고배 선물세트 7.5kg", orderCount: 6 }], remainingProductCount: 0, remainingOrderCount: 0 } }),
  batch(id(3), "통영예시수산", "today", 3, { route: "manual", productPreview: { products: [{ productId: fixtureProductId(4), name: "통영 건멸치 1kg", orderCount: 3 }], remainingProductCount: 0, remainingOrderCount: 0 } }),
];
/** 12장. 앞의 세 장 뒤로 아홉 장이 접힌다. */
export const manyBatches = [
  batch(id(4), "동해예시수산", "overdue", 5, { scheduledAt: kst(22, "16:00"), daysOverdue: 2, productPreview: batches[0]!.productPreview }), batches[0]!,
  ...["강원예시식품", "경북예시과수", "고흥예시수산", "나주예시농원", "무안예시농산", "보성예시농원", "완도예시수산", "제주예시농원", "진도예시농산", "통영예시수산"].map((name, index) => batch(id(20 + index), name, "today", 9 - index % 3, { productPreview: batches[1]!.productPreview })),
];
export const soldOutRow = productRow(8, "성주 참외 가정용 2kg", "stock_claim", 864000, { urgent: true, badge: badge("out_of_stock") });
export const cancelRow = productRow(3, "해남 꿀고구마 3kg", "stock_claim", 729000, { urgent: true, badge: badge("cancel_block") });
export const lowStockRow = productRow(5, "나주 신고배 선물세트 7.5kg", "connection_inventory", 512000, { badge: badge("low_stock", { recommendedOrderQuantity: 24 }) });
export const unlinkedSaleRow: Row = { id: "row-unlinked", kind: "unlinked_sale", group: "connection_inventory", displayName: "청송 부사 사과 선물세트", representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null,
  taskId: "task-unlinked", processingAction: "mapping", optionName: "5kg", target: connectionTarget(1, "5kg"), badge: badge("connection_required") };
export const supplierNameRow: Row = { id: "row-no-time", kind: "supplier", group: "connection_inventory", displayName: "해남예시농산", representativeProductId: null, productCount: 2, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null,
  taskId: "task-no-time", processingAction: "supplier", target: { kind: "supplier", id: "supplier-9", salesSourceId: null, listingIdentity: null }, supplierTask: { taskKind: "dispatch_time_missing", supplierId: "supplier-9", supplierName: "해남예시농산", orderCount: 3, scheduledAt: null, earliestDeadline: null } };
/** 발송 기한을 넘기는 발주. 줄은 공급처 이름이고 발주서는 내일 이후에 있다. */
export const afterDueRow: Row = { id: "row-after-due", kind: "supplier", group: "shipping_deadline", displayName: "강원예시식품", representativeProductId: null, productCount: 1, matchedProductName: null, taskCount: 1, urgent: true, sortRevenue: null,
  taskId: "task-after-due", processingAction: "batch_confirmation", target: { kind: "batch", id: id(50), salesSourceId: null, listingIdentity: null },
  supplierTask: { taskKind: "dispatch_after_due", supplierId: "supplier-gangwon", supplierName: "강원예시식품", orderCount: 2, scheduledAt: kst(25, "09:00"), earliestDeadline: { precision: "date", date: "2026-12-24", at: null } } };
export const unlinkedClaimRow: Row = { id: "row-unlinked-claim", kind: "unlinked_claim", group: "stock_claim", displayName: "영동 포도 2kg", representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: true, sortRevenue: null, optionName: "2kg",
  listing: { salesSourceId: "source-1", listingIdentity: connectionTarget(2, "2kg").listingIdentity, productName: "영동 포도 2kg", optionName: "2kg" }, badge: badge("cancel_check") };
export const sharedRow: Row = { id: "row-shared", kind: "shared", group: "other", displayName: "제주 감귤", representativeProductId: fixtureProductId(5), productCount: 3, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: money(300000),
  taskId: "task-shared", processingAction: "template_input", target: { kind: "batch", id: id(70), salesSourceId: null, listingIdentity: null }, badge: badge("order_sheet_blank") };
export const otherRow = productRow(6, "공주 햇밤 1kg", "other", 0, { taskCount: 3, badge: badge("tracking_input", { multipleKinds: true }) });
export const longRow = productRow(7, longName, "other", 987654321, { taskCount: 12, badge: badge("supply_connection_removed", { multipleKinds: true }) });
export const allRows = [deadlineRow, ...batches.map(item => batchRow(item)), soldOutRow, cancelRow, lowStockRow, unlinkedSaleRow, supplierNameRow, sharedRow, otherRow];

/** 상세가 읽는 할 일. 첫 상품의 마감 하나뿐이다. */
const task = (key: string, index: number, patch: Partial<Task>): Task => ({ id: key, processingAction: "template_input", category: "발주·상품", urgent: false, relation: "product", state: "열림", target: { kind: "order_item", id: `order-${key}`, salesSourceId: null, listingIdentity: null },
  products: [{ productId: fixtureProductId(index), productName: mandarin, salesOptionId: `option-${index}`, optionName: "로얄과 / 3kg" }], dueAt: null, reason: "필수 입력 칸을 확인해 주세요.", affectedCount: 1, actions: [], ...patch });
export const tasks = {
  deadline: task("deadline", 1, { group: "shipping_deadline", category: "송장", processingAction: "tracking_input", urgent: true, state: "긴급", dueAt: kst(24, "15:00"), badgeKind: "tracking_check", deadline: due("shipping", 24, "15:00"), reason: "오늘 15:00까지 발송을 확인해 주세요" }),
  soldOut: (index = 1) => task("sold-out", index, { group: "stock_claim", processingAction: "supplier_resolution", urgent: true, state: "긴급", badgeKind: "out_of_stock", deadline: null, reason: "품절 상품의 발주를 확인해 주세요" }),
  returned: (index = 1) => task("returned", index, { group: "stock_claim", category: "클레임", processingAction: "claim_confirmation", dueAt: kst(26, "18:00"), badgeKind: "return_check", deadline: due("return_claim", 26, "18:00"), reason: "반품 요청을 확인해 주세요" }),
  lowStock: (index = 1) => task("low-stock", index, { group: "connection_inventory", processingAction: "inventory_low_stock", taskKind: "inventory_low_stock", recommendedOrderQuantity: null, target: { kind: "sale_option", id: `option-${index}`, salesSourceId: null, listingIdentity: null }, badgeKind: "low_stock", deadline: null, reason: "안전재고를 확인해 주세요" }),
  applyCheck: (index = 1) => task("apply-check", index, { group: "other", category: "송장", processingAction: "tracking_confirmation", dueAt: kst(26, "18:00"), badgeKind: "tracking_apply_check", deadline: due("shipping", 26, "18:00"), reason: "송장 반영을 확인해 주세요" }),
  blank: (index = 1) => task("blank", index, { group: "other", badgeKind: "order_sheet_blank", deadline: null, reason: "발주서의 빈칸을 채워 주세요" }),
};

export type ListScene = DispatchScene & { items: Row[]; tasks: unknown[]; unrelated: [number, number]; automatic: number; rowPageSize?: number;
  /** 홈의 목록·상세·발주 요약이 이 기준(snapshot)이면 만료로 답한다. "always"는 늘 만료다. */ expired?: string | "always"; /** 다음 답을 붙잡아 둔다. */ hold?: Promise<void>; status?: number; partial?: boolean; /** 할 일의 수가 최근 값이 아니다. */ stale?: boolean; unknownRow?: boolean; /** 상세가 읽는 할 일을 다 읽지 못했다. */ partialTasks?: boolean; legacySelection?: boolean; asOf?: string };
/** 서버처럼 걸러서 준다: 고른 칸 → 검색어 → 세 장 뒤로 둘 이상이면 접기(고른 발주서는 접지 않는다). */
export function rowsPage(scene: ListScene, params: URLSearchParams) {
  const filter = (params.get("filter") ?? "all") as "all" | "urgent" | "remaining_todos", query = params.get("q");
  const matched = scene.items.filter(item => (filter === "all" || item.urgent === (filter === "urgent")) && (!query || item.displayName.includes(query)));
  const mine = matched.filter(item => item.kind === "dispatch"), late = scene.partial || query ? [] : mine.slice(3).filter(item => item.dispatch!.id !== params.get("selectedBatchId")), folded = late.length >= 2 ? late : [];
  const hidden = params.get("expandDispatch") === "true" ? [] : folded, items: object[] = matched.filter(item => !hidden.includes(item));
  const total: Record<string, number> = {};
  for (const item of matched) total[item.group] = (total[item.group] ?? 0) + item.taskCount;
  if (scene.unknownRow) { items.push({ ...soldOutRow, id: "row-new", kind: "brand_new_kind", displayName: "아직 모르는 줄" }); total.stock_claim = (total.stock_claim ?? 0) + 1; }
  const at = folded.map(item => item.dispatch!.scheduledAt), known = counted(scene.stale);
  const offset = Number(params.get("cursor")?.match(/^row-page:(\d+)$/)?.[1] ?? 0);
  const end = offset + (scene.rowPageSize ?? items.length);
  const nextCursor = end < items.length ? `row-page:${end}` : null;
  return { view: "rows", snapshot: params.get("homeSnapshot"), asOf: scene.asOf ?? now, filter, coverage: scene.partial ? "partial" : "complete",
    items: items.slice(offset, end), hasMore: nextCursor !== null, nextCursor,
    total: scene.partial ? unknown : known(Object.values(total).reduce((sum, value) => sum + value, 0)), groupCounts: scene.partial ? null : Object.fromEntries(Object.entries(total).map(([group, value]) => [group, known(value)])),
    dispatchFold: scene.partial ? null : folded.length ? { foldedBatchCount: folded.length, overdueBatchCount: folded.filter(item => item.dispatch!.group === "overdue").length, earliestScheduledAt: at[0]!, sameScheduledAt: at.every(value => value === at[0]), hasUrgent: folded.some(item => item.urgent) }
      : { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null } };
}
/** 장면을 붙인다. 돌려준 객체를 고치면 다음 요청부터 바뀌고, asked에 요청이 쌓인다. */
export async function listApi(page: Page, patch: Partial<ListScene> = {}) {
  const base = await dispatchApi(page, { rows: [...sent.map((item, index) => ({ ...item, id: id(60 + index) })), ...batches, ...automatic, ...future.map((item, index) => ({ ...item, id: id(50 + index) }))], counts });
  const scene = Object.assign(base, { items: allRows, tasks: [tasks.deadline, tasks.soldOut(8)], unrelated: [1, 1], automatic: 112 } satisfies Partial<ListScene>, patch) as ListScene;
  const asked = { summary: 0, rows: [] as URLSearchParams[], tasks: 0, dispatches: 0 };
  const gone = (params: URLSearchParams) => scene.expired === "always" || scene.expired !== undefined && params.get("homeSnapshot") === scene.expired;
  const pending = () => { if (scene.counts.state !== "known") return scene.counts; const found = scene.items.flatMap(item => item.dispatch ? [item.dispatch] : []);
    return { ...counts, pendingBatchCount: found.length, pendingOrderCount: found.reduce((sum, item) => sum + item.includedOrderCount, 0), overdueBatchCount: found.filter(item => item.group === "overdue").length, sendButtonBatchCount: found.filter(item => item.route === "trade_link").length }; };
  let round = 0;
  await page.route("**/v1/home/summary", async route => {
    asked.summary++;
    if (scene.home) return route.fallback();
    const total = scene.partial ? null : scene.items.reduce((sum, item) => sum + item.taskCount, 0) + scene.unrelated[0] + scene.unrelated[1], urgent = scene.items.filter(item => item.urgent).reduce((sum, item) => sum + item.taskCount, 0) + scene.unrelated[0];
    const value = (count: number) => total === null ? unknown : counted(scene.stale)(count), left = (total ?? 0) - urgent;
    return route.fulfill({ json: { ...homeSummary, snapshot: scene.expired ? `${scene.snapshot}-${round++}` : scene.snapshot, asOf: scene.asOf ?? now, taskCheckState: scene.check ?? (scene.partial ? "failed" : "complete"), taskCoverage: scene.partial ? "partial" : "complete", dispatchCoverage: scene.counts.state === "known" ? "complete" : "partial",
      urgent: value(urgent), remainingTodos: value(left), unrelatedUrgent: value(scene.unrelated[0]), unrelatedRemaining: value(scene.unrelated[1]), remainingByCategory: { preparation: value(left), tracking: value(0), connection: value(0), claim: value(0) },
      automaticProductCount: value(scene.automatic), todoBreakdown: undefined, remainingTodoBreakdown: undefined, pendingDispatch: pending(), connectionSummary: { ...homeSummary.connectionSummary, asOf: scene.asOf ?? now } } });
  });
  await page.route("**/v1/home/tasks?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("view") === "rows") {
      asked.rows.push(params);
      const { hold } = scene; if (hold) await hold;
      if (gone(params)) return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
      if (scene.status) return route.fulfill({ status: scene.status, json: problem(scene.status === 400 ? "BAD_REQUEST" : "TEMPORARILY_UNAVAILABLE", scene.status, scene.status >= 500) }).catch(() => {});
      return route.fulfill({ json: rowsPage(scene, params) }).catch(() => {});
    }
    if (gone(params)) return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
    const scope = params.get("scope"), filter = params.get("filter") ?? "all";
    if (scope === "unrelated") {
      const link = (key: string, urgent: boolean): Task => ({ id: key, processingAction: "connection", category: "연결·실행기", urgent, relation: "unrelated", state: urgent ? "긴급" : "열림", target: { kind: "connection", id: `connection-${key}`, salesSourceId: null, listingIdentity: null }, products: [], dueAt: null, reason: "판매처 연결을 확인해 주세요", affectedCount: 1, actions: [] });
      const items = [...Array.from({ length: scene.unrelated[0] }, (_, index) => link(`u${index}`, true)), ...Array.from({ length: scene.unrelated[1] }, (_, index) => link(`r${index}`, false))].filter(item => filter === "all" || item.urgent === (filter === "urgent"));
      return route.fulfill({ json: { items, nextCursor: null, hasMore: false, asOf: scene.asOf ?? now, snapshot: params.get("homeSnapshot"), filter, scope, category: null, coverage: "complete", total: counted(scene.stale)(items.length) } });
    }
    if (scene.legacySelection && params.has("taskSelection")) return route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) });
    asked.tasks++;
    const productId = params.get("productId");
    const { items, taskSelection } = fixtureTaskSelection(params, productId === null ? scene.tasks : fixtureTasksOf(scene.tasks, productId));
    const waiting = taskSelection?.kind === "processing_target" && taskSelection.processingAction === "dispatch_time_missing" && taskSelection.target.kind === "supplier";
    if (waiting && scene.hold) await scene.hold;
    const supplierTask = waiting ? scene.items.find(row => row.supplierTask?.supplierId === taskSelection.target.id)?.supplierTask ?? null : undefined;
    const partial = scene.partialTasks || waiting && items.length > 0 && supplierTask === null;
    return route.fulfill({ json: { items, ...(productId !== null && { productId }), taskSelection, ...(waiting && { supplierTask: items.length ? supplierTask : null }),
      nextCursor: null, hasMore: false, asOf: scene.asOf ?? now, snapshot: params.get("homeSnapshot"), filter: "all", scope: "all", category: null,
      ...(partial ? { coverage: "partial", total: unknown } : { coverage: "complete", total: known(items.length) }) } });
  });
  await page.route("**/v1/home/dispatches?*", route => { asked.dispatches++;
    const params = new URL(route.request().url()).searchParams;
    if (gone(params)) return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
    if (scene.dispatches) return route.fallback();
    return route.fulfill({ json: { items: scene.rows, nextCursor: null, hasMore: false, asOf: scene.asOf ?? now, snapshot: params.get("homeSnapshot"), coverage: scene.counts.state === "known" ? "complete" : "partial", pendingDispatch: pending() } }); });
  await page.route("**/v1/products/*", route => {
    const found = scene.items.find(item => new URL(route.request().url()).pathname.endsWith(`/${item.representativeProductId}`));
    return found ? route.fulfill({ json: detailProduct({ id: found.representativeProductId!, name: found.displayName }, found.sortRevenue?.amount ?? null) }) : route.fallback();
  });
  return Object.assign(scene, { asked });
}
