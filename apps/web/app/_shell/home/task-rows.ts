import type { HomeTaskTarget, TaskBadge, TaskDeadline, TaskRow } from "../home-api.ts";
import type { HomeFilter } from "../api.ts";
import { isClosedTask, shownName } from "../home-api.ts";
import { badgeNames, dayLabel, deadlinePassed, whenLabel } from "./task-format.ts";
import type { DetailTask } from "./product-tasks.ts";

/** 가운데 목록의 묶음(SERVICE_SPEC SCR-01, COPY "홈 목록의 묶음"). 이 순서로 보인다. */
export const taskGroups = [
  ["shipping_deadline", "발송 마감 임박", "건"], ["pending_dispatch", "보낼 발주", "장"], ["stock_claim", "품절 · 취소·반품", "건"],
  ["connection_inventory", "연결 · 안전재고 확인", "건"], ["other", "그 밖에 확인할 일", "건"],
] as const;

/**
 * 상품으로 찾을 수 없는 할 일을 주소에 적는 값. 할 일의 id는 이번 확인에서만 쓸 수 있어 처리 대상으로 적는다.
 * 발주 시각이 없어 기다리는 주문은 공급처마다, 상품과 연결되지 않은 취소·반품은 같은 연결 줄(판매처·상품·옵션)끼리 한 줄이다(API.md §21).
 * 연결됐던 내 상품이 삭제된 연결 확인은 판매처 상품 하나가 한 줄이다. 연결 필요는 여기서 열지 않고 상품 연결로 간다.
 */
const supplierPrefix = "supplier:";
const supplierKey = (target: { id?: string | null }) => `${supplierPrefix}${target.id}`;
type Listed = Pick<NonNullable<TaskRow["listing"]>, "salesSourceId" | "listingIdentity">;
const listingKey = ({ salesSourceId, listingIdentity: { kind, externalProductId, productNameRaw, optionText } }: Listed) => JSON.stringify([salesSourceId, kind, externalProductId, productNameRaw, optionText]);
const claimKey = (listing: Listed) => `claim:${listingKey(listing)}`;
/** 연결 확인으로 온 연결 없는 판매처 상품이면 그 값. */
const saleKey = (badge: string | null | undefined, target: DetailTask["target"]) => badge === "connection_check" && target?.salesSourceId && target.listingIdentity
  ? `sale:${listingKey({ salesSourceId: target.salesSourceId, listingIdentity: target.listingIdentity })}` : null;
export const matchesSaleAddress = (task: DetailTask, key: string) => task.relation === "unlinked_sale" && saleKey("connection_check", task.target) === key;
export const isSupplierKey = (key: string) => key.startsWith(supplierPrefix);
/** 상품이 아니라 제 줄로만 여는 할 일이면 그 값, 아니면 null. */
export function taskKey(task: Pick<DetailTask, "taskKind" | "target" | "relation" | "listing" | "badgeKind">) {
  if (task.taskKind === "dispatch_time_missing" && task.target) return supplierKey(task.target);
  if (task.relation === "unlinked_sale") return saleKey(task.badgeKind, task.target);
  return task.relation === "unlinked_claim" && task.listing ? claimKey(task.listing) : null;
}

/** 상품과 연결되지 않은 할 일의 이름. 판매처 상품명이다. */
export const listedName = ({ listing, target }: Pick<DetailTask, "listing" | "target">) => {
  const name = listing?.productName ?? target?.listingIdentity?.productNameRaw;
  return typeof name === "string" ? shownName(name) : "확인 못 함";
};
/** 다시 확인해도 같은 할 일을 가리키는 값. 할 일의 id는 확인할 때마다 바뀌고, 처리 종류와 대상이 같으면 한 건이다. */
export const taskIdentity = ({ id, processingAction, target }: Pick<DetailTask, "id" | "processingAction" | "target">) => !processingAction || !target ? id
  : JSON.stringify([processingAction, target.kind, target.id ?? null, target.salesSourceId && target.listingIdentity ? listingKey({ salesSourceId: target.salesSourceId, listingIdentity: target.listingIdentity }) : null, ...(target.scope ? [target.scope] : [])]);

/** 처리 대상 주소는 표시줄의 현재 상태와 별개다. */
export const processingTaskPrefix = "processing-task:";
export const processingTaskKey = (task: Parameters<typeof taskIdentity>[0]) => `${processingTaskPrefix}${taskIdentity(task)}`;

export function rowProcessingTaskKey(row: TaskRow) {
  if (row.kind === "dispatch") return processingTaskKey({ id: row.id, processingAction: "send_batch", target: { kind: "batch", id: row.dispatch!.id } });
  if (row.kind === "supplier" || row.kind === "unlinked_sale") return processingTaskKey(row);
  return null;
}

