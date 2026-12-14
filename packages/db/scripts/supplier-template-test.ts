import assert from "node:assert/strict";
import type pg from "pg";
import { costSubject } from "./cost-test-fixture.ts";
import { id, insert, flush } from "./g11-fixture.ts";
import { outcome } from "./g11-test-env.ts";

export const layout = { header_height_pt: 24, body_height_pt: 18 };
export const style = {
  font: { name: "맑은 고딕", size_pt: 11, bold: false, italic: false, strike: false, underline: "none", color_argb: null },
  fill: { pattern: "none", foreground_argb: null, background_argb: null },
  border: Object.fromEntries(["left", "right", "top", "bottom"].map(k => [k, { line: "none", color_argb: null }])),
  alignment: { horizontal: "general", vertical: "bottom", wrap_text: false, shrink_to_fit: false, justify_last_line: false, indent: 0, text_rotation: 0, reading_order: 0 },
};
export function columns(count = 10) {
  return Array.from({ length: count }, (_, i) => ({ position: i + 1, header: `머리글${i + 1}`, hidden: count === 22 && [14, 15].includes(i), width_chars: 16,
    style: { header: { ...structuredClone(style), fill: { pattern: "solid", foreground_argb: "FFFFFF00", background_argb: null } }, body: structuredClone(style) },
    binding: i === 0 ? "supplier_item_name" : i === 1 ? "order_quantity" : i === 2 ? "unit_quantity" : i === 3 ? "delivery_memo" : i === 4 ? "constant" : i === 5 ? "purchase_order_date" : "blank",
    required: i === 0 || i === 3, constant_value: i === 4 ? "01000001234" : null, date_display: i === 5 ? "yyyy-MM-dd" : null }));
}
export async function templateContext(db: pg.Client, who: { seller: string | null; user: string }, role = "sellerorder_app") {
  assert(["sellerorder_owner", "sellerorder_app"].includes(role));
  await db.query(`SET LOCAL ROLE ${role}`);
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.seller, who.user]);
}
export async function revision(db: pg.Client, table: string, key: string) {
  assert(["suppliers", "sale_options", "purchase_orders"].includes(table));
  return (await db.query(`SELECT mutation_revision FROM ${table} WHERE id=$1`, [key])).rows[0].mutation_revision as string;
}
export async function publish(db: pg.Client, supplier: string, expected?: string, cols = columns(), format = 1) {
  return (await db.query("SELECT so_publish_supplier_template($1,$2,$3,$4,$5) id", [supplier, expected ?? await revision(db, "suppliers", supplier), layout, JSON.stringify(cols), format])).rows[0].id as string;
}
export async function fixture(db: pg.Client) {
  const who = await costSubject(db); await templateContext(db, who, "sellerorder_owner");
  const supplier = await insert(db, "suppliers", { seller_id: who.seller, name: "양식 합성 공급처", kind: "supplier", contact_ref: "기존 불투명 참조", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "기존 규칙" });
  const secondSupplier = await insert(db, "suppliers", { seller_id: who.seller, name: "다른 공급처", kind: "supplier", contact_ref: "별도 참조", delivery_channel: "manual", send_mode: "manual", confirmation_due_rule: "기존 규칙" });
  await db.query("UPDATE products SET default_supplier_id=$1 WHERE id=$2", [supplier, who.product]);
  const sku = await insert(db, "skus", { seller_id: who.seller, code: id(), name: "SKU 후보는 자동확정 안 함", supplier_id: supplier, supplier_item_code: "별도-품목코드" });
  await insert(db, "option_components", { seller_id: who.seller, sale_option_id: who.option, sku_id: sku, units: 2 });
  const source = await insert(db, "sales_sources", { seller_id: who.seller, kind: "manual", label: "양식 합성" });
  const order = await insert(db, "orders", { seller_id: who.seller, sales_source_id: source, external_order_id: id(), origin: "manual", ordered_at: new Date() });
  const item = await insert(db, "order_items", { seller_id: who.seller, order_id: order, sales_source_id: source, external_order_item_id: "000" + id(), sale_option_id: who.option, quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const fulfillment = await insert(db, "fulfillment_runs", { seller_id: who.seller, order_item_id: item, supplier_id: supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  const batch = await insert(db, "purchase_orders", { seller_id: who.seller, supplier_id: supplier, scheduled_at: "2026-12-14T15:00:00Z", channel_snapshot: "manual", mode_snapshot: "manual", template_revision: 0, send_idempotency_key: id(), state: "차수열림" });
  const line = await insert(db, "po_lines", { seller_id: who.seller, batch_id: batch, fulfillment_id: fulfillment, order_item_id: item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: supplier });
  await flush(db);
  return { ...who, supplier, secondSupplier, sku, source, order, item, fulfillment, batch, line };
}
export type TemplateSubject = Awaited<ReturnType<typeof fixture>>;
export async function additionalLine(db: pg.Client, a: TemplateSubject) {
  const option = await insert(db, "sale_options", { seller_id: a.seller, product_id: a.product, name: "혼합 차수 정상 옵션" });
  await insert(db, "option_components", { seller_id: a.seller, sale_option_id: option, sku_id: a.sku, units: 1 });
  const item = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: option, quantity: 1, name_snapshot: "정상 상품", option_snapshot: "정상 옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const fulfillment = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: a.supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  const line = await insert(db, "po_lines", { seller_id: a.seller, batch_id: a.batch, fulfillment_id: fulfillment, order_item_id: item, product_snapshot: "정상 상품", option_snapshot: "정상 옵션", sku_snapshot: [], quantity: 1, supplier_id: a.supplier });
  return { ...a, option, item, fulfillment, line };
}
export async function components(db: pg.Client, a: TemplateSubject, count: 0 | 1 | 2) {
  if (count === 0) await db.query("DELETE FROM option_components WHERE sale_option_id=$1", [a.option]);
  if (count === 2) {
    const sku = await insert(db, "skus", { seller_id: a.seller, code: id(), name: "묶음 두 번째 구성", supplier_id: a.supplier });
    await insert(db, "option_components", { seller_id: a.seller, sale_option_id: a.option, sku_id: sku, units: 3 });
  }
}
export async function requiredExclusion(db: pg.Client, a: TemplateSubject, version: string, position: number, overrides: Record<string, unknown> = {}) {
  const exclusion = await insert(db, "po_exclusions", { seller_id: a.seller, batch_id: a.batch, order_item_id: a.item, reason: "양식 필수 칸 비어 있음", checked_at: new Date(), ...overrides });
  const exception = await insert(db, "exceptions", { seller_id: a.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: a.item, category: "발주", due_at: "2026-12-14T15:00:00Z", immediate_action: false, state: "열림" });
  await insert(db, "exception_targets", { seller_id: a.seller, exception_id: exception, order_item_id: a.item });
  await insert(db, "po_exclusion_template_columns", { seller_id: a.seller, exclusion_id: exclusion, batch_id: a.batch, supplier_id: a.supplier, template_version_id: version, exception_id: exception, column_position: position });
  return { exclusion, exception };
}
export async function name(db: pg.Client, who: TemplateSubject, value: string | null) {
  await db.query("SELECT so_set_supplier_item_name($1,$2,$3,$4)", [who.option, who.supplier, await revision(db, "sale_options", who.option), value]);
}
export async function snapshot(db: pg.Client, who: TemplateSubject) {
  return (await db.query("SELECT so_create_batch_template_snapshot($1,$2) id", [who.batch, await revision(db, "purchase_orders", who.batch)])).rows[0].id as string;
}
export async function preview(db: pg.Client, who: TemplateSubject, snap: string) {
  const file = await insert(db, "file_assets", { seller_id: who.seller, purpose: "batch_export", object_key: id(), contains_pii: true, content_hash: id(), inspection_state: "사용가능", verified_media_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", verified_byte_size: 1, checked_at: new Date() });
  await insert(db, "batch_preview_assets", { seller_id: who.seller, batch_id: who.batch, batch_revision: (await db.query("SELECT batch_revision FROM batch_template_snapshots WHERE id=$1", [snap])).rows[0].batch_revision, asset_id: file, template_snapshot_id: snap });
  return file;
}
export async function upload(db: pg.Client, who: TemplateSubject, snap: string, file: string, version: string, overrides: Record<string, unknown> = {}) {
  const connection = (await db.query("SELECT id FROM supplier_connections WHERE seller_id=$1 AND supplier_id=$2 AND retired_at IS NULL", [who.seller, who.supplier])).rows[0]?.id
    ?? await insert(db, "supplier_connections", { seller_id: who.seller, supplier_id: who.supplier, platform_name: "양식 업로드 합성", state: "미확인", method: "manual" });
  const now = new Date();
  const job = await insert(db, "jobs", { seller_id: who.seller, kind: "supplier.upload", read_write: "write", method: "browser", execution_location: "runner", supplier_connection_id: connection, scheduled_at: now, available_at: now, state: "예약됨", input_revision: 0, idempotency_key: id(), policy_revision: "FORM-1" });
  return insert(db, "job_input_snapshots", { seller_id: who.seller, job_id: job, input_revision: 0, kind: "supplier.upload", policy_revision: "FORM-1", initial_scheduled_at: now, enqueue_cause: "selectedItems", batch_id: who.batch, batch_revision: await revision(db, "purchase_orders", who.batch), template_file_id: file, template_revision: version,
    frozen_at: (await db.query("SELECT frozen_at::text FROM purchase_orders WHERE id=$1", [who.batch])).rows[0].frozen_at, template_snapshot_id: snap, ...overrides });
}
export async function reject(db: pg.Client, label: string, code: string, run: () => Promise<unknown>, message?: string) {
  await db.query("SAVEPOINT template_negative");
  const r = await outcome((async () => { await run(); await flush(db); })());
  await db.query("ROLLBACK TO SAVEPOINT template_negative");
  assert(r.error, `${label}: 거부되지 않음`); assert.equal(r.error.code, code, r.error.message);
  if (message) assert(r.error.message.includes(message), r.error.message);
  process.stdout.write(`통과 ${label}: ${code}\n`);
}
