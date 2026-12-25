// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-252/capture.mjs <출력 폴더>
// ONLY=sold-out,several처럼 장면을, WIDTHS=1440,390처럼 폭을 골라 찍을 수 있다.
// 합성 자료만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다. part-로 시작하는 장면은 제품 화면에 아직 길이 없는 부품만 띄운 것이다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { mount } from "../../../../tests/e2e/task-fields-mount.ts";
import { kindApi } from "../../../../tests/e2e/task-kind-data.ts";
import { mountServer } from "../../../../tests/e2e/vite-mount.ts";
import { parts, scenes } from "./scenes.mjs";

const [output] = process.argv.slice(2);
if (!output) throw new Error("출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const buildFile = new URL("../../../../apps/web/.next/BUILD_ID", import.meta.url);
const source = { head: git("rev-parse", "HEAD"), dirty: git("status", "--porcelain", "--", "apps", "design", "scripts") !== "",
  buildId: (await readFile(buildFile, "utf8")).trim(), buildAt: (await stat(buildFile)).mtime.toISOString(), startedAt: new Date().toISOString() };
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]].filter(([width]) => !process.env.WIDTHS || process.env.WIDTHS.split(",").includes(String(width)));
const only = process.env.ONLY?.split(",");
const all = Object.entries({ ...scenes, ...Object.fromEntries(parts.map(part => [`part-${part}`, { part }])) }).filter(([name]) => !only || only.includes(name));
const jobs = all.flatMap(([name, scene]) => sizes.map(([width, height]) => ({ name, scene, width, height })));
const order = jobs.map(job => `${job.name}-${job.width}`);
const web = await startSmokeWeb(), mounted = await mountServer("task-fields", mount), browser = await chromium.launch();
const observations = [], errors = [];
try {
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, width, height, scene: { open, part, path = "/?product=product-1", ...scene } } = job;
    const page = await browser.newPage({ viewport: { width, height } });
    // 부품만 띄우는 vite는 새로 고침 통로를 열지 않아 그 오류 하나를 늘 낸다.
    page.on("pageerror", error => { if (!part || !String(error).includes("WebSocket closed")) errors.push(`${name} ${width}: ${error}`); });
    if (!part) await kindApi(page, scene);
    await page.goto(part ? `${mounted.url}/#${part}` : web.url + path);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    // 화면 밖에 있는 "본문으로 이동"이 창보다 긴 캡처에만 찍히는 것을 막는다.
    await page.addStyleTag({ content: ".skip-link { display: none; }" });
    if (open) { await page.locator(open).first().click(); await page.waitForTimeout(300); await page.waitForLoadState("networkidle"); }
    await page.locator(part ? ".task-single, .task-rows" : ".work-area").first().waitFor();
    observations.push({ name, width, height, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, detailOverflow: (el => el && el.scrollWidth - el.clientWidth)(document.querySelector(".work-area")) })) });
    // 좁은 폭에서는 상세가 목록 아래에 이어지므로 상세만 끝까지 찍고, 넓은 폭에서는 화면 그대로 찍는다.
    if (part || width < 960) await page.locator(".work-area").screenshot({ path: join(output, `${name}-${width}.png`) });
    else await page.screenshot({ path: join(output, `${name}-${width}.png`) });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, count: observations.length, errors, overflow: observations.filter(item => item.scrollWidth > item.width || item.detailOverflow > 0) }));
} finally { await browser.close(); await web.close(); await mounted.close(); }
