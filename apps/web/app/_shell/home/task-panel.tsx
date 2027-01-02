"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { workHref } from "../navigation.ts";
import { useCallback, useEffect, useRef } from "react";
import { useWorkData } from "../work-data.tsx";
import { ClaimDetailResult } from "./claim-delivery-controls.tsx";
import { useClaimDelivery, useClaimDeliveryResult } from "./claim-delivery-state.tsx";
import { DispatchTimeMissing, dispatchTimeMissingHead } from "./dispatch-time-missing.tsx";
import { isClosedTask } from "../home-api.ts";
import { useDispatchState } from "./dispatch-state.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { tasksOfKey, useShownTasks } from "./product-tasks.ts";
import { productHead, SelectionHead } from "./selection-head.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { TaskActions, TaskFolds, TaskHead, TaskNotices, TaskResolved } from "./task-detail.tsx";
import { taskDue, taskName } from "./task-format.ts";
import { taskKindView, type TaskBodyProps } from "./task-kinds.tsx";
import { closedTaskLabel, isSupplierKey, listedName, matchesSaleAddress, processingTaskPrefix, reopenedTaskDestination, taskIdentity } from "./task-rows.ts";
import { taskReadForKey } from "./task-selection.ts";
import { unrelatedTaskTitle } from "./unrelated-task-copy.ts";
import { useNow } from "./use-now.ts";
import { focusList, useRecheck } from "./use-recheck.tsx";
import { useAddressedTask, useViewed } from "./use-viewed.ts";

