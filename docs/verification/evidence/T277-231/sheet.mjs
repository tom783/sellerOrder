// 캡처 여러 장을 한 장에 모아 본다: node sheet.mjs <폴더> <출력.png> <이름[@x,y,폭,높이]>…
import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
const [folder, output, ...names] = process.argv.slice(2);
const cells = await Promise.all(names.map(async entry => {
  const [name, crop] = entry.split("@"), box = crop?.split(",").map(Number);
  const src = `data:image/png;base64,${(await readFile(join(folder, `${name}.png`))).toString("base64")}`;
  return `<figure><figcaption>${name}</figcaption><div${box ? ` style="overflow:hidden;width:${box[2]}px;height:${box[3]}px"` : ""}><img src="${src}"${box ? ` style="margin:${-box[1]}px 0 0 ${-box[0]}px"` : ""}></div></figure>`;
}));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 400 } });
await page.setContent(`<style>body{margin:0;padding:16px;display:inline-flex;gap:16px;align-items:flex-start;background:#8a8f98;color:#fff;font:14px/20px sans-serif}figure{margin:0}img{display:block}</style>${cells.join("")}`);
await page.locator("body").screenshot({ path: output });
await browser.close();
