// 확정 그림이 없는 일곱 종류의 장면. 자료는 모두 합성이다(tests/e2e/task-followup-data.ts). 이름과 값은 모양이 같은 종류의 그림을 따랐다.
import { claimCheckExchange, claimRead, connectionRenamed, orderRead, trackingOutside } from "../../../../../tests/e2e/task-check-data.ts";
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
  // 연결로 보낸 발주가 아닌 송장 확인(T277-289).
  "tracking-outside": one(trackingOutside),
  "several": { tasks: [data.partnerSoldOut, data.collectionDelayed, data.sendBack].map(persimmon), ...named(data.collectionNotice), claim: data.collecting },
  // R447. 판매처의 옵션이 없어졌다.
  "option-gone": one({ ...connectionRenamed, detail: { ...connectionRenamed.detail, connectionCheck: { reason: "renamed", optionName: { before: "곶감 / 1kg", now: "" } } } }),
  // R448의 "다시 확인하기". 재고나 주문만 읽지 못한 때다.
  "low-stock-unread": one(lowStock, { inventory: null }),
  "claim-check-unread": one(claimCheckExchange, { claim: claimRead }),
  // 지금 서버의 모양(T277-228). 배지 종류와 기한은 있고 상세의 값과 재고를 읽는 길이 없다. 까닭은 그 서버의 글이다.
  "stock-sold-out-server": one({ ...data.stockSoldOut, reason: "재고 품절을 확인해 주세요." }, { inventory: null, noInventory: true }),
  "partner-sold-out-server": one({ ...data.partnerSoldOut, detail: undefined, reason: "재고 품절을 확인해 주세요." }),
  "both-sold-out-server": one({ ...data.bothSoldOut, detail: undefined, reason: "재고 품절을 확인해 주세요." }, { inventory: null, noInventory: true }),
  "collection-notice-server": one({ ...data.collectionNotice, detail: undefined, reason: "클레임 처리를 확인해 주세요." }),
};
/** 장면의 자료를 붙인다. */
export const attach = (page, scene) => kindApi(page, scene);
