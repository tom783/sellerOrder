import type { Page } from "@playwright/test";
import type { components } from "../../apps/web/app/_shell/api.generated.ts";
import { fixtureProductId, problem } from "./fixtures.ts";
import { detailApi, kst, now, summary, task, type Scene } from "./task-detail-data.ts";

/** 종류별 상세(T277-252)의 합성 할 일. 새 필드를 주는 서버(T277-228)의 응답 모양이고 값은 확정 그림과 같다. 실제 주문이나 공급처가 아니다. */
type S = components["schemas"];
type Task = S["HomeTask"];
export const due = (kind: S["HomeTaskDeadline"]["kind"], day: number, time: string | null): Pick<Task, "deadline" | "dueAt"> => ({
  deadline: { kind, when: { precision: time ? "datetime" : "date", date: `2026-12-${day}`, at: time && kst(day, time) } }, dueAt: kst(day, time ?? "15:00") });
export const product = (productName: string, optionName: string | null, orderCount: number | null = 1, productId = fixtureProductId(1)) => ({ productId, productName, salesOptionId: optionName && `option-${productId}`, optionName, orderCount });
export const toss = { salesChannels: [{ salesSourceId: "source-1", name: "토스쇼핑" }] };
export const urgent = { urgent: true, state: "긴급" } as const;
export const order = { target: { kind: "order_item", id: "order-1", salesSourceId: null, listingIdentity: null } } as const;
export const claimTarget = { target: { kind: "claim", id: "claim-1", salesSourceId: null, listingIdentity: null } } as const;
export const answer = (patch: Partial<S["HomeTaskSupplierAnswer"]>): S["HomeTaskSupplierAnswer"] => ({ state: "answered", result: null, answeredAt: null, reasonCode: null, reasonText: null, ...patch });

export const soldOutTask = task("sold-out", { ...order, ...toss, ...urgent, ...due("shipping", 24, "17:00"), group: "stock_claim", badgeKind: "out_of_stock", processingAction: "supplier_resolution", orderedAt: kst(23, "10:12"),
  products: [product("성주 참외 가정용 2kg", "가정용 / 2kg")], reason: "품절 상품의 발주를 확인해 주세요.",
  detail: { orderNumber: "TS-100238", supplier: { supplierId: "supplier-1", name: "성주예시농원" }, supplierAnswer: answer({ result: "out_of_stock", answeredAt: kst(24, "13:20"), reasonCode: "sold_out" }) } });
const cancel = { ...claimTarget, ...toss, ...urgent, ...due("cancel_claim", 24, "17:30"), group: "stock_claim", category: "클레임", badgeKind: "cancel_block", processingAction: "claim_confirmation", claim: { type: "cancel", shipped: false }, reason: "클레임 처리를 확인해 주세요." } as const;
export const cancelStopped = task("cancel-stopped", { ...cancel, products: [product("해남 꿀고구마 3kg", "특상 / 3kg")],
  detail: { orderNumber: "TS-100243", supplier: { supplierId: "supplier-2", name: "해남예시농산" }, supplierAnswer: answer({ result: "stopped", answeredAt: kst(24, "13:05") }), claimState: "판매처처리가능" } });
export const cancelSelfShip = task("cancel-self-ship", { ...cancel, products: [product("영주 부사 사과 5kg", "부사 사과 / 5kg")],
  detail: { orderNumber: "TS-100247", supplierAnswer: answer({ state: "self_ship" }), claimState: "판매자확인필요" } });
/** "아직 안 보냈어요"라고 답한 뒤. */
export const cancelSelfShipKept = task("cancel-self-ship-kept", { ...cancelSelfShip, id: "cancel-self-ship-kept", detail: { ...cancelSelfShip.detail, claimState: "판매처처리가능" } });
export const cancelUndelivered = task("cancel-undelivered", { ...cancel, products: [product("통영 건멸치 1kg", "건멸치 / 1kg")],
  detail: { orderNumber: "TS-100249", supplier: { supplierId: "supplier-3", name: "통영예시수산" }, supplierAnswer: answer({ state: "needs_delivery" }), claimState: "판매자전달대기" } });
