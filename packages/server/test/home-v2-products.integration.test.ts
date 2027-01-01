import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CompiledQuery, Kysely, PostgresDialect, sql } from "kysely";
import pgDriver from "pg";
import { fixture } from "./pg-fixture.ts";
import { homeValues, hours, when } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { expectMenuSummary } from "./fixtures/home-menu-summary.ts";
import type { TaskSources } from "../src/home-catalog-sql.ts";
import { unknownValues } from "../src/home-task-facts.ts";
import { HomeReadRepository, type HomeFacts, type TaskFact } from "../src/read-home.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { readProduct } from "../src/read-product.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { kstPeriod } from "../src/read-request.ts";
import type { Database } from "@sellerorder/db";
import { ReadSnapshotRepository } from "../src/read-snapshot.ts";
import { storedRevenue, type S } from "../src/read-model.ts";
import { OwnerSessions, ownerCredential } from "../src/auth.ts";
import { inTenant } from "../src/transaction.ts";

// T277-228 (가). 판매 중 고정, 나머지 N, 판매 현황, 재고 품절의 원인.
type Http = Awaited<ReturnType<typeof readProviderHttp>>;
let pg: Awaited<ReturnType<typeof fixture>>, http: Http;
const opened: Http[] = [];
const serve = async (reads?: ReadProvider) => { const server = await readProviderHttp(pg, reads); opened.push(server); return server; };
beforeAll(async () => { pg = await fixture(); http = await serve(); });
afterAll(async () => { for (const server of opened) await server.close(); await pg?.close(); });
async function get<T>(schema: string, path: string, token: string, server = http): Promise<T> {
  const response = await server.get(path, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200); expect([...schemaErrors(schema, body), ...webErrors(schema, body)], path).toEqual([]);
  return body as T;
}
const stored = async (snapshot: string) => new Map((await pg.setup.query("SELECT p.product_name,p.on_sale,p.dispatch_ready,p.archived FROM read_snapshot_products p JOIN read_snapshot_tokens k ON k.snapshot_id=p.snapshot_id WHERE k.id=$1", [snapshot])).rows.map(row => [row.product_name, row]));

/** 관문을 시험에서만 연 읽기. 지금 서버의 응답이 아니다. */
const gated = (sources: TaskSources) => new ReadProvider(undefined, undefined, new ReadSnapshotRepository(undefined, undefined, sources));
async function seedProducts(label: string, work: (v: ReturnType<typeof homeValues>, remote: string) => Promise<void>, complete = true) {
  const o = await pg.owner(label), v = homeValues(pg, o);
  await v.build(async () => { await v.source(); await work(v, await v.remote("토스쇼핑", complete)); });
  return o;
}
/** 발주 준비 네 칸을 갖춘 상품을 만든다: 켜진 시각이 있고 양식이 없는 공급처, 구성 SKU. */
const prepared = async (v: ReturnType<typeof homeValues>) => {
  const supplier = await v.supplier("준비된 공급처"), schedule = await v.put("product_schedules", { supplier_id: supplier, timezone: "Asia/Seoul", enabled: true, revision: 0 }), sku = await v.put("skus", { code: "합성", name: "합성" });
  await v.put("schedule_slots", { schedule_id: schedule, local_time: "10:00", weekdays: 127 });
  return async (name: string, more: object = {}) => { const made = await v.product(name, { default_supplier_id: supplier, ...more }); await v.put("option_components", { sale_option_id: made.option, sku_id: sku, units: 1 }); return made; };
};
const catalog = async (v: ReturnType<typeof homeValues>, remote: string) => {
  const ready = await prepared(v);
  const sold = async (name: string, more: object = {}, productMore: object = {}) => { const made = await ready(name, productMore); await v.listing(name, "연결됨", made.option, { sales_source_id: remote, ...more }); return made; };
  await sold("파는 상품"); await sold("삭제된 판매", { missing_since: hours(-2) });
  // 원문 상태의 뜻을 확인하지 못했으면 판매 중이다.
  await sold("모르는 판매 상태", { sale_status_raw: "STOP" });
  await v.product("판매처도 주문도 없음");
  await v.order((await ready("직접 판매")).option, "발송처리완료");
  await v.exception("fulfillment", (await v.order((await sold("할 일이 있는 상품")).option, "송장오류")).run, "송장", null, false);
  await v.exception("fulfillment", (await v.order((await sold("보관한 상품", {}, { retired_at: hours(-1) })).option, "송장오류")).run, "송장", null, false);
  // 할 일이 없어도 주문이 와서 나가지 못하는 상품은 정상으로 세지 않는다.
  await v.listing("준비 안 된 상품", "연결됨", (await v.product("준비 안 된 상품")).option, { sales_source_id: remote });
  // 판매 중인 옵션을 모두 본다. 하나라도 준비되지 않았으면 상품이 준비되지 않은 것이다.
  const half = await sold("둘 가운데 하나만 준비"), blank = await v.put("sale_options", { product_id: half.product, name: "상품 코드 없음" }); await v.listing("둘 가운데 하나만 준비", "연결됨", blank, { sales_source_id: remote });
  await sold("안 쓰는 옵션", {}, {}).then(({ option }) => pg.setup.query("UPDATE sale_options SET retired_at=now() WHERE id=$1", [option]));
};

