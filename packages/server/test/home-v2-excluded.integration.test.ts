import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { homeBusinessDay, homeValues, type HomeDates } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { HomeReadRepository, type HomeFacts } from "../src/read-home.ts";
import { ReadProvider } from "../src/read-provider.ts";
import { ReadSourceRepository } from "../src/read-source.ts";
import { ReadSnapshotRepository } from "../src/read-snapshot.ts";
import type { TenantContext } from "../src/transaction.ts";
import type { S } from "../src/read-model.ts";
import { sql } from "kysely";

// T277-228 (다). 이번 발주에서 빠진 주문과 다음 발주. 저장한 실제 스냅샷을 HTTP로 읽어 계약과 값을 함께 본다.
type Http = Awaited<ReturnType<typeof readProviderHttp>>;
type Values = ReturnType<typeof homeValues>;
type Owner = Awaited<ReturnType<typeof pg.owner>>;
type Page = S["HomeDispatchPage"];
type Order = { item: string; run: string };
type More = { item?: Record<string, unknown>; run?: Record<string, unknown> };
let pg: Awaited<ReturnType<typeof fixture>>, http: Http;
let startDay: Awaited<ReturnType<typeof homeBusinessDay>>;
let hours: HomeDates["hours"], kstAt: HomeDates["kstAt"];
beforeAll(async () => { pg = await fixture(); startDay = await homeBusinessDay(pg); http = await readProviderHttp(pg); });
beforeEach(async () => { ({ hours, kstAt } = await startDay()); });
afterAll(async () => { await http?.close(); await pg?.close(); });

async function get<T>(schema: string, path: string, token: string, client = http): Promise<T> {
  const response = await client.get(path, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect([...schemaErrors(schema, body), ...webErrors(schema, body)], path).toEqual([]);
  return body as T;
}
async function read(label: string, build: (v: Values, owner: Owner) => Promise<void>) {
  const o = await pg.owner(label), v = homeValues(pg, o, hours);
  await v.build(async () => { await v.source(); await build(v, o); });
  return { o, v, ...await again(o) };
}
async function again(o: Owner) {
  const summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token), page = await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${summary.snapshot}`, o.token);
  const tasks: S["HomeTask"][] = []; let cursor: string | null = null;
  do {
    const next: S["HomeTaskPage"] = await get("HomeTaskPage", `/home/tasks?homeSnapshot=${summary.snapshot}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, o.token);
    tasks.push(...next.items); cursor = next.nextCursor;
  } while (cursor);
  const excluded = page.excludedOrders!, rows = excluded.items ?? [];
  // 계약이 스키마로 견주지 못하는 불변식(API.md §21): 합이 맞고, 할 일은 같은 스냅샷의 목록에 있다.
  if (excluded.state === "known") expect(rows.reduce((sum, row) => sum + row.orderCount, excluded.omittedOrderCount!)).toBe(excluded.orderCount);
  for (const row of rows) if (row.taskId) expect(tasks.map(task => task.id)).toContain(row.taskId);
  return { summary, page, tasks, excluded, rows, reasons: Object.fromEntries(rows.map(row => [row.displayName, row.reason])), row: (name: string) => rows.find(row => row.displayName === name),
    task: (name: string) => tasks.find(task => task.id === rows.find(row => row.displayName === name)?.taskId) };
}
const stored = async (snapshot: string) => (await pg.setup.query("SELECT e.*,r.excluded_order_count,r.as_of FROM read_snapshot_tokens k JOIN read_snapshots r ON r.id=k.snapshot_id LEFT JOIN read_snapshot_excluded_orders e ON e.snapshot_id=r.id WHERE k.id=$1", [snapshot])).rows;

/** 발주에서 뺀다. 줄을 끝내고 까닭을 남긴다. */
async function exclude(v: Values, batch: string, order: Order, reason: string, at = hours(-20), more: object = {}) {
  await pg.setup.query("UPDATE po_lines SET ended_at=$3 WHERE batch_id=$1 AND order_item_id=$2", [batch, order.item, at]);
  await pg.setup.query("DELETE FROM po_assignments WHERE batch_id=$1 AND order_item_id=$2", [batch, order.item]);
  const line = (await pg.setup.query("SELECT id FROM po_lines WHERE batch_id=$1 AND order_item_id=$2", [batch, order.item])).rows[0]?.id
    ?? await v.put("po_lines", { batch_id: batch, fulfillment_id: order.run, order_item_id: order.item, product_snapshot: "합성", option_snapshot: "기본", sku_snapshot: "[]", quantity: 1, supplier_id: (await pg.setup.query("SELECT supplier_id FROM purchase_orders WHERE id=$1", [batch])).rows[0].supplier_id, created_at: hours(-45), ended_at: at });
  return v.put("po_exclusions", { batch_id: batch, order_item_id: order.item, line_id: line, reason, checked_at: at, created_at: at, ...more });
}
const sent = () => ({ delivered_at: hours(-19), delivery_evidence_event_id: randomUUID(), delivery_attempt_id: randomUUID(), frozen_at: hours(-20) });
let slot = 0;
/** 한 공급처의 발주 시각은 겹치지 않는다. */
const onDay = (day: number) => new Date(kstAt(day, 1).getTime() + slot++ * 60_000);
const side = { line: "none", color_argb: null }, cell = { font: { name: "합성", size_pt: 11, bold: false, italic: false, strike: false, underline: "none", color_argb: null }, fill: { pattern: "none", foreground_argb: null, background_argb: null },
  border: { left: side, right: side, top: side, bottom: side }, alignment: { horizontal: "general", vertical: "center", wrap_text: false, shrink_to_fit: false, justify_last_line: false, indent: 0, text_rotation: 0, reading_order: 0 } };
let revision = 0;
const templateOf = (v: Values, supplier: string, headers: string[], bindings: string[] = []) => v.put("supplier_template_versions", { supplier_id: supplier, revision: ++revision, rule_format_version: 1, layout_spec: JSON.stringify({ header_height_pt: 15, body_height_pt: 15 }), created_by_user_id: randomUUID(),
  column_specs: JSON.stringify(headers.map((header, index) => ({ position: index + 1, header, hidden: false, width_chars: 10, style: { header: cell, body: cell }, binding: bindings[index] ?? "recipient_address", required: true, constant_value: null, date_display: null }))) });
/** 양식의 그 칸들이 비어 빠진 주문. */
async function blank(v: Values, supplier: string, template: string, batch: string, order: Order, positions: number[]) {
  const exception = await v.exception("order_item", order.item, "발주", null, false, { kind: "template_required_missing", supplier_id: supplier }), exclusion = await exclude(v, batch, order, "양식 필수 칸 비어 있음");
  for (const position of positions) await v.put("po_exclusion_template_columns", { exclusion_id: exclusion, batch_id: batch, supplier_id: supplier, template_version_id: template, exception_id: exception, column_position: position });
  return exception;
}
const withSupplier = (supplier: string) => ({ default_supplier_id: supplier });
async function scheduled(v: Values, supplier: string | null, time = "10:00", weekdays = 127, more: object = {}, slotMore: object = {}) {
  const id = await v.put("product_schedules", { supplier_id: supplier, timezone: "Asia/Seoul", enabled: true, revision: 0, ...more }); await v.put("schedule_slots", { schedule_id: id, local_time: time, weekdays, ...slotMore }); return id;
}

