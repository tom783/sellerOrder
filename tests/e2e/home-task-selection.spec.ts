import { expect, test, type Page } from "@playwright/test";
import { connectionRequired, unlinkedCancel, unlinkedReturn, unlinkedClaimRow } from "./task-kind-data.ts";
import { cancelRow, listApi, now, unlinkedSaleRow } from "./task-list-data.ts";
import { problem } from "./fixtures.ts";
import { taskIdentity, taskKey, unlinkedTaskDetailKey } from "../../apps/web/app/_shell/home/task-rows.ts";

const rawName = "합성 원문 홍사과 5kg";
const target = { ...connectionRequired.target,
  listingIdentity: { kind: "product_name" as const, externalProductId: null, productNameRaw: rawName, optionText: " 5kg " } };
const required = { ...connectionRequired, target, badgeKind: "connection_required" as const };
const checked = { ...required, badgeKind: "connection_check" as const };
const checkedKey = taskKey(checked)!;
const checkedRow = { ...unlinkedSaleRow, target, optionName: target.listingIdentity.optionText, displayName: rawName, badge: { ...unlinkedSaleRow.badge!, kind: "connection_check" as const } };
const path = (key = checkedKey) => `/?task=${encodeURIComponent(key)}`;
const picked = (url: string) => new URL(url).searchParams.has("taskSelection");
const gone = "보던 할 일은 처리됐거나 없어졌어요";
const nextProduct = cancelRow.displayName;
const detailPanel = (page: Page) => page.locator(".home-product-detail");

