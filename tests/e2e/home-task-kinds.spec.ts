import { fixtureProductId } from "./fixtures.ts";
import { expect, test, type Page } from "@playwright/test";
import { detailProduct, kst, others, shipping } from "./task-detail-data.ts";
import { batch, cancelBeforeOrder, cancelSelfShip, cancelSelfShipKept, cancelStopped, cancelUnanswered, cancelUndelivered, cancelUndeliveredLate, claimDelay, claimMessage, claimNeverRead, exchangeChecked, formatChanged, kindApi, missingSupplier, neverRead, noResponse, noResponseSeven, orderDelay, productDelay, returnChecked, sheetBlank, soldOutTask, trackingInput } from "./task-kind-data.ts";

const home = `/?product=${fixtureProductId(1)}`;
const detail = (page: Page) => page.getByRole("region", { name: "선택한 상품", exact: true });
const rows = (page: Page) => detail(page).locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent]));
const reason = (page: Page) => detail(page).locator(".task-reason");
const head = (page: Page) => detail(page).locator(".home-selection p");
const buttons = (page: Page) => detail(page).locator("button, .primary-action, .task-links a");
const top = (name: string, option: string) => [["처리할 일", `${name} · 1건`], ["판매 옵션", option], ["판매채널", "토스쇼핑"]];
const named = (task: { products: { productName: string }[] }) => detailProduct({ name: task.products[0]!.productName, thumbnailUrl: null });

const kinds = [
  { task: soldOutTask, icon: "sales", reason: "공급처가 품절이라고 답했어요", rows: [...top("품절", "가정용 / 2kg"), ["주문번호", "TS-100238"], ["공급처", "성주예시농원 · 오늘 13:20에 답함"], ["발송 기한", "오늘 17:00"]] },
  { task: cancelStopped, icon: "sales", reason: "공급처가 출고를 멈췄어요. 판매처에서 취소를 승인할 수 있어요", rows: [...top("취소 차단", "특상 / 3kg"), ["주문번호", "TS-100243"], ["공급처 답", "해남예시농산 · 오늘 13:05에 출고 중지"], ["취소 처리 기한", "오늘 17:30"]] },
  { task: cancelSelfShip, icon: "sales", reason: "출고하지 마세요 · 보냈는지 알려 주세요", rows: [...top("취소 차단", "부사 사과 / 5kg"), ["주문번호", "TS-100247"], ["취소 처리 기한", "오늘 17:30"]] },
  { task: cancelBeforeOrder, icon: "sales", reason: "아직 발주하지 않았어요. 판매처에서 취소를 승인할 수 있어요", rows: [...top("취소 차단", "특상 / 3kg"), ["주문번호", "TS-100244"], ["취소 처리 기한", "오늘 17:30"]] },
  { task: cancelSelfShipKept, icon: "sales", reason: "아직 보내지 않은 주문이에요. 판매처에서 취소를 승인할 수 있어요", rows: [...top("취소 차단", "부사 사과 / 5kg"), ["주문번호", "TS-100247"], ["취소 처리 기한", "오늘 17:30"]] },
  { task: cancelUnanswered, icon: "sales", reason: "공급처가 출고를 멈췄는지 아직 답하지 않았어요. 공급처에 직접 확인해 주세요", rows: [...top("취소 차단", "특상 / 3kg"), ["주문번호", "TS-100243"], ["공급처", "해남예시농산"], ["연락처", "확인 못 함"], ["취소 처리 기한", "오늘 17:30"]] },
  { task: returnChecked, icon: "sales", reason: "공급처가 반품 상품을 확인했어요. 판매처에서 처리해 주세요", rows: [...top("반품 확인", "곶감 / 1kg"), ["주문번호", "TS-100219"], ["반품 까닭", "상품이 상했어요"], ["확인 결과", "이상 있음 · 사진 2장 · 오늘 11:40"], ["처리 기한", "12월 26일(토) 18:00"]] },
  { task: exchangeChecked, icon: "sales", reason: "공급처가 교환 상품을 확인했어요. 판매처에서 처리해 주세요", rows: [...top("교환 확인", "곶감 / 1kg"), ["주문번호", "TS-100219"], ["교환 까닭", "상품이 상했어요"], ["확인 결과", "정상 · 사진 없음 · 오늘 11:40"], ["처리 기한", "12월 26일(토) 18:00"]] },
  { task: missingSupplier, icon: "products", reason: "공급처가 없어 발주할 수 없어요", rows: [...top("공급처 없음", "깐마늘 / 1kg"), ["비어 있는 것", "공급처 · 발주 시각"], ["최근 30일 판매", "1,248,000원"]] },
  { task: trackingInput, icon: "sales", reason: "직접 보내는 주문이에요. 보낸 뒤 송장을 넣어 주세요", rows: [...top("송장 입력", "부사 사과 / 5kg"), ["주문번호", "TS-100251"], ["발송 기한", "12월 26일(토)"]] },
  { task: sheetBlank, icon: "sales", reason: "공급처 발주서에 꼭 필요한 칸이 비어 있어요", rows: [...top("발주서 빈칸", "신고배 / 7.5kg"), ["주문번호", "TS-100256"], ["공급처", "나주예시농원"], ["발주 시각", "오늘 16:00"]] },
];
for (const kind of kinds) test(`${kind.task.id}: 까닭과 정보 줄이 확정 순서와 같고 서버가 없는 버튼과 칸이 없다`, async ({ page }) => {
  await kindApi(page, { tasks: [kind.task, others], product: named(kind.task), claim: { reason: "상품이 상했어요" } });
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(kind.task.products[0]!.productName);
  await expect(head(page)).toHaveText("선택한 상품 / 상품 상세");
  await expect(reason(page)).toHaveText(kind.reason);
  await expect(reason(page).locator(`.menu-icon-${kind.icon}`)).toHaveCount(1);
  expect(await reason(page).getAttribute("data-urgent")).toBe(kind.task.urgent ? "true" : null);
  await expect.poll(() => rows(page)).toEqual(kind.rows);
  await expect(buttons(page)).toHaveCount(0);
  await expect(detail(page).locator("input, select")).toHaveCount(0);
});

