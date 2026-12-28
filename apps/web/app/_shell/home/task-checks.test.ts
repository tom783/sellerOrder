import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as checks from "../../../../../tests/e2e/task-check-data.ts";
import * as data from "../../../../../tests/e2e/task-kind-data.ts";
import { homeTaskSchema } from "../home-api.ts";
import { changedWords } from "./changed-words.ts";
import { marketplaceStateRow } from "./claim-check-tasks.tsx";
import type { DetailTask } from "./product-tasks.ts";
import { taskDue } from "./task-format.ts";
import { taskKindView } from "./task-kinds.tsx";

const now = Date.parse("2026-12-24T14:20:00+09:00"), unread = { status: "failed" } as const;
type Detail = NonNullable<DetailTask["detail"]>;
const read = (task: object, patch: Partial<DetailTask> = {}, detail: Partial<Detail> = {}) => { const value = homeTaskSchema.parse(task) as DetailTask; return { ...value, ...patch, detail: { ...value.detail, ...detail } }; };
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replaceAll("&quot;", '"').trim();
/** 그 할 일의 까닭 글과 정보 줄. 따로 읽는 값은 아직 확인 중이다. */
function shown(task: DetailTask) {
  const productId = task.products[0]?.productId ?? null, html = renderToStaticMarkup(createElement(taskKindView(task).Body, { task, productId, product: unread, recent: unread, single: true, now, round: 0, fresh: false }));
  return { html, reason: plain(/class="task-reason"[^>]*>(.*?)<\/p>/.exec(html)![1]!), icon: /class="task-reason"[^>]*><span class="menu-icon menu-icon-(\S+?)"/.exec(html)?.[1],
    rows: Object.fromEntries([...html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g)].map(row => [row[1], plain(row[2]!)])) };
}
const deadline = (kind: "shipping" | "dispatch_schedule" | "cancel_claim" | "exchange_claim") => ({ deadline: { kind, when: { precision: "date" as const, date: "2026-12-26", at: null } } });
const unknown = "확인 못 함";

