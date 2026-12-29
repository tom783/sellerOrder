import { sql, type Selectable } from "kysely";
import type { Database } from "@sellerorder/db";
import type { TenantContext } from "./transaction.ts";
import type { SourceFacts } from "./read-source.ts";
import { cut, deadlineWhen, finiteDate, isDateOnly } from "./home-task-facts.ts";
import { scalarCompare } from "./read-request.ts";
import { safeInteger, type S } from "./read-model.ts";
import { ApiError } from "./problem.ts";
import { orderNextDispatches } from "./home-next-dispatch.ts";

type Task = Selectable<Database["read_snapshot_tasks"]>;
type Detail = S["HomeTaskDetail"];
type Extra = { detail?: Detail; salesChannels?: S["HomeSalesChannel"][] | null };

/** 상품과 연결되지 않은 할 일의 연결 줄. 스냅샷에 고정한 이름이다. 계약이 담지 못하는 옵션이면 undefined다. */
export function taskListing(row: Task): S["HomeTaskListing"] | undefined {
  if (row.relation !== "unlinked_sale" && row.relation !== "unlinked_claim" || row.listing_source_id === null || row.option_name === null || row.option_name.length > 500) return undefined;
  const external = row.listing_external_product_id, name = row.listing_product_name!;
  if (external === null && name.length > 200) return undefined;
  return { salesSourceId: row.listing_source_id, productName: cut(name, 200), optionName: row.option_name, listingIdentity: external === null
    ? { kind: "product_name", externalProductId: null, productNameRaw: name, optionText: row.option_name }
    : { kind: "external_product_id", externalProductId: external, productNameRaw: null, optionText: row.option_name } };
}

/** 저장된 답은 공급처가 없다는 표시로도 쓰인다. 답을 보이는 종류는 품절과, 출고를 막거나 이미 나간 취소뿐이다. */
const answers = (row: Task) => row.action_key === "supplier_resolution" || row.claim_type === "cancel" && (row.claim_task === "cancel_before_shipping" || row.claim_task === "already_shipped");
const asksSupplier = new Set(["cancel_before_shipping", "cancel_while_sending", "canceled_shipment", "collection_notice", "collection_delayed", "shipment_resume_notice", "send_back_to_customer"]);
function showsSupplier(row: Task) {
  if (row.relation === "unlinked_claim") return false;
  // 교환 확인에서 공급처가 재발송을 보냈을 때만 공급처를 주고, 읽지 못하면 null이다(API.md §23).
  if (row.claim_task === "claim_check") return row.replacement_state === "shipped";
  // 물건을 돌려보내는 일은 답이 아니라 그 물건을 보낸 길로 정한다. 답은 다른 이행의 것일 수 있다(R446).
  if (row.claim_task === "send_back_to_customer") return row.send_back_self_ship !== true;
  if (row.supplier_answer_state === "self_ship" || row.supplier_answer_state === "before_order") return false;
  return row.claim_task !== null && asksSupplier.has(row.claim_task) || row.target_kind === "batch" || ["supplier_resolution", "template_input", "tracking_input"].includes(row.action_key);
}
/** 앱으로 알릴 수 없는 까닭을 주는 클레임 할 일. 송장 확인은 따로 정한다. */
const outsideTasks = new Set(["cancel_before_shipping", "collection_notice", "shipment_resume_notice"]);
const showsShipment = (row: Task) => row.badge_kind === "tracking_check" || row.badge_kind === "tracking_apply_check" || row.claim_task === "already_shipped" || row.claim_task === "canceled_shipment";
const missingBadges = new Set(["missing_supplier", "missing_order_time", "missing_item_name", "missing_sku"]);
const showsWaiting = (row: Task) => row.relation === "unlinked_sale" || row.badge_kind === "connection_check";
/** 재고와 거래처 상품, 발주서의 할 일에는 판매채널 줄이 없다. */
const showsChannels = (row: Task) => ["mapping_group", "order_item", "claim", "collection_scope", "operation_scope", "connection"].includes(row.target_kind) || row.action_key === "supplier_item_name_missing";

