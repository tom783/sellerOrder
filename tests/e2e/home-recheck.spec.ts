import { expect, test, type Locator, type Page, type Request, type Route } from "@playwright/test";
import { dispatchApi, unknownCounts } from "./dispatch-fixture.ts";
import { quietApi, type QuietScene } from "./empty-states-data.ts";
import { problem } from "./fixtures.ts";
import { listen } from "./spoken.ts";
import { claimCheckExchange, claimRead, orderRead, pausedInventory, stockCheck } from "./task-check-data.ts";
import { lowStock } from "./task-detail-data.ts";
import { bothSoldOut, collecting, collectionNotice, emptyInventory } from "./task-followup-data.ts";
import { cancelUndelivered, claimMessage, exchangeChecked, kindApi, orderDelay, returnChecked, soldOutTask, type KindScene } from "./task-kind-data.ts";
import { deadlineRow, listApi, soldOutRow, tasks } from "./task-list-data.ts";

/** "다시 확인하기"의 이름, 기다리는 동안, 또 실패했을 때(T277-275, R470). */
const detail = (page: Page) => page.locator(".home-product-detail");
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const right = (page: Page) => page.locator(".work-content");
const dispatches = (page: Page) => page.getByRole("region", { name: "상품 목록", exact: true });
const again = (place: Page | Locator, what: string) => place.getByRole("button", { name: `${what} 다시 확인하기`, exact: true });
const names = (page: Page) => page.getByRole("button").filter({ hasText: /다시 확인/ }).evaluateAll(buttons => buttons.filter(button => (button as HTMLElement).checkVisibility()).map(button => button.getAttribute("aria-label")));
const press = async (button: Locator) => { await button.focus(); await button.page().keyboard.press("Enter"); };
const down = (route: Route) => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
const limited = (seconds: number) => (route: Route) => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: seconds } });
const still = "아직 확인하지 못했어요", home = "/?product=product-1", rowsUrl = /\/v1\/home\/tasks\?.*view=rows/, tasksUrl = /\/v1\/home\/tasks\?(?!.*view=rows)/;
const stockUrl = "**/v1/sales-options/*/inventory", claimUrl = "**/v1/claims/*", orderUrl = "**/v1/orders/*", messageUrl = "**/v1/claims/*/manual-message";
/** 문을 열 때까지 답을 붙잡는다. */
async function hold(page: Page, url: string | RegExp) { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); await page.route(url, async route => { await wait; await route.fallback(); }); return open; }

/** 상세가 따로 읽는 값과 그것을 읽지 못했을 때의 자리. label은 값이 돌아오면 바뀌는 줄이다. */
const places: { place: string; task: object; what: string; url: string; label: string; scene: Partial<KindScene>; value: string; folded?: true }[] = [
  { place: "클레임 확인", task: claimCheckExchange, what: "주문의 판매처 상태", url: orderUrl, label: "판매처 상태", scene: { claim: claimRead, order: orderRead("COMPLETED_EXCHANGE") }, value: "교환 완료 · 오늘 13:50에 확인" },
  { place: "접힌 상자 안의 회수 안내", task: collectionNotice, what: "회수 송장", url: claimUrl, label: "회수 송장", scene: { claim: collecting }, value: "예시택배 123456789057", folded: true },
  { place: "반품", task: returnChecked, what: "반품 까닭", url: claimUrl, label: "반품 까닭", scene: { claim: { reason: "크기가 달라요" } }, value: "크기가 달라요" },
  { place: "교환", task: exchangeChecked, what: "교환 까닭", url: claimUrl, label: "교환 까닭", scene: { claim: { reason: "색이 달라요" } }, value: "색이 달라요" },
  { place: "전하기", task: cancelUndelivered, what: "연락처와 보낼 문구", url: messageUrl, label: "연락처", scene: { message: { ...claimMessage, supplierContact: "010-0000-0000" } }, value: "010-0000-0000" },
  { place: "재고 확인", task: stockCheck, what: "재고", url: stockUrl, label: "끄기 전 재고", scene: { inventory: pausedInventory(38) }, value: "38개" },
  { place: "함께 품절", task: bothSoldOut, what: "재고", url: stockUrl, label: "지금 재고", scene: { inventory: emptyInventory }, value: "0개" },
];

