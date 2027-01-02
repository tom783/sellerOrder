"use client";
import { useEffect, useEffectEvent, useState } from "react";
import { z } from "zod";
import type { components } from "../api.generated.ts";
import { ReadFailure, homeCoverage, observation, readApi, type HomeFilter, type ReadQuery } from "../api.ts";
import { hasNewName, homeTaskRowPageSchema, homeTaskSchema, isClosedTask, newNames, sameHomeSnapshot, supplierTaskSchema, taskTargetSchema, type BadgeKind, type HomeSummary, type HomeTaskTarget, type TaskDeadline, type TaskFields, type TaskRow } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";
import { byBadgeOrder } from "./task-format.ts";
import { inFilter, isSupplierKey, taskInRow, taskKey, unlinkedTaskDetailKey, processingTaskKey } from "./task-rows.ts";

import { isWaitingSupplier, matchesTaskSelection, taskReadForKey, taskSelectionSchema, type TaskSelection } from "./task-selection.ts";

const { products, urgent, dueAt, reason, badgeKind, deadline } = homeTaskSchema.shape;
/** 이 화면이 아직 모르는 종류. 버리지 않고 이름과 까닭만 받아 "아직 만들지 않은 종류"로 보인다. */
const newerTask = z.object({ id: z.string().min(1), ...newNames, processingAction: z.string().min(1).optional(),
  target: z.union([taskTargetSchema, newNames.target]), state: homeTaskSchema.shape.state.optional().catch(undefined),
  category: z.string().min(1), products, urgent, dueAt, reason, badgeKind, deadline }).refine(hasNewName)
  .transform(value => ({ ...value, newer: true as const }));
export type DetailTask = TaskFields & {
  id: string; processingAction?: string; group?: string; taskKind?: string; category: string; relation?: string; state?: components["schemas"]["HomeTask"]["state"]; products: z.infer<typeof products>; urgent: boolean; dueAt: string | null; reason: string;
  target?: { kind: string } & Partial<Pick<HomeTaskTarget, "id" | "salesSourceId" | "listingIdentity" | "scope">>; badgeKind?: BadgeKind | null; deadline?: TaskDeadline | null;
  dispatchAttention?: unknown; recommendedOrderQuantity?: number | null; stockCauses?: ("own" | "trading_partner")[]; newer?: true;
};
type TaskPage = components["schemas"]["HomeTaskPage"];
type HomeBasis = Pick<HomeSummary, "snapshot" | "asOf">;
const productGuid = z.guid();
export const isProductId = (id: string) => productGuid.safeParse(id).success;
const pageFields = z.object({ snapshot: z.string().min(1), asOf: z.iso.datetime(), nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), coverage: homeCoverage,
  filter: z.literal("all"), scope: z.literal("all"), category: z.null().optional(), total: observation, productId: productGuid.optional(), taskSelection: taskSelectionSchema.optional(), supplierTask: supplierTaskSchema.nullable().optional() }) satisfies z.ZodType<Omit<TaskPage, "items" | "category">>;
const taskPageSchema = pageFields.extend({ items: z.array(z.union([homeTaskSchema, newerTask])).max(100) })
  .refine(value => value.hasMore === (value.nextCursor !== null))
  .refine(value => (value.coverage === "complete") === (value.total.state === "known"));
// 옛 서버가 조건을 모르면 첫 응답은 버리고 같은 홈 기준의 전체 읽기로 바꾼다.
const firstPageSchema = z.union([taskPageSchema, z.object({
  productId: z.undefined().optional(), taskSelection: z.undefined().optional(), supplierTask: z.undefined().optional(),
}).transform(() => null)]);
type DetailPage = z.infer<typeof taskPageSchema>;
type Condition = { productId?: string; selection?: TaskSelection };
const taskLimit = 100;
const basisFailure = () => new ReadFailure("할 일의 조회 기준을 확인하지 못했습니다.", true);
const invalidCondition = () => new ReadFailure("요청한 정보를 불러올 수 없습니다.", false);
const noCondition: Condition = {};
const encoded = (selection: TaskSelection | undefined) => selection === undefined ? undefined : JSON.stringify(selection);

