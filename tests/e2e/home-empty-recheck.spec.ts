import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { unknownCounts } from "./dispatch-fixture.ts";
import { quietApi, quietCounts, salesRows, sentBatches, type QuietScene } from "./empty-states-data.ts";
import { dashboard, problem } from "./fixtures.ts";
import { deadlineRow, soldOutRow } from "./task-list-data.ts";

/** 홈을 다시 읽거나 한 자리만 다시 읽는 동안과 그 뒤(T277-233). 예전 값을 지금 값처럼 보이지 않는지 본다. */
const surface = (page: Page) => page.locator(".work-surface");
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const right = (page: Page) => page.locator(".work-content");
const shops = (page: Page) => page.getByRole("region", { name: "판매처 상태", exact: true });
const sales = (page: Page) => page.getByRole("region", { name: "상품별 판매 현황", exact: true });
const cell = (page: Page, name: string) => page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true });
const title = (page: Page, name: string) => list(page).getByRole("heading", { level: 2, name, exact: true });
const again = (place: Locator) => place.getByRole("button", { name: /다시 확인하기$/ });
const pc = { width: 1440, height: 900 }, phone = { width: 390, height: 844 };
const failed: Partial<QuietScene> = { summary: "fail", sales: "fail", shops: "fail" };
/** 앞서 읽은 값. 새로 읽지 못했으면 하나도 남지 않아야 한다. */
const before = /연결됨|횡성 한우|87,600,000|할 일이 없어요|저절로 나가요|오늘 보낸 발주/;
const broken = { ...dashboard.connections[0]!, name: "토스쇼핑", state: "재인증필요" as const };
const partialSales = "상품을 다 확인하지 못했어요";
function gate() { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); return { wait, open }; }
/** 다음 요청부터 문을 열 때까지 답을 붙잡아 둔다. */
async function hold(page: Page, url: string) { const { wait, open } = gate(); await page.route(url, async route => { await wait; await route.fallback(); }); return open; }
const limited = (seconds: number) => (route: Route) => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: seconds } });
/** 판매처 상태와 판매 현황의 답을 모두 받았다. 읽는 중의 빈 줄에는 글자가 없어 toBeEmpty로는 가려지지 않는다. */
const answered = (page: Page) => expect(page.locator(".home-status-skeleton")).toHaveCount(0);
const press = async (button: Locator) => { await button.focus(); await button.page().keyboard.press("Enter"); };