test.describe("할 일은 확인했는데 따로 읽는 값만 읽지 못함", () => {
  for (const { place, task, what, url, label, scene, value, folded } of places) test(`${place}: ${what}만 다시 확인하고 값이 돌아오면 초점은 그 할 일에 남는다`, async ({ page }) => {
    // 접힌 상자로 보이는 것은 한 상품에 할 일이 둘 이상일 때다.
    await kindApi(page, { tasks: folded ? [soldOutTask, task] : [task], ...scene }); await page.route(url, down); await page.goto(home);
    const box = folded ? detail(page).locator(".task-fold-body") : detail(page).locator(".task-single");
    if (folded) { await detail(page).locator(".task-fold button[aria-expanded=false]").click(); await expect(box).toContainText("회수를 안내해 주세요"); }
    const row = box.locator(".task-rows > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd"), button = again(box, what);
    await expect(row).toHaveText("확인 못 함"); await expect(button).toHaveCount(1); await expect(button).toHaveText("다시 확인하기"); expect(await names(page)).toEqual([`${what} 다시 확인하기`]);
    const asked: string[] = []; page.on("request", request => { if (request.url().includes("/v1/")) asked.push(new URL(request.url()).pathname); });
    await page.unroute(url, down); await press(button);
    await expect(row).toHaveText(value); await expect(button).toHaveCount(0); await expect(box).toBeFocused();
    // 읽지 못한 값만 다시 읽는다.
    expect(asked).toHaveLength(1);
  });

  test("또 실패하면 버튼과 초점이 그대로이고 그것을 한 번만 알린다", async ({ page }) => {
    const spoken = await listen(page); await kindApi(page, { tasks: [stockCheck], inventory: pausedInventory(38) }); await page.route(stockUrl, down); await page.goto(home);
    const button = again(detail(page), "재고"); await expect(button).toBeVisible();
    // 누를 때마다 한 번씩이고, 읽는 동안에는 앞의 말이 남아 있지 않다.
    for (let round = 0; round < 2; round++) {
      await spoken.forget(); const open = await hold(page, stockUrl); await press(button); await expect(button).toHaveAttribute("aria-disabled", "true"); await expect(detail(page).getByText(still)).toHaveCount(0);
      open(); await expect(button).not.toHaveAttribute("aria-disabled", "true"); await expect.poll(spoken.all).toEqual([still]); await expect(button).toBeFocused();
    }
    await expect(page.getByText(still)).toHaveClass("sr-only");
  });
});

test("서버가 기다리라고 한 동안에도 초점과 이름이 그대로이고, 다시 눌러도 요청이 나가지 않는다", async ({ page }) => {
  const spoken = await listen(page); await kindApi(page, { tasks: [stockCheck], inventory: pausedInventory(38) }); await page.route(stockUrl, down); await page.goto(home);
  const button = again(detail(page), "재고"); await expect(button).toBeVisible();
  await page.unroute(stockUrl, down); let asked = 0; const wait = (route: Route) => { asked++; return limited(3)(route); }; await page.route(stockUrl, wait);
  await spoken.forget(); await press(button); await expect(button).toHaveText(/^\d초 뒤 다시 확인$/); await expect(button).toBeFocused(); await expect(button).toHaveAttribute("aria-disabled", "true"); await expect(button).not.toHaveAttribute("disabled");
  await page.keyboard.press("Enter"); await page.keyboard.press("Space"); await button.click({ force: true });
  await expect(button).toHaveText("다시 확인하기"); expect(asked).toBe(1); await expect(button).toBeFocused(); await expect(button).toHaveAccessibleName("재고 다시 확인하기");
  // 줄어드는 초는 읽지 않고, 언제 다시 누를 수 있는지 한 번만 말한다.
  expect(await spoken.all()).toEqual([`${still}. 3초 뒤에 다시 확인할 수 있어요`]);
  await page.unroute(stockUrl, wait); await page.keyboard.press("Enter"); await expect(button).toHaveCount(0); await expect(detail(page).locator(".task-single")).toBeFocused();
});

