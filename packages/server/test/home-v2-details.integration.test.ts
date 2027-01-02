import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { dayEnd, homeValues, hours, kstAt, when } from "./fixtures/home-values.ts";
import { schemaErrors, webErrors } from "./fixtures/openapi-schema.ts";
import { readProviderHttp } from "./fixtures/read-provider-http.ts";
import { expectMenuSummary } from "./fixtures/home-menu-summary.ts";
import { unknownValues, type TaskValues } from "../src/home-task-facts.ts";
import { HomeReadRepository, type HomeFacts, type TaskFact } from "../src/read-home.ts";
import { ReadProvider } from "../src/read-provider.ts";
import type { S } from "../src/read-model.ts";

// T277-228 (나). 할 일의 상세와 연결되지 않은 클레임. 저장된 실제 스냅샷을 HTTP로 읽어 값과 계약을 함께 본다.
type Http = Awaited<ReturnType<typeof readProviderHttp>>;
type Values = ReturnType<typeof homeValues>;
type Task = S["HomeTask"];
let pg: Awaited<ReturnType<typeof fixture>>, http: Http;
const servers: Http[] = [];
beforeAll(async () => { pg = await fixture(); http = await readProviderHttp(pg); });
afterAll(async () => { for (const server of [http, ...servers]) await server?.close(); await pg?.close(); });

