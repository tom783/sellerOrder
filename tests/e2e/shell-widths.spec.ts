import { expect, test, type Page } from "@playwright/test";
import { fixtureProductId, fixtureApi } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); });
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;
const button = (page: Page) => page.getByRole("button", { name: /^메뉴/ });

test("1200부터 왼쪽 메뉴가 늘 보이고 1199부터는 메뉴 버튼으로 접힌다", async ({ page }) => {
  for (const path of ["/", "/products", "/sales/orders", "/settings/connections"]) {
    await page.goto(path);
    await expect(page.locator(".work-surface")).toBeVisible();
    for (const width of [1440, 1200, 1199, 960, 959, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const wide = width >= 1200;
      await expect(page.getByRole("complementary", { name: "작업 메뉴" }), `${path} ${width}`).toBeVisible({ visible: wide });
      await expect(button(page), `${path} ${width}`).toBeVisible({ visible: !wide });
      if (wide) expect((await box(page, ".work-menu")).width).toBe(212);
      await expect(page.getByRole("link", { name: "sellerOrder", exact: true })).toHaveCount(1);
    }
  }
});

test("960부터 목록과 상세가 나란하고 959부터는 요약 띠·목록·상세가 한 칸으로 쌓인다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".task-row")).toHaveCount(12);
  await expect(page.locator(".metric-value")).toHaveCount(4);
  for (const width of [1440, 1200, 1199, 960, 959, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const band = await box(page, ".metric-grid"), surface = await box(page, ".work-surface"), list = await box(page, ".work-list"), detail = width >= 960 ? await box(page, ".work-area") : null;
    // 요약 띠는 늘 맨 위 전체 폭이다.
    expect(band.x, `${width}`).toBe(surface.x); expect(band.width, `${width}`).toBe(surface.width);
    expect(band.y + band.height, `${width}`).toBeLessThanOrEqual(surface.y);
    if (detail) {
      expect(detail.x, `${width}`).toBe(list.x + list.width); expect(detail.y, `${width}`).toBe(list.y);
      expect(list.width, `${width}`).toBeGreaterThan(detail.width);
      // 화면 높이 안에서 목록과 상세가 따로 넘어간다.
      expect(await page.evaluate(() => document.documentElement.scrollHeight), `${width}`).toBe(800);
      if (width === 1440) expect([list.width, detail.width].map(Math.round)).toEqual([604, 568]);
    } else {
      // 고른 것이 없으면 목록만 보인다. 할 일이 있는 날에는 판매 현황을 두지 않는다(SCR-01).
      await expect(page.locator(".work-area")).toBeHidden(); expect(list.width, `${width}`).toBe(surface.width);
    }
  }
  await page.locator(".task-row").first().click(); await expect(page.locator(".work-area")).toBeVisible();
  const list = await box(page, ".work-list"), detail = await box(page, ".work-area");
  expect(detail.y).toBeGreaterThanOrEqual(list.y + list.height); expect(detail.x).toBe(list.x); expect(detail.width).toBe(list.width);
});

test("홈 검색 칸은 어느 폭에서든 하나만 보인다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".task-row")).toHaveCount(12);
  for (const width of [1440, 1200, 1199, 960, 959, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
    await expect(input, `${width}`).toHaveCount(1);
    await expect(input).toHaveAttribute("placeholder", "상품명으로 검색");
  }
});

const paths = [
  "/", `/?product=${fixtureProductId(1)}`, "/search",
  "/products", "/products/mapping", "/products/fulfillment", "/products/suppliers", "/products/templates", `/products/${fixtureProductId(1)}`, `/products/${fixtureProductId(1)}/sales`, `/products/${fixtureProductId(1)}/fulfillment`,
  "/sales/orders", "/sales/batches", "/sales/claims", "/sales/exceptions", "/sales/intake",
  "/settings/connections", "/settings/collection", "/settings/devices", "/settings/ai",
];
for (const path of paths) test(`가로로 넘치지 않는다: ${path}`, async ({ page }) => {
  await page.goto(path);
  await expect(page.locator(".work-surface")).toBeVisible();
  await page.waitForLoadState("networkidle");
  for (const width of [1440, 1200, 1199, 1024, 960, 959, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}`).toBe(width);
    // 상세 안에서 잘리거나 옆으로 넘기는 내용도 없다.
    expect(await page.locator(".work-area, .work-list").evaluateAll(elements => elements.map(element => element.scrollWidth - element.clientWidth)), `${width}`).toEqual([0, 0]);
  }
});

test("200% 확대에서도 메뉴와 본문을 쓸 수 있다", async ({ browser }) => {
  // 1440×900을 200%로 확대하면 창은 720×450이 되고 한 점이 두 배로 그려진다.
  const context = await browser.newContext({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  try {
    await fixtureApi(page);
    for (const path of ["/", `/products/${fixtureProductId(1)}`, "/sales/orders", "/settings/connections"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(720);
      await button(page).click();
      const last = page.getByRole("dialog").getByRole("link", { name: "설정", exact: true });
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      const panel = (await page.getByRole("dialog").boundingBox())!;
      expect(panel.y + panel.height, path).toBeLessThanOrEqual(450);
      await page.keyboard.press("Escape");
    }
  } finally { await context.close(); }
});

test("움직임 줄이기를 켜면 셸에 움직임이 없다", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/products");
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await button(page).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const moving = await page.evaluate(() => [...document.querySelectorAll(".work-shell, .work-shell *")].filter(element => {
    const style = getComputedStyle(element);
    return [style.transitionDuration, style.animationDuration].some(value => value.split(",").some(part => parseFloat(part) > 0.001));
  }).map(element => element.className));
  expect(moving).toEqual([]);
});
