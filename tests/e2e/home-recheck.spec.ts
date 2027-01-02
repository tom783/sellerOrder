import { expect, test, type Locator, type Page, type Request, type Route } from "@playwright/test";
import { automatic, dispatchApi, unknownCounts } from "./dispatch-fixture.ts";
import { quietApi, quietCounts, sentBatches, type QuietScene } from "./empty-states-data.ts";
import { fixtureProductId, problem } from "./fixtures.ts";
import { listen } from "./spoken.ts";
import { claimCheckExchange, claimRead, minusInventory, orderRead, pausedInventory, stockCheck, stockDiscrepancy } from "./task-check-data.ts";
import { lowStock } from "./task-detail-data.ts";
import { bothSoldOut, collecting, collectionNotice, emptyInventory, stockSoldOut } from "./task-followup-data.ts";
import { cancelUndelivered, claimMessage, exchangeChecked, kindApi, orderDelay, returnChecked, soldOutTask, type KindScene } from "./task-kind-data.ts";
import { deadlineRow, soldOutRow } from "./task-list-data.ts";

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
const still = "아직 확인하지 못했어요", home = `/?product=${fixtureProductId(1)}`, rowsUrl = /\/v1\/home\/tasks\?.*view=rows/, tasksUrl = /\/v1\/home\/tasks\?(?!.*view=rows)/;
const stockUrl = "**/v1/sales-options/*/inventory", claimUrl = "**/v1/claims/*", orderUrl = "**/v1/orders/*", messageUrl = "**/v1/claims/*/manual-message";
/** 문을 열 때까지 답을 붙잡는다. */
async function hold(page: Page, url: string | RegExp) { let open!: () => void; const wait = new Promise<void>(resolve => { open = resolve; }); await page.route(url, async route => { await wait; await route.fallback(); }); return open; }

/** 상세가 따로 읽는 값과 그것을 읽지 못했을 때의 자리. label은 값이 돌아오면 바뀌는 줄이다. */
const places: { place: string; task: object; what: string; url: string; label: string; scene: Partial<KindScene>; value: string; folded?: true }[] = [
  { place: "클레임 확인", task: claimCheckExchange, what: "주문의 판매처 상태", url: orderUrl, label: "판매처 상태", scene: { claim: claimRead, order: orderRead("COMPLETED_EXCHANGE") }, value: "교환 완료 · 오늘 13:50에 확인" },
  { place: "접힌 상자 안의 회수 안내", task: collectionNotice, what: "열어 둔 할 일", url: claimUrl, label: "회수 송장", scene: { claim: collecting }, value: "예시택배 123456789057", folded: true },
  { place: "반품", task: returnChecked, what: "반품 까닭", url: claimUrl, label: "반품 까닭", scene: { claim: { reason: "크기가 달라요" } }, value: "크기가 달라요" },
  { place: "교환", task: exchangeChecked, what: "교환 까닭", url: claimUrl, label: "교환 까닭", scene: { claim: { reason: "색이 달라요" } }, value: "색이 달라요" },
  { place: "전하기", task: cancelUndelivered, what: "연락처와 보낼 문구", url: messageUrl, label: "연락처", scene: { claim: { ...claimRead, revision: 19 }, message: { ...claimMessage, supplierContact: "010-0000-0000" } }, value: "010-0000-0000" },
  { place: "재고 확인", task: stockCheck, what: "재고", url: stockUrl, label: "끄기 전 재고", scene: { inventory: pausedInventory(38) }, value: "38개" },
  { place: "재고 불일치", task: stockDiscrepancy, what: "재고", url: stockUrl, label: "지금 재고", scene: { inventory: minusInventory }, value: "-3개" },
  { place: "재고 품절", task: stockSoldOut, what: "재고", url: stockUrl, label: "지금 재고", scene: { inventory: emptyInventory }, value: "0개" },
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
  // 기다림이 끝나면 때가 지난 말을 숨은 글로도 남기지 않는다.
  await expect(page.getByText(still)).toHaveCount(0);
  await page.unroute(stockUrl, wait); await page.keyboard.press("Enter"); await expect(button).toHaveCount(0); await expect(detail(page).locator(".task-single")).toBeFocused();
});

