import { finiteDate, type BadgeKind, type Claim, type Run, type SupplierAnswer, type TaskValues } from "./home-task-facts.ts";

/**
 * 클레임 할 일의 종류, 공급처의 답, 교환 재발송의 상태(API.md §21, DB.md §30.3).
 * 같은 상태에 여러 할 일이 들어서 마지막 전이로 가른다. 전이를 모르면 짐작하지 않고 null이다.
 */

export type ClaimTask = NonNullable<TaskValues["claimTask"]>;
/** 그 클레임이나 이행을 지금 상태로 만든 마지막 전이. */
export type LastEvent = { transition: string; at: Date | null };
/** 그 이행의 공급처. self는 그 발주를 전한 길이 직접 출고인 것이고 id가 null이면 모르는 것이다. */
export type RunSupplier = { self: boolean; id: string | null };

const returnTasks: Record<string, ClaimTask> = { "TRN-RET-04": "collection_delayed", "TRN-RET-03": "marketplace_processing", "TRN-RET-08": "marketplace_processing",
  "TRN-RET-19": "marketplace_processing", "TRN-RET-20": "marketplace_processing", "TRN-RET-27": "marketplace_processing" };
/** 연결되지 않은 주문의 클레임이 받을 수 있는 종류. 물어볼 공급처가 없다(R376). */
const unlinkedTasks = new Set<ClaimTask>(["cancel_before_shipping", "already_shipped", "canceled_shipment", "claim_check", "marketplace_processing"]);

type ClaimFacts = { claim: Claim; badge: BadgeKind | null; run: Run | undefined; sending: boolean; canceled: boolean; shipped: boolean | null; last: LastEvent | undefined; unlinked: boolean };
export function claimTask(facts: ClaimFacts): ClaimTask | null {
  const task = facts.badge === null ? null : facts.claim.kind === "cancel" ? cancelTask(facts) : returnTask(facts);
  return task && facts.unlinked && !unlinkedTasks.has(task) ? null : task;
}
function cancelTask({ claim, badge, sending, canceled, shipped }: ClaimFacts): ClaimTask | null {
  if (badge === "cancel_block") return "cancel_before_shipping";
  // 판매처에서 이미 취소가 끝났으면 거부할 수 없어 반송을 처리하는 일이다(TRN-CAN-22).
  if (claim.cancel_state === "출고됨") return canceled ? "canceled_shipment" : "already_shipped";
  if (sending) return shipped === true ? null : "cancel_while_sending";
  return "claim_check";
}
function returnTask({ claim, last }: ClaimFacts): ClaimTask | null {
  if (claim.return_state === "판매자회수안내대기") return "collection_notice";
  if (claim.return_state === "판매처처리대기") return last ? returnTasks[last.transition] ?? null : null;
  // 재발송을 기다리는 교환에 다른 결과가 온 것이다. 받은 파일을 전했는지 묻는 중(TRN-RET-26)은 이 할 일이 아니다.
  return claim.return_state === "재발송대기" && claim.kind === "exchange" && last?.transition !== "TRN-RET-26" ? "claim_check" : null;
}

const answered = (result: NonNullable<SupplierAnswer["result"]>, at: Date | null): SupplierAnswer => ({ state: "answered", result, answeredAt: finiteDate(at) });
const only = (state: Exclude<SupplierAnswer["state"], "answered">): SupplierAnswer => ({ state, result: null, answeredAt: null });
export const selfShip = only("self_ship");
/** 품절이라고 답한 주문. 직접 출고면 판매자가 스스로 정한 것이다. */
export const soldOutAnswer = (supplier: RunSupplier, at: Date | null) => supplier.self ? selfShip : answered("out_of_stock", at);

