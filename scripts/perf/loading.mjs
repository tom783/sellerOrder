/* global fetch, window, document, PerformanceObserver, setInterval */
import console from "node:console";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { cp, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { spawn, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { cpus, loadavg, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { URL, fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { withLoadingData } from "./loading-data.mjs";

const origin = "https://loading.invalid";
const repo = fileURLToPath(new URL("../../", import.meta.url));
const { values } = parseArgs({ options: { mode: { type: "string", default: "all" },
  repeats: { type: "string", default: "20" }, "browser-repeats": { type: "string", default: "5" }, out: { type: "string" } } });
if (!["all", "api", "browser"].includes(values.mode)) throw new Error("--mode는 all, api, browser 가운데 하나여야 합니다.");
function repetitions(value) {
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count <= 0) throw new Error("반복 횟수는 양의 정수여야 합니다.");
  return count;
}
const apiRepeats = repetitions(values.repeats), browserRepeats = repetitions(values["browser-repeats"]);
const output = values.out ? resolve(values.out) : await mkdtemp(join(tmpdir(), "sellerorder-loading-"));
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
const revision = git("rev-parse", "HEAD"), dirty = !!git("status", "--porcelain");

execFileSync("pnpm", ["--filter", "@sellerorder/web", "build"], { cwd: repo, stdio: "inherit" });
const next = join(repo, "apps/web/.next"), standalone = join(next, "standalone/apps/web");
await cp(join(next, "static"), join(standalone, ".next/static"), { recursive: true });

async function availablePort() {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((done, reject) => socket.close(error => error ? reject(error) : done()));
  return port;
}

async function withWeb(dataset, manifest, run) {
  const port = await availablePort(), base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [join(standalone, "server.js")], {
    cwd: standalone, stdio: "inherit",
    env: { PATH: process.env.PATH, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port),
      DATABASE_URL: dataset.appUrl, CONSENT_MANIFEST_DIGEST: manifest, PUBLIC_ORIGIN: origin },
  });
  const closed = once(child, "close");
  try {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null) throw new Error("격리 웹 서버가 먼저 끝났습니다.");
      const health = await fetch(base + "/health").catch(() => null);
      if (health?.ok && (await health.json()).service === "web") return await run(base);
      await delay(100);
    }
    throw new Error("격리 웹 서버가 준비되지 않았습니다.");
  } finally { child.kill(); await closed; }
}

async function apiSample(base, owner, path, store = false) {
  const at = performance.now();
  const response = await fetch(base + path, {
    headers: { cookie: `so_session=${owner.token}`, accept: "application/json",
      ...(store ? { origin, "x-csrf-token": owner.csrf, "content-type": "application/json", "idempotency-key": randomUUID() } : {}) },
    ...(store ? { method: "PUT", body: JSON.stringify({ businessName: "합성 상호 " + randomUUID() }) } : {}),
  });
  const body = await response.json().catch(error => { if (response.ok) throw error; return null; });
  return { body, ms: performance.now() - at, status: response.status, ok: response.ok };
}

function requireResponse(path, sample) {
  if (!sample.ok) throw new Error(`${path.split("?")[0]} HTTP ${sample.status} ${sample.body?.code ?? ""}`);
  return sample;
}

async function warmBrowser(base, owner, measured) {
  // Warm the expensive initial requests one at a time so they don't wait on the same session lock.
  const home = "/v1/home/summary";
  const record = (path, { ms, status, body }) => ({ path: path.split("?")[0], ms, status, ...(body?.code ? { code: body.code } : {}) });
  const cold = await apiSample(base, owner, home);
  const warmup = measured.browserWarmup = { coldHome: record(home, cold), requests: [] };
  console.log(`${measured.label} 데우기 전 홈 요약 ${Math.round(cold.ms)}ms · HTTP ${cold.status}`);
  if (!cold.ok && cold.status !== 503) requireResponse(home, cold);
  // A cold 503 can still warm the DB. Give the warm-up two serial attempts, outside the samples.
  let summary;
  for (let attempt = 0; attempt < 2; attempt++) {
    summary = await apiSample(base, owner, home);
    warmup.requests.push(record(home, summary));
    if (summary.ok || summary.status !== 503) break;
    console.warn(`${measured.label} 데우기 ${home} HTTP ${summary.status} · ${Math.round(summary.ms)}ms`);
  }
  requireResponse(home, summary);
  for (const path of ["/v1/products?sort=work_priority&limit=50", "/v1/dashboard"]) {
    const sample = await apiSample(base, owner, path);
    warmup.requests.push(record(path, sample));
    requireResponse(path, sample);
  }
}

async function timeApi(base, owner, dataset) {
  const paths = [
    ["홈 요약", () => "/v1/home/summary"],
    ["할 일 줄", snapshot => `/v1/home/tasks?view=rows&expandDispatch=false&homeSnapshot=${snapshot}`],
    ["할 일", snapshot => `/v1/home/tasks?scope=all&homeSnapshot=${snapshot}`],
    ["발주", snapshot => `/v1/home/dispatches?homeSnapshot=${snapshot}`],
    ["상품 목록", () => "/v1/products?sort=work_priority&limit=100"],
    ["상품 하나", () => `/v1/products/${dataset.product}`],
    ["연결 줄", () => "/v1/listing-connection-rows"],
    ["상품 매출", () => "/v1/home/product-sales?sort=work_priority&limit=100"],
    ["사업자 이름 저장", () => "/v1/seller/business-name", true],
  ];
  const rows = Object.fromEntries(paths.map(([name]) => [name, []]));
  for (let round = 0; round <= apiRepeats; round++) {
    let snapshot;
    for (const [name, path, store] of paths) {
      const requestPath = path(snapshot);
      const { body, ms } = requireResponse(requestPath, await apiSample(base, owner, requestPath, store));
      if (name === "홈 요약") snapshot = body.snapshot;
      rows[name].push(ms);
    }
  }
  return Object.fromEntries(Object.entries(rows).map(([name, [first, ...ms]]) => [name, { first, ms }]));
}

