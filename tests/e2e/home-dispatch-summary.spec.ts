import { expect, test, type Page } from "@playwright/test";
import { allRows, allSent, asOf, automatic, counts, dispatchApi, dispatchProducts, file, future, nothingRead, overdue, productDispatches, row, sent, today, unknownCounts } from "./dispatch-fixture.ts";
import { fixtureProductId, problem } from "./fixtures.ts";

const path = "/?homeFilter=today_dispatch";
const phone = { width: 390, height: 844 };
const summary = (page: Page) => page.getByRole("region", { name: "발주 요약", exact: true });
const list = (page: Page) => page.getByRole("region", { name: "상품 목록", exact: true });
const detail = (page: Page) => page.getByRole("region", { name: "선택한 상품 발주 내역", exact: true });
const group = (page: Page, name: string) => summary(page).locator(".dispatch-group", { has: page.getByRole("heading", { name, exact: true }) });

test("보낼 발주를 고르면 상품 목록과 발주 요약이 묶음 순서대로 보인다", async ({ page }) => {
  await dispatchApi(page); await page.goto(path);
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(summary(page).locator(".dispatch-time")).toHaveText("오늘 14:20");
  await expect(summary(page).getByRole("heading", { level: 3 })).toHaveText(["밀린 발주", "오늘 보낼 발주", "저절로 나갈 발주", "내일 이후", "오늘 보낸 발주 · 주문 72건"]);
  await expect(summary(page).getByRole("heading", { level: 4 })).toHaveText(["여수예시수산주문 4건", "나주예시농원주문 6건", "통영예시수산주문 3건", "제주예시농원", "해남예시농산", "강원예시식품주문 4건", "여수예시수산주문 2건"]);
  await expect(summary(page).locator(".dispatch-when")).toHaveText(["12월 23일(수) 16:00 발주 · 1일 지남", "오늘 16:00", "오늘 16:00 · 파일로 전달",
    "자동 · 16:00에 저절로 나가요 · 지금까지 주문 5건", "자동 · 16:00에 저절로 나가요 · 지금까지 주문 3건", "12월 25일(금) 09:00자동", "12월 25일(금) 16:00"]);
  await expect(list(page).getByRole("heading", { level: 3 })).toHaveText(["밀린 발주", "오늘 보낼 발주", "저절로 나갈 발주"]);
  await expect(list(page).getByRole("link")).toHaveCount(9);
  await expect(list(page).getByRole("link").first()).toHaveText("여수 돌산 갓김치 2kg보낼 주문 3건");
  await expect(list(page).getByRole("link").last()).toHaveText("무안 햇양파 5kg저절로 1건");
  await expect(list(page)).not.toContainText("원");
});

test("보내기·빼기처럼 아직 할 수 없는 일은 버튼도 까닭도 그리지 않는다", async ({ page }) => {
  // fileReceived가 null이면 받은 기록을 모르는 것이고, 값이 있어도 서버가 들어오기 전에는 보이지 않는다.
  const scene = await dispatchApi(page);
  for (const fileReceived of [null, false, true]) {
    scene.rows = allRows.map(item => ({ ...item, fileReceived }));
    await page.goto(path);
    await summary(page).getByRole("button", { name: /통영예시수산/ }).click();
    await expect(summary(page).getByRole("button")).toHaveText([/^여수예시수산/, /^나주예시농원/, /^통영예시수산/, "펼치기"]);
    await expect(summary(page).getByRole("link")).toHaveCount(0);
    for (const word of ["빼기", "보내기", "자세히", "파일 받기", "전달함", "기다리기", "넘어가요"]) await expect(page.locator(".work-surface")).not.toContainText(word);
    await expect(page.locator(".work-surface :disabled")).toHaveCount(0);
  }
  await list(page).getByRole("link", { name: /통영 건멸치/ }).click();
  await expect(detail(page)).toContainText("보낼 주문 3건(3개)");
  await expect(detail(page).getByRole("button")).toHaveCount(0);
  await expect(detail(page).getByRole("link")).toHaveText(["발주 요약 보기"]);
});

test("옛 서버이거나 이번 발주에서 빠진 주문이 0건이면 요약에 묶음을 그리지 않는다", async ({ page }) => {
  const scene = await dispatchApi(page); await page.goto(path);
  await expect(summary(page).getByRole("button", { name: /^여수예시수산/ })).toBeVisible();
  const before = await summary(page).innerText();
  expect(before).not.toContain("이번 발주에서 빠진 주문");
  scene.excluded = { state: "known", orderCount: 0, items: [], omittedOrderCount: 0 };
  await page.reload();
  await expect.poll(() => summary(page).innerText()).toBe(before);
});

test("다음 발주의 세 상태를 받아도 발주 요약과 빠진 주문을 그대로 표시한다", async ({ page }) => {
  const scene = await dispatchApi(page);
  scene.excluded = { state: "known", orderCount: 2, omittedOrderCount: 0,
    items: [{ displayName: "빠진 예시 상품", productId: null, reason: "mapping_required", orderCount: 2, taskState: "uncollected", taskId: null }] };
  await page.goto(path);
  await expect(summary(page).getByRole("heading", { name: "이번 발주에서 빠진 주문 2건", exact: true })).toBeVisible();
  await expect(summary(page)).toContainText("빠진 예시 상품");
  const before = await summary(page).innerText();
  const nextValues = [
    { state: "scheduled", at: "2026-12-25T00:00:00Z", asOf },
    { state: "none", at: null, asOf, reason: "no_enabled_time" },
    { state: "unknown", at: null, asOf },
  ] as const;
  for (const next of nextValues) {
    scene.next = next;
    await page.reload();
    await expect.poll(() => summary(page).innerText()).toBe(before);
  }
});

test("발주서를 키보드로 펴고 접으며 편 동안에만 수량이 붙는다", async ({ page }) => {
  await dispatchApi(page); await page.goto(path);
  const button = summary(page).getByRole("button", { name: /^여수예시수산/ }), sheet = summary(page).locator(".dispatch-overdue");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(sheet.locator("ul li")).toHaveText(["여수 돌산 갓김치 2kg주문 3건", "여수 돌게장 1kg주문 1건"]);
  await button.focus(); await page.keyboard.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  await expect(sheet.locator("ul li")).toHaveText(["여수 돌산 갓김치 2kg주문 3건 · 3개", "여수 돌게장 1kg주문 1건 · 1개"]);
  await expect(button).toBeFocused();
  await page.keyboard.press("Space");
  await expect(button).toHaveAttribute("aria-expanded", "false");
  await expect(sheet).not.toContainText("개");
});

