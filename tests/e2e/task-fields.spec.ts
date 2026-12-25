import { expect, test, type Page } from "@playwright/test";
import { mount } from "./task-fields-mount.ts";
import { mountServer } from "./vite-mount.ts";

let web: Awaited<ReturnType<typeof mountServer>>;
test.beforeAll(async () => { web = await mountServer("task-fields", mount); });
test.afterAll(() => web.close());
type Mount = Window & { ready?: boolean; show(name: string): void };
async function show(page: Page, name: string, width: number, ready = ".task-rows") {
  await page.setViewportSize({ width, height: 700 });
  await page.goto(web.url);
  await page.waitForFunction(() => (window as unknown as Mount).ready);
  await page.evaluate(value => (window as unknown as Mount).show(value), name);
  await expect(page.locator(ready)).toBeVisible();
}
const color = (page: Page, name: string) => page.evaluate(token => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = `var(${token})`; const value = getComputedStyle(probe).color; probe.remove(); return value; }, name);

test("택배사와 송장번호는 PC에서 같은 폭, 휴대폰에서 132와 나머지로 나란하고 넘치지 않는다", async ({ page }) => {
  const carrier = page.getByLabel("택배사"), number = page.getByLabel("송장번호");
  for (const width of [1440, 768, 390, 360, 320]) {
    await show(page, "tracking", width);
    const [a, b, rows] = [(await carrier.boundingBox())!, (await number.boundingBox())!, (await page.locator(".task-rows").boundingBox())!];
    expect([a.y, a.height, b.height], `${width}`).toEqual([b.y, 44, 44]);
    expect(Math.round(b.x - a.x - a.width), `${width}`).toBe(width < 960 ? 8 : 12);
    expect(Math.round(a.width - (width < 960 ? 132 : b.width)), `${width}`).toBe(0);
    expect(Math.round(b.x + b.width - rows.x - rows.width), `${width}`).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
  }
  await expect(carrier).toHaveValue("");
  await expect(carrier.locator("option:checked")).toHaveText("택배사 고르기");
});

test("송장번호가 택배사와 맞지 않으면 송장번호 칸 아래에 그 폭으로 알리고 적은 값을 남긴다", async ({ page }) => {
  for (const width of [1440, 360]) {
    await show(page, "tracking", width);
    const number = page.getByLabel("송장번호");
    // 키보드만으로 두 칸을 차례로 채운다.
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("택배사")).toBeFocused();
    await page.getByLabel("택배사").selectOption("a");
    await page.keyboard.press("Tab");
    await expect(number).toBeFocused();
    await page.keyboard.type("123456789012");
    await page.getByRole("button", { name: "시험 넣기" }).click();
    const error = page.getByRole("alert"), urgent = await color(page, "--color-status-urgent-fg");
    await expect(error).toHaveText("택배사와 송장번호가 맞지 않아요. 다시 확인해 주세요");
    await expect(error).toHaveCSS("color", urgent);
    await expect(number).toHaveCSS("border-top-color", urgent);
    await expect(number).toHaveAccessibleDescription("택배사와 송장번호가 맞지 않아요. 다시 확인해 주세요");
    await expect(number).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("택배사")).not.toHaveAttribute("aria-invalid", /.*/);
    await expect(number).toHaveValue("123456789012");
    const [box, text] = [(await number.boundingBox())!, (await error.boundingBox())!];
    expect([Math.round(text.x - box.x), Math.round(text.width - box.width), Math.round(text.y - box.y - box.height)]).toEqual([0, 0, 8]);
    await number.fill("12345678901");
    await expect(error).toHaveCount(0);
  }
});

test("발주서의 빠진 칸은 판매처에서 온 값과 안내를 칸과 이어 읽는다", async ({ page }) => {
  await show(page, "blank", 390);
  const field = page.getByLabel("우편번호");
  await expect(field).toHaveAccessibleDescription("판매처에서 온 값 · 비어 있음 적은 값은 이 주문의 발주서에만 써요");
  await field.fill("00000");
  await expect(field).toHaveValue("00000");
});

