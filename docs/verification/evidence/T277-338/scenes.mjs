// R478·R489·R493을 확인하는 합성 자료. T277-275의 capture.mjs와 T277-257의 lint.mjs에서 읽는다.
import { taskIdentity } from "../../../../apps/web/app/_shell/home/task-rows.ts";
import { asOf, dispatchApi, dispatchProducts, productDispatches } from "../../../../tests/e2e/dispatch-fixture.ts";
import { homeSummary } from "../../../../tests/e2e/fixtures.ts";
import { detailProduct } from "../../../../tests/e2e/task-detail-data.ts";
import { connectionRequired, kindApi, product, soldOutTask, trackingInput } from "../../../../tests/e2e/task-kind-data.ts";

const dispatch = "/?homeFilter=today_dispatch", first = dispatchProducts[0];
const target = {
  ...connectionRequired, id: "quantity-task", relation: "product",
  products: [product(first.name, "갓김치 / 2kg", 2, first.id)],
  detail: { ...connectionRequired.detail, connectionIssue: "quantity_unknown" },
};
const title = "이번 발주에서 빠진 주문";
const excluded = (page, patch) => dispatchApi(page, { excluded: patch });
const showGroup = name => async page => {
  const heading = page.getByRole("heading", { name, exact: true });
  await heading.waitFor();
  const toggle = page.getByRole("button", { name: `${name} 펼치기`, exact: true });
  if (await toggle.count()) await toggle.click();
  await heading.evaluate(element => element.scrollIntoView({ block: "start" }));
};

export const attach = (page, scene) => scene.api(page);
export const scenes = {
  "excluded-known": { path: dispatch, ready: ".dispatch-group", act: async page => {
    await showGroup(`${title} 5건`)(page);
    await page.getByRole("region", { name: "발주 요약", exact: true }).getByRole("link", { name: `${first.name} 주문 2건` }).waitFor();
  }, api: async page => {
    await excluded(page, { state: "known", orderCount: 5, omittedOrderCount: 0, items: [
      { displayName: first.name, productId: first.id, reason: "quantity_unknown", orderCount: 2, taskState: "available", taskId: target.id },
      { displayName: "통영 건멸치 1kg", productId: dispatchProducts[3].id, reason: "missing_supplier", orderCount: 3, taskState: "uncollected", taskId: null },
    ] });
    await page.route("**/v1/home/tasks?*", route => route.fulfill({ json: { items: [target], snapshot: homeSummary.snapshot, asOf, coverage: "complete", scope: "all", filter: "all", nextCursor: null, hasMore: false,
      total: { value: 1, asOf, state: "known", stale: false } } }));
  } },
  "excluded-uncollected": { path: dispatch, ready: ".dispatch-excluded-unread", act: showGroup(title),
    api: page => excluded(page, { state: "uncollected", orderCount: null, items: null, omittedOrderCount: null }) },
  "product-quantity": { path: `${dispatch}&product=${first.id}`, ready: ".product-dispatch-head", act: async page => {
    await page.locator(".product-dispatch").evaluate(element => element.scrollIntoView({ block: "start" }));
  }, api: page => dispatchApi(page, { product: index => {
    const data = productDispatches(index);
    return { ...data, coverage: "partial", items: data.items.map(item => ({ ...item, quantity: null, salesOptionName: "갓김치 / 2kg" })) };
  } }) },
  "connection-help": { path: `/?product=${first.id}`, ready: ".task-reason", act: async page => {
    await page.locator(".task-head").evaluate(element => element.scrollIntoView({ block: "start" }));
  }, api: page => kindApi(page, { tasks: [target], product: detailProduct({ name: first.name, thumbnailUrl: null }) }) },
  "addressed-task-gone": { path: `/?product=${first.id}&taskDetail=${encodeURIComponent(taskIdentity(target))}`, ready: ".task-list-top [role=status]",
    act: async page => { await page.getByRole("button", { name: /^품절 · 1건/ }).waitFor(); },
    api: page => kindApi(page, { tasks: [soldOutTask, trackingInput].map(task => ({ ...task, products: target.products })),
      product: detailProduct({ name: first.name, thumbnailUrl: null }) }) },
};
