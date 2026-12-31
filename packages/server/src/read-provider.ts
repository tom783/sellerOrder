import { staleHomeTaskZero } from "@sellerorder/contracts";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";
import { digest, kstPeriod, scalarCompare, type ReadQuery } from "./read-request.ts";
import { ReadSourceRepository, type SourceFacts } from "./read-source.ts";
import { HomeReadRepository, type HomeFacts } from "./read-home.ts";
import { ReadSnapshotRepository } from "./read-snapshot.ts";
import { observed, restoredRevenue, safeInteger, type Coverage, type S } from "./read-model.ts";
import { HomeReader } from "./home-reader.ts";
import { DashboardReader } from "./read-dashboard.ts";
import type { Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import { liveHomeTaskCheckRows } from "./home-menu-source.ts";
import { classifiedHomeTasks, homeTaskClassifiedCoverage, homeTaskSourceCoverage, homeTaskTotals, storableHomeTasks } from "./home-task-summary.ts";

type FrozenProduct = Selectable<Database["read_snapshot_products"]> | Selectable<Database["read_snapshot_product_list_items"]>;
const loggedEvidenceKinds = new Set(["template_required_missing", "collection_delayed", "human_check_timeout", "canceled_shipment_claim"]);
const loggedCauseDomains = new Set(["listing", "batch", "job", "claim", "fulfillment", "order_item", "connection"]);

/** One composition for the existing owner entry point and future home HTTP handlers. */
export class ReadProvider {
  readonly source: ReadSourceRepository;
  readonly home: HomeReadRepository;
  readonly snapshots: ReadSnapshotRepository;
  readonly dashboard: DashboardReader;
  readonly homePages: HomeReader;
  constructor(source = new ReadSourceRepository(), home = new HomeReadRepository(), snapshots = new ReadSnapshotRepository(source, home)) {
    this.source = source; this.home = home; this.snapshots = snapshots; this.dashboard = new DashboardReader(source); this.homePages = new HomeReader(snapshots, this.dashboard);
  }
  private async snapshotFacts(context: TenantContext, scope?: "catalog" | "home_projection" | "connection_rows"): Promise<SourceFacts> {
    const facts = await this.source.load(context, scope);
    // Classification and route are frozen in the snapshot. Current access and
    // collection boundaries still enter every call to the binding and lock.
    facts.visibility = digest([facts.visibility.toString("hex"), facts.coverage.tasks.state, facts.coverage.tasks.stale]);
    return facts;
  }

  async homeRequest(context: TenantContext, query: ReadQuery): Promise<{ facts: SourceFacts; home?: HomeFacts }> {
    if (!query.snapshot && !query.cursor) return this.current(context);
    const needsCatalog = query.operation === "listProducts" || query.operation === "listHomeTasks" && query.view !== "rows";
    return { facts: await this.snapshotFacts(context, needsCatalog ? "catalog" : "home_projection") };
  }

  async current(context: TenantContext, options?: { includeExcluded: boolean }): Promise<{ facts: SourceFacts; home: HomeFacts }> {
    const facts = await this.snapshotFacts(context), home = await this.home.load(context, facts, options);
    const batchesWithItems = new Set(home.items.map(item => item.batch_id));
    const unknownRoutes = home.dispatches.filter(batch => batch.channel_snapshot !== "self" && batch.channel_snapshot !== "manual" && batch.channel_snapshot !== "trade_link"
      && batchesWithItems.has(batch.id) && batch.state !== "취소됨" && (batch.delivered_at === null || batch.state === "전달실패"));
    if (home.gaps.length) {
      // Stored free-text kinds may contain sensitive input; aggregate only bounded classifications.
      const counts: Record<string, number> = {};
      for (const gap of home.gaps) {
        const kind = loggedEvidenceKinds.has(gap.kind) ? gap.kind : "unclassified";
        const domain = loggedCauseDomains.has(gap.causeDomain) ? gap.causeDomain : "unclassified";
        const key = `${kind}:${domain}`;
        counts[key] = (counts[key] ?? 0) + 1;
      }
      console.warn(JSON.stringify({ event: "home_unclassified_evidence", count: home.gaps.length, counts }));
      facts.coverage.tasks = { state: "partial", asOf: facts.asOf, stale: true };
    } else if (facts.coverage.tasks.state !== "complete") {
      facts.coverage.tasks = { state: "partial", asOf: facts.asOf, stale: true };
    }
    if (unknownRoutes.length) {
      console.warn(JSON.stringify({ event: "home_unknown_dispatch_route", count: unknownRoutes.length, batchIds: unknownRoutes.map(batch => batch.id) }));
      facts.coverage.tasks = { state: "partial", asOf: facts.asOf, stale: true };
    }
    if (home.incompleteDispatchBatches?.length) {
      console.warn(JSON.stringify({ event: "home_incomplete_dispatch", count: home.incompleteDispatchBatches.length, batchIds: home.incompleteDispatchBatches }));
      facts.coverage.tasks = { state: "partial", asOf: facts.asOf, stale: true };
    }
    if (home.retryDeliverySetsDiffer) facts.coverage.tasks = { state: "partial", asOf: facts.asOf, stale: true };
    return { facts, home };
  }

  async getHomeSummary(context: TenantContext, query: ReadQuery) { const { facts, home } = await this.homeRequest(context, query); return this.homePages.summary(context, facts, query, home); }

  async getHomeMenuSummary(context: TenantContext): Promise<S["HomeMenuSummary"]> {
    const { facts, home } = await this.current(context, { includeExcluded: false });
    const { tasks, unconfirmed } = storableHomeTasks(home);
    const liveRows = await liveHomeTaskCheckRows(context, facts, tasks);
    const { rows, unclassified } = classifiedHomeTasks(liveRows, "home_unclassified_menu_tasks");
    const sourceCoverage = homeTaskSourceCoverage(facts.coverage.tasks, facts.asOf, home, unconfirmed);
    const totals = homeTaskTotals(rows, homeTaskClassifiedCoverage(sourceCoverage, unclassified));
    if (staleHomeTaskZero(totals)) return { urgent: { state: "uncollected", value: null, asOf: null, stale: true }, taskCheckState: "failed" };
    return { urgent: totals.urgent, taskCheckState: totals.taskCheckState };
  }
  async listHomeTasks(context: TenantContext, query: ReadQuery) {
    const { facts, home } = await this.homeRequest(context, query);
    return query.view === "rows" ? this.homePages.taskRows(context, facts, query, home) : this.homePages.tasks(context, facts, query, home);
  }
  async listHomeDispatches(context: TenantContext, query: ReadQuery) { const { facts, home } = await this.homeRequest(context, query); return this.homePages.dispatches(context, facts, query, home); }
  async listHomeProductSales(context: TenantContext, query: ReadQuery) { return this.homePages.sales(context, await this.snapshotFacts(context), query); }

  async listProducts(context: TenantContext, query: ReadQuery): Promise<S["ProductPage"]> {
    const { facts, home } = query.homeFilter ? await this.homeRequest(context, query) : { facts: await this.snapshotFacts(context) };
    const selection = await this.snapshots.select(context, facts, query, home);
    const position = selection.sort === "registered" ? "registered_position" : selection.sort === "work_priority" ? "work_position" : "urgent_position";
    const frozen = selection.root.kind === "products";
    let candidates: FrozenProduct[] = frozen ? await context.tx.selectFrom("read_snapshot_product_list_items").selectAll()
      .where("seller_id", "=", context.sellerId).where("snapshot_id", "=", selection.root.id).where(position, ">", String(selection.after)).orderBy(position).limit(query.limit + 1).execute()
      : await context.tx.selectFrom("read_snapshot_products").selectAll().where("snapshot_id", "=", selection.root.id).orderBy(position).execute();
    const tasks = await context.tx.selectFrom("read_snapshot_tasks").selectAll().where("snapshot_id", "=", selection.root.id).execute();
    const productsById = new Map([...facts.products, ...(facts.archivedProducts ?? [])].map(product => [product.id, product]));
    let pendingKnown = false;
    let pendingAttributionIncomplete = false;
    const pending = new Map<string, { group: "overdue" | "today" | "automatic"; pending: Set<string>; automatic: Set<string> }>();
    if (query.homeFilter === "today_dispatch") {
      const { model } = await this.homePages.model(context, facts, selection, { affectedScope: "none" });
      const rank = { overdue: 0, today: 1, automatic: 2 } as const;
      pendingKnown = model.dispatchKnown;
      pendingAttributionIncomplete = model.pendingAttributionIncomplete;
      if (model.dispatchReadable) for (const dispatch of model.dispatches) {
        const group = dispatch.row.group;
        if (group !== "overdue" && group !== "today" && group !== "automatic") continue;
        for (const order of dispatch.orders) {
          if (!order.productId) continue;
          const entry = pending.get(order.productId) ?? { group, pending: new Set<string>(), automatic: new Set<string>() };
          if (rank[group] < rank[entry.group]) entry.group = group;
          (group === "automatic" ? entry.automatic : entry.pending).add(order.id);
          pending.set(order.productId, entry);
        }
      }
    }
    if (query.q) candidates = candidates.filter(p => p.normalized_name.includes(query.q!));
    if (query.salesChannel && !frozen) candidates = candidates.filter(p => productsById.get(p.product_id)?.channels.includes(query.salesChannel!));
    if (query.homeFilter) {
      const ids = query.homeFilter === "today_dispatch" ? new Set(pending.keys())
        : new Set(tasks.filter(t => query.homeFilter === "urgent" ? t.urgent : !t.urgent).flatMap(t => t.product_ids));
      candidates = candidates.filter(p => ids.has(p.product_id));
    }
    if (query.homeFilter === "today_dispatch") {
      const rank = { overdue: 0, today: 1, automatic: 2 } as const;
      candidates.sort((a, b) => rank[pending.get(a.product_id)!.group] - rank[pending.get(b.product_id)!.group]
        || scalarCompare(a.product_name.normalize("NFC"), b.product_name.normalize("NFC")) || scalarCompare(a.product_id, b.product_id));
    }
    const total = candidates.length;
    const remaining = query.homeFilter === "today_dispatch" ? candidates.slice(selection.after) : candidates.filter(p => safeInteger(p[position]) > selection.after);
    const page = remaining.slice(0, query.limit + 1), hasMore = page.length > query.limit, visible = page.slice(0, query.limit);
    const revenue = frozen ? null : await this.source.revenue(context, facts, selection.period, visible.map(p => p.product_id), query.salesChannel);
    const workPeriod = { ...kstPeriod(selection.root.as_of.toISOString()), from: selection.root.work_from.toISOString(), to: selection.root.work_to.toISOString() };
    const items: S["Product"][] = visible.map(row => {
      const current = productsById.get(row.product_id);
      if (!current) throw new ApiError("INVALID_CURSOR");
      return { id: row.product_id, revision: current.revision, name: row.product_name, thumbnailUrl: null, optionCount: current.optionCount,
        salesChannels: current.channels, todoCount: "todo_count" in row ? safeInteger(row.todo_count) : current.todoCount, urgentCount: "urgent_count" in row ? safeInteger(row.urgent_count) : current.urgentCount,
        revenue: frozen ? restoredRevenue(row.display_revenue, selection.period, selection.root.as_of.toISOString()) : revenue!.get(row.product_id)!, fulfillment: { supplierId: current.supplierId, scheduleTimes: current.scheduleTimes, timezone: "Asia/Seoul", inheritProductDefaults: false },
        lastCheckedAt: row.last_checked_at?.toISOString() ?? null, stale: facts.coverage.products.stale,
        ...(query.homeFilter === "today_dispatch" ? { pendingDispatch: { group: pending.get(row.product_id)!.group, pendingOrderCount: pending.get(row.product_id)!.pending.size,
          automaticOrderCount: pending.get(row.product_id)!.automatic.size, archived: "archived" in row && row.archived === true } } : {}),
        ...(selection.sort === "work_priority" ? { workSortRevenue: restoredRevenue(row.work_revenue, workPeriod, selection.root.as_of.toISOString()) } : {}) };
    });
    const result: S["ProductPage"] = { items, asOf: frozen ? selection.root.as_of.toISOString() : facts.asOf, hasMore,
      nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, query.homeFilter === "today_dispatch" ? selection.after + visible.length : safeInteger(visible.at(-1)![position])) : null,
      connectionSummary: await this.snapshots.connectionSummary(context, selection.root),
      ...(selection.sort === "work_priority" ? { workSort: { sort: "work_priority", period: workPeriod } } : {}) };
    if (query.homeFilter === "today_dispatch") {
      const end = selection.after + visible.length;
      const completed = (group: "overdue" | "today" | "automatic") => pendingKnown && candidates.every((row, index) => pending.get(row.product_id)!.group !== group || index < end);
      result.dispatchGroups = { overdue: completed("overdue"), today: completed("today"), automatic: completed("automatic") };
    }
    if (query.homeFilter) {
      const dataset = query.homeFilter === "today_dispatch" ? "dispatches" : "tasks";
      const records = await context.tx.selectFrom("read_snapshot_coverage").selectAll().where("snapshot_id", "=", selection.root.id).where("dataset", "in", ["products", dataset]).where("checkpoint_id", "is", null).execute();
      const complete = records.every(r => r.state === "complete") && (query.homeFilter !== "today_dispatch" || (pendingKnown && !pendingAttributionIncomplete)), any = records.some(r => r.state !== "uncollected");
      const coverage: Coverage = { state: complete ? "complete" : any ? "partial" : "uncollected", asOf: complete ? selection.root.as_of.toISOString() : null, stale: records.some(r => r.stale) || !complete };
      const taskRecord = records.find(r => r.dataset === "tasks");
      const taskCoverage: Coverage = taskRecord ? { state: taskRecord.state, asOf: taskRecord.observed_as_of?.toISOString() ?? null, stale: taskRecord.stale } : coverage;
      const unrelated = tasks.filter(t => t.relation === "unrelated" && (query.homeFilter === "urgent" ? t.urgent : !t.urgent)).length;
      result.homeSelection = { filter: query.homeFilter, snapshot: selection.token, asOf: selection.root.as_of.toISOString(), date: new Date(selection.root.as_of.getTime() + 9 * 3_600_000).toISOString().slice(0, 10),
        coverage: coverage.state, total: observed(total, coverage), unrelatedTodos: query.homeFilter === "today_dispatch" ? null : observed(unrelated, taskCoverage) };
    }
    return result;
  }

  async listConnectionRows(context: TenantContext, query: ReadQuery): Promise<S["ListingConnectionRowPage"]> {
    const facts = await this.snapshotFacts(context, "connection_rows"), selection = await this.snapshots.select(context, facts, query);
    const page = await context.tx.selectFrom("read_snapshot_connection_rows").selectAll().where("snapshot_id", "=", selection.root.id)
      .where("position", ">", String(selection.after)).orderBy("position").limit(query.limit + 1).execute();
    const hasMore = page.length > query.limit, visible = page.slice(0, query.limit), order = ["발견됨", "제안있음", "연결됨", "재확인필요"] as const;
    const items: S["ListingConnectionRow"][] = visible.map(row => {
      const representative = facts.listings.find(l => l.id === row.representative_listing_id), source = facts.sources.find(s => s.id === row.sales_source_id);
      if (!representative || !source) throw new ApiError("INVALID_CURSOR");
      // Legacy payloads drain before the reader opens. The existing safe503 path is
      // still required if one reaches the reader; never reconstruct historical input.
      if (row.key_domain === "external_id" && row.external_product_id === null) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      const members = row.members as { listing_id: string; mapping_state: S["MapState"] }[];
      return { id: row.id, salesSourceId: row.sales_source_id, salesChannel: source.label, displayProductName: row.display_product_name,
        identity: row.key_domain === "external_id" ? { kind: "external_product_id", externalProductId: row.external_product_id, productNameRaw: null, optionText: row.option_text }
          : { kind: "product_name", externalProductId: null, productNameRaw: row.display_product_name, optionText: row.option_text },
        memberCount: members.length, mappingStates: order.filter(state => members.some(m => m.mapping_state === state)), waitingOrderCount: safeInteger(row.waiting_order_count) };
    });
    return { items, asOf: selection.root.as_of.toISOString(), connectionSummary: await this.snapshots.connectionSummary(context, selection.root), hasMore,
      nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, safeInteger(visible.at(-1)!.position)) : null };
  }
}
