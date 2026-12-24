import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { id, insert } from "./g11-fixture.ts";
import * as h from "./manual-handoff-fixture.ts";
import { columns, publish, revision, templateContext } from "./supplier-template-test.ts";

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
  const item = await insert(db, "order_items", { seller_id: a.seller, order_id: a.order, sales_source_id: a.source, external_order_item_id: id(), sale_option_id: option, quantity: 1, name_snapshot: "상품", option_snapshot: "옵션", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: new Date() });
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
  await leave(db, i, from); await db.query("UPDATE fulfillment_runs SET supplier_id=$2 WHERE id=$1", [i.run, supplier]);
  return { ...i, line: await h.assign(db, a, i, to, supplier) };
}
/** 보낸 주문이 품절로 돌아와 판매자가 대체 공급처를 정한다: TRN-ORD-16 → 줄 종료 → TRN-ORD-18 → 그 공급처의 다음 차수. */
export async function substitute(db: pg.Client, a: h.Batch, i: h.Item, to: string, supplier: string): Promise<h.Item> {
  await h.move(db, a.seller, "ORD-16", i.run); await leave(db, i, a.batch);
  await h.move(db, a.seller, "ORD-18", i.run, { owner: a.user, set: { supplier_id: supplier } });
  return { ...i, line: await h.assign(db, a, i, to, supplier) };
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
