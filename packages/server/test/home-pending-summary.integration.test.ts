import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { S } from "../src/read-model.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { reschedule, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
beforeEach(() => startDay());
afterAll(async () => { await http?.close(); await pg?.close(); });

it("직접 전달 자동 방식의 발주와 파일 전달 예외는 한 할 일이며 실제 상품주문 수를 쓴다", async () => {
  const owner = await pg.owner("발주 할 일 판매자"), data = await seedReadProvider(pg, owner, 2);
  const { batch } = await seedTodayDispatch(pg, owner, data, { channel: "manual", mode: "automatic" });
  await pg.setup.query("INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,state,immediate_action) VALUES($1,'file_delivery_required','batch',$2,'발주','열림',false)", [owner.sellerId, batch]);
  const response = await http.get("/home/summary", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json();
  expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { state: "known", value: 1 }, pendingDispatch: { state: "known", pendingBatchCount: 1, pendingOrderCount: 2 } });
  const taskResponse = await http.get(`/home/tasks?filter=urgent&homeSnapshot=${summary.snapshot}`, owner.token);
  expect(taskResponse.status).toBe(200);
  const page = await taskResponse.json();
  expect(page.items).toHaveLength(1);
  expect(page.items[0]).toMatchObject({ processingAction: "send_batch", group: "pending_dispatch", target: { kind: "batch", id: batch }, urgent: true, affectedCount: 2 });
  const stored = await pg.setup.query("SELECT derived_on_read,exception_ids,product_ids FROM read_snapshot_tasks WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1) AND target_id=$2", [summary.snapshot, batch]);
  expect(stored.rows).toHaveLength(1);
  expect(stored.rows[0]).toMatchObject({ derived_on_read: true, exception_ids: [] });
  expect(new Set(stored.rows[0].product_ids)).toEqual(new Set(data.productIds));
});

it("발주 줄 상품을 확인하지 못하면 부분 확인이며 확인된 0을 내지 않는다", async () => {
  const owner = await pg.owner("상품 미확인 발주 판매자"), data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const item = (await pg.setup.query("SELECT order_item_id FROM po_lines WHERE batch_id=$1", [batch])).rows[0].order_item_id;
  await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=$1", [item]);
  const response = await http.get("/home/summary", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toMatchObject({ taskCoverage: "partial", taskCheckState: "failed", urgent: { state: "uncollected", value: null },
    pendingDispatch: { state: "uncollected", pendingBatchCount: null, pendingOrderCount: null } });
});

it("확정 전 배정이 없는 남은 줄과 되살린 줄을 같은 차수에 저장한다", async () => {
  const owner = await pg.owner("남은 발주 줄 판매자"), data = await seedReadProvider(pg, owner, 2);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const lines = (await pg.setup.query("SELECT l.id,l.order_item_id FROM po_lines l WHERE l.batch_id=$1 ORDER BY l.id", [batch])).rows;
  await pg.setup.query("DELETE FROM po_assignments WHERE batch_id=$1 AND order_item_id=$2", [batch, lines[0].order_item_id]);
  await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at,override_by,override_at) VALUES($1,$2,$3,'매칭 필요',clock_timestamp(),$4,clock_timestamp())", [owner.sellerId, batch, lines[1].order_item_id, owner.userId]);
  const response = await http.get("/home/summary", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json();
  const stored = await pg.setup.query("SELECT i.order_item_id FROM read_snapshot_dispatch_items i JOIN read_snapshot_tokens t ON t.snapshot_id=i.snapshot_id WHERE t.id=$1 AND i.batch_id=$2", [summary.snapshot, batch]);
  expect(new Set(stored.rows.map(row => row.order_item_id))).toEqual(new Set(lines.map(row => row.order_item_id)));
  expect(summary.dispatchCoverage).toBe("complete");
  expect(summary.pendingDispatch).toMatchObject({ pendingBatchCount: 1, pendingOrderCount: 2 });
});

it("실제 홈 요약은 남은 발주서와 상품주문을 다른 단위로 세고 경로 미확인을 분리한다", async () => {
  const owner = await pg.owner("보낼 발주 요약 판매자");
  const data = await seedReadProvider(pg, owner, 3), { batch } = await seedTodayDispatch(pg, owner, data);
  const schema = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  (createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
  ajv.addSchema({ ...schema, $id: "https://sellerorder.invalid/pending-http", $schema: "https://json-schema.org/draft/2020-12/schema" });
  const validate = ajv.compile({ $ref: "https://sellerorder.invalid/pending-http#/components/schemas/HomeSummary" });
  async function read() {
    const response = await http.get("/home/summary", owner.token);
    expect(response.status, await response.clone().text()).toBe(200);
    const value = await response.json(); expect(validate(value), JSON.stringify(validate.errors)).toBe(true); return value.pendingDispatch;
  }
  expect(await read()).toMatchObject({ state: "known", pendingBatchCount: 1, pendingOrderCount: 3, overdueBatchCount: 0, sendButtonBatchCount: 0 });
  await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds[2]]);
  const unrelated = randomUUID();
  await pg.setup.query("INSERT INTO products(id,seller_id,name,retired_at) VALUES($1,$2,'무관한 보관 상품',clock_timestamp())", [unrelated, owner.sellerId]);
  const firstSummary = await http.get("/home/summary", owner.token); expect(firstSummary.status).toBe(200);
  const firstBody = await firstSummary.json();
  const storedProducts = (await pg.setup.query("SELECT p.product_id FROM read_snapshot_products p JOIN read_snapshot_tokens t ON t.snapshot_id=p.snapshot_id WHERE t.id=$1", [firstBody.snapshot])).rows.map(row => row.product_id);
  expect(storedProducts).toContain(data.productIds[2]); expect(storedProducts).not.toContain(unrelated);
  const previewResponse = await http.get(`/home/dispatches?homeSnapshot=${firstBody.snapshot}`, owner.token); expect(previewResponse.status).toBe(200);
  const preview = (await previewResponse.json()).items[0].productPreview;
  expect(preview.products).toHaveLength(3); expect(preview.remainingProductCount).toBe(0); expect(preview.remainingOrderCount).toBe(0);
  const first = await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${firstBody.snapshot}&limit=2`, owner.token);
  expect(first.status, await first.clone().text()).toBe(200); const page1 = await first.json();
  expect(page1.items).toHaveLength(2); expect(page1.dispatchGroups.today).toBe(false);
  const second = await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${firstBody.snapshot}&limit=2&cursor=${page1.nextCursor}`, owner.token);
  expect(second.status, await second.clone().text()).toBe(200); const page2 = await second.json();
  expect(page2.items).toHaveLength(1); expect(page2.dispatchGroups.today).toBe(true);
  const items = [...page1.items, ...page2.items];
  expect(items.map((item: { name: string }) => item.name)).toEqual([...items.map((item: { name: string }) => item.name)].sort());
  expect(items.reduce((sum: number, item: { pendingDispatch: { pendingOrderCount: number } }) => sum + item.pendingDispatch.pendingOrderCount, 0)).toBe(firstBody.pendingDispatch.pendingOrderCount);
  expect(items.find((item: { id: string }) => item.id === data.productIds[2]).pendingDispatch.archived).toBe(true);
  await reschedule(pg, [batch], "scheduled_at-interval '2 days'");
  expect(await read()).toMatchObject({ pendingBatchCount: 1, pendingOrderCount: 3, overdueBatchCount: 1 });
  const frozen = await http.get("/home/summary", owner.token); const frozenSummary = await frozen.json();
  await pg.setup.query("UPDATE purchase_orders SET channel_snapshot='unknown_legacy' WHERE id=$1", [batch]);
  const frozenPage = await http.get(`/home/dispatches?homeSnapshot=${frozenSummary.snapshot}`, owner.token);
  expect(frozenPage.status, await frozenPage.clone().text()).toBe(200);
  expect((await frozenPage.json()).items[0]).toMatchObject({ id: batch, route: "manual", fileReceived: null });
  expect(await read()).toMatchObject({ pendingBatchCount: 0, pendingOrderCount: 0, unknownRouteBatchCount: 1 });
  const uncertainResponse = await http.get("/home/summary", owner.token);
  expect(uncertainResponse.status).toBe(200);
  expect(await uncertainResponse.json()).toMatchObject({ taskCoverage: "partial", taskCheckState: "failed", urgent: { state: "uncollected", value: null }, remainingTodos: { state: "uncollected", value: null }, pendingDispatch: { state: "known" } });
  await expect(pg.setup.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [batch])).rejects.toThrow("차수에 고정한 자체 출고 구분 변경 금지");
  await seedTodayDispatch(pg, owner, data, { channel: "self" });
  expect(await read()).toMatchObject({ pendingBatchCount: 0, pendingOrderCount: 0, unknownRouteBatchCount: 1 });
  const other = await pg.owner("다른 판매자");
  const response = await http.get("/home/summary", other.token); expect(response.status).toBe(200);
  expect((await response.json()).pendingDispatch).toMatchObject({ state: "known", pendingBatchCount: 0, failedSources: null });
});


