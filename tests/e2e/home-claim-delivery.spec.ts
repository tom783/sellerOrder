import { expect, test, type Page } from "@playwright/test";
import type { components as HomeComponents } from "../../apps/web/app/_shell/api.generated.ts";
import { taskIdentity } from "../../apps/web/app/_shell/home/task-rows.ts";
import type { components } from "../../apps/web/app/_shell/trade-api.generated.ts";
import { schemaErrors } from "../../packages/server/test/fixtures/openapi-schema.ts";
import { fixtureProductId, problem } from "./fixtures.ts";
import { listen } from "./spoken.ts";
import { detailProduct, now, summary } from "./task-detail-data.ts";
import { collectionNotice, resumeNotice, sendBackOwn } from "./task-followup-data.ts";
import { cancelUndelivered, cancelUndeliveredLate, cancelUnanswered, connectionRequired, kindApi } from "./task-kind-data.ts";

type S = components["schemas"];
const home = `/?product=${fixtureProductId(1)}`;
const csrf = "synthetic-owner-csrf-for-home";
const delivered = "전달했다고 표시했어요";
const sentBack = "돌려보냈다고 표시했어요";
const failed = "저장하지 못했어요. 다시 눌러 주세요";
const forbidden = "이 계정으로는 저장할 수 없어요. 로그인한 계정을 확인해 주세요";
const nextProduct = "성주 참외 가정용 2kg";
const qty = "수량 확인 못 함(판매처 주문 2개)";
const qtyNote = "보낸 수량을 확인하지 못해 문구에서 뺐어요. 필요하면 적어서 보내 주세요";
const manualFor = (task: typeof cancelUndelivered) => ({
  message: `합성 상점입니다. 주문 ${task.detail!.orderNumber} ${task.products[0]!.productName} 건에 요청이 왔습니다.\n공급처에서 확인해 주세요.`,
  supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending",
}) satisfies S["ClaimManualMessage"];
const manual = manualFor(cancelUndelivered);
const claim = (patch: Partial<S["Claim"]> = {}): S["Claim"] => ({
  id: "claim-1", revision: 19, orderItemId: "order-1", productName: "제주 감귤", optionName: "3kg",
  kind: "CANCEL", rawState: "TEST", cancelState: "판매자전달대기", returnState: null, reason: "합성 사유",
  occurredAt: null, observedAt: now, dueAt: null, supplierResponse: null, supplierRespondedAt: null,
  collectionTracking: null, inspection: null, photoFileIds: [], replacementOrderItemId: null, refundRawState: null, refundAmount: null, externalUrl: null, ...patch,
});
const session = { sellerId: "synthetic-seller", principalId: "synthetic-owner", role: "대표", csrfToken: csrf, serverTime: now };
const followup = (taskKind: S["ClaimFollowupResult"]["taskKind"], claimId = "claim-1") =>
  ({ claimId, orderItemId: "order-1", revision: 19, taskKind, completedAt: now } satisfies S["ClaimFollowupResult"]);
const save = (page: Page, label = "전달함") => page.getByRole("button", { name: label, exact: true });
const details = (page: Page) => page.locator(".home-product-detail");
const gate = () => { let release!: () => void; const promise = new Promise<void>(resolve => { release = resolve; }); return { promise, release }; };

async function scene(page: Page, task = cancelUndelivered, incoming = claim()) {
  expect(schemaErrors("Session", session)).toEqual([]);
  expect(schemaErrors("Claim", incoming)).toEqual([]);
  expect(schemaErrors("ClaimManualMessage", manual)).toEqual([]);
  const live = await kindApi(page, { tasks: [task], product: detailProduct({ name: task.products[0]!.productName }), claim: incoming, message: manualFor(task), order: null });
  await page.route("**/v1/session", route => route.fulfill({ json: session }));
  await page.route(`**/v1/products/${fixtureProductId(9)}*`, route => route.fulfill({ json: detailProduct({ id: fixtureProductId(9), name: nextProduct, thumbnailUrl: null }) }));
  return live;
}

