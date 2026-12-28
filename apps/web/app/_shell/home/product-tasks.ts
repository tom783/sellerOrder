"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ReadFailure, homeCoverage, observation, readApi, type HomeFilter } from "../api.ts";
import { hasNewName, homeTaskRowPageSchema, homeTaskSchema, newNames, sameHomeSnapshot, type BadgeKind, type HomeSummary, type HomeTaskTarget, type TaskDeadline, type TaskFields, type TaskRow } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";
import { byBadgeOrder } from "./task-format.ts";
import { inFilter, isSupplierKey, rowKey, taskInRow, taskKey, unlinkedTaskDetailKey } from "./task-rows.ts";

const { products, urgent, dueAt, reason, badgeKind, deadline } = homeTaskSchema.shape;
/** 이 화면이 아직 모르는 종류. 버리지 않고 이름과 까닭만 받아 "아직 만들지 않은 종류"로 보인다. */
const newerTask = z.object({ id: z.string().min(1), ...newNames, processingAction: z.string().min(1).optional(),
  category: z.string().min(1), products, urgent, dueAt, reason, badgeKind, deadline }).refine(hasNewName)
  .transform(value => ({ ...value, newer: true as const }));
export type DetailTask = TaskFields & {
  id: string; processingAction?: string; group?: string; taskKind?: string; category: string; relation?: string; products: z.infer<typeof products>; urgent: boolean; dueAt: string | null; reason: string;
  target?: { kind: string } & Partial<Pick<HomeTaskTarget, "id" | "salesSourceId" | "listingIdentity">>; badgeKind?: BadgeKind | null; deadline?: TaskDeadline | null;
  dispatchAttention?: unknown; recommendedOrderQuantity?: number | null; stockCauses?: ("own" | "trading_partner")[]; newer?: true;
};
const taskPageSchema = z.object({ snapshot: z.string().min(1), asOf: z.iso.datetime(), nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), coverage: homeCoverage,
  items: z.array(z.union([homeTaskSchema, newerTask])).max(100), filter: z.literal("all"), scope: z.literal("all"), total: observation })
  .refine(value => value.hasMore === (value.nextCursor !== null));

