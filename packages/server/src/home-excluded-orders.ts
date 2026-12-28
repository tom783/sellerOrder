import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import type { SourceFacts } from "./read-source.ts";
import type { TaskFact } from "./read-home.ts";
import type { S } from "./read-model.ts";
import { compareListed, cut, finiteDate, sendingStates } from "./home-task-facts.ts";
import { scalarCompare } from "./read-request.ts";
import { safeInteger } from "./read-model.ts";

type Row<K extends keyof Database> = Selectable<Database[K]>;
/** 까닭의 순서(API.md §21). 한 주문은 앞선 것 하나로만 세고, 줄도 이 순서로 준다. */
export const excludedReasons: readonly S["HomeExcludedReason"][] = ["marketplace_canceled", "marketplace_shipped", "cancel_requested", "exchange_check", "ship_check", "recipient_unavailable", "mapping_required",
  "quantity_unknown", "missing_supplier", "supply_connection_removed", "supply_product_changed", "supply_out_of_stock", "template_required_empty", "recheck_failed"];
/** 홈 목록에 낼 수 있는 까닭. quantity_unknown은 지금 옛 제외가 풀렸는지만 판정한다. */
export type ExcludedReason = Exclude<S["HomeExcludedReason"], "ship_check" | "recipient_unavailable" | "quantity_unknown">;
export interface ExcludedOrder {
  orderItemId: string; reason: ExcludedReason;
  /** 빠진 발주 가운데 예정일이 오늘이거나 지난 가장 늦은 것. null이면 발주서에 든 적이 없다. */
  batchId: string | null;
  endedAt: Date | null; productId: string | null;
  /** 비어 있는 필수 칸의 이름. 값은 넣지 않는다. */
  missingColumns: string[] | null;
  /** 누르면 갈 할 일. 있어야 할 할 일을 찾지 못했으면 uncollected, 갈 할 일이 없는 까닭이면 none이다. */
  task: TaskFact | "none" | "uncollected";
}
/** 까닭을 정하지 못한 까닭. 로그에는 이 이름과 수만 남긴다. */
export type ExcludedGap = "cancel_date" | "claim_on_unsent" | "resend_shipped" | "hold_reason" | "unjudged_order" | "exclusion_reason" | "template_columns" | "recheck_time" | "schedule_time" | "product";

type Item = Pick<Row<"order_items">, "id" | "listing_id" | "sale_option_id" | "quantity_unit" | "mapping_rule_id" | "cancel_confirmed_at" | "external_order_type">;
type Run = Pick<Row<"fulfillment_runs">, "id" | "order_item_id" | "state" | "kind" | "replacement_claim_id">;
type Claim = Pick<Row<"claims">, "id" | "order_item_id" | "kind" | "closed_at" | "created_at" | "exchange_outcome">;
type Batch = Pick<Row<"purchase_orders">, "id" | "state">;
type SheetLine = { id: string; order_item_id: string; fulfillment_id: string; ended_at: Date | null; eligible: boolean };
export interface ExcludedSources {
  /** as_of가 속한 한국 날짜의 처음과 다음 날의 처음. */
  dayFrom: Date; dayTo: Date;
  items: readonly Item[]; activeRunByItem: ReadonlyMap<string, Run>; latestRunByItem: ReadonlyMap<string, Run>;
  claims: readonly Claim[]; batches: readonly Batch[]; linesByBatch: ReadonlyMap<string, readonly SheetLine[]>;
  tasks: readonly TaskFact[]; mappingsByListing: ReadonlyMap<string, readonly { sale_option_id: string }[]>;
  /** 공급처가 없거나 세트의 공급처가 갈린 옵션(DB.md §22.6). */
  supplierMissing(options: string[]): Promise<ReadonlySet<string>>;
}

