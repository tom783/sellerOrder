import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { problemSchema } from "@sellerorder/contracts";
import type { components } from "../../../apps/web/app/_shell/trade-api.generated.ts";

// 명세 구조 시험이다. 실제 인가, DB 잠금과 파일 파기를 실행하지 않는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/reply", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (name: string, data: unknown) => ajv.validate(`https://sellerorder.invalid/reply#/components/schemas/${name}`, data);
const line = api.paths["/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/unavailable"].post;
const reply = api.paths["/trade-connections/{connectionId}/claims/{claimId}/reply"].post;
const reject = api.paths["/trade-invitations/{invitationId}/reject"].post;
const accept = api.paths["/trade-invitations/{invitationId}/accept"].post;
const revoke = api.paths["/suppliers/{supplierId}/trade-invitations/{invitationId}/revoke"].post;
const upload = api.paths["/trade-connections/{connectionId}/files"].post;
const view = api.paths["/trade-connections/{connectionId}/replies/{replyId}"].get;

describe("R248 거래 회신 계약 초안", () => {
  it("상품주문의 공급 불가는 사유만 받으며 공백과 다른 대상·행위를 거부한다", () => {
    expect(valid("TradeOrderUnavailable", { reason: "품절" })).toBe(true);
    for (const value of [{}, { reason: "" }, { reason: " \n" }, { reason: "품절", orderLineId: "other" }, { reason: "품절", quantity: 1 }]) {
      expect(valid("TradeOrderUnavailable", value), JSON.stringify(value)).toBe(false);
    }
    expect(line["x-state-transitions"]).toEqual([
      { id: "TRN-ORD-16", behavior: "BEH-ORDER", from: "발주전송됨", to: "공급사불가" },
      { id: "TRN-ORD-17", behavior: "BEH-ORDER", from: "공급사확인", to: "공급사불가" },
    ]);
    expect(line["x-trade-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "published_order_line",
      allowedStates: ["발주전송됨", "공급사확인"], beforeMutation: true, rejectWithoutReceipt: true, replayBeforeStateGuard: true,
      invalidState: { status: 409, code: "INVALID_TRANSITION", condition: "authorized_target_state_visible", currentStateFields: ["currentStateDomain", "currentState"] } });
  });
  it("출고 중지·검수·교환 입력의 필수 필드와 금지 필드를 분기한다", () => {
    const good = [
      { kind: "stop", result: "stopped" },
      { kind: "stop", result: "already_shipped", tracking: { deliveryCompanyId: "carrier", trackingNumber: "001" } },
      { kind: "arrival" }, { kind: "inspection", result: "normal" },
      { kind: "inspection", result: "abnormal", photoFileIds: ["photo"], detail: "훼손" },
      { kind: "exchange_unavailable", reason: "재고 없음" },
    ];
    for (const value of good) expect(valid("TradeClaimReply", value), JSON.stringify(value)).toBe(true);
    const bad = [
      { kind: "stop", result: "already_shipped" },
      { kind: "stop", result: "already_shipped", tracking: { deliveryCompanyId: "carrier" } },
      { kind: "stop", result: "stopped", tracking: { deliveryCompanyId: "carrier", trackingNumber: "001" } },
      { kind: "inspection", result: "abnormal" }, { kind: "inspection", result: "abnormal", photoFileIds: [] },
      { kind: "inspection", result: "abnormal", photoFileIds: ["photo"], detail: "" },
      { kind: "inspection", result: "abnormal", photoFileIds: ["photo"], detail: " \n" },
      { kind: "inspection", result: "abnormal", photoFileIds: ["photo", "photo"] },
      { kind: "inspection", result: "normal", photoFileIds: ["photo", "photo"] },
      { kind: "exchange_unavailable", reason: "  " }, { kind: "arrival", quantity: 1 },
      { kind: "inspection", result: "normal", detail: "내용" }, { kind: "exchange_unavailable", reason: "재고 없음", unknown: true },
      { kind: "inspection", result: "normal", approved: true }, { kind: "inspection", result: "normal", refundAmount: 1 },
      { kind: "inspection", result: "normal", decision: "reject" }, { kind: "stop", result: "approve" },
    ];
    for (const value of bad) expect(valid("TradeClaimReply", value), JSON.stringify(value)).toBe(false);
    const typed: components["schemas"]["TradeClaimReply"] = { kind: "inspection", result: "abnormal", photoFileIds: ["photo"] };
    expect(valid("TradeClaimReply", typed)).toBe(true);
    expect(api.components.schemas.TradeClaim.properties.kind.enum).toEqual(["cancel", "return", "exchange"]);
  });
  it("클레임 종류·출발 상태와 분기별 전이를 구조로 연결한다", () => {
    expect(reply["x-trade-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "published_claim_and_line",
      allowedStates: { stop: ["출고확인중"], arrival: ["회수진행"], inspection: ["검수대기"], exchange_unavailable: ["재발송대기"] },
      claimKinds: { stop: ["cancel"], arrival: ["return", "exchange"], inspection: ["return", "exchange"], exchange_unavailable: ["exchange"] },
      beforeMutation: true, rejectWithoutReceipt: true, replayBeforeStateGuard: true,
      stoppedThenAlreadyShipped: { status: 409, code: "INVALID_TRANSITION", mutation: false, createReceipt: false } });
    const transitions = reply["x-state-transitions"] as { id: string; from: string; to: string }[];
    const expected = [
      ["TRN-CAN-04", "출고확인중", "판매처처리가능"], ["TRN-CAN-05", "출고확인중", "출고됨"],
      ["TRN-CAN-21", "출고확인중", "취소완료"], ["TRN-ORD-14", "출고중지요청", "출고중지됨"],
      ["TRN-ORD-15", "출고중지요청", "송장수령"], ["TRN-ORD-28", "출고중지됨", "이행중단"],
      ["TRN-ORD-31", "송장수령", "이행중단"], ["TRN-RET-02", "회수진행", "검수대기"],
      ["TRN-RET-03", "검수대기", "판매처처리대기"], ["TRN-RET-08", "재발송대기", "판매처처리대기"],
    ];
    expect(transitions.map(t => [t.id, t.from, t.to])).toEqual(expected);
    expect(reply["x-reply-transition-cases"]).toContainEqual({ kind: "stop", result: "already_shipped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-05", "TRN-ORD-15", "TRN-ORD-31"] });
    expect(reply["x-reply-transition-cases"]).toContainEqual({ kind: "stop", result: "stopped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-21", "TRN-ORD-14", "TRN-ORD-28"] });
    expect(reply["x-implementation-blockers"]).toEqual([
      { task: "T277-165", condition: "storage_contract_alignment", effect: "opening_reply_path" },
      { task: "T277-167", condition: "api_contract_alignment", effect: "opening_reply_path" },
      { task: "T277-163", condition: "marketplace_cancellation_completed_and_already_shipped", effect: "opening_reply_path" },
      { task: "T277-163", condition: "marketplace_cancellation_completed_stopped_without_timestamp", effect: "opening_reply_path" },
    ]);
  });
  it("사진 정리된 신규 입력은 거부하고 기존 회신은 파일 부재를 표현한다", () => {
    expect(upload["x-claim-photo-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "published_claim_and_line", claimState: "검수대기", owner: "buyer", beforeMutation: true,
      replyDeadlinePolicy: "state_after_lock_only", removedFileOnReplay: { status: 410, code: "FILE_EXPIRED" }, replayChecks: ["session", "owner", "connection", "target", "file_validity"] });
    expect(reply["x-trade-guards"]).toMatchObject({ replyDeadlinePolicy: "state_after_lock_only", removedFileOnNewRequest: { status: 410, code: "FILE_EXPIRED", beforeMutation: true, createReceipt: false }, removedFileReplay: "preserve_reply_show_unavailable", replayChecks: ["session", "owner", "connection", "receipt_scope", "file_validity_if_present"],
      photoAttachmentChecks: { scope: ["same_connection", "same_claim", "same_uploader"], wrongScope: { status: 404, code: "NOT_FOUND" }, notReady: { status: 409, code: "FILE_NOT_READY" }, cleanupStartedOrDeleted: { status: 410, code: "FILE_EXPIRED" }, order: ["current_authorization_and_scope", "idempotency_replay_or_conflict", "current_transition_eligibility", "expected_revision", "inspection_and_retention", "mutation"] } });
    expect(reply["x-error-codes"]["410"]).toContain("FILE_EXPIRED");
    expect(reply["x-error-codes"]["409"]).toContain("FILE_NOT_READY");
    expect(valid("TradeReplyReceipt", { replyId: "reply" })).toBe(true);
    expect(valid("TradeReplyReceipt", { replyId: "reply", photosUnavailable: true })).toBe(true);
    expect(valid("TradeReplyReceipt", { result: "completed", completedAt: "2026-12-24T00:00:00Z" })).toBe(true);
    expect(valid("TradeLineReplyReceipt", { replyId: "reply" })).toBe(true);
    expect(valid("TradeLineReplyReceipt", { result: "completed", completedAt: "2026-12-24T00:00:00Z" })).toBe(true);
    expect(valid("TradeLineReplyReceipt", { replyId: "reply", photosUnavailable: true })).toBe(false);
    for (const invalid of [
      { replyId: "reply", photosUnavailable: false }, { result: "completed" },
      { result: "completed", completedAt: "2026-12-24T00:00:00Z", replyId: "deleted" },
      { result: "completed", completedAt: "2026-12-24T00:00:00Z", fileUrl: "secret" },
      { replyId: "reply", photosUnavailable: true, detail: "recipient" },
    ]) expect(valid("TradeReplyReceipt", invalid)).toBe(false);
    expect(valid("TradeReplyReceipt", { replyId: "reply", fileId: "old" })).toBe(false);
    const result = { replyId: "reply", kind: "inspection", result: "abnormal", photos: [{ state: "unavailable" }] };
    expect(valid("TradeReplyView", result)).toBe(true);
    expect(valid("TradeReplyView", { ...result, photos: [{ state: "unavailable", fileId: "old" }] })).toBe(false);
    expect(valid("TradeReplyView", { ...result, photos: [{ state: "available", fileId: "photo" }] })).toBe(true);
    expect(view["x-trade-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "own_reply", fileChecks: ["ownership", "attachment", "redaction", "retention"] });
    expect(upload["x-claim-photo-visibility"]).toEqual({ owner: "buyer", unattachedBuyer: "forbidden", supplier: "own_upload_with_active_connection", attachedBuyerPathAndId: "pending_T277_166", buyerAfterConnectionRevocation: "planning_confirmed_implementation_T277_166", lateAttachmentAfterOrderMasking: "planning_confirmed_implementation_T277_166", unattachedRetention24Hours: "planning_confirmed_implementation_T277_165_T277_167" });
  });
  it("재생 후 현재 상태와 예상 판의 충돌을 정해진 순서로 판정한다", () => {
    const expected = {
      precedence: ["current_auth_and_scope", "idempotency_replay_or_conflict", "current_transition_eligibility", "expected_revision", "effect"],
      cases: {
        ineligible_state: { status: 409, code: "INVALID_TRANSITION", condition: "authorized_target_state_visible", requiredProblemFields: ["currentStateDomain", "currentState"], mutation: false, createReceipt: false },
        ineligible_state_and_stale_revision: { status: 409, code: "INVALID_TRANSITION", condition: "authorized_target_state_visible", requiredProblemFields: ["currentStateDomain", "currentState"], mutation: false, createReceipt: false },
        eligible_state_and_stale_revision: { status: 412, code: "VERSION_CONFLICT", mutation: false, createReceipt: false },
        same_key_same_request: { action: "replay_after_current_authorization", before: "current_transition_eligibility" },
        same_key_different_request: { status: 409, code: "IDEMPOTENCY_KEY_REUSED", mutation: false },
      },
    };
    expect(line["x-concurrency-resolution"]).toEqual(expected);
    expect(reply["x-concurrency-resolution"]).toEqual(expected);
    const failure = api.components.responses.TradeDraftError409;
    expect(failure["x-conditional-problem-fields"]).toContainEqual({ code: "INVALID_TRANSITION", condition: "authorized_target_state_visible", required: ["currentStateDomain", "currentState"] });
    expect(failure.headers["X-Current-State"]).toBeUndefined();
    expect(api.components.schemas.Problem.properties.currentStateDomain.enum).toEqual(["fulfillment", "cancel", "return", "trade_link_invite"]);
  });
  it("상태 변경 실패 코드와 실제 응답 선언, no-store를 구조로 대응한다", () => {
    for (const op of [line, reply, reject, accept, revoke, upload, view]) {
      const success = op.responses[op === upload ? "201" : op === reject || op === revoke ? "204" : "200"];
      expect(success.headers["Cache-Control"].schema.const).toBe("no-store");
      for (const [status, codes] of Object.entries(op["x-error-codes"]) as [string, string[]][]) {
        expect(op.responses[status], `${op.operationId}:${status}`).toBeDefined();
        const response = op.responses[status].$ref ? api.components.responses[op.responses[status].$ref.split("/").at(-1)] : op.responses[status];
        expect(response.headers["Cache-Control"].schema.const, `${op.operationId}:${status}`).toBe("no-store");
        expect(codes.length).toBeGreaterThan(0);
      }
    }
    for (const op of [line, reply]) {
      expect(op["x-error-codes"]["409"]).toEqual(expect.arrayContaining(["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT"]));
      expect(op["x-error-codes"]["412"]).toContain("VERSION_CONFLICT");
      expect(op["x-error-codes"]["428"]).toContain("PRECONDITION_REQUIRED");
      expect(op.responses["200"].content["application/json"].schema.$ref).toBe(op === line ? "#/components/schemas/TradeLineReplyReceipt" : "#/components/schemas/TradeReplyReceipt");
      expect(op.responses["200"].headers["Idempotency-Replayed"]).toMatchObject({ required: true, schema: { enum: ["true", "false"] } });
    }
    expect(api.components.responses.TradeDraftError409.headers["X-Current-State"]).toBeUndefined();
  });
});

