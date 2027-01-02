import { expect, test } from "@playwright/test";
import { fixtureProductId, dashboard, homeSummary, fixtureApi, oldRows, problem, productPage, products, r138ProductExceptions } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); });

test("표시줄이 없는 옛 서버의 홈은 같은 제품 목록을 쓰고 키보드 선택·풀기·뒤로 가기에도 숫자와 홈 위치를 유지한다", async ({ page }) => {
  await oldRows(page);
  const requests: URL[] = [];
  page.on("request", request => { if (/\/v1\/(products|dashboard)\?/.test(request.url())) requests.push(new URL(request.url())); });
  const filters = "from=2026-11-15T15%3A00%3A00Z&to=2026-12-15T15%3A00%3A00Z&salesChannel=토스쇼핑&groupBy=supplier";
  await page.goto(`/products?${filters}`);
  const rows = page.locator(".product-index-row");
  await expect(rows).toHaveCount(12);
  const productText = await rows.allTextContents();
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ }).click();
  await expect(rows).toHaveCount(12);
  await expect(rows).toHaveText(productText);
  const home = page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ });
  const metrics = page.locator(".metric-grid");
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  const quantities = await metrics.innerText();
  const position = await home.boundingBox();
  await rows.first().focus(); await page.keyboard.press("Enter");
  await expect(page).toHaveURL(url => url.pathname === "/" && url.searchParams.get("product") === fixtureProductId(1));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  await expect(rows.first()).toHaveAttribute("aria-current", "true");
  await expect(home).toHaveAttribute("aria-current", "page");
  expect(await home.boundingBox()).toEqual(position);
  expect(await metrics.innerText()).toBe(quantities);
  await expect(page.getByRole("region", { name: "판매처 상태", exact: true })).toHaveCount(0);
  await expect(metrics.getByRole("button")).toHaveCount(4);
  await expect(metrics.getByRole("button", { pressed: true })).toHaveCount(1);
  expect(await metrics.locator("section").evaluateAll(elements => elements.map(element => getComputedStyle(element).cursor))).toEqual(["auto", "auto", "auto", "auto"]);
  await expect(page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-unit")).toHaveText("건");
  await expect(page.getByRole("region", { name: "남은 할 일", exact: true }).locator(".metric-unit")).toHaveText("건");
  const clear = page.getByRole("link", { name: "선택 풀기", exact: true });
  await clear.focus(); await page.keyboard.press("Enter");
  await expect(page.locator(".work-content")).toBeEmpty(); // 할 일이 있는 날에는 판매 현황으로 채우지 않는다.
  await expect(page.locator(".product-index-row[aria-current]")).toHaveCount(0);
  expect(await metrics.innerText()).toBe(quantities);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  await expect(home).toHaveAttribute("aria-current", "page");
  expect(new URL(page.url()).searchParams.get("salesChannel")).toBe("토스쇼핑");
  expect(new URL(page.url()).searchParams.get("groupBy")).toBe("supplier");
  const listQueries = requests.filter(url => url.pathname === "/v1/products");
  expect(new Set(listQueries.map(url => url.search)).size).toBe(1);
  expect(listQueries.every(url => url.searchParams.get("sort") === "work_priority")).toBe(true);
  expect(requests.filter(url => url.pathname === "/v1/dashboard")).toHaveLength(0); // 상세가 상품을 표시하는 동안에는 대시보드가 필요 없다.
});

