"use client";
import type { ReactNode } from "react";
import { z } from "zod";
import { deliveryClaimSchema, deliveryMessageSchema } from "./claim-delivery-api.ts";
import { ClaimDeliveryControls, ClaimMessage } from "./claim-delivery-controls.tsx";
import { claimDeliveryCopy as copy } from "./claim-delivery-copy.ts";
import { claimIdOf, useClaimRead } from "./claim-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { TaskNotices, TaskReason, TaskRows, type TaskRow } from "./task-detail.tsx";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { OutsideConnection, priorReturnText } from "./task-notices.tsx";
import { Sentences } from "./task-text.tsx";
import { claimDueRow, claimRows, shippingDueRow, supplierRows, unknown } from "./task-values.ts";
import { useCheckedRead, valueText, type Value } from "./use-checked-read.ts";

/** 공급처에 직접 알리거나 물건을 돌려보내야 하는 클레임의 상세(COPY, API.md §23). 보낼 문구와 버튼은 그 기능을 맡은 작업이 더한다. */
const claimName = (task: DetailTask) => task.badgeKind === "exchange_check" ? "교환" : "반품";

/** 다시 보내 달라고 알리기. 출고를 멈춘 뒤 취소가 철회되거나 거부됐다. */
export function ResumeNotice(props: TaskBodyProps) {
  const { task, now, round } = props;
  const manual = useClaimRead(task, "/manual-message", deliveryMessageSchema, round);
  const claim = useClaimRead(task, "", deliveryClaimSchema, round);
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={["취소가 없어졌어요.", "공급처에 다시 보내 달라고 알려 주세요"]} /></TaskReason>
    <OutsideConnection task={task} />
    <TaskRows rows={[...claimRows(props), ...supplierRows(task, manual.value.status === "ready" ? manual.value.data.supplierContact ?? unknown : unknown), shippingDueRow(task, now)]} />
    <ReadRecheck target="contact" reads={[manual]} />
    <ClaimMessage read={manual} />
    <ClaimDeliveryControls action="resume" props={props} claimId={claimIdOf(task)} claim={claim} manual={manual} />
  </>;
}

const collectionSchema = z.object({ collectionTracking: z.object({ carrierCode: z.string().min(1), trackingNumber: z.string().min(1) }).nullable() });
const collectionDeliverySchema = deliveryClaimSchema.extend(collectionSchema.shape);
/** 회수 송장. 읽었는데 아직 없으면 줄이 없고, 읽지 못했으면 모른다고 적는다. */
export const collectionRow = (claim: Value<z.infer<typeof collectionSchema>>): TaskRow => (claim.status !== "ready" || claim.data.collectionTracking !== null)
  && ["회수 송장", valueText(claim, ({ collectionTracking }) => `${collectionTracking!.carrierCode} ${collectionTracking!.trackingNumber}`)];
/** 회수 안내와 회수 지연. 줄은 같고 까닭만 다르다. */
function Collection({ props, parts, note, children, tracking, contact }: {
  props: TaskBodyProps; parts: string[]; note?: ReactNode; children?: ReactNode;
  tracking: ReturnType<typeof collectionRow>; contact?: string;
}) {
  const { task, now } = props;
  return <>
    <TaskReason urgent={task.urgent} icon="sales"><Sentences parts={parts} /></TaskReason>
    {note}
    <TaskRows rows={[...claimRows(props), ...supplierRows(task, contact), tracking, claimDueRow("처리 기한", task, now)]} />
    <TaskNotices texts={[priorReturnText(task)]} />
    {children}
  </>;
}
export function CollectionNotice(props: TaskBodyProps) {
  const { task, round } = props;
  const manual = useClaimRead(task, "/manual-message", deliveryMessageSchema, round);
  const claim = useClaimRead(task, "", collectionDeliverySchema, round);
  return <Collection props={props} parts={[`${claimName(task)} 요청이 왔어요.`, "공급처에 회수를 안내해 주세요"]} note={<OutsideConnection task={task} />}
    tracking={collectionRow(claim.value)} contact={manual.value.status === "ready" ? manual.value.data.supplierContact ?? unknown : unknown}>
    <ReadRecheck target="contact" reads={[manual]} />
    <ClaimMessage read={manual} />
    <ClaimDeliveryControls action="manual" props={props} claimId={claimIdOf(task)} claim={claim} manual={manual} />
  </Collection>;
}
export function CollectionDelayed(props: TaskBodyProps) {
  const claim = useClaimRead(props.task, "", collectionSchema, props.round);
  return <Collection props={props} parts={["회수가 늦어지고 있어요.", "판매처에서 처리 기한을 확인해 주세요"]} tracking={collectionRow(claim.value)}>
    <ReadRecheck target="collection" reads={[claim]} />
  </Collection>;
}

const endedBy = new Map([["고객철회됨", "고객이 철회했어요."], ["거부완료", "판매처에서 거부됐어요."]]);
/** 받는 사람 정보 가운데 가져오지 않았는지만 꺼내고 이름과 주소는 읽지 않는다. */
const recipientSchema = z.object({ recipient: z.object({ masked: z.boolean(), notCollected: z.boolean().optional() }) });
/** 돌려보내기. 공급처가 없으면 판매자가 직접 받은 물건이다. 철회인지 거부인지 모르면 서버가 준 까닭을 보인다. */
export function SendBack(props: TaskBodyProps) {
  const { task, round } = props, { detail } = task, first = endedBy.get(detail?.claimState ?? ""), masked = detail?.recipientMasked === true;
  const claim = useClaimRead(task, "", deliveryClaimSchema, round);
  // 가렸으면 가져온 주문이라 더 읽을 것이 없다.
  const id = masked ? null : task.target?.kind === "order_item" ? task.target.id : claim.value.status === "ready" ? claim.value.data.orderItemId : null;
  const recipient = useCheckedRead(id ? `/v1/orders/${encodeURIComponent(id)}` : null, recipientSchema, round);
  const known = recipient.value.status === "ready" ? recipient.value.data.recipient : null;
  const reason = known?.notCollected ? "이미 발송된 주문이라 받는 사람 정보를 가져오지 않았어요" : (masked || known?.masked) && "받는 사람 정보를 가렸어요";
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{first ? <Sentences parts={[first, detail?.supplier === undefined ? "받은 물건을 고객에게 돌려보내 주세요" : "공급처에 있는 물건을 고객에게 돌려보내 주세요"]} /> : task.reason}</TaskReason>
    <TaskRows rows={[...claimRows(props), ...supplierRows(task), Boolean(id) && recipient.value.status === "failed" && [copy.recipient, "확인 못 함"]]} />
    <ReadRecheck target="recipient" reads={[recipient]} retryMissing />
    <ClaimDeliveryControls action="back" props={props} claimId={claimIdOf(task)} claim={claim}
      notice={reason && `${reason}. 주소는 판매처에서 확인해 주세요`} />
  </>;
}
