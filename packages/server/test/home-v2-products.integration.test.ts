import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { homeValues, hours, when } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { HomeReader, type TaskSources } from "../src/home-reader.ts";
import { HomeReadRepository, type HomeFacts, type TaskFact } from "../src/read-home.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { S } from "../src/read-model.ts";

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
const stored = async (snapshot: string) => new Map((await pg.setup.query("SELECT p.product_name,p.on_sale,p.archived FROM read_snapshot_products p JOIN read_snapshot_tokens k ON k.snapshot_id=p.snapshot_id WHERE k.id=$1", [snapshot])).rows.map(row => [row.product_name, row]));

/** 관문을 시험에서만 연 읽기. 지금 서버의 응답이 아니다. */
const gated = (sources: TaskSources) => { const reads = new ReadProvider(); return Object.assign(reads, { homePages: new HomeReader(reads.snapshots, reads.dashboard, sources) }); };
async function seedProducts(label: string, work: (v: ReturnType<typeof homeValues>, remote: string) => Promise<void>, complete = true) {
  const o = await pg.owner(label), v = homeValues(pg, o);
  await v.build(async () => { await v.source(); await work(v, await v.remote("토스쇼핑", complete)); });
  return o;
}
const catalog = async (v: ReturnType<typeof homeValues>, remote: string) => {
  const sold = async (name: string, more: object = {}, productMore: object = {}) => { const made = await v.product(name, productMore as Record<string, unknown>); await v.listing(name, "연결됨", made.option, { sales_source_id: remote, ...more }); return made; };
  await sold("파는 상품"); await sold("삭제된 판매", { missing_since: hours(-2) });
  // 원문 상태의 뜻을 확인하지 못했으면 판매 중이다.
  await sold("모르는 판매 상태", { sale_status_raw: "STOP" });
  await v.product("판매처도 주문도 없음");
  await v.order((await v.product("직접 판매")).option, "발송처리완료");
  await v.exception("fulfillment", (await v.order((await sold("할 일이 있는 상품")).option, "송장오류")).run, "송장", null, false);
  await v.exception("fulfillment", (await v.order((await sold("보관한 상품", {}, { retired_at: hours(-1) })).option, "송장오류")).run, "송장", null, false);
  await sold("안 쓰는 옵션", {}, {}).then(({ option }) => pg.setup.query("UPDATE sale_options SET retired_at=now() WHERE id=$1", [option]));
};

