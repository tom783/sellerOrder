import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { operations, quantityFields, reachedSchemas, reaches } from "./fixtures/quantity-fields.ts";

// T277-322·346 수량의 단위. 명세 구조만 본다. 서버·DB·화면을 실행하지 않는다.
// 읽는 차례와 화면의 글은 등록부를 읽어 푸는 참조 함수로 본다. 기대값은 기획의 답(R466·R468·R475·R478)에서 옮겨 여기에 따로 적었다.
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
const sourceWords: Record<string, string> = { reading: "읽는 차례", own_line: "확정한 줄에 남긴 배수", batch_line: "읽는 차례(그 발주서의 줄)", notice_line: "읽는 차례(공급처가 받은 줄)", order_link: "주문의 연결", published: "게시할 때 고정", applied: "다시 곱하지 않음", none: "곱하지 않음", line_now: "그 줄의 지금 연결" };

function resolve(input: Input): Result {
  const facts: Row = { unit: input.unit, line: typeof input.line === "number" ? "known" : input.line, linked: input.linked, order: typeof input.order === "number" ? "known" : input.order };
  const row = (contract.reading.rows as { when: Row; times: number | string | null; listingQuantity: string | null }[]).find(item => Object.entries(item.when).every(([key, value]) => facts[key] === value))!;
  const times = row.times === "line" ? input.line as number : row.times === "order" ? input.order as number : row.times as number | null;
  return { optionQuantity: times === null ? null : input.quantity * times, listingQuantity: row.listingQuantity === null ? null : input.quantity };
}
function screen({ optionQuantity, listingQuantity }: Result): string {
  const text: string = optionQuantity === null ? contract.screen.unknown : listingQuantity !== null && listingQuantity !== optionQuantity ? contract.screen.differs : contract.screen.same;
  return text.replace("{optionQuantity}", String(optionQuantity)).replace("{listingQuantity}", String(listingQuantity));
}

/** 더한 수. 하나라도 모르면 합도 모른다. */
function total(orders: Result[]): string {
  const { unknownWhen, text } = contract.screen.sum, values = orders.map(order => order.optionQuantity);
  if (unknownWhen === "any_unknown" && values.includes(null)) return contract.screen[text];
  return contract.screen.same.replace("{optionQuantity}", String(values.reduce<number>((sum, value) => sum + (value ?? 0), 0)));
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
    for (const row of fields) expect([...row.operations].sort(), row.at[0]).toEqual(names.filter(name => row.at.some(at => reaches(reached, name, at))).sort());
  });
});