test("공급처가 답한 까닭마다 그 말로 적고, 까닭을 모르면 서버의 까닭을 보인다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] }), answer = soldOutTask.detail!.supplierAnswer!;
  const long = "이번 주 비가 많이 와서 수확을 못 했습니다. 다음 주 수요일부터 다시 보낼 수 있을 것 같은데 확실하지 않아서 그때 다시 연락드릴게요. ".repeat(4).trim();
  for (const [patch, text] of [[{ reasonCode: "discontinued" }, "공급처가 판매 종료라고 답했어요"], [{ reasonCode: "undeliverable_area" }, "공급처가 배송할 수 없는 지역이라고 답했어요"],
    [{ reasonCode: "custom", reasonText: "다음 주에 다시 들어와요" }, "공급처가 “다음 주에 다시 들어와요”라고 답했어요"], [{ reasonCode: "custom", reasonText: long }, `공급처가 “${long}”라고 답했어요`], [{ reasonCode: null }, soldOutTask.reason], [{ reasonCode: "새 까닭" }, soldOutTask.reason]] as const) {
    live.tasks = [{ ...soldOutTask, detail: { ...soldOutTask.detail, supplierAnswer: { ...answer, ...patch } } }];
    await page.goto(home);
    await expect(reason(page)).toHaveText(text);
    // 길어도 줄이지 않는다.
    expect(await reason(page).locator("*").evaluateAll(items => items.filter(item => item.scrollHeight > item.clientHeight + 1 && getComputedStyle(item).overflow !== "visible").length)).toBe(0);
  }
});

test("취소 차단은 취소 처리 기한을 모르면 발송 기한을, 둘 다 모르면 줄을 두지 않는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  const shippingDue = { kind: "shipping", when: { precision: "date", date: "2026-12-26", at: null } };
  for (const [task, last] of [[cancelUnanswered, ["취소 처리 기한", "오늘 17:30"]], [{ ...cancelUnanswered, deadline: shippingDue }, ["발송 기한", "12월 26일(토)"]], [{ ...cancelUnanswered, deadline: null }, ["연락처", "확인 못 함"]],
    [{ ...cancelStopped, deadline: shippingDue }, ["발송 기한", "12월 26일(토)"]]] as const) {
    live.tasks = [task];
    await page.goto(home);
    await expect.poll(async () => (await rows(page)).at(-1)).toEqual(last);
  }
});

