import { expect, test } from "@playwright/test";
import { connectionRows, connectionSummary, dashboard, homeSummary, fixtureApi, legacyDashboard, legacyProductPage, legacyProducts, orders, problem, productPage, products } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); });

test("작업 정렬은 서버 순서·30일 snapshot을 유지하며 표시 기간·부분 금액·0·미상을 구분한다", async ({ page }) => {
  const first = { ...products[0]!, revenue: { ...products[0]!.revenue, salesAmount: { currency: "KRW", amount: 0 }, unknownAmountCount: 0, period: { ...products[0]!.revenue.period, from: "2026-12-10T15:00:00Z", to: "2026-12-11T15:00:00Z" } }, workSortRevenue: { ...products[0]!.workSortRevenue, unknownAmountCount: 2 } };
  const second = { ...products[1]!, revenue: { ...products[1]!.revenue, salesAmount: null, unknownAmountCount: 3, period: first.revenue.period } };
  const seen: URL[] = [];
  await page.route("**/v1/products?*", route => {
    const url = new URL(route.request().url()); seen.push(url);
    return route.fulfill({ json: { ...productPage, items: url.searchParams.has("cursor") ? [second] : [first], hasMore: !url.searchParams.has("cursor"), nextCursor: url.searchParams.has("cursor") ? null : "synthetic-page" } });
  });
  await page.goto("/products?from=2026-12-10T15%3A00%3A00Z&to=2026-12-11T15%3A00%3A00Z&sort=registered");
  const rows = page.locator(".product-index-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("표시 기간 판매 금액 0원");
  await expect(rows.first()).toContainText("정렬 30일 120,000원 · 미확인 2건 제외");
  await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.locator("strong")).toHaveText(["해남 꿀고구마", "청송 부사 사과"]);
  await expect(rows.nth(1)).toContainText("표시 기간 판매 금액 정보 없음 · 미확인 3건 제외");
  expect(seen.every(url => url.searchParams.get("sort") === "work_priority")).toBe(true);
  expect(seen.at(-1)!.searchParams.get("from")).toBe("2026-12-10T15:00:00Z");
  expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
});

test("상품 커서 410은 검색·선택·기간을 유지하고 처음부터 새 snapshot으로 동기화한다", async ({ page }) => {
  let expired = false;
  await page.route("**/v1/products?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("cursor")) { expired = true; return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }); }
    return route.fulfill({ json: { ...productPage, items: [expired ? products[11] : products[1]], hasMore: !expired, nextCursor: expired ? null : "synthetic-expired", connectionSummary: { ...connectionSummary, snapshot: expired ? "new-snapshot" : connectionSummary.snapshot } } });
  });
  await page.goto("/products/product-2?from=2026-11-15T15%3A00%3A00Z&to=2026-12-15T15%3A00%3A00Z");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");
  await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
  await expect(page.locator(".product-index-row")).toHaveCount(1);
  await expect(page.locator(".product-index-row")).toContainText("장수 사과");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("청송 부사 사과");
  await expect(page.getByRole("searchbox", { name: "상품명 검색", exact: true })).toHaveValue("사과");
  expect(new URL(page.url()).searchParams.has("from")).toBe(true);
  await expect(page.locator(".product-index")).toContainText("처음부터 다시 확인");
});

