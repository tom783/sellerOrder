import { taskIdentity } from "../../apps/web/app/_shell/home/task-rows.ts";
import { expect, test, type Page } from "@playwright/test";
import { claim, detailApi, detailProduct, inventory, kst, longName, lowStock, mandarin, nameMissing, others, returned, shipping, soldOut, summary, task, tracking, trackingSent } from "./task-detail-data.ts";
import { fixtureProductId, problem } from "./fixtures.ts";
import { kindApi, returnChecked } from "./task-kind-data.ts";

const home = `/?product=${fixtureProductId(1)}`;
const detail = (page: Page) => page.getByRole("region", { name: "선택한 상품", exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
/** 정보 줄을 [이름표, 값]으로 읽는다. */
const rows = (page: Page) => detail(page).locator(".task-rows > div").evaluateAll(items => items.map(item => [item.querySelector("dt")!.textContent, item.querySelector("dd")!.textContent]));
const reason = (page: Page) => detail(page).locator(".task-reason");
const firstProduct = "abcdefab-cdef-4abc-8def-abcdefabcdef", secondProduct = "abcdefab-cdef-4abc-8def-abcdefabcdee";
const forProduct = (value: typeof shipping, productId = firstProduct) => ({ ...value, products: [{ ...value.products[0]!, productId }] });
const productHome = (productId = firstProduct) => `/?product=${productId}&row=shipping_deadline`;
const color = (page: Page, name: string) => page.evaluate(token => { const probe = document.body.appendChild(document.createElement("i")); probe.style.color = `var(${token})`; const value = getComputedStyle(probe).color; probe.remove(); return value; }, name);
const recheckList = (page: Page) => page.locator(".product-index").getByRole("button", { name: "다시 확인하기" }).click();
const again = (page: Page) => detail(page).getByRole("button", { name: /다시 확인하기$/ });
const evidenceTasks = (url: string) => {
  const { pathname, searchParams: query } = new URL(url);
  return pathname === "/v1/home/tasks" && query.get("scope") === "all" && query.has("taskSelection") && !query.has("view");
};
const evidenceLoading = (page: Page) => detail(page).getByText("할 일을 확인하고 있어요", { exact: true });
const disappeared = (page: Page) => page.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true });

test("상품의 일을 모두 접은 뒤 마지막 일까지 끝나면 목록에 알리고 상세를 옮긴다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping, claim], partialList: true });
  await page.goto(home);
  await detail(page).locator(".task-fold button[aria-expanded=true]").click();
  await expect(detail(page).locator(".task-fold button[aria-expanded=true]")).toHaveCount(0);
  live.tasks = [];
  live.snapshot = "all-done";
  live.asOf = "2026-12-24T05:30:00Z";
  await recheckList(page);
  await expect(disappeared(page)).toBeVisible();
  await expect(page).toHaveURL(url => !url.searchParams.has("product"));
  await expect(title(page)).toHaveText("부여 방울토마토");
});

test("다른 상품으로 옮기는 동안 끝난 일은 돌아와도 보던 일로 알리지 않는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping, claim], partialList: true });
  await page.goto(home);
  await expect(detail(page).locator(".task-fold button[aria-expanded=true]")).toBeVisible();
  await page.locator(".task-row").filter({ hasText: "성주 참외" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("product") === fixtureProductId(9));
  await expect(title(page)).toHaveText("부여 방울토마토");
  live.tasks = [claim];
  live.snapshot = "ended-while-away";
  live.asOf = "2026-12-24T05:30:00Z";
  await recheckList(page);
  await page.locator(".task-row").first().click();
  await expect(page).toHaveURL(url => url.searchParams.get("product") === fixtureProductId(1));
  await expect(reason(page)).toHaveText(claim.reason);
  await page.waitForLoadState("networkidle");
  await expect(disappeared(page)).toHaveCount(0);
});

test("다른 상품에 있는 일을 가리킨 주소를 다시 읽는 동안 안내를 하나만 보인다", async ({ page }) => {
  const elsewhere = forProduct(claim, fixtureProductId(2));
  const live = await detailApi(page, { tasks: [shipping, elsewhere], partialList: true });
  await page.goto(`${home}&taskDetail=${encodeURIComponent(taskIdentity(elsewhere))}`);
  const incomplete = detail(page).getByText("할 일을 다 확인하지 못했어요", { exact: true });
  await expect(incomplete).toBeVisible();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*productId=*", async route => { await held; await route.fallback(); });
  live.snapshot = "retry-address";
  try {
    await again(page).click();
    await expect(evidenceLoading(page)).toBeVisible();
    await expect(incomplete).toHaveCount(0);
    await expect(again(page)).toHaveCount(0);
  } finally { release(); }
});

test("발송 마감은 사진·까닭·정보 줄을 확정 순서로 보이고 서버가 없는 버튼은 두지 않는다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping, others] });
  await page.goto(home);
  await expect(title(page)).toHaveText(mandarin);
  await expect(detail(page).locator(".home-selection p")).toHaveText("선택한 상품 / 상품 상세");
  await expect(reason(page)).toHaveText(shipping.reason);
  await expect.poll(() => rows(page)).toEqual([["처리할 일", "발송 마감 임박 · 1건"], ["판매 옵션", "로얄과 / 3kg"], ["판매채널", "토스쇼핑"], ["최근 30일 판매", "1,248,000원"]]);
  await expect(detail(page).getByRole("button")).toHaveCount(0);
  await expect(detail(page).locator(".product-photo-detail")).toHaveCSS("width", "88px");
  await page.setViewportSize({ width: 959, height: 900 });
  await expect(detail(page).locator(".product-photo-detail")).toHaveCSS("width", "72px");
});

test("까닭 글의 색은 종류가 아니라 먼저 확인할 일에 드는지로 정한다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping] });
  for (const [tasks, token] of [[[shipping], "--color-status-urgent-fg"], [[{ ...shipping, urgent: false, state: "열림" }], "--color-status-caution-fg"], [[lowStock], "--color-status-caution-fg"], [[claim], "--color-status-urgent-fg"]] as const) {
    live.tasks = [...tasks];
    await page.goto(home);
    await expect(reason(page)).toHaveCSS("color", await color(page, token));
  }
});

