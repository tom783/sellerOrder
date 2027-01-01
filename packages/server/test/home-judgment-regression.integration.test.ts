import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { HomeReadRepository } from "../src/read-home.ts";
import { inTenant } from "../src/transaction.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { fixture } from "./pg-fixture.ts";
import { homeValues, hours } from "./fixtures/home-values.ts";
import { expectMenuSummary } from "./fixtures/home-menu-summary.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";
import { seedHistoryBoundaries, seedOpenHistory } from "./fixtures/order-history.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
beforeAll(async () => { pg = await fixture(); http = await readProviderHttp(pg); });
afterAll(async () => { await http?.close(); await pg?.close(); });

it("여러 판매 줄의 기한 없는 긴급 매칭은 작은 예외 ID를 미분류 근거로 남긴다", async () => {
  const owner = await pg.owner("매칭 묶음 미분류 근거"), v = homeValues(pg, owner);
  const firstException = "40000000-0000-4000-8000-000000000001";
  await v.build(async () => {
    await v.source();
    const identity = { external_product_id: "같은 묶음" };
    const first = await v.listing("첫 판매 줄", "발견됨", undefined, { ...identity, id: "30000000-0000-4000-8000-000000000001" });
    const second = await v.listing("둘째 판매 줄", "발견됨", undefined, { ...identity, id: "30000000-0000-4000-8000-000000000002" });
    await v.order(null, "매칭필요", { item: { listing_id: first } });
    await v.exception("listing", first, "발주", null, true, { id: "40000000-0000-4000-8000-000000000002" });
    await v.exception("listing", second, "발주", null, true, { id: firstException });
  });
  await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } })));
    await inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await new ReadSourceRepository().load(context), home = await new HomeReadRepository().load(context, facts);
      expect(home.gaps).toMatchObject([{ exceptionId: firstException, kind: "mapping", causeDomain: "mapping_group", missing: "snapshot 묶음 분류" }]);
    });
  });
});

it("종료 이행, 여러 대상, 은퇴 옵션과 미룸 순위를 실제 판정·저장·HTTP에서 지킨다", async () => {
  const owner = await pg.owner("판정 회귀 판매자"), data = await seedReadProvider(pg, owner, 3);
  const order = randomUUID(), items: string[] = Array.from({ length: 5 }, () => randomUUID());
  const ended = randomUUID(), endedOnly = randomUUID(), multi = randomUUID(), deferred = randomUUID(), retired = randomUUID();
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1,$2,$3,'회귀','manual',now())", [order, owner.sellerId, data.sourceId]);
    for (const [index, id] of items.entries()) {
      const option = data.optionIds[index === 2 ? 2 : index === 1 ? 1 : 0]!;
      await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1::uuid,$2,$3,$4,$1::text,$5,1,'listing','합성','옵션','합성','SALE',now())", [id, owner.sellerId, order, data.sourceId, option]);
    }
    await pg.setup.query("UPDATE sale_options SET retired_at=now() WHERE id=$1", [data.optionIds[2]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state,ended_at) VALUES($1,$2,$3,'primary','{}','[]','공급사불가',now()-interval '1 minute')", [ended, owner.sellerId, items[0]]);
    await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state,ended_at) VALUES($1,$2,'primary','{}','[]','송장오류',now()-interval '1 minute')", [owner.sellerId, items[4]]);
    for (const item of items.slice(0, 2)) await pg.setup.query("INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,'primary','{}','[]','송장오류')", [owner.sellerId, item]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) VALUES($1,$2,'synthetic','fulfillment',$3,'송장',false,'담당중',now()+interval '1 hour'),($4,$2,'template_required_missing','order_item',$5,'발주',false,'미룸',now()-interval '1 hour'),($6,$2,'template_required_missing','order_item',$7,'발주',false,'열림',now())", [multi, owner.sellerId, ended, deferred, items[3], retired, items[2]]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,'synthetic','order_item',$3,'송장',false,'열림')", [endedOnly, owner.sellerId, items[4]]);
    for (const item of items.slice(0, 2)) await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, multi, item]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } })));
    await inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await new ReadSourceRepository().load(context), home = await new HomeReadRepository().load(context, facts);
      expect(home.tasks.filter(t => t.exceptions.includes(multi)).map(t => [t.target, t.action]).sort()).toEqual(items.slice(0, 2).map(id => [id, "tracking_input"]).sort());
      // 주문이 걸린 할 일은 옵션을 보관한 뒤에도 센다(SCR-01 "보관한 상품").
      expect(home.tasks.filter(t => t.exceptions.includes(retired)).map(t => [t.target, t.action])).toEqual([[items[2], "template_input"]]);
      expect(home.gaps.some(g => g.exceptionId === retired)).toBe(false);
      expect(home.tasks.some(t => t.exceptions.includes(endedOnly))).toBe(false);
      expect(home.gaps.some(g => g.exceptionId === endedOnly)).toBe(true);
    });
  });
  const response = await http.get("/home/tasks?limit=100", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const result = await response.json();
  const multiRows = result.items.filter((row: { target: { id: string } }) => items.slice(0, 2).includes(row.target.id));
  expect(multiRows).toHaveLength(2);
  expect(multiRows.map((row: { affectedCount: number }) => row.affectedCount)).toEqual([2, 2]);
  expect(multiRows.map((row: { state: string }) => row.state)).toEqual(["담당중", "담당중"]);
  expect(result.items.map((row: { state: string }) => row.state)).toEqual(["열림", "담당중", "담당중", "미룸"]);
  const reads = new ReadProvider(), load = vi.spyOn(reads.home, "load");
  const countedHttp = await readProviderHttp(pg, reads);
  try {
    const summary = await countedHttp.get("/home/summary", owner.token);
    expect(summary.status, await summary.clone().text()).toBe(200);
    expect(load).toHaveBeenCalledTimes(1);
  } finally { await countedHttp.close(); }
});


