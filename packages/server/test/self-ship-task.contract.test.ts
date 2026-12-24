import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components } from "../../../apps/web/app/_shell/api.generated.ts";
import { homeTaskPageSchema } from "../../../apps/web/app/_shell/home-api.ts";
import { deadlineUrgentAt } from "../src/dispatch-calendar.ts";
import { asOf, known } from "./fixtures/work-read.ts";
import { remainingTasks, snapshot } from "./fixtures/home-filter.ts";

// T277-146 자체 출고 할 일과 취소 물음의 계약 시험. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
type S = components["schemas"];
type Transition = { id: string; behavior: string; from: string; to: string };
type Step = { transition: string; from: string; to: string; with: string[] };
type Case = { kind: string; stopResult: string; state: string; marketplaceCancellation: string; transitions: string[]; resultingCancelState: string };
const read = (path: "docs/contracts/openapi.yaml" | "docs/contracts/API.md" | "docs/contracts/DB.md") => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml"));
const guide = read("docs/contracts/API.md");
// 전이의 앞뒤 상태는 DB.md의 전이 표와 대조한다. TRN-ORD-40은 T277-144가 표에 넣기 전이라 기획(SERVICE_SPEC 부록 A)의 값을 여기 적는다.
const axis: Record<string, string> = { "fulfillment_runs.state": "BEH-ORDER", "purchase_orders.state": "BEH-PO", "claims.cancel_state": "BEH-CANCEL", "claims.return_state": "BEH-RETURN" };
const planned = new Map<string, Transition>([["TRN-ORD-40", { id: "TRN-ORD-40", behavior: "BEH-ORDER", from: "공급사불가", to: "공급사확인" }]]);
for (const row of read("docs/contracts/DB.md").matchAll(/^\| (TRN-[A-Z]+-\d+) \| ([a-z_.]+) \| ([^|]+?) → ([^|]+?) \|/gm)) if (axis[row[2]!]) planned.set(row[1]!, { id: row[1]!, behavior: axis[row[2]!]!, from: row[3]!, to: row[4]! });
const root = "https://sellerorder.invalid/self-ship-task";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, valid = true, label = "") {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), `${label} ${JSON.stringify(validate.errors)}`).toBe(valid);
}
const kind = "self_ship_tracking_required";
const contract = () => api["x-self-ship-task-contract"];
const answer = api.paths["/claims/{claimId}/supplier-facts"].post;

// 판매처 발송 기한 2026-12-24(날짜만). 그날 15시(KST)부터 긴급이다.
const dueAt = "2026-12-24T14:59:59.999Z", urgentAt = "2026-12-24T06:00:00.000Z";
const later: S["HomeTask"] = {
  id: "task-self-1", processingAction: kind, taskKind: kind, target: { kind: "order_item", id: "order-item-1", salesSourceId: null, listingIdentity: null },
  category: "송장", group: "other", urgent: false, relation: "product", products: [{ productId: "product-1", productName: "사과", salesOptionId: "option-1", optionName: "3kg" }],
  state: "열림", dueAt, reason: "직접 출고 · 송장 입력 필요", affectedCount: 1, actions: [],
};
const urgent: S["HomeTask"] = { ...later, urgent: true, state: "긴급", group: "shipping_deadline" };
const exception: S["Exception"] = {
  id: "exception-1", revision: 1, category: "송장", kind, state: "열림", productId: "product-1", salesOptionId: "option-1", productName: "사과", optionName: "3kg",
  causeType: "order_item", causeId: "order-item-1", affectedCount: 1, dueAt, urgentAt, immediate: false, deferredUntil: null,
  reason: "직접 출고 · 송장 입력 필요", actions: ["recordTracking"], collectionScope: null, resolvedAt: null, resolutionReason: null,
};
const batch = {
  id: "batch-1", revision: 1, supplierId: "supplier-1", supplierName: "내 창고", scheduledAt: "2026-12-24T07:00:00Z", state: "확인완료", channel: "self",
  includedCount: 9, excludedCount: 0, lines: [], confirmationDueAt: null, deliveredAt: null, confirmedAt: null, lockedAt: null, expiresAt: null,
  previewFileId: null, deliveryEvidence: null, previewBatchRevision: null,
} satisfies S["Batch"];

