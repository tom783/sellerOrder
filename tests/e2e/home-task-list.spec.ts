import { fixtureProductId, problem, productPage } from "./fixtures.ts";
import { expect, test, type Page } from "@playwright/test";
import { future } from "./dispatch-fixture.ts";
import { afterDueRow, allRows, batchRow, batches, cancelRow, deadlineRow, due, id, listApi, longRow, lowStockRow, manyBatches, otherRow, productRow, sharedRow, soldOutRow, supplierNameRow, tasks, unlinkedClaimRow, unlinkedSaleRow } from "./task-list-data.ts";

const list = (page: Page) => page.getByRole("region", { name: "할 일 표시줄", exact: true });
const rows = (page: Page) => list(page).locator(".task-row");
const opened = (page: Page) => list(page).locator("[aria-current]");
const detail = (page: Page) => page.getByRole("region", { name: "선택한 상품", exact: true });
const summary = (page: Page) => page.getByRole("region", { name: "발주 요약", exact: true });
const cell = (page: Page, name: string) => page.getByRole("button", { name: `${name}로 상품 거르기`, exact: true });
const search = (page: Page) => page.getByRole("searchbox", { name: "상품명 검색", exact: true });
const params = (page: Page) => new URL(page.url()).searchParams;
const color = (page: Page, name: string) => page.evaluate(value => { const probe = document.createElement("span"); probe.style.color = `var(${value})`; document.body.append(probe); const result = getComputedStyle(probe).color; probe.remove(); return result; }, name);
const phone = { width: 390, height: 844 };
const missing = "고른 발주서가 발주 요약에 없어요", missingPartial = "확인한 발주에는 고른 발주서가 없어요";