describe("R248 초대 거절 계약 초안", () => {
  it("토큰과 6자리 코드를 요구하며 사유와 판매자 ID를 받지 않는다", () => {
    const input = { token: "token", confirmationCode: "012345" };
    expect(valid("TradeInvitationAccept", input)).toBe(true);
    for (const value of [{ token: "token" }, { ...input, confirmationCode: "12345" }, { ...input, confirmationCode: "abcdef" }, { ...input, reason: "거절" }, { ...input, sellerId: "other" }]) {
      expect(valid("TradeInvitationAccept", value), JSON.stringify(value)).toBe(false);
    }
    expect(reject.requestBody.content["application/json"].schema.$ref).toBe("#/components/schemas/TradeInvitationAccept");
    expect(reject["x-state-transitions"]).toContainEqual({ id: "TRN-LINK-07", behavior: "BEH-LINK", from: "초대대기", to: "초대거절됨" });
    expect(reject["x-invitation-guards"]).toMatchObject({ reasonCollected: false, eligibleState: "초대대기", deadlineCheckedAfterLock: true });
  });
  it("가입 전 틀린 코드와 성공 재생의 판매자 대표 자격을 구별한다", () => {
    for (const op of [accept, reject]) {
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]);
      expect(op["x-idempotency"]).toMatchObject({ scope: "authenticated_user + invitation + key", codeComparedOnReplay: false, correctedCodeRequiresNewKey: true, differentActionConflict: "IDEMPOTENCY_KEY_REUSED" });
      expect(op["x-invitation-guards"]).toMatchObject({ beforeMutation: true, invalidStateCreatesReceipt: false, successfulReplayAuthority: "original_receipt_seller_current_owner", otherSellerOrLostAuthority: "terminal_invitation_response", replayComparesCode: false,
        wrongCode: { status: 422, code: "VALIDATION_FAILED", commitFailureCount: true, remainingHeader: "X-Confirmation-Attempts-Remaining" },
        fifthWrongCode: { status: 409, code: "INVALID_TRANSITION", currentState: "초대잠김", currentStateDomain: "trade_link_invite", commitFailureCount: true } });
      expect(op.responses["422"].headers["X-Confirmation-Attempts-Remaining"].schema).toMatchObject({ type: "integer", minimum: 1, maximum: 4 });
    }
    expect(reject["x-invitation-guards"]).toMatchObject({ terminalResponse: expect.objectContaining({ status: 409, code: "INVALID_TRANSITION" }), expiredResponse: { status: 410, code: "LINK_EXPIRED" } });
    expect(revoke["x-invitation-guards"]).toMatchObject({ eligibleState: "초대대기", beforeMutation: true, deadlineCheckedAfterLock: true });
    expect(revoke["x-idempotency"]).toMatchObject({ scope: "seller + actor + operation + key", differentOperationSameKey: "independent", differentInvitationConflict: "IDEMPOTENCY_KEY_REUSED" });
  });
});

