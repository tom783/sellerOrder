import { expect, test, type Locator, type Page } from "@playwright/test";
import { dashboard, fixtureApi, legacyDashboard, problem } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  await expect(page.locator(".product-index-row")).toHaveCount(12);
});
const menu = (page: Page) => page.getByRole("complementary", { name: "작업 메뉴", exact: true });
const token = (page: Page, name: string) => page.evaluate(role => {
  const probe = document.createElement("span"); probe.style.color = `var(${role})`; document.body.append(probe);
  const color = getComputedStyle(probe).color; probe.remove(); return color;
}, name);
const style = (target: Locator, name: string) => target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
const width = (page: Page, selector: string) => page.locator(selector).evaluate(element => element.getBoundingClientRect().width);

test("옛 접힘 없이 세 칸을 유지하고 960 이상에서 가로로 넘치지 않는다", async ({ page }) => {
  for (const path of ["/", "/?product=product-1", "/products", "/products/product-1", "/sales/orders", "/settings/connections", "/search"]) {
    await page.goto(path);
    await expect(menu(page)).toBeVisible();
    for (const viewport of [1440, 1200, 1199, 1182, 1181, 1024, 960]) {
      await page.setViewportSize({ width: viewport, height: 768 });
      expect(await width(page, ".work-menu"), `${path} ${viewport}`).toBe(232);
      if (["/", "/products/product-1"].includes(path)) expect(await width(page, ".work-area"), `${path} ${viewport}`).toBe(viewport - 232 - 366);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} ${viewport}`).toBe(viewport);
      expect(await page.locator(".work-area").evaluate(element => element.scrollWidth - element.clientWidth), `${path} ${viewport}`).toBeLessThanOrEqual(1);
    }
  }
  await page.goto("/products");
  expect(await width(page, ".product-index")).toBe(366);
  await expect(page.getByRole("button", { name: "메뉴 펼치기" })).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "제품 메뉴", exact: true }).getByRole("link", { name: "상품 연결", exact: true })).toBeVisible();
});

test("긴급 수는 이름과 숫자로 읽히고 말풍선 글은 두지 않는다", async ({ page }) => {
  const home = menu(page).getByRole("link", { name: "홈, 긴급 103건", exact: true });
  await expect(home).toBeVisible();
  await expect(menu(page).locator("[title]")).toHaveCount(0);
  await expect(page.locator("#home-badge")).toBeVisible();
  await expect(page.locator("#home-badge")).toContainText("103");
});

test("배지 점은 8px이고 둘레 2px는 뒤에 있는 메뉴 바탕과 같은 색이다", async ({ page }) => {
  const dot = menu(page).locator(".menu-badge-dot");
  await expect(dot).toHaveAttribute("aria-hidden", "true");
  await expect(dot).toHaveCSS("visibility", "hidden"); // 펼친 메뉴에는 숫자가 보인다.
  for (const property of ["width", "height"]) await expect(dot).toHaveCSS(property, "8px");
  await expect(dot).toHaveCSS("border-top-width", "2px");
  expect(await style(dot, "background-color")).toBe(await style(page.locator("#home-badge"), "color"));
  expect(await style(dot, "border-top-color")).toBe(await token(page, "--color-bg-nav-current"));
  await page.goto("/products");
  await expect(dot).toHaveCount(1);
  expect(await style(dot, "border-top-color")).toBe(await token(page, "--color-bg-canvas"));
  expect(await style(menu(page), "background-color")).toBe(await token(page, "--color-bg-canvas"));
});

test("0·미지원 카운트에는 점이나 긴급 이름을 만들지 않고 기존 배지를 구분한다", async ({ page }) => {
  for (const [data, text] of [[{ ...dashboard, counts: { ...dashboard.counts, urgent: { ...dashboard.counts.urgent, value: 0 } } }, "0"], [legacyDashboard, "미지원"]] as const) {
    await page.route("**/v1/dashboard?*", route => route.fulfill({ json: data }));
    await page.reload();
    await expect(page.locator("#home-badge")).toContainText(text);
    await expect(menu(page).getByRole("link", { name: "홈", exact: true })).toHaveCount(1);
    await expect(menu(page).locator(".menu-badge-dot")).toHaveCount(0);
  }
});

test("키보드 초점은 2px 선으로 보이고 가장자리가 잘리는 줄과 칸에서는 안쪽에 그린다", async ({ page }) => {
  const color = await token(page, "--color-border-focus");
  const ring = (offset: string) => ({ line: "solid", size: "2px", color, offset });
  const focused = () => page.evaluate(() => { const { outlineStyle: line, outlineWidth: size, outlineColor: color, outlineOffset: offset } = getComputedStyle(document.activeElement!); return { line, size, color, offset }; });
  await page.keyboard.press("Tab");
  await expect(page.getByText("본문으로 이동", { exact: true })).toBeFocused();
  expect(await focused()).toEqual(ring("2px"));
  await page.keyboard.press("Tab");
  await expect(menu(page).getByRole("link", { name: "sellerOrder", exact: true })).toBeFocused();
  expect(await focused()).toEqual(ring("-2px"));
  await page.keyboard.press("Tab");
  await expect(menu(page).getByRole("link", { name: "검색", exact: true })).toBeFocused();
  expect(await focused()).toEqual(ring("-2px"));
  for (const [target, offset] of [
    [page.getByRole("searchbox", { name: "상품명 검색" }), "2px"], [page.getByRole("button", { name: "검색", exact: true }), "2px"],
    [page.locator(".product-index-row").first(), "-2px"], [page.locator(".metric-choice").nth(1), "-2px"], [page.getByRole("link", { name: "판매처 연결", exact: true }), "2px"],
  ] as const) {
    await target.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    expect(await focused()).toEqual(ring(offset));
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings\/connections/);
});

test("가리킴·누름 색은 고르지 않은 줄과 칸에만 바뀐다", async ({ page }) => {
  await page.goto("/?product=product-1");
  await expect(page.locator(".product-index-row[aria-current]")).toHaveCount(1);
  const menuLink = menu(page).getByRole("link", { name: "제품", exact: true });
  for (const [target, hover, pressed] of [
    [page.locator(".product-index-row:not([aria-current])").first(), "--color-bg-row-hover", "--color-bg-row-pressed"],
    [menuLink, "--color-bg-row-hover", "--color-bg-row-pressed"],
    [page.locator(".metric-header:not(.metric-selected) .metric-choice").first(), "--color-bg-summary-cell-hover", "--color-bg-summary-cell-pressed"],
    [page.locator(".primary-action"), "--color-action-primary-bg-hover", "--color-action-primary-bg-pressed"],
    [page.getByRole("button", { name: "검색", exact: true }), "--color-action-outline-bg-hover", "--color-action-outline-bg-pressed"],
  ] as const) {
    await target.hover();
    expect(await style(target, "background-color"), hover).toBe(await token(page, hover));
    await expect(target).not.toHaveCSS("text-decoration-line", "underline");
    await page.mouse.down();
    expect(await style(target, "background-color"), pressed).toBe(await token(page, pressed));
    await page.mouse.move(700, 5); await page.mouse.up(); // 놓기 전에 벗어나 이동하지 않는다.
  }
  for (const target of [page.locator(".product-index-row[aria-current]"), menu(page).locator(".menu-link[aria-current]"), page.locator(".metric-selected .metric-choice")]) {
    await page.mouse.move(700, 5);
    const before = await style(target, "background-color");
    await target.hover();
    expect(await style(target, "background-color")).toBe(before);
    await page.mouse.down();
    expect(await style(target, "background-color")).toBe(before);
    await page.mouse.move(700, 5); await page.mouse.up();
  }
  const link = page.getByRole("link", { name: "선택 풀기", exact: true });
  await expect(link).toHaveCSS("text-decoration-line", "none");
  await link.hover();
  await expect(link).toHaveCSS("text-decoration-line", "underline");
});

test("터치 기기에는 가리킴 색이 없고 줄을 누르면 바로 이동한다", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true });
  const touch = await context.newPage();
  try {
    await fixtureApi(touch);
    await touch.goto("/products");
    const row = touch.locator(".product-index-row").nth(1);
    await expect(row).toBeVisible();
    expect(await touch.evaluate(() => matchMedia("(hover: hover) and (pointer: fine)").matches)).toBe(false);
    const before = await style(row, "background-color");
    await row.hover();
    expect(await style(row, "background-color")).toBe(before);
    await menu(touch).getByRole("link", { name: /^홈(?:,|$)/ }).tap();
    await expect(touch).toHaveURL(/\/$/);
  } finally { await context.close(); }
});

test("못 누르는 버튼은 한 가지 색이고 못 누르는 요약 칸은 모양을 그대로 둔다", async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 60 } }));
  await page.reload();
  const cell = page.locator(".metric-choice").nth(1);
  await expect(cell).toBeDisabled();
  await cell.hover({ force: true });
  await expect(cell).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const button = page.getByRole("button", { name: /초 후 다시 시도/ }).first();
  await expect(button).toBeDisabled();
  await button.hover({ force: true });
  expect(await style(button, "background-color")).toBe(await token(page, "--color-action-disabled-bg"));
  expect(await style(button, "color")).toBe(await token(page, "--color-action-disabled-fg"));
  await expect(button).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
});
