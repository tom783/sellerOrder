import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as policy } from "../../../apps/web/app/_shell/policy-api.generated.ts";
import { plannedTransitions as transitions } from "./fixtures/marketplace-dispatch-planning.ts";
import { order } from "./fixtures/work-read.ts";

// T277-241 판매처에서 이미 발송된 주문의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const schemas = api.components.schemas, contract = api["x-marketplace-dispatched-contract"];
const root = "https://sellerorder.invalid/marketplace-dispatched";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, valid = true, label = "") {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  expect(validate(JSON.parse(JSON.stringify(value))), `${label} ${JSON.stringify(validate.errors?.slice(0, 5))}`).toBe(valid);
}
const accept = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, true, label); };
const reject = (name: string, examples: Example[]) => { for (const [label, value] of examples) check(name, value, false, label); };
const without = (value: object, key: string) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));

const at = "2026-12-24T09:00:00Z", later = "2026-12-25T01:00:00Z";
const recipient = { name: "합성수취인", phone: "050-0000-0000", address1: "합성 주소" };
const collected = {
  externalOrderProductId: "line-1", externalOrderId: "order-1", externalProductId: "product-1", externalOptionId: null, productName: "사과", optionText: "3kg", quantity: 1,
  rawState: "DELIVERING", orderedAt: at, paidAt: at, recipient, deliveryMemo: null, shipmentDueAt: null, lineGrossAmount: null, lineDiscountAmount: null, orderType: "NORMAL",
  originalExternalOrderProductId: null, externalExchangeClaimId: null,
};
const tracking = { carrierCode: "CJ대한통운", trackingNumber: "123-456", validationState: "미검증", validationErrors: [], source: "marketplace", receivedAt: later, confirmedAt: later } satisfies S["Tracking"];
const closure: S["MarketplaceClosure"] = { phase: "after_order", confirmedAt: later, dispatchedAt: at, supplierDidNotShip: { markedAt: null } };
const closed = { ...order, rawState: "DELIVERING", fulfillmentState: "발송처리완료", supplierId: "supplier-1", tracking, closedByMarketplace: closure } satisfies S["OrderItem"];
const absent: S["RecipientView"] = { masked: false, name: null, phone: null, phoneKind: null, postalCode: null, address1: null, address2: null, maskAt: null, notCollected: true };
const first = { ...closed, supplierId: null, recipient: absent, closedByMarketplace: { ...closure, phase: "before_order", supplierDidNotShip: null } } satisfies S["OrderItem"];

describe("① 수집 칸 셋", () => {
  it("셋은 선택 필드이고 하나씩 null을 받는다", () => {
    const values = { carrierCode: "CJ대한통운", trackingNumber: "123-456", dispatchedAt: at };
    accept("NormalizedOrder", [["옛 어댑터", collected], ["셋 다 앎", { ...collected, ...values }], ["셋 다 모름", { ...collected, carrierCode: null, trackingNumber: null, dispatchedAt: null }],
      ...Object.keys(values).flatMap(key => [[`${key}만 모름`, { ...collected, ...values, [key]: null }], [`${key}만 있음`, { ...collected, [key]: values[key as keyof typeof values] }]] as Example[])]);
    for (const field of Object.keys(values)) expect(schemas.NormalizedOrder.required).not.toContain(field);
  });
  it("빈 글과 잘못된 시각으로 모름을 대신하지 않는다", () => reject("NormalizedOrder", [["빈 택배사", { ...collected, carrierCode: "" }], ["빈 송장번호", { ...collected, trackingNumber: "" }],
    ["빈 시각", { ...collected, dispatchedAt: "" }], ["날짜만 있음", { ...collected, dispatchedAt: "2026-12-24" }], ["Z가 아닌 시각", { ...collected, dispatchedAt: "2026-12-24T18:00:00+09:00" }], ["모르는 칸", { ...collected, shippedAt: at }]]));
  it("실제로 확인한 것과 문서로만 확인한 것을 가른다", () => {
    const field = schemas.NormalizedOrder.properties;
    expect(field.dispatchedAt.description).toContain("실제 응답에서 확인했다");
    for (const name of ["carrierCode", "trackingNumber"]) expect(field[name].description).toContain("문서로만 확인했고 실제 응답에서는 확인하지 못했다");
  });
});

