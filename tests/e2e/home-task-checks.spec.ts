import { expect, test, type Page } from "@playwright/test";
import { claimCheckCancel, claimCheckExchange, claimRead, connectionLong, connectionRenamed, minusInventory, pausedInventory, productRemoved, productRemovedRow, stockCheck, stockDiscrepancy, supplyChanged, supplyRemoved, supplyRequested, trackingDuplicate, trackingFormat } from "./task-check-data.ts";
import { detailProduct } from "./task-detail-data.ts";
import { batch, kindApi, noResponseSeven } from "./task-kind-data.ts";
import { cancelRow, deadlineRow, listApi, productRow, tasks, unlinkedSaleRow } from "./task-list-data.ts";

/** 확인할 일의 상세(T277-257) 가운데 브라우저가 있어야 보이는 것. 글과 줄은 apps/web/app/_shell/home/task-checks.test.ts가 본다. */
const home = "/?product=product-1", phone = { width: 390, height: 844 };
const detail = (page: Page) => page.locator(".home-product-detail");
const title = (page: Page) => detail(page).getByRole("heading", { level: 1 });
const reason = (page: Page) => detail(page).locator(".task-reason");
const rows = (page: Page) => detail(page).locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent]));
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const line = (page: Page, name: string) => list(page).locator(".task-row").filter({ hasText: name });
const gone = (page: Page) => list(page).getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true });
const recheck = (page: Page) => list(page).getByRole("button", { name: "다시 확인하기", exact: true });

test("재고와 판매처 상태는 따로 읽은 값으로 적고, 읽지 못하면 모른다고 한다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  const after = async (task: object, patch: object) => { Object.assign(live, { tasks: [task], inventory: null, claim: null, product: detailProduct({ optionCount: 1 }), ...patch }); await page.goto(home); await expect(reason(page)).toBeVisible(); await expect.poll(async () => (await rows(page)).flat()).not.toContain("확인 중"); return [await reason(page).textContent(), ...(await rows(page)).slice(-1)]; };
  const kept = "꺼 둔 동안 바뀐 수량이 있을 수 있어요. 지금 수량을 확인해 주세요";
  expect(await after(stockCheck, { inventory: pausedInventory(38) })).toEqual([kept, ["끄기 전 재고", "38개"]]);
  // 재고의 할 일은 처리할 일과 판매채널 줄이 없고, 옵션이 하나인 상품이면 판매 옵션도 없다.
  expect(await rows(page)).toHaveLength(1);
  expect(await after(stockCheck, { inventory: pausedInventory(-2) })).toEqual(["재고가 맞지 않은 채로 꺼 두었어요. 지금 수량을 세어 넣어 주세요", ["끄기 전 재고", "-2개"]]);
  // 0개는 맞지 않는 수가 아니다.
  expect(await after(stockCheck, { inventory: pausedInventory(0) })).toEqual([kept, ["끄기 전 재고", "0개"]]);
  expect(await after(stockCheck, {})).toEqual([kept, ["끄기 전 재고", "확인 못 함"]]);
  expect(await after(stockDiscrepancy, { inventory: minusInventory, product: detailProduct({ optionCount: 2 }) })).toEqual(["재고가 -3개로 맞지 않아요. 빠뜨린 입고를 넣거나 지금 수량을 세어 넣어 주세요", ["지금 재고", "-3개"]]);
  expect((await rows(page))[0]).toEqual(["판매 옵션", "녹차 티백 / 50개입"]);
  expect(await after(stockDiscrepancy, {})).toEqual([stockDiscrepancy.reason, ["지금 재고", "확인 못 함"]]);
  await after(claimCheckCancel, { claim: claimRead("CLAIM_REQUESTED_CANCEL") });
  expect((await rows(page)).at(-2)).toEqual(["판매처 상태", "취소 요청 · 오늘 13:50에 확인"]);
  expect((await after(claimCheckExchange, { claim: claimRead("COMPLETED_EXCHANGE") })).at(-1)).toEqual(["판매처 상태", "교환 완료 · 오늘 13:50에 확인"]);
  expect((await after(claimCheckExchange, {})).at(-1)).toEqual(["판매처 상태", "확인 못 함"]);
  // 주문에 묶인 할 일은 서버가 따로 알려 준 클레임을 읽는다.
  live.requests.length = 0;
  expect((await after({ ...claimCheckExchange, target: { ...claimCheckExchange.target, kind: "order_item", id: "order-1" }, detail: { ...claimCheckExchange.detail, claimId: "claim-9" } }, { claim: claimRead("COMPLETED_EXCHANGE") })).at(-1)).toEqual(["판매처 상태", "교환 완료 · 오늘 13:50에 확인"]);
  expect(live.requests.filter(path => path.startsWith("/v1/claims/"))).toContain("/v1/claims/claim-9");
});