test.describe("한 화면에 다시 확인하기가 여럿이면 무엇을 다시 읽는지 이름으로 가린다", () => {
  test("할 일이 0건인 날", async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true, dispatch: "fail", shops: "fail", salesSize: 20, salesPart: "fail" }); await page.goto("/");
    await expect(page.locator(".sales-partial")).toBeVisible(); await expect(page.locator(".status-unread")).toHaveCount(1); await expect(page.locator(".all-clear-recheck")).toBeVisible();
    expect(await names(page)).toEqual(["할 일 목록", "오늘 보낸 발주", "판매처 상태", "상품별 판매 현황"].map(what => `${what} 다시 확인하기`));
    // 보이는 글은 모두 같다.
    await expect(page.getByRole("button", { name: /다시 확인하기$/ })).toHaveText(Array<string>(4).fill("다시 확인하기"));
    Object.assign(scene, { sales: "fail" } satisfies Partial<QuietScene>); await page.reload(); await expect(page.locator(".status-unread")).toHaveCount(2);
    expect(await names(page)).toEqual(["할 일 목록", "오늘 보낸 발주", "판매처 상태", "상품별 판매 현황"].map(what => `${what} 다시 확인하기`));
  });
  test("상세를 열어 둔 날", async ({ page }) => {
    const live = await kindApi(page, { tasks: [lowStock], partialList: true, coverage: "partial" }); await page.goto(home);
    await expect(detail(page).locator(".task-recheck")).toBeVisible(); await expect(list(page).locator(".task-list-recheck")).toBeVisible(); expect(await names(page)).toEqual(["할 일 목록 다시 확인하기", "열어 둔 할 일 다시 확인하기"]);
    Object.assign(live, { coverage: "complete", inventory: null }); await page.reload();
    await expect(detail(page).locator(".read-recheck")).toBeVisible(); await expect(list(page).locator(".task-list-recheck")).toBeVisible(); expect(await names(page)).toEqual(["할 일 목록 다시 확인하기", "재고 다시 확인하기"]);
  });
  test("보낼 발주를 일부만 확인한 날", async ({ page }) => {
    await dispatchApi(page, { check: "failed", counts: unknownCounts }); await page.goto("/?homeFilter=today_dispatch");
    // 목록과 발주 요약은 같은 것을 다시 읽는다.
    await expect(page.locator(".dispatch-partial")).toHaveCount(2); expect(await names(page)).toEqual(["보낼 발주 다시 확인하기", "보낼 발주 다시 확인하기"]);
  });
});

