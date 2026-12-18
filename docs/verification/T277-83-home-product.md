# T277-83 제품형 홈 — R139 후속 검증

현재 제출판은 R139다. 최신 검증 세트는 **51장**이며 PR 본문도 같은 [출처](evidence/T277-83-r139/capture-source.json)·[캡처 해시](evidence/T277-83-r139/capture-sha256.json)를 가리킨다. 과거 R137·R138 자료는 끝의 별도 링크로 구분한다. 현재 PR head와 같은 원격 CI는 PR 본문에 기록한다.

## 기준과 범위

- 시작 head `74d816e373c53cc7cb2583d663177f56815d46ac`, main `6639f08657305acafb72adf3860a77277d453f56`([기획 #94](https://github.com/tom783/sellerOrder/pull/94)). R137·R138과 DEC-039·SCR-01, [조회 #83](https://github.com/tom783/sellerOrder/pull/83), [공통 셸 #85](https://github.com/tom783/sellerOrder/pull/85)를 유지한다.
- 승인 기준은 T236-85 기본·선택 PNG와 T236-84 흰 바탕 PNG, [Figma C](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=424-66213)다. 기존 5회 Figma 노드의 조회 불가는 지정 PNG로 대조한 근거를 보존한다. Figma 본문·정책·토큰 원본은 수정하지 않는다.
- 이 작업공간 전용 브랜치와 PR #93만 쓴다. API·서버·DB·인프라·운영 데이터·새 조회·숫자 거르기를 추가하지 않는다.

## 제품형 홈과 R138 유지

홈은 기존 WorkShell·ProductIndex·행·검색·work_priority 정렬·cursor·연결 필요·ProductDetail을 재사용한다. 홈의 `/?product=<id>` 선택과 풀기는 홈 메뉴 위치·전체 counts·검색 메모리·비민감 필터를 유지한다. 명시적 주문·발주·예외·판매 금액·발주 설정 링크는 기존 계약 경로와 메뉴로 간다.

상품 연결 필요·판매 옵션 재확인/재확인필요·매칭 필요의 합성 처리 줄3개는 발주·상품이다. 예외 화면은 기존 승인 Exception.category를 그대로 표시하며 kind나 문구에서 재분류하지 않는다. 연결·실행기는 판매처 로그인·인증·접근과 실제 기기 일만이다. 가운데 전체 연결 필요37개는 검색·선택·풀기에서도 유지된다. R138의 재확인필요와 제안있음 복수 상태, 기존 제품 화면과 읽기 상태 회귀도 함께 확인한다.

## R139 경로와 수량 수정

세 동적 페이지는 공통 `decodeProductRouteId`를 쓰며 잘못된 값은 Next `notFound()`로 보낸다. 순수 `tryDecodeProductId`를 서버 경계·메뉴 경로 해석에서 재사용한다. 정상 ID는 한 번 디코딩한 원문을 ProductDetail이 API 경로에서 한 번 인코딩하는 기존 흐름을 유지한다.

현재 설치 Next16.5.1 production은 raw malformed ID를 페이지 진입 전에 해석해 text/plain HTTP500으로 끝내므로 페이지 경계만으로는 충분하지 않았다. 기존 요청 입구는 개발 전용 서버뿐이었다. 새 `apps/web/proxy.ts`는 제품 matcher 안에서 기본·sales·fulfillment 세 경로 모양의 ID 구간만 검사해 표준 Next not-found 경계에 HTTP404로 rewrite한다. 정상 요청은 URL·쿼리 변경 없이 통과하고 다른 정적 제품 화면도 기존 경로를 쓴다. 전역 URL 정규화 설정은 바꾸지 않았다. [공식 Proxy 실행 순서](https://nextjs.org/docs/app/api-reference/file-conventions/proxy#execution-order)를 읽고 실제 설치 빌드의 Proxy 생성·도달 여부를 검증했다.

malformed3종×세 경로9개가 실제 HTTP404이고 세 경로의 브라우저404 화면도 확인한다. 인코딩한 정상 퍼센트 문자열 `%E0%A4%A`와 기존 특수문자·리터럴 `%2F` ID는 정상 상세와 바로가기·쿼리를 유지한다. 이 회귀는 URIError나 500을 성공으로 세지 않는다.

수량은 계속 읽기 전용이다. 확인된 긴급0은 기본 글자색, 확인된 양수만 기존 긴급색이다. 내부 가로 스크롤을 없애 자동 탭 정지점을 만들지 않는다. 일반 세 자리 수량의 72/80은 보존하고 긴 수량은 기존 caption~metric 글자 크기 범위 안에서 칸 폭에 맞추며 단위를 다음 줄에 둔다. 1,000·Number.MAX_SAFE_INTEGER에서 원문 수치·단위를 보존하고 값/작업면의 내부 넘침과 마지막 제품 행 다음 실제 Tab 대상을 확인한다. 새 시각 토큰은 없고 대응표는 바뀐 코드 props만 갱신한다.

## 지원 조회와 남은 것

| 요구 | 현행 처리·의존성 |
| --- | --- |
| 판매처 상태·마지막 수집 | Dashboard.connections의 기존 state/lastSuccessAt 요약을 유지한다. 연결 없음·기록 없음도 구분한다. |
| 상품별 판매 금액·공급가 차액 | 기존 Product.revenue의 목록·선택 상세 소비를 보존한다. 미확인 제외·공급가 모름·음수 차액을 유지한다. |
| **BR-018 기본 오른쪽 상품별 판매 현황** | **T277-85 승인 조회에 의존한다.** 현재 Dashboard.revenue는 seller 전체 값 하나이고 ProductPage는 최대100개의 cursor 부분 목록이므로 비교표나 전체 합계를 임의 산출하지 않는다. |
| 종류별 비중복 수·상품과 무관한 행 | 승인 조회가 없어 새로 계산하거나 만들지 않는다. 상품 연결37개를 무관 행으로 옮기지 않는다. |
| 숫자 필터·오늘 발주 거르기의 무관 행 숨김 | T277-85 이후 범위다. 임시 클라이언트 필터·표시용 재집계·빈 동작을 두지 않는다. |
| 실제 읽기 공급자·좁은 메뉴 | T277-72·T277-84 후속이다. fixture 성공을 실제 공급자나 모바일 가독성 완료로 쓰지 않는다. |

## 검증과 최신 렌더

최신 로그는 [R139 폴더](evidence/T277-83-r139/)다. fixture는 합성 데이터이며 실제 읽기는 기존 미구현 오류를 별도로 확인한다. 원격 CI는 현재 PR head와 run headSha를 대조하고 실제7잡·Gitleaks·Chromium 실행 로그를 확인한다.

로컬 Chromium은 기존62건에 malformed 세 경로1건과 0 색상·긴 수량·실제 탭 순서1건을 더한64건 모두 성공했고 실패·불안정·건너뜀0이다. 기존 정상 특수문자·직접 경로·바로가기·검색·뒤로가기·인가·빈/로딩/실패·cursor400/410/snapshot·확인0/미확인/과거 시각·R138 분류도 포함한다. unit172건·contract329건·lint/typecheck·planning·생성물 재현·production 웹 빌드와 디자인 문서 검사도 성공했다. [추가 회귀 실측](evidence/T277-83-r139/regression-observations.json)을 남겼다. 기존 DB/모의 서버 integration은 실제 읽기 공급자를 대신하지 않으며 build의 기존 서버 이미지 미구현 안내도 보류로 구분한다.

- 색: 바탕#FFFFFF · 선택 면#F8FAD9 · 본문#1B2030 · 보조#505A70 · 주 행동#E9F12B, 양수 긴급#B03936. 확인0은 기본색이다.
- 글꼴: Pretendard 한 벌, 제품명40/50·본문15/22·보조13/20, 보통 수량72/80·800. 긴 수량만 기존 토큰 범위에서 반응형으로 줄인다.
- 첫 화면 배치: 메뉴232 · 동일 제품 목록366 · 오른쪽 세 수량과 판매처 요약/공통 상세. 큰 수량은 같은 칸 안에서 단위가 다음 줄로 간다.
- 대조: 해당 없음. 승인된 흰 세 칸과 역할 토큰을 유지한다.

| 최신 캡처 | 기본 | 선택/변경 부분 |
| --- | --- | --- |
| 1440×900 위 | [기본](evidence/T277-83-r139/render/home-default-1440x900-top.png) | [선택](evidence/T277-83-r139/render/home-selected-1440x900-top.png) |
| 1440×900 아래 | [기본](evidence/T277-83-r139/render/home-default-1440x900-bottom.png) | [선택](evidence/T277-83-r139/render/home-selected-1440x900-bottom.png) |
| 승인 대응1440×1024 | [기본](evidence/T277-83-r139/render/home-default-1440x1024-top.png) | [선택](evidence/T277-83-r139/render/home-selected-1440x1024-top.png) |
| 1024×768 | [기본](evidence/T277-83-r139/render/home-default-1024x768-top.png) | [오른쪽](evidence/T277-83-r139/render/home-selected-1024x768-right.png) |
| 390×844 | [기본](evidence/T277-83-r139/render/home-default-390x844-top.png) | [오른쪽](evidence/T277-83-r139/render/home-selected-390x844-right.png) |
| 최소320×568 | [기본](evidence/T277-83-r139/render/home-default-320x568-top.png) | [오른쪽 아래](evidence/T277-83-r139/render/home-selected-320x568-right-bottom.png) |
| 확인0·긴 수량 | [확인0](evidence/T277-83-r139/render/state-zero.png) | [긴 수량1440](evidence/T277-83-r139/render/r139-long-1440x900.png) · [1024](evidence/T277-83-r139/render/r139-long-1024x768-right.png) · [320](evidence/T277-83-r139/render/r139-long-320x568-right.png) |
| malformed404 | [기본](evidence/T277-83-r139/render/r139-not-found-overview.png) | [판매](evidence/T277-83-r139/render/r139-not-found-sales.png) · [발주 설정](evidence/T277-83-r139/render/r139-not-found-fulfillment.png) |
| R138 유지 | [검색·선택](evidence/T277-83-r139/render/r138-home-search-selected.png) | [분류](evidence/T277-83-r139/render/r138-product-todos.png) · [재확인필요](evidence/T277-83-r139/render/r138-connection-recheck.png) |

최신51장 = 기본/선택5폭32장 + 상태10장 + R138 변경 부분3장 + R139 긴 수량3장 + 세 경로404 3장이다. [출처](evidence/T277-83-r139/capture-source.json)·[해시](evidence/T277-83-r139/capture-sha256.json)·[5폭 실측](evidence/T277-83-r139/render-geometry.json)으로 고정한다. 렌더를 원래 크기로 열어 대조하되 시각 합격을 자가 인증하지 않는다.

홈 기본 끝 점검 — 검사: FAIL 0 · 경고 2 · 예외 3

홈 선택 끝 점검 — 검사: FAIL 0 · 경고 1 · 예외 3

[긴 수량 별도 검사](evidence/T277-83-r139/long-lint.log)는 검사: FAIL 0 · 경고 1 · 예외 3이다. [긴 수량 실측](evidence/T277-83-r139/metric-long-geometry.json)에서 숫자 전체와 단위가 보존되며 내부 넘침0을 확인했다.

기존 R136 F12 예외는 홈·제품 경로에 한정한다. 개별 판매 예외 경로는 변경 전후 FAIL3/경고1/예외0이며390/320/1024의 가로 넘침792/862/158px로 같다. 이 기존 실패를 승인 예외나 통과로 표시하지 않고 새 예외를 추가하지 않는다. 바깥 최소 폭1182와 작은 첫 화면에서 가로 이동하는 차이는 T277-84 범위다.

핵심 가치 점검: 상품이 시작점이고 상품명·다음 행동이 그 자리에 있다. 판매처를 최상위 구조로 올리지 않았고 미확인 금액을0/이익으로 바꾸지 않았다. 수량은 전체 counts만 소비하며 읽기 전용이다.

## 보존한 이전 근거

[초기 구현 근거](evidence/T277-83/)·[R138 근거](evidence/T277-83-r138/)는 과거 판이다. 초기 Gitleaks generic-api-key12건은 검증용 파일 해시였고 불필요한 목록을 제거했다. [값 없는 분류 기록](evidence/T277-83/static-finding-summary.json)을 보존하며 검사 설정·예외·비활성화·강제 push는 바꾸지 않는다. 이전 head의 CI를 R139 결과로 전용하지 않는다.