it("TRN-PO-01의 전송전확인 차수는 실제 HTTP에서 보낼 발주에 남는다", async () => {
  const owner = await pg.owner("전송전확인 판매자"), data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const updated = await pg.setup.query("UPDATE purchase_orders SET state='전송전확인',version=version+1 WHERE id=$1 RETURNING version", [batch]);
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,'TRN-PO-01','차수열림','전송전확인',$3,'system',clock_timestamp(),'합성',gen_random_uuid())", [owner.sellerId, batch, updated.rows[0].version]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json(); expect(summary.pendingDispatch).toMatchObject({ pendingBatchCount: 1, pendingOrderCount: 1 });
  const page = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token); expect(page.status).toBe(200);
  expect((await page.json()).items[0]).toMatchObject({ id: batch, group: "today", fileReceived: null });
});

it("전달 시각이 없는 전송중 차수의 기한 상세는 저장하지 않는다", async () => {
  const owner = await pg.owner("전송 중 발송 기한 판매자"), data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=date_trunc('second',b.scheduled_at)-interval '1 day' FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [batch]);
  const line = (await pg.setup.query("SELECT fulfillment_id FROM po_lines WHERE batch_id=$1", [batch])).rows[0];
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    for (const [table, id, domain, column, from, to, transition] of [["fulfillment_runs", line.fulfillment_id, "fulfillment", "fulfillment_id", "신규", "발주대기", "TRN-ORD-01"],
      ["purchase_orders", batch, "batch", "batch_id", "차수열림", "전송전확인", "TRN-PO-01"], ["purchase_orders", batch, "batch", "batch_id", "전송전확인", "전송중", "TRN-PO-03"]] as const) {
      const updated = await pg.setup.query(`UPDATE ${table} SET state=$2,version=version+1${to === "전송중" ? ",frozen_at=clock_timestamp()" : ""} WHERE id=$1 AND state=$3 RETURNING version`, [id, to, from]);
      expect(updated.rowCount).toBe(1);
      await pg.setup.query(`INSERT INTO state_events(seller_id,domain,${column},transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'system',clock_timestamp(),'합성',gen_random_uuid())`, [owner.sellerId, domain, id, transition, from, to, updated.rows[0].version]);
    }
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const body = await response.json();
  const row = (await pg.setup.query("SELECT s.batch_state,s.delivered_at,s.earliest_dispatch_due_at,s.late_order_count FROM read_snapshot_dispatches s JOIN read_snapshot_tokens t ON t.snapshot_id=s.snapshot_id WHERE t.id=$1 AND s.batch_id=$2", [body.snapshot, batch])).rows[0];
  expect(row).toEqual({ batch_state: "전송중", delivered_at: null, earliest_dispatch_due_at: null, late_order_count: null });
});

