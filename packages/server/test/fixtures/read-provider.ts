import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { StateChanges } from "../../src/state-changes.ts";
import { TenantTransactions } from "../../src/transaction.ts";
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
      await pg.setup.query(`WITH confirmation AS (SELECT clock_timestamp() AS at)
        INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at,paid_at,seller_confirmed_at,payment_confirmed_by)
        SELECT $1::uuid,$2,$3,$1::text,'manual',at,at,at,$4 FROM confirmation`, [order, owner.sellerId, sourceId, owner.userId]);
      await pg.setup.query("INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,gross_line_krw,discount_line_krw,price_basis) VALUES($1,$2::uuid,$3,$2::text,$4,1,'listing','가 합성 상품','기본 옵션','결제확인','SALE',clock_timestamp(),$5,100,'seller_confirmed')", [owner.sellerId, order, sourceId, optionIds[0], amount]);
    }
    await pg.setup.query("COMMIT");
    return { sourceId, productIds, optionIds };
  } catch (e) { await pg.setup.query("ROLLBACK"); throw e; }
}

/** 만든 차수의 예정 시각을 옮긴다. 제품에서는 뒤 날짜를 미리 보낼 때만 바뀌므로(DB.md §27.5) 그 trigger만 끄고 고친다. */
export async function reschedule(pg: Fixture, batches: string[], expression: string) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("ALTER TABLE purchase_orders DISABLE TRIGGER dispatch_slot");
    await pg.setup.query(`UPDATE purchase_orders SET scheduled_at=${expression} WHERE id=ANY($1::uuid[])`, [batches]);
    await pg.setup.query("SET CONSTRAINTS ALL IMMEDIATE; ALTER TABLE purchase_orders ENABLE TRIGGER dispatch_slot; COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
/** 옵션마다 배수가 1인 연결. 판매처가 센 주문은 연결이 있어야 발주를 확정할 수 있다(DB.md §16.5). 연결된 판매 줄은 전이로만 생기므로 trigger를 끄고 심는다. */
export async function seedLinks(pg: Fixture, owner: Owner, sourceId: string, options: string[]) {
  const links = new Map<string, { listing: string; rule: string }>();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    for (const option of options) {
      const listing = randomUUID(), rule = randomUUID(); links.set(option, { listing, rule });
      await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1::uuid,$2,$3,$1::text,$1::text,'합성','합성','연결됨')", [listing, owner.sellerId, sourceId]);
      await pg.setup.query("INSERT INTO mapping_rules(id,seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) VALUES($1,$2,$3::uuid,$4,$3::text,'합성',$5,1,1,$6,clock_timestamp())", [rule, owner.sellerId, listing, sourceId, option, owner.userId]);
    }
    await pg.setup.query("COMMIT"); return links;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
/** Q06: one open batch, one distinct item for every product; assignments are canonical. */
export async function seedTodayDispatch(pg: Fixture, owner: Owner, data: Awaited<ReturnType<typeof seedReadProvider>>, options: { mode?: string; channel?: string } = {}) {
  const supplier = randomUUID(), batch = randomUUID(), links = await seedLinks(pg, owner, data.sourceId, data.optionIds);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처',$3,'합성 불투명 참조','manual','manual','기존 규칙')", [supplier, owner.sellerId, options.channel === "self" ? "self" : "supplier"]);
    await pg.setup.query("INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) VALUES($1,$2,$3,clock_timestamp(),$5,$6,0,$4,'차수열림')", [batch, owner.sellerId, supplier, randomUUID(), options.channel ?? "manual", options.mode ?? "manual"]);
    for (const option of data.optionIds) {
      const order = randomUUID(), item = randomUUID(), run = randomUUID(), line = randomUUID();
      await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1::uuid,$2,$3,$1::text,'manual',clock_timestamp())", [order, owner.sellerId, data.sourceId]);
      await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,listing_id,mapping_rule_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1::uuid,$2,$3,$4,$1::text,$5,$6,$7,1,'listing','가 합성 상품','기본 옵션','합성','SALE',clock_timestamp())", [item, owner.sellerId, order, data.sourceId, option, links.get(option)!.listing, links.get(option)!.rule]);
      await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state) VALUES($1,$2,$3,'primary',$4,'{}','[]','신규')", [run, owner.sellerId, item, supplier]);
      await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) VALUES($1,$2,$3,$4,$5,'가 합성 상품','기본 옵션','[]',1,$6)", [line, owner.sellerId, batch, run, item, supplier]);
      await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)", [owner.sellerId, item, run, batch, line]);
    }
    await pg.setup.query("COMMIT"); return { supplier, batch };
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

/** DB의 실제 경로로 배정과 포함 줄을 끝내고 보낼 차수를 닫는다. */
export async function closePendingDispatch(pg: Fixture, owner: Owner, batch: string, system = false) {
  const changes = new StateChanges();
  return new TenantTransactions(pg.db).run({ sellerId: owner.sellerId, actor: { type: "owner", id: owner.userId } }, async context => {
    const lines = await context.tx.updateTable("po_lines").set({ ended_at: sql<Date>`clock_timestamp()` })
      .where("batch_id", "=", batch).where("ended_at", "is", null).returning("order_item_id").execute();
    for (const line of lines) await sql`select so_release_ended_assignment(${batch}::uuid,${line.order_item_id}::uuid)`.execute(context.tx);
    const { version } = await context.tx.selectFrom("purchase_orders").select("version").where("id", "=", batch).executeTakeFirstOrThrow();
    const input = { targetId: batch, expectedRevision: version, transitionId: system ? "TRN-PO-35" : "TRN-PO-38",
      policyRevision: "합성 이어 읽기", correlationId: randomUUID(), reasonCode: system ? "empty_batch" : "removed_from_home", outbox: [] };
    return system ? changes.transitionAsSystem(context, input) : changes.transition(context, input);
  });
}
