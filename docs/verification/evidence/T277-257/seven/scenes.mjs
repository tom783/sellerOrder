// 확정 그림이 없는 일곱 종류의 장면. 자료는 모두 합성이다(tests/e2e/task-followup-data.ts). 이름과 값은 모양이 같은 종류의 그림을 따랐다.
import { claimCheckExchange, claimRead, orderRead } from "../../../../../tests/e2e/task-check-data.ts";
import { detailProduct, lowStock, others } from "../../../../../tests/e2e/task-detail-data.ts";
import * as data from "../../../../../tests/e2e/task-followup-data.ts";
import { kindApi } from "../../../../../tests/e2e/task-kind-data.ts";
const named = task => ({ product: detailProduct({ name: task.products[0].productName, thumbnailUrl: null }) });
const one = (task, more = {}) => ({ tasks: [task, others], ...named(task), ...more });
const persimmon = task => ({ ...task, products: data.collectionNotice.products });
export const scenes = {
  "stock-sold-out": one(data.stockSoldOut, { inventory: data.emptyInventory }),
  "stock-sold-out-ordered": one(data.stockSoldOut, { inventory: data.emptyOrdered }),
  "stock-sold-out-unset": one(data.stockSoldOut, { inventory: data.emptyUnset }),
  "partner-sold-out": one(data.partnerSoldOut),
  "both-sold-out": one(data.bothSoldOut, { inventory: data.emptyInventory }),
  "resume-notice": one(data.resumeNotice),
  "collection-notice": one(data.collectionNotice, { claim: data.collecting }),
  // R448의 두 글이 다 있는 때.
  "collection-notice-again": one(data.collectionNoticeAgain, { claim: data.collecting }),
  "collection-delayed": one(data.collectionDelayed, { claim: data.collecting }),
  "send-back": one(data.sendBack),
  "send-back-own": one(data.sendBackOwn, { order: orderRead("COMPLETED_EXCHANGE", { recipient: { name: null, notCollected: true } }) }),
  "exchange-stopped": one(data.exchangeStopped, { claim: claimRead, order: orderRead("COMPLETED_EXCHANGE") }),
  "exchange-none": one(data.exchangeNone, { claim: claimRead, order: orderRead("COMPLETED_EXCHANGE") }),
  "several": { tasks: [data.partnerSoldOut, data.collectionDelayed, data.sendBack].map(persimmon), ...named(data.collectionNotice), claim: data.collecting },
  // R448의 "다시 확인하기". 재고나 주문만 읽지 못한 때다.
  "low-stock-unread": one(lowStock, { inventory: null }),
  "claim-check-unread": one(claimCheckExchange, { claim: claimRead }),
  // 지금 서버의 모양. 종류, 배지, 상세의 값이 없다.
  "stock-sold-out-server": one({ ...data.stockSoldOut, taskKind: undefined, stockCauses: undefined, badgeKind: undefined, deadline: undefined }),
  "send-back-server": one({ ...data.sendBack, badgeKind: undefined, detail: undefined, deadline: undefined, processingAction: "claim_confirmation" }),
};
/** 장면의 자료를 붙인다. */
export const attach = (page, scene) => kindApi(page, scene);
