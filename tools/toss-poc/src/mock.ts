// 합성 응답 fixture와 모의 전송. 모양은 토스 공식 OpenAPI(2026-12-14 읽음)를 따른다. 실제 판매자·구매자 값은 없다.
// F-4b 토스 모의 서버가 이 모양을 출발점으로 쓴다(CONN-0 실호출 뒤 갱신).
import { API_PREFIX, ENVIRONMENTS } from "./endpoints.ts";
import type { EnvironmentName } from "./endpoints.ts";
import type { HttpRequest, HttpResponse, Transport } from "./client.ts";

const DAY = 86_400_000;
const at = (now: number, days: number, hour = 10) => {
  const date = new Date(now + 9 * 3_600_000 - days * DAY).toISOString().slice(0, 10);
  return `${date}T${String(hour).padStart(2, "0")}:00:00+09:00`;
};

export const SYNTHETIC_PII = ["합성구매자", "합성수취인", "050-0000-0001", "050-0000-0002", "010-0000-0003", "합성시 합성구 합성로 1", "합성동 101호", "문 앞에 놓아 주세요"] as const;
export const SYNTHETIC_TOKEN = "synthetic-access-token-0f3c";

function order(now: number, id: number, overrides: Record<string, unknown>) {
  return {
    orderId: 7000 + Math.floor(id / 10), orderProductId: id, orderType: "NORMAL", orderProductStatus: "PAID", orderedAt: at(now, 1),
    ordererName: SYNTHETIC_PII[0], ordererPhone: SYNTHETIC_PII[2], ordererRealPhone: null,
    receiverName: SYNTHETIC_PII[1], receiverPhone: SYNTHETIC_PII[3], receiverRealPhone: null,
    zipCode: "00000", address: SYNTHETIC_PII[5], detailAddress: SYNTHETIC_PII[6], shippingNote: SYNTHETIC_PII[7],
    productId: 301, productItemId: 501, stockId: 9001, productName: "합성 티셔츠", optionName: "블랙 / L", quantity: 2,
    productManagementCode: "SYN-P-1", productItemManagementCode: "SYN-I-1",
    originPrice: 24000, price: 20000, totalDiscountPrice: 4000, tossShoppingDiscount: 3000, tossPayDiscount: 1000, tossPayPoint: 0,
    deliveryFeeGroupId: 1, deliveryFee: 3000, deliveryLocationType: "NORMAL", normalDeliveryFee: 3000, jejuDeliveryFee: 0, mountainDeliveryFee: 0,
    deliveryFeeTossShoppingDiscount: 0, deliveryFeeTossPayDiscount: 0, deliveryFeeTossPayPoint: 0,
    canceledAt: null, confirmedAt: null, dispatchedAt: null, deliveryCompanyCode: null, shippingTrackingNumber: null,
    shippingDeadlineAt: at(now, -2).slice(0, 10), preferredDeliveryDate: null,
    ...overrides,
  };
}

