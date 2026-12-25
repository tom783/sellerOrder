import { ApiError } from "./problem.ts";
import { deadlineUrgentAt } from "./dispatch-calendar.ts";
import { deadlineWhen, isDateOnly, selectBadge } from "./home-task-facts.ts";
import { digest, scalarCompare } from "./read-request.ts";
import type { S } from "./read-model.ts";

type Group = Exclude<S["HomeTaskGroup"], "pending_dispatch">;
type Filter = S["HomeTaskPage"]["filter"];
type Product = { id: string; name: string; revenue: S["Money"] | null };
export type HomeRowFact = { task: S["HomeTask"]; group: Group; unlinkedName?: string; supplier?: { id: string; name: string } };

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
  const seenTasks = new Set<string>(), members = new Map<S["HomeTaskRow"], S["HomeTask"][]>();
  const start = (key: string, row: S["HomeTaskRow"], task: S["HomeTask"]) => { grouped.set(key, row); members.set(row, [task]); };
  const q = search ? normal(search.trim()) : "";
  for (const { task, group, unlinkedName, supplier } of facts) {
    if (seenTasks.has(task.id)) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    seenTasks.add(task.id);
    if (task.relation === "unrelated" || filter !== "all" && task.urgent !== (filter === "urgent")) continue;
    if (task.relation === "unlinked_sale") {
      if (unlinkedName === undefined || task.target.kind !== "listing_connection" || !task.target.listingIdentity) throw new ApiError("TEMPORARILY_UNAVAILABLE");
      if (q && !normal(unlinkedName).includes(q)) continue;
      start(`task:${task.id}`, { id: task.id, kind: "unlinked_sale", group, displayName: displaySaleName(unlinkedName),
        representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: task.urgent,
        sortRevenue: null, taskId: task.id, target: task.target, processingAction: task.processingAction, optionName: task.target.listingIdentity.optionText }, task);
      continue;
    }
    const ids = [...new Set(task.products.map(product => product.productId))];
    if (!ids.length) throw new ApiError("TEMPORARILY_UNAVAILABLE");
    const related = ids.map(id => { const product = productById.get(id); if (!product) throw new ApiError("TEMPORARILY_UNAVAILABLE"); return product; }).sort(productOrder);
    const representative = related[0]!, matched = q ? related.find(product => normal(product.name).includes(q)) : undefined;
    if (q && !matched) continue;
    // 발송 기한을 넘기는 발주는 상품 줄이 아니라 공급처 줄 하나다(API.md §21 "줄의 배지"). 배지 자리도 없다.
    const late = task.taskKind === "dispatch_after_due" ? task.dispatchAttention : undefined;
    if (late && supplier) {
      grouped.set(`task:${task.id}`, { id: task.id, kind: "supplier", group, displayName: supplier.name, representativeProductId: null, productCount: related.length,
        matchedProductName: matched?.name ?? null, taskCount: 1, urgent: task.urgent, sortRevenue: null, taskId: task.id, target: task.target, processingAction: task.processingAction,
        supplierTask: { taskKind: "dispatch_after_due", supplierId: supplier.id, supplierName: supplier.name, orderCount: late.lateOrderCount, scheduledAt: late.scheduledAt, earliestDeadline: late.earliestDeadline } });
      continue;
    }
    const shared = related.length > 1, key = shared ? `task:${task.id}` : JSON.stringify([group, representative.id]);
    const previous = grouped.get(key);
    if (previous) { previous.taskCount++; previous.urgent ||= task.urgent; members.get(previous)!.push(task); continue; }
    start(key, { id: shared ? task.id : digest([snapshot, group, representative.id]).toString("hex"), kind: shared ? "shared" : "product", group,
      displayName: representative.name, representativeProductId: representative.id, productCount: related.length,
      matchedProductName: matched && matched.id !== representative.id ? matched.name : null, taskCount: 1, urgent: task.urgent, sortRevenue: representative.revenue,
      ...(shared ? { taskId: task.id, target: task.target, processingAction: task.processingAction } : {}) }, task);
  }
  for (const [row, tasks] of members) row.badge = selectBadge(row.group, tasks);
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
  const dateOnly = earliestDeadline !== null && isDateOnly(earliestDeadline);
  const deadlineAt = earliestDeadline === null ? Infinity : deadlineUrgentAt(earliestDeadline, dateOnly).getTime();
  const scheduleAt = scheduledAt.getTime() - 30 * 60_000;
  const reason = lateOrderCount > 0 || deadlineAt <= asOf.getTime() ? "shipping_deadline" as const
    : scheduleAt <= asOf.getTime() ? "dispatch_schedule" as const : "none" as const;
  return { taskKind: lateOrderCount > 0 ? "dispatch_after_due" as const : null, scheduledAt: scheduledAt.toISOString(), urgentReason: reason,
    earliestDeadline: reason === "shipping_deadline" && earliestDeadline ? deadlineWhen(earliestDeadline, dateOnly) : null,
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
