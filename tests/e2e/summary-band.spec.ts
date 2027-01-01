import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fixtureProductId, fixtureApi, problem, products } from "./fixtures.ts";
import { dispatchPage, partialSummary, productPage, snapshot, summary, taskPage, zeroSummary } from "../../packages/server/test/fixtures/home-filter.ts";
import { known } from "../../packages/server/test/fixtures/work-read.ts";

type Filter = "all" | "urgent" | "remaining_todos";
const names = { all: "전체 고구마", urgent: "급한 사과", remaining_todos: "남은 감귤" };
/** 할 일 줄. 첫 쪽 두 줄, 다음 쪽 한 줄이고 검색어가 있으면 이름에 든 것만 남긴다. */
function rowsPage(filter: Filter, { offset = 0, q = "", patch = {} }: { offset?: number; q?: string; patch?: object } = {}) {
  const urgent = filter === "urgent";
  const all = [1, 2, 3].map(index => ({ id: `${filter}-${index}`, kind: "product", group: "connection_inventory", displayName: `${names[filter]} ${index}`, representativeProductId: fixtureProductId(index),
    productCount: 1, matchedProductName: null, taskCount: 1, urgent, sortRevenue: null })).filter(row => row.displayName.includes(q));
  const items = all.slice(offset, offset + 2), hasMore = all.length > offset + 2;
  return { view: "rows", snapshot, asOf: summary.asOf, filter, coverage: "complete", total: known(all.length), groupCounts: all.length ? { connection_inventory: known(all.length) } : {}, dispatchFold: null,
    items, hasMore, nextCursor: hasMore ? `next-${filter}` : null, ...patch };
}
const asked = (route: Route) => new URL(route.request().url()).searchParams;
const filterOf = (query: URLSearchParams) => (query.get("filter") ?? "all") as Filter;
async function bandApi(page: Page) {
  await fixtureApi(page);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: summary }));
  await page.route("**/v1/home/tasks?*", route => {
    const query = asked(route), filter = filterOf(query);
    if (query.get("view") === "rows") return route.fulfill({ json: rowsPage(filter, { offset: query.has("cursor") ? 2 : 0, q: query.get("q") ?? "" }) });
    return route.fulfill({ json: taskPage(filter, query.has("cursor") ? 100 : 0, query.get("scope") === "unrelated" ? "unrelated" : "all") });
  });
}
test.beforeEach(async ({ page }) => { await bandApi(page); });

const cell = (page: Page, label: string) => page.getByRole("button", { name: `${label}로 상품 거르기`, exact: true });
const section = (page: Page, label: string) => page.locator(".metric-grid").getByRole("region", { name: label, exact: true });
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
/** 가운데 목록에서 고른 줄. */
const opened = (page: Page) => list(page).locator(".task-row[aria-current]");
const right = (page: Page) => page.locator("#home-tasks-title");
const searchInput = (page: Page) => page.getByRole("searchbox", { name: "상품명 검색", exact: true });
const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name });
const urgentCount = (page: Page) => page.locator(".work-menu .urgent-count");
const css = (target: Locator, name: string) => target.evaluate((element, property) => getComputedStyle(element).getPropertyValue(property), name);
const token = (page: Page, name: string) => page.evaluate(value => { const probe = document.createElement("span"); probe.style.color = `var(${value})`; document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; }, name);

/** 발주 요약(T277-232). 보낸 발주는 접혀 있어 펴고 센다. */
const dispatchSummary = (page: Page) => page.getByRole("region", { name: "발주 요약", exact: true });
const dispatchLines = (page: Page) => dispatchSummary(page).locator(".dispatch-sheet, .dispatch-sent");
const openSent = (page: Page) => dispatchSummary(page).getByRole("button", { name: /^오늘 보낸 발주.*펼치기$/ }).click();

const dispatchUnread = { ...summary, dispatchCoverage: "uncollected", pendingDispatch: { ...summary.pendingDispatch, state: "uncollected", asOf: null,
  ...Object.fromEntries(Object.keys(summary.pendingDispatch).filter(key => /Count$/.test(key)).map(key => [key, null])) } };

