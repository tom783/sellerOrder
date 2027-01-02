"use client";
import { ProductSections, ProductShortcuts } from "../product-detail.tsx";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { taskMenu } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { nextDispatchText, optionRow, taskRow } from "./task-values.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { useTaskProduct } from "./use-task-product.ts";
import { valueText } from "./use-checked-read.ts";

/** 아직 상세를 만들지 않은 종류(T277-252). 이름과 처리할 일을 보이고, 처리하러 갈 바로가기를 남긴다. */
export function UnbuiltTask({ task, productId, single, now, round, recentProductRead, displayProductRead }: TaskBodyProps) {
  const read = useTaskProduct(productId, round, recentProductRead, displayProductRead), product = read.value;
  return <>
    <TaskReason urgent={task.urgent} icon={taskMenu(task)}>{task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), productId === null ? optionRow(task, productId) : ["다음 발주", valueText(product, ({ nextDispatch }) => nextDispatchText(nextDispatch, now))]]} />
    {productId !== null && <div className="task-links">
      <ProductShortcuts productId={productId} sales={valueText(product, ({ revenue }) => revenue.salesAmount ? `${revenue.salesAmount.amount.toLocaleString("ko-KR")}원` : "정보 없음")} />
      <ProductSections productId={productId} />
      <ReadRecheck target="productDetails" reads={[read]} />
    </div>}
  </>;
}
