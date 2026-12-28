import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { reschedule, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";
import { readQuery } from "../src/read-request.ts";
import { readHomeProductQuantities } from "../src/home-product-quantities.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
beforeEach(() => startDay());
afterAll(async () => { await http?.close(); await pg?.close(); });

async function quantities(token: string, snapshot: string, productId: string, batchIds: string[]) {
  const request = new Request(`https://seller.invalid/home/summary?homeSnapshot=${snapshot}`, { headers: { cookie: `so_session=${token}` } });
  return pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
    const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, ownerCredential(request));
    return inTenant(tx, principal.sellerId, principal.actor, async context => {
      const { facts, home } = await http.api.reads.current(context);
      const selection = await http.api.reads.snapshots.select(context, facts, readQuery(request, "getHomeSummary"), home);
      return readHomeProductQuantities(context, selection.root.id, productId, batchIds);
    });
  });
}

it("홈 snapshot의 상품주문 구성원은 유지되지만 동결 전 발주 줄 수량은 페이지 사이 바뀔 수 있다", async () => {
  const owner = await pg.owner("발주 수량 합성 판매자"), data = await seedReadProvider(pg, owner, 2);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  const product = data.productIds[0]!;
  const emptyProduct = (await pg.setup.query("INSERT INTO products(seller_id,name) VALUES($1,'발주 없는 상품') RETURNING id", [owner.sellerId])).rows[0].id;
  await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [product]);
  const summaryResponse = await http.get("/home/summary", owner.token);
  expect(summaryResponse.status).toBe(200);
  const summary = await summaryResponse.json();
  const firstResponse = await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}&limit=1`, owner.token);
  expect(firstResponse.status).toBe(200);
  const first = await firstResponse.json();
  expect(first.hasMore).toBe(true);
  const read = () => pg.setup.query(`SELECT i.order_item_id, l.quantity FROM read_snapshot_tokens t
    JOIN read_snapshot_dispatch_items i ON i.seller_id=t.seller_id AND i.snapshot_id=t.snapshot_id
    JOIN po_lines l ON l.seller_id=i.seller_id AND l.batch_id=i.batch_id AND l.order_item_id=i.order_item_id
    WHERE t.id=$1 AND i.batch_id=$2 ORDER BY i.order_item_id`, [summary.snapshot, batch]);
  const before = (await read()).rows;
  expect(before).toHaveLength(2);
  expect(before[0].quantity).toBe(1);
  const target = (await pg.setup.query("SELECT order_item_id FROM read_snapshot_dispatch_items WHERE product_id=$1 AND batch_id=$2", [product, batch])).rows[0].order_item_id;
  const original = await quantities(owner.token, summary.snapshot, product, [batch]);
  expect(original).toMatchObject({ incomplete: false, items: [{ batchId: batch, orderCount: 1, quantity: 1 }] });
  const path = `/home/products/${product}/dispatches?homeSnapshot=${summary.snapshot}`;
  const initialResponse = await http.get(path, owner.token);
  expect(initialResponse.status, await initialResponse.clone().text()).toBe(200);
  const initial = await initialResponse.json();
  expect(initial).toMatchObject({ coverage: "complete", snapshot: summary.snapshot, items: [{ batchId: batch, supplierId: supplier, orderCount: 1, quantity: 1 }] });
  const contract = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  (createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
  ajv.addSchema({ ...contract, $id: "https://sellerorder.invalid/product-dispatch-test", $schema: "https://json-schema.org/draft/2020-12/schema" });
  const validate = ajv.compile({ $ref: "https://sellerorder.invalid/product-dispatch-test#/components/schemas/HomeProductDispatches" });
  expect(validate(initial), JSON.stringify(validate.errors)).toBe(true);
  const emptyResponse = await http.get(`/home/products/${emptyProduct}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(emptyResponse.status).toBe(200); expect(await emptyResponse.json()).toMatchObject({ coverage: "complete", items: [] });
  const other = await pg.owner("다른 판매자");
  expect((await fetch(`${http.base}/v1${path}`)).status).toBe(401);
  const foreignProduct = await http.get(path, other.token);
  const absentProduct = await http.get(`/home/products/00000000-0000-4000-8000-000000000001/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(foreignProduct.status).toBe(404); expect(absentProduct.status).toBe(404);
  expect((await foreignProduct.json()).code).toBe("NOT_FOUND"); expect((await absentProduct.json()).code).toBe("NOT_FOUND");
  expect((await http.get(`/home/products/${data.productIds[1]}/dispatches?homeSnapshot=${summary.snapshot}`, other.token)).status).toBe(404);
  const otherSummary = await (await http.get("/home/summary", other.token)).json();
  expect((await http.get(`/home/products/${product}/dispatches?homeSnapshot=${otherSummary.snapshot}`, owner.token)).status).toBe(400);
  expect((await http.get(`/home/products/${product}/dispatches`, owner.token)).status).toBe(400);
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await pg.setup.query("UPDATE po_lines SET quantity=2 WHERE batch_id=$1 AND order_item_id=$2", [batch, target]);
    const changed = await pg.setup.query("INSERT INTO suppliers(seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,'바뀐 합성 공급처','supplier','합성','manual','manual','기존 규칙') RETURNING id", [owner.sellerId]);
    await pg.setup.query("UPDATE purchase_orders SET supplier_id=$2 WHERE id=$1", [batch, changed.rows[0].id]);
    // 이행의 공급처도 함께 바꾼다. 끝나지 않은 줄과 이행의 공급처가 다르면 DB가 거부한다(DB.md §27.6.1).
    await pg.setup.query("UPDATE fulfillment_runs f SET supplier_id=$2 FROM po_lines l WHERE l.batch_id=$1 AND f.id=l.fulfillment_id", [batch, changed.rows[0].id]);
    await pg.setup.query("UPDATE po_lines SET supplier_id=$2 WHERE batch_id=$1", [batch, changed.rows[0].id]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const secondResponse = await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}&limit=1&cursor=${first.nextCursor}`, owner.token);
  expect(secondResponse.status).toBe(200);
  const after = (await read()).rows;
  expect(after.map(row => row.order_item_id)).toEqual(before.map(row => row.order_item_id));
  expect(after.find(row => row.order_item_id === target).quantity).toBe(2);
  const current = await quantities(owner.token, summary.snapshot, product, [batch]);
  expect(current.items).toEqual(original.items.map(item => ({ ...item, quantity: 2 })));
  expect(Date.parse(current.quantityAsOf)).toBeGreaterThanOrEqual(Date.parse(original.quantityAsOf));
  const nextResponse = await http.get(path, owner.token); expect(nextResponse.status).toBe(200);
  const next = await nextResponse.json();
  expect(next.items).toEqual(initial.items.map((row: Record<string, unknown>) => ({ ...row, supplierId: expect.any(String), supplierName: "바뀐 합성 공급처", quantity: 2 })));
  expect(next.items[0].supplierId).not.toBe(supplier);
  expect(next.snapshotAsOf).toBe(initial.snapshotAsOf);
});

