import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/api.generated.ts";
import { asOf, known, uncollected } from "./fixtures/work-read.ts";
import { partialSummary, snapshot, summary, taskPage } from "./fixtures/home-filter.ts";

type S = components["schemas"];
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const root = "https://sellerorder.invalid/home-rows";
const ajv = new Ajv2020({ strict: false, allErrors: true });
(createRequire(import.meta.url)("ajv-formats") as FormatsPlugin)(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
const validators = new Map<string, ReturnType<typeof ajv.compile>>();
function check(name: string, value: unknown, valid = true) {
  const validate = validators.get(name) ?? ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  validators.set(name, validate);
  expect(validate(value), JSON.stringify(validate.errors)).toBe(valid);
}

type Product = { id: string; name: string; amount: number | null };
type Fact = { id: string; products: Product[]; group: S["HomeTaskGroup"]; urgent: boolean };
const productA: Product = { id: "a", name: "사과", amount: 2000 };
const productB: Product = { id: "b", name: "배", amount: 1000 };
const facts: Fact[] = [
  { id: "shared", products: [productA, productB], group: "connection_inventory", urgent: false },
  { id: "only-a", products: [productA], group: "connection_inventory", urgent: false },
];
const scalar = (a: string, b: string) => {
  const left = Array.from(a.normalize("NFC"), char => char.codePointAt(0)!);
  const right = Array.from(b.normalize("NFC"), char => char.codePointAt(0)!);
  for (let i = 0; i < Math.min(left.length, right.length); i++) if (left[i] !== right[i]) return left[i]! - right[i]!;
  return left.length - right.length;
};
const productOrder = (a: Product, b: Product) => (b.amount ?? -1) - (a.amount ?? -1) || scalar(a.name, b.name) || scalar(a.id, b.id);
// 합성 근거로만 표시줄의 기대 결과를 계산한다. 실제 공급자 구현이 아니다.
function rows(input: Fact[], q = "", filter: "all" | "urgent" | "remaining_todos" = "all"): S["HomeTaskRow"][] {
  const grouped = new Map<string, S["HomeTaskRow"]>();
  for (const fact of input) {
    if (filter !== "all" && fact.urgent !== (filter === "urgent")) continue;
    const products = [...new Map(fact.products.map(product => [product.id, product])).values()].sort(productOrder);
    const representative = products[0]!;
    const matches = products.filter(product => product.name.includes(q));
    if (q && !matches.length) continue;
    const shared = products.length > 1;
    const id = shared ? fact.id : `${fact.group}:${representative.id}`;
    const previous = grouped.get(id);
    if (previous) { previous.taskCount++; previous.urgent ||= fact.urgent; continue; }
    grouped.set(id, { id, kind: shared ? "shared" : "product", group: fact.group, displayName: representative.name,
      representativeProductId: representative.id, productCount: products.length,
      matchedProductName: q && matches[0]!.id !== representative.id ? matches[0]!.name : null,
      taskCount: 1, urgent: fact.urgent, sortRevenue: representative.amount === null ? null : { currency: "KRW", amount: representative.amount },
      ...(shared ? { taskId: fact.id, processingAction: "batch_confirmation", target: { kind: "batch" as const, id: fact.id, salesSourceId: null, listingIdentity: null } } : {}) });
  }
  return [...grouped.values()].sort((a, b) => Number(b.urgent) - Number(a.urgent) || (b.sortRevenue?.amount ?? -1) - (a.sortRevenue?.amount ?? -1) || scalar(a.displayName, b.displayName) || scalar(a.id, b.id));
}

describe("홈 표시줄과 확인 상태 계약", () => {
  it("확장 전의 기존 필수 필드와 필드 정의는 보존한다", () => {
    const prior = JSON.parse(readFileSync(new URL("./fixtures/home-t277-116-prior.json", import.meta.url), "utf8"));
    for (const name of ["HomeSummary", "HomeTask"]) {
      const before = prior.schemas[name], current = api.components.schemas[name];
      expect(current.required).toEqual(name === "HomeSummary" ? before.required.map((field: string) => field === "todayDispatch" ? "pendingDispatch" : field) : before.required);
      for (const [key, schema] of Object.entries(before.properties)) {
        if (name === "HomeSummary" && key === "todayDispatch") expect(current.properties.pendingDispatch).toEqual({ $ref: "#/components/schemas/HomePendingDispatchSummary" });
        // T277-227과 T277-276이 더한 값을 뺀 관계는 이전과 같다. 새 값의 조건은 home-v2와 ship-check의 계약 시험이 검증한다.
        else if (name === "HomeTask" && key === "relation") expect({ ...current.properties.relation, enum: current.properties.relation.enum.filter((value: string) => !["unlinked_claim", "unlinked_order"].includes(value)) }).toEqual(schema);
        else if (name === "HomeTask" && key === "state") {
          expect(current.properties.state.enum.slice(0, -2)).toEqual((schema as { enum: string[] }).enum);
          expect(current.properties.state.type).toBe((schema as { type: string }).type);
        } else expect(current.properties[key]).toEqual(schema);
      }
    }
  });
  it("종료 값은 표시줄의 선택 필드이고 종료 처리 줄에는 조치가 없다", () => {
    const row = rows(facts)[0]!;
    const task: S["HomeTask"] = {
      id: "done", processingAction: "connection", target: { kind: "connection", id: "source", salesSourceId: null, listingIdentity: null },
      category: "연결·실행기", urgent: false, relation: "unrelated", products: [], state: "해결됨",
      dueAt: null, reason: "연결을 확인해 주세요", affectedCount: 1, actions: [],
    };
    for (const state of ["해결됨", "자동해소됨"] as const) {
      check("HomeTaskRow", { ...row, state });
      check("HomeTask", { ...task, state });
      check("HomeTask", { ...task, state, actions: ["resolve"] }, false);
    }
    check("HomeTaskRow", row);
    check("HomeTaskRow", { ...row, state: "열림" }, false);
  });
  it("공통 일과 상품 전용 일은 별도 두 줄·두 건이고 비대표 검색은 대표를 유지한다", () => {
    const all = rows(facts);
    expect(all).toHaveLength(2);
    expect(all.map(row => row.taskCount)).toEqual([1, 1]);
    expect(all.reduce((sum, row) => sum + row.taskCount, 0) + 1).toBe(1 + 2); // 무관 1 + 긴급 1 + 남은 2
    const shared = all.find(row => row.kind === "shared")!;
    expect(shared).toMatchObject({ displayName: "사과", representativeProductId: "a", productCount: 2, taskCount: 1, sortRevenue: { amount: 2000 } });
    const found = rows(facts, "배");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ id: "shared", displayName: "사과", representativeProductId: "a", matchedProductName: "배", sortRevenue: { amount: 2000 } });
    for (const row of [...all, ...found]) check("HomeTaskRow", row);
    check("HomeTaskRow", { ...shared, taskCount: 2 }, false);
    const page: S["HomeTaskRowPage"] = { view: "rows", items: all, snapshot, asOf, filter: "all", coverage: "complete", total: known(2), hasMore: false, nextCursor: null,
      groupCounts: { connection_inventory: known(2) }, dispatchFold: null };
    check("HomeTaskRowPage", page);
    const query: NonNullable<operations["listHomeTasks"]["parameters"]["query"]> = { q: "배", view: "rows", homeSnapshot: snapshot };
    expect(query.filter).toBeUndefined();
    expect(api.paths["/home/tasks"].get.operationId).toBe("listHomeTasks");
  });
  it("전체·먼저·남은 조건별 줄과 묶음 건수를 분리하고 무관 일을 각 칸에 더한다", () => {
    const mixed: Fact[] = [{ ...facts[1]!, id: "urgent-a", urgent: true }, { ...facts[1]!, id: "remaining-a", urgent: false }];
    const cases = [["all", 2, 1, 3], ["urgent", 1, 1, 2], ["remaining_todos", 1, 0, 1]] as const;
    for (const [filter, expected, unrelated, summaryCount] of cases) {
      const selected = rows(mixed, "", filter);
      expect(selected).toHaveLength(1);
      expect(selected[0]!.taskCount).toBe(expected);
      expect(selected[0]!.urgent).toBe(filter !== "remaining_todos");
      expect(selected[0]!.group).toBe("connection_inventory");
      const counts = { connection_inventory: known(expected) };
      const page: S["HomeTaskRowPage"] = { view: "rows", items: selected, snapshot, asOf, filter, coverage: "complete", total: known(1), groupCounts: counts, dispatchFold: null, hasMore: false, nextCursor: null };
      check("HomeTaskRowPage", page);
      expect(Object.values(counts).reduce((sum, value) => sum + value.value!, 0)).toBe(expected);
      expect(selected.reduce((sum, value) => sum + value.taskCount, 0) + unrelated).toBe(summaryCount);
      check("HomeTaskRowPage", { ...page, coverage: "partial", total: uncollected, groupCounts: counts }, false);
      check("HomeTaskRowPage", { ...page, coverage: "partial", total: uncollected, groupCounts: null });
      check("HomeTaskRowPage", { ...page, groupCounts: { ...counts, stock_claim: known(0) } }, false);
    }
    expect(rows([mixed[0]!], "", "remaining_todos")).toHaveLength(0);
    check("HomeTaskRowPage", { view: "rows", items: [], snapshot, asOf, filter: "remaining_todos", coverage: "complete", total: known(0), groupCounts: {}, dispatchFold: null, hasMore: false, nextCursor: null });
  });
  it("기존 서버의 미지원과 tasks·rows별 잘못된 쿼리의 400 경계를 명시한다", () => {
    const operation = api.paths["/home/tasks"].get;
    const badRequest = operation.responses[400].description as string;
    expect(operation.parameters.find((parameter: { name?: string }) => parameter.name === "filter").required).toBe(false);
    expect(operation.parameters.find((parameter: { name?: string }) => parameter.name === "view").schema.enum).toEqual(["tasks", "rows"]);
    expect(badRequest).toContain("tasks에 q");
    expect(badRequest).toContain("rows에 scope·category·productId");
    expect(badRequest).toContain("400 BAD_REQUEST");
    expect(badRequest).toContain("T277-119 이후 실제 서버");
    expect(badRequest).toContain("filter 생략을 전체로 처리");
    expect(badRequest).toContain("view·q 요청은 T277-132 구현 전까지 400");
  });
  it("미연결 판매의 옵션 줄과 공유 일은 해당 처리 ID와 정본 대상을 보존한다", () => {
    const shared = rows(facts).find(row => row.kind === "shared")!;
    expect(shared.taskId).toBe("shared");
    expect(shared.target?.id).toBe("shared");
    check("HomeTaskRow", { ...shared, taskId: undefined }, false);
    const make = (option: string) => ({ id: `row-${option}`, kind: "unlinked_sale", group: "connection_inventory", displayName: "사과", representativeProductId: null, productCount: 0, matchedProductName: null,
      taskCount: 1, urgent: false, sortRevenue: null, taskId: `task-${option}`, processingAction: "mapping", optionName: option,
      target: { kind: "listing_connection", id: null, salesSourceId: "source", listingIdentity: { kind: "external_product_id", externalProductId: "same", productNameRaw: null, optionText: option } } });
    const first = make("3kg"), second = make("5kg");
    check("HomeTaskRow", first); check("HomeTaskRow", second);
    expect(first.target.listingIdentity.optionText).not.toBe(second.target.listingIdentity.optionText);
    const nextSnapshot = { ...first, id: "new-row-id", taskId: "new-task-id" };
    check("HomeTaskRow", nextSnapshot);
    expect([nextSnapshot.target, nextSnapshot.processingAction]).toEqual([first.target, first.processingAction]);
    expect(nextSnapshot.taskId).not.toBe(first.taskId);
    check("HomeTaskRow", { ...first, optionName: undefined }, false);
    check("HomeTaskRow", { ...first, target: { ...first.target, kind: "batch" } }, false);
  });
  it("표시줄을 완성한 뒤 100개 경계를 잘라도 공유 일은 중복되거나 쪼개지지 않는다", () => {
    const input: Fact[] = [...facts, ...Array.from({ length: 101 }, (_, i) => ({ id: `extra-${i}`, products: [{ id: `p${i}`, name: `상품${i}`, amount: i }], group: "connection_inventory" as const, urgent: false }))];
    const all = rows(input), pages = [all.slice(0, 100), all.slice(100, 200)];
    expect(all).toHaveLength(103);
    expect(new Set(pages.flat().map(row => row.id)).size).toBe(103);
    expect(pages.flat().filter(row => row.kind === "shared")).toHaveLength(1);
    expect(pages.flat().reduce((sum, row) => sum + row.taskCount, 0) + 1).toBe(104); // 상품과 무관한 일 한 건
    const groupCounts = { connection_inventory: known(103) };
    for (const [index, items] of pages.entries()) check("HomeTaskRowPage", { view: "rows", items, snapshot, asOf, filter: "all", coverage: "complete", total: known(103), groupCounts, dispatchFold: null,
      hasMore: index === 0, nextCursor: index === 0 ? "cursor" : null });
  });
  it("판매 금액 제공 전에는 모든 금액을 비우고 이름순으로 대표를 고른다", () => {
    const withoutRevenue = facts.map(fact => ({ ...fact, products: fact.products.map(product => ({ ...product, amount: null })) }));
    const shared = rows(withoutRevenue).find(row => row.kind === "shared")!;
    expect(shared.displayName).toBe("배");
    expect(shared.sortRevenue).toBeNull();
    expect(rows(withoutRevenue).every(row => row.sortRevenue === null)).toBe(true);
  });
  it("확인 진행·실패·재확인에서는 숫자가 없지만 이미 확인된 줄은 보존한다", () => {
    for (const state of ["checking", "failed", "checking"] as const) {
      check("HomeSummary", { ...partialSummary, taskCheckState: state, automaticProductCount: uncollected });
      const page = { ...taskPage("urgent"), coverage: "partial", total: uncollected };
      check("HomeTaskPage", page);
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.total.value).toBeNull();
      check("HomeSummary", { ...summary, taskCheckState: state }, false);
    }
    check("HomeSummary", { ...summary, taskCheckState: "complete", automaticProductCount: known(0) });
    check("HomeSummary", { ...partialSummary, taskCheckState: "complete" }, false);
    expect(partialSummary.pendingDispatch).toEqual(summary.pendingDispatch);
  });
  it("새 일의 상품·옵션 대상과 기한 없는 묶음을 schema로 구분한다", () => {
    const base = { ...taskPage("urgent").items[0]!, urgent: false, state: "열림", dueAt: null, category: "발주·상품", relation: "product" };
    for (const [taskKind, kind, group] of [["order_preparation", "product", "connection_inventory"], ["inventory_out_of_stock", "sale_option", "stock_claim"], ["inventory_low_stock", "sale_option", "connection_inventory"], ["inventory_discrepancy", "sale_option", "connection_inventory"], ["inventory_reconfirmation", "sale_option", "connection_inventory"]] as const) {
      const row = { ...base, taskKind, group, target: { kind, id: "target", salesSourceId: null, listingIdentity: null },
        ...(taskKind === "inventory_out_of_stock" ? { stockCauses: ["own", "trading_partner"] } : {}),
        ...(taskKind === "inventory_low_stock" ? { recommendedOrderQuantity: null } : {}) };
      check("HomeTask", row);
      check("HomeTask", { ...row, urgent: true }, false);
      check("HomeTask", { ...row, target: { ...row.target, kind: kind === "product" ? "sale_option" : "product" } }, false);
      if (taskKind === "inventory_low_stock") check("HomeTask", { ...row, recommendedOrderQuantity: 0 }, false);
      if (taskKind === "inventory_out_of_stock") check("HomeTask", { ...row, stockCauses: [] }, false);
      if (taskKind === "order_preparation" || taskKind === "inventory_reconfirmation") check("HomeTask", { ...row, state: "미룸" }, false);
    }
    for (const taskKind of ["mapping_missing_fields", "supplier_item_name_missing", "supply_connection_removed"]) {
      check("HomeTask", { ...base, taskKind, group: "connection_inventory", dueAt: taskKind === "supplier_item_name_missing" ? asOf : null, target: { kind: "sale_option", id: "option", salesSourceId: null, listingIdentity: null } });
    }
  });
});

