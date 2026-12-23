import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";

let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let owner: Awaited<ReturnType<Awaited<ReturnType<typeof fixture>>["owner"]>>;
let data: Awaited<ReturnType<typeof seedReadProvider>>, sent: Awaited<ReturnType<typeof seedTodayDispatch>>, pending: Awaited<ReturnType<typeof seedTodayDispatch>>;
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const validator = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(validator);
validator.addSchema({ ...api, $id: "https://sellerorder.invalid/dispatch-http", $schema: "https://json-schema.org/draft/2020-12/schema" });
function checkSchema(name: string, value: unknown) {
  const validate = validator.compile({ $ref: `https://sellerorder.invalid/dispatch-http#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(true);
}

async function markDelivered(batch: string, seller = owner) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller.sellerId, seller.userId]);
    const at: Date = (await pg.setup.query("SELECT date_trunc('milliseconds',transaction_timestamp()) AS at")).rows[0].at;
    await pg.setup.query("UPDATE purchase_orders SET scheduled_at=(date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')+interval '1 day' - interval '1 millisecond', frozen_at=$2 WHERE id=$1", [batch, at]);
    for (const [transition, from, to] of [["TRN-PO-01", "차수열림", "전송전확인"], ["TRN-PO-03", "전송전확인", "전송중"], ["TRN-PO-06", "전송중", "전달됨"]]) {
      const row = (await pg.setup.query("UPDATE purchase_orders SET state=$1,version=version+1 WHERE id=$2 RETURNING version", [to, batch])).rows[0];
      const event = (await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,$3,$4,$5,$6,'system',$7,'합성',$8) RETURNING id", [seller.sellerId, batch, transition, from, to, row.version, at, randomUUID()])).rows[0].id;
      if (to === "전달됨") {
        const attempt = (await pg.setup.query("INSERT INTO delivery_attempts(seller_id,batch_id,channel,provider_app_ref,provider_event_id,confirmation_kind,confirmed_at) VALUES($1,$2,'manual','합성',$3,'seller_mark',$4) RETURNING id", [seller.sellerId, batch, randomUUID(), at])).rows[0].id;
        await pg.setup.query("UPDATE purchase_orders SET delivered_at=$2,delivery_evidence_event_id=$3,delivery_attempt_id=$4 WHERE id=$1", [batch, at, event, attempt]);
      }
    }
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}
async function markReview(seller: typeof owner, batch: string, mode: string, channel: string) {
  await pg.setup.query("BEGIN");
  try {
    await pg.setup.query("SET LOCAL ROLE sellerorder_owner");
    await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [seller.sellerId, seller.userId]);
    const at: Date = (await pg.setup.query("SELECT date_trunc('milliseconds',transaction_timestamp()) AS at")).rows[0].at;
    await pg.setup.query("UPDATE purchase_orders SET mode_snapshot=$2,channel_snapshot=$3 WHERE id=$1", [batch, mode, channel]);
    for (const [transition, from, to] of [["TRN-PO-01", "차수열림", "전송전확인"], ["TRN-PO-02", "전송전확인", "검토대기"]]) {
      const row = (await pg.setup.query("UPDATE purchase_orders SET state=$1,version=version+1 WHERE id=$2 RETURNING version", [to, batch])).rows[0];
      await pg.setup.query("INSERT INTO state_events(seller_id,domain,batch_id,transition_id,from_state,to_state,aggregate_version,actor_type,occurred_at,policy_revision,correlation_id) VALUES($1,'batch',$2,$3,$4,$5,$6,'system',$7,'합성',$8)", [seller.sellerId, batch, transition, from, to, row.version, at, randomUUID()]);
    }
    await pg.setup.query("COMMIT");
  } catch (error) { await pg.setup.query("ROLLBACK"); throw error; }
}

beforeAll(async () => {
  pg = await fixture(); owner = await pg.owner("오늘 발주 시험 판매자"); data = await seedReadProvider(pg, owner, 105);
  sent = await seedTodayDispatch(pg, owner, data); await markDelivered(sent.batch);
  pending = await seedTodayDispatch(pg, owner, { ...data, optionIds: data.optionIds.slice(0, 2) });
  await pg.setup.query("UPDATE products SET name='가 같은 이름' WHERE id=ANY($1::uuid[])", [data.productIds.slice(0, 2)]);
  await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds[0]]);
  http = await readProviderHttp(pg);
});
afterAll(async () => { await http?.close(); await pg?.close(); });
async function get<T>(path: string, token = owner.token): Promise<T> {
  const response = await http.get(path, token); expect(response.status, await response.clone().text()).toBe(200); return response.json();
}

describe("T277-122 실제 HTTP와 격리 PostgreSQL 오늘 발주", () => {
  it("보관 상품 포함 전체를 보낼 우선·이름·ID 순으로 자르고 차수별 건수를 합한다", async () => {
    const summary = await get<S["HomeSummary"]>("/home/summary");
    expect(summary.todayDispatch).toMatchObject({ state: "known", total: 107, toSend: 2, sent: 105 });
    const path = `/products?homeFilter=today_dispatch&dispatchOrder=priority&homeSnapshot=${summary.snapshot}&limit=2`;
    const pages: S["ProductPage"][] = []; let cursor: string | null = null;
    do {
      const page: S["ProductPage"] = await get<S["ProductPage"]>(`${path}${cursor ? `&cursor=${cursor}` : ""}`);
      pages.push(page); cursor = page.nextCursor;
      if (pages.length === 1) await pg.setup.query("UPDATE products SET name='가 바뀐 이름' WHERE id=$1", [data.productIds[20]]);
    } while (cursor);
    const rows = pages.flatMap(page => page.items);
    pages.forEach(page => checkSchema("ProductPage", page));
    expect(rows).toHaveLength(105); expect(new Set(rows.map(row => row.id)).size).toBe(105);
    expect(rows.slice(0, 2).map(row => row.id)).toEqual([...data.productIds.slice(0, 2)].sort());
    expect(rows.find(row => row.id === data.productIds[20])!.name).toBe("가 합성 상품 020");
    expect(rows.find(row => row.id === data.productIds[0])!.homeDispatch!.counts).toMatchObject({ total: 2, toSend: 1, sent: 1 });
    expect(rows.slice(2).every(row => row.homeDispatch!.counts.toSend === 0 && row.homeDispatch!.counts.sent === 1)).toBe(true);
    expect(rows.every(row => row.homeDispatch!.salesAmount === null)).toBe(true);
    expect(rows.reduce((sum, row) => sum + row.homeDispatch!.counts.total!, 0)).toBe(summary.todayDispatch.total);
    expect(pages.every(page => page.homeSelection!.total.value === 105)).toBe(true);
    const searched = await get<S["ProductPage"]>(`/products?homeFilter=today_dispatch&dispatchOrder=priority&homeSnapshot=${summary.snapshot}&q=같은`);
    expect(searched.items.map(row => row.id)).toEqual([...data.productIds.slice(0, 2)].sort());
    expect(searched.homeSelection!.total.value).toBe(2);
    const normal = await get<S["ProductPage"]>("/products?limit=100");
    expect(normal.items.some(row => row.id === data.productIds[0])).toBe(false);
    expect((await http.get(`${path}&sort=registered`, owner.token)).status).toBe(400);
    expect((await http.get(`${path}&salesChannel=합성`, owner.token)).status).toBe(400);
    expect((await http.get(`/products?homeFilter=today_dispatch&homeSnapshot=${summary.snapshot}&cursor=${pages[0]!.nextCursor}&limit=2`, owner.token)).status).toBe(400);
    const other = await pg.owner("격리 판매자");
    expect((await http.get(path, other.token)).status).toBe(400);
  });
  it("차수의 공급처·건수와 예정 및 실제 보낸 시각을 구별한다", async () => {
    const response = await get<S["HomeDispatchPage"]>("/home/dispatches?limit=100");
    checkSchema("HomeDispatchPage", response);
    const done = response.items.find(row => row.batch.id === sent.batch)!;
    const todo = response.items.find(row => row.batch.id === pending.batch)!;
    expect(done).toMatchObject({ deliveryState: "sent", includedOrderCount: 105, batch: { supplierId: sent.supplier, supplierName: "합성 공급처" } });
    expect(todo).toMatchObject({ deliveryState: "to_send", includedOrderCount: 2, batch: { supplierId: pending.supplier, deliveredAt: null } });
    expect(Date.parse(done.batch.deliveredAt!)).toBeLessThan(Date.parse(done.batch.scheduledAt));
  });
  it("공급처 설정이 바뀌어도 차수에 저장된 review·automatic·그 밖의 값으로 읽는다", async () => {
    const isolated = await pg.owner("전송 방식 시험 판매자"), one = await seedReadProvider(pg, isolated);
    const review = await seedTodayDispatch(pg, isolated, one), automatic = await seedTodayDispatch(pg, isolated, one), unknown = await seedTodayDispatch(pg, isolated, one);
    await pg.setup.query("UPDATE purchase_orders SET mode_snapshot='review' WHERE id=$1", [review.batch]);
    await pg.setup.query("UPDATE purchase_orders SET mode_snapshot='automatic' WHERE id=$1", [automatic.batch]);
    const before = await get<S["HomeDispatchPage"]>("/home/dispatches?limit=1", isolated.token);
    const second = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${before.snapshot}&cursor=${before.nextCursor}&limit=1`, isolated.token);
    const third = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${before.snapshot}&cursor=${second.nextCursor}&limit=1`, isolated.token);
    const modes = (page: S["HomeDispatchPage"]) => Object.fromEntries(page.items.map(row => [row.batch.id, row.sendMode]));
    expect({ ...modes(before), ...modes(second), ...modes(third) }).toEqual({ [review.batch]: "review", [automatic.batch]: "automatic", [unknown.batch]: "unknown" });
    const summary = await get<S["HomeSummary"]>(`/home/summary?homeSnapshot=${before.snapshot}`, isolated.token);
    expect(summary.reviewSendOrderCount).toMatchObject({ state: "known", value: 0 });
    expect(summary.unknownSendOrderCount).toMatchObject({ state: "known", value: 1 });
    for (const page of [before, second, third]) {
      expect(page.reviewSendOrderCount).toEqual(summary.reviewSendOrderCount);
      expect(page.unknownSendOrderCount).toEqual(summary.unknownSendOrderCount);
      expect(page.items[0]!.deliveryMethod).toBe("manual_file");
    }
    await pg.setup.query("UPDATE suppliers SET send_mode='automatic' WHERE id=ANY($1::uuid[])", [[review.supplier, automatic.supplier, unknown.supplier]]);
    const after = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${before.snapshot}&limit=1`, isolated.token);
    const afterSecond = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${before.snapshot}&cursor=${after.nextCursor}&limit=1`, isolated.token);
    const afterThird = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${before.snapshot}&cursor=${afterSecond.nextCursor}&limit=1`, isolated.token);
    expect([modes(after), modes(afterSecond), modes(afterThird)]).toEqual([modes(before), modes(second), modes(third)]);
    [after, afterSecond, afterThird].forEach(page => checkSchema("HomeDispatchPage", page));
  });
  it("검토 14·자동 6과 직접 파일·미확인·자체 출고를 전체 snapshot에서 구분한다", async () => {
    const seller = await pg.owner("버튼 집계 판매자"), products = await seedReadProvider(pg, seller, 20);
    const seed = (start: number, end: number) => seedTodayDispatch(pg, seller, { ...products, optionIds: products.optionIds.slice(start, end) });
    const first = await seed(0, 7), second = await seed(7, 14), automatic = await seed(14, 20);
    await markReview(seller, first.batch, "review", "trade_link");
    await markReview(seller, second.batch, "review", "trade_link");
    await markReview(seller, automatic.batch, "automatic", "trade_link");
    const initial = await get<S["HomeSummary"]>("/home/summary", seller.token);
    expect(initial.todayDispatch).toMatchObject({ total: 20, toSend: 20, sent: 0 });
    expect(initial.reviewSendOrderCount).toMatchObject({ state: "known", value: 14 });
    const walk = async (snapshot: string, expected: number, unknown: number) => {
      let cursor: string | null = null; const rows: S["HomeDispatchRow"][] = [];
      do {
        const page: S["HomeDispatchPage"] = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${snapshot}&limit=1${cursor ? `&cursor=${cursor}` : ""}`, seller.token);
        checkSchema("HomeDispatchPage", page);
        expect(page.reviewSendOrderCount!.value).toBe(expected); expect(page.unknownSendOrderCount!.value).toBe(unknown); rows.push(...page.items); cursor = page.nextCursor;
      } while (cursor);
      return rows;
    };
    const initialRows = await walk(initial.snapshot, 14, 0);
    expect(initialRows).toHaveLength(3); expect(initialRows.every(row => row.deliveryMethod === "system" && row.batch.channel === "trade_link")).toBe(true);
    const file = await seed(0, 1); await markReview(seller, file.batch, "review", "manual");
    const current = await get<S["HomeSummary"]>("/home/summary", seller.token);
    expect(current.todayDispatch.total).toBe(21); expect(current.reviewSendOrderCount).toMatchObject({ state: "known", value: 14 });
    const withFile = await walk(current.snapshot, 14, 0);
    expect(withFile.find(row => row.batch.id === file.batch)).toMatchObject({ deliveryMethod: "manual_file", batch: { channel: "manual" } });
    expect(await walk(initial.snapshot, 14, 0)).toHaveLength(3);
    const legacy = await seed(0, 1); await markReview(seller, legacy.batch, "review", "portal");
    const uncertain = await get<S["HomeSummary"]>("/home/summary", seller.token);
    expect(uncertain.reviewSendOrderCount).toMatchObject({ state: "known", value: 14 });
    expect(uncertain.unknownSendOrderCount).toMatchObject({ state: "known", value: 1 });
    expect(uncertain.todayDispatch).toMatchObject({ total: 22, toSend: 22 });
    const withLegacy = await walk(uncertain.snapshot, 14, 1);
    expect(withLegacy.find(row => row.batch.id === legacy.batch)).toMatchObject({ deliveryMethod: "unknown", batch: { channel: "unknown" } });
    for (const channel of ["portal_notification", "email_file", "supplier_platform", "kakao_link", "kakao_excel"]) {
      await pg.setup.query("UPDATE purchase_orders SET channel_snapshot=$2 WHERE id=$1", [legacy.batch, channel]);
      const sameSnapshot = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${uncertain.snapshot}&limit=100`, seller.token);
      expect(sameSnapshot.items.find(row => row.batch.id === legacy.batch)).toMatchObject({ deliveryMethod: "unknown", batch: { channel } });
      checkSchema("HomeDispatchPage", sameSnapshot);
    }
    // The current schema permits this mutation before freeze; R215 explicitly keeps
    // this limitation visible until the follow-up switches to a frozen read field.
    await pg.setup.query("UPDATE purchase_orders SET channel_snapshot='manual' WHERE id=$1", [legacy.batch]);
    const changed = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${uncertain.snapshot}&limit=100`, seller.token);
    expect(changed.reviewSendOrderCount).toMatchObject({ state: "known", value: 14 });
    expect(changed.unknownSendOrderCount).toMatchObject({ state: "known", value: 0 });
    await pg.setup.query("UPDATE purchase_orders SET channel_snapshot='portal' WHERE id=$1", [legacy.batch]);
    const self = await seed(0, 1); await markReview(seller, self.batch, "review", "self");
    const selfSummary = await get<S["HomeSummary"]>("/home/summary", seller.token);
    expect(selfSummary.todayDispatch).toMatchObject({ total: 22, toSend: 22, sent: 0 });
    expect(selfSummary.reviewSendOrderCount).toMatchObject({ state: "known", value: 14 });
    expect(selfSummary.unknownSendOrderCount).toMatchObject({ state: "known", value: 1 });
    const selfRows = await walk(selfSummary.snapshot, 14, 1);
    expect(selfRows.some(row => row.batch.id === self.batch)).toBe(false);
    const list = await get<S["ProductPage"]>(`/products?homeFilter=today_dispatch&dispatchOrder=priority&homeSnapshot=${selfSummary.snapshot}&limit=100`, seller.token);
    expect(list.items.reduce((sum, row) => sum + row.homeDispatch!.counts.total!, 0)).toBe(22);
    expect(list.items.find(row => row.id === products.productIds[0])!.homeDispatch!.counts.total).toBe(3);
    const selfOnlySeller = await pg.owner("자체 출고만 있는 판매자"), selfOnlyProducts = await seedReadProvider(pg, selfOnlySeller);
    const selfOnly = await seedTodayDispatch(pg, selfOnlySeller, selfOnlyProducts);
    await markReview(selfOnlySeller, selfOnly.batch, "review", "self");
    const selfSent = await seedTodayDispatch(pg, selfOnlySeller, selfOnlyProducts);
    await pg.setup.query("UPDATE purchase_orders SET channel_snapshot='self' WHERE id=$1", [selfSent.batch]);
    await markDelivered(selfSent.batch, selfOnlySeller);
    const selfOnlySummary = await get<S["HomeSummary"]>("/home/summary", selfOnlySeller.token);
    expect(selfOnlySummary.todayDispatch).toMatchObject({ total: 0, toSend: 0, sent: 0 });
    expect(selfOnlySummary.reviewSendOrderCount!.value).toBe(0); expect(selfOnlySummary.unknownSendOrderCount!.value).toBe(0);
    const selfOnlyPage = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${selfOnlySummary.snapshot}`, selfOnlySeller.token);
    expect(selfOnlyPage.items).toEqual([]);
    const selfOnlyList = await get<S["ProductPage"]>(`/products?homeFilter=today_dispatch&dispatchOrder=priority&homeSnapshot=${selfOnlySummary.snapshot}`, selfOnlySeller.token);
    expect(selfOnlyList.items).toEqual([]); expect(selfOnlyList.homeSelection!.total.value).toBe(0);
  });
  it("포함 주문의 옵션이 없으면 전체 건수는 유지하고 상품 모집단을 부분 확인으로 낮춘다", async () => {
    const isolated = await pg.owner("연결 누락 시험 판매자"), one = await seedReadProvider(pg, isolated, 2);
    const batch = await seedTodayDispatch(pg, isolated, one);
    const orderItem = (await pg.setup.query("SELECT l.order_item_id FROM po_lines l JOIN order_items i ON i.id=l.order_item_id WHERE l.batch_id=$1 AND i.sale_option_id=$2", [batch.batch, one.optionIds[0]])).rows[0].order_item_id;
    await pg.setup.query("UPDATE order_items SET sale_option_id=NULL WHERE id=$1", [orderItem]);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const summary = await get<S["HomeSummary"]>("/home/summary", isolated.token);
      const list = await get<S["ProductPage"]>(`/products?homeFilter=today_dispatch&dispatchOrder=priority&homeSnapshot=${summary.snapshot}`, isolated.token);
      expect(summary.todayDispatch).toMatchObject({ state: "known", total: 2, toSend: 2, sent: 0 });
      expect(list.items.map(row => row.id)).toEqual([one.productIds[1]]); expect(list.homeSelection).toMatchObject({ coverage: "partial", total: { state: "uncollected", value: null } });
      checkSchema("ProductPage", list);
      expect(log.mock.calls.some(([value]) => String(value).includes("home_dispatch_missing_product") && String(value).includes(orderItem))).toBe(true);
    } finally { log.mockRestore(); }
  });
  it("KST 날짜 경계에서 앞날과 다음날을 빼고 빈 결과를 확인한다", async () => {
    const isolated = await pg.owner("날짜 경계 판매자"), one = await seedReadProvider(pg, isolated);
    const previous = await seedTodayDispatch(pg, isolated, one), today = await seedTodayDispatch(pg, isolated, one), next = await seedTodayDispatch(pg, isolated, one);
    for (const [batch, interval] of [[previous.batch, "-1 millisecond"], [today.batch, "0 milliseconds"], [next.batch, "1 day"]]) {
      await pg.setup.query("UPDATE purchase_orders SET scheduled_at=(date_trunc('day',transaction_timestamp() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul')+$2::interval WHERE id=$1", [batch, interval]);
    }
    const summary = await get<S["HomeSummary"]>("/home/summary", isolated.token);
    expect(summary.todayDispatch).toMatchObject({ state: "known", total: 1, toSend: 1, sent: 0 });
    const batches = await get<S["HomeDispatchPage"]>(`/home/dispatches?homeSnapshot=${summary.snapshot}`, isolated.token);
    expect(batches.items.map(row => row.batch.id)).toEqual([today.batch]);
    const empty = await pg.owner("빈 오늘 발주 판매자"); await seedReadProvider(pg, empty);
    const page = await get<S["ProductPage"]>("/products?homeFilter=today_dispatch&dispatchOrder=priority", empty.token);
    expect(page.items).toEqual([]); expect(page.homeSelection!.total.value).toBe(0); expect(page.hasMore).toBe(false);
    const emptySummary = await get<S["HomeSummary"]>("/home/summary", empty.token);
    expect(emptySummary.reviewSendOrderCount).toMatchObject({ state: "known", value: 0 });
  });
});