it("연결 묶음의 근거 순서·영향·대기와 차수 제외를 보존한다", async () => {
  const owner = await pg.owner("묶음 회귀 판매자"), data = await seedReadProvider(pg, owner, 2);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data), canceled = randomUUID(), job = randomUUID(), canceledException = randomUUID();
  const items = (await pg.setup.query("SELECT order_item_id id FROM po_lines WHERE batch_id=$1 ORDER BY order_item_id", [batch])).rows.map(row => row.id as string);
  const listings = ["10000000-0000-4000-8000-000000000001", "10000000-0000-4000-8000-000000000002"];
  const early = "20000000-0000-4000-8000-000000000001", late = "20000000-0000-4000-8000-000000000002", nonmatching = "20000000-0000-4000-8000-000000000003";
  await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica");
  try {
    for (const [n, listing] of listings.entries()) {
      await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,$3,$4,'같은 묶음','합성','','발견됨')", [listing, owner.sellerId, data.sourceId, String(n)]);
      await pg.setup.query("UPDATE order_items SET listing_id=$1 WHERE id=$2", [listing, items[n]]);
    }
    await pg.setup.query("UPDATE order_items SET listing_id=$1 WHERE id=(SELECT id FROM order_items WHERE seller_id=$2 AND id<>ALL($3::uuid[]) ORDER BY id LIMIT 1)", [listings[0], owner.sellerId, items]);
    await pg.setup.query("UPDATE fulfillment_runs SET state='매칭필요' WHERE order_item_id=$1", [items[0]]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at) VALUES($1,$2,'synthetic','listing',$3,'발주',false,'열림','2030-01-01T01:00:00Z'),($4,$2,'synthetic','listing',$5,'발주',false,'열림','2030-01-01T02:00:00Z'),($6,$2,'template_required_missing','order_item',$7,'발주',false,'열림',null)", [early, owner.sellerId, listings[1], late, listings[0], nonmatching, items[1]]);
    await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, nonmatching, items[1]]);
    await pg.setup.query("UPDATE purchase_orders SET frozen_at=now() WHERE id=$1", [batch]);
    await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,ended_at) SELECT $1,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,now()+interval '1 minute' FROM po_lines WHERE batch_id=$2 AND order_item_id=$3", [randomUUID(), batch, items[1]]);
    await pg.setup.query("INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state) SELECT $1,$2,$3,scheduled_at+interval '1 second','manual','manual',0,$4,'취소됨' FROM purchase_orders WHERE id=$5", [canceled, owner.sellerId, supplier, randomUUID(), batch]);
    await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,ended_at) SELECT $1,seller_id,$2,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,now() FROM po_lines WHERE batch_id=$3 AND order_item_id=$4 LIMIT 1", [randomUUID(), canceled, batch, items[1]]);
    await pg.setup.query("INSERT INTO jobs(id,seller_id,kind,read_write,method,execution_location,scheduled_at,available_at,idempotency_key,policy_revision,state,input_revision) VALUES($1,$2,'supplier.upload','write','manual','server',now(),now(),$3,'합성','사람확인대기',0)", [job, owner.sellerId, randomUUID()]);
    await pg.setup.query("INSERT INTO job_input_snapshots(seller_id,job_id,input_revision,kind,policy_revision,initial_scheduled_at,enqueue_cause,batch_id,batch_revision,template_file_id,template_revision,frozen_at) VALUES($1,$2,0,'supplier.upload','합성',now(),'scheduled',$3,0,$4,0,now())", [owner.sellerId, job, canceled, randomUUID()]);
    await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,'human_check_timeout','job',$3,'발주',false,'열림')", [canceledException, owner.sellerId, job]);
    await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at) SELECT $1,$2,x.item,l.id,'클레임 보류',now()+x.checked FROM (VALUES($3::uuid,interval '-1 minute'),($4::uuid,interval '1 minute')) x(item,checked) JOIN po_lines l ON l.batch_id=$2 AND l.order_item_id=x.item", [owner.sellerId, batch, items[0], items[1]]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } })));
    await inTenant(tx, principal.sellerId, principal.actor, async context => {
      const facts = await new ReadSourceRepository().load(context), home = await new HomeReadRepository().load(context, facts);
      const mapping = home.tasks.find(t => t.kind === "mapping_group")!;
      expect(mapping.exceptions).toEqual([early, late]);
      expect(mapping.dueAt?.toISOString()).toBe("2030-01-01T01:00:00.000Z");
      expect(home.tasks.some(t => t.exceptions.includes(nonmatching) && t.kind === "order_item")).toBe(true);
      // R297 §23.1: 미해제 제외는 checked_at이 확정 후여도 보낼 줄에서 제외한다.
      expect(home.items.filter(i => i.batch_id === batch)).toEqual([]);
      expect(home.dispatches.some(b => b.id === canceled)).toBe(false);
      expect(home.tasks.some(t => t.exceptions.includes(canceledException))).toBe(false);
    });
  });
  const dashboard = await http.get("/dashboard", owner.token);
  expect(dashboard.status, await dashboard.clone().text()).toBe(200);
  // 양식 고정본이 없으면 checked_at이 확정 후여도 홈과 같은 제외를 적용한다(§23.1).
  expect((await dashboard.json()).counts.todayDispatch).toMatchObject({ state: "known", total: 0 });
  const response = await http.get("/home/tasks?limit=100", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const page = await response.json();
  expect(page.items.find((row: { processingAction: string }) => row.processingAction === "mapping").affectedCount).toBe(3);
  const connection = await http.get("/listing-connection-rows?limit=100", owner.token);
  expect(connection.status, await connection.clone().text()).toBe(200);
  expect((await connection.json()).items[0].waitingOrderCount).toBe(1);
});

