import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { Ajv2020 } from "ajv/dist/2020.js";
import type { FormatsPlugin } from "ajv-formats";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import type { components, operations } from "../../../apps/web/app/_shell/api.generated.ts";
import { asOf, known, sortPeriod, uncollected } from "./fixtures/work-read.ts";
import { period, sale, salesFacts, salesPage, salesQuery, salesRevenue, salesRows, salesTotals, type SaleFact } from "./fixtures/home-product-sales.ts";
import { snapshotFailure, snapshotTimes } from "./fixtures/home-snapshot.ts";
import { beforeSnapshotDescription, beforeSnapshotResponses } from "./fixtures/home-snapshot-compatibility.ts";

// 공개 계약·합성 근거의 인수 대조이며 실제 상품/매출 공급자 실행이 아니다.
const api = parse(readFileSync(new URL("../../../docs/contracts/openapi.yaml", import.meta.url), "utf8"));
const operation = api.paths["/home/product-sales"].get;
const root = "https://sellerorder.invalid/home-product-sales";
const ajv = new Ajv2020({ strict: false, allErrors: true, coerceTypes: false, useDefaults: false, removeAdditional: false });
const addFormats = createRequire(import.meta.url)("ajv-formats") as FormatsPlugin;
addFormats(ajv);
ajv.addSchema({ ...api, $id: root, $schema: "https://json-schema.org/draft/2020-12/schema" });
function check(name: string, value: unknown, expected = true) {
  const validate = ajv.compile({ $ref: `${root}#/components/schemas/${name}` });
  expect(validate(value), JSON.stringify(validate.errors?.slice(0, 3))).toBe(expected);
}
type S = components["schemas"];
const productIds = new Set(salesRows.map(row => row.productId));
function eligible(facts: SaleFact[]) {
  return facts.filter(row => row.seller === "current" && row.permitted && row.productActive && row.productId !== null && productIds.has(row.productId) && row.paid)
    .filter(row => {
      const paidAt = row.source === "toss" ? row.orderedAt : row.paymentMarkedAt;
      return paidAt >= period.from && paidAt < period.to;
    });
}
// BR-018의 합성 주문 자료를 독립된 wire 기대값과 대조한다.
function aggregate(facts: SaleFact[]): S["Revenue"] {
  const paid = eligible(facts), sales = paid.filter(row => !row.canceled && !row.returned && !row.replacementConfirmed);
  const priced = sales.filter(row => row.gross !== null && row.discount !== null);
  const costed = priced.filter(row => row.cost !== null);
  const amount = priced.reduce((sum, row) => sum + row.gross! - row.discount!, 0);
  const cost = costed.reduce((sum, row) => sum + row.cost! * row.quantity, 0);
  const difference = costed.reduce((sum, row) => sum + row.gross! - row.discount! - row.cost! * row.quantity, 0);
  return salesRevenue(priced.length || sales.length === 0 ? amount : null, costed.length || sales.length === 0 ? cost : null,
    costed.length || sales.length === 0 ? difference : null,
    { unknownAmountCount: sales.length - priced.length, missingCostSaleCount: sales.filter(row => row.cost === null).length,
      cancelCount: paid.filter(row => row.canceled).length, returnCount: paid.filter(row => row.returned).length });
}

