import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import type { SourceFacts } from "./read-source.ts";
import { activeBatchExclusion, batchLineEligible } from "./read-batch-lines.ts";

type HomeLine = {
  id: string; batch_id: string; order_item_id: string; fulfillment_id: string;
  fulfillment_kind: string; ended_at: Date | null; eligible: boolean; sent_today: boolean;
};

/** Select the work population first, then follow its evidence even into closed history. */
export async function readHomeHistory(context: TenantContext, facts: SourceFacts, dayFrom: Date, dayTo: Date) {
  const { tx, sellerId } = context;
  const causes = (domain: string) => facts.exceptions.filter(e => e.cause_domain === domain).map(e => e.cause_id);
  const jobIds = causes("job");
  const jobs = jobIds.length ? await tx.selectFrom("jobs").select(["id", "kind", "connection_id", "state"])
    .where("seller_id", "=", sellerId).where("id", "in", jobIds).execute() : [];
  const uploads = jobs.filter(job => job.kind === "supplier.upload").map(job => job.id);
  const inputs = uploads.length ? await tx.selectFrom("job_input_snapshots").select(["job_id", "batch_id"])
    .where("seller_id", "=", sellerId).where("job_id", "in", uploads).execute() : [];
  const batchEvidence = [...causes("batch"), ...inputs.flatMap(input => input.batch_id ?? [])];

  // Keep the timestamp as text to preserve PostgreSQL's microseconds in the line comparison.
  const successes = (await sql<{ batch_id: string; first_success: string }>`
    select e.batch_id, min(e.occurred_at)::text as first_success
    from state_events e
    where e.seller_id=${sellerId}::uuid and e.domain='batch' and e.batch_id is not null and e.to_state='전달됨'
      and e.transition_id not in ('TRN-PO-37','TRN-PO-40') and e.occurred_at>=${dayFrom} and e.occurred_at<${dayTo}
    group by e.batch_id`.execute(tx)).rows;
  const successRows = sql`unnest(${successes.map(r => r.batch_id)}::uuid[],${successes.map(r => r.first_success)}::timestamptz[])
    as success(batch_id, first_success)`;

  const itemIds = (await sql<{ id: string }>`
    select f.order_item_id as id from fulfillment_runs f
      where f.seller_id=${sellerId}::uuid and f.ended_at is null
        and f.state not in ('발송처리완료','이행중단','수취인가림')
    union
    select i.id from order_items i where i.seller_id=${sellerId}::uuid
      and (i.cancel_confirmed_at>=${dayFrom} or i.cancel_confirmed_at='-infinity')
    union
    select c.order_item_id from claims c where c.seller_id=${sellerId}::uuid
      and (c.closed_at is null or c.id=any(${causes("claim")}::uuid[]))
    union
    select f.order_item_id from fulfillment_runs f where f.seller_id=${sellerId}::uuid
      and f.id=any(${causes("fulfillment")}::uuid[]) and f.ended_at is null
    union
    select unnest(${[...causes("order_item"), ...facts.targets.flatMap(target => target.order_item_id ?? [])]}::uuid[])
    union
    select l.order_item_id from po_lines l where l.seller_id=${sellerId}::uuid and l.batch_id=any(${batchEvidence}::uuid[])
    union
    select l.order_item_id from purchase_orders b
      join po_lines l on l.seller_id=b.seller_id and l.batch_id=b.id and l.ended_at is null
      where b.seller_id=${sellerId}::uuid and b.channel_snapshot is distinct from 'self'
        and b.state<>'취소됨' and (b.delivered_at is null or b.state='전달실패')
    union
    select l.order_item_id from ${successRows}
      join po_lines l on l.seller_id=${sellerId}::uuid and l.batch_id=success.batch_id
        and (l.ended_at is null or l.ended_at>success.first_success)`.execute(tx)).rows.map(row => row.id);

  const wanted = sql<boolean>`order_item_id=any(${itemIds}::uuid[])`;
  const items = itemIds.length ? await tx.selectFrom("order_items").select(["id", "listing_id", "sale_option_id", "quantity_unit", "mapping_rule_id",
    "cancel_confirmed_at", "dispatch_due_at", "mutation_revision", "external_order_type"])
    .where("seller_id", "=", sellerId).where(sql<boolean>`id=any(${itemIds}::uuid[])`).execute() : [];
  const runs = itemIds.length ? await tx.selectFrom("fulfillment_runs").select(["id", "order_item_id", "state", "ended_at", "kind", "replacement_claim_id", "created_at", "supplier_id", "current_shipment_id"])
    .where("seller_id", "=", sellerId).where(wanted).execute() : [];
  const claims = itemIds.length ? await tx.selectFrom("claims").select(["id", "order_item_id", "closed_at", "kind", "cancel_state", "return_state", "deadline_at", "deadline_date_only", "replacement_run_id", "exchange_outcome", "created_at"])
    .where("seller_id", "=", sellerId).where(wanted).execute() : [];

  // Read older lines for these same items: supply route, frozen membership, exclusion
  // and reassignment depend on them. An exclusion removes a line, not the order.
  const lines = itemIds.length ? (await sql<HomeLine>`
    select l.id,l.batch_id,l.order_item_id,l.fulfillment_id,l.ended_at,f.kind as fulfillment_kind,
      ${batchLineEligible} as eligible,
      (success.first_success is not null and (l.ended_at is null or l.ended_at>success.first_success)) as sent_today
    from po_lines l join purchase_orders b on b.seller_id=l.seller_id and b.id=l.batch_id
    join fulfillment_runs f on f.seller_id=l.seller_id and f.id=l.fulfillment_id
    left join ${successRows} on success.batch_id=l.batch_id
    left join lateral (
      select e.line_id from po_exclusions e
      where e.seller_id=l.seller_id and e.batch_id=l.batch_id and e.order_item_id=l.order_item_id and e.line_id=l.id
        and ${activeBatchExclusion} limit 1
    ) e on true
    left join batch_template_line_snapshots t on t.seller_id=l.seller_id and t.snapshot_id=b.template_snapshot_id and t.line_id=l.id
    where l.seller_id=${sellerId}::uuid and l.order_item_id=any(${itemIds}::uuid[])`.execute(tx)).rows : [];
  const batchIds = [...new Set([...batchEvidence, ...lines.map(line => line.batch_id)])];
  const batches = batchIds.length ? await tx.selectFrom("purchase_orders").selectAll()
    .where("seller_id", "=", sellerId).where(sql<boolean>`id=any(${batchIds}::uuid[])`).execute() : [];
  return { items, runs, batches, lines, jobs, inputs, claims };
}
