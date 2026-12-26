import { sql } from "kysely";
import type { TenantContext } from "./transaction.ts";
import type { LastEvent } from "./home-claim-facts.ts";
import { finiteDate } from "./home-task-facts.ts";

/** 스냅샷을 만들 때 할 일의 상세 값을 정하는 원천(DB.md §30.3). 할 일마다 따로 묻지 않고 ID 묶음으로 한 번씩 읽는다. */
const unique = (ids: readonly string[]) => [...new Set(ids)];
type Event = { id: string; transition_id: string; to_state: string; occurred_at: Date };

/** 클레임마다 마지막 전이. 지금 상태로 온 전이가 아니면 무엇이 일어났는지 모르는 것이라 싣지 않는다. */
export async function lastClaimEvents(context: TenantContext, claims: readonly { id: string; cancel_state: string | null; return_state: string | null }[]): Promise<Map<string, LastEvent>> {
  if (!claims.length) return new Map();
  const { rows } = await sql<Event>`select distinct on (claim_id) claim_id as id,transition_id,to_state,occurred_at from state_events
    where seller_id=${context.sellerId}::uuid and claim_id=any(${claims.map(claim => claim.id)}::uuid[]) order by claim_id,aggregate_version desc nulls last`.execute(context.tx);
  const states = new Map(claims.map(claim => [claim.id, claim.cancel_state ?? claim.return_state]));
  return new Map(rows.flatMap(row => row.to_state === states.get(row.id) ? [[row.id, { transition: row.transition_id, at: finiteDate(row.occurred_at) }]] : []));
}

/** 새 반품·교환 앞의 클레임으로 받아 아직 돌려보내지 않은 물건. none은 없음이고, 싣지 않은 것은 기록이 없어 모르는 것이다. */
export type PriorReturn = "none" | { claim: string };
/**
 * 앞 클레임의 물건이 아직 있는지(API.md §23 itemHeld, so_send_back_guard와 같은 규칙). 마지막 도착·검수가 마지막 처리완료와 "돌려보냈어요"보다 뒤면 아직 있다.
 * 순서는 occurred_at이 아니라 recorded_at이다. 저절로 닫힌 돌려보내기는 돌려보낸 것이 아니다. 새 클레임에 도착이나 검수가 생겼으면 앞 물건의 줄은 끝난다(R425).
 */
export async function priorReturns(context: TenantContext, claims: readonly { id: string; order_item_id: string }[]): Promise<Map<string, PriorReturn>> {
  if (!claims.length) return new Map();
  const { rows } = await sql<{ id: string; prior: string | null; unknown: boolean }>`with target as (select id,order_item_id from unnest(${claims.map(claim => claim.id)}::uuid[],${claims.map(claim => claim.order_item_id)}::uuid[]) as t(id,order_item_id)),
    returned as (select k.order_item_id,k.id,max(e.recorded_at) filter (where e.transition_id in ('TRN-RET-02','TRN-RET-03','TRN-RET-19','TRN-RET-20')) as kept,
        max(e.recorded_at) filter (where e.to_state='처리완료') as gone,count(e.id) as events
      from claims k left join state_events e on e.seller_id=k.seller_id and e.claim_id=k.id
      where k.seller_id=${context.sellerId}::uuid and k.kind<>'cancel' and k.order_item_id in (select order_item_id from target) group by k.order_item_id,k.id),
    sent_back as (select t.order_item_id,max(e.recorded_at) as gone from exception_targets t join exceptions x on x.seller_id=t.seller_id and x.id=t.exception_id and x.kind='send_back_to_customer'
      join state_events e on e.seller_id=x.seller_id and e.exception_id=x.id and e.to_state='해결됨'
      where t.seller_id=${context.sellerId}::uuid and t.order_item_id in (select order_item_id from target) group by t.order_item_id)
    select target.id,(select r.id from returned r where r.order_item_id=target.order_item_id and r.kept>coalesce(greatest((select max(g.gone) from returned g where g.order_item_id=target.order_item_id),
        (select b.gone from sent_back b where b.order_item_id=target.order_item_id)),'-infinity') order by r.kept desc,r.id limit 1) as prior,
      exists (select 1 from returned r where r.order_item_id=target.order_item_id and r.id<>target.id and r.events=0) as unknown from target`.execute(context.tx);
  return new Map(rows.flatMap(row => row.unknown ? [] : [[row.id, row.prior === null || row.prior === row.id ? "none" as const : { claim: row.prior }]]));
}

