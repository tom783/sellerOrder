import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { dispatchPage, partialSummary, summary } from "./fixtures/home-filter.ts";

// T277-251 할 일 상세의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Task = S["HomeTask"];
type Detail = NonNullable<Task["detail"]>;
type Example = [string, unknown];
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const schemas = api.components.schemas, contract = api["x-home-v2-contract"];
const root = "https://sellerorder.invalid/task-detail";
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

const at = "2026-12-24T09:00:00Z";
const time = (kind: S["HomeTaskDeadline"]["kind"]): S["HomeTaskDeadline"] => ({ kind, when: { precision: "datetime", date: "2026-12-24", at } });
const none = { dueAt: null, deadline: null }, urgent = { urgent: true, state: "긴급" as const };
const due = (kind: S["HomeTaskDeadline"]["kind"]) => ({ dueAt: at, deadline: time(kind) });
const target = (kind: S["HomeTaskTarget"]["kind"]): S["HomeTaskTarget"] => ({ kind, id: `${kind}-1`, salesSourceId: null, listingIdentity: null });
const product = { productId: "p1", productName: "사과", salesOptionId: "o1", optionName: "3kg" };
const supplier = { supplierId: "s1", name: "온담푸드" };
const base: Task = { id: "task-1", processingAction: "tracking_confirmation", target: target("order_item"), category: "송장", group: "other", urgent: false, relation: "product",
  products: [product], state: "열림", ...none, reason: "합성 근거", affectedCount: 1, actions: [] };
const claim = (type: S["HomeTaskClaim"]["type"], claimTask: S["HomeTaskClaimKind"], patch: Partial<Task> = {}, detail: Detail = {}): Task => ({ ...base, processingAction: "claim_confirmation", target: target("claim"), category: "클레임", group: "stock_claim",
  badgeKind: type === "cancel" ? (claimTask === "cancel_before_shipping" ? "cancel_block" : "cancel_check") : type === "return" ? "return_check" : "exchange_check",
  claim: { type, shipped: claimTask !== "cancel_before_shipping" && claimTask !== "cancel_while_sending" }, ...patch, detail: { orderNumber: "1", claimId: "claim-1", claimTask, ...detail } });
// T277-168 클레임이 끝난 뒤의 두 할 일. 자세한 계약은 claim-followup.contract.test.ts가 본다.
const followup = (type: S["HomeTaskClaim"]["type"], claimTask: "shipment_resume_notice" | "send_back_to_customer"): Task => claimTask === "shipment_resume_notice"
  ? claim(type, claimTask, { ...due("shipping"), processingAction: claimTask, target: target("order_item"), claim: { type, shipped: false } }, { claimState: "고객철회됨", supplier, sentOutsideConnection: false })
  : claim(type, claimTask, { processingAction: claimTask, target: target("order_item") }, { claimState: "거부완료", supplier, recipientMasked: false });
const shipment: S["HomeTaskShipment"] = { carrierCode: "CJ", trackingNumber: "123456789012", receivedAt: at, shipmentRevision: 2, orderRevision: 7 };
const answer = (state: string) => ({ state, result: null, answeredAt: null, reasonCode: null, reasonText: null });
const set = (task: Task, detail: object, patch: object = {}): unknown => ({ ...task, ...patch, detail: { ...task.detail, ...detail } });

const sending = claim("cancel", "cancel_while_sending", { ...urgent, ...due("cancel_claim") }, { claimState: "감지됨" });
const shipped = claim("cancel", "already_shipped", due("cancel_claim"), { claimState: "출고됨", shipment, marketplaceDispatched: false, supplierAnswer: { state: "answered", result: "already_shipped", answeredAt: at, reasonCode: null, reasonText: null } });
const canceled = claim("cancel", "canceled_shipment", { ...urgent, target: target("order_item") }, { claimState: "출고됨", supplier, shipment });
const delayed = claim("return", "collection_delayed", { ...urgent, ...due("return_claim") }, { supplier });
const exchange = claim("exchange", "claim_check", {}, { replacement: "stopped", claimState: "재발송대기" });
const trackingCheck: Task = { ...base, badgeKind: "tracking_check", detail: { orderNumber: "1", supplier, shipment, trackingIssue: { reason: "format", sentBy: "connected_supplier", duplicates: [] } } };
const applyCheck: Task = { ...base, badgeKind: "tracking_apply_check", detail: { orderNumber: "1", shipment: { ...shipment, uploadedAt: at } } };
const listingIdentity: S["ListingConnectionIdentity"] = { kind: "external_product_id", externalProductId: "sale-1", productNameRaw: null, optionText: "3kg" };
const listingTarget: S["HomeTaskTarget"] = { kind: "listing_connection", id: null, salesSourceId: "source-1", listingIdentity };
const connection: Task = { ...base, processingAction: "mapping", target: listingTarget, category: "발주·상품", group: "connection_inventory", badgeKind: "connection_check",
  detail: { waitingOrderCount: 2, earliestShippingDeadline: null, connectionCheck: { reason: "renamed", optionName: { before: "3kg", now: "5kg" } } } };
const removed: Task = { ...connection, relation: "unlinked_sale", products: [], listing: { salesSourceId: "source-1", listingIdentity, productName: "제주 감귤", optionName: "3kg" },
  detail: { ...connection.detail, connectionCheck: { reason: "product_removed", previousProduct: { productName: "감귤", optionName: "3kg" } } } };
const changed: Task = { ...base, processingAction: "supply_product_reconfirmation", taskKind: "supply_product_reconfirmation", target: target("sale_option"), category: "발주·상품", group: "connection_inventory", badgeKind: "supply_product_changed",
  detail: { supplier, waitingOrderCount: 4, supplyLink: { connectionId: "c1", linkId: "l1", quantityMultiplier: 2, changes: [{ before: "5kg", now: "3kg" }] } } };
const unlinked: Task = { ...changed, processingAction: "supply_connection_removed", taskKind: "supply_connection_removed", badgeKind: "supply_connection_removed",
  detail: { supplier, waitingOrderCount: 4, supplyLink: { connectionId: "c1", linkId: "l1", unlinkedAt: at, unlinkedBy: "trading_partner", requestedAt: null } } };