for (const example of [
  { title: "출고 중지", task: cancelUndelivered, id: "claim-1", action: "manual-delivered", incoming: claim(), result: claim({ revision: 20, cancelState: "출고확인중" }), text: delivered },
  { title: "회수 안내", task: collectionNotice, id: "claim-1", action: "manual-delivered", incoming: claim({ kind: "RETURN", cancelState: null, returnState: "판매자회수안내대기" }), result: claim({ kind: "RETURN", revision: 20, cancelState: null, returnState: "회수진행" }), text: delivered },
  { title: "다시 보내 달라는 안내", task: resumeNotice, id: "claim-1", action: "resume-delivered", incoming: claim({ cancelState: "고객철회됨" }), result: followup("shipment_resume_notice"), text: delivered },
  { title: "돌려보내기", task: sendBackOwn, id: "claim-2", action: "sent-back", incoming: claim({ id: "claim-2", kind: "EXCHANGE", cancelState: null, returnState: "거부완료" }), result: followup("send_back_to_customer", "claim-2"), text: sentBack },
]) test(`${example.title}: 클레임 판으로 한 번 저장하고 까닭 자리에 결과를 남긴다`, async ({ page }, info) => {
  const live = await scene(page, example.task, example.incoming);
  if (example.text === sentBack) await page.route("**/v1/orders/order-1", route => route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }));
  const response = gate();
  const path = `/v1/claims/${example.id}/${example.action}`;
  const seen: { key: string | undefined; revision: string | undefined; csrf: string | undefined; body: string | null }[] = [];
  await page.route(`**${path}`, async route => {
    const request = route.request(), headers = request.headers();
    expect(request.method()).toBe("POST");
    seen.push({ key: headers["idempotency-key"], revision: headers["x-expected-revision"], csrf: headers["x-csrf-token"], body: request.postData() });
    await response.promise;
    live.tasks = [];
    live.snapshot += "-saved";
    expect(schemaErrors(example.action === "manual-delivered" ? "Claim" : "ClaimFollowupResult", example.result)).toEqual([]);
    await route.fulfill({ json: example.result });
  });
  await page.goto(home);
  const button = save(page, example.text === sentBack ? "돌려보냈어요" : "전달함");
  await expect(button).toBeEnabled();
  if (example.text === sentBack) {
    await expect(details(page).getByText("받는 사람 정보", { exact: true })).toBeVisible();
    await expect(details(page).getByRole("button", { name: "받는 사람 정보 다시 확인하기" })).toBeVisible();
  }
  await button.focus();
  await page.keyboard.press("Enter");
  const pending = save(page, "저장하는 중");
  await expect(pending).toBeDisabled();
  await expect(pending).toBeFocused();
  if (example.text !== sentBack) await expect(save(page, "문구 복사")).toBeEnabled();
  await page.keyboard.press("Enter");
  await expect.poll(() => seen.length).toBe(1);
  const before = live.productQueries.length;
  if (process.env.T277320_CAPTURE && example.title === "출고 중지") await page.screenshot({ path: info.outputPath("출고-중지-저장-중.png") });
  response.release();
  const result = details(page).getByText(example.text, { exact: true });
  await expect(result).toBeVisible();
  await expect(details(page).locator(".claim-delivery-result")).toBeFocused();
  await expect.poll(() => live.productQueries.length).toBeGreaterThan(before);
  await expect(page.locator(".task-row").filter({ hasText: example.task.products[0]!.productName })).toHaveCount(0);
  expect(seen).toEqual([{ key: expect.stringMatching(/^[a-f0-9-]{36}$/), revision: "19", csrf, body: null }]);
  if (process.env.T277320_CAPTURE && example.text === sentBack) await page.screenshot({ path: info.outputPath("돌려보내기-성공.png") });
});

test("문구를 그대로 복사하고, 복사 실패와 구형·정상 수량 응답은 저장을 막지 않는다", async ({ page }, info) => {
  await page.addInitScript(() => {
    let fail = false;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (value: string) => {
      document.body.dataset.copied = value;
      fail = !fail;
      return fail ? Promise.resolve() : Promise.reject(new Error("합성 복사 실패"));
    } } });
  });
  const live = await scene(page);
  const quantity = details(page).getByText(qty, { exact: true });
  await page.goto(home);
  await expect(save(page)).toBeEnabled();
  await expect(quantity).toHaveCount(0);
  live.message = { ...manual, optionQuantity: 4, listingQuantity: 2 };
  await page.reload();
  await expect(details(page).locator(".task-message p")).toBeVisible();
  await expect(quantity).toHaveCount(0);
  const unknownMessage = { ...manual, optionQuantity: null, listingQuantity: 2 };
  expect(schemaErrors("ClaimManualMessage", unknownMessage)).toEqual([]);
  live.message = unknownMessage;
  await page.reload();
  await expect(quantity).toBeVisible();
  await expect(details(page).getByText(qtyNote, { exact: true })).toBeVisible();
  expect(await details(page).locator(".task-message p").textContent()).toBe(manual.message);
  for (const width of [1440, 1024, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: width >= 1200 ? 900 : width >= 960 ? 768 : 844 });
    await expect(quantity).toBeVisible();
    const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".work-list,.work-area")].map(element => element.scrollWidth - element.clientWidth));
    expect(overflow, `${width}px`).toEqual([0, 0, 0]);
    if (process.env.T277320_CAPTURE) {
      await page.screenshot({ path: info.outputPath(`전달함-${width}.png`), fullPage: true });
      if (width === 1440) {
        await details(page).locator(".task-message").evaluate(element => element.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: info.outputPath("전달함-1440-아래.png") });
      }
    }
  }
  await save(page, "문구 복사").click();
  await expect(save(page, "복사했어요")).toBeVisible();
  expect(await page.locator("body").getAttribute("data-copied")).toBe(manual.message);
  await save(page, "복사했어요").click();
  await expect(details(page).getByText("복사하지 못했어요. 문구를 직접 골라 복사해 주세요")).toBeVisible();
  await expect(save(page)).toBeEnabled();
});