test("연결 필요는 seller 전체 수이며 같은 snapshot의 읽기 목록만 열고 그룹 ID로 쓰지 않는다", async ({ page }) => {
  const seen: URL[] = []; const writes: string[] = [];
  page.on("request", request => { if (request.url().includes("/v1/") && request.method() !== "GET") writes.push(request.method()); });
  await page.route("**/v1/listing-connection-rows?*", route => {
    const url = new URL(route.request().url()); seen.push(url); const more = url.searchParams.has("cursor");
    return route.fulfill({ json: { items: more ? connectionRows.slice(1) : connectionRows.slice(0, 1), asOf: connectionSummary.asOf, connectionSummary, nextCursor: more ? null : "connection-page", hasMore: !more } });
  });
  await page.goto("/products");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).fill("사과");
  await page.getByRole("searchbox", { name: "상품명 검색", exact: true }).press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(2);
  await page.getByRole("button", { name: "연결 필요 37개", exact: true }).click();
  const list = page.getByRole("region", { name: "연결 필요 결과" });
  await expect(list.getByRole("heading", { name: "연결 필요 37개", exact: true })).toBeVisible();
  await expect(list).toContainText("제안있음 · 재확인필요");
  await page.getByRole("button", { name: "연결 필요 더 보기", exact: true }).click();
  await expect(list.locator("li")).toHaveCount(37);
  await expect(list).toContainText("제안있음 · 연결됨");
  expect(seen.every(url => url.searchParams.get("snapshot") === connectionSummary.snapshot && !url.searchParams.has("q") && !url.searchParams.has("productId") && !url.searchParams.has("from"))).toBe(true);
  expect(new URL(page.url()).searchParams.has("snapshot")).toBe(false);
  expect(writes).toEqual([]);
});

test("연결 snapshot 만료는 낡은 전체 수와 섞지 않고 token 없이 다시 조회한다", async ({ page }) => {
  let expired = false;
  await page.route("**/v1/listing-connection-rows?*", route => {
    if (new URL(route.request().url()).searchParams.has("snapshot")) { expired = true; return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }); }
    return route.fulfill({ json: { items: [], asOf: "2026-12-15T01:01:00Z", connectionSummary: { ...connectionSummary, asOf: "2026-12-15T01:01:00Z", snapshot: "fresh", totalCount: 0 }, nextCursor: null, hasMore: false } });
  });
  await page.goto("/products"); await page.getByRole("button", { name: "연결 필요 37개", exact: true }).click();
  await expect(page.getByRole("region", { name: "연결 필요 결과" })).toContainText("연결 필요 0개");
  await expect(page.getByRole("region", { name: "연결 필요 결과" }).locator("time")).toHaveAttribute("datetime", "2026-12-15T01:01:00Z");
  await expect(page.locator("#connection-summary-time time")).toHaveAttribute("datetime", connectionSummary.asOf);
  expect(expired).toBe(true);
});

test("다음 발주의 scheduled·none·unknown·생략은 서로 다른 상태다", async ({ page }) => {
  for (const [state, text] of [["scheduled", "오후 1:00"], ["none", "예정 없음"], ["unknown", "확인되지 않음"], ["omitted", "다음 발주 정보 미지원"]] as const) {
    await page.route("**/v1/products/product-1*", route => route.fulfill({ json: { ...products[0], nextDispatch: state === "omitted" ? undefined : { state, at: state === "scheduled" ? "2026-12-15T04:00:00Z" : null, asOf: productPage.asOf } } }));
    await page.goto("/products/product-1");
    await expect(page.getByRole("region", { name: "다음 발주", exact: true })).toContainText(text);
  }
});

test("상품 바로가기는 주문·발주·예외 목적 조회까지 productId와 허용 필터를 전달한다", async ({ page }) => {
  const requests: URL[] = [];
  page.on("request", request => { if (/\/v1\/(orders|batches|exceptions)\?/.test(request.url())) requests.push(new URL(request.url())); });
  for (const [name, path, region] of [["이 상품의 주문", "orders", "주문 결과"], ["발주 내역과 다음 발주", "batches", "발주 결과"], ["이 상품의 예외", "exceptions", "예외 결과"]]) {
    await page.goto("/products/product-1?from=2026-11-15T15%3A00%3A00Z&to=2026-12-15T15%3A00%3A00Z&salesChannel=토스쇼핑&groupBy=supplier");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("region", { name: region, exact: true })).toContainText("해남 꿀고구마");
    await expect(page.getByRole("region", { name: region, exact: true })).not.toContainText("청송 부사 사과");
    if (path === "batches") await expect(page.getByRole("region", { name: "다음 발주", exact: true })).toContainText("오후 1:00");
    const request = requests.findLast(url => url.pathname === `/v1/${path}`)!;
    expect(request.searchParams.get("productId")).toBe("product-1");
    expect(request.searchParams.has("from")).toBe(false);
    expect(new URL(page.url()).searchParams.has("from")).toBe(true);
    expect(new URL(page.url()).searchParams.get("product")).toBe("product-1");
  }
});