it("발주 예정과 발송 기한의 같은 시각 및 1마이크로초 차이를 PostgreSQL에서 비교한다", async () => {
  const owner = await pg.owner("발송 기한 경계 판매자"), data = await seedReadProvider(pg, owner, 2);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  await reschedule(pg, [batch], "date_trunc('second',scheduled_at)");
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=b.scheduled_at FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [batch]);
  const firstResponse = await http.get("/home/summary", owner.token); expect(firstResponse.status).toBe(200);
  const first = await firstResponse.json();
  const row = async (snapshot: string) => (await pg.setup.query("SELECT earliest_dispatch_due_at,late_order_count FROM read_snapshot_dispatches WHERE snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1) AND batch_id=$2", [snapshot, batch])).rows[0];
  expect(await row(first.snapshot)).toMatchObject({ late_order_count: 0 });
  await reschedule(pg, [batch], "scheduled_at+interval '1 microsecond'");
  const secondResponse = await http.get("/home/summary", owner.token); expect(secondResponse.status).toBe(200);
  const second = await secondResponse.json();
  expect(await row(second.snapshot)).toMatchObject({ late_order_count: 2 });
  expect(await row(first.snapshot)).toMatchObject({ late_order_count: 0 });
});

it("교환 재발송의 기한은 발주 상세의 원 판매 주문 기한과 초과 수에서 뺀다", async () => {
  const owner = await pg.owner("교환 재발송 기한 판매자"), data = await seedReadProvider(pg, owner);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  const replacementItem = (await pg.setup.query("SELECT i.id FROM order_items i WHERE i.seller_id=$1 AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.order_item_id=i.id) ORDER BY i.id LIMIT 1", [owner.sellerId])).rows[0].id;
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    // Seed the historical fulfillment chain in isolation; the actual home snapshot uses normal guards.
    await pg.setup.query("RESET ROLE; SET LOCAL session_replication_role=replica");
    const prior = (await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state,ended_at) VALUES($1,$2,'primary',$3,'{}','[]','신규',clock_timestamp()) RETURNING id", [owner.sellerId, replacementItem, supplier])).rows[0].id;
    const claim = (await pg.setup.query("INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state) VALUES($1,$2,$3,gen_random_uuid()::text,'manual','exchange','합성',clock_timestamp(),'접수감지') RETURNING id", [owner.sellerId, replacementItem, data.sourceId])).rows[0].id;
    const run = (await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,supplier_id,replacement_claim_id,prior_run_id,option_snapshot,components_snapshot,state) VALUES($1,$2,'replacement',$3,$4,$5,'{}','[]','신규') RETURNING id", [owner.sellerId, replacementItem, supplier, claim, prior])).rows[0].id;
    const line = (await pg.setup.query("INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) VALUES($1,$2,$3,$4,'합성','옵션','[]',1,$5) RETURNING id", [owner.sellerId, batch, run, replacementItem, supplier])).rows[0].id;
    await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) VALUES($1,$2,$3,$4,$5)", [owner.sellerId, replacementItem, run, batch, line]);
    await pg.setup.query("UPDATE purchase_orders SET scheduled_at=date_trunc('second',scheduled_at) WHERE id=$1", [batch]);
    await pg.setup.query("UPDATE order_items i SET dispatch_due_at=date_trunc('second',b.scheduled_at)+CASE WHEN i.id=$2 THEN -interval '1 day' ELSE interval '1 day' END FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [batch, replacementItem]);
    await pg.setup.query("SET LOCAL session_replication_role=origin; SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const body = await response.json();
  const actual = (await pg.setup.query("SELECT s.late_order_count,s.earliest_dispatch_due_at=b.scheduled_at+interval '1 day' AS matches_primary,(SELECT count(*)::int FROM read_snapshot_dispatch_items i WHERE i.snapshot_id=s.snapshot_id AND i.batch_id=s.batch_id) AS orders FROM read_snapshot_dispatches s JOIN purchase_orders b ON b.id=s.batch_id WHERE s.snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1) AND s.batch_id=$2", [body.snapshot, batch])).rows[0];
  expect(actual).toEqual({ late_order_count: 0, matches_primary: true, orders: 2 });
});

it("첫 표시줄 뒤 원본 기한과 시각 경계가 바뀌어도 발주 상세는 snapshot 기준을 지킨다", async () => {
  const owner = await pg.owner("발주 상세 페이지 고정 판매자"), data = await seedReadProvider(pg, owner);
  const one = await seedTodayDispatch(pg, owner, data), two = await seedTodayDispatch(pg, owner, data);
  await reschedule(pg, [one.batch, two.batch], "timestamptz '2026-12-10 23:59:59+09'");
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=b.scheduled_at+interval '1 day' FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=ANY($1::uuid[])", [[one.batch, two.batch]]);

  let readAt = new Date("2026-12-10T23:29:58+09:00");
  const reads = new ReadProvider(), snapshotTimes = new Map<string, Date>();
  const load = reads.source.load.bind(reads.source), select = reads.snapshots.select.bind(reads.snapshots);
  // 업무 시각을 고정하고 실제 DB가 만든 스냅샷 식별자와 원본 asOf에 묶는다.
  vi.spyOn(reads.source, "load").mockImplementation(async context => ({ ...await load(context), asOf: readAt.toISOString() }));
  vi.spyOn(reads.snapshots, "select").mockImplementation(async (...args) => {
    const selection = await select(...args), { root } = selection;
    const key = `${root.id}/${root.as_of.toISOString()}`;
    const asOf = snapshotTimes.get(key) ?? readAt;
    snapshotTimes.set(key, asOf);
    return { ...selection, root: { ...root, as_of: asOf } };
  });
  const timedHttp = await readProviderHttp(pg, reads);
  try {
    async function get(path: string): Promise<S["HomeTaskRowPage"]> {
      const response = await timedHttp.get(path, owner.token);
      expect(response.status, await response.clone().text()).toBe(200);
      return response.json();
    }
    const first = await get("/home/tasks?view=rows&limit=1");
    expect(first.hasMore).toBe(true);
    expect(first.asOf).toBe(readAt.toISOString());
    const path = `/home/tasks?view=rows&homeSnapshot=${first.snapshot}&limit=1&cursor=${first.nextCursor}`;
    const before = await get(path);
    expect(before.items[0]).toMatchObject({ urgent: false, dispatch: { group: "today", dispatchAttention: { lateOrderCount: 0, urgentReason: "none" } } });
    const targetBatch = before.items[0]!.dispatch!.id;
    const target = (page: S["HomeTaskRowPage"]) => page.items.find(row => row.dispatch?.id === targetBatch);

    const freshPath = "/home/tasks?view=rows&expandDispatch=true";
    readAt = new Date("2026-12-10T23:30:00+09:00");
    const acrossSchedule = await get(freshPath);
    expect(target(acrossSchedule)).toMatchObject({ urgent: true, dispatch: { dispatchAttention: { lateOrderCount: 0, urgentReason: "dispatch_schedule" } } });

    await pg.setup.query("UPDATE order_items i SET dispatch_due_at=b.scheduled_at-interval '1 day' FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [targetBatch]);
    readAt = new Date("2026-12-11T00:00:01+09:00");
    const after = await get(path);
    expect(after.items).toEqual(before.items); expect(after.groupCounts).toEqual(first.groupCounts); expect(after.asOf).toBe(first.asOf);
    const fresh = await get(freshPath);
    expect(fresh.asOf).toBe(readAt.toISOString());
    expect(target(fresh)?.dispatch).toMatchObject({ group: "overdue", dispatchAttention: { lateOrderCount: 1, taskKind: "dispatch_after_due", urgentReason: "shipping_deadline" } });
  } finally { await timedHttp.close(); }
});

it("KST 23시 59분 59초와 밀리초 999는 첫 페이지와 뒤 페이지에서 각각 시각과 날짜다", async () => {
  const owner = await pg.owner("발송 기한 정밀도 판매자"), data = await seedReadProvider(pg, owner);
  const one = await seedTodayDispatch(pg, owner, data), two = await seedTodayDispatch(pg, owner, data);
  await reschedule(pg, [one.batch, two.batch], "date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'");
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=((b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date-1+time '23:59:59') AT TIME ZONE 'Asia/Seoul' FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [one.batch]);
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=((b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date-1+time '23:59:59.999') AT TIME ZONE 'Asia/Seoul' FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [two.batch]);
  const response = await http.get("/home/tasks?view=rows&limit=1", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const first = await response.json(); expect(first.hasMore).toBe(true);
  const next = await http.get(`/home/tasks?view=rows&homeSnapshot=${first.snapshot}&limit=1&cursor=${first.nextCursor}`, owner.token); expect(next.status).toBe(200);
  const second = await next.json();
  const precision = new Map([first.items[0], second.items[0]].map(row => [row.dispatch.id, row.dispatch.dispatchAttention.earliestDeadline.precision]));
  expect(precision.get(one.batch)).toBe("datetime"); expect(precision.get(two.batch)).toBe("date");
});

it("보낼 발주 다섯 장의 접기·펼치기·선택과 검색을 실제 표시줄에서 적용한다", async () => {
  const owner = await pg.owner("표시줄 발주 접기 판매자"), data = await seedReadProvider(pg, owner);
  for (let index = 0; index < 5; index++) await seedTodayDispatch(pg, owner, data);
  const response = await http.get("/home/tasks?view=rows", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const folded = await response.json();
  expect(folded.total.value).toBe(5); expect(folded.groupCounts.pending_dispatch.value).toBe(5);
  expect(folded.dispatchFold.foldedBatchCount).toBe(2); expect(folded.items).toHaveLength(3);
  const expandedResponse = await http.get(`/home/tasks?view=rows&homeSnapshot=${folded.snapshot}&expandDispatch=true`, owner.token); expect(expandedResponse.status).toBe(200);
  const expanded = await expandedResponse.json(); expect(expanded.items).toHaveLength(5);
  const selectedId = expanded.items[3].dispatch.id;
  const selectedResponse = await http.get(`/home/tasks?view=rows&homeSnapshot=${folded.snapshot}&selectedBatchId=${selectedId}`, owner.token); expect(selectedResponse.status).toBe(200);
  const selected = await selectedResponse.json(); expect(selected.items).toHaveLength(5); expect(selected.dispatchFold.foldedBatchCount).toBe(0);
  const searchResponse = await http.get(`/home/tasks?view=rows&homeSnapshot=${folded.snapshot}&q=${encodeURIComponent("가 합성")}`, owner.token); expect(searchResponse.status).toBe(200);
  const searched = await searchResponse.json(); expect(searched.items).toHaveLength(5); expect(searched.dispatchFold.foldedBatchCount).toBe(0);
});

it.each([["오늘 재실패", 0, "retry"], ["어제 재실패", 1, "retry"], ["오늘 전달 후 종료", 0, "delivered"], ["오늘 전달 후 취소", 0, "canceled"]] as const)("%s의 실제 전달일과 발주서 집합을 지킨다", async (_label, daysAgo, scenario) => {
  const owner = await pg.owner(`${_label} 재전송 검증 판매자`);
  const data = await seedReadProvider(pg, owner, 2), { batch } = await seedTodayDispatch(pg, owner, data);
  const normal = scenario === "retry" && daysAgo === 0 ? await seedReadProvider(pg, owner, 1) : null;
  const normalBatch = normal ? (await seedTodayDispatch(pg, owner, normal)).batch : null;
  const neverSent = scenario === "canceled" ? (await seedTodayDispatch(pg, owner, data)).batch : null;
  const lines = (await pg.setup.query("SELECT id,fulfillment_id FROM po_lines WHERE batch_id=$1 ORDER BY id", [batch])).rows;
  await reschedule(pg, [batch], "date_trunc('second',scheduled_at)+interval '1 microsecond'");
  await pg.setup.query("UPDATE order_items i SET dispatch_due_at=date_trunc('second',b.scheduled_at) FROM po_lines l JOIN purchase_orders b ON b.id=l.batch_id WHERE l.order_item_id=i.id AND b.id=$1", [batch]);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const rules = new Map((await pg.setup.query("SELECT * FROM so_transition_rules() WHERE transition_id=ANY($1::text[])", [["TRN-ORD-01", "TRN-ORD-08", "TRN-PO-01", "TRN-PO-03", "TRN-PO-06", "TRN-PO-12", "TRN-PO-14", "TRN-PO-07"]])).rows.map(row => [row.transition_id, row]));
    const at: Date = (await pg.setup.query("SELECT date_trunc('milliseconds', transaction_timestamp()) - $1::int * interval '1 day' AS at", [daysAgo])).rows[0].at;
    if (daysAgo) await pg.setup.query("UPDATE po_lines SET created_at=$2::timestamptz - interval '1 minute' WHERE batch_id=$1", [batch, at]);
    async function move(id: string, transition: string, freeze = false): Promise<string> {
      const rule = rules.get(transition)!;
      const updated = await pg.setup.query(`UPDATE ${rule.target_table} SET ${rule.state_column}=$2,version=version+1${freeze ? ",frozen_at=$4" : ""} WHERE id=$1 AND ${rule.state_column}=$3 RETURNING version`, freeze ? [id, rule.to_state, rule.from_state, at] : [id, rule.to_state, rule.from_state]);
      expect(updated.rowCount).toBe(1);
      const event = await pg.setup.query(`INSERT INTO state_events(seller_id,domain,${rule.event_column},transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'system',$8,'합성',gen_random_uuid()) RETURNING id`, [owner.sellerId, rule.domain, id, transition, rule.from_state, rule.to_state, updated.rows[0].version, at]);
      return event.rows[0].id;
    }
    for (const line of lines) await move(line.fulfillment_id, "TRN-ORD-01");
    await move(batch, "TRN-PO-01"); await move(batch, "TRN-PO-03", true);
    for (const line of lines) await move(line.fulfillment_id, "TRN-ORD-08");
    const attempt = await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'webhook',$3) RETURNING id", [owner.sellerId, batch, at]);
    const eventId = await move(batch, "TRN-PO-06");
    await pg.setup.query("UPDATE purchase_orders SET delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=$4 WHERE id=$1", [batch, at, attempt.rows[0].id, eventId]);
    await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [lines[0].id]);
    if (scenario === "retry") { await move(batch, "TRN-PO-12"); await move(batch, "TRN-PO-14"); await move(batch, "TRN-PO-07"); }
    if (scenario === "canceled") {
      await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE batch_id=$1 AND ended_at IS NULL", [batch]);
      // TRN-PO-36 belongs to the separate DB migration. Seed only its eventual
      // read state; actual delivery evidence above uses the normal guards.
      await pg.setup.query("RESET ROLE; SET LOCAL session_replication_role=replica");
      await pg.setup.query("UPDATE purchase_orders SET state='취소됨' WHERE id=ANY($1::uuid[])", [[batch, neverSent]]);
      await pg.setup.query("SET LOCAL session_replication_role=origin");
    }
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const stored = await pg.setup.query("SELECT b.state,b.delivered_at,count(*)::int total,count(*) FILTER (WHERE l.ended_at IS NULL)::int remaining FROM purchase_orders b JOIN po_lines l ON l.batch_id=b.id WHERE b.id=$1 GROUP BY b.id", [batch]);
  expect(stored.rows[0]).toMatchObject({ state: scenario === "retry" ? "전달실패" : scenario === "canceled" ? "취소됨" : "전달됨", total: 2, remaining: scenario === "canceled" ? 0 : 1 });
  expect(stored.rows[0].delivered_at).not.toBeNull();
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const body = await response.json(), result = body.pendingDispatch;
  const deadline = (await pg.setup.query("SELECT s.earliest_dispatch_due_at,s.late_order_count FROM read_snapshot_dispatches s JOIN read_snapshot_tokens t ON t.snapshot_id=s.snapshot_id WHERE t.id=$1 AND s.batch_id=$2", [body.snapshot, batch])).rows[0];
  if (scenario === "retry") { expect(deadline.earliest_dispatch_due_at).not.toBeNull(); expect(deadline.late_order_count).toBe(1); }
  else expect(deadline).toEqual({ earliest_dispatch_due_at: null, late_order_count: null });
  if (scenario === "retry") {
    const tasks = await http.get(`/home/tasks?filter=urgent&homeSnapshot=${body.snapshot}`, owner.token);
    expect(tasks.status).toBe(200);
    const rows = (await tasks.json()).items.filter((row: { processingAction: string }) => row.processingAction === "send_batch");
    const retry = rows.find((row: { target: { id: string } }) => row.target.id === batch);
    expect(retry).toMatchObject({ target: { kind: "batch", id: batch }, affectedCount: 1, group: "pending_dispatch" });
    expect(retry.dispatchAttention).toMatchObject({ lateOrderCount: 1, taskKind: "dispatch_after_due", urgentReason: "shipping_deadline", canWait: false, urgentAgainAt: null });
  }
  if (normal && normalBatch) {
    const query = `homeSnapshot=${body.snapshot}`;
    const page = await http.get(`/home/dispatches?${query}`, owner.token);
    expect(page.status, await page.clone().text()).toBe(200);
    expect(await page.json()).toMatchObject({ coverage: "partial", items: [{ id: normalBatch }], pendingDispatch: {
      state: "uncollected", pendingBatchCount: null, pendingOrderCount: null, automaticBatchCount: null, sentTodayOrderCount: null,
    } });
    const products = await http.get(`/products?homeFilter=today_dispatch&${query}`, owner.token);
    expect(products.status, await products.clone().text()).toBe(200);
    expect(await products.json()).toMatchObject({ items: [{ id: normal.productIds[0] }], homeSelection: { coverage: "partial", total: { state: "uncollected", value: null } },
      dispatchGroups: { overdue: false, today: false, automatic: false } });
    for (const [productId, items] of [[normal.productIds[0], [{ batchId: normalBatch, orderCount: 1 }]], [data.productIds[0], []], [data.productIds[1], []]] as const) {
      const detail = await http.get(`/home/products/${productId}/dispatches?${query}`, owner.token);
      expect(detail.status, await detail.clone().text()).toBe(200);
      expect(await detail.json()).toMatchObject({ coverage: "partial", items });
    }
  }
  if (scenario === "retry" && daysAgo === 0) expect(result).toMatchObject({ state: "uncollected", sentTodayOrderCount: null });
  else if (scenario === "retry") expect(result).toMatchObject({ state: "known", pendingBatchCount: 1, pendingOrderCount: 1, sentTodayOrderCount: 0 });
  else {
    expect(result).toMatchObject({ state: "known", pendingBatchCount: 0, pendingOrderCount: 0, sendButtonBatchCount: 0, sentTodayOrderCount: 2 });
    const page = await http.get(`/home/dispatches?homeSnapshot=${body.snapshot}`, owner.token); expect(page.status).toBe(200);
    const rows = (await page.json()).items;
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ id: batch, group: "sent_today", includedOrderCount: 2, productPreview: null });
    if (neverSent) expect(rows.some((row: { id: string }) => row.id === neverSent)).toBe(false);
  }
});

