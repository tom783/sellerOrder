// 가만히 둔 화면에서 달라진 것과 글자 버튼의 면을 잰다: node docs/verification/evidence/T277-275/rest.mjs <고치기 전 standalone 폴더> <출력 폴더>
// ① 두 빌드의 모든 글의 자리·크기·굵기·색과, 보이는 면·테두리의 자리·색을 견준다(빈 면의 넓이처럼 보이지 않는 것은 뺀다) ② 지금 빌드의 글자 버튼 면이 글 양옆으로 얼마나 넓은지. 누르는 높이도 함께 견준다.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { startSmokeWeb } from "../../../../apps/web/smoke-server.ts";
import * as check from "../../../../tests/e2e/task-check-data.ts";
import { allSent, dispatchApi, nothingRead } from "../../../../tests/e2e/dispatch-fixture.ts";
import { quietApi } from "../../../../tests/e2e/empty-states-data.ts";
import { fixtureApi, problem } from "../../../../tests/e2e/fixtures.ts";
import { lowStock } from "../../../../tests/e2e/task-detail-data.ts";
import * as follow from "../../../../tests/e2e/task-followup-data.ts";
import * as kind from "../../../../tests/e2e/task-kind-data.ts";
import { listApi } from "../../../../tests/e2e/task-list-data.ts";
import { startBefore } from "./before.mjs";
import { limited, scenes as base } from "./scenes.mjs";

