import { z } from "zod";
import type { TenantContext } from "./transaction.ts";
import type { ReadQuery } from "./read-request.ts";
import { scalarCompare } from "./read-request.ts";
import { ApiError } from "./problem.ts";
import type { ReadProvider } from "./read-provider.ts";
import type { S } from "./read-model.ts";
import { readHomeProductQuantities } from "./home-product-quantities.ts";

const rank: Record<S["HomeProductDispatchRow"]["group"], number> = { overdue: 0, today: 1, automatic: 2, sent_today: 3, unknown_route: 4 };

/** Reuses the seller's authenticated snapshot; no buyer data is read. */
export async function readHomeProductDispatches(context: TenantContext, query: ReadQuery, productId: string, reads: ReadProvider): Promise<S["HomeProductDispatches"]> {
  if (!z.uuid().safeParse(productId).success) throw new ApiError("NOT_FOUND");
  productId = productId.toLowerCase();
  const product = await context.tx.selectFrom("products").select(["id", "name"]).where("seller_id", "=", context.sellerId).where("id", "=", productId).executeTakeFirst();
  if (!product) throw new ApiError("NOT_FOUND");
  const { facts, home } = await reads.current(context);
  const selection = await reads.snapshots.select(context, facts, query, home);
  const snapshotProduct = await context.tx.selectFrom("read_snapshot_products").select("product_name").where("seller_id", "=", context.sellerId)
    .where("snapshot_id", "=", selection.root.id).where("product_id", "=", productId).executeTakeFirst();
  const { model } = await reads.homePages.model(context, facts, selection);
  const snapshotAsOf = selection.root.as_of.toISOString();
  const known = model.summary().pendingDispatch.state === "known";
  // A partial population can include a retry with two different order sets.
  // Without a per-batch distinction no candidate row is safely attributable.
  const attributable = known || (model.dispatchSourceKnown && model.productAttributionIncomplete);
  const dispatches = attributable ? model.dispatches.filter(dispatch => dispatch.orders.some(order => order.productId === productId)) : [];
  const today = new Date(selection.root.as_of.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
  const allowed = dispatches.flatMap(dispatch => {
    const group = dispatch.row.group;
    const due = new Date(Date.parse(dispatch.row.scheduledAt) + 9 * 3_600_000).toISOString().slice(0, 10) <= today;
    const groups: S["HomeProductDispatchRow"]["group"][] = [];
    if (due && (group === "overdue" || group === "today" || group === "automatic" || group === "unknown_route")) groups.push(group);
    if (dispatch.sentToday) groups.push("sent_today");
    return groups.map(value => ({ dispatch, group: value }));
  });
  const quantities = await readHomeProductQuantities(context, selection.root.id, productId, [...new Set(allowed.map(item => item.dispatch.row.id))]);
  const optionNames = new Map(facts.options.map(option => [option.id, option.name]));
  const missingOption = quantities.items.some(item => !optionNames.has(item.salesOptionId));
  const items: S["HomeProductDispatchRow"][] = allowed.flatMap(({ dispatch, group }) => quantities.items.filter(item => item.batchId === dispatch.row.id && optionNames.has(item.salesOptionId)).map(item => ({
    batchId: item.batchId, salesOptionId: item.salesOptionId, salesOptionName: optionNames.get(item.salesOptionId)!, supplierId: dispatch.row.supplierId, supplierName: dispatch.row.supplierName,
    scheduledAt: dispatch.row.scheduledAt, deliveredAt: dispatch.row.deliveredAt, mode: dispatch.row.mode, route: dispatch.row.route,
    group, orderCount: item.orderCount, quantity: item.quantity,
  })));
  items.sort((a, b) => rank[a.group] - rank[b.group] || Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)
    || scalarCompare(a.batchId, b.batchId) || scalarCompare(a.salesOptionId, b.salesOptionId));
  return { snapshot: selection.token, snapshotAsOf, valueAsOf: quantities.quantityAsOf, productName: snapshotProduct?.product_name ?? product.name,
    coverage: !known || model.productAttributionIncomplete || quantities.incomplete || missingOption || items.length > 500 ? "partial" : "complete", items: items.slice(0, 500) };
}