export function buildFixture(now: number) {
  const orders = [
    order(now, 10011, {}),
    order(now, 10021, { orderedAt: at(now, 20), canceledAt: at(now, 1), orderProductStatus: "CANCELED_PAYMENT", productItemId: 502, optionName: "화이트/M", quantity: 1, originPrice: 12000, price: 12000, totalDiscountPrice: 0, tossShoppingDiscount: 0, tossPayDiscount: 0 }),
    order(now, 10031, { orderedAt: at(now, 10), dispatchedAt: at(now, 9), orderProductStatus: "DELIVERING", productItemId: null, deliveryCompanyCode: "CJ대한통운", shippingTrackingNumber: "000000000001" }),
    order(now, 10041, { orderType: "EXCHANGE_REPLACEMENT", productItemId: 503, productId: 302, optionName: "기본", quantity: 1, originPrice: 0, price: 0, totalDiscountPrice: 0, tossShoppingDiscount: 0, tossPayDiscount: 0,
      fastExchange: { originOrderId: 7001, originOrderProductId: 10011, originClaimId: 8801, replacementOrderId: 7004, replacementOrderProductId: 10041 } }),
    order(now, 10051, { orderedAt: at(now, 3), tossPayPoint: 500, totalDiscountPrice: 4000 }),
  ];
  const claimGroups = [
    { claimGroupId: 9001, type: "CANCEL", requestReason: "합성 사유", requestImages: [], requestDeliveryPenaltyCharger: "USER", collections: [], redeliveries: [], requestedDt: at(now, 1),
      order: { id: 7002, ordererName: SYNTHETIC_PII[0], ordererPhoneNumber: SYNTHETIC_PII[2], receiverName: SYNTHETIC_PII[1], receiverPhoneNumber: SYNTHETIC_PII[3], address: SYNTHETIC_PII[5], createdDt: at(now, 20) },
      lines: [{ claimId: 8001, orderProductId: 10021, status: "REQUESTED", isRefunded: false, price: 12000, product: { id: 301, name: "합성 티셔츠", optionName: "화이트/M", quantity: 1 } }] },
    { claimGroupId: 9002, type: "RETURN", requestReason: "합성 사유", requestImages: [], requestDeliveryPenaltyCharger: "MERCHANT", collections: [{ collectType: "AUTO", phase: "READY", claimIds: [8002] }], redeliveries: [], requestedDt: at(now, 2),
      order: { id: 7003, ordererName: SYNTHETIC_PII[0], ordererPhoneNumber: SYNTHETIC_PII[2], receiverName: SYNTHETIC_PII[1], receiverPhoneNumber: SYNTHETIC_PII[4], address: SYNTHETIC_PII[5], createdDt: at(now, 10) },
      lines: [{ claimId: 8002, orderProductId: 10031, status: "COLLECTING", isRefunded: false, price: 20000, product: { id: 301, name: "합성 티셔츠", optionName: "블랙 / L", quantity: 2 } },
        { claimId: 8003, orderProductId: 10032, status: "NEW_UNDOCUMENTED_STATUS", isRefunded: false, price: 1000, product: { id: 301, name: "합성 티셔츠", optionName: "블랙 / L", quantity: 1 } }] },
  ];
  const products = [
    { id: 301, name: "합성 티셔츠", salePrice: 12000, inspectionStatus: "COMPLETE", exposureStatus: "EXPOSURE", regTs: at(now, 60), images: [] },
    { id: 302, name: "합성 양말", salePrice: 3000, inspectionStatus: "COMPLETE", exposureStatus: "EXPOSURE", regTs: at(now, 50), images: [] },
  ];
  const groups = [
    { productId: 301, productName: "합성 티셔츠", summaryStatus: { status: "SELLING", label: "판매중" }, productInspectionStatus: "COMPLETE", hasMoreItems: false, productManagementCode: "SYN-P-1",
      productItems: [
        { itemId: 501, itemName: "블랙 / L", quantity: 10, originPrice: 12000, salePrice: 10000, isMainOption: true, isAdultProduct: false, rejectReasons: [], status: { code: "SELLING", label: "판매중" }, itemManagementCode: "SYN-I-1" },
        { itemId: 502, itemName: "화이트 / M", quantity: 0, originPrice: 12000, salePrice: 12000, isMainOption: false, isAdultProduct: false, rejectReasons: [], status: { code: "SOLD_OUT", label: "품절" } },
      ] },
    { productId: 302, productName: "합성 양말", summaryStatus: { status: "SELLING", label: "판매중" }, productInspectionStatus: "COMPLETE", hasMoreItems: false,
      productItems: [{ itemId: 601, itemName: "기본", quantity: 5, originPrice: 3000, salePrice: 3000, isMainOption: true, isAdultProduct: false, rejectReasons: [], status: { code: "SELLING", label: "판매중" } }] },
  ];
  const details: Record<string, unknown> = {
    301: { id: 301, merchantId: 1, version: 3, productName: "합성 티셔츠", inspectionStatus: "COMPLETE", items: [
      { productItemId: 501, quantity: 10, originPrice: 12000, regularSalePrice: 10000, isMainOption: true, isAdultProduct: false, isHide: false, salesOptions: [{ key: "색상", value: "블랙" }, { key: "사이즈", value: "L" }] },
      { productItemId: 502, quantity: 0, originPrice: 12000, regularSalePrice: 12000, isMainOption: false, isAdultProduct: false, isHide: false, salesOptions: [{ key: "색상", value: "화이트" }, { key: "사이즈", value: "M" }] },
    ] },
    302: { id: 302, merchantId: 1, version: 1, productName: "합성 양말", inspectionStatus: "COMPLETE", items: [
      { productItemId: 601, quantity: 5, originPrice: 3000, regularSalePrice: 3000, isMainOption: true, isAdultProduct: false, isHide: false, salesOptions: [{ key: "구성", value: "기본" }] },
    ] },
  };
  return { orders, claimGroups, products, groups, details, deliveryCompanies: ["CJ대한통운", "우체국택배", "한진택배", "로젠택배", "직접전달"] };
}

