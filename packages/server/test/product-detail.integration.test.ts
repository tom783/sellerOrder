import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ReadProvider } from "../src/read-provider.ts";
import { ReadSnapshotRepository } from "../src/read-snapshot.ts";
import type { S } from "../src/read-model.ts";
import { fixture } from "./pg-fixture.ts";
import { homeValues } from "./fixtures/home-values.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";

type Pg = Awaited<ReturnType<typeof fixture>>;
type Owner = Awaited<ReturnType<Pg["owner"]>>;
let pg: Pg, owner: Owner, stranger: Owner;
let mine: Awaited<ReturnType<typeof seedReadProvider>>, theirs: Awaited<ReturnType<typeof seedReadProvider>>;
type Http = Awaited<ReturnType<typeof readProviderHttp>>;
let http: Http, calendarHttp: Http, homeHttp: Http;
const calendarAsOf = "2026-12-28T00:00:00.000Z"; // 월요일 09:00 KST

// 응답은 공개 계약의 Product로 직접 검증한다. 새 공급자는 nextDispatch를 반드시 준다(API.md §16).
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/get-product", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validProduct = ajv.compile({ $ref: "https://sellerorder.invalid/get-product#/components/schemas/Product" });

async function change<T>(who: Owner, work: () => Promise<T>): Promise<T> {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [who.sellerId, who.userId]);
    const result = await work(); await pg.setup.query("COMMIT"); return result;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function product(id: string, query = "", who = owner, server = http): Promise<S["Product"]> {
  const response = await server.get(`/products/${id}${query}`, who.token), body = await response.json();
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
  const dated = new ReadProvider(), load = dated.source.load.bind(dated.source);
  vi.spyOn(dated.source, "load").mockImplementation(async context => ({ ...await load(context), asOf: calendarAsOf }));
  calendarHttp = await readProviderHttp(pg, dated);
  const snapshots = new ReadSnapshotRepository(undefined, undefined, { inventory: true, orderPreparation: true });
  homeHttp = await readProviderHttp(pg, new ReadProvider(undefined, undefined, snapshots));
});
afterAll(async () => { await http?.close(); await calendarHttp?.close(); await homeHttp?.close(); await pg?.close(); });