test.describe("한 화면에 다시 확인하기가 여럿이면 무엇을 다시 읽는지 이름으로 가린다", () => {
  test("할 일이 0건인 날", async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true, dispatch: "fail", shops: "fail", salesSize: 20, salesPart: "fail" }); await page.goto("/");
    await expect(page.locator(".sales-partial")).toBeVisible(); await expect(page.locator(".status-unread")).toHaveCount(1); await expect(page.locator(".all-clear-recheck")).toBeVisible();
    expect(await names(page)).toEqual(["할 일 목록", "오늘 보낸 발주와 저절로 나갈 발주", "판매처 상태", "상품별 판매 현황"].map(what => `${what} 다시 확인하기`));
    // 보이는 글은 모두 같다.
    await expect(page.getByRole("button", { name: /다시 확인하기$/ })).toHaveText(Array<string>(4).fill("다시 확인하기"));
    Object.assign(scene, { sales: "fail" } satisfies Partial<QuietScene>); await page.reload(); await expect(page.locator(".status-unread")).toHaveCount(2);
    expect(await names(page)).toEqual(["할 일 목록", "오늘 보낸 발주와 저절로 나갈 발주", "판매처 상태", "상품별 판매 현황"].map(what => `${what} 다시 확인하기`));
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
  test("발주 요약이 앞서 확인한 내용을 보이는 날", async ({ page }) => {
    const scene = await dispatchApi(page), summary = page.getByRole("region", { name: "발주 요약", exact: true }); await page.goto("/?homeFilter=today_dispatch"); await expect(summary.getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
    // 상품을 보고 돌아오면 요약을 다시 읽는다.
    scene.dispatches = "fail"; await dispatches(page).getByRole("link", { name: /통영 건멸치/ }).click(); await right(page).getByRole("link", { name: "발주 요약 보기", exact: true }).click();
    await expect(summary.getByRole("alert")).toHaveText("14:20에 확인한 내용이에요"); expect(await names(page)).toEqual(["보낼 발주 다시 확인하기"]);
  });
  test("상품과 무관한 할 일을 연 날", async ({ page }) => {
    await kindApi(page, { tasks: [lowStock], partialList: true, unrelated: [orderDelay], unrelatedCoverage: "partial", unrelatedCheck: "failed" }); await page.goto("/"); await list(page).getByRole("button", { name: /^상품과 무관한 할 일/ }).click();
    await expect(right(page).locator(".unrelated-detail li")).toHaveCount(1); expect(await names(page)).toEqual(["할 일 목록 다시 확인하기", "상품과 무관한 할 일 다시 확인하기"]);
  });
  // 이름에는 이번에 읽지 못한 것만 넣는다(R483).
  for (const [name, scene] of [
    ["저절로 나갈 발주", { count: { ...quietCounts, sentTodayOrderCount: 0 }, sent: [] }], ["오늘 보낸 발주", { count: { ...quietCounts, automaticBatchCount: 0, automaticOrderCount: 0 }, auto: [] }], ["오늘 보낸 발주와 저절로 나갈 발주", {}],
    // 보내는 방법을 모르는 발주가 있으면 저절로 나갈 발주를 화면에서 말하지 않으므로 이름에도 넣지 않는다.
    ["오늘 보낸 발주", { count: { ...quietCounts, unknownRouteBatchCount: 1 } }],
  ] as [string, Partial<QuietScene>][]) test(`발주 기록에서 ${name}만 읽지 못한 날${scene.count?.unknownRouteBatchCount ? "(보내는 방법을 모르는 발주가 있음)" : ""}`, async ({ page }) => {
    await quietApi(page, { dispatch: "fail", ...scene }); await page.goto("/");
    await expect(list(page).locator(".all-clear-recheck")).toHaveText("발주를 다 확인하지 못했어요다시 확인하기"); expect(await names(page)).toEqual([`${name} 다시 확인하기`]);
  });
  for (const [left, first, rows] of [["저절로 나갈 발주", sentBatches, 6], ["오늘 보낸 발주", [...sentBatches.slice(0, 2), ...automatic], 2]] as const) test(`발주 기록을 다시 확인해 하나만 읽히면 이름이 남은 ${left}로 바뀌고 초점은 버튼에 남는다`, async ({ page }) => {
    const checking = "판매처 상태와 상품별 판매 현황 확인 중";
    const spoken = await listen(page), { scene } = await quietApi(page, { dispatch: "fail" }), block = page.locator(".all-clear-recheck"), button = block.getByRole("button"); await page.goto("/");
    await expect(button).toHaveAccessibleName("오늘 보낸 발주와 저절로 나갈 발주 다시 확인하기"); await page.waitForLoadState("networkidle"); await spoken.forget();
    let open = await hold(page, "**/v1/home/dispatches?*"); Object.assign(scene, { dispatch: "part", first: [...first], snapshot: "half" }); const asked = page.waitForRequest(/dispatches\?.*half/); await press(button); await asked;
    // 읽는 동안에도 보던 글과 버튼이 그대로다.
    await expect(block).toHaveText("발주를 다 확인하지 못했어요다시 확인하기"); await expect(button).toBeFocused(); await expect.poll(spoken.all).toEqual([checking]); await spoken.forget();
    open(); await expect(button).toHaveAccessibleName(`${left} 다시 확인하기`); await expect(button).toBeFocused(); await expect(list(page).locator(".dispatch-sent")).toHaveCount(rows); await expect.poll(spoken.all).toEqual([still]);
    // 하나를 읽은 뒤 또 실패해도 읽는 동안 읽은 줄을 지우지 않는다.
    open = await hold(page, "**/v1/home/dispatches?*"); scene.snapshot = "half-again"; await spoken.forget(); const more = page.waitForRequest(/dispatches\?.*half-again/); await page.keyboard.press("Enter"); await more; await expect(list(page).locator(".dispatch-sent")).toHaveCount(rows); await expect(button).toHaveAccessibleName(`${left} 다시 확인하기`);
    await expect.poll(spoken.all).toEqual([checking]); await spoken.forget();
    open(); await expect.poll(spoken.all).toEqual([still]); await expect(button).toBeFocused();
    Object.assign(scene, { dispatch: "ok", snapshot: "whole" }); await page.keyboard.press("Enter"); await expect(block).toHaveCount(0); await expect(list(page).getByRole("heading", { level: 3 })).toHaveText("오늘 보낸 발주 · 주문 80건"); await expect(list(page).locator(".task-results")).toBeFocused();
  });
});