function taskPath(homeSnapshot: string, { productId, selection }: Condition, cursor?: string) {
  const fields = { scope: "all", homeSnapshot, limit: taskLimit, ...(productId && { productId }),
    ...(selection && { taskSelection: JSON.stringify(selection) }), ...(cursor && { cursor }) } satisfies ReadQuery<"listHomeTasks">;
  return `/v1/home/tasks?${new URLSearchParams(Object.entries(fields).map(([key, value]) => [key, String(value)]))}`;
}

/** 한 번에 확인한 할 일 전체. complete가 아니면 못 읽은 할 일이 더 있을 수 있다. supplierTask는 공급처의 할 일을 골랐을 때만 함께 읽는다. */
export type TaskCheck = { snapshot: string; asOf: string; complete: boolean; items: DetailTask[]; supplierTask?: TaskRow["supplierTask"] };
const matches = (task: DetailTask, { productId, selection }: Condition) =>
  productId !== undefined ? isProductTask(task, productId) : selection === undefined || matchesTaskSelection(task, selection);

function validSupplier(page: DetailPage, selection?: TaskSelection) {
  if (!isWaitingSupplier(selection)) return page.supplierTask === undefined;
  if (page.hasMore || page.items.length > 1 || page.supplierTask === undefined) return false;
  if (page.supplierTask === null) return page.items.length === 0 || page.coverage !== "complete";
  return page.items.length === 1 && page.supplierTask.taskKind === "dispatch_time_missing"
    && page.supplierTask.supplierId === selection.target.id;
}

async function finishTaskPages(home: HomeBasis, first: DetailPage, signal: AbortSignal, onUnknown: () => void, condition: Condition): Promise<TaskCheck> {
  const items: DetailTask[] = [], seen = new Set<string>(), cursors = new Set<string>();
  const { coverage, total } = first;
  const selection = encoded(condition.selection);
  for (let page = first; ;) {
    if (!sameHomeSnapshot(page, home) || page.productId !== condition.productId || encoded(page.taskSelection) !== selection || page.coverage !== coverage
      || page.total.value !== total.value || page.total.asOf !== total.asOf || page.total.stale !== total.stale || !validSupplier(page, condition.selection)) throw basisFailure();
    if (page.items.some(task => "newer" in task)) onUnknown();
    for (const task of page.items) {
      if (seen.has(task.id) || !("newer" in task) && !matches(task, condition)) throw basisFailure();
      seen.add(task.id);
      items.push(task);
    }
    const cursor = page.nextCursor;
    if (cursor === null) {
      if (coverage === "complete" && seen.size !== total.value) throw basisFailure();
      return { snapshot: home.snapshot, asOf: home.asOf, complete: coverage === "complete", items, ...(first.supplierTask && { supplierTask: first.supplierTask }) };
    }
    if (cursors.has(cursor) || !page.items.length || total.value !== null && seen.size >= total.value) throw basisFailure();
    cursors.add(cursor);
    page = await readApi(taskPath(home.snapshot, condition, cursor), taskPageSchema, signal, 200);
  }
}

async function readTasks(home: HomeBasis, signal: AbortSignal, onUnknown: () => void): Promise<TaskCheck> {
  const first = await readApi(taskPath(home.snapshot, noCondition), taskPageSchema, signal, 200);
  return finishTaskPages(home, first, signal, onUnknown, noCondition);
}

async function readCondition(home: HomeBasis, condition: Condition, signal: AbortSignal, onUnknown: () => void, onWhole?: (check: TaskCheck) => void): Promise<TaskCheck> {
  const first = await readApi(taskPath(home.snapshot, condition), firstPageSchema, signal, 200).catch(error => {
    if (error instanceof ReadFailure && error.httpStatus === 400 && error.code === "BAD_REQUEST") return null;
    throw error;
  });
  if (first?.productId !== undefined || first?.taskSelection !== undefined) return finishTaskPages(home, first, signal, onUnknown, condition);
  if (first?.supplierTask !== undefined) throw basisFailure();
  const check = await readTasks(home, signal, onUnknown);
  onWhole?.(check);
  const items = check.items.filter(task => task.newer || matches(task, condition));
  const supplierTask = isWaitingSupplier(condition.selection) && items.some(task => !task.newer)
    ? await readSupplierTask(home, condition.selection.target.id!, signal) : undefined;
  return { ...check, items, supplierTask };
}