describe("T277-220 getProduct 실제 HTTP·PG17", () => {
  it("본인 활성 상품은 200이고 상품 목록의 같은 상품과 값이 같다", async () => {
    // 0·빈 배열·null끼리 같은 것으로 통과하지 않게 예외, 연결된 판매, 수집 확인 시각을 둔다.
    const checkedAt = "2026-12-20T01:02:03.000Z", listing = randomUUID();
    await change(owner, async () => {
      const item = (await pg.setup.query("SELECT id FROM order_items WHERE sale_option_id=$1 ORDER BY id LIMIT 1", [mine.optionIds[0]])).rows[0].id;
      for (const urgent of [true, false]) {
        const exception = randomUUID();
        await pg.setup.query("INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state) VALUES($1,$2,$3,'order_item',$4,'송장',$5,'열림')", [exception, owner.sellerId, `합성원인-${urgent}`, item, urgent]);
        await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, exception, item]);
      }
      await pg.setup.query("INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state,observed_at) VALUES($1,$2,$3,'연결','연결','합성 판매','','발견됨',$4)", [listing, owner.sellerId, mine.sourceId, checkedAt]);
      await pg.setup.query("INSERT INTO mapping_rules(seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at) VALUES($1,$2,$3,'연결','',$4,1,1,$5,clock_timestamp())", [owner.sellerId, listing, mine.sourceId, mine.optionIds[0], owner.userId]);
    });
    const detail = await product(mine.productIds[0]!);
    expect(detail).toMatchObject({ id: mine.productIds[0], name: "가 합성 상품 000", optionCount: 1, thumbnailUrl: null, stale: false,
      todoCount: 2, urgentCount: 1, salesChannels: ["합성 직접 판매"], lastCheckedAt: checkedAt });
    const list = await (await http.get("/products", owner.token)).json();
    const row = list.items.find((item: { id: string }) => item.id === mine.productIds[0]);
    const { nextDispatch, revenue, ...head } = detail, { revenue: rowRevenue, ...rowHead } = row;
    expect(head).toEqual(rowHead);
    expect({ ...revenue, asOf: null }).toEqual({ ...rowRevenue, asOf: null });
    expect(nextDispatch?.asOf).toBe(revenue.asOf);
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
  it("공급처를 모르면 다음 발주는 unknown이다", async () => {
    const detail = await product(mine.productIds[2]!);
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
  it("대문자 UUID로 열어도 같은 상품이다", async () => {
    const id = mine.productIds.find(value => /[a-f]/.test(value))!;
    expect((await product(id.toUpperCase())).id).toBe(id);
  });
  it("GET이 아닌 메서드와 하위 경로는 상품 상세가 받지 않는다", async () => {
    const path = `/products/${mine.productIds[0]}`;
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const response = await fetch(`${http.base}/v1${path}`, { method, headers: { cookie: `so_session=${owner.token}` } });
      expect(response.status, method).toBe(404); expect((await response.json()).code).toBe("NOT_FOUND");
    }
    // 무인증 404는 경로가 없다는 뜻이다. 상품 상세가 하위 경로를 받으면 인증이 먼저라 401이 된다.
    for (const token of [owner.token, ""])
      expect(await problem(`${path}/options`, token)).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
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

type SlotInput = { local_time: string; enabled?: boolean; retired_at?: string; weekdays?: number };
const at = (local_time: string, extra: Omit<SlotInput, "local_time"> = {}): SlotInput => ({ local_time, ...extra });
const scheduled = (at: string): S["NextDispatch"] => ({ state: "scheduled", at, asOf: calendarAsOf });
const none: S["NextDispatch"] = { state: "none", at: null, reason: "no_enabled_time", asOf: calendarAsOf };
type CalendarCase = {
  name: string; supplierSlots: SlotInput[] | null; ownSlots: SlotInput[] | null;
  closed?: "all_suppliers" | "workplace"; self?: boolean; times: string[]; next: S["NextDispatch"]; ready: boolean;
};
const calendarCases: CalendarCase[] = [
  { name: "공급처와 같게는 빈 배열이고 그 공급처의 쉬는 날 뒤 첫 시각으로 발주한다",
    supplierSlots: [at("10:00")], ownSlots: null, closed: "all_suppliers", times: [], next: scheduled("2026-12-29T01:00:00.000Z"), ready: true },
  { name: "상품의 끈 줄은 목록과 상세에서 빠지고 다음 발주에도 쓰이지 않는다",
    supplierSlots: null, ownSlots: [at("09:30", { enabled: false }), at("14:00")], times: ["14:00"], next: scheduled("2026-12-28T05:00:00.000Z"), ready: true },
  { name: "상품의 끝난 줄은 목록과 상세에서 빠지고 다음 발주에도 쓰이지 않는다",
    supplierSlots: null, ownSlots: [at("09:30", { retired_at: calendarAsOf }), at("14:00")], times: ["14:00"], next: scheduled("2026-12-28T05:00:00.000Z"), ready: true },
  { name: "공급처의 끈 줄과 끝난 줄도 건너뛴다",
    supplierSlots: [at("09:30", { enabled: false }), at("10:00", { retired_at: calendarAsOf }), at("14:00")], ownSlots: null, times: [],
    next: scheduled("2026-12-28T05:00:00.000Z"), ready: true },
  { name: "공급처에 정한 적 없고 상품도 따르면 켜진 시각이 없음을 안다",
    supplierSlots: null, ownSlots: null, times: [], next: none, ready: false },
  { name: "공급처 일정에 줄이 하나도 없으면 상품에 따로 정한 시각이 있어도 준비되지 않는다",
    supplierSlots: [], ownSlots: [at("14:00")], times: ["14:00"], next: none, ready: false },
  { name: "공급처에 끈 줄과 끝난 줄만 있으면 상품에 따로 정한 시각이 있어도 준비되지 않는다",
    supplierSlots: [at("09:30", { enabled: false }), at("10:00", { retired_at: calendarAsOf })], ownSlots: [at("14:00")], times: ["14:00"], next: none, ready: false },
  { name: "상품 일정에 줄이 하나도 없으면 공급처가 켜져 있어도 준비되지 않는다",
    supplierSlots: [at("10:00")], ownSlots: [], times: [], next: none, ready: false },
  { name: "따로 정한 상품 시각을 모두 끄면 빈 배열이고 예정이 없다",
    supplierSlots: [at("10:00")], ownSlots: [at("09:30", { enabled: false }), at("14:00", { retired_at: calendarAsOf })], times: [], next: none, ready: false },
  { name: "자체 출고는 내 발주 시각과 내 사업장 쉬는 날을 따른다",
    supplierSlots: [at("11:00")], ownSlots: null, self: true, closed: "workplace", times: [],
    next: scheduled("2026-12-29T02:00:00.000Z"), ready: true },
];

async function seedCalendar({ name, supplierSlots, ownSlots, closed, self }: Pick<CalendarCase, "name" | "supplierSlots" | "ownSlots" | "closed" | "self">) {
  const who = await pg.owner(name);
  const { productIds: [id], optionIds: [option] } = await seedReadProvider(pg, who);
  const { put, supplier: addSupplier } = homeValues(pg, who);
  const supplier = await change(who, async () => {
    const supplier = await addSupplier("합성 일정 공급처", { kind: self ? "self" : "supplier" });
    async function schedule(scope: Record<string, unknown>, slots: SlotInput[] | null) {
      if (slots === null) return null;
      const schedule = await put("product_schedules", { ...scope, timezone: "Asia/Seoul", enabled: true, revision: 0 });
      for (const slot of slots) await put("schedule_slots", { schedule_id: schedule, weekdays: 127, ...slot });
      return schedule;
    }
    await schedule(self ? { workplace: true } : { supplier_id: supplier }, supplierSlots);
    const own = await schedule({ product_id: id }, ownSlots);
    if (closed) await put("supplier_closed_days", { scope: closed, day_rule: "dates", starts_on: "2026-12-28", ends_on: "2026-12-28" });
    const sku = await put("skus", { code: "합성", name: "합성", supplier_id: supplier });
    await pg.setup.query("INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) VALUES($1,$2,$3,1)", [who.sellerId, option, sku]);
    await pg.setup.query("UPDATE products SET default_supplier_id=$1,default_schedule_id=$2 WHERE id=$3", [supplier, own, id]);
    return supplier;
  });
  return { who, id: id!, supplier };
}

async function get<T>(server: Http, path: string, who: Owner): Promise<T> {
  const response = await server.get(path, who.token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return body as T;
}

describe("T277-224 발주 일정의 실제 HTTP·PG17 조회", () => {
  it.each(calendarCases)("$name", async test => {
    const { who, id, supplier } = await seedCalendar(test);
    const detail = await product(id, "", who, calendarHttp);
    const list = await get<S["ProductPage"]>(http, "/products", who);
    const expected = { supplierId: supplier, scheduleTimes: test.times, timezone: "Asia/Seoul", inheritProductDefaults: false };
    expect.soft(detail.fulfillment).toEqual(expected);
    expect.soft(list.items.find(item => item.id === id)?.fulfillment).toEqual(expected);
    expect.soft(detail.nextDispatch).toEqual(test.next);

    const { preparation } = await get<S["Dashboard"]>(http, "/dashboard", who);
    const summary = await get<S["HomeSummary"]>(homeHttp, "/home/summary", who);
    const rows = (await pg.setup.query<{ dispatch_ready: boolean }>(`SELECT p.dispatch_ready
      FROM read_snapshot_products p JOIN read_snapshot_tokens t ON t.seller_id=p.seller_id AND t.snapshot_id=p.snapshot_id
      WHERE t.id=$1 AND p.seller_id=$2 AND p.on_sale`, [summary.snapshot, who.sellerId])).rows;
    const ready = Number(test.ready);
    expect.soft(rows).toEqual([{ dispatch_ready: test.ready }]);
    expect.soft(preparation.readyProductCount).toBe(ready);
    expect.soft(preparation.readyProductCount).toBe(rows.filter(row => row.dispatch_ready).length);
    // 이 자료에는 할 일이 없어 자동 상품 수와 준비 상품 수가 같다.
    expect.soft(summary.automaticProductCount).toMatchObject({ state: "known", value: ready });
  });

  it("대시보드의 준비된 상품 수와 전체 수는 판매 중인 상품만 센다", async () => {
    const { who, supplier } = await seedCalendar({ name: "판매 중 상품과 미판매 상품", supplierSlots: [at("10:00")], ownSlots: null });
    const { product: addProduct, put } = homeValues(pg, who);
    await change(who, async () => {
      // 판매 이력이 없는 활성 상품에도 공급처·발주 시각·구성 SKU를 갖춘다.
      const { option } = await addProduct("미판매 상품", { default_supplier_id: supplier });
      const sku = await put("skus", { code: "미판매", name: "미판매", supplier_id: supplier });
      await pg.setup.query("INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) VALUES($1,$2,$3,1)", [who.sellerId, option, sku]);
    });
    const { preparation } = await get<S["Dashboard"]>(http, "/dashboard", who);
    expect(preparation).toMatchObject({ readyProductCount: 1, activeProductCount: 1 });
  });

  it("판매 줄 없는 옵션의 공급처·일정 재정의까지 읽고 보관한 옵션은 건너뛴다", async () => {
    const { who, id } = await seedCalendar({ name: "합성 옵션 상속", supplierSlots: [at("14:00")], ownSlots: null });
    const { put, supplier: addSupplier } = homeValues(pg, who);
    await change(who, async () => {
      const supplier = await addSupplier("옵션의 공급처");
      for (const [time, retired] of [["10:00", false], ["09:05", true]] as const) {
        const schedule = await put("product_schedules", { product_id: id, timezone: "Asia/Seoul", enabled: true, revision: 0 });
        await put("schedule_slots", { schedule_id: schedule, local_time: time, weekdays: 127 });
        await put("sale_options", { product_id: id, name: time, supplier_override_id: supplier, schedule_override_id: schedule,
          ...(retired ? { retired_at: calendarAsOf } : {}) });
      }
    });
    expect((await product(id, "", who, calendarHttp)).nextDispatch).toEqual(scheduled("2026-12-28T01:00:00.000Z"));
    // 기본 옵션의 공급처를 모르면, 재정의된 옵션의 시각만으로 상품 전체를 판정할 수 없다.
    await change(who, () => pg.setup.query("UPDATE products SET default_supplier_id=NULL WHERE id=$1", [id]));
    expect((await product(id, "", who, calendarHttp)).nextDispatch).toEqual({ state: "unknown", at: null, asOf: calendarAsOf });
  });

  it.each(["supplier_dispatch_sources", "supplier_dispatch_closed_days"])("%s를 읽을 수 없으면 시각을 주지 않는다", async view => {
    const { who, id } = await seedCalendar({ name: `합성 읽기 실패 ${view}`, supplierSlots: [at("10:00")], ownSlots: null, closed: "all_suppliers" });
    expect.soft((await product(id, "", who, calendarHttp)).nextDispatch).toEqual(scheduled("2026-12-29T01:00:00.000Z"));
    await pg.setup.query(`REVOKE SELECT ON ${view} FROM sellerorder_app`);
    try {
      const detail = await product(id, "", who, calendarHttp);
      expect(detail.nextDispatch).toEqual({ state: "unknown", at: null, asOf: calendarAsOf });
    } finally {
      await pg.setup.query(`GRANT SELECT ON ${view} TO sellerorder_app`);
    }
  });
});