test.describe("홈을 다시 읽으면 판매처 상태와 판매 현황도 함께 새로 읽는다", () => {
  const night = "2026-12-24T14:59:30Z", morning = "2026-12-24T15:00:20Z";
  async function open(page: Page) {
    await page.clock.install({ time: night });
    const quiet = await quietApi(page); await page.clock.setFixedTime(night); await page.goto("/");
    await expect(shops(page)).toContainText("연결됨"); await expect(sales(page).locator("tbody tr")).toHaveCount(50); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6);
    return { ...quiet, midnight: async () => { await page.clock.setFixedTime(morning); await page.clock.runFor(60_000); } };
  }
  test("자정을 넘겨 모두 읽지 못하면 어제의 값을 지우고, 다시 확인하면 새 값을 보인다", async ({ page }) => {
    const { scene, asked, midnight } = await open(page), counts = [asked.dashboard, asked.sales.length];
    Object.assign(scene, failed); await midnight();
    await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await answered(page); await expect(right(page)).toBeEmpty(); await expect(surface(page)).not.toContainText(before);
    expect(asked.dashboard).toBeGreaterThan(counts[0]!); expect(asked.sales.length).toBeGreaterThan(counts[1]!);
    Object.assign(scene, { sales: salesRows(3), shops: [broken] }); await again(list(page)).click();
    await expect(shops(page)).toContainText("연결 끊김"); await expect(sales(page).locator("tbody tr")).toHaveCount(3); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible();
  });
  test("자정 뒤 요약을 읽어도 두 값을 새로 읽고, 답이 오기 전에는 어제의 값을 보이지 않는다", async ({ page }) => {
    const { scene, asked, midnight } = await open(page), counts = [asked.dashboard, asked.sales.length];
    const release = await hold(page, "**/v1/dashboard?*"), releaseSales = await hold(page, "**/v1/home/product-sales?*"), releaseSent = await hold(page, "**/v1/home/dispatches?*");
    Object.assign(scene, { snapshot: "next-day", count: { ...quietCounts, date: "2026-12-25", sentTodayOrderCount: 9 }, sent: [{ ...sentBatches[2]!, deliveredAt: "2026-12-24T15:00:05Z" }], sales: salesRows(3), shops: [broken] }); await midnight();
    await expect(right(page).locator(".home-status-skeleton")).toBeVisible(); await expect.poll(() => asked.summary).toBe(2); await expect(list(page).locator(".all-clear-sent")).toHaveCount(0); await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(right(page)).toHaveText("판매처 상태와 상품별 판매 현황 확인 중");
    releaseSent(); await expect(list(page).locator(".dispatch-sent")).toHaveText(["이천예시상회오늘 00:00주문 9건"]); release(); releaseSales();
    await expect(shops(page)).toContainText("연결 끊김"); await expect(sales(page).locator("tbody tr")).toHaveCount(3);
    expect([asked.dashboard, asked.sales.length]).toEqual([counts[0]! + 1, counts[1]! + 1]);
  });
  for (const viewport of [pc, phone]) test(`보낸 발주 기록에서 다시 확인했는데 모두 읽지 못하면 앞의 값을 지운다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport); const { scene } = await quietApi(page, { dispatch: "fail" }); await page.goto("/");
    await expect(shops(page)).toContainText("연결됨"); await expect(sales(page)).toContainText("횡성 한우");
    Object.assign(scene, failed); await again(list(page).locator(".all-clear-sent")).click();
    await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await answered(page); await expect(surface(page)).not.toContainText(before); await expect(page.locator(".home-status")).toHaveCount(0);
    Object.assign(scene, { summary: "ok", dispatch: "ok", sales: salesRows(3), shops: [], snapshot: "next-snapshot" }); await again(list(page)).click();
    await expect(shops(page)).toContainText("연결된 판매처가 없어요"); await expect(sales(page)).toContainText("3개 상품");
  });
  test("다른 메뉴에 다녀오면 새로 읽고, 답이 오기 전에는 앞의 값을 보이지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page); await page.goto("/"); await expect(shops(page)).toContainText("연결됨");
    const menu = (name: RegExp) => page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name });
    await menu(/^설정/).click(); await expect(page).toHaveURL(/settings/); const release = await hold(page, "**/v1/dashboard?*"); scene.shops = [];
    await menu(/^홈/).click(); await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(right(page).locator(".home-status-skeleton")).toBeVisible(); await expect(surface(page)).not.toContainText("연결됨");
    release(); await expect(shops(page)).toContainText("연결된 판매처가 없어요");
  });
});

test.describe("확인하지 못한 뒤 다시 확인하는 동안", () => {
  for (const viewport of [pc, phone]) test(`새 답이 올 때까지 예전 0건이나 예전 줄을 되살리지 않는다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport); const { scene } = await quietApi(page, { dispatch: "fail" });
    const wait = async (old: RegExp) => {
      const { wait, open } = gate(); await page.route("**/v1/home/summary", async route => { await wait; await route.fallback(); }, { times: 1 });
      await again(list(page)).click(); await expect(title(page, "할 일을 확인하고 있어요")).toBeVisible();
      await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8); await expect(surface(page)).not.toContainText(old); open();
    };
    // 0건 → 확인 못 함
    await page.goto("/"); await expect(title(page, "지금 할 일이 없어요")).toBeVisible();
    scene.summary = "fail"; await again(list(page)).click(); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible();
    await wait(before); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible();
    // 보낸 기록도 한 번 읽지 못했으면 새로 읽을 때까지 앞의 기록을 되살리지 않는다.
    Object.assign(scene, { summary: "ok", dispatch: "ok", snapshot: "read" }); await wait(before); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6);
    // 줄이 있는 날 → 확인 못 함. 할 일 목록만 읽지 못한 때도 같다.
    for (const break_ of [() => { scene.summary = "fail"; }, () => { scene.status = 503; }, () => { scene.partial = true; scene.items = []; }]) {
      Object.assign(scene, { summary: "ok", status: undefined, partial: false, items: [soldOutRow, deadlineRow], unknownRow: true }); await page.reload(); await expect(list(page).locator(".task-row")).toHaveCount(2);
      scene.unknownRow = false; break_(); await again(list(page)).click(); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await expect(list(page).locator(".task-row")).toHaveCount(0);
      await wait(new RegExp(soldOutRow.displayName)); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible();
    }
  });
  test("마지막 확인이 성공했으면 다시 읽는 동안 줄을 그대로 둔다", async ({ page }) => {
    const { scene } = await quietApi(page, { items: [soldOutRow, deadlineRow], unknownRow: true }); await page.goto("/"); await expect(list(page).locator(".task-row")).toHaveCount(2);
    const open = await hold(page, "**/v1/home/summary"); scene.unknownRow = false; await again(list(page)).click();
    await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "true"); await expect(list(page).locator(".task-row")).toHaveCount(2); await expect(title(page, "할 일을 확인하고 있어요")).toHaveCount(0);
    open(); await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "false"); await expect(list(page).locator(".task-row")).toHaveCount(2);
  });
});

