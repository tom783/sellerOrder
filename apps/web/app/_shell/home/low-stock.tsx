"use client";
import { ReadRecheck } from "./read-recheck.tsx";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { recentSalesRow, severalOptionsRow } from "./task-values.ts";
import { valueText, type Value } from "./use-checked-read.ts";
import { pieces, useInventory, type Inventory } from "./use-inventory.ts";

const basisText = ({ recommendation: basis }: Inventory) => basis && `목표 ${basis.effectiveTarget}개 − 지금 재고 ${basis.currentStock}개${basis.pendingInbound > 0 ? ` · 발주 진행 중(${basis.pendingInbound}개)` : ""}`;
/** 안전재고 부족. "재고 확인하기"는 판매 옵션의 재고 화면이 생기면 Actions로 더한다. */
export function LowStock({ task, productId, product, recent, round }: TaskBodyProps) {
  const read = useInventory(task, productId, round), { value } = read;
  return <>
    <TaskReason urgent={task.urgent} icon="inventory">재고가 안전재고보다 적어요</TaskReason>
    <TaskRows rows={[
      severalOptionsRow(task, productId, product),
      ["지금 재고", valueText(value, data => pieces(data.quantity))],
      ["안전재고", valueText(value, data => pieces(data.safetyStock))],
      ["추천 발주", pieces(task.recommendedOrderQuantity ?? null) ?? "아직 알 수 없어요"],
      ["추천 근거", valueText(value, basisText)],
      recentSalesRow(recent),
    ]} />
    <ReadRecheck target="stock" reads={[read]} />
  </>;
}

/** 품절의 추천 발주. 할 일에는 추천 수량이 없어 재고에서 읽는다. 추천이 0이면 넣어 둔 발주가 있거나 정한 목표가 없는 것이다(R360). */
function recommendText({ recommendation: basis }: Inventory) {
  if (!basis) return "아직 알 수 없어요";
  if (basis.quantity > 0) return pieces(basis.quantity);
  return basis.pendingInbound > 0 ? `발주 진행 중(${basis.pendingInbound}개)` : "목표 재고를 정하면 추천 수량을 알려 드려요";
}
/** 재고 품절의 줄. 안전재고는 정하지 않아도 품절이 된다. 읽었는데 정한 값이 없으면 모르는 것이 아니라 줄이 없고, 목표도 없으면 추천도 없다(TRN-STOCK-28). */
export function soldOutStockRows(value: Value<Inventory>, recent: TaskBodyProps["recent"]): TaskRow[] {
  const data = value.status === "ready" ? value.data : null, noSafety = data?.safetyStock === null, noTarget = noSafety && !data?.recommendation && data?.targetStock == null;
  return [["지금 재고", valueText(value, inventory => pieces(inventory.quantity))], !noSafety && ["안전재고", valueText(value, inventory => pieces(inventory.safetyStock))],
    !noTarget && ["추천 발주", valueText(value, recommendText)], !noTarget && ["추천 근거", valueText(value, basisText)], recentSalesRow(recent)];
}
