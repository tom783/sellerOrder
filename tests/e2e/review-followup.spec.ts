import { expect, test } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { fixtureProductId, batches, connectionRows, connectionSummary, dashboard, fixtureApi, orders, problem, productPage, products } from "./fixtures.ts";

test.beforeEach(async ({ page }) => { await fixtureApi(page); });

const laterAsOf = "2026-12-15T01:01:00Z";
const pagedLists = [
  { name: "주문", endpoint: "orders", region: "주문 결과", selector: "tbody tr", filter: ["fulfillmentState", "신규"],
    items: [orders[0]!, { ...orders[1]!, productId: fixtureProductId(1), productName: products[0]!.name }], secondText: "synthetic-order-2" },
  { name: "발주", endpoint: "batches", region: "발주 결과", selector: ":scope > ul > li", filter: ["state", "차수열림"],
    items: [batches[0]!, { ...batches[0]!, id: "batch-2", supplierName: "합성 두 번째 공급처" }], secondText: "합성 두 번째 공급처" },
  { name: "예외", endpoint: "exceptions", region: "예외 결과", selector: ":scope > ul > li", filter: ["category", "클레임"],
    items: [dashboard.urgentItems[0]!, { ...dashboard.urgentItems[1]!, reason: "합성 두 번째 예외" }], secondText: "합성 두 번째 예외" },
] as const;

for (const list of pagedLists) {
  const filters = new URLSearchParams({ productId: fixtureProductId(1), supplierId: "synthetic-supplier", [list.filter[0]]: list.filter[1] });
  test(`${list.name} 더 보기는 정상 커서의 서로 다른 asOf 페이지를 같은 필터로 추가한다`, async ({ page }, info) => {
    const seen: URL[] = [];
    await page.route(`**/v1/${list.endpoint}?*`, route => {
      const url = new URL(route.request().url()); seen.push(url);
      const more = url.searchParams.has("cursor");
      return route.fulfill({ json: { items: [list.items[more ? 1 : 0]], asOf: more ? laterAsOf : productPage.asOf, hasMore: !more, nextCursor: more ? null : "synthetic-asof-cursor" } });
    });
    await page.goto(`/sales/${list.endpoint}?${filters}`);
    const region = page.getByRole("region", { name: list.region, exact: true });
    await expect(region.locator(list.selector)).toHaveCount(1);
    await page.getByRole("button", { name: `${list.name} 더 보기`, exact: true }).click();
    await expect(region.locator(list.selector)).toHaveCount(2);
    await expect(region).toContainText(list.secondText);
    await expect(page.getByText("목록 기준이 바뀌어 처음부터 다시 확인합니다.", { exact: true })).toHaveCount(0);
    expect(seen).toHaveLength(2);
    expect(seen[1]!.searchParams.get("cursor")).toBe("synthetic-asof-cursor");
    for (const [key, value] of filters) expect(seen.every(url => url.searchParams.get(key) === value)).toBe(true);
    expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
    await info.attach("페이지 추가 관찰", { body: JSON.stringify({ operation: list.endpoint, asOf: [productPage.asOf, laterAsOf], rowIds: list.items.map(row => row.id), sameFilters: true, cursorPreserved: true, requests: seen.length }), contentType: "application/json" });
  });

  test(`${list.name} 더 보기의 400·410 커서는 필터를 유지하고 처음부터 재시작한다`, async ({ page }) => {
    for (const [status, code] of [[400, "INVALID_CURSOR"], [410, "CURSOR_EXPIRED"]] as const) {
      let expired = false;
      const seen: URL[] = [];
      await page.route(`**/v1/${list.endpoint}?*`, route => {
        const url = new URL(route.request().url()); seen.push(url);
        if (url.searchParams.has("cursor")) { expired = true; return route.fulfill({ status, json: problem(code, status) }); }
        return route.fulfill({ json: { items: [list.items[expired ? 1 : 0]], asOf: expired ? laterAsOf : productPage.asOf, hasMore: !expired, nextCursor: expired ? null : "synthetic-restart-cursor" } });
      });
      await page.goto(`/sales/${list.endpoint}?${filters}`);
      await page.getByRole("button", { name: `${list.name} 더 보기`, exact: true }).click();
      const region = page.getByRole("region", { name: list.region, exact: true });
      await expect(region).toContainText(list.secondText);
      await expect(region.locator(list.selector)).toHaveCount(1);
      await expect(region).toContainText("처음부터 다시 확인합니다");
      expect(seen).toHaveLength(3);
      expect(seen[1]!.searchParams.get("cursor")).toBe("synthetic-restart-cursor");
      expect(seen[2]!.searchParams.has("cursor")).toBe(false);
      for (const [key, value] of filters) expect(seen.every(url => url.searchParams.get(key) === value)).toBe(true);
    }
  });
}