describe("빠진 까닭", () => {
  it("지금 저장으로 정할 수 있는 까닭을 계약의 순서로 하나씩 주고, 갈 할 일을 가리킨다", async () => {
    const ids: Record<string, string> = {};
    const seen = await read("까닭마다 하나", async v => {
      const farm = ids.farm = await v.supplier("과수원"), today = await v.batch(farm, [], onDay(0)), template = await templateOf(v, farm, ["받는 분 주소", "전화", "　"], ["recipient_address", "recipient_phone", "recipient_address"]);
      const order = async (name: string, state: string, more: More = {}, product = withSupplier(farm)) => { const { option } = await v.product(name, product), made = await v.order(option, state, more); ids[name] = made.item; return made; };
      await order("판매처 취소", "이행중단", { item: { cancel_confirmed_at: hours(0) }, run: { ended_at: hours(0) } });
      const asked = await order("취소 요청", "발주보류"); await v.exception("claim", await v.claim(asked.item, "cancel", "판매처처리가능"), "클레임", hours(5), false);
      const exchange = randomUUID(), resend = await order("교환 확인", "발주보류", { run: { kind: "replacement", replacement_claim_id: exchange } });
      await v.claim(resend.item, "exchange", "재발송대기", null, null, { id: exchange, exchange_outcome: "rejected", exchange_outcome_at: hours(-2) }); await v.exception("claim", exchange, "클레임", null, false);
      const listing = await v.listing("연결 필요한 감", "발견됨"); ids["연결 필요한 감"] = (await v.order(null, "매칭필요", { item: { listing_id: listing } })).item;
      await order("공급처 없음", "발주대기", {}, {} as never);
      await blank(v, farm, template, today, await order("빈 칸", "발주대기"), [3, 1]);
      await exclude(v, today, await order("확인 실패", "발주대기", { item: { external_observed_at: hours(-21) } }), "재조회 실패");
    });
    expect(seen.excluded).toMatchObject({ state: "known", orderCount: 7, omittedOrderCount: 0 });
    expect(seen.rows.map(row => [row.reason, row.displayName, row.taskState])).toEqual([["marketplace_canceled", "판매처 취소", "none"], ["cancel_requested", "취소 요청", "available"], ["exchange_check", "교환 확인", "available"],
      ["mapping_required", "연결 필요한 감", "available"], ["missing_supplier", "공급처 없음", "uncollected"], ["template_required_empty", "빈 칸", "available"], ["recheck_failed", "확인 실패", "none"]]);
    expect(seen.row("빈 칸")!.missingColumnNames).toEqual(["받는 분 주소", "열 3"]);
    expect(seen.row("연결 필요한 감")!.productId).toBeNull(); expect(seen.rows.filter(row => row.productId === null)).toHaveLength(1);
    expect([seen.task("취소 요청")!.badgeKind, seen.task("교환 확인")!.badgeKind, seen.task("연결 필요한 감")!.badgeKind, seen.task("빈 칸")!.badgeKind]).toEqual(["cancel_block", "exchange_check", "connection_required", "order_sheet_blank"]);
    const rows = await stored(seen.summary.snapshot), of = (name: string) => rows.find(row => row.order_item_id === ids[name]);
    expect(rows[0].excluded_order_count).toBe("7"); expect(rows).toHaveLength(7);
    // 재조회 실패는 늘 그 발주와 함께 저장한다(R410). 발주서에 든 적 없는 주문은 날짜가 없다.
    expect(of("확인 실패")).toMatchObject({ batch_id: expect.any(String), scheduled_at: expect.any(Date) }); expect(of("빈 칸").batch_id).toBe(of("확인 실패").batch_id);
    for (const name of ["판매처 취소", "취소 요청", "교환 확인", "연결 필요한 감", "공급처 없음"]) expect(of(name), name).toMatchObject({ batch_id: null, scheduled_at: null });
    expect(of("판매처 취소").ended_confirmed_at).toBeInstanceOf(Date); expect(of("취소 요청").ended_confirmed_at).toBeNull();
  });
  it("SCN-EXC-11: 까닭이 둘 이상이면 앞선 것 하나로만 센다", async () => {
    const seen = await read("까닭이 둘", async v => {
      const farm = await v.supplier("과수원"), today = await v.batch(farm, [], onDay(0)), template = await templateOf(v, farm, ["주소"]);
      const cancel = async (order: Order) => { await v.exception("claim", await v.claim(order.item, "cancel", "판매처처리가능"), "클레임", hours(5), false); return order; };
      const unlinked = await v.listing("연결도 안 된 취소 요청", "발견됨"); await cancel(await v.order(null, "매칭필요", { item: { listing_id: unlinked } }));
      const make = async (name: string, state: string, product: object = withSupplier(farm), more: More = {}) => v.order((await v.product(name, product as never)).option, state, more);
      await cancel(await make("공급처도 없는 취소 요청", "발주대기", {}));
      const done = await make("취소 요청 뒤 취소 완료", "이행중단", withSupplier(farm), { item: { cancel_confirmed_at: hours(0) }, run: { ended_at: hours(0) } }); await v.claim(done.item, "cancel", "판매처처리가능");
      const exchange = randomUUID(), both = await make("취소도 있는 멈춘 재발송", "발주보류", withSupplier(farm), { run: { kind: "replacement", replacement_claim_id: exchange } });
      await v.claim(both.item, "exchange", "재발송대기", null, null, { id: exchange, exchange_outcome: "rejected", exchange_outcome_at: hours(-2) }); await cancel(both);
      const failed = async (name: string, product: object) => { const order = await make(name, "발주대기", product, { item: { external_observed_at: hours(-30) } }); await exclude(v, today, order, "재조회 실패", hours(-25)); return order; };
      await failed("공급처도 없는 확인 실패", {}); await blank(v, farm, template, await v.batch(farm, [], onDay(0)), await failed("칸도 빈 확인 실패", withSupplier(farm)), [1]);
      const moved = await v.listing("상품이 끊긴 확인 실패", "발견됨"), old = await v.order(null, "매칭필요", { item: { listing_id: moved, external_observed_at: hours(-30) } }); await exclude(v, today, old, "재조회 실패", hours(-25));
    });
    expect(seen.reasons).toEqual({ "연결도 안 된 취소 요청": "cancel_requested", "공급처도 없는 취소 요청": "cancel_requested", "취소 요청 뒤 취소 완료": "marketplace_canceled", "취소도 있는 멈춘 재발송": "cancel_requested",
      "공급처도 없는 확인 실패": "missing_supplier", "칸도 빈 확인 실패": "template_required_empty", "상품이 끊긴 확인 실패": "mapping_required" });
    expect(seen.excluded.orderCount).toBe(7);
  });
  it("상품 코드만 빠진 주문과 다시 확인할 주문은 연결 필요이고, 연결됐는데 공급처가 없으면 공급처 없음이다", async () => {
    const products: Record<string, string> = {};
    const seen = await read("연결 뒤의 까닭", async v => {
      const farm = await v.supplier("과수원"), other = await v.supplier("다른 과수원");
      const linked = async (name: string, state: string, product: object, own?: string) => { const made = await v.product(name, product as never); products[name] = made.product; const listing = await v.listing(name, state, made.option); await v.order(own ?? null, "매칭필요", { item: { listing_id: listing } }); return made; };
      await linked("상품 코드 없음", "연결됨", withSupplier(farm)); await linked("다시 확인", "재확인필요", {}); await linked("연결된 공급처 없음", "연결됨", {});
      const set = await linked("공급처가 갈린 세트", "연결됨", withSupplier(farm));
      for (const supplier of [farm, other]) await v.put("option_components", { sale_option_id: set.option, sku_id: await v.put("skus", { code: randomUUID(), name: "합성", supplier_id: supplier }), units: 1 });
      // R424: 상품과 까닭을 같은 옵션으로 정한다. 주문의 옵션이 먼저이고, 연결 필요만 지금 연결의 상품이다.
      const before = await v.product("옛 옵션", {}); products["옛 옵션"] = before.product; await linked("새 연결", "연결됨", withSupplier(farm), before.option);
      const fine = await v.product("공급처 있는 옛 옵션", withSupplier(farm)); await linked("공급처 없는 새 연결", "연결됨", {}, fine.option);
      // 직접 주문은 주문의 옵션이 곧 지금 연결이다.
      const direct = await v.product("직접 주문", withSupplier(farm)); products["직접 주문"] = direct.product; await v.order(direct.option, "매칭필요");
    });
    expect(seen.reasons).toEqual({ "상품 코드 없음": "mapping_required", "다시 확인": "mapping_required", "공급처 없는 새 연결": "mapping_required", "직접 주문": "mapping_required", "연결된 공급처 없음": "missing_supplier", "공급처가 갈린 세트": "missing_supplier", "옛 옵션": "missing_supplier" });
    for (const row of seen.rows) expect(row.productId, row.displayName).toBe(products[row.displayName]);
    // 기다리는 주문을 세는 (나)의 집합과 같다. 직접 주문은 연결 할 일이 없어 갈 수 없다.
    expect(seen.tasks.filter(task => task.processingAction === "mapping" && task.badgeKind === "connection_check").map(task => task.detail!.waitingOrderCount)).toEqual([1]);
    expect(seen.row("직접 주문")!.taskState).toBe("uncollected"); expect(seen.task("다시 확인")!.badgeKind).toBe("connection_check");
  });
});

