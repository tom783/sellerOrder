import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { dashboard, fixtureApi, problem, productPage, products } from "./fixtures.ts";

async function capture(page: Page, name: string) {
  if (!process.env.E2E_CAPTURE_DIR) return;
  await mkdir(process.env.E2E_CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: join(process.env.E2E_CAPTURE_DIR, name) });
}

test.beforeEach(async ({ page }) => { await fixtureApi(page); });

test("여섯 메뉴가 공통 셸과 현재 위치를 유지한다", async ({ page }) => {
  await page.goto("/");
  for (const [label, path] of [["상품", "/products"], ["주문", "/orders"], ["발주", "/purchases"], ["연결", "/connections"], ["내 상점", "/shop"], ["홈", "/"]]) {
    await page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path === "/" ? "/$" : path + "$"}`));
    await expect(page.getByRole("navigation").getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: /상품 목록/ }).first()).toBeVisible();
  }
});

test("머리 수치는 실제 텍스트·Pretendard 800·72/80·-3%이고 승인 색을 쓴다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".metric-value")).toHaveText(["3", "120", "11"]);
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.locator(".metric-value").first().evaluate(element => {
    const style = getComputedStyle(element);
    return { tag: element.tagName, children: element.children.length, size: style.fontSize, weight: style.fontWeight, line: style.lineHeight, spacing: style.letterSpacing, font: style.fontFamily.toLowerCase(), color: style.color };
  });
  expect(metrics).toMatchObject({ tag: "SPAN", children: 0, size: "72px", weight: "800", line: "80px", spacing: "-2.16px", color: "rgb(28, 68, 207)" });
  expect(metrics.font).toContain("pretendard");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: ".metric-value" });
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  expect(fonts.some(font => font.isCustomFont && font.familyName.includes("Pretendard"))).toBe(true);
  await cdp.detach();
});

test("상품 선택·상단 이동·새로고침·뒤로 가기에서 상품과 기간·거르기를 유지한다", async ({ page }) => {
  const filters = "from=2026-11-15T15%3A00%3A00Z&to=2026-12-15T15%3A00%3A00Z&salesChannel=토스쇼핑&groupBy=supplier&q=사과";
  await page.goto(`/products?${filters}`);
  await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await page.locator(".product-index-row").filter({ hasText: "청송 부사 사과" }).click();
  await expect(page).toHaveURL(/\/products\/product-2\?/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  await page.getByRole("navigation").getByRole("link", { name: "주문", exact: true }).click();
  await expect(page).toHaveURL(/\/orders\?/);
  expect(new URL(page.url()).searchParams.get("product")).toBe("product-2");
  expect(new URL(page.url()).searchParams.get("q")).toBe("사과");
  expect(new URL(page.url()).searchParams.get("groupBy")).toBe("supplier");
  await page.reload();
  await expect(page.locator(".product-context")).toContainText("청송 부사 사과");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  await page.getByRole("button", { name: /청송 부사 사과/ }).first().click();
  await expect(page.locator(".product-index-row[aria-current]")).toContainText("청송 부사 사과");
});

test("상품 목록의 스크롤 위치와 순서는 상품을 바꿔도 유지한다", async ({ page }) => {
  await page.goto("/products");
  await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await page.locator(".product-results").evaluate(element => { element.scrollTop = 200; });
  const before = await page.locator(".product-results").evaluate(element => element.scrollTop);
  await page.locator(".product-index-row").filter({ hasText: "장수 사과" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("장수 사과");
  await page.getByRole("button", { name: /장수 사과/ }).first().click();
  expect(await page.locator(".product-results").evaluate(element => element.scrollTop)).toBeGreaterThanOrEqual(before);
  await expect(page.locator(".product-index-row").first()).toContainText("해남 꿀고구마");
});

test("키보드로 선택기를 열고 닫으면 초점이 원래 버튼으로 돌아간다", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: /상품 목록/ }).first();
  await trigger.focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "상품 목록" })).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  expect(await page.locator("#product-picker").evaluate(element => element.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("검색을 URL에 저장하고 직접 접속한 상품을 표시한다", async ({ page }) => {
  await page.goto("/products/product-1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");
  await expect(page).toHaveURL(/q=/);
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await page.keyboard.press("Escape"); await page.reload();
  await expect(page.getByRole("searchbox", { name: "상품명 검색", exact: true })).toHaveValue("사과");
});

test("등록된 상품 없음과 검색 결과 없음을 구분한다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: [] } }));
  await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.getByText("등록된 상품이 없습니다.")).toBeVisible();
  await capture(page, "state-empty.png");
  await page.getByRole("searchbox", { name: "목록에서 상품명 검색" }).fill("없는상품");
  await page.getByRole("searchbox", { name: "목록에서 상품명 검색" }).press("Enter");
  await expect(page.getByText("검색한 상품이 없습니다.")).toBeVisible();
});

test("느린 응답 동안 수치를 0으로 만들지 않는다", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/dashboard?*", async route => { await gate; await route.fulfill({ json: dashboard }); });
  await page.goto("/");
  await expect(page.getByRole("status")).toContainText("불러오는 중");
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await capture(page, "state-loading.png");
  release(); await expect(page.locator(".metric-value")).toHaveCount(3);
});

for (const [status, code, message] of [[401, "UNAUTHENTICATED", "로그인 상태"], [403, "OWNER_REQUIRED", "권한"], [404, "NOT_FOUND", "불러올 수 없"], [503, "TEMPORARILY_UNAVAILABLE", "불러오지 못"]] as const) {
  test(`${status} API 실패를 표시하고 재시도로 회복한다`, async ({ page }) => {
    let failed = true;
    await page.route("**/v1/products?*", route => route.fulfill(failed ? { status, json: problem(code, status, status === 503) } : { json: productPage }));
    await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
    await expect(page.locator(".read-status[role=alert]")).toContainText(message);
    if (status === 503) await capture(page, "state-error-503.png");
    failed = false; await page.getByRole("button", { name: "다시 시도", exact: true }).click();
    await expect(page.locator(".product-index-row")).toHaveCount(12);
  });
}

test("호출 제한의 대기 시간을 지키고 잘못된 성공 응답을 오류로 처리한다", async ({ page }) => {
  let calls = 0;
  await page.route("**/v1/products?*", route => route.fulfill(++calls === 1 ? { status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 1 } } : { json: { items: "잘못된 목록" } }));
  await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.getByRole("button", { name: "1초 후 다시 시도" })).toBeDisabled();
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.locator(".read-status[role=alert]")).toContainText("응답을 확인하지 못했습니다");
});

test("다음 페이지 실패는 기존 상품을 유지하며 cursor로 다시 불러온다", async ({ page }) => {
  let failMore = true;
  await page.route("**/v1/products?*", route => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    return route.fulfill(cursor ? failMore ? { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) } : { json: { ...productPage, items: [products[1]] } } : { json: { ...productPage, items: [products[0]], hasMore: true, nextCursor: "synthetic-next" } });
  });
  await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await page.getByRole("button", { name: "상품 더 보기" }).click();
  await expect(page.locator(".read-status[role=alert]")).toBeVisible(); await expect(page.locator(".product-index-row")).toHaveCount(1);
  failMore = false; await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.locator(".product-index-row")).toHaveCount(2);
});

test("정보 없는 금액과 늦은 수집을 숨기지 않는다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: [{ ...products[2], stale: true }] } }));
  await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.locator(".product-index-row")).toContainText("판매 금액 정보 없음");
  await expect(page.locator(".product-index-row")).toContainText("최근 정보 확인 필요");
  await expect(page.locator(".product-index-row")).not.toContainText("0원");
});

test("검색 전의 늦은 응답이 새 검색 결과를 덮어쓰지 않는다", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/products?*", async route => {
    const query = new URL(route.request().url()).searchParams.get("q");
    if (!query) { await gate; await route.fulfill({ json: productPage }); }
    else await route.fulfill({ json: { ...productPage, items: products.filter(item => item.name.includes(query)) } });
  });
  await page.goto("/products"); await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.getByRole("dialog").getByRole("status")).toBeVisible();
  await page.getByRole("searchbox", { name: "목록에서 상품명 검색" }).fill("사과");
  await page.getByRole("searchbox", { name: "목록에서 상품명 검색" }).press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  release(); await page.waitForLoadState("networkidle");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
});

test("데스크톱과 390·320 모바일에서 넘침 없이 실제 렌더를 캡처한다", async ({ page }) => {
  const directory = process.env.E2E_CAPTURE_DIR;
  if (directory) await mkdir(directory, { recursive: true });
  await page.goto("/"); await expect(page.locator(".metric-value")).toHaveCount(3); await page.evaluate(() => document.fonts.ready);
  if (directory) await page.screenshot({ path: join(directory, "desktop-top.png") });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const searchButton = page.getByRole("search").first().getByRole("button", { name: "검색", exact: true });
    expect(await searchButton.evaluate(element => element.scrollHeight <= element.clientHeight)).toBe(true);
    if (directory) await page.screenshot({ path: join(directory, `mobile-${width}-top.png`) });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    if (directory && width === 390) await page.screenshot({ path: join(directory, "mobile-390-bottom.png") });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole("button", { name: /상품 목록/ }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const bounds = await page.getByRole("dialog").boundingBox(); expect(bounds!.x).toBeGreaterThanOrEqual(0); expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    if (directory && width === 390) await page.screenshot({ path: join(directory, "mobile-picker.png") });
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1440, height: 900 }); await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  if (directory) await page.screenshot({ path: join(directory, "desktop-bottom.png") });
  await page.getByRole("button", { name: /상품 목록/ }).first().click();
  if (directory) await page.screenshot({ path: join(directory, "desktop-picker.png") });
});

test("실제 미구현 읽기 API의 응답은 허위 숫자 없이 오류로 보인다", async ({ page }) => {
  await page.unrouteAll();
  await page.goto("/");
  await expect(page.locator(".work-content .read-status[role=alert]")).toContainText("지금 할 일");
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await page.getByRole("button", { name: /상품 목록/ }).first().click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("불러올 수 없습니다");
  await capture(page, "state-real-api-error.png");
});
