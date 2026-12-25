import { expect, test } from "@playwright/test";
import { fixtureApi, homeSummary, problem, products } from "./fixtures.ts";

test("보낼 발주에서 선택한 상품의 같은 홈 기준 상세를 읽고 상품을 바꾸면 새 범위로 조회한다", async ({ page }) => {
  await fixtureApi(page);
  const requests: URL[] = [];
  await page.route("**/v1/home/products/*/dispatches?*", async route => {
    const url = new URL(route.request().url()); requests.push(url);
    const id = url.pathname.split("/")[4]!;
    await route.fulfill({ json: { snapshot: homeSummary.snapshot, snapshotAsOf: homeSummary.asOf, valueAsOf: homeSummary.asOf,
      productName: products.find(product => product.id === id)!.name, coverage: "complete", items: [{ batchId: `batch-${id}`, salesOptionId: `option-${id}`,
        salesOptionName: "기본 옵션", supplierId: "supplier", supplierName: "합성 공급처", scheduledAt: homeSummary.asOf, deliveredAt: null,
        mode: "review", route: "manual", group: "overdue", orderCount: 1, quantity: 2 }] } });
  });
  await page.goto("/?homeFilter=today_dispatch");
  await page.getByRole("link", { name: new RegExp(products[0]!.name) }).first().click();
  await expect(page.getByRole("region", { name: "선택한 상품 발주 내역" })).toContainText(products[0]!.name);
  await expect(page.getByRole("region", { name: "선택한 상품 발주 내역" })).toContainText("보낼 주문 1건(2개)");
  await page.getByRole("link", { name: new RegExp(products[1]!.name) }).first().click();
  await expect(page.getByRole("region", { name: "선택한 상품 발주 내역" })).toContainText(products[1]!.name);
  expect(requests.map(url => url.searchParams.get("homeSnapshot"))).toEqual([homeSummary.snapshot, homeSummary.snapshot]);
  expect(requests[0]!.pathname).not.toBe(requests[1]!.pathname);
});

test("선택 상품의 빈 결과·미확인·실패와 기존 상품 상세를 구분한다", async ({ page }) => {
  await fixtureApi(page);
  let state: "empty" | "partial" | "error" = "empty";
  await page.route("**/v1/home/products/*/dispatches?*", route => state === "error" ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })
    : route.fulfill({ json: { snapshot: homeSummary.snapshot, snapshotAsOf: homeSummary.asOf, valueAsOf: homeSummary.asOf,
      productName: products[0]!.name, coverage: state === "empty" ? "complete" : "partial", items: [] } }));
  await page.goto(`/?homeFilter=today_dispatch&product=${products[0]!.id}`);
  await expect(page.getByText("보낼 발주와 오늘 보낸 발주가 없어요", { exact: true })).toBeVisible();
  state = "partial"; await page.reload();
  const detail = page.getByRole("region", { name: "선택한 상품 발주 내역" });
  await expect(detail.getByText("발주를 다 확인하지 못했어요", { exact: true })).toBeVisible();
  await expect(detail).not.toContainText("없어요");
  state = "empty"; await detail.getByRole("button", { name: "다시 확인하기", exact: true }).click();
  await expect(detail.getByText("보낼 발주와 오늘 보낸 발주가 없어요", { exact: true })).toBeVisible();
  state = "error"; await page.reload();
  await expect(page.locator(".read-status[role=alert]")).toContainText("상품 발주 내역");
  await page.goto(`/?homeFilter=urgent&product=${products[0]!.id}`);
  await expect(page.getByRole("navigation", { name: "이 상품 바로가기" })).toBeVisible();
});