test.describe("묶음과 배지", () => {
  test("줄을 상태별 묶음으로 모으고 줄마다 배지 하나와 금액을 보인다", async ({ page }) => {
    await listApi(page, { items: [deadlineRow, afterDueRow, ...allRows.slice(1), unlinkedClaimRow] }); await page.goto("/");
    await expect(list(page).getByRole("heading", { level: 2 })).toHaveText(["발송 마감 임박 2건", "보낼 발주 3장", "품절 · 취소·반품 3건", "연결 · 안전재고 확인 3건", "그 밖에 확인할 일 4건"]);
    await expect(rows(page)).toHaveText([
      "[제주직송] 하우스 고당도 감귤 3kg 로얄과 선물세트발송 마감 · 오늘 15:001,248,000원",
      "강원예시식품 · 발송 기한을 넘기는 주문 2건다음 발주 12월 25일(금) 09:00 · 가장 이른 발송 기한 오늘",
      "여수예시수산 · 주문 4건12월 23일(수) 16:00 발주 · 1일 지남", "나주예시농원 · 주문 6건오늘 16:00 발주", "통영예시수산 · 주문 3건오늘 16:00 발주 · 파일로 전달",
      "성주 참외 가정용 2kg품절 · 1건864,000원", "해남 꿀고구마 3kg취소 차단 · 1건729,000원", "영동 포도 2kg 2kg취소 확인 · 1건",
      "나주 신고배 선물세트 7.5kg안전재고 · 발주 24개 추천 · 1건512,000원", "청송 부사 사과 선물세트 5kg연결 필요 · 1건", "해남예시농산 · 발주 시각이 없어 주문 3건이 기다려요",
      "제주 감귤 외 2개발주서 빈칸 · 1건300,000원", "공주 햇밤 1kg송장 입력 외 · 3건0원",
    ]);
    await expect(list(page).getByRole("button", { name: /^상품과 무관한 할 일 2건/ })).toContainText("연결");
    await expect(list(page).locator(".task-normal")).toHaveText("나머지 112개 상품 정상 자동 처리 중 · 상품 메뉴로 가기");
    await expect(list(page).getByRole("link", { name: "상품 메뉴로 가기", exact: true })).toHaveAttribute("href", "/products");
  });

  test("배지 색은 종류가 아니라 먼저 확인할 일에 드는지로 정한다", async ({ page }) => {
    const calm = { ...cancelRow, urgent: false };
    await listApi(page, { items: [soldOutRow, calm] }); await page.goto("/");
    const note = (index: number) => rows(page).nth(index).locator(".task-note");
    await expect(note(0)).toHaveCSS("color", await color(page, "--color-status-urgent-fg"));
    await expect(note(0)).toHaveCSS("background-color", await color(page, "--color-status-urgent-bg"));
    await expect(note(1)).toHaveCSS("color", await color(page, "--color-status-caution-fg"));
    await expect(note(1)).toHaveCSS("background-color", await color(page, "--color-status-caution-bg"));
  });

  test("배지를 주지 않는 옛 서버와 웹이 모르는 배지는 줄을 남기고 할 일 건수를 적는다", async ({ page }) => {
    const old = { ...cancelRow, badge: undefined }, strange = { ...soldOutRow, badge: { ...soldOutRow.badge, kind: "brand_new_badge" } } as unknown as typeof soldOutRow;
    await listApi(page, { items: [strange, { ...old, urgent: false, taskCount: 2 }] }); await page.goto("/");
    await expect(rows(page)).toHaveText(["성주 참외 가정용 2kg할 일 1건864,000원", "해남 꿀고구마 3kg할 일 2건729,000원"]);
    await expect(list(page)).not.toContainText("다 확인하지 못했어요");
    const note = (index: number) => rows(page).nth(index).locator(".task-note");
    await expect(note(0)).toHaveCSS("color", await color(page, "--color-status-urgent-fg"));
    for (const index of [0, 1]) await expect(note(index)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  });

  test("모르는 종류의 줄은 그 줄만 빼고 다 확인하지 못했다고 한다", async ({ page }) => {
    const scene = await listApi(page, { unknownRow: true }); await page.goto("/");
    await expect(rows(page)).toHaveCount(allRows.length);
    await expect(list(page)).not.toContainText("아직 모르는 줄");
    await expect(list(page).getByRole("heading", { name: "할 일을 다 확인하지 못했어요" })).toBeVisible();
    await expect(list(page)).toContainText("오늘 14:20에 확인");
    scene.unknownRow = false;
    await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(list(page).getByRole("button", { name: /다시 확인하기$/ })).toHaveCount(0);
  });

  test("발주서가 많으면 세 장 뒤를 접고 누르면 그 자리에서 편다", async ({ page }) => {
    const scene = await listApi(page, { items: [deadlineRow, ...manyBatches.map(item => batchRow(item)), soldOutRow] }); await page.goto("/");
    const fold = list(page).locator(".task-fold-row");
    await expect(fold).toHaveText("나머지 발주 9장 보기 · 오늘 16:00"); await expect(fold).toHaveAttribute("aria-expanded", "false");
    await expect(rows(page)).toHaveCount(5);
    await fold.focus(); await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(14); await expect(fold).toHaveText("접기"); await expect(fold).toBeFocused();
    // 칸을 바꿔도 편 채로 남는다.
    await cell(page, "남은 할 일").click(); await expect(rows(page)).toHaveCount(10); await expect(fold).toHaveText("접기");
    await cell(page, "전체 할 일").click(); await fold.click(); await expect(rows(page)).toHaveCount(5);
    // 밀린 것이 접혔으면 몇 장인지 말하고 급한 색으로 적는다.
    scene.items = manyBatches.slice(0, 1).concat(Array.from({ length: 5 }, (_, index) => ({ ...batches[0]!, id: id(80 + index) }))).map(item => batchRow(item));
    await page.reload();
    await expect(fold).toHaveText("나머지 발주 3장 보기 · 밀린 3장");
    await expect(fold.locator(".task-fold-note")).toHaveCSS("color", await color(page, "--color-status-urgent-fg"));
  });
});

test.describe("읽는 중과 읽지 못함", () => {
  test("읽는 동안에는 빈 줄을 보이고 할 일이 없다고 하지 않는다", async ({ page }) => {
    let release!: () => void; const scene = await listApi(page, { hold: new Promise<void>(resolve => { release = resolve; }) }); await page.goto("/");
    await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8);
    await expect(list(page).getByRole("status")).toHaveText("할 일을 확인하고 있어요");
    const title = list(page).getByRole("heading", { name: "할 일을 확인하고 있어요", exact: true });
    await expect(title).toBeInViewport({ ratio: 1 }); expect((await title.boundingBox())!.height).toBeGreaterThan(20); // 화면 읽기 프로그램만이 아니라 눈에도 보인다(782:7233).
    await expect(page.locator(".work-content")).toHaveText(""); await expect(page.locator(".home-status-skeleton > div")).toHaveCount(4); // 무엇을 열지 정하기 전에는 빈 줄만 둔다(782:7233).
    scene.hold = undefined; release();
    await expect(rows(page)).toHaveCount(allRows.length); await expect(detail(page)).toBeVisible(); await expect(title).toHaveCount(0);
  });

  test("상품을 고른 주소로 열어 목록과 상세를 함께 읽는 동안에도 확인하고 있다는 말은 한 번만 알린다", async ({ page }) => {
    let release!: () => void; const hold = new Promise<void>(resolve => { release = resolve; }); await listApi(page, { hold, tasks: [tasks.deadline, tasks.soldOut()] });
    await page.route("**/v1/home/tasks?scope=all*", async route => { await hold; return route.fallback(); });
    await page.goto(`/?product=${fixtureProductId(1)}&row=shipping_deadline`);
    await expect(page.locator(".work-content").getByText("할 일을 확인하고 있어요")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "할 일을 확인하고 있어요" })).toHaveCount(1);
    release(); await expect(detail(page).locator(".task-fold")).toHaveCount(2);
  });

  test("확인한 것이 아직 없으면 같은 제목과 빈 줄을 보인다", async ({ page }) => {
    await listApi(page, { partial: true, check: "checking", items: [], unrelated: [0, 0] }); await page.goto("/");
    await expect(list(page).getByRole("heading", { name: "할 일을 확인하고 있어요", exact: true })).toBeVisible();
    await expect(list(page).getByRole("status")).toHaveCount(1); await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8);
  });

  test("일부만 확인했으면 확인한 줄부터 보이고 건수 대신 확인하고 있거나 다 확인하지 못했다고 한다", async ({ page }) => {
    const scene = await listApi(page, { partial: true, check: "checking", items: [deadlineRow, soldOutRow] }); await page.goto("/");
    await expect(list(page).getByText("확인한 할 일부터 보여 드려요. 나머지는 확인하고 있어요")).toBeVisible();
    await expect(rows(page)).toHaveCount(2); await expect(list(page).locator(".task-skeleton > div")).toHaveCount(2);
    await expect(list(page).getByRole("heading", { level: 2 })).toHaveText(["발송 마감 임박", "품절 · 취소·반품"]);
    await expect(list(page).locator(".task-normal")).toHaveCount(0);
    scene.check = "failed"; await page.reload();
    await expect(list(page).getByRole("heading", { level: 2 })).toHaveText(["할 일을 다 확인하지 못했어요", "발송 마감 임박", "품절 · 취소·반품"]);
    await expect(list(page).locator(".task-skeleton")).toHaveCount(0);
  });
});

