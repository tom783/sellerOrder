// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-232/capture.mjs <이름표> <출력 폴더>
// 합성 fixture만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다.
// 다른 커밋의 .next를 옮겨 놓고 찍을 때는 SOURCE_HEAD에 그 커밋을 적는다(README의 "앞").
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { allSent, counts, dispatchApi, dispatchProducts, file, nothingRead, overdue, productDispatches, today, unknownCounts } from "../../../../tests/e2e/dispatch-fixture.ts";
import { problem } from "../../../../tests/e2e/fixtures.ts";

const [label, output] = process.argv.slice(2);
if (!label || !output) throw new Error("이름표와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const buildFile = new URL("../../../../apps/web/.next/BUILD_ID", import.meta.url);
const source = {
  label, head: git("rev-parse", process.env.SOURCE_HEAD ?? "HEAD"), base: git("rev-parse", "origin/main"),
  dirty: !process.env.SOURCE_HEAD && git("status", "--porcelain", "--", "apps", "design", "scripts") !== "",
  buildId: (await readFile(buildFile, "utf8")).trim(), buildAt: (await stat(buildFile)).mtime.toISOString(), startedAt: new Date().toISOString(),
};
const known = value => ({ value, state: "known", asOf: counts.asOf, stale: false });
const tasks = { view: "rows", asOf: counts.asOf, filter: "all", coverage: "complete", total: known(3), groupCounts: { pending_dispatch: known(3) }, hasMore: false, nextCursor: null,
  dispatchFold: { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null },
  items: [overdue, today, file].map(dispatch => ({ id: `task-${dispatch.id}`, kind: "dispatch", group: "pending_dispatch", displayName: dispatch.supplierName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, dispatch })) };
const today_dispatch = "/?homeFilter=today_dispatch";
const click = async (page, role, name) => { const target = page.getByRole(role, { name }).first(); if (await target.isVisible()) await target.click(); };
const all = [1440, 1024, 768, 390, 360, 320], two = [1440, 390];
const look = async (page, word) => { const input = page.locator(".home-search input:visible"); await input.fill(word); await input.press("Enter"); await page.waitForTimeout(300); };
const away = async page => { for (const name of ["남은 할 일", "보낼 발주"]) { await page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true }).click(); await page.locator(`button[aria-pressed=true][aria-label="${name}로 상품 거르기"]`).waitFor(); } await page.waitForTimeout(500); };
// 홈 기준이 만료돼 홈부터 다시 읽게 한다.
const expire = async page => { await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }), { times: 1 }); await away(page); };
// ONLY=<이름,이름>을 붙이면 그 장면만 찍는다.
const only = (process.env.ONLY || undefined)?.split(",");
// 이름, 주소, 자료, 그림을 남길 폭, 화면을 연 뒤 하는 일. 넘침은 모든 장면을 여섯 폭에서 잰다.
const scenes = [
  ["dispatch", today_dispatch, {}, all, page => click(page, "button", /^여수예시수산/)],
  ["dispatch-product", `${today_dispatch}&product=product-6`, {}, all],
  ["dispatch-sent", today_dispatch, allSent, all, page => click(page, "button", /^오늘 보낸 발주/)],
  ["dispatch-checking", today_dispatch, { ...nothingRead, check: "checking" }, two],
  ["dispatch-failed", today_dispatch, { ...nothingRead, check: "failed" }, two],
  ["dispatch-first-read", today_dispatch, { dispatches: "wait" }, two],
  ["dispatch-stale", today_dispatch, {}, two, async (page, scene) => { scene.dispatches = "fail"; await away(page); }],
  ["dispatch-stale-home", today_dispatch, {}, two, async (page, scene) => { scene.home = "fail"; await expire(page); }],
  ["dispatch-search-empty", today_dispatch, {}, two, page => look(page, "수박")],
  ["dispatch-partial", today_dispatch, { check: "failed", counts: unknownCounts }, two],
  ["dispatch-partial-checking", today_dispatch, { check: "checking", counts: unknownCounts }, two],
  ["dispatch-partial-search", today_dispatch, { check: "failed", counts: unknownCounts }, two, page => look(page, "수박")],
  ["dispatch-partial-list", today_dispatch, { check: "complete", listCoverage: "partial" }, two],
  ["dispatch-product-partial", `${today_dispatch}&product=product-6`, { product: index => ({ ...productDispatches(index), coverage: "partial" }) }, two],
  ["dispatch-recheck-new", today_dispatch, allSent, two, async (page, scene) => { Object.assign(scene, { check: "checking", counts: unknownCounts, snapshot: "next-snapshot", rows: [{ ...today, includedOrderCount: 7 }], products: [dispatchProducts[2]] }); await expire(page); }],
  ["dispatch-recheck-none", today_dispatch, allSent, two, async (page, scene) => { Object.assign(scene, nothingRead, { check: "checking", snapshot: "next-snapshot" }); await expire(page); }],
  ["dispatch-list-error", today_dispatch, { check: "failed", counts: unknownCounts, list: "fail" }, two],
  ["dispatch-product-sent-unknown", `${today_dispatch}&product=product-6`, { product: index => ({ ...productDispatches(index), items: productDispatches(index).items.map(item => ({ ...item, deliveredAt: null })) }) }, two],
  ["task-row", "/", { tasks: true }, two, async page => { await page.getByRole("link", { name: /^여수예시수산/ }).click(); }],
  ["products", "/products", {}, all], ["product-detail", "/products/product-1", {}, all],
];
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], errors = [];
try {
  const jobs = scenes.filter(([name]) => !only || only.includes(name)).flatMap(([name, path, patch, widths, act]) => all.map(width => ({ name, path, patch, width, act, shot: widths.includes(width) })));
  const order = jobs.map(job => `${job.name}-${job.width}`);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, path, patch: { tasks: rows, ...patch }, width, act, shot } = job;
    // 넓은 폭은 칸 안이 따로 넘어가므로 요약 끝까지 보이게 창을 높인다.
    const page = await browser.newPage({ viewport: { width, height: width < 960 ? 844 : ["dispatch", "dispatch-sent", "dispatch-stale", "dispatch-partial", "dispatch-partial-checking", "dispatch-recheck-new", "dispatch-recheck-none", "dispatch-list-error", "task-row"].includes(name) ? 1500 : 840 } });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    const scene = await dispatchApi(page, patch);
    if (rows) await page.route("**/v1/home/tasks?*", route => { const query = new URL(route.request().url()).searchParams; return query.get("view") === "rows" ? route.fulfill({ json: { ...tasks, snapshot: query.get("homeSnapshot") } }) : route.fallback(); });
    else await page.route("**/v1/home/tasks?*", route => route.fulfill({ status: 400, json: problem("BAD_REQUEST", 400) }));
    await page.goto(web.url + path);
    if (name === "dispatch-first-read") await page.waitForTimeout(1000); else await page.waitForLoadState("networkidle");
    if (act) { await act(page, scene); await page.waitForLoadState("networkidle"); }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400); // 펼침 움직임이 끝난 뒤 찍는다.
    await page.evaluate(() => window.scrollTo(0, 0));
    observations.push({ name, width, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll(".work-surface, .work-list, .work-area, .dispatch-summary, .dispatch-index, .dispatch-skeleton > div, .dispatch-index-skeleton > div, .search-empty, .product-dispatch")].filter(el => el.scrollWidth > el.clientWidth).map(el => el.className) })) });
    if (shot) await page.screenshot({ path: join(output, `${name}-${width}.png`), fullPage: width < 960 && !name.startsWith("product") });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, count: observations.length, overflow: observations.filter(item => item.scrollWidth > item.width || item.overflow.length) }));
} finally { await browser.close(); await web.close(); }