test("수량 응답을 읽지 못하거나 주문 수가 다르면 요약의 수량을 비운다", async ({ page }) => {
  const scene = await dispatchApi(page);
  scene.product = index => { const data = productDispatches(index); return { ...data, items: data.items.map(item => ({ ...item, orderCount: 9 })) }; };
  await page.goto(path);
  const answered = page.waitForResponse(new RegExp(String.raw`home\/products\/${fixtureProductId(2)}\/dispatches`));
  await summary(page).getByRole("button", { name: /^여수예시수산/ }).click(); await answered;
  await expect(summary(page).locator(".dispatch-overdue ul li")).toHaveText(["여수 돌산 갓김치 2kg주문 3건", "여수 돌게장 1kg주문 1건"]);
  await page.route("**/v1/home/products/*/dispatches?*", route => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }));
  await page.goto(path); await summary(page).getByRole("button", { name: /^여수예시수산/ }).click();
  await expect(summary(page).locator(".dispatch-overdue ul li")).toHaveText(["여수 돌산 갓김치 2kg주문 3건", "여수 돌게장 1kg주문 1건"]);
  await expect(summary(page).getByRole("alert")).toHaveCount(0);
});

test("상품을 고르면 그 상품의 발주 내역이고 발주 요약 보기로 돌아온다", async ({ page }) => {
  await dispatchApi(page); await page.goto(path);
  await summary(page).getByRole("button", { name: /^여수예시수산/ }).click();
  await list(page).getByRole("link", { name: /하우스 고당도 감귤/ }).click();
  await expect(summary(page)).toHaveCount(0);
  await expect(detail(page).getByRole("heading", { level: 1 })).toHaveText(dispatchProducts[5]!.name);
  await expect(detail(page).locator("dl > div")).toHaveText(["판매 옵션로얄과 / 3kg", "공급처제주예시농원", "오늘 16:00저절로 3건(4개)", "오늘 09:00보냄 3건(3개)"]);
  await expect(detail(page).getByRole("link").first()).toHaveText("발주 요약 보기");
  await expect(list(page).locator("[aria-current]")).toHaveText(/하우스 고당도 감귤/);
  await expect(page.getByRole("link", { name: "선택 풀기" })).toHaveCount(0);
  await detail(page).getByRole("link", { name: "발주 요약 보기", exact: true }).click();
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(summary(page).getByRole("button", { name: /^여수예시수산/ })).toHaveAttribute("aria-expanded", "true");
  await expect(list(page).locator("[aria-current]")).toHaveCount(0);
  await expect(summary(page).getByText("발주 요약", { exact: true })).toBeFocused();
  expect(new URL(page.url()).searchParams.get("homeFilter")).toBe("today_dispatch");
});

test("보낸 시각을 모르면 예정 시각을 보낸 시각처럼 적지 않는다", async ({ page }) => {
  const base = productDispatches(5).items[1]!;
  await dispatchApi(page, { product: index => ({ ...productDispatches(index), items: [{ ...base, scheduledAt: overdue.scheduledAt, deliveredAt: null }] }), rows: [{ ...sent[0]!, deliveredAt: null }] });
  await page.goto(`${path}&product=${fixtureProductId(6)}`);
  await expect(detail(page).locator("dl > div")).toHaveText(["판매 옵션로얄과 / 3kg", "공급처제주예시농원", "보냄 3건(3개)"]);
  await expect(detail(page).locator("time")).toHaveCount(0);
  await detail(page).getByRole("link", { name: "발주 요약 보기", exact: true }).click();
  await summary(page).getByRole("button", { name: /^오늘 보낸 발주.*펼치기/ }).click();
  await expect(summary(page).locator(".dispatch-sent")).toHaveText(["강원예시식품주문 21건"]);
});

test("상품 내역은 옵션과 공급처마다 나누고 모르는 수량을 알리며 모르는 금액은 비운다", async ({ page }) => {
  const scene = await dispatchApi(page);
  const base = productDispatches(5).items[0]!;
  scene.product = index => ({ ...productDispatches(index), items: [base, { ...base, salesOptionId: "b", salesOptionName: "", quantity: null }, { ...base, batchId: "x", supplierId: "z", supplierName: "해남예시농산", group: "unknown_route", route: "unknown", mode: null, quantity: 2 }] });
  await page.goto(`${path}&product=${fixtureProductId(6)}`);
  await expect(detail(page).locator("dl > div")).toHaveText(["판매 옵션로얄과 / 3kg", "공급처제주예시농원", "오늘 16:00저절로 3건(4개)", "판매 옵션옵션 이름 없음", "공급처제주예시농원", "오늘 16:00저절로 3건(수량 확인 못 함)",
    "판매 옵션로얄과 / 3kg", "공급처해남예시농산", "오늘 16:00보내는 방법 확인 중 · 주문 3건(2개)"]);
  scene.products = dispatchProducts.map(product => ({ ...product, revenue: { ...product.revenue, salesAmount: { currency: "KRW" as const, amount: 1248000 }, unknownAmountCount: 0 } })) as unknown as typeof scene.products;
  await page.reload();
  await expect(detail(page).locator("dl > div").last()).toHaveText("최근 30일 판매1,248,000원");
});

