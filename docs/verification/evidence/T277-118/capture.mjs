// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-118/capture.mjs <이름표> <출력 폴더>
// 합성 fixture만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { fixtureApi, homeSummary, products } from "../../../../tests/e2e/fixtures.ts";
import { dispatchPage } from "../../../../packages/server/test/fixtures/home-filter.ts";

const [label, output] = process.argv.slice(2);
if (!label || !output) throw new Error("이름표와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const buildFile = new URL("../../../../apps/web/.next/BUILD_ID", import.meta.url);
const source = {
  label, head: git("rev-parse", "HEAD"), base: git("rev-parse", "origin/main"),
  dirty: git("status", "--porcelain", "--", "apps", "design", "scripts") !== "",
  buildId: (await readFile(buildFile, "utf8")).trim(), buildAt: (await stat(buildFile)).mtime.toISOString(), startedAt: new Date().toISOString(),
};
const known = value => ({ value, state: "known", asOf: homeSummary.asOf, stale: false });
const dispatch = dispatchPage().items[0];
const taskRow = (id, kind, group, displayName, extra = {}) => ({ id, kind, group, displayName, representativeProductId: "product-1", productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, ...extra });
const rows = {
  view: "rows", snapshot: homeSummary.snapshot, asOf: homeSummary.asOf, filter: "all", coverage: "complete", total: known(7),
  groupCounts: { shipping_deadline: known(3), pending_dispatch: known(3), connection_inventory: known(1) },
  dispatchFold: { foldedBatchCount: 2, overdueBatchCount: 0, earliestScheduledAt: dispatch.scheduledAt, sameScheduledAt: true, hasUrgent: false },
  items: [
    taskRow("t1", "product", "shipping_deadline", products[0].name, { urgent: true }), taskRow("t2", "product", "shipping_deadline", products[3].name, { urgent: true, representativeProductId: "product-4", taskCount: 2 }),
    taskRow("t3", "dispatch", "pending_dispatch", dispatch.supplierName, { representativeProductId: null, productCount: 0, dispatch }),
    taskRow("t4", "product", "connection_inventory", products[1].name, { representativeProductId: "product-2" }),
  ], hasMore: false, nextCursor: null,
};
const scenes = [["home", "/"], ["home-tasks", "/"], ["home-product", "/?product=product-1"], ["products", "/products"], ["product-detail", "/products/product-1"], ["sales-orders", "/sales/orders"], ["settings-connections", "/settings/connections"]];
// 초점 장면: 키보드로 들어온 뒤 그 요소에 초점을 둔다. 1440에서만 찍는다.
const focusScenes = [["focus-menu", "/products", ".menu-link >> nth=0"], ["focus-row", "/products", ".product-index-row >> nth=1"], ["focus-summary", "/", ".metric-choice >> nth=1"], ["focus-search", "/products", ".product-search input"]];
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]];
const boxes = [".work-menu-slot", ".work-menu", ".wordmark", ".menu-link", ".section-menu a", ".menu-icon", ".product-index", ".index-heading", ".product-search input", ".product-search button", ".product-index-row", ".product-text strong", ".unrelated-tasks", ".work-area", ".work-heading", "h1", ".metric-header", ".metric-value", ".metric-label", ".product-heading", ".product-shortcuts a", ".primary-action", ".home-sales table", ".connection-status", ".read-list"];
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], errors = [];
try {
  // 네 쪽씩 동시에 찍는다. 쪽마다 따로 열어 서로 영향을 주지 않는다.
  const jobs = [...scenes.flatMap(([name, path]) => sizes.map(([width, height]) => ({ name, path, width, height }))), ...focusScenes.map(([name, path, focus]) => ({ name, path, focus, width: 1440, height: 900 }))];
  const order = jobs.map(job => `${job.name}-${job.width}`);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, path, focus, width, height } = job;
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    await fixtureApi(page);
    if (name === "home-tasks") await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") === "rows" ? route.fulfill({ json: rows }) : route.fallback());
    await page.goto(web.url + path);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    if (focus) { await page.keyboard.press("Tab"); await page.locator(focus).focus(); }
    observations.push({ name, width, height, ...focus && { focus: await page.evaluate(() => { const { outlineWidth, outlineStyle, outlineColor, outlineOffset } = getComputedStyle(document.activeElement); return [document.activeElement.className || document.activeElement.tagName, outlineWidth, outlineStyle, outlineColor, outlineOffset]; }) }, ...await page.evaluate(selectors => ({
      scrollWidth: document.documentElement.scrollWidth,
      detailOverflow: (el => el && el.scrollWidth - el.clientWidth)(document.querySelector(".work-area")),
      boxes: Object.fromEntries(selectors.map(selector => [selector, [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length).slice(0, 5).map(el => { const { x, y, width, height } = el.getBoundingClientRect(); return [x, y, width, height].map(value => Math.round(value * 10) / 10); })])),
    }), boxes) });
    await page.screenshot({ path: join(output, `${name}-${width}.png`) });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, overflow: observations.filter(item => item.name === "home" || item.name === "products").map(item => [item.name, item.width, item.scrollWidth]) }));
} finally { await browser.close(); await web.close(); }