test("홈 검색은 선택 상품과 독립이며 풀기·제품 화면 전환에도 검색과 순서를 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 959, height: 900 }); // "선택 풀기"는 한 칸으로 쌓는 폭에 있다.
  await page.goto(`/?product=${fixtureProductId(1)}&salesChannel=토스쇼핑`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await search.fill("사과"); await search.press("Enter");
  await expect(page.locator(".task-row")).toHaveCount(2);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  await page.getByRole("link", { name: "선택 풀기", exact: true }).click();
  await expect(search).toHaveValue("사과");
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.locator(".task-row").first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[1]!.name);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: "상품", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/products"); // 홈의 줄을 누르지 않게 화면이 바뀐 뒤에 누른다.
  await expect(search).toHaveValue("사과");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await page.locator(".product-index-row").first().click();
  await expect(page).toHaveURL(url => url.pathname === `/products/${fixtureProductId(2)}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[1]!.name);
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
});

test("홈 상세의 늦은 응답과 선택 풀기는 최신 선택이나 기본 요약을 덮지 않는다", async ({ page }) => {
  let release!: () => void;
  let started!: () => void;
  let settled!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { started = resolve; });
  const finished = new Promise<void>(resolve => { settled = resolve; });
  await page.route(`**/v1/products/${fixtureProductId(1)}*`, async route => { started(); await pending; await route.fulfill({ json: products[0] }).catch(() => {}); settled(); });
  await page.setViewportSize({ width: 959, height: 900 });
  await page.goto("/");
  await page.locator(".task-row").nth(0).click(); await requested;
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toContainText("상품 상세 불러오는 중");
  await page.locator(".task-row").nth(1).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[1]!.name);
  release(); await finished;
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[1]!.name);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.getByRole("link", { name: "선택 풀기", exact: true }).click();
  await expect(page.locator(".work-content")).toBeEmpty(); // 할 일이 있는 날에는 판매 현황으로 채우지 않는다.
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toHaveCount(0);
});

test("홈 선택 상세는 홈 요약 실패와 독립이고 세 숫자 자리와 재시도를 유지한다", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/summary", async route => { await pending; await route.fulfill({ status: 503, json: problem("UNAVAILABLE", 503, true) }); });
  await page.goto(`/?product=${fixtureProductId(1)}`);
  await expect(page.locator(".metric-header")).toHaveCount(4);
  await expect(page.locator(".metric-unknown")).toHaveText(["확인 중", "확인 중", "확인 중", "확인 중"]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  release();
  await expect(page.locator(".metric-unknown")).toHaveText(["확인 못 함", "확인 못 함", "확인 못 함", "확인 못 함"]);
  await expect(page.locator(".task-unchecked")).toContainText("할 일을 확인하지 못했어요");
  await page.route("**/v1/home/summary", route => route.fulfill({ json: homeSummary }));
  await page.locator(".task-unchecked").getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
});

test("옛 서버에서 홈 목록의 빈 검색·조회 실패·인가 거부는 상세와 수량을 대체하지 않는다", async ({ page }) => {
  await oldRows(page);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/products?*", async route => { await pending; await route.fulfill({ json: productPage }); });
  await page.goto(`/?product=${fixtureProductId(1)}`);
  const list = page.getByRole("region", { name: "상품 목록", exact: true });
  await expect(list.getByRole("status")).toContainText("상품 목록 불러오는 중");
  release();
  await expect(page.locator(".product-index-row")).toHaveCount(12);
  await page.unroute("**/v1/products?*");
  await page.route("**/v1/products?*", route => { const q = new URL(route.request().url()).searchParams.get("q"); return route.fulfill({ json: { ...productPage, items: q ? products.filter(product => product.name.includes(q)) : products } }); });
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await search.fill("없는 상품"); await search.press("Enter");
  await expect(list).toContainText("“없는 상품”에 맞는 상품이 전체 할 일에 없어요");
  for (const [status, message] of [[500, "정보를 불러오지 못했습니다."], [403, "이 정보를 볼 권한이 없습니다."]] as const) {
    await page.route("**/v1/products?*", route => route.fulfill({ status, json: problem(status === 403 ? "SCOPE_FORBIDDEN" : "UNAVAILABLE", status) }));
    await search.fill(String(status)); await search.press("Enter");
    await expect(list.getByRole("alert")).toContainText(message);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
    await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  }
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage, items: [] } }));
  await search.fill(""); await search.press("Enter");
  await expect(list).toContainText("등록된 상품이 없습니다.");
});

for (const invalid of [400, 410, "snapshot"] as const) test(`옛 서버의 홈 목록은 정상 cursor를 추가하고 ${invalid} 변경 때 검색을 보존해 재시작한다`, async ({ page }) => {
  await oldRows(page);
  const seen: URL[] = []; let expired = false;
  await page.route("**/v1/products?*", route => {
    const url = new URL(route.request().url()); seen.push(url);
    const cursor = url.searchParams.get("cursor");
    if (cursor === "page-2") return route.fulfill({ json: { ...productPage, items: [products[11]], nextCursor: "page-3", hasMore: true } });
    if (cursor === "page-3") {
      expired = true;
      return route.fulfill(invalid === "snapshot" ? { json: { ...productPage, items: [], asOf: "2026-12-15T01:01:00Z" } } : { status: invalid, json: problem(invalid === 400 ? "INVALID_CURSOR" : "CURSOR_EXPIRED", invalid) });
    }
    return route.fulfill({ json: { ...productPage, items: [products[1]], hasMore: !expired, nextCursor: expired ? null : "page-2" } });
  });
  await page.goto(`/?product=${fixtureProductId(1)}`);
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await search.fill("사과"); await search.press("Enter");
  await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
  await expect(page.locator(".product-index-row")).toHaveCount(1);
  await expect(page.locator(".product-index")).toContainText("처음부터 다시 확인");
  await expect(search).toHaveValue("사과");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(products[0]!.name);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  expect(seen.filter(url => url.searchParams.has("cursor")).every(url => url.searchParams.get("q") === "사과" && url.searchParams.get("sort") === "work_priority")).toBe(true);
});

test("홈 연결 필요와 명시적 상세 이동은 각 화면의 메뉴·조회 경로를 쓴다", async ({ page }) => {
  for (const [name, path, menu] of [["이 상품의 주문", "/sales/orders", "주문·발주"], ["발주 내역과 다음 발주", "/sales/batches", "주문·발주"], ["이 상품의 예외", "/sales/exceptions", "주문·발주"], ["상품 상세", `/products/${fixtureProductId(1)}`, "상품"], ["상품별 발주 설정", `/products/${fixtureProductId(1)}/fulfillment`, "상품"], ["판매 금액", `/products/${fixtureProductId(1)}/sales`, "상품"]] as const) {
    await page.goto(`/?product=${fixtureProductId(1)}&salesChannel=토스쇼핑`);
    const detail = page.getByRole("region", { name: "선택한 상품", exact: true });
    await detail.getByRole("link", { name, exact: name !== "판매 금액" }).click();
    await expect(page).toHaveURL(url => url.pathname === path);
    await expect(page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: menu, exact: true })).toHaveAttribute("aria-current", menu === "상품" ? "page" : "true");
    if (menu === "주문·발주") expect(new URL(page.url()).searchParams.get("productId")).toBe(fixtureProductId(1));
  }
  await oldRows(page);
  await page.goto("/");
  await page.getByRole("button", { name: "연결 필요 37개", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/products/mapping");
  await expect(page.getByRole("region", { name: "연결 필요 결과", exact: true })).toContainText("연결 필요 37개");
});

test("홈 좁은 폭에서도 세 자리 수량은 토큰 크기의 한 줄이고 새 내부 넘침을 만들지 않는다", async ({ page }) => {
  for (const width of [1440, 1200, 1199, 1024, 960, 959, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 960 ? 768 : 844 });
    await page.goto("/");
    await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
    await page.evaluate(() => document.fonts.ready);
    const values = await page.locator(".metric-value").evaluateAll(elements => elements.map(element => ({ height: element.getBoundingClientRect().height, fontSize: getComputedStyle(element).fontSize })));
    expect(values).toEqual(Array.from({ length: 4 }, () => ({ height: 28, fontSize: "20px" })));
    expect(await page.locator(".work-area").evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
    expect(await page.locator(".metric-quantity").evaluateAll(elements => elements.map(element => element.scrollWidth - element.clientWidth)), `너비 ${width}`).toEqual([0, 0, 0, 0]);
  }
});

test("R138 상품 연결 일은 발주·상품으로 읽고 검색·선택에서도 전체 연결 필요와 수량을 유지한다(옛 서버)", async ({ page }) => {
  await oldRows(page);
  await page.route("**/v1/exceptions?*", route => {
    const productId = new URL(route.request().url()).searchParams.get("productId") ?? fixtureProductId(1);
    const product = products.find(row => row.id === productId)!;
    return route.fulfill({ json: { items: r138ProductExceptions.map(row => ({ ...row, productId, productName: product.name })), asOf: dashboard.asOf, hasMore: false, nextCursor: null } });
  });
  await page.goto("/");
  const connection = page.getByRole("button", { name: "연결 필요 37개", exact: true });
  await expect(connection).toBeVisible();
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await search.fill("사과"); await search.press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await expect(connection).toBeVisible();
  await page.locator(".product-index-row").first().click();
  await expect(connection).toBeVisible();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.getByRole("link", { name: "이 상품의 예외", exact: true }).click();
  const list = page.getByRole("region", { name: "예외 결과", exact: true });
  await expect(list.locator("li")).toHaveCount(3);
  for (const row of await list.locator("li").all()) await expect(row.getByText("발주·상품", { exact: true })).toBeVisible();
  for (const text of ["상품 연결 필요", "판매 옵션 재확인 · 재확인필요", "상품 매칭 필요"]) await expect(list).toContainText(text);
  await expect(list).not.toContainText("연결·실행기");
  await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ }).click();
  await expect(connection).toBeVisible();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.getByRole("link", { name: "선택 풀기", exact: true }).click();
  await expect(connection).toBeVisible();
  await expect(page.locator(".work-content")).not.toContainText("상품과 무관한 할 일");
});

test("R139 고르지 않은 칸의 건수는 0이든 아니든 본문색이고 긴 수량은 넘침·추가 탭 정지 없이 보존된다", async ({ page }, info) => {
  const color = async (token: string) => page.evaluate(name => {
    const element = document.createElement("span"); element.style.color = getComputedStyle(document.body).getPropertyValue(name); document.body.append(element);
    const result = getComputedStyle(element).color; element.remove(); return result;
  }, token);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...homeSummary, urgent: { ...homeSummary.urgent, value: 0 } } }));
  await page.goto("/");
  await expect(page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-value")).toHaveText("0");
  expect(await page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-value").evaluate(element => getComputedStyle(element).color)).toBe(await color("--color-text-primary"));
  expect(await page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-unit").evaluate(element => getComputedStyle(element).color)).toBe(await color("--color-text-primary"));
  const observations: object[] = [];
  for (const value of [1000, Number.MAX_SAFE_INTEGER]) {
    await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...homeSummary,
      urgent: { ...homeSummary.urgent, value }, remainingTodos: { ...homeSummary.remainingTodos, value },
      remainingByCategory: { preparation: { ...homeSummary.remainingTodos, value }, tracking: { ...homeSummary.remainingTodos, value: 0 }, connection: { ...homeSummary.remainingTodos, value: 0 }, claim: { ...homeSummary.remainingTodos, value: 0 } },
      pendingDispatch: { ...homeSummary.pendingDispatch, pendingBatchCount: value, pendingOrderCount: value },
    } }));
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: width > 1000 ? 900 : 844 });
      await page.goto("/"); await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-value")).toHaveText(value.toLocaleString("ko-KR"));
      const measured = await page.locator(".metric-quantity").evaluateAll(elements => elements.flatMap(element => {
        const value = element.querySelector(".metric-value"); if (!value) return [];
        const style = getComputedStyle(value);
        return [{ overflow: element.scrollWidth - element.clientWidth, fontSize: parseFloat(style.fontSize), valueWidth: value.getBoundingClientRect().width, width: element.clientWidth, text: value.textContent }];
      }));
      expect(measured.every(item => item.overflow <= 1 && item.fontSize >= 14 && item.fontSize <= 20 && item.valueWidth <= item.width + 1), JSON.stringify({ width, value, measured })).toBe(true);
      expect(await page.locator(".work-area").evaluate(element => element.scrollWidth - element.clientWidth)).toBe(0);
      expect(await page.getByRole("region", { name: "먼저 확인할 일", exact: true }).locator(".metric-value").evaluate(element => getComputedStyle(element).color)).toBe(await color("--color-text-primary"));
      await page.getByRole("button", { name: "전체 할 일로 상품 거르기", exact: true }).focus(); await page.keyboard.press("Tab");
      await expect(page.getByRole("button", { name: "먼저 확인할 일로 상품 거르기", exact: true })).toBeFocused();
      await expect(page.locator(".metric-grid [tabindex], .metric-grid a, .metric-grid button")).toHaveCount(4);
      observations.push({ width, value, measured, tabTarget: "먼저 확인할 일로 상품 거르기" });
    }
  }
  await info.attach("수량 0 색상·긴 수량·탭 순서 실측", { body: JSON.stringify(observations), contentType: "application/json" });
});
