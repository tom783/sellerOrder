import { z } from "zod";
import type { components } from "./api.generated.ts";
import { connectionSummarySchema, count, homeCoverage, observation, period, revenueSchema, type HomeFilter } from "./api.ts";
import { excludedOrdersSchema } from "./home/dispatch-excluded.ts";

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
const todoBreakdown = z.object({ product: observation, dispatch: observation, connection: observation });
export const homeSummarySchema = z.object({ ...snapshot, taskCoverage: homeCoverage, dispatchCoverage: homeCoverage, taskCheckState: z.enum(["checking", "failed", "complete"]).optional(),
  urgent: observation, remainingTodos: observation, unrelatedUrgent: observation, unrelatedRemaining: observation,
  remainingByCategory: z.object({ preparation: observation, tracking: observation, connection: observation, claim: observation }),
  pendingDispatch, connectionSummary: connectionSummarySchema, automaticProductCount: observation.optional(), todoBreakdown: todoBreakdown.optional(), remainingTodoBreakdown: todoBreakdown.optional(),
}).refine(value => [value.urgent, value.remainingTodos, value.unrelatedUrgent, value.unrelatedRemaining, ...Object.values(value.remainingByCategory)]
  .every(count => (count.state === "known") === (value.taskCoverage === "complete")))
  .refine(value => (value.pendingDispatch.state === "known") === (value.dispatchCoverage === "complete"))
  .refine(value => value.remainingTodos.state !== "known" || Object.values(value.remainingByCategory).reduce((sum, count) => sum + count.value!, 0) === value.remainingTodos.value)
  .refine(value => value.connectionSummary.asOf === value.asOf)
  .refine(value => !value.taskCheckState || (value.taskCheckState === "complete") === (value.taskCoverage === "complete"))
  .refine(value => [value.todoBreakdown, value.remainingTodoBreakdown].every(breakdown => !breakdown || Object.values(breakdown).every(count => (count.state === "known") === (value.taskCoverage === "complete"))))
  .refine(value => value.taskCoverage !== "complete" || !value.todoBreakdown || Object.values(value.todoBreakdown).reduce((sum, count) => sum + count.value!, 0) === value.urgent.value! + value.remainingTodos.value!)
  .refine(value => value.taskCoverage !== "complete" || !value.remainingTodoBreakdown || Object.values(value.remainingTodoBreakdown).reduce((sum, count) => sum + count.value!, 0) === value.remainingTodos.value)
  .refine(value => !value.todoBreakdown || value.taskCoverage !== "complete" || value.pendingDispatch.state !== "known" || value.todoBreakdown.dispatch.value === value.pendingDispatch.pendingBatchCount)
  .refine(value => value.taskCoverage === "complete" || !value.automaticProductCount || value.automaticProductCount.state === "uncollected");
export type HomeSummary = z.infer<typeof homeSummarySchema>;
const taskProduct = z.object({ productId: z.string().min(1), productName: z.string().min(1), salesOptionId: z.string().nullable(), optionName: z.string().nullable(),
  /** 이 할 일에 든 그 상품의 주문 수. 옛 서버는 주지 않고 null은 모르는 것이다. */
  orderCount: count.nullable().optional().catch(null) });
export const listingIdentity = z.object({ kind: z.enum(["external_product_id", "product_name"]), externalProductId: z.string().nullable(), productNameRaw: z.string().nullable(), optionText: z.string() });
const targetKind = z.enum(["listing_connection", "order_item", "claim", "batch", "connection", "device", "intake", "job", "ai_task", "fulfillment", "product", "sale_option", "supplier"]);
const target = z.object({ kind: targetKind,
  id: z.string().min(1).nullable(), salesSourceId: z.string().min(1).nullable(),
  scope: z.discriminatedUnion("kind", [z.object({ kind: z.literal("read"), readKind: z.enum(["order.collect", "claim.read", "product.list"]) }), z.object({ kind: z.literal("job"), jobKind: z.enum(["order.collect", "order.ack", "shipment.write", "shipment.update", "claim.read", "product.list", "supplier.upload", "supplier.tracking"]) })]).optional(),
  listingIdentity: listingIdentity.nullable(),
}).refine(value => !value.scope || value.kind === "connection").refine(value => value.kind === "listing_connection" ? value.id === null && value.salesSourceId !== null && value.listingIdentity !== null : value.id !== null && value.salesSourceId === null && value.listingIdentity === null);
export type HomeTaskTarget = z.infer<typeof target>;
export { target as taskTargetSchema };
const taskGroup = z.enum(["shipping_deadline", "pending_dispatch", "stock_claim", "connection_inventory", "other"]);
const taskKind = z.enum(["order_preparation", "inventory_out_of_stock", "inventory_low_stock", "inventory_discrepancy", "inventory_reconfirmation", "mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation",
  "dispatch_after_due", "dispatch_time_missing", "self_ship_tracking_required"]);
