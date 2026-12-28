import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { reschedule, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
beforeEach(() => startDay());
afterAll(async () => { await http?.close(); await pg?.close(); });
const kst = (d: string) => `(date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Seoul')+interval '${d}') AT TIME ZONE 'Asia/Seoul'`;
async function time(batch: string, scheduled: string, due: string) {
  await reschedule(pg, [batch], scheduled);
  await pg.setup.query(`UPDATE order_items i SET dispatch_due_at=${due} FROM po_lines l WHERE l.order_item_id=i.id AND l.batch_id=$1`, [batch]);
}
async function get(path: string, token: string) { const r = await http.get(path, token); expect(r.status, await r.clone().text()).toBe(200); return r.json(); }
it("예외가 없어도 늦은 주문의 할 일과 상세는 같은 긴급 및 기한을 쓴다", async () => {
  const o = await pg.owner("기한 일치"), data = await seedReadProvider(pg, o), { batch } = await seedTodayDispatch(pg, o, data);
  await time(batch, kst("23 hours"), kst("22 hours"));
  const summary = await get("/home/summary", o.token);
  const rows = await get(`/home/tasks?view=rows&homeSnapshot=${summary.snapshot}`, o.token);
  const tasks = await get(`/home/tasks?homeSnapshot=${summary.snapshot}`, o.token);
  expect(summary.urgent.value).toBe(1);
  expect(rows.items[0]).toMatchObject({ urgent: true, group: "pending_dispatch", dispatch: { dispatchAttention: { urgentReason: "shipping_deadline", lateOrderCount: 1 } } });
  expect(tasks.items[0]).toMatchObject({ urgent: true, dueAt: rows.items[0].dispatch.dispatchAttention.earliestDeadline.at });
});
it("자동 발주의 기한 예외는 상품 할 일 하나로 저장한다", async () => {
  const o = await pg.owner("자동 발주 기한"), data = await seedReadProvider(pg, o), { batch } = await seedTodayDispatch(pg, o, data, { channel: "trade_link", mode: "automatic" });
  await time(batch, kst("23 hours"), kst("22 hours"));
  await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action,due_at) VALUES($1,'dispatch_after_due','batch',$2,'발주','열림',true," + kst("22 hours") + ")", [o.sellerId, batch]);
  const summary = await get("/home/summary", o.token), rows = await get(`/home/tasks?view=rows&homeSnapshot=${summary.snapshot}`, o.token);
  expect(summary).toMatchObject({ taskCoverage: "complete", todoBreakdown: { product: { value: 1 }, dispatch: { value: 0 } } });
  expect(rows.items).toHaveLength(1); expect(rows.items[0]).toMatchObject({ group: "shipping_deadline", urgent: true, taskCount: 1 });
  const stored = await pg.setup.query("SELECT derived_on_read,exception_ids FROM read_snapshot_tasks WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1) AND target_id=$2", [summary.snapshot, batch]);
  expect(stored.rows).toHaveLength(1); expect(stored.rows[0].derived_on_read).toBe(false); expect(stored.rows[0].exception_ids).toHaveLength(1);
});

it.each([
  { name: "자체 출고", channel: "self", mode: "manual", scheduled: "23 hours", due: "22 hours" },
  { name: "내일 이후 발주", channel: "manual", mode: "manual", scheduled: "47 hours", due: "46 hours" },
])("$name의 기한 예외를 상품 할 일로 보존한다", async ({ name, channel, mode, scheduled, due }) => {
  const o = await pg.owner(name), data = await seedReadProvider(pg, o), { batch } = await seedTodayDispatch(pg, o, data, { channel, mode });
  await time(batch, kst(scheduled), kst(due));
  await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action,due_at) VALUES($1,'dispatch_after_due','batch',$2,'발주','열림',true," + kst(due) + ")", [o.sellerId, batch]);
  const summary = await get("/home/summary", o.token), rows = await get(`/home/tasks?view=rows&homeSnapshot=${summary.snapshot}`, o.token);
  expect(summary).toMatchObject({ taskCoverage: "complete", todoBreakdown: { product: { value: 1 }, dispatch: { value: 0 } } });
  expect(rows.items).toHaveLength(1); expect(rows.items[0]).toMatchObject({ group: "shipping_deadline", urgent: true });
  if (channel === "self") { const tasks = await get(`/home/tasks?homeSnapshot=${summary.snapshot}`, o.token); expect(tasks.items[0].dispatchAttention).toBeUndefined(); }
  if (channel === "manual") {
    await time(batch, kst("23 hours"), kst("22 hours"));
    const next = await get("/home/summary", o.token), page = await get(`/home/tasks?view=rows&homeSnapshot=${next.snapshot}`, o.token);
    expect(next.taskCoverage).toBe("complete"); expect(page.items).toHaveLength(1); expect(page.items[0].group).toBe("pending_dispatch");
  }
});

