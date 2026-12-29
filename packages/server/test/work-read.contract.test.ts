import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { errorStatus } from "@sellerorder/contracts";
import { asOf, batchFacts, cursorPage, dashboard, known, legacyPage, maskedOrder, nextDispatchCases, order, orderPage, orderedProducts, queries, scheduleFacts, sortPeriod, uncollected, uncollectedDashboard, workPage } from "./fixtures/work-read.ts";

// 공개 계약과 합성 인수 사례의 일관성 검사다. 실제 공급자/DB 실행 증거는 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const contract = api["x-work-read-contract"];
const root = "https://sellerorder.invalid/work-read-contract";
const ajv = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin;
addFormats(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, expected = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors)).toBe(expected);
}
const op = (path: string) => api.paths[path].get;
const parameter = (path: string, name: string) => op(path).parameters.find((value: { name?: string }) => value.name === name);

describe("T277-74 읽기 operation·이전 소비자 호환", () => {
  for (const [path, operationId, schema] of [
    ["/products", "listProducts", "ProductPage"], ["/products/{productId}", "getProduct", "Product"],
    ["/dashboard", "getDashboard", "Dashboard"], ["/orders", "listOrders", "OrderPage"],
    ["/batches", "listBatches", "BatchPage"], ["/exceptions", "listExceptions", "ExceptionPage"], ["/listings", "listListings", "ListingPage"],
  ]) {
    it(`${operationId}의 ID·대표 권한·no-store·성공 모델을 보존한다`, () => {
      const operation = op(path!);
      expect(operation.operationId).toBe(operationId);
      expect(operation.security).toEqual([{ SellerSession: [] }]);
      expect(operation["x-state-changing"]).toBe(false);
      expect(operation["x-fr-ids"].length).toBeGreaterThan(0);
      expect(operation.responses["200"].headers["Cache-Control"].schema.const).toBe("no-store");
      expect(operation.responses["200"].content["application/json"].schema.$ref).toBe(`#/components/schemas/${schema}`);
    });
  }
  it("기존 상품별 주문·발주·예외 필터와 Revenue 형태를 재사용한다", () => {
    for (const path of ["/orders", "/batches", "/exceptions"]) {
      const productId = parameter(path, "productId");
      expect(productId.required).toBe(false);
      expect(productId.schema).toMatchObject({ type: "string", minLength: 1, maxLength: 100 });
    }
    expect(api.components.schemas.Product.properties.revenue.$ref).toBe("#/components/schemas/Revenue");
    expect(api.components.schemas.Product.properties.workSortRevenue.$ref).toBe("#/components/schemas/Revenue");
    expect(api.components.schemas.Revenue.required).toContain("salesLessSupplyCost");
    expect(queries.orders.productId).toBe(queries.batches.productId);
  });
  it("구 응답과 projection에 새 필드 필수를 소급하지 않는다", () => {
    check("ProductPage", legacyPage);
    const { counts, ...legacyDashboard } = dashboard;
    expect(counts.urgent.value).toBeGreaterThan(100);
    check("Dashboard", legacyDashboard);
    expect(api.components.schemas.Product.required).not.toContain("nextDispatch");
    expect(api.components.schemas.Product.required).not.toContain("workSortRevenue");
    expect(api.components.schemas.ProductPage.required).not.toContain("workSort");
    expect(api.components.schemas.Dashboard.required).not.toContain("counts");
    expect(contract.newWriterRequired["listProducts(work_priority)"]).toEqual(["ProductPage.workSort", "Product.workSortRevenue"]);
    expect(contract.newWriterRequired.getProduct).toEqual(["Product.nextDispatch"]);
    expect(contract.newWriterRequired.getDashboard).toEqual(["Dashboard.counts"]);
  });
  for (const path of ["/products", "/orders"]) {
    it(`${path}의 cursor 오류400·만료410을 기존 registry와 맞춘다`, () => {
      expect(op(path).responses["410"].$ref).toBe("#/components/responses/Error410");
      expect(op(path)["x-error-codes"]["400"]).toContain("INVALID_CURSOR");
      expect(op(path)["x-error-codes"]["410"]).toContain("CURSOR_EXPIRED");
      expect(errorStatus.CURSOR_EXPIRED).toBe(410);
    });
  }
});

