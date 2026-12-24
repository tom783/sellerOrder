import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Ajv2020 } from "ajv/dist/2020.js";
import { createRequire } from "node:module";
import type { FormatsPlugin } from "ajv-formats";
import { ApiError, problemResponse } from "../src/problem.ts";
import { errorStatus, problemSchema } from "@sellerorder/contracts";

// 승인 전 계약 모델의 회귀다. 공급가 라우트/저장/웹은 이 시험에서 실행하지 않는다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const document = readFileSync(new URL("../../../docs/contracts/API.md", import.meta.url), "utf8");
const operation = api.paths["/sales-options/{salesOptionId}/supply-cost"].put;
const contract = api["x-supply-cost-contract"];
const examples = operation.responses["200"].content["application/json"].examples;

// 참조를 실제 원본에서 푼다. 별도 수기 DTO를 시험의 입력으로 쓰지 않는다.
function resolve(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(resolve);
  if (!value || typeof value !== "object") return value;
  const { $ref, ...rest } = value as Record<string, unknown>;
  if (typeof $ref === "string") {
    const target = $ref.slice(2).split("/").reduce((node, key) => node[key], api);
    return resolve({ ...target, ...rest });
  }
  return Object.fromEntries(Object.entries(rest).map(([key, child]) => [key, resolve(child)]));
}
const request = z.fromJSONSchema(operation.requestBody.content["application/json"].schema);
const cost = z.fromJSONSchema(resolve(api.components.schemas.SupplyCostVersion) as z.core.JSONSchema.JSONSchema);
// 새 이행 응답의 조건부 스키마를 포함한 실제 OpenAPI 전체를 검증한다.
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/supply-cost", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validateOption = ajv.compile({ $ref: "https://sellerorder.invalid/supply-cost#/components/schemas/SalesOption" });
const option = { safeParse: (value: unknown) => ({ success: Boolean(validateOption(value)) }) };

