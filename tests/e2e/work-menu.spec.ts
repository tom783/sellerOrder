import { expect, test, type Page } from "@playwright/test";
import { dashboard, fixtureApi, legacyDashboard } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  await expect(page.locator(".product-index-row")).toHaveCount(12);
});
const menu = (page: Page) => page.getByRole("complementary", { name: "작업 메뉴", exact: true });
async function freezeTimers(page: Page) {
  const time = new Date("2026-12-19T01:00:00Z");
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
}
async function geometry(page: Page) {
  return page.evaluate(() => Object.fromEntries([".work-menu-slot", ".product-index", ".work-area"].map(selector => {
    const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
    return [selector, { x, y, width, height }];
  })));
}

test("1024에서 72·366·586을 유지하고 전체 메뉴가 불투명 겹침 면으로 열린다", async ({ page }) => {
  const before = await geometry(page);
  expect(before[".work-menu-slot"]!.width).toBe(72);
  expect(before[".product-index"]).toEqual({ x: 72, y: 0, width: 366, height: 768 });
  expect(before[".work-area"]!.width).toBe(586);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
  await page.mouse.move(35, 126);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await expect(menu(page).getByRole("link", { name: "검색", exact: true }).locator(".menu-label")).toHaveCSS("opacity", "1");
  expect(await geometry(page)).toEqual(before);
  await expect(menu(page)).toHaveCSS("width", "232px");
  await expect(menu(page)).toHaveCSS("background-color", "rgb(255, 255, 255)");
  expect(await menu(page).evaluate(el => getComputedStyle(el).boxShadow)).not.toBe("none");
  await expect(menu(page).getByRole("link", { name: /^홈(?:,|$)/ })).toHaveAttribute("aria-current", "page");
});

test("hover의 100·200ms 지연과 Escape 대기 취소·새 외부 진입을 지킨다", async ({ page }) => {
  await freezeTimers(page);
  await page.mouse.move(35, 126);
  await page.clock.runFor(99);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.keyboard.press("Escape");
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.mouse.move(35, 178);
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.mouse.move(500, 10);
  await page.mouse.move(35, 126);
  await page.clock.runFor(100);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.mouse.move(500, 10);
  await page.mouse.move(35, 126);
  await page.clock.runFor(100);
  await page.mouse.move(500, 10);
  await page.clock.runFor(199);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.clock.runFor(1);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
});

test("외부 focus-visible로 열고 Escape 뒤 내부 Tab은 닫힘·포커스·링크를 보존한다", async ({ page }) => {
  await freezeTimers(page);
  await page.keyboard.press("Tab");
  await expect(page.getByText("본문으로 이동", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  const brand = menu(page).getByRole("link", { name: "sellerOrder", exact: true });
  await expect(brand).toBeFocused();
  expect(await brand.evaluate(el => el.matches(":focus-visible"))).toBe(true);
  await page.clock.runFor(100);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Escape");
  await expect(brand).toBeFocused();
  await page.keyboard.press("Tab");
  const search = menu(page).getByRole("link", { name: "검색", exact: true });
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("outline-style", "solid");
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await page.clock.runFor(100);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(200);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.keyboard.press("Tab");
  await page.clock.runFor(100);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search$/);
});

test("포인터·초점 중 하나라도 남으면 유지하고 교차 진입이 닫기 타이머를 취소한다", async ({ page }) => {
  await freezeTimers(page);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.clock.runFor(100);
  await page.mouse.move(35, 126);
  await page.clock.runFor(100);
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Tab");
  await page.mouse.move(500, 10);
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.keyboard.press("Shift+Tab");
  await page.clock.runFor(150);
  await page.mouse.move(35, 126);
  await page.clock.runFor(100);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.mouse.move(500, 10);
  await page.clock.runFor(200);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
});

test("1181·1182 경계 변경과 연속 진입·이탈에서 이전 열기·닫기 타이머를 버린다", async ({ page }) => {
  await freezeTimers(page);
  await page.mouse.move(35, 126);
  await page.clock.runFor(50);
  await page.setViewportSize({ width: 1182, height: 768 });
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  expect((await geometry(page))[".work-menu-slot"]!.width).toBe(232);
  await page.setViewportSize({ width: 1181, height: 768 });
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  expect((await geometry(page))[".work-menu-slot"]!.width).toBe(72);
  for (let i = 0; i < 3; i++) {
    await page.mouse.move(500, 10);
    await page.mouse.move(35, 126);
    await page.clock.runFor(50);
    await page.mouse.move(500, 10);
  }
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.mouse.move(35, 126);
  await page.clock.runFor(100);
  await page.mouse.move(500, 10);
  await page.setViewportSize({ width: 1182, height: 768 });
  await page.setViewportSize({ width: 1181, height: 768 });
  await page.clock.runFor(500);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1181);
});