describe("판매 중과 나머지 N", () => {
  it("조건이 닫힌 지금은 판매 중과 준비됨을 구하지 않고 모름으로 저장한다. 판매 중 아님이나 0이 아니다", async () => {
    const o = await seedProducts("판매 중 구하지 않음", catalog), summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token), rows = await stored(summary.snapshot);
    expect(rows.size).toBe(10); expect([...rows.values()].map(row => [row.on_sale, row.dispatch_ready])).toEqual(Array(10).fill([null, null]));
    expect(rows.get("보관한 상품")!.archived).toBe(true);
    expect(summary.taskCoverage).toBe("complete");
    expect(summary.automaticProductCount).toEqual({ state: "uncollected", value: null, asOf: null, stale: true });
    // 뒤에 조건이 열려도 닫혔을 때 만든 스냅샷은 0이나 전체 상품 수가 아니라 모름이다.
    const open = await serve(gated({ inventory: true, orderPreparation: true }));
    expect((await get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${summary.snapshot}`, o.token, open)).automaticProductCount).toMatchObject({ state: "uncollected", value: null });
  });
  it("조건이 열리면 상품마다 판매 중을, 판매 중인 상품에만 준비됨을 고정한다", async () => {
    const o = await seedProducts("판매 중 고정", catalog), open = await serve(gated({ inventory: true, orderPreparation: true }));
    const rows = await stored((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, open)).snapshot);
    expect(Object.fromEntries([...rows].map(([name, row]) => [name, row.on_sale]))).toEqual({ "파는 상품": true, "삭제된 판매": false, "모르는 판매 상태": true, "판매처도 주문도 없음": false, "직접 판매": true, "할 일이 있는 상품": true, "보관한 상품": false, "준비 안 된 상품": true, "둘 가운데 하나만 준비": true, "안 쓰는 옵션": false });
    expect(Object.fromEntries([...rows].map(([name, row]) => [name, row.dispatch_ready]))).toEqual({ "파는 상품": true, "삭제된 판매": null, "모르는 판매 상태": true, "판매처도 주문도 없음": null, "직접 판매": true, "할 일이 있는 상품": true, "보관한 상품": null, "준비 안 된 상품": false, "둘 가운데 하나만 준비": false, "안 쓰는 옵션": null });
  });
  it("재고 네 종류와 발주 준비 안 됨이 둘 다 열려야 숫자를 낸다", async () => {
    const o = await seedProducts("관문", catalog);
    const count = async (sources: TaskSources) => (await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, await serve(gated(sources)))).automaticProductCount!;
    for (const sources of [{ inventory: true, orderPreparation: false }, { inventory: false, orderPreparation: true }, { inventory: false, orderPreparation: false }]) expect(await count(sources), JSON.stringify(sources)).toMatchObject({ state: "uncollected", value: null });
    // 파는 상품, 모르는 판매 상태, 직접 판매. 할 일이 있는 상품, 보관한 상품, 준비 안 된 상품, 둘 가운데 하나만 준비된 상품은 빠진다.
    expect(await count({ inventory: true, orderPreparation: true })).toMatchObject({ state: "known", value: 3 });
  });
  it("확인된 0과 모름을 가른다", async () => {
    const server = await serve(gated({ inventory: true, orderPreparation: true }));
    const zero = await seedProducts("확인된 0", async (v, remote) => { const made = await (await prepared(v))("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote }); await v.exception("fulfillment", (await v.order(made.option, "송장오류")).run, "송장", null, false); });
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", zero.token, server)).automaticProductCount).toMatchObject({ state: "known", value: 0 });
    const unready = await seedProducts("준비 안 된 상품만", async (v, remote) => { await v.listing("상품", "연결됨", (await v.product("상품")).option, { sales_source_id: remote }); });
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", unready.token, server)).automaticProductCount).toMatchObject({ state: "known", value: 0 });
    const partial = await seedProducts("수집 중", async (v, remote) => { const made = await v.product("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote }); }, false);
    expect(await get<S["HomeSummary"]>("HomeSummary", "/home/summary", partial.token, server)).toMatchObject({ taskCoverage: "partial", automaticProductCount: { state: "uncollected", value: null } });
    // 전달 경로를 모르는 오늘 발주가 있으면 판매자가 눌러야 하는 일일 수 있다.
    const route = await seedProducts("모르는 경로", async (v, remote) => {
      const made = await v.product("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote });
      await v.batch(await v.supplier("공급처"), [await v.order(made.option, "신규")], hours(-1), "차수열림", { channel_snapshot: "모르는 경로" });
    });
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", route.token, server)).automaticProductCount).toMatchObject({ state: "uncollected", value: null });
  });
  it("판매 중이나 준비됨을 모르는 옛 스냅샷은 세지 않는다", async () => {
    const o = await seedProducts("옛 스냅샷", catalog), server = await serve(gated({ inventory: true, orderPreparation: true }));
    const { snapshot } = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, server), again = () => get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${snapshot}`, o.token, server);
    expect((await again()).automaticProductCount).toMatchObject({ value: 3 });
    // 이 판을 모르는 서버가 만든 행을 흉내 낸다. 스냅샷 행은 고칠 수 없어 시험에서만 trigger를 끈다.
    await homeValues(pg, o).build(() => pg.setup.query("UPDATE read_snapshot_products p SET dispatch_ready=NULL FROM read_snapshot_tokens k WHERE k.snapshot_id=p.snapshot_id AND k.id=$1", [snapshot]));
    expect((await again()).automaticProductCount).toMatchObject({ state: "uncollected", value: null });
    await homeValues(pg, o).build(async () => { await pg.setup.query("UPDATE read_snapshot_products p SET on_sale=NULL FROM read_snapshot_tokens k WHERE k.snapshot_id=p.snapshot_id AND k.id=$1", [snapshot]);
      await pg.setup.query("UPDATE read_snapshot_tasks t SET facts_version=NULL,badge_kind=NULL,deadline_kind=NULL,due_date_only=NULL,ordered_at=NULL,claim_type=NULL,claim_shipped=NULL FROM read_snapshot_tokens k WHERE k.snapshot_id=t.snapshot_id AND k.id=$1", [snapshot]); });
    expect((await again()).automaticProductCount).toMatchObject({ state: "uncollected", value: null });
    const page = await get<{ items: S["HomeTask"][] }>("HomeTaskPage", `/home/tasks?homeSnapshot=${snapshot}`, o.token, server), rows = await get<{ items: S["HomeTaskRow"][] }>("HomeTaskRowPage", `/home/tasks?view=rows&homeSnapshot=${snapshot}`, o.token, server);
    expect(page.items).toHaveLength(2); for (const task of page.items) expect(task).toMatchObject({ badgeKind: null, deadline: null, orderedAt: null });
    expect(rows.items.map(row => row.badge)).toEqual([null, null]);
  });
});

