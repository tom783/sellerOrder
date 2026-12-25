// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-86/capture.mjs <이름표> <출력 폴더>
// 합성 자료만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다. 수는 확정 화면(T236-159·160)과 같게 맞춘다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { fixtureApi, homeSummary, problem, products } from "../../../../tests/e2e/fixtures.ts";
import { dispatchPage, partialSummary, productPage, taskPage, zeroSummary } from "../../../../packages/server/test/fixtures/home-filter.ts";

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
const split = (product, dispatch, connection) => ({ product: known(product), dispatch: known(dispatch), connection: known(connection) });
const filled = (urgent, remaining, dispatch, total, rest) => ({ ...homeSummary, urgent: known(urgent), remainingTodos: known(remaining), unrelatedUrgent: known(1), unrelatedRemaining: known(1),
  remainingByCategory: { preparation: known(remaining - 2), tracking: known(0), connection: known(2), claim: known(0) }, pendingDispatch: { ...homeSummary.pendingDispatch, ...dispatch }, todoBreakdown: split(...total), remainingTodoBreakdown: split(...rest) });
const normal = filled(4, 7, { pendingBatchCount: 3, pendingOrderCount: 13, overdueBatchCount: 1 }, [6, 3, 2], [3, 2, 2]);
const unread = Object.fromEntries(Object.keys(homeSummary.pendingDispatch).filter(key => key.endsWith("Count")).map(key => [key, null]));
const long = filled(1234, 1128, { pendingBatchCount: 128, pendingOrderCount: 1240, overdueBatchCount: 12 }, [2000, 128, 234], [1000, 100, 28]);
const row = (id, group, displayName, index, urgent) => ({ id, kind: "product", group, displayName, representativeProductId: `product-${index}`, productCount: 1, matchedProductName: null, taskCount: 1, urgent, sortRevenue: null });
const dispatch = dispatchPage().items[0];
const all = [row("t1", "shipping_deadline", products[0].name, 1, true), row("t2", "stock_claim", products[3].name, 4, true),
  { id: "t3", kind: "dispatch", group: "pending_dispatch", displayName: dispatch.supplierName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, dispatch },
  row("t4", "connection_inventory", products[1].name, 2, false)];
