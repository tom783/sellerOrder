import assert from "node:assert/strict";
import type pg from "pg";
import { activate, subject, insert, type Subject } from "./g11-fixture.ts";
export type CostSubject = Subject & { product: string; option: string };
export type CostResult = { cost_version_id: string | null; mutation_revision: string; changed: boolean; amount_krw: string | null; value_state: string | null; recorded_at: string | null; effective_from: string | null };
export async function costSubject(db: pg.Client): Promise<CostSubject> {
  const policy = await activate(db, "공급가-합성"); const who = await subject(db, policy);
  const product = await insert(db, "products", { seller_id: who.seller, name: "공급가 상품" });
  const option = await insert(db, "sale_options", { seller_id: who.seller, product_id: product, name: "공급가 옵션" });
  return { ...who, product, option };
}
export async function costContext(db: pg.Client, who: Subject, role = "sellerorder_app") {
  assert(["sellerorder_app", "sellerorder_owner"].includes(role));
  await db.query(`SET LOCAL ROLE ${role}`);
  // R67: seller-scoped storage does not impersonate an owner user or call G11 user locks.
  await db.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id','',true)", [who.seller]);
}
export async function writeCost(db: pg.Client, option: string, expected: string | number, amount: string | number | null): Promise<CostResult> {
  return (await db.query<CostResult>("SELECT * FROM so_write_option_cost($1,$2,$3)", [option, expected, amount])).rows[0]!;
}
export async function revision(db: pg.Client, option: string): Promise<string> {
  return (await db.query("SELECT mutation_revision FROM sale_options WHERE id=$1", [option])).rows[0].mutation_revision;
}
