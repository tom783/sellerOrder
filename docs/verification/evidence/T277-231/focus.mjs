// 키보드로 옮긴 초점과 200% 확대를 찍는다: node docs/verification/evidence/T277-231/focus.mjs <출력 폴더>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { detailApi } from "../../../../tests/e2e/task-detail-data.ts";
import { scenes } from "./scenes.mjs";
const output = process.argv[2];
if (!output) throw new Error("출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const web = await startSmokeWeb(), browser = await chromium.launch();
// 200% 확대는 1440×900 화면에서 CSS 폭이 절반이 되는 것과 같다.
const shots = [
  ["focus-fold-1440", { width: 1440, height: 900 }, 1, "several", ".task-fold:not([data-open]) h2 button"],
  ["focus-fold-390", { width: 390, height: 844 }, 1, "several", ".task-fold:not([data-open]) h2 button"],
  ["focus-recheck-1440", { width: 1440, height: 900 }, 1, "unread", ".task-recheck button"],
  ["zoom200-several", { width: 720, height: 450 }, 2, "several", ".task-fold[data-open] h2 button"],
];
try {
  await Promise.all(shots.map(async ([name, viewport, deviceScaleFactor, scene, selector]) => {
    const page = await browser.newPage({ viewport, deviceScaleFactor });
    await detailApi(page, scenes[scene]);
    await page.goto(`${web.url}/?product=product-1`);
    await page.locator(selector).first().waitFor();
    await page.waitForLoadState("networkidle");
    let tabs = 0;
    while (!await page.evaluate(value => document.activeElement?.matches(value), selector)) { if (++tabs > 80) throw new Error(`${name}: 키보드로 닿지 못했습니다.`); await page.keyboard.press("Tab"); }
    console.log(name, `Tab ${tabs}번`, await page.evaluate(() => ({ text: document.activeElement?.textContent, outline: getComputedStyle(document.activeElement).outline, overflow: document.documentElement.scrollWidth - innerWidth })));
    await page.screenshot({ path: join(output, `${name}.png`) });
    await page.close();
  }));
} finally { await browser.close(); await web.close(); }