async function get<T>(schema: string, path: string, token: string, server = http): Promise<T> {
  const response = await server.get(path, token), body = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  expect([...schemaErrors(schema, body), ...webErrors(schema, body)], path).toEqual([]);
  return body as T;
}
async function all<T>(schema: string, path: string, token: string, server = http, limit = 3): Promise<T[]> {
  const rows: T[] = []; let cursor: string | null = null;
  do {
    const page: { items: T[]; nextCursor: string | null } = await get(schema, `${path}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, token, server);
    rows.push(...page.items); cursor = page.nextCursor;
  } while (cursor);
  return rows;
}
const tasksOf = (token: string, snapshot: string, server = http, limit = 3) => all<Task>("HomeTaskPage", `/home/tasks?homeSnapshot=${snapshot}`, token, server, limit);
const rowsOf = (token: string, snapshot: string, more = "") => all<S["HomeTaskRow"]>("HomeTaskRowPage", `/home/tasks?view=rows&homeSnapshot=${snapshot}${more}`, token);
/** 자료를 넣고 요약과 할 일을 모두 읽는다. 할 일은 상품 이름으로 찾는다. */
async function seeded(label: string, build: (v: Values, owner: Awaited<ReturnType<typeof pg.owner>>) => Promise<void>, server = http) {
  const o = await pg.owner(label), v = homeValues(pg, o);
  await v.build(async () => { await v.source(); await build(v, o); });
  const summary = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token, server), tasks = await tasksOf(o.token, summary.snapshot, server);
  const named = (name: string): Task => { const found = tasks.filter(task => task.products[0]?.productName === name); expect(found, name).toHaveLength(1); return found[0]!; };
  return { o, v, summary, tasks, named, detail: (name: string) => named(name).detail! };
}
let version = 0, slot = 0;
/** 한 공급처의 발주 시각은 겹치지 않는다. */
const past = () => hours(-42 - slot++);
const event = (v: Values, column: "claim_id" | "fulfillment_id", id: string, transition: string, to: string, at = hours(-2), more: object = {}) => v.put("state_events", { domain: column === "claim_id" ? "claim" : "fulfillment", [column]: id, transition_id: transition, from_state: "합성", to_state: to,
  actor_type: "system", occurred_at: at, policy_revision: "합성", correlation_id: randomUUID(), aggregate_version: ++version, ...more });
const reply = (v: Values, item: string, kind: string, at: Date, more: object) => v.put("supplier_replies", { order_item_id: item, receipt_id: randomUUID(), reply_kind: kind, reply_source: "합성", client_request_uuid: randomUUID(), request_digest: "합성", occurred_at: at, result: "합성", ...more });
const sent = { delivered_at: hours(-40), delivery_evidence_event_id: randomUUID(), delivery_attempt_id: randomUUID(), frozen_at: hours(-41) };
/** 그 이행의 지금 송장을 넣는다. */
async function shipment(v: Values, run: string, number: string, more: object = {}) {
  const id = await v.put("shipments", { fulfillment_id: run, revision: 1, carrier_code: "CJGLS", tracking_number_raw: number, tracking_number_key: number, validation_result: "{}", submitted_by: randomUUID(), source: "seller", observed_at: hours(-3), ...more });
  await pg.setup.query("UPDATE fulfillment_runs SET current_shipment_id=$2 WHERE id=$1", [run, id]);
  return id;
}
const answer = (state: string, result: string | null = null, at: Date | null = null) => ({ state, result, answeredAt: at?.toISOString() ?? null, reasonCode: null, reasonText: null });
const named = (supplierId: string, name: string) => ({ supplierId, name });
const earliest = (at: Date, dateOnly = false) => when(at, dateOnly);

/** 취소 하나와 그 주문. 마지막 전이가 없으면 무엇이 일어났는지 모르는 것이다. */
async function cancel(v: Values, name: string, run: string, state: string, transition?: string, { channel, supplier, kind = "primary", item = {}, batch = "전달됨", to = state }: { to?: string; channel?: string; supplier?: string; kind?: string; item?: object; batch?: string } = {}) {
  const order = await v.order((await v.product(name)).option, run, { item: item as Record<string, unknown>, run: kind === "replacement" ? { kind, replacement_claim_id: randomUUID() } : {} });
  if (supplier) await v.batch(supplier, [order], past(), batch, { ...sent, ...(channel ? { channel_snapshot: channel } : {}) });
  const id = await v.claim(order.item, "cancel", state, hours(5), false);
  await v.exception("claim", id, "클레임", hours(5), false);
  if (transition) await event(v, "claim_id", id, transition, to);
  return { ...order, claim: id };
}

describe("취소의 종류와 공급처의 답", () => {
  it("종류마다 답과 공급처를 원천에서 확인한 만큼만 준다", async () => {
    const ids: Record<string, string> = {};
    const { named: task, detail } = await seeded("취소 상세", async v => {
      const farm = ids.farm = await v.supplier("감귤 농장");
      await cancel(v, "직접 알려야 함", "발주전송됨", "판매자전달대기", undefined, { supplier: farm });
      await cancel(v, "답을 기다림", "발주전송됨", "판매자확인필요", "TRN-CAN-06", { supplier: farm });
      await cancel(v, "직접 확인", "발주전송됨", "판매자확인필요", "TRN-CAN-28", { supplier: farm, channel: "self" });
      await cancel(v, "까닭을 모르는 확인", "발주전송됨", "판매자확인필요", undefined, { supplier: farm });
      await cancel(v, "지금 상태로 온 전이가 아님", "발주전송됨", "판매자확인필요", "TRN-CAN-06", { supplier: farm, to: "출고확인중" });
      await cancel(v, "발주 전", "발주대기", "판매처처리가능", "TRN-CAN-02");
      await cancel(v, "재발송의 발주 전", "발주대기", "판매처처리가능", "TRN-CAN-02", { kind: "replacement" });
      const stopped = await cancel(v, "멈춘 답", "출고중지됨", "판매처처리가능", "TRN-CAN-04", { supplier: farm });
      await reply(v, stopped.item, "stop", hours(-6), { claim_id: stopped.claim });
      await cancel(v, "회신이 없는 멈춘 답", "출고중지됨", "판매처처리가능", "TRN-CAN-07", { supplier: farm });
      const soldOut = await cancel(v, "품절 뒤 취소", "공급사불가", "판매처처리가능", "TRN-CAN-39", { supplier: farm });
      await event(v, "fulfillment_id", soldOut.run, "TRN-ORD-16", "공급사불가", hours(-9));
      const shipped = await cancel(v, "이미 출고 답", "송장수령", "출고됨", "TRN-CAN-05", { supplier: farm });
      ids.shipment = await shipment(v, shipped.run, "100000000001");
      await cancel(v, "묻지 않은 출고", "송장수령", "출고됨", "TRN-CAN-42", { supplier: farm });
      await cancel(v, "전이를 모르는 출고", "송장수령", "출고됨", undefined, { supplier: farm });
      await cancel(v, "보내는 중", "발주대기", "감지됨", undefined, { supplier: farm, batch: "전송중" });
      await cancel(v, "멈춘 주문의 취소", "이행중단", "감지됨");
      await cancel(v, "가르지 못한 취소", "발주전송됨", "감지됨", undefined, { supplier: farm });
      const canceled = await cancel(v, "취소가 끝난 출고", "송장수령", "출고됨", "TRN-CAN-05", { supplier: farm, item: { cancel_confirmed_at: hours(-1) } });
      await shipment(v, canceled.run, "100000000002", { source: "marketplace", submitted_by: null });
    });
    const farm = named(ids.farm!, "감귤 농장");
    const expected: Record<string, [string | null, object | null, object | null | undefined]> = {
      "직접 알려야 함": ["cancel_before_shipping", answer("needs_delivery"), farm], "답을 기다림": ["cancel_before_shipping", answer("waiting"), farm],
      "직접 확인": ["cancel_before_shipping", answer("self_ship"), undefined], "까닭을 모르는 확인": ["cancel_before_shipping", null, farm], "지금 상태로 온 전이가 아님": ["cancel_before_shipping", null, farm],
      "발주 전": ["cancel_before_shipping", answer("before_order"), undefined],
      // 원 상품이 고객에게 있을 수 있는 교환 재발송에는 승인을 권하는 근거를 말하지 않는다(R444).
      "재발송의 발주 전": ["cancel_before_shipping", null, null],
      "멈춘 답": ["cancel_before_shipping", answer("answered", "stopped", hours(-6)), farm], "회신이 없는 멈춘 답": ["cancel_before_shipping", answer("answered", "stopped", hours(-2)), farm],
      "품절 뒤 취소": ["cancel_before_shipping", answer("answered", "out_of_stock", hours(-9)), farm],
      "이미 출고 답": ["already_shipped", answer("answered", "already_shipped", hours(-2)), undefined], "묻지 않은 출고": ["already_shipped", answer("not_asked"), undefined], "전이를 모르는 출고": ["already_shipped", null, undefined],
      "가르지 못한 취소": [null, null, undefined],
    };
    for (const [name, [kind, reply, supplier]] of Object.entries(expected)) {
      expect({ kind: detail(name).claimTask, answer: detail(name).supplierAnswer, supplier: detail(name).supplier }, name).toEqual({ kind, answer: reply, supplier });
      // 취소 차단이면서 이미 발송된 주문, 답했는데 결과가 없는 답은 만들지 않는다(R410).
      // 앱으로 알릴 수 없는 까닭은 취소 차단에만 있다. 직접 출고와 발주 전이면 필드가 없고, 공급처를 모르면 모름이다.
      expect(detail(name).sentOutsideConnection, name).toBe(kind === "cancel_before_shipping" && supplier !== undefined ? supplier && false : undefined);
      if (task(name).badgeKind === "cancel_block") expect(task(name).claim!.shipped, name).not.toBe(true);
      if (detail(name).supplierAnswer?.state === "answered") expect(detail(name).supplierAnswer!.result, name).not.toBeNull();
      expect(detail(name).claimId, name).toBe(task(name).target.id);
    }
    // 보내는 중의 취소, 확인이 필요한 취소, 취소가 끝난 출고에는 답의 필드가 없다.
    for (const [name, kind, supplier] of [["보내는 중", "cancel_while_sending", farm], ["멈춘 주문의 취소", "claim_check", undefined], ["취소가 끝난 출고", "canceled_shipment", farm]] as const) {
      expect(detail(name), name).toMatchObject({ claimTask: kind }); for (const field of ["supplierAnswer", "sentOutsideConnection"]) expect(detail(name), name).not.toHaveProperty(field); expect(detail(name).supplier, name).toEqual(supplier);
    }
    expect(detail("이미 출고 답")).toMatchObject({ claimState: "출고됨", marketplaceDispatched: null, shipment: { carrierCode: "CJGLS", trackingNumber: "100000000001", receivedAt: hours(-3).toISOString(), shipmentRevision: 1, orderRevision: 0, source: "seller" } });
    expect(detail("묻지 않은 출고").shipment).toBeNull();
    // 판매처에서 읽은 송장은 이미 발송 처리됐는지와 함께만 말할 수 있어 모름이다(T277-242).
    expect(detail("취소가 끝난 출고").shipment).toBeNull();
    // 생길 때부터 급하고 기한이 없다. 기한을 모르는 것으로도 읽히지 않는다.
    expect(task("취소가 끝난 출고")).toMatchObject({ urgent: true, state: "긴급", dueAt: null, deadline: null });
  });

  it("보내는 중에 온 취소의 기한과 그 종류는 둘 다 알거나 둘 다 모른다", async () => {
    const { named: task } = await seeded("보내는 중의 기한", async v => {
      const farm = await v.supplier("보내는 농장");
      const make = async (name: string, exception: Date | null, claim: Date | null, dateOnly: boolean | null, { due = null as Date | null, state = "감지됨", transition = "", batch = "전송중" } = {}) => {
        const order = await v.order((await v.product(name)).option, state === "감지됨" ? "발주대기" : "발주전송됨", { due }); await v.batch(farm, [order], past(), batch, sent);
        const id = await v.claim(order.item, "cancel", state, claim, dateOnly); await v.exception("claim", id, "클레임", exception, true); if (transition) await event(v, "claim_id", id, transition, state);
      };
      await make("같은 기한", hours(5), hours(5), false); await make("예외의 기한만 다름", hours(3), hours(5), false); await make("날짜만 아는 처리 기한", hours(3), dayEnd(1), true);
      await make("날짜만인지 모름", hours(5), hours(5), null); await make("다르고 날짜만인지도 모름", hours(3), hours(5), null);
      await make("발송 기한만 앎", hours(3), null, null, { due: hours(6) }); await make("원천이 없는 기한", hours(3), null, null); await make("처리 기한이 무한대", hours(3), "infinity" as unknown as Date, null);
      await make("보낸 뒤의 취소", hours(3), hours(5), false, { state: "판매자확인필요", transition: "TRN-CAN-06", batch: "전달됨" });
    });
    // 원천의 기한을 알면 그것을 종류와 함께 준다. 예외에 적힌 다른 기한에 종류를 붙이지 않는다.
    for (const [name, kind, at, dateOnly] of [["같은 기한", "cancel_claim", hours(5), false], ["예외의 기한만 다름", "cancel_claim", hours(5), false], ["날짜만 아는 처리 기한", "cancel_claim", dayEnd(1), true], ["발송 기한만 앎", "shipping", hours(6), false]] as const)
      expect(task(name), name).toMatchObject({ urgent: true, dueAt: at.toISOString(), deadline: { kind, when: when(at, dateOnly) }, detail: { claimTask: "cancel_while_sending" } });
    // 종류나 때를 말할 수 없으면 기한 전체가 모름이고, 그러면 급하지 않다(R404).
    for (const name of ["날짜만인지 모름", "다르고 날짜만인지도 모름", "원천이 없는 기한", "처리 기한이 무한대"]) expect(task(name), name).toMatchObject({ urgent: false, state: "열림", dueAt: null, deadline: null, detail: { claimTask: "cancel_while_sending" } });
    // 다른 종류는 계약이 기한의 종류만 모르는 것을 받는다. 예외의 기한을 버리지 않는다.
    expect(task("보낸 뒤의 취소")).toMatchObject({ urgent: true, dueAt: hours(3).toISOString(), deadline: null, detail: { claimTask: "cancel_before_shipping" } });
  });

  it("취소된 주문 출고는 이미 나간 취소 하나를 가리킬 때만 할 일이다", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { o, summary, tasks, detail } = await seeded("취소된 주문 출고", async v => {
        for (const [name, states] of [["하나", ["출고됨", "감지됨"]], ["없음", ["감지됨"]], ["둘", ["출고됨", "출고됨"]]] as const) {
          const order = await v.order((await v.product(name)).option, "발송처리완료", { item: { cancel_confirmed_at: hours(-1) } });
          for (const state of states) await v.claim(order.item, "cancel", state);
          await v.exception("order_item", order.item, "클레임", hours(3), false);
        }
      });
      expect(tasks.map(task => task.products[0]!.productName)).toEqual(["하나"]);
      expect(tasks[0]).toMatchObject({ processingAction: "canceled_shipment", target: { kind: "order_item" }, urgent: true, dueAt: null, deadline: null });
      expect(detail("하나")).toMatchObject({ claimTask: "canceled_shipment", claimState: "출고됨", supplier: null, shipment: null });
      const claim = (await pg.setup.query("SELECT id FROM claims WHERE order_item_id=$1 AND cancel_state='출고됨'", [tasks[0]!.target.id])).rows[0].id;
      expect(detail("하나").claimId).toBe(claim);
      // 어느 클레임인지 모르는 둘은 0건으로 숨기지 않고 확인하지 못한 것으로 둔다.
      expect(summary).toMatchObject({ taskCoverage: "partial", urgent: { state: "uncollected", value: null } });
      await expectMenuSummary(http, o.token, summary);
      expect(warnings.mock.calls.map(call => String(call[0])).some(line => line.includes('"canceled_shipment_claim:order_item":2'))).toBe(true);
    } finally { warnings.mockRestore(); }
  });

  it("한 주문에 열린 클레임이 둘이면 할 일의 기한을 만든 클레임을 준다", async () => {
    const { named: task, detail } = await seeded("클레임 둘", async v => {
      const make = async (name: string, due: Date | null, first: Date | null, second: Date | null) => {
        const order = await v.order((await v.product(name)).option, "송장오류");
        await v.claim(order.item, "cancel", "감지됨", first, first && false, { created_at: hours(-3) }); await v.claim(order.item, "return", "접수감지", second, second && false, { created_at: hours(-2) });
        await v.exception("order_item", order.item, "클레임", due, false);
      };
      await make("기한이 같은 것", hours(9), hours(4), hours(9)); await make("기한이 이른 것", null, hours(4), hours(9)); await make("기한을 모두 모름", null, null, null);
    });
    expect(task("기한이 같은 것")).toMatchObject({ claim: { type: "return" }, deadline: { kind: "return_claim", when: when(hours(9)) } });
    expect(task("기한이 이른 것")).toMatchObject({ claim: { type: "cancel" }, dueAt: hours(4).toISOString(), deadline: { kind: "cancel_claim" } });
    expect(task("기한을 모두 모름")).toMatchObject({ claim: { type: "return" }, dueAt: null, deadline: null });
    for (const [name, state] of [["기한이 같은 것", "접수감지"], ["기한이 이른 것", "감지됨"], ["기한을 모두 모름", "접수감지"]] as const) {
      expect(detail(name)).toMatchObject({ claimState: state, claimTask: null });
      const id = (await pg.setup.query("SELECT id FROM claims WHERE order_item_id=$1 AND coalesce(cancel_state,return_state)=$2", [task(name).target.id, state])).rows[0].id;
      expect(detail(name).claimId).toBe(id);
    }
  });
});

describe("새로 아는 기한과 가장 가까운 마감", () => {
  const nearest = async (label: string, build: (v: Values) => Promise<void>) => (await seeded(label, build)).summary.nearestDeadline;
  const two = async (v: Values, first: Date, second: Date) => {
    const order = await v.order((await v.product("클레임 둘")).option, "송장오류"); await v.claim(order.item, "cancel", "감지됨", first, false); await v.claim(order.item, "return", "접수감지", second, false);
    await v.exception("order_item", order.item, "클레임", null, true);
  };
  const scheduled = (kind: string, at: Date, dateOnly = false) => ({ state: "scheduled", deadline: { kind, when: when(at, dateOnly) } });
  it("클레임이 둘이면 이른 기한이고, 그것이 지났으면 다음 기한을 모른다 (R435·R439)", async () => {
    expect(await nearest("둘 다 앞", v => two(v, hours(4), hours(9)))).toEqual(scheduled("cancel_claim", hours(4)));
    expect(await nearest("하나는 지남", v => two(v, hours(-4), hours(9)))).toEqual({ state: "uncollected", deadline: null });
  });
  it("늦게 기록한 클레임 종결과 가림 뒤에도 같은 홈의 임박 기한을 유지한다", async () => {
    let item = "", run = "";
    const claims: string[] = [];
    const { o, v, summary } = await seeded("클레임 종결을 뒤늦게 수집", async v => {
      ({ item, run } = await v.order((await v.product("클레임이 둘인 상품")).option, "송장오류", { due: hours(-1), orderedAt: hours(-40 * 24) }));
      claims.push(await v.claim(item, "return", "접수감지", hours(-1), false), await v.claim(item, "exchange", "접수감지", hours(9), false));
      await v.exception("order_item", item, "클레임", hours(-1), true);
      await v.put("order_recipients", { order_item_id: item, privacy_state: "보관", encrypted_name: Buffer.from("합성 이름") });
    });
    expect(summary.nearestDeadline).toEqual({ state: "uncollected", deadline: null });
    const readOld = async () => (await get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${summary.snapshot}`, o.token)).nearestDeadline;
    const terminalAt = hours(-31 * 24);
    const close = (id: string) => v.build(async () => {
      await pg.setup.query("UPDATE claims SET return_state='고객철회됨',closed_at=$2 WHERE id=$1", [id, terminalAt]);
      await event(v, "claim_id", id, "TRN-RET-15", "고객철회됨", terminalAt, { domain: "return", from_state: "접수감지" });
    });
    await close(claims[1]!);
    expect(await readOld()).toEqual(summary.nearestDeadline);
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token)).nearestDeadline).toEqual({ state: "none", deadline: null });
    await close(claims[0]!);
    await v.build(async () => {
      await pg.setup.query("UPDATE fulfillment_runs SET state='수취인가림',dispatched_confirmed_at=$2 WHERE id=$1", [run, terminalAt]);
      await pg.setup.query("UPDATE order_recipients SET privacy_state='가림',encrypted_name=NULL,mask_due_at=$2,masked_at=clock_timestamp() WHERE order_item_id=$1", [item, hours(-24)]);
    });
    expect(await readOld()).toEqual(summary.nearestDeadline);
  });
  it("연결 확인은 기다리는 주문의 발송 기한이고, 기한이 없는 취소된 주문 출고는 마감을 정하지 않는다", async () => {
    expect(await nearest("연결 확인 마감", async v => {
      const listing = await v.listing("연결 확인", "재확인필요", (await v.product("연결 확인")).option); await v.order(null, "매칭필요", { due: dayEnd(1), item: { listing_id: listing } }); await v.exception("listing", listing, "상품", null, true);
      const canceled = await cancel(v, "취소가 끝난 출고", "송장수령", "출고됨", "TRN-CAN-05", { item: { cancel_confirmed_at: hours(-1) } }); expect(canceled.claim).toBeTruthy();
    })).toEqual(scheduled("shipping", dayEnd(1), true));
  });
  it("연결된 판매 줄에 발주대기 주문이 여럿이고 첫 기한이 지났으면 다음 마감은 모름이다", async () => {
    const result = await nearest("연결된 판매 줄의 발주대기 주문", async v => {
      const { option } = await v.product("연결된 상품");
      const listing = await v.listing("연결된 판매 줄", "연결됨", option);
      await v.order(option, "발주대기", { due: hours(-1), item: { listing_id: listing } });
      await v.order(null, "매칭필요", { due: hours(9), item: { listing_id: listing } });
      await v.exception("listing", listing, "상품", hours(-1), true);
    });
    expect(result).toEqual({ state: "uncollected", deadline: null });
  });
  const seedDeadlineOrders = async (label: string, due = hours(-1), urgent = true) => {
    const o = await pg.owner(label), v = homeValues(pg, o);
    const { source, listing, run } = await v.build(async () => {
      const source = await v.source();
      const { option } = await v.product("발송 기한이 있는 상품");
      const listing = await v.listing("연결된 판매 줄", "연결됨", option);
      const first = await v.order(option, "발주전송됨", { due, item: { listing_id: listing } });
      await v.order(null, "매칭필요", { due: hours(9), item: { listing_id: listing } });
      await v.exception("listing", listing, "상품", due, urgent);
      return { source, listing, run: first.run };
    });
    return { o, v, source, listing, run };
  };
  const readDeadlineSummary = (token: string, snapshot?: string, server = http) => get<S["HomeSummary"]>("HomeSummary",
    snapshot ? `/home/summary?homeSnapshot=${snapshot}` : "/home/summary", token, server);
  const storedDeadlineCount = async (snapshot: string) => {
    const { rows } = await pg.setup.query<{ unfinished_order_count: string | null }>(`SELECT t.unfinished_order_count
      FROM read_snapshot_tasks t JOIN read_snapshot_tokens k ON k.seller_id=t.seller_id AND k.snapshot_id=t.snapshot_id
      WHERE k.id=$1 AND t.target_kind='mapping_group'`, [snapshot]);
    expect(rows).toHaveLength(1);
    return rows[0]!.unfinished_order_count;
  };
  const writeFulfillment = async <T>(o: Awaited<ReturnType<typeof pg.owner>>, write: () => Promise<T>) => {
    await pg.setup.query("BEGIN; SET LOCAL ROLE sellerorder_app");
    try {
      await pg.setup.query("SELECT set_config('app.seller_id',$1,true),set_config('app.user_id',$2,true)", [o.sellerId, o.userId]);
      const result = await write();
      await pg.setup.query("COMMIT");
      return result;
    } catch (error) {
      await pg.setup.query("ROLLBACK");
      throw error;
    }
  };
  const recordDispatch = async (v: Values, run: string) => {
    const { rows } = await pg.setup.query<{ version: string }>(`UPDATE fulfillment_runs
      SET state='발송처리완료',version=version+1,dispatched_confirmed_at=$2,marketplace_close_basis='dispatch_status'
      WHERE id=$1 RETURNING version`, [run, hours(-2)]);
    await event(v, "fulfillment_id", run, "TRN-ORD-53", "발송처리완료", hours(-2),
      { from_state: "발주전송됨", aggregate_version: rows[0]!.version, terminal_time_source: "shipment_confirmation" });
  };
  const deadlineVisibility = async (snapshot: string, run: string) => {
    const { rows } = await pg.setup.query<{ transition: string; visible: boolean; changedByAsOf: boolean; state: string }>(`SELECT
      e.transition_id AS transition, pg_visible_in_snapshot(e.transaction_id, r.mvcc_snapshot::pg_snapshot) AS visible,
      f.state_changed_at <= r.as_of AS "changedByAsOf", f.state
      FROM read_snapshot_tokens t JOIN read_snapshots r ON r.seller_id=t.seller_id AND r.id=t.snapshot_id
      JOIN fulfillment_runs f ON f.seller_id=r.seller_id AND f.id=$2
      JOIN state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id
      WHERE t.id=$1 ORDER BY e.aggregate_version`, [snapshot, run]);
    return rows;
  };
  it("발송 종결을 쓴 거래가 홈 스냅숏을 만든 뒤 확정돼도 같은 마감을 읽는다", async () => {
    const { o, v, run } = await seedDeadlineOrders("스냅숏과 겹친 발송 종결");
    const summary = await writeFulfillment(o, async () => {
      await recordDispatch(v, run);
      // 읽기 연결이 별도 REPEATABLE READ 거래로 토큰을 만들 때 쓰기 연결은 아직 커밋하지 않았다.
      return readDeadlineSummary(o.token);
    });
    expect(await deadlineVisibility(summary.snapshot, run)).toEqual([
      { transition: "TRN-ORD-53", visible: false, changedByAsOf: true, state: "발송처리완료" },
    ]);
    expect(summary.nearestDeadline).toEqual({ state: "uncollected", deadline: null });
    expect(await storedDeadlineCount(summary.snapshot)).toBe("2");
    const fresh = await readDeadlineSummary(o.token);
    expect(fresh.nearestDeadline).toEqual({ state: "none", deadline: null });
    expect(await storedDeadlineCount(fresh.snapshot)).toBe("1");
    expect((await readDeadlineSummary(o.token, summary.snapshot)).nearestDeadline).toEqual(summary.nearestDeadline);
  });
  it("끝난 이행에 TRN-ORD-60을 기록해도 같은 홈 스냅숏의 마감을 읽는다", async () => {
    const { o, v, run } = await seedDeadlineOrders("발송 뒤 공급처 미발송 표시");
    await writeFulfillment(o, () => recordDispatch(v, run));
    const summary = await readDeadlineSummary(o.token);
    expect(summary.nearestDeadline).toEqual({ state: "none", deadline: null });
    await writeFulfillment(o, async () => {
      const { rows } = await pg.setup.query<{ version: string }>(
        "UPDATE fulfillment_runs SET version=version+1 WHERE id=$1 RETURNING version", [run]);
      await event(v, "fulfillment_id", run, "TRN-ORD-60", "발송처리완료", hours(-1),
        { from_state: "발송처리완료", aggregate_version: rows[0]!.version, actor_type: "owner", actor_id: o.userId });
    });
    expect(await deadlineVisibility(summary.snapshot, run)).toEqual([
      { transition: "TRN-ORD-53", visible: true, changedByAsOf: false, state: "발송처리완료" },
      { transition: "TRN-ORD-60", visible: false, changedByAsOf: false, state: "발송처리완료" },
    ]);
    expect((await readDeadlineSummary(o.token)).nearestDeadline).toEqual(summary.nearestDeadline);
    expect((await readDeadlineSummary(o.token, summary.snapshot)).nearestDeadline).toEqual(summary.nearestDeadline);
  });
  it("급한 일이 아니고 기한이 아직 오지 않았어도 실제 미종결 수를 저장한다", async () => {
    const { o, v, listing } = await seedDeadlineOrders("아직 기한이 남은 연결 할 일", hours(3), false);
    await v.build(async () => { await v.order(null, "발주대기", { item: { listing_id: listing } }); });
    const summary = await readDeadlineSummary(o.token);
    expect(await storedDeadlineCount(summary.snapshot)).toBe("3");
  });
  it("급하고 기한이 지난 연결 할 일에 미종결 주문이 0건이면 다음 마감은 모름이다", async () => {
    const { summary } = await seeded("끝난 주문의 연결 할 일", async v => {
      const { option } = await v.product("연결 확인 상품");
      const listing = await v.listing("종결된 주문의 판매 줄", "연결됨", option);
      await v.order(option, "발송처리완료", { item: { listing_id: listing } });
      await v.exception("listing", listing, "상품", hours(-1), true);
    });
    expect(await storedDeadlineCount(summary.snapshot)).toBe("0");
    expect(summary.nearestDeadline).toEqual({ state: "uncollected", deadline: null });
  });
  it("옛 서버가 미종결 수를 저장하지 않은 홈 토큰은 지난 연결 마감을 모름으로 돌려준다", async () => {
    const { o, v, run } = await seedDeadlineOrders("옛 서버의 홈 토큰");
    await writeFulfillment(o, () => recordDispatch(v, run));
    const summary = await readDeadlineSummary(o.token);
    expect(summary.nearestDeadline).toEqual({ state: "none", deadline: null });
    expect(await storedDeadlineCount(summary.snapshot)).toBe("1");
    await v.build(() => pg.setup.query(`UPDATE read_snapshot_tasks t SET unfinished_order_count=NULL
      FROM read_snapshot_tokens k WHERE k.seller_id=t.seller_id AND k.snapshot_id=t.snapshot_id
        AND k.id=$1 AND t.target_kind='mapping_group'`, [summary.snapshot]));
    expect((await readDeadlineSummary(o.token, summary.snapshot)).nearestDeadline).toEqual({ state: "uncollected", deadline: null });
  });
  it("같은 판매 줄에 완료 주문이 쌓여도 기존 토큰의 마감을 읽을 때 주문과 이력을 조회하지 않는다", async () => {
    const { o, v, source, listing } = await seedDeadlineOrders("같은 판매 줄의 완료 이력");
    const queries: string[] = [];
    const executor = pg.db.getExecutor();
    const db = pg.db.withPlugin({
      transformQuery({ node, queryId }) { queries.push(executor.compileQuery(node, queryId).sql); return node; },
      async transformResult({ result }) { return result; },
    });
    const server = await readProviderHttp({ ...pg, db });
    servers.push(server);
    const summary = await readDeadlineSummary(o.token, undefined, server);
    expect(summary.nearestDeadline).toEqual({ state: "uncollected", deadline: null });
    const reuse = async () => {
      queries.length = 0;
      expect((await readDeadlineSummary(o.token, summary.snapshot, server)).nearestDeadline).toEqual(summary.nearestDeadline);
      expect(queries.filter(query => /\b(?:order_items|fulfillment_runs|state_events)\b/i.test(query))).toEqual([]);
      expect(queries.some(query => query.includes("read_snapshot_tasks"))).toBe(true);
    };
    await reuse();
    const added = 4096;
    const inserted = await v.build(() => pg.setup.query(`WITH batch AS (
        INSERT INTO orders(seller_id,sales_source_id,external_order_id,origin,ordered_at)
        VALUES ($1,$2,gen_random_uuid()::text,'manual',now()-interval '1 year') RETURNING id
      ), items AS (
        INSERT INTO order_items(seller_id,order_id,sales_source_id,listing_id,external_order_item_id,quantity,quantity_unit,
          name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,created_at)
        SELECT $1,id,$2,$3,gen_random_uuid()::text,1,'listing','과거 주문','기본','합성','SALE',
          now()-interval '1 year',now()-interval '1 year' FROM batch CROSS JOIN generate_series(1,$4::integer) RETURNING id
      ), finished AS (
        INSERT INTO fulfillment_runs(seller_id,order_item_id,kind,state,option_snapshot,components_snapshot,
          dispatched_confirmed_at,ended_at,created_at,state_changed_at,version)
        SELECT $1,id,'primary','발송처리완료','{}','[]',now()-interval '1 year',
          CASE WHEN row_number() OVER () % 2 = 0 THEN now()-interval '1 year' END,
          now()-interval '1 year',now()-interval '1 year',1 FROM items RETURNING id,dispatched_confirmed_at
      )
      INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,
        policy_revision,correlation_id,aggregate_version,terminal_time_source)
      SELECT $1,'fulfillment',id,'TRN-ORD-24','송장반영중','발송처리완료','system',dispatched_confirmed_at,
        '합성',gen_random_uuid(),1,'shipment_confirmation' FROM finished`,
    [o.sellerId, source, listing, added]));
    expect(inserted.rowCount).toBe(added);
    await reuse();
    const fresh = await readDeadlineSummary(o.token, undefined, server);
    expect(await storedDeadlineCount(fresh.snapshot)).toBe("2");
  });
  it("늦게 기록한 과거 종결이 바로 가려져도 같은 홈의 임박 기한을 바꾸지 않는다", async () => {
    let item = "", run = "";
    const { o, v, summary } = await seeded("늦게 들어온 종결과 가림", async v => {
      const listing = await v.listing("종결이 늦게 들어오는 상품", "재확인필요", (await v.product("재확인 상품")).option);
      ({ item, run } = await v.order(null, "매칭필요", { due: hours(-1), item: { listing_id: listing } }));
      await v.put("order_recipients", { order_item_id: item, privacy_state: "보관", encrypted_name: Buffer.from("가림 시험") });
      await v.order(null, "매칭필요", { due: hours(9), item: { listing_id: listing } });
      await v.exception("listing", listing, "상품", null, true);
    });
    expect(summary.nearestDeadline).toEqual({ state: "uncollected", deadline: null });
    const readOld = async () => (await get<S["HomeSummary"]>("HomeSummary", `/home/summary?homeSnapshot=${summary.snapshot}`, o.token)).nearestDeadline;
    // 과거 종결을 뒤늦게 기록한 뒤 가림을 별도 transaction으로 진행한다.
    const terminalAt = hours(-31 * 24);
    await v.build(async () => {
      await pg.setup.query("UPDATE fulfillment_runs SET state='이행중단',stopped_at=$2,ended_at=$2,state_changed_at=clock_timestamp() WHERE id=$1", [run, terminalAt]);
      await event(v, "fulfillment_id", run, "TRN-ORD-34", "이행중단", terminalAt, { from_state: "매칭필요", terminal_time_source: "channel" });
      await pg.setup.query("UPDATE order_recipients SET mask_due_at=$2 WHERE order_item_id=$1", [item, hours(-24)]);
    });
    expect(await readOld()).toEqual(summary.nearestDeadline);
    await v.build(async () => {
      await pg.setup.query("UPDATE fulfillment_runs SET state='수취인가림',state_changed_at=clock_timestamp() WHERE id=$1", [run]);
      await event(v, "fulfillment_id", run, "TRN-ORD-33", "수취인가림", hours(-24), { from_state: "이행중단" });
      await pg.setup.query("UPDATE order_recipients SET privacy_state='가림',encrypted_name=NULL,masked_at=clock_timestamp() WHERE order_item_id=$1", [item]);
    });
    expect(await readOld()).toEqual(summary.nearestDeadline);
    expect((await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token)).nearestDeadline).toEqual(scheduled("shipping", hours(9)));
  });
});