it("홈 snapshot 만료와 종류 불일치는 기존 조회의 오류 계약을 따른다", async () => {
  const owner = await pg.owner("만료 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  await seedTodayDispatch(pg, owner, data);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  const path = `/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`;
  expect((await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.connectionSummary.snapshot}`, owner.token)).status).toBe(400);
  const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [summary.snapshot])).rows[0].snapshot_id;
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("ALTER TABLE read_snapshots DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens DISABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("WITH t AS MATERIALIZED (SELECT clock_timestamp()-interval '1 second' expiry) UPDATE read_snapshots SET as_of=t.expiry-interval '900 seconds',expires_at=t.expiry,forget_at=t.expiry+interval '86400 seconds' FROM t WHERE id=$1", [root]);
    await pg.setup.query("UPDATE read_snapshot_tokens t SET expires_at=s.expires_at,forget_at=s.forget_at FROM read_snapshots s WHERE t.snapshot_id=s.id AND s.id=$1", [root]);
    await pg.setup.query("ALTER TABLE read_snapshots ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("ALTER TABLE read_snapshot_tokens ENABLE TRIGGER read_snapshot_guard");
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const expired = await http.get(path, owner.token); expect(expired.status).toBe(410); expect(await expired.json()).toMatchObject({ code: "CURSOR_EXPIRED" });
});

it("같은 상품의 발주 옵션이 500줄이면 완전하고 501줄이면 앞의 500줄만 부분으로 제공한다", async () => {
  const owner = await pg.owner("500줄 경계 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  const { batch, supplier } = await seedTodayDispatch(pg, owner, data);
  const add = async (count: number) => {
    await pg.setup.query("BEGIN");
    try {
      await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
      await pg.setup.query("CREATE TEMP TABLE detail_seed ON COMMIT DROP AS SELECT gen_random_uuid() option_id,gen_random_uuid() order_id,gen_random_uuid() item_id,gen_random_uuid() run_id,gen_random_uuid() line_id FROM generate_series(1,$1::int)", [count]);
      await pg.setup.query("INSERT INTO sale_options(id,seller_id,product_id,name) SELECT option_id,$1,$2,'합성 옵션' FROM detail_seed", [owner.sellerId, data.productIds[0]]);
      await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) SELECT order_id,$1,$2,order_id::text,'manual',clock_timestamp() FROM detail_seed", [owner.sellerId, data.sourceId]);
      await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) SELECT item_id,$1,order_id,$2,item_id::text,option_id,1,'listing','합성','합성','합성','SALE',clock_timestamp() FROM detail_seed", [owner.sellerId, data.sourceId]);
      await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,state) SELECT run_id,$1,item_id,'primary',$2,'{}','[]','신규' FROM detail_seed", [owner.sellerId, supplier]);
      await pg.setup.query("INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id) SELECT line_id,$1,$2,run_id,item_id,'합성','합성','[]',1,$3 FROM detail_seed", [owner.sellerId, batch, supplier]);
      await pg.setup.query("INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id) SELECT $1,item_id,run_id,$2,line_id FROM detail_seed", [owner.sellerId, batch]);
      await pg.setup.query("COMMIT");
    } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  };
  const get = async () => {
    const summary = await (await http.get("/home/summary", owner.token)).json();
    const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
    expect(response.status, await response.clone().text()).toBe(200); return response.json();
  };
  await add(499);
  const full = await get();
  expect(full.coverage).toBe("complete"); expect(full.items).toHaveLength(500);
  expect(full.items.every((row: { quantity: number; orderCount: number }) => row.quantity === 1 && row.orderCount === 1)).toBe(true);
  expect(full.items.map((row: { salesOptionId: string }) => row.salesOptionId)).toEqual(full.items.map((row: { salesOptionId: string }) => row.salesOptionId).sort());
  await add(1);
  const partial = await get();
  expect(partial.coverage).toBe("partial"); expect(partial.items).toHaveLength(500);
  expect(partial.items.every((row: { quantity: number; orderCount: number }) => row.quantity === 1 && row.orderCount === 1)).toBe(true);
}, 60_000);

it("중복 원본 줄은 미종료 우선, 전부 종료면 최신 줄을 쓰고 원본이 없으면 수량을 알 수 없다", async () => {
  const owner = await pg.owner("중복 발주 줄 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  const path = `/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`;
  const read = async () => { const response = await http.get(path, owner.token); expect(response.status).toBe(200); return response.json(); };
  const line = (await pg.setup.query("SELECT id FROM po_lines WHERE batch_id=$1", [batch])).rows[0].id;
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await pg.setup.query("INSERT INTO po_lines(seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,ended_at,created_at) SELECT seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,7,supplier_id,clock_timestamp(),created_at+interval '1 second' FROM po_lines WHERE id=$1", [line]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  expect((await read()).items[0]).toMatchObject({ orderCount: 1, quantity: 1 });
  await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [line]);
  expect((await read()).items[0]).toMatchObject({ orderCount: 1, quantity: 7 });
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    await pg.setup.query("DELETE FROM po_assignments WHERE batch_id=$1", [batch]);
    await pg.setup.query("DELETE FROM po_lines WHERE batch_id=$1", [batch]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const missing = await read();
  expect(missing.coverage).toBe("partial"); expect(missing.items[0]).toMatchObject({ orderCount: 1, quantity: null });
});

it("동결된 발주 줄 수량은 DB가 변경을 거부하고 같은 snapshot 조회에 남는다", async () => {
  const owner = await pg.owner("동결 발주 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  await pg.setup.query("UPDATE purchase_orders SET frozen_at=clock_timestamp() WHERE id=$1", [batch]);
  await expect(pg.setup.query("UPDATE po_lines SET quantity=2 WHERE batch_id=$1", [batch])).rejects.toMatchObject({ code: "23514" });
  const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(response.status).toBe(200); expect((await response.json()).items[0]).toMatchObject({ orderCount: 1, quantity: 1 });
});

it("판매 옵션을 확인할 수 없으면 R203에 따라 없는 상품별 줄을 만들지 않는다", async () => {
  const owner = await pg.owner("옵션 미확인 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=(SELECT order_item_id FROM po_lines WHERE batch_id=$1 LIMIT 1)", [batch]);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  expect(summary.pendingDispatch.state).toBe("uncollected");
  const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ coverage: "partial", items: [] });
});

it.each(["sent", "retry", "sent-unknown"] as const)("밀린 발주·자동 발주와 %s 집합을 상품 옵션별로 구분한다", async scenario => {
  const owner = await pg.owner(`${scenario} 합성 판매자`), data = await seedReadProvider(pg, owner, 2);
  await pg.setup.query("UPDATE sale_options SET product_id=$1 WHERE id=$2", [data.productIds[0], data.optionIds[1]]);
  const overdue = await seedTodayDispatch(pg, owner, data);
  const automatic = await seedTodayDispatch(pg, owner, data, { channel: "trade_link", mode: "automatic" });
  const delivered = await seedTodayDispatch(pg, owner, data);
  await reschedule(pg, [overdue.batch], "scheduled_at-interval '2 days'");
  const lines = (await pg.setup.query("SELECT id,fulfillment_id,order_item_id FROM po_lines WHERE batch_id=$1 ORDER BY id", [delivered.batch])).rows;
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const rules = new Map((await pg.setup.query("SELECT * FROM so_transition_rules() WHERE transition_id=ANY($1::text[])", [["TRN-ORD-01", "TRN-ORD-08", "TRN-PO-01", "TRN-PO-03", "TRN-PO-06", "TRN-PO-12", "TRN-PO-14", "TRN-PO-07"]])).rows.map(row => [row.transition_id, row]));
    const at: Date = (await pg.setup.query("SELECT date_trunc('milliseconds',transaction_timestamp()) at")).rows[0].at;
    const move = async (id: string, transition: string, freeze = false) => {
      const rule = rules.get(transition)!;
      const updated = await pg.setup.query(`UPDATE ${rule.target_table} SET ${rule.state_column}=$2,version=version+1${freeze ? ",frozen_at=$4" : ""} WHERE id=$1 AND ${rule.state_column}=$3 RETURNING version`, freeze ? [id, rule.to_state, rule.from_state, at] : [id, rule.to_state, rule.from_state]);
      expect(updated.rowCount).toBe(1);
      return (await pg.setup.query(`INSERT INTO state_events(seller_id,domain,${rule.event_column},transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'system',$8,'합성',gen_random_uuid()) RETURNING id`, [owner.sellerId, rule.domain, id, transition, rule.from_state, rule.to_state, updated.rows[0].version, at])).rows[0].id;
    };
    for (const line of lines) await move(line.fulfillment_id, "TRN-ORD-01");
    await move(delivered.batch, "TRN-PO-01"); await move(delivered.batch, "TRN-PO-03", true);
    for (const line of lines) await move(line.fulfillment_id, "TRN-ORD-08");
    const attempt = await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'webhook',$3) RETURNING id", [owner.sellerId, delivered.batch, at]);
    const eventId = await move(delivered.batch, "TRN-PO-06");
    await pg.setup.query("UPDATE purchase_orders SET delivered_at=$2,delivery_attempt_id=$3,delivery_evidence_event_id=$4 WHERE id=$1", [delivered.batch, at, attempt.rows[0].id, eventId]);
    await pg.setup.query("UPDATE po_lines SET ended_at=clock_timestamp() WHERE id=$1", [lines[0].id]);
    if (scenario === "retry") { await move(delivered.batch, "TRN-PO-12"); await move(delivered.batch, "TRN-PO-14"); await move(delivered.batch, "TRN-PO-07"); }
    if (scenario === "sent-unknown") await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=$1", [lines[0].order_item_id]);
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
  const summary = await (await http.get("/home/summary", owner.token)).json();
  const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(response.status, await response.clone().text()).toBe(200); const result = await response.json();
  if (scenario === "retry") {
    expect(summary.pendingDispatch.state).toBe("uncollected");
    expect(result).toMatchObject({ coverage: "partial", items: [
      { batchId: overdue.batch, group: "overdue" }, { batchId: overdue.batch, group: "overdue" },
      { batchId: automatic.batch, group: "automatic" }, { batchId: automatic.batch, group: "automatic" },
    ] });
  } else if (scenario === "sent-unknown") {
    expect(result.coverage).toBe("partial");
    expect(result.items.map((item: { group: string }) => item.group)).toEqual(["overdue", "overdue", "automatic", "automatic", "sent_today"]);
    const products = await (await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}`, owner.token)).json();
    // 상품을 모르는 주문이 이미 보낸 발주서에만 있으면 보낼 발주 상품 목록은 다 확인한 것이다. 상세만 partial이다.
    expect(products.homeSelection).toMatchObject({ coverage: "complete", total: { state: "known", value: 1 } }); expect(products.items).toHaveLength(1);
    expect(products.dispatchGroups).toEqual({ overdue: true, today: true, automatic: true });
  } else {
    expect(result.coverage).toBe("complete");
    expect(result.items.map((item: { group: string }) => item.group)).toEqual(["overdue", "overdue", "automatic", "automatic", "sent_today", "sent_today"]);
    const products = await (await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}`, owner.token)).json();
    const product = products.items.find((item: { id: string }) => item.id === data.productIds[0]);
    expect(result.items.filter((item: { group: string }) => item.group === "overdue").reduce((n: number, item: { orderCount: number }) => n + item.orderCount, 0)).toBe(product.pendingDispatch.pendingOrderCount);
    expect(result.items.filter((item: { group: string }) => item.group === "automatic").reduce((n: number, item: { orderCount: number }) => n + item.orderCount, 0)).toBe(product.pendingDispatch.automaticOrderCount);
  }
});

it("경로 미확인 발주의 상품 귀속 미확인은 확인된 상품 줄을 보존하고 두 상품 조회를 partial로 표시한다", async () => {
  const owner = await pg.owner("경로 미확인 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  await seedTodayDispatch(pg, owner, data);
  const unknown = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE purchase_orders SET channel_snapshot='unknown_legacy' WHERE id=$1", [unknown.batch]);
  await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=(SELECT order_item_id FROM po_lines WHERE batch_id=$1 LIMIT 1)", [unknown.batch]);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  const detail = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(detail.status).toBe(200); const result = await detail.json();
  expect(result.coverage).toBe("partial"); expect(result.items).toHaveLength(1); expect(result.items[0].group).toBe("today");
  const products = await (await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}`, owner.token)).json();
  expect(products.homeSelection.coverage).toBe("partial"); expect(products.items).toHaveLength(1);
});

