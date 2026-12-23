import { z } from "zod";
import type { components } from "./api.generated.ts";
import { connectionSummarySchema, count, kstDay, homeCoverage, observation, period, revenueSchema, today, type HomeFilter } from "./api.ts";

const category = z.enum(["발주·상품", "송장", "연결·실행기", "클레임"]);
const snapshot = { snapshot: z.string().min(1), asOf: z.iso.datetime() };
const page = { ...snapshot, nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), coverage: homeCoverage };
const validPage = (value: { hasMore: boolean; nextCursor: string | null }) => value.hasMore === (value.nextCursor !== null);
export const homeSummarySchema = z.object({ ...snapshot, taskCoverage: homeCoverage, dispatchCoverage: homeCoverage, taskCheckState: z.enum(["checking", "failed", "complete"]).optional(),
  urgent: observation, remainingTodos: observation, unrelatedUrgent: observation, unrelatedRemaining: observation,
  remainingByCategory: z.object({ preparation: observation, tracking: observation, connection: observation, claim: observation }),
  todayDispatch: today, connectionSummary: connectionSummarySchema, automaticProductCount: observation.optional(),
}).refine(value => [value.urgent, value.remainingTodos, value.unrelatedUrgent, value.unrelatedRemaining, ...Object.values(value.remainingByCategory)]
  .every(count => (count.state === "known") === (value.taskCoverage === "complete")))
  .refine(value => (value.todayDispatch.state === "known") === (value.dispatchCoverage === "complete"))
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
export const homeTaskSchema = z.object({ id: z.string().min(1), processingAction: z.string().min(1), target, category, urgent: z.boolean(),
  group: z.enum(["shipping_deadline", "stock_claim", "connection_inventory", "other"]).optional(),
  taskKind: z.enum(["order_preparation", "inventory_out_of_stock", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed"]).optional(),
  stockCauses: z.array(z.enum(["own", "trading_partner"])).min(1).optional(), recommendedOrderQuantity: z.number().int().min(1).nullable().optional(),
  relation: z.enum(["product", "unlinked_sale", "unrelated"]), products: z.array(taskProduct), state: z.enum(["열림", "긴급", "담당중", "미룸"]),
  dueAt: z.iso.datetime().nullable(), reason: z.string().min(1), affectedCount: count, actions: z.array(z.string()),
}).refine(value => (value.relation === "product") === (value.products.length > 0))
  .refine(value => value.relation !== "unrelated" || value.category === "연결·실행기" && ["connection", "device"].includes(value.target.kind))
  .refine(value => value.relation !== "unrelated" || value.group === undefined)
  .refine(value => !value.taskKind || value.category === "발주·상품" && value.relation === "product" && value.group !== undefined && (["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed"].includes(value.taskKind) || !value.urgent && value.dueAt === null))
  .refine(value => !value.taskKind || (value.taskKind === "order_preparation" ? value.target.kind === "product" : value.target.kind === "sale_option"))
  .refine(value => !value.taskKind || ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed"].includes(value.taskKind) || value.group === (value.taskKind === "inventory_out_of_stock" ? "stock_claim" : "connection_inventory"))
  .refine(value => !["order_preparation", "inventory_reconfirmation"].includes(value.taskKind ?? "") || value.state === "열림")
  .refine(value => value.taskKind !== "inventory_out_of_stock" || !!value.stockCauses && new Set(value.stockCauses).size === value.stockCauses.length)
  .refine(value => value.taskKind !== "inventory_low_stock" || value.recommendedOrderQuantity !== undefined)
  .refine(value => value.taskKind !== "supplier_item_name_missing" || value.dueAt !== null && value.group === (value.urgent ? "shipping_deadline" : "connection_inventory"))
  .refine(value => value.relation !== "unlinked_sale" || value.target.kind === "listing_connection")
  .refine(value => !["listing_connection", "intake"].includes(value.target.kind) || value.category === "발주·상품")
  .refine(value => !["connection", "device"].includes(value.target.kind) || value.category === "연결·실행기")
  .refine(value => value.target.kind !== "claim" || value.category === "클레임")
  .refine(value => new Set(value.products.map(row => JSON.stringify([row.productId, row.salesOptionId]))).size === value.products.length);
export const homeTaskPageSchema = z.object({ ...page, items: z.array(homeTaskSchema).max(100), filter: z.enum(["all", "urgent", "remaining_todos"]), scope: z.enum(["all", "unrelated"]), category: category.nullable(), total: observation })
  .refine(validPage).refine(value => (value.coverage === "complete") === (value.total.state === "known"))
  .refine(value => value.items.every(row => (value.filter === "all" || row.urgent === (value.filter === "urgent")) && (value.scope !== "unrelated" || row.relation === "unrelated") && (!value.category || row.category === value.category)));
const batch = z.object({ id: z.string().min(1), supplierName: z.string(), state: z.string(), scheduledAt: z.iso.datetime(), includedCount: count, excludedCount: count,
  lines: z.array(z.object({ orderItemId: z.string(), productId: z.string().nullable(), productName: z.string(), optionName: z.string(), quantity: count, included: z.boolean() })) });
export const homeDispatchPageSchema = z.object({ ...page, total: observation, todayDispatch: today,
  items: z.array(z.object({ batch, includedOrderCount: count, deliveryState: z.enum(["to_send", "sent"]) }).transform(value => ({ ...value, id: value.batch.id }))).max(100),
}).refine(validPage).refine(value => [value.total.state, value.todayDispatch.state].every(state => (state === "known") === (value.coverage === "complete")));
export const homeProductSalesPageSchema = z.object({ ...page, scope: z.literal("visible_products"), sort: z.enum(["urgent_first", "registered", "work_priority"]), period, productCount: observation, totals: revenueSchema.nullable(),
  workSort: z.object({ sort: z.literal("work_priority"), period }).optional(),
  items: z.array(z.object({ productId: z.string().min(1), productName: z.string(), coverage: homeCoverage, revenue: revenueSchema.nullable(),
    workSortRevenue: revenueSchema.optional(), lastCheckedAt: z.iso.datetime().nullable(),
  }).refine(value => (value.coverage === "uncollected") === (value.revenue === null)).transform(value => ({ ...value, id: value.productId }))).max(100),
}).refine(validPage).refine(value => (value.coverage === "uncollected") === (value.totals === null))
  .refine(value => [value.totals, ...value.items.map(row => row.revenue)].every(revenue => !revenue || (JSON.stringify(revenue.period) === JSON.stringify(value.period) && revenue.asOf === value.asOf)));

export const homeFilters: { value: HomeFilter; label: string }[] = [
  { value: "urgent", label: "먼저 확인할 일" }, { value: "today_dispatch", label: "오늘 발주" }, { value: "remaining_todos", label: "남은 할 일" },
];
export function homeMetrics(data: HomeSummary) {
  const metric = (value: components["schemas"]["CountObservation"]) => ({ value: value.value, status: value.state, asOf: value.stale || value.asOf !== data.asOf ? value.asOf : null, stale: value.stale });
  const breakdown = Object.entries(data.remainingByCategory).flatMap(([key, value]) => value.state === "known" && value.value! > 0 ? [`${{ preparation: "발주·상품", tracking: "송장", connection: "연결·실행기", claim: "클레임" }[key]} ${value.value}`] : []).join(" · ");
  const oldDate = data.todayDispatch.date !== kstDay(data.asOf) || (data.todayDispatch.asOf !== null && kstDay(data.todayDispatch.asOf) !== data.todayDispatch.date);
  return [ { ...metric(data.urgent), note: undefined },
    { ...metric({ ...data.todayDispatch, value: data.todayDispatch.total }), note: data.todayDispatch.state === "known" ? `보낼 ${data.todayDispatch.toSend} · 보냄 ${data.todayDispatch.sent} · ${data.todayDispatch.date} 기준` : undefined },
    { ...metric(data.remainingTodos), note: breakdown || undefined } ].map((value, index) => ({ ...value, label: index === 1 && oldDate ? "발주 (이전 기준)" : homeFilters[index]!.label, unit: "건" }));
}
// Generated DTOs remain the wire source; the browser validates its consumed projection.
export const projectHomeSummary = (value: components["schemas"]["HomeSummary"]): HomeSummary => homeSummarySchema.parse(value);
export const sameHomeSnapshot = (a: { snapshot: string; asOf: string }, b: { snapshot: string; asOf: string }) => a.snapshot === b.snapshot && a.asOf === b.asOf;
