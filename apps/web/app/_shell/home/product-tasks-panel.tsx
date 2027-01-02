"use client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { IndexProduct } from "../api.ts";
import { ProductOverview } from "../product-detail.tsx";
import { ReadStatus } from "../read-status.tsx";
import { ClaimDetailResult } from "./claim-delivery-controls.tsx";
import { useClaimDelivery, useClaimDeliveryResult } from "./claim-delivery-state.tsx";
import { isClosedTask } from "../home-api.ts";
import { useHomeFilter } from "./filter-state.ts";
import { isProductId, tasksOf, useShownTasks } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { closedTaskLabel, inFilter, taskIdentity, taskInRow } from "./task-rows.ts";
import { productHead, SelectionHead } from "./selection-head.tsx";
import { useHomeSelection } from "./selection-state.tsx";
import { TaskActions, TaskFolds, TaskHead, TaskNotices, TaskResolved } from "./task-detail.tsx";
import { taskDue, taskName } from "./task-format.ts";
import { taskKindView, type TaskBodyProps, type TaskKindView } from "./task-kinds.tsx";
import { latest, type CheckedRead } from "./use-checked-read.ts";
import { useNow } from "./use-now.ts";
import { focusList, useRecheck } from "./use-recheck.tsx";
import { usePanelProduct } from "./use-task-product.ts";
import { useAddressedTask, useViewed } from "./use-viewed.ts";

