import { sql } from "kysely";
import { z } from "zod";
import { ApiError, problemResponse } from "./problem.ts";
import { StateChanges } from "./state-changes.ts";
import type { CommandReference } from "./commands.ts";
import type { TenantContext } from "./transaction.ts";

/** The decision these transitions follow (SERVICE_SPEC T277-168, R416~R421). */
const policyRevision = "T277-168";
const changes = new StateChanges();

type ClaimKind = "cancel" | "return" | "exchange";
export type FollowupKind = "shipment_resume_notice" | "send_back_to_customer";

interface ClaimFacts {
  id: string; order_item_id: string; version: string;
  cancel_state: string | null; return_state: string | null; last_transition: string | null;
}

/** An id that cannot name a stored claim is simply absent. */
export function claimTarget(claimId: string): string {
  if (!z.uuid().safeParse(claimId).success) throw new ApiError("NOT_FOUND");
  return claimId.toLowerCase();
}

/**
 * Runs before the receipt is written, so the order item is the first row this transaction locks (DB.md 23.13, 30.11).
 * A request that moves the fulfillment locks the same row first; without this the two deadlock (40P01).
 */
export async function lockClaim(context: TenantContext, claimId: string): Promise<void> {
  const claim = await context.tx.selectFrom("claims").select("order_item_id")
    .where("seller_id", "=", context.sellerId).where("id", "=", claimId).executeTakeFirst();
  if (!claim) throw new ApiError("NOT_FOUND");
  await sql`select so_lock_mutation_roots(ARRAY['order_items'], ARRAY[${claim.order_item_id}::uuid])`.execute(context.tx);
}

/**
 * The last transition is the one that made the current version, never the latest occurred_at.
 * It is read after the claim is locked: one statement that waits for the lock would keep looking for events as of before the wait.
 */
async function claimFacts(context: TenantContext, claimId: string): Promise<ClaimFacts> {
  const claim = await context.tx.selectFrom("claims").select(["id", "order_item_id", "version", "cancel_state", "return_state"])
    .where("seller_id", "=", context.sellerId).where("id", "=", claimId).forUpdate().executeTakeFirst();
  if (!claim) throw new ApiError("NOT_FOUND");
  const last = await context.tx.selectFrom("state_events").select("transition_id")
    .where("seller_id", "=", context.sellerId).where("claim_id", "=", claimId).where("aggregate_version", "=", claim.version).executeTakeFirst();
  return { ...claim, last_transition: last?.transition_id ?? null };
}

type DeliveryTransition = "TRN-CAN-24" | "TRN-CAN-47" | "TRN-RET-18";
/** When the seller can mark a notice as delivered, and so when the notice itself is given. */
export function deliveryTransition(claim: Pick<ClaimFacts, "cancel_state" | "return_state" | "last_transition">): DeliveryTransition | null {
  if (claim.cancel_state === "판매자전달대기") return "TRN-CAN-24";
  if (claim.return_state === "판매자회수안내대기") return "TRN-RET-18";
  // 06 was already delivered, 47 was already pressed late, 28 ships from the seller.
  if (claim.cancel_state === "판매자확인필요" && claim.last_transition === "TRN-CAN-27") return "TRN-CAN-47";
  return null;
}

function notEligible(claim: Pick<ClaimFacts, "cancel_state" | "return_state">): ApiError {
  return new ApiError("INVALID_TRANSITION", claim.cancel_state !== null
    ? { currentState: claim.cancel_state, currentStateDomain: "cancel" }
    : { currentState: claim.return_state!, currentStateDomain: "return" });
}

function requireRevision(claim: ClaimFacts, expected: string): void {
  if (claim.version !== expected) throw new ApiError("VERSION_CONFLICT", { currentRevision: Number(claim.version) });
}

