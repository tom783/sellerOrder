T277-73-work-shell@tom783/T277-73-work-shell:39a77ae(clean·추적 파일) · 빌드 U8TSaZPuCYAjp8juwuLD7 / 2026-12-18 14:09:24 UTC · 기준 검수 msg_87ece546dddb 3항목·API #83·main 6affec7·DEC-038/R136 · 관찰 2026-12-18 14:10:06~14:11:27 UTC

# PR #85 조건부 검수 후속

기존 head `737d8e71940076db887ca0e3cc9b3b76cc98ff77`의 검수 세 항목만 수정했다. 코드 수정은 `51c6a30`, 최신 main 통합 뒤 관찰 후보는 `39a77ae93a2991a5124d523bd6735a440dac537a`다. 증거 문서를 넣은 최종 제출 head에서의 재실행과 원격 CI는 PR #85 본문에 별도로 고정한다. 이전 737d8e7의 40건을 현재 51건으로 재사용하지 않았다.

## 세 항목과 실제 근거

| 검수 항목 | 원인·수정 | 회귀 근거 |
| --- | --- | --- |
| 주문·발주·예외 더 보기 | 공통 훅의 기본 asOf 동등성 비교가 정상 커서를 재시작시켰다. 기본 비교를 없애고 명시적 snapshot 비교가 있는 경우에만 검사한다. | 세 목록 각각 첫 페이지 01:00Z·다음 페이지 01:01Z에 같은 정상 커서로 2행이 추가된다. productId·supplierId·도메인 필터와 기본 정렬을 유지한다. |
| 옛 주소 리디렉션 | searchParams를 옮길 때 q/cursor/snapshot을 걸러내지 않았다. 배열 처리 전에 세 키를 제외하며 나머지 값·중복·빈 문자열·리터럴 인코딩을 보존한다. | /orders·/purchases·/connections·/shop의 서버 이동 주소와 실제 브라우저 도착 주소를 각각 검사한다. |
| 특수문자 상품 ID | 설치 Next16.5.1의 실제 RSC 전달 값은 인코딩된 상태였다. 이를 ProductDetail이 다시 인코딩해 404가 났다. 상세/판매 금액/발주 설정 진입점에서 한 번 디코딩하고 API 요청의 한 번 인코딩을 유지한다. | 불투명 문자열 ID 두 개로 최초 문서·클라이언트 이동·각 경로 새로고침 및 실제 상세 API 전달 ID를 검사한다. |

[use-paged-read](../../apps/web/app/_shell/use-paged-read.ts)의 URL/version/AbortController·중복 요청 보호·400 INVALID_CURSOR/410 CURSOR_EXPIRED 분기는 유지했다. ProductPage는 useProductIndex의 sameProductSnapshot, ListingConnectionRowPage는 sameConnections를 계속 전달하며 asOf가 달라지면 재동기화한다. 이 두 경우도 각각 실제 Chromium 회귀에 넣었다. 세 일반 목록의 개별 asOf 형식 검증을 제거한 것은 아니다.

[legacy-route](../../apps/web/app/_shell/legacy-route.ts)는 민감 키의 모든 중복 값을 제거한다. product 두 값·판매처·groupBy·무해한 tag 두 값·empty 빈 값·문자 그대로의 `%2F` 값을 보존했다. 현재 앱의 loading 경계에서는 **HTTP200 스트리밍 meta refresh**로 리디렉션하며 Location 헤더가 없다. 시험은 실제 서버 HTML을 APIRequestContext로 읽고 그 이동 대상을 파싱한 뒤, 가로채지 않은 Chromium 탐색이 같은 주소에 도착하는지 검사한다. 307 헤더가 있다고 보고하지 않는다. [브라우저 관찰 JSON](evidence/T277-73-review-followup-2026-12-18/browser-observations.json)에 네 경로의 상태/전달 방식/민감 값 없는 이동 주소가 있다.

