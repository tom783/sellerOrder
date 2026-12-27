"use client";
import { z } from "zod";
import { deliveryClaimSchema, deliveryMessageSchema } from "./claim-delivery-api.ts";
import { ClaimDeliveryControls, ClaimLateResult, ClaimMessage } from "./claim-delivery-controls.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { ReadRecheck } from "./read-recheck.tsx";
import { TaskReason, TaskRows } from "./task-detail.tsx";
import { whenLabel } from "./task-format.ts";
import type { TaskBodyProps } from "./task-kinds.tsx";
import { cancelDueRow, channelRow, claimDueRow, optionRow, orderRow, supplierName, taskRow, unknown } from "./task-values.ts";
import { OutsideConnection } from "./task-notices.tsx";
import { useCheckedRead, valueText, type CheckedRead } from "./use-checked-read.ts";

/** 취소·반품·교환의 할 일 상세. 까닭은 클레임의 지금 상태와 공급처의 답으로 고르고, 정한 글이 없는 상태는 서버가 준 까닭을 보인다. */

const claimSchema = z.object({ reason: z.string() });
/** 주문에 묶인 할 일은 서버가 클레임을 따로 알려 준다. */
export const claimIdOf = ({ target, detail }: DetailTask) => (target?.kind === "claim" ? target.id : detail?.claimId) ?? null;
/** 클레임 하나를 따로 읽는다. 어느 클레임인지 모르면 확인하지 못한 것이다. */
export function useClaimRead<T>(task: DetailTask, path: string, schema: z.ZodType<T>, round: number): CheckedRead<T> {
  const id = claimIdOf(task);
  const read = useCheckedRead(id ? `/v1/claims/${encodeURIComponent(id)}${path}` : null, schema, round);
  return id ? read : { ...read, value: { status: "failed" } };
}

/** 미가입 공급처에 아직 전하지 않은 취소. 전하지 않은 채 기한이 지나도 같은 글이다(R406). 연락처와 보낼 문구는 개인정보라 홈의 할 일이 아니라 따로 읽는다. */
export function CancelUndelivered(props: TaskBodyProps) {
  const { task, productId, product, single, now, round } = props;
  const manual = useClaimRead(task, "/manual-message", deliveryMessageSchema, round);
  const claim = useClaimRead(task, "", deliveryClaimSchema, round);
  return <>
    <TaskReason urgent={task.urgent} icon="sales">공급처에 출고 중지를 요청해 주세요</TaskReason>
    <OutsideConnection task={task} />
    {/* 지금 계약의 빈 연락처는 "없음"이 아니라 아직 읽지 못하는 것이다. 없음을 알려 주는 계약이 생기면 "적어 둔 연락처 없음"을 쓴다. */}
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      ["공급처", supplierName(task)], ["연락처", valueText(manual.value, data => data.supplierContact)], cancelDueRow("취소 처리 기한", task, now)]} />
    <ReadRecheck target="contact" reads={[manual]} />
    <ClaimMessage read={manual} />
    <ClaimDeliveryControls action="manual" props={props} claimId={claimIdOf(task)} claim={claim} manual={manual} />
  </>;
}

