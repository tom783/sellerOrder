import { isDeepStrictEqual } from "node:util";
import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import type { SourceFacts } from "./read-source.ts";
import type { HomeFacts } from "./read-home.ts";
import type { ReadQuery } from "./read-request.ts";
import { kstPeriod } from "./read-request.ts";
import type { ReadSnapshotRepository, SnapshotSelection } from "./read-snapshot.ts";
import type { DashboardReader } from "./read-dashboard.ts";
import { HomeReadModel } from "./home-read-model.ts";
import { observed, restoredRevenue, safeInteger, type Coverage, type S } from "./read-model.ts";
import { ApiError } from "./problem.ts";
import { homeTaskGroup } from "./home-task-group.ts";
import { countsRemaining, documented, remainingSql } from "./home-catalog-sql.ts";
import { deadlineWhen, isDateOnly, type DeadlineKind } from "./home-task-facts.ts";
import { homeTaskDetails, taskListing } from "./home-detail-reader.ts";
import { selectsWaitingSupplier } from "./home-task-selection.ts";
import { readExcludedOrders } from "./home-excluded-orders.ts";
import { dispatchAttention, foldHomeDispatchRows, projectHomeTaskRows, type HomeRowFact } from "./home-task-rows.ts";

type Task = Selectable<Database["read_snapshot_tasks"]>;
const reasons: Record<string, string> = {
  mapping: "판매와 상품의 연결을 확인해 주세요.", batch_confirmation: "발주 확인 응답을 확인해 주세요.",
  send_batch: "보낼 발주를 확인해 주세요.",
  kakao_delivery_confirmation: "발주서 카톡 전달을 확인해 주세요.", supplier_upload_manual: "발주서 업로드의 사람 확인이 필요합니다.",
  claim_confirmation: "클레임 처리를 확인해 주세요.", template_input: "필수 입력 칸을 확인해 주세요.",
  supplier_resolution: "품절 상품의 발주를 확인해 주세요.", tracking_input: "송장을 확인해 주세요.",
  tracking_confirmation: "송장 반영을 확인해 주세요.", canceled_shipment: "취소된 주문의 출고를 확인해 주세요.",
  collection_retry: "수집 지연을 확인해 주세요.", job_confirmation: "판매처 작업의 사람 확인이 필요합니다.",
  mapping_missing_fields: "상품의 발주 정보를 확인해 주세요.", order_preparation: "상품의 발주 준비를 확인해 주세요.",
  supplier_item_name_missing: "공급처 품목명을 확인해 주세요.", supply_connection_removed: "공급 상품 연결을 확인해 주세요.",
  dispatch_time_missing: "발주 시각이 없어 주문이 기다리고 있어요.",
  supply_product_reconfirmation: "공급 상품 연결을 다시 확인해 주세요.", inventory_out_of_stock: "재고 품절을 확인해 주세요.",
  inventory_low_stock: "안전재고를 확인해 주세요.", inventory_discrepancy: "재고 불일치를 확인해 주세요.", inventory_reconfirmation: "재고를 다시 확인해 주세요.",
  // 클레임이 끝난 뒤의 두 할 일(DB.md §30.11). 읽는 길만 있고 만드는 서버는 아직 없다.
  shipment_resume_notice: "공급처에 다시 보내 달라고 알려 주세요.", send_back_to_customer: "받은 물건을 고객에게 돌려보내 주세요.",
};
const taskKinds = new Set(["order_preparation", "mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed", "supply_product_reconfirmation", "inventory_low_stock", "dispatch_time_missing"]);

const waitsForDispatchTime = (row: Task) => row.action_key === "dispatch_time_missing" && row.target_kind === "supplier";

function taskTarget(row: Task): S["HomeTaskTarget"] {
  if (row.target_kind === "mapping_group") {
    return { kind: "listing_connection", id: row.target_id, salesSourceId: row.listing_source_id,
      listingIdentity: row.listing_external_product_id === null
        ? { kind: "product_name", externalProductId: null, productNameRaw: row.listing_product_name, optionText: row.option_name! }
        : { kind: "external_product_id", externalProductId: row.listing_external_product_id, productNameRaw: null, optionText: row.option_name! } };
  }
  const scoped = row.target_kind === "collection_scope" || row.target_kind === "operation_scope";
  const target: S["HomeTaskTarget"] = { kind: scoped ? "connection" : row.target_kind as S["HomeTaskTarget"]["kind"],
    id: row.target_id, salesSourceId: null, listingIdentity: null };
  if (row.target_kind === "collection_scope") target.scope = { kind: "read", readKind: row.operation_kind as S["CollectionDelayScope"]["readKind"] };
  if (row.target_kind === "operation_scope") target.scope = { kind: "job", jobKind: row.operation_kind as S["Job"]["kind"] };
  return target;
}

