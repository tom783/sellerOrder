"use client";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Changed, Sentences } from "./task-text.tsx";
import { channelRow, optionRow, taskRow, waitingRows } from "./task-values.ts";

const firstSentence = { renamed: "판매처에서 상품 이름이나 옵션이 바뀌었어요.", first_seen: "처음 보는 상품 이름으로 팔렸어요.", sales_stopped: "판매처에서 판매를 멈춘 상품이에요." };
export const isProductRemoved = ({ detail }: DetailTask) => detail?.connectionCheck?.reason === "product_removed";
/** 연결 확인. 까닭을 모르면 서버가 준 글을 보인다. */
export function ConnectionCheck({ task, productId, product, single, now }: TaskBodyProps) {
  const check = task.detail?.connectionCheck, reason = check?.reason, previous = check?.previousProduct;
  const changed = (label: string, value: NonNullable<typeof check>["productName"]): TaskRow => !!value?.now.trim() && [label, <Changed key={label} {...value} />];
  return <>
    <TaskReason urgent={task.urgent} icon="products">{!reason ? task.reason
      : reason === "product_removed" ? <Sentences parts={["연결된 내 상품이 삭제됐어요.", "다른 상품에 연결해 주세요"]} />
        : <Sentences apart parts={[firstSentence[reason], "연결이 맞는지 확인해 주세요"]} />}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product),
      changed("판매처 상품명", check?.productName), task.relation !== "unlinked_sale" && changed("판매처 옵션", check?.optionName),
      !!previous && ["연결됐던 상품", [previous.productName, previous.optionName].filter(Boolean).join(" · ")], ...waitingRows(task, now)]} />
  </>;
}
