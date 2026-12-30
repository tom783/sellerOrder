import { fixtureProductId } from "./fixtures.ts";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import type { components as trade } from "../../apps/web/app/_shell/trade-api.generated.ts";
import { inventory, kst, task } from "./task-detail-data.ts";
import { answer, claimTarget, due, order, product, toss, urgent } from "./task-kind-data.ts";

/** 확인할 일의 상세(T277-257)의 합성 할 일. 값은 확정 그림과 같고 실제 주문이나 공급처, 송장번호가 아니다. */
type S = components["schemas"];
const option = { target: { kind: "sale_option", id: `option-${fixtureProductId(1)}`, salesSourceId: null, listingIdentity: null } } as const;
const by26 = { waitingOrderCount: 2, earliestShippingDeadline: { precision: "date", date: "2026-12-26", at: null } } as const;
const gangwon = { supplierId: "supplier-6", name: "강원예시식품" }, tongyeong = { supplierId: "supplier-3", name: "통영예시수산" };
const parcel = (trackingNumber: string, time: string, patch: Partial<S["HomeTaskShipment"]> = {}): S["HomeTaskShipment"] =>
  ({ carrierCode: "예시택배", trackingNumber, receivedAt: kst(24, time), shipmentRevision: 1, orderRevision: 1, source: "portal", ...patch });

const link = { connectionId: "connection-1", linkId: "link-1" };
export const supplyChanged = task("supply-changed", { ...option, group: "connection_inventory", taskKind: "supply_product_reconfirmation", badgeKind: "supply_product_changed", processingAction: "supply_product_reconfirmation", deadline: null,
  products: [product("강릉 찰옥수수", "찰옥수수 / 10개")], reason: "거래처 상품이 바뀐 것을 확인해 주세요.",
  detail: { supplier: gangwon, ...by26, supplyLink: { ...link, quantityMultiplier: 1, changes: [{ before: "1팩 10개", now: "1팩 5개" }] } } });
export const supplyRemoved = task("supply-removed", { ...option, group: "connection_inventory", taskKind: "supply_connection_removed", badgeKind: "supply_connection_removed", processingAction: "supply_connection_removed", deadline: null,
  products: [product("봉평 메밀국수 800g", "메밀국수 / 800g")], reason: "거래처 상품 연결을 확인해 주세요.",
  detail: { supplier: gangwon, ...by26, waitingOrderCount: 3, supplyLink: { ...link, unlinkedAt: kst(24, "11:20"), unlinkedBy: "trading_partner", requestedAt: null } } });
export const supplyRequested = task("supply-requested", { ...supplyRemoved, id: "supply-requested", detail: { ...supplyRemoved.detail, supplyLink: { ...supplyRemoved.detail!.supplyLink!, requestedAt: kst(24, "14:20") } } });

const listed = { kind: "listing_connection", id: null, salesSourceId: "source-1", listingIdentity: { kind: "external_product_id", externalProductId: "item-3", productNameRaw: null, optionText: "반건시 / 1kg" } } as const;
export const connectionRenamed = task("connection-renamed", { ...toss, target: listed, group: "connection_inventory", badgeKind: "connection_check", processingAction: "mapping", deadline: null,
  products: [product("상주 곶감 1kg", "곶감 / 1kg")], reason: "판매와 상품의 연결을 확인해 주세요.",
  detail: { ...by26, waitingOrderCount: 1, connectionCheck: { reason: "renamed", optionName: { before: "곶감 / 1kg", now: "반건시 / 1kg" } } } });
const longBefore = "[산지직송] 해남 황토밭 꿀고구마 3kg 한입·중·특상 크기 혼합 가정용 못난이 포함 선물 상자 포장 가능 당일 수확 무료배송";
export const connectionLong = task("connection-long", { ...connectionRenamed, id: "connection-long", products: [product(longBefore, "특상 / 3kg")],
  detail: { ...by26, waitingOrderCount: 1, connectionCheck: { reason: "renamed", productName: { before: longBefore, now: longBefore.replace("당일 수확", "당일 발송") } } } });
