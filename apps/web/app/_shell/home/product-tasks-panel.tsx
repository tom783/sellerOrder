"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { productSchema } from "../api.ts";
import { ProductOverview } from "../product-detail.tsx";
import { ReadStatus } from "../read-status.tsx";
import { useHomeFilter } from "./filter-state.ts";
import { tasksOf, useProductTasks } from "./product-tasks.ts";
import { inFilter, taskInRow } from "./task-rows.ts";
import { useHomeSelection } from "./selection-state.tsx";
import { TaskActions, TaskFolds, TaskHead } from "./task-detail.tsx";
import { checkedLabel, taskDue, taskName } from "./task-format.ts";
import { taskKindView, type TaskBodyProps } from "./task-kinds.tsx";
import { latest, useCheckedRead } from "./use-checked-read.ts";
import { useNow } from "./use-now.ts";

const productHead = "선택한 상품 / 상품 상세";
/** 고른 상품의 할 일 상세. 할 일이 없는 상품은 상품 화면과 같은 상세를 보인다. head는 맨 위의 머리로, 할 일이 하나면 그 종류의 글을 쓴다. */
export function ProductTasksPanel({ productId, head }: { productId: string; head: (label: string) => ReactNode }) {
  const { homeFilter } = useHomeFilter(), { row, rowSettled } = useHomeSelection();
  const search = useSearchParams(), now = useNow();
  const { check, failed, round, fresh, busy, retry } = useProductTasks(productId);
  const path = `/v1/products/${encodeURIComponent(productId)}`;
  const period = new URLSearchParams();
  for (const name of ["from", "to"]) if (search.get(name)) period.set(name, search.get(name)!);
  const read = useCheckedRead(period.size ? `${path}?${period}` : path, productSchema, round);
  // 기간 없이 읽으면 최근 30일이다. 주소에 고른 기간이 있을 때만 따로 읽는다.
  const recent = useCheckedRead(period.size ? path : null, productSchema, round);
  const tasks = check ? tasksOf(check, productId, homeFilter, row) : [];
  // 어느 줄의 일을 펼지는 목록이 정한다. 주소만으로 정해지지 않으면 목록이 정할 때까지 기다린다. 먼저 펴 두면 보던 일이 바뀐다.
  const waiting = tasks.length > 1 && !rowSettled && (row === null || !tasks.some(task => inFilter(task, homeFilter) && taskInRow(task, row)));
  const product = latest(read.value) ?? null;
  const name = product?.name ?? tasks[0]?.products.find(value => value.productId === productId)?.productName;

  // 다시 확인이 끝나 누른 버튼이 없어지면 초점을 상세의 제목에 둔다.
  const panel = useRef<HTMLDivElement>(null), pressed = useRef(false);
  useEffect(() => {
    if (!fresh || !pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) { const title = panel.current?.querySelector("h1"); if (title) { title.tabIndex = -1; title.focus(); } }
  }, [fresh]);
  const recheck = () => { if (busy) return; pressed.current = true; retry(); };
  const message = failed ? check ? checkedLabel(check.asOf, now) : busy ? "할 일을 확인하고 있어요" : "할 일을 확인하지 못했어요"
    : check && !check.complete ? "할 일을 다 확인하지 못했어요" : null;
  // 보이는 내용이 이번 확인의 것이 아니면 새 확인 시각을 그 위에 적지 않는다.
  const behind = check !== null && (!fresh || !tasks.length && read.value.status === "loading") ? "" : undefined;
  const notice = message && <div className="task-recheck"><p role="status">{message}</p>
    <button type="button" className="primary-action" aria-disabled={busy || undefined} onClick={recheck}>다시 확인하기</button></div>;

  // 목록도 같은 말을 알리고 있으면 여기서는 보이기만 한다.
  const checking = <p className="task-checking" role={rowSettled ? "status" : undefined}>할 일을 확인하고 있어요</p>;
  if (waiting) return <div ref={panel} data-behind={behind}>{head(productHead)}<TaskHead name={name!} />{checking}</div>;
  if (!tasks.length) return <div ref={panel} data-behind={behind}>
    {head(productHead)}
    {notice}
    {!check && !failed ? <>{name && <TaskHead name={name} />}{read.error || !name ? <ReadStatus label="상품 상세" error={read.error} onRetry={read.retry} /> : checking}</>
      : product ? <ProductOverview product={product} /> : <ReadStatus label="상품 상세" error={read.error} onRetry={read.retry} />}
  </div>;
  const single = tasks.length === 1, view = single ? taskKindView(tasks[0]!) : null;
  const body = (task: typeof tasks[number]) => {
    const { Body, Actions } = taskKindView(task);
    const props: TaskBodyProps = { task, productId, product: read.value, recent: period.size ? recent.value : read.value, single, now, round };
    return <><Body {...props} />{fresh && Actions && <TaskActions><Actions {...props} /></TaskActions>}</>;
  };
  return <div ref={panel} data-behind={behind}>
    {head(view?.head ?? productHead)}
    <TaskHead name={view?.title?.(tasks[0]!) ?? name!} photo={view?.photo ? product?.thumbnailUrl : null} />
    {notice}
    {single ? <div className="task-single">{body(tasks[0]!)}</div>
      : <TaskFolds key={`${productId} ${homeFilter} ${row}`} items={tasks.map(task => ({ id: task.id, name: `${taskName(task)} · 1건`, due: taskDue(task, now), urgent: task.urgent, body: body(task) }))} />}
  </div>;
}