test.describe("검색", () => {
  test("상품명으로만 찾고, 넣는 중에는 목록이 바뀌지 않으며, 없으면 적용한 검색어와 칸을 적는다", async ({ page }) => {
    const scene = await listApi(page); await page.goto("/");
    await expect(search(page)).toHaveAttribute("placeholder", "상품명으로 검색");
    await expect(rows(page)).toHaveCount(allRows.length); const before = scene.asked.rows.length;
    await search(page).pressSequentially("성주 참외");
    await expect(rows(page)).toHaveCount(allRows.length); expect(scene.asked.rows).toHaveLength(before);
    await search(page).press("Enter");
    await expect(rows(page)).toHaveCount(1); expect(scene.asked.rows.at(-1)!.get("q")).toBe("성주 참외");
    await expect(list(page).locator(".task-normal")).toHaveCount(0); // 검색하는 동안에는 나머지 상품 수를 말하지 않는다.
    await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(/하우스 고당도 감귤/); // 열어 둔 상세는 그대로다.
    await search(page).fill("수박"); await expect(rows(page)).toHaveCount(1);
    await search(page).press("Enter");
    await expect(list(page).getByText("“수박”에 맞는 상품이 전체 할 일에 없어요")).toBeVisible();
    // 다른 말을 넣는 중에도 결과 글은 적용한 검색어를 말한다.
    await search(page).fill("성주"); await expect(list(page)).toContainText("“수박”에 맞는 상품이"); await expect(list(page)).not.toContainText("조건에 맞는 할 일이 없습니다");
    await list(page).getByRole("button", { name: "검색어 지우기", exact: true }).click();
    await expect(rows(page)).toHaveCount(allRows.length); await expect(search(page)).toHaveValue(""); await expect(search(page)).toBeFocused();
  });

  test("검색 칸을 다 지우면 바로 모든 할 일로 돌아온다", async ({ page }) => {
    await listApi(page); await page.goto("/");
    await search(page).fill("성주"); await search(page).press("Enter"); await expect(rows(page)).toHaveCount(1);
    await search(page).fill("성"); await expect(rows(page)).toHaveCount(1);
    await search(page).press("Backspace");
    await expect(search(page)).toHaveValue(""); await expect(rows(page)).toHaveCount(allRows.length); await expect(search(page)).toBeFocused();
  });

  test("새 검색어를 읽는 동안에는 앞 검색어의 줄도 없다는 말도 보이지 않는다", async ({ page }) => {
    const scene = await listApi(page); await page.goto("/"); await expect(rows(page)).toHaveCount(allRows.length);
    let release!: () => void; scene.hold = new Promise<void>(resolve => { release = resolve; });
    await search(page).fill("수박"); await search(page).press("Enter");
    await expect(list(page).locator(".task-skeleton > div")).toHaveCount(8);
    await expect(rows(page)).toHaveCount(0); await expect(list(page).locator(".search-empty, .all-clear")).toHaveCount(0);
    release(); await expect(list(page).locator(".search-empty")).toBeVisible();
  });

  test("다 확인하지 못했으면 확인한 할 일에만 없다고 한다", async ({ page }) => {
    await listApi(page, { partial: true, check: "failed" }); await page.goto("/");
    await search(page).fill("수박"); await search(page).press("Enter");
    await expect(list(page)).toContainText("확인한 할 일에는 “수박”에 맞는 상품이 없어요");
    await expect(list(page)).toContainText("할 일을 다 확인하지 못했어요");
  });
});