test("동작 줄이기는 지연·전환을 0으로 만들고 진행 중 열기 요청도 즉시 끝낸다", async ({ page }) => {
  await freezeTimers(page);
  await page.mouse.move(35, 126);
  await page.clock.runFor(50);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  const styles = await menu(page).evaluate(el => [el, ...el.querySelectorAll(".menu-label,.wordmark-short")].map(item => getComputedStyle(item).transitionDuration));
  expect(styles.every(value => value.split(",").every(duration => parseFloat(duration) === 0))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.mouse.move(500, 10);
  await page.mouse.move(35, 126);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await page.mouse.move(500, 10);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(menu(page)).toHaveAttribute("data-open", "true");
});

test("공통 셸 소비 경로와 R136 두 폭만 보존하며 내부 메뉴도 초점·이동을 유지한다", async ({ page }) => {
  for (const path of ["/?product=product-1", "/products", "/products/product-1", "/sales/orders", "/settings/connections", "/search"]) {
    await page.goto(path);
    await expect(menu(page)).toBeVisible();
    expect((await geometry(page))[".work-menu-slot"]!.width).toBe(72);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
    await expect(page.locator("[data-qa-allow]")).toHaveCount(0);
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/products/product-1");
    await expect(page.locator(".work-shell")).toHaveAttribute("data-qa-allow", "F12");
    expect((await geometry(page))[".work-menu-slot"]!.width).toBe(72);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(menu(page)).toHaveAttribute("data-open", "true");
    await page.getByRole("navigation", { name: "제품 메뉴", exact: true }).getByRole("link", { name: "상품 연결", exact: true }).click();
    await expect(page).toHaveURL(/\/products\/mapping/);
    await expect(page.locator("[data-qa-allow]")).toHaveCount(0);
  }
});

test("터치 포인터는 hover를 만들지 않고 기존 링크를 따라간다", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  const touch = await context.newPage();
  try {
    await fixtureApi(touch);
    await touch.goto("/products");
    await expect(touch.locator(".product-index-row")).toHaveCount(12);
    await menu(touch).getByRole("link", { name: /^홈(?:,|$)/ }).tap();
    await expect(touch).toHaveURL(/\/$/);
    await touch.waitForTimeout(300);
    await expect(menu(touch)).toHaveAttribute("data-open", "false");
  } finally { await context.close(); }
});

test("접힌 하위 메뉴의 빈 공간을 없애고 Escape 당시 하위 링크 초점은 보존한다", async ({ page }) => {
  await page.goto("/products");
  const sub = page.getByRole("navigation", { name: "제품 메뉴", exact: true, includeHidden: true });
  await expect(sub).toHaveCSS("visibility", "hidden");
  expect((await sub.boundingBox())?.height ?? 0).toBe(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  const first = sub.getByRole("link", { name: "상품 목록", exact: true });
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "solid");
  await expect(sub).toHaveCSS("visibility", "visible");
  await page.keyboard.press("Tab");
  await expect(sub.getByRole("link", { name: "상품 연결", exact: true })).toBeFocused();
  await page.waitForTimeout(300);
  await expect(menu(page)).toHaveAttribute("data-open", "false");
});

