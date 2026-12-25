"use client";
import { ProductSections, ProductShortcuts } from "../product-detail.tsx";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { taskMenu, whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { taskRow } from "./task-values.ts";
import { valueText } from "./use-checked-read.ts";

/** 아직 상세를 만들지 않은 종류(T277-252). 이름과 처리할 일을 보이고, 처리하러 갈 바로가기를 남긴다. */
export function UnbuiltTask({ task, productId, product, single, now }: TaskBodyProps) {
  return <>
    <TaskReason urgent={task.urgent} icon={taskMenu(task)}>{task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), ["다음 발주", valueText(product, ({ nextDispatch: next }) =>
      next?.state === "scheduled" ? whenLabel(next.at!, now) : next?.state === "none" ? "예정 없음" : null)]]} />
    <div className="task-links">
      <ProductShortcuts productId={productId} sales={valueText(product, ({ revenue }) => revenue.salesAmount ? `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원` : "정보 없음")} />
      <ProductSections productId={productId} />
    </div>
  </>;
}
