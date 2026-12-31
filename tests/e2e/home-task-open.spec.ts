import { fixtureProductId } from "./fixtures.ts";
import { expect, test, type Page } from "@playwright/test";
import { cancelRow, deadlineRow, listApi, rowsPage, tasks, unlinkedSaleRow } from "./task-list-data.ts";
import { timeMissing, timeMissingRow, timeMissingSupplier, unlinkedCancel, unlinkedClaimRow, unlinkedReturn } from "./task-kind-data.ts";

/** 상품으로 찾을 수 없는 두 줄을 홈 안에서 연다(R393): 발주 시각이 없어 기다리는 주문과, 상품과 연결되지 않은 주문의 취소·반품. */
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const rows = (page: Page) => list(page).locator(".task-row");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const opened = (page: Page) => list(page).locator("[aria-current]");
const detail = (page: Page) => page.locator(".home-product-detail");
const title = (page: Page) => detail(page).getByRole("heading", { level: 1 });
const line = (page: Page, name: string) => detail(page).locator(".task-rows div").filter({ has: page.getByText(name, { exact: true }) }).locator("dd");
const search = (page: Page) => page.getByRole("searchbox", { name: "상품명 검색", exact: true });
const task = (page: Page) => new URL(page.url()).searchParams.get("task");
const phone = { width: 390, height: 844 };
const all = { items: [deadlineRow, unlinkedClaimRow, cancelRow, unlinkedSaleRow, timeMissingRow], tasks: [tasks.deadline, tasks.soldOut(3), unlinkedCancel, timeMissing] };
const recheck = (page: Page, place = list(page)) => place.getByRole("button", { name: /다시 확인하기$/ });

const supplierOpen = async (page: Page) => {
  await expect(opened(page)).toHaveCount(1); await expect(opened(page)).toHaveText(/^강원예시식품 · 발주 시각이 없어 주문 17건이 기다려요/);
  await expect(detail(page).locator(".home-selection p")).toHaveText("선택한 할 일 / 발주 시각 없음"); await expect(title(page)).toHaveText("강원예시식품");
  await expect(detail(page).locator(".task-reason")).toHaveText("발주 시각이 없어 주문 17건이 기다려요"); await expect(line(page, "가장 이른 발송 기한")).toHaveText("12월 26일(토)");
};
const claimOpen = async (page: Page) => {
  await expect(opened(page)).toHaveCount(1); await expect(opened(page)).toHaveText(/^완도 자른 미역 150g/);
  await expect(title(page)).toHaveText("완도 자른 미역 150g"); await expect(line(page, "판매처 옵션")).toHaveText("자른 미역 / 150g");
};

