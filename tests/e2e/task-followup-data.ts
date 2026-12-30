import { fixtureProductId } from "./fixtures.ts";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../apps/web/app/_shell/trade-api.generated.ts";
import { inventory, kst, task } from "./task-detail-data.ts";
import { claimTarget, due, order, product, toss, urgent } from "./task-kind-data.ts";
import { claimCheckExchange } from "./task-check-data.ts";

/** 확정 그림이 없는 종류의 상세(T277-257)의 합성 할 일. 값은 모양이 같은 종류의 그림을 따른 것이고 실제 주문이나 공급처, 송장번호가 아니다. */
type S = components["schemas"];
type Inventory = trade["schemas"]["OptionInventory"];
const option = { target: { kind: "sale_option", id: `option-${fixtureProductId(1)}`, salesSourceId: null, listingIdentity: null } } as const;
const gangwon = { supplierId: "supplier-6", name: "강원예시식품" }, tongyeong = { supplierId: "supplier-3", name: "통영예시수산" }, sangju = { supplierId: "supplier-4", name: "상주예시농원" };

const soldOut = { ...option, group: "stock_claim", taskKind: "inventory_out_of_stock", badgeKind: "out_of_stock", processingAction: "inventory_out_of_stock", deadline: null, reason: "재고가 없는 상품을 확인해 주세요." } as const;
export const stockSoldOut = task("stock-sold-out", { ...soldOut, stockCauses: ["own"], products: [product("문경 오미자청 1L", "오미자청 / 1L")] });
export const partnerSoldOut = task("partner-sold-out", { ...soldOut, ...urgent, ...due("shipping", 24, "17:00"), stockCauses: ["trading_partner"], products: [product("강릉 찰옥수수", "찰옥수수 / 10개")],
  detail: { supplier: gangwon, waitingOrderCount: 2, earliestShippingDeadline: { precision: "datetime", date: "2026-12-24", at: kst(24, "17:00") } } });
/** 기다리는 주문이 없으면 급하지 않다. */
export const partnerSoldOutIdle = task("partner-sold-out-idle", { ...partnerSoldOut, id: "partner-sold-out-idle", urgent: false, state: "열림", deadline: null, dueAt: null, detail: { supplier: gangwon, waitingOrderCount: 0, earliestShippingDeadline: null } });
export const bothSoldOut = task("both-sold-out", { ...partnerSoldOut, id: "both-sold-out", stockCauses: ["own", "trading_partner"] });
/** 재고 0개. 추천은 목표에서 지금 재고와 넣어 둔 발주를 뺀 값이다. */
export const emptyInventory: Inventory = { ...inventory, quantity: 0, stockStatus: "out_of_stock", recommendation: { ...inventory.recommendation, quantity: 30, currentStock: 0 } };
export const emptyOrdered: Inventory = { ...emptyInventory, hasOpenReplenishment: true, recommendation: { ...emptyInventory.recommendation!, quantity: 0, pendingInbound: 30 } };
/** 안전재고도 목표도 정하지 않음(TRN-STOCK-28). */
export const emptyUnset: Inventory = { ...emptyInventory, safetyStock: null, targetStock: null, recommendation: null };

const claim = { ...toss, group: "stock_claim", category: "클레임", reason: "클레임 처리를 확인해 주세요." } as const;
export const resumeNotice = task("resume-notice", { ...claim, ...order, ...urgent, ...due("shipping", 24, "17:00"), badgeKind: "cancel_check", processingAction: "shipment_resume_notice", claim: { type: "cancel", shipped: false },
  products: [product("제주 한라봉 2kg", "한라봉 / 2kg")], reason: "공급처에 다시 보내 달라고 알려 주세요.",
  detail: { orderNumber: "TS-100281", supplier: tongyeong, claimTask: "shipment_resume_notice", claimId: "claim-1", claimState: "고객철회됨", sentOutsideConnection: true } });
const returning = { ...claim, ...claimTarget, ...due("return_claim", 26, "18:00"), badgeKind: "return_check", processingAction: "claim_confirmation", claim: { type: "return", shipped: true } } as const;
const persimmon = { products: [product("상주 곶감 1kg", "곶감 / 1kg")] };
export const collectionNotice = task("collection-notice", { ...returning, ...persimmon, detail: { orderNumber: "TS-100219", supplier: sangju, claimTask: "collection_notice", claimState: "판매자회수안내대기", sentOutsideConnection: false, priorReturn: null } });
/** 알리는 글이 둘 다 있는 회수 안내(R448). 앞 반품을 받은 곳은 지금 공급처와 다를 수 있다. */
export const collectionNoticeAgain = task("collection-notice-again", { ...collectionNotice, id: "collection-notice-again", detail: { ...collectionNotice.detail, sentOutsideConnection: true, priorReturn: { claimType: "return", supplier: gangwon } } });
export const collectionDelayed = task("collection-delayed", { ...returning, ...persimmon, ...urgent, ...due("exchange_claim", 24, "18:00"), badgeKind: "exchange_check", claim: { type: "exchange", shipped: true },
  detail: { orderNumber: "TS-100222", supplier: sangju, claimTask: "collection_delayed", claimState: "회수진행", priorReturn: { claimType: "exchange" } } });
export const sendBack = task("send-back", { ...claim, ...order, deadline: null, badgeKind: "return_check", processingAction: "send_back_to_customer", claim: { type: "return", shipped: true }, products: [product("영광 굴비 10마리", "굴비 / 10마리")], reason: "회수한 물건을 고객에게 돌려보내 주세요.",
  detail: { orderNumber: "TS-100284", supplier: tongyeong, claimTask: "send_back_to_customer", claimId: "claim-2", claimState: "고객철회됨", recipientMasked: true } });
/** 판매자가 직접 받은 물건. 공급처가 없다. */
export const sendBackOwn = task("send-back-own", { ...sendBack, id: "send-back-own", badgeKind: "exchange_check", claim: { type: "exchange", shipped: true }, detail: { orderNumber: "TS-100285", claimTask: "send_back_to_customer", claimId: "claim-2", claimState: "거부완료", recipientMasked: false } });
/** 재발송을 보내기 전의 교환. */
export const exchangeStopped = task("exchange-stopped", { ...claimCheckExchange, id: "exchange-stopped", detail: { orderNumber: "TS-100277", claimTask: "claim_check", replacement: "stopped" } });
export const exchangeNone = task("exchange-none", { ...exchangeStopped, id: "exchange-none", detail: { ...exchangeStopped.detail, replacement: "none" } });

/** 계약의 Claim 가운데 회수에서 읽는 값. */
export const collecting = { revision: 2, orderItemId: "order-1", collectionTracking: { carrierCode: "예시택배", trackingNumber: "123456789057", validationState: "통과", validationErrors: [], source: "seller", receivedAt: kst(24, "09:20"), confirmedAt: null } satisfies S["Tracking"] };
