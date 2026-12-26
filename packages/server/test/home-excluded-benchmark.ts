import { randomUUID } from "node:crypto";
import { loadavg } from "node:os";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { fixture } from "./pg-fixture.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { ReadProvider } from "../src/read-provider.ts";

// 새 홈 조회의 저장 시간(T277-228 다). 격리 PG17: DATABASE_URL=... node packages/server/test/home-excluded-benchmark.ts <자료> [반복]
//   mixed      상품 5,000, 송장 확인 5,000 + 취소 5,000(취소는 모두 빠진 주문)
//   held       막힌 주문 10,000건이 모두 할 일을 가리킴(DB.md §30.9의 극단)
//   calendars  서로 다른 달력 5,000개가 1년 안에 발주할 날이 없음
// BENCH_BASELINE에 견줄 저장소의 경로를 주면 같은 DB에서 번갈아 잰다. BENCH_STATISTICS=off면 통계 없이 잰다(서버의 autovacuum도 꺼야 한다).
const scenario = process.argv[2] ?? "mixed", rounds = Number(process.argv[3] ?? 3), statistics = process.env.BENCH_STATISTICS !== "off";
if (!["mixed", "held", "calendars"].includes(scenario)) throw new Error("자료는 mixed, held, calendars여야 합니다");
const pg = await fixture();
try {
  const owner = await pg.owner("성능 합성 판매자"), seller = owner.sellerId, source = randomUUID(), order = randomUUID(), farm = randomUUID();
  const run = (text: string, values: unknown[] = []) => pg.setup.query(text, values);
  await run("BEGIN; SET LOCAL session_replication_role=replica");
  await run("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [seller]);
  await run("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'manual','합성 판매')", [source, seller]);
  await run("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'성능','manual',now()-interval '1 day')", [order, seller, source]);
  await run("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성','supplier','참조','manual','manual','규칙')", [farm, seller]);
  await run("CREATE TEMP TABLE bench_products AS SELECT n,gen_random_uuid() id,gen_random_uuid() opt,gen_random_uuid() supplier,gen_random_uuid() schedule FROM generate_series(1,5000) n");
  await run("INSERT INTO products(id,seller_id,name,default_supplier_id) SELECT id,$1,'상품 '||n,CASE WHEN $3 THEN supplier ELSE $2::uuid END FROM bench_products", [seller, farm, scenario === "calendars"]);
  await run("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT opt,$1,id,'옵션' FROM bench_products", [seller]);
  if (scenario === "calendars") {
    await run("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) SELECT supplier,$1,'공급처 '||n,'supplier','참조','manual','manual','규칙' FROM bench_products", [seller]);
    await run("INSERT INTO product_schedules(id,seller_id,supplier_id,timezone,enabled,revision) SELECT schedule,$1,supplier,'Asia/Seoul',true,0 FROM bench_products", [seller]);
    await run("INSERT INTO schedule_slots(seller_id,schedule_id,local_time,weekdays) SELECT $1,schedule,make_time(9+n%12,n/12%60,0),1+n%127 FROM bench_products", [seller]);
    // 쉬는 기간 49개와 매월 규칙 하나. 모두 이어져 1년이 넘게 쉰다.
    await run("INSERT INTO supplier_closed_days(seller_id,name,scope,day_rule,starts_on,ends_on) SELECT $1,'쉬는 날 '||n,'all_suppliers','dates',current_date-20+(n-1)*9,current_date-20+n*9 FROM generate_series(1,49) n", [seller]);
    await run("INSERT INTO supplier_closed_days(seller_id,name,scope,day_rule) VALUES($1,'말일','all_suppliers','month_last_day')", [seller]);
  } else {
    await run("CREATE TEMP TABLE bench_items AS SELECT n,gen_random_uuid() id,gen_random_uuid() run,gen_random_uuid() exc,gen_random_uuid() claim,gen_random_uuid() shipment,$1 OR n>5000 AS held FROM generate_series(1,10000) n", [scenario === "held"]);
    await run("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT i.id,$1,$2,$3,i.n::text,p.opt,1,'listing','합성','옵션','합성','SALE',now() FROM bench_items i JOIN bench_products p ON p.n=1+(i.n-1)%5000", [seller, order, source]);
    await run("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state,current_shipment_id) SELECT run,$1,id,'primary',$2,'{}','[]',CASE WHEN held THEN '발주보류' ELSE '송장오류' END,CASE WHEN NOT held THEN shipment END FROM bench_items", [seller, farm]);
    await run("INSERT INTO shipments(id,seller_id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at) SELECT shipment,$1,run,1,'CJGLS',n::text,n::text,'{}',$2,'seller',now() FROM bench_items WHERE NOT held", [seller, owner.userId]);
    await run("INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state,deadline_at,deadline_date_only) SELECT claim,$1,id,$2,n::text,'manual','cancel','합성',now(),'판매처처리가능',date_trunc('second',now())+n*interval '1 second',false FROM bench_items WHERE held", [seller, source]);
    await run("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) SELECT exc,$1,'synthetic',CASE WHEN held THEN 'claim' ELSE 'fulfillment' END,CASE WHEN held THEN claim ELSE run END,CASE WHEN held THEN '클레임' ELSE '송장' END,false,'열림',CASE WHEN held THEN date_trunc('second',now())+n*interval '1 second' END FROM bench_items", [seller]);
  }
  await run("COMMIT");
  if (statistics) await run("ANALYZE");
  // This benchmark explicitly loads a local, operator-selected copy of the repository.
  // eslint-disable-next-line no-restricted-syntax
  const Baseline = process.env.BENCH_BASELINE ? (await import(pathToFileURL(resolve(process.env.BENCH_BASELINE, "packages/server/src/read-provider.ts")).href)).ReadProvider as typeof ReadProvider : undefined;
  const servers = [...(Baseline ? [["앞", await readProviderHttp(pg, new Baseline())] as const] : []), ["뒤", await readProviderHttp(pg, new ReadProvider())] as const];
  try {
    console.log(JSON.stringify({ scenario, statistics, rounds, load: loadavg().map(value => Math.round(value * 10) / 10) }));
    for (let round = 1; round <= rounds; round++) for (const [name, http] of round % 2 ? servers : [...servers].reverse()) {
      const load = Math.round(loadavg()[0]! * 10) / 10;
      const firstStart = performance.now(), first = await http.get("/home/summary", owner.token), summary = await first.json(), create = performance.now() - firstStart;
      const followUpStart = performance.now(), followUp = first.ok ? await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token) : null;
      const page = await followUp?.json(), dispatches = followUp ? Math.round(performance.now() - followUpStart) : null;
      console.log(JSON.stringify({ round, name, status: first.status, createMs: Math.round(create), dispatchesStatus: followUp?.status ?? null, dispatchesMs: dispatches,
        excluded: page?.excludedOrders?.orderCount, lines: page?.excludedOrders?.items?.length, next: page?.nextDispatch?.state, nextReason: page?.nextDispatch?.reason, load }));
    }
  } finally { for (const [, http] of servers) await http.close(); }
} finally { await pg.close(); }
