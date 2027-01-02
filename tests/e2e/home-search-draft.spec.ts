import { expect, test, type Page, type Route } from "@playwright/test";
import { fixtureApi, problem } from "./fixtures.ts";
import { dispatchPage, productPage, snapshot, summary, taskPage } from "../../packages/server/test/fixtures/home-filter.ts";
import { salesPage } from "../../packages/server/test/fixtures/home-product-sales.ts";
import { known } from "../../packages/server/test/fixtures/work-read.ts";

const rowsPage = (value: string) => ({ view: "rows", snapshot: value, asOf: summary.asOf, filter: "urgent", coverage: "complete", total: known(0),
  groupCounts: {}, dispatchFold: null, items: [], hasMore: false, nextCursor: null });
const unsupported = (route: Route) => route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) });

/** 할 일 줄 조회를 붙잡아 두고, 시험이 정한 순서에만 답한다. */
async function heldRows(page: Page) {
  const waiting: Route[] = [];
  const state = { snapshot };
  await fixtureApi(page);
  await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, snapshot: state.snapshot } }));
  await page.route("**/v1/home/product-sales?*", route => route.fulfill({ json: salesPage() }));
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ json: dispatchPage() }));
  await page.route("**/v1/home/tasks?*", route => {
    if (new URL(route.request().url()).searchParams.get("view") === "rows") { waiting.push(route); return; }
    return route.fulfill({ json: { ...taskPage("urgent"), snapshot: state.snapshot } });
  });
  await page.route("**/v1/products?*", route => {
    const filter = new URL(route.request().url()).searchParams.get("homeFilter") === "today_dispatch" ? "today_dispatch" : "urgent";
    const result = productPage(filter);
    return route.fulfill({ json: { ...result, homeSelection: { ...result.homeSelection, snapshot: state.snapshot } } });
  });
  return { state, answer: async (reply: (route: Route) => Promise<void>) => {
    await expect.poll(() => waiting.length).toBeGreaterThan(0);
    await reply(waiting.pop()!);
    waiting.length = 0;
  } };
}
const searchInput = (page: Page) => page.getByRole("searchbox", { name: "상품명 검색", exact: true });
const taskBar = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const productList = (page: Page) => page.getByRole("region", { name: "상품 목록", exact: true });



for (const next of ["할 일", "상품 목록"]) test(`조회 기준이 어긋난 화면에서 ${next} 화면으로 돌아와도 넣던 글이 남는다`, async ({ page }) => {
  const rows = await heldRows(page);
  await page.goto("/?homeFilter=urgent");
  await searchInput(page).fill("사과");
  await rows.answer(route => route.fulfill({ json: rowsPage("different") }));
  await expect(taskBar(page).getByRole("alert")).toContainText("할 일을 확인하지 못했어요");
  await taskBar(page).getByRole("button").click();
  await rows.answer(next === "할 일" ? route => route.fulfill({ json: rowsPage(snapshot) }) : unsupported);
  if (next === "할 일") { await expect(taskBar(page).getByRole("alert")).toHaveCount(0); await expect(taskBar(page).locator(".task-results")).toHaveAttribute("aria-busy", "false"); }
  else await expect(productList(page)).toBeVisible();
  await expect(searchInput(page)).toHaveValue("사과");
});

test("보낼 발주로 걸러 상품 목록으로 바뀌어도 넣던 글이 남는다", async ({ page }) => {
  const rows = await heldRows(page);
  await page.goto("/?homeFilter=urgent");
  await rows.answer(route => route.fulfill({ json: rowsPage(snapshot) }));
  await searchInput(page).fill("사과");
  await page.getByRole("button", { name: "보낼 발주로 상품 거르기", exact: true }).click();
  await expect(productList(page)).toBeVisible();
  await expect(searchInput(page)).toHaveValue("사과");
});

const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name });

test("홈에서 다른 메뉴에 다녀오면 입력칸이 적용된 검색어로 돌아온다", async ({ page }) => {
  const rows = await heldRows(page);
  const searched: (string | null)[] = [];
  page.on("request", request => { const url = new URL(request.url()); if (url.searchParams.get("view") === "rows") searched.push(url.searchParams.get("q")); });
  await page.goto("/");
  await searchInput(page).fill("사과"); await searchInput(page).press("Enter");
  await expect.poll(() => searched.at(-1)).toBe("사과");
  await rows.answer(route => route.fulfill({ json: { ...rowsPage(snapshot), filter: "all" } }));
  await expect(taskBar(page)).toContainText("“사과”에 맞는 상품이 전체 할 일에 없어요");
  await searchInput(page).fill("넣다 만 글"); // 다 지우면 검색도 바로 풀리므로(T277-230) 다른 글을 남긴다.
  await menu(page, "주문·발주").click();
  await expect(page.getByRole("heading", { level: 1, name: "주문함" })).toBeVisible();
  await expect(page.locator(".product-index")).toHaveCount(1);
  await expect(page.locator(".product-index")).toBeHidden();
  const before = searched.length;
  await menu(page, "홈").click();
  await expect(taskBar(page)).toBeVisible();
  await expect.poll(() => searched.slice(before).at(-1)).toBe("사과");
  await expect(searchInput(page)).toHaveValue("사과");
});

