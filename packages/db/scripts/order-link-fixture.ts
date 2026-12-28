import { randomUUID } from "node:crypto";
import type pg from "pg";

type Row = Record<string, unknown>;
/** 상품주문의 수량 단위(DB.md §16.5). 접수가 없는 시험 주문은 판매처가 센 것(listing)이다. 단위가 생기기 전의 판에서는 적지 않는다. */
export async function withUnit(db: pg.Client, table: string, values: Row): Promise<Row> {
  if (table !== "order_items" || "quantity_unit" in values) return values;
  const known = (await db.query("SELECT 1 FROM pg_attribute WHERE attrelid='public.order_items'::regclass AND attname='quantity_unit' AND NOT attisdropped")).rowCount;
  return known ? { ...values, quantity_unit: "listing" } : values;
}
export type Link = { listing_id: string; mapping_rule_id: string };
/** 배수가 1인 연결. 같은 판매처와 옵션이면 만든 것을 함께 쓴다. listing 주문은 연결이 있어야 확정할 수 있다. */
export async function linked(db: pg.Client, seller: string | null, source: string, option: string): Promise<Link> {
  const kept = (await db.query("SELECT listing_id,id mapping_rule_id FROM mapping_rules WHERE seller_id=$1 AND sales_source_id=$2 AND sale_option_id=$3 AND quantity_multiplier=1 AND retired_at IS NULL ORDER BY id LIMIT 1", [seller, source, option])).rows[0] as Link | undefined;
  if (kept) return kept;
  const key = randomUUID();
  const listing_id = (await db.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,$3,$3,'합성','합성','발견됨') RETURNING id", [seller, source, key])).rows[0].id as string;
  const mapping_rule_id = (await db.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) SELECT id,$2,$3,$4,'합성',$5,1,1,owner_user_id,clock_timestamp() FROM sellers WHERE id=$1 RETURNING id", [seller, listing_id, source, key, option])).rows[0].id as string;
  return { listing_id, mapping_rule_id };
}
/** 상품 하나와 그 연결을 만든다. 상품이 무엇인지는 보지 않는 시험이 연결된 주문을 넣을 때 쓴다. */
export async function linkedOption(db: pg.Client, seller: string, source: string): Promise<Link & { sale_option_id: string }> {
  const supplier = (await db.query("INSERT INTO suppliers(seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmed_batch_count,confirmation_due_rule) VALUES($1,'합성 연결','supplier','합성','portal_notification','review',0,'합성') RETURNING id", [seller])).rows[0].id as string;
  const product = (await db.query("INSERT INTO products(seller_id,name,default_supplier_id) VALUES($1,'합성 연결',$2) RETURNING id", [seller, supplier])).rows[0].id as string;
  const sale_option_id = (await db.query("INSERT INTO sale_options(seller_id,product_id,name) VALUES($1,$2,'합성 연결') RETURNING id", [seller, product])).rows[0].id as string;
  return { sale_option_id, ...await linked(db, seller, source, sale_option_id) };
}
/** 주문의 상품 연결을 바꾼다. 판매 옵션과 연결을 함께 옮기고, 옵션이 없으면 둘 다 비운다. */
export async function relink(db: pg.Client, items: string[], option: string | null) {
  for (const item of items) {
    const { seller, source } = (await db.query("SELECT seller_id seller,sales_source_id source FROM order_items WHERE id=$1", [item])).rows[0] as { seller: string; source: string };
    const to = option ? await linked(db, seller, source, option) : undefined;
    await db.query("UPDATE order_items SET sale_option_id=$2,listing_id=coalesce($3,listing_id),mapping_rule_id=$4 WHERE id=$1", [item, option, to?.listing_id ?? null, to?.mapping_rule_id ?? null]);
  }
}
/** 연결을 풀어 확정 전 차수에서 뺀 줄에 제외 기록을 남긴다. 먼저 다른 까닭으로 뺀 기록은 그대로 둔다. 줄을 끝낸 뒤에 부른다. */
export const unlinkedOut = (db: pg.Client, runs: string[]) => db.query(`INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) SELECT l.seller_id,l.batch_id,l.order_item_id,l.id,'매칭 필요',clock_timestamp()
  FROM po_lines l JOIN purchase_orders p ON p.id=l.batch_id WHERE l.fulfillment_id=ANY($1) AND l.ended_at>=transaction_timestamp() AND p.frozen_at IS NULL AND NOT EXISTS(SELECT 1 FROM po_exclusions e WHERE e.line_id=l.id AND e.override_by IS NULL) ORDER BY l.id`, [runs]);