const soldOut: Task = { ...base, processingAction: "inventory_out_of_stock", taskKind: "inventory_out_of_stock", stockCauses: ["trading_partner"], target: target("sale_option"), category: "발주·상품", group: "stock_claim", badgeKind: "out_of_stock",
  detail: { supplier, waitingOrderCount: 3, earliestShippingDeadline: time("shipping").when } };

describe("클레임 할 일의 종류", () => {
  it("종류마다 맞는 할 일을 받는다", () => {
    accept("HomeTask", [["나가기 전 취소", claim("cancel", "cancel_before_shipping", due("cancel_claim"))], ["보내는 중(취소 처리 기한)", sending], ["보내는 중(발송 기한, R404)", { ...sending, ...due("shipping") }], ["보내는 중의 정보 줄(주문번호, 공급처, 취소 처리 기한)", set(sending, { orderNumber: "1", supplier })], ["이미 출고됨", shipped], ["취소된 주문 출고", canceled],
      ["취소의 클레임 확인 필요", claim("cancel", "claim_check", due("shipping"))], ["회수 안내", claim("return", "collection_notice", due("return_claim"), { supplier })], ["회수 지연", delayed],
      ["교환 회수 지연", claim("exchange", "collection_delayed", { ...urgent, ...due("exchange_claim") })], ["판매처에서 처리", claim("return", "marketplace_processing", due("return_claim"))], ["교환의 클레임 확인 필요", exchange],
      ["맡아서 급한 표시가 없는 보내는 중", { ...sending, urgent: false, state: "담당중" }], ["맡아서 급한 표시가 없는 취소된 주문 출고", { ...canceled, urgent: false, state: "담당중" }], ["클레임이 대상인 취소된 주문 출고", { ...set(canceled, { claimId: undefined }) as Task, target: target("claim") }],
      ["종류를 모름", set(shipped, { claimTask: null, shipment: undefined, marketplaceDispatched: undefined })], ["맡아서 급한 표시가 없는 회수 지연", { ...delayed, urgent: false, state: "담당중" }],
      ["다시 보내 달라고 알리기", followup("cancel", "shipment_resume_notice")], ["돌려보내기", followup("return", "send_back_to_customer")], ["교환의 돌려보내기", followup("exchange", "send_back_to_customer")]]);
    expect(contract.taskDetail.claimTasks.map((row: { kind: string }) => row.kind)).toEqual(schemas.HomeTaskClaimKind.enum);
    for (const kind of schemas.HomeTaskClaimKind.enum) expect(guide.includes(`\`${kind}\``), kind).toBe(true);
  });
  it("종류는 클레임의 구분과 등록부가 정한 짝만 받는다", () => {
    for (const { kind, claimType } of contract.taskDetail.claimTasks as { kind: S["HomeTaskClaimKind"]; claimType: string[] }[]) for (const type of ["cancel", "return", "exchange"] as const) {
      const late = kind === "canceled_shipment" || kind === "collection_delayed" ? urgent : kind === "cancel_while_sending" ? { ...urgent, ...due("cancel_claim") } : {};
      const task = kind === "shipment_resume_notice" || kind === "send_back_to_customer" ? followup(type, kind) : claim(type, kind, late);
      check("HomeTask", task, claimType.includes(type), `${type} ${kind}`);
    }
  });
  it("종류와 어긋나는 배지, 기한, 급함을 거부한다", () => {
    reject("HomeTask", [["취소 차단인데 이미 출고됨", { ...shipped, badgeKind: "cancel_block" }], ["취소 확인인데 나가기 전", { ...claim("cancel", "cancel_before_shipping"), badgeKind: "cancel_check" }],
      ["종류는 아는데 배지를 모름", { ...claim("cancel", "claim_check"), badgeKind: null }], ["송장의 할 일에 클레임 종류", { ...base, detail: { claimTask: null } }], ["송장의 할 일에 클레임 ID", { ...base, detail: { claimId: "c" } }], ["빈 클레임 ID", set(shipped, { claimId: null })],
      ["보내는 중인데 반품 처리 기한", { ...sending, ...due("return_claim") }], ["보내는 중인데 교환 처리 기한", { ...sending, ...due("exchange_claim") }], ["보내는 중인데 기한 없이 급함", { ...sending, ...none }], ["보내는 중인데 나갔다고 함", { ...sending, claim: { type: "cancel", shipped: true } }],
      ["취소된 주문 출고의 기한", { ...canceled, ...due("cancel_claim") }], ["취소된 주문 출고가 그냥 열림", { ...canceled, urgent: false, state: "열림" }], ["회수 지연이 그냥 열림", { ...delayed, urgent: false, state: "열림" }],
      ["기한을 모르는데 급한 이미 출고됨", { ...shipped, ...urgent, ...none }], ["기한을 모르는데 급한 회수 안내", { ...claim("return", "collection_notice"), ...urgent }],
      ["이미 출고됨의 교환 기한", { ...shipped, ...due("exchange_claim") }], ["모르는 종류", set(shipped, { claimTask: "resend_notice" })]]);
  });
  it("보내는 중에 온 취소는 취소 처리 기한, 발송 기한, 기한 없음을 받고 기한 없이 급하면 거부한다 (R404)", () => {
    const calm = { urgent: false, state: "열림" };
    accept("HomeTask", [["취소 처리 기한, 급함", sending], ["발송 기한, 급함", { ...sending, ...due("shipping") }], ["기한 없음, 급하지 않음", { ...sending, ...none, ...calm }],
      ["취소 처리 기한이 있는데 급하지 않음", { ...sending, ...calm }], ["발송 기한이 있는데 급하지 않음", { ...sending, ...due("shipping"), ...calm }], ["기한 없이 맡음", { ...sending, ...none, urgent: false, state: "담당중" }],
      ["맡음", { ...sending, urgent: false, state: "담당중" }], ["미룸", { ...sending, urgent: false, state: "미룸" }]]);
    reject("HomeTask", [["기한 없이 급함", { ...sending, ...none }], ["기한 없이 급함(열림)", { ...sending, ...none, state: "열림" }], ["긴급인데 급하지 않음", { ...sending, urgent: false }], ["종류를 모르는 기한", { ...sending, deadline: null }], ["기한 필드가 없음", { ...sending, deadline: undefined }]]);
  });
  it("생길 때부터 급한 두 종류는 긴급이면 급하고, 열림일 수 없다", () => {
    for (const [name, task] of [["취소된 주문 출고", canceled], ["회수 지연", delayed]] as const) {
      accept("HomeTask", [[name, task], [`${name}: 맡음`, { ...task, urgent: false, state: "담당중" }], [`${name}: 미룸`, { ...task, urgent: false, state: "미룸" }]]);
      reject("HomeTask", [[`${name}: 긴급인데 급하지 않음`, { ...task, urgent: false }], [`${name}: 열림`, { ...task, urgent: false, state: "열림" }]]);
    }
  });
  it("발주 전이라는 답은 나가기 전의 취소에만 준다", () => {
    const beforeOrder = { supplierAnswer: answer("before_order") };
    accept("HomeTask", [["나가기 전", set(claim("cancel", "cancel_before_shipping"), beforeOrder)], ["보내는 중의 모름", set(sending, { supplierAnswer: null })]]);
    reject("HomeTask", [["보내는 중", set(sending, beforeOrder)], ["보내는 중의 기다림", set(sending, { supplierAnswer: answer("waiting") })], ["이미 출고됨", set(shipped, beforeOrder)], ["취소된 주문 출고", set(canceled, beforeOrder)], ["클레임 확인 필요", set(claim("cancel", "claim_check"), beforeOrder)]]);
  });
  it("상품주문이 대상인 취소된 주문 출고는 클레임 ID가 있어야 한다", () => {
    check("HomeTask", canceled); check("HomeTask", set(canceled, { claimId: undefined }), false);
  });
  it("연결되지 않은 주문도 이미 출고됨, 취소된 주문 출고, 클레임 확인 필요가 된다", () => {
    const { supplier: _, ...canceledDetail } = canceled.detail!; void _;
    const open = (task: Task, detail: object = {}): unknown => ({ ...task, relation: "unlinked_claim", products: [], target: target("claim"), listing: { salesSourceId: "source-1", listingIdentity, productName: "제주 감귤", optionName: "3kg" }, detail: { ...task.detail, ...detail } });
    const notAsked = { supplierAnswer: answer("not_asked"), marketplaceDispatched: true };
    accept("HomeTask", [["나가기 전", open(claim("cancel", "cancel_before_shipping"), { supplierAnswer: answer("before_order") })], ["이미 출고됨", open(shipped, notAsked)], ["취소된 주문 출고", open({ ...canceled, detail: canceledDetail })],
      ["취소의 클레임 확인 필요", open(claim("cancel", "claim_check", due("cancel_claim")))], ["판매처에서 처리", open(claim("return", "marketplace_processing"))]]);
    reject("HomeTask", [["보내는 중", open(sending)], ["회수 안내", open(claim("return", "collection_notice"))], ["회수 지연", open({ ...delayed, detail: { claimId: "c1", claimTask: "collection_delayed" } })],
      ["공급처의 답", open(shipped, { ...notAsked, supplierAnswer: answer("waiting") })], ["공급처", open(canceled)]]);
    expect(guide).not.toContain("취소는 발주 전이므로");
  });
  it("T277-168이 여는 두 할 일은 종류를 갖고, 종류를 모를 때는 null로 온다", () => {
    for (const task of [followup("cancel", "shipment_resume_notice"), followup("return", "send_back_to_customer")]) check("HomeTask", set(task, { claimTask: undefined }), false, task.processingAction);
    expect(contract.taskDetail.notHere).toBeUndefined();
    expect(contract.taskDetail.buttonsWithoutOperation).toEqual({});
  });
});

