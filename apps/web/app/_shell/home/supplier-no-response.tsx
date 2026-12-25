"use client";
import { z } from "zod";
import { count } from "../api.ts";
import { AffectedProducts } from "./affected-products.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { supplierName, taskRow, unknown } from "./task-values.ts";
import { useCheckedRead, valueText, type Value } from "./use-checked-read.ts";

const batchSchema = z.object({ deliveredAt: z.iso.datetime().nullable(), includedCount: count, confirmationDueAt: z.iso.datetime().nullable() });

/** 여러 상품에 걸친 한 건의 제목. 목록 줄과 같은 "{대표 상품} 외 n개"다. */
export function sharedTitle({ products }: DetailTask) {
  const others = new Set(products.map(product => product.productId)).size - 1;
  return `${products[0]!.productName}${others > 0 ? ` 외 ${others}개` : ""}`;
}
/** 공급처 응답 없음. 발주서 하나가 한 건이라 걸린 상품을 아래에 한 줄씩 둔다. 연락처를 주는 계약이 아직 없다. */
export function SupplierNoResponse({ task, single, now, round }: TaskBodyProps) {
  const id = task.target?.kind === "batch" ? task.target.id : null;
  const read = useCheckedRead(id ? `/v1/batches/${encodeURIComponent(id)}` : null, batchSchema, round).value;
  const batch: typeof read = id ? read : { status: "failed" } satisfies Value<never>;
  return <>
    <TaskReason urgent={task.urgent} icon="sales">공급처가 발주를 아직 확인하지 않았어요</TaskReason>
    <TaskRows rows={[single && taskRow(task), ["공급처", supplierName(task)],
      ["보낸 시각", valueText(batch, data => `${data.deliveredAt ? whenLabel(data.deliveredAt, now) : unknown} · 주문 ${data.includedCount.toLocaleString("ko-KR")}건`)],
      ["답을 기다린 시각", valueText(batch, data => data.confirmationDueAt && `${whenLabel(data.confirmationDueAt, now)}까지`)], ["연락처", unknown]]} />
    <AffectedProducts products={task.products} />
  </>;
}