describe("DEC-038 정렬·기간·snapshot 인수 사례", () => {
  for (const value of ["urgent_first", "registered", "work_priority"]) {
    it(`정렬 ${value}를 허용한다`, () => {
      const validate = ajv.compile(parameter("/products", "sort").schema);
      expect(validate(value)).toBe(true);
      expect(validate("revenue_desc")).toBe(false);
    });
  }
  it("긴급·할 일·나머지와 부분 확인·0·미상·동명 최종ID 기대 순서를 고정한다", () => {
    check("ProductPage", workPage);
    const scalar = (value: string) => Array.from(value.normalize("NFC"), char => char.codePointAt(0)!);
    const compare = (a: number[], b: number[]) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      return a.length - b.length;
    };
    const priority = (item: typeof orderedProducts[number]) => item.urgentCount > 0 ? 0 : item.todoCount > 0 ? 1 : 2;
    for (let i = 1; i < orderedProducts.length; i++) {
      const a = orderedProducts[i - 1]!, b = orderedProducts[i]!;
      expect(priority(a)).toBeLessThanOrEqual(priority(b));
      if (priority(a) !== priority(b)) continue;
      const av = a.workSortRevenue!.salesAmount?.amount ?? null, bv = b.workSortRevenue!.salesAmount?.amount ?? null;
      if (av === null) expect(bv).toBeNull();
      if (av !== null && bv !== null) expect(av).toBeGreaterThanOrEqual(bv);
      if (av === bv) {
        expect(compare(scalar(a.name), scalar(b.name))).toBeLessThanOrEqual(0);
        if (compare(scalar(a.name), scalar(b.name)) === 0) expect(compare(scalar(a.id), scalar(b.id))).toBeLessThan(0);
      }
    }
    expect(orderedProducts.find(item => item.id === "partial")!.workSortRevenue!.unknownAmountCount).toBe(1);
    expect(orderedProducts.find(item => item.id === "zero")!.workSortRevenue!.salesAmount!.amount).toBe(0);
    expect(contract.productSort.partialAmount).toBe("confirmed_sum_preserve_unknown_count");
  });
  it("표시7일과 정렬30일을 분리하고 후속 페이지가 KST 자정을 넘어도 기준을 유지한다", () => {
    const duration = Date.parse(sortPeriod.to) - Date.parse(sortPeriod.from);
    expect(duration).toBe(30 * 24 * 60 * 60 * 1000);
    expect(orderedProducts[0]!.revenue.period.from).not.toBe(sortPeriod.from);
    for (const item of workPage.items) expect(item.workSortRevenue!.period).toEqual(workPage.workSort.period);
    check("ProductPage", cursorPage);
    expect(cursorPage.asOf).toBe(workPage.asOf);
    expect(cursorPage.workSort).toEqual(workPage.workSort);
    expect(Date.parse("2026-12-16T15:01:00Z")).toBeGreaterThan(Date.parse(cursorPage.workSort.period.to));
    expect(contract.productSort.snapshot).toBe("cursor_bound_no_reorder");
  });
});

