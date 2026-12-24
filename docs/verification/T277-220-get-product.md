# T277-220 상품 상세 getProduct 서버 연결 검증

기존 계약 `GET /v1/products/{productId}`를 서버 라우팅과 읽기 공급자(`packages/server/src/read-product.ts`)로 연결했다. openapi·DB·화면 코드는 바꾸지 않았다.

## 값을 정한 기준

| 값 | 응답 | 근거 |
| --- | --- | --- |
| 다음 발주 | 언제나 `unknown`, `at=null` | 공급처 발주 시각과 쉬는 날의 저장(DB.md §27, T277-184)이 아직 없다. 상품에 켜진 시각이 있어도 쉬는 날을 몰라 확정하지 못한다 |
| 판매 금액 | 가격 의미를 모르는 판매는 null과 미확인 건수. 수집을 확인했고 판매가 없을 때만 0 | 상품 목록과 같은 계산(API.md §17) |
| 대표 사진 | null | 서명 URL 공급자가 없다. 상품 목록과 같다 |
| 보관 상품 | 본인 상품이면 200 | 개발 총괄 결정(2026-12-24). SERVICE_SPEC의 보관한 상품 할 일, API.md의 보낼 발주 상세와 같은 경계. "활성"은 목록의 조건이다(DB.md §18.4) |
| 다른 판매자·없는 상품·UUID가 아닌 ID | 같은 404 | 존재 여부를 구분하지 않는다 |

## 시험

- 실제 HTTP와 격리 PG 17.12: `packages/server/test/product-detail.integration.test.ts` 9건. 응답을 openapi의 `Product`로 검증한다. 고치기 전 8건 실패(404), 고친 뒤 9건 통과.
- 실제 서버·PG·브라우저: `pnpm --filter @sellerorder/server test:real-web`. 라우트가 404이던 동작으로 되돌리면 실패하고 고친 뒤 통과한다.
- 보관 상품 제외, `unknown`을 `none`으로 바꾸기, 기간 무시의 세 변이를 각각 시험이 잡았다.
- 상품 5,000개 합성 자료에서 상세 HTTP는 첫 호출 311ms, 이후 93~139ms였다. 로컬 측정이며 부하 보장이 아니다.

화면: [활성 상품 상세](evidence/T277-220-product-active.png) · [발주 내역](evidence/T277-220-batches-active.png) · [보관 상품 상세](evidence/T277-220-product-archived.png)

## 남은 것

- 응답에 보관 표시가 없어 상세 화면이 "보관한 상품"임을 알리지 못한다. 필드 추가는 openapi 차례에 따로 다룬다.
- 다음 발주의 실제 시각은 T277-184의 저장이 들어온 뒤 공통 계산 함수로 잇는다.
- 발주 내역 화면의 목록 자체는 `listBatches`가 서버에 없어 오류로 보인다. 이 작업의 범위 밖이다.
