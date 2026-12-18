// Node 26: production 빌드 후 실행. OS 임시 포트·기존 합성 fixture만 사용한다.
import { chromium } from "@playwright/test";
import { readFile, writeFile, stat } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { dashboard, fixtureApi } from "../../../../tests/e2e/fixtures.ts";

const output = new URL("./", import.meta.url);
const root = new URL("../../../../", import.meta.url);
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const sourceFiles = git("ls-files", "apps/web/app", "scripts/web-tokens.ts", "design/base.tokens.json", "tests/e2e").split("\n");
const files = [];
for (const file of sourceFiles) {
  const bytes = await readFile(new URL(file, root));
  if (hash(bytes) !== hash(execFileSync("git", ["show", `HEAD:${file}`]))) throw new Error(`커밋과 다른 구현: ${file}`);
  files.push({ path: file, sha256: hash(bytes) });
}
const source = { head: git("rev-parse", "HEAD"), base: git("rev-parse", "origin/main"), buildId: (await readFile(new URL("apps/web/.next/BUILD_ID", root), "utf8")).trim(), buildAt: (await stat(new URL("apps/web/.next/BUILD_ID", root))).mtime.toISOString(), startedAt: new Date().toISOString(), files };
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], captures = {}, errors = [];
async function capture(page, name) {
  await page.evaluate(() => document.fonts.ready);
  const state = await page.evaluate(() => {
    const rect = selector => { const el = document.querySelector(selector); if (!el) return null; const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; };
    const menu = document.querySelector(".work-menu"), home = document.querySelector('.menu-link[href="/"]'), dot = home?.querySelector(".menu-badge-dot");
    return { at: new Date().toISOString(), width: innerWidth, height: innerHeight, pointerCoarse: matchMedia("(pointer: coarse)").matches, hoverNone: matchMedia("(hover: none)").matches, open: menu.dataset.open, slot: rect(".work-menu-slot"), index: rect(".product-index"), detail: rect(".work-area"), menu: rect(".work-menu"), button: rect(".menu-toggle"), clip: getComputedStyle(menu).clipPath, transition: getComputedStyle(menu).transitionDuration, easing: getComputedStyle(menu).transitionTimingFunction, scrollWidth: document.documentElement.scrollWidth, exception: document.querySelector(".work-shell").getAttribute("data-qa-allow"), homeName: home?.ariaLabel, title: home?.title, dot: dot ? { rect: rect(".menu-badge-dot"), color: getComputedStyle(dot).backgroundColor, visibility: getComputedStyle(dot).visibility, text: dot.textContent } : null, badgeColor: getComputedStyle(document.querySelector("#home-badge")).color };
  });
  observations.push({ name, ...state });
  const path = new URL(`${name}.png`, output);
  await page.screenshot({ path: path.pathname });
  captures[`${name}.png`] = hash(await readFile(path));
}
async function load(page, path = "/") {
  await page.goto(web.url + path);
  await page.locator(".product-index-row").last().waitFor({ state: "attached" });
  await page.waitForTimeout(350);
}
let proxy;
try {
  const mouse = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  mouse.on("pageerror", error => errors.push(String(error)));
  await fixtureApi(mouse);
  await load(mouse);
  await capture(mouse, "home-1024-mouse-collapsed");
  await mouse.mouse.move(35, 178); await mouse.waitForTimeout(350);
  await capture(mouse, "home-1024-mouse-open");
  await mouse.keyboard.press("Escape"); await mouse.waitForTimeout(220);
  await capture(mouse, "home-1024-mouse-escape");
  await load(mouse); await mouse.mouse.move(900, 10);
  await mouse.keyboard.press("Tab"); await mouse.keyboard.press("Tab"); await mouse.waitForTimeout(350);
  await capture(mouse, "home-1024-keyboard");
  for (const width of [1181, 1182, 375, 800]) {
    await mouse.setViewportSize({ width, height: 768 }); await load(mouse);
    await capture(mouse, `home-${width}-mouse`);
  }
  await mouse.setViewportSize({ width: 1440, height: 900 }); await load(mouse);
  await capture(mouse, "home-1440-top");
  await mouse.locator(".work-area").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await mouse.locator(".product-results").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await capture(mouse, "home-1440-bottom");
  for (const path of ["/products/product-1", "/settings/connections"]) {
    await mouse.setViewportSize({ width: 1024, height: 768 }); await load(mouse, path);
    await capture(mouse, `consumer-${path.startsWith("/products") ? "product" : "settings"}`);
  }
  const touch = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  touch.on("pageerror", error => errors.push(String(error)));
  await fixtureApi(touch); await load(touch);
  const toggle = touch.getByRole("button", { name: "메뉴 펼치기", exact: true });
  await capture(touch, "home-1024-touch-collapsed");
  await toggle.tap(); await touch.waitForTimeout(220); await capture(touch, "home-1024-touch-open");
  await touch.touchscreen.tap(650, 30); await touch.waitForTimeout(220); await capture(touch, "home-1024-touch-outside");
  await touch.emulateMedia({ reducedMotion: "reduce" }); await toggle.tap();
  await capture(touch, "home-1024-touch-reduced");
  await touch.keyboard.press("Escape"); await touch.emulateMedia({ reducedMotion: "no-preference" });
  for (const width of [320, 390]) {
    await touch.setViewportSize({ width, height: width === 320 ? 568 : 844 }); await load(touch);
    await capture(touch, `home-${width}-touch-collapsed`);
    await toggle.tap(); await touch.waitForTimeout(220); await capture(touch, `home-${width}-touch-open`);
  }
  await touch.setViewportSize({ width: 1024, height: 768 });
  await touch.route("**/v1/dashboard?*", route => route.fulfill({ json: { ...dashboard, counts: { ...dashboard.counts, urgent: { ...dashboard.counts.urgent, value: 0 } } } }));
  await load(touch); await capture(touch, "home-1024-touch-zero");
  await writeFile(new URL("source.json", output), JSON.stringify({ ...source, browser: browser.version(), device: "Chromium의 마우스·터치 모의, 실제 기기 시험 아님", observedAt: new Date().toISOString(), errors, observations, captures }, null, 2) + "\n");
  proxy = spawn(process.execPath, [new URL("fixture-proxy.mjs", output).pathname, web.url, new URL(".e2e-output/T277-92-proxy-url.txt", root).pathname], { stdio: ["ignore", "pipe", "inherit"] });
  const [line] = await once(proxy.stdout, "data");
  const proxyUrl = line.toString().trim();
  const lint = "/Users/hellground/.agents/skills/design-charter/scripts/screen-lint/lint.mjs";
  const results = await Promise.all([["home", "/"], ["home-selected", "/?product=product-1"], ["products", "/products"], ["product-detail", "/products/product-1"]].map(async ([name, path]) => {
    const child = spawn(process.execPath, [lint, "--url", proxyUrl + path, "--work", "--json", new URL(`${name}-lint.json`, output).pathname], { stdio: ["ignore", "pipe", "pipe"] });
    let log = ""; child.stdout.on("data", chunk => { log += chunk; }); child.stderr.on("data", chunk => { log += chunk; });
    const [code] = await once(child, "exit");
    await writeFile(new URL(`${name}-lint.log`, output), log);
    return { name, code, summary: log.trim().split("\n").at(-1) };
  }));
  await writeFile(new URL("screen-summary.json", output), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify({ captures: Object.keys(captures).length, errors, results }));
  if (results.some(result => result.code)) process.exitCode = 1;
} finally {
  if (proxy) { const exited = once(proxy, "exit"); proxy.kill("SIGTERM"); await exited; }
  await browser.close(); await web.close();
}
