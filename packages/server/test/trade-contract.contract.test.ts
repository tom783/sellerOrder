import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components as TradeComponents, operations as TradeOperations } from "../../../apps/web/app/_shell/trade-api.generated.ts";

// OpenAPI 구조·입력 검증이다. 실제 인가·경합·파일 바이트 시험은 구현 후 별도다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/trade", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = (schema: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/trade#/components/schemas/${schema}`, value);

describe("DEC-043 판매자 거래 API 초안", () => {
  it("회수된 자기 연결 오류는 409이고 재시도할 수 없다", () => {
    const failure = { type: "about:blank", title: "회수됨", status: 409, code: "TRADE_CONNECTION_REVOKED", traceId: "trace", retryable: false };
    expect(validate("Problem", failure)).toBe(true);
    expect(validate("Problem", { ...failure, retryable: true })).toBe(false);
    expect(validate("Problem", { ...failure, status: 404 })).toBe(false);
    expect(api.components.responses.Error409.description).toContain("TRADE_CONNECTION_REVOKED");
    expect(api.paths["/trade-connections/{connectionId}/orders"].get["x-error-codes"]["409"]).toContain("TRADE_CONNECTION_REVOKED");
  });
  it("R183 완료 오류의 공개 스키마는 접수·업무 정보를 허용하지 않는다", () => {
    const failure: TradeComponents["schemas"]["Problem"] = { type: "about:blank", title: "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", status: 409,
      code: "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", traceId: "trace", retryable: false };
    expect(validate("Problem", failure)).toBe(true);
    for (const extra of [{ receiptId: "receipt" }, { acceptedAt: "2026-12-21T00:00:00Z" }, { detail: "receipt" }, { currentRevision: 1 }, { retryAfterSeconds: 1 }, { errors: [{ path: "/", code: "x", message: "x" }] }, { retryable: true }, { status: 404 }, { title: "다른 오류" }])
      expect(validate("Problem", { ...failure, ...extra })).toBe(false);
  });
  it("R183 특례의 모든 근거와 부정 조건을 계약에 명시한다", () => {
    // 명세 대조이며 실제 서버의 테넌트·동시성 권한 시험이 아니다.
    const rule = api["x-r183-revocation-result"];
    expect(rule.requiredEvidence).toEqual(["current_authentication", "current_ownership_and_authority", "original_actor", "same_connection", "same_operation", "same_idempotency_key", "same_fingerprint", "completed_before_revocation"]);
    expect(rule.precedence).toEqual(["mask_foreign_or_unknown_404", "own_connection_revoked_409", "proven_after_effect_409"]);
    expect(rule.negativeCases).toEqual({ foreignTenant: 404, unknownConnection: 404, differentConnection: 404, differentOriginalActor: "revoked_409", differentIdempotencyKey: "revoked_409",
      differentFingerprint: "revoked_409", missingCompletionProof: "revoked_409", effectNotCompleted: "revoked_409", completedAfterRevocation: "revoked_409" });
    expect(rule.responseRestriction).toBe("no_receipt_identifier_timestamp_or_business_body");
    expect(api.paths["/trade-connections/{connectionId}/tracking"].post["x-error-codes"]["409"]).toContain("TRADE_CONNECTION_REVOKED_AFTER_EFFECT");
    expect(api.paths["/trade-connections/{connectionId}/orders"].get["x-error-codes"]["409"]).not.toContain("TRADE_CONNECTION_REVOKED_AFTER_EFFECT");
  });
  it("반복되는 거래 설명은 회수된 자기 연결의 키·지문 불일치를 409로 통일한다", () => {
    const descriptions = Object.values(api.paths).flatMap(item => Object.values(item as Record<string, { description?: string }>))
      .map(operation => operation.description).filter((description): description is string => Boolean(description?.includes("매 요청 기존 판매자 세션의 판매자·대표 권한")));
    // 연결 생성 전 초대 수락·회수에는 거래 연결 회수 설명을 적용하지 않는다.
    expect(descriptions).toHaveLength(32);
    for (const description of descriptions) {
      expect(description).toContain("현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED");
      expect(description).not.toContain("회수 뒤 다른 연결·키 또는 지문 불일치는 404");
    }
  });
  it("폐기된 포털·공유 경로를 열지 않는다", () => {
    expect(Object.keys(api.paths).filter(path => path.startsWith("/portal/"))).toEqual([]);
    for (const path of ["/batches/{batchId}/share", "/batches/{batchId}/room-confirmation", "/claims/{claimId}/message-share", "/claims/{claimId}/message-sent", "/claims/{claimId}/portal-link", "/webhooks/kakao/share"])
      expect(api.paths[path], path).toBeUndefined();
  });
  it("미가입 거래처 직접 전달은 감사된 동결 기본 파일의 manual_file만 받는다", () => {
    const op = api.paths["/batches/{batchId}/delivered"].post;
    expect(op.operationId).toBe("markBatchDelivered");
    expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(op["x-state-transitions"][0]).toMatchObject({ id: "TRN-PO-17", from: "전달실패", to: "전달됨" });
    expect(op.description).toContain("같은 판매자");
    expect(op.description).toContain("다운로드 감사");
    expect(op.description).toContain("다운로드만으로 전이하지 않으며");
    const input = { method: "manual_file", downloadFileId: "frozen-file" };
    expect(validate("ManualBatchDeliveredInput", input)).toBe(true);
    for (const invalid of [{ method: "kakao_excel", downloadFileId: "frozen-file" }, { method: "manual_file" },
      { ...input, shareAttemptId: "share" }, { ...input, portalId: "portal" }, { ...input, downloadFileId: "" }])
      expect(validate("ManualBatchDeliveredInput", invalid)).toBe(false);
  });
  it("기본 파일 성공 헤더의 동결 파일 ID를 직접 전달 요청에 이어 쓴다", () => {
    // 명세·생성 타입 대조이며 서버의 소유권·감사 재검사 실행 시험이 아니다.
    const download = api.paths["/batches/{batchId}/basic-order-file"].get;
    const delivered = api.paths["/batches/{batchId}/delivered"].post;
    const header = download.responses["200"].headers["X-File-Id"];
    const requestId = api.components.schemas.ManualBatchDeliveredInput.properties.downloadFileId;
    expect(header.required).toBe(true);
    expect(header.schema.$ref).toBe("#/components/schemas/BasicOrderFileId");
    expect(requestId.$ref).toBe(header.schema.$ref);
    expect(download["x-state-changing"]).toBe(false);
    expect(download.description).toContain("성공 전에 다운로드 감사 기록을 확정한다");
    expect(download.description).toContain("GET 성공은 차수 상태를 전이하지 않는다");
    expect(download.description).toContain("Batch.previewFileId로 ID를 추정하지 않는다");
    expect(delivered.description).toContain("소유권과 같은 판매자·차수의 동결 파일 다운로드 감사 기록을 서버가 다시 확인");
    expect(delivered.description).toContain("파일명·저장 경로·Batch.previewFileId에서 ID를 추정하지 않는다");
    const headers: TradeOperations["downloadBasicOrderFile"]["responses"][200]["headers"] = { "X-File-Id": "frozen-file" };
    const input: TradeComponents["schemas"]["ManualBatchDeliveredInput"] = { method: "manual_file", downloadFileId: headers["X-File-Id"] };
    expect(validate("BasicOrderFileId", headers["X-File-Id"])).toBe(true);
    expect(validate("ManualBatchDeliveredInput", input)).toBe(true);
    for (const invalid of [null, "", "x".repeat(101), 42]) expect(validate("BasicOrderFileId", invalid)).toBe(false);
    for (const inputWithoutValidId of [{ method: "manual_file" }, { method: "manual_file", downloadFileId: null },
      { method: "manual_file", downloadFileId: "" }, { method: "manual_file", downloadFileId: "x".repeat(101) },
      { method: "manual_file", downloadFileId: "file", batchId: "other" }])
      expect(validate("ManualBatchDeliveredInput", inputWithoutValidId)).toBe(false);
  });
  it("세션 목록은 본인 기기 세션이며 거래 연결 설명이 없다", () => {
    const description = api.paths["/sessions"].get.description;
    expect(description).toContain("본인의 기기별 로그인 세션");
    expect(description).not.toContain("거래 연결");
  });
  it("거래 쓰기는 기존 판매자 인증·CSRF와 멱등키를 요구한다", () => {
    const paths = Object.entries(api.paths).filter(([path]) => path.startsWith("/trade-connections/") || path.startsWith("/trade-invitations/") || path.includes("/trade-invitations"));
    for (const [path, item] of paths) for (const [method, value] of Object.entries(item as Record<string, { security: unknown; parameters: unknown[]; description: string; "x-trade-guards"?: { replayChecks?: string[] }; "x-invitation-guards"?: { successfulReplayAuthority?: string; replayAuthority?: string } }>)) {
      if (!["post", "put", "delete", "patch"].includes(method)) continue;
      const invitationDecision = path === "/trade-invitations/{invitationId}/accept" || path === "/trade-invitations/{invitationId}/reject" || path === "/trade-invitations/{invitationId}/verify";
      expect(value.security).toEqual(invitationDecision
        ? [{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]
        : [{ SellerSession: [], SellerCsrf: [] }]);
      expect(value.parameters).not.toContainEqual(expect.objectContaining({ name: "X-Working-Seller" }));
      expect(value.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      if (invitationDecision && !path.endsWith("/verify")) expect(value["x-invitation-guards"]?.successfulReplayAuthority).toBe("original_receipt_seller_current_owner");
      else if (path.endsWith("/verify")) expect(value["x-invitation-guards"]).toBeDefined();
      else if (path.includes("/trade-invitations/") && path.endsWith("/revoke")) expect(value["x-invitation-guards"]?.replayAuthority).toBe("current_owner");
      else if (value["x-trade-guards"]?.replayChecks) expect(value["x-trade-guards"].replayChecks).toEqual(expect.arrayContaining(["session", "owner", "connection"]));
      else expect(api["x-dec-043-trade-draft"].replayChecks[path.startsWith("/trade-connections/") ? "connectionScopedWrites" : "invitationIssue"]).toEqual(path.startsWith("/trade-connections/") ? ["session", "seller", "owner", "connection", "receipt_scope"] : ["session", "seller", "owner", "receipt_scope"]);
    }
  });
  it("초대 수락에 토큰과 코드가 모두 있어야 하고 임의 판매자·연결 ID를 거절한다", () => {
    const input = { token: "token", confirmationCode: "123456" };
    expect(validate("TradeInvitationAccept", input)).toBe(true);
    expect(validate("TradeInvitationAccept", { token: "token" })).toBe(false);
    expect(validate("TradeInvitationAccept", { ...input, sellerId: "foreign" })).toBe(false);
    expect(validate("TradeInvitationAccept", { ...input, connectionId: "foreign" })).toBe(false);
  });
  it("거래 송장 요청은 타 연결을 본문으로 지정하거나 필수 주문 줄을 생략할 수 없다", () => {
    const input = { orderId: "order", orderLineId: "line", deliveryCompanyId: "carrier", trackingNumber: "001" };
    expect(validate("TradeTracking", input)).toBe(true);
    expect(validate("TradeTracking", { ...input, connectionId: "other" })).toBe(false);
    expect(validate("TradeTracking", { orderId: "order", deliveryCompanyId: "carrier", trackingNumber: "001" })).toBe(false);
  });
  it("거래 회신은 공급사의 판매처 처리 입력을 허용하지 않는다", () => {
    const input = { kind: "inspection", result: "abnormal", photoFileIds: ["file"] };
    expect(validate("TradeClaimReply", input)).toBe(true);
    for (const forbidden of [
      { approval: true }, { approved: true }, { reject: true }, { refund: true },
      { refundAmount: 1000 }, { claimStatus: "approved" }, { connectionId: "other" },
    ]) expect(validate("TradeClaimReply", { ...input, ...forbidden })).toBe(false);
  });
  it("현행 거래 클레임 회신은 인증·멱등키·판과 오류 응답을 구조로 노출한다", () => {
    const op = api.paths["/trade-connections/{connectionId}/claims/{claimId}/reply"].post;
    expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(op.requestBody.content["application/json"].schema.$ref).toBe("#/components/schemas/TradeClaimReply");
    expect(op.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/TradeReplyReceipt");
    expect(op.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    for (const status of ["401", "403", "404", "409", "410", "412", "422", "428"]) {
      expect(op.responses[status].$ref).toBe(status === "412" ? "#/components/responses/TradeVersionError412" : `#/components/responses/TradeDraftError${status}`);
    }
    expect(op["x-error-codes"]["409"]).toEqual(expect.arrayContaining(["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT"]));
  });
  it("파일 바이트 반환은 연결 범위와 다운로드 헤더를 요구한다", () => {
    for (const path of ["/trade-connections/{connectionId}/files/{fileId}/content", "/batches/{batchId}/basic-order-file"]) {
      const op = api.paths[path].get;
      expect(op.security).toEqual([{ SellerSession: [] }]);
      expect(op.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
      expect(op.responses["200"].headers["Content-Disposition"]).toBeDefined();
      expect(op.responses["200"].content["application/octet-stream"].schema.format).toBe("binary");
    }
  });
  it("재고의 미입력·재확인 대기·끔은 구별되고 추정 잔액·추천을 거절한다", () => {
    const base = { optionId: "option", quantity: null, safetyStock: null, targetStock: null, manualOutOfStock: false, stockStatus: "unknown", recommendation: null, revision: 1 };
    for (const managementState of ["uninitialized", "disabled", "reconfirmation_required"]) {
      expect(validate("OptionInventory", { ...base, managementState, ...(managementState === "reconfirmation_required" ? { previousQuantity: -2 } : {}) })).toBe(true);
      expect(validate("OptionInventory", { ...base, managementState, quantity: 0 })).toBe(false);
      expect(validate("OptionInventory", { ...base, managementState, stockStatus: "normal" })).toBe(false);
    }
    const active = { ...base, managementState: "active", quantity: -2, stockStatus: "discrepancy" };
    expect(validate("OptionInventory", active)).toBe(true);
    expect(validate("OptionInventory", { ...active, quantity: 1.5 })).toBe(false);
    expect(validate("InventoryReceiptInput", { quantity: 1 })).toBe(true);
    expect(validate("InventoryReceiptInput", { quantity: 0 })).toBe(false);
    expect(validate("InventoryReceiptInput", { quantity: 1.5 })).toBe(false);
    expect(validate("InventoryAdjustmentInput", { delta: 0 })).toBe(false);
    expect(validate("InventoryAdjustmentInput", { target: -1 })).toBe(false);
  });
  it("양측 제안은 자기 옵션만 받으며 승인 전 공유 상태와 상대 내부 ID를 거절한다", () => {
    for (const proposerSide of ["supplier", "buyer"]) {
      expect(validate("SupplyProductProposal", { proposerSide, ownOptionId: "mine" })).toBe(true);
      expect(validate("SupplyProductProposal", { proposerSide, ownOptionId: "mine", buyerOptionId: "other" })).toBe(false);
    }
    expect(validate("SupplyProductApproval", { ownOptionId: "mine" })).toBe(true);
    expect(validate("SupplyProductApproval", { ownOptionId: "mine", supplyOptionId: "other" })).toBe(false);
    const base = { id: "link", connectionId: "connection", proposerSide: "supplier", viewerSide: "buyer", ownOptionId: null, otherOptionReference: "opaque", supplyProductName: "상품", supplyOptionName: "옵션", agreedSupplyPriceKrw: null, priceProposal: null, quantityMultiplier: null, state: "proposed", unlinkedAt: null, availability: null, availabilityChangedAt: null, revision: 1 };
    expect(validate("SupplyProductLink", base)).toBe(true);
    expect(validate("SupplyProductLink", { ...base, availability: "available" })).toBe(false);
    expect(validate("SupplyProductLink", { ...base, quantityMultiplier: 1 })).toBe(false);
    expect(validate("SupplyProductLink", { ...base, proposerSide: "buyer", ownOptionId: "mine", quantityMultiplier: 2 })).toBe(true);
    expect(validate("SupplyProductLink", { ...base, proposerSide: "buyer", ownOptionId: "mine", quantityMultiplier: null })).toBe(false);
    const active = { ...base, state: "active", ownOptionId: "mine", quantityMultiplier: 3, availability: "low_stock", availabilityChangedAt: "2026-12-21T01:00:00Z" };
    expect(validate("SupplyProductLink", active)).toBe(true);
    expect(validate("SupplyProductLink", { ...active, viewerSide: "supplier", quantityMultiplier: null, buyerProductName: "구매 상품", buyerOptionName: "옵션", buyerQuantityMultiplier: 3 })).toBe(true);
    expect(validate("SupplyProductLink", { ...active, viewerSide: "supplier", quantityMultiplier: 3 })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, quantityMultiplier: 0 })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, quantityMultiplier: null })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, quantityMultiplier: 1.5 })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, quantity: 10 })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, cost: 100 })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, supplyOptionId: "other" })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, availability: "unknown_value" })).toBe(false);
    expect(validate("SupplyProductLink", { ...active, state: "reconfirmation_required", availability: "low_stock" })).toBe(false);
  });
  it("주문 목록에는 수취인 정보가 없고 상세 가림은 원문을 허용하지 않는다", () => {
    const order = { id: "order", connectionId: "connection", state: "전달됨", publishedAt: "2026-12-21T01:00:00Z", lines: [], revision: 1 };
    expect(validate("TradeOrderSummary", order)).toBe(true);
    expect(validate("TradeOrderSummary", { ...order, recipient: { name: "이름" } })).toBe(false);
    const line = { id: "line-1", productName: "상품", optionName: "옵션", quantity: 1, revision: 1, ownReplyIds: [], canConfirmNotShipped: false };
    const recipient = { state: "available", name: "합성", phone: "01000000000", address: "서울", postalCode: "00000", deliveryNote: null };
    expect(validate("TradeOrder", { ...order, lines: [{ ...line, recipient }, { ...line, id: "line-2", recipient: { ...recipient, address: "부산" } }] })).toBe(true);
    expect(validate("TradeOrder", { ...order, recipient })).toBe(false);
    expect(validate("TradeOrder", { ...order, lines: [{ ...line, recipient: { state: "redacted" } }] })).toBe(true);
    expect(validate("TradeOrder", { ...order, lines: [{ ...line, recipient: { state: "redacted", name: "이름" } }] })).toBe(false);
  });
  it("원장 출처와 수동·재개의 null을 구분하고 재고 적용 후 잔액을 제공한다", () => {
    const base = { id: "entry", optionId: "option", kind: "opening", quantity: 0, balanceAfter: 0, sourceType: "manual", sourceId: null, recordedAt: "2026-12-21T01:00:00Z" };
    expect(validate("InventoryLedgerEntry", base)).toBe(true);
    expect(validate("InventoryLedgerEntry", { ...base, sourceType: "tracking_resume" })).toBe(true);
    expect(validate("InventoryLedgerEntry", { ...base, sourceId: "foreign" })).toBe(false);
    expect(validate("InventoryLedgerEntry", { ...base, sourceType: "order_item", sourceId: null })).toBe(false);
    expect(validate("InventoryLedgerEntry", { ...base, kind: "dispatch", quantity: -3, balanceAfter: -2, sourceType: "trade_inbound_line", sourceId: "own-line" })).toBe(true);
    expect(validate("InventoryLedgerEntry", { ...base, balanceAfter: null })).toBe(false);
  });
  it("파일 상태는 연결 귀속이며 격리·검사 상태를 허용하지 않는다", () => {
    const file = { id: "file", connectionId: "link", purpose: "tracking_import", state: "attached", name: "송장 업로드 파일", revision: 1 };
    expect(validate("TradeFile", file)).toBe(true);
    expect(validate("TradeFile", { ...file, state: "withdrawn" })).toBe(true);
    expect(validate("TradeFile", { ...file, state: "검사중" })).toBe(false);
    expect(validate("TradeFile", { ...file, state: "failed" })).toBe(false);
    expect(validate("TradeFileUpload", { purpose: "tracking_import", file: "bytes" })).toBe(true);
    expect(validate("TradeFileUpload", { purpose: "tracking_import", file: "bytes", claimId: "claim" })).toBe(false);
    expect(validate("TradeFileUpload", { purpose: "claim_attachment", file: "bytes" })).toBe(false);
    expect(validate("TradeFileUpload", { purpose: "claim_attachment", file: "bytes", claimId: "claim" })).toBe(true);
  });
  it("반품 확정 입력은 클라이언트 사건 ID를 받지 않는다", () => {
    const input = { claimId: "claim", claimLineId: "line", returnCollectionEventId: "server-event", shipmentId: "shipment", goodQuantity: 0 };
    expect(validate("InventoryReturnInput", input)).toBe(true);
    expect(validate("InventoryReturnInput", { ...input, eventId: "client-event" })).toBe(false);
    expect(validate("InventoryReturnInput", { claimId: "claim", shipmentId: "shipment", goodQuantity: 0 })).toBe(false);
    expect(validate("InventoryReturnInput", { ...input, returnCollectionEventId: "" })).toBe(false);
    expect(validate("InventoryReturnInput", { ...input, goodQuantity: -1 })).toBe(false);
    expect(api.paths["/sales-options/{optionId}/inventory/return-restorations"].post.description).toContain("B2B");
  });
  it("수신 줄 수량은 게시 시 고정된 공급 옵션 단위다", () => {
    for (const name of ["TradeOrderLine", "TradeOrderDetailLine"]) {
      const quantity = api.components.schemas[name].properties.quantity;
      expect(quantity.description).toContain("게시 시 고정된");
      expect(quantity.description).toContain("배수");
    }
  });
  it("R180 배수 정책은 양의 정수와 기본 1이며 게시 근거의 세 값을 고정한다", () => {
    const policy = api["x-r180-trade-inventory"];
    expect(policy.planningCommit).toBe("45a3d8014ac67fca86e67d4bb2a440acb4b376c8");
    expect(policy.multiplier).toMatchObject({ type: "integer", minimum: 1, default: 1 });
    const multiplier = ajv.compile(policy.multiplier);
    for (const value of [1, 2, 3]) expect(multiplier(value)).toBe(true);
    for (const value of [0, -1, 1.5, "3", null]) expect(multiplier(value)).toBe(false);
    expect(policy.postingSnapshot).toEqual(["original_a_quantity", "applied_multiplier", "converted_b_quantity"]);
    expect(policy.example).toEqual({ aQuantity: 2, multiplier: 3, bQuantity: 6 });
    expect(policy.conversion).toContain("배수를 다시 적용하거나 과거 자료에 소급하지 않는다");
  });
  it("R180 직배송·입고형은 출고자와 입고 확인자의 원장을 구분한다", () => {
    const policy = api["x-r180-trade-inventory"];
    expect(policy.dropship).toContain("B만 차감");
    expect(policy.dropship).toContain("A는 차감하지 않는다");
    expect(policy.stockPurchase).toContain("B의 실제 출고");
    expect(policy.stockPurchase).toContain("A의 자기 창고 입고 확인");
    expect(policy.exceptionalReturn).toContain("일반 수동 입고");
    expect(policy.tracking).toContain("차감 사건도 아니다");
    expect(policy.privacy).toContain("정확한 재고");
    expect(policy.pending).toContain("배수 입력");
  });
  it("파일 제공 전 회수된 미사용 허가를 다시 확인한다", () => {
    const description = api.paths["/trade-connections/{connectionId}/files/{fileId}/content"].get.description;
    expect(description).toContain("미사용");
    expect(description).toContain("무효");
    const rule = api.paths["/trade-connections/{connectionId}/files/{fileId}/content"].get["x-file-provision-contract"];
    expect(rule.requiredChecks).toEqual(["current_session", "active_connection", "file_ownership", "attached_file", "purpose", "direction", "redaction", "expiry", "unused_permit"]);
    expect(rule.maxTransferStartsPerPermit).toBe(1);
    expect(rule.ordering).toEqual({ revocationFirst: "deny_start", transferStartFirst: "allow_that_authorized_transfer_only" });
    expect(rule.terminalOutcomes).toEqual(["transfer_started", "revoked", "expired"]);
    expect(rule.auditMeaning).toBe("permission_only_not_transfer_completion_or_read");
    expect(rule.lifetime).toBe("unspecified");
  });
  it("다중 판매자 전환 경로와 별도 작업 판매자 문맥을 제공하지 않는다", () => {
    expect(api.paths["/session/working-seller"]).toBeUndefined();
    expect(api.components.schemas.WorkingSellerSwitch).toBeUndefined();
    expect(api.components.schemas.WorkingSellerSession).toBeUndefined();
  });

});
