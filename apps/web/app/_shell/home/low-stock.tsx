"use client";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { recentSalesRow, severalOptionsRow } from "./task-values.ts";
import { valueText } from "./use-checked-read.ts";
import { pieces, useInventory } from "./use-inventory.ts";

/** 안전재고 부족. "재고 확인하기"는 판매 옵션의 재고 화면이 생기면 Actions로 더한다. */
export function LowStock({ task, productId, product, recent, round }: TaskBodyProps) {
  const value = useInventory(task, productId, round);
  return <>
    <TaskReason urgent={task.urgent} icon="inventory">재고가 안전재고보다 적어요</TaskReason>
    <TaskRows rows={[
      severalOptionsRow(task, productId, product),
      ["지금 재고", valueText(value, data => pieces(data.quantity))],
      ["안전재고", valueText(value, data => pieces(data.safetyStock))],
      ["추천 발주", pieces(task.recommendedOrderQuantity ?? null) ?? "아직 알 수 없어요"],
      ["추천 근거", valueText(value, ({ recommendation: basis }) => basis && `목표 ${basis.effectiveTarget}개 − 지금 재고 ${basis.currentStock}개${basis.pendingInbound > 0 ? ` · 발주 진행 중(${basis.pendingInbound}개)` : ""}`)],
      recentSalesRow(recent),
    ]} />
  </>;
}
