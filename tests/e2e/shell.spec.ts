import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { listen } from "./spoken.ts";
import { fixtureProductId, dashboard, homeSummary, fixtureApi, problem, productPage, products, taskRows } from "./fixtures.ts";

async function capture(page: Page, name: string) {
  if (!process.env.E2E_CAPTURE_DIR) return;
  await mkdir(process.env.E2E_CAPTURE_DIR, { recursive: true });
  await page.screenshot({ path: join(process.env.E2E_CAPTURE_DIR, name) });
}

test.beforeEach(async ({ page }) => { await fixtureApi(page); });

test("왼쪽 메뉴 네 줄과 상품·주문·발주·설정의 하위 화면이 확정 이름으로 열린다", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "주 메뉴", exact: true });
  // 화면이 아직 없는 재고 수불·거래처·송금과 1단계 밖의 마케팅·분석은 숨기고, 검색은 홈 위쪽 칸으로 옮겼다.
  await expect(menu.locator(".menu-link")).toHaveText(["홈", "상품", "주문·발주", "설정"]);
  for (const [label, path, items] of [
    ["상품", "/products", ["상품 목록", "상품 연결", "상품별 발주 설정", "공급처", "발주서 양식"]],
    ["주문·발주", "/sales/orders", ["주문함", "발주 차수", "클레임", "예외함", "주문 입력"]],
    ["설정", "/settings/connections", ["판매처 연결", "수집 일정"]],
  ] as const) {
    await menu.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    const pages = page.getByRole("navigation", { name: `${label} 메뉴`, exact: true }).getByRole("link");
    await expect(pages).toHaveText([...items]);
    for (const item of items) {
      await pages.filter({ hasText: new RegExp(`^${item}$`) }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(item);
      await expect(pages.filter({ hasText: new RegExp(`^${item}$`) })).toHaveAttribute("aria-current", "page");
    }
  }
  await menu.getByRole("link", { name: /^홈/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(menu.getByRole("link", { name: "홈", exact: true })).toHaveAttribute("aria-current", "page");
});

test("메뉴에서 뺀 연결된 기기와 AI 연결은 주소로 그대로 열리고 지금 위치는 설정이다", async ({ page }) => {
  for (const [path, title] of [["/settings/devices", "연결된 기기"], ["/settings/ai", "AI 연결"]]) {
    await page.goto(path!);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
    const menu = page.getByRole("navigation", { name: "주 메뉴", exact: true });
    await expect(menu.getByRole("link", { name: "설정", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(menu.getByText(title!, { exact: true })).toHaveCount(0);
  }
});

test("요약 건수는 실제 텍스트·Pretendard 700·20/28이고 고른 칸만 남색이다", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.evaluate(() => document.fonts.ready);
  const metrics = await page.locator(".metric-value").nth(1).evaluate(element => {
    const style = getComputedStyle(element);
    return { tag: element.tagName, children: element.children.length, size: style.fontSize, weight: style.fontWeight, line: style.lineHeight, spacing: style.letterSpacing, font: style.fontFamily.toLowerCase(), color: style.color, expectedColor: getComputedStyle(document.body).getPropertyValue("--color-text-primary").trim() };
  });
  expect(metrics).toMatchObject({ tag: "SPAN", children: 0, size: "20px", weight: "700", line: "28px" });
  expect(["normal", "0px"]).toContain(metrics.spacing);
  expect(metrics.font).toContain("pretendard");
  expect(metrics.color).toBe(await page.evaluate(value => { const element = document.createElement("span"); element.style.color = value; document.body.append(element); const color = getComputedStyle(element).color; element.remove(); return color; }, metrics.expectedColor));
  const selected = await page.locator(".metric-selected .metric-value").evaluate(element => { const probe = document.createElement("span"); probe.style.color = "var(--color-text-brand)"; element.append(probe); const expected = getComputedStyle(probe).color; probe.remove(); return { color: getComputedStyle(element).color, expected }; });
  expect(selected.color).toBe(selected.expected);
  expect(selected.color).not.toBe(metrics.color);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable"); await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: ".metric-header:nth-child(2) .metric-value" });
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
  expect(fonts.some(font => font.isCustomFont && font.familyName.includes("Pretendard"))).toBe(true);
  await cdp.detach();
  await capture(page, "home-desktop-top.png");
  await page.locator(".work-area").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await capture(page, "home-desktop-bottom.png");
});

test("할 일이 하나도 없으면 홈 수량 아래에 판매처 상태와 마지막 수집 시각이 이어진다", async ({ page }) => {
  const none = { ...homeSummary.unrelatedUrgent, value: 0 };
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...homeSummary, urgent: none, remainingTodos: none, unrelatedUrgent: none, unrelatedRemaining: none } }));
  await page.route("**/v1/home/tasks?*view=rows*", route => route.fulfill({ json: { ...taskRows(new URL(route.request().url()).searchParams), items: [], total: none, groupCounts: {} } }));
  await page.goto("/");
  const status = page.getByRole("region", { name: "판매처 상태" });
  await expect(status).toContainText("토스쇼핑 시험 연결");
  await expect(status).toContainText("연결됨");
  await expect(status.locator("time")).toHaveAttribute("datetime", dashboard.asOf);
  expect((await status.boundingBox())!.y).toBeGreaterThan((await page.locator(".metric-grid").boundingBox())!.y);
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: { ...dashboard, connections: [] } }));
  await page.reload();
  await expect(status).toContainText("연결된 판매처가 없어요");
});