test.describe("눌러 열기", () => {
  test("발주 시각이 없어 기다리는 주문은 다른 화면으로 가지 않고 그 공급처의 상세를 연다", async ({ page }) => {
    await listApi(page, all); await page.goto("/"); await row(page, "강원예시식품").click();
    await supplierOpen(page); expect(new URL(page.url()).pathname).toBe("/"); expect(task(page)).toBe(`supplier:${timeMissingSupplier.supplierId}`);
    await expect(detail(page).locator(".affected-products li")).toHaveCount(5); await expect(detail(page).getByRole("button", { name: /발주 시각 정하기|지금 발주/ })).toHaveCount(0);
  });

  test("상품과 연결되지 않은 주문의 취소는 그 건의 상세를 연다", async ({ page }) => {
    await listApi(page, all); await page.goto("/"); await row(page, "완도 자른 미역").click();
    await claimOpen(page); expect(new URL(page.url()).pathname).toBe("/"); expect(task(page)).toContain("item-2");
    await expect(detail(page).locator(".task-reason")).toHaveText("아직 발주하지 않았어요. 판매처에서 취소를 승인할 수 있어요");
    await expect(line(page, "처리할 일")).toHaveText("취소 차단 · 1건"); await expect(line(page, "주문번호")).toHaveText("TS-100244");
    await expect(detail(page).getByText("판매 옵션", { exact: true })).toHaveCount(0); await expect(detail(page).locator(".task-links")).toHaveCount(0);
  });

  test("같은 연결 줄의 취소와 반품은 한 줄에서 함께 열리고 첫 건이 펼쳐진다", async ({ page }) => {
    await listApi(page, { items: [{ ...unlinkedClaimRow, taskCount: 2, badge: { ...unlinkedClaimRow.badge!, multipleKinds: true } }], tasks: [unlinkedReturn, unlinkedCancel] }); await page.goto("/");
    await expect(title(page)).toHaveText("완도 자른 미역 150g");
    const folds = detail(page).locator(".task-fold button"); await expect(folds).toHaveText([/^취소 차단 · 1건/, /^반품 확인 · 1건/]); await expect(folds.nth(0)).toHaveAttribute("aria-expanded", "true");
    await folds.nth(1).click(); await expect(detail(page).locator(".task-reason")).toHaveText("반품 요청이 왔어요. 판매처에서 확인하고 처리해 주세요");
    await expect(line(page, "주문번호")).toHaveText("TS-100263"); await expect(detail(page).getByText("확인 결과", { exact: true })).toHaveCount(0);
  });

  test("상세를 아직 만들지 않은 종류는 까닭과 처리할 일만 보이고 상품으로 가는 길을 만들지 않는다", async ({ page }) => {
    await listApi(page, { items: [{ ...unlinkedClaimRow, badge: { ...unlinkedClaimRow.badge!, kind: "cancel_check" } }], tasks: [{ ...unlinkedCancel, badgeKind: "cancel_check", reason: "취소 요청을 확인해 주세요" }] }); await page.goto("/");
    await claimOpen(page); await expect(detail(page).locator(".task-reason")).toHaveText("취소 요청을 확인해 주세요"); await expect(line(page, "처리할 일")).toHaveText("취소 확인 · 1건");
    await expect(detail(page).getByRole("link")).toHaveCount(0); await expect(detail(page).getByText("다음 발주", { exact: true })).toHaveCount(0);
  });

  test("발주 시각이 없어 기다리는 주문은 그 상품의 상세에 섞이지 않는다", async ({ page }) => {
    const own = { ...tasks.deadline, products: [{ ...tasks.deadline.products[0]!, productId: fixtureProductId(1) }] }, mixed = { ...timeMissing, products: [timeMissing.products[0]!] };
    await listApi(page, { ...all, tasks: [own, mixed] }); await page.goto("/");
    await expect(detail(page).locator(".task-single")).toBeVisible(); await expect(detail(page)).not.toContainText("발주 시각을 확인해 주세요");
  });
});

