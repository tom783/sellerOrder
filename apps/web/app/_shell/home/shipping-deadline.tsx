"use client";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { deadlineReason, taskMenu } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { channelRow, optionRow, recentSalesRow, taskRow } from "./task-values.ts";

/** 발송 마감. "마감 주문 확인하기"는 마감 주문으로 거르는 주문함이 생기면 Actions로 더한다. */
export function ShippingDeadline({ task, productId, product, recent, single, now }: TaskBodyProps) {
  const reason = deadlineReason(task, now);
  return <>
    <TaskReason urgent={task.urgent} icon={reason.timed ? "clock" : taskMenu(task)}>{reason.text}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(product), recentSalesRow(recent)]} />
  </>;
}
