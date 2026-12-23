import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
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
      invalidState: { status: 409, code: "INVALID_TRANSITION", currentStateHeader: "X-Current-State" } });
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
      { kind: "exchange_unavailable", reason: "  " }, { kind: "arrival", quantity: 1 },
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
    expect(reply["x-implementation-blockers"]).toContainEqual({ task: "T277-163", condition: "marketplace_cancellation_completed_without_timestamp", effect: "fulfillment_stop_storage" });
  });
  it("사진 정리된 신규 입력은 거부하고 기존 회신은 파일 부재를 표현한다", () => {
    expect(upload["x-claim-photo-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "published_claim_and_line", claimState: "검수대기", owner: "buyer", beforeMutation: true,
      removedFileOnReplay: { status: 410, code: "FILE_EXPIRED" }, replayChecks: ["session", "owner", "connection", "target", "file_validity"] });
    expect(reply["x-trade-guards"]).toMatchObject({ removedFileOnNewRequest: { status: 410, code: "FILE_EXPIRED", beforeMutation: true, createReceipt: false }, removedFileReplay: "preserve_reply_show_unavailable", replayChecks: ["session", "owner", "connection", "target", "file_validity"] });
    expect(reply["x-error-codes"]["410"]).toContain("FILE_EXPIRED");
    expect(valid("TradeReplyReceipt", { replyId: "reply" })).toBe(true);
    expect(valid("TradeReplyReceipt", { replyId: "reply", fileId: "old" })).toBe(false);
    const result = { replyId: "reply", kind: "inspection", result: "abnormal", photos: [{ state: "unavailable" }] };
    expect(valid("TradeReplyView", result)).toBe(true);
    expect(valid("TradeReplyView", { ...result, photos: [{ state: "unavailable", fileId: "old" }] })).toBe(false);
    expect(valid("TradeReplyView", { ...result, photos: [{ state: "available", fileId: "photo" }] })).toBe(true);
    expect(view["x-trade-guards"]).toMatchObject({ actor: "supplier_owner", connection: "active", target: "own_reply", fileChecks: ["ownership", "attachment", "redaction", "retention"] });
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
      expect(op.responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/TradeReplyReceipt");
    }
    expect(api.components.responses.TradeDraftError409.headers["X-Current-State"].schema.type).toBe("string");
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
        fifthWrongCode: { status: 409, code: "INVALID_TRANSITION", commitFailureCount: true } });
      expect(op.responses["422"].headers["X-Confirmation-Attempts-Remaining"].schema).toMatchObject({ type: "integer", minimum: 1, maximum: 4 });
    }
    expect(reject["x-invitation-guards"]).toMatchObject({ terminalResponse: { status: 409, code: "INVALID_TRANSITION" }, expiredResponse: { status: 410, code: "LINK_EXPIRED" } });
    expect(revoke["x-invitation-guards"]).toMatchObject({ eligibleState: "초대대기", beforeMutation: true, deadlineCheckedAfterLock: true });
    expect(revoke["x-idempotency"]).toMatchObject({ scope: "authenticated_user + invitation + key", differentActionConflict: "IDEMPOTENCY_KEY_REUSED" });
  });
});
