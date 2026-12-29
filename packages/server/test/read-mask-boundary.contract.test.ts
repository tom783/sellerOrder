import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parse } from "yaml";

const protectedResponses = [
  "HomeSummary", "HomeTaskPage", "HomeTaskRowPage", "HomeDispatchPage", "HomeProductDispatches",
  "ProductPage", "HomeProductSalesPage", "ListingConnectionRowPage",
];
const allowed = new Set([
  "HomePendingDispatchSummary.sourceName",
  "ListingConnectionIdentity.productNameRaw",
  "HomeTaskProduct.productName", "HomeTaskProduct.optionName",
  "HomeSalesChannel.name", "HomeTaskListing.productName", "HomeTaskListing.optionName",
  "HomeTaskDetail.recipientMasked", "HomeTaskSupplier.name",
  "HomeTaskConnectionCheck.productName", "HomeTaskConnectionCheck.optionName",
  "HomeTaskRow.displayName", "HomeTaskRow.matchedProductName", "HomeTaskRow.optionName", "HomeTaskRow.supplierName",
  "HomeDispatchRow.supplierName", "HomeDispatchRow.fileReceived", "HomeDispatchProductPreview.name",
  "HomeExcludedOrderRow.displayName", "HomeExcludedOrderRow.missingColumnNames",
  "HomeProductDispatches.productName", "HomeProductDispatchRow.salesOptionName", "HomeProductDispatchRow.supplierName",
  "Product.name", "HomeProductSalesRow.productName", "ListingConnectionRow.displayProductName",
  "TaskSupplierUpload.templateFileId",
]);
const identity = /name|recipient|buyer|customer|address|phone|email|postal|postcode|zipcode|file|attachment|memo|contact|receiver|shipto|consignee|deliverynote|street|mobile|purchaser/i;
const { components: { schemas } } = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8")) as {
  components: { schemas: Record<string, unknown> };
};

it("토큰으로 지키는 응답의 계약에 받는 사람 정보나 파일 이름을 넣지 않는다", () => {
  const fields = new Set<string>(), visited = new Set<string>();
  function visit(name: string, node: unknown) {
    if (Array.isArray(node)) { for (const part of node) visit(name, part); return; }
    if (typeof node !== "object" || node === null) return;
    const schema = node as { $ref?: string; properties?: Record<string, unknown> };
    if (schema.$ref?.startsWith("#/components/schemas/")) visitSchema(schema.$ref.split("/")[3]!);
    for (const key of Object.keys(schema.properties ?? {})) if (identity.test(key)) fields.add(`${name}.${key}`);
    for (const [key, child] of Object.entries(schema)) if (!key.startsWith("x-") && key !== "examples") visit(name, child);
  }
  function visitSchema(name: string) {
    if (visited.has(name)) return;
    expect(schemas[name], name).toBeDefined();
    visited.add(name);
    visit(name, schemas[name]);
  }
  for (const name of protectedResponses) visitSchema(name);
  expect([...fields].filter(field => !allowed.has(field))).toEqual([]);
});
