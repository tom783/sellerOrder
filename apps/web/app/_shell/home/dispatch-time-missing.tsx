"use client";
import type { TaskDeadline } from "../home-api.ts";
import { AffectedProducts } from "./affected-products.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { dueLabel } from "./task-format.ts";

export const dispatchTimeMissingHead = "선택한 할 일 / 발주 시각 없음";
/**
 * 발주 시각이 없어 기다리는 주문(R407). 공급처 하나가 한 건이라 제목은 공급처 이름이고, 주문 수와 기한은 할 일이 아니라 목록 줄의 supplierTask가 준다.
 * 기한이 null이면 없는지 모르는지 가려지지 않아 줄을 두지 않는다. 버튼("발주 시각 정하기", "지금 발주")은 서버가 생기면 더한다(R371).
 */
export function DispatchTimeMissing({ task, supplierTask, now }: { task: Pick<DetailTask, "urgent" | "products">; supplierTask: { orderCount: number; earliestDeadline: TaskDeadline["when"] | null }; now: number }) {
  const due = supplierTask.earliestDeadline;
  return <>
    <TaskReason urgent={task.urgent} icon="products">발주 시각이 없어 주문 {supplierTask.orderCount.toLocaleString("ko-KR")}건이 기다려요</TaskReason>
    {due && <TaskRows rows={[["가장 이른 발송 기한", dueLabel(due, now)]]} />}
    <AffectedProducts products={task.products} />
  </>;
}
