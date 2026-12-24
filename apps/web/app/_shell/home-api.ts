import { z } from "zod";
import type { components } from "./api.generated.ts";
import { connectionSummarySchema, count, homeCoverage, observation, period, revenueSchema, type HomeFilter } from "./api.ts";

const category = z.enum(["발주·상품", "송장", "연결·실행기", "클레임"]);
const snapshot = { snapshot: z.string().min(1), asOf: z.iso.datetime() };
const page = { ...snapshot, nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), coverage: homeCoverage };
const validPage = (value: { hasMore: boolean; nextCursor: string | null }) => value.hasMore === (value.nextCursor !== null);
const pendingDispatch = z.object({ date: z.iso.date(), state: z.enum(["known", "uncollected"]), asOf: z.iso.datetime().nullable(),
  pendingBatchCount: count.nullable(), pendingOrderCount: count.nullable(), overdueBatchCount: count.nullable(),
  automaticBatchCount: count.nullable(), automaticOrderCount: count.nullable(), sentTodayOrderCount: count.nullable(),
  sendButtonBatchCount: count.nullable(), unknownRouteBatchCount: count.nullable(),
  failedSources: z.array(z.object({ sourceId: z.string().min(1), sourceName: z.string(), lastCollectedAt: z.iso.datetime().nullable() })).nullable(),
}).refine(value => [value.asOf, value.pendingBatchCount, value.pendingOrderCount, value.overdueBatchCount, value.automaticBatchCount,
  value.automaticOrderCount, value.sentTodayOrderCount, value.sendButtonBatchCount, value.unknownRouteBatchCount].every(field => (field !== null) === (value.state === "known")));
export const homeSummarySchema = z.object({ ...snapshot, taskCoverage: homeCoverage, dispatchCoverage: homeCoverage, taskCheckState: z.enum(["checking", "failed", "complete"]).optional(),
  urgent: observation, remainingTodos: observation, unrelatedUrgent: observation, unrelatedRemaining: observation,
  remainingByCategory: z.object({ preparation: observation, tracking: observation, connection: observation, claim: observation }),
  pendingDispatch, connectionSummary: connectionSummarySchema, automaticProductCount: observation.optional(),
}).refine(value => [value.urgent, value.remainingTodos, value.unrelatedUrgent, value.unrelatedRemaining, ...Object.values(value.remainingByCategory)]
  .every(count => (count.state === "known") === (value.taskCoverage === "complete")))
  .refine(value => (value.pendingDispatch.state === "known") === (value.dispatchCoverage === "complete"))
  .refine(value => value.remainingTodos.state !== "known" || Object.values(value.remainingByCategory).reduce((sum, count) => sum + count.value!, 0) === value.remainingTodos.value)
  .refine(value => value.connectionSummary.asOf === value.asOf)
  .refine(value => !value.taskCheckState || (value.taskCheckState === "complete") === (value.taskCoverage === "complete"))
  .refine(value => value.taskCoverage === "complete" || !value.automaticProductCount || value.automaticProductCount.state === "uncollected");