/** 공급처가 기한까지 답하지 않은 취소(TRN-CAN-06). 기한 전에는 서버가 할 일을 주지 않으므로 화면은 기한을 보지 않는다. */
const isUnanswered = ({ detail }: DetailTask) => detail?.supplierAnswer?.state === "waiting" && detail.claimState === "판매자확인필요";
function cancelReason(task: DetailTask) {
  const { detail, reason } = task;
  const answer = detail?.supplierAnswer, state = detail?.claimState;
  if (answer?.state === "self_ship" && state === "판매자확인필요") return "출고하지 마세요 · 보냈는지 알려 주세요";
  if (isUnanswered(task)) return "공급처가 출고를 멈췄는지 아직 답하지 않았어요. 공급처에 직접 확인해 주세요";
  if (state !== "판매처처리가능") return reason;
  if (answer?.state === "self_ship") return "아직 보내지 않은 주문이에요. 판매처에서 취소를 승인할 수 있어요";
  if (answer?.state === "before_order") return "아직 발주하지 않았어요. 판매처에서 취소를 승인할 수 있어요";
  return answer?.result === "stopped" ? "공급처가 출고를 멈췄어요. 판매처에서 취소를 승인할 수 있어요" : reason;
}
/** 취소 차단. 발주하기 전이거나 직접 보내는 주문이면 물은 공급처가 없어 공급처 줄이 없다. 답하지 않은 공급처의 연락처를 주는 계약은 아직 없다. */
export function CancelBlock({ task, productId, product, single, now }: TaskBodyProps) {
  const answer = task.detail?.supplierAnswer, asked = answer?.state !== "before_order" && answer?.state !== "self_ship";
  const unanswered = isUnanswered(task), at = answer?.answeredAt ? `${whenLabel(answer.answeredAt, now)}에 ` : "";
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{cancelReason(task)}</TaskReason>
    <OutsideConnection task={task} />
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      asked && (answer?.result === "stopped" ? ["공급처 답", `${supplierName(task)} · ${at}출고 중지`] : ["공급처", supplierName(task)]),
      unanswered && ["연락처", unknown], cancelDueRow("취소 처리 기한", task, now)]} />
    {unanswered && <ClaimLateResult task={task} />}
  </>;
}

/** 공급처나 판매자가 돌아온 물건을 보고 판매처에서 처리하면 되는 반품·교환인가. 회수 안내·지연·돌려보내기는 claim-followup-tasks.tsx에 있다. */
export function isReturnReady({ relation, detail }: DetailTask) {
  // 종류를 주는 서버면 판매처에서 처리할 때만이다. 다른 종류에 확인 결과의 글이 나오면 안 된다.
  if (detail?.claimTask !== undefined && detail.claimTask !== "marketplace_processing") return false;
  if (detail?.claimState !== "판매처처리대기") return false;
  return relation === "unlinked_claim" || detail.inspection?.state === "checked" && detail.supplierAnswer?.result !== "out_of_stock";
}
function inspectionText(inspection: NonNullable<DetailTask["detail"]>["inspection"], now: number) {
  if (!inspection) return unknown;
  const { result, photoCount, checkedAt } = inspection;
  return [result === null ? unknown : result === "이상" ? "이상 있음" : "정상", photoCount === null ? "사진 확인 못 함" : photoCount === 0 ? "사진 없음" : `사진 ${photoCount}장`, checkedAt && whenLabel(checkedAt, now)].filter(Boolean).join(" · ");
}
/** 반품 확인과 교환 확인. 상품과 연결되지 않은 주문은 물을 공급처를 몰라 확인 결과가 없다. */
export function ReturnCheck({ task, productId, product, single, now, round }: TaskBodyProps) {
  const claim = useClaimRead(task, "", claimSchema, round);
  const name = task.badgeKind === "exchange_check" ? "교환" : "반품", unlinked = task.relation === "unlinked_claim";
  return <>
    <TaskReason urgent={task.urgent} icon="sales">{unlinked ? `${name} 요청이 왔어요. 판매처에서 확인하고 처리해 주세요` : `공급처가 ${name} 상품을 확인했어요. 판매처에서 처리해 주세요`}</TaskReason>
    <TaskRows rows={[single && taskRow(task), optionRow(task, productId), channelRow(task, product), orderRow(task),
      [`${name} 까닭`, valueText(claim.value, data => data.reason.trim() || null)], !unlinked && ["확인 결과", inspectionText(task.detail?.inspection, now)], claimDueRow("처리 기한", task, now)]} />
    <ReadRecheck target={name === "교환" ? "exchangeReason" : "returnReason"} reads={[claim]} />
  </>;
}