const taskRelation = z.enum(["product", "unlinked_sale", "unrelated", "unlinked_claim"]);
const dispatchDeadline = z.object({ precision: z.enum(["date", "datetime"]), date: z.iso.date(), at: z.iso.datetime().nullable() })
  .refine(value => value.precision === "date" ? value.at === null : value.at !== null);
/** SERVICE_SPEC "줄의 배지" 표의 순서. 급함과 기한이 같으면 앞의 것을 고른다. 이름은 home/task-format.ts에 있다. */
export const badgeKinds = ["out_of_stock", "cancel_block", "cancel_check", "return_check", "exchange_check", "connection_required", "connection_check",
  "missing_supplier", "missing_order_time", "missing_item_name", "missing_sku", "supply_connection_removed", "supply_product_changed", "low_stock",
  "stock_discrepancy", "stock_check", "tracking_check", "tracking_input", "tracking_apply_check", "order_sheet_blank", "supplier_no_response"] as const satisfies readonly components["schemas"]["HomeTaskBadgeKind"][];
export type BadgeKind = typeof badgeKinds[number];
const taskDeadline = z.object({ kind: z.enum(["shipping", "dispatch_schedule", "cancel_claim", "return_claim", "exchange_claim"]), when: dispatchDeadline });
export type TaskDeadline = z.infer<typeof taskDeadline>;
const listing = z.object({ salesSourceId: z.string().min(1), listingIdentity, productName: z.string(), optionName: z.string() });
/**
 * T277-227이 더한 선택 필드. 옛 서버는 주지 않는다. 배지와 기한은 보이는 글의 재료일 뿐이라,
 * 이 웹이 모르는 종류가 오면 줄을 버리지 않고 모르는 값(null)으로 읽는다.
 */
const badgeFields = { badgeKind: z.enum(badgeKinds).nullable().optional().catch(null), deadline: taskDeadline.nullable().optional().catch(null) };
const at = z.iso.datetime().nullable();
/**
 * 할 일의 상세가 쓰는 선택 필드(API.md §21 "할 일의 상세 정보 줄"). 정보 줄의 재료일 뿐이라 읽을 수 없는 값이 와도 할 일을 버리지 않고 그 값만 모르는 것으로 읽는다.
 * null은 모름이다. 다만 orderNumber는 판매처 주문번호가 없는 주문, lastCollectedAt은 한 번도 읽지 못한 것이라 모름을 undefined로 둔다.
 */
const textChange = z.object({ /** null은 앞 값을 모르는 것이고, 빈 글은 전에 값이 없었던 것이다. */ before: z.string().nullable(), now: z.string() });
export type TextChange = z.infer<typeof textChange>;
/** 클레임 할 일의 종류. 이 목록에 없는 종류가 오면 모르는 것(null)으로 읽는다. */
const claimTask = z.enum(["cancel_before_shipping", "cancel_while_sending", "already_shipped", "canceled_shipment", "claim_check", "collection_notice", "collection_delayed",
  "marketplace_processing", "shipment_resume_notice", "send_back_to_customer"]) satisfies z.ZodType<components["schemas"]["HomeTaskClaimKind"]>;