it("판매 현황의 옵션 수와 판매처는 확인된 0과 모름을 가르고 쪽을 넘겨도 같다", async () => {
  const o = await seedProducts("판매 현황", async (v, remote) => {
    const second = await v.put("sales_sources", { kind: "manual", label: "가게" }), twin = await v.put("sales_sources", { kind: "manual", label: "가게" });
    const long = await v.put("sales_sources", { kind: "manual", label: "긴".repeat(81) });
    const many = await v.product("가 여러 판매처"); await v.put("sale_options", { product_id: many.product, name: "둘째" }); await v.put("sale_options", { product_id: many.product, name: "보관", retired_at: hours(-1) });
    for (const source of [remote, second, twin, remote]) await v.listing("가", "연결됨", many.option, { sales_source_id: source });
    await v.put("products", { name: "나 옵션도 판매처도 없음" });
    const gone = await v.product("다 판매처에서 삭제됨"); await v.listing("다", "연결됨", gone.option, { sales_source_id: remote, missing_since: hours(-1) });
    const unknown = await v.product("라 이름을 담지 못함"); for (const source of [remote, long]) await v.listing("라", "연결됨", unknown.option, { sales_source_id: source });
  });
  type Page = S["HomeProductSalesPage"];
  const first = await get<Page>("HomeProductSalesPage", "/home/product-sales?limit=2&sort=registered", o.token);
  const second = await get<Page>("HomeProductSalesPage", `/home/product-sales?limit=2&sort=registered&cursor=${encodeURIComponent(first.nextCursor!)}`, o.token);
  const rows = new Map([...first.items, ...second.items].map(row => [row.productName, row]));
  expect(rows.size).toBe(4);
  const many = rows.get("가 여러 판매처")!;
  expect(many.salesOptionCount).toBe(2); expect(many.salesChannels!.map(channel => channel.name)).toEqual(["가게", "가게", "토스쇼핑"]);
  expect(new Set(many.salesChannels!.map(channel => channel.salesSourceId)).size).toBe(3); expect(many.salesChannels![0]!.salesSourceId < many.salesChannels![1]!.salesSourceId).toBe(true);
  // 직접·SNS는 읽을 상품 목록이 없어, 연결이 하나도 없는 상품은 "없음"이 아니라 모름이다.
  expect(rows.get("나 옵션도 판매처도 없음")).toMatchObject({ salesOptionCount: 0, salesChannels: null });
  expect(rows.get("다 판매처에서 삭제됨")).toMatchObject({ salesOptionCount: 1, salesChannels: null });
  expect(rows.get("라 이름을 담지 못함")).toMatchObject({ salesOptionCount: 1, salesChannels: null });
});

