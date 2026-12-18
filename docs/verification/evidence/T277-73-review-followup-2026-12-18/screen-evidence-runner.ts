import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/node_modules/@playwright/test/index.mjs";
import { startSmokeWeb } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/apps/web/smoke-server.ts";
import { dashboard, productPage, products, problem, legacyDashboard, legacyProductPage, legacyProducts } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/tests/e2e/fixtures.ts";

const out = resolve(process.env.CANDIDATE_OUT ?? "docs/verification/evidence/T277-73-read-2026-12-18");
const lint = "/Users/hellground/.agents/skills/design-charter/scripts/screen-lint/lint.mjs";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const hash = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
await mkdir(out, { recursive: true });
const marker = JSON.parse(await readFile("apps/web/.next/LOCAL_PREPARED_SOURCE.json", "utf8"));
const buildId = (await readFile("apps/web/.next/BUILD_ID", "utf8")).trim();
assert.equal(buildId, marker.buildId);
for (const file of marker.files) assert.equal(hash(await readFile(file.path)), file.sha256, file.path);
assert.equal(git("diff", "--name-only"), "");
assert.equal(git("diff", "--cached", "--name-only"), "");
for (const sha of ["7295f5494361d1d08139400470ec576d33aba8e9", "d19e5e5419dc6f16188fb53f91a5c37c736fd89b", "288d6a72c26f12711eb656fae9173e4d6443e566", "eb9ceae18b6a0c2179de16e28dddf1c2181a3707", "6affec781660cf0ec353f093133e04cc21391f6c"]) git("merge-base", "--is-ancestor", sha, "HEAD");
const source = { head: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}"), marker, buildId, startedAt: new Date().toISOString(), databaseConfigured: Boolean(process.env.DATABASE_URL), fixtureSha256: hash(await readFile("tests/e2e/fixtures.ts")), lintSha256: hash(await readFile(lint)), rulesSha256: hash(await readFile("/Users/hellground/.agents/skills/design-charter/references/web-screen-rules.md")), allowText: [], approval: "R136 / msg_ffb24d58a1c8: F12 9개만 임시 예외, 오너 6회 좁은 화면 결정 반영 때 해제" };
assert.equal(source.databaseConfigured, false);
const web = await startSmokeWeb();
const requests: unknown[] = [];
let legacy = false, failed = false;
const proxy = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://fixture.local");
    if (url.pathname.startsWith("/v1/")) {
      let data: unknown, status = 200;
      if (failed) { response.writeHead(503, { "content-type": "application/problem+json" }); response.end(JSON.stringify(problem("TEMPORARILY_UNAVAILABLE", 503, true))); return; }
      if (url.pathname === "/v1/products") {
        const q = url.searchParams.get("q");
        const dataset = legacy ? legacyProducts : products;
        data = { ...(legacy ? legacyProductPage : productPage), items: q ? dataset.filter(item => item.name.includes(q)) : dataset };
      } else if (url.pathname.startsWith("/v1/products/")) {
        data = (legacy ? legacyProducts : products).find(item => item.id === decodeURIComponent(url.pathname.split("/").at(-1)!));
        if (!data) { status = 404; data = problem("NOT_FOUND", 404); }
      } else if (url.pathname === "/v1/dashboard") data = legacy ? legacyDashboard : dashboard;
      else { status = 404; data = problem("NOT_FOUND", 404); }
      requests.push({ path: url.pathname, queryKeys: [...url.searchParams.keys()], status });
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }); response.end(JSON.stringify(data)); return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) if (!["host", "connection", "content-length"].includes(name) && value) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    const target = new URL(`${url.pathname}${url.search}`, web.url); assert.equal(target.origin, web.url);
    const upstream = await fetch(target, { headers, redirect: "manual" });
    const outgoing = Object.fromEntries([...upstream.headers].filter(([name]) => !["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"].includes(name)));
    response.writeHead(upstream.status, outgoing); response.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) { response.writeHead(500, { "content-type": "text/plain" }); response.end(String(error)); }
});
proxy.listen({ port: 0, host: "127.0.0.1", exclusive: true }); await once(proxy, "listening");
const address = proxy.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ headless: true });
let page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const cases = [["home", "/", "지금 할 일"], ["products", "/products", "상품 목록"], ["product-detail", "/products/product-1", "해남 꿀고구마"]];
const readiness: unknown[] = [], runs: unknown[] = [], scrollEnds: unknown[] = [];
async function command(name: string, executable: string, args: string[], env = process.env) {
  const child = spawn(executable, args, { stdio: ["ignore", "pipe", "pipe"], env });
  let stdout = "", stderr = "";
  child.stdout.on("data", value => { stdout += value; }); child.stderr.on("data", value => { stderr += value; });
  const [exitCode] = await once(child, "close");
  await writeFile(`${out}/${name}.log`, stdout + (stderr ? `\n[stderr]\n${stderr}` : ""));
  runs.push({ name, command: [executable, ...args], exitCode });
  console.log(`${name}: 종료 ${exitCode}`);
  return exitCode;
}
try {
  for (const [name, path, title] of cases) {
    const url = `${base}${path}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    const initial = await page.goto(url, { waitUntil: "networkidle" }); assert.equal(initial?.status(), 200);
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    if (name === "home") assert.equal(await page.locator(".metric-value").count(), 3);
    else assert.equal(await page.locator(".product-index-row").count(), 12);
    assert.equal(await page.locator('[data-qa-allow="F12"]').count(), 1);
    assert.equal(await page.locator('[data-qa-allow]').count(), 1);
    await page.evaluate(() => document.fonts.ready);
    readiness.push({ name, url, status: initial?.status(), h1: title, body: await page.locator("#work-content").innerText(), productsInDom: await page.locator(".product-index-row").count() });
    for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 1024, height: 768 }]) {
      await page.close(); page = await browser.newPage({ viewport: size });
      await page.goto(url, { waitUntil: "networkidle" });
      await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}-${size.width}x${size.height}.png` });
      if (size.width === 1440) {
        const region = page.locator(name === "products" ? ".product-results" : ".work-area");
        await region.evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}-1440x900-bottom.png` });
        await region.evaluate(element => { element.scrollTop = 0; });
      }
      if (size.width === 1024 && name !== "products") {
        await page.mouse.move(900, 400); await page.mouse.wheel(2000, 0);
        await page.waitForFunction(() => window.scrollX > 0);
        await page.waitForTimeout(150);
        const end = await page.evaluate((home) => {
          const selectors = home ? [".metric-header:last-child", ".metric-header:last-child .metric-value"] : [".product-heading h1", ".product-shortcuts a:last-child", ".revenue-detail dd"];
          return { scrollX: window.scrollX, maxScrollX: document.documentElement.scrollWidth - window.innerWidth, innerOverflow: document.querySelector(".work-area")!.scrollWidth - document.querySelector(".work-area")!.clientWidth,
            boxes: selectors.flatMap(selector => [...document.querySelectorAll(selector)].map(element => ({ selector, text: element.textContent, x: element.getBoundingClientRect().x, right: element.getBoundingClientRect().right }))) };
        }, name === "home");
        assert.equal(end.scrollX, end.maxScrollX); assert(end.innerOverflow <= 1);
        for (const box of end.boxes) { assert(box.x >= 0, JSON.stringify(box)); assert(box.right <= 1024, JSON.stringify(box)); }
        scrollEnds.push({ name, width: 1024, height: 768, ...end });
        await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}-1024x768-right.png` });
        if (name === "product-detail") {
          await page.locator(".work-area").evaluate(element => { element.scrollTop = element.scrollHeight; });
          const boxes = await page.locator(".revenue-detail dd").evaluateAll(elements => elements.map(element => { const r = element.getBoundingClientRect(); return { x: r.x, right: r.right, y: r.y, bottom: r.bottom }; }));
          for (const box of boxes) { assert(box.x >= 0 && box.right <= 1024 && box.y >= 0 && box.bottom <= 768, JSON.stringify(box)); }
          scrollEnds.push({ name: "product-detail-bottom", boxes });
          await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}-1024x768-right-bottom.png` });
          await page.locator(".work-area").evaluate(element => { element.scrollTop = 0; });
        }
      }
      if (size.width === 320 && name !== "products") {
        await page.evaluate(() => window.scrollTo(document.documentElement.scrollWidth, 0));
        await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}-320x568-right.png` });
      }
    }
    if (!process.env.CAPTURE_ONLY) { const exit = await command(`${name}-lint`, process.execPath, [lint, "--url", url, "--work", "--json", `${out}/${name}-lint.json`, "--max-lines", "0"]);
    assert.equal(exit, 0, `${name} 공식 검사 실패`);
    const report = JSON.parse(await readFile(`${out}/${name}-lint.json`, "utf8"));
    assert.equal(report.counts.FAIL, 0); assert.equal(report.counts.ALLOW, 3);
    assert(report.findings.filter((item: { allowed: boolean }) => item.allowed).every((item: { id: string; vp: string }) => item.id === "F12" && ["320", "390", "1024"].includes(item.vp))); }
  }
  if (!process.env.CAPTURE_ONLY) { const contrastExit = await command("home-contrast", process.execPath, ["/Users/hellground/.agents/skills/design-charter/scripts/contrast/capture.mjs", "--url", `${base}/`, "--stops", "top,bottom", "--out-dir", `${out}/contrast`]);
  assert.equal(contrastExit, 0); }
  legacy = true;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".metric-unknown").count(), 3);
  await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/state-home-legacy.png` });
  await page.goto(`${base}/products/product-1`, { waitUntil: "networkidle" });
  assert((await page.locator(".next-dispatch").innerText()).includes("미지원"));
  await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/state-product-legacy.png` });
  legacy = false; failed = true;
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".metric-value").count(), 0);
  await page.mouse.move(0, 0); await page.waitForTimeout(200); await page.screenshot({ path: `${out}/state-home-error.png` });
  failed = false;
  let e2eStats = null;
  if (!process.env.CAPTURE_ONLY) { const e2eExit = await command("e2e-smoke", "pnpm", ["exec", "playwright", "test", "--project", "chromium"], { ...process.env, SELLERORDER_SMOKE_URL: web.url, PLAYWRIGHT_JSON_OUTPUT_FILE: `${out}/e2e-smoke-report.json`, E2E_CAPTURE_DIR: `${out}/states` });
  assert.equal(e2eExit, 0);
  const e2e = JSON.parse(await readFile(`${out}/e2e-smoke-report.json`, "utf8"));
  assert.equal(e2e.stats.unexpected, 0); assert.equal(e2e.stats.skipped, 0); assert.equal(e2e.stats.flaky, 0);
  e2eStats = e2e.stats; }
  const css = await page.locator('link[rel="stylesheet"]').evaluateAll(elements => elements.map(element => (element as HTMLLinkElement).href));
  const cssProof = [];
  for (const url of css) {
    const response = await page.request.get(url); assert.equal(response.status(), 200);
    const local = `apps/web/.next/static/${new URL(url).pathname.split("/_next/static/")[1]}`;
    const servedHash = hash(await response.body()), diskHash = hash(await readFile(local)); assert.equal(servedHash, diskHash);
    cssProof.push({ url, file: local, servedSha256: servedHash, diskSha256: diskHash });
  }
  await writeFile(`${out}/source.json`, JSON.stringify({ ...source, standaloneUrl: web.url, fixtureProxyUrl: base, readiness, scrollEnds, runs, e2eStats, mode: process.env.CAPTURE_ONLY ? "captures" : "full", loadedStylesheets: cssProof, finishedAt: new Date().toISOString() }, null, 2));
  console.log(JSON.stringify({ mode: process.env.CAPTURE_ONLY ? "captures" : "full", e2e: e2eStats, scrollEnds }));
} finally {
  await writeFile(`${out}/fixture-requests.json`, JSON.stringify(requests, null, 2));
  await browser.close(); proxy.closeAllConnections(); await new Promise<void>(resolve => proxy.close(() => resolve())); await web.close();
}