test("모두 보냈을 때와 보낼 발주가 없을 때를 나눠 말한다", async ({ page }) => {
  const scene = await dispatchApi(page, allSent); await page.goto(path);
  const title = summary(page).getByRole("heading", { level: 2 });
  await expect(title).toHaveText("보낼 발주를 모두 보냈어요");
  await expect(summary(page).getByRole("heading", { level: 3 })).toHaveText(["저절로 나갈 발주", "내일 이후", "오늘 보낸 발주 · 주문 72건"]);
  await expect(list(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주가 없어요");
  await expect(list(page)).toContainText("발주서 2장(주문 8건)은 저절로 나가요");
  scene.counts = { ...allSent.counts!, sentTodayOrderCount: 0, automaticBatchCount: 0, automaticOrderCount: 0 }; scene.rows = []; scene.products = [] as unknown as typeof scene.products;
  await page.reload();
  await expect(title).toHaveText("보낼 발주가 없어요");
  await expect(summary(page).getByRole("heading", { level: 3 })).toHaveCount(0);
  await expect(list(page)).not.toContainText("저절로 나가요");
  scene.counts = { ...allSent.counts!, unknownRouteBatchCount: 1 }; scene.rows = [...sent, row("u", "광주예시상회", "unknown_route", 2, { route: "unknown", mode: null })];
  await page.reload();
  await expect(title).toHaveText("보낼 발주가 없어요");
});

test("오늘 보낸 발주는 최근 순으로 펴고 보낸 시각과 건수를 적는다", async ({ page }) => {
  await dispatchApi(page); await page.goto(path);
  await summary(page).getByRole("button", { name: "오늘 보낸 발주 · 주문 72건 펼치기", exact: true }).click();
  await expect(summary(page).locator(".dispatch-sent")).toHaveText(["여수예시수산오늘 11:10주문 42건", "강원예시식품오늘 09:05주문 21건", "경북예시과수오늘 09:05주문 9건"]);
  await summary(page).getByRole("button", { name: "오늘 보낸 발주 · 주문 72건 접기", exact: true }).click();
  await expect(summary(page).locator(".dispatch-sent")).toHaveCount(0);
});

test("보내는 방법을 확인하지 못한 발주는 날짜에 맞는 묶음의 끝에 두고 장 수에 세지 않는다", async ({ page }) => {
  const unknown = (id: string, name: string, scheduledAt: string, daysOverdue: number | null) => row(id, name, "unknown_route", 2, { route: "unknown", mode: null, scheduledAt, daysOverdue });
  await dispatchApi(page, { counts: { ...counts, unknownRouteBatchCount: 3 }, rows: [unknown("u1", "지난예시상회", "2026-12-22T07:00:00Z", 2), overdue, unknown("u2", "오늘예시상회", "2026-12-24T01:00:00Z", 0), today, file, ...automatic, unknown("u3", "내일예시상회", "2026-12-28T07:00:00Z", null), ...future] });
  await page.goto(path);
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(group(page, "밀린 발주").locator("h4")).toHaveText(["여수예시수산주문 4건", "지난예시상회주문 2건"]);
  await expect(group(page, "밀린 발주").locator(".dispatch-when").last()).toHaveText("12월 22일(화) 16:00 · 보내는 방법 확인 중");
  await expect(group(page, "오늘 보낼 발주").locator("h4")).toHaveText(["나주예시농원주문 6건", "통영예시수산주문 3건", "오늘예시상회주문 2건"]);
  await expect(group(page, "오늘 보낼 발주").locator(".dispatch-when").last()).toHaveText("보내는 방법 확인 중");
  await expect(group(page, "내일 이후").locator(".dispatch-when").filter({ hasText: "확인 중" })).toHaveText("12월 28일(월) 16:00 · 보내는 방법 확인 중");
  await expect(summary(page).locator(".dispatch-unknown_route").getByRole("button")).toHaveCount(0);
  // 휴대폰에서도 이런 발주가 든 묶음은 접지 않는다.
  await page.setViewportSize(phone);
  await expect(group(page, "내일 이후").locator("h4")).toHaveCount(3);
  await expect(summary(page).getByRole("button", { name: /^저절로 나갈 발주 2장/ })).toBeVisible();
});

test("휴대폰은 요약 카드가 상품 목록 위에 있고 저절로 나갈 발주와 내일 이후를 한 줄로 접는다", async ({ page }) => {
  await page.setViewportSize(phone); await dispatchApi(page); await page.goto(path);
  await expect(summary(page)).toHaveCount(1);
  const [top, bottom] = [await summary(page).boundingBox(), await list(page).boundingBox()];
  expect(bottom!.y - top!.y - top!.height).toBe(12);
  await expect(summary(page).locator(".dispatch-fold-row p")).toHaveText(["오늘 16:00 · 지금까지 주문 8건", "12월 25일(금) 09:00부터 · 지금까지 주문 6건"]);
  const button = summary(page).getByRole("button", { name: "내일 이후 발주 2장 펼치기", exact: true });
  await button.click();
  await expect(summary(page).getByRole("button", { name: "내일 이후 발주 2장 접기", exact: true })).toBeFocused();
  await expect(group(page, "내일 이후 발주 2장").locator("h4")).toHaveText(["강원예시식품주문 4건", "여수예시수산주문 2건"]);
  await expect(page.locator(".work-area")).toBeHidden();
  await list(page).getByRole("link", { name: /하우스 고당도 감귤/ }).click();
  await expect(detail(page)).toBeVisible();
  await detail(page).getByRole("button", { name: "발주 요약 보기", exact: true }).click();
  await expect(summary(page).locator("#dispatch-summary-name")).toBeInViewport();
  await expect(list(page).locator("[aria-current]")).toHaveCount(1);
});

test("휴대폰에서 다 읽지 않았거나 급한 발주가 든 묶음은 접지 않고, 보낼 것이 없으면 저절로 나갈 발주를 펴 둔다", async ({ page }) => {
  await page.setViewportSize(phone);
  const scene = await dispatchApi(page, { counts: { ...counts, automaticBatchCount: 3 } }); await page.goto(path);
  await expect(group(page, "저절로 나갈 발주").locator("h4")).toHaveCount(2);
  const attention = { taskKind: "dispatch_after_due" as const, scheduledAt: automatic[0]!.scheduledAt, urgentReason: "none" as const, earliestDeadline: null, lateOrderCount: 1, canWait: false, urgentAgainAt: null };
  scene.counts = counts; scene.rows = [overdue, today, file, { ...automatic[0]!, dispatchAttention: attention }, automatic[1]!, ...future];
  await page.reload();
  await expect(group(page, "저절로 나갈 발주").locator("h4")).toHaveCount(2);
  Object.assign(scene, allSent); await page.reload();
  await expect(summary(page).getByRole("button", { name: "저절로 나갈 발주 2장 접기", exact: true })).toBeVisible();
  await expect(summary(page).getByRole("button", { name: "내일 이후 발주 2장 펼치기", exact: true })).toBeVisible();
});

test("처음 읽는 동안에는 이름과 빈 줄만 보이고 다시 읽는 동안에는 보던 내용을 둔다", async ({ page }) => {
  const scene = await dispatchApi(page, { dispatches: "wait" }); await page.goto(path);
  await expect(summary(page)).toHaveAttribute("aria-busy", "true");
  await expect(summary(page)).toHaveText("발주 요약");
  await expect(summary(page).locator(".dispatch-skeleton > div")).toHaveCount(3);
  scene.dispatches = undefined; await page.reload();
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(list(page).getByRole("link")).toHaveCount(9); // 목록까지 온 뒤에 응답을 바꾼다. 요약이 먼저 올 수 있다.
  scene.dispatches = "wait"; scene.snapshot = "next-snapshot";
  await list(page).getByRole("link", { name: /통영 건멸치/ }).click();
  await detail(page).getByRole("link", { name: "발주 요약 보기", exact: true }).click();
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(summary(page).locator(".dispatch-skeleton")).toHaveCount(0);
});

for (const viewport of [{ width: 1440, height: 900 }, phone]) test(`다시 확인하지 못하면 앞서 확인한 내용과 시각을 보이고 다시 확인한다(${viewport.width})`, async ({ page }) => {
  await page.setViewportSize(viewport);
  const scene = await dispatchApi(page); await page.goto(path);
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  scene.dispatches = "fail";
  // 상품을 보고 돌아오면 요약을 다시 읽는다. 휴대폰은 다른 칸을 다녀온다.
  if (viewport.width > 960) { await list(page).getByRole("link", { name: /통영 건멸치/ }).click(); await detail(page).getByRole("link", { name: "발주 요약 보기", exact: true }).click(); }
  else await leaveAndReturn(page);
  await expect(summary(page).getByRole("alert")).toHaveText("14:20에 확인한 내용이에요");
  await expect(summary(page).locator(".dispatch-time")).toHaveCount(0);
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await expect(summary(page).getByRole("button", { name: /오늘 보낸 발주.*펼치기/ })).toBeVisible();
  scene.dispatches = undefined; scene.snapshot = "next-snapshot"; scene.counts = { ...counts, pendingBatchCount: 2, pendingOrderCount: 9, overdueBatchCount: 0 }; scene.rows = allRows.slice(1);
  await summary(page).getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 2장");
  await expect(summary(page).getByRole("alert")).toHaveCount(0);
});

test("기준이 다른 응답·권한 없음·처음부터 실패는 발주로 보이지 않는다", async ({ page }) => {
  await dispatchApi(page);
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ json: { items: allRows, nextCursor: null, hasMore: false, asOf: counts.asOf, snapshot: "other", coverage: "complete", pendingDispatch: counts } }));
  await page.goto(path);
  await expect(summary(page).getByRole("alert")).toContainText("관련 목록의 조회 기준을 확인하지 못했습니다.");
  await expect(summary(page).getByRole("heading")).toHaveCount(0);
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) }));
  await page.reload();
  await expect(summary(page).getByRole("alert")).toContainText("이 정보를 볼 권한이 없습니다.");
  await expect(summary(page).getByRole("heading")).toHaveCount(0);
});