/** A serialization failure means someone else's change won; the client re-reads and decides again. */
export function manualDeliveryError(error: unknown, traceId: string): Response {
  const conflict = !(error instanceof ApiError) && error !== null && typeof error === "object" && "code" in error && error.code === "40001";
  return problemResponse(conflict ? new ApiError("VERSION_CONFLICT") : error, traceId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Notices to copy (COPY.md "위의 보낼 문구", "위의 복사할 문구")

export interface NoticeFacts {
  businessName: string | null; orderNumber: string;
  /** 판매처 주문 수량. 문구에는 noticeQuantity가 정한 수를 적는다. */
  quantity: number;
  /** 그 주문이 따르는 상품 연결의 수량 배수. 연결 규칙이 없으면 null이다. */
  quantityMultiplier: number | null;
  /** 판매자가 정한 우리 이름. 상품 연결이 없는 주문이면 둘 다 null이다. */
  productName: string | null; optionName: string | null;
  /** 판매처 상품명. 상품 연결이 없을 때만 쓴다. */
  marketplaceProductName: string;
  /** 이 문구를 받는 공급처의 품목명. 적어 두지 않았으면 null이다. */
  supplierItemName: string | null;
}

/** R457: the nickname never stands in for a missing business name, so the greeting is left out. */
export function greeting(facts: Pick<NoticeFacts, "businessName">): string {
  return facts.businessName === null ? "" : `${facts.businessName}입니다. `;
}

/** R458: the only place that decides which names a supplier reads. Never the marketplace option text, which can hold what a customer typed. */
export function noticeNames(facts: Pick<NoticeFacts, "productName" | "optionName" | "marketplaceProductName" | "supplierItemName">): { printed: string; itemName: string | null } {
  if (facts.productName === null) return { printed: facts.marketplaceProductName, itemName: null };
  const word = (value: string | null) => (value ?? "").normalize("NFC").replace(/\s+/gu, " ").trim();
  const printed = word(facts.optionName) === "" || word(facts.optionName) === word(facts.productName) ? facts.productName : `${facts.productName} ${facts.optionName}`;
  return { printed, itemName: word(facts.supplierItemName) === "" || word(facts.supplierItemName) === word(printed) ? null : facts.supplierItemName };
}

/** R466: how many of the seller's own option, not of the marketplace listing. An order without a mapping rule keeps the ordered quantity. */
export function noticeQuantity(facts: Pick<NoticeFacts, "quantity" | "quantityMultiplier">): number {
  return facts.quantity * (facts.quantityMultiplier ?? 1);
}

/** Every notice has the same frame. The supplier's own item name follows the sentence with the order number, so the supplier can find the line. */
function notice(facts: NoticeFacts, before: string, after: string, rest: string): string {
  const { printed, itemName } = noticeNames(facts);
  return `${greeting(facts)}${before}주문 ${facts.orderNumber} ${printed} ${noticeQuantity(facts)}개${after}. ${itemName === null ? "" : `품목명은 ${itemName}입니다. `}${rest}`;
}

export function stopNotice(facts: NoticeFacts, cancelConfirmed: boolean): string {
  return notice(facts, "", cancelConfirmed ? "는 취소됐습니다" : "에 취소 요청이 왔습니다", "아직 보내지 않으셨으면 출고를 멈추고 알려 주세요. 이미 보내셨으면 택배사와 송장번호를 알려 주세요");
}

/** Neither a standard reason nor the collection tracking has a column yet (KG-06), so both sentences are left out as COPY says. */
export function collectionNotice(facts: NoticeFacts, kind: "return" | "exchange"): string {
  return notice(facts, "", `에 ${kind === "exchange" ? "교환" : "반품"} 요청이 왔습니다`, "물건이 도착하면 상태를 확인해 사진과 함께 알려 주세요");
}

export function resumeNotice(facts: NoticeFacts): string {
  return notice(facts, "출고 중지를 부탁드린 ", "는 취소가 없어졌습니다", "다시 보내 주세요");
}

/** One statement, so the state, the last transition and the open task are the same moment. Never reads order_recipients. */
export async function claimManualMessage(context: TenantContext, claimId: string) {
  const row = (await sql<NoticeFacts & Pick<ClaimFacts, "cancel_state" | "return_state" | "last_transition"> & { kind: ClaimKind; cancelConfirmed: boolean; resumeOpen: boolean }>`
    select c.kind, c.cancel_state, c.return_state,
      (select e.transition_id from state_events e where e.seller_id = c.seller_id and e.claim_id = c.id and e.aggregate_version = c.version) last_transition,
      exists(select 1 from exception_targets t join exceptions x on x.seller_id = t.seller_id and x.id = t.exception_id
        where t.seller_id = c.seller_id and t.order_item_id = c.order_item_id and x.kind = 'shipment_resume_notice'
          and x.cause_domain = 'claim' and x.cause_id = c.id and x.state in ('열림', '긴급', '담당중', '미룸')) "resumeOpen",
      s.business_name "businessName", o.external_order_id "orderNumber", i.quantity, m.quantity_multiplier "quantityMultiplier", i.name_snapshot "marketplaceProductName",
      i.cancel_confirmed_at is not null "cancelConfirmed", p.name "productName", so.name "optionName",
      -- 상품에 지금 정해진 공급처가 아니라 마지막으로 발주를 받은 공급처. 그 공급처의 이름이 없으면 앞 공급처의 이름을 쓰지 않는다.
      (select n.item_name from po_lines l
        join purchase_orders b on b.seller_id = l.seller_id and b.id = l.batch_id
        left join sale_option_supplier_items n on n.seller_id = l.seller_id and n.supplier_id = l.supplier_id and n.sale_option_id = i.sale_option_id
        where l.seller_id = c.seller_id and l.order_item_id = c.order_item_id
          -- 차수가 아니라 그 줄이 전달된 것이어야 한다(DB.md §24.12). delivered_at은 다시 보내면 덮어써지므로 전달된 사건마다 견준다.
          and exists(select 1 from state_events e where e.seller_id = l.seller_id and e.batch_id = l.batch_id and e.to_state = '전달됨'
            and (l.ended_at is null or l.ended_at > e.occurred_at))
          -- 확정할 때 빠진 줄은 차수가 전달돼도 받지 않았다. so_line_left_out과 같은 조건이고, 앱 역할은 그 함수를 부를 수 없다.
          and case when b.template_snapshot_id is not null
            then exists(select 1 from batch_template_line_snapshots t where t.seller_id = l.seller_id and t.snapshot_id = b.template_snapshot_id and t.line_id = l.id)
            else not exists(select 1 from po_exclusions x where x.seller_id = l.seller_id and x.line_id = l.id
              and (x.override_by is null or x.reason = '양식 필수 칸 비어 있음')
              and x.created_at < (select min(e.recorded_at) from state_events e where e.seller_id = l.seller_id and e.batch_id = l.batch_id and e.to_state = '전송중')) end
        order by l.created_at desc, l.id desc limit 1) "supplierItemName"
    from claims c
    join sellers s on s.id = c.seller_id
    join order_items i on i.seller_id = c.seller_id and i.id = c.order_item_id
    join orders o on o.seller_id = i.seller_id and o.id = i.order_id
    left join sale_options so on so.seller_id = i.seller_id and so.id = i.sale_option_id
    -- 주문이 따르는 규칙 그대로다. 물러난 규칙도 읽는다. 활성 규칙을 다시 찾으면 발주 뒤에 바뀐 배수가 나간다.
    left join mapping_rules m on m.seller_id = i.seller_id and m.id = i.mapping_rule_id and m.sale_option_id = i.sale_option_id
    left join products p on p.seller_id = so.seller_id and p.id = so.product_id
    where c.seller_id = ${context.sellerId}::uuid and c.id = ${claimId}::uuid`.execute(context.tx)).rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  const transition = deliveryTransition(row);
  const ended = row.cancel_state === "고객철회됨" || row.cancel_state === "취소거부됨";
  let message: string;
  if (transition === "TRN-RET-18") message = collectionNotice(row, row.kind === "exchange" ? "exchange" : "return");
  else if (transition !== null) message = stopNotice(row, row.cancelConfirmed);
  else if (ended && row.resumeOpen) message = resumeNotice(row);
  else throw notEligible(row);
  return { message, supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes. Each runs after lockClaim: reason (409) first, then the revision (412), then the change.

type Effect = CommandReference & { state: "succeeded" };

export async function markDelivered(context: TenantContext, claimId: string, expected: string, commandId: string): Promise<Effect> {
  const claim = await claimFacts(context, claimId);
  const transitionId = deliveryTransition(claim);
  if (transitionId === null) throw notEligible(claim);
  requireRevision(claim, expected);
  const version = await changes.transition(context, { targetId: claimId, expectedRevision: expected, transitionId, policyRevision, correlationId: commandId, outbox: [] });
  // Copied inside the database: the mark must equal the event time to the microsecond, which a JavaScript Date loses.
  await sql`insert into delivery_attempts (seller_id, claim_id, channel, confirmation_kind, confirmed_by, confirmed_at, mark_event_id)
    select e.seller_id, e.claim_id, 'manual', 'seller_mark', e.actor_id, e.occurred_at, e.id from state_events e
    where e.seller_id = ${context.sellerId}::uuid and e.claim_id = ${claimId}::uuid and e.aggregate_version = ${version}::bigint`.execute(context.tx);
  return { state: "succeeded", httpStatus: 200, resourceId: claimId, jobIds: [], errors: [], resultRevision: Number(version) };
}

const path: Record<string, readonly string[]> = {
  열림: ["TRN-EXC-01", "TRN-EXC-02"], 긴급: ["TRN-EXC-06", "TRN-EXC-02"],
  미룸: ["TRN-EXC-09", "TRN-EXC-01", "TRN-EXC-02"], 담당중: ["TRN-EXC-02"],
};

function followupConflict(code: "FOLLOWUP_ALREADY_COMPLETED" | "FOLLOWUP_AUTO_CLOSED" | "STATE_NOT_ELIGIBLE"): ApiError {
  const message = { FOLLOWUP_ALREADY_COMPLETED: "이미 누른 할 일이에요.", FOLLOWUP_AUTO_CLOSED: "누르기 전에 저절로 닫힌 할 일이에요.", STATE_NOT_ELIGIBLE: "이 할 일이 열려 있지 않아요." }[code];
  return new ApiError("INVALID_TRANSITION", { errors: [{ path: "/claimId", code, message }] });
}

/** Closes the one task this claim opened. The claim, the fulfillment and the batch are left as they are. */
export async function completeFollowup(context: TenantContext, claimId: string, kind: FollowupKind, expected: string, commandId: string): Promise<Effect> {
  const { tx, sellerId } = context;
  const claim = await claimFacts(context, claimId);
  // The target is always the claim's own order item, which has an index; the cause of a closed task has none.
  const task = (await sql<{ id: string; state: string; version: string }>`select x.id, x.state, x.version
    from exception_targets t join exceptions x on x.seller_id = t.seller_id and x.id = t.exception_id
    where t.seller_id = ${sellerId}::uuid and t.order_item_id = ${claim.order_item_id}::uuid
      and x.kind = ${kind} and x.cause_domain = 'claim' and x.cause_id = ${claimId}::uuid
    order by x.created_at desc, x.id desc limit 1 for update of x`.execute(tx)).rows[0];
  if (!task) throw followupConflict("STATE_NOT_ELIGIBLE");
  if (task.state === "해결됨") throw followupConflict("FOLLOWUP_ALREADY_COMPLETED");
  if (task.state === "자동해소됨") throw followupConflict("FOLLOWUP_AUTO_CLOSED");
  requireRevision(claim, expected);
  let version = task.version;
  for (const transitionId of path[task.state]!) {
    version = await changes.transition(context, { targetId: task.id, expectedRevision: version, transitionId, policyRevision, correlationId: commandId, outbox: [] });
  }
  const closed = await sql<{ completed_at: string }>`update exceptions x
    set resolved_at = e.occurred_at, assignee_id = e.actor_id, snoozed_until = null, updated_at = clock_timestamp()
    from state_events e
    where x.seller_id = ${sellerId}::uuid and x.id = ${task.id}::uuid
      and e.seller_id = x.seller_id and e.exception_id = x.id and e.aggregate_version = ${version}::bigint
    returning to_char(e.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') completed_at`.execute(tx);
  return { state: "succeeded", httpStatus: 200, resourceId: claimId, jobIds: [], errors: [], resultRevision: Number(claim.version), confirmedAt: closed.rows[0]!.completed_at };
}

// ---------------------------------------------------------------------------------------------------------------------
// Responses, built from the stored reference so that a replay gives the first result.

export async function followupResult(context: TenantContext, claimId: string, kind: FollowupKind, reference: CommandReference) {
  const claim = await context.tx.selectFrom("claims").select("order_item_id")
    .where("seller_id", "=", context.sellerId).where("id", "=", claimId).executeTakeFirstOrThrow();
  return { claimId, orderItemId: claim.order_item_id, revision: reference.resultRevision!, taskKind: kind, completedAt: reference.confirmedAt! };
}

const clip = (value: string, length: number) => [...value].slice(0, length).join("");

/** Claim of the contract right after the mark. No column holds a reason, a collection tracking or a refund yet (KG-06). */
export async function deliveredClaim(context: TenantContext, claimId: string, reference: CommandReference) {
  const row = (await sql<{ order_item_id: string; kind: ClaimKind; raw: string; occurred_at: Date; observed_at: Date; deadline_at: Date | null; product: string; option: string; domain: string; to_state: string }>`
    select c.order_item_id, c.kind, c.external_status_raw raw, coalesce(c.external_created_at, c.observed_at) occurred_at, c.observed_at, c.deadline_at,
      i.name_snapshot product, i.option_snapshot "option", e.domain, e.to_state
    from claims c
    join order_items i on i.seller_id = c.seller_id and i.id = c.order_item_id
    join state_events e on e.seller_id = c.seller_id and e.claim_id = c.id and e.aggregate_version = ${reference.resultRevision!}::bigint
    where c.seller_id = ${context.sellerId}::uuid and c.id = ${claimId}::uuid`.execute(context.tx)).rows[0];
  if (!row) throw new Error("전달함 결과의 클레임이 없습니다.");
  return {
    id: claimId, revision: reference.resultRevision!, orderItemId: row.order_item_id,
    productName: clip(row.product, 200), optionName: clip(row.option, 500),
    kind: ({ cancel: "CANCEL", return: "RETURN", exchange: "EXCHANGE" } as const)[row.kind], rawState: clip(row.raw, 100),
    cancelState: row.domain === "cancel" ? row.to_state : null, returnState: row.domain === "return" ? row.to_state : null,
    reason: "", occurredAt: row.occurred_at.toISOString(), observedAt: row.observed_at.toISOString(), dueAt: row.deadline_at?.toISOString() ?? null,
    supplierResponse: null, supplierRespondedAt: null, collectionTracking: null, inspection: null, photoFileIds: [],
    replacementOrderItemId: null, refundRawState: null, refundAmount: null, externalUrl: null,
  };
}
