import { expect, test, type Page } from "@playwright/test";
import { fixtureApi, problem } from "./fixtures.ts";
import { allProducts, connectionSummary, dispatchPage, productPage, snapshot, summary, taskPage, zeroSummary } from "../../packages/server/test/fixtures/home-filter.ts";
import { salesPage } from "../../packages/server/test/fixtures/home-product-sales.ts";
import { known } from "../../packages/server/test/fixtures/work-read.ts";

async function homeContractApi(page: Page) {
  await fixtureApi(page);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: summary }));
  await page.route("**/v1/home/product-sales?*", route => route.fulfill({ json: salesPage(new URL(route.request().url()).searchParams.has("cursor") ? 100 : 0) }));
  await page.route("**/v1/home/tasks?*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("view") === "rows") return route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) });
    return route.fulfill({ json: taskPage(query.get("filter") === "urgent" ? "urgent" : "remaining_todos", query.has("cursor") ? 100 : 0, query.get("scope") === "unrelated" ? "unrelated" : "all") });
  });
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ json: dispatchPage(new URL(route.request().url()).searchParams.has("cursor") ? 100 : 0) }));
  await page.route("**/v1/products?*", route => {
    const query = new URL(route.request().url()).searchParams;
    const filter = query.get("homeFilter") === "today_dispatch" ? "today_dispatch" : query.get("homeFilter") === "remaining_todos" ? "remaining_todos" : "urgent";
    const result = productPage(filter, query.has("cursor") ? 100 : 0);
    const match = query.get("q") && query.get("q") !== "사과";
    return route.fulfill({ json: { ...result, items: match ? [] : result.items, hasMore: match ? false : result.hasMore, nextCursor: match ? null : result.nextCursor,
      homeSelection: query.has("homeFilter") ? { ...result.homeSelection, total: match ? zeroSummary.urgent : result.homeSelection!.total } : undefined } });
  });
  await page.route("**/v1/products/*", route => route.fulfill({ json: allProducts.find(product => product.id === decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!)) }));
}
test.beforeEach(async ({ page }) => { await homeContractApi(page); });