/** 이행마다 품절이라고 답한 시각. 회신이 있으면 회신한 때, 없으면(미가입·직접 출고) 품절로 바뀐 때다. */
export async function soldOutTimes(context: TenantContext, runs: readonly string[]): Promise<Map<string, Date | null>> {
  const ids = unique(runs);
  if (!ids.length) return new Map();
  const { rows } = await sql<{ id: string; replied_at: Date | null; changed_at: Date | null }>`select w.id,
      (select r.occurred_at from po_lines l join supplier_replies r on r.seller_id=l.seller_id and r.line_id=l.id and r.reply_kind='out_of_stock'
        where l.seller_id=${context.sellerId}::uuid and l.fulfillment_id=w.id order by r.recorded_at desc,r.id limit 1) as replied_at,
      (select e.occurred_at from state_events e where e.seller_id=${context.sellerId}::uuid and e.fulfillment_id=w.id and e.transition_id in ('TRN-ORD-16','TRN-ORD-17')
        order by e.aggregate_version desc nulls last limit 1) as changed_at
    from unnest(${ids}::uuid[]) as w(id)`.execute(context.tx);
  return new Map(rows.map(row => [row.id, finiteDate(row.replied_at) ?? finiteDate(row.changed_at)]));
}

/** 클레임마다 출고 중지에 답한 시각. */
export async function stopReplyTimes(context: TenantContext, claims: readonly string[]): Promise<Map<string, Date | null>> {
  if (!claims.length) return new Map();
  const { rows } = await sql<{ id: string; at: Date }>`select distinct on (claim_id) claim_id as id,occurred_at as at from supplier_replies
    where seller_id=${context.sellerId}::uuid and claim_id=any(${unique(claims)}::uuid[]) and reply_kind='stop' order by claim_id,recorded_at desc,id`.execute(context.tx);
  return new Map(rows.map(row => [row.id, finiteDate(row.at)]));
}

/** 고쳐지지 않은 지금의 송장과 그 이행. */
export async function currentShipments(context: TenantContext, ids: readonly string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { rows } = await sql<{ id: string; fulfillment_id: string }>`select id,fulfillment_id from shipments
    where seller_id=${context.sellerId}::uuid and id=any(${unique(ids)}::uuid[]) and superseded_at is null`.execute(context.tx);
  return new Map(rows.map(row => [row.id, row.fulfillment_id]));
}

export const collectionKey = (connection: string, operation: string) => JSON.stringify([connection, operation]);
/** 연결과 읽기 종류마다 마지막으로 성공한 시각. 기록이 없거나 시각을 읽을 수 없으면 싣지 않고, 한 번도 성공하지 않았으면 null이다. */
export async function lastCollected(context: TenantContext, connections: readonly string[]): Promise<Map<string, Date | null>> {
  if (!connections.length) return new Map();
  const { rows } = await sql<{ connection_id: string; operation_kind: string; last_success_at: Date | number | null }>`select s.connection_id,c.operation_kind,c.last_success_at
    from execution_scopes s join collection_checkpoints c on c.seller_id=s.seller_id and c.scope_id=s.id
    where s.seller_id=${context.sellerId}::uuid and s.connection_id=any(${unique(connections)}::uuid[])`.execute(context.tx);
  return new Map(rows.flatMap(row => { const at = row.last_success_at; return at === null || at instanceof Date ? [[collectionKey(row.connection_id, row.operation_kind), at]] : []; }));
}

/** 직접 출고로 등록된 공급처. */
export async function selfSuppliers(context: TenantContext): Promise<Set<string>> {
  return new Set((await context.tx.selectFrom("suppliers").select("id").where("kind", "=", "self").execute()).map(row => row.id));
}
