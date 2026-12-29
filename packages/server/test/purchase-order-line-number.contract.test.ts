import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../../apps/web/app/_shell/trade-api.generated.ts";
import { schemaErrors } from "./fixtures/openapi-schema.ts";
import { order } from "./fixtures/work-read.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml"));
const schemas = api.components.schemas;
const contract = api["x-purchase-order-line-number-contract"];

const current = "K7M9-4X2P";
const previous = "C2D3-F4G5";
const marketplace = "TS-20261228-42";

describe("DEC-051 자체 발주 번호 계약", () => {
  it("표시 형식은 허용 영문으로 시작하는 여덟 글자에 가운데 하이픈을 붙인다", () => {
    expect(schemaErrors("PurchaseOrderLineNumber", current)).toEqual([]);
    for (const value of ["K7M94X2P", "k7m9-4x2p", "27M9-4X2P", "K7M9-4X2P\n", marketplace, null]) {
      expect(schemaErrors("PurchaseOrderLineNumber", value), String(value)).not.toEqual([]);
    }
    for (const letter of "01OILBSZAEU") {
      expect(schemaErrors("PurchaseOrderLineNumber", `K7${letter}9-4X2P`), letter).not.toEqual([]);
    }
  });

  it("파일과 직접 전달 문구는 실제로 받은 줄을 기준으로 쓰고 미발급 때 판매처 번호를 대체하지 않는다", () => {
    const paths = api.paths;
    expect(paths["/batches/{batchId}/basic-order-file"].get.description).toContain("각 발주 줄 자체 발주 번호");
    expect(paths["/batches/{batchId}/basic-order-file"].get["x-error-codes"]["409"]).toContain("FILE_NOT_READY");
    expect(paths["/batches/{batchId}/handoff-file"].post["x-error-codes"]["503"]).toContain("TEMPORARILY_UNAVAILABLE");
    expect(schemas.SupplierTemplateBinding.description).toContain("TEMPLATE_REQUIRED_EMPTY");
    expect(contract.delivery.numberSource).toBe("received_purchase_order_line");
    expect(schemas.ClaimManualMessage["x-content-contract"]).toMatchObject({
      orderNumberSource: contract.delivery.numberSource,
      orderNumberFormat: "#/components/schemas/PurchaseOrderLineNumber",
      missingOrderNumber: "omit_order_number_phrase",
      excluded: expect.arrayContaining(["marketplace_order_number", "marketplace_order_item_number"]),
    });
    const copy = read("docs/COPY.md");
    expect(copy).toContain("문구에서 “주문 {주문번호} ”를 뺌");
    const response = { supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending" } as const;
    for (const message of [`주문 ${current} 사과 1개에 취소 요청이 왔습니다.`, "사과 1개에 취소 요청이 왔습니다."]) {
      const payload: trade["schemas"]["ClaimManualMessage"] = { ...response, message };
      expect(schemaErrors("ClaimManualMessage", payload)).toEqual([]);
    }
  });

  it("판매자는 현재 줄의 번호와 검색에 일치한 이전 줄의 번호를 함께 읽을 수 있다", () => {
    const detail: components["schemas"]["OrderItem"] = { ...order, externalOrderId: marketplace, purchaseOrderLineNumber: current };
    const result: components["schemas"]["OrderItem"] = { ...detail, matchedPurchaseOrderLineNumber: previous };
    expect(schemaErrors("OrderItem", detail)).toEqual([]);
    expect(schemaErrors("OrderItem", result)).toEqual([]);
    expect(schemaErrors("OrderItem", { ...order, externalOrderId: marketplace })).toEqual([]);
    expect(schemaErrors("OrderItem", { ...order, purchaseOrderLineNumber: null })).not.toEqual([]);
    expect(schemaErrors("OrderItem", { ...order, matchedPurchaseOrderLineNumber: marketplace })).not.toEqual([]);
    expect(schemas.HomeTaskDetail.properties.orderNumber.description).toContain("판매처 주문번호 원문");

    const search = api["x-work-read-contract"].search;
    expect(search.orderMatch).toMatchObject({
      normalization: ["nfc", "ignore_whitespace", "ignore_hyphens", "ignore_english_case"],
      number: { exact: true, minimumPrefixLength: 4 },
      recipient: "exact",
      purchaseOrderLineScope: "delivered_current_and_previous_lines",
      purchaseOrderLineMatchField: "matchedPurchaseOrderLineNumber",
    });
    expect(search.orderFields).toContain("previous_purchase_order_line_number");
  });

  it("송장 엑셀은 전체 일치만 허용하고 틀린 번호는 필드 오류로 돌려준다", () => {
    const tracking = contract.tracking;
    const operation = api.paths["/orders/{orderItemId}/tracking"].put;
    expect(tracking).toMatchObject({
      match: "exact", scope: ["seller", "supplier", "delivered_purchase_order_line"],
      normalization: ["ignore_whitespace", "ignore_hyphens", "ignore_english_case"],
      failure: { importRowState: "확인필요", status: 422, code: "TRACKING_INVALID", path: "/purchaseOrderLineNumber", effect: "none" },
    });
    expect(operation["x-error-codes"][tracking.failure.status]).toContain(tracking.failure.code);
    expect(operation.requestBody.content["application/json"].schema.required).toEqual(["carrierCode", "trackingNumber"]);
    expect(api.paths["/imports/{importId}/commit"].post.description).toContain("반영 시 현재 귀속");

    type Input = operations["recordTracking"]["requestBody"]["content"]["application/json"];
    const raw = { carrierCode: "TEST", trackingNumber: "12345678", purchaseOrderLineNumber: " k7 m9 - 4x2p " } satisfies Input;
    expect(schemaErrors("PurchaseOrderLineNumberInput", raw.purchaseOrderLineNumber)).toEqual([]);

    const causes = {
      PURCHASE_ORDER_LINE_NUMBER_REQUIRED: { input: null, message: "발주 번호를 적어 주세요." },
      PURCHASE_ORDER_LINE_NUMBER_INVALID: { input: "K7M9", message: "발주 번호 모양을 확인해 주세요." },
      PURCHASE_ORDER_LINE_NUMBER_MISMATCH: { input: previous, message: "공급처가 받은 발주 줄의 번호와 일치하지 않아요." },
    };
    expect(Object.values(tracking.failure.fieldCodes)).toEqual(Object.keys(causes));
    for (const [code, { input, message }] of Object.entries(causes)) {
      const error = { path: tracking.failure.path, code, message };
      expect(schemaErrors("FieldError", error)).toEqual([]);
      expect(schemaErrors("ImportRow", {
        rowId: "row-1", rowNumber: 2, revision: 1, state: tracking.failure.importRowState,
        intakeId: null, errors: [error], values: { purchaseOrderLineNumber: input },
      })).toEqual([]);
    }
  });

  it("연결된 공급처의 받은 발주 목록과 상세에서 판매처 이름과 주문번호를 거절한다", () => {
    const summaryLine: trade["schemas"]["TradeOrderLine"] = { id: "line-1", productName: "사과", optionName: "3kg", quantity: 1 };
    const detailLine: trade["schemas"]["TradeOrderDetailLine"] = {
      ...summaryLine, recipient: { state: "redacted" }, revision: null, ownReplyIds: [], canConfirmNotShipped: false,
    };
    const common = { id: "received-1", connectionId: "connection-1", state: "전달됨", publishedAt: "2026-12-28T01:00:00Z", revision: 1 };
    const fields = { salesChannel: "토스쇼핑", salesChannelName: "토스쇼핑", salesChannelAccount: "연결계정", orderNumber: marketplace, externalOrderId: marketplace, externalOrderProductId: "TS-ITEM-42" };
    for (const [schema, line] of [["TradeOrderSummary", summaryLine], ["TradeOrder", detailLine]] as const) {
      expect(schemaErrors(schema, { ...common, lines: [line] })).toEqual([]);
      for (const [key, value] of Object.entries(fields)) {
        expect(schemaErrors(schema, { ...common, [key]: value, lines: [line] }), key).not.toEqual([]);
        expect(schemaErrors(schema, { ...common, lines: [{ ...line, [key]: value }] }), key).not.toEqual([]);
      }
    }
  });

  it("같은 판매자의 번호 UNIQUE 경합은 완료 효과 없는 재시도 가능한 실패다", () => {
    expect(contract.assignment).toMatchObject({ uniqueWithin: "seller", sameLine: "keep_number", newLine: "assign_number", previousLines: "searchable_if_delivered" });
    const { status, code, retryable, fieldCode, effect } = contract.assignment.collision;
    expect({ status, code, retryable, effect }).toEqual({ status: 503, code: "TEMPORARILY_UNAVAILABLE", retryable: true, effect: "none" });
    expect(schemaErrors("Problem", {
      type: "about:blank", title: "다시 시도해 주세요", status, code, retryable, traceId: "trace-1",
      errors: [{ path: "/purchaseOrderLineNumber", code: fieldCode, message: "발주 번호를 다시 발급해야 해요." }],
    })).toEqual([]);
  });
});