describe("R139 기본 홈 판매 읽기·기존 공급자 호환", () => {
  it("새 GET은 기존 세션·읽기/화면 추적·캐시 금지와 Revenue/Period를 재사용한다", () => {
    expect(operation.operationId).toBe("listHomeProductSales");
    expect(operation.security).toEqual([{ SellerSession: [] }]);
    expect(operation["x-state-changing"]).toBe(false);
    expect(operation["x-fr-ids"]).toEqual(["FR-016"]);
    expect(api["x-screen-operations"]["SCR-01"]).toContain("listHomeProductSales");
    expect(operation.responses[200].headers["Cache-Control"].schema.const).toBe("no-store");
    expect(operation.responses[200].content["application/json"].schema.$ref).toBe("#/components/schemas/HomeProductSalesPage");
    expect(api.components.schemas.HomeProductSalesPage.properties.period.$ref).toBe("#/components/schemas/Period");
    for (const [schema, field] of [["HomeProductSalesRow", "revenue"], ["HomeProductSalesPage", "totals"]]) {
      expect(api.components.schemas[schema!].properties[field!].anyOf).toContainEqual({ $ref: "#/components/schemas/Revenue" });
    }
    expect(Object.keys(api.paths["/home/product-sales"])).toEqual(["get"]);
  });
  it("본문 없는 판매 GET은 입력 오류400만 선언하고 근거 없는422를 제거한다", () => {
    expect(operation.responses[422]).toBeUndefined();
    expect(operation["x-error-codes"][422]).toBeUndefined();
    expect(operation["x-error-codes"][400]).toEqual(["BAD_REQUEST", "INVALID_CURSOR"]);
    expect(operation.requestBody).toBeUndefined();
    expect(operation["x-validation-contract"]).toContain("422 경계는 없다");
  });
  it("공통 from/to·sort·limit 스키마는 실제 입력 형식 경계와 일치한다", () => {
    const parameters = operation.parameters.map((parameter: { $ref?: string; name?: string; schema?: unknown }) => parameter.$ref ? api.components.parameters[parameter.$ref.split("/").at(-1)!] : parameter);
    const validate = ajv.compile({ type: "object", properties: Object.fromEntries(parameters.map((parameter: { name: string; schema: unknown }) => [parameter.name, parameter.schema])), additionalProperties: false });
    for (const input of [{ from: "not-a-date" }, { to: "2026-99-99T01:00:00Z" }, { sort: "not-approved" }, { limit: 0 }, { limit: 101 }, { limit: 1.5 }]) expect(validate(input), JSON.stringify(input)).toBe(false);
    expect(validate({ from: period.from, to: period.to, sort: "registered", limit: 100 })).toBe(true);
  });
  it("정렬은 기존 enum만 재사용하고 q·상품 선택·숫자 조건·제안 표 열을 필수로 만들지 않는다", () => {
    const parameters = operation.parameters.map((p: { name?: string; $ref?: string }) => p.name ?? p.$ref);
    expect(parameters).toEqual(["#/components/parameters/From", "#/components/parameters/To", "sort", "#/components/parameters/ProductSalesSnapshot", "#/components/parameters/Cursor", "#/components/parameters/Limit"]);
    const oldSort = api.paths["/products"].get.parameters.find((p: { name?: string }) => p.name === "sort");
    expect(operation.parameters[2].schema).toEqual(oldSort.schema);
    expect(api.components.schemas.HomeProductSalesRow.required).toEqual(["productId", "productName", "coverage", "revenue", "lastCheckedAt"]);
    for (const field of ["optionCount", "salesChannels", "quantity", "profit", "margin"]) expect(api.components.schemas.HomeProductSalesRow.required).not.toContain(field);
    expect(salesQuery.sort).toBe("registered");
  });
  it("이전 공개 모델과 기본/숫자 필터 operation을 그대로 보존한다", () => {
    const baseline = JSON.parse(readFileSync(new URL("./fixtures/home-product-sales-baseline.json", import.meta.url), "utf8")) as { sourceCommit: string; entries: { schema?: string; path?: string; sha256: string }[] };
    const prior = JSON.parse(readFileSync(new URL("./fixtures/home-t277-116-prior.json", import.meta.url), "utf8"));
    expect(baseline.sourceCommit).toBe("7080b6015f1767e0b6fe48c5e6d6c2b21fa5ef49");
    for (const entry of baseline.entries) {
      // 홈 변경 범위는 별도 계약 시험에서 검증하고, 이 기록은 과거 판의 지문으로 남긴다.
      const current = entry.schema ? prior.schemas[entry.schema] ?? api.components.schemas[entry.schema] : entry.path === "/home/tasks" ? prior.tasks.get : api.paths[entry.path!].get;
      // 승인된 R141/R149 대상/category 제약만 분리하고 이전 조건의 지문은 보존한다.
      const approvedKinds = ["connection", "device", "claim", "intake"];
      const value = entry.schema === "HomeTask" ? { ...current, allOf: current.allOf.filter((clause: { if?: { properties?: { relation?: { const?: string }; target?: { properties?: { kind?: { const?: string; enum?: string[] } } } } } }) => {
        if (clause.if?.properties?.relation?.const === "unrelated") return false;
        const kind = clause.if?.properties?.target?.properties?.kind;
        return !kind || !(kind.const ? approvedKinds.includes(kind.const) : kind.enum?.every(value => approvedKinds.includes(value)));
      }) } : current;
      const compatible = entry.schema ? beforeSnapshotDescription(entry.schema, value) : { ...value, responses: beforeSnapshotResponses(value.responses) };
      expect(createHash("sha256").update(JSON.stringify(compatible)).digest("hex"), entry.schema ?? entry.path).toBe(entry.sha256);
    }
  });
});

