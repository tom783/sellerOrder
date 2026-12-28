import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { operations } from "../../../apps/web/app/_shell/trade-api.generated.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/stock", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (name: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/stock#/components/schemas/${name}`, value);

describe("보충 발주와 재고 계약", () => {
  it("기록 생성·수정에 양의 정수와 날짜를 받고 입고 구분을 허용한다", () => {
    expect(valid("InventoryReplenishmentCreate", { quantity: 2, orderedOn: "2026-12-24" })).toBe(true);
    for (const value of [{ quantity: 0, orderedOn: "2026-12-24" }, { quantity: 1.5, orderedOn: "2026-12-24" }, { quantity: 1 }, { quantity: 1, orderedOn: "today" }])
      expect(valid("InventoryReplenishmentCreate", value)).toBe(false);
    expect(valid("InventoryReplenishmentUpdate", { quantity: 1 })).toBe(true);
    expect(valid("InventoryReplenishmentUpdate", { quantity: 1, orderedOn: "2026-12-24" })).toBe(false);
    expect(valid("InventoryReceiptInput", { quantity: 2, replenishmentUnrelated: true })).toBe(true);
    expect(valid("InventoryReceiptInput", { quantity: 2 })).toBe(true);
  });
  it("목록의 미확인과 확인된 0을 모두 표현한다", () => {
    for (const pendingInbound of [0, null]) expect(valid("InventoryReplenishmentPage", { items: [], nextCursor: null, pendingInbound })).toBe(true);
    expect(valid("InventoryReplenishmentPage", { items: [], nextCursor: null, pendingInbound: -1 })).toBe(false);
  });
  it("세 명령은 현재 재고를 반환하고 멱등·판 검사를 요구한다", () => {
    const base = "/sales-options/{optionId}/inventory/replenishments";
    const ops = [api.paths[base].post, api.paths[`${base}/{replenishmentId}`].patch, api.paths[`${base}/{replenishmentId}/close`].post];
    for (const op of ops) {
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      if (op.operationId === "createInventoryReplenishment") expect(op.parameters).not.toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
      else expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
      expect(op.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/OptionInventory");
      expect(op.description).toContain("현재 재고");
    }
    const input: operations["createInventoryReplenishment"]["requestBody"]["content"]["application/json"] = { quantity: 1, orderedOn: "2026-12-24" };
    expect(valid("InventoryReplenishmentCreate", input)).toBe(true);
    expect(ops[1].description).toContain("이미 입고된 수량보다 작으면 거절");
  });
});

describe("공급 상품 연결의 공개 계약", () => {
  it("제안자는 자기 옵션과 자신이 정할 수 있는 값만 보낸다", () => {
    expect(valid("SupplyProductProposal", { proposerSide: "buyer", ownOptionId: "mine", quantityMultiplier: 3 })).toBe(true);
    expect(valid("SupplyProductProposal", { proposerSide: "buyer", ownOptionId: "mine", supplyPriceKrw: 100 })).toBe(false);
    expect(valid("SupplyProductProposal", { proposerSide: "supplier", ownOptionId: "mine", supplyPriceKrw: 100 })).toBe(true);
    expect(valid("SupplyProductProposal", { proposerSide: "supplier", ownOptionId: "mine", quantityMultiplier: 3 })).toBe(false);
    expect(valid("TradeSupplyMultiplierUpdate", { quantityMultiplier: 0, confirmedPendingOrderCount: 1 })).toBe(false);
    expect(valid("TradeSupplyPriceProposal", { unitPriceKrw: -1 })).toBe(false);
  });
  it("승인 전 재고를 감추고 공급 측에 구매 상품명과 배수만 제공한다", () => {
    const value = { id: "link", connectionId: "connection", proposerSide: "buyer", viewerSide: "supplier", ownOptionId: null, otherOptionReference: "ref", quantityMultiplier: null, agreedSupplyPriceKrw: null, priceProposal: null, buyerProductName: "구매 상품", buyerOptionName: "옵션", buyerQuantityMultiplier: 2, supplyProductName: null, supplyOptionName: null, state: "proposed", unlinkedAt: null, availability: null, availabilityChangedAt: null, revision: 1 };
    expect(valid("SupplyProductLink", value)).toBe(true);
    for (const forbidden of [{ availability: "available" }, { stockQuantity: 2 }, { cost: 10 }, { salesChannel: "market" }, { salesPrice: 30 }, { otherPartners: [] }])
      expect(valid("SupplyProductLink", { ...value, ...forbidden })).toBe(false);
  });
  it("거절·거두기와 가격·배수 변경의 인가와 판을 요구한다", () => {
    const root = "/trade-connections/{connectionId}/supply-products/{linkId}";
    for (const [suffix, method] of [["/decline", "post"], ["/withdraw", "post"], ["/price-proposals", "post"], ["/price-proposals/{proposalId}/approve", "post"], ["/price-proposals/{proposalId}/decline", "post"], ["/multiplier", "patch"]]) {
      const op = api.paths[root + suffix!][method!];
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    }
    expect(api.paths[root + "/withdraw"].post.description).toContain("409 INVALID_TRANSITION");
    expect(api.paths[root + "/withdraw"].post.description).toContain("현재 상태 active");
    expect(api.paths[root + "/approve"].post.responses["409"].headers["X-Request-ID"]).toBeDefined();
    expect(api.paths[root + "/approve"].post["x-supply-race"]).toEqual({ concurrentWithdrawal: "one_winner", loser: "INVALID_TRANSITION", status: 409, stateDomain: "trade_supply" });
    expect(valid("TradeSupplyTransitionProblem", { type: "about:blank", title: "연결 상태 변경", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false, currentState: "unlinked", currentStateDomain: "trade_supply" })).toBe(true);
  });
  it("음수 차감 거부는 줄일 수량을 제공하고 수량 재확인을 구별한다", () => {
    const failure = { type: "about:blank", title: "재고 부족", status: 422, code: "INVENTORY_BELOW_ZERO", traceId: "trace", retryable: false, maxReducibleQuantity: 0 };
    expect(valid("InventoryValidationProblem", failure)).toBe(true);
    const missing = Object.fromEntries(Object.entries(failure).filter(([key]) => key !== "maxReducibleQuantity"));
    expect(valid("InventoryValidationProblem", missing)).toBe(false);
    expect(valid("InventoryValidationProblem", { ...missing, code: "INVENTORY_COUNT_REQUIRED" })).toBe(true);
    expect(valid("InventoryValidationProblem", { ...failure, maxReducibleQuantity: -1 })).toBe(false);
  });
});


describe("재고 재호출과 불일치", () => {
  it("재호출은 효과를 중복 적용하지 않고 현재 재고를 응답한다", () => {
    const names = new Set(["confirmInventoryOrderNotShipped", "updateInventorySettings", "activateOptionInventory", "deactivateOptionInventory", "recordInventoryReceipt", "adjustOptionInventory", "confirmInventoryReturnRestoration", "createInventoryReplenishment", "updateInventoryReplenishment", "closeInventoryReplenishment"]);
    const operations = Object.values(api.paths).flatMap((item) => Object.values(item as Record<string, { operationId?: string; [key: string]: unknown }>));
    const relevant = operations.filter((op) => names.has(op.operationId ?? ""));
    expect(relevant).toHaveLength(names.size);
    for (const op of relevant) expect(op["x-inventory-idempotency"]).toEqual({ replayEffect: "once", replayResponse: "current_inventory", authorizationBeforeReplay: true, replayBeforeRevisionCheck: true });
    const documentation = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
    expect(documentation).toContain("처음 응답이 아니라 지금의 재고");
    expect(documentation).toContain("처음의 잔액을 현재 잔액으로 보여 주지 않기 위해서");
  });
  it("실제 출고의 음수는 품절이 아닌 재고 불일치다", () => {
    const value = { optionId: "option", managementState: "active", quantity: -2, safetyStock: null, targetStock: null, manualOutOfStock: false, stockStatus: "discrepancy", recommendation: null, revision: 1 };
    expect(valid("OptionInventory", value)).toBe(true);
    expect(valid("OptionInventory", { ...value, stockStatus: "out_of_stock" })).toBe(false);
    expect(valid("OptionInventory", { ...value, quantity: 0 })).toBe(false);
  });
});

describe("R358 목표 재고와 직접 출고 복원", () => {
  it("최종 요청에서 동률·안전재고 인상과 명시적 null을 구별한다", () => {
    const examples = api.components.schemas.InventorySettings["x-validation-examples"];
    for (const item of examples) {
      const acceptable = item.targetStock === null || item.targetStock > (item.safetyStock ?? 0);
      expect(acceptable).toBe(item.valid);
      expect(valid("InventorySettings", { safetyStock: item.safetyStock, targetStock: item.targetStock, manualOutOfStock: false })).toBe(true);
    }
    expect(api.paths["/sales-options/{optionId}/inventory/settings"].put.responses["422"].headers["X-Request-ID"]).toBeDefined();
    const failure = { type: "about:blank", title: "목표 재고", status: 422, code: "INVENTORY_TARGET_NOT_ABOVE_SAFETY", traceId: "trace", retryable: false, requestedSafetyStock: 20 };
    expect(valid("InventoryValidationProblem", failure)).toBe(true);
    expect(valid("InventoryValidationProblem", { ...failure, requestedSafetyStock: null })).toBe(true);
    const missing = Object.fromEntries(Object.entries(failure).filter(([key]) => key !== "requestedSafetyStock"));
    expect(valid("InventoryValidationProblem", missing)).toBe(false);
  });
  it("기존 목표가 부적합하면 안전재고 두 배를 쓰고 기준을 모르면 추천도 모른다", () => {
    for (const item of api.components.schemas.InventoryRecommendation["x-calculation-examples"]) {
      const target = item.targetStock !== null && item.targetStock > (item.safetyStock ?? 0) ? item.targetStock : item.safetyStock === null ? null : item.safetyStock * 2;
      const quantity = target === null ? null : Math.max(target - item.currentStock - item.pendingInbound, 0);
      expect({ target, quantity }).toEqual({ target: item.effectiveTarget, quantity: item.quantity });
    }
  });
  it("직접 주문 복원은 클라이언트 수량·원장·취소 사건과 예상 판을 받지 않는다", () => {
    const op = api.paths["/sales-options/{optionId}/inventory/order-items/{orderItemId}/not-shipped"].post;
    expect(op.operationId).toBe("confirmInventoryOrderNotShipped");
    expect(op.requestBody).toBeUndefined();
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(op.parameters).not.toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(op.description).toContain("다른 멱등키여도 효과 없이 현재 재고");
    expect(op.description).toContain("T277-114는 필요 없다");
  });
});


describe("T277-153 검수 지적 계약", () => {
  const root = "/trade-connections/{connectionId}/supply-products/{linkId}";
  it("재확인 배수 생략과 양의 배수를 받는다", () => {
    const op = api.paths[root + "/reconfirm"].post;
    expect(op.requestBody.required).toBe(false);
    expect(valid("TradeSupplyReconfirmation", {})).toBe(true);
    expect(valid("TradeSupplyReconfirmation", { quantityMultiplier: 3 })).toBe(true);
    expect(valid("TradeSupplyReconfirmation", { quantityMultiplier: 0 })).toBe(false);
    expect(op.description).toContain("현재 배수를 유지");
  });
  it("요청 배수 3의 최종 승인 생략과 공급가 입력을 보존한다", () => {
    const schema = api.components.schemas.SupplyProductApproval;
    expect(schema.properties.quantityMultiplier.default).toBeUndefined();
    expect(schema.description).toContain("ownOptionId가 요청 때 옵션과 다르면 409 INVALID_TRANSITION");
    expect(schema.properties.quantityMultiplier.description).toContain("요청 배수를 유지");
    expect(valid("SupplyProductProposal", { proposerSide: "buyer", ownOptionId: "mine", quantityMultiplier: 3 })).toBe(true);
    expect(valid("SupplyProductApproval", { ownOptionId: "supplier", supplyPriceKrw: 150 })).toBe(true);
    expect(valid("SupplyProductApproval", { ownOptionId: "mine" })).toBe(true);
  });
  it("다시 켜기는 재확인 대기로 두고 이전 음수를 나타낸다", () => {
    expect(valid("InventoryActivation", { method: "resume" })).toBe(true);
    expect(api.components.schemas.InventoryActivation.description).toContain("음수면 retain을 거부");
    const base = { optionId: "o", managementState: "reconfirmation_required", quantity: null, previousQuantity: -3, safetyStock: null, targetStock: null, manualOutOfStock: false, stockStatus: "unknown", recommendation: null, revision: 1 };
    expect(valid("OptionInventory", base)).toBe(true);
    expect(valid("OptionInventory", { ...base, managementState: "disabled" })).toBe(false);
  });
  it("연결 응답 필드 목록과 공급자 필수 표시 값을 고정한다", () => {
    expect(Object.keys(api.components.schemas.SupplyProductLink.properties).sort()).toEqual(["id", "connectionId", "proposerSide", "viewerSide", "ownOptionId", "otherOptionReference", "quantityMultiplier", "buyerProductName", "buyerOptionName", "buyerQuantityMultiplier", "agreedSupplyPriceKrw", "priceProposal", "supplyProductName", "supplyOptionName", "state", "unlinkedAt", "availability", "availabilityChangedAt", "revision"].sort());
    for (const field of ["priceProposal", "agreedSupplyPriceKrw"]) expect(api.components.schemas.SupplyProductLink.required).toContain(field);
    for (const state of ["active", "reconfirmation_required"]) {
      const input = { id: "link", connectionId: "c", proposerSide: "buyer", viewerSide: "supplier", ownOptionId: "s", otherOptionReference: "ref", quantityMultiplier: null, buyerProductName: "상품", buyerOptionName: "옵션", buyerQuantityMultiplier: 3, agreedSupplyPriceKrw: null, priceProposal: null, supplyProductName: "상품", supplyOptionName: "옵션", state, unlinkedAt: null, availability: state === "active" ? "available" : "unknown", availabilityChangedAt: "2026-12-24T00:00:00Z", revision: 1 };
      expect(valid("SupplyProductLink", input)).toBe(true);
      expect(valid("SupplyProductLink", { ...input, buyerSalesPriceKrw: 500 })).toBe(false);
      const missing = Object.fromEntries(Object.entries(input).filter(([key]) => key !== "buyerProductName"));
      expect(valid("SupplyProductLink", missing)).toBe(false);
    }
  });
  it("경합·수량 오류와 출처 및 공통 오류를 고정한다", () => {
    const conflict = { type: "about:blank", title: "경합", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false, currentState: "active", currentStateDomain: "trade_supply" };
    expect(valid("TradeSupplyTransitionProblem", conflict)).toBe(true);
    expect(JSON.stringify(api.paths[root + "/withdraw"].post.responses["409"])).toContain("TradeSupplyTransitionProblem");
    for (const path of ["/sales-options/{optionId}/inventory/adjustments", "/sales-options/{optionId}/inventory/activate"]) {
      const item = api.paths[path];
      expect(JSON.stringify(item)).toContain("InventoryValidationProblem");
    }
    expect(api.components.schemas.InventoryLedgerEntry.properties.sourceType.enum).toContain("carried_balance");
    expect(api.paths[root + "/multiplier"].get.description).toContain("공급 측에는 주문 수를 제공하지 않으며");
    expect(api.paths[root + "/multiplier"].patch.description).toContain("PENDING_ORDER_COUNT_CHANGED");
  });
  it("닫힌 이유와 보충 발주 수량 거절을 명시한다", () => {
    const input = { id: "r", quantity: 5, receivedQuantity: 2, orderedOn: "2026-12-24", createdAt: "2026-12-24T00:00:00Z", closedAt: null, closeReason: null, revision: 1 };
    expect(valid("InventoryReplenishment", input)).toBe(true);
    expect(valid("InventoryReplenishment", { ...input, closeReason: "seller" })).toBe(false);
    const failure = { type: "about:blank", title: "입고됨", status: 422, code: "INVENTORY_REPLENISHMENT_BELOW_RECEIVED", traceId: "t", retryable: false, receivedQuantity: 2 };
    expect(valid("InventoryValidationProblem", failure)).toBe(true);
    expect(valid("InventoryValidationProblem", { ...failure, receivedQuantity: -1 })).toBe(false);
    expect(api.paths["/sales-options/{optionId}/inventory/replenishments/{replenishmentId}"].patch.description).toContain("닫힌 기록은 409 INVALID_TRANSITION");
  });
});

describe("추가 operation의 오류 계약", () => {
  it("신규 12개는 요청 오류와 제한을 알리고 공급 경로에는 거래 오류 코드를 둔다", () => {
    const names = ["declineTradeSupplyProduct", "withdrawTradeSupplyProduct", "proposeTradeSupplyPrice", "approveTradeSupplyPrice", "declineTradeSupplyPrice", "previewTradeSupplyMultiplier", "updateTradeSupplyMultiplier", "listInventoryReplenishments", "createInventoryReplenishment", "updateInventoryReplenishment", "closeInventoryReplenishment", "confirmInventoryOrderNotShipped"];
    const operations = Object.values(api.paths).flatMap(item => Object.values(item as Record<string, { operationId?: string; responses: Record<string, unknown>; [key: string]: unknown }>));
    for (const name of names) {
      const op = operations.find(value => value.operationId === name)!;
      expect(op.responses["400"], name).toBeDefined();
      expect(op.responses["429"], name).toBeDefined();
      if (names.indexOf(name) < 7) expect(op["x-error-codes"], name).toBeDefined();
    }
    const listing = operations.find(op => op.operationId === "listInventoryReplenishments")!;
    expect(listing.responses["410"]).toBeDefined();
    const approve = operations.find(op => op.operationId === "approveTradeSupplyProduct")!;
    expect((approve["x-error-codes"] as Record<string, string[]>)["409"]).toContain("INVALID_TRANSITION");
  });
});

describe("T277-216 병합 DB 계약", () => {
  it("미입력에서 센 목표값만 받고 관리 끔·재확인 대기는 거부한다", () => {
    const op = api.paths["/sales-options/{optionId}/inventory/adjustments"].post;
    expect(op.description).toContain("기초 재고 미입력에서는 0 이상 target만 받고 delta는 409");
    expect(op.description).toContain("재고 관리가 꺼졌거나 재확인 대기");
    expect(valid("InventoryAdjustmentInput", { target: 0 })).toBe(true);
    expect(valid("InventoryAdjustmentInput", { delta: 1 })).toBe(true);
    expect(api.paths["/sales-options/{optionId}/inventory/receipts"].post.description).toContain("기초 재고 미입력");
  });
  it("배수 확인 수량 변경 오류와 두 전용 오류 헤더를 보존한다", () => {
    const root = "/trade-connections/{connectionId}/supply-products/{linkId}";
    const update = api.paths[root + "/multiplier"].patch;
    expect(update["x-error-codes"]["409"]).toContain("PENDING_ORDER_COUNT_CHANGED");
    const replenishment = api.paths["/sales-options/{optionId}/inventory/replenishments/{replenishmentId}"].patch;
    for (const response of [update.responses["409"], replenishment.responses["422"]]) {
      expect(response.headers["X-Request-ID"]).toBeDefined();
      expect(response.headers["Cache-Control"].schema.const).toBe("no-store");
    }
    expect(api.components.schemas.SupplyProductApproval.description).toContain("409 INVALID_TRANSITION");
  });
  it("켜기 오류와 복원 오류를 구분하고 내용 누출을 막는다", () => {
    const codes = ["INVENTORY_RESUME_REQUIRED", "INVENTORY_NO_PREVIOUS_BALANCE", "INVENTORY_ALREADY_TRACKING", "INVENTORY_NOT_DEDUCTED", "INVENTORY_NOTHING_TO_RESTORE", "INVENTORY_NOT_CANCELLED", "INVENTORY_NOT_ACTIVE"];
    for (const code of codes) {
      const value = { type: "about:blank", title: "상태", status: 409, code, traceId: "t", retryable: false };
      expect(valid("InventoryCommandConflict", value)).toBe(true);
      expect(valid("InventoryCommandConflict", { ...value, quantity: 2 })).toBe(false);
      expect(valid("InventoryCommandConflict", { ...value, occurredAt: "2026-12-24T00:00:00Z" })).toBe(false);
    }
    const op = api.paths["/sales-options/{optionId}/inventory/activate"].post;
    expect(api.components.schemas.InventoryActivation["x-state-matrix"]).toEqual({ columns: ["disabled_no_balance", "disabled_with_balance", "uninitialized", "reconfirmation_required", "active"], initial: ["accept", "resume_required", "already_tracking", "already_tracking", "already_tracking"], resume: ["no_previous_balance", "accept", "already_tracking", "already_tracking", "already_tracking"], retain: ["no_previous_balance", "resume_required", "no_previous_balance", "retain_or_count_required", "already_tracking"], count: ["accept", "resume_required", "accept", "accept", "already_tracking"], precedence: ["authorization", "replay", "lock", "expected_revision", "state", "effect"] });
    expect(op.description).toContain("예상 판 → method 상태 검사");
    expect(op.description).toContain("같은 키 재생");
  });
  it("직배송 복원은 B 연결·줄만 받고 권한 검사 뒤 재생한다", () => {
    const op = api.paths["/trade-connections/{connectionId}/order-lines/{orderLineId}/not-shipped"].post;
    expect(op.operationId).toBe("confirmTradeOrderNotShipped");
    expect(op.requestBody).toBeUndefined();
    expect(op.parameters).not.toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(op.description).toContain("권한·활성 연결 확인 후 같은 키 재생");
    expect(op.description).toContain("없는 줄과 다른 연결 줄은 동일한 404");
    expect(op.description).toContain("같은 출고는 다른 키로 재호출해도 효과가 한 번");
    expect(op.description).toContain("INVENTORY_NOT_DEDUCTED, INVENTORY_NOTHING_TO_RESTORE, INVENTORY_NOT_CANCELLED, INVENTORY_NOT_ACTIVE");
  });
  it("B 전용 버튼과 A 공개 줄의 허용 필드를 고정한다", () => {
    expect(Object.keys(api.components.schemas.TradeOrderDetailLine.properties).sort()).toEqual(["id", "productName", "optionName", "quantity", "recipient", "revision", "ownReplyIds", "canConfirmNotShipped", "sellerShippedOnMarketplace"].sort());
    expect(api.components.schemas.TradeOrderDetailLine.required).toContain("canConfirmNotShipped");
    expect(Object.keys(api.components.schemas.BatchLine.properties).sort()).toEqual(["orderItemId", "productId", "salesOptionId", "productName", "optionName", "quantity", "optionQuantity", "excludedBeforeFirstSend", "included", "exclusionReason", "revision", "templateMissingColumns"].sort());
    expect(api.components.schemas.BatchLine.additionalProperties).toBe(false);
  });
});