const rows = (query, summary, partial) => {
  const filter = query.get("filter") ?? "all", q = query.get("q") ?? "";
  const items = summary.urgent.value === 0 ? [] : all.filter(item => (filter === "all" || item.urgent === (filter === "urgent")) && item.displayName.includes(q));
  return { view: "rows", snapshot: homeSummary.snapshot, asOf: homeSummary.asOf, filter, items, hasMore: false, nextCursor: null, dispatchFold: null,
    ...(partial ? { coverage: "partial", total: { value: null, state: "uncollected", asOf: null, stale: true }, groupCounts: null }
      : { coverage: "complete", total: known(items.length), groupCounts: Object.fromEntries(items.map(item => [item.group, known(1)])) }) };
};
// 오른쪽 목록의 합계를 요약과 맞춘다.
const related = (query, summary) => {
  const filter = query.get("filter") ?? "all", data = taskPage(filter, 0, query.get("scope") ?? "all");
  if (summary.taskCoverage !== "complete") return { ...data, items: data.items.slice(0, 1), hasMore: false, nextCursor: null, coverage: "partial", total: { value: null, state: "uncollected", asOf: null, stale: true } };
  const count = filter === "urgent" ? summary.urgent.value : filter === "remaining_todos" ? summary.remainingTodos.value : summary.urgent.value + summary.remainingTodos.value;
  return { ...data, items: data.items.slice(0, count), hasMore: false, nextCursor: null, total: known(count) };
};
// [이름, 주소, 요약 응답, 검색어]. 요약 응답이 null이면 응답을 붙잡아 두고, 숫자면 그 상태로 실패한다.
const scenes = [
  ["home", "/", normal], ["urgent", "/?homeFilter=urgent", normal], ["dispatch", "/?homeFilter=today_dispatch", normal], ["remaining", "/?homeFilter=remaining_todos", normal],
  ["zero", "/", zeroSummary], ["long", "/", long], ["loading", "/", null], ["partial", "/", { ...partialSummary, taskCheckState: "failed", pendingDispatch: normal.pendingDispatch }],
  ["dispatch-unread", "/?homeFilter=today_dispatch", { ...normal, todoBreakdown: undefined, remainingTodoBreakdown: undefined, dispatchCoverage: "uncollected", taskCheckState: "complete", pendingDispatch: { ...normal.pendingDispatch, ...unread, state: "uncollected", asOf: null } }],
  ["failed", "/", 503], ["search-empty", "/?homeFilter=urgent", normal, "없는상품"], ["search-partial", "/", { ...partialSummary, taskCheckState: "failed" }, "없는상품"],
];
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]];
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], errors = [];
try {
  const jobs = scenes.flatMap(([name, path, summary, query]) => sizes.map(([width, height]) => ({ name, path, summary, query, width, height })));
  const order = jobs.map(job => `${job.name}-${job.width}`);
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, path, summary, query, width, height } = job;
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    await fixtureApi(page);
    await page.route("**/v1/home/summary", route => summary === null ? undefined : typeof summary === "number" ? route.fulfill({ status: summary, json: problem("TEMPORARILY_UNAVAILABLE", summary, true) }) : route.fulfill({ json: summary }));
    await page.route("**/v1/home/tasks?*", route => { const params = new URL(route.request().url()).searchParams; return route.fulfill({ json: params.get("view") === "rows" ? rows(params, summary, summary?.taskCoverage === "partial") : related(params, summary) }); });
    await page.route("**/v1/home/dispatches?*", route => { const data = dispatchPage(); const read = summary.pendingDispatch.state === "known"; return route.fulfill({ json: { ...data, pendingDispatch: summary.pendingDispatch, coverage: read ? "complete" : "uncollected", items: data.items.slice(0, summary.pendingDispatch.pendingBatchCount ?? 0), hasMore: false, nextCursor: null } }); });
    if (name === "dispatch-unread") await page.route("**/v1/products?*", route => { const data = productPage("today_dispatch"); return route.fulfill({ json: { ...data, items: [], hasMore: false, nextCursor: null, homeSelection: { ...data.homeSelection, coverage: "uncollected", total: partialSummary.urgent } } }); });
    await page.goto(web.url + path);
    if (summary === null) await page.waitForTimeout(600); else await page.waitForLoadState("networkidle");
    if (query) { const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true }); await input.fill(query); await input.press("Enter"); await page.waitForLoadState("networkidle"); await page.evaluate(() => document.activeElement.blur()); }
    await page.evaluate(() => document.fonts.ready);
    observations.push({ name, width, height, ...await page.evaluate(() => {
      const round = value => Math.round(value * 10) / 10;
      const text = element => { const range = document.createRange(); range.selectNodeContents(element); const { left, right, top, bottom } = range.getBoundingClientRect(); return { left: round(left), right: round(right), middle: round((top + bottom) / 2) }; };
      const box = element => { const { x, y, width, height } = element.getBoundingClientRect(); return [x, y, width, height].map(round); };
      const title = [...document.querySelectorAll(".work-head h1, .work-head .work-title")].find(element => element.getClientRects().length);
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerOverflow: [...document.querySelectorAll(".work-area, .work-list, .metric-header")].map(element => element.scrollWidth - element.clientWidth),
        band: box(document.querySelector(".metric-grid")),
        cells: [...document.querySelectorAll(".metric-header")].map(cell => ({ box: box(cell), label: text(cell.querySelector(".metric-label")), quantity: text(cell.querySelector(".metric-quantity")), ...(cell.querySelector(".metric-note") && { note: text(cell.querySelector(".metric-note")) }) })),
        title: title && { ...text(title), center: round((text(title).left + text(title).right) / 2) },
      };
    }) });
    await page.screenshot({ path: join(output, `${name}-${width}.png`) });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, overflow: observations.filter(item => item.scrollWidth > item.width || item.innerOverflow.some(value => value > 0)).map(item => [item.name, item.width, item.scrollWidth, item.innerOverflow]) }));
} finally { await browser.close(); await web.close(); }
