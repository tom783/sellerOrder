import { expect, test, type Page } from "@playwright/test";
import { claimCheckCancel, claimCheckExchange, claimRead, connectionLong, connectionRenamed, minusInventory, pausedInventory, productRemoved, productRemovedRow, stockCheck, stockDiscrepancy, supplyRequested, trackingDuplicate, trackingFormat } from "./task-check-data.ts";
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
  expect(await after(stockCheck, {})).toEqual([kept, ["끄기 전 재고", "확인 못 함"]]);
  expect(await after(stockDiscrepancy, { inventory: minusInventory, product: detailProduct({ optionCount: 2 }) })).toEqual(["재고가 -3개로 맞지 않아요. 빠뜨린 입고를 넣거나 지금 수량을 세어 넣어 주세요", ["지금 재고", "-3개"]]);
  expect((await rows(page))[0]).toEqual(["판매 옵션", "녹차 티백 / 50개입"]);
  expect(await after(stockDiscrepancy, {})).toEqual([stockDiscrepancy.reason, ["지금 재고", "확인 못 함"]]);
  await after(claimCheckCancel, { claim: claimRead("취소 요청") });
  expect((await rows(page)).at(-2)).toEqual(["판매처 상태", "취소 요청 · 오늘 13:50에 확인"]);
  expect((await after(claimCheckExchange, {})).at(-1)).toEqual(["판매처 상태", "확인 못 함"]);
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
});