test("제 상세가 있는 종류는 발송 마감 묶음에 있어도 제 까닭과 처리할 일을 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [] });
  // 급해도 종류를 알면 그 이름이고, 모르는 동안에는 묶음 이름이다(R433).
  for (const [task, name] of [[nameMissing, "품목명 없음"], [tracking, "발송 마감 임박"], [trackingSent, "발송 마감 임박"], [{ ...claim, group: "shipping_deadline" }, "발송 마감 임박"]] as const) {
    live.tasks = [task];
    await page.goto(home);
    await expect(reason(page)).toHaveText(task.reason);
    await expect.poll(() => rows(page)).toEqual([["처리할 일", `${name} · 1건`], ["다음 발주", "오늘 16:00"]]);
  }
});

test("지금 계약으로는 기한의 종류를 알 수 없어 기한이 있어도 발송 기한이라고 말하지 않는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [] });
  for (const [processingAction, dueAt] of [["mapping", kst(24, "15:00")], ["batch_confirmation", kst(26, "18:00")], ["template_input", kst(24, "13:00")]] as const) {
    live.tasks = [{ ...shipping, processingAction, dueAt, reason: `${processingAction}의 까닭` }];
    await page.goto(home);
    await expect(reason(page)).toHaveText(`${processingAction}의 까닭`);
    await expect(detail(page)).not.toContainText("발송을 확인해 주세요");
    expect((await rows(page)).map(([label]) => label)).toEqual(["처리할 일", "판매 옵션", "판매채널", "최근 30일 판매"]);
  }
});

test("한 줄에 모인 일의 기한이 같으면 배지 표의 순서로 품절을 송장보다 먼저 펼친다", async ({ page }) => {
  // 묶음이 다르면 줄도 달라 목록이 고른 줄의 일이 먼저다(home-task-list의 "목록이 고른 줄과 펼친 상세").
  await detailApi(page, { tasks: [tracking, { ...soldOut, group: tracking.group }] });
  await page.goto(home);
  const folds = detail(page).locator(".task-fold button");
  await expect(folds).toHaveText(["발송 마감 임박 · 1건오늘 15:00", "발송 마감 임박 · 1건오늘 15:00"]);
  await expect(folds.first()).toHaveAttribute("aria-expanded", "true"); await expect(reason(page)).toHaveText(soldOut.reason);
});

test("안전재고 부족은 재고 줄만 보이고 옵션이 둘 이상이면 판매 옵션을 맨 앞에 둔다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [lowStock] });
  await page.goto(home);
  await expect(reason(page)).toHaveText("재고가 안전재고보다 적어요");
  await expect(reason(page).locator(".menu-icon-inventory")).toHaveCount(1);
  const stock = [["지금 재고", "6개"], ["안전재고", "10개"], ["추천 발주", "24개"], ["추천 근거", "목표 30개 − 지금 재고 6개"], ["최근 30일 판매", "1,248,000원"]];
  await expect.poll(() => rows(page)).toEqual(stock);
  await expect(detail(page).locator(".product-photo")).toHaveCount(0);
  live.product = detailProduct({ optionCount: 2 });
  live.inventory = { ...inventory, recommendation: { ...inventory.recommendation, quantity: 10, pendingInbound: 14 } };
  live.tasks = [{ ...lowStock, recommendedOrderQuantity: 10 }];
  await page.goto(home);
  await expect.poll(() => rows(page)).toEqual([["판매 옵션", "로얄과 / 3kg"], stock[0], stock[1], ["추천 발주", "10개"], ["추천 근거", "목표 30개 − 지금 재고 6개 · 발주 진행 중(14개)"], stock[4]]);
});

test("모르는 값은 그 줄만 모른다고 하고 0이나 지난 값으로 채우지 않는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [{ ...lowStock, recommendedOrderQuantity: null }], inventory: null });
  await page.goto(home);
  await expect.poll(() => rows(page)).toEqual([["지금 재고", "확인 못 함"], ["안전재고", "확인 못 함"], ["추천 발주", "아직 알 수 없어요"], ["추천 근거", "확인 못 함"], ["최근 30일 판매", "1,248,000원"]]);
  live.tasks = [{ ...shipping, products: [{ ...shipping.products[0]!, optionName: null }] }];
  live.product = null;
  await page.goto(home);
  await expect.poll(() => rows(page)).toEqual([["처리할 일", "발송 마감 임박 · 1건"], ["판매 옵션", "확인 못 함"], ["판매채널", "확인 못 함"], ["최근 30일 판매", "확인 못 함"]]);
  await expect(title(page)).toHaveText(mandarin);
  live.product = detailProduct({ salesChannels: [] }, null);
  await page.goto(home);
  await expect.poll(async () => (await rows(page)).slice(2)).toEqual([["판매채널", "확인 못 함"], ["최근 30일 판매", "확인 못 함"]]);
});

test("펼친 상세의 최근 30일 판매만 읽고 실패한 표시를 다시 확인한다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping, { ...claim, state: "해결됨" }] });
  const queries: string[] = [];
  let answer!: () => void;
  const pending = new Promise<void>(resolve => { answer = resolve; });
  await page.route(`**/v1/products/${fixtureProductId(1)}*`, async route => {
    queries.push(new URL(route.request().url()).search);
    if (queries.length === 1) {
      await pending;
      return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    }
    return route.fulfill({ json: detailProduct({}, 1248000) });
  });
  await page.goto(`${home}&taskDetail=${encodeURIComponent(taskIdentity(claim))}&from=2026-12-20T15%3A00%3A00Z&to=2026-12-24T15%3A00%3A00Z`);
  await expect(detail(page).getByText("이미 해소됐어요", { exact: true })).toBeVisible();
  expect(queries).toEqual([]);
  const folded = detail(page).getByRole("button", { name: /^발송 마감 임박 · 1건/ });
  try {
    await folded.click();
    await expect.poll(async () => (await rows(page)).at(-1)).toEqual(["최근 30일 판매", "확인 중"]);
  } finally { answer(); }
  await expect.poll(async () => (await rows(page)).at(-1)).toEqual(["최근 30일 판매", "확인 못 함"]);
  await detail(page).getByRole("button", { name: "최근 30일 판매 다시 확인하기" }).click();
  await expect.poll(async () => (await rows(page)).at(-1)).toEqual(["최근 30일 판매", "1,248,000원"]);
  expect(queries).toEqual(["", ""]);
});

