import { expect, test } from "@playwright/test";
import { connectionSummary, fixtureApi, homeSummary, problem, products } from "./fixtures.ts";

const product = products[0]!;
const screens = [
  { name: "상품 상세", path: `/products/${product.id}`, api: `/v1/products/${product.id}`, heading: product.name, readLabel: "상품 상세" },
  { name: "상품 연결", path: "/products/mapping", api: "/v1/listing-connection-rows", heading: `연결 필요 ${connectionSummary.totalCount}개`, readLabel: "연결 필요 목록" },
];

for (const screen of screens) {
  for (const outcome of ["성공", "오류", "2초 넘게 지연"] as const) {
    test(`${screen.name} 본문 ${outcome} 시 본문·상품 목록·메뉴 순으로 읽는다`, async ({ page }) => {
      await fixtureApi(page);
      const clockStart = Date.UTC(2026, 11, 30);
      await page.clock.install({ time: clockStart });
      await page.clock.pauseAt(clockStart + 1_000);

      const body = Promise.withResolvers<void>();
      const list = Promise.withResolvers<void>();
      const menu = Promise.withResolvers<void>();
      const requested: string[] = [];
      await page.route(url => url.pathname === screen.api, async route => {
        requested.push("본문");
        await body.promise;
        return outcome === "오류"
          ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })
          : route.fallback();
      });
      await page.route(url => url.pathname === "/v1/products", async route => {
        requested.push("상품 목록");
        await list.promise;
        return route.fallback();
      });
      await page.route(url => url.pathname === "/v1/home/menu-summary", async route => {
        requested.push("메뉴");
        await menu.promise;
        return route.fallback();
      });

      const content = page.locator(".work-content");
      const heading = content.getByRole("heading", { name: screen.heading, exact: true });
      const loading = content.getByText(`${screen.readLabel} 불러오는 중입니다.`, { exact: true });
      const home = page.getByRole("complementary", { name: "작업 메뉴" }).getByRole("link", { name: /^홈/ });
      const badge = home.locator(".urgent-count");
      try {
        await page.goto(screen.path);
        await expect.poll(() => requested).toEqual(["본문"]);
        await expect(home).toHaveAccessibleName("홈");

        if (outcome === "2초 넘게 지연") await page.clock.runFor(2_001);
        else body.resolve();
        await expect.poll(() => requested).toEqual(["본문", "상품 목록"]);

        // 목록 응답을 붙들어 둔 채 본문의 성공, 오류, 지연 상태를 확인한다.
        if (outcome === "성공") await expect(heading).toBeVisible();
        if (outcome === "오류") await expect(content.getByRole("alert")).toHaveText(`${screen.readLabel} · 정보를 불러오지 못했습니다.`);
        if (outcome === "2초 넘게 지연") await expect(loading).toBeVisible();
        await expect(page.locator(".product-index-row")).toHaveCount(0);
        expect(requested).toEqual(["본문", "상품 목록"]);

        list.resolve();
        await expect.poll(() => requested).toEqual(["본문", "상품 목록", "메뉴"]);
        await expect(page.locator(".product-index-row")).toHaveCount(products.length);
        await expect(home).toHaveAccessibleName("홈");
        await expect(badge).toHaveCount(0);

        menu.resolve();
        await expect(home).toHaveAccessibleName(`홈 먼저 확인할 일 ${homeSummary.urgent.value}`);
        if (outcome === "2초 넘게 지연") {
          await expect(loading).toBeVisible();
          body.resolve();
          await expect(heading).toBeVisible();
        }
      } finally {
        body.resolve();
        list.resolve();
        menu.resolve();
      }
    });
  }
}