test.describe("눌렀는데 또 실패하면 그 자리에서 한 번만 알린다", () => {
  /** 누른 뒤 나간 읽기의 답이 모두 온 다음에 들린 말을 돌려준다. 답을 받고 이어서 나가는 읽기도 기다린다. */
  const after = async (page: Page, spoken: Awaited<ReturnType<typeof listen>>, button: Locator) => {
    const waiting = new Set<unknown>(); let last = Date.now();
    const settled = () => expect.poll(() => waiting.size === 0 && Date.now() - last > 250, { intervals: [50] }).toBe(true);
    const sent = (request: Request) => { if (request.url().includes("/v1/")) { waiting.add(request); last = Date.now(); } }, done = (request: Request) => { waiting.delete(request); last = Date.now(); };
    page.on("request", sent); page.on("requestfinished", done); page.on("requestfailed", done);
    await expect(button).toBeVisible(); await expect(page.locator("[aria-busy=true]")).toHaveCount(0); await settled(); await spoken.forget();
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
    await page.unroute("**/v1/home/product-sales?*", down); const { scene } = await quietApi(page, { dispatch: "fail" }); await page.goto("/"); scene.snapshot = "next"; const record = again(page, "오늘 보낸 발주와 저절로 나갈 발주");
    expect(await after(page, spoken, record)).toEqual([still]); await expect(record).toBeFocused();
  });

  for (const slow of ["목록", "상세"] as const) test(`열어 둔 할 일: 목록이 같은 실패를 알리면 상세는 보이기만 한다(${slow}의 답이 늦음)`, async ({ page }) => {
    const spoken = await listen(page), live = await kindApi(page, { tasks: [lowStock], partialList: true }), button = again(detail(page), "열어 둔 할 일"); await page.goto(home);
    await expect(detail(page).locator(".task-single")).toBeVisible();
    // 늦은 쪽은 먼저 온 쪽의 답이 화면에 나온 뒤에 온다.
    await page.route(slow === "목록" ? rowsUrl : tasksUrl, async route => { await new Promise(resolve => setTimeout(resolve, 400)); await route.fallback(); });
    // 목록은 읽었고 상세만 읽지 못함.
    Object.assign(live, { failed: true, snapshot: "first" }); const listed = page.waitForResponse(rowsUrl); await again(list(page), "할 일 목록").click(); await expect(button).toBeVisible();
    // 목록의 늦은 답까지 화면에 나온 뒤에 장면을 바꾼다. 먼저 바꾸면 그 답의 기준이 어긋나 목록도 읽지 못한 것이 된다.
    await listed; await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "false"); Object.assign(live, { partialList: false, snapshot: "second" });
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
    for (const [index, place] of [right(page), list(page)].entries()) { live.snapshot = `next-${index}`; expect(await after(page, spoken, again(place, index ? "할 일 목록" : "상품과 무관한 할 일"))).toEqual(["할 일을 다 확인하지 못했어요"]); }
  });

  test("읽는 동안 다른 상품을 고르면 새 상세의 글만 읽는다", async ({ page }) => {
    const spoken = await listen(page), live = await kindApi(page, { tasks: [lowStock], coverage: "partial" }), button = again(detail(page), "열어 둔 할 일"); await page.goto(home); await expect(button).toBeVisible(); await page.waitForLoadState("networkidle");
    const open = await hold(page, tasksUrl); live.snapshot = "next"; const asked = page.waitForRequest(tasksUrl); await press(button); await asked;
    await list(page).getByRole("link", { name: /성주 참외/ }).click(); await expect(page).toHaveURL(new RegExp(String.raw`${fixtureProductId(9)}`)); await expect(button).toHaveCount(0); await spoken.forget();
    open(); await expect(button).toBeVisible(); await page.waitForLoadState("networkidle"); expect(await spoken.failures()).toEqual(["할 일을 다 확인하지 못했어요"]); await expect(page.getByText(still)).toHaveCount(0);
  });
  test("또 실패했다고 알린 뒤 다른 상품을 고르면 앞의 말을 숨은 글로도 남기지 않는다", async ({ page }) => {
    const spoken = await listen(page); await kindApi(page, { tasks: [lowStock], coverage: "partial" }); await page.goto(home); expect(await after(page, spoken, again(detail(page), "열어 둔 할 일"))).toEqual([still]); await expect(page.getByText(still)).toHaveCount(1);
    await list(page).getByRole("link", { name: /성주 참외/ }).click(); await expect(page).toHaveURL(new RegExp(String.raw`${fixtureProductId(9)}`)); await expect(again(detail(page), "열어 둔 할 일")).toBeVisible(); await expect(page.getByText(still)).toHaveCount(0);
  });

  // 빈 알림 자리가 먼저 있고 거기에 글이 들어가야 읽는다. 글을 담은 채 새로 생긴 자리는 읽지 않는 화면 읽기 프로그램이 있다.
  for (const [name, open, what] of [
    ["할 일 목록", async (page: Page) => { await quietApi(page, { stale: true }); await page.goto("/"); }, "할 일 목록"],
    ["열어 둔 할 일", async (page: Page) => { await kindApi(page, { tasks: [lowStock], coverage: "partial" }); await page.goto(home); }, "열어 둔 할 일"],
    ["따로 읽는 값", async (page: Page) => { await kindApi(page, { tasks: [stockCheck], inventory: null }); await page.goto(home); }, "재고"],
  ] as const) test(`${name}: 알리는 자리는 누르기 전부터 비어 있고 글은 그 자리에 들어간다`, async ({ page }) => {
    await open(page); const button = again(page, what), place = button.locator("xpath=following-sibling::*[@role='status']"); await expect(place).toHaveCount(1); await expect(place).toHaveText(""); await page.waitForLoadState("networkidle");
    const before = await place.elementHandle(); await press(button); await expect(place).toHaveText(still); expect(await place.evaluate((now, before) => now === before, before)).toBe(true);
  });
});