test("보낼 발주를 모르는 날 검색한 결과가 없으면 확인한 할 일에 없다고만 한다", async ({ page }) => {
  await quietApi(page, { count: unknownCounts, sent: [], auto: [] }); await page.goto("/");
  await expect(title(page, "할 일을 다 확인하지 못했어요")).toBeVisible();
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true }); await search.fill("수박"); await search.press("Enter");
  await expect(list(page).locator(".search-empty-title")).toHaveText("확인한 할 일에는 “수박”에 맞는 상품이 없어요"); await expect(surface(page)).not.toContainText("전체 할 일에 없어요");
  await expect(title(page, "할 일을 다 확인하지 못했어요")).toBeVisible();
});

test("파는 판매처가 없다고 확인된 상품은 정보 없음과 나누어 적는다(R431)", async ({ page }) => {
  const [first, second, ...rest] = salesRows(8); await quietApi(page, { sales: [{ ...first!, salesChannels: [] }, { ...second!, salesChannels: null }, ...rest] }); await page.goto("/");
  await expect(sales(page).locator("tbody tr").nth(0)).toHaveText("횡성 한우 국거리 300g2없음3,222,000원3"); await expect(sales(page).locator("tbody tr").nth(1)).toHaveText("제주 은갈치 손질 4토막2정보 없음3,162,000원0");
  // 열 이름이 없는 휴대폰과 좁은 칸
  for (const viewport of [phone, { width: 1024, height: 800 }]) {
    await page.setViewportSize(viewport); await expect(sales(page)).toHaveAttribute("data-shape", "list");
    await expect(sales(page).locator("li").nth(0)).toHaveText("횡성 한우 국거리 300g파는 판매처 없음 · 옵션 2 · 취소·반품 33,222,000원"); await expect(sales(page).locator("li").nth(1)).toHaveText("제주 은갈치 손질 4토막파는 판매처 정보 없음 · 옵션 2 · 취소·반품 03,162,000원");
  }
});