test("클레임 판이 없으면 다시 읽고, 문구만 없어도 전화로 전달한 것을 기록할 수 있다", async ({ page }) => {
  const live = await scene(page);
  live.message = null;
  const answer = gate();
  let missing = true;
  await page.route("**/v1/claims/claim-1", async route => {
    await answer.promise;
    return missing ? route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) }) : route.fallback();
  });
  await page.goto(home);
  await expect(save(page)).toBeDisabled();
  answer.release();
  const again = details(page).getByRole("button", { name: "열어 둔 할 일 다시 확인하기" });
  await expect(again).toBeVisible();
  missing = false;
  await again.click();
  await expect(save(page)).toBeEnabled();
  await expect(save(page, "문구 복사")).toBeDisabled();
});

test("돌려보낼 주문을 찾지 못했어도 다시 읽어 가림 여부를 확인한다", async ({ page }) => {
  await scene(page, sendBackOwn, claim({ id: "claim-2", kind: "EXCHANGE", cancelState: null, returnState: "거부완료" }));
  let masked: boolean | null = null;
  await page.route("**/v1/orders/order-1", route => masked === null ? route.fulfill({ status: 404, json: problem("NOT_FOUND", 404) })
    : route.fulfill({ json: { recipient: { masked } } }));
  await page.goto(home);
  const again = details(page).getByRole("button", { name: "받는 사람 정보 다시 확인하기" });
  await expect(again).toBeVisible();
  await expect(save(page, "돌려보냈어요")).toBeEnabled();
  masked = true;
  await again.click();
  await expect(details(page).getByText("받는 사람 정보를 가렸어요. 주소는 판매처에서 확인해 주세요")).toBeVisible();
  await expect(again).toBeHidden();
});

test("응답이 유실되어도 멱등 키와 판을 그대로 재전송한다", async ({ page }) => {
  const live = await scene(page);
  const requests: string[][] = [];
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    const headers = route.request().headers();
    requests.push([headers["idempotency-key"]!, headers["x-expected-revision"]!]);
    if (requests.length === 1) { live.claim = claim({ revision: 20 }); return route.abort("connectionreset"); }
    live.tasks = [];
    live.snapshot += "-saved";
    return route.fulfill({ json: claim({ revision: 20, cancelState: "출고확인중" }) });
  });
  await page.goto(home);
  await save(page).click();
  await expect(details(page).getByText(failed, { exact: true })).toBeVisible();
  await expect(save(page)).toBeFocused();
  await save(page).click();
  await expect(details(page).getByText(delivered, { exact: true })).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[0]![1]).toBe("19");
});

test("기한을 넘겨 전한 표시 뒤에는 남은 일을 보여 주고 완료 글을 한 번 읽는다", async ({ page }) => {
  const incoming = claim({ cancelState: "판매자확인필요" });
  const live = await scene(page, cancelUndeliveredLate, incoming);
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    live.tasks = [cancelUnanswered];
    live.snapshot += "-late";
    return route.fulfill({ json: { ...incoming, revision: 20 } });
  });
  await page.goto(home);
  const voice = page.locator(".claim-delivery-voice[role=status]");
  await expect(voice).toBeEmpty();
  await save(page).click();
  const reason = details(page).locator(".task-reason");
  await expect(reason).toContainText("공급처가 출고를 멈췄는지 아직 답하지 않았어요");
  await expect(reason).toBeFocused();
  await expect(voice).toHaveText(delivered);
  await expect(save(page)).toHaveCount(0);
});

test("기한을 넘겨 저장한 뒤 상세만 읽지 못해도 전한 결과를 한 번 알리고 상세를 다시 읽을 수 있다", async ({ page }) => {
  const spoken = await listen(page);
  const incoming = claim({ cancelState: "판매자확인필요" });
  const live = await scene(page, cancelUndeliveredLate, incoming);
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    live.failed = true;
    live.snapshot += "-late";
    return route.fulfill({ json: { ...incoming, revision: 20 } });
  });
  await page.goto(home);
  await save(page).click();
  const detail = details(page), voice = page.locator(".claim-delivery-voice");
  const retry = detail.getByRole("button", { name: "열어 둔 할 일 다시 확인하기" });
  await expect(detail.locator(".task-recheck")).toContainText("에 확인한 내용이에요");
  await expect(retry).toBeFocused();
  await expect(detail.locator(".claim-delivery-result")).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await expect(voice).toHaveText(delivered);
  live.failed = false;
  live.tasks = [cancelUnanswered];
  live.snapshot += "-recovered";
  await retry.click();
  await expect(detail.locator(".task-reason")).toContainText("공급처가 출고를 멈췄는지 아직 답하지 않았어요");
  await expect(retry).toHaveCount(0);
  expect((await spoken.all()).filter(text => text === delivered)).toEqual([delivered]);
});