const waiting = new Set(["신규", "매칭필요", "발주대기", "발주보류"]);
/** 그 일이 끝나면 이행의 상태가 바뀌어 까닭이 사라지는 제외. 이미 풀렸는지는 상태로 안다. */
const resolvedByState = new Set(["매칭 필요", "클레임 보류", "교환 중복 의심", "quantity_unknown"]);
const notSent = new Set([...waiting, "이행중단"]);
const recheck = "재조회 실패", template = "양식 필수 칸 비어 있음", resentOrder = "EXCHANGE_REPLACEMENT";
/** DB의 빈 이름 검사(so_read_snapshot_excluded_guard)와 같은 글자다. */
const blank = /^[\s\u0085\u00a0\u2000-\u200b\u3000\ufeff]*$/;

/** 그 주문이 들었던 발주와 예정 시각. */
type Placed = { batch_id: string; scheduled_at: Date };
type Exclusion = Placed & { id: string; order_item_id: string; line_id: string | null; legacy_runs: string[]; reason: string; confirmed: boolean | null; dispatched: boolean };
type Column = { exception_id: string; exclusion_id: string; column_position: number; header: string | null };

/**
 * 이번 발주에서 빠진 주문(API.md §21, DB.md §30.5). 세어야 하는 주문의 까닭을 모두 정했을 때만 목록을 준다.
 * 하나라도 정하지 못하면 null이고 전체가 모름이다. 빈 목록은 확인된 0건이다.
 */
