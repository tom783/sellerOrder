import type { components } from "../../../../apps/web/app/_shell/api.generated.ts";
import { order } from "./work-read.ts";

type S = components["schemas"];
// 발송 확인의 응답 자료(T277-276). 계약 시험과 웹 확인 시험이 같은 응답을 쓴다. 값은 모두 합성이다.
export const checkedAt = "2026-12-24T01:00:00Z", nextAt = "2026-12-24T07:00:00Z";
export const observed: S["ObservedTracking"] = { carrierCode: "CJ대한통운", trackingNumber: "123-456" };
export const shipCheckDetail: S["HomeTaskShipCheck"] = { stage: "asking", reason: "tracking_only", tracking: observed, trackingGone: false, marketplaceState: "PAID", marketplaceCheckedAt: checkedAt,
  shippingDeadline: { precision: "date", date: "2026-12-24", at: null }, orderRevision: 3 };
export const shipCheckTask: S["HomeTask"] = { id: "task-ship-check", processingAction: "ship_check", taskKind: "ship_check", target: { kind: "order_item", id: "order-1", salesSourceId: null, listingIdentity: null },
  category: "발주·상품", group: "other", urgent: false, relation: "product", products: [{ productId: "p1", productName: "사과", salesOptionId: "o1", optionName: "3kg" }], state: "열림", dueAt: nextAt,
  deadline: { kind: "dispatch_schedule", when: { precision: "datetime", date: "2026-12-24", at: nextAt } }, badgeKind: "ship_check", reason: "이미 보냈는지 확인해 주세요.", affectedCount: 1, actions: [],
  detail: { orderNumber: "2026122400001", shipCheck: shipCheckDetail } };
/** 저장하지 못한 "이미 보냈어요"로 다시 묻는데 송장이 사라진 할 일(R452). */
export const unsavedShipCheckTask: S["HomeTask"] = { ...shipCheckTask, id: "task-ship-check-unsaved", detail: { orderNumber: "2026122400001", shipCheck: { ...shipCheckDetail, reason: "shipped_answer_unsaved", trackingGone: true } } };
export const listing: S["HomeTaskListing"] = { salesSourceId: "source-1", listingIdentity: { kind: "external_product_id", externalProductId: "sale-1", productNameRaw: null, optionText: "3kg" }, productName: "제주 감귤", optionName: "3kg" };
export const unlinkedShipCheckTask: S["HomeTask"] = { ...shipCheckTask, id: "task-ship-check-unlinked", relation: "unlinked_order", products: [], listing, dueAt: "2026-12-24T14:59:59.999Z",
  deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-24", at: null } } };
export const unlinkedOrderRow: S["HomeTaskRow"] = { id: "row-unlinked-order", kind: "unlinked_order", group: "other", displayName: "제주 감귤", representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 2, urgent: false,
  sortRevenue: null, optionName: "3kg", listing, badge: { kind: "ship_check", multipleKinds: false, deadline: null } };
export const unknownRecipient: S["RecipientView"] = { masked: false, name: null, phone: null, phoneKind: null, postalCode: null, address1: null, address2: null, maskAt: null };
export const askingOrder = { ...order, rawState: "PAID", fulfillmentState: "발주대기", closedByMarketplace: null, closedByShipCheck: null, shipCheck: { stage: "asking", reason: "tracking_only", tracking: observed, trackingGone: false } } satisfies S["OrderItem"];
export const answeredOrder = { ...askingOrder, fulfillmentState: "발송처리완료", shipCheck: null, closedByShipCheck: { answeredAt: checkedAt },
  tracking: { carrierCode: "CJ대한통운", trackingNumber: "123-456", validationState: "미검증", validationErrors: [], source: "marketplace", receivedAt: checkedAt, confirmedAt: null } } satisfies S["OrderItem"];
