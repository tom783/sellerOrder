"use client";
import { z } from "zod";
import type { DetailTask } from "./product-tasks.ts";
import { useCheckedRead, type CheckedRead } from "./use-checked-read.ts";

const stock = z.number().int().safe();
const inventorySchema = z.object({ quantity: stock.nullable(), safetyStock: stock.nullable(), targetStock: stock.nullable().optional(),
  recommendation: z.object({ quantity: stock, currentStock: stock, effectiveTarget: stock, pendingInbound: stock }).nullable(),
  /** 재고 관리를 끄기 전의 재고. 다시 켠 뒤 수량을 확인하기 전에만 온다. */
  previousQuantity: stock.optional() });
export type Inventory = z.infer<typeof inventorySchema>;
export const pieces = (value: number | null | undefined) => value === null || value === undefined ? null : `${value}개`;

/** 할 일이 걸린 판매 옵션의 재고. 옵션을 모르면 확인하지 못한 것이다. */
export function useInventory(task: DetailTask, productId: string | null, round: number): CheckedRead<Inventory> {
  const optionId = task.products.find(value => value.productId === productId)?.salesOptionId;
  const read = useCheckedRead(optionId ? `/v1/sales-options/${encodeURIComponent(optionId)}/inventory` : null, inventorySchema, round);
  return optionId ? read : { ...read, value: { status: "failed" } };
}
