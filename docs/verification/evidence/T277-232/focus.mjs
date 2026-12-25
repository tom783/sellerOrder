// 키보드로 옮긴 초점이 보이는지 찍는다: node docs/verification/evidence/T277-232/focus.mjs <출력 폴더>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { dispatchApi } from "../../../../tests/e2e/dispatch-fixture.ts";
const output = process.argv[2];
await mkdir(output, { recursive: true });
const web = await startSmokeWeb(), browser = await chromium.launch();
const active = page => page.evaluate(() => [document.activeElement?.textContent, document.activeElement?.getAttribute("aria-expanded"), getComputedStyle(document.activeElement).outline].join(" | "));
try {
  await Promise.all([["focus-sheet", 1440, "", /^여수예시수산/], ["focus-sheet", 390, "", /^여수예시수산/], ["focus-fold", 390, "", /^펼치기|^접기/], ["focus-back", 1440, "&product=product-6", /^발주 요약 보기/], ["focus-returned", 1440, "&product=product-6", /^발주 요약 보기/], ["focus-row", 1440, "", /^여수 돌산/]].map(async ([name, width, extra, wanted]) => {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await dispatchApi(page);
    await page.goto(`${web.url}/?homeFilter=today_dispatch${extra}`);
    await page.waitForLoadState("networkidle");
    for (let index = 0; index < 60 && !wanted.test(await page.evaluate(() => document.activeElement?.textContent ?? "")); index++) await page.keyboard.press("Tab");
    if (name === "focus-sheet" || name === "focus-fold" || name === "focus-returned") { await page.keyboard.press("Enter"); await page.waitForTimeout(500); }
    console.log(name, width, await active(page));
    await page.screenshot({ path: join(output, `${name}-${width}.png`) });
  }));
} finally { await browser.close(); await web.close(); }