describe("이미 출고됨과 교환의 클레임 확인 필요", () => {
  it("판매처에서 이미 발송 처리됐으면 발송 기한을 쓰지 않는다 (R387)", () => {
    accept("HomeTask", [["발송 처리 전의 발송 기한", { ...shipped, ...due("shipping"), ...urgent }], ["발송 처리 뒤의 취소 기한", set(shipped, { marketplaceDispatched: true }, urgent)],
      ["발송 처리 뒤 기한을 모름", set(shipped, { marketplaceDispatched: true }, none)], ["발송 처리됐는지 모름", set(shipped, { marketplaceDispatched: null })]]);
    reject("HomeTask", [["발송 처리 뒤의 발송 기한", set(shipped, { marketplaceDispatched: true }, due("shipping"))], ["발송 처리 뒤 종류 없는 기한", set(shipped, { marketplaceDispatched: true }, { deadline: null })],
      ["발송 처리 뒤 기한 없이 급함", set(shipped, { marketplaceDispatched: true }, { ...none, ...urgent })], ["다른 할 일의 발송 처리", set(canceled, { marketplaceDispatched: true })]]);
  });
  it("공급처에 물은 적이 없으면 받은 송장으로 적는다", () => {
    const answer = { state: "not_asked", result: null, answeredAt: null, reasonCode: null, reasonText: null };
    accept("HomeTask", [["물은 적 없음", set(shipped, { supplierAnswer: answer })], ["송장도 모름", set(shipped, { supplierAnswer: answer, shipment: null })], ["답을 모름", set(shipped, { supplierAnswer: null })]]);
    reject("HomeTask", [["물은 적 없는데 답한 시각", set(shipped, { supplierAnswer: { ...answer, answeredAt: at } })], ["물은 적 없는데 송장 자리도 없음", set(shipped, { supplierAnswer: answer, shipment: undefined })],
      ["나가기 전 취소", set(claim("cancel", "cancel_before_shipping"), { supplierAnswer: answer })]]);
  });
  it("재발송을 이미 보냈을 때만 공급처를 주고, 끝난 교환은 기한이 없고 급하지 않다", () => {
    accept("HomeTask", [["이미 보냄", set(exchange, { replacement: "shipped", supplier })], ["보냈는데 공급처를 모름", set(exchange, { replacement: "shipped", supplier: null })], ["모름", set(exchange, { replacement: null })],
      ["끝나지 않은 교환의 처리 기한", { ...exchange, ...due("exchange_claim"), ...urgent }]]);
    reject("HomeTask", [["보냈는데 공급처 자리 없음", set(exchange, { replacement: "shipped" })], ["멈췄는데 공급처", set(exchange, { supplier })], ["끝난 교환이 급함", { ...exchange, ...urgent }], ["교환의 발송 기한", { ...exchange, ...due("shipping") }],
      ["취소의 재발송", set(claim("cancel", "claim_check"), { replacement: "none" })], ["다른 종류의 재발송", set(delayed, { replacement: "none" })]]);
  });
});