test("상품 범위를 무시한 주문 응답은 다른 상품의 성공 화면으로 표시하지 않는다", async ({ page }) => {
  await page.route("**/v1/orders?*", route => route.fulfill({ json: { items: [orders[1]], asOf: productPage.asOf, hasMore: false, nextCursor: null } }));
  await page.goto("/sales/orders?productId=product-1&product=product-1");
  await expect(page.locator(".work-content [role=alert]")).toContainText("상품 범위의 응답을 확인하지 못했습니다");
  await expect(page.locator(".work-content")).not.toContainText("청송 부사 사과");
});

test("홈 처리 줄 집계와 기존 모든 메뉴의 예외 counts는 각각 보존된다", async ({ page }) => {
  let reads = 0; await page.route("**/v1/dashboard?*", route => { reads++; return route.fulfill({ json: dashboard }); });
  await page.goto("/"); await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await expect(page.getByRole("region", { name: "보낼 발주", exact: true })).toContainText("주문 63건");
  for (const name of ["제품", "판매", "설정", "검색", "홈"]) {
    await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: name === "홈" ? /^홈(?:,|$)/ : name, exact: true }).click();
    await expect(page.locator("#home-badge")).toContainText("103");
  }
  expect(reads).toBe(1);
});

test("홈의 구 응답·확인된 0·미수집·전날 snapshot은 구분된다", async ({ page }) => {
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: legacyDashboard }));
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 404, json: problem("NOT_FOUND", 404) }));
  await page.goto("/"); await expect(page.locator(".metric-unknown")).toHaveText(["미지원", "미지원", "미지원", "미지원"]);
  const knownZero = { ...dashboard, counts: { urgent: { ...dashboard.counts.urgent, value: 0 }, otherTodos: { ...dashboard.counts.otherTodos, value: 0 }, todayDispatch: { ...dashboard.counts.todayDispatch, total: 0, toSend: 0, sent: 0 } } };
  const zeroHome = { ...homeSummary, urgent: { ...homeSummary.urgent, value: 0 }, remainingTodos: { ...homeSummary.remainingTodos, value: 0 }, remainingByCategory: Object.fromEntries(Object.keys(homeSummary.remainingByCategory).map(key => [key, { ...homeSummary.urgent, value: 0 }])), pendingDispatch: { ...homeSummary.pendingDispatch, pendingBatchCount: 0, pendingOrderCount: 0, overdueBatchCount: 0, automaticBatchCount: 0, automaticOrderCount: 0, sentTodayOrderCount: 0, sendButtonBatchCount: 0, unknownRouteBatchCount: 0 } };
  await page.route("**/v1/home/summary", route => route.fulfill({ json: zeroHome }));
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: knownZero })); await page.reload();
  await expect(page.locator(".metric-value")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.locator("#home-badge")).toContainText("0");
  const unknown = { value: null, state: "uncollected", asOf: null, stale: true };
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...homeSummary, taskCoverage: "uncollected", dispatchCoverage: "uncollected", urgent: unknown, remainingTodos: unknown, unrelatedUrgent: unknown, unrelatedRemaining: unknown,
    remainingByCategory: Object.fromEntries(Object.keys(homeSummary.remainingByCategory).map(key => [key, unknown])), pendingDispatch: { ...homeSummary.pendingDispatch, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null, state: "uncollected", asOf: null } } }));
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: { ...dashboard, counts: { urgent: unknown, otherTodos: unknown, todayDispatch: { ...dashboard.counts.todayDispatch, total: null, toSend: null, sent: null, state: "uncollected", asOf: null, stale: true } } } })); await page.reload();
  await expect(page.locator(".metric-unknown")).toHaveText(["확인 중", "확인 중", "확인 중", "확인 중"]);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...zeroHome, dispatchCoverage: "partial", pendingDispatch: { ...zeroHome.pendingDispatch, pendingBatchCount: null, pendingOrderCount: null, overdueBatchCount: null, automaticBatchCount: null, automaticOrderCount: null, sentTodayOrderCount: null, sendButtonBatchCount: null, unknownRouteBatchCount: null, state: "uncollected", asOf: null } } }));
  await page.route("**/v1/dashboard?*", route => route.fulfill({ json: { ...knownZero, asOf: "2026-12-16T01:00:00Z", counts: { ...knownZero.counts, todayDispatch: { ...knownZero.counts.todayDispatch, stale: true } } } })); await page.reload();
  await expect(page.getByRole("region", { name: "오늘 발주", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "보낼 발주", exact: true })).toContainText("확인 중");
});