test("상품 선택·메뉴 이동·새로고침·뒤로 가기에서 상품과 기간·거르기를 유지한다", async ({ page }) => {
  const filters = "from=2026-11-15T15%3A00%3A00Z&to=2026-12-15T15%3A00%3A00Z&salesChannel=토스쇼핑&groupBy=supplier";
  await page.goto(`/products?${filters}`);
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");

  await page.locator(".product-index-row").filter({ hasText: "청송 부사 사과" }).click();
  await expect(page).toHaveURL(new RegExp(String.raw`\/products\/${fixtureProductId(2)}\?`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: "주문·발주", exact: true }).click();
  await expect(page).toHaveURL(/\/orders\?/);
  expect(new URL(page.url()).searchParams.get("product")).toBe(fixtureProductId(2));
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
  expect(new URL(page.url()).searchParams.get("groupBy")).toBe("supplier");
  await page.reload();
  await expect(page.locator(".product-context")).toContainText("청송 부사 사과");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  await expect(page.locator(".product-index-row[aria-current]")).toContainText("청송 부사 사과");
});

test("상품 목록의 스크롤 위치와 순서는 상품을 바꿔도 유지한다", async ({ page }) => {
  await page.goto("/products");

  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await page.locator(".product-results").evaluate(element => { element.scrollTop = 200; });
  const before = await page.locator(".product-results").evaluate(element => element.scrollTop);
  await page.locator(".product-index-row").filter({ hasText: "장수 사과" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("장수 사과");
  expect(await page.locator(".product-results").evaluate(element => element.scrollTop)).toBeGreaterThanOrEqual(before);
  await expect(page.locator(".product-index-row").first()).toContainText("해남 꿀고구마");
});

test("키보드로 상품을 선택하고 본문으로 이동한다", async ({ page }) => {
  await page.goto("/products");
  const first = page.locator(".product-index-row").first();
  await first.focus(); await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  await page.locator(".skip-link").focus(); await page.keyboard.press("Enter");
  await expect(page.locator("#work-content")).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("사업자 칸과 메뉴의 확정 아이콘이 standalone 정적 자산으로 표시된다", async ({ page }) => {
  await page.goto("/products");
  const icons = page.getByRole("complementary", { name: "작업 메뉴" }).locator(".menu-icon");
  await expect(icons).toHaveCount(5); // 사업자 칸 하나와 보이는 메뉴 넷
  for (const icon of await icons.all()) {
    const properties = await icon.evaluate(element => {
      const style = getComputedStyle(element);
      return { mask: style.maskImage, width: element.getBoundingClientRect().width, height: element.getBoundingClientRect().height };
    });
    const size = await icon.evaluate(element => element.classList.contains("menu-icon-store")) ? 20 : 18;
    expect(properties).toMatchObject({ width: size, height: size });
    const source = properties.mask.match(/url\("?([^")]+)/)?.[1];
    expect(source).toBeTruthy();
    const response = await page.request.get(source!);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/svg+xml");
    expect((await response.body()).length).toBeGreaterThan(0);
  }
});

test("주 행동·지금 메뉴·고른 줄·상세 제목은 확정 역할 토큰으로 표시된다", async ({ page }) => {
  await page.goto(`/products/${fixtureProductId(1)}`);
  await expect(page.locator(".primary-action")).toBeVisible();
  const properties = await page.locator(".product-heading h1").evaluate(element => {
    const style = getComputedStyle(element);
    return { size: style.fontSize, weight: style.fontWeight, line: style.lineHeight, spacing: style.letterSpacing === "normal" ? "0px" : style.letterSpacing };
  });
  expect(properties).toEqual({ size: "20px", weight: "700", line: "28px", spacing: "0px" });
  for (const [selector, background, foreground] of [
    [".primary-action", "--color-action-primary-bg", "--color-action-primary-fg"],
    [".work-menu .menu-link[aria-current=page]", "--color-bg-nav-current", "--color-text-brand"],
    [".product-index-row[aria-current]", "--color-bg-selected", "--color-text-link"],
  ]) {
    const colors = await page.locator(selector!).evaluate((element, roles) => {
      const normalize = (name: string) => {
        const probe = document.createElement("span"); probe.style.color = `var(${name})`; element.append(probe);
        const color = getComputedStyle(probe).color; probe.remove(); return color;
      };
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, foreground: style.color, expectedBackground: normalize(roles[0]!), expectedForeground: normalize(roles[1]!) };
    }, [background!, foreground!]);
    expect(colors.background).toBe(colors.expectedBackground);
    expect(colors.foreground).toBe(colors.expectedForeground);
  }
});

test("상품 검색은 탭 메모리에서만 유지하고 직접 접속한 상품을 표시한다", async ({ page }) => {
  await page.goto(`/products/${fixtureProductId(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");
  await expect(page).not.toHaveURL(/[?&]q=/);
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole("searchbox", { name: "상품명 검색", exact: true })).toHaveValue("");
});

test("등록된 상품 없음과 검색 결과 없음을 구분한다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: [] } }));
  await page.goto("/products");
  await expect(page.getByText("등록된 상품이 없습니다.")).toBeVisible();
  await capture(page, "state-empty.png");
  await page.getByRole("searchbox", { name: "상품명 검색" }).fill("없는상품");
  await page.getByRole("searchbox", { name: "상품명 검색" }).press("Enter");
  await expect(page.getByText("검색한 상품이 없습니다.")).toBeVisible();
});

test("느린 응답 동안 수치를 0으로 만들지 않는다", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/summary", async route => { await gate; await route.fulfill({ json: homeSummary }); });
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "할 일을 확인하고 있어요" })).toBeVisible();
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await capture(page, "state-loading.png");
  release(); await expect(page.locator(".metric-value")).toHaveCount(4);
});

for (const [status, code, message] of [[401, "UNAUTHENTICATED", "로그인 상태"], [403, "OWNER_REQUIRED", "권한"], [404, "NOT_FOUND", "불러올 수 없"], [503, "TEMPORARILY_UNAVAILABLE", "불러오지 못"]] as const) {
  test(`${status} API 실패를 표시하고 재시도로 회복한다`, async ({ page }) => {
    let failed = true;
    await page.route("**/v1/products?*", route => route.fulfill(failed ? { status, json: problem(code, status, status === 503) } : { json: productPage }));
    await page.goto("/products");
    await expect(page.locator(".read-status [role=alert]")).toContainText(message);
    if (status === 503) await capture(page, "state-error-503.png");
    failed = false; await page.getByRole("button", { name: "다시 시도", exact: true }).click();
    await expect(page.locator(".product-index-row")).toHaveCount(12);
  });
}

test("호출 제한의 대기 시간을 지키고 잘못된 성공 응답을 오류로 처리한다", async ({ page }) => {
  let calls = 0;
  await page.route("**/v1/products?*", route => route.fulfill(++calls === 1 ? { status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 1 } } : { json: { items: "잘못된 목록" } }));
  await page.goto("/products");
  const retry = page.locator(".read-status").getByRole("button", { name: "다시 시도", exact: true });
  await expect(retry).toHaveText("1초 후 다시 시도");
  await expect(retry).toBeDisabled();
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.locator(".read-status [role=alert]")).toContainText("응답을 확인하지 못했습니다");
});

test("공용 다시 시도에서 남은 초가 줄어도 오류 안내는 한 번만 바뀐다", async ({ page }) => {
  const spoken = await listen(page);
  await page.clock.install();
  await page.route("**/v1/products?*", route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 8 } }));
  await page.goto("/products");
  const status = page.locator(".read-status");
  const button = status.getByRole("button");
  await expect(button).toHaveText(/초 후 다시 시도/);
  const initial = await button.innerText();
  await page.clock.fastForward(3_000);
  await expect(button).not.toHaveText(initial);
  await expect(button).toHaveText(/초 후 다시 시도/);
  const notices = (await spoken.all()).filter(text => text.includes("잠시 후 다시 시도해 주세요."));
  expect(notices).toEqual(["상품 목록 · 잠시 후 다시 시도해 주세요."]);
  await expect(status.getByRole("alert")).toHaveCount(1);
  await expect(status.getByRole("alert").getByRole("button")).toHaveCount(0);
});

test("공용 다시 시도는 기다리는 동안 초점을 받고 키·클릭으로 요청하지 않는다", async ({ page }) => {
  let calls = 0;
  await page.clock.install();
  await page.route("**/v1/products?*", route => route.fulfill(++calls === 1
    ? { status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 8 } } : { json: productPage }));
  await page.goto("/products");
  const button = page.locator(".read-status").getByRole("button");
  await expect(button).toHaveText(/초 후 다시 시도/);
  await button.focus();
  await expect(button).toBeFocused();
  await expect(button).toHaveAccessibleName("다시 시도");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await button.click({ force: true });
  expect(calls).toBe(1);
  await page.clock.fastForward(8_000);
  await expect(button).toBeFocused();
  await expect(button).toBeEnabled();
  expect(calls).toBe(1);
  await page.keyboard.press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  expect(calls).toBe(2);
});

test("다음 페이지 실패는 기존 상품을 유지하며 cursor로 다시 불러온다", async ({ page }) => {
  let failMore = true;
  await page.route("**/v1/products?*", route => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    return route.fulfill(cursor ? failMore ? { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) } : { json: { ...productPage, items: [products[1]] } } : { json: { ...productPage, items: [products[0]], hasMore: true, nextCursor: "synthetic-next" } });
  });
  await page.goto("/products");
  await page.getByRole("button", { name: "상품 더 보기" }).click();
  await expect(page.locator(".read-status [role=alert]")).toBeVisible(); await expect(page.locator(".product-index-row")).toHaveCount(1);
  failMore = false; await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page.locator(".product-index-row")).toHaveCount(2);
});

test("정보 없는 금액과 늦은 수집을 숨기지 않는다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: [{ ...products[2], stale: true }] } }));
  await page.goto("/products");
  await expect(page.locator(".product-index-row")).toContainText("판매 금액 정보 없음");
  await expect(page.locator(".product-index-row")).toContainText("최근 정보 확인 필요");
  await expect(page.locator(".product-index-row")).toContainText("표시 기간 판매 금액 정보 없음");
});

test("검색 전의 늦은 응답이 새 검색 결과를 덮어쓰지 않는다", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/products?*", async route => {
    const query = new URL(route.request().url()).searchParams.get("q");
    if (!query) { await gate; await route.fulfill({ json: productPage }); }
    else await route.fulfill({ json: { ...productPage, items: products.filter(item => item.name.includes(query)) } });
  });
  await page.goto("/products");
  await expect(page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("status")).toBeVisible();
  await page.getByRole("searchbox", { name: "상품명 검색" }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색" }).press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  release(); await page.waitForLoadState("networkidle");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
});

test("상품 상세는 어느 폭에서든 본문 글자 크기를 지키고 가로로 넘기지 않는다", async ({ page }) => {
  await page.goto(`/products/${fixtureProductId(1)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  await page.evaluate(() => document.fonts.ready);
  await capture(page, "desktop-top.png");
  for (const width of [1440, 1280, 1200, 1199, 1024, 960, 959, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width >= 960 ? 900 : 844 });
    expect(await page.locator("h1").evaluate(element => getComputedStyle(element).fontSize)).toBe("20px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `너비 ${width}`).toBe(width);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    if (width < 960) await capture(page, `mobile-${width}-top.png`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(".work-area").evaluate(element => { element.scrollTop = element.scrollHeight; });
  await capture(page, "desktop-bottom.png");
});

test("기존 주소를 새 메뉴로 옮기면서 URL 상태를 보존한다", async ({ page }) => {
  for (const [oldPath, newPath] of [["/orders", "/sales/orders"], ["/purchases", "/sales/batches"], ["/connections", "/settings/connections"], ["/shop", "/products"]]) {
    await page.goto(`${oldPath}?product=${fixtureProductId(2)}&q=사과&salesChannel=토스쇼핑`);
    await expect(page).toHaveURL(url => url.pathname === newPath && !url.searchParams.has("q"));
    expect(new URL(page.url()).searchParams.get("product")).toBe(fixtureProductId(2));
    expect(new URL(page.url()).searchParams.has("q")).toBe(false);
    expect(new URL(page.url()).searchParams.get("salesChannel")).toBe("토스쇼핑");
  }
});

test("1024에서 가로 스크롤 없이 홈 넷째 수량과 상품 상세 오른쪽을 모두 읽는다", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const path of ["/", `/products/${fixtureProductId(1)}`]) {
    await page.goto(path);
    await expect(page.locator(path === "/" ? ".metric-value" : ".revenue-detail")).toHaveCount(path === "/" ? 4 : 1);
    if (path === "/") {
      for (const metric of await page.locator(".metric-header").all()) {
        const style = await metric.evaluate(element => {
          const value = getComputedStyle(element);
          const probe = document.createElement("span");
          element.append(probe);
          const role = (name: string) => { probe.style.backgroundColor = `var(${name})`; return getComputedStyle(probe).backgroundColor; };
          const selectedBackground = role("--color-bg-surface"), bandBackground = role("--color-bg-band");
          probe.remove();
          return { background: value.backgroundImage === "none" ? value.backgroundColor : value.backgroundImage, selected: element.classList.contains("metric-selected"), selectedBackground, bandBackground, shadow: value.boxShadow, borders: [value.borderTopWidth, value.borderRightWidth, value.borderBottomWidth, value.borderLeftWidth] };
        });
        expect(style.background).toBe(style.selected ? style.selectedBackground : style.bandBackground);
        expect(style.shadow === "none").toBe(!style.selected);
        expect(style.borders).toEqual(["0px", "0px", "0px", "0px"]);
      }
    } else {
      const links = page.locator(".product-shortcuts a");
      await expect(links).toHaveText(["이 상품의 주문", "발주 내역과 다음 발주", "이 상품의 예외", "판매 금액 정보 없음"]);
    }
    await page.mouse.move(900, 400);
    await page.mouse.wheel(2000, 0);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1024);
    for (const selector of path === "/" ? [".metric-header:last-child"] : [".product-heading h1", ".product-shortcuts a:last-child", ".revenue-detail dd"]) {
      for (const element of await page.locator(selector).all()) {
        const box = await element.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(1024);
      }
    }
    expect(await page.locator(".work-area").evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test("검색 결과 밖 상품의 직접 경로에서도 실제 상품 상세를 별도 조회한다", async ({ page }) => {
  await page.goto(`/products/${fixtureProductId(1)}`);
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("해남 꿀고구마");
  const shortcuts = page.getByRole("navigation", { name: "이 상품 바로가기" });
  for (const name of ["이 상품의 주문", "발주 내역과 다음 발주", "이 상품의 예외"]) {
    const href = await shortcuts.getByRole("link", { name, exact: false }).getAttribute("href");
    const query = new URL(href!, "http://test").searchParams;
    expect(query.get("productId")).toBe(fixtureProductId(1));
    expect(query.has("q")).toBe(false);
  }
  await shortcuts.getByRole("link", { name: "판매 금액", exact: false }).click();
  await expect(page).toHaveURL(new RegExp(String.raw`${fixtureProductId(1)}\/sales`));
  await expect(page.getByText("수수료·배송비 빼기 전", { exact: true })).toBeVisible();
});

test("DB가 없는 실제 읽기 API는503과 기존 오류 표시를 반환하고 허위 숫자를 만들지 않는다", async ({ page }) => {
  await page.unrouteAll();
  await page.goto("/");
  await expect(page.locator(".task-unchecked")).toContainText("할 일을 확인하지 못했어요");
  await expect(page.locator(".metric-value")).toHaveCount(0);

  // The smoke runner deliberately clears DATABASE_URL. An implemented owner route
  // therefore fails closed with503, while the dedicated PG HTTP suite covers200.
  const response = page.waitForResponse(response => new URL(response.url()).pathname === "/v1/products");
  await page.goto("/products");
  const unavailable = await response;
  expect(unavailable.status()).toBe(503);
  expect(await unavailable.json()).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", retryable: true });
  await expect(page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("alert")).toContainText("정보를 불러오지 못했습니다.");
  await expect(page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("button", { name: "다시 시도" })).toBeVisible();
  await capture(page, "state-real-api-error.png");
});
