// Node 26, production 빌드 뒤 실행: node docs/verification/evidence/T277-233/capture.mjs <이름표> <출력 폴더> [빌드한 커밋]
// ONLY=zero,unread처럼 장면을, WIDTHS=1440,390처럼 폭을 골라 찍을 수 있다. 이름표가 "뒤"이면 키보드 초점도 찍는다.
// 합성 자료만 쓰고, 이 워크트리의 빌드를 OS가 준 빈 포트에 띄운 뒤 스스로 내린다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { quietApi } from "../../../../tests/e2e/empty-states-data.ts";
// SCENES=docs/verification/evidence/T277-305/scenes.mjs처럼 다른 작업의 장면을 쓸 수 있다.
const { scenes } = await import(process.env.SCENES ? pathToFileURL(process.env.SCENES).href : "./scenes.mjs");

const [label, output, built] = process.argv.slice(2);
if (!label || !output) throw new Error("이름표와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const buildFile = new URL("../../../../apps/web/.next/BUILD_ID", import.meta.url);
const source = { label, head: built ?? git("rev-parse", "HEAD"), dirty: built ? false : git("status", "--porcelain", "--", "apps", "design", "scripts") !== "",
  buildId: (await readFile(buildFile, "utf8")).trim(), buildAt: (await stat(buildFile)).mtime.toISOString(), startedAt: new Date().toISOString() };
const sizes = [[1440, 840], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]].filter(([width]) => !process.env.WIDTHS || process.env.WIDTHS.split(",").includes(String(width)));
const only = process.env.ONLY?.split(",");
const web = await startSmokeWeb(), browser = await chromium.launch(), observations = [], errors = [], focus = [];
const open = async (name, width, height) => {
  const { path = "/", midnight, least, search, ...scene } = scenes[name], page = await browser.newPage({ viewport: { width, height } });
  page.on("pageerror", error => errors.push(`${name} ${width}: ${error}`));
  if (midnight) await page.clock.install({ time: "2026-12-24T14:59:30Z" });
  await quietApi(page, structuredClone(scene));
  if (midnight) await page.clock.setFixedTime("2026-12-24T14:59:30Z");
  await page.goto(web.url + path); await page.waitForLoadState("networkidle");
  if (midnight) { await page.locator(".dispatch-when").first().waitFor(); await page.clock.setFixedTime("2026-12-24T15:01:00Z"); await page.clock.runFor(60_000); await page.waitForLoadState("networkidle"); }
  if (search) { const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true }).filter({ visible: true }); await input.fill(search); await input.press("Enter"); await page.waitForLoadState("networkidle"); await page.locator(".search-empty").waitFor(); }
  await page.evaluate(() => document.fonts.ready);
  // 화면 밖에 있는 "본문으로 이동"이 창보다 긴 캡처에만 찍히는 것을 막는다.
  await page.addStyleTag({ content: ".skip-link { display: none; }" });
  return page;
};
try {
  const jobs = Object.keys(scenes).filter(name => !only || only.includes(name)).flatMap(name => sizes.filter(([width]) => width >= (scenes[name].least ?? 0)).map(([width, height]) => ({ name, width, height })));
  const order = jobs.map(job => `${job.name}-${job.width}`);
  if (label === "뒤" && !only && !process.env.SCENES) jobs.push(...[["focus-row", 1440, ".home-sales tbody a"], ["focus-row", 390, ".home-sales li > a"], ["focus-more", 390, ".sales-more"], ["focus-scroll", 1440, ".sales-scroll"], ["focus-products", 1440, ".task-normal a"], ["focus-recheck", 390, ".dispatch-recheck", "unread"], ["focus-connections-recheck", 1440, ".home-status-side:first-child .dispatch-recheck", "zero-status-unread"], ["focus-sales-recheck", 390, ".home-status-side:last-child .dispatch-recheck", "zero-status-unread"], ["focus-record-recheck", 390, ".all-clear-sent .dispatch-recheck", "zero-dispatch-part"], ["focus-rest-recheck", 1440, ".recheck-inline", "sales-part"]].map(([shot, width, selector, name = "zero"]) => ({ shot, name, width, height: width === 390 ? 844 : 840, selector })));
  await Promise.all(Array.from({ length: 5 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, width, height, shot, selector } = job, page = await open(name, width, height);
    if (shot) {
      let tabs = 0;
      while (!await page.evaluate(value => document.activeElement?.matches(value), selector)) { if (++tabs > 80) throw new Error(`${shot}: 키보드로 닿지 못했습니다.`); await page.keyboard.press("Tab"); }
      focus.push({ shot, width, tabs, text: await page.evaluate(() => document.activeElement.textContent.slice(0, 40)) });
      await page.screenshot({ path: join(output, `${shot}-${width}.png`) });
    } else {
      observations.push({ name, width, height, ...await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, overflow: [...document.querySelectorAll(".work-surface, .work-list, .work-area, .task-results, .home-sales, .sales-scroll")].filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.className) })) });
      await page.screenshot({ path: join(output, `${name}-${width}.png`), fullPage: width < 960 });
    }
    await page.close();
  } }));
  observations.sort((a, b) => order.indexOf(`${a.name}-${a.width}`) - order.indexOf(`${b.name}-${b.width}`));
  await writeFile(join(output, "source.json"), JSON.stringify({ ...source, browser: browser.version(), observedAt: new Date().toISOString(), errors, focus, observations: observations.map(item => JSON.stringify(item)) }, null, 1) + "\n");
  console.log(JSON.stringify({ ...source, errors, focus, overflow: observations.filter(item => item.scrollWidth > item.width || item.overflow.length) }));
} finally { await browser.close(); await web.close(); }