describe("반품과 교환", () => {
  it("회수 안내, 회수 지연, 판매처 처리를 마지막 전이로 가르고 물건을 보낸 공급처를 준다", async () => {
    const ids: Record<string, string> = {};
    const { named: task, detail } = await seeded("회수", async v => {
      const farm = ids.farm = await v.supplier("보낸 농장"), now = await v.supplier("지금 공급처");
      const make = async (name: string, state: string, transition: string | undefined, { channel = "manual", exception = {}, batch = true, kind = "return" as "return" | "exchange", more = {} } = {}) => {
        const order = await v.order((await v.product(name)).option, "발송처리완료", { run: { supplier_id: batch ? now : null } });
        if (batch) await v.batch(farm, [order], past(), "전달됨", { ...sent, channel_snapshot: channel });
        const id = await v.claim(order.item, kind, state, null, null, more); await v.exception("claim", id, "클레임", null, false, exception);
        if (transition) await event(v, "claim_id", id, transition, state);
        return { ...order, claim: id };
      };
      await make("회수 안내", "판매자회수안내대기", undefined); await make("직접 보낸 회수 안내", "판매자회수안내대기", undefined, { channel: "self" }); await make("공급처를 모르는 회수 안내", "판매자회수안내대기", undefined, { batch: false });
      await make("회수 지연", "판매처처리대기", "TRN-RET-04"); await make("미룬 회수 지연", "판매처처리대기", "TRN-RET-04", { exception: { state: "미룸" } }); await make("맡은 회수 지연", "판매처처리대기", "TRN-RET-04", { exception: { state: "담당중" } });
      await make("판매처 처리", "판매처처리대기", "TRN-RET-03"); await make("전이를 모르는 처리", "판매처처리대기", undefined);
      await make("재발송이 없는 교환", "재발송대기", undefined, { kind: "exchange" });
      for (const [name, state, channel] of [["재발송을 보낸 교환", "발주전송됨", "manual"], ["직접 재발송한 교환", "발주전송됨", "self"], ["재발송을 기다리는 교환", "발주대기", "manual"], ["재발송을 모르는 교환", "발주보류", "manual"], ["재발송을 멈춘 교환", "발주보류", "manual"]] as const) {
        const { item, claim } = await make(name, "재발송대기", undefined, { kind: "exchange", batch: false }), ended = await pg.setup.query("UPDATE fulfillment_runs SET ended_at=now() WHERE order_item_id=$1", [item]), run = await v.put("fulfillment_runs", { order_item_id: item, kind: "replacement", replacement_claim_id: claim, option_snapshot: "{}", components_snapshot: "[]", state });
        await pg.setup.query("UPDATE claims SET replacement_run_id=$2 WHERE id=$1", [claim, run]); expect(ended.rowCount).toBe(1);
        if (name === "재발송을 멈춘 교환") await pg.setup.query("UPDATE claims SET exchange_outcome='rejected',exchange_outcome_at=now() WHERE id=$1", [claim]);
        if (state === "발주전송됨") await v.batch(farm, [{ item, run }], past(), "전달됨", { ...sent, channel_snapshot: channel });
      }
    });
    const farm = named(ids.farm!, "보낸 농장");
    for (const [name, kind, supplier] of [["회수 안내", "collection_notice", farm], ["직접 보낸 회수 안내", "collection_notice", undefined], ["공급처를 모르는 회수 안내", "collection_notice", null], ["회수 지연", "collection_delayed", farm],
      ["미룬 회수 지연", "collection_delayed", farm], ["맡은 회수 지연", "collection_delayed", farm], ["판매처 처리", "marketplace_processing", undefined], ["전이를 모르는 처리", null, undefined]] as const) {
      expect({ kind: detail(name).claimTask, supplier: detail(name).supplier }, name).toEqual({ kind, supplier });
      // 반품과 교환에는 공급처의 답이 없다. 검수 결과와 아직 받지 못하는 값은 필드를 빼 둔다.
      for (const field of ["supplierAnswer", "inspection"]) expect(detail(name), name).not.toHaveProperty(field);
      // 앞 물건은 회수 할 일에만 있고 없으면 null이다. 앱으로 알릴 수 없는 까닭은 회수 안내에만 있고, 공급처를 모르면 모름, 직접 출고면 필드가 없다.
      expect([detail(name).priorReturn, detail(name).sentOutsideConnection], name).toEqual([kind?.startsWith("collection") ? null : undefined, kind === "collection_notice" && supplier !== undefined ? supplier && false : undefined]);
    }
    // 회수 지연은 생길 때부터 급하고, 맡거나 미룬 동안만 급하지 않다. 기한은 지어내지 않는다.
    expect(task("회수 지연")).toMatchObject({ urgent: true, state: "긴급", dueAt: null, deadline: null }); expect(task("미룬 회수 지연")).toMatchObject({ urgent: false, state: "미룸" }); expect(task("맡은 회수 지연")).toMatchObject({ urgent: false, state: "담당중" });
    for (const [name, replacement, supplier] of [["재발송이 없는 교환", "none", undefined], ["재발송을 보낸 교환", "shipped", farm], ["직접 재발송한 교환", null, undefined], ["재발송을 기다리는 교환", "none", undefined], ["재발송을 모르는 교환", null, undefined], ["재발송을 멈춘 교환", "stopped", undefined]] as const)
      expect({ kind: detail(name).claimTask, replacement: detail(name).replacement, supplier: detail(name).supplier }, name).toEqual({ kind: "claim_check", replacement, supplier });
  });

  it("재발송의 발주 경로와 송장 상태를 홈 스냅샷에 고정하고 공급처 필드를 계약대로 준다 (T277-370)", async () => {
    type Way = "self" | "manual" | null;
    type Case = [name: string, state: string, channel: Way, supplier: "self" | "farm" | null, replacement: TaskValues["replacement"]];
    // 발주서의 길과 이행의 공급처 종류도 엇갈리게 둔다.
    const directStates: [state: string, replacement: Case[4]][] = [
      ["공급사확인", "self_ship_tracking_pending"], ["송장수령", "self_ship_shipped"], ["송장오류", "self_ship_shipped"], ["발송처리완료", "self_ship_shipped"],
      ["송장반영중", "self_ship_shipped"], ["반영확인필요", "self_ship_shipped"], ["발주전송됨", null],
    ];
    const cases: Case[] = [
      ...directStates.flatMap(([state, replacement]): Case[] => [[`발주서로 직접 ${state}`, state, "self", "farm", replacement], [`발주서 없이 직접 ${state}`, state, null, "self", replacement]]),
      ["발주서로 직접 기다림", "발주대기", "self", "farm", "none"], ["발주서 없이 직접 기다림", "발주대기", null, "self", "none"],
      ["발주서로 직접 멈춤", "발주보류", "self", "farm", "stopped"], ["발주서 없이 직접 멈춤", "발주보류", null, "self", "stopped"],
      ...["발주전송됨", "공급사확인", "송장수령", "송장오류", "송장반영중", "반영확인필요", "발송처리완료"].map((state): Case => [`공급처가 ${state}`, state, "manual", "farm", "shipped"]),
      ["지금은 직접 출고인 공급처가 보냄", "공급사확인", "manual", "self", "shipped"], ["발주서 없이 공급처가 보냄", "공급사확인", null, "farm", "shipped"], ["보낸 공급처를 모름", "공급사확인", null, null, "shipped"],
    ];
    const ids: Record<string, string> = {}, checked: { name: string; claim: string; run: string; unlinked: boolean; replacement: Case[4]; supplierId: string | null }[] = [];
    const { o, v, summary, tasks } = await seeded("직접 재발송", async v => {
      ids.farm = await v.supplier("보낸 농장"); ids.self = await v.supplier("직접 출고", { kind: "self" });
      for (const unlinked of [false, true]) for (const [name, state, channel, supplier, replacement] of cases) {
        const displayName = unlinked ? `미연결 ${name}` : name;
        const option = unlinked ? null : (await v.product(displayName)).option;
        const { item } = await v.order(option, "발송처리완료", { item: { name_snapshot: displayName }, run: { ended_at: hours(-20) } });
        const claim = await v.claim(item, "exchange", "재발송대기", null, null, replacement === "stopped" ? { exchange_outcome: "rejected", exchange_outcome_at: hours(-1) } : {});
        const supplierId = supplier && ids[supplier]!;
        const run = await v.put("fulfillment_runs", { order_item_id: item, kind: "replacement", replacement_claim_id: claim, option_snapshot: "{}", components_snapshot: "[]", state, supplier_id: supplierId });
        await pg.setup.query("UPDATE claims SET replacement_run_id=$2 WHERE id=$1", [claim, run]); await v.exception("claim", claim, "클레임", null, false);
        const ready = replacement !== "none" && replacement !== "stopped";
        if (channel) await v.batch(supplierId!, [{ item, run }], past(), ready ? channel === "self" ? "확인완료" : "전달됨" : "차수열림",
          { ...(ready && channel === "manual" ? sent : {}), channel_snapshot: channel });
        checked.push({ name: displayName, claim, run, unlinked, replacement, supplierId: replacement === "shipped" && !unlinked ? supplierId : null });
      }
    });
    const stored = await pg.setup.query("SELECT target_id, replacement_state, detail_supplier_id FROM read_snapshot_tasks WHERE seller_id=$1 AND snapshot_id=(SELECT snapshot_id FROM read_snapshot_tokens WHERE seller_id=$1 AND id=$2)", [o.sellerId, summary.snapshot]);
    const byClaim = new Map(tasks.map(task => [task.target.id, task]));
    const savedByClaim = new Map(stored.rows.map(row => [row.target_id, row]));
    const suppliers = new Map([[ids.farm, named(ids.farm!, "보낸 농장")], [ids.self, named(ids.self!, "직접 출고")]]);
    expect(byClaim.size).toBe(checked.length);
    expect(savedByClaim.size).toBe(checked.length);
    for (const { name, claim, unlinked, replacement, supplierId } of checked) {
      const task = byClaim.get(claim);
      expect(task, name).toMatchObject({ relation: unlinked ? "unlinked_claim" : "product", detail: { claimTask: "claim_check", replacement } });
      expect(savedByClaim.get(claim), name).toMatchObject({ replacement_state: replacement, detail_supplier_id: supplierId });
      if (replacement === "shipped" && !unlinked) expect(task!.detail!.supplier, name).toEqual(supplierId ? suppliers.get(supplierId) : null);
      else expect(task!.detail, name).not.toHaveProperty("supplier");
      expect(task!.detail, name).not.toHaveProperty("supplierAnswer");
    }
    expect(summary.taskCoverage).toBe("complete");
    expect((await rowsOf(o.token, summary.snapshot)).map(row => row.displayName).sort()).toEqual(checked.map(({ name }) => name).sort());

    const pending = checked.find(row => row.name === "발주서 없이 직접 공급사확인")!;
    await v.build(() => pg.setup.query("UPDATE fulfillment_runs SET state='송장수령' WHERE seller_id=$1 AND id=$2", [o.sellerId, pending.run]));
    const fresh = await get<S["HomeSummary"]>("HomeSummary", "/home/summary", o.token);
    for (const [snapshot, replacement] of [[summary.snapshot, "self_ship_tracking_pending"], [fresh.snapshot, "self_ship_shipped"]] as const) {
      const current = (await tasksOf(o.token, snapshot, http, 100)).find(task => task.target.id === pending.claim);
      expect(current?.detail).toMatchObject({ replacement });
      expect(current!.detail).not.toHaveProperty("supplier");
    }
  });
});

