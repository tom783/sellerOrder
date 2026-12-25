"use client";
import { z } from "zod";
import { useClaimRead } from "./claim-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Sentences } from "./task-text.tsx";
import { cancelDueRow, channelRow, claimDueRow, optionRow, orderRow, shipmentRow, supplierRows, taskRow, unknown } from "./task-values.ts";
import { valueText, type Value } from "./use-checked-read.ts";

/** 취소 확인과 교환 확인 가운데 판매처나 공급처에서 직접 확인해야 하는 할 일의 상세(COPY, SERVICE_SPEC "할 일의 상세"). */
const firstRows = ({ task, productId, product, single }: TaskBodyProps): TaskRow[] => [single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task)];

/** 발주를 보내는 중에 온 취소. 보낸 결과를 모를 때만 생긴다(R404). */
export function CancelWhileSending(props: TaskBodyProps) {
  const { task, now } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["발주를 보냈는지 확인하고 있어요.", "급하면 공급처에 받았는지 물어봐 주세요"]} /></TaskReason>
    <TaskRows rows={[...firstRows(props), ...supplierRows(task), cancelDueRow("취소 처리 기한", task, now)]} />
  </>;
}

/** 공급처가 이미 보냈다고 답한 때. 물은 적이 없으면 송장을 받은 때다. 판매처에서 읽은 송장은 공급처가 준 것이 아니고, 직접 보낸 주문은 답할 공급처가 없다. */
export function supplierReply({ detail }: DetailTask, now: number): TaskRow {
  const answer = detail?.supplierAnswer, at = (value: string | null | undefined) => value ? ` · ${whenLabel(value, now)}` : "";
  if (answer?.state === "self_ship") return false;
  if (answer?.result === "already_shipped") return ["공급처 답", `이미 보냄${at(answer.answeredAt)}`];
  if (answer?.state === "not_asked") return detail?.shipment?.source !== "marketplace" && ["공급처 답", `송장 받음${at(detail?.shipment?.receivedAt)}`];
  return ["공급처 답", unknown];
}
/** 이미 출고됨. 판매처에서 아직 발송 처리되지 않은 것이 확인됐을 때만 송장을 이어서 올린다고 말한다. */
export function AlreadyShipped(props: TaskBodyProps) {
  const { task, now } = props, dispatched = task.detail?.marketplaceDispatched;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["이미 보낸 주문이에요.", ...(dispatched === false ? ["판매처에서 취소를 거부하는 것을 권해요.", "거부가 확인되면 송장을 이어서 올려요"] : ["판매처에서 취소를 거부하는 것을 권해요"])]} /></TaskReason>
    <TaskRows rows={[...firstRows(props), supplierReply(task, now), shipmentRow(task), (dispatched ? claimDueRow : cancelDueRow)("취소 처리 기한", task, now)]} />
  </>;
}

/** 취소된 주문 출고. 기한이 없는 일이라 기한 줄도 없다. */
export function CanceledShipment(props: TaskBodyProps) {
  const { task } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["취소된 주문인데 물건이 나갔어요.", "반송을 처리해 주세요"]} /></TaskReason>
    <TaskRows rows={[...firstRows(props), ...supplierRows(task), shipmentRow(task)]} />
  </>;
}

const claimSchema = z.object({ rawState: z.string().trim().min(1).nullable(), observedAt: z.iso.datetime() });
/** 토스쇼핑의 상태 이름이다(R436). 지금 계약은 클레임의 판매처를 주지 않는다. 두 번째 판매처를 붙이기 전에 판매처를 가려야 한다. */
const stateNames = new Map(Object.entries({
  CLAIM_REQUESTED_CANCEL: "취소 요청", CLAIM_REJECTED_CANCEL: "취소 거절", CANCELED_PAYMENT: "결제 취소",
  REQUESTED_EXCHANGE: "교환 접수", ONGOING_EXCHANGE: "교환 처리 중", COMPLETED_EXCHANGE: "교환 완료", CLAIM_REJECTED_EXCHANGE: "교환 거절",
  REQUESTED_RETURN: "반품 접수", ONGOING_RETURN: "반품 처리 중", COMPLETED_RETURN: "반품 완료", CLAIM_REJECTED_RETURN: "반품 거절",
  CLAIM_COLLECTING: "수거 중", CLAIM_COLLECTED: "수거 완료", CLAIM_DELIVERING: "재배송 중",
  BEFORE_PAYMENT: "결제 대기", PAID: "결제 완료", PREPARING_PRODUCT: "상품 준비 중", DELIVERING: "배송 중", DELIVERED: "배송 완료", CONFIRMED_ORDER: "구매 확정",
}));
/** 판매처 상태. 이름을 정하지 않은 값은 원래 값을 보이지 않고, 상태를 읽은 적이 없으면 줄이 없다. */
export const marketplaceStateRow = (claim: Value<z.infer<typeof claimSchema>>, now: number): TaskRow => (claim.status !== "ready" || claim.data.rawState !== null)
  && ["판매처 상태", valueText(claim, data => `${stateNames.get(data.rawState!) ?? "처음 보는 상태"} · ${whenLabel(data.observedAt, now)}에 확인`)];
/** 클레임 확인 필요. 교환은 재발송을 이미 보냈을 때 공급처에도 확인하게 한다. 재발송을 보내기 전의 글은 T277-257의 다음 PR이 만든다. */
export function ClaimCheck(props: TaskBodyProps) {
  const { task, now, round } = props, exchange = task.badgeKind === "exchange_check", shipped = task.detail?.replacement === "shipped";
  const claim = useClaimRead(task, "", claimSchema, round);
  return <>
    <TaskReason urgent={task.urgent} icon="sales">
      <Sentences parts={[exchange ? "판매처에서 교환이 끝난 것으로 보여요." : "취소로 끝난 주문인데 판매처에서는 취소되지 않은 것으로 보여요.", "판매처에서 확인해 주세요"]} />
      {exchange && shipped && <span className="task-value-line"><Sentences parts={["재발송을 이미 보냈어요.", "공급처에 직접 확인해 주세요"]} /></span>}
    </TaskReason>
    <TaskRows rows={[...firstRows(props), ...(exchange && shipped ? supplierRows(task) : []),
      marketplaceStateRow(claim, now), (exchange ? claimDueRow : cancelDueRow)("처리 기한", task, now)]} />
  </>;
}