test("다른 화면이 기한 지난 출고 중지를 먼저 기록했으면 남은 상세에 이미 기록했다고 표시한다", async ({ page }) => {
  const live = await scene(page, cancelUndeliveredLate, claim({ cancelState: "판매자확인필요" }));
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    live.tasks = [cancelUnanswered];
    live.snapshot += "-recorded";
    const body = { ...problem("INVALID_TRANSITION", 409), currentState: "판매자확인필요", currentStateDomain: "cancel" };
    expect(schemaErrors("Problem", body)).toEqual([]);
    return route.fulfill({ status: 409, json: body });
  });
  await page.goto(home);
  await save(page).click();
  await expect(details(page).getByText("이미 전달했다고 표시했어요", { exact: true })).toBeVisible();
  await expect(page.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true })).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
});

test("이미 저장한 뒤 503을 받았으면 할 일을 다시 확인해 저장 실패를 남기지 않는다", async ({ page }) => {
  const live = await scene(page);
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    live.tasks = [];
    live.snapshot += "-stored";
    return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
  });
  await page.goto(home);
  await save(page).click();
  await expect(page.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true })).toBeVisible();
  await expect(page.getByText(failed, { exact: true })).toHaveCount(0);
});

for (const outcome of [
  { label: "이미 전달", reason: "FOLLOWUP_ALREADY_COMPLETED", text: "이미 전달했다고 표시했어요" },
  { label: "자동 종료", reason: "FOLLOWUP_AUTO_CLOSED", text: "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요" },
  { label: "열린 적 없음", reason: "STATE_NOT_ELIGIBLE", text: "지금은 없는 할 일이에요. 지금 할 일을 확인해 주세요" },
]) test(`409 ${outcome.label}: 닫힌 이유를 읽은 목록에 남기고 다음 행에 초점을 둔다`, async ({ page }, info) => {
  const live = await scene(page, resumeNotice, claim({ cancelState: "고객철회됨" }));
  const productId = "cdefabcd-efab-4abc-8def-abcdefabcdef";
  live.tasks = [{ ...resumeNotice, products: [{ ...resumeNotice.products[0]!, productId }] }];
  await page.route("**/v1/claims/claim-1/resume-delivered", route => {
    live.tasks = [];
    live.snapshot += "-closed";
    const body = { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: outcome.reason, message: "합성 오류" }] };
    expect(schemaErrors("ClaimFollowupConflict", body)).toEqual([]);
    return route.fulfill({ status: 409, json: body });
  });
  await page.goto(`/?product=${productId}`);
  await save(page).focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("region", { name: "할 일 표시줄", exact: true });
  await expect(list.getByText(outcome.text, { exact: true })).toBeVisible();
  await expect(list.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true })).toHaveCount(0);
  await expect(list.getByRole("link", { name: /성주 참외/ })).toBeFocused();
  expect(live.productQueries.filter(query => query.get("productId") === productId).map(query => query.get("homeSnapshot"))).toEqual([summary.snapshot, live.snapshot]);
  expect(live.requests.filter(path => path === "tasks")).toHaveLength(0);
  expect(live.selectionQueries).toHaveLength(1);
  if (process.env.T277320_CAPTURE && outcome.label === "자동 종료") {
    await expect(list.getByRole("link", { name: /성주 참외/ })).toHaveAttribute("aria-current", "true");
    await expect(details(page).getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
    await page.screenshot({ path: info.outputPath("자동-종료-목록.png") });
  }
});