/** 가운데 제목 넷. phone은 쌓는 폭에서 목록 칸의 위 끝에서 잰 높이로, 이 일로 바뀌지 않는다. */
const headings: [name: string, title: string, scene: Partial<QuietScene>, phone: number][] = [
  ["확인하고 있음", "할 일을 확인하고 있어요", { hold: new Promise<void>(() => {}) }, 20], ["하나도 확인하지 못함", "할 일을 확인하지 못했어요", { summary: "fail" }, 20],
  ["다 확인하지 못했고 줄이 없음", "할 일을 다 확인하지 못했어요", { stale: true }, 20], ["다 확인하지 못했고 줄이 있음", "할 일을 다 확인하지 못했어요", { items: [soldOutRow], unknownRow: true }, 20], ["할 일이 없음", "지금 할 일이 없어요", {}, 24],
];
for (const [name, title, scene, phone] of headings) test(`${name}: 가운데 제목은 흰 면의 위 끝에서 28 아래이고 오른쪽 판매처 상태 제목과 같은 높이다`, async ({ page }) => {
  await quietApi(page, scene); await page.goto("/"); const left = list(page).getByRole("heading", { level: 2, name: title, exact: true }), side = page.getByRole("heading", { level: 2, name: "판매처 상태", exact: true });
  await expect(left).toBeVisible(); if (!scene.items && !scene.hold) await expect(side).toBeVisible();
  const top = (target: Locator) => target.evaluate(element => element.getBoundingClientRect().top);
  for (const width of [1440, 1024, 960]) { await page.setViewportSize({ width, height: 900 }); expect(await top(left) - await top(page.locator(".work-surface")), `${width}`).toBe(28); if (await side.count()) expect(await top(side), `${width}`).toBe(await top(left)); }
  await page.setViewportSize({ width: 1440, height: 900 }); expect(await top(left)).toBe(212);
  for (const width of [768, 390]) { await page.setViewportSize({ width, height: 844 }); expect(await top(left) - await top(list(page).locator(".task-results")), `${width}`).toBe(phone); }
});
test("제목 위에 상품과 무관한 할 일 줄이 있으면 제목은 지금 자리 그대로다", async ({ page }) => {
  // 확정 화면이 이 자리를 바꾸지 않아 상태마다 전과 같은 값이다(목록 칸의 위 끝에서).
  for (const [title, scene, gap] of [["할 일을 확인하고 있어요", { partial: true, check: "checking" }, 42], ["할 일을 다 확인하지 못했어요", { unrelated: [0, 1], unknownRow: true }, 28], ["할 일을 다 확인하지 못했어요", { unrelated: [0, 1], items: [soldOutRow], unknownRow: true }, 20]] as [string, Partial<QuietScene>, number][]) {
    await quietApi(page, scene); await page.goto("/"); await expect(list(page).getByRole("button", { name: /^상품과 무관한 할 일/ })).toBeVisible(); const left = list(page).getByRole("heading", { level: 2, name: title, exact: true }); await expect(left).toBeVisible();
    expect((await left.boundingBox())!.y - (await list(page).locator(".task-results").boundingBox())!.y, title).toBe(gap);
  }
});

