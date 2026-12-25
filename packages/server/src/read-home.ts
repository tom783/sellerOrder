import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { category, isUrgent, type SourceFacts } from "./read-source.ts";
import { digest, kstPeriod, scalarCompare } from "./read-request.ts";
import { dispatchAttention } from "./home-task-rows.ts";
import { homeTaskGroup } from "./home-task-group.ts";
import { documented, preparationSql } from "./home-catalog-sql.ts";
import { claimBadge, claimDeadline, claimShipped, directBadge, dispatchSchedule, isDateOnly, missingBadge, orderDeadline, sameTime, sendingStates, unknownValues, type TaskValues } from "./home-task-facts.ts";
import type { S } from "./read-model.ts";

export interface TaskFact {
  action: string; kind: Selectable<Database["read_snapshot_tasks"]>["target_kind"]; target: string | null;
  operation: string | null; category: S["HomeTaskCategory"]; urgent: boolean; dueAt: Date | null;
  relation: "product" | "unlinked_sale" | "unrelated"; products: string[]; exceptions: string[]; listings: string[]; jobs: string[];
  derivedOnRead?: boolean;
  /** 재고 품절의 원인. 원천은 T277-126·155가 만든다. */
  stockCauses?: ("own" | "trading_partner")[];
  /** 같은 스냅샷에 고정할 배지·기한·클레임 값. 상품과 무관한 할 일에는 없다. */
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
}