function matchesSelection(selection: S["HomeTaskSelection"] | undefined, row: Task): boolean {
  switch (selection?.kind) {
    case "listing": {
      if (row.relation !== selection.relation) return false;
      const listing = taskListing(row);
      return listing?.salesSourceId === selection.salesSourceId && isDeepStrictEqual(listing.listingIdentity, selection.listingIdentity);
    }
    case "task_ids": return selection.ids.includes(row.id);
    case "processing_target": return row.action_key === selection.processingAction && isDeepStrictEqual(taskTarget(row), selection.target);
    default: return true;
  }
}

type WaitingSupplier = NonNullable<S["HomeTaskPage"]["supplierTask"]>;

async function waitingSuppliers(context: TenantContext, tasks: readonly Task[]) {
  const candidates = tasks.filter(row => waitsForDispatchTime(row) && row.target_id !== null && Number(row.waiting_order_count) > 0);
  if (!candidates.length) return new Map<string, WaitingSupplier>();
  const suppliers = await context.tx.selectFrom("suppliers").select(["id", "name"]).where("seller_id", "=", context.sellerId)
    .where("id", "in", [...new Set(candidates.map(row => row.target_id!))]).execute();
  const names = new Map(suppliers.map(supplier => [supplier.id, supplier.name]));
  const result = new Map<string, WaitingSupplier>();
  for (const row of candidates) {
    const supplierId = row.target_id!, supplierName = names.get(supplierId);
    if (!supplierName || Array.from(supplierName).length > 200) continue;
    const earliest = row.earliest_shipping_due_at;
    result.set(row.id, { taskKind: "dispatch_time_missing", supplierId, supplierName, orderCount: safeInteger(row.waiting_order_count!),
      scheduledAt: null, earliestDeadline: earliest && deadlineWhen(earliest, isDateOnly(earliest)) });
  }
  return result;
}

/** Public projections consume the common authorized source and persisted snapshots. */
export class HomeReader {
  readonly snapshots: ReadSnapshotRepository;
  readonly dashboard: DashboardReader;
  constructor(snapshots: ReadSnapshotRepository, dashboard: DashboardReader) { this.snapshots = snapshots; this.dashboard = dashboard; }

  /** 판매 중이고 발주 준비가 된 상품 가운데 할 일이 없는 상품 수(DB.md §22.7). 하나라도 확인하지 못했으면 null이다. */
  private async automaticProductCount(context: TenantContext, selection: SnapshotSelection): Promise<number | null> {
    if (!countsRemaining(this.snapshots.sources)) return null;
    const { remaining } = (await documented<{ remaining: string | null }>(remainingSql, { seller: context.sellerId, snapshot: selection.root.id }).execute(context.tx)).rows[0]!;
    return remaining === null ? null : safeInteger(remaining);
  }

