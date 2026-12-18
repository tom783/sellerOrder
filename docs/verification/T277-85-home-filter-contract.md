출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-85-home-filter-contract` · 브랜치 `tom783/T277-85-home-filter-contract` · 인수 head/main `6639f08657305acafb72adf3860a77277d453f56`+계약 변경(아래 source SHA 고정) · 기준 R138 기획94 병합판·T236-85 · 관찰 2026-12-19 00:11 KST.

이 문서는 **초기 PR head 7080b60의 로컬 V2 이력**이다. R139로 기본 홈 상품별 판매 읽기를 포함한 현재 계약·V2·원격 잡 판정은 [R139 보강 기록](T277-85-home-product-sales.md)을 따른다. 실제 새 읽기 HTTP/DB/화면 실증·원격 CI 통과·독립 검수·병합 판정과 구분하며 이 문서가 미래 head의 CI 성공을 뜻하지 않는다.

## 고정 입력

- [조회 API #83](https://github.com/tom783/sellerOrder/pull/83): head `b0057d4603727cbecf1591cb66d393239024fc69`, 병합 `288d6a72c26f12711eb656fae9173e4d6443e566`.
- [DEC-039 기획 #91](https://github.com/tom783/sellerOrder/pull/91): head `f9d1a640dbcfc3c1dd0a5c6002b20076e4cd6f37`, 병합 `6affec781660cf0ec353f093133e04cc21391f6c`. 두 병합은 착수 main의 조상이다.
- [R138 기획 #94](https://github.com/tom783/sellerOrder/pull/94): head `b51cefd44b071591e3b94e07c25cb7062658a577`, 병합 `6639f08657305acafb72adf3860a77277d453f56`. 두 판의 SERVICE_SPEC.md·planning/index.json diff가 비어 있음을 대조하고 원격 main 병합판을 fast-forward 인수했다. 최초 착수 head는 `48529b32407a1911d3e6b3b23ebd2ba4bc36cb3b`(clean)였다.
- T236-85 원장 완료 증거: [승인 기준판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=432-65881), 토큰·피드백 [커밋](https://github.com/tom783/sellerOrder/commit/d19e5e5419dc6f16188fb53f91a5c37c736fd89b). 로컬 `03_outputs/T236-85/1440-긴급-선택.png`를 직접 열어 상품 목록·긴급 목록과 상단 세 숫자 관계를 보았다. 기준판의 합성 숫자를 실제 집계 데이터나 정책 근거로 쓰지 않는다.
- 해당 PNG SHA-256: 기본 `ec71180990560138c8dfb17b094f2eac95b617ff09b0f36c42d539e56ee1a3a6`, 긴급 선택 `858cc78208dff08c6e4dde10bd80a44c79771b694b3efedd9209e4c2681f41f9`, 상품 선택 `568fb871c1602253c3cb415bcf7d52149d3156dfcd9f38f1f12d6fc42865e5d9`.
- [제품형 홈 소비 경계 #93](https://github.com/tom783/sellerOrder/pull/93): 최초 head `bf891b9430a1a7f214c2e46d0b95c52a59c50da5`, R138 인수 시 OPEN/head `786ce3bdc340b87e39dace0abb3b20a2f29bf944`. 별도 화면 구현이며 이 작업은 해당 파일을 수정하지 않는다. 계약 PR 병합은 #93 병합 및 독립 API 검수 뒤 개발 총괄이 수행한다. T236-85의 재확인필요 종류 표현은 R138 기획을 따른다.

## 계약 결정과 소비 영향

확정: 세 가지 단일 상품 조건, 처리 한 번당 한 건, 같은 긴급 할 일의 남은 할 일 제외, KST 차수 날짜의 보낼·보냄 상품주문, 상품명 검색, 기존 급한 순·안정 동률·커서 경계, 상단 기존 수량의 seller 전체 범위, 상품 선택 시 오른쪽 아래 상세 대체다. 최대 100개 표시 배열이나 현재 페이지는 모집단이 아니다. 상품은 조건 안에서 한 번씩이며 동일 상품의 긴급·비긴급 근거가 각각 있으면 두 필터에서 모두 찾을 수 있다.

R138로 미정 세 가지가 해소됐다. 상품 연결 줄은 영향 주문/개별 예외 수와 무관하게 한 건이며 연결 필요·재확인필요·매칭 필요는 발주·상품이다. 미연결 판매는 늘 보이는 기존 연결 필요 줄이 맡고 상품과 무관한 일에 넣지 않는다. 오늘 발주 조건에는 무관 줄을 표시하지 않는다. 가운데 q와 단일 조건만 AND 적용하고 오른쪽 읽기·상단 수량·종류·무관 수/목록은 권한 내 seller 전체로 검색과 독립이다.

| 요구 | OpenAPI·타입·시험 연결 |
| --- | --- |
| 세 단일 상품 조건·전체 수 | listProducts.homeFilter/homeSnapshot → ProductPage.homeSelection; 125상품을 검색+조건+급한 순·동률 ID·cursor로 순회 |
| 긴급/남은 처리 줄·배타 종류 | getHomeSummary / listHomeTasks → HomeSummary / HomeTaskPage; 긴급127·남은128, 종류43+42+2+41=128 |
| 상품 없이 처리하는 일 | relation=unrelated·scope=unrelated, 상품 연관/미연결 판매와 구분; 긴급1/남은2는 검색0에서도 유지, 오늘에는null |
| 오늘 발주 요약 | listHomeDispatches → HomeDispatchPage/기존 Batch/TodayDispatchCounts; 125차수·SKU 중복 제외·보낼63+보냄62·KST 경계/취소·이월/제외 |
| 미확인·부분·오래됨·확인0 | HomeCoverage + 기존 CountObservation/TodayDispatchCounts; partial의 임의0 schema 거절·과거 complete/stale 보존 |
| 기본 소비 호환 | 기존 Dashboard/counts·상품 기본 파라미터/응답 지문 + 기존158 operation/187schema 전수 비교, 허용된 가산 외 변경0 |

기존 `Dashboard.counts` 공개 의미와 기본 응답은 바꾸지 않는다. DB·기획·화면·런타임 라우트/쿼리는 범위 밖이다.

## 로컬 V2 결과

`home-filter-baseline.json`은 착수 main의 `getDashboard`, Dashboard와 기존 CountObservation 계열, 상품 기본 파라미터·성공/오류 응답·필수 필드의 지문이다. 신규 계약은 기존 요청 생략 호환을 보존해야 한다. 지문 시험은 생성 타입 소비·schema 검증·실제 공급자 검증을 대신하지 않는다.

Node26.15.0·pnpm12.29.0·frozen lockfile 설치, V2 한 회차다. [실행 명령·시각·종료코드·source SHA](evidence/T277-85/v2.json), [기존 API 전수 호환](evidence/T277-85/compatibility.json), [OpenAPI 경고 비교](evidence/T277-85/openapi-comparison.json)를 남긴다. 아래 검증 이후 코드 원본은 바꾸지 않고 이 보고와 증거만 정리했다.

| 명령 | 결과 |
| --- | --- |
| api:web-types·파일 삭제 후 재생성·api:web-types:check | 바이트 일치 |
| pnpm lint / pnpm typecheck | 전체 성공, 기존·신규 생성 타입 동시 소비 |
| pnpm unit | 전체172건 성공(contracts1·DB1·토스89·서버44·웹24·worker13) |
| pnpm ci:contract | 6파일349건 성공, 신규20건 포함 |
| pnpm build | 전체 성공, 웹/로컬 포함 |
| 기획 원장 검사 / CI scope 회귀 | 성공 / 7건 성공 |
| Redocly2.91.0 minimal·baseline 대조 | 오류0·경고14, 기존과 rule/message/pointer 동일 |
| git diff --check | 성공 |

변경 중 V1에서 합성 Batch의 전달 성공 근거 누락/enum 오류를 발견했고 기존 계약의 `seller_mark` 근거로 fixture만 바로잡았다. V2는 그 수정 뒤 한 번 실행해 모두 성공했다. 원본 체크아웃·공용 포트·DB·앱 런타임은 건드리지 않았다. 위키 flush는 대기 줄0·변경0이다.

## 공급자 인수·검수 대기

상품 연결 원문 키는 기존 DB §3.2/Q03에서, 상품 연관은 전체 현재 listing/exception_targets→order_items→sale_options에서 읽기로 표현할 수 있다. 다만 현재 exceptions의 kind/cause UNIQUE가 처리 줄 동치를 보장하는 것은 아니다. 예를 들어 같은 연결 줄의 주문5개 예외, 주문 하나의 양식 누락 칸 여러 근거, 여러 상품 target은 처리 화면 action/대상 registry와 함께 정규화해야 한다. `HomeTask.id`는 snapshot 읽기 ID로 분리했고 새 영속 테이블이나 mapping_approvals의 구현 완료를 가정하지 않았다. 원인별 registry/모든 JOIN·current 상태·일관 snapshot·성능/권한의 실제 공급자 검증이 남는다. 불명 근거를 임의 exception.id/첫 상품/확인0으로 대체하지 않도록 계약에 명시했다.

신규20건은 합성 fixture/mock·schema·기대 모집단의 계약 검증이다. 새 endpoint의 실제 HTTP/DB 쿼리·집계·동시성·색인·화면 성공 증거가 아니다. 로컬 PG/컨테이너 보안·image·e2e는 실행하지 않았으며 원격 CI의 실제 잡 결과와 구분한다. 계약 PR의 현재 head에 대한 필수7잡과 run 링크, #93 병합 후 독립 API 검수는 조정자가 최종 병합 전 확인한다. main 병합·승인·배포·원장/항목 종료는 수행하지 않는다.

핵심 가치 끝 점검: 상품을 조회의 시작점으로 유지했고 전체 근거의 상품/옵션 연관을 보존했다. 미연결 판매와 무관 작업을 숨기거나 합치지 않았으며 미확인 값을0으로 바꾸지 않았다. 공급처는 기존 차수 전송 묶음으로 재사용했고 상품·옵션·판매처 계층/기존 행동과 금액 의미는 바꾸지 않았다.