for (const outcome of [
  { status: 412, code: "VERSION_CONFLICT", text: "그사이 주문이 바뀌었어요. 확인하고 다시 눌러 주세요" },
  { status: 404, code: "NOT_FOUND", text: failed },
  { status: 401, code: "UNAUTHENTICATED", text: "sellerOrder 로그인이 풀려 저장하지 못했어요. 다시 로그인해 주세요" },
  { status: 403, code: "SCOPE_FORBIDDEN", text: forbidden },
  { status: 429, code: "RATE_LIMITED", text: failed },
]) test(`${outcome.status}: 현재 할 일에 저장 실패와 복구 동작을 보인다`, async ({ page }) => {
  const live = await scene(page);
  let requested = 0;
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    requested++;
    live.claim = claim({ revision: 20 });
    const body = problem(outcome.code, outcome.status);
    expect(schemaErrors("Problem", body)).toEqual([]);
    return route.fulfill({ status: outcome.status, json: body, headers: outcome.status === 429 ? { "Retry-After": "1" } : undefined });
  });
  await page.goto(home);
  await save(page).click();
  await expect(details(page).getByText(outcome.text, { exact: true })).toBeVisible();
  await expect(save(page)).toBeFocused();
  if (outcome.status === 401) {
    const login = details(page).getByRole("link", { name: "다시 로그인하기" });
    await expect(login).toHaveAttribute("href", "/v1/auth/kakao/start");
    await page.route("**/v1/auth/kakao/start", route => route.fulfill({ body: "합성 로그인 도착" }));
    await Promise.all([page.waitForURL("**/v1/auth/kakao/start"), login.click()]);
  } else if (outcome.status === 429) {
    await expect(save(page)).toBeDisabled();
    await page.keyboard.press("Enter");
    expect(requested).toBe(1);
    await expect(save(page)).toBeEnabled();
  } else if (outcome.status === 412) {
    const [retry] = await Promise.all([page.waitForRequest(request => request.method() === "POST"), save(page).click()]);
    expect(retry.headers()["x-expected-revision"]).toBe("20");
  }
});

test("다른 줄로 옮긴 뒤에 도착한 앞 요청은 그 줄에 결과를 보여 주지 않는다", async ({ page }) => {
  const live = await scene(page);
  const answer = gate();
  await page.route("**/v1/claims/claim-1/manual-delivered", async route => {
    await answer.promise;
    await route.fulfill({ json: claim({ revision: 20, cancelState: "출고확인중" }) });
  });
  await page.goto(home);
  const sent = page.waitForRequest(request => request.method() === "POST");
  await save(page).click();
  await sent;
  await page.getByRole("link", { name: /성주 참외/ }).click();
  await expect(page).toHaveURL(new RegExp(String.raw`product=${fixtureProductId(9)}`));
  const done = page.waitForResponse(response => response.url().endsWith("/manual-delivered"));
  live.tasks = [];
  live.snapshot += "-saved";
  answer.release();
  await done;
  await expect(page.getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  await expect(page.getByText(delivered, { exact: true })).toHaveCount(0);
});

test("저장 중 다른 상품을 열었다 돌아오면 같은 요청을 기다리고 그 상세에서만 실패를 알린다", async ({ page }) => {
  await scene(page);
  const answer = gate();
  let requests = 0;
  await page.route("**/v1/claims/claim-1/manual-delivered", async route => {
    requests++;
    await answer.promise;
    return route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) });
  });
  await page.goto(home);
  await save(page).click();
  await expect(save(page, "저장하는 중")).toBeDisabled();
  await expect.poll(() => requests).toBe(1);
  const list = page.getByRole("region", { name: "할 일 표시줄", exact: true });
  const next = list.getByRole("link", { name: /성주 참외/ });
  const original = list.getByRole("link", { name: /통영 건멸치/ });
  await next.click();
  await expect(details(page).getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  await expect(save(page, "저장하는 중")).toHaveCount(0);
  await expect(page.getByText(forbidden, { exact: true })).toHaveCount(0);
  await original.click();
  const pending = save(page, "저장하는 중");
  await expect(pending).toBeDisabled();
  await expect(save(page, "문구 복사")).toBeEnabled();
  await pending.focus();
  await page.keyboard.press("Enter");
  answer.release();
  await expect(details(page).getByText(forbidden, { exact: true })).toBeVisible();
  await expect(save(page)).toBeFocused();
  expect(requests).toBe(1);
  await next.click();
  await expect(details(page).getByRole("heading", { level: 1, name: nextProduct })).toBeVisible();
  await expect(page.getByText(forbidden, { exact: true })).toHaveCount(0);
});

for (const outcome of ["완료", "닫힘"] as const) test(`저장 응답으로 문구 복사가 없어지면 다음 조작 위치로 옮긴다(${outcome})`, async ({ page }) => {
  const spoken = await listen(page);
  const closing = outcome === "닫힘";
  const live = await scene(page, closing ? resumeNotice : cancelUndelivered, claim({ cancelState: closing ? "고객철회됨" : "판매자전달대기" }));
  const answer = gate();
  await page.route(`**/v1/claims/claim-1/${closing ? "resume" : "manual"}-delivered`, async route => {
    await answer.promise;
    live.tasks = [];
    live.snapshot += "-saved";
    return closing
      ? route.fulfill({ status: 409, json: { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: "FOLLOWUP_AUTO_CLOSED", message: "합성 오류" }] } })
      : route.fulfill({ json: claim({ revision: 20, cancelState: "출고확인중" }) });
  });
  await page.goto(home);
  await expect(save(page, "문구 복사")).toBeEnabled();
  if (closing) {
    await save(page).focus();
    await page.keyboard.press("Enter");
    await expect(save(page, "저장하는 중")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
  } else {
    // 클릭으로 초점을 받지 않는 경우에도 나중에 복사로 옮긴 초점을 이어 간다.
    await save(page).evaluate(button => (button as HTMLButtonElement).click());
    await expect(save(page, "저장하는 중")).not.toBeFocused();
    await save(page, "문구 복사").focus();
  }
  await expect(save(page, "문구 복사")).toBeFocused();
  answer.release();
  await expect(save(page, "문구 복사")).toHaveCount(0);
  if (closing) {
    const closed = "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요";
    await expect(page.getByRole("link", { name: /성주 참외/ })).toBeFocused();
    expect((await spoken.all()).filter(text => text === closed)).toEqual([closed]);
  } else {
    const result = details(page).locator(".claim-delivery-result");
    await expect(result).toHaveText(delivered);
    await expect(result).toBeFocused();
    await expect(page.locator(".claim-delivery-voice")).toBeEmpty();
    expect((await spoken.all()).filter(text => text === delivered)).toEqual([]);
  }
});