### 설치 Next의 ID 확인

[설치 버전](evidence/T277-73-review-followup-2026-12-18/installed-next.json), [수정 전 SSR 전달 값](evidence/T277-73-review-followup-2026-12-18/diagnostics/next-ssr-before.json), [수정 후 SSR 전달 값](evidence/T277-73-review-followup-2026-12-18/next-ssr-after.json)을 직접 비교했다. 수정 전 page.tsx는 params.id를 그대로 전달했으며 기존 빌드 입력 해시와 같았다. 따라서 이 판에서 “이미 디코딩됐다”고 가정할 수 없었다.

| 합성 원 ID | 한 번 인코딩한 문서 경로 | 수정 후 상세 API 경로 |
| --- | --- | --- |
| `synthetic/한글 ?#%` | `/products/synthetic%2F%ED%95%9C%EA%B8%80%20%3F%23%25` | `/v1/products/synthetic%2F%ED%95%9C%EA%B8%80%20%3F%23%25` |
| `synthetic%2Fproduct` | `/products/synthetic%252Fproduct` | `/v1/products/synthetic%252Fproduct` |

두 ID는 OpenAPI Product.id의 불투명 문자열·길이1~100 계약에 맞는다. 두 번째 ID의 `%2F`는 문자 그대로 보존되어 `/`가 되지 않는다. 최초 상세와 상품별 발주 설정·상품 상세·판매 금액 이동/새로고침 후 모든 실제 요청의 경로 및 한 번 디코딩한 ID를 검사했다. 응답 fixture의 가림·계약 형식은 유지하며 실제 공급자 구현을 추가하지 않았다.

## 새 회귀와 전체 로컬 검사

[새 시험 파일](../../tests/e2e/review-followup.spec.ts)의 실제 11건 이름/결과는 [JSON](evidence/T277-73-review-followup-2026-12-18/review-test-results.json)에 있다.

- 주문/발주/예외 **더 보기는 정상 커서의 서로 다른 asOf 페이지를 같은 필터로 추가한다**: 각1건, 합3건 성공.
- 주문/발주/예외 **더 보기의 400·410 커서는 필터를 유지하고 처음부터 재시작한다**: 각1건(각 시험에서 두 오류), 합3건 성공.
- **products는 다음 페이지의 asOf 불일치를 계속 재동기화한다**, **listing-connection-rows는 다음 페이지의 asOf 불일치를 계속 재동기화한다**: 합2건 성공.
- **옛 주소의 실제 리디렉션 위치는 민감 키의 모든 중복을 제거하고 무해한 중복 값을 보존한다**: 1건/네 경로 성공.
- **특수문자 상품 ID는 실제 Next 라우트에서 상세 API까지 한 번만 인코딩된다**: 두 ID, 합2건 성공.

| 검사 | 실제 결과 |
| --- | --- |
| 전체 Chromium | **실행51·성공51·실패0·불안정0·건너뜀0**. 기존40+이번11이며 [원문](evidence/T277-73-review-followup-2026-12-18/e2e-smoke.log)·[원본 JSON](evidence/T277-73-review-followup-2026-12-18/e2e-smoke-report.json)에 기록했다. |
| 전체 unit | **172건 성공**(contracts1·db1·toss89·server44·web24·worker13), 실패/건너뜀0. [전체 verbose](evidence/T277-73-review-followup-2026-12-18/unit-all.log). |
| 직접 셸/토큰 | 셸 계약8건 성공, 그 안의 토큰 동기화1건 실제 실행. [직접 원문](evidence/T277-73-review-followup-2026-12-18/web-contracts.log). |
| contract | **329건/5파일 성공**. [원문](evidence/T277-73-review-followup-2026-12-18/contract.log). |
| setup·scope·기획 | frozen install0, scope 회귀11건 성공·code/server/local/contract true, 기획 원장/투영/hash 일치0. |
| static·build | lint/typecheck/audit high/actionlint/gitleaks/전체 앱 build 모두0. |
| 생성물·운영 smoke | 토큰/타입 generate/check 모두0·추적 차이0. 운영3환경 health200·시험 로그인 GET/POST404·쿠키발급0. |

