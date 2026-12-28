import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { businessDay } from "./fixtures/business-day.ts";
import { reschedule, seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { homeValues, hours } from "./fixtures/home-values.ts";
import { homeSummarySchema, homeTaskPageSchema, homeTaskRowPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import type { S } from "../src/read-model.ts";
import { columns, publish } from "../../db/scripts/supplier-template-test.ts";

type Owner = Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
type Line = { id: string; order_item_id: string; fulfillment_id: string; sale_option_id: string };
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof businessDay>>;
beforeAll(async () => { pg = await fixture(); startDay = await businessDay(pg); http = await readProviderHttp(pg); });
beforeEach(() => startDay());
afterAll(async () => { await http?.close(); await pg?.close(); });

async function write<T>(owner: Owner, run: () => Promise<T>) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [owner.sellerId, owner.userId]);
    const value = await run(); await pg.setup.query("COMMIT"); return value;
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
/** 전이 카탈로그의 실제 규칙으로 상태와 사건을 함께 옮긴다. */
async function move(owner: Owner, id: string, transition: string, extra = "") {
  const rule = (await pg.setup.query("SELECT * FROM so_transition_rules() WHERE transition_id=$1", [transition])).rows[0];
  const updated = await pg.setup.query(`UPDATE ${rule.target_table} SET ${rule.state_column}=$2,version=version+1${extra} WHERE id=$1 AND ${rule.state_column}=$3 RETURNING version`, [id, rule.to_state, rule.from_state]);
  expect(updated.rowCount, transition).toBe(1);
  return (await pg.setup.query(`INSERT INTO state_events(seller_id,domain,${rule.event_column},transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,$2,$3,$4,$5,$6,$7,'system',transaction_timestamp(),'합성',gen_random_uuid()) RETURNING id`,
    [owner.sellerId, rule.domain, id, transition, rule.from_state, rule.to_state, updated.rows[0].version])).rows[0].id as string;
}
const linesOf = async (batch: string): Promise<Line[]> => (await pg.setup.query("SELECT l.id,l.order_item_id,l.fulfillment_id,i.sale_option_id FROM po_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.batch_id=$1 ORDER BY i.sale_option_id", [batch])).rows;
const retire = (options: string[]) => pg.setup.query("UPDATE sale_options SET retired_at=clock_timestamp() WHERE id=ANY($1::uuid[])", [options]);
async function exception(owner: Owner, kind: string, domain: string, cause: string, category: string, options: { item?: string; urgent?: boolean; due?: string } = {}) {
  const id: string = (await pg.setup.query(`INSERT INTO exceptions(seller_id,kind,cause_domain,cause_id,category,immediate_action,due_at,state) VALUES($1,$2,$3,$4,$5,$6,${options.due ?? "NULL"},'열림') RETURNING id`, [owner.sellerId, kind, domain, cause, category, options.urgent ?? false])).rows[0].id;
  if (options.item) await pg.setup.query("INSERT INTO exception_targets(seller_id,exception_id,order_item_id) VALUES($1,$2,$3)", [owner.sellerId, id, options.item]);
  return id;
}
async function claim(owner: Owner, source: string, item: string, urgent = false) {
  const id: string = (await pg.setup.query("INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,return_state) VALUES($1,$2,$3,gen_random_uuid()::text,'manual','return','합성',clock_timestamp(),'접수감지') RETURNING id", [owner.sellerId, item, source])).rows[0].id;
  return { id, exception: await exception(owner, "claim_check", "claim", id, "클레임", { item, urgent }) };
}
async function get<T>(path: string, owner: Owner): Promise<T> { const r = await http.get(path, owner.token); expect(r.status, await r.clone().text()).toBe(200); return r.json() as Promise<T>; }
async function home(owner: Owner) {
  const summary = await get<S["HomeSummary"]>("/home/summary", owner);
  const tasks = await get<S["HomeTaskPage"]>(`/home/tasks?homeSnapshot=${summary.snapshot}`, owner);
  const rows = await get<S["HomeTaskRowPage"]>(`/home/tasks?view=rows&homeSnapshot=${summary.snapshot}`, owner);
  expect(homeSummarySchema.safeParse(summary).success).toBe(true); expect(homeTaskPageSchema.safeParse(tasks).success).toBe(true); expect(homeTaskRowPageSchema.safeParse(rows).success).toBe(true);
  return { summary, tasks, rows };
}

describe("옵션이 보관된 주문의 할 일", () => {
  it("클레임을 세고 홈은 확인 완료다", async () => {
    const o = await pg.owner("보관 옵션 클레임"), data = await seedReadProvider(pg, o);
    const item: string = (await pg.setup.query("SELECT id FROM order_items WHERE seller_id=$1 ORDER BY id LIMIT 1", [o.sellerId])).rows[0].id;
    const made = await write(o, () => claim(o, data.sourceId, item)); await retire(data.optionIds);
    const { summary, tasks, rows } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "complete", taskCheckState: "complete", remainingTodos: { value: 1 }, remainingByCategory: { claim: { value: 1 } } });
    expect(tasks.items).toMatchObject([{ processingAction: "claim_confirmation", group: "stock_claim", target: { kind: "claim", id: made.id }, products: [{ productId: data.productIds[0] }] }]);
    expect(rows.items).toMatchObject([{ kind: "product", group: "stock_claim", representativeProductId: data.productIds[0], taskCount: 1 }]);
  });
  it("공급처 무응답을 세고 홈은 확인 완료다", async () => {
    const o = await pg.owner("보관 옵션 무응답"), data = await seedReadProvider(pg, o, 2), { batch } = await seedTodayDispatch(pg, o, data);
    const lines = await linesOf(batch);
    await write(o, async () => {
      for (const line of lines) await move(o, line.fulfillment_id, "TRN-ORD-01");
      await move(o, batch, "TRN-PO-01"); await move(o, batch, "TRN-PO-03", ",frozen_at=date_trunc('milliseconds',transaction_timestamp())");
      for (const line of lines) await move(o, line.fulfillment_id, "TRN-ORD-08");
      const attempt = (await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'합성','합성',gen_random_uuid()::text,'webhook',transaction_timestamp()) RETURNING id", [o.sellerId, batch])).rows[0].id;
      const event = await move(o, batch, "TRN-PO-06");
      await pg.setup.query("UPDATE purchase_orders SET delivered_at=transaction_timestamp(),delivery_attempt_id=$2,delivery_evidence_event_id=$3 WHERE id=$1", [batch, attempt, event]);
      await move(o, batch, "TRN-PO-12"); await exception(o, "supplier_no_response", "batch", batch, "송장");
    });
    await retire(data.optionIds);
    const { summary, tasks } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "complete", remainingTodos: { value: 1 }, remainingByCategory: { tracking: { value: 1 } } });
    expect(tasks.items).toMatchObject([{ processingAction: "batch_confirmation", target: { kind: "batch", id: batch } }]);
    expect(new Set(tasks.items[0]!.products.map(product => product.productId))).toEqual(new Set(data.productIds));
  });
  it("발송 기한 초과를 세고 홈은 확인 완료다", async () => {
    const o = await pg.owner("보관 옵션 기한 초과"), data = await seedReadProvider(pg, o), { batch } = await seedTodayDispatch(pg, o, data, { channel: "trade_link", mode: "automatic" });
    const at = (hours: number) => `(date_trunc('day',clock_timestamp() AT TIME ZONE 'Asia/Seoul')+interval '${hours} hours') AT TIME ZONE 'Asia/Seoul'`;
    await reschedule(pg, [batch], at(23));
    await pg.setup.query(`UPDATE order_items i SET dispatch_due_at=${at(22)} FROM po_lines l WHERE l.order_item_id=i.id AND l.batch_id=$1`, [batch]);
    await exception(o, "dispatch_after_due", "batch", batch, "발주", { urgent: true, due: at(22) }); await retire(data.optionIds);
    const { summary, tasks } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { value: 1 }, pendingDispatch: { state: "known", automaticOrderCount: 1 } });
    expect(tasks.items).toMatchObject([{ processingAction: "send_batch", group: "shipping_deadline", urgent: true, target: { id: batch }, products: [{ productId: data.productIds[0] }] }]);
  });
  it("양식 필수 칸과 공급처 품목명을 세고 홈은 확인 완료다", async () => {
    const o = await pg.owner("보관 옵션 필수 칸"), data = await seedReadProvider(pg, o, 2), { batch, supplier } = await seedTodayDispatch(pg, o, data);
    const lines = await linesOf(batch);
    await write(o, async () => {
      const specs = columns(); specs[3] = { ...specs[3]!, binding: "recipient_name" };
      const version = await publish(pg.setup, supplier, undefined, specs);
      for (const [index, position] of [1, 4].entries()) {
        const item = lines[index]!.order_item_id;
        const exclusion = (await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at) VALUES($1,$2,$3,'양식 필수 칸 비어 있음',clock_timestamp()) RETURNING id", [o.sellerId, batch, item])).rows[0].id;
        const id = await exception(o, "template_required_missing", "order_item", item, "발주", { item, due: "clock_timestamp()+interval '1 hour'" });
        await pg.setup.query("INSERT INTO po_exclusion_template_columns(seller_id,exclusion_id,batch_id,supplier_id,template_version_id,exception_id,column_position) VALUES($1,$2,$3,$4,$5,$6,$7)", [o.sellerId, exclusion, batch, supplier, version, id, position]);
      }
    });
    await retire(data.optionIds);
    const { summary, tasks } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "complete", remainingTodos: { value: 2 } });
    expect(new Map(tasks.items.map(task => [task.processingAction, task.target.id]))).toEqual(new Map([["supplier_item_name_missing", lines[0]!.sale_option_id], ["template_input", lines[1]!.order_item_id]]));
  });
});

