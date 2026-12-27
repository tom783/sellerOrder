import { fixture } from "./pg-fixture.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { randomUUID } from "node:crypto";
import { loadavg } from "node:os";

// 격리 PG17: DATABASE_URL=... node packages/server/test/home-snapshot-benchmark.ts
const pg = await fixture();
try {
  const owner = await pg.owner("성능 합성 판매자"), source = randomUUID(), order = randomUUID();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  await pg.setup.query("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [owner.sellerId]);
  await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성 판매')", [source, owner.sellerId]);
  await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'성능','manual',now())", [order, owner.sellerId, source]);
  await pg.setup.query("CREATE TEMP TABLE bench_products AS SELECT n,gen_random_uuid() id FROM generate_series(1,5000) n");
  await pg.setup.query("CREATE TEMP TABLE bench_items AS SELECT n,gen_random_uuid() id,gen_random_uuid() opt,gen_random_uuid() exc FROM generate_series(1,10000) n");
  await pg.setup.query("INSERT INTO products(id,seller_id,name) SELECT id,$1,'상품 '||n FROM bench_products", [owner.sellerId]);
  await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT i.opt,$1,p.id,'옵션' FROM bench_items i JOIN bench_products p ON p.n=(i.n+1)/2", [owner.sellerId]);
  await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT id,$1,$2,$3,n::text,opt,1,'listing','합성','옵션','합성','SALE',now() FROM bench_items", [owner.sellerId, order, source]);
  await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) SELECT exc,$1,'template_required_missing','order_item',id,'발주',false,'열림' FROM bench_items", [owner.sellerId]);
  await pg.setup.query("COMMIT; ANALYZE");
  const http = await readProviderHttp(pg);
  try {
    console.log("PostgreSQL", (await pg.setup.query("SHOW server_version")).rows[0].server_version, "상품 5000, 상품주문/예외 10000, 부하", loadavg());
    for (let i = 1; i <= 3; i++) {
      const start = performance.now(), response = await http.get("/home/summary", owner.token), body = await response.text(), elapsed = performance.now() - start;
      console.log(`반복 ${i}: ${elapsed.toFixed(1)}ms HTTP ${response.status} ${body.slice(0, 200)}`);
      if (response.ok) {
        const token = JSON.parse(body).snapshot;
        console.log("저장 건수:", (await pg.setup.query("SELECT (SELECT count(*) FROM read_snapshot_products WHERE snapshot_id=s.id)::int products,(SELECT count(*) FROM read_snapshot_tasks WHERE snapshot_id=s.id)::int tasks FROM read_snapshots s JOIN read_snapshot_tokens t ON t.snapshot_id=s.id WHERE t.id=$1", [token])).rows[0]);
      }
    }
  } finally { await http.close(); }
} finally { await pg.close(); }