it("실제 발주 네 상품 미리보기와 겹친 상품의 우선 묶음을 여러 페이지에서 유지한다", async () => {
  const owner = await pg.owner("발주 묶음 검증 판매자"), data = await seedReadProvider(pg, owner, 5);
  const extraOption = randomUUID();
  await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) VALUES($1,$2,$3,'추가 옵션')", [extraOption, owner.sellerId, data.productIds[0]]);
  const manual = await seedTodayDispatch(pg, owner, { ...data, optionIds: [...data.optionIds.slice(0, 4), extraOption] });
  await seedTodayDispatch(pg, owner, data, { channel: "trade_link", mode: "automatic" });
  await reschedule(pg, [manual.batch], "scheduled_at-interval '2 days'");
  const summaryResponse = await http.get("/home/summary", owner.token); expect(summaryResponse.status).toBe(200);
  const summary = await summaryResponse.json();
  expect(summary.pendingDispatch).toMatchObject({ pendingBatchCount: 1, pendingOrderCount: 5, automaticBatchCount: 1, automaticOrderCount: 5, overdueBatchCount: 1 });
  const dispatchResponse = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token); expect(dispatchResponse.status).toBe(200);
  const dispatchPage = await dispatchResponse.json(), row = dispatchPage.items.find((value: { id: string }) => value.id === manual.batch);
  expect(row.productPreview.products.map((product: { name: string }) => product.name)).toEqual(["가 합성 상품 000", "가 합성 상품 001"]);
  expect(row.productPreview.products.map((product: { orderCount: number }) => product.orderCount)).toEqual([2, 1]);
  expect(row.productPreview).toMatchObject({ remainingProductCount: 2, remainingOrderCount: 2 });
  expect(row.productPreview.products.reduce((sum: number, product: { orderCount: number }) => sum + product.orderCount, row.productPreview.remainingOrderCount)).toBe(row.includedOrderCount);
  const items = []; let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ homeFilter: "today_dispatch", homeSnapshot: summary.snapshot, limit: "2", ...(cursor ? { cursor } : {}) });
    const response = await http.get(`/products?${query}`, owner.token); expect(response.status, await response.clone().text()).toBe(200);
    const page = await response.json(); items.push(...page.items); cursor = page.nextCursor;
  } while (cursor);
  expect(items).toHaveLength(5); expect(new Set(items.map(value => value.id)).size).toBe(5);
  expect(items.slice(0, 4).map(value => value.pendingDispatch.group)).toEqual(["overdue", "overdue", "overdue", "overdue"]);
  expect(items[4].pendingDispatch).toMatchObject({ group: "automatic", pendingOrderCount: 0, automaticOrderCount: 1 });
  expect(items[0].pendingDispatch).toMatchObject({ pendingOrderCount: 2, automaticOrderCount: 1 });
  expect(items.slice(1, 4).every(value => value.pendingDispatch.pendingOrderCount === 1 && value.pendingDispatch.automaticOrderCount === 1)).toBe(true);
  expect(items.reduce((sum, value) => sum + value.pendingDispatch.pendingOrderCount, 0)).toBe(summary.pendingDispatch.pendingOrderCount);
  await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at) SELECT l.seller_id,l.batch_id,l.order_item_id,'매칭 필요',clock_timestamp() FROM po_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.batch_id=$1 AND i.sale_option_id=$2", [manual.batch, data.optionIds[3]]);
  const after = await http.get("/home/summary", owner.token); const updated = await after.json();
  expect(updated.pendingDispatch.pendingOrderCount).toBe(4);
  const afterPage = await http.get(`/home/dispatches?homeSnapshot=${updated.snapshot}`, owner.token); expect(afterPage.status).toBe(200);
  const afterRow = (await afterPage.json()).items.find((value: { id: string }) => value.id === manual.batch);
  expect(afterRow.includedOrderCount).toBe(4); expect(afterRow.productPreview.products).toHaveLength(3);
  expect(afterRow.productPreview.remainingProductCount).toBe(0);
  await pg.setup.query("UPDATE po_exclusions SET override_by=$2,override_at=clock_timestamp() WHERE batch_id=$1", [manual.batch, owner.userId]);
  const restored = await http.get("/home/summary", owner.token); expect(restored.status).toBe(200);
  expect((await restored.json()).pendingDispatch.pendingOrderCount).toBe(5);
  await expect(pg.setup.query("UPDATE po_exclusions SET reason='양식 필수 칸 비어 있음' WHERE batch_id=$1", [manual.batch])).rejects.toThrow("필수 칸 누락을 강제 포함할 수 없음");
});