test("바뀐 값은 달라진 낱말만 굵고, 문장과 전·지금은 덩어리째 줄을 바꾸며, 어느 폭에서도 가로로 넘치지 않는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [connectionRenamed] });
  await page.goto(home);
  await expect(detail(page).locator(".task-change b")).toHaveText("반건시");
  // 넓어도 연결 확인의 까닭은 두 줄이다.
  expect(await reason(page).locator(".task-sentence").evaluateAll(items => new Set(items.map(item => Math.round(item.getBoundingClientRect().top))).size)).toBe(2);
  await page.setViewportSize(phone);
  for (const task of [connectionLong, trackingFormat, trackingDuplicate, supplyRequested, claimCheckExchange]) {
    live.tasks = [task];
    await page.goto(home);
    await expect(reason(page)).toBeVisible();
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 780 });
      expect(await page.evaluate(() => { const area = document.querySelector(".work-area")!; return [document.documentElement.scrollWidth - innerWidth, area.scrollWidth - area.clientWidth]; }), `${task.id} ${width}`).toEqual([0, 0]);
    }
    if (task !== trackingDuplicate) continue;
    // 겹친 주문의 안내는 휴대폰에서 값의 오른쪽에, PC에서 왼쪽에 맞춘다.
    const edges = () => detail(page).locator(".task-value-line").evaluate(line => { const box = (node: Node) => { const range = document.createRange(); range.selectNodeContents(node); return range.getBoundingClientRect(); }, number = box(line.firstChild!), note = box(line.querySelector(".task-value-note")!); return { left: Math.round(note.left - number.left), right: Math.round(note.right - number.right), below: note.top >= number.bottom }; });
    expect(await edges()).toMatchObject({ right: 0, below: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(await edges()).toMatchObject({ left: 0, below: true });
    await page.setViewportSize(phone);
  }
});

test("거래처 상품의 할 일은 상세의 값을 주지 않는 지금 서버에서 까닭과 다음 발주, 바로가기를 그대로 보인다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  for (const [task, name] of [[supplyChanged, "거래처 상품 바뀜"], [supplyRemoved, "거래처 상품 연결 끊김"]] as const) {
    const old = { ...task, badgeKind: undefined, detail: undefined, deadline: undefined }, links = detail(page).getByRole("navigation", { name: "이 상품 바로가기" });
    live.tasks = [old];
    await page.goto(home);
    await expect(reason(page)).toHaveText(task.reason);
    await expect.poll(() => rows(page)).toEqual([["처리할 일", `${name} · 1건`], ["다음 발주", "오늘 16:00"]]);
    await expect(links).toBeVisible();
    live.tasks = [task];
    await page.goto(home);
    await expect.poll(async () => (await rows(page)).map(([label]) => label)).toContain("거래처");
    await expect(links).toHaveCount(0);
  }
});

test("내 상품이 삭제된 연결 확인은 홈에서 열고, 연결 필요는 상품 연결로 간다", async ({ page }) => {
  await listApi(page, { items: [unlinkedSaleRow, productRemovedRow, { ...cancelRow, group: "other" }], tasks: [productRemoved, tasks.soldOut(3)] });
  await page.goto("/");
  await expect(line(page, unlinkedSaleRow.displayName)).toHaveAttribute("href", "/products/mapping");
  await expect(title(page)).toHaveText("상주 반건시 선물세트 1kg");
  await expect(line(page, "상주 반건시")).toHaveAttribute("aria-current", "true");
  await expect(detail(page).locator(".home-selection p")).toHaveText("선택한 상품 / 연결할 상품");
  await expect(reason(page)).toHaveText("연결된 내 상품이 삭제됐어요. 다른 상품에 연결해 주세요");
  await line(page, "상주 반건시").click();
  await expect(page).toHaveURL(/[?&]task=sale/);
  await page.reload();
  await expect(title(page)).toHaveText("상주 반건시 선물세트 1kg");
});