test("표시줄 묶음과 발주 접기·펼치기를 실제 화면에서 사용한다", async ({ page }) => {
  const queries: URL[] = [];
  await page.route("**/v1/home/tasks?*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("view") !== "rows") return route.fulfill({ json: taskPage("remaining_todos") });
    queries.push(new URL(route.request().url()));
    const dispatch = dispatchPage().items[0]!;
    const row = (id: string) => ({ id, kind: "dispatch", group: "pending_dispatch", displayName: dispatch.supplierName, representativeProductId: null,
      productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, dispatch: { ...dispatch, id } });
    const product = { id: "product-row", kind: "product", group: "connection_inventory", displayName: "사과", representativeProductId: "p000", productCount: 1,
      matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null };
    const expanded = query.get("expandDispatch") === "true";
    return route.fulfill({ json: { view: "rows", snapshot, asOf: summary.asOf, filter: query.get("filter") ?? "all", coverage: "complete", total: known(4),
      groupCounts: { pending_dispatch: known(3), connection_inventory: known(1) }, dispatchFold: { foldedBatchCount: 2, overdueBatchCount: 0, earliestScheduledAt: dispatch.scheduledAt, sameScheduledAt: true, hasUrgent: false },
      items: [...(expanded ? [row("one"), row("two"), row("three")] : [row("one")]), product], hasMore: false, nextCursor: null } });
  });
  await page.goto("/");
  await expect(page.getByRole("region", { name: "할 일 표시줄" })).toContainText("연결 · 안전재고 확인 1건");
  await expect(page.getByRole("link", { name: /사과.*할 일 1건/ })).toBeVisible();
  await page.getByRole("button", { name: /^나머지 발주 2장 보기 · / }).click();
  await expect(page.getByRole("button", { name: "접기", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => queries.at(-1)?.searchParams.get("expandDispatch")).toBe("true");
  await expect(page.getByRole("region", { name: "할 일 표시줄" }).getByRole("link")).toHaveCount(4);
});

test("DEC-045 홈의 종류 이름은 연결로만 보인다", async ({ page }) => {
  await page.goto("/?homeFilter=urgent");
  await page.getByRole("button", { name: /^상품과 무관한 할 일/ }).click();
  const list = page.getByRole("region", { name: /상품과 무관한 할 일/ }).filter({ has: page.locator("#home-tasks-title") });
  await expect(list.locator("ul > li p").first()).toContainText(/^연결 · /);
  await expect(page.locator("body")).not.toContainText("실행기");
});

test("네 칸은 늘 하나만 골라져 있고 같은 칸을 다시 눌러도 유지되며 서버 조건을 함께 바꾼다", async ({ page }) => {
  const queries: URL[] = [];
  page.on("request", request => { if (request.url().includes("/v1/products?")) queries.push(new URL(request.url())); });
  await page.goto("/");
  for (const [label, filter] of [["먼저 확인할 일", "urgent"], ["보낼 발주", "today_dispatch"], ["남은 할 일", "remaining_todos"]]) {
    const button = page.getByRole("button", { name: `${label}로 상품 거르기`, exact: true });
    await button.focus(); await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".metric-choice[aria-pressed=true]")).toHaveCount(1);
    await expect(page.locator(filter === "today_dispatch" ? ".dispatch-row" : ".product-index-row")).toHaveCount(100);
    await expect.poll(() => queries.at(-1)?.searchParams.get("homeFilter")).toBe(filter);
    expect(queries.at(-1)!.searchParams.get("homeSnapshot")).toBe(snapshot);
    expect(await page.locator(".metric-selected").evaluate(element => getComputedStyle(element).backgroundColor)).toBe("rgb(255, 255, 255)");
    const asked = queries.length;
    await button.press("Space");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(url => url.searchParams.get("homeFilter") === filter);
    expect(queries).toHaveLength(asked);
  }
  await expect(page.getByRole("button", { name: "풀기", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "전체 할 일로 상품 거르기", exact: true }).click();
  await expect(page.getByRole("button", { name: "전체 할 일로 상품 거르기", pressed: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.has("homeSnapshot")).toBe(false);
  await expect.poll(() => queries.at(-1)?.searchParams.has("homeFilter")).toBe(false);
});

test("보낼 발주에서는 무관 줄과 연결 필요 줄을 두지 않고 발주를 끝까지 읽는다", async ({ page }) => {
  await page.goto("/?homeFilter=urgent");
  await expect(page.getByRole("button", { name: "상품과 무관한 할 일 1건", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: `연결 필요 ${connectionSummary.totalCount}개`, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "보낼 발주로 상품 거르기", exact: true }).click();
  await expect(page.getByRole("button", { name: /상품과 무관한 할 일/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^연결 필요/ })).toHaveCount(0);
  const summary = page.getByRole("region", { name: "발주 요약", exact: true });
  await expect(summary).toContainText("주문 1건");
  await summary.getByRole("button", { name: /^오늘 보낸 발주.*펼치기$/ }).click();
  await expect(summary.locator(".dispatch-sheet, .dispatch-sent")).toHaveCount(100);
  await summary.getByRole("button", { name: "발주 더 보기", exact: true }).click();
  await expect(summary.locator(".dispatch-sheet, .dispatch-sent")).toHaveCount(125);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
});

test("가운데 빈 검색과 페이지는 오른쪽 전체 요약·무관 목록·판매 현황을 줄이지 않는다", async ({ page }) => {
  const right: URL[] = [];
  page.on("request", request => { const url = new URL(request.url()); if (url.pathname.includes("/v1/home/") && url.searchParams.get("view") !== "rows") right.push(url); });
  await page.goto("/?homeFilter=remaining_todos");
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(100);
  await page.getByRole("button", { name: "할 일 더 보기", exact: true }).click();
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(128);
  const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await input.fill("없는상품"); await input.press("Enter");
  await expect(page.locator(".product-index-row")).toHaveCount(0);
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(128);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.getByRole("button", { name: "상품과 무관한 할 일 2건", exact: true }).click();
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(2);
  await expect(page.locator(".home-task-list")).not.toContainText("연결 필요");
  await page.getByRole("button", { name: "전체 할 일로 상품 거르기", exact: true }).click();
  await expect(page.locator(".home-sales tfoot")).toContainText("204,100원");
  await expect(page.locator(".product-index-row")).toHaveCount(0);
  expect(right.every(url => !["q", "product", "productId", "salesChannel"].some(key => url.searchParams.has(key)))).toBe(true);
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
});

test("판매 금액의 확인0·미확인·공급가 부분집합과 전체125상품 합계를 보존한다", async ({ page }) => {
  await page.goto("/");
  const rows = page.locator(".home-sales tbody tr");
  await expect(rows).toHaveCount(100);
  await expect(rows.nth(1)).toContainText("15,000원");
  await expect(rows.nth(1)).toContainText("4,000원");
  await expect(rows.nth(1)).toContainText("공급가 모름 1건");
  await expect(rows.nth(1)).not.toContainText("9,000원");
  await expect(rows.nth(2)).toContainText("정보 없음");
  await expect(rows.nth(3)).toContainText("10,000원");
  await expect(rows.nth(4)).toContainText("-1,000원");
  await expect(rows.nth(5)).toContainText("0원");
  await expect(rows.nth(6)).toContainText("판매 자료 확인 전");
  await expect(rows.nth(6)).toContainText("정보 없음");
  await expect(page.locator(".home-sales tfoot")).toContainText("204,100원");
  await expect(page.locator(".home-sales tfoot")).toContainText("88,900원");
  await page.getByRole("button", { name: "판매 현황 더 보기", exact: true }).click();
  await expect(rows).toHaveCount(125);
  await expect(rows.nth(122)).toContainText("500원");
  await expect(page.locator(".home-sales tfoot")).toContainText("204,100원");
});

test("선택 상품은 전체 요약을 유지하며 무관 목록 선택 때 상품 상세를 푼다", async ({ page }) => {
  await page.goto("/?homeFilter=urgent&product=p000");
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toBeVisible();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await page.getByRole("button", { name: "상품과 무관한 할 일 1건", exact: true }).click();
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toHaveCount(0);
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(1);
});

for (const status of [401, 403, 503]) test(`홈 요약 ${status}는 네 칸을 모두 누를 수 있게 두고 허위0을 만들지 않는다`, async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill({ status, json: problem(status === 401 ? "UNAUTHENTICATED" : status === 403 ? "SCOPE_FORBIDDEN" : "TEMPORARILY_UNAVAILABLE", status, status === 503) }));
  await page.goto("/");
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await expect(page.locator(".metric-unknown")).toHaveText(["확인 못 함", "확인 못 함", "확인 못 함", "확인 못 함"]);
  for (const button of await page.locator(".metric-grid button").all()) await expect(button).toBeEnabled();
  await expect(page.locator(".home-unconfirmed [role=alert]")).toContainText(status === 401 ? "로그인" : status === 403 ? "권한" : "불러오지 못");
});

test("공유 snapshot이 어긋난 상품·관련 목록은 표시하지 않는다", async ({ page }) => {
  await page.route("**/v1/products?*", route => route.fulfill({ json: { ...productPage("urgent"), homeSelection: { ...productPage("urgent").homeSelection, snapshot: "different" } } }));
  await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") === "rows"
    ? route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) }) : route.fulfill({ json: { ...taskPage("urgent"), snapshot: "different" } }));
  await page.goto("/?homeFilter=urgent");
  await expect(page.locator(".product-index [role=alert]")).toContainText("조회 기준");
  await expect(page.locator(".work-content > [role=alert]")).toContainText("조회 기준");
  await expect(page.locator(".product-index-row")).toHaveCount(0);
});