test("할 일이 여럿이면 급한 하나만 펼치고 키보드로도 한 건씩 펼치고 접는다", async ({ page }) => {
  await detailApi(page, { tasks: [returned, claim, shipping] });
  await page.goto(home);
  const folds = detail(page).locator(".task-fold button");
  await expect(folds).toHaveText(["발송 마감 임박 · 1건오늘 15:00", "품절 · 취소·반품 · 1건오늘 17:30", "품절 · 취소·반품 · 1건12월 26일(토) 18:00"]);
  const expanded = () => folds.evaluateAll(items => items.map(item => item.getAttribute("aria-expanded")));
  expect(await expanded()).toEqual(["true", "false", "false"]);
  // 처리할 일은 상자의 이름 줄이 말하고, 까닭 글은 상자 안에만 있다.
  expect((await rows(page)).map(([label]) => label)).toEqual(["판매 옵션", "판매채널", "최근 30일 판매"]);
  await expect(detail(page).locator(".task-fold-body .task-reason")).toHaveText(shipping.reason);
  await expect(reason(page)).toHaveCount(1);
  await folds.nth(0).focus();
  await page.keyboard.press("Tab");
  await expect(folds.nth(1)).toBeFocused();
  expect(await folds.nth(1).evaluate(element => getComputedStyle(element).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  expect(await expanded()).toEqual(["false", "true", "false"]);
  await expect(folds.nth(1)).toBeFocused();
  await expect(reason(page)).toHaveText("취소 요청을 확인해 주세요");
  await expect(page.locator(`[id="${await folds.nth(1).getAttribute("aria-controls")}"]`)).toBeVisible();
  await page.keyboard.press("Space");
  expect(await expanded()).toEqual(["false", "false", "false"]);
  await expect(reason(page)).toHaveCount(0);
});

test("펼쳐 둔 할 일은 다시 읽어도 그대로이고 처리되어 없어지면 가장 급한 하나를 펼친다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping, claim, returned], partialList: true });
  await page.goto(home);
  const open = detail(page).locator('.task-fold button[aria-expanded="true"]');
  await detail(page).getByRole("button", { name: /12월 26일/ }).click();
  await recheckList(page);
  await expect(open).toContainText("12월 26일(토) 18:00");
  live.tasks = [shipping, claim];
  await recheckList(page);
  await expect(open).toContainText("오늘 15:00");
});

test("아직 만들지 않은 종류는 이름·까닭·다음 발주와 지금 있는 바로가기를 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [claim] });
  await page.goto(home);
  await expect(title(page)).toHaveText(mandarin);
  await expect(reason(page)).toHaveText("취소 요청을 확인해 주세요");
  await expect.poll(() => rows(page)).toEqual([["처리할 일", "품절 · 취소·반품 · 1건"], ["다음 발주", "오늘 16:00"]]);
  await expect(detail(page).getByRole("link", { name: "이 상품의 주문", exact: true })).toHaveAttribute("href", /\/sales\/orders\?.*product/);
  await expect(detail(page).getByRole("link", { name: "이 상품의 예외", exact: true })).toBeVisible();
  await expect(detail(page).getByRole("link", { name: "상품별 발주 설정", exact: true })).toBeVisible();
  for (const [nextDispatch, text] of [[{ state: "unknown" as const, at: null, asOf: kst(24, "14:20") }, "확인 못 함"], [{ state: "none" as const, at: null, asOf: kst(24, "14:20") }, "예정 없음"], [undefined, "확인 못 함"]] as const) {
    live.product = { ...detailProduct(), nextDispatch };
    await page.goto(home);
    await expect.poll(async () => (await rows(page))[1]).toEqual(["다음 발주", text]);
  }
});

