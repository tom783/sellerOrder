import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider } from "./fixtures/read-provider.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { readQuery } from "../src/read-request.ts";
import { ReadSnapshotRepository } from "../src/read-snapshot.ts";
import type { HomeFacts } from "../src/read-home.ts";

let pg: Awaited<ReturnType<typeof fixture>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let listing: string;
beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("분할 합성 판매자"); listing = randomUUID();
  await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) SELECT $1,$2,id,'분할','분할','합성','옵션','발견됨' FROM sales_sources WHERE seller_id=$2 LIMIT 1", [listing, owner.sellerId]);
});
afterAll(async () => { await pg?.close(); });
async function create(count: number) {
  const repo = new ReadSnapshotRepository();
  return pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const request = new Request("https://seller.invalid/home", { headers: { cookie: `so_session=${owner.token}` } });
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
    return inTenant(tx, principal.sellerId, principal.actor, async context => {
    const facts = await repo.source.load(context);
    const home: HomeFacts = { tasks: Array.from({ length: count }, (_, n) => ({ action: `mapping_${n}`, kind: "mapping_group", target: null, operation: null, category: "발주·상품", relation: "unlinked_sale", urgent: false, dueAt: null, products: [], exceptions: [], listings: [listing], jobs: [] })), gaps: [], dispatches: [], items: [], deadlineItems: [] };
    return repo.newHome(context, facts, home);
    });
  });
}
it.skipIf(process.env.HOME_BATCH_BASELINE !== "1")("수정 전 newHome의 4,095 성공과 4,096 실패", async () => {
  const first = await create(4095);
  expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_tasks WHERE snapshot_id=$1", [first.root.id])).rows[0].n).toBe(4095);
  try { await create(4096); throw new Error("4,096건이 예상과 달리 성공했습니다"); }
  catch (error) {
    const e = error as { code?: string; message: string };
    console.log("newHome 4,096 SQLSTATE:", e.code, "message:", e.message);
    expect(e.code).toBe("08P01");
    expect(e.message).toBe('bind message supplies 0 parameters, but prepared statement "" requires 65536');
  }
}, 120_000);
it("4,096건과 10,000건을 연속된 position으로 저장한다", async () => {
  for (const count of [4096, 10000]) {
    const result = await create(count);
    const positions = (await pg.setup.query("SELECT position::int FROM read_snapshot_tasks WHERE snapshot_id=$1 ORDER BY position", [result.root.id])).rows.map(row => row.position);
    expect(positions).toEqual(Array.from({ length: count }, (_, n) => n + 1));
  }
}, 120_000);
it("두 번째 배치에서 실패하면 앞 배치와 부모 및 연결 snapshot까지 롤백한다", async () => {
  const tables = ["read_snapshots", "read_snapshot_tokens", "read_snapshot_connection_rows", "read_snapshot_products", "read_snapshot_tasks", "read_snapshot_coverage"];
  const counts = async () => { const result = []; for (const table of tables) result.push((await pg.setup.query(`SELECT count(*)::int n FROM ${table} WHERE seller_id=$1`, [owner.sellerId])).rows[0].n); return result; };
  const before = await counts();
  await pg.setup.query(`CREATE FUNCTION test_batch_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF NEW.position=501 THEN
      IF (SELECT count(*) FROM read_snapshot_tasks WHERE snapshot_id=NEW.snapshot_id) <> 500 THEN RAISE EXCEPTION '첫 배치가 보이지 않음'; END IF;
      RAISE EXCEPTION '두 번째 배치 강제 실패' USING ERRCODE='P0001';
    END IF; RETURN NEW; END $$;
    CREATE TRIGGER test_batch_failure BEFORE INSERT ON read_snapshot_tasks FOR EACH ROW EXECUTE FUNCTION test_batch_failure()`);
  try {
    await expect(create(1000)).rejects.toMatchObject({ code: "P0001", message: "두 번째 배치 강제 실패" });
    expect(await counts()).toEqual(before);
  } finally { await pg.setup.query("DROP TRIGGER test_batch_failure ON read_snapshot_tasks; DROP FUNCTION test_batch_failure()"); }
}, 120_000);