  /**
   * 할 일마다 저장된 due_at 하나로 합쳤을 수 있는 기한의 수. 걸린 주문과 근거 예외 가운데 많은 쪽이고, 셀 수 없으면 null이다.
   * 같은 스냅샷에서 늘 같도록 고정된 구성이나, 그 뒤에 바뀌어도 답이 달라지지 않는 사실만 센다.
   */
  private async deadlineSources(context: TenantContext, selection: SnapshotSelection, rows: Task[], included: ReadonlyMap<string, readonly { remaining: boolean | null }[]>, batches: ReadonlyMap<string, S["Batch"]>) {
    const listings = [...new Set(rows.flatMap(row => row.target_kind === "mapping_group" && row.urgent && row.due_at !== null && row.due_at <= selection.root.as_of ? row.listing_ids : []))];
    // 발주대기를 포함해 당시 끝나지 않은 주문을 센다. 이후 종결된 이행은 스냅샷에 보이지 않았던 첫 사건의 직전 상태를 본다.
    const waiting = new Map(listings.length ? (await sql<{ listing_id: string; orders: number }>`select i.listing_id,count(*)::integer as orders
      from read_snapshots r join order_items i on i.seller_id=r.seller_id and i.listing_id=any(${listings}::uuid[]) and i.created_at<=r.as_of
      where r.seller_id=${context.sellerId}::uuid and r.id=${selection.root.id}::uuid and exists (
        select 1 from fulfillment_runs f where f.seller_id=i.seller_id and f.order_item_id=i.id and f.created_at<=r.as_of
          and (
            ((f.ended_at is null or f.ended_at>r.as_of) and f.state<>'수취인가림'
              and not (f.state in ('발송처리완료','이행중단') and f.state_changed_at<=r.as_of))
            or (f.state_changed_at>r.as_of and f.state in ('발송처리완료','이행중단','수취인가림') and (
              select e.from_state not in ('발송처리완료','이행중단','수취인가림')
              from state_events e where e.seller_id=f.seller_id and e.fulfillment_id=f.id and e.domain='fulfillment'
                and not pg_visible_in_snapshot(e.transaction_id,r.mvcc_snapshot::pg_snapshot)
              order by e.aggregate_version limit 1
            ))
          ))
      group by i.listing_id`.execute(context.tx)).rows.map(row => [row.listing_id, row.orders]) : []);
    // 늦게 들어온 과거 종결도 원 사건이 당시 스냅샷에 보이지 않았다면 열린 클레임으로 센다.
    const claimed = [...new Set(rows.flatMap(row => row.target_kind === "order_item" && row.category === "클레임" && row.urgent && row.due_at !== null && row.due_at <= selection.root.as_of ? [row.target_id!] : []))];
    const openClaims = new Map(claimed.length ? (await sql<{ item_id: string; claims: number }>`select c.order_item_id as item_id,count(*)::integer as claims
      from read_snapshots r join claims c on c.seller_id=r.seller_id and c.order_item_id=any(${claimed}::uuid[]) and c.created_at<=r.as_of
      where r.seller_id=${context.sellerId}::uuid and r.id=${selection.root.id}::uuid
        and (c.closed_at is null or c.closed_at>r.as_of or (
          select not bool_or(pg_visible_in_snapshot(e.transaction_id,r.mvcc_snapshot::pg_snapshot))
          from state_events e where e.seller_id=c.seller_id and e.claim_id=c.id and e.occurred_at=c.closed_at
            and e.to_state in ('취소완료','취소거부됨','고객철회됨','출고후취소확인','처리완료','거부완료')
        ))
      group by c.order_item_id`.execute(context.tx)).rows.map(row => [row.item_id, row.claims]) : []);
    const orders = (row: Task): number | null => {
      if (row.target_kind === "batch") return (row.action_key === "send_batch" ? included.get(row.target_id!)?.filter(line => line.remaining !== false).length : new Set(batches.get(row.target_id!)?.lines.map(line => line.orderItemId)).size) || null;
      if (row.target_kind === "mapping_group") return row.listing_ids.reduce((sum, id) => sum + (waiting.get(id) ?? 0), 0) || null;
      // 품목명 빠짐은 걸린 주문마다 예외가 하나다. 다른 옵션·상품·공급처의 할 일은 걸린 주문 수가 저장돼 있지 않다.
      if (row.target_kind === "sale_option") return row.action_key === "supplier_item_name_missing" ? row.exception_ids.length : null;
      return row.target_kind === "product" || row.target_kind === "supplier" ? null : openClaims.get(row.target_id!) ?? 1;
    };
    return new Map(rows.map(row => { const count = orders(row); return [row.id, count === null ? null : Math.max(count, row.exception_ids.length)]; }));
  }

  async coverage(context: TenantContext, selection: SnapshotSelection, dataset: "products" | "tasks" | "dispatches" | "sales"): Promise<Coverage> {
    const row = await context.tx.selectFrom("read_snapshot_coverage").selectAll().where("snapshot_id", "=", selection.root.id).where("dataset", "=", dataset).where("checkpoint_id", "is", null).executeTakeFirstOrThrow();
    return { state: row.state, asOf: row.observed_as_of?.toISOString() ?? null, stale: row.stale };
  }

