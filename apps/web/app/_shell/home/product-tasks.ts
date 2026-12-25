"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { ReadFailure, homeCoverage, observation, readApi, type HomeFilter } from "../api.ts";
import { hasNewName, homeTaskSchema, newNames, sameHomeSnapshot, type BadgeKind, type HomeSummary, type TaskDeadline, type TaskFields } from "../home-api.ts";
import { useWorkData } from "../work-data.tsx";
import { useHomeTaskCheck } from "./task-check.tsx";
import { byBadgeOrder } from "./task-format.ts";
import { inFilter, taskInRow } from "./task-rows.ts";

const { products, urgent, dueAt, reason, badgeKind, deadline } = homeTaskSchema.shape;
/** 이 화면이 아직 모르는 종류. 버리지 않고 이름과 까닭만 받아 "아직 만들지 않은 종류"로 보인다. */
const newerTask = z.object({ id: z.string().min(1), ...newNames, processingAction: z.string().min(1).optional(),
  category: z.string().min(1), products, urgent, dueAt, reason, badgeKind, deadline }).refine(hasNewName)
  .transform(value => ({ ...value, newer: true as const }));
export type DetailTask = TaskFields & {
  id: string; processingAction?: string; group?: string; taskKind?: string; category: string; relation?: string; products: z.infer<typeof products>; urgent: boolean; dueAt: string | null; reason: string;
  target?: { kind: string; id?: string | null; listingIdentity?: { optionText: string } | null }; badgeKind?: BadgeKind | null; deadline?: TaskDeadline | null;
  dispatchAttention?: unknown; recommendedOrderQuantity?: number | null; newer?: true;
};
const taskPageSchema = z.object({ snapshot: z.string().min(1), asOf: z.iso.datetime(), nextCursor: z.string().min(1).nullable(), hasMore: z.boolean(), coverage: homeCoverage,
  items: z.array(z.union([homeTaskSchema, newerTask])).max(100), filter: z.literal("all"), scope: z.literal("all"), total: observation })
  .refine(value => value.hasMore === (value.nextCursor !== null));

/** 한 번에 확인한 할 일 전체. complete가 아니면 못 읽은 할 일이 더 있을 수 있다. */
export type TaskCheck = { asOf: string; complete: boolean; items: DetailTask[] };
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
/**
 * 상품 하나의 할 일을 보일 순서(R392). 첫 건이 펼쳐진다: 고른 줄의 배지에 적힌 할 일 → 고른 칸에 드는 나머지 → 들지 않는 것이고, 저마다 배지와 같은 순서다.
 * 고른 줄이 없어졌으면 고른 칸에 드는 첫 건을 편다. 보낼 발주는 발주서의 줄이라 상품 상세에 넣지 않는다(DEC-046).
 */
export function tasksOf(check: TaskCheck, productId: string, filter: HomeFilter | null = null, row: string | null = null) {
  const tasks = check.items.filter(task => task.group !== "pending_dispatch" && task.products.some(product => product.productId === productId)).sort(byBadgeOrder);
  const first = row === null ? undefined : tasks.find(task => inFilter(task, filter) && taskInRow(task, row));
  const place = (task: DetailTask) => task === first ? 0 : inFilter(task, filter) ? 1 : 2;
  return tasks.sort((a, b) => place(a) - place(b));
}

/** 이번 홈 요약과 같은 기준으로 읽은 할 일. */
function useTaskCheck() {
  const { home } = useWorkData();
  const { reportTasks } = useHomeTaskCheck();
  const data = home.state.status === "ready" ? home.state.data : null, { retry: reload, expire } = home;
  const [result, setResult] = useState<{ home: HomeSummary; check: TaskCheck | null } | null>(null);
  useEffect(() => {
    if (!data) return;
    const controller = new AbortController();
    readTasks(data, controller.signal).then(check => {
      if (controller.signal.aborted) return;
      setResult({ home: data, check });
      // 모르는 종류가 있으면 띠와 메뉴의 수도 믿을 수 없다. 없다는 말은 끝까지 읽었을 때만 한다.
      const unknown = check.items.some(task => task.newer);
      if (unknown || check.complete) reportTasks(data.snapshot, unknown);
    }).catch(error => {
      if (controller.signal.aborted) return;
      // 목록 기준이 만료됐으면 홈부터 한 번만 다시 읽는다.
      if (!(error instanceof ReadFailure && error.restartList && expire(error.code))) setResult({ home: data, check: null });
    });
    return () => controller.abort();
  }, [data, expire, reportTasks]);
  const current = result && result.home === data ? result : null;
  return { check: current?.check ?? null, failed: home.state.status === "error" || current?.check === null, retry: reload };
}

/**
 * 고른 상품에 보일 할 일. 새로 읽지 못하면 같은 상품의 마지막 내용을 남긴다.
 * round는 앞의 확인(실패 포함) 뒤에 새로 확인할 때마다 는다. 함께 보이는 값도 그때 다시 읽는다.
 * fresh일 때만 처리할 수 있고, failed는 마지막으로 읽기에 실패한 뒤 아직 다시 확인하지 못했다는 뜻이다.
 */
export function useProductTasks(productId: string) {
  const { check, failed, retry } = useTaskCheck();
  const [shown, setShown] = useState<{ productId: string; check: TaskCheck | null; failed: boolean; round: number }>({ productId, check, failed, round: 0 });
  const last = shown.productId === productId ? shown : { productId, check: null, failed: false, round: shown.round };
  const next = check ? { productId, check, failed: false, round: check !== last.check && (last.check || last.failed) ? last.round + 1 : last.round } : failed && !last.failed ? { ...last, failed: true } : last;
  if (next.check !== shown.check || next.failed !== shown.failed || next.productId !== shown.productId) setShown(next);
  return { check: next.check, failed: next.failed, round: next.round, fresh: check !== null, busy: !check && !failed, retry };
}
