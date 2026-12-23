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
      expect(g.selfInvitation).toEqual({ status: 409, code: "TRADE_INVITATION_SELF", transition: "TRN-LINK-08", codeCompared: false, ownerRequired: false, mutation: false, failureCountChanged: false, createReceipt: false, repeat: "reevaluate_current_state", omitted: ["confirmationCodeMatch", "remainingAttempts", "inviterName"] });
      expect(g.acceptanceCases).toEqual({ selfFiveWrongCodes: { initialAttempts: 0, attemptsAfter: 0, stateAfter: "초대대기", receiptCount: 0, response: "TRADE_INVITATION_SELF" }, otherSellerFiveWrongCodes: { initialAttempts: 0, attemptsAfter: 5, stateAfter: "초대잠김", receiptCount: 5, sharedAcrossOperations: true }, issuerTerminalOrExpired: { terminalBeforeSelf: true, expiredBeforeSelf: true }, signupVerify: { correctCode: "inviter_business_name", wrongCodeCounts: true } });
      expect(g.failureCounter).toEqual({ scope: "invitation", operations: ["verify", "accept", "reject"], threshold: 5, includeSignupSession: true, errorResultCommitted: true, receiptCreated: true });
      expect(g.failureReplay).toEqual({ remaining: "original_response", example: { first: 4, next_key: 3, first_key_replayed: 4 }, recalculateAfterLock: false, replayAfterTerminal: true });
      expect(g.concurrency).toEqual({ lock: "invitation_for_update", firstCommittedWins: true, losingRequestIncrements: false, selfFirstLeavesInvitationUnchanged: true });
      expect(g).toMatchObject({ tokenMustMatchPathInvitation: true, tokenOrPathMismatch: { status: 404, code: "NOT_FOUND", mutation: false, createReceipt: false }, signupSessionHasSeller: false, revokedByWithdrawalResponse: "same_as_revoked", terminalResponse: { status: 409, code: "INVALID_TRANSITION", currentStateDomain: "trade_link_invite", currentState: ["연결됨", "초대거둠", "초대거절됨", "초대잠김"] }, storedExpiredResponse: { state: "초대만료", status: 410, code: "LINK_EXPIRED", mutation: false, createReceipt: false }, wrongCode: { status: 422, code: "VALIDATION_FAILED", commitFailureCount: true, remainingHeader: "X-Confirmation-Attempts-Remaining" }, fifthWrongCode: { status: 409, code: "INVALID_TRANSITION", currentState: "초대잠김", currentStateDomain: "trade_link_invite", commitFailureCount: true }, failedReplayAuthority: "current_session", replayComparesCode: false });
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
    expect(operations[1]["x-invitation-guards"].expiredResponse).toEqual({ status: 410, code: "LINK_EXPIRED" });
    expect(operations[1]["x-invitation-guards"].correctCodeDecisionGuards.selfInvitation).toBeUndefined();
    expect(operations[2]["x-invitation-guards"].decisionSpecificGuards.selfInvitationPolicy).toBe("reject_before_code");
  });
  it("실패 응답에 이름이나 코드 확인 정보를 담지 않으며 문서는 현재 작업 트리를 읽는다", () => {
    const locked: components["schemas"]["TradeInvitationProblem"] = { ...problem, code: "INVALID_TRANSITION", currentState: "초대잠김", currentStateDomain: "trade_link_invite" };
    expect(valid("TradeInvitationProblem", locked)).toBe(true);
    expect(valid("TradeInvitationProblem", { ...locked, currentState: "초대거둠" })).toBe(true);
    expect(valid("TradeInvitationProblem", { ...locked, currentState: undefined })).toBe(false);
    for (const code of ["TRADE_INVITATION_SELF", "IDEMPOTENCY_KEY_REUSED", "TRADE_ALREADY_CONNECTED"]) expect(valid("TradeInvitationProblem", { ...locked, code })).toBe(false);
    expect(valid("TradeInvitationProblem", problem)).toBe(true);
    expect(valid("TradeInvitationLookupProblem", { ...problem, status: 404, code: "NOT_FOUND" })).toBe(true);
    expect(valid("TradeInvitationLookupProblem", { ...problem, status: 410, code: "LINK_EXPIRED" })).toBe(true);
    expect(valid("TradeInvitationLookupProblem", { ...problem, status: 404, code: "NOT_FOUND", inviterBusinessName: "판매자" })).toBe(false);
    expect(valid("TradeInvitationLookupProblem", { ...problem, status: 404, code: "LINK_EXPIRED" })).toBe(false);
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

// 고정 원본과 10가지 변이를 각각 대조한다. 실제 서버 동작 시험이 아니다.
function protectVerify(spec: typeof api) {
  const op = spec.paths[path].post;
  expect(op.parameters).toEqual([{ name: "invitationId", in: "path", required: true, schema: { type: "string", minLength: 1, maxLength: 256 } }, { $ref: "#/components/parameters/IdempotencyKey" }]);
  expect(op["x-invitation-guards"].precedence).toEqual(["current_session", "token_lookup_and_invitation_lock", "idempotency_replay_or_conflict", "terminal_state", "deadline_after_lock", "self_invitation", "confirmation_code", "return_inviter_business_name"]);
  expect(op["x-invitation-guards"].deadlineCheckedAfterLock).toBe(true);
  expect(op["x-invitation-guards"].expiredResponse).toEqual({ status: 410, code: "LINK_EXPIRED" });
  expect(Object.keys(spec.components.schemas.TradeInvitationVerified.properties)).toEqual(["inviterBusinessName"]);
  const noStore = { "Cache-Control": { schema: { const: "no-store" } } };
  const problemRef = (schema: string) => ({ "application/problem+json": { schema: { $ref: `#/components/schemas/${schema}` } } });
  const expected: Record<string, { headers: unknown; content: unknown }> = {
    "200": { headers: noStore, content: { "application/json": { schema: { $ref: "#/components/schemas/TradeInvitationVerified" } } } },
    "400": { headers: noStore, content: problemRef("Problem") }, "401": { headers: noStore, content: problemRef("Problem") },
    "403": { headers: noStore, content: problemRef("Problem") }, "404": { headers: noStore, content: problemRef("TradeInvitationLookupProblem") },
    "409": { headers: noStore, content: problemRef("TradeInvitationProblem") }, "410": { headers: noStore, content: problemRef("TradeInvitationLookupProblem") },
    "422": { headers: { ...noStore, "X-Confirmation-Attempts-Remaining": { schema: { type: "integer", minimum: 1, maximum: 4 } } }, content: problemRef("TradeInvitationProblem") },
    "429": { headers: noStore, content: problemRef("Problem") }, "503": { headers: noStore, content: problemRef("Problem") },
  };
  expect(Object.keys(op.responses).sort()).toEqual(Object.keys(expected).sort());
  for (const status of Object.keys(expected)) {
    const raw = op.responses[status];
    const resolved = raw.$ref ? spec.components.responses[raw.$ref.split("/").at(-1)!] : raw;
    expect({ headers: resolved.headers, content: resolved.content }).toEqual(expected[status]);
  }
  expect(Object.fromEntries(Object.entries(op.responses).filter(([, r]) => (r as { $ref?: string }).$ref).map(([status, r]) => [status, (r as { $ref: string }).$ref]))).toEqual({
    "400": "#/components/responses/TradeDraftError400", "401": "#/components/responses/TradeDraftError401", "403": "#/components/responses/TradeDraftError403", "404": "#/components/responses/TradeInvitationError404", "409": "#/components/responses/TradeInvitationError409", "410": "#/components/responses/TradeInvitationError410", "429": "#/components/responses/TradeDraftError429", "503": "#/components/responses/TradeDraftError503",
  });
}

describe("확인 operation의 공개 경계 변이 방어", () => {
  it("현재 원본의 전체 공개 경계를 고정한다", () => protectVerify(api));
  const changes: [string, (copy: typeof api) => void][] = [
    ["성공에 inviterPhone 추가", c => { c.components.schemas.TradeInvitationVerified.properties.inviterPhone = { type: "string" }; }],
    ["422에 이름 헤더 추가", c => { c.paths[path].post.responses["422"].headers["X-Inviter-Name"] = { schema: { type: "string" } }; }],
    ["409에 자기 초대 헤더 추가", c => { c.components.responses.TradeInvitationError409.headers["X-Self"] = { schema: { type: "boolean" } }; }],
    ["404를 사업자명 스키마로 교체", c => { c.components.responses.TradeInvitationError404.content["application/problem+json"].schema.$ref = "#/components/schemas/TradeInvitationVerified"; }],
    ["쿼리 token 추가", c => { c.paths[path].post.parameters.push({ name: "token", in: "query" }); }],
    ["410 응답 제거", c => { delete c.paths[path].post.responses["410"]; }],
    ["429 응답 제거", c => { delete c.paths[path].post.responses["429"]; }],
    ["expiredResponse를 409로 변경", c => { c.paths[path].post["x-invitation-guards"].expiredResponse.status = 409; }],
    ["처리 순서 꼬리 변경", c => { c.paths[path].post["x-invitation-guards"].precedence[7] = "mutation"; }],
    ["잠금 뒤 기한 검사 비활성화", c => { c.paths[path].post["x-invitation-guards"].deadlineCheckedAfterLock = false; }],
  ];
  it.each(changes)("%s 변이를 감지한다", (_name, change) => {
    const copy = structuredClone(api);
    change(copy);
    expect(() => protectVerify(copy)).toThrow();
    protectVerify(api);
  });
});