for (const list of ["products", "listing-connection-rows"] as const) {
  test(`${list}는 다음 페이지의 asOf 불일치를 계속 재동기화한다`, async ({ page }) => {
    let restarted = false;
    await page.route(`**/v1/${list}?*`, route => {
      const more = new URL(route.request().url()).searchParams.has("cursor");
      if (more) restarted = true;
      const asOf = restarted ? laterAsOf : productPage.asOf;
      const paging = { asOf, hasMore: !restarted, nextCursor: restarted ? null : "synthetic-fixed-snapshot", connectionSummary: { ...connectionSummary, asOf } };
      return route.fulfill({ json: list === "products" ? { ...productPage, ...paging, items: [products[restarted ? 1 : 0]] } : { ...paging, items: [connectionRows[restarted ? 1 : 0]] } });
    });
    await page.goto(list === "products" ? "/products" : "/products/mapping");
    await page.getByRole("button", { name: list === "products" ? "상품 더 보기" : "연결 필요 더 보기", exact: true }).click();
    const rows = list === "products" ? page.locator(".product-index-row") : page.getByRole("region", { name: "연결 필요 결과", exact: true }).locator("li");
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(list === "products" ? products[1]!.name : connectionRows[1]!.displayProductName);
    await expect(page.getByText("목록 기준이 바뀌어 처음부터 다시 확인합니다.", { exact: true })).toBeVisible();
  });
}

test("옛 주소의 실제 리디렉션 위치는 민감 키의 모든 중복을 제거하고 무해한 중복 값을 보존한다", async ({ page }, info) => {
  const query = new URLSearchParams(`q=synthetic-one&q=synthetic-two&cursor=synthetic-one&cursor=synthetic-two&snapshot=synthetic-one&snapshot=synthetic-two&product=${fixtureProductId(1)}&product=${fixtureProductId(2)}&salesChannel=토스쇼핑&groupBy=supplier&tag=alpha&tag=beta&empty=&literal=%252F`);
  const evidence = [];
  for (const [oldPath, newPath] of [["/orders", "/sales/orders"], ["/purchases", "/sales/batches"], ["/connections", "/settings/connections"], ["/shop", "/products"]]) {
    const response = await page.request.get(`${oldPath}?${query}`, { maxRedirects: 0 });
    expect([200, 307, 308]).toContain(response.status());
    const headerLocation = response.headers().location;
    const location = headerLocation ?? await page.evaluate(html => {
      const content = new DOMParser().parseFromString(html, "text/html").querySelector('meta[http-equiv="refresh"]')?.getAttribute("content");
      return content?.slice(content.indexOf("url=") + 4);
    }, await response.text());
    expect(location).toBeTruthy();
    const redirect = new URL(location!, response.url());
    expect(redirect.pathname).toBe(newPath);
    for (const key of ["q", "cursor", "snapshot"]) expect(redirect.searchParams.has(key)).toBe(false);
    for (const key of ["product", "salesChannel", "groupBy", "tag", "empty", "literal"]) expect(redirect.searchParams.getAll(key)).toEqual(query.getAll(key));
    await page.goto(`${oldPath}?${query}`);
    await page.waitForURL(url => url.pathname === newPath, { waitUntil: "load" });
    await expect(page).toHaveURL(url => url.pathname === newPath && url.search === redirect.search);
    evidence.push({ oldPath, status: response.status(), transport: headerLocation ? "Location header" : "streamed meta refresh", location });
  }
  await info.attach("실제 리디렉션 Location", { body: JSON.stringify(evidence), contentType: "application/json" });
});

