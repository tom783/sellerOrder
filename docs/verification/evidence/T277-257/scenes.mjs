// 캡처와 화면 검사가 함께 쓰는 장면. 자료는 모두 합성이고 값은 확정 그림과 같다(tests/e2e/task-check-data.ts).
import * as data from "../../../../tests/e2e/task-check-data.ts";
import { detailProduct, kst, others } from "../../../../tests/e2e/task-detail-data.ts";
import { cancelStopped, kindApi, returnChecked, soldOutTask } from "../../../../tests/e2e/task-kind-data.ts";
import { cancelRow, deadlineRow, listApi, lowStockRow, tasks, unlinkedSaleRow } from "../../../../tests/e2e/task-list-data.ts";
const named = (task, patch = {}) => ({ product: detailProduct({ name: task.products[0].productName, thumbnailUrl: null, ...patch }) });
const one = (task, more = {}) => ({ tasks: [task, others], ...named(task), ...more });
const detail = (task, patch) => ({ ...task, detail: { ...task.detail, ...patch } });
const shipped = data.alreadyShipped.detail;
const notAsked = { state: "not_asked", result: null, answeredAt: null, reasonCode: null, reasonText: null };
const radish = task => ({ ...task, products: [{ ...task.products[0], productName: "무안 햇양파 5kg" }] });
/** 지금 서버는 배지 종류와 상세의 값을 주지 않는다. */
const old = task => ({ ...task, badgeKind: undefined, detail: undefined, deadline: undefined });
export const scenes = {
  "supply-changed": one(data.supplyChanged),
  "supply-removed": one(data.supplyRemoved),
  "supply-requested": one(data.supplyRequested),
  "supply-changed-server": one(old(data.supplyChanged)),
  "supply-removed-server": one(old(data.supplyRemoved)),
  "connection-option": one(data.connectionRenamed),
  "connection-long": one(data.connectionLong),
  "connection-first-seen": one(detail(data.connectionRenamed, { connectionCheck: { reason: "first_seen", productName: { before: null, now: "상주 반건시 선물세트 1kg" }, optionName: { before: null, now: "반건시 / 1kg" } } })),
  // 가운데 목록에서 줄을 눌러 연다.
  "connection-removed": { path: "/", open: ".task-row[href*='task=sale']", api: listApi, items: [deadlineRow, data.productRemovedRow, cancelRow, lowStockRow, unlinkedSaleRow], tasks: [tasks.deadline, data.productRemoved] },
  "stock-check": one(data.stockCheck, { inventory: data.pausedInventory(38) }),
  "stock-check-minus": one(data.stockCheck, { inventory: data.pausedInventory(-2) }),
  "stock-discrepancy": one(data.stockDiscrepancy, { inventory: data.minusInventory, ...named(data.stockDiscrepancy, { optionCount: 2 }) }),
  "tracking-format": one(data.trackingFormat),
  "tracking-duplicate": one(data.trackingDuplicate),
  "tracking-apply": one(data.trackingApply),
  "cancel-while-sending": one(data.cancelWhileSending),
  "already-shipped": one(data.alreadyShipped),
  "already-shipped-dispatched": one(detail({ ...data.alreadyShipped, deadline: null, dueAt: null, urgent: false, state: "열림" }, { marketplaceDispatched: true, supplierAnswer: notAsked, shipment: { ...shipped.shipment, receivedAt: kst(24, "12:30") } })),
  "canceled-shipment": one(data.canceledShipment),
  "claim-check-cancel": one(data.claimCheckCancel, { claim: data.claimRead, order: data.orderRead("CLAIM_REQUESTED_CANCEL") }),
  "claim-check-exchange": one(data.claimCheckExchange, { claim: data.claimRead, order: data.orderRead("COMPLETED_EXCHANGE") }),
  // 지금 서버처럼 클레임과 재고를 읽지 못하는 때.
  "claim-check-unread": one(data.claimCheckExchange),
  "stock-discrepancy-unread": one(data.stockDiscrepancy, { inventory: null }),
  "cancel-stopped-shipping": one({ ...cancelStopped, deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-26", at: null } } }),
  "several": { tasks: [soldOutTask, data.canceledShipment, returnChecked].map(radish), ...named(radish(soldOutTask)) },
  // 보던 할 일이 다시 확인한 뒤 없어짐. 목록 위의 글이 보이고 PC에서는 첫 줄이 열린다. 휴대폰은 저절로 열지 않으므로 줄을 먼저 누른다(select).
  "task-gone": { path: "/", whole: true, select: "a.task-row", api: goneApi, open: ".task-list-recheck button" },
};
/** 처음에는 두 상품의 할 일을 주고, 첫 상품의 일은 다음 확인부터 주지 않는다. */
async function goneApi(page) {
  const live = await listApi(page, { items: [deadlineRow, cancelRow], tasks: [tasks.deadline, tasks.soldOut(3)], unknownRow: true });
  let asked = 0;
  await page.route("**/v1/home/summary", route => {
    if (asked++) Object.assign(live, { snapshot: "snapshot-gone", items: [cancelRow], tasks: [tasks.soldOut(3)], unknownRow: false });
    return route.fallback();
  });
}
/** 장면의 자료를 붙인다. */
export const attach = (page, { api = kindApi, ...scene }) => api(page, scene);
