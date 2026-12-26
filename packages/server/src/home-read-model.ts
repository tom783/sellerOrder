import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { ApiError } from "./problem.ts";
import { nearestDeadline } from "./home-task-facts.ts";

type S = components["schemas"];
/** Server-only facts after current tenant authorization and processing-action resolution.
 * This boundary does not resolve exception kinds or create a snapshot/cursor policy.
 */
export interface HomeTaskEvidence {
  task: S["HomeTask"];
  affectedIds: readonly string[];
}
export interface HomeDispatchFact {
  batch: Pick<S["Batch"], "id" | "supplierId" | "supplierName" | "scheduledAt" | "state" | "channel" | "deliveredAt"> & { lines?: S["Batch"]["lines"] };
  mode?: string | null;
  route?: string | null;
  sentToday?: boolean;
  dispatchAttention?: S["DispatchAttention"];
  orders: readonly { id: string; productId: string | null; productName?: string | null; included: boolean; moved: boolean }[];
}
export interface HomeReadInput {
  snapshot: string;
  asOf: string;
  taskCoverage: S["HomeCoverage"];
  dispatchCoverage: S["HomeCoverage"];
  taskAsOf: string | null;
  dispatchAsOf: string | null;
  taskStale: boolean;
  dispatchStale: boolean;
  connectionSummary: S["ListingConnectionSummary"];
  failedSources?: S["HomePendingDispatchSummary"]["failedSources"];
  tasks: readonly HomeTaskEvidence[];
  dispatches: readonly HomeDispatchFact[];
  /** 차수마다 고정된 가장 이른 발송 기한. 급하지 않은 차수의 응답에는 이 값이 없어 따로 받는다. */
  batchDeadlines?: ReadonlyMap<string, { scheduledAt: Date; earliestDeadline: Date | null }>;
  /** 할 일마다 저장된 기한 하나로 합쳤을 수 있는 기한의 수. null은 몇 개인지 모름이다. */
  deadlineSources?: ReadonlyMap<string, number | null>;
  /** DB.md §22.7의 값. null은 하나라도 확인하지 못함이다. */
  automaticProductCount?: number | null;
}
export const unicodeScalarCompare = (a: string, b: string) => {
  const av = Array.from(a, char => char.codePointAt(0)!);
  const bv = Array.from(b, char => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(av.length, bv.length); i++) if (av[i] !== bv[i]) return av[i]! - bv[i]!;
  return av.length - bv.length;
};
const kstDate = (at: string) => new Date(Date.parse(at) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const targetIdentity = (target: S["HomeTaskTarget"]) => target.kind === "listing_connection"
  ? [target.kind, target.salesSourceId, target.listingIdentity?.kind, target.listingIdentity?.externalProductId, target.listingIdentity?.productNameRaw, target.listingIdentity?.optionText]
  : [target.kind, target.id, target.scope?.kind, target.scope?.kind === "read" ? target.scope.readKind : target.scope?.jobKind];
const observation = (coverage: S["HomeCoverage"], value: number, asOf: string | null, stale: boolean): S["CountObservation"] => {
  if (coverage !== "complete") return { state: "uncollected", value: null, asOf: null, stale: true };
  if (asOf === null) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  return { state: "known", value, asOf, stale };
};

/** Pure read projection. The common provider supplies the *whole* authorized snapshot.
 * Passing a UI page, unresolved action registry or current-only revenue is not supported.
 */
export class HomeReadModel {
  readonly input: HomeReadInput;
  readonly tasks: readonly S["HomeTask"][];
  readonly dispatches: readonly { row: S["HomeDispatchRow"]; productIds: readonly string[]; orders: readonly { id: string; productId: string | null }[]; sentToday: boolean;
    /** 상품을 모르거나 이름이 없는 주문이 든 발주서는 읽지 못한 것이다. 하나라도 있으면 전체 수는 모름이다. */
    unread: boolean }[];
  readonly productAttributionIncomplete: boolean;
  /** Same check without batches that were only sent today: they are not in the pending product list. */
  readonly pendingAttributionIncomplete: boolean;
  readonly dispatchSourceKnown: boolean;
  constructor(input: HomeReadInput) {
    if (input.connectionSummary.asOf !== input.asOf) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    this.input = structuredClone(input);
    this.dispatchSourceKnown = input.dispatchCoverage === "complete" && !input.dispatchStale && input.dispatchAsOf !== null;
    const groups = new Map<string, { row: S["HomeTask"]; affected: Set<string> }>();
    const ids = new Map<string, string>();
    for (const evidence of input.tasks) {
      const task = evidence.task;
      const key = JSON.stringify([task.processingAction, targetIdentity(task.target)]);
      const previousKey = ids.get(task.id);
      if (previousKey !== undefined && previousKey !== key) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      ids.set(task.id, key);
      const group = groups.get(key);
      if (!group) { groups.set(key, { row: structuredClone(task), affected: new Set(evidence.affectedIds) }); continue; }
      // Conflicts indicate a broken source registry; never silently reclassify them.
      if (group.row.id !== task.id || group.row.category !== task.category || group.row.relation !== task.relation) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      group.row.urgent ||= task.urgent;
      if (group.row.urgent) group.row.state = "긴급";
      for (const product of task.products) if (!group.row.products.some(row => row.productId === product.productId && row.salesOptionId === product.salesOptionId)) group.row.products.push(structuredClone(product));
      for (const affected of evidence.affectedIds) group.affected.add(affected);
    }
    this.tasks = [...groups.values()].map(({ row, affected }) => ({ ...row, affectedCount: affected.size })).sort((a, b) => {
      const rank = (row: S["HomeTask"]) => row.urgent ? 0 : row.state === "미룸" ? 2 : 1;
      return rank(a) - rank(b) || (a.dueAt === null ? b.dueAt === null ? 0 : 1 : b.dueAt === null ? -1 : Date.parse(a.dueAt) - Date.parse(b.dueAt)) || unicodeScalarCompare(a.id, b.id);
    });
    const date = kstDate(input.asOf);
    let dispatchIncomplete = false, productAttributionIncomplete = false, pendingAttributionIncomplete = false;
    this.dispatches = input.dispatches.flatMap(fact => {
      const batch = fact.batch, scheduled = kstDate(batch.scheduledAt), route = fact.route === undefined ? batch.channel : fact.route;
      if (route === "self") return [];
      const included = [...new Map(fact.orders.filter(order => order.included && !order.moved).map(order => [order.id, order])).values()];
      const waiting = ["차수열림", "전송전확인", "검토대기", "전달실패"].includes(batch.state) && (batch.deliveredAt === null || batch.state === "전달실패");
      const sentToday = fact.sentToday ?? (batch.deliveredAt !== null && kstDate(batch.deliveredAt) === date);
      if (batch.state === "취소됨" && !sentToday) return [];
      const unknownInProgress = route !== "trade_link" && route !== "manual" && ["전송중", "사람확인대기", "판매자발송대기", "방확인대기"].includes(batch.state) && batch.deliveredAt === null;
      if (!included.length || (!waiting && !sentToday && !unknownInProgress)) return [];
      if ((sentToday || scheduled <= date) && included.some(order => order.productId === null)) productAttributionIncomplete = true;
      const mode = fact.mode === "automatic" ? "automatic" as const : "review" as const;
      const knownRoute = route === "trade_link" || route === "manual";
      const group: S["HomeDispatchRow"]["group"] = !waiting && sentToday ? "sent_today" : !knownRoute ? "unknown_route" : !waiting ? "sent_today" : scheduled > date ? "future" :
        route === "trade_link" && mode === "automatic" && batch.state !== "전달실패" ? "automatic" : scheduled < date ? "overdue" : "today";
      if (group !== "sent_today" && scheduled <= date && included.some(order => order.productId === null)) pendingAttributionIncomplete = true;
      const counts = new Map<string, { productId: string; name: string; orderCount: number }>();
      const linesByOrder = new Map((batch.lines ?? []).map(line => [line.orderItemId, line]));
      for (const order of included) {
        if (!order.productId) continue;
        const line = linesByOrder.get(order.id);
        const existing = counts.get(order.productId);
        if (existing) existing.orderCount++; else counts.set(order.productId, { productId: order.productId, name: order.productName ?? line?.productName ?? "", orderCount: 1 });
      }
      const products = [...counts.values()].sort((a, b) => b.orderCount - a.orderCount || unicodeScalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC")) || unicodeScalarCompare(a.productId, b.productId));
      const shown = products.length <= 3 ? products : products.slice(0, 2), remaining = products.slice(shown.length);
      const preview = (group === "overdue" || group === "today") && products.length && products.every(product => product.name.length > 0) && included.every(order => order.productId !== null)
        ? { products: shown, remainingProductCount: remaining.length, remainingOrderCount: remaining.reduce((sum, product) => sum + product.orderCount, 0) } : null;
      const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${scheduled}T00:00:00Z`)) / 86400000);
      const unread = (group === "overdue" || group === "today") && preview === null
        || ["overdue", "today", "automatic"].includes(group) && (included.some(order => order.productId === null) || products.some(product => !product.name));
      if (unread) dispatchIncomplete = true;
      const row: S["HomeDispatchRow"] = { id: batch.id, supplierId: batch.supplierId, supplierName: batch.supplierName,
        scheduledAt: batch.scheduledAt, deliveredAt: batch.deliveredAt, mode, route: knownRoute ? route : "unknown", fileReceived: null,
        daysOverdue: diff < 0 ? null : diff, group, includedOrderCount: included.length, productPreview: preview,
        ...(fact.dispatchAttention ? { dispatchAttention: fact.dispatchAttention } : {}) };
      return [{ row, productIds: [...new Set(included.flatMap(order => order.productId ? [order.productId] : []))], orders: included.map(order => ({ id: order.id, productId: order.productId })), sentToday, unread }];
    }).sort((a, b) => Date.parse(a.row.scheduledAt) - Date.parse(b.row.scheduledAt) || unicodeScalarCompare(a.row.id, b.row.id));
    this.productAttributionIncomplete = productAttributionIncomplete;
    this.pendingAttributionIncomplete = pendingAttributionIncomplete;
    if (dispatchIncomplete && this.input.dispatchCoverage === "complete") this.input.dispatchCoverage = "partial";
  }
  /** 보낼 발주를 모두 읽어 수를 낼 수 있는지. */
  get dispatchKnown(): boolean { return this.input.dispatchCoverage === "complete" && !this.input.dispatchStale && this.input.dispatchAsOf !== null; }
  /** 읽은 발주를 보여도 되는지. 원천은 읽었고 상품을 모르는 발주서만 남았으면 수는 모름이어도 읽은 것은 보인다(R389). 상품 목록과 발주 요약이 함께 쓴다. */
  get dispatchReadable(): boolean { return this.dispatchKnown || this.dispatchSourceKnown && this.pendingAttributionIncomplete; }
  /** 발주 요약의 줄. 읽지 못한 발주서는 줄이 없다. */
  get readDispatches(): HomeReadModel["dispatches"] { return this.dispatchReadable ? this.dispatches.filter(dispatch => !dispatch.unread) : []; }
  taskRows(filter: "urgent" | "remaining_todos", scope: "all" | "unrelated" = "all", category: S["HomeTaskCategory"] | null = null) {
    return this.tasks.filter(row => row.urgent === (filter === "urgent") && (scope !== "unrelated" || row.relation === "unrelated") && (category === null || row.category === category));
  }
  productMembership(filter: S["HomeFilter"]): ReadonlySet<string> {
    return new Set(filter === "today_dispatch" ? this.dispatches.filter(fact => ["overdue", "today", "automatic"].includes(fact.row.group)).flatMap(fact => fact.productIds) : this.taskRows(filter).flatMap(row => row.products.map(product => product.productId)));
  }
  summary(): S["HomeSummary"] {
    const { input } = this;
    const taskCount = (rows: readonly S["HomeTask"][]) => observation(input.taskCoverage, rows.length, input.taskAsOf, input.taskStale);
    const remaining = this.taskRows("remaining_todos");
    const breakdown = (rows: readonly S["HomeTask"][]): S["HomeTodoBreakdown"] => ({
      dispatch: taskCount(rows.filter(row => row.group === "pending_dispatch")),
      connection: taskCount(rows.filter(row => row.group !== "pending_dispatch" && row.category === "연결·실행기")),
      product: taskCount(rows.filter(row => row.group !== "pending_dispatch" && row.category !== "연결·실행기")),
    });
    const pending = this.dispatches.filter(fact => fact.row.group === "overdue" || fact.row.group === "today");
    const automatic = this.dispatches.filter(fact => fact.row.group === "automatic");
    const known = this.dispatchKnown;
    const value = (n: number) => known ? n : null;
    const pendingDispatch: S["HomePendingDispatchSummary"] = { date: kstDate(input.asOf), state: known ? "known" : "uncollected", asOf: known ? input.dispatchAsOf : null,
      pendingBatchCount: value(pending.length), pendingOrderCount: value(pending.reduce((sum, fact) => sum + fact.row.includedOrderCount, 0)),
      overdueBatchCount: value(pending.filter(fact => fact.row.group === "overdue").length), automaticBatchCount: value(automatic.length),
      automaticOrderCount: value(automatic.reduce((sum, fact) => sum + fact.row.includedOrderCount, 0)),
      sentTodayOrderCount: value(new Set(this.dispatches.filter(fact => fact.sentToday).flatMap(fact => fact.orders.map(order => order.id))).size),
      sendButtonBatchCount: value(pending.filter(fact => fact.row.route === "trade_link").length),
      unknownRouteBatchCount: value(this.dispatches.filter(fact => fact.row.group === "unknown_route").length), failedSources: input.failedSources ?? null };
    const automaticKnown = input.automaticProductCount !== null && input.automaticProductCount !== undefined && input.dispatchCoverage === "complete";
    const automaticCount = observation(automaticKnown ? input.taskCoverage : "uncollected", input.automaticProductCount ?? 0, input.taskAsOf, input.taskStale);
    let groupCounts: Record<string, number> | null = null;
    if (input.taskCoverage === "complete") {
      groupCounts = {};
      for (const { group } of this.tasks) if (group) groupCounts[group] = (groupCounts[group] ?? 0) + 1;
    }
    return { snapshot: input.snapshot, asOf: input.asOf, taskCoverage: input.taskCoverage, taskCheckState: input.taskCoverage === "complete" ? "complete" : "failed", dispatchCoverage: input.dispatchCoverage,
      todoBreakdown: breakdown(this.tasks), remainingTodoBreakdown: breakdown(remaining),
      urgent: taskCount(this.taskRows("urgent")), remainingTodos: taskCount(remaining), unrelatedUrgent: taskCount(this.taskRows("urgent", "unrelated")), unrelatedRemaining: taskCount(this.taskRows("remaining_todos", "unrelated")),
      remainingByCategory: { preparation: taskCount(remaining.filter(row => row.category === "발주·상품")), tracking: taskCount(remaining.filter(row => row.category === "송장")), connection: taskCount(remaining.filter(row => row.category === "연결·실행기")), claim: taskCount(remaining.filter(row => row.category === "클레임")) },
      pendingDispatch, automaticProductCount: automaticCount, taskGroupCounts: groupCounts,
      nearestDeadline: nearestDeadline(this.tasks, input.batchDeadlines ?? new Map(), input.asOf, input.taskCoverage === "complete", input.deadlineSources),
      connectionSummary: structuredClone(input.connectionSummary) };
  }
}