describe("송장", () => {
  it("송장 확인의 까닭과 겹친 주문을 받는다", () => {
    const issue = (value: unknown) => set(trackingCheck, { trackingIssue: value }), same = { orderItemId: "o2", orderNumber: "TS-100254", uploaded: true };
    accept("HomeTask", [["글자 오류", trackingCheck], ["겹침", issue({ reason: "duplicate", sentBy: "seller", duplicates: [same, { orderItemId: "o3", orderNumber: null, uploaded: null }] })],
      ["겹친 주문을 모름", issue({ reason: "duplicate", sentBy: null, duplicates: null })], ["까닭을 모름", issue({ reason: null, sentBy: null, duplicates: null })], ["전부 모름", issue(null)], ["송장을 모름", set(trackingCheck, { shipment: null })]]);
    reject("HomeTask", [["겹쳤는데 빈 목록", issue({ reason: "duplicate", sentBy: null, duplicates: [] })], ["글자 오류에 겹친 주문", issue({ reason: "format", sentBy: null, duplicates: [same] })], ["글자 오류인데 겹친 주문을 모름", issue({ reason: "format", sentBy: null, duplicates: null })],
      ["까닭을 모르는데 빈 목록", issue({ reason: null, sentBy: null, duplicates: [] })], ["올라갔는지 빠짐", issue({ reason: "duplicate", sentBy: null, duplicates: [{ orderItemId: "o2", orderNumber: "1" }] })],
      ["받는 사람", issue({ reason: "duplicate", sentBy: null, duplicates: [{ ...same, recipientName: "가명" }] })], ["다른 할 일의 까닭", set(applyCheck, { trackingIssue: null })]]);
  });
  it("송장에는 그 상품주문의 판이 늘 있다", () => {
    const { orderRevision: _, ...rest } = shipment; void _;
    check("HomeTaskShipment", shipment); check("HomeTaskShipment", rest, false);
  });
  it("올린 시각은 송장 반영 확인에만, 송장은 네 할 일에만 있다", () => {
    accept("HomeTask", [["송장 반영 확인", applyCheck], ["올린 시각을 모름", set(applyCheck, { shipment: { ...shipment, uploadedAt: null } })], ["받은 시각을 모름", set(trackingCheck, { shipment: { ...shipment, receivedAt: null } })]]);
    reject("HomeTask", [["올린 시각이 빠짐", set(applyCheck, { shipment })], ["송장 확인의 올린 시각", set(trackingCheck, { shipment: { ...shipment, uploadedAt: at } })], ["회수 지연의 송장", set(delayed, { shipment })], ["송장 입력의 송장", set(trackingCheck, { trackingIssue: undefined }, { badgeKind: "tracking_input" })],
      ["판이 빠짐", set(trackingCheck, { shipment: { ...shipment, shipmentRevision: undefined } })]]);
  });
});

describe("연결 확인과 거래처 상품", () => {
  it("까닭마다 바뀐 것만 전과 지금으로 준다", () => {
    const reason = (value: unknown) => set(connection, { connectionCheck: value });
    accept("HomeTask", [["옵션이 바뀜", connection], ["처음 보는 이름, 앞 이름을 모름", reason({ reason: "first_seen", productName: { before: null, now: "제주 감귤" }, optionName: { before: "3kg", now: "3kg" } })], ["까닭과 앞 이름을 모름", reason({ reason: null, productName: { before: null, now: "제주 감귤" }, optionName: { before: null, now: "3kg" } })], ["옵션이 새로 생김", reason({ reason: "renamed", optionName: { before: "", now: "5kg" } })],
      ["판매를 멈춤", reason({ reason: "sales_stopped" })], ["까닭을 모름", reason({ reason: null })], ["전부 모름", reason(null)]]);
    reject("HomeTask", [["바뀌었는데 바뀐 것이 없음", reason({ reason: "renamed" })], ...(["renamed", "first_seen", null]).map<Example>(value => [`앞 이름을 모르는데 옵션이 없음 ${value}`, reason({ reason: value, productName: { before: null, now: "나" } })]), ["멈췄는데 바뀐 것", reason({ reason: "sales_stopped", productName: { before: "가", now: "나" } })], ["앞 값 자리가 없음", reason({ reason: "renamed", productName: { now: "나" } })],
      ["지금 값을 모름", reason({ reason: "renamed", productName: { before: "가", now: null } })], ["다른 할 일", set(changed, { connectionCheck: null })]]);
    expect(schemas.HomeTaskTextChange.properties.before.description).toContain("마지막으로 연결을 맞다고 확인한 때의 값");
    expect(schemas.HomeTaskTextChange.properties.now.description, "읽지 못한 값을 빈 글로 주지 않는다").toContain("빈 글이 아니라 connectionCheck나 changes를 null로 준다");
  });
  it("연결된 내 상품이 삭제되면 상품 없는 줄로 준다", () => {
    accept("HomeTask", [["삭제됨", removed], ["이름을 모름", set(removed, { connectionCheck: { reason: "product_removed", previousProduct: null } })], ["까닭을 모름", set(removed, { connectionCheck: { reason: null } })]]);
    reject("HomeTask", [["삭제됐는데 상품 줄", set(connection, { connectionCheck: removed.detail!.connectionCheck })], ["상품이 있는데 상품 없는 줄", set(removed, { connectionCheck: { reason: "sales_stopped" } })], ["판매처 상품명이 없음", { ...removed, listing: undefined }],
      ["연결됐던 상품 자리가 없음", set(removed, { connectionCheck: { reason: "product_removed" } })], ["삭제가 아닌데 연결됐던 상품", set(connection, { connectionCheck: { reason: "sales_stopped", previousProduct: null } })]]);
    // 목록 줄은 기존 종류를 그대로 쓴다. 판매 금액은 비운다.
    const row: S["HomeTaskRow"] = { id: "row-1", kind: "unlinked_sale", group: "connection_inventory", displayName: "제주 감귤", representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null,
      optionName: "3kg", taskId: "task-1", processingAction: "mapping", target: listingTarget, badge: { kind: "connection_check", multipleKinds: false, deadline: null } };
    check("HomeTaskRow", row); check("HomeTaskRow", { ...row, sortRevenue: { currency: "KRW", amount: 0 } }, false, "판매 금액 0원");
  });
  it("거래처 상품 바뀜과 끊김은 서로 다른 값을 준다", () => {
    const link = (task: Task, patch: object) => set(task, { supplyLink: { ...task.detail!.supplyLink!, ...patch } });
    accept("HomeTask", [["바뀜", changed], ["바뀐 내용을 모름", link(changed, { changes: null, quantityMultiplier: null })], ["앞 규격을 모름", link(changed, { changes: [{ before: null, now: "3kg" }] })],
      ["끊김", unlinked], ["내가 끊고 다시 요청함", link(unlinked, { unlinkedBy: "seller", requestedAt: at })], ["언제 누가 끊었는지 모름", link(unlinked, { unlinkedBy: null, unlinkedAt: null })], ["연결을 모름", set(unlinked, { supplyLink: null })]]);
    reject("HomeTask", [["바뀜에 끊긴 시각", link(changed, { unlinkedAt: at })], ["끊김에 바뀐 내용", link(unlinked, { changes: null })], ["바뀐 내용 자리가 없음", link(changed, { changes: undefined })], ["빈 바뀐 내용", link(changed, { changes: [] })],
      ["끊은 쪽 자리가 없음", link(unlinked, { unlinkedBy: undefined })], ["배수 0", link(changed, { quantityMultiplier: 0 })], ["거래처 품절의 연결", set(soldOut, { supplyLink: null })]]);
  });
});