describe("세는 때와 세지 않는 것", () => {
  it("오늘과 내일에 모두 빠졌으면 예정 시각이 가장 늦은 오늘 차수를 한 번 저장한다", async () => {
    let today = "";
    const seen = await read("오늘과 내일에 빠진 주문", async v => {
      const farm = await v.supplier("과수원"), listing = await v.listing("연결 대기 상품", "발견됨");
      const order = await v.order(null, "매칭필요", { item: { listing_id: listing } });
      const excludeOn = async (day: number) => {
        const batch = await v.batch(farm, [order], onDay(day));
        await exclude(v, batch, order, "매칭 필요");
        return batch;
      };
      await excludeOn(-1);
      today = await excludeOn(0);
      await excludeOn(1);
      // 기록 시각이 아닌 차수의 예정 시각으로 오늘까지 가장 늦은 것을 고른다.
      await pg.setup.query("UPDATE po_lines SET created_at=$2 WHERE batch_id=$1", [today, hours(-48)]);
    });
    expect(seen.excluded).toMatchObject({ state: "known", orderCount: 1 });
    expect(seen.reasons).toEqual({ "연결 대기 상품": "mapping_required" });
    expect(await stored(seen.summary.snapshot)).toMatchObject([{ batch_id: today }]);
  });
  it("내일 양식의 빈칸이 먼저인 까닭이어도 오늘 차수의 재조회 실패를 가리지 않는다", async () => {
    let today = "";
    const seen = await read("오늘 재조회 실패와 내일 빈칸", async v => {
      const farm = await v.supplier("과수원"), { option } = await v.product("재조회할 상품", withSupplier(farm));
      const order = await v.order(option, "발주대기", { item: { external_observed_at: hours(-30) } });
      today = await v.batch(farm, [], onDay(0));
      await exclude(v, today, order, "재조회 실패", hours(-25));
      const tomorrow = await v.batch(farm, [], onDay(1));
      await blank(v, farm, await templateOf(v, farm, ["받는 분 주소"]), tomorrow, order, [1]);
    });
    expect(seen.reasons).toEqual({ "재조회할 상품": "recheck_failed" });
    expect(await stored(seen.summary.snapshot)).toMatchObject([{ batch_id: today }]);
  });
  it("줄 없는 옛 제외 기록이 있어도 같은 차수의 새 줄은 발주에 남는다", async () => {
    let batch = "";
    const seen = await read("같은 차수에 다시 실린 주문", async v => {
      const farm = await v.supplier("과수원"), { option } = await v.product("다시 실린 상품", withSupplier(farm));
      const order = await v.order(option, "발주대기");
      batch = await v.batch(farm, [], onDay(0));
      const old = await exclude(v, batch, order, "매칭 필요");
      await pg.setup.query("UPDATE po_exclusions SET line_id=NULL WHERE id=$1", [old]);
      const line = await v.put("po_lines", { batch_id: batch, fulfillment_id: order.run, order_item_id: order.item, product_snapshot: "합성", option_snapshot: "기본", sku_snapshot: "[]", quantity: 1, supplier_id: farm });
      await v.put("po_assignments", { batch_id: batch, fulfillment_id: order.run, order_item_id: order.item, line_id: line });
    });
    expect(seen.excluded).toMatchObject({ state: "known", orderCount: 0 });
    expect(seen.page.items).toMatchObject([{ id: batch, includedOrderCount: 1 }]);
  });
  it("줄 없는 옛 재조회 실패를 해당 차수의 이행과 대조할 수 없으면 빠진 주문 수는 모름이다", async () => {
    const seen = await read("이행이 확인되지 않은 옛 재조회 실패", async v => {
      const farm = await v.supplier("과수원"), { option } = await v.product("재조회할 상품", withSupplier(farm));
      const order = await v.order(option, "발주대기", { item: { external_observed_at: hours(-30) }, run: { created_at: hours(-50) } });
      const batch = await v.batch(farm, [], onDay(0));
      await v.put("po_exclusions", { batch_id: batch, order_item_id: order.item, reason: "재조회 실패", checked_at: hours(-20), created_at: hours(-20) });
    });
    expect(seen.excluded).toMatchObject({ state: "uncollected", orderCount: null });
    expect(await stored(seen.summary.snapshot)).toMatchObject([{ excluded_order_count: null, order_item_id: null }]);
  });
  it("SCN-EXC-11: 어제 보낸 발주에서 빠진 주문은 풀릴 때까지 세고, 재조회 실패는 다음 발주로 옮겨도 센다", async () => {
    let failed = "", run = "", moved = "";
    const seen = await read("풀릴 때까지", async v => {
      const farm = await v.supplier("과수원"), yesterday = await v.batch(farm, [], onDay(-1), "전달됨", sent()), tomorrow = await v.batch(farm, [], onDay(1));
      const listing = await v.listing("어제 빠진 연결 필요", "발견됨"), unlinked = await v.order(null, "매칭필요", { item: { listing_id: listing } });
      await v.batch(farm, [unlinked], onDay(-1), "전달됨", sent()).then(batch => exclude(v, batch, unlinked, "매칭 필요"));
      const order = await v.order((await v.product("옮긴 확인 실패", withSupplier(farm))).option, "발주대기", { item: { external_observed_at: hours(-30) }, run: { created_at: hours(-50) } });
      failed = order.item; run = order.run; await exclude(v, yesterday, order, "재조회 실패"); moved = tomorrow;
      await pg.setup.query("UPDATE po_exclusions SET line_id=NULL WHERE order_item_id=$1", [order.item]);
      const line = await v.put("po_lines", { batch_id: tomorrow, fulfillment_id: order.run, order_item_id: order.item, product_snapshot: "합성", option_snapshot: "기본", sku_snapshot: "[]", quantity: 1, supplier_id: farm }); await v.put("po_assignments", { order_item_id: order.item, fulfillment_id: order.run, batch_id: tomorrow, line_id: line });
    });
    expect(seen.reasons).toEqual({ "어제 빠진 연결 필요": "mapping_required", "옮긴 확인 실패": "recheck_failed" });
    expect((await stored(seen.summary.snapshot)).find(row => row.order_item_id === failed).batch_id).not.toBe(moved);
    // 판매처를 다시 읽었으면 뺀다.
    await seen.v.build(async () => { await pg.setup.query("UPDATE order_items SET external_observed_at=now() WHERE id=$1", [failed]); });
    expect((await again(seen.o)).reasons).toEqual({ "어제 빠진 연결 필요": "mapping_required" });
    // 그 주문이 든 발주가 나갔을 때도 뺀다.
    await seen.v.build(async () => { await pg.setup.query("UPDATE order_items SET external_observed_at=$2 WHERE id=$1", [failed, hours(-30)]); await pg.setup.query("UPDATE fulfillment_runs SET state='발주전송됨' WHERE order_item_id=$1", [failed]); });
    expect((await again(seen.o)).reasons).toEqual({ "어제 빠진 연결 필요": "mapping_required" });
    // 발주 뒤 품절로 다시 발주대기가 되어도 지난 재조회 실패는 되살아나지 않는다(TRN-ORD-18).
    await seen.v.build(async () => {
      await seen.v.put("state_events", { domain: "fulfillment", fulfillment_id: run, transition_id: "TRN-ORD-08", from_state: "발주대기", to_state: "발주전송됨",
        aggregate_version: 2, actor_type: "system", occurred_at: hours(-10), policy_revision: "합성", correlation_id: randomUUID() });
      await pg.setup.query("UPDATE fulfillment_runs SET state='발주대기' WHERE id=$1", [run]);
    });
    expect((await again(seen.o)).reasons).toEqual({ "어제 빠진 연결 필요": "mapping_required" });
  });
  it("세지 않는 주문만 있으면 모름이 아니라 확인된 0건이다", async () => {
    const seen = await read("세지 않는 것", async v => {
      const farm = await v.supplier("과수원"), old = await v.supplier("옛 과수원");
      const make = async (name: string, state = "발주대기", more: More = {}) => v.order((await v.product(name, withSupplier(farm))).option, state, more), today = () => v.batch(farm, [], onDay(0));
      const on = async (order: Order, day: number, state = "차수열림", more: Record<string, unknown> = {}, supplier = farm) => v.batch(supplier, [order], onDay(day), state, more);
      // 풀려서 다음 발주에 들어간 주문
      const back = await make("풀린 주문"); await exclude(v, await on(back, -1), back, "매칭 필요", hours(-26)); await pg.setup.query("UPDATE po_lines SET created_at=$2 WHERE order_item_id=$1", [back.item, hours(-40)]); await on(back, 1);
      // 풀렸지만 아직 싣지 않은 주문
      const free = await make("풀리고 기다림"); await exclude(v, await on(free, -1), free, "클레임 보류", hours(-26));
      // 내일 이후 발주에서만 빠진 주문. 까닭을 모르는 보류라도 어차피 세지 않는다.
      const later = await make("내일 발주", "발주보류"); await v.claim(later.item, "cancel", "판매처처리가능"); await exclude(v, await on(later, 1), later, "클레임 보류");
      const hold = await make("내일 발주의 모르는 보류", "발주보류"); await exclude(v, await on(hold, 1), hold, "발송 확인");
      const ended = await make("내일 발주의 취소", "이행중단", { item: { cancel_confirmed_at: hours(0) }, run: { ended_at: hours(0) } }); await exclude(v, await on(ended, 1), ended, "클레임 보류");
      // SCN-EXC-11: "빼기"와 공급처를 바꿔 옮긴 주문은 새 줄이 뒤의 발주에 있다.
      for (const [name, supplier] of [["빼기", farm], ["공급처를 바꿈", old]] as const) { const order = await make(name), from = await on(order, 0, "취소됨", {}, supplier); await pg.setup.query("UPDATE po_lines SET ended_at=$2,created_at=$3 WHERE batch_id=$1", [from, hours(-1), hours(-40)]); await pg.setup.query("DELETE FROM po_assignments WHERE batch_id=$1", [from]); await on(order, 1); }
      await make("발주 시각이 없어 기다림");
      // 보내는 중인 주문과 받은 파일을 전했는지 묻는 주문. 취소가 와도 빠진 것이 아니다.
      for (const state of ["전송중", "사람확인대기", "판매자발송대기", "방확인대기"]) { const order = await make(`보내는 중 ${state}`, "발주보류"); await v.claim(order.item, "cancel", "감지됨"); await on(order, 0, state, { frozen_at: hours(-1) }); }
      const asked = await make("받은 파일", "발주보류"); await v.claim(asked.item, "cancel", "판매자확인필요"); const file = await v.put("batch_handoff_files", { batch_id: await on(asked, 0, "전달실패"), file_no: 1, asset_id: randomUUID() });
      await v.put("batch_handoff_downloads", { batch_id: (await pg.setup.query("SELECT batch_id FROM batch_handoff_files WHERE id=$1", [file])).rows[0].batch_id, file_id: file, downloaded_by: randomUUID() });
      // 끝났거나 이미 나간 주문
      await make("어제 끝난 취소", "이행중단", { item: { cancel_confirmed_at: kstAt(-1, 23) }, run: { ended_at: hours(-1) } });
      await make("이미 보냈다고 답한 주문", "이행중단", { run: { ended_at: hours(-1) } });
      const gone = await make("나간 뒤 취소", "이행중단", { item: { cancel_confirmed_at: hours(0) }, run: { ended_at: hours(0) } }); await on(gone, -1, "전달됨", sent());
      await make("출고된 주문의 취소", "송장수령", { item: { cancel_confirmed_at: hours(0) } });
      const returned = await make("어제 들어온 반품", "발주보류"); await v.claim(returned.item, "return", "접수감지", null, null, { created_at: kstAt(-1, 12) });
      const suspect = await make("교환 중복 의심"); await exclude(v, await today(), suspect, "교환 중복 의심");
      const ready = await make("오늘 나갈 주문"); await on(ready, 0);
    });
    expect(seen.excluded).toEqual({ state: "known", orderCount: 0, items: [], omittedOrderCount: 0 });
    expect((await stored(seen.summary.snapshot))[0]).toMatchObject({ excluded_order_count: "0", order_item_id: null });
  });
  it("자정을 넘기면 어제 끝난 취소는 세지 않고 막힌 주문은 그대로 세며, 내일이던 발주가 오늘이 된다", async () => {
    const o = await pg.owner("자정"), v = homeValues(pg, o, hours), day = (text: string) => new Date(`${text}+09:00`);
    await v.build(async () => {
      await v.source(); const farm = await v.supplier("과수원"), make = async (name: string, state: string, more: More = {}) => v.order((await v.product(name, withSupplier(farm))).option, state, more);
      await make("끝난 취소", "이행중단", { item: { cancel_confirmed_at: day("2026-12-26T23:59:59.999") }, run: { ended_at: day("2026-12-26T23:59:59.999") } });
      const next = await make("내일 발주의 취소 요청", "발주보류"); await v.claim(next.item, "cancel", "판매처처리가능"); const batch = await v.batch(farm, [next], day("2026-12-27T00:00:00")); await exclude(v, batch, next, "클레임 보류", day("2026-12-26T12:00:00"));
      const returned = await make("들어온 반품", "발주보류"); await v.claim(returned.item, "return", "접수감지", null, null, { created_at: day("2026-12-26T23:59:59") });
      const held = await make("취소 요청", "발주보류"); await v.claim(held.item, "cancel", "판매처처리가능");
    });
    const at = (asOf: string) => judged(o, day(asOf).toISOString());
    const names = async (home: HomeFacts) => home.excluded && (await pg.setup.query("SELECT p.name FROM order_items i JOIN sale_options s ON s.id=i.sale_option_id JOIN products p ON p.id=s.product_id WHERE i.id=ANY($1::uuid[])", [home.excluded.map(row => row.orderItemId)])).rows.map(row => row.name).sort();
    // 오늘 들어온 반품은 확인한 날을 몰라 전체가 모름이다(DB.md §30.5).
    const before = await at("2026-12-26T23:59:59.999"); expect(before).toMatchObject({ excluded: null, excludedGaps: { claim_on_unsent: 1 } });
    expect(await names(await at("2026-12-27T00:00:00.000"))).toEqual(["내일 발주의 취소 요청", "취소 요청"]);
    await v.build(async () => { await pg.setup.query("DELETE FROM claims WHERE seller_id=$1 AND kind='return'", [o.sellerId]); await pg.setup.query("DELETE FROM fulfillment_runs f USING order_items i,sale_options s,products p WHERE i.id=f.order_item_id AND s.id=i.sale_option_id AND p.id=s.product_id AND p.name='들어온 반품'"); });
    expect(await names(await at("2026-12-26T23:59:59.999"))).toEqual(["끝난 취소", "취소 요청"]);
  });
});
/** 그 시각을 지금으로 보고 판정만 한다. */
async function judged(o: Owner, asOf?: string): Promise<HomeFacts> {
  return inTransaction(o, async context => { const facts = await new ReadSourceRepository().load(context); if (asOf) facts.asOf = asOf; return new HomeReadRepository().load(context, facts); });
}
const inTransaction = <T>(o: Owner, work: (context: TenantContext) => Promise<T>) => pg.db.transaction().setIsolationLevel("repeatable read").execute(async tx => {
  await sql`set local role sellerorder_app`.execute(tx); await sql`select set_config('app.seller_id',${o.sellerId},true),set_config('app.user_id',${o.userId},true)`.execute(tx);
  return work({ tx, sellerId: o.sellerId, actor: { id: o.userId } } as unknown as TenantContext);
});

