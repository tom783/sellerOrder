import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { openSync, closeSync, mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { A, W, appUrl, info, load, med, origin } from "./lib.mjs";

const { chromium } = createRequire(`${W}/package.json`)("@playwright/test");
const [mode = "measure", variant = "after", db = "nonhome_h"] = process.argv.slice(2);
const owner = info.owners[0];
const productId = execFileSync("psql", ["-XAtd", db, "-c", `select id from products where seller_id='${owner.sellerId}' order by id limit 1`], { encoding: "utf8" }).trim();
assert.match(productId, /^[0-9a-f-]{36}$/);
const paths = [
  { name: "detail", path: `/products/${productId}`, selector: ".product-heading h1", api: `/v1/products/${productId}` },
  { name: "mapping", path: "/products/mapping", selector: '.read-list[aria-label="연결 필요 결과"] li strong', api: "/v1/listing-connection-rows" },
];
const port = 55983;
const base = `http://127.0.0.1:${port}`;
const summary = "/v1/home/summary";
const products = "/v1/products";
const apiPaths = screen => [screen.api, summary, products, "/v1/seller/business-name"];
const auth = `so_session=${owner.token}`;
const log = openSync(`${A}/raw/nonhome-web-${variant}-${db}.log`, "a");
const child = spawn(process.execPath, [`${A}/${variant}/apps/web/server.js`], {
  env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port), DATABASE_URL: appUrl(db), CONSENT_MANIFEST_DIGEST: info.manifestDigest, PUBLIC_ORIGIN: origin },
  stdio: ["ignore", "pipe", log],
});
closeSync(log);
let browser, proxy;
try {
  const started = once(child.stdout, "data").then(async ([first]) => {
    let output = String(first);
    while (!output.includes("Ready")) {
      if (child.exitCode !== null) throw new Error(`웹 서버 종료: ${child.exitCode}`);
      const [chunk] = await once(child.stdout, "data");
      output += String(chunk);
    }
  });
  await Promise.race([started, once(child, "exit").then(([status]) => { throw new Error(`웹 서버 시작 실패 ${status}`); }), delay(8_000, null, { ref: false }).then(() => { throw new Error("웹 서버 준비 시각 초과"); })]);
  assert.equal((await fetch(base + "/health")).status, 200);
  if (mode === "proxy") {
    proxy = http.createServer((req, res) => {
      const upstream = http.request(base + req.url, { method: req.method, headers: { ...req.headers, host: `127.0.0.1:${port}`, cookie: auth } }, reply => {
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      });
      upstream.on("error", err => { res.writeHead(502); res.end(err.message); });
      req.pipe(upstream);
    });
    proxy.listen(55984, "127.0.0.1");
    await once(proxy, "listening");
    console.log(`화면 검사 프록시 준비: http://127.0.0.1:55984`);
    await new Promise(resolve => process.once("SIGTERM", resolve));
  } else {
    browser = await chromium.launch();
    if (mode === "measure") await measure();
    if (mode === "capture") await capture();
    if (mode === "regression") await regression();
  }
} finally {
  await browser?.close();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  if (child.exitCode === null) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
}

async function newContext(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width < 800 });
  await context.addCookies([{ name: "so_session", value: owner.token, url: base }]);
  return context;
}

