// 가운데 제목의 높이를 고치기 전 빌드와 지금 빌드에서 재고, 쌓는 폭(959까지)은 그림도 견준다: node docs/verification/evidence/T277-275/recheck/titles.mjs <고치기 전 standalone 폴더> <출력 파일>
import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { startSmokeWeb } from "../../../../../apps/web/smoke-server.ts";
import { startBefore } from "../before.mjs";
import { scenes } from "./scenes.mjs";

const [before, output] = process.argv.slice(2);
const webs = [await startBefore(before), await startSmokeWeb()], browser = await chromium.launch(), rows = [];
const names = ["checking", "unread", "stale-zero", "unknown-row", "zero", "partial-rows"], widths = [1440, 1024, 960, 768, 390, 360, 320];
const look = async (web, { api, path, ready }, width) => {
  const page = await browser.newPage({ viewport: { width, height: width < 768 ? 844 : 900 }, reducedMotion: "reduce" }); await api(page); await page.goto(web.url + path); await (ready ? page.locator(ready).first().waitFor().then(() => page.waitForTimeout(500)) : page.waitForLoadState("networkidle")); await page.evaluate(() => document.fonts.ready);
  const found = await page.evaluate(() => {
    const top = element => element && element.getBoundingClientRect().top, title = [...document.querySelectorAll(".task-results h2")].find(item => /^(지금 할 일이 없어요|할 일을 .*(있어요|못했어요))$/.test(item.textContent)), side = [...document.querySelectorAll(".work-area h2")].find(item => item.textContent === "판매처 상태");
    const list = document.querySelector(".task-results");
    return { title: top(title), fromSurface: top(title) - top(document.querySelector(".work-surface")), side: top(side) ?? null, scroll: list.scrollHeight - list.clientHeight };
  });
  const shot = await page.screenshot({ fullPage: true }); await page.close(); return { ...found, shot };
};
const tool = await browser.newPage();
/** 다른 픽셀의 수와 가장 큰 색 차이(0~255). 같은 빌드에서도 글자 가장자리의 몇 픽셀은 그릴 때마다 달라질 수 있다. */
const differ = (a, b) => a.equals(b) ? { pixels: 0 } : tool.evaluate(async shots => {
  const [a, b] = await Promise.all(shots.map(async shot => { const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), context = new OffscreenCanvas(image.width, image.height).getContext("2d"); context.drawImage(image, 0, 0); return { size: [image.width, image.height].join("x"), data: context.getImageData(0, 0, image.width, image.height).data }; }));
  if (a.size !== b.size) return { sizes: [a.size, b.size] };
  let pixels = 0, delta = 0; for (let index = 0; index < a.data.length; index += 4) { const most = Math.max(...[0, 1, 2].map(step => Math.abs(a.data[index + step] - b.data[index + step]))); if (most) { pixels++; delta = Math.max(delta, most); } } return { pixels, delta };
}, [a, b].map(shot => shot.toString("base64")));
try {
  const jobs = names.flatMap(name => widths.map(width => ({ name, width })));
  await Promise.all(Array.from({ length: 4 }, async () => { for (let job; (job = jobs.shift());) {
    const [{ shot: a, ...was }, { shot: b, ...now }] = await Promise.all(webs.map(web => look(web, scenes[job.name], job.width)));
    rows.push({ ...job, was, now, ...job.width < 960 && { picture: await differ(a, b) } });
  } }));
  rows.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name) || b.width - a.width); await writeFile(output, "[\n" + rows.map(row => " " + JSON.stringify(row)).join(",\n") + "\n]\n");
  for (const { name, width, was, now, picture } of rows) console.log(name, width, was.fromSurface, "→", now.fromSurface, "오른쪽", now.side === null ? "-" : now.side - now.title, "넘김", was.scroll, "→", now.scroll, picture ? JSON.stringify(picture) : "");
} finally { await browser.close(); for (const web of webs) await web.close(); }
