// 상태 판(1229:50384)과 나란히 볼 상태표를 실제 화면에서 찍는다: node docs/verification/evidence/T277-275/states.mjs <출력 폴더>
// 줄마다 누르는 것 하나, 칸마다 기본·가리킴·누름·초점·못 누름. 스위치와 상세의 입력 칸은 아직 화면이 없어 부품만 띄워 찍는다.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import { mount } from "../../../../tests/e2e/controls-mount.ts";
import { mountServer } from "../../../../tests/e2e/vite-mount.ts";
import { scenes } from "./scenes.mjs";

const [output] = process.argv.slice(2);
if (!output) throw new Error("출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
// [장면, 이름, 고르개, 몇 번째, 못 누르는 모습을 찍을 고르개, 폭(없으면 1440)]
const spots = [
  ["mount", "주 버튼", "#primary", 0, "#primary-blocked"], ["mount", "테두리 버튼", "#outline", 0, "#outline-blocked"], ["mount", "글자 버튼", "#text", 0, "#text-blocked"],
  ["mount", "스위치 켜짐", "#switch-on", 0, "#switch-on-blocked"], ["mount", "스위치 꺼짐", "#switch-off", 0, "#switch-off-blocked"],
  ["mount", "입력 칸", ".task-field:has-text('우편번호') input", 0], ["mount", "눌러서 여는 칸", ".task-field select", 0], ["mount", "잘못 적은 칸", "input[aria-invalid=true]", 0],
  ["detail-partial", "다시 확인하기(주 버튼)", ".work-area .task-recheck button", 0], ["detail-unread", "다시 확인하기(글자 버튼)", ".work-area .task-single button", 0],
  ["dispatch", "펼치기", ".dispatch-fold-row > button", 0], ["dispatch", "공급처 이름 줄", ".dispatch-sheet h4 > button", 1], ["dispatch-open", "펼친 공급처", ".dispatch-sheet h4 > button", 0], ["dispatch", "발주 상품 줄", ".dispatch-row", 1],
  ["dispatch-product", "‹ 발주 요약 보기", ".to-dispatch-summary", 0], ["list", "할 일 줄", "a.task-row:not([aria-current])", 0], ["list", "고른 할 일 줄", "a.task-row[aria-current]", 0], ["list", "상품과 무관한 할 일", ".task-unrelated", 0],
  ["list", "검색 칸", ".product-search input:visible", 0], ["list", "검색 버튼", ".product-search button:visible", 0], ["detail", "접힌 할 일", ".work-area h2 > button[aria-expanded=false]", 0], ["detail", "펼친 할 일", ".work-area h2 > button[aria-expanded=true]", 0],
  ["detail-products", "나머지 상품 보기", ".affected-products button", 0], ["products", "상품 줄", ".product-index-row:not([aria-current])", 1], ["product", "‹ 상품(390)", ".product-back", 0, undefined, 390],
];
const web = await startSmokeWeb(), parts = await mountServer("controls-states", mount), browser = await chromium.launch(), rows = [];
try {
  const jobs = spots.map((spot, at) => ({ spot, at }));
  await Promise.all(Array.from({ length: 5 }, async () => { for (let job; (job = jobs.shift());) {
    const [scene, name, selector, nth, blocked, width = 1440] = job.spot, page = await browser.newPage({ viewport: { width, height: scene === "mount" ? 1700 : 900 }, reducedMotion: "reduce" });
    if (scene === "mount") { await page.goto(parts.url); await page.waitForFunction(() => window.ready); await page.addStyleTag({ content: "#root { width: 420px; } .work-area { background: var(--color-bg-surface); }" }); }
    else { const { api, path, open } = scenes[scene]; await api(page); await page.goto(web.url + path); if (open) await page.locator(open).first().click(); }
    const target = page.locator(selector).nth(nth);
    await target.waitFor(); await page.waitForLoadState("networkidle"); await page.evaluate(() => document.fonts.ready); await target.scrollIntoViewIfNeeded();
    const shot = async item => { const box = await item.boundingBox(); return (await page.screenshot({ clip: { x: Math.max(0, box.x - 20), y: Math.max(0, box.y - 10), width: Math.min(box.width + 40, 330), height: box.height + 20 } })).toString("base64"); };
    await page.mouse.move(0, 0); const cells = [await shot(target)];
    await target.hover(); cells.push(await shot(target));
    await page.mouse.down(); cells.push(await shot(target)); await page.mouse.move(0, 0); await page.mouse.up();
    await target.focus(); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); cells.push(await shot(target));
    if (blocked) cells.push(await shot(page.locator(blocked)));
    rows[job.at] = { name, cells }; await page.close();
  } }));
  const sheet = await browser.newPage({ viewport: { width: 1900, height: 900 } });
  await sheet.setContent(`<style>body{margin:24px;font:14px sans-serif}td,th{padding:6px 10px;text-align:left;border-bottom:1px solid #ddd;vertical-align:middle}img{display:block}</style><table><tr><th></th>${["기본", "가리킴", "누름", "초점", "못 누름"].map(name => `<th>${name}</th>`).join("")}</tr>${rows.map(row => `<tr><th>${row.name}</th>${row.cells.map(cell => `<td><img src="data:image/png;base64,${cell}"></td>`).join("")}</tr>`).join("")}</table>`);
  await writeFile(join(output, "states-1440.png"), await sheet.screenshot({ fullPage: true }));
} finally { await browser.close(); await web.close(); await parts.close(); }
