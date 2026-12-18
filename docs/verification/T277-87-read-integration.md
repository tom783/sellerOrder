# T277-87 홈 실제 조회 통합

출처: 작업 공간 `T277-87-home-filters-sales` · 가지 `tom783/T277-87-home-filters-sales` · 비교 main `231c2267a4c311c1aefd261fc1e6fc6b1938dbe2` · PR [#99](https://github.com/tom783/sellerOrder/pull/99). 각 관찰의 head·빌드·시각·파일 지문은 연결한 기록에 있다. 공급자 인수 전 초안의 성공을 현재판에 승계하지 않는다.

## 승인 입력과 구현

[#103 인수 문서](T277-88-read-provider.md), DB #101, API #98·#102 및 DEC-039/R144/R146/R147/R153/R157/R170을 소비했다. main은 기존 가지에 일반 merge `4edd5c8d2a60f6ef9dccb9170170beaaa5c2c677`로 통합했다. 원본 체크아웃·다른 작업 공간은 수정하지 않았다. API 문서/OpenAPI·생성 타입·DB 계약·스키마·DDL·migration·인덱스·CI 설정의 작성 변경은 없다.

`OwnerApi.read`의 현재 인증·RLS·REPEATABLE READ·재시도와 `ReadProvider.current/source/home/snapshots`, `readQuery/readFingerprint`를 재사용한다. 네 홈 라우트는 실제 공급자와 DB에 연결된다. 공통 공급자를 복제하거나 fixture/임시 응답으로 라우트를 채우지 않는다. `HomeReader`는 저장된 전체 처리 줄·차수·상품을 공개 DTO에 투영하고 페이지 절단 전 전체 수와 판매 합계를 만든다. 기존 일반 상품·Dashboard·SCR-05 이름 공간은 유지한다.

homeSnapshot의 상품 집합·처리 줄·차수·순서는 고정하고, 같은 token의 상품 표시 매출과 응답 asOf는 현재 요청에서 읽는다. FE의 다음 페이지 비교도 현재 표시 asOf가 달라질 수 있음을 반영하되 homeSelection·정렬·연결 요약의 고정 경계는 유지한다. 판매 현황은 독립 salesSnapshot의 최초 기간·행·전체 합계·asOf를 유지한다. cursor의 900초 비연장·24시간410/이후400과 현재 권한·활성·가림은 기존 공통 DB 경계를 사용한다.

R144 처리 줄의 여러 근거를 합치고 긴급에 배타 귀속한다. 범위가 다른 수집 지연은 같은 연결·동작에서도 서로 다른 줄로 보존한다. 정규화 후 snapshot 발급 시 공개 읽기 ID를 부여해 긴급→열림/담당중→미룸, dueAt NULL 마지막→ID 순서를 저장한다. 취소 주문 출고는 즉시 긴급이다.

DB 정적 판정 R170과 조정자 확인에 따라 연결 상태만으로 임의 예외를 인증 작업으로 만드는 기존 추정을 닫았다. 만료임박/재인증필요는 로그인·접근 제한·파일 양식 변경의 저장 kind 정본을 구별하지 못한다. 승인 typed 원천이 없는 열람 가능 예외는 `gaps`로 보내 taskCoverage=partial과 전체 수 미확인을 유지한다. 이미 근거가 있는 수집 지연·작업 범위는 보존한다. 임의 별칭이나 file scope는 만들지 않는다.

R157 공급자는 모든 적격 판매의 금액이 미상이다. 저장된 전체 행의 unknownAmountCount가 양수이면 빈 상품 행의 확인0을 더해 전체 매출0으로 만들지 않고 totals.salesAmount=null을 유지한다. 완전 수집이며 적격 판매가 없는 경우에만 전체0이다. 현재 DB를 다시 읽어 과거 salesSnapshot의 합계를 바꾸지 않는다. T277-95는 확인된0원 거래 도입 때 적격 확인 건수 또는 동등 원천을 함께 인수해야 한다. 부분 합·동일 공급가 확인 부분집합의 산식은 승인 계약 fixture 회귀로 별도 대조하며 실제 승인 금액 거래 성공으로 보고하지 않는다.

## 1px 재현과 수정

[이전 원격 실패](https://github.com/tom783/sellerOrder/actions/runs/50341919524/job/155296702982)의 [로그](evidence/T277-87-integration/ci-pr99-e2e-failed.log)는 수량의 기대 `[0,0,0]`·관측 `[1,0,0]`을 남긴다. 저장 로그는 줄끝 공백만 정규화했다. CI artifact는0개여서 당시 화면/trace는 받을 수 없었다. 시험의 고정 viewport 순서·기본 홈 fixture `127/125/128`·document.fonts.ready와 Chromium `160.0.8195.19`를 재사용했다.

- [기존 Mac](evidence/T277-87-integration/overflow-before-mac.json): 여섯 폭 모두0. CDP의 실제 custom Pretendard 로드를 확인했다.
- [기존 Linux](evidence/T277-87-integration/overflow-before-linux.json): 1440/1289/1288은0, **1024/390/320은 `[1,0,0]`**. 실제 custom Pretendard와 CSS72/80·800을 확인했다. 공식 Playwright1.66 Linux 이미지에서 기존 production 빌드를 읽었다.
- 첫 `127`의 Linux 숫자 폭138.53125 + 단위19 + 간격4 =161.53125px다. 칸은1024에서161.328125, 390/320에서160.65625px다. Mac 숫자 폭137.8125와 정수 측정은 차이를 가렸고 Linux에서는 scrollWidth162/clientWidth161이 됐다.
- 좁은 폭 카드의 좌우 여백을 기존 space.related에서 space.tight로 조정했다. 숫자 크기·선택 토큰·허용 오차·overflow 가림은 바꾸지 않았다. [수정 Linux 측정](evidence/T277-87-integration/overflow-after-linux.json)·[clean 구현 빌드 재측정](evidence/T277-87-integration/overflow-clean-linux.json)은 여섯 폭 모두 `[0,0,0]`이다. 준비판과 clean 구현 빌드에서 모두0이며 마지막 head도 V2/PR 기록에서 다시 대조한다.

모바일의 승인된 문서 가로 이동 예외를 수량 내부 넘침의 면제로 사용하지 않았다. 원격 첫 실패의 폭은 로그에 없지만 같은 순서의 재현에서 처음 실패하는 폭이1024임을 구별한다.

## 실제 PG17·HTTP와 브라우저

[격리 PG17 회귀10건](evidence/T277-88-home87-final-http-01.log) · [명령/전체 소스 지문](evidence/T277-88-home87-final-http-01.json). 기존 `fixture()→owner()`, `seedReadProvider/seedTodayDispatch`, `readProviderHttp`를 사용했다. 수집 지연은 승인 DB 시험의 실제 skip Job/원 사건2개·예외 근거 guard를 재사용한다. 가림도 기존 terminal-event→정상 purge 경로를 사용한다. snapshot 시간 경계만 기존 보존 시험처럼 격리 합성 시계 입력으로 옮겼으며 런타임 TTL override는 없다.

실제 정상 인증 HTTP에서 네 응답의 소비 schema와 **전체 OpenAPI AJV2020**을 대조했다. no-store·401·입력400, 처리 줄 중복/긴급 배타와 기존 예외 ID 집계,125상품의 페이지/검색 독립, 세 homeFilter와 해제, 독립 SCR, 최초 sales 행/합계 보존과 현재 표시 매출/asOf,400/410·재동기화·활성·가림·세션 철회, 미수집/부분/완전 빈 판매0을 검증했다. 만료임박·재인증필요의 미정의 원인은 인증 줄로 추정하지 않고 partial에 남으며 읽기 종류별 두 줄은 유지한다. 미지 예외만 있는 완전 수집 모집단도 같은 연결의 두 상태에서 빈 partial·전체 수null이며 확인된0이 아님을 대조한다.

[실제 Next Chromium 흐름·캡처 출처](evidence/T277-87-integration/actual/real-browser.json)는 별도 정상 so_session과 PG17 앱 LOGIN의 production Next를 사용했다. HTTP 응답 대체 없이 기본 요약·125상품, 검색 독립, Enter선택/Space해제, 오늘 발주와 연결 필요 유지, 판매 다음 페이지와 전체 미상2건을 확인했다. 초기 탐색기 스크립트의 검색 제출 누락·badge의 sr-only 이름 기대 불일치는 검증 코드에서 고쳤고 제품 결함으로 세지 않는다. 초기 로딩 중 캡처는 이력이며 아래 표는 목록/판매처 상태 완료 후 재캡처다.

| 폭 | 기본 | 긴급 선택 |
| --- | --- | --- |
|1440×900|[첫 화면](evidence/T277-87-integration/actual/render/default-1440x900-top.png)·[합계까지 스크롤](evidence/T277-87-integration/actual/render/default-1440x900-lower.png)|[첫 화면](evidence/T277-87-integration/actual/render/urgent-1440x900-top.png)·[목록 아래](evidence/T277-87-integration/actual/render/urgent-1440x900-lower.png)|
|1024×768|[업무 폭](evidence/T277-87-integration/actual/render/default-1024x768-top.png)|[선택](evidence/T277-87-integration/actual/render/urgent-1024x768-top.png)|
|390×844|[왼쪽](evidence/T277-87-integration/actual/render/default-390x844-left.png)·[상세 시작](evidence/T277-87-integration/actual/render/default-390x844-detail.png)·[오른쪽](evidence/T277-87-integration/actual/render/default-390x844-right.png)|[왼쪽](evidence/T277-87-integration/actual/render/urgent-390x844-left.png)·[상세 시작](evidence/T277-87-integration/actual/render/urgent-390x844-detail.png)·[오른쪽](evidence/T277-87-integration/actual/render/urgent-390x844-right.png)|
|320×568|[왼쪽](evidence/T277-87-integration/actual/render/default-320x568-left.png)·[상세 시작](evidence/T277-87-integration/actual/render/default-320x568-detail.png)·[오른쪽](evidence/T277-87-integration/actual/render/default-320x568-right.png)|[왼쪽](evidence/T277-87-integration/actual/render/urgent-320x568-left.png)·[상세 시작](evidence/T277-87-integration/actual/render/urgent-320x568-detail.png)·[오른쪽](evidence/T277-87-integration/actual/render/urgent-320x568-right.png)|

모바일의 아래/합계 구간: [390 기본 왼쪽](evidence/T277-87-integration/actual/render/default-390x844-detail-lower.png)·[오른쪽](evidence/T277-87-integration/actual/render/default-390x844-right-lower.png), [선택 왼쪽](evidence/T277-87-integration/actual/render/urgent-390x844-detail-lower.png)·[오른쪽](evidence/T277-87-integration/actual/render/urgent-390x844-right-lower.png); [320 기본 왼쪽](evidence/T277-87-integration/actual/render/default-320x568-detail-lower.png)·[오른쪽](evidence/T277-87-integration/actual/render/default-320x568-right-lower.png), [선택 왼쪽](evidence/T277-87-integration/actual/render/urgent-320x568-detail-lower.png)·[오른쪽](evidence/T277-87-integration/actual/render/urgent-320x568-right-lower.png).

26장을 원래 크기로 직접 열어 수량·한글·양 끝·합계·스크롤을 확인했다. 320/390은 실제 기기 에뮬레이션이 아닌 고정 CSS viewport의 Chromium 렌더다.

## 메모 카드와 자가 점검

- 기준 대조: 지정 Figma427:65881은 현재도 node-not-found(문맥 `5c02ca6a-a8c0-4624-995a-992e24678d71`, screenshot `f62f131d-75d5-4041-b757-993d2e35c8bb`). 이전 [승인 PNG 출처](evidence/T277-87/approval/source.json)와 DEC-039 토큰·design/map.json의 home-task-row/product-sales-row/amount-total/purchase-summary 대응을 사용했다. 현재 Figma 구조 감사 성공이 아니다.
- 검사: [기본](evidence/T277-87-integration/actual/default-lint.log)·[선택](evidence/T277-87-integration/actual/urgent-lint.log) screen-lint --work는 각각 FAIL0·경고2·예외2. 디자인 문서 점검은 역할72·블록16·코드5·오류0·경고0이다.
- 예외·경고: 승인된320/390 문서 가로 이동2건만 유지한다. 수량 내부·1024 넘침은 면제하지 않는다. W5는 승인된 기능 수량 세 칸, 기본 W6는 첫 화면 판매3행의 밀도 경고, 선택 W6는 표가 아닌 처리 목록이다. 시각 독립 검수에서 볼 지점으로 남긴다.
- 캡처·차이: 위26장과 실제 공급자 흐름 기록. 선택 면 #F8FAD9·72px 수량·기존 메뉴를 유지하고 좁은 폭 좌우 간격만 기존 토큰으로 보정했다. 기존 합성 fixture 화면/회귀와 실제 HTTP/DB/브라우저 증거는 구별한다.

끝 점검 · 4칸 확인 · 4절 해당0개 · 기존 가로 이동 예외2개 · 캡처26장 원래 크기 확인 · 고친 것: 수량 내부1px·연결 원인 추정·현재 표시시각 페이지 비교 · 기본/선택 검사: 각각 FAIL0 · 경고2 · 예외2.

## 최종 검증과 후속 경계

구현 clean head `3c8e931cbad6898d34f2d0d7c5602dee8a5f47b1`의 [V2 명령/전체 소스 지문](evidence/T277-88-home87-v2-01.json)·[로그](evidence/T277-88-home87-v2-01.log)는 전체 명령 종료0이다. 실제 PG17 migration/DB 계약·보존 전수, lint/type/codegen·tokens/audit/static, unit·integration·contract·OpenAPI·기획·build·runtime·Chromium smoke를 실행했다. 이 뒤 unknown-only HTTP 회귀와 증거 문서만 보강하며 마지막 clean head의 V2·실제 브라우저·원격7잡은 PR 최신 검증 댓글로 고정한다.

[첫 통합 CI](https://github.com/tom783/sellerOrder/actions/runs/50378346711)는 setup/unit 성공, 네 잡의 GitHub checkout 연결 거부·503, build의 기존 Caddy worker:8080 연결 거부502로 실패했다. [원문 정규화 로그](evidence/T277-87-integration/ci-3c8-infrastructure-failed.log)를 보존하며 코드/CI 설정을 바꾸어 우회하지 않았다. 마지막 head의 실제 결과와 구별한다. 동일 기존 Caddy 스크립트를 전용 로컬 Docker network에서 실행해 [문법·HTTP·WebSocket 합성 검증](evidence/T277-87-integration/caddy-local.log) 종료0을 확인했다. 개발 총괄의 독립 검수와 디자인 총괄의 사후 시각 검수는 이 자가 확인과 별도다. 직접 승인·병합·배포하지 않는다.

T277-95 금액 정본/writer, T277-91 파일 종류 정본, T277-72 상품 기본 실제 Chromium 작업은 별도다. 원인 registry·producer는 T277-101 후속이다. 미정의 연결 원인은 수집 범위를 확정할 수 없어 전체 처리 수가 partial일 수 있다. source의 `gaps`를 임의 기본 동작으로 숨기지 않는다. 운영 DB·배포·새 정책은 다루지 않았다.

핵심 가치 점검: 상품을 시작점으로 전체 연관을 보존하고 숫자 선택을 상품 목록/관련 업무에 연결한다. 검색은 오른쪽 전수 집계를 바꾸지 않으며 확인0·미확인·실제 원천과 승인 기간을 구별한다.