describe("①-1 발송 판정", () => {
  const judged = contract.dispatchedState, { shipped, returnOrExchange, cancelOpen, cancelDone, other } = judged.states as Record<string, string[]>;
  const section = guide.slice(guide.indexOf("### 발송 판정"), guide.indexOf("### 재고\n"));
  const unknown = { ...collected, recipient: null, carrierCode: null, trackingNumber: null, dispatchedAt: null };
  type Seen = { rawState?: string; orderType?: "NORMAL" | "EXCHANGE_REPLACEMENT"; dispatchedAt?: string; trackingNumber?: string; carrierCode?: string; ours?: boolean; ordered?: boolean; claims?: { kind: "CANCEL" | "RETURN" | "EXCHANGE"; open: boolean }[] };
  type Row = { case: string; result: string; recipientNull?: string; scope?: "before_order" | "after_order" };
  const claimed = (seen: Seen) => returnOrExchange!.includes(seen.rawState!) || (seen.claims ?? []).some(claim => claim.kind !== "CANCEL"), replacement = (seen: Seen) => seen.orderType === "EXCHANGE_REPLACEMENT";
  // 계약의 표를 순서대로 읽는다. 줄이 빠지거나 순서가 바뀌면 아래 기대와 달라진다.
  const when: Record<string, (seen: Seen) => boolean> = {
    our_reshipment: seen => seen.ours === true, cancel_done: seen => cancelDone!.includes(seen.rawState!), cancel_open: seen => cancelOpen!.includes(seen.rawState!) || (seen.claims ?? []).some(claim => claim.kind === "CANCEL" && claim.open), shipped_state: seen => shipped!.includes(seen.rawState!),
    dispatched_at: seen => seen.dispatchedAt != null, replacement_returned: seen => replacement(seen) && claimed(seen), return_or_exchange: claimed, tracking_only: seen => seen.trackingNumber != null, ordered_without_dispatch: seen => claimed(seen) || seen.trackingNumber != null, none: () => true,
  };
  const judge = (seen: Seen) => (judged.table as Row[]).find(row => (row.scope === undefined || row.scope === (seen.ordered ? "after_order" : "before_order")) && when[row.case]!(seen))!;
  const returns = ["REQUESTED_EXCHANGE", "ONGOING_EXCHANGE", "REQUESTED_RETURN", "ONGOING_RETURN", "CLAIM_COLLECTING", "CLAIM_COLLECTED", "CLAIM_DELIVERING"], ended = ["COMPLETED_EXCHANGE", "COMPLETED_RETURN", "CLAIM_REJECTED_EXCHANGE", "CLAIM_REJECTED_RETURN"];
  const cases: [string, Seen, string][] = [
    ...["DELIVERING", "DELIVERED", "CONFIRMED_ORDER"].flatMap(rawState => [[`${rawState}`, { rawState }, "dispatched"], [`${rawState} 교환 재발송 주문`, { rawState, orderType: "EXCHANGE_REPLACEMENT" }, "dispatched"]] as [string, Seen, string][]),
    ...["PAID", "PREPARING_PRODUCT", "CLAIM_REJECTED_CANCEL"].flatMap(rawState => [
      [`${rawState} 발송 시각`, { rawState, dispatchedAt: at }, "dispatched"], [`${rawState} 발송 시각과 송장`, { rawState, dispatchedAt: at, trackingNumber: "1" }, "dispatched"], [`${rawState} 송장만`, { rawState, trackingNumber: "1" }, "hold"],
      [`${rawState} 둘 다 없음`, { rawState }, "continue"], [`${rawState} 택배사만`, { rawState, carrierCode: "CJ대한통운" }, "continue"], [`${rawState} 교환 재발송 주문`, { rawState, orderType: "EXCHANGE_REPLACEMENT" }, "continue"],
      [`${rawState} 교환 재발송 주문 송장만`, { rawState, orderType: "EXCHANGE_REPLACEMENT", trackingNumber: "1" }, "hold"], [`${rawState} 교환 재발송 주문 발송 시각`, { rawState, orderType: "EXCHANGE_REPLACEMENT", dispatchedAt: at }, "dispatched"]] as [string, Seen, string][]),
    ...[...returns, ...ended].flatMap(rawState => [
      [`${rawState}`, { rawState }, "dispatched"], [`${rawState} 송장만`, { rawState, trackingNumber: "1" }, "dispatched"], [`${rawState} 발송 시각`, { rawState, dispatchedAt: at }, "dispatched"],
      [`${rawState} 교환 재발송 주문`, { rawState, orderType: "EXCHANGE_REPLACEMENT" }, "hold"], [`${rawState} 교환 재발송 주문 송장만`, { rawState, orderType: "EXCHANGE_REPLACEMENT", trackingNumber: "1" }, "hold"],
      [`${rawState} 교환 재발송 주문 발송 시각`, { rawState, orderType: "EXCHANGE_REPLACEMENT", dispatchedAt: at }, "dispatched"]] as [string, Seen, string][]),
    ...[{}, { dispatchedAt: at }, { trackingNumber: "1" }].flatMap(seen => [[`열린 취소 ${JSON.stringify(seen)}`, { rawState: "CLAIM_REQUESTED_CANCEL", ...seen }, "wait"], [`취소 완료 ${JSON.stringify(seen)}`, { rawState: "CANCELED_PAYMENT", ...seen }, "cancel_rules"]] as [string, Seen, string][]),
  ];
  it("판매처 상태 20개를 다섯 묶음으로 빠짐없이 한 번씩 나눈다", () => {
    expect(shipped).toEqual(["DELIVERING", "DELIVERED", "CONFIRMED_ORDER"]);
    expect([...returnOrExchange!].sort()).toEqual([...returns, ...ended].sort());
    expect([cancelOpen, cancelDone, other]).toEqual([["CLAIM_REQUESTED_CANCEL"], ["CANCELED_PAYMENT"], ["BEFORE_PAYMENT", "PAID", "PREPARING_PRODUCT", "CLAIM_REJECTED_CANCEL"]]);
    // tools/toss-poc/src/probes.ts의 ORDER_STATUSES와 같은 수다.
    expect(new Set(Object.values(judged.states).flat()).size).toBe(20);
    expect(Object.values(judged.states).flat()).toHaveLength(20);
  });
  it("발주하기 전 주문은 경우마다 표의 판정이 맞고, 받는 사람 null은 그 판정을 따른다", () => {
    for (const [label, seen, result] of cases) {
      const row = judge(seen), value = { ...unknown, ...seen };
      expect(row.result, label).toBe(result);
      check("NormalizedOrder", value, ["dispatched", "hold"].includes(result), `${label} null`);
      expect(row.recipientNull, label).toBe(["dispatched", "hold"].includes(result) ? "accept" : "reject");
      check("NormalizedOrder", { ...value, recipient }, true, label);
      check("ResultOrderCollect", { kind: "order.collect", items: [collected, value], hasMore: false, nextCursor: null }, row.recipientNull === "accept", `${label} 쪽 전체`);
    }
    // 발주하기 전에는 our_reshipment와 ordered_without_dispatch만 나오지 않는다.
    expect(new Set(cases.map(([, seen]) => judge(seen).case)).size).toBe(judged.table.length - 2);
  });
  it("철회처럼 클레임 조회에만 남은 반품·교환과 열린 취소도 같은 판정이다", () => {
    const rawState = "PREPARING_PRODUCT", orderType = "EXCHANGE_REPLACEMENT" as const;
    for (const kind of ["RETURN", "EXCHANGE"] as const) for (const open of [true, false]) {
      const claims = [{ kind, open }];
      expect(judge({ rawState, claims })).toMatchObject({ case: "return_or_exchange", result: "dispatched" });
      expect(judge({ rawState, claims, trackingNumber: "1" }).result).toBe("dispatched");
      expect(judge({ rawState, claims, orderType })).toMatchObject({ case: "replacement_returned", result: "hold" });
      expect(judge({ rawState, claims, orderType, dispatchedAt: at }).result).toBe("dispatched");
      expect(judge({ rawState: "DELIVERED", claims, orderType }).result).toBe("dispatched");
    }
    expect(judge({ rawState: "DELIVERING", dispatchedAt: at, claims: [{ kind: "CANCEL", open: true }] }).result).toBe("wait");
    expect(judge({ rawState: "DELIVERING", claims: [{ kind: "CANCEL", open: false }] }).result).toBe("dispatched");
    expect(judged.claims).toContain("완료, 철회, 거부로 끝났든 같다");
    expect(section).toContain("`recipient=null` 검사는 그 주문에 든 값만 본다");
  });
  it("우리가 만든 교환 재발송은 원 주문이 어떤 상태여도 이 표로 끝내지 않는다", () => {
    for (const [label, seen] of cases) expect(judge({ ...seen, ours: true }), label).toMatchObject({ result: "excluded", next: "TRN-ORD-45" });
    expect(judged.exchangeReshipment.ours).toContain("fulfillment_runs.kind=replacement");
    expect(judged.exchangeReshipment.marketplace).toContain("orderType=EXCHANGE_REPLACEMENT");
    expect(judged.exchangeReshipment.evidence).toContain("확인하지 못했다");
    expect(section).toContain("**문서로만 확인**");
  });
  it("발주한 뒤에는 발송 상태나 발송 시각이 있어야 끝내고, 반품·교환이나 송장만으로는 끝내지도 알리지도 않는다", () => {
    for (const [label, seen, before] of cases) {
      const evidence = shipped!.includes(seen.rawState!) || seen.dispatchedAt != null;
      const expected = ["wait", "cancel_rules"].includes(before) ? before : evidence ? "dispatched" : "continue";
      expect(judge({ ...seen, ordered: true }).result, label).toBe(expected);
    }
    for (const rawState of [...returns, ...ended]) for (const orderType of ["NORMAL", "EXCHANGE_REPLACEMENT"] as const) {
      const row = judge({ rawState, orderType, ordered: true });
      expect(row).toMatchObject({ case: "ordered_without_dispatch", result: "continue", recipientNull: "accept" });
      expect((row as unknown as { next: string }).next).toContain("끝내지 않고 공급처에 알리지 않는다. 종전 클레임 규칙");
    }
    expect(judge({ rawState: "PREPARING_PRODUCT", claims: [{ kind: "RETURN", open: false }], ordered: true }).result).toBe("continue");
    expect(contract.supplierNotice.when).toContain("살아 있는 거래 연결로 올린 발주만(BR-024). 발주한 뒤 반품·교환만 들어온 주문은 끝나지 않았으므로 알리지 않는다");
    expect(judged.ordered).toContain("발주한 뒤에는 발송 상태나 발송 시각이 있어야 끝낸다");
    expect(section).toContain("**발주한 뒤(TRN-ORD-53~59)에는 발송 상태나 발송 시각이 있어야 끝낸다.**");
    expect(schemas.MarketplaceClosure.properties.dispatchedAt.description).toContain("발주한 뒤에는 반품이나 교환만으로 끝내지 않는다");
  });
  it("멈추는 경우는 둘이고 발주하기 전 주문뿐이며, 보류에서 풀린 주문도 멈춤이면 발주하지 않는다", () => {
    const holds = (judged.table as Row[]).filter(row => row.result === "hold");
    expect(holds.map(row => [row.case, row.scope])).toEqual([["replacement_returned", "before_order"], ["tracking_only", "before_order"]]);
    expect(judged.hold).toMatchObject({ cases: holds.map(row => row.case), forbidden: ["close_as_dispatched", "dispatch_order"] });
    // 취소가 거부되거나 철회되어 발주보류에서 발주대기로 온 주문(TRN-ORD-06)이다.
    for (const seen of [{ rawState: "CLAIM_REJECTED_CANCEL", trackingNumber: "1" }, { rawState: "PAID", trackingNumber: "1", claims: [{ kind: "CANCEL" as const, open: false }] }, { rawState: "REQUESTED_EXCHANGE", orderType: "EXCHANGE_REPLACEMENT" as const, claims: [{ kind: "CANCEL" as const, open: false }] }]) expect(judge(seen).result).toBe("hold");
    expect(judged.hold.state).toContain("TRN-ORD-06으로 발주대기가 된 주문도 다시 판정해 이 경우면 그때부터 \"발송 확인\"의 답이 있을 때까지 발주서에 넣지 않는다");
    expect(judged.hold.askedBy).toBe("x-ship-check-contract");
    for (const text of ["멈추는 것은 6과 8 둘이다", "답이 있을 때까지 발주서에 넣지 않는다"]) expect(section).toContain(text);
  });
  it("API.md의 표가 계약과 같은 순서이고 판정과 null이 같다", () => {
    const rows = [...section.matchAll(/^\| (\d+) \| (.+?) \| (.+?) \| (.+?) \|$/gm)];
    expect(rows.map(row => Number(row[1]))).toEqual((judged.table as Row[]).map((_, index) => index + 1));
    const words: Record<string, string> = { excluded: "이 표를 쓰지 않는다", cancel_rules: "지금의 취소 규칙", wait: "끝내지 않는다", dispatched: "**발송됨", hold: "**멈춘다", continue: "종전 흐름" };
    (judged.table as Row[]).forEach((row, index) => {
      expect(/^\*\*(발주하기 전|발주한 뒤):\*\*/.exec(rows[index]![2]!)?.[1], row.case).toBe(row.scope && { before_order: "발주하기 전", after_order: "발주한 뒤" }[row.scope]);
      expect(rows[index]![3], row.case).toContain(words[row.result]);
      expect(rows[index]![4], row.case).toContain(row.recipientNull === "accept" ? "받는다" : row.recipientNull === "reject" ? "결과 검증 실패" : "수집 결과로 오지 않음");
    });
    for (const state of [...shipped!, ...cancelOpen!, ...cancelDone!]) expect(section).toContain(`\`${state}\``);
  });
  it("모르는 상태는 표를 쓰지 않으므로 무엇이 있어도 받는 사람 null을 거부한다", () => {
    for (const rawState of ["배송중", "모르는 상태", "SHIPPED"]) for (const seen of [{}, { dispatchedAt: at }, { trackingNumber: "1" }]) {
      check("NormalizedOrder", { ...unknown, rawState, ...seen }, false, rawState);
      check("NormalizedOrder", { ...collected, rawState, ...seen });
    }
    expect(judged.unknownState).toContain("자동 진행을 멈춘다");
  });
  it("먼저 보는 때, 열린 취소, 교환 재발송, 보내는 중의 규칙이 기획의 조건과 맞는다", () => {
    const rows = [...transitions].filter(([id]) => Number(id.slice(8)) >= 49 && ![60, 62].includes(Number(id.slice(8))));
    expect(rows).toHaveLength(12);
    for (const [id, row] of rows) {
      for (const text of ["판매처 상태=발송(배송중·배송완료·구매확정, 열린 취소 없이 발송 시각이 있음", "우리가 만든 교환 재발송 건이 아님", "열린 취소 없음"]) expect(row.condition, id).toContain(text);
      // 반품·교환만으로 끝내는 것은 발주하기 전(49~52)과 받은 파일(61)뿐이다.
      expect(row.condition.includes("판매처가 새로 만든 교환 재발송이 아닌 주문에 반품이나 교환이 들어옴"), id).toBe([49, 50, 51, 52, 61].includes(Number(id.slice(8))));
    }
    expect(transitions.get("TRN-ORD-49")!.condition).toContain("상품 연결과 클레임보다 먼저 봄");
    expect(transitions.get("TRN-ORD-51")!.condition).toContain("보내는 중인 발주서에 든 주문은 보내기 결과가 나온 뒤이고, 보냈으면 조건에 맞을 때 TRN-ORD-53·54");
    const { before, openCancel, whileSending } = contract.judgement;
    expect(before).toContain("상품 연결과 클레임보다 먼저");
    expect(openCancel).toContain("열린 취소가 없을 때만");
    expect(whileSending).toContain("보내기 결과가 나온 뒤");
    expect(whileSending).toContain("다시 판정해 TRN-ORD-53·54의 조건(발송 상태나 dispatchedAt)에 맞을 때만");
    for (const text of ["상품 연결과 클레임보다 먼저 본다", "열린 취소가 없을 때만 끝낸다", "보내는 중인 발주서에 든 주문은 보내기 결과가 나온 뒤에 끝낸다"]) expect(section).toContain(text);
  });
  it("발송 시각을 모를 때의 재고는 전이마다 정해져 있고, 시각을 몰라도 끝난 주문은 받는다", () => {
    const rows = contract.stock as { ids: string[]; dispatchedAtUnknown: string; note?: string }[];
    const stock = new Map(rows.flatMap(row => row.ids.map(id => [id, row.dispatchedAtUnknown] as const)));
    expect([...stock.keys()].sort()).toEqual(Array.from({ length: 11 }, (_, index) => `TRN-ORD-${49 + index}`));
    for (const [id, unknownCase] of stock) {
      const { effects, from } = transitions.get(id)!;
      const expected = effects.includes("수량을 마지막으로 센 시각 뒤에") ? (from === "신규" ? "none" : "once_if_seen_unshipped_after_count")
        : /보통의 발송처리완료와 같|나머지는 TRN-ORD-58과 같음/.test(effects) ? "once" : effects.includes("자체 출고는 재고를 한 번 뺌") ? "self_ship_once" : "none";
      expect(unknownCase, id).toBe(expected);
    }
    const rule = "마지막으로 발송 전(발송 상태도 발송 시각도 송장도 없음)이라고 확인한 시각이 수량을 센 시각보다 뒤일 때만 한 번 뺀다";
    const text = schemas.MarketplaceClosure.properties.dispatchedAt.description as string, stockGuide = guide.slice(guide.indexOf("### 재고\n"), guide.indexOf("### 받는 사람 정보가 없는 주문"));
    expect(rows.find(row => row.ids.includes("TRN-ORD-50"))!.note).toContain(rule);
    expect(stockGuide).toContain(rule);
    expect(stockGuide).toMatch(/TRN-ORD-49\(처음 읽은 주문\).+\| 빼지 않는다 \|/);
    expect(text).toContain("처음 읽은 주문(TRN-ORD-49)은 빼지 않고");
    for (const source of [text, guide.slice(guide.indexOf("## 22."))]) expect(source).not.toMatch(/모르면 재고를 빼지 않/);
    accept("OrderItem", [["발주한 뒤", { ...closed, closedByMarketplace: { ...closure, dispatchedAt: null } }], ["처음 읽음", { ...first, closedByMarketplace: { ...first.closedByMarketplace, dispatchedAt: null } }]]);
  });
});

