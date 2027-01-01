import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixtureProductId, businessName, fixtureApi, homeSummary, problem } from "./fixtures.ts";

test.beforeEach(async ({ page }) => {
  await fixtureApi(page);
  await page.setViewportSize({ width: 1280, height: 768 });
  await page.goto("/");
  await expect(page.locator(".task-row")).toHaveCount(12);
});
const menu = (page: Page) => page.getByRole("complementary", { name: "작업 메뉴", exact: true });
const token = (page: Page, name: string) => page.evaluate(role => {
  const probe = document.createElement("span"); probe.style.color = `var(${role})`; document.body.append(probe);
  const color = getComputedStyle(probe).color; probe.remove(); return color;
}, name);
const style = (target: Locator, name: string) => target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
const home = (page: Page) => menu(page).getByRole("link", { name: /^홈/ });

test("먼저 확인할 일 수는 홈에서는 메뉴에 없고 다른 화면에서만 이름과 함께 붙는다", async ({ page }) => {
  const reads: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path === "/v1/home/menu-summary" || path === "/v1/home/summary") reads.push(path);
  });
  await expect(page.locator(".metric-value").nth(1)).toHaveText("127");
  await expect(home(page)).toHaveText("홈");
  for (const [name, path] of [["상품", "/products"], ["주문·발주", "/sales/orders"], ["설정", "/settings/connections"]] as const) {
    await menu(page).getByRole("link", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(menu(page).getByRole("link", { name: "홈 먼저 확인할 일 127", exact: true })).toBeVisible();
  }
  const count = home(page).locator(".urgent-count");
  await expect(count).toHaveCSS("height", "22px");
  expect(await style(count, "background-color")).toBe(await token(page, "--color-status-urgent-bg"));
  expect(await style(count, "color")).toBe(await token(page, "--color-status-urgent-fg"));
  expect(reads).toEqual(["/v1/home/menu-summary"]);
  await home(page).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(home(page)).toHaveText("홈");
  await expect(page.locator(".metric-value").nth(1)).toHaveText("127");
  expect(reads).toEqual(["/v1/home/menu-summary", "/v1/home/summary"]);
});

test("메뉴의 수는 0과 확인 중에는 없고 못 읽으면 메뉴 홈 줄에만 확인 못 함으로 적는다", async ({ page }) => {
  const known = (value: number) => ({ urgent: { ...homeSummary.urgent, value }, taskCheckState: "complete" });
  const unknown = { value: null, state: "uncollected" as const, asOf: null, stale: true };
  let summaries = 0;
  await page.route("**/v1/home/summary", route => { summaries++; return route.fulfill({ json: homeSummary }); });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/menu-summary", async route => { await gate; await route.fulfill({ json: known(3) }); });
  await page.goto("/products");
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await expect(home(page)).toHaveText("홈"); // 응답을 기다리는 동안 0이나 빈 배지를 만들지 않는다.
  release();
  await expect(home(page).locator(".urgent-count")).toContainText("3");

  const button = page.getByRole("button", { name: /^메뉴/ });
  for (const [answer, text] of [
    [{ json: known(0) }, "홈"],
    [{ json: { urgent: unknown, taskCheckState: "failed" } }, "홈 먼저 확인할 일 확인 못 함"],
    [{ json: { urgent: unknown, taskCheckState: "complete" } }, "홈 먼저 확인할 일 확인 못 함"],
    [{ status: 201, json: known(3) }, "홈 먼저 확인할 일 확인 못 함"],
    [{ status: 401, json: problem("UNAUTHENTICATED", 401) }, "홈 먼저 확인할 일 확인 못 함"],
    [{ status: 403, json: problem("OWNER_REQUIRED", 403) }, "홈 먼저 확인할 일 확인 못 함"],
    [{ status: 404, json: {} }, "홈 먼저 확인할 일 확인 못 함"],
    [{ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }, "홈 먼저 확인할 일 확인 못 함"],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 768 });
    await page.unroute("**/v1/home/menu-summary");
    await page.route("**/v1/home/menu-summary", route => route.fulfill(answer));
    const response = page.waitForResponse("**/v1/home/menu-summary");
    await page.goto("/products"); await response;
    await expect(menu(page).getByRole("link", { name: text, exact: true })).toBeVisible();
    await expect(page.locator(".urgent-count")).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(button).toHaveText("메뉴"); // 접힌 버튼에는 아는 수만 붙인다.
    await button.click();
    await expect(page.getByRole("dialog").getByRole("link", { name: text, exact: true })).toBeVisible();
  }
  expect(summaries).toBe(0);
});

