import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { category, isUrgent, type SourceFacts } from "./read-source.ts";
import { digest, kstPeriod, scalarCompare } from "./read-request.ts";
import { dispatchAttention } from "./home-task-rows.ts";
import { homeTaskGroup } from "./home-task-group.ts";
import { documented, preparationSql } from "./home-catalog-sql.ts";
import { claimBadge, claimDeadline, claimDue, claimShipped, directBadge, dispatchSchedule, finiteDate, isDateOnly, missingBadge, missingFieldsOf, orderDeadline, sameTime, sendingStates, unknownValues, type TaskValues } from "./home-task-facts.ts";
import { calmWithoutDue, cancelAnswer, claimTask, replacementState, selfShip, soldOutAnswer, urgentFromStart, type RunSupplier } from "./home-claim-facts.ts";
import { collectionKey, currentShipments, lastClaimEvents, lastCollected, priorReturns, selfSuppliers, soldOutTimes, stopReplyTimes } from "./home-detail-source.ts";
import { excludedOrders, type ExcludedGap, type ExcludedOrder } from "./home-excluded-orders.ts";
import type { S } from "./read-model.ts";

export interface TaskFact {
  action: string; kind: Selectable<Database["read_snapshot_tasks"]>["target_kind"]; target: string | null;
  operation: string | null; category: S["HomeTaskCategory"]; urgent: boolean; dueAt: Date | null;
  relation: "product" | "unlinked_sale" | "unlinked_claim" | "unrelated"; products: string[]; exceptions: string[]; listings: string[]; jobs: string[];
  derivedOnRead?: boolean;
  /** 재고 품절의 원인. 원천은 T277-126·155가 만든다. */
  stockCauses?: ("own" | "trading_partner")[];
  /** 같은 스냅샷에 고정할 배지·기한·상세 값. 상품과 무관한 할 일에는 마지막 읽기 시각을 확인한 수집 할 일에만 있다. */
  values?: TaskValues;
}
export interface HomeFacts {
  tasks: TaskFact[]; gaps: { exceptionId: string; kind: string; causeDomain: string; missing: string }[];
  dispatches: Selectable<Database["purchase_orders"]>[];
  retryDeliverySetsDiffer?: boolean;
  incompleteDispatchBatches?: string[];
  legacy?: { dispatches: Selectable<Database["purchase_orders"]>[]; items: HomeFacts["items"] };
  items: { batch_id: string; order_item_id: string; product_id: string | null; sale_option_id: string | null }[];
  deadlineItems: { batch_id: string; order_item_id: string }[];
  /** 이번 발주에서 빠진 주문. 빈 목록은 확인된 0건이고, 없거나 null이면 확인하지 못한 것이다. */
  excluded?: ExcludedOrder[] | null;
  /** 까닭을 정하지 못한 주문의 수. 하나라도 있으면 excluded가 null이다. */
  excludedGaps?: Partial<Record<ExcludedGap, number>>;
}