it("KST 날짜 경계·취소·공급가 이력·연결 변경의 판매 집계를 PG17에서 기존 쿼리와 견준다", async () => {
  const owner = await pg.owner("판매 집계 회귀"), v = homeValues(pg, owner);
  const from = "2025-05-10T15:00:00.000Z", to = "2025-05-11T15:00:00.000Z";
  const beforeFrom = "2025-05-10T14:59:59.999Z", changeAt = "2025-05-11T03:00:00.000Z";
  const { first, second, moved, oldRule } = await v.build(async () => {
    const manual = await v.source(), remote = await v.remote("토스쇼핑");
    const connection = (await pg.setup.query("SELECT id FROM channel_connections WHERE sales_source_id=$1", [remote])).rows[0].id;
    const first = await v.product("공급가가 바뀐 상품"), second = await v.product("공급가 미입력 상품");
    const listing = await v.listing("판매처 상품", "연결됨", first.option, { sales_source_id: remote });
    const oldRule = (await pg.setup.query("SELECT id FROM mapping_rules WHERE listing_id=$1", [listing])).rows[0].id;
    const order = (source: string, orderedAt: string, paidAt: string | null) => v.put("orders", {
      sales_source_id: source, ordered_at: orderedAt, paid_at: paidAt, external_order_id: randomUUID(),
      origin: source === remote ? "api" : "manual", connection_id: source === remote ? connection : null,
    });
    const line = (orderId: string, option: string, source: string, more = {}) => v.put("order_items", {
      order_id: orderId, sale_option_id: option, sales_source_id: source, external_order_item_id: randomUUID(),
      name_snapshot: "합성", option_snapshot: "기본", external_status_raw: "합성", external_order_type: "SALE", external_observed_at: changeAt,
      quantity: 2, quantity_unit: "listing", gross_line_krw: 1200, discount_line_krw: 100, price_basis: "합성 미승인 근거", ...more,
    });
    for (const [amount, effectiveFrom] of [[400, null], [550, changeAt]] as const) {
      await v.put("option_cost_versions", { sale_option_id: first.option, amount_krw: amount, approved_by: owner.userId,
        initial_backfill: effectiveFrom === null, effective_from: effectiveFrom, recorded_at: effectiveFrom ?? beforeFrom, cost_contract_revision: "SUPPLY-COST-1" });
    }
    await line(await order(manual, beforeFrom, from), first.option, manual);
    await line(await order(manual, from, to), first.option, manual);
    await line(await order(remote, beforeFrom, from), second.option, remote);
    await line(await order(remote, changeAt, null), first.option, remote);
    await line(await order(remote, changeAt, to), first.option, remote);
    await line(await order(manual, from, changeAt), first.option, manual, { cancel_confirmed_at: changeAt });
    await line(await order(manual, from, changeAt), first.option, manual, { return_confirmed_at: changeAt });
    await line(await order(manual, from, changeAt), first.option, manual, { external_order_type: "EXCHANGE_REPLACEMENT" });
    const partial = await order(manual, from, changeAt);
    await line(partial, first.option, manual, { cancel_confirmed_at: changeAt });
    await line(partial, second.option, manual);
    const moved = await line(await order(remote, from, changeAt), first.option, remote, { listing_id: listing, mapping_rule_id: oldRule });
    return { first, second, moved, oldRule };
  });

  const compare = async (unknown: number[]) => {
    const legacy = await pg.db.transaction().execute(async tx => {
      const credential = ownerCredential(new Request("https://seller.invalid", { headers: { cookie: `so_session=${owner.token}` } }));
      const principal = await new OwnerSessions(pg.manifestDigest).authenticate(tx, credential);
      return inTenant(tx, principal.sellerId, principal.actor, async context => {
        expect((await sql`select
          (select amount_krw::int from so_option_cost_at(${first.option}::uuid, ${from}::timestamptz)) as initial,
          (select amount_krw::int from so_option_cost_at(${first.option}::uuid, ${changeAt}::timestamptz)) as revised,
          (select amount_krw::int from so_option_cost_at(${second.option}::uuid, ${changeAt}::timestamptz)) as missing`.execute(context.tx)).rows[0]).toEqual({ initial: 400, revised: 550, missing: null });
        // ce9ba33의 집계식과 결제·기간 조건을 같은 앱 권한으로 실행한다.
        return (await sql<{ product_id: string; unknown_amount_count: number }>`with facts as (
          select opt.product_id, i.cancel_confirmed_at, i.return_confirmed_at, null::numeric as amount,
            c.amount_krw*i.quantity::numeric as cost
          from order_items i join orders o on o.seller_id=i.seller_id and o.id=i.order_id
          join sales_sources src on src.seller_id=o.seller_id and src.id=o.sales_source_id
          left join sale_options opt on opt.seller_id=i.seller_id and opt.id=i.sale_option_id
          left join lateral so_option_cost_at(i.sale_option_id, case when src.kind='toss' then o.ordered_at else o.paid_at end) c on true
          where o.seller_id=${owner.sellerId}::uuid and o.paid_at is not null and i.external_order_type<>'EXCHANGE_REPLACEMENT'
            and (case when src.kind='toss' then o.ordered_at else o.paid_at end)>=${from}::timestamptz
            and (case when src.kind='toss' then o.ordered_at else o.paid_at end)<${to}::timestamptz
            and opt.product_id=any(${[first.product, second.product]}::uuid[])
        ) select product_id, sum(amount) filter(where cancel_confirmed_at is null and return_confirmed_at is null) as sales_amount,
          sum(cost) filter(where amount is not null and cost is not null and cancel_confirmed_at is null and return_confirmed_at is null) as supply_cost_amount,
          sum(amount-cost) filter(where amount is not null and cost is not null and cancel_confirmed_at is null and return_confirmed_at is null) as sales_less_supply_cost,
          count(*) filter(where amount is null and cancel_confirmed_at is null and return_confirmed_at is null)::int as unknown_amount_count,
          count(*) filter(where amount is not null and cost is null and cancel_confirmed_at is null and return_confirmed_at is null)::int as missing_cost_sale_count,
          count(*) filter(where cancel_confirmed_at is not null)::int as cancel_count,
          count(*) filter(where return_confirmed_at is not null)::int as return_count
        from facts group by product_id`.execute(context.tx)).rows;
      });
    });
    const page = await get<S["ProductPage"]>("ProductPage", `/products?from=${from}&to=${to}`, owner.token);
    const current = new Map(page.items.map(item => [item.id, storedRevenue(item.revenue!)]));
    expect([first.product, second.product].map(id => current.get(id)?.unknown_amount_count)).toEqual(unknown);
    expect(current.get(first.product)).toMatchObject({ cancel_count: 2, return_count: 1, sales_amount: null, sales_less_supply_cost: null });
    expect(current).toEqual(new Map(legacy.map(({ product_id, ...row }) => [product_id, { ...row, stale: false }])));
    for (const id of [first.product, second.product]) {
      const response = await http.get(`/products/${id}?from=${from}&to=${to}`, owner.token);
      const detail = await response.json() as S["Product"];
      expect(response.status, JSON.stringify(detail)).toBe(200);
      expect(schemaErrors("Product", detail)).toEqual([]);
      expect(storedRevenue(detail.revenue!)).toEqual(current.get(id));
    }
  };

  await compare([3, 1]);
  await v.build(async () => {
    await pg.setup.query("UPDATE mapping_rules SET retired_at=$2 WHERE id=$1", [oldRule, changeAt]);
    const next = await pg.setup.query(`INSERT INTO mapping_rules(seller_id, listing_id, sales_source_id, external_product_id,
      option_text_exact, sale_option_id, quantity_multiplier, revision, approved_by, approved_at)
      SELECT seller_id, listing_id, sales_source_id, external_product_id, option_text_exact, $2, quantity_multiplier, 2, approved_by, $3
      FROM mapping_rules WHERE id=$1 RETURNING id`, [oldRule, second.option, changeAt]);
    await pg.setup.query("UPDATE order_items SET sale_option_id=$2, mapping_rule_id=$3 WHERE id=$1", [moved, second.option, next.rows[0].id]);
  });
  await compare([2, 2]);
});

