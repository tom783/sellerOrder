// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-231/capture.mjs <이름표> <출력 폴더> [빌드한 커밋]
// ONLY=shipping,several처럼 장면을, WIDTHS=1440,390처럼 폭을 골라 찍을 수 있다.
// 합성 자료만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다. 보관해 둔 빌드를 찍을 때는 그 빌드의 커밋을 적는다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { detailApi } from "../../../../tests/e2e/task-detail-data.ts";
import { scenes } from "./scenes.mjs";

const [label, output, built] = process.argv.slice(2);
if (!label || !output) throw new Error("이름표와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const buildFile = new URL("../../../../apps/web/.next/BUILD_ID", import.meta.url);
const source = { label, head: built ?? git("rev-parse", "HEAD"), dirty: built ? false : git("status", "--porcelain", "--", "apps", "design", "scripts") !== "",
  buildId: (await readFile(buildFile, "utf8")).trim(), buildAt: (await stat(buildFile)).mtime.toISOString(), startedAt: new Date().toISOString() };
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]].filter(([width]) => !process.env.WIDTHS || process.env.WIDTHS.split(",").includes(String(width)));
const only = process.env.ONLY?.split(",");
const web = await startSmokeWeb();
const browser = await chromium.launch();
const observations = [], errors = [];
try {
  const jobs = Object.entries({ ...scenes, "product-screen": { tasks: [], path: "/products/product-1" } }).filter(([name]) => !only || only.includes(name)).flatMap(([name, scene]) => sizes.map(([width, height]) => ({ name, scene, width, height })));
  const order = jobs.map(job => `${job.name}-${job.width}`);
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, width, height, scene: { open, stale, path = "/?product=product-1", ...scene } } = job;
    const page = await browser.newPage({ viewport: { width, height } });
    page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
    const live = await detailApi(page, scene);
    await page.goto(web.url + path);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => document.fonts.ready);
    // 화면 밖에 있는 "본문으로 이동"이 창보다 긴 캡처에만 찍히는 것을 막는다.
    await page.addStyleTag({ content: ".skip-link { display: none; }" });
    if (open) { const row = page.getByRole("button", { name: new RegExp(`^${open}`) }).last(); if (await row.count()) { await row.click(); await page.waitForTimeout(300); } } // 펼친 내용의 아이콘이 불러와질 때까지.
    if (stale) {
      // 상세를 연 채로 목록의 "다시 확인하기"를 눌렀는데 할 일 읽기만 실패한 때.
      live.failed = true;
      await page.locator(".product-index").getByRole("button", { name: "다시 확인하기" }).click();
      await page.waitForTimeout(500); // 누른 뒤의 읽기가 시작되고 끝날 때까지.
    }
    await page.waitForLoadState("networkidle");
    observations.push({ name, width, height, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, detailOverflow: (el => el && el.scrollWidth - el.clientWidth)(document.querySelector(".work-area")) })) });
    // 좁은 폭에서는 상세가 목록 아래에 이어지므로 상세만 끝까지 찍고, 넓은 폭에서는 화면 그대로 찍는다.
    const target = page.locator(".work-area");
    if (width < 960) await target.screenshot({ path: join(output, `${name}-${width}.png`) });
    else await page.screenshot({ path: join(output, `${name}-${width}.png`) });
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, observations }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, overflow: observations.filter(item => item.scrollWidth > item.width || item.detailOverflow > 0) }));
} finally { await browser.close(); await web.close(); }