async function timeBrowser(base, owner, dataset, browser, result) {
  const screens = [["홈", "/", ".task-row"], ["상품 연결", "/products/mapping", ".product-results a,.product-results li"],
    ["상품 상세", `/products/${dataset.product}`, ".product-results a,.product-results li"]];
  for (const [name, path, rowSelector] of screens) {
    result[name] = [];
    for (let repeat = 0; repeat < browserRepeats; repeat++) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      try {
        await context.addCookies([{ name: "so_session", value: owner.token, url: base }]);
        const page = await context.newPage(), requests = new Set();
        let lastActivity = Date.now();
        const pathname = request => new URL(request.url()).pathname;
        const api = request => pathname(request).startsWith("/v1/");
        let rejectResponse;
        const responseFailure = new Promise((_, reject) => { rejectResponse = reject; });
        const fail = (path, reason) => rejectResponse(new Error(`${dataset.label} ${name} 브라우저 요청 실패 · ${path} ${reason}`));
        page.on("request", request => { if (api(request)) { requests.add(request); lastActivity = Date.now(); } });
        page.on("requestfinished", request => { if (requests.delete(request)) lastActivity = Date.now(); });
        page.on("requestfailed", request => { if (requests.delete(request)) fail(pathname(request), request.failure()?.errorText); });
        page.on("response", response => {
          if (api(response.request()) && !response.ok()) fail(pathname(response.request()), `HTTP ${response.status()}`);
        });
        await page.addInitScript(selector => {
          const sample = window.loadingSample = { firstRow: null, lastBusy: 0, lcp: 0 };
          new PerformanceObserver(list => {
            for (const entry of list.getEntries()) sample.lcp = entry.startTime;
          }).observe({ type: "largest-contentful-paint", buffered: true });
          setInterval(() => {
            if (!document.body) return;
            const now = performance.now();
            const busy = document.querySelector('[aria-busy="true"],[class*="skeleton"],.task-checking,.task-list-checking,.task-list-loading')
              || [...document.querySelectorAll('[role="status"]')].some(node => /불러오는 중|확인하고 있어요/.test(node.textContent));
            if (busy) sample.lastBusy = now;
            if (sample.firstRow === null && document.querySelector(selector)) sample.firstRow = now;
          }, 25);
        }, rowSelector);
        const sampleScreen = async () => {
          const navigation = await page.goto(base + path, { waitUntil: "domcontentloaded" });
          if (navigation && !navigation.ok()) fail(path, `HTTP ${navigation.status()}`);
          await page.locator(rowSelector).first().waitFor();
          for (let attempt = 0; attempt < 1200; attempt++) {
            const sample = await page.evaluate(() => ({
              ...window.loadingSample, now: performance.now(),
              lastApi: performance.getEntriesByType("resource").reduce((last, entry) => entry.name.includes("/v1/") ? Math.max(last, entry.responseEnd) : last, 0),
            }));
            if (!requests.size && Date.now() - lastActivity > 600 && sample.now - sample.lastBusy > 600) {
              return { firstRow: sample.firstRow, usable: Math.max(sample.lastBusy, sample.firstRow, sample.lastApi), lcp: sample.lcp };
            }
            await delay(50);
          }
          throw new Error(`${name}의 로딩이 끝나지 않았습니다.`);
        };
        result[name].push(await Promise.race([sampleScreen(), responseFailure]));
      } finally { await context.close(); }
    }
  }
}

const percentile = (values, fraction) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
const report = { revision, dirty, buildTime: new Date().toISOString(), node: process.version, cpu: cpus()[0]?.model,
  memoryBytes: totalmem(), loadStart: loadavg(), datasets: [] };
try {
  await withLoadingData(async (datasets, owner, manifest, postgres) => {
    report.postgres = postgres;
    const browser = values.mode === "api" ? null : await chromium.launch();
    try {
      for (const { appUrl, product, ...counts } of datasets) {
        console.log(`${counts.label} 측정 시작 · 본 판매자 주문 ${counts.orders}건 · 전체 ${counts.total_orders}건`);
        const measured = { ...counts };
        report.datasets.push(measured);
        try {
          await withWeb({ appUrl }, manifest, async base => {
            if (browser) await warmBrowser(base, owner, measured);
            if (values.mode !== "browser") measured.api = await timeApi(base, owner, { product });
            if (browser) {
              measured.browser = {};
              await timeBrowser(base, owner, { ...counts, product }, browser, measured.browser);
            }
          });
        } catch (error) {
          measured.error = error.message;
          throw error;
        }
        for (const [name, data] of Object.entries(measured.api ?? {})) {
          console.log(`${counts.label} ${name} 첫 ${Math.round(data.first)}ms · 중앙 ${Math.round(percentile(data.ms, 0.5))}ms · p95 ${Math.round(percentile(data.ms, 0.95))}ms`);
        }
        for (const [name, data] of Object.entries(measured.browser ?? {})) {
          console.log(`${counts.label} ${name} 첫 줄 ${Math.round(percentile(data.map(r => r.firstRow), 0.5))}ms · 사용 가능 ${Math.round(percentile(data.map(r => r.usable), 0.5))}ms`);
        }
      }
    } finally { await browser?.close(); }
  });
} finally {
  report.loadEnd = loadavg();
  report.observedAt = new Date().toISOString();
  await writeFile(join(output, "loading-results.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(`측정 결과 ${output}/loading-results.json`);
}
