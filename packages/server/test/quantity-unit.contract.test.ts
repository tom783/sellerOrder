import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { operations, quantityFields, reachedSchemas, reaches } from "./fixtures/quantity-fields.ts";

// T277-322 수량의 단위. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
// 읽는 차례와 화면의 글은 등록부를 읽어 푸는 참조 함수로 본다. 기대값은 기획의 답(R466·R468·R475)에서 옮겨 여기에 따로 적었다.
type Row = Record<string, unknown>;
interface Field { at: string[]; unit: string; multiplier: string; operations: string[]; shown: string }
interface Input { unit: "listing" | "sale_option"; quantity: number; line: number | "none" | "unread"; linked: boolean; order: number | "unread" }
interface Result { optionQuantity: number | null; listingQuantity: number | null }
const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const api = parse(read("docs/contracts/openapi.yaml")), guide = read("docs/contracts/API.md");
const contract = api["x-quantity-unit-contract"], schemas = api.components.schemas, fields = contract.fields as Field[];
const section = guide.slice(guide.indexOf("## 26. 수량의 단위"), guide.indexOf("## 파일 검사 결과 부록"));
const reached = reachedSchemas(api);
const root = "https://sellerorder.invalid/quantity-unit";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const part = (path: string) => ajv.compile({ $ref: `${root}#/components/schemas/${path}` });

/** API.md의 표. 머리글 첫 줄로 찾는다. */
function table(header: string): string[][] {
  const lines = section.split("\n"), start = lines.findIndex(line => line.startsWith(header));
  expect(start, header).toBeGreaterThan(0);
  const rows = lines.slice(start + 2), end = rows.findIndex(line => !line.startsWith("|"));
  return rows.slice(0, end).map(line => line.split(" | ").map(cell => cell.replace(/^\| | \|$/g, "").trim()));
}
const codes = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(match => match[1]!);
const unitOf = (at: string) => fields.find(row => row.at.includes(at));

const unitWords: Record<string, string> = { listing: "판매처 주문 수량", sale_option: "내 판매 옵션 수량", partner_option: "거래처 상품의 수량", as_stored: "저장한 수 그대로", by_intake: "들어온 길이 정함", sku: "SKU의 수", multiplier: "연결의 수량 배수", partner_multiplier: "거래처 배수" };
const sourceWords: Record<string, string> = { reading: "읽는 차례", own_line: "발주 줄에 남긴 배수", published: "게시할 때 고정", applied: "다시 곱하지 않음", none: "곱하지 않음" };

function resolve(input: Input): Result {
  const facts: Row = { unit: input.unit, line: typeof input.line === "number" ? "known" : input.line, linked: input.linked, order: typeof input.order === "number" ? "known" : input.order };
  const row = (contract.reading.rows as { when: Row; times: number | string | null; listingQuantity: string | null }[]).find(item => Object.entries(item.when).every(([key, value]) => facts[key] === value))!;
  const times = row.times === "line" ? input.line as number : row.times === "order" ? input.order as number : row.times as number | null;
  return { optionQuantity: times === null ? null : input.quantity * times, listingQuantity: row.listingQuantity === null ? null : input.quantity };
}
function screen({ optionQuantity, listingQuantity }: Result): string | null {
  if (optionQuantity === null) return null;
  const text: string = listingQuantity !== null && listingQuantity !== optionQuantity ? contract.screen.differs : contract.screen.same;
  return text.replace("{optionQuantity}", String(optionQuantity)).replace("{listingQuantity}", String(listingQuantity));
}