/** R144/API17 typed action normalization. Unknown source semantics remain coverage gaps. */
export class HomeReadRepository {
  async load(context: TenantContext, facts: SourceFacts, legacyDashboard = false): Promise<HomeFacts> {
    const { tx } = context;
    const items = await tx.selectFrom("order_items").select(["id", "listing_id", "sale_option_id", "cancel_confirmed_at", "dispatch_due_at"]).execute();
    const runs = await tx.selectFrom("fulfillment_runs").select(["id", "order_item_id", "state", "ended_at", "kind", "replacement_claim_id", "created_at"]).execute();
    const batches = await tx.selectFrom("purchase_orders").selectAll().execute();
    const period = kstPeriod(facts.asOf), dayFrom = new Date(Date.parse(period.to) - 86_400_000), dayTo = new Date(period.to);
    // Evaluate frozen inclusion and each actual success event in PostgreSQL, so
    // comparisons preserve the stored microseconds and share the read transaction.
    // An exclusion removes one line, not the order: a returned order has a new line (DB.md §16.2).
    const lines = (await sql<{ id: string; batch_id: string; order_item_id: string; fulfillment_kind: string; ended_at: Date | null; eligible: boolean; sent_today: boolean; included_at_freeze: boolean }>`
      with successes as materialized (
        select e.batch_id, min(e.occurred_at) as first_success
        from state_events e where e.seller_id=${context.sellerId}::uuid and e.domain='batch' and e.to_state='전달됨'
          and e.transition_id not in ('TRN-PO-37','TRN-PO-40') and e.occurred_at>=${dayFrom} and e.occurred_at<${dayTo}
        group by e.batch_id
      ), excluded as materialized (
        select distinct e.line_id from po_exclusions e
        where e.seller_id=${context.sellerId}::uuid and (e.override_by is null or e.reason='양식 필수 칸 비어 있음')
      )
      select l.id,l.batch_id,l.order_item_id,l.ended_at,f.kind as fulfillment_kind,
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
    const claims = await tx.selectFrom("claims").select(["id", "order_item_id", "closed_at", "kind", "cancel_state", "return_state", "deadline_at", "deadline_date_only"]).execute();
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
    const mappingSources = new Map<TaskFact, { states: string[]; options: string[]; waiting: string[] }>();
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
      const dues = evidence.flatMap(e => e.due_at ? [e.due_at.getTime()] : []);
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
      const base = { category: cat!, urgent: isUrgent(e), dueAt: e.due_at, exceptions: [e.id], listings: [] as string[], jobs: [] as string[], operation: null };
      const fail = (missing: string) => gaps.push({ exceptionId: e.id, kind: e.kind, causeDomain: e.cause_domain, missing });
      if (!cat) { fail("공개 category 대응"); continue; }
      const columns = templateByException.get(e.id);
      if (columns?.supplier_name) {
        const item = itemById.get(e.cause_id), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
        if (e.due_at === null) fail("공급처 품목명의 발주 기한");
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
          if (!products.length || !e.due_at) { fail("발송 기한을 넘기는 차수의 상품과 기한"); continue; }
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
        // The public contract has no row for a claim without a product. Say it is unconfirmed instead of hiding it.
        if (claim && claim.closed_at === null && cat === "클레임" && itemById.get(claim.order_item_id)?.sale_option_id === null) {
          gaps.push({ exceptionId: e.id, kind: "claim_without_option", causeDomain: "claim", missing: "클레임 주문의 판매 옵션" }); continue;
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
      if (batch.state === "전달실패" && sent.size && (sent.size !== remaining.size || [...sent].some(id => !remaining.has(id)))) retryDeliverySetsDiffer = true;
      const selected = waiting ? remaining : sent;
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
    const frozenItems = new Set<string>(), sendingItems = new Set<string>();
    if (openClaims.size) for (const batch of batches) for (const line of linesByBatch.get(batch.id) ?? []) {
      if (batch.frozen_at !== null) frozenItems.add(line.order_item_id);
      if (sendingStates.has(batch.state) && line.ended_at === null) sendingItems.add(line.order_item_id);
    }
    const mappingFacts = await this.mappingFacts(context, [...mappingSources.values()].filter(source => source.states.every(state => state === "연결됨")).flatMap(source => source.options));
    const orderItemIds = [...tasks.values()].flatMap(task => task.kind === "order_item" && task.target ? [task.target] : []);
    const orderedRows = orderItemIds.length ? (await sql<{ id: string; ordered_at: Date | number | null }>`select i.id,o.ordered_at from order_items i join orders o on o.seller_id=i.seller_id and o.id=i.order_id
      where i.seller_id=${context.sellerId}::uuid and i.id=any(${orderItemIds}::uuid[])`.execute(tx)).rows : [];
    const orderedById = new Map(orderedRows.map(row => [row.id, row.ordered_at instanceof Date ? row.ordered_at : null]));
    const shippingDue = (id: string) => itemById.get(id)?.dispatch_due_at ?? null;
    const claimValues = (claim: typeof claims[number]) => {
      const run = latestRunByItem.get(claim.order_item_id), shipped = claimShipped(claim, run, frozenItems.has(claim.order_item_id));
      return { run, claimType: claim.kind as TaskValues["claimType"], claimShipped: shipped, badgeKind: claimBadge(claim, shipped, run, sendingItems.has(claim.order_item_id)) };
    };
    // 급함과 기한을 모두 합친 뒤에 정한다. 그래야 기한의 종류가 저장하는 due_at과 어긋나지 않는다.
    const valuesOf = (task: TaskFact): TaskValues => {
      const values = unknownValues(), due = task.dueAt;
      values.badgeKind = directBadge(task.action, task.category);
      if (task.action === "mapping") {
        const source = mappingSources.get(task);
        if (!source) return values;
        values.badgeKind = source.states.includes("재확인필요") ? "connection_check" : source.states.some(state => state !== "연결됨") ? "connection_required"
          : source.options.length ? missingBadge(source.options.flatMap(id => mappingFacts.missing.get(id) ?? [])) : null;
        const orders = source.waiting.filter(id => activeRunByItem.get(id)?.kind !== "replacement" && sameTime(due, shippingDue(id)));
        return { ...values, ...(orders.length ? { deadlineKind: "shipping", dueDateOnly: isDateOnly(due!) } : due && source.options.some(id => mappingFacts.isDispatchTime(id, due)) ? dispatchSchedule(due) : {}) };
      }
      if (task.kind === "claim") {
        const claim = task.target ? claimById.get(task.target) : undefined;
        if (!claim) return values;
        const { run, ...known } = claimValues(claim);
        return { ...values, ...known, ...claimDeadline(due, claim, shippingDue(claim.order_item_id), run) };
      }
      if (task.kind === "order_item" && task.target) {
        values.orderedAt = orderedById.get(task.target) ?? null;
        // 취소된 주문 출고는 생길 때부터 급하고 기한이 없다(API.md §21).
        if (task.action === "canceled_shipment") return { ...values, badgeKind: "cancel_check", claimType: "cancel", claimShipped: true };
        const run = activeRunByItem.get(task.target), own = openClaims.get(task.target) ?? [];
        if (task.category === "클레임" && own.length === 1) {
          const { claimType, claimShipped } = claimValues(own[0]!);
          return { ...values, claimType, claimShipped, ...claimDeadline(due, own[0]!, shippingDue(task.target), run) };
        }
        if (task.action === "template_input") return { ...values, ...dispatchSchedule(due) };
        return { ...values, ...orderDeadline(due, shippingDue(task.target), run, run?.replacement_claim_id ? claimById.get(run.replacement_claim_id) : undefined) };
      }
      if (task.action === "supplier_item_name_missing") return { ...values, ...dispatchSchedule(due) };
      if (task.kind === "batch" && task.target && due) {
        const batch = batchById.get(task.target), shipping = (linesByBatch.get(task.target) ?? []).some(line => line.eligible && line.ended_at === null && line.fulfillment_kind !== "replacement" && sameTime(due, shippingDue(line.order_item_id)));
        if (shipping) return { ...values, deadlineKind: "shipping", dueDateOnly: isDateOnly(due) };
        if (sameTime(due, batch?.scheduled_at)) return { ...values, ...dispatchSchedule(due) };
      }
      return values;
    };
    for (const task of tasks.values()) if (task.relation !== "unrelated") task.values = valuesOf(task);
    return { legacy, retryDeliverySetsDiffer, incompleteDispatchBatches, tasks: [...tasks.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity)
      || scalarCompare(digest([a.action, a.kind, a.target, a.operation, a.listings]).toString("hex"), digest([b.action, b.kind, b.target, b.operation, b.listings]).toString("hex"))), gaps, dispatches, items: included, deadlineItems };
  }

  /** 연결은 정해졌는데 매칭 필요로 남은 옵션의 빠진 칸(DB.md §22.6)과 켜진 발주 시각. */
  private async mappingFacts(context: TenantContext, optionIds: string[]) {
    const ids = [...new Set(optionIds)];
    const rows = ids.length ? (await documented<{ option_id: string; supplier_missing: boolean; schedule_missing: boolean; supplier_item_name_missing: boolean; sku_missing: boolean }>(
      preparationSql, { seller: context.sellerId, on_sale_options: ids }).execute(context.tx)).rows : [];
    const slots = ids.length ? (await sql<{ option_id: string; at: string; weekdays: number }>`select o.id as option_id,to_char(q.local_time,'HH24:MI') as at,q.weekdays
      from sale_options o join products p on p.seller_id=o.seller_id and p.id=o.product_id
      left join supplier_dispatch_sources d on d.seller_id=o.seller_id and d.supplier_id=coalesce(o.supplier_override_id,p.default_supplier_id)
      join product_schedules s on s.seller_id=o.seller_id and s.id=coalesce(o.schedule_override_id,p.default_schedule_id,d.schedule_id) and s.enabled
      join schedule_slots q on q.seller_id=s.seller_id and q.schedule_id=s.id and q.enabled and q.retired_at is null
      where o.seller_id=${context.sellerId}::uuid and o.id=any(${ids}::uuid[])`.execute(context.tx)).rows : [];
    return { missing: new Map(rows.map(row => [row.option_id, [row]])), isDispatchTime(option: string, due: Date) {
      const local = new Date(due.getTime() + 9 * 60 * 60_000), text = local.toISOString();
      // 저장된 요일은 월=1부터 일=64까지의 합이다.
      return text.endsWith(":00.000Z") && slots.some(slot => slot.option_id === option && slot.at === text.slice(11, 16) && (slot.weekdays & 1 << (local.getUTCDay() + 6) % 7) !== 0);
    } };
  }
}