type Order = { id: string; source_id: string; kind: string; label: string; number: string };
type Shipment = { id: string; carrier_code: string; tracking_number_raw: string; tracking_number_key: string; observed_at: Date; revision: string; source: string };
type Duplicate = { key: string; item_id: string; kind: string; number: string; uploaded: boolean | null };
type Listed = { id: string; product_name_raw: string; option_text_raw: string; read: boolean };
const shipmentSources: readonly string[] = ["portal", "seller", "file", "platform"];
const orderNumber = (order: Pick<Order, "kind" | "number">) => order.kind === "manual" ? null : order.number.length >= 1 && order.number.length <= 100 ? order.number : undefined;

/** 돌려보내기 상세에 필요한 주문만 지금 시각으로 확인한다. TRN-ORD-49는 처음부터 수취인을 수집하지 않은 근거다. */
async function recipientMasking(context: TenantContext, itemIds: string[]): Promise<Map<string, boolean | null>> {
  if (!itemIds.length) return new Map();
  const { rows } = await sql<{ id: string; masked: boolean | null }>`
    with checked_at as materialized (select clock_timestamp() as at)
    select i.id, case
      when exists (
        select 1 from fulfillment_runs f join state_events e on e.seller_id=f.seller_id and e.fulfillment_id=f.id
        where f.seller_id=i.seller_id and f.order_item_id=i.id and f.kind='primary'
          and e.domain='fulfillment' and e.transition_id='TRN-ORD-49'
      ) then false
      when r.order_item_id is not null then r.masked_at is not null or coalesce(r.mask_due_at<=checked_at.at, false)
    end as masked
    from order_items i cross join checked_at
    left join order_recipients r on r.seller_id=i.seller_id and r.order_item_id=i.id
    where i.seller_id=${context.sellerId}::uuid and i.id=any(${itemIds}::uuid[])`.execute(context.tx);
  return new Map(rows.map(row => [row.id, row.masked]));
}

/**
 * 한 쪽에 보일 할 일의 상세(API.md §21, DB.md §30). 판정은 스냅샷에 고정한 열로 하고, 이름과 송장처럼 읽을 때의 값만 여기서 묶어 읽는다.
 * 이 값들을 모르는 서버가 만든 행(facts_version이 NULL)에는 상세를 주지 않는다.
 */
