import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import { safeInteger, type S } from "./read-model.ts";

const templateReason = "양식 필수 칸 비어 있음";

// DB.md §23.1: an override revives the line unless the exclusion is mandatory.
export const activeBatchExclusion = sql<boolean>`(e.override_by is null or e.reason=${templateReason})`;
export const batchLineEligible = sql<boolean>`case when b.template_snapshot_id is not null
  then t.line_id is not null else e.line_id is null end`;

type BatchLine = S["BatchLine"];
type MissingColumn = S["TemplateMissingColumn"];
const publicReasons = new Map<string, NonNullable<BatchLine["exclusionReason"]>>([
  ["클레임 보류", "CLAIM_OPEN"],
  ["ORDER_CANCELED", "ORDER_CANCELED"],
  ["매칭 필요", "MAPPING_INCOMPLETE"],
  ["교환 중복 의심", "EXCHANGE_DUPLICATE_SUSPECTED"],
  [templateReason, "TEMPLATE_REQUIRED_EMPTY"],
  ["quantity_unknown", "QUANTITY_UNKNOWN"],
  ["발송 확인", "SHIP_CHECK_REQUIRED"],
  ["받는 사람 없음", "RECIPIENT_UNAVAILABLE"],
]);

type Member = {
  batch_id: string; order_item_id: string; product_snapshot: string; option_snapshot: string; quantity: number;
  sale_option_id: string | null; product_id: string | null; included: boolean; exclusion_id: string | null; reason: string | null;
};
export type BatchMembers = Map<string, Member[]>;

export async function readBatchMembers(context: TenantContext, ids: readonly string[]): Promise<BatchMembers> {
  const { sellerId, tx } = context;
  if (!ids.length) return new Map();
  const { rows } = await sql<Member>`
    with delivery as (
      select e.batch_id,min(e.occurred_at) as first_success
      from state_events e where e.seller_id=${sellerId}::uuid and e.batch_id=any(${ids}::uuid[]) and e.domain='batch'
        and e.to_state='전달됨' and e.transition_id not in ('TRN-PO-37','TRN-PO-40')
      group by e.batch_id
    ), membership as (
      select l.batch_id,l.order_item_id,l.product_snapshot,l.option_snapshot,l.quantity,i.sale_option_id,o.product_id,
        l.id,l.created_at,l.ended_at,e.id as exclusion_id,e.reason,${batchLineEligible} as eligible,
        l.seller_id,l.fulfillment_id,i.cancel_confirmed_at,d.first_success,
        coalesce(b.delivered_at is not null and l.ended_at>d.first_success,false) as ended_after_delivery
      from po_lines l join purchase_orders b on b.seller_id=l.seller_id and b.id=l.batch_id
      join order_items i on i.seller_id=l.seller_id and i.id=l.order_item_id
      left join sale_options o on o.seller_id=i.seller_id and o.id=i.sale_option_id
      left join delivery d on d.batch_id=b.id
      left join po_exclusions e on e.seller_id=l.seller_id and e.batch_id=l.batch_id and e.order_item_id=l.order_item_id and e.line_id=l.id
        and ${activeBatchExclusion}
      left join batch_template_line_snapshots t on t.seller_id=l.seller_id and t.snapshot_id=b.template_snapshot_id and t.line_id=l.id
      where l.seller_id=${sellerId}::uuid and l.batch_id=any(${ids}::uuid[])
    ), latest as (
      select distinct on (batch_id,order_item_id) *,eligible and (ended_at is null or ended_after_delivery) as included
      from membership
      -- §24.12: any remaining or delivered line qualifies. Otherwise keep the latest line (§16.2).
      order by batch_id,order_item_id,included desc,ended_at desc nulls first,created_at desc,id desc
    )
    select batch_id,order_item_id,product_snapshot,option_snapshot,quantity,sale_option_id,product_id,exclusion_id,reason,included
    from latest l
    where (included or not eligible and (ended_at is null or exclusion_id is not null))
      and not case when l.exclusion_id is not null and l.ended_at is not null
        and (l.first_success is null or l.ended_at<=l.first_success)
      then l.reason='ORDER_CANCELED' or (
        (
          (l.cancel_confirmed_at is not null and (l.first_success is null or l.cancel_confirmed_at<l.first_success))
          or exists (
            select 1 from claims c
            where c.seller_id=l.seller_id and c.order_item_id=l.order_item_id and c.cancel_replacement_run_id=l.fulfillment_id
              and c.replacement_cancel_confirmed_at is not null
              and (l.first_success is null or c.replacement_cancel_confirmed_at<l.first_success)
          )
        )
        -- §16.3.1: determine the last line across all batches of this fulfillment.
        and l.id=(
          select n.id from po_lines n
          where n.seller_id=l.seller_id and n.order_item_id=l.order_item_id and n.fulfillment_id=l.fulfillment_id
          order by n.ended_at desc nulls first,n.created_at desc,n.id desc limit 1
        )
      ) else false end
    order by batch_id,order_item_id`.execute(tx);
  return Map.groupBy(rows, row => row.batch_id);
}

export async function readBatchMissingColumns(context: TenantContext, members: readonly Member[]): Promise<Map<string, MissingColumn[]>> {
  const exclusions = members.flatMap(row => !row.included && row.reason === templateReason && row.exclusion_id ? [row.exclusion_id] : []);
  if (!exclusions.length) return new Map();
  const { rows } = await sql<{ exclusion_id: string; revision: string; template_version_id: string; position: number;
    header: string; binding: MissingColumn["binding"] }>`
    select c.exclusion_id,v.revision,c.template_version_id,c.column_position as position,spec->>'header' as header,spec->>'binding' as binding
    from po_exclusion_template_columns c join supplier_template_versions v on v.seller_id=c.seller_id and v.id=c.template_version_id
    cross join lateral jsonb_array_elements(v.column_specs) spec
    where c.seller_id=${context.sellerId}::uuid and c.exclusion_id=any(${exclusions}::uuid[]) and (spec->>'position')::int=c.column_position
    order by c.exclusion_id,c.column_position`.execute(context.tx);
  return new Map([...Map.groupBy(rows, row => row.exclusion_id)].map(([id, columns]) => [id, columns.map(column => ({
    templateVersionId: column.template_version_id, templateRevision: safeInteger(column.revision), position: column.position,
    header: column.header, binding: column.binding, code: "TEMPLATE_REQUIRED_VALUE_MISSING",
  }))]));
}

export function batchLine(row: Member, revision: number, missing: ReadonlyMap<string, MissingColumn[]>): BatchLine {
  const reason = !row.included && row.reason !== null ? publicReasons.get(row.reason) ?? null : null;
  const columns = reason === "TEMPLATE_REQUIRED_EMPTY" && row.exclusion_id ? missing.get(row.exclusion_id) ?? [] : [];
  return { orderItemId: row.order_item_id, productId: row.product_id, salesOptionId: row.sale_option_id,
    productName: row.product_snapshot, optionName: row.option_snapshot, quantity: row.quantity, included: row.included,
    exclusionReason: reason === "TEMPLATE_REQUIRED_EMPTY" && !columns.length ? null : reason, templateMissingColumns: columns, revision };
}