for (const remaining of [0, 1]) test(`최근 값이 아니고 남은 일이 ${remaining}건일 때 새 서버와 404 대체의 메뉴 글이 같다`, async ({ page }) => {
  const zero = { ...homeSummary.urgent, value: 0, stale: true };
  const left = { ...zero, value: remaining };
  const staleHome = { ...homeSummary, taskCheckState: "complete", urgent: zero, remainingTodos: left, unrelatedUrgent: zero, unrelatedRemaining: zero,
    remainingByCategory: { preparation: left, tracking: zero, connection: zero, claim: zero }, todoBreakdown: undefined, remainingTodoBreakdown: undefined };
  const checked = remaining > 0;
  const newMenu = checked ? { urgent: zero, taskCheckState: "complete" }
    : { urgent: { state: "uncollected", value: null, asOf: null, stale: true }, taskCheckState: "failed" };
  const label = checked ? "홈" : "홈 먼저 확인할 일 확인 못 함";
  let summaries = 0;
  await page.route("**/v1/home/summary", route => { summaries++; return route.fulfill({ json: staleHome }); });
  for (const old of [false, true]) {
    await page.setViewportSize({ width: 1280, height: 768 });
    await page.route("**/v1/home/menu-summary", route => route.fulfill(old ? { status: 404, json: problem("NOT_FOUND", 404) } : { json: newMenu }));
    const received = page.waitForResponse(old ? "**/v1/home/summary" : "**/v1/home/menu-summary");
    await page.goto("/products"); await received;
    await page.waitForLoadState("networkidle");
    await expect(home(page)).toHaveAccessibleName(label);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "메뉴", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  expect(summaries).toBe(1);
});

test("옛 서버에서는 홈 요약의 양수를 보이고 대체 읽기도 실패하면 확인 못 함이라고 적는다", async ({ page }) => {
  let failing = false;
  await page.route("**/v1/home/menu-summary", route => route.fulfill({ status: 404, json: problem("NOT_FOUND", 404) }));
  await page.route("**/v1/home/summary", route => route.fulfill(failing
    ? { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) } : { json: homeSummary }));
  await page.goto("/products");
  await expect(home(page)).toHaveAccessibleName("홈 먼저 확인할 일 127");
  failing = true;
  await page.reload();
  await expect(home(page)).toHaveAccessibleName("홈 먼저 확인할 일 확인 못 함");
});

test("사업자 칸은 읽는 중·이름·비어 있음·못 읽음을 서로 다르게 보이고 칸 크기는 같다", async ({ page }) => {
  const cell = menu(page).locator(".business-name");
  await expect(cell).toHaveText(businessName.businessName!);
  await expect(cell.getByText(businessName.businessName!)).toHaveAttribute("title", businessName.businessName!);
  const size = await cell.evaluate(element => { const { width, height } = element.getBoundingClientRect(); return { width, height }; });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/seller/business-name", async route => { await gate; await route.fulfill({ json: { businessName: null, isSet: false } }); });
  await page.reload();
  await expect(cell).toHaveAttribute("aria-busy", "true");
  await expect(cell).toHaveText("");
  await expect(cell.locator(".menu-icon-store")).toBeVisible();
  const same = async () => expect(await cell.evaluate(element => { const { width, height } = element.getBoundingClientRect(); return { width, height }; })).toEqual(size);
  await same();
  release();
  await expect(cell).toHaveText("사업자명 입력하기");
  await expect(cell).toHaveAttribute("aria-busy", "false");
  await same();
  // 못 읽은 것과 비어 있는 것을 섞지 않는다. 서버 오류, 권한 없음, 모양이 다른 답이 모두 여기에 든다.
  for (const answer of [
    { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }, { status: 403, json: problem("OWNER_REQUIRED", 403) },
    { json: { businessName: null, isSet: true } }, { json: { businessName: "", isSet: true } }, { json: {} },
  ]) {
    await page.route("**/v1/seller/business-name", route => route.fulfill(answer));
    await page.reload();
    await expect(cell).toHaveText("사업자명 확인 못 함");
    expect(await style(cell.locator(".business-name-text"), "color")).toBe(await token(page, "--color-text-tertiary"));
    await expect(page.getByText("사업자명 입력하기")).toHaveCount(0);
    await expect(cell.locator("a, button")).toHaveCount(0);
    await same();
  }
});