for (const id of ["synthetic/한글 ?#%", "synthetic%2Fproduct"]) {
  test(`특수문자 상품 ID는 실제 Next 라우트에서 상세 API까지 한 번만 인코딩된다: ${id}`, async ({ page }, info) => {
    const product = { ...products[0]!, id, name: "특수문자 합성 상품" } satisfies components["schemas"]["Product"];
    const encoded = encodeURIComponent(id);
    const seen: { pathname: string; decodedId: string }[] = [];
    await page.route("**/v1/products/*", route => {
      const pathname = new URL(route.request().url()).pathname;
      const decodedId = decodeURIComponent(pathname.slice("/v1/products/".length));
      seen.push({ pathname, decodedId });
      return route.fulfill(decodedId === id ? { json: product } : { status: 404, json: problem("NOT_FOUND", 404) });
    });
    const response = await page.goto(`/products/${encoded}`);
    expect(response!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: product.name, exact: true })).toBeVisible();
    expect(seen).toEqual([{ pathname: `/v1/products/${encoded}`, decodedId: id }]);
    const documentPaths = [new URL(page.url()).pathname];
    for (const label of ["상품별 발주 설정", "상품 상세", "판매 금액 정보 없음"]) {
      await page.locator(label.startsWith("판매 금액") ? ".product-shortcuts" : ".product-sections").getByRole("link", { name: label, exact: true }).click();
      await expect(page.getByRole("heading", { level: 1, name: product.name, exact: true })).toBeVisible();
      expect(new URL(page.url()).pathname).toContain(`/products/${encoded}`);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: product.name, exact: true })).toBeVisible();
      documentPaths.push(new URL(page.url()).pathname);
    }
    expect(seen.length).toBeGreaterThanOrEqual(4);
    expect(seen.every(request => request.pathname === `/v1/products/${encoded}` && request.decodedId === id)).toBe(true);
    await info.attach("Next 라우트와 상세 API ID", { body: JSON.stringify({ next: "16.5.1", documentPaths, sourceId: id, detailRequests: seen }), contentType: "application/json" });
  });
}

test("잘못 인코딩된 상품 ID는 기본·판매 현황·발주 설정에서 404로 끝난다", async ({ page, request }, info) => {
  const observations: { path: string; status: number }[] = [];
  for (const id of ["%E0%A4%A", "bad%2", "%ED%A0%80"]) {
    for (const view of ["", "/sales", "/fulfillment"]) {
      const path = `/products/${id}${view}?salesChannel=토스쇼핑`;
      const response = await request.get(path);
      observations.push({ path, status: response.status() });
      expect(response.status()).toBe(404);
      expect(await response.text()).not.toContain("URIError");
    }
  }
  for (const view of ["", "/sales", "/fulfillment"]) {
    const response = await page.goto(`/products/%E0%A4%A${view}`);
    expect(response!.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1, name: "404", exact: true })).toBeVisible();
    await expect(page.locator(".product-heading")).toHaveCount(0);
  }
  const literalId = "%E0%A4%A";
  const encoded = encodeURIComponent(literalId);
  const seen: string[] = [];
  await page.route("**/v1/products/*", route => {
    const id = decodeURIComponent(new URL(route.request().url()).pathname.slice("/v1/products/".length));
    seen.push(id);
    return route.fulfill({ json: { ...products[0], id, name: "퍼센트 문자열 상품" } });
  });
  for (const view of ["", "/sales", "/fulfillment"]) {
    const response = await page.goto(`/products/${encoded}${view}?salesChannel=토스쇼핑`);
    expect(response!.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: "퍼센트 문자열 상품", exact: true })).toBeVisible();
    expect(new URL(page.url()).searchParams.get("salesChannel")).toBe("토스쇼핑");
  }
  expect(seen).toEqual([literalId, literalId, literalId]);
  await info.attach("세 상품 경로의 malformed ID 응답", { body: JSON.stringify(observations), contentType: "application/json" });
});