모든 실행 명령/종료값은 [gates.json](evidence/T277-73-review-followup-2026-12-18/gates.json), 상세 원문은 같은 폴더에 있다. 토큰 시험의 정확한 이름은 **웹 토큰 동기화: 승인 원본과 $root 제목·제품 제목·홈 흰 면 호환·상태색을 보존한다**다. Node26.15.0/pnpm12.29.0, OS 배정 loopback 독점 포트 두 개, DATABASE_URL 없이 시험용 인증과 합성 fixture만 사용했다. 실제 주문·운영 서비스에 접근하지 않았다.

초기 진단의 [원문](evidence/T277-73-review-followup-2026-12-18/diagnostics/initial-browser.log)과 [기존 빌드 출처](evidence/T277-73-review-followup-2026-12-18/diagnostics/baseline-source.json)는 보존했다. 그 초기판의 6실패 중 3개는 asOf 추가, 2개는 특수ID 404였다. 나머지1개는 실제 스트리밍 응답을 307로 단정한 시험 오류였으며 시험을 실제 프로토콜에 맞췄다. 중간 시험 작성 결과는 현재 51건 판정에 섞지 않았다.

## 화면·캡처 출처의 분리

이전 [737d8e7 관찰 보고서](T277-73-approved-read-2026-12-18.md)와 그 고정 캡처/검사 원문은 바꾸지 않았다. 이번 후보에서는 다시 독립 빌드한 standalone으로 홈·제품 목록·상세를 각 폭의 새 page에서 처음부터 로딩했다. [source.json](evidence/T277-73-review-followup-2026-12-18/source.json)은 head/tree·BUILD_ID·실제 두 포트·업무 본문·제공 CSS/산출 CSS 바이트·실행 시각을 기록한다. 입력 fingerprint는 `8967c1aa2e6ec2bc58852db50de48c741a1b8e62eb2e53465f1855d59bf6966f`다.

| 이번 screen-lint --work | 종료값 | FAIL | 경고 | 예외 |
| --- | ---: | ---: | ---: | ---: |
| [홈 원문](evidence/T277-73-review-followup-2026-12-18/home-lint.log) | 0 | 0 | 3 | 3 |
| [제품 목록 원문](evidence/T277-73-review-followup-2026-12-18/products-lint.log) | 0 | 0 | 1 | 3 |
| [상세 원문](evidence/T277-73-review-followup-2026-12-18/product-detail-lint.log) | 0 | 0 | 1 | 3 |
| 합계 | | **0** | **5** | **9** |

allow-text 없음, F10 0, 승인되지 않은 예외 추가0이다. R136의 홈·목록·상세 × 1024/390/320만 F12 임시 예외다. 상세 최소584px, 전체 틀은232+366+584=**1,182px**다. 오너6회 좁은 화면 결정 반영 때 예외를 해제하며 이번에 폭·메뉴 전환을 바꾸지 않았다. W1 홈 응답 시각1·W5 승인 큰 숫자1·W6 표 선택자/목록 밀도3을 경고 그대로 남겼다. 목록 첫 화면 완전 행은1440에서5개·1024에서4개이며 6행 충족이라고 주장하지 않는다.

1024 실제 가로 wheel 종단은 scrollX158=max158, 안쪽 넘침0이었다. 홈 셋째 숫자 카드 오른쪽975.984px, 상세 바로가기/금액 오른쪽976px이며 세로 끝의 두 금액 아래492/547px도 보인다. 승인 범위 밖 잘림을 발견하지 못했다. 홈 대비는4캡처·104상자·미달0·못잰0으로 다시 측정했다.