/** 고른 상품의 할 일 상세. 할 일이 없는 상품은 상품 화면과 같은 상세를 보인다. 할 일이 하나면 머리도 그 종류의 글을 쓴다. */
export function ProductTasksPanel({ productId: picked }: { productId: string }) {
  const productId = picked.toLowerCase(), validProduct = isProductId(productId);
  const { homeFilter } = useHomeFilter(), { row, rowState, rowSettled, selectedRowName, addressedTask: initialTask, dropProduct, returnedFromDetail, awaitingTaskChoice, chooseAfterDetailReturn } = useHomeSelection();
  const search = useSearchParams(), now = useNow();
  const directlyOpenedProduct = search.has("product") && initialTask === null && row === null;
  const shown = useShownTasks(productId, "product", rowState), { check, failed, round, fresh } = shown;
  const { clear } = useClaimDelivery(), { result, confirmation } = useClaimDeliveryResult(productId, shown);
  const found = check ? tasksOf(check, productId, homeFilter, row) : [];
  const success = result?.phase.kind === "detail" ? result : null;
  const tasks = success ? found.filter(task => taskIdentity(task) !== success.taskKey) : found;
  const { unresolved, evidence: addressed } = useAddressedTask(productId, initialTask, found, shown, productId);
  // 어느 줄의 일을 펼지는 목록이 정한다. 주소만으로 정해지지 않으면 목록이 정할 때까지 기다린다. 먼저 펴 두면 보던 일이 바뀐다.
  const waiting = !success && !returnedFromDetail && tasks.length > 1 && !rowSettled && !tasks.some(task => taskIdentity(task) === initialTask || row !== null && inFilter(task, homeFilter) && taskInRow(task, row));
  const single = tasks.length === 1 && !returnedFromDetail, view = single ? taskKindView(tasks[0]!) : null;
  const overview = !tasks.length && !success && shown.error?.httpStatus !== 404;
  const foldScope = JSON.stringify([productId, homeFilter, row, initialTask]);
  const [openedFold, setOpenedFold] = useState<{ scope: string; id: string | null }>();
  const open = openedFold?.scope === foldScope ? openedFold.id : returnedFromDetail ? null : initialTask ?? undefined;
  const visibleTask = single ? tasks[0] : open === null ? undefined : tasks.find(task => taskIdentity(task) === open) ?? tasks[0];
  const photo = view?.photo === true && !(rowState && !fresh && row !== null && taskInRow(tasks[0]!, row) && inFilter(tasks[0]!, homeFilter));
  // An open product detail displays the current product name. Share its read with the open task.
  const showsCurrentName = visibleTask !== undefined && !isClosedTask(visibleTask.state) && !view?.title;
  const headerUsesProduct = photo || showsCurrentName;
  const { recent: read, display, sharedDisplay, name: productName } = usePanelProduct(validProduct ? productId : null, round, headerUsesProduct,
    overview && (directlyOpenedProduct || check !== null || failed));
  const product = latest(display.value);
  const name = productName ?? selectedRowName ?? tasks[0]?.products.find(value => value.productId === productId)?.productName;

  const knownTasks = check !== null && check.complete && !check.items.some(task => task.newer);
  const panel = useRef<HTMLDivElement>(null);
  // 보던 할 일이 모두 끝났으면 상품만 남겨 두지 않는다. 보던 자리에 있던 초점은 목록에 둔다.
  const { onOpen, evidence: viewed } = useViewed(productId, unresolved || awaitingTaskChoice ? [] : found, shown, !unresolved && !awaitingTaskChoice && !waiting && knownTasks, useCallback(() => {
    if (document.activeElement === document.body || panel.current?.contains(document.activeElement)) focusList();
    dropProduct();
  }, [dropProduct, panel]));
  const evidence = confirmation ?? (unresolved ? addressed : viewed);
  const checkingEvidence = !failed && evidence.state === "checking";
  const failedEvidence = !failed && evidence.state === "failed";
  const incompleteEvidence = !failed && evidence.state === "ready" && Boolean(!evidence.check?.complete || evidence.check.items.some(task => task.newer));
  const verifying = checkingEvidence || failedEvidence || incompleteEvidence;
  const hasTasks = tasks.length > 0;
  const feedback = verifying
    ? { ...shown, check: hasTasks ? check : null, failed: failedEvidence && !hasTasks, error: evidence.error, fresh: false, busy: checkingEvidence }
    : shown;
  const { notice } = useRecheck(feedback, now, verifying ? checkingEvidence : (!unresolved || shown.busy) && check?.complete, panel);
  const onFoldOpen = useCallback((key: string | null, chosen: boolean) => {
    setOpenedFold(previous => previous?.scope === foldScope && previous.id === key ? previous : { scope: foldScope, id: key });
    if (awaitingTaskChoice && chosen && key !== null) chooseAfterDetailReturn();
    onOpen(key, chosen);
  }, [awaitingTaskChoice, chooseAfterDetailReturn, foldScope, onOpen]);
  useEffect(() => { if (result?.phase.kind === "list" && !tasks.length) dropProduct(); }, [result, tasks.length, dropProduct]);
  // 보이는 내용이 이번 확인의 것이 아니면 새 확인 시각을 그 위에 적지 않는다.
  const behind = check !== null && (!fresh || !tasks.length && display.value.status === "loading") ? "" : undefined;

  // 목록도 같은 말을 알리고 있으면 여기서는 보이기만 한다.
  const checking = <p className="task-checking" role={rowSettled ? "status" : undefined}>할 일을 확인하고 있어요</p>;
  const inlineResult = result?.phase.kind === "inline" && <div role="status"><TaskNotices texts={[result.phase.text]} /></div>;
  const notFound = shown.error?.httpStatus === 404 ? shown.error : undefined;
  if (notFound || !validProduct) return <div ref={panel}><SelectionHead label={productHead} /><ReadStatus label="상품 상세" error={notFound ?? shown.error ?? undefined} /></div>;
  if (unresolved || verifying && !tasks.length && !success) return <div ref={panel} data-behind={behind}><SelectionHead label={productHead} />
    {name && <TaskHead name={name} />}{inlineResult}{notice}{(shown.busy || checkingEvidence) && checking}</div>;
  if (waiting) return <div ref={panel} data-behind={behind}><SelectionHead label={productHead} /><TaskHead name={name!} />{checking}</div>;
  if (!tasks.length && !success) return <div ref={panel} data-behind={behind}>
    <SelectionHead label={productHead} />
    {inlineResult}
    {notice}
    {!check && !failed ? <>{name && <TaskHead name={name} />}{checking}</>
      : product ? <ProductOverview product={product} /> : <ReadStatus label="상품 상세" error={display.error} onRetry={display.retry} />}
  </div>;
  const body = (task: typeof tasks[number]) => {
    if (rowState && !fresh && row !== null && taskInRow(task, row) && inFilter(task, homeFilter)) return <TaskResolved />;
    return <ProductTaskContents key={taskIdentity(task)} task={task} productId={productId} view={taskKindView(task)} single={single}
      now={now} round={round} fresh={fresh} read={read} displayProductRead={sharedDisplay} />;
  };
  return <div ref={panel} data-behind={behind}>
    <SelectionHead label={view?.head ?? productHead} />
    <TaskHead name={success?.name ?? view?.title?.(tasks[0]!) ?? name!} photo={photo ? latest(read.value)?.thumbnailUrl : null} />
    {success && <ClaimDetailResult entry={success} />}
    {notice}
    {checkingEvidence && checking}
    {single ? <div key={productId} className="task-single" tabIndex={-1}>{body(tasks[0]!)}</div>
      : tasks.length > 0 && <TaskFolds key={foldScope} initialTask={initialTask} startCollapsed={returnedFromDetail} onOpen={onFoldOpen} onChoose={clear} items={tasks.map(task => ({ id: taskIdentity(task), name: `${taskName(task)} · 1건`, due: isClosedTask(task.state) ? { at: null, label: closedTaskLabel(task.state)! } : taskDue(task, now), urgent: task.urgent && !isClosedTask(task.state), body: body(task) }))} />}
  </div>;
}

function ProductTaskContents({ view: { Body, Actions, recentSales, productRows }, read, ...props }:
  Omit<TaskBodyProps, "product" | "recent"> & { view: TaskKindView; read: CheckedRead<IndexProduct> }) {
  const body = { ...props, product: read.value, recent: read.value, recentProductRead: read };
  const usesProduct = recentSales || productRows === "options" || (productRows === "channels" && props.task.salesChannels === undefined);
  return <><Body {...body} />{props.fresh && Actions && <TaskActions><Actions {...body} /></TaskActions>}
    {usesProduct && <ReadRecheck target={recentSales ? "recentSales" : "productDetails"} reads={[read]} />}</>;
}