test("취소의 상태나 공급처의 답을 모르면 글을 고르지 않고 서버의 까닭을 보인다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] }), detailOf = cancelUnanswered.detail!;
  // 답을 기다리는 중(출고확인중)은 서버가 할 일을 주지 않는 때다. 그래도 오면 기한이 지났다고 말하지 않는다.
  for (const patch of [{ claimState: "출고확인중" }, { claimState: null }, { supplierAnswer: null }]) {
    live.tasks = [{ ...cancelUnanswered, detail: { ...detailOf, ...patch } }];
    await page.goto(home);
    await expect(reason(page)).toHaveText(cancelUnanswered.reason);
    expect((await rows(page)).map(([name]) => name)).not.toContain("연락처");
  }
});

test("미가입 공급처에 전하지 않은 채 기한이 지나도 전하기 전과 같은 글이고, 읽지 못한 문구를 없다고 하지 않는다", async ({ page }) => {
  // 옛 서버가 문구와 클레임 판을 주지 않아 두 동작을 확인할 수 없다.
  await kindApi(page, { tasks: [cancelUndeliveredLate], product: named(cancelUndeliveredLate), message: null });
  await page.goto(home);
  await expect(reason(page)).toHaveText("공급처에 출고 중지를 요청해 주세요");
  await expect(detail(page).getByRole("region", { name: "보낼 문구" }).locator("p")).toHaveText("확인 못 함");
  await expect(detail(page).getByRole("button", { name: "전달함" })).toBeDisabled();
});

test("미가입 공급처에 전할 취소는 문구를 그대로 보이고, 읽지 못한 연락처와 문구를 없다고 하지 않는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [cancelUndelivered], product: named(cancelUndelivered), message: claimMessage });
  await page.goto(home);
  await expect(reason(page)).toHaveText("공급처에 출고 중지를 요청해 주세요");
  const expected = [...top("취소 차단", "건멸치 / 1kg"), ["주문번호", "TS-100249"], ["공급처", "통영예시수산"], ["연락처", "확인 못 함"], ["취소 처리 기한", "오늘 17:30"]];
  await expect.poll(() => rows(page)).toEqual(expected);
  await expect(detail(page).getByRole("region", { name: "보낼 문구" }).locator("p")).toHaveText(claimMessage.message);
  expect(live.requests).toContain("/v1/claims/claim-1/manual-message");
  live.message = null;
  await page.goto(home);
  await expect(detail(page).getByRole("region", { name: "보낼 문구" }).locator("p")).toHaveText("확인 못 함");
  expect(await rows(page)).toEqual(expected);
  await expect(detail(page).getByRole("button", { name: "전달함" })).toBeDisabled();
});

test("모르는 값은 그 줄만 모른다고 하고, 모르는 처리 기한과 없는 주문번호는 줄을 숨긴다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  const unknown = "확인 못 함";
  const after = async (task: object) => { live.tasks = [task]; await page.goto(home); await expect(detail(page).locator(".task-rows > div").first()).toBeVisible(); await expect.poll(async () => (await rows(page)).flat()).not.toContain("확인 중"); return (await rows(page)).slice(3); };
  expect(await after({ ...soldOutTask, deadline: null, detail: { orderNumber: null, supplier: null, supplierAnswer: null } })).toEqual([["공급처", unknown]]);
  expect(await after({ ...cancelStopped, deadline: null })).toEqual([["주문번호", "TS-100243"], ["공급처 답", "해남예시농산 · 오늘 13:05에 출고 중지"]]);
  expect(await after({ ...returnChecked, deadline: null, detail: { ...returnChecked.detail, inspection: { state: "checked", result: "정상", photoCount: null, checkedAt: null } } }))
    .toEqual([["주문번호", "TS-100219"], ["반품 까닭", unknown], ["확인 결과", "정상 · 사진 확인 못 함"]]);
  expect(await after({ ...missingSupplier, detail: { missingFields: null } })).toEqual([["비어 있는 것", unknown], ["최근 30일 판매", "1,248,000원"]]);
  expect(await after({ ...sheetBlank, detail: { ...sheetBlank.detail, nextDispatch: { state: "none", at: null, asOf: kst(24, "14:20") } } })).toEqual([["주문번호", "TS-100256"], ["공급처", "나주예시농원"], ["발주 시각", "예정 없음"]]);
  expect(await after({ ...noResponse })).toEqual([["답을 기다린 시각", unknown], ["연락처", unknown]]);
});