describe("모름", () => {
  const blockedAnd = (label: string, build: (v: Values, farm: string) => Promise<unknown>) => read(label, async v => {
    const farm = await v.supplier("과수원"), held = await v.order((await v.product("취소 요청", withSupplier(farm))).option, "발주보류"); await v.claim(held.item, "cancel", "판매처처리가능"); await build(v, farm);
  });
  it.each<[string, string, (v: Values, farm: string) => Promise<unknown>]>([
    ["오늘 반품이 온 보내지 않은 주문", "claim_on_unsent", async (v, farm) => v.claim((await v.order((await v.product("상품", withSupplier(farm))).option, "발주보류")).item, "return", "접수감지", null, null, { created_at: hours(0) })],
    ["오늘 들어와 끝난 교환", "claim_on_unsent", async (v, farm) => v.claim((await v.order((await v.product("상품", withSupplier(farm))).option, "발주대기")).item, "exchange", "처리완료", null, null, { created_at: hours(0), closed_at: hours(0) })],
    ["판매처가 만든 재발송의 반품", "resend_shipped", async (v, farm) => v.claim((await v.order((await v.product("상품", withSupplier(farm))).option, "발주보류", { item: { external_order_type: "EXCHANGE_REPLACEMENT" } })).item, "return", "접수감지", null, null, { created_at: kstAt(-3, 9) })],
    ["까닭이 없는 보류", "hold_reason", async (v, farm) => v.order((await v.product("상품", withSupplier(farm))).option, "발주보류")],
    ["아직 살피지 않은 주문", "unjudged_order", async (v, farm) => v.order((await v.product("상품", withSupplier(farm))).option, "신규")],
    ["칸을 모르는 빈칸", "template_columns", async (v, farm) => { const order = await v.order((await v.product("상품", withSupplier(farm))).option, "발주대기"); await v.exception("order_item", order.item, "발주", null, false, { kind: "template_required_missing", supplier_id: farm }); }],
    ["확인한 때가 무한대인 재조회 실패", "recheck_time", async (v, farm) => { const order = await v.order((await v.product("상품", withSupplier(farm))).option, "발주대기"); await exclude(v, await v.batch(farm, [order], onDay(0)), order, "재조회 실패"); await pg.setup.query("UPDATE po_exclusions SET checked_at='infinity' WHERE order_item_id=$1", [order.item]); }],
    ["확인한 날이 내일인 취소", "cancel_date", async (v, farm) => v.order((await v.product("상품", withSupplier(farm))).option, "이행중단", { item: { cancel_confirmed_at: kstAt(1, 9) }, run: { ended_at: hours(0) } })],
    ["무한대인 취소 확인", "cancel_date", async (v, farm) => { const order = await v.order((await v.product("상품", withSupplier(farm))).option, "이행중단", { run: { ended_at: hours(0) } }); await pg.setup.query("UPDATE order_items SET cancel_confirmed_at='infinity' WHERE id=$1", [order.item]); }],
  ])("까닭을 정하지 못한 주문이 하나라도 있으면 전체가 모름이고 수를 적지 않는다: %s", async (label, gap, build) => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const seen = await blockedAnd(label, build);
      expect(seen.excluded).toEqual({ state: "uncollected", orderCount: null, items: null, omittedOrderCount: null });
      expect((await stored(seen.summary.snapshot))[0]).toMatchObject({ excluded_order_count: null, order_item_id: null });
      // 로그에는 까닭의 이름과 수만 남는다. 스냅샷 하나에 한 번이다.
      expect(warnings.mock.calls.filter(([line]) => String(line).includes("home_excluded"))).toEqual([[JSON.stringify({ event: "home_excluded_orders_unknown", counts: { [gap]: 1 } })]]);
    } finally { warnings.mockRestore(); }
  });
  it.each(["발송 확인", "받는 사람 없음", "거래처 상품 연결 끊김", "거래처 상품 바뀜", "거래처 품절"])(
    "이행이 발주대기여도 %s가 풀렸는지 모르면 전체가 모름이다", async reason => {
      const seen = await blockedAnd(`풀렸는지 모르는 ${reason}`, async (v, farm) => {
        const order = await v.order((await v.product("발주대기 상품", withSupplier(farm))).option, "발주대기");
        await exclude(v, await v.batch(farm, [order], onDay(0)), order, reason);
      });
      expect(seen.excluded).toEqual({ state: "uncollected", orderCount: null, items: null, omittedOrderCount: null });
    },
  );
  it("배수 미상으로 빠진 listing 주문은 연결 규칙이 생기면 다른 빠진 주문과 함께 판정할 수 있다", async () => {
    let orderItemId: string, mappingRuleId: string;
    const seen = await blockedAnd("배수 미상 뒤 재연결", async (v, farm) => {
      const { option } = await v.product("수량을 확인할 상품", withSupplier(farm));
      const listing = await v.listing("판매처 상품", "연결됨", option);
      mappingRuleId = (await pg.setup.query("SELECT id FROM mapping_rules WHERE listing_id=$1", [listing])).rows[0].id;
      const order = await v.order(option, "발주대기", { item: { listing_id: listing, quantity_unit: "listing" } });
      orderItemId = order.item;
      await exclude(v, await v.batch(farm, [order], onDay(0)), order, "quantity_unknown");
    });
    expect(seen.excluded).toEqual({ state: "uncollected", orderCount: null, items: null, omittedOrderCount: null });
    await seen.v.build(async () => {
      await pg.setup.query("UPDATE order_items SET mapping_rule_id=$2 WHERE id=$1", [orderItemId, mappingRuleId]);
    });
    const after = await again(seen.o);
    expect(after.excluded).toMatchObject({ state: "known", orderCount: 1, items: [{ displayName: "취소 요청", reason: "cancel_requested", orderCount: 1 }] });
  });
  it("판정하지 않은 스냅샷은 0건이 아니라 모름이다", async () => {
    const o = await pg.owner("판정하지 않음");
    const { root } = await inTransaction(o, async context => new ReadSnapshotRepository().newHome(context, await new ReadSourceRepository().load(context), { tasks: [], gaps: [], dispatches: [], items: [], deadlineItems: [] }));
    expect(root.excluded_order_count).toBeNull();
  });
});