export const cancelBeforeOrder = task("cancel-before-order", { ...cancel, products: [product("해남 꿀고구마 3kg", "특상 / 3kg")], detail: { orderNumber: "TS-100244", supplierAnswer: answer({ state: "before_order" }), claimState: "판매처처리가능" } });
/** 공급처가 기한까지 답하지 않음(TRN-CAN-06). 기한 전에는 할 일이 없다. */
export const cancelUnanswered = task("cancel-unanswered", { ...cancelStopped, id: "cancel-unanswered", detail: { ...cancelStopped.detail, supplierAnswer: answer({ state: "waiting" }), claimState: "판매자확인필요" } });
/** 미가입 공급처에 전하지 않은 채 기한이 지남(TRN-CAN-27). */
export const cancelUndeliveredLate = task("cancel-undelivered-late", { ...cancelUndelivered, id: "cancel-undelivered-late", detail: { ...cancelUndelivered.detail, claimState: "판매자확인필요" } });
export const returnChecked = task("return-checked", { ...claimTarget, ...toss, ...due("return_claim", 26, "18:00"), group: "stock_claim", category: "클레임", badgeKind: "return_check", processingAction: "claim_confirmation", claim: { type: "return", shipped: true },
  products: [product("상주 곶감 1kg", "곶감 / 1kg")], reason: "클레임 처리를 확인해 주세요.",
  detail: { orderNumber: "TS-100219", supplier: { supplierId: "supplier-4", name: "상주예시농원" }, claimState: "판매처처리대기", inspection: { state: "checked", result: "이상", photoCount: 2, checkedAt: kst(24, "11:40") } } });
export const exchangeChecked = task("exchange-checked", { ...returnChecked, id: "exchange-checked", ...due("exchange_claim", 26, "18:00"), badgeKind: "exchange_check", claim: { type: "exchange", shipped: true },
  detail: { ...returnChecked.detail, inspection: { state: "checked", result: "정상", photoCount: 0, checkedAt: kst(24, "11:40") } } });
const option = { target: { kind: "product", id: fixtureProductId(1), salesSourceId: null, listingIdentity: null } } as const;
export const missingSupplier = task("missing-supplier", { ...option, ...toss, group: "connection_inventory", taskKind: "order_preparation", badgeKind: "missing_supplier", processingAction: "order_preparation", deadline: null,
  products: [product("의성 깐마늘 1kg", "깐마늘 / 1kg", null)], reason: "상품의 발주 준비를 확인해 주세요.", detail: { missingFields: ["supplier", "order_time"] } });
export const connectionRequired = task(fixtureProductId(107), { ...toss, group: "connection_inventory", relation: "unlinked_sale", badgeKind: "connection_required", processingAction: "mapping", deadline: null, products: [], affectedCount: 2, reason: "판매와 상품의 연결을 확인해 주세요.",
  target: { kind: "listing_connection", id: null, salesSourceId: "source-1", listingIdentity: { kind: "external_product_id", externalProductId: "item-1", productNameRaw: null, optionText: "자른 미역 / 150g" } },
  detail: { waitingOrderCount: 2, earliestShippingDeadline: { precision: "date", date: "2026-12-26", at: null } } });
export const trackingInput = task("tracking-input", { ...order, ...toss, ...due("shipping", 26, null), group: "other", category: "송장", taskKind: "self_ship_tracking_required", badgeKind: "tracking_input", processingAction: "self_ship_tracking_required", orderedAt: kst(23, "10:12"),
  products: [product("영주 부사 사과 5kg", "부사 사과 / 5kg")], reason: "송장을 확인해 주세요.", detail: { orderNumber: "TS-100251" } });
export const sheetBlank = task("sheet-blank", { ...order, ...toss, group: "other", badgeKind: "order_sheet_blank", processingAction: "template_input", deadline: null, orderedAt: kst(23, "10:12"),
  products: [product("나주 신고배 선물세트 7.5kg", "신고배 / 7.5kg")], reason: "필수 입력 칸을 확인해 주세요.",
  detail: { orderNumber: "TS-100256", supplier: { supplierId: "supplier-5", name: "나주예시농원" }, nextDispatch: { state: "scheduled", at: kst(24, "16:00"), asOf: now }, templateMissingColumns: null } });
