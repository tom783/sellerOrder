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
  it("기존 PC 구독 wire만 허용하고 모바일은 현재 요청에서 제외한다", () => {
    expect(register.operationId).toBe("registerDesktopSubscription");
    expect(remove.operationId).toBe("removeDesktopSubscription");
    expect(register.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    for (const [value, expected] of [[register.responses, baseline.registrationResponses], [register.parameters, baseline.registrationParameters], [remove.responses, baseline.removalResponses], [remove.parameters, baseline.removalParameters]]) expect(digest(value)).toBe(expected);
    const input: operations["registerDesktopSubscription"]["requestBody"]["content"]["application/json"] = { endpoint: "https://push.example/s", p256dh: "key", auth: "secret", deviceType: "pc" };
    const check = ajv.compile(register.requestBody.content["application/json"].schema);
    expect(check(input)).toBe(true);
    expect(check({ ...input, deviceType: "mobile" })).toBe(false);
    expect(check({ ...input, deviceType: "other" })).toBe(false);
    expect(check({ ...input, sellerId: "other" })).toBe(false);
    expect(register.description).toContain("현재 요청은 deviceType=pc만 허용한다");
    for (const text of [register.description, register["x-guard"], register["x-technical-effect"]]) expect(text).toContain("mobile은 DB 이관과 소비자 검증 뒤 별도 PR에서 공개한다");
    expect(register.requestBody.content["application/json"].schema.properties.deviceType.const).toBe("pc");
    // @ts-expect-error 현재 생성 타입에는 모바일 입력이 없다.
    const mobile: typeof input.deviceType = "mobile";
    expect(check({ ...input, deviceType: mobile })).toBe(false);
  });
  it("R185의 발송과 수신 범위를 지키고 임의 발송 경로를 열지 않는다", () => {
    expect(boundaries.push.authorization).toContain("수신자 판매자 대표 권한");
    expect(boundaries.push.authorization).toContain("활성 연결");
    expect(boundaries.push.delivery).toContain("수취인 개인정보와 증명 토큰을 넣지 않는다");
    expect(boundaries.push.lifecycle).toContain("OS 표시를 보장하지 않는다");
    expect(Object.keys(api.paths).filter(path => /push.*(send|deliver)|notification.*send/i.test(path))).toEqual([]);
  });
  it("BR-022는 두 자격 경로와 미해결 오류 및 수동 모드를 구별한다", () => {
    expect(boundaries.conversion.rule).toContain("14 × 24시간과 무오류 확인완료 최소 1차수 또는 누적 무오류 20차수");
    expect(boundaries.conversion.rule).toContain("미해소 오류 차수는 전체 0건이어야 한다");
    expect(boundaries.conversion.rule).toContain("무오류에 가산하지 않고 기존 누적은 보존한다");
    expect(boundaries.conversion.rule).toContain("별도 타이머 없이 확인완료 또는 다음 차수 생성·평가");
    expect(boundaries.conversion.rule).toContain("기본 120분 확인 기한 내 무응답");
    expect(boundaries.conversion.rule).toContain("재전송 후 확인완료 또는 해당 차수 열린 예외 0건이면 해소");
    const event = { occurredAt: "2026-12-21T00:00:00Z", actor: "owner", mode: "automatic", cause: "owner_reenabled", basis: null, cleanBatchCount: 1 };
    expect(validate("AutoSendEvent", event)).toBe(true);
    expect(validate("AutoSendEvent", { ...event, basis: "owner_reenabled" })).toBe(false);
    expect(validate("AutoSendEvent", { ...event, basis: "period" })).toBe(false);
    expect(validate("AutoSendEvent", { ...event, cleanBatchCount: null })).toBe(false);
    const accepted = { ...event, actor: "trade_counterparty", mode: "review", cause: "link_accepted", basis: null, cleanBatchCount: null };
    expect(validate("AutoSendEvent", accepted)).toBe(true);
    expect(validate("AutoSendEvent", { ...accepted, cleanBatchCount: 1 })).toBe(false);
    expect(validate("AutoSendEvent", { ...accepted, counterpartyUserId: "secret" })).toBe(false);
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
  it("과거 미해소 오류도 보류하며 해소된 오류를 무오류로 세지 않는다", () => {
    // 정책 사례의 독립 모형이며 서버나 DB 실행 시험이 아니다.
    const eligible = (outcomes: Array<"clean" | "resolved" | "unresolved">) =>
      outcomes.filter(value => value === "clean").length >= 20 && !outcomes.includes("unresolved");
    expect(boundaries.conversion.rule).toContain("미해소 오류 차수는 전체 0건이어야 한다");
    expect(boundaries.conversion.rule).toContain("무오류에 가산하지 않고 기존 누적은 보존한다");
    expect(eligible(["unresolved", ...Array<"clean">(20).fill("clean"), "resolved"])).toBe(false);
    expect(eligible([...Array<"clean">(19).fill("clean"), "resolved"])).toBe(false);
    expect(eligible([...Array<"clean">(20).fill("clean"), "resolved"])).toBe(true);
  });
  it("336시간 경로는 경계와 무오류 1차수를 함께 요구한다", () => {
    // 기간 경로만 모델링하며 20차수 경로와 실제 서버 실행은 포함하지 않는다.
    const periodEligible = (elapsedMs: number, cleanBatches: number) => elapsedMs >= 336 * 60 * 60 * 1000 && cleanBatches >= 1;
    const boundary = 336 * 60 * 60 * 1000;
    expect(periodEligible(boundary - 1, 1)).toBe(false);
    expect(periodEligible(boundary, 0)).toBe(false);
    expect(periodEligible(boundary, 1)).toBe(true);
  });
  it("사건별 재생과 수량·금액 상한을 각각 구별한다", () => {
    // 계약 사례: 서버 사건 ID는 외부 DTO가 아닌 내부 원인 구분 근거다.
    const policy = boundaries.settlement.adjustmentIdentity;
    expect(policy.noClaimKey).toContain("서로 다른 확정 사건은 구별한다");
    expect(policy.claimKey).toContain("claimId 또는 claimLineId");
    expect(policy.quantityLimit).toContain("원 확정 수량을 초과하면 거부");
    expect(policy.amountLimit).toContain("원 완료 고정 금액을 초과하면 거부");
    expect(policy.status).toContain("원천 T277-114 확정 전 클레임 없는 경로를 닫는다");
    expect(policy.status).toContain("클레임 경로의 DB 설계도 실제 구현 검증 전 개방하지 않는다");
    const causeKey = (event: string) => JSON.stringify(["line", "reversal", event]);
    expect(causeKey("event-a")).toBe(causeKey("event-a"));
    expect(causeKey("event-a")).not.toBe(causeKey("event-b"));
    const withinCaps = (quantity: number, amount: number) => quantity <= 5 && amount <= 100;
    expect(withinCaps(6, 100)).toBe(false);
    expect(withinCaps(5, 101)).toBe(false);
    expect(withinCaps(5, 100)).toBe(true);
  });
  it("확정 성공 뒤 조정 상한 실패는 별도 예외이며 확정 성공을 보존한다", () => {
    // 문서와 계약 사례 확인이며 실제 서버·DB transaction 실행이 아니다.
    const after = boundaries.settlement.adjustmentAfterConfirmation;
    expect(after.confirmation).toContain("업무 결과와 판을 먼저 하나의 transaction으로 원자 커밋하고 그 성공을 반환한다");
    expect(after.processing).toContain("확정 커밋 뒤 별도 단계의 별도 transaction에서만 생성한다");
    expect(after.guard).toContain("payout_adjustment_cumulative_cap");
    expect(after.guard).toContain("조정 transaction만 실패하고 조정 행을 만들지 않으며 판매자 예외를 기록한다");
    expect(after.isolation).toContain("확정의 응답·판·기록과 조정 행이 없던 사실을 보존한다");
    expect(after.isolation).toContain("확정 API의 응답이나 재시도 신호에 매핑하지 않고 확정을 취소하거나 다시 실행하지 않는다");
    expect(after.scenario).toContain("확정 성공 응답·판·기록을 유지하고 조정 행 없이 판매자 예외를 기록하며 확정 재시도는 발생하지 않는다");
    expect(after.evidence).toContain("조정 함수를 호출한 transaction의 rollback");
    expect(after.evidence).toContain("호출 transaction 처리를 미정");
    const sync = api.paths["/claims/{claimId}/sync"].post;
    expect(sync["x-confirmation-boundary"]).toContain("202는 조회 요청 접수이며 취소·반품 확정 성공이 아니다");
    expect(sync["x-confirmation-boundary"]).toContain("실패를 확정 응답·재시도 신호로 바꾸지 않는다");
  });
  it("R188 전환 근거 거부만 409 비재시도로 정의하고 일반 DB 오류와 구분한다", () => {
    const op = api.paths["/suppliers/{supplierId}"].put;
    const guard = op["x-auto-mode-guard"];
    expect(guard.condition).toContain("활성 연결 카드에서 mode=automatic 쓰기에 전환 근거가 없어");
    expect(guard.condition).toContain("해당 커밋 가드가 거부한 경우만");
    expect(guard.error).toEqual({ status: 409, code: "INVALID_TRANSITION", retryable: false });
    expect(guard.order).toContain("현재 권한 검증 후 기존 멱등 재생");
    expect(guard.effect).toContain("카드 필드·전환 행·사건·성공 receipt를 남기지 않는다");
    expect(guard.diagnostic).toEqual({ code: "23514", constraint: "supplier_send_mode_automatic_basis", table: "suppliers", schema: "public" });
    expect(guard.mapping).toContain("실제 updateSupplier automatic 변경 요청");
    expect(guard.exclusion).toContain("supplier_send_mode_open_conversion·다른 23514·일반 DB 오류");
    expect(guard.exclusion).toContain("실제 런타임 검증과 DB 등급 2 확인 전");
    expect(guard.exclusion).toContain("MESSAGE·DETAIL·HINT");
    expect(guard.dependency).toContain("owner_reenabled");
    const problem = { type: "about:blank", title: "전환 불가", status: 409, code: "INVALID_TRANSITION", traceId: "t", retryable: false };
    expect(op.responses["409"]["$ref"]).toBe("#/components/responses/Error409");
    expect(validate("Problem", problem)).toBe(true);
    expect(validate("Problem", { ...problem, retryable: true })).toBe(true);
    expect(guard.error.retryable).toBe(false);
  });
  it("새 승인 정책과 저장 검증 전의 개방 차단을 구별한다", () => {
    expect(boundaries.conversion.availability).toContain("등급 2 개방 조건·실제 구현 검증 전 평가와 시스템 자동 전환은 닫는다");
    expect(boundaries.conversion.availability).toContain("미해소 오류 차수 전체 0건과 다르다");
    expect(boundaries.settlement.availability).toContain("정책상 미상 줄은 null");
    expect(boundaries.settlement.availability).toContain("영구 미상으로 확정하지 않는다");
    expect(boundaries.settlement.obligations).toContain("미완료 null만 명시 보완");
    expect(boundaries.settlement.obligations).toContain("자기 보유 재고 직접 출고는 제외");
    expect(boundaries.settlement.obligations).toContain("연결 합의 공급가 우선");
    expect(boundaries.settlement.obligations).toContain("미가입도 옵션 공급가");
    expect(boundaries.settlement.obligations).toContain("이미 고정된 숫자는 소급 변경하지 않는다");
    expect(boundaries.settlement.adjustments).toContain("미완료 묶음에 자동 포함");
    expect(boundaries.settlement.adjustments).toContain("같은 transaction에서 미완료 후보로 되돌린다");
    expect(boundaries.settlement.adjustments).toContain("판매자는 음수 조정만 제외할 수 없고");
    expect(boundaries.settlement.adjustments).toContain("반품비 등 비정형 산식을 추가하지 않는다");
    expect(api.components.schemas.PayoutCompletionInput.required).toContain("adjustmentIds");
    expect(api.components.schemas.PayoutCompletionInput.description).toContain("사용자가 선택적으로 제외할 수 없다");
    expect(api.components.schemas.PayoutSummary.properties.knownTotalKrw.description).toContain("음수 조정 합계");
    expect(api.components.schemas.PayoutLine.properties.lineId.description).toContain("재집계해도 동일");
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
    expect(reveal.description).toContain("감사 기록이 확정되지 않으면 원문을 반환하지 않는다");
  });
  it("송금 완료와 취소의 오류·재시도 계약은 구체 사례를 확인한 뒤 공개한다", () => {
    const precondition = boundaries.settlement.errorContractPrerequisite;
    for (const part of ["오류 코드·재시도 여부·시험", "미상 금액 포함", "합계 0 이하", "조정 집합 불일치", "판·계좌 판 불일치", "이미 void", "대표 아님", "미상 줄 제외 재선택", "새로 조회 후 판 재확인", "승인 전 오류 값은 정하지 않는다"]) expect(precondition).toContain(part);
    const complete = api.paths["/suppliers/{supplierId}/payout-completions"].post;
    const voidOp = api.paths["/suppliers/{supplierId}/payout-completions/{completionId}/void"].post;
    for (const op of [complete, voidOp]) expect(op["x-contract-availability"]).toContain(precondition);
    const read = api.paths["/suppliers/{supplierId}/payout-completions/{completionId}"].get;
    for (const status of ["409", "412", "428"]) expect(read.responses).not.toHaveProperty(status);
  });
  it("계좌 일반 응답은 번호·예금주 원문을 거절한다", () => {
    const account = { bankName: "은행", lastFour: "1234", revision: 1 };
    expect(validate("PayoutAccountView", { account })).toBe(true);
    expect(validate("PayoutAccountView", { account: { ...account, accountNumber: "1234" } })).toBe(false);
    expect(validate("PayoutAccountView", { account: { ...account, holderName: "이름" } })).toBe(false);
    expect(validate("PayoutAccountView", { account: { ...account, lastFour: "123" } })).toBe(false);
    expect(validate("PayoutAccountSecret", { bankName: "은행", accountNumber: "123", holderName: "이름" })).toBe(true);
    expect(validate("PayoutAccountSecret", { bankName: "", accountNumber: "123", holderName: "이름" })).toBe(false);
    expect(validate("PayoutAccountInput", { bankName: "은행", accountNumber: "123", holderName: "이름", counterpartyAccountId: "other" })).toBe(false);
  });
  it("미상 줄·확인된 합계와 완료 금액의 0 이하를 구분한다", () => {
    const line = { lineId: "line", productId: "product", optionId: "option", amountKrw: null };
    expect(validate("PayoutLine", line)).toBe(true);
    expect(validate("PayoutSummary", { revision: 1, knownTotalKrw: 0, unknownLineCount: 1, lines: [line], adjustments: [] })).toBe(true);
    expect(api.components.schemas.PayoutSummary.properties.knownTotalKrw.description).toContain("음수 조정 합계");
    const input = { lineIds: ["line"], adjustmentIds: ["adjustment"], expectedTotalKrw: 1, expectedAccountRevision: 1 };
    expect(validate("PayoutCompletionInput", { lineIds: ["line"], expectedTotalKrw: 1, expectedAccountRevision: 1 })).toBe(false);
    expect(validate("PayoutCompletionInput", { ...input, adjustmentIds: ["adjustment", "adjustment"] })).toBe(false);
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
    const adjustment = { id: "a", amountKrw: -10, orderId: "o", claimId: "c", sourceLineRef: "line", sourceOrderItemId: "item", sourceCompletionId: "completion" };
    expect(validate("PayoutAdjustment", adjustment)).toBe(true);
    expect(validate("PayoutAdjustment", { ...adjustment, amountKrw: 0 })).toBe(false);
    expect(validate("PayoutAdjustment", { ...adjustment, claimId: null })).toBe(true);
    expect(validate("PayoutAdjustment", { ...adjustment, claimId: undefined })).toBe(false);
    for (const key of ["sourceLineRef", "sourceOrderItemId", "sourceCompletionId"]) expect(validate("PayoutAdjustment", { ...adjustment, [key]: undefined })).toBe(false);
    expect(validate("PayoutAdjustment", { ...adjustment, serverEventId: "private" })).toBe(false);
    expect(validate("PayoutVoidInput", { reason: "잘못 표시" })).toBe(true);
    expect(validate("PayoutVoidInput", { reason: "   " })).toBe(false);
    const completion = { id: "c", revision: 1, state: "voided", totalKrw: 1, account: { bankName: "은행", lastFour: "1234", revision: 1 }, lines: [{ lineId: "l", productId: "p", optionId: "o", amountKrw: 1 }], adjustments: [], completedAt: "2026-12-21T00:00:00Z", voidedAt: "2026-12-21T01:00:00Z", voidReason: "실수" };
    expect(validate("PayoutCompletion", completion)).toBe(true);
    expect(validate("PayoutCompletion", { ...completion, voidedAt: null })).toBe(false);
    expect(validate("PayoutCompletion", { ...completion, voidReason: null })).toBe(false);
    expect(boundaries.settlement.db).toContain("void 재집계");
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