test.describe("첫 줄을 저절로 연다", () => {
  test("PC는 첫 줄을 열되 주소에 적지 않고, 새로고침·뒤로 가기·칸 바꾸기에도 이력이 늘지 않는다", async ({ page }) => {
    await listApi(page, { tasks: [tasks.deadline, tasks.soldOut(8)] });
    await page.goto("/products"); await page.goto("/");
    await expect(opened(page)).toHaveText(/하우스 고당도 감귤/); await expect(detail(page)).toBeVisible();
    const length = await page.evaluate(() => history.length);
    expect(params(page).size).toBe(0);
    await page.reload(); await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
    await cell(page, "남은 할 일").click(); await expect(opened(page)).toHaveText(/나주예시농원/);
    await expect(summary(page).getByRole("button", { name: /^나주예시농원/ })).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => [...params(page).keys()]).toEqual(["homeFilter"]);
    await cell(page, "먼저 확인할 일").click(); await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
    await cell(page, "전체 할 일").click(); await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
    await expect.poll(() => params(page).size).toBe(0); expect(await page.evaluate(() => history.length)).toBe(length);
    await page.goBack(); await expect(page).toHaveURL(/\/products$/);
  });

  test("응답의 순서가 달라도 화면의 첫 줄을 연다", async ({ page }) => {
    await listApi(page, { items: [longRow, soldOutRow, deadlineRow] }); await page.goto("/");
    await expect(rows(page).first()).toHaveAttribute("aria-current", "true"); await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
  });

  test("검색 결과가 없는 채로 칸을 오가도 할 일이 있으면 판매 현황으로 채우지 않는다", async ({ page }) => {
    const scene = await listApi(page, { unrelated: [0, 0] }); await page.goto("/"); await expect(detail(page)).toBeVisible();
    await search(page).fill("수박"); await search(page).press("Enter"); await expect(list(page).locator(".search-empty")).toBeVisible();
    await cell(page, "남은 할 일").click(); await expect(list(page)).toContainText("남은 할 일에 없어요");
    await cell(page, "전체 할 일").click(); await expect(list(page)).toContainText("전체 할 일에 없어요");
    await page.waitForLoadState("networkidle"); await expect(page.locator(".work-content")).toBeEmpty();
    // 검색을 풀면 첫 줄이 열린다.
    await list(page).getByRole("button", { name: "검색어 지우기", exact: true }).click();
    await expect(opened(page)).toHaveText(/하우스 고당도 감귤/); await expect(detail(page)).toBeVisible();
    // 할 일이 정말 0건인 날은 검색해도 판매 현황이 그대로다.
    scene.items = []; await page.reload(); const sales = page.getByRole("heading", { name: "상품별 판매 현황", exact: true });
    await expect(sales).toBeVisible(); await search(page).fill("수박"); await search(page).press("Enter");
    await expect(list(page).locator(".search-empty")).toBeVisible(); await expect(sales).toBeVisible();
  });

  test("다른 메뉴로 가는 링크에는 저절로 고른 상품이 따라가지 않는다", async ({ page }) => {
    await listApi(page); await page.goto("/"); await expect(detail(page)).toBeVisible();
    await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: "주문·발주", exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === "/sales/orders" && !url.searchParams.has("product"));
  });

  test("홈 안에서 열 수 없는 줄은 건너뛰고, 그런 줄뿐이면 상품과 무관한 할 일을, 그것도 없으면 비워 둔다", async ({ page }) => {
    const away = [unlinkedSaleRow, { ...unlinkedSaleRow, id: "row-unlinked-2", displayName: "거창 사과 5kg" }], scene = await listApi(page, { items: [...away, otherRow] });
    await page.goto("/"); await expect(opened(page)).toHaveText(/공주 햇밤/);
    scene.items = away; await page.reload();
    await expect(opened(page)).toHaveText(/상품과 무관한 할 일 2건/); await expect(page.locator(".unrelated-detail li")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "선택 풀기", exact: true })).toHaveCount(0);
    scene.unrelated = [0, 0]; await page.reload();
    await expect(rows(page)).toHaveCount(2); await expect(opened(page)).toHaveCount(0);
    await expect(page.locator(".work-content")).toBeEmpty(); // 판매 현황으로 채우지 않는다.
    for (const row of await rows(page).all()) await expect(row).toHaveAttribute("href", "/products/mapping");
  });

  test("휴대폰은 열지 않고, PC에서 저절로 연 것은 휴대폰 폭으로 줄이면 남지 않는다", async ({ page }) => {
    await page.setViewportSize(phone); await listApi(page); await page.goto("/");
    await expect(rows(page)).toHaveCount(allRows.length); await page.waitForLoadState("networkidle");
    await expect(opened(page)).toHaveCount(0); await expect(detail(page)).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 }); await expect(detail(page)).toBeVisible();
    await page.setViewportSize(phone); await expect(detail(page)).toHaveCount(0); await expect(opened(page)).toHaveCount(0);
    // 직접 누른 것은 폭이 바뀌어도 남는다.
    await rows(page).filter({ hasText: "성주 참외" }).click(); await expect(detail(page)).toBeVisible();
    await page.setViewportSize({ width: 1440, height: 900 }); await expect(opened(page)).toHaveText(/성주 참외/);
  });

  test("목록이 새로 바뀌어도 보던 상세를 바꾸지 않는다", async ({ page }) => {
    const scene = await listApi(page, { unknownRow: true }); await page.goto("/"); await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
    scene.items = [soldOutRow, ...allRows.filter(row => row !== soldOutRow)]; scene.unknownRow = false;
    await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(list(page).getByRole("button", { name: /다시 확인하기$/ })).toHaveCount(0);
    await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(/하우스 고당도 감귤/);
  });
});