  // taskFilter를 준 model의 할 일과 집계는 선택 범위이므로 홈 요약에 쓰면 안 된다.
  async model(context: TenantContext, facts: SourceFacts, selection: SnapshotSelection, { forSummary = false, affectedScope = "all", taskFilter }: {
    forSummary?: boolean; affectedScope?: "all" | "non_mapping" | "none"; taskFilter?: (row: Task) => boolean;
  } = {}) {
    const storedRows = await context.tx.selectFrom("read_snapshot_tasks").selectAll().where("snapshot_id", "=", selection.root.id).orderBy("position").execute();
    const unclassified = storedRows.filter(row => homeTaskGroup(row) === undefined || !reasons[row.action_key]
      || row.action_key === "supplier_item_name_missing" && row.due_at === null
      // 어느 클레임인지 모르면 처리할 곳을 열 수 없다. 확인하지 못한 할 일이다(API.md §21).
      || row.action_key === "canceled_shipment" && row.facts_version !== null && row.claim_id === null
      || row.relation === "unlinked_claim" && !taskListing(row)
      || row.target_kind === "mapping_group" && (row.listing_source_id === null
        || row.option_name === null || Array.from(row.option_name).length > 500
        || row.listing_external_product_id === null && (row.listing_product_name === null || Array.from(row.listing_product_name).length > 200)
        || row.listing_external_product_id !== null && Array.from(row.listing_external_product_id).length > 100));
    const omitted = new Set(unclassified.map(row => row.id));
    // 선택 범위를 알 수 없는 미분류 근거는 조건을 적용하기 전에 확인 상태에 남긴다.
    const rows = storedRows.filter(row => !omitted.has(row.id) && (taskFilter?.(row) ?? true));
    if (unclassified.length) {
      const counts: Record<string, number> = {};
      for (const row of unclassified) { const action = reasons[row.action_key] ? row.action_key : "unknown"; counts[action] = (counts[action] ?? 0) + 1; }
      console.warn(JSON.stringify({ event: "home_unclassified_snapshot_tasks", count: unclassified.length, counts }));
    }
    const products = await context.tx.selectFrom("read_snapshot_products").selectAll().where("snapshot_id", "=", selection.root.id).execute();
    const claimIds = affectedScope !== "none" ? [...new Set(rows.flatMap(row => row.target_kind === "claim" && row.target_id ? [row.target_id] : []))] : [];
    const claims = claimIds.length ? await context.tx.selectFrom("claims").select(["id", "order_item_id"])
      .where("seller_id", "=", context.sellerId).where(sql<boolean>`id=any(${claimIds}::uuid[])`).execute() : [];
    const productById = new Map(products.map(p => [p.product_id, p]));
    const exceptionById = new Map(facts.exceptions.map(e => [e.id, e]));
    const exceptionIds = affectedScope !== "none" ? [...new Set(rows.filter(row => row.target_kind !== "mapping_group").flatMap(row => row.exception_ids))] : [];
    // Resolved exceptions can still be referenced by an existing snapshot.
    const targets = exceptionIds.length ? await context.tx.selectFrom("exception_targets").select(["exception_id", "order_item_id"])
      .where("seller_id", "=", context.sellerId).where(sql<boolean>`exception_id=any(${exceptionIds}::uuid[])`).execute() : [];
    const targetsByException = new Map<string, typeof targets>();
    for (const target of targets) { const group = targetsByException.get(target.exception_id) ?? []; group.push(target); targetsByException.set(target.exception_id, group); }
    const claimsById = new Map(claims.map(c => [c.id, c]));
    const mappingCounts = affectedScope === "all" ? await this.mappingAffected(context, selection, rows) : undefined;
    const project = (row: Task): S["HomeTask"] => {
      const target = taskTarget(row);
      const evidence = row.exception_ids.flatMap(id => { const exception = exceptionById.get(id); return exception ? [exception] : []; });
      const affected = new Set(row.exception_ids.flatMap(id => (targetsByException.get(id) ?? []).flatMap(t => t.order_item_id === null ? [] : [t.order_item_id])));
      if (row.target_kind === "order_item") affected.add(row.target_id!);
      if (row.target_kind === "claim") { const claim = claimsById.get(row.target_id!); if (claim) affected.add(claim.order_item_id); }
      if (row.target_kind === "batch" && row.action_key === "send_batch") for (const line of includedByBatch.get(row.target_id!) ?? []) {
        if (line.remaining !== false) affected.add(line.order_item_id);
      }
      else if (row.target_kind === "batch") for (const line of batchesById.get(row.target_id!)?.lines ?? []) affected.add(line.orderItemId);
      if (!reasons[row.action_key]) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      const group = homeTaskGroup(row);
      const frozenDispatch = row.action_key === "send_batch" && row.target_id ? dispatchByBatch.get(row.target_id) : undefined;
      const attention = frozenDispatch ? dispatchAttention(frozenDispatch.scheduled_at, frozenDispatch.earliest_dispatch_due_at, frozenDispatch.late_order_count, selection.root.as_of) : undefined;
      const late = !row.derived_on_read && attention?.taskKind === "dispatch_after_due";
      const claim = row.category === "클레임" && row.claim_type !== null ? { type: row.claim_type, shipped: row.claim_shipped } : undefined;
      // 날짜만 아는지 모르면 언제인지 말할 수 없다. 종류를 모르는 기한과 같이 null이다.
      const deadline = row.due_at !== null && row.deadline_kind !== null && row.due_date_only !== null
        ? { kind: row.deadline_kind as DeadlineKind, when: deadlineWhen(row.due_at, row.due_date_only) } : null;
      const state = row.urgent ? "긴급" as const : evidence.length && evidence.every(e => e.state === "미룸") ? "미룸" as const : evidence.some(e => e.state === "담당중") ? "담당중" as const : "열림" as const;
      const listing = taskListing(row);
      return { id: row.id, processingAction: row.action_key, target, category: row.category, urgent: row.urgent, relation: row.relation,
        ...(group ? { group } : {}),
        ...(attention ? { dispatchAttention: attention } : {}),
        deadline,
        ...(row.relation === "unrelated" || row.action_key === "send_batch" || waitsForDispatchTime(row) ? {} : { badgeKind: row.badge_kind }),
        ...(claim ? { claim } : {}), ...(row.target_kind === "order_item" ? { orderedAt: row.ordered_at?.toISOString() ?? null } : {}),
        ...(late ? { taskKind: "dispatch_after_due" as const } : {}),
        ...(row.action_key === "inventory_out_of_stock" && row.stock_causes ? { taskKind: "inventory_out_of_stock" as const, stockCauses: row.stock_causes as NonNullable<S["HomeTask"]["stockCauses"]> } : {}),
        ...(taskKinds.has(row.action_key) ? { taskKind: row.action_key as NonNullable<S["HomeTask"]["taskKind"]> } : {}),
        products: row.product_ids.map(id => { const product = productById.get(id); if (!product) throw new ApiError("INVALID_CURSOR"); return { productId: id, productName: product.product_name,
          salesOptionId: row.target_kind === "sale_option" ? row.target_id : null, optionName: row.target_kind === "sale_option" ? row.option_name : null }; }),
        state, ...(listing ? { listing } : {}),
        // 추천 수량은 재고를 만드는 T277-126이 저장한다. 그 전에는 모름이다.
        ...(row.action_key === "inventory_low_stock" ? { recommendedOrderQuantity: null } : {}),
        dueAt: row.due_at?.toISOString() ?? null, reason: reasons[row.action_key]!,
        affectedCount: (waitsForDispatchTime(row) && row.waiting_order_count !== null ? safeInteger(row.waiting_order_count) : 0) || mappingCounts?.get(row.id) || affected.size || row.listing_ids.length || 1,
        // A home read offers navigation; it never invents a write capability.
        actions: [] };
    };
    const dispatches = await context.tx.selectFrom("read_snapshot_dispatches").selectAll().where("snapshot_id", "=", selection.root.id).orderBy("scheduled_at").orderBy("batch_id").execute();
    const dispatchByBatch = new Map(dispatches.map(row => [row.batch_id, row]));
    const items = await context.tx.selectFrom("read_snapshot_dispatch_items").selectAll().where("snapshot_id", "=", selection.root.id).execute();
    const includedByBatch = new Map<string, typeof items>();
    for (const item of items) { const rows = includedByBatch.get(item.batch_id) ?? []; rows.push(item); includedByBatch.set(item.batch_id, rows); }
    const taskBatchIds = [...new Set(rows.filter(row => row.target_kind === "batch" && row.action_key !== "send_batch").map(row => row.target_id!))];
    const batches = await this.dashboard.batches(context, taskBatchIds);
    const batchesById = new Map(batches.map(batch => [batch.id, batch]));
    const metadata = await context.tx.selectFrom("purchase_orders as batch").innerJoin("suppliers as supplier", "supplier.id", "batch.supplier_id")
      .select(["batch.id", "batch.mode_snapshot", "batch.supplier_id", "supplier.name as supplier_name"])
      .where(sql<boolean>`batch.id = any(${dispatches.map(row => row.batch_id)}::uuid[])`).execute();
    const metadataById = new Map(metadata.map(row => [row.id, row]));
    // Events are immutable; the original MVCC snapshot prevents a later or
    // backdated transaction from changing an existing page's delivery set.
    const sentEvents = dispatches.length ? (await sql<{ batch_id: string }>`select distinct e.batch_id
      from state_events e join read_snapshots r on r.id=${selection.root.id}::uuid and r.seller_id=e.seller_id
      where e.seller_id=${context.sellerId}::uuid and e.batch_id=any(${dispatches.map(row => row.batch_id)}::uuid[])
        and e.domain='batch' and e.to_state='전달됨' and e.transition_id not in ('TRN-PO-37','TRN-PO-40')
        and e.occurred_at >= (date_trunc('day',r.as_of at time zone 'Asia/Seoul') at time zone 'Asia/Seoul')
        and e.occurred_at < ((date_trunc('day',r.as_of at time zone 'Asia/Seoul') + interval '1 day') at time zone 'Asia/Seoul')
        and pg_visible_in_snapshot(e.transaction_id,r.mvcc_snapshot::pg_snapshot)`.execute(context.tx)).rows : [];
    const sentToday = new Set(sentEvents.map(row => row.batch_id));
    const failedSources = await context.tx.selectFrom("read_snapshot_coverage as c")
      .innerJoin("execution_scopes as scope", "scope.id", "c.scope_id")
      .innerJoin("channel_connections as connection", "connection.id", "scope.connection_id")
      .innerJoin("sales_sources as source", "source.id", "connection.sales_source_id")
      .select(["source.id as sourceId", "source.label as sourceName", "c.last_success_at as lastCollectedAt"])
      .where("c.snapshot_id", "=", selection.root.id).where("c.dataset", "=", "dispatches").where("c.checkpoint_id", "is not", null).orderBy("source.id").execute();
    const rawTaskCoverage = await this.coverage(context, selection, "tasks"), dispatchCoverage = await this.coverage(context, selection, "dispatches");
    const taskCoverage: Coverage = unclassified.length ? { ...rawTaskCoverage, state: "partial", stale: true } : rawTaskCoverage;
    const supplierOf = (row: Task) => { const batch = row.action_key === "send_batch" && row.target_id ? metadataById.get(row.target_id) : undefined; return batch && { id: batch.supplier_id, name: batch.supplier_name }; };
    const projected = rows.map(row => ({ row, position: safeInteger(row.position), task: project(row), unlinkedName: row.listing_product_name ?? undefined, supplier: supplierOf(row) }));
    const automaticProductCount = forSummary ? await this.automaticProductCount(context, selection) : null;
    const model = new HomeReadModel({ automaticProductCount, snapshot: selection.token, asOf: selection.root.as_of.toISOString(), taskCoverage: taskCoverage.state, dispatchCoverage: dispatchCoverage.stale && dispatchCoverage.state === "complete" ? "partial" : dispatchCoverage.state,
      taskAsOf: taskCoverage.asOf, dispatchAsOf: dispatchCoverage.asOf, taskStale: taskCoverage.stale, dispatchStale: dispatchCoverage.stale,
      connectionSummary: await this.snapshots.connectionSummary(context, selection.root), failedSources: facts.failedOrderSourceUnknown ? null : failedSources.map(source => ({ ...source, lastCollectedAt: source.lastCollectedAt?.toISOString() ?? null })), tasks: projected.map(({ task }) => ({ task, affectedIds: [] })),
      deadlineSources: forSummary ? await this.deadlineSources(context, selection, rows, includedByBatch, batchesById) : undefined,
      batchDeadlines: new Map(dispatches.map(row => [row.batch_id, { scheduledAt: row.scheduled_at, earliestDeadline: row.earliest_dispatch_due_at }])),
      dispatches: dispatches.map(row => {
        const batch = metadataById.get(row.batch_id); if (!batch) throw new ApiError("INVALID_CURSOR");
        const included = includedByBatch.get(row.batch_id) ?? [];
        const attention = dispatchAttention(row.scheduled_at, row.earliest_dispatch_due_at, row.late_order_count, selection.root.as_of);
        const sent = sentToday.has(row.batch_id);
        return { mode: batch.mode_snapshot, route: row.channel_snapshot, sentToday: sent,
          retryDeliverySetsDiffer: sent && row.batch_state === "전달실패" && included.some(item => item.remaining === false),
          ...(attention ? { dispatchAttention: attention } : {}),
          batch: { id: row.batch_id, supplierId: batch.supplier_id, supplierName: batch.supplier_name, scheduledAt: row.scheduled_at.toISOString(),
            state: row.batch_state as S["Batch"]["state"], channel: "unknown" as const, deliveredAt: row.delivered_at?.toISOString() ?? null },
          orders: included.map(item => ({ id: item.order_item_id, productId: item.product_id,
            productName: item.product_id ? productById.get(item.product_id)?.product_name ?? null : null, included: true, moved: false })) };
      }) });
    // Persisted positions, not mutable display state, govern every subsequent page.
    return { model, tasks: projected, products };
  }