test("알 수 없는 할 일 종류는 숨기고 확인된 줄을 남기며 재확인 중 예전 줄을 잠근다", async ({ page }) => {
  let requests = 0, retrying = false, release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/summary", async route => {
    requests++;
    if (retrying) { await gate; await route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }); return; }
    await route.fulfill({ json: summary });
  });
  await page.route("**/v1/home/tasks?*", route => {
    if (new URL(route.request().url()).searchParams.get("view") === "rows") return route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) });
    const first = taskPage("urgent"), known = first.items[0]!;
    return route.fulfill({ json: { ...first, items: [known, { ...known, id: "unknown-task", taskKind: "future_kind" }], hasMore: false, nextCursor: null } });
  });
  await page.goto("/?homeFilter=urgent");
  const list = page.locator(".home-task-list");
  await expect(list.locator("ul > li")).toHaveCount(1);
  await expect(list).toContainText("할 일을 다 확인하지 못했어요");
  await expect(list).not.toContainText("조건에 맞는 할 일이 없습니다");
  await expect(page.locator(".metric-grid .metric-unknown")).toHaveCount(3);
  await expect(page.locator(".metric-grid .metric-value")).toHaveText(["63"]);
  const beforeRetry = requests;
  retrying = true;
  await list.getByRole("button", { name: "다시 확인하기" }).click();
  await expect.poll(() => requests).toBeGreaterThan(beforeRetry);
  await expect(page.locator(".home-task-list ul > li")).toHaveCount(0);
  release();
  await expect(page.locator(".metric-value")).toHaveCount(0);
  await expect(page.locator(".home-task-list ul > li")).toHaveCount(0);
});

