import { sql } from "kysely";
import type { HomeTaskCheckRow, TaskListingFields } from "./home-task-summary.ts";
import type { TaskFact } from "./read-home.ts";
import type { SourceFacts } from "./read-source.ts";
import type { TenantContext } from "./transaction.ts";

const noListing: TaskListingFields = { listing_source_id: null, listing_external_product_id: null, listing_product_name: null, option_name: null };

/** 같은 트랜잭션의 원천에서 스냅숏 트리거가 채우는 연결 식별값을 읽는다(DB.md §30.3). */
export async function liveHomeTaskCheckRows(context: TenantContext, facts: SourceFacts, tasks: readonly TaskFact[]): Promise<HomeTaskCheckRow[]> {
  const claimIds = tasks.flatMap(task => task.relation === "unlinked_claim" && task.kind === "claim" && task.values ? [task.target!] : []);
  const claims = claimIds.length ? (await sql<TaskListingFields & { id: string }>`
    select c.id, i.sales_source_id as listing_source_id, l.external_product_id as listing_external_product_id,
      coalesce(l.product_name_raw, i.name_snapshot) as listing_product_name, coalesce(l.option_text_raw, i.option_snapshot) as option_name
    from claims c join order_items i on i.seller_id=c.seller_id and i.id=c.order_item_id
    left join sales_listings l on l.seller_id=i.seller_id and l.id=i.listing_id
    where c.seller_id=${context.sellerId}::uuid and c.id=any(${claimIds}::uuid[])`.execute(context.tx)).rows : [];
  const claimListings = new Map(claims.map(({ id, ...listing }) => [id, listing]));
  const listings = new Map(facts.listings.map(listing => [listing.id, listing]));
  return tasks.map(task => {
    // 홈 판정이 listing_ids를 UUID 순서로 돌려주고, DB도 가장 작은 UUID 행을 고른다.
    const mapping = task.kind === "mapping_group" ? listings.get(task.listings[0]!) : undefined;
    const claim = task.relation === "unlinked_claim" && task.kind === "claim" && task.target ? claimListings.get(task.target) : undefined;
    const listing: TaskListingFields = mapping ? {
      listing_source_id: mapping.sales_source_id, listing_external_product_id: mapping.external_product_id,
      listing_product_name: mapping.product_name_raw, option_name: mapping.option_text_raw,
    } : claim ?? noListing;
    return { ...listing, action_key: task.action, category: task.category, relation: task.relation, derived_on_read: task.derivedOnRead ?? false,
      urgent: task.urgent, due_at: task.dueAt, target_kind: task.kind, facts_version: task.values || task.stockCauses ? 1 : null, claim_id: task.values?.claimId ?? null };
  });
}
