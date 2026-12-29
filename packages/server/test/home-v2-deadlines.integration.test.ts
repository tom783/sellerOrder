import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { homeBusinessDay, homeValues, when, type HomeDates } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import type { S } from "../src/read-model.ts";

// T277-228 (가)의 검수 지적(R435)과 그 뒤 결정(R439·R442). 저장된 실제 스냅샷을 HTTP로 읽는다.
type V = ReturnType<typeof homeValues>;
let pg: Awaited<ReturnType<typeof fixture>>, http: Awaited<ReturnType<typeof readProviderHttp>>;
let startDay: Awaited<ReturnType<typeof homeBusinessDay>>;
let dayEnd: HomeDates["dayEnd"], hours: HomeDates["hours"], kstAt: HomeDates["kstAt"];
beforeAll(async () => { pg = await fixture(); startDay = await homeBusinessDay(pg); http = await readProviderHttp(pg); });
beforeEach(async () => { ({ dayEnd, hours, kstAt } = await startDay()); });
afterAll(async () => { await http?.close(); await pg?.close(); });

async function get<T>(schema: string, path: string, token: string): Promise<T> {
  const response = await http.get(path, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect([...schemaErrors(schema, body), ...webErrors(schema, body)], path).toEqual([]);
  return body as T;
}
async function read(label: string, work: (v: V) => Promise<void>) {
  const o = await pg.owner(label), v = homeValues(pg, o, hours);
  await v.build(async () => { await v.source(); await work(v); });
  const summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token);
  const { items } = await get<{ items: S["HomeTask"][] }>("HomeTaskPage", `/home/tasks?limit=50&homeSnapshot=${summary.snapshot}`, o.token);
  return { o, summary, tasks: items, task: (name: string) => items.find(task => task.products[0]?.productName === name)! };
}
const scheduled = (kind: string, at: Date, dateOnly = false) => ({ state: "scheduled", deadline: { kind, when: when(at, dateOnly) } });
const unknown = { state: "uncollected", deadline: null }, none = { state: "none", deadline: null };
const option = async (v: V, name = "상품") => (await v.product(name)).option;