it("상품과 연결 줄 및 상품 목록도 기존 한도를 넘어서 저장한다", async () => {
  const large = await pg.owner("상품 연결 경계 합성 판매자");
  await pg.setup.query("INSERT INTO products(seller_id,name) SELECT $1,'합성 상품 '||n FROM generate_series(1,6554) n", [large.sellerId]);
  await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) SELECT $1,s.id,n::text,n::text,'합성 상품 '||n,'옵션','발견됨' FROM sales_sources s CROSS JOIN generate_series(1,5958) n WHERE s.seller_id=$1", [large.sellerId]);
  const repo = new ReadSnapshotRepository();
  const roots = await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const request = new Request("https://seller.invalid/products", { headers: { cookie: `so_session=${large.token}` } });
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
    return inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await repo.source.load(context);
      const home = await repo.newHome(context, facts, { tasks: [], gaps: [], dispatches: [], items: [], deadlineItems: [] });
      const products = await repo.newProducts(context, facts, readQuery(request, "listProducts"));
      return { home, products };
    });
  });
  expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_products WHERE snapshot_id=$1", [roots.home.root.id])).rows[0].n).toBe(6554);
  expect((await pg.setup.query("SELECT count(*)::int n,min(position)::int lo,max(position)::int hi FROM read_snapshot_connection_rows WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1)", [roots.home.root.connection_token_id])).rows[0]).toEqual({ n: 5958, lo: 1, hi: 5958 });
  expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_product_list_items WHERE snapshot_id=$1", [roots.products.root.id])).rows[0].n).toBe(6554);
}, 120_000);

it("차수 상품주문 10,923건도 실제 newHome으로 저장한다", async () => {
  const large = await pg.owner("차수 경계 합성 판매자"), data = await seedReadProvider(pg, large);
  const supplier = randomUUID(), batch = randomUUID(), order = randomUUID();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성','supplier','참조','manual','manual','규칙')", [supplier, large.sellerId]);
    await pg.setup.query("INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) VALUES($1,$2,$3,clock_timestamp(),'manual','manual',0,$4,'차수열림')", [batch, large.sellerId, supplier, randomUUID()]);
    await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'경계','manual',now())", [order, large.sellerId, data.sourceId]);
    await pg.setup.query("CREATE TEMP TABLE batch_test_items AS SELECT n,gen_random_uuid() id,gen_random_uuid() run FROM generate_series(1,10923) n");
    await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT id,$1,$2,$3,n::text,$4,1,'listing','합성','옵션','합성','SALE',now() FROM batch_test_items", [large.sellerId, order, data.sourceId, data.optionIds[0]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state) SELECT run,$1,id,'primary',$2,'{}','[]','신규' FROM batch_test_items", [large.sellerId, supplier]);
    await pg.setup.query("INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT $1,$2,run,id,'합성','옵션','[]',1,$3 FROM batch_test_items", [large.sellerId, batch, supplier]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  await pg.setup.query("ANALYZE po_lines; ANALYZE order_items");
  const itemIds = (await pg.setup.query("SELECT id FROM batch_test_items ORDER BY n")).rows.map(row => row.id as string);
  const repo = new ReadSnapshotRepository();
  const result = await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const request = new Request("https://seller.invalid/home", { headers: { cookie: `so_session=${large.token}` } });
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
    return inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await repo.source.load(context), dispatches = await context.tx.selectFrom("purchase_orders").selectAll().where("id", "=", batch).execute();
      return repo.newHome(context, facts, { tasks: [], gaps: [], dispatches, items: itemIds.map(id => ({ batch_id: batch, order_item_id: id, product_id: data.productIds[0]!, sale_option_id: data.optionIds[0]! })), deadlineItems: itemIds.map(id => ({ batch_id: batch, order_item_id: id })) });
    });
  });
  expect((await pg.setup.query("SELECT count(*)::int n FROM read_snapshot_dispatch_items WHERE snapshot_id=$1", [result.root.id])).rows[0].n).toBe(10923);
}, 120_000);