test.describe("저절로 열기", () => {
  for (const [name, first, check] of [["발주 시각이 없어 기다리는 주문", timeMissingRow, supplierOpen], ["상품과 연결되지 않은 취소·반품", unlinkedClaimRow, claimOpen]] as const) test(`${name}이 첫 줄이면 PC에서 저절로 연다`, async ({ page }) => {
    await listApi(page, { ...all, items: [{ ...first, group: "stock_claim" as const }, { ...cancelRow, group: "other" as const }] }); await page.goto("/");
    await check(page); await expect(opened(page)).toHaveText(await rows(page).first().innerText().then(text => new RegExp(text.split("\n")[0]!))); expect(task(page)).toBeNull();
  });

  test("연결 필요가 첫 줄이면 건너뛰고 그 다음 줄을 연다", async ({ page }) => {
    await listApi(page, { ...all, items: [unlinkedSaleRow, timeMissingRow] }); await page.goto("/");
    await supplierOpen(page); await expect(rows(page).first()).toHaveAttribute("href", "/products/mapping"); await expect(rows(page).first()).not.toHaveAttribute("aria-current", /.*/);
  });

  test("휴대폰 폭에서는 저절로 열지 않고, 누르면 열리고 선택 풀기로 닫힌다", async ({ page }) => {
    await page.setViewportSize(phone); await listApi(page, { ...all, items: [timeMissingRow, unlinkedClaimRow] }); await page.goto("/");
    await expect(rows(page)).toHaveCount(2); await page.waitForLoadState("networkidle"); await expect(opened(page)).toHaveCount(0); await expect(detail(page)).toHaveCount(0);
    await row(page, "강원예시식품").click(); await supplierOpen(page);
    await row(page, "완도 자른 미역").click(); await claimOpen(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(phone.width);
    await detail(page).getByRole("link", { name: "선택 풀기", exact: true }).click(); await expect(detail(page)).toHaveCount(0); expect(task(page)).toBeNull();
  });
});

test("휴대폰에서 고른 칸의 관련 목록도 클레임 화면이 아니라 홈에서 그 건을 연다", async ({ page }) => {
  await page.setViewportSize(phone); await listApi(page, { items: [unlinkedClaimRow], tasks: [unlinkedCancel], unrelated: [0, 0] });
  await page.route("**/v1/home/tasks?*", route => { const params = new URL(route.request().url()).searchParams; if (params.get("view") === "rows" || params.get("filter") !== "urgent") return route.fallback();
    return route.fulfill({ json: { items: [unlinkedCancel], nextCursor: null, hasMore: false, asOf: "2026-12-24T05:20:00Z", snapshot: params.get("homeSnapshot"), filter: "urgent", scope: "all", category: null, coverage: "complete", total: { value: 1, state: "known", asOf: "2026-12-24T05:20:00Z", stale: false } } }); });
  await page.goto("/?homeFilter=urgent"); const related = page.locator(".home-task-list li"); await expect(related.locator("strong")).toHaveText("완도 자른 미역 150g");
  await related.getByRole("link").click(); await claimOpen(page); expect(new URL(page.url()).pathname).toBe("/");
});

test.describe("주소로 다시 열기", () => {
  for (const [name, target, check] of [["공급처", "강원예시식품", supplierOpen], ["취소", "완도 자른 미역", claimOpen]] as const) test(`${name} 줄은 새로고침, 뒤로 가기, 새 탭에서 같은 건이 열린다`, async ({ page, context }) => {
    await listApi(page, all); await page.goto("/"); await row(page, target).click(); await check(page);
    await page.reload(); await check(page);
    await row(page, "해남 꿀고구마").click(); await expect(title(page)).toHaveText(/해남 꿀고구마/); expect(task(page)).toBeNull();
    await page.goBack(); await check(page);
    const tab = await context.newPage(); await listApi(tab, all); await tab.goto(page.url()); await check(tab);
  });

  test("새 탭으로 열 수 있게 줄의 주소가 그 건을 가리키고, 다른 메뉴와 다른 칸으로는 따라가지 않는다", async ({ page }) => {
    await listApi(page, all); await page.goto("/");
    await expect(row(page, "강원예시식품")).toHaveAttribute("href", `/?task=supplier%3A${timeMissingSupplier.supplierId}`);
    await row(page, "완도 자른 미역").click(); await claimOpen(page);
    await expect(page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^상품/ })).not.toHaveAttribute("href", /task=/);
    await page.getByRole("button", { name: "남은 할 일로 상품 거르기", exact: true }).click(); await expect(page).not.toHaveURL(/task=/);
  });

  test("검색에 걸리지 않거나 고른 칸에 없는 줄도 상세의 값을 잃지 않는다", async ({ page }) => {
    await listApi(page, all); await page.goto("/"); await row(page, "강원예시식품").click(); await supplierOpen(page);
    await search(page).fill("고구마"); await search(page).press("Enter"); await expect(rows(page)).toHaveCount(1);
    await expect(title(page)).toHaveText("강원예시식품"); await expect(detail(page).locator(".task-reason")).toContainText("17건"); await expect(opened(page)).toHaveCount(0);
    await page.goto(`/?homeFilter=urgent&task=supplier:${timeMissingSupplier.supplierId}`); await expect(title(page)).toHaveText("강원예시식품");
  });
});