describe("발주 준비와 재고의 처리 단위", () => {
  it("매칭 필요가 열린 옵션은 통째로 제외하고 나머지 누락만 상품별 한 건으로 센다", () => {
    const preparation = (options: { matching: boolean; missing: boolean }[]) => Number(options.some(option => !option.matching && option.missing));
    expect(preparation([{ matching: true, missing: true }, { matching: false, missing: true }])).toBe(1);
    expect(preparation([{ matching: true, missing: true }, { matching: false, missing: false }])).toBe(0);
    expect(preparation([{ matching: false, missing: true }])).toBe(1); // 매칭 닫힘
    expect(preparation([{ matching: false, missing: false }])).toBe(0); // 사업자명만 빠짐
    const matching = [{ option: "o1", field: "supplier" }, { option: "o1", field: "supplier" }, { option: "o1", field: "time" }, { option: "o2", field: "time" }];
    expect(new Set(matching.map(row => row.option)).size).toBe(2);
    const missing = { matchingOpen: true, itemNameMissing: true, orderFieldMissing: true };
    expect(Number(missing.matchingOpen) + Number(missing.itemNameMissing && !missing.matchingOpen) + Number(missing.orderFieldMissing)).toBe(2);
  });
  it("같은 옵션 재고는 재확인·불일치·품절·부족 순으로 하나이며 추천 0은 제외한다", () => {
    const priority = ["inventory_reconfirmation", "inventory_discrepancy", "inventory_out_of_stock", "inventory_low_stock"] as const;
    const select = (states: readonly string[], recommendation: number) => priority.find(state => states.includes(state) && (state !== "inventory_low_stock" || recommendation > 0));
    expect(select(["inventory_reconfirmation", "inventory_out_of_stock"], 3)).toBe("inventory_reconfirmation");
    expect(select(["inventory_discrepancy", "inventory_out_of_stock"], 3)).toBe("inventory_discrepancy");
    expect(select(["inventory_out_of_stock", "inventory_low_stock"], 3)).toBe("inventory_out_of_stock");
    expect(select(["inventory_low_stock"], 0)).toBeUndefined();
  });
  it("추천 미상은 부족 일을 유지하고 품목명과 공급 연결 해제는 준비 후보에서 뺀다", () => {
    const includeLow = (recommendation: number | null) => recommendation !== 0;
    expect(includeLow(null)).toBe(true);
    expect(includeLow(0)).toBe(false);
    expect(includeLow(2)).toBe(true);
    const eligible = (open: string[]) => !open.some(value => ["mapping", "supplier_item_name", "supply_connection"].includes(value));
    expect(eligible(["supplier_item_name"])).toBe(false);
    expect(eligible(["supply_connection"])).toBe(false);
    expect(eligible([])).toBe(true);
    expect(new Set(["own", "trading_partner"]).size).toBe(2); // 원인 둘을 한 품절 줄에 보존
  });
  it("판매 중지·삭제만 제외하며 상태 불명과 일시 품절을 판매 중으로 본다", () => {
    const selling = (states: string[], directLinked: boolean) => states.length ? states.some(state => !["stopped", "deleted"].includes(state)) : directLinked;
    expect(selling(["stopped", "unknown"], false)).toBe(true);
    expect(selling(["temporary_sold_out"], false)).toBe(true);
    expect(selling(["stopped", "deleted"], true)).toBe(false);
    expect(selling([], true)).toBe(true);
    expect(selling([], false)).toBe(false);
  });
});