describe("판매 중과 나머지 N", () => {
  it("상품마다 판매 중을 고정하고 지금 응답은 확인하지 못함이다", async () => {
    const o = await seedProducts("판매 중 고정", catalog), summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token), rows = await stored(summary.snapshot);
    expect(Object.fromEntries([...rows].map(([name, row]) => [name, row.on_sale]))).toEqual({ "파는 상품": true, "삭제된 판매": false, "모르는 판매 상태": true, "판매처도 주문도 없음": false, "직접 판매": true, "할 일이 있는 상품": true, "보관한 상품": false, "안 쓰는 옵션": false });
    expect(rows.get("보관한 상품")!.archived).toBe(true);
    expect(summary.taskCoverage).toBe("complete");
    expect(summary.automaticProductCount).toEqual({ state: "uncollected", value: null, asOf: null, stale: true });
  });
  it("재고 네 종류와 발주 준비 안 됨이 둘 다 열려야 숫자를 낸다", async () => {
    const o = await seedProducts("관문", catalog);
    const count = async (sources: TaskSources) => (await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, await serve(gated(sources)))).automaticProductCount!;
    for (const sources of [{ inventory: true, orderPreparation: false }, { inventory: false, orderPreparation: true }, { inventory: false, orderPreparation: false }]) expect(await count(sources), JSON.stringify(sources)).toMatchObject({ state: "uncollected", value: null });
    // 파는 상품, 모르는 판매 상태, 직접 판매. 할 일이 있는 상품과 보관한 상품은 빠진다.
    expect(await count({ inventory: true, orderPreparation: true })).toMatchObject({ state: "known", value: 3 });
  });
  it("확인된 0과 모름을 가른다", async () => {
    const server = await serve(gated({ inventory: true, orderPreparation: true }));
    const zero = await seedProducts("확인된 0", async (v, remote) => { const made = await v.product("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote }); await v.exception("fulfillment", (await v.order(made.option, "송장오류")).run, "송장", null, false); });
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", zero.token, server)).automaticProductCount).toMatchObject({ state: "known", value: 0 });
    const partial = await seedProducts("수집 중", async (v, remote) => { const made = await v.product("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote }); }, false);
    expect(await get<S["HomeSummary"]>("HomeSummary", "/home/summary", partial.token, server)).toMatchObject({ taskCoverage: "partial", automaticProductCount: { state: "uncollected", value: null } });
    // 전달 경로를 모르는 오늘 발주가 있으면 판매자가 눌러야 하는 일일 수 있다.
    const route = await seedProducts("모르는 경로", async (v, remote) => {
      const made = await v.product("상품"); await v.listing("상품", "연결됨", made.option, { sales_source_id: remote });
      await v.batch(await v.supplier("공급처"), [await v.order(made.option, "신규")], hours(-1), "차수열림", { channel_snapshot: "모르는 경로" });
    });
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", route.token, server)).automaticProductCount).toMatchObject({ state: "uncollected", value: null });
  });
  it("판매 중을 모르는 옛 스냅샷은 세지 않는다", async () => {
    const o = await seedProducts("옛 스냅샷", catalog), server = await serve(gated({ inventory: true, orderPreparation: true }));
    const { snapshot } = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, server), again = () => get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${snapshot}`, o.token, server);
    expect((await again()).automaticProductCount).toMatchObject({ value: 3 });
    // 이 판을 모르는 서버가 만든 행을 흉내 낸다. 스냅샷 행은 고칠 수 없어 시험에서만 trigger를 끈다.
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
  expect(rows.get("나 옵션도 판매처도 없음")).toMatchObject({ salesOptionCount: 0, salesChannels: [] });
  expect(rows.get("다 판매처에서 삭제됨")).toMatchObject({ salesOptionCount: 1, salesChannels: [] });
  expect(rows.get("라 이름을 담지 못함")).toMatchObject({ salesOptionCount: 1, salesChannels: null });
});

describe("재고 품절의 원인", () => {
  /** 재고 품절의 원천(T277-126·155)이 아직 없어 읽은 할 일에 한 줄을 더한다. */
  class WithStock extends HomeReadRepository {
    stock: Pick<TaskFact, "urgent" | "dueAt" | "stockCauses">;
    constructor(stock: Pick<TaskFact, "urgent" | "dueAt" | "stockCauses">) { super(); this.stock = stock; }
    override async load(...args: Parameters<HomeReadRepository["load"]>): Promise<HomeFacts> {
      const facts = await super.load(...args), option = args[1].options.find(value => value.name === "품절 옵션")!, evidence = args[1].exceptions.find(value => value.kind === "재고 합성")!;
      return { ...facts, gaps: facts.gaps.filter(gap => gap.exceptionId !== evidence.id), tasks: [...facts.tasks, { action: "inventory_out_of_stock", kind: "sale_option", target: option.id, operation: null, category: "발주·상품", relation: "product",
        products: [option.product_id], exceptions: [evidence.id], listings: [], jobs: [], ...this.stock, ...(this.stock.stockCauses ? { values: { badgeKind: "out_of_stock", deadlineKind: this.stock.dueAt ? "shipping" : null, dueDateOnly: this.stock.dueAt ? false : null, orderedAt: null, claimType: null, claimShipped: null } } : {}) }] };
    }
  }
  const read = async (label: string, stock: ConstructorParameters<typeof WithStock>[0]) => {
    const o = await seedProducts(label, async v => {
      const target = await v.product("품절 상품", {}, { name: "품절 옵션" }); await v.exception("order_item", randomUUID(), "발주", null, false, { kind: "재고 합성" }); void target;
      await v.exception("fulfillment", (await v.order((await v.product("다른 상품")).option, "송장오류")).run, "송장", null, false);
    });
    const server = await serve(new ReadProvider(undefined, new WithStock(stock))), summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, server);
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