test.describe("고른 건이 없어짐", () => {
  test("주소로 연 건이 없으면 고르지 않은 것과 같게 첫 줄을 열고, 휴대폰에서는 아무것도 열지 않는다", async ({ page }) => {
    await listApi(page, { ...all, items: [deadlineRow, cancelRow], tasks: [tasks.deadline] });
    for (const key of [`supplier:${timeMissingSupplier.supplierId}`, "claim:[]", "아무거나", ""]) {
      await page.goto(`/?task=${encodeURIComponent(key)}`); await expect(title(page)).toHaveText(/하우스 고당도 감귤/); await expect(page).not.toHaveURL(/task=/); await expect(opened(page)).toHaveCount(1);
    }
    await page.setViewportSize(phone); await page.goto(`/?task=supplier:${timeMissingSupplier.supplierId}`); await expect(page).not.toHaveURL(/task=/); await expect(rows(page)).toHaveCount(2);
    await expect(opened(page)).toHaveCount(0); await expect(detail(page)).toHaveCount(0);
  });

  for (const how of ["누른", "저절로 연"] as const) test(`${how} 건이 다시 확인한 뒤 없어지면 목록과 상세가 함께 첫 줄로 옮긴다`, async ({ page }) => {
    const live = await listApi(page, { ...all, items: [timeMissingRow, cancelRow].map(item => ({ ...item, group: "stock_claim" as const })), unknownRow: true }); await page.goto("/");
    if (how === "누른") await row(page, "강원예시식품").click();
    await supplierOpen(page); live.snapshot = "new-home-after-supplier"; live.items = [cancelRow]; live.tasks = [tasks.soldOut(3)]; live.unknownRow = false;
    await recheck(page).click(); await expect(title(page)).toHaveText(/해남 꿀고구마/); await expect(opened(page)).toHaveCount(1); await expect(opened(page)).toHaveText(/해남 꿀고구마/); expect(task(page)).toBeNull();
  });

  test("목록에는 있는데 할 일에는 없는 어긋난 응답에도 되풀이해 열지 않는다", async ({ page }) => {
    const live = await listApi(page, { ...all, items: [timeMissingRow], tasks: [], unrelated: [0, 0] }); await page.goto("/");
    await expect(rows(page)).toHaveCount(1); await page.waitForLoadState("networkidle"); await page.waitForTimeout(500);
    expect(live.asked.tasks).toBeLessThanOrEqual(2); await expect(detail(page)).toHaveCount(0);
  });

  for (const [name, line, found, check] of [["공급처의 일", timeMissingRow, timeMissing, supplierOpen], ["취소 건", unlinkedClaimRow, unlinkedCancel, claimOpen]] as const) test(`없어진 ${name}이 다음 확인에 다시 생기면 PC에서 다시 연다`, async ({ page }) => {
    const live = await listApi(page, { items: [line], tasks: [found], unrelated: [0, 0], unknownRow: true }); await page.goto("/"); await check(page);
    Object.assign(live, { items: [], tasks: [], snapshot: "snapshot-gone" }); await recheck(page).click(); await expect(rows(page)).toHaveCount(0); await expect(detail(page)).toHaveCount(0);
    Object.assign(live, { items: [line], tasks: [found], snapshot: "snapshot-again" }); await recheck(page).click(); await expect(rows(page)).toHaveCount(1); await check(page); expect(task(page)).toBeNull();
  });

  test("어긋난 응답으로 열지 못한 건은 같은 기준에서는 다시 확인해도 열지 않고, 새 기준에서 맞으면 연다", async ({ page }) => {
    const live = await listApi(page, { items: [timeMissingRow], tasks: [], unrelated: [0, 0], unknownRow: true }); await page.goto("/");
    await expect(rows(page)).toHaveCount(1); await page.waitForLoadState("networkidle"); await expect(detail(page)).toHaveCount(0); const asked = live.asked.tasks, read = live.asked.summary;
    await recheck(page).click(); await expect.poll(() => live.asked.summary).toBe(read + 1); await page.waitForLoadState("networkidle"); await page.waitForTimeout(300);
    expect(live.asked.tasks).toBe(asked); await expect(detail(page)).toHaveCount(0);
    Object.assign(live, { tasks: [timeMissing], snapshot: "snapshot-again" }); await recheck(page).click(); await supplierOpen(page);
  });

  test("목록 줄의 값을 찾지 못한 공급처의 일은 없어졌다고 보지 않고 다시 확인하게 한다", async ({ page }) => {
    const live = await listApi(page, { ...all, items: [cancelRow] }); await page.goto(`/?task=supplier:${timeMissingSupplier.supplierId}`);
    await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("할 일을 다 확인하지 못했어요"); await expect(title(page)).toHaveCount(0); await expect(detail(page).locator(".task-reason")).toHaveCount(0); expect(task(page)).toBe(`supplier:${timeMissingSupplier.supplierId}`);
    live.items = [cancelRow, timeMissingRow]; await recheck(page, detail(page)).click(); await supplierOpen(page);
  });

  for (const [name, key, line, found, check] of [["공급처의 일", `supplier:${timeMissingSupplier.supplierId}`, timeMissingRow, timeMissing, supplierOpen], ["취소 건", null, unlinkedClaimRow, unlinkedCancel, claimOpen]] as const) test(`모르는 종류의 할 일이 있으면 고른 ${name}이 보이지 않아도 없어졌다고 보지 않는다`, async ({ page }) => {
    const live = await listApi(page, { items: [line, cancelRow], tasks: [found, tasks.soldOut(3)] }); await page.goto("/"); await row(page, line.displayName).click(); await check(page);
    // 첫 줄은 누르기 전에도 열려 있어, 누른 것이 주소에 적힐 때까지 기다린다.
    await expect(page).toHaveURL(/[?&]task=/); const url = page.url(); if (key) expect(task(page)).toBe(key);
    Object.assign(live, { items: [cancelRow], partialTasks: true, tasks: [tasks.soldOut(3), { ...found, taskKind: "brand_new_kind", relation: "brand_new_relation" }] }); await page.goto(url);
    await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("할 일을 다 확인하지 못했어요"); await expect(title(page)).toHaveCount(0); await page.waitForLoadState("networkidle"); expect(page.url()).toBe(url);
  });

  test("다 확인하지 못했거나 읽지 못했으면 없어졌다고 보지 않고 다시 확인하게 하며, 다시 확인하면 열린다", async ({ page }) => {
    const live = await listApi(page, { ...all }); let mode: "partial" | "failed" | "ok" = "partial";
    await page.route("**/v1/home/tasks?*", async route => {
      if (mode === "ok" || new URL(route.request().url()).searchParams.get("scope") !== "all") return route.fallback();
      if (mode === "failed") return route.fulfill({ status: 503, json: { type: "about:blank", title: "잠시 뒤 다시", code: "TEMPORARILY_UNAVAILABLE", status: 503, retryable: true, traceId: "synthetic" } });
      return route.fulfill({ json: { items: [], nextCursor: null, hasMore: false, asOf: "2026-12-24T05:20:00Z", snapshot: live.snapshot ?? new URL(route.request().url()).searchParams.get("homeSnapshot"), filter: "all", scope: "all", category: null, coverage: "partial", total: { value: null, state: "uncollected", asOf: null, stale: true } } });
    });
    for (const [next, text] of [["partial", "할 일을 다 확인하지 못했어요"], ["failed", "할 일을 확인하지 못했어요"]] as const) {
      mode = next; await page.goto(`/?task=supplier:${timeMissingSupplier.supplierId}`); await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText(text); expect(task(page)).toBe(`supplier:${timeMissingSupplier.supplierId}`);
      mode = "ok"; await recheck(page, detail(page)).press("Enter"); await supplierOpen(page); await expect(title(page)).toBeFocused();
    }
  });
});

