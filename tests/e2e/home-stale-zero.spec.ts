import { expect, test, type Locator, type Page } from "@playwright/test";
import { unknownCounts } from "./dispatch-fixture.ts";
import { quietApi, salesRows } from "./empty-states-data.ts";
import { problem } from "./fixtures.ts";
import { deadlineRow, lowStockRow, soldOutRow } from "./task-list-data.ts";

/** 읽은 할 일은 0건인데 최근 값이 아님(T277-305, SERVICE_SPEC SCR-01 "확인하지 못했을 때", SCN-EXC-08). 새 취소가 와 있을 수 있으므로 할 일이 없다고 하지 않는다. */
const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const right = (page: Page) => page.locator(".work-content");
const shops = (page: Page) => page.getByRole("region", { name: "판매처 상태", exact: true });
const sales = (page: Page) => page.getByRole("region", { name: "상품별 판매 현황", exact: true });
const cell = (page: Page, name: string) => page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true });
const title = (page: Page, name: string) => list(page).getByRole("heading", { level: 2, name, exact: true });
const again = (place: Locator) => place.getByRole("button", { name: /다시 확인하기$/ });
const sentRecord = (page: Page) => list(page).getByRole("heading", { level: 3, name: "오늘 보낸 발주 · 주문 80건", exact: true });
const band = (page: Page) => page.locator(".metric-quantity");
const unchecked = "할 일을 다 확인하지 못했어요", unknown = "확인 못 함", phone = { width: 390, height: 844 };
const taskCells = ["전체 할 일", "먼저 확인할 일", "남은 할 일"];
/** 할 일이 없다고 읽히는 말. 발주 자리의 글("보낼 발주가 없어요", 0장)은 읽은 대로 두므로 넣지 않는다. */
const noTask = /할 ?일이 없어요|할 일에 없어요|할 일 없음|없습니다|정상 자동 처리|(?<!\d)0건/;
/** 메뉴와 요약 띠까지 화면 전체의 글. 눈에 보이지 않고 읽어 주기만 하는 글과 이름도 넣는다. */
const everything = (page: Page) => page.evaluate(() => {
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const element of body.querySelectorAll("script, style, template")) element.remove();
  const names = [...body.querySelectorAll("*")].flatMap(element => ["aria-label", "aria-description", "title", "alt", "placeholder"].map(name => element.getAttribute(name) ?? ""));
  return [body.textContent, ...names].join("\n");
});
const silent = async (page: Page, where = "") => expect(await everything(page), where).not.toMatch(noTask);
const press = async (button: Locator) => { await button.focus(); await button.page().keyboard.press("Enter"); };