async function measure() {
  const start = load(), results = [];
  for (const screen of paths) for (let run = 1; run <= 5; run++) {
    const context = await newContext();
    try {
      const page = await context.newPage(), samples = [], responseCodes = new Map();
      page.on("requestfinished", request => {
        const path = new URL(request.url()).pathname;
        if (!apiPaths(screen).includes(path)) return;
        const timing = request.timing();
        samples.push({ path, start: timing.startTime, end: timing.startTime + timing.responseEnd });
      });
      await page.addInitScript(selector => {
        const metric = window.metric = { firstBody: null, paintedBody: null, firstRow: null, clearAt: null, lcp: null, lcpArea: null, bodyLcp: null };
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            metric.lcp = entry.startTime;
            metric.lcpArea = entry.element?.closest(".work-content") ? "body" : entry.element?.closest(".work-list") ? "list" : "shell";
            if (metric.lcpArea === "body" && entry.element?.closest(".product-heading, .read-list")) metric.bodyLcp = entry.startTime;
          }
        }).observe({ type: "largest-contentful-paint", buffered: true });
        const marker = "first-work-content";
        const mark = new MutationObserver(() => {
          const element = document.querySelector(selector);
          if (element) {
            element.setAttribute("elementtiming", marker);
            mark.disconnect();
          }
        });
        mark.observe(document, { childList: true, subtree: true });
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) {
            if (entry.identifier === marker) metric.paintedBody = entry.renderTime || entry.startTime;
          }
        }).observe({ type: "element", buffered: true });
        const visible = element => element && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
        function frame() {
          const now = performance.now();
          if (metric.firstBody === null && visible(document.querySelector(selector))) metric.firstBody = now;
          if (metric.firstRow === null && visible(document.querySelector(".product-index-row"))) metric.firstRow = now;
          const loading = [...document.querySelectorAll('[aria-busy="true"], [role="status"], [class*="skeleton"]')].some(el =>
            visible(el) && (el.getAttribute("aria-busy") === "true" || /불러오는 중|확인하고 있어요/.test(el.textContent) || /skeleton/.test(el.className)));
          if (loading) metric.clearAt = null;
          else if (document.querySelector(".work-list .product-results :is(li, [role=alert], [role=status])")
            && document.querySelector(`${selector}, .work-content [role=alert]`) && metric.clearAt === null) metric.clearAt = now;
          requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      }, screen.selector);
      const responses = apiPaths(screen).map(path => page.waitForResponse(res => new URL(res.url()).pathname === path, { timeout: 35_000 }));
      await page.goto(base + screen.path, { waitUntil: "commit" });
      for (const response of await Promise.all(responses)) responseCodes.set(new URL(response.url()).pathname, response.status());
      await page.waitForFunction(() => window.metric?.clearAt !== null && window.metric?.clearAt !== undefined);
      await page.waitForLoadState("networkidle");
      const { metric, timeOrigin } = await page.evaluate(() => ({ metric: window.metric, timeOrigin: performance.timeOrigin }));
      assert.equal(samples.length, 4);
      samples.forEach(sample => {
        sample.status = responseCodes.get(sample.path);
        sample.start = Math.round(sample.start - timeOrigin);
        sample.end = Math.round(sample.end - timeOrigin);
      });
      results.push({ screen: screen.name, run, ...metric, api: samples.sort((a, b) => a.start - b.start) });
      console.log(variant, db, screen.name, run, Math.round(metric.firstBody), Math.round(metric.firstRow), Math.round(metric.clearAt), Math.round(metric.lcp), metric.lcpArea, samples.filter(sample => sample.status !== 200).map(sample => [sample.path, sample.status]));
    } finally { await context.close(); }
  }
  const end = load();
  writeFileSync(`${A}/raw/nonhome-${variant}-${db}.json`, JSON.stringify({ variant, db, start, end, results }, null, 2) + "\n");
  for (const screen of paths) {
    const runs = results.filter(result => result.screen === screen.name);
    const median = key => Math.round(med(runs.map(run => run[key]).filter(value => value !== null)));
    console.log("중앙값", variant, db, screen.name, { firstBody: median("firstBody"), paintedBody: median("paintedBody"), firstRow: median("firstRow"), clearAt: median("clearAt"), lcp: median("lcp"), load: `${start} → ${end}` });
  }
}