for (const status of [400, 410]) test(`조건 상품 cursor ${status}는 검색을 유지하고 전체 홈 snapshot을 다시 연다`, async ({ page }) => {
  let expired = false; let summaries = 0;
  await page.route("**/v1/home/summary", route => { summaries++; return route.fulfill({ json: { ...summary, snapshot: expired ? "renewed-home" : snapshot } }); });
  await page.route("**/v1/products?*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("cursor")) { expired = true; return route.fulfill({ status, json: problem(status === 410 ? "CURSOR_EXPIRED" : "INVALID_CURSOR", status) }); }
    const result = productPage("urgent");
    return route.fulfill({ json: { ...result, hasMore: !expired, nextCursor: expired ? null : result.nextCursor, homeSelection: { ...result.homeSelection, snapshot: expired ? "renewed-home" : snapshot } } });
  });
  await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") === "rows"
    ? route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) }) : route.fulfill({ json: { ...taskPage("urgent"), snapshot: expired ? "renewed-home" : snapshot } }));
  await page.goto("/?homeFilter=urgent");
  const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await input.fill("사과"); await input.press("Enter");
  await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
  await expect.poll(() => summaries).toBe(2);
  await expect(input).toHaveValue("사과");
  await expect(page.locator(".product-index-row")).toHaveCount(100);
  await expect(page.locator(".home-task-list > ul > li")).toHaveCount(100);
  expect(new URL(page.url()).searchParams.has("homeSnapshot")).toBe(false);
});

test("거르기 전환 뒤 늦게 도착한 다른 조건의 목록은 최신 선택을 덮지 않는다", async ({ page }) => {
  let release!: () => void; let started!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const requested = new Promise<void>(resolve => { started = resolve; });
  await page.route("**/v1/home/tasks?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("view") === "rows") { await route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) }); return; }
    const urgent = query.get("filter") === "urgent";
    if (urgent) { started(); await gate; }
    await route.fulfill({ json: taskPage(urgent ? "urgent" : "remaining_todos") }).catch(() => {});
  });
  await page.goto("/?homeFilter=urgent"); await requested;
  await page.getByRole("button", { name: "남은 할 일로 상품 거르기", exact: true }).click();
  await expect(page.locator("#home-tasks-title")).toHaveText("남은 할 일 128건");
  release();
  await expect(page.locator("#home-tasks-title")).toHaveText("남은 할 일 128건");
  await expect(page.getByRole("button", { name: "남은 할 일로 상품 거르기", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("기본 판매 읽기의 로딩·권한 실패·빈 상품·미수집을 확인0과 구분한다", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/product-sales?*", async route => { await gate; await route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) }); });
  await page.goto("/");
  await expect(page.locator(".home-sales [role=status]")).toContainText("불러오는 중");
  await expect(page.locator(".home-sales table")).toHaveCount(0);
  release(); await expect(page.locator(".home-sales [role=alert]")).toContainText("권한");
  const empty = salesPage();
  await page.route("**/v1/home/product-sales?*", route => route.fulfill({ json: { ...empty, items: [], hasMore: false, nextCursor: null, productCount: zeroSummary.urgent } }));
  await page.reload(); await expect(page.locator(".home-sales [role=status]")).toContainText("상품이 없습니다");
  await page.route("**/v1/home/product-sales?*", route => route.fulfill({ json: { ...empty, items: [], hasMore: false, nextCursor: null, coverage: "uncollected", totals: null } }));
  await page.reload(); await expect(page.locator(".home-sales tfoot")).toContainText("정보 없음");
  await expect(page.locator(".home-sales tfoot")).not.toContainText("0원");
});

test("보낼 발주의 미래·미확인 경로와 접힌 상품 나머지를 구분한다", async ({ page }) => {
  await page.route("**/v1/home/dispatches?*", route => {
    const base = dispatchPage(), row = base.items[0]!;
    return route.fulfill({ json: { ...base, hasMore: false, nextCursor: null, items: [
      { ...row, id: "future", group: "future", productPreview: null },
      { ...row, id: "unknown", group: "unknown_route", route: "unknown", productPreview: null },
      { ...row, id: "preview", includedOrderCount: 4, productPreview: { products: [{ productId: "a", name: "가", orderCount: 1 }, { productId: "b", name: "나", orderCount: 1 }], remainingProductCount: 2, remainingOrderCount: 2 } },
    ] } });
  });
  await page.goto("/?homeFilter=today_dispatch");
  const section = page.getByRole("region", { name: "발주 요약", exact: true });
  await expect(section).toContainText("내일 이후");
  await expect(section).toContainText("보내는 방법 확인 중");
  await expect(section.locator("ul ul li").last()).toHaveText("외 상품 2개주문 2건");
});
