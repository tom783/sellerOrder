"use client";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { taskMenu } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { channelRow, optionRow, recentSalesRow, taskRow } from "./task-values.ts";

/**
 * 발송 마감. 지금 계약에는 기한의 종류가 없어 늘 서버가 준 까닭을 보인다.
 * 계약에 deadline(#274)이 들어오면 발송 기한인 때만 task-format.ts의 deadlineText를 쓴다.
 * "마감 주문 확인하기"는 마감 주문으로 거르는 주문함이 생기면 Actions로 더한다.
 */
export function ShippingDeadline({ task, productId, product, recent, single }: TaskBodyProps) {
  return <>
    <TaskReason urgent={task.urgent} icon={taskMenu(task)}>{task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(product), recentSalesRow(recent)]} />
  </>;
}
