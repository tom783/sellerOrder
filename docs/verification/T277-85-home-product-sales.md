출처: 전용 작업 공간 `/Users/hellground/orca/workspaces/sellerOrder/T277-85-home-filter-contract` · 브랜치 `tom783/T277-85-home-filter-contract` · 후속 착수 head `7080b6015f1767e0b6fe48c5e6d6c2b21fa5ef49`+R139 변경(source SHA 고정) · 기준 R138 기획94 병합6639f08·R139 원장 T277-85·BR-018 · 관찰 2026-12-19 00:33 KST.

이 문서는 [계약 PR #95](https://github.com/tom783/sellerOrder/pull/95)의 **숫자 거르기+R139 기본 홈 상품별 판매 읽기** 검증 기록이다. 초기 [V2 이력](T277-85-home-filter-contract.md)과 구분하며 같은 PR의 새 head와 원격 run.headSha를 대조한다. 독립 검수·병합은 #93 병합 이후 조정자가 맡는다.

## 승인 입력과 범위

기획 원본은 [R138/DEC-039 병합판 SCR-01](https://github.com/tom783/sellerOrder/blob/6639f08657305acafb72adf3860a77277d453f56/docs/SERVICE_SPEC.md#scr-01-홈지금-할-일판매-현황)과 같은 파일의 BR-018이다. R139의 원장 완료 기준은 기본 홈 상품별 판매 금액·판매 금액−공급가를 기존 승인 기간·상품 범위·미확인·권한과 함께 제공하는 것이다. 기획의 제안 표를 승인 필수 화면으로 올리거나 새 분석/정렬 정책을 만들지 않았다. #93의 화면·워크트리·앱 런타임·DB 구조는 수정하지 않는다.

기존 Dashboard.revenue는 seller 전체 총계이며 일부 상품 페이지는 상품 전체 집합이 아니다. 따라서 현재 상품의 기본 목록과 기존 Revenue 계산을 사용해 별도 `listHomeProductSales`를 가산했다. 아래 행/합계가 같은 범위임을 명세하고 기본/거르기 호출과 모든 기존 모델을 보존한다.

| 항목 | 현재 계약 |
| --- | --- |
| 입구·상품 범위 | 기본 홈·상품 무선택·숫자 무필터. 기존 listProducts/Q01의 현재 권한/활성 상품 전체, 상품당 한 행. 가운데 검색/선택/숫자/현재 페이지와 독립 |
| 행/전체 합계 | HomeProductSalesRow.revenue와 HomeProductSalesPage.totals는 기존 Revenue. 같은 상품 집합·기간·권한·snapshot, 페이지 절단 전 합계. 미연결/목록 밖 상품을 임의 합치지 않아 Dashboard 전체와 다를 수 있음 |
| 금액·차액 | BR-018 가격−할인, 확인된 취소/반품은 원 결제 기간에서 제외·별도 수. 기존 확인된 재발송 제외. 유효 수치 공급가가 있는 같은 판매 부분집합의 차액, 포인트 재차감/줄 총액 재곱/부분 비용을 전체 매출에서 빼기 금지 |
| 기간·정렬 | 기존 From/To·KST 반열림 기본30일, 토스 orderedAt/직접 SNS 결제 확인. 기존 sort enum/기본 의미 그대로. work_priority 고정30일과 표시 기간 분리 |
| 상태·시각 | 수집 coverage와 금액/공급가의 부분 확인은 별도. 미수집 revenue/totals=null, 확인0·unknownAmountCount/missingCostSaleCount·과거 stale 보존. Revenue.asOf는 집계 snapshot, lastCheckedAt/기존 연결 최근 성공은 실제 확인 시각 |
| cursor·권한 | 판매 읽기 전용 salesSnapshot과 operation/현재 seller·인가·활성·가림/기간/sort 고정. 범위 변경400·기존 창 만료410·매 요청 현재 인가 재검사. 신규 TTL/권한/저장 구조 없음 |

## 변경 범위 검증

새 계약 시험13건은125상품의 뒤 페이지 양수 매출, 개별 상품/전체 합계·Dashboard 범위 차이, 할인/포인트·취소/반품/재발송, 공급가 부분집합/첫 수치·비움·0원·음수 차액, KST/기간/기존 정렬 분리, null/부분/stale·cursor/권한을 다룬다. 기존 Revenue/Period/Money/SignedMoney/Product/ProductPage/Dashboard와 숫자 읽기는 고정7080b60의 지문으로 대조한다. 실제 공급자/DB/화면 실증이 아닌 합성 fixture·OpenAPI schema·계약 인수 대조다.

## 현재 판의 전체 V2 결과

Node26.15.0·pnpm12.29.0. 숫자 거르기와 R139를 함께 포함한 **보정 후 로컬 V2 통과**다. [최종 실행 명령/종료코드/시각/source SHA](evidence/T277-85-r139-final/v2.json), [공개 계약 호환 대조](evidence/T277-85-r139-final/compatibility.json), [OpenAPI 경고 비교](evidence/T277-85-r139-final/openapi-comparison.json), [로컬 비밀정보 검사](evidence/T277-85-r139-final/security.json)를 남긴다. source SHA 뒤에는 코드 원본을 바꾸지 않고 보고/증거만 정리했다.

| 명령 | 실제 결과 |
| --- | --- |
| api:web-types·생성 파일 삭제/재생성·api:web-types:check | 바이트 일치 |
| 전체 lint/typecheck | 성공, 기존·신규 생성 타입 소비 포함 |
| 전체 unit | 172건 성공 |
| 전체 ci:contract | 7파일362건 성공, 숫자20건+판매13건 포함 |
| 전체 build | 웹/로컬 등 성공 |
| 기획 원장/CI scope | 성공/7건 성공 |
| pnpm audit --audit-level high | 알려진 취약점 없음 |
| 같은 gitleaks8.30.1·현재 staged tree 전체 | 탐지0, 설정/예외 변경0 |
| Redocly2.91.0 minimal | 오류0·기존14경고의 rule/message/pointer 동일 |
| 기존 공개 계약 비교 | main6639의158 operation/187schema 허용 가산 외 변경0, 이전 PR7080의161 operation/199schema 변경0 |
| git diff --check | 성공 |

R139 1차 V2의 테스트/타입/빌드/보안 검사는 성공했지만 OpenAPI 비교에서 새 경고2건을 발견했다. 조건부 required 하위 schema에 참조 선언이 생략된 표현이 원인이었고 같은 필드의 참조를 명시해 보정했다. [1차 명령·source](evidence/T277-85-r139/v2.json)와 [새 경고2건](evidence/T277-85-r139/openapi-comparison.json)을 보존하며 위 최종 결과는 그 뒤의 **2회차**다. 초기 계약 V2나 이전 원격 성공을 현재 판에 승계하지 않는다.

## 이전 CI 실패의 원인과 보정

[초기 head 7080b60 CI](https://github.com/tom783/sellerOrder/actions/runs/50324103651)는7잡 중 setup/unit/integration/contract/build/e2e-smoke6잡 성공, static 실패였다. static의 lint/typecheck/audit/actionlint는 성공했고 gitleaks가 `evidence/T277-85/v2.json`의 API 경로에 바로 붙은 SHA-256 네 줄을 generic-api-key로 탐지했다. 같은 head의 git archive를 로컬 gitleaks8.30.1로 검사해 같은4위치를 재현했다. 해당 값은 원본 파일 SHA와 대조 가능한 source 해시이며 자격증명이 아니다.

기존 실행 결과/해시를 바꾸지 않고 provenance를 `[{path,sha256}]`로 나눴다. CI/비밀 검사 설정이나 예외 목록은 수정하지 않았다. 새 증거도 같은 구조로 기록해 현재 staged tree에서 같은 scanner의 탐지0을 확인했다. [이전4탐지 위치/근거](evidence/T277-85-r139/prior-static-findings.json)를 보존한다. 새 head의 CI 결과는 별도로 기록하며 이전6잡 성공도 새 head에 승계하지 않는다.

## 공급자 인수와 남은 관문

기존 DB Q01/Q04·DB-INVARIANT-07~09 및 §14의 결제 시점 공급가 resolver를 재사용한다. 실제 전체 상품·거래/클레임/공급가 JOIN, 읽기 snapshot과 개별 행/합계 동치, 수집 범위/마지막 확인·가림·권한 회수·성능은 공급자 인수 전제다. 이 PR은 새 읽기 route/DB/query/색인/현실 데이터/UI 구현이나 개방 승인이 아니다. 숫자 처리 줄의 action/대상 registry와 전체 JOIN 인수 전제도 유지한다.

현재 같은 head 원격 필수7잡 확인과 #93 병합 후 독립 API 검수·병합은 남은 관문이다. 로컬 PG/실제 새 읽기 HTTP/이미지/e2e는 실행하지 않았고 로컬 계약 통과를 현실 데이터 실증으로 부르지 않는다. 위키 flush는 대기0·변경0이다. 별도 독립 검수나 병합 요청은 열지 않고 원장/항목 종료·main 병합·승인·배포는 조정자에게 남긴다. 핵심 가치 점검은 상품 단위 출발·기존 계층/행동 유지·미연결/미상 공개·같은 판매 부분집합의 차액/수수료·배송비 전 표시이며, 새 이익/분석 지표나 제안 표의 필수화를 하지 않았다.