describe("줄로 묶기", () => {
  it("상품과 까닭, 빠진 칸이 같은 주문을 한 줄로 묶고 순서와 할 일을 정한다", async () => {
    const seen = await read("묶기", async v => {
      const farm = await v.supplier("과수원"), template = await templateOf(v, farm, ["주소", "전화"], ["recipient_address", "recipient_phone"]), batch = await v.batch(farm, [], onDay(0));
      const held = async (option: string, task = true, due = hours(9), urgent = false) => { const order = await v.order(option, "발주보류"), claim = await v.claim(order.item, "cancel", "판매처처리가능", due, false); if (task) await v.exception("claim", claim, "클레임", due, urgent); };
      const many = (await v.product("많은 상품", withSupplier(farm))).option; await held(many, false); await held(many, true, hours(5)); await held(many, true, hours(8), true);
      await held((await v.product("나 상품", withSupplier(farm))).option, false); await held((await v.product("가 상품", withSupplier(farm))).option);
      const sheet = (await v.product("빈칸 상품", withSupplier(farm))).option;
      for (const positions of [[1, 2], [2, 1], [2]]) await blank(v, farm, template, batch, await v.order(sheet, "발주대기"), positions);
      for (const listing of [await v.listing("같은 이름", "발견됨"), await v.listing("같은 이름", "발견됨")]) await v.order(null, "매칭필요", { item: { listing_id: listing } });
      await v.order(null, "매칭필요", { item: { name_snapshot: "긴".repeat(300) } });
      const archived = await v.product("보관한 상품", { ...withSupplier(farm), retired_at: hours(-1) }); await held(archived.option, false);
    });
    expect(seen.rows.map(row => [row.reason, row.displayName, row.orderCount, row.taskState, row.missingColumnNames])).toEqual([
      ["cancel_requested", "많은 상품", 3, "available", undefined], ["cancel_requested", "가 상품", 1, "available", undefined], ["cancel_requested", "나 상품", 1, "uncollected", undefined], ["cancel_requested", "보관한 상품", 1, "uncollected", undefined],
      ["mapping_required", "같은 이름", 1, "available", undefined], ["mapping_required", "같은 이름", 1, "available", undefined], ["mapping_required", `${"긴".repeat(199)}…`, 1, "uncollected", undefined],
      ["template_required_empty", "빈칸 상품", 2, "available", ["주소", "전화"]], ["template_required_empty", "빈칸 상품", 1, "available", ["전화"]]]);
    // 여럿이면 급한 것이 먼저다. 기한만 이른 것이 아니다.
    expect(seen.task("많은 상품")).toMatchObject({ urgent: true, dueAt: hours(8).toISOString() });
  });
  it("100줄을 넘으면 나머지 주문의 수를 주고, 여러 쪽에서 값이 같으며, 다른 판매자의 주문은 섞이지 않는다", async () => {
    const other = await read("다른 판매자", async v => { const held = await v.order((await v.product("다른 상품")).option, "발주보류"); await v.claim(held.item, "cancel", "판매처처리가능"); });
    const seen = await read("백 줄", async v => {
      const farm = await v.supplier("과수원"); await scheduled(v, farm);
      for (let index = 0; index < 103; index++) await v.order((await v.product(`상품 ${String(index).padStart(3, "0")}`)).option, "발주대기");
      for (const day of [0, 1, 2]) await v.batch(farm, [await v.order((await v.product(`나갈 상품 ${day}`, withSupplier(farm))).option, "발주대기")], onDay(day));
    });
    expect(seen.excluded).toMatchObject({ state: "known", orderCount: 103, omittedOrderCount: 3 }); expect(seen.rows).toHaveLength(100); expect(seen.rows[0]!.displayName).toBe("상품 000");
    const first = await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}&limit=1`, seen.o.token), pages = [first];
    // 쪽을 넘기는 사이 빠진 주문이 풀리고 새로 막혀도 같은 스냅샷의 값이다.
    await seen.v.build(async () => { await pg.setup.query("UPDATE fulfillment_runs SET state='발주전송됨' WHERE seller_id=$1 AND state='발주대기'", [seen.o.sellerId]); });
    while (pages.at(-1)!.nextCursor) pages.push(await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}&limit=1&cursor=${encodeURIComponent(pages.at(-1)!.nextCursor!)}`, seen.o.token));
    expect(pages).toHaveLength(3); for (const page of pages) { expect(page.excludedOrders).toEqual(seen.excluded); expect(page.nextDispatch).toEqual(seen.page.nextDispatch); expect(page.nextDispatch!.asOf).toBe(page.asOf); }
    expect(seen.page.nextDispatch!.state).toBe("scheduled");
    expect(other.excluded).toMatchObject({ orderCount: 1 }); expect(other.page.nextDispatch!.state).toBe("none");
    expect((await again(seen.o)).excluded.orderCount).toBe(0);
  });
});