it.each([["같은 날", 0], ["다른 날", 1]] as const)("%s 공급처를 바꿔 전달한 같은 상품주문은 오늘 합계에서 중복하지 않는다", async (label, firstDaysAgo) => {
  const owner = await pg.owner(`${label} 공급처 변경 판매자`), data = await seedReadProvider(pg, owner);
  const first = await seedTodayDispatch(pg, owner, data), second = await seedTodayDispatch(pg, owner, data);
  const firstLine = (await pg.setup.query("SELECT id,order_item_id,fulfillment_id FROM po_lines WHERE batch_id=$1", [first.batch])).rows[0];
  const secondLine = (await pg.setup.query("SELECT id FROM po_lines WHERE batch_id=$1", [second.batch])).rows[0];
  await pg.setup.query("BEGIN");
  try {
    // 공급처 변경의 쓰기 전이는 다른 작업 범위다. 이 시험은 그 이력의
    // 읽기 결과를 검증하므로 합성 행만 준비하고 본 조회의 DB 가드는 유지한다.
    await pg.setup.query("SET LOCAL session_replication_role=replica");
    await pg.setup.query("DELETE FROM po_assignments WHERE batch_id=$1", [second.batch]);
    await pg.setup.query("UPDATE po_lines SET order_item_id=$2,fulfillment_id=$3 WHERE id=$1", [secondLine.id, firstLine.order_item_id, firstLine.fulfillment_id]);
    const now = (await pg.setup.query(`SELECT date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' AS midnight, transaction_timestamp() AS now`)).rows[0];
    const today = new Date(Math.floor((now.midnight.getTime() + now.now.getTime()) / 2));
    for (const [batch, at] of [[first.batch, new Date(today.getTime() - firstDaysAgo * 86_400_000)], [second.batch, today]] as const) {
      const attempt = (await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'webhook',$3) RETURNING id", [owner.sellerId, batch, at])).rows[0].id;
      const event = (await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,'TRN-PO-06','전송중','전달됨',1,'system',$3,'합성',gen_random_uuid()) RETURNING id", [owner.sellerId, batch, at])).rows[0].id;
      await pg.setup.query("UPDATE purchase_orders SET state='전달됨',frozen_at=$2::timestamptz-interval '1 minute',delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=$4 WHERE id=$1", [batch, at, attempt, event]);
    }
    await pg.setup.query("UPDATE po_lines SET ended_at=transaction_timestamp() WHERE id=$1", [firstLine.id]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const result = await http.get("/home/summary", owner.token); expect(result.status, await result.clone().text()).toBe(200);
  const summary = await result.json(); expect(summary.pendingDispatch).toMatchObject({ state: "known", sentTodayOrderCount: 1, pendingBatchCount: 0 });
  const page = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token); expect(page.status, await page.clone().text()).toBe(200);
  const rows = (await page.json()).items; expect(rows).toHaveLength(firstDaysAgo ? 1 : 2);
  expect(rows.every((row: { includedOrderCount: number; group: string }) => row.includedOrderCount === 1 && row.group === "sent_today")).toBe(true);
});

it("같은 차수의 여러 성공 사건을 합치고 첫 성공 전 끝난 줄만 제외한다", async () => {
  const owner = await pg.owner("동일 차수 다중 성공 판매자"), data = await seedReadProvider(pg, owner, 3);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const lines = (await pg.setup.query("SELECT id FROM po_lines WHERE batch_id=$1 ORDER BY id", [batch])).rows;
  await pg.setup.query("BEGIN");
  try {
    // 여러 성공 사건의 조회 이력만 합성한다. 변경 전이 및 DB guard 검증은 별도 작업이다.
    await pg.setup.query("SET LOCAL session_replication_role=replica");
    const times = (await pg.setup.query(`SELECT date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' AS midnight, transaction_timestamp() AS now`)).rows[0];
    const elapsed = times.now.getTime() - times.midnight.getTime();
    const first = new Date(times.midnight.getTime() + Math.floor(elapsed / 4));
    const middle = new Date(times.midnight.getTime() + Math.floor(elapsed / 2));
    const second = new Date(times.midnight.getTime() + Math.floor(elapsed * 3 / 4));
    const attempt = (await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'webhook',$3) RETURNING id", [owner.sellerId, batch, first])).rows[0].id;
    const event = (await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,'TRN-PO-06','전송중','전달됨',1,'system',$3,'합성',gen_random_uuid()) RETURNING id", [owner.sellerId, batch, first])).rows[0].id;
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,'TRN-PO-06','전송중','전달됨',2,'system',$3,'합성',gen_random_uuid())", [owner.sellerId, batch, second]);
    await pg.setup.query("UPDATE purchase_orders SET state='전달됨',frozen_at=$2::timestamptz-interval '1 minute',delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=$4 WHERE id=$1", [batch, first, attempt, event]);
    await pg.setup.query("UPDATE po_lines SET ended_at=$2 WHERE id=$1", [lines[0].id, middle]);
    await pg.setup.query("UPDATE po_lines SET ended_at=$2::timestamptz-interval '1 second' WHERE id=$1", [lines[1].id, first]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json(); expect(summary.pendingDispatch).toMatchObject({ state: "known", sentTodayOrderCount: 2 });
  await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [lines[2].id]);
  const page = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token); expect(page.status, await page.clone().text()).toBe(200);
  const pageData = await page.json(); expect(pageData.pendingDispatch.sentTodayOrderCount).toBe(2);
  expect(pageData.items).toHaveLength(1); expect(pageData.items[0]).toMatchObject({ id: batch, group: "sent_today", includedOrderCount: 2 });
});