export async function readProductTasks(home: HomeBasis, id: string, signal: AbortSignal, onUnknown: () => void, onWhole?: (check: TaskCheck) => void): Promise<TaskCheck> {
  const productId = id.toLowerCase();
  if (!isProductId(productId)) throw invalidCondition();
  return readCondition(home, { productId }, signal, onUnknown, onWhole);
}

export async function readSelectedTasks(home: HomeBasis, selection: TaskSelection, signal: AbortSignal, onUnknown: () => void, onWhole?: (check: TaskCheck) => void): Promise<TaskCheck> {
  const valid = taskSelectionSchema.safeParse(selection);
  if (!valid.success) throw invalidCondition();
  return readCondition(home, { selection: valid.data }, signal, onUnknown, onWhole);
}

/** 옛 서버의 공급처 상세는 같은 기준의 표시줄에서 주문 수·기한을 찾는다. */
async function readSupplierTask(home: HomeBasis, supplierId: string, signal: AbortSignal) {
  const cursors = new Set<string>();
  for (let cursor: string | null = null; ;) {
    const query = new URLSearchParams({ view: "rows", expandDispatch: "false", homeSnapshot: home.snapshot, limit: String(taskLimit) });
    if (cursor) query.set("cursor", cursor);
    const page: z.infer<typeof homeTaskRowPageSchema> = await readApi(`/v1/home/tasks?${query}`, homeTaskRowPageSchema, signal);
    if (!sameHomeSnapshot(page, home) || page.nextCursor && cursors.has(page.nextCursor)) throw basisFailure();
    for (const row of page.items) if (!row.unsupported && row.kind === "supplier" && row.supplierTask?.taskKind === "dispatch_time_missing"
      && row.supplierTask.supplierId.toLowerCase() === supplierId) return row.supplierTask;
    cursor = page.nextCursor;
    if (!cursor) return undefined;
    cursors.add(cursor);
  }
}
const byFilter = (filter: HomeFilter | null, first?: DetailTask) => { const place = (task: DetailTask) => task === first ? 0 : inFilter(task, filter) ? 1 : 2; return (a: DetailTask, b: DetailTask) => place(a) - place(b); };
const isProductTask = (task: DetailTask, productId: string) => task.group !== "pending_dispatch" && task.target?.kind !== "supplier" && taskKey(task) === null
  && task.products.some(product => product.productId === productId);
/**
 * 상품 하나의 할 일을 보일 순서(R392). 첫 건이 펼쳐진다: 고른 줄의 배지에 적힌 할 일 → 고른 칸에 드는 나머지 → 들지 않는 것이고, 저마다 배지와 같은 순서다.
 * 고른 줄이 없어졌으면 고른 칸에 드는 첫 건을 편다. 보낼 발주는 발주서의 줄이라(DEC-046), 발주 시각이 없어 기다리는 주문은 공급처의 줄이라 상품 상세에 넣지 않는다.
 */
export function tasksOf(check: TaskCheck, productId: string, filter: HomeFilter | null = null, row: string | null = null) {
  const tasks = check.items.filter(task => isProductTask(task, productId)).sort(byAvailableBadge);
  const first = row === null ? undefined : tasks.find(task => inFilter(task, filter) && taskInRow(task, row));
  return tasks.sort(byFilter(filter, first));
}
/** 같은 줄에서는 열린 할 일이 종료된 일보다 배지와 상세의 첫 자리에 온다. */
const byAvailableBadge = (a: DetailTask, b: DetailTask) => Number(isClosedTask(a.state)) - Number(isClosedTask(b.state)) || byBadgeOrder(a, b);
/** 제 줄로 여는 할 일. 한 연결 줄의 취소·반품은 여럿일 수 있고 상품의 할 일과 같은 순서로 보인다. */
export const tasksOfKey = (check: TaskCheck, key: string, filter: HomeFilter | null = null) => check.items
  .filter(task => processingTaskKey(task) === key || taskKey(task) === key || task.relation === "unlinked_sale" && unlinkedTaskDetailKey(task) === key
    || isSupplierKey(key) && taskKey(task) === key.toLowerCase()).sort(byAvailableBadge).sort(byFilter(filter));