test("서버가 이 화면이 모르는 종류를 보내도 상세가 깨지지 않는다", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(String(error)));
  await detailApi(page, { tasks: [{ ...shipping, taskKind: "brand_new_kind", reason: "직접 출고할 주문의 송장을 넣어 주세요" }, { ...claim, group: "brand_new_group" }] });
  await page.goto(home);
  await expect(detail(page).locator(".task-fold button")).toHaveText(["발송 마감 임박 · 1건오늘 15:00", "그 밖에 확인할 일 · 1건오늘 17:30"]);
  await expect(reason(page)).toHaveText("직접 출고할 주문의 송장을 넣어 주세요");
  await expect(detail(page).getByRole("navigation", { name: "이 상품 바로가기" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("발송 기한을 넘기는 발주는 발송 마감 묶음에 있어도 발송 마감 상세로 열지 않는다", async ({ page }) => {
  await detailApi(page, { tasks: [{ ...shipping, category: "발주·상품", target: { kind: "batch", id: "batch-1", salesSourceId: null, listingIdentity: null }, reason: "발송 기한을 넘기는 주문이 있어요",
    dispatchAttention: { taskKind: "dispatch_after_due", scheduledAt: kst(25, "16:00"), urgentReason: "shipping_deadline", earliestDeadline: { precision: "date", date: "2026-12-24", at: null }, lateOrderCount: 2, canWait: true, urgentAgainAt: null } }] });
  await page.goto(home);
  await expect(reason(page)).toHaveText("발송 기한을 넘기는 주문이 있어요");
  expect((await rows(page)).map(([label]) => label)).toEqual(["처리할 일", "다음 발주"]);
});

test("새로 읽지 못하면 내용은 남기고 확인한 시각과 다시 확인하기를 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping], partialList: true });
  await page.goto(home);
  await expect(reason(page)).toHaveText(shipping.reason);
  const before = await rows(page);
  live.failed = true;
  await recheckList(page);
  await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("14:20에 확인한 내용이에요");
  expect(await rows(page)).toEqual(before);
  await expect(detail(page).getByRole("button")).toHaveText(["다시 확인하기"]);
  // 다시 확인해도 못 읽으면 초점은 버튼에 남는다.
  await again(page).focus(); await page.keyboard.press("Enter");
  await expect(again(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(again(page)).toBeFocused();
  // 다시 확인되면 새 내용과 확인 시각으로 돌아오고 초점은 제목에 있다.
  await page.clock.setFixedTime(kst(24, "14:25"));
  live.failed = false; live.asOf = "2026-12-24T05:25:00Z"; live.tasks = [{ ...shipping, reason: "다시 확인한 까닭" }];
  await page.keyboard.press("Enter");
  await expect(reason(page)).toHaveText("다시 확인한 까닭");
  await expect(again(page)).toHaveCount(0);
  await expect(title(page)).toBeFocused();
});

test("홈 요약까지 읽지 못해도 열어 둔 상세는 남고 다른 상품을 고르면 예전 내용을 보이지 않는다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping], partialList: true });
  await page.goto(home);
  await expect(reason(page)).toBeVisible();
  await page.route("**/v1/home/summary", route => route.fulfill({ status: 503, json: { type: "about:blank", title: "UNAVAILABLE", code: "UNAVAILABLE", status: 503, retryable: true, traceId: "synthetic" } }));
  await recheckList(page);
  await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("14:20에 확인한 내용이에요");
  await expect(reason(page)).toHaveText(shipping.reason);
  await page.evaluate(href => history.pushState(null, "", href), `/?product=${fixtureProductId(2)}`);
  await expect(title(page)).toHaveText("청송 부사 사과");
  await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
  await expect(reason(page)).toHaveCount(0);
  await expect(detail(page)).not.toContainText("확인한 내용이에요");
});

test("한 번도 할 일을 읽지 못하면 값을 지어내지 않고 알리며 상품 정보는 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping], failed: true });
  await page.goto(home);
  await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
  await expect(title(page)).toHaveText(mandarin);
  await expect(detail(page).getByRole("link", { name: "이 상품의 주문", exact: true })).toBeVisible();
  await expect(detail(page)).not.toContainText("확인한 내용이에요");
  // 실패한 동안 읽어 둔 상품 값도 다시 확인할 때 함께 새로 읽는다.
  live.failed = false; live.product = detailProduct({}, 990000);
  await again(page).click();
  await expect(reason(page)).toHaveText(shipping.reason);
  await expect.poll(async () => (await rows(page)).at(-1)).toEqual(["최근 30일 판매", "990,000원"]);
});

test("좁은 폭에서 상품 상세의 제목은 위의 머리와 버튼에 붙지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const live = await detailApi(page, { tasks: [] });
  // 확인 중 화면에도 제목은 먼저 보인다. 상품 상세가 온 뒤에, 목록이 바뀌어 밀려도 어긋나지 않게 두 자리를 한 번에 잰다.
  const gap = async (above: string) => {
    await expect(detail(page).locator(above)).toBeVisible();
    await expect(detail(page).locator(".product-heading > div")).toBeVisible();
    return detail(page).evaluate((region, above) => region.querySelector(".product-heading > div")!.getBoundingClientRect().top - region.querySelector(above)!.getBoundingClientRect().bottom, above);
  };
  await page.goto(home);
  await expect(title(page)).toHaveText(mandarin);
  expect(await gap(".home-selection")).toBeGreaterThanOrEqual(12);
  live.failed = true;
  await page.goto(home);
  await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
  await expect(title(page)).toHaveText(mandarin);
  expect(await gap(".task-recheck")).toBeGreaterThanOrEqual(24);
});

test("일부 할 일을 못 읽었으면 할 일이 없다고 하지 않고, 다 읽었고 없으면 상품 상세를 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [], coverage: "partial" });
  await page.goto(home);
  await expect(detail(page)).toContainText("할 일을 다 확인하지 못했어요");
  await expect(detail(page).getByRole("heading", { name: "판매 금액" })).toBeVisible();
  live.coverage = "complete"; live.tasks = [others];
  await page.goto(home);
  await expect(detail(page).getByRole("heading", { name: "판매 금액" })).toBeVisible();
  await expect(detail(page).locator(".task-recheck")).toHaveCount(0);
});

test("고른 상품의 할 일 101건을 같은 기준으로 끝까지 읽고 상품을 바꾸면 새 상품만 읽는다", async ({ page }) => {
  const tasks = Array.from({ length: 101 }, (_, index) => forProduct({ ...shipping, id: `task-${index}`, target: { ...shipping.target, id: `order-${index}` } }));
  const live = await detailApi(page, { tasks: [...tasks, forProduct(claim, secondProduct)], scoped: true });
  await page.goto(productHome(firstProduct.toUpperCase()));
  await expect(detail(page).locator(".task-fold button")).toHaveCount(101);
  await expect(detail(page).locator(".task-recheck")).toHaveCount(0);
  expect(live.productQueries.map(query => [query.get("productId"), query.get("homeSnapshot"), query.get("limit"), query.get("cursor")])).toEqual([
    [firstProduct, live.snapshot, "100", null], [firstProduct, live.snapshot, "100", "100"],
  ]);
  await page.evaluate(href => history.pushState(null, "", href), productHome(secondProduct));
  await expect(detail(page).getByText(claim.reason)).toBeVisible();
  expect(live.productQueries.map(query => query.get("productId"))).toEqual([firstProduct, firstProduct, secondProduct]);
  expect(live.requests).toEqual([]);
});

