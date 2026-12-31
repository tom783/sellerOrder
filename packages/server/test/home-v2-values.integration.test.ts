import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { homeBusinessDay, homeValues, when, type HomeDates } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { expectMenuSummary } from "./fixtures/home-menu-summary.ts";
import { seedOpenHistory } from "./fixtures/order-history.ts";
import { HomeReadRepository } from "../src/read-home.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { S } from "../src/read-model.ts";

// T277-228 (가). 저장된 실제 스냅샷을 HTTP로 읽어 값과 계약을 함께 본다.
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
type Page<T> = { items: T[]; nextCursor: string | null; hasMore: boolean };
async function all<T>(schema: string, path: string, token: string, limit = 3, start: string | null = null): Promise<T[]> {
  const rows: T[] = []; let cursor = start;
  do {
    const page: Page<T> = await get(schema, `${path}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, token);
    rows.push(...page.items); cursor = page.nextCursor;
  } while (cursor);
  return rows;
}
const summaryOf = (token: string) => get<S["HomeSummary"]>("HomeSummary", "/home/summary", token);
const tasksOf = (token: string, snapshot: string) => all<S["HomeTask"]>("HomeTaskPage", `/home/tasks?homeSnapshot=${snapshot}`, token);
const rowsOf = (token: string, snapshot: string, more = "") => all<S["HomeTaskRow"]>("HomeTaskRowPage", `/home/tasks?view=rows&homeSnapshot=${snapshot}${more}`, token);

/** 상품마다 할 일 하나. 이름이 곧 시험하는 경우다. */
async function seedTasks(label: string) {
  const o = await pg.owner(label), v = homeValues(pg, o, hours);
  await v.build(async () => {
    await v.source();
    const make = async (name: string) => (await v.product(name)).option;
    const claim = async (name: string, run: string, kind: "cancel" | "return" | "exchange", state: string, deadline: Date | null, dateOnly: boolean | null, due = deadline, shippingDue: Date | null = null) => {
      const order = await v.order(await make(name), run, { due: shippingDue }), id = await v.claim(order.item, kind, state, deadline, dateOnly);
      await v.exception("claim", id, "클레임", due, due !== null);
    };
    await claim("취소 차단", "출고중지됨", "cancel", "판매처처리가능", hours(3), false);
    await claim("출고된 취소", "송장수령", "cancel", "출고됨", null, null, dayEnd(1), dayEnd(1));
    await claim("발송 처리된 취소", "발송처리완료", "cancel", "출고됨", null, null, dayEnd(3), dayEnd(3));
    await claim("반품", "발송처리완료", "return", "판매처처리대기", dayEnd(2), true);
    await claim("기한 형식을 모르는 교환", "발송처리완료", "exchange", "판매처처리대기", hours(40), null);
    await claim("가르지 못한 취소", "발주전송됨", "cancel", "감지됨", null, null);
    const soldOut = await v.order(await make("공급사 품절"), "공급사불가", { due: hours(5), orderedAt: hours(-50) });
    await v.exception("fulfillment", soldOut.run, "발주", hours(5), true);
    const unnamed = await v.order(await make("종류를 모르는 기한"), "공급사불가", { due: hours(80) });
    await v.exception("fulfillment", unnamed.run, "발주", hours(70), false);
    const tracking = await make("송장 두 가지");
    await v.exception("fulfillment", (await v.order(tracking, "송장오류")).run, "송장", null, false);
    await v.exception("fulfillment", (await v.order(tracking, "반영확인필요")).run, "송장", null, false);
    const resend = await v.order(await make("교환 재발송 송장"), "발송처리완료", { run: { ended_at: hours(-20) }, due: hours(6) });
    const exchange = await v.claim(resend.item, "exchange", "재발송대기", hours(7), false);
    const replacement = await v.put("fulfillment_runs", { order_item_id: resend.item, kind: "replacement", replacement_claim_id: exchange, option_snapshot: "{}", components_snapshot: "[]", state: "송장오류" });
    await v.exception("fulfillment", replacement, "송장", hours(7), true);
    const form = await v.supplier("양식 공급처"), schedule = await v.put("product_schedules", { supplier_id: form, timezone: "Asia/Seoul", enabled: true, revision: 0 });
    await v.put("schedule_slots", { schedule_id: schedule, local_time: "10:00", weekdays: 127 });
    const blank = await v.order(await make("발주서 빈칸"), "발주대기");
    await v.exception("order_item", blank.item, "발주", kstAt(1, 10), true, { kind: "template_required_missing", supplier_id: form });
    const canceled = await v.order(await make("취소된 주문 출고"), "발송처리완료", { item: { cancel_confirmed_at: hours(-1) } });
    await v.claim(canceled.item, "cancel", "출고됨");
    await v.exception("order_item", canceled.item, "클레임", null, true);
    const silent = await v.order(await make("응답 없음"), "발주전송됨");
    const batch = await v.batch(await v.supplier("조용한 공급처"), [silent], hours(-20), "무응답", { delivered_at: hours(-40), delivery_evidence_event_id: randomUUID(), delivery_attempt_id: randomUUID() });
    await v.exception("batch", batch, "발주", null, false);
  });
  return o;
}
const claimOf = (type: string, shipped: boolean | null) => ({ type, shipped });
const deadline = (kind: string, at: Date, dateOnly = false) => ({ kind, when: when(at, dateOnly) });

it("할 일마다 배지, 기한, 클레임, 주문한 날을 원천에서 확인한 만큼만 준다", async () => {
  const o = await seedTasks("홈 새 값"), summary = await summaryOf(o.token), tasks = await tasksOf(o.token, summary.snapshot);
  expect(summary.taskCoverage).toBe("complete");
  await expectMenuSummary(http, o.token, summary);
  expect(summary.urgent.value).toBe(tasks.filter(task => task.urgent).length);
  expect(summary.remainingTodos.value).toBe(tasks.filter(task => !task.urgent).length);
  const byName = (name: string) => tasks.filter(task => task.products[0]?.productName === name);
  const expected: Record<string, object> = {
    "취소 차단": { badgeKind: "cancel_block", claim: claimOf("cancel", false), deadline: deadline("cancel_claim", hours(3)), urgent: true },
    "출고된 취소": { badgeKind: "cancel_check", claim: claimOf("cancel", true), deadline: deadline("shipping", dayEnd(1), true) },
    // 판매처에서 이미 발송 처리됐으면 발송 기한이라고 하지 않는다. dueAt은 그대로 있다.
    "발송 처리된 취소": { badgeKind: "cancel_check", claim: claimOf("cancel", true), deadline: null, dueAt: dayEnd(3).toISOString() },
    "반품": { badgeKind: "return_check", claim: claimOf("return", true), deadline: deadline("return_claim", dayEnd(2), true) },
    "기한 형식을 모르는 교환": { badgeKind: "exchange_check", claim: claimOf("exchange", true), deadline: null, dueAt: hours(40).toISOString() },
    "가르지 못한 취소": { badgeKind: null, claim: claimOf("cancel", null), deadline: null, dueAt: null },
    "공급사 품절": { badgeKind: "out_of_stock", deadline: deadline("shipping", hours(5)), orderedAt: hours(-50).toISOString() },
    "종류를 모르는 기한": { badgeKind: "out_of_stock", deadline: null, dueAt: hours(70).toISOString() },
    "교환 재발송 송장": { badgeKind: "tracking_check", deadline: deadline("exchange_claim", hours(7)) },
    "발주서 빈칸": { badgeKind: "order_sheet_blank", deadline: deadline("dispatch_schedule", kstAt(1, 10)) },
    "취소된 주문 출고": { badgeKind: "cancel_check", claim: claimOf("cancel", true), deadline: null, urgent: true },
    "응답 없음": { badgeKind: "supplier_no_response", deadline: null },
  };
  for (const [name, value] of Object.entries(expected)) { expect(byName(name), name).toHaveLength(1); expect(byName(name)[0], name).toMatchObject(value); }
  expect(byName("송장 두 가지").map(task => task.badgeKind).sort()).toEqual(["tracking_apply_check", "tracking_check"]);
  // 대상이 상품주문이 아니거나 클레임이 아니면 그 필드를 주지 않는다.
  for (const task of tasks) { expect("orderedAt" in task, task.processingAction).toBe(task.target.kind === "order_item"); expect("claim" in task, task.processingAction).toBe(task.category === "클레임"); }
  expect(tasks).toHaveLength(Object.keys(expected).length + 2);
  // 요약: 가장 이른 것은 3시간 뒤의 취소 처리 기한이다.
  expect(summary.nearestDeadline).toEqual({ state: "scheduled", deadline: deadline("cancel_claim", hours(3)) });
  const groups: Record<string, number> = {};
  for (const task of tasks) groups[task.group!] = (groups[task.group!] ?? 0) + 1;
  expect(summary.taskGroupCounts).toEqual(groups);
  expect(Object.values(groups).reduce((sum, count) => sum + count, 0)).toBe(summary.urgent.value! + summary.remainingTodos.value!);

  const rows = await rowsOf(o.token, summary.snapshot), row = (name: string) => rows.find(value => value.displayName === name)!;
  expect(row("송장 두 가지")).toMatchObject({ taskCount: 2, badge: { kind: "tracking_check", multipleKinds: true, deadline: null } });
  expect(row("취소 차단").badge).toEqual({ kind: "cancel_block", multipleKinds: false, deadline: deadline("cancel_claim", hours(3)), claim: claimOf("cancel", false) });
  expect(row("가르지 못한 취소").badge).toBeNull();
  expect(row("교환 재발송 송장")).toMatchObject({ group: "shipping_deadline", badge: { deadline: deadline("exchange_claim", hours(7)) } });
  for (const value of rows) expect("badge" in value, value.displayName).toBe(true);
});

it("원천에서 읽은 각 처리 종류를 홀로 두어도 홈과 메뉴가 같은 수를 센다", async () => {
  const o = await pg.owner("종류별 메뉴 수");
  await seedOpenHistory(pg, o);
  const full = await summaryOf(o.token), tasks = await tasksOf(o.token, full.snapshot);
  const actions = [...new Set(tasks.map(task => task.processingAction))].sort();
  expect(actions).toEqual(["batch_confirmation", "canceled_shipment", "claim_confirmation", "kakao_delivery_confirmation", "mapping", "send_batch",
    "supplier_resolution", "supplier_upload_manual", "template_input", "tracking_confirmation", "tracking_input"]);
  for (const action of actions) {
    class OneAction extends HomeReadRepository {
      override async load(...args: Parameters<HomeReadRepository["load"]>) {
        const home = await super.load(...args);
        return { ...home, tasks: home.tasks.filter(task => task.action === action) };
      }
    }
    const server = await readProviderHttp(pg, new ReadProvider(undefined, new OneAction()));
    try {
      const response = await server.get("/home/summary", o.token), summary: S["HomeSummary"] = await response.json();
      expect(response.status, action).toBe(200);
      expect(summary.taskCheckState, action).toBe("complete");
      const selected = tasks.filter(task => task.processingAction === action);
      expect(summary.urgent.value, action).toBe(selected.filter(task => task.urgent).length);
      expect(summary.remainingTodos.value, action).toBe(selected.filter(task => !task.urgent).length);
      await expectMenuSummary(server, o.token, summary);
    } finally { await server.close(); }
  }
});

it("보내기의 결과를 기다리는 네 상태에 온 취소는 취소 확인이고 나갔는지는 모름이다 (TRN-CAN-46)", async () => {
  const o = await pg.owner("보내는 중 취소"), v = homeValues(pg, o, hours), states = ["전송중", "사람확인대기", "판매자발송대기", "방확인대기", "전달됨"];
  await v.build(async () => {
    await v.source();
    for (const state of states) {
      const order = await v.order((await v.product(state)).option, "발주대기"), id = await v.claim(order.item, "cancel", "감지됨", hours(3), false);
      await v.batch(await v.supplier(`${state} 공급처`), [order], hours(-30), state, { frozen_at: hours(-31) });
      await v.exception("claim", id, "클레임", hours(3), true);
    }
  });
  const summary = await summaryOf(o.token), tasks = await tasksOf(o.token, summary.snapshot);
  const read = Object.fromEntries(tasks.filter(task => task.category === "클레임").map(task => [task.products[0]!.productName, [task.badgeKind, task.claim]]));
  // 전달됨은 결과가 나온 뒤라 감지됨만으로는 종류를 가르지 못한다.
  expect(read).toEqual(Object.fromEntries(states.map(state => [state, [state === "전달됨" ? null : "cancel_check", claimOf("cancel", null)]])));
});

it("쪽을 넘기는 사이 원천이 바뀌어도 같은 스냅샷의 값은 그대로다", async () => {
  const o = await seedTasks("쪽 넘김"), summary = await summaryOf(o.token), before = await tasksOf(o.token, summary.snapshot), beforeRows = await rowsOf(o.token, summary.snapshot);
  const first = await get<Page<S["HomeTask"]>>("HomeTaskPage", `/home/tasks?homeSnapshot=${summary.snapshot}&limit=3`, o.token);
  await homeValues(pg, o, hours).build(async () => {
    await pg.setup.query("UPDATE claims SET deadline_at=NULL,deadline_date_only=NULL,cancel_state=CASE WHEN kind='cancel' THEN '출고확인중' END WHERE seller_id=$1", [o.sellerId]);
    await pg.setup.query("UPDATE order_items SET dispatch_due_at=NULL WHERE seller_id=$1", [o.sellerId]);
    await pg.setup.query("UPDATE orders SET ordered_at=now() WHERE seller_id=$1", [o.sellerId]);
    await pg.setup.query("UPDATE fulfillment_runs SET state='발주보류' WHERE seller_id=$1 AND ended_at IS NULL", [o.sellerId]);
  });
  const rest = await all<S["HomeTask"]>("HomeTaskPage", `/home/tasks?homeSnapshot=${summary.snapshot}`, o.token, 3, first.nextCursor);
  const values = ({ id, badgeKind, deadline, dueAt, claim, orderedAt, urgent, group }: S["HomeTask"]) => ({ id, badgeKind, deadline, dueAt, claim, orderedAt, urgent, group });
  expect((await tasksOf(o.token, summary.snapshot)).map(values)).toEqual(before.map(values));
  expect([...first.items, ...rest].map(values)).toEqual(before.map(values));
  expect((await rowsOf(o.token, summary.snapshot)).map(row => [row.id, row.badge])).toEqual(beforeRows.map(row => [row.id, row.badge]));
  // 새 스냅샷은 바뀐 값을 본다.
  expect((await tasksOf(o.token, (await summaryOf(o.token)).snapshot)).map(values)).not.toEqual(before.map(values));
});

it("연결 할 일은 연결 상태와 빠진 칸으로 배지를, 걸린 주문과 켜진 발주 시각으로 기한을 정한다", async () => {
  const o = await pg.owner("연결 할 일"), v = homeValues(pg, o, hours);
  await v.build(async () => {
    await v.source();
    const wait = async (name: string, option: string | undefined, dues: { due: Date; shipping: Date | null }[], state = "연결됨") => {
      const listing = await v.listing(name, state, option);
      for (const { due, shipping } of dues) { const order = await v.order(null, "매칭필요", { due: shipping, item: { listing_id: listing } }), id = await v.exception("order_item", order.item, "발주", due, true); await v.put("exception_targets", { exception_id: id, order_item_id: order.item }); }
    };
    await v.listing("급하지 않은 연결", "발견됨");
    // 기한이 여럿이면 가장 이른 것이다.
    await wait("걸린 주문의 발송 기한", undefined, [{ due: hours(9), shipping: hours(9) }, { due: hours(4), shipping: hours(4) }], "제안있음");
    const linked = await v.product("다시 볼 연결"); await v.listing("다시 볼 연결", "재확인필요", linked.option);
    const time = async (name: string, weekdays: number, more: object = {}) => {
      const supplier = await v.supplier(`${name} 공급처`), schedule = await v.put("product_schedules", { supplier_id: supplier, timezone: "Asia/Seoul", enabled: true, revision: 0 });
      await v.put("schedule_slots", { schedule_id: schedule, local_time: "10:00", weekdays });
      const target = await v.product(name, { default_supplier_id: supplier, ...more });
      await wait(name, target.option, [{ due: kstAt(1, 10), shipping: null }]); return target;
    };
    const bit = 1 << (kstAt(1, 10).getUTCDay() + 6) % 7;
    await time("상품 코드 없음", bit);
    await time("요일이 다른 발주 시각", 127 - bit);
    await wait("공급처 없음", (await v.product("공급처 없음")).option, [{ due: kstAt(1, 10), shipping: null }]);
    const ready = await time("빠진 칸이 없는 매칭", bit), sku = await v.put("skus", { code: "합성", name: "합성" });
    await v.put("option_components", { sale_option_id: ready.option, sku_id: sku, units: 1 });
  });
  const summary = await summaryOf(o.token), tasks = await tasksOf(o.token, summary.snapshot), rows = await rowsOf(o.token, summary.snapshot);
  expect(summary.taskCoverage).toBe("complete");
  const task = (name: string) => tasks.find(value => value.products[0]?.productName === name)!, row = (name: string) => rows.find(value => value.displayName === name)!;
  expect(row("급하지 않은 연결")).toMatchObject({ kind: "unlinked_sale", group: "connection_inventory", badge: { kind: "connection_required", multipleKinds: false, deadline: null } });
  expect(row("걸린 주문의 발송 기한")).toMatchObject({ kind: "unlinked_sale", group: "shipping_deadline", badge: { kind: "connection_required", deadline: deadline("shipping", hours(4)) } });
  expect(task("다시 볼 연결")).toMatchObject({ badgeKind: "connection_check", deadline: null });
  expect(task("상품 코드 없음")).toMatchObject({ badgeKind: "missing_sku", deadline: deadline("dispatch_schedule", kstAt(1, 10)) });
  // 기한이 어느 발주 시각과도 같지 않으면 종류를 말하지 않고, 기한이 있어야 하는 줄의 배지도 모름이다.
  expect(task("요일이 다른 발주 시각")).toMatchObject({ deadline: null, dueAt: kstAt(1, 10).toISOString() });
  expect(row("요일이 다른 발주 시각")).toMatchObject({ group: "shipping_deadline", badge: null });
  expect(task("공급처 없음")).toMatchObject({ badgeKind: "missing_supplier", deadline: null });
  expect(task("빠진 칸이 없는 매칭")).toMatchObject({ badgeKind: null, deadline: deadline("dispatch_schedule", kstAt(1, 10)) });
  expect(row("빠진 칸이 없는 매칭").badge).toBeNull();
});

it("발송 기한을 넘기는 발주는 공급처 줄 하나이고 배지 자리가 없다", async () => {
  const o = await pg.owner("공급처 줄"), v = homeValues(pg, o, hours);
  await v.build(async () => {
    await v.source();
    const a = await v.product("사과"), b = await v.product("배"), late = [await v.order(a.option, "신규", { due: dayEnd(0) }), await v.order(b.option, "신규", { due: dayEnd(0) }), await v.order(b.option, "신규", { due: dayEnd(9) })];
    const batch = await v.batch(await v.supplier("온담푸드"), late, kstAt(1, 9), "차수열림");
    await v.exception("batch", batch, "발주", dayEnd(0), true, { kind: "dispatch_after_due" });
  });
  const summary = await summaryOf(o.token), rows = await rowsOf(o.token, summary.snapshot), tasks = await tasksOf(o.token, summary.snapshot);
  expect(rows).toHaveLength(1); expect(rows[0]).not.toHaveProperty("badge");
  expect(rows[0]).toMatchObject({ kind: "supplier", group: "shipping_deadline", displayName: "온담푸드", productCount: 2, taskCount: 1, urgent: true, taskId: tasks[0]!.id, target: { kind: "batch" }, matchedProductName: null,
    supplierTask: { taskKind: "dispatch_after_due", supplierName: "온담푸드", orderCount: 2, scheduledAt: kstAt(1, 9).toISOString(), earliestDeadline: when(dayEnd(0), true) } });
  expect(tasks[0]).toMatchObject({ taskKind: "dispatch_after_due", affectedCount: 3, deadline: deadline("shipping", dayEnd(0), true) }); expect(tasks[0]).not.toHaveProperty("badgeKind");
  expect(summary.nearestDeadline).toEqual({ state: "scheduled", deadline: deadline("shipping", dayEnd(0), true) });
  expect((await rowsOf(o.token, summary.snapshot, `&q=${encodeURIComponent("배")}`))[0]).toMatchObject({ kind: "supplier", matchedProductName: "배" });
  expect(await rowsOf(o.token, summary.snapshot, `&q=${encodeURIComponent("온담")}`)).toHaveLength(0);
});

it("가장 가까운 마감은 있음, 확인된 없음, 모름을 가른다", async () => {
  const one = async (label: string, work: (v: ReturnType<typeof homeValues>) => Promise<void>, keepRemote = false) => {
    const o = await pg.owner(label), v = homeValues(pg, o, hours);
    await v.build(async () => { if (!keepRemote) await v.source(); await work(v); });
    return summaryOf(o.token);
  };
  const dispatch = (scheduled: Date, due: Date | null) => async (v: ReturnType<typeof homeValues>) => { await v.batch(await v.supplier("공급처"), [await v.order((await v.product("상품")).option, "신규", { due })], scheduled); };
  expect((await one("할 일 없음", async () => {}))).toMatchObject({ nearestDeadline: { state: "none", deadline: null }, taskGroupCounts: {}, urgent: { value: 0 } });
  // 밀린 발주는 발주 시각이 지났지만 발송 기한이 남았다.
  expect((await one("밀린 발주", dispatch(hours(-1), hours(1)))).nearestDeadline).toEqual({ state: "scheduled", deadline: deadline("shipping", hours(1)) });
  expect((await one("기한 없는 밀린 발주", dispatch(hours(-1), null)))).toMatchObject({ urgent: { value: 1 }, nearestDeadline: { state: "none", deadline: null }, pendingDispatch: { pendingBatchCount: 1 }, taskGroupCounts: { pending_dispatch: 1 } });
  // 더 이를 수 있는 기한의 종류를 모른다.
  expect((await one("이름 없는 기한", async v => {
    const order = await v.order((await v.product("상품")).option, "공급사불가", { due: hours(9) }); await v.exception("fulfillment", order.run, "발주", hours(2), true);
  }))).toMatchObject({ urgent: { value: 1 }, nearestDeadline: { state: "uncollected", deadline: null } });
  // 판매처 수집이 끝나지 않았다. 0건이나 없음으로 답하지 않는다.
  expect((await one("수집 전", async () => {}, true))).toMatchObject({ taskCoverage: "partial", taskGroupCounts: null, nearestDeadline: { state: "uncollected", deadline: null }, automaticProductCount: { state: "uncollected", value: null } });
});

it("상품과 무관한 할 일에는 채운 값이 없고 저장한 행도 빈 시각을 없음으로 말하지 않는다", async () => {
  const o = await pg.owner("수집 지연"), v = homeValues(pg, o, hours);
  await v.build(async () => {
    await v.source();
    const connection = (await pg.setup.query("SELECT id FROM channel_connections WHERE seller_id=$1", [o.sellerId])).rows[0].id;
    await v.exception("connection", connection, "연결·실행기", null, false, { kind: "collection_delayed", read_operation_kind: "order.collect" });
    await v.exception("fulfillment", (await v.order((await v.product("상품")).option, "송장오류")).run, "송장", null, false);
  });
  const summary = await summaryOf(o.token), tasks = await tasksOf(o.token, summary.snapshot), task = tasks.find(value => value.relation === "unrelated")!;
  expect(task.deadline).toBeNull(); for (const field of ["badgeKind", "group", "claim", "orderedAt", "detail", "listing"]) expect(task).not.toHaveProperty(field);
  const stored = (await pg.setup.query("SELECT t.* FROM read_snapshot_tasks t JOIN read_snapshot_tokens k ON k.snapshot_id=t.snapshot_id WHERE k.id=$1 ORDER BY t.relation", [summary.snapshot])).rows;
  expect(stored.map(row => [row.relation, row.facts_version])).toEqual([["product", 1], ["unrelated", null]]);
  // 읽기 기록이 없는 수집 할 일은 남기되 이 응답을 부분 확인으로 낮춘다(API.md §21, R471).
  expect(summary.taskCoverage).toBe("partial");
  // 채우지 않은 열은 비어 있고, 그 값은 응답에 필드로 나가지 않는다. 0이나 없음으로 읽히지 않는다.
  for (const column of ["missing_fields", "claim_state", "supplier_answer_state", "supplier_answer_result", "supplier_answered_at", "detail_supplier_id", "waiting_order_count", "earliest_shipping_due_at", "last_collected_at", "claim_task", "claim_id",
    "marketplace_dispatched", "replacement_state", "connection_check_reason", "shipment_id", "order_revision", "stock_causes"]) for (const row of stored) expect(row[column], column).toBeNull();
  expect((await pg.setup.query("SELECT s.excluded_order_count FROM read_snapshots s JOIN read_snapshot_tokens k ON k.snapshot_id=s.id WHERE k.id=$1", [summary.snapshot])).rows[0].excluded_order_count).toBe("0");
  // 판매처는 고정한 값이 아니라 읽을 때의 이름이라 값을 확인하지 못한 할 일에도 있다.
  expect(task.salesChannels).toHaveLength(1);
});

it("다른 판매자의 할 일과 스냅샷은 읽지 못한다", async () => {
  const mine = await seedTasks("내 판매자"), other = await pg.owner("다른 판매자"), v = homeValues(pg, other, hours);
  await v.build(async () => { await v.source("다른 판매처"); await v.listing("남의 판매", "발견됨"); });
  const summary = await summaryOf(mine.token), theirs = await summaryOf(other.token);
  expect(theirs.taskGroupCounts).toEqual({ connection_inventory: 1 });
  expect(JSON.stringify(await tasksOf(mine.token, summary.snapshot))).not.toContain("남의 판매");
  expect(JSON.stringify(await rowsOf(other.token, theirs.snapshot))).not.toContain("취소 차단");
  for (const path of [`/home/tasks?homeSnapshot=${summary.snapshot}`, `/home/tasks?view=rows&homeSnapshot=${summary.snapshot}`, `/home/summary?homeSnapshot=${summary.snapshot}`]) {
    const response = await http.get(path, other.token), body = await response.text();
    expect(response.status, body).toBeGreaterThanOrEqual(400); expect(response.status).toBeLessThan(500); expect(body).not.toContain("취소 차단");
  }
});
