import { expect, test, type Page } from "@playwright/test";
import { fixtureProductId, fixtureApi, products, productPage } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); await page.setViewportSize({ width: 390, height: 844 }); });
const button = (page: Page) => page.getByRole("button", { name: /^메뉴/ });
const panel = (page: Page) => page.getByRole("dialog", { name: "메뉴", exact: true });

test("접힌 메뉴 버튼은 홈 밖에서만 먼저 확인할 일 수를 달고 누르면 같은 메뉴가 열린다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".metric-value").nth(1)).toHaveText("127");
  await expect(button(page)).toHaveText("메뉴");
  await page.goto("/sales/orders");
  await expect(page.getByRole("button", { name: "메뉴 먼저 확인할 일 127", exact: true })).toHaveAttribute("aria-expanded", "false");
  await button(page).click();
  await expect(panel(page).locator(".menu-link")).toHaveText(["홈 먼저 확인할 일 127", "상품", "주문·발주", "설정"]);
  await expect(panel(page).locator(".business-name")).toHaveText("제주한라상회");
  await expect(panel(page).locator(".section-menu a")).toHaveText(["주문함", "발주 차수", "클레임", "예외함", "주문 입력"]);
  const box = (await panel(page).boundingBox())!;
  expect(box.width).toBe(240);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  for (const row of await panel(page).locator(".business-name, .menu-link, .section-menu a").all()) expect((await row.boundingBox())!.height).toBe(44);
});

test("메뉴 창은 키보드로 열고 초점을 가두며 Esc로 닫으면 메뉴 버튼으로 돌아온다", async ({ page }) => {
  await page.goto("/products/mapping");
  await expect(button(page)).toContainText("127");
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeVisible();
  const links = panel(page).getByRole("link");
  await expect(links.first()).toBeFocused();
  const count = await links.count();
  expect(count).toBe(9);
  for (let index = 1; index < count; index++) { await page.keyboard.press("Tab"); await expect(links.nth(index)).toBeFocused(); }
  await page.keyboard.press("Tab"); await expect(links.first()).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(links.last()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
  await expect(button(page)).toHaveAttribute("aria-expanded", "false");
  // 창 밖을 눌러도 닫히고 뒤 화면을 다시 쓸 수 있다.
  await button(page).click(); await expect(panel(page)).toBeVisible();
  // 창은 자기를 연 클릭을 지나친 다음 박자부터 바깥 클릭을 듣는다.
  await expect(async () => { await page.mouse.click(20, 800); await expect(panel(page)).toHaveCount(0, { timeout: 500 }); }).toPass();
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
});

test("메뉴 창에서 메뉴와 하위 메뉴를 누르면 이동하고 창이 닫힌다", async ({ page }) => {
  await page.goto("/");
  for (const [name, path, title] of [["상품", "/products", "상품"], ["공급처", "/products/suppliers", "공급처"], ["주문·발주", "/sales/orders", "주문함"], ["예외함", "/sales/exceptions", "예외함"], ["설정", "/settings/connections", "판매처 연결"], ["수집 일정", "/settings/collection", "수집 일정"]] as const) {
    await button(page).click();
    await panel(page).getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(panel(page)).toHaveCount(0);
    if (path !== "/products") await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    else await expect(page.locator(".product-index-row").first()).toBeVisible();
    await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  }
  // 지금 보는 화면을 다시 눌러도 닫힌다.
  await button(page).click();
  await panel(page).getByRole("link", { name: "수집 일정", exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test("메뉴 창을 연 채 1200 이상으로 넓히면 창이 닫히고 화면을 바로 쓸 수 있다", async ({ page }) => {
  await page.setViewportSize({ width: 1199, height: 800 });
  await page.goto("/sales/orders");
  await button(page).click();
  await expect(panel(page)).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator("body")).toHaveCSS("pointer-events", "auto");
  await expect(page.locator("#work-content")).toBeFocused();
  await expect(page.locator("[aria-hidden=true][data-aria-hidden]")).toHaveCount(0);
  await page.getByRole("complementary", { name: "작업 메뉴" }).getByRole("link", { name: "상품", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await page.setViewportSize({ width: 1199, height: 800 });
  await expect(panel(page)).toHaveCount(0); // 다시 좁혀도 저절로 열리지 않는다.
});

const longList = Array.from({ length: 30 }, (_, index) => ({ ...products[index % products.length]!, id: fixtureProductId(index + 1), name: `${products[index % products.length]!.name} ${index + 1}` }));
const back = (page: Page) => page.locator(".product-back");
async function longProducts(page: Page) {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: longList } }));
}

test("좁은 폭의 상품 상세를 주소로 바로 열어도 돌아가기 줄은 상품 목록으로 간다", async ({ page }) => {
  await page.goto(`/products/${fixtureProductId(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  await expect(page.locator(".product-index")).toBeHidden();
  await expect(back(page)).toHaveText("상품");
  const row = (await back(page).boundingBox())!, head = (await page.locator(".work-head").boundingBox())!, surface = (await page.locator(".work-surface").boundingBox())!;
  expect(row.height).toBe(44);
  expect(row.y).toBe(head.y + head.height);
  expect(surface.y).toBeGreaterThanOrEqual(row.y + row.height);
  await back(page).click();
  await expect(page).toHaveURL(new RegExp(String.raw`\/products(?:\?product=${fixtureProductId(1)})?$`));
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await expect(page.locator(".work-area")).toBeHidden();
  await expect(back(page)).toHaveCount(0);
});

test("좁은 폭에서 목록에서 들어온 상세는 맨 위를 보이고 돌아가기 줄과 뒤로 가기 모두 보던 자리로 돌아온다", async ({ page }) => {
  await longProducts(page);
  await page.goto("/products");
  await expect(page.locator(".product-index-row")).toHaveCount(30);
  for (const leave of [() => back(page).click(), () => page.goBack()]) {
    const row = page.locator(`.product-index-row[href*="/products/${fixtureProductId(2)}"]`).first();
    await page.locator(".product-index-row").nth(14).evaluate(element => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 200));
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(500);
    await page.locator(".product-index-row").nth(14).click();
    await expect(back(page)).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await leave();
    await expect(row).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
    await expect(page.locator(".product-index-row").nth(14)).toBeInViewport();
  }
});

test("상품 화면은 959에서 목록과 상세를 하나씩 보이고 960에서는 함께 보이며 돌아가기 줄이 없다", async ({ page }) => {
  await page.setViewportSize({ width: 959, height: 800 });
  await page.goto(`/products/${fixtureProductId(1)}`);
  await expect(back(page)).toBeVisible();
  await expect(page.locator(".product-index")).toBeHidden();
  await expect(page.locator(".work-area")).toBeVisible();
  await page.setViewportSize({ width: 960, height: 800 });
  await expect(back(page)).toBeHidden();
  await expect(page.locator(".product-index")).toBeVisible();
  await expect(page.locator(".work-area")).toBeVisible();
  // 홈의 상품 상세와 상품 메뉴의 하위 화면에는 돌아가기 줄이 없다.
  await page.setViewportSize({ width: 959, height: 800 });
  for (const path of [`/?product=${fixtureProductId(1)}`, "/products", "/products/mapping"]) { await page.goto(path); await expect(page.locator(".work-surface")).toBeVisible(); await expect(back(page)).toHaveCount(0); }
});