test("칸을 고르면 가운데 목록과 오른쪽이 함께 바뀌고 앞 칸에서 고른 상품은 풀린다", async ({ page }) => {
  await page.goto(`/?product=${fixtureProductId(1)}`);
  await expect(list(page)).toContainText("전체 고구마 1");
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toBeVisible();
  await cell(page, "먼저 확인할 일").click();
  await expect(list(page)).toContainText("급한 사과 1");
  await expect(list(page)).not.toContainText("전체 고구마");
  // 새 칸의 첫 줄이 저절로 열리고 주소에는 적지 않는다(R393).
  await expect(opened(page)).toHaveText(/급한 사과 1/);
  await expect(page).toHaveURL(/\/\?homeFilter=urgent$/);
  await cell(page, "남은 할 일").click();
  await expect(opened(page)).toHaveText(/남은 감귤 1/);
  await cell(page, "보낼 발주").click();
  await expect(page.getByRole("region", { name: "상품 목록", exact: true }).locator(".dispatch-row")).toHaveCount(12);
  await openSent(page);
  await expect(dispatchLines(page)).toHaveCount(100);
  await cell(page, "전체 할 일").click();
  await expect(list(page)).toContainText("전체 고구마 1");
  await expect(opened(page)).toHaveText(/전체 고구마 1/);
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test("같은 칸을 다시 눌러도 고른 칸·고른 상품·목록이 그대로다", async ({ page }) => {
  await page.goto(`/?homeFilter=urgent&product=${fixtureProductId(1)}`);
  await expect(list(page)).toContainText("급한 사과 1");
  // 상세는 처음 열릴 때 할 일을 여러 쪽 읽는다. 그 읽기가 끝난 뒤부터 센다.
  await expect(page.getByRole("heading", { level: 1, name: "해남 꿀고구마" })).toBeVisible();
  await expect(page.getByText("할 일을 확인하고 있어요")).toHaveCount(0);
  const requests: string[] = [];
  page.on("request", request => { if (request.url().includes("/v1/")) requests.push(request.url()); });
  await cell(page, "먼저 확인할 일").click();
  await cell(page, "먼저 확인할 일").press("Enter");
  await expect(cell(page, "먼저 확인할 일")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".metric-choice[aria-pressed=true]")).toHaveCount(1);
  await expect(page).toHaveURL(url => url.searchParams.get("homeFilter") === "urgent" && url.searchParams.get("product") === fixtureProductId(1));
  await expect(list(page)).toContainText("급한 사과 1");
  expect(requests).toEqual([]);
});

test("칸과 검색어를 함께 쓰고 맞는 것이 없으면 검색어와 칸을 적어 지울 수 있다", async ({ page }) => {
  await page.goto("/");
  await searchInput(page).fill("사과"); await searchInput(page).press("Enter");
  await expect(list(page)).toContainText("“사과”에 맞는 상품이 전체 할 일에 없어요");
  await expect(list(page)).toContainText("할 일이 없는 상품은 상품 메뉴에 있어요");
  await cell(page, "먼저 확인할 일").click();
  await expect(list(page)).toContainText("급한 사과 1");
  await expect(searchInput(page)).toHaveValue("사과");
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await cell(page, "남은 할 일").click();
  await expect(list(page)).toContainText("“사과”에 맞는 상품이 남은 할 일에 없어요");
  await list(page).getByRole("button", { name: "검색어 지우기", exact: true }).click();
  await expect(list(page)).toContainText("남은 감귤 1");
  await expect(searchInput(page)).toHaveValue("");
  await expect(searchInput(page)).toBeFocused();
  await expect(cell(page, "남은 할 일")).toHaveAttribute("aria-pressed", "true");
});

test("할 일을 다 확인하지 못했으면 검색에 맞는 것이 없다고 단정하지 않는다", async ({ page }) => {
  await page.route("**/v1/home/tasks?*", route => asked(route).get("view") === "rows"
    ? route.fulfill({ json: rowsPage(filterOf(asked(route)), { q: asked(route).get("q") ?? "", patch: { coverage: "partial", total: { value: null, state: "uncollected", asOf: null, stale: true }, groupCounts: null } }) }) : route.fallback());
  await page.goto("/");
  await searchInput(page).fill("없는상품"); await searchInput(page).press("Enter");
  await expect(list(page)).toContainText("확인한 할 일에는 “없는상품”에 맞는 상품이 없어요");
  await expect(list(page)).toContainText("할 일을 다 확인하지 못했어요");
});

test("칸을 바꾸면 다음 쪽 위치를 버리고 첫 쪽부터 읽는다", async ({ page }) => {
  const reads: URLSearchParams[] = [];
  page.on("request", request => { const url = new URL(request.url()); if (url.searchParams.get("view") === "rows") reads.push(url.searchParams); });
  await page.goto("/?homeFilter=urgent");
  await list(page).getByRole("button", { name: "할 일 더 보기", exact: true }).click();
  await expect(list(page)).toContainText("급한 사과 3");
  expect(reads.at(-1)!.get("cursor")).toBe("next-urgent");
  await cell(page, "남은 할 일").click();
  await expect(list(page)).toContainText("남은 감귤 1");
  await expect(list(page)).not.toContainText("남은 감귤 3");
  expect(reads.at(-1)!.get("filter")).toBe("remaining_todos");
  expect(reads.at(-1)!.has("cursor")).toBe(false);
  await cell(page, "먼저 확인할 일").click();
  await expect(list(page)).toContainText("급한 사과 1");
  await expect(list(page)).not.toContainText("급한 사과 3");
  expect(reads.at(-1)!.has("cursor")).toBe(false);
});

test("늦게 온 앞 칸의 목록은 새로 고른 칸을 덮지 않는다", async ({ page }) => {
  let release!: () => void, sent = 0;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*", async route => {
    const query = asked(route);
    if (query.get("filter") !== "urgent") return route.fallback();
    await gate;
    await route.fulfill({ json: query.get("view") === "rows" ? rowsPage("urgent") : taskPage("urgent") }).catch(() => {});
    sent++;
  });
  await page.goto("/");
  await expect(list(page)).toContainText("전체 고구마 1");
  await cell(page, "먼저 확인할 일").click();
  await expect(list(page)).toContainText("할 일을 확인하고 있어요");
  await expect(list(page)).not.toContainText("전체 고구마");
  await cell(page, "남은 할 일").click();
  await expect(list(page)).toContainText("남은 감귤 1");
  release();
  await expect.poll(() => sent).toBe(1);
  await expect(list(page)).toContainText("남은 감귤 1");
  await expect(list(page)).not.toContainText("급한 사과");
  await expect(opened(page)).toHaveText(/남은 감귤 1/);
});