/** 종료 상세를 열었던 주소에서 현재 열린 할 일이 가는 곳. */
export function reopenedTaskDestination(task: DetailTask): Extract<RowOpens, { in: "batch" | "away" }> | null {
  if (task.target?.kind === "batch" && task.target.id && (task.processingAction === "send_batch" || task.taskKind === "dispatch_after_due")) {
    return { in: "batch", batchId: task.target.id };
  }
  if (task.relation === "unlinked_sale" && task.processingAction === "mapping" && taskKey(task) === null) {
    return { in: "away", path: "/products/mapping" };
  }
  return null;
}

/** 발주 요약에서 연결되지 않은 판매의 할 일 하나를 상세로 연다. */
export const unlinkedTaskDetailKey = (task: DetailTask) => `unlinked-task:${taskIdentity(task)}`;

/**
 * 줄을 누르면 갈 곳(R393). 홈 안에서 열 수 있는 줄인지를 정하는 한 곳이다.
 * "product"는 상품의 할 일을, "batch"는 발주 요약의 그 발주서를, "task"는 그 할 일을 홈에서 열고 "away"는 다른 화면으로 간다. PC에서 저절로 여는 첫 줄은 "away"인 줄을 건너뛴다.
 */
export type RowOpens = { in: "product"; productId: string } | { in: "batch"; batchId: string } | { in: "task"; key: string } | { in: "away"; path: string };
export function rowOpens(row: TaskRow): RowOpens {
  switch (row.kind) {
    case "product": case "shared": return { in: "product", productId: row.representativeProductId! };
    case "dispatch": return row.state
      ? { in: "task", key: rowProcessingTaskKey(row)! }
      : { in: "batch", batchId: row.dispatch!.id };
    case "supplier": return row.supplierTask!.taskKind === "dispatch_time_missing" ? { in: "task", key: supplierKey(row.target!) }
      : row.state ? { in: "task", key: rowProcessingTaskKey(row)! } : { in: "batch", batchId: row.target!.id! };
    case "unlinked_claim": return { in: "task", key: claimKey(row.listing!) };
    case "unlinked_sale": {
      const key = saleKey(row.badge?.kind, row.target);
      return row.state ? { in: "task", key: key ?? rowProcessingTaskKey(row)! } : key ? { in: "task", key } : { in: "away", path: "/products/mapping" };
    }
  }
}

const targetKey = (action: string, target: Pick<HomeTaskTarget, "kind" | "id">) => `${action}:${target.kind}:${target.id}`;
/**
 * 어느 줄인지 가리는 값. 주소의 row에 담는다. 같은 상품이 묶음마다 한 줄이고 여러 상품에 걸친 일은 따로 한 줄이라 상품만으로는 어느 줄인지 모른다.
 * 줄과 할 일의 id는 이번 확인에서만 쓸 수 있으므로, 상품 줄은 묶음으로 걸친 일은 처리 대상으로 적는다(API.md §21).
 * 할 일을 바로 여는 줄은 주소의 task와 같은 값이다.
 */
export function rowKey(row: TaskRow) {
  if (row.kind === "shared") return targetKey(row.processingAction!, row.target!);
  const opens = rowOpens(row);
  return opens.in === "task" ? opens.key : row.group;
}

/** 목록의 줄을 새 조회에서도 가린다. 주소의 row는 상품이나 발주서와 함께 쓰는 값이다. */
export function listRowIdentity(row: TaskRow) {
  switch (row.kind) {
    case "product": return JSON.stringify([row.kind, row.group, row.representativeProductId]);
    case "dispatch": return JSON.stringify([row.kind, row.group, row.dispatch!.id]);
    case "unlinked_claim": return JSON.stringify([row.kind, row.group, claimKey(row.listing!)]);
    default: return JSON.stringify([row.kind, row.group, taskIdentity(row)]);
  }
}

/** 저장한 할 일이 속한 줄. 주소가 상세를 직접 열 때에도 같은 값이다. */
export function claimListRowIdentity(task: DetailTask, productId: string | null) {
  if (task.relation === "unlinked_claim" && task.listing) return JSON.stringify(["unlinked_claim", task.group, claimKey(task.listing)]);
  if (productId === null || !task.group) return null;
  return new Set(task.products.map(product => product.productId)).size > 1
    ? JSON.stringify(["shared", task.group, taskIdentity(task)])
    : JSON.stringify(["product", task.group, productId]);
}

/** 그 할 일이 고른 줄에 모인 것인가. 상품 줄은 그 상품만의 일을 센다. */
export function taskInRow(task: DetailTask, key: string) {
  if (task.target && task.processingAction && targetKey(task.processingAction, { kind: task.target.kind as HomeTaskTarget["kind"], id: task.target.id ?? null }) === key) return true;
  return task.group === key && new Set(task.products.map(product => product.productId)).size === 1;
}
/** 고른 칸에 드는 할 일인가. */
export const inFilter = (task: Pick<DetailTask, "urgent">, filter: HomeFilter | null) => filter === "urgent" ? task.urgent : filter === "remaining_todos" ? !task.urgent : true;

