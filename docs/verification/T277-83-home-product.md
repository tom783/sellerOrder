# T277-83 제품형 홈 구현·V2 확인

로컬 출처는 [capture-source.json](evidence/T277-83/capture-source.json)의 sourceHead·buildId·관찰 시각으로 고정한다. PR head의 원격 CI는 PR 본문에 별도로 기록하며 로컬 결과와 구분한다.

## 기준과 범위

- 시작 HEAD와 fetch한 main은 `7ce777e5ee2bf565a8b1a814acbd3b356ca9b3c1`로 일치했다. 선행 [공통 셸 #85](https://github.com/tom783/sellerOrder/pull/85) 병합을 포함한다. 작업공간 브랜치 `tom783/T277-83-home-product-shell`만 수정했다.
- 같은 main의 [조회 계약 #83](https://github.com/tom783/sellerOrder/pull/83), [DEC-039·SCR-01·COPY #91](https://github.com/tom783/sellerOrder/pull/91), `design/base.tokens.json`, `design/blocks/product-index-row.md`·`product-sales-row.md`, `design/map.json`, `docs/tech/CI_PLAN.md`를 읽었다.
- 승인 입력은 [비교판 C](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=424-66213)와 [5회 흰 면·선택 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=427-65881)이다. 공식 Figma 도구로 C의 실제 화면 `424:66459`·상호작용을 읽었다. 5회 노드는 공식 조회가 `node not found`를 반환해 조정자에게 현재 판과 대응 후보를 보고했다. 지정된 실물 PNG `03_outputs/T236-85/1440-기본.png`·`1440-제품-선택.png` 및 `T236-84/3-흰-바탕.png`를 원본 체크아웃에서 읽기 전용으로 직접 열고 대조했다. Figma 본문은 수정하지 않았다.
- 작업 중 최신 main `48529b32407a1911d3e6b3b23ebd2ba4bc36cb3b`([#86](https://github.com/tom783/sellerOrder/pull/86))을 확인했다. 시작점 이후 DB 계약 문서 13개만 바뀌었고 웹·토큰·홈 읽기 계약 변경은 없다. 해당 main CI는 [50316368059](https://github.com/tom783/sellerOrder/actions/runs/50316368059) success다. 문서 분기의 성공을 앱 실행 근거로 쓰지 않는다.
- R137 범위대로 숫자는 읽기 전용이다. 버튼·링크·tabindex·거르기 핸들러·pointer 커서를 붙이지 않았다. T277-85 숫자 거르기 계약, T277-84 좁은 폭 메뉴 접기, T277-72 실제 읽기 공급자, API·서버·DB·인프라·운영 데이터는 이 변경에 포함하지 않았다.

## 구현과 재사용

`WorkShell`이 홈에서도 기존 `ProductIndex`를 한 번 렌더한다. 행·검색·work_priority 정렬·cursor·연결 필요 snapshot·조회 상태를 같은 훅과 부품으로 소비한다. 홈 행은 `/?product=<id>`로 선택하므로 왼쪽 홈의 `aria-current`와 메뉴 좌표를 유지한다. 제품 화면의 행은 기존 `/products/<id>` 경로를 유지한다.

`DashboardHeader`는 상단 제목·세 수량 자리를 유지하고 그 아래에 기존 판매처 상태 또는 공통 `ProductDetail`을 조립한다. 선택 풀기는 product만 제거하며 검색 메모리·비민감 필터를 유지한다. 상세는 목록 밖 상품도 별도 조회하고 기존 abort/key 경계로 늦은 응답을 차단한다. 명시적 주문·발주·예외·판매 금액·발주 설정 링크는 해당 화면의 기존 계약 경로와 메뉴로 이동한다. 새 상태 라이브러리·API adapter·조회 훅·데이터 타입 복제는 없다.

수량은 `Dashboard.counts`만 쓰며 배열 길이·상품 합계로 계산하지 않는다. 첫 칸의 흰 면·1px 테두리와 숫자 72/80·800·-3% 토큰을 유지하고 긴급 숫자는 승인 상태색을 쓴다. 첫째·셋째 단위는 건, 셋째 이름은 남은 할 일이다. 확인된 0·미지원·확인 중·확인 불가·이전 발주 날짜·각 관찰 시각을 구분한다. 대시보드 로딩·실패 중에도 세 칸과 별도의 상품 상세는 유지된다.

공통 상세는 홈에서 사진·제목 간격만 승인 배치에 맞춘다. 제품 경로의 상세 크기·바로가기·데이터 처리에는 변경이 없다. 디자인 블록의 코드 export·props는 동일하여 `design/map.json` 코드 칸 수정은 필요하지 않았다.

## 지원 조회와 남은 계약

| 요구 | 현행 승인 데이터와 이번 처리 |
| --- | --- |
| 판매처 상태·마지막 수집 | Dashboard.connections.state/lastSuccessAt으로 기존 요약을 유지한다. 연결 없음과 기록 없음을 구분한다. |
| 상품별 판매 금액·공급가 차액 | Product.revenue는 공통 목록·개별 상세에서 이미 소비하므로 그대로 보존한다. 미확인 제외·공급가 모름·음수 차액도 기존대로다. |
| 홈 본문의 상품별 판매 비교표·정확한 합계 | Dashboard.revenue는 seller 전체 Revenue 하나이며 상품별 비교 행 공급이 아니다. ProductPage는 최대100개 cursor 부분 목록이다. 기존 홈은 상품별 비교표를 소비하지 않았다. 부분 목록으로 전체 비교표나 합계를 만들지 않는다. 기본 홈은 승인된 기존 판매처 요약을 표시하고, 상품별 값은 목록·선택 상세에서 읽는다. |
| 정확한 종류별 남은 할 일 | counts.otherTodos는 비중복 전체 수이나 exceptionGroups의 count/urgentCount는 종전 의미다. 종류별 정확한 비중복 수를 클라이언트 뺄셈으로 만들지 않는다. T277-85 계약 보강 후 별도 소비가 필요하다. |
| 숫자 조건별 전체 상품·상품과 무관한 할 일 | 현행 ProductPage의 부분 목록, urgentItems/openBatches 표시용 배열은 전체 집합이 아니다. 임시 클라이언트 필터·표시용 재집계·빈 동작을 두지 않는다. |

## 로컬 검사와 회귀

[검사 원문](evidence/T277-83/) 기준이다. fixture는 `tests/e2e/fixtures.ts`의 합성 데이터다. 실제 읽기 공급자 성공이나 운영 판매 데이터를 검증한 것으로 쓰지 않는다.

| 검사 | 결과 |
| --- | --- |
| pnpm lint·typecheck | 성공, 오류·경고 0 |
| pnpm unit | contracts1+db1+toss89+server44+web24+worker13 = 172건 성공 |
| pnpm ci:contract | 329건 성공 |
| 토큰·웹 API 타입 재현 | pnpm tokens:check·api:web-types:check 성공 |
| pnpm audit --audit-level high | 알려진 취약점 0 |
| production build | 전체 pnpm build 성공 후 최종 CSS 판의 웹 production build 성공 |
| Chromium 전체 회귀 | 기존51+홈10 = 61건 성공, 실패·불안정·건너뜀 0 |
| 디자인 문서 검사 | ds_check 오류0·경고0 |

새 회귀는 같은 목록·정렬·키보드 선택/선택 풀기·뒤로가기/새로고침·메뉴 위치/좌표·숫자 유지·검색과 선택 독립·제품 화면 전환·상세 응답 경합·대시보드 실패와 상세 독립·로딩/빈/실패/인가 거부·정상 cursor/400/410/snapshot 재시작·연결 필요·명시적 상세 경로를 확인한다. 숫자 칸에는 조작 요소가 없고 커서는 auto인지도 검사한다. 기존 51건의 확인0/구 응답/미확인/전날 날짜/특수ID/판매 금액/실제 미구현 읽기 오류 회귀를 함께 실행했다.

좁은 수량 줄바꿈을 실물에서 발견해 회귀를 추가했다. 최초 숫자 두 줄 문제를 보정한 뒤 단위 8px 잘림이 새 시험에서 실패해 여백을 다시 맞췄다. [수정 전](evidence/T277-83/diagnostics/numeric-wrap-before.png)·[단위 잘림 실패 원문](evidence/T277-83/diagnostics/numeric-unit-before.log)과 최종 실측을 분리한다. 최종 1440·1289·1288·1024·390·320 폭에서 숫자는 72px/80px 한 줄, 수량·작업면 내부 넘침 0이다. 더 긴 수량은 숫자를 분절하거나 자르지 않고 해당 수량 줄에서 가로 이동해 읽는다.

로컬 DB 통합·Docker Actionlint·이미지 검사는 실행하지 않았다. 이 부분과 저장소의 전수 게이트는 PR 동일 head 원격 CI 7잡에서 별도로 확인한다.

첫 PR head의 원격 static은 Gitleaks `generic-api-key` 12건으로 실패했다. 같은 시험 병합의 전체 tracked snapshot을 기존 Gitleaks v8.30.1 `dir --redact` 설정으로 재현했고, 모두 `capture-source.json`에 자동 생성한 소스 파일 검증 해시였다. 실제 파일로 12건을 대조해 자격 증명이 아님을 확인했다. 불필요한 파일별 해시 목록은 제거하고 고정 sourceHead·빌드ID·git diff 경로 대조로 추적성을 유지했다. 수정된 같은 전체 입력의 로컬 재검사는 탐지0·종료0이었다. [값을 뺀 규칙·파일·줄·분류 기록](evidence/T277-83/static-finding-summary.json)을 남겼으며 검사 예외·비활성화·강제 push는 하지 않았다. 후속 head의 원격 결과는 PR 본문에서 구분한다.

## 메모 네 줄과 렌더 대조

- 색: 바탕 #FFFFFF · 보조 면 #F8FAD9 · 본문 #1B2030 · 보조 글자 #505A70 · 주 행동 #E9F12B. 긴급 #B03936은 실제 긴급 수량에만 쓴다.
- 글꼴: Pretendard 한 벌. 제품명40/50·본문15/22·보조13/20, 홈 숫자72/80·800. tabular-nums·keep-all 유지.
- 첫 화면 배치: 왼쪽 메뉴232 · 가운데 같은 제품 목록366 · 오른쪽 제목과 세 수량, 그 아래 판매처 상태/선택한 공통 상세.
- 대조: 해당 없음. 승인된 흰 세 칸 업무 화면을 조립하며 주 행동 시트론과 선택 면을 재사용했다.

승인 PNG와 production 렌더를 원래 크기로 직접 열었다. 1440×1024에서 메뉴/목록 경계 x232/x598, 수량 시작 x638/y112가 승인판과 같다. 실제 fixture 103/250/210은 시안 2/3/6과 다르며, 제품 사진은 API null에 따른 기존 중립 빈자리다. 시안의 긴급 사유·공급처·종류별 나눔·전체 판매 비교표는 현재 조회가 지원하는 값으로 발명하지 않는다. 공통 목록에는 현행 승인된 기간·정렬 금액·미확인 문구가 있어 시안보다 행이 높다. 공통 상세의 주문/발주/예외/판매 링크와 추가 판매 설명은 기존 부품 표현을 유지했다. 상태별 관찰 시각 때문에 실제 숫자 칸의 높이는 시안보다 크다. 시각 합격을 자가 인증하지 않고 디자인 총괄 사후 검수 대상으로 남긴다.

| 화면 | 위·아래 | 좁은 폭 오른쪽 |
| --- | --- | --- |
| 기본 1440×900 | [위](evidence/T277-83/render/home-default-1440x900-top.png) · [아래](evidence/T277-83/render/home-default-1440x900-bottom.png) | — |
| 선택 1440×900 | [위](evidence/T277-83/render/home-selected-1440x900-top.png) · [아래](evidence/T277-83/render/home-selected-1440x900-bottom.png) | — |
| 승인 대응 1440×1024 | [기본](evidence/T277-83/render/home-default-1440x1024-top.png) · [선택](evidence/T277-83/render/home-selected-1440x1024-top.png) | — |
| 1024×768 | [기본](evidence/T277-83/render/home-default-1024x768-top.png) · [선택](evidence/T277-83/render/home-selected-1024x768-top.png) | [기본](evidence/T277-83/render/home-default-1024x768-right.png) · [선택](evidence/T277-83/render/home-selected-1024x768-right.png) |
| 390×844 | [기본](evidence/T277-83/render/home-default-390x844-top.png) · [선택](evidence/T277-83/render/home-selected-390x844-top.png) | [기본](evidence/T277-83/render/home-default-390x844-right.png) · [선택](evidence/T277-83/render/home-selected-390x844-right.png) |
| 최소320×568 | [기본](evidence/T277-83/render/home-default-320x568-top.png) · [선택](evidence/T277-83/render/home-selected-320x568-top.png) | [기본](evidence/T277-83/render/home-default-320x568-right.png) · [선택 아래](evidence/T277-83/render/home-selected-320x568-right-bottom.png) |

캡처는 기본·선택 5폭의 위/아래·좁은 폭 오른쪽/오른쪽 아래32장과 상태10장, 합계42장이다. [고정 해시](evidence/T277-83/capture-sha256.json)·[실측](evidence/T277-83/render-geometry.json)·[읽기 미구현 실제 응답](evidence/T277-83/render/state-real-read-unimplemented.png)으로 대조한다. 데스크톱 아래 캡처는 작업면과 목록을 각각 끝까지 내린 화면이다.

`screen-lint --work`: [기본](evidence/T277-83/home-lint.log) FAIL0·경고2(W5 큰 숫자 세 칸, W6 표 없음)·예외3, [선택](evidence/T277-83/home-selected-lint.log) FAIL0·경고1(W6 표 없음)·예외3. W5는 승인된 홈 구조이고 W6는 현재 지원 조회 범위의 표 없음이므로 임의 표로 채우지 않는다. 새 예외 속성은 추가하지 않았다.

기존 #85의 R136 임시 F12 범위가 홈·제품 목록·직접 상세에 이미 있었다. 같은 바깥 최소 폭1182를 유지하여 1024/390/320의 가로 넘침은 각각158/792/862px로 기존과 같다. 작은 첫 화면은 여전히 메뉴/목록 일부만 보여 오른쪽으로 가로 이동해야 한다. 이번 작업이 모바일 가독성을 완성한 것으로 보고하지 않는다. T277-84의 오너 좁은 메뉴 결정 적용 전까지 기존 차이로 남긴다.

끝 점검 · 4칸 자가 확인 · 4절 신규 해당0개 · 기존 F12 범위 유지 · 캡처42장 · 고친 것: 제품형 조립·흰 수량 칸·선택 상세·숫자/단위 줄바꿈 · 검사: 기본 FAIL0/경고2/예외3, 선택 FAIL0/경고1/예외3 · 새 예외0.

핵심 가치 점검: 시작점은 상품 목록이고 선택 상품명과 다음 행동이 그 자리에 있다. 판매처를 최상위 구조로 올리지 않았으며 금액 미확인·공급가 모름을 0이나 이익으로 바꾸지 않았다. 숫자와 홈 배지는 seller 전체 동일 counts를 사용한다.

## R138·기획 #94 병합판 후속 인수

앞 절의 R137 검증은 그때 고정한 출처다. 최신 후속 근거는 별도의 [R138 출처](evidence/T277-83-r138/capture-source.json)·[회귀](evidence/T277-83-r138/e2e.log)·[캡처](evidence/T277-83-r138/render/)로 구분한다. 이전 head CI를 새 판의 근거로 사용하지 않는다.

- `origin/main`의 [#94 병합](https://github.com/tom783/sellerOrder/pull/94) `6639f08657305acafb72adf3860a77277d453f56`을 일반 merge로 인수했다. SCR-01 ④와 planning 원장의 DEC-039가 처리 줄 단위·상품 연결 분류·검색과 전체 범위를 명시함을 대조했다. 위키 충돌은 새 문장을 쓰지 않고 Git union으로 양쪽에서 생성된 로그를 보존했다.
- 상품 연결 필요·판매 옵션 재확인/재확인필요·상품 매칭 필요는 합성 `Exception` fixture 세 처리 줄에서 모두 발주·상품으로 지정했다. 영향 주문이 각5건이어도 홈 전체 수량이나 종류별 수를 이 배열에서 계산하지 않는다. `synthetic_product_mapping`은 스키마 허용 문자열의 시험용 kind이며 실제 registry·공급자 업무 실행 검증이 아니다.
- 기존 예외 목록은 승인 `Exception.category`를 런타임 투영에서 버려 화면에 표시하지 않았다. 이번에는 그 기존 필드를 그대로 읽고 상품명 아래에 표시한다. 클라이언트가 kind나 문구를 보고 재분류하지 않으며 API·서버·DB 계약은 바꾸지 않는다. fixture 세 줄은 OpenAPI Exception 스키마로도 검증한다.
- 연결 필요 목록 fixture 첫 줄에 제안있음과 재확인필요가 함께 있는 경우를 보존했다. 재확인필요를 연결·실행기로 다시 이름 붙이거나 단일 대표 상태로 줄이지 않는다. 검색·선택·선택 풀기에서도 가운데 전체 연결 필요37개와 숫자103/250/210은 유지된다.
- 홈의 종류별 나눔과 상품과 무관한 행은 기존에 표시하지 않았고, 승인 조회가 없어 이번에도 새로 계산하거나 만들지 않는다. 연결·실행기는 판매처 로그인·인증·접근과 실제 기기 일만이라는 R138 정의를 소비하며, 상품 연결37개를 무관한 행으로 이동하지 않는다. 개별 상품 없는 새 예외/기기 자료나 숫자 거르기를 시험 fixture로 발명하지 않았다. 오늘 발주 거르기에서 무관 줄 숨김과 신규 숫자 필터는 T277-85 이후다. 수량은 계속 읽기 전용이다.
- 최소 회귀1건을 추가해 홈 검색·선택·전체 연결 필요 유지 → 명시적 상품 예외 이동 → 세 상품 연결 처리 줄의 발주·상품 표시 → 홈 복귀·선택 풀기와 수량 유지까지 확인한다. 전체 Chromium은 기존61+R138 1건=62건으로 다시 실행한다.

새 렌더에는 홈의 검색/선택 유지, 상품 예외의 세 분류, 연결 필요의 재확인필요를 별도로 캡처한다. 기본·선택5폭 캡처와 `--work`도 새 출처로 다시 확보한다. 홈의 바깥 최소 폭과 F12 예외 범위는 바꾸지 않았다. 개별 예외 화면은 R138 전 production 빌드와 후속 빌드의 `--work`를 나란히 남겨, 기존 좁은 폭 실패를 새 분류 표시로 생긴 실패와 구분한다. 새 예외는 승인하거나 추가하지 않는다. static 오탐 수정과 보안 검사 설정도 유지한다.

R138 로컬 결과: Chromium62건 성공·실패/불안정/건너뜀0, unit172건·contract329건·lint/typecheck·생성물 재현·planning 검사·production 웹 빌드 성공, 디자인 문서 오류0/경고0. [검색·선택 중 전체 연결 필요 유지](evidence/T277-83-r138/render/r138-home-search-selected.png)·[상품 연결 세 줄의 발주·상품](evidence/T277-83-r138/render/r138-product-todos.png)·[재확인필요와 전체37개](evidence/T277-83-r138/render/r138-connection-recheck.png)를 원래 크기로 직접 열고 브라우저에서도 확인했다. [고정45장 해시](evidence/T277-83-r138/capture-sha256.json)·[5폭 기본/선택 실측](evidence/T277-83-r138/render-geometry.json)은 R138 출처로 분리했다.

후속 `--work`: [홈 기본](evidence/T277-83-r138/home-lint.log) FAIL0/경고2/예외3, [홈 선택](evidence/T277-83-r138/home-selected-lint.log) FAIL0/경고1/예외3. [변경 전 개별 예외](evidence/T277-83-r138/exceptions-baseline-lint.log)와 [변경 후 개별 예외](evidence/T277-83-r138/exceptions-lint.log)는 둘 다 **FAIL3/경고1/예외0**이다. F12는390/320/1024에서792/862/158px로 동일하다. 홈·제품 경로에 한정된 기존 R136 예외를 판매 예외 화면으로 넓히지 않았다. 이 기존 실패를 통과나 승인 예외로 표시하지 않으며 좁은 폭 대응은 T277-84로 남긴다. 추가 분류 표시에 따른 신규 FAIL은0이다.

끝 점검(R138) · 상품명 먼저·기존 API 종류 표시·미확인 금액 보존·수량 읽기 전용 확인 · 새 캡처45장 · 홈 기본0/2/3·홈 선택0/1/3·개별 예외3/1/0(변경 전후 동일) · 새 예외0 · 시각 합격·독립 코드 검수·병합은 개발/디자인 총괄 단계다.
