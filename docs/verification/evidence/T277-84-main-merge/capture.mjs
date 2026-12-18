// 실행: Node 26.15.0 capture.mjs <이 워크트리 production URL>
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fixtureApi } from "../../../../tests/e2e/fixtures.ts";
const output = new URL("./", import.meta.url);
const source = JSON.parse(await readFile(new URL("../../../../apps/web/.next/T277-84-main-merge-source.json", import.meta.url), "utf8"));
if (execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim() !== source.sourceHead) throw new Error("빌드 출처와 현재 커밋 불일치");
execFileSync("git", ["diff", "--quiet", "HEAD", "--", "apps/web", "design/base.tokens.json", "scripts/web-tokens.ts"]);
const browser = await chromium.launch();
const page = await browser.newPage();
await fixtureApi(page);
const observations = [], hashes = {}, errors = [];
page.on("pageerror", error => errors.push(String(error)));
async function load(path = "/") {
  await page.mouse.move(900, 10);
  await page.goto(process.argv[2] + path);
  await page.locator(".product-index-row").last().waitFor({ state: "attached" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}
async function shot(name) {
  const state = await page.evaluate(() => {
    const rect = selector => { const element = document.querySelector(selector); const { x, y, width, height } = element.getBoundingClientRect(); return { x, y, width, height, overflow: element.scrollWidth - element.clientWidth }; };
    const menu = document.querySelector(".work-menu");
    return { at: new Date().toISOString(), viewport: [innerWidth, innerHeight], scrollWidth: document.documentElement.scrollWidth, slot: rect(".work-menu-slot"), index: rect(".product-index"), detail: rect(".work-area"), open: menu.dataset.open, clip: getComputedStyle(menu).clipPath, exception: document.querySelector(".work-shell").getAttribute("data-qa-allow"), focusVisible: document.activeElement.matches(":focus-visible") };
  });
  observations.push({ name, ...state });
  const path = new URL(`${name}.png`, output);
  await page.screenshot({ path: path.pathname });
  hashes[`${name}.png`] = createHash("sha256").update(await readFile(path)).digest("hex");
}
for (const [width, height] of [[1440, 900], [1182, 768], [1181, 768], [1024, 768], [390, 844], [320, 568]]) {
  await page.setViewportSize({ width, height }); await load(); await shot(`home-${width}-collapsed`);
  if (width === 1440) { await page.locator(".work-area,.product-results").evaluateAll(elements => elements.forEach(element => { element.scrollTop = element.scrollHeight; })); await shot("home-1440-bottom"); }
  if (width === 1024 || width === 320) {
    await page.mouse.move(35, 126); await page.waitForTimeout(350); await shot(`home-${width}-hover`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(250); await shot(`home-${width}-escape`);
  }
}
await page.setViewportSize({ width: 1024, height: 768 });
await load("/products/product-1"); await shot("product-1024-collapsed");
await page.mouse.move(35, 126); await page.waitForTimeout(350); await shot("product-1024-hover");
await load(); await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.waitForTimeout(350); await shot("keyboard-focus");
await page.keyboard.press("Escape"); await page.waitForTimeout(250); await shot("keyboard-escape");
await load("/settings/connections"); await shot("settings-1024-collapsed");
await writeFile(new URL("observations.json", output), JSON.stringify({ source, browser: browser.version(), errors, observations }, null, 2) + "\n");
await writeFile(new URL("capture-sha256.json", output), JSON.stringify(hashes, null, 2) + "\n");
await browser.close();