const beef = [product("횡성 한우 국거리 300g", "한우 국거리 / 300g", 5), product("강릉 초당두부 500g 4팩", "초당두부 / 500g 4팩", 4, fixtureProductId(2)), product("봉평 메밀국수 800g", "메밀국수 / 800g", 2, fixtureProductId(3)), product("평창 감자", "1팩", 2, fixtureProductId(4)),
  product("강릉 찰옥수수", "1팩", 2, fixtureProductId(5)), product("정선 곤드레 200g", "곤드레 / 200g", 1, fixtureProductId(6)), product("양양 송이버섯 500g", "송이 / 500g", null, fixtureProductId(7))];
export const noResponseSeven = task("no-response-7", { ...toss, group: "other", badgeKind: "supplier_no_response", processingAction: "batch_confirmation", deadline: null, target: { kind: "batch", id: "batch-1", salesSourceId: null, listingIdentity: null },
  products: beef, affectedCount: 17, reason: "발주 확인 응답을 확인해 주세요.", detail: { supplier: { supplierId: fixtureProductId(106), name: "강원예시식품" } } });
export const noResponse = task("no-response", { ...noResponseSeven, id: "no-response", products: [{ ...beef[0]!, orderCount: 8 }, { ...beef[1]!, orderCount: 6 }, { ...beef[2]!, orderCount: 3 }] });

/** 발주 시각이 없어 기다리는 주문. 주문 수와 기한은 목록 줄의 supplierTask로 온다. */
export const timeMissing = task("time-missing", { group: "connection_inventory", taskKind: "dispatch_time_missing", processingAction: "dispatch_time_missing", deadline: null, target: { kind: "supplier", id: fixtureProductId(106), salesSourceId: null, listingIdentity: null },
  products: beef, affectedCount: 17, reason: "발주 시각을 확인해 주세요." });
export const timeMissingSupplier = { taskKind: "dispatch_time_missing", supplierId: fixtureProductId(106), supplierName: "강원예시식품", orderCount: 17, scheduledAt: null, earliestDeadline: { precision: "date", date: "2026-12-26", at: null } } satisfies S["HomeTaskRow"]["supplierTask"];

/** 그 할 일의 목록 줄. 값은 supplierTask에만 있다. */
export const timeMissingRow: S["HomeTaskRow"] = { id: "row-time-missing", kind: "supplier", group: "connection_inventory", displayName: timeMissingSupplier.supplierName, representativeProductId: null, productCount: beef.length, matchedProductName: null, taskCount: 1, urgent: false, sortRevenue: null,
  taskId: timeMissing.id, processingAction: timeMissing.processingAction, target: timeMissing.target, supplierTask: timeMissingSupplier };
/** 상품과 연결되지 않은 주문의 취소·반품. 이름은 판매처 상품명이고 같은 연결 줄의 건은 목록에서 한 줄이다. */
const listing: S["HomeTaskListing"] = { salesSourceId: "source-1", listingIdentity: { kind: "external_product_id", externalProductId: "item-2", productNameRaw: null, optionText: "자른 미역 / 150g" }, productName: "완도 자른 미역 150g", optionName: "자른 미역 / 150g" };
export const unlinkedCancel = task("unlinked-cancel", { ...cancelBeforeOrder, id: "unlinked-cancel", relation: "unlinked_claim", products: [], listing });
export const unlinkedReturn = task("unlinked-return", { ...returnChecked, id: "unlinked-return", relation: "unlinked_claim", products: [], listing, target: { ...claimTarget.target, id: "claim-2" }, detail: { orderNumber: "TS-100263", claimState: "판매처처리대기" } });
export const unlinkedClaimRow: S["HomeTaskRow"] = { id: "row-unlinked-claim", kind: "unlinked_claim", group: "stock_claim", displayName: listing.productName, representativeProductId: null, productCount: 0, matchedProductName: null, taskCount: 1, urgent: true, sortRevenue: null, optionName: listing.optionName, listing,
  badge: { kind: "cancel_block", multipleKinds: false, deadline: unlinkedCancel.deadline ?? null } };

const unrelated = (id: string, readKind: "order.collect" | "claim.read" | "product.list", patch: Partial<Task> = {}) => task(id, { ...toss, category: "연결·실행기", relation: "unrelated", processingAction: "collection_retry", deadline: null, products: [], reason: "수집 지연을 확인해 주세요.",
  target: { kind: "connection", id: "connection-1", salesSourceId: null, listingIdentity: null, scope: { kind: "read", readKind } }, detail: { lastCollectedAt: kst(24, "12:40") }, ...patch });