export async function excludedOrders(context: TenantContext, facts: SourceFacts, from: ExcludedSources): Promise<{ excluded: ExcludedOrder[] | null; excludedGaps: Partial<Record<ExcludedGap, number>> }> {
  const gaps: Partial<Record<ExcludedGap, number>> = {}, orders: ExcludedOrder[] = [];
  const unknown = (gap: ExcludedGap) => { gaps[gap] = (gaps[gap] ?? 0) + 1; };
  const claimsByItem = new Map<string, Claim[]>();
  for (const claim of from.claims) claimsByItem.set(claim.order_item_id, [...claimsByItem.get(claim.order_item_id) ?? [], claim]);
  const sending = new Set<string>(), loaded = new Set<string>(), failed = new Map<string, string>();
  const linesById = new Map<string, SheetLine>(), placedRuns = new Set<string>();
  for (const batch of from.batches) for (const line of from.linesByBatch.get(batch.id) ?? []) {
    linesById.set(line.id, line);
    placedRuns.add(line.fulfillment_id);
    if (line.ended_at === null) {
      if (sendingStates.has(batch.state)) sending.add(line.order_item_id);
      if (batch.state === "전달실패") failed.set(line.order_item_id, batch.id);
      if (batch.state !== "취소됨" && line.eligible) loaded.add(line.fulfillment_id);
    }
  }
  const asked = await handedFiles(context, [...failed].flatMap(([item, batch]) => claimsByItem.get(item)?.some(claim => claim.kind !== "cancel" || claim.closed_at === null) ? [batch] : []));

  // 끝난 주문은 끝난 것을 확인한 날에만 센다. 이미 나간 물건의 취소는 빠진 것이 아니다.
  const ended: { item: Item; run: Run | undefined }[] = [], held: { item: Item; run: Run }[] = [];
  for (const item of from.items) {
    if (sending.has(item.id)) continue;
    const run = from.activeRunByItem.get(item.id);
    if (item.cancel_confirmed_at !== null) {
      const at = finiteDate(item.cancel_confirmed_at), latest = from.latestRunByItem.get(item.id);
      if (!at || at >= from.dayFrom) ended.push({ item, run: latest });
    } else if (run && waiting.has(run.state)) held.push({ item, run });
  }
  const sent = await sentItems(context, ended.map(({ item }) => item.id));

  const itemIds = [...ended, ...held].map(({ item }) => item.id);
  const exclusionsByRun = new Map<string, Exclusion[]>(), unresolvedLegacyByItem = new Map<string, Exclusion[]>();
  for (const row of await exclusions(context, itemIds)) {
    const line = row.line_id === null ? undefined : linesById.get(row.line_id);
    // 고정본에 들어 있고 아직 끝나지 않은 줄은 나중에 제외 기록을 더해도 남아 있다(§23.1).
    if (line && (!line.eligible || line.ended_at !== null)) {
      exclusionsByRun.set(line.fulfillment_id, [...exclusionsByRun.get(line.fulfillment_id) ?? [], row]);
    } else if (row.line_id === null && row.reason === recheck && row.confirmed !== true) {
      // 옛 행은 줄을 제외하지 않는다. 재조회 실패의 근거는 차수·주문·확인 시각으로 따로 확인한다(R391).
      if (row.legacy_runs.length === 1) {
        const runId = row.legacy_runs[0]!;
        exclusionsByRun.set(runId, [...exclusionsByRun.get(runId) ?? [], row]);
      } else {
        unresolvedLegacyByItem.set(row.order_item_id, [...unresolvedLegacyByItem.get(row.order_item_id) ?? [], row]);
      }
    }
  }
  const templates = new Map<string, string[]>();
  for (const e of facts.exceptions) if (e.kind === "template_required_missing" && e.cause_domain === "order_item") templates.set(e.cause_id, [...templates.get(e.cause_id) ?? [], e.id]);

  const columns = new Map<string, Column[]>();
  for (const column of await emptyColumns(context, held.flatMap(({ item }) => templates.get(item.id) ?? []))) columns.set(column.exception_id, [...columns.get(column.exception_id) ?? [], column]);

  const optionById = new Map(facts.options.map(option => [option.id, option])), listingState = new Map(facts.listings.map(listing => [listing.id, listing.mapping_state]));
  /** 지금 연결의 옵션. 판매 줄이 없는 직접 주문은 주문의 옵션이 곧 지금 연결이다. */
  const linkedOption = (item: Item) => item.listing_id === null ? item.sale_option_id : [...from.mappingsByListing.get(item.listing_id) ?? []].map(mapping => mapping.sale_option_id).sort(scalarCompare)[0] ?? null;
  const productOf = (option: string | null) => option === null ? null : optionById.get(option)?.product_id ?? null;
  // 실제로 나갈 물건은 주문의 옵션이 정한다. 까닭과 상품은 같은 옵션으로 정해야 한 줄이 서로 맞는다(R424).
  const judgedOption = (item: Item) => item.sale_option_id ?? linkedOption(item);
  const supplierMissing = await from.supplierMissing([...new Set(held.flatMap(({ item }) => judgedOption(item) ?? []))]);

  const byTarget = new Map<string, TaskFact[]>(), byListing = new Map<string, TaskFact>(), byException = new Map<string, TaskFact[]>();
  const put = (map: Map<string, TaskFact[]>, key: string, task: TaskFact) => map.set(key, [...map.get(key) ?? [], task]);
  for (const task of from.tasks) {
    if (task.kind === "mapping_group") for (const listing of task.listings) byListing.set(listing, task);
    else if (task.target) put(byTarget, JSON.stringify([task.kind, task.target]), task);
    if (task.action === "supplier_item_name_missing") for (const exception of task.exceptions) put(byException, exception, task);
  }
  const first = (tasks: readonly TaskFact[]): ExcludedOrder["task"] => [...tasks].sort((a, b) => compareListed(listed(a), listed(b)))[0] ?? "uncollected";
  const claimTasks = (ids: readonly string[]) => first(ids.flatMap(id => byTarget.get(JSON.stringify(["claim", id])) ?? []));

  /** 예정 시각 내림차순인 유효 제외에서 오늘까지 가장 늦은 차수를 쓴다. */
  const scope = (rows: readonly Placed[]): string | null | undefined | "unknown" => {
    if (!rows.length) return null;
    if (rows.some(row => !finiteDate(row.scheduled_at))) return "unknown";
    // 내일 이후의 차수밖에 없으면 아직 세지 않는다.
    return rows.find(row => row.scheduled_at < from.dayTo)?.batch_id;
  };
  const add = (item: Item, run: Run | undefined, reason: ExcludedReason, rows: readonly Placed[], more: Partial<ExcludedOrder> = {}) => {
    const batchId = scope(rows);
    if (batchId === undefined) return;
    if (batchId === "unknown") return unknown("schedule_time");
    if (batchId === null && run && placedRuns.has(run.id)) return unknown("exclusion_reason");
    const productId = productOf(reason === "mapping_required" ? linkedOption(item) : judgedOption(item));
    if (productId === null && (reason === "missing_supplier" || reason === "template_required_empty")) return unknown("product");
    orders.push({ orderItemId: item.id, reason, batchId, endedAt: null, productId, missingColumns: null, task: "uncollected", ...more });
  };
  /** 까닭을 정하지 못한 주문. 내일 이후 발주에서만 빠진 주문이면 어차피 세지 않으므로 모름으로 두지 않는다. */
  const undecided = (gap: ExcludedGap, rows: readonly Placed[]) => { if (scope(rows) !== undefined) unknown(gap); };

  for (const { item, run } of ended) {
    if (sent.has(item.id) || run && !notSent.has(run.state)) continue;
    const at = finiteDate(item.cancel_confirmed_at), rows = run ? (exclusionsByRun.get(run.id) ?? []).filter(row => row.line_id !== null) : [];
    if (!at || at >= from.dayTo) undecided("cancel_date", rows);
    else add(item, run, "marketplace_canceled", rows, { endedAt: at, task: "none" });
  }
  for (const { item, run } of held) {
    const claims = claimsByItem.get(item.id) ?? [], cancels = claims.filter(claim => claim.kind === "cancel" && claim.closed_at === null);
    if (failed.has(item.id) && asked.has(failed.get(item.id)!) && claims.some(claim => claim.kind !== "cancel" || claim.closed_at === null)) continue;
    const own = exclusionsByRun.get(run.id) ?? [], rows = own.filter(row => row.line_id !== null);
    // 보내지 않은 원 주문에 반품·교환이 들어왔으면 판매처에서 이미 발송된 주문이다. 확인한 날을 저장하기(T277-242) 전에는 행으로 만들지 않는다.
    const returned = run.kind === "replacement" ? [] : claims.filter(claim => claim.kind !== "cancel");
    if (returned.length) {
      // 판매처가 따로 만든 재발송 주문이면 이미 보냈는지 물어야 한다(ship_check). 풀릴 때까지 센다.
      if (item.external_order_type === resentOrder) undecided("resend_shipped", rows);
      else if (returned.every(claim => !(finiteDate(claim.created_at)! < from.dayFrom))) undecided("claim_on_unsent", rows);
      continue;
    }
    const onSheet = loaded.has(run.id), state = run.state;
    if (state === "신규") { if (!onSheet) undecided("unjudged_order", rows); continue; }
    const exchange = run.replacement_claim_id === null ? undefined : claims.find(claim => claim.id === run.replacement_claim_id);
    /** 클레임이 앞서는 까닭이다. 다른 까닭으로 막힌 주문도 클레임이 걸려 있으면 그것으로 센다. */
    const blocked = (reason: ExcludedReason, placed: readonly Placed[], more: Partial<ExcludedOrder>) => {
      if (cancels.length) return add(item, run, "cancel_requested", placed, { task: claimTasks(cancels.map(claim => claim.id)) });
      // 승인 뒤 다르게 끝난 교환의 재발송은 연결해도 멈춘다(DB.md §32.4).
      if (exchange?.exchange_outcome) return add(item, run, "exchange_check", placed, { task: claimTasks([exchange.id]) });
      add(item, run, reason, placed, more);
    };
    if (state === "발주보류") {
      if (onSheet) continue;
      if (cancels.length || exchange?.exchange_outcome) blocked("cancel_requested", rows, {}); else undecided("hold_reason", rows);
      continue;
    }
    const option = judgedOption(item), noSupplier = option !== null && supplierMissing.has(option);
    if (state === "매칭필요" && !onSheet) {
      const connected = item.listing_id === null ? item.sale_option_id !== null : listingState.get(item.listing_id) === "연결됨";
      blocked(connected && noSupplier ? "missing_supplier" : "mapping_required", rows, { task: (item.listing_id === null ? undefined : byListing.get(item.listing_id)) ?? "uncollected" });
      continue;
    }
    // 발주서에 다시 실린 주문은 재조회 실패만 남을 수 있다.
    const open = templates.get(item.id) ?? [], failures = own.filter(row => row.reason === recheck && !row.dispatched);
    // 발주 준비 할 일은 아직 만들지 않는다(T277-291). 없는 것이 아니라 이번에 읽지 못한 할 일이다.
    if (!onSheet && noSupplier) { blocked("missing_supplier", rows, { task: "uncollected" }); continue; }
    const templateExclusions = rows.filter(row => row.reason === template), templateBatch = scope(templateExclusions);
    if (!onSheet && open.length && templateBatch !== undefined) {
      const actual = new Set(templateExclusions.filter(row => row.batch_id === templateBatch).map(row => row.id));
      const found = open.flatMap(id => columns.get(id) ?? []).filter(column => actual.has(column.exclusion_id));
      const latest = templateExclusions.find(row => found.some(column => column.exclusion_id === row.id))?.id;
      const names = [...new Set(found.filter(column => column.exclusion_id === latest).sort((a, b) => a.column_position - b.column_position)
        .map(column => column.header === null || blank.test(column.header) ? `열 ${column.column_position}` : column.header))];
      if (!names.length) undecided("template_columns", rows);
      else blocked("template_required_empty", rows, { missingColumns: names,
        task: first([...(byTarget.get(JSON.stringify(["order_item", item.id])) ?? []).filter(task => task.action === "template_input"), ...open.flatMap(id => byException.get(id) ?? [])]) });
      continue;
    }
    // 판매처 재조회에 성공한 때를 모르면 풀렸는지도 모른다.
    const unresolved = failures.filter(row => row.confirmed === false), unresolvedBatch = scope(unresolved);
    // 다음 발주로 옮긴 것만으로는 빼지 않는다. 다시 실린 발주는 빠진 발주가 아니다(R391).
    if (unresolvedBatch && unresolvedBatch !== "unknown") { blocked("recheck_failed", unresolved, { task: "none" }); continue; }
    const uncertain = [...failures.filter(row => row.confirmed === null), ...unresolvedLegacyByItem.get(item.id) ?? []];
    if (uncertain.length && scope(uncertain) !== undefined) { unknown("recheck_time"); continue; }
    if (unresolvedBatch === "unknown") { unknown("schedule_time"); continue; }
    // 모르는 까닭도 실제 제외된 오늘까지의 차수에서만 근거가 된다.
    // 배수를 읽지 못하면 다른 차수가 준비 중일 때 발주대기 상태가 남을 수 있다(§16.3.1).
    const quantityStillUnknown = item.quantity_unit === "listing" && item.sale_option_id !== null && item.mapping_rule_id === null;
    const unexplained = rows.filter(row => row.reason !== recheck && row.reason !== template
      && (!resolvedByState.has(row.reason) || row.reason === "quantity_unknown" && quantityStillUnknown));
    if (!onSheet && unexplained.length) undecided("exclusion_reason", unexplained);
  }
  return { excluded: Object.keys(gaps).length ? null : orders, excludedGaps: gaps };
}
const listed = (task: TaskFact) => ({ urgent: task.urgent, dueAt: task.dueAt, badgeKind: task.values?.badgeKind ?? null });