/** 연결된 내 상품이 삭제됨. 상품이 없어 이름은 판매처 상품명이다. */
export const productRemoved = task("product-removed", { ...connectionRenamed, id: "product-removed", relation: "unlinked_sale", products: [],
  listing: { salesSourceId: "source-1", listingIdentity: listed.listingIdentity, productName: "상주 반건시 선물세트 1kg", optionName: "반건시 / 1kg" },
  detail: { ...by26, waitingOrderCount: 1, connectionCheck: { reason: "product_removed", previousProduct: { productName: "상주 곶감 1kg", optionName: "곶감 / 1kg" } } } });
export const productRemovedRow: S["HomeTaskRow"] = { id: "row-product-removed", kind: "unlinked_sale", group: "connection_inventory", displayName: productRemoved.listing!.productName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null,
  taskId: productRemoved.id, target: productRemoved.target, processingAction: "mapping", optionName: "반건시 / 1kg", badge: { kind: "connection_check", multipleKinds: false, deadline: null } };

export const stockCheck = task("stock-check", { ...option, group: "connection_inventory", taskKind: "inventory_reconfirmation", badgeKind: "stock_check", processingAction: "inventory_reconfirmation", deadline: null,
  products: [product("문경 오미자청 1L", "오미자청 / 1L")], reason: "재고 수량을 확인해 주세요." });
export const stockDiscrepancy = task("stock-discrepancy", { ...option, group: "connection_inventory", taskKind: "inventory_discrepancy", badgeKind: "stock_discrepancy", processingAction: "inventory_discrepancy", deadline: null,
  products: [product("보성 녹차 티백", "녹차 티백 / 50개입")], reason: "재고가 맞지 않는 상품을 확인해 주세요." });
type Inventory = trade["schemas"]["OptionInventory"];
/** 다시 켠 뒤 수량을 확인하기 전의 재고. */
export const pausedInventory = (previousQuantity: number): Inventory => ({ ...inventory, managementState: "reconfirmation_required", quantity: null, previousQuantity, stockStatus: "unknown", recommendation: null });
export const minusInventory: Inventory = { ...inventory, quantity: -3, stockStatus: "out_of_stock", recommendation: null };

const tracking = { ...order, ...toss, category: "송장", badgeKind: "tracking_check", processingAction: "tracking_input", reason: "송장을 확인해 주세요.", orderedAt: kst(23, "10:12") } as const;
export const trackingFormat = task("tracking-format", { ...tracking, ...urgent, ...due("shipping", 24, "17:00"), group: "shipping_deadline", products: [product("횡성 한우 국거리 300g", "한우 국거리 / 300g")],
  detail: { orderNumber: "TS-100258", supplier: gangwon, shipment: parcel("12345678901", "13:40"), trackingIssue: { reason: "format", sentBy: "connected_supplier", duplicates: [] } } });
export const trackingDuplicate = task("tracking-duplicate", { ...tracking, ...due("shipping", 26, null), group: "other", products: [product("통영 건멸치 1kg", "건멸치 / 1kg")],
  detail: { orderNumber: "TS-100260", supplier: tongyeong, shipment: parcel("123456789013", "11:32"), trackingIssue: { reason: "duplicate", sentBy: "unregistered_supplier", duplicates: [{ orderItemId: "order-2", orderNumber: "TS-100254", uploaded: true }] } } });
/** 연결 전에 파일로 전한 발주의 송장. 지금 연결된 공급처지만 앱이 요청하지 않았다(T277-289). */
export const trackingOutside = task("tracking-outside", { ...trackingFormat, id: "tracking-outside", detail: { ...trackingFormat.detail, trackingIssue: { reason: "format", sentBy: "unregistered_supplier", duplicates: [] }, sentOutsideConnection: true } });
/** 송장 확인에서 계약이 함께 줄 수 있는 두 값(API.md §23). 마지막은 앱으로 알릴 수 없다는 설명이 보이는지다. */
export const trackingPaths = ([["connected_supplier", false, false], ["unregistered_supplier", true, true], ["unregistered_supplier", false, false], [null, null, false], ["seller", undefined, false], ["unregistered_supplier", undefined, false]] as const)
  .flatMap(([sentBy, outside, noted]) => (["format", null] as const).map(reason => [`${sentBy} ${outside} ${reason}`, task("tracking-path", { ...trackingFormat, id: "tracking-path",
    detail: { ...trackingFormat.detail, trackingIssue: { reason, sentBy, duplicates: reason && [] }, ...(outside === undefined ? {} : { sentOutsideConnection: outside }) } }), noted] as const));