test.describe("상품을 일부만 읽음(R431)", () => {
  const next = "**/v1/home/product-sales?*cursor=*", rows = (page: Page) => sales(page).locator("tbody tr, li"), line = (page: Page) => sales(page).locator(".sales-partial");
  const fail = (route: Route) => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
  for (const day of ["0건", "확인 못 함"] as const) test(`읽은 상품은 그대로 두고 그 아래에 말하며, 누르면 나머지만 이어서 읽는다(${day})`, async ({ page }) => {
    const { asked } = await quietApi(page, { salesSize: 20, summary: day === "0건" ? "ok" : "fail" }); await page.route("**/v1/home/product-sales?*cursor=40*", fail); await page.goto("/");
    await expect(line(page)).toHaveText(`${partialSales} · 다시 확인하기`); await expect(rows(page)).toHaveCount(40);
    // 서버가 준 전체 금액은 그대로이고, 다 더하지 못한 옵션 수는 적지 않는다.
    await expect(sales(page).locator("tfoot tr")).toHaveText("합계 · 50개정보 없음87,600,000원3");
    const table = (await sales(page).locator(".sales-scroll").boundingBox())!; expect((await line(page).boundingBox())!.y).toBeGreaterThanOrEqual(table.y + table.height);
    const counts = [asked.summary, asked.dashboard]; asked.sales.length = 0;
    // 읽는 동안에도 상품과 초점이 그대로다.
    const { wait, open } = gate(); await page.unroute("**/v1/home/product-sales?*cursor=40*"); await page.route(next, async route => { await wait; await route.fallback(); }, { times: 1 });
    await press(again(line(page))); await expect.poll(() => asked.sales.length).toBe(0); await expect(again(line(page))).toBeFocused(); await expect(again(line(page))).toHaveAttribute("aria-disabled", "true"); await expect(rows(page)).toHaveCount(40);
    open(); await expect(rows(page)).toHaveCount(50); await expect(line(page)).toHaveCount(0); await expect(sales(page).locator("tfoot td").first()).toHaveText("100");
    expect(asked.sales.map(params => params.get("cursor"))).toEqual(["40"]); expect([asked.summary, asked.dashboard]).toEqual(counts);
    await expect(page.locator(".home-status-side").filter({ has: sales(page) })).toBeFocused();
  });

  for (const [name, salesPart, shown] of [["만료되면", "expired", 20], ["같은 cursor가 되풀이되면", "loop", 40]] as const) test(`${name} 저절로 되풀이하지 않고, 누르면 보이던 상품을 둔 채 처음부터 다시 읽는다`, async ({ page }) => {
    const { scene, asked } = await quietApi(page, { salesSize: 20, salesPart });
    await page.goto("/");
    await expect(line(page)).toHaveText(`${partialSales} · 다시 확인하기`); await expect(rows(page)).toHaveCount(shown); await page.waitForLoadState("networkidle");
    expect(asked.sales.map(params => params.get("cursor"))).toEqual([null, "20"]);
    scene.salesPart = undefined; const { wait, open } = gate(); await page.route(next, async route => { await wait; await route.fallback(); }, { times: 1 });
    const counts = [asked.summary, asked.dashboard]; await press(again(line(page)));
    await expect.poll(() => asked.sales.map(params => params.get("cursor"))).toEqual([null, "20", null]); await expect(rows(page)).toHaveCount(shown); await expect(again(line(page))).toBeFocused();
    open(); await expect(rows(page)).toHaveCount(50); await expect(line(page)).toHaveCount(0); expect(asked.sales.slice(2).map(params => params.get("cursor"))).toEqual([null, "20", "40"]); expect([asked.summary, asked.dashboard]).toEqual(counts);
  });

  test("보이던 상품을 두는 것은 이 버튼으로 읽을 때뿐이고 홈 전체를 다시 읽으면 지운다", async ({ page }) => {
    const { scene, asked } = await quietApi(page, { salesSize: 20, salesPart: "expired", summary: "fail" }); await page.goto("/"); await expect(rows(page)).toHaveCount(20); await expect(line(page)).toBeVisible();
    // 처음부터 다시 읽지도 못하면 읽었던 상품과 이 줄이 남는다.
    scene.sales = "fail"; await press(again(line(page))); await expect(again(line(page))).toBeEnabled(); await expect(line(page)).toBeVisible(); await expect(rows(page)).toHaveCount(20); await expect(again(line(page))).toBeFocused();
    const read = asked.sales.length; await again(list(page)).click();
    // 새로 읽은 판매처 상태가 보이면 두 값의 답을 모두 받은 것이다.
    await expect.poll(() => asked.sales.length).toBe(read + 1); await expect(shops(page)).toBeVisible(); await expect(sales(page)).toHaveCount(0); await expect(surface(page)).not.toContainText("횡성 한우");
  });

  test("휴대폰에서 여섯 개만 보이는 동안에는 숨기고 펼치면 보이며, 읽은 상품이 여섯 개보다 적으면 바로 보인다", async ({ page }) => {
    await page.setViewportSize(phone); const { scene } = await quietApi(page, { salesSize: 20, salesPart: "fail" }); await page.goto("/");
    const more = sales(page).getByRole("button", { name: /나머지 44개/ }); await expect(more).toBeVisible(); await page.waitForLoadState("networkidle"); await expect(line(page)).toHaveCount(0);
    await more.click(); await expect(rows(page)).toHaveCount(20); await expect(line(page)).toBeVisible(); await sales(page).getByRole("button", { name: "접기", exact: true }).click(); await expect(line(page)).toHaveCount(0);
    scene.salesSize = 4; await page.reload(); await expect(rows(page)).toHaveCount(4); await expect(line(page)).toBeVisible();
    // 더 펼칠 상품이 없으면 펼치는 버튼도 없다.
    await expect(sales(page).getByRole("button")).toHaveText(["다시 확인하기"]);
    await expect(sales(page).locator(".sales-total")).toContainText("옵션 정보 없음 · 취소·반품 387,600,000원");
  });
});

test("보낸 발주 기록의 cursor가 되풀이되면 읽기를 멈추고 다 확인하지 못했다고 한다", async ({ page }) => {
  await quietApi(page, { dispatch: "loop" }); const asked: (string | null)[] = [];
  page.on("request", request => { if (request.url().includes("/home/dispatches?")) asked.push(new URL(request.url()).searchParams.get("cursor")); });
  await page.goto("/"); const record = list(page).locator(".all-clear-sent");
  await expect(record).toContainText("발주를 다 확인하지 못했어요"); await expect(record.locator(".dispatch-sent")).toHaveCount(5); await expect(record.getByRole("heading")).toHaveText("오늘 보낸 발주");
  await page.waitForLoadState("networkidle"); expect(asked).toEqual([null, "rest"]);
});

