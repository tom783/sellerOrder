import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import { category, isUrgent, type SourceFacts } from "./read-source.ts";
import { digest, kstPeriod, scalarCompare } from "./read-request.ts";
import type { S } from "./read-model.ts";

export interface TaskFact {
  action: string; kind: Selectable<Database["read_snapshot_tasks"]>["target_kind"]; target: string | null;
  operation: string | null; category: S["HomeTaskCategory"]; urgent: boolean; dueAt: Date | null;
  relation: "product" | "unlinked_sale" | "unrelated"; products: string[]; exceptions: string[]; listings: string[]; jobs: string[];
}
export interface HomeFacts {
  tasks: TaskFact[]; gaps: { exceptionId: string; kind: string; causeDomain: string; missing: string }[];
  dispatches: Selectable<Database["purchase_orders"]>[];
  items: { batch_id: string; order_item_id: string; product_id: string | null; sale_option_id: string | null }[];
}

/** R144/API17 typed action normalization. Unknown source semantics remain coverage gaps. */
export class HomeReadRepository {
  async load(context: TenantContext, facts: SourceFacts): Promise<HomeFacts> {
    const { tx } = context;
    const items = await tx.selectFrom("order_items").select(["id", "listing_id", "sale_option_id", "cancel_confirmed_at"]).execute();
    const runs = await tx.selectFrom("fulfillment_runs").select(["id", "order_item_id", "state", "ended_at"]).execute();
    const batches = await tx.selectFrom("purchase_orders").selectAll().execute();
    const lines = await tx.selectFrom("po_lines as l").innerJoin("purchase_orders as b", "b.id", "l.batch_id")
      .select(["l.batch_id", "l.order_item_id", "l.ended_at"])
      .select(sql<boolean>`l.ended_at is null or (b.frozen_at is not null and l.ended_at>b.frozen_at)`.as("included_at_freeze")).execute();
    const assignments = await tx.selectFrom("po_assignments").select(["batch_id", "order_item_id"]).execute();
    const exclusions = await tx.selectFrom("po_exclusions as e").innerJoin("purchase_orders as b", "b.id", "e.batch_id")
      .select(["e.batch_id", "e.order_item_id"]).select(sql<boolean>`b.frozen_at is null or e.checked_at<=b.frozen_at`.as("applies_to_membership")).execute();
    const jobs = await tx.selectFrom("jobs").select(["id", "kind", "connection_id", "state"]).execute();
    const inputs = await tx.selectFrom("job_input_snapshots").select(["job_id", "batch_id"]).execute();
    const claims = await tx.selectFrom("claims").select(["id", "order_item_id", "closed_at", "cancel_state", "return_state"]).execute();
    const itemById = new Map(items.map(item => [item.id, item]));
    const optionById = new Map(facts.options.map(option => [option.id, option]));
    const productIdSet = new Set(facts.products.map(product => product.id));
    const activeRunByItem = new Map<string, typeof runs[number]>();
    for (const run of runs) if (run.ended_at === null && !activeRunByItem.has(run.order_item_id)) activeRunByItem.set(run.order_item_id, run);
    const targetsByException = new Map<string, typeof facts.targets>();
    for (const target of facts.targets) { const group = targetsByException.get(target.exception_id) ?? []; group.push(target); targetsByException.set(target.exception_id, group); }
    const tasks = new Map<string, TaskFact>();
    const gaps: HomeFacts["gaps"] = [];
    const productIds = (ids: string[]) => [...new Set(ids.flatMap(id => {
      const item = itemById.get(id), option = item?.sale_option_id ? optionById.get(item.sale_option_id) : undefined;
      return option && option.retired_at === null && productIdSet.has(option.product_id) ? [option.product_id] : [];
    }))].sort(scalarCompare);
    const add = (task: TaskFact, identity?: unknown) => {
      const key = JSON.stringify([task.action, task.kind, identity ?? task.target, task.operation]);
      const previous = tasks.get(key);
      if (!previous) { tasks.set(key, task); return; }
      previous.urgent ||= task.urgent;
      previous.dueAt = previous.dueAt === null ? task.dueAt : task.dueAt === null ? previous.dueAt : new Date(Math.min(previous.dueAt.getTime(), task.dueAt.getTime()));
      for (const field of ["products", "exceptions", "listings", "jobs"] as const) previous[field] = [...new Set([...previous[field], ...task[field]])].sort(scalarCompare);
      if (previous.products.length) previous.relation = "product";
    };
    // All exact-key members precede state selection. Reconfirmation is a home task even
    // when it is excluded from the separate SCR-05 connection-needed count.
    const groups = new Map<string, typeof facts.listings>();
    for (const listing of facts.listings) {
      const key = JSON.stringify([listing.sales_source_id, listing.external_product_id === null ? "raw_name" : "external_id", listing.external_product_id ?? listing.product_name_raw, listing.option_text_raw]);
      const group = groups.get(key) ?? []; group.push(listing); groups.set(key, group);
    }
    const mappedExceptions = new Set<string>();
    for (const [key, members] of groups) {
      const ids = members.map(l => l.id), affected = items.filter(i => i.listing_id && ids.includes(i.listing_id));
      const evidence = facts.exceptions.filter(e => (e.cause_domain === "listing" && ids.includes(e.cause_id)) ||
        facts.targets.some(t => t.exception_id === e.id && t.order_item_id && affected.some(i => i.id === t.order_item_id) && runs.some(r => r.order_item_id === t.order_item_id && r.state === "매칭필요" && r.ended_at === null)));
      if (!members.some(l => ["발견됨", "제안있음", "재확인필요"].includes(l.mapping_state)) && !evidence.length) continue;
      const products = [...new Set([...productIds(affected.map(i => i.id)), ...facts.mappings.filter(m => ids.includes(m.listing_id)).flatMap(m => {
        const option = facts.options.find(o => o.id === m.sale_option_id && o.retired_at === null);
        return option && facts.products.some(p => p.id === option.product_id) ? [option.product_id] : [];
      })])].sort(scalarCompare);
      evidence.forEach(e => mappedExceptions.add(e.id));
      add({ action: "mapping", kind: "mapping_group", target: null, operation: null, category: "발주·상품", urgent: evidence.some(isUrgent), dueAt: evidence.find(e => e.due_at)?.due_at ?? null,
        relation: products.length ? "product" : "unlinked_sale", products, exceptions: evidence.map(e => e.id), listings: ids, jobs: [] }, key);
    }
    for (const e of facts.exceptions) {
      if (mappedExceptions.has(e.id)) continue;
      const cat = category(e.category);
      const base = { category: cat!, urgent: isUrgent(e), dueAt: e.due_at, exceptions: [e.id], listings: [] as string[], jobs: [] as string[], operation: null };
      const fail = (missing: string) => gaps.push({ exceptionId: e.id, kind: e.kind, causeDomain: e.cause_domain, missing });
      if (!cat) { fail("공개 category 대응"); continue; }
      let batch = e.cause_domain === "batch" ? batches.find(b => b.id === e.cause_id && b.state !== "취소됨") : undefined;
      const job = e.cause_domain === "job" ? jobs.find(j => j.id === e.cause_id) : undefined;
      if (job?.kind === "supplier.upload") batch = batches.find(b => b.id === inputs.find(i => i.job_id === job.id)?.batch_id && b.state !== "취소됨");
      if (batch) {
        const action = batch.state === "무응답" ? "batch_confirmation" : ["판매자발송대기", "방확인대기"].includes(batch.state) ? "kakao_delivery_confirmation"
          : job?.kind === "supplier.upload" && e.kind === "human_check_timeout" ? "supplier_upload_manual" : undefined;
        if (!action) { fail("현재 차수 처리 action"); continue; }
        const products = productIds(lines.filter(l => l.batch_id === batch.id).map(l => l.order_item_id));
        if (!products.length) { fail("차수 전체 상품 연관"); continue; }
        add({ ...base, action, kind: "batch", target: batch.id, relation: "product", products, jobs: job ? [job.id] : [] }); continue;
      }
      if (e.cause_domain === "claim") {
        const claim = claims.find(c => c.id === e.cause_id);
        const products = claim ? productIds([claim.order_item_id]) : [];
        if (!claim || claim.closed_at !== null || !products.length || cat !== "클레임") { fail("현재 클레임/상품 연관"); continue; }
        add({ ...base, action: "claim_confirmation", kind: "claim", target: claim.id, relation: "product", products }); continue;
      }
      const run = e.cause_domain === "fulfillment" ? runs.find(r => r.id === e.cause_id && r.ended_at === null) : undefined;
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
    const period = kstPeriod(facts.asOf), dayFrom = Date.parse(period.to) - 86_400_000, dayTo = Date.parse(period.to);
    const dispatches = batches.filter(b => b.state !== "취소됨" && b.scheduled_at.getTime() >= dayFrom && b.scheduled_at.getTime() < dayTo);
    const included: HomeFacts["items"] = [];
    for (const batch of dispatches) for (const line of lines.filter(l => l.batch_id === batch.id)) {
      if (included.some(i => i.batch_id === batch.id && i.order_item_id === line.order_item_id)) continue;
      if (exclusions.some(e => e.batch_id === batch.id && e.order_item_id === line.order_item_id && e.applies_to_membership)) continue;
      const assignment = assignments.find(a => a.order_item_id === line.order_item_id);
      if (batch.frozen_at !== null ? !line.included_at_freeze : line.ended_at !== null || !assignment || assignment.batch_id !== batch.id) continue;
      const item = items.find(i => i.id === line.order_item_id), option = facts.options.find(o => o.id === item?.sale_option_id);
      included.push({ batch_id: batch.id, order_item_id: line.order_item_id, product_id: option?.product_id ?? null, sale_option_id: item?.sale_option_id ?? null });
    }
    return { tasks: [...tasks.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity)
      || scalarCompare(digest([a.action, a.kind, a.target, a.operation, a.listings]).toString("hex"), digest([b.action, b.kind, b.target, b.operation, b.listings]).toString("hex"))), gaps, dispatches, items: included };
  }
}