async function capture() {
  const out = `${A}/evidence/captures`;
  mkdirSync(out, { recursive: true });
  for (const screen of paths) {
    for (const [name, width, height] of [["desktop", 1440, 900], ["tablet", 1024, 768], ["mobile", 390, 844], ["narrow", 320, 568]]) {
      if (process.env.DIALOG_ONLY && name !== "mobile") continue;
      const context = await newContext({ width, height });
      try {
        const page = await context.newPage();
        const menu = page.waitForResponse(res => new URL(res.url()).pathname === summary);
        await page.goto(base + screen.path);
        await page.locator(screen.selector).first().waitFor({ state: "visible" });
        await page.locator(".product-index-row").first().waitFor({ state: "attached" });
        assert.equal((await menu).status(), 200);
        await page.waitForLoadState("networkidle");
        if (process.env.DIALOG_ONLY) {
          await page.getByRole("button", { name: /^메뉴/ }).click();
          await page.getByRole("dialog").getByRole("link", { name: /^홈 먼저 확인할 일/ }).waitFor();
          await page.screenshot({ path: `${out}/${variant}-${screen.name}-mobile-menu.png` });
          continue;
        }
        await page.screenshot({ path: `${out}/${variant}-${screen.name}-${name}-top.png` });
        const log = await page.evaluate(() => ({ page: [document.documentElement.scrollWidth, innerWidth], area: [document.querySelector(".work-area").scrollHeight, document.querySelector(".work-area").clientHeight], list: [document.querySelector(".product-results").scrollHeight, document.querySelector(".product-results").clientHeight] }));
        console.log(variant, screen.name, name, log);
        if (name === "desktop") {
          await page.evaluate(() => {
            for (const selector of [".work-area", ".product-results"]) {
              const element = document.querySelector(selector);
              element.scrollTop = element.scrollHeight;
            }
            window.scrollTo(0, document.documentElement.scrollHeight);
          });
          await page.screenshot({ path: `${out}/${variant}-${screen.name}-desktop-bottom.png` });
        }
      } finally { await context.close(); }
    }
  }
}

async function regression() {
  assert.equal(variant, "after");
  const expect = createRequire(`${W}/package.json`)("@playwright/test").expect;
  for (const screen of paths) {
    for (const outcome of ["success", "error", "slow"]) {
      const context = await newContext();
      let releaseBody, releaseList, releaseMenu;
      const bodyGate = new Promise(resolve => { releaseBody = resolve; });
      const listGate = new Promise(resolve => { releaseList = resolve; });
      const menuGate = new Promise(resolve => { releaseMenu = resolve; });
      try {
        const page = await context.newPage();
        const menuHome = page.locator(".work-menu").getByRole("link", { name: /^홈/ });
        const seen = [];
        const isPath = (value, path) => new URL(value).pathname === path;
        await page.route(url => isPath(url, screen.api), async route => {
          seen.push("body"); await bodyGate;
          if (outcome === "error") await route.fulfill({ status: 503, json: { code: "TEMPORARILY_UNAVAILABLE", title: "일시 오류", status: 503, retryable: true } });
          else await route.continue();
        });
        await page.route(url => isPath(url, products), async route => { seen.push("list"); await listGate; await route.continue(); });
        await page.route(url => isPath(url, summary), async route => { seen.push("menu"); await menuGate; await route.continue(); });
        await page.goto(base + screen.path, { waitUntil: "commit" });
        await expect.poll(() => seen).toEqual(["body"]);
        await expect(menuHome).toHaveAccessibleName("홈");
        if (outcome !== "slow") releaseBody();
        await expect.poll(() => seen).toEqual(["body", "list"]);
        if (outcome === "success") {
          await expect(page.locator(screen.selector).first()).toBeVisible();
          mkdirSync(`${A}/evidence/captures`, { recursive: true });
          await page.screenshot({ path: `${A}/evidence/captures/after-${screen.name}-body-before-list.png` });
        }
        if (outcome === "error") await expect(page.locator(".work-content").getByText("정보를 불러오지 못했습니다.")).toBeVisible();
        if (outcome === "slow") await expect(page.locator(".work-content").getByText("불러오는 중입니다.", { exact: false })).toBeVisible();
        await expect(page.locator(".product-index-row")).toHaveCount(0);
        await expect(menuHome).toHaveAccessibleName("홈");
        releaseList();
        await expect.poll(() => seen).toEqual(["body", "list", "menu"]);
        await expect(menuHome).toHaveAccessibleName("홈");
        await expect(page.locator(".urgent-count")).toHaveCount(0);
        const menu = page.waitForResponse(res => isPath(res.url(), summary));
        releaseMenu();
        if (outcome === "slow") releaseBody();
        assert.equal((await menu).status(), 200);
        if (outcome === "slow") await expect(page.locator(screen.selector).first()).toBeVisible();
        console.log(`${screen.name}/${outcome}: 본문 → 목록 → 메뉴 · 대기 중 메뉴 배지 없음`);
      } finally {
        releaseBody(); releaseList(); releaseMenu();
        await context.close();
      }
    }
  }
}
