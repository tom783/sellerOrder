import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { tokenCss } from "../../../../scripts/web-tokens.ts";
import { dashboard, productPage, legacyDashboard, legacyProductPage, r138ProductExceptions } from "../../../../tests/e2e/fixtures.ts";
import { headerMetrics, projectDashboard, projectProductPage, normalizeSearch, sameProductSnapshot } from "./api.ts";
import { indexQuery, menuPages, productWorkHref, sectionPages, workHref, workMenus, workRoute } from "./navigation.ts";

const root = new URL("../../../../", import.meta.url);
describe("승인 토큰과 읽기 계약", () => {
  const source = () => JSON.parse(readFileSync(new URL("design/base.tokens.json", root), "utf8"));
  const read = (path: string) => readFileSync(new URL(path, root), "utf8");
  /** 이름 → 다른 변수를 모두 따라간 마지막 값 */
  function resolved(css: string) {
    const values = new Map([...css.matchAll(/^ {2}(--[\w-]+): (.+);$/gm)].map(match => [match[1]!, match[2]!]));
    const follow = (value: string): string => value.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
      const next = values.get(name); if (next === undefined) throw new Error(`정의되지 않은 변수: ${name}`); return follow(next);
    });
    return new Map([...values].map(([name, value]) => [name, follow(value)]));
  }
  it("tokens.css는 확정 원본에서 만든 결과와 같고 원본만 바뀌면 달라진다", () => {
    const css = read("apps/web/app/tokens.css");
    expect(css).toBe(tokenCss(source()));
    const changed = source();
    changed.primitive.color["blue-600"].$value.hex = "#000000";
    expect(tokenCss(changed)).not.toBe(css);
    expect(css).not.toContain("$root");
    expect(css).not.toContain("@import");
  });
  it("확정 역할 토큰의 이름과 값을 지킨다", () => {
    const values = resolved(read("apps/web/app/tokens.css"));
    const expected = {
      "color-bg-canvas": "#F6F7F9", "color-bg-surface": "#FFFFFF", "color-bg-band": "#ECEFF3", "color-bg-nav-current": "#E9ECF1", "color-bg-selected": "#EBF3FF",
      "color-text-brand": "#213958", "color-text-primary": "#202837", "color-text-secondary": "#374151", "color-text-tertiary": "#606B7B", "color-text-link": "#215FC7",
      "color-action-primary-bg": "#2364D7", "color-action-primary-fg": "#FFFFFF", "color-status-urgent-fg": "#C13035", "color-status-caution-fg": "#8B5312", "color-status-ok": "#217353",
      // PR #260: 확정 화면의 값과 가정값(가리킴·누름·초점·못 누름)
      "color-bg-scrim": "color-mix(in srgb, #202837 24%, transparent)", "color-bg-skeleton": "#E4E8ED", "color-bg-row-hover": "#ECEFF3", "color-bg-row-pressed": "#E9ECF1",
      "color-bg-summary-cell-hover": "#F6F7F9", "color-bg-summary-cell-pressed": "#E9ECF1", "color-border-focus": "#2364D7", "border-width-focus": "2px", "border-offset-focus": "2px",
      "color-action-primary-bg-hover": "#1D55B8", "color-action-primary-bg-pressed": "#184797",
      "color-action-secondary-bg": "#ECEFF3", "color-action-secondary-fg": "#202837", "color-action-secondary-bg-hover": "#E4E8ED", "color-action-secondary-bg-pressed": "#D9DFE7",
      "color-action-quiet-bg": "#F6F7F9", "color-action-quiet-fg": "#215FC7", "color-action-quiet-bg-hover": "#ECEFF3", "color-action-quiet-bg-pressed": "#E4E8ED",
      "color-action-outline-bg": "#FFFFFF", "color-action-outline-border": "#D9DFE7", "color-action-outline-fg": "#215FC7", "color-action-outline-bg-hover": "#F6F7F9", "color-action-outline-bg-pressed": "#ECEFF3",
      "color-action-disabled-bg": "#E4E8ED", "color-action-disabled-fg": "#788393",
      "size-row-menu-panel": "44px", "size-row-date": "32px", "size-menu-panel-width": "240px", "size-sheet-max-width": "568px", "size-sheet-max-height-ratio": "0.9",
      // PR #267: 확정 화면에 있던 간격과 크기 여덟
      "space-stack": "12px", "space-section": "40px", "space-button-inner": "20px", "space-box-inner": "16px",
      "size-control-text-button": "36px", "size-row-fold": "44px", "size-row-fold-mobile": "48px", "size-sheet-header": "56px",
      // 배치가 바뀌는 폭과 움직임(오너 결정표 H·J)
      "layout-menu-collapse-below": "1200px", "layout-stack-below": "960px", "layout-sales-table-min": "489px",
      "motion-duration-change": "160ms", "motion-duration-expand": "200ms", "motion-easing-default": "cubic-bezier(0.333, 0.667, 0.667, 1)", "motion-opacity-from": "0.4",
      "radius-badge": "4px", "radius-control": "8px", "radius-tile": "12px", "radius-surface": "16px",
      "shadow-raised": "0px 2px 6px 0px color-mix(in srgb, #142438 8%, transparent)", "shadow-overlay": "0px 8px 24px 0px color-mix(in srgb, #142438 12%, transparent)",
      "typography-title-font-size": "20px", "typography-title-font-weight": "700", "typography-title-line-height": "28px",
      "typography-item-font-size": "15px", "typography-item-font-weight": "500", "typography-item-line-height": "21px", "typography-item-strong-font-weight": "600",
      "typography-label-font-size": "14px", "typography-label-font-weight": "400", "typography-label-line-height": "20px", "typography-label-medium-font-weight": "500", "typography-label-strong-font-weight": "600",
    };
    expect(Object.fromEntries(Object.keys(expected).map(name => [name, values.get(`--${name}`)]))).toEqual(expected);
  });
  it("웹의 CSS와 화면 코드는 정의된 변수만 쓰고 primitive를 직접 쓰지 않는다", () => {
    const app = readdirSync(new URL("apps/web/app/", root), { recursive: true, encoding: "utf8" }).map(path => `apps/web/app/${path}`);
    const tests = readdirSync(new URL("tests/e2e/", root), { encoding: "utf8" }).map(path => `tests/e2e/${path}`);
    const files = [...app, ...tests].filter(path => /\.(css|tsx?)$/.test(path) && !/\.(generated|test)\.ts$/.test(path));
    expect(files).toContain("apps/web/app/globals.css");
    const text = new Map(files.map(path => [path, read(path).replace(/\/\*[\s\S]*?\*\//g, "")]));
    // layout.tsx의 next/font와 화면 코드의 style 속성이 만드는 변수도 정의로 센다.
    const defined = new Set([...text.values()].flatMap(body => [...body.matchAll(/(?:variable: "|[{;\s"])(--[\w-]+)"?(?=\s*:|" \})/g)].map(match => match[1]!)));
    const used = [...text].flatMap(([path, body]) => [...body.matchAll(/var\(\s*(--[\w-]+)|["'`](--(?:color|space|size|radius|border|shadow|motion|layout|typography|primitive)-[\w-]+)["'`]/g)].map(match => ({ path, name: (match[1] ?? match[2])! })));
    expect(used.length).toBeGreaterThan(200);
    expect(used.filter(({ name }) => !defined.has(name))).toEqual([]);
    expect(used.filter(({ path, name }) => name.startsWith("--primitive-") && path !== "apps/web/app/tokens.css")).toEqual([]);
    // 색 값은 토큰으로만 쓴다.
    const styles = files.filter(path => path.endsWith(".css") && path !== "apps/web/app/tokens.css");
    expect(styles).toContain("apps/web/app/_shell/work-shell.css");
    expect(styles.flatMap(path => [...text.get(path)!.matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl|oklch)a?\(/gi)].map(match => `${path} ${match[0]}`))).toEqual([]);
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
  it("duration·cubicBezier의 별칭을 출력하고 잘못된 곡선·시간을 거절한다", () => {
    const source = {
      duration: { $type: "duration", $value: { value: 100, unit: "ms" } },
      easing: { $type: "cubicBezier", $value: [0, 0, 0.58, 1] },
      alias: { $type: "cubicBezier", $value: "{easing}" },
    };
    expect(tokenCss(source)).toContain("--easing: cubic-bezier(0, 0, 0.58, 1);");
    expect(tokenCss(source)).toContain("--alias: var(--easing);");
    expect(() => tokenCss({ duration: { $type: "duration", $value: { value: -1, unit: "ms" } } })).toThrow("duration 형식 오류");
    expect(() => tokenCss({ easing: { $type: "cubicBezier", $value: [0, 0, 2, 1] } })).toThrow("cubicBezier 형식 오류");
  });
  it("배치가 바뀌는 폭은 값으로만 내고 화면 규칙 파일을 불러오지 않는다", () => {
    const css = tokenCss({ layout: { "menu-collapse-below": { $type: "dimension", $value: { value: 1200, unit: "px" } } } });
    expect(css).toContain("--layout-menu-collapse-below: 1200px;");
    expect(css).not.toMatch(/@import|@media|\.work-/);
  });
  it("화면 CSS의 전환 폭은 토큰 값과 같고 다른 폭을 쓰지 않는다", () => {
    const values = resolved(read("apps/web/app/tokens.css"));
    const allowed = [values.get("--layout-menu-collapse-below"), values.get("--layout-stack-below")];
    const files = readdirSync(new URL("apps/web/app/", root), { recursive: true, encoding: "utf8" }).filter(path => path.endsWith(".css"));
    const queries = files.flatMap(path => [...read(`apps/web/app/${path}`).matchAll(/@media\s*([^{]*\b(?:width|height)\b[^{]*)\{/g)].map(match => ({ path, query: match[1]!.trim() })));
    expect(queries.length).toBeGreaterThan(5);
    expect(queries.filter(({ query }) => !allowed.some(width => query === `(width < ${width})`))).toEqual([]);
    expect(new Set(queries.map(({ query }) => query)).size).toBe(2);
  });
  it("px로 묶은 줄 높이·안쪽 그림자·값 없는 토큰은 만들지 않고 멈춘다", () => {
    const px = (value: number) => ({ value, unit: "px" });
    const title = (lineHeight: unknown) => ({ title: { $type: "typography", $value: { fontSize: px(20), lineHeight } } });
    expect(tokenCss(title(1.4))).toContain("--title-line-height: 28px;");
    expect(() => tokenCss(title(px(28)))).toThrow("줄 높이는 글자 크기에 곱하는 수");
    expect(() => tokenCss({ line: { $type: "dimension", $value: px(28) }, ...title("{line}") })).toThrow("줄 높이는 글자 크기에 곱하는 수");
    const shadow = { offsetX: px(0), offsetY: px(2), blur: px(6), spread: px(0), color: "#142438" };
    expect(tokenCss({ raised: { $type: "shadow", $value: shadow } })).toContain("--raised: 0px 2px 6px 0px #142438;");
    expect(() => tokenCss({ raised: { $type: "shadow", $value: { ...shadow, inset: true } } })).toThrow("안쪽 그림자(inset)");
    expect(() => tokenCss({ raised: { $type: "shadow", $value: [shadow, { ...shadow, inset: true }] } })).toThrow("안쪽 그림자(inset)");
    expect(() => tokenCss({ size: { row: { $type: "dimension", $description: "값을 빠뜨림" } } })).toThrow("토큰 값 없음: size.row");
    expect(() => tokenCss({ size: { row: {} } })).toThrow("토큰 값 없음: size.row");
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
  it("메뉴는 화면이 있는 네 줄만 확정 순서로 보이고 옛 하위 화면은 주문·발주 아래에 둔다", () => {
    expect(workMenus.map(menu => menu.label)).toEqual(["홈", "상품", "주문·발주", "설정"]);
    expect(menuPages("sales").map(page => page.label)).toEqual(["주문함", "발주 차수", "클레임", "예외함", "주문 입력"]);
    // DEC-045: 1단계 메뉴에 두지 않지만 주소는 설정 화면으로 열린다.
    expect(menuPages("settings").map(page => page.label)).toEqual(["판매처 연결", "수집 일정"]);
    for (const path of ["/settings/devices", "/settings/ai"]) expect(workRoute(path).section).toBe("settings");
    expect(workRoute("/search").section).toBe("home");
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
