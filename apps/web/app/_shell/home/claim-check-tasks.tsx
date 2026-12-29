"use client";
import { z } from "zod";
import { claimIdOf } from "./claim-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { Sentences } from "./task-text.tsx";
import { cancelDueRow, claimDueRow, claimRows, shipmentRow, supplierRows, unknown } from "./task-values.ts";
import { useCheckedRead, valueText, type CheckedRead, type Value } from "./use-checked-read.ts";

/** 취소 확인과 교환 확인 가운데 판매처나 공급처에서 직접 확인해야 하는 할 일의 상세(COPY, SERVICE_SPEC "할 일의 상세"). */
/** 발주를 보내는 중에 온 취소. 보낸 결과를 모를 때만 생긴다(R404). */
export function CancelWhileSending(props: TaskBodyProps) {
  const { task, now } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["발주를 보냈는지 확인하고 있어요.", "급하면 공급처에 받았는지 물어봐 주세요"]} /></TaskReason>
    <TaskRows rows={[...claimRows(props), ...supplierRows(task), cancelDueRow("취소 처리 기한", task, now)]} />
  </>;
}

/** 공급처가 이미 보냈다고 답한 때. 물은 적이 없으면 송장을 받은 때다. 판매처에서 읽은 송장은 공급처가 준 것이 아니고, 직접 보낸 주문은 답할 공급처가 없다. */
export function supplierReply({ detail }: DetailTask, now: number): TaskRow {
  const answer = detail?.supplierAnswer, at = (value: string | null | undefined) => value ? ` · ${whenLabel(value, now)}` : "";
  if (answer?.state === "self_ship") return false;
  if (answer?.result === "already_shipped") return ["공급처 답", `이미 보냄${at(answer.answeredAt)}`];
  // 송장을 읽지 못했으면 공급처에서 받은 것인지 판매처에서 읽은 것인지도 모른다.
  if (answer?.state === "not_asked" && detail?.shipment) return detail.shipment.source !== "marketplace" && ["공급처 답", `송장 받음${at(detail.shipment.receivedAt)}`];
  return ["공급처 답", unknown];
}
/** 이미 출고됨. 판매처에서 아직 발송 처리되지 않은 것이 확인됐을 때만 송장을 이어서 올린다고 말한다. */
export function AlreadyShipped(props: TaskBodyProps) {
  const { task, now } = props, dispatched = task.detail?.marketplaceDispatched;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["이미 보낸 주문이에요.", ...(dispatched === false ? ["판매처에서 취소를 거부하는 것을 권해요.", "거부가 확인되면 송장을 이어서 올려요"] : ["판매처에서 취소를 거부하는 것을 권해요"])]} /></TaskReason>
    <TaskRows rows={[...claimRows(props), supplierReply(task, now), shipmentRow(task), (dispatched ? claimDueRow : cancelDueRow)("취소 처리 기한", task, now)]} />
  </>;
}

/** 취소된 주문 출고. 기한이 없는 일이라 기한 줄도 없다. */
export function CanceledShipment(props: TaskBodyProps) {
  const { task } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["취소된 주문인데 물건이 나갔어요.", "반송을 처리해 주세요"]} /></TaskReason>
    <TaskRows rows={[...claimRows(props), ...supplierRows(task), shipmentRow(task)]} />
  </>;
}

