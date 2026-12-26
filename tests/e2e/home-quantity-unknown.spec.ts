import { expect, test, type Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { asOf, dispatchApi, dispatchProducts, productDispatches, unknownCounts } from "./dispatch-fixture.ts";
import { homeSummary } from "./fixtures.ts";
import { connectionRequired, kindApi, product, soldOutTask } from "./task-kind-data.ts";
import { detailProduct } from "./task-detail-data.ts";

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
  ...connectionRequired, id: "quantity-task", relation: "product",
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

async function taskReply(page: Page, items: S["HomeTask"][], snapshot = homeSummary.snapshot) {
  await page.route("**/v1/home/tasks?*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("view") || params.get("scope") !== "all" || params.has("filter")) return route.fallback();
    return route.fulfill({ json: { items, snapshot, asOf, nextCursor: null, hasMore: false, scope: "all", filter: "all", coverage: "complete",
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
  await page.goto(`${dispatchPath}&product=product-6`);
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