describe("② 받는 사람 정보가 없는 주문", () => {
  it("수집 결과는 null을 받되 필드를 빼거나 일부만 채울 수 없다", () => {
    check("NormalizedOrder", { ...collected, recipient: null });
    reject("NormalizedOrder", [["필드 없음", without(collected, "recipient")], ["빈 객체", { ...collected, recipient: {} }], ["주소 없음", { ...collected, recipient: without(recipient, "address1") }]]);
  });
  it("가져오지 않은 것과 가린 것이 서로 다른 값이고 함께 올 수 없다", () => {
    const masked = { ...without(absent, "notCollected"), masked: true, maskAt: at };
    accept("RecipientView", [["가져오지 않음", absent], ["가림", masked], ["가림(false)", { ...masked, notCollected: false }], ["보임", { ...order.recipient, notCollected: false }], ["옛 서버", order.recipient]]);
    reject("RecipientView", [["가려졌다고 함", { ...absent, masked: true }], ["가릴 기한이 있음", { ...absent, maskAt: at }], ["null", { ...absent, notCollected: null }],
      ...["name", "phone", "phoneKind", "postalCode", "address1", "address2"].map(field => [`${field}가 있음`, { ...absent, [field]: field === "phoneKind" ? "안심번호" : "합성 값" }] as Example)]);
  });
  it("멈춘 주문과 취소가 열려 있어 끝내지 못한 주문은 받는 사람 정보를 모름으로 온다", () => {
    const unknown = without(absent, "notCollected"), waiting = { ...order, recipient: unknown, deliveryMemo: null };
    check("RecipientView", unknown);
    accept("OrderItem", [["발주하기 전 송장만 있어 멈춤", { ...waiting, rawState: "PAID", fulfillmentState: "발주대기" }], ["교환 재발송 주문의 반품", { ...waiting, rawState: "REQUESTED_RETURN", isExchangeReplacement: true, fulfillmentState: "매칭필요" }],
      ["배송중인데 취소가 열림", { ...waiting, rawState: "DELIVERING", fulfillmentState: "발주보류", closedByMarketplace: null }]]);
    reject("OrderItem", [["가져오지 않음이라고 함", { ...waiting, rawState: "PAID", fulfillmentState: "발주대기", recipient: absent }]]);
    for (const text of [schemas.RecipientView.description, guide.slice(guide.indexOf("### 받는 사람 정보가 없는 주문"))]) expect(text).toContain("모르는 동안에는 발주하지 않는다");
  });
  it("가져오지 않은 주문은 30일 뒤에도 가져오지 않음이고 배송 메모가 없다", () => {
    accept("OrderItem", [["처음 읽을 때 이미 발송됨", first], ["30일 뒤", { ...first, fulfillmentState: "수취인가림" }]]);
    check("OrderItem", { ...first, deliveryMemo: "문 앞" }, false);
    check("OrderItem", { ...closed, deliveryMemo: "문 앞" });
  });
  it("가져오지 않음은 처음 읽을 때 끝난 주문에만 온다", () => {
    accept("OrderItem", [["끝남", first], ["수취인가림", { ...first, fulfillmentState: "수취인가림" }], ["발주 전에 끝났지만 가져온 주문", { ...first, recipient: order.recipient }]]);
    reject("OrderItem", [["발주대기", { ...order, recipient: absent, deliveryMemo: null }], ["발주전송됨", { ...order, fulfillmentState: "발주전송됨", recipient: absent, deliveryMemo: null }], ["우리가 올린 송장으로 끝남", { ...first, closedByMarketplace: null }], ["끝난 사실 필드 없음", without(first, "closedByMarketplace")],
      ["발주한 뒤", { ...first, closedByMarketplace: closure }], ["발주한 뒤(누를 수 없음)", { ...first, closedByMarketplace: { ...closure, supplierDidNotShip: null } }], ["품절", { ...first, closedByMarketplace: { ...closure, phase: "sold_out", supplierDidNotShip: null } }]]);
    for (const path of ["PortalLine/properties/recipient", "Intake/properties/recipient"]) {
      const validate = ajv.compile({ $ref: `${root}#/components/schemas/${path}` });
      expect(validate(absent), path).toBe(false);
      for (const value of [order.recipient, { ...order.recipient, notCollected: false }, { ...without(absent, "notCollected"), masked: true, maskAt: at }]) expect(validate(value), path).toBe(true);
    }
  });
});

