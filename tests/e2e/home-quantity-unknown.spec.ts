import { expect, test, type Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { asOf, counts, dispatchApi, dispatchProducts, overdue, productDispatches, today, unknownCounts } from "./dispatch-fixture.ts";
import { fixtureProductId, fixtureTaskSelection, homeSummary, problem } from "./fixtures.ts";
import { connectionRequired, kindApi, product, soldOutTask, trackingInput } from "./task-kind-data.ts";
import { detailProduct, fixtureTasksOf } from "./task-detail-data.ts";
import { taskIdentity } from "../../apps/web/app/_shell/home/task-rows.ts";

type S = components["schemas"];
const dispatchPath = "/?homeFilter=today_dispatch";
const firstProduct = dispatchProducts[0]!;
const quantityHelp = "연결한 수량을 확인하지 못했어요. 연결을 해제하고 다시 연결해 주세요";
const missingQuantity = "수량을 확인하지 못해 보내지 않음";
const title = "이번 발주에서 빠진 주문";
const dispatchSummary = (page: Page) => page.getByRole("region", { name: "발주 요약", exact: true });
const excludedGroup = (page: Page) => dispatchSummary(page).locator(".dispatch-group").filter({ has: page.getByRole("heading", { name: new RegExp(`^${title}`) }) });
const productDispatch = (page: Page) => page.getByRole("region", { name: "선택한 상품 발주 내역", exact: true });

const quantityTask = {
  ...connectionRequired, id: fixtureProductId(110), relation: "product",
  products: [product(firstProduct.name, "갓김치 / 2kg", 2, firstProduct.id)],
  detail: { ...connectionRequired.detail, connectionIssue: "quantity_unknown" },
} satisfies S["HomeTask"];
const blocked: S["HomeExcludedOrderRow"] = {
  productId: firstProduct.id, displayName: firstProduct.name, reason: "quantity_unknown", orderCount: 2, taskState: "available", taskId: quantityTask.id,
};
const unlinked: S["HomeExcludedOrderRow"] = {
  productId: null, displayName: "완도 자른 미역 150g", reason: "mapping_required", orderCount: 1, taskState: "available", taskId: connectionRequired.id,
};
const missingSupplier: S["HomeExcludedOrderRow"] = {
  productId: dispatchProducts[1]!.id, displayName: dispatchProducts[1]!.name, reason: "missing_supplier", orderCount: 3, taskState: "uncollected", taskId: null,
};
const unknownExcluded: S["HomeExcludedOrders"] = { state: "uncollected", orderCount: null, omittedOrderCount: null, items: null };
const zeroExcluded: S["HomeExcludedOrders"] = { state: "known", orderCount: 0, omittedOrderCount: 0, items: [] };
const productPath = `/?product=${firstProduct.id}`;
const addressedPath = `${productPath}&taskDetail=${encodeURIComponent(taskIdentity(quantityTask))}`;
const soldOut = { ...soldOutTask, products: quantityTask.products };
const absentMessage = "보던 할 일은 처리됐거나 없어졌어요";

async function taskReply(page: Page, tasks: S["HomeTask"][], snapshot = homeSummary.snapshot) {
  await page.route("**/v1/home/tasks?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("view") || params.get("scope") !== "all" || params.has("filter")) return route.fallback();
    const productId = params.get("productId");
    const { items, taskSelection } = fixtureTaskSelection(params, productId === null ? tasks : fixtureTasksOf(tasks, productId));
    return route.fulfill({ json: { items, taskSelection, snapshot, asOf, ...(productId !== null && { productId }), nextCursor: null, hasMore: false, scope: "all", filter: "all", coverage: "complete",
      total: { value: items.length, asOf, stale: false, state: "known" } } });
  });
}