it("연결된 판매 줄의 공급사불가 주문은 공급처 품절 할 일만 만든다", async () => {
  const owner = await pg.owner("연결된 주문의 공급처 품절"), v = homeValues(pg, owner);
  const { item, product } = await v.build(async () => {
    await v.source();
    const { product, option } = await v.product("공급처에서 품절된 상품");
    const listing = await v.listing("연결된 판매 줄", "연결됨", option);
    const supplier = await v.supplier("품절 공급처");
    const { rows: [rule] } = await pg.setup.query<{ id: string }>("SELECT id FROM mapping_rules WHERE listing_id=$1", [listing]);
    const { item, run } = await v.order(option, "공급사불가", { item: { listing_id: listing, mapping_rule_id: rule!.id }, run: { supplier_id: supplier } });
    const exception = await v.exception("fulfillment", run, "발주", null, false);
    await v.put("exception_targets", { exception_id: exception, order_item_id: item });
    return { item, product };
  });

  const response = await http.get("/home/tasks", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const tasks = await response.json();
  expect(tasks.items).toMatchObject([{ processingAction: "supplier_resolution", badgeKind: "out_of_stock", group: "stock_claim",
    target: { kind: "order_item", id: item }, products: [{ productId: product }] }]);
});

it("오래된 이행 예외와 발주 줄, 확인 시각을 모르는 취소를 읽는다", async () => {
  const owner = await pg.owner("주문 이력 선택 경계"), ids = await seedHistoryBoundaries(pg, owner);
  await pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const request = new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } });
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
    await inTenant(tx, principal.sellerId, principal.actor, async context => {
      const { home } = await new ReadProvider().current(context);
      // 클레임이 없는 합성 자료에서는 공개 행을 만들기 전 단계의 판정을 확인한다.
      expect(home.tasks.filter(task => task.action === "canceled_shipment"), "④ 취소된 주문 출고").toMatchObject([
        { target: ids.canceled, kind: "order_item", urgent: true, products: [ids.product], exceptions: [ids.exception] },
      ]);
      expect(home.excludedGaps, "음의 무한대 취소").toEqual({ cancel_date: 1 });
    });
  });

  const response = await http.get("/home/summary", owner.token);
  expect(response.status, await response.clone().text()).toBe(200);
  const summary: S["HomeSummary"] = await response.json();
  expect(summary.pendingDispatch, "⑦ 밀린 발주").toMatchObject({ state: "known", pendingBatchCount: 1, pendingOrderCount: 1, overdueBatchCount: 1 });
  expect(summary.pendingDispatch.sentTodayOrderCount, "⑧ 오늘 보낸 주문").toBe(1);
  const tasks = await http.get(`/home/tasks?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(tasks.status, await tasks.clone().text()).toBe(200);
  expect(await tasks.json()).toMatchObject({ items: [{ processingAction: "send_batch", target: { id: ids.pending }, affectedCount: 1 }] });
  const dispatches = await http.get(`/home/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(dispatches.status, await dispatches.clone().text()).toBe(200);
  expect(await dispatches.json()).toMatchObject({
    items: expect.arrayContaining([
      expect.objectContaining({ id: ids.pending, group: "overdue", includedOrderCount: 1 }),
      expect.objectContaining({ id: ids.sent, group: "sent_today", includedOrderCount: 1 }),
    ]),
    excludedOrders: { state: "uncollected", orderCount: null },
  });
});

