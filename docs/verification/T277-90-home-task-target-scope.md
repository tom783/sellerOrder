# T277-90 홈 연결 범위·스냅샷 계약 검증

작업 공간: `T277-90-home-task-target-scope` · 브랜치: `tom783/T277-90-home-task-target-scope` · 기준: #95 병합 `65dc14e5f8af097ce86ac8aa992ddca99a0fc416`와 #97 병합 `d7b4b75ec46d0804bb5921711f32bad4b96c55b6` · 검증 판과 관찰 시각은 PR의 head별 기록을 따른다.

## 승인 입력과 변경 범위

- [R141 독립 API 검수와 비차단 세 건](https://github.com/tom783/sellerOrder/pull/95#issuecomment-7845773967), [R144 BEH-EXC 정본 대상](https://github.com/tom783/sellerOrder/pull/97), 작업 원장 T277-90의 R145와 갱신된 완료 기준, T277-89의 R146/R147 승인 답을 소비했다.
- T277-87의 `R141-notes.md`·`R141-contract.patch` 중 API/OpenAPI·시험만 이 작업 공간에 적용했다. 이전 생성 파일과 시험 결과는 사용하지 않았다.
- 기존 생성 명령 `pnpm api:web-types`로 생성 타입을 재현한다. `CollectionDelayScope/properties/readKind` 참조를 지원하도록 생성기의 기존 component 탐색에 하위 JSON pointer를 허용했다. 별도 생성기는 추가하지 않았다.
- API 문서/OpenAPI·생성 타입·계약 fixture/시험·이 검증 기록만 바꾼다. 실제 라우트·UI·DB·마이그레이션·인덱스·CI는 이 작업의 변경 범위 밖이다.

## 연결 범위와 승인된 후속 경계

`HomeTaskTarget`의 기존 필드 네 개·required·정본 연결 ID는 유지하며 `scope` 하나만 선택 필드로 추가했다. `read`는 기존 `CollectionDelayScope.readKind`의 `$ref`, `job`은 승인된 `Job.kind`의 `$ref`이며 DB `job_input_snapshots.kind`의 8종과 같다. 후자의 원천은 [승인 DB G09 migration](../../packages/db/migrations/20261214021000_g09_core.sql)의 `job_input_snapshots` CHECK이며 계약 시험이 실제 저장 열거값과 OpenAPI 값을 대조한다. 범위가 필요한 연결 원인만 사용하고 나머지는 생략한다. 일반 대상에 scope를 붙이거나 null·교차 필드·겹친 판별·ID 합성값을 전달하면 schema 검증이 실패한다.

**R146이 승인한 file 후속 경계:** 현재 `file_assets.purpose`는 자산 용도이고 `Import.kind`는 접수 분류이며 판매처 파일 종류와 같은 정본 enum·저장 원천·parser 매핑이 없다. 이 결손을 조정자에게 넘겼고 개발 총괄은 T277-91로 정본 후속을 분리했다. 그 전까지 파일 양식 변경은 연결당 한 줄로 세며 scope를 생략한다. 이번 계약은 read/job만 제공하고 file 분기·fileKind 필드·schema를 만들지 않는다. T277-90은 R143의 파일 답을 기다리지 않으며 T277-91의 정본을 승인된 별도 계약으로 추가한다.

## R146/R147 스냅샷과 만료

homeSnapshot은 처리 줄·차수·상품 집합·정렬 순서만 고정한다. 같은 homeSnapshot의 임의 from/to를 cursor 없이 새로 읽는 listProducts의 표시 매출·ProductPage.asOf는 현재 요청 시점이고, homeSelection.asOf는 최초 시각이다. 최초 MVCC 시점으로 매출을 소급하지 않으며 고정30일 정렬 키·순서를 현재 표시 매출로 바꾸지 않는다. salesSnapshot은 처음 표시한 기간의 행·합계·asOf를 고정한다.

홈·판매 snapshot과 관련 cursor는 최초 DB asOf+900초에 만료되며 요청·페이지로 연장되지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지한다. 기록으로 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부 확인 불가는400 INVALID_CURSOR다. 발급되지 않은 token과 범위 밖400은 유지한다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 다시 읽는다. 일반 cursor와 별도 SCR-05 token의 보존 시간은 변경하지 않는다. 저장·cleanup·실제 HTTP/DB 실행은 이번 검증 대상이 아니다.

## 계약 회귀

- 같은 연결·동작·정규화 원인의 `read/order.collect`와 `read/claim.read`를 독립 기대 응답 두 줄로 고정했다. 같은 범위의 반복 근거만 한 줄로 합치고 JSON 속성 순서는 영향을 주지 않는다. 기존 만료 임박·재인증 필요의 정규화 및 `processingAction` 의미를 보존한다.
- 모든 기존 대상의 무범위 응답과 필수 필드를 대조한다. 선택 필드 가산이며 이전 응답은 같은 모양이다. 새 범위 응답을 소비하는 쪽은 재생성한 계약을 사용해야 한다. 이전의 `additionalProperties: false` 검증기가 새 범위 응답까지 수용한다고 주장하지 않는다.
- R141: 본문 없는 `listHomeProductSales`의 422만 제거한다. 기존 From/To·sort·limit 형식400, cursor/snapshot400·만료410 경계를 시험하며 실제 HTTP 라우트의 검증 성공으로 간주하지 않는다.
- 단일 적합 대상인 listing_connection/intake, connection/device, claim의 category만 제약한다. order_item/batch/job/ai_task/fulfillment의 복수 업무 가능성은 보존한다. R144의 업로드 사람 확인 초과는 `batch`·연결/실행기·상품 연관으로 검증한다.
- 상품 연관은 `(productId, salesOptionId)`로 중복 제외한다. 같은 상품의 다른 옵션과 null 옵션 하나를 보존하고 표시명 차이로 같은 키를 반복하지 않는다. JSON Schema `uniqueItems`는 완전히 같은 행의 중복을 거부하며 키 단위 의미는 합성 정규화 fixture가 별도로 대조한다.
- 기존 계약 지문 파일은 고치지 않는다. R141의 세 추가 조건·R149의 무관 작업 조건과 R146/R147이 승인한 ProductPage 시각·400/410 재동기화 설명만 분리해 이전 지문을 대조한다. 별도 작은 description baseline은 #97 병합판의 원문과 출처를 보존하며 required·타입·필터·오류 코드의 변경은 허용하지 않는다.

## R149 변경분 검증

독립 API 검수의 기준은 PR #98 `ac15704dbe3ee8aa1add6b9fc1e9e8be51f768b0`다. `relation=unrelated`인 경우에만 category를 연결·실행기, target.kind를 connection/device로 제한하는 if/then을 HomeTask.allOf에 추가한다. 기존 products 빈 배열 조건은 유지한다. R144/#97의 발주서 업로드 사람 확인 초과는 batch·product·연결/실행기 정본이므로 category 전체에는 역방향 제약을 걸지 않는다.

AJV2020으로 HomeTask를 실제 검증하는 새 회귀는 수정 전 unrelated+송장+order_item이 통과해 실패했고, 수정 후 같은 줄과 unrelated+order_item을 거절한다. 허용된 connection/device와 기존 상품 연관 batch는 계속 통과하며 products가 비어 있지 않은 무관 작업도 거절한다. Job.kind의 enum 복사본은 `#/components/schemas/Job/properties/kind` 참조로 바꾸고 기존 codegen을 실행했다. 생성 결과의 jobKind는 `components["schemas"]["Job"]["kind"]`이며 승인 DB enum8종 대조와 모든 값의 스키마 수용 검사를 유지한다.

R149 요청에 따라 로컬에서는 변경분의 계약 시험·전체 생성 타입 소비자 typecheck·lint·생성 삭제/재생성·OpenAPI 기존 경고·기준 판 대비 API 동치를 확인한다. R146/R147의900초/24시간/400·410 및 기존 required·operation은 변경하지 않는다. 결과와 새 head의 원격7잡·CLEAN 판정은 PR에 고정하며 ac15704의 이전 성공을 새 head에 승계하지 않는다.

## V2와 실제 공급자 경계

이 판은 공개 API·생성 계약 변경이므로 V2 대상이다. R146/R147 반영 전 첫 독립판 V2는 로컬 명령들이 성공했고 비교 보조 스크립트만 Node 출력 버퍼 한도로 실패했다. 첫 판의 source·로그는 별도로 보존하며 승인 범위가 바뀐 현재판의 성공으로 승계하지 않는다. R146/R147 판의 명령도 모두 성공했으나 마지막 일반 cursor 설명의 생성 주석 한 곳이 재생성 때 바뀌어 반영했다. 이후 승인된 메뉴 접기 #96 병합 main을 통합했고 최종 clean 통합 head에서 V2를 새로 실행한다. 앞선 실행·새 main 통합·최종 clean 판의 source와 로그를 구분한다. clean head에서 생성 삭제/재생성 바이트 일치, 전체 lint/typecheck·unit·contract·build, 기획 원장/CI scope, audit·정적 보안, OpenAPI 기존 경고 대조와 승인 변경 외 계약 동치를 실행하고 **명령·결과·source·시각은 같은 head의 PR 기록에 보존**한다. 원격 setup/static/unit/integration/contract/build/e2e-smoke는 run.headSha와 PR head가 일치할 때만 그 판의 결과로 판정한다.

이 시험의 새 사례는 합성 계약·OpenAPI schema·생성 타입 대조다. 실제 DB 전체 JOIN·원인 registry·HTTP 라우트·현재 인가·snapshot 일관성·성능을 검증하지 않았다. T277-89 저장 수렴과 T277-88 공통 조회, 개발 총괄 독립 API 검수는 별도 관문이다. file 정본은 승인된 T277-91 후속이다. 직접 승인·병합·배포는 하지 않는다.

핵심 가치 끝 점검: 상품·옵션 연관을 모든 근거에서 보존하고 상품 연관 차수를 무관 작업으로 숨기지 않는다. 처리 행동은 같은 대상에 연결하며 상품별 금액·정렬·시각·정책은 바꾸지 않는다.
