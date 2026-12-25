"use client";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Sentences } from "./task-text.tsx";
import { channelRow, optionRow, orderRow, shipmentRow, shipmentText, shippingDueRow, supplierRows, taskRow, unknown } from "./task-values.ts";

const wrong = { format: "송장번호의 자릿수나 글자가 맞지 않아요.", carrier_mismatch: "송장번호가 고른 택배사의 번호가 아닌 것으로 보여요.", duplicate: "같은 송장번호가 다른 주문에도 있어요." };
const next = { connected_supplier: ["공급처에 다시 넣어 달라고 요청했어요.", "직접 고쳐도 돼요"], unregistered_supplier: ["공급처에 확인하고 고쳐 주세요"], seller: ["확인하고 고쳐 주세요"] };
type Duplicate = NonNullable<NonNullable<NonNullable<DetailTask["detail"]>["trackingIssue"]>["duplicates"]>[number];
/** 송장이 이미 판매처에 올라간 겹친 주문. 이 주문이 틀렸으면 그 주문을 열어 고친다. 주문을 여는 화면이 생기면 그 안내에 쓴다. */
export const uploadedDuplicates = (duplicates: Duplicate[] | null | undefined) => (duplicates ?? []).filter(order => order.uploaded === true);

/** 송장 확인. 무엇이 틀렸는지나 누가 넣었는지를 모르면 서버가 준 까닭을 보인다. */
export function TrackingCheck({ task, productId, product, single, now }: TaskBodyProps) {
  const issue = task.detail?.trackingIssue, reason = issue?.reason, sentBy = issue?.sentBy, at = task.detail?.shipment?.receivedAt;
  // 판매처 주문번호가 없는 주문(직접·SNS)은 부를 이름이 없어 적지 않는다. 모르는 것이 아니다.
  const numbered = issue?.duplicates?.filter(order => order.orderNumber !== null);
  const duplicates: TaskRow = reason === "duplicate" && (!numbered ? ["겹친 주문", unknown]
    : numbered.length > 0 && ["겹친 주문", numbered.map(order => <span key={order.orderItemId} className="task-value-line">{order.orderNumber}</span>)]);
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{reason && sentBy ? <Sentences parts={[wrong[reason], <Sentences key="next" parts={next[sentBy]} />]} /> : task.reason}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task), ...(sentBy === "seller" ? [] : supplierRows(task)),
      ["받은 송장", `${shipmentText(task)}${at ? ` · ${whenLabel(at, now)}` : ""}`], duplicates, shippingDueRow(task, now)]} />
  </>;
}
/** 송장 반영 확인. */
export function TrackingApplyCheck({ task, productId, product, single, now }: TaskBodyProps) {
  const uploadedAt = task.detail?.shipment?.uploadedAt;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences apart parts={["판매처에 송장이 올라갔는지 확인하지 못했어요.", "판매처에서 확인해 주세요"]} /></TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task), shipmentRow(task),
      ["올린 시각", uploadedAt ? whenLabel(uploadedAt, now) : unknown], shippingDueRow(task, now)]} />
  </>;
}