describe("판매처에서 처리할 할 일의 상세(T277-284)", () => {
  const cancelBlock = claim("cancel", "cancel_before_shipping", {}, { claimState: "판매처처리가능" });
  const returnCheck = claim("return", "marketplace_processing", {}, { claimState: "판매처처리대기" });
  const exchangeCheck = claim("exchange", "marketplace_processing", {}, { claimState: "판매처처리대기" });
  const unrelated: Task = { ...base, target: target("connection"), category: "연결·실행기", relation: "unrelated", group: undefined, products: [] };

  it("주문 하나에 귀속된 상세에 HTTPS 주소 또는 null을 받는다(R550)", () => {
    const soldOutOrder: Task = { ...base, processingAction: "supplier_resolution", group: "stock_claim", category: "발주·상품", badgeKind: "out_of_stock", detail: { orderNumber: "1" } };
    const url = "https://seller.example/orders/1";
    for (const task of [soldOutOrder, cancelBlock, shipped, delayed, returnCheck, exchangeCheck, applyCheck]) {
      check("HomeTask", task, true, "필드 누락");
      check("HomeTask", set(task, { marketplaceOrderUrl: null }), true, "주소 미확인");
      check("HomeTask", set(task, { marketplaceOrderUrl: url }), true, "주문 주소 확인");
    }
    check("HomeTask", set(returnCheck, { marketplaceOrderUrl: url.padEnd(2048, "a") }), true, "최대 길이 주소");
    reject("HomeTask", [
      ["상품 단위 품절", set(soldOut, { marketplaceOrderUrl: url })],
      ["송장 확인", set(trackingCheck, { marketplaceOrderUrl: url })],
      ["버튼이 없는 취소", set(sending, { marketplaceOrderUrl: url })],
      ...["", "/orders/1", "http://seller.example/orders/1", "https://token@seller.example/orders/1", url.padEnd(2049, "a")].map<Example>(value => [value.slice(0, 80), set(returnCheck, { marketplaceOrderUrl: value })]),
    ]);
    expect(contract.marketplaceCheck.orderLink.unavailable).toContain("지금 확인을 처음부터 보인다");
    expect(guide).toContain(contract.marketplaceCheck.orderLink.soldOutWithoutUrl);
  });

  it("상품과 무관한 판매처 연결 까닭 네 가지와 미확인을 가른다", () => {
    const issue = (value: unknown) => set(unrelated, { salesChannelConnectionIssue: value });
    check("HomeTask", unrelated, true, "필드 누락");
    check("HomeTask", issue(null), true, "까닭 미확인");
    check("HomeTask", issue({ reason: "disconnect_scheduled", disconnectsOn: "2027-01-03" }), true, "확인한 한국 날짜");
    for (const reason of ["disconnect_scheduled", "disconnected", "access_restricted", "file_format_changed"]) {
      check("HomeTask", issue({ reason, disconnectsOn: null }), true, reason);
    }
    reject("HomeTask", [
      ["이미 끊겼는데 예정일을 줌", issue({ reason: "disconnected", disconnectsOn: "2027-01-03" })],
      ["날짜 대신 시각을 줌", issue({ reason: "disconnect_scheduled", disconnectsOn: at })],
      ["예정일 자리가 없음", issue({ reason: "disconnect_scheduled" })],
      ["상품 판매 옵션의 연결 확인", set(connection, { salesChannelConnectionIssue: null })],
    ]);
  });

  it("열린 반품·교환에서 TRN-RET-27과 검수 결과를 별도로 받는다", () => {
    for (const task of [returnCheck, exchangeCheck]) {
      check("HomeTask", task, true, "필드 누락");
      for (const reason of ["supplier_did_not_ship", "inspection_recorded", null]) {
        check("HomeTask", set(task, { marketplaceProcessingReason: reason }), true, String(reason));
      }
    }
    reject("HomeTask", [
      ["취소", set(cancelBlock, { marketplaceProcessingReason: null })],
      ["회수 지연", set(delayed, { marketplaceProcessingReason: "supplier_did_not_ship" })],
      ["현재 상태가 판매처처리대기가 아님", set(returnCheck, { claimState: "회수진행", marketplaceProcessingReason: "supplier_did_not_ship" })],
    ]);
  });

  it("재발송 품절의 서버 까닭과 늦은 확인 결과를 함께 받는다(R554)", () => {
    const reason = "교환 재발송 상품이 품절이에요";
    const reading = (inspection: Detail["inspection"]) => set(exchangeCheck, { marketplaceProcessingReason: null, inspection }, { reason });
    accept("HomeTask", [
      ["품절 유지와 최신 정상 결과", reading({ state: "checked", result: "정상", photoCount: 0, checkedAt: at })],
      ["품절 유지와 최신 이상 결과", reading({ state: "checked", result: "이상", photoCount: 2, checkedAt: at })],
      ["결과가 온 적 없음", reading({ state: "not_checked", result: null, photoCount: null, checkedAt: null })],
      ["확인 결과 읽지 못함", reading(null)],
    ]);
    expect(guide.includes("반복된 TRN-RET-20과 무관하게 품절 까닭을 고정한다")).toBe(true);
  });

  it("취소의 회수 기록과 적용 여부를 가른다(R444·R553)", () => {
    check("HomeTask", cancelBlock, true, "필드 누락");
    for (const recovery of ["recorded", "not_recorded", "unconfirmed", "not_applicable", null]) {
      check("HomeTask", set(cancelBlock, { cancelReplacementRecovery: recovery }), true, String(recovery));
    }
    reject("HomeTask", [
      ["교환 자체", set(exchangeCheck, { cancelReplacementRecovery: null })],
      ["취소 종료 뒤의 할 일", set(followup("cancel", "shipment_resume_notice"), { cancelReplacementRecovery: "recorded" })],
      ["증거 상태를 참·거짓으로 합침", set(cancelBlock, { cancelReplacementRecovery: false })],
    ]);
    const description = schemas.HomeTaskDetail.properties.cancelReplacementRecovery.description;
    expect(description).toContain("recorded와 not_applicable에서만 기존 승인 조건을 평가한다");
    expect(guide.includes("교환할 물건을 돌려받았는지 확인하지 못했어요.")).toBe(true);
    expect(guide.includes("버튼은 `판매처에서 확인하기` / `지금 확인`이다.")).toBe(true);
  });

  it("TRN-RET-27 교환의 재발송 취소는 회수 기록 확인 여부와 공급처 숨김 근거를 함께 준다", () => {
    const source = { cancelReplacementOriginalSupplierDidNotShip: true };
    for (const recovery of ["recorded", "unconfirmed"]) {
      check("HomeTask", set(cancelBlock, { ...source, cancelReplacementRecovery: recovery }), true, recovery);
    }
    for (const recovery of ["not_recorded", "not_applicable", null, undefined]) {
      check("HomeTask", set(cancelBlock, { ...source, cancelReplacementRecovery: recovery }), false, String(recovery));
    }
    check("HomeTask", set(cancelBlock, { cancelReplacementOriginalSupplierDidNotShip: false, cancelReplacementRecovery: "recorded" }), false, "근거가 없는 표시값");
  });

  it("승인 안내 전에는 출고 중지 상세를 유지하고 회수 안내 필드를 받지 않는다(R553)", () => {
    for (const claimState of ["판매자전달대기", "출고확인중", "판매자확인필요", null, undefined] as const) {
      const task = claim("cancel", "cancel_before_shipping", {}, { claimState, supplier });
      check("HomeTask", task, true, `기존 상세 ${claimState}`);
      check("HomeTask", set(task, { cancelReplacementRecovery: "not_recorded" }), false, `회수 안내 ${claimState}`);
      check("HomeTask", set(task, { cancelReplacementRecovery: "unconfirmed", cancelReplacementOriginalSupplierDidNotShip: true }), false, `공급처 숨김 ${claimState}`);
      check("HomeTask", set(task, { cancelReplacementRecovery: null }), false, `회수 미확인 ${claimState}`);
    }
  });

  it("종료된 할 일에 새 상세 필드가 남지 않는다", () => {
    const details = [
      [returnCheck, { marketplaceOrderUrl: null }],
      [unrelated, { salesChannelConnectionIssue: null }],
      [returnCheck, { marketplaceProcessingReason: null }],
      [cancelBlock, { cancelReplacementRecovery: null }],
    ] as const;
    for (const state of ["해결됨", "자동해소됨"]) {
      for (const [task, detail] of details) {
        check("HomeTask", { ...task, state }, true, `종료 상태 ${state}`);
        check("HomeTask", set(task, detail, { state }), false, `${state}의 ${Object.keys(detail)[0]}`);
      }
    }
  });
});