it("오늘 발주의 상품 귀속 미확인도 확인된 상품 줄을 보존한다", async () => {
  const owner = await pg.owner("오늘 발주 미확인 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  await seedTodayDispatch(pg, owner, data);
  const unknown = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE order_items SET sale_option_id=NULL,mapping_rule_id=NULL WHERE id=(SELECT order_item_id FROM po_lines WHERE batch_id=$1 LIMIT 1)", [unknown.batch]);
  const summary = await (await http.get("/home/summary", owner.token)).json();
  expect(summary.pendingDispatch.state).toBe("uncollected");
  const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  expect(response.status).toBe(200); const result = await response.json();
  expect(result.coverage).toBe("partial"); expect(result.items).toHaveLength(1);
  const products = await (await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}`, owner.token)).json();
  expect(products.homeSelection.coverage).toBe("partial"); expect(products.items).toHaveLength(1);
});

it("상품 5000개에서 실제 상세 HTTP 시간과 수량 조회 계획을 기록한다", async () => {
  const owner = await pg.owner("상세 조회 성능 합성 판매자"), data = await seedReadProvider(pg, owner, 1);
  const { batch } = await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("INSERT INTO products(seller_id,name) SELECT $1,'합성 성능 상품 '||n FROM generate_series(1,4999) n", [owner.sellerId]);
  await pg.setup.query("ANALYZE");
  const summaryResponse = await http.get("/home/summary", owner.token); expect(summaryResponse.status).toBe(200);
  const summary = await summaryResponse.json();
  const started = performance.now();
  const response = await http.get(`/home/products/${data.productIds[0]}/dispatches?homeSnapshot=${summary.snapshot}`, owner.token);
  const result = await response.json(); const elapsed = performance.now() - started;
  expect(response.status).toBe(200); expect(result.items).toHaveLength(1);
  const snapshotId = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [summary.snapshot])).rows[0].snapshot_id;
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_app");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const plan = await pg.setup.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
      SELECT item.batch_id,item.sale_option_id,item.order_item_id,line.quantity
      FROM read_snapshot_dispatch_items item
      LEFT JOIN LATERAL (SELECT quantity FROM po_lines line WHERE line.seller_id=item.seller_id AND line.batch_id=item.batch_id
        AND line.order_item_id=item.order_item_id ORDER BY (line.ended_at IS NULL) DESC,line.created_at DESC,line.id DESC LIMIT 1) line ON true
      WHERE item.seller_id=$1 AND item.snapshot_id=$2 AND item.product_id=$3 AND item.batch_id=ANY($4::uuid[])`, [owner.sellerId, snapshotId, data.productIds[0], [batch]]);
    if (process.env.T277134_PERF_OUTPUT) writeFileSync(process.env.T277134_PERF_OUTPUT, JSON.stringify({ products: 5000, httpMilliseconds: elapsed, status: response.status, plan: plan.rows[0]["QUERY PLAN"] }, null, 2));
    await pg.setup.query("ROLLBACK");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}, 60_000);
