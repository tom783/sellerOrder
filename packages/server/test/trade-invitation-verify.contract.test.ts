import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, paths } from "../../../apps/web/app/_shell/trade-api.generated.ts";

// 명세 구조만 검증한다. DB 잠금과 HTTP 요청을 실행하는 인수 시험은 T277-144가 맡는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const doc = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/invitation", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (name: string, data: unknown) => ajv.validate(`https://sellerorder.invalid/invitation#/components/schemas/${name}`, data);
const path = "/trade-invitations/{invitationId}/verify" as const;
const operations = [api.paths[path].post, api.paths["/trade-invitations/{invitationId}/accept"].post, api.paths["/trade-invitations/{invitationId}/reject"].post];
const problem = { type: "about:blank", title: "초대", status: 409, code: "TRADE_INVITATION_SELF", traceId: "trace", retryable: false };

describe("T277-162 초대 확인 계약 구조", () => {
  it("확인 요청과 응답은 승인된 필드만 허용한다", () => {
    const request = { token: "token", confirmationCode: "012345" };
    expect(valid("TradeInvitationAccept", request)).toBe(true);
    for (const value of [{ ...request, sellerId: "seller" }, { token: "token" }, { ...request, confirmationCode: "12345" }, { ...request, confirmationCode: "abcdef" }]) expect(valid("TradeInvitationAccept", value)).toBe(false);
    const response: components["schemas"]["TradeInvitationVerified"] = { inviterBusinessName: "판매자" };
    expect(valid("TradeInvitationVerified", response)).toBe(true);
    for (const value of [{}, { inviterBusinessName: "" }, { inviterBusinessName: "가".repeat(101) }, { ...response, sellerId: "seller" }]) expect(valid("TradeInvitationVerified", value)).toBe(false);
    const typedPath: keyof paths = path;
    expect(typedPath).toBe(path);
    expect(operations[0].responses["200"].content["application/json"].schema.$ref).toBe("#/components/schemas/TradeInvitationVerified");
    expect(operations[0]["x-invitation-guards"].successfulVerification).toEqual({ mutation: false, createReceipt: false, result: "inviter_business_name", repeat: "reevaluate_current_state" });
    expect(operations[0]["x-error-codes"]).toEqual({ "401": ["UNAUTHENTICATED", "SIGNUP_SESSION_INVALID"], "403": ["CSRF_INVALID"], "404": ["NOT_FOUND"], "409": ["INVALID_TRANSITION", "IDEMPOTENCY_KEY_REUSED", "TRADE_INVITATION_SELF"], "410": ["LINK_EXPIRED"], "422": ["VALIDATION_FAILED"] });
    expect(operations[0]["x-state-transitions"]).toEqual([
      { id: "TRN-LINK-03", behavior: "BEH-LINK", from: "초대대기", to: "초대대기" },
      { id: "TRN-LINK-04", behavior: "BEH-LINK", from: "초대대기", to: "초대잠김" },
      { id: "TRN-LINK-08", behavior: "BEH-LINK", from: "초대대기", to: "초대대기" },
    ]);
  });
  it("세 operation의 자기 초대, 오답, 재생, 경합 및 구현 선행 조건을 고정한다", () => {
    for (const op of operations) {
      expect(op.security).toEqual([{ SellerSession: [], SellerCsrf: [] }, { SignupSession: [], SignupCsrf: [] }]);
      expect(op.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      expect(op["x-idempotency"]).toEqual({ required: true, scope: "authenticated_user + invitation + key", differentActionConflict: "IDEMPOTENCY_KEY_REUSED", codeComparedOnReplay: false, correctedCodeRequiresNewKey: true });
      expect(op.requestBody.content["application/json"].schema.$ref).toBe("#/components/schemas/TradeInvitationAccept");
      const g = op["x-invitation-guards"];
      expect(g.precedence.slice(0, 7)).toEqual(["current_session", "token_lookup_and_invitation_lock", "idempotency_replay_or_conflict", "terminal_state", "deadline_after_lock", "self_invitation", "confirmation_code"]);
      expect(g.selfInvitation).toEqual({ status: 409, code: "TRADE_INVITATION_SELF", codeCompared: false, ownerRequired: false, mutation: false, failureCountChanged: false, createReceipt: false, repeat: "reevaluate_current_state", omitted: ["confirmationCodeMatch", "remainingAttempts", "inviterName"] });
      expect(g.acceptanceCases).toEqual({ selfFiveWrongCodes: { initialAttempts: 0, attemptsAfter: 0, stateAfter: "초대대기", receiptCount: 0, response: "TRADE_INVITATION_SELF" }, otherSellerFiveWrongCodes: { initialAttempts: 0, attemptsAfter: 5, stateAfter: "초대잠김", receiptCount: 5, sharedAcrossOperations: true }, issuerTerminalOrExpired: { terminalBeforeSelf: true, expiredBeforeSelf: true }, signupVerify: { correctCode: "inviter_business_name", wrongCodeCounts: true } });
      expect(g.failureCounter).toEqual({ scope: "invitation", operations: ["verify", "accept", "reject"], threshold: 5, includeSignupSession: true, errorResultCommitted: true, receiptCreated: true });
      expect(g.failureReplay).toEqual({ remaining: "original_response", example: { first: 4, next_key: 3, first_key_replayed: 4 }, recalculateAfterLock: false, replayAfterTerminal: true });
      expect(g.concurrency).toEqual({ lock: "invitation_for_update", firstCommittedWins: true, losingRequestIncrements: false, selfFirstLeavesInvitationUnchanged: true });
      expect(g).toMatchObject({ tokenMustMatchPathInvitation: true, tokenOrPathMismatch: { status: 404, code: "NOT_FOUND", mutation: false, createReceipt: false }, signupSessionHasSeller: false, revokedByWithdrawalResponse: "same_as_revoked", terminalResponse: { status: 409, code: "INVALID_TRANSITION" }, storedExpiredResponse: { state: "초대만료", status: 410, code: "LINK_EXPIRED", mutation: false, createReceipt: false }, wrongCode: { status: 422, code: "VALIDATION_FAILED", commitFailureCount: true, remainingHeader: "X-Confirmation-Attempts-Remaining" }, fifthWrongCode: { status: 409, code: "INVALID_TRANSITION", commitFailureCount: true }, failedReplayAuthority: "current_session", replayComparesCode: false });
      expect(op["x-implementation-blockers"].map((item: { task: string }) => item.task)).toEqual(["T277-165", "T277-144"]);
      expect(op["x-error-codes"]["409"]).toContain("TRADE_INVITATION_SELF");
      expect(op["x-error-codes"]["422"]).toContain("VALIDATION_FAILED");
      expect(op.responses["422"].headers["X-Confirmation-Attempts-Remaining"].schema).toEqual({ type: "integer", minimum: 1, maximum: 4 });
      for (const [status, response] of Object.entries(op.responses) as [string, { $ref?: string; headers?: unknown }][]) {
        const resolved = response.$ref ? api.components.responses[response.$ref.split("/").at(-1)!] : response;
        expect(resolved.headers["Cache-Control"].schema.const, `${op.operationId}:${status}`).toBe("no-store");
      }
    }
    for (const op of operations.slice(1)) expect(op["x-invitation-guards"]).toMatchObject({ successfulReplayAuthority: "original_receipt_seller_current_owner", otherSellerOrLostAuthority: "terminal_invitation_response" });
    expect(operations[1]["x-invitation-guards"].correctCodeDecisionGuards.selfInvitation).toBeUndefined();
    expect(operations[2]["x-invitation-guards"].decisionSpecificGuards.selfInvitationPolicy).toBe("reject_before_code");
  });
  it("실패 응답에 이름이나 코드 확인 정보를 담지 않으며 문서는 현재 작업 트리를 읽는다", () => {
    expect(valid("TradeInvitationProblem", problem)).toBe(true);
    for (const extra of [{ inviterBusinessName: "판매자" }, { remainingAttempts: 4 }, { detail: "탈퇴" }, { confirmationCodeMatch: true }]) expect(valid("TradeInvitationProblem", { ...problem, ...extra })).toBe(false);
    for (const op of operations) {
      const response409 = api.components.responses[op.responses["409"].$ref.split("/").at(-1)!];
      expect(response409.content["application/problem+json"].schema.$ref).toBe("#/components/schemas/TradeInvitationProblem");
      expect(response409.headers["X-Confirmation-Attempts-Remaining"]).toBeUndefined();
      expect(op.responses["422"].content["application/problem+json"].schema.$ref).toBe("#/components/schemas/TradeInvitationProblem");
    }
    for (const text of ["/trade-invitations/{invitationId}/verify", "409 `TRADE_INVITATION_SELF`", "첫 키에서 남은 횟수 4", "다른 키에서 3", "최초 값 4", "T277-165", "T277-144", "구조 시험은 이 실행을 대신하지 않는다"]) expect(doc).toContain(text);
  });
});