export type ClaimTask = z.infer<typeof claimTask>;
const taskDetail = z.object({
  orderNumber: z.string().min(1).nullable().optional().catch(undefined),
  supplier: z.object({ name: z.string().min(1) }).nullable().optional().catch(null),
  supplierAnswer: z.object({ state: z.enum(["before_order", "self_ship", "needs_delivery", "waiting", "answered", "not_asked"]), result: z.enum(["out_of_stock", "stopped", "already_shipped"]).nullable(),
    answeredAt: at, reasonCode: z.enum(["sold_out", "discontinued", "undeliverable_area", "custom"]).nullable().catch(null), reasonText: z.string().min(1).nullable() }).nullable().optional().catch(null),
  claimState: z.string().min(1).nullable().optional().catch(null),
  inspection: z.object({ state: z.enum(["not_checked", "checked"]), result: z.enum(["정상", "이상"]).nullable(), photoCount: count.nullable(), checkedAt: at }).nullable().optional().catch(null),
  missingFields: z.array(z.enum(["supplier", "order_time", "item_name", "sku"])).min(1).nullable().optional().catch(null),
  waitingOrderCount: count.nullable().optional().catch(null),
  earliestShippingDeadline: dispatchDeadline.nullable().optional().catch(null),
  nextDispatch: z.object({ state: z.enum(["scheduled", "none", "unknown"]), at }).refine(value => (value.state === "scheduled") === (value.at !== null)).optional().catch(undefined),
  lastCollectedAt: at.optional().catch(undefined),
  claimTask: claimTask.nullable().optional().catch(null),
  claimId: z.string().min(1).optional().catch(undefined),
  shipment: z.object({ carrierCode: z.string().min(1), trackingNumber: z.string().min(1), receivedAt: at, uploadedAt: at.optional(), source: z.string().optional() }).nullable().optional().catch(null),
  marketplaceDispatched: z.boolean().nullable().optional().catch(null),
  replacement: z.enum(["none", "stopped", "shipped", "self_ship_shipped", "self_ship_tracking_pending"] satisfies NonNullable<components["schemas"]["HomeTaskDetail"]["replacement"]>[]).nullable().optional().catch(null),
  exchangeEndedDifferently: z.boolean().optional().catch(undefined),
  recipientMasked: z.boolean().nullable().optional().catch(null),
  sentOutsideConnection: z.boolean().nullable().optional().catch(null),
  /** null은 보일 줄이 없는 것이고, 필드가 없으면 확인하지 못한 것이다. supplier가 없으면 판매자가 직접 받은 물건이다. */
  priorReturn: z.object({ claimType: z.enum(["return", "exchange"]), supplier: z.object({ name: z.string().min(1) }).optional() }).nullable().optional().catch(undefined),
  trackingIssue: z.object({ reason: z.enum(["format", "carrier_mismatch", "duplicate"]).nullable().catch(null), sentBy: z.enum(["connected_supplier", "unregistered_supplier", "seller"]).nullable().catch(null),
    duplicates: z.array(z.object({ orderItemId: z.string().min(1), orderNumber: z.string().min(1).nullable(), uploaded: z.boolean().nullable() })).nullable() }).nullable().optional().catch(null),
  connectionCheck: z.object({ reason: z.enum(["renamed", "first_seen", "sales_stopped", "product_removed"]).nullable().catch(null), productName: textChange.optional(), optionName: textChange.optional(),
    previousProduct: z.object({ productName: z.string().min(1), optionName: z.string() }).nullable().optional() }).nullable().optional().catch(null),
  /** 연결 필요인데 상품은 연결된 까닭(R478). 필드가 없으면 보통의 연결 필요이거나 옛 서버이고, 이 웹이 모르는 까닭은 null로 읽는다. */
  connectionIssue: z.enum(["quantity_unknown"]).nullable().optional().catch(null),
  supplyLink: z.object({ changes: z.array(textChange).min(1).nullable().optional(), unlinkedAt: at.optional(), unlinkedBy: z.enum(["seller", "trading_partner"]).nullable().optional().catch(null), requestedAt: at.optional() }).nullable().optional().catch(null),
});
const detailFields = { orderedAt: at.optional().catch(null), salesChannels: z.array(z.object({ name: z.string().min(1) })).nullable().optional().catch(null),
  detail: taskDetail.optional().catch(undefined) };
export type TaskFields = { orderedAt?: string | null; salesChannels?: { name: string }[] | null; detail?: z.infer<typeof taskDetail>; listing?: z.infer<typeof listing> };
const taskBadge = z.object({ kind: z.enum(badgeKinds), multipleKinds: z.boolean(), deadline: taskDeadline.nullable(), recommendedOrderQuantity: z.number().int().min(1).nullable().optional() });
export type TaskBadge = z.infer<typeof taskBadge>;
const dispatchAttention = z.object({ taskKind: z.literal("dispatch_after_due").nullable(), scheduledAt: z.iso.datetime(), urgentReason: z.enum(["shipping_deadline", "dispatch_schedule", "none"]),
  earliestDeadline: dispatchDeadline.nullable(), lateOrderCount: count, canWait: z.boolean(), urgentAgainAt: z.iso.datetime().nullable() })
  .refine(value => value.urgentReason !== "shipping_deadline" || value.earliestDeadline !== null);