it("한국 자정 직전·자정·다음 날 예정 차수를 실제 HTTP에서 구분한다", async () => {
  const owner = await pg.owner("한국 날짜 경계 판매자"), data = await seedReadProvider(pg, owner);
  const yesterday = await seedTodayDispatch(pg, owner, data), today = await seedTodayDispatch(pg, owner, data), tomorrow = await seedTodayDispatch(pg, owner, data);
  for (const [batch, offset] of [[yesterday.batch, "-1 microsecond"], [today.batch, "0 seconds"], [tomorrow.batch, "1 day"]] as const) {
    await reschedule(pg, [batch], `(date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')+'${offset}'::interval`);
  }
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json(); expect(summary.pendingDispatch).toMatchObject({ pendingBatchCount: 2, pendingOrderCount: 2, overdueBatchCount: 1 });
  const page = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token); expect(page.status, await page.clone().text()).toBe(200);
  const rows = (await page.json()).items;
  expect(rows.map((row: { group: string }) => row.group)).toEqual(["overdue", "today", "future"]);
});

it("스냅샷 뒤 기록된 과거 시각 성공 사건은 기존 페이지의 보낸 수를 바꾸지 않는다", async () => {
  const owner = await pg.owner("늦게 기록된 사건 판매자"), data = await seedReadProvider(pg, owner);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const response = await http.get("/home/summary", owner.token); expect(response.status).toBe(200);
  const first = await response.json(); expect(first.pendingDispatch.sentTodayOrderCount).toBe(0);
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,'TRN-PO-06','전송중','전달됨',1,'system',transaction_timestamp()-interval '1 second','합성',gen_random_uuid())", [owner.sellerId, batch]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const after = await http.get(`/home/summary?homeSnapshot=${first.snapshot}`, owner.token); expect(after.status, await after.clone().text()).toBe(200);
  expect((await after.json()).pendingDispatch).toEqual(first.pendingDispatch);
});