test("키보드로 네 칸을 차례로 옮기고 초점 선이 칸 안에 보인다", async ({ page }) => {
  await page.goto("/");
  await expect(list(page)).toContainText("전체 고구마 1");
  await cell(page, "전체 할 일").focus();
  await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab");
  const color = await token(page, "--color-border-focus");
  for (const label of ["전체 할 일", "먼저 확인할 일", "보낼 발주", "남은 할 일"]) {
    await expect(cell(page, label)).toBeFocused();
    expect([await css(cell(page, label), "outline-style"), await css(cell(page, label), "outline-width"), await css(cell(page, label), "outline-offset"), await css(cell(page, label), "outline-color")]).toEqual(["solid", "2px", "-2px", color]);
    if (label !== "남은 할 일") await page.keyboard.press("Tab");
  }
  await page.keyboard.press("Space");
  await expect(list(page)).toContainText("남은 감귤 1");
  await expect(cell(page, "남은 할 일")).toBeFocused();
});

const labels = ["전체 할 일", "먼저 확인할 일", "보낼 발주", "남은 할 일"];
test("보낼 발주 설명은 고르지 않은 칸을 가리키거나 누르는 동안 짙어진다", async ({ page }) => {
  await page.goto("/");
  const dispatch = cell(page, "보낼 발주");
  const note = dispatch.getByText("주문 63건", { exact: true });
  const secondary = await token(page, "--color-text-secondary");
  const tertiary = await token(page, "--color-text-tertiary");

  await expect(dispatch).toHaveAttribute("aria-pressed", "false");
  await expect(note).toHaveCSS("color", tertiary);
  await dispatch.hover();
  await expect(note).toHaveCSS("color", secondary);
  await page.mouse.down();
  await expect(note).toHaveCSS("color", secondary);
  await page.mouse.up();

  await expect(dispatch).toHaveAttribute("aria-pressed", "true");
  await expect(dispatch).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(note).toHaveCSS("color", tertiary);
  await page.mouse.down();
  await expect(dispatch).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(note).toHaveCSS("color", tertiary);
  await page.mouse.up();
});

