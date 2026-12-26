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
