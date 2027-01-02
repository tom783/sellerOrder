import { expect, test } from "@playwright/test";
import { fixtureProductId } from "./fixtures.ts";
import { cancelUndelivered, connectionRequired } from "./task-kind-data.ts";
import { counted, listApi, now, productRow, tasks, unlinkedSaleRow } from "./task-list-data.ts";

test("같은 홈 기준에서 종료된 줄의 순서와 수를 지키고 메뉴에서는 현재 수를 보여 준다", async ({ page }) => {
  const cancel = productRow(1, "통영 건멸치 1kg", "stock_claim", 25000, {
    urgent: true, badge: { kind: "cancel_block", multipleKinds: false, deadline: null },
  });
  const stock = productRow(2, "나주 신고배 5kg", "connection_inventory", 30000, {
    badge: { kind: "low_stock", multipleKinds: false, deadline: null },
  });
  const automatic = { ...tasks.lowStock(2), state: "자동해소됨" } as const;
  const live = await listApi(page, { items: [cancel, stock], tasks: [cancelUndelivered, tasks.lowStock(2)], unrelated: [0, 0] });
  await page.clock.setFixedTime(now);
  await page.route("**/v1/home/menu-summary", route => route.fulfill({ json: { urgent: counted()(0), taskCheckState: "complete" } }));
  await page.goto(`/?product=${fixtureProductId(1)}`);
  const list = page.locator(".task-row");
  const detail = page.locator(".home-product-detail");
  const menu = page.getByRole("complementary", { name: "작업 메뉴", exact: true });
  const heads = page.locator(".metric-value");
  const groups = page.locator(".task-group h2");
  await expect(list.locator(".task-note")).toHaveText(["취소 차단 · 1건", "안전재고 부족 · 1건"]);
  await expect(detail.getByRole("button", { name: "전달함", exact: true })).toBeVisible();
  const beforeGroups = await groups.allTextContents();
  expect(beforeGroups).toHaveLength(2);
  const firstBasis = live.asked.rows.at(-1)!.get("homeSnapshot");

  Object.assign(live, { items: [{ ...cancel, state: "해결됨" }, { ...stock, state: "자동해소됨" }],
    tasks: [{ ...cancelUndelivered, state: "해결됨" }, automatic] });
  await page.getByRole("button", { name: "먼저 확인할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["해결됨"]);
  expect(live.asked.rows.at(-1)!.get("homeSnapshot")).toBe(firstBasis);
  await page.getByRole("button", { name: "전체 할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["해결됨", "저절로 해결됨"]);
  await expect(groups).toHaveText(beforeGroups);
  await expect(heads).toHaveText(["2", "1", "0", "1"]);
  await list.getByText("해결됨", { exact: true }).click();
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  await expect(detail.getByRole("button", { name: "전달함", exact: true })).toHaveCount(0);
  await expect(detail.locator(".task-actions")).toHaveCount(0);
  await list.getByText("저절로 해결됨", { exact: true }).click();
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(stock.displayName);
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();

  // 상품으로 옮기면 새 메뉴 읽기의 0이라 수가 숨겨지고, 홈에서는 기존 읽기의 수를 다시 표시한다.
  await menu.getByRole("link", { name: "상품", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/products");
  await expect(menu.getByRole("link", { name: "홈", exact: true })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(menu.getByRole("link", { name: /^홈/ })).toHaveAccessibleName("홈");
  await menu.getByRole("link", { name: "홈", exact: true }).click();
  await expect(heads).toHaveText(["2", "1", "0", "1"]);
  await expect(list.locator(".task-note")).toHaveText(["해결됨", "저절로 해결됨"]);

  // 같은 기준에서 다시 연 근거를 받으면 상세도 다시 처리할 수 있다.
  Object.assign(live, { items: [cancel, { ...stock, state: "자동해소됨" }], tasks: [cancelUndelivered, automatic] });
  await page.getByRole("button", { name: "먼저 확인할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["취소 차단 · 1건"]);
  await list.first().click();
  await expect(detail.getByRole("button", { name: "전달함", exact: true })).toBeVisible();
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toHaveCount(0);
});

test("휴대폰에서 끝난 미연결 줄을 누르면 연결 업무로 이동하지 않고 상세를 연다", async ({ page }) => {
  const row = { ...unlinkedSaleRow, target: connectionRequired.target, optionName: connectionRequired.target.listingIdentity!.optionText, state: "자동해소됨" } as const;
  await listApi(page, { items: [row], tasks: [{ ...connectionRequired, state: "자동해소됨" }], unrelated: [0, 0] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator(".task-row").getByText("저절로 해결됨", { exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/" && url.searchParams.has("task"));
  const detail = page.locator(".home-product-detail");
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(row.displayName);
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  await expect(detail.locator(".task-actions")).toHaveCount(0);
});