const allUnread = (taskCheckState: "checking" | "failed") => ({ ...partialSummary, dispatchCoverage: "uncollected", taskCheckState, pendingDispatch: dispatchUnread.pendingDispatch });
for (const [state, answer, text] of [
  ["건수가 있을 때", { json: summary }, null], ["0건일 때", { json: zeroSummary }, null], ["확인 중일 때", { json: allUnread("checking") }, "확인 중"],
  ["확인 못 함일 때", { json: allUnread("failed") }, "확인 못 함"], ["하나도 읽지 못했을 때", { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }, "확인 못 함"],
] as const) test(`${state} 네 칸을 마우스와 키보드로 고르고 가리킴·누름 색이 같다`, async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill(answer));
  await page.goto("/");
  if (text) await expect(page.locator(".metric-quantity")).toHaveText([text, text, text, text]);
  else await expect(page.locator(".metric-value")).toHaveCount(4);
  const hover = await token(page, "--color-bg-summary-cell-hover"), pressed = await token(page, "--color-bg-summary-cell-pressed");
  for (const label of [...labels.slice(1), labels[0]!]) {
    await expect(cell(page, label)).toBeEnabled();
    await cell(page, label).hover();
    expect(await css(cell(page, label), "background-color"), label).toBe(hover);
    await page.mouse.down();
    expect(await css(cell(page, label), "background-color"), label).toBe(pressed);
    await page.mouse.up();
    await expect(cell(page, label)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".metric-choice[aria-pressed=true]")).toHaveCount(1);
  }
  await cell(page, labels[0]!).focus();
  for (const [index, label] of labels.entries()) {
    if (index) await page.keyboard.press("Tab");
    await expect(cell(page, label)).toBeFocused();
    await page.keyboard.press(index % 2 ? "Enter" : "Space");
    await expect(cell(page, label)).toHaveAttribute("aria-pressed", "true");
    await expect(cell(page, label)).toBeFocused();
  }
});

for (const [state, taskCheckState, text] of [["확인 중", "checking", "보낼 발주 불러오는 중입니다."], ["확인 못 함", "failed", "보낼 발주를 확인하지 못했어요"]] as const) test(`보낼 발주가 ${state}이면 가운데와 오른쪽 어디에도 없다고 적지 않는다`, async ({ page }) => {
  let read = false;
  await page.route("**/v1/home/summary", route => route.fulfill({ json: read ? summary : allUnread(taskCheckState) }));
  await page.route("**/v1/home/dispatches?*", route => read ? route.fallback() : route.fulfill({ json: { ...dispatchPage(), pendingDispatch: dispatchUnread.pendingDispatch, coverage: "uncollected", items: [], hasMore: false, nextCursor: null } }));
  await page.route("**/v1/products?*", route => { const all = productPage("today_dispatch"); return read ? route.fallback() : route.fulfill({ json: { ...all, items: [], hasMore: false, nextCursor: null, homeSelection: { ...all.homeSelection, coverage: "uncollected", total: partialSummary.urgent } } }); });
  await page.goto("/");
  await cell(page, "보낼 발주").click();
  const middle = page.getByRole("region", { name: "상품 목록", exact: true }), detail = dispatchSummary(page);
  await expect(middle).toContainText(text);
  // 확인 중이면 오른쪽도 읽는 중이고, 확인하지 못했으면 발주 요약을 숨긴다(R385).
  if (taskCheckState === "checking") { await expect(detail).toHaveAttribute("aria-busy", "true"); await expect(detail.locator(".dispatch-skeleton")).toBeVisible(); }
  else await expect(detail).toHaveCount(0);
  await expect(page.locator(".work-surface")).not.toContainText(/없습니다|(?<!알 수 )없어요|0장(?!수)|0건/); // "취소·반품 0" 뒤에 "장수 사과"가 이어진다.
  if (taskCheckState === "failed") await expect(page.getByRole("region", { name: "판매처 상태" })).toBeVisible();
  await searchInput(page).fill("사과"); await searchInput(page).press("Enter");
  await expect(middle).toContainText("확인한 할 일에는 “사과”에 맞는 상품이 없어요");
  await expect(middle).toContainText(text);
  if (taskCheckState === "checking") return;
  read = true;
  await middle.getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(section(page, "보낼 발주")).toContainText("63장");
  await openSent(page);
  await expect(dispatchLines(page)).toHaveCount(100);
});