describe("다음 발주", () => {
  const kst = (at: string) => new Date(Date.parse(at) + 9 * 3_600_000).toISOString();
  it.each(["/home/dispatches", "/home/summary", "/home/tasks", "/products?homeFilter=today_dispatch"])("최초 요청 %s에서 발급한 홈 토큰은 일정을 바꿔도 그대로다", async firstPath => {
    const o = await pg.owner(`다음 발주 고정 ${firstPath}`), v = homeValues(pg, o, hours);
    const timetable = await v.build(async () => {
      await v.source();
      const farm = await v.supplier("과수원"), { option } = await v.product("발주 상품", withSupplier(farm));
      for (const day of [-1, 0]) await v.batch(farm, [await v.order(option, "발주대기")], onDay(day));
      return scheduled(v, farm, "08:00");
    });
    const path = "/home/dispatches?limit=1";
    const initial = firstPath.startsWith("/products")
      ? { snapshot: (await get<S["ProductPage"]>("ProductPage", firstPath, o.token)).homeSelection!.snapshot }
      : firstPath === "/home/dispatches" ? null : await get<{ snapshot: string }>(firstPath === "/home/summary" ? "HomeSummary" : "HomeTaskPage", firstPath, o.token);
    // 발주 요약을 처음 읽기 전에도 이미 설정이 바뀔 수 있다.
    const change = (to: string) => v.build(async () => {
      await pg.setup.query("DELETE FROM schedule_slots WHERE schedule_id=$1", [timetable]);
      await v.put("schedule_slots", { schedule_id: timetable, local_time: to, weekdays: 127 });
    });
    if (initial) await change("11:00");
    const first = await get<Page>("HomeDispatchPage", `${path}${initial ? `&homeSnapshot=${initial.snapshot}` : ""}`, o.token);
    expect(first.nextCursor).not.toBeNull();
    if (!initial) await change("11:00");
    const next = await get<Page>("HomeDispatchPage", `${path}&homeSnapshot=${first.snapshot}&cursor=${encodeURIComponent(first.nextCursor!)}`, o.token);
    const fresh = await get<Page>("HomeDispatchPage", path, o.token);
    expect(next.asOf).toBe(first.asOf);
    expect(next.snapshot).toBe(first.snapshot);
    expect(fresh.snapshot).not.toBe(first.snapshot);
    expect(next.items[0]?.id).not.toBe(first.items[0]?.id);
    expect(kst(fresh.nextDispatch!.at!).slice(11, 16)).toBe("11:00");
    expect(first.nextDispatch).toMatchObject({ state: "scheduled", asOf: first.asOf });
    expect(kst(first.nextDispatch!.at!).slice(11, 16)).toBe("08:00");
    expect(next.nextDispatch).toEqual(first.nextDispatch);
    const persisted = await pg.setup.query("SELECT r.as_of,r.next_dispatch_state,r.next_dispatch_at,r.next_dispatch_reason FROM read_snapshot_tokens t JOIN read_snapshots r ON r.id=t.snapshot_id WHERE t.id=$1", [first.snapshot]);
    expect(persisted.rows).toEqual([{ as_of: new Date(first.asOf), next_dispatch_state: "scheduled", next_dispatch_at: new Date(first.nextDispatch!.at!), next_dispatch_reason: null }]);
  });
  it("기존 토큰의 미기록은 생략하고 새 토큰의 미확인은 unknown으로 저장한다", async () => {
    const o = await pg.owner("옛 홈 토큰과 새 미확인"), v = homeValues(pg, o, hours);
    await v.build(async () => {
      await v.source();
      const farm = await v.supplier("과수원");
      await v.product("일정을 잃은 상품", { ...withSupplier(farm), default_schedule_id: randomUUID() });
    });
    const legacySnapshots = new class extends ReadSnapshotRepository {
      override createRoot(...[context, facts, kind, connectionToken, period]: Parameters<ReadSnapshotRepository["createRoot"]>) {
        return super.createRoot(context, facts, kind, connectionToken, period);
      }
    }();
    const legacy = await readProviderHttp(pg, new ReadProvider(legacySnapshots.source, legacySnapshots.homeSource, legacySnapshots));
    try {
      const old = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, legacy);
      const missing = await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${old.snapshot}`, o.token);
      expect(missing.asOf).toBe(old.asOf);
      expect(missing).not.toHaveProperty("nextDispatch");
      const fresh = await get<Page>("HomeDispatchPage", "/home/dispatches", o.token);
      expect(fresh.nextDispatch).toEqual({ state: "unknown", at: null, asOf: fresh.asOf });
      const stored = await pg.setup.query("SELECT t.id,r.next_dispatch_state,r.next_dispatch_at,r.next_dispatch_reason FROM read_snapshot_tokens t JOIN read_snapshots r ON r.id=t.snapshot_id WHERE t.id=ANY($1::uuid[])", [[old.snapshot, fresh.snapshot]]);
      expect(stored.rows).toHaveLength(2);
      expect(stored.rows).toEqual(expect.arrayContaining([
        { id: old.snapshot, next_dispatch_state: null, next_dispatch_at: null, next_dispatch_reason: null },
        { id: fresh.snapshot, next_dispatch_state: "unknown", next_dispatch_at: null, next_dispatch_reason: null },
      ]));
    } finally { await legacy.close(); }
  });
  it("같은 토큰에서 예정 시각이 지나도 아직 유효한 스냅샷의 일정을 준다", async () => {
    const seen = await read("예정 시각이 지난 홈", async v => {
      const farm = await v.supplier("과수원");
      await scheduled(v, farm);
      await v.product("발주 상품", withSupplier(farm));
    });
    // 다음 날까지 기다리지 않고 예정 시각만 지나고 토큰은 아직 유효한 홈의 시각을 심는다.
    const aged = await seen.v.build(async () => (await pg.setup.query(`UPDATE read_snapshots r SET
      as_of=transaction_timestamp()-interval '3 minutes',expires_at=transaction_timestamp()+interval '12 minutes',
      forget_at=transaction_timestamp()+interval '1 day 12 minutes',next_dispatch_at=date_trunc('minute',transaction_timestamp())-interval '1 minute'
      FROM read_snapshot_tokens t WHERE t.snapshot_id=r.id AND t.id=$1 AND r.next_dispatch_state='scheduled'
      RETURNING r.as_of,r.next_dispatch_at`, [seen.summary.snapshot])).rows[0]);
    const old = await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}`, seen.o.token);
    const fresh = await get<Page>("HomeDispatchPage", "/home/dispatches", seen.o.token);
    expect(old.nextDispatch).toEqual({ state: "scheduled", at: aged.next_dispatch_at.toISOString(), asOf: aged.as_of.toISOString() });
    expect(Date.parse(old.nextDispatch!.at!)).toBeLessThan(Date.parse(fresh.asOf));
    expect(Date.parse(fresh.nextDispatch!.at!)).toBeGreaterThan(Date.parse(fresh.asOf));
  });
  it("공급처 전체에서 가장 이른 시각을 주고 쉬는 날과 꺼진 시각, 보관한 상품은 뺀다", async () => {
    const seen = await read("가장 이른 발주", async v => {
      const late = await v.supplier("늦은"), early = await v.supplier("이른"), off = await v.supplier("꺼진"), closed = await v.supplier("쉬는"), retired = await v.supplier("보관된");
      // 이틀 뒤 09:00이 가장 이르다. 더 이른 것은 모두 쓰지 않는 시각이다.
      const weekday = (day: number) => 1 << (kstAt(day, 12).getUTCDay() + 6) % 7;
      await scheduled(v, late, "09:00", weekday(3)); await scheduled(v, early, "09:00", weekday(2)); await scheduled(v, off, "09:00", weekday(1), {}, { enabled: false });
      await scheduled(v, closed, "09:00", weekday(1)); await scheduled(v, retired, "09:00", weekday(1));
      const rest = await v.put("supplier_closed_days", { name: "휴가", scope: "suppliers", day_rule: "dates", starts_on: kst(kstAt(0, 9).toISOString()).slice(0, 10), ends_on: kst(kstAt(4, 9).toISOString()).slice(0, 10) }); await v.put("supplier_closed_day_targets", { closed_day_id: rest, supplier_id: closed });
      for (const supplier of [late, early, off, closed]) await v.product("상품", withSupplier(supplier));
      await v.product("보관한 상품", { ...withSupplier(retired), retired_at: hours(-1) }); await v.product("보관한 옵션", withSupplier(retired), { retired_at: hours(-1) }); await v.product("공급처 없는 상품");
    });
    expect(seen.page.nextDispatch).toEqual({ state: "scheduled", at: kstAt(2, 9).toISOString(), asOf: seen.page.asOf });
    // 상품이 따로 정한 시각도 후보다. 공급처의 마지막 시각을 넘지 않는다.
    await seen.v.build(async () => {
      const supplier = await seen.v.supplier("따로 정한 공급처"), own = await seen.v.product("따로 정한 상품", withSupplier(supplier)); await scheduled(seen.v, supplier, "11:00", 127);
      const schedule = await scheduled(seen.v, null, "08:00", 127, { product_id: own.product }); await pg.setup.query("UPDATE products SET default_schedule_id=$2 WHERE id=$1", [own.product, schedule]);
    });
    const next = (await again(seen.o)).page.nextDispatch!; expect(next.state).toBe("scheduled"); expect(kst(next.at!).slice(11, 16)).toBe("08:00"); expect(Date.parse(next.at!) - Date.parse(next.asOf)).toBeLessThanOrEqual(24 * 3_600_000);
  });
  it("확인된 없음은 까닭과 함께, 읽을 수 없는 일정은 모름으로 준다", async () => {
    expect((await read("일정 없음", async v => { await v.product("상품", withSupplier(await v.supplier("시각 없는 공급처"))); })).page.nextDispatch).toMatchObject({ state: "none", at: null, reason: "no_enabled_time" });
    const closed = await read("일 년 휴무", async v => {
      const supplier = await v.supplier("쉬는 공급처"); await scheduled(v, supplier); await v.product("상품", withSupplier(supplier));
      await v.put("supplier_closed_days", { name: "긴 휴무", scope: "all_suppliers", day_rule: "dates", starts_on: "2020-01-01", ends_on: "12000-01-01" });
    });
    expect(closed.page.nextDispatch).toMatchObject({ state: "none", at: null, reason: "none_within_year" });
    // 공급처의 일정을 하나라도 읽지 못하면 아는 시각으로 답하지 않는다.
    const broken = await read("읽지 못한 일정", async v => {
      const supplier = await v.supplier("아는 공급처"); await scheduled(v, supplier); await v.product("상품", withSupplier(supplier)); await v.product("일정을 잃은 상품", { ...withSupplier(supplier), default_schedule_id: randomUUID() });
    });
    expect(broken.page.nextDispatch).toEqual({ state: "unknown", at: null, asOf: broken.page.asOf });
  });
  it("발주서 빈칸의 다음 발주는 그 주문 하나의 일정이고 발주 요약의 값과 다르다", async () => {
    const seen = await read("빈칸의 다음 발주", async v => {
      const farm = await v.supplier("과수원"), named = await v.supplier("품목명 공급처"), bare = await v.supplier("시각 없는 공급처"); await scheduled(v, farm, "09:00"); await scheduled(v, named, "09:00");
      // 오늘과 내일 09:00 차수를 미리 보내 두면, 09:00 전후 모두 이 주문은 요약의 첫 예정 차수에 실릴 수 없다.
      for (const day of [0, 1]) await v.batch(farm, [], kstAt(day, 9), "전달됨", sent());
      const sheet = async (name: string, supplier: string | null, more: More = {}, on = supplier) => { const order = await v.order((await v.product(name, on ? withSupplier(on) : {})).option, "발주대기", more); await v.exception("order_item", order.item, "발주", null, false, { kind: "template_required_missing", supplier_id: supplier }); };
      await sheet("빈칸", farm); await sheet("시각이 없음", bare); await sheet("공급처를 모름", null, {}, farm); await sheet("주문이 온 때를 모름", farm);
      await pg.setup.query("UPDATE fulfillment_runs f SET created_at='infinity' FROM order_items i,sale_options s,products p WHERE i.id=f.order_item_id AND s.id=i.sale_option_id AND p.id=s.product_id AND p.name='주문이 온 때를 모름'");
      await pg.setup.query("UPDATE suppliers SET current_template_version_id=$2 WHERE id=$1", [named, await templateOf(v, named, ["품목명"], ["supplier_item_name"])]); await sheet("품목명이 빠짐", named);
    });
    const detail = (name: string, from = seen) => from.tasks.find(task => task.products[0]?.productName === name)!.detail!.nextDispatch;
    const own = detail("빈칸")!, asOf = own.asOf;
    expect(Date.parse(asOf)).toBeGreaterThan(Date.parse(seen.page.asOf));
    expect(own.state).toBe("scheduled"); expect(kst(own.at!).slice(11, 16)).toBe("09:00"); expect(own.at).not.toBe(seen.page.nextDispatch!.at);
    expect(detail("시각이 없음")).toEqual({ state: "none", at: null, asOf, reason: "no_enabled_time" }); expect(detail("품목명이 빠짐")).toEqual({ state: "none", at: null, asOf });
    for (const name of ["공급처를 모름", "주문이 온 때를 모름"]) expect(detail(name), name).toEqual({ state: "unknown", at: null, asOf });
    // 이미 보낸 발주서의 시각에는 그 주문을 실을 수 없다. 열린 발주서에는 싣는다.
    const farm = (await pg.setup.query("SELECT id FROM suppliers WHERE seller_id=$1 AND name='과수원'", [seen.o.sellerId])).rows[0].id;
    await seen.v.build(async () => { await seen.v.batch(farm, [], new Date(own.at!), "전달됨", sent()); });
    const same = await get<S["HomeTaskPage"]>("HomeTaskPage", `/home/tasks?homeSnapshot=${seen.summary.snapshot}&limit=100`, seen.o.token);
    const moved = same.items.find(task => task.products[0]?.productName === "빈칸")!.detail!.nextDispatch!;
    expect(Date.parse(moved.at!) - Date.parse(own.at!)).toBe(24 * 3_600_000);
    expect(Date.parse(moved.asOf)).toBeGreaterThan(Date.parse(asOf));
    expect((await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}`, seen.o.token)).nextDispatch).toEqual(seen.page.nextDispatch);
  });
});

describe("보낼 발주를 일부만 읽음(R389)", () => {
  const names = ["하나", "둘", "셋", "넷"];
  /** 공급처마다 오늘 발주서 하나. 넷째 발주서에 든 주문은 어느 상품인지 읽을 수 없다. */
  const four = (label: string, unread: readonly string[], more?: (v: Values) => Promise<void>) => read(label, async v => {
    for (const name of names) {
      const supplier = await v.supplier(name), order = await v.order((await v.product(`${name} 상품`, withSupplier(supplier))).option, "발주대기");
      await v.batch(supplier, [order], onDay(0));
      if (unread.includes(name)) await pg.setup.query("UPDATE order_items SET sale_option_id=NULL WHERE id=$1", [order.item]);
    }
    await more?.(v);
  });
  const products = (o: Owner, snapshot: string) => get<S["ProductPage"]>("ProductPage", `/products?homeFilter=today_dispatch&homeSnapshot=${snapshot}`, o.token);
  const nothingCounted = { state: "uncollected", asOf: null, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null };
  it("SCN-EXC-11: 넷 가운데 셋만 읽었으면 목록과 발주 요약에 같은 셋이 보이고 수는 모름이며, 빠진 주문은 그래도 수와 까닭을 준다", async () => {
    const seen = await four("셋만 읽음", ["넷"], async v => { await v.order(null, "매칭필요", { item: { listing_id: await v.listing("연결 안 된 상품", "발견됨") } }); });
    expect(seen.summary).toMatchObject({ dispatchCoverage: "partial", pendingDispatch: nothingCounted });
    expect(seen.page).toMatchObject({ coverage: "partial", pendingDispatch: nothingCounted, hasMore: false, nextCursor: null });
    expect(seen.page.items.map(item => item.supplierName)).toEqual(["하나", "둘", "셋"]);
    const list = await products(seen.o, seen.summary.snapshot);
    expect(list.items.map(item => item.name).sort()).toEqual(["둘 상품", "셋 상품", "하나 상품"]);
    expect(list.homeSelection).toMatchObject({ coverage: "partial", total: { state: "uncollected", value: null } });
    // 넷째 주문은 상품을 모를 뿐 오늘 발주서에 실려 있어 빠진 주문이 아니다.
    expect(seen.excluded).toMatchObject({ state: "known", orderCount: 1 }); expect(seen.reasons).toEqual({ "연결 안 된 상품": "mapping_required" });
  });
  it("하나도 읽지 못했으면 줄이 없고 수는 모름이다", async () => {
    const seen = await four("모두 못 읽음", names);
    expect(seen.page).toMatchObject({ coverage: "partial", pendingDispatch: nothingCounted, items: [], hasMore: false });
    expect((await products(seen.o, seen.summary.snapshot)).items).toEqual([]);
  });
  it("원천을 읽지 못했으면 읽은 줄이 있어도 비운다", async () => {
    const seen = await four("원천을 못 읽음", ["넷"]);
    for (const change of ["state='partial',stale=true", "state='uncollected',observed_as_of=NULL,stale=true"]) {
      const root = (await pg.setup.query("SELECT snapshot_id FROM read_snapshot_tokens WHERE id=$1", [seen.summary.snapshot])).rows[0].snapshot_id;
      await pg.setup.query("BEGIN; SET LOCAL session_replication_role=replica"); await pg.setup.query(`UPDATE read_snapshot_coverage SET ${change} WHERE snapshot_id=$1 AND dataset='dispatches' AND checkpoint_id IS NULL`, [root]); await pg.setup.query("COMMIT");
      expect(await get<Page>("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}`, seen.o.token), change).toMatchObject({ pendingDispatch: nothingCounted, items: [], hasMore: false });
      expect((await products(seen.o, seen.summary.snapshot)).items, change).toEqual([]);
    }
  });
  it("쪽을 넘겨도 읽은 줄이 빠지거나 겹치지 않고 어느 쪽에서나 부분 확인이다", async () => {
    const seen = await four("두 쪽에 걸침", ["둘"]), ids: string[] = []; let cursor: string | null = null, pages = 0;
    do {
      const page: Page = await get("HomeDispatchPage", `/home/dispatches?homeSnapshot=${seen.summary.snapshot}&limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, seen.o.token);
      expect(page).toMatchObject({ coverage: "partial", pendingDispatch: nothingCounted, excludedOrders: seen.excluded, nextDispatch: seen.page.nextDispatch }); expect(page.items).toHaveLength(1);
      ids.push(...page.items.map(item => item.supplierName)); cursor = page.nextCursor; pages++;
    } while (cursor);
    expect([pages, ids]).toEqual([3, ["하나", "셋", "넷"]]);
  });
});

it("빠진 주문까지 저장한 뒤 시간 한도에 걸리면 모두 되돌려지고, 옛 홈은 그동안에도 읽히며, 다시 읽으면 값이 온다", async () => {
  const seen = await read("저장 시간 초과", async v => { await v.order(null, "매칭필요", { item: { listing_id: await v.listing("연결 안 된 상품", "발견됨") } }); });
  const reads = new ReadProvider(), save = reads.snapshots.newHome.bind(reads.snapshots); let saved = 0;
  reads.snapshots.newHome = async (...args) => {
    const result = await save(...args);
    saved = Number((await sql<{ n: number }>`select count(*)::int n from read_snapshot_excluded_orders where snapshot_id=${result.root.id}::uuid`.execute(args[0].tx)).rows[0]!.n);
    await sql`set local statement_timeout=1`.execute(args[0].tx); await sql`select pg_sleep(1)`.execute(args[0].tx);
    return result;
  };
  const count = async () => (await pg.setup.query("SELECT (SELECT count(*)::int FROM read_snapshots WHERE seller_id=$1) roots,(SELECT count(*)::int FROM read_snapshot_tasks WHERE seller_id=$1) tasks,(SELECT count(*)::int FROM read_snapshot_excluded_orders WHERE seller_id=$1) excluded", [seen.o.sellerId])).rows[0];
  const before = await count(), slow = await readProviderHttp(pg, reads); expect(before.excluded).toBe(1);
  try {
    const response = await slow.get("/home/summary", seen.o.token);
    expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
    expect(saved).toBe(1); expect(await count()).toEqual(before);
    expect((await slow.get("/dashboard", seen.o.token)).status).toBe(200);
  } finally { await slow.close(); }
  expect((await again(seen.o)).reasons).toEqual({ "연결 안 된 상품": "mapping_required" });
});