export const trackingApply = task("tracking-apply", { ...tracking, ...due("shipping", 26, null), group: "other", badgeKind: "tracking_apply_check", processingAction: "tracking_confirmation", reason: "송장 반영을 확인해 주세요.",
  products: [product("나주 도라지배즙 30포", "도라지배즙 / 30포")], detail: { orderNumber: "TS-100263", supplier: gangwon, shipment: parcel("123456789024", "10:58", { uploadedAt: kst(24, "11:05") }) } });

const cancel = { ...claimTarget, ...toss, ...urgent, group: "stock_claim", category: "클레임", badgeKind: "cancel_check", processingAction: "claim_confirmation", reason: "클레임 처리를 확인해 주세요." } as const;
const cancelDue = due("cancel_claim", 24, "17:30");
export const cancelWhileSending = task("cancel-while-sending", { ...cancel, ...cancelDue, claim: { type: "cancel", shipped: false }, products: [product("해남 꿀고구마 3kg", "특상 / 3kg")],
  detail: { orderNumber: "TS-100243", supplier: { supplierId: "supplier-2", name: "해남예시농산" }, supplierAnswer: null, claimTask: "cancel_while_sending", claimState: "감지됨" } });
export const alreadyShipped = task("already-shipped", { ...cancel, ...cancelDue, claim: { type: "cancel", shipped: true }, products: [product("제주 은갈치 손질 4토막", "손질 은갈치 / 4토막")],
  detail: { orderNumber: "TS-100266", supplier: tongyeong, supplierAnswer: answer({ result: "already_shipped", answeredAt: kst(24, "13:10") }), claimTask: "already_shipped", claimState: "출고됨", shipment: parcel("123456789035", "13:10"), marketplaceDispatched: false } });
export const canceledShipment = task("canceled-shipment", { ...cancel, ...order, processingAction: "canceled_shipment", deadline: null, claim: { type: "cancel", shipped: true }, products: [product("통영 생굴 1kg", "생굴 / 1kg")],
  detail: { orderNumber: "TS-100268", supplier: tongyeong, claimTask: "canceled_shipment", claimId: "claim-1", shipment: parcel("123456789046", "10:20") } });
export const claimCheckCancel = task("claim-check-cancel", { ...cancel, urgent: false, state: "열림", ...due("cancel_claim", 26, "18:00"), claim: { type: "cancel", shipped: false }, products: [product("제주 한라봉 2kg", "한라봉 / 2kg")],
  detail: { orderNumber: "TS-100271", claimTask: "claim_check", claimState: "감지됨" } });
export const claimCheckExchange = task("claim-check-exchange", { ...cancel, urgent: false, state: "열림", badgeKind: "exchange_check", deadline: null, claim: { type: "exchange", shipped: true }, products: [product("영광 굴비 10마리", "굴비 / 10마리")],
  detail: { orderNumber: "TS-100277", supplier: tongyeong, claimTask: "claim_check", replacement: "shipped" } });
/** 계약의 Claim 가운데 상세가 읽는 값. rawState는 클레임 줄의 상태라 주문의 상태와 이름표가 다르다. */
export const claimRead = { rawState: "DELIVERING", observedAt: kst(24, "12:10"), orderItemId: "order-7", reason: "", collectionTracking: null };
/** 계약의 OrderItem 가운데 상세가 읽는 값과, 읽으면 안 되는 받는 사람. */
export const orderRead = (rawState: string, patch: object = {}) => ({ id: "order-7", rawState, stateRecognized: true, lastCheckedAt: kst(24, "13:50"), recipient: { name: "합성 받는이", phone: "010-0000-0000", address1: "합성 주소", notCollected: false, masked: false }, ...patch });
