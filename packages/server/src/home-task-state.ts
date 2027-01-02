import { sql } from "kysely";
import type { Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { S } from "./read-model.ts";
import type { SourceFacts } from "./read-source.ts";
import type { TenantContext } from "./transaction.ts";
import type { ReadRoot } from "./read-snapshot.ts";
import { claimTaskUrgency } from "./home-claim-facts.ts";
import { mappingTaskUrgency } from "./home-task-facts.ts";

type Exception = SourceFacts["exceptions"][number];
type EvidenceKey = Pick<Exception, "kind" | "cause_domain" | "cause_id" | "read_operation_kind" | "supplier_id">;
type OpenEvidence = Pick<Exception, "state" | "immediate_action">;
export type HomeTaskClosure = { id: string; state: S["HomeTaskClosedState"]; at: string | null };
type ClosedEvidence = HomeTaskClosure & EvidenceKey;
type Task = Pick<Selectable<Database["read_snapshot_tasks"]>, "urgent" | "exception_ids" | "action_key" | "target_id"
  | "derived_on_read" | "listing_source_id" | "listing_external_product_id" | "listing_product_name" | "option_name"
  | "claim_task" | "due_at" | "waiting_order_count">;
type TaskState = { state: S["HomeTask"]["state"]; closure?: HomeTaskClosure };
type Listing = SourceFacts["listings"][number];
type TargetEvent = HomeTaskClosure & { target: string; domain: "batch" | "listing" };

// 재발은 새 예외 ID를 쓴다. DB의 열린 원인 유일성에 쓰는 범위로 같은 근거를 찾는다.
function causeKey(evidence: EvidenceKey): string {
  return JSON.stringify([evidence.kind, evidence.cause_domain, evidence.cause_id,
    evidence.kind === "collection_delayed" ? evidence.read_operation_kind : null,
    evidence.kind === "template_required_missing" ? evidence.supplier_id : null]);
}

export function latestHomeTaskClosure(left: HomeTaskClosure | undefined, right: HomeTaskClosure): HomeTaskClosure {
  if (!left || (right.at ?? "") > (left.at ?? "") || right.at === left.at && right.id > left.id) return right;
  return left;
}

function listingKey(source: string | null, externalId: string | null, name: string | null, option: string | null) {
  return JSON.stringify([source, externalId === null ? ["name", name] : ["id", externalId], option]);
}

/** 앱 역할의 RLS 아래에서도 각 대상 열의 색인을 쓸 수 있게 차수와 판매 줄을 따로 찾는다. */
export function homeTargetClosureEvents(sellerId: string, snapshot: string, batchIds: readonly string[], connected: readonly Pick<Listing, "id" | "version">[]) {
  return sql<TargetEvent>`
    with batches as materialized (
      select b.id,b.version,b.state,b.delivery_evidence_event_id from unnest(${batchIds}::uuid[]) as wanted(id)
      cross join lateral (
        select id,version,state,delivery_evidence_event_id from purchase_orders
        where seller_id=${sellerId}::uuid and id=wanted.id
          and (state='취소됨' or (state in ('전달됨','무응답','확인완료','링크잠김','링크만료') and delivery_evidence_event_id is not null))
        limit 1
      ) b
    ), finished as (
      select b.id as target,e.* from batches b
      cross join lateral (
        select id,domain,actor_type,occurred_at,transaction_id from state_events
        where seller_id=${sellerId}::uuid and batch_id=b.id and domain='batch'
          and aggregate_version=b.version and to_state='취소됨'
        limit 1
      ) e where b.state='취소됨'
      union all
      select v.id as target,e.* from unnest(${connected.map(row => row.id)}::uuid[],${connected.map(row => row.version)}::bigint[]) as v(id,version)
      cross join lateral (
        select id,domain,actor_type,occurred_at,transaction_id from state_events
        where seller_id=${sellerId}::uuid and listing_id=v.id and domain='listing'
          and aggregate_version=v.version and to_state='연결됨'
        limit 1
      ) e
      union all
      select b.id,e.id,e.domain,case when e.transition_id='TRN-PO-06' then started.actor_type else e.actor_type end,
        e.occurred_at,e.transaction_id from batches b
      cross join lateral (
        select id,batch_id,domain,to_state,actor_type,occurred_at,transaction_id,transition_id,aggregate_version from state_events
        where seller_id=${sellerId}::uuid and id=b.delivery_evidence_event_id
        limit 1
      ) e
      left join lateral (
        -- DB.md §6.7. PO-06 바로 앞 판이 해당 전송 시도를 시작한 사건이다.
        select actor_type from state_events
        where e.transition_id='TRN-PO-06' and seller_id=${sellerId}::uuid and batch_id=b.id and domain='batch'
          and aggregate_version=e.aggregate_version-1 and to_state='전송중'
        limit 1
      ) started on true
      where b.state<>'취소됨' and e.batch_id=b.id and e.domain='batch' and e.to_state='전달됨'
    )
    select target,id,domain,case when actor_type='owner' then '해결됨' else '자동해소됨' end as state,
      to_char(occurred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from finished where actor_type is not null and not pg_visible_in_snapshot(transaction_id,${snapshot}::pg_snapshot) and isfinite(occurred_at)`;
}

/** 예외와 별도로 생기는 발주·연결 할 일은 해당 업무의 정본 사건을 사용한다. */
async function targetClosures(context: TenantContext, root: ReadRoot, tasks: readonly Task[], listings: readonly Listing[]) {
  const batchIds = [...new Set(tasks.flatMap(task => task.action_key === "send_batch" && task.derived_on_read && task.target_id ? [task.target_id] : []))];
  const keys = new Set(tasks.flatMap(task => task.action_key === "mapping"
    ? [listingKey(task.listing_source_id, task.listing_external_product_id, task.listing_product_name, task.option_name)] : []));
  const groups = new Map<string, Listing[]>();
  if (keys.size) for (const listing of listings) {
    const key = listingKey(listing.sales_source_id, listing.external_product_id, listing.product_name_raw, listing.option_text_raw);
    if (!keys.has(key)) continue;
    const group = groups.get(key) ?? [];
    group.push(listing);
    groups.set(key, group);
  }
  const connected = [...groups.values()].filter(group => group.every(listing => listing.mapping_state === "연결됨"))
    .flat().filter(listing => listing.version !== "0");
  const events = batchIds.length || connected.length
    ? (await homeTargetClosureEvents(context.sellerId, root.mvcc_snapshot, batchIds, connected).execute(context.tx)).rows : [];
  const batchClosures = new Map<string, HomeTaskClosure>(), listingClosures = new Map<string, HomeTaskClosure>();
  for (const event of events) (event.domain === "batch" ? batchClosures : listingClosures).set(event.target, event);
  return { batchClosures, listingClosures, groups };
}

export async function homeTaskStates(context: TenantContext, facts: SourceFacts, tasks: readonly Task[], root?: ReadRoot) {
  const openedById = new Map(facts.exceptions.map(evidence => [evidence.id, evidence]));
  const absent = root ? [...new Set(tasks.flatMap(task => task.exception_ids).filter(id => !openedById.has(id)))] : [];
  const targets = root && await targetClosures(context, root, tasks, facts.listings);
  // 스냅숏 예외 ID로 종료 행을 찾고 시각이 비었으면 같은 예외의 판을 확인한다.
  const closed = absent.length ? (await sql<ClosedEvidence>`
    select e.id,e.state,e.kind,e.cause_domain,e.cause_id,e.read_operation_kind,e.supplier_id,
      to_char(coalesce(e.resolved_at, event.occurred_at) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at
    from unnest(${absent}::uuid[]) as requested(id)
    cross join lateral (
      select id,state,kind,cause_domain,cause_id,read_operation_kind,supplier_id,resolved_at,version
      from exceptions where seller_id=${context.sellerId}::uuid and id=requested.id
        and state in ('해결됨','자동해소됨')
      limit 1
    ) e
    left join lateral (
      -- 옛 저장 경로에서 resolved_at을 채우지 않은 경우도 종료 전이가 남는다.
      select occurred_at from state_events
      where e.resolved_at is null and seller_id=${context.sellerId}::uuid and domain='exception'
        and aggregate_version=e.version and exception_id=e.id and to_state=e.state
      limit 1
    ) event on true`.execute(context.tx)).rows : [];
  const closedById = new Map(closed.map(evidence => [evidence.id, evidence]));
  const openedByCause = new Map(closed.length ? facts.exceptions.map(evidence => [causeKey(evidence), evidence]) : []);
  return new Map<Task, TaskState>(tasks.map(task => {
    const open: OpenEvidence[] = [];
    let closure: HomeTaskClosure | undefined, closedCount = 0, changed = false;
    for (const id of task.exception_ids) {
      const done = closedById.get(id);
      changed ||= done !== undefined;
      const evidence = openedById.get(id) ?? (done && openedByCause.get(causeKey(done)));
      if (evidence) open.push(evidence);
      else if (done) {
        closedCount++;
        closure = latestHomeTaskClosure(closure, done);
      }
    }
    // 발주·연결 자체가 열린 동안에는 연결된 예외만 종료돼도 줄을 열어 둔다.
    let targetOpen = false;
    if (targets && task.action_key === "mapping") {
      const group = targets.groups.get(listingKey(task.listing_source_id, task.listing_external_product_id, task.listing_product_name, task.option_name)) ?? [];
      targetOpen = !group.length || group.some(listing => listing.mapping_state !== "연결됨");
      if (!targetOpen) for (const listing of group) {
        const done = targets.listingClosures.get(listing.id);
        if (done) closure = latestHomeTaskClosure(closure, done);
      }
    } else if (targets && task.action_key === "send_batch" && task.derived_on_read) {
      const done = task.target_id && targets.batchClosures.get(task.target_id);
      targetOpen = !done;
      if (done) closure = latestHomeTaskClosure(closure, done);
    }
    if (!targetOpen && closure && closedCount === task.exception_ids.length) return [task, { state: closure.state, closure }] as const;
    let urgent = task.urgent;
    if (changed) {
      const evidenceUrgent = open.some(evidence => evidence.state === "긴급" || evidence.immediate_action);
      urgent = task.action_key === "mapping"
        ? mappingTaskUrgency(task.waiting_order_count === null ? null : Number(task.waiting_order_count), evidenceUrgent)
        : claimTaskUrgency(task.claim_task, task.due_at, open.map(evidence => evidence.state), evidenceUrgent);
    }
    const state: S["HomeTask"]["state"] = urgent ? "긴급"
      : open.length && open.every(evidence => evidence.state === "미룸") ? "미룸"
      : open.some(evidence => evidence.state === "담당중") ? "담당중" : "열림";
    return [task, { state }] as const;
  }));
}
