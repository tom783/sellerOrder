import { randomUUID } from "node:crypto";
import type { fixture } from "../pg-fixture.ts";

type Fixture = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Fixture["owner"]>>;
/** Shared synthetic DB seed for the HTTP and subsequent real-browser/home checks. */
export async function seedReadProvider(pg: Fixture, owner: Owner, count = 1) {
  const sourceId = randomUUID(), productIds: string[] = [], optionIds: string[] = [];
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await pg.setup.query("UPDATE sales_sources SET retired_at=clock_timestamp() WHERE seller_id=$1", [owner.sellerId]);
    await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성 직접 판매')", [sourceId, owner.sellerId]);
    for (let n = 0; n < count; n++) {
      const product = randomUUID(), option = randomUUID(); productIds.push(product); optionIds.push(option);
      await pg.setup.query("INSERT INTO products(id,seller_id,name) VALUES($1,$2,$3)", [product, owner.sellerId, `가 합성 상품 ${String(n).padStart(3, "0")}`]);
      await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) VALUES($1,$2,$3,'기본 옵션')", [option, owner.sellerId, product]);
      await pg.setup.query("SELECT so_write_option_cost($1,(SELECT mutation_revision FROM sale_options WHERE id=$1),400)", [option]);
    }
    for (const amount of [1000, 2000]) {
      const order = randomUUID();
      await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at,paid_at,seller_confirmed_at,payment_confirmed_by) VALUES($1::uuid,$2,$3,$1::text,'manual',clock_timestamp(),clock_timestamp(),clock_timestamp(),$4)", [order, owner.sellerId, sourceId, owner.userId]);
      await pg.setup.query("INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,gross_line_krw,discount_line_krw,price_basis) VALUES($1,$2::uuid,$3,$2::text,$4,1,'가 합성 상품','기본 옵션','결제확인','SALE',clock_timestamp(),$5,100,'seller_confirmed')", [owner.sellerId, order, sourceId, optionIds[0], amount]);
    }
    await pg.setup.query("COMMIT");
    return { sourceId, productIds, optionIds };
  } catch (e) { await pg.setup.query("ROLLBACK"); throw e; }
}