it("앞 반품·교환의 물건이 아직 있는지를 적은 순서로 가르고, 받은 쪽이나 기록을 모르면 필드를 뺀다 (R421·R425)", async () => {
  let farmId = "";
  const { detail } = await seeded("앞 물건", async v => {
    const farm = farmId = await v.supplier("앞 농장"), at = (recorded: number, occurred = recorded) => [hours(occurred), { recorded_at: hours(recorded) }] as const;
    /** 앞 클레임과 새 반품. 앞 클레임의 도착은 10시간 전에 적었다. */
    const make = async (name: string, { kind = "return" as "return" | "exchange", held = "TRN-RET-03" as string | null, batch = true, channel = "manual", delayed = false } = {}) => {
      const order = await v.order((await v.product(name)).option, "발송처리완료");
      if (batch) await v.batch(farm, [order], past(), "전달됨", { ...sent, channel_snapshot: channel });
      const before = await v.claim(order.item, kind, "거부완료", null, null, { closed_at: hours(-9) });
      if (held) await event(v, "claim_id", before, held, "판매처처리대기", ...at(-10));
      const now = await v.claim(order.item, "return", delayed ? "판매처처리대기" : "판매자회수안내대기"); await v.exception("claim", now, "클레임", null, false);
      if (delayed) await event(v, "claim_id", now, "TRN-RET-04", "판매처처리대기");
      return { item: order.item, before, now };
    };
    const closed = async (item: string, before: string, state: string, at: number) => {
      const task = await v.exception("claim", before, "클레임", null, false, { kind: "send_back_to_customer", state, resolved_at: hours(at) });
      await v.put("exception_targets", { exception_id: task, order_item_id: item }); await v.put("state_events", { domain: "exception", exception_id: task, transition_id: "TRN-EXC-02", from_state: "열림", to_state: state, actor_type: "system", policy_revision: "합성", correlation_id: randomUUID(), aggregate_version: ++version, occurred_at: hours(at), recorded_at: hours(at) });
    };
    await make("앞 반품"); await make("앞 교환을 직접 받음", { kind: "exchange", channel: "self" }); await make("받은 쪽을 모름", { batch: false }); await make("앞 기록을 모름", { held: null }); await make("회수 지연", { delayed: true });
    await make("도착한 적 없음", { held: "TRN-RET-01" });
    const back = await make("돌려보냄"); await closed(back.item, back.before, "해결됨", -8); const auto = await make("저절로 닫힘"); await closed(auto.item, auto.before, "자동해소됨", -8);
    const done = await make("처리완료로 끝남"); await event(v, "claim_id", done.before, "TRN-RET-05", "처리완료", ...at(-8));
    // 돌려보낸 뒤에 또 도착했다. 판매처가 준 시각은 거꾸로여도 적은 순서를 따른다.
    const again = await make("돌려보낸 뒤 또 도착"); await closed(again.item, again.before, "해결됨", -8); await event(v, "claim_id", again.before, "TRN-RET-19", "판매처처리대기", ...at(-7, -20));
    const arrived = await make("새 물건이 도착함", { delayed: true }); await event(v, "claim_id", arrived.now, "TRN-RET-02", "검수대기", hours(-3), { aggregate_version: 1, recorded_at: hours(-3) });
  });
  const from = { supplier: named(farmId, "앞 농장") };
  for (const [name, prior] of [["앞 반품", { claimType: "return", ...from }], ["앞 교환을 직접 받음", { claimType: "exchange" }], ["회수 지연", { claimType: "return", ...from }], ["저절로 닫힘", { claimType: "return", ...from }], ["돌려보낸 뒤 또 도착", { claimType: "return", ...from }],
    ["도착한 적 없음", null], ["돌려보냄", null], ["처리완료로 끝남", null], ["새 물건이 도착함", null]] as const) { expect(detail(name), name).toHaveProperty("priorReturn"); expect(detail(name).priorReturn, name).toEqual(prior); }
  for (const name of ["받은 쪽을 모름", "앞 기록을 모름"]) expect(detail(name), name).not.toHaveProperty("priorReturn");
});