/** 한 번에 확인한 할 일 전체. complete가 아니면 못 읽은 할 일이 더 있을 수 있다. supplierTask는 공급처의 할 일을 골랐을 때만 함께 읽는다. */
export type TaskCheck = { asOf: string; complete: boolean; items: DetailTask[]; supplierTask?: TaskRow["supplierTask"] };
/** 계약에 상품으로 거르는 조건이 없어 같은 snapshot의 할 일을 끝까지 읽는다. 새 할 일이 없는 쪽이 오면 끝나지 않는 것으로 보고 멈춘다. */
export async function readTasks(home: { snapshot: string; asOf: string }, signal: AbortSignal): Promise<TaskCheck> {
  const items = new Map<string, DetailTask>(), cursors = new Set<string>();
  let cursor: string | null = null, complete = true, total: number | null;
  do {
    const query = new URLSearchParams({ scope: "all", homeSnapshot: home.snapshot });
    if (cursor) query.set("cursor", cursor);
    const page: z.infer<typeof taskPageSchema> = await readApi(`/v1/home/tasks?${query}`, taskPageSchema, signal);
    if (!sameHomeSnapshot(page, home) || page.nextCursor && cursors.has(page.nextCursor)) throw new ReadFailure("할 일의 조회 기준을 확인하지 못했습니다.", true);
    const before = items.size;
    for (const task of page.items) items.set(task.id, task);
    const stuck = page.hasMore && items.size === before;
    complete &&= page.coverage === "complete" && !stuck;
    total = page.total.value;
    cursor = stuck ? null : page.nextCursor;
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return { asOf: home.asOf, complete: complete && total === items.size, items: [...items.values()] };
}
/** 공급처의 할 일이 기다리는 주문 수와 기한은 할 일이 아니라 목록의 줄에만 있다. 목록에서 거르거나 아직 펴지 않은 줄일 수 있어 같은 snapshot의 줄을 찾을 때까지 읽는다. */
async function readSupplierTask(home: { snapshot: string; asOf: string }, key: string, signal: AbortSignal) {
  const cursors = new Set<string>();
  for (let cursor: string | null = null; ;) {
    const query = new URLSearchParams({ view: "rows", expandDispatch: "false", homeSnapshot: home.snapshot });
    if (cursor) query.set("cursor", cursor);
    const page: z.infer<typeof homeTaskRowPageSchema> = await readApi(`/v1/home/tasks?${query}`, homeTaskRowPageSchema, signal);
    if (!sameHomeSnapshot(page, home) || page.nextCursor && cursors.has(page.nextCursor)) throw new ReadFailure("할 일의 조회 기준을 확인하지 못했습니다.", true);
    for (const row of page.items) if (!row.unsupported && row.kind === "supplier" && rowKey(row) === key) return row.supplierTask;
    cursor = page.nextCursor;
    if (!cursor) return undefined;
    cursors.add(cursor);
  }
}
const byFilter = (filter: HomeFilter | null, first?: DetailTask) => { const place = (task: DetailTask) => task === first ? 0 : inFilter(task, filter) ? 1 : 2; return (a: DetailTask, b: DetailTask) => place(a) - place(b); };
/**
 * 상품 하나의 할 일을 보일 순서(R392). 첫 건이 펼쳐진다: 고른 줄의 배지에 적힌 할 일 → 고른 칸에 드는 나머지 → 들지 않는 것이고, 저마다 배지와 같은 순서다.
 * 고른 줄이 없어졌으면 고른 칸에 드는 첫 건을 편다. 보낼 발주는 발주서의 줄이라(DEC-046), 발주 시각이 없어 기다리는 주문은 공급처의 줄이라 상품 상세에 넣지 않는다.
 */
export function tasksOf(check: TaskCheck, productId: string, filter: HomeFilter | null = null, row: string | null = null) {
  const tasks = check.items.filter(task => task.group !== "pending_dispatch" && taskKey(task) === null && task.products.some(product => product.productId === productId)).sort(byBadgeOrder);
  const first = row === null ? undefined : tasks.find(task => inFilter(task, filter) && taskInRow(task, row));
  return tasks.sort(byFilter(filter, first));
}
/** 제 줄로 여는 할 일. 한 연결 줄의 취소·반품은 여럿일 수 있고 상품의 할 일과 같은 순서로 보인다. */
export const tasksOfKey = (check: TaskCheck, key: string, filter: HomeFilter | null = null) => check.items
  .filter(task => taskKey(task) === key || task.relation === "unlinked_sale" && unlinkedTaskDetailKey(task) === key).sort(byBadgeOrder).sort(byFilter(filter));

/** 이번 홈 요약과 같은 기준으로 읽은 할 일. supplier는 함께 읽을 공급처의 할 일이다. */
function useTaskCheck(supplier: string | null) {
  const { home } = useWorkData();
  const { reportTasks } = useHomeTaskCheck();
  const data = home.state.status === "ready" ? home.state.data : null, { retry: reload, expire } = home;
  const [result, setResult] = useState<{ home: HomeSummary; supplier: string | null; check: TaskCheck | null; error?: ReadFailure } | null>(null);
  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    Promise.all([readTasks(data, controller.signal), supplier === null ? undefined : readSupplierTask(data, supplier, controller.signal)]).then(([tasks, supplierTask]) => {
      if (controller.signal.aborted) return;
      const check = { ...tasks, supplierTask };
      setResult({ home: data, supplier, check });
      // 모르는 종류가 있으면 띠와 메뉴의 수도 믿을 수 없다. 없다는 말은 끝까지 읽었을 때만 한다.
      const unknown = check.items.some(task => task.newer);
      if (unknown || check.complete) reportTasks(data.snapshot, unknown);
    }).catch(error => {
      if (controller.signal.aborted) return;
      // 목록 기준이 만료됐으면 홈부터 한 번만 다시 읽는다.
      if (!(error instanceof ReadFailure && error.restartList && expire(error.code))) setResult({ home: data, supplier, check: null, error: error instanceof ReadFailure ? error : undefined });
    });
    return () => controller.abort();
  }, [data, supplier, expire, reportTasks]);
  const current = result && result.home === data && result.supplier === supplier ? result : null;
  const error = home.state.status === "error" ? home.state.error : current?.error;
  return { check: current?.check ?? null, failed: home.state.status === "error" || current?.check === null, error, retry: reload };
}

/**
 * 고른 것(상품의 id나 taskKey)에 보일 할 일. 새로 읽지 못하면 같은 것의 마지막 내용을 남긴다.
 * round는 앞의 확인(실패 포함) 뒤에 새로 확인할 때마다 는다. 함께 보이는 값도 그때 다시 읽는다.
 * fresh일 때만 처리할 수 있고, failed는 마지막으로 읽기에 실패한 뒤 아직 다시 확인하지 못했다는 뜻이다.
 */
export function useShownTasks(picked: string) {
  const { check, failed, error, retry } = useTaskCheck(isSupplierKey(picked) ? picked : null);
  const [shown, setShown] = useState<{ picked: string; check: TaskCheck | null; failed: boolean; round: number }>({ picked, check, failed, round: 0 });
  const last = shown.picked === picked ? shown : { picked, check: null, failed: false, round: shown.round };
  const next = check ? { picked, check, failed: false, round: check !== last.check && (last.check || last.failed) ? last.round + 1 : last.round } : failed && !last.failed ? { ...last, failed: true } : last;
  if (next.check !== shown.check || next.failed !== shown.failed || next.picked !== shown.picked) setShown(next);
  return { picked, check: next.check, failed: next.failed, round: next.round, fresh: check !== null, busy: !check && !failed, error, retry };
}
export type ShownTasks = ReturnType<typeof useShownTasks>;