test("상품을 빠르게 바꾸면 늦게 온 앞 상품의 할 일과 모르는 종류를 반영하지 않는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [forProduct(claim, secondProduct)], scoped: true });
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/v1/home/tasks?*productId=${firstProduct}*`, async route => {
    await held;
    const item = { ...forProduct(shipping), taskKind: "brand_new_kind" };
    await route.fulfill({ json: { snapshot: live.snapshot, asOf: live.asOf, productId: firstProduct, items: [item],
      filter: "all", scope: "all", coverage: "complete", hasMore: false, nextCursor: null, total: { value: 1, state: "known", asOf: live.asOf, stale: false } } }).catch(() => {});
  });
  const request = page.waitForRequest(request => new URL(request.url()).searchParams.get("productId") === firstProduct);
  await page.goto(productHome());
  await request;
  await page.evaluate(href => history.pushState(null, "", href), productHome(secondProduct));
  await expect(reason(page)).toHaveText(claim.reason);
  release();
  await page.waitForLoadState("networkidle");
  await expect(reason(page)).toHaveText(claim.reason);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
  expect(live.requests).toEqual([]);
});

test("상세를 연 채 다른 상품에 돌아온 할 일은 같은 기준의 대상 확인으로 알림을 지운다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [forProduct(shipping), forProduct(claim)], scoped: true, partialList: true });
  await page.goto(productHome());
  await expect(reason(page)).toHaveText(shipping.reason);
  expect(live.requests).toEqual([]);
  live.snapshot = "removed-home"; live.tasks = [forProduct(claim)];
  await recheckList(page);
  await expect(disappeared(page)).toBeVisible();
  await expect(reason(page)).toHaveText(claim.reason);
  expect(live.requests).toEqual([]);
  expect(live.selectionQueries).toHaveLength(1);
  live.tasks = [forProduct(claim), forProduct({ ...shipping, id: "returned-elsewhere" }, secondProduct)];
  live.snapshot = "equal-as-of";
  const equal = page.waitForResponse(response => evidenceTasks(response.url()) && new URL(response.url()).searchParams.get("homeSnapshot") === "equal-as-of");
  await recheckList(page);
  expect((await equal).ok()).toBe(true);
  await page.waitForLoadState("networkidle");
  await expect(disappeared(page)).toBeVisible();
  live.snapshot = "returned-home"; live.asOf = "2026-12-24T05:21:00Z";
  await recheckList(page);
  await expect(disappeared(page)).toHaveCount(0);
  await expect(reason(page)).toHaveText(claim.reason);
  expect(live.requests).toEqual([]);
  expect(live.selectionQueries.map(query => query.get("homeSnapshot"))).toEqual(["removed-home", "equal-as-of", "returned-home"]);
});

test("이미 끝난 할 일 링크에서 전체 확인을 기다릴 때는 읽는 중이라고만 알린다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping] });
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*", async route => {
    if (evidenceTasks(route.request().url())) await held;
    return route.fallback();
  });
  const requested = page.waitForRequest(request => evidenceTasks(request.url()));
  try {
    await page.goto(`${home}&taskDetail=${encodeURIComponent(taskIdentity(claim))}`);
    expect(new URL((await requested).url()).searchParams.get("homeSnapshot")).toBe(live.snapshot);
    expect(live.productQueries).toHaveLength(1);
    await expect(evidenceLoading(page)).toBeVisible();
    await expect(detail(page)).not.toContainText("할 일을 다 확인하지 못했어요");
    await expect(again(page)).toHaveCount(0);
  } finally { release(); }
  await expect(disappeared(page)).toBeVisible();
});

for (const failed of [false, true]) {
  test(`마지막 할 일이 고른 상품에서 빠지고 전체 확인이 ${failed ? "실패하면 다시 확인을 안내한다" : "다른 상품에서 일을 찾으면 없어졌다고 하지 않는다"}`, async ({ page }) => {
    if (failed) await page.setViewportSize({ width: 390, height: 844 });
    const live = await detailApi(page, { tasks: [shipping], partialList: true });
    await page.goto(home);
    await expect(reason(page)).toHaveText(shipping.reason);
    expect(live.requests).toEqual([]);
    let release = () => {};
    let failWhole = failed;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/v1/home/tasks?*", async route => {
      if (!evidenceTasks(route.request().url())) return route.fallback();
      await held;
      if (failWhole) return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
      return route.fallback();
    });
    live.snapshot = "last-task-home";
    live.tasks = failed ? [] : [forProduct(shipping, fixtureProductId(2))];
    const requested = page.waitForRequest(request => evidenceTasks(request.url()));
    const overview = detail(page).getByRole("heading", { name: "판매 금액" });
    try {
      await recheckList(page);
      expect(new URL((await requested).url()).searchParams.get("homeSnapshot")).toBe(live.snapshot);
      await expect(evidenceLoading(page)).toBeVisible();
      await expect(overview).toHaveCount(0);
      await expect(again(page)).toHaveCount(0);
    } finally { release(); }
    if (failed) {
      await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
      await expect(again(page)).toBeEnabled();
    } else {
      await expect(overview).toBeVisible();
    }
    await expect(evidenceLoading(page)).toHaveCount(0);
    await expect(disappeared(page)).toHaveCount(0);
    expect(new URL(page.url()).searchParams.get("product")).toBe(fixtureProductId(1));
    if (failed) {
      failWhole = false;
      live.snapshot = "last-task-retried-home";
      const retried = page.waitForRequest(request => evidenceTasks(request.url()));
      await again(page).click();
      expect(new URL((await retried).url()).searchParams.get("homeSnapshot")).toBe(live.snapshot);
      await expect(disappeared(page)).toBeVisible();
      await expect(page.locator(".task-results")).toBeFocused();
    }
  });
}

test("상품과 상품의 할 일이 모두 404이면 상세에 안내가 한 번만 나온다", async ({ page }) => {
  await detailApi(page, { tasks: [] });
  const missing = { status: 404, json: problem("NOT_FOUND", 404) };
  await page.route(`**/v1/home/tasks?*productId=${fixtureProductId(1)}*`, route => route.fulfill(missing));
  await page.route(`**/v1/products/${fixtureProductId(1)}`, route => route.fulfill(missing));
  await page.goto(home);
  await expect(detail(page).getByRole("alert")).toHaveText(/상품 상세/);
  await expect(detail(page)).not.toContainText("할 일을 확인하지 못했어요");
  await expect(again(page)).toHaveCount(0);
});

test("상품 조회의 기준이 거부되면 홈부터 한 번만 재시작하고 다시 확인하기도 새 홈 기준을 읽는다", async ({ page }) => {
  const tasks = Array.from({ length: 101 }, (_, index) => forProduct({ ...shipping, id: `task-${index}`, target: { ...shipping.target, id: `order-${index}` } }));
  const live = await detailApi(page, { tasks, scoped: true });
  const queries: (string | null)[][] = [];
  let summaries = 0;
  await page.route("**/v1/home/summary", route => {
    expect(new URL(route.request().url()).searchParams.has("homeSnapshot")).toBe(false);
    live.snapshot = `home-${++summaries}`;
    return route.fulfill({ json: { ...summary, snapshot: live.snapshot } });
  });
  await page.route("**/v1/home/tasks?*productId=*", route => {
    const query = new URL(route.request().url()).searchParams, snapshot = query.get("homeSnapshot"), cursor = query.get("cursor");
    queries.push([snapshot, cursor]);
    if (snapshot === "home-1" && cursor === null || snapshot === "home-3") return route.fallback();
    const status = snapshot === "home-1" ? 410 : 400;
    return route.fulfill({ status, json: problem(status === 410 ? "CURSOR_EXPIRED" : "INVALID_CURSOR", status, true) });
  });
  await page.goto(productHome());
  await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
  expect(queries).toEqual([["home-1", null], ["home-1", "100"], ["home-2", null]]);
  await again(page).click();
  await expect(detail(page).locator(".task-fold button")).toHaveCount(101);
  expect(queries.slice(3)).toEqual([["home-3", null], ["home-3", "100"]]);
  expect(live.requests).toEqual([]);
  expect(summaries).toBe(3);
});

/** 날이 바뀔 때까지 켜 둔 화면. 1분마다 도는 시계까지 함께 넘긴다. */
test("날이 바뀐 뒤에는 확인한 날짜까지 적는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping], partialList: true });
  await page.clock.install({ time: new Date("2026-12-24T05:20:00Z") });
  await page.goto(home);
  await expect(reason(page)).toHaveText(shipping.reason);
  live.failed = true;
  await recheckList(page);
  await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("14:20에 확인한 내용이에요");
  await page.clock.fastForward("02:00:00");
  await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("14:20에 확인한 내용이에요");
  await page.clock.fastForward("16:40:00");
  await expect(detail(page).getByRole("status").filter({ hasText: /./ })).toHaveText("12월 24일(목) 14:20에 확인한 내용이에요");
});

const quantities = (page: Page) => page.locator(".metric-quantity");
const menu = (page: Page, name: string) => page.getByRole("navigation", { name: "주 메뉴", exact: true }).getByRole("link", { name: new RegExp(`^${name}`) });
const newer = { ...tracking, taskKind: "brand_new_kind", reason: "직접 출고할 주문의 송장을 넣어 주세요" };
test("상세가 모르는 종류를 읽으면 띠와 메뉴도 확인 못 함이 되고 다음 확인에 없으면 풀린다", async ({ page }) => {
  // 모르는 종류는 둘째 쪽에 있고, 목록의 묶음은 모두 아는 것이라 목록은 알아채지 못한다.
  const live = await detailApi(page, { tasks: [claim, newer], pageSize: 1 });
  await page.goto(home);
  await expect(detail(page).locator(".task-fold button")).toHaveCount(2);
  await expect(quantities(page)).toHaveText(["확인 못 함", "확인 못 함", "63장", "확인 못 함"]);
  await menu(page, "상품").click();
  await expect(menu(page, "홈")).toHaveText("홈 먼저 확인할 일 확인 못 함");
  live.snapshot = "home-next"; live.tasks = [claim];
  await menu(page, "홈").click();
  await page.locator(".task-row").first().click();
  await expect(reason(page)).toHaveText(claim.reason);
  await expect(page.locator(".metric-value")).toHaveText(["255", "127", "63", "128"]);
});

test("옛 서버의 전체 조회를 다 읽지 못하면 모르는 종류가 없다고 알리지 않는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [newer], coverage: "partial", scoped: false });
  // 목록이 옛 꼴이라 할 일의 종류를 아무도 알리지 않는 때.
  await page.route("**/v1/home/tasks?*", route => new URL(route.request().url()).searchParams.get("view") === "rows"
    ? route.fulfill({ status: 400, json: { type: "about:blank", title: "BAD_REQUEST", code: "BAD_REQUEST", status: 400, retryable: false, traceId: "synthetic" } }) : route.fallback());
  await page.goto(home);
  await expect(reason(page)).toHaveText(newer.reason);
  await expect(quantities(page).first()).toHaveText("확인 못 함");
  live.snapshot = "home-next"; live.tasks = [claim];
  await again(page).click();
  await expect(reason(page)).toHaveText(claim.reason);
  await expect(quantities(page).first()).toHaveText("확인 못 함");
  live.snapshot = "home-last"; live.coverage = "complete";
  await again(page).click();
  await expect(again(page)).toHaveCount(0);
  await expect(page.locator(".metric-value").first()).toHaveText("255");
});

test("중복 처리 ID가 이어지면 상품 조회를 멈추고 해당 확인을 실패로 표시한다", async ({ page }) => {
  let reads = 0;
  await detailApi(page, { tasks: [claim] });
  await page.route("**/v1/home/tasks?*productId=*", route => {
    reads += 1;
    return route.fulfill({ json: { items: [forProduct(claim)], productId: firstProduct, nextCursor: `next-${reads}`, hasMore: true, asOf: summary.asOf, snapshot: summary.snapshot, filter: "all", scope: "all", category: null, coverage: "complete", total: { value: 2, state: "known", asOf: summary.asOf, stale: false } } });
  });
  await page.goto(productHome());
  await expect(detail(page)).toContainText("할 일을 확인하지 못했어요");
  await expect(reason(page)).toHaveCount(0);
  expect(reads).toBe(2);
});

test("다시 확인한 뒤 재고가 늦게 오면 옛 재고 대신 확인 중이라고 적는다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [lowStock], partialList: true });
  await page.goto(home);
  await expect.poll(async () => (await rows(page))[0]).toEqual(["지금 재고", "6개"]);
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/sales-options/*/inventory", async route => { await held; return route.fulfill({ json: { ...inventory, quantity: 3, recommendation: { ...inventory.recommendation, quantity: 27, currentStock: 3 } } }); });
  live.asOf = "2026-12-24T05:25:00Z"; live.tasks = [{ ...lowStock, recommendedOrderQuantity: 27 }];
  await recheckList(page);
  await expect.poll(() => rows(page)).toEqual([["지금 재고", "확인 중"], ["안전재고", "확인 중"], ["추천 발주", "27개"], ["추천 근거", "확인 중"], ["최근 30일 판매", "1,248,000원"]]);
  release();
  await expect.poll(async () => (await rows(page))[0]).toEqual(["지금 재고", "3개"]);
});

test("할 일을 다시 읽는 동안에는 앞의 내용을 그대로 둔다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping], partialList: true });
  await page.goto(home);
  await expect(reason(page)).toHaveText(shipping.reason);
  let release = () => {}, asked = 0;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/v1/home/tasks?*", async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("view") !== "rows" && params.get("scope") === "all") { asked += 1; await held; }
    return route.fallback();
  });
  live.asOf = "2026-12-24T05:25:00Z"; live.tasks = [{ ...shipping, reason: "다시 확인한 까닭" }];
  await recheckList(page);
  await expect.poll(() => asked).toBe(1);
  await expect(reason(page)).toHaveText(shipping.reason);
  release();
  await expect(reason(page)).toHaveText("다시 확인한 까닭");
});

test("검색하는 동안 열어 둔 상세는 그대로다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping, claim] });
  await page.goto(home);
  const second = detail(page).locator(".task-fold button").nth(1);
  await second.click();
  const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true });
  await search.fill("사과"); await search.press("Enter");
  await expect(title(page)).toHaveText(mandarin);
  await expect(second).toHaveAttribute("aria-expanded", "true");
});

test("휴대폰에서는 상품을 누르기 전에 상세가 저절로 열리지 않는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await detailApi(page, { tasks: [shipping] });
  await page.goto("/");
  const row = page.locator(".task-row").first();
  await expect(row).toContainText(mandarin);
  await page.waitForLoadState("networkidle");
  await expect(detail(page)).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has("product")).toBe(false);
  await row.click();
  await expect(reason(page)).toBeVisible();
});

test("값이 길면 넓은 화면은 제자리에서 줄을 바꾸고 휴대폰은 이름표 아래로 내린다", async ({ page }) => {
  await detailApi(page, { tasks: [{ ...shipping, products: [{ ...shipping.products[0]!, optionName: "로얄과 / 3kg / 선물 포장 / 손편지 카드 함께 / 보냉 상자에 아이스팩 두 개 / 새벽 도착 / 부재 시 경비실에 맡김 / 재배송 없음" }] }] });
  await page.goto(home);
  const row = (name: string) => detail(page).locator(".task-rows > div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${name}$`) }) }).evaluate(item => {
    const text = (target: Element) => { const range = document.createRange(); range.selectNodeContents(target); return [...range.getClientRects()].at(0)!; };
    const box = item.getBoundingClientRect(), label = item.querySelector("dt")!, value = item.querySelector("dd")!, l = label.getBoundingClientRect(), v = value.getBoundingClientRect();
    return { height: box.height, lines: Math.round(v.height / 21), labelStart: l.left - box.left, valueStart: v.left - box.left, valueEnd: box.right - v.right, gap: v.top - l.bottom,
      firstLine: Math.abs(text(label).bottom - text(value).bottom), top: Math.min(l.top, v.top) - box.top, bottom: box.bottom - Math.max(l.bottom, v.bottom) };
  });
  for (const width of [1440, 960]) {
    await page.setViewportSize({ width, height: 900 });
    expect((await row("판매채널")).height).toBeCloseTo(52, 0);
    const long = await row("판매 옵션");
    expect(long.lines).toBeGreaterThan(1);
    expect(long.valueStart).toBeCloseTo(136, 0);
    expect(long.firstLine).toBeLessThan(3);
    for (const pad of [long.top, long.bottom]) expect(Math.abs(pad - 16)).toBeLessThan(1);
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    const short = await row("판매채널"), long = await row("판매 옵션");
    expect(short.height).toBeCloseTo(44, 0);
    expect(short.valueEnd).toBeCloseTo(0, 0);
    expect(long.valueStart).toBeCloseTo(0, 0);
    expect(Math.abs(long.gap - 4)).toBeLessThan(1);
    for (const pad of [long.top, long.bottom]) expect(Math.abs(pad - 12)).toBeLessThan(1);
  }
});