it("맡은 회수 지연을 저장한 뒤 근거가 열림으로 돌아오면 종류와 앞 물건을 함께 말하지 않는다", async () => {
  const kept: Record<string, string> = {}; let farmId = "";
  const { o, v, summary, detail } = await seeded("돌아온 회수 지연", async v => {
    const farm = farmId = await v.supplier("돌아온 농장");
    for (const name of ["돌아옴", "그대로 맡음"]) {
      const order = await v.order((await v.product(name)).option, "발송처리완료"); await v.batch(farm, [order], past(), "전달됨", sent);
      const before = await v.claim(order.item, "return", "거부완료", null, null, { closed_at: hours(-9) }); await event(v, "claim_id", before, "TRN-RET-03", "판매처처리대기", hours(-10), { recorded_at: hours(-10) });
      const now = await v.claim(order.item, "return", "판매처처리대기"); await event(v, "claim_id", now, "TRN-RET-04", "판매처처리대기");
      kept[name] = await v.exception("claim", now, "클레임", null, false, { state: "담당중" });
    }
  });
  const supplier = named(farmId, "돌아온 농장"), prior = { claimType: "return", supplier };
  for (const name of Object.keys(kept)) expect(detail(name), name).toMatchObject({ claimTask: "collection_delayed", priorReturn: prior });
  await v.build(() => pg.setup.query("UPDATE exceptions SET state='열림' WHERE id=$1", [kept["돌아옴"]]));
  const again = await tasksOf(o.token, summary.snapshot), of = (name: string) => again.find(task => task.products[0]?.productName === name)!;
  // 남는 것은 종류와 상관없이 맞는 값뿐이다.
  expect(of("돌아옴")).toMatchObject({ state: "열림", urgent: false }); expect(of("돌아옴").detail).toEqual({ orderNumber: null, claimState: "판매처처리대기", claimTask: null, claimId: of("돌아옴").target.id, supplier });
  expect(of("그대로 맡음")).toMatchObject({ state: "담당중", detail: { claimTask: "collection_delayed", priorReturn: prior } });
});

describe("연결되지 않은 클레임", () => {
  it("같은 연결 줄의 클레임을 한 줄에 모으고 상품과 공급처를 지어내지 않는다", async () => {
    const { o, summary, tasks } = await seeded("연결 안 된 클레임", async v => {
      const listing = await v.listing("비파 1kg", "발견됨"), other = await v.listing("이름만 있는 비파", "발견됨", undefined, { external_product_id: null, option_text_raw: "" });
      const claim = async (run: string, kind: "cancel" | "return", state: string, transition?: string, more: object = {}) => {
        const order = await v.order(null, run, { item: { name_snapshot: "주문의 이름", option_snapshot: "주문의 옵션", ...more } }), id = await v.claim(order.item, kind, state, hours(6), false);
        await v.exception("claim", id, "클레임", hours(6), false); if (transition) await event(v, "claim_id", id, transition, state); return id;
      };
      await claim("매칭필요", "cancel", "판매처처리가능", "TRN-CAN-02", { listing_id: listing }); await claim("발송처리완료", "return", "판매자회수안내대기", undefined, { listing_id: listing });
      await claim("매칭필요", "cancel", "판매처처리가능", undefined, { listing_id: other }); await claim("송장수령", "cancel", "출고됨");
    });
    expect(summary).toMatchObject({ taskCoverage: "complete", taskGroupCounts: { stock_claim: 4, connection_inventory: 2 } });
    await expectMenuSummary(http, o.token, summary);
    const claims = tasks.filter(task => task.relation === "unlinked_claim"), of = (name: string) => claims.filter(task => task.listing!.productName === name);
    expect(claims).toHaveLength(4);
    for (const task of claims) { expect(task.products).toEqual([]); expect(task.detail).not.toHaveProperty("supplier"); expect(task.salesChannels).toEqual([{ salesSourceId: task.listing!.salesSourceId, name: "직접 판매" }]); }
    // 발주 전인 취소만 승인을 권하는 근거를 준다. 회수 안내는 물어볼 공급처가 없어 종류를 말하지 않는다.
    expect(of("비파 1kg").map(task => [task.claim!.type, task.detail!.claimTask, task.detail!.supplierAnswer]).sort()).toEqual([["cancel", "cancel_before_shipping", answer("before_order")], ["return", null, undefined]]);
    // 판매 줄이 없는 주문은 주문에 적힌 이름이다.
    expect(of("주문의 이름")[0]).toMatchObject({ listing: { optionName: "주문의 옵션", listingIdentity: { kind: "product_name", productNameRaw: "주문의 이름" } }, detail: { claimTask: "already_shipped", supplierAnswer: answer("not_asked"), shipment: null } });
    expect(of("이름만 있는 비파")[0]!.listing).toMatchObject({ optionName: "", listingIdentity: { kind: "product_name", externalProductId: null, productNameRaw: "이름만 있는 비파", optionText: "" } });
    const rows = await rowsOf(o.token, summary.snapshot), unlinked = rows.filter(row => row.kind === "unlinked_claim");
    expect(unlinked.map(row => [row.displayName, row.taskCount, row.badge?.multipleKinds]).sort()).toEqual([["비파 1kg", 2, true], ["이름만 있는 비파", 1, false], ["주문의 이름", 1, false]]);
    for (const row of unlinked) expect(row).toMatchObject({ group: "stock_claim", representativeProductId: null, productCount: 0, sortRevenue: null, badge: { kind: expect.stringMatching(/^(cancel_block|cancel_check)$/), deadline: { kind: "cancel_claim" } } });
    // 연결 필요 할 일의 대상과 같은 값이라 서로 찾을 수 있다. 두 줄은 따로 센다.
    const sale = tasks.find(task => task.relation === "unlinked_sale" && task.listing!.productName === "비파 1kg")!;
    expect(of("비파 1kg")[0]!.listing).toEqual(sale.listing); expect(sale.target.listingIdentity).toEqual(sale.listing!.listingIdentity);
    expect(rows.filter(row => row.displayName === "비파 1kg").map(row => row.kind).sort()).toEqual(["unlinked_claim", "unlinked_sale"]);
    expect((await rowsOf(o.token, summary.snapshot, `&q=${encodeURIComponent("주문의")}`)).map(row => row.displayName)).toEqual(["주문의 이름"]);
  });
  it("계약이 담지 못하는 이름은 자르지 않고 확인하지 못한 것으로 둔다", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { o, summary, tasks } = await seeded("긴 이름의 클레임", async v => {
        const order = await v.order(null, "신규", { item: { name_snapshot: "긴".repeat(201) } }); await v.exception("claim", await v.claim(order.item, "return", "접수감지"), "클레임", null, false);
      });
      expect(tasks).toEqual([]); expect(summary).toMatchObject({ taskCoverage: "partial", remainingTodos: { state: "uncollected", value: null } });
      await expectMenuSummary(http, o.token, summary);
    } finally { warnings.mockRestore(); }
  });
});

