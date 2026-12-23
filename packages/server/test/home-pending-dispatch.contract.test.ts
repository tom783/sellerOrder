import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const root = "https://sellerorder.invalid/pending-dispatch";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, valid = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(valid);
}

const asOf = "2026-12-24T01:00:00Z";
const summary = { date: "2026-12-24", state: "known", asOf, pendingBatchCount: 3, pendingOrderCount: 13,
  overdueBatchCount: 1, automaticBatchCount: 1, automaticOrderCount: 2, sentTodayOrderCount: 4,
  sendButtonBatchCount: 2, unknownRouteBatchCount: 1,
  failedSources: [{ sourceId: "market", sourceName: "판매처", lastCollectedAt: null }] };
const preview = { products: [{ productId: "a", name: "가", orderCount: 3 }, { productId: "b", name: "나", orderCount: 2 },
  { productId: "c", name: "다", orderCount: 1 }], remainingProductCount: 0, remainingOrderCount: 0 };
const batch = { id: "batch", supplierId: "supplier", supplierName: "공급처", scheduledAt: "2026-12-23T07:00:00Z",
  deliveredAt: null, mode: "review", route: "manual", fileReceived: null, daysOverdue: 1,
  group: "overdue", includedOrderCount: 6, productPreview: preview };

describe("보낼 발주 계약 초안", () => {
  it("미확인을 0이나 이전 값과 구분한다", () => {
    check("HomePendingDispatchSummary", summary);
    const unknown = { ...summary, state: "uncollected", asOf: null, pendingBatchCount: null, pendingOrderCount: null,
      overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null,
      sendButtonBatchCount: null, unknownRouteBatchCount: null, failedSources: null };
    check("HomePendingDispatchSummary", unknown);
    check("HomePendingDispatchSummary", { ...unknown, pendingOrderCount: 0 }, false);
    check("HomePendingDispatchSummary", { ...unknown, asOf }, false);
  });
  it("세 상품을 모두 보이고 넷 이상이면 두 상품과 나머지만 싣는다", () => {
    check("HomeDispatchRow", batch);
    check("HomeDispatchRow", { ...batch, fileReceived: true }, false);
    check("HomeDispatchRow", { ...batch, fileReceived: false }, false);
    const four = { products: preview.products.slice(0, 2), remainingProductCount: 2, remainingOrderCount: 2 };
    check("HomeDispatchProductPreview", four);
    check("HomeDispatchProductPreview", { ...four, products: preview.products }, false);
    check("HomeDispatchProductPreview", { ...four, remainingProductCount: 1 }, false);
    check("HomeDispatchProductPreview", { ...preview, remainingOrderCount: 1 }, false);
    check("HomeDispatchRow", { ...batch, group: "automatic", productPreview: null });
    check("HomeDispatchRow", { ...batch, group: "automatic" }, false);
    check("HomeDispatchRow", { ...batch, productPreview: null }, false);
    check("HomeDispatchRow", { ...batch, lines: [] }, false);
  });
  it("접힌 한 장을 금지하고 알 수 없는 접힘을 확인된 0과 구분한다", () => {
    const folded = { foldedBatchCount: 2, overdueBatchCount: 1, earliestScheduledAt: asOf, sameScheduledAt: false, hasUrgent: true };
    check("HomeDispatchFold", folded);
    check("HomeDispatchFold", { ...folded, foldedBatchCount: 1 }, false);
    check("HomeDispatchFold", { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null });
    check("HomeDispatchFold", { ...folded, earliestScheduledAt: null }, false);
  });
  it("새 공급 상품 재확인과 1단계 전달 경로를 공개한다", () => {
    expect(api.components.schemas.HomeTask.properties.taskKind.enum).toContain("supply_product_reconfirmation");
    expect(api.components.schemas.Batch.properties.channel.enum).toEqual(expect.arrayContaining(["trade_link", "manual", "self", "unknown"]));
  });
});