describe("상품 전체 다음 발주 표현", () => {
  for (const nextDispatch of nextDispatchCases) it(`${nextDispatch.state}의 null/시각을 구별한다`, () => {
    check("NextDispatch", nextDispatch);
    check("Product", { ...orderedProducts[0], nextDispatch });
  });
  for (const value of [
    { state: "scheduled", at: null, asOf }, { state: "none", at: asOf, asOf },
    { state: "unknown", at: asOf, asOf }, { state: "none", at: null },
  ]) it(`잘못된 다음 발주 조합 ${JSON.stringify(value)}를 거절한다`, () => check("NextDispatch", value, false));
  it("옵션 전체·공급처 상속·쉬는 날을 적용하고 미확인을 예정 없음으로 바꾸지 않는다", () => {
    expect(contract.nextDispatch.scope).toBe("all_nonretired_product_options_including_without_listings");
    expect(contract.nextDispatch.schedule).toBe("option_override_else_product_else_supplier");
    expect(contract.nextDispatch.occurrence).toBe("supplier_calendar_closed_days_common_function");
    expect(api.components.schemas.Listing.properties.nextDispatchAt["x-db-source"]).toContain("공급처 일정");
    expect(api.components.schemas.NextDispatch.description).toContain("unknown");
    expect(api.components.schemas.Listing.properties.nextDispatch.$ref).toBe("#/components/schemas/NextDispatch");
  });
  it("상속·override·보관/disabled/과거판·기준 전 발생분을 대조한 인수 기대값을 검증한다", () => {
    const schedules = new Set(scheduleFacts.options.filter(option => !option.retired).map(option => option.override ?? scheduleFacts.defaultScheduleId));
    const instants = scheduleFacts.occurrences.filter(occurrence => schedules.has(occurrence.schedule) && occurrence.current && occurrence.enabled && Date.parse(occurrence.at) >= Date.parse(asOf)).map(occurrence => Date.parse(occurrence.at));
    expect(new Date(Math.min(...instants)).toISOString()).toBe(new Date(nextDispatchCases[0]!.at!).toISOString());
    expect(schedules).toContain("default");
    // 상품 전체 응답은 판매 연결이 없는 상속 옵션도 빼지 않는다.
    expect(scheduleFacts.options[0]!.id).toBe("inherited-without-listing");
  });
});