for (const outcome of ["성공", "실패"] as const) test(`저장 ${outcome} 전에 같은 상세에서 옮긴 키보드 초점은 대상이 남아 있으면 유지된다`, async ({ page }) => {
  const spoken = await listen(page);
  const live = await scene(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const answer = gate();
  await page.route("**/v1/claims/claim-1/manual-delivered", async route => {
    await answer.promise;
    if (outcome === "실패") return route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) });
    live.tasks = [];
    live.snapshot += "-saved";
    return route.fulfill({ json: claim({ revision: 20, cancelState: "출고확인중" }) });
  });
  await page.goto(home);
  await expect(save(page, "문구 복사")).toBeEnabled();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(save(page, "저장하는 중")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  const copyButton = save(page, "문구 복사");
  await expect(copyButton).toBeFocused();
  if (outcome === "실패") {
    answer.release();
    await expect(details(page).getByText(forbidden, { exact: true })).toBeVisible();
    await expect(copyButton).toBeFocused();
  } else {
    // 완료된 할 일의 복사 버튼은 함께 사라진다. 같은 상세에 남는 링크로 옮긴다.
    await page.keyboard.press("Shift+Tab");
    const close = details(page).getByRole("link", { name: "선택 풀기", exact: true });
    await expect(close).toBeFocused();
    answer.release();
    await expect(details(page).locator(".claim-delivery-result")).toHaveText(delivered);
    await expect(copyButton).toHaveCount(0);
    await expect(close).toBeFocused();
    await expect.poll(async () => (await spoken.all()).filter(text => text === delivered)).toEqual([delivered]);
  }
});

for (const width of [1440, 390]) test(`유효한 주소의 첫 상세는 유지하고 다른 일을 직접 고르면 저장 안내를 정리한다(${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const live = await scene(page);
  const quantity = { ...connectionRequired, relation: "product", products: cancelUndelivered.products,
    detail: { ...connectionRequired.detail, connectionIssue: "quantity_unknown" } } satisfies HomeComponents["schemas"]["HomeTask"];
  live.tasks = [cancelUndelivered, quantity];
  const claimRead = gate();
  await page.route("**/v1/claims/claim-1", async route => {
    await claimRead.promise;
    await route.fallback();
  });
  let requests = 0;
  await page.route("**/v1/claims/claim-1/manual-delivered", route => {
    requests++;
    return route.fulfill({ status: 403, json: problem("SCOPE_FORBIDDEN", 403) });
  });
  await page.goto(`${home}&taskDetail=${encodeURIComponent(taskIdentity(quantity))}`);
  const detail = details(page);
  const quantityFold = detail.getByRole("button", { name: /^연결 필요 · 1건/ });
  const claimFold = detail.getByRole("button", { name: /^취소 차단 · 1건/ });
  await expect(quantityFold).toHaveAttribute("aria-expanded", "true");
  await expect(claimFold).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toContainText("연결한 수량을 확인하지 못했어요");
  try {
    await claimFold.click();
    await expect(save(page)).toBeDisabled();
  } finally {
    claimRead.release();
  }
  await expect(save(page)).toBeEnabled();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(detail.getByText(forbidden, { exact: true })).toHaveCount(1);
  await expect(save(page)).toBeFocused();
  await quantityFold.focus();
  await page.keyboard.press("Enter");
  await expect(quantityFold).toHaveAttribute("aria-expanded", "true");
  await expect(quantityFold).toBeFocused();
  await expect(detail.getByText(forbidden, { exact: true })).toHaveCount(0);
  expect(requests).toBe(1);
});

for (const width of [1440, 390]) test(`사라진 주소에서 판매자가 고른 클레임에 저장과 목록 초점이 이어진다(${width})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const spoken = await listen(page);
  const live = await scene(page, resumeNotice, claim({ cancelState: "고객철회됨" }));
  const missing = "보던 할 일은 처리됐거나 없어졌어요";
  const closed = "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요";
  const list = page.getByRole("region", { name: "할 일 표시줄", exact: true });
  await page.route("**/v1/claims/claim-1/resume-delivered", route => {
    live.tasks = [];
    live.snapshot += "-closed";
    return route.fulfill({ status: 409, json: { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: "FOLLOWUP_AUTO_CLOSED", message: "합성 오류" }] } });
  });
  await page.goto(`${home}&taskDetail=${encodeURIComponent(taskIdentity(connectionRequired))}`);
  await expect(page).toHaveURL(url => url.search === `?product=${fixtureProductId(1)}`);
  await expect(list.getByText(missing, { exact: true })).toHaveCount(1);
  await expect(list.locator("[aria-current=true]")).toHaveCount(0);
  const fold = details(page).locator(".task-fold h2").getByRole("button");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(save(page)).toHaveCount(0);
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(list.getByText(missing, { exact: true })).toHaveCount(0);
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(list.getByText(closed, { exact: true })).toHaveCount(1);
  await expect(list.getByRole("link", { name: /성주 참외/ })).toBeFocused();
  expect((await spoken.all()).filter(text => text === missing || text === closed)).toEqual([missing, closed]);
});