test("송장 입력은 기한을 모르면 그 자리에 주문한 날을, 교환 재발송이면 교환 처리 기한을 둔다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  for (const [patch, row] of [[{ deadline: null }, ["주문한 날", "12월 23일(수)"]], [{ deadline: null, orderedAt: kst(24, "00:10") }, ["주문한 날", "오늘"]], [{ deadline: null, orderedAt: null }, ["주문한 날", "확인 못 함"]],
    [{ deadline: { kind: "exchange_claim", when: { precision: "datetime", date: "2026-12-24", at: kst(24, "17:30") } } }, ["교환 처리 기한", "오늘 17:30"]]] as const) {
    live.tasks = [{ ...trackingInput, ...patch }];
    await page.goto(home);
    await expect.poll(async () => (await rows(page)).at(-1)).toEqual(row);
  }
});

test("직접 출고 송장 입력은 교환이 다르게 끝났을 때만 경고한다(T277-370)", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  const original = "직접 보내는 주문이에요. 보낸 뒤 송장을 넣어 주세요";
  const warning = "판매처에서 교환이 끝난 것으로 보여요. 아직 안 보냈으면 보내지 마세요. 이미 보냈으면 송장을 넣어 주세요";
  for (const [patch, message] of [
    [{ exchangeEndedDifferently: true }, warning],
    [{ exchangeEndedDifferently: false }, original], // 판매처가 교환 승인으로 돌아옴
    [{}, original], // 옛 서버
    [{ exchangeEndedDifferently: "true" }, original],
  ] as const) {
    live.tasks = [{ ...trackingInput, detail: { ...trackingInput.detail, ...patch } }];
    await page.goto(home);
    await expect(reason(page)).toHaveText(message);
    await expect(detail(page).getByText("TS-100251", { exact: true })).toBeVisible();
    await expect(detail(page).locator(".task-rows dt").filter({ hasText: /^(공급처|연락처)$/ })).toHaveCount(0);
  }
});

test("발송 마감은 기한의 종류를 알 때 그 시각을 까닭에 적고, 날짜만 알면 시각을 지어내지 않는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [] });
  const when = (kind: string, at: string | null, date = "2026-12-24") => ({ deadline: { kind, when: { precision: at ? "datetime" : "date", date, at } } });
  for (const [patch, text, icon] of [
    [when("shipping", kst(24, "15:00")), "오늘 15:00까지 발송을 확인해 주세요", "clock"], [when("shipping", null), "오늘까지 발송을 확인해 주세요", "sales"], [when("shipping", null, "2026-12-23"), "발송 기한이 지났어요. 발송을 확인해 주세요", "sales"],
    [when("dispatch_schedule", kst(24, "16:00")), "오늘 16:00 발주 전에 확인해 주세요", "clock"], [when("dispatch_schedule", kst(24, "14:00")), "발주 시각이 지났어요. 확인해 주세요", "sales"], [when("새 기한", kst(24, "15:00")), shipping.reason, "sales"], [{ deadline: null }, shipping.reason, "sales"]] as const) {
    live.tasks = [{ ...shipping, ...patch }];
    await page.goto(home);
    await expect(reason(page)).toHaveText(text);
    await expect(reason(page).locator(`.menu-icon-${icon}`)).toHaveCount(1);
  }
});

test("공급처 응답 없음은 걸린 상품을 다섯 줄까지 보이고 나머지는 키보드로도 펼치고 접는다", async ({ page }) => {
  await kindApi(page, { tasks: [noResponseSeven], product: named(noResponseSeven), batch });
  await page.goto(home);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("횡성 한우 국거리 300g 외 6개");
  await expect(head(page)).toHaveText("선택한 할 일 / 공급처 응답 없음");
  await expect(reason(page)).toHaveText("공급처가 발주를 아직 확인하지 않았어요");
  await expect.poll(() => rows(page)).toEqual([["처리할 일", "공급처 응답 없음 · 1건"], ["공급처", "강원예시식품"], ["보낸 시각", "오늘 09:00 · 주문 17건"], ["답을 기다린 시각", "오늘 11:00까지"], ["연락처", "확인 못 함"]]);
  const lines = detail(page).locator(".affected-products li"), toggle = detail(page).locator(".affected-products button");
  await expect(lines).toHaveCount(5);
  await expect(lines.first()).toHaveText("횡성 한우 국거리 300g한우 국거리 / 300g주문 5건");
  await expect(toggle).toHaveText("나머지 상품 2개 보기");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(lines).toHaveCount(7);
  await expect(lines.last()).toHaveText("양양 송이버섯 500g송이 / 500g주문 확인 못 함");
  await expect(toggle).toHaveText("접기");
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(lines).toHaveCount(5);
});