test.describe("공급처의 줄을 찾아 읽기", () => {
  test("목록의 둘째 쪽에만 있는 공급처의 줄도 찾아 연다", async ({ page }) => {
    const live = await listApi(page, { ...all, legacySelection: true, items: [cancelRow, timeMissingRow] });
    await page.route("**/v1/home/tasks?*", route => { const params = new URL(route.request().url()).searchParams; if (params.get("view") !== "rows") return route.fallback();
      const next = params.get("cursor") === "rows-2", whole = rowsPage(live, params); return route.fulfill({ json: { ...whole, items: whole.items.slice(next ? 1 : 0, next ? 2 : 1), hasMore: !next, nextCursor: next ? null : "rows-2" } }); });
    await page.goto(`/?task=supplier:${timeMissingSupplier.supplierId}`); await expect(title(page)).toHaveText("강원예시식품"); await expect(detail(page).locator(".task-reason")).toHaveText("발주 시각이 없어 주문 17건이 기다려요");
    await expect(rows(page)).toHaveCount(1); await expect(row(page, "강원예시식품")).toHaveCount(0); await expect(detail(page).getByRole("status")).toHaveCount(0);
  });

  test("다른 것을 고르면 그 공급처의 줄을 읽을 때까지 확인하고 있다고 하고, 앞에 고른 공급처의 값을 쓰지 않는다", async ({ page }) => {
    const target = { ...timeMissing.target!, id: fixtureProductId(108) }, second = { ...timeMissing, id: "time-missing-2", target };
    const secondRow = { ...timeMissingRow, id: "row-time-missing-2", taskId: second.id, target, displayName: "제주예시수산", supplierTask: { ...timeMissingSupplier, supplierId: target.id, supplierName: "제주예시수산", orderCount: 4 } };
    const live = await listApi(page, { items: [cancelRow, timeMissingRow, secondRow], tasks: [tasks.soldOut(3), timeMissing, second] }); await page.goto("/"); await expect(title(page)).toHaveText(/해남 꿀고구마/);
    const held = async (name: string) => { let release = () => {}; live.hold = new Promise<void>(resolve => { release = resolve; }); await row(page, name).click(); await expect(page).toHaveURL(/task=supplier/);
      await expect(detail(page).getByText("할 일을 확인하고 있어요", { exact: true })).toBeVisible(); await expect(title(page)).toHaveCount(0); await expect(recheck(page, detail(page))).toHaveCount(0); live.hold = undefined; release(); };
    await held("강원예시식품"); await supplierOpen(page);
    await held("제주예시수산"); await expect(title(page)).toHaveText("제주예시수산"); await expect(detail(page).locator(".task-reason")).toHaveText("발주 시각이 없어 주문 4건이 기다려요");
  });
});