describe("연결 필요와 연결 확인", () => {
  it("DB가 채운 200자 초과 연결 이름은 홈과 메뉴 둘 다 확인하지 못한 것으로 본다", async () => {
    const name = "판".repeat(201);
    const { o, summary, tasks } = await seeded("긴 원문 이름 연결", async v => {
      await v.listing(name, "발견됨", undefined, { external_product_id: null });
    });
    const stored = await pg.setup.query(`select t.listing_product_name, t.listing_external_product_id
      from read_snapshot_tasks t join read_snapshot_tokens k on k.snapshot_id=t.snapshot_id where k.id=$1 and t.target_kind='mapping_group'`, [summary.snapshot]);
    expect(stored.rows).toEqual([{ listing_product_name: name, listing_external_product_id: null }]);
    expect(tasks).toEqual([]);
    expect(summary).toMatchObject({ taskCheckState: "failed", urgent: { state: "uncollected", value: null } });
    await expectMenuSummary(http, o.token, summary);
  });
  const listed = async (v: Values, source: string, name: string, more: object = {}, option?: string) => v.listing(name, "재확인필요", option ?? (await v.product(name)).option, { sales_source_id: source, observed_at: hours(-1), ...more });
  const order = (v: Values, listing: string, due: Date | null, more: object = {}) => v.order(null, "매칭필요", { due, item: { listing_id: listing, ...more } });

  it("기다리는 주문과 그 가운데 가장 이른 발송 기한을 센다", async () => {
    const { o, v, summary, tasks } = await seeded("기다리는 주문", async v => {
      const make = async (name: string) => { const listing = await v.listing(name, "발견됨"); await v.exception("listing", listing, "상품", hours(2), true); return listing; };
      const mixed = await make("섞임"); await order(v, mixed, dayEnd(2)); await order(v, mixed, dayEnd(1));
      await v.claim((await order(v, mixed, hours(1))).item, "cancel", "감지됨");
      await v.claim((await order(v, mixed, hours(1))).item, "return", "고객철회됨", null, null, { closed_at: hours(-1) });
      for (const outcome of [null, "withdrawn"]) {
        const resend = await order(v, mixed, hours(1)), exchange = await v.claim(resend.item, "exchange", "재발송대기", null, null, outcome ? { exchange_outcome: outcome, exchange_outcome_at: hours(-1) } : {});
        await pg.setup.query("UPDATE fulfillment_runs SET kind='replacement',replacement_claim_id=$2 WHERE id=$1", [resend.run, exchange]);
      }
      const none = await make("없음"); await v.claim((await order(v, none, hours(1))).item, "cancel", "감지됨");
      await order(v, await make("기한을 모름"), null);
    });
    const of = (name: string) => tasks.find(task => task.listing?.productName === name && task.relation === "unlinked_sale")!;
    // 취소가 열린 주문과 반품이 들어온 주문은 빼고 교환 재발송은 센다. 승인 뒤 다르게 끝난 교환의 재발송은 연결해도 멈추므로 빼고, 재발송에는 원 주문 기한을 쓰지 않는다.
    expect(of("섞임").detail).toEqual({ waitingOrderCount: 3, earliestShippingDeadline: earliest(dayEnd(1), true) });
    expect(of("섞임")).toMatchObject({ urgent: true, dueAt: hours(2).toISOString() });
    // 확인된 0건이면 급하지 않고 기한도 없다. 할 일은 남는다.
    expect(of("없음")).toMatchObject({ urgent: false, dueAt: null, deadline: null, group: "connection_inventory", detail: { waitingOrderCount: 0, earliestShippingDeadline: null } });
    expect(of("기한을 모름").detail).toEqual({ waitingOrderCount: 1, earliestShippingDeadline: null });
    // 임박 기한용 수는 열린 클레임의 이행도 포함하고, 할 일의 기한이 없으면 저장하지 않는다.
    const stored = await pg.setup.query<{ listing_product_name: string; unfinished_order_count: string | null }>(`SELECT t.listing_product_name,t.unfinished_order_count
      FROM read_snapshot_tasks t JOIN read_snapshot_tokens k ON k.seller_id=t.seller_id AND k.snapshot_id=t.snapshot_id
      WHERE k.id=$1 AND t.target_kind='mapping_group'`, [summary.snapshot]);
    expect(Object.fromEntries(stored.rows.map(row => [row.listing_product_name, row.unfinished_order_count])))
      .toEqual({ "섞임": "6", "없음": null, "기한을 모름": "1" });
    // 수를 확인하지 못한 행은 모름이고 0이 아니다. 스냅샷 행은 고칠 수 없어 시험에서만 trigger를 끈다.
    await v.build(() => pg.setup.query("UPDATE read_snapshot_tasks t SET waiting_order_count=NULL,earliest_shipping_due_at=NULL FROM read_snapshot_tokens k WHERE k.snapshot_id=t.snapshot_id AND k.id=$1", [summary.snapshot]));
    const unknown = (await tasksOf(o.token, summary.snapshot)).filter(task => task.relation === "unlinked_sale");
    expect(unknown.map(task => task.detail)).toEqual(Array(3).fill({ waitingOrderCount: null, earliestShippingDeadline: null }));
  });

  it("연결 확인의 지금 값은 읽었을 때만 주고, 빈 옵션은 읽었더니 없던 것이다 (R447)", async () => {
    const { named: task, detail } = await seeded("연결 확인", async v => {
      const good = await v.remote("읽은 몰"), failed = await v.remote("읽지 못한 몰");
      await pg.setup.query("UPDATE collection_checkpoints SET last_observed_at=now() WHERE operation_kind='product.list' AND scope_id=(SELECT s.id FROM execution_scopes s JOIN channel_connections c ON c.id=s.connection_id WHERE c.sales_source_id=$1)", [failed]);
      await listed(v, good, "읽은 이름"); await listed(v, good, "옵션 없음", { option_text_raw: "" }); await listed(v, failed, "마지막 읽기 실패", { option_text_raw: "" });
      await listed(v, good, "목록에서 사라짐", { missing_since: hours(-1) }); await listed(v, good, "읽은 적 없음", { observed_at: null });
    });
    expect(detail("읽은 이름").connectionCheck).toEqual({ reason: null, productName: { before: null, now: "읽은 이름" }, optionName: { before: null, now: "기본" } });
    expect(detail("옵션 없음").connectionCheck).toEqual({ reason: null, productName: { before: null, now: "옵션 없음" }, optionName: { before: null, now: "" } });
    for (const name of ["마지막 읽기 실패", "목록에서 사라짐", "읽은 적 없음"]) expect(detail(name).connectionCheck, name).toBeNull();
    expect(task("읽은 이름")).toMatchObject({ badgeKind: "connection_check", salesChannels: [{ name: "읽은 몰" }], detail: { waitingOrderCount: 0, earliestShippingDeadline: null } });
  });

  it("연결 확인의 지금 이름은 홈이 최근 값으로 보는 읽기에서만 준다 (R471)", async () => {
    const broken: [string, string][] = [["끊긴 연결", "UPDATE channel_connections SET revoked_at=now() WHERE sales_source_id=$1"], ["재인증이 필요한 연결", "UPDATE channel_connections SET state='재인증필요' WHERE sales_source_id=$1"],
      ["성공한 적 없음", "UPDATE collection_checkpoints SET last_success_at=NULL WHERE operation_kind='product.list' AND scope_id=(SELECT s.id FROM execution_scopes s JOIN channel_connections c ON c.id=s.connection_id WHERE c.sales_source_id=$1)"],
      ["마지막 읽기 실패", "UPDATE collection_checkpoints SET last_observed_at=now() WHERE operation_kind='product.list' AND scope_id=(SELECT s.id FROM execution_scopes s JOIN channel_connections c ON c.id=s.connection_id WHERE c.sales_source_id=$1)"],
      ["끝까지 읽지 못함", "UPDATE collection_checkpoints SET window_to=now() WHERE operation_kind='product.list' AND scope_id=(SELECT s.id FROM execution_scopes s JOIN channel_connections c ON c.id=s.connection_id WHERE c.sales_source_id=$1)"]];
    const { detail } = await seeded("최근 값", async v => {
      for (const [name, change] of broken) { const source = await v.remote(name); await pg.setup.query(change, [source]); await listed(v, source, name); }
      // 만료가 가까운 연결은 아직 살아 있다. 다른 읽기가 실패한 것은 상품 목록과 상관이 없다.
      const soon = await v.remote("곧 만료", false); await pg.setup.query("UPDATE channel_connections SET state='만료임박' WHERE sales_source_id=$1", [soon]); await listed(v, soon, "곧 만료");
    });
    for (const [name] of broken) expect(detail(name).connectionCheck, name).toBeNull();
    expect(detail("곧 만료").connectionCheck).toEqual({ reason: null, productName: { before: null, now: "곧 만료" }, optionName: { before: null, now: "기본" } });
  });
  it("연결 확인의 기한은 기다리는 주문이나 켜진 발주 시각에서 알 때만 말한다", async () => {
    const { named: task } = await seeded("연결 확인 기한", async v => {
      const farm = await v.supplier("시각 공급처"), schedule = await v.put("product_schedules", { supplier_id: farm, timezone: "Asia/Seoul", enabled: true, revision: 0 }); await v.put("schedule_slots", { schedule_id: schedule, local_time: "10:00", weekdays: 127 });
      const make = async (name: string, due: Date | null, shipping: Date | null, scheduled = false) => {
        const { option } = await v.product(name, scheduled ? { default_supplier_id: farm, default_schedule_id: schedule } : {}), listing = await v.listing(name, "재확인필요", option); await order(v, listing, shipping); await v.exception("listing", listing, "상품", due, false);
      };
      await make("주문의 기한", null, dayEnd(2)); await make("발주 시각", kstAt(1, 10), dayEnd(2), true); await make("종류를 모름", hours(50), dayEnd(2)); await make("기한을 모름", null, null);
    });
    expect(task("주문의 기한")).toMatchObject({ dueAt: dayEnd(2).toISOString(), deadline: { kind: "shipping", when: when(dayEnd(2), true) } });
    expect(task("발주 시각").deadline).toEqual({ kind: "dispatch_schedule", when: when(kstAt(1, 10)) });
    expect(task("종류를 모름")).toMatchObject({ dueAt: hours(50).toISOString(), deadline: null }); expect(task("기한을 모름")).toMatchObject({ dueAt: null, deadline: null });
  });

  it("비어 있는 칸은 순서대로 모두 주고 첫 칸이 배지다", async () => {
    const { named: task, detail } = await seeded("빠진 칸", async v => {
      const farm = await v.supplier("칸 공급처");
      for (const [name, more] of [["모두", {}], ["공급처는 있음", { default_supplier_id: farm }]] as const) { const listing = await v.listing(name, "연결됨", (await v.product(name, more)).option); await order(v, listing, dayEnd(1)); await v.exception("listing", listing, "상품", dayEnd(1), true); }
    });
    expect(task("모두").badgeKind).toBe("missing_supplier"); expect(detail("모두").missingFields).toEqual(["supplier", "order_time", "sku"]);
    expect(task("공급처는 있음").badgeKind).toBe("missing_order_time"); expect(detail("공급처는 있음").missingFields).toEqual(["order_time", "sku"]);
    for (const name of ["모두", "공급처는 있음"]) expect(detail(name)).not.toHaveProperty("waitingOrderCount");
  });
});