test("가운데의 다시 확인하기를 키보드로 눌러도 초점이 목록에 남는다", async ({ page }) => {
  const { scene } = await quietApi(page, { dispatch: "fail" }); await page.goto("/"); const area = list(page).locator(".task-results");
  // 0건의 발주 기록. 첫 답이 화면에 나온 뒤에 장면을 바꾼다. 먼저 바꾸면 느린 때에는 처음부터 다 읽혀 누를 버튼이 없다.
  const record = again(list(page).locator(".all-clear-sent")); await expect(record).toBeVisible();
  Object.assign(scene, { dispatch: "ok", snapshot: "read" }); await press(record); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6); await expect(area).toBeFocused();
  // 하나도 확인하지 못함. 다시 실패해도 같다.
  scene.summary = "fail"; await page.reload(); await press(again(list(page))); await expect(area).toBeFocused(); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await expect(area).toBeFocused();
  await page.keyboard.press("Tab"); await expect(again(list(page))).toBeFocused();
  scene.summary = "ok"; await page.keyboard.press("Enter"); await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(area).toBeFocused();
  // 일부만 확인함
  Object.assign(scene, { items: [soldOutRow], unknownRow: true }); await page.reload(); await expect(title(page, "할 일을 다 확인하지 못했어요")).toBeVisible(); scene.unknownRow = false; await press(again(list(page))); await expect(again(list(page))).toHaveCount(0); await expect(area).toBeFocused();
});

test("기다리라는 시간의 숫자는 읽어 주는 영역 밖에서 센다", async ({ page }) => {
  await quietApi(page, { salesSize: 20 }); const live = surface(page).locator("[role=status], [role=alert]"), counting = surface(page).getByRole("button", { name: /다시 확인하기$/ }).filter({ hasText: /초 뒤 다시 확인$/ });
  const outside = async (count: number) => {
    await expect(counting).toHaveCount(count); expect((await live.allTextContents()).filter(text => /\d초/.test(text))).toEqual([]);
    for (const button of await counting.all()) await expect(button).toBeDisabled();
  };
  await page.route("**/v1/dashboard?*", limited(60)); await page.route("**/v1/home/product-sales?*cursor=*", limited(60)); await page.route("**/v1/home/dispatches?*", limited(60));
  await page.goto("/"); await expect(list(page)).toContainText("발주를 다 확인하지 못했어요"); await outside(3);
  await page.route("**/v1/home/summary", limited(60)); await page.reload(); await expect(title(page, "할 일을 확인하지 못했어요")).toBeVisible(); await outside(2);
  await page.goto("/?homeFilter=today_dispatch"); await expect(page.locator(".dispatch-unchecked")).toBeVisible(); await outside(2);
});

test("0건인 날 칸을 옮겨도 다시 요청하지 않고, 기다리라는 시간도 처음부터 다시 세지 않는다", async ({ page }) => {
  const { asked } = await quietApi(page, { salesSize: 20 }); let limits = 0;
  await page.route("**/v1/dashboard?*", route => { limits++; return limited(60)(route); }); await page.goto("/");
  await expect(sales(page).locator("tbody tr")).toHaveCount(50); await expect(shops(page).getByRole("button")).toHaveText(/초 뒤 다시 확인/);
  const read = asked.sales.length, left = async () => Number.parseInt((await shops(page).getByRole("button").textContent())!), start = await left(), from = Date.now();
  for (const name of ["먼저 확인할 일", "보낼 발주", "남은 할 일", "전체 할 일"]) { await cell(page, name).click(); await expect(cell(page, name)).toHaveAttribute("aria-pressed", "true"); if (name === "보낼 발주") await expect(page.locator(".home-status")).toHaveCount(0); else await expect(sales(page).locator("tbody tr")).toHaveCount(50); }
  await page.waitForTimeout(3000); await page.waitForLoadState("networkidle"); expect(limits).toBe(1); expect(asked.sales).toHaveLength(read);
  const passed = Math.floor((Date.now() - from) / 1000); expect(passed).toBeGreaterThanOrEqual(3);
  await cell(page, "남은 할 일").click(); await expect(shops(page).getByRole("button")).toBeVisible(); expect(start - await left()).toBeGreaterThanOrEqual(passed - 1);
});
