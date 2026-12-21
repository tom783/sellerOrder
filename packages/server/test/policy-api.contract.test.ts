import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// 계약 구조만 검사한다. 실제 권한·원자성·전달은 구현 후 통합 시험이 필요하다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const baseline = JSON.parse(readFileSync(new URL("./fixtures/policy-api-baseline.json", import.meta.url), "utf8"));
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const register = api.paths["/desktop-subscriptions"].post;
const remove = api.paths["/desktop-subscriptions/{subscriptionId}"].delete;
const session = api.paths["/sessions/{sessionId}/revoke"].post;
const boundaries = api["x-t277-105-policy-boundaries"];

describe("T277-105 정책 계약", () => {
  it("기존 PC 구독 wire와 새 기기 값을 보존하고 임의 대상은 받지 않는다", () => {
    expect(register.operationId).toBe("registerDesktopSubscription");
    expect(remove.operationId).toBe("removeDesktopSubscription");
    expect(register.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(remove.security).toEqual(register.security);
    for (const [value, expected] of [[register.responses, baseline.registrationResponses], [register.parameters, baseline.registrationParameters], [remove.responses, baseline.removalResponses], [remove.parameters, baseline.removalParameters]]) expect(digest(value)).toBe(expected);
    const schema = register.requestBody.content["application/json"].schema;
    const validate = new Ajv2020({ strict: false, formats: { uri: true } }).compile(schema);
    const input = { endpoint: "https://push.example/subscription", p256dh: "key", auth: "secret", deviceType: "pc" };
    expect(validate(input)).toBe(true);
    expect(validate({ ...input, deviceType: "mobile" })).toBe(true);
    expect(validate({ ...input, deviceType: "other" })).toBe(false);
    expect(validate({ ...input, sellerId: "other" })).toBe(false);
    expect(validate({ ...input, body: "arbitrary" })).toBe(false);
    expect(register.description).toContain("mobile은 DB 이관과 소비자 검증 전 개방하지 않는다");
    expect(remove.description).toContain("다른 사용자·판매자의 구독은 가린다");
  });
  it("현재 두 웹 생성물은 구독 operation을 포함하지 않으며 OpenAPI가 입력 원본이다", () => {
    const generator = readFileSync(new URL("../../../scripts/web-api-types.ts", import.meta.url), "utf8");
    expect(generator).not.toContain("/desktop-subscriptions");
    for (const file of ["api.generated.ts", "trade-api.generated.ts"]) {
      const generated = readFileSync(new URL(`../../../apps/web/app/_shell/${file}`, import.meta.url), "utf8");
      expect(generated).not.toContain("registerDesktopSubscription");
      expect(generated).not.toContain("removeDesktopSubscription");
    }
    expect(register.requestBody.content["application/json"].schema.properties.deviceType.enum).toEqual(["pc", "mobile"]);
  });
  it("자동 전환 보류와 기존 권한의 review 복귀를 구분한다", () => {
    const operation = api.paths["/suppliers/{supplierId}"].put;
    const mode = operation.requestBody.content["application/json"].schema.properties.mode;
    expect(mode.enum).toEqual(["review", "automatic"]);
    for (const text of [operation.description, operation["x-guard"], operation["x-technical-effect"]]) {
      expect(text).toContain("수동 automatic 입력으로 시스템 전환을 우회하지 않는다");
      expect(text).toContain("시스템 자동 전환을 실행하지 않는다");
      expect(text).toContain("기존 권한으로 허용된 review 복귀는 막지 않으며 승인 시 되돌림 시각·사용자·사건을 원자 기록한다");
      expect(text).toContain("새로운 복귀 권한을 확정하지 않는다");
      expect(text).toContain("과거 연결 근거를 승계하거나 근거 없는 자동 모드를 시스템 승인으로 해석하지 않는다");
      expect(text).toContain("비연결 기존 입력은 유지한다");
    }
    expect(mode.description).toContain("기존 권한으로 허용된 review 복귀는 막지 않으며");
    expect(mode.description).toContain("새로운 복귀 권한은 확정하지 않는다");
    expect(boundaries.conversion.updateSupplier).toContain("새로운 권한이나 공개 전이는 정하지 않는다");
    const document = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
    const row = document.split("\n").find(line => line.startsWith("| updateSupplier | X-Expected-Revision"));
    expect(row).toContain("기존 권한으로 허용된 review 복귀는 막지 않으며");
    expect(row).toContain("비연결 기존 입력은 유지한다");
  });
  it("수신 권한·개인정보·철회와 전달 상태를 명시하고 발송 operation을 열지 않는다", () => {
    expect(boundaries.push.authorization).toContain("수신자 판매자 대표 권한");
    expect(boundaries.push.authorization).toContain("활성 연결");
    expect(boundaries.push.delivery).toContain("수취인 개인정보와 증명 토큰을 넣지 않는다");
    expect(boundaries.push.lifecycle).toContain("전달 시도와 공급자 접수·실패·불명, 앱 읽음, 업무 해결");
    expect(boundaries.push.lifecycle).toContain("철회·무효 구독");
    expect(Object.keys(api.paths).filter(path => /push.*(send|deliver)|notification.*send/i.test(path))).toEqual([]);
  });
  it("송금 미정과 중복 완료·판 충돌을 개방 전 전제로 기록한다", () => {
    expect(boundaries.settlement.availability).toContain("공개 operation을 개방하지 않는다");
    expect(boundaries.settlement.obligations).toContain("기완료 행은 제외");
    expect(boundaries.settlement.obligations).toContain("동시 완료는 한 건만 성공");
    expect(boundaries.settlement.obligations).toContain("자기 판매자·공급처 범위와 현재 권한·예상 판");
    expect(boundaries.settlement.obligations).toContain("상품·옵션별 포함 행과 원화 금액·계좌 기준을 완료 transaction에서 원자 동결");
    expect(boundaries.settlement.obligations).toContain("미상 금액을 0 또는 빈 성공으로 바꾸지 않으며");
    expect(boundaries.settlement.db).toContain("T277-111 선행 제안");
    expect(boundaries.settlement.db).toContain("필드·타입·오류는 미확정이며 제공 중인 기능이 아니다");
    expect(boundaries.settlement.db).toContain("T277-112");
    expect(boundaries.settlement.privacy).toContain("일반 DTO·로그·오류에 포함하지 않는다");
  });
  it("전환 미정과 24시간 허용 범위 및 브라우저 창을 구분한다", () => {
    expect(boundaries.conversion.availability).toContain("시스템 전환을 실행하지 않는다");
    expect(boundaries.conversion.rule).toContain("2주 또는 무오류 20차수");
    expect(boundaries.unattended.scope).toContain("토스쇼핑 API 수집과 연결 공급사 시스템 발주·송장");
    expect(boundaries.unattended.scope).toContain("브라우저 방식만");
    for (const schema of ["ScheduleSettings", "ScheduleSettingsUpdate"]) expect(api.components.schemas[schema].properties.browserWindow.description).toContain("시작=끝은 422");
  });
  it("세션 회수는 설명 교정만 하며 기존 응답과 매개변수를 유지한다", () => {
    expect(session.operationId).toBe("revokeSellerSession");
    expect(digest(session.responses)).toBe(baseline.sessionResponses);
    expect(digest(session.parameters)).toBe(baseline.sessionParameters);
    expect(session.description).not.toContain("TRADE_CONNECTION_REVOKED");
    expect(session.description).toContain("대상 세션만 회수");
  });
});
