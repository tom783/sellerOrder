import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { operations } from "../../../apps/web/app/_shell/seller-api.generated.ts";
import { ApiError, problemResponse } from "../src/problem.ts";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addFormat("binary", true);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/business-name", $schema: "https://json-schema.org/draft/2020-12/schema" });
const valid = (schema: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/business-name#/components/schemas/${schema}`, value);

describe("판매자 사업자명 공개 계약", () => {
  it("조회와 저장은 대표 세션을 사용하며 쓰기는 CSRF와 멱등키를 요구한다", () => {
    const path = api.paths["/seller/business-name"];
    expect(path.get.operationId).toBe("getSellerBusinessName");
    expect(path.get.security).toEqual([{ SellerSession: [] }]);
    expect(path.put.operationId).toBe("updateSellerBusinessName");
    expect(path.put.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
    expect(path.put.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
    expect(path.put["x-error-codes"]["422"]).toContain("VALIDATION_FAILED");
    expect(path.put["x-error-codes"]["409"]).toContain("IDEMPOTENCY_KEY_REUSED");
  });
  it("미입력과 입력 여부는 일치하고 추가 필드와 null 저장은 허용하지 않는다", () => {
    const empty: operations["getSellerBusinessName"]["responses"][200]["content"]["application/json"] = { businessName: null, isSet: false };
    expect(valid("SellerBusinessName", empty)).toBe(true);
    expect(valid("SellerBusinessName", { businessName: "상호", isSet: true })).toBe(true);
    expect(valid("SellerBusinessName", { businessName: null, isSet: true })).toBe(false);
    expect(valid("SellerBusinessName", { businessName: "상호", isSet: false })).toBe(false);
    expect(valid("SellerBusinessName", { ...empty, nickname: "옛 이름" })).toBe(false);
    expect(valid("SellerBusinessNameUpdate", { businessName: null })).toBe(false);
  });
  it("거래 상대 이름은 필수 키이며 null을 허용한다", () => {
    const trade = api.components.schemas.TradeConnection;
    expect(trade.required).toContain("otherSellerName");
    const otherName = trade.properties.otherSellerName;
    expect(ajv.validate(otherName, null)).toBe(true);
    expect(ajv.validate(otherName, "상호")).toBe(true);
    expect(ajv.validate(otherName, "")).toBe(false);
  });
  it("사업자명 필요는 잘못된 입력과 다른 재시도 불가 Problem이다", async () => {
    const response = problemResponse(new ApiError("BUSINESS_NAME_REQUIRED"), "contract-test");
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: "BUSINESS_NAME_REQUIRED", status: 422, retryable: false });
    expect(api.components.schemas.Problem.properties.code.enum).toContain("BUSINESS_NAME_REQUIRED");
    expect(api.components.responses.Error422.description).toContain("BUSINESS_NAME_REQUIRED");
  });
});