/** 발주 파일을 받아 전했는지 묻는 전달실패 발주서. 살아 있는 파일을 받은 기록이 있을 때다. */
async function handedFiles(context: TenantContext, batches: readonly string[]): Promise<Set<string>> {
  if (!batches.length) return new Set();
  return new Set((await sql<{ batch_id: string }>`select f.batch_id from batch_handoff_files f where f.seller_id=${context.sellerId}::uuid and f.superseded_at is null and f.batch_id=any(${[...new Set(batches)]}::uuid[])
    and exists(select 1 from batch_handoff_downloads d where d.seller_id=f.seller_id and d.file_id=f.id)`.execute(context.tx)).rows.map(row => row.batch_id));
}

/** 한 번이라도 공급처에 나간 상품주문. 이행이 전송됨을 거쳤거나 전한 발주서에 남아 있었을 때다. */
async function sentItems(context: TenantContext, items: readonly string[]): Promise<Set<string>> {
  if (!items.length) return new Set();
  return new Set((await sql<{ order_item_id: string }>`select distinct f.order_item_id from fulfillment_runs f where f.seller_id=${context.sellerId}::uuid and f.order_item_id=any(${items}::uuid[]) and (
      f.dispatched_confirmed_at is not null or f.current_shipment_id is not null
      or exists(select 1 from state_events e where e.seller_id=f.seller_id and e.fulfillment_id=f.id and e.domain='fulfillment' and e.to_state='발주전송됨')
      or exists(select 1 from po_lines l join purchase_orders b on b.seller_id=l.seller_id and b.id=l.batch_id
        where l.seller_id=f.seller_id and l.fulfillment_id=f.id and b.delivered_at is not null and (l.ended_at is null or l.ended_at>b.delivered_at)))`.execute(context.tx)).rows.map(row => row.order_item_id));
}

