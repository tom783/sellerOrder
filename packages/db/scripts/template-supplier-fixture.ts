import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { columns, publish, revision, templateContext } from "./supplier-template-test.ts";
import { linked } from "./order-link-fixture.ts";

// T277-205 양식 저장의 공급처, 끝난 줄, 품목명의 짝(DB.md §16.2)의 시험 동작. 서버가 지킬 순서를 흉내 내며 제품 코드가 아니다. 격리 PG17 전용.
type Row = Record<string, unknown>;
export const required = "양식 필수 칸 비어 있음";
export const visibility = createHash("sha256").update("T277-205 합성 가림").digest();

export async function owner<R>(root: pg.Client, a: h.Batch, run: () => Promise<R>) {
  await root.query("BEGIN");
  try { await templateContext(root, a, "sellerorder_owner"); const r = await run(); await root.query("COMMIT"); return r; } catch (error) { await root.query("ROLLBACK"); throw error; }
}
/** 품목명이 필수인 양식(첫 칸)을 낸다. */
export const template = (db: pg.Client, supplier: string) => publish(db, supplier, undefined, columns(2));
export const itemName = async (db: pg.Client, option: string, supplier: string, value: string | null) => { await db.query("SELECT so_set_supplier_item_name($1,$2,$3,$4)", [option, supplier, await revision(db, "sale_options", option), value]); };
export const save = async (db: pg.Client, batch: string) => (await db.query("SELECT so_create_batch_template_snapshot($1,$2) id", [batch, await revision(db, "purchase_orders", batch)])).rows[0].id as string;
export const saved = async (db: pg.Client, snapshot: string) => (await db.query("SELECT line_id FROM batch_template_line_snapshots WHERE snapshot_id=$1 ORDER BY line_id", [snapshot])).rows.map(r => r.line_id as string);

/** 같은 옵션의 상품주문 하나를 더해 차수에 넣는다. */
export async function order(db: pg.Client, a: h.Batch, batch: string, supplier: string, option: string = a.option): Promise<h.Item> {
  const item = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: option, ...await linked(db, a.seller, a.source, option), quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
  const run = await insert(db, "fulfillment_runs", { seller_id: a.seller, order_item_id: item, supplier_id: supplier, kind: "primary", option_snapshot: {}, components_snapshot: [], state: "신규" });
  await h.move(db, a.seller, "ORD-01", run);
  const i = { item, run, line: "" }; i.line = await h.assign(db, a, i, batch, supplier); return i;
}
/** 줄을 끝내고 배정을 푼다. */
export async function leave(db: pg.Client, i: h.Item, batch: string) {
  await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [i.line]);
  await db.query("SELECT so_release_ended_assignment($1,$2)", [batch, i.item]);
}
/** 아직 보내지 않은 주문을 다른 공급처의 차수로 옮긴다. 새 줄을 돌려준다. */
export async function carry(db: pg.Client, a: h.Batch, i: h.Item, from: string, to: string, supplier: string): Promise<h.Item> {
  await leave(db, i, from); await h.switched(db, a, i.run, supplier);
  return { ...i, line: await h.assign(db, a, i, to, supplier) };
}
/** 보낸 주문이 품절로 돌아와 판매자가 대체 공급처를 정한다: TRN-ORD-16 → 줄 종료 → TRN-ORD-18 → 그 공급처의 다음 차수. */
export async function substitute(db: pg.Client, a: h.Batch, i: h.Item, to: string, supplier: string): Promise<h.Item> {
  await h.move(db, a.seller, "ORD-16", i.run); await leave(db, i, a.batch);
  await h.move(db, a.seller, "ORD-18", i.run, { owner: a.user, set: { supplier_id: supplier } });
  return { ...i, line: await h.assign(db, a, i, to, supplier) };
}
/** DB.md §24.11의 차례 그대로 주문 하나를 다른 차수로 옮긴다: 잠그기 → 옛 줄 끝내기 → 떠나는 차수의 제외 → 배정 풀기 → 이행의 공급처 → 새 줄과 배정 → 새 차수의 제외. */
export async function relocate(db: pg.Client, a: h.Batch, i: h.Item, from: string, to: string, supplier: string, o: { left?: Row; excluded?: Row; order18?: boolean } = {}): Promise<h.Item> {
  const was = (await h.one(db, "SELECT supplier_id s FROM fulfillment_runs WHERE id=$1", [i.run])).s as string, roots = [["suppliers", was], ["suppliers", supplier], ["products", a.product], ["sale_options", a.option], ["order_items", i.item], ["purchase_orders", from], ["purchase_orders", to]];
  await db.query("SELECT so_lock_mutation_roots($1,$2)", [roots.map(r => r[0]), roots.map(r => r[1])]);
  await db.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1 AND ended_at IS NULL", [i.line]); if (o.left) await exclude(db, a, i, from, o.left);
  // 배정 없이 줄만 있으면 풀 것이 없다. 그대로 부르면 23514 "끝난 줄의 배정 없음"이다.
  if ((await db.query("SELECT 1 FROM po_assignments WHERE order_item_id=$1 AND batch_id=$2", [i.item, from])).rowCount) await db.query("SELECT so_release_ended_assignment($1,$2)", [from, i.item]);
  if (o.order18) await h.move(db, a.seller, "ORD-18", i.run, { owner: a.user, set: { supplier_id: supplier } }); else if (supplier !== was) await h.switched(db, a, i.run, supplier);
  const line = await h.assign(db, a, i, to, supplier); if (o.excluded) await exclude(db, a, i, to, { line_id: line, ...o.excluded }); return { ...i, line };
}
/** 열린 차수를 판매자나 시스템이 닫기 직전의 상태까지 민다. 확정은 양식 없이 한다. */
export async function ready(db: pg.Client, a: h.Batch, batch: string, name: string) {
  if (name !== "PO-38") await h.move(db, a.seller, "PO-01", batch); if (name === "PO-05") await h.move(db, a.seller, "PO-02", batch);
  if (name === "PO-39") { await h.move(db, a.seller, "PO-03", batch, { set: { frozen_at: await h.now(db) } }); await h.fail(db, { ...a, batch }); }
}
export const closings = ["PO-05", "PO-38", "PO-39"] as const;
export const close = (db: pg.Client, a: h.Batch, batch: string, name: string) => h.move(db, a.seller, name, batch, name === "PO-05" ? {} : { owner: a.user, event: { reason_code: "removed_from_home" } });
/** 제외한 주문이 다른 공급처에 갔다가 같은 차수로 돌아온다. 배정 없이 줄만 돌아오는 것(assigned=false)은 옮긴 기록과 한 transaction에 둘 수 없어(T277-206) 줄을 bare로 따로 넣는다. */
export async function returned(db: pg.Client, a: h.Batch, other: string, assigned: boolean): Promise<h.Item> {
  await exclude(db, a, a.items[0]!, a.batch); const away = await carry(db, a, a.items[0]!, a.batch, other, a.secondSupplier); if (assigned) return carry(db, a, away, other, a.batch, a.supplier);
  await leave(db, away, other); await h.switched(db, a, away.run, a.supplier); return away;
}
export async function bare(db: pg.Client, a: h.Batch, away: h.Item): Promise<h.Item> {
  return { ...away, line: await insert(db, "po_lines", { seller_id: a.seller, batch_id: a.batch, fulfillment_id: away.run, order_item_id: away.item, product_snapshot: "상품", option_snapshot: "옵션", sku_snapshot: [], quantity: 1, supplier_id: a.supplier }) };
}
export const exclude = (db: pg.Client, a: h.Batch, i: h.Item, batch: string, more: Row = {}) => insert(db, "po_exclusions", { seller_id: a.seller, batch_id: batch, order_item_id: i.item, reason: "클레임 보류", checked_at: new Date(), ...more });
export async function exception(db: pg.Client, a: h.Batch, item: string, more: Row = {}) {
  const key = await insert(db, "exceptions", { seller_id: a.seller, kind: "template_required_missing", cause_domain: "order_item", cause_id: item, category: "발주", due_at: "2026-12-24T15:00:00Z", immediate_action: false, state: "열림", ...more });
  await insert(db, "exception_targets", { seller_id: a.seller, exception_id: key, order_item_id: item }); return key;
}
/** 필수 칸이 비어 빠지는 주문: 제외, 예외, 칸 근거를 한 transaction에 적는다. */
export async function missing(db: pg.Client, a: h.Batch, i: h.Item, batch: string, supplier: string, version: string, more: { exception?: Row; key?: string } = {}) {
  const exclusion = await exclude(db, a, i, batch, { reason: required }), key = more.key ?? await exception(db, a, i.item, more.exception);
  await insert(db, "po_exclusion_template_columns", { seller_id: a.seller, exclusion_id: exclusion, batch_id: batch, supplier_id: supplier, template_version_id: version, exception_id: key, column_position: 1 }); return { exclusion, exception: key };
}