const stopped = new Set(["TRN-CAN-04", "TRN-CAN-07", "TRN-CAN-25"]), shippedAnswers = new Set(["TRN-CAN-05", "TRN-CAN-08", "TRN-CAN-26", "TRN-CAN-41"]);
const awaiting: Record<string, SupplierAnswer> = { "TRN-CAN-06": only("waiting"), "TRN-CAN-47": only("waiting"), "TRN-CAN-27": only("needs_delivery"), "TRN-CAN-28": selfShip };
type AnswerFacts = { task: ClaimTask | null; claim: Claim; last: LastEvent | undefined; supplier: RunSupplier; replacement: boolean; unlinked: boolean; repliedAt: Date | null; soldOutAt: Date | null };
/** 취소에 공급처가 준 답. 반품과 교환에는 답이 없다. */
export function cancelAnswer({ task, claim, last, supplier, replacement, unlinked, repliedAt, soldOutAt }: AnswerFacts): SupplierAnswer | null {
  if (task === "already_shipped") {
    // 송장을 받은 뒤에 온 취소는 아무에게도 묻지 않는다(TRN-CAN-42). 연결되지 않은 주문은 물을 공급처가 없다.
    if (unlinked || last?.transition === "TRN-CAN-42") return only("not_asked");
    if (supplier.self) return selfShip;
    return last && shippedAnswers.has(last.transition) ? answered("already_shipped", repliedAt ?? last.at) : null;
  }
  if (task !== "cancel_before_shipping") return null;
  if (unlinked) return claim.cancel_state === "판매처처리가능" ? only("before_order") : null;
  if (supplier.self) return selfShip;
  if (claim.cancel_state === "판매자전달대기") return only("needs_delivery");
  if (!last) return null;
  if (claim.cancel_state === "판매자확인필요") return awaiting[last.transition] ?? null;
  if (last.transition === "TRN-CAN-39") return answered("out_of_stock", soldOutAt ?? last.at);
  // before_order는 화면이 승인을 권하는 근거다. 원 상품이 고객에게 있을 수 있는 교환 재발송에는 말하지 않는다(R444).
  if (last.transition === "TRN-CAN-02") return replacement ? null : only("before_order");
  return stopped.has(last.transition) ? answered("stopped", repliedAt ?? last.at) : null;
}

const notSent = new Set(["신규", "매칭필요", "발주대기"]);
// 재발송은 송장반영중·반영확인필요를 거치지 않지만, 읽으면 송장을 넣은 상태로 본다(API.md §23).
const trackingEntered = new Set(["송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료"]);
/** 교환 재발송의 상태(DB.md §30.3). 보류는 그 교환이 승인 뒤 다르게 끝났을 때만 우리가 멈춘 것이고, 그 밖의 보류는 까닭을 모른다. */
export function replacementState(run: Run | undefined, { hasReplacement, sending, otherOutcome, selfShip }: {
  hasReplacement: boolean; sending: boolean; otherOutcome: boolean; selfShip: boolean;
}): TaskValues["replacement"] {
  if (!hasReplacement) return "none";
  if (!run || sending) return null;
  if (run.state === "발주보류") return otherOutcome ? "stopped" : null;
  if (notSent.has(run.state)) return "none";
  if (run.state === "공급사확인") return selfShip ? "self_ship_tracking_pending" : "shipped";
  if (trackingEntered.has(run.state)) return selfShip ? "self_ship_shipped" : "shipped";
  return !selfShip && run.state === "발주전송됨" ? "shipped" : null;
}

/** 기한을 모르면 급하지 않은 종류와, 생길 때부터 급한 종류(API.md §21). */
const calmWithoutDue = new Set(["cancel_while_sending", "already_shipped", "claim_check", "collection_notice"]);

export function claimTaskUrgency(kind: string | null, dueAt: Date | null, states: readonly (string | undefined)[], urgent: boolean) {
  if (kind === "canceled_shipment" || kind === "collection_delayed" && !states.includes("담당중") && !states.every(state => state === "미룸")) return true;
  return dueAt === null && kind !== null && calmWithoutDue.has(kind) ? false : urgent;
}
