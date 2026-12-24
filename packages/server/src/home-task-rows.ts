import { ApiError } from "./problem.ts";
import { deadlineUrgentAt } from "./dispatch-calendar.ts";
import { digest, scalarCompare } from "./read-request.ts";
import type { S } from "./read-model.ts";

type Group = Exclude<S["HomeTaskGroup"], "pending_dispatch">;
type Filter = S["HomeTaskPage"]["filter"];
type Product = { id: string; name: string; revenue: S["Money"] | null };
export type HomeRowFact = { task: S["HomeTask"]; group: Group; unlinkedName?: string };

const groupRank: Record<Group, number> = { shipping_deadline: 0, stock_claim: 1, connection_inventory: 2, other: 3 };
const normal = (value: string) => value.normalize("NFC").toLowerCase();
const displaySaleName = (value: string) => {
  let name = value.trim() || "판매명 없음";
  if (name.length > 200) { name = name.slice(0, 199); if (/[\uD800-\uDBFF]$/.test(name)) name = name.slice(0, -1); name += "…"; }
  return name;
};
const productOrder = (a: Product, b: Product) => Number(a.revenue === null) - Number(b.revenue === null)
  || (a.revenue && b.revenue ? b.revenue.amount - a.revenue.amount : 0)
  || scalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC")) || scalarCompare(a.id, b.id);

/** Build the product-related part of the complete selected snapshot before pagination. */
export function projectHomeTaskRows(snapshot: string, facts: readonly HomeRowFact[], products: readonly Product[], filter: Filter, search?: string) {
  const productById = new Map(products.map(product => [product.id, product]));
  const grouped = new Map<string, S["HomeTaskRow"]>();
  const seenTasks = new Set<string>();
  const q = search ? normal(search.trim()) : "";
  for (const { task, group, unlinkedName } of facts) {
    if (seenTasks.has(task.id)) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    seenTasks.add(task.id);
    if (task.relation === "unrelated" || filter !== "all" && task.urgent !== (filter === "urgent")) continue;
    if (task.relation === "unlinked_sale") {
      if (unlinkedName === undefined || task.target.kind !== "listing_connection" || !task.target.listingIdentity) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      if (q && !normal(unlinkedName).includes(q)) continue;
      grouped.set(`task:${task.id}`, { id: task.id, kind: "unlinked_sale", group, displayName: displaySaleName(unlinkedName),
        representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: task.urgent,
        sortRevenue: null, taskId: task.id, target: task.target, processingAction: task.processingAction, optionName: task.target.listingIdentity.optionText });
      continue;
    }
    const ids = [...new Set(task.products.map(product => product.productId))];
    if (!ids.length) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    const members = ids.map(id => { const product = productById.get(id); if (!product) throw new ApiError("TEMPORARILY_UNAVAILABLE"); return product; }).sort(productOrder);
    const representative = members[0]!, matched = q ? members.find(product => normal(product.name).includes(q)) : undefined;
    if (q && !matched) continue;
    const shared = members.length > 1, key = shared ? `task:${task.id}` : JSON.stringify([group, representative.id]);
    const previous = grouped.get(key);
    if (previous) { previous.taskCount++; previous.urgent ||= task.urgent; continue; }
    grouped.set(key, { id: shared ? task.id : digest([snapshot, group, representative.id]).toString("hex"), kind: shared ? "shared" : "product", group,
      displayName: representative.name, representativeProductId: representative.id, productCount: members.length,
      matchedProductName: matched && matched.id !== representative.id ? matched.name : null, taskCount: 1, urgent: task.urgent, sortRevenue: representative.revenue,
      ...(shared ? { taskId: task.id, target: task.target, processingAction: task.processingAction } : {}) });
  }
  const rows = [...grouped.values()].sort((a, b) => groupRank[a.group as Group] - groupRank[b.group as Group] || Number(b.urgent) - Number(a.urgent)
    || Number(a.sortRevenue === null) - Number(b.sortRevenue === null) || (a.sortRevenue && b.sortRevenue ? b.sortRevenue.amount - a.sortRevenue.amount : 0)
    || scalarCompare(a.displayName.normalize("NFC"), b.displayName.normalize("NFC")) || scalarCompare(a.id, b.id));
  const counts: Partial<Record<Group, number>> = {};
  for (const row of rows) counts[row.group as Group] = (counts[row.group as Group] ?? 0) + row.taskCount;
  return { rows, counts };
}