it("상품 목록과 홈 상품 매출은 같은 기간을 한 번 집계하고 다른 기간은 각각 저장한다", async () => {
  const owner = await pg.owner("한 요청의 판매 집계"), v = homeValues(pg, owner);
  const { rows: [clock] } = await pg.setup.query<{ at: Date }>("SELECT clock_timestamp() AS at");
  const work = kstPeriod(clock!.at.toISOString());
  const day = 86_400_000;
  const early = new Date(Date.parse(work.from) + 2 * day).toISOString();
  const late = new Date(Date.parse(work.to) - 2 * day).toISOString();
  const middle = new Date(Date.parse(work.from) + 15 * day).toISOString();
  await v.build(async () => {
    const manual = await v.source(), remote = await v.remote("토스쇼핑"), { option } = await v.product("상품");
    const listing = await v.listing("판매처 상품", "연결됨", option, { sales_source_id: remote });
    const { rows: [rule] } = await pg.setup.query<{ id: string }>("SELECT id FROM mapping_rules WHERE listing_id=$1", [listing]);
    const { rows: [connection] } = await pg.setup.query<{ id: string }>("SELECT id FROM channel_connections WHERE sales_source_id=$1", [remote]);
    const direct = await v.put("orders", { sales_source_id: manual, origin: "manual", external_order_id: randomUUID(), ordered_at: early, paid_at: early });
    const toss = await v.put("orders", { sales_source_id: remote, origin: "api", connection_id: connection!.id, external_order_id: randomUUID(), ordered_at: late, paid_at: late });
    const line = { sale_option_id: option, quantity: 1, quantity_unit: "listing", name_snapshot: "합성", option_snapshot: "기본",
      external_order_type: "SALE", external_status_raw: "합성", external_observed_at: late };
    await v.put("order_items", { ...line, order_id: direct, sales_source_id: manual, external_order_item_id: randomUUID() });
    await v.put("order_items", { ...line, order_id: toss, sales_source_id: remote, external_order_item_id: randomUUID(), listing_id: listing, mapping_rule_id: rule!.id });
  });
  const reads = new ReadProvider(), revenue = vi.spyOn(reads.source, "revenue"), server = await serve(reads);
  const products = "/products?sort=work_priority";
  const first = await get<S["ProductPage"]>("ProductPage", products, owner.token, server);
  expect(revenue).toHaveBeenCalledTimes(1);
  const row = first.items[0]!;
  expect(row.revenue).toEqual(row.workSortRevenue);
  expect(row.revenue?.unknownAmountCount).toBe(2);

  revenue.mockClear();
  const period = row.revenue!.period, query = `from=${period.from}&to=${period.to}`;
  const sales = await get<S["HomeProductSalesPage"]>("HomeProductSalesPage", `/home/product-sales?${query}`, owner.token, server);
  expect(sales.items[0]!.revenue?.period).toEqual(period);
  expect(revenue).toHaveBeenCalledTimes(1);

  for (const [from, to] of [[period.from, middle], [middle, period.to]] as const) {
    revenue.mockClear();
    const previous = await get<S["ProductPage"]>("ProductPage", `${products}&from=${from}&to=${to}`, owner.token, server);
    expect(previous.items[0]!.revenue).toMatchObject({ period: { from, to }, unknownAmountCount: 1 });
    expect(previous.items[0]!.workSortRevenue).toMatchObject({ period, unknownAmountCount: 2 });
    expect(revenue).toHaveBeenCalledTimes(2);
  }

  const filtered = await get<S["ProductPage"]>("ProductPage", `${products}&salesChannel=${encodeURIComponent("토스쇼핑")}&from=${period.from}&to=${middle}`, owner.token, server);
  expect(filtered.items[0]!.revenue?.unknownAmountCount).toBe(0);
  expect(filtered.items[0]!.workSortRevenue?.unknownAmountCount).toBe(1);
});