새 PNG39개는 이전 PNG39개와 바이트가 모두 같다([재대조](evidence/T277-73-review-followup-2026-12-18/capture-comparison.json), [새 해시](evidence/T277-73-review-followup-2026-12-18/capture-sha256.json)). 이것은 이전 캡처를 새로 찍었다고 바꾼 기록이 아니라, **새 렌더를 생성해 비교한 결과**다. 이전에 원래 크기로 본 대표23장의 동일 픽셀을 대조했고, 이번320 세 화면·1024 홈/상세 가로 끝·상세 세로 끝6장도 원래 크기로 직접 열었다.

| 대상 | 새320 캡처 | 새1024 초기·종단 |
| --- | --- | --- |
| 홈 | [320](evidence/T277-73-review-followup-2026-12-18/home-320x568.png) | [초기](evidence/T277-73-review-followup-2026-12-18/home-1024x768.png) · [끝](evidence/T277-73-review-followup-2026-12-18/home-1024x768-right.png) |
| 목록 | [320](evidence/T277-73-review-followup-2026-12-18/products-320x568.png) | [초기](evidence/T277-73-review-followup-2026-12-18/products-1024x768.png) |
| 상세 | [320](evidence/T277-73-review-followup-2026-12-18/product-detail-320x568.png) | [초기](evidence/T277-73-review-followup-2026-12-18/product-detail-1024x768.png) · [가로 끝](evidence/T277-73-review-followup-2026-12-18/product-detail-1024x768-right.png) · [가로/세로 끝](evidence/T277-73-review-followup-2026-12-18/product-detail-1024x768-right-bottom.png) |

메모 네 줄도 기존 승인 역할을 유지했다.

1. 색: 바탕 #FFFFFF / 보조·선택 면 #F8FAD9 / 본문 #1B2030 / 흐린 글자 #505A70 / 강조 #E9F12B(주 행동 채움), 선택 전경 #4B5012.
2. 글꼴·크기: Pretendard 내용22/15/13px, 상품명40px·700·50px, 기존 일반 h1 48px와 홈72/28/22px 보존.
3. 첫 화면: 메뉴232·목록366·상세 최소584px, 홈은 메뉴 오른쪽 한 영역의 흰 면·1px 선 숫자3칸→판매처 상태.
4. 기본값 대조: 시트론 글자/선택 채움·코발트 주 행동 없음, 승인 역할 토큰·$root 제목·상태색·흰 홈 면을 유지.

끝 점검 · 세 검수 항목 반영 · 새 회귀11/11 · 전체 Chromium51/51 · 검사: **FAIL0·경고5·예외9** · 대비104상자·미달0. 화면 정책·토큰·API/DB 계약·보안 설정·공용 체크아웃을 바꾸지 않았다.

## main·승인 이력과 인계

최신 main `6affec781660cf0ec353f093133e04cc21391f6c`는 #90/#91의 기획/위키 변경만 포함하며 코드/계약/토큰 변경은 없다. 충돌 없이 이력을 병합했고 기획 투영 검사도 성공했다. [최신 main CI](https://github.com/tom783/sellerOrder/actions/runs/50311937544)의 같은 head7잡 success를 [JSON](evidence/T277-73-review-followup-2026-12-18/main-ci.json)으로 확인했다. 이는 문서 전용 분기이며 앱 시험을 실행한 main CI라고 확대하지 않는다. 앱 실제 실행은 최종 PR head CI에서 따로 확인한다.

기존737d8e7, API 승인288d6a7, 디자인7295f5494361d1d08139400470ec576d33aba8e9/d19e5e5419dc6f16188fb53f91a5c37c736fd89b가 모두 조상이다. 이번 범위 밖인 실제 공급자 성공(T277-72), 그룹 연결 쓰기(T277-79), 홈 가운데 목록/클릭 필터(T277-83), 좁은 폭 접기(T277-84)는 그대로 후속이다. 최종 재검수·병합·원장 종료는 개발 총괄과 조정자가 처리한다.