describe("openapi의 수량 칸 전부", () => {
  it("모든 수량 칸이 등록부에 한 번씩 있고, 없는 칸은 등록부에 없다", () => {
    expect(fields.flatMap(row => row.at).sort()).toEqual(quantityFields(api));
  });
  it("새 수량 칸을 어디에 더해도 찾는다", () => {
    const add: [string, (copy: typeof api) => void, string][] = [
      ["스키마의 칸", copy => { copy.components.schemas.Batch.properties.totalQuantity = { type: "integer" }; }, "Batch.totalQuantity"],
      ["이름이 수량 같지 않은 숫자", copy => { copy.components.schemas.Batch.properties.pieces = { type: ["integer", "null"] }; }, "Batch.pieces"],
      ["갈래 안의 칸", copy => { copy.components.schemas.Batch.allOf = [{ then: { properties: { boxQty: { type: "integer" } } } }]; }, "Batch.boxQty"],
      ["목록 안의 칸", copy => { copy.components.schemas.Batch.properties.rows = { type: "array", items: { type: "object", properties: { multiplier: { type: "integer" } } } }; }, "Batch.rows[].multiplier"],
      ["요청에 바로 적은 칸", copy => { copy.paths["/mappings/bulk"].post.requestBody.content["application/json"].schema.properties.orderQuantity = { type: "integer" }; }, "savePreparationRows 요청.orderQuantity"],
      ["글자로 준 수량", copy => { copy.components.schemas.Batch.properties.quantityText = { type: "string" }; }, "Batch.quantityText"],
    ];
    const before = new Set(quantityFields(api));
    for (const [label, change, expected] of add) {
      const copy = structuredClone(api);
      change(copy);
      expect(quantityFields(copy).filter(name => !before.has(name)), label).toEqual([expected]);
    }
  });
  it("API.md의 표가 등록부와 줄마다 같다", () => {
    const rows = table("| 칸 | 단위 | 배수를 읽는 곳 |");
    expect(rows.map(row => [codes(row[0]!), row[1], row[2], codes(row[3]!), row[4]])).toEqual(fields.map(row => [row.at, unitWords[row.unit], sourceWords[row.multiplier], row.operations, row.shown]));
    expect(Object.keys(contract.units).sort()).toEqual(Object.keys(unitWords).sort());
    expect(Object.keys(contract.multiplierSources).sort()).toEqual(Object.keys(sourceWords).sort());
  });
  it("표의 operation마다 그 줄의 칸이 닿고, operation이 없는 칸은 어디에도 닿지 않는다", () => {
    const names = operations(api).map(row => row.operationId);
    for (const row of fields) {
      for (const name of row.operations) expect(row.at.some(at => reaches(reached, name, at)), `${name} ${row.at[0]}`).toBe(true);
      for (const at of row.at) {
        const found = names.filter(name => reaches(reached, name, at));
        expect(row.operations.length === 0 ? found : [], at).toEqual([]);
        if (row.operations.length) expect(found.length, at).toBeGreaterThan(0);
      }
    }
    for (const name of ["OrderItem", "BatchLine", "HomeProductDispatchRow"]) for (const row of fields.filter(item => item.at[0]!.startsWith(`${name}.`)))
      expect([...row.operations].sort(), row.at[0]).toEqual(names.filter(item => reaches(reached, item, row.at[0]!)).sort());
  });
});

