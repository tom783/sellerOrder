import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as policy } from "../../../apps/web/app/_shell/policy-api.generated.ts";
import { order } from "./fixtures/work-read.ts";

// T277-241 판매처에서 이미 발송된 주문의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md"), copy = read("docs/COPY.md");
const planning = JSON.parse(read("docs/planning/index.json"));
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
const transitions = new Map<string, { id: string; from: string; to: string; feedback: string; condition: string }>();
(function walk(node: unknown) {
  if (Array.isArray(node)) return node.forEach(walk);
  if (!node || typeof node !== "object") return;
  const row = node as { id?: string; from?: string; to?: string; feedback: string; condition: string };
  if (row.id?.startsWith("TRN-") && row.from && row.to) transitions.set(row.id, row as never);
  Object.values(node).forEach(walk);
})(planning);

const at = "2026-12-24T09:00:00Z", later = "2026-12-25T01:00:00Z";
const recipient = { name: "합성수취인", phone: "050-0000-0000", address1: "합성 주소" };
const collected = {
  externalOrderProductId: "line-1", externalOrderId: "order-1", externalProductId: "product-1", externalOptionId: null, productName: "사과", optionText: "3kg", quantity: 1,
  rawState: "배송중", orderedAt: at, paidAt: at, recipient, deliveryMemo: null, shipmentDueAt: null, lineGrossAmount: null, lineDiscountAmount: null, orderType: "NORMAL",
  originalExternalOrderProductId: null, externalExchangeClaimId: null,
};
const tracking = { carrierCode: "CJ대한통운", trackingNumber: "123-456", validationState: "미검증", validationErrors: [], source: "marketplace", receivedAt: later, confirmedAt: later } satisfies S["Tracking"];
const closure: S["MarketplaceClosure"] = { phase: "after_order", confirmedAt: later, dispatchedAt: at, supplierDidNotShip: { markedAt: null } };
const closed = { ...order, rawState: "배송중", fulfillmentState: "발송처리완료", supplierId: "supplier-1", tracking, closedByMarketplace: closure } satisfies S["OrderItem"];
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
    expect(contract.dispatchedState).toContain("rawState로만");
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
  it("가져오지 않은 주문은 30일 뒤에도 가져오지 않음이고 배송 메모가 없다", () => {
    accept("OrderItem", [["처음 읽을 때 이미 발송됨", first], ["30일 뒤", { ...first, fulfillmentState: "수취인가림" }]]);
    check("OrderItem", { ...first, deliveryMemo: "문 앞" }, false);
    check("OrderItem", { ...closed, deliveryMemo: "문 앞" });
  });
});

