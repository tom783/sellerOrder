import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import { category, iso, isUrgent, ReadSourceRepository, type SourceFacts } from "./read-source.ts";
import { HomeReadRepository, type HomeFacts } from "./read-home.ts";
import { observed, safeInteger, type S } from "./read-model.ts";
import { kstPeriod, type ReadQuery } from "./read-request.ts";
import { ApiError } from "./problem.ts";

/** Map only documented phase-one routes; unknown stored values are never guessed. */
export function batchChannel(value: string | null): S["Batch"]["channel"] {
  return value === "trade_link" || value === "manual" || value === "self" ? value : "unknown";
}

/** The legacy dashboard keeps exception-ID counts, independently of HomeTask grouping. */
export class DashboardReader {
  readonly source: ReadSourceRepository;
  readonly home: HomeReadRepository;
  constructor(source = new ReadSourceRepository(), home = new HomeReadRepository()) { this.source = source; this.home = home; }
  async get(context: TenantContext, query: ReadQuery): Promise<S["Dashboard"]> {
    const facts = await this.source.load(context), home = await this.home.load(context, facts, true);
    const period = { ...kstPeriod(facts.asOf), ...(query.from ? { from: query.from, to: query.to! } : {}) };
    const revenue = (await this.source.revenue(context, facts, period)).get("seller")!;
    const urgent = facts.exceptions.filter(isUrgent), other = facts.exceptions.filter(e => !isUrgent(e));
    const groups = (["발주·상품", "송장", "연결·실행기", "클레임"] as const).flatMap(cat => {
      const rows = facts.exceptions.filter(e => category(e.category) === cat);
      return rows.length ? [{ category: cat, count: rows.length, urgentCount: rows.filter(isUrgent).length,
        earliestDueAt: rows.some(e => e.due_at) ? new Date(Math.min(...rows.flatMap(e => e.due_at ? [e.due_at.getTime()] : []))).toISOString() : null }] : [];
    });
    const count = await context.tx.selectFrom("claims").select(eb => eb.fn.countAll<string>().as("n")).where("closed_at", "is", null).executeTakeFirstOrThrow();
    const ready = (await sql<{ n: string }>`select count(*)::text n from products p where p.retired_at is null
      and exists(select 1 from sale_options o where o.product_id=p.id and o.retired_at is null)
      and not exists(select 1 from sale_options o where o.product_id=p.id and o.retired_at is null and (
        coalesce(o.supplier_override_id,p.default_supplier_id) is null or
        not exists(select 1 from product_schedules s where s.id=coalesce(o.schedule_override_id,p.default_schedule_id) and s.enabled) or
        not exists(select 1 from option_components c where c.sale_option_id=o.id) or
        (select count(distinct k.supplier_id) from option_components c join skus k on k.id=c.sku_id where c.sale_option_id=o.id)>1))`.execute(context.tx)).rows[0]!.n;
    const connections: S["Connection"][] = facts.connections.slice(0, 100).map(c => ({ id: c.id, revision: safeInteger(c.mutation_revision), provider: "toss_shopping", externalAccountId: c.external_account_id,
      name: facts.sources.find(s => s.id === c.sales_source_id)?.label ?? "판매처 연결", state: c.state, capabilities: [], credentialConfigured: c.credential_ref !== null,
      credentialExpiresAt: iso(c.expires_at), lastSuccessAt: iso(c.last_success_at), nextCollectionAt: iso(c.next_collect_at), loginState: "해당없음", disconnectPending: false, failureCode: null, helpUrl: null }));
    const open = await context.tx.selectFrom("purchase_orders").select("id").where("completed_at", "is", null).where("state", "!=", "취소됨").orderBy("scheduled_at").orderBy("id").limit(100).execute();
    return { connections, preparation: { activeProductCount: facts.products.length, readyProductCount: safeInteger(ready), asOf: facts.asOf },
      openBatches: await this.batches(context, open.map(b => b.id)),
      urgentItems: await this.exceptions(context, facts, urgent.slice(0, 100).map(e => e.id)), exceptionGroups: groups,
      claimInProgressCount: safeInteger(count.n), revenue, asOf: facts.asOf,
      counts: { urgent: observed(urgent.length, facts.coverage.tasks), otherTodos: observed(other.length, facts.coverage.tasks), todayDispatch: this.today(facts, home) } };
  }

  today(facts: SourceFacts, home: HomeFacts): S["TodayDispatchCounts"] {
    const date = new Date(Date.parse(facts.asOf) + 9 * 3_600_000).toISOString().slice(0, 10), coverage = facts.coverage.dispatches;
    if (coverage.state !== "complete") return { date, state: "uncollected", total: null, toSend: null, sent: null, asOf: null, stale: true };
    const population = home.legacy ?? home;
    const today = population.dispatches.filter(b => b.state !== "취소됨" && new Date(b.scheduled_at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10) === date);
    const ids = new Set(today.map(b => b.id)), sentIds = new Set(today.filter(b => b.delivered_at !== null).map(b => b.id));
    const items = population.items.filter(item => ids.has(item.batch_id)), sent = items.filter(item => sentIds.has(item.batch_id)).length;
    return { date, state: "known", total: items.length, toSend: items.length - sent, sent, asOf: coverage.asOf!, stale: coverage.stale };
  }