test.describe("눌렀는데 또 실패하면 그 자리에서 한 번만 알린다", () => {
  /** 누른 뒤 나간 읽기의 답이 모두 온 다음에 들린 말을 돌려준다. 답을 받고 이어서 나가는 읽기도 기다린다. */
  const after = async (page: Page, spoken: Awaited<ReturnType<typeof listen>>, button: Locator) => {
    const waiting = new Set<unknown>(); let last = Date.now();
    const settled = () => expect.poll(() => waiting.size === 0 && Date.now() - last > 250, { intervals: [50] }).toBe(true);
    const sent = (request: Request) => { if (request.url().includes("/v1/")) { waiting.add(request); last = Date.now(); } }, done = (request: Request) => { waiting.delete(request); last = Date.now(); };
    page.on("request", sent); page.on("requestfinished", done); page.on("requestfailed", done);
    await expect(button).toBeVisible(); await settled(); await spoken.forget();
    const answered = page.waitForResponse(/\/v1\//); await press(button); await answered; await settled(); await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    page.off("request", sent); page.off("requestfinished", done); page.off("requestfailed", done);
    return spoken.failures();
  };
  const warning = "발주가 나갔는지도 지금은 알 수 없어요. 두 번 나가지 않게 다시 확인한 뒤 보내 주세요";

  test("할 일 목록: 글이 그대로 남는 최근 값이 아닌 0건은 따로 알리고, 글이 새로 나타나는 자리는 그 글만 읽는다", async ({ page }) => {
    const spoken = await listen(page), { scene } = await quietApi(page, { stale: true }); await page.goto("/");
    for (const snapshot of ["again", "and-again"]) { scene.snapshot = snapshot; expect(await after(page, spoken, again(list(page), "할 일 목록"))).toEqual([still]); await expect(again(list(page), "할 일 목록")).toBeFocused(); }
    scene.summary = "fail"; await page.reload(); expect(await after(page, spoken, again(list(page), "할 일 목록"))).toEqual([`할 일을 확인하지 못했어요${warning}`]);
    Object.assign(scene, { summary: "ok", stale: false, items: [soldOutRow, deadlineRow], partial: true }); await page.reload(); expect(await after(page, spoken, again(list(page), "할 일 목록"))).toEqual(["할 일을 다 확인하지 못했어요"]);
    Object.assign(scene, { partial: false, unknownRow: true }); await page.reload(); expect(await after(page, spoken, again(list(page), "할 일 목록"))).toEqual([still]);
  });

  test("오늘 보낸 발주, 판매처 상태, 상품별 판매 현황", async ({ page }) => {
    const spoken = await listen(page); await quietApi(page, { dispatch: "fail", shops: "fail", salesSize: 20, salesPart: "fail" }); await page.goto("/");
    expect(await after(page, spoken, again(page, "판매처 상태"))).toEqual(["판매처 상태를 확인하지 못했어요"]);
    // 상품을 일부만 읽은 자리는 글과 상품이 그대로 남는다.
    expect(await after(page, spoken, again(page, "상품별 판매 현황"))).toEqual([still]); await expect(again(page, "상품별 판매 현황")).toBeFocused();
    await page.route("**/v1/home/product-sales?*", down); await page.reload(); expect(await after(page, spoken, again(page, "상품별 판매 현황"))).toEqual(["판매 현황을 확인하지 못했어요"]);
    // 이 버튼은 홈 전체를 다시 읽는다. 다른 자리는 읽은 날이다.
    await page.unroute("**/v1/home/product-sales?*", down); const { scene } = await quietApi(page, { dispatch: "fail" }); await page.goto("/"); await expect(again(page, "오늘 보낸 발주")).toBeVisible(); scene.snapshot = "next";
    expect(await after(page, spoken, again(page, "오늘 보낸 발주"))).toEqual(["발주를 다 확인하지 못했어요"]);
  });

  for (const slow of ["목록", "상세"] as const) test(`열어 둔 할 일: 목록이 같은 실패를 알리면 상세는 보이기만 한다(${slow}의 답이 늦음)`, async ({ page }) => {
    const spoken = await listen(page), live = await kindApi(page, { tasks: [lowStock], partialList: true }), button = again(detail(page), "열어 둔 할 일"); await page.goto(home);
    await expect(detail(page).locator(".task-single")).toBeVisible();
    // 늦은 쪽은 먼저 온 쪽의 답이 화면에 나온 뒤에 온다.
    await page.route(slow === "목록" ? rowsUrl : tasksUrl, async route => { await new Promise(resolve => setTimeout(resolve, 400)); await route.fallback(); });
    // 목록은 읽었고 상세만 읽지 못함.
    Object.assign(live, { failed: true, snapshot: "first" }); await again(list(page), "할 일 목록").click(); await expect(button).toBeVisible(); Object.assign(live, { partialList: false, snapshot: "second" });
    expect(await after(page, spoken, button)).toEqual([still]); await expect(button).toBeFocused();
    // 목록도 읽지 못함.
    await page.route(rowsUrl, async route => { if (slow === "목록") await new Promise(resolve => setTimeout(resolve, 400)); await down(route); }); live.snapshot = "third";
    expect(await after(page, spoken, button)).toEqual([expect.stringMatching(/^할 일을 확인하지 못했어요/)]); await expect(button).toBeFocused();
    // 홈 요약부터 읽지 못함.
    await page.route("**/v1/home/summary", down); expect(await after(page, spoken, button)).toEqual([`할 일을 확인하지 못했어요${warning}`]);
  });

  test("열어 둔 할 일: 다 읽지 못한 채 그대로이거나 한 번도 읽지 못했을 때도 한 번이다", async ({ page }) => {
    const spoken = await listen(page), live = await kindApi(page, { tasks: [lowStock], coverage: "partial" }), button = again(detail(page), "열어 둔 할 일"); await page.goto(home);
    expect(await after(page, spoken, button)).toEqual([still]);
    live.failed = true; await page.reload(); await expect(detail(page).locator(".task-recheck p")).toHaveText("할 일을 확인하지 못했어요"); expect(await after(page, spoken, button)).toEqual(["할 일을 확인하지 못했어요"]);
    await page.route("**/v1/home/summary", down); await page.reload(); expect(await after(page, spoken, button)).toEqual([`할 일을 확인하지 못했어요${warning}`]);
    // 확인되면 앞의 실패를 다시 읽지 않는다.
    await page.unroute("**/v1/home/summary", down); Object.assign(live, { failed: false, coverage: "complete" }); expect(await after(page, spoken, button)).toEqual([]); await expect(button).toHaveCount(0);
  });

  test("보낼 발주: 목록과 발주 요약이 같은 글을 보여도 한 번이다", async ({ page }) => {
    const spoken = await listen(page), scene = await dispatchApi(page, { check: "failed", counts: unknownCounts }); await page.goto("/?homeFilter=today_dispatch");
    const summary = page.getByRole("region", { name: "발주 요약", exact: true });
    for (const [index, place] of [dispatches(page), summary].entries()) { await expect(page.locator(".dispatch-partial")).toHaveCount(2); scene.snapshot = `next-${index}`; expect(await after(page, spoken, again(place, "보낼 발주"))).toEqual(["발주를 다 확인하지 못했어요"]); }
    scene.home = "fail"; await page.reload(); expect(await after(page, spoken, again(dispatches(page), "보낼 발주"))).toEqual([`보낼 발주를 확인하지 못했어요${warning}`]);
  });

  test("보낼 발주: 한쪽만 읽지 못했을 때도 그 자리의 글이 한 번 읽힌다", async ({ page }) => {
    const spoken = await listen(page), scene = await dispatchApi(page, { check: "complete" }), button = again(page.getByRole("region", { name: "발주 요약", exact: true }), "보낼 발주");
    // 새로 읽은 기준이 또 만료돼 멈춘 발주 요약.
    const gone = (route: Route) => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }); await page.route("**/v1/home/dispatches?*", gone); await page.goto("/?homeFilter=today_dispatch");
    expect(await after(page, spoken, button)).toEqual(["보낼 발주 확인 못 함"]);
    // 가운데 상품 목록을 읽지 못해 같은 글이 없는 날.
    await page.unroute("**/v1/home/dispatches?*", gone); Object.assign(scene, { check: "failed", counts: unknownCounts, list: "fail" }); await page.reload();
    expect(await after(page, spoken, button)).toEqual(["발주를 다 확인하지 못했어요"]);
  });

  test("상품과 무관한 할 일: 목록과 같은 글을 보여도 한 번이다", async ({ page }) => {
    const spoken = await listen(page); await quietApi(page, { items: [], unrelated: [0, 1], unknownRow: true }); await page.goto("/");
    await list(page).getByRole("button", { name: /^상품과 무관한 할 일 1건/ }).click(); await expect(right(page).getByRole("heading", { level: 2 })).toHaveText("상품과 무관한 할 일 1건");
    expect(await after(page, spoken, again(list(page), "할 일 목록"))).toEqual([still]);
    const live = await kindApi(page, { tasks: [lowStock], partialList: true, unrelated: [orderDelay], unrelatedCoverage: "partial", unrelatedCheck: "failed" }); await page.goto("/"); await list(page).getByRole("button", { name: /^상품과 무관한 할 일/ }).click(); await expect(right(page).locator(".unrelated-detail li")).toHaveCount(1);
    for (const [index, place] of [right(page), list(page)].entries()) { live.snapshot = `next-${index}`; expect(await after(page, spoken, again(place, "할 일 목록"))).toEqual(["할 일을 다 확인하지 못했어요"]); }
  });
});

