import assert from "node:assert/strict";
import type pg from "pg";
import { flush, id, insert } from "./g11-fixture.ts";
import { move, now, type Row } from "./manual-handoff-fixture.ts";
import { columns, fixture, publish, templateContext } from "./supplier-template-test.ts";

// T277-321 연결 배수(DB.md §16.5)의 시험 동작. 서버가 지킬 순서를 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
export const one = async (db: pg.Client, sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];
type Base = Awaited<ReturnType<typeof fixture>>;
export type Rule = { listing_id: string | null; mapping_rule_id: string };
export type Method = "direct" | "paste" | "excel" | "form";
export type Sale = { unit?: string; quantity: number; rule?: { listing_id: string | null; mapping_rule_id: string | null } | null; option?: string | null };
export type Item = { item: string; run: string; line: string };

/** 판매 옵션 하나의 구성은 낱개 3개다. 두 수량을 모두 싣고 필수 칸은 없는 양식을 쓴다. */
export async function ground(db: pg.Client) {
  const a = await fixture(db); await db.query("UPDATE option_components SET units=3 WHERE sale_option_id=$1", [a.option]);
  await publish(db, a.supplier, undefined, columns().map(c => ({ ...c, required: false }))); await flush(db); return a;
}
export async function rule(db: pg.Client, a: Base, multiplier: unknown, option = a.option, listing?: Rule): Promise<Rule> {
  const key = listing ? (await one(db, "SELECT external_product_id k FROM sales_listings WHERE id=$1", [listing.listing_id])).k as string : id();
  const listing_id = listing?.listing_id ?? await insert(db, "sales_listings", { seller_id: a.seller, sales_source_id: a.source, source_listing_key: key, external_product_id: key, product_name_raw: "합성", option_text_raw: "합성", mapping_state: "발견됨" });
  return { listing_id, mapping_rule_id: await insert(db, "mapping_rules", { seller_id: a.seller, listing_id, sales_source_id: a.source, external_product_id: key, option_text_exact: "합성", sale_option_id: option, quantity_multiplier: multiplier, revision: listing ? 2 : 1, approved_by: a.user, approved_at: new Date() }) };
}
export const retire = (db: pg.Client, r: Rule) => db.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [r.mapping_rule_id]);
/** 단위와 연결을 적은 상품주문 한 줄. unit을 주지 않으면 열을 적지 않는다(옛 판). */
export const orderItem = (db: pg.Client, a: Base, order: string, s: Sale) => insert(db, "order_items", { seller_id: a.seller, order_id: order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: s.option === undefined ? a.option : s.option, ...s.rule, quantity: s.quantity, ...(s.unit === undefined ? {} : { quantity_unit: s.unit }),
  name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
export const intake = (db: pg.Client, a: Base, method: Method) => insert(db, "intakes", { seller_id: a.seller, sales_source_id: a.source, intake_method: method, received_at: new Date(), state: "접수됨" });
export const orderOf = (db: pg.Client, a: Base, from: string | null) => insert(db, "orders", { seller_id: a.seller, sales_source_id: a.source, intake_id: from, external_order_id: id(), origin: from ? "intake" : "channel", ordered_at: new Date() });
/** 접수를 주문으로 등록하고 상품주문을 넣는다. from이 없으면 판매처 수집이다. */
export async function register(db: pg.Client, a: Base, from: string | null, sales: Sale[]) {
  const order = await orderOf(db, a, from), items: string[] = []; for (const s of sales) items.push(await orderItem(db, a, order, s));
  if (from) {
    const was = (await one(db, "SELECT state FROM intakes WHERE id=$1", [from])).state as string, at = await now(db);
    const v = (await one(db, "UPDATE intakes SET state='등록됨',version=version+1,registered_order_id=$2,seller_confirmed_at=$3,payment_confirmed_at=$3 WHERE id=$1 RETURNING version", [from, order, at])).version as string;
    await insert(db, "state_events", { seller_id: a.seller, domain: "intake", intake_id: from, transition_id: was === "접수됨" ? "TRN-INT-08" : "TRN-INT-04", from_state: was, to_state: "등록됨", aggregate_version: v, actor_type: "owner", actor_id: a.user, occurred_at: at, policy_revision: "T277-321", correlation_id: id() });
  }
  return { order, items };
}
/** 주문서 링크로 산 접수. 산 연결마다 한 줄이다. 등록은 다음 transaction에서만 할 수 있다. */
export async function bought(db: pg.Client, a: Base, picks: { rule: Rule; quantity: number }[]) {
  const form = await insert(db, "order_forms", { seller_id: a.seller, created_by_user_id: a.user, title: "합성", token_hash: id() }), lines: string[] = [];
  for (const [position, p] of picks.entries()) lines.push(await insert(db, "order_form_lines", { seller_id: a.seller, form_id: form, listing_id: p.rule.listing_id, sale_option_id: a.option, position }));
  const receipt = (await one(db, "SELECT so_insert_command_receipt('public_form',$1,'submitPublicOrderForm',$2,'합성') id", [form, id()])).id as string;
  const key = await insert(db, "intakes", { seller_id: a.seller, sales_source_id: a.source, order_form_id: form, submission_receipt_id: receipt, intake_method: "form", received_at: new Date(), state: "접수됨" });
  for (const [n, p] of picks.entries()) await insert(db, "intake_lines", { seller_id: a.seller, intake_id: key, order_form_id: form, source_form_line_id: lines[n], sale_option_id: a.option, row_number: n + 1, quantity: p.quantity, form_display_price_krw: null, field_errors: {}, field_confidence: {} });
  await db.query("UPDATE intakes SET state='확인필요',version=1 WHERE id=$1", [key]);
  await insert(db, "state_events", { seller_id: a.seller, domain: "intake", intake_id: key, transition_id: "TRN-INT-01", from_state: "접수됨", to_state: "확인필요", aggregate_version: 1, actor_type: "public_form", actor_id: form, occurred_at: new Date(), policy_revision: "T277-321", correlation_id: id() });
  await db.query("UPDATE command_receipts SET status='succeeded',completed_at=clock_timestamp(),response_ref=jsonb_build_object('httpStatus',201,'resourceId',$2::text,'jobIds','[]'::jsonb,'errors','[]'::jsonb) WHERE id=$1", [receipt, key]);
  await flush(db); return key;
}
let slot = 0;
/** 주문들을 새 발주서에 담는다. */
export async function load(db: pg.Client, a: Base, items: string[], more: Row = {}, runs: string[] = []) {
  const supplier = (more.supplier_id ?? a.supplier) as string, placed: Item[] = [];
  const batch = await insert(db, "purchase_orders", { seller_id: a.seller, supplier_id: supplier, scheduled_at: new Date(Date.UTC(2026, 11, 14, 1, 0, 0, slot++)), channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림", ...more });
  for (const [n, item] of items.entries()) {
    const run = runs[n] ?? await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
    await move(db, a.seller, "ORD-01", run);
    const line = await insert(db, "po_lines", { seller_id: a.seller, batch_id: batch, fulfillment_id: run, order_item_id: item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: (await one(db, "SELECT quantity q FROM order_items WHERE id=$1", [item])).q, supplier_id: supplier });
    await insert(db, "po_assignments", { seller_id: a.seller, order_item_id: item, fulfillment_id: run, batch_id: batch, line_id: line }); placed.push({ item, run, line });
  }
  return { batch, placed };
}
export const form = async (db: pg.Client, batch: string) => (await one(db, "SELECT so_create_batch_template_snapshot(id,mutation_revision) s FROM purchase_orders WHERE id=$1", [batch])).s as string;
/** 확정하고 보내기를 시작한다. snap이 없으면 양식 없는 공급처다. */
export async function freeze(db: pg.Client, a: Base, batch: string, snap: string | null, name = "PO-03") {
  await move(db, a.seller, name, batch, { set: { template_snapshot_id: snap, template_revision: snap ? (await one(db, "SELECT template_revision r FROM batch_template_snapshots WHERE id=$1", [snap])).r : 0, frozen_at: await now(db) } });
}
/** 발주서의 줄마다 `주문 수량/낱개 수량/줄에 남은 배수`. 양식이 없으면 앞의 둘은 -이다. */
export async function read(db: pg.Client, placed: Item[], batch: string) {
  const rows = (await db.query("SELECT l.id,s.order_quantity_text o,s.unit_quantity_text u,l.mapping_multiplier m FROM po_lines l LEFT JOIN batch_template_line_snapshots s ON s.line_id=l.id AND s.snapshot_id=(SELECT template_snapshot_id FROM purchase_orders WHERE id=$1) WHERE l.batch_id=$1", [batch])).rows;
  return placed.map(p => { const r = rows.find(x => x.id === p.line); assert(r); return `${r.o ?? "-"}/${r.u ?? "-"}/${r.m ?? "-"}`; }).join(" ");
}
/** 담고, 양식을 만들고, 확정해서 읽는다. */
export async function send(db: pg.Client, a: Base, items: string[], more: Row = {}, bare = false) {
  const { batch, placed } = await load(db, a, items, more); await flush(db); await move(db, a.seller, "PO-01", batch);
  await freeze(db, a, batch, bare ? null : await form(db, batch)); await flush(db); return { batch, placed, seen: await read(db, placed, batch) };
}
export const as = (db: pg.Client, a: Base, role = "sellerorder_app") => templateContext(db, a, role);
/** 줄 하나를 발주에서 뺀다. */
export const leave = (db: pg.Client, a: Base, batch: string, i: Item, more: Row = {}) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, line_id: i.line, reason: "연결 확인 필요", checked_at: new Date(), ...more });
/** 뺀 줄을 판매자가 되살린다. */
export const revive = (db: pg.Client, a: Base, i: Item) => db.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE line_id=$1", [i.line, a.user]);