test("긴 내용은 상세 칸 안에서만 넘어가고 모든 폭과 200% 확대에서 가로로 넘치지 않는다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping, claim, returned, { ...claim, id: "claim-2", target: { ...claim.target, id: "order-claim-2" }, reason: "고객이 배송지를 바꾸려고 취소했다가 다시 주문했어요. 공급처에 보낸 발주를 멈췄는지 확인하고 판매처에서 취소 요청을 처리해 주세요" }], product: detailProduct({ name: longName, salesChannels: ["토스쇼핑", "인스타그램", "아주 긴 이름의 합성 판매처 연결"] }) });
  // 720×450은 1440×900을 200%로 확대했을 때의 폭이다.
  for (const [width, height] of [[1440, 500], [1024, 768], [768, 1024], [720, 450], [390, 844], [360, 780], [320, 568]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto(home);
    await expect(detail(page).locator(".task-fold button")).toHaveCount(4);
    for (const index of [0, 2]) {
      const fold = detail(page).locator(".task-fold button").nth(index);
      if (await fold.getAttribute("aria-expanded") === "false") await fold.click();
      expect(await page.evaluate(() => { const area = document.querySelector(".work-area")!; return [document.documentElement.scrollWidth - innerWidth, area.scrollWidth - area.clientWidth]; }), `${width}`).toEqual([0, 0]);
    }
    // 이름이 두 줄이 되어도 화살표만 다음 줄로 떨어지지 않는다.
    expect(await detail(page).locator(".task-fold-name > span").evaluateAll(items => Math.max(...items.map(item => item.getClientRects().length))), `${width}`).toBe(1);
    expect(await detail(page).locator(".task-fold-name > span").allTextContents()).toEqual(["1건", "1건", "1건", "1건"]);
    // 펼친 상자가 좁아도 금액이 숫자 가운데에서 끊기지 않는다.
    expect(await detail(page).locator(".product-shortcuts strong").evaluate(value => { const range = document.createRange(); range.selectNodeContents(value); return new Set([...range.getClientRects()].map(rect => rect.top)).size; }), `${width}`).toBe(1);
    // 내용이 칸보다 길면 창이 아니라 상세 칸이 넘어간다.
    if (height === 500) expect(await page.evaluate(() => { const area = document.querySelector(".work-area")!; area.scrollTop = 9999; return [document.documentElement.scrollHeight - innerHeight, area.scrollTop > 0]; })).toEqual([0, true]);
    if (width < 960) expect(await detail(page).locator(".task-fold button").evaluateAll(items => Math.min(...items.map(item => item.getBoundingClientRect().height)))).toBeGreaterThanOrEqual(44);
  }
});