describe("BR-018 상품 행·동일 범위 합계", () => {
  it("125상품을100개 이후까지 순회해도 합계·상품 수·기간·snapshot이 고정된다", () => {
    const first = salesPage(), last = salesPage(100);
    check("HomeProductSalesPage", first); check("HomeProductSalesPage", last);
    expect(first.items).toHaveLength(100); expect(last.items).toHaveLength(25);
    expect(first.hasMore).toBe(true); expect(last.nextCursor).toBeNull();
    expect(new Set([...first.items, ...last.items].map(row => row.productId)).size).toBe(first.productCount.value);
    expect(last.totals).toEqual(first.totals);
    expect(last.snapshot).toBe(first.snapshot);
    expect(last.period).toEqual(first.period);
    const firstPageSales = first.items.reduce((sum, row) => sum + (row.revenue?.salesAmount?.amount ?? 0), 0);
    // 별도 페이지에도 항상 전체 합계가 남고 현재 배열에서 합계를 만들지 않는다.
    expect(last.items.reduce((sum, row) => sum + (row.revenue?.salesAmount?.amount ?? 0), 0)).toBe(500);
    expect(last.totals!.salesAmount!.amount).toBe(204100);
    expect(firstPageSales).toBe(203600);
    expect(firstPageSales).not.toBe(first.totals!.salesAmount!.amount);
  });
  it("상품별 기대값과 전체를 같은 결제/상품 모집단에서 검증하고 대시보드 전체액으로 대신하지 않는다", () => {
    for (const row of salesRows.filter(row => row.revenue !== null)) {
      expect(aggregate(salesFacts.filter(fact => fact.productId === row.productId))).toEqual(row.revenue);
    }
    expect({ ...aggregate(salesFacts), stale: true }).toEqual(salesTotals);
    const rowSum = salesRows.reduce((sum, row) => sum + (row.revenue?.salesAmount?.amount ?? 0), 0);
    expect(rowSum).toBe(salesTotals.salesAmount!.amount);
    expect(eligible(salesFacts).map(row => row.id)).not.toEqual(salesFacts.map(row => row.id));
    for (const id of ["other-seller", "denied", "archived-product", "unlinked-sale", "before-start", "end-excluded", "unpaid"]) expect(eligible(salesFacts).map(row => row.id)).not.toContain(id);
    const sellerScopeIncludingOutsideCatalog = salesFacts.filter(row => row.seller === "current" && row.permitted && row.paid).reduce((sum, row) => sum + (row.gross ?? 0), 0);
    expect(sellerScopeIncludingOutsideCatalog).not.toBe(rowSum);
  });
  it("가격은 줄 총액−할인이며 포인트를 빼거나 수량을 다시 곱하지 않는다", () => {
    const discounted = aggregate(salesFacts.filter(row => row.id === "p1-priced"));
    expect(discounted.salesAmount!.amount).toBe(10000);
    const point = aggregate(salesFacts.filter(row => row.id === "toss-0"));
    expect(point.salesAmount!.amount).toBe(15900);
    const lineQuantity = aggregate(salesFacts.filter(row => row.id === "p4-start-included"));
    expect(lineQuantity.salesAmount!.amount).toBe(3000);
    expect(lineQuantity.supplyCostAmount!.amount).toBe(4000);
    expect(lineQuantity.salesLessSupplyCost!.amount).toBe(-1000);
  });
  it("현재 확인된 취소/반품은 원 결제 기간에서 빼며 확인된 재발송만 제외한다", () => {
    const row = salesRows.find(row => row.productId === "p000")!.revenue!;
    expect(row.salesAmount!.amount).toBe(173100);
    expect(row.cancelCount).toBe(1); expect(row.returnCount).toBe(1);
    expect(salesFacts.find(row => row.id === "returned-after-period")!.orderedAt).toBe("2026-12-08T01:00:00Z");
    expect(salesFacts.find(row => row.id === "returned-after-period")!.returnConfirmedAt! > period.to).toBe(true);
    expect(salesFacts.find(row => row.id === "returned-after-period")!.returnConfirmedAt! < asOf).toBe(true);
    expect(aggregate(salesFacts.filter(row => row.id === "replacement")).salesAmount!.amount).toBe(0);
    expect(aggregate(salesFacts.filter(row => row.id === "p7-unconfirmed-parent")).salesAmount!.amount).toBe(2500);
  });
  it("공급가 차감은 동일한 수치 공급가 판매 부분집합이며 전체 매출에서 일부 비용을 빼지 않는다", () => {
    const partial = salesRows.find(row => row.productId === "p001")!.revenue!;
    expect(partial.salesAmount!.amount).toBe(15000);
    expect(partial.supplyCostAmount!.amount).toBe(6000);
    expect(partial.salesLessSupplyCost!.amount).toBe(4000);
    expect(partial.salesAmount!.amount - partial.supplyCostAmount!.amount).not.toBe(partial.salesLessSupplyCost!.amount);
    expect(partial.unknownAmountCount).toBe(1); expect(partial.missingCostSaleCount).toBe(1);
    expect(salesTotals.salesAmount!.amount - salesTotals.supplyCostAmount!.amount).not.toBe(salesTotals.salesLessSupplyCost!.amount);
    expect(salesRows.find(row => row.productId === "p003")!.revenue!.missingCostSaleCount).toBe(0);
  });
  it("최초 수치 소급·후속 값/비움/0원 경계를 기존 결제 시점 resolver대로 읽는다", () => {
    const boundaries = [
      { at: "2026-12-04T00:00:00Z", cost: 2000 }, { at: "2026-12-05T00:00:00Z", cost: 3000 },
      { at: "2026-12-06T00:00:00Z", cost: null }, { at: "2026-12-07T00:00:00Z", cost: 0 },
    ];
    const resolver = (paidAt: string) => boundaries.filter(version => version.at <= paidAt).at(-1)?.cost ?? (paidAt < boundaries[0]!.at ? boundaries[0]!.cost : null);
    const times = ["2026-12-03T00:00:00Z", "2026-12-05T00:00:00Z", "2026-12-06T00:00:00Z", "2026-12-07T00:00:00Z"];
    const costs = times.map(resolver);
    expect(costs).toEqual([2000, 3000, null, 0]);
    const value = aggregate(times.map((orderedAt, i) => sale({ id: `cost-${i}`, orderedAt, gross: 9000, cost: costs[i]! })));
    expect(value.salesAmount!.amount).toBe(36000);
    expect(value.supplyCostAmount!.amount).toBe(5000);
    expect(value.salesLessSupplyCost!.amount).toBe(22000);
    expect(value.missingCostSaleCount).toBe(1);
  });
  it("한국 시간 반열림 표시 기간과30일 급한 순 기간·부분 확인 금액을 분리한다", () => {
    expect(Date.parse(period.to) - Date.parse(period.from)).toBe(7 * 86400000);
    expect(Date.parse(sortPeriod.to) - Date.parse(sortPeriod.from)).toBe(30 * 86400000);
    for (const row of salesRows) {
      if (row.revenue) { expect(row.revenue.period).toEqual(period); expect(row.revenue.asOf).toBe(asOf); }
    }
    expect(eligible(salesFacts).map(row => row.id)).toContain("p4-start-included");
    expect(eligible(salesFacts).map(row => row.id)).not.toContain("end-excluded");
    expect(eligible(salesFacts).map(row => row.id)).toContain("manual-0");
    const row = salesRows.find(row => row.productId === "p001")!;
    const sorted = { ...salesPage(), sort: "work_priority", workSort: { sort: "work_priority", period: sortPeriod }, productCount: known(1), items: [{ ...row, workSortRevenue: { ...row.revenue!, period: sortPeriod, salesAmount: { currency: "KRW", amount: 16000 }, unknownAmountCount: 2 } }], nextCursor: null, hasMore: false, coverage: "complete", totals: row.revenue };
    check("HomeProductSalesPage", sorted);
    expect(sorted.items[0]!.revenue!.period).not.toEqual(sorted.items[0]!.workSortRevenue.period);
    expect(sorted.items[0]!.workSortRevenue.unknownAmountCount).toBe(2);
    check("HomeProductSalesPage", { ...sorted, workSort: undefined }, false);
  });
});

