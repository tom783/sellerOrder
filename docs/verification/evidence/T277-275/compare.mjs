// 고치기 전 빌드와 지금 빌드를 같은 자료로 띄워 비교한다: node docs/verification/evidence/T277-275/compare.mjs <고치기 전 standalone 폴더> <출력 폴더>
// 색 차이(delta)는 0~255다. 같은 빌드끼리도 글자와 모서리의 몇 픽셀은 달라질 수 있어, SELF=1이면 고치기 전 빌드끼리 비교해 그 잡음을 잰다.
// ① 아무것도 가리키지 않은 화면이 같은지(폭 여섯) ② 요약 칸의 기본·가리킴·누름·초점·고른 칸이 픽셀과 계산값까지 같은지.
import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { scenes } from "./scenes.mjs";

const [before, output] = process.argv.slice(2);
if (!before || !output) throw new Error("고치기 전 폴더와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
async function startBefore() {
  const reservation = createServer(); reservation.listen({ host: "127.0.0.1", port: 0, exclusive: true }); await once(reservation, "listening");
  const { port } = reservation.address(); await new Promise(done => reservation.close(done));
  const child = spawn(process.execPath, [resolve(before, "apps/web/server.js")], { env: { ...process.env, NODE_ENV: "production", EXTERNAL_SERVICES_MODE: "mock", HOSTNAME: "127.0.0.1", PORT: String(port) }, stdio: "ignore" });
  const url = `http://127.0.0.1:${port}`;
  for (let count = 0; count < 150; count++) { try { if ((await fetch(`${url}/health`)).ok) return { url, close: async () => { child.kill("SIGTERM"); await once(child, "exit"); } }; } catch { /* 아직 뜨는 중 */ } await new Promise(done => setTimeout(done, 100)); }
  child.kill("SIGTERM"); throw new Error("고치기 전 서버가 뜨지 않았습니다.");
}
const webs = [await startBefore(), await (process.env.SELF ? startBefore() : startSmokeWeb())], browser = await chromium.launch();
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]];
const only = process.env.ONLY?.split(",");
async function openPage(web, { api, path, open }, [width, height]) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
  await api(page); await page.goto(web.url + path); await page.waitForLoadState("networkidle"); await page.evaluate(() => document.fonts.ready);
  if (open) await page.locator(open).first().click();
  await page.mouse.move(0, 0); await page.evaluate(() => document.activeElement?.blur()); await page.waitForTimeout(200);
  return page;
}
const tool = await browser.newPage();
/** 다른 픽셀의 수와 그 자리. 글자 가장자리의 몇 픽셀은 그릴 때마다 달라질 수 있어 수를 함께 적는다. */
const differ = shots => tool.evaluate(async shots => {
  const images = await Promise.all(shots.map(async shot => createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob())));
  const width = Math.max(...images.map(image => image.width)), height = Math.max(...images.map(image => image.height));
  const [a, b] = images.map(image => { const context = new OffscreenCanvas(width, height).getContext("2d"); context.drawImage(image, 0, 0); return context.getImageData(0, 0, width, height).data; });
  let pixels = 0, delta = 0; const box = [width, height, 0, 0];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const at = 4 * (y * width + x); if (a[at] !== b[at] || a[at + 1] !== b[at + 1] || a[at + 2] !== b[at + 2]) { pixels++; delta = Math.max(delta, ...[0, 1, 2].map(channel => Math.abs(a[at + channel] - b[at + channel]))); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); } }
  return { sizes: images.map(image => `${image.width}x${image.height}`), pixels, delta, box };
}, shots.map(shot => shot.toString("base64")));
const rest = [], cells = [];
try {
  const jobs = Object.entries(scenes).filter(([name]) => !only || only.includes(name)).flatMap(([name, scene]) => sizes.map(size => ({ name, scene, size })));
  await Promise.all(Array.from({ length: 5 }, async () => { for (let job; (job = jobs.shift());) {
    const pages = await Promise.all(webs.map(web => openPage(web, job.scene, job.size)));
    const shots = await Promise.all(pages.map(page => page.screenshot({ fullPage: true })));
    const same = shots[0].equals(shots[1]), id = `${job.name}-${job.size[0]}`;
    if (!same) await Promise.all(shots.map((shot, index) => writeFile(join(output, `${id}-${index ? "after" : "before"}.png`), shot)));
    rest.push({ id, same, ...same ? {} : await differ(shots) }); await Promise.all(pages.map(page => page.close()));
  } }));
  // 요약 칸.
  for (const size of only ? [] : [sizes[0], sizes[3]]) {
    const seen = await Promise.all(webs.map(async web => {
      const page = await openPage(web, scenes.list, size), found = {};
      const look = async (name, cell) => { const style = await cell.evaluate(element => [element, element.parentElement].map(item => Object.fromEntries([...getComputedStyle(item)].map(key => [key, getComputedStyle(item).getPropertyValue(key)])))); found[name] = { style, shot: (await page.locator(".metric-grid").screenshot()) }; };
      for (let index = 0; index < 4; index++) {
        const cell = page.locator(".metric-choice").nth(index), name = `${await cell.getAttribute("aria-pressed") === "true" ? "고른 칸" : "칸"} ${index + 1}`;
        await page.mouse.move(0, 0); await look(`${name} 기본`, cell);
        await cell.hover(); await look(`${name} 가리킴`, cell);
        await page.mouse.down(); await look(`${name} 누름`, cell); await page.mouse.move(0, 0); await page.mouse.up();
        await cell.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); await look(`${name} 초점`, cell); await page.evaluate(() => document.activeElement?.blur());
      }
      await page.close(); return found;
    }));
    for (const name of Object.keys(seen[0])) cells.push({ width: size[0], name, style: seen[0][name].style.flatMap((before, at) => Object.keys({ ...before, ...seen[1][name].style[at] }).filter(key => before[key] !== seen[1][name].style[at][key]).map(key => `${key}: ${before[key]} → ${seen[1][name].style[at][key]}`)), picture: seen[0][name].shot.equals(seen[1][name].shot) ? null : await differ([seen[0][name].shot, seen[1][name].shot]) });
  }
} finally { await browser.close(); await Promise.all(webs.map(web => web.close())); }
const buildId = async folder => (await readFile(join(folder, "BUILD_ID"), "utf8")).trim();
const result = { head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), beforeBuild: await buildId(resolve(before, "apps/web/.next")), afterBuild: await buildId(process.env.SELF ? resolve(before, "apps/web/.next") : "apps/web/.next"), observedAt: new Date().toISOString(),
  summaryCells: { count: cells.length, different: cells.filter(item => item.style.length || item.picture) }, rest: { count: rest.length, same: rest.filter(item => item.same).length, different: rest.filter(item => !item.same).map(({ id, sizes, pixels, delta, box }) => ({ id, sizes, pixels, delta, box })).sort((a, b) => b.pixels - a.pixels || a.id.localeCompare(b.id)) } };
if (!only) await writeFile(join(output, process.env.SELF ? "compare-self.json" : "compare.json"), JSON.stringify(result, null, 1) + "\n");
console.log(JSON.stringify({ ...result, rest: { ...result.rest, different: result.rest.different.map(item => `${item.id} ${item.pixels}/${item.delta}`) } }));