describe("홈 전체 수량과 미수집·확인0", () => {
  it("빈 표시 배열과 무관하게100개 초과 전체 수·보낼/보냄을 반환한다", () => {
    check("Dashboard", dashboard);
    expect(dashboard.urgentItems).toHaveLength(0);
    expect(dashboard.openBatches).toHaveLength(0);
    expect(dashboard.counts.urgent.value).toBe(107);
    expect(dashboard.counts.otherTodos.value).toBe(208);
    expect(dashboard.counts.todayDispatch.total).toBe(dashboard.counts.todayDispatch.toSend + dashboard.counts.todayDispatch.sent);
    expect(contract.dashboard.arrayLengthIsTotal).toBe(false);
    expect(contract.dashboard.otherTodos).toBe("actionable_exception_ids_minus_urgent_ids");
    expect(contract.dashboard.excludes).toEqual(["canceled_batch", "moved_to_next_batch", "excluded_order"]);
  });
  it("미수집 null·확인0·과거 기준값을 구별하고 응답 평가시각으로 채우지 않는다", () => {
    check("Dashboard", uncollectedDashboard);
    check("CountObservation", known(0));
    check("CountObservation", { ...known(3), asOf: "2026-12-16T01:00:00Z", stale: true });
    expect(uncollectedDashboard.asOf).not.toBe(uncollectedDashboard.counts.urgent.asOf);
    expect(dashboard.counts.todayDispatch.date).toBe("2026-12-16");
  });
  for (const value of [
    { ...uncollected, value: 0 }, { ...uncollected, asOf }, { ...uncollected, stale: false },
    { ...known(0), value: null }, { ...known(0), asOf: null }, known(-1), known(Number.MAX_SAFE_INTEGER + 1),
  ]) it(`잘못된 확인 수량 ${JSON.stringify(value)}를 거절한다`, () => check("CountObservation", value, false));
  it("오늘 수량 일부만 null인 혼합 상태와 날짜 형식 오류를 거절한다", () => {
    check("TodayDispatchCounts", { ...dashboard.counts.todayDispatch, sent: null }, false);
    check("TodayDispatchCounts", { ...uncollectedDashboard.counts.todayDispatch, total: 0 }, false);
    check("TodayDispatchCounts", { ...dashboard.counts.todayDispatch, date: "2026-12-16T00:00:00Z" }, false);
  });
  it("KST 차수 날짜·SKU 중복·취소·이월·제외를 가진 집합의 인수 기대값을 검증한다", () => {
    const kstDate = (value: string) => new Date(Date.parse(value) + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const counts = { toSend: 0, sent: 0 };
    for (const batch of batchFacts) {
      if (batch.canceled || kstDate(batch.date) !== kstDate(asOf)) continue;
      counts[batch.deliverySuccess ? "sent" : "toSend"] += new Set(batch.rows.filter(row => row.included && !row.moved).map(row => row.id)).size;
    }
    expect(counts).toEqual({ toSend: 1, sent: 2 });
    expect(counts.toSend + counts.sent).toBe(3);
    // 할 일 ID 집합에서 먼저 확인할 일만 빼며 영향 주문 수를 더하지 않는다.
    const urgent = new Set(["exception-a", "exception-b"]);
    expect(["exception-a", "exception-b", "exception-c"].filter(id => !urgent.has(id))).toEqual(["exception-c"]);
  });
});

describe("현재 보이는 자료만 검색하는 최소 계약", () => {
  for (const path of ["/products", "/orders"]) it(`${path} q의 생략 호환·길이 제한을 보존한다`, () => {
    const q = parameter(path, "q");
    expect(q.required).toBe(false);
    const validate = ajv.compile(q.schema);
    expect(validate("합성수취인")).toBe(true);
    expect(validate("")).toBe(false);
    expect(validate("가".repeat(201))).toBe(false);
  });
  it("기존 주문 응답을 재사용하고 구매자/검색 조각을 추가하지 않는다", () => {
    check("OrderPage", orderPage);
    check("OrderItem", maskedOrder);
    check("OrderItem", { ...order, matchedName: "원문" }, false);
    expect(contract.search.orderFields).toEqual(["externalOrderId", "externalOrderProductId", "recipient.name", "current_purchase_order_line_number", "previous_purchase_order_line_number"]);
    expect(contract.search.excludedFields).toContain("buyerName");
    expect(contract.search.authorization).toBe("current_seller_role_retention_mask_before_match_on_every_page");
  });
  it("열람 projection 인수 예에서 가린 이름·타 seller 원문이 일치 여부를 바꾸지 않는다", () => {
    const normalize = (value: string) => value.normalize("NFC").replace(/[\s-]/gu, "").replace(/[A-Z]/g, letter => letter.toLowerCase());
    const matches = (item: typeof order | typeof maskedOrder, query: string, visible = true) => {
      const key = normalize(query);
      if (!visible || !key) return false;
      const numberMatches = [item.externalOrderId, item.externalOrderProductId].some(value => {
        if (value === null) return false;
        const number = normalize(value);
        return number === key || key.length >= contract.search.orderMatch.number.minimumPrefixLength && number.startsWith(key);
      });
      return numberMatches || (!item.recipient.masked && item.recipient.name !== null && normalize(item.recipient.name) === key);
    };
    expect(matches(order, " 합성수취인 ")).toBe(true);
    expect(matches(maskedOrder, "합성수취인")).toBe(false);
    expect(matches(maskedOrder, "test-order-001")).toBe(true);
    expect(matches(order, "합성수취인", false)).toBe(false);
    expect(matches(order, " 합성 - 수취인 ")).toBe(true);
    expect(matches(order, "수취인")).toBe(false);
    expect(matches(maskedOrder, "T E s t")).toBe(true);
    expect(matches(maskedOrder, "test-oRDeR-0")).toBe(true);
    expect(matches(maskedOrder, "order")).toBe(false);
    expect(matches(maskedOrder, "tes")).toBe(false);
    expect(matches(order, "%")).toBe(false);
    expect(matches(order, "_")).toBe(false);
    expect(matches({ ...order, recipient: { ...order.recipient, name: "가" } }, "가")).toBe(true);
  });
});
