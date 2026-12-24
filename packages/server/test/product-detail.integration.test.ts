import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";

type Pg = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Pg["owner"]>>;
let pg: Pg, owner: Owner, stranger: Owner;
let mine: Awaited<ReturnType<typeof seedReadProvider>>, theirs: Awaited<ReturnType<typeof seedReadProvider>>;
let http: Awaited<ReturnType<typeof readProviderHttp>>;

// 응답은 공개 계약의 Product로 직접 검증한다. 새 공급자는 nextDispatch를 반드시 준다(API.md §16).
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/get-product", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validProduct = ajv.compile({ $ref: "https://sellerorder.invalid/get-product#/components/schemas/Product" });

async function change(who: Owner, work: () => Promise<void>) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.sellerId, who.userId]);
    await work(); await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function product(id: string, query = "") {
  const response = await http.get(`/products/${id}${query}`, owner.token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(validProduct(body), JSON.stringify(validProduct.errors)).toBe(true);
  expect(body.nextDispatch).toBeDefined();
  return body;
}
async function problem(path: string, token = owner.token) {
  const response = await http.get(path, token), { traceId, ...body } = await response.json();
  expect(traceId).toBe(response.headers.get("x-request-id"));
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body };
}

beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("상품 상세 합성 판매자"); stranger = await pg.owner("다른 합성 판매자");
  mine = await seedReadProvider(pg, owner, 4); theirs = await seedReadProvider(pg, stranger, 1);
  http = await readProviderHttp(pg);
});
afterAll(async () => { await http?.close(); await pg?.close(); });