describe("급해지는 때", () => {
  it("거래처 재고 품절만 급해지고 묶음은 그대로다 (R390)", () => {
    accept("HomeTask", [["급하지 않음", soldOut], ["급하지 않지만 기한을 앎", { ...soldOut, ...due("shipping") }], ["발송 기한으로 급함", { ...soldOut, ...due("shipping"), ...urgent }], ["발주 시각으로 급함", { ...soldOut, ...due("dispatch_schedule"), ...urgent }],
      ["내 재고와 함께", { ...soldOut, stockCauses: ["own", "trading_partner"], ...due("shipping"), ...urgent }]]);
    const own = { ...soldOut, stockCauses: ["own"], detail: undefined };
    check("HomeTask", own, true, "내 재고만");
    reject("HomeTask", [["내 재고만인데 급함", { ...own, ...due("shipping"), ...urgent }], ["내 재고만인데 기한", { ...own, ...due("shipping") }], ["기한 없이 급함", { ...soldOut, ...urgent }], ["교환 기한", { ...soldOut, ...due("exchange_claim"), ...urgent }],
      ["다른 묶음", { ...soldOut, group: "shipping_deadline", ...due("shipping"), ...urgent }], ["묶음 없음", { ...soldOut, group: undefined }], ["다른 분류", { ...soldOut, category: "송장", badgeKind: undefined }]]);
    for (const [taskKind, patch] of [["inventory_low_stock", { recommendedOrderQuantity: null }], ["inventory_discrepancy", {}], ["inventory_reconfirmation", {}]] as const) {
      const row = { ...own, taskKind, badgeKind: undefined, stockCauses: undefined, group: "connection_inventory", ...patch };
      check("HomeTask", row, true, taskKind); check("HomeTask", { ...row, dueAt: at }, false, `${taskKind} 기한`); check("HomeTask", { ...row, urgent: true, dueAt: at }, false, `${taskKind} 급함`);
    }
    const row = { id: "row-1", kind: "product", group: "stock_claim", displayName: "사과", representativeProductId: "p1", productCount: 1, matchedProductName: null, taskCount: 1, urgent: true, sortRevenue: null, badge: { kind: "out_of_stock", multipleKinds: false, deadline: time("shipping") } };
    check("HomeTaskRow", row); check("HomeTaskRow", { ...row, group: "shipping_deadline" }, false);
  });
  it("기다리는 주문이 0건이면 급하지 않고 기한이 없다", () => {
    for (const [label, task] of Object.entries({ soldOut, changed, unlinked, connection, removed })) {
      const zero = { waitingOrderCount: 0, earliestShippingDeadline: undefined };
      check("HomeTask", set(task, zero), true, label);
      check("HomeTask", set(task, zero, due("shipping")), false, `${label} 기한`);
      check("HomeTask", set(task, zero, { ...due("shipping"), ...urgent }), false, `${label} 급함`);
    }
  });
});