describe("판매 자료의0·미확인·부분·오래됨", () => {
  it("확인된 빈 집합0·미상 금액null·미수집null과 실제 기준 시각을 구분한다", () => {
    const zero = salesRows.find(row => row.productId === "p005")!;
    const unknown = salesRows.find(row => row.productId === "p002")!;
    const uncollectedRow = salesRows.find(row => row.productId === "p006")!;
    check("HomeProductSalesRow", zero); check("HomeProductSalesRow", unknown); check("HomeProductSalesRow", uncollectedRow);
    expect(zero.revenue!.salesAmount!.amount).toBe(0);
    expect(unknown.revenue!.salesAmount).toBeNull(); expect(unknown.revenue!.unknownAmountCount).toBe(1);
    expect(uncollectedRow.revenue).toBeNull(); expect(uncollectedRow.lastCheckedAt).toBeNull();
    expect(zero.lastCheckedAt).not.toBe(zero.revenue!.asOf);
    check("HomeProductSalesRow", { ...uncollectedRow, revenue: zero.revenue }, false);
    check("HomeProductSalesPage", { ...salesPage(), items: [], coverage: "uncollected", totals: null, productCount: uncollected });
    check("HomeProductSalesPage", { ...salesPage(), coverage: "uncollected" }, false);
    check("HomeProductSalesPage", { ...salesPage(), sort: "registered", workSort: undefined, items: [], nextCursor: null, hasMore: false, productCount: known(0), coverage: "complete", totals: salesRevenue(0, 0, 0) });
  });
  it("부분 금액과 미수집 범위를0으로 채우지 않고 과거 stale와 확인시각을 보존한다", () => {
    const page = salesPage();
    expect(page.coverage).toBe("partial"); expect(page.totals!.stale).toBe(true);
    expect(page.totals!.unknownAmountCount).toBe(2);
    expect(page.productCount.state).toBe("known");
    const old = { ...salesRows[1]!, revenue: { ...salesRows[1]!.revenue!, stale: true, asOf: "2026-12-15T01:00:00Z" } };
    check("HomeProductSalesRow", old);
    expect(old.revenue.asOf).not.toBe(asOf);
  });
});