/**
 * 확인 시각에 그 차수에 있던 종료 줄이 가리키는 이행만 옛 재조회 실패에 연결할 수 있다.
 * confirmed는 그 뒤에 판매처를 다시 읽었는지이고, 시각을 모르면 null이다. 발주가 나갔다는 사건도 따로 확인한다.
 */
async function exclusions(context: TenantContext, items: readonly string[]): Promise<Exclusion[]> {
  if (!items.length) return [];
  return (await sql<Exclusion>`select e.id,e.order_item_id,e.line_id,e.batch_id,b.scheduled_at,e.reason,
      legacy.runs as legacy_runs,
      case when isfinite(i.external_observed_at) and isfinite(e.checked_at) then i.external_observed_at>e.checked_at end as confirmed,
      case when e.reason=${recheck} and isfinite(e.checked_at) then exists (
        select 1 from state_events d where d.seller_id=e.seller_id and d.domain='fulfillment'
          and d.fulfillment_id=coalesce(line.fulfillment_id,case when cardinality(legacy.runs)=1 then legacy.runs[1] end)
          and d.transition_id in ('TRN-ORD-08','TRN-ORD-37') and d.occurred_at>=e.checked_at
      ) else false end as dispatched
    from po_exclusions e join purchase_orders b on b.seller_id=e.seller_id and b.id=e.batch_id join order_items i on i.seller_id=e.seller_id and i.id=e.order_item_id
    left join po_lines line on line.seller_id=e.seller_id and line.id=e.line_id and e.reason=${recheck}
    cross join lateral (select array(select distinct l.fulfillment_id from po_lines l
      where e.line_id is null and e.reason=${recheck} and l.seller_id=e.seller_id and l.batch_id=e.batch_id and l.order_item_id=e.order_item_id
        and isfinite(e.checked_at) and l.created_at<=e.checked_at and l.ended_at>=e.checked_at) as runs) legacy
    where e.seller_id=${context.sellerId}::uuid and e.order_item_id=any(${items}::uuid[])
      and (e.override_by is null or e.reason=${template}) and (e.line_id is not null or e.reason=${recheck})
    order by b.scheduled_at desc,b.id desc,e.created_at desc,e.id desc`.execute(context.tx)).rows;
}

