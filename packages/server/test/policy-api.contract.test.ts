import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { operations } from "../../../apps/web/app/_shell/policy-api.generated.ts";

// 명세·스키마 시험이며 실제 인가·경합·저장 및 기기 실증이 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const baseline = JSON.parse(readFileSync(new URL("./fixtures/policy-api-baseline.json", import.meta.url), "utf8"));
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const register = api.paths["/desktop-subscriptions"].post;
const remove = api.paths["/desktop-subscriptions/{subscriptionId}"].delete;
const session = api.paths["/sessions/{sessionId}/revoke"].post;
const boundaries = api["x-t277-105-policy-boundaries"];
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/policy", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = (schema: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/policy#/components/schemas/${schema}`, value);

describe("T277-105 BR-022·023 계약", () => {
  it("기존 PC 구독 wire와 모바일 생성 타입을 유지한다", () => {
    expect(register.operationId).toBe("registerDesktopSubscription");
    expect(remove.operationId).toBe("removeDesktopSubscription");
    expect(register.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    for (const [value, expected] of [[register.responses, baseline.registrationResponses], [register.parameters, baseline.registrationParameters], [remove.responses, baseline.removalResponses], [remove.parameters, baseline.removalParameters]]) expect(digest(value)).toBe(expected);
    const input: operations["registerDesktopSubscription"]["requestBody"]["content"]["application/json"] = { endpoint: "https://push.example/s", p256dh: "key", auth: "secret", deviceType: "mobile" };
    const check = ajv.compile(register.requestBody.content["application/json"].schema);
    expect(check(input)).toBe(true);
    expect(check({ ...input, deviceType: "pc" })).toBe(true);
    expect(check({ ...input, deviceType: "other" })).toBe(false);
    expect(check({ ...input, sellerId: "other" })).toBe(false);
    expect(register.description).toContain("mobile은 DB 이관과 소비자 검증 전 개방하지 않는다");
  });
  it("R185의 발송과 수신 범위를 지키고 임의 발송 경로를 열지 않는다", () => {
    expect(boundaries.push.authorization).toContain("수신자 판매자 대표 권한");
    expect(boundaries.push.authorization).toContain("활성 연결");
    expect(boundaries.push.delivery).toContain("수취인 개인정보와 증명 토큰을 넣지 않는다");
    expect(boundaries.push.lifecycle).toContain("OS 표시를 보장하지 않는다");
    expect(Object.keys(api.paths).filter(path => /push.*(send|deliver)|notification.*send/i.test(path))).toEqual([]);
  });
  it("BR-022는 두 자격 경로와 미해결 오류 및 수동 모드를 구별한다", () => {
    expect(boundaries.conversion.rule).toContain("14일 경과와 최소 무오류 1차수 완료 또는 누적 무오류 20차수");
    expect(boundaries.conversion.rule).toContain("직전 오류가 미해소면 보류하고 종전 무오류 누적은 보존한다");
    expect(boundaries.conversion.rule).toContain("재연결에 이전 자격과 누적을 승계하지 않는다");
    expect(boundaries.conversion.rule).toContain("legacy automatic이라도 시스템 발송하지 않는다");
    const op = api.paths["/suppliers/{supplierId}"].put;
    const mode = op.requestBody.content["application/json"].schema.properties.mode;
    expect(mode.enum).toEqual(["review", "automatic"]);
    for (const text of [op.description, op["x-guard"], op["x-technical-effect"]]) {
      expect(text).toContain("수동 review는 언제나 허용");
      expect(text).toContain("자격 있는 활성 연결에서만 수동 automatic");
      expect(text).toContain("회수 후 현재 권한 없는 새 효과는 금지");
    }
    const history = api.paths["/suppliers/{supplierId}/auto-send-history"].get;
    expect(history.security).toEqual([{ SellerSession: [] }]);
    expect(history.description).toContain("거래 상대에게 자료를 제공하지 않는다");
  });
  it("R188 전환 근거 거부만 409 비재시도로 정의하고 일반 DB 오류와 구분한다", () => {
    const op = api.paths["/suppliers/{supplierId}"].put;
    const guard = op["x-auto-mode-guard"];
    expect(guard.condition).toContain("활성 연결 카드에서 mode=automatic 쓰기에 전환 근거가 없어");
    expect(guard.condition).toContain("해당 커밋 가드가 거부한 경우만");
    expect(guard.error).toEqual({ status: 409, code: "INVALID_TRANSITION", retryable: false });
    expect(guard.order).toContain("현재 권한 검증 후 기존 멱등 재생");
    expect(guard.effect).toContain("카드 필드·전환 행·사건·성공 receipt를 남기지 않는다");
    expect(guard.exclusion).toContain("일반 DB 오류나 임의 제약 오류에 적용하지 않는다");
    expect(guard.exclusion).toContain("DB 담당 확인 전 미정");
    expect(guard.dependency).toContain("owner_reenabled");
    const problem = { type: "about:blank", title: "전환 불가", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false };
    expect(validate("AutoModeGuardProblem", problem)).toBe(true);
    expect(validate("AutoModeGuardProblem", { ...problem, retryable: true })).toBe(false);
    expect(validate("AutoModeGuardProblem", { ...problem, code: "IDEMPOTENCY_KEY_REUSED" })).toBe(false);
    expect(validate("Problem", { ...problem, retryable: true })).toBe(true);
  });
  it("R188 미결 저장 근거에서 평가와 송금 완료를 개방하지 않는다", () => {
    expect(boundaries.conversion.availability).toContain("오류 해소 사건·오류와 완료 상태의 저장 대응·14일 단위");
    expect(boundaries.conversion.availability).toContain("평가 행 생성과 시스템 전환을 열지 않는다");
    expect(boundaries.settlement.availability).toContain("모든 후보는 금액 미상");
    expect(boundaries.settlement.availability).toContain("현재 공급가·근거 없는 과거 공급가로 채우지 않고 실제 완료를 만들지 않는다");
    expect(boundaries.settlement.db).toContain("조정 행의 완료 묶음 포함 방식과 완료 취소 시 처리도 미정");
    expect(api.components.schemas.PayoutCompletionInput.properties.adjustmentIds).toBeUndefined();
    expect(api.components.schemas.PayoutCompletionInput.description).toContain("조정 행의 포함 방식은 미정");
  });
  it("송금 경로는 대표 인증과 쓰기 CSRF를 요구하며 구현 전 비개방이다", () => {
    const paths = Object.entries(api.paths).filter(([path]) => /\/payout-/.test(path));
    expect(paths).toHaveLength(6);
    for (const [, methods] of paths) for (const [method, value] of Object.entries(methods as Record<string, { security: unknown; "x-contract-availability": string }>)) {
      expect(value.security).toEqual(method === "get" ? [{ SellerSession: [] }] : [{ SellerSession: [], SellerCsrf: [] }]);
      expect(value["x-contract-availability"]).toContain("비개방");
    }
    const reveal = api.paths["/suppliers/{supplierId}/payout-account/reveal"].post;
    expect(reveal.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(reveal.description).toContain("시각·행위자·대상 거래처만 감사");
  });
  it("계좌 일반 응답은 번호·예금주 원문을 거절한다", () => {
    const account = { bankName: "은행", lastFour: "1234", revision: 1 };
    expect(validate("PayoutAccountView", { account })).toBe(true);
    expect(validate("PayoutAccountView", { account: { ...account, accountNumber: "1234" } })).toBe(false);
    expect(validate("PayoutAccountView", { account: { ...account, holderName: "이름" } })).toBe(false);
    expect(validate("PayoutAccountView", { account: { ...account, lastFour: "123" } })).toBe(false);
    expect(validate("PayoutAccountSecret", { bankName: "은행", accountNumber: "123", holderName: "이름" })).toBe(true);
  });
  it("미상 줄·확인된 합계와 완료 금액의 0 이하를 구분한다", () => {
    const line = { lineId: "line", productId: "product", optionId: "option", amountKrw: null };
    expect(validate("PayoutLine", line)).toBe(true);
    expect(validate("PayoutSummary", { revision: 1, knownTotalKrw: 0, unknownLineCount: 1, lines: [line], adjustments: [] })).toBe(true);
    const input = { lineIds: ["line"], expectedTotalKrw: 1, expectedAccountRevision: 1 };
    expect(validate("PayoutCompletionInput", { ...input, adjustmentIds: [] })).toBe(false);
    expect(validate("PayoutCompletionInput", input)).toBe(true);
    expect(validate("PayoutCompletionInput", { ...input, expectedTotalKrw: 0 })).toBe(false);
    expect(validate("PayoutCompletionInput", { ...input, expectedTotalKrw: -1 })).toBe(false);
    expect(validate("PayoutCompletionInput", { ...input, lineIds: ["line", "line"] })).toBe(false);
    const completion = { id: "c", revision: 1, state: "completed", totalKrw: 1, account: { bankName: "은행", lastFour: "1234", revision: 1 }, lines: [line], adjustments: [], completedAt: "2026-12-21T00:00:00Z", voidedAt: null, voidReason: null };
    expect(validate("PayoutCompletion", completion)).toBe(false);
    expect(validate("PayoutCompletion", { ...completion, lines: [{ ...line, amountKrw: 1 }] })).toBe(true);
  });
  it("상품 미연결과 금액 미상을 숨기지 않고 완료는 금액만 검사한다", () => {
    const unknownUnlinked = { lineId: "opaque-1", productId: null, optionId: null, amountKrw: null };
    const unknownLinked = { lineId: "opaque-2", productId: "product", optionId: "option", amountKrw: null };
    expect(validate("PayoutLine", unknownUnlinked)).toBe(true);
    expect(validate("PayoutLine", unknownLinked)).toBe(true);
    expect(validate("PayoutLine", { ...unknownUnlinked, lineId: "" })).toBe(false);
    expect(validate("PayoutLine", { lineId: "opaque-1", optionId: null, amountKrw: null })).toBe(false);
    expect(validate("PayoutLine", { lineId: "opaque-1", productId: null, amountKrw: null })).toBe(false);
    expect(validate("PayoutSummary", { revision: 1, knownTotalKrw: 0, unknownLineCount: 2, lines: [unknownUnlinked, unknownLinked], adjustments: [] })).toBe(true);
    const completion = { id: "c", revision: 1, state: "completed", totalKrw: 1, account: { bankName: "은행", lastFour: "1234", revision: 1 }, lines: [unknownUnlinked], adjustments: [], completedAt: "2026-12-21T00:00:00Z", voidedAt: null, voidReason: null };
    expect(validate("PayoutCompletion", completion)).toBe(false);
    expect(validate("PayoutCompletion", { ...completion, lines: [{ ...unknownUnlinked, amountKrw: 1 }] })).toBe(true);
  });
  it("음수 조정·완료 취소 사유와 voided 시각을 구분한다", () => {
    const adjustment = { id: "a", amountKrw: -10, orderId: "o", claimId: "c" };
    expect(validate("PayoutAdjustment", adjustment)).toBe(true);
    expect(validate("PayoutAdjustment", { ...adjustment, amountKrw: 0 })).toBe(false);
    expect(validate("PayoutAdjustment", { ...adjustment, claimId: undefined })).toBe(false);
    expect(validate("PayoutVoidInput", { reason: "잘못 표시" })).toBe(true);
    expect(validate("PayoutVoidInput", { reason: "   " })).toBe(false);
    const completion = { id: "c", revision: 1, state: "voided", totalKrw: 1, account: { bankName: "은행", lastFour: "1234", revision: 1 }, lines: [{ lineId: "l", productId: "p", optionId: "o", amountKrw: 1 }], adjustments: [], completedAt: "2026-12-21T00:00:00Z", voidedAt: "2026-12-21T01:00:00Z", voidReason: "실수" };
    expect(validate("PayoutCompletion", completion)).toBe(true);
    expect(validate("PayoutCompletion", { ...completion, voidedAt: null })).toBe(false);
    expect(validate("PayoutCompletion", { ...completion, voidReason: null })).toBe(false);
    expect(boundaries.settlement.db).toContain("void 이후 재집계");
    expect(boundaries.settlement.db).toContain("T277-111");
  });
  it("24시간 업무 창과 기존 세션 회수 wire를 보존한다", () => {
    expect(boundaries.unattended.scope).toContain("토스쇼핑 API 수집과 연결 공급사 시스템 발주·송장");
    expect(boundaries.unattended.scope).toContain("브라우저 방식만");
    for (const name of ["ScheduleSettings", "ScheduleSettingsUpdate"]) expect(api.components.schemas[name].properties.browserWindow.description).toContain("시작=끝은 422");
    expect(digest(session.responses)).toBe(baseline.sessionResponses);
    expect(digest(session.parameters)).toBe(baseline.sessionParameters);
    expect(session.description).not.toContain("TRADE_CONNECTION_REVOKED");
  });
});