test("상품과 주문·발주를 오갈 때는 검색 전의 글을 그대로 둔다", async ({ page }) => {
  await heldRows(page);
  await page.goto("/products");
  await searchInput(page).fill("사과");
  await menu(page, "주문·발주").click();
  await expect(productList(page)).toBeHidden();
  await menu(page, "상품").click();
  await expect(searchInput(page)).toHaveValue("사과");
});

test("적용된 검색어가 바뀌면 입력칸이 따라간다", async ({ page }) => {
  await heldRows(page);
  await page.goto("/products");
  await searchInput(page).fill("  Apple 사과 "); await searchInput(page).press("Enter");
  await expect(searchInput(page)).toHaveValue("apple 사과");
});


for (const width of [1440, 390]) test.describe(`구형 서버 · ${width}px`, () => {
  test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });

  test("할 일 줄 조회가 400으로 끝나 상품 목록으로 바뀌어도 넣던 글과 초점이 남는다", async ({ page }) => {
    const rows = await heldRows(page);
    await page.goto("/?homeFilter=urgent");
    await expect(taskBar(page)).toBeVisible();
    const input = searchInput(page);
    await input.click(); await page.keyboard.type("사과 3");
    await input.press("ArrowLeft");
    await rows.answer(unsupported);
    await expect(productList(page).locator(".product-index-row")).toHaveCount(100);
    await expect(input).toHaveValue("사과 3");
    await expect(input).toBeFocused();
    await page.keyboard.type("5");
    await expect(input).toHaveValue("사과 53");
  });

  for (const status of [400, 410]) test(`상품 cursor ${status}로 홈을 다시 여는 동안 넣던 글과 초점이 남는다`, async ({ page }) => {
    const rows = await heldRows(page);
    const searched: (string | null)[] = [];
    await page.route("**/v1/products?*", route => {
      const query = new URL(route.request().url()).searchParams;
      searched.push(query.get("q"));
      if (query.has("cursor")) { rows.state.snapshot = "renewed-home"; return route.fulfill({ status, json: problem(status === 410 ? "CURSOR_EXPIRED" : "INVALID_CURSOR", status) }); }
      const result = productPage("urgent");
      return route.fulfill({ json: { ...result, homeSelection: { ...result.homeSelection, snapshot: rows.state.snapshot } } });
    });
    await page.goto("/?homeFilter=urgent");
    const input = searchInput(page);
    await input.fill("사과");
    await rows.answer(unsupported);
    await expect(productList(page)).toBeVisible();
    await expect(input).toHaveValue("사과");
    await input.press("Enter");
    await expect.poll(() => searched.at(-1)).toBe("사과");
    await rows.answer(unsupported);
    await page.getByRole("button", { name: "상품 더 보기", exact: true }).click();
    await expect(taskBar(page)).toBeVisible();
    await input.click(); await input.press("End"); await page.keyboard.type(" 5kg");
    await rows.answer(unsupported);
    await expect(productList(page).locator(".product-index-row")).toHaveCount(100);
    await expect(input).toHaveValue("사과 5kg");
    await expect(input).toBeFocused();
  });

  test("글자 조합 중에 상품 목록으로 바뀌어도 조합이 끊기지 않는다", async ({ page }) => {
    const rows = await heldRows(page);
    await page.goto("/?homeFilter=urgent");
    const input = searchInput(page);
    await input.click();
    await input.evaluate(element => {
      const log: string[] = []; Object.assign(window, { compositionLog: log });
      for (const type of ["compositionstart", "compositionend"]) element.addEventListener(type, () => log.push(type));
    });
    // 브라우저의 조합 입력을 흉내 낸다. 실제 운영체제 한글 입력기를 거치지는 않는다.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "ㅅ", selectionStart: 1, selectionEnd: 1 });
    await cdp.send("Input.imeSetComposition", { text: "사", selectionStart: 1, selectionEnd: 1 });
    await rows.answer(unsupported);
    await expect(productList(page)).toBeVisible();
    await expect(input).toHaveValue("사");
    await expect(input).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as { compositionLog: string[] }).compositionLog)).toEqual(["compositionstart"]);
    await cdp.send("Input.imeSetComposition", { text: "삭", selectionStart: 1, selectionEnd: 1 });
    await cdp.send("Input.insertText", { text: "삭" });
    await expect(input).toHaveValue("삭");
    expect(await page.evaluate(() => (window as unknown as { compositionLog: string[] }).compositionLog)).toEqual(["compositionstart", "compositionend"]);
  });
});
