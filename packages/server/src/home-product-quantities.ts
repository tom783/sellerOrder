import { sql } from "kysely";
import { safeInteger } from "./read-model.ts";
import type { TenantContext } from "./transaction.ts";

export interface HomeProductQuantity {
  batchId: string;
  salesOptionId: string;
  orderCount: number;
  quantity: number | null;
}

/** Caller authenticates, locks the home snapshot and supplies only its eligible batches. */
export async function readHomeProductQuantities(context: TenantContext, snapshotId: string, productId: string, batchIds: readonly string[]) {
  const result = await sql<{ as_of: Date; batch_id: string | null; sale_option_id: string | null; order_item_id: string | null; quantity: number | null }>`
    select transaction_timestamp() as as_of, item.batch_id, item.sale_option_id, item.order_item_id, line.quantity
    from (select 1) anchor
    left join read_snapshot_dispatch_items item on item.seller_id=${context.sellerId}::uuid
      and item.snapshot_id=${snapshotId}::uuid and item.product_id=${productId}::uuid
      and item.batch_id=any(${batchIds}::uuid[])
    left join lateral (
      select quantity from po_lines line
      where line.seller_id=item.seller_id and line.batch_id=item.batch_id and line.order_item_id=item.order_item_id
      order by (line.ended_at is null) desc, line.created_at desc, line.id desc limit 1
    ) line on true`.execute(context.tx);
  const groups = new Map<string, { batchId: string; salesOptionId: string; orderCount: number; sum: bigint; missing: boolean }>();
  let missingOption = false;
  for (const row of result.rows) {
    if (row.order_item_id === null) continue;
    if (row.sale_option_id === null || row.batch_id === null) { missingOption = true; continue; }
    const key = JSON.stringify([row.batch_id, row.sale_option_id]);
    const group = groups.get(key) ?? { batchId: row.batch_id, salesOptionId: row.sale_option_id, orderCount: 0, sum: 0n, missing: false };
    group.orderCount++;
    if (row.quantity === null) group.missing = true; else group.sum += BigInt(row.quantity);
    groups.set(key, group);
  }
  const items: HomeProductQuantity[] = [...groups.values()].map(group => ({ batchId: group.batchId, salesOptionId: group.salesOptionId,
    orderCount: safeInteger(group.orderCount), quantity: group.missing ? null : safeInteger(group.sum) }));
  return { quantityAsOf: result.rows[0]!.as_of.toISOString(), incomplete: missingOption || items.some(item => item.quantity === null), items };
}
