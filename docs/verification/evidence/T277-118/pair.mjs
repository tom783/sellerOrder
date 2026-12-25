// 앞뒤 캡처를 한 장에 나란히 놓고 출처를 적는다: node pair.mjs <앞 폴더> <뒤 폴더> <출력 폴더>
import { chromium } from "@playwright/test";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
const [before, after, output] = process.argv.slice(2);
await mkdir(output, { recursive: true });
const sources = await Promise.all([before, after].map(async folder => JSON.parse(await readFile(join(folder, "source.json"), "utf8"))));
const caption = (title, { head, dirty, buildId, observedAt }) => `${title} · ${head.slice(0, 7)}(${dirty ? "dirty" : "clean"}) · 빌드 ${buildId} · ${new Date(observedAt).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" })} KST`;
const names = (await readdir(after)).filter(name => name.endsWith(".png"));
const browser = await chromium.launch();
try {
  await Promise.all(Array.from({ length: 4 }, async () => { for (let name; (name = names.pop());) {
    const width = Number(name.match(/-(\d+)\.png$/)[1]);
    const page = await browser.newPage({ viewport: { width: width * 2 + 72, height: 400 } });
    const image = async folder => `data:image/png;base64,${(await readFile(join(folder, name))).toString("base64")}`;
    const figure = async (folder, title, source) => `<figure><figcaption>${caption(title, source)} · 폭 ${width}</figcaption><img src="${await image(folder)}"></figure>`;
    await page.setContent(`<style>body{margin:0;padding:24px;display:flex;gap:24px;background:#8a8f98;font:14px/20px "Apple SD Gothic Neo",sans-serif;color:#fff}figure{margin:0;width:${width}px}figcaption{min-height:60px}img{display:block}</style>${await figure(before, "앞", sources[0])}${await figure(after, "뒤", sources[1])}`);
    await page.screenshot({ path: join(output, name), fullPage: true });
    await page.close();
  } }));
} finally { await browser.close(); }