for (const where of ["홈 요약", "열어 둔 할 일"] as const) test(`${where}의 429가 상세에도 적용되고 기다림이 끝나야 다시 요청한다`, async ({ page }) => {
  const live = await kindApi(page, { tasks: [lowStock], coverage: "partial", scoped: where !== "열어 둔 할 일" });
  const url = where === "홈 요약" ? "**/v1/home/summary" : tasksUrl;
  let calls = 0, legacyCalls = 0;
  await page.route(url, route => {
    if (where === "열어 둔 할 일" && !new URL(route.request().url()).searchParams.has("productId")) {
      legacyCalls++;
      return route.fallback();
    }
    return ++calls === 1 ? limited(8)(route) : route.fallback();
  });
  await page.clock.install();
  await page.goto(home);
  const button = again(detail(page), "열어 둔 할 일");
  await expect(button).toBeVisible();
  if (where === "홈 요약") await expect(again(list(page), "할 일 목록")).toBeDisabled();
  await expect(button).toHaveText(/초 뒤 다시 확인/);
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await press(button);
  await expect(button).toBeFocused();
  await page.keyboard.press("Space");
  await expect(button).toHaveAttribute("aria-disabled", "true");
  expect(calls).toBe(1);

  live.coverage = "complete";
  await page.clock.fastForward(8_000);
  await expect(button).toBeEnabled();
  await expect(button).toBeFocused();
  expect(calls).toBe(1);
  await page.keyboard.press("Enter");
  await expect(button).toHaveCount(0);
  expect(calls).toBe(2);
  expect(legacyCalls).toBe(where === "열어 둔 할 일" ? 1 : 0);
});

test("홈 요약에 답이 없으면 확인하지 못했다고 표시하고 누른 뒤에만 다시 읽는다", async ({ page }) => {
  await kindApi(page, { tasks: [lowStock] });
  const summary = "**/v1/home/summary";
  let release!: () => void;
  const stalled = new Promise<void>(resolve => { release = resolve; });
  await page.route(summary, async () => { await stalled; }, { times: 1 });
  let calls = 0;
  page.on("request", request => { if (new URL(request.url()).pathname === "/v1/home/summary") calls++; });
  await page.clock.install();
  try {
    await page.goto("/");
    await expect(list(page).getByText("할 일을 확인하고 있어요")).toBeVisible();
    await expect.poll(() => calls).toBe(1);
    await page.clock.fastForward(12_000);
    await expect(list(page).getByText("할 일을 확인하지 못했어요")).toBeVisible();
    expect(calls).toBe(1);
    await again(list(page), "할 일 목록").click();
    await expect(list(page).getByRole("link", { name: /성주 참외/ })).toBeVisible();
    expect(calls).toBe(2);
  } finally { release(); }
});
