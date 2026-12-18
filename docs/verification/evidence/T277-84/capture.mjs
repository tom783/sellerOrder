// 실행: Node 26.15.0 capture.mjs <이 워크트리 production URL>
import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fixtureApi } from "../../../../tests/e2e/fixtures.ts";
const output = new URL("./", import.meta.url);
const source = JSON.parse(await readFile(new URL("../../../../apps/web/.next/T277-84-source.json", import.meta.url), "utf8"));
const { files, ...build } = source;
for (const [path, sha] of Object.entries(files)) {
  if (createHash("sha256").update(await readFile(new URL(`../../../../${path}`, import.meta.url))).digest("hex") !== sha) throw new Error(`동결 판과 다른 파일: ${path}`);
}
const browser = await chromium.launch();
const page = await browser.newPage();
await fixtureApi(page);
const observations = [], hashes = {}, errors = [];
page.on("pageerror", error => errors.push(String(error)));
const wait = ms => page.waitForTimeout(ms);
async function record(name, capture = true) {
  const state = await page.evaluate(() => {
    const rect = selector => { const el = document.querySelector(selector); if (!el) return null; const {x,y,width,height}=el.getBoundingClientRect(); return {x,y,width,height,overflow:el.scrollWidth-el.clientWidth}; };
    const menu = document.querySelector(".work-menu"), style = getComputedStyle(menu);
    return { at: new Date().toISOString(), viewport: [innerWidth,innerHeight], scrollX, scrollWidth:document.documentElement.scrollWidth, slot:rect(".work-menu-slot"), index:rect(".product-index"), detail:rect(".work-area"), menu:rect(".work-menu"), open:menu.dataset.open, clip:style.clipPath, transition:style.transitionDuration, easing:style.transitionTimingFunction, shadow:style.boxShadow, background:style.backgroundColor, delays:[style.getPropertyValue("--work-menu-open-delay"),style.getPropertyValue("--work-menu-close-delay")], focus:document.activeElement?.getAttribute("aria-label")??document.activeElement?.textContent, focusVisible:document.activeElement?.matches(":focus-visible"), exception:document.querySelector(".work-shell").getAttribute("data-qa-allow"), homeCurrent:document.querySelector('.menu-link[aria-label="홈"]').getAttribute("aria-current") };
  });
  observations.push({name,...state});
  if (capture) { const path = new URL(`${name}.png`,output); await page.screenshot({path:path.pathname}); hashes[`${name}.png`]=createHash("sha256").update(await readFile(path)).digest("hex"); }
}
async function load(path="/") { await page.mouse.move(900,10);await page.goto(process.argv[2]+path);await page.locator(".product-index-row").last().waitFor({state:"attached"});await page.evaluate(()=>document.fonts.ready);await wait(400); }
for (const [width,height] of [[1440,900],[1182,768],[1181,768],[1024,768],[390,844],[320,568]]) {
  await page.setViewportSize({width,height});
  for (const [path,state] of [["/","home"],["/?product=product-1","home-selected"],["/products/product-1","product"]]) {
    await load(path);await record(`${state}-${width}-collapsed`);
    if (width===1440) {await page.locator(".work-area").evaluate(el=>{el.scrollTop=el.scrollHeight});await page.locator(".product-results").evaluate(el=>{el.scrollTop=el.scrollHeight});await record(`${state}-${width}-bottom`);}
    if (width===1024||width===320) {
      await page.mouse.move(35,126);await wait(45);await record(`${state}-${width}-pending`,false);
      await wait(100);await record(`${state}-${width}-transition`,false);
      await wait(220);await record(`${state}-${width}-hover`);
      await page.keyboard.press("Escape");await wait(45);await record(`${state}-${width}-escape-transition`,false);
      await wait(230);await record(`${state}-${width}-escape`);
      await page.mouse.move(35,178);await wait(300);await record(`${state}-${width}-escape-internal`,false);
    }
    if (width===320||width===390) {await page.mouse.move(900,10);await page.evaluate(()=>scrollTo(document.documentElement.scrollWidth,0));await record(`${state}-${width}-right`);}
  }
}
await page.setViewportSize({width:1024,height:768});
await load();await page.keyboard.press("Tab");await page.keyboard.press("Tab");await wait(350);await record("keyboard-focus-open");
await page.keyboard.press("Escape");await wait(250);await record("keyboard-escape");
await page.keyboard.press("Tab");await wait(300);await record("keyboard-internal-tab");
await page.keyboard.press("Shift+Tab");await page.keyboard.press("Shift+Tab");await page.keyboard.press("Tab");await wait(350);await record("keyboard-external-reentry");
await page.keyboard.press("Shift+Tab");await wait(450);await record("keyboard-leave");
await page.mouse.move(35,126);await wait(350);await page.keyboard.press("Tab");await page.mouse.move(900,10);await wait(450);await record("pointer-leaves-focus-remains");
await page.mouse.move(35,126);await page.keyboard.press("Shift+Tab");await wait(450);await record("focus-leaves-pointer-remains");
await page.mouse.move(900,10);await wait(450);await record("both-leave");
await page.emulateMedia({reducedMotion:"reduce"});await load();await page.mouse.move(35,126);await record("reduced-hover");await page.keyboard.press("Escape");await record("reduced-escape");await page.mouse.move(900,10);await page.keyboard.press("Tab");await page.keyboard.press("Tab");await record("reduced-focus");
await page.emulateMedia({reducedMotion:"no-preference"});
for (const path of ["/sales/orders","/settings/connections","/search"]) { await page.setViewportSize({width:1024,height:768});await load(path);await record(`consumer-${path.split("/").at(-1)}`); }
await writeFile(new URL("observations.json",output),JSON.stringify({source:build, browser:browser.version(),observedAt:new Date().toISOString(),errors,observations},null,2)+"\n");
await writeFile(new URL("capture-sha256.json",output),JSON.stringify(hashes,null,2)+"\n");
await writeFile(new URL("capture-source.json",output),JSON.stringify({...build,url:process.argv[2],browser:browser.version(),observedAt:new Date().toISOString(),head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),captures:Object.keys(hashes).length},null,2)+"\n");
await browser.close();