/** 열린 양식 예외가 가리키는 빈 칸의 이름. 칸의 값은 읽지 않는다. */
async function emptyColumns(context: TenantContext, exceptions: readonly string[]): Promise<Column[]> {
  if (!exceptions.length) return [];
  return (await sql<Column>`select c.exception_id,c.exclusion_id,c.column_position,
      (select x->>'header' from jsonb_array_elements(v.column_specs) x where (x->>'position')::int=c.column_position limit 1) as header
    from po_exclusion_template_columns c join supplier_template_versions v on v.seller_id=c.seller_id and v.id=c.template_version_id
    where c.seller_id=${context.sellerId}::uuid and c.exception_id=any(${exceptions}::uuid[])`.execute(context.tx)).rows;
}

type Summary = S["HomeExcludedOrders"];
type StoredTask = Pick<Row<"read_snapshot_tasks">, "id" | "urgent" | "due_at" | "badge_kind">;
type Line = Pick<Row<"read_snapshot_excluded_orders">, "product_id" | "listing_source_id" | "listing_external_product_id" | "listing_product_name" | "option_name" | "missing_columns">
  & { reason: S["HomeExcludedReason"]; orders: string; task_ids: string[] | null; uncollected: boolean };
const uncollected: Summary = { state: "uncollected", orderCount: null, items: null, omittedOrderCount: null };

