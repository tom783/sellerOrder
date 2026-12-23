import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { ApiError } from "./problem.ts";

type S = components["schemas"];
/** Server-only facts after current tenant authorization and processing-action resolution.
 * This boundary does not resolve exception kinds or create a snapshot/cursor policy.
 */
export interface HomeTaskEvidence {
  task: S["HomeTask"];
  affectedIds: readonly string[];
}
export interface HomeDispatchFact {
  batch: S["HomeDispatchBatch"];
  sendMode: "review" | "automatic" | "unknown";
  deliveryMethod: "system" | "manual_file" | "self" | "unknown";
  orders: readonly { id: string; productId: string | null; included: boolean; moved: boolean }[];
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
  tasks: readonly HomeTaskEvidence[];
  dispatches: readonly HomeDispatchFact[];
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
  readonly dispatches: readonly { row: S["HomeDispatchRow"]; productIds: readonly string[]; orderIds: readonly string[] }[];
  constructor(input: HomeReadInput) {
    if (input.connectionSummary.asOf !== input.asOf) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    this.input = structuredClone(input);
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
    this.dispatches = input.dispatches.filter(fact => fact.batch.state !== "취소됨" && kstDate(fact.batch.scheduledAt) === date).map(fact => {
      const included = fact.orders.filter(order => order.included && !order.moved);
      return { row: { batch: structuredClone(fact.batch), includedOrderCount: new Set(included.map(order => order.id)).size, deliveryState: fact.batch.deliveredAt === null ? "to_send" as const : "sent" as const, sendMode: fact.sendMode, deliveryMethod: fact.deliveryMethod },
        productIds: [...new Set(included.flatMap(order => order.productId === null ? [] : [order.productId]))], orderIds: [...new Set(included.map(order => order.id))] };
    }).sort((a, b) => Date.parse(a.row.batch.scheduledAt) - Date.parse(b.row.batch.scheduledAt) || unicodeScalarCompare(a.row.batch.id, b.row.batch.id));
  }
  taskRows(filter: "urgent" | "remaining_todos", scope: "all" | "unrelated" = "all", category: S["HomeTaskCategory"] | null = null) {
    return this.tasks.filter(row => row.urgent === (filter === "urgent") && (scope !== "unrelated" || row.relation === "unrelated") && (category === null || row.category === category));
  }
  productMembership(filter: S["HomeFilter"]): ReadonlySet<string> {
    return new Set(filter === "today_dispatch" ? this.dispatches.flatMap(fact => fact.productIds) : this.taskRows(filter).flatMap(row => row.products.map(product => product.productId)));
  }
  reviewSendOrderCount(): S["CountObservation"] {
    const { input } = this;
    if (input.dispatchCoverage !== "complete") return observation(input.dispatchCoverage, 0, input.dispatchAsOf, input.dispatchStale);
    let total = 0;
    for (const { row } of this.dispatches) {
      if (row.deliveryState === "sent" || row.batch.state !== "검토대기" || row.includedOrderCount === 0 || row.sendMode !== "review" || row.deliveryMethod !== "system") continue;
      total += row.includedOrderCount;
      if (!Number.isSafeInteger(total)) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    }
    return observation("complete", total, input.dispatchAsOf, input.dispatchStale);
  }
  unknownSendOrderCount(): S["CountObservation"] {
    const { input } = this;
    if (input.dispatchCoverage !== "complete") return observation(input.dispatchCoverage, 0, input.dispatchAsOf, input.dispatchStale);
    const ids = new Set(this.dispatches.filter(({ row }) => row.deliveryState === "to_send" && row.deliveryMethod !== "self" && (row.sendMode === "unknown" || row.deliveryMethod === "unknown")).flatMap(({ orderIds }) => orderIds));
    return observation("complete", ids.size, input.dispatchAsOf, input.dispatchStale);
  }
  summary(): S["HomeSummary"] {
    const { input } = this;
    const taskCount = (rows: readonly S["HomeTask"][]) => observation(input.taskCoverage, rows.length, input.taskAsOf, input.taskStale);
    const remaining = this.taskRows("remaining_todos");
    const toSend = this.dispatches.filter(fact => fact.row.deliveryState === "to_send").reduce((sum, fact) => sum + fact.row.includedOrderCount, 0);
    const sent = this.dispatches.filter(fact => fact.row.deliveryState === "sent").reduce((sum, fact) => sum + fact.row.includedOrderCount, 0);
    const today = observation(input.dispatchCoverage, toSend + sent, input.dispatchAsOf, input.dispatchStale);
    return { snapshot: input.snapshot, asOf: input.asOf, taskCoverage: input.taskCoverage, dispatchCoverage: input.dispatchCoverage,
      urgent: taskCount(this.taskRows("urgent")), remainingTodos: taskCount(remaining), unrelatedUrgent: taskCount(this.taskRows("urgent", "unrelated")), unrelatedRemaining: taskCount(this.taskRows("remaining_todos", "unrelated")),
      remainingByCategory: { preparation: taskCount(remaining.filter(row => row.category === "발주·상품")), tracking: taskCount(remaining.filter(row => row.category === "송장")), connection: taskCount(remaining.filter(row => row.category === "연결·실행기")), claim: taskCount(remaining.filter(row => row.category === "클레임")) },
      todayDispatch: { date: kstDate(input.asOf), state: today.state, total: today.value, toSend: today.state === "known" ? toSend : null, sent: today.state === "known" ? sent : null, asOf: today.asOf, stale: today.stale },
      connectionSummary: structuredClone(input.connectionSummary) };
  }
}