test.describe("키보드와 초점", () => {
  test("Enter로 줄을 열면 초점이 그 줄에 남고 상세가 바뀐다", async ({ page }) => {
    await listApi(page, all); await page.goto("/"); const target = row(page, "강원예시식품");
    await target.focus(); await page.keyboard.press("Enter"); await supplierOpen(page); await expect(target).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Enter"); await claimOpen(page);
  });

  test("상세 안에 초점이 있을 때 그 건이 없어지면 초점이 목록으로 간다", async ({ page }) => {
    const live = await listApi(page, { ...all, items: [timeMissingRow, cancelRow] }); await page.goto("/"); await row(page, "강원예시식품").click(); await supplierOpen(page);
    // 다시 읽지 못해 상세에 "다시 확인하기"가 생긴 뒤 그 건이 끝난다.
    let failed = true; await page.route("**/v1/home/summary", route => failed ? route.fulfill({ status: 503, json: { type: "about:blank", title: "잠시 뒤 다시", code: "TEMPORARILY_UNAVAILABLE", status: 503, retryable: true, traceId: "synthetic" } }) : route.fallback());
    await page.reload(); await expect(recheck(page, detail(page))).toBeVisible(); failed = false; live.items = [cancelRow]; live.tasks = [tasks.soldOut(3)];
    await recheck(page, detail(page)).press("Enter"); await expect(title(page)).toHaveText(/해남 꿀고구마/); await expect(page.locator(".task-results")).toBeFocused();
  });

  test("상세의 버튼에 초점이 있는 채 그 건이 없어지면 초점을 목록으로 옮기고, 다른 곳에 있던 초점은 두고 간다", async ({ page }) => {
    for (const inside of [true, false]) {
      const live = await listApi(page, { ...all, items: [timeMissingRow, cancelRow], unknownRow: true }); await page.goto("/"); await row(page, "강원예시식품").click(); await supplierOpen(page);
      const from = inside ? detail(page).getByRole("button", { name: "나머지 상품 2개 보기", exact: true }) : search(page); await from.focus();
      // 누르면 초점이 버튼으로 옮겨 가므로, 다른 곳에서 시작된 다시 확인처럼 초점을 그대로 두고 부른다.
      Object.assign(live, { snapshot: "supplier-closed", items: [cancelRow], tasks: [tasks.soldOut(3)], unknownRow: false }); await recheck(page).evaluate((button: HTMLElement) => button.click());
      await expect(title(page)).toHaveText(/해남 꿀고구마/); await expect(inside ? page.locator(".task-results") : search(page)).toBeFocused();
    }
  });
});