test("할 일을 다 확인하지 못했다는 제목은 오른쪽 판매처 상태 제목과 같은 높이에 있다", async ({ page }) => {
  await quietApi(page, { stale: true }); await page.goto("/");
  const left = list(page).getByRole("heading", { level: 2, name: "할 일을 다 확인하지 못했어요", exact: true }), side = page.getByRole("heading", { level: 2, name: "판매처 상태", exact: true });
  await expect(left).toBeVisible(); await expect(side).toBeVisible();
  const middle = async (target: Locator) => { const box = (await target.boundingBox())!; return box.y + box.height / 2; };
  for (const width of [1440, 1024]) { await page.setViewportSize({ width, height: 900 }); expect(Math.abs(await middle(left) - await middle(side)), `${width}`).toBeLessThanOrEqual(0.5); }
  // 아래에 줄이 있으면 확정 화면의 자리 그대로다.
  await page.setViewportSize({ width: 1440, height: 900 }); await listApi(page, { items: [soldOutRow], tasks: [tasks.soldOut(8)], partial: true }); await page.goto("/"); await expect(list(page).locator(".task-row")).toHaveCount(1);
  const area = (await list(page).locator(".task-results").boundingBox())!; expect((await left.boundingBox())!.y - area.y).toBe(20);
});