it("옵션 없는 매칭 필요 주문의 클레임은 상품을 추정하지 않고 판매처의 이름으로 보이며, 상품을 모르는 발주 때문에 부분 확인이다", async () => {
  const o = await pg.owner("옵션 없는 매칭 클레임"), data = await seedReadProvider(pg, o), { batch } = await seedTodayDispatch(pg, o, data);
  const item = (await pg.setup.query("SELECT i.id,l.fulfillment_id FROM order_items i JOIN po_lines l ON l.order_item_id=i.id WHERE l.batch_id=$1", [batch])).rows[0];
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [o.sellerId, o.userId]);
    await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=$1", [item.id]);
    const run = (await pg.setup.query("UPDATE fulfillment_runs SET state='매칭필요',version=version+1 WHERE id=$1 RETURNING version", [item.fulfillment_id])).rows[0];
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'fulfillment',$2,'TRN-ORD-02','신규','매칭필요',$3,'system',clock_timestamp(),'합성',gen_random_uuid())", [o.sellerId, item.fulfillment_id, run.version]);
    const claim = (await pg.setup.query("INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state) VALUES($1,$2,$3,gen_random_uuid()::text,'manual','return','합성',clock_timestamp(),'접수감지') RETURNING id", [o.sellerId, item.id, data.sourceId])).rows[0].id;
    await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,'claim_check','claim',$2,'클레임',false,'열림')", [o.sellerId, claim]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const summary = await get("/home/summary", o.token), tasks = await get(`/home/tasks?homeSnapshot=${summary.snapshot}`, o.token);
  expect(summary).toMatchObject({ taskCoverage: "partial", taskCheckState: "failed" });
  expect(tasks.items.filter((task: { processingAction: string }) => task.processingAction === "claim_confirmation")).toMatchObject([{ relation: "unlinked_claim", products: [], listing: { salesSourceId: data.sourceId } }]);
});

it("품목명 누락 2000건을 한 옵션의 한 할 일로 합친다", async () => {
  const { columns, publish } = await import("../../db/scripts/supplier-template-test.ts");
  const o = await pg.owner("대량 품목명 누락"), data = await seedReadProvider(pg, o), { batch, supplier } = await seedTodayDispatch(pg, o, data);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [o.sellerId, o.userId]);
    const version = await publish(pg.setup, supplier, undefined, columns());
    await pg.setup.query("CREATE TEMP TABLE stress (oid uuid, item uuid, run uuid, line uuid, exclusion uuid, exception uuid) ON COMMIT DROP");
    await pg.setup.query("INSERT INTO stress SELECT gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid() FROM generate_series(1,2000)");
    await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) SELECT oid,$1,$2,oid::text,'manual',clock_timestamp() FROM stress", [o.sellerId, data.sourceId]);
    await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT item,$1,oid,$2,item::text,$3,1,'listing','합성','옵션','합성','SALE',clock_timestamp() FROM stress", [o.sellerId, data.sourceId, data.optionIds[0]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state) SELECT run,$1,item,'primary',$2,'{}','[]','신규' FROM stress", [o.sellerId, supplier]);
    await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT line,$1,$2,run,item,'합성','옵션','[]',1,$3 FROM stress", [o.sellerId, batch, supplier]);
    await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT $1,item,run,$2,line FROM stress", [o.sellerId, batch]);
    await pg.setup.query("INSERT INTO po_exclusions(id,seller_id,batch_id,order_item_id,reason,checked_at) SELECT exclusion,$1,$2,item,'양식 필수 칸 비어 있음',clock_timestamp() FROM stress", [o.sellerId, batch]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,due_at,state) SELECT exception,$1,'template_required_missing','order_item',item,'발주',false,clock_timestamp()+interval '1 hour','열림' FROM stress", [o.sellerId]);
    await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT $1,exception,item FROM stress", [o.sellerId]);
    await pg.setup.query("INSERT INTO po_exclusion_template_columns(seller_id,exclusion_id,batch_id,supplier_id,template_version_id,exception_id,column_position) SELECT $1,exclusion,$2,$3,$4,exception,1 FROM stress", [o.sellerId, batch, supplier, version]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const start = performance.now(), response = await http.get("/home/summary", o.token), elapsed = performance.now() - start;
  const result = await response.json();
  console.log(JSON.stringify({ case: "supplier_name_missing_2000", status: response.status, elapsedMs: elapsed, coverage: result.taskCoverage }));
  expect(response.status).toBe(200); expect(elapsed).toBeLessThan(2000); expect(result.taskCoverage).toBe("complete");
  const stored = await pg.setup.query("SELECT exception_ids FROM read_snapshot_tasks WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1) AND action_key='supplier_item_name_missing'", [result.snapshot]);
  expect(stored.rows).toHaveLength(1); expect(stored.rows[0].exception_ids).toHaveLength(2000);
}, 120_000);