type RevenuePlan = {
  "Relation Name"?: string;
  "Actual Rows": number;
  "Actual Loops": number;
  "Rows Removed by Filter"?: number;
  "Rows Removed by Index Recheck"?: number;
  Plans?: RevenuePlan[];
};

it("상품 하나의 PG17 실행 계획은 기간과 대상 밖 주문이 늘어도 주문과 줄을 더 읽지 않는다", async () => {
  const owner = await pg.owner("상품 하나 집계 실행 계획"), v = homeValues(pg, owner);
  const { source, target, unrelatedOptions } = await v.build(async () => {
    const source = await v.source(), target = await v.product("조회할 상품");
    const unrelatedOptions: string[] = [];
    for (let index = 0; index < 40; index++) unrelatedOptions.push((await v.product(`다른 상품 ${index}`)).option);
    return { source, target, unrelatedOptions };
  });
  const seed = (count: number, options: string[], daysAgo: number) => v.build(() => pg.setup.query(`
    WITH new_orders AS (
      INSERT INTO orders(seller_id,sales_source_id,external_order_id,origin,ordered_at,paid_at)
      SELECT $1,$2,gen_random_uuid()::text,'manual',now()-$3*interval '1 day',now()-$3*interval '1 day'
      FROM generate_series(1,$4::int) RETURNING id
    ), numbered AS (
      SELECT id,row_number() OVER () - 1 AS position FROM new_orders
    ) INSERT INTO order_items(seller_id,order_id,sales_source_id,external_order_item_id,sale_option_id,quantity,quantity_unit,
      name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at)
    SELECT $1,id,$2,gen_random_uuid()::text,($5::uuid[])[1 + position % cardinality($5::uuid[])],
      1,'listing','합성','기본','합성','SALE',now() FROM numbered`,
    [owner.sellerId, source, daysAgo, count, options]));
  let statement: CompiledQuery | undefined;
  const db = new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pgDriver.Pool({ connectionString: pg.appUrl, max: 1 }) }),
    log: event => { if (event.level === "query" && event.query.sql.includes("group by product_id")) statement = event.query; },
  });
  const measure = async () => {
    statement = undefined;
    await pg.setup.query("ANALYZE orders; ANALYZE order_items; ANALYZE sale_options");
    return db.transaction().execute(tx => inTenant(tx, owner.sellerId, { type: "owner", id: owner.userId }, async context => {
      const product = await readProduct(context, { operation: "getProduct", limit: 50 }, target.product, new ReadSourceRepository());
      expect(product.revenue?.unknownAmountCount).toBe(3);
      if (!statement) throw new Error("실제 상품 조회의 집계 SQL을 찾지 못했습니다.");
      const explain = CompiledQuery.raw(
        `EXPLAIN (ANALYZE, FORMAT JSON) ${statement.sql}`, [...statement.parameters]);
      const { rows } = await tx.executeQuery<{ "QUERY PLAN": [{ Plan: RevenuePlan }] }>(explain);
      const nodes: RevenuePlan[] = [];
      const visit = (node: RevenuePlan) => { nodes.push(node); node.Plans?.forEach(visit); };
      visit(rows[0]!["QUERY PLAN"][0].Plan);
      const inspected = (relation: string) => nodes.filter(node => node["Relation Name"] === relation).reduce((count, node) => count +
        (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0) + (node["Rows Removed by Index Recheck"] ?? 0)) * node["Actual Loops"], 0);
      return { orders: inspected("orders"), items: inspected("order_items") };
    }));
  };
  try {
    await seed(3, [target.option], 1);
    await seed(20, unrelatedOptions, 365);
    const before = await measure();
    await seed(4000, unrelatedOptions, 365);
    const after = await measure();
    expect(after.orders).toBeLessThanOrEqual(before.orders);
    expect(after.items).toBeLessThanOrEqual(before.items);
    expect(after.orders).toBeGreaterThan(0);
    expect(after.items).toBeGreaterThan(0);
  } finally { await db.destroy(); }
});

