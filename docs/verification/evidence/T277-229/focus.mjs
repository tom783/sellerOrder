// 키보드로 옮긴 초점이 보이는지 찍는다: node docs/verification/evidence/T277-229/focus.mjs <출력 폴더>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { fixtureApi } from "../../../../tests/e2e/fixtures.ts";
const output = process.argv[2];
await mkdir(output, { recursive: true });
const web = await startSmokeWeb(), browser = await chromium.launch();
try {
  await Promise.all([["focus-submenu-1440", 1440, 900, 7], ["focus-panel-390", 390, 844, 3]].map(async ([name, width, height, tabs]) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await fixtureApi(page);
    await page.goto(web.url + "/products/mapping");
    await page.waitForLoadState("networkidle");
    for (let index = 0; index < tabs; index++) await page.keyboard.press("Tab");
    if (width < 1200) { await page.keyboard.press("Enter"); await page.waitForLoadState("networkidle"); await page.waitForTimeout(150); }
    console.log(name, await page.evaluate(() => document.activeElement?.textContent));
    await page.screenshot({ path: join(output, `${name}.png`) });
  }));
} finally { await browser.close(); await web.close(); }