const partialText = "발주를 다 확인하지 못했어요", checkingText = "확인한 발주부터 보여 드려요. 나머지는 확인하고 있어요";
for (const viewport of [{ width: 1440, height: 900 }, phone]) {
  test(`보낼 발주를 일부만 읽었으면 읽은 줄과 다 확인하지 못했다는 말을 함께 보이고 다시 확인하면 회복한다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { check: "failed", counts: unknownCounts }), title = summary(page).getByRole("heading", { level: 2 });
    await page.goto("/"); await cell(page).click();
    await expect(page.locator(".metric-grid").getByRole("region", { name: "보낼 발주", exact: true }).locator(".metric-quantity")).toHaveText("확인 못 함");
    await expect(title).toHaveText("보낼 발주 확인 못 함");
    await expect(list(page).getByRole("heading", { level: 2 })).toHaveText(partialText);
    await expect(list(page).locator(".dispatch-partial-time")).toHaveText("오늘 14:20에 확인");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(summary(page).locator(".dispatch-sheet")).toHaveCount(7);
    // 수를 모르면 접힌 묶음 이름에도 적지 않고, 휴대폰에서는 접지 않는다.
    await expect(summary(page).getByRole("heading", { level: 3 })).toHaveText(["밀린 발주", "오늘 보낼 발주", "저절로 나갈 발주", "내일 이후", "오늘 보낸 발주"]);
    await expect(summary(page).locator(".dispatch-fold")).toHaveCount(viewport === phone ? 0 : 1);
    if (viewport === phone) await expect(summary(page).locator(".dispatch-sent")).toHaveCount(3);
    await expect(page.locator(".work-surface")).not.toContainText(/\d장|모두 보냈|발주가 없어요|확인 중|보낼 발주를 확인하지 못했/);
    // 다시 확인하는 동안에도, 일부만 확인된 동안에도 읽은 줄은 그대로다.
    scene.check = "checking"; scene.snapshot = "next-snapshot";
    await summary(page).locator(".dispatch-partial").getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(title).toHaveText("보낼 발주 확인 중");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await page.reload();
    for (const place of [list(page), summary(page)]) { await expect(place.locator(".dispatch-partial")).toHaveText(checkingText); await expect(place.getByRole("button", { name: "다시 확인하기" })).toHaveCount(0); }
    await expect(title).toHaveText("보낼 발주 확인 중");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(page.locator(".work-surface")).not.toContainText(/\d장|모두 보냈|발주가 없어요|못했어요/);
    scene.check = "failed"; await page.reload();
    // 실패 화면이 두 곳에 다 보인 뒤에 응답을 바꾼다. 먼저 바꾸면 늦게 나간 요청이 성공을 받아 단추가 나오지 않는다.
    for (const place of [list(page), summary(page)]) await expect(place.locator(".dispatch-partial")).toContainText(partialText);
    scene.check = "complete"; scene.counts = counts; scene.snapshot = "last-snapshot";
    await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(title).toHaveText("보낼 발주 3장");
    await expect(page.locator(".dispatch-partial")).toHaveCount(0);
  });

  test(`목록과 요약 가운데 하나만 읽었어도 읽은 것을 보이고 없다고 말하지 않는다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { ...nothingRead, rows: allRows, check: "failed" }); await page.goto(path);
    await expect(summary(page).locator(".dispatch-sheet")).toHaveCount(7);
    await expect(list(page).getByRole("heading", { level: 2 })).toHaveText(partialText);
    await expect(list(page).getByRole("link")).toHaveCount(0);
    await expect(page.locator(".work-surface")).not.toContainText(/발주가 없어요|모두 보냈|보낼 발주를 확인하지 못했/);
    scene.rows = []; scene.products = dispatchProducts; await page.reload();
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 확인 못 함");
    await expect(summary(page).locator(".dispatch-partial")).toContainText(partialText);
    await expect(page.locator(".work-surface")).not.toContainText(/발주가 없어요|모두 보냈|보낼 발주를 확인하지 못했/);
    // 발주 요약을 읽지 못해도 목록에서 읽은 줄은 남는다.
    scene.rows = allRows; scene.dispatches = "fail"; await page.reload();
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 확인 못 함");
  });

  test(`확인 못 함이어도 응답을 읽기 전에는 실패 화면을 먼저 보이지 않는다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { ...nothingRead, check: "failed", dispatches: "wait" }); await page.goto(path);
    await expect(page.locator(".metric-unknown").first()).toHaveText("확인 못 함");
    await expect(list(page).locator(".dispatch-index-skeleton")).toBeVisible();
    await expect(page.locator(".work-surface")).not.toContainText(/못했어요|없어요/);
    scene.dispatches = undefined; await page.reload();
    await expect(list(page).getByRole("alert")).toContainText("보낼 발주를 확인하지 못했어요");
    await expect(summary(page)).toHaveCount(0);
  });
}

test("찾는 상품이 없으면 요약은 그대로 두고 까닭과 검색어 지우기를 보인다", async ({ page }) => {
  const scene = await dispatchApi(page); await page.goto(path);
  const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await input.fill("한라봉"); await input.press("Enter");
  await expect(list(page).getByRole("heading", { level: 3 })).toHaveText(["저절로 나갈 발주"]);
  await input.fill("수박"); await input.press("Enter");
  await expect(list(page).getByRole("status")).toContainText("“수박”에 맞는 상품이 보낼 발주에 없어요");
  await expect(list(page)).toContainText("할 일이 없는 상품은 상품 메뉴에 있어요");
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await list(page).getByRole("button", { name: "검색어 지우기", exact: true }).click();
  await expect(list(page).getByRole("link")).toHaveCount(9);
  await expect(input).toHaveValue(""); await expect(input).toBeFocused();
  // 확인하지 못한 동안에도 걸린 검색어를 말하고 지울 수 있다.
  await input.fill("수박"); await input.press("Enter");
  Object.assign(scene, nothingRead, { check: "failed" }); await page.reload();
  await input.fill("수박"); await input.press("Enter");
  await expect(list(page).getByRole("alert")).toContainText("보낼 발주를 확인하지 못했어요");
  await expect(list(page)).toContainText("확인한 할 일에는 “수박”에 맞는 상품이 없어요");
});

test("휴대폰에서 검색어를 지우면 목록 안의 검색 칸으로 초점이 간다", async ({ page }) => {
  await page.setViewportSize(phone); await dispatchApi(page); await page.goto(path);
  const input = list(page).getByRole("searchbox", { name: "상품명 검색", exact: true });
  await input.fill("수박"); await input.press("Enter");
  await list(page).getByRole("button", { name: "검색어 지우기", exact: true }).click();
  await expect(input).toBeFocused(); await expect(input).toHaveValue("");
  await expect(list(page).getByRole("link")).toHaveCount(9);
});

for (const [name, patch] of [["요약은 읽고 상품 목록만 일부일 때", { check: "complete", listCoverage: "partial" }], ["확인 상태가 없는 옛 응답일 때", { counts: unknownCounts }]] as const) {
  test(`${name} 검색어가 없든 있든 상품 목록을 다 확인하지 못했다고 적는다`, async ({ page }) => {
    await dispatchApi(page, patch); await page.goto(path);
    const input = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
    for (const [query, links] of [["", 9], ["한라봉", 1], ["수박", 0]] as const) {
      if (query) { await input.fill(query); await input.press("Enter"); }
      await expect(list(page).getByRole("link")).toHaveCount(links);
      await expect(list(page)).toContainText(partialText);
      await expect(list(page).getByRole("button", { name: /다시 확인하기$/ })).toBeVisible();
    }
    await expect(list(page)).toContainText("확인한 할 일에는 “수박”에 맞는 상품이 없어요");
  });
}

test("할 일 목록의 발주서 줄을 누르면 칸은 그대로 두고 그 발주서를 편 요약이 열린다", async ({ page }) => {
  await dispatchApi(page);
  const known = (value: number) => ({ value, state: "known", asOf: counts.asOf, stale: false });
  await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") !== "rows" ? route.fallback() : route.fulfill({ json: { view: "rows", snapshot: new URL(route.request().url()).searchParams.get("homeSnapshot"), asOf: counts.asOf, filter: "all", coverage: "complete", total: known(2),
    groupCounts: { pending_dispatch: known(2) }, dispatchFold: { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null }, hasMore: false, nextCursor: null,
    items: [overdue, file].map(dispatch => ({ id: `task-${dispatch.id}`, kind: "dispatch", group: "pending_dispatch", displayName: dispatch.supplierName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, dispatch })) } }));
  for (const viewport of [{ width: 1440, height: 900 }, phone]) {
    await page.setViewportSize(viewport); await page.goto("/");
    const tasks = page.getByRole("region", { name: "할 일 표시줄" });
    await tasks.getByRole("link", { name: /통영예시수산/ }).click();
    await expect(summary(page).getByRole("button", { name: /^통영예시수산/ })).toHaveAttribute("aria-expanded", "true");
    await expect(summary(page).getByRole("button", { name: /^여수예시수산/ })).toHaveAttribute("aria-expanded", "false");
    await expect(tasks.locator("[aria-current]")).toHaveText(/통영예시수산/);
    await expect(page.getByRole("button", { name: "전체 할 일로 상품 거르기", pressed: true })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
  }
});

const overflow = (page: Page) => page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".work-surface, .work-list, .work-area, .dispatch-summary, .dispatch-index, .dispatch-skeleton > div, .dispatch-index-skeleton > div, .product-dispatch")].filter(el => el.scrollWidth > el.clientWidth).map(el => `${el.className} ${el.scrollWidth}`));
for (const width of [1440, 1024, 768, 390, 360, 320]) test(`${width}에서 긴 이름을 펴도 가로로 넘치지 않는다`, async ({ page }) => {
  const supplierName = "아주긴공급처이름이한줄에다들어가지않는농업회사법인".repeat(2);
  const rows = allRows.map(item => ({ ...item, supplierName, includedOrderCount: 12345, productPreview: item.productPreview && { ...item.productPreview, products: item.productPreview.products.map(product => ({ ...product, name: `${product.name} ${supplierName}` })) } }));
  await page.setViewportSize({ width, height: 844 }); const scene = await dispatchApi(page, { rows, check: "checking", counts: unknownCounts }); await page.goto(path);
  await expect(list(page).locator(".dispatch-index-skeleton")).toBeVisible();
  expect(await overflow(page)).toEqual([]);
  scene.counts = counts; await page.reload();
  await summary(page).getByRole("button", { name: /^오늘 보낸 발주.*펼치기/ }).click();
  await summary(page).locator(".dispatch-today button").first().click();
  for (const product of ["", `&product=${fixtureProductId(6)}`]) {
    if (product) await page.goto(path + product);
    await expect(product ? detail(page) : summary(page)).toBeVisible();
    expect(await overflow(page)).toEqual([]);
  }
});

test("요약 띠·상품 목록·발주 요약은 같은 응답에서 같은 상태를 보인다", async ({ page }) => {
  const scene = await dispatchApi(page), skeletons = ".dispatch-skeleton, .dispatch-index-skeleton", title = summary(page).getByRole("heading", { level: 2 });
  const band = page.locator(".metric-grid").getByRole("region", { name: "보낼 발주", exact: true }).locator(".metric-quantity");
  const show = async (patch: Partial<typeof scene>) => { Object.assign(scene, { check: undefined, home: undefined, counts: unknownCounts, rows: allRows, products: dispatchProducts }, patch); await page.goto(path); };
  for (const check of ["checking", "failed", "complete", undefined] as const) {
    await show({ check, counts });
    await expect(band).toHaveText("3장"); await expect(title).toHaveText("보낼 발주 3장"); await expect(list(page).getByRole("link")).toHaveCount(9);
  }
  // 확인 중과, 확인 상태가 없는 옛 응답에서 읽은 줄이 없을 때.
  for (const patch of [{ ...nothingRead, check: "checking" as const }, nothingRead]) {
    await show(patch);
    await expect(band).toHaveText("확인 중"); await expect(page.locator(skeletons)).toHaveCount(2); await expect(title).toHaveCount(0);
    await expect(page.locator(".work-surface")).not.toContainText(/없어요|못했어요/);
  }
  for (const patch of [{ ...nothingRead, check: "failed" as const }, { ...nothingRead, check: "complete" as const }, { home: "fail" as const }]) {
    await show(patch);
    await expect(band).toHaveText("확인 못 함"); await expect(list(page).getByRole("alert")).toContainText("보낼 발주를 확인하지 못했어요");
    await expect(summary(page)).toHaveCount(0); await expect(page.locator(skeletons)).toHaveCount(0);
    await expect(page.locator(".work-surface")).not.toContainText("확인 중");
  }
  // 일부만 읽었으면 띠는 그대로 확인 못 함이나 확인 중이고, 읽은 줄은 가리지 않는다(R389).
  for (const [check, text] of [["failed", "확인 못 함"], ["complete", "확인 못 함"], ["checking", "확인 중"]] as const) {
    await show({ check });
    await expect(band).toHaveText(text); await expect(title).toHaveText(`보낼 발주 ${text}`); await expect(list(page).getByRole("link")).toHaveCount(9);
  }
  // 옛 응답에서 읽은 줄이 있으면 띠는 확인 중이고 읽은 줄을 가리지 않는다.
  await show({});
  await expect(band).toHaveText("확인 중"); await expect(title).toHaveText("보낼 발주 확인 중"); await expect(list(page).getByRole("link")).toHaveCount(9);
  for (const place of [list(page), summary(page)]) { await expect(place.locator(".dispatch-partial")).toContainText(partialText); await expect(place.getByRole("button", { name: /다시 확인하기$/ })).toBeVisible(); }
});

for (const viewport of [{ width: 1440, height: 900 }, phone]) test(`한 번 읽은 뒤 홈 요약을 읽지 못해도 발주 요약이 남고 다시 확인하면 회복한다(${viewport.width})`, async ({ page }) => {
  await page.setViewportSize(viewport);
  const scene = await dispatchApi(page), title = summary(page).getByRole("heading", { level: 2 });
  const expire = async () => {
    await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }), { times: 1 });
    await leaveAndReturn(page);
    await expect(page.locator(".metric-unknown")).toHaveText(["확인 못 함", "확인 못 함", "확인 못 함", "확인 못 함"]);
  };
  await page.goto(path); await expect(title).toHaveText("보낼 발주 3장");
  await expect(list(page).getByRole("link")).toHaveCount(9);
  scene.home = "fail"; await expire();
  await expect(title).toHaveText("보낼 발주 3장");
  await expect(summary(page).getByRole("alert")).toHaveText("14:20에 확인한 내용이에요");
  await expect(list(page).getByRole("link")).toHaveCount(9);
  await expect(page.getByRole("region", { name: "판매처 상태" })).toHaveCount(0);
  scene.home = undefined; scene.snapshot = "next-snapshot"; scene.counts = unknownCounts;
  await summary(page).getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(title).toHaveText("보낼 발주 확인 중");
  // 일부만 읽은 내용을 다시 읽지 못했으면 확인하는 중이라고 하지 않는다.
  scene.home = "fail"; await expire();
  await expect(summary(page).getByRole("alert")).toContainText("에 확인한 내용이에요");
  await expect(title).toHaveText("보낼 발주 확인 못 함");
  await expect(summary(page)).not.toContainText("보낼 발주 확인 중");
});

const unchecked = "발주가 나갔는지도 지금은 알 수 없어요. 두 번 나가지 않게 다시 확인한 뒤 보내 주세요";
const cell = (page: Page) => page.getByRole("button", { name: "보낼 발주로 상품 거르기", exact: true });
/** 다른 칸을 다녀온다. 칸은 주소가 바뀐 뒤에 바뀌므로 바뀐 것을 보고 돌아온다. */
const leaveAndReturn = async (page: Page) => {
  const other = page.getByRole("button", { name: "남은 할 일로 상품 거르기", exact: true });
  for (const target of [other, cell(page)]) { await target.click(); await expect(target).toHaveAttribute("aria-pressed", "true"); }
};
for (const viewport of [{ width: 1440, height: 900 }, phone]) {
  test(`보낼 발주를 확인하는 중이면 목록과 요약에 빈 줄만 보인다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { ...nothingRead, check: "checking" }); await page.goto("/"); await cell(page).click();
    await expect(list(page).locator(".dispatch-index-skeleton > div")).toHaveCount(8);
    await expect(summary(page)).toHaveText("발주 요약");
    await expect(summary(page).locator(".dispatch-skeleton > div")).toHaveCount(3);
    await expect(list(page).getByRole("link")).toHaveCount(0);
    await expect(page.locator(".work-surface")).not.toContainText(/0장|모두 보냈|발주가 없어요|확인하지 못했/);
    // 할 일은 확인 중이어도 보낼 발주를 먼저 확인했으면 그대로 보인다.
    Object.assign(scene, { counts, rows: allRows, products: dispatchProducts }); await page.reload();
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
    await expect(list(page).getByRole("link")).toHaveCount(9);
  });

  test(`보낼 발주를 확인하지 못했으면 요약을 숨기고 다시 확인하면 회복한다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { ...nothingRead, check: "failed" }); await page.goto("/"); await cell(page).click();
    const alert = list(page).getByRole("alert");
    for (const check of ["failed", "complete"] as const) {
      scene.check = check; if (check === "complete") await page.reload();
      await expect(alert.getByRole("heading", { level: 2 })).toHaveText("보낼 발주를 확인하지 못했어요");
      await expect(alert.locator("p")).toHaveText(unchecked);
      await expect(summary(page)).toHaveCount(0);
      await expect(page.locator(".work-surface")).not.toContainText(/0장(?!수)|모두 보냈|발주가 없어요/); // "취소·반품 0" 뒤에 "장수 사과"가 이어진다.
      // PC의 오른쪽에는 이번에 읽은 판매처 상태와 판매 현황이 온다(R385).
      await expect(page.locator(".home-status")).toHaveCount(viewport.width >= 960 ? 1 : 0);
      await expect(list(page).getByRole("link")).toHaveCount(0);
    }
    Object.assign(scene, { counts, rows: allRows, products: dispatchProducts, snapshot: "next-snapshot" });
    await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(alert).toHaveCount(0);
  });

  test(`한 번 읽은 뒤에는 확인 중이거나 확인하지 못해도 보던 목록과 요약을 둔다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, { check: "complete" }); await page.goto(path);
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
    // 기준이 만료되면 홈을 다시 읽는다. 그 길로 확인 못 함을 만든다.
    Object.assign(scene, nothingRead, { check: "failed", snapshot: "next-snapshot" });
    await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }), { times: 1 });
    await leaveAndReturn(page);
    await expect(summary(page).getByRole("alert")).toHaveText("14:20에 확인한 내용이에요");
    await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(list(page).getByRole("alert")).toHaveCount(0);
    scene.home = "wait"; await summary(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(summary(page).locator(".dispatch-time")).toHaveText("오늘 14:20");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(page.locator(".dispatch-skeleton, .dispatch-index-skeleton")).toHaveCount(0);
  });
}

