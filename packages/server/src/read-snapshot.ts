import { randomBytes, randomUUID } from "node:crypto";
import { sql, type Selectable } from "kysely";
import type { Database, JsonValue } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { ApiError } from "./problem.ts";
import { snapshotWrite } from "./snapshot-write.ts";
import { ReadSourceRepository, type SourceFacts } from "./read-source.ts";
import { HomeReadRepository, type HomeFacts } from "./read-home.ts";
import { earliestNextDispatch } from "./home-next-dispatch.ts";
import { kstPeriod, readFingerprint, scalarCompare, type ProductSort, type ReadQuery } from "./read-request.ts";
import { countsRemaining, currentSources, readProductReadiness, type TaskSources } from "./home-catalog-sql.ts";
import { unknownValues, type TaskValues } from "./home-task-facts.ts";
import { homeTaskSourceCoverage, storableHomeTasks } from "./home-task-summary.ts";
import { orderedProducts, safeInteger, storedRevenue, type Coverage, type S } from "./read-model.ts";

type TokenKind = Selectable<Database["read_snapshot_tokens"]>["kind"];
type Dataset = Selectable<Database["read_snapshot_coverage"]>["dataset"];
export interface ReadRoot {
  id: string; kind: "home" | "sales" | "connection_rows" | "products"; as_of: Date; expires_at: Date; work_from: Date; work_to: Date; mvcc_snapshot: string;
  display_from: Date | null; display_to: Date | null; connection_token_id: string | null; connection_row_count: string | null;
  /** 이번 발주에서 빠진 주문의 수. null은 확인하지 못함이고 0은 확인된 0건이다. */
  excluded_order_count: string | null;
  /** DB.md §30.7. 상태가 null이면 다음 발주를 기록하기 전에 만든 root다. */
  next_dispatch_state: S["NextDispatch"]["state"] | null;
  next_dispatch_at: Date | null;
  next_dispatch_reason: NonNullable<S["NextDispatch"]["reason"]> | null;
  request_fingerprint_salt: Buffer; request_fingerprint_version: number;
}
interface CursorBinding {
  scope_token_id: string; period_from: Date | null; period_to: Date | null; sort: ProductSort | null;
  request_fingerprint_salt: Buffer | null; request_fingerprint_version: number;
}
export interface SnapshotSelection {
  root: ReadRoot; token: string; after: number; period: S["Period"]; sort: ProductSort;
}

const INSERT_BATCH_SIZE = 500;
/** 줄이 수백인 표를 인자 하나로 넣는다. 열 목록은 첫 줄의 키다. 모든 줄이 같은 키를 가져야 한다. */
async function insertJson(context: TenantContext, table: string, rows: Record<string, unknown>[], columns: string[]): Promise<void> {
  const list = sql.join(columns.map(column => sql.ref(column)));
  await sql`insert into ${sql.table(table)}(${list}) select ${list} from jsonb_populate_recordset(null::${sql.table(table)},${JSON.stringify(rows)}::jsonb)`.execute(context.tx);
}

function* batches<T>(rows: T[]): Generator<T[]> {
  for (let offset = 0; offset < rows.length; offset += INSERT_BATCH_SIZE) yield rows.slice(offset, offset + INSERT_BATCH_SIZE);
}

const priorColumns = (prior: NonNullable<TaskValues["priorReturn"]> | null) => prior === null || prior === "none" ? { prior_return_type: prior, prior_return_supplier_id: null, prior_return_self_ship: null }
  : { prior_return_type: prior.type, prior_return_supplier_id: prior.supplierId, prior_return_self_ship: prior.supplierId === null ? true : null };