test.describe("고른 칸과 상세", () => {
  const name = "해남 꿀고구마 3kg", mine = [tasks.soldOut(3), tasks.returned(3), tasks.blank(3)];
  const urgentLine = productRow(3, name, "stock_claim", 729000, { urgent: true, taskCount: 1, badge: { kind: "out_of_stock", multipleKinds: false, deadline: null } });
  const leftLine = productRow(3, name, "stock_claim", 729000, { taskCount: 1, badge: { kind: "return_check", multipleKinds: false, deadline: due("return_claim", 26, "18:00") } });
  const blankLine = productRow(3, name, "other", 729000, { badge: { kind: "order_sheet_blank", multipleKinds: false, deadline: null } });
  const folds = (page: Page) => detail(page).locator(".task-fold button");

  test("누른 줄의 배지와 같은 할 일이 펼쳐지고, 고른 칸에 들지 않는 급한 일은 뒤에 급한 색으로 접힌다", async ({ page }) => {
    await listApi(page, { items: [urgentLine, leftLine, blankLine].map((row, index) => ({ ...row, id: `line-${index}` })), tasks: mine }); await page.goto("/?homeFilter=remaining_todos");
    await expect(rows(page)).toHaveText([/반품 확인 · 1건/, /발주서 빈칸 · 1건/]);
    await expect(opened(page)).toHaveText(/반품 확인/);
    await expect(folds(page)).toHaveText([/^반품 확인/, /^발주서 빈칸/, /^품절/]); await expect(folds(page).nth(0)).toHaveAttribute("aria-expanded", "true");
    await expect(folds(page).nth(2).locator("span").first()).toHaveCSS("color", await color(page, "--color-status-urgent-fg"));
    // 같은 상품의 다른 묶음 줄을 누르면 그 줄의 일이 펼쳐진다.
    await rows(page).nth(1).click();
    await expect(opened(page)).toHaveCount(1); await expect(opened(page)).toHaveText(/발주서 빈칸/);
    await expect(folds(page)).toHaveText([/^발주서 빈칸/, /^반품 확인/, /^품절/]); await expect(folds(page).nth(0)).toHaveAttribute("aria-expanded", "true");
    await page.reload(); await expect(opened(page)).toHaveText(/발주서 빈칸/); await expect(folds(page).first()).toHaveText(/^발주서 빈칸/);
    // 칸을 바꾸면 앞 칸에서 누른 줄이 풀리고 새 칸의 일이 먼저 온다.
    await cell(page, "먼저 확인할 일").click(); await expect(folds(page)).toHaveText([/^품절/, /^반품 확인/, /^발주서 빈칸/]);
  });

  test.describe("목록이 고른 줄과 펼친 상세는 늘 같은 할 일이다", () => {
    // 화면에서는 안전재고 줄이 먼저지만 배지 순서로는 기한이 있는 송장 반영 확인이 먼저다.
    const low = productRow(3, name, "connection_inventory", 729000, { badge: { kind: "low_stock", multipleKinds: false, deadline: null, recommendedOrderQuantity: null } });
    const apply = productRow(3, name, "other", 729000, { badge: { kind: "tracking_apply_check", multipleKinds: false, deadline: due("shipping", 26, "18:00") } });
    const scene = { items: [low, apply], tasks: [tasks.lowStock(3), tasks.applyCheck(3)] };
    const same = async (page: Page, badge: RegExp) => { await expect(opened(page)).toHaveCount(1); await expect(opened(page)).toHaveText(badge); await expect(folds(page)).toHaveCount(2); await expect(folds(page).first()).toHaveText(badge); await expect(folds(page).first()).toHaveAttribute("aria-expanded", "true"); };

    for (const [when, path] of [["줄을 적지 않은", `/?product=${fixtureProductId(3)}`], ["없어진 줄을 적은", `/?product=${fixtureProductId(3)}&row=stock_claim`]] as const) test(`${when} 주소`, async ({ page }) => {
      await listApi(page, scene); await page.goto(path); await same(page, /안전재고/);
      await rows(page).nth(1).click(); await same(page, /송장 반영 확인/);
      await page.goBack(); await same(page, /안전재고/);
    });

    test("상품 화면에서 메뉴의 홈으로 올 때", async ({ page }) => {
      await listApi(page, scene); await page.goto(`/products/${fixtureProductId(3)}`);
      await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ }).click();
      await expect(page).toHaveURL(url => url.pathname === "/" && url.searchParams.get("product") === fixtureProductId(3)); await same(page, /안전재고/);
    });

    test("상세를 먼저 읽어도 목록이 줄을 정할 때까지 다른 일을 펼치지 않고, 목록을 읽지 못하면 배지 순서로 편다", async ({ page }) => {
      let release!: () => void; const live = await listApi(page, { ...scene, hold: new Promise<void>(resolve => { release = resolve; }) });
      await page.goto(`/?product=${fixtureProductId(3)}`); await expect.poll(() => live.asked.tasks).toBeGreaterThan(0); await page.waitForTimeout(500);
      await expect(folds(page)).toHaveCount(0); await expect(detail(page)).toContainText("할 일을 확인하고 있어요");
      release(); await same(page, /안전재고/);
      live.hold = undefined; live.status = 503; await page.reload();
      await expect(list(page)).toContainText("할 일을 확인하지 못했어요"); await expect(folds(page).first()).toHaveText(/송장 반영 확인/);
    });

    test("고른 줄이 다시 확인한 뒤 없어지면 목록과 상세가 함께 옮긴다", async ({ page }) => {
      const live = await listApi(page, { ...scene, unknownRow: true }); await page.goto(`/?product=${fixtureProductId(3)}&row=other`); await same(page, /송장 반영 확인/);
      live.items = [low]; live.tasks = [tasks.lowStock(3), tasks.blank(8)]; live.unknownRow = false;
      await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
      await expect(rows(page)).toHaveCount(1); await expect(opened(page)).toHaveText(/안전재고/); await expect(detail(page)).toContainText("안전재고");
    });
  });
});