/** 홈 스냅샷을 REPEATABLE READ로 연다. commit·rollback은 부른 쪽이 한다. */
export async function home(db: pg.Client, a: h.Batch) {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ"); await templateContext(db, a);
  const s = { seller_id: a.seller }, common = { ...s, actor_user_id: a.user, visibility_digest: visibility };
  const cover = (snapshot_id: string, dataset: string) => insert(db, "read_snapshot_coverage", { ...s, snapshot_id, dataset, state: "complete", observed_as_of: new Date(), stale: false });
  const source = await insert(db, "read_snapshots", { ...common, kind: "connection_rows", request_fingerprint_salt: randomBytes(32) }); await cover(source, "connection_rows");
  const token = await insert(db, "read_snapshot_tokens", { ...s, snapshot_id: source, kind: "listing_connection_rows" });
  const root = await insert(db, "read_snapshots", { ...common, kind: "home", request_fingerprint_salt: randomBytes(32), connection_token_id: token });
  await insert(db, "read_snapshot_tokens", { ...s, snapshot_id: root, kind: "home" }); for (const d of ["products", "tasks", "dispatches"]) await cover(root, d);
  const products = (await db.query("SELECT id,name FROM products WHERE seller_id=$1 ORDER BY id", [a.seller])).rows;
  for (const [n, p] of products.entries()) await insert(db, "read_snapshot_products", { ...s, snapshot_id: root, product_id: p.id, product_name: p.name, normalized_name: p.name, registered_position: n + 1, urgent_position: n + 1, work_position: n + 1 });
  return root;
}
/** 지금 열만 쓰는 홈 할 일 한 줄. 앞 판의 서버(PR #239)가 넣는 열과 같다. */
export function nameTask(db: pg.Client, a: h.Batch, snapshot: string, position: number, exceptions: string[], more: Row = {}) {
  assert(exceptions.length);
  return insert(db, "read_snapshot_tasks", { seller_id: a.seller, snapshot_id: snapshot, action_key: "supplier_item_name_missing", target_kind: "sale_option", target_id: a.option, operation_kind: null, category: "발주·상품", relation: "product",
    urgent: false, due_at: "2026-12-24T15:00:00Z", position, product_ids: [a.product], exception_ids: exceptions, listing_ids: [], job_ids: [], derived_on_read: false, ...more });
}