test("왼쪽 검색은 두 목록을 독립 조회하고 가림·Referer·탐색 이력·저장 경계를 지킨다", async ({ page }) => {
  const referrers: (string | undefined)[] = [];
  page.on("request", request => { if (/\/v1\/(products|orders)\?/.test(request.url())) referrers.push(request.headers()["referer"]); });
  await page.goto("/search"); const input = page.getByRole("searchbox", { name: "상품명·주문번호·열람 가능한 수취인 이름" });
  await input.fill("  시험 수취인  "); await input.press("Enter");
  await expect(page.getByRole("region", { name: "상품 검색 결과", exact: true })).toContainText("검색한 상품이 없습니다");
  await expect(page.getByRole("region", { name: "주문 결과", exact: true })).toContainText("synthetic-order-1");
  await input.fill("SYNTHETIC-ORDER-2"); await input.press("Enter");
  await expect(page.getByRole("region", { name: "주문 결과", exact: true })).toContainText("가려짐");
  expect(referrers.every(value => value === undefined)).toBe(true);
  expect(new URL(page.url()).search).toBe("");
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length, history: JSON.stringify(history.state) }))).toMatchObject({ local: 0, session: 0 });
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain("SYNTHETIC-ORDER");
  await page.reload(); await expect(input).toHaveValue("");
  await expect(page.getByRole("region", { name: "주문 결과", exact: true })).toHaveCount(0);
});

test("상품 공백 검색은 보내지 않고 민감한 구 URL은 지우며 비민감 필터는 유지한다", async ({ page }) => {
  const queries: string[] = [];
  page.on("request", request => { if (request.url().includes("/v1/products?")) queries.push(new URL(request.url()).searchParams.get("q") ?? ""); });
  await page.goto("/products?product=product-2&q=legacy-secret&cursor=legacy-cursor&snapshot=legacy-snapshot&salesChannel=토스쇼핑");
  await expect(page).toHaveURL(url => !url.searchParams.has("q") && !url.searchParams.has("cursor") && !url.searchParams.has("snapshot"));
  expect(new URL(page.url()).searchParams.get("product")).toBe("product-2");
  const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await input.fill("   "); await input.press("Enter");
  await expect(page.locator(".product-search [role=alert]")).toContainText("공백만");
  expect(queries).not.toContain("legacy-secret");
  expect(queries.every(q => q === "")).toBe(true);
  await input.fill(" 사과 "); await input.press("Enter"); await expect(page.locator(".product-index-row")).toHaveCount(2);
  expect(queries.at(-1)).toBe("사과");
});

test("구 상품 응답과 공급자 오류는 미지원·권한·실패로 표시한다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: legacyProductPage }));
  await page.route("**/v1/products/product-1*", route => route.fulfill({ json: legacyProducts[0] }));
  await page.goto("/products/product-1");
  await expect(page.locator(".index-summary")).toContainText("연결 필요 수 미지원");
  await expect(page.locator(".index-summary")).toContainText("작업 우선 정렬 정보 미지원");
  await expect(page.getByRole("region", { name: "다음 발주", exact: true })).toContainText("다음 발주 정보 미지원");
  await page.route("**/v1/dashboard?*", route => route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) }));
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) }));
  await page.goto("/"); await expect(page.locator(".work-content > [role=alert]").filter({ hasText: "지금 할 일" })).toContainText("볼 권한이 없습니다");
  await expect(page.locator("#home-badge")).toContainText("확인 불가");
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await page.route("**/v1/orders?*", route => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }));
  await page.goto("/sales/orders"); await expect(page.locator(".work-content [role=alert]")).toContainText("불러오지 못했습니다");
});