/** read_snapshot_tasks에 고정하는 열(DB.md §30.3). null은 모름이거나 그 할 일이 가질 수 없는 값이다. */
const storedValues = (v: TaskValues) => ({ badge_kind: v.badgeKind, deadline_kind: v.deadlineKind, due_date_only: v.dueDateOnly, ordered_at: v.orderedAt,
  missing_fields: v.missingFields, claim_type: v.claimType, claim_state: v.claimState, claim_shipped: v.claimShipped, claim_task: v.claimTask, claim_id: v.claimId,
  supplier_answer_state: v.supplierAnswer?.state ?? null, supplier_answer_result: v.supplierAnswer?.result ?? null, supplier_answered_at: v.supplierAnswer?.answeredAt ?? null, detail_supplier_id: v.supplierId,
  waiting_order_count: v.waiting ? String(v.waiting.count) : null, earliest_shipping_due_at: v.waiting?.earliest ?? null, last_collected_at: v.lastCollectedAt, replacement_state: v.replacement,
  shipment_id: v.shipment?.id ?? null, order_revision: v.shipment?.orderRevision ?? null,
  sent_outside_connection: v.sentOutsideConnection ?? null, send_back_self_ship: v.sendBackSelfShip ?? null,
  ...priorColumns(v.priorReturn ?? null) });

function snapshotError(error: unknown): never {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "22023") throw new ApiError("INVALID_CURSOR");
  if (code === "P0002") throw new ApiError("CURSOR_EXPIRED");
  throw error;
}

/** Internal reusable writer/reader. Only closed public projections may leave this boundary. */
export class ReadSnapshotRepository {
  readonly source: ReadSourceRepository;
  readonly homeSource: HomeReadRepository;
  readonly sources: TaskSources;
  constructor(source = new ReadSourceRepository(), homeSource = new HomeReadRepository(), sources = currentSources) { this.source = source; this.homeSource = homeSource; this.sources = sources; }

  async createRoot(context: TenantContext, facts: SourceFacts, kind: ReadRoot["kind"], connectionToken: string | null = null, period?: S["Period"], home?: {
    excludedCount: number | null; nextDispatch: S["NextDispatch"];
  }): Promise<ReadRoot> {
    // T277-94 v2: independently generated once for every root, including SCR-05.
    const salt = randomBytes(32);
    return (await sql<ReadRoot>`insert into read_snapshots(seller_id,actor_user_id,kind,visibility_digest,connection_token_id,display_from,display_to,request_fingerprint_salt,excluded_order_count,
      next_dispatch_state,next_dispatch_at,next_dispatch_reason)
      values(${context.sellerId}::uuid,${context.actor.id}::uuid,${kind},${facts.visibility},${connectionToken}::uuid,
        ${kind === "sales" || kind === "products" ? period?.from ?? null : null}::timestamptz,${kind === "sales" || kind === "products" ? period?.to ?? null : null}::timestamptz,${salt},${home?.excludedCount ?? null}::bigint,
        ${home?.nextDispatch.state ?? null},${home?.nextDispatch.at ?? null}::timestamptz,${home?.nextDispatch.reason ?? null}) returning *`.execute(context.tx)).rows[0]!;
  }

  async coverage(context: TenantContext, root: ReadRoot, dataset: Dataset, coverage: Coverage): Promise<void> {
    await context.tx.insertInto("read_snapshot_coverage").values({ seller_id: context.sellerId, snapshot_id: root.id, dataset, state: coverage.state,
      observed_as_of: coverage.asOf === null ? null : new Date(coverage.asOf), stale: coverage.stale }).execute();
  }

  async namespace(context: TenantContext, root: ReadRoot, query?: ReadQuery): Promise<string> {
    if (root.kind === "products") {
      const id = randomUUID(), period = { from: root.display_from!.toISOString(), to: root.display_to!.toISOString() }, sort = query!.sort ?? "urgent_first";
      const request = readFingerprint(query!, root.request_fingerprint_salt, id, period, sort);
      return (await sql<{ id: string }>`insert into read_snapshot_tokens(id,seller_id,snapshot_id,kind,request_digest,period_from,period_to,sort)
        values(${id}::uuid,${context.sellerId}::uuid,${root.id}::uuid,'product_list',${request},${period.from}::timestamptz,${period.to}::timestamptz,${sort}) returning id`.execute(context.tx)).rows[0]!.id;
    }
    const period = root.kind === "sales" ? { ...kstPeriod(root.as_of.toISOString()), from: root.display_from!.toISOString(), to: root.display_to!.toISOString() } : null;
    const request = root.kind === "sales" ? readFingerprint(query!, root.request_fingerprint_salt, null, period, query!.sort ?? "urgent_first") : null;
    return (await context.tx.insertInto("read_snapshot_tokens").values({ seller_id: context.sellerId, snapshot_id: root.id,
      kind: root.kind === "home" ? "home" : root.kind === "sales" ? "product_sales" : "listing_connection_rows", request_digest: request,
      ...(root.kind === "sales" ? { sort: query!.sort ?? "urgent_first" } : {}) }).returning("id").executeTakeFirstOrThrow()).id;
  }