test("걸린 상품의 펼침은 같은 발주서의 다른 상품으로 옮기면 처음으로 돌아간다", async ({ page }) => {
  const line2 = (index: number, name: string) => ({ ...productRow(index, name, "other", null), id: `line-${index}` });
  await listApi(page, { items: [line2(1, "횡성 한우 국거리 300g"), line2(2, "강릉 초당두부 500g 4팩")], tasks: [noResponseSeven] });
  await page.route("**/v1/batches/*", route => route.fulfill({ json: batch }));
  await page.goto("/");
  const lines = detail(page).locator(".affected-products li");
  await expect(lines).toHaveCount(5);
  await detail(page).locator(".affected-products button").click();
  await expect(lines).toHaveCount(7);
  await line(page, "강릉 초당두부").click();
  await expect(line(page, "강릉 초당두부")).toHaveAttribute("aria-current", "true");
  await expect(lines).toHaveCount(5);
});

test.describe("보던 할 일이 없어짐(R422)", () => {
  const name = "해남 꿀고구마 3kg", two = { ...cancelRow, taskCount: 2 };
  const folds = (page: Page) => detail(page).locator(".task-fold button");

  test("같은 상품에 남은 일이 있으면 그 일을, 없으면 목록의 첫 줄을 열고 다른 줄을 고를 때까지 알린다", async ({ page }) => {
    const live = await listApi(page, { items: [two, deadlineRow], tasks: [tasks.soldOut(3), tasks.returned(3), tasks.deadline], unknownRow: true });
    await page.goto("/");
    await line(page, name).click();
    await folds(page).filter({ hasText: "반품 확인" }).click();
    // 같은 할 일이 그대로면 다시 확인해도 보던 것을 펼쳐 두고 알리지 않는다. 할 일의 id는 확인할 때마다 바뀐다.
    Object.assign(live, { snapshot: "snapshot-2", tasks: [tasks.soldOut(3), tasks.returned(3), tasks.deadline].map(task => ({ ...task, id: `${task.id}-2` })) });
    await recheck(page).click();
    await expect.poll(() => live.asked.tasks).toBe(2);
    await expect(folds(page).filter({ hasText: "반품 확인" })).toHaveAttribute("aria-expanded", "true");
    await expect(gone(page)).toHaveCount(0);
    Object.assign(live, { snapshot: "snapshot-3", items: [cancelRow, deadlineRow], tasks: [tasks.soldOut(3), tasks.deadline] });
    await recheck(page).click();
    await expect(gone(page)).toBeVisible();
    await expect(title(page)).toHaveText(new RegExp(name));
    await expect(reason(page)).toHaveText(tasks.soldOut(3).reason);
    // 남은 하나도 끝나면 상품만 남기지 않고 첫 줄을 연다.
    Object.assign(live, { snapshot: "snapshot-4", items: [deadlineRow], tasks: [tasks.deadline] });
    await recheck(page).click();
    await expect(title(page)).toHaveText(/하우스 고당도 감귤/);
    await expect(page).not.toHaveURL(/product=/);
    await expect(gone(page)).toBeVisible();
    await line(page, "하우스 고당도 감귤").click();
    await expect(gone(page)).toHaveCount(0);
  });

  test("휴대폰에서는 상세를 닫고 알리며, 다 읽지 못했으면 없어졌다고 하지 않는다", async ({ page }) => {
    await page.setViewportSize(phone);
    const live = await listApi(page, { items: [cancelRow, deadlineRow], tasks: [tasks.soldOut(3), tasks.deadline], unknownRow: true });
    await page.goto("/");
    await line(page, name).click();
    await expect(title(page)).toHaveText(new RegExp(name));
    // 이 화면이 모르는 종류가 섞여 있으면 보던 일이 그것일 수 있다.
    Object.assign(live, { snapshot: "snapshot-2", tasks: [tasks.deadline, { ...tasks.soldOut(3), taskKind: "brand_new_kind" }] });
    await recheck(page).click();
    await expect.poll(() => live.asked.tasks).toBe(2);
    await page.waitForLoadState("networkidle");
    await expect(gone(page)).toHaveCount(0);
    await expect(page).toHaveURL(/product=/);
    Object.assign(live, { snapshot: "snapshot-3", tasks: [tasks.soldOut(3), tasks.deadline] });
    await recheck(page).click();
    await expect.poll(() => live.asked.tasks).toBe(3);
    await expect(reason(page)).toHaveText(tasks.soldOut(3).reason);
    Object.assign(live, { snapshot: "snapshot-4", items: [deadlineRow], tasks: [tasks.deadline] });
    await recheck(page).click();
    await expect(gone(page)).toBeVisible();
    await expect(detail(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/product=/);
  });

  /** 상세가 읽는 할 일의 답만 붙잡는다. */
  async function holdTasks(page: Page) {
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/v1/home/tasks?*", async route => { if (new URL(route.request().url()).searchParams.get("view") !== "rows") await gate; return route.fallback(); });
    return release;
  }
  const both = [tasks.soldOut(3), tasks.returned(3), tasks.deadline], onlyReturned = [tasks.returned(3), tasks.deadline], onlySoldOut = [tasks.soldOut(3), tasks.deadline];
  const fold = (page: Page, name: string) => folds(page).filter({ hasText: name });
  /** 그 할 일을 펼친다. 이미 펼쳐져 있으면 누르지 않는다. 누르면 접힌다. */
  async function pick(page: Page, name: string) {
    if (await fold(page, name).getAttribute("aria-expanded") === "false") await fold(page, name).click();
    await expect(fold(page, name)).toHaveAttribute("aria-expanded", "true");
  }
  /** 품절과 반품 확인이 있는 상품을 연다. 품절이 펼쳐져 있다. */
  async function openBoth(page: Page, patch: Parameters<typeof listApi>[1] = {}) {
    const live = await listApi(page, { items: [two, deadlineRow], tasks: both, unknownRow: true, ...patch });
    await page.goto("/");
    await line(page, name).click();
    await expect(fold(page, "품절")).toHaveAttribute("aria-expanded", "true");
    return live;
  }
  /** 다음 확인의 답을 정하고 다시 확인한 뒤 그 답이 화면에 보일 때까지 기다린다. */
  async function next(page: Page, live: Awaited<ReturnType<typeof listApi>>, patch: Parameters<typeof listApi>[1]) {
    const asked = live.asked.tasks;
    Object.assign(live, { snapshot: `snapshot-${asked + 1}`, partialTasks: false, ...patch });
    await recheck(page).click();
    await expect.poll(() => live.asked.tasks).toBeGreaterThan(asked);
    await expect(page.locator("[data-behind]")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
  }
  const stays = async (page: Page, reasonText: string) => { await expect(reason(page)).toHaveText(reasonText); await expect(folds(page)).toHaveCount(0); await expect(gone(page)).toHaveCount(0); };
  const goes = async (page: Page, reasonText: string) => { await expect(gone(page)).toBeVisible(); await expect(reason(page)).toHaveText(reasonText); };

  for (const [title, left] of [["A: 옮겨 온 할 일이 남아 있으면 알리지 않는다", onlyReturned], ["A′: 옮겨 온 할 일이 없어졌으면 알린다", onlySoldOut]] as const) test(`다시 확인하는 동안 다른 할 일을 펼쳤을 때 ${title}`, async ({ page }) => {
    const live = await openBoth(page), release = await holdTasks(page);
    Object.assign(live, { snapshot: "snapshot-2", items: [cancelRow, deadlineRow], tasks: left });
    await recheck(page).click();
    await expect(page.locator("[data-behind]")).toHaveCount(1);
    await pick(page, "반품 확인");
    release();
    if (left === onlyReturned) await stays(page, tasks.returned(3).reason); else await goes(page, tasks.soldOut(3).reason);
  });

  const incomplete = { "일부만 읽은": { tasks: both, partialTasks: true }, "모르는 종류가 섞인": { tasks: [...both, { ...tasks.blank(7), taskKind: "brand_new_kind" }] } };
  for (const [title, patch] of Object.entries(incomplete)) for (const [result, left] of [["남아 있으면 알리지 않는다", onlyReturned], ["없어졌으면 알린다", onlySoldOut]] as const) test(`B: ${title} 동안 펼친 할 일이 ${result}`, async ({ page }) => {
    const live = await openBoth(page);
    await next(page, live, patch);
    await pick(page, "반품 확인");
    await next(page, live, { items: [cancelRow, deadlineRow], tasks: left });
    if (left === onlyReturned) await stays(page, tasks.returned(3).reason); else await goes(page, tasks.soldOut(3).reason);
  });

  const missing = { tasks: [tasks.returned(3), tasks.lowStock(3), tasks.deadline], partialTasks: true };
  test("다 읽지 못한 답에 보던 할 일이 없으면 다 읽을 때까지 판단을 미룬다", async ({ page }) => {
    const live = await openBoth(page, { items: [{ ...two, taskCount: 3 }, deadlineRow], tasks: [...both, tasks.lowStock(3)] });
    // 보이지 않아 저절로 펼쳐진 것은 판매자가 고른 것이 아니다.
    await next(page, live, missing);
    await expect(fold(page, "반품 확인")).toHaveAttribute("aria-expanded", "true");
    await expect(gone(page)).toHaveCount(0);
    await next(page, live, { tasks: missing.tasks });
    await expect(gone(page)).toBeVisible();
  });

  test("다 읽지 못한 답에 보던 할 일이 없을 때 직접 펼친 것이 있으면 그 할 일로 견준다", async ({ page }) => {
    const live = await openBoth(page, { items: [{ ...two, taskCount: 3 }, deadlineRow], tasks: [...both, tasks.lowStock(3)] });
    await next(page, live, missing);
    await pick(page, "안전재고 부족");
    await next(page, live, { tasks: missing.tasks });
    await expect(fold(page, "안전재고 부족")).toHaveAttribute("aria-expanded", "true");
    await expect(gone(page)).toHaveCount(0);
  });

  for (const [title, patch] of Object.entries(incomplete)) test(`처음 볼 때 ${title} 답이었어도 보던 할 일이 없어지면 알린다`, async ({ page }) => {
    const live = await openBoth(page, patch);
    await next(page, live, { items: [cancelRow, deadlineRow], tasks: onlyReturned });
    await goes(page, tasks.returned(3).reason);
  });

  test("없어졌던 할 일이 다음 확인에서 다시 생기면 알림을 지운다", async ({ page }) => {
    const live = await openBoth(page);
    await next(page, live, { items: [cancelRow, deadlineRow], tasks: onlyReturned });
    await expect(gone(page)).toBeVisible();
    // 다른 할 일만 달라진 확인에서는 그대로 알린다.
    await next(page, live, { tasks: [...onlyReturned, tasks.blank(7)] });
    await expect(gone(page)).toBeVisible();
    await next(page, live, { items: [two, deadlineRow], tasks: both.map(task => ({ ...task, id: `${task.id}-again` })) });
    await expect(gone(page)).toHaveCount(0);
  });

  test("상세가 닫힌 휴대폰에서도 없어졌던 할 일이 다시 생기면 알림을 지운다", async ({ page }) => {
    await page.setViewportSize(phone);
    const live = await listApi(page, { items: [cancelRow, deadlineRow], tasks: onlySoldOut, unknownRow: true });
    await page.goto("/");
    await line(page, name).click();
    await expect(reason(page)).toHaveText(tasks.soldOut(3).reason);
    await next(page, live, { items: [deadlineRow], tasks: [tasks.deadline] });
    await expect(gone(page)).toBeVisible();
    await expect(detail(page)).toHaveCount(0);
    await next(page, live, { items: [cancelRow, deadlineRow], tasks: onlySoldOut });
    await expect(gone(page)).toHaveCount(0);
  });

  test("보던 할 일이 없어져 상세가 닫히면 그 안에 있던 초점은 목록으로 간다", async ({ page }) => {
    await page.setViewportSize(phone);
    const live = await listApi(page, { items: [cancelRow, deadlineRow, productRemovedRow], tasks: [...onlySoldOut, productRemoved], unknownRow: true });
    const results = page.locator(".task-results");
    // 상품의 할 일과 제 줄로 여는 할 일은 닫는 곳이 다르다.
    for (const [row, left] of [[name, [tasks.deadline, productRemoved]], ["상주 반건시", [tasks.deadline]]] as const) {
      await page.goto("/");
      await line(page, row).click();
      await expect(reason(page)).toBeVisible();
      const release = await holdTasks(page);
      Object.assign(live, { snapshot: `snapshot-${row}`, items: [deadlineRow, ...(left.length > 1 ? [productRemovedRow] : [])], tasks: left });
      await recheck(page).click();
      const inside = detail(page).getByRole("link", { name: "선택 풀기", exact: true });
      await inside.focus();
      await expect(inside).toBeFocused();
      release();
      await expect(gone(page)).toBeVisible();
      await expect(detail(page)).toHaveCount(0);
      await expect(results).toBeFocused();
    }
  });

  test("홈을 떠나면 알림이 없어지고 돌아와도 다시 보이지 않는다", async ({ page }) => {
    const live = await openBoth(page);
    await next(page, live, { items: [cancelRow, deadlineRow], tasks: onlyReturned });
    await expect(gone(page)).toBeVisible();
    await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: "주문·발주", exact: true }).click();
    await expect(page).toHaveURL(/\/sales/);
    await page.goBack();
    await expect(line(page, "하우스 고당도 감귤")).toBeVisible();
    await expect(gone(page)).toHaveCount(0);
  });
});