const closeModes = ["유효한 주소", "사라진 주소", "같은 묶음", "앞 행만 남음", "빈 목록", "사용자가 옮긴 초점"] as const;
for (const width of [1440, 390]) for (const mode of closeModes) test(`자동 닫힘 뒤 목록 초점 순서와 안내(${width}, ${mode})`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  const spoken = await listen(page);
  const live = await scene(page, resumeNotice, claim({ cancelState: "고객철회됨" }));
  const answer = gate();
  const closed = "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요";
  const missing = "보던 할 일은 처리됐거나 없어졌어요";
  const previousName = "검수용 앞 상품";
  const currentName = resumeNotice.products[0]!.productName;
  const addressed = mode === "유효한 주소" || mode === "사라진 주소";
  const list = page.getByRole("region", { name: "할 일 표시줄", exact: true });
  const rowLink = (name: string) => list.getByRole("link", { name, exact: false });
  const known = (value: number) => ({ value, state: "known" as const, asOf: live.asOf, stale: false });
  const row = (productId: string, displayName: string, group: HomeComponents["schemas"]["HomeTaskRow"]["group"]) =>
    ({ id: `${live.snapshot}-${productId}`, kind: "product", group: mode === "같은 묶음" ? "stock_claim" : group, displayName,
      representativeProductId: productId, productCount: 1, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null }) satisfies HomeComponents["schemas"]["HomeTaskRow"];
  let settled = false;
  await page.route("**/v1/home/summary", route => {
    if (mode !== "빈 목록" || !settled) return route.fallback();
    const zero = known(0);
    return route.fulfill({ json: { ...summary, snapshot: live.snapshot, urgent: zero, remainingTodos: zero, unrelatedUrgent: zero, unrelatedRemaining: zero,
      remainingByCategory: { preparation: zero, tracking: zero, connection: zero, claim: zero }, todoBreakdown: undefined, remainingTodoBreakdown: undefined } });
  });
  await page.route("**/v1/home/tasks?*", route => {
    if (new URL(route.request().url()).searchParams.get("view") !== "rows") return route.fallback();
    const items = [
      ...mode === "빈 목록" ? [] : [row(fixtureProductId(8), previousName, "shipping_deadline")],
      ...settled ? [] : [row(fixtureProductId(1), currentName, "stock_claim")],
      ...mode === "앞 행만 남음" || mode === "빈 목록" ? [] : [row(fixtureProductId(9), nextProduct, "other")],
    ];
    const groupCounts = Object.fromEntries(Object.entries(Object.groupBy(items, item => item.group)).map(([group, rows]) => [group, known(rows!.length)]));
    return route.fulfill({ json: { view: "rows", filter: "all", snapshot: live.snapshot, asOf: live.asOf, coverage: "complete", items, hasMore: false, nextCursor: null, dispatchFold: null,
      groupCounts, total: known(items.length) } });
  });
  await page.route("**/v1/claims/claim-1/resume-delivered", async route => {
    await answer.promise;
    settled = true;
    live.tasks = [];
    live.snapshot += "-closed";
    return route.fulfill({ status: 409, json: { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: "FOLLOWUP_AUTO_CLOSED", message: "합성 오류" }] } });
  });
  const target = taskIdentity(mode === "사라진 주소" ? connectionRequired : resumeNotice);
  await page.goto(addressed ? `${home}&taskDetail=${encodeURIComponent(target)}` : "/");
  await expect(rowLink(currentName)).toBeVisible();
  if (mode === "사라진 주소") {
    await expect(list.getByText(missing, { exact: true })).toBeVisible();
    const fold = details(page).locator(".task-fold h2").getByRole("button");
    await expect(fold).toHaveAttribute("aria-expanded", "false");
    await fold.click();
    await expect(list.getByText(missing, { exact: true })).toHaveCount(0);
  } else if (!addressed) {
    await rowLink(currentName).click();
    await expect(rowLink(currentName)).toHaveAttribute("aria-current", "true");
  }
  if (addressed) await expect(list.locator("a[aria-current=true]")).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  await save(page).focus();
  await page.keyboard.press("Enter");
  await expect(save(page, "저장하는 중")).toBeFocused();
  const previous = rowLink(previousName);
  if (mode === "사용자가 옮긴 초점") {
    await previous.focus();
    await expect(previous).toBeFocused();
  }
  answer.release();
  await expect(list.getByText(closed, { exact: true })).toBeVisible();
  await expect(rowLink(currentName)).toHaveCount(0);
  const focus = mode === "빈 목록" ? list.locator(".all-clear h2") : mode === "앞 행만 남음" || mode === "사용자가 옮긴 초점" ? previous : rowLink(nextProduct);
  await expect(focus).toBeFocused();
  const messages = await spoken.all();
  expect(messages.filter(text => text === missing || text === closed)).toEqual(mode === "사라진 주소" ? [missing, closed] : [closed]);
});