describe("T277-220 getProduct 실제 HTTP·PG17", () => {
  it("본인 활성 상품은 200이고 상품 목록의 같은 상품과 값이 같다", async () => {
    const detail = await product(mine.productIds[0]!);
    expect(detail).toMatchObject({ id: mine.productIds[0], name: "가 합성 상품 000", optionCount: 1, thumbnailUrl: null, stale: false });
    const list = await (await http.get("/products", owner.token)).json();
    const row = list.items.find((item: { id: string }) => item.id === mine.productIds[0]);
    const { nextDispatch, revenue, ...head } = detail, { revenue: rowRevenue, ...rowHead } = row;
    expect(head).toEqual(rowHead);
    expect({ ...revenue, asOf: null }).toEqual({ ...rowRevenue, asOf: null });
    expect(nextDispatch.asOf).toBe(revenue.asOf);
  });
  it("가격 의미를 모르는 판매는 금액 null과 미확인 건수로, 판매가 없으면 확인된 0으로 준다", async () => {
    expect((await product(mine.productIds[0]!)).revenue).toMatchObject({ salesAmount: null, supplyCostAmount: null, salesLessSupplyCost: null, unknownAmountCount: 2 });
    expect((await product(mine.productIds[1]!)).revenue).toMatchObject({ salesAmount: { amount: 0, currency: "KRW" }, unknownAmountCount: 0, stale: false });
  });
  it("판매처 수집을 확인하지 못했으면 판매 없음도 0이 아니라 null이다", async () => {
    await change(owner, async () => { await pg.setup.query("UPDATE sales_sources SET retired_at=NULL WHERE seller_id=$1 AND kind='toss'", [owner.sellerId]); });
    try {
      const detail = await product(mine.productIds[1]!);
      expect(detail.revenue).toMatchObject({ salesAmount: null, stale: true }); expect(detail.stale).toBe(true);
    } finally {
      await change(owner, async () => { await pg.setup.query("UPDATE sales_sources SET retired_at=clock_timestamp() WHERE seller_id=$1 AND kind='toss'", [owner.sellerId]); });
    }
  });
  it("상품에 공급처와 켜진 시각이 있어도 쉬는 날을 모르므로 다음 발주는 unknown이다", async () => {
    const id = mine.productIds[2]!, supplier = randomUUID(), schedule = randomUUID();
    expect((await product(id)).nextDispatch).toMatchObject({ state: "unknown", at: null });
    await change(owner, async () => {
      await pg.setup.query("INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule) VALUES($1,$2,'합성 공급처','supplier','합성 불투명 참조','manual','manual','기존 규칙')", [supplier, owner.sellerId]);
      await pg.setup.query("INSERT INTO product_schedules(id,seller_id,product_id,timezone,enabled,revision) VALUES($1,$2,$3,'Asia/Seoul',true,0)", [schedule, owner.sellerId, id]);
      for (const time of ["16:00", "09:30"]) await pg.setup.query("INSERT INTO schedule_slots(seller_id,schedule_id,local_time,day_rule) VALUES($1,$2,$3,'daily')", [owner.sellerId, schedule, time]);
      await pg.setup.query("UPDATE products SET default_supplier_id=$1,default_schedule_id=$2 WHERE id=$3", [supplier, schedule, id]);
    });
    const detail = await product(id);
    expect(detail.fulfillment).toEqual({ supplierId: supplier, scheduleTimes: ["09:30", "16:00"], timezone: "Asia/Seoul", inheritProductDefaults: false });
    expect(detail.nextDispatch).toEqual({ state: "unknown", at: null, asOf: detail.revenue.asOf });
  });
  it("표시 기간은 from·to를 따르고 틀린 요청은 400이다", async () => {
    const id = mine.productIds[0]!;
    const past = await product(id, "?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z");
    expect(past.revenue).toMatchObject({ period: { from: "2026-01-01T00:00:00.000Z", to: "2026-01-02T00:00:00.000Z" }, unknownAmountCount: 0 });
    for (const query of ["?from=2026-01-01T00:00:00Z", "?from=2026-01-02T00:00:00Z&to=2026-01-01T00:00:00Z", "?limit=1", "?productId=1"])
      expect(await problem(`/products/${id}${query}`), query).toMatchObject({ status: 400, body: { code: "BAD_REQUEST" } });
    expect(await problem("/products/%E0%A4%A")).toMatchObject({ status: 400, body: { code: "BAD_REQUEST" } });
  });
  it("무인증은 상품이 있든 없든 같은 401이다", async () => {
    const found = await problem(`/products/${mine.productIds[0]}`, ""), missing = await problem(`/products/${randomUUID()}`, "");
    expect(found).toMatchObject({ status: 401, body: { code: "UNAUTHENTICATED" } });
    expect(missing).toEqual(found);
  });
  it("다른 판매자 상품은 없는 상품과 구분되지 않는 404다", async () => {
    const missing = await problem(`/products/${randomUUID()}`);
    expect(missing).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    expect(await problem(`/products/${theirs.productIds[0]}`)).toEqual(missing);
    expect(await problem("/products/product-1")).toEqual(missing);
    expect((await http.get(`/products/${theirs.productIds[0]}`, stranger.token)).status).toBe(200);
  });
  it("본인 보관 상품은 옵션까지 모두 보관돼도 200이고 상품 목록에는 나오지 않는다", async () => {
    const id = mine.productIds[3]!;
    await change(owner, async () => { await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [id]); });
    expect(await product(id)).toMatchObject({ id, name: "가 합성 상품 003", optionCount: 1, nextDispatch: { state: "unknown", at: null } });
    await change(owner, async () => { await pg.setup.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE product_id=$1", [id]); });
    expect(await product(id)).toMatchObject({ id, optionCount: 0, salesChannels: [], nextDispatch: { state: "unknown", at: null } });
    const list = await (await http.get("/products", owner.token)).json();
    expect(list.items.map((item: { id: string }) => item.id).sort()).toEqual(mine.productIds.slice(0, 3).sort());
  });
  it("같은 서버에서 상품 목록과 보낼 발주 상세가 그대로 동작한다", async () => {
    await seedTodayDispatch(pg, owner, mine);
    const list = await http.get("/products?homeFilter=today_dispatch", owner.token), page = await list.json();
    expect(list.status).toBe(200); expect(page.items).toHaveLength(4);
    const detail = await http.get(`/home/products/${mine.productIds[0]}/dispatches?homeSnapshot=${page.homeSelection.snapshot}`, owner.token);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ productName: "가 합성 상품 000", items: [{ orderCount: 1, quantity: 1 }] });
    expect(await problem(`/home/products/${mine.productIds[0]}/dispatches`)).toMatchObject({ status: 400 });
  });
});
