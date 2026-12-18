> 이 문서는 공급자 인수 전 초안의 이력이다. 실제 조회 통합판은 [T277-87-read-integration.md](T277-87-read-integration.md)를 따른다.

검증 입력: 전용 작업 공간 `T277-87-home-filters-sales` · 브랜치 `tom783/T277-87-home-filters-sales` · 소스 `61892dd36993dbb72a3dedcc45320c64429d10e8` · production 빌드 `z4xrbCWKZbtPWrnr00v0X` · 기준 main `ef3189910b2d78ca88f386d5acfeef4897a96593`/승인 #95·R144·DEC-039 · 관찰 2026-12-19 01:37~01:43 KST.

# 홈 숫자 거르기·상품별 판매 현황 — 구현 준비판

이 판은 승인 계약을 소비하는 화면과 전체 모집단의 순수 집계를 구현한 **검토용 초안**이다. 새 홈 HTTP/DB 공급자 연결·실제 경로 검증·독립 검수·병합은 선행 작업 인수 후 남는다. 합성 화면 성공을 실제 공급자 성공으로 판정하지 않는다.

## 입력·변경 경계

- 착수 main `65dc14e5f8af097ce86ac8aa992ddca99a0fc416`에 [제품형 홈 #93](https://github.com/tom783/sellerOrder/pull/93), [기획 #94](https://github.com/tom783/sellerOrder/pull/94), [DEC-039 #91](https://github.com/tom783/sellerOrder/pull/91), [홈 조회 #95](https://github.com/tom783/sellerOrder/pull/95)의 지정 병합이 모두 조상임을 확인했다. [R144 기획 #97](https://github.com/tom783/sellerOrder/pull/97)의 병합판도 같은 가지로 인수했다.
- [핵심 가치](../CORE_VALUE.md), FUNCTIONAL·SERVICE_SPEC SCR-01/BEH-EXC/BR-018, API §16~17, DB §3.2·Q01~08·§14, #95의 [숫자 계약 검증](T277-85-home-filter-contract.md)·[상품별 판매 검증](T277-85-home-product-sales.md), 실제 runtime 진입점을 대조했다.
- R145에 따라 R141의 계약 보완 세 건은 T277-90으로 이동했다. 이 PR은 API.md·OpenAPI·생성 타입·기존 계약 시험을 중복 수정하지 않는다. 보존 patch와 근거는 조정자에게 인계했다.
- R146: homeSnapshot은 처리 줄·차수·상품 집합/정렬, 기간별 salesSnapshot은 해당 행/합계를 고정한다. 같은 home token으로 새 기간의 매출/응답 asOf를 이전 집계 시각에 묶지 않는다. 파일 양식 변경은 T277-91 전까지 연결당 한 줄이며 file 범위를 가정하지 않는다. 900초 보존 창·read/job 범위는 최종 T277-90 및 공급자 판을 인수해 실제 경로에서 검증한다.

## 화면·순수 집계

세 숫자는 새 HomeSummary의 처리 줄 수량만 소비한다. 기존 Dashboard/counts와 공통 메뉴 배지는 기존 의미를 유지한다. 버튼의 선택/해제와 `aria-pressed`, 가운데 조건 표시/풀기, 공유 homeSnapshot, 전체 연결 필요 줄, 무관 작업 목록, 오늘 발주, 기본 상품별 판매 읽기를 연결했다. 요약 미지원/로딩/실패에서는 선택을 비활성화하고 확인되지 않은 수를0으로 만들지 않는다.

가운데 검색은 상품 API에만 적용하고 오른쪽 작업/판매 API에는 q·선택 상품·판매처 필터를 보내지 않는다. 선택한 상품은 기존 상세를 쓰며 무관 작업 목록을 열면 상품 선택을 푼다. snapshot 불일치·400/410 cursor·지연 응답·권한/빈/부분 상태를 기존 읽기 경계에서 처리한다. token·검색어는 URL/저장소/Referer에 복제하지 않는다.

판매 표는 API의 행과 전체 totals를 그대로 표시한다. 현재 페이지나 Dashboard 총액으로 재집계하지 않는다. 확인0·null·미수집/부분·음수 차액, 미확인 판매/공급가 제외·취소/반품 정보를 유지한다. 차액은 공급가가 확인된 동일 판매 부분집합이며 이익/마진으로 표시하지 않는다.

`HomeReadModel`은 서버 전용 전체 모집단 입력에서 처리 동작+정본 대상의 중복, 긴급 배타 귀속, 옵션별 상품 연관, 종류별 분할, KST 오늘 차수/포함 상품주문/전달 성공과 상품 membership을 계산한다. 원인 registry·현재 인가·snapshot/cursor 정책을 이 클래스가 임의로 만들지 않는다. 충돌하는 정본 입력은503으로 닫는다.

## 실제 공급자 조사·선행 결손

| 읽기·경계 | 승인된 원천·재사용점 | 현재 결손·인수 책임 |
| --- | --- | --- |
| 인증·tenant | OwnerSessions.authenticate → inTenant, sellerorder_app/RLS | 기존 구현 있음. 매 요청 현재 권한·활성/가림 fingerprint는 읽기 공급자에서 검증 필요 |
| listProducts/getProduct | Q01 products→sale_options, 전체 정렬키; Q04 orders/order_items/claims, `so_option_cost_at` | runtime repository/route 부재. 공통 T277-88 |
| 연결 필요 | Q03 sales_listings의 두 원문 키·현재 상태와 sales_sources, mapping_rules | 전체 그룹/별도 snapshot 공급자 부재. T277-88 |
| getDashboard | connections/checkpoints·exceptions·차수 및 기존 예외ID counts | runtime 읽기 부재. T277-88, 새 처리 줄 수로 덮어쓰지 않음 |
| 홈 처리 줄 | exceptions/exception_targets→order_items→sale_options→products, typed cause root | UNIQUE는 원인별이며 처리 한 번의 동치를 보장하지 않음. R144 원인별 action/target·read/job 범위 인수 필요 |
| 오늘 발주 | purchase_orders/po_lines/po_exclusions·delivery 성공 사실 | 같은 snapshot에서 전체 포함 order_item 중복 제거·현재 인가 JOIN 인수 필요 |
| 공유 읽기 | 기존 보존 창을 재사용하는 불투명 token/cursor | 착수 코드에 공급자·보존 창 구현 없음. R142 순서의 T277-89·90→88 선행 |

신규 runtime 응답을 fixture나 임시503으로 채우지 않았다. 실제 `/v1/home/*`와 상품 읽기는 아직 기존 NOT_FOUND 경계이며 미지원/오류 화면을 직접 검증한다. DB 계약·스키마·migration·인덱스·운영 데이터·CI 설정은 변경하지 않는다.

## 시각 기준·메모 카드

[지정 Figma](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=427-65881)의 node-not-found를 재현했다. #93이 직접 비교했던 승인 PNG를 원본 체크아웃에서 읽기/복사만 수행해 [기본](evidence/T277-87/approval/default.png)·[긴급 선택](evidence/T277-87/approval/urgent.png)으로 보존했다. [출처·해시·한계](evidence/T277-87/approval/source.json)의 SHA는 #95가 고정한 승인 PNG SHA와 같다. 현재 Figma 레이어/Auto Layout을 확인한 판정이 아니다.

- 색 토큰: 바탕 #FFFFFF · 선택 면 #F8FAD9 · 본문 #1B2030 · 보조 #505A70 · 주 행동 #E9F12B. 새 토큰 없음.
- 글자: Pretendard 한 벌, 기존 본문/보조/강조 역할과 큰 수량72/80·800. 긴 수량은 기존 caption~metric 범위에서 반응형으로 줄인다.
- 첫 화면: 기존 메뉴·상품 색인·오른쪽 세 숫자/관련 읽기. 상품 판매는 기존 판매 현황 행·합계 행 블록을 소비한다.
- 대조: 해당 없음. 승인된 흰 세 칸·선택 면·기존 블록의 역할을 유지한다.

직접 렌더에서 native button 내부의 세로 가운데 맞춤으로 숫자 기준선이 달라지는 점을 발견해 flex의 위쪽 정렬로 고쳤다. 공통 집계 시각과 같은 확인 시각은 상단 기준을 공유하고 실제로 다른 시각/과거 값은 개별 표시한다. 반복 확인 시각은 정상 판매 행에서 생략하고 미수집/부분/오래된 자료에는 실제 마지막 확인을 표시한다.

먼저 열린 [공통 메뉴 #96](https://github.com/tom783/sellerOrder/pull/96)의 main 병합판 ef31899를 같은 가지에 일반 병합했다. work-shell.tsx 한 곳의 충돌에서 메뉴 슬롯/접기 훅과 홈 조회/선택 상태를 모두 보존했고 globals.css는 자동 결합됐다. 새 소스61892dd의 V2·1024/모바일 캡처를 다시 실행했다. 원본 체크아웃은 수정하지 않았으며 이력 재작성·강제 push는 하지 않았다. 디자인 총괄의 사후 시각 검수는 자가 확인과 별도다.

## 검증 기록

메뉴 통합 후 준비판에서 타입/lint·전체 단위182건(서버49/웹29 포함)·계약362건·브라우저86건을 성공했다. 기존 실제 PG17.12/Next 인증·명령 통합44건은 메뉴 통합 전 실행한 회귀이며, 해당 HTTP/인가 runtime은 통합 전후 동일하다. 브라우저는 합성 fixture이며 새 홈 HTTP/DB 성공 증거가 아니다. [기존 통합 로그](evidence/T277-87/integration.log)·[격리 원천](evidence/T277-87/integration-source.json)·[브라우저 로그](evidence/T277-87/e2e.log)를 남긴다.

처음 브라우저의 오류 영역 선택자2건과 다음 회차의 해제 직후 관찰 타이밍1건이 실패했다. [첫 진단](evidence/T277-87/diagnostics/e2e-initial.log)·[두 번째 진단](evidence/T277-87/diagnostics/e2e-second.log)을 보존하고 메뉴 통합 전 회차는77/77, 새 메뉴 회귀를 포함한 통합 후 회차는86/86이다. 테스트를 건너뛰거나 재시도 성공으로 바꾸지 않았다. 설치된 로컬 PG17.12의 share/timezone 경로 문제로 initdb가 실패해 시스템 설치를 건드리지 않고 자체 Docker PG17.12의 임시 DB로 기존 회귀를 실행했으며 컨테이너는 종료/삭제했다.

메뉴 통합판 [V2 명령/시각/종료코드·소스 지문](evidence/T277-87/v2/result.json)의 lint/type/unit/contract/생성 타입·토큰/기획/CI scope/디자인/audit/build가 모두 종료0이다. [브라우저86건](evidence/T277-87/v2/e2e.log)도 실패·불안정·건너뜀0이다. [통합 전 V2](evidence/T277-87/v2-before-menu/result.json)는 별도 이력으로 보존한다. 원격7잡은 PR head와 run.headSha를 맞춰 PR 본문에 기록한다.

캡처35장은 동일 production 빌드에서 [출처·SHA·viewport 한계](evidence/T277-87/capture-source.json)로 고정했다. 명시7일 표시 기간과 고정30일 정렬을 구분하고, 상품의 표시 Revenue와 오른쪽 판매 행의 기간/값을 같은 fixture로 맞췄다. 현재 Figma 레이어와 실제 상품/수집 데이터 성공 증거가 아니다.

| 폭·상태 | 기본 | 숫자 선택 | 상품 선택 |
| --- | --- | --- | --- |
| 1440×900 | [위](evidence/T277-87/render/default-1440x900-top.png)·[아래](evidence/T277-87/render/default-1440x900-bottom.png) | [긴급 위](evidence/T277-87/render/urgent-1440x900-top.png)·[아래](evidence/T277-87/render/urgent-1440x900-bottom.png) | [위](evidence/T277-87/render/product-1440x900-top.png)·[아래](evidence/T277-87/render/product-1440x900-bottom.png) |
| 390×844 | [왼쪽](evidence/T277-87/render/default-390x844-top.png)·[상세 시작](evidence/T277-87/render/default-390x844-detail-left.png)·[오른쪽](evidence/T277-87/render/default-390x844-right.png)·[아래](evidence/T277-87/render/default-390x844-bottom.png) | [상세 시작](evidence/T277-87/render/urgent-390x844-detail-left.png)·[오른쪽](evidence/T277-87/render/urgent-390x844-right.png) | [상세 시작](evidence/T277-87/render/product-390x844-detail-left.png)·[오른쪽](evidence/T277-87/render/product-390x844-right.png) |
| 1024×768 | [전체](evidence/T277-87/render/default-1024x768-top.png) | [긴급](evidence/T277-87/render/urgent-1024x768-top.png) | [상품](evidence/T277-87/render/product-1024x768-top.png) |
| 최소320×568 | [왼쪽](evidence/T277-87/render/default-320x568-top.png)·[상세 시작](evidence/T277-87/render/default-320x568-detail-left.png)·[오른쪽](evidence/T277-87/render/default-320x568-right.png) | [상세 시작](evidence/T277-87/render/urgent-320x568-detail-left.png)·[오른쪽](evidence/T277-87/render/urgent-320x568-right.png) | [상세 시작](evidence/T277-87/render/product-320x568-detail-left.png)·[오른쪽](evidence/T277-87/render/product-320x568-right.png) |

[오늘 발주](evidence/T277-87/render/today-1440x900-top.png)는 무관 줄 없이 연결 필요 줄을 유지하고, [남은 할 일](evidence/T277-87/render/remaining-1440x900-top.png)은 선택 면·종류 분할을 유지한다. 1024에서는 예약 메뉴72·상품366·상세586으로 가로 이동이 없고 390/320은 #96의 기존 가로 이동 예외다. 상세 시작과 오른쪽 끝을 따로 열어 세 숫자·본문 양 끝을 확인했다.

끝 점검 · 4칸 통과 · 4절 해당 0개 · 예외 줄 2개 · 캡처: 데스크톱 위·아래6장, 390/320·1024 및 조건별29장 · 고친 것: 숫자 기준선·동일 기간 fixture·실제 가로 이동 캡처 · 기본 검사: FAIL 0 · 경고 2 · 예외 2.

긴급 선택 끝 점검 · 4칸 통과 · 4절 해당 0개 · 예외 줄 2개 · 같은 35장 · 검사: FAIL 0 · 경고 11 · 예외 2.

[기본 검사](evidence/T277-87/home-lint.log)·[선택 검사](evidence/T277-87/urgent-lint.log). W5는 승인된 기능 수량 세 칸, 선택 W3 9곳은 승인한 세 열 업무 줄 전체 폭, 선택 W6는 표가 아닌 목록이라는 관측이다. 기본 W6는 첫 화면에서 판매 표2행만 보인다는 밀도 경고이며 확인 상태·제외 안내와 기존 위쪽 요약 영역이 차지하는 높이를 함께 시각 검수에서 볼 지점으로 남긴다. 새 예외로 숨기지 않았다. F12의 1024 예외는 해제됐고 390/320의 R136 예외2건만 유지한다. staged 전체 tree의 [Gitleaks8.30.1](evidence/T277-87/v2/security.json)은 탐지0이며 CI/검사 예외는 바꾸지 않았다. 디자인 문서 점검은 오류0·경고0이며 Figma 구조 감사는 지정 노드 부재로 미실행이다.

지금 판을 실제 공급자 완료·시각 검수 통과·독립 검수 승인·병합 가능으로 표시하지 않는다. T277-89·90·88 인수 뒤 실제 홈4종/homeFilter·격리 DB·인가·공유900초/salesSnapshot을 증명한 판으로 재검증해야 한다.

핵심 가치 점검: 상품이 시작점이고 상품/옵션 연관을 보존하며 상품명 옆에 관련 업무를 둔다. 판매처/공급처를 최상위로 올리지 않았고 미연결 판매를 무관 작업으로 숨기지 않는다. 확인0과 미확인, 동일 판매 부분집합의 차액을 보존한다.