describe("③ 송장의 출처", () => {
  it("판매처에서 읽은 송장은 검사 결과와 오류가 없고 확인한 시각이 있다", () => {
    check("Tracking", tracking);
    reject("Tracking", [["통과", { ...tracking, validationState: "통과" }], ["오류", { ...tracking, validationState: "오류" }], ["오류 목록", { ...tracking, validationErrors: [{ path: "/trackingNumber", code: "DUPLICATE", message: "겹침" }] }],
      ["확인 시각 없음", { ...tracking, confirmedAt: null }], ["모르는 출처", { ...tracking, source: "toss" }], ["택배사 모름", { ...tracking, carrierCode: null }], ["번호 모름", { ...tracking, trackingNumber: null }], ["넣은 사람", { ...tracking, submittedBy: null }]]);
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
      ["우리가 올린 송장으로 끝남", { ...closed, tracking: { ...tracking, source: "seller" }, closedByMarketplace: null }], ["옛 서버", order]]);
    reject("OrderItem", [["끝난 사실 없음", { ...closed, closedByMarketplace: null }], ["끝난 사실 필드 없음", without(closed, "closedByMarketplace")], ["끝나지 않은 상태", { ...closed, fulfillmentState: "발주전송됨" }], ["멈춘 상태", { ...closed, fulfillmentState: "이행중단" }]]);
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
  it("60과 62를 본문 없는 요청 하나로 받고 두 전이는 상태를 바꾸지 않는다", () => {
    expect(operation.operationId).toBe("markSupplierDidNotShip");
    expect(operation.requestBody).toBeUndefined();
    expect(operation["x-state-transitions"].map((row: { id: string; from: string; to: string }) => [row.id, row.from, row.to])).toEqual(["TRN-ORD-60", "TRN-ORD-62"].map(id => [id, transitions.get(id)!.from, transitions.get(id)!.to]));
    for (const row of operation["x-state-transitions"]) expect(row.from).toBe(row.to);
    expect(contract.supplierDidNotShip).toMatchObject({ operation: "markSupplierDidNotShip", oncePerOrder: true, checkOrder: ["authorization", "replay", "reason_409", "revision_412"], unchanged: ["fulfillmentState", "maskAt", "recipient"] });
    expect(api["x-screen-operations"]["SCR-02"]).toContain("markSupplierDidNotShip");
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
    const line = { lineId: "l", productId: null, optionId: null, amountKrw: 1000 };
    const mark: policy["schemas"]["PayoutMarketplaceTracking"] = { orderItemId: "o", orderRevision: 3, trackingKnown: true, supplierDidNotShip: { markedAt: null } };
    accept("PayoutLine", [["옛 서버", line], ["보통 줄", { ...line, marketplaceTracking: null }], ["판매처 송장", { ...line, marketplaceTracking: mark }], ["송장을 읽지 못함", { ...line, marketplaceTracking: { ...mark, trackingKnown: false } }], ["완료 뒤 누름", { ...line, marketplaceTracking: { ...mark, supplierDidNotShip: { markedAt: later } } }]]);
    reject("PayoutLine", [["판 없음", { ...line, marketplaceTracking: without(mark, "orderRevision") }], ["송장번호", { ...line, marketplaceTracking: { ...mark, trackingNumber: "1" } }], ["받는 사람", { ...line, marketplaceTracking: { ...mark, recipient: absent } }], ["버튼 정보 null", { ...line, marketplaceTracking: { ...mark, supplierDidNotShip: null } }]]);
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
  it("답은 기존 operation 하나이고 기획의 전이를 따른다", () => {
    const rule = api["x-manual-handoff-contract"].marketplaceShipped, answer = api.paths["/batches/{batchId}/handoff-resolution"].post;
    expect(rule.answer).toBe(answer.operationId);
    const listed = answer["x-state-transitions"].map((row: { id: string }) => row.id);
    for (const id of [...rule.alreadyDelivered, ...rule.notDelivered, ...rule.emptyAfterAnswer]) expect(listed).toContain(id);
    for (const row of answer["x-state-transitions"].filter((item: { id: string }) => item.id.startsWith("TRN-ORD-5"))) expect([row.from, row.to]).toEqual([transitions.get(row.id)!.from, transitions.get(row.id)!.to]);
    expect(schemas.BatchHandoffResolution.properties.decision.enum).toEqual(["already_delivered", "not_delivered"]);
    const delivered = api.paths["/batches/{batchId}/delivered"].post;
    expect(delivered.description).toContain(rule.whilePending.markDelivered.shippedOnlyReason);
    for (const code of [rule.whilePending.markDelivered.canceled, rule.whilePending.markDelivered.shippedOnly]) expect(delivered["x-error-codes"]["409"]).toContain(code);
  });
});

describe("⑥ 연결된 공급처의 알림", () => {
  const push = { id: "n1", kind: "trade_marketplace_shipped", message: "판매자가 판매처에 송장을 넣었어요. 직접 보낸 주문이 아니면 보내지 마세요", link: "/received-orders/order-1" };
  it("받는 사람 정보와 주문, 송장을 넣을 자리가 없다", () => {
    check("TradeMarketplaceShippedPush", push);
    expect(copy).toContain(push.message);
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
    expect(schemas.OrderItem.properties.closedByMarketplace.description).toContain("우리가 올린 송장으로 끝난 주문도 null");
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
    expect(contract.enableOrder).toEqual(["contract", "web", "server_read_and_actions", "server_collect_receiver", "collect_adapters"]);
    for (const text of ["markSupplierDidNotShip", "marketplaceShippedOrderCount", "SUPPLIER_DID_NOT_SHIP_ALREADY_MARKED", "TradeMarketplaceShippedPush", "켜는 순서", "T277-242"]) expect(section).toContain(text);
  });
});
