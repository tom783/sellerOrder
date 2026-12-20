import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { tokenCss } from "../../../../scripts/web-tokens.ts";
import { dashboard, productPage, legacyDashboard, legacyProductPage, r138ProductExceptions } from "../../../../tests/e2e/fixtures.ts";
import { headerMetrics, projectDashboard, projectProductPage, normalizeSearch, sameProductSnapshot } from "./api.ts";
import { indexQuery, productWorkHref, sectionPages, workHref, workRoute } from "./navigation.ts";

const root = new URL("../../../../", import.meta.url);
describe("승인 토큰과 읽기 계약", () => {
  it("앱 고정 토큰: $root 제목·제품 제목·홈 흰 면 호환·상태색을 보존한다", () => {
    // 옛 design/ 토큰 원본은 12-20에 폐기됐다. tokens.css가 앱의 기준이며 아래 선언으로 렌더 값을 지킨다.
    const css = readFileSync(new URL("apps/web/app/tokens.css", root), "utf8");
    for (const role of ["color-text-heading", "typography-metric-head", "typography-metric-label", "typography-metric-unit", "typography-list-number", "effect-metric-card", "color-gradient-metric-end", "color-gradient-metric-header"])
      expect(css).toContain(`--${role}${role.startsWith("typography") ? "-font-family" : ""}:`);
    for (const role of ["bg-hover", "bg-pressed", "bg-canvas", "bg-panel", "bg-placeholder", "bg-nav", "bg-selected", "action-primary-bg", "action-primary-fg", "text-primary", "text-secondary", "text-selected", "text-on-nav", "text-disabled", "line-subtle", "line-control", "focus-ring", "icon-placeholder", "status-urgent-bg", "status-urgent", "status-warning", "status-info", "status-success"])
      expect(css).toContain(`--color-${role}:`);
    for (const declaration of [
      "--typography-title-font-size: var(--primitive-size-48);", "--typography-title-font-weight: 700;", "--typography-title-line-height: 58px;", "--typography-title-letter-spacing: -0.96px;",
      "--typography-title-product-font-size: var(--primitive-size-40);", "--typography-title-product-font-weight: 700;", "--typography-title-product-line-height: 50px;", "--typography-title-product-letter-spacing: 0px;",
      "--typography-list-title-font-size: var(--primitive-size-15);", "--typography-body-line-height: 22px;", "--typography-caption-line-height: 20px;",
      "--layout-menu-width: var(--primitive-size-232);", "--layout-menu-icon: var(--primitive-size-20);", "--layout-menu-label: var(--primitive-size-15);",
      "--primitive-color-e9f12b: #E9F12B;", "--primitive-color-f8fad9: #F8FAD9;", "--primitive-color-4b5012: #4B5012;",
      "--color-gradient-metric-end: var(--primitive-color-white);",
      "--color-gradient-metric-header: linear-gradient(90deg, var(--color-bg-panel) 0%, var(--color-gradient-metric-end) 100%);",
      "--color-status-urgent: var(--primitive-color-b03936);", "--color-status-warning: var(--primitive-color-845006);", "--color-status-success: var(--primitive-color-226247);",
      "--primitive-color-b03936: #B03936;", "--primitive-color-845006: #845006;", "--primitive-color-226247: #226247;",
    ]) expect(css).toContain(declaration);
    expect(css).not.toContain("$root");
    expect(css).not.toContain("metric-start");
    expect(css.toUpperCase()).not.toContain("#EEF2FF");
    expect(css.toUpperCase()).not.toContain("#1C44CF");
  });
  it("$root와 자식 글자 토큰의 별칭을 부모 변수 이름과 함께 출력한다", () => {
    const font = { $type: "fontFamily", $value: ["Pretendard", "sans-serif"] };
    const title = { $type: "typography", $value: { fontFamily: "{font}", fontSize: { value: 40, unit: "px" }, fontWeight: 700, lineHeight: 1.25, letterSpacing: { value: 0, unit: "px" } } };
    const css = tokenCss({ font, title: { $root: title, product: { $type: "typography", $value: "{title}" } } });
    expect(css).toContain("--title-line-height: 50px;");
    expect(css).toContain("--title-product-font-family: var(--font);");
    expect(css).toContain("--title-product-line-height: 50px;");
    expect(css).not.toContain("$root");
  });
  it("없는 별칭과 복합 값 안의 순환·CSS 변수 중복을 오류로 거절한다", () => {
    expect(() => tokenCss({ a: { $type: "color", $value: "{missing}" } })).toThrow("토큰 참조 없음");
    expect(() => tokenCss({ a: { $type: "shadow", $value: { color: "{b}" } }, b: { $type: "color", $value: "{a}" } })).toThrow("토큰 순환 참조");
    expect(() => tokenCss({ "a-b": { $type: "number", $value: 1 }, a: { b: { $type: "number", $value: 2 } } })).toThrow("CSS 변수 이름 중복");
    expect(() => tokenCss({ a: { $type: "number", $value: 1, $root: { $type: "number", $value: 2 } } })).toThrow("토큰과 그룹 경로 중복");
  });
  it("메뉴 duration·cubicBezier의 별칭과 승인 그림자를 출력하고 잘못된 곡선·시간을 거절한다", () => {
    const source = {
      duration: { $type: "duration", $value: { value: 100, unit: "ms" } },
      easing: { $type: "cubicBezier", $value: [0, 0, 0.58, 1] },
      alias: { $type: "cubicBezier", $value: "{easing}" },
    };
    expect(tokenCss(source)).toContain("--easing: cubic-bezier(0, 0, 0.58, 1);");
    expect(tokenCss(source)).toContain("--alias: var(--easing);");
    expect(() => tokenCss({ duration: { $type: "duration", $value: { value: -1, unit: "ms" } } })).toThrow("duration 형식 오류");
    expect(() => tokenCss({ easing: { $type: "cubicBezier", $value: [0, 0, 2, 1] } })).toThrow("cubicBezier 형식 오류");
    const css = readFileSync(new URL("apps/web/app/tokens.css", root), "utf8");
    expect(css).toContain("--primitive-shadow-menu-overlay: 4px 0px 16px 0px color-mix(in srgb, #1B2030 16%, transparent);");
    expect(css).toContain('@import "./work-menu-compact.css" (width < 1182px);');
    expect(css).not.toContain(".work-shell");
    const boundary = { primitive: { size: { "1182": { $type: "dimension", $value: { value: 1182, unit: "px" } } } }, layout: { "menu-collapse-below": { $type: "dimension", $value: "{primitive.size.1182}" } } };
    expect(tokenCss(boundary)).toContain('@import "./work-menu-compact.css" (width < 1182px);');
    expect(tokenCss(boundary)).not.toContain(".work-shell");
    boundary.primitive.size["1182"].$value.value = 1200;
    expect(tokenCss(boundary)).toContain('@import "./work-menu-compact.css" (width < 1200px);');
  });
  it("시험 fixture의 필수 키와 읽기 모델이 OpenAPI를 따른다", () => {
    const api = parse(readFileSync(new URL("docs/contracts/openapi.yaml", root), "utf8"));
    function dereference(schema: unknown): unknown {
      if (Array.isArray(schema)) return schema.map(dereference);
      if (!schema || typeof schema !== "object") return schema;
      const record = schema as Record<string, unknown>;
      if (typeof record.$ref === "string") return dereference(api.components.schemas[record.$ref.split("/").at(-1)!]);
      return Object.fromEntries(Object.entries(record).filter(([key]) => !key.startsWith("x-")).map(([key, value]) => [key, dereference(value)]));
    }
    const ajv = new Ajv2020({ strict: false, allErrors: true }); addFormats(ajv);
    for (const [name, fixture] of [["ProductPage", productPage], ["Dashboard", dashboard]] as const) {
      const schema = ajv.compile(dereference(api.components.schemas[name]) as object);
      expect(schema(fixture), JSON.stringify(schema.errors)).toBe(true);
    }
    const exception = ajv.compile(dereference(api.components.schemas.Exception) as object);
    for (const row of r138ProductExceptions) {
      expect(exception(row), JSON.stringify(exception.errors)).toBe(true);
      expect(row.category).toBe("발주·상품");
    }
    expect(projectProductPage(productPage).items).toHaveLength(12);
    expect(headerMetrics(projectDashboard(dashboard)).map(metric => metric.value)).toEqual([103, 250, 210]);
  });
  it("홈은 전체 counts만 쓰고 전날 값과 미수집·구 응답을 구분한다", () => {
    const data = projectDashboard(dashboard);
    expect(headerMetrics({ ...data, asOf: "2026-12-16T01:00:00Z" })[1]?.label).toBe("발주 (이전 기준)");
    expect(headerMetrics(projectDashboard(legacyDashboard)).every(metric => metric.value === null && metric.status === "unsupported")).toBe(true);
    expect(headerMetrics({ ...data, counts: { ...data.counts!, urgent: { value: null, state: "uncollected", stale: true, asOf: null } } })[0]?.status).toBe("uncollected");
    expect(headerMetrics({ ...data, counts: { ...data.counts!, urgent: { value: 0, state: "known", stale: false, asOf: data.asOf } } })[0]?.value).toBe(0);
  });
  it("메뉴 이동은 기간·거르기·상품을 보존하고 요청 cursor는 넘기지 않는다", () => {
    const query = new URLSearchParams("q=사과&salesChannel=토스쇼핑&groupBy=supplier&from=2026-12-01&cursor=old");
    const href = workHref("/orders", query, "product-2");
    expect(new URL(href, "http://test").searchParams.get("product")).toBe("product-2");
    expect(href).not.toContain("cursor");
    expect(indexQuery(query).get("sort")).toBe("work_priority");
    expect(indexQuery(query).has("q")).toBe(false);
    expect(indexQuery(query).get("from")).toBe("2026-12-01");
  });
  it("상품 관리 경로와 상세 ID를 구분하고 상품별 바로가기에 실제 필터를 붙인다", () => {
    for (const page of sectionPages.products) expect(workRoute(page.href).productId).toBeNull();
    expect(workRoute("/products/%EC%83%81%ED%92%88%201/sales")).toMatchObject({ section: "products", productId: "상품 1", title: "판매 금액" });
    const query = new URLSearchParams("q=사과&productId=old&cursor=old");
    const selected = workHref("/products/product-2", query, "product-2");
    expect(new URL(selected, "http://test").searchParams.has("productId")).toBe(false);
    expect(new URL(workHref("/products/mapping", query, "product-2"), "http://test").searchParams.get("product")).toBe("product-2");
    const target = new URL(productWorkHref("/sales/orders", query, "product-2"), "http://test");
    expect(target.searchParams.get("productId")).toBe("product-2");
    expect(target.searchParams.has("cursor")).toBe(false);
    expect(target.searchParams.has("q")).toBe(false);
  });
  it("가산 필드 생략과 고정 snapshot 변경을 구분하고 검색을 정규화한다", () => {
    const current = projectProductPage(productPage);
    const legacy = projectProductPage(legacyProductPage);
    expect(legacy.workSort).toBeUndefined();
    expect(legacy.connectionSummary).toBeUndefined();
    expect(sameProductSnapshot(current, { ...current, connectionSummary: { ...current.connectionSummary!, snapshot: "changed" } })).toBe(false);
    expect(sameProductSnapshot(current, current)).toBe(true);
    expect(normalizeSearch("  A가%_  ")).toBe("a가%_");
    expect(normalizeSearch("  \t ")).toBe("");
  });
});
