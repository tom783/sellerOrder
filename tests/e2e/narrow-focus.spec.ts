import { expect, test, type Page } from "@playwright/test";
import { fixtureProductId, fixtureApi, productPage, products } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); });
const active = (page: Page) => page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.textContent?.slice(0, 40) ?? ""}`);

for (const width of [959, 390, 320]) test(`${width} 폭에서 키보드로 상품 상세를 열면 제목으로, 돌아오면 눌렀던 줄로 초점이 간다`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  await page.goto("/products");
  const row = page.locator(`a.product-index-row[href*="/products/${fixtureProductId(7)}"]`);
  const title = page.getByRole("heading", { level: 1 });
  const leaves = [async () => { await page.keyboard.press("Shift+Tab"); await expect(page.locator(".product-back")).toBeFocused(); await page.keyboard.press("Enter"); }, () => page.goBack()];
  for (const leave of leaves) {
    await row.focus(); await page.keyboard.press("Enter");
    await expect(title).toHaveText(products[6]!.name);
    await expect(title).toBeFocused();
    expect(await title.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
    await leave();
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
    expect(await row.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
  }
});

test("상세가 늦게 와도 제목이 나타날 때 초점이 가고, 그 사이 사용자가 옮긴 초점은 빼앗지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const held: (() => void)[] = [];
  await page.route(`**/v1/products/${fixtureProductId(1)}*`, async route => { await new Promise<void>(resolve => { held.push(resolve); }); await route.fulfill({ json: products[0] }); });
  // 불러오는 중 화면은 요청이 가짜 응답에 닿기 전에도 보인다. 붙잡은 요청이 있는 것을 확인하고 놓아준다.
  const release = async () => { await expect.poll(() => held.length).toBe(1); held.shift()!(); };
  await page.goto("/products");
  const row = page.locator(".product-index-row").first(), title = page.getByRole("heading", { level: 1 });
  await row.focus(); await page.keyboard.press("Enter");
  await expect(page.locator(".work-area")).toContainText("상품 상세 불러오는 중");
  await release();
  await expect(title).toBeFocused();
  await page.goBack();
  await expect(row).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".work-area")).toContainText("상품 상세 불러오는 중");
  await page.locator(".product-back").focus();
  await release();
  await expect(title).toHaveText(products[0]!.name);
  await expect(page.locator(".product-back")).toBeFocused();
});

test("상세의 다른 화면에서 돌아와도 눌렀던 줄로 가고 주소로 바로 연 상세는 초점을 옮기지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(`/products/${fixtureProductId(3)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[2]!.name);
  expect(await active(page)).toMatch(/^BODY/);
  await page.getByRole("link", { name: "상품별 발주 설정", exact: true }).click();
  await expect(page).toHaveURL(/fulfillment/);
  await page.locator(".product-back").focus(); await page.keyboard.press("Enter");
  await expect(page.locator(`a.product-index-row[href*="/products/${fixtureProductId(3)}"]`)).toBeFocused();
});

test("목록과 상세가 함께 보이는 폭에서는 누른 줄에 초점이 그대로 있다", async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 780 });
  await page.route("**/v1/products?*", route => route.fulfill({ json: productPage }));
  await page.goto("/products");
  const row = page.locator(".product-index-row").nth(2);
  await row.focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[2]!.name);
  await expect(row).toBeFocused();
});