describe("③ 송장의 출처", () => {
  it("판매처에서 읽은 송장은 검사 결과와 오류가 없고 확인한 시각이 있다", () => {
    check("Tracking", tracking);
    reject("Tracking", [["통과", { ...tracking, validationState: "통과" }], ["오류", { ...tracking, validationState: "오류" }], ["오류 목록", { ...tracking, validationErrors: [{ path: "/trackingNumber", code: "DUPLICATE", message: "겹침" }] }],
      ["모르는 출처", { ...tracking, source: "toss" }], ["택배사 모름", { ...tracking, carrierCode: null }], ["번호 모름", { ...tracking, trackingNumber: null }], ["넣은 사람", { ...tracking, submittedBy: null }]]);
    // 확인 시각이 없는 판매처 송장은 이미 보냈다고 답해 끝난 주문에만 온다(T277-276). 그 밖의 주문에서는 거부한다.
    check("OrderItem", closed);
    check("OrderItem", { ...closed, tracking: { ...tracking, confirmedAt: null } }, false, "확인 시각 없음");
    for (const source of ["portal", "seller", "file", "platform"]) accept("Tracking", [["확인 전", { ...tracking, source, confirmedAt: null }], ["오류", { ...tracking, source, validationState: "오류" }]]);
  });
  it("공급처 송장과 회수 송장 자리에는 새 출처가 들어오지 않는다", () => {
    check("SupplierTrackingResultItem", { targetId: "t", tracking }, false);
    check("SupplierTrackingResultItem", { targetId: "t", tracking: { ...tracking, source: "platform" } });
    for (const [name, field] of [["Claim", "collectionTracking"], ["PortalLine", "tracking"], ["PortalReturn", "collectionTracking"]] as const) {
      const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}/properties/${field}` });
      expect(validate(tracking), name).toBe(false);
      expect(validate({ ...tracking, source: "seller" }), name).toBe(true);
      expect(validate(null), name).toBe(true);
    }
  });
  it("판매처 송장이 보이면 판매처에서 끝난 주문이고, 송장을 못 읽어도 끝난 사실은 남는다", () => {
    accept("OrderItem", [["발주한 뒤", closed], ["송장을 읽지 못함", { ...closed, tracking: null }], ["먼저 받은 송장이 남음", { ...closed, tracking: { ...tracking, source: "file" }, closedByMarketplace: { ...closure, supplierDidNotShip: null } }],
      ["우리가 올린 송장으로 끝남", { ...closed, tracking: { ...tracking, source: "seller" }, closedByMarketplace: null }], ["우리가 올렸지만 판매처의 송장이 다름(24·27)", { ...closed, closedByMarketplace: null }], ["그 주문의 수취인가림", { ...closed, fulfillmentState: "수취인가림", closedByMarketplace: null }], ["옛 서버", order]]);
    reject("OrderItem", [["끝나지 않은 상태(24·27)", { ...closed, fulfillmentState: "반영확인필요", closedByMarketplace: null }], ["끝난 사실 필드 없음", without(closed, "closedByMarketplace")], ["끝나지 않은 상태", { ...closed, fulfillmentState: "발주전송됨" }], ["멈춘 상태", { ...closed, fulfillmentState: "이행중단" }]]);
  });
  it("판매처에 다른 송장이 있으면 발송된 상태에서만 바꾸고, 아니면 다시 올리지 않는다(24·27)", () => {
    const rule = contract.trackingApply, sync = Object.values(api.paths as Record<string, Record<string, { operationId?: string }>>).flatMap(path => Object.values(path)).find(item => item?.operationId === "requestShipmentSync") as unknown as { description: string; "x-error-codes": Record<string, string[]> };
    expect(rule.transitions).toEqual(["TRN-ORD-24", "TRN-ORD-25", "TRN-ORD-27"]);
    for (const id of ["TRN-ORD-24", "TRN-ORD-27"]) expect(transitions.get(id)!.effects).toContain("판매처의 것을 지금 송장으로 하고 우리 것은 이력으로 남김");
    expect(transitions.get("TRN-ORD-25")!.to).toBe("반영확인필요");
    expect(transitions.get("TRN-ORD-25")!.effects).toContain("판매처의 다른 송장을 덮어쓰지 않음");
    expect(rule.dispatched).toContain("closedByMarketplace는 null");
    expect(rule.notDispatched).toContain("덮어쓰거나 다시 올리지 않고");
    expect(schemas.MarketplaceCheck.properties.result.enum).toContain(rule.recheck.result);
    expect(schemas.MarketplaceCheck.properties.result.description).toContain("송장이 없거나 우리 것과 다른 송장이 있음");
    check("MarketplaceCheck", { result: rule.recheck.result, checkedAt: later, retryAfterSeconds: 60 });
    // 새 상태 코드나 오류 형식이 아니라 이 operation이 이미 내던 409 가운데 하나다.
    expect(rule.retryConfirmedAbsent).toEqual({ status: 409, code: "INVALID_TRANSITION", reason: "MARKETPLACE_TRACKING_DIFFERS", unchanged: ["판매처의 송장", "우리 송장", "반영확인필요"] });
    expect(sync["x-error-codes"]["409"]).toContain(rule.retryConfirmedAbsent.code);
    check("Problem", { type: "about:blank", title: "다시 올릴 수 없음", status: rule.retryConfirmedAbsent.status, code: rule.retryConfirmedAbsent.code, traceId: "t", retryable: false });
    expect(sync.description).toContain("우리 것과 다른 송장이 판매처에 있으면 409 INVALID_TRANSITION");
    const conflict = guide.slice(guide.indexOf("### 송장의 출처"), guide.indexOf("### 주문 상세"));
    for (const text of ["`not_reflected`", "409 `INVALID_TRANSITION`", "덮어쓰거나 다시 올리지 않고", "다시 읽지 못했을 때도 올리지 않는다"]) expect(conflict).toContain(text);
  });
  it("공급처가 넣은 송장은 누를 수 있는 주문이나 발주 전에 끝난 주문과 함께 오지 않는다", () => {
    const marked = { ...closure, supplierDidNotShip: { markedAt: later } }, before = first.closedByMarketplace;
    accept("OrderItem", [["누를 수 있음", closed], ["누를 수 있고 못 읽음", { ...closed, tracking: null }], ["이미 누름", { ...closed, closedByMarketplace: marked }], ["발주 전, 판매처 송장", { ...first, tracking }], ["발주 전, 못 읽음", { ...first, tracking: null }]]);
    for (const source of ["portal", "seller", "file", "platform"]) {
      const supplied = { ...tracking, source };
      reject("OrderItem", [[`${source} 누를 수 있음`, { ...closed, tracking: supplied }], [`${source} 이미 누름`, { ...closed, closedByMarketplace: marked, tracking: supplied }], [`${source} 발주 전`, { ...first, tracking: supplied }], [`${source} 발주 전(가져온 주문)`, { ...closed, closedByMarketplace: before, tracking: supplied }]]);
      accept("OrderItem", [[`${source} 누를 수 없음`, { ...closed, closedByMarketplace: { ...closure, supplierDidNotShip: null }, tracking: supplied }]]);
    }
  });
  it("홈 할 일의 송장도 출처를 알리고 이미 발송 처리됨과 어긋나지 않는다", () => {
    expect(schemas.HomeTaskShipment.properties.source.enum).toEqual(schemas.Tracking.properties.source.enum);
    expect(schemas.HomeTaskShipment.required).not.toContain("source");
    const shipment = { carrierCode: "CJ", trackingNumber: "1", receivedAt: at, shipmentRevision: 1, orderRevision: 1, source: "marketplace" };
    accept("HomeTaskDetail", [["발송 처리됨", { shipment, marketplaceDispatched: true }], ["취소된 주문 출고", { shipment }], ["우리가 받은 송장", { shipment: { ...shipment, source: "portal" }, marketplaceDispatched: false }]]);
    reject("HomeTaskDetail", [["발송 처리 안 됨", { shipment, marketplaceDispatched: false }], ["모름", { shipment, marketplaceDispatched: null }], ["송장 확인", { shipment, trackingIssue: { reason: "duplicate", sentBy: null, duplicates: [{ orderItemId: "o", orderNumber: null, uploaded: null }] } }]]);
  });
});

describe("④ 공급처가 보낸 것이 아니에요", () => {
  const operation = api.paths["/orders/{orderItemId}/supplier-did-not-ship"].post;
  it("60과 62를 확인한 금액이 든 요청 하나로 받고 두 전이는 상태를 바꾸지 않는다", () => {
    expect(operation.operationId).toBe("markSupplierDidNotShip");
    expect(operation.requestBody).toEqual({ required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/SupplierDidNotShipDeduction" } } } });
    expect(operation["x-state-transitions"].map((row: { id: string; from: string; to: string }) => [row.id, row.from, row.to])).toEqual(["TRN-ORD-60", "TRN-ORD-62"].map(id => [id, transitions.get(id)!.from, transitions.get(id)!.to]));
    for (const row of operation["x-state-transitions"]) expect(row.from).toBe(row.to);
    expect(contract.supplierDidNotShip).toMatchObject({ operation: "markSupplierDidNotShip", oncePerOrder: true, undo: "없음", checkOrder: ["authorization", "replay", "reason_409", "revision_412"], unchanged: ["fulfillmentState", "maskAt", "recipient"] });
    expect(api["x-screen-operations"]["SCR-02"]).toContain("markSupplierDidNotShip");
    expect(operation.description).toContain("누른 것을 되돌리는 요청은 없다");
  });
  it("권한, 멱등, 판, 오류 응답이 기존 주문 쓰기와 같다", () => {
    const sibling = api.paths["/orders/{orderItemId}/template-values"].put;
    for (const key of ["security", "tags", "parameters", "x-idempotency", "x-actor", "x-state-changing"]) expect(operation[key], key).toEqual(sibling[key]);
    for (const status of ["400", "401", "403", "404", "412", "428", "429", "503"]) expect(operation.responses[status], status).toEqual(sibling.responses[status]);
    expect(operation["x-error-codes"]).toEqual({ "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION"], "412": ["VERSION_CONFLICT"] });
    for (const status of ["200", "409"]) expect(operation.responses[status].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(operation.responses["200"].headers["Idempotency-Replayed"]).toBeDefined();
    expect(operation["x-contract-availability"]).toContain("비개방");
  });
  it("이미 누른 주문과 누를 수 없는 주문을 사유로 가른다", () => {
    const problem = { type: "about:blank", title: "누를 수 없음", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false };
    const error = (code: string) => ({ path: "/orderItemId", code, message: "합성 문구" });
    accept("SupplierDidNotShipConflict", [...contract.supplierDidNotShip.reasons.map((code: string) => [code, { ...problem, errors: [error(code)] }] as Example), ["다른 입력의 같은 키", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" }]]);
    reject("SupplierDidNotShipConflict", [["사유 없음", problem], ["빈 사유", { ...problem, errors: [] }], ["모르는 사유", { ...problem, errors: [error("CLAIM_OPEN")] }], ["사유 둘", { ...problem, errors: contract.supplierDidNotShip.reasons.map(error) }],
      ["다른 상태", { ...problem, status: 412, errors: [error("STATE_NOT_ELIGIBLE")] }], ["다른 코드", { ...problem, code: "CLAIM_OPEN", errors: [error("STATE_NOT_ELIGIBLE")] }]]);
  });
  it("결과에는 주문, 판, 누른 시각만 있다", () => {
    const result: S["SupplierDidNotShip"] & { orderItemId: string; revision: number } = { orderItemId: "o", revision: 3, markedAt: later };
    check("SupplierDidNotShipResult", result);
    reject("SupplierDidNotShipResult", [["시각 없음", { ...result, markedAt: null }], ["받는 사람", { ...result, recipient: absent }], ["금액", { ...result, amountKrw: 1 }], ["송장", { ...result, tracking }]]);
  });
  it("버튼은 발주한 뒤 공급처의 송장 없이 끝난 주문에만 있다", () => {
    accept("MarketplaceClosure", [["누를 수 있음", closure], ["이미 누름", { ...closure, supplierDidNotShip: { markedAt: later } }], ["누를 수 없음", { ...closure, supplierDidNotShip: null }], ["발송 시각 모름", { ...closure, dispatchedAt: null }]]);
    for (const phase of ["before_order", "sold_out"]) { check("MarketplaceClosure", { ...closure, phase, supplierDidNotShip: null }); check("MarketplaceClosure", { ...closure, phase }, false, phase); }
    reject("MarketplaceClosure", [["확인 시각 없음", { ...closure, confirmedAt: null }], ["모르는 때", { ...closure, phase: "unknown" }], ["버튼 정보 없음", without(closure, "supplierDidNotShip")], ["시각 없는 객체", { ...closure, supplierDidNotShip: {} }]]);
    check("OrderItem", { ...closed, fulfillmentState: "수취인가림", recipient: { ...without(absent, "notCollected"), masked: true, maskAt: at }, tracking });
  });
  it("전이 묶음은 기획의 49~59를 한 번씩 담고 조건과 맞는다", () => {
    const rows = contract.transitions as { ids: string[]; phase: string; supplierDidNotShip: boolean; payoutLabel: boolean; supplierNotice: boolean | string }[];
    expect(rows.flatMap(row => row.ids).sort()).toEqual(Array.from({ length: 11 }, (_, index) => `TRN-ORD-${49 + index}`));
    const pressable = rows.filter(row => row.supplierDidNotShip).flatMap(row => row.ids);
    expect(transitions.get("TRN-ORD-60")!.condition).toContain(`(${pressable.map((id, index) => index ? id.replace("TRN-ORD-", "") : id).join("·")})`);
    const notice = schemas.TradeMarketplaceShippedPush.properties.message.const;
    for (const row of rows) for (const id of row.ids) {
      const rule = transitions.get(id)!;
      expect(rule.to, id).toBe("발송처리완료");
      expect(rule.feedback.includes(notice), id).toBe(row.supplierNotice !== false);
      expect(rule.feedback.includes(row.phase === "before_order" ? "발주하지 않아요" : row.phase === "sold_out" ? "품절 할 일을 닫았어요" : "판매처에서 읽은 송장"), id).toBe(true);
    }
  });
  it("송금 줄에 표시와 버튼의 재료가 있고 옛 줄도 그대로 받는다", () => {
    expect(api.components.schemas.PayoutLine.properties.marketplaceTracking.description)
      .toContain('송장을 읽지 못한 줄(trackingKnown=false)은 "판매처에서 발송 확인됨"으로 표시한다.');
    expect(guide).toContain('송장을 읽지 못한 줄(`trackingKnown=false`)은 "판매처에서 발송 확인됨"으로 표시한다.');
    const line = { lineId: "l", productId: null, optionId: null, amountKrw: 1000 };
    const mark: policy["schemas"]["PayoutMarketplaceTracking"] = { orderItemId: "o", orderRevision: 3, trackingKnown: true, supplierDidNotShip: { markedAt: null } };
    accept("PayoutLine", [["옛 서버", line], ["보통 줄", { ...line, marketplaceTracking: null }], ["판매처 송장", { ...line, marketplaceTracking: mark }], ["송장을 읽지 못함", { ...line, marketplaceTracking: { ...mark, trackingKnown: false } }], ["완료 뒤 누름", { ...line, marketplaceTracking: { ...mark, supplierDidNotShip: { markedAt: later } } }]]);
    reject("PayoutLine", [["판 없음", { ...line, marketplaceTracking: without(mark, "orderRevision") }], ["송장번호", { ...line, marketplaceTracking: { ...mark, trackingNumber: "1" } }], ["받는 사람", { ...line, marketplaceTracking: { ...mark, recipient: absent } }], ["버튼 정보 null", { ...line, marketplaceTracking: { ...mark, supplierDidNotShip: null } }]]);
  });
});

describe("④-1 송금 완료 취소", () => {
  it("완료 뒤에 누른 줄은 완료를 취소하면 음수 조정과 함께 후보로 돌아온다", () => {
    const line = { lineId: "l", productId: null, optionId: null, amountKrw: 10000, marketplaceTracking: { orderItemId: "o", orderRevision: 4, trackingKnown: true, supplierDidNotShip: { markedAt: later } } };
    const adjustment = { id: "a", amountKrw: -10000, orderId: "o", claimId: null, sourceLineRef: "l", sourceOrderItemId: "o", sourceCompletionId: "c" };
    check("PayoutSummary", { revision: 2, knownTotalKrw: 0, unknownLineCount: 0, lines: [line], adjustments: [adjustment] });
    expect(schemas.PayoutSummary.properties.lines.description).toContain("완료를 취소하면 여기로 돌아오고");
    expect(schemas.PayoutMarketplaceTracking.description).toContain("후보 줄의 markedAt을 늘 null로 보지 않는다");
  });
});

describe("⑤ 받은 파일의 물음 하나", () => {
  const handoff = { currentFileId: "file", cancelledOrderCount: 0, requiresDecision: true, canMarkDelivered: false, kind: "file_delivery_required", dueAt: at, urgentAt: at };
  const batch = { id: "batch", revision: 1, supplierId: "supplier", supplierName: "공급처", scheduledAt: at, state: "전달실패", channel: "manual", includedCount: 2, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null,
    lockedAt: null, expiresAt: null, previewFileId: null, deliveryEvidence: null, previewBatchRevision: null, deliveryPresentation: "file_delivery_required" };
  const asked = (patch: object, row: object = {}) => ({ ...batch, ...row, manualHandoff: { ...handoff, ...patch } });
  it("취소만, 발송만, 둘 다가 같은 물음으로 온다", () => {
    accept("Batch", [["취소만(옛 서버)", asked({ cancelledOrderCount: 1 })], ["취소만", asked({ cancelledOrderCount: 1, marketplaceShippedOrderCount: 0 })], ["발송만", asked({ marketplaceShippedOrderCount: 2 })], ["둘 다", asked({ cancelledOrderCount: 1, marketplaceShippedOrderCount: 2 })],
      ["물음 없음", asked({ requiresDecision: false, canMarkDelivered: true, marketplaceShippedOrderCount: 0 })]]);
    reject("Batch", [["까닭 없는 물음", asked({})], ["0건뿐인 물음", asked({ marketplaceShippedOrderCount: 0 })], ["물음 없이 발송만 있음", asked({ requiresDecision: false, marketplaceShippedOrderCount: 1 })], ["묻는 중 전달함", asked({ marketplaceShippedOrderCount: 1, canMarkDelivered: true })],
      ["파일 없음", asked({ marketplaceShippedOrderCount: 1, currentFileId: null })], ["보내는 중", asked({ marketplaceShippedOrderCount: 1 }, { state: "전송중" })], ["이미 전달함", asked({ requiresDecision: false, marketplaceShippedOrderCount: 1 }, { deliveredAt: at, deliveryEvidence: "seller_mark" })], ["null", asked({ cancelledOrderCount: 1, marketplaceShippedOrderCount: null })]]);
  });
  it("근거와 답의 네 경우에서 반품·교환만 있고 이미 전한 주문만 끝내지 않는다", () => {
    const rule = api["x-manual-handoff-contract"].marketplaceShipped, notice = schemas.TradeMarketplaceShippedPush.properties.message.const;
    type Outcome = { answer: string; evidence: string; transition: string | null; state: string; supplierNotice: false; why?: string };
    const outcomes = rule.outcomes as Outcome[], returnOnly = "return_or_exchange_only", shippedEvidence = "shipped_state_or_dispatched_at";
    expect(outcomes.map(row => [row.answer, row.evidence, row.transition, row.state, row.supplierNotice])).toEqual([
      ["already_delivered", shippedEvidence, "TRN-ORD-53", "발송처리완료", false], ["already_delivered", returnOnly, null, "발주전송됨", false],
      ["not_delivered", shippedEvidence, "TRN-ORD-51", "발송처리완료", false], ["not_delivered", returnOnly, "TRN-ORD-51", "발송처리완료", false]]);
    for (const row of outcomes) {
      if (row.transition === null) { expect(transitions.get("TRN-ORD-53")!.condition).not.toContain("반품이나 교환이 들어옴"); continue; }
      const planned = transitions.get(row.transition)!;
      expect(planned.to).toBe(row.state);
      // TRN-ORD-53은 살아 있는 연결로 올린 발주에만 알린다. 받은 파일은 판매자가 파일로 전한 발주라 알림이 없다(BR-024, T277-289).
      expect(planned.feedback.includes(`그 발주를 살아 있는 거래 연결로 올린 공급처에만 “${notice}”`)).toBe(row.why?.includes("앱이 알리지 않는다") ?? false);
      if (row.evidence === returnOnly) expect(planned.condition).toContain("반품이나 교환이 들어옴");
    }
    // 기획 문서가 같은 조건을 적었으므로 계약이 더 적었다고 말하지 않는다.
    expect(transitions.get("TRN-ORD-61")!.effects).toContain("조건에 맞으면 TRN-ORD-53, 맞지 않으면(반품·교환만 있음) 끝내지 않고 공급처에 알리지 않으며");
    expect([rule.planningNote, contract.judgement.planningNote]).toEqual(["TRN-ORD-61과 TRN-PO-17의 결과에 적힌 조건과 같다.", "TRN-ORD-51에 적힌 '보냈으면 조건에 맞을 때 TRN-ORD-53·54'와 같다."]);
    for (const text of [guide, JSON.stringify(api)]) expect(text).not.toContain("다음 기획 문서 PR에서 문서를 고침");
    expect(rule.counted).toContain("반품·교환만 들어온 주문도 센다");
    expect(schemas.Batch.properties.manualHandoff.properties.marketplaceShippedOrderCount.description).toContain("반품이나 교환만 들어온 주문도 센다");
    const asking = guide.slice(guide.indexOf("### 받은 파일의 물음"));
    expect(asking).toMatch(/\| 발송 상태나 발송 시각이 있음 \| TRN-ORD-53으로 끝냄.+\| TRN-ORD-51로 끝냄/);
    expect(asking).toMatch(/\| 반품·교환만 있음 \| \*\*끝내지 않음\.\*\*.+알림 없음 \| TRN-ORD-51로 끝냄/);
    for (const text of ["반품·교환만 들어온 주문도 든다", "보내는 중이던 주문도 보냈으면"]) expect(asking).toContain(text);
  });
  it("답은 기존 operation 하나이고 기획의 전이를 따른다", () => {
    const rule = api["x-manual-handoff-contract"].marketplaceShipped, answer = api.paths["/batches/{batchId}/handoff-resolution"].post;
    expect(rule.answer).toBe(answer.operationId);
    const listed = answer["x-state-transitions"].map((row: { id: string }) => row.id);
    for (const id of [...rule.alreadyDelivered, ...rule.notDelivered, ...rule.emptyAfterAnswer]) expect(listed).toContain(id);
    for (const row of answer["x-state-transitions"].filter((item: { id: string }) => item.id.startsWith("TRN-ORD-5"))) expect([row.from, row.to]).toEqual([transitions.get(row.id)!.from, transitions.get(row.id)!.to]);
    expect(schemas.BatchHandoffResolution.properties.decision.enum).toEqual(["already_delivered", "not_delivered"]);
    const delivered = api.paths["/batches/{batchId}/delivered"].post;
    expect(delivered.description).toContain(rule.whilePending.markDelivered.shippedOnlyReason);
    const kept = "그 주문이 이미 발송됐으면 발송 물음(TRN-ORD-61)으로 바뀌어 계속 묻는다";
    for (const text of [delivered.description, api["x-manual-handoff-contract"].cancellation.withdrawn, guide.slice(0, guide.indexOf("## 22."))]) expect(text).toContain(kept);
    for (const code of [rule.whilePending.markDelivered.canceled, rule.whilePending.markDelivered.shippedOnly]) expect(delivered["x-error-codes"]["409"]).toContain(code);
  });
});

describe("⑥ 살아 있는 연결로 올린 발주의 공급처 알림", () => {
  const push = { id: "n1", kind: "trade_marketplace_shipped", message: "판매자가 판매처에 송장을 넣었어요. 직접 보낸 주문이 아니면 보내지 마세요", link: "/received-orders/order-1" };
  it("받는 사람 정보와 주문, 송장을 넣을 자리가 없다", () => {
    check("TradeMarketplaceShippedPush", push);
    expect(Object.keys(schemas.TradeMarketplaceShippedPush.properties)).toEqual(["id", "kind", "message", "link"]);
    const extra = ["recipient", "recipientName", "name", "phone", "address", "address1", "postalCode", "deliveryMemo", "deliveryNote", "productName", "orderNumber", "externalOrderId", "trackingNumber", "carrierCode", "title", "body", "data"];
    reject("TradeMarketplaceShippedPush", [...extra.map(field => [field, { ...push, [field]: "합성 값" }] as Example), ["문장에 이름", { ...push, message: `합성수취인 ${push.message}` }],
      ...["https://example.invalid/a", "//example.invalid", "//example", "/received-orders/1?name=합성", "/received-orders/1#phone", "/received-orders/합성수취인", "received-orders/1"].map(link => [link, { ...push, link }] as Example)]);
  });
  it("받은 발주에는 끝났다는 사실만 준다", () => {
    const line = { id: "l", productName: "사과", optionName: "3kg", quantity: 1, recipient: { state: "redacted" }, revision: null, ownReplyIds: [], canConfirmNotShipped: false };
    accept("TradeOrderDetailLine", [["옛 서버", line], ["판매자가 송장을 넣음", { ...line, sellerShippedOnMarketplace: true }], ["아님", { ...line, sellerShippedOnMarketplace: false }]]);
    reject("TradeOrderDetailLine", [["null", { ...line, sellerShippedOnMarketplace: null }], ["판매처 송장", { ...line, tracking }], ["누른 표시", { ...line, supplierDidNotShip: { markedAt: later } }], ["발송 시각", { ...line, dispatchedAt: at }]]);
  });
});

describe("겹침과 켜는 순서", () => {
  it("같은 뜻은 같은 말을 쓰고 다른 뜻은 이름과 설명으로 가른다", () => {
    expect(schemas.HomeExcludedReason.enum).toContain(Object.keys(contract.sameMeaning)[0]);
    expect(schemas.Batch.properties.manualHandoff.properties.marketplaceShippedOrderCount).toBeDefined();
    expect(schemas.OrderItem.properties.marketplaceDispatched).toBeUndefined();
    expect(schemas.OrderItem.properties.closedByMarketplace.description).toContain("우리가 올린 송장으로 끝난 주문(TRN-ORD-24·27)도 null");
    expect(contract.differentMeaning["HomeTaskDetail.marketplaceDispatched"]).toContain("우리가 올린 송장으로 처리된 것도 true");
  });
  it("새 선택 필드마다 없음과 null의 뜻이 있고 API.md가 같은 이름과 순서를 적는다", () => {
    const section = guide.slice(guide.indexOf("## 22. 판매처에서 이미 발송된 주문"));
    expect(section.length).toBeGreaterThan(1000);
    for (const [name, fields] of Object.entries({ NormalizedOrder: ["carrierCode", "trackingNumber", "dispatchedAt"], RecipientView: ["notCollected"], OrderItem: ["closedByMarketplace"], PayoutLine: ["marketplaceTracking"], TradeOrderDetailLine: ["sellerShippedOnMarketplace"], HomeTaskShipment: ["source"] })) for (const field of fields) {
      expect(schemas[name].required, `${name}.${field}`).not.toContain(field);
      expect(`${schemas[name].properties[field].description}${schemas[name].description}`, `${name}.${field}`).toContain("필드가 없으면");
      expect(section, `${name}.${field}`).toContain(field);
    }
    expect(section).toMatch(/\| `sold_out`.+송장을 읽지 못했으면 위와 같은 말도 보인다/);
    expect(section).toMatch(/\| `after_order`.+읽지 못했으면 “판매처에서 발송 확인됨”과 “송장번호는 판매처에서 확인해 주세요”를 보인다/);
    expect(section).toMatch(/`before_order`.+송장을 읽지 못했으면 "송장번호는 판매처에서 확인해 주세요"/);
    expect(contract.enableOrder).toEqual(["contract", "web", "server_read_and_actions", "server_collect_receiver", "collect_adapters"]);
    for (const text of ["markSupplierDidNotShip", "marketplaceShippedOrderCount", "SUPPLIER_DID_NOT_SHIP_ALREADY_MARKED", "TradeMarketplaceShippedPush", "켜는 순서", "T277-242", "T277-273", "T277-115", "T277-276", "T277-243", "#304"]) expect(section).toContain(text);
    for (const text of [section, JSON.stringify(contract)]) expect(text).not.toMatch(/R409|R411|보류를 풀지도/);
  });
});