test("일부만 확인한 발주는 확인한 줄을 그대로 보인다", async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...dispatchUnread, dispatchCoverage: "partial" } }));
  await page.route("**/v1/home/dispatches?*", route => { const all = dispatchPage(); return route.fulfill({ json: { ...all, pendingDispatch: dispatchUnread.pendingDispatch, coverage: "partial", items: all.items.slice(0, 2), hasMore: false, nextCursor: null } }); });
  await page.goto("/?homeFilter=today_dispatch");
  await openSent(page);
  await expect(dispatchLines(page)).toHaveCount(2);
  await expect(dispatchSummary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 확인 중");
  await expect(page.getByRole("region", { name: "상품 목록", exact: true })).toContainText("발주를 다 확인하지 못했어요");
});

test("보낼 발주를 고른 채 다시 읽어 값을 모르게 돼도 고른 칸과 초점이 남고 나머지 세 칸으로 나간다", async ({ page }) => {
  let answer: "known" | "held" = "known", release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/summary", async route => {
    if (answer === "known") return route.fulfill({ json: summary });
    await gate;
    await route.fulfill({ json: { ...dispatchUnread, taskCheckState: "complete" } });
  });
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }));
  await page.goto("/");
  await expect(list(page)).toContainText("전체 고구마 1");
  const dispatch = cell(page, "보낼 발주");
  answer = "held"; // 발주 목록의 기준이 만료돼 요약을 다시 읽는다.
  await dispatch.focus(); await page.keyboard.press("Enter");
  await expect(dispatch.locator(".metric-quantity")).toHaveText("확인 중");
  await expect(dispatch).toHaveAttribute("aria-pressed", "true");
  await expect(dispatch).toBeFocused();
  release();
  await expect(dispatch.locator(".metric-quantity")).toHaveText("확인 못 함");
  await expect(dispatch).toHaveAttribute("aria-pressed", "true");
  await expect(dispatch).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(cell(page, "먼저 확인할 일")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(list(page)).toContainText("급한 사과 1");
  for (const [label, text] of [["남은 할 일", "남은 감귤 1"], ["전체 할 일", "전체 고구마 1"]] as const) { await cell(page, label).click(); await expect(list(page)).toContainText(text); }
});

test("요약을 읽지 못하면 확인 못 함으로 두고 다시 시도하면 수가 돌아온다", async ({ page }) => {
  let failing = true;
  await page.route("**/v1/home/summary", route => failing ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }) : route.fulfill({ json: summary }));
  await page.goto("/?homeFilter=urgent");
  await expect(page.locator(".metric-quantity")).toHaveText(["확인 못 함", "확인 못 함", "확인 못 함", "확인 못 함"]);
  await expect(cell(page, "먼저 확인할 일")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "판매처 상태" })).toBeVisible();
  failing = false;
  await page.locator(".task-unchecked").getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await expect(list(page)).toContainText("급한 사과 1");
});