export type HomeSummary = z.infer<typeof homeSummarySchema>;
const taskProduct = z.object({ productId: z.string().min(1), productName: z.string().min(1), salesOptionId: z.string().nullable(), optionName: z.string().nullable() });
const target = z.object({ kind: z.enum(["listing_connection", "order_item", "claim", "batch", "connection", "device", "intake", "job", "ai_task", "fulfillment", "product", "sale_option"]),
  id: z.string().min(1).nullable(), salesSourceId: z.string().min(1).nullable(),
  scope: z.discriminatedUnion("kind", [z.object({ kind: z.literal("read"), readKind: z.enum(["order.collect", "claim.read", "product.list"]) }), z.object({ kind: z.literal("job"), jobKind: z.enum(["order.collect", "order.ack", "shipment.write", "shipment.update", "claim.read", "product.list", "supplier.upload", "supplier.tracking"]) })]).optional(),
  listingIdentity: z.object({ kind: z.enum(["external_product_id", "product_name"]), externalProductId: z.string().nullable(), productNameRaw: z.string().nullable(), optionText: z.string() }).nullable(),
}).refine(value => !value.scope || value.kind === "connection").refine(value => value.kind === "listing_connection" ? value.id === null && value.salesSourceId !== null && value.listingIdentity !== null : value.id !== null && value.salesSourceId === null && value.listingIdentity === null);
const taskGroup = z.enum(["shipping_deadline", "pending_dispatch", "stock_claim", "connection_inventory", "other"]);
const taskKind = z.enum(["order_preparation", "inventory_out_of_stock", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"]);
export const homeTaskSchema = z.object({ id: z.string().min(1), processingAction: z.string().min(1), target, category, urgent: z.boolean(),
  group: taskGroup.optional(),
  taskKind: taskKind.optional(),
  stockCauses: z.array(z.enum(["own", "trading_partner"])).min(1).optional(), recommendedOrderQuantity: z.number().int().min(1).nullable().optional(),
  relation: z.enum(["product", "unlinked_sale", "unrelated"]), products: z.array(taskProduct), state: z.enum(["열림", "긴급", "담당중", "미룸"]),
  dueAt: z.iso.datetime().nullable(), reason: z.string().min(1), affectedCount: count, actions: z.array(z.string()),
}).refine(value => (value.relation === "product") === (value.products.length > 0))
  .refine(value => value.relation !== "unrelated" || value.category === "연결·실행기" && ["connection", "device"].includes(value.target.kind))
  .refine(value => value.relation !== "unrelated" || value.group === undefined)
  .refine(value => !value.taskKind || value.category === "발주·상품" && value.relation === "product" && value.group !== undefined && (["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].includes(value.taskKind) || !value.urgent && value.dueAt === null))
  .refine(value => !value.taskKind || (value.taskKind === "order_preparation" ? value.target.kind === "product" : value.target.kind === "sale_option"))
  .refine(value => !value.taskKind || ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].includes(value.taskKind) || value.group === (value.taskKind === "inventory_out_of_stock" ? "stock_claim" : "connection_inventory"))
  .refine(value => !["order_preparation", "inventory_reconfirmation"].includes(value.taskKind ?? "") || value.state === "열림")
  .refine(value => value.taskKind !== "inventory_out_of_stock" || !!value.stockCauses && new Set(value.stockCauses).size === value.stockCauses.length)
  .refine(value => value.taskKind !== "inventory_low_stock" || value.recommendedOrderQuantity !== undefined)
  .refine(value => value.taskKind !== "supplier_item_name_missing" || value.dueAt !== null && value.group === (value.urgent ? "shipping_deadline" : "connection_inventory"))
  .refine(value => value.relation !== "unlinked_sale" || value.target.kind === "listing_connection")
  .refine(value => !["listing_connection", "intake"].includes(value.target.kind) || value.category === "발주·상품")
  .refine(value => !["connection", "device"].includes(value.target.kind) || value.category === "연결·실행기")
  .refine(value => value.target.kind !== "claim" || value.category === "클레임")
  .refine(value => new Set(value.products.map(row => JSON.stringify([row.productId, row.salesOptionId]))).size === value.products.length);
const unknownTask = z.object({ id: z.string().min(1), group: z.string().min(1).optional(), taskKind: z.string().min(1).optional() })
  .refine(value => value.group !== undefined && !taskGroup.safeParse(value.group).success || value.taskKind !== undefined && !taskKind.safeParse(value.taskKind).success)
  .transform(value => ({ id: value.id, unsupported: true as const }));
const pageTask = z.union([homeTaskSchema.transform(value => ({ ...value, unsupported: false as const })), unknownTask]);
export const homeTaskPageSchema = z.object({ ...page, items: z.array(pageTask).max(100), filter: z.enum(["all", "urgent", "remaining_todos"]), scope: z.enum(["all", "unrelated"]), category: category.nullable(), total: observation })
  .refine(validPage).refine(value => (value.coverage === "complete") === (value.total.state === "known"))
  .refine(value => value.items.every(row => row.unsupported || (value.filter === "all" || row.urgent === (value.filter === "urgent")) && (value.scope !== "unrelated" || row.relation === "unrelated") && (!value.category || row.category === value.category)));
const dispatchRow = z.object({ id: z.string().min(1), supplierId: z.string().min(1), supplierName: z.string().min(1), scheduledAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime().nullable(), mode: z.enum(["review", "automatic"]).nullable(), route: z.enum(["trade_link", "manual", "unknown"]), fileReceived: z.boolean().nullable(),
  daysOverdue: count.nullable(), group: z.enum(["overdue", "today", "automatic", "future", "sent_today", "unknown_route"]), includedOrderCount: count.min(1),
  productPreview: z.object({ products: z.array(z.object({ productId: z.string().min(1), name: z.string().min(1), orderCount: count.min(1) })).min(1).max(3), remainingProductCount: count, remainingOrderCount: count }).nullable(),
}).refine(value => (value.group === "overdue" || value.group === "today") === (value.productPreview !== null));
export const homeDispatchPageSchema = z.object({ ...page, pendingDispatch, items: z.array(dispatchRow).max(100) }).refine(validPage)
  .refine(value => (value.pendingDispatch.state === "known") === (value.coverage === "complete"));
export const homeProductSalesPageSchema = z.object({ ...page, scope: z.literal("visible_products"), sort: z.enum(["urgent_first", "registered", "work_priority"]), period, productCount: observation, totals: revenueSchema.nullable(),
  workSort: z.object({ sort: z.literal("work_priority"), period }).optional(),
  items: z.array(z.object({ productId: z.string().min(1), productName: z.string(), coverage: homeCoverage, revenue: revenueSchema.nullable(),
    workSortRevenue: revenueSchema.optional(), lastCheckedAt: z.iso.datetime().nullable(),
  }).refine(value => (value.coverage === "uncollected") === (value.revenue === null)).transform(value => ({ ...value, id: value.productId }))).max(100),
}).refine(validPage).refine(value => (value.coverage === "uncollected") === (value.totals === null))
  .refine(value => [value.totals, ...value.items.map(row => row.revenue)].every(revenue => !revenue || (JSON.stringify(revenue.period) === JSON.stringify(value.period) && revenue.asOf === value.asOf)));

export const homeFilters: { value: HomeFilter; label: string }[] = [
  { value: "urgent", label: "먼저 확인할 일" }, { value: "today_dispatch", label: "보낼 발주" }, { value: "remaining_todos", label: "남은 할 일" },
];
export function homeMetrics(data: HomeSummary) {
  const metric = (value: components["schemas"]["CountObservation"]) => ({ value: value.value, status: value.state, asOf: value.stale || value.asOf !== data.asOf ? value.asOf : null, stale: value.stale });
  const breakdown = Object.entries(data.remainingByCategory).flatMap(([key, value]) => value.state === "known" && value.value! > 0 ? [`${{ preparation: "발주·상품", tracking: "송장", connection: "연결·실행기", claim: "클레임" }[key]} ${value.value}`] : []).join(" · ");
  const dispatch = data.pendingDispatch;
  return [ { ...metric(data.urgent), note: undefined },
    { value: dispatch.pendingBatchCount, status: dispatch.state, asOf: dispatch.asOf, stale: dispatch.state !== "known", note: dispatch.state === "known" ? `주문 ${dispatch.pendingOrderCount}건` : undefined },
    { ...metric(data.remainingTodos), note: breakdown || undefined } ].map((value, index) => ({ ...value, label: index === 1 ? "보낼 발주" : homeFilters[index]!.label, unit: index === 1 ? "장" : "건" }));
}
// Generated DTOs remain the wire source; the browser validates its consumed projection.
export const projectHomeSummary = (value: components["schemas"]["HomeSummary"]): HomeSummary => homeSummarySchema.parse(value);
export const sameHomeSnapshot = (a: { snapshot: string; asOf: string }, b: { snapshot: string; asOf: string }) => a.snapshot === b.snapshot && a.asOf === b.asOf;

// R310: 이름은 현재 표시값이며 스냅샷의 판매처 ID·판정·수집 시각만 비교한다.
export function samePendingDispatch(a: HomeSummary["pendingDispatch"], b: HomeSummary["pendingDispatch"]) {
  const stable = (value: HomeSummary["pendingDispatch"]) => ({ ...value, failedSources: value.failedSources?.map(source => ({ sourceId: source.sourceId, lastCollectedAt: source.lastCollectedAt })) ?? null });
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}
