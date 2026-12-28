import type { components } from "../../../../apps/web/app/_shell/api.generated.ts";

type S = components["schemas"];
// 클레임이 끝난 뒤의 두 할 일(T277-168). 계약 시험과 웹 확인 시험이 같은 응답을 쓴다.
export const followupProduct = { productId: "p1", productName: "사과", salesOptionId: "o1", optionName: "3kg" };
export const followupSupplier = { supplierId: "s1", name: "합성 공급처" } satisfies S["HomeTaskSupplier"];
const base = { target: { kind: "order_item", id: "order-1", salesSourceId: null, listingIdentity: null }, category: "클레임", group: "stock_claim", urgent: false, relation: "product", products: [followupProduct],
  state: "열림", affectedCount: 1, actions: [] } satisfies Partial<S["HomeTask"]>;
export const resumeNotice: S["HomeTask"] = { ...base, id: "task-resume", processingAction: "shipment_resume_notice", badgeKind: "cancel_check", claim: { type: "cancel", shipped: false }, reason: "공급처에 다시 보내 달라고 알려 주세요.",
  dueAt: "2026-12-24T14:59:59Z", deadline: { kind: "shipping", when: { precision: "date", date: "2026-12-24", at: null } },
  detail: { orderNumber: "1", claimId: "claim-1", claimTask: "shipment_resume_notice", claimState: "고객철회됨", supplier: followupSupplier, sentOutsideConnection: false } };
export const sendBack: S["HomeTask"] = { ...base, id: "task-send-back", processingAction: "send_back_to_customer", badgeKind: "return_check", claim: { type: "return", shipped: true }, reason: "회수한 물건을 고객에게 돌려보내 주세요.", dueAt: null, deadline: null,
  detail: { orderNumber: "1", claimId: "claim-2", claimTask: "send_back_to_customer", claimState: "거부완료", supplier: followupSupplier, recipientMasked: false } };

export const exchangeCheck: S["HomeTask"] = {
  ...base, id: "task-exchange-check", processingAction: "claim_confirmation", badgeKind: "exchange_check", claim: { type: "exchange", shipped: true },
  reason: "클레임 확인 필요", target: { ...base.target, kind: "claim", id: "claim-3" }, dueAt: null, deadline: null,
  detail: { orderNumber: "1", claimId: "claim-3", claimTask: "claim_check", claimState: "재발송대기", replacement: "none" },
};

export const exchangeTrackingInput: S["HomeTask"] = {
  ...base, id: "task-exchange-tracking", processingAction: "self_ship_tracking_required", taskKind: "self_ship_tracking_required", badgeKind: "tracking_input",
  category: "송장", group: "other", reason: "직접 출고 · 송장 입력 필요", dueAt: null, deadline: null,
  detail: { orderNumber: "1", exchangeEndedDifferently: true },
};