const noProduct = { status: "failed" } as const;
/** 상품으로 찾을 수 없는 할 일의 상세(R393): 발주 시각이 없어 기다리는 주문, 상품과 연결되지 않은 주문의 취소·반품, 내 상품이 삭제된 연결 확인. */
export function TaskPanel({ taskKey }: { taskKey: string }) {
  const { homeFilter } = useHomeFilter(), { rowState, closedRowName, rowSettled, addressedTask: initialTask, dropTask } = useHomeSelection(), { home, setConnectionSnapshot } = useWorkData(), now = useNow();
  const router = useRouter(), search = useSearchParams(), { unfold } = useDispatchState();
  const supplier = isSupplierKey(taskKey), shown = useShownTasks(taskKey, "all", rowState), { check, failed, fresh, round } = shown;
  const { clear } = useClaimDelivery(), { result, confirmation } = useClaimDeliveryResult(taskKey, shown);
  const found = check ? tasksOfKey(check, taskKey, homeFilter) : [], supplierTask = check?.supplierTask;
  // 줄의 값이 없는 공급처의 할 일은 주문 수를 말할 수 없고, 이 화면이 모르는 종류가 있으면 그것이 고른 일일 수 있다.
  const loaded = supplier && !supplierTask ? [] : found;
  const success = result?.phase.kind === "detail" ? result : null;
  const tasks = success ? loaded.filter(task => taskIdentity(task) !== success.taskKey) : loaded;
  const { unresolved, evidence: addressed } = useAddressedTask(taskKey, initialTask, loaded, shown, null);
  const seen = useRef<string | null>(null), ownPanel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    if (home.state.status !== "ready") return;
    if (seen.current === taskKey && (document.activeElement === document.body || ownPanel.current?.contains(document.activeElement))) focusList();
    dropTask(taskKey, home.state.data.snapshot);
  }, [home.state, taskKey, dropTask]);
  const complete = check !== null && check.complete && !check.items.some(task => task.newer) && (!supplier || found.length === 0 || !!supplierTask);
  // 주소의 배지가 바뀐 줄은 아직 존재하므로 R422 안내를 내지 않고 상세만 닫는다.
  const outsideAddress = fresh && complete && !loaded.length && check.items.some(task => matchesSaleAddress(task, taskKey));
  const { onOpen, evidence: viewed } = useViewed(taskKey, unresolved ? [] : loaded, shown, complete && !unresolved && !outsideAddress, close);
  const evidence = confirmation ?? (unresolved ? addressed : viewed);
  const verifying = evidence.state === "checking", failedEvidence = evidence.state === "failed", partialEvidence = evidence.state === "ready" && !evidence.check?.complete;
  const feedback = verifying || failedEvidence ? { ...shown, check: tasks.length ? check : null,
    failed: failedEvidence && !tasks.length, error: evidence.error, fresh: false, busy: verifying } : shown;
  const { panel, notice } = useRecheck(feedback, now, verifying || complete && (!unresolved || shown.busy) && !failedEvidence && !partialEvidence, ownPanel);
  const invalid = taskReadForKey(taskKey) === null;
  const empty = fresh && complete && !loaded.length && !unresolved && !result;
  useEffect(() => { if (tasks.length) seen.current = taskKey; }, [tasks.length, taskKey]);
  useEffect(() => { if (empty && (outsideAddress || seen.current !== taskKey) || invalid && seen.current !== taskKey) close(); }, [outsideAddress, empty, invalid, close, taskKey]);
  useEffect(() => { if (result?.phase.kind === "list" && !tasks.length) close(); }, [result, tasks.length, close]);

  const single = tasks.length === 1, view = !unresolved && single && !supplier ? taskKindView(tasks[0]!) : null;
  const head = supplier ? dispatchTimeMissingHead : view?.head ?? productHead;
  const first = tasks[0];
  const destination = taskKey.startsWith(processingTaskPrefix) && fresh && !rowState && first?.state && !first.newer
    && !isClosedTask(first.state) ? reopenedTaskDestination(first) : null;
  const reopenPath = destination?.in === "away" ? destination.path : null;
  const reopenBatch = destination?.in === "batch" ? destination.batchId : null;
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (reopenBatch) {
      unfold();
      router.replace(workHref("/", params, null, { batchId: reopenBatch, row: first?.group }), { scroll: false });
    } else if (reopenPath) {
      setConnectionSnapshot(home.state.status === "ready" ? home.state.data.connectionSummary.snapshot : undefined);
      router.replace(workHref(reopenPath, params, null), { scroll: false });
    }
  }, [first?.group, home.state, reopenBatch, reopenPath, router, search, setConnectionSnapshot, unfold]);

  if (destination) return null;
  const name = success?.name ?? closedRowName ?? (first ? supplier ? supplierTask!.supplierName
    : first.relation === "unrelated" ? unrelatedTaskTitle(first)
      : first.products[0]?.productName ?? listedName(first) : confirmation ? result?.name : undefined);
  const body = (task: typeof tasks[number]) => {
    if (rowState && !fresh) return <TaskResolved />;
    const { Body, Actions } = taskKindView(task);
    const props: TaskBodyProps = { task, productId: null, product: noProduct, recent: noProduct, single, now, round, fresh };
    return <><Body key={taskIdentity(task)} {...props} />{fresh && Actions && <TaskActions><Actions {...props} /></TaskActions>}</>;
  };
  return <section className="home-product-detail" aria-label={head.split(" / ")[0]}><div ref={panel} data-behind={check && !fresh ? "" : undefined}>
    <SelectionHead label={head} />
    {name && <TaskHead name={name} />}
    {success && <ClaimDetailResult entry={success} />}
    {!tasks.length && result?.phase.kind === "inline" && <div role="status"><TaskNotices texts={[result.phase.text]} /></div>}
    {notice}
    {/* 목록도 같은 말을 알리고 있으면 여기서는 보이기만 한다. */}
    {(!check && !failed || (unresolved && shown.busy || verifying)) && <p className="task-checking" role={rowSettled ? "status" : undefined}>할 일을 확인하고 있어요</p>}
    {!unresolved && (supplier ? tasks[0] && <div className="task-single">{(rowState && !fresh || isClosedTask(tasks[0].state)) ? <TaskResolved /> : <DispatchTimeMissing task={tasks[0]} supplierTask={supplierTask!} now={now} />}</div>
      : single ? <div key={taskKey} className="task-single" tabIndex={-1}>{body(tasks[0]!)}</div>
        : tasks.length > 0 && <TaskFolds key={JSON.stringify([taskKey, homeFilter, initialTask])} initialTask={initialTask} onOpen={onOpen} onChoose={clear} items={tasks.map(task => ({ id: taskIdentity(task), name: `${taskName(task)} · 1건`, due: isClosedTask(task.state) ? { at: null, label: closedTaskLabel(task.state)! } : taskDue(task, now), urgent: task.urgent && !isClosedTask(task.state), body: body(task) }))} />)}
  </div></section>;
}