/** 제 대상과 묶음을 저마다 따로 확인하는 종류. */
const laterKinds = new Set<string>(["dispatch_after_due", "dispatch_time_missing", "self_ship_tracking_required"]);
/** 원인에 거래처가 든 재고 품절. 재고 할 일 가운데 이것만 기다리는 주문의 기한으로 급해진다(R390, T277-251). */
const supplierSoldOut = (value: { taskKind?: string; stockCauses?: string[] }) => value.taskKind === "inventory_out_of_stock" && !!value.stockCauses?.includes("trading_partner");
export const homeTaskSchema = z.object({ id: z.string().min(1), processingAction: z.string().min(1), target, category, urgent: z.boolean(),
  group: taskGroup.optional(),
  taskKind: taskKind.optional(),
  dispatchAttention: dispatchAttention.optional(),
  stockCauses: z.array(z.enum(["own", "trading_partner"])).min(1).optional(), recommendedOrderQuantity: z.number().int().min(1).nullable().optional(),
  relation: taskRelation, products: z.array(taskProduct), ...badgeFields, listing: listing.optional(), state: z.enum(["열림", "긴급", "담당중", "미룸"]),
  dueAt: z.iso.datetime().nullable(), reason: z.string().min(1), affectedCount: count, actions: z.array(z.string()), ...detailFields,
}).refine(value => (value.relation === "product") === (value.products.length > 0))
  .refine(value => value.relation !== "unrelated" || value.category === "연결·실행기" && ["connection", "device"].includes(value.target.kind))
  .refine(value => value.relation !== "unrelated" || value.group === undefined)
  .refine(value => !value.taskKind || laterKinds.has(value.taskKind) || value.category === "발주·상품" && value.relation === "product" && value.group !== undefined && (["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].includes(value.taskKind) || supplierSoldOut(value) || !value.urgent && value.dueAt === null))
  .refine(value => !supplierSoldOut(value) || !value.urgent || value.dueAt !== null)
  .refine(value => value.taskKind !== "dispatch_after_due" || value.category === "발주·상품" && value.relation === "product" && value.group === "shipping_deadline" && value.urgent && value.target.kind === "batch")
  .refine(value => value.taskKind !== "dispatch_time_missing" || value.category === "발주·상품" && value.relation === "product" && value.group !== undefined && value.target.kind === "supplier")
  .refine(value => value.taskKind !== "self_ship_tracking_required" || value.category === "송장" && value.relation === "product" && value.group !== undefined && value.target.kind === "order_item")
  .refine(value => !value.taskKind || laterKinds.has(value.taskKind) || (value.taskKind === "order_preparation" ? value.target.kind === "product" : value.target.kind === "sale_option"))
  .refine(value => !value.taskKind || laterKinds.has(value.taskKind) || ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation"].includes(value.taskKind) || value.group === (value.taskKind === "inventory_out_of_stock" ? "stock_claim" : "connection_inventory"))
  .refine(value => !["order_preparation", "inventory_reconfirmation"].includes(value.taskKind ?? "") || value.state === "열림")
  .refine(value => value.taskKind !== "inventory_out_of_stock" || !!value.stockCauses && new Set(value.stockCauses).size === value.stockCauses.length)
  .refine(value => value.taskKind !== "inventory_low_stock" || value.recommendedOrderQuantity !== undefined)
  .refine(value => value.taskKind !== "supplier_item_name_missing" || value.dueAt !== null && value.group === (value.urgent ? "shipping_deadline" : "connection_inventory"))
  .refine(value => value.relation !== "unlinked_sale" || value.target.kind === "listing_connection")
  .refine(value => value.relation !== "unlinked_claim" || value.category === "클레임" && value.group === "stock_claim" && value.target.kind === "claim" && value.listing !== undefined)
  .refine(value => !["listing_connection", "intake"].includes(value.target.kind) || value.category === "발주·상품")
  .refine(value => !["connection", "device"].includes(value.target.kind) || value.category === "연결·실행기")
  .refine(value => value.target.kind !== "claim" || value.category === "클레임")
  .refine(value => new Set(value.products.map(row => JSON.stringify([row.productId, row.salesOptionId]))).size === value.products.length);
const newName = (known: z.ZodType, value: string | undefined) => value !== undefined && !known.safeParse(value).success;
/** 이 웹이 모르는 종류의 할 일. 줄 하나만 숨기고 나머지는 보인다. 아는 종류의 모순은 여기로 오지 않고 거부된다. */
export const hasNewName = (value: { group?: string; taskKind?: string; relation?: string; target?: { kind?: string } }) => newName(taskGroup, value.group)
  || newName(taskKind, value.taskKind) || newName(taskRelation, value.relation) || newName(targetKind, value.target?.kind);
export const newNames = { group: z.string().min(1).optional(), taskKind: z.string().min(1).optional(), relation: z.string().min(1).optional(), target: z.object({ kind: z.string().min(1) }).optional() };
const unknownTask = z.object({ id: z.string().min(1), ...newNames }).refine(hasNewName)
  .transform(value => ({ id: value.id, unsupported: true as const }));
const pageTask = z.union([homeTaskSchema.transform(value => ({ ...value, unsupported: false as const })), unknownTask]);
export const homeTaskPageSchema = z.object({ ...page, items: z.array(pageTask).max(100), filter: z.enum(["all", "urgent", "remaining_todos"]), scope: z.enum(["all", "unrelated"]), category: category.nullable(), total: observation })
  .refine(validPage).refine(value => (value.coverage === "complete") === (value.total.state === "known"))
  .refine(value => value.items.every(row => row.unsupported || (value.filter === "all" || row.urgent === (value.filter === "urgent")) && (value.scope !== "unrelated" || row.relation === "unrelated") && (!value.category || row.category === value.category)));
const dispatchRow = z.object({ id: z.string().min(1), supplierId: z.string().min(1), supplierName: z.string().min(1), scheduledAt: z.iso.datetime(),
  deliveredAt: z.iso.datetime().nullable(), mode: z.enum(["review", "automatic"]).nullable(), route: z.enum(["trade_link", "manual", "unknown"]), fileReceived: z.boolean().nullable(),
  daysOverdue: count.nullable(), group: z.enum(["overdue", "today", "automatic", "future", "sent_today", "unknown_route"]), includedOrderCount: count.min(1),
  dispatchAttention: dispatchAttention.optional(),
  productPreview: z.object({ products: z.array(z.object({ productId: z.string().min(1), name: z.string().min(1), orderCount: count.min(1) })).min(1).max(3), remainingProductCount: count, remainingOrderCount: count }).nullable(),
}).refine(value => (value.group === "overdue" || value.group === "today") === (value.productPreview !== null));
const dispatchFold = z.object({ foldedBatchCount: count, overdueBatchCount: count, earliestScheduledAt: z.iso.datetime().nullable(),
  sameScheduledAt: z.boolean().nullable(), hasUrgent: z.boolean().nullable() })
  .refine(value => value.overdueBatchCount <= value.foldedBatchCount)
  .refine(value => value.foldedBatchCount === 0 ? value.overdueBatchCount === 0 && value.earliestScheduledAt === null && value.sameScheduledAt === null && value.hasUrgent === null
    : value.foldedBatchCount >= 2 && value.earliestScheduledAt !== null && value.sameScheduledAt !== null && value.hasUrgent !== null);
const rowKind = z.enum(["product", "shared", "unlinked_sale", "dispatch", "supplier", "unlinked_claim"]);
const supplierTaskKind = z.enum(["dispatch_after_due", "dispatch_time_missing"]);
export const supplierTaskSchema = z.object({ taskKind: supplierTaskKind, supplierId: z.string().min(1), supplierName: z.string().min(1), orderCount: count.min(1), scheduledAt: z.iso.datetime().nullable(), earliestDeadline: dispatchDeadline.nullable() })
  .refine(value => value.taskKind !== "dispatch_after_due" || value.scheduledAt !== null && value.earliestDeadline !== null);
// 새 선택 필드가 더 와도 쪽 전체를 거부하지 않도록 모르는 필드는 버리고 읽는다.
const taskRow = z.object({ id: z.string().min(1), kind: rowKind, group: taskGroup,
  displayName: z.string().min(1).max(200), representativeProductId: z.string().min(1).nullable(), productCount: count,
  matchedProductName: z.string().min(1).max(200).nullable(), taskCount: count.min(1), urgent: z.boolean(),
  sortRevenue: z.object({ amount: z.number().int().safe(), currency: z.literal("KRW") }).nullable(),
  taskId: z.string().min(1).optional(), target: target.optional(), processingAction: z.string().min(1).optional(), optionName: z.string().optional(), dispatch: dispatchRow.optional(),
  badge: taskBadge.nullable().optional().catch(null), listing: listing.optional(), supplierTask: supplierTaskSchema.optional(),
}).refine(row => row.kind === "dispatch" ? row.group === "pending_dispatch" && row.taskCount === 1 && row.dispatch !== undefined
  : row.group !== "pending_dispatch" && row.dispatch === undefined)
  .refine(row => row.kind !== "product" || row.representativeProductId !== null && row.productCount === 1 && row.matchedProductName === null && !row.taskId && !row.target && !row.processingAction && row.optionName === undefined)
  .refine(row => row.kind !== "shared" || row.representativeProductId !== null && row.productCount >= 2 && row.taskCount === 1 && !!row.taskId && !!row.target && !!row.processingAction)
  .refine(row => row.kind !== "unlinked_sale" || row.representativeProductId === null && row.productCount === 0 && row.matchedProductName === null && row.sortRevenue === null && row.taskCount === 1 && !!row.taskId && !!row.processingAction && row.optionName !== undefined && row.target?.kind === "listing_connection" && row.target.listingIdentity?.optionText === row.optionName)
  .refine(row => row.kind === "supplier" ? row.taskCount === 1 && row.representativeProductId === null && row.sortRevenue === null && !!row.taskId && !!row.processingAction && row.optionName === undefined && row.supplierTask !== undefined
    && (row.supplierTask.taskKind === "dispatch_after_due" ? row.group === "shipping_deadline" && row.urgent && row.target?.kind === "batch" : row.target?.kind === "supplier") : row.supplierTask === undefined)
  .refine(row => row.kind === "unlinked_claim" ? row.group === "stock_claim" && row.representativeProductId === null && row.productCount === 0 && row.matchedProductName === null && row.sortRevenue === null && !row.taskId && !row.target && !row.processingAction && row.optionName !== undefined && row.listing !== undefined
    : row.listing === undefined);
export type TaskRow = z.infer<typeof taskRow>;
const knownGroupCount = observation.refine(value => value.state === "known" && value.value !== null && value.value > 0);
const groupCounts = z.object({ shipping_deadline: knownGroupCount.optional(), pending_dispatch: knownGroupCount.optional(), stock_claim: knownGroupCount.optional(),
  connection_inventory: knownGroupCount.optional(), other: knownGroupCount.optional() }).catchall(knownGroupCount);
/** 판매처가 이름을 비워 보낸 상품도 줄과 상세가 같은 이름으로 부른다. */
export const shownName = (name: string) => name.trim() || "판매명 없음";
const displayableTaskRow = z.preprocess(input => {
  if (!input || typeof input !== "object" || !("displayName" in input) || typeof input.displayName !== "string") return input;
  let name = shownName(input.displayName);
  if (name.length > 200) { name = name.slice(0, 199); if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1); name += "…"; }
  return { ...input, displayName: name };
}, taskRow);
const rowProjection = z.union([displayableTaskRow.transform(row => ({ ...row, unsupported: false as const })),
  z.object({ id: z.string().min(1), group: z.string().min(1), kind: z.string().min(1).optional(), target: newNames.target, supplierTask: z.object({ taskKind: z.string().min(1) }).optional() })
    .refine(row => newName(taskGroup, row.group) || newName(rowKind, row.kind) || newName(targetKind, row.target?.kind) || newName(supplierTaskKind, row.supplierTask?.taskKind))
    .transform(row => ({ id: row.id, group: row.group, unsupported: true as const }))]);
export const homeTaskRowPageSchema = z.object({ ...page, view: z.literal("rows"), items: z.array(rowProjection).max(100), filter: z.enum(["all", "urgent", "remaining_todos"]),
  total: observation, groupCounts: groupCounts.nullable(), dispatchFold: dispatchFold.nullable() })
  .refine(validPage)
  .refine(value => value.coverage === "complete" ? value.total.state === "known" && value.groupCounts !== null : value.total.state === "uncollected" && value.groupCounts === null)
  .refine(value => value.coverage !== "complete" || value.total.value! >= value.items.length && value.items.every(row => value.groupCounts?.[row.group] !== undefined))
  .refine(value => value.coverage !== "complete" || Object.entries(value.groupCounts!).every(([group, total]) => total!.value! >= value.items.reduce((sum, row) => sum + (!row.unsupported && row.group === group ? row.taskCount : 0), 0)))
  .refine(value => value.coverage !== "complete" || !value.dispatchFold || value.dispatchFold.foldedBatchCount === 0 || (value.groupCounts?.pending_dispatch?.value ?? 0) >= value.dispatchFold.foldedBatchCount)
  .refine(value => value.filter !== "urgent" || value.items.every(row => row.unsupported || row.urgent))
  .refine(value => value.filter !== "remaining_todos" || value.items.every(row => row.unsupported || !row.urgent))
  .transform(value => ({ ...value, unsupported: value.items.some(row => row.unsupported) || Object.keys(value.groupCounts ?? {}).some(group => !taskGroup.safeParse(group).success) }));
export const homeDispatchPageSchema = z.object({ ...page, pendingDispatch, items: z.array(dispatchRow).max(100), excludedOrders: excludedOrdersSchema }).refine(validPage)
  .refine(value => (value.pendingDispatch.state === "known") === (value.coverage === "complete"));
export const homeProductSalesPageSchema = z.object({ ...page, scope: z.literal("visible_products"), sort: z.enum(["urgent_first", "registered", "work_priority"]), period, productCount: observation, totals: revenueSchema.nullable(),
  workSort: z.object({ sort: z.literal("work_priority"), period }).optional(),
  items: z.array(z.object({ productId: z.string().min(1), productName: z.string(), coverage: homeCoverage, revenue: revenueSchema.nullable(),
    workSortRevenue: revenueSchema.optional(), lastCheckedAt: z.iso.datetime().nullable(),
    // T277-227. 필드가 없거나 null이면 모름이고 빈 목록은 확인된 없음이다.
    salesOptionCount: count.nullable().optional(), salesChannels: z.array(z.object({ salesSourceId: z.string().min(1), name: z.string().min(1) })).max(100).nullable().optional(),
  }).refine(value => (value.coverage === "uncollected") === (value.revenue === null)).transform(value => ({ ...value, id: value.productId }))).max(100),
}).refine(validPage).refine(value => (value.coverage === "uncollected") === (value.totals === null))
  .refine(value => [value.totals, ...value.items.map(row => row.revenue)].every(revenue => !revenue || (JSON.stringify(revenue.period) === JSON.stringify(value.period) && revenue.asOf === value.asOf)));

export const homeFilters: { value: HomeFilter; label: string }[] = [
  { value: "urgent", label: "먼저 확인할 일" }, { value: "today_dispatch", label: "보낼 발주" }, { value: "remaining_todos", label: "남은 할 일" },
];
/** 확인 상태. 화면에는 checking을 "확인 중", failed를 "확인 못 함"으로 적는다. */
export type CheckState = "known" | "checking" | "failed";
/**
 * 읽은 할 일은 0건인데 최근 값이 아니다(R439, SCN-EXC-08). 그사이 온 취소를 모를 수 있어 할 일이 없다고 하지 않는다.
 * 할 일이 1건이라도 있으면 최근 값이 아니어도 숫자와 줄을 그대로 보인다.
 */
export const staleZero = ({ urgent, remainingTodos }: Pick<HomeSummary, "urgent" | "remainingTodos">) => urgent.value === 0 && remainingTodos.value === 0 && (urgent.stale || remainingTodos.stale);
/** 전체·먼저·남은 할 일의 확인 상태. 요약 띠와 메뉴의 수가 이 판단 하나를 함께 쓴다. unknownTasks는 웹이 모르는 종류의 할 일을 받았는지다. */
export function taskCheck(data: Pick<HomeSummary, "taskCheckState" | "urgent" | "remainingTodos">, unknownTasks: boolean): CheckState {
  if (unknownTasks || data.taskCheckState === "failed" || staleZero(data)) return "failed";
  return data.urgent.state === "known" ? "known" : "checking";
}
export type HomeMetric = { filter: HomeFilter | null; label: string; unit: string; value: number | null; status: CheckState; note: string[] };
const metricFrames = [
  { filter: null, label: "전체 할 일", unit: "건" }, { filter: "urgent", label: "먼저 확인할 일", unit: "건" },
  { filter: "today_dispatch", label: "보낼 발주", unit: "장" }, { filter: "remaining_todos", label: "남은 할 일", unit: "건" },
] as const;
/** 요약 띠의 네 칸. 아래 줄은 COPY "홈 큰 숫자"를 따르고, 줄이 바뀔 수 있는 자리에서 나눈 목록이다. */
export function homeMetrics(data: HomeSummary, unknownTasks = false): HomeMetric[] {
  const check = taskCheck(data, unknownTasks);
  const breakdown = (value: HomeSummary["todoBreakdown"]) => value ? (["product", "dispatch", "connection"] as const)
    .flatMap(key => value[key].value ? [`${{ product: "상품", dispatch: "발주", connection: "연결" }[key]} ${value[key].value.toLocaleString("ko-KR")}`] : []) : [];
  const sum = (data.urgent.value ?? 0) + (data.remainingTodos.value ?? 0);
  const tasks = (value: number | null, note: string[]) => check === "known" && value !== null ? { value, status: check, note }
    : { value: null, status: check === "known" ? "failed" as const : check, note: [] };
  const dispatch = data.pendingDispatch;
  // 서버가 할 일 확인을 끝냈는데 발주만 모르면 더 기다려도 나오지 않으므로 "확인 중"이라고 하지 않는다.
  const dispatchCheck: CheckState = dispatch.state === "known" ? "known" : data.taskCheckState === "complete" || data.taskCheckState === "failed" ? "failed" : "checking";
  const values = [
    tasks(Number.isSafeInteger(sum) ? sum : null, sum === 0 ? data.pendingDispatch.state === "known" ? ["지금 할 일 없음"] : [] : breakdown(data.todoBreakdown)),
    // "가장 가까운 마감"은 조회 계약에 아직 값이 없어 비운다(T277-227).
    tasks(data.urgent.value, []),
    { value: dispatch.pendingBatchCount, status: dispatchCheck, note: dispatchNote(dispatch) },
    tasks(data.remainingTodos.value, breakdown(data.remainingTodoBreakdown)),
  ];
  return metricFrames.map((frame, index) => ({ ...frame, ...values[index]! }));
}
function dispatchNote(dispatch: HomeSummary["pendingDispatch"]): string[] {
  if (dispatch.state !== "known") return [];
  const number = (value: number | null) => value!.toLocaleString("ko-KR");
  if (dispatch.pendingBatchCount) return [`주문 ${number(dispatch.pendingOrderCount)}건`, ...(dispatch.overdueBatchCount ? [`밀린 ${number(dispatch.overdueBatchCount)}장`] : [])];
  if (dispatch.automaticBatchCount) return [`저절로 나갈 발주 ${number(dispatch.automaticBatchCount)}장`];
  return [dispatch.sentTodayOrderCount ? `오늘 보낸 주문 ${number(dispatch.sentTodayOrderCount)}건` : "보낼 발주 없음"];
}
/** 홈 요약을 읽는 중이거나 읽지 못했을 때의 네 칸. */
export const unreadMetrics = (status: Exclude<CheckState, "known">): HomeMetric[] => metricFrames.map(frame => ({ ...frame, value: null, status, note: [] }));
// Generated DTOs remain the wire source; the browser validates its consumed projection.
export const projectHomeSummary = (value: components["schemas"]["HomeSummary"]): HomeSummary => homeSummarySchema.parse(value);
export const sameHomeSnapshot = (a: { snapshot: string; asOf: string }, b: { snapshot: string; asOf: string }) => a.snapshot === b.snapshot && a.asOf === b.asOf;

// R310: 이름은 현재 표시값이며 스냅샷의 판매처 ID·판정·수집 시각만 비교한다.
export function samePendingDispatch(a: HomeSummary["pendingDispatch"], b: HomeSummary["pendingDispatch"]) {
  const stable = (value: HomeSummary["pendingDispatch"]) => ({ ...value, failedSources: value.failedSources?.map(source => ({ sourceId: source.sourceId, lastCollectedAt: source.lastCollectedAt })) ?? null });
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}