describe("가장 가까운 마감 (R435·R439)", () => {
  const batch = async (v: V, dues: (Date | null)[], at = hours(-3)) => { const orders = []; for (const due of dues) orders.push(await v.order(await option(v), "신규", { due })); await v.batch(await v.supplier("공급처"), orders, at); };
  const urgent = async (v: V, due: Date | null) => { await v.exception("fulfillment", (await v.order(await option(v), "공급사불가", { due })).run, "발주", due, true); };
  /** 같은 판매 줄의 연결을 기다리는 주문. 할 일은 하나고 기한은 가장 이른 것 하나만 저장된다. */
  const mapping = async (v: V, dues: Date[]) => {
    const listing = await v.listing("연결할 상품", "발견됨");
    for (const due of dues) { const { item } = await v.order(null, "매칭필요", { due, item: { listing_id: listing } }), id = await v.exception("order_item", item, "발주", due, true); await v.put("exception_targets", { exception_id: id, order_item_id: item }); }
  };
  const cases: [string, (v: V) => Promise<void>, number, () => object][] = [
    ["급한 발주서의 −1시간과 +2시간", v => batch(v, [hours(-1), hours(2)]), 1, () => unknown],
    ["거기에 +20시간인 급한 일", async v => { await batch(v, [hours(-1), hours(2)]); await urgent(v, hours(20)); }, 2, () => unknown],
    ["연결 할 일의 −1시간과 +2시간", v => mapping(v, [hours(-1), hours(2)]), 1, () => unknown],
    ["주문이 하나인 발주서의 −1시간과 +20시간인 급한 일", async v => { await batch(v, [hours(-1)]); await urgent(v, hours(20)); }, 2, () => scheduled("shipping", hours(20))],
    ["주문이 하나인 발주서의 −1시간", v => batch(v, [hours(-1)]), 1, () => none],
    ["주문이 하나인 연결 할 일의 −1시간", v => mapping(v, [hours(-1)]), 1, () => none],
    ["여럿이어도 가장 이른 기한이 남은 발주서", v => batch(v, [hours(1), hours(2)]), 1, () => scheduled("shipping", hours(1))],
    ["여럿이어도 가장 이른 기한이 남은 연결 할 일", v => mapping(v, [hours(1), hours(2)]), 1, () => scheduled("shipping", hours(1))],
    ["처음부터 기한을 모르는 급한 일만", v => urgent(v, null), 1, () => none],
    ["처음부터 기한을 모르는 급한 일과 +5시간", async v => { await urgent(v, null); await urgent(v, hours(5)); }, 2, () => scheduled("shipping", hours(5))],
  ];
  it.each(cases)("%s", async (label, work, urgentCount, makeExpected) => {
    const expected = makeExpected();
    const { summary } = await read(label, work);
    expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { value: urgentCount } }); expect(summary.nearestDeadline).toEqual(expected);
  });
  it("같은 스냅샷을 다시 읽으면 주문이 끝난 뒤에도 답이 같다", async () => {
    const { o, summary } = await read("다시 읽기", v => mapping(v, [hours(-1), hours(2)]));
    await homeValues(pg, o, hours).build(async () => { await pg.setup.query("UPDATE fulfillment_runs SET state='이행중단',ended_at=now(),state_changed_at=now() WHERE seller_id=$1", [o.sellerId]); });
    expect((await get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${summary.snapshot}`, o.token)).nearestDeadline).toEqual(unknown);
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token)).snapshot).not.toBe(summary.snapshot);
  });
});

describe("클레임의 기한 (R435·R439)", () => {
  it("취소의 처리 기한을 모르면 아는 발송 기한이 그 일의 기한이고, 반품은 그대로 모름이다", async () => {
    const { summary, task } = await read("취소의 발송 기한", async v => {
      const claim = async (name: string, kind: "cancel" | "return", state: string, run: string, due: Date) => { const { item } = await v.order(await option(v, name), run, { due }); await v.exception("claim", await v.claim(item, kind, state), "클레임", null, true); };
      await claim("취소", "cancel", "판매처처리가능", "출고중지됨", hours(6)); await claim("날짜만인 취소", "cancel", "판매처처리가능", "출고중지됨", dayEnd(2));
      await claim("발송 처리된 취소", "cancel", "출고됨", "발송처리완료", hours(2)); await claim("반품", "return", "판매처처리대기", "발송처리완료", hours(3));
    });
    expect(task("취소")).toMatchObject({ dueAt: hours(6).toISOString(), deadline: scheduled("shipping", hours(6)).deadline, badgeKind: "cancel_block" });
    expect(task("날짜만인 취소")).toMatchObject({ deadline: scheduled("shipping", dayEnd(2), true).deadline });
    for (const name of ["발송 처리된 취소", "반품"]) expect(task(name), name).toMatchObject({ dueAt: null, deadline: null });
    expect(summary.nearestDeadline).toEqual(scheduled("shipping", hours(6)));
  });
  it("처리 기한이 infinity여도 홈을 읽고 그 기한만 모름이다", async () => {
    const { o, summary, task } = await read("끝없는 기한", async v => {
      for (const [name, kind, state, due] of [["끝없는 반품", "return", "판매처처리대기", null], ["끝없는 취소", "cancel", "판매처처리가능", hours(7)]] as const) {
        const { item } = await v.order(await option(v, name), kind === "cancel" ? "출고중지됨" : "발송처리완료", { due }), id = await v.claim(item, kind, state);
        await pg.setup.query("UPDATE claims SET deadline_at='infinity' WHERE id=$1", [id]);
        await pg.setup.query("UPDATE exceptions SET due_at='infinity' WHERE id=$1", [await v.exception("claim", id, "클레임", null, true)]);
      }
      await v.exception("fulfillment", (await v.order(await option(v, "다른 일"), "공급사불가", { due: hours(9) })).run, "발주", hours(9), true);
    });
    expect(summary).toMatchObject({ taskCoverage: "complete", urgent: { value: 3 } });
    expect(task("끝없는 반품")).toMatchObject({ dueAt: null, deadline: null, badgeKind: "return_check" });
    expect(task("끝없는 취소")).toMatchObject({ dueAt: hours(7).toISOString(), deadline: scheduled("shipping", hours(7)).deadline });
    expect(task("다른 일").deadline).toEqual(scheduled("shipping", hours(9)).deadline);
    expect(summary.nearestDeadline).toEqual(scheduled("shipping", hours(7)));
    expect((await get<{ items: S["HomeTaskRow"][] }>("HomeTaskRowPage", `/home/tasks?view=rows&limit=50&homeSnapshot=${summary.snapshot}`, o.token)).items).toHaveLength(3);
  });
});

it("양식 빈칸과 품목명 빠짐은 기한이 그 주문의 발주서나 켜진 발주 시각과 같을 때만 발주 시각이라고 한다", async () => {
  const at = kstAt(1, 10), other = kstAt(1, 11);
  const { summary, task } = await read("양식 기한의 원천", async v => {
    const scheduledSupplier = async (name: string) => { const id = await v.supplier(name), schedule = await v.put("product_schedules", { supplier_id: id, timezone: "Asia/Seoul", enabled: true, revision: 0 }); await v.put("schedule_slots", { schedule_id: schedule, local_time: "10:00", weekdays: 127 }); return id; };
    const known = await scheduledSupplier("시각이 있는 공급처"), bare = await v.supplier("시각이 없는 공급처");
    const blank = async (name: string, supplier: string, due: Date, orderDue: Date | null = null) => { const order = await v.order(await option(v, name), "발주대기", { due: orderDue }); await v.exception("order_item", order.item, "발주", due, true, { kind: "template_required_missing", supplier_id: supplier }); return order; };
    await blank("켜진 발주 시각", known, at); await blank("다른 시각", known, other); await blank("시각이 없음", bare, at); await blank("발송 기한과 같음", bare, hours(5), hours(5));
    await v.batch(bare, [await blank("실린 발주서", bare, other)], other, "차수열림");
    // 품목명 빠짐은 양식의 품목명 칸을 가리키는 제외 기록으로 정해진다.
    const side = { line: "none", color_argb: null }, cell = { font: { name: "합성", size_pt: 11, bold: false, italic: false, strike: false, underline: "none", color_argb: null }, fill: { pattern: "none", foreground_argb: null, background_argb: null },
      border: { left: side, right: side, top: side, bottom: side },
      alignment: { horizontal: "general", vertical: "center", wrap_text: false, shrink_to_fit: false, justify_last_line: false, indent: 0, text_rotation: 0, reading_order: 0 } };
    const column = { position: 1, header: "품목명", hidden: false, width_chars: 10, style: { header: cell, body: cell }, binding: "supplier_item_name", required: true, constant_value: null, date_display: null };
    const itemName = async (name: string, supplier: string, due: Date) => {
      const template = await v.put("supplier_template_versions", { supplier_id: supplier, revision: 1, rule_format_version: 1, layout_spec: JSON.stringify({ header_height_pt: 15, body_height_pt: 15 }), column_specs: JSON.stringify([column]), created_by_user_id: randomUUID() });
      const order = await v.order(await option(v, name), "발주대기"), exception = await v.exception("order_item", order.item, "발주", due, true, { kind: "template_required_missing", supplier_id: supplier });
      const batch = await v.batch(supplier, [], hours(-90), "취소됨"), exclusion = await v.put("po_exclusions", { batch_id: batch, order_item_id: order.item, reason: "양식 필수 칸 비어 있음", checked_at: hours(-1) });
      await v.put("po_exclusion_template_columns", { exclusion_id: exclusion, batch_id: batch, supplier_id: supplier, template_version_id: template, exception_id: exception, column_position: 1 });
    };
    await itemName("품목명, 켜진 발주 시각", await scheduledSupplier("품목명 공급처"), at); await itemName("품목명, 원천 없음", await v.supplier("품목명 다른 공급처"), at);
  });
  expect(summary.taskCoverage).toBe("complete");
  const schedule = (value: Date) => scheduled("dispatch_schedule", value).deadline;
  for (const [name, deadline] of [["켜진 발주 시각", schedule(at)], ["다른 시각", null], ["시각이 없음", null], ["실린 발주서", schedule(other)], ["발송 기한과 같음", scheduled("shipping", hours(5)).deadline]] as const) expect(task(name), name).toMatchObject({ processingAction: "template_input", badgeKind: "order_sheet_blank", deadline });
  expect(task("다른 시각").dueAt).toBe(other.toISOString());
  for (const [name, deadline] of [["품목명, 켜진 발주 시각", schedule(at)], ["품목명, 원천 없음", null]] as const) expect(task(name), name).toMatchObject({ processingAction: "supplier_item_name_missing", dueAt: at.toISOString(), deadline });
});

describe("쪽을 넘기는 사이의 급한 공급처 줄 (R442)", () => {
  const seed = () => read(`공급처 줄 ${randomUUID()}`, async v => {
    const late = async (name: string, at: Date) => { const batch = await v.batch(await v.supplier(name), [await v.order(await option(v, `${name} 상품`), "신규", { due: dayEnd(0) })], at); await v.exception("batch", batch, "발주", dayEnd(0), true, { kind: "dispatch_after_due" }); };
    await late("가 공급처", kstAt(3, 9)); await late("나 공급처", kstAt(1, 9)); await late("다 공급처", kstAt(2, 9));
    const { run } = await v.order(await option(v, "힣 상품"), "송장오류", { due: hours(5) }); await v.exception("fulfillment", run, "송장", hours(5), true);
  });
  it.each([
    ["발주 시각이 바뀌어도", "UPDATE purchase_orders SET scheduled_at=CASE WHEN scheduled_at=$2 THEN $2::timestamptz+interval '5 days' ELSE scheduled_at-interval '9 days' END WHERE seller_id=$1", () => [kstAt(1, 9)]],
    ["공급처 이름이 바뀌어도", "UPDATE suppliers SET name=CASE left(name,1) WHEN '나' THEN '하 공급처' WHEN '다' THEN '0 공급처' ELSE '거 공급처' END WHERE seller_id=$1", () => []],
  ] as [string, string, () => Date[]][])("%s 줄이 빠지거나 겹치지 않는다", async (_, change, makeValues) => {
    const values = makeValues();
    const { o, summary } = await seed(), path = `/home/tasks?view=rows&limit=1&homeSnapshot=${summary.snapshot}`;
    type Page = { items: S["HomeTaskRow"][]; nextCursor: string | null };
    const walk = async (interrupt?: () => Promise<void>) => {
      const rows: S["HomeTaskRow"][] = []; let cursor: string | null = null;
      do { const page: Page = await get("HomeTaskRowPage", `${path}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, o.token); rows.push(...page.items); cursor = page.nextCursor; if (rows.length === 2) await interrupt?.(); } while (cursor);
      return rows;
    };
    const before = await walk();
    // 금액을 모르는 급한 상품 줄이 먼저고, 공급처 줄은 이름이 아니라 발주 시각 순이다.
    expect(before.map(row => row.displayName)).toEqual(["힣 상품", "나 공급처", "다 공급처", "가 공급처"]);
    const after = await walk(() => homeValues(pg, o, hours).build(async () => { await pg.setup.query(change, [o.sellerId, ...values]); }));
    expect(after.map(row => row.id)).toEqual(before.map(row => row.id)); expect(new Set(after.map(row => row.id)).size).toBe(4);
    expect(after.map(row => row.supplierTask?.scheduledAt)).toEqual(before.map(row => row.supplierTask?.scheduledAt));
  });
});