  async summary(context: TenantContext, facts: SourceFacts, query: ReadQuery, home?: HomeFacts): Promise<S["HomeSummary"]> {
    const selection = await this.snapshots.select(context, facts, query, home);
    return (await this.model(context, facts, selection, { forSummary: true, affectedScope: "none" })).model.summary();
  }
  private async mappingAffected(context: TenantContext, selection: SnapshotSelection, rows: Task[]) {
    const mappingIds = rows.filter(row => row.target_kind === "mapping_group").map(row => row.id);
    // The legacy affected count includes past orders of each listing as well as
    // explicit exception targets. Return the distinct count, not the order IDs.
    return new Map(mappingIds.length ? (await sql<{ id: string; n: number }>`
      select r.id, (select count(*)::integer from (
        select i.id from order_items i where i.seller_id=r.seller_id and i.listing_id=any(r.listing_ids)
        union
        select t.order_item_id from exception_targets t where t.seller_id=r.seller_id
          and t.exception_id=any(r.exception_ids) and t.order_item_id is not null
      ) as affected) as n from read_snapshot_tasks r
      where r.seller_id=${context.sellerId}::uuid and r.snapshot_id=${selection.root.id}::uuid and r.id=any(${mappingIds}::uuid[])`.execute(context.tx)).rows.map(row => [row.id, row.n]) : []);
  }