describe("직접 출고 · 송장 입력 필요 할 일", () => {
  it("① 상품주문 하나가 송장 종류의 한 건이다", () => {
    check("HomeTask", later); check("HomeTask", urgent);
    const wrong: [string, unknown][] = [
      ["발주서로 묶음", { ...later, target: { ...later.target, kind: "batch", id: "batch-1" } }],
      ["이행으로 셈", { ...later, target: { ...later.target, kind: "fulfillment" } }],
      ["판매 옵션으로 묶음", { ...later, target: { ...later.target, kind: "sale_option" } }],
      ["발주·상품 종류", { ...later, category: "발주·상품" }],
      ["상품과 무관", { ...later, relation: "unrelated", products: [] }],
      ["주문 두 건", { ...later, affectedCount: 2 }],
      ["상품 두 개", { ...later, products: [...later.products, { ...later.products[0]!, productId: "product-2" }] }],
      ["옵션 없음", { ...later, products: [{ ...later.products[0]!, salesOptionId: null }] }],
      ["다른 처리 동작", { ...later, processingAction: "tracking_input" }],
      ["보내기 처리 동작", { ...later, processingAction: "send_batch" }],
      ["종류 없이 처리 동작만", { ...later, taskKind: undefined }],
      ["발주 시각 지남 정보", { ...later, dispatchAttention: { taskKind: null, scheduledAt: asOf, urgentReason: "none", earliestDeadline: null, lateOrderCount: 0, canWait: false, urgentAgainAt: null } }],
      ["재고 원인", { ...later, stockCauses: ["own"] }],
      ["추천 발주 수량", { ...later, recommendedOrderQuantity: 1 }],
    ];
    for (const [label, value] of wrong) check("HomeTask", JSON.parse(JSON.stringify(value)), false, label);
  });
  it("② 긴급이면 발송 마감 임박, 아니면 그 밖에 확인할 일이다", () => {
    check("HomeTask", { ...later, dueAt: null });
    for (const group of ["pending_dispatch", "stock_claim", "connection_inventory", "shipping_deadline"]) check("HomeTask", { ...later, group }, false, group);
    for (const group of ["pending_dispatch", "stock_claim", "connection_inventory", "other"]) check("HomeTask", { ...urgent, group }, false, group);
    check("HomeTask", JSON.parse(JSON.stringify({ ...later, group: undefined })), false, "묶음 없음");
    check("HomeTask", { ...urgent, dueAt: null }, false, "기한을 모르는데 긴급");
  });
  it("② 긴급 시각 예시가 BR-014 계산과 같고 날짜만 온 기한은 그날 15시다", () => {
    const { examples, unknownDeadline, basis } = contract().urgency;
    expect(basis).toBe("BR-014");
    expect(examples.length).toBeGreaterThanOrEqual(4);
    for (const row of examples as { deadline: string; dateOnly: boolean; urgentAt: string }[]) expect(deadlineUrgentAt(new Date(row.deadline), row.dateOnly).toISOString(), row.deadline).toBe(row.urgentAt);
    expect(examples).toContainEqual({ deadline: dueAt, dateOnly: true, urgentAt });
    expect(unknownDeadline).toEqual({ dueAt: null, urgentAt: null, urgent: false });
  });
  it("⑦ 예외 한 행은 상품주문이 원인이고 기한과 긴급 시각이 함께 있거나 함께 없다", () => {
    check("Exception", exception);
    check("Exception", { ...exception, dueAt: null, urgentAt: null });
    check("Exception", { ...exception, state: "자동해소됨", resolvedAt: asOf, resolutionReason: "송장을 입력했어요" });
    const wrong: [string, unknown][] = [
      ["발주서 원인", { ...exception, causeType: "batch" }], ["이행 원인", { ...exception, causeType: "fulfillment" }],
      ["발주·상품 종류", { ...exception, category: "발주·상품" }], ["주문 두 건", { ...exception, affectedCount: 2 }],
      ["상품 없음", { ...exception, productId: null }], ["옵션 없음", { ...exception, salesOptionId: null }],
      ["바로 처리", { ...exception, immediate: true }], ["긴급 시각만 없음", { ...exception, urgentAt: null }], ["기한만 없음", { ...exception, dueAt: null }],
    ];
    for (const [label, value] of wrong) check("Exception", value, false, label);
    expect(contract().storage).toMatchObject({ exceptionKind: kind, causeDomain: "order_item", target: "order_item_id", requiresListing: false, reopen: "new_row" });
  });
  it("①③ 자체 출고이고 공급사확인인 동안만 열리며 전이가 저장 계약과 같다", () => {
    const { openWhile, opens, closes, selfShipBasis, closedByOperation } = contract() as { openWhile: Record<string, string>; opens: Step[]; closes: Step[]; selfShipBasis: Record<string, unknown>; closedByOperation: string };
    expect(openWhile).toEqual({ fulfillmentState: "공급사확인", "purchase_orders.channel_snapshot": "self" });
    // TRN-ORD-09는 외부 발주만 지나므로 여는 전이에서 뺀다(DB §24.4).
    const entering = [...planned.values()].filter(row => row.behavior === "BEH-ORDER" && row.to === openWhile.fulfillmentState && row.id !== "TRN-ORD-09").map(row => row.id);
    const leaving = [...planned.values()].filter(row => row.behavior === "BEH-ORDER" && row.from === openWhile.fulfillmentState).map(row => row.id);
    expect(opens.map(row => row.transition).sort()).toEqual(entering.sort());
    expect(closes.map(row => row.transition).sort()).toEqual(leaving.sort());
    for (const row of [...opens, ...closes]) {
      expect(planned.get(row.transition), row.transition).toMatchObject({ from: row.from, to: row.to });
      for (const id of row.with) expect(planned.has(id), id).toBe(true);
    }
    expect(opens.find(row => row.transition === "TRN-ORD-37")!.with).toEqual(["TRN-PO-30"]);
    expect(closes.find(row => row.transition === "TRN-ORD-13")!.with).toEqual(["TRN-CAN-28"]);
    expect(selfShipBasis).toEqual({ column: "purchase_orders.channel_snapshot", value: "self", fixedAt: "batch_created", notBasis: ["suppliers.kind", "purchase_orders.mode_snapshot"] });
    const operation = Object.values(api.paths as Record<string, Record<string, { operationId?: string; "x-state-transitions"?: Transition[] }>>).flatMap(path => Object.values(path)).find(row => row.operationId === closedByOperation)!;
    expect(operation.operationId).toBe("recordTracking");
    expect(operation["x-state-transitions"]!.map(row => row.id)).toContain("TRN-ORD-11");
  });
  it("④ 자체 출고 발주서에는 검토·전송·확인 기한·무응답이 없다", () => {
    for (const state of ["차수열림", "전송전확인", "확인완료", "취소됨"]) check("Batch", { ...batch, state });
    for (const state of ["검토대기", "전송중", "사람확인대기", "전달실패", "전달됨", "무응답", "판매자발송대기", "방확인대기", "링크잠김", "링크만료"]) {
      check("Batch", { ...batch, state }, false, state);
      check("Batch", { ...batch, channel: "trade_link", state });
    }
    check("Batch", { ...batch, confirmationDueAt: asOf }, false, "확인 기한");
    check("Batch", { ...batch, confirmedAt: asOf }, false, "공급사 확인 시각");
    check("Batch", { ...batch, deliveredAt: asOf, deliveryEvidence: "seller_mark" }, false, "전달 시각");
    check("Batch", { ...batch, deliveryPresentation: "delivery_failed" }, false, "전달 실패 표시");
    const manualHandoff = { currentFileId: null, cancelledOrderCount: 0, requiresDecision: false, canMarkDelivered: false, kind: "file_delivery_required", dueAt: asOf, urgentAt: asOf };
    check("Batch", { ...batch, manualHandoff }, false, "직접 전달");
    check("Batch", { ...batch, channel: "manual", state: "전달실패", manualHandoff, deliveryPresentation: "file_delivery_required" });
    expect(api.components.schemas.HomeDispatchRow.properties.route.enum).not.toContain("self");
    expect(contract().neverCreates).toEqual(["send_batch", "batch_confirmation", "file_delivery_required", "delivery_failed"]);
  });
  it("새 종류를 모르는 웹도 같은 페이지의 다른 줄을 읽는다", () => {
    const other = remainingTasks[1]!;
    const page = { snapshot, asOf, filter: "remaining_todos", scope: "all", category: null, coverage: "complete", total: known(2), items: [later, other], hasMore: false, nextCursor: null };
    check("HomeTaskPage", page);
    const parsed = homeTaskPageSchema.parse(page);
    expect(parsed.items.map(row => row.id)).toEqual([later.id, other.id]);
    expect(parsed.items[1]).toMatchObject({ unsupported: false });
  });
});