/** 이번 홈 요약과 같은 선택·회차·기준에서 확인한 할 일. */
export function useTaskCheck({ productId, selection, active = true, rowState }: Condition & { active?: boolean; rowState?: TaskRow["state"] }) {
  const { home } = useWorkData();
  const { reportTasks } = useHomeTaskCheck();
  const data = active && home.state.status === "ready" ? home.state.data : null, { retry: reload, expire, round } = home;
  const selected = encoded(selection);
  const [result, setResult] = useState<{ home: HomeSummary; round: number; productId?: string; selected?: string; rowState?: TaskRow["state"]; check: TaskCheck | null; error?: ReadFailure } | null>(null);
  const isCurrent = useEffectEvent((basis: HomeSummary, visit: number, product: string | undefined, key: string | undefined, state: TaskRow["state"]) =>
    data === basis && round === visit && productId === product && selected === key && rowState === state);
  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && isCurrent(data, round, productId, selected, rowState);
    const onUnknown = () => { if (current()) reportTasks(data.snapshot, true); };
    const reportWhole = (check: TaskCheck) => {
      if (!current()) return;
      if (check.complete && !check.items.some(task => task.newer)) reportTasks(data.snapshot, false);
    };
    const read = selected !== undefined ? readSelectedTasks(data, JSON.parse(selected) as TaskSelection, controller.signal, onUnknown, reportWhole)
      : productId !== undefined ? readProductTasks(data, productId, controller.signal, onUnknown, reportWhole)
        : readTasks(data, controller.signal, onUnknown);
    read.then(check => {
      if (!current()) return;
      if (productId === undefined && selected === undefined) reportWhole(check);
      setResult({ home: data, round, productId, selected, rowState, check });
    }).catch(error => {
      if (!current()) return;
      // 표시줄과 상세가 동시에 기준을 거부해도 같은 기준에서 한 번만 요약부터 읽는다.
      if (!(error instanceof ReadFailure && error.restartList && expire(error.code))) {
        setResult({ home: data, round, productId, selected, rowState, check: null, error: error instanceof ReadFailure ? error : undefined });
      }
    });
    return () => controller.abort();
  }, [data, round, productId, selected, rowState, expire, reportTasks]);
  const current = result && result.home === data && result.round === round && result.productId === productId && result.selected === selected && result.rowState === rowState ? result : null;
  const error = active && home.state.status === "error" ? home.state.error : current?.error;
  return { check: current?.check ?? null, failed: active && home.state.status === "error" || current?.check === null, error, retry: reload };
}

/**
 * 고른 것(상품의 id나 taskKey)에 보일 할 일. 새로 읽지 못하면 같은 것의 마지막 내용을 남긴다.
 * round는 앞의 확인(실패 포함) 뒤에 새로 확인할 때마다 는다. 함께 보이는 값도 그때 다시 읽는다.
 * fresh일 때만 처리할 수 있고, failed는 마지막으로 읽기에 실패한 뒤 아직 다시 확인하지 못했다는 뜻이다.
 */
export function useShownTasks(picked: string, scope: "all" | "product" = "all", rowState?: TaskRow["state"]) {
  const productId = scope === "product" ? picked : undefined;
  const taskRead = scope === "all" ? taskReadForKey(picked) : null;
  const invalid = productId !== undefined ? !isProductId(productId) : taskRead === null;
  const { check, failed: readFailed, error: readError, retry } = useTaskCheck({ productId, selection: taskRead?.selection, active: !invalid, rowState });
  const failed = invalid || readFailed, error = invalid ? invalidCondition() : readError;
  const [shown, setShown] = useState<{ picked: string; check: TaskCheck | null; failed: boolean; round: number }>({ picked, check, failed, round: 0 });
  const last = shown.picked === picked ? shown : { picked, check: null, failed: false, round: shown.round };
  const next = check ? { picked, check, failed: false, round: check !== last.check && (last.check || last.failed) ? last.round + 1 : last.round } : failed && !last.failed ? { ...last, failed: true } : last;
  if (next.check !== shown.check || next.failed !== shown.failed || next.picked !== shown.picked) setShown(next);
  return { picked, check: next.check, failed: next.failed, round: next.round, fresh: check !== null, busy: !check && !failed, error, retry };
}
export type ShownTasks = ReturnType<typeof useShownTasks>;