test("sale 주소는 연결 확인만, unlinked-task 주소는 연결 필요도 열고 초기 자원에 Referer를 보내지 않는다", async ({ page }) => {
  const live = await listApi(page, { items: [checkedRow, cancelRow], tasks: [checked] });
  const assets: { type: string; referer: string | null }[] = [];
  const reads: string[] = [];
  page.on("requestfinished", async request => {
    if (["font", "stylesheet"].includes(request.resourceType())) {
      assets.push({ type: request.resourceType(), referer: await request.headerValue("referer") });
    }
  });
  page.on("request", request => { if (picked(request.url())) reads.push(new URL(request.url()).searchParams.get("taskSelection")!); });
  const detail = page.locator(".home-product-detail");
  const response = await page.goto(path());
  expect(await response?.headerValue("referrer-policy")).toBe("no-referrer");
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(rawName);
  await page.waitForLoadState("networkidle");
  await expect.poll(() => new Set(assets.map(asset => asset.type)).size).toBe(2);
  expect(assets.every(asset => asset.referer === null)).toBe(true);
  expect(reads).toHaveLength(1);
  expect(JSON.parse(reads[0]!)).toEqual({ kind: "processing_target", processingAction: "mapping", target });

  live.tasks = [required];
  live.items = [{ ...checkedRow, badge: { ...checkedRow.badge, kind: "connection_required" } }, cancelRow];
  await page.goto(path());
  await expect.poll(() => reads.length).toBe(2);
  await expect(page).toHaveURL(url => !url.searchParams.has("task"));
  await expect(detail.getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
  await page.goto(path(unlinkedTaskDetailKey(required)));
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(rawName);
  expect(new URL(page.url()).searchParams.has("taskSelection")).toBe(false);
});

for (const width of [1440, 390]) test(`연결 확인을 보는 중 연결 필요로 바뀌면 빈 상세를 남기지 않는다 (${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const live = await listApi(page, { items: [checkedRow, cancelRow], tasks: [checked], unknownRow: true });
  await page.goto(path());
  await expect(detailPanel(page).getByRole("heading", { name: rawName, level: 1 })).toBeVisible();
  Object.assign(live, { tasks: [required], snapshot: "changed-badge", asOf: "2026-12-24T05:30:00Z",
    items: [{ ...checkedRow, badge: { ...checkedRow.badge, kind: "connection_required" } }, cancelRow] });
  await page.getByRole("button", { name: /다시 확인하기$/ }).first().click();
  await expect(page).toHaveURL(url => !url.searchParams.has("task"));
  if (width === 390) await expect(detailPanel(page)).toHaveCount(0);
  else await expect(detailPanel(page).getByRole("heading", { name: nextProduct, level: 1 })).toBeVisible();
  await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
});

test("클레임 줄을 모두 접은 뒤 마지막 일까지 끝나면 알리고 다음 줄을 연다", async ({ page }) => {
  const live = await listApi(page, { items: [{ ...unlinkedClaimRow, taskCount: 2 }, cancelRow], tasks: [unlinkedReturn, unlinkedCancel], unknownRow: true });
  await page.goto(path(taskKey({ ...unlinkedCancel, badgeKind: undefined })!));
  await detailPanel(page).locator(".task-fold button[aria-expanded=true]").click();
  await expect(detailPanel(page).locator(".task-fold button[aria-expanded=true]")).toHaveCount(0);
  const errors = await page.evaluateHandle(() => {
    const seen: string[] = [];
    const target = document.querySelector(".home-product-detail")!;
    new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.textContent?.includes("할 일을 확인하지 못했어요")) seen.push(node.textContent);
      }
    }).observe(target, { subtree: true, childList: true });
    return seen;
  });
  Object.assign(live, { tasks: [], snapshot: "claims-done", asOf: "2026-12-24T05:30:00Z", items: [cancelRow] });
  await page.getByRole("button", { name: /다시 확인하기$/ }).first().click();
  await expect(page.getByText(gone, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has("task"));
  await expect(detailPanel(page).getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  expect(await errors.jsonValue()).toEqual([]);
});

for (const length of [200, 201]) test(`판매처 상품명 ${length}자도 미연결 클레임 상세를 연다`, async ({ page }) => {
  const listing = { ...unlinkedCancel.listing!, listingIdentity: { kind: "product_name" as const, externalProductId: null, productNameRaw: "가".repeat(length), optionText: "2kg" } };
  const task = { ...unlinkedCancel, listing };
  await listApi(page, { items: [{ ...unlinkedClaimRow, listing }, cancelRow], tasks: [task] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const reads: boolean[] = [];
  page.on("request", request => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/v1/home/tasks" && searchParams.get("scope") === "all" && !searchParams.has("view") && !searchParams.has("productId")) reads.push(picked(request.url()));
  });
  await page.locator(".task-row").first().click();
  await expect(page).toHaveURL(url => url.searchParams.get("task") === taskKey({ ...task, badgeKind: undefined }));
  await expect(detailPanel(page).getByText("TS-100244", { exact: true })).toBeVisible();
  expect(reads).toEqual([length === 200]);
});

test("201자 연결 확인의 부재와 재등장은 전체 처리 줄로 확인한다", async ({ page }) => {
  const listingIdentity = { ...target.listingIdentity, productNameRaw: "가".repeat(201) };
  const task = { ...checked, target: { ...target, listingIdentity } };
  const row = { ...checkedRow, target: task.target, displayName: listingIdentity.productNameRaw };
  const live = await listApi(page, { items: [row, cancelRow], tasks: [task], unknownRow: true });
  const reads: { snapshot: string | null; selected: boolean }[] = [];
  page.on("request", request => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === "/v1/home/tasks" && searchParams.get("scope") === "all" && !searchParams.has("view") && !searchParams.has("productId")) {
      reads.push({ snapshot: searchParams.get("homeSnapshot"), selected: picked(request.url()) });
    }
  });
  await page.goto(path(taskKey(task)!));
  await expect(detailPanel(page).getByRole("heading", { level: 1 })).toHaveText(listingIdentity.productNameRaw);
  const retry = page.getByRole("button", { name: /다시 확인하기$/ }).first();
  Object.assign(live, { items: [cancelRow], tasks: [], snapshot: "long-sale-gone", asOf: "2026-12-24T05:30:00Z" });
  await retry.click();
  await expect(page.getByText(gone, { exact: true })).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has("task"));
  await expect(detailPanel(page).getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  expect(reads.filter(read => read.snapshot === "long-sale-gone")).toHaveLength(2);

  Object.assign(live, { items: [row, cancelRow], tasks: [task], snapshot: "long-sale-returned", asOf: "2026-12-24T05:40:00Z" });
  await retry.click();
  await expect.poll(() => reads.some(read => read.snapshot === "long-sale-returned")).toBe(true);
  await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
  expect(reads.every(read => !read.selected)).toBe(true);
});

test("다른 미연결 줄에 있는 일을 가리킨 주소를 다시 읽는 동안 안내를 하나만 보인다", async ({ page }) => {
  const live = await listApi(page, { items: [checkedRow, unlinkedClaimRow, cancelRow], tasks: [checked, unlinkedCancel] });
  await page.goto(`${path()}&taskDetail=${encodeURIComponent(taskIdentity(unlinkedCancel))}`);
  const detail = detailPanel(page);
  const incomplete = detail.getByText("할 일을 다 확인하지 못했어요", { exact: true });
  await expect(incomplete).toBeVisible();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*taskSelection=*", async route => { await held; await route.fallback(); });
  live.snapshot = "retry-task-address";
  try {
    await detail.getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(detail.getByText("할 일을 확인하고 있어요", { exact: true })).toBeVisible();
    await expect(incomplete).toHaveCount(0);
    await expect(detail.getByRole("button", { name: /다시 확인하기$/ })).toHaveCount(0);
  } finally { release(); }
});

test("홈 기준의 수명이 지나면 여러 번 복구하고 막 읽은 기준 연쇄 거절은 멈춘다", async ({ page }) => {
  const another = { ...checked, target: { ...target, listingIdentity: { ...target.listingIdentity, productNameRaw: "합성 원문 배" } } };
  const live = await listApi(page, { items: [checkedRow], tasks: [checked, another] });
  await page.clock.setFixedTime(new Date(now));
  let summaries = 0;
  const blocked = new Set<number>(), requests: string[] = [];
  await page.route("**/v1/home/summary", route => { live.snapshot = `home-${++summaries}`; return route.fallback(); });
  await page.route("**/v1/home/tasks?*taskSelection=*", route => {
    const basis = new URL(route.request().url()).searchParams.get("homeSnapshot")!;
    requests.push(basis);
    if (blocked.has(Number(basis.slice(5)))) return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
    return route.fallback();
  });
  await page.goto(path());
  const title = page.locator(".home-product-detail h1");
  await expect(title).toHaveText(rawName);
  const start = Date.parse(now);
  for (const [index, key] of [taskKey(another)!, checkedKey, taskKey(another)!].entries()) {
    await page.clock.setFixedTime(new Date(start + index * 901_000));
    blocked.add(index + 1);
    await page.evaluate(url => history.pushState(null, "", url), path(key));
    await expect.poll(() => summaries).toBe(index + 2);
    await expect(title).toHaveText(index % 2 ? rawName : "합성 원문 배");
  }
  await page.clock.setFixedTime(new Date(start + 3 * 901_000));
  blocked.add(4); blocked.add(5);
  await page.evaluate(url => history.pushState(null, "", url), path());
  await expect(page.locator(".home-product-detail")).toContainText("할 일을 확인하지 못했어요");
  expect(summaries).toBe(5);
  expect(requests).toEqual(["home-1", "home-1", "home-2", "home-2", "home-3", "home-3", "home-4", "home-4", "home-5"]);
});

test("재시작 전에 요청한 늦은 응답은 새 기준의 상세를 바꾸지 않는다", async ({ page }) => {
  const live = await listApi(page, { items: [checkedRow], tasks: [checked] });
  let summaries = 0, release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/summary", route => { live.snapshot = `home-${++summaries}`; return route.fallback(); });
  const initial = page.waitForRequest(request => picked(request.url()));
  await page.route("**/v1/home/tasks?*view=rows*", async route => {
    if (new URL(route.request().url()).searchParams.get("homeSnapshot") !== "home-1") return route.fallback();
    await initial;
    return route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) });
  });
  await page.route("**/v1/home/tasks?*taskSelection=*", async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("homeSnapshot") !== "home-1") return route.fallback();
    await slow;
    return route.fulfill({ json: { items: [], taskSelection: JSON.parse(params.get("taskSelection")!), snapshot: "home-1", asOf: now, filter: "all", scope: "all", category: null,
      coverage: "complete", total: { state: "known", value: 0, asOf: now, stale: false }, hasMore: false, nextCursor: null } }).catch(() => {});
  });
  try {
    await page.goto(path());
    await expect(page.locator(".home-product-detail h1")).toHaveText(rawName);
    expect(summaries).toBe(2);
  } finally { release(); }
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".home-product-detail h1")).toHaveText(rawName);
  await expect(page).toHaveURL(/task=/);
});