test("빠진 주문은 COPY 순서로 보이고 클릭한 상품의 해당 할 일이 펼쳐진다", async ({ page }) => {
  await dispatchApi(page, { excluded: { state: "known", orderCount: 6, omittedOrderCount: 0, items: [missingSupplier, blocked, unlinked] } });
  await taskReply(page, [quantityTask, connectionRequired, { ...soldOutTask, products: quantityTask.products }]);
  await page.goto(dispatchPath);
  const group = excludedGroup(page);
  await expect(dispatchSummary(page).getByRole("heading", { level: 3 })).toHaveText([
    "밀린 발주", "오늘 보낼 발주", "저절로 나갈 발주", `${title} 6건`, "내일 이후", "오늘 보낸 발주 · 주문 72건",
  ]);
  await expect(group.locator("li p")).toHaveText(["상품 연결이 안 되어 보내지 않음", missingQuantity, "공급처가 정해지지 않아 보내지 않음"]);
  await expect(group.getByRole("link")).toHaveCount(2);
  await expect(group.getByText(missingSupplier.displayName, { exact: true })).toBeVisible();
  const link = group.getByRole("link", { name: `${firstProduct.name} 주문 2건` });
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^연결 필요 · 1건/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("button", { name: /^품절 · 1건/ })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(quantityHelp, { exact: true })).toBeVisible();
});

test("휴대폰에서는 빠진 주문을 접고, 연결 안 된 상품도 눌러 기존 할 일을 연다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await dispatchApi(page, { excluded: { state: "known", orderCount: 1, omittedOrderCount: 0, items: [unlinked] } });
  await taskReply(page, [connectionRequired]);
  await page.goto(dispatchPath);
  const group = excludedGroup(page);
  const toggle = group.getByRole("button", { name: `${title} 1건 펼치기` });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(group.locator("li")).toHaveCount(0);
  await toggle.click();
  await expect(group.getByRole("button", { name: `${title} 1건 접기` })).toHaveAttribute("aria-expanded", "true");
  await group.getByRole("link", { name: `${unlinked.displayName} 주문 1건` }).click();
  await expect(page.getByText("판매처 상품이 내 상품과 연결되지 않아 발주할 수 없어요", { exact: true })).toBeVisible();
});

