// 키보드로 옮긴 초점이 보이는지 찍는다: node docs/verification/evidence/T277-230/focus.mjs <출력 폴더>
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { allRows, batchRow, deadlineRow, listApi, manyBatches } from "../../../../tests/e2e/task-list-data.ts";
const output = process.argv[2];
await mkdir(output, { recursive: true });
const web = await startSmokeWeb(), browser = await chromium.launch();
const active = page => page.evaluate(() => [document.activeElement?.textContent, document.activeElement?.getAttribute("aria-expanded"), getComputedStyle(document.activeElement).outline].join(" | "));
try {
  const items = [deadlineRow, ...manyBatches.map(item => batchRow(item)), ...allRows.slice(4)];
  // 이름, 폭, 초점을 옮겨 갈 자리의 글, Enter를 누르는가
  await Promise.all([["focus-unrelated", 1440, /^상품과 무관한/], ["focus-row", 1440, /^해남 꿀고구마/], ["focus-row", 390, /^해남 꿀고구마/], ["focus-open", 1440, /^동해예시수산/, true], ["focus-fold", 1440, /^나머지 발주/], ["focus-unfold", 390, /^나머지 발주/, true], ["focus-normal", 1440, /^상품 메뉴로 가기/]].map(async ([name, width, wanted, press]) => {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await listApi(page, { items, rows: manyBatches });
    await page.goto(`${web.url}/`);
    await page.waitForLoadState("networkidle");
    for (let index = 0; index < 60 && !wanted.test(await page.evaluate(() => document.activeElement?.textContent ?? "")); index++) await page.keyboard.press("Tab");
    if (press) { await page.keyboard.press("Enter"); await page.waitForTimeout(500); }
    console.log(name, width, await active(page));
    await page.screenshot({ path: join(output, `${name}-${width}.png`) });
  }));
} finally { await browser.close(); await web.close(); }