describe("R466: 내 판매 옵션을 말하는 수", () => {
  it("칸마다 단위와 배수를 읽는 곳이 기획의 답과 같다", () => {
    const expected: [string, string, string][] = [
      ["OrderItem.optionQuantity", "sale_option", "reading"], ["OrderItem.listingQuantity", "listing", "none"], ["OrderItem.quantity", "as_stored", "none"],
      ["BatchLine.optionQuantity", "sale_option", "batch_line"], ["BatchLine.quantity", "as_stored", "none"],
      ["HomeProductDispatchRow.quantity", "sale_option", "batch_line"], ["HomeProductDispatches.items[].quantity", "sale_option", "batch_line"],
      ["ClaimManualMessage.optionQuantity", "sale_option", "notice_line"], ["ClaimManualMessage.listingQuantity", "listing", "none"], ["NormalizedOrder.quantity", "listing", "none"], ["PublicSubmissionLine.quantity", "listing", "none"],
      ["ImportRow.optionQuantity", "sale_option", "line_now"], ["ImportRow.quantityChangedFrom", "sale_option", "line_now"], ["ImportRow.listingQuantity", "listing", "none"], ["IntakeDraftLine.quantity", "by_intake", "none"], ["IntakeLine.quantity", "by_intake", "none"], ["ImportRowValues.quantity", "by_intake", "none"],
      ["AIResult.output.quantity", "sale_option", "applied"], ["OptionInventory.quantity", "sale_option", "applied"], ["InventoryLedgerEntry.quantity", "sale_option", "applied"],
      ["HomeTask.recommendedOrderQuantity", "sale_option", "applied"], ["InventoryReturnInput.goodQuantity", "sale_option", "applied"],
      ["TradeOrderLine.quantity", "partner_option", "published"], ["TradeOrderDetailLine.quantity", "partner_option", "published"], ["SalesOption.components[].quantity", "sku", "none"],
    ];
    for (const [at, unit, multiplier] of expected) expect([unitOf(at)?.unit, unitOf(at)?.multiplier], at).toEqual([unit, multiplier]);
  });
  it("연결의 배수와 거래처 배수를 섞지 않는다", () => {
    const partner = /^(SupplyProduct|TradeSupply|HomeTaskSupplyLink|ProductOrderSettingsCost)/;
    const multipliers = fields.filter(row => /multiplier$/.test(row.unit)).flatMap(row => row.at.map(at => [at, row.unit] as const));
    expect(multipliers.map(([at]) => at).sort()).toEqual(quantityFields(api).filter(name => /multiplier$/i.test(name)));
    for (const [at, unit] of multipliers) expect(unit, at).toBe(partner.test(at) ? "partner_multiplier" : "multiplier");
  });
  it("칸이 따로 없는 수도 빠짐없이 정하고 API.md와 같다", () => {
    const derived = contract.derived as { what: string; at: string; value: string; multiplier: string; card: string | null }[];
    expect(derived.map(row => [row.what, row.multiplier, row.card])).toEqual([
      ["발주 양식의 주문 수량", "order_link", "T277-321"], ["발주 양식의 낱개 수량", "order_link", "T277-321"], ["직접 전할 문구의 개수", "notice_line", "T277-330"], ["송금할 금액", "own_line", "T277-115"],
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
    expect(contract.intakeStored.excelCorrection.pickedWhen).toBe("salesOptionId가 있고 지금 값과 다름");
  });
  const listing = { unit: "listing", quantity: 1, line: "none", linked: true, order: 2 } as const, direct = { ...listing, unit: "sale_option", quantity: 2 } as const;
  const cases: [string, Input, Result, string][] = [
    ["배수 2인 판매처 주문 1개(SCN-MAP-11)", listing, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["배수 1이면 두 수가 같다", { ...listing, quantity: 3, order: 1 }, { optionQuantity: 3, listingQuantity: 3 }, "3개"],
    ["연결되지 않으면 판매처 주문 수량", { ...listing, linked: false, order: "unread" }, { optionQuantity: 1, listingQuantity: 1 }, "1개"],
    ["직접 입력은 연결이 차 있어도 곱하지 않는다(R468)", direct, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["직접 입력은 발주 줄에 배수가 있어도 곱하지 않는다", { ...direct, line: 2 }, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["직접 입력은 배수를 읽지 못해도 안다", { ...direct, line: "unread", order: "unread" }, { optionQuantity: 2, listingQuantity: null }, "2개"],
    ["발주한 뒤 배수를 3으로 바꿔도 그대로", { ...listing, line: 2, order: 3 }, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["발주한 뒤 연결을 해제해도 그대로", { ...listing, line: 2, linked: false, order: "unread" }, { optionQuantity: 2, listingQuantity: 1 }, "2개(판매처 주문 1개)"],
    ["배수 1로 발주한 뒤 연결을 배수 2로 바꿔도 그대로", { ...listing, line: 1 }, { optionQuantity: 1, listingQuantity: 1 }, "1개"],
    ["연결됐는데 배수를 모르면 1로 보지 않는다", { ...listing, order: "unread" }, { optionQuantity: null, listingQuantity: 1 }, "수량 확인 못 함(판매처 주문 1개)"],
    ["확정한 줄의 배수를 모르면 지금 연결로 읽지 않는다", { ...listing, line: "unread" }, { optionQuantity: null, listingQuantity: 1 }, "수량 확인 못 함(판매처 주문 1개)"],
  ];
  it.each(cases)("%s", (_, input, result, text) => {
    expect(resolve(input)).toEqual(result);
    expect(screen(result)).toBe(text);
  });
  it("등록부의 사례가 읽는 차례와 맞고 API.md의 표와 같다", () => {
    const rows = contract.cases as (Result & { name: string; input: Input; text: string })[];
    for (const row of rows) { const result = resolve(row.input); expect({ ...result, text: screen(result) }, row.name).toEqual({ optionQuantity: row.optionQuantity, listingQuantity: row.listingQuantity, text: row.text }); }
    expect(table("| 사례 | `quantity` |")).toEqual(rows.map(row => [row.name, String(row.input.quantity), String(row.optionQuantity), String(row.listingQuantity), row.text]));
    expect(table("| 언제 | `optionQuantity` |").map(row => row.slice(1))).toEqual((contract.reading.rows as { times: unknown; listingQuantity: unknown }[]).map(row => [row.times === null ? "null" : row.times === 1 ? "저장한 수" : "저장한 수 × 그 배수", row.listingQuantity === null ? "null" : "저장한 수"]));
    // COPY "상품 연결의 수량 배수"의 글에서 옮겼다.
    expect(contract.screen.differs.replace("{optionQuantity}", "{내 판매 옵션 수량}").replace("{listingQuantity}", "{n}")).toBe("{내 판매 옵션 수량}개(판매처 주문 {n}개)");
  });
});

describe("어느 줄의 배수를 읽나", () => {
  interface Line {
    open?: boolean; frozen?: boolean; saved?: number; template?: "included" | "omitted";
    exclusion?: "at_freeze" | "before_first_send" | "after_first_send";
    endedBeforeFreeze?: boolean; endedBeforeDelivery?: boolean; sent?: boolean; deliveredAt?: number;
    otherRun?: boolean; read?: boolean; item?: string; snapshotQuantity?: number;
  }
  type Source = "order" | "line" | "unknown";
  interface Situation { name: string; reader: "order" | "batch" | "notice"; state?: string; lines: Line[]; from: Source }
  interface Rule { when: Row; pick: string; from: Source; name: string }
  const { whichLine, lineCases, situations, history, noticeActualQuantity, noticeWithoutDelivery } = contract.reading as {
    whichLine: Record<"order" | "notice", Rule[]> & { columns: { skipOpenLineWhen: string } };
    lineCases: Rule[];
    situations: Situation[];
    history: { when: Row; known: string; unknown: string; countedIn: string[]; visibility: string; field: string; quantityField: string };
    noticeActualQuantity: { source: string; legacySnapshot: string };
    noticeWithoutDelivery: { pick: string; optionQuantity: null; createTask: boolean; existingMessageOnly: boolean; listingQuantity: string };
  };
  const matches = (when: Row, facts: Row) => Object.entries(when).every(([key, value]) => facts[key] === value);
  const first = (rules: Rule[], facts: Row) => rules.find(rule => matches(rule.when, facts))!;

  function lineFacts(line: Line) {
    const hasTemplate = line.template !== undefined;
    const excludedAtFreeze = hasTemplate ? line.template === "omitted" : line.exclusion === "at_freeze";
    const excludedBetweenFreezeAndFirstSend = line.exclusion === "before_first_send";
    const endedBeforeFreeze = line.endedBeforeFreeze ?? false;
    const sent = !!line.sent && !excludedAtFreeze && (hasTemplate || !excludedBetweenFreezeAndFirstSend)
      && !endedBeforeFreeze && !line.endedBeforeDelivery;
    return { line: "some", frozen: line.frozen ?? false, hasTemplate, excludedAtFreeze, excludedBetweenFreezeAndFirstSend, endedBeforeFreeze, sent };
  }
  const plannedOnly = (line: Line) => matches(history.when, lineFacts(line));

  /** 실제 전달 사건이 있는 줄만 고른다. fixture의 줄은 생성 순서다. */
  function chosen({ reader, state, lines }: Situation): { line?: Line; pick: string } {
    if (reader === "batch") return { pick: "batch", line: lines.find(line => line.read) };
    const mine = lines.filter(line => !line.otherRun);
    const open = mine.find(line => line.open && (whichLine.columns.skipOpenLineWhen !== "history.when" || !plannedOnly(line)));
    const sent = mine.filter(line => lineFacts(line).sent).at(-1);
    const anySent = lines.filter(line => lineFacts(line).sent).toSorted((a, b) => (a.deliveredAt ?? 0) - (b.deliveredAt ?? 0)).at(-1);
    const facts = {
      openLine: !!open, beforeDispatch: ["신규", "매칭필요", "발주대기", "발주보류"].includes(state!),
      sentLine: !!sent, sentLineOfAnyRun: !!anySent,
      onlyExcludedBeforeFirstSend: lines.some(plannedOnly) && !open,
    };
    let { pick } = first(whichLine[reader], facts);
    if (pick === "same_as_order") ({ pick } = first(whichLine.order, facts));
    return { pick, line: ({ open, last_sent: sent, last_sent_of_any_run: anySent } as Record<string, Line | undefined>)[pick] };
  }

  function read(situation: Situation, order: number | "unread", missing = false, unit: Input["unit"] = "listing") {
    const { line, pick } = chosen(situation);
    if (pick === noticeWithoutDelivery.pick) return {
      from: "unknown", result: { optionQuantity: noticeWithoutDelivery.optionQuantity, listingQuantity: unit === "listing" ? 1 : null },
      item: null, planned: false,
    };
    const multiplier = missing ? undefined : line?.saved;
    const { from } = first(lineCases, line ? { ...lineFacts(line), saved: multiplier !== undefined } : { line: "none" });
    const result = resolve({ unit, quantity: 1, linked: true, order, line: from === "order" ? "none" : from === "unknown" ? "unread" : multiplier! });
    if (pick === "last_sent_of_any_run" && result.optionQuantity === null && line?.template === "included"
      && noticeActualQuantity.legacySnapshot === "batch_template_line_snapshots.order_quantity_text") result.optionQuantity = line.snapshotQuantity ?? null;
    return { from, result, item: pick === "last_sent_of_any_run" ? line?.item ?? null : null, planned: situation.reader === "batch" && !!line && plannedOnly(line) };
  }

  // 기대값은 DB §16.5와 R492에서 옮겼다. 등록부의 조건을 읽어 계산한 결과와 따로 대조한다.
  const expected: Record<string, Source> = {
    "발주 줄이 없음": "order", "확정 전 발주서에 든 줄": "order", "확정할 때 제외된 줄": "order", "확정한 줄(보내는 중, 전달 실패, 보냄)": "line",
    "끝난 줄과 확정 전의 열린 줄이 함께 있음": "order", "끝난 줄과 확정한 열린 줄이 함께 있음": "line", "끝난 줄만 있고 아직 보낼 주문(전달 실패 뒤 연결을 바꿈, 품절 뒤 대체 공급처)": "order",
    "끝난 줄만 있고 이미 보낸 주문(보낸 뒤 취소)": "line", "보내지 않고 끝난 주문": "order", "교환 재발송을 아직 확정하지 않음": "order", "교환 재발송을 확정함": "line",
    "발주 내역에서 확정 전 발주서의 줄": "order", "발주 내역에서 확정할 때 제외된 줄": "order", "발주 내역에서 양식 고정본 없이 확정한 뒤 첫 전송 전에 제외된 줄": "line",
    "발주 내역에서 양식 고정본에 빠진 줄": "order", "발주 내역에서 양식 고정본에 포함됐고 확정 뒤 끝난 줄": "line",
    "발주 내역에서 확정하기 전에 끝난 줄": "order", "발주 내역에서 확정한 줄. 끝났어도 같음": "line", "주문에서 확정 뒤 첫 전송 전에 제외된 줄만 열려 있음": "order",
    "전할 문구에서 공급처가 받은 줄. 그 뒤 새 줄이 생겼어도 같음": "line", "전할 문구에서 받은 줄이 없고 확정 뒤 첫 전송 전에 제외된 줄만 남음": "unknown",
    "전할 문구인데 받은 줄이 없고 확정한 줄이 열려 있음(전달 실패)": "line",
  };
  it("경우마다 읽는 곳이 하나이고, 그곳에서 읽지 못할 때만 모름이다", () => {
    expect(situations.map(row => [row.name, row.from])).toEqual(Object.entries(expected));
    for (const row of situations) {
      const from = expected[row.name];
      expect(read(row, 3), row.name).toMatchObject({ from, result: { optionQuantity: from === "order" ? 3 : from === "line" ? 2 : null } });
      expect((from === "order" ? read(row, "unread") : read(row, 3, true)).result, `${row.name}: 배수가 없음`).toEqual({ optionQuantity: null, listingQuantity: 1 });
      if (from === "line") expect(read(row, "unread").result.optionQuantity, `${row.name}: 주문의 연결은 보지 않는다`).toBe(2);
      expect(read(row, "unread", true, "sale_option").result, `${row.name}: 직접 고른 주문`).toEqual({ optionQuantity: from === "unknown" ? null : 1, listingQuantity: null });
    }
  });
  it("확정 전 발주서에 든 배수 2, 주문 1개는 2개다", () => {
    for (const name of ["확정 전 발주서에 든 줄", "발주 내역에서 확정 전 발주서의 줄"]) expect(screen(read(situations.find(row => row.name === name)!, 2).result), name).toBe("2개(판매처 주문 1개)");
  });

  const excluded: Line = { frozen: true, open: true, exclusion: "before_first_send", saved: 2, read: true };
  const batch = (line: Line): Situation => ({ name: "발주 이력", reader: "batch", lines: [{ ...line, read: true }], from: "line" });
  const notice = (...lines: Line[]): Situation => ({ name: "전할 문구", reader: "notice", lines, state: "발주대기", from: "line" });

  it("R492: 예정 수량은 그 차수의 이력에서만 읽고 모르면 현재 연결로 채우지 않는다", () => {
    const known = read(batch(excluded), 3);
    const unknown = read(batch(excluded), 3, true);
    expect(known).toMatchObject({ planned: true, result: { optionQuantity: 2 } });
    expect(unknown).toMatchObject({ planned: true, result: { optionQuantity: null } });
    expect(history.known.replace("{optionQuantity}", String(known.result.optionQuantity))).toBe("전송 전 제외 · 확정 당시 예정 수량 2개");
    expect(history.unknown).toBe("전송 전 제외 · 수량 확인 못 함");
    expect(history).toMatchObject({ field: "BatchLine.excludedBeforeFirstSend", quantityField: "BatchLine.optionQuantity", visibility: "existing_history_only", countedIn: [] });
    const valid = { frozen: true, read: true, sent: true, saved: 4 };
    const group = [valid, excluded].filter(line => lineFacts(line).sent).map(line => read(batch(line), 3).result);
    expect(total(group)).toBe("4개");
    expect(total([read(batch(valid), 3, true).result])).toBe("수량 확인 못 함");
    expect(read({ ...batch(excluded), reader: "order", state: "발주대기" }, 3).result.optionQuantity).toBe(3);
    expect(read(batch(excluded), 3, true, "sale_option").result.optionQuantity).toBe(1);
  });
  it.each<[string, Line, number]>([
    ["확정 전", { ...excluded, frozen: false }, 3],
    ["확정할 때 이미 제외", { ...excluded, exclusion: "at_freeze" }, 3],
    ["확정과 같거나 앞서 종료", { ...excluded, endedBeforeFreeze: true }, 3],
    ["고정본에 누락", { ...excluded, template: "omitted" }, 3],
    ["고정본에 포함, 확정 뒤 종료", { ...excluded, template: "included", endedBeforeDelivery: true }, 2],
    ["첫 전송 이후 제외", { ...excluded, exclusion: "after_first_send", sent: true }, 2],
  ])("이력에서 %s 줄은 R492 예정 수량으로 표시하지 않는다", (_, line, quantity) => {
    expect(read(batch(line), 3)).toMatchObject({ planned: false, result: { optionQuantity: quantity } });
  });

  it("R492: 전달된 다른 차수가 없으면 문구의 수량은 건이며 제외만으로 할 일을 열지 않는다", () => {
    const excludedInSentBatch = { ...excluded, sent: true };
    const value = read(notice(excludedInSentBatch), 3);
    expect(value).toMatchObject({ item: null, result: { optionQuantity: null, listingQuantity: 1 } });
    expect(read(notice(excluded), 3, false, "sale_option").result).toEqual({ optionQuantity: null, listingQuantity: null });
    expect(read(notice(excluded, { open: true }), 3).result.optionQuantity).toBe(3);
    expect(noticeWithoutDelivery).toMatchObject({ createTask: false, existingMessageOnly: true, listingQuantity: "seller_screen_only" });
    for (const sentence of Object.values(contract.unknown.notice.sentences) as string[]) expect(sentence).toMatch(/ 건[에은]/);
  });
  it("R492: 실제로 받은 마지막 같은 줄의 품목명과 수량을 쓰고 다른 줄이나 현재 연결로 채우지 않는다", () => {
    const earlier = { frozen: true, sent: true, deliveredAt: 4, saved: 7, item: "먼저 받은 품목" };
    const latest = { frozen: true, sent: true, deliveredAt: 5, otherRun: true, saved: 4, item: "마지막 받은 품목", exclusion: "after_first_send" } as const;
    const endedTooSoon = { ...earlier, deliveredAt: 6, endedBeforeDelivery: true, item: "보내기 전 종료" };
    expect(noticeActualQuantity.source).toBe("same_delivered_line_as_item_name");
    const message = notice(latest, earlier, endedTooSoon, excluded);
    expect(read(message, 3)).toMatchObject({ item: "마지막 받은 품목", result: { optionQuantity: 4 } });
    expect(read(message, 3, true)).toMatchObject({ item: "마지막 받은 품목", result: { optionQuantity: null, listingQuantity: 1 } });
    expect(read(message, 3, true, "sale_option").result).toEqual({ optionQuantity: 1, listingQuantity: null });
    const savedInTemplate = { ...latest, template: "included", snapshotQuantity: 6 } as const;
    expect(read(notice(earlier, savedInTemplate, excluded), 3, true)).toMatchObject({ item: "마지막 받은 품목", result: { optionQuantity: 6 } });
    expect(read(notice(earlier, { ...savedInTemplate, template: "omitted" }, excluded), 3)).toMatchObject({ item: "먼저 받은 품목", result: { optionQuantity: 7 } });
  });

  it("API.md의 표가 등록부와 같고, 쓰는 스키마가 모두 이 표를 가리킨다", () => {
    const words = { order: "주문의 연결", line: "그 줄에 남긴 배수", unknown: "모름" };
    expect(table("| 고른 줄 | 읽는 곳 |")).toEqual(lineCases.map(row => [row.name, words[row.from]]));
    expect(table("| 경우 | 읽는 곳 |")).toEqual(situations.map(row => {
      const example = read(row, 3);
      if (example.from === "unknown") return [row.name, "모름", "건", "건", "건"];
      return [row.name, words[row.from], example.planned ? "확정 당시 예정 수량" : "저장한 수 × 그 배수",
        chosen(row).pick === "last_sent_of_any_run" ? "그 줄 양식 고정본의 실제 주문 수량 또는 모름" : "모름", "저장한 수"];
    }));
    for (const [name, field] of [["OrderItem", "optionQuantity"], ["BatchLine", "optionQuantity"], ["HomeProductDispatchRow", "quantity"]] as const) expect(schemas[name].properties[field].description, name).toContain("x-quantity-unit-contract.reading");
  });
  it("R492의 표시 문구가 COPY와 같고 공개 응답은 제외된 줄의 수량과 표시 칸을 함께 받는다", () => {
    const copy = readFileSync(new URL("../../../docs/COPY.md", import.meta.url), "utf8");
    const plannedCopy = copy.split("\n").find(line => line.includes("첫 전송 전에 제외된 줄의 수량(R492)"))!;
    expect(plannedCopy).toContain(history.known.replace("{optionQuantity}", "{n}"));
    expect(plannedCopy).toContain("수량 자리에 “수량 확인 못 함”");
    expect(section).toContain(history.known.replace("{optionQuantity}", "2"));
    expect(section).toContain(history.unknown);
    const check = part("BatchLine");
    const legacy = { orderItemId: "o", productId: "p", salesOptionId: "s", productName: "감귤", optionName: "", quantity: 1, included: false, exclusionReason: "CLAIM_OPEN", revision: 1 };
    for (const value of [legacy, { ...legacy, excludedBeforeFirstSend: true, optionQuantity: 2 }, { ...legacy, excludedBeforeFirstSend: true, optionQuantity: null }])
      expect(check(value), JSON.stringify(check.errors)).toBe(true);
    for (const value of [{ ...legacy, excludedBeforeFirstSend: true }, { ...legacy, excludedBeforeFirstSend: false, optionQuantity: 2 },
      { ...legacy, included: true, exclusionReason: null, excludedBeforeFirstSend: true, optionQuantity: 2 }])
      expect(check(value), JSON.stringify(value)).toBe(false);
  });
});

describe("배수를 읽지 못한 주문 (R478)", () => {
  const { unknown, screen: words } = contract, home = api["x-home-v2-contract"];
  it("주문 하나는 판매처 주문 수를 함께, 합은 하나라도 모르면 확인 못 함으로 보인다", () => {
    const known = { optionQuantity: 2, listingQuantity: 1 }, missing = { optionQuantity: null, listingQuantity: 1 };
    expect([total([known, known]), total([known, missing]), total([missing])]).toEqual(["4개", "수량 확인 못 함", "수량 확인 못 함"]);
    for (const at of words.unknownAloneAt as string[]) { const [name, field] = at.split(".") as [string, string]; expect(schemas[name].properties[field].type, at).toContain("null"); expect(schemas[name].properties[field].description, at).toContain(`"${words.unknownAlone}"`); }
    for (const name of ["OrderItem", "ImportRow"]) expect(JSON.stringify(schemas[name].properties), name).toContain("수량 확인 못 함(판매처 주문 {listingQuantity}개)");
  });
  it("보내지 않은 주문은 그 주문만 빼고 매칭 필요로, 보낸 주문은 글만 바꾼다", () => {
    expect(unknown.beforeSent).toMatchObject({ state: "매칭필요", scope: "this_order_only", othersInBatch: "sent", label: "수량을 확인하지 못해 보내지 않음", guide: "연결한 수량을 확인하지 못했어요. 연결을 해제하고 다시 연결해 주세요" });
    expect(unknown.afterUnlink).toMatchObject({ clears: ["order_items.sale_option_id", "order_items.mapping_rule_id"], countedIn: [], connectionIssue: "absent", optionQuantity: "listing_quantity" });
    expect(unknown.afterSent).toEqual({ state: "unchanged", excludedReason: null, task: null, text: true });
    const { excludedReason, exclusionReason, label, guide: text } = unknown.beforeSent;
    expect(home.excludedOrders.reasons).toContainEqual({ reason: excludedReason, order: 6, ended: false, label });
    expect(schemas.BatchLine.properties.exclusionReason.anyOf[0].enum).toContain(exclusionReason);
    expect(api["x-supplier-template-contract"].reasonPresentation[exclusionReason]).toBe(label);
    expect(guide.split("\n").find(line => line.startsWith(`| ${exclusionReason} |`))).toContain(`\`${excludedReason}\``);
    for (const value of [`"${label}"(\`${excludedReason}\`, 발주서 줄은 \`${exclusionReason}\`)`, `"${text}"`]) expect(section).toContain(value);
    expect(schemas.HomeTaskDetail.properties.connectionIssue.description).toContain(text);
    for (const operation of unknown.fixedBy) expect(operations(api).map(row => row.operationId)).toContain(operation);
  });
  it("빠진 까닭은 상품을 알고 갈 할 일이 있어야 하고, 발송 확인에 답한 뒤의 까닭에도 있다", () => {
    const row = { displayName: "감귤", productId: "p1", reason: "quantity_unknown", orderCount: 1, taskState: "available", taskId: "t1" }, check = part("HomeExcludedOrderRow"), next = part("ShipCheckNext");
    for (const value of [row, { ...row, taskState: "uncollected", taskId: null }]) expect(check(value), JSON.stringify(check.errors)).toBe(true);
    for (const value of [{ ...row, productId: null }, { ...row, taskState: "none", taskId: null }]) expect(check(value)).toBe(false);
    expect(next({ kind: "blocked", reason: "quantity_unknown" }), JSON.stringify(next.errors)).toBe(true);
  });
  it("할 일은 내 상품에 연결된 연결 필요이고 기다리는 주문 수를 함께 준다", () => {
    const task = { id: "t1", processingAction: "mapping_reconfirmation", taskKind: "mapping_reconfirmation", category: "발주·상품", group: "connection_inventory", state: "확인 필요", urgent: false, dueAt: null, badgeKind: "connection_required", relation: "product", detail: { connectionIssue: "quantity_unknown", waitingOrderCount: 1, earliestShippingDeadline: null } };
    // 다른 필수 칸은 home-v2.contract.test.ts가 본다. 여기서는 새 칸이 걸리는 조건만 푼다.
    const clauses = (schemas.HomeTask.allOf as Row[]).filter(row => "x-quantity-unit-guard" in row || JSON.stringify(row).includes("waitingOrderCount"));
    expect(clauses).toHaveLength(3);
    const check = ajv.compile({ $schema: "https://json-schema.org/draft/2020-12/schema", allOf: clauses.map((_, index) => ({ $ref: `${root}#/components/schemas/HomeTask/allOf/${(schemas.HomeTask.allOf as Row[]).indexOf(clauses[index]!)}` })) });
    expect(check(task), JSON.stringify(check.errors)).toBe(true);
    for (const value of [{ ...task, badgeKind: "connection_check" }, { ...task, badgeKind: null }, { ...task, relation: "listing" }]) expect(check(value), JSON.stringify(value)).toBe(false);
    const detail = part("HomeTaskDetail");
    expect([detail(task.detail), detail({ ...task.detail, connectionIssue: "other" }), detail({ ...task.detail, connectionIssue: null })]).toEqual([true, false, false]);
    expect(schemas.HomeTaskDetail.required ?? []).not.toContain("connectionIssue");
  });
  it("저장, 화면, 서버의 순서로 켜고 그 전에는 새 값을 보내지 않는다", () => {
    expect(unknown.enableOrder).toEqual(["storage", "web", "server"]);
    expect(Object.keys(unknown.oldWeb)).toEqual(["HomeExcludedReason", "BatchLine.exclusionReason", "HomeTaskDetail.connectionIssue"]);
    expect(section).toContain("저장, 화면, 서버의 순서다"); expect(section).toContain("그 전에는 세 값을 보내지 않는다");
  });
  it("판매 현황의 차액은 공급가를 계산한 판매끼리만 낸다", () => {
    expect(schemas.Revenue.properties.salesLessSupplyCost["x-db-source"]).toContain("공급가를 계산한 동일 판매 부분집합");
    expect(contract.revenue).toMatchObject({ unknownMultiplier: "missingCostSaleCount", label: "공급가를 모르는 판매 {n}건 제외" });
    expect(schemas.Revenue.properties.missingCostSaleCount).toMatchObject({ type: "integer" });
  });
});

describe("전할 문구의 수량을 모를 때 (R480, T277-341)", () => {
  const notice = contract.unknown.notice, description = api.paths["/claims/{claimId}/manual-message"].get.description as string, check = part("ClaimManualMessage");
  const old = { message: "문구", supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending" };
  it("아는 때, 모르는 때, 옛 서버의 답을 모두 받고 값으로 가른다", () => {
    for (const patch of [{}, { optionQuantity: 2, listingQuantity: 1 }, { optionQuantity: 1, listingQuantity: 1 }, { optionQuantity: 2, listingQuantity: null }, { optionQuantity: null, listingQuantity: 1 }, { optionQuantity: null, listingQuantity: null }]) expect(check({ ...old, ...patch }), JSON.stringify([patch, check.errors])).toBe(true);
    for (const patch of [{ optionQuantity: 2 }, { listingQuantity: 1 }, { optionQuantity: null }, { optionQuantity: 0, listingQuantity: 1 }]) expect(check({ ...old, ...patch }), JSON.stringify(patch)).toBe(false);
    expect(schemas.ClaimManualMessage.required).toEqual(["message", "supplierContact", "supplierContactUnavailableReason"]);
    expect(notice.values).toEqual({ number: "앎", null: "모름", absent: "이 값을 내지 않는 옛 서버. 모름이 아니다" });
    expect(schemas.ClaimManualMessage.properties.optionQuantity.description).toContain("필드가 없으면 모름이 아니라 이 값을 내지 않는 옛 서버");
  });
  it("모를 때의 문장 넷과 문구 위의 두 줄이 R480의 답과 글자까지 같다", () => {
    // R480의 답에서 옮겼다. 계약에서 읽은 값과 비교한다.
    expect(notice.sentences).toEqual({
      stop: "주문 {주문번호} {상품} {판매 옵션} 건에 취소 요청이 왔습니다", stopEnded: "주문 {주문번호} {상품} {판매 옵션} 건은 취소됐습니다",
      collection: "주문 {주문번호} {상품} {판매 옵션} 건에 반품 요청이 왔습니다", resume: "출고 중지를 부탁드린 주문 {주문번호} {상품} {판매 옵션} 건은 취소가 없어졌습니다" });
    expect(notice.above).toEqual(["수량 확인 못 함(판매처 주문 {listingQuantity}개)", "보낸 수량을 확인하지 못해 문구에서 뺐어요. 필요하면 적어서 보내 주세요"]);
    for (const text of Object.values(notice.sentences) as string[]) { expect(text).not.toMatch(/\{n\}|수량/); for (const place of [description, guide]) expect(place).toContain(`"${text}"`); }
    for (const text of notice.above as string[]) { expect(schemas.ClaimManualMessage.properties.optionQuantity.description).toContain(`"${text}"`); expect(section).toContain(`"${text.replace("{listingQuantity}", "{n}")}"`); }
    expect(notice.neverInMessage).toBe("listingQuantity");
  });
  it("연결되지 않은 주문은 판매처 주문 수량이고 모름이 아니다", () => {
    expect(resolve({ unit: "listing", quantity: 3, line: "none", linked: false, order: "unread" })).toEqual({ optionQuantity: 3, listingQuantity: 3 });
    expect(description).toContain("연결되지 않은 주문이면 판매처 주문 수량이다(R466)");
  });
});

describe("엑셀 줄 확인 (R478)", () => {
  interface Line { unit: Input["unit"]; quantity: number; linked: boolean; multiplier: number | null }
  type Case = Result & { name: string; before: Line | null; now: Line; by: string | null; changedFrom: number | null };
  const rule = contract.importRow, list = rule.cases as Case[];
  const value = (line: Line) => resolve({ unit: line.unit, quantity: line.quantity, line: "none", linked: line.linked, order: line.multiplier ?? "unread" });
  function changedFrom({ before, now, by }: Case): number | null {
    if (!before || !by || !rule.changedBy.includes(by) || rule.notChangedBy.includes(by)) return null;
    const last = value(before).optionQuantity, current = value(now).optionQuantity;
    return last === null || current === null || last === current ? null : last;
  }
  it("보낼 개수와 바뀌기 전 개수가 기획의 답과 같고 API.md의 표와 같다", () => {
    // 기대값: [보낼 개수, 판매처 주문 수, 바뀌기 전 개수, 보이는 글]
    const expected: Record<string, [number | null, number | null, number | null, string]> = {
      "배수 2인 판매처 상품의 줄": [2, 1, null, "2개(판매처 주문 1개)"], "그 줄에서 내 상품을 바로 고름": [1, null, 2, "1개"], "연결되지 않은 줄을 배수 2로 연결함": [2, 1, 1, "2개(판매처 주문 1개)"],
      "배수 1로 연결함": [3, 3, null, "3개"], "수량 칸을 직접 고침": [4, 2, null, "4개(판매처 주문 2개)"], "연락처만 고치며 받은 값을 다시 보냄": [2, 1, null, "2개(판매처 주문 1개)"], "내 상품을 바로 고르며 수량도 3으로 고침": [3, null, null, "3개"], "배수를 읽지 못한 줄": [null, 1, null, "수량 확인 못 함(판매처 주문 1개)"], "배수를 읽지 못한 줄에서 내 상품을 바로 고름": [1, null, null, "1개"] };
    expect(list.map(row => row.name)).toEqual(Object.keys(expected));
    for (const row of list) {
      const result = value(row.now), [option, listing, from, text] = expected[row.name]!;
      expect([result.optionQuantity, result.listingQuantity, changedFrom(row), screen(result)], row.name).toEqual([option, listing, from, text]);
      expect([row.optionQuantity, row.listingQuantity, row.changedFrom], `${row.name}: 등록부`).toEqual([option, listing, from]);
    }
    expect(table("| 줄 | `optionQuantity` |")).toEqual(list.map(row => [row.name, String(row.optionQuantity), String(row.listingQuantity), String(row.changedFrom ?? "없음")]));
    expect(rule.changedText).toBe("보낼 개수가 {quantityChangedFrom}개에서 {optionQuantity}개로 바뀌었어요. 확인해 주세요");
    expect(schemas.ImportRow.properties.quantityChangedFrom.description).toContain(`"${rule.changedText}"`);
    expect(section).toContain(rule.changedText.replace("{quantityChangedFrom}", "{전}").replace("{optionQuantity}", "{지금}"));
  });
  it("옛 응답을 받고, 수량을 모르는 줄은 확인할 줄이다", () => {
    const empty = Object.fromEntries((schemas.ImportRowValues.required as string[] | undefined ?? []).map(name => [name, null]));
    const row = { rowId: "r1", rowNumber: 1, revision: 1, state: "통과", intakeId: null, errors: [], values: { ...empty, quantity: 1 } }, check = part("ImportRow");
    for (const patch of [{}, { optionQuantity: 2, listingQuantity: 1 }, { optionQuantity: 1, listingQuantity: null, quantityChangedFrom: 2 }, { state: "확인필요", optionQuantity: null, listingQuantity: 1 }, { state: "반영됨", optionQuantity: null, listingQuantity: 1 }])
      expect(check({ ...row, ...patch }), JSON.stringify([patch, check.errors])).toBe(true);
    for (const patch of [{ optionQuantity: 2 }, { listingQuantity: 1 }, { optionQuantity: null, listingQuantity: 1 }, { state: "확인필요", optionQuantity: null, listingQuantity: null }, { quantityChangedFrom: 2 }, { state: "확인필요", optionQuantity: null, listingQuantity: 1, quantityChangedFrom: 2 }, { optionQuantity: 1, listingQuantity: null, quantityChangedFrom: 0 }])
      expect(check({ ...row, ...patch }), JSON.stringify(patch)).toBe(false);
    for (const field of ["optionQuantity", "listingQuantity", "quantityChangedFrom"]) expect(schemas.ImportRow.required).not.toContain(field);
    expect(rule.unknownRow).toEqual({ state: "확인필요", countedIn: "Import.invalidRowCount", commit: false });
    expect(schemas.Import.properties.invalidRowCount["x-db-source"]).toContain("연결한 수량을 확인하지 못한 줄도");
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
    expect(Object.keys(contract.whyNewFields)).toEqual(["ClaimManualMessage", "OrderItem", "BatchLine", "HomeProductDispatchRow"]);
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
    expect(steps.map(row => row.step)).toEqual(["contract", "storage", "server_read", "web", "unknown_quantity", "server_writes", "order_add"]);
    expect(steps.find(row => row.step === "unknown_quantity")!.cards).toEqual(["T277-336", "T277-338", "T277-339"]);
    const written = section.slice(section.indexOf("### 켜는 순서")).split("\n").filter(line => /^\d\. /.test(line));
    expect(written.map(line => line.match(/T277-\d+/g))).toEqual(steps.map(row => row.cards));
    expect(section).toContain("null이나 1로 채우지 않는다");
    expect(contract.beforeReady.keepClosed).toEqual(["connectMappingLine", "confirmMappingLine", "주문을 등록하는 서버"]);
  });
  it("연결 줄 계약이 이 계약을 가리킨다", () => {
    const mapping = api["x-mapping-line-contract"];
    expect(mapping.multiplier.otherQuantities).toContain("x-quantity-unit-contract");
    expect(mapping.multiplier.readFrom).toContain("발주를 확정한 주문은 발주 줄에 남긴 배수다");
  });
});
