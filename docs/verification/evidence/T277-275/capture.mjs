// 여섯 폭의 화면을 끝까지 찍고 가로 넘침을 잰다: node docs/verification/evidence/T277-275/capture.mjs <출력 폴더> [장면 파일]
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";

const [output, file = join(import.meta.dirname, "scenes.mjs")] = process.argv.slice(2);
if (!output) throw new Error("출력 폴더가 필요합니다.");
const { scenes } = await import(resolve(file));
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const source = { head: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain", "--", "apps", "design", "scripts") !== "", buildId: (await readFile("apps/web/.next/BUILD_ID", "utf8")).trim() };
const web = await startSmokeWeb(), browser = await chromium.launch(), observations = [], errors = [];
try {
  const jobs = Object.entries(scenes).flatMap(([name, scene]) => [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]].map(size => ({ name, scene, size })));
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, scene: { api, path, open, act, ready }, size: [width, height] } = job, page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    await api(page); await page.goto(web.url + path); await (ready ? page.locator(ready).first().waitFor().then(() => page.waitForTimeout(500)) : page.waitForLoadState("networkidle")); await page.evaluate(() => document.fonts.ready);
    if (open) await page.locator(open).first().click();
    if (act) await act(page);
    await page.addStyleTag({ content: ".skip-link { display: none; }" });
    observations.push({ name, width, ...await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - innerWidth, inside: [...document.querySelectorAll(".work-surface, .work-list, .work-area, .task-results, .dispatch-summary")].filter(item => item.scrollWidth > item.clientWidth).map(item => item.className) })) });
    await page.screenshot({ path: join(output, `${name}-${width}.png`), fullPage: true }); await page.close();
  } }));
  observations.sort((a, b) => a.name.localeCompare(b.name) || b.width - a.width);
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, count: observations.length, errors, overflow: observations.filter(item => item.overflow > 0 || item.inside.length) }));
} finally { await browser.close(); await web.close(); }