describe("취소 물음의 답", () => {
  const cases = answer["x-fact-transition-cases"] as Case[];
  it("⑧ 판매처 취소 완료 여부로 중지함·이미출고의 전이 묶음이 갈린다", () => {
    expect(cases).toEqual([
      { kind: "stop", stopResult: "중지함", state: "판매자확인필요", marketplaceCancellation: "pending", transitions: ["TRN-CAN-07", "TRN-ORD-14"], resultingCancelState: "판매처처리가능" },
      { kind: "stop", stopResult: "중지함", state: "판매자확인필요", marketplaceCancellation: "completed", transitions: ["TRN-CAN-29", "TRN-ORD-14", "TRN-ORD-28"], resultingCancelState: "취소완료" },
      { kind: "stop", stopResult: "이미출고", state: "판매자확인필요", marketplaceCancellation: "pending", transitions: ["TRN-CAN-08", "TRN-ORD-15"], resultingCancelState: "출고됨" },
      { kind: "stop", stopResult: "이미출고", state: "판매자확인필요", marketplaceCancellation: "completed", transitions: ["TRN-CAN-08", "TRN-ORD-15", "TRN-ORD-31"], resultingCancelState: "출고됨" },
    ]);
    for (const row of cases) {
      const claim = planned.get(row.transitions[0]!)!;
      expect([claim.behavior, claim.from, claim.to]).toEqual(["BEH-CANCEL", row.state, row.resultingCancelState]);
      // 이행 축은 출고중지요청에서 시작해 앞 전이의 도착이 다음 전이의 출발이어야 한다.
      let state = "출고중지요청";
      for (const id of row.transitions.slice(1)) { const step = planned.get(id)!; expect([step.behavior, step.from], id).toEqual(["BEH-ORDER", state]); state = step.to; }
    }
    const trade = api.paths["/trade-connections/{connectionId}/claims/{claimId}/reply"].post["x-reply-transition-cases"] as { result?: string; state?: string; marketplaceCancellation?: string; transitions: string[] }[];
    for (const row of cases) expect(trade.find(item => item.state === row.state && item.marketplaceCancellation === row.marketplaceCancellation && item.result === (row.stopResult === "중지함" ? "stopped" : "already_shipped"))!.transitions).toEqual(row.transitions);
  });
  it("⑧ 선언한 전이가 저장 계약과 같고 사례의 전이를 모두 담는다", () => {
    const declared = answer["x-state-transitions"] as Transition[];
    for (const row of declared) expect(planned.get(row.id), row.id).toMatchObject({ behavior: row.behavior, from: row.from, to: row.to });
    expect(new Set(declared.map(row => row.id)).size).toBe(declared.length);
    for (const id of cases.flatMap(row => row.transitions)) expect(declared.map(row => row.id)).toContain(id);
    const table = guide.split("\n").find(line => line.startsWith("| recordClaimSupplierFact | X-Expected-Revision |"))!;
    for (const row of declared) expect(table, row.id).toContain(`${row.id} ${row.from}→${row.to}`);
  });
  it("⑧ 답에는 메모가 없어도 되고 판매처 상태를 보내면 거부한다", () => {
    const stopped = { kind: "stop", observedAt: asOf, note: "", stopResult: "중지함" };
    const tracking = { carrierCode: "carrier", trackingNumber: "0001" };
    check("SupplierFact", stopped);
    check("SupplierFact", { ...stopped, stopResult: "이미출고", tracking });
    check("SupplierFact", { ...stopped, stopResult: "이미출고" }, false, "송장 없는 이미 출고");
    check("SupplierFact", { ...stopped, marketplaceCancellation: "completed" }, false, "판매처 상태 입력");
    check("SupplierFact", { ...stopped, transitionId: "TRN-CAN-29" }, false, "전이 입력");
    check("SupplierFact", { kind: "stop", observedAt: asOf, note: "" }, false, "답 없음");
    expect(answer["x-cancel-answer-guards"]).toMatchObject({ allowedState: "판매자확인필요", marketplaceCancellation: "stored_after_lock", atomic: true, selfShipNote: "optional_empty_string", stoppedAt: "marketplace_or_collection_time_never_observedAt" });
    for (const screen of ["SCR-01", "SCR-08"]) expect(api["x-screen-operations"][screen]).toEqual(expect.arrayContaining(["recordClaimSupplierFact", "recordTracking"]));
  });
});