export async function homeTaskDetails(context: TenantContext, facts: SourceFacts, rows: readonly Task[]): Promise<Map<string, Extra>> {
  const seller = context.sellerId, known = rows.filter(row => row.facts_version !== null), ids = (values: readonly (string | null)[]) => [...new Set(values.flatMap(value => value ?? []))];
  const claimTargets = ids(rows.map(row => row.target_kind === "claim" ? row.target_id : null));
  const claimItems = new Map(claimTargets.length ? (await context.tx.selectFrom("claims").select(["id", "order_item_id"]).where(sql<boolean>`id = any(${claimTargets}::uuid[])`).execute()).map(row => [row.id, row.order_item_id]) : []);
  const itemOf = (row: Task) => row.target_kind === "order_item" ? row.target_id! : row.target_kind === "claim" ? claimItems.get(row.target_id!) : undefined;
  const evidence = ids(rows.flatMap(row => row.action_key === "supplier_item_name_missing" ? row.exception_ids : []));
  const evidenceItems = new Map(evidence.length ? (await context.tx.selectFrom("exceptions").select(["id", "cause_id"]).where("cause_domain", "=", "order_item")
    .where(sql<boolean>`id = any(${evidence}::uuid[])`).execute()).map(row => [row.id, row.cause_id]) : []);
  const itemIds = ids([...rows.map(row => itemOf(row) ?? null), ...evidenceItems.values()]);
  const orders = new Map(itemIds.length ? (await sql<Order>`select i.id,s.id as source_id,s.kind,s.label,o.external_order_id as number from order_items i
    join orders o on o.seller_id=i.seller_id and o.id=i.order_id join sales_sources s on s.seller_id=i.seller_id and s.id=i.sales_source_id
    where i.seller_id=${seller}::uuid and i.id=any(${itemIds}::uuid[])`.execute(context.tx)).rows.map(row => [row.id, row]) : []);
  const connectionSource = new Map(facts.connections.map(connection => [connection.id, connection.sales_source_id]));
  const suppliers = ids(known.flatMap(row => [showsSupplier(row) ? row.detail_supplier_id : null, row.prior_return_supplier_id]));
  const supplierNames = new Map(suppliers.length ? (await context.tx.selectFrom("suppliers").select(["id", "name"]).where(sql<boolean>`id = any(${suppliers}::uuid[])`).execute()).map(row => [row.id, row.name]) : []);
  const shipmentIds = ids(known.map(row => showsShipment(row) ? row.shipment_id : null));
  const shipments = new Map(shipmentIds.length ? (await sql<Shipment>`select id,carrier_code,tracking_number_raw,tracking_number_key,observed_at,revision,source from shipments
    where seller_id=${seller}::uuid and id=any(${shipmentIds}::uuid[])`.execute(context.tx)).rows.map(row => [row.id, row]) : []);
  const duplicates = await duplicateShipments(context, known.flatMap(row => row.badge_kind === "tracking_check" && row.shipment_id ? shipments.get(row.shipment_id)?.tracking_number_key ?? [] : []));
  const uploads = await uploadTimes(context, ids(known.map(row => row.badge_kind === "tracking_apply_check" ? row.shipment_id : null)));
  const listings = await readListings(context, facts, ids(known.flatMap(row => row.badge_kind === "connection_check" ? row.listing_ids : [])));
  const exceptionSupplier = new Map(facts.exceptions.map(exception => [exception.id, exception.supplier_id]));
  // 빈칸을 채울 양식의 공급처는 그 예외에 적혀 있다. 여럿이거나 예외가 이미 닫혔으면 어느 일정인지 모른다.
  const sheets = await orderNextDispatches(context, known.flatMap(row => {
    if (row.action_key !== "template_input") return [];
    const own = new Set(row.exception_ids.map(id => exceptionSupplier.get(id) ?? null));
    return [{ key: row.id, item: row.target_id!, supplier: own.size === 1 ? [...own][0]! : null }];
  }), new Date(facts.asOf));
  const sourceIds = ids(rows.map(row => row.target_kind === "mapping_group" ? row.listing_source_id : ["collection_scope", "operation_scope", "connection"].includes(row.target_kind) ? connectionSource.get(row.target_id!) ?? null : null));
  const sourceNames = new Map(sourceIds.length ? (await context.tx.selectFrom("sales_sources").select(["id", "label"]).where(sql<boolean>`id = any(${sourceIds}::uuid[])`).execute()).map(row => [row.id, row.label]) : []);
  const masking = await recipientMasking(context, ids(known.map(row => row.claim_task === "send_back_to_customer" ? itemOf(row) ?? null : null)));
  const selling = new Map([...facts.products, ...(facts.archivedProducts ?? [])].map(product => [product.id, product.sellingSources]));

  /** 판매처를 찾지 못했거나 이름을 계약이 담지 못하면 일부만 주지 않고 모름이다. */
  const channels = (found: readonly ({ id: string; label: string } | undefined)[]): S["HomeSalesChannel"][] | null => {
    const names = new Map(found.flatMap(source => source ? [[source.id, source.label] as const] : []));
    if (!names.size || names.size > 100 || found.includes(undefined) || [...names.values()].some(name => name.length < 1 || name.length > 80)) return null;
    return [...names].map(([salesSourceId, name]) => ({ salesSourceId, name })).sort((a, b) => scalarCompare(a.name.normalize("NFC"), b.name.normalize("NFC")) || scalarCompare(a.salesSourceId, b.salesSourceId));
  };
  const orderSource = (id: string | undefined) => { const order = id ? orders.get(id) : undefined; return order && { id: order.source_id, label: order.label }; };
  const source = (id: string | null | undefined) => { const label = id ? sourceNames.get(id) : undefined; return id && label !== undefined ? { id, label } : undefined; };
  const channelsOf = (row: Task) => {
    if (row.target_kind === "mapping_group") return channels([source(row.listing_source_id)]);
    if (row.target_kind === "order_item" || row.target_kind === "claim") return channels([orderSource(itemOf(row))]);
    if (row.action_key !== "supplier_item_name_missing") return channels([source(connectionSource.get(row.target_id!))]);
    const items = row.exception_ids.flatMap(id => evidenceItems.get(id) ?? []);
    return items.length ? channels(items.map(orderSource)) : selling.get(row.product_ids[0]!) ?? null;
  };
  const shipmentOf = (row: Task): S["HomeTaskShipment"] | null => {
    const value = row.shipment_id ? shipments.get(row.shipment_id) : undefined;
    // 판매처에서 읽은 송장은 판매처가 이미 발송 처리했다는 확인과 함께만 말할 수 있다. 그 확인은 T277-242가 저장한다.
    if (!value || row.order_revision === null || value.source === "marketplace" || ![value.carrier_code, value.tracking_number_raw].every(text => text.length >= 1 && text.length <= 100)) return null;
    return { carrierCode: value.carrier_code, trackingNumber: value.tracking_number_raw, receivedAt: finiteDate(value.observed_at)?.toISOString() ?? null, shipmentRevision: safeInteger(value.revision), orderRevision: safeInteger(row.order_revision),
      ...(shipmentSources.includes(value.source) ? { source: value.source as NonNullable<S["HomeTaskShipment"]["source"]> } : {}),
      ...(row.badge_kind === "tracking_apply_check" ? { uploadedAt: uploads.get(value.id)?.toISOString() ?? null } : {}) };
  };
  const trackingIssue = (row: Task): S["HomeTaskTrackingIssue"] => {
    const value = row.shipment_id ? shipments.get(row.shipment_id) : undefined, others = value ? (duplicates.get(value.tracking_number_key) ?? []).filter(other => other.item_id !== row.target_id) : [];
    const listed = others.map(other => ({ orderItemId: other.item_id, orderNumber: orderNumber(other), uploaded: other.uploaded }));
    // 겹친 주문을 다 말할 수 없으면 까닭도 말하지 않는다. 겹치지 않았으면 형식과 택배사 가운데 무엇이 틀렸는지는 아직 저장되지 않는다.
    const complete = listed.length > 0 && listed.length <= 100 && listed.every(other => other.orderNumber !== undefined);
    // 연결로 전한 발주에서 틀린 송장을 앱이 요청했는지는 거래 연결을 저장하는 T277-144가 연다. 그 전에는 connected_supplier를 말하지 않는다.
    const sentBy = row.supplier_answer_state === "self_ship" ? "seller" as const : row.detail_supplier_id !== null ? "unregistered_supplier" as const : null;
    return { reason: complete ? "duplicate" : null, sentBy, duplicates: complete ? listed as NonNullable<S["HomeTaskTrackingIssue"]["duplicates"]> : null };
  };
  const connectionCheck = (row: Task): S["HomeTaskConnectionCheck"] | null => {
    const members = row.listing_ids.map(id => listings.get(id)), name = row.listing_product_name, option = row.option_name;
    // 마지막 목록 읽기가 실패했거나 목록에서 사라졌으면 지금 값을 읽지 못한 것이다. 옛 값이나 빈 글로 채우지 않는다(R447).
    if (name === null || option === null || name.length > 500 || option.length > 500 || !members.length || !members.every(member => member?.read)
      || new Set(members.map(member => member!.product_name_raw)).size > 1 || new Set(members.map(member => member!.option_text_raw)).size > 1) return null;
    // 까닭과 마지막으로 확인한 때의 이름은 T277-272가 저장한다.
    return { reason: null, productName: { before: null, now: name }, optionName: { before: null, now: option } };
  };
  /** 앞 물건. null은 보일 줄이 없는 것이고, 확인하지 못했거나 받은 공급처의 이름을 찾지 못하면 필드를 뺀다. */
  const priorReturn = (row: Task): Detail["priorReturn"] => {
    if (row.prior_return_type === null) return undefined;
    if (row.prior_return_type === "none") return null;
    const claimType = row.prior_return_type as "return" | "exchange", supplier = row.prior_return_supplier_id, name = supplier ? supplierNames.get(supplier) : undefined;
    return row.prior_return_self_ship ? { claimType } : name ? { claimType, supplier: { supplierId: supplier!, name: cut(name, 200) } } : undefined;
  };
  const detailOf = (row: Task): Detail => {
    const detail: Detail = {}, item = itemOf(row);
    if (item) { const order = orders.get(item); if (!order) throw new ApiError("INVALID_CURSOR"); const number = orderNumber(order); if (number !== undefined) detail.orderNumber = number; }
    if (row.category === "클레임") {
      detail.claimState = row.claim_state as Detail["claimState"]; detail.claimTask = row.claim_task as Detail["claimTask"];
      const claim = row.target_kind === "claim" ? row.target_id : row.claim_id;
      if (claim) detail.claimId = claim;
    }
    if (showsSupplier(row)) { const name = row.detail_supplier_id ? supplierNames.get(row.detail_supplier_id) : undefined; detail.supplier = name ? { supplierId: row.detail_supplier_id!, name: cut(name, 200) } : null; }
    if (answers(row) || row.claim_type === "cancel" && row.claim_task === null) {
      const state = answers(row) ? row.supplier_answer_state as S["HomeTaskSupplierAnswer"]["state"] | null : null;
      // 답의 까닭은 T277-267이 저장한다. 모르는 까닭을 품절로 채우지 않는다.
      detail.supplierAnswer = state && { state, result: row.supplier_answer_result as S["HomeTaskSupplierAnswer"]["result"], answeredAt: row.supplier_answered_at?.toISOString() ?? null, reasonCode: null, reasonText: null };
    }
    if (row.badge_kind && missingBadges.has(row.badge_kind)) detail.missingFields = row.missing_fields as Detail["missingFields"];
    if (showsWaiting(row)) {
      const earliest = row.earliest_shipping_due_at;
      detail.waitingOrderCount = row.waiting_order_count === null ? null : safeInteger(row.waiting_order_count);
      detail.earliestShippingDeadline = earliest && deadlineWhen(earliest, isDateOnly(earliest));
    }
    if (row.badge_kind === "connection_check") detail.connectionCheck = connectionCheck(row);
    // 거래처 상품의 연결과 바뀐 내용은 T277-155가 저장한다. 연결을 모르면 changes만 null로 줄 수 없어 전체가 모름이다(R447).
    if (row.badge_kind === "supply_product_changed" || row.badge_kind === "supply_connection_removed") detail.supplyLink = null;
    if (showsShipment(row)) detail.shipment = shipmentOf(row);
    if (row.badge_kind === "tracking_check") {
      const issue = detail.trackingIssue = trackingIssue(row);
      // sentBy와 같은 때의 값이어야 한다. 직접 보낸 주문에는 없다. 연결을 저장하면(T277-144) 고정한 열(T277-313)로 바꾼다.
      if (issue.sentBy !== "seller") detail.sentOutsideConnection = issue.sentBy === null ? null : false;
    }
    if (row.claim_task === "already_shipped") detail.marketplaceDispatched = row.marketplace_dispatched;
    if (row.claim_task === "claim_check" && row.claim_type === "exchange") detail.replacement = row.replacement_state;
    if (row.claim_task === "send_back_to_customer") detail.recipientMasked = item ? masking.get(item) ?? null : null;
    if (showsSupplier(row) && row.claim_task !== null && outsideTasks.has(row.claim_task)) detail.sentOutsideConnection = row.sent_outside_connection;
    if (row.claim_task === "collection_notice" || row.claim_task === "collection_delayed") { const prior = priorReturn(row); if (prior !== undefined) detail.priorReturn = prior; }
    if (row.action_key === "template_input") detail.nextDispatch = sheets.get(row.id)!;
    if (row.action_key === "collection_retry") detail.lastCollectedAt = row.last_collected_at?.toISOString() ?? null;
    return detail;
  };
  return new Map(rows.map(row => {
    const detail = row.facts_version === null ? {} : detailOf(row);
    return [row.id, { ...(Object.keys(detail).length ? { detail } : {}), ...(showsChannels(row) ? { salesChannels: channelsOf(row) } : {}) }];
  }));
}