  async connectionRows(context: TenantContext, facts: SourceFacts): Promise<{ root: ReadRoot; token: string }> {
    const root = await this.createRoot(context, facts, "connection_rows");
    const groups = this.source.connectionRows(facts);
    const listings = groups.flatMap(group => group.members.map(member => member.id));
    const waiting = listings.length ? await context.tx.selectFrom("fulfillment_runs as f")
      .innerJoin("order_items as i", join => join.onRef("i.seller_id", "=", "f.seller_id").onRef("i.id", "=", "f.order_item_id"))
      .select(["i.id", "i.listing_id"]).where("f.seller_id", "=", context.sellerId)
      .where("f.ended_at", "is", null).where("f.state", "in", ["매칭필요", "발주대기"])
      .where(sql<boolean>`i.listing_id=any(${listings}::uuid[])`).execute() : [];
    const waitingByListing = new Map<string, Set<string>>();
    for (const item of waiting) if (item.listing_id) { const ids = waitingByListing.get(item.listing_id) ?? new Set<string>(); ids.add(item.id); waitingByListing.set(item.listing_id, ids); }
    const rows = groups.map((g, index) => ({ seller_id: context.sellerId, snapshot_id: root.id,
      sales_source_id: g.source.id, key_domain: g.identity.kind === "external_product_id" ? "external_id" as const : "raw_name" as const,
      external_product_id: g.identity.externalProductId,
      representative_listing_id: g.members[0]!.id, display_product_name: g.members[0]!.product_name_raw, option_text: g.identity.optionText, position: String(index + 1),
      waiting_order_count: String(new Set(g.members.flatMap(m => [...waitingByListing.get(m.id) ?? []])).size),
      members: sql<JsonValue>`${JSON.stringify(g.members.map(m => ({ listing_id: m.id, mapping_state: m.mapping_state })))}::jsonb` }));
    for (const batch of batches(rows)) await context.tx.insertInto("read_snapshot_connection_rows").values(batch).execute();
    // This covers the complete current DB group population, not uncollected remote data.
    await this.coverage(context, root, "connection_rows", { state: "complete", asOf: facts.asOf, stale: false });
    return { root, token: await this.namespace(context, root) };
  }

  async products(context: TenantContext, root: ReadRoot, facts: SourceFacts, display?: Map<string, S["Revenue"]>, selling?: Awaited<ReturnType<typeof readProductReadiness>>): Promise<void> {
    const population = root.kind === "home" ? [...facts.products, ...(facts.archivedProducts ?? [])] : facts.products;
    if (!population.length) return;
    const registered = orderedProducts(population, "registered"), urgent = orderedProducts(population, "urgent_first"), work = orderedProducts(population, "work_priority");
    const positionMap = (items: typeof registered) => new Map(items.map((item, index) => [item.id, index + 1]));
    const registeredPositions = positionMap(registered), urgentPositions = positionMap(urgent), workPositions = positionMap(work);
    const archivedIds = new Set((facts.archivedProducts ?? []).map(p => p.id));
    const rows = population.map(p => ({ seller_id: context.sellerId, snapshot_id: root.id, product_id: p.id,
      product_name: p.name, normalized_name: p.name.normalize("NFC").toLowerCase(), last_checked_at: p.lastCheckedAt ? new Date(p.lastCheckedAt) : null,
      registered_position: String(registeredPositions.get(p.id)!), urgent_position: String(urgentPositions.get(p.id)!),
      work_position: String(workPositions.get(p.id)!), work_revenue: p.workRevenue ? storedRevenue(p.workRevenue) : null,
      ...(snapshotWrite && root.kind === "home" ? { archived: archivedIds.has(p.id) as never } : {}),
      ...(selling ? { on_sale: selling.onSale.get(p.id) ?? null, dispatch_ready: selling.ready.get(p.id) ?? null } : {}),
      ...(display ? { display_revenue: storedRevenue(display.get(p.id)!) } : {}) }));
    for (const batch of batches(rows)) await context.tx.insertInto("read_snapshot_products").values(batch).execute();
  }