test("접힌 양수 배지는 오른쪽 위 8px 점과 같은 색·이름으로 보이고 펼친 숫자를 보존한다", async ({ page }) => {
  const home = menu(page).getByRole("link", { name: "홈, 긴급 103건", exact: true });
  await expect(home).toHaveAttribute("title", "홈, 긴급 103건");
  const dot = home.locator(".menu-badge-dot");
  await expect(dot).toHaveCSS("visibility", "visible");
  await expect(dot).toHaveCSS("width", "8px");
  await expect(dot).toHaveCSS("height", "8px");
  await expect(dot).toHaveText("");
  await expect(dot).toHaveAttribute("aria-hidden", "true");
  const iconBox = (await home.locator(".menu-icon").boundingBox())!;
  const dotBox = (await dot.boundingBox())!;
  expect(dotBox.x).toBe(iconBox.x + iconBox.width - 4);
  expect(dotBox.y).toBe(iconBox.y - 4);
  expect(await dot.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(await page.locator("#home-badge").evaluate(el => getComputedStyle(el).color));
  await expect(page.getByRole("button", { name: "메뉴 펼치기" })).toHaveCount(0);
  await page.mouse.move(35, 178);
  await expect(menu(page)).toHaveAttribute("data-open", "true");
  await expect(dot).toHaveCSS("visibility", "hidden");
  await expect(page.locator("#home-badge")).toContainText("103");
  await expect(page.locator("#home-badge")).toHaveCSS("opacity", "1");
});

test("0·미지원 카운트에는 점이나 긴급 이름을 만들지 않고 기존 배지를 구분한다", async ({ page }) => {
  for (const [data, text] of [[{ ...dashboard, counts: { ...dashboard.counts, urgent: { ...dashboard.counts.urgent, value: 0 } } }, "0"], [legacyDashboard, "미지원"]] as const) {
    await page.route("**/v1/dashboard?*", route => route.fulfill({ json: data }));
    await page.reload();
    await expect(page.locator("#home-badge")).toContainText(text);
    await expect(menu(page).getByRole("link", { name: "홈", exact: true })).toHaveAttribute("title", "홈");
    await expect(menu(page).locator(".menu-badge-dot")).toHaveCount(0);
  }
});

test("375·800은 넘침을 예외로 숨기지 않고 320·390만 R136으로 표시한다", async ({ page }) => {
  for (const width of [320, 375, 390, 800, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    await expect.poll(() => page.locator(".work-shell").getAttribute("data-qa-allow")).toBe(width === 320 || width === 390 ? "F12" : null);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width === 1024 ? 1024 : 1022);
  }
});

test("터치 1024에서 버튼 토글·바깥 탭·선택·Esc 뒤 첫 아이콘 탭 이동을 유지한다", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  const touch = await context.newPage();
  try {
    await fixtureApi(touch);
    await touch.goto("/products");
    await expect(touch.locator(".product-index-row")).toHaveCount(12);
    const toggle = touch.getByRole("button", { name: "메뉴 펼치기", exact: true });
    const box = (await toggle.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await touch.keyboard.press("Tab");
    await touch.keyboard.press("Tab");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await touch.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await touch.keyboard.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await menu(touch).getByRole("link", { name: "홈, 긴급 103건", exact: true }).tap();
    await expect(touch).toHaveURL(/\/$/);
    await expect(menu(touch)).toHaveAttribute("data-open", "false");
    for (const close of ["toggle", "outside", "Escape", "selection"]) {
      const before = await geometry(touch);
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(menu(touch)).toHaveCSS("width", "232px");
      await expect(menu(touch)).toHaveCSS("transition-duration", "0.18s");
      await expect(menu(touch)).toHaveCSS("transition-timing-function", "cubic-bezier(0, 0, 0.58, 1)");
      expect(await geometry(touch)).toEqual(before);
      if (close === "toggle") await toggle.tap();
      if (close === "outside") await touch.touchscreen.tap(650, 30);
      if (close === "Escape") {
        await toggle.focus();
        await touch.keyboard.press("Escape");
        await expect(toggle).toBeFocused();
      }
      if (close === "selection") await menu(touch).getByRole("link", { name: "제품", exact: true }).tap();
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await touch.waitForTimeout(250);
      await menu(touch).getByRole("link", { name: "검색", exact: true }).tap();
      await expect(touch).toHaveURL(/\/search$/);
      await expect(menu(touch)).toHaveAttribute("data-open", "false");
    }
    await touch.emulateMedia({ reducedMotion: "reduce" });
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(menu(touch)).toHaveCSS("transition-duration", "0s");
    await touch.setViewportSize({ width: 1182, height: 768 });
    await expect(toggle).toBeHidden();
    await expect(menu(touch)).toHaveAttribute("data-open", "false");
    await touch.setViewportSize({ width: 1181, height: 768 });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  } finally { await context.close(); }
});