test.describe("발주 시각이 없어 기다리는 주문의 상세(R407)", () => {
  const color = (page: Page, name: string) => page.evaluate(token => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = `var(${token})`; const value = getComputedStyle(probe).color; probe.remove(); return value; }, name);
  const infoRows = (page: Page) => detail(page).locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent]));
  const only = (supplierTask: Partial<typeof timeMissingSupplier> | object = {}, patch: object = {}) => ({ items: [{ ...timeMissingRow, supplierTask: { ...timeMissingSupplier, ...supplierTask } }], tasks: [{ ...timeMissing, ...patch }] });

  test("공급처 이름과 기다리는 주문 수, 가장 이른 기한, 걸린 상품만 보인다", async ({ page }) => {
    await listApi(page, only()); await page.goto("/"); await supplierOpen(page);
    await expect(detail(page).locator(".task-reason .menu-icon-products")).toHaveCount(1); await expect(detail(page).locator(".task-reason")).toHaveCSS("color", await color(page, "--color-status-caution-fg"));
    // 날짜만 아는 기한에는 시각을 적지 않는다.
    expect(await infoRows(page)).toEqual([["가장 이른 발송 기한", "12월 26일(토)"]]);
    const products = detail(page).locator(".affected-products li"); await expect(products).toHaveCount(5); await expect(products.first()).toHaveText("횡성 한우 국거리 300g한우 국거리 / 300g주문 5건");
    // 서버가 없는 버튼은 없고, 접힌 상품을 펼치는 버튼만 있다.
    await expect(detail(page).getByRole("button")).toHaveText(["나머지 상품 2개 보기"]); await expect(detail(page).getByRole("link")).toHaveCount(0);
    await detail(page).getByRole("button").focus(); await page.keyboard.press("Enter"); await expect(products).toHaveCount(7);
  });

  test("먼저 확인할 일이면 급한 색이고, 상품마다의 주문 수를 받지 못하면 이름과 옵션만 둔다", async ({ page }) => {
    const products = timeMissing.products.slice(0, 2).map(product => ({ ...product, orderCount: undefined }));
    await listApi(page, only({ earliestDeadline: { precision: "datetime", date: "2026-12-24", at: "2026-12-24T08:00:00Z" } }, { urgent: true, state: "긴급", products })); await page.goto("/");
    await expect(detail(page).locator(".task-reason")).toHaveCSS("color", await color(page, "--color-status-urgent-fg")); expect(await infoRows(page)).toEqual([["가장 이른 발송 기한", "오늘 17:00"]]);
    await expect(detail(page).locator(".affected-products li")).toHaveText(["횡성 한우 국거리 300g한우 국거리 / 300g", "강릉 초당두부 500g 4팩초당두부 / 500g 4팩"]);
  });

  test("기한을 모르면 줄을 숨기고 까닭 글 다음 간격은 줄이 있을 때와 같으며 어느 폭에서도 넘치지 않는다", async ({ page }) => {
    const gap = (next: string) => detail(page).evaluate((root, selector) => root.querySelector(selector)!.getBoundingClientRect().top - root.querySelector(".task-reason")!.getBoundingClientRect().bottom, next);
    // 화면은 자료마다 한 번만 열고 폭을 바꾸며 잰다.
    const measure = async (next: string) => { const gaps: number[] = []; for (const width of [1440, 1024, 768, 390, 360, 320]) { await page.setViewportSize({ width, height: 700 }); await expect(detail(page).locator(next)).toBeVisible();
      expect(await page.evaluate(() => [innerWidth, Math.max(0, document.documentElement.scrollWidth - innerWidth)]), `${width}`).toEqual([width, 0]); gaps.push(await gap(next)); } return gaps; };
    const scene = await listApi(page, only()); await page.goto(`/?task=supplier:${timeMissingSupplier.supplierId}`); const withRow = await measure(".task-rows");
    scene.items = only({ earliestDeadline: null }).items; await page.reload(); await expect(detail(page).locator(".affected-products")).toBeVisible(); await expect(detail(page).locator(".task-rows")).toHaveCount(0);
    expect(await measure(".affected-products")).toEqual(withRow);
  });
});