it("닫힌 이력이 늘어도 조회 결과 행 수가 늘지 않고, 오래된 열린 일은 남긴다", async () => {
  const owner = await pg.owner("장기 이력과 열린 일"), ids = await seedOpenHistory(pg, owner);
  const reads = new ReadProvider(), homeLoad = vi.spyOn(reads.home, "load");
  let rows = 0;
  const db = pg.db.withPlugin({
    transformQuery: ({ node }) => node,
    async transformResult({ result }) { rows += result.rows.length; return result; },
  });
  const api = await readProviderHttp({ ...pg, db }, reads);
  const read = async <T>(path: string) => {
    rows = 0;
    const response = await api.get(path, owner.token);
    expect(response.status, await response.clone().text()).toBe(200);
    return { value: await response.json() as T, rows };
  };
  const measure = async () => {
    const summary = await read<S["HomeSummary"]>("/home/summary"), token = summary.value.snapshot;
    const tasks = await read<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${token}&limit=100`);
    const tracking = `/home/tasks?homeSnapshot=${token}&category=${encodeURIComponent("송장")}&limit=1`;
    const first = await read<S["HomeTaskPage"]>(tracking);
    expect(first.value.nextCursor).not.toBeNull();
    const next = await read<S["HomeTaskPage"]>(`${tracking}&cursor=${first.value.nextCursor}`);
    expect(next.value.items[0]?.processingAction).toBe("tracking_confirmation");
    const rowsPage = await read<S["HomeTaskRowPage"]>(`/home/tasks?view=rows&homeSnapshot=${token}`);
    const dispatches = await read<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${token}`);
    const products = await read<S["ProductPage"]>("/products");
    const product = await read<S["Product"]>(`/products/${ids.product}`);
    const connection = await read<S["ListingConnectionRowPage"]>("/listing-connection-rows?limit=1");
    expect(connection.value.nextCursor).not.toBeNull();
    const connectionNext = await read<S["ListingConnectionRowPage"]>(`/listing-connection-rows?cursor=${connection.value.nextCursor}&limit=1`);
    return { summary, tasks, dispatches, counts: [summary.rows, tasks.rows, first.rows, next.rows, rowsPage.rows, dispatches.rows,
      products.rows, product.rows, connection.rows, connectionNext.rows] };
  };
  try {
    const first = await measure();
    const actions = first.tasks.value.items.map(task => task.processingAction);
    expect(actions).toEqual(expect.arrayContaining(["mapping", "supplier_resolution", "tracking_input", "tracking_confirmation", "template_input",
      "claim_confirmation", "canceled_shipment", "send_batch", "batch_confirmation", "kakao_delivery_confirmation", "supplier_upload_manual"]));
    const firstMenu = await expectMenuSummary(http, owner.token, first.summary.value);
    expect(firstMenu.urgent).toMatchObject({ state: "known", value: first.tasks.value.items.filter(task => task.urgent).length });
    for (const id of [ids.cancel, ids.unlinkedCancel, ids.returnedClaim, ids.exchange]) {
      expect(first.tasks.value.items.find(task => task.target.id === id)?.processingAction).toBe("claim_confirmation");
    }
    expect(first.tasks.value.items.find(task => task.target.id === ids.unlinkedCancel)?.relation).toBe("unlinked_claim");
    expect(first.dispatches.value.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: ids.batch, includedOrderCount: 1 })]));
    expect(first.dispatches.value.excludedOrders?.items).toEqual(expect.arrayContaining([expect.objectContaining({ productId: ids.product, reason: "marketplace_canceled", orderCount: 1 })]));
    expect(homeLoad).toHaveBeenCalledTimes(1);

    // 늘어난 자료는 1년 전 일반 이력이다. 개인정보 가림 UUID도 그 수만큼 늘어난다.
    const v = homeValues(pg, owner);
    await v.build(async () => {
      const { rows: [source] } = await pg.setup.query<{ id: string }>("SELECT id FROM sales_sources WHERE seller_id=$1 AND kind='manual'", [owner.sellerId]);
      await pg.setup.query(`CREATE TEMP TABLE long_history ON COMMIT DROP AS SELECT n,gen_random_uuid() AS item,gen_random_uuid() AS ord,
        gen_random_uuid() AS exception,gen_random_uuid() AS run,gen_random_uuid() AS job FROM generate_series(1,1024) n`);
      await pg.setup.query(`INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at,created_at)
        SELECT ord,$1,$2,'닫힘-'||n,'manual',now()-interval '365 days',now()-interval '365 days' FROM long_history`, [owner.sellerId, source!.id]);
      await pg.setup.query(`INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,created_at,cancel_confirmed_at)
        SELECT item,$1,ord,$2,'닫힘-'||n,$3,1,'sale_option','합성','','합성','SALE',now()-interval '365 days',now()-interval '365 days',
          CASE WHEN n%2=0 THEN now()-interval '360 days' END FROM long_history`,
      [owner.sellerId, source!.id, ids.option]);
      await pg.setup.query(`INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,state,option_snapshot,components_snapshot,created_at,ended_at)
        SELECT run,$1,item,'primary',(ARRAY['수취인가림','발송처리완료','이행중단'])[n%3+1],'{}','[]',now()-interval '365 days',
          CASE WHEN n%4<>0 THEN now()-interval '360 days' END FROM long_history`, [owner.sellerId]);
      await pg.setup.query(`INSERT INTO order_recipients(seller_id,order_item_id,privacy_state,mask_due_at,masked_at)
        SELECT $1,item,'가려짐',now()-interval '270 days',now()-interval '270 days' FROM long_history`, [owner.sellerId]);
      await pg.setup.query(`INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,resolved_at)
        SELECT exception,$1,'합성','order_item',item,'송장',false,'해결됨',now()-interval '360 days' FROM long_history`, [owner.sellerId]);
      await pg.setup.query(`INSERT INTO exception_targets(seller_id,exception_id,order_item_id)
        SELECT $1,exception,item FROM long_history`, [owner.sellerId]);
      const closed = new Date(Date.now() - 360 * 86_400_000), supplier = await v.supplier("닫힌 발주의 공급처");
      const batch = await v.batch(supplier, [], closed, "확인완료", { frozen_at: closed, delivered_at: closed, completed_at: closed,
        delivery_attempt_id: randomUUID(), delivery_evidence_event_id: randomUUID() });
      await pg.setup.query(`INSERT INTO po_lines(seller_id,batch_id,order_item_id,fulfillment_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,created_at,ended_at)
        SELECT $1,$2,item,run,'합성','','[]',1,$3,now()-interval '365 days',now()-interval '360 days' FROM long_history`, [owner.sellerId, batch, supplier]);
      await pg.setup.query(`INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state,closed_at)
        SELECT $1,item,$2,'닫힘-'||n,'manual','return','합성',now()-interval '362 days','처리완료',now()-interval '360 days' FROM long_history`, [owner.sellerId, source!.id]);
      await pg.setup.query(`INSERT INTO jobs(id,seller_id,kind,read_write,method,execution_location,scheduled_at,available_at,idempotency_key,policy_revision,finished_at,state)
        SELECT job,$1,'supplier.upload','write','manual','server',$2,$2,'닫힘-'||n,'합성',$2,'성공' FROM long_history`, [owner.sellerId, closed]);
      await pg.setup.query(`INSERT INTO job_input_snapshots(seller_id,job_id,input_revision,kind,policy_revision,initial_scheduled_at,enqueue_cause,batch_id,batch_revision,template_file_id,template_revision,frozen_at)
        SELECT $1,job,0,'supplier.upload','합성',$2,'scheduled',$3,0,gen_random_uuid(),0,$2 FROM long_history`, [owner.sellerId, closed, batch]);
    });
    const later = await measure();
    expect(later.counts, "닫힌 이력 증가 전후의 반환 행 수").toEqual(first.counts);
    expect(later.tasks.value.items.map(task => task.processingAction).sort()).toEqual(actions.sort());
    const laterMenu = await expectMenuSummary(http, owner.token, later.summary.value);
    expect(laterMenu).toEqual({ ...firstMenu, urgent: { ...firstMenu.urgent, asOf: laterMenu.urgent.asOf } });
    expect(homeLoad).toHaveBeenCalledTimes(2);
  } finally { await api.close(); }
});