export type HomeDispatchRowFact = { dispatch: S["HomeDispatchRow"]; urgent: boolean; searchMatched: boolean };

export function pendingDispatchUrgentAt(scheduledAt: Date, orders: readonly { deadline: Date | null; dateOnly: boolean }[]): Date {
  if (!Number.isFinite(scheduledAt.getTime())) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  let earliest = scheduledAt.getTime() - 30 * 60_000;
  for (const order of orders) if (order.deadline !== null) earliest = Math.min(earliest, deadlineUrgentAt(order.deadline, order.dateOnly).getTime());
  return new Date(earliest);
}

/** R337/R340: all inputs are values frozen in the same home snapshot. */
export function dispatchAttention(scheduledAt: Date, earliestDeadline: Date | null, lateOrderCount: number | null, asOf: Date) {
  if (lateOrderCount === null) return undefined;
  if (!Number.isSafeInteger(lateOrderCount) || lateOrderCount < 0 || !Number.isFinite(scheduledAt.getTime()) || !Number.isFinite(asOf.getTime())
    || earliestDeadline !== null && !Number.isFinite(earliestDeadline.getTime())
    || lateOrderCount > 0 && earliestDeadline === null || lateOrderCount === 0 && earliestDeadline !== null && earliestDeadline < scheduledAt) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  const local = earliestDeadline === null ? null : new Date(earliestDeadline.getTime() + 9 * 60 * 60_000).toISOString();
  const dateOnly = local?.endsWith("T23:59:59.999Z") ?? false;
  const deadlineAt = earliestDeadline === null ? Infinity : deadlineUrgentAt(earliestDeadline, dateOnly).getTime();
  const scheduleAt = scheduledAt.getTime() - 30 * 60_000;
  const reason = lateOrderCount > 0 || deadlineAt <= asOf.getTime() ? "shipping_deadline" as const
    : scheduleAt <= asOf.getTime() ? "dispatch_schedule" as const : "none" as const;
  return { taskKind: lateOrderCount > 0 ? "dispatch_after_due" as const : null, scheduledAt: scheduledAt.toISOString(), urgentReason: reason,
    earliestDeadline: reason === "shipping_deadline" && earliestDeadline && local ? { precision: dateOnly ? "date" as const : "datetime" as const,
      date: local.slice(0, 10), at: dateOnly ? null : earliestDeadline.toISOString() } : null,
    lateOrderCount, canWait: false, urgentAgainAt: null };
}

/** Fold only after selection and search; counts describe the whole selection. */
export function foldHomeDispatchRows(facts: readonly HomeDispatchRowFact[], filter: Filter, complete: boolean, expand: boolean, selectedBatchId?: string) {
  if (new Set(facts.map(fact => fact.dispatch.id)).size !== facts.length || facts.some(fact => !["overdue", "today"].includes(fact.dispatch.group))) throw new ApiError("TEMPORARILY_UNAVAILABLE");
  const selected = facts.filter(fact => filter === "all" || fact.urgent === (filter === "urgent"))
    .sort((a, b) => Date.parse(a.dispatch.scheduledAt) - Date.parse(b.dispatch.scheduledAt) || scalarCompare(a.dispatch.id, b.dispatch.id));
  if (!complete) return { rows: selected, fold: null, total: null };
  const candidates = selected.slice(3).filter(fact => !fact.searchMatched && fact.dispatch.id !== selectedBatchId);
  const folded = candidates.length >= 2 ? candidates : [];
  const fold: S["HomeDispatchFold"] = folded.length ? { foldedBatchCount: folded.length, overdueBatchCount: folded.filter(fact => fact.dispatch.group === "overdue").length,
    earliestScheduledAt: folded[0]!.dispatch.scheduledAt, sameScheduledAt: folded.every(fact => fact.dispatch.scheduledAt === folded[0]!.dispatch.scheduledAt),
    hasUrgent: folded.some(fact => fact.urgent) }
    : { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null };
  const hidden = new Set(folded.map(fact => fact.dispatch.id));
  return { rows: expand ? selected : selected.filter(fact => !hidden.has(fact.dispatch.id)), fold, total: selected.length };
}