  async tasks(context: TenantContext, facts: SourceFacts, query: ReadQuery, home?: HomeFacts): Promise<S["HomeTaskPage"]> {
    const selection = await this.snapshots.select(context, facts, query, home);
    const { productId, taskSelection } = query;
    if (productId) {
      const product = await context.tx.selectFrom("products").select("id")
        .where("seller_id", "=", context.sellerId).where("id", "=", productId).executeTakeFirst();
      if (!product) throw new ApiError("NOT_FOUND");
    }
    const filter = query.filter!, scope = query.scope ?? "all", category = query.category ?? null;
    const taskFilter = (row: Task) => (filter === "all" || row.urgent === (filter === "urgent"))
      && (scope !== "unrelated" || row.relation === "unrelated") && (!category || row.category === category)
      && (!productId || row.relation === "product" && row.product_ids.includes(productId)
        && row.target_kind !== "supplier" && homeTaskGroup(row) !== "pending_dispatch")
      && matchesSelection(taskSelection, row);
    const { model, tasks } = await this.model(context, facts, selection, { affectedScope: "non_mapping", taskFilter });
    const page = tasks.filter(r => r.position > selection.after).slice(0, query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    const coverage = { ...await this.coverage(context, selection, "tasks"), state: model.input.taskCoverage, stale: model.input.taskStale };
    const supply = selectsWaitingSupplier(taskSelection);
    const supplierTask = supply && visible.length ? (await waitingSuppliers(context, visible.map(({ row }) => row))).get(visible[0]!.row.id) ?? null : null;
    if (supply && visible.length && !supplierTask && coverage.state === "complete") {
      coverage.state = "partial";
      coverage.stale = true;
    }
    const details = await homeTaskDetails(context, facts, visible.map(r => r.row));
    const mappingCounts = await this.mappingAffected(context, selection, visible.map(({ row }) => row));
    const items = visible.map(({ task, row }): S["HomeTask"] => {
      const extra = details.get(row.id)!;
      // 회수 지연은 생길 때부터 급하고 맡거나 미룬 동안만 급하지 않다. 그 뒤에 근거가 바뀌었으면 지금 어느 종류인지 말하지 않는다.
      // 앞 물건은 회수 할 일에만 있는 값이라 함께 뺀다. 주문번호, 클레임, 공급처는 종류와 상관없이 맞다.
      if (row.claim_task === "collection_delayed" && task.state === "열림" && extra.detail) { extra.detail.claimTask = null; delete extra.detail.priorReturn; }
      return { ...task, affectedCount: mappingCounts.get(row.id) || task.affectedCount, ...extra };
    });
    return { snapshot: selection.token, asOf: model.input.asOf, coverage: coverage.state, filter, scope, category,
      ...(productId ? { productId } : {}), ...(taskSelection ? { taskSelection } : {}), ...(supply ? { supplierTask } : {}),
      total: observed(tasks.length, coverage), items, hasMore,
      nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, visible.at(-1)!.position) : null };
  }
  async taskRows(context: TenantContext, facts: SourceFacts, query: ReadQuery, home?: HomeFacts): Promise<S["HomeTaskRowPage"]> {
    const selection = await this.snapshots.select(context, facts, query, home), { model, tasks, products } = await this.model(context, facts, selection, { affectedScope: "none" });
    const coverage = { ...await this.coverage(context, selection, "tasks"), state: model.input.taskCoverage, stale: model.input.taskStale };
    const workPeriod = { ...kstPeriod(model.input.asOf), from: selection.root.work_from.toISOString(), to: selection.root.work_to.toISOString() };
    const productFacts = products.map(product => ({ id: product.product_id, name: product.product_name,
      revenue: restoredRevenue(product.work_revenue, workPeriod, model.input.asOf).salesAmount }));
    const waiting = tasks.filter(({ row, task }) => waitsForDispatchTime(row) && (query.filter === "all" || task.urgent === (query.filter === "urgent")));
    const supplierTasks = await waitingSuppliers(context, waiting.map(({ row }) => row));
    if (waiting.some(({ row }) => !supplierTasks.has(row.id)) && coverage.state === "complete") {
      coverage.state = "partial";
      coverage.stale = true;
    }
    const ordinary: HomeRowFact[] = tasks.flatMap(({ row, task, unlinkedName, supplier }) => task.group && task.group !== "pending_dispatch"
      && (!waitsForDispatchTime(row) || supplierTasks.has(row.id))
      ? [{ task, group: task.group, unlinkedName, supplier, waitingSupplier: supplierTasks.get(row.id) }] : []);
    const projected = projectHomeTaskRows(selection.token, ordinary, productFacts, query.filter!, query.q);
    const dispatchById = new Map(model.dispatches.map(value => [value.row.id, value]));
    const productById = new Map(productFacts.map(value => [value.id, value]));
    const dispatchFacts = tasks.flatMap(({ task }) => {
      if (task.group !== "pending_dispatch" || !task.target.id) return [];
      const dispatch = dispatchById.get(task.target.id);
      if (!dispatch || !["overdue", "today"].includes(dispatch.row.group)) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      const matches = !query.q || dispatch.productIds.some(id => productById.get(id)?.name.normalize("NFC").toLowerCase().includes(query.q!));
      return matches ? [{ dispatch: dispatch.row, urgent: task.urgent, searchMatched: !!query.q }] : [];
    });
    const folded = foldHomeDispatchRows(dispatchFacts, query.filter!, coverage.state === "complete", query.expandDispatch ?? false, query.selectedBatchId);
    const dispatchRows: S["HomeTaskRow"][] = folded.rows.map(({ dispatch, urgent }) => ({ id: dispatch.id, kind: "dispatch", group: "pending_dispatch",
      displayName: dispatch.supplierName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent, sortRevenue: null, dispatch }));
    const firstGroup = projected.rows.filter(row => row.group === "shipping_deadline"), rest = projected.rows.filter(row => row.group !== "shipping_deadline");
    const all = [...firstGroup, ...dispatchRows, ...rest], total = projected.rows.length + (folded.total ?? folded.rows.length);
    const page = all.slice(selection.after, selection.after + query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    const counts: S["HomeTaskGroupCounts"] = {};
    for (const [group, count] of Object.entries(projected.counts)) Object.assign(counts, { [group]: observed(count, coverage) });
    if (folded.total) counts.pending_dispatch = observed(folded.total, coverage);
    return { view: "rows", snapshot: selection.token, asOf: model.input.asOf, filter: query.filter!, coverage: coverage.state, total: observed(total, coverage),
      groupCounts: coverage.state === "complete" ? counts : null, dispatchFold: folded.fold, items: visible, hasMore,
      nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, selection.after + visible.length) : null };
  }
  async dispatches(context: TenantContext, facts: SourceFacts, query: ReadQuery, home?: HomeFacts): Promise<S["HomeDispatchPage"]> {
    const selection = await this.snapshots.select(context, facts, query, home), { model, tasks, products } = await this.model(context, facts, selection, { affectedScope: "none" });
    // 발주 요약 전체의 값이라 어느 쪽에서나 같은 스냅샷 값을 읽는다.
    const excludedOrders = await readExcludedOrders(context, selection.root, tasks.map(({ row }) => row), new Map(products.map(product => [product.product_id, product])));
    const root = selection.root;
    const nextDispatch: S["NextDispatch"] | undefined = root.next_dispatch_state === null ? undefined : {
      state: root.next_dispatch_state, at: root.next_dispatch_at?.toISOString() ?? null, asOf: root.as_of.toISOString(),
      ...(root.next_dispatch_reason === null ? {} : { reason: root.next_dispatch_reason }),
    };
    const all = model.readDispatches, page = all.slice(selection.after, selection.after + query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    return { snapshot: selection.token, asOf: model.input.asOf, coverage: model.input.dispatchCoverage, pendingDispatch: model.summary().pendingDispatch, excludedOrders,
      ...(nextDispatch === undefined ? {} : { nextDispatch }),
      items: visible.map(r => r.row), hasMore, nextCursor: hasMore ? await this.snapshots.cursor(context, selection, query, selection.after + visible.length) : null };
  }
  async sales(context: TenantContext, facts: SourceFacts, query: ReadQuery): Promise<S["HomeProductSalesPage"]> {
    const selection = await this.snapshots.select(context, facts, query), coverage = await this.coverage(context, selection, "sales"), products = await this.coverage(context, selection, "products");
    const position = selection.sort === "registered" ? "registered_position" : selection.sort === "work_priority" ? "work_position" : "urgent_position";
    const rows = await context.tx.selectFrom("read_snapshot_products").selectAll().where("snapshot_id", "=", selection.root.id).orderBy(position).execute();
    const asOf = selection.root.as_of.toISOString(), period = selection.period;
    const workPeriod = { ...kstPeriod(asOf), from: selection.root.work_from.toISOString(), to: selection.root.work_to.toISOString() };
    const productById = new Map(facts.products.map(product => [product.id, product]));
    const all = rows.map(row => ({ position: safeInteger(row[position]), revenue: restoredRevenue(row.display_revenue, period, asOf) }));
    const page = rows.filter(row => safeInteger(row[position]) > selection.after).slice(0, query.limit + 1), visible = page.slice(0, query.limit), hasMore = page.length > query.limit;
    return { snapshot: selection.token, asOf, scope: "visible_products", period, sort: selection.sort, coverage: coverage.state, productCount: observed(rows.length, products),
      ...(selection.sort === "work_priority" ? { workSort: { sort: "work_priority", period: workPeriod } } : {}),
      totals: coverage.state === "uncollected" ? null : currentProviderTotals(all.map(r => r.revenue), period, asOf, coverage),
      items: visible.map(row => ({ productId: row.product_id, productName: row.product_name, coverage: coverage.state, revenue: coverage.state === "uncollected" ? null : restoredRevenue(row.display_revenue, period, asOf), lastCheckedAt: row.last_checked_at?.toISOString() ?? null,
        // 판매처 목록과 옵션 수는 표시용이고 읽을 때의 값이다(DB.md §30.1).
        salesOptionCount: productById.get(row.product_id)?.optionCount ?? null, salesChannels: productById.get(row.product_id)?.sellingSources ?? null,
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
