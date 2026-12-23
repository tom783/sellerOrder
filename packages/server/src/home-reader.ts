import type { Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import type { SourceFacts } from "./read-source.ts";
import type { ReadQuery } from "./read-request.ts";
import { kstPeriod } from "./read-request.ts";
import type { ReadSnapshotRepository, SnapshotSelection } from "./read-snapshot.ts";
import type { DashboardReader } from "./read-dashboard.ts";
import { HomeReadModel } from "./home-read-model.ts";
import { observed, restoredRevenue, safeInteger, type Coverage, type S } from "./read-model.ts";
import { ApiError } from "./problem.ts";

type Task = Selectable<Database["read_snapshot_tasks"]>;
const reasons: Record<string, string> = {
  mapping: "판매와 상품의 연결을 확인해 주세요.", batch_confirmation: "발주 확인 응답을 확인해 주세요.",
  kakao_delivery_confirmation: "발주서 카톡 전달을 확인해 주세요.", supplier_upload_manual: "발주서 업로드의 사람 확인이 필요합니다.",
  claim_confirmation: "클레임 처리를 확인해 주세요.", template_input: "필수 입력 칸을 확인해 주세요.",
  supplier_resolution: "품절 상품의 발주를 확인해 주세요.", tracking_input: "송장을 확인해 주세요.",
  tracking_confirmation: "송장 반영을 확인해 주세요.", canceled_shipment: "취소된 주문의 출고를 확인해 주세요.",
  collection_retry: "수집 지연을 확인해 주세요.", job_confirmation: "판매처 작업의 사람 확인이 필요합니다.",
};

/** Public projections consume the common authorized source and persisted snapshots. */
export class HomeReader {
  readonly snapshots: ReadSnapshotRepository;
  readonly dashboard: DashboardReader;
  constructor(snapshots: ReadSnapshotRepository, dashboard: DashboardReader) { this.snapshots = snapshots; this.dashboard = dashboard; }

  async coverage(context: TenantContext, selection: SnapshotSelection, dataset: "products" | "tasks" | "dispatches" | "sales"): Promise<Coverage> {
    const row = await context.tx.selectFrom("read_snapshot_coverage").selectAll().where("snapshot_id", "=", selection.root.id).where("dataset", "=", dataset).executeTakeFirstOrThrow();
    return { state: row.state, asOf: row.observed_as_of?.toISOString() ?? null, stale: row.stale };
  }

  async model(context: TenantContext, facts: SourceFacts, selection: SnapshotSelection) {
    const rows = await context.tx.selectFrom("read_snapshot_tasks").selectAll().where("snapshot_id", "=", selection.root.id).orderBy("position").execute();
    const products = await context.tx.selectFrom("read_snapshot_products").selectAll().where("snapshot_id", "=", selection.root.id).execute();
    const orderItems = await context.tx.selectFrom("order_items").select(["id", "listing_id"]).execute();
    const claims = await context.tx.selectFrom("claims").select(["id", "order_item_id"]).execute();
    const project = (row: Task): S["HomeTask"] => {
      const target: S["HomeTaskTarget"] = { kind: row.target_kind === "mapping_group" ? "listing_connection" : ["collection_scope", "operation_scope"].includes(row.target_kind) ? "connection" : row.target_kind as S["HomeTaskTarget"]["kind"], id: row.target_id, salesSourceId: null, listingIdentity: null };
      if (row.target_kind === "mapping_group") {
        const listing = facts.listings.find(l => l.id === row.listing_ids[0]);
        if (!listing) throw new ApiError("INVALID_CURSOR");
        target.salesSourceId = listing.sales_source_id;
        target.listingIdentity = listing.external_product_id === null
          ? { kind: "product_name", externalProductId: null, productNameRaw: listing.product_name_raw, optionText: listing.option_text_raw }
          : { kind: "external_product_id", externalProductId: listing.external_product_id, productNameRaw: null, optionText: listing.option_text_raw };
      }
      if (row.target_kind === "collection_scope") target.scope = { kind: "read", readKind: row.operation_kind as S["CollectionDelayScope"]["readKind"] };
      if (row.target_kind === "operation_scope") target.scope = { kind: "job", jobKind: row.operation_kind as S["Job"]["kind"] };
      const evidence = facts.exceptions.filter(e => row.exception_ids.includes(e.id));
      const affected = new Set(facts.targets.filter(t => row.exception_ids.includes(t.exception_id) && t.order_item_id !== null).map(t => t.order_item_id!));
      if (row.target_kind === "order_item") affected.add(row.target_id!);
      if (row.target_kind === "claim") { const claim = claims.find(c => c.id === row.target_id); if (claim) affected.add(claim.order_item_id); }
      if (row.target_kind === "mapping_group") for (const item of orderItems) if (item.listing_id && row.listing_ids.includes(item.listing_id)) affected.add(item.id);
      if (row.target_kind === "batch") for (const line of batches.find(b => b.id === row.target_id)?.lines ?? []) affected.add(line.orderItemId);
      if (!reasons[row.action_key]) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      return { id: row.id, processingAction: row.action_key, target, category: row.category, urgent: row.urgent, relation: row.relation,
        products: row.product_ids.map(id => { const product = products.find(p => p.product_id === id); if (!product) throw new ApiError("INVALID_CURSOR"); return { productId: id, productName: product.product_name, salesOptionId: null, optionName: null }; }),
        state: row.urgent ? "긴급" : evidence.length && evidence.every(e => e.state === "미룸") ? "미룸" : evidence.some(e => e.state === "담당중") ? "담당중" : "열림",
        dueAt: row.due_at?.toISOString() ?? null, reason: reasons[row.action_key]!, affectedCount: affected.size || row.listing_ids.length || 1,
        // A home read offers navigation; it never invents a write capability.
        actions: [] };
    };
    const dispatches = await context.tx.selectFrom("read_snapshot_dispatches").selectAll().where("snapshot_id", "=", selection.root.id).orderBy("scheduled_at").orderBy("batch_id").execute();
    const items = await context.tx.selectFrom("read_snapshot_dispatch_items").selectAll().where("snapshot_id", "=", selection.root.id).execute();
    const dispatchSources = dispatches.length ? await context.tx.selectFrom("purchase_orders").select(["id", "mode_snapshot", "channel_snapshot"])
      .where("seller_id", "=", context.sellerId).where("id", "in", dispatches.map(row => row.batch_id)).execute() : [];
    const batches = await this.dashboard.batches(context, [...new Set([...dispatches.map(b => b.batch_id), ...rows.filter(t => t.target_kind === "batch").map(t => t.target_id!)])]);
    const taskCoverage = await this.coverage(context, selection, "tasks"), dispatchCoverage = await this.coverage(context, selection, "dispatches");
    const model = new HomeReadModel({ snapshot: selection.token, asOf: selection.root.as_of.toISOString(), taskCoverage: taskCoverage.state, dispatchCoverage: dispatchCoverage.state,
      taskAsOf: taskCoverage.asOf, dispatchAsOf: dispatchCoverage.asOf, taskStale: taskCoverage.stale, dispatchStale: dispatchCoverage.stale,
      connectionSummary: await this.snapshots.connectionSummary(context, selection.root), tasks: rows.map(row => ({ task: project(row), affectedIds: [] })),
      dispatches: dispatches.map(row => {
        const batch = batches.find(b => b.id === row.batch_id); if (!batch) throw new ApiError("INVALID_CURSOR");
        const included = items.filter(i => i.batch_id === row.batch_id);
        const source = dispatchSources.find(value => value.id === row.batch_id);
        if (!source) throw new ApiError("INVALID_CURSOR");
        const mode = source.mode_snapshot, channel = source.channel_snapshot;
        const deliveryMethod = channel === "trade_link" ? "system" : channel === "manual" ? "manual_file" : channel === "self" ? "self" : "unknown";
        const supportedChannels: readonly string[] = ["portal_notification", "email_file", "supplier_platform", "kakao_link", "kakao_excel", "manual", "trade_link", "self"];
        const projectedChannel = (supportedChannels.includes(channel) ? channel : "unknown") as S["HomeDispatchBatch"]["channel"];
        return { sendMode: mode === "review" || mode === "automatic" ? mode : "unknown" as const, deliveryMethod,
          batch: { ...batch, channel: projectedChannel, scheduledAt: row.scheduled_at.toISOString(), state: row.batch_state as S["Batch"]["state"], deliveredAt: row.delivered_at?.toISOString() ?? null,
          lines: batch.lines.map(line => ({ ...line, included: included.some(i => i.order_item_id === line.orderItemId) })) },
          orders: included.map(i => ({ id: i.order_item_id, productId: i.product_id, included: true, moved: false })) };
      }) });
    // Persisted positions, not mutable display state, govern every subsequent page.
    return { model, tasks: rows.map(row => ({ position: safeInteger(row.position), task: project(row) })) };
  }

  async summary(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<S["HomeSummary"]> {
    const selection = await this.snapshots.select(context, facts, query);
    const { model } = await this.model(context, facts, selection);
    return { ...model.summary(), reviewSendOrderCount: model.reviewSendOrderCount(), unknownSendOrderCount: model.unknownSendOrderCount() };
  }
  async tasks(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<S["HomeTaskPage"]> {
    const selection = await this.snapshots.select(context, facts, query), { model, tasks } = await this.model(context, facts, selection);
    const filter = query.filter!, scope = query.scope ?? "all", category = query.category ?? null;
    const all = tasks.filter(({ task }) => (filter === "all" || task.urgent === (filter === "urgent")) && (scope !== "unrelated" || task.relation === "unrelated") && (!category || task.category === category));
    const page = all.filter(r => r.position > selection.after).slice(0, query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    const coverage = await this.coverage(context, selection, "tasks");
    return { snapshot: selection.token, asOf: model.input.asOf, coverage: coverage.state, filter, scope, category, total: observed(all.length, coverage), items: visible.map(r => r.task), hasMore,
      nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, visible.at(-1)!.position) : null };
  }
  async dispatches(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<S["HomeDispatchPage"]> {
    const selection = await this.snapshots.select(context, facts, query), { model } = await this.model(context, facts, selection);
    const all = model.dispatches, page = all.slice(selection.after, selection.after + query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    const coverage = await this.coverage(context, selection, "dispatches");
    return { snapshot: selection.token, asOf: model.input.asOf, coverage: coverage.state, total: observed(all.length, coverage), todayDispatch: model.summary().todayDispatch, reviewSendOrderCount: model.reviewSendOrderCount(), unknownSendOrderCount: model.unknownSendOrderCount(),
      items: visible.map(r => r.row), hasMore, nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, selection.after + visible.length) : null };
  }
  async sales(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<S["HomeProductSalesPage"]> {
    const selection = await this.snapshots.select(context, facts, query), coverage = await this.coverage(context, selection, "sales"), products = await this.coverage(context, selection, "products");
    const position = selection.sort === "registered" ? "registered_position" : selection.sort === "work_priority" ? "work_position" : "urgent_position";
    const rows = await context.tx.selectFrom("read_snapshot_products").selectAll().where("snapshot_id", "=", selection.root.id).orderBy(position).execute();
    const asOf = selection.root.as_of.toISOString(), period = selection.period;
    const workPeriod = { ...kstPeriod(asOf), from: selection.root.work_from.toISOString(), to: selection.root.work_to.toISOString() };
    const all = rows.map(row => ({ position: safeInteger(row[position]), revenue: restoredRevenue(row.display_revenue, period, asOf) }));
    const page = rows.filter(row => safeInteger(row[position]) > selection.after).slice(0, query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    return { snapshot: selection.token, asOf, scope: "visible_products", period, sort: selection.sort, coverage: coverage.state, productCount: observed(rows.length, products),
      ...(selection.sort === "work_priority" ? { workSort: { sort: "work_priority", period: workPeriod } } : {}),
      totals: coverage.state === "uncollected" ? null : currentProviderTotals(all.map(r => r.revenue), period, asOf, coverage),
      items: visible.map(row => ({ productId: row.product_id, productName: row.product_name, coverage: coverage.state, revenue: coverage.state === "uncollected" ? null : restoredRevenue(row.display_revenue, period, asOf), lastCheckedAt: row.last_checked_at?.toISOString() ?? null,
        ...(selection.sort === "work_priority" ? { workSortRevenue: restoredRevenue(row.work_revenue, workPeriod, asOf) } : {}) })),
      hasMore, nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, safeInteger(visible.at(-1)![position])) : null };
  }
}

function currentProviderTotals(rows: S["Revenue"][], period: S["Period"], asOf: string, coverage: Coverage): S["Revenue"] {
  const amount = (key: "salesAmount" | "supplyCostAmount" | "salesLessSupplyCost") => {
    const values = rows.flatMap(row => row[key] === null ? [] : [BigInt(row[key]!.amount)]);
    return values.length ? { amount: safeInteger(values.reduce((n, v) => n + v, 0n)), currency: "KRW" as const }
      : !rows.length && coverage.state === "complete" ? { amount: 0, currency: "KRW" as const } : null;
  };
  const count = (key: "unknownAmountCount" | "missingCostSaleCount" | "cancelCount" | "returnCount") => safeInteger(rows.reduce((n, row) => n + BigInt(row[key]), 0n));
  // R157: every eligible sale in this provider has an unapproved amount. Empty
  // products' confirmed zero rows are not confirmed sales. T277-95 must supply
  // an eligible confirmed-sale count before introducing confirmed amounts/zero sales.
  const unknown = count("unknownAmountCount");
  return { period, asOf, salesAmount: unknown ? null : amount("salesAmount"), supplyCostAmount: unknown ? null : amount("supplyCostAmount"), salesLessSupplyCost: unknown ? null : amount("salesLessSupplyCost"), unknownAmountCount: unknown, missingCostSaleCount: count("missingCostSaleCount"), cancelCount: count("cancelCount"), returnCount: count("returnCount"), stale: coverage.stale || rows.some(row => row.stale) };
}
