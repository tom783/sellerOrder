// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-230/capture.mjs <이름표> <출력 폴더>
// 합성 자료(tests/e2e/task-list-data.ts)만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다.
// 다른 커밋의 .next를 옮겨 놓고 찍을 때는 SOURCE_HEAD에 그 커밋을 적는다(README의 "앞"). ONLY=<이름,이름>을 붙이면 그 장면만 찍는다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { afterDueRow, allRows, batchRow, deadlineRow, due, id, listApi, longRow, manyBatches, productRow, supplierNameRow, tasks, unlinkedClaimRow, unlinkedSaleRow } from "../../../../tests/e2e/task-list-data.ts";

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
const all = [1440, 1024, 768, 390, 360, 320], two = [1440, 390], wide = [1440];
const cell = (page, name) => page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true }).click();
const row = (page, name) => page.locator(".task-row").filter({ hasText: name }).first().click();
const look = async (page, word) => { const input = page.locator(".home-search input:visible"); await input.fill(word); await input.press("Enter"); await page.waitForTimeout(300); };
const items = [deadlineRow, afterDueRow, ...allRows.slice(1), unlinkedClaimRow], many = { items: [deadlineRow, ...manyBatches.map(item => batchRow(item)), ...allRows.slice(4)], rows: manyBatches };
const never = new Promise(() => {});
// 한 상품에 줄이 둘이고, 화면의 첫 줄(안전재고)과 배지 순서의 첫 일(송장 반영 확인)이 다르다.
const twoRows = { items: [productRow(3, "해남 꿀고구마 3kg", "connection_inventory", 729000, { badge: { kind: "low_stock", multipleKinds: false, deadline: null, recommendedOrderQuantity: null } }), productRow(3, "해남 꿀고구마 3kg", "other", 729000, { badge: { kind: "tracking_apply_check", multipleKinds: false, deadline: due("shipping", 26, "18:00") } })], tasks: [tasks.lowStock(3), tasks.applyCheck(3)] };
// 이름, 주소, 자료, 그림을 남길 폭, 화면을 연 뒤 하는 일. 넘침은 모든 장면을 여섯 폭에서 잰다.
const scenes = [
  ["list", "/", { items }, all],
  ["many", "/", many, all],
  ["many-open", "/", many, two, page => page.locator(".task-fold-row").click()],
  ["long", "/", { items: [longRow, ...items] }, all],
  ["urgent", "/?homeFilter=urgent", many, two],
  ["remaining", "/?homeFilter=remaining_todos", many, two],
  ["unrelated", "/", {}, two, page => page.getByRole("button", { name: /^상품과 무관한 할 일/ }).click()],
  ["loading", "/", { hold: never }, all],
  ["search", "/", {}, two, page => look(page, "성주")],
  ["search-empty", "/", {}, two, page => look(page, "수박")],
  ["search-cells", "/", { unrelated: [0, 0] }, wide, async page => { await look(page, "수박"); await cell(page, "남은 할 일"); await page.waitForTimeout(300); await cell(page, "전체 할 일"); }],
  ["partial", "/", { partial: true, check: "failed" }, two],
  ["partial-checking", "/", { partial: true, check: "checking" }, two],
  ["partial-search", "/", { partial: true, check: "failed" }, two, page => look(page, "수박")],
  ["failed", "/", { status: 503 }, two],
  ["expired", "/", { expired: "always" }, two],
  // 지금 서버가 주는 줄이다: 배지가 없고 공급처 할 일과 연결 안 된 클레임의 줄도 없다.
  ["old-badge", "/", { items: allRows.filter(item => item.kind !== "supplier").map(({ badge: _, ...item }) => item) }, all],
  ["row-batch", "/", {}, two, page => row(page, "나주예시농원")],
  ["row-future", "/", { items }, two, page => row(page, "강원예시식품")],
  ["row-order", "/", { items: [deadlineRow, productRow(1, deadlineRow.displayName, "stock_claim", 1248000, { taskCount: 2, urgent: true, badge: { kind: "out_of_stock", multipleKinds: true, deadline: null } })], tasks: [tasks.deadline, tasks.soldOut(), tasks.returned()] }, two, page => page.locator(".task-row").nth(1).click()],
  ["row-default", "/?product=product-3", twoRows, wide], ["row-gone", "/?product=product-3&row=stock_claim", twoRows, wide],
  ["batch-missing", `/?batch=${id(99)}`, {}, two],
  ["nothing-opens", "/", { items: [unlinkedSaleRow, supplierNameRow], unrelated: [0, 0] }, wide],
  ["products", "/products", {}, all], ["product-detail", "/products/product-1", {}, all],
];
const only = (process.env.ONLY || undefined)?.split(",");
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], errors = [];
try {
  const jobs = scenes.filter(([name]) => !only || only.includes(name)).flatMap(([name, path, patch, widths, act]) => all.map(width => ({ name, path, patch, width, act, shot: widths.includes(width) })));
  const order = jobs.map(job => `${job.name}-${job.width}`);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, path, patch, width, act, shot } = job, product = name.startsWith("product");
    // 넓은 폭은 칸 안이 따로 넘어가므로 목록 끝까지 보이게 창을 높인다.
    const page = await browser.newPage({ viewport: { width, height: product ? 840 : width < 960 ? 844 : name === "many-open" ? 2100 : 1600 } });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    if (!product) await listApi(page, patch);
    await page.goto(web.url + path);
    if (name === "loading") await page.waitForTimeout(900); else await page.waitForLoadState("networkidle");
    if (act) { await act(page); if (name !== "loading") await page.waitForLoadState("networkidle"); }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400); // 펼침 움직임이 끝난 뒤 찍는다.
    if (width >= 960 || !act) await page.evaluate(() => window.scrollTo(0, 0));
    observations.push({ name, width, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth,
      overflow: [...document.querySelectorAll(".work-surface, .work-list, .work-area, .task-list, .task-list *, .home-search, .dispatch-summary, .search-empty")].filter(el => el.scrollWidth > el.clientWidth && el.clientWidth > 1 && getComputedStyle(el).display !== "inline").map(el => el.className || el.tagName) })) });
    if (shot) await page.screenshot({ path: join(output, `${name}-${width}.png`), fullPage: width < 960 && !product });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, count: observations.length, overflow: observations.filter(item => item.scrollWidth > item.width || item.overflow.length) }));
} finally { await browser.close(); await web.close(); }
