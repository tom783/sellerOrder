import { expect, test, type Locator, type Page } from "@playwright/test";
import { automatic, future, unknownCounts } from "./dispatch-fixture.ts";
import { quietApi, quietCounts, salesRows, sentBatches } from "./empty-states-data.ts";
import { allRows, deadlineRow, lowStockRow, soldOutRow } from "./task-list-data.ts";
import { kst } from "./task-detail-data.ts";
import { timeMissing, timeMissingRow } from "./task-kind-data.ts";
import { fixtureProductId, problem } from "./fixtures.ts";

const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
/** 메뉴와 요약 띠를 뺀 화면 전체. 없다는 말이 다른 자리에 남지 않았는지는 여기서 본다. */
const surface = (page: Page) => page.locator(".work-surface");
const right = (page: Page) => page.locator(".work-content");
const shops = (page: Page) => page.getByRole("region", { name: "판매처 상태", exact: true });
const sales = (page: Page) => page.getByRole("region", { name: "상품별 판매 현황", exact: true });
const cell = (page: Page, name: string) => page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true });
const title = (page: Page, name: string) => list(page).getByRole("heading", { level: 2, name, exact: true });
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;
/** 보낼 발주 칸의 가운데 목록을 읽었고 보낼 것이 없다. */
const noDispatch = (page: Page) => page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("heading", { name: "보낼 발주가 없어요", exact: true });
const phone = { width: 390, height: 844 };
/** 없다거나 다 끝났다고 읽히는 말. */
const nothing = /(할 일이|발주가) 없어요|없습니다|정상 자동 처리|저절로 나가요|(?<!\d)0건|(?<!\d)0장/;
const unknownDispatch = "발주가 나갔는지도 지금은 알 수 없어요. 두 번 나가지 않게 다시 확인한 뒤 보내 주세요";