describe("홈 메뉴와 재고", () => {
  it("묶음별 건수는 모르는 묶음 이름도 담고 모르면 null이다", () => {
    accept("HomeSummary", [["아는 묶음", { ...summary, taskGroupCounts: { stock_claim: 2, other: 1 } }], ["새 묶음", { ...summary, taskGroupCounts: { new_group: 1 } }], ["없음", { ...summary, taskGroupCounts: {} }], ["모름", { ...partialSummary, taskGroupCounts: null }], ["옛 서버", summary]]);
    reject("HomeSummary", [["다 확인했는데 모름", { ...summary, taskGroupCounts: null }], ["일부만 확인했는데 건수", { ...partialSummary, taskGroupCounts: { other: 1 } }], ["0건인 묶음", { ...summary, taskGroupCounts: { other: 0 } }], ["이름이 아닌 키", { ...summary, taskGroupCounts: { "그 밖": 1 } }]]);
  });
  it("가장 이른 다음 발주는 정해진 시각, 없음, 모름을 가른다", () => {
    const page = dispatchPage(), next = (state: string, at: string | null) => ({ ...page, nextDispatch: { state, at, asOf: page.asOf } });
    accept("HomeDispatchPage", [["옛 서버", page], ["정해진 시각", next("scheduled", at)], ["예정 없음", next("none", null)], ["일부 공급처의 일정을 모름", next("unknown", null)]]);
    reject("HomeDispatchPage", [["모르는데 시각이 있음", next("unknown", at)], ["없는데 시각이 있음", next("none", at)], ["정해졌는데 시각이 없음", next("scheduled", null)], ["null", { ...page, nextDispatch: null }]]);
    expect(schemas.HomeDispatchPage.properties.nextDispatch.description).toContain("필드가 없으면 옛 서버다");
    expect(guide).toMatch(/### 가장 이른 다음 발주[\s\S]{0,600}옛 서버 \| 필드가 없음/);
  });
  it("열린 보충 발주와 출고 뒤 다시 셈을 가른다 (R360)", () => {
    const recommendation = { quantity: 0, currentStock: 0, safetyStock: 0, targetStock: null, effectiveTarget: 0, pendingInbound: 0 };
    const stock = { optionId: "o1", managementState: "active", quantity: 0, safetyStock: 0, targetStock: null, manualOutOfStock: false, stockStatus: "out_of_stock", recommendation, revision: 1 };
    accept("OptionInventory", [["옛 서버", stock], ["열린 기록 없음", { ...stock, hasOpenReplenishment: false }], ["열린 기록 있음", { ...stock, recommendation: { ...recommendation, pendingInbound: 30 }, hasOpenReplenishment: true }], ["기록을 모름", { ...stock, recommendation: null, hasOpenReplenishment: null }],
      ["추천은 없고 기록은 있음", { ...stock, recommendation: null, hasOpenReplenishment: true }]]);
    reject("OptionInventory", [["들어올 수량이 있는데 기록 없음", { ...stock, recommendation: { ...recommendation, pendingInbound: 30 }, hasOpenReplenishment: false }], ["들어올 수량이 0인데 기록 있음", { ...stock, hasOpenReplenishment: true }]]);
    const entry = { id: "e1", optionId: "o1", kind: "dispatch", quantity: -1, balanceAfter: 9, sourceType: "order_item", sourceId: "order-1", recordedAt: at };
    for (const recountedAfterDispatch of [true, false, null, undefined]) check("InventoryLedgerEntry", { ...entry, recountedAfterDispatch }, true, String(recountedAfterDispatch));
    check("InventoryLedgerEntry", { ...entry, sourceType: "trade_inbound_line", recountedAfterDispatch: true }, true, "거래처의 받은 발주 줄");
    check("InventoryLedgerEntry", { ...entry, kind: "receipt", quantity: 1, recountedAfterDispatch: false }, false, "입고 줄");
  });
});

describe("버튼의 operation", () => {
  const body = (path: string, method: string, value: unknown) => ajv.validate({ $ref: `${root}#/paths/${path.replaceAll("~", "~0").replaceAll("/", "~1").replaceAll("{", "%7B").replaceAll("}", "%7D")}/${method}/requestBody/content/application~1json/schema` }, value);
  it("송장 재확인은 다른 지금 확인과 같은 결과와 1분 제한을 쓴다", () => {
    const operation = api.paths["/orders/{orderItemId}/shipment-sync"].post, { shipmentRecheck, cooldown } = contract.marketplaceCheck;
    expect(operation.operationId).toBe(shipmentRecheck.operation);
    expect(operation.requestBody.content["application/json"].schema.properties.action.enum).toContain(shipmentRecheck.action);
    expect(operation["x-poll-operationId"]).toBe("getCommand");
    expect(operation["x-error-codes"]["429"]).toContain(cooldown.code);
    expect(operation["x-marketplace-check-contract"]).toBe("x-home-v2-contract.marketplaceCheck");
    expect(operation.parameters.map((row: { $ref?: string }) => row.$ref)).toContain("#/components/parameters/ExpectedRevision");
    for (const text of [operation.description, schemas.MarketplaceCheck.description, schemas.Command.properties.marketplaceCheck.description, operation["x-guard"], api.paths["/orders/{orderItemId}/sync"].post["x-guard"], api.paths["/claims/{claimId}/sync"].post["x-guard"], api.paths["/orders/{orderItemId}/sync"].post.description, api.paths["/claims/{claimId}/sync"].post.description]) expect(text).toContain("action=recheck");
  });
  it("반송 처리는 메모 없이도 받고 빈 메모는 받지 않는다", () => {
    const path = "/claims/{claimId}/return-handling";
    expect(body(path, "post", { handledAt: at })).toBe(true); expect(body(path, "post", { handledAt: at, note: "택배 회수함" })).toBe(true);
    expect(body(path, "post", { handledAt: at, note: "" })).toBe(false); expect(body(path, "post", { note: "택배 회수함" })).toBe(false);
  });
  it("발주서 빈칸은 이 주문의 빠진 칸 값만 받고 값을 돌려주지 않는다", () => {
    const operation = api.paths["/orders/{orderItemId}/template-values"].put, input = { templateVersionId: "t1", templateRevision: 1, values: [{ position: 3, value: "06234" }] };
    expect(operation.operationId).toBe("saveOrderTemplateValues"); expect(api["x-screen-operations"]["SCR-01"]).toContain("saveOrderTemplateValues");
    expect(operation.parameters.slice(1).map((row: { $ref?: string }) => row.$ref)).toEqual(["#/components/parameters/IdempotencyKey", "#/components/parameters/ExpectedRevision"]);
    expect(operation.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store"); expect(operation["x-db-status"]).toMatch(/^수렴 필요.*T277-268/);
    expect(Object.keys(operation.responses)).toEqual(expect.arrayContaining(["409", "412", "422", "428"]));
    expect(operation["x-error-codes"]).toEqual({ "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION"], "412": ["VERSION_CONFLICT"], "422": ["VALIDATION_FAILED"] });
    for (const text of ["응답, 오류, 로그, trace, 사건, 접수 기록에 값을 넣지 않고 no-store", "가릴 때 함께 지운다", "HMAC"]) expect(operation["x-privacy"]).toContain(text);
    for (const text of ["공급처 품목명을 뺀 지금 빠진 칸 전부", "binding=supplier_item_name인 자리를 보내면 422"]) expect(operation.description).toContain(text);
    accept("OrderTemplateValuesInput", [["앞의 0", input], ["=로 시작하는 글", { ...input, values: [{ position: 3, value: "=1+1" }] }], ["띄어쓰기가 있는 주소", { ...input, values: [{ position: 3, value: "서울 중구 1" }] }]]);
    reject("OrderTemplateValuesInput", (["가\n나", "가\t나", "가\u0000", "가\u007f", "가\u0085"]).map(value => [JSON.stringify(value), { ...input, values: [{ position: 3, value }] }]));
    reject("OrderTemplateValuesInput", [["빈 값", { ...input, values: [{ position: 3, value: "  " }] }], ["칸이 없음", { ...input, values: [] }], ["양식판이 없음", { values: input.values }], ["숫자 값", { ...input, values: [{ position: 3, value: 6234 }] }]]);
    const result = { orderItemId: "o1", revision: 3, nextDispatch: { state: "scheduled", at, asOf: at } };
    check("OrderTemplateValuesResult", { ...result, nextDispatch: { state: "none", at: null, asOf: at } }, true, "품목명이 아직 빠져 있음");
    check("OrderTemplateValuesResult", result); check("OrderTemplateValuesResult", { ...result, values: input.values }, false, "값을 돌려줌");
  });
  it("발주서 빈칸을 저장하지 않는 사유를 가르고 판보다 먼저 알린다 (R400)", () => {
    const operation = api.paths["/orders/{orderItemId}/template-values"].put;
    const conflict = (code: string, message: string, patch: object = {}) => ({ type: "about:blank", title: "저장하지 않음", status: 409, code: "INVALID_TRANSITION", traceId: "t1", retryable: false, errors: [{ path: "/values", code, message }], ...patch });
    const reasons = [["DISPATCH_IN_PROGRESS", "지금 발주를 보내는 중이에요. 잠시 뒤 다시 눌러 주세요"], ["ORDER_ALREADY_DISPATCHED", "이미 발주한 주문이라 저장하지 않았어요"], ["MARKETPLACE_VALUES_RECEIVED", "판매처에서 값이 들어와 저장하지 않았어요"]] as const;
    expect(operation.responses["409"].content["application/problem+json"].schema.$ref).toBe("#/components/schemas/OrderTemplateValuesConflict");
    expect(operation.responses["409"].headers["Cache-Control"].schema.const).toBe("no-store");
    for (const [code, message] of reasons) {
      for (const [, text] of reasons) check("OrderTemplateValuesConflict", conflict(code, text), text === message, `${code} ${text}`);
      expect(guide.split("\n").some(line => line.startsWith(`| \`${code}\``) && line.includes(message)), code).toBe(true);
    }
    accept("OrderTemplateValuesConflict", [["판매자가 이미 적음", conflict("SELLER_VALUES_ALREADY_SAVED", "이미 저장한 칸이에요")], ["직접·SNS 주문", conflict("STATE_NOT_ELIGIBLE", "저장할 수 없는 주문이에요")], ["멱등 충돌", conflict("", "", { code: "IDEMPOTENCY_KEY_REUSED", errors: undefined })]]);
    reject("OrderTemplateValuesConflict", [["사유가 없음", conflict("", "", { errors: undefined })], ["모르는 사유", conflict("OTHER", "저장하지 않았어요")], ["사유가 둘", conflict("", "", { errors: reasons.slice(0, 2).map(([code, message]) => ({ path: "/values", code, message })) })]]);
    for (const text of [operation.description, operation["x-cas-contract"], guide]) expect(text.includes("사유 넷에 들면 판이 달라도 409를 먼저 낸다")).toBe(true);
  });
  it("operation이 없는 버튼을 맡은 작업과 함께 적는다", () => {
    for (const [button, task] of Object.entries(contract.taskDetail.buttonsWithoutOperation)) expect(guide.split("\n").some(line => line.includes(button) && line.includes(String(task))), button).toBe(true);
    expect(Object.keys(contract.taskDetail.buttonsWithoutOperation)).not.toContain("다른 상품에 연결하기");
    expect(guide).toMatch(/\| 다른 상품에 연결하기 \| 쓰기가 아니라 .*링크/);
  });
});

describe("설명", () => {
  it("null이 있는 새 필드는 null의 뜻을 설명과 API.md의 표에 적는다", () => {
    const table = guide.slice(guide.indexOf("| null의 뜻 | 필드 |"), guide.indexOf("### 줄의 배지"));
    for (const field of ["claimTask", "shipment", "marketplaceDispatched", "replacement", "trackingIssue", "connectionCheck", "supplyLink"]) { expect(schemas.HomeTaskDetail.properties[field].description, field).toContain("null은"); expect(table.includes(`\`${field}\``), field).toBe(true); }
    for (const field of ["taskGroupCounts", "hasOpenReplenishment", "recountedAfterDispatch", "before", "uploadedAt", "requestedAt", "previousProduct", "unlinkedBy", "changes", "duplicates[].uploaded"]) expect(table.includes(field), field).toBe(true);
  });
});
