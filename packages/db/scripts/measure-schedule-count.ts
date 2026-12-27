import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadavg } from "node:os";
import { environment } from "./g11-test-env.ts";
import { insert } from "./g11-fixture.ts";
import { fixture } from "./supplier-template-test.ts";

// T277-255 발주 준비 네 칸(DB.md §22.6)의 조회 시간. 격리 PG17 전용이며 db:verify에는 넣지 않는다.
// 실행: node scripts/measure-schedule-count.ts <견줄 DB.md> [상품 수] [기다리는 주문 수] [횟수]
// 상품으로 모은 준비됨(T277-301, sql:ready-products)도 함께 잰다. 서버처럼 기다리는 주문을 빈 배열로 넣는다.
// 같은 자료에서 견줄 문서의 식과 지금 문서의 식을 번갈아 돌리고 중앙값과 실행 계획을 적는다.
const [base, products = "1000", orders = "5000", runs = "15"] = process.argv.slice(2); assert(base, "견줄 DB.md의 경로");
const take = (doc: string, name = "preparation") => { const parts = doc.split(`<!-- sql:${name} -->\n\`\`\`sql\n`); assert.equal(parts.length, 2, name); return parts[1]!.split("\n```")[0]!; };
const contract = await readFile(new URL("../../../docs/contracts/DB.md", import.meta.url), "utf8"), now = take(contract);
const sources = { 앞: take(await readFile(base, "utf8")), 지금: now, "준비됨(상품마다)": take(contract, "ready-products").replace(":preparation", () => now).replace(":waiting_items", () => "'{}'") };
const e = await environment("schedulespeed");
try {
  await e.migrate(); const db = await e.client(), app = await e.client("sellerorder_app");
  await db.query("BEGIN"); const a = await fixture(db); await db.query("COMMIT");
  // 공급처 20곳: 켜짐 10, 모두 끔 5, 정한 적 없음 5. 상품마다 옵션 둘, 상품의 절반은 따로 정한 시각을 모두 끔. 기다리는 주문은 옵션에 고르게 둔다.
  // 통계 없음을 재는 동안 자동 분석이 끼어들지 않게 한다. 끼어들면 앞쪽 몇 번만 느려 값이 섞인다.
  for (const table of ["suppliers", "skus", "option_components", "product_schedules", "schedule_slots", "products", "sale_options", "order_items", "fulfillment_runs", "exceptions", "exception_targets"]) await db.query(`ALTER TABLE ${table} SET (autovacuum_enabled=false)`);
  await db.query("BEGIN; SET LOCAL session_replication_role=replica");
  await db.query("CREATE TABLE m_supplier AS SELECT n,gen_random_uuid() id,gen_random_uuid() schedule FROM generate_series(0,19) n");
  await db.query("CREATE TABLE m_product AS SELECT n,gen_random_uuid() id,gen_random_uuid() schedule FROM generate_series(0,$1::int-1) n", [products]);
  await db.query("CREATE TABLE m_option AS SELECT n,gen_random_uuid() id FROM generate_series(0,$1::int*2-1) n", [products]);
  await db.query("CREATE TABLE m_order AS SELECT n,gen_random_uuid() id FROM generate_series(0,$1::int-1) n", [orders]);
  await db.query("CREATE TABLE m_task AS SELECT n,gen_random_uuid() id FROM generate_series(0,19) n");
  const fill = (sql: string) => db.query(sql.replaceAll("$S", `'${a.seller}'::uuid`));
  await fill("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) SELECT id,$S,'합성','supplier','합성','manual','review','합성' FROM m_supplier");
  await fill("INSERT INTO product_schedules(id,seller_id,supplier_id,timezone,enabled,revision) SELECT schedule,$S,id,'Asia/Seoul',true,0 FROM m_supplier WHERE n<15");
  await fill("INSERT INTO schedule_slots(seller_id,schedule_id,local_time,weekdays,enabled) SELECT $S,schedule,t,127,n<10 FROM m_supplier,unnest(ARRAY['10:00','16:00']::time[]) t WHERE n<15");
  await fill("INSERT INTO products(id,seller_id,name,default_supplier_id,default_schedule_id) SELECT p.id,$S,'합성',s.id,CASE WHEN p.n/20%2=0 THEN p.schedule END FROM m_product p JOIN m_supplier s ON s.n=p.n%20");
  await fill("INSERT INTO product_schedules(id,seller_id,product_id,timezone,enabled,revision) SELECT schedule,$S,id,'Asia/Seoul',true,0 FROM m_product WHERE n/20%2=0");
  await fill("INSERT INTO schedule_slots(seller_id,schedule_id,local_time,weekdays,enabled) SELECT $S,schedule,'17:00',127,false FROM m_product WHERE n/20%2=0");
  await fill("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT o.id,$S,p.id,'합성' FROM m_option o JOIN m_product p ON p.n=o.n/2");
  // 네 칸을 갖춘 상품이 되도록 옵션마다 구성 SKU를 둔다. SKU는 공급처마다 하나다.
  await fill("INSERT INTO skus(id,seller_id,code,name,supplier_id) SELECT schedule,$S,'합성-'||n,'합성',id FROM m_supplier");
  await fill("INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) SELECT $S,o.id,s.schedule,1 FROM m_option o JOIN m_supplier s ON s.n=(o.n/2)%20");
  await db.query(`INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT x.id,$1,$2,$3,'측정-'||x.n,o.id,1,'listing','합성','합성','합성','SALE',now() FROM m_order x JOIN m_option o ON o.n=x.n%($4::int*2)`, [a.seller, a.order, a.source, products]);
  await fill("INSERT INTO fulfillment_runs(seller_id,order_item_id,supplier_id,kind,option_snapshot,components_snapshot,state) SELECT $S,x.id,p.default_supplier_id,'primary','{}','[]','발주대기' FROM m_order x JOIN order_items i ON i.id=x.id JOIN sale_options o ON o.id=i.sale_option_id JOIN products p ON p.id=o.product_id");
  await fill("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) SELECT t.id,$S,'dispatch_time_missing','supplier',s.id,'발주',false,'열림' FROM m_task t JOIN m_supplier s ON s.n=t.n");
  await fill("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT $S,t.id,r.order_item_id FROM fulfillment_runs r JOIN m_supplier s ON s.id=r.supplier_id JOIN m_task t ON t.n=s.n");
  await db.query("COMMIT");
  const options = (await db.query("SELECT id FROM m_option ORDER BY n")).rows.map(r => r.id as string), items = (await db.query("SELECT id FROM m_order ORDER BY n")).rows.map(r => r.id as string);
  const bind = (sql: string) => { const values: Record<string, unknown> = { seller: a.seller, on_sale_options: options, waiting_items: items }, used: string[] = []; const text = sql.replace(/(?<!:):([a-z_]+)/g, (_, k: string) => { assert(k in values, k); if (!used.includes(k)) used.push(k); return `$${used.indexOf(k) + 1}`; }); return { text, values: used.map(k => values[k]) }; };
  await insert(db, "sales_sources", { seller_id: a.seller, kind: "toss", label: "합성" });
  await app.query("BEGIN; SET LOCAL ROLE sellerorder_app"); await app.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [a.seller, a.user]);
  process.stdout.write(`상품 ${products} · 옵션 ${options.length} · 기다리는 주문 ${orders} · 앱 역할(RLS 적용) · 번갈아 ${runs}번(통계 없음은 3번)\n`);
  for (const stats of ["통계 없음", "통계 있음"]) {
    if (stats === "통계 있음") await db.query("ANALYZE");
    const times: Record<string, number[]> = Object.fromEntries(Object.keys(sources).map(k => [k, []]));
    for (let n = 0; n < (stats === "통계 있음" ? Number(runs) : 3); n++) for (const [k, sql] of Object.entries(sources)) { const at = performance.now(), r = await app.query(bind(sql)); times[k]!.push(performance.now() - at); assert.equal(r.rowCount, k.startsWith("준비됨") ? Number(products) : options.length); }
    for (const [k, v] of Object.entries(times)) { const o = v.toSorted((x, y) => x - y); process.stdout.write(`${stats}\t${k}\t중앙값 ${o[Math.floor(o.length / 2)]!.toFixed(1)}ms (${o[0]!.toFixed(1)}~${o.at(-1)!.toFixed(1)})\t부하 ${loadavg()[0]!.toFixed(1)}\n`); }
    if (process.env.MEASURE_PLAN) for (const [k, sql] of Object.entries(sources)) { const q = bind(sql); process.stdout.write(`\n[${stats} ${k}]\n${(await app.query({ text: `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) ${q.text}`, values: q.values })).rows.map(r => r["QUERY PLAN"]).filter((x: string) => x.length < 400).join("\n")}\n`); }
  }
  await app.query("ROLLBACK");
} finally { await e.close(); }