test("409 뒤 클레임이 다른 상품에서 확인되면 닫혔다고 하지 않는다", async ({ page }) => {
  const live = await scene(page, resumeNotice, claim({ cancelState: "고객철회됨" }));
  await page.route("**/v1/claims/claim-1/resume-delivered", route => {
    live.snapshot = "moved-claim";
    live.tasks = [{ ...resumeNotice, products: [{ ...resumeNotice.products[0]!, productId: fixtureProductId(9) }] }];
    const body = { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: "FOLLOWUP_AUTO_CLOSED", message: "합성 오류" }] };
    return route.fulfill({ status: 409, json: body });
  });
  await page.goto(home);
  await save(page).click();
  await expect.poll(() => live.selectionQueries.map(query => query.get("homeSnapshot"))).toEqual(["moved-claim"]);
  await expect(details(page).getByText("그사이 주문이 바뀌었어요. 확인하고 다시 눌러 주세요", { exact: true })).toBeVisible();
  await expect(page.getByText("그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요", { exact: true })).toHaveCount(0);
  await expect(page.getByText("보던 할 일은 처리됐거나 없어졌어요", { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(fixtureProductId(1)));
});

for (const mode of ["503", "partial"] as const) test(`409 자동 종료 뒤 대상 확인이 ${mode}여도 닫힌 이유를 보인다`, async ({ page }) => {
  const live = await scene(page, resumeNotice, claim({ cancelState: "고객철회됨" }));
  const reads: string[] = [];
  let restored = false;
  await page.route("**/v1/home/tasks?*taskSelection=*", route => {
    const params = new URL(route.request().url()).searchParams;
    if (restored) {
      reads.push(params.get("homeSnapshot")!);
      return route.fallback();
    }
    if (params.get("homeSnapshot") !== "closed-home") return route.fallback();
    reads.push(params.get("homeSnapshot")!);
    if (mode === "503") return route.fulfill({ status: 503, json: problem("TEMPORARILY_UNAVAILABLE", 503, true) });
    const total = { value: null, state: "uncollected", asOf: null, stale: true };
    return route.fulfill({ json: { snapshot: live.snapshot, asOf: live.asOf, filter: "all", category: null, scope: "all",
      items: [], total, hasMore: false, nextCursor: null, coverage: "partial", taskSelection: JSON.parse(params.get("taskSelection")!) } });
  });
  await page.route("**/v1/claims/claim-1/resume-delivered", route => {
    live.tasks = [];
    live.snapshot = "closed-home";
    return route.fulfill({ status: 409, json: { ...problem("INVALID_TRANSITION", 409), errors: [{ path: "/claimId", code: "FOLLOWUP_AUTO_CLOSED", message: "합성 오류" }] } });
  });
  await page.goto(home);
  await save(page).click();
  const closed = "그사이 주문이 바뀌어 이 할 일은 닫혔어요. 지금 할 일을 확인해 주세요";
  await expect(details(page).getByText(closed, { exact: true })).toBeVisible();
  expect(reads).toEqual(["closed-home"]);
  await expect(details(page).getByText(failed, { exact: true })).toHaveCount(0);
  if (mode === "503") {
    await expect(details(page).getByText("할 일을 확인하지 못했어요", { exact: true })).toBeVisible();
    restored = true;
    live.snapshot = "closed-rechecked";
    await details(page).getByRole("button", { name: /다시 확인하기$/ }).click();
    await expect.poll(() => reads).toEqual(["closed-home", "closed-rechecked"]);
    await expect(page).toHaveURL(url => !url.searchParams.has("product"));
    await expect(page.getByText(closed, { exact: true })).toBeVisible();
  }
});