describe("R466: 내 판매 옵션을 말하는 수", () => {
  it("칸마다 단위와 배수를 읽는 곳이 기획의 답과 같다", () => {
    const expected: [string, string, string][] = [
      ["OrderItem.optionQuantity", "sale_option", "reading"], ["OrderItem.listingQuantity", "listing", "none"], ["OrderItem.quantity", "as_stored", "none"],
      ["BatchLine.optionQuantity", "sale_option", "own_line"], ["BatchLine.quantity", "as_stored", "none"],
      ["HomeProductDispatchRow.quantity", "sale_option", "own_line"], ["HomeProductDispatches.items[].quantity", "sale_option", "own_line"],
      ["NormalizedOrder.quantity", "listing", "none"], ["PublicSubmissionLine.quantity", "listing", "none"],
      ["IntakeDraftLine.quantity", "by_intake", "none"], ["IntakeLine.quantity", "by_intake", "none"], ["ImportRowValues.quantity", "by_intake", "none"],
      ["AIResult.output.quantity", "sale_option", "applied"], ["OptionInventory.quantity", "sale_option", "applied"], ["InventoryLedgerEntry.quantity", "sale_option", "applied"],
      ["HomeTask.recommendedOrderQuantity", "sale_option", "applied"], ["InventoryReturnInput.goodQuantity", "sale_option", "applied"],
      ["TradeOrderLine.quantity", "partner_option", "published"], ["TradeOrderDetailLine.quantity", "partner_option", "published"], ["SalesOption.components[].quantity", "sku", "none"],
    ];
    for (const [at, unit, multiplier] of expected) expect([unitOf(at)?.unit, unitOf(at)?.multiplier], at).toEqual([unit, multiplier]);
  });
  it("연결의 배수와 거래처 배수를 섞지 않는다", () => {
    const partner = /^(SupplyProduct|TradeSupply|HomeTaskSupplyLink)/;
    const multipliers = fields.filter(row => /multiplier$/.test(row.unit)).flatMap(row => row.at.map(at => [at, row.unit] as const));
    expect(multipliers.map(([at]) => at).sort()).toEqual(quantityFields(api).filter(name => /multiplier$/i.test(name)));
    for (const [at, unit] of multipliers) expect(unit, at).toBe(partner.test(at) ? "partner_multiplier" : "multiplier");
  });
  it("칸이 따로 없는 수도 빠짐없이 정하고 API.md와 같다", () => {
    const derived = contract.derived as { what: string; at: string; value: string; multiplier: string; card: string | null }[];
    expect(derived.map(row => [row.what, row.multiplier, row.card])).toEqual([
      ["발주 양식의 주문 수량", "own_line", "T277-321"], ["발주 양식의 낱개 수량", "own_line", "T277-321"], ["직접 전할 문구의 개수", "reading", "T277-330"], ["송금할 금액", "own_line", "T277-115"],
      ["판매 현황의 공급가", "reading", "T277-330"], ["주문 때문에 빼고 되돌리는 재고", "own_line", "T277-126"], ["취소와 반품의 수량", "own_line", "T277-126"],
      ["거래 연결로 올리는 수량", "published", "T277-155"], ["판매 금액과 주문 건수", "none", null],
    ]);
    for (const row of derived.slice(0, -1)) expect(row.value, row.what).toContain("내 판매 옵션 수량");
    expect(derived.at(-1)!.value).toBe("판매처의 값 그대로");
    expect(table("| 무엇 | 보이거나 쓰는 곳 |").map(row => [row[0], codes(row[1]!)[0], row[2], row[3], row[4]])).toEqual(derived.map(row => [row.what, row.at, row.value, sourceWords[row.multiplier], row.card ?? "없음"]));
    for (const { at } of derived.filter(row => row.at.includes(".") || row.at === "PayoutSummary")) {
      const [name, field] = at.split(".") as [string, string?];
      expect(field ? schemas[name].properties[field] : schemas[name], at).toBeTypeOf("object");
    }
    for (const binding of ["order_quantity", "unit_quantity"]) expect(guide).toContain(`\`${binding}\``);
  });
});