export const orderDelay = unrelated("order-delay", "order.collect");
export const claimDelay = unrelated("claim-delay", "claim.read");
export const productDelay = unrelated("product-delay", "product.list");
export const formatChanged = unrelated("format-changed", "product.list", { processingAction: "template_input", reason: "판매처 파일 양식을 확인해 주세요.", target: { kind: "connection", id: "connection-1", salesSourceId: null, listingIdentity: null } });
export const neverRead = unrelated("never-read", "order.collect", { salesChannels: null, detail: { lastCollectedAt: null } });
export const claimNeverRead = unrelated("claim-never-read", "claim.read", { detail: { lastCollectedAt: null } });

/** 계약의 ClaimManualMessage. 연락처의 null은 없음이 아니라 아직 읽지 못한다는 뜻이다. */
export const claimMessage = { message: "가나다상회입니다. 주문 TS-100249 통영 건멸치 1kg 1개에 취소 요청이 왔습니다. 아직 보내지 않으셨으면 출고를 멈추고 알려 주세요. 이미 보내셨으면 택배사와 송장번호를 알려 주세요",
  supplierContact: null, supplierContactUnavailableReason: "supplier_contact_storage_pending" };
export const batch = { deliveredAt: kst(24, "09:00"), includedCount: 17, confirmationDueAt: kst(24, "11:00") } satisfies Pick<S["Batch"], "deliveredAt" | "includedCount" | "confirmationDueAt">;

export type KindScene = Scene & { claim?: object | null; order?: object | null; message?: object | null; batch?: object | null; /** 상품과 무관한 할 일. */ unrelated?: Task[]; unrelatedCoverage?: S["HomeCoverage"]; /** 다 확인하지 못한 까닭. 정하지 않으면 확인하는 중이다. */ unrelatedCheck?: "failed" };
/** 장면을 붙인다. claim·order·message·batch가 없거나 null이면 지금 서버처럼 그 읽기가 없다. 돌려준 객체를 고치면 다음 요청부터 바뀐다. */
export async function kindApi(page: Page, scene: KindScene) {
  const live: Awaited<ReturnType<typeof detailApi>> & KindScene = await detailApi(page, scene);
  const answerWith = (path: string, value: () => object | null | undefined) => page.route(path, route => {
    live.requests.push(new URL(route.request().url()).pathname);
    const json = value();
    return route.fulfill(json ? { json } : { status: 404, json: problem("NOT_FOUND", 404, false) });
  });
  await answerWith("**/v1/claims/*", () => live.claim);
  await answerWith("**/v1/orders/*", () => live.order);
  await answerWith("**/v1/claims/*/manual-message", () => live.message);
  await answerWith("**/v1/batches/*", () => live.batch);
  if (scene.unrelated) {
    const known = (value: number) => ({ value, state: "known" as const, asOf: now, stale: false });
    const count = scene.unrelated.length, unread = { value: null, state: "uncollected" as const, asOf: null, stale: true };
    // 할 일을 다 확인하지 못했으면 요약도 할 일의 수를 모두 모른다.
    const unchecked = () => ({ taskCoverage: "partial", taskCheckState: live.unrelatedCheck ?? "checking", urgent: unread, remainingTodos: unread, unrelatedUrgent: unread, unrelatedRemaining: unread, remainingByCategory: { preparation: unread, tracking: unread, connection: unread, claim: unread }, todoBreakdown: undefined, remainingTodoBreakdown: undefined, automaticProductCount: undefined });
    await page.route("**/v1/home/summary", route => route.fulfill({ json: { ...summary, snapshot: live.snapshot, ...(live.unrelatedCoverage === "partial" ? unchecked() : { unrelatedUrgent: known(0), unrelatedRemaining: known(count) }) } }));
    await page.route("**/v1/home/tasks?*", route => {
      const params = new URL(route.request().url()).searchParams;
      if (params.get("scope") !== "unrelated") return route.fallback();
      const coverage = live.unrelatedCoverage ?? "complete";
      return route.fulfill({ json: { items: live.unrelated, nextCursor: null, hasMore: false, asOf: now, snapshot: live.snapshot, filter: params.get("filter") ?? "all", scope: "unrelated", category: null, coverage, total: coverage === "complete" ? known(count) : unread } });
    });
  }
  return live;
}
