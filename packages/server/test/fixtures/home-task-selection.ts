import { isDeepStrictEqual } from "node:util";
import type { components, operations } from "../../../../apps/web/app/_shell/api.generated.ts";
import { type TaskFact } from "./home-filter.ts";
import { snapshotFailure } from "./home-snapshot.ts";
import { known, uncollected } from "./work-read.ts";

type S = components["schemas"];
type Query = NonNullable<operations["listHomeTasks"]["parameters"]["query"]>;
type Selection = S["HomeTaskSelection"];
type Page = S["HomeTaskPage"];
type Basis = Pick<Page, "snapshot" | "asOf" | "coverage">;
type Binding = Pick<Query, "homeSnapshot" | "filter" | "category"> & { selection?: Selection };

export const selectionQuery = (homeSnapshot: string, selection: Selection, limit = 100): Query => ({
  homeSnapshot, taskSelection: JSON.stringify(selection), limit,
});

function normalized(selection: Selection): Selection {
  switch (selection.kind) {
    case "task_ids": return { ...selection, ids: selection.ids.map(id => id.toLowerCase()).sort() };
    case "supplier": return { ...selection, supplierId: selection.supplierId.toLowerCase() };
    default: return selection;
  }
}

function matches(task: S["HomeTask"], selection: Selection) {
  switch (selection.kind) {
    case "listing": {
      if (task.relation !== selection.relation) return false;
      const listing = selection.relation === "unlinked_claim" ? task.listing
        : task.badgeKind === "connection_check" && task.target.kind === "listing_connection" ? task.target : undefined;
      return listing?.salesSourceId === selection.salesSourceId && isDeepStrictEqual(listing.listingIdentity, selection.listingIdentity);
    }
    case "supplier": return task.taskKind === "dispatch_time_missing" && task.target.kind === "supplier" && task.target.id === selection.supplierId;
    case "task_ids": return selection.ids.includes(task.id);
    case "processing_target": return task.processingAction === selection.processingAction && isDeepStrictEqual(task.target, selection.target);
  }
}

// 계약 fixture. 이미 정규화하고 순번대로 둔 처리 줄을 제공하며 DB·HTTP 공급자를 대체하지 않는다.
export function taskSelectionMock(basis: Basis, facts: TaskFact[], supplierTask: Page["supplierTask"] = null) {
  const stored = structuredClone(facts);
  const cursors = new Map<string, { after: number; binding: Binding }>();
  return (query: Query, readAt = basis.asOf) => {
    const raw = query.taskSelection;
    const selection = raw === undefined ? undefined : normalized(JSON.parse(raw) as Selection);
    if (selection && (!query.homeSnapshot || query.productId || query.view === "rows" || query.scope === "unrelated"
      || selection.kind === "task_ids" && selection.ids.length !== new Set(selection.ids).size)) {
      return { status: 400, code: "BAD_REQUEST" } as const;
    }
    const binding: Binding = { homeSnapshot: query.homeSnapshot, filter: query.filter, category: query.category, selection };
    const cursor = query.cursor ? cursors.get(query.cursor) : undefined;
    if (query.homeSnapshot !== basis.snapshot || query.cursor && (!cursor || !isDeepStrictEqual(cursor.binding, binding))) {
      return { status: 400, code: "INVALID_CURSOR" } as const;
    }
    const expired = snapshotFailure(readAt, basis.asOf);
    if (expired) return expired;
    const selected = stored.filter(fact => fact.seller === "current" && fact.permitted && fact.active && fact.actionable)
      .map(fact => fact.task).filter(task => (!query.filter || task.urgent === (query.filter === "urgent"))
        && (!query.category || task.category === query.category) && (!selection || matches(task, selection)));
    const limit = query.limit ?? 50, after = cursor?.after ?? 0, items = selected.slice(after, after + limit);
    const hasMore = after + limit < selected.length;
    const nextCursor = hasMore ? `opaque-task-cursor-${cursors.size + 1}` : null;
    if (nextCursor) cursors.set(nextCursor, { after: after + limit, binding });
    const coverage = selection?.kind === "supplier" && items.length && !supplierTask ? "partial" : basis.coverage;
    return { status: 200, page: {
      ...basis, coverage, items, hasMore, nextCursor, filter: query.filter ?? "all", scope: "all", category: query.category ?? null,
      total: coverage === "complete" ? { ...known(selected.length), asOf: basis.asOf } : uncollected,
      ...(selection ? { taskSelection: selection } : {}),
      ...(selection?.kind === "supplier" ? { supplierTask: items.length ? supplierTask : null } : {}),
    } satisfies Page } as const;
  };
}