const deadlineNames: Partial<Record<TaskDeadline["kind"], string>> = { shipping: "발송 마감", dispatch_schedule: "발주 시각", exchange_claim: "교환 처리 기한" };
/** 발송 마감 임박 묶음의 배지(COPY). 이름이 정해지지 않은 기한이면 null이고 배지의 이름을 쓴다. */
function deadlineBadge(deadline: TaskDeadline, count: number, now: number) {
  const name = deadlineNames[deadline.kind];
  if (!name) return null;
  const { precision, date, at } = deadline.when, when = precision === "date" ? dayLabel(date, now) : whenLabel(at!, now);
  return `${name}${deadlinePassed(deadline, now) ? " 지남" : ""} · ${when}${count > 1 ? ` · ${count}건` : ""}`;
}
function badgeText(badge: TaskBadge, row: Pick<TaskRow, "group" | "taskCount">, now: number) {
  const count = row.taskCount;
  if (row.group === "shipping_deadline" && badge.deadline) {
    const text = deadlineBadge(badge.deadline, count, now);
    if (text) return text;
  }
  if (badge.kind === "low_stock" && count === 1 && badge.recommendedOrderQuantity) return `안전재고 · 발주 ${badge.recommendedOrderQuantity.toLocaleString("ko-KR")}개 추천 · 1건`;
  return `${badgeNames[badge.kind]}${badge.multipleKinds ? " 외" : ""} · ${count}건`;
}
/** 줄의 아랫줄. shape가 plain이면 배지 면 없이 글만 적는다. */
export const closedTaskLabel = (state: unknown) => isClosedTask(state) ? state === "해결됨" ? state : "저절로 해결됨" : null;

export type RowNote = { text: string; shape: "badge" | "plain" | "closed" };
export function rowNote(row: TaskRow, now: number): RowNote | null {
  const closed = closedTaskLabel(row.state);
  if (closed) return { text: closed, shape: "closed" };
  if (row.kind === "dispatch") return { text: dispatchNote(row.dispatch!, row.urgent, now), shape: row.urgent ? "badge" : "plain" };
  if (row.kind === "supplier") {
    const task = row.supplierTask!;
    if (task.taskKind === "dispatch_time_missing") return null;
    return { text: `다음 발주 ${whenLabel(task.scheduledAt!, now)} · 가장 이른 발송 기한 ${dayLabel(task.earliestDeadline!.date, now)}`, shape: "badge" };
  }
  // 옛 서버이거나, 재료를 확인하지 못했거나, 이 웹이 모르는 종류다. 줄은 남기고 건수만 적는다(R393).
  return row.badge ? { text: badgeText(row.badge, row, now), shape: "badge" } : { text: `할 일 ${row.taskCount}건`, shape: "plain" };
}
function dispatchNote(dispatch: NonNullable<TaskRow["dispatch"]>, urgent: boolean, now: number) {
  const when = whenLabel(dispatch.scheduledAt, now), late = dispatch.dispatchAttention;
  const passed = dispatch.daysOverdue ? `${dispatch.daysOverdue}일 지남` : dispatch.daysOverdue === 0 && Date.parse(dispatch.scheduledAt) <= now ? "시각 지남" : null;
  const deadline = urgent && late?.urgentReason === "shipping_deadline" ? late.earliestDeadline : null;
  return [`${when} 발주`, passed, dispatch.route === "manual" && "파일로 전달", late && late.lateOrderCount > 0 && `발송 기한을 넘기는 주문 ${late.lateOrderCount}건`,
    deadline && `가장 이른 발송 기한 ${deadline.at ? whenLabel(deadline.at, now) : dayLabel(deadline.date, now)}`].filter(Boolean).join(" · ");
}
/** 줄의 이름. extra는 이름 뒤에 옅게 적는다. */
export function rowName(row: TaskRow): { name: string; extra: string | null } {
  if (row.kind === "dispatch") return { name: `${row.displayName} · 주문 ${row.dispatch!.includedOrderCount}건`, extra: null };
  if (row.kind === "supplier") return { name: row.supplierTask!.taskKind === "dispatch_after_due" ? `${row.displayName} · 발송 기한을 넘기는 주문 ${row.supplierTask!.orderCount}건`
    : `${row.displayName} · 발주 시각이 없어 주문 ${row.supplierTask!.orderCount}건이 기다려요`, extra: null };
  if (row.kind === "shared") return { name: `${row.displayName} 외 ${row.productCount - 1}개`, extra: row.matchedProductName && `${row.matchedProductName} 포함` };
  return { name: row.displayName, extra: row.optionName || null };
}
/** 접힌 발주의 줄(COPY). 밀린 것이 있으면 몇 장인지, 없으면 가장 이른 시각을 말한다. */
export function foldText(fold: { foldedBatchCount: number; overdueBatchCount: number; earliestScheduledAt: string | null; sameScheduledAt: boolean | null }, now: number) {
  return { action: `나머지 발주 ${fold.foldedBatchCount}장 보기`, note: fold.overdueBatchCount > 0 ? `밀린 ${fold.overdueBatchCount}장` : `${whenLabel(fold.earliestScheduledAt!, now)}${fold.sameScheduledAt ? "" : "부터"}` };
}
