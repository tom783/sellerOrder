import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const operation = api.paths["/home/products/{productId}/dispatches"].get;
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/product-dispatch-contract", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = ajv.compile({ $ref: "https://sellerorder.invalid/product-dispatch-contract#/components/schemas/HomeProductDispatches" });
const row = { batchId: "batch", salesOptionId: "option", salesOptionName: "기본", supplierId: "supplier", supplierName: "공급처",
  scheduledAt: "2026-12-24T05:00:00Z", deliveredAt: null, mode: "review", route: "manual", group: "today", orderCount: 1, quantity: 1 };
const response = { snapshot: "snapshot", snapshotAsOf: "2026-12-24T03:00:00Z", valueAsOf: "2026-12-24T04:00:00Z", productName: "상품", coverage: "complete", items: [row] };

describe("상품별 보낼 발주 공개 계약", () => {
  it("인증과 필수 홈 snapshot을 요구하며 단일 응답과 기존 오류 경계를 명시한다", () => {
    expect(operation.operationId).toBe("listHomeProductDispatches");
    expect(operation.security).toEqual([{ SellerSession: [] }]);
    expect(operation.parameters.map((parameter: { name: string }) => parameter.name)).toEqual(["productId", "homeSnapshot"]);
    expect(operation.parameters.every((parameter: { required: boolean }) => parameter.required)).toBe(true);
    for (const status of ["400", "401", "403", "404", "410", "429", "503"]) expect(operation.responses[status]).toBeDefined();
  });
  it("500줄 제한, 수량 미확인과 구매자 정보 없는 닫힌 응답을 검증한다", () => {
    expect(validate(response), JSON.stringify(validate.errors)).toBe(true);
    expect(validate({ ...response, coverage: "partial", items: [{ ...row, quantity: null }] })).toBe(true);
    expect(validate({ ...response, items: [{ ...row, quantity: null }] })).toBe(false);
    expect(validate({ ...response, items: Array.from({ length: 500 }, () => row) })).toBe(true);
    expect(validate({ ...response, items: Array.from({ length: 501 }, () => row) })).toBe(false);
    expect(validate({ ...response, items: [{ ...row, recipient: "구매자" }] })).toBe(false);
    expect(validate({ ...response, items: [{ ...row, orderCount: 0 }] })).toBe(false);
  });
});