describe("들어온 길과 읽는 차례", () => {
  it("들어온 길마다 단위가 하나이고 API.md와 같다", () => {
    const intake = contract.intake as { from: string; label: string; unit: string }[];
    expect(Object.fromEntries(intake.map(row => [row.from, row.unit]))).toEqual({ marketplace_collection: "listing", order_form_link: "listing", direct_entry: "sale_option", conversation_paste: "sale_option", excel_by_listing_name: "listing", excel_own_product: "sale_option" });
    expect(table("| 들어온 길 | 단위 |")).toEqual(intake.map(row => [row.label, unitWords[row.unit], row.unit === "listing" ? "예" : "아니오"]));
    expect(contract.intakeStored).toMatchObject({ column: "order_items.quantity_unit", storage: "T277-321", decidedBy: "T277-323", neverFrom: ["mapping_rule_id", "sales_channel"] });
  });
  const listing = { unit: "listing", quantity: 1, line: "none", linked: true, order: 2 } as const, direct = { ...listing, unit: "sale_option", quantity: 2 } as const;
  const cases: [string, Input, Result, string | null][] = [
    ["배수 2인 판매처 주문 1개(SCN-MAP-11)", listing, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["배수 1이면 두 수가 같다", { ...listing, quantity: 3, order: 1 }, { optionQuantity: 3, listingQuantity: 3 }, "3개"],
    ["연결되지 않으면 판매처 주문 수량", { ...listing, linked: false, order: "unread" }, { optionQuantity: 1, listingQuantity: 1 }, "1개"],
    ["직접 입력은 연결이 차 있어도 곱하지 않는다(R468)", direct, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["직접 입력은 발주 줄에 배수가 있어도 곱하지 않는다", { ...direct, line: 2 }, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["직접 입력은 배수를 읽지 못해도 안다", { ...direct, line: "unread", order: "unread" }, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["발주한 뒤 배수를 3으로 바꿔도 그대로", { ...listing, line: 2, order: 3 }, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["발주한 뒤 연결을 해제해도 그대로", { ...listing, line: 2, linked: false, order: "unread" }, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["배수 1로 발주한 뒤 연결을 배수 2로 바꿔도 그대로", { ...listing, line: 1 }, { optionQuantity: 1, listingQuantity: 1 }, "1개"],
    ["연결됐는데 배수를 모르면 1로 보지 않는다", { ...listing, order: "unread" }, { optionQuantity: null, listingQuantity: 1 }, null],
    ["발주 줄의 배수를 모르면 지금 연결로 읽지 않는다", { ...listing, line: "unread" }, { optionQuantity: null, listingQuantity: 1 }, null],
  ];
  it.each(cases)("%s", (_, input, result, text) => {
    expect(resolve(input)).toEqual(result);
    expect(screen(result)).toBe(text);
  });
  it("등록부의 사례가 읽는 차례와 맞고 API.md의 표와 같다", () => {
    const rows = contract.cases as (Result & { name: string; input: Input; text: string | null })[];
    for (const row of rows) { const result = resolve(row.input); expect({ ...result, text: screen(result) }, row.name).toEqual({ optionQuantity: row.optionQuantity, listingQuantity: row.listingQuantity, text: row.text }); }
    expect(table("| 사례 | `quantity` |")).toEqual(rows.map(row => [row.name, String(row.input.quantity), String(row.optionQuantity), String(row.listingQuantity), row.text ?? "수를 지어내지 않음"]));
    expect(table("| 언제 | `optionQuantity` |").map(row => row.slice(1))).toEqual((contract.reading.rows as { times: unknown; listingQuantity: unknown }[]).map(row => [row.times === null ? "null" : row.times === 1 ? "저장한 수" : "저장한 수 × 그 배수", row.listingQuantity === null ? "null" : "저장한 수"]));
    // COPY "상품 연결의 수량 배수"의 글에서 옮겼다.
    expect(contract.screen.differs.replace("{optionQuantity}", "{내 판매 옵션 수량}").replace("{listingQuantity}", "{n}")).toBe("{내 판매 옵션 수량}개(판매처 주문 {n}개)");
  });
});

describe("칸의 모양", () => {
  const guards = (schemas.OrderItem.allOf as Row[]).filter(row => "x-quantity-unit-guard" in row);
  const pair = ajv.compile({ $schema: "https://json-schema.org/draft/2020-12/schema", properties: { optionQuantity: schemas.OrderItem.properties.optionQuantity, listingQuantity: schemas.OrderItem.properties.listingQuantity }, allOf: guards });
  it("두 칸은 함께 있거나 함께 없고, 둘 다 null일 수 없다", () => {
    expect(guards).toHaveLength(2);
    for (const value of [{}, { optionQuantity: 2, listingQuantity: 1 }, { optionQuantity: 2, listingQuantity: null }, { optionQuantity: null, listingQuantity: 1 }]) expect(pair(value), JSON.stringify(value)).toBe(true);
    for (const value of [{ optionQuantity: 2 }, { listingQuantity: 1 }, { optionQuantity: null, listingQuantity: null }, { optionQuantity: 0, listingQuantity: 1 }, { optionQuantity: 2, listingQuantity: 1.5 }]) expect(pair(value), JSON.stringify(value)).toBe(false);
  });
  it("새 칸은 선택이고 옛 칸은 모양이 그대로다", () => {
    for (const [name, added] of [["OrderItem", ["optionQuantity", "listingQuantity"]], ["BatchLine", ["optionQuantity"]]] as const) {
      expect(schemas[name].required).toContain("quantity");
      expect(schemas[name].properties.quantity).toMatchObject({ type: "integer", minimum: 1 });
      for (const field of added) { expect(schemas[name].required).not.toContain(field); expect(schemas[name].properties[field]).toMatchObject({ type: ["integer", "null"], minimum: 1 }); }
    }
    expect(schemas.BatchLine.properties.listingQuantity).toBeUndefined();
  });
  it("발주 줄은 새 칸이 없는 옛 응답과 null을 모두 받는다", () => {
    const line = { orderItemId: "o1", productId: "p1", salesOptionId: "s1", productName: "감귤", optionName: "3kg", quantity: 1, included: true, exclusionReason: null, revision: 1 };
    const check = part("BatchLine");
    for (const value of [line, { ...line, optionQuantity: 2 }, { ...line, optionQuantity: null }]) expect(check(value), JSON.stringify(check.errors)).toBe(true);
    for (const value of [{ ...line, optionQuantity: 0 }, { ...line, optionQuantity: "2" }, { ...line, listingQuantity: 1 }]) expect(check(value)).toBe(false);
  });
  it("홈의 발주 수량은 새 칸 없이 null을 받는다", () => {
    expect(schemas.HomeProductDispatchRow.properties.quantity).toMatchObject({ type: ["integer", "null"], minimum: 1 });
    expect(schemas.HomeProductDispatchRow.properties.optionQuantity).toBeUndefined();
    expect(Object.keys(contract.whyNewFields)).toEqual(["OrderItem", "BatchLine", "HomeProductDispatchRow"]);
  });
});

describe("주문 추가와 켜는 순서", () => {
  it("배수와 가격은 있는 조회에서 읽는다(T277-331)", () => {
    const add = contract.orderAdd, list = operations(api).find(row => row.operationId === add.operation)!;
    expect(list.parameters!.map(row => row.name)).toContain(add.query);
    for (const at of [add.multiplier, add.price] as string[]) { const [name, field] = at.split(".") as [string, string]; expect(schemas[name].properties[field], at).toBeTypeOf("object"); expect(reaches(reached, add.operation, at)).toBe(true); }
    expect([add.multiplier, unitOf(add.multiplier)?.unit, add.screen]).toEqual(["Listing.quantityMultiplier", "multiplier", "T277-331"]);
    const { multiplier, price, amounts } = add.example as { multiplier: number; price: number; amounts: Record<string, number | null> };
    for (const [quantity, amount] of Object.entries(amounts)) expect(Number(quantity) % multiplier ? null : price * Number(quantity) / multiplier, quantity).toBe(amount);
    expect([multiplier, price, amounts]).toEqual([2, 18000, { 2: 18000, 3: null, 4: 36000 }]);
  });
  it("배수를 만드는 쓰기는 읽는 서버와 화면 뒤에 켠다", () => {
    const steps = contract.enableOrder as { step: string; cards: string[] }[];
    expect(steps.map(row => row.step)).toEqual(["contract", "storage", "server_read", "web", "server_writes", "order_add"]);
    const written = section.slice(section.indexOf("### 켜는 순서")).split("\n").filter(line => /^\d\. /.test(line));
    expect(written.map(line => line.match(/T277-\d+/g))).toEqual(steps.map(row => row.cards));
    expect(section).toContain("null이나 1로 채우지 않는다");
    expect(contract.beforeReady.keepClosed).toEqual(["connectMappingLine", "confirmMappingLine", "주문을 등록하는 서버"]);
  });
  it("연결 줄 계약이 이 계약을 가리킨다", () => {
    const mapping = api["x-mapping-line-contract"];
    expect(mapping.multiplier.otherQuantities).toContain("x-quantity-unit-contract");
    expect(mapping.multiplier.readFrom).toContain("발주한 주문은 발주 줄에 남긴 배수다");
  });
});