test("각 칸의 아래 줄은 나뉜 수·주문·밀린 발주를 적고 0건이면 0건이라고 적는다", async ({ page }) => {
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, pendingDispatch: { ...summary.pendingDispatch, overdueBatchCount: 1 },
    todoBreakdown: { product: known(100), dispatch: known(63), connection: known(92) }, remainingTodoBreakdown: { product: known(128), dispatch: known(0), connection: known(0) } } }));
  await page.goto("/");
  await expect(section(page, "전체 할 일")).toHaveText("전체 할 일255건상품 100 · 발주 63 · 연결 92");
  await expect(section(page, "먼저 확인할 일")).toHaveText("먼저 확인할 일127건");
  await expect(section(page, "보낼 발주")).toHaveText("보낼 발주63장주문 63건 · 밀린 1장");
  await expect(section(page, "남은 할 일")).toHaveText("남은 할 일128건상품 128");
  await expect(cell(page, "보낼 발주")).toHaveAccessibleDescription(/^63 ?장 주문 63건 · 밀린 1장$/);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: zeroSummary }));
  await page.reload();
  await expect(section(page, "전체 할 일")).toHaveText("전체 할 일0건지금 할 일 없음");
  await expect(section(page, "보낼 발주")).toHaveText("보낼 발주0장보낼 발주 없음");
  await expect(cell(page, "보낼 발주")).toBeEnabled();
});

test("고른 칸의 건수와 단위만 남색이고 제목은 어느 칸이든 같은 색이다", async ({ page }) => {
  await page.goto("/?homeFilter=urgent");
  const brand = await token(page, "--color-text-brand"), primary = await token(page, "--color-text-primary");
  await expect(page.locator(".metric-value")).toHaveCount(4);
  for (const label of ["전체 할 일", "먼저 확인할 일", "보낼 발주", "남은 할 일"]) {
    const selected = label === "먼저 확인할 일";
    for (const part of [".metric-value", ".metric-unit"]) expect(await css(section(page, label).locator(part), "color"), label).toBe(selected ? brand : primary);
    expect(await css(section(page, label).locator(".metric-label"), "color")).not.toBe(brand);
  }
});

for (const width of [1440, 1024, 768, 390, 360, 320]) test(`${width} 폭에서 네 칸이 같은 크기로 서고 글이 칸을 넘지 않는다`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, urgent: known(1234), remainingTodos: known(128),
    remainingByCategory: summary.remainingByCategory, pendingDispatch: { ...summary.pendingDispatch, pendingOrderCount: 1240, overdueBatchCount: 12 },
    todoBreakdown: { product: known(1000), dispatch: known(63), connection: known(299) }, remainingTodoBreakdown: { product: known(100), dispatch: known(20), connection: known(8) } } }));
  await page.goto("/");
  await expect(page.locator(".metric-value")).toHaveText(["1,362", "1,234", "63", "128"]);
  await page.evaluate(() => document.fonts.ready);
  const boxes = await page.locator(".metric-header").evaluateAll(cells => cells.map(item => { const box = item.getBoundingClientRect(); return { width: Math.round(box.width), height: Math.round(box.height), top: Math.round(box.top) }; }));
  expect(new Set(boxes.map(box => `${box.width}x${box.height}`)).size).toBe(1);
  expect(new Set(boxes.map(box => box.top)).size).toBe(width < 960 ? 2 : 1);
  const spill = await page.locator(".metric-header").evaluateAll(cells => cells.flatMap(item => {
    const box = item.getBoundingClientRect();
    return [...item.querySelectorAll(".metric-label, .metric-value, .metric-unit, .metric-note-item")].filter(part => { const range = document.createRange(); range.selectNodeContents(part.lastChild!); const text = range.getBoundingClientRect(); return text.left < box.left || text.right > box.right + 0.5 || text.top < box.top || text.bottom > box.bottom + 0.5; }).map(part => part.textContent);
  }));
  expect(spill).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
});