describe("옵션 보관과 매칭 할 일", () => {
  it.each([false, true])("품목명 예외와 근거 없는 매칭 필요가 겹치면 부분 확인이다 (옵션 보관: %s)", async archived => {
    const o = await pg.owner(`매칭 예외 없는 품목명 ${archived}`), data = await seedReadProvider(pg, o);
    const { batch, supplier } = await seedTodayDispatch(pg, o, data);
    const [line] = await linesOf(batch);
    await write(o, async () => {
      const version = await publish(pg.setup, supplier);
      const exclusion = (await pg.setup.query("INSERT INTO po_exclusions(seller_id,batch_id,order_item_id,reason,checked_at) VALUES($1,$2,$3,'양식 필수 칸 비어 있음',clock_timestamp()) RETURNING id", [o.sellerId, batch, line!.order_item_id])).rows[0].id;
      const id = await exception(o, "template_required_missing", "order_item", line!.order_item_id, "발주", { item: line!.order_item_id, due: "clock_timestamp()+interval '1 hour'" });
      await pg.setup.query("INSERT INTO po_exclusion_template_columns(seller_id,exclusion_id,batch_id,supplier_id,template_version_id,exception_id,column_position) VALUES($1,$2,$3,$4,$5,$6,1)", [o.sellerId, exclusion, batch, supplier, version, id]);
      await move(o, line!.fulfillment_id, "TRN-ORD-02");
    });
    if (archived) await retire(data.optionIds);
    const { summary } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "partial", taskCheckState: "failed", remainingTodos: { value: null } });
  });

  it.each([
    { state: "연결됨", badge: "missing_supplier" },
    { state: "재확인필요", badge: "connection_check" },
  ])("주문이 걸린 보관 옵션의 $state 줄을 그 상품에 붙인다", async ({ state, badge }) => {
    const o = await pg.owner(`보관 옵션 매칭 ${state}`), v = homeValues(pg, o);
    const product = await v.build(async () => {
      await v.source();
      const { product, option } = await v.product("보관한 상품", { retired_at: hours(-1) }, { retired_at: hours(-1) });
      const listing = await v.listing("판매처 이름", state, option);
      const { item } = await v.order(option, "매칭필요", { item: { listing_id: listing } });
      if (state === "연결됨") {
        const id = await v.exception("order_item", item, "발주", null, false);
        await v.put("exception_targets", { exception_id: id, order_item_id: item });
      }
      return product;
    });
    const { summary, tasks, rows } = await home(o);
    const products = await get<S["ProductPage"]>(`/products?homeFilter=remaining_todos&homeSnapshot=${summary.snapshot}`, o);
    expect(summary).toMatchObject({ taskCoverage: "complete", remainingTodos: { value: 1 } });
    expect(tasks.items).toMatchObject([{ processingAction: "mapping", badgeKind: badge, relation: "product", products: [{ productId: product }] }]);
    expect(rows.items).toMatchObject([{ kind: "product", representativeProductId: product }]);
    expect(products.items.map(item => item.id)).toEqual([product]);
  });

  it("상품과 옵션을 보관했고 주문이 없는 재확인은 세지 않는다", async () => {
    const o = await pg.owner("보관 재확인 무주문"), v = homeValues(pg, o);
    await v.build(async () => {
      await v.source();
      const { option } = await v.product("보관한 상품", { retired_at: hours(-1) }, { retired_at: hours(-1) });
      const listing = await v.listing("판매처 이름", "재확인필요", option);
      await v.exception("listing", listing, "발주", null, false);
    });
    const { summary, tasks, rows } = await home(o);
    expect(summary).toMatchObject({ taskCoverage: "complete", remainingTodos: { value: 0 } });
    expect(tasks.items).toEqual([]);
    expect(rows.items).toEqual([]);
  });
});

