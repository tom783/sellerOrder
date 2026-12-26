import { sql } from "kysely";
import { ApiError } from "./problem.ts";
import type { TenantContext } from "./transaction.ts";

/** The words the contract gives a claim reply (SupplierFact.stopResult, SupplierFact.inspection). Anything else is not shown. */
const inspectionResults = ["정상", "이상"], replyResults = ["중지함", "이미출고", ...inspectionResults];

interface ClaimRow {
  order_item_id: string; revision: string; kind: "cancel" | "return" | "exchange"; from_order_state: boolean; raw: string;
  external_created_at: Date | number | null; observed_at: Date | number; deadline_at: Date | number | null; product: string; option: string;
  cancel_state: string | null; return_state: string | null;
  reply_result: string | null; replied_at: Date | number | null; photos: string[];
  inspected_by: string | null; inspection_result: string | null; replacement_item_id: string | null;
}

const clip = (value: string, length: number) => [...value].slice(0, length).join("");
/** The driver gives an infinite timestamp as a number. It is not a time the contract can carry. */
const finite = (value: Date | number | null) => value instanceof Date ? value.toISOString() : null;

/**
 * Temporary: when the marketplace gave no time, the time we saw the claim stands in, because the contract does not take null here yet.
 * R124 decided "only the time the marketplace gave, otherwise null". Once the contract takes null, drop the fallback here.
 */
function occurredAt(row: Pick<ClaimRow, "external_created_at" | "observed_at">): string {
  const value = finite(row.external_created_at) ?? finite(row.observed_at);
  if (value === null) throw new Error("클레임을 확인한 시각이 없습니다.");
  return value;
}

/** null means "never inspected". An inspection whose result cannot be read is not that, so the claim is not answered at all. */
function inspection(claimId: string, row: Pick<ClaimRow, "inspected_by" | "inspection_result">): string | null {
  if (row.inspected_by === null) return null;
  // TRN-RET-20 corrects an earlier result and only a trade reply makes it; supplier_replies would give the earlier one.
  const reason = row.inspected_by === "TRN-RET-20" ? "corrected_by_trade_reply" : row.inspection_result === null ? "result_missing" : "result_unrecognized";
  if (reason === "result_unrecognized" && inspectionResults.includes(row.inspection_result!)) return row.inspection_result;
  console.error(JSON.stringify({ event: "claim_inspection_unreadable", claimId, reason }));
  throw new ApiError("TEMPORARILY_UNAVAILABLE");
}

/**
 * Claim of the contract. Every response that carries a Claim is made here, so the same claim never reads two ways.
 * One statement, so every value is the same moment. Never reads order_recipients, and supplier_replies.reason (free text) stays out.
 *
 * asOf gives the claim as it was right after the event that made that revision, for a replay of an earlier command.
 * Marketplace values (raw state, times, deadline) have no history and are always the latest.
 */
export async function claimView(context: TenantContext, claimId: string, asOf: number | null = null) {
  const row = (await sql<ClaimRow>`
    with claim as (
      select c.*, coalesce(${asOf}::bigint, c.version) revision, e.recorded_at until,
        case when ${asOf}::bigint is null then c.cancel_state when e.domain = 'cancel' then e.to_state end cancel_then,
        case when ${asOf}::bigint is null then c.return_state when e.domain = 'return' then e.to_state end return_then
      from claims c
      left join state_events e on e.seller_id = c.seller_id and e.claim_id = c.id and e.aggregate_version = ${asOf}::bigint
      where c.seller_id = ${context.sellerId}::uuid and c.id = ${claimId}::uuid and (${asOf}::bigint is null or e.id is not null)
    ), replies as (
      select r.id, r.reply_kind, r.result, r.occurred_at, r.recorded_at, r.photo_asset_id
      from claim c join supplier_replies r on r.seller_id = c.seller_id and r.claim_id = c.id and (c.until is null or r.recorded_at <= c.until)
    )
    select c.order_item_id, c.revision, c.kind, starts_with(c.external_claim_key, 'order-state-cancel:') from_order_state, c.external_status_raw raw,
      c.external_created_at, c.observed_at, c.deadline_at, i.name_snapshot product, i.option_snapshot "option",
      c.cancel_then cancel_state, c.return_then return_state,
      last.result reply_result, last.occurred_at replied_at,
      array(select p.photo_asset_id::text from replies p where p.photo_asset_id is not null group by p.photo_asset_id order by min(p.recorded_at), p.photo_asset_id limit 100) photos,
      -- 최신 검수는 시각이 아니라 클레임의 판으로 고른다(API.md 구매자의 조회 계약).
      (select e.transition_id from state_events e where e.seller_id = c.seller_id and e.claim_id = c.id and e.aggregate_version <= c.revision
        and e.transition_id in ('TRN-RET-03', 'TRN-RET-19', 'TRN-RET-20') order by e.aggregate_version desc limit 1) inspected_by,
      (select p.result from replies p where p.reply_kind = 'inspection' order by p.recorded_at desc, p.id limit 1) inspection_result,
      -- 재발송은 교환을 승인할 때(TRN-RET-06) 생긴다. 그 앞의 판에는 없었다.
      (select f.order_item_id from fulfillment_runs f where f.seller_id = c.seller_id and f.id = c.replacement_run_id
        and (c.until is null or exists(select 1 from state_events e where e.seller_id = c.seller_id and e.claim_id = c.id
          and e.transition_id = 'TRN-RET-06' and e.aggregate_version <= c.revision))) replacement_item_id
    from claim c
    join order_items i on i.seller_id = c.seller_id and i.id = c.order_item_id
    -- 홈의 stopReplyTimes와 같은 순서다. 결과와 시각은 같은 회신의 것이다.
    left join lateral (select r.result, r.occurred_at from replies r order by r.recorded_at desc, r.id limit 1) last on true`.execute(context.tx)).rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return {
    id: claimId, revision: Number(row.revision), orderItemId: row.order_item_id,
    productName: clip(row.product, 200), optionName: clip(row.option, 500),
    kind: row.kind === "cancel" && row.from_order_state ? "ORDER_CANCELED" : ({ cancel: "CANCEL", return: "RETURN", exchange: "EXCHANGE" } as const)[row.kind],
    rawState: clip(row.raw, 100), cancelState: row.cancel_state, returnState: row.return_state,
    occurredAt: occurredAt(row), observedAt: finite(row.observed_at), dueAt: finite(row.deadline_at),
    supplierResponse: row.reply_result !== null && replyResults.includes(row.reply_result) ? row.reply_result : null, supplierRespondedAt: finite(row.replied_at),
    inspection: inspection(claimId, row), photoFileIds: row.photos, replacementOrderItemId: row.replacement_item_id,
    // No column holds these yet (KG-06), and no rule makes a marketplace address from a claim.
    reason: "", collectionTracking: null, refundRawState: null, refundAmount: null, externalUrl: null,
  };
}

/** GET /claims/{claimId}. There is no table of trade replies yet, so nobody can have left one: the list is truly empty. */
export async function readClaim(context: TenantContext, claimId: string, withTradeReplies: boolean) {
  const claim = await claimView(context, claimId);
  return withTradeReplies ? { ...claim, tradeInspectionReplies: [] } : claim;
}

/** Only the one query of the contract, once, as a boolean. */
export function claimQuery(request: Request): boolean {
  const query = [...new URL(request.url).searchParams];
  if (query.length === 0) return false;
  const [name, value] = query[0]!;
  if (query.length !== 1 || name !== "includeTradeInspectionReplies" || (value !== "true" && value !== "false")) throw new ApiError("BAD_REQUEST");
  return value === "true";
}
