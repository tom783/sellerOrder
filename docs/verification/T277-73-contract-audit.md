# T277-73 공통 작업 화면 계약 조사

이 문서는 착수 시 계약 조사 스냅샷이다. 이후 승인된 배치·경로 구현과 디자인 #78 통합, 검증 및 남은 계약 의존성은 [현재 검증 기록](T277-73.md)에 남긴다. 초기의 토큰 별도 병합 대기는 지정 커밋 통합 지시로 해제됐으며 T277-74 선행 계약 막힘은 유지한다.

T277-73-work-shell@tom783/T277-73-work-shell:1810f11(clean, 조사 시작 기준) · 빌드 미실행 · 기준 PR #73 DEC-038·PR #76·PR #74와 12/16 조정자 색 결정 인계 · 관찰 2026-12-16 23:14 KST

## 입력과 판정 범위

- 원격 `main`을 fetch했고 조사 시작 HEAD와 `origin/main`은 모두 `1810f1103fc046dedfe3054a8aa3c711717239b8`이다.
- [기획 #73](https://github.com/tom783/sellerOrder/pull/73), [토큰 #74](https://github.com/tom783/sellerOrder/pull/74), [기존 셸 #76](https://github.com/tom783/sellerOrder/pull/76)은 모두 이 기반에 병합됐다.
- 기획 원본은 [공통 뼈대](../SERVICE_SPEC.md#공통-뼈대--판매-관리-작업-화면-dec-038-확정-dec-037-②④를-바꿈), SCR-01·SCR-13, BR-017·018이다. 화면을 먼저 만들어 계약 누락을 감추지 않는다.
- API 원본은 `docs/contracts/openapi.yaml`이다. 생성 타입은 `apps/web/app/_shell/api.generated.ts`, 생성기는 `scripts/web-api-types.ts:19-21`이다. 현재 생성기는 ProductPage·Dashboard와 그 참조 스키마만 생성하며 operation 타입은 생성하지 않는다.
- 12/16 조정자 인계 `msg_7d0c6f545e1b`가 초기 색 지시를 갱신했다. 시트론은 주 행동 채움, 메뉴 현재 위치·목록 선택은 옅은 선택 면과 어두운 전경이며 코발트는 이 역할에서 제외한다. 화면에 새 색 값을 직접 쓰지 않는다. T236-82 토큰 PR 병합 인계를 받아 승인 토큰 이름으로 교체해야 한다.
- 이번 문서는 정적 계약 조사다. 코드·API 계약·토큰·DB·CI 하네스는 바꾸지 않았고 브라우저·빌드·테스트·새 PR CI도 실행하지 않았다.

## 현재 계약이 있는 것

| 화면 요구 | operationId / 경로 | 필드·필터와 근거 | 구현 상태 |
| --- | --- | --- | --- |
| 상품 목록·상품명 검색 | `listProducts` / `GET /v1/products` | `q`, `from/to`, `salesChannel`, `groupBy`, `sort`, cursor/limit. OpenAPI 1823, 1878-1918행 | FE `use-product-index.ts`가 실제 fetch. 공급자 미구현 |
| 긴급·할 일 표시 | 위와 같음 | `Product.todoCount`, `urgentCount` 24874-24884행. 생성 타입 27-28행 | FE projection 존재. 공급자 미구현 |
| 상품별 최근 30일 판매 금액 | `listProducts`, `getProduct` / `GET /v1/products/{productId}` | Product.revenue→Revenue.period/salesAmount, 기본 KST 오늘 포함 30일. 24297-24321, 24884행. getProduct 경로 ID 및 from/to 2126행 이후 | 생성 타입 존재. 공급자 미구현 |
| 이 상품의 판매 금액−공급가 | `getProduct` / 위 상세 경로 | `Revenue.salesLessSupplyCost`, `missingCostSaleCount`, `unknownAmountCount`, `stale/asOf` 24328-24365행. 동일 공급가 확인 부분집합만 계산 | 생성 타입에 존재. 현 FE 런타임 projection은 salesAmount만 소비하므로 확장 필요 |
| 이 상품의 주문 | `listOrders` / `GET /v1/orders` | `productId` query 6070행, OrderPage 31006행 | 계약 있음. FE 화면은 빈 슬롯. 공급자 미구현 |
| 이 상품의 발주 내역 | `listBatches` / `GET /v1/batches` | `productId` query 7119행, `state`, BatchPage 31034행 | 계약 있음. FE 화면은 빈 슬롯. 공급자 미구현 |
| 이 상품의 예외 | `listExceptions` / `GET /v1/exceptions` | `productId` query 9838행, `state/category`, ExceptionPage 31090행 | 계약 있음. FE 화면 없음. 공급자 미구현 |
| 이 상품의 판매처별 판매 | `listListings` / `GET /v1/listings` | `productId` query 3259행, ListingPage 30922행 | 계약 있음. FE 화면 없음. 공급자 미구현 |
| 판매별 다음 발주 시각 | `listListings` / 위 경로 | `Listing.nextDispatchAt` 25313행. API.md 429행은 유효 옵션 일정의 발생분 MIN으로 명시 | 판매 한 줄의 값은 있음. 상품 전체 다음 발주 계약과는 구분 필요 |
| 홈 데이터의 기존 모델 | `getDashboard` / `GET /v1/dashboard` | Dashboard 27090행: connections, preparation, openBatches, exceptionGroups, urgentItems, revenue, asOf | FE는 머리 수량만 소비. 공급자 미구현 |

실제 서버는 `packages/server/src/routing.ts:8-19`에서 GET `/v1/commands/{id}`만 분기하고 나머지는 NOT_FOUND를 돌려준다. Next 어댑터는 `apps/web/app/v1/[...path]/route.ts:20-24`에서 이 라우터로 전달한다. 따라서 위 읽기 작업은 **계약 자체가 없는 것이 아니라 공급자가 없는 것**이며, 계약 fixture 브라우저 검증과 T277-72 실제 API 성공 조회를 구분해야 한다.

## 구현 전 해결할 계약 누락·의미 충돌

### 1. 상품 목록의 정렬 의미 충돌

- 승인 기획 `docs/SERVICE_SPEC.md:353`: 긴급→할 일 있음→나머지, 각 묶음은 최근 30일 판매 금액 내림차순→이름순, 금액 미상은 묶음 끝→이름순. 보고 있을 때 재정렬하지 않는다.
- 현 OpenAPI `1910-1918`: `sort=urgent_first|registered`, 설명은 **긴급 우선·등록 시각·id 안정 정렬**이다. 할 일 묶음·판매 금액·이름·미상 순서를 표현하지 않는다.
- ProductPage `30866-30893`의 cursor는 동일 필터·정렬·스냅샷에 유효하고 asOf가 있다. 스냅샷 유지 수단은 있으나 새 정렬 의미가 없다.
- 최소 가산안: 기존 enum 의미를 덮어쓰지 않고 DEC-038 정렬을 나타내는 enum을 추가하고 정렬 키·고정 30일 범위·미상 판단·이름 동률의 최종 id 순서·스냅샷 수명을 명시한다. 결과 Product 필드는 기존 것을 사용한다. 목록에서 고른 기간과 정렬의 고정 30일을 어떻게 구분할지 계약 author가 확정해야 한다.
- 정책 판단: 기본 순서 자체는 이미 확정됐다. 이름 대조 방식과 완전 미상/부분 미상 분류 및 기간 필터 영향은 기술 계약의 명시가 필요하다.

### 2. 상시 연결 필요 전체 수 누락

- 기획 `docs/SERVICE_SPEC.md:353`은 상품에 안 묶인 판매의 `연결 필요 n개`를 항상 보이도록 요구한다.
- `listListings`에는 `mappingState` 필터가 있으나 단일 enum이고, MapState는 발견됨·제안있음·연결됨·재확인필요다. Listing.productId는 nullable이다.
- ProductPage `30866-30893`, ListingPage `30922-30949`, Dashboard.preparation `27090` 및 Preparation `25338` 부근에 미연결 전체 수가 없다. 페이지 items.length는 최대 100개이며 전체 수가 아니다.
- 최소 가산안: 목록 검색·페이지·선택 상품과 무관한 판매자 전체 `unlinkedListingCount` 같은 집계 필드를 ProductPage에 추가하거나 전용 읽기 summary로 제공한다. 상태/상품ID 중 어느 기준으로 세고 주문에서만 발견된 판매를 포함하는지, 중복 제거 단위와 asOf를 명시해야 한다. 이 이름은 제안이며 승인 전 사용하지 않는다.
- 정책 판단: `상품에 안 묶인 판매`의 단위가 이미 기획상 확정돼 있는지 확인이 필요하다. 재확인필요와 주문 유래 항목 포함 여부를 FE가 정하지 않는다.

### 3. 상품 전체 다음 발주 조회 의미 누락

- 기획 `docs/SERVICE_SPEC.md:355`은 이 상품의 발주 내역과 다음 발주를 요구한다.
- Product.fulfillment `24787-24815`에는 supplierId·scheduleTimes·timezone·inheritProductDefaults만 있다. scheduleTimes는 설정된 시각이며 실제 발생분의 다음 시각이 아니다.
- BatchPage는 커서 목록이고 예정 시각 필터/정렬이 없으며 상태는 실제 차수 상태다. 일부 차수에서 MIN을 구하면 상품 전체의 다음 예정 발주를 보장하지 못한다.
- `Listing.nextDispatchAt`은 기존 계약에 있으나 상품 전체 MIN/목록 전체 읽기 방식/판매가 없는 상품과 옵션별 override 포함 범위가 정해지지 않았다. 일부 판매 페이지나 로컬 HH:MM 계산으로 상품 전체 값을 만들지 않는다.
- 최소 가산안: `getProduct` 응답의 상품 전체 다음 발생분 시각 nullable 필드 또는 상품별 summary endpoint를 승인한다. 기존 Listing.nextDispatchAt 파생 원칙을 재사용하고 null·미상·기준 시각, 옵션 기본값/override 포함 의미를 명시한다.
- 정책 판단: 기존 Listing 파생 규칙으로 충분한지 계약 author가 확인해야 한다. 새 발주 정책을 만들 필요는 없다.

### 4. 홈 머리 숫자와 모든 화면의 홈 수량

- 기획 `docs/SERVICE_SPEC.md:361`은 세 수량의 비중복, 종류별 할 일에서 먼저 확인할 일 제외, 오늘 자료 미확인일 때 0 금지, 판매처 수집 상태를 요구한다.
- 기존 `api.ts:60-65`는 `urgentItems.length`, 당일 openBatches의 includedCount 합, exceptionGroups.count 합을 표시한다.
- Dashboard.urgentItems/openBatches는 각각 최대 100개다. 전체 건수/배열 완전성/초과 처리 계약이 없다. exceptionGroups에는 count와 urgentCount가 함께 있으나 count가 이미 긴급을 뺀 값인지 설명되지 않는다. 오늘 주문 수집 여부를 판정하는 명시 수량 상태도 없다.
- 최소안: 기존 모델로 완전성·count 의미·오늘 집계 상태를 충족할 수 있는지 먼저 확인한다. 불가능하면 nullable 총계와 기준 시각/미확인 의미를 가진 전용 홈 summary를 가산한다. 먼저 확인할 일의 전체 수량은 동일 응답을 셸과 홈이 공유하게 한다.
- 정책 판단: 기존 홈 정책을 바꾸지 않는다. 오늘 발주가 열린 차수만 세는 값인지 전체 당일 발주인지, 긴급 포함 범위를 계약 담당자가 현재 승인 정책에 맞춰 명시해야 한다.

### 5. 왼쪽 검색의 자료 범위 누락

- 공통 뼈대 `docs/SERVICE_SPEC.md:352`는 상품명·주문번호·구매자·수취인 이름의 1단계 수집 자료 검색을 요구한다.
- 전체 OpenAPI의 query parameter를 조사하면 검색용 q는 `listProducts`에만 있다. `listOrders`에는 위 이름·번호 검색 필터가 없고 전역 검색 operation도 없다.
- 최소 가산안: 기존 listOrders에 검색 필터를 추가하고 상품명 검색과 조합할지, 권한이 적용된 검색 endpoint를 만들지 계약 author가 결정한다. 번호·이름의 일치 방식·반환 결과·페이지네이션·개인정보 가림 후 검색 가능 범위가 필요하다.
- 정책 판단: 검색 대상은 기획에 확정돼 있다. 검색 일치 방식과 개인정보 가림 이후 동작은 필요한 경우 기획 확인을 받아야 한다.

## 영향 소비자와 재개 조건

- 계약 선행 작업: OpenAPI, API.md, 계약 fixture, 관련 provider 계약 시험과 generated type을 같은 승인 판으로 갱신한다. ProductPage·Dashboard의 기존 소비자와 `scripts/web-api-types.ts`의 생성 범위를 함께 점검한다.
- 이번 FE 영향: 공통 WorkShell, useProductIndex, api.ts projection, DashboardHeader, 상품 상세, 상품별 주문/발주/예외 읽기 화면, 기존 Playwright 셸 시나리오다. 생성 타입에서 OrderPage·BatchPage·ExceptionPage·ListingPage 참조 범위를 확장해야 한다.
- provider 성공 API는 별도 작업 T277-72와 구분한다. 승인 계약 기반 fixture로만 브라우저 성공 흐름을 검증하고 실제 성공 연동이라고 쓰지 않는다.
- 디자인 확인: 홈 가운데 칸의 용도는 기획상 디자인 결정 대상이다(`SERVICE_SPEC.md:353`). T236-80 승인안에서 채택한 배치/좁은 화면 전환을 인계받아야 한다. 승인 수치인 상품명 40px·본문/목록 15px·보조 13px·메뉴 232px은 토큰 원본의 현재 title 48px·body 16px과 다르므로 T236-82의 해당 역할 이름까지 함께 인계받는다.
- 재개 조건: 위 쟁점의 확정 응답 및 선행 계약 PR/소비 판, 홈 가운데 칸의 승인 근거가 기록되면 그 결과에 맞춰 셸 구현을 시작한다. 새 색 확정은 T236-82 main 병합 인계를 따른다.
- 현재 완료 판정 없음. 원격 CI 7잡·Chromium 실행/성공/실패/건너뜀 수·캡처·디자인 매핑은 구현 PR에서 검증할 항목으로 남아 있다.
