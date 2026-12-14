// 토스쇼핑 읽기 PoC가 부를 수 있는 주소의 유일한 목록.
// 쓰기·상태 변경 경로(발주확인·송장·클레임 처리·상품 수정)는 이 목록에 없고, 이 패키지 어디에도 적지 않는다.
// 근거: docs/research/TOSS_AND_PRODUCT_SYNC.md 1절(문서 확인), 6절 P-00~P-08·P-15.

export const API_PREFIX = "/api/v3/shopping-fep";

export const ENVIRONMENTS = {
  prod: { api: "https://shopping-fep.toss.im", token: "https://oauth2.cert.toss.im/token" },
  alpha: { api: "https://shopping-fep-alpha.toss.im", token: "https://oauth2-alpha.cert.toss.im/token" },
} as const;
export type EnvironmentName = keyof typeof ENVIRONMENTS;

/** 읽기 주소(접두어 뒤 경로). 숫자 자리 외에는 정확히 일치해야 한다. */
export const READ_PATHS: readonly RegExp[] = [
  /^\/orders\/v2$/, // P-02·P-03 주문 목록
  /^\/orders\/products\/\d{1,19}$/, // P-04 상품주문 단건
  /^\/orders\/delivery-companies$/, // P-05 택배사 목록
  /^\/claim-groups$/, // P-06 클레임 묶음 목록
  /^\/products\/v2$/, // P-07 상품 목록
  /^\/product-items\/grouped-by-products$/, // P-07 옵션 목록
  /^\/products\/\d{1,19}\/v3$/, // P-07 상품 상세(옵션 salesOptions)
];

export const PATHS = {
  orders: "/orders/v2",
  orderProduct: (id: string) => `/orders/products/${id}`,
  deliveryCompanies: "/orders/delivery-companies",
  claimGroups: "/claim-groups",
  products: "/products/v2",
  groupedItems: "/product-items/grouped-by-products",
  productV3: (id: string) => `/products/${id}/v3`,
} as const;

/** 공식 문서에 partnerName 이 없는 읽기 주소. */
export const NO_PARTNER_NAME: readonly RegExp[] = [/^\/product-items\/grouped-by-products$/, /^\/products\/\d{1,19}\/v3$/];