test.describe("할 일이 0건인데 최근 값이 아님", () => {
  test("세 칸은 확인 못 함, 가운데는 다 확인하지 못했다는 말과 다시 확인하기이고 발주와 오른쪽은 읽은 대로 둔다", async ({ page }) => {
    await quietApi(page, { stale: true }); await page.goto("/");
    await expect(title(page, unchecked)).toBeVisible(); await expect(again(list(page))).toHaveCount(1);
    await expect(band(page)).toHaveText([unknown, unknown, "0장", unknown]);
    await expect(page.locator(".metric-note")).toHaveText(["저절로 나갈 발주 2장"]);
    await expect(list(page).locator(".all-clear-automatic p")).toHaveText(["발주서 2장(주문 8건)은 오늘 16:00에 저절로 나가요"]);
    await expect(list(page).getByRole("heading", { level: 3 })).toHaveText("오늘 보낸 발주 · 주문 80건"); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6); await expect(list(page)).toContainText("외 발주서 2장");
    await expect(list(page).locator(".task-normal")).toHaveCount(0);
    // 최근 값이 아니므로 방금 확인했다고 읽히는 시각을 적지 않는다.
    await expect(list(page)).not.toContainText("에 확인");
    await expect(shops(page)).toContainText("토스쇼핑연결됨마지막 수집 오늘 14:15"); await expect(sales(page).locator("tbody tr")).toHaveCount(50);
    await silent(page);
  });

  test("여섯 폭의 어느 칸에서도 할 일이 없다는 말이나 0건이 없고 가로로 넘치지 않는다", async ({ page }) => {
    await quietApi(page, { stale: true }); await page.goto("/"); await expect(title(page, unchecked)).toBeVisible();
    for (const width of [1440, 1024, 768, 390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const name of [...taskCells, "보낼 발주"]) {
        const where = `${width} ${name}`; await cell(page, name).click(); await expect(cell(page, name)).toHaveAttribute("aria-pressed", "true");
        if (name === "보낼 발주") await expect(page.getByRole("heading", { level: 2, name: "보낼 발주가 없어요", exact: true }), where).toBeVisible();
        else { await expect(title(page, unchecked), where).toBeVisible(); await expect(again(list(page)), where).toBeVisible(); await expect(list(page).locator(".dispatch-sent"), where).toHaveCount(6); await expect(shops(page), where).toBeVisible(); await expect(sales(page), where).toBeVisible(); }
        await expect(band(page), where).toHaveText([unknown, unknown, "0장", unknown]); await silent(page, where);
        expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".work-surface, .work-list, .work-area, .task-results, .home-sales, .sales-scroll")].filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.className)), where).toEqual([]);
      }
    }
  });

  for (const viewport of [{ width: 1440, height: 900 }, phone]) test(`검색한 결과가 없으면 확인한 할 일에 없다고만 한다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport); await quietApi(page, { stale: true }); await page.goto("/"); await expect(title(page, unchecked)).toBeVisible();
    const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true }).filter({ visible: true }); await search.fill("수박"); await search.press("Enter");
    await expect(list(page).locator(".search-empty-title")).toHaveText("확인한 할 일에는 “수박”에 맞는 상품이 없어요");
    await expect(title(page, unchecked)).toBeVisible(); await expect(again(list(page))).toBeVisible(); await expect(sales(page)).toBeVisible(); await silent(page);
  });

  test("상세가 아래에 쌓이는 폭에서 고른 칸의 목록이 먼저 와도 0건이라고 하지 않는다", async ({ page }) => {
    let release!: () => void; const hold = new Promise<void>(resolve => { release = resolve; });
    await page.setViewportSize({ width: 768, height: 844 }); await quietApi(page, { stale: true, hold }); await page.goto("/?homeFilter=urgent");
    await expect(right(page).getByRole("heading", { level: 2 })).toHaveText("먼저 확인할 일 확인하지 못함"); await expect(right(page)).toContainText(unchecked); await expect(again(right(page))).toBeVisible(); await silent(page);
    release(); await expect(title(page, unchecked)).toBeVisible(); await expect(sales(page)).toBeVisible(); await silent(page);
  });

  test("상품과 무관한 할 일을 보던 중에 0건이 되어도 0건이라고 하지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { items: [], unrelated: [0, 1], unknownRow: true }); await page.goto("/");
    await list(page).getByRole("button", { name: /^상품과 무관한 할 일 1건/ }).click(); await expect(right(page).getByRole("heading", { level: 2 })).toHaveText("상품과 무관한 할 일 1건");
    Object.assign(scene, { unrelated: [0, 0], unknownRow: false, stale: true, snapshot: "stale-snapshot" }); await again(list(page)).click();
    await expect(band(page)).toHaveText([unknown, unknown, "0장", unknown]); await expect(right(page).getByRole("heading", { level: 2 })).toHaveText("상품과 무관한 할 일"); await expect(right(page)).toContainText(unchecked); await silent(page);
  });

  test("판매처 상태나 판매 현황을 읽지 못했으면 0건인 날처럼 그 자리에서 말한다", async ({ page }) => {
    await quietApi(page, { stale: true, shops: "fail", sales: "fail" }); await page.goto("/"); await expect(title(page, unchecked)).toBeVisible();
    await expect(shops(page)).toContainText("판매처 상태를 확인하지 못했어요"); await expect(sales(page)).toContainText("판매 현황을 확인하지 못했어요"); await silent(page);
  });

  test("다시 확인해도 최근 값이 아니면 그대로이고, 최근 값이 오면 0건 화면이나 줄로 바뀌며 초점을 잃지 않는다", async ({ page }) => {
    const { scene, asked } = await quietApi(page, { stale: true }); await page.goto("/"); await expect(list(page).locator(".dispatch-sent")).toHaveCount(6); await expect(sales(page)).toBeVisible();
    const area = list(page).locator(".task-results"), button = again(list(page));
    const read = asked.summary; scene.snapshot = "still-stale"; await press(button);
    await expect.poll(() => asked.summary).toBe(read + 1); await expect(area).toHaveAttribute("aria-busy", "false"); await expect(band(page)).toHaveText([unknown, unknown, "0장", unknown]);
    await expect(title(page, unchecked)).toBeVisible(); await expect(button).toBeFocused(); await silent(page);
    // 새 답이 오기 전에는 보던 것을 둔다.
    let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/v1/home/summary", async route => { await gate; await route.fallback(); }, { times: 1 });
    Object.assign(scene, { stale: false, snapshot: "fresh" }); await page.keyboard.press("Enter"); await expect(area).toHaveAttribute("aria-busy", "true"); await expect(title(page, unchecked)).toBeVisible(); await silent(page);
    release(); await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(band(page)).toHaveText(["0건", "0건", "0장", "0건"]); await expect(list(page).locator(".task-normal")).toBeVisible(); await expect(title(page, unchecked)).toHaveCount(0); await expect(area).toBeFocused();
    Object.assign(scene, { stale: true, snapshot: "stale-again" }); await page.reload(); await expect(title(page, unchecked)).toBeVisible();
    await expect(sentRecord(page)).toBeVisible();
    Object.assign(scene, { stale: false, items: [soldOutRow], snapshot: "found" }); await press(button);
    await expect(list(page).locator(".task-row")).toHaveCount(1); await expect(title(page, unchecked)).toHaveCount(0); await expect(band(page)).toHaveText(["1건", "1건", "0장", "0건"]); await expect(area).toBeFocused();
  });

  // 요약과 목록은 따로 온다. 새 요약이 먼저 와서 할 일이 있다고 하면, 앞서 비어 있던 목록을 보고 없다고 하지 않는다(T277-275).
  for (const [name, item, numbers] of [["먼저 확인할 일", soldOutRow, ["1건", "1건", "0장", "0건"]], ["남은 할 일", lowStockRow, ["1건", "0건", "0장", "1건"]], ["전체 할 일", soldOutRow, ["1건", "1건", "0장", "0건"]]] as const) test(`${name}에서 다시 확인해 1건이 됐는데 목록이 늦으면 할 일이 없다고 하지 않는다`, async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true }); await page.goto("/"); await expect(title(page, unchecked)).toBeVisible();
    // 옮긴 칸의 목록까지 다 온 뒤에 누른다.
    await cell(page, name).click(); await expect(cell(page, name)).toHaveAttribute("aria-pressed", "true"); await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "false");
    // 초기 발주 기록 요청이 다음 합성 장면의 값으로 답하지 않게 한다.
    await expect(sentRecord(page)).toBeVisible();
    let release!: () => void; Object.assign(scene, { stale: false, items: [item], snapshot: "found", hold: new Promise<void>(resolve => { release = resolve; }) });
    await press(again(list(page))); await expect(band(page)).toHaveText([...numbers]);
    await expect(list(page)).not.toContainText(/할 일이 없어요/); await expect(title(page, "할 일을 확인하고 있어요")).toBeVisible(); await expect(list(page).locator(".task-results")).toBeFocused();
    release(); await expect(list(page).locator(".task-row")).toHaveCount(1); await expect(title(page, "할 일을 확인하고 있어요")).toHaveCount(0); await expect(list(page).locator(".task-results")).toBeFocused();
  });

  test("검색한 채 다시 확인해 새 요약이 먼저 와도, 목록이 오기 전에는 찾는 상품이 없다고 단정하지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true }), result = list(page).locator(".search-empty-title"), sofar = "확인한 할 일에는 “참외”에 맞는 상품이 없어요"; await page.goto("/");
    const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true }).filter({ visible: true }); await search.fill("참외"); await search.press("Enter"); await expect(result).toHaveText(sofar);
    let release!: () => void; Object.assign(scene, { stale: false, items: [soldOutRow], snapshot: "found", hold: new Promise<void>(resolve => { release = resolve; }) });
    await press(again(list(page))); await expect(band(page)).toHaveText(["1건", "1건", "0장", "0건"]); await expect(result).toHaveText(sofar); await expect(list(page)).not.toContainText("전체 할 일에 없어요");
    release(); await expect(list(page).locator(".task-row")).toContainText(soldOutRow.displayName); await expect(result).toHaveCount(0);
    // 새 요약에도 할 일이 하나도 없으면 목록을 기다리지 않고 없다고 한다.
    Object.assign(scene, { stale: true, items: [], snapshot: "stale-again", hold: undefined }); await page.reload(); await search.fill("참외"); await search.press("Enter"); await expect(result).toHaveText(sofar);
    Object.assign(scene, { stale: false, snapshot: "none", hold: new Promise<void>(() => {}) }); await press(again(list(page))); await expect(result).toHaveText("“참외”에 맞는 상품이 전체 할 일에 없어요");
  });

  for (const [filter, name] of [[null, "전체 할 일"], ["urgent", "먼저 확인할 일"], ["remaining_todos", "남은 할 일"]] as const) for (const [check, cells, after] of [["checking", "확인 중", "할 일을 확인하고 있어요"], ["failed", unknown, "할 일을 확인하지 못했어요"]] as const)
    test(`${name}에서 다시 확인한 새 요약이 "${cells}"이고 목록이 늦으면 가운데를 비우지 않고 확인하고 있다고 한다`, async ({ page }) => {
      const { scene } = await quietApi(page, { stale: true }); await page.goto(filter ? `/?homeFilter=${filter}` : "/"); await expect(title(page, unchecked)).toBeVisible(); await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "false");
      await expect(sentRecord(page)).toBeVisible();
      let release!: () => void; Object.assign(scene, { stale: false, partial: true, check, snapshot: "next", hold: new Promise<void>(resolve => { release = resolve; }) });
      await press(again(list(page))); await expect(band(page)).toHaveText([cells, cells, "0장", cells]);
      await expect(title(page, "할 일을 확인하고 있어요")).toBeVisible(); await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8); await expect(list(page)).not.toContainText(/없어요/); await expect(list(page).locator(".task-results")).toBeFocused();
      release(); await expect(list(page).locator(".task-results")).toHaveAttribute("aria-busy", "false"); await expect(title(page, filter && check === "failed" ? unchecked : after)).toBeVisible();
    });

  test("새 요약이 발주까지 확인 중이면 목록이 늦어도 다 확인하지 못했다고 하지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true }); await page.goto("/"); await expect(title(page, unchecked)).toBeVisible();
    await expect(sentRecord(page)).toBeVisible();
    Object.assign(scene, { stale: false, partial: true, check: "checking", counts: unknownCounts, snapshot: "next", hold: new Promise<void>(() => {}) });
    await press(again(list(page))); await expect(band(page)).toHaveText(Array<string>(4).fill("확인 중")); await expect(title(page, "할 일을 확인하고 있어요")).toBeVisible(); await expect(title(page, unchecked)).toHaveCount(0);
  });

  test("다른 메뉴에 있을 때도 급한 일이 없는 것처럼 비우지 않는다", async ({ page }) => {
    const { scene } = await quietApi(page, { stale: true });
    // 옛 서버의 홈 요약은 최근 값이 아닌 0을 그대로 준다.
    await page.route("**/v1/home/menu-summary", route => route.fulfill({ status: 404, json: problem("NOT_FOUND", 404) }));
    await page.goto("/settings/connections");
    const home = page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ });
    await expect(home).toContainText(unknown);
    scene.items = [lowStockRow]; await page.reload(); await page.waitForLoadState("networkidle"); await expect(home).toHaveText("홈");
  });
});

test("0건이고 최근 값이면 지금 할 일이 없다고 한다", async ({ page }) => {
  await quietApi(page); await page.goto("/");
  await expect(title(page, "지금 할 일이 없어요")).toBeVisible(); await expect(band(page)).toHaveText(["0건", "0건", "0장", "0건"]); await expect(page.locator(".metric-note").first()).toHaveText("지금 할 일 없음");
  await expect(list(page).locator(".task-normal")).toHaveText("50개 상품 정상 자동 처리 중 · 상품 메뉴로 가기"); await expect(again(page.locator("body"))).toHaveCount(0);
});

test("할 일이 1건이라도 있으면 최근 값이 아니어도 숫자와 줄을 그대로 보인다", async ({ page }) => {
  const { scene } = await quietApi(page, { items: [soldOutRow, lowStockRow], stale: true }); await page.goto("/");
  await expect(list(page).locator(".task-row")).toHaveCount(2); await expect(band(page)).toHaveText(["2건", "1건", "0장", "1건"]);
  await expect(list(page).locator(".task-normal")).toContainText("나머지 50개 상품 정상 자동 처리 중"); await expect(title(page, unchecked)).toHaveCount(0); await expect(page.locator(".home-status")).toHaveCount(0);
  // 먼저와 남은 가운데 하나만 0이어도 같다.
  for (const [item, name, none, numbers] of [[lowStockRow, "먼저 확인할 일", "먼저 확인할 일이 없어요", ["1건", "0건", "0장", "1건"]], [deadlineRow, "남은 할 일", "남은 할 일이 없어요", ["1건", "1건", "0장", "0건"]]] as const) {
    scene.items = [item]; await page.goto("/"); await expect(list(page).locator(".task-row")).toHaveCount(1); await expect(band(page)).toHaveText([...numbers]);
    await cell(page, name).click(); await expect(list(page).locator(".task-results")).toHaveText(none); await expect(right(page)).toBeEmpty();
  }
});

test("보낼 발주까지 읽지 못했으면 네 칸 모두 확인 못 함이고 나머지는 전과 같다", async ({ page }) => {
  await quietApi(page, { stale: true, count: unknownCounts, sent: [], auto: [] }); await page.goto("/");
  await expect(title(page, unchecked)).toBeVisible(); await expect(band(page)).toHaveText([unknown, unknown, unknown, unknown]); await expect(again(list(page))).toHaveCount(1); await expect(right(page)).toBeEmpty(); await silent(page);
  await cell(page, "보낼 발주").click(); await expect(page.locator(".dispatch-unchecked")).toContainText("보낼 발주를 확인하지 못했어요"); await expect(shops(page)).toBeVisible(); await expect(sales(page)).toBeVisible(); await silent(page);
});

test("파는 판매처를 모르면 열 이름이 없는 자리에는 무엇을 모르는지 함께 적는다", async ({ page }) => {
  const [first, second, ...rest] = salesRows(8); await quietApi(page, { sales: [{ ...first!, salesChannels: null }, { ...second!, salesChannels: [] }, ...rest] }); await page.goto("/");
  // 열 이름이 있는 표
  for (const width of [1440, 768]) {
    await page.setViewportSize({ width, height: 844 }); await expect(sales(page)).toHaveAttribute("data-shape", "table");
    await expect(sales(page).locator("tbody tr").nth(0).locator("td").nth(1)).toHaveText("정보 없음"); await expect(sales(page).locator("tbody tr").nth(1).locator("td").nth(1)).toHaveText("없음");
  }
  for (const width of [1024, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 }); await expect(sales(page)).toHaveAttribute("data-shape", "list");
    const lines = sales(page).locator("li"); await expect(lines.nth(0)).toContainText("파는 판매처 정보 없음 · 옵션 2 · 취소·반품 3"); await expect(lines.nth(1)).toContainText("파는 판매처 없음 · 옵션 2 · 취소·반품 0"); await expect(lines.nth(2)).toContainText("토스쇼핑 · 옵션 2");
    expect(await sales(page).evaluate(element => element.scrollWidth - element.clientWidth), `${width}`).toBeLessThanOrEqual(1);
  }
});