  async newHome(context: TenantContext, facts: SourceFacts, home?: HomeFacts): Promise<{ root: ReadRoot; token: string }> {
    const details = home ?? await this.homeSource.load(context, facts);
    const excluded = details.excluded ?? null;
    if (excluded === null && details.excludedGaps) console.warn(JSON.stringify({ event: "home_excluded_orders_unknown", counts: details.excludedGaps }));
    const relevantArchived = new Set([...details.tasks.flatMap(task => task.products), ...details.items.flatMap(item => item.product_id ? [item.product_id] : []), ...(excluded ?? []).flatMap(order => order.productId ?? [])]);
    facts.archivedProducts = (facts.archivedProducts ?? []).filter(product => relevantArchived.has(product.id));
    const connection = await this.connectionRows(context, facts);
    // facts.asOf와 root.as_of 모두 이 REPEATABLE READ의 transaction_timestamp()다(DB.md §30.7).
    const nextDispatch = await earliestNextDispatch(context, new Date(facts.asOf));
    const root = await this.createRoot(context, facts, "home", connection.token, undefined, { excludedCount: excluded?.length ?? null, nextDispatch });
    await this.source.workRevenue(context, facts, undefined, true);
    // 구하지 않았으면 두 값을 넣지 않아 NULL로 남는다. 나중에 조건이 열려도 이 스냅샷의 나머지 N은 모름이다(§22.7).
    await this.products(context, root, facts, undefined, countsRemaining(this.sources) ? await readProductReadiness(context) : undefined);
    // 원인을 모르는 품절 한 줄 때문에 홈 스냅샷 전체를 잃지 않는다. 그 할 일은 확인하지 못한 것으로 둔다.
    const { tasks: storable, unconfirmed } = storableHomeTasks(details);
    const taskIds = new Map(storable.map(t => [t, randomUUID()])), tasks = storable.map(t => ({ ...t, id: taskIds.get(t)! }));
    const exceptionStates = new Map(facts.exceptions.map(e => [e.id, e.state]));
    const rank = (t: typeof tasks[number]) => t.urgent ? 0 : t.exceptions.length && t.exceptions.every(id => exceptionStates.get(id) === "미룸") ? 2 : 1;
    tasks.sort((a, b) => rank(a) - rank(b) || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity) || scalarCompare(a.id, b.id));
    const taskRows = tasks.map((t, index) => ({ id: t.id, seller_id: context.sellerId, snapshot_id: root.id,
      action_key: t.action, target_kind: t.kind, target_id: t.target, operation_kind: t.operation, category: t.category, relation: t.relation,
      urgent: t.urgent, due_at: t.dueAt, position: String(index + 1), product_ids: t.products, exception_ids: t.exceptions, listing_ids: t.listings, job_ids: t.jobs, derived_on_read: t.derivedOnRead ?? false,
      // facts_version=1은 이 값들을 아는 서버의 행이다. 상품과 무관한 할 일은 수집 할 일에서 마지막 읽기 시각을 확인했을 때만 넣는다.
      // 빈 시각은 "한 번도 성공하지 않음"으로 읽히기 때문이다(DB.md §30.3). 채우지 않은 나머지 열은 NULL이고 모름이다.
      ...(t.values || t.stockCauses || t.unfinishedOrderCount !== undefined ? {
        facts_version: 1, stock_causes: t.stockCauses ?? null,
        unfinished_order_count: t.unfinishedOrderCount === undefined ? null : String(t.unfinishedOrderCount),
        ...storedValues(t.values ?? unknownValues()),
      } : {}) }));
    if (snapshotWrite === "json") { const columns = [...new Set(taskRows.flatMap(row => Object.keys(row)))]; for (const batch of batches(taskRows)) await insertJson(context, "read_snapshot_tasks", batch, columns); }
    else for (const batch of batches(taskRows)) await context.tx.insertInto("read_snapshot_tasks").values(batch).execute();
    // Guarded source timestamps must keep PostgreSQL microseconds; a JS Date round trip
    // truncates them and breaks the equality with the original delivery facts.
    if (details.dispatches.length) await sql`with included as materialized (
      select distinct batch_id,order_item_id from unnest(${details.deadlineItems.map(item => item.batch_id)}::uuid[],${details.deadlineItems.map(item => item.order_item_id)}::uuid[]) as x(batch_id,order_item_id)
    ) insert into read_snapshot_dispatches(seller_id,snapshot_id,batch_id,scheduled_at,batch_state,sent,delivered_at,delivery_attempt_id,delivery_event_id,earliest_dispatch_due_at,late_order_count)
      select b.seller_id,${root.id}::uuid,b.id,b.scheduled_at,b.state,b.delivered_at is not null,b.delivered_at,b.delivery_attempt_id,b.delivery_evidence_event_id,
        case when b.state in ('차수열림','전송전확인','검토대기','전달실패') then due.earliest end,
        case when b.state in ('차수열림','전송전확인','검토대기','전달실패') then due.late_count end
      from purchase_orders b left join lateral (
        select min(i.dispatch_due_at) earliest,count(*) filter (where i.dispatch_due_at < b.scheduled_at)::integer late_count
        from included x join order_items i on i.seller_id=b.seller_id and i.id=x.order_item_id where x.batch_id=b.id
      ) due on true where b.seller_id=${context.sellerId}::uuid and b.id=any(${details.dispatches.map(b => b.id)}::uuid[])`.execute(context.tx);
    const itemRows = details.items.map(i => ({ seller_id: context.sellerId, snapshot_id: root.id, ...i }));
    if (snapshotWrite === "json") for (const batch of batches(itemRows)) await insertJson(context, "read_snapshot_dispatch_items", batch, ["seller_id", "snapshot_id", "batch_id", "order_item_id", "product_id", "sale_option_id", "remaining"]);
    else for (const batch of batches(itemRows)) await context.tx.insertInto("read_snapshot_dispatch_items").values(batch).execute();
    const excludedRows = (excluded ?? []).map(order => {
      const task = typeof order.task === "string" ? undefined : taskIds.get(order.task);
      // 예정 시각과 판매처의 이름은 DB가 채운다. 저장하지 못한 할 일은 갈 수 없는 것이 아니라 읽지 못한 것이다.
      return { seller_id: context.sellerId, snapshot_id: root.id, order_item_id: order.orderItemId, reason: order.reason, batch_id: order.batchId, ended_confirmed_at: order.endedAt, product_id: order.productId,
        missing_columns: order.missingColumns, task_state: task ? "available" as const : order.task === "none" ? "none" as const : "uncollected" as const, task_id: task ?? null };
    });
    for (const batch of batches(excludedRows)) await context.tx.insertInto("read_snapshot_excluded_orders").values(batch).execute();
    await this.coverage(context, root, "products", facts.coverage.products);
    const taskCoverage = homeTaskSourceCoverage(facts.coverage.tasks, facts.asOf, details, unconfirmed);
    await this.coverage(context, root, "tasks", taskCoverage);
    // R297: 집계는 부분 확인이다. 같은 시각의 다른 발주 결과는 현재 확인한 값이다(R389).
    await this.coverage(context, root, "dispatches", details.retryDeliverySetsDiffer
      ? { state: "partial", asOf: facts.asOf, stale: false }
      : { state: "complete", asOf: facts.asOf, stale: false });
    if (facts.failedOrderCheckpointIds?.length) await sql`insert into read_snapshot_coverage
      (seller_id,snapshot_id,dataset,state,observed_as_of,stale,checkpoint_id,scope_id,operation_kind,last_complete_until,last_success_at)
      select c.seller_id,${root.id}::uuid,'dispatches',case when c.last_success_at is null then 'uncollected' else 'partial' end,
        c.last_success_at,true,c.id,c.scope_id,c.operation_kind,c.last_complete_until,c.last_success_at
      from collection_checkpoints c where c.seller_id=${context.sellerId}::uuid and c.id=any(${facts.failedOrderCheckpointIds}::uuid[])`.execute(context.tx);
    return { root, token: await this.namespace(context, root) };
  }

  private async productRevenue(context: TenantContext, facts: SourceFacts, period: S["Period"], channel?: string): Promise<Map<string, S["Revenue"]>> {
    const workPeriod = kstPeriod(facts.asOf);
    const work = await this.source.workRevenue(context, facts, channel);
    if (period.from === workPeriod.from && period.to === workPeriod.to) return work;
    return this.source.revenue(context, facts, period, facts.products.map(product => product.id), channel);
  }

  async newSales(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<{ root: ReadRoot; token: string }> {
    const period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) };
    const root = await this.createRoot(context, facts, "sales", null, period);
    await this.products(context, root, facts, await this.productRevenue(context, facts, period));
    await this.coverage(context, root, "products", facts.coverage.products); await this.coverage(context, root, "sales", facts.coverage.sales);
    return { root, token: await this.namespace(context, root, query) };
  }

  async newProducts(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<{ root: ReadRoot; token: string }> {
    const connection = await this.connectionRows(context, facts);
    const period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) };
    const root = await this.createRoot(context, facts, "products", connection.token, period);
    const display = await this.productRevenue(context, facts, period, query.salesChannel);
    // Freeze the original request population; a later mapping/channel change cannot
    // apply a current filter to the fixed initial page population.
    const population = facts.products.filter(p => (!query.q || p.name.normalize("NFC").toLowerCase().includes(query.q)) && (!query.salesChannel || p.channels.includes(query.salesChannel)));
    const registered = orderedProducts(population, "registered"), urgent = orderedProducts(population, "urgent_first"), work = orderedProducts(population, "work_priority");
    for (const batch of batches(population)) await sql`insert into read_snapshot_product_list_items(seller_id,snapshot_id,product_id,product_name,normalized_name,last_checked_at,
        registered_position,urgent_position,work_position,work_revenue,display_revenue,todo_count,urgent_count) values ${sql.join(batch.map(p => sql`(
          ${context.sellerId}::uuid,${root.id}::uuid,${p.id}::uuid,${p.name},${p.name.normalize("NFC").toLowerCase()},${p.lastCheckedAt}::timestamptz,
          ${String(registered.findIndex(v => v.id === p.id) + 1)}::bigint,${String(urgent.findIndex(v => v.id === p.id) + 1)}::bigint,${String(work.findIndex(v => v.id === p.id) + 1)}::bigint,
          ${JSON.stringify(storedRevenue(p.workRevenue!))}::jsonb,${JSON.stringify(storedRevenue(display.get(p.id)!))}::jsonb,${String(p.todoCount)}::bigint,${String(p.urgentCount)}::bigint)`))}`.execute(context.tx);
    await this.coverage(context, root, "products", facts.coverage.products); await this.coverage(context, root, "sales", facts.coverage.sales);
    return { root, token: await this.namespace(context, root, query) };
  }

  async binding(context: TenantContext, token: string, kind: TokenKind, visibility: Buffer): Promise<CursorBinding> {
    try {
      const binding = (await sql<CursorBinding>`select * from so_read_cursor_binding(${token}::uuid,${kind},${visibility})`.execute(context.tx)).rows[0]!;
      // There was no deployed v1 request codec. Never guess it or replay the stored hash.
      if (binding.request_fingerprint_version !== 2 || binding.request_fingerprint_salt?.length !== 32) throw new ApiError("INVALID_CURSOR");
      return binding;
    } catch (error) { return snapshotError(error); }
  }

  async lock(context: TenantContext, token: string, kind: TokenKind, facts: SourceFacts, request: Buffer | null = null): Promise<{ root: ReadRoot; after: number }> {
    try {
      const locked = (await sql<{ snapshot_id: string; after_position: string | null }>`select * from so_lock_read_snapshot(${token}::uuid,${kind},${facts.visibility},${request})`.execute(context.tx)).rows[0]!;
      const root = (await sql<ReadRoot>`select * from read_snapshots where id=${locked.snapshot_id}::uuid`.execute(context.tx)).rows[0]!;
      if (!root || root.request_fingerprint_version !== 2 || root.request_fingerprint_salt?.length !== 32) throw new ApiError("INVALID_CURSOR");
      return { root, after: locked.after_position === null ? 0 : safeInteger(locked.after_position) };
    } catch (error) { return snapshotError(error); }
  }

  async select(context: TenantContext, facts: SourceFacts, query: ReadQuery, home?: HomeFacts): Promise<SnapshotSelection> {
    const sales = query.operation === "listHomeProductSales", rows = query.operation === "listListingConnectionRows";
    const products = query.operation === "listProducts" && !query.homeFilter && !query.snapshot;
    const namespaceKind = sales ? "product_sales" : rows ? "listing_connection_rows" : products ? "product_list" : "home";
    let token = query.snapshot, after = 0, root: ReadRoot;
    let period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) }, sort = query.sort ?? "urgent_first";
    if (query.cursor || (sales && token)) {
      const kind = query.cursor ? query.operation as TokenKind : "product_sales";
      const binding = await this.binding(context, query.cursor ?? token!, kind, facts.visibility);
      if (token && token !== binding.scope_token_id) throw new ApiError("INVALID_CURSOR");
      token = binding.scope_token_id;
      if (!query.from && binding.period_from && binding.period_to) period = { ...period, from: binding.period_from.toISOString(), to: binding.period_to.toISOString() };
      if (!query.sort && binding.sort) sort = binding.sort;
      const hasPeriod = query.operation === "listProducts" || sales;
      const request = readFingerprint(query, binding.request_fingerprint_salt!, sales && !query.cursor ? null : token, hasPeriod ? period : null, hasPeriod ? sort : null);
      ({ root, after } = await this.lock(context, query.cursor ?? token, kind, facts, request));
    } else if (token) {
      ({ root } = await this.lock(context, token, namespaceKind, facts));
    } else {
      const created = sales ? await this.newSales(context, facts, query) : rows ? await this.connectionRows(context, facts) : products ? await this.newProducts(context, facts, query) : await this.newHome(context, facts, home);
      root = created.root; token = created.token;
      if (!query.from) period = kstPeriod(root.as_of.toISOString());
    }
    const expectedKind = sales ? "sales" : rows ? "connection_rows" : products ? "products" : "home";
    if (root.kind !== expectedKind) throw new ApiError("INVALID_CURSOR");
    return { root, token, after, period, sort };
  }

  async cursor(context: TenantContext, selection: SnapshotSelection, query: ReadQuery, after: number): Promise<string> {
    const hasPeriod = query.operation === "listProducts" || query.operation === "listHomeProductSales";
    const request = readFingerprint(query, selection.root.request_fingerprint_salt, selection.token, hasPeriod ? selection.period : null, hasPeriod ? selection.sort : null);
    return (await context.tx.insertInto("read_snapshot_tokens").values({ seller_id: context.sellerId, snapshot_id: selection.root.id,
      kind: query.operation as TokenKind, scope_token_id: selection.token, request_digest: request, after_position: String(after),
      ...(hasPeriod ? { period_from: new Date(selection.period.from), period_to: new Date(selection.period.to), sort: selection.sort } : {}) }).returning("id").executeTakeFirstOrThrow()).id;
  }

  async connectionSummary(context: TenantContext, root: ReadRoot): Promise<S["ListingConnectionSummary"]> {
    if (root.kind === "home" || root.kind === "products") {
      if (root.connection_row_count === null || root.connection_token_id === null) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      return { totalCount: safeInteger(root.connection_row_count), snapshot: root.connection_token_id, asOf: root.as_of.toISOString() };
    }
    const coverage = await context.tx.selectFrom("read_snapshot_coverage").select("state").where("snapshot_id", "=", root.id).where("dataset", "=", "connection_rows").execute();
    if (!coverage.length || coverage.some(c => c.state !== "complete")) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    const token = await context.tx.selectFrom("read_snapshot_tokens").select("id").where("snapshot_id", "=", root.id).where("kind", "=", "listing_connection_rows").executeTakeFirstOrThrow();
    const count = await context.tx.selectFrom("read_snapshot_connection_rows").select(eb => eb.fn.countAll<string>().as("n")).where("snapshot_id", "=", root.id).executeTakeFirstOrThrow();
    return { totalCount: safeInteger(count.n), snapshot: token.id, asOf: root.as_of.toISOString() };
  }
}