test("인터넷이 끊긴 것을 알면 그 까닭을 제목에 적고, 확인 상태가 없는 옛 응답은 예전처럼 보인다", async ({ page, context }) => {
  const scene = await dispatchApi(page, { home: "offline" }); await page.goto(path);
  const heading = list(page).getByRole("heading", { level: 2 });
  await expect(heading).toHaveText("보낼 발주를 확인하지 못했어요");
  await expect(page.getByRole("region", { name: "판매처 상태" })).toBeVisible();
  await context.setOffline(true);
  await expect(heading).toHaveText("인터넷에 연결되지 않아 보낼 발주를 확인하지 못했어요");
  await context.setOffline(false);
  await expect(heading).toHaveText("보낼 발주를 확인하지 못했어요");
  scene.home = undefined; scene.counts = unknownCounts;
  await list(page).getByRole("button", { name: /다시 확인하기$/ }).click();
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 확인 중");
  await expect(list(page).getByRole("link")).toHaveCount(9);
});

test("서버가 기다리라고 한 동안에는 다시 확인하지 못하게 한다", async ({ page }) => {
  await dispatchApi(page);
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 2 } }));
  await page.goto(path);
  await expect(list(page).locator(".dispatch-unchecked").getByRole("button")).toBeDisabled();
  await expect(list(page).locator(".dispatch-unchecked").getByRole("button")).toHaveText("다시 확인하기");
  await expect(list(page).locator(".dispatch-unchecked").getByRole("button")).toBeEnabled();
});