it("판매처 주문 수집이 실패해도 내부 발주를 세고 마지막 수집 시각을 스냅샷에 고정한다", async () => {
  const owner = await pg.owner("수집 실패 발주 판매자"), data = await seedReadProvider(pg, owner, 2);
  await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE sales_sources SET retired_at=NULL WHERE seller_id=$1 AND kind='toss'", [owner.sellerId]);
  const remoteSource = (await pg.setup.query("SELECT sales_source_id FROM channel_connections WHERE id=$1", [owner.channelId])).rows[0].sales_source_id;
  const scope = (await pg.setup.query("INSERT INTO execution_scopes(seller_id,connection_id) VALUES($1,$2) RETURNING id", [owner.sellerId, owner.channelId])).rows[0].id;
  const checkpoint = (await pg.setup.query("INSERT INTO collection_checkpoints(seller_id,scope_id,operation_kind,last_success_at,last_observed_at,last_complete_until,window_to) VALUES($1,$2,'order.collect',transaction_timestamp()-interval '2 hours',transaction_timestamp(),transaction_timestamp()-interval '3 hours',transaction_timestamp()-interval '3 hours') RETURNING id,last_success_at", [owner.sellerId, scope])).rows[0];
  const secondSource = randomUUID();
  await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','두 번째')", [secondSource, owner.sellerId]);
  const secondConnection = (await pg.setup.query("INSERT INTO channel_connections(seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,'toss',$3,1,'미연결') RETURNING id", [owner.sellerId, secondSource, randomUUID()])).rows[0].id;
  const secondScope = (await pg.setup.query("INSERT INTO execution_scopes(seller_id,connection_id) VALUES($1,$2) RETURNING id", [owner.sellerId, secondConnection])).rows[0].id;
  await pg.setup.query("INSERT INTO collection_checkpoints(seller_id,scope_id,operation_kind,last_success_at,last_observed_at) VALUES($1,$2,'order.collect',transaction_timestamp()-interval '1 hour',transaction_timestamp())", [owner.sellerId, secondScope]);
  const temporarySource = randomUUID();
  await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label,retired_at) VALUES($1,$2,'toss','임시 원천',clock_timestamp())", [temporarySource, owner.sellerId]);
  const response = await http.get("/home/summary", owner.token); expect(response.status, await response.clone().text()).toBe(200);
  const summary = await response.json();
  expect(summary.pendingDispatch).toMatchObject({ state: "known", pendingBatchCount: 1, pendingOrderCount: 2 });
  expect(summary.pendingDispatch.failedSources.map((source: { sourceId: string }) => source.sourceId)).toEqual([remoteSource, secondSource].sort());
  expect(summary.pendingDispatch.failedSources.find((source: { sourceId: string }) => source.sourceId === remoteSource)).toEqual({ sourceId: remoteSource, sourceName: "합성 경로", lastCollectedAt: checkpoint.last_success_at.toISOString() });
  await pg.setup.query("UPDATE collection_checkpoints SET last_success_at=last_success_at+interval '1 minute' WHERE id=$1", [checkpoint.id]);
  const schema = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  (createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
  ajv.addSchema({ ...schema, $id: "https://sellerorder.invalid/r310-http", $schema: "https://json-schema.org/draft/2020-12/schema" });
  const validate = ajv.compile({ $ref: "https://sellerorder.invalid/r310-http#/components/schemas/HomeSummary" });
  for (const label of ["바뀐 판매처 이름", "가".repeat(201), ""]) {
    await pg.setup.query("UPDATE sales_sources SET label=$2 WHERE id=$1", [remoteSource, label]);
    const after = await http.get(`/home/summary?homeSnapshot=${summary.snapshot}`, owner.token); expect(after.status, await after.clone().text()).toBe(200);
    const value = await after.json(); expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
    expect(value.pendingDispatch).toEqual({ ...summary.pendingDispatch,
      failedSources: summary.pendingDispatch.failedSources.map((source: { sourceId: string }) => source.sourceId === remoteSource ? { ...source, sourceName: label } : source) });
  }

  // 같은 연결/체크포인트를 서로 다른 판매처로 바꾸면 ID와 수집 시각의
  // 결합이 변하므로 이름만 변경한 경우와 달리 이전 snapshot을 거부한다.
  async function swapSources(first: string, second: string) {
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("UPDATE channel_connections SET sales_source_id=$2 WHERE id=$1", [owner.channelId, temporarySource]);
      await pg.setup.query("UPDATE channel_connections SET sales_source_id=$2 WHERE id=$1", [secondConnection, first]);
      await pg.setup.query("UPDATE channel_connections SET sales_source_id=$2 WHERE id=$1", [owner.channelId, second]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  }
  await swapSources(remoteSource, secondSource);
  const swapped = await http.get(`/home/summary?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(swapped.status).toBe(400); expect(await swapped.json()).toMatchObject({ code: "INVALID_CURSOR" });
  await swapSources(secondSource, remoteSource);

  // 기존 네 coverage 상태가 같은데도 수집 근거 없는 새 판매처가 추가되면
  // failedSources의 null 여부가 바뀌므로 기존 홈 snapshot은 범위 불일치다.
  const newSource = randomUUID();
  await pg.setup.query("INSERT INTO sales_sources(id,seller_id,kind,label) VALUES($1,$2,'toss','새 판매처')", [newSource, owner.sellerId]);
  await pg.setup.query("INSERT INTO channel_connections(seller_id,sales_source_id,provider,external_account_id,credential_generation,state) VALUES($1,$2,'toss',$3,1,'미연결')", [owner.sellerId, newSource, randomUUID()]);
  const invalid = await http.get(`/home/summary?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(invalid.status).toBe(400); expect(await invalid.json()).toMatchObject({ code: "INVALID_CURSOR" });
  const fresh = await http.get("/home/summary", owner.token); expect(fresh.status).toBe(200);
  const refreshed = await fresh.json(); expect(refreshed.snapshot).not.toBe(summary.snapshot);
  expect(refreshed.pendingDispatch).toMatchObject({ state: "known", pendingBatchCount: 1, failedSources: null });
});