test("할 일이 여럿이면 종류마다 제 상세를 상자에 두고 제목은 상품 이름이며, 급한 순서로 키보드로 바꿔 펼친다", async ({ page }) => {
  await kindApi(page, { tasks: [noResponse, trackingInput, cancelStopped].map(task => ({ ...task, products: [{ ...task.products[0]!, productName: "영주 부사 사과 5kg" }] })), product: detailProduct({ name: "영주 부사 사과 5kg", thumbnailUrl: null }), batch });
  await page.goto(home);
  const folds = detail(page).locator(".task-fold button[aria-expanded]");
  await expect(folds).toHaveText(["취소 차단 · 1건오늘 17:30", "송장 입력 · 1건12월 26일(토)", "공급처 응답 없음 · 1건"]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("영주 부사 사과 5kg");
  await expect(head(page)).toHaveText("선택한 상품 / 상품 상세");
  await expect(reason(page)).toHaveText("공급처가 출고를 멈췄어요. 판매처에서 취소를 승인할 수 있어요");
  expect((await rows(page))[0]).toEqual(["판매 옵션", "특상 / 3kg"]);
  await folds.nth(2).focus();
  await page.keyboard.press("Enter");
  await expect(folds.nth(2)).toHaveAttribute("aria-expanded", "true");
  await expect(folds.nth(2)).toBeFocused();
  await expect(reason(page)).toHaveText("공급처가 발주를 아직 확인하지 않았어요");
  await expect(detail(page).locator(".affected-products li")).toHaveCount(1);
});

test("다시 확인하면 따로 읽는 값도 함께 다시 읽는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [returnChecked], claim: { reason: "상품이 상했어요" }, partialList: true });
  await page.goto(home);
  await expect.poll(async () => (await rows(page))[4]).toEqual(["반품 까닭", "상품이 상했어요"]);
  live.claim = { reason: "크기가 달라요" };
  live.asOf = kst(24, "14:25"); live.snapshot = "snapshot-again";
  await page.locator(".product-index").getByRole("button", { name: "다시 확인하기" }).click();
  await expect.poll(async () => (await rows(page))[4]).toEqual(["반품 까닭", "크기가 달라요"]);
});

const unrelated = (page: Page) => page.getByRole("region", { name: /^상품과 무관한 할 일/ }).filter({ has: page.locator("#home-tasks-title") });
const openUnrelated = (page: Page) => page.getByRole("button", { name: /^상품과 무관한 할 일/ }).click();
test("상품과 무관한 할 일을 누르면 상세 자리에 이름과 마지막으로 읽은 시각만 한 줄씩 보인다", async ({ page }) => {
  await kindApi(page, { tasks: [others], unrelated: [orderDelay, claimDelay] });
  await page.goto("/");
  await openUnrelated(page);
  await expect(unrelated(page).getByRole("heading")).toHaveText("상품과 무관한 할 일 2건");
  await expect(unrelated(page).locator("li")).toHaveText(["토스쇼핑 주문 수집 지연마지막으로 가져온 시각 오늘 12:40 · 그 뒤 주문은 아직 안 보일 수 있어요", "토스쇼핑 클레임 확인 지연마지막으로 확인한 시각 오늘 12:40 · 그 뒤 취소·반품은 아직 안 보일 수 있어요"]);
  // 서버와 갈 화면이 없는 버튼은 없다. 판매 현황과 판매처 상태로 채우지 않는다.
  await expect(unrelated(page).locator("li").getByRole("button")).toHaveCount(0);
  await expect(unrelated(page).getByRole("link")).toHaveCount(0);
  await expect(page.locator(".work-area")).not.toContainText("판매 현황");
});

