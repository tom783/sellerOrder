import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { kstPeriod, scalarCompare } from "./read-request.ts";
import { stoppedStatuses } from "./home-catalog-sql.ts";
import { safeInteger, type Coverage, type ProductFact, type S } from "./read-model.ts";

type Row<K extends keyof Database> = Selectable<Database[K]>;
export const iso = (value: Date | string | null): string | null => value === null ? null : new Date(value).toISOString();
export const category = (value: string): S["HomeTaskCategory"] | undefined => ({ "발주": "발주·상품", "상품": "발주·상품", "발주·상품": "발주·상품", "송장": "송장", "연결": "연결·실행기", "실행기": "연결·실행기", "연결·실행기": "연결·실행기", "클레임": "클레임" } as Record<string, S["HomeTaskCategory"]>)[value];
export const isUrgent = (row: Row<"exceptions">): boolean => row.state === "긴급" || row.immediate_action;

export interface SourceFacts {
  asOf: string; visibility: Buffer; products: ProductFact[]; archivedProducts?: ProductFact[];
  failedOrderCheckpointIds?: string[]; failedOrderSourceUnknown?: boolean;
  /** 상품 목록의 마지막 읽기를 최근 값으로 볼 수 있는 판매처. */
  listedNow: ReadonlySet<string>;
  options: Row<"sale_options">[]; listings: Row<"sales_listings">[]; sources: Row<"sales_sources">[];
  mappings: Row<"mapping_rules">[]; connections: Row<"channel_connections">[];
  exceptions: Row<"exceptions">[]; targets: Row<"exception_targets">[];
  coverage: { products: Coverage; tasks: Coverage; dispatches: Coverage; sales: Coverage };
}

type SalesLine = Pick<Row<"sales_listings">, "sales_source_id" | "missing_since" | "sale_status_raw">;
/** 판매중지나 삭제가 확인되지 않은 판매 줄은 파는 것으로 본다(DB.md §22.5). 연결 상태와 읽은 때는 보지 않는다. */
export const sellsOn = (line: SalesLine) => line.missing_since === null && (line.sale_status_raw === null || !stoppedStatuses.includes(line.sale_status_raw));
/**
 * 지금 이 상품을 파는 판매처(R441). 판정은 여기 한 곳이다. 목록을 읽지 못했거나 가져올 수 없는 판매처도 연결이 있으면 넣는다.
 * 파는 곳이 하나도 없을 때, 상품 목록을 확인하지 못한 판매처가 있으면 "없음"이라고 말할 수 없어 null(모름)이다. 모두 읽었으면 빈 목록(확인된 없음)이다.
 */