test("상품 주소 형식이 잘못되면 상품 상세 안내 하나만 보인다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping] });
  await page.goto("/?product=abc");
  await expect(detail(page).getByRole("alert")).toHaveText(/상품 상세/);
  await expect(detail(page)).not.toContainText("할 일을 확인하지 못했어요");
  expect(live.productQueries).toHaveLength(0);
  expect(live.requests).toHaveLength(0);
});

test("대상 확인만 실패하면 일부 확인 문구를 보이고 다른 일을 펼치면 바로 사라진다", async ({ page }) => {
  const live = await detailApi(page, { tasks: [shipping, claim, returned], partialList: true });
  await page.route("**/v1/home/tasks?*taskSelection=*", route => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }));
  await page.goto(home);
  await expect(reason(page)).toHaveText(shipping.reason);
  live.snapshot = "evidence-down"; live.tasks = [claim, returned];
  await recheckList(page);
  const notice = detail(page).getByText("할 일을 다 확인하지 못했어요", { exact: true });
  await expect(notice).toBeVisible();
  await detail(page).locator(".task-fold button[aria-expanded=false]").click();
  await expect(notice).toHaveCount(0);
  await expect(disappeared(page)).toHaveCount(0);
});

const selectedPeriod = "&from=2026-12-20T15%3A00%3A00Z&to=2026-12-24T15%3A00%3A00Z";
const productRead = /\/v1\/products\/[^/?]+(\?|$)/;

