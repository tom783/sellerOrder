import { expect, test } from "@playwright/test";
import { fixtureProductId } from "./fixtures.ts";
import { cancelUndelivered, claimDelay, connectionRequired, orderDelay, trackingInput } from "./task-kind-data.ts";
import { afterDueRow, batchRow, batches, counted, id, listApi, now, productRow, soldOutRow, tasks, unlinkedSaleRow } from "./task-list-data.ts";
import { task } from "./task-detail-data.ts";

test("같은 홈 기준에서 종료된 줄의 순서와 수를 지키고 메뉴에서는 현재 수를 보여 준다", async ({ page }) => {
  const cancel = productRow(1, "통영 건멸치 1kg", "stock_claim", 25000, {
    urgent: true, badge: { kind: "cancel_block", multipleKinds: false, deadline: null },
  });
  const stock = productRow(2, "나주 신고배 5kg", "connection_inventory", 30000, {
    badge: { kind: "low_stock", multipleKinds: false, deadline: null },
  });
  const automatic = { ...tasks.lowStock(2), state: "자동해소됨" } as const;
  const live = await listApi(page, { items: [cancel, soldOutRow, stock], tasks: [cancelUndelivered, tasks.lowStock(2)], unrelated: [0, 0] });
  await page.clock.setFixedTime(now);
  await page.route("**/v1/home/menu-summary", route => route.fulfill({ json: { urgent: counted()(1), taskCheckState: "complete" } }));
  await page.goto(`/?product=${fixtureProductId(1)}`);
  const list = page.locator(".task-row");
  const detail = page.locator(".home-product-detail");
  const menu = page.getByRole("complementary", { name: "작업 메뉴", exact: true });
  const heads = page.locator(".metric-value");
  const groups = page.locator(".task-group h2");
  await expect(list.locator(".task-note")).toHaveText(["취소 차단 · 1건", "품절 · 1건", "안전재고 부족 · 1건"]);
  await expect(detail.getByRole("button", { name: "전달함", exact: true })).toBeVisible();
  const beforeGroups = await groups.allTextContents();
  expect(beforeGroups).toHaveLength(2);
  const firstBasis = live.asked.rows.at(-1)!.get("homeSnapshot");

  Object.assign(live, { items: [{ ...cancel, state: "해결됨" }, soldOutRow, { ...stock, state: "자동해소됨" }],
    tasks: [{ ...cancelUndelivered, state: "해결됨" }, automatic] });
  await page.getByRole("button", { name: "먼저 확인할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["해결됨", "품절 · 1건"]);
  expect(live.asked.rows.at(-1)!.get("homeSnapshot")).toBe(firstBasis);
  await page.getByRole("button", { name: "전체 할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["해결됨", "품절 · 1건", "저절로 해결됨"]);
  await expect(groups).toHaveText(beforeGroups);
  await expect(heads).toHaveText(["3", "2", "0", "1"]);
  await list.getByText("해결됨", { exact: true }).click();
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  await expect(detail.getByRole("button", { name: "전달함", exact: true })).toHaveCount(0);
  await expect(detail.locator(".task-actions")).toHaveCount(0);
  await list.getByText("저절로 해결됨", { exact: true }).click();
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(stock.displayName);
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();

  // 홈은 종료된 긴급 줄까지 2건이고, 메뉴는 현재 열린 긴급 줄 1건을 표시한다.
  await menu.getByRole("link", { name: "상품", exact: true }).click();
  await expect(page).toHaveURL(url => url.pathname === "/products");
  const home = menu.getByRole("link", { name: "홈 먼저 확인할 일 1", exact: true });
  await expect(home).toBeVisible();
  await home.click();
  await expect(heads).toHaveText(["3", "2", "0", "1"]);
  await expect(list.locator(".task-note")).toHaveText(["해결됨", "품절 · 1건", "저절로 해결됨"]);

  // 같은 기준에서 다시 연 근거를 받으면 상세도 다시 처리할 수 있다.
  Object.assign(live, { items: [cancel, soldOutRow, { ...stock, state: "자동해소됨" }], tasks: [cancelUndelivered, automatic] });
  await page.getByRole("button", { name: "먼저 확인할 일로 상품 거르기" }).click();
  await expect(list.locator(".task-note")).toHaveText(["취소 차단 · 1건", "품절 · 1건"]);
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

const sendBatch = batchRow(batches[0]!);
const sale = { ...unlinkedSaleRow, target: connectionRequired.target, optionName: connectionRequired.target.listingIdentity!.optionText };
const reopenCases = [
  {
    name: "보낼 발주", row: sendBatch, query: "여수", batchId: id(1), supplier: "여수예시수산",
    task: task("send-batch", { processingAction: "send_batch", group: "pending_dispatch", urgent: true, state: "긴급",
      target: { kind: "batch", id: id(1), salesSourceId: null, listingIdentity: null } }),
  },
  {
    name: "발송 기한을 넘기는 발주", row: afterDueRow, query: "강원", batchId: id(50), supplier: "강원예시식품",
    task: task("late-batch", { processingAction: "batch_confirmation", group: "shipping_deadline", taskKind: "dispatch_after_due", urgent: true, state: "긴급",
      target: { kind: "batch", id: id(50), salesSourceId: null, listingIdentity: null } }),
  },
  { name: "연결 필요", row: sale, query: "청송", task: connectionRequired },
];

for (const example of reopenCases) {
  for (const [mode, width] of [["다음 쪽이 있는 목록 다시 읽기", 1440], ["다음 쪽이 있는 목록 다시 읽기", 390], ["주소 새로고침", 390]] as const) {
    test(`${example.name} 재열림 · ${mode} (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      const fillers = mode === "주소 새로고침" ? [] : Array.from({ length: 50 }, (_, index) =>
        productRow(index + 100, `${example.query} 합성 상품 ${index + 1}`, "other", null));
      const live = await listApi(page, {
        items: [{ ...example.row, state: "자동해소됨" }, ...fillers], tasks: [{ ...example.task, state: "자동해소됨" }],
        unrelated: [0, 0], rowPageSize: 50,
      });
      await page.goto("/");
      const row = page.locator(".task-row").filter({ hasText: example.row.displayName });
      await row.click();
      await expect(page).toHaveURL(url => url.searchParams.get("task")?.startsWith("processing-task:") ?? false);
      const detail = page.locator(".home-product-detail");
      await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
      await expect(detail.getByRole("definition").first()).toHaveText(example.name);
      const summaryReads = live.asked.summary, snapshot = live.snapshot;
      Object.assign(live, { items: [example.row, ...fillers], tasks: [example.task] });
      if (mode === "주소 새로고침") {
        live.snapshot = "reopened";
        await page.reload();
      } else {
        const pagedRows = page.waitForResponse(response => {
          const query = new URL(response.url()).searchParams;
          return response.ok() && query.get("view") === "rows" && query.get("q") === example.query;
        });
        const box = page.locator("input[type=search]:visible");
        await box.fill(example.query);
        await box.press("Enter");
        expect(await (await pagedRows).json()).toMatchObject({ hasMore: true, nextCursor: "row-page:50" });
      }
      if (example.batchId) {
        await expect(page).toHaveURL(url => url.searchParams.get("batch") === example.batchId && !url.searchParams.has("task"));
        await expect(page.locator(".dispatch-summary [aria-current=true]")).toContainText(example.supplier!);
        await expect(row).toHaveAttribute("aria-current", "true");
      } else {
        await expect(detail.getByRole("heading", { level: 1 })).toHaveText(example.row.displayName);
        await expect(detail.getByText("판매처 상품이 내 상품과 연결되지 않아 발주할 수 없어요", { exact: true })).toBeVisible();
        await expect(row).toHaveAttribute("aria-current", "true");
        await expect(page).toHaveURL(url => url.pathname === "/" && url.searchParams.has("task"));
        await expect(detail.getByRole("link", { name: "상품 연결하기", exact: true })).toBeVisible();
      }
      await expect(page.getByText("이미 해소됐어요", { exact: true })).toHaveCount(0);
      if (mode !== "주소 새로고침") {
        expect(live.asked.summary).toBe(summaryReads);
        expect(live.asked.rows.some(params => params.get("q") === example.query && params.get("homeSnapshot") === snapshot)).toBe(true);
      }
      if (!example.batchId) {
        await detail.getByRole("link", { name: "상품 연결하기", exact: true }).click();
        await expect(page).toHaveURL(url => url.pathname === "/products/mapping" && !url.searchParams.has("task"));
      }
    });
  }
}

test("상품과 무관한 종료 줄은 키보드로 열고 목록의 이름을 상세에서 유지한다", async ({ page }) => {
  const closed = { ...orderDelay, state: "해결됨" } as const;
  const live = await listApi(page, { items: [soldOutRow], tasks: [closed, claimDelay], unrelated: [0, 2] });
  await page.route("**/v1/home/tasks?*scope=unrelated*", route => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { items: live.tasks, snapshot: query.get("homeSnapshot"), asOf: now, filter: "all", scope: "unrelated",
      category: null, coverage: "complete", nextCursor: null, hasMore: false, total: counted()(2) } });
  });
  await page.goto("/");
  const group = page.getByRole("button", { name: /상품과 무관한 할 일/ });
  await group.click();
  const name = "토스쇼핑 주문 수집 지연";
  const link = page.getByRole("link", { name: `${name} 해결됨` });
  await expect(link).toBeVisible();
  for (let step = 0; step < 40 && !await link.evaluate(el => document.activeElement === el); step++) await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  await expect(link).toHaveCSS("outline-style", "solid");
  await expect(link).toHaveCSS("outline-width", "2px");
  await expect(link.locator(".task-closed-badge")).toHaveText("해결됨");
  await expect(link.locator(".menu-icon-chevron-right")).toHaveCSS("width", "16px");
  await expect(page.locator(".unrelated-detail .menu-icon-chevron-right")).toHaveCount(1);
  const left = (label: string) => page.locator(".unrelated-detail strong").filter({ hasText: label }).evaluate(el => el.getBoundingClientRect().left);
  expect(await left(name)).toBe(await left("토스쇼핑 클레임 확인 지연"));
  const detail = page.locator(".home-product-detail");
  const read = (url: URL) => url.pathname === "/v1/home/tasks" && url.searchParams.has("taskSelection");
  const { promise: holdDetail, resolve: releaseDetail } = Promise.withResolvers<void>();
  await page.route(read, async route => { await holdDetail; await route.fallback(); }, { times: 1 });
  try {
    await page.keyboard.press("Enter");
    await expect(detail.getByText("할 일을 확인하고 있어요", { exact: true })).toBeVisible();
    await expect(group).toHaveAttribute("aria-current", "true");
  } finally {
    releaseDetail();
  }
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(group).toHaveAttribute("aria-current", "true");
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  await expect(detail.getByText("수집 지연을 확인해 주세요.", { exact: true })).toHaveCount(0);

  live.tasks = [orderDelay, claimDelay];
  live.snapshot = "unrelated-reopened";
  await page.reload();
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(detail.locator(".home-selection p")).toHaveText("상품과 무관한 할 일");
  await expect(group).toHaveAttribute("aria-current", "true");
  await expect(detail.getByText(/마지막으로 가져온 시각/)).toBeVisible();
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toHaveCount(0);
  await expect(detail.getByText("판매 옵션", { exact: true })).toHaveCount(0);
  await expect(detail.getByText("처리할 일", { exact: true })).toHaveCount(0);
  await group.click();
  await expect(page.locator(".unrelated-detail").getByText(name, { exact: true })).toBeVisible();
  await expect(detail).toHaveCount(0);
});

test("웹이 모르는 종류여도 종료 상태면 상세에 해소 안내를 표시한다", async ({ page }) => {
  const row = productRow(1, "영주 부사 사과 5kg", "other", null, { state: "해결됨" });
  await listApi(page, { items: [row], tasks: [{ ...trackingInput, taskKind: "ship_check", state: "해결됨" }], unrelated: [0, 0] });
  await page.goto(`/?product=${fixtureProductId(1)}&row=other`);
  const detail = page.locator(".home-product-detail");
  await expect(detail.getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  await expect(detail.locator(".task-actions")).toHaveCount(0);
});