test.describe("목록 기준의 만료", () => {
  const settled = async (page: Page) => { await page.waitForLoadState("networkidle"); await page.waitForTimeout(500); };
  test("새 기준도 만료되면 한 번만 다시 읽고 멈추며, 누를 때마다 한 번씩만 다시 읽는다", async ({ page }) => {
    const { asked } = await listApi(page, { expired: "always" }); await page.goto("/");
    const failed = list(page).getByRole("alert");
    await expect(failed.getByRole("heading")).toHaveText("할 일을 확인하지 못했어요"); await settled(page);
    expect([asked.summary, asked.rows.length]).toEqual([2, 2]);
    await expect(list(page)).not.toContainText("처음부터 다시 확인합니다");
    for (const count of [3, 4]) {
      await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
      await expect.poll(() => asked.summary).toBe(count); await expect(failed).toBeVisible(); await settled(page);
      expect([asked.summary, asked.rows.length]).toEqual([count, count]);
    }
  });

  test("보낼 발주 칸도 한 번만 다시 읽고 보낼 발주를 확인하지 못했다고 한다", async ({ page }) => {
    const scene = await listApi(page, { expired: "always" });
    await page.route("**/v1/products?*", route => route.fulfill({ status: 410, json: { type: "about:blank", title: "CURSOR_EXPIRED", code: "CURSOR_EXPIRED", status: 410, retryable: false, traceId: "synthetic" } }));
    await page.goto("/?homeFilter=today_dispatch");
    const failed = page.getByRole("region", { name: "상품 목록", exact: true }).getByRole("alert");
    await expect(failed.getByRole("heading")).toHaveText("보낼 발주를 확인하지 못했어요"); await settled(page);
    expect(scene.asked.summary).toBe(2); expect(scene.asked.dispatches).toBeLessThanOrEqual(2);
    await page.locator(".dispatch-unchecked").getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect.poll(() => scene.asked.summary).toBe(3); await settled(page); expect(scene.asked.summary).toBe(3);
  });

  test("한 번 다시 읽어 되면 줄을 보이고, 만료 안내는 칸을 바꿔도 남아 다시 확인하거나 홈을 떠나면 없어진다", async ({ page }) => {
    const scene = await listApi(page, { snapshot: "first" }); await page.goto("/"); await expect(rows(page)).toHaveCount(allRows.length);
    const notice = page.locator(".work-list").getByText("목록 기준이 만료되어 처음부터 다시 확인합니다.");
    scene.expired = "first"; await cell(page, "남은 할 일").click();
    await expect(notice).toBeVisible(); await expect(rows(page).first()).toBeVisible(); expect(scene.asked.summary).toBe(2);
    await cell(page, "먼저 확인할 일").click(); await expect(rows(page).first()).toBeVisible(); await expect(notice).toBeVisible();
    await cell(page, "보낼 발주").click(); await expect(notice).toBeVisible();
    await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: "상품", exact: true }).click(); await expect(page).toHaveURL(/\/products$/);
    await page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: /^홈/ }).click();
    await expect(rows(page).first()).toBeVisible(); await expect(notice).toHaveCount(0);
  });
});