test("메뉴의 먼저 확인할 일 수는 다시 읽는 동안 옛 값을 보이지 않는다", async ({ page }) => {
  let urgent = 5; const waiting: (() => void)[] = [];
  let hold = false;
  await page.route("**/v1/home/menu-summary", async route => {
    const value = urgent;
    if (hold) await new Promise<void>(resolve => { waiting.push(resolve); });
    await route.fulfill({ json: { urgent: known(value), taskCheckState: "complete" } });
  });
  await page.route("**/v1/home/summary", async route => {
    const value = urgent;
    if (hold) await new Promise<void>(resolve => { waiting.push(resolve); });
    await route.fulfill({ json: value ? { ...summary, urgent: known(value) } : { ...zeroSummary } });
  });
  await page.goto("/products");
  await expect(urgentCount(page)).toContainText("5");
  // 두 번째 읽기: 홈의 띠도 메뉴가 읽어 둔 값을 가져다 쓰지 않는다.
  hold = true; urgent = 0;
  await menu(page, "홈").click();
  await expect(page.locator(".metric-quantity")).toHaveText(["확인 중", "확인 중", "확인 중", "확인 중"]);
  await expect.poll(() => waiting.length).toBe(1);
  waiting.shift()!();
  await expect(page.locator(".metric-value")).toHaveText(["0", "0", "0", "0"]);
  // 세 번째 읽기: 처음 상품에서 본 5가 응답 전에 다시 보이면 안 된다.
  await page.evaluate(() => {
    const seen: string[] = []; Object.assign(window, { seenUrgent: seen });
    new MutationObserver(() => { const text = document.querySelector(".work-menu .urgent-count")?.textContent; if (text) seen.push(text); }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await menu(page, "상품").click();
  await expect(page).toHaveURL(/\/products$/);
  await expect.poll(() => waiting.length).toBe(1);
  await expect(urgentCount(page)).toHaveCount(0);
  waiting.shift()!();
  await page.waitForLoadState("networkidle");
  await expect(urgentCount(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { seenUrgent: string[] }).seenUrgent)).toEqual([]);
  // 네 번째 읽기: 홈의 띠도 지난번에 본 0을 응답 전에 보이지 않는다.
  urgent = 7;
  await menu(page, "홈").click();
  await expect.poll(() => waiting.length).toBe(1);
  await expect(page.locator(".metric-quantity")).toHaveText(["확인 중", "확인 중", "확인 중", "확인 중"]);
  waiting.shift()!();
  await expect(page.locator(".metric-value").nth(1)).toHaveText("7");
});

test("모르는 묶음의 할 일을 받으면 띠와 메뉴가 함께 확인 못 함이 되고 다음 확인이 깨끗하면 함께 풀린다", async ({ page }) => {
  let round = 1, future = true;
  let menuReads = 0;
  await page.route("**/v1/home/menu-summary", route => {
    menuReads++;
    return route.fulfill({ json: { urgent: summary.urgent, taskCheckState: "complete" } });
  });
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, snapshot: `home-${round}` } }));
  await page.route("**/v1/home/tasks?*", route => {
    if (asked(route).get("view") !== "rows") return route.fallback();
    const base = rowsPage("all", { patch: { snapshot: `home-${round}` } });
    return route.fulfill({ json: future ? { ...base, items: [base.items[0], { id: "new", group: "future_group" }], total: known(4), groupCounts: { connection_inventory: known(3), future_group: known(1) } } : base });
  });
  await page.goto("/");
  await expect(page.locator(".metric-quantity")).toHaveText(["확인 못 함", "확인 못 함", "63장", "확인 못 함"]);
  round = 2; // 메뉴는 홈을 떠난 뒤 새 기준으로 읽는다.
  await menu(page, "상품").click();
  await expect(menu(page, "홈")).toHaveText("홈 먼저 확인할 일 확인 못 함");
  expect(menuReads).toBe(1);
  future = false;
  await menu(page, "홈").click();
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  await menu(page, "상품").click();
  await expect(menu(page, "홈")).toHaveText("홈 먼저 확인할 일 127");
  expect(menuReads).toBe(2);
});