test("긴 사업자명은 칸을 넘지 않고 한 줄로 줄이며 전체 이름을 남긴다", async ({ page }) => {
  const long = "제주한라상회영농조합법인서귀포산지직송센터";
  await page.route("**/v1/seller/business-name", route => route.fulfill({ json: { businessName: long, isSet: true } }));
  await page.reload();
  const text = menu(page).getByText(long, { exact: true });
  await expect(text).toHaveAttribute("title", long);
  expect(await text.evaluate(element => ({ cut: element.scrollWidth > element.clientWidth, height: element.getBoundingClientRect().height }))).toEqual({ cut: true, height: 20 });
  expect(await menu(page).evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
});

test("하위 메뉴는 고른 메뉴 바로 아래에만 펼쳐지고 지금 위치의 면은 한 곳에만 있다", async ({ page }) => {
  await expect(menu(page).locator(".section-menu")).toHaveCount(0); // 홈에는 하위 메뉴가 없다.
  await page.goto("/sales/batches");
  const parent = menu(page).getByRole("link", { name: "주문·발주", exact: true });
  const pages = page.getByRole("navigation", { name: "주문·발주 메뉴", exact: true }).getByRole("link");
  const current = pages.filter({ hasText: "발주 차수" });
  await expect(menu(page).locator(".section-menu")).toHaveCount(1);
  await expect(parent).toHaveAttribute("aria-current", "true");
  await expect(current).toHaveAttribute("aria-current", "page");
  const brand = await token(page, "--color-text-brand"), face = await token(page, "--color-bg-nav-current");
  expect(await style(parent, "background-color")).toBe("rgba(0, 0, 0, 0)");
  expect(await style(parent, "color")).toBe(brand);
  expect(await style(parent.locator(".menu-icon"), "background-color")).toBe(brand);
  expect(await style(current, "background-color")).toBe(face);
  expect(await style(current, "color")).toBe(brand);
  expect(await menu(page).locator("a").evaluateAll((links, color) => links.filter(link => getComputedStyle(link).backgroundColor === color).length, face)).toBe(1);
  // 줄 높이는 위 메뉴와 같고 글자 왼쪽 끝도 위 메뉴 글자와 맞는다.
  const textLeft = (target: Locator) => target.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().left; });
  expect((await current.boundingBox())!.height).toBe((await parent.boundingBox())!.height);
  expect(await textLeft(current)).toBeCloseTo(await textLeft(parent.locator(".menu-label")), 0);
  await expect(pages.locator(".menu-icon")).toHaveCount(0);
  expect((await pages.first().boundingBox())!.y).toBeGreaterThan((await parent.boundingBox())!.y);
  expect((await pages.last().boundingBox())!.y).toBeLessThan((await menu(page).getByRole("link", { name: "설정", exact: true }).boundingBox())!.y);
  // 하위 메뉴에 없는 상품 상세에서는 위 메뉴에 면이 간다.
  await page.goto(`/products/${fixtureProductId(1)}`);
  const products = menu(page).getByRole("link", { name: "상품", exact: true });
  await expect(products).toHaveAttribute("aria-current", "page");
  expect(await style(products, "background-color")).toBe(face);
  await expect(page.getByRole("navigation", { name: "상품 메뉴", exact: true }).locator("[aria-current]")).toHaveCount(0);
});