/** 홈 기준이 만료돼 홈부터 다시 읽게 한다. */
const expireHome = async (page: Page) => {
  await page.route("**/v1/home/dispatches?*", route => route.fulfill({ status: 410, json: problem("CURSOR_EXPIRED", 410) }), { times: 1 });
  await leaveAndReturn(page);
};
for (const viewport of [{ width: 1440, height: 900 }, phone]) {
  test(`다시 읽은 답이 확인 중이어도 새로 읽은 발주가 있으면 예전 내용 대신 보인다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, allSent), title = summary(page).getByRole("heading", { level: 2 }); await page.goto(path);
    await expect(title).toHaveText("보낼 발주를 모두 보냈어요");
    await expect(list(page).getByRole("link")).toHaveCount(4);
    Object.assign(scene, { check: "checking", counts: unknownCounts, snapshot: "next-snapshot", rows: [{ ...today, includedOrderCount: 7 }], products: [dispatchProducts[2]!] });
    await expireHome(page);
    await expect(title).toHaveText("보낼 발주 확인 중");
    await expect(summary(page).getByRole("button", { name: "나주예시농원 주문 7건" })).toBeVisible();
    await expect(list(page).getByRole("link")).toHaveText([/나주 신고배 선물세트/]);
    for (const place of [list(page), summary(page)]) await expect(place.locator(".dispatch-partial")).toHaveText(checkingText);
    await expect(page.locator(".work-surface")).not.toContainText("모두 보냈어요");
  });

  test(`다시 읽은 답이 확인 중이고 새로 읽은 발주가 없으면 예전 내용의 시각과 다시 확인하기를 보인다(${viewport.width})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const scene = await dispatchApi(page, allSent), title = summary(page).getByRole("heading", { level: 2 }); await page.goto(path);
    await expect(title).toHaveText("보낼 발주를 모두 보냈어요");
    await expect(list(page).getByRole("link")).toHaveCount(4);
    Object.assign(scene, nothingRead, { check: "checking", snapshot: "next-snapshot" });
    await expireHome(page);
    await expect(summary(page).getByRole("alert")).toHaveText("14:20에 확인한 내용이에요");
    await expect(summary(page).locator(".dispatch-time")).toHaveCount(0);
    await expect(list(page).getByRole("link")).toHaveCount(4);
    await expect(list(page)).not.toContainText("보낼 발주가 없어요");
    Object.assign(scene, { check: "complete", counts, rows: allRows, products: dispatchProducts, snapshot: "last-snapshot" });
    await summary(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect(title).toHaveText("보낼 발주 3장");
    await expect(list(page).getByRole("link")).toHaveCount(9);
    await expect(summary(page).getByRole("alert")).toHaveCount(0);
  });
}