test("연결 필요는 판매처 옵션과 기다리는 주문을 보인다", async ({ page }) => {
  await show(page, "connection", 1440);
  await expect(page.locator(".home-selection p")).toHaveText("선택한 상품 / 연결할 상품");
  await expect(page.locator(".task-reason")).toHaveText("판매처 상품이 내 상품과 연결되지 않아 발주할 수 없어요");
  expect(await page.locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent])))
    .toEqual([["처리할 일", "연결 필요 · 1건"], ["판매처 옵션", "자른 미역 / 150g"], ["판매채널", "토스쇼핑"], ["기다리는 주문", "2건"], ["가장 이른 발송 기한", "12월 26일(토)"]]);
});

const infoRows = (page: Page) => page.locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent]));
test("발주 시각이 없어 기다리는 주문은 공급처 이름과 기다리는 주문 수, 가장 이른 기한, 걸린 상품만 보인다", async ({ page }) => {
  await show(page, "time-missing", 1440);
  await expect(page.locator(".home-selection p")).toHaveText("선택한 할 일 / 발주 시각 없음");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("강원예시식품");
  await expect(page.locator(".task-reason")).toHaveText("발주 시각이 없어 주문 17건이 기다려요");
  await expect(page.locator(".task-reason .menu-icon-products")).toHaveCount(1);
  await expect(page.locator(".task-reason")).toHaveCSS("color", await color(page, "--color-status-caution-fg"));
  // 날짜만 아는 기한에는 시각을 적지 않는다.
  expect(await infoRows(page)).toEqual([["가장 이른 발송 기한", "12월 26일(토)"]]);
  await expect(page.locator(".affected-products li")).toHaveCount(5);
  await expect(page.locator(".affected-products li").first()).toHaveText("횡성 한우 국거리 300g한우 국거리 / 300g주문 5건");
  // 서버가 없는 버튼은 없고, 접힌 상품을 펼치는 버튼만 있다.
  await expect(page.getByRole("button")).toHaveText(["나머지 상품 2개 보기"]);
  await expect(page.getByRole("link")).toHaveCount(0);
  await page.getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".affected-products li")).toHaveCount(7);
});

test("발주 시각이 없어 기다리는 주문은 먼저 확인할 일이면 급한 색이고, 상품마다의 주문 수를 받지 못하면 이름과 옵션만 둔다", async ({ page }) => {
  await show(page, "time-missing-urgent", 390);
  await expect(page.locator(".task-reason")).toHaveCSS("color", await color(page, "--color-status-urgent-fg"));
  await expect(page.locator(".task-reason .menu-icon-products")).toHaveCount(1);
  expect(await infoRows(page)).toEqual([["가장 이른 발송 기한", "오늘 17:00"]]);
  await expect(page.locator(".affected-products li")).toHaveText(["횡성 한우 국거리 300g한우 국거리 / 300g", "강릉 초당두부 500g 4팩초당두부 / 500g 4팩"]);
});

test("기한을 모르면 줄을 숨기고 까닭 글 다음 간격은 줄이 있을 때와 같으며 어느 폭에서도 넘치지 않는다", async ({ page }) => {
  const gap = (next: string) => page.evaluate(selector => document.querySelector(selector)!.getBoundingClientRect().top - document.querySelector(".task-reason")!.getBoundingClientRect().bottom, next);
  for (const width of [1440, 1024, 768, 390, 360, 320]) {
    await show(page, "time-missing", width);
    const withRow = await gap(".task-rows");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
    await show(page, "time-missing-undated", width, ".affected-products");
    await expect(page.locator(".task-rows")).toHaveCount(0);
    expect(await gap(".affected-products"), `${width}`).toBe(withRow);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}`).toBeLessThanOrEqual(0);
  }
});
