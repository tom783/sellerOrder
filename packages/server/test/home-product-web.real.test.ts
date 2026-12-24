import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { cp } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chromium, expect as browserExpect } from "@playwright/test";
import { expect, it } from "vitest";
import { fixture } from "./pg-fixture.ts";
import { seedReadProvider, seedTodayDispatch } from "./fixtures/read-provider.ts";

it("실제 웹에서 보관 상품을 골라 같은 서버와 DB의 발주를 읽고 활성 상품으로 전환한 뒤 상품 상세를 연다", async () => {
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
      await page.getByRole("button", { name: "보낼 발주로 상품 거르기" }).click();
      await page.getByRole("link", { name: /가 합성 상품 000/ }).first().click();
      const detail = page.getByRole("region", { name: "선택한 상품 발주 내역" });
      await browserExpect(detail).toContainText("가 합성 상품 000"); await browserExpect(detail).toContainText("주문 1건");
      await page.getByRole("link", { name: /가 합성 상품 001/ }).first().click();
      await browserExpect(detail).toContainText("가 합성 상품 001");
      expect(paths).toEqual([`/v1/home/products/${data.productIds[0]}/dispatches:200`, `/v1/home/products/${data.productIds[1]}/dispatches:200`]);
      if (process.env.T277134_SCREENSHOT) await page.screenshot({ path: process.env.T277134_SCREENSHOT, fullPage: true });

      // T277-220: 상품 상세와 발주 내역의 "다음 발주" 칸이 실제 getProduct 응답을 그대로 보인다.
      const shot = async (name: string) => { if (process.env.T277220_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.T277220_SCREENSHOT_DIR}/${name}.png`, fullPage: true }); };
      const open = async (path: string, id: string) => {
        const [response] = await Promise.all([page.waitForResponse(value => new URL(value.url()).pathname === `/v1/products/${id}`), page.goto(`${base}${path}`)]);
        return response.status();
      };
      const next = page.getByRole("region", { name: "다음 발주" });
      const [archived, active] = data.productIds as [string, string];
      expect(await open(`/products/${active}`, active)).toBe(200);
      await browserExpect(page.getByRole("heading", { level: 1, name: "가 합성 상품 001" })).toBeVisible();
      await browserExpect(next).toContainText("확인되지 않음"); await browserExpect(next).toContainText("판정 기준");
      await browserExpect(page.getByRole("region", { name: "판매 금액" })).toContainText("취소 0건 · 반품 0건");
      await shot("product-active");
      expect(await open(`/sales/batches?productId=${active}`, active)).toBe(200);
      await browserExpect(next).toContainText("확인되지 않음"); await browserExpect(next).toContainText("판정 기준");
      await shot("batches-active");
      // 보관 상품: 금액 의미를 모르는 판매가 있어 "정보 없음"과 미확인 건수가 보인다.
      expect(await open(`/products/${archived}`, archived)).toBe(200);
      await browserExpect(page.getByRole("heading", { level: 1, name: "가 합성 상품 000" })).toBeVisible();
      await browserExpect(page.getByRole("region", { name: "판매 금액" })).toContainText("정보 없음");
      await browserExpect(page.getByRole("region", { name: "판매 금액" })).toContainText("미확인 2건 제외");
      await browserExpect(next).toContainText("확인되지 않음");
      await shot("product-archived");
      const missing = randomUUID();
      expect(await open(`/products/${missing}`, missing)).toBe(404);
      await browserExpect(next).toHaveCount(0);
      await shot("product-missing");
      await context.close();
    } finally { await browser.close(); }
  } finally { child.kill("SIGTERM"); await once(child, "exit"); await pg.close(); }
}, 90_000);