test("Tab으로 하위 메뉴까지 내려가 Enter로 연다", async ({ page }) => {
  await page.goto("/products");
  await expect(home(page).locator(".urgent-count")).toBeVisible();
  const order = ["본문으로 이동", "sellerOrder", "홈 먼저 확인할 일 127", "상품", "상품 목록", "상품 연결", "상품별 발주 설정", "공급처", "발주서 양식"];
  for (const name of order) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name, exact: true }).first()).toBeFocused();
  }
  const link = page.getByRole("navigation", { name: "상품 메뉴", exact: true }).getByRole("link", { name: "발주서 양식", exact: true });
  await expect(link).toHaveCSS("outline-style", "solid");
  await expect(link).toHaveCSS("outline-width", "2px");
  expect(await style(link, "outline-color")).toBe(await token(page, "--color-border-focus"));
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/products\/templates$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("발주서 양식");
  await expect(link).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Tab");
  await expect(menu(page).getByRole("link", { name: "주문·발주", exact: true })).toBeFocused();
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
  await expect(home(page)).toBeFocused();
  expect(await focused()).toEqual(ring("-2px"));
  for (const [target, offset] of [
    [page.getByRole("searchbox", { name: "상품명 검색" }), "2px"], [page.getByRole("button", { name: "검색", exact: true }), "2px"],
    [page.locator(".task-row").first(), "-2px"], [page.locator(".metric-choice").nth(1), "-2px"], [page.getByRole("link", { name: "이 상품의 주문", exact: true }), "2px"],
  ] as const) {
    await target.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    expect(await focused()).toEqual(ring(offset));
  }
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/sales\/orders/);
});

test("가리킴·누름 색은 고르지 않은 줄과 칸에만 바뀐다", async ({ page }) => {
  await page.goto(`/?product=${fixtureProductId(1)}`);
  await expect(page.locator(".task-row[aria-current]")).toHaveCount(1);
  const menuLink = menu(page).getByRole("link", { name: "상품", exact: true });
  for (const [target, hover, pressed] of [
    [page.locator(".task-row:not([aria-current])").first(), "--color-bg-row-hover", "--color-bg-row-pressed"],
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
  for (const target of [page.locator(".task-row[aria-current]"), menu(page).locator(".menu-link[aria-current]"), page.locator(".metric-selected .metric-choice")]) {
    await page.mouse.move(700, 5);
    const before = await style(target, "background-color");
    await target.hover();
    expect(await style(target, "background-color")).toBe(before);
    await page.mouse.down();
    expect(await style(target, "background-color")).toBe(before);
    await page.mouse.move(700, 5); await page.mouse.up();
  }
  const link = page.getByRole("link", { name: "이 상품의 주문", exact: true });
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
    await row.tap();
    await expect(touch).toHaveURL(new RegExp(String.raw`\/products\/${fixtureProductId(2)}$`));
    await expect(touch.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  } finally { await context.close(); }
});

test("못 누르는 버튼은 한 가지 색이고 확인하지 못한 요약 칸은 다른 칸처럼 가리킴 색이 있다", async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 60 } }));
  await page.reload();
  const cell = page.locator(".metric-choice").nth(2); // 보낼 발주
  await expect(cell).toBeEnabled();
  await cell.hover();
  expect(await style(cell, "background-color")).toBe(await token(page, "--color-bg-summary-cell-hover"));
  const button = page.getByRole("button", { name: /다시 확인하기$/ }).filter({ hasText: /초 뒤 다시 확인$/ }).first();
  await expect(button).toBeDisabled();
  await button.hover({ force: true });
  expect(await style(button, "background-color")).toBe(await token(page, "--color-action-disabled-bg"));
  expect(await style(button, "color")).toBe(await token(page, "--color-action-disabled-fg"));
  await expect(button).toHaveCSS("border-top-color", "rgba(0, 0, 0, 0)");
});