describe("T277-39 공급가 응답·요청 계약", () => {
  it("기존 200 SalesOption·SupplyCost 필드와 상위 CAS 판을 유지한다", () => {
    expect(api.info.version).toMatch(/^0\.1\.0-draft\.\d+$/);
    expect(operation.operationId).toBe("updateSupplyCost");
    expect(Object.keys(operation.responses).filter(status => status.startsWith("2"))).toEqual(["200"]);
    expect(operation.responses["200"].content["application/json"].schema.$ref).toBe(contract.responseSchema);
    expect(contract.responseSchema).toBe("#/components/schemas/SalesOption");
    expect(api.components.schemas.SalesOption.properties.supplyCost.$ref).toBe("#/components/schemas/SupplyCost");
    expect(api.components.schemas.SalesOption.properties.revision["x-db-proposed-source"]).toBe("sale_options.mutation_revision");
    for (const name of ["SupplyCostVersion", "SupplyCost"]) {
      expect(api.components.schemas[name].required.slice().sort()).toEqual(["amount", "effectiveFrom", "recordedAt"]);
      expect(Object.keys(api.components.schemas[name].properties).sort()).toEqual(["amount", "effectiveFrom", "recordedAt"]);
      expect(api.components.schemas[name].additionalProperties).toBe(false);
    }
    expect(api.components.schemas.SupplyCost.allOf).toEqual([{ $ref: "#/components/schemas/SupplyCostVersion" }]);
    expect(document).toContain("| updateSupplyCost | PUT /sales-options/{salesOptionId}/supply-cost | owner | object | 200:SalesOption |");
    expect(document).toContain("SupplyCostVersion");
    expect(operation.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    for (const name of ["IdempotencyKey", "ExpectedRevision"]) {
      expect(operation.parameters).toContainEqual({ $ref: `#/components/parameters/${name}` });
    }
    expect(operation.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(operation.responses["200"].headers["X-Request-ID"]).toBeDefined();
    expect(operation.responses["200"].headers["Idempotency-Replayed"].schema.type).toBe("boolean");
  });

  it.each([0, 1, 9000, Number.MAX_SAFE_INTEGER, null])("amountKrw=%s를 허용한다", amountKrw => {
    expect(request.safeParse({ amountKrw }).success).toBe(true);
  });
  it.each([
    ["본문 누락", undefined], ["null 본문", null], ["배열 본문", []], ["키 누락", {}],
    ["음수", { amountKrw: -1 }], ["소수", { amountKrw: 1.5 }], ["숫자 문자열", { amountKrw: "0" }],
    ["빈 문자열", { amountKrw: "" }], ["boolean", { amountKrw: false }],
    ["안전 정수 초과", { amountKrw: Number.MAX_SAFE_INTEGER + 1 }],
    ["추가 필드", { amountKrw: 0, recordedAt: "2026-12-14T01:00:00Z" }],
  ])("요청 거절: %s", (_name, value) => {
    expect(request.safeParse(value).success).toBe(false);
  });

  for (const [name, example] of Object.entries(examples) as [string, { value: { revision: number; supplyCost: { amount: { currency: string; amount: number } | null; recordedAt: string | null; effectiveFrom: string | null } } }][]) {
    it(`완전한 ${name} 응답 예시와 판 증분/무변경을 검증한다`, () => {
      const rule = contract.successCases.find((item: { case: string }) => item.case === name);
      expect(rule).toBeDefined();
      expect(rule.status).toBe(200);
      expect(rule.replayed).toBe(false);
      expect(option.safeParse(example.value).success).toBe(true);
      expect(cost.safeParse(example.value.supplyCost).success).toBe(true);
      expect(example.value.revision).toBe(rule.expectedRevision + rule.revisionDelta);
      expect(rule.newVersion).toBe(rule.revisionDelta === 1);
      const { amount, recordedAt, effectiveFrom } = example.value.supplyCost;
      if (recordedAt === null) {
        expect(amount).toBeNull();
        expect(effectiveFrom).toBeNull();
      } else if (effectiveFrom === null) {
        expect(amount).not.toBeNull();
      } else {
        expect(effectiveFrom).toBe(recordedAt);
      }
    });
  }

  const time = "2026-12-14T03:00:00Z";
  const money = { currency: "KRW", amount: 0 };
  it.each([
    ["전부 null은 실제 행 없음", { amount: null, recordedAt: null, effectiveFrom: null }],
    ["첫 실제 0원", { amount: money, recordedAt: time, effectiveFrom: null }],
    ["후속 0원", { amount: money, recordedAt: time, effectiveFrom: time }],
    ["실제 비움", { amount: null, recordedAt: time, effectiveFrom: time }],
  ])("필수 nullable 조합 허용: %s", (_name, value) => {
    expect(cost.safeParse(value).success).toBe(true);
  });
  it.each([
    ["amount 키 누락", { recordedAt: time, effectiveFrom: time }],
    ["recordedAt 키 누락", { amount: null, effectiveFrom: time }],
    ["effectiveFrom 키 누락", { amount: null, recordedAt: time }],
    ["비움인데 기록시각 없음", { amount: null, recordedAt: null, effectiveFrom: time }],
    ["비움인데 최초 소급", { amount: null, recordedAt: time, effectiveFrom: null }],
    ["수치인데 기록시각 없음", { amount: money, recordedAt: null, effectiveFrom: null }],
    ["음수 Money", { amount: { currency: "KRW", amount: -1 }, recordedAt: time, effectiveFrom: null }],
    ["원시 숫자", { amount: 0, recordedAt: time, effectiveFrom: null }],
    ["다른 통화", { amount: { currency: "USD", amount: 0 }, recordedAt: time, effectiveFrom: null }],
    ["비UTC 기록", { amount: money, recordedAt: "2026-12-14T12:00:00+09:00", effectiveFrom: null }],
    ["시각 아님", { amount: null, recordedAt: "어제", effectiveFrom: time }],
    ["이력 ID 추가", { amount: null, recordedAt: null, effectiveFrom: null, id: "가짜 판" }],
    ["cost revision 추가", { amount: null, recordedAt: null, effectiveFrom: null, revision: 0 }],
  ])("허용하지 않는 투영 거절: %s", (_name, value) => {
    expect(cost.safeParse(value).success).toBe(false);
  });
});

describe("T277-39 멱등·CAS·오류 우선순위 계약", () => {
  it("공통 서버 검사 구조에 맞춰 CSRF→키/본문→현재 권한→receipt→CAS→무변경 순이다", () => {
    expect(contract.evaluationOrder).toEqual(["session_owner", "origin_csrf", "idempotency_key", "body", "target_authorization", "receipt", "expected_revision", "effect"]);
    expect(operation["x-cas-contract"]).toContain("무변경 판정보다 먼저");
    expect(operation["x-idempotency"].fingerprint).toContain("최초 X-Expected-Revision");
    expect(operation["x-idempotency"].fingerprint).toContain("null과0 구별");
  });
  for (const rule of contract.failureCases) {
    it(`실패 선언과 실제 공용 Problem 응답: ${rule.case}`, async () => {
      expect(contract.evaluationOrder).toContain(rule.stage);
      expect(operation["x-error-codes"][String(rule.status)]).toContain(rule.code);
      expect(errorStatus[rule.code as keyof typeof errorStatus]).toBe(rule.status);
      expect(operation.responses[String(rule.status)].$ref).toBe(`#/components/responses/Error${rule.status}`);
      const response = problemResponse(new ApiError(rule.code, rule.status === 412 ? { currentRevision: 10 } : {}), "supply-cost-contract");
      expect(response.status).toBe(rule.status);
      expect(response.headers.get("content-type")).toContain("application/problem+json");
      const body = await response.json();
      expect(problemSchema.safeParse(body).success).toBe(true);
      expect(body.code).toBe(rule.code);
      if (rule.status === 412) expect(body.currentRevision).toBe(10);
    });
  }
  for (const rule of contract.replayCases) {
    it(rule.case, () => {
      const original = examples[rule.originalExample].value;
      const latest = examples[rule.latestExample].value;
      const replay = examples[rule.responseExample].value;
      expect(replay).toEqual(original);
      expect(replay.revision).not.toBe(latest.revision);
      expect(replay.supplyCost).not.toEqual(latest.supplyCost);
      expect(option.safeParse(replay).success).toBe(true);
      expect(rule).toMatchObject({ status: 200, replayed: true, newVersion: false });
      expect(operation["x-idempotency"].replay).toContain("이후 최신판 재조회/대체 금지");
    });
  }
  it("새 키의 반복 clear는 재생 아님·현재 CAS 통과 시에만 기존 비움판 유지다", () => {
    expect(examples.repeatedClear.value).toEqual(examples.cleared.value);
    expect(contract.successCases.find((rule: { case: string }) => rule.case === "repeatedClear")).toMatchObject({ status: 200, revisionDelta: 0, newVersion: false, replayed: false });
    expect(contract.failureCases).toContainEqual({ case: "새 키 오래된 판 + 이미 빈 값", stage: "expected_revision", status: 412, code: "VERSION_CONFLICT" });
    expect(contract.failureCases).toContainEqual({ case: "같은 키 최초 예상 판 변경/누락", stage: "receipt", status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });
});

describe("T277-39 결제 구간·최초 소급 인계 사례", () => {
  const history = contract.history as { amount: { currency: string; amount: number } | null; recordedAt: string; effectiveFrom: string | null }[];
  it("최초판만 소급하고 이후 판의 서버 경계는 증가·불변이다", () => {
    expect(history.filter(version => version.effectiveFrom === null)).toHaveLength(1);
    expect(history[0]!.amount?.amount).toBe(9000);
    for (const [index, version] of history.entries()) {
      expect(cost.safeParse(version).success).toBe(true);
      if (index === 0) continue;
      expect(version.effectiveFrom).toBe(version.recordedAt);
      expect(Date.parse(version.recordedAt)).toBeGreaterThan(Date.parse(history[index - 1]!.recordedAt));
    }
  });
  for (const rule of contract.paymentCases) {
    it(`계약 모델: 결제 ${rule.paidAt}의 공급가 ${rule.amountKrw ?? "모름"}`, () => {
      const applicable = history.filter(version => version.effectiveFrom === null || Date.parse(version.effectiveFrom) <= Date.parse(rule.paidAt)).at(-1);
      expect(applicable?.amount?.amount ?? null).toBe(rule.amountKrw);
    });
  }
  it("이력0행은 모름·최초0원도 소급·재입력0원은 비움 구간을 보존한다", () => {
    expect(examples.unrecordedClear.value.supplyCost).toEqual({ amount: null, recordedAt: null, effectiveFrom: null });
    expect(examples.firstZero.value.supplyCost).toEqual({ amount: { currency: "KRW", amount: 0 }, recordedAt: "2026-12-14T01:00:00Z", effectiveFrom: null });
    expect(history[2]!.amount).toBeNull();
    expect(history[3]!.amount?.amount).toBe(0);
    expect(history[3]!.effectiveFrom).not.toBeNull();
    expect(api.components.schemas.Revenue.properties.missingCostSaleCount["x-db-status"]).toContain("0원 제외");
    expect(contract.storageHandoff).toContain("과거 cost_version_id를 최신으로 일괄 교체 금지");
    expect(contract.storageHandoff).toContain("구 비NULL reader 전환 뒤 새 writer 개방");
    expect(contract.consumerHandoff).toContain("MAP-3");
    expect(contract.verificationBoundary).toContain("실제 supply-cost 라우트/DB 저장·동시성·웹 실행 증거 아님");
  });
});