const [before, output] = process.argv.slice(2);
if (!before || !output) throw new Error("고치기 전 폴더와 출력 폴더가 필요합니다.");
await mkdir(output, { recursive: true });
const detail = "/?product=product-1", today = "/?homeFilter=today_dispatch";
const task = (...tasks) => ({ api: page => kind.kindApi(page, { tasks }), path: detail });
const scenes = { ...base,
  "list-partial": { api: page => listApi(page, { partial: true }), path: "/" },
  "list-stale": { api: page => listApi(page, { stale: true }), path: "/" },
  "list-failed": { api: page => listApi(page, { status: 503 }), path: "/" },
  "list-unrelated": { api: page => listApi(page), path: "/", open: ".task-unrelated" },
  "list-search-none": { api: page => listApi(page), path: "/?q=없는상품" },
  "quiet-unread": { api: page => quietApi(page, { dispatch: "fail", shops: "fail", salesSize: 20, salesPart: "fail" }), path: "/" },
  "quiet-unread-open": { api: page => quietApi(page, { salesSize: 20, salesPart: "fail" }), path: "/", open: ".sales-more" },
  "quiet-sales-limited": { api: async page => { await quietApi(page, { salesSize: 20 }); await page.route("**/v1/home/product-sales?*", route => route.request().url().includes("cursor=") ? limited(route) : route.fallback()); }, path: "/", open: ".sales-more" },
  "quiet-sales-fail": { api: page => quietApi(page, { sales: "fail" }), path: "/" },
  "quiet-failed": { api: page => quietApi(page, { summary: "fail" }), path: "/" },
  "quiet-part": { api: page => quietApi(page, { dispatch: "part" }), path: "/" },
  "home-failed": { api: page => dispatchApi(page, { home: "fail" }), path: "/" },
  "home-limited": { api: async page => { await dispatchApi(page); await page.route("**/v1/home/summary", limited); }, path: "/" },
  "dispatch-all-sent": { api: page => dispatchApi(page, allSent), path: today },
  "dispatch-nothing": { api: page => dispatchApi(page, nothingRead), path: today },
  "dispatch-failed": { api: page => dispatchApi(page, { dispatches: "fail" }), path: today },
  "dispatch-limited": { api: async page => { await dispatchApi(page); await page.route("**/v1/home/dispatches?*", limited); }, path: today },
  "dispatch-list-failed": { api: page => dispatchApi(page, { list: "fail" }), path: today },
  "dispatch-product-failed": { api: async page => { await dispatchApi(page); await page.route("**/v1/home/products/*/dispatches?*", route => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })); }, path: `${today}&product=product-1` },
  "dispatch-product-limited": { api: async page => { await dispatchApi(page); await page.route("**/v1/home/products/*/dispatches?*", limited); }, path: `${today}&product=product-1` },
  "task-connection": task(kind.connectionRequired), "task-missing-supplier": task(kind.missingSupplier), "task-sheet": task(kind.sheetBlank), "task-tracking": task(kind.trackingInput),
  "task-cancel": task(kind.cancelUndelivered, kind.cancelStopped), "task-return": task(kind.returnChecked), "task-claim-check": task(check.claimCheckExchange), "task-collection": task(follow.collectionNotice), "task-tracking-format": task(check.trackingFormat), "task-supply": task(check.supplyChanged),
  "task-supplier": { api: page => kind.kindApi(page, { tasks: [kind.timeMissing] }), path: "/?task=supplier:supplier-6" },
  "task-unread-product": { api: page => kind.kindApi(page, { tasks: [lowStock], product: null }), path: detail },
  mapping: { api: fixtureApi, path: "/products/mapping" }, batches: { api: fixtureApi, path: "/sales/batches" }, devices: { api: fixtureApi, path: "/settings/devices" }, connections: { api: fixtureApi, path: "/settings/connections" }, search: { api: fixtureApi, path: "/search" }, "search-found": { api: fixtureApi, path: "/search?q=사과" },
};
/** 보이는 것만 적는다. 글은 글마다, 면과 테두리는 요소마다 한 줄이다. */
const read = () => {
  const round = value => Math.round(value * 2) / 2, at = box => [box.left + scrollX, box.top + scrollY, box.width, box.height].map(round).join(" ");
  const clear = color => color === "transparent" || /^rgba\(.*, 0\)$/.test(color), visible = element => element.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const text = [], face = [], buttons = [], press = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    const element = node.parentElement, words = node.data.trim();
    if (!words || !visible(element) || element.closest("script, style, .skip-link, .sr-only")) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    const style = getComputedStyle(element), box = range.getBoundingClientRect(); if (box.width <= 1) continue;
    text.push([words.slice(0, 40), at(box), style.fontSize, style.fontWeight, style.color].join(" | "));
  }
  for (const element of document.body.querySelectorAll("*")) {
    if (!visible(element) || element.closest("script, style, .skip-link, .sr-only")) continue;
    const style = getComputedStyle(element), box = element.getBoundingClientRect(), name = `${element.tagName.toLowerCase()} ${element.textContent.trim().slice(0, 30)}`;
    if (!box.width) continue;
    const sides = ["top", "right", "bottom", "left"].map(side => style.getPropertyValue(`border-${side}-style`) !== "none" && parseFloat(style.getPropertyValue(`border-${side}-width`)) && !clear(style.getPropertyValue(`border-${side}-color`)) ? style.getPropertyValue(`border-${side}-color`) : "-");
    if (!clear(style.backgroundColor) || sides.some(side => side !== "-")) face.push([name, at(box), clear(style.backgroundColor) ? "-" : style.backgroundColor, sides.join(","), style.borderRadius].join(" | "));
    if (element.matches("a, button")) press.push(`누르는 높이 ${element.textContent.trim().slice(0, 30)} | ${round(box.height)}`);
    if (element.matches(".control-text")) {
      const range = document.createRange(); range.selectNodeContents(element); const inner = range.getBoundingClientRect(), card = element.closest(".work-surface, .work-list, .work-area, .work-main")?.getBoundingClientRect();
      buttons.push({ name: element.textContent.trim(), height: round(box.height), left: round(inner.left - box.left), right: round(box.right - inner.right), face: [round(box.left), round(box.right)], card: card && [round(card.left), round(card.right)] });
    }
  }
  return { text, face, buttons, press };
};
const webs = [await startBefore(before), await startSmokeWeb()], browser = await chromium.launch(), found = [], skipped = [];
const sizes = [[1440, 900], [1024, 768], [768, 1024], [390, 844], [360, 780], [320, 568]], only = process.env.ONLY?.split(",");
try {
  const jobs = Object.entries(scenes).filter(([name]) => !only || only.includes(name)).flatMap(([name, scene]) => sizes.map(([width, height]) => ({ name, scene, width, height })));
  await Promise.all(Array.from({ length: 6 }, async () => { for (let job; (job = jobs.shift());) {
    const { name, scene: { api, path, open }, width, height } = job;
    try {
      const [old, now] = await Promise.all(webs.map(async web => {
        const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
        try {
          await api(page); await page.goto(web.url + path); await page.waitForLoadState("networkidle"); await page.evaluate(() => document.fonts.ready);
          if (open && (open !== ".sales-more" || width < 960)) await page.locator(open).first().click({ timeout: 5000 });
          await page.mouse.move(0, 0); await page.evaluate(() => document.activeElement?.blur()); await page.waitForTimeout(250);
          return await page.evaluate(read);
        } finally { await page.close(); }
      }));
      const lost = (a, b) => { const left = [...b]; return a.filter(item => { const index = left.indexOf(item); if (index >= 0) left.splice(index, 1); return index < 0; }); };
      found.push({ id: `${name}-${width}`, texts: now.text.length, gone: [...lost(old.text, now.text), ...lost(old.face, now.face), ...lost(old.press, now.press)], added: [...lost(now.text, old.text), ...lost(now.face, old.face), ...lost(now.press, old.press)], buttons: now.buttons });
    } catch (error) { skipped.push(`${name}-${width}: ${String(error).split("\n")[0]}`); }
  } }));
} finally { await browser.close(); await Promise.all(webs.map(web => web.close())); }
found.sort((a, b) => a.id.localeCompare(b.id));
const buildId = async folder => (await readFile(join(folder, "BUILD_ID"), "utf8")).trim();
const buttons = found.flatMap(({ id, buttons }) => buttons.map(button => ({ id, ...button })));
const wide = buttons.filter(({ left, right, face, card }) => left !== 8 || right !== 8 || card && (face[0] < card[0] || face[1] > card[1]));
const result = { head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), dirty: execFileSync("git", ["status", "--porcelain", "--", "apps"], { encoding: "utf8" }).trim() !== "", beforeBuild: await buildId(resolve(before, "apps/web/.next")), afterBuild: await buildId("apps/web/.next"), observedAt: new Date().toISOString(),
  screens: found.length, skipped, textButtons: { count: buttons.length, names: [...new Set(buttons.map(button => button.name))], wrong: wide }, same: found.filter(item => !item.gone.length && !item.added.length).length, different: found.filter(item => item.gone.length || item.added.length).map(({ id, gone, added }) => ({ id, before: gone, after: added })) };
await writeFile(join(output, "rest.json"), JSON.stringify(result, null, 1) + "\n");
console.log(JSON.stringify({ ...result, different: result.different.length }, null, 1));