export function sellingSources(sourceIds: Iterable<string>, sources: readonly Pick<Row<"sales_sources">, "id" | "label">[], listed: ReadonlySet<string>): S["HomeSalesChannel"][] | null {
  const ids = new Set(sourceIds), selling = sources.filter(source => ids.has(source.id)).map(source => ({ salesSourceId: source.id, name: source.label }))
    .sort((a, b) => scalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC")) || scalarCompare(a.salesSourceId, b.salesSourceId));
  if (!selling.length && sources.some(source => !listed.has(source.id))) return null;
  // 계약이 담지 못하는 이름이나 수면 일부만 주지 않고 모름으로 둔다.
  return selling.length <= 100 && selling.every(source => source.name.length >= 1 && source.name.length <= 80) ? selling : null;
}

type ReadConnection = Pick<Row<"channel_connections">, "state" | "revoked_at">;
type ReadCheckpoint = Pick<Row<"collection_checkpoints">, "last_complete_until" | "window_to" | "last_success_at" | "last_observed_at">;
/** 끝까지 읽은 적이 있는지. A completed historical window stays known/stale. A partial window is not confirmed zero. */
const completeRead = (checkpoint: ReadCheckpoint | undefined) => checkpoint?.last_complete_until !== null && checkpoint?.last_complete_until !== undefined &&
  checkpoint.last_success_at !== null && (checkpoint.window_to === null || checkpoint.last_complete_until >= checkpoint.window_to);
/** 마지막으로 읽은 값이 지금 값이라고 말할 수 없는지. 시간의 기준은 두지 않는다(API.md §21). */
const staleRead = (connection: ReadConnection | undefined, checkpoint: ReadCheckpoint | undefined) => !connection || !["연결됨", "만료임박"].includes(connection.state) || connection.revoked_at !== null ||
  !checkpoint?.last_success_at || (checkpoint.last_observed_at !== null && checkpoint.last_observed_at > checkpoint.last_success_at);
/** 홈이 최근 값으로 보는 읽기. 홈의 확인 범위와 연결 확인의 지금 이름이 같은 판정을 쓴다(R471). */
export const currentRead = (connection: ReadConnection | undefined, checkpoint: ReadCheckpoint | undefined) => completeRead(checkpoint) && !staleRead(connection, checkpoint);

/** Stateless repository shared by the product, dashboard and subsequent home readers. */
export class ReadSourceRepository {
  async load(context: TenantContext, scope: "catalog" | "home_projection" | "connection_rows" = "catalog"): Promise<SourceFacts> {
    const { tx } = context;
    const asOf = (await sql<{ now: Date }>`select transaction_timestamp() as now`.execute(tx)).rows[0]!.now.toISOString();
    const products = await tx.selectFrom("products").selectAll()
      .select(sql<string>`to_char(products.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as("registered_sort_at")).orderBy("id").execute();
    const options = await tx.selectFrom("sale_options").selectAll().orderBy("id").execute();
    const listings = await tx.selectFrom("sales_listings").selectAll().orderBy("id").execute();
    const sources = await tx.selectFrom("sales_sources").selectAll().orderBy("id").execute();
    const mappings = await tx.selectFrom("mapping_rules").selectAll().orderBy("id").execute();
    const connections = await tx.selectFrom("channel_connections").selectAll().orderBy("id").execute();
    const checkpoints = await tx.selectFrom("collection_checkpoints as c").innerJoin("execution_scopes as s", "s.id", "c.scope_id")
      .select(["c.id", "s.connection_id", "c.operation_kind", "c.last_complete_until", "c.window_from", "c.window_to", "c.last_success_at", "c.last_observed_at"]).orderBy("c.id").execute();
    const activeSources = sources.filter(s => s.retired_at === null);
    const activeSourceIds = new Set(activeSources.map(s => s.id));
    const activeListings = listings.filter(l => l.retired_at === null && activeSourceIds.has(l.sales_source_id));
    const activeOptions = options.filter(o => o.retired_at === null);
    const activeProducts = products.filter(p => p.retired_at === null);
    const productIds = new Set(activeProducts.map(p => p.id));
    const activeMappings = mappings.filter(m => m.retired_at === null);
    const byOperation = (operations: readonly string[]): Coverage => {
      const remote = activeSources.filter(s => s.kind === "toss");
      if (!remote.length) return { state: "complete", asOf, stale: false };
      const required = remote.flatMap(s => {
        const connection = connections.find(c => c.sales_source_id === s.id);
        return operations.map(operation => ({ connection, checkpoint: checkpoints.find(c => c.connection_id === connection?.id && c.operation_kind === operation) }));
      });
      const observed = required.flatMap(r => r.checkpoint?.last_success_at ? [r.checkpoint.last_success_at] : []);
      const complete = required.every(r => completeRead(r.checkpoint)), stale = required.some(r => staleRead(r.connection, r.checkpoint));
      return { state: complete ? "complete" : observed.length ? "partial" : "uncollected",
        asOf: observed.length ? new Date(Math.min(...observed.map(d => d.getTime()))).toISOString() : null, stale: !complete || stale };
    };
    const listedNow = new Set(activeSources.filter(s => s.kind === "toss").flatMap(s => {
      const connection = connections.find(c => c.sales_source_id === s.id);
      return currentRead(connection, checkpoints.find(c => c.connection_id === connection?.id && c.operation_kind === "product.list")) ? [s.id] : [];
    }));
    const failedOrderCheckpointIds: string[] = [];
    let failedOrderSourceUnknown = false;
    for (const source of activeSources.filter(value => value.kind === "toss")) {
      const connection = connections.find(value => value.sales_source_id === source.id);
      const checkpoint = checkpoints.find(value => value.connection_id === connection?.id && value.operation_kind === "order.collect");
      if (!connection || !checkpoint) { failedOrderSourceUnknown = true; continue; }
      if (!["연결됨", "만료임박"].includes(connection.state) || connection.revoked_at !== null || checkpoint.last_success_at === null ||
        (checkpoint.last_observed_at !== null && checkpoint.last_observed_at > checkpoint.last_success_at) ||
        (checkpoint.window_to !== null && (checkpoint.last_complete_until === null || checkpoint.last_complete_until < checkpoint.window_to))) failedOrderCheckpointIds.push(checkpoint.id);
    }
    const coverage = { products: byOperation(["product.list"]), tasks: byOperation(["product.list", "order.collect", "claim.read"]),
      dispatches: byOperation(["order.collect", "claim.read"]), sales: byOperation(["order.collect", "claim.read"]) };
    // Only current access/active/redaction and coverage boundaries invalidate a snapshot.
    // Adding data or changing amounts/names does not re-sort its stored population.
    // Preserve the existing JSON digest byte for byte, so outstanding cursors still work.
    // PostgreSQL folds the ordered UUIDs into the digest without returning recipient rows.
    const beforeMask = ["owner-read-v1", products.filter(p => p.retired_at !== null).map(p => p.id),
      options.filter(o => o.retired_at !== null).map(o => o.id), listings.filter(l => l.retired_at !== null).map(l => l.id),
      sources.filter(s => s.retired_at !== null).map(s => s.id), connections.filter(c => c.revoked_at !== null || c.state === "해제됨").map(c => c.id),
      mappings.filter(m => m.retired_at !== null).map(m => m.id)];
    const afterMask = [Object.values(coverage).map(c => [c.state, c.stale]), failedOrderSourceUnknown,
      connections.map(c => [c.id, c.sales_source_id]), checkpoints.map(c => [c.id, c.connection_id])];
    const visibility = (await sql<{ digest: Buffer }>`
      select sha256(convert_to(${JSON.stringify(beforeMask).slice(0, -1)} || ',[' ||
        coalesce(string_agg(to_json(order_item_id)::text, ',' order by order_item_id), '') ||
        '],' || ${JSON.stringify(afterMask).slice(1)}, 'UTF8')) as digest
      from order_recipients where seller_id=${context.sellerId}::uuid
        and (masked_at is not null or mask_due_at<=clock_timestamp())`.execute(tx)).rows[0]!.digest;
    const common = { asOf, visibility, listedNow, failedOrderCheckpointIds, failedOrderSourceUnknown, options, listings: activeListings,
      sources: activeSources, mappings: activeMappings, connections, coverage };
    if (scope === "connection_rows") return { ...common, products: [], exceptions: [], targets: [] };

    const exceptions = await tx.selectFrom("exceptions").selectAll().where("seller_id", "=", context.sellerId).where("resolved_at", "is", null)
      .where("state", "in", ["열림", "긴급", "담당중", "미룸"]).orderBy("id").execute();
    if (scope === "home_projection") return { ...common, products: [], exceptions, targets: [] };
    const targets = exceptions.length ? await tx.selectFrom("exception_targets").selectAll().where("seller_id", "=", context.sellerId)
      .where(sql<boolean>`exception_id=any(${exceptions.map(e => e.id)}::uuid[])`).orderBy("id").execute() : [];
    const targetItems = [...new Set(targets.flatMap(target => target.order_item_id ?? []))];
    const itemOptions = targetItems.length ? await tx.selectFrom("order_items").select(["id", "sale_option_id"]).where("seller_id", "=", context.sellerId)
      .where(sql<boolean>`id=any(${targetItems}::uuid[])`).execute() : [];
    const optionById = new Map(options.map(o => [o.id, o]));
    const itemProduct = new Map(itemOptions.map(i => [i.id, i.sale_option_id ? optionById.get(i.sale_option_id)?.product_id : undefined]));
    const schedule = await tx.selectFrom("schedule_slots").select(["schedule_id", "local_time"])
      .where("enabled", "=", true).where("retired_at", "is", null).execute();
    const definitions = await tx.selectFrom("product_schedules").selectAll().execute();
    const optionsByProduct = new Map<string, typeof activeOptions>();
    for (const option of activeOptions) { const rows = optionsByProduct.get(option.product_id) ?? []; rows.push(option); optionsByProduct.set(option.product_id, rows); }
    const listingById = new Map(activeListings.map(l => [l.id, l])), sourceById = new Map(activeSources.map(s => [s.id, s]));
    const listingIdsByProduct = new Map<string, Set<string>>();
    // 상품 목록을 끝까지 읽은 적이 있는 판매처. 이번에 읽지 못했으면 마지막으로 읽은 값을 쓴다. 직접·SNS는 가져올 목록이 없어 늘 빠진다.
    const listedConnections = new Set(checkpoints.filter(c => c.operation_kind === "product.list" && c.last_success_at !== null && c.last_complete_until !== null).map(c => c.connection_id));
    const listedSources = new Set(connections.filter(c => listedConnections.has(c.id)).map(c => c.sales_source_id));
    // 판매 줄 없이 옵션을 골라 넣은 직접·SNS 주문도 연결이다. 옵션의 판매처 줄이 모두 중지·삭제됐으면 그 옵션은 팔지 않는 것이다(DB.md §22.5).
    const channelLines = new Map<string, boolean>();
    for (const mapping of activeMappings) {
      const line = listingById.get(mapping.listing_id);
      if (line && sourceById.get(line.sales_source_id)!.kind !== "manual") channelLines.set(mapping.sale_option_id, (channelLines.get(mapping.sale_option_id) ?? false) || sellsOn(line));
    }
    const directSources = new Map<string, Set<string>>();
    const manualSources = activeSources.filter(s => s.kind === "manual").map(s => s.id);
    const directOptions = activeOptions.filter(o => channelLines.get(o.id) !== false);
    // A historic direct sale still establishes a selling source. Only the existence of
    // one order per option/source pair affects the catalog.
    if (manualSources.length && directOptions.length) {
      const direct = (await sql<{ option_id: string; source_id: string }>`
        select o.option_id, s.source_id
        from unnest(${directOptions.map(o => o.id)}::uuid[]) as o(option_id)
        cross join unnest(${manualSources}::uuid[]) as s(source_id)
        cross join lateral (
          select 1 from order_items i where i.seller_id=${context.sellerId}::uuid
            and i.sale_option_id=o.option_id and i.sales_source_id=s.source_id
          limit 1
        ) as first_order`.execute(tx)).rows;
      for (const row of direct) {
        const productId = optionById.get(row.option_id)!.product_id;
        const ids = directSources.get(productId) ?? new Set<string>();
        ids.add(row.source_id);
        directSources.set(productId, ids);
      }
    }
    for (const mapping of activeMappings) {
      const option = optionById.get(mapping.sale_option_id);
      if (!option || option.retired_at !== null || !listingById.has(mapping.listing_id)) continue;
      const ids = listingIdsByProduct.get(option.product_id) ?? new Set<string>(); ids.add(mapping.listing_id); listingIdsByProduct.set(option.product_id, ids);
    }
    const exceptionById = new Map(exceptions.map(e => [e.id, e])), exceptionIdsByProduct = new Map<string, Set<string>>();
    for (const target of targets) {
      const product = target.order_item_id ? itemProduct.get(target.order_item_id) : undefined;
      if (!product || !exceptionById.has(target.exception_id)) continue;
      const ids = exceptionIdsByProduct.get(product) ?? new Set<string>(); ids.add(target.exception_id); exceptionIdsByProduct.set(product, ids);
    }
    const definitionById = new Map(definitions.map(d => [d.id, d])), slotsBySchedule = new Map<string, Set<string>>();
    for (const slot of schedule) { const times = slotsBySchedule.get(slot.schedule_id) ?? new Set<string>(); times.add(slot.local_time.slice(0, 5)); slotsBySchedule.set(slot.schedule_id, times); }
    const catalog: ProductFact[] = products.map(p => {
      const ownOptions = optionsByProduct.get(p.id) ?? [];
      const ownListings = [...listingIdsByProduct.get(p.id) ?? []].map(id => listingById.get(id)!);
      const ownExceptions = [...exceptionIdsByProduct.get(p.id) ?? []].map(id => exceptionById.get(id)!);
      const definition = p.default_schedule_id ? definitionById.get(p.default_schedule_id) : undefined;
      return { id: p.id, name: p.name, revision: safeInteger(p.mutation_revision), createdAt: p.registered_sort_at,
        lastCheckedAt: ownListings.some(l => l.observed_at) ? new Date(Math.min(...ownListings.flatMap(l => l.observed_at ? [l.observed_at.getTime()] : []))).toISOString() : null,
        optionCount: ownOptions.length, channels: [...new Set(ownListings.map(l => sourceById.get(l.sales_source_id)!.label))].sort(scalarCompare),
        sellingSources: sellingSources([...ownListings.filter(sellsOn).map(l => l.sales_source_id), ...directSources.get(p.id) ?? []], activeSources, listedSources),
        supplierId: p.default_supplier_id, scheduleTimes: definition?.enabled ? [...slotsBySchedule.get(definition.id) ?? []].sort() : [],
        todoCount: ownExceptions.length, urgentCount: ownExceptions.filter(isUrgent).length };
    });
    return { ...common, products: catalog.filter(p => productIds.has(p.id)), archivedProducts: catalog.filter(p => !productIds.has(p.id)), exceptions, targets };
  }

  async revenue(context: TenantContext, facts: SourceFacts, period: S["Period"], productIds?: string[], channel?: string): Promise<Map<string, S["Revenue"]>> {
    const rows = (await sql<{ product_id: string | null; amount: string | null; cost: string | null; difference: string | null; unknown: string; missing: string; canceled: string; returned: string }>`
      with period_orders as materialized (
        select o.seller_id, o.id, sale.sold_at
        from orders o
        join sales_sources src on src.seller_id=o.seller_id and src.id=o.sales_source_id
        cross join lateral (values (case when src.kind='toss' then o.ordered_at else o.paid_at end)) sale(sold_at)
        where o.seller_id=${context.sellerId}::uuid and o.paid_at is not null
          and sale.sold_at>=${period.from}::timestamptz and sale.sold_at<${period.to}::timestamptz
          ${channel ? sql`and src.label=${channel}` : sql``}
          ${productIds?.length === 1 ? sql`and o.id=any(array(
            select item.order_id
            from sale_options option join order_items item on item.seller_id=option.seller_id and item.sale_option_id=option.id
            where option.seller_id=${context.sellerId}::uuid and option.product_id=${productIds[0]}::uuid
          ))` : sql``}
      ), facts as materialized (
        -- Keep the product filter after the date-bounded order-item join. The
        -- cost of a confirmed sale is resolved once, using the same sale time.
        select opt.product_id, i.cancel_confirmed_at, i.return_confirmed_at, price.amount,
          case when price.amount is not null and i.cancel_confirmed_at is null and i.return_confirmed_at is null then
            (select c.amount_krw from so_option_cost_at(i.sale_option_id, o.sold_at) c) * i.quantity::numeric
          end as cost
        from period_orders o
        join order_items i on i.seller_id=o.seller_id and i.order_id=o.id
        left join sale_options opt on opt.seller_id=i.seller_id and opt.id=i.sale_option_id
        -- R157: the nullable text column has no approved producer/value registry yet.
        -- A non-NULL arbitrary basis is not evidence of a confirmed line-total formula.
        cross join (values (null::numeric)) price(amount)
        where i.external_order_type<>'EXCHANGE_REPLACEMENT'
      ) select product_id,
        sum(amount) filter(where cancel_confirmed_at is null and return_confirmed_at is null)::text as amount,
        sum(cost) filter(where amount is not null and cost is not null and cancel_confirmed_at is null and return_confirmed_at is null)::text as cost,
        sum(amount-cost) filter(where amount is not null and cost is not null and cancel_confirmed_at is null and return_confirmed_at is null)::text as difference,
        count(*) filter(where amount is null and cancel_confirmed_at is null and return_confirmed_at is null)::text as unknown,
        count(*) filter(where amount is not null and cost is null and cancel_confirmed_at is null and return_confirmed_at is null)::text as missing,
        count(*) filter(where cancel_confirmed_at is not null)::text as canceled,
        count(*) filter(where return_confirmed_at is not null)::text as returned
      from facts ${productIds ? sql`where product_id=any(${productIds}::uuid[])` : sql``}
      group by product_id`.execute(context.tx)).rows;
    const money = (amount: string | null) => amount === null ? null : { amount: safeInteger(amount), currency: "KRW" as const };
    const result = new Map<string, S["Revenue"]>();
    const aggregate = (parts: typeof rows): S["Revenue"] => {
      const sum = (key: "amount" | "cost" | "difference") => {
        const values = parts.flatMap(r => r[key] === null ? [] : [BigInt(r[key]!)]);
        if (values.length) return money(values.reduce((a, b) => a + b, 0n).toString());
        // No eligible sales is a confirmed zero only for complete coverage.
        return key === "amount" && !parts.some(r => Number(r.unknown)) && facts.coverage.sales.state === "complete" ? money("0") : null;
      };
      const count = (key: "unknown" | "missing" | "canceled" | "returned") => safeInteger(parts.reduce((n, r) => n + BigInt(r[key]), 0n));
      return { period, asOf: facts.asOf, salesAmount: sum("amount"), supplyCostAmount: sum("cost"), salesLessSupplyCost: sum("difference"),
        unknownAmountCount: count("unknown"), missingCostSaleCount: count("missing"), cancelCount: count("canceled"), returnCount: count("returned"), stale: facts.coverage.sales.stale };
    };
    const byProduct = new Map(rows.map(row => [row.product_id, row]));
    for (const id of productIds ?? facts.products.map(p => p.id)) {
      const row = byProduct.get(id);
      result.set(id, aggregate(row ? [row] : []));
    }
    result.set("seller", aggregate(rows));
    return result;
  }

  async workRevenue(context: TenantContext, facts: SourceFacts, channel?: string, includeArchived = false): Promise<Map<string, S["Revenue"]>> {
    const products = includeArchived ? [...facts.products, ...(facts.archivedProducts ?? [])] : facts.products;
    const result = await this.revenue(context, facts, kstPeriod(facts.asOf), products.map(product => product.id), channel);
    for (const product of products) product.workRevenue = result.get(product.id)!;
    return result;
  }

  connectionRows(facts: SourceFacts): { identity: S["ListingConnectionIdentity"]; members: Row<"sales_listings">[]; source: Row<"sales_sources"> }[] {
    const groups = new Map<string, Row<"sales_listings">[]>();
    for (const listing of facts.listings) {
      const key = JSON.stringify([listing.sales_source_id, listing.external_product_id === null ? "raw_name" : "external_id", listing.external_product_id ?? listing.product_name_raw, listing.option_text_raw]);
      const group = groups.get(key) ?? []; group.push(listing); groups.set(key, group);
    }
    return [...groups.values()].filter(g => g.some(l => ["발견됨", "제안있음"].includes(l.mapping_state))).map(members => {
      members.sort((a, b) => scalarCompare(a.id, b.id)); const l = members[0]!;
      return { members, source: facts.sources.find(s => s.id === l.sales_source_id)!, identity: l.external_product_id === null
        ? { kind: "product_name" as const, externalProductId: null, productNameRaw: l.product_name_raw, optionText: l.option_text_raw }
        : { kind: "external_product_id" as const, externalProductId: l.external_product_id, productNameRaw: null, optionText: l.option_text_raw } };
    }).sort((a, b) => scalarCompare(a.source.id, b.source.id) || scalarCompare(a.identity.kind, b.identity.kind) ||
      scalarCompare(a.identity.externalProductId ?? a.identity.productNameRaw!, b.identity.externalProductId ?? b.identity.productNameRaw!) || scalarCompare(a.identity.optionText, b.identity.optionText));
  }
}