type Query = NonNullable<operations["listHomeProductSales"]["parameters"]["query"]>;
type SalesBinding = { period: S["Period"]; sort: string; permission: string; asOf: string; page: S["HomeProductSalesPage"]; cursor: string; snapshot: string };
// cursor 범위의 합성 registry다. 실제 매출 계산/공급자나 암호화 token 구현이 아니다.
function cursorScope() {
  const registry = new Map<string, SalesBinding>();
  let serial = 0;
  return (query: Query, permission = "current", expired = false, readAt = asOf, sourcePage = salesPage()): { status: number; code?: string; binding?: SalesBinding; cursor?: string; snapshot?: string; page?: S["HomeProductSalesPage"] } => {
    if (permission === "none") return { status: 401 };
    if (permission === "denied") return { status: 403 };
    if (!!query.from !== !!query.to || query.from && (!query.from.endsWith("Z") || !query.to!.endsWith("Z") || query.from >= query.to!)) return { status: 400 };
    const key = query.cursor ?? query.salesSnapshot;
    const previous = key ? registry.get(key) : undefined;
    if (key && !previous) return { status: 400, code: "INVALID_CURSOR" };
    if (previous) {
      const failure = snapshotFailure(readAt, previous.asOf);
      if (failure) return failure;
    }
    if (expired) return { status: 410, code: "CURSOR_EXPIRED" };
    const resolved = query.from ? { ...period, from: query.from, to: query.to! } : previous?.period ?? sortPeriod;
    const sort = query.sort ?? "urgent_first";
    if (previous && (previous.permission !== permission || previous.sort !== sort || JSON.stringify(previous.period) !== JSON.stringify(resolved))) return { status: 400 };
    const token = previous?.snapshot ?? `synthetic-snapshot-${++serial}`, cursor = previous?.cursor ?? `synthetic-cursor-${serial}`;
    const frozenRevenue = (value: S["Revenue"] | null) => value === null ? null : { ...structuredClone(value), period: resolved, asOf: readAt };
    const page = { ...structuredClone(sourcePage), snapshot: token, asOf: readAt, period: resolved, totals: frozenRevenue(sourcePage.totals), items: sourcePage.items.map(row => ({ ...structuredClone(row), revenue: frozenRevenue(row.revenue) })) };
    const binding = previous ?? { period: resolved, sort, permission, asOf: readAt, page, cursor, snapshot: token };
    registry.set(cursor, binding); registry.set(token, binding);
    return { status: 200, binding, cursor, snapshot: token, page: structuredClone(binding.page) };
  };
}
describe("기간·기존 정렬·권한을 묶는 판매 cursor", () => {
  it("R146/R147 첫 기간의 행·합계·asOf를 고정하고 900초·만료 기록24시간을 조회로 연장하지 않는다", () => {
    const read = cursorScope(), first = read({ from: period.from, to: period.to, sort: salesQuery.sort, limit: 100 });
    const live = structuredClone(salesPage());
    live.items[0]!.revenue!.salesAmount!.amount = 1;
    live.totals!.salesAmount!.amount = 2;
    const next = read({ salesSnapshot: first.snapshot, sort: salesQuery.sort }, "current", false, snapshotTimes.current, live);
    expect(next.page).toEqual(first.page);
    expect(next.page!.asOf).toBe(asOf);
    expect(next.page!.items[0]!.revenue!.salesAmount!.amount).toBe(173100);
    expect(next.page!.totals!.salesAmount!.amount).toBe(204100);
    expect(next.binding!.period).toEqual(period);
    const latePage = read({ cursor: first.cursor, sort: salesQuery.sort }, "current", false, snapshotTimes.beforeExpiry, live);
    expect(latePage.page).toEqual(first.page);
    expect(read({ cursor: latePage.cursor }, "current", false, snapshotTimes.expiry)).toMatchObject({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read({ salesSnapshot: first.snapshot }, "current", false, snapshotTimes.beforeTombstoneEnd)).toMatchObject({ status: 410, code: "CURSOR_EXPIRED" });
    expect(read({ cursor: first.cursor }, "current", false, snapshotTimes.afterTombstone)).toMatchObject({ status: 400, code: "INVALID_CURSOR" });
    expect(read({ salesSnapshot: "never-issued" }, "current", false, snapshotTimes.expiry)).toMatchObject({ status: 400, code: "INVALID_CURSOR" });
    const restarted = read({ from: period.from, to: period.to, sort: salesQuery.sort }, "current", false, snapshotTimes.afterTombstone, live);
    expect(restarted.status).toBe(200);
    expect(restarted.snapshot).not.toBe(first.snapshot);
    expect(restarted.page!.asOf).toBe(snapshotTimes.afterTombstone);
    expect(restarted.page!.totals!.salesAmount!.amount).toBe(2);
    check("HomeProductSalesPage", restarted.page);
  });
  it("R146/R147 수치·현재/고정 범위와400/410의 같은 필터 첫 페이지 재동기화를 명시한다", () => {
    expect(api["x-home-snapshot-contract"]).toMatchObject({
      reviews: ["R146", "R147"], lifetimeSeconds: 900, extendsOnRead: false, tombstoneSecondsAfterExpiry: 86400,
      homeFrozen: ["processing_rows", "batches", "product_membership", "ordering"], productRevenueRead: "current_request", productPageAsOf: "current_request", homeSelectionAsOf: "initial_home_snapshot",
      salesFrozen: ["initial_period", "product_membership", "ordering", "rows", "totals", "asOf"],
      scopeMismatch: { status: 400, code: "INVALID_CURSOR" }, knownExpired: { status: 410, code: "CURSOR_EXPIRED" }, unknownAfterTombstone: { status: 400, code: "INVALID_CURSOR" },
    });
    for (const path of ["/products", "/home/summary", "/home/tasks", "/home/dispatches", "/home/product-sales"]) {
      for (const status of [400, 410]) expect(api.paths[path].get.responses[status].description).toContain("같은 필터로 첫 페이지");
    }
    expect(api.components.parameters.HomeSnapshot.description).toContain("최초 MVCC/asOf로 소급하지 않는다");
    expect(api.components.parameters.ProductSalesSnapshot.description).toContain("900초");
    expect(api.components.parameters.Cursor.description).toBe("불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다.");
  });
  it("첫30일 기준을 자정 뒤에도 유지하고 기간/정렬/권한 변경·만료·다른 token을 거절한다", () => {
    const read = cursorScope(), first = read({});
    expect(first.binding!.period).toEqual(sortPeriod);
    const next = read({ cursor: first.cursor });
    expect(next.binding).toEqual(first.binding);
    expect(read({ cursor: first.cursor, from: period.from, to: period.to }).status).toBe(400);
    expect(read({ cursor: first.cursor, sort: "work_priority" }).status).toBe(400);
    expect(read({ cursor: first.cursor }, "revoked").status).toBe(400);
    expect(read({ cursor: first.cursor }, "current", true).status).toBe(410);
    expect(read({ salesSnapshot: "foreign-task-snapshot" }).status).toBe(400);
    expect(read({}, "none").status).toBe(401); expect(read({}, "denied").status).toBe(403);
    expect(read({ from: period.from }).status).toBe(400);
    expect(read({ from: period.to, to: period.from }).status).toBe(400);
    expect(read({ from: period.from, to: period.to }).status).toBe(200);
  });
});
