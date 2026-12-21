import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

// OpenAPI 구조·입력 검증이다. 실제 인가·경합·파일 바이트 시험은 구현 후 별도다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: "https://sellerorder.invalid/trade", $schema: "https://json-schema.org/draft/2020-12/schema" });
const validate = (schema: string, value: unknown) => ajv.validate(`https://sellerorder.invalid/trade#/components/schemas/${schema}`, value);

describe("DEC-043 판매자 거래 API 초안", () => {
  it("폐기된 포털·공유 경로를 열지 않는다", () => {
    expect(Object.keys(api.paths).filter(path => path.startsWith("/portal/"))).toEqual([]);
    for (const path of ["/batches/{batchId}/share", "/batches/{batchId}/delivered", "/batches/{batchId}/room-confirmation", "/claims/{claimId}/message-share", "/claims/{claimId}/message-sent", "/claims/{claimId}/portal-link", "/webhooks/kakao/share"])
      expect(api.paths[path], path).toBeUndefined();
  });
  it("거래 쓰기는 기존 판매자 인증·CSRF·작업 범위와 멱등키를 요구한다", () => {
    const paths = Object.entries(api.paths).filter(([path]) => path.startsWith("/trade-connections/") || path.startsWith("/trade-invitations/") || path.includes("/trade-invitations"));
    for (const [, item] of paths) for (const [method, value] of Object.entries(item as Record<string, { security: unknown; parameters: unknown[]; description: string }>)) {
      if (!["post", "put", "delete", "patch"].includes(method)) continue;
      expect(value.security).toEqual([{ SellerSession: [], SellerCsrf: [] }]);
      expect(value.parameters).toContainEqual(expect.objectContaining({ name: "X-Working-Seller", required: true }));
      expect(value.parameters).toContainEqual({ $ref: "#/components/parameters/IdempotencyKey" });
      expect(value.description).toContain("재생은 현재 권한 재검사");
    }
  });
  it("초대 수락에 토큰과 코드가 모두 있어야 하고 임의 판매자·연결 ID를 거절한다", () => {
    const input = { token: "token", confirmationCode: "code" };
    expect(validate("TradeInvitationAccept", input)).toBe(true);
    expect(validate("TradeInvitationAccept", { token: "token" })).toBe(false);
    expect(validate("TradeInvitationAccept", { ...input, sellerId: "foreign" })).toBe(false);
    expect(validate("TradeInvitationAccept", { ...input, connectionId: "foreign" })).toBe(false);
  });
  it("거래 송장 요청은 타 연결을 본문으로 지정하거나 필수 주문 줄을 생략할 수 없다", () => {
    const input = { orderId: "order", orderLineId: "line", deliveryCompanyId: "carrier", trackingNumber: "001" };
    expect(validate("TradeTracking", input)).toBe(true);
    expect(validate("TradeTracking", { ...input, connectionId: "other" })).toBe(false);
    expect(validate("TradeTracking", { orderId: "order", deliveryCompanyId: "carrier", trackingNumber: "001" })).toBe(false);
  });
  it("파일 바이트 반환은 연결 범위와 다운로드 헤더를 요구한다", () => {
    for (const path of ["/trade-connections/{connectionId}/files/{fileId}/content", "/batches/{batchId}/basic-order-file"]) {
      const op = api.paths[path].get;
      expect(op.security).toEqual([{ SellerSession: [] }]);
      expect(op.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
      expect(op.responses["200"].headers["Content-Disposition"]).toBeDefined();
      expect(op.responses["200"].content["application/octet-stream"].schema.format).toBe("binary");
    }
  });
  it("재고는 미입력 null·음수를 보존하고 비정수와 허위 필드를 거부한다", () => {
    const inventory = { optionId: "option", enabled: true, quantity: null, safetyStock: null, targetStock: null, manualOutOfStock: false, recommendation: null, revision: 1 };
    expect(validate("OptionInventory", inventory)).toBe(true);
    expect(validate("OptionInventory", { ...inventory, quantity: -2 })).toBe(true);
    expect(validate("OptionInventory", { ...inventory, quantity: 1.5 })).toBe(false);
    expect(validate("InventoryReceiptInput", { quantity: 1 })).toBe(true);
    expect(validate("InventoryReceiptInput", { quantity: 0 })).toBe(false);
    expect(validate("InventoryReceiptInput", { quantity: 1.5 })).toBe(false);
    expect(validate("InventoryAdjustmentInput", { delta: 0 })).toBe(false);
    expect(validate("InventoryAdjustmentInput", { target: -1 })).toBe(false);
  });
  it("공급 상품은 네 상태만 공개하고 정확한 재고 수량·원가를 거부한다", () => {
    const base = { productId: "product", optionId: "option", productName: "상품", optionName: "옵션" };
    for (const availability of ["available", "low_stock", "out_of_stock", "unknown"])
      expect(validate("TradeSupplyProduct", { ...base, availability })).toBe(true);
    expect(validate("TradeSupplyProduct", { ...base, availability: "unconfirmed" })).toBe(false);
    expect(validate("TradeSupplyProduct", { ...base, availability: "available", quantity: 10 })).toBe(false);
    expect(validate("TradeSupplyProduct", { ...base, availability: "available", cost: 100 })).toBe(false);
    expect(api["x-dec-043-trade-draft"].inventoryPolicy).toContain("BR-020");
  });
});