test.describe("고른 발주서와 주소", () => {
  const naju = (page: Page) => summary(page).getByRole("button", { name: /^나주예시농원/ });
  test("누른 발주서는 새로고침·뒤로 가기·새 탭에서 같은 요약으로 열린다", async ({ page }) => {
    await listApi(page); await page.goto("/"); await expect(detail(page)).toBeVisible();
    await rows(page).filter({ hasText: "나주예시농원" }).click();
    await expect(naju(page)).toHaveAttribute("aria-expanded", "true"); await expect.poll(() => params(page).get("batch")).toBe(id(2)); await expect(opened(page)).toHaveText(/나주예시농원/);
    await page.reload(); await expect(naju(page)).toHaveAttribute("aria-expanded", "true"); await expect(opened(page)).toHaveText(/나주예시농원/);
    await rows(page).filter({ hasText: "통영예시수산" }).click();
    await expect(summary(page).getByRole("button", { name: /^통영예시수산/ })).toHaveAttribute("aria-expanded", "true"); await expect(naju(page)).toHaveAttribute("aria-expanded", "false");
    await page.goBack(); await expect(naju(page)).toHaveAttribute("aria-expanded", "true"); await expect(opened(page)).toHaveText(/나주예시농원/);
    const tab = await page.context().newPage(); await listApi(tab); await tab.goto(page.url());
    await expect(naju(tab)).toHaveAttribute("aria-expanded", "true"); await tab.close();
    // 접은 뒤 같은 줄을 다시 눌러도 펴진다.
    await naju(page).click(); await expect(naju(page)).toHaveAttribute("aria-expanded", "false");
    await rows(page).filter({ hasText: "나주예시농원" }).click(); await expect(naju(page)).toHaveAttribute("aria-expanded", "true");
    // 상품이나 다른 칸, 다른 메뉴로 가면 주소에서 지운다.
    await rows(page).filter({ hasText: "성주 참외" }).click(); await expect(detail(page)).toBeVisible(); await expect.poll(() => params(page).has("batch")).toBe(false);
    await page.goBack(); await cell(page, "남은 할 일").click(); await expect(page).toHaveURL(/\/\?homeFilter=remaining_todos$/);
  });

  for (const viewport of [{ width: 1440, height: 900 }, phone]) test(`오늘 보낸 발주와 내일 이후 발주도 주소로 열면 접힌 묶음이 펴진다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport); await listApi(page);
    await page.goto(`/?batch=${id(61)}`);
    const sentFold = summary(page).getByRole("button", { name: /^오늘 보낸 발주/ });
    await expect(sentFold).toHaveAttribute("aria-expanded", "true"); await expect(summary(page).locator(".dispatch-sent[aria-current]")).toHaveText(/^여수예시수산/);
    await page.goto(`/?batch=${id(51)}`);
    await expect(summary(page).locator(".dispatch-future[aria-current]")).toHaveText(/^여수예시수산/); await expect(summary(page).locator(".dispatch-future[aria-current]")).toBeVisible();
    await expect(summary(page)).not.toContainText("고른 발주서가");
  });

  test("발송 기한을 넘기는 줄은 내일 이후에 있는 그 발주서를 연다", async ({ page }) => {
    await page.setViewportSize(phone); await listApi(page, { items: [afterDueRow, ...allRows] }); await page.goto("/");
    await rows(page).first().click();
    await expect.poll(() => params(page).get("batch")).toBe(id(50)); await expect(opened(page)).toHaveText(/강원예시식품/);
    await expect(summary(page).locator(".dispatch-future[aria-current]")).toHaveText(new RegExp(`^${future[0]!.supplierName}`));
  });

  test("발주 요약에 없는 발주서는 없다고 하고 나머지 발주는 그대로 두며 다른 줄을 고르면 사라진다", async ({ page }) => {
    await listApi(page); await page.goto(`/?batch=${id(99)}`);
    const name = summary(page).locator("header"), note = summary(page).getByRole("status");
    await expect(note).toHaveText(missing); await expect(summary(page).locator(".dispatch-sheet")).toHaveCount(7);
    expect((await note.boundingBox())!.y).toBeGreaterThanOrEqual((await name.boundingBox())!.y + (await name.boundingBox())!.height);
    expect((await note.boundingBox())!.y).toBeLessThan((await summary(page).getByRole("heading", { level: 2 }).boundingBox())!.y);
    await rows(page).filter({ hasText: "나주예시농원" }).click(); await expect(naju(page)).toHaveAttribute("aria-expanded", "true"); await expect(summary(page)).not.toContainText(missing);
    // 번호가 아닌 값이 적혀 있어도 목록은 읽는다.
    await page.goto("/?batch=%3Cscript%3E"); await expect(note).toHaveText(missing); await expect(rows(page)).toHaveCount(allRows.length);
  });

  test("발주를 읽는 중에는 없다고 하지 않고, 이어 읽다 실패하면 확인한 발주에만 없다고 한다", async ({ page }) => {
    const scene = await listApi(page); let next = "hold", release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/v1/home/dispatches?*", async route => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor"), response = { nextCursor: null, hasMore: false, asOf: "2026-12-24T05:20:00Z", snapshot: scene.snapshot, coverage: "complete", pendingDispatch: scene.counts };
      if (!cursor) return route.fulfill({ json: { ...response, items: batches, nextCursor: "next", hasMore: true } });
      if (next === "hold") await gate;
      return route.fulfill({ status: 503, json: { type: "about:blank", title: "x", code: "TEMPORARILY_UNAVAILABLE", status: 503, retryable: true, traceId: "synthetic" } });
    });
    await page.goto(`/?batch=${id(99)}`);
    await expect(summary(page).locator(".dispatch-sheet")).toHaveCount(3); await page.waitForTimeout(500);
    await expect(summary(page)).not.toContainText("고른 발주서가");
    next = "fail"; release(); await expect(summary(page).locator(".dispatch-missing")).toHaveText(missingPartial);
  });

  test("접힌 발주서를 주소로 열면 목록에서도 그 줄이 보인다", async ({ page }) => {
    const target = manyBatches[7]!, scene = await listApi(page, { items: manyBatches.map(item => batchRow(item)), rows: manyBatches }); await page.goto(`/?batch=${target.id}`);
    await expect(opened(page)).toHaveText(new RegExp(target.supplierName)); await expect(list(page).locator(".task-fold-row")).toHaveText(/^나머지 발주 8장 보기/);
    expect(scene.asked.rows.map(query => query.get("selectedBatchId"))).toEqual([target.id]);
    // 보이는 줄을 누를 때는 목록을 다시 읽지 않는다.
    await rows(page).first().click(); await expect(opened(page)).toHaveText(/동해예시수산/); await page.waitForLoadState("networkidle"); expect(scene.asked.rows).toHaveLength(1);
  });
});

test("Tab과 Enter로 줄을 옮겨 열고 초점이 보인다", async ({ page }) => {
  await listApi(page); await page.goto("/"); await expect(detail(page)).toBeVisible();
  await list(page).getByRole("button", { name: /^상품과 무관한 할 일/ }).focus();
  await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await expect(rows(page).first()).toBeFocused();
  await page.keyboard.press("Tab"); await expect(rows(page).nth(1)).toBeFocused();
  await expect(rows(page).nth(1)).toHaveCSS("outline-style", "solid"); await expect(rows(page).nth(1)).toHaveCSS("outline-color", await color(page, "--color-border-focus"));
  await page.keyboard.press("Enter"); await expect(summary(page).getByRole("button", { name: /^여수예시수산/ })).toHaveAttribute("aria-expanded", "true"); await expect(rows(page).nth(1)).toBeFocused();
});

test("서버가 받지 못하는 일의 버튼은 그리지 않는다", async ({ page }) => {
  await listApi(page); await page.goto("/"); await expect(detail(page)).toBeVisible();
  await expect(page.locator(".work-surface").getByRole("button", { name: /보내기|빼기|기다리기|승인|거부|추천 발주/ })).toHaveCount(0);
});

for (const width of [1440, 1024, 768, 390, 360, 320]) test(`${width}에서 긴 이름과 배지가 있어도 가로로 넘치지 않는다`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await listApi(page, { items: [deadlineRow, afterDueRow, ...manyBatches.map(item => batchRow(item)), soldOutRow, unlinkedClaimRow, { ...lowStockRow, badge: { ...lowStockRow.badge!, recommendedOrderQuantity: 1234567 } }, unlinkedSaleRow, supplierNameRow, sharedRow, longRow] });
  await page.goto("/"); await expect(rows(page)).toHaveCount(12);
  const wait = rows(page).filter({ hasText: "해남예시농산" }).locator("strong"); expect(await wait.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true); // 공급처 줄의 건수와 까닭은 잘리지 않는다.
  expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".work-surface, .work-list, .task-results, .task-row, .task-note, .task-fold-row, .task-unrelated, .task-normal")].filter(element => element.scrollWidth > element.clientWidth).map(element => `${element.className} ${element.scrollWidth} ${element.clientWidth}`))).toEqual([]);
});


test("할 일 목록은 대시보드와 상품 목록 없이 열리고 구형 목록은 표시할 때 불러온다", async ({ page }) => {
  let release!: () => void;
  const scene = await listApi(page, { items: [deadlineRow, soldOutRow], hold: new Promise<void>(resolve => { release = resolve; }) });
  const reads: string[] = [];
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (path === "/v1/dashboard" || path === "/v1/products") reads.push(path);
  });
  await page.goto("/");
  try {
    await expect(list(page).getByText("할 일을 확인하고 있어요").first()).toBeVisible();
    expect(reads).toEqual([]);
  } finally { scene.hold = undefined; release(); }
  await expect(rows(page)).toHaveCount(2);
  await expect(opened(page)).toHaveText(/하우스 고당도 감귤/);
  await expect(page.locator(".metric-value")).toHaveText(["4", "3", "0", "1"]);
  expect(reads).toEqual([]);

  scene.status = 400;
  let attempt = 0, resume!: () => void;
  const held = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/v1/products?*", async route => {
    if (++attempt === 1) {
      await held;
      return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    }
    return route.fulfill({ json: productPage });
  });
  await page.reload();
  const products = page.getByRole("region", { name: "상품 목록", exact: true });
  try { await expect(products.getByRole("status")).toContainText("상품 목록 불러오는 중"); }
  finally { resume(); }
  await expect(products.getByRole("alert")).toBeVisible();
  await products.getByRole("button", { name: "다시 시도" }).click();
  await expect(products.locator(".product-index-row").first()).toBeVisible();
  expect(reads).toEqual(["/v1/products", "/v1/products"]);
});
