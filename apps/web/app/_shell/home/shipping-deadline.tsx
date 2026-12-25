"use client";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { deadlineText, taskMenu } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { channelRow, optionRow, recentSalesRow, taskRow } from "./task-values.ts";

/**
 * 발송 마감. 기한이 발송 기한인지 발주 시각인지 알 때만 그 말로 적고, 모르면 서버가 준 까닭을 보인다.
 * "마감 주문 확인하기"는 마감 주문으로 거르는 주문함이 생기면 Actions로 더한다.
 */
export function ShippingDeadline({ task, productId, product, recent, single, now }: TaskBodyProps) {
  const due = deadlineText(task.deadline, now);
  return <>
    <TaskReason urgent={task.urgent} icon={due?.timed ? "clock" : taskMenu(task)}>{due?.text ?? task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), recentSalesRow(recent)]} />
  </>;
}