/** 같은 송장번호를 지금 쓰는 상품주문. 고쳐진 옛 송장은 겹친 것이 아니다. 판매처에 올라갔는지는 이행의 상태로 안다. */
async function duplicateShipments(context: TenantContext, keys: readonly string[]) {
  const result = new Map<string, Duplicate[]>();
  if (!keys.length) return result;
  for (const row of (await sql<Duplicate>`select h.tracking_number_key as key,i.id as item_id,s.kind,o.external_order_id as number,
      case when bool_or(f.dispatched_confirmed_at is not null or f.state='발송처리완료') then true when bool_and(f.state in ('송장수령','송장오류')) then false end as uploaded
    from shipments h join fulfillment_runs f on f.seller_id=h.seller_id and f.id=h.fulfillment_id and f.current_shipment_id=h.id
    join order_items i on i.seller_id=f.seller_id and i.id=f.order_item_id join orders o on o.seller_id=i.seller_id and o.id=i.order_id join sales_sources s on s.seller_id=i.seller_id and s.id=i.sales_source_id
    where h.seller_id=${context.sellerId}::uuid and h.superseded_at is null and h.tracking_number_key=any(${[...new Set(keys)]}::text[])
    group by h.tracking_number_key,i.id,s.kind,o.external_order_id order by i.id`.execute(context.tx)).rows) result.set(row.key, [...result.get(row.key) ?? [], row]);
  return result;
}

