import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { cp } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, expect as browserExpect } from "@playwright/test";
import { expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";

it("실제 웹에서 보관 상품을 골라 같은 서버와 DB의 발주를 읽고 활성 상품으로 전환한다", async () => {
  const pg = await fixture();
  const owner = await pg.owner("실제 웹 합성 판매자"), data = await seedReadProvider(pg, owner, 2);
  await seedTodayDispatch(pg, owner, data);
  await pg.setup.query("UPDATE products SET retired_at=clock_timestamp() WHERE id=$1", [data.productIds[0]]);
  const reservation = createServer(); reservation.listen(0, "127.0.0.1"); await once(reservation, "listening");
  const address = reservation.address(); if (!address || typeof address === "string") throw new Error("전용 포트가 필요합니다.");
  const port = address.port; await new Promise<void>(resolve => reservation.close(() => resolve()));
  const web = new URL("../../../apps/web/", import.meta.url);
  if (!existsSync(fileURLToPath(new URL(".next/standalone/apps/web/server.js", web)))) {
    execFileSync("pnpm", ["--filter", "@sellerorder/web", "build"], { cwd: fileURLToPath(new URL("../../../", import.meta.url)), stdio: "pipe" });
  }
  await cp(new URL(".next/static/", web), new URL(".next/standalone/apps/web/.next/static/", web), { recursive: true });
  const child = spawn(process.execPath, [fileURLToPath(new URL(".next/standalone/apps/web/server.js", web))], { env: { ...process.env, DATABASE_URL: pg.appUrl,
    CONSENT_MANIFEST_DIGEST: pg.manifestDigest, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port) }, stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* 준비 대기 */ } await new Promise(resolve => setTimeout(resolve, 100)); }
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await context.addCookies([{ name: "so_session", value: owner.token, url: `${base}/v1` }]);
      const page = await context.newPage(); const paths: string[] = [];
      page.on("response", response => { if (response.url().includes("/v1/home/products/")) paths.push(`${new URL(response.url()).pathname}:${response.status()}`); });
      await page.goto(base);
      const legacy = await page.request.get(`${base}/v1/products/${data.productIds[1]}`);
      expect(legacy.status()).toBe(404); expect((await legacy.json()).code).toBe("NOT_FOUND");
      await page.getByRole("button", { name: "보낼 발주로 상품 거르기" }).click();
      await page.getByRole("link", { name: /가 합성 상품 000/ }).first().click();
      const detail = page.getByRole("region", { name: "선택한 상품 발주 내역" });
      await browserExpect(detail).toContainText("가 합성 상품 000"); await browserExpect(detail).toContainText("주문 1건");
      await page.getByRole("link", { name: /가 합성 상품 001/ }).first().click();
      await browserExpect(detail).toContainText("가 합성 상품 001");
      expect(paths).toEqual([`/v1/home/products/${data.productIds[0]}/dispatches:200`, `/v1/home/products/${data.productIds[1]}/dispatches:200`]);
      if (process.env.T277134_SCREENSHOT) await page.screenshot({ path: process.env.T277134_SCREENSHOT, fullPage: true });
      await context.close();
    } finally { await browser.close(); }
  } finally { child.kill("SIGTERM"); await once(child, "exit"); await pg.close(); }
}, 90_000);