describe("확인할 일의 상세(T277-257)", () => {
  it("까닭과 정보 줄이 확정 글과 순서대로다", () => {
    const top = (name: string, option: string) => ({ "처리할 일": `${name} · 1건`, "판매 옵션": option, "판매채널": "토스쇼핑" });
    const cases: [object, string, string, object][] = [
      [checks.supplyChanged, "거래처 상품이 바뀌었어요. 맞는지 확인해 주세요", "products", { "처리할 일": "거래처 상품 바뀜 · 1건", "판매 옵션": "찰옥수수 / 10개", "거래처": "강원예시식품", "바뀐 내용": "1팩 10개 → 1팩 5개", "기다리는 주문": "2건", "가장 이른 발송 기한": "12월 26일(토)" }],
      [checks.supplyRemoved, "거래처 상품 연결이 끊겨 발주할 수 없어요", "products", { "처리할 일": "거래처 상품 연결 끊김 · 1건", "판매 옵션": "메밀국수 / 800g", "거래처": "강원예시식품", "끊긴 때": "오늘 11:20 · 거래처가 끊음", "기다리는 주문": "3건", "가장 이른 발송 기한": "12월 26일(토)" }],
      [checks.connectionRenamed, "판매처에서 상품 이름이나 옵션이 바뀌었어요. 연결이 맞는지 확인해 주세요", "products", { ...top("연결 확인", "곶감 / 1kg"), "판매처 옵션": "곶감 / 1kg → 반건시 / 1kg", "기다리는 주문": "1건", "가장 이른 발송 기한": "12월 26일(토)" }],
      [checks.productRemoved, "연결된 내 상품이 삭제됐어요. 다른 상품에 연결해 주세요", "products", { "처리할 일": "연결 확인 · 1건", "판매처 옵션": "반건시 / 1kg", "판매채널": "토스쇼핑", "연결됐던 상품": "상주 곶감 1kg · 곶감 / 1kg", "기다리는 주문": "1건", "가장 이른 발송 기한": "12월 26일(토)" }],
      [checks.trackingFormat, "송장번호의 자릿수나 글자가 맞지 않아요. 공급처에 다시 넣어 달라고 요청했어요. 직접 고쳐도 돼요", "sales", { ...top("송장 확인", "한우 국거리 / 300g"), "주문번호": "TS-100258", "공급처": "강원예시식품", "연락처": unknown, "받은 송장": "예시택배 12345678901 · 오늘 13:40", "발송 기한": "오늘 17:00" }],
      [checks.trackingDuplicate, "같은 송장번호가 다른 주문에도 있어요. 공급처에 확인하고 고쳐 주세요", "sales", { ...top("송장 확인", "건멸치 / 1kg"), "주문번호": "TS-100260", "공급처": "통영예시수산", "연락처": unknown, "받은 송장": "예시택배 123456789013 · 오늘 11:32", "겹친 주문": "TS-100254 이 주문의 송장이 틀렸을 수도 있어요", "발송 기한": "12월 26일(토)" }],
      [checks.trackingApply, "판매처에 송장이 올라갔는지 확인하지 못했어요. 판매처에서 확인해 주세요", "sales", { ...top("송장 반영 확인", "도라지배즙 / 30포"), "주문번호": "TS-100263", "송장": "예시택배 123456789024", "올린 시각": "오늘 11:05", "발송 기한": "12월 26일(토)" }],
      [checks.cancelWhileSending, "발주를 보냈는지 확인하고 있어요. 급하면 공급처에 받았는지 물어봐 주세요", "sales", { ...top("취소 확인", "특상 / 3kg"), "주문번호": "TS-100243", "공급처": "해남예시농산", "연락처": unknown, "취소 처리 기한": "오늘 17:30" }],
      [checks.alreadyShipped, "이미 보낸 주문이에요. 판매처에서 취소를 거부하는 것을 권해요. 거부가 확인되면 송장을 이어서 올려요", "sales", { ...top("취소 확인", "손질 은갈치 / 4토막"), "주문번호": "TS-100266", "공급처 답": "이미 보냄 · 오늘 13:10", "송장": "예시택배 123456789035", "취소 처리 기한": "오늘 17:30" }],
      [checks.canceledShipment, "취소된 주문인데 물건이 나갔어요. 반송을 처리해 주세요", "sales", { ...top("취소 확인", "생굴 / 1kg"), "주문번호": "TS-100268", "공급처": "통영예시수산", "연락처": unknown, "송장": "예시택배 123456789046" }],
      [checks.claimCheckCancel, "취소로 끝난 주문인데 판매처에서는 취소되지 않은 것으로 보여요. 판매처에서 확인해 주세요", "sales", { ...top("취소 확인", "한라봉 / 2kg"), "주문번호": "TS-100271", "판매처 상태": "확인 중", "처리 기한": "12월 26일(토) 18:00" }],
      [checks.claimCheckExchange, "판매처에서 교환이 끝난 것으로 보여요. 판매처에서 확인해 주세요재발송을 이미 보냈어요. 공급처에 직접 확인해 주세요", "sales", { ...top("교환 확인", "굴비 / 10마리"), "주문번호": "TS-100277", "공급처": "통영예시수산", "연락처": unknown, "판매처 상태": "확인 중" }],
    ];
    for (const [task, reason, icon, rows] of cases) {
      const value = shown(read(task)), name = (task as { id: string }).id;
      expect([value.reason, value.icon, value.rows], name).toEqual([reason, icon, rows]);
      expect(Object.keys(value.rows), name).toEqual(Object.keys(rows));
      // 서버가 없는 버튼과 칸은 없다.
      expect(value.html, name).not.toMatch(/<(button|a|input|select)\b/);
    }
  });
  it("거래처 상품의 지금 값이 없어졌으면 화살표로 끝내지 않고 그 변경을 뺀다. 계약이 어느 칸인지 주지 않는다", () => {
    const changed = (...changes: { before: string | null; now: string }[]) => shown(read(checks.supplyChanged, {}, { supplyLink: { changes } })).rows["바뀐 내용"];
    expect(changed({ before: "1팩 10개", now: "1팩 5개" }, { before: "냉장", now: "" })).toBe("1팩 10개 → 1팩 5개");
    for (const now of ["", " "]) expect(changed({ before: "냉장", now }), JSON.stringify(now)).toBeUndefined();
    // 없던 것이 생겼으면 지금 값만 적는다.
    expect(changed({ before: "", now: "냉장" })).toBe("냉장");
  });
  it("판매처 옵션이 없어졌거나 없던 것이 생겼으면 옵션 없음이라 적고, 전을 모르거나 그대로면 화살표가 없다(R447)", () => {
    const option = (before: string | null, now: string) => shown(read(checks.connectionRenamed, {}, { connectionCheck: { reason: "renamed", productName: { before: "상주 곶감", now: "상주 반건시" }, optionName: { before, now } } })).rows["판매처 옵션"];
    expect([option("빨강 / L", ""), option("빨강 / L", " "), option("", "빨강 / L"), option(null, ""), option("", ""), option("빨강 / L", "빨강 / L")])
      .toEqual(["빨강 / L → 옵션 없음", "빨강 / L → 옵션 없음", "옵션 없음 → 빨강 / L", "옵션 없음", "옵션 없음", "빨강 / L"]);
    // 상품명이 비어 있는 때의 글은 정하지 않아 줄을 뺀다.
    expect(shown(read(checks.connectionRenamed, {}, { connectionCheck: { reason: "renamed", productName: { before: "상주 곶감", now: "" } } })).rows["판매처 상품명"]).toBeUndefined();
    // 옵션이 바뀌지 않아 받지 않았으면 없다고 적지 않는다.
    expect(shown(read(checks.connectionRenamed, {}, { connectionCheck: { reason: "renamed", productName: { before: "상주 곶감", now: "상주 반건시" } } })).rows["판매처 옵션"]).toBeUndefined();
  });
  it("이미 출고됨은 판매처에서 발송 처리되지 않은 것이 확인됐을 때만 송장을 이어서 올린다고 하고, 발송 처리됐으면 발송 기한으로 채우지 않는다", () => {
    const after = (marketplaceDispatched: boolean | null, patch = {}) => { const value = shown(read(checks.alreadyShipped, patch, { marketplaceDispatched })); return [value.reason, Object.entries(value.rows).at(-1)]; };
    const refuse = "이미 보낸 주문이에요. 판매처에서 취소를 거부하는 것을 권해요", upload = `${refuse}. 거부가 확인되면 송장을 이어서 올려요`;
    const cancel = ["취소 처리 기한", "오늘 17:30"], shipping = ["발송 기한", "12월 26일(토)"], none = ["송장", "예시택배 123456789035"];
    expect([after(false), after(true), after(null)]).toEqual([[upload, cancel], [refuse, cancel], [refuse, cancel]]);
    expect([after(false, deadline("shipping")), after(true, deadline("shipping")), after(null, deadline("shipping"))]).toEqual([[upload, shipping], [refuse, none], [refuse, shipping]]);
    expect([after(null, { deadline: null }), after(true, { deadline: null })]).toEqual([[refuse, none], [refuse, none]]);
  });
  it("공급처 답은 물은 적이 없으면 송장을 받은 때를 적고, 판매처에서 읽은 송장이나 직접 보낸 주문은 공급처가 답한 것으로 적지 않는다", () => {
    const { shipment } = read(checks.alreadyShipped).detail!, answer = { result: null, answeredAt: null, reasonCode: null, reasonText: null };
    const reply = (detail: Partial<Detail>) => shown(read(checks.alreadyShipped, {}, detail)).rows["공급처 답"];
    expect(reply({ supplierAnswer: { ...answer, state: "not_asked" } })).toBe("송장 받음 · 오늘 13:10");
    expect(reply({ supplierAnswer: { ...answer, state: "not_asked" }, shipment: { ...shipment!, receivedAt: null } })).toBe("송장 받음");
    expect(reply({ supplierAnswer: { ...answer, state: "not_asked" }, shipment: { ...shipment!, source: "marketplace" } })).toBeUndefined();
    expect(reply({ supplierAnswer: { ...answer, state: "self_ship" } })).toBeUndefined();
    expect(reply({ supplierAnswer: null })).toBe(unknown);
    // 송장을 읽지 못했으면 받았다고도 하지 않는다.
    for (const shipment of [null, undefined]) expect(reply({ supplierAnswer: { ...answer, state: "not_asked" }, shipment }), String(shipment)).toBe(unknown);
  });
  it("취소의 처리 기한을 모르면 발송 기한을 두고, 둘 다 모르면 줄이 없다. 교환은 처리 기한만 쓴다", () => {
    const last = (task: object, patch: object) => Object.entries(shown(read(task, patch)).rows).at(-1);
    for (const task of [checks.cancelWhileSending, data.cancelUndelivered, data.cancelUnanswered]) {
      expect(last(task, deadline("shipping")), task.id).toEqual(["발송 기한", "12월 26일(토)"]);
      expect(last(task, { deadline: null }), task.id).toEqual(["연락처", task === data.cancelUndelivered ? "확인 중" : unknown]);
    }
    expect(last(checks.claimCheckCancel, deadline("shipping"))).toEqual(["발송 기한", "12월 26일(토)"]);
    expect(last(checks.claimCheckExchange, deadline("shipping"))).toEqual(["판매처 상태", "확인 중"]);
    expect(last(checks.claimCheckExchange, deadline("exchange_claim"))).toEqual(["처리 기한", "12월 26일(토)"]);
    // 공급처가 멈춘 취소, 발주하기 전에 온 취소, 직접 보내는 주문의 취소(R426). 발송 기한이 아닌 기한으로는 채우지 않는다.
    for (const [task, before] of [[data.cancelStopped, "공급처 답"], [data.cancelBeforeOrder, "주문번호"], [data.cancelSelfShip, "주문번호"], [data.cancelSelfShipKept, "주문번호"]] as const) {
      expect(last(task, deadline("cancel_claim")), task.id).toEqual(["취소 처리 기한", "12월 26일(토)"]);
      expect(last(task, deadline("shipping")), task.id).toEqual(["발송 기한", "12월 26일(토)"]);
      for (const patch of [{ deadline: null }, deadline("dispatch_schedule")]) expect(last(task, patch)![0], task.id).toBe(before);
    }
  });
  it("직접 보낸 주문은 공급처와 연락처가 없고, 재발송을 보냈는지 모르는 교환은 보냈다고 하지 않는다", () => {
    for (const task of [checks.cancelWhileSending, checks.canceledShipment]) expect(Object.keys(shown(read(task, {}, { supplier: undefined })).rows)).not.toContain("공급처");
    expect(shown(read(checks.canceledShipment, {}, { supplier: null })).rows).toMatchObject({ "공급처": unknown, "연락처": unknown });
    const exchange = shown(read(checks.claimCheckExchange, {}, { replacement: null }));
    expect(exchange.reason).not.toContain("재발송");
    expect(Object.keys(exchange.rows)).not.toContain("공급처");
  });
  const { supplier, ...exchangeDetail } = checks.claimCheckExchange.detail!;
  it.each([
    ["필드 없음", exchangeDetail, "재발송을 이미 보냈어요", []],
    ["null", { ...exchangeDetail, supplier: null }, "재발송을 이미 보냈어요. 공급처에 직접 확인해 주세요", [["공급처", unknown]]],
    ["값 있음", { ...exchangeDetail, supplier }, "재발송을 이미 보냈어요. 공급처에 직접 확인해 주세요", [["공급처", "통영예시수산"], ["연락처", unknown]]],
  ] as const)("이미 보낸 교환 재발송의 공급처가 %s일 때의 글과 줄(R484)", (_state, detail, text, supplierRows) => {
    const result = shown(read({ ...checks.claimCheckExchange, detail }));
    const secondLine = /class="task-value-line"[^>]*>(.*?)<\/p>/.exec(result.html)?.[1] ?? "";
    expect({ text: plain(secondLine), rows: Object.entries(result.rows).filter(([label]) => label === "공급처" || label === "연락처") })
      .toEqual({ text, rows: supplierRows });
  });
  it("송장 확인은 앱이 요청한 발주에만 요청했다고 말한다 (T277-289)", () => {
    // 서버가 새 뜻의 값을 먼저 내도 지금 웹이 할 일을 그대로 읽고 맞는 글을 고른다.
    const after = (sentBy: string | null, sentOutsideConnection?: boolean | null) => shown(read({ ...checks.trackingFormat, detail: { ...checks.trackingFormat.detail, trackingIssue: { reason: "format", sentBy, duplicates: [] }, ...(sentOutsideConnection === undefined ? {} : { sentOutsideConnection }) } })).reason;
    const wrong = "송장번호의 자릿수나 글자가 맞지 않아요.", asked = "공급처에 다시 넣어 달라고 요청했어요";
    expect(after("connected_supplier", false)).toBe(`${wrong} ${asked}. 직접 고쳐도 돼요`);
    for (const outside of [true, false]) expect(after("unregistered_supplier", outside)).toBe(`${wrong} 공급처에 확인하고 고쳐 주세요`);
    expect(after("seller")).toBe(`${wrong} 확인하고 고쳐 주세요`);
    expect(after(null, null)).toBe(checks.trackingFormat.reason);
    expect(after(null, null)).not.toContain(asked);
  });
  it("송장 확인은 무엇이 틀렸는지와 누가 넣었는지를 이어 말하고, 하나라도 모르면 서버의 까닭을 보인다", () => {
    const { trackingIssue } = read(checks.trackingDuplicate).detail!;
    const after = (issue: object | null, patch: Partial<DetailTask> = {}) => shown(read(checks.trackingDuplicate, patch, { trackingIssue: issue === null ? null : { ...trackingIssue!, ...issue } }));
    expect(after({ reason: "carrier_mismatch", sentBy: "seller", duplicates: [] })).toMatchObject({ reason: "송장번호가 고른 택배사의 번호가 아닌 것으로 보여요. 확인하고 고쳐 주세요" });
    expect(Object.keys(after({ sentBy: "seller" }).rows)).not.toContain("공급처");
    for (const issue of [null, { reason: null }, { sentBy: null }]) expect(after(issue).reason).toBe("송장을 확인해 주세요.");
    const other = trackingIssue!.duplicates![0]!;
    expect(after({ duplicates: null }).rows["겹친 주문"]).toBe(unknown);
    // 판매처 주문번호가 없는 주문은 모르는 것이 아니라 적을 번호가 없는 것이다.
    expect(after({ duplicates: [{ ...other, orderNumber: null }] }).rows["겹친 주문"]).toBeUndefined();
    expect(after({}, { deadline: null }).rows["발송 기한"]).toBeUndefined();
    expect(after({}, deadline("exchange_claim")).rows["교환 처리 기한"]).toBe("12월 26일(토)");
  });
  it("겹친 주문은 누를 수 없는 번호이고, 판매처에 올라간 것이 확인된 주문 아래에만 그 송장이 틀렸을 수 있다고 적는다(R426)", () => {
    const order = (orderNumber: string, uploaded: boolean | null) => ({ orderItemId: orderNumber, orderNumber, uploaded }), issue = read(checks.trackingDuplicate).detail!.trackingIssue!;
    const after = (...duplicates: ReturnType<typeof order>[]) => { const value = shown(read(checks.trackingDuplicate, {}, { trackingIssue: { ...issue, duplicates } })); expect(value.html).not.toMatch(/<(button|a)\b/); return value.rows["겹친 주문"]; };
    expect(after(order("TS-1", true))).toBe("TS-1 이 주문의 송장이 틀렸을 수도 있어요");
    expect([after(order("TS-1", false)), after(order("TS-1", null))]).toEqual(["TS-1", "TS-1"]);
    expect(after(order("TS-1", null), order("TS-2", true), order("TS-3", false))).toBe("TS-1TS-2 이 주문의 송장이 틀렸을 수도 있어요TS-3");
  });
  it("연결 확인은 까닭마다 앞 문장이 다르고, 까닭을 모르면 서버의 까닭과 지금 값을 보인다", () => {
    const after = (connectionCheck: Detail["connectionCheck"]) => shown(read(checks.connectionRenamed, {}, { connectionCheck }));
    expect(after({ reason: "first_seen" }).reason).toBe("처음 보는 상품 이름으로 팔렸어요. 연결이 맞는지 확인해 주세요");
    expect(after({ reason: "sales_stopped" }).reason).toBe("판매처에서 판매를 멈춘 상품이에요. 연결이 맞는지 확인해 주세요");
    const value = after({ reason: null, productName: { before: null, now: "상주 반건시" }, optionName: { before: null, now: "반건시 / 1kg" } });
    expect(value).toMatchObject({ reason: "판매와 상품의 연결을 확인해 주세요.", rows: { "판매처 상품명": "상주 반건시", "판매처 옵션": "반건시 / 1kg" } });
    // 지금 이름이나 옵션을 읽지 못하면 서버는 connectionCheck를 null로 준다. 서버의 까닭만 보이고 옵션이 없다고 하지 않는다(API.md "지금 값").
    const unread = after(null);
    expect(unread.reason).toBe("판매와 상품의 연결을 확인해 주세요.");
    expect(Object.keys(unread.rows)).toEqual(["처리할 일", "판매 옵션", "판매채널", "기다리는 주문", "가장 이른 발송 기한"]);
    expect(unread.html).not.toContain("옵션 없음");
    // 머리는 내 상품이 삭제됐을 때만 연결할 상품이다.
    expect([checks.connectionRenamed, checks.productRemoved].map(task => taskKindView(read(task)).head)).toEqual([undefined, "선택한 상품 / 연결할 상품"]);
    expect(shown(read(checks.productRemoved, {}, { connectionCheck: { reason: "product_removed", previousProduct: null } })).rows["연결됐던 상품"]).toBeUndefined();
  });
  it("판매처 상태는 정한 이름으로 적고, 이름을 정하지 않은 값은 원래 값 대신 처음 보는 상태라 하며, 읽은 적이 없으면 줄이 없다(R436)", () => {
    const row = (rawState: string, patch = {}) => marketplaceStateRow({ status: "ready", data: { rawState, lastCheckedAt: "2026-12-24T04:50:00Z", ...patch } }, now);
    const names = { CLAIM_REQUESTED_CANCEL: "취소 요청", CLAIM_REJECTED_CANCEL: "취소 거절", CANCELED_PAYMENT: "결제 취소", REQUESTED_EXCHANGE: "교환 접수", ONGOING_EXCHANGE: "교환 처리 중", COMPLETED_EXCHANGE: "교환 완료", CLAIM_REJECTED_EXCHANGE: "교환 거절",
      REQUESTED_RETURN: "반품 접수", ONGOING_RETURN: "반품 처리 중", COMPLETED_RETURN: "반품 완료", CLAIM_REJECTED_RETURN: "반품 거절", CLAIM_COLLECTING: "수거 중", CLAIM_COLLECTED: "수거 완료", CLAIM_DELIVERING: "재배송 중",
      BEFORE_PAYMENT: "결제 대기", PAID: "결제 완료", PREPARING_PRODUCT: "상품 준비 중", DELIVERING: "배송 중", DELIVERED: "배송 완료", CONFIRMED_ORDER: "구매 확정" };
    for (const [state, name] of Object.entries(names)) expect(row(state), state).toEqual(["판매처 상태", `${name} · 오늘 13:50에 확인`]);
    for (const state of ["BRAND_NEW_STATE", "completed_exchange", "constructor"]) expect(row(state), state).toEqual(["판매처 상태", "처음 보는 상태 · 오늘 13:50에 확인"]);
    // 이름표에 있어도 서버가 모르는 상태라고 하면 이름을 붙이지 않는다.
    expect(row("PAID", { stateRecognized: false })).toEqual(["판매처 상태", "처음 보는 상태 · 오늘 13:50에 확인"]);
    expect(row("PAID", { stateRecognized: true })).toEqual(["판매처 상태", "결제 완료 · 오늘 13:50에 확인"]);
    expect(row("PAID", { lastCheckedAt: null })).toBe(false);
    expect([marketplaceStateRow({ status: "loading" }, now), marketplaceStateRow(unread, now)]).toEqual([["판매처 상태", "확인 중"], ["판매처 상태", unknown]]);
  });
  it("기다리는 주문이 0건이면 모르는 것이 아니라 0건이다", () => {
    const waiting = (waitingOrderCount: number | null) => [checks.supplyChanged, checks.supplyRemoved, checks.connectionRenamed].map(task => shown(read(task, {}, { waitingOrderCount })).rows["기다리는 주문"]);
    expect([waiting(0), waiting(null)]).toEqual([["0건", "0건", "0건"], [unknown, unknown, unknown]]);
  });
  it("거래처 상품의 할 일은 모르는 것을 지어내지 않고, 다시 요청했으면 언제인지 적는다", () => {
    expect(Object.keys(shown(read(checks.supplyChanged, {}, { supplyLink: { changes: null }, earliestShippingDeadline: null })).rows)).toEqual(["처리할 일", "판매 옵션", "거래처", "기다리는 주문"]);
    const removed = (link: Detail["supplyLink"]) => shown(read(checks.supplyRemoved, {}, { supplyLink: link })).rows["끊긴 때"];
    expect([removed({ unlinkedAt: "2026-12-24T02:20:00Z", unlinkedBy: "seller" }), removed({ unlinkedAt: "2026-12-24T02:20:00Z", unlinkedBy: null }), removed(null)]).toEqual(["오늘 11:20 · 내가 끊음", "오늘 11:20", unknown]);
    expect(shown(read(checks.supplyRequested)).html).toContain("다시 요청했어요 · 오늘 14:20");
    expect(shown(read(checks.supplyRemoved)).html).not.toContain("다시 요청");
  });
  it("취소된 주문 출고의 접힌 줄은 기한 자리에 바로 처리하라고 적는다", () => {
    expect(taskDue(read(checks.canceledShipment), now)).toEqual({ at: null, label: "바로 처리해 주세요" });
    expect(taskDue(read(checks.alreadyShipped), now)?.label).toBe("오늘 17:30");
  });
  it("전과 지금은 지금 쪽에서 달라진 낱말만 가린다", () => {
    const bold = (before: string, value: string) => changedWords(before, value).filter(part => part.changed).map(part => part.text);
    expect(bold("1팩 10개", "1팩 5개")).toEqual(["5개"]);
    expect(bold("곶감 / 1kg", "반건시 / 1kg")).toEqual(["반건시"]);
    expect(bold("못난이 당일 수확 무료배송", "못난이 당일 발송 무료배송")).toEqual(["발송"]);
    expect(bold("해남 고구마 3kg", "해남 황토밭 꿀고구마 3kg")).toEqual(["황토밭 꿀고구마"]);
    // 빠지기만 했으면 굵은 낱말이 없다.
    expect(bold("해남 황토밭 고구마 3kg", "해남 고구마 3kg")).toEqual([]);
    expect(bold("a a", "a a a")).toEqual(["a"]);
    expect(changedWords("가 나", "다 라").map(part => part.text)).toEqual(["다 라"]);
  });
});