test("같은 회차의 상품은 할 일을 접었다 펴도 금액을 유지하고 다시 읽지 않는다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping, lowStock] });
  let requests = 0, unavailable = false;
  await page.route(productRead, route => {
    requests++;
    return unavailable ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })
      : route.fulfill({ json: detailProduct({ name: "바뀐 감귤 이름" }) });
  });
  await page.goto(home);
  await expect(detail(page)).toContainText("1,248,000원");
  const fold = detail(page).locator(".task-fold h2 button").first();
  unavailable = true;
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(title(page)).toHaveText("바뀐 감귤 이름");
  await fold.click();
  await expect(detail(page)).toContainText("1,248,000원");
  await page.waitForLoadState("networkidle");
  expect(requests).toBe(1);
});

test("바로 연 상품은 줄이 먼저 정해져도 같은 주소로 한 번만 요청한다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping] });
  const item = Promise.withResolvers<void>(), tasks = Promise.withResolvers<void>();
  let requested = 0, waitingForTasks = false;
  await page.route(productRead, async route => { requested++; await item.promise; await route.fulfill({ json: detailProduct() }); });
  await page.route("**/v1/home/tasks?*", async route => {
    if (new URL(route.request().url()).searchParams.get("view") !== "rows") { waitingForTasks = true; await tasks.promise; }
    await route.fallback();
  });
  try {
    await page.goto(home);
    await expect.poll(() => requested).toBe(1);
    await expect.poll(() => waitingForTasks).toBe(true);
    await expect(page.locator(".task-row").first()).toHaveAttribute("aria-current", "true");
    tasks.resolve();
    await expect(reason(page)).toHaveText(shipping.reason);
    item.resolve();
    await expect(detail(page)).toContainText("1,248,000원");
    await page.waitForLoadState("networkidle");
    expect(requested).toBe(1);
  } finally { item.resolve(); tasks.resolve(); }
});

test("기간 주소에서 목록과 할 일이 차례로 와도 먼저 읽은 현재 이름이 남는다", async ({ page }) => {
  await detailApi(page, { tasks: [shipping] });
  const rowsGate = Promise.withResolvers<void>(), tasksGate = Promise.withResolvers<void>(), recentGate = Promise.withResolvers<void>();
  const newest = "방금 바꾼 감귤 이름", reads: string[] = [];
  await page.route("**/v1/home/tasks?*", async route => {
    await (new URL(route.request().url()).searchParams.get("view") === "rows" ? rowsGate.promise : tasksGate.promise);
    await route.fallback();
  });
  await page.route(productRead, async route => {
    const period = new URL(route.request().url()).searchParams.has("from");
    reads.push(period ? "기간" : "30일");
    if (!period) await recentGate.promise;
    await route.fulfill({ json: detailProduct({ name: newest }, period ? 5000 : 1248000) });
  });
  try {
    await page.goto(home + selectedPeriod);
    await expect(title(page)).toHaveText(newest);
    rowsGate.resolve();
    await expect(page.locator(".task-row").first()).toContainText(mandarin);
    await expect(title(page)).toHaveText(newest);
    tasksGate.resolve();
    await expect(reason(page)).toHaveText(shipping.reason);
    await expect(title(page)).toHaveText(newest);
    recentGate.resolve();
    await expect(detail(page)).toContainText("1,248,000원");
    await page.waitForLoadState("networkidle");
    expect(reads).toEqual(["기간", "30일"]);
    await expect(title(page)).toHaveText(newest);
  } finally { rowsGate.resolve(); tasksGate.resolve(); recentGate.resolve(); }
});

const unbuilt = task("unbuilt", { group: "other", reason: "상세를 만들기 전의 처리 안내" });

for (const [scene, tasks] of [["미구현 상세", [unbuilt]], ["할 일 없는 상품", []]] as const) {
  test(`${scene}의 상품 금액은 주소의 표시 기간을 따른다`, async ({ page }) => {
    await detailApi(page, { tasks: [...tasks] });
    await page.route(productRead, route => {
      const period = new URL(route.request().url()).searchParams.has("from");
      return route.fulfill({ json: detailProduct({}, period ? 5000 : 1248000) });
    });
    await page.goto(home + selectedPeriod);
    const amount = detail(page).getByRole("link", { name: "판매 금액 5,000원", exact: true });
    await expect(amount).toBeVisible();
    await expect(detail(page)).not.toContainText("1,248,000원");
  });
}

test("미구현 상세는 실패한 표시 기간의 상품만 다시 확인한다", async ({ page }) => {
  await detailApi(page, { tasks: [unbuilt] });
  let retry = false;
  const periods: boolean[] = [];
  await page.route(productRead, route => {
    const period = new URL(route.request().url()).searchParams.has("from");
    periods.push(period);
    return period && !retry ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) })
      : route.fulfill({ json: detailProduct({}, period ? 5000 : 1248000) });
  });
  await page.goto(home + selectedPeriod);
  await expect(again(page)).toHaveCount(1);
  retry = true;
  await again(page).click();
  await expect(detail(page).getByText("5,000원", { exact: true })).toBeVisible();
  expect(periods.filter(Boolean)).toHaveLength(2);
});

test("판매채널이 이미 확인된 반품 상세에는 상품 조회의 다시 확인하기를 두지 않는다", async ({ page }) => {
  await kindApi(page, { tasks: [returnChecked], product: null, claim: { reason: "크기가 달라요" } });
  const response = page.waitForResponse(r => productRead.test(r.url()) && r.status() === 503);
  await page.goto(home);
  await response;
  await expect(detail(page)).toContainText("토스쇼핑");
  await expect(detail(page)).toContainText("크기가 달라요");
  await expect(again(page)).toHaveCount(0);
});