test("주문 검색의 커서 만료는 검색어를 URL에 넣지 않고 새 목록으로 재조회한다", async ({ page }) => {
  let expired = false;
  await page.route("**/v1/orders?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("cursor")) { expired = true; return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }); }
    return route.fulfill({ json: { items: [expired ? orders[1] : orders[0]], asOf: productPage.asOf, nextCursor: expired ? null : "order-page", hasMore: !expired } });
  });
  await page.goto("/search"); const input = page.getByRole("searchbox", { name: "상품명·주문번호·열람 가능한 수취인 이름" });
  await input.fill("synthetic-order"); await input.press("Enter");
  await page.getByRole("button", { name: "주문 더 보기", exact: true }).click();
  await expect(page.getByRole("region", { name: "주문 결과", exact: true })).toContainText("synthetic-order-2");
  await expect(page.getByRole("region", { name: "주문 결과", exact: true })).not.toContainText("synthetic-order-1");
  await expect(input).toHaveValue("synthetic-order"); expect(new URL(page.url()).search).toBe("");
});

test("상세는 확인된 0원·음수 차액·미확인 제외를 보존한다", async ({ page }) => {
  await page.route("**/v1/products/product-1*", route => route.fulfill({ json: { ...products[0], revenue: { ...products[0]!.revenue, salesAmount: { currency: "KRW", amount: 0 }, salesLessSupplyCost: { currency: "KRW", amount: -1000 }, unknownAmountCount: 2 } } }));
  await page.goto("/products/product-1");
  const revenue = page.locator(".revenue-detail");
  await expect(revenue.locator("dd")).toHaveText(["0원", "-1,000원"]);
  await expect(revenue).toContainText("미확인 2건 제외");
  await expect(revenue).toContainText("수수료·배송비 빼기 전");
  await expect(revenue).not.toContainText("이익");
});

test("가린 이름이 들어온 잘못된 응답은 원문 없이 오류로 처리한다", async ({ page }) => {
  await page.route("**/v1/orders?*", route => route.fulfill({ json: { items: [{ ...orders[1], recipient: { ...orders[1]!.recipient, masked: true, name: "가림검증용 합성 이름" } }], asOf: productPage.asOf, nextCursor: null, hasMore: false } }));
  await page.goto("/sales/orders");
  await expect(page.locator(".work-content [role=alert]")).toContainText("응답을 확인하지 못했습니다");
  await expect(page.locator(".work-content")).not.toContainText("가림검증용 합성 이름");
});

test("상품 검색 페이지네이션은 주문 권한 오류와 독립이다", async ({ page }) => {
  let orderReads = 0;
  await page.route("**/v1/orders?*", route => { orderReads++; return route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) }); });
  await page.route("**/v1/products?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (!params.has("q")) return route.fulfill({ json: productPage });
    const more = params.has("cursor");
    return route.fulfill({ json: { ...productPage, items: [more ? products[11] : products[1]], nextCursor: more ? null : "independent-product-page", hasMore: !more } });
  });
  await page.goto("/search"); const input = page.getByRole("searchbox", { name: "상품명·주문번호·열람 가능한 수취인 이름" });
  await input.fill("사과"); await input.press("Enter");
  await expect(page.locator(".work-content [role=alert]")).toContainText("볼 권한이 없습니다");
  await page.getByRole("button", { name: "검색 상품 더 보기", exact: true }).click();
  await expect(page.getByRole("region", { name: "상품 검색 결과", exact: true }).getByRole("link")).toHaveCount(2);
  expect(orderReads).toBe(1);
  expect(new URL(page.url()).search).toBe("");
});