test("상품과 무관한 할 일은 한 번도 읽지 못한 것과 마지막 시각을 모르는 것을 가르고, 모르는 종류는 서버의 까닭을 보인다", async ({ page }) => {
  const never = (task: typeof productDelay) => ({ ...task, id: `${task.id}-never`, detail: { lastCollectedAt: null } });
  const unread = { ...orderDelay, id: "unread", detail: undefined }, broken = { ...claimDelay, id: "broken", detail: { lastCollectedAt: "어제" } };
  await kindApi(page, { tasks: [others], unrelated: [productDelay, neverRead, claimNeverRead, never(productDelay), unread, broken, formatChanged] });
  await page.goto("/");
  await openUnrelated(page);
  await expect(unrelated(page).locator("li")).toHaveText(["토스쇼핑 상품 목록 확인 지연마지막으로 가져온 시각 오늘 12:40 · 그 뒤 바뀐 상품은 아직 안 보일 수 있어요",
    "주문 수집 지연아직 한 번도 가져오지 못했어요", "토스쇼핑 클레임 확인 지연아직 한 번도 확인하지 못했어요", "토스쇼핑 상품 목록 확인 지연아직 한 번도 가져오지 못했어요",
    // 필드가 없거나 읽을 수 없으면 모르는 것이라 이름만 둔다.
    "토스쇼핑 주문 수집 지연", "토스쇼핑 클레임 확인 지연", `${formatChanged.reason}토스쇼핑`]);
});

test("상품과 무관한 할 일을 다 확인하지 못했으면 읽은 줄은 보이고 건수를 적지 않으며 다시 확인하게 한다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [others], unrelated: [orderDelay], unrelatedCoverage: "partial" });
  await page.goto("/");
  await openUnrelated(page);
  await expect(unrelated(page).getByRole("heading")).toHaveText("상품과 무관한 할 일");
  await expect(unrelated(page).locator("li")).toHaveCount(1);
  await expect(unrelated(page).getByRole("status")).toHaveText("할 일을 다 확인하지 못했어요 다시 확인하기");
  live.unrelatedCoverage = "complete";
  await unrelated(page).getByRole("button", { name: "다시 확인하기" }).click();
  await expect(unrelated(page).getByRole("heading")).toHaveText("상품과 무관한 할 일 1건");
});

test("상품과 무관한 할 일을 읽지 못하면 비었다고 하지 않고 다시 시도하게 한다", async ({ page }) => {
  await kindApi(page, { tasks: [others], unrelated: [orderDelay] });
  await page.route("**/v1/home/tasks?*scope=unrelated*", route => route.fulfill({ status: 503, json: { type: "about:blank" } }));
  await page.goto("/");
  await openUnrelated(page);
  await expect(page.locator(".work-area")).toContainText("상품과 무관한 할 일");
  await expect(page.locator(".work-area").getByRole("button", { name: /다시/ }).first()).toBeVisible();
});

test("좁은 폭에서도 어느 상세든 가로로 넘치지 않는다", async ({ page }) => {
  const live = await kindApi(page, { tasks: [], claim: { reason: "상품이상했고포장도뜯어져있었어요띄어쓰기없이길게쓴까닭입니다상품이상했고포장도뜯어져있었어요" }, message: claimMessage, batch, unrelated: [orderDelay, claimDelay, productDelay, neverRead] });
  // 화면은 한 번만 열고 폭을 바꾸며 잰다. 셋 다 좁은 폭이라 같은 구성이다.
  const each = async (check: (width: number) => Promise<void>) => { for (const width of [390, 360, 320]) { await page.setViewportSize({ width, height: 780 }); await check(width); } };
  await page.setViewportSize({ width: 390, height: 780 });
  for (const task of [{ ...soldOutTask, detail: { ...soldOutTask.detail, supplierAnswer: { ...soldOutTask.detail!.supplierAnswer!, reasonCode: "custom" as const, reasonText: "띄어쓰기없이길게쓴까닭입니다이번주는비가많이와서수확을못했습니다".repeat(4) } } }, cancelStopped, cancelUnanswered, cancelUndelivered, returnChecked, missingSupplier, sheetBlank, noResponseSeven]) {
    live.tasks = [task];
    await page.goto(home);
    await expect(reason(page)).toBeVisible();
    await expect.poll(async () => (await rows(page)).flat()).not.toContain("확인 중");
    await each(async width => expect(await page.evaluate(() => { const area = document.querySelector(".work-area")!; return [innerWidth, document.documentElement.scrollWidth - innerWidth, area.scrollWidth - area.clientWidth]; }), `${task.id} ${width}`).toEqual([width, 0, 0]));
  }
  await page.goto("/");
  await openUnrelated(page);
  await expect(unrelated(page)).toBeVisible();
  await each(async width => expect(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth - innerWidth]), `무관 ${width}`).toEqual([width, 0]));
});
