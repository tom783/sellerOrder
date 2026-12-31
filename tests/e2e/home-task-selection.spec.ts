import { expect, test } from "@playwright/test";
import { connectionRequired } from "./task-kind-data.ts";
import { listApi, now, unlinkedSaleRow } from "./task-list-data.ts";
import { problem } from "./fixtures.ts";
import { taskKey, unlinkedTaskDetailKey } from "../../apps/web/app/_shell/home/task-rows.ts";

const rawName = "합성 원문 홍사과 5kg";
const target = { ...connectionRequired.target,
  listingIdentity: { kind: "product_name" as const, externalProductId: null, productNameRaw: rawName, optionText: " 5kg " } };
const required = { ...connectionRequired, target, badgeKind: "connection_required" as const };
const checked = { ...required, badgeKind: "connection_check" as const };
const checkedKey = taskKey(checked)!;
const checkedRow = { ...unlinkedSaleRow, target, optionName: target.listingIdentity.optionText, displayName: rawName, badge: { ...unlinkedSaleRow.badge!, kind: "connection_check" as const } };
const path = (key = checkedKey) => `/?task=${encodeURIComponent(key)}`;
const picked = (url: string) => new URL(url).searchParams.has("taskSelection");

test("sale 주소는 연결 확인만, unlinked-task 주소는 연결 필요도 열고 초기 자원에 Referer를 보내지 않는다", async ({ page }) => {
  const live = await listApi(page, { items: [checkedRow], tasks: [checked] });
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
  await page.goto(path());
  await expect.poll(() => reads.length).toBe(2);
  await page.waitForLoadState("networkidle");
  await expect(detail.getByRole("heading", { level: 1 })).toHaveCount(0);
  await expect(page.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true })).toHaveCount(0);
  await page.goto(path(unlinkedTaskDetailKey(required)));
  await expect(detail.getByRole("heading", { level: 1 })).toHaveText(rawName);
  expect(new URL(page.url()).searchParams.has("taskSelection")).toBe(false);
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