describe("품절, 송장, 발주서, 수집", () => {
  it("공급처와 송장, 겹친 번호, 올린 시각을 확인한 만큼만 준다", async () => {
    const ids: Record<string, string> = {};
    const { named: task, detail, tasks } = await seeded("송장과 품절", async v => {
      const farm = ids.farm = await v.supplier("송장 농장"), own = await v.supplier("우리 창고", { kind: "self" });
      const make = async (name: string, state: string, category: string, { supplier = null as string | null, batch = null as string | null, channel = "manual" } = {}) => {
        const order = await v.order((await v.product(name)).option, state, { run: { supplier_id: supplier } }); if (batch) await v.batch(batch, [order], past(), "전달됨", { ...sent, channel_snapshot: channel });
        await v.exception("fulfillment", order.run, category, null, false); return order;
      };
      const soldOut = await make("품절", "공급사불가", "발주", { batch: farm }); await event(v, "fulfillment_id", soldOut.run, "TRN-ORD-17", "공급사불가", hours(-8));
      const line = (await pg.setup.query("SELECT id,batch_id FROM po_lines WHERE fulfillment_id=$1", [soldOut.run])).rows[0]; await reply(v, soldOut.item, "out_of_stock", hours(-7), { line_id: line.id, batch_id: line.batch_id });
      await make("시각을 모르는 품절", "공급사불가", "발주", { supplier: farm }); await make("직접 정한 품절", "공급사불가", "발주", { supplier: own }); await make("공급처를 모르는 품절", "공급사불가", "발주");
      const twin = await make("겹친 송장", "송장오류", "송장", { batch: farm }), other = await v.order((await v.product("다른 주문")).option, "발송처리완료"); ids.other = other.item;
      await shipment(v, twin.run, "200000000001"); await shipment(v, other.run, "200000000001"); const old = await v.order((await v.product("고친 옛 번호")).option, "송장수령"); await shipment(v, old.run, "200000000001", { superseded_at: hours(-1) });
      // 지금 공급처가 아니라 그 발주를 전한 길로 정한다.
      await shipment(v, (await make("직접 보낸 송장", "송장오류", "송장", { supplier: farm, batch: farm, channel: "self" })).run, "200000000002"); await make("송장을 모름", "송장오류", "송장");
      const fixed = await make("고친 송장", "송장오류", "송장", { batch: farm }); await shipment(v, fixed.run, "200000000008", { superseded_at: hours(-1) }); await shipment(v, fixed.run, "200000000009", { revision: 2 });
      await shipment(v, (await make("옛 송장만 가리킴", "송장오류", "송장", { batch: farm })).run, "200000000007", { superseded_at: hours(-1) });
      const uploaded = await make("올린 송장", "반영확인필요", "송장", { batch: farm }), up = await shipment(v, uploaded.run, "200000000003", { source: "합성 원천" });
      for (const [kind, at] of [["shipment.write", hours(-5)], ["shipment.update", hours(-4)]] as const) {
        const job = await v.put("jobs", { kind, read_write: "write", method: "합성", execution_location: "합성", scheduled_at: at, available_at: at, idempotency_key: randomUUID(), policy_revision: "합성", state: "결과확인필요" }); await v.put("job_input_targets", { job_id: job, input_revision: 1, order_item_id: uploaded.item, item_revision: 0, fulfillment_id: uploaded.run, shipment_id: up });
        for (const [sequence, started] of [[1, at], [2, hours(-1)]] as const) await v.put("job_attempts", { job_id: job, sequence, lease_id: randomUUID(), lease_generation: 1, recovery_epoch: 1, not_after: hours(1), started_at: started });
      }
      await make("올린 때를 모름", "반영확인필요", "송장", { batch: farm }).then(value => shipment(v, value.run, "200000000004"));
      const silent = await v.order((await v.product("응답 없음")).option, "발주전송됨"); await v.exception("batch", await v.batch(farm, [silent], past(), "무응답", sent), "발주", null, false);
      const blank = await v.order((await v.product("발주서 빈칸")).option, "발주대기", { run: { supplier_id: own } }); await v.exception("order_item", blank.item, "발주", null, false, { kind: "template_required_missing", supplier_id: farm });
    });
    const farm = named(ids.farm!, "송장 농장");
    expect(detail("품절")).toEqual({ orderNumber: null, supplier: farm, supplierAnswer: answer("answered", "out_of_stock", hours(-7)) });
    expect(detail("시각을 모르는 품절")).toMatchObject({ supplier: farm, supplierAnswer: answer("answered", "out_of_stock") }); expect(detail("공급처를 모르는 품절").supplier).toBeNull();
    expect(detail("직접 정한 품절")).toEqual({ orderNumber: null, supplierAnswer: answer("self_ship") });
    expect(detail("겹친 송장")).toMatchObject({ supplier: farm, shipment: { trackingNumber: "200000000001" }, trackingIssue: { reason: "duplicate", sentBy: "unregistered_supplier", duplicates: [{ orderItemId: ids.other, orderNumber: null, uploaded: true }] } });
    expect(detail("직접 보낸 송장")).toMatchObject({ trackingIssue: { reason: null, sentBy: "seller", duplicates: null } });
    // 앱으로 알릴 수 없는 까닭은 sentBy와 짝이다. 직접 보냈으면 없고, 공급처를 알면 거짓, 모르면 둘 다 모름이다.
    expect(detail("겹친 송장").sentOutsideConnection).toBe(false);
    for (const field of ["supplier", "supplierAnswer", "sentOutsideConnection"]) expect(detail("직접 보낸 송장")).not.toHaveProperty(field);
    expect(detail("송장을 모름")).toEqual({ orderNumber: null, supplier: null, shipment: null, trackingIssue: { reason: null, sentBy: null, duplicates: null }, sentOutsideConnection: null });
    // 고쳐진 옛 송장을 지금 송장이라고 하지 않는다.
    expect(detail("고친 송장").shipment).toMatchObject({ trackingNumber: "200000000009", shipmentRevision: 2 }); expect(detail("옛 송장만 가리킴")).toMatchObject({ supplier: farm, shipment: null });
    // 다시 올렸으면 가장 나중 작업을 시작한 때다. 계약에 없는 원천은 지어내지 않고 필드를 뺀다.
    expect(detail("올린 송장").shipment).toEqual({ carrierCode: "CJGLS", trackingNumber: "200000000003", receivedAt: hours(-3).toISOString(), shipmentRevision: 1, orderRevision: 0, uploadedAt: hours(-4).toISOString() });
    expect(detail("올린 때를 모름").shipment).toMatchObject({ uploadedAt: null }); expect(detail("올린 송장")).not.toHaveProperty("supplier");
    expect(detail("응답 없음")).toEqual({ supplier: farm }); expect(task("응답 없음")).not.toHaveProperty("salesChannels");
    expect(detail("발주서 빈칸").supplier).toEqual(farm);
    // 다음 발주는 빈칸을 채울 주문에만 있다. 값은 home-v2-excluded가 본다.
    expect(tasks.filter(value => value.detail?.nextDispatch).map(value => value.badgeKind)).toEqual(["order_sheet_blank"]);
    // 이번에 확인하지 못하는 값은 모름으로도 지어내지 않고 필드를 뺀다.
    for (const value of tasks) for (const field of ["templateMissingColumns", "priorReturn", "recipientMasked", "inspection", "supplyLink"]) expect(value.detail ?? {}).not.toHaveProperty(field);
  });

  it("수집 할 일은 읽기 기록을 확인했을 때만 마지막 시각을 주고, 한 번도 성공하지 않은 것과 가른다", async () => {
    const { o, summary, tasks } = await seeded("수집 시각", async (v, owner) => {
      for (const [label, good] of [["성공한 몰", true], ["처음인 몰", false]] as const) {
        const source = await v.remote(label, good), connection = (await pg.setup.query("SELECT id FROM channel_connections WHERE sales_source_id=$1", [source])).rows[0].id;
        await v.exception("connection", connection, "연결·실행기", null, false, { kind: "collection_delayed", read_operation_kind: "order.collect" });
      }
      const old = (await pg.setup.query("SELECT id FROM channel_connections WHERE seller_id=$1 AND sales_source_id NOT IN (SELECT id FROM sales_sources WHERE label IN ('성공한 몰','처음인 몰'))", [owner.sellerId])).rows[0].id;
      await v.exception("connection", old, "연결·실행기", null, false, { kind: "collection_delayed", read_operation_kind: "order.collect" });
    });
    const of = (name: string) => tasks.find(task => task.salesChannels?.[0]?.name === name)!;
    expect(of("성공한 몰").detail).toEqual({ lastCollectedAt: hours(-1).toISOString() }); expect(of("처음인 몰").detail).toEqual({ lastCollectedAt: null });
    const unknown = tasks.filter(task => task.relation === "unrelated" && !task.detail); expect(unknown).toHaveLength(1);
    const stored = (await pg.setup.query("SELECT t.facts_version FROM read_snapshot_tasks t JOIN read_snapshot_tokens k ON k.snapshot_id=t.snapshot_id WHERE k.id=$1 AND t.id=$2", [summary.snapshot, unknown[0]!.id])).rows;
    expect(stored).toEqual([{ facts_version: null }]); expect(o.sellerId).toBeTruthy();
  });
});

