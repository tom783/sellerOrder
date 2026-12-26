// 앞뒤 비교, 캡처, 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이다(tests/e2e의 고정 자료, 지금은 2026-12-24 14:20).
import { dispatchApi } from "../../../../tests/e2e/dispatch-fixture.ts";
import { quietApi } from "../../../../tests/e2e/empty-states-data.ts";
import { fixtureApi, problem } from "../../../../tests/e2e/fixtures.ts";
import { pausedInventory, stockCheck } from "../../../../tests/e2e/task-check-data.ts";
import { lowStock, shipping, soldOut } from "../../../../tests/e2e/task-detail-data.ts";
import { kindApi, noResponse } from "../../../../tests/e2e/task-kind-data.ts";
import { listApi } from "../../../../tests/e2e/task-list-data.ts";

const detail = "/?product=product-1";
const seven = { ...noResponse, products: Array.from({ length: 7 }, (_, index) => ({ ...noResponse.products[0], productId: `product-${index + 1}`, salesOptionId: `option-${index}` })) };
/** 서버가 60초 기다리라고 한다. */
export const limited = route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 60 } });
/** 화면 검사(T277-257/lint.mjs)가 부르는 이름. */
export const attach = (page, { api }) => api(page);
export const scenes = {
  list: { api: page => listApi(page), path: "/" },
  quiet: { api: page => quietApi(page), path: "/" },
  dispatch: { api: page => dispatchApi(page), path: "/?homeFilter=today_dispatch" },
  "dispatch-open": { api: page => dispatchApi(page), path: "/?homeFilter=today_dispatch", open: ".dispatch-sheet h4 > button" },
  "dispatch-sent": { api: page => dispatchApi(page), path: "/?homeFilter=today_dispatch", open: ".dispatch-fold[data-fold=sent] .dispatch-fold-row > button" },
  "dispatch-product": { api: page => dispatchApi(page), path: "/?homeFilter=today_dispatch&product=product-1" },
  detail: { api: page => kindApi(page, { tasks: [soldOut, shipping, lowStock] }), path: detail },
  "detail-products": { api: page => kindApi(page, { tasks: [seven] }), path: detail },
  "detail-unread": { api: page => kindApi(page, { tasks: [lowStock], inventory: null }), path: detail },
  "detail-waiting": { api: async page => { await kindApi(page, { tasks: [stockCheck], inventory: pausedInventory(38) }); await page.route("**/v1/sales-options/*/inventory", limited); }, path: detail },
  "detail-partial": { api: page => kindApi(page, { tasks: [lowStock], coverage: "partial" }), path: detail },
  products: { api: page => fixtureApi(page), path: "/products" },
  product: { api: page => fixtureApi(page), path: "/products/product-1" },
  orders: { api: page => fixtureApi(page), path: "/sales/orders" },
};