const orderOfClaim = z.object({ orderItemId: z.string().min(1) });
/** 주문에서 상태와 확인한 때만 꺼낸다. 받는 사람 정보는 읽은 값에 남기지 않는다. */
export const orderSchema = z.object({ rawState: z.string().trim().min(1), stateRecognized: z.boolean().optional(), lastCheckedAt: z.iso.datetime().nullable() });
type OrderState = z.infer<typeof orderSchema>;
/** 토스쇼핑의 상태 이름이다(R436). 두 번째 판매처를 붙이기 전에 판매처를 가려야 한다. */
const stateNames = new Map(Object.entries({
  CLAIM_REQUESTED_CANCEL: "취소 요청", CLAIM_REJECTED_CANCEL: "취소 거절", CANCELED_PAYMENT: "결제 취소",
  REQUESTED_EXCHANGE: "교환 접수", ONGOING_EXCHANGE: "교환 처리 중", COMPLETED_EXCHANGE: "교환 완료", CLAIM_REJECTED_EXCHANGE: "교환 거절",
  REQUESTED_RETURN: "반품 접수", ONGOING_RETURN: "반품 처리 중", COMPLETED_RETURN: "반품 완료", CLAIM_REJECTED_RETURN: "반품 거절",
  CLAIM_COLLECTING: "수거 중", CLAIM_COLLECTED: "수거 완료", CLAIM_DELIVERING: "재배송 중",
  BEFORE_PAYMENT: "결제 대기", PAID: "결제 완료", PREPARING_PRODUCT: "상품 준비 중", DELIVERING: "배송 중", DELIVERED: "배송 완료", CONFIRMED_ORDER: "구매 확정",
}));
/** 판매처 상태. 서버가 모르는 값이거나 이름을 정하지 않은 값은 원래 값을 보이지 않고, 상태를 읽은 적이 없으면 줄이 없다. */
export const marketplaceStateRow = (order: Value<OrderState>, now: number): TaskRow => (order.status !== "ready" || order.data.lastCheckedAt !== null)
  && ["판매처 상태", valueText(order, data => `${data.stateRecognized !== false && stateNames.get(data.rawState) || "처음 보는 상태"} · ${whenLabel(data.lastCheckedAt!, now)}에 확인`)];
/** 주문의 판매처 상태. 클레임의 rawState는 클레임 줄의 상태(REQUESTED 등)라 이름표가 다르다. 클레임에 묶인 할 일은 어느 주문인지를 클레임에서 먼저 읽는다. */
function useOrderState(task: DetailTask, round: number): { order: Value<OrderState>; reads: CheckedRead<unknown>[] } {
  const known = task.target?.kind === "order_item" ? task.target.id : null, claimId = known ? null : claimIdOf(task);
  const claim = useCheckedRead(claimId ? `/v1/claims/${encodeURIComponent(claimId)}` : null, orderOfClaim, round);
  const id = known ?? (claim.value.status === "ready" ? claim.value.data.orderItemId : null);
  const read = useCheckedRead(id ? `/v1/orders/${encodeURIComponent(id)}` : null, orderSchema, round);
  const order: Value<OrderState> = id ? read.value : { status: claimId && claim.value.status === "loading" ? "loading" : "failed" };
  return { order, reads: [...claimId ? [claim] : [], { ...read, value: order }] };
}
/** 클레임 확인 필요. 교환은 재발송 상태를 둘째 줄에 적는다. */
export function ClaimCheck(props: TaskBodyProps) {
  const { task, now, round } = props, exchange = task.badgeKind === "exchange_check", replacement = exchange ? task.detail?.replacement : null;
  const { order, reads } = useOrderState(task, round);
  const supplier = task.detail?.supplier;
  const secondLine = replacement ? {
    none: null,
    stopped: ["재발송을 멈췄어요"],
    shipped: supplier === undefined ? ["재발송을 이미 보냈어요"] : ["재발송을 이미 보냈어요.", "공급처에 직접 확인해 주세요"],
    self_ship_shipped: ["재발송을 이미 보냈어요"],
    self_ship_tracking_pending: ["재발송을 아직 안 보냈으면 보내지 마세요"],
  }[replacement] : null;
  const rows = claimRows(props);
  if (replacement === "shipped") {
    // 보낸 공급처를 읽지 못했을 때는 공급처 줄만 남긴다(R484).
    if (supplier === null) rows.push(["공급처", unknown]);
    else if (supplier) rows.push(...supplierRows(task));
  }
  return <>
    <TaskReason urgent={task.urgent} icon="sales">
      <Sentences parts={[exchange ? "판매처에서 교환이 끝난 것으로 보여요." : "취소로 끝난 주문인데 판매처에서는 취소되지 않은 것으로 보여요.", "판매처에서 확인해 주세요"]} />
      {secondLine && <span className="task-value-line"><Sentences parts={secondLine} /></span>}
    </TaskReason>
    <TaskRows rows={[...rows, marketplaceStateRow(order, now), (exchange ? claimDueRow : cancelDueRow)("처리 기한", task, now)]} />
    <ReadRecheck target="order" reads={reads} />
  </>;
}