it("홈 다음 쪽을 읽을 때 판매자 권한과 현재 상품 연결을 다시 확인하고 다른 주문의 가림은 이어 읽는다", async () => {
  const owner = await pg.owner("스냅숏 연결 경계"), other = await pg.owner("다른 스냅숏 판매자");
  const ids = await seedOpenHistory(pg, owner), reads = new ReadProvider(), load = vi.spyOn(reads.home, "load");
  const api = await readProviderHttp(pg, reads);
  try {
    const nextPage = async () => {
      const page = await api.get("/home/tasks?limit=1", owner.token);
      expect(page.status, await page.clone().text()).toBe(200);
      const first = await page.json() as S["HomeTaskPage"];
      expect(first.nextCursor).not.toBeNull();
      return `/home/tasks?homeSnapshot=${first.snapshot}&cursor=${first.nextCursor}&limit=1`;
    };
    const beforeMask = await nextPage();
    const rejected = await api.get(beforeMask, other.token);
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ code: "INVALID_CURSOR" });
    const v = homeValues(pg, owner);
    await v.build(() => v.put("order_recipients", { order_item_id: ids.canceled, privacy_state: "보관", mask_due_at: hours(-1) }));
    const masked = await api.get(beforeMask, owner.token);
    expect(masked.status).toBe(200);
    const beforeRetirement = await nextPage();
    await pg.setup.query("UPDATE mapping_rules SET retired_at=clock_timestamp() WHERE id=$1", [ids.mapping]);
    const retired = await api.get(beforeRetirement, owner.token);
    expect(retired.status).toBe(400);
    expect(await retired.json()).toMatchObject({ code: "INVALID_CURSOR" });
    expect(load).toHaveBeenCalledTimes(2);
  } finally { await api.close(); }
});