export type MockOptions = {
  now: number;
  environment?: EnvironmentName;
  /** 주문 목록 날짜 필터 기준: 주문일(기본) 또는 상태 변경일. */
  dateBasis?: "ordered" | "changed";
  /**
   * 이 키(client)에 허용된 scope. 기본은 토스쇼핑 scope 하나.
   * 2026-12-14 실제 실행처럼 키는 맞지만 토스쇼핑 scope 가 없는 키를 흉내 낼 때 다른 값을 준다.
   */
  tokenScopes?: string[];
  /** 이 순번(1부터)의 API GET 부터 한도 응답. */
  rateLimitFrom?: number;
  /** 한도 응답 모양: HTTP 200 + errorCode/ErrorType, 또는 본문 코드 없는 HTTP 429. */
  rateLimitField?: "errorCode" | "ErrorType" | "http429";
  pageSize?: number;
};

const ok = (success: unknown): HttpResponse => ({ status: 200, body: { resultType: "SUCCESS", success } });
const failBody = (errorCode: string): HttpResponse => ({ status: 200, body: { resultType: "FAIL", error: { errorCode, reason: "합성 사유" } } });

/** 모의 전송. 기록(requests)은 시험에서 메서드·경로만 확인하는 데 쓴다. */
export function mockTransport(options: MockOptions): Transport & { requests: HttpRequest[] } {
  const fixture = buildFixture(options.now);
  const env = ENVIRONMENTS[options.environment ?? "prod"];
  const size = options.pageSize ?? 2;
  const requests: HttpRequest[] = [];
  let gets = 0;

  const page = <T>(list: T[], cursor: string | null, style: "orders" | "token" | "number") => {
    const start = cursor ? Number(cursor) : 0;
    const items = list.slice(start, start + size);
    const next = start + size < list.length ? String(start + size) : null;
    if (style === "orders") return { items, extra: { nextCursor: next } };
    if (style === "number") return { items, extra: { hasNext: next !== null, nextCursor: next === null ? null : Number(next), hasPrev: start > 0, prevCursor: null } };
    return { items, extra: { hasNext: next !== null, nextToken: next ?? "" } };
  };

  const transport = (async (request: HttpRequest) => {
    requests.push(request);
    if (request.method === "POST" && request.url === env.token) {
      // OAuth2 서버 흉내(RFC 6749 4.4·5.2): 키 인증 → grant_type → scope 순으로 본다.
      // 2026-12-14 실제 응답과 같게: clientId 이름이면 invalid_client, 키는 맞고 scope 가 허용 밖이면 invalid_scope.
      if (request.headers["Content-Type"] !== "application/x-www-form-urlencoded") return { status: 400, body: { error: "invalid_request" } };
      const form = new URLSearchParams(request.body ?? "");
      if (!form.get("client_id") || !form.get("client_secret")) return { status: 400, body: { error: "invalid_client" } };
      if (form.get("grant_type") !== "client_credentials") return { status: 400, body: { error: "unsupported_grant_type" } };
      const allowed = options.tokenScopes ?? ["toss-shopping-fep:write"];
      const requested = form.get("scope");
      if (requested !== null && !requested.split(" ").every((scope) => allowed.includes(scope))) return { status: 400, body: { error: "invalid_scope" } };
      return { status: 200, body: { access_token: SYNTHETIC_TOKEN, token_type: "Bearer", scope: requested ?? allowed.join(" "), expires_in: 31_535_999 } };
    }
    if (request.method !== "GET") return { status: 405, body: null };
    if (request.headers.Authorization !== `Bearer ${SYNTHETIC_TOKEN}`) return { status: 401, body: null };
    gets += 1;
    if (options.rateLimitFrom && gets >= options.rateLimitFrom) {
      if (options.rateLimitField === "http429") return { status: 429, body: null };
      return options.rateLimitField === "ErrorType" ? { status: 200, body: { resultType: "FAIL", error: { ErrorType: "TOO_MANY_REQUEST" } } } : failBody("TOO_MANY_REQUEST");
    }
    const url = new URL(request.url);
    const path = url.pathname.slice(API_PREFIX.length);
    const q = url.searchParams;
    if (path === "/orders/v2") {
      const start = q.get("startDate") ?? "", end = q.get("endDate") ?? "";
      const day = (value: unknown) => typeof value === "string" ? new Date(Date.parse(value) + 9 * 3_600_000).toISOString().slice(0, 10) : undefined;
      const inWindow = (value: unknown) => { const d = day(value); return d !== undefined && d >= start && d <= end; };
      const list = fixture.orders.filter((o) => options.dateBasis === "changed"
        ? [o.orderedAt, o.canceledAt, o.dispatchedAt, o.confirmedAt].some(inWindow) : inWindow(o.orderedAt));
      const { items, extra } = page(list, q.get("nextCursor"), "orders");
      return ok({ results: items, ...extra });
    }
    const single = /^\/orders\/products\/(\d+)$/.exec(path);
    if (single) {
      const found = fixture.orders.find((o) => String(o.orderProductId) === single[1]);
      return found ? ok(found) : failBody("ORDER_PRODUCT_NOT_FOUND");
    }
    if (path === "/orders/delivery-companies") return ok({ deliveryCompanies: fixture.deliveryCompanies });
    if (path === "/claim-groups") {
      const type = q.get("type"), status = q.get("status");
      if (!!type !== !!status) return failBody("INVALID_REQUEST");
      const list = fixture.claimGroups.filter((g) => !type || (g.type === type && g.lines.some((l) => l.status === status)));
      // 문서: 빈 items 인데 hasNext=true 인 쪽이 있을 수 있다 → 첫 쪽을 비워 재현한다.
      const padded = type === "CANCEL" ? [...Array<undefined>(size).fill(undefined), ...list] : list;
      const { items, extra } = page(padded, q.get("nextToken") || null, "token");
      return ok({ items: items.filter(Boolean), ...extra });
    }
    if (path === "/products/v2") {
      const { items, extra } = page(fixture.products, q.get("nextToken") || null, "token");
      return ok({ products: items, ...extra });
    }
    if (path === "/product-items/grouped-by-products") {
      const { items, extra } = page(fixture.groups, q.get("nextCursor"), "number");
      return ok({ productCount: fixture.groups.length, items, ...extra });
    }
    const detail = /^\/products\/(\d+)\/v3$/.exec(path);
    if (detail) return detail[1]! in fixture.details ? ok(fixture.details[detail[1]!]) : failBody("NOT_FOUND");
    return { status: 404, body: null };
  }) as Transport & { requests: HttpRequest[] };
  transport.requests = requests;
  return transport;
}