test.describe("할 일 0건", () => {
  test("할 일이 없다는 말, 저절로 나갈 발주, 오늘 보낸 발주 여섯 줄, 정상 상품 안내를 차례로 보인다", async ({ page }) => {
    await quietApi(page); await page.goto("/");
    await expect(title(page, "지금 할 일이 없어요")).toBeVisible();
    await expect(list(page).locator(".all-clear-automatic p")).toHaveText(["발주서 2장(주문 8건)은 오늘 16:00에 저절로 나가요"]);
    await expect(list(page).getByRole("heading", { level: 3 })).toHaveText("오늘 보낸 발주 · 주문 80건");
    // 최근에 보낸 순, 같은 시각이면 주문이 많은 순이다.
    await expect(list(page).locator(".dispatch-sent")).toHaveText(["이천예시상회오늘 10:00주문 9건", "강원예시식품오늘 09:00주문 17건", "해남예시농산오늘 09:00주문 13건", "제주예시농원오늘 09:00주문 12건", "경북예시과수오늘 09:00주문 11건", "동해예시수산오늘 09:00주문 10건"]);
    await expect(list(page)).toContainText("외 발주서 2장");
    await expect(list(page).locator(".task-normal")).toHaveText("50개 상품 정상 자동 처리 중 · 상품 메뉴로 가기");
    await expect(list(page).getByRole("link", { name: "상품 메뉴로 가기", exact: true })).toHaveAttribute("href", "/products");
    // 내용이 짧아도 안내는 칸 맨 아래에 있다(654:1412).
    await page.setViewportSize({ width: 1440, height: 1100 });
    const normal = await box(page, ".task-normal"), area = await box(page, ".work-list");
    expect(Math.abs(normal.y + normal.height - area.y - area.height)).toBeLessThanOrEqual(1);
    await expect(page.getByText("응답 기준")).toHaveCount(0);
  });

  test("나가는 시각이 다르면 시각마다 적고, 시각을 다 모르면 시각 없이 적으며, 보내는 방법을 모르는 발주가 있으면 나간다고 하지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { auto: [{ ...automatic[0]!, scheduledAt: kst(24, "18:00") }, automatic[1]!] }); await page.goto("/");
    const lines = list(page).locator(".all-clear-automatic p");
    await expect(lines).toHaveText(["발주서 1장(주문 3건)은 오늘 16:00에 저절로 나가요", "발주서 1장(주문 5건)은 오늘 18:00에 저절로 나가요"]);
    scene.auto = [automatic[0]!]; await page.reload();
    await expect(lines).toHaveText(["발주서 2장(주문 8건)은 저절로 나가요"]);
    scene.auto = automatic; scene.count = { ...quietCounts, unknownRouteBatchCount: 1 }; await page.reload();
    await expect(list(page).locator(".dispatch-sent")).toHaveCount(6); await expect(list(page)).not.toContainText("저절로 나가요");
  });

  test("Object.groupBy 없이도 저절로 나갈 발주를 시각별로 합해 이른 순서로 보인다", async ({ page }) => {
    await page.addInitScript(() => { Reflect.deleteProperty(Object, "groupBy"); });
    await quietApi(page, {
      auto: [{ ...automatic[0]!, id: "late-automatic", scheduledAt: kst(24, "18:00") }, ...automatic],
      count: { ...quietCounts, automaticBatchCount: 3, automaticOrderCount: 13 },
    });
    await page.goto("/");
    await expect(list(page).locator(".all-clear-automatic p")).toHaveText([
      "발주서 2장(주문 8건)은 오늘 16:00에 저절로 나가요",
      "발주서 1장(주문 5건)은 오늘 18:00에 저절로 나가요",
    ]);
  });

  test("보낸 발주가 없으면 기록을, 정상 상품 수를 모르거나 0이면 안내를 통째로 숨긴다", async ({ page }) => {
    await quietApi(page, { sent: [], auto: [], automatic: 0, count: { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0, sentTodayOrderCount: 0 } }); await page.goto("/");
    await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(sales(page)).toBeVisible();
    await expect(list(page).locator(".task-results")).toHaveText("지금 할 일이 없어요");
  });

  test("보낸 기록을 하나도 못 읽으면 이름과 한 줄만, 일부만 읽으면 읽은 줄까지 보이고 전체 수는 다 읽은 뒤에만 적는다", async ({ page }) => {
    const { scene } = await quietApi(page, { dispatch: "fail" }); await page.goto("/");
    const record = list(page).locator(".all-clear-sent"), again = record.getByRole("button", { name: /다시 확인하기$/ });
    await expect(record).toHaveText("오늘 보낸 발주발주를 다 확인하지 못했어요다시 확인하기"); await expect(list(page)).toContainText("발주서 2장(주문 8건)은 저절로 나가요");
    scene.dispatch = "part"; scene.snapshot = "part-snapshot"; await again.click();
    await expect(record.locator(".dispatch-sent")).toHaveText(["이천예시상회오늘 10:00주문 9건", "경북예시과수오늘 09:00주문 11건", "동해예시수산오늘 09:00주문 10건"]);
    await expect(record.getByRole("heading")).toHaveText("오늘 보낸 발주"); await expect(record).toContainText("발주를 다 확인하지 못했어요"); await expect(record).not.toContainText("외 발주서");
    scene.dispatch = "ok"; scene.snapshot = "next-snapshot"; await again.click();
    await expect(record.locator(".dispatch-sent")).toHaveCount(6); await expect(record.getByRole("heading")).toHaveText("오늘 보낸 발주 · 주문 80건"); await expect(record).toContainText("외 발주서 2장"); await expect(record).not.toContainText("다 확인하지 못했어요");
  });

  test("먼저·남은 칸을 골라도 0건 화면과 판매 현황은 그대로이고 정상 상품 안내만 전체에서 보인다", async ({ page }) => {
    await quietApi(page); await page.goto("/");
    for (const name of ["먼저 확인할 일", "남은 할 일"]) {
      await cell(page, name).click(); await expect(title(page, "지금 할 일이 없어요")).toBeVisible();
      await expect(sales(page)).toBeVisible(); await expect(list(page).locator(".task-normal")).toHaveCount(0);
    }
  });
});

test("저절로 연 마지막 할 일이 없어져 0건이 되면 그 상세 대신 판매처 상태와 판매 현황을 보인다", async ({ page }) => {
  const { scene } = await quietApi(page, { items: [timeMissingRow], tasks: [timeMissing], unknownRow: true }); await page.goto("/");
  await expect(page.locator(".home-product-detail .task-reason")).toHaveText("발주 시각이 없어 주문 17건이 기다려요"); await expect(page.locator(".home-status")).toHaveCount(0);
  Object.assign(scene, { items: [], tasks: [], unknownRow: false, snapshot: "snapshot-done" }); await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(shops(page)).toBeVisible(); await expect(sales(page)).toBeVisible(); await expect(page.locator(".home-product-detail")).toHaveCount(0);
});

test("고른 칸만 0건이면 그 칸이 비었다는 말만 하고 오른쪽을 판매 현황으로 채우지 않는다", async ({ page }) => {
  const { scene } = await quietApi(page, { items: [lowStockRow] });
  for (const viewport of [{ width: 1440, height: 900 }, phone]) {
    await page.setViewportSize(viewport); scene.items = [lowStockRow]; await page.goto("/?homeFilter=urgent");
    await expect(list(page).locator(".task-results")).toHaveText("먼저 확인할 일이 없어요"); await expect(right(page)).toBeEmpty();
    scene.items = [deadlineRow]; await page.goto("/?homeFilter=remaining_todos");
    await expect(list(page).locator(".task-results")).toHaveText("남은 할 일이 없어요"); await expect(right(page)).toBeEmpty();
  }
});

