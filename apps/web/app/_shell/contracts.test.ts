import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { tokenCss } from "../../../../scripts/web-tokens.ts";
import { dashboard, productPage } from "../../../../tests/e2e/fixtures.ts";
import { headerMetrics, projectDashboard, projectProductPage } from "./api.ts";
import { indexQuery, workHref } from "./navigation.ts";

const root = new URL("../../../../", import.meta.url);
describe("승인 토큰과 읽기 계약", () => {
  it("웹 CSS가 토큰 원본 전체와 같고 신규 8개·이전 역할을 보존한다", () => {
    const tokens = JSON.parse(readFileSync(new URL("design/base.tokens.json", root), "utf8"));
    const css = readFileSync(new URL("apps/web/app/tokens.css", root), "utf8");
    expect(css).toBe(tokenCss(tokens));
    for (const role of ["color-text-heading", "typography-metric-head", "typography-metric-label", "typography-metric-unit", "typography-list-number", "effect-metric-card", "color-gradient-metric-end", "color-gradient-metric-header"])
      expect(css).toContain(`--${role}${role.startsWith("typography") ? "-font-family" : ""}:`);
    for (const role of ["bg-hover", "bg-pressed", "bg-canvas", "bg-panel", "bg-placeholder", "bg-nav", "bg-selected", "action-primary-bg", "action-primary-fg", "text-primary", "text-secondary", "text-selected", "text-on-nav", "text-disabled", "line-subtle", "line-control", "focus-ring", "icon-placeholder", "status-urgent-bg", "status-urgent", "status-warning", "status-info", "status-success"])
      expect(css).toContain(`--color-${role}:`);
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
    expect(projectProductPage(productPage).items).toHaveLength(12);
    expect(headerMetrics(projectDashboard(dashboard)).map(metric => metric.value)).toEqual([3, 120, 11]);
  });
  it("오늘 발주는 서버 기준시각과 한국 날짜로 판정한다", () => {
    const metrics = headerMetrics({ ...projectDashboard(dashboard), asOf: "2026-12-14T15:01:00Z", openBatches: [{ scheduledAt: "2026-12-14T14:59:00Z", includedCount: 999 }, { scheduledAt: "2026-12-14T15:00:00Z", includedCount: 7 }] });
    expect(metrics[1]?.value).toBe(7);
  });
  it("상단 이동은 기간·거르기·상품을 보존하고 요청 cursor는 넘기지 않는다", () => {
    const query = new URLSearchParams("q=사과&salesChannel=토스쇼핑&groupBy=supplier&from=2026-12-01&cursor=old");
    const href = workHref("/orders", query, "product-2");
    expect(new URL(href, "http://test").searchParams.get("product")).toBe("product-2");
    expect(href).not.toContain("cursor");
    expect(indexQuery(query).get("sort")).toBe("urgent_first");
    expect(indexQuery(query).get("from")).toBe("2026-12-01");
  });
});