for (const [name, check] of [["확인 중", "checking"], ["확인 못 함", "failed"], ["옛 응답", undefined]] as const) test(`${name}일 때 상품 목록을 읽지 못하면 빈 줄 대신 오류와 다시 시도할 버튼을 보인다`, async ({ page }) => {
  const scene = await dispatchApi(page, { check, counts: unknownCounts, list: "fail" }); await page.goto(path);
  await expect(summary(page).locator(".dispatch-sheet")).toHaveCount(7);
  await expect(list(page).getByRole("alert")).toContainText("상품 목록");
  await expect(list(page).locator(".dispatch-index-skeleton")).toHaveCount(0);
  scene.list = undefined; await list(page).getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(list(page).getByRole("link")).toHaveCount(9);
  await expect(list(page).getByRole("alert")).toHaveCount(0);
});

/** 할 일 목록에서 통영 발주서를 누르고, 발주는 쪽마다 정한 줄과 다음 cursor로 답한다. 받은 cursor를 돌려준다. */
const openFromTasks = async (page: Page, pages: Record<string, { items: typeof allRows; next: string | null }>, patch: Parameters<typeof dispatchApi>[1] = {}) => {
  const scene = await dispatchApi(page, patch), asked: string[] = [], known = (value: number) => ({ value, state: "known", asOf: counts.asOf, stale: false });
  await page.route("**/v1/home/dispatches?*", route => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor") ?? "first", { items, next } = pages[cursor]!; asked.push(cursor);
    return route.fulfill({ json: { items, nextCursor: next, hasMore: next !== null, asOf: counts.asOf, snapshot: scene.snapshot, coverage: scene.counts.state === "known" ? "complete" : "partial", pendingDispatch: scene.counts } });
  });
  await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") !== "rows" ? route.fallback() : route.fulfill({ json: { view: "rows", snapshot: scene.snapshot, asOf: counts.asOf, filter: "all", coverage: "complete", total: known(1),
    groupCounts: { pending_dispatch: known(1) }, dispatchFold: { foldedBatchCount: 0, overdueBatchCount: 0, earliestScheduledAt: null, sameScheduledAt: null, hasUrgent: null }, hasMore: false, nextCursor: null,
    items: [{ id: `task-${file.id}`, kind: "dispatch", group: "pending_dispatch", displayName: file.supplierName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null, dispatch: file }] } }));
  await page.goto("/"); await page.getByRole("region", { name: "할 일 표시줄" }).getByRole("link", { name: /통영예시수산/ }).click();
  return asked;
};
const chosenSheet = (page: Page) => summary(page).getByRole("button", { name: /^통영예시수산/ });
test("고른 발주서가 첫 쪽에 없으면 새 줄이 없는 쪽을 지나서도 나올 때까지만 이어 읽는다", async ({ page }) => {
  const asked = await openFromTasks(page, { first: { items: [overdue], next: "a" }, a: { items: [], next: "b" }, b: { items: [overdue], next: "c" }, c: { items: [file], next: "d" }, d: { items: [today], next: null } });
  await expect(chosenSheet(page)).toHaveAttribute("aria-expanded", "true");
  await page.waitForTimeout(500);
  expect(asked).toEqual(["first", "a", "b", "c"]);
});
test("첫 쪽에 줄이 없어도 다음 쪽이 있으면 이어 읽고 없다고 말하지 않는다", async ({ page }) => {
  const asked = await openFromTasks(page, { first: { items: [], next: "a" }, a: { items: [file], next: null } }, { check: "failed", counts: unknownCounts });
  await expect(chosenSheet(page)).toHaveAttribute("aria-expanded", "true");
  expect(asked).toEqual(["first", "a"]);
});
for (const [name, loop] of [["같은 cursor가", { a: { items: [], next: "a" } }], ["cursor 둘이 번갈아", { a: { items: [], next: "b" }, b: { items: [], next: "a" } }]] as const) test(`고른 발주서를 찾는 동안 ${name} 되풀이되면 멈춘다`, async ({ page }) => {
  const pages = { first: { items: [overdue], next: "a" }, ...loop } as unknown as Parameters<typeof openFromTasks>[1];
  const asked = await openFromTasks(page, pages);
  await expect(summary(page).getByRole("button", { name: /^여수예시수산/ })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(asked).toEqual(["first", ...Object.keys(loop)]);
});

for (const [name, status, code] of [["로그인", 401, "UNAUTHENTICATED"], ["권한", 403, "SCOPE_FORBIDDEN"]] as const) for (const target of ["home/summary", "home/dispatches?*"]) test(`읽은 뒤 ${name}을 잃으면 예전 발주 요약을 보이지 않는다(${target})`, async ({ page }) => {
  await dispatchApi(page); await page.goto(path);
  await expect(summary(page).getByRole("heading", { level: 2 })).toHaveText("보낼 발주 3장");
  await page.route(`**/v1/${target}`, route => route.fulfill({ status, json: problem(code, status) }));
  if (target === "home/summary") await expireHome(page); else await leaveAndReturn(page);
  await expect(page.locator(".work-surface").getByRole("alert").first()).toBeVisible();
  await expect(page.locator(".dispatch-sheet, .dispatch-sent, .dispatch-title")).toHaveCount(0);
  await expect(page.locator(".work-surface")).not.toContainText("에 확인한 내용이에요");
});