test("할 일이 있는 날에는 어느 폭과 칸에서도 판매처 상태와 판매 현황을 보이지도 읽지도 않는다", async ({ page }) => {
  const { asked } = await quietApi(page, { items: allRows, unrelated: [1, 1] });
  await page.goto("/");
  for (const name of ["전체 할 일", "먼저 확인할 일", "남은 할 일"]) {
    await cell(page, name).click(); await expect(cell(page, name)).toHaveAttribute("aria-pressed", "true");
    for (const width of [1440, 960, 959, 390]) {
      await page.setViewportSize({ width, height: 844 }); await expect(list(page).locator(".task-row").first()).toBeVisible();
      await expect(page.locator(".connection-status, .home-sales, .home-status-skeleton"), `${width} ${name}`).toHaveCount(0);
    }
  }
  await page.waitForLoadState("networkidle");
  expect(asked.sales).toHaveLength(0);
});

test.describe("확인 중과 확인 못 함", () => {
  test("확인 중에는 가운데와 오른쪽에 빈 줄만 두고 할 일이 없다고 하지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { partial: true, check: "checking" }); await page.goto("/");
    await expect(title(page, "할 일을 확인하고 있어요")).toBeVisible();
    await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8); await expect(right(page).locator(".home-status-skeleton > div")).toHaveCount(4);
    await expect(right(page)).toHaveText(""); await expect(surface(page)).not.toContainText(nothing);
    await page.setViewportSize(phone); await expect(page.locator(".work-area")).toBeHidden();
    // 확인이 끝나 0건이면 그때 말한다.
    scene.partial = false; scene.check = "complete"; await page.reload(); await expect(title(page, "지금 할 일이 없어요")).toBeVisible();
  });

  for (const viewport of [{ width: 1440, height: 900 }, phone]) test(`하나도 확인하지 못하면 앞의 할 일을 지우고 이번에 읽은 판매처 상태와 판매 현황만 보인다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { scene } = await quietApi(page, { items: [soldOutRow] }); await page.goto("/"); await expect(list(page).locator(".task-row")).toHaveCount(1);
    for (const break_ of [() => { scene.summary = "fail"; }, () => { scene.summary = "ok"; scene.status = 503; }, () => { scene.status = undefined; scene.partial = true; scene.items = []; }]) {
      break_(); await page.reload(); const alert = list(page).getByRole("alert");
      await expect(alert.getByRole("heading", { level: 2 })).toHaveText("할 일을 확인하지 못했어요");
      await expect(list(page).locator(".task-row, .dispatch-sent, .task-skeleton")).toHaveCount(0); await expect(surface(page)).not.toContainText(nothing);
      await expect(shops(page)).toContainText("토스쇼핑연결됨마지막 수집 오늘 14:15");
      // 서버의 순서는 할 일이 있는 상품이 앞이라 이때는 "많은 순"이라고 적지 않는다.
      await expect(sales(page).locator("header p")).toHaveText(viewport.width > 960 ? "50개 상품" : "최근 30일 판매 금액 · 50개 상품");
    }
    // 보낼 발주를 이번에 확인했으면 나갔는지 모른다고 하지 않는다.
    await expect(list(page)).not.toContainText("발주가 나갔는지도"); scene.partial = false; scene.summary = "fail"; await page.reload();
    await expect(list(page).getByRole("alert").locator("p")).toHaveText(unknownDispatch);
    scene.summary = "ok"; await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(sales(page).locator("header p")).toContainText("판매 금액 많은 순 · 50개 상품");
  });

  test("판매처와 판매 현황도 읽지 못했으면 카드 하나로 두고, 다시 확인하면 함께 돌아온다", async ({ page, context }) => {
    const { scene } = await quietApi(page, { summary: "offline", sales: "fail", shops: "fail" }); await page.goto("/");
    await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await expect(page.locator(".home-status-skeleton")).toHaveCount(0); await expect(right(page)).toBeEmpty();
    await expect(page.locator(".work-list")).toHaveCSS("border-right-color", "rgba(0, 0, 0, 0)");
    await context.setOffline(true); await expect(title(page, "인터넷에 연결되지 않아 할 일을 확인하지 못했어요")).toBeVisible();
    await context.setOffline(false); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible();
    Object.assign(scene, { summary: "ok", sales: salesRows(), shops: [] });
    const again = list(page).getByRole("button", { name: /다시 확인하기$/ }); await again.focus(); await page.keyboard.press("Enter");
    await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(sales(page)).toBeVisible(); await expect(shops(page)).toContainText("연결된 판매처가 없어요");
  });

  test("0건인 날 읽지 못한 쪽은 이름과 한 줄로 말하고 다시 확인하면 그쪽만 다시 읽는다", async ({ page }) => {
    const { scene, asked } = await quietApi(page, { sales: "fail", shops: "fail" }); await page.goto("/");
    await expect(shops(page)).toHaveText("판매처 상태판매처 상태를 확인하지 못했어요다시 확인하기"); await expect(sales(page)).toHaveText("상품별 판매 현황판매 현황을 확인하지 못했어요다시 확인하기");
    const again = (side: Locator) => side.getByRole("button", { name: /다시 확인하기$/ }), counts = () => [asked.summary, asked.dashboard, asked.sales.length];
    const [summary, dashboard, rows] = counts(); let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    scene.sales = salesRows(); await page.route("**/v1/home/product-sales?*", async route => { await gate; await route.fallback(); }, { times: 1 });
    // 읽는 동안 다른 쪽은 그대로이고, 키보드로 누른 자리를 잃지 않는다.
    await again(sales(page)).focus(); await page.keyboard.press("Enter");
    await expect(sales(page).locator(".home-status-skeleton")).toBeVisible(); await expect(again(shops(page))).toBeVisible();
    release(); await expect(sales(page).locator("tbody tr")).toHaveCount(50); expect(counts()).toEqual([summary, dashboard, rows! + 1]);
    await page.keyboard.press("Tab"); await expect(sales(page).locator(".sales-scroll")).toBeFocused();
    await again(shops(page)).click(); await expect.poll(counts).toEqual([summary, dashboard! + 1, rows! + 1]); await expect(again(shops(page))).toBeVisible();
    scene.shops = []; await again(shops(page)).click(); await expect(shops(page)).toHaveText("판매처 상태연결된 판매처가 없어요"); expect(counts()).toEqual([summary, dashboard! + 2, rows! + 1]);
    await expect(sales(page).locator("tbody tr")).toHaveCount(50);
    // 상품도 없으면 판매처를 연결하라고 한다.
    scene.sales = []; await page.reload(); await expect(sales(page).getByRole("status")).toHaveText("판매처를 연결하면 상품이 들어와요");
  });

  test("할 일이나 보낼 발주를 확인하지 못한 날에는 읽지 못한 쪽을 숨긴다", async ({ page }) => {
    const { scene } = await quietApi(page, { summary: "fail", sales: "fail" }); await page.goto("/");
    await expect(shops(page)).toBeVisible(); await expect(right(page)).not.toContainText("확인하지 못했어요");
    Object.assign(scene, { summary: "ok", count: unknownCounts, sent: [], auto: [], sales: salesRows(), shops: "fail" }); await page.goto("/?homeFilter=today_dispatch");
    await expect(sales(page)).toBeVisible(); await expect(right(page)).not.toContainText("확인하지 못했어요");
  });

  test("고른 칸에 확인한 줄이 없으면 없다고도 하나도 확인하지 못했다고도 하지 않는다", async ({ page }) => {
    await quietApi(page, { items: [lowStockRow], partial: true }); await page.goto("/?homeFilter=urgent");
    await expect(title(page, "할 일을 다 확인하지 못했어요")).toBeVisible(); await expect(list(page)).toContainText("오늘 14:20에 확인");
    await expect(surface(page)).not.toContainText(nothing); await expect(right(page)).toBeEmpty();
    // 상세가 아래에 쌓이는 폭에서는 고른 칸의 목록도 같은 말을 한다.
    for (const width of [768, 390]) { await page.setViewportSize({ width, height: 844 }); await expect(right(page)).toContainText("먼저 확인할 일 확인하지 못함"); await expect(surface(page)).not.toContainText(nothing); }
  });
});

test("할 일을 읽었어도 보낼 발주를 확인하지 못해 그 칸을 고르면 PC 오른쪽에 이번에 읽은 판매처 상태와 판매 현황을 보인다", async ({ page }) => {
  const { scene } = await quietApi(page, { count: unknownCounts, sent: [], auto: [] });
  await page.goto("/?homeFilter=today_dispatch");
  await expect(page.locator(".metric-unknown")).toHaveCount(1); await expect(page.locator(".metric-value")).toHaveText(["0", "0", "0"]);
  await expect(page.locator(".dispatch-unchecked")).toContainText("보낼 발주를 확인하지 못했어요");
  await expect(shops(page)).toBeVisible(); await expect(sales(page).locator("header p")).toHaveText("50개 상품");
  // 발주를 모르면 어느 폭의 어느 칸에서도 할 일이 없다고 하지 않는다. 쌓는 폭에서는 고른 칸의 목록이 아래에 하나 더 있다.
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const name of ["전체 할 일", "먼저 확인할 일", "남은 할 일"]) {
      await cell(page, name).click(); await expect(title(page, "할 일을 다 확인하지 못했어요")).toBeVisible(); await expect(list(page).getByRole("button", { name: /다시 확인하기$/ })).toBeVisible();
      if (width < 960 && name !== "전체 할 일") await expect(right(page).getByRole("heading", { level: 2 })).toHaveText(`${name} 확인하지 못함`);
      await expect(surface(page)).not.toContainText(nothing); await expect(page.locator(".home-status")).toHaveCount(0);
    }
    await cell(page, "보낼 발주").click(); await expect(page.locator(".dispatch-unchecked")).toBeVisible(); await expect(surface(page)).not.toContainText(nothing); await expect(page.locator(".home-status")).toHaveCount(width < 960 ? 0 : 1);
  }
  await expect(page.locator(".metric-grid")).not.toContainText("지금 할 일 없음");
  // 이미 열어 둔 발주 요약을 다시 확인하지 못한 때는 그 요약을 남긴다(782:7323).
  await page.setViewportSize({ width: 1440, height: 900 }); Object.assign(scene, { count: quietCounts, sent: sentBatches, auto: automatic, snapshot: "read" }); await page.goto("/?homeFilter=today_dispatch");
  const summary = page.getByRole("region", { name: "발주 요약", exact: true }); await expect(summary.getByRole("heading", { level: 2 })).toHaveText("보낼 발주를 모두 보냈어요"); await expect(noDispatch(page)).toBeVisible();
  Object.assign(scene, { count: unknownCounts, sent: [], auto: [], snapshot: "unread" });
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }), { times: 1 });
  for (const name of ["남은 할 일", "보낼 발주"]) { await cell(page, name).click(); await expect(cell(page, name)).toHaveAttribute("aria-pressed", "true"); }
  await expect(summary.getByRole("alert")).toContainText("에 확인한 내용이에요");
  await expect(page.locator(".home-status")).toHaveCount(0); await expect(summary).toBeVisible();
});

test.describe("상품별 판매 현황", () => {
  test("표를 스크롤하면 몸통 행이 고정 머리글을 덮지 않는다", async ({ page }) => {
    await quietApi(page, { summary: "fail", sales: salesRows(12) });
    await page.goto("/");
    const table = sales(page).getByRole("table"), headers = table.getByRole("columnheader");
    await expect(table.locator("tbody tr")).toHaveCount(12);
    await expect(headers).toHaveCount(5);

    const scroll = sales(page).getByRole("group", { name: "상품별 판매 현황 스크롤" });
    await scroll.hover();
    await page.mouse.wheel(0, 150);
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeGreaterThan(0);

    // 머리글 아래로 지나가는 행이 있어도 각 열에서 가장 앞에 닿는 것은 머리글이어야 한다.
    const painted = await headers.evaluateAll(cells => cells.map(cell => {
      const box = cell.getBoundingClientRect();
      const layers = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return { headerOnTop: layers[0] === cell, bodyBehind: layers.some(layer => layer.closest("tbody") !== null) };
    }));
    expect(painted).toEqual(Array.from({ length: 5 }, () => ({ headerOnTop: true, bodyBehind: true })));
  });

  test("표에서 Tab과 Shift+Tab으로 이동할 때 초점이 간 상품 행이 고정된 줄에 가려지지 않는다", async ({ page }) => {
    const products = salesRows(12).map(row => ({ ...row, salesOptionCount: null }));
    await quietApi(page, { summary: "fail", sales: products });
    await page.goto("/");
    const scroll = sales(page).getByRole("group", { name: "상품별 판매 현황 스크롤" });
    const links = scroll.getByRole("link");
    await expect(links).toHaveCount(products.length);
    await page.evaluate(() => document.fonts.ready);
    await scroll.focus();
    const hidden = [];
    for (const [key, indices] of [
      ["Tab", products.map((_, index) => index)],
      ["Shift+Tab", products.map((_, index) => index).reverse()],
    ] as const) {
      if (key === "Shift+Tab") await page.keyboard.press("Tab");
      for (const index of indices) {
        await page.keyboard.press(key);
        const link = links.nth(index);
        await expect(link).toBeFocused();
        const covered = await link.evaluate(element => {
          const { top, bottom } = element.closest("tr")!.getBoundingClientRect();
          const table = element.closest("table")!;
          const head = table.tHead!.rows[0]!.cells[0]!.getBoundingClientRect();
          const foot = table.tFoot!.rows[0]!.cells[0]!.getBoundingClientRect();
          return top < head.bottom ? "머리글" : bottom > foot.top ? "합계" : null;
        });
        if (covered) hidden.push(`${key}: ${products[index]!.productName} (${covered})`);
      }
    }
    expect(hidden).toEqual([]);
    const padding = await scroll.evaluate(element => {
      const table = element.querySelector("table")!;
      const style = getComputedStyle(element);
      return {
        start: [parseFloat(style.scrollPaddingBlockStart), table.tHead!.getBoundingClientRect().height],
        end: [parseFloat(style.scrollPaddingBlockEnd), table.tFoot!.getBoundingClientRect().height],
      };
    });
    expect(padding.start[0]).toBe(padding.start[1]);
    expect(padding.end[0]).toBe(padding.end[1]);
    expect(padding.end[1]).toBeGreaterThan(padding.start[1]!);
  });

  test("다섯 열과 맨 아래 합계를 보이고 목록만 안에서 넘기며 줄을 누르면 그 상품이 열린다", async ({ page }) => {
    const { asked } = await quietApi(page); await page.goto("/?from=2026-12-01T15%3A00%3A00Z&to=2026-12-02T15%3A00%3A00Z");
    await expect(sales(page).getByRole("columnheader")).toHaveText(["상품", "판매 옵션 수", "파는 판매처", "최근 30일 판매 금액", "취소·반품 건수"]);
    await expect(sales(page).locator("tbody tr")).toHaveCount(50); await expect(sales(page).locator("tbody tr").first()).toHaveText("횡성 한우 국거리 300g2토스쇼핑3,222,000원3");
    await expect(sales(page).locator("tfoot tr")).toHaveText("합계 · 50개10087,600,000원3");
    // 주소의 기간은 다른 화면의 것이다. "최근 30일" 열에 섞지 않는다.
    expect(Object.fromEntries(asked.sales[0]!)).toEqual({ sort: "work_priority", limit: "100" });
    const scroll = sales(page).getByRole("group"), foot = sales(page).locator("tfoot"), head = sales(page).locator("thead th").first();
    const before = [await foot.locator("td").first().boundingBox(), await head.boundingBox()];
    await scroll.focus(); await page.keyboard.press("End");
    await expect(sales(page).locator("tbody tr").last()).toBeInViewport(); expect([await foot.locator("td").first().boundingBox(), await head.boundingBox()]).toEqual(before);
    expect(await page.locator(".work-area").evaluate(element => element.scrollHeight - element.clientHeight)).toBe(0);
    await page.keyboard.press("Home"); await page.keyboard.press("Tab");
    const first = sales(page).getByRole("link").first(); await expect(first).toBeFocused();
    expect(await first.evaluate(element => getComputedStyle(element, "::after").outlineStyle)).toBe("solid");
    await page.keyboard.press("Enter"); await expect(page).toHaveURL(url => url.searchParams.get("product") === fixtureProductId(1)); await expect(sales(page)).toHaveCount(0);
    await page.goBack(); await expect(sales(page)).toBeVisible();
    // 이름 밖을 눌러도 같다.
    const last = (await sales(page).locator("tbody tr").nth(1).locator("td").last().boundingBox())!; await page.mouse.click(last.x + last.width / 2, last.y + last.height / 2); await expect(page).toHaveURL(url => url.searchParams.get("product") === fixtureProductId(2));
  });

  test("옵션 수의 합계는 모든 쪽을 읽고 모든 상품의 값을 알 때만 더하고, 모르는 값은 0으로 적지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { salesSize: 20 }); await page.goto("/");
    const total = sales(page).locator("tfoot td").first();
    await expect(sales(page).locator("tbody tr")).toHaveCount(50); await expect(total).toHaveText("100");
    // 뒤쪽을 읽지 못하면 읽은 만큼 더한 값을 합계로 적지 않는다.
    await page.route("**/v1/home/product-sales?*cursor=40*", route => route.fulfill({ status: 503, json: {} })); await page.reload();
    await expect(sales(page).locator(".sales-partial")).toBeVisible(); await expect(sales(page).locator("tbody tr")).toHaveCount(40); await expect(total).toHaveText("정보 없음");
    await page.unroute("**/v1/home/product-sales?*cursor=40*");
    const [first, second, third, ...rest] = salesRows(); const bare = { ...second!, salesOptionCount: undefined, salesChannels: undefined };
    scene.sales = [{ ...first!, salesOptionCount: null, salesChannels: null }, bare, { ...third!, coverage: "uncollected", revenue: null, salesChannels: [] }, ...rest]; await page.reload();
    await expect(sales(page).locator("tbody tr")).toHaveCount(50); await expect(total).toHaveText("정보 없음");
    await expect(sales(page).locator("tbody tr").nth(0)).toHaveText("횡성 한우 국거리 300g정보 없음정보 없음3,222,000원3");
    await expect(sales(page).locator("tbody tr").nth(1)).toHaveText("제주 은갈치 손질 4토막정보 없음정보 없음3,162,000원0");
    await expect(sales(page).locator("tbody tr").nth(2)).toHaveText("강릉 초당두부 500g 4팩2없음정보 없음정보 없음");
  });

  test("휴대폰은 여섯 개와 합계를 먼저 보이고 나머지를 그 자리에서 펴고 접는다", async ({ page }) => {
    await page.setViewportSize(phone); await quietApi(page); await page.goto("/");
    await expect(sales(page).locator("li")).toHaveCount(6); await expect(sales(page).locator("li").first()).toHaveText("횡성 한우 국거리 300g토스쇼핑 · 옵션 2 · 취소·반품 33,222,000원");
    await expect(sales(page).locator("header p")).toHaveText("최근 30일 판매 금액 많은 순 · 50개 상품");
    await expect(sales(page).locator(".sales-total")).toHaveText("합계 · 50개옵션 100 · 취소·반품 387,600,000원");
    const more = sales(page).getByRole("button"); await expect(more).toHaveText("나머지 44개 상품 보기"); await more.focus(); await page.keyboard.press("Enter");
    await expect(sales(page).locator("li")).toHaveCount(50); await expect(more).toHaveText("접기"); await expect(more).toBeFocused();
    await page.keyboard.press("Enter"); await expect(sales(page).locator("li")).toHaveCount(6);
    // 표로 보이는 쌓는 폭에서는 합계가 표의 끝에 있고 열 이름을 덮지 않는다.
    await page.setViewportSize({ width: 768, height: 700 }); await expect(sales(page).locator("tbody a")).toHaveCount(6); await page.evaluate(() => scrollTo(0, 0));
    const [last, foot, amount] = await Promise.all(["tbody a >> nth=5", "tfoot tr", "tfoot td:nth-child(4)"].map(part => sales(page).locator(part).boundingBox()));
    expect(foot!.y).toBeGreaterThan(last!.y + last!.height); expect(amount!.height).toBeLessThanOrEqual(52);
  });

  test("판매처의 상태를 판매자의 말로 적고 끊긴 판매처와 모은 적 없는 판매처를 나눈다", async ({ page }) => {
    const { scene } = await quietApi(page), shop = (scene.shops as Exclude<typeof scene.shops, "fail">)[0]!;
    const shopOf = (name: string, state: typeof shop.state, patch: Partial<typeof shop> = {}) => ({ ...shop, id: name, name, state, ...patch });
    scene.shops = [shop, shopOf("둘", "확인중", { lastSuccessAt: null }), shopOf("셋", "만료임박", { credentialExpiresAt: "2026-12-27T15:00:00Z" }), shopOf("넷", "재인증필요"), shopOf("다섯", "재인증필요", { lastSuccessAt: null }), shopOf("여섯", "연결실패"), shopOf("일곱", "해제됨"), shopOf("여덟", "미연결")]; await page.goto("/");
    await expect(shops(page).getByRole("listitem")).toHaveText(["토스쇼핑연결됨마지막 수집 오늘 14:15", "둘연결 확인 중아직 한 번도 가져오지 못했어요", "셋12월 28일(월)에 끊겨요마지막 수집 오늘 14:15",
      "넷연결 끊김마지막 수집 오늘 14:15 · 수집이 멈췄어요", "다섯연결 끊김아직 한 번도 가져오지 못했어요", "여섯연결하지 못함마지막 수집 오늘 14:15"]);
    const [ok, wait, soon, ...rest] = await shops(page).locator(".connection-state").evaluateAll(elements => elements.map(element => getComputedStyle(element).color));
    expect(new Set([ok, wait, soon]).size).toBe(3); expect(rest).toEqual([soon, soon, soon]);
    scene.shops = [shopOf("일곱", "해제됨")]; await page.reload(); await expect(shops(page)).toHaveText("판매처 상태연결된 판매처가 없어요");
  });
});

test.describe("켜 둔 채 자정을 넘김", () => {
  const night = "2026-12-24T14:59:30Z", after = (minute: number) => `2026-12-24T15:0${minute}:20Z`, tomorrow = { ...quietCounts, date: "2026-12-25", sentTodayOrderCount: 0 };
  const summary = (page: Page) => page.getByRole("region", { name: "발주 요약", exact: true });
  async function open(page: Page) {
    await page.clock.install({ time: night });
    const { scene, asked } = await quietApi(page, { sent: sentBatches, auto: future }); scene.count = { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0 };
    await page.clock.setFixedTime(night); await page.goto("/?homeFilter=today_dispatch");
    await expect(summary(page).locator(".dispatch-group").first()).toContainText("내일 이후"); await expect(summary(page).locator(".dispatch-when").first()).toContainText("12월 25일(금) 09:00"); await expect(noDispatch(page)).toBeVisible();
    return { scene, asked, /** 그 시각이 되고 1분 시계가 한 번 돈다. */ pass: async (at: string) => { await page.clock.setFixedTime(at); await page.clock.runFor(60_000); } };
  }
  test("날이 바뀌면 홈을 한 번 새로 읽어 묶음을 새 날짜로 나눈다", async ({ page }) => {
    const { scene, asked, pass } = await open(page), before = asked.summary;
    await pass(night); expect(asked.summary).toBe(before);
    Object.assign(scene, { snapshot: "next-day", count: tomorrow, sent: [], auto: [{ ...future[0]!, group: "automatic", daysOverdue: 0 }] });
    scene.count = { ...tomorrow, automaticBatchCount: 1, automaticOrderCount: 4 };
    await pass(after(0)); await expect.poll(() => asked.summary).toBe(before + 1);
    await expect(summary(page)).toContainText("저절로 나갈 발주"); await expect(summary(page)).not.toContainText("내일 이후");
    for (const minute of [1, 2, 3]) await pass(after(minute));
    expect(asked.summary).toBe(before + 1);
  });
  test("새로 읽지 못했거나 서버가 아직 어제여도 내일 이후 묶음에 오늘이라고 적지 않고 끝없이 읽지 않는다", async ({ page }) => {
    const { scene, asked, pass } = await open(page), before = asked.summary;
    for (let minute = 0; minute < 6; minute++) {
      // 앞의 답을 받기 전에 시계가 또 돌면 그 분은 건너뛴다. 이번 답이 화면에 나온 뒤에 넘긴다.
      await pass(after(minute)); await expect.poll(() => asked.summary).toBe(before + Math.min(minute + 1, 3)); await expect(page.locator(".metric-grid")).toHaveAttribute("aria-busy", "false");
    }
    expect(asked.summary).toBe(before + 3);
    await expect(summary(page).locator(".dispatch-group").first()).toContainText("내일 이후"); await expect(summary(page).locator(".dispatch-when").first()).toContainText("12월 25일(금) 09:00");
    scene.summary = "fail"; await pass("2026-12-25T15:00:20Z"); await expect(summary(page).getByRole("alert")).toContainText("에 확인한 내용이에요");
    await expect(summary(page).locator(".dispatch-when").first()).toContainText("12월 25일(금) 09:00"); await expect(summary(page).locator(".dispatch-group").first()).not.toContainText("오늘 09:00");
  });
});

test("여섯 폭 모두 긴 이름과 큰 수에도 가로로 넘치지 않는다", async ({ page }) => {
  const long = "아주긴이름이한줄에다들어가지않는농업회사법인".repeat(2), { scene } = await quietApi(page);
  scene.sales = salesRows().map(row => ({ ...row, productName: long, salesOptionCount: 1234, salesChannels: ["토스쇼핑", "인스타그램", long].map((name, index) => ({ salesSourceId: `${index}`, name })), revenue: { ...row.revenue!, unknownAmountCount: 12345, salesAmount: { currency: "KRW", amount: 9_876_543_210 }, cancelCount: 12345 } }));
  scene.sent = sentBatches.map(row => ({ ...row, supplierName: long, includedOrderCount: 12345 })); const shop = (scene.shops as Exclude<typeof scene.shops, "fail">)[0]!;
  // 판매처 줄에서 가장 긴 글은 날이 바뀐 뒤의 멈춘 수집과 두 자리 날짜다.
  scene.shops = [long, "토스쇼핑"].flatMap((name, index) => [{ ...shop, id: `stopped-${index}`, name, state: "재인증필요" as const, lastSuccessAt: "2026-12-22T14:15:00Z" }, { ...shop, id: `soon-${index}`, name, state: "만료임박" as const, credentialExpiresAt: "2026-12-29T15:00:00Z", lastSuccessAt: null }]);
  const overflow = () => page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".work-surface, .work-list, .work-area, .task-results, .all-clear, .home-status, .home-sales, .sales-scroll, .home-sales :is(th, td, li > a), .connection-status li, .sales-total, .task-normal")].filter(element => element.scrollWidth > element.clientWidth + 1).map(element => `${element.tagName}.${element.className}`));
  const fits = async () => { for (const width of [1440, 1024, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 }); await expect(sales(page)).toHaveAttribute("data-shape", width === 1440 || width === 768 ? "table" : "list");
    expect(await overflow(), `${width}`).toEqual([]);
  } };
  await page.goto("/"); await expect(sales(page)).toBeVisible(); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6); await fits();
  scene.summary = "fail"; await page.reload(); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await expect(sales(page)).toBeVisible(); await fits();
});