test("홈의 거르기는 다른 화면의 목록·주소·검색에 번지지 않는다", async ({ page }) => {
  const reads: URL[] = [];
  page.on("request", request => { const url = new URL(request.url()); if (url.pathname === "/v1/products") reads.push(url); });
  await page.goto("/");
  await expect(list(page)).toContainText("전체 고구마 1");
  await cell(page, "먼저 확인할 일").click();
  await expect(opened(page)).toHaveText(/급한 사과 1/);
  await menu(page, "상품").click();
  await expect(page).toHaveURL(url => url.pathname === "/products");
  await expect(page.locator(".product-index-row")).toHaveCount(products.length);
  await expect.poll(() => reads.at(-1)!.searchParams.has("homeFilter")).toBe(false);
  // 상품 화면의 검색 결과 없음은 전과 같다.
  await searchInput(page).fill("없는상품"); await searchInput(page).press("Enter");
  await expect(page.getByRole("region", { name: "상품 목록", exact: true })).toContainText("검색한 상품이 없습니다.");
  await expect(page.getByRole("button", { name: "검색어 지우기", exact: true })).toHaveCount(0);
  // 주소에 거르기를 적어 와도 홈 밖에서는 쓰지 않는다.
  reads.length = 0;
  await page.goto("/products?homeFilter=urgent");
  await expect(page.locator(".product-index-row")).toHaveCount(products.length);
  expect(reads.every(url => !url.searchParams.has("homeFilter"))).toBe(true);
  const orders = page.waitForRequest(request => new URL(request.url()).pathname === "/v1/orders");
  await page.goto("/sales/orders?homeFilter=urgent&salesChannel=토스쇼핑");
  const query = new URL((await orders).url()).searchParams;
  expect(query.has("homeFilter")).toBe(false);
  await expect(page).toHaveURL(url => url.searchParams.get("salesChannel") === "토스쇼핑");
});

test("상품과 무관한 할 일은 0건이면 숨고 있으면 오른쪽 목록으로 이어진다", async ({ page }) => {
  await page.goto("/");
  await list(page).getByRole("button", { name: /^상품과 무관한 할 일 3건/ }).click();
  await expect(page.locator(".unrelated-detail li")).toHaveCount(3);
  await cell(page, "먼저 확인할 일").click();
  await expect(list(page).getByRole("button", { name: /^상품과 무관한 할 일 1건/ })).toBeVisible();
  await expect(opened(page)).toHaveText(/급한 사과 1/);
  await list(page).getByRole("button", { name: /^상품과 무관한 할 일 1건/ }).click();
  await expect(right(page)).toBeVisible();
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, unrelatedUrgent: known(0), unrelatedRemaining: known(0) } }));
  await page.reload();
  await expect(list(page)).toContainText("급한 사과 1");
  await expect(page.getByRole("button", { name: /상품과 무관한 할 일/ })).toHaveCount(0);
});

test("옛 검색 주소는 기록에 남지 않아 뒤로 가면 검색 앞 화면으로 돌아간다", async ({ page }) => {
  await page.goto("/settings/devices");
  await page.goto("/search?q=사과&homeFilter=urgent");
  await expect(page).toHaveURL(url => url.pathname === "/" && !url.searchParams.has("q"));
  await expect(searchInput(page)).toHaveValue("사과");
  await page.goBack();
  await expect(page).toHaveURL(url => url.pathname === "/settings/devices");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("연결된 기기");
});

test("칸을 바꾼 것은 기록에 쌓이지 않아 뒤로 가기 한 번에 앞 화면으로 돌아간다", async ({ page }) => {
  await page.goto("/settings/devices");
  await menu(page, "홈").click();
  await expect(list(page)).toContainText("전체 고구마 1");
  await cell(page, "먼저 확인할 일").click();
  await cell(page, "남은 할 일").click();
  await expect(list(page)).toContainText("남은 감귤 1");
  await page.goBack();
  await expect(page).toHaveURL(url => url.pathname === "/settings/devices");
});

for (const width of [768, 390, 360, 320]) test(`${width} 폭에서 머리 줄 가운데 이름이 화면 가운데에 선다`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  for (const path of ["/", "/products", "/settings/devices"]) {
    await page.goto(path);
    const title = page.locator(".work-head").locator("h1, .work-title");
    await expect(title).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const text = await title.evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); const { left, right } = range.getBoundingClientRect(); return (left + right) / 2; });
    expect(Math.abs(text - width / 2), `${path} ${text}`).toBeLessThanOrEqual(1);
    const mark = await page.locator(".work-head .wordmark").evaluate(element => { const range = document.createRange(); range.selectNodeContents(element); return range.getBoundingClientRect().left; });
    expect(mark).toBe(24);
  }
});