it("쪽을 넘기는 사이 원천이 바뀌어도 고정한 상세는 그대로이고 쪽 크기와 무관하다", async () => {
  const { o, v, summary, tasks } = await seeded("쪽 사이", async v => {
    const farm = await v.supplier("쪽 농장");
    for (let index = 0; index < 4; index++) await cancel(v, `답 ${index}`, "발주전송됨", "판매자확인필요", "TRN-CAN-06", { supplier: farm });
    const listing = await v.listing("쪽 판매", "발견됨"); await v.order(null, "매칭필요", { due: dayEnd(1), item: { listing_id: listing } });
  });
  const values = (rows: Task[]) => rows.map(({ id, detail, listing, salesChannels }) => ({ id, detail, listing, salesChannels }));
  expect(values(await tasksOf(o.token, summary.snapshot, http, 50))).toEqual(values(tasks));
  await v.build(async () => {
    const other = await v.supplier("바뀐 공급처");
    await pg.setup.query("UPDATE claims SET cancel_state='판매처처리가능' WHERE seller_id=$1", [o.sellerId]); await pg.setup.query("UPDATE purchase_orders SET supplier_id=$2 WHERE seller_id=$1", [o.sellerId, other]);
    await pg.setup.query("UPDATE sales_listings SET product_name_raw='바뀐 이름' WHERE seller_id=$1", [o.sellerId]); await pg.setup.query("UPDATE order_items SET dispatch_due_at=NULL WHERE seller_id=$1", [o.sellerId]);
  });
  expect(values(await tasksOf(o.token, summary.snapshot))).toEqual(values(tasks));
});

it("다른 판매자의 같은 송장번호와 공급처는 섞이지 않는다", async () => {
  const seed = async (label: string) => seeded(label, async v => {
    const order = await v.order((await v.product(`${label} 상품`)).option, "송장오류"); await v.batch(await v.supplier(`${label} 공급처`), [order], past(), "전달됨", sent); await shipment(v, order.run, "300000000001"); await v.exception("fulfillment", order.run, "송장", null, false);
  });
  const mine = await seed("내 가게"), theirs = await seed("남의 가게");
  expect(mine.tasks[0]!.detail).toMatchObject({ supplier: { name: "내 가게 공급처" }, trackingIssue: { reason: null, duplicates: null } });
  expect(JSON.stringify(theirs.tasks)).not.toContain("내 가게");
});

describe("만드는 서버가 아직 없는 할 일의 읽는 길", () => {
  /** 클레임이 끝난 뒤의 두 할 일(DB.md §30.11)과 안전재고 부족은 원천이 없어 읽은 할 일에 더한다. */
  class With extends HomeReadRepository {
    readonly extra: (facts: Parameters<HomeReadRepository["load"]>[1]) => TaskFact[];
    constructor(extra: With["extra"]) { super(); this.extra = extra; }
    override async load(...args: Parameters<HomeReadRepository["load"]>): Promise<HomeFacts> { const facts = await super.load(...args); return { ...facts, gaps: [], tasks: [...facts.tasks, ...this.extra(args[1])] }; }
  }
  const read = async (label: string, build: (v: Values) => Promise<void>, extra: With["extra"]) => {
    const server = await readProviderHttp(pg, new ReadProvider(undefined, new With(extra))); servers.push(server);
    return seeded(label, build, server);
  };
  const followup = (item: string, claim: string, evidence: string, products: string[], task: "shipment_resume_notice" | "send_back_to_customer", values: Partial<TaskValues>): TaskFact => ({ action: task, kind: "order_item", target: item, operation: null, category: "클레임", urgent: false, dueAt: null,
    relation: "product", products, exceptions: [evidence], listings: [], jobs: [], values: { ...unknownValues(), claimTask: task, claimId: claim, ...values } });

  it("돌려보내기의 공급처는 답이 아니라 물건을 보낸 길로 정한다 (R446)", async () => {
    const made: { name: string; item: string; claim: string; evidence: string; values: Partial<TaskValues> }[] = []; let farm = "";
    const { detail, named: task } = await read("돌려보내기", async v => {
      farm = await v.supplier("물건이 있는 농장");
      const back: Partial<TaskValues> = { badgeKind: "return_check", claimType: "return", claimState: "거부완료", claimShipped: true }, selfShip = { state: "self_ship", result: null, answeredAt: null } as const, stopped = { state: "answered", result: "out_of_stock", answeredAt: null } as const;
      for (const [name, values] of [["직접 보낸 물건", { ...back, sendBackSelfShip: true, supplierAnswer: stopped }], ["공급처에 있는 물건", { ...back, supplierId: farm, supplierAnswer: selfShip }], ["보낸 길을 모름", { ...back, supplierAnswer: selfShip }]] as [string, Partial<TaskValues>][]) {
        const order = await v.order((await v.product(name)).option, "발송처리완료"), claim = await v.claim(order.item, "return", "거부완료", null, null, { closed_at: hours(-1) }); made.push({ name, item: order.item, claim, evidence: await v.exception("order_item", order.item, "클레임", null, false), values });
        if (name === "직접 보낸 물건") await v.put("order_recipients", { order_item_id: order.item, privacy_state: "가림", mask_due_at: hours(-2), masked_at: hours(-1) });
        if (name === "공급처에 있는 물건") await v.put("order_recipients", { order_item_id: order.item, privacy_state: "보관", encrypted_address: Buffer.from("합성 주소") });
      }
      const resume = await v.order((await v.product("다시 보내기")).option, "출고중지됨"), claim = await v.claim(resume.item, "cancel", "고객철회됨", null, null, { closed_at: hours(-1) });
      made.push({ name: "다시 보내기", item: resume.item, claim, evidence: await v.exception("order_item", resume.item, "클레임", null, false), values: { badgeKind: "cancel_check", claimType: "cancel", claimState: "고객철회됨", claimShipped: false, supplierId: farm, sentOutsideConnection: true } });
    }, facts => made.map(({ name, item, claim, evidence, values }) => followup(item, claim, evidence, [facts.products.find(product => product.name === name)!.id], name === "다시 보내기" ? "shipment_resume_notice" : "send_back_to_customer", values)));
    // 물건은 직접 보냈는데 답은 다른 공급처의 것이면 공급처 줄이 없고, 물건이 공급처에 있으면 지금 이행이 직접 출고여도 그 공급처다.
    expect(detail("직접 보낸 물건")).not.toHaveProperty("supplier"); expect(detail("공급처에 있는 물건").supplier).toEqual(named(farm, "물건이 있는 농장")); expect(detail("보낸 길을 모름").supplier).toBeNull();
    expect([detail("직접 보낸 물건"), detail("공급처에 있는 물건"), detail("보낸 길을 모름")].map(value => value.recipientMasked)).toEqual([true, false, null]);
    expect(detail("다시 보내기")).toMatchObject({ claimTask: "shipment_resume_notice", claimState: "고객철회됨", supplier: { name: "물건이 있는 농장" }, sentOutsideConnection: true });
    for (const { name, claim } of made) { expect(detail(name).claimId).toBe(claim); expect(detail(name)).not.toHaveProperty("supplierAnswer"); expect(task(name)).toMatchObject({ urgent: false, deadline: null, group: "stock_claim" }); }
  });
  it("돌려보내기와 다시 보내기의 대상 상품주문을 찾지 못하면 요청 전체를 같은 오류로 거절한다", async () => {
    const made: { item: string; product: string; claim: string; evidence: string; kind: "send_back_to_customer" | "shipment_resume_notice"; values: Partial<TaskValues> }[] = [];
    const { o, v, summary, tasks } = await read("대상 상품주문이 사라진 할 일", async v => {
      for (const back of [true, false]) {
        const { product, option } = await v.product(back ? "돌려보내기 상품" : "다시 보내기 상품");
        const { item } = await v.order(option, back ? "발송처리완료" : "출고중지됨");
        const claim = await v.claim(item, back ? "return" : "cancel", back ? "거부완료" : "고객철회됨", null, null, { closed_at: hours(-1) });
        made.push({ item, product, claim, evidence: await v.exception("order_item", item, "클레임", null, false),
          kind: back ? "send_back_to_customer" : "shipment_resume_notice", values: back
            ? { badgeKind: "return_check", claimType: "return", claimState: "거부완료", claimShipped: true }
            : { badgeKind: "cancel_check", claimType: "cancel", claimState: "고객철회됨", claimShipped: false } });
      }
    }, () => made.map(({ item, claim, evidence, product, kind, values }) => followup(item, claim, evidence, [product], kind, values)));
    expect(tasks.map(task => task.processingAction)).toEqual(expect.arrayContaining(made.map(row => row.kind)));
    for (const row of made) {
      const task = tasks.find(task => task.processingAction === row.kind)!;
      // 저장한 할 일의 대상 한 건만 없는 상태를 재현한다. 같은 쪽의 다른 할 일은 유효하다.
      await v.build(() => pg.setup.query("UPDATE read_snapshot_tasks SET target_id=$2 WHERE id=$1", [task.id, randomUUID()]));
      const response = await http.get(`/home/tasks?homeSnapshot=${summary.snapshot}`, o.token);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ status: 400, code: "INVALID_CURSOR" });
      await v.build(() => pg.setup.query("UPDATE read_snapshot_tasks SET target_id=$2 WHERE id=$1", [task.id, row.item]));
    }
  });
  it("안전재고 부족의 추천 수량은 모름이다", async () => {
    let evidence = "";
    const { named: task } = await read("안전재고", async v => { await v.product("감귤", {}, { name: "부족 옵션" }); evidence = await v.exception("order_item", randomUUID(), "발주", null, false); }, facts => {
      const option = facts.options.find(value => value.name === "부족 옵션")!;
      return [{ action: "inventory_low_stock", kind: "sale_option", target: option.id, operation: null, category: "발주·상품", urgent: false, dueAt: null, relation: "product", products: [option.product_id], exceptions: [evidence], listings: [], jobs: [], values: { ...unknownValues(), badgeKind: "low_stock" } }];
    });
    expect(task("감귤")).toMatchObject({ taskKind: "inventory_low_stock", badgeKind: "low_stock", recommendedOrderQuantity: null }); expect(task("감귤")).not.toHaveProperty("salesChannels");
  });

  it("거래처 상품의 지금 값을 읽지 못하면 바뀐 내용을 지어내지 않고 모름으로 준다 (R447)", async () => {
    const evidence: string[] = [];
    const { detail, named: task } = await read("거래처 상품", async v => { for (const name of ["바뀐 상품", "끊긴 상품"]) { await v.product(name, {}, { name: `${name} 옵션` }); evidence.push(await v.exception("order_item", randomUUID(), "발주", null, false)); } },
      facts => (["supply_product_reconfirmation", "supply_connection_removed"] as const).map((action, index) => {
        const option = facts.options.find(value => value.name === `${["바뀐 상품", "끊긴 상품"][index]} 옵션`)!;
        return { action, kind: "sale_option", target: option.id, operation: null, category: "발주·상품", urgent: false, dueAt: null, relation: "product", products: [option.product_id], exceptions: [evidence[index]!], listings: [], jobs: [],
          values: { ...unknownValues(), badgeKind: action === "supply_connection_removed" ? "supply_connection_removed" : "supply_product_changed" } };
      }));
    for (const [name, kind] of [["바뀐 상품", "supply_product_reconfirmation"], ["끊긴 상품", "supply_connection_removed"]] as const) { expect(detail(name), name).toEqual({ supplyLink: null }); expect(task(name).taskKind).toBe(kind); }
  });
});