/** 스냅샷에 고정한 빠진 주문을 까닭과 상품(또는 연결 줄), 빠진 칸이 같은 것끼리 묶는다. 할 일은 같은 스냅샷의 목록에 있는 것만 가리킨다. */
export async function readExcludedOrders(context: TenantContext, root: { id: string; excluded_order_count: string | null }, tasks: readonly StoredTask[], products: ReadonlyMap<string, { product_name: string }>): Promise<Summary> {
  if (root.excluded_order_count === null) return uncollected;
  const orderCount = safeInteger(root.excluded_order_count);
  if (orderCount === 0) return { state: "known", orderCount, items: [], omittedOrderCount: 0 };
  const lines = (await sql<Line>`select reason,product_id,listing_source_id,listing_external_product_id,min(listing_product_name) as listing_product_name,option_name,missing_columns,count(*)::text as orders,
      array_agg(distinct task_id) filter(where task_id is not null) as task_ids,bool_or(task_state='uncollected') as uncollected
    from read_snapshot_excluded_orders where seller_id=${context.sellerId}::uuid and snapshot_id=${root.id}::uuid
    group by reason,product_id,listing_source_id,listing_external_product_id,case when listing_external_product_id is null then listing_product_name end,option_name,missing_columns`.execute(context.tx)).rows;
  const taskById = new Map(tasks.map((task, position) => [task.id, { task, position }]));
  const rows = lines.map(line => {
    const name = line.product_id === null ? line.listing_product_name : products.get(line.product_id)?.product_name, ids = line.task_ids ?? [];
    const found = ids.flatMap(id => taskById.get(id) ?? []).sort((a, b) => compareListed({ urgent: a.task.urgent, dueAt: a.task.due_at, badgeKind: a.task.badge_kind }, { urgent: b.task.urgent, dueAt: b.task.due_at, badgeKind: b.task.badge_kind }) || a.position - b.position);
    // 저장한 할 일이 목록에서 빠졌으면(종류를 가르지 못한 할 일) 없는 것이 아니라 읽지 못한 것이다.
    const taskState = found.length ? "available" as const : line.uncollected || ids.length ? "uncollected" as const : "none" as const;
    return { name: name ?? "", key: JSON.stringify([line.listing_source_id, line.listing_external_product_id, line.option_name, line.missing_columns]), row: { displayName: cut(name ?? "", 200), productId: line.product_id, reason: line.reason, orderCount: safeInteger(line.orders),
      ...(line.missing_columns ? { missingColumnNames: line.missing_columns } : {}), taskState, taskId: found[0]?.task.id ?? null } };
  });
  // 이름이 비었으면 무엇이 빠졌는지 말할 수 없고, 그 줄만 빼면 합이 맞지 않는다.
  if (rows.some(({ name }) => name.trim() === "")) return uncollected;
  rows.sort((a, b) => excludedReasons.indexOf(a.row.reason) - excludedReasons.indexOf(b.row.reason) || b.row.orderCount - a.row.orderCount || scalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC"))
    || scalarCompare(a.row.productId ?? "", b.row.productId ?? "") || scalarCompare(a.key, b.key));
  const items = rows.slice(0, 100).map(({ row }) => row);
  return { state: "known", orderCount, items, omittedOrderCount: orderCount - items.reduce((sum, row) => sum + row.orderCount, 0) };
}