it.each([
  { mixed: true, coverage: "partial", total: null },
  { mixed: false, coverage: "complete", total: 0 },
])("경로 미확인 발주는 요약에만 표시 (보낼 발주 상품 목록: $coverage)", async ({ mixed, coverage, total }) => {
  const o = await pg.owner(`경로 미확인 발주 ${mixed}`), v = homeValues(pg, o);
  const batch = await v.build(async () => {
    await v.source();
    const { option } = await v.product("상품을 아는 주문");
    const supplier = await v.supplier("경로 미확인 공급처");
    const orders = [await v.order(option, "발주대기")];
    if (mixed) orders.push(await v.order(null, "발주대기"));
    return v.batch(supplier, orders, hours(-25), "차수열림", { channel_snapshot: "unknown_legacy" });
  });
  const { summary } = await home(o);
  const dispatches = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${summary.snapshot}`, o);
  expect(dispatches.items).toMatchObject([{ id: batch, group: "unknown_route", includedOrderCount: mixed ? 2 : 1 }]);
  const products = await get<S["ProductPage"]>(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}`, o);
  expect(products.items).toEqual([]);
  expect(products.homeSelection).toMatchObject({ coverage, total: { value: total } });
});

describe("옵션이 없는 주문의 클레임", () => {
  it.each([{ name: "남은 할 일", urgent: false }, { name: "먼저 확인할 일", urgent: true }])("$name: 판매처의 이름으로 할 일과 줄이 하나 생기고 나머지 줄과 보낼 발주는 그대로이며, 해소되면 없어진다", async ({ name, urgent }) => {
    const o = await pg.owner(`옵션 없는 클레임 ${name}`), data = await seedReadProvider(pg, o, 3), { batch } = await seedTodayDispatch(pg, o, data);
    const lines = await linesOf(batch), order = randomUUID(), item = randomUUID(), run = randomUUID();
    await write(o, async () => {
      await claim(o, data.sourceId, lines[0]!.order_item_id);
      await exception(o, "template_required_missing", "order_item", lines[1]!.order_item_id, "발주", { item: lines[1]!.order_item_id });
      const listing = (await pg.setup.query("INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,mapping_state) VALUES($1,$2,'claim-unlinked','claim-unlinked','비밀 판매 이름','','발견됨') RETURNING id", [o.sellerId, data.sourceId])).rows[0].id;
      await pg.setup.query("INSERT INTO orders(id,seller_id,sales_source_id,external_order_id,origin,ordered_at) VALUES($1::uuid,$2,$3,$1::text,'manual',clock_timestamp())", [order, o.sellerId, data.sourceId]);
      await pg.setup.query("INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,listing_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at) VALUES($1::uuid,$2,$3,$4,$1::text,$5,1,'listing','비밀 판매 이름','','합성','SALE',clock_timestamp())", [item, o.sellerId, order, data.sourceId, listing]);
      await pg.setup.query("INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,option_snapshot,components_snapshot,state) VALUES($1,$2,$3,'primary','{}','[]','신규')", [run, o.sellerId, item]);
      await move(o, run, "TRN-ORD-02");
    });
    const comparable = (value: Awaited<ReturnType<typeof home>>) => ({
      tasks: value.tasks.items.map(({ detail, ...task }) => ({ ...task, id: null, detail: task.processingAction === "mapping" ? null : detail?.nextDispatch ? { ...detail, nextDispatch: { ...detail.nextDispatch, asOf: null } } : detail })).sort((a, b) => a.processingAction.localeCompare(b.processingAction)),
      rows: value.rows.items.map(row => ({ ...row, id: null, taskId: null })),
      pending: { ...value.summary.pendingDispatch, asOf: null },
    });
    const before = await home(o);
    expect(before.summary.taskCoverage).toBe("complete");
    expect(before.tasks.items.map(task => task.processingAction).sort()).toEqual(["claim_confirmation", "mapping", "send_batch", "template_input"]);
    const made = await write(o, () => claim(o, data.sourceId, item, urgent));
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    let during: Awaited<ReturnType<typeof home>>;
    try { during = await home(o);
      // 할 일은 모두 가른다. 보내지 않은 주문에 오늘 온 반품·교환은 T277-242가 확인한 날을 저장할 때까지 빠진 주문의 수를 모르게 한다.
      expect(warnings.mock.calls.filter(([line]) => !String(line).includes("home_excluded_orders_unknown"))).toEqual([]); } finally { warnings.mockRestore(); }
    const known = (value: number | null) => ({ state: "known", value }), one = (on: boolean) => on ? 1 : 0;
    expect(during.summary).toMatchObject({ taskCoverage: "complete", dispatchCoverage: "complete", urgent: known(before.summary.urgent.value! + one(urgent)), remainingTodos: known(before.summary.remainingTodos.value! + one(!urgent)),
      pendingDispatch: { state: "known", pendingBatchCount: 1, pendingOrderCount: 3 } });
    // 상품과 연결되지 않은 주문이라 공급처를 말하지 않는다. 옵션이 없는 판매라 옵션은 빈 글이다.
    const added = during.tasks.items.filter(task => task.relation === "unlinked_claim"), row = during.rows.items.filter(value => value.kind === "unlinked_claim");
    const listing = { salesSourceId: data.sourceId, productName: "비밀 판매 이름", optionName: "", listingIdentity: { kind: "external_product_id", externalProductId: "claim-unlinked", productNameRaw: null, optionText: "" } };
    expect(added).toMatchObject([{ processingAction: "claim_confirmation", group: "stock_claim", target: { kind: "claim", id: made.id }, urgent, products: [], listing, claim: { type: "return" }, detail: { claimState: "접수감지", claimId: made.id } }]);
    expect(added[0]!.detail).not.toHaveProperty("supplier");
    expect(row).toMatchObject([{ group: "stock_claim", displayName: "비밀 판매 이름", optionName: "", listing, productCount: 0, taskCount: 1, urgent }]);
    for (const field of ["taskId", "target", "processingAction"]) expect(row[0]).not.toHaveProperty(field);
    const without = { ...during, tasks: { ...during.tasks, items: during.tasks.items.filter(task => !added.includes(task)) }, rows: { ...during.rows, items: during.rows.items.filter(value => !row.includes(value)) } };
    expect(comparable(without)).toEqual(comparable(before));
    // 반품이 들어온 주문은 연결해도 발주되지 않으므로 연결 필요가 기다리는 주문에서 빠진다(R376).
    const waiting = (value: typeof before) => value.tasks.items.find(task => task.processingAction === "mapping")!.detail!.waitingOrderCount;
    expect([waiting(before), waiting(during)]).toEqual([1, 0]);
    await write(o, async () => { await move(o, made.exception, "TRN-EXC-01"); await move(o, made.exception, "TRN-EXC-02", ",resolved_at=clock_timestamp()"); });
    const after = await home(o);
    expect(after.summary).toMatchObject({ taskCoverage: "complete", taskCheckState: "complete", urgent: { state: "known", value: before.summary.urgent.value }, remainingTodos: { state: "known", value: before.summary.remainingTodos.value } });
    expect(comparable(after)).toEqual(comparable(before));
  });
});
