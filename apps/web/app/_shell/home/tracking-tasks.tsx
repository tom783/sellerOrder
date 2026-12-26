"use client";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { OutsideConnection } from "./task-notices.tsx";
import { Sentences } from "./task-text.tsx";
import { channelRow, optionRow, orderRow, shipmentRow, shipmentText, shippingDueRow, supplierRows, taskRow, unknown } from "./task-values.ts";

const wrong = { format: "송장번호의 자릿수나 글자가 맞지 않아요.", carrier_mismatch: "송장번호가 고른 택배사의 번호가 아닌 것으로 보여요.", duplicate: "같은 송장번호가 다른 주문에도 있어요." };
const next = { connected_supplier: ["공급처에 다시 넣어 달라고 요청했어요.", "직접 고쳐도 돼요"], unregistered_supplier: ["공급처에 확인하고 고쳐 주세요"], seller: ["확인하고 고쳐 주세요"] };
/** 송장 확인. 무엇이 틀렸는지나 누가 넣었는지를 모르면 서버가 준 까닭을 보인다. */
export function TrackingCheck({ task, productId, product, single, now }: TaskBodyProps) {
  const issue = task.detail?.trackingIssue, reason = issue?.reason, sentBy = issue?.sentBy, at = task.detail?.shipment?.receivedAt;
  // 판매처 주문번호가 없는 주문(직접·SNS)은 부를 이름이 없어 적지 않는다. 모르는 것이 아니다.
  const numbered = issue?.duplicates?.filter(order => order.orderNumber !== null);
  // 판매처에 이미 올라간 주문의 송장이 틀렸을 수도 있다(R426). 주문을 여는 화면이 생기면 번호를 링크로 바꾸고 COPY의 글을 쓴다.
  const duplicates: TaskRow = reason === "duplicate" && (!numbered ? ["겹친 주문", unknown]
    : numbered.length > 0 && ["겹친 주문", numbered.map(order => <span key={order.orderItemId} className="task-value-line">{order.orderNumber}{order.uploaded && <>{" "}<span className="task-value-note">이 주문의 송장이 틀렸을 수도 있어요</span></>}</span>)]);
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{reason && sentBy ? <Sentences parts={[wrong[reason], <Sentences key="next" parts={next[sentBy]} />]} /> : task.reason}</TaskReason>
    <OutsideConnection task={task} />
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