/** R144/API17 typed action normalization. Unknown source semantics remain coverage gaps. */
export class HomeReadRepository {
  async load(context: TenantContext, facts: SourceFacts, legacyDashboard = false): Promise<HomeFacts> {
    const { tx } = context;
    const items = await tx.selectFrom("order_items").select(["id", "listing_id", "sale_option_id", "cancel_confirmed_at", "dispatch_due_at", "mutation_revision", "external_order_type"]).execute();
    const runs = await tx.selectFrom("fulfillment_runs").select(["id", "order_item_id", "state", "ended_at", "kind", "replacement_claim_id", "created_at", "supplier_id", "current_shipment_id"]).execute();
    const batches = await tx.selectFrom("purchase_orders").selectAll().execute();
    const period = kstPeriod(facts.asOf), dayFrom = new Date(Date.parse(period.to) - 86_400_000), dayTo = new Date(period.to);
    // Evaluate frozen inclusion and each actual success event in PostgreSQL, so
    // comparisons preserve the stored microseconds and share the read transaction.
    // An exclusion removes one line, not the order: a returned order has a new line (DB.md §16.2).
    const lines = (await sql<{ id: string; batch_id: string; order_item_id: string; fulfillment_id: string; fulfillment_kind: string; ended_at: Date | null; eligible: boolean; sent_today: boolean; included_at_freeze: boolean }>`
      with successes as materialized (
        select e.batch_id, min(e.occurred_at) as first_success
        from state_events e where e.seller_id=${context.sellerId}::uuid and e.domain='batch' and e.to_state='전달됨'
          and e.transition_id not in ('TRN-PO-37','TRN-PO-40') and e.occurred_at>=${dayFrom} and e.occurred_at<${dayTo}
        group by e.batch_id
      ), excluded as materialized (
        select distinct e.line_id from po_exclusions e
        where e.seller_id=${context.sellerId}::uuid and (e.override_by is null or e.reason='양식 필수 칸 비어 있음')
      )
      select l.id,l.batch_id,l.order_item_id,l.fulfillment_id,l.ended_at,f.kind as fulfillment_kind,
        (l.ended_at is null or (b.frozen_at is not null and l.ended_at>b.frozen_at)) as included_at_freeze,
        case when b.template_snapshot_id is not null then t.line_id is not null else x.line_id is null end as eligible,
        (success.first_success is not null and (l.ended_at is null or l.ended_at>success.first_success)) as sent_today
      from po_lines l join purchase_orders b on b.seller_id=l.seller_id and b.id=l.batch_id
      join fulfillment_runs f on f.seller_id=l.seller_id and f.id=l.fulfillment_id
      left join successes success on success.batch_id=l.batch_id
      left join excluded x on x.line_id=l.id
      left join batch_template_line_snapshots t on t.seller_id=l.seller_id and t.snapshot_id=b.template_snapshot_id and t.line_id=l.id
      where l.seller_id=${context.sellerId}::uuid`.execute(tx)).rows;
    const jobs = await tx.selectFrom("jobs").select(["id", "kind", "connection_id", "state"]).execute();
    const inputs = await tx.selectFrom("job_input_snapshots").select(["job_id", "batch_id"]).execute();
    const claims = await tx.selectFrom("claims").select(["id", "order_item_id", "closed_at", "kind", "cancel_state", "return_state", "deadline_at", "deadline_date_only", "replacement_run_id", "exchange_outcome", "created_at"]).execute();
    const linesByBatch = new Map<string, typeof lines>();
    for (const line of lines) { const rows = linesByBatch.get(line.batch_id) ?? []; rows.push(line); linesByBatch.set(line.batch_id, rows); }
    const batchById = new Map(batches.filter(batch => batch.state !== "취소됨").map(batch => [batch.id, batch]));
    const jobById = new Map(jobs.map(job => [job.id, job]));
    const inputByJob = new Map<string, typeof inputs[number]>();
    for (const input of inputs) if (!inputByJob.has(input.job_id)) inputByJob.set(input.job_id, input);
    const claimById = new Map(claims.map(claim => [claim.id, claim]));
    const activeRunById = new Map(runs.filter(run => run.ended_at === null).map(run => [run.id, run]));
    const itemById = new Map(items.map(item => [item.id, item]));
    const optionById = new Map(facts.options.map(option => [option.id, option]));
    const productIdSet = new Set([...facts.products, ...(facts.archivedProducts ?? [])].map(product => product.id));
    const activeProductIds = new Set(facts.products.map(product => product.id));
    const activeRunByItem = new Map<string, typeof runs[number]>();
    for (const run of runs) if (run.ended_at === null && !activeRunByItem.has(run.order_item_id)) activeRunByItem.set(run.order_item_id, run);
    const targetsByException = new Map<string, typeof facts.targets>();
    for (const target of facts.targets) { const group = targetsByException.get(target.exception_id) ?? []; group.push(target); targetsByException.set(target.exception_id, group); }
    const tasks = new Map<string, TaskFact>();
    const taskEvidence = new Map<string, Record<"products" | "exceptions" | "listings" | "jobs", Set<string>>>();
    const gaps: HomeFacts["gaps"] = [];
    const pendingBatchIds = new Set(batches.filter(batch => {
      const hasRemaining = (linesByBatch.get(batch.id) ?? []).some(line => line.eligible && line.ended_at === null);
      return hasRemaining && batch.scheduled_at < dayTo && ["차수열림", "전송전확인", "검토대기", "전달실패"].includes(batch.state)
        && (batch.delivered_at === null || batch.state === "전달실패")
        && (batch.channel_snapshot === "manual" || batch.channel_snapshot === "trade_link" && (batch.mode_snapshot !== "automatic" || batch.state === "전달실패"));
    }).map(batch => batch.id));
    // Every caller has an order behind the task, so archiving the option does not hide it (SCR-01 "보관한 상품").
    const productIds = (ids: string[]) => [...new Set(ids.flatMap(id => {
      const item = itemById.get(id), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
      return option && productIdSet.has(option.product_id) ? [option.product_id] : [];
    }))].sort(scalarCompare);
    const add = (task: TaskFact, identity?: unknown) => {
      const key = JSON.stringify([task.action, task.kind, identity ?? task.target, task.operation]);
      const previous = tasks.get(key);
      if (!previous) {
        tasks.set(key, task);
        taskEvidence.set(key, { products: new Set(task.products), exceptions: new Set(task.exceptions), listings: new Set(task.listings), jobs: new Set(task.jobs) });
        return;
      }
      previous.urgent ||= task.urgent;
      previous.dueAt = previous.dueAt === null ? task.dueAt : task.dueAt === null ? previous.dueAt : new Date(Math.min(previous.dueAt.getTime(), task.dueAt.getTime()));
      const evidence = taskEvidence.get(key)!;
      for (const field of ["products", "exceptions", "listings", "jobs"] as const) for (const value of task[field]) evidence[field].add(value);
      if (evidence.products.size) previous.relation = "product";
    };
    // All exact-key members precede state selection. Reconfirmation is a home task even
    // when it is excluded from the separate SCR-05 connection-needed count.
    const groups = new Map<string, typeof facts.listings>();
    for (const listing of facts.listings) {
      const key = JSON.stringify([listing.sales_source_id, listing.external_product_id === null ? "raw_name" : "external_id", listing.external_product_id ?? listing.product_name_raw, listing.option_text_raw]);
      const group = groups.get(key) ?? []; group.push(listing); groups.set(key, group);
    }
    const itemsByListing = new Map<string, typeof items>();
    for (const item of items) if (item.listing_id) { const rows = itemsByListing.get(item.listing_id) ?? []; rows.push(item); itemsByListing.set(item.listing_id, rows); }
    const mappingsByListing = new Map<string, typeof facts.mappings>();
    for (const mapping of facts.mappings) { const rows = mappingsByListing.get(mapping.listing_id) ?? []; rows.push(mapping); mappingsByListing.set(mapping.listing_id, rows); }
    const matchingItems = new Set(runs.filter(r => r.state === "매칭필요" && r.ended_at === null).map(r => r.order_item_id));
    const matchingOptions = new Set([...matchingItems].flatMap(id => {
      const item = itemById.get(id); if (!item) return [];
      return item.listing_id ? (mappingsByListing.get(item.listing_id) ?? []).map(mapping => mapping.sale_option_id)
        : item.sale_option_id ? [item.sale_option_id] : [];
    }));
    const hasTemplateEvidence = facts.exceptions.some(e => e.kind === "template_required_missing" && e.cause_domain === "order_item");
    const templateColumns = hasTemplateEvidence ? (await sql<{ exception_id: string; supplier_name: boolean; order_field: boolean }>`
      select c.exception_id, bool_or(spec->>'binding'='supplier_item_name') as supplier_name,
        bool_or(spec->>'binding'<>'supplier_item_name') as order_field
      from po_exclusion_template_columns c
      join exceptions e on e.seller_id=c.seller_id and e.id=c.exception_id
      join supplier_template_versions v on v.seller_id=c.seller_id and v.id=c.template_version_id
      cross join lateral jsonb_array_elements(v.column_specs) spec
      where c.seller_id=${context.sellerId}::uuid and e.kind='template_required_missing' and e.cause_domain='order_item'
        and e.resolved_at is null and e.state in ('열림','긴급','담당중','미룸')
        and (spec->>'position')::int=c.column_position
      group by c.exception_id`.execute(tx)).rows : [];
    const templateByException = new Map(templateColumns.map(row => [row.exception_id, row]));
    const exceptionIndex = new Map(facts.exceptions.map((e, index) => [e.id, index]));
    const evidenceByListing = new Map<string, Set<number>>();
    const addEvidence = (listing: string, index: number) => { const indexes = evidenceByListing.get(listing) ?? new Set<number>(); indexes.add(index); evidenceByListing.set(listing, indexes); };
    for (const [index, e] of facts.exceptions.entries()) if (e.cause_domain === "listing") addEvidence(e.cause_id, index);
    for (const target of facts.targets) {
      const index = exceptionIndex.get(target.exception_id), item = target.order_item_id ? itemById.get(target.order_item_id) : undefined;
      if (index !== undefined && facts.exceptions[index]!.category !== "클레임" && facts.exceptions[index]!.kind !== "template_required_missing"
        && item?.listing_id && matchingItems.has(item.id)) addEvidence(item.listing_id, index);
    }
    const mappedExceptions = new Set<string>();
    const mappingSources = new Map<TaskFact, { states: string[]; options: string[]; waiting: string[]; counted?: TaskValues["waiting"] }>();
    for (const [key, members] of groups) {
      const hasOrder = members.some(listing => (itemsByListing.get(listing.id) ?? []).some(item => {
        const run = activeRunByItem.get(item.id);
        return run && !["발송처리완료", "이행중단", "수취인가림"].includes(run.state);
      }));
      const excluded = hasOrder ? [] : members.filter(listing => {
        const options = (mappingsByListing.get(listing.id) ?? []).flatMap(mapping => {
          const option = optionById.get(mapping.sale_option_id);
          return option && option.retired_at === null && productIdSet.has(option.product_id) ? [option] : [];
        });
        return options.length > 0 && options.every(option => !activeProductIds.has(option.product_id));
      });
      for (const listing of excluded) for (const index of evidenceByListing.get(listing.id) ?? []) mappedExceptions.add(facts.exceptions[index]!.id);
      const excludedIds = new Set(excluded.map(listing => listing.id));
      const kept = members.filter(listing => !excludedIds.has(listing.id));
      if (!kept.length) continue;
      const ids = kept.map(l => l.id);
      const evidence = [...new Set(ids.flatMap(id => [...evidenceByListing.get(id) ?? []]))].sort((a, b) => a - b).map(index => facts.exceptions[index]!);
      if (!kept.some(l => ["발견됨", "제안있음", "재확인필요"].includes(l.mapping_state)) && !evidence.length) continue;
      // A former order option survives unlinking and is not evidence of a current mapping.
      const products = [...new Set(ids.flatMap(id => mappingsByListing.get(id) ?? []).flatMap(m => {
        const option = optionById.get(m.sale_option_id);
        return option && option.retired_at === null && productIdSet.has(option.product_id) && (hasOrder || activeProductIds.has(option.product_id)) ? [option.product_id] : [];
      }))].sort(scalarCompare);
      evidence.forEach(e => mappedExceptions.add(e.id));
      const dues = evidence.flatMap(e => { const due = finiteDate(e.due_at); return due ? [due.getTime()] : []; });
      const task: TaskFact = { action: "mapping", kind: "mapping_group", target: null, operation: null, category: "발주·상품", urgent: evidence.some(isUrgent), dueAt: dues.length ? new Date(Math.min(...dues)) : null,
        relation: products.length ? "product" : "unlinked_sale", products, exceptions: evidence.map(e => e.id), listings: ids, jobs: [] };
      add(task, key);
      mappingSources.set(task, { states: kept.map(listing => listing.mapping_state),
        options: products.length ? [...new Set(ids.flatMap(id => mappingsByListing.get(id) ?? []).flatMap(m => { const option = optionById.get(m.sale_option_id); return option && option.retired_at === null && products.includes(option.product_id) ? [option.id] : []; }))] : [],
        waiting: ids.flatMap(id => itemsByListing.get(id) ?? []).filter(item => matchingItems.has(item.id)).map(item => item.id) });
    }
    for (const itemId of matchingItems) {
      const item = itemById.get(itemId); if (!item) continue;
      if (!item.listing_id) {
        gaps.push({ exceptionId: item.id, kind: "matching", causeDomain: "order_item", missing: "직접 주문 매칭 필요의 예외 근거" });
      }
    }
    for (const e of facts.exceptions) {
      if (mappedExceptions.has(e.id)) continue;
      if (e.cause_domain === "batch" && pendingBatchIds.has(e.cause_id) && ["file_delivery_required", "delivery_failed", "dispatch_after_due"].includes(e.kind)) continue;
      const cat = category(e.category);
      const base = { category: cat!, urgent: isUrgent(e), dueAt: finiteDate(e.due_at), exceptions: [e.id], listings: [] as string[], jobs: [] as string[], operation: null };
      const fail = (missing: string) => gaps.push({ exceptionId: e.id, kind: e.kind, causeDomain: e.cause_domain, missing });
      if (!cat) { fail("공개 category 대응"); continue; }
      const columns = templateByException.get(e.id);
      if (columns?.supplier_name) {
        const item = itemById.get(e.cause_id), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
        if (base.dueAt === null) fail("공급처 품목명의 발주 기한");
        if (!option || !productIdSet.has(option.product_id)) fail("공급처 품목명의 주문 옵션 근거");
        else if (!matchingOptions.has(option.id)) add({ ...base, action: "supplier_item_name_missing", kind: "sale_option", target: option.id,
          relation: "product", products: [option.product_id] });
        if (!columns.order_field) continue;
      }
      let batch = e.cause_domain === "batch" ? batchById.get(e.cause_id) : undefined;
      const job = e.cause_domain === "job" ? jobById.get(e.cause_id) : undefined;
      if (job?.kind === "supplier.upload") { const input = inputByJob.get(job.id); batch = input?.batch_id ? batchById.get(input.batch_id) : undefined; }
      if (batch) {
        if (e.kind === "dispatch_after_due") {
          const products = productIds((linesByBatch.get(batch.id) ?? []).filter(line => line.eligible && line.ended_at === null).map(line => line.order_item_id));
          if (!products.length || !base.dueAt) { fail("발송 기한을 넘기는 차수의 상품과 기한"); continue; }
          add({ ...base, action: "send_batch", kind: "batch", target: batch.id, urgent: true, relation: "product", products, derivedOnRead: false });
          continue;
        }
        const action = batch.state === "무응답" ? "batch_confirmation" : ["판매자발송대기", "방확인대기"].includes(batch.state) ? "kakao_delivery_confirmation"
          : job?.kind === "supplier.upload" && e.kind === "human_check_timeout" ? "supplier_upload_manual" : undefined;
        if (!action) { fail("현재 차수 처리 action"); continue; }
        const products = productIds((linesByBatch.get(batch.id) ?? []).map(l => l.order_item_id));
        if (!products.length) { fail("차수 전체 상품 연관"); continue; }
        add({ ...base, action, kind: "batch", target: batch.id, relation: "product", products, jobs: job ? [job.id] : [] }); continue;
      }
      if (e.cause_domain === "claim") {
        const claim = claimById.get(e.cause_id);
        const products = claim ? productIds([claim.order_item_id]) : [];
        // 상품을 정하지 못한 주문의 클레임은 판매처의 이름으로 보이는 할 일이다(R376). 판매 줄이 나중에 연결돼도 주문의 옵션이 비어 있으면 같다.
        if (claim && claim.closed_at === null && cat === "클레임" && itemById.get(claim.order_item_id)?.sale_option_id === null) {
          add({ ...base, action: "claim_confirmation", kind: "claim", target: claim.id, relation: "unlinked_claim", products: [] }); continue;
        }
        if (!claim || claim.closed_at !== null || !products.length || cat !== "클레임") { fail("현재 클레임/상품 연관"); continue; }
        add({ ...base, action: "claim_confirmation", kind: "claim", target: claim.id, relation: "product", products }); continue;
      }
      const run = e.cause_domain === "fulfillment" ? activeRunById.get(e.cause_id) : undefined;
      const targetItems = new Set((targetsByException.get(e.id) ?? []).flatMap(t => t.order_item_id ? [t.order_item_id] : []));
      if (e.cause_domain === "order_item") targetItems.add(e.cause_id);
      if (run) targetItems.add(run.order_item_id);
      if (targetItems.size) {
        let complete = true;
        for (const id of targetItems) {
          const current = activeRunByItem.get(id), item = itemById.get(id), products = productIds([id]);
          const action = e.kind === "template_required_missing" ? "template_input" : current?.state === "공급사불가" ? "supplier_resolution"
            : current?.state === "송장오류" ? "tracking_input" : current?.state === "반영확인필요" ? "tracking_confirmation"
            : item?.cancel_confirmed_at && cat === "클레임" && current?.state === "발송처리완료" ? "canceled_shipment" : undefined;
          if (!action || !products.length) { complete = false; continue; }
          add({ ...base, urgent: action === "canceled_shipment" || base.urgent, action, kind: "order_item", target: id, relation: "product", products });
        }
        if (!complete) fail("상품주문별 현재 처리 action/상품 연관");
        continue;
      }
      if (e.kind === "collection_delayed" && e.cause_domain === "connection" && e.read_operation_kind) {
        add({ ...base, action: "collection_retry", kind: "collection_scope", target: e.cause_id, operation: e.read_operation_kind, category: "연결·실행기", relation: "unrelated", products: [] }); continue;
      }
      if (job?.connection_id && e.kind === "human_check_timeout") {
        add({ ...base, action: "job_confirmation", kind: "operation_scope", target: job.connection_id, operation: job.kind, category: "연결·실행기", relation: "unrelated", products: [], jobs: [job.id] }); continue;
      }
      // A connection state alone cannot distinguish authentication, login, access
      // restriction or template changes. Unknown stored kinds remain coverage gaps.
      fail("typed 대상과 현재 처리 action 원천");
    }
    const included: HomeFacts["items"] = [];
    let retryDeliverySetsDiffer = false;
    const dispatches = batches.filter(batch => {
      if (batch.channel_snapshot === "self") return false;
      const eligible = (linesByBatch.get(batch.id) ?? []).filter(line => line.eligible);
      const remaining = new Set(eligible.filter(line => line.ended_at === null).map(line => line.order_item_id));
      const sent = new Set(eligible.filter(line => line.sent_today).map(line => line.order_item_id));
      if (batch.state === "취소됨" && sent.size === 0) return false;
      const waiting = batch.state !== "취소됨" && (batch.delivered_at === null || batch.state === "전달실패");
      const sentBeforeRetry = batch.state === "전달실패" && sent.size > 0;
      if (sentBeforeRetry && (sent.size !== remaining.size || [...sent].some(id => !remaining.has(id)))) retryDeliverySetsDiffer = true;
      // 오늘 보낸 집합을 보관하고 DB가 채우는 remaining으로 다시 보낼 주문을 구분한다(§24.12).
      const selected = waiting && !sentBeforeRetry ? remaining : sent;
      for (const orderId of selected) {
        const item = itemById.get(orderId), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
        included.push({ batch_id: batch.id, order_item_id: orderId, product_id: option?.product_id ?? null, sale_option_id: item?.sale_option_id ?? null });
      }
      return selected.size > 0;
    });
    const incompleteDispatchBatches: string[] = [];
    const deadlineLines = lines.filter(line => line.eligible && line.ended_at === null && line.fulfillment_kind !== "replacement" && pendingBatchIds.has(line.batch_id));
    const deadlineFacts = deadlineLines.length ? (await sql<{ batch_id: string; earliest: Date | null; late_count: number }>`
      with included as (select distinct batch_id,order_item_id from unnest(${deadlineLines.map(line => line.batch_id)}::uuid[],${deadlineLines.map(line => line.order_item_id)}::uuid[]) as x(batch_id,order_item_id))
      select b.id as batch_id,min(i.dispatch_due_at) as earliest,
        count(*) filter (where i.dispatch_due_at < b.scheduled_at)::integer as late_count
      from included x join purchase_orders b on b.id=x.batch_id and b.seller_id=${context.sellerId}::uuid
      join order_items i on i.id=x.order_item_id and i.seller_id=b.seller_id group by b.id`.execute(tx)).rows : [];
    const deadlineByBatch = new Map(deadlineFacts.map(row => [row.batch_id, row]));
    for (const batch of batches) if (pendingBatchIds.has(batch.id)) {
      const orderIds = [...new Set((linesByBatch.get(batch.id) ?? []).filter(line => line.eligible && line.ended_at === null).map(line => line.order_item_id))];
      const selectedItems = orderIds.map(id => itemById.get(id));
      const products = [...new Set(selectedItems.flatMap(item => {
        const option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
        return option && productIdSet.has(option.product_id) ? [option.product_id] : [];
      }))].sort(scalarCompare);
      if (selectedItems.some(item => { const option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined; return !option || !productIdSet.has(option.product_id); }) || !products.length) {
        incompleteDispatchBatches.push(batch.id); continue;
      }
      const deadline = deadlineByBatch.get(batch.id);
      const earliest = deadline?.earliest ?? null;
      const attention = dispatchAttention(batch.scheduled_at, earliest, deadline?.late_count ?? 0, new Date(facts.asOf));
      add({ action: "send_batch", kind: "batch", target: batch.id, operation: null, category: "발주·상품", urgent: attention!.urgentReason !== "none",
        dueAt: earliest, relation: "product", products, exceptions: [], listings: [], jobs: [], derivedOnRead: true });
    }
    let legacy: HomeFacts["legacy"];
    if (legacyDashboard) {
      // Dashboard has its own scheduled-day contract and retains its original
      // frozen-membership rules; the new home never consumes this population.
      const assignments = await tx.selectFrom("po_assignments").select(["batch_id", "order_item_id"]).execute();
      const exclusions = await tx.selectFrom("po_exclusions as e").innerJoin("purchase_orders as b", "b.id", "e.batch_id")
        .select("e.line_id").select(sql<boolean>`b.frozen_at is null or e.checked_at<=b.frozen_at`.as("applies_to_membership")).execute();
      const excluded = new Set(exclusions.filter(e => e.applies_to_membership).map(e => e.line_id));
      const assignmentByItem = new Map<string, typeof assignments[number]>();
      for (const assignment of assignments) if (!assignmentByItem.has(assignment.order_item_id)) assignmentByItem.set(assignment.order_item_id, assignment);
      const selected = new Set<string>(), legacyItems: HomeFacts["items"] = [];
      const legacyDispatches = batches.filter(b => b.state !== "취소됨" && b.scheduled_at >= dayFrom && b.scheduled_at < dayTo);
      for (const batch of legacyDispatches) for (const line of linesByBatch.get(batch.id) ?? []) {
        const key = JSON.stringify([batch.id, line.order_item_id]), assignment = assignmentByItem.get(line.order_item_id);
        if (selected.has(key) || excluded.has(line.id) || (batch.frozen_at !== null ? !line.included_at_freeze : line.ended_at !== null || !assignment || assignment.batch_id !== batch.id)) continue;
        const item = itemById.get(line.order_item_id), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
        legacyItems.push({ batch_id: batch.id, order_item_id: line.order_item_id, product_id: option?.product_id ?? null, sale_option_id: item?.sale_option_id ?? null });
        selected.add(key);
      }
      legacy = { dispatches: legacyDispatches, items: legacyItems };
    }
    const canceling = new Set<string>(), returned = new Set<string>();
    for (const claim of claims) if (claim.kind !== "cancel") returned.add(claim.order_item_id); else if (claim.closed_at === null) canceling.add(claim.order_item_id);
    /** 이 할 일을 끝내면 발주될 주문(R376). 취소가 열린 주문과 반품·교환이 들어온 원 주문은 빼고 교환 재발송은 센다. 승인 뒤 다르게 끝난 교환의 재발송은 연결해도 멈추므로(DB.md §32.4) 세지 않는다. 재발송에는 원 주문의 발송 기한을 쓰지 않는다. */
    const waitingOf = (ids: readonly string[]): NonNullable<TaskValues["waiting"]> => {
      const counted = ids.filter(id => {
        const run = activeRunByItem.get(id);
        return !canceling.has(id) && (run?.kind === "replacement" ? !claimById.get(run.replacement_claim_id ?? "")?.exchange_outcome : !returned.has(id));
      });
      const dues = counted.flatMap(id => { const due = activeRunByItem.get(id)?.kind === "replacement" ? null : finiteDate(itemById.get(id)!.dispatch_due_at); return due ? [due.getTime()] : []; });
      return { count: counted.length, earliest: dues.length ? new Date(Math.min(...dues)) : null };
    };
    for (const [task, source] of mappingSources) {
      const rechecking = source.states.includes("재확인필요");
      if (!rechecking && task.relation !== "unlinked_sale") continue;
      const { count, earliest } = source.counted = waitingOf(source.waiting);
      // 기다리는 주문이 없으면 급하지 않고 기한도 없다(API.md §21). 할 일은 남는다.
      if (count === 0) { task.urgent = false; task.dueAt = null; }
      else if (rechecking && task.dueAt === null) task.dueAt = earliest;
    }
    for (const task of tasks.values()) if (task.action === "supplier_item_name_missing" && task.dueAt === null || homeTaskGroup({ relation: task.relation, category: task.category, action_key: task.action,
      derived_on_read: task.derivedOnRead ?? false, urgent: task.urgent, due_at: task.dueAt }) === undefined) {
      gaps.push({ exceptionId: task.exceptions[0] ?? task.target ?? task.listings[0] ?? "", kind: task.action, causeDomain: task.kind, missing: "snapshot 묶음 분류" });
    }
    const deadlineBatches = new Set(dispatches.filter(batch => ["차수열림", "전송전확인", "검토대기", "전달실패"].includes(batch.state)).map(batch => batch.id));
    const deadlineItems = lines.filter(line => deadlineBatches.has(line.batch_id) && line.eligible && line.ended_at === null && line.fulfillment_kind !== "replacement")
      .map(line => ({ batch_id: line.batch_id, order_item_id: line.order_item_id }));
    for (const [key, task] of tasks) for (const field of ["products", "exceptions", "listings", "jobs"] as const) task[field] = [...taskEvidence.get(key)![field]].sort(scalarCompare);
    const latestRunByItem = new Map<string, typeof runs[number]>();
    for (const run of runs) { const previous = latestRunByItem.get(run.order_item_id); if (!previous || (previous.ended_at !== null && (run.ended_at === null || run.created_at > previous.created_at))) latestRunByItem.set(run.order_item_id, run); }
    const openClaims = new Map<string, typeof claims>();
    for (const claim of claims) if (claim.closed_at === null) openClaims.set(claim.order_item_id, [...openClaims.get(claim.order_item_id) ?? [], claim]);
    const frozenItems = new Set<string>(), sendingItems = new Set<string>(), sendingRuns = new Set<string>();
    // 이행마다 그 물건을 실은 발주 줄. 열린 줄이 먼저고 없으면 가장 나중에 끝난 줄이다. 취소된 발주서는 전한 적이 없으므로 보지 않는다.
    const lineByRun = new Map<string, { line: typeof lines[number]; batch: typeof batches[number] }>();
    for (const batch of batches) for (const line of linesByBatch.get(batch.id) ?? []) {
      if (batch.frozen_at !== null) frozenItems.add(line.order_item_id);
      if (sendingStates.has(batch.state) && line.ended_at === null) { sendingItems.add(line.order_item_id); sendingRuns.add(line.fulfillment_id); }
      const previous = lineByRun.get(line.fulfillment_id)?.line;
      if (batch.state !== "취소됨" && (!previous || previous.ended_at !== null && (line.ended_at === null || line.ended_at > previous.ended_at))) lineByRun.set(line.fulfillment_id, { line, batch });
    }
    const selfIds = await selfSuppliers(context);
    /** 그 이행의 공급처. 직접 출고인지는 지금 공급처가 아니라 그 발주를 전한 길로 정하고, 발주서가 없을 때만 이행의 공급처를 본다. */
    const supplierOf = (run: typeof runs[number] | undefined): RunSupplier => {
      const batch = run && lineByRun.get(run.id)?.batch, id = batch?.supplier_id ?? run?.supplier_id ?? null;
      const self = batch ? batch.channel_snapshot === "self" : id !== null && selfIds.has(id);
      return { self, id: self ? null : id };
    };
    const linkedOptions = [...mappingSources.values()].filter(source => source.states.every(state => state === "연결됨")).flatMap(source => source.options);
    const recheckedOptions = [...mappingSources.values()].filter(source => source.states.includes("재확인필요")).flatMap(source => source.options);
    const missingFields = await this.missingFields(context, [...linkedOptions, ...[...tasks.values()].flatMap(task => task.action === "supplier_item_name_missing" && task.target ? [task.target] : [])]);
    // 양식 빈칸과 품목명 빠짐의 기한은 걸린 주문의 발주 시각이다(SERVICE_SPEC SCR-01). 그 주문을 실은 발주서나 켜진 발주 시각과 견준다.
    const exceptionById = new Map(facts.exceptions.map(e => [e.id, e]));
    const templateSources = new Map<TaskFact, { option: string; suppliers: (string | null)[]; orders: string[] }>();
    for (const task of tasks.values()) if (task.target && task.dueAt && (task.action === "template_input" || task.action === "supplier_item_name_missing")) {
      const own = task.exceptions.flatMap(id => exceptionById.get(id) ?? []), option = task.kind === "sale_option" ? task.target : itemById.get(task.target)?.sale_option_id;
      if (option) templateSources.set(task, { option, suppliers: [...new Set(own.map(e => e.supplier_id))], orders: task.kind === "sale_option" ? own.flatMap(e => e.cause_domain === "order_item" ? [e.cause_id] : []) : [task.target] });
    }
    const templateOrders = new Set([...templateSources.values()].flatMap(source => source.orders)), scheduledByItem = new Map<string, Date[]>();
    if (templateOrders.size) for (const batch of batches) for (const line of linesByBatch.get(batch.id) ?? []) if (templateOrders.has(line.order_item_id)) scheduledByItem.set(line.order_item_id, [...scheduledByItem.get(line.order_item_id) ?? [], batch.scheduled_at]);
    const isDispatchTime = await this.dispatchTimes(context, [...[...linkedOptions, ...recheckedOptions].map(option => ({ option, supplier: null })), ...[...templateSources.values()].flatMap(source => source.suppliers.map(supplier => ({ option: source.option, supplier })))]);
    const orderItemIds = [...tasks.values()].flatMap(task => task.kind === "order_item" && task.target ? [task.target] : []);
    const orderedRows = orderItemIds.length ? (await sql<{ id: string; ordered_at: Date | number | null }>`select i.id,o.ordered_at from order_items i join orders o on o.seller_id=i.seller_id and o.id=i.order_id
      where i.seller_id=${context.sellerId}::uuid and i.id=any(${orderItemIds}::uuid[])`.execute(tx)).rows : [];
    const orderedById = new Map(orderedRows.map(row => [row.id, row.ordered_at instanceof Date ? row.ordered_at : null]));
    const shippingDue = (id: string) => itemById.get(id)?.dispatch_due_at ?? null;
    type ClaimRow = typeof claims[number];
    const itemRun = (task: TaskFact, claim: ClaimRow) => task.kind === "claim" ? latestRunByItem.get(claim.order_item_id) : activeRunByItem.get(claim.order_item_id);
    const candidates = (task: TaskFact): ClaimRow[] => {
      if (task.kind === "claim") { const claim = task.target ? claimById.get(task.target) : undefined; return claim ? [claim] : []; }
      if (task.kind !== "order_item" || task.category !== "클레임" || !task.target) return [];
      const own = openClaims.get(task.target) ?? [];
      // 취소된 주문 출고의 클레임은 이미 출고됐다고 확인된 취소 하나다. 하나로 정해지지 않으면 어느 것인지 모른다.
      if (task.action !== "canceled_shipment") return own;
      const canceled = own.filter(claim => claim.kind === "cancel" && claim.cancel_state === "출고됨");
      return canceled.length === 1 ? canceled : [];
    };
    /** 할 일마다 그 클레임 하나. 한 주문에 열린 클레임이 둘이면 할 일의 기한을 만든 것, 없으면 기한이 가장 이른 것, 그다음은 나중에 온 것이다. */
    const claimByTask = new Map<TaskFact, ClaimRow>();
    for (const task of tasks.values()) {
      const own = candidates(task).map(claim => ({ claim, due: claimDue(claim, shippingDue(claim.order_item_id), itemRun(task, claim)) }));
      if (!own.length) continue;
      own.sort((a, b) => Number(sameTime(b.due, task.dueAt)) - Number(sameTime(a.due, task.dueAt)) || (finiteDate(a.due)?.getTime() ?? Infinity) - (finiteDate(b.due)?.getTime() ?? Infinity) 
        || b.claim.created_at.getTime() - a.claim.created_at.getTime() || scalarCompare(a.claim.id, b.claim.id));
      claimByTask.set(task, own[0]!.claim);
      if (task.action !== "canceled_shipment") task.dueAt ??= finiteDate(own[0]!.due);
    }
    const taskClaims = [...new Set(claimByTask.values())], claimedItems = new Set(taskClaims.map(claim => claim.order_item_id));
    const runById = new Map(runs.map(run => [run.id, run])), runsByItem = new Map<string, typeof runs>();
    for (const run of runs) if (claimedItems.has(run.order_item_id)) runsByItem.set(run.order_item_id, [...runsByItem.get(run.order_item_id) ?? [], run]);
    /** 반품·교환으로 돌아오는 물건을 보낸 이행. 그 교환의 재발송은 아니다. */
    const returnedRun = (claim: ClaimRow) => (runsByItem.get(claim.order_item_id) ?? []).filter(run => run.replacement_claim_id !== claim.id)
      .reduce<typeof runs[number] | undefined>((best, run) => !best || run.created_at > best.created_at ? run : best, undefined);
    const orderRuns = [...tasks.values()].flatMap(task => { const run = task.kind === "order_item" && task.target ? activeRunByItem.get(task.target) : undefined; return run ? [run] : []; });
    const claimRuns = taskClaims.flatMap(claim => { const run = latestRunByItem.get(claim.order_item_id); return run ? [run] : []; });
    const lastEvents = await lastClaimEvents(context, taskClaims), stopReplies = await stopReplyTimes(context, taskClaims.filter(claim => claim.kind === "cancel").map(claim => claim.id));
    const priors = await priorReturns(context, taskClaims.filter(claim => claim.kind !== "cancel" && (claim.return_state === "판매자회수안내대기" || claim.return_state === "판매처처리대기")));
    /** 앞 물건의 종류와 그것을 받은 쪽. 받은 쪽을 모르면 종류만 말하지 않고 전체를 모름으로 둔다. */
    const priorOf = (claim: ClaimRow): TaskValues["priorReturn"] => {
      const prior = priors.get(claim.id);
      if (!prior || prior === "none") return prior ?? null;
      const before = claimById.get(prior.claim)!, { self, id } = supplierOf(returnedRun(before));
      return self || id !== null ? { type: before.kind as "return" | "exchange", supplierId: id } : null;
    };
    const soldOutAt = await soldOutTimes(context, [...orderRuns, ...claimRuns].filter(run => run.state === "공급사불가").map(run => run.id));
    const shipments = await currentShipments(context, [...orderRuns, ...claimRuns].flatMap(run => run.current_shipment_id ? [run.current_shipment_id] : []));
    const collected = await lastCollected(context, [...tasks.values()].flatMap(task => task.kind === "collection_scope" && task.target ? [task.target] : []));
    /** 그 상품주문의 지금 송장과 그때의 판. 고쳐진 옛 송장이면 판과 짝이 아니라 모름이다. */
    const shipmentOf = (run: typeof runs[number] | undefined): TaskValues["shipment"] => run?.current_shipment_id && shipments.get(run.current_shipment_id) === run.id
      ? { id: run.current_shipment_id, orderRevision: itemById.get(run.order_item_id)!.mutation_revision } : null;
    /** 거래 연결을 저장하기(T277-144) 전에는 지금 연결된 공급처가 없으므로, 공급처를 알면 거짓이고 모르면 모름이다. */
    const sentOutside = (from: RunSupplier) => from.id === null ? null : false;
    const claimValues = (claim: ClaimRow, unlinked = false): Partial<TaskValues> & Pick<TaskValues, "claimTask"> => {
      const run = latestRunByItem.get(claim.order_item_id), sending = sendingItems.has(claim.order_item_id), last = lastEvents.get(claim.id);
      const shipped = claimShipped(claim, run, frozenItems.has(claim.order_item_id)), badge = claimBadge(claim, shipped, run, sending), supplier = supplierOf(run);
      const kind = claimTask({ claim, badge, run, sending, canceled: !!itemById.get(claim.order_item_id)?.cancel_confirmed_at, shipped, last, unlinked });
      const known = { claimType: claim.kind as TaskValues["claimType"], claimShipped: shipped, badgeKind: badge, claimState: claim.cancel_state ?? claim.return_state, claimTask: kind };
      const supplied = (from: RunSupplier) => unlinked ? {} : { supplierId: from.id, supplierAnswer: from.self ? selfShip : null };
      if (kind === "cancel_before_shipping" || kind === "already_shipped") {
        const answer = cancelAnswer({ task: kind, claim, last, supplier, replacement: run?.kind === "replacement", unlinked, repliedAt: stopReplies.get(claim.id) ?? null, soldOutAt: run ? soldOutAt.get(run.id) ?? null : null });
        return { ...known, supplierAnswer: answer, ...(kind === "already_shipped" ? { shipment: shipmentOf(run) } : { supplierId: unlinked || answer?.state === "before_order" ? null : supplier.id, sentOutsideConnection: unlinked || answer?.state === "before_order" ? null : sentOutside(supplier) }) };
      }
      if (kind === "cancel_while_sending") return { ...known, ...supplied(supplier) };
      if (kind === "canceled_shipment") return { ...known, ...supplied(supplier), shipment: shipmentOf(run) };
      if (kind === "collection_notice" || kind === "collection_delayed") {
        const from = supplierOf(returnedRun(claim));
        return { ...known, ...supplied(from), priorReturn: priorOf(claim), ...(kind === "collection_notice" ? { sentOutsideConnection: sentOutside(from) } : {}) };
      }
      if (kind === "claim_check" && claim.kind === "exchange") {
        const resent = claim.replacement_run_id ? runById.get(claim.replacement_run_id) : undefined;
        const from = supplierOf(resent), state = replacementState(claim.replacement_run_id !== null, resent, !!resent && sendingRuns.has(resent.id), claim.exchange_outcome !== null);
        // 직접 출고는 발주 시각이 되면 바로 공급사확인이라 아직 안 보냈을 수 있다. 송장 전을 가르는 값(T277-342)이 생기기 전까지 모름이다(R484).
        const replacement = state === "shipped" && from.self ? null : state;
        return { ...known, replacement, supplierId: replacement === "shipped" && !unlinked ? from.id : null };
      }
      return known;
    };
    const claimFacts = new Map([...claimByTask].map(([task, claim]) => [task, claimValues(claim, task.relation === "unlinked_claim")]));
    const claimDeadlineOf = (claim: ClaimRow, due: Date | null) => claimDeadline(due, claim, shippingDue(claim.order_item_id), latestRunByItem.get(claim.order_item_id));
    for (const [task, claim] of claimByTask) {
      const kind = task.kind === "claim" ? claimFacts.get(task)!.claimTask : task.action === "canceled_shipment" ? "canceled_shipment" : null;
      if (kind === "canceled_shipment") task.dueAt = null;
      // 보내는 중에 온 취소는 기한과 그 종류가 둘 다 있거나 둘 다 없다(API.md §21). 예외의 기한이 어느 원천과도 다르면 원천의 기한을 쓰고, 그것도 종류나 날짜만인지를 모르면 기한 전체가 모름이다.
      if (kind === "cancel_while_sending") {
        const own = finiteDate(claimDue(claim, shippingDue(claim.order_item_id), latestRunByItem.get(claim.order_item_id)));
        task.dueAt = [task.dueAt, own].find(due => { const { deadlineKind, dueDateOnly } = claimDeadlineOf(claim, due); return deadlineKind !== null && dueDateOnly !== null; }) ?? null;
      }
      const states = task.exceptions.map(id => exceptionById.get(id)?.state);
      // 생길 때부터 급한 할 일이다. 회수 지연은 맡거나 미룬 동안만 급하지 않다. 기한을 모르는 종류는 급하다고 하지 않는다(API.md §21).
      if (kind === "canceled_shipment" || urgentFromStart.has(kind) && !states.includes("담당중") && !states.every(state => state === "미룸")) task.urgent = true;
      else if (calmWithoutDue.has(kind) && task.dueAt === null) task.urgent = false;
    }
    for (const task of tasks.values()) if (task.action === "canceled_shipment" && !claimByTask.has(task)) gaps.push({ exceptionId: task.exceptions[0]!, kind: "canceled_shipment_claim", causeDomain: "order_item", missing: "취소된 주문 출고의 클레임" });
    const templateDeadline = (task: TaskFact, due: Date | null) => {
      const source = templateSources.get(task);
      return source && due && (source.orders.some(id => scheduledByItem.get(id)?.some(at => sameTime(at, due))) || source.suppliers.some(supplier => isDispatchTime(source.option, supplier, due))) ? dispatchSchedule(due) : undefined;
    };
    // 급함과 기한을 모두 합친 뒤에 정한다. 그래야 기한의 종류가 저장하는 due_at과 어긋나지 않는다.
    const valuesOf = (task: TaskFact): TaskValues => {
      const values = unknownValues(), due = task.dueAt;
      values.badgeKind = directBadge(task.action, task.category);
      if (task.action === "mapping") {
        const source = mappingSources.get(task);
        if (!source) return values;
        const missing = source.options.flatMap(id => missingFields.get(id) ?? []), connected = source.states.every(state => state === "연결됨");
        values.badgeKind = source.states.includes("재확인필요") ? "connection_check" : !connected ? "connection_required" : missingBadge(missing);
        if (connected) values.missingFields = missingFieldsOf(missing);
        values.waiting = source.counted ?? null;
        const orders = source.waiting.filter(id => activeRunByItem.get(id)?.kind !== "replacement" && sameTime(due, shippingDue(id)));
        return { ...values, ...(orders.length ? { deadlineKind: "shipping", dueDateOnly: isDateOnly(due!) } : due && source.options.some(id => isDispatchTime(id, null, due)) ? dispatchSchedule(due) : {}) };
      }
      const claim = claimByTask.get(task);
      if (task.kind === "claim") return claim ? { ...values, ...claimFacts.get(task), ...claimDeadlineOf(claim, due) } : values;
      if (task.kind === "order_item" && task.target) {
        values.orderedAt = orderedById.get(task.target) ?? null;
        const run = activeRunByItem.get(task.target), known = claimFacts.get(task);
        // 취소된 주문 출고는 생길 때부터 급하고 기한이 없다(API.md §21).
        if (task.action === "canceled_shipment") return { ...values, badgeKind: "cancel_check", claimType: "cancel", claimShipped: true, claimState: known?.claimState ?? null, claimTask: "canceled_shipment", claimId: claim?.id ?? null,
          supplierId: supplierOf(run).id, supplierAnswer: supplierOf(run).self ? selfShip : null, shipment: shipmentOf(run) };
        const own = [...new Set(task.exceptions.flatMap(id => exceptionById.get(id)?.supplier_id ?? []))], from = supplierOf(run);
        // 발주서 빈칸의 공급처는 그 양식의 공급처다. 대체 공급처를 고른 뒤에는 이행의 공급처와 다를 수 있다.
        const supplier = task.action === "template_input" && own.length === 1 ? { self: selfIds.has(own[0]!), id: selfIds.has(own[0]!) ? null : own[0]! } : from;
        if (task.action === "supplier_resolution") values.supplierAnswer = soldOutAnswer(supplier, run ? soldOutAt.get(run.id) ?? null : null);
        else if (supplier.self && task.action !== "tracking_confirmation") values.supplierAnswer = selfShip;
        if (task.action !== "tracking_confirmation") values.supplierId = supplier.id;
        if (task.action === "tracking_input" || task.action === "tracking_confirmation") values.shipment = shipmentOf(run);
        if (claim) return { ...values, claimType: known!.claimType!, claimShipped: known!.claimShipped!, claimState: known!.claimState!, claimId: claim.id, ...claimDeadline(due, claim, shippingDue(task.target), run) };
        return { ...values, ...templateDeadline(task, due) ?? orderDeadline(due, shippingDue(task.target), run, run?.replacement_claim_id ? claimById.get(run.replacement_claim_id) : undefined) };
      }
      if (task.action === "supplier_item_name_missing") {
        // 이 할 일은 품목명이 비어 생긴 것이다. 공급처나 발주 시각도 비었으면 첫 칸이 배지와 달라 목록을 말할 수 없다.
        const missing = missingFields.get(task.target!)?.[0];
        if (missing && !missing.supplier_missing && !missing.schedule_missing) values.missingFields = missing.sku_missing ? ["item_name", "sku"] : ["item_name"];
        return { ...values, ...templateDeadline(task, due)
          ?? (templateSources.get(task)?.orders.some(id => activeRunByItem.get(id)?.kind !== "replacement" && sameTime(due, shippingDue(id))) ? { deadlineKind: "shipping", dueDateOnly: isDateOnly(due!) } : {}) };
      }
      if (task.kind === "batch" && task.target) values.supplierId = batchById.get(task.target)?.supplier_id ?? null;
      if (task.kind === "batch" && task.target && due) {
        const batch = batchById.get(task.target), shipping = (linesByBatch.get(task.target) ?? []).some(line => line.eligible && line.ended_at === null && line.fulfillment_kind !== "replacement" && sameTime(due, shippingDue(line.order_item_id)));
        if (shipping) return { ...values, deadlineKind: "shipping", dueDateOnly: isDateOnly(due) };
        if (sameTime(due, batch?.scheduled_at)) return { ...values, ...dispatchSchedule(due) };
      }
      return values;
    };
    for (const task of tasks.values()) {
      if (task.relation !== "unrelated") task.values = valuesOf(task);
      else if (task.kind === "collection_scope") {
        const key = collectionKey(task.target!, task.operation!);
        // 수집 할 일의 빈 시각은 "한 번도 성공하지 않음"으로 읽힌다(DB.md §30.3). 읽기 기록을 확인하지 못했으면 값을 넣지 않고 이 응답을 부분 확인으로 낮춘다(API.md §21).
        if (collected.has(key)) task.values = { ...unknownValues(), lastCollectedAt: collected.get(key)! };
        else gaps.push({ exceptionId: task.exceptions[0]!, kind: "collection_delayed", causeDomain: "connection", missing: "수집 할 일의 읽기 기록" });
      }
    }
    const judged = legacyDashboard ? {} : await excludedOrders(context, facts, { dayFrom, dayTo, items, activeRunByItem, latestRunByItem, claims, batches, linesByBatch, tasks: [...tasks.values()], mappingsByListing,
      supplierMissing: options => this.supplierMissing(context, options) });
    return { ...judged, legacy, retryDeliverySetsDiffer, incompleteDispatchBatches, tasks: [...tasks.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity)
      || scalarCompare(digest([a.action, a.kind, a.target, a.operation, a.listings]).toString("hex"), digest([b.action, b.kind, b.target, b.operation, b.listings]).toString("hex"))), gaps, dispatches, items: included, deadlineItems };
  }

  /** 연결은 정해졌는데 매칭 필요로 남은 옵션의 빠진 칸(DB.md §22.6). */
  private async missingFields(context: TenantContext, optionIds: string[]) {
    const ids = [...new Set(optionIds)];
    type Missing = { option_id: string; supplier_missing: boolean; schedule_missing: boolean; supplier_item_name_missing: boolean; sku_missing: boolean };
    // "발주 시각이 없어 기다리는 주문"은 서버가 아직 만들지 않아 지금 대상 주문이 없다. 모르는 것이 아니므로 NULL이 아니라 빈 배열이다.
    // 어디서 셌는지(excluded, schedule_counted_elsewhere)는 "발주 준비 안 됨"을 셀 때만 쓴다. 여기서는 빠진 칸만 읽는다.
    const rows = ids.length ? (await documented<Missing>(preparationSql, { seller: context.sellerId, on_sale_options: ids, waiting_items: [] }).execute(context.tx)).rows : [];
    return new Map(rows.map(row => [row.option_id, [row]]));
  }

  /** 공급처가 빠진 옵션. 빠진 칸을 정하는 식 하나를 쓰되 이 칸만 읽어, 쓰지 않는 칸은 계산하지 않게 한다. */
  private async supplierMissing(context: TenantContext, optionIds: string[]): Promise<Set<string>> {
    if (!optionIds.length) return new Set();
    const preparation = documented(preparationSql, { seller: context.sellerId, on_sale_options: optionIds, waiting_items: [] });
    return new Set((await sql<{ option_id: string }>`select n.option_id from (${preparation}) n where n.supplier_missing`.execute(context.tx)).rows.map(row => row.option_id));
  }

  /** 옵션의 켜진 발주 시각인지 답하는 함수. 공급처가 null이면 옵션의 지금 공급처를 본다. */
  private async dispatchTimes(context: TenantContext, wanted: { option: string; supplier: string | null }[]) {
    const pairs = [...new Map(wanted.map(row => [JSON.stringify([row.option, row.supplier]), row])).values()], weekdays = new Map<string, number>();
    const key = (option: string, supplier: string | null, time: string) => JSON.stringify([option, supplier, time]);
    if (pairs.length) for (const row of (await sql<{ option_id: string; supplier_id: string | null; at: string; weekdays: number }>`select w.option_id,w.supplier_id,to_char(q.local_time,'HH24:MI') as at,q.weekdays
      from unnest(${pairs.map(row => row.option)}::uuid[],${pairs.map(row => row.supplier)}::uuid[]) as w(option_id,supplier_id)
      join sale_options o on o.seller_id=${context.sellerId}::uuid and o.id=w.option_id join products p on p.seller_id=o.seller_id and p.id=o.product_id
      left join supplier_dispatch_sources d on d.seller_id=o.seller_id and d.supplier_id=coalesce(w.supplier_id,o.supplier_override_id,p.default_supplier_id)
      join product_schedules s on s.seller_id=o.seller_id and s.id=coalesce(o.schedule_override_id,p.default_schedule_id,d.schedule_id) and s.enabled
      join schedule_slots q on q.seller_id=s.seller_id and q.schedule_id=s.id and q.enabled and q.retired_at is null`.execute(context.tx)).rows) {
      const id = key(row.option_id, row.supplier_id, row.at); weekdays.set(id, (weekdays.get(id) ?? 0) | row.weekdays);
    }
    return (option: string, supplier: string | null, due: Date) => {
      const local = new Date(due.getTime() + 9 * 60 * 60_000), text = local.toISOString();
      // 저장된 요일은 월=1부터 일=64까지의 합이다.
      return text.endsWith(":00.000Z") && ((weekdays.get(key(option, supplier, text.slice(11, 16))) ?? 0) & 1 << (local.getUTCDay() + 6) % 7) !== 0;
    };
  }
}