/** 송장마다 판매처에 올리기 시작한 때. 고쳐 올린 송장은 가장 나중 작업의 첫 시도다. */
async function uploadTimes(context: TenantContext, ids: readonly string[]): Promise<Map<string, Date>> {
  if (!ids.length) return new Map();
  const { rows } = await sql<{ id: string; at: Date | null }>`select distinct on (h.id) h.id,a.started_at as at from shipments h
    join job_input_targets t on t.seller_id=h.seller_id and t.fulfillment_id=h.fulfillment_id and t.shipment_id=h.id
    join jobs j on j.seller_id=t.seller_id and j.id=t.job_id and j.kind in ('shipment.write','shipment.update')
    join lateral (select min(x.started_at) as started_at from job_attempts x where x.seller_id=j.seller_id and x.job_id=j.id) a on a.started_at is not null
    where h.seller_id=${context.sellerId}::uuid and h.id=any(${ids}::uuid[]) order by h.id,a.started_at desc`.execute(context.tx);
  return new Map(rows.flatMap(row => { const at = finiteDate(row.at); return at ? [[row.id, at] as const] : []; }));
}

/** 판매 줄의 지금 원문을 읽었는지. 그 줄이 목록에 있고, 판매처의 상품 목록을 홈이 최근 값으로 볼 때다(R471). */
async function readListings(context: TenantContext, facts: SourceFacts, ids: readonly string[]): Promise<Map<string, Listed>> {
  if (!ids.length) return new Map();
  const rows = await context.tx.selectFrom("sales_listings").select(["id", "sales_source_id", "product_name_raw", "option_text_raw", "observed_at", "missing_since"]).where(sql<boolean>`id = any(${ids}::uuid[])`).execute();
  return new Map(rows.map(row => [row.id, { ...row, read: row.observed_at !== null && row.missing_since === null && facts.listedNow.has(row.sales_source_id) }]));
}