  async exceptions(context: TenantContext, facts: SourceFacts, ids: string[]): Promise<S["Exception"][]> {
    const targets = await context.tx.selectFrom("exception_targets as t").leftJoin("order_items as i", "i.id", "t.order_item_id")
      .leftJoin("sale_options as o", "o.id", "i.sale_option_id").leftJoin("products as p", "p.id", "o.product_id")
      .select(["t.exception_id", "i.id", "i.name_snapshot", "i.option_snapshot", "i.sale_option_id", "p.id as product_id", "p.name"]).where("t.exception_id", "in", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).execute();
    return ids.map(id => {
      const e = facts.exceptions.find(e => e.id === id)!, related = targets.filter(t => t.exception_id === id), first = related[0];
      const cat = category(e.category); if (!cat) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      const delayed = e.kind === "collection_delayed", connection = delayed ? facts.connections.find(c => c.id === e.cause_id) : undefined;
      // Legacy DTO has one product slot; counts still use each distinct exception once.
      return { id, revision: safeInteger(e.version), category: cat, kind: e.kind, state: e.state as S["Exception"]["state"], productId: first?.product_id ?? null,
        salesOptionId: first?.sale_option_id ?? null, productName: delayed ? null : first?.name ?? first?.name_snapshot ?? "처리 대상 확인", optionName: first?.option_snapshot ?? "",
        causeType: e.cause_domain, causeId: e.cause_id, affectedCount: delayed ? 1 : Math.max(1, related.length), dueAt: iso(e.due_at), urgentAt: iso(e.urgent_at), immediate: e.immediate_action,
        deferredUntil: iso(e.snoozed_until), reason: "현재 처리 상태를 확인해 주세요.", actions: [], resolvedAt: null, resolutionReason: null,
        collectionScope: connection && e.read_operation_kind ? { connectionId: connection.id, connectionName: facts.sources.find(s => s.id === connection.sales_source_id)?.label ?? "판매처 연결", readKind: e.read_operation_kind as "order.collect" | "claim.read" | "product.list" } : null };
    });
  }

  async batches(context: TenantContext, ids: string[]): Promise<S["Batch"][]> {
    if (!ids.length) return [];
    const batches = await context.tx.selectFrom("purchase_orders as b").innerJoin("suppliers as s", "s.id", "b.supplier_id")
      .selectAll("b").select("s.name as supplier_name").where("b.id", "in", ids).orderBy("b.scheduled_at").orderBy("b.id").execute();
    const lines = await context.tx.selectFrom("po_lines as l").innerJoin("order_items as i", "i.id", "l.order_item_id")
      .leftJoin("sale_options as o", "o.id", "i.sale_option_id").select(["l.batch_id", "l.order_item_id", "l.product_snapshot", "l.option_snapshot", "l.quantity", "i.sale_option_id", "o.product_id"]).where("l.batch_id", "in", ids).execute();
    // Count an exclusion only while it is on the order's latest line in the batch. A returned
    // order has a new line; the same ordering fills po_exclusions.line_id (DB.md §16.2).
    const exclusions = await context.tx.selectFrom("po_exclusions as e").select("e.batch_id").where("e.batch_id", "in", ids)
      .where("e.line_id", "=", sql<string>`(select l.id from po_lines l where l.seller_id=e.seller_id and l.batch_id=e.batch_id and l.order_item_id=e.order_item_id
        order by l.ended_at desc nulls first,l.created_at desc,l.id desc limit 1)`).execute();
    const evidence = await context.tx.selectFrom("delivery_attempts").select(["id", "confirmation_kind"]).where("batch_id", "in", ids).execute();
    return batches.map(b => ({ id: b.id, revision: safeInteger(b.mutation_revision), supplierId: b.supplier_id, supplierName: b.supplier_name,
      scheduledAt: b.scheduled_at.toISOString(), state: b.state, channel: batchChannel(b.channel_snapshot), includedCount: lines.filter(l => l.batch_id === b.id).length,
      excludedCount: exclusions.filter(e => e.batch_id === b.id).length, lines: lines.filter(l => l.batch_id === b.id).map(l => ({ orderItemId: l.order_item_id, productId: l.product_id,
        salesOptionId: l.sale_option_id, productName: l.product_snapshot, optionName: l.option_snapshot, quantity: l.quantity, included: true, exclusionReason: null, revision: safeInteger(b.mutation_revision) })),
      confirmationDueAt: iso(b.confirmation_due_at), deliveredAt: iso(b.delivered_at), confirmedAt: iso(b.confirmed_at), lockedAt: iso(b.locked_at), expiresAt: iso(b.expires_at),
      previewFileId: null, previewBatchRevision: null, deliveryEvidence: b.delivered_at ? (evidence.find(e => e.id === b.delivery_attempt_id)?.confirmation_kind as S["Batch"]["deliveryEvidence"] ?? null) : null }));
  }
}
