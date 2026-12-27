"use client";
import { ReadRecheck } from "./read-recheck.tsx";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Sentences } from "./task-text.tsx";
import { severalOptionsRow } from "./task-values.ts";
import { valueText } from "./use-checked-read.ts";
import { pieces, useInventory } from "./use-inventory.ts";

/** 재고 확인. 끄기 전 재고가 0보다 작았으면 그대로라고 할 수 없어 센 수량을 넣게 한다. */
export function StockCheck({ task, productId, product, round }: TaskBodyProps) {
  const read = useInventory(task, productId, round), { value } = read, before = value.status === "ready" ? value.data.previousQuantity : undefined;
  return <>
    <TaskReason urgent={task.urgent} icon="inventory"><Sentences parts={before !== undefined && before < 0 ? ["재고가 맞지 않은 채로 꺼 두었어요.", "지금 수량을 세어 넣어 주세요"]
      : ["꺼 둔 동안 바뀐 수량이 있을 수 있어요.", "지금 수량을 확인해 주세요"]} /></TaskReason>
    <TaskRows rows={[severalOptionsRow(task, productId, product), ["끄기 전 재고", valueText(value, data => pieces(data.previousQuantity))]]} />
    <ReadRecheck target="stock" reads={[read]} />
  </>;
}
/** 재고 불일치. 수량을 읽지 못했으면 수량이 든 글을 쓸 수 없어 서버가 준 까닭을 보인다. */
export function StockDiscrepancy({ task, productId, product, round }: TaskBodyProps) {
  const read = useInventory(task, productId, round), { value } = read, quantity = value.status === "ready" ? value.data.quantity : null;
  return <>
    <TaskReason urgent={task.urgent} icon="inventory">{quantity === null ? task.reason
      : <Sentences apart parts={[`재고가 ${quantity}개로 맞지 않아요.`, "빠뜨린 입고를 넣거나 지금 수량을 세어 넣어 주세요"]} />}</TaskReason>
    <TaskRows rows={[severalOptionsRow(task, productId, product), ["지금 재고", valueText(value, data => pieces(data.quantity))]]} />
    <ReadRecheck target="stock" reads={[read]} />
  </>;
}
