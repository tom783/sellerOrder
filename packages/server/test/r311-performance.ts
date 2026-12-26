import { randomUUID } from "node:crypto";
import { loadavg } from "node:os";
import { fixture } from "./pg-fixture.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";

const pg = await fixture();
try {
  const owner = await pg.owner("R311 성능 합성 판매자"), source = randomUUID(), order = randomUUID();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  await pg.setup.query("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [owner.sellerId]);
  await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성')", [source, owner.sellerId]);
  await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'성능','manual',now())", [order, owner.sellerId, source]);
  await pg.setup.query("CREATE TEMP TABLE r311_products AS SELECT n,gen_random_uuid() id FROM generate_series(1,25000) n");
  await pg.setup.query("INSERT INTO products(id,seller_id,name,retired_at) SELECT id,$1,'상품 '||n,CASE WHEN n>5000 THEN now() ELSE NULL END FROM r311_products", [owner.sellerId]);
  await pg.setup.query("CREATE TEMP TABLE r311_lines AS SELECT n,gen_random_uuid() option_id,gen_random_uuid() item_id,gen_random_uuid() run_id,gen_random_uuid() supplier_id,gen_random_uuid() batch_id,gen_random_uuid() line_id FROM generate_series(1,100) n");
  await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT l.option_id,$1,p.id,'옵션' FROM r311_lines l JOIN r311_products p ON p.n=l.n+5000", [owner.sellerId]);
  await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) SELECT supplier_id,$1,'합성','supplier','합성','manual','manual','합성' FROM r311_lines", [owner.sellerId]);
  await pg.setup.query("INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT batch_id,$1,supplier_id,now(),'manual','manual',0,batch_id::text,'차수열림' FROM r311_lines", [owner.sellerId]);
  await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT item_id,$1,$2,$3,item_id::text,option_id,1,'listing','상품','옵션','합성','SALE',now() FROM r311_lines", [owner.sellerId, order, source]);
  await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,supplier_id,kind,option_snapshot,components_snapshot,state) SELECT run_id,$1,item_id,supplier_id,'primary','{}','[]','발주대기' FROM r311_lines", [owner.sellerId]);
  await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT line_id,$1,batch_id,run_id,item_id,'상품','옵션','[]',1,supplier_id FROM r311_lines", [owner.sellerId]);
  await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT $1,item_id,run_id,batch_id,line_id FROM r311_lines", [owner.sellerId]);
  await pg.setup.query("COMMIT; ANALYZE");
  const http = await readProviderHttp(pg);
  try {
    console.log("PG", (await pg.setup.query("SHOW server_version")).rows[0].server_version, "활성 5000 보관 20000 차수 100 관련 보관 100 부하", loadavg());
    for (let i=1;i<=3;i++) {
      const start=performance.now(), response=await http.get("/home/summary",owner.token), body=await response.text();
      console.log("반복",i,"ms",(performance.now()-start).toFixed(1),"HTTP",response.status,"bytes",body.length);
      if (response.ok) { const token=JSON.parse(body).snapshot; const rows=await pg.setup.query("SELECT count(*)::int n,count(*) FILTER (WHERE p.archived)::int archived FROM read_snapshot_products p JOIN read_snapshot_tokens t ON t.snapshot_id=p.snapshot_id WHERE t.id=$1",[token]); console.log("snapshot",JSON.stringify(rows.rows[0])); }
      else console.log(body.slice(0,300));
    }
  } finally { await http.close(); }
} finally { await pg.close(); }