test("새 까닭이나 다른 조회 기준의 할 일에도 주문과 수를 남기고, 생략된 수를 따로 보인다", async ({ page }) => {
  const novel = { ...missingSupplier, reason: "later_reason", taskState: "later_state" } as unknown as S["HomeExcludedOrderRow"];
  await dispatchApi(page, { excluded: { state: "known", orderCount: 107, omittedOrderCount: 102, items: [blocked, novel] } });
  await taskReply(page, [quantityTask], "other-snapshot");
  await page.goto(dispatchPath);
  const group = excludedGroup(page);
  await expect(group.getByRole("heading")).toHaveText(`${title} 107건`);
  await expect(group.locator("li")).toHaveText([
    `${blocked.displayName}주문 2건${missingQuantity}`, `${novel.displayName}주문 3건확인 못 함`, "외 주문 102건",
  ]);
  await expect(group.getByRole("link")).toHaveCount(0);
  await expect(dispatchSummary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
});

test("빠진 주문을 못 읽으면 전체 건수를 쓰지 않고 같은 조회의 다시 확인하기를 한 번만 둔다", async ({ page }) => {
  const scene = await dispatchApi(page, { excluded: { state: "uncollected", orderCount: null, omittedOrderCount: null, items: null } });
  await page.goto(dispatchPath);
  const group = excludedGroup(page);
  const retry = dispatchSummary(page).getByRole("button", { name: "보낼 발주 다시 확인하기", exact: true });
  await expect(group.getByRole("heading")).toHaveText(title);
  await expect(group.getByText("이번 발주에서 빠진 주문을 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(1);
  const replied = page.waitForResponse(/\/v1\/home\/dispatches\?/);
  scene.excluded = { state: "known", orderCount: 0, omittedOrderCount: 0, items: [] };
  await retry.click();
  await replied;
  await expect(group).toHaveCount(0);
  await expect(retry).toHaveCount(0);

  scene.excluded = { state: "uncollected", orderCount: null, omittedOrderCount: null, items: null };
  scene.counts = unknownCounts;
  scene.check = "failed";
  await page.reload();
  await expect(group.getByText("이번 발주에서 빠진 주문을 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(dispatchSummary(page).getByText("발주를 다 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(retry).toHaveCount(1);
});

test("첫 조회에서 빠진 주문이 확인된 0건이고 발주서는 읽지 못했으면 빠진 주문 묶음은 숨긴다", async ({ page }) => {
  await dispatchApi(page, { excluded: zeroExcluded, counts: unknownCounts, check: "failed", rows: [] });
  await page.goto(dispatchPath);
  await expect(dispatchSummary(page).getByText("발주를 다 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(excludedGroup(page)).toHaveCount(0);
});

const priorExclusions = [
  ["미확인", unknownExcluded], ["양수", { state: "known", orderCount: 3, omittedOrderCount: 0, items: [missingSupplier] }],
] as const;
for (const [previous, excluded] of priorExclusions) test(`빠진 주문 ${previous}에서 0건으로 바뀌면 발주서만 이전 읽기 결과를 남긴다`, async ({ page }) => {
  const scene = await dispatchApi(page, { excluded: { ...excluded, items: excluded.items && [...excluded.items] }, counts: unknownCounts, check: "failed" });
  await page.goto(dispatchPath);
  const summary = dispatchSummary(page), retry = summary.getByRole("button", { name: "보낼 발주 다시 확인하기", exact: true });
  await expect(excludedGroup(page).getByRole("heading")).toBeVisible();
  scene.excluded = zeroExcluded;
  scene.snapshot = "confirmed-zero";
  scene.rows = [];
  await retry.click();
  await expect(summary.getByText(/에 확인한 내용이에요/)).toBeVisible();
  await expect(summary.getByRole("button", { name: /^여수예시수산/ })).toBeVisible();
  await expect(excludedGroup(page)).toHaveCount(0);
  await expect(retry).toHaveCount(1);

  // 다시 읽는 동안에도 한 번 확인한 0건을 예전 빠진 주문으로 되돌리지 않는다.
  scene.dispatches = "wait";
  await retry.click();
  await expect(summary.getByRole("button", { name: /^여수예시수산/ })).toBeVisible();
  await expect(excludedGroup(page)).toHaveCount(0);
});

for (const expires of [true, false]) test(expires ? "다음 발주 기준이 새 기준에서도 만료되면 홈 다시 확인을 하나만 둔다" : "다음 발주만 읽지 못했으면 그 쪽만 다시 시도한다", async ({ page }) => {
  const scene = await dispatchApi(page, { excluded: unknownExcluded });
  const requests: string[] = [];
  const homeRequests: string[] = [];
  let nextFailed = true;
  await page.route("**/v1/home/summary", route => {
    homeRequests.push(scene.snapshot);
    return route.fallback();
  });
  await page.route("**/v1/home/dispatches?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const snapshot = params.get("homeSnapshot")!;
    if (params.has("cursor")) {
      requests.push(snapshot);
      if (nextFailed) {
        if (expires && requests.length === 1) scene.snapshot = "after-cursor-refresh";
        return route.fulfill({ status: expires ? 410 : 503, json: expires ? problem("CURSOR_EXPIRED", 410) : problem("TEMPORARILY_UNAVAILABLE", 503, true) });
      }
    }
    return route.fulfill({ json: { items: params.has("cursor") ? [today] : [overdue], nextCursor: params.has("cursor") ? null : "next",
      hasMore: !params.has("cursor"), snapshot, asOf, coverage: "complete", pendingDispatch: counts, excludedOrders: unknownExcluded } });
  });
  await page.goto(dispatchPath);
  const summary = dispatchSummary(page), more = summary.getByRole("button", { name: "발주 더 보기", exact: true });
  const homeRetry = summary.getByRole("button", { name: "보낼 발주 다시 확인하기", exact: true });
  const nextRetry = summary.getByRole("button", { name: "다시 시도", exact: true });
  await more.click();
  if (expires) {
    await expect.poll(() => homeRequests).toEqual([homeSummary.snapshot, "after-cursor-refresh"]);
    await more.click();
    await expect(summary.getByText(/^다음 발주 ·/)).toBeVisible();
    await expect(homeRetry).toHaveCount(1);
    await expect(nextRetry).toHaveCount(0);
    expect(requests).toEqual([homeSummary.snapshot, "after-cursor-refresh"]);
    await homeRetry.click();
    await expect.poll(() => homeRequests).toHaveLength(3);
  } else {
    await expect(nextRetry).toBeVisible();
    await expect(homeRetry).toHaveCount(1);
    nextFailed = false;
    await nextRetry.click();
    await expect(summary.getByRole("button", { name: /^나주예시농원/ })).toBeVisible();
    expect(homeRequests).toEqual([homeSummary.snapshot]);
    expect(requests).toEqual([homeSummary.snapshot, homeSummary.snapshot]);
  }
});

test("주소로 지정한 할 일을 다음 쪽에서 찾을 때까지 다른 일을 열지 않는다", async ({ page }) => {
  await kindApi(page, { tasks: [soldOut, quantityTask], pageSize: 1, product: detailProduct({ name: firstProduct.name }) });
  let release!: () => void;
  let requested = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*cursor=1*", async route => { requested = true; await gate; await route.fallback(); });
  await page.goto(addressedPath);
  try {
    await expect.poll(() => requested).toBe(true);
    await expect(page.locator(".home-product-detail").getByText("할 일을 확인하고 있어요")).toBeVisible();
    await expect(page.getByRole("region", { name: "할 일 표시줄" }).locator("[aria-current=true]")).toHaveCount(0);
    await expect(page.locator(".task-reason")).toHaveCount(0);
    await expect(page.getByText(absentMessage, { exact: true })).toHaveCount(0);
  } finally { release(); }
  await expect(page.getByText(quantityHelp, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^품절 · 1건/ })).toHaveAttribute("aria-expanded", "false");
});

for (const width of [1440, 390]) test(`사라진 할 일의 주소는 ${width}에서 해당 상품 목록으로 돌아가 사용자가 다음 일을 고른다`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await kindApi(page, { tasks: [soldOut], product: detailProduct({ name: firstProduct.name }) });
  await page.goto(addressedPath);
  const list = page.getByRole("region", { name: "할 일 표시줄" }), detail = page.getByRole("region", { name: "선택한 상품", exact: true });
  const status = list.getByRole("status").filter({ hasText: absentMessage });
  await expect(page).toHaveURL(new RegExp(`${productPath.replace("?", "\\?")}$`));
  await expect(status).toHaveCount(1);
  await expect(list.locator("[aria-current=true]")).toHaveCount(0);
  const fold = detail.getByRole("button", { name: /^품절 · 1건/ });
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(detail.locator(".task-reason")).toHaveCount(0);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(status).toHaveCount(0);
});

test("부분 조회에서 없던 일은 전체를 읽은 뒤에만 사라졌다고 알리고, 같은 상품에 일이 없으면 전체 목록만 보인다", async ({ page }) => {
  const other = dispatchProducts[1]!;
  const live = await kindApi(page, { tasks: [{ ...soldOut, products: [product(other.name, null, 1, other.id)] }],
    coverage: "partial", product: detailProduct({ name: firstProduct.name }) });
  await page.goto(addressedPath);
  const list = page.getByRole("region", { name: "할 일 표시줄" }), detail = page.getByRole("region", { name: "선택한 상품", exact: true });
  const status = list.getByRole("status").filter({ hasText: absentMessage });
  const retry = detail.getByRole("button", { name: "열어 둔 할 일 다시 확인하기", exact: true });
  await expect(retry).toBeVisible();
  await expect(status).toHaveCount(0);
  await expect(detail.locator(".task-reason")).toHaveCount(0);
  live.coverage = "complete";
  live.snapshot = "confirmed-missing-task";
  await retry.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(status).toHaveCount(1);
  await expect(list.locator(".task-group")).not.toHaveCount(0);
  await expect(list.locator("[aria-current=true]")).toHaveCount(0);
  await expect(detail).toHaveCount(0);
});

test("조회에 실패했거나 지정한 일이 다른 상품에 있으면 사라졌다고 알리지 않고 다시 확인하게 한다", async ({ page }) => {
  const other = dispatchProducts[1]!;
  const live = await kindApi(page, { failed: true, tasks: [soldOut, { ...quantityTask, products: [product(other.name, null, 1, other.id)] }],
    product: detailProduct({ name: firstProduct.name }) });
  const detail = page.getByRole("region", { name: "선택한 상품", exact: true });
  const retry = detail.getByRole("button", { name: "열어 둔 할 일 다시 확인하기", exact: true });
  await page.goto(addressedPath);
  await expect(detail.getByText("할 일을 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(page.getByText(absentMessage, { exact: true })).toHaveCount(0);

  live.failed = false;
  live.snapshot = "task-found-outside-product";
  await retry.click();
  await expect(detail.getByText("할 일을 다 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => url.searchParams.has("taskDetail"));
  await expect(page.getByText(absentMessage, { exact: true })).toHaveCount(0);
  await expect(detail.locator(".task-reason")).toHaveCount(0);

  live.tasks = [soldOut, quantityTask];
  live.snapshot = "task-found-in-product";
  await retry.click();
  await expect(detail.getByText(quantityHelp, { exact: true })).toBeVisible();
});

test("사라진 할 일의 주소를 다시 열고 되돌아갈 때는 이번 조회에서 정한 목록을 보인다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [soldOut, quantityTask], product: detailProduct({ name: firstProduct.name }) });
  await page.goto(addressedPath);
  await expect(page.getByText(quantityHelp, { exact: true })).toBeVisible();
  await page.goto("/products");
  live.tasks = [soldOut];
  live.snapshot = "task-removed-while-away";
  await page.goBack();
  await expect(page).toHaveURL(url => url.search === `?product=${firstProduct.id}`);
  await expect(page.getByText(absentMessage, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^품절 · 1건/ })).toHaveAttribute("aria-expanded", "false");
  await page.goForward();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByText(absentMessage, { exact: true })).toHaveCount(0);
});

test("목록을 다시 읽어도 사라진 할 일 안내를 한 번만 유지하고 사용자가 고른 일을 펼친다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [soldOut, { ...trackingInput, products: quantityTask.products }], partialList: true,
    product: detailProduct({ name: firstProduct.name }) });
  await page.goto(addressedPath);
  const list = page.getByRole("region", { name: "할 일 표시줄" });
  const status = list.getByRole("status").filter({ hasText: absentMessage });
  await expect(status).toHaveCount(1);
  const announced = await status.elementHandle();
  live.partialList = false;
  live.snapshot = "new-task-list";
  const checked = page.waitForResponse(response => response.url().includes("homeSnapshot=new-task-list"));
  await list.getByRole("button", { name: "할 일 목록 다시 확인하기", exact: true }).click();
  await checked;
  await expect(list.getByRole("button", { name: "할 일 목록 다시 확인하기", exact: true })).toHaveCount(0);
  await expect(status).toHaveCount(1);
  expect(await announced!.evaluate(node => node.isConnected)).toBe(true);
  const tracking = page.getByRole("button", { name: /^송장 입력 · 1건/ });
  const stock = page.getByRole("button", { name: /^품절 · 1건/ });
  await expect(tracking).toHaveAttribute("aria-expanded", "false");
  await expect(stock).toHaveAttribute("aria-expanded", "false");
  await tracking.click();
  await expect(tracking).toHaveAttribute("aria-expanded", "true");
  await expect(stock).toHaveAttribute("aria-expanded", "false");
  await expect(status).toHaveCount(0);
});

test("휴대폰에서 사라진 할 일의 상품 선택을 풀면 전체 목록에 안내를 유지한다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await kindApi(page, { tasks: [soldOut], product: detailProduct({ name: firstProduct.name }) });
  await page.goto(addressedPath);
  const list = page.getByRole("region", { name: "할 일 표시줄" });
  const status = list.getByRole("status").filter({ hasText: absentMessage });
  await expect(status).toHaveCount(1);
  await page.getByRole("link", { name: "선택 풀기" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(status).toHaveCount(1);
  await expect(page.getByRole("region", { name: "선택한 상품", exact: true })).toHaveCount(0);
});

test("수량이 알려지지 않은 주문은 상품 내역과 발주서의 합에 수량 확인 못 함을 보인다", async ({ page }) => {
  const scene = await dispatchApi(page, { product: index => {
    const data = productDispatches(index);
    if (index !== 0) return data;
    const first = data.items[0]!;
    return { ...data, coverage: "partial", items: [{ ...first, orderCount: 1, quantity: 4 }, { ...first, salesOptionId: "second", salesOptionName: "갓김치 / 1kg", orderCount: 2, quantity: null }] };
  } });
  await page.goto(dispatchPath);
  await dispatchSummary(page).getByRole("button", { name: /^여수예시수산/ }).click();
  await expect(dispatchSummary(page).locator(".dispatch-overdue .dispatch-products > li")).toHaveText([`${firstProduct.name}주문 3건 · 수량 확인 못 함`, "여수 돌게장 1kg주문 1건 · 1개"]);
  await page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("link", { name: new RegExp(firstProduct.name) }).click();
  await expect(productDispatch(page)).toContainText("보낼 주문 1건(4개)");
  await expect(productDispatch(page)).toContainText("보낼 주문 2건(수량 확인 못 함)");
  await expect(productDispatch(page).getByText("발주를 다 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(productDispatch(page).getByRole("button", { name: "보낼 발주 다시 확인하기", exact: true })).toBeVisible();

  scene.product = index => {
    const data = productDispatches(index);
    return { ...data, coverage: "partial", items: data.items.map(row => ({ ...row, quantity: row.group === "sent_today" ? null : row.quantity })) };
  };
  await page.goto(`${dispatchPath}&product=${fixtureProductId(6)}`);
  await expect(productDispatch(page)).toContainText("보냄 3건(수량 확인 못 함)");
  await expect(productDispatch(page)).not.toContainText(quantityHelp);
});

test("옛 응답과 해석할 수 없는 수량에서도 발주 내역의 주문 수를 유지한다", async ({ page }) => {
  await dispatchApi(page);
  const known = productDispatches(0);
  let quantity: string | undefined;
  await page.route(`**/v1/home/products/${firstProduct.id}/dispatches?*`, route => route.fulfill({ json: {
    ...known, items: known.items.map(item => ({ ...item, quantity })),
  } }));
  for (const value of [undefined, "later_quantity"]) {
    quantity = value;
    await page.goto(`${dispatchPath}&product=${firstProduct.id}`);
    await expect(productDispatch(page)).toContainText("보낼 주문 3건(수량 확인 못 함)");
  }
});

test("연결 필요는 수량 미확인, 옛 서버, null과 새 까닭을 가른다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [quantityTask], product: detailProduct({ name: firstProduct.name, thumbnailUrl: null }) });
  for (const [connectionIssue, text] of [["quantity_unknown", quantityHelp], [undefined, "판매처 상품이 내 상품과 연결되지 않아 발주할 수 없어요"],
    [null, quantityTask.reason], ["later_issue", quantityTask.reason]] as const) {
    live.tasks = [{ ...quantityTask, detail: { ...quantityTask.detail, connectionIssue } }];
    await page.goto(`/?product=${firstProduct.id}`);
    await expect(page.locator(".task-reason")).toHaveText(text);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(firstProduct.name);
    await expect(page.getByText("기다리는 주문", { exact: true })).toBeVisible();
  }
});