describe("R258 구조 회귀와 변이 감지", () => {
  const expectedErrors: Record<string, Record<string, string[]>> = {
    reportTradeOrderUnavailable: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED", "TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT"], "412": ["VERSION_CONFLICT"], "422": ["VALIDATION_FAILED"], "428": ["PRECONDITION_REQUIRED"] },
    replyTradeClaim: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", "IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED", "FILE_NOT_READY"], "410": ["FILE_EXPIRED"], "412": ["VERSION_CONFLICT"], "422": ["VALIDATION_FAILED", "PHOTO_REQUIRED"], "428": ["PRECONDITION_REQUIRED"] },
    rejectTradeInvitation: { "401": ["UNAUTHENTICATED", "SIGNUP_SESSION_INVALID"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_INVITATION_SELF"], "410": ["LINK_EXPIRED"], "422": ["VALIDATION_FAILED", "SIGNUP_CONSENT_REQUIRED"] },
    acceptTradeInvitation: { "401": ["UNAUTHENTICATED", "SIGNUP_SESSION_INVALID"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_INVITATION_SELF", "TRADE_ALREADY_CONNECTED"], "410": ["LINK_EXPIRED"], "422": ["VALIDATION_FAILED", "SIGNUP_CONSENT_REQUIRED", "BUSINESS_NAME_REQUIRED"] },
    revokeTradeInvitation: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED"], "410": ["LINK_EXPIRED"] },
    uploadTradeFile: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED", "CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED", "TRADE_CONNECTION_REVOKED_AFTER_EFFECT", "IDEMPOTENCY_KEY_REUSED", "INVALID_TRANSITION", "ROW_LOCKED"], "410": ["FILE_EXPIRED"], "422": ["VALIDATION_FAILED"] },
    getTradeReply: { "401": ["UNAUTHENTICATED"], "403": ["OWNER_REQUIRED"], "404": ["NOT_FOUND"], "409": ["TRADE_CONNECTION_REVOKED"] },
  };
  const operations = [line, reply, reject, accept, revoke, upload, view];
  function checkOperation(op: typeof line) {
    expect(op["x-error-codes"]).toEqual(expectedErrors[op.operationId]);
    expect(op.security).toEqual(op === view || op.operationId === "getTradeReply" ? [{ SellerSession: [] }]
      : ["acceptTradeInvitation", "rejectTradeInvitation"].includes(op.operationId)
        ? [{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]
        : [{ SellerSession: [], SellerCsrf: [] }]);
    for (const [status, ref] of Object.entries(op.responses) as [string, { $ref?: string; headers?: Record<string, { schema: { const: string } }> }][]) {
      const resolved = ref.$ref ? api.components.responses[ref.$ref.split("/").at(-1)!] : ref;
      expect(resolved.headers["Cache-Control"].schema.const, `${op.operationId}:${status}`).toBe("no-store");
    }
  }
  it("각 operation의 오류 집합·security 및 모든 응답의 no-store를 고정한다", () => {
    const statuses: Record<string, string[]> = {
      reportTradeOrderUnavailable: ["200", "400", "401", "403", "404", "409", "412", "422", "428", "429", "503"],
      replyTradeClaim: ["200", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      rejectTradeInvitation: ["204", "400", "401", "403", "404", "409", "410", "422", "429", "503"],
      acceptTradeInvitation: ["200", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      revokeTradeInvitation: ["204", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      uploadTradeFile: ["201", "400", "401", "403", "404", "409", "410", "412", "422", "428", "429", "503"],
      getTradeReply: ["200", "401", "403", "404", "409", "503"],
    };
    for (const op of operations) { checkOperation(op); expect(Object.keys(op.responses)).toEqual(statuses[op.operationId]); }
  });
  it("줄 판의 원천·제공 범위와 숨겨진 전이 및 CAS를 구조로 구분한다", () => {
    const schema = api.components.schemas.TradeOrderDetailLine;
    expect(schema.required).toContain("revision");
    expect(schema["x-revision-visibility"]).toEqual({ source: "trade_inbound_lines.origin_line_id -> po_lines.fulfillment_id -> fulfillment_runs.version", requiredLine: "valid_unended_line_of_same_order", visibleStates: ["발주전송됨", "공급사확인", "공급사불가", "출고중지요청", "출고중지됨", "송장수령", "송장오류"], otherwise: null, numberDoesNotGuaranteeReplyEligibility: true, implementationDependency: "T277-165" });
    expect(line["x-implementation-blockers"]).toEqual([{ task: "T277-165", condition: "storage_contract_alignment", effect: "opening_reply_path" }, { task: "T277-167", condition: "api_contract_alignment", effect: "opening_reply_path" }]);
    for (const op of [line, reply]) expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/ExpectedRevision" });
    expect(line["x-line-revision"]).toEqual({ source: "trade_inbound_lines.origin_line_id -> po_lines.fulfillment_id -> fulfillment_runs.version", expectedRevision: "TradeOrderDetailLine.revision", staleResponse: { status: 412, code: "VERSION_CONFLICT", currentRevision: "line_revision" }, incrementsOn: "same_line_fulfillment_state_transition", unaffectedBy: ["other_line_reply", "batch_state_only", "claim_progress", "amount_or_recipient", "inventory"], implementationDependency: "T277-165" });
    expect(line["x-trade-guards"].transferredOrDestroyedLine).toEqual({ status: 409, code: "INVALID_TRANSITION", omittedProblemFields: ["currentStateDomain", "currentState"], mutation: false, createReceipt: false });
    const row = { id: "line", productName: "상품", optionName: "옵션", quantity: 1, recipient: { state: "redacted" } };
    expect(valid("TradeOrderDetailLine", { ...row, revision: null })).toBe(true);
    expect(valid("TradeOrderDetailLine", { ...row, revision: 1 })).toBe(true);
    for (const revision of [-1, 1.5, "1", Number.MAX_SAFE_INTEGER + 1]) expect(valid("TradeOrderDetailLine", { ...row, revision })).toBe(false);
    expect(valid("TradeOrderDetailLine", row)).toBe(false);
  });
  it("현재 상태의 paired JSON 제약이 OpenAPI에서도 성립한다", () => {
    const problem = { type: "about:blank", title: "상태", status: 409, code: "INVALID_TRANSITION", traceId: "trace", retryable: false };
    expect(api.components.schemas.Problem.properties.currentStateDomain.enum).toEqual(problemSchema.shape.currentStateDomain.unwrap().options);
    expect(valid("Problem", problem)).toBe(true);
    expect(valid("Problem", { ...problem, currentState: "출고중지됨", currentStateDomain: "fulfillment" })).toBe(true);
    for (const value of [{ ...problem, currentState: "출고중지됨" }, { ...problem, currentStateDomain: "fulfillment" }, { ...problem, code: "TRADE_CONNECTION_REVOKED", currentState: "출고중지됨", currentStateDomain: "fulfillment" }, { ...problem, code: "NOT_FOUND", status: 404, currentState: "출고중지됨", currentStateDomain: "fulfillment" }]) expect(valid("Problem", value)).toBe(false);
  });
  it("초대 전이의 출발·도착과 전체 집합, 코드와 권한 가드를 고정한다", () => {
    const transition = (id: string, to: string) => ({ id, behavior: "BEH-LINK", from: "초대대기", to });
    const common = [transition("TRN-LINK-03", "초대대기"), transition("TRN-LINK-04", "초대잠김"), transition("TRN-LINK-08", "초대대기")];
    expect(accept["x-state-transitions"]).toEqual([transition("TRN-LINK-02", "연결됨"), ...common]);
    expect(reject["x-state-transitions"]).toEqual([transition("TRN-LINK-07", "초대거절됨"), ...common]);
    expect(revoke["x-state-transitions"]).toEqual([transition("TRN-LINK-06", "초대거둠"), transition("TRN-LINK-05", "초대만료")]);
    for (const op of [accept, reject]) expect(op["x-invitation-guards"]).toMatchObject({
      precedence: ["current_session", "token_lookup_and_invitation_lock", "idempotency_replay_or_conflict", "terminal_state", "deadline_after_lock", "self_invitation", "confirmation_code", "signup_and_owner", "decision_specific_guards", "mutation"],
      correctCodeSignupIncomplete: { status: 422, code: "SIGNUP_CONSENT_REQUIRED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
      successfulReplayAuthority: "original_receipt_seller_current_owner", failedReplayAuthority: "current_session", otherSellerOrLostAuthority: "terminal_invitation_response",
    });
    const decision = accept["x-invitation-guards"].correctCodeDecisionGuards;
    expect(decision).toEqual({
      businessNameMissing: { status: 422, code: "BUSINESS_NAME_REQUIRED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
      alreadyConnected: { status: 409, code: "TRADE_ALREADY_CONNECTED", transition: "TRN-LINK-08", mutation: false, failureCountChanged: false, createReceipt: false },
    });
    expect(reject["x-invitation-guards"].decisionSpecificGuards).toEqual({ businessNameRequired: false, alreadyConnectedAllowed: true, selfInvitationPolicy: "reject_before_code" });
    expect(reject["x-br-ids"]).toContain("BR-024");
    expect(reject["x-implementation-blockers"]).toEqual([{ task: "T277-165", condition: "invitation_storage_contract_alignment_and_original_failure_replay", effect: "opening_invitation_path" }, { task: "T277-144", condition: "invitation_storage_implementation_and_tests", effect: "opening_invitation_path" }]);
    for (const op of [accept, reject, revoke]) {
      expect(op["x-invitation-guards"]).toMatchObject({ terminalResponseExcludes: ["초대만료"], storedExpiredResponse: { state: "초대만료", status: 410, code: "LINK_EXPIRED", mutation: false, createReceipt: false } });
      expect(op["x-error-codes"]["410"]).toContain("LINK_EXPIRED");
      expect(op.responses["410"]).toBeDefined();
    }
    expect(revoke["x-invitation-guards"]).toMatchObject({ expiredResponse: { status: 410, code: "LINK_EXPIRED", transition: "TRN-LINK-05", commitExpiration: true }, differentOperationSameKey: "independent", differentInvitationSameOperationSameKey: { status: 409, code: "IDEMPOTENCY_KEY_REUSED" } });
  });
  it("회신 종류·결과와 공개 응답 속성 및 전이 분기의 전체 집합을 고정한다", () => {
    const schemas = api.components.schemas;
    expect(Object.keys(schemas.TradeClaim.properties).sort()).toEqual(["id", "connectionId", "orderId", "orderLineId", "kind", "replyState", "replyDueAt", "revision"].sort());
    expect(Object.keys(schemas.TradeReplyView.properties).sort()).toEqual(["replyId", "kind", "result", "reason", "detail", "tracking", "photos"].sort());
    expect(schemas.TradeClaimReply.oneOf.map((branch: { properties: { kind: { const: string }; result?: { const: string } } }) => [branch.properties.kind.const, branch.properties.result?.const ?? null])).toEqual([["stop", "stopped"], ["stop", "already_shipped"], ["arrival", null], ["inspection", "normal"], ["inspection", "abnormal"], ["exchange_unavailable", null]]);
    expect(schemas.TradeReplyView.properties.kind.enum).toEqual(["unavailable", "stop", "arrival", "inspection", "exchange_unavailable"]);
    expect(schemas.TradeReplyView.properties.result.enum).toEqual(["stopped", "already_shipped", "normal", "abnormal"]);
    expect(reply["x-reply-transition-cases"]).toEqual([
      { kind: "stop", result: "stopped", marketplaceCancellation: "pending", transitions: ["TRN-CAN-04", "TRN-ORD-14"] },
      { kind: "stop", result: "stopped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-21", "TRN-ORD-14", "TRN-ORD-28"] },
      { kind: "stop", result: "already_shipped", marketplaceCancellation: "pending", transitions: ["TRN-CAN-05", "TRN-ORD-15"] },
      { kind: "stop", result: "already_shipped", marketplaceCancellation: "completed", transitions: ["TRN-CAN-05", "TRN-ORD-15", "TRN-ORD-31"] },
      { kind: "arrival", transitions: ["TRN-RET-02"] }, { kind: "inspection", transitions: ["TRN-RET-03"] }, { kind: "exchange_unavailable", transitions: ["TRN-RET-08"] },
    ]);
    expect(reply["x-trade-guards"].requiredFulfillmentState).toEqual({ stop: "출고중지요청" });
    for (const [name, value] of [["TradeReplyView", { replyId: "r", kind: "approve", photos: [] }], ["TradeReplyView", { replyId: "r", kind: "stop", result: "approved", photos: [] }], ["TradeReplyView", { replyId: "r", kind: "arrival", photos: [], buyerName: "x" }], ["TradeClaim", { id: "c", connectionId: "l", orderId: "o", orderLineId: "i", kind: "cancel", replyState: "x", replyDueAt: null, revision: 0, refundAmount: 1 }], ["TradeClaim", { id: "c", connectionId: "l", orderId: "o", orderLineId: "i", kind: "cancel", replyState: "x", replyDueAt: null, revision: 0, marketplaceState: "x" }]] as const) expect(valid(name, value)).toBe(false);
  });
  it("오류·권한·모든 응답 no-store의 의도적 변이를 거부한다", () => {
    const changes: ((o: typeof line) => void)[] = [
      o => { o["x-error-codes"]["409"].pop(); }, o => { o.security = []; },
      o => { delete o.responses["200"].headers["Cache-Control"]; },
      o => { o.responses["400"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
      o => { o.responses["429"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
      o => { o.responses["503"] = { headers: { "Cache-Control": { schema: { const: "public" } } } }; },
    ];
    for (const change of changes) { const mutated = structuredClone(line); change(mutated); expect(() => checkOperation(mutated)).toThrow(); }
  });
});
