import { expect, test, type Page } from "@playwright/test";
import { fixtureApi, problem } from "./fixtures.ts";
import { snapshot, summary, taskPage } from "../../packages/server/test/fixtures/home-filter.ts";
import { known } from "../../packages/server/test/fixtures/work-read.ts";
const product = (id: string, extra: object = {}) => ({ id, kind: "product", group: "connection_inventory", displayName: `상품-${id}`, representativeProductId: "p000", productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, ...extra });
const page0 = (query: URLSearchParams, extra: object = {}) => ({ view: "rows", snapshot, asOf: summary.asOf, filter: query.get("filter") ?? "all", coverage: "complete", total: known(1), groupCounts: { connection_inventory: known(1) }, dispatchFold: { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null }, items: [product("a")], hasMore: false, nextCursor: null, ...extra });
async function setup(page: Page, rows: (q: URLSearchParams) => { status?: number; json: unknown }) {
  await fixtureApi(page);
  await page.route("**/v1/home/summary", r => r.fulfill({ json: summary }));
  await page.route("**/v1/home/tasks?*", r => { const q = new URL(r.request().url()).searchParams; return q.get("view") === "rows" ? r.fulfill(rows(q)) : r.fulfill({ json: taskPage("remaining_todos") }); });
}
const region = (page: Page) => page.getByRole("region", { name: "할 일 표시줄" });
test("A rows 503은 0건이나 상품 목록으로 바뀌지 않는다", async ({ page }) => {
  await setup(page, () => ({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }));
  await page.goto("/"); await expect(region(page).getByRole("alert")).toBeVisible();
  await expect(region(page)).not.toContainText("없습니다"); await expect(region(page).locator(".product-index-row")).toHaveCount(0);
  
});
test("B 다시 확인 중 rows 503이면 예전 줄이 남지 않는다", async ({ page }) => {
  let fail = false;
  await setup(page, q => fail ? { status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) } : { json: page0(q, { coverage: "partial", total: { value: null, state: "uncollected", asOf: null, stale: true }, groupCounts: null, dispatchFold: null }) });
  await page.goto("/"); 
  await expect(region(page).locator(".product-index-row")).toHaveCount(1); fail = true;
  await region(page).getByRole("button", { name: "다시 확인하기" }).click();
  await expect(region(page).getByRole("alert")).toBeVisible(); await expect(region(page).locator(".product-index-row")).toHaveCount(0);
});
test("C 다른 snapshot의 rows는 그리지 않는다", async ({ page }) => {
  await setup(page, q => ({ json: page0(q, { snapshot: "other" }) }));
  await page.goto("/"); await expect(region(page).getByRole("alert")).toContainText("조회 기준"); await expect(region(page).locator(".product-index-row")).toHaveCount(0);
});
test("D 모르는 group은 숨기고 확인 못 함", async ({ page }) => {
  await setup(page, q => ({ json: page0(q, { items: [product("a"), product("b", { group: "future_group" })], total: known(2), groupCounts: { connection_inventory: known(1), future_group: known(1) } }) }));
  await page.goto("/"); await expect(region(page)).toContainText("다 확인하지 못했어요"); await expect(region(page).locator(".product-index-row")).toHaveCount(1);
  
});
test("E 이름 하나가 201자면", async ({ page }) => {
  await setup(page, q => ({ json: page0(q, { items: [product("a"), product("b", { displayName: "가".repeat(201) })], total: known(2), groupCounts: { connection_inventory: known(2) } }) }));
  await page.goto("/"); await expect(region(page).locator(".product-index-row")).toHaveCount(2); await expect(region(page)).not.toContainText("불러오지 못");
});

test("F 모르는 group이 이 페이지 줄에는 없고 묶음 수에만 있을 때", async ({ page }) => {
  await setup(page, q => ({ json: page0(q, { total: known(2), groupCounts: { connection_inventory: known(1), future_group: known(1) }, hasMore: true, nextCursor: "next" }) }));
  await page.goto("/"); await expect(region(page).locator(".product-index-row")).toHaveCount(1); await expect(region(page)).toContainText("할 일을 다 확인하지 못했어요");
});