describe("파는 판매처의 확인된 없음과 모름 (R441)", () => {
  type V = ReturnType<typeof homeValues>;
  const channels = async (label: string, work: (v: V) => Promise<void>) => {
    const o = await pg.owner(label), v = homeValues(pg, o);
    await v.build(async () => { await pg.setup.query("UPDATE sales_sources SET retired_at=now() WHERE seller_id=$1", [o.sellerId]); await work(v); });
    const page = await get<S["HomeProductSalesPage"]>("HomeProductSalesPage", "/home/product-sales?limit=20&sort=registered", o.token);
    return Object.fromEntries(page.items.map(row => [row.productName, row.salesChannels?.map(channel => channel.name) ?? null]));
  };
  /** 상품 목록을 한 번도 읽지 못한 판매처. */
  const unread = async (v: V, label: string) => {
    const id = await v.remote(label);
    await pg.setup.query("UPDATE collection_checkpoints c SET last_complete_until=NULL,last_success_at=NULL FROM execution_scopes s JOIN channel_connections n ON n.id=s.connection_id WHERE c.scope_id=s.id AND c.operation_kind='product.list' AND n.sales_source_id=$1", [id]);
    return id;
  };
  const sold = async (v: V, name: string, ...sources: [string, object?][]) => { const { option } = await v.product(name); for (const [source, more] of sources) await v.listing(name, "연결됨", option, { sales_source_id: source, ...more }); return option; };
  it("모두 읽었으면 파는 곳이 없는 상품은 확인된 없음이다", async () => {
    expect(await channels("모두 읽음", async v => { const a = await v.remote("A"); await v.remote("B"); await sold(v, "연결 없음"); await sold(v, "삭제됨", [a, { missing_since: hours(-1) }]); await sold(v, "A에서 팖", [a]); }))
      .toEqual({ "연결 없음": [], "삭제됨": [], "A에서 팖": ["A"] });
  });
  it("읽은 곳과 못 읽은 곳이 섞이면 연결이 있는 곳을 모두 보이고, 하나도 없을 때만 모름이다", async () => {
    expect(await channels("섞인 판매처", async v => {
      const a = await v.remote("A"), b = await unread(v, "B");
      await sold(v, "A에만 연결", [a]); await sold(v, "둘 다 연결", [a], [b]); await sold(v, "B에만 연결", [b]); await sold(v, "연결 없음"); await sold(v, "A에서 삭제됨", [a, { missing_since: hours(-1) }]); await sold(v, "B에서 삭제됨", [a], [b, { missing_since: hours(-1) }]);
    })).toEqual({ "A에만 연결": ["A"], "둘 다 연결": ["A", "B"], "B에만 연결": ["B"], "연결 없음": null, "A에서 삭제됨": null, "B에서 삭제됨": ["A"] });
  });
  it("한 번도 읽지 못한 판매처만 있으면 없음이 아니라 모름이다", async () => {
    expect(await channels("못 읽은 판매처만", async v => { const b = await unread(v, "B"); await sold(v, "연결 없음"); await sold(v, "연결 있음", [b]); })).toEqual({ "연결 없음": null, "연결 있음": ["B"] });
  });
  it("전에 읽은 판매처를 이번에 읽지 못했으면 마지막으로 읽은 값이다", async () => {
    expect(await channels("이번에 못 읽음", async v => {
      const a = await v.remote("A"); await pg.setup.query("UPDATE channel_connections SET state='재인증필요' WHERE sales_source_id=$1", [a]);
      await pg.setup.query("UPDATE collection_checkpoints c SET last_observed_at=now(),page_cursor='2',window_to=now() FROM execution_scopes s JOIN channel_connections n ON n.id=s.connection_id WHERE c.scope_id=s.id AND n.sales_source_id=$1", [a]);
      await sold(v, "연결 있음", [a]); await sold(v, "연결 없음");
    })).toEqual({ "연결 있음": ["A"], "연결 없음": [] });
  });
  it("직접·SNS는 판매 줄이 없어도 연결된 주문이 있으면 파는 곳이다", async () => {
    expect(await channels("직접 판매처", async v => {
      const a = await v.remote("A"), direct = await v.source("직접"); await pg.setup.query("UPDATE sales_sources SET retired_at=NULL WHERE id=$1", [a]); void direct;
      await v.order((await v.product("직접만")).option, "발송처리완료"); await v.order(await sold(v, "A와 직접", [a]), "발송처리완료");
      // 옵션의 판매처 줄이 모두 삭제됐으면 그 옵션은 팔지 않는 것이다(DB.md §22.5).
      await v.order(await sold(v, "A에서 삭제된 옵션의 직접 주문", [a, { missing_since: hours(-1) }]), "발송처리완료"); await sold(v, "연결 없음");
    })).toEqual({ "직접만": ["직접"], "A와 직접": ["A", "직접"], "A에서 삭제된 옵션의 직접 주문": null, "연결 없음": null });
  });
});

describe("다시 인증해야 하는 판매처 (R439)", () => {
  const read = async (label: string, work: (v: ReturnType<typeof homeValues>, connection: string, remote: string) => Promise<void>) => {
    const o = await seedProducts(label, async (v, remote) => {
      const { id } = (await pg.setup.query("UPDATE channel_connections SET state='재인증필요' WHERE sales_source_id=$1 RETURNING id", [remote])).rows[0]; await work(v, id, remote);
    });
    const summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token);
    return { o, summary, tasks: (await get<{ items: S["HomeTask"][] }>("HomeTaskPage", `/home/tasks?homeSnapshot=${summary.snapshot}`, o.token)).items };
  };
  it("최근 값이 아니어도 남은 일이 있으면 먼저 확인할 일은 확인된 0건이다", async () => {
    const mapping = await read("재인증과 연결할 상품", async (v, _, remote) => { await v.listing("연결할 상품", "발견됨", undefined, { sales_source_id: remote }); });
    expect(mapping.summary).toMatchObject({ urgent: { value: 0 }, remainingTodos: { state: "known", value: 1, stale: true } }); expect(mapping.tasks).toMatchObject([{ relation: "unlinked_sale" }]);
    const menu = await expectMenuSummary(http, mapping.o.token, mapping.summary);
    expect(menu).toMatchObject({ taskCheckState: "complete", urgent: { state: "known", value: 0, stale: true } });
    const delayed = await read("재인증과 수집 지연", async (v, connection) => { await v.exception("connection", connection, "연결·실행기", null, true, { kind: "collection_delayed", read_operation_kind: "order.collect" }); });
    expect(delayed.summary).toMatchObject({ urgent: { state: "known", value: 1, stale: true } }); expect(delayed.tasks).toMatchObject([{ processingAction: "collection_retry", relation: "unrelated" }]);
    await expectMenuSummary(http, delayed.o.token, delayed.summary);
  });
  it("처리 방법을 모르는 연결 예외는 0건이 아니라 확인하지 못함이다", async () => {
    const { summary, tasks } = await read("재인증 예외", async (v, connection) => { await v.exception("connection", connection, "연결·실행기", null, true); });
    expect(summary).toMatchObject({ taskCoverage: "partial", urgent: { state: "uncollected", value: null }, remainingTodos: { state: "uncollected", value: null } }); expect(tasks).toEqual([]);
  });
  it("할 일로 적힌 것이 없으면 최근 값이 아닌 0이다", async () => {
    const { o, summary, tasks } = await read("재인증만", async () => {});
    expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { state: "known", value: 0, stale: true }, remainingTodos: { state: "known", value: 0, stale: true } }); expect(tasks).toEqual([]);
    expect(summary.taskCheckState).toBe("complete");
    const menu = await expectMenuSummary(http, o.token, summary);
    expect(menu.taskCheckState).toBe("failed");
  });
});

