import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/node_modules/@playwright/test/index.mjs";
import { startSmokeWeb } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/apps/web/smoke-server.ts";
import { dashboard, productPage, products, problem } from "/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/tests/e2e/fixtures.ts";

const out = "docs/verification/evidence/T277-73-design-2026-12-17";
const lint = "/Users/hellground/.agents/skills/design-charter/scripts/screen-lint/lint.mjs";
const rules = "/Users/hellground/.agents/skills/design-charter/references/web-screen-rules.md";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const hash = (value: Uint8Array | string) => createHash("sha256").update(value).digest("hex");
await mkdir(out, { recursive: true });
const tree = git("write-tree");
assert.equal(tree, "c0be1595be080187efdad83c3159c76b7779288b");
assert.equal(git("diff", "--name-only"), "");
const marker = JSON.parse(await readFile("apps/web/.next/LOCAL_PREPARED_SOURCE.json", "utf8"));
assert.equal(marker.preparedTree, tree);
const buildId = (await readFile("apps/web/.next/BUILD_ID", "utf8")).trim();
assert.equal(buildId, marker.buildId);
const pr = JSON.parse(execFileSync("gh", ["api", "repos/tom783/sellerOrder/pulls/85", "--jq", "{number,draft,state,head:.head.sha,base:.base.sha,html_url}"], { encoding: "utf8" }));
const source = { startedAt: new Date().toISOString(), head: git("rev-parse", "HEAD"), incomingMain: git("rev-parse", "MERGE_HEAD"), fetchedMain: git("rev-parse", "origin/main"), preparedTree: tree, buildId, priorBuildMarker: marker, remotePr: pr, fixtureSha256: hash(await readFile("tests/e2e/fixtures.ts")), lintSha256: hash(await readFile(lint)), rulesSha256: hash(await readFile(rules)), allowText: [], qaAllowAdded: false, databaseConfigured: Boolean(process.env.DATABASE_URL), dataset: { products: products.length, urgentItems: dashboard.urgentItems.length, connections: dashboard.connections.length, revenue: "기존 fixture의 null 유지" } };
assert.equal(source.databaseConfigured, false);
const web = await startSmokeWeb();
const requests: unknown[] = [];
const proxy = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://fixture.local");
    if (url.pathname.startsWith("/v1/")) {
      let data: unknown, status = 200;
      if (url.pathname === "/v1/products") {
        const q = url.searchParams.get("q");
        data = { ...productPage, items: q ? products.filter(item => item.name.includes(q)) : products };
      } else if (url.pathname.startsWith("/v1/products/")) {
        const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
        data = products.find(item => item.id === id);
        if (!data) { status = 404; data = problem("NOT_FOUND", 404); }
      } else if (url.pathname === "/v1/dashboard") data = dashboard;
      else { status = 404; data = problem("NOT_FOUND", 404); }
      requests.push({ path: url.pathname, query: url.search, status, source: "기존 tests/e2e/fixtures.ts" });
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(JSON.stringify(data)); return;
    }
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) if (!["host", "connection", "content-length"].includes(name) && value) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    const target = new URL(`${url.pathname}${url.search}`, web.url);
    assert.equal(target.origin, web.url);
    const upstream = await fetch(target, { headers, redirect: "manual" });
    const outgoing = Object.fromEntries([...upstream.headers].filter(([name]) => !["content-encoding", "content-length", "transfer-encoding", "connection", "set-cookie"].includes(name)));
    response.writeHead(upstream.status, outgoing); response.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) { response.writeHead(500, { "content-type": "text/plain" }); response.end(String(error)); }
});
proxy.listen({ port: 0, host: "127.0.0.1", exclusive: true }); await once(proxy, "listening");
const address = proxy.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const cases = [["home", "/", "지금 할 일"], ["products", "/products", "상품 목록"], ["product-detail", "/products/product-1", "해남 꿀고구마"]];
const readiness: unknown[] = [], runs: unknown[] = [];
try {
  for (const [name, path, title] of cases) {
    const url = `${base}${path}`;
    await page.setViewportSize({ width: 1440, height: 900 });
    const initial = await page.goto(url, { waitUntil: "networkidle" }); assert.equal(initial?.status(), 200);
    await page.getByRole("heading", { level: 1, name: title, exact: true }).waitFor();
    if (name === "home") { assert.equal(await page.locator(".metric-value").count(), 3); assert.equal(await page.locator(".connection-status li").count(), 1); }
    else assert.equal(await page.locator(".product-index-row").count(), 12);
    assert.equal(await page.locator('.read-status[role="alert"]:visible').count(), 0);
    await page.evaluate(() => document.fonts.ready);
    const businessState = await page.locator("#work-content").innerText();
    readiness.push({ name, url, status: initial?.status(), h1: title, loaded: true, businessState, productsInDom: await page.locator(".product-index-row").count(), amountsAreUnknownFixture: name === "product-detail" });
    for (const size of [{ width: 1440, height: 900 }, { width: 320, height: 568 }, { width: 1024, height: 768 }]) {
      await page.setViewportSize(size); await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: `${out}/${name}-${size.width}x${size.height}.png` });
      if (size.width === 320 && name !== "products") {
        await page.evaluate(() => window.scrollTo(document.documentElement.scrollWidth, 0));
        await page.screenshot({ path: `${out}/${name}-${size.width}x${size.height}-right.png` });
      }
    }
    const args = [lint, "--url", url, "--work", "--json", `${out}/${name}-lint.json`, "--max-lines", "0"];
    const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", value => { stdout += value; }); child.stderr.on("data", value => { stderr += value; });
    const [exitCode] = await once(child, "exit");
    await writeFile(`${out}/${name}-lint.log`, stdout + (stderr ? `\n[stderr]\n${stderr}` : ""));
    runs.push({ name, url, command: [process.execPath, ...args], exitCode, stdout, stderr });
    console.log(`${name}: screen-lint 종료 ${exitCode}`);
  }
  assert.equal(git("write-tree"), tree); assert.equal(git("diff", "--name-only"), "");
  assert.equal(hash(await readFile(lint)), source.lintSha256); assert.equal(hash(await readFile(rules)), source.rulesSha256);
  await writeFile(`${out}/source.json`, JSON.stringify({ ...source, standaloneUrl: web.url, fixtureProxyUrl: base, finishedAt: new Date().toISOString(), readiness, runs, apiRequestCount: requests.length }, null, 2));
} finally {
  await writeFile(`${out}/fixture-requests.json`, JSON.stringify(requests, null, 2));
  await context.close(); await browser.close();
  proxy.closeAllConnections(); await new Promise<void>(resolve => proxy.close(() => resolve()));
  await web.close();
}
