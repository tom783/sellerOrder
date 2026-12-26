// 다시 확인하기(두 번째 PR)의 장면. 자료는 모두 합성이다(tests/e2e의 고정 자료, 지금은 2026-12-24 14:20).
import { quietApi, quietCounts } from "../../../../../tests/e2e/empty-states-data.ts";
import { problem } from "../../../../../tests/e2e/fixtures.ts";
import { pausedInventory, stockCheck } from "../../../../../tests/e2e/task-check-data.ts";
import { lowStock } from "../../../../../tests/e2e/task-detail-data.ts";
import { kindApi } from "../../../../../tests/e2e/task-kind-data.ts";
import { listApi, soldOutRow } from "../../../../../tests/e2e/task-list-data.ts";

const detail = "/?product=product-1", again = page => page.getByRole("button", { name: /다시 확인하기$/ }).first();
const limited = route => route.fulfill({ status: 429, json: { ...problem("RATE_LIMITED", 429, true), retryAfterSeconds: 60 } });
/** 최근 값이 아닌 0건에서 다시 확인해 새 요약만 오고 목록은 오지 않는 장면. */
const late = (path, next, shown, before) => ({ api: async page => { const { scene } = await quietApi(page, { stale: true }); page.late = () => Object.assign(scene, { stale: false, snapshot: "next", hold: new Promise(() => {}), ...next }); }, path,
  act: async page => { await before?.(page); await again(page).waitFor(); await page.waitForTimeout(300); page.late(); await again(page).click(); await page.locator(".metric-quantity").first().filter({ hasText: shown }).waitFor(); await page.waitForTimeout(200); } });
/** 화면 검사(T277-257/lint.mjs)가 부르는 이름. */
export const attach = (page, { api }) => api(page);
export const scenes = {
  // 최근 값이 아닌 0건. 왼쪽과 오른쪽 제목의 높이가 같다.
  "stale-zero": { api: page => quietApi(page, { stale: true }), path: "/" },
  // 한 화면에 다시 확인하기가 넷.
  "stale-zero-unread": { api: page => quietApi(page, { stale: true, dispatch: "fail", shops: "fail", salesSize: 20, salesPart: "fail" }), path: "/" },
  // 먼저 확인할 일 칸에서 다시 확인해 새 요약은 1건인데 목록이 아직 오지 않음.
  "late-list": late("/?homeFilter=urgent", { items: [soldOutRow] }, "1건"),
  // 다시 확인한 새 요약은 아직 "확인 중"인데 목록도 오지 않음.
  "late-checking": late("/", { partial: true, check: "checking" }, "확인 중"),
  // "참외"를 찾은 채 다시 확인해 새 요약은 1건인데 목록이 아직 오지 않음.
  "late-search": late("/", { items: [soldOutRow] }, "1건", async page => { const search = page.getByRole("searchbox", { name: "상품명 검색", exact: true }).filter({ visible: true }); await search.fill("참외"); await search.press("Enter"); await page.locator(".search-empty").waitFor(); }),
  // 가운데 제목의 나머지 상태. 네 상태의 제목 높이가 모두 같다.
  zero: { api: page => quietApi(page), path: "/" }, // ready는 답이 끝내 오지 않는 장면에서 기다릴 것이다.
  checking: { api: page => quietApi(page, { hold: new Promise(() => {}) }), path: "/", ready: ".task-list-loading h2" }, unread: { api: page => quietApi(page, { summary: "fail" }), path: "/" },
  "unknown-row": { api: page => quietApi(page, { items: [soldOutRow], unknownRow: true }), path: "/" },
  // 할 일이 0건인 날에 저절로 나갈 발주만 읽지 못함.
  "record-automatic": { api: page => quietApi(page, { count: { ...quietCounts, sentTodayOrderCount: 0 }, sent: [], dispatch: "fail" }), path: "/" },
  // 일부만 확인했지만 줄이 있음. 제목 위에 상품과 무관한 할 일 줄이 있어 앞과 같아야 함.
  "partial-rows": { api: page => listApi(page, { partial: true }), path: "/" },
  // 서버가 기다리라고 함.
  waiting: { api: async page => { await kindApi(page, { tasks: [stockCheck], inventory: pausedInventory(38) }); await page.route("**/v1/sales-options/*/inventory", limited); }, path: detail },
  // 목록은 읽었는데 열어 둔 할 일을 다 읽지 못함.
  "detail-partial": { api: page => kindApi(page, { tasks: [lowStock], coverage: "partial" }), path: detail },
};