describe("재고 품절의 원인", () => {
  /** 재고 품절의 원천(T277-126·155)이 아직 없어 읽은 할 일에 한 줄을 더한다. */
  class WithStock extends HomeReadRepository {
    stock: Pick<TaskFact, "urgent" | "dueAt" | "stockCauses">;
    constructor(stock: Pick<TaskFact, "urgent" | "dueAt" | "stockCauses">) { super(); this.stock = stock; }
    override async load(...args: Parameters<HomeReadRepository["load"]>): Promise<HomeFacts> {
      const facts = await super.load(...args), option = args[1].options.find(value => value.name === "품절 옵션")!, evidence = args[1].exceptions.find(value => value.kind === "재고 합성")!;
      return { ...facts, gaps: facts.gaps.filter(gap => gap.exceptionId !== evidence.id), tasks: [...facts.tasks, { action: "inventory_out_of_stock", kind: "sale_option", target: option.id, operation: null, category: "발주·상품", relation: "product",
        products: [option.product_id], exceptions: [evidence.id], listings: [], jobs: [], ...this.stock, ...(this.stock.stockCauses ? { values: { ...unknownValues(), badgeKind: "out_of_stock", deadlineKind: this.stock.dueAt ? "shipping" : null, dueDateOnly: this.stock.dueAt ? false : null } } : {}) }] };
    }
  }
  const read = async (label: string, stock: ConstructorParameters<typeof WithStock>[0]) => {
    const o = await seedProducts(label, async v => {
      const target = await v.product("품절 상품", {}, { name: "품절 옵션" }); await v.exception("order_item", randomUUID(), "발주", null, false, { kind: "재고 합성" }); void target;
      await v.exception("fulfillment", (await v.order((await v.product("다른 상품")).option, "송장오류")).run, "송장", null, false);
    });
    const server = await serve(new ReadProvider(undefined, new WithStock(stock))), summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, server);
    await expectMenuSummary(server, o.token, summary);
    return { summary, tasks: (await get<{ items: S["HomeTask"][] }>("HomeTaskPage", `/home/tasks?homeSnapshot=${summary.snapshot}`, o.token, server)).items };
  };
  it.each([["원인을 모르는 급한 품절", { urgent: true, dueAt: hours(4) }], ["내 재고만 원인인 급한 품절", { urgent: true, dueAt: hours(4), stockCauses: ["own"] }], ["기한을 모르는 급한 거래처 품절", { urgent: true, dueAt: null, stockCauses: ["trading_partner"] }]] as [string, ConstructorParameters<typeof WithStock>[0]][])(
    "%s 한 줄 때문에 홈 전체를 잃지 않고 확인하지 못한 것으로 둔다", async (label, stock) => {
      const { summary, tasks } = await read(label, stock);
      expect(summary).toMatchObject({ taskCoverage: "partial", taskCheckState: "failed", urgent: { state: "uncollected", value: null }, nearestDeadline: { state: "uncollected" }, taskGroupCounts: null });
      // 급하지 않은 품절로 바꿔 보이지 않는다. 다른 할 일은 그대로 있다.
      expect(tasks.map(task => task.processingAction)).toEqual(["tracking_input"]);
    });
  it("거래처 원인과 기한을 알면 급한 채로 저장하고 원인을 준다", async () => {
    const { summary, tasks } = await read("급한 거래처 품절", { urgent: true, dueAt: hours(4), stockCauses: ["own", "trading_partner"] });
    expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { value: 1 }, nearestDeadline: { state: "scheduled", deadline: { kind: "shipping", when: when(hours(4)) } } });
    expect(tasks[0]).toMatchObject({ taskKind: "inventory_out_of_stock", stockCauses: ["own", "trading_partner"], urgent: true, group: "stock_claim", badgeKind: "out_of_stock" });
  });
  it("급하지 않은 품절의 원인을 모르면 원인을 지어내지 않고 줄은 남긴다", async () => {
    const { summary, tasks } = await read("원인을 모르는 품절", { urgent: false, dueAt: null }), task = tasks.find(value => value.processingAction === "inventory_out_of_stock")!;
    expect(summary.taskCoverage).toBe("complete"); expect(task).toMatchObject({ urgent: false, group: "stock_claim" }); expect(task).not.toHaveProperty("stockCauses"); expect(task).not.toHaveProperty("taskKind");
  });
});
