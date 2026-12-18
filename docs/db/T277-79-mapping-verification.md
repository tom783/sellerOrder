# T277-79 V1 정적 대조·검토 기록

본 것: [PR #86 검수판89e5ba9e](https://github.com/tom783/sellerOrder/commit/89e5ba9e6e1c37e0d17fd7536ed565a210dda161) · [기획 #90 병합main20e70fdb](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/docs/SERVICE_SPEC.md) · 작업 base [#81 병합 ac2efdb](https://github.com/tom783/sellerOrder/commit/ac2efdbad3a214260686272da5108018274114d1) · 관찰 2026-12-18.

판: 제안 7 · 주인: 데이터베이스 설계 · 검증 등급: **V1 지정 문서·제약 정적 대조** 유지.
최초/이전 회차의 [입력](evidence/T277-79-inputs.json)·[결과](evidence/T277-79-static-review.json)·[제안2](evidence/T277-79-review-inputs.json)·[제안3](evidence/T277-79-r116-inputs.json)·[제안4](evidence/T277-79-r117-inputs.json)는 당시 근거로 보존한다. 두 원본 메모 해소·지정df2157c8/투영/hash는 [제안5 증거](evidence/T277-79-policy-convergence-inputs.json), 독립 검수 네 조건·병합 API/실제 writer 대조·CI 복구 관찰은 [제안6 증거](evidence/T277-79-independent-review-inputs.json)다. 제안1~6의 차단/OPEN 및 source→root 기록은 당시 근거이고 현재 해석은 [제안7 정본 증거](evidence/T277-79-lock-canonical-inputs.json)·마지막 표의 R130 정본/병합 사실로 대체한다. 신규 모델 실행/최종 수렴 승인은 아니다.

## 지정판과 base provenance

| 대상 | 고정판·확인 결과 |
| --- | --- |
| 작업 base | `ac2efdbad3a214260686272da5108018274114d1`, `tom783/T277-79-mapping-contract`, 최초 clean. 원본 체크아웃/main 수정 없음 |
| R110 기획 | PR [#77](https://github.com/tom783/sellerOrder/pull/77), head `e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256`, merge `bdd5e3b5d8e515d587f9dd90b45284e74168157f`. SERVICE_SPEC.md·planning/index.json은 base와 바이트 동일 |
| R111·T277-75 | PR [#81](https://github.com/tom783/sellerOrder/pull/81), head `1e42442fe28c33a9417a6bcff8cdd529c00542f5`, merge=작업 base. DB draft.14 파일은 base와 바이트 동일. API 답은 당시 비교판 d69b546을 제시했지만 그 판을 현재 최종 API 승인으로 사용하지 않음 |
| R112 승인 근거 | [개발 총괄 병합 전 정적 검수](https://github.com/tom783/sellerOrder/pull/81#issuecomment-7774590987). 두 PR의 MERGED/head/merge commit을 `gh pr view`로 재조회. 조회 문서 검수·실제 DB/앱 미실행·이번 후속 범위를 구분 |
| 지정 schema | `1810f1103fc046dedfe3054a8aa3c711717239b8:packages/db/schema.sql` = base = 작업 파일. Git blob `c0c267c2e297ce28dec57b893fa3a8c23d9e540b`, SHA-256은 입력 JSON. 최신 파일만 보고 지정판 생략하지 않음 |
| 원문 답 | 원장 `T277-75` R110/R111/R112 answered 원문·시각을 읽기 전용으로 확보. 원장 상태 변경·신규 카드/질문 생성·완료 처리 없음 |
| R114·R115 | 검토 대상은 #86 head 0834a4ceefb3a9a4a2e8d58530e65cee60a3604f. R114 조건부 동의·R115 방향 유지/5조건 원문·답한 시각을 초안 2 증거에 보존. #87까지 검토한 최종 답으로 확대하지 않음 |
| 추가 기획 #87 | [main SERVICE_SPEC](https://github.com/tom783/sellerOrder/blob/38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668/docs/SERVICE_SPEC.md)와 planning/index.json의 blob은 지정 head08dd634와 각각 동일. 현재 MERGED·merge38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668 확인. 종전 OPEN은 초안 2 당시 상태로만 남김 |
| R116 지정 API | draft.8 main0dfacb5b0ee89cfdd94bc8c2d86a3ec05cb893ba·#83 draft.10 a1fd7158624715c2bf32f7643b3bc01b7c9e5c14의 지정 파일 blob/hash 고정. #83 86dcc2e도 SCR-05 쓰기 경계 유지가 확인됐지만 신규 그룹 쓰기는 별도 API 개정판 필요 |
| R116 원문 | DB 검토 head2a0e81e45d5834b941d5003d04e65faf158856f6의 V1 조건부 동의. 원장 answered 원문/시각을 직접 확보. P2-NEW 신규 listing의 다중 이름 근거 재사용 한 건 미결·개방 금지, 전체 잠금 구현은 실제 PG17 검증 전 |
| R117/최신 전달 | DB headd682985의 조건부 최종 검수. 지난 7지적·C안/FK·P1/P3·잠금/소비자·V2 범위 유지, 이름 목록·해제 효과·개인 경로 3건 보완. R116의 미발주 유지 제안을 기획 확정으로 쓴 오류는 R117이 미정으로 정정했고 후속 지정5bc1f66이 복귀/제외/보호를 확정 |
| #90 이전 두 지정판 | 이름 목록7f7ed64271a51bc67d0e7bc9206151b5c1f0b368과 해제 효과5bc1f66eed1d0bf1e0c4a51eae10d428435a0380을 각각 읽고 제안4에 반영. 두 메모를 남겼던 당시 원본이며 현재 해소 근거로 대신하지 않음 |
| #90 이전 지정판 | df2157c82bb3a5295fa279adf1c39f885fcb95f5의 SERVICE_SPEC/planning 원본·투영·hash 직접 대조. TRN-ORD-35/36·SCN-ORD-18/19 추가와 TRN-MAP-05 신규/기존 비교 범위로 두 메모 해소. SCN-MAP-09/10은 이전5bc1f66과 동일. 원격 관찰 시 #90 OPEN·미병합 |

DB.md 머리말의 “고정 기획 main 미반영” 문구는 위 병합 사실에 맞춰 정리했다. 기존 draft.14의 조회 의미는 유지하고, draft.15 §17과 변경안은 제안/검토 대기로 구분했다.

## 현 제약의 정적 대조

| 지정 schema 근거 | 확인된 사실 | 설계에 미치는 영향 |
| --- | --- | --- |
| `mapping_rules` table | external_product_id NOT NULL/C, listing_id NOT NULL, option_text_exact NOT NULL/C, 양수 배수·revision | ID 없는 K를 저장할 수 없고 공통 규칙 자체가 listing 하나에 묶임 |
| `mapping_exact_active` | 활성 seller/source/external ID/option exact UNIQUE | 동일 K 활성 rule을 listing마다 복제할 수 없음 |
| `fk_273`, `fk_276`, `fk_277` | 각각 rule→source/listing, 주문→source/listing, 주문→rule/listing/판매 옵션 일치 | 단일 rule을 다른 listing 주문에 그대로 대입 불가. C안은 기존 복합 FK 보장 유지 |
| `sales_listings` table | external_product_id/product_name_raw/option_text_raw에 명시 COLLATE 없음·PG17 기본 text 상속 | 기본 deterministic `=`/UNIQUE의 바이트 정확값 동치는 성립. 명시 C 부재를 동치 결함으로 설명한 초안 1 정정. cursor·정렬·범위·tie-break의 명시 C 필수, 원문 열 전환은 선택 |
| `mapping_rules_immutable_snapshot`·`so_snapshot_immutable` | retired_at/updated_at 이외의 승인판 변경 금지 | 기존 rule을 다른 listing/옵션으로 UPDATE하여 이관하지 않음 |
| 공개 주문서·mutation 함수 | `so_form_selection_guard`, `so_public_line_guard`, `so_relational_guard`, `so_mutation_targets/so_mutation_propagate`가 listing별 현재 rule·승인판/영향 root를 소비 | child 단일성·정책상 퇴역/보류 처리·잠금/중복 증분을 후속 실제 시험에 포함 |

## V1 정상·음성 수용 대조표

아래는 병합main20e70fdb와 관련 정책이 동일한 지정df2157c8 및 현재 저장 제안의 V1 대조다. 신규 parent/child/이름 목록/해제 이력·잠금의 실제 SQL/음성/race/성능 시험은 미실행이다. P2-NEW·해제 효과와 두 원본 메모는 정책 답으로 해소됐으나 기획 main 반영은 확인했고 새 수정 head CI/최종 재검수는 남았다. 이전 baseline CI와 신규 제안 검증을 구분한다.

| 사례 | 조회/저장·주문 기대 | 현행→C안·판정 |
| --- | --- | --- |
| 같은 seller/source·외부 ID·옵션, listing A/B·각 주문 존재 | 표시줄 1, 승인 parent 1, child A/B 2, 주문은 각각 자신의 child 참조 | 현행 UNIQUE+fk_277 미충족, 제안 §3~4가 대응 |
| 외부 ID NULL·같은 상품명/옵션·다른 자체 key 2개 | 표시줄 1, raw_name parent 1·child 2, 주문마다 올바른 child | 현행 NOT NULL/원문 규칙 부재, C안 shape+부분 UNIQUE 제안 |
| 승인 뒤 같은 K·목록의 이름 B로 처음 들어온 listing | 활성 parent의 확인한 이름 목록 B 정확값을 참조해 자기 child 생성/자동 적용 | SCN-MAP-09로 허용 답. child의 tenant/parent/name ID/원문 FK, 그룹 수를 이름 행 수로 늘리지 않음. 최종 계약/실제 구현 전 개방하지 않음 |
| 외부 ID 문자열 `감귤` vs ID NULL·상품명 `감귤` | 같은 옵션이어도 2줄·다른 parent 영역 | discriminator+shape로 문자열 충돌 분리 |
| 상품명 `ABC`/`abc`, `감귤`/`감 귤`(ID 없음) | 각각 2줄·서로 다른 승인 K | 정규화 금지·C 비교 제안 |
| 옵션 `블랙/L`/`블랙 / L`, `L`/`l`, `''`/공백 | 모두 서로 다른 정확값. 빈 옵션끼리는 같음 | 같은 비교를 그룹/UNIQUE/조회/자동 적용이 공유해야 함 |
| Unicode 조합 형태가 다른 원문 | byte 원문이 다르면 별개, 임의 NFC/NFD 변환 없음 | 저장 비교 제안. 실제 DB collation 시험은 후속 |
| 같은 K 발견됨/제안있음/연결됨/재확인필요 4행을 X→Y | 조회 1줄·대상4행. X→Y와 미발주 주문 수 추가 확인 뒤 전체/미발주만 변경, 취소는 전체 무변경·기발주 불변 | P1·TRN-MAP-08/SCN-MAP-06 정책 답 대조. 부분 연결·조용한 덮기 금지 |
| 발견됨 행만 있는 줄을 연결 | 별도 기존 연결 변경 확인 없이 전체 연결 | TRN-MAP-08 조건. 제안 수락의 기존 판매자 확인을 추가 확인 생략으로 오해하지 않음 |
| 재확인필요만 또는 연결됨+재확인필요만 | 연결 필요 수 0. 기존 상품 아래 할 일 유지 | parent/child 수로 연결 필요 수를 대신하면 안 됨 |
| 같은 label·다른 source 또는 다른 seller | 서로 다른 K. 다른 seller는 권한 집합에서 제외 | parent/child/주문 복합 FK+RLS 제안/기존 보장 유지 |
| 주문 A가 B listing child 또는 다른 옵션/배수 parent를 참조 | 관계 불일치 거부, 단순 UUID 존재 확인만으로 통과 불가 | fk_277 유지+parent 복합 FK. 실제 음성 INSERT는 후속 |
| rule 참조가 있으나 listing/option이 NULL | NOT VALID CHECK 설치 후 새/변경 쓰기부터 거부, 기존 위반 확인·승인된 보정 전 VALIDATE/개방 불가 | NOT VALID→기존 검증→VALIDATE 제안. 실제 engine 거부/upgrade 시험 후속 |
| ID·옵션 동일, 처음 오는 listing 이름 C가 확인 목록에 없음 | 저장행은 재확인필요로 시작·새 주문 TRN-ORD-02 매칭필요. 줄 연결됨/현재 parent·다른 구성원의 연결 유지, 별도 초기 전이 불필요 | 지정df2157c8 TRN-MAP-05·SCN-MAP-09. Q03은 재확인필요만 있는 줄 제외. 현 listing_initial/제한 생성·상태 사건 경로 소비는 후속 DB 검증 |
| 기존 listing 이름 A→B, 같은 parent의 다른 listing에 B가 이미 승인됨 | 자신의 원문 변화로 중지·재확인필요/새 주문 매칭필요·기존 연결 유지. 목록 B로 자동 우회 불가 | 지정df2157c8 TRN-MAP-05가 명시. 처음 오는 별도 B만 목록 재사용 허용, 신규/기존 범위 충돌 메모 해소 |
| 같은 K의 원문 A/B가 있는데 UI는 대표 A만 표시 | 전체 이름 표시/확인 전제 불충족. B를 확인 이름으로 자동 채우지 않음 | 최신 연결 계약은 전체 원문 집합을 표시·잠금 후 재대조·정확값 저장해야 함. 대표 displayProductName 하나는 승인 증거가 아님 |
| 처음 본 이름 C, TRN-MAP-06 명시 확인 전/후 | 전에는 재확인필요/새 주문 매칭 필요, 후에는 같은 parent 이름 목록에 append·필요한 child/사건/receipt 원자 저장 | 부모 출력 승인 불변, 추가 sequence/actor/시각/receipt·tenant/parent 귀속. K/옵션 변화는 이름 추가로 우회하지 않음 |
| 같은 이름/같은 접수 반복·현재/automatic_copy로 이름 추가 | 기존 멤버십의 actor/시각 불변·무중복 재생, 자동 추가 거부 | name_exact/C UNIQUE·명시 추가 경로·동일 이름 재확인 event 분리. 퇴역 parent 추가/자동 적용·옛 목록 새 parent 자동 승계 거부 |
| ID 없는 경로에서 이름/옵션 정확값 변경 | 새 K의 발견됨 줄+이전 연결 제안, 이전 규칙 자동 적용 없음 | P2의 ID 없음 분기, exact 키/표시줄 동치 유지 |
| 같은 K를 동시에 같은/다른 옵션으로 승인 | 활성 승인 1, 현재 listing child 1. stale 승인 충돌/전체 무변경 | source 잠금+UNIQUE+CAS 제안. 실제 race 미검증 |
| 표시줄 조회 뒤 새 구성원 추가/원문 변경 | 구성 집합 재검사, 예상 밖 행을 조용히 포함하거나 누락하지 않음 | 집합 변경 시 무변경 충돌 제안, API 표현/잠금 순서 수렴 대기 |
| 확인 때 미발주 주문 {O1,O2}, 실행 때 {O1,O3}로 바뀌었지만 수는 2건 | 영향 주문 **ID 집합/관련 판** 전제 불일치, 전체 무변경·재조회 | P1 서버 쓰기 전제는 seller/권한/K/대상 옵션·배수/전체 구성/원문/상태/현재 적용판/영향 ID·판을 포함. 누락428/불일치412 경계/확인 응답은 API author |
| source 입력 순서가 반대인 일괄 요청·잠금 대기 뒤 구성 변경 | 필요 시 같은 seller 범위 잠금을 root 단계 첫 잠금으로 공유→기존 item 포함 영향 root 전체 rank/UUID→Intake→line/source 정본 정렬→남은 종속 행·재대조 | 현재 R130 정본. source 선잠금은 철회. 실제 참여/FK/모드/교차 경합은 후속 |
| root 선잠금 뒤 재대조에서 새 root가 필요 | 중간에 root를 추가하지 않고 쓰기를 끝내 처음부터 집합/순서를 다시 잡음 | Intake/line-source/종속 행 뒤 새 root 추가 거부·정본 재열거/제한 횟수 재시도. 새 경로 실제 시험은 후속 |
| commit 전 중간 실패 또는 commit 뒤 응답 유실·구성 변경 후 재시도 | 업무/receipt 전체 rollback 또는 현재 권한에서 원 승인/적용판 결과 재생. 최신 Listing·낡은 CAS로 재거절/결과 변경 없음 | R114 receipt 잠금/digest·원 정제 참조 조건 반영. 실제 race/transaction 시험 후속 |
| 기발주/동결 이행 및 공개 주문서의 옛 고정 선택판 | 새 승인으로 snapshot/UUID 소급 교체 없음 | 공개 제출의 옛 선택판 변경 감지는 유지. 소비자 시험 후속 |
| legacy 승인 당시 이름 근거 없음·한 listing 다중 활성 | 이름을 지어내지 않음·자동 적용 차단, 중복은 자동 병합 없이 이관 중단 | 실제 데이터 미조사. 보존 backfill/재시작/중단 시험 후속 |
| 새 그룹 최초 요청에 applyFuture=false 또는 새 구버전 단일 쓰기 | 새 그룹 필드 제거·최초 false422 VALIDATION_FAILED. 신규 구버전 쓰기는 전환 안내 포함 명시 오류. true로 고치지 않음 | 유효한 과거 접수만 구 200 Listing/RowReceipt 원 응답으로 재생. 새 그룹 결과/일괄 원자성 단위와 API/client 전환이 별도 개정 필요 |
| 연결 완료라 연결 필요 목록에 없는 줄의 해제 | 인가된 연결 상세에서 현재 승인판/쓰기 대상을 확인 후 parent+전체 현재 child 원자 퇴역 | 목록 포함 여부를 쓰기 권한으로 삼지 않고 읽기 snapshot ID만으로 쓰지 않음 |
| 연결 X의 미발주5건·열린 차수 포함 해제 확인/취소 | 먼저 영향 n건/기발주 유지 확인. 취소 무변경, 확인 후 매칭 필요·열린 line 종료/assignment 해제·제외 사유 매칭 필요. 옛 X로 발주 안 함 | 최신 SCN-MAP-10. 현재 rule/옵션 NULL·원 주문/listing 식별 유지·이전 연결 typed event FK 보존 제안, 사건/receipt/공유 root 단일 commit |
| 발주대기 주문의 해제·재연결 | TRN-ORD-35로 매칭필요·열린 차수 제외/사유 매칭 필요, 재연결 TRN-ORD-03 발주대기 | SCN-ORD-18. 전송 시작 차수/기발주는 제외. 현 schema 전이 미등록·실제 guard/차수 보호 경합은 후속 |
| 발주보류 주문 해제 뒤 클레임 종료 또는 재연결 | TRN-ORD-36으로 매칭필요·클레임 보류 함께 표시. 클레임 종료만으로 발주 재개 불가. TRN-ORD-03 재연결 시 열린 클레임 있으면 발주보류, 없으면 발주대기 | SCN-ORD-19/새 TRN-ORD-36 효과. 해제/클레임 종료/재연결 경합·표시/사건·보호 판 대조 후속 V2 |
| 전송 시작 차수/기발주가 섞이거나 확인 뒤 전송 상태 변화 | 보호 주문의 FK/membership/이행·차수 snapshot 유지. ID집합/전송 판 변화는 무변경·재확인 | 단순 미발주 판정으로 보호 대상 변경 금지. 실원본 필드/전이/Job 판 인수와 전송/해제 경합 시험 필요 |
| 퇴역 parent/child를 참조하는 보호 주문 vs 해제 대상 NULL shape | 보호 주문 fk_277 유지, 해제 대상 rule/옵션 함께 NULL·이전 tuple은 새 typed event FK 참조 | 현 state_events에 그 detail은 아직 없음. 귀속 guard·기존 이벤트 NULL 유지·새 FK/retention 파기 graph·변이 시험 후속 |

## 실행한 로컬 절차·미실행

| 명령·검사 출처 | 결과·한계 |
| --- | --- |
| `provenance.sh <작업 브랜치>` | 최초 clean/base·CI 링크 확인. 출처는 위 PR/커밋/시각으로 보존. base CI를 이번 문서 head CI로 주장하지 않음 |
| `git ls-tree HEAD packages/db/schema.sql` 및 지정판 `git ls-tree 1810f11 packages/db/schema.sql`·바이트/SHA 비교 | 같은 blob·동일 바이트. 입력 JSON으로 보존 |
| 지정판 `git show` 및 원장 답/PR77·81/R112 comment 읽기 | 위 표와 입력 JSON에 고정. 최신 스키마만 비교하지 않음 |
| `python3 /tmp/t27779-static-review.py` | 지정/base/승인 파일 동일·현 제약 10개·변경 경로 허용·문서 scope 정적 확인. 결과 JSON에 보존. 이 일회성 조사 도구는 제품/DB 시험이 아님 |
| `python3 -m unittest -v scripts/ci/test_scope.py` | 저장소 영향 판정 회귀 7개 성공 |
| `python3 scripts/ci/check-planning.py` | 기획 원장/투영 부록/원본 hash 일치, 파일 변경 없음 |
| `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal` | exit 0·14 warnings. API 파일은 base와 동일, 경로 모호성·조건부 required·2XX 응답·미사용 schema 등 기존 경고. API 자체 수정/승인으로 판정하지 않음 |
| `git diff --check` | 공백 오류 없음 |
| `work project wiki-flush sellerOrder --into <작업 브랜치>` | 초안 1 실행 시 대기0줄. 코디네이터가 T277-73 기존 flush 소유 유지·복사/재대기 금지를 확정해 반영. `wiki/log.md` 직접 편집 없음 |

로컬 문서 경로 판정은 code/server/local/contract=false지만 이를 원격 실제 실행 여부로 대체하지 않는다. **head2a0e81e의 run49830062281은 실제 기존 PG17 migration/db:verify/checksum/retention/schema/types 회귀를 실행해 성공했으며 문서 분기가 아니다.** 아래 CI 근거와 새 head를 구분한다. 로컬 Node v24.13.0에서는 정적 Python·문서 lint만 실행했고, 신규 parent/child DDL·backfill·신규 FK/잠금 race·성능·운영·HTTP는 미실행이다.

## 승인과 후속 경계

이번 변경은 DB.md 머리말/§3.2 인계/§17과 docs/db 문서·증거로 한정한다. API.md/OpenAPI·repository/query/transaction·seed/fixture·schema/DDL/migration·CI는 변경하지 않았다. 정책 원본·다른 주인 위키도 바꾸지 않았다.

R117과 최신 두 정책을 반영한 저장안/후속 카드는 [협의 인계](T277-79-mapping-handoff.md)에 있다. 이미 답한 이름/해제 정책·C안/FK/충분 판정 범위를 다시 묻지 않는다. 기획 main 반영만으로 개방하지 않고 새 head 필수CI7잡 실제 성공·같은 head 개발 총괄 최종 검수 전 계약 확정·원장 완료·병합·DDL·개방은 하지 않는다. 과거 계정 차단은 해소됐으며 현재 수정 head의 CI는 별도 확인한다. workflow·예산/결제 설정은 바꾸지 않는다.

## 제안 2 당시의 수정 조건별 정적 대조 — 역사 기록

| 조건·출처 | 이번 결과·실행 경계 |
| --- | --- |
| R115 D안 | 새 표 없는 EXCLUDE/btree_gist 대안을 비교하고 listing과 독립된 공통 승인 수명주기 부재로 기각. SQL/extension 도입 없음 |
| R115 fk_277/shape | fk_277 유지·retire 새 판·퇴역 parent를 과거 FK 조건으로 쓰지 않음·NOT VALID→기존 검증→VALIDATE 명시 |
| R115 collation | PG17 [CREATE DATABASE](https://www.postgresql.org/docs/17/sql-createdatabase.html)·[CREATE COLLATION](https://www.postgresql.org/docs/17/sql-createcollation.html)·[deterministic 설명](https://www.postgresql.org/docs/17/collation.html#COLLATION-NONDETERMINISTIC) 대조. 기본 text의 정확 동치는 유지되고 명시 C는 cursor/정렬/범위/tie-break에 필수. 열 전환은 선택 |
| 리뷰어 시험/이 워커 | R115 리뷰어가 임시 PG17.12 ABC≠abc·감귤≠감 귤 시험을 보고함. 이 워커는 공식 문서만 대조했고 PG17·운영 시험 직접 실행 없음 |
| R115 시험 체인/변이·보안 | 후속 카드에 V2 사유(저장 관계/공개 타입·권한/파기 graph 변경), db:verify·db:verify:migrations·retention suite 연결과 같은 head CI 실제 시험 실행 수 확인을 명시. UNIQUE/CHECK/복합 FK/생성 일치 trigger별 유일 방어 표적 변이·복원 정상·schema-security/ACL/파기 FK graph를 추가. 이번에는 시험/CI 파일 수정 없음 |
| R115 P3 보류의 최신 대체 | #87 및 개발 총괄 전달로 보류 해제. parent 퇴역=줄 전체 해제, 항상 규칙 저장, 개별 제외/미래 적용 여부 열 없음. 새 정책을 소비한 API 검토/최종 수렴 전 해제·자동 생성 닫힘은 유지 |
| R114 FK/API 경계 | source/판매 옵션을 parent가 각각 같은 seller로 참조하도록 정정. 읽기 표시줄 ID를 capability로 사용하지 않고 기존 단일 응답을 그룹 의미로 확대하지 않음. false·단일 해제와 #87의 호환 공백/후속 API author 수렴을 기록 |
| R114 당시 잠금/멱등 | 당시 source 선잠금 제안은 제안7의 R130 정본으로 대체·철회. receipt 멱등/원 결과 재생 논리는 유지하며 원 답 JSON은 역사로 보존 |
| R114 실제 소비자 | 고정 main 앱 직접 rule reader/writer 없음은 리뷰어 조사로 구분. DB guard·mutation, 지정 public-order/concurrency/g09/supply-cost fixture·생성 타입을 실제 후속 전환 목록에 연결 |
| 추가 정책의 지정판 검사 | #87 원장→SERVICE_SPEC 투영/hash와 TRN/SCN 원문, 지정 API 파일/스키마 바이트·입력판 hash 대조를 초안 2 증거로 보존. 정책 파일은 작업 브랜치에서 수정하지 않음 |
| 제안 2 로컬 절차 | `python3 /tmp/t27779-review-v1.py`로 지정판·원장 답·#87 투영/hash·수정 조건 14항목·문서 scope를 대조. `python3 scripts/ci/check-planning.py`는 작업 base 원장/부록 일치도 별도로 확인. `git diff --check` 성공. 모두 V1이며 정책/DDL/CI 파일 변경 없음 |

초안 1 head0834a4c의 run49825947733이 문서 분기였다는 기록은 그 실행에 한정한다. 후속 head2a0e81e의 CI는 아래 실제 baseline 실행으로 정정/추가하며, 현재 제안 모델 시험으로 확대하지 않는다.

## 제안 3 당시 R116·기획 병합판·baseline CI 대조 — 역사 기록

| 근거 | 이번 확인/남은 경계 |
| --- | --- |
| #87 merge38cbcbaf 대 head08dd634 | SERVICE_SPEC blob763dd8bd70a5b49f3427c022a2500e733f2cb41d, planning blobcbf3e00748890a34f9df5af2c4ef2ae66cb1a05e 각각 동일·바이트/hash도 대조. 원격 MERGED 확인. 종전 OPEN을 현재 상태로 쓰지 않음 |
| R116 원문·API | 검토 DB head2a0e81e의 조건부 동의 answered 원문/시각 보존. 지정 API draft.8/10 및86dcc2e 쓰기 operation/응답 경계 대조를 증거에 연결. 신규 그룹 API·client 개정은 미작성/별도 author 범위 |
| P1·P3 | 영향 주문 ID 집합/관련 판·같은 수 다른ID 거부·불투명 쓰기 전제/428·412·연결 상세 대상 확인·그룹 applyFuture 제거/최초 false422·과거 접수만 구 응답 재생·새 구 경로 차단·그룹 결과/원자성·해제만으로 미발주 재지정 없음 명시 |
| P2 근거/미결 | 실제 표시/확인한 원문·같은 승인판 legacy 근거만, 대표 이름 외 자동 승인/자동 근거 추가/새 판에 옛 근거 승계 금지. 기존 A→B는 확정 중지. 처음 나타난 별도 B의 다중 이름 근거 재사용은 P2-NEW 한 건 대기·자동 적용 닫힘 |
| 당시 잠금·재생 | R116의 source 선잠금/NO KEY UPDATE 후보는 현재 철회, 제안7 R130 정본으로 대체. 멱등 재생/집합 CAS·새 root 재시도 의미는 유지하며 당시 원 답 JSON은 보존 |
| 모드/호출 검증 | 현재 Commands.execute의 advisory 접수 잠금/receipt INSERT 위치와 so_lock_mutation_roots FOR UPDATE는 코드로 대조. 실제 FK/지연 제약/trigger/공개/발주/취소의 전체 모드 표와 PG17 경합 검증은 후속 구현이 채워야 함. [PG17 행 잠금 문서](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS)로 KEY SHARE/NO KEY UPDATE 호환만 확인 |
| CI run49830062281 | [실행 링크](https://github.com/tom783/sellerOrder/actions/runs/49830062281), head2a0e81e45d5834b941d5003d04e65faf158856f6 일치·completed/success·7잡SUCCESS를 직접 재조회. integration의 PG17 migration/db:verify/db:verify:migrations/retention/schema/types 단계 각각 success, 실행 범위 밖 단계 skipped 확인. 실제 기존 baseline 회귀 성공이며 문서 분기 아님 |
| 새 제안 검증 | 새 parent/child·shape·생성 근거/잠금 DDL이 없으므로 위 baseline CI가 신규 모델을 시험한 것은 아님. 이번 문서 V1과 후속 실제 DB V2/표적 변이/보안·파기 graph 검증을 구분 |
| 제안 3 로컬 절차 | `python3 /tmp/t27779-r116-v1.py`의 지정판/원장/병합 blob·투영/hash·세 쓰기 operation 경계·수정조건17항목 정적 대조 성공. `python3 scripts/ci/check-planning.py`는 작업 base도 별도로 검사해 성공, `python3 -m unittest -v scripts/ci/test_scope.py` 7개 성공·`git diff --check` 공백 오류 없음. 결과는 초안3 증거 JSON이며 제품/신규 DB 실행 시험이 아님 |

## 제안 4 당시 두 정책·저장/해제 대조

| 범위 | 판정·한계 |
| --- | --- |
| 이름 정책 해소 | #90 최신5bc1f66에 초기 전체 이름 표시/확인·새 known-name 자동·unknown 재확인/명시 추가가 있음. P2-NEW 미정/다중 이름 재사용 금지 표시는 제안3 당시 기록으로만 보존 |
| 최소 관계/이력 | mapping_approval_names의 exact UNIQUE·tenant/parent·승인 actor/시각/receipt/출처·sequence·불변 append·child-name FK 제안. 같은 이름 재확인은 멤버십 수정 없이 event/receipt, parent 출력 승인 불변. legacy_unknown·퇴역·자동 확장 금지와 API 전체 표시/TRN-MAP-06 소비 연결 |
| 해제 오류 정정 | 제안3의 기존 미발주 유지/재지정 없음은 R116 제안이지 기획 확정이 아니었음. R117의 미정 정정 뒤 최신5bc1f66 SCN-MAP-10이 매칭 필요 복귀·열린 차수 제외/전송 시작·기발주 보호를 확정. 현재 계약은 최신 답이며 중간 미정/추천안을 채택한 것으로 쓰지 않음 |
| FK/NULL/보호 | 대상 현재 rule/옵션 함께 NULL·식별 유지·현재 이행 매칭 필요·열린 차수 제외와 이전 연결 typed event FK 보존은 저장 제안. 보호 주문은 퇴역 child를 기존 fk_277로 참조. 새 typed detail은 현재 schema에 없으며 실제 전이/SQL/retention 인수가 필요 |
| 당시 원본 대조 차이 | 5bc1f66에서 주문 복귀 전이 부재·이름 목록의 신규/기존 범위 메모를 남김. 현재는 아래 지정df2157c8의 TRN-ORD-35/36·TRN-MAP-05로 둘 다 해소했으며 정책 미정이 아님. 당시 증거 JSON은 역사 원문으로 보존 |
| 개인 경로 제거 | 최초 inputs.json의 workspace/flush 위치를 PR·고정판/작업 참조로 대체. source blob/hash·R110~112 원문/당시 schema 비교는 보존. 제안4 증거에도 개인 로컬 경로 없음 |
| CI 경계 | d682985 run49834434290은 계정 결제/지출 한도 관련 setup 시작 전 실패·다른6잡 skipped. T277-81/기존 질문으로 처리 중이며 이전2a0e81e 실제 baseline 성공은 현 head 성공 대체가 아님. 새 문서 head CI는 별도·신규 모델 실검증 미실행 |
| 제안4 로컬 절차 | `python3 /tmp/t27779-r117-v1.py`의 R117 원문·5bc1f66 투영/hash·이전7f7 구분·지정 schema·수정조건20항목·개인 경로 제거/이전 source 근거 보존·로컬 scope 대조 성공. `python3 scripts/ci/check-planning.py` 작업 base 검사·`python3 -m unittest -v scripts/ci/test_scope.py` 7개·`git diff --check` 성공. 원본 대조 차이는 위 인계 메모로 보존하며 신규 DB 실행 성공으로 판정하지 않음 |

## 제안 5 당시 지정df2157c8 — 두 원본 메모 해소

출처는 직전 문서판fe78c926·기획 #90 지정df2157c8, 개발 총괄 원본 인계msg_faec558193f8·전달msg_767b6819dd87이다. 이전 제안4/5bc1f66의 두 메모를 현재 미정으로 남기지 않는다. 새 [증거 JSON](evidence/T277-79-policy-convergence-inputs.json)에 지정판별 Git blob/SHA-256·원장 전이/사례 원문·판정과 관찰 시각을 보존한다.

| 대조·절차 | 결과·후속 경계 |
| --- | --- |
| 지정판/원장 투영 | `git show df2157c8:docs/SERVICE_SPEC.md`와 같은 판 planning/index.json의 부록 A~D 투영·service_spec SHA-256 일치. 이전5bc1f66/7f7ed642도 각각 투영/hash를 확인하여 입력을 혼용하지 않음 |
| 주문 전이 메모 해소 | TRN-ORD-35(발주대기→매칭필요)·TRN-ORD-36(발주보류→매칭필요), SCN-ORD-18/19가 추가됨. 열린 차수 제외·매칭 필요 사유, 전송 시작 차수/기발주 보호. 열린 클레임/보류 표시 유지·클레임 종료만으로 발주 재개 금지·재연결 TRN-ORD-03의 열린 클레임 유무별 보류/대기 대조 |
| 이름 비교 범위 메모 해소 | TRN-MAP-05 목록 비교는 같은 줄에 처음 오는 판매만. 기존 A→B는 목록 B로 우회 불가. 신규 unknown-name은 저장행 재확인필요 시작·새 주문 TRN-ORD-02 매칭필요·줄 연결됨/현재 parent 유지, 별도 초기 전이 불필요. Q03의 재확인필요만 있는 줄 제외 유지 |
| 대안·불변식 범위 | C안의 논리 열/관계 표·기존 FK·확인 이름 목록·잠금/소비자·V2 기본 범위는 유지. SCN-MAP-07/09/10은 이전5bc1f66과 동일 원문. 현 schema는 지정1810f11=base=직전fe78c926=작업 파일이며 TRN-ORD-35/36·새 모델은 미구현 |
| V1 실행 | `python3 /tmp/t27779-policy-convergence-v1.py`가 지정판/투영/hash·전이/사례 의미·문서 경계·기존 증거 불변·문서 영향/로컬 링크를 정적 대조해 19항목 성공·로컬 문서 링크84개 누락0을 확인. 일회성 조사 도구이며 제품 시험 아님. 재현 원본/조건은 증거 JSON의 latest_policy_sources·policy_transitions/scenarios·static_checks에 고정 |
| 저장소 로컬 절차 | `python3 scripts/ci/check-planning.py`는 작업 base 기획의 원장/부록/hash 검사, `python3 -m unittest -v scripts/ci/test_scope.py`는 영향 판정 회귀7개, `git diff --check`는 공백 검사. 세 명령 종료0, 영향 판정 회귀7개 성공. 새 지정판 검사는 바로 위 별도 git show 원본으로 수행 |
| 후속 실제 인수 | 현 DB에는 두 주문 전이가 없고 listing_initial은 발견됨만 허용. TRN-ORD-35/36·클레임/재연결·TRN-MAP-05 저장행 시작 의미를 제한 경로/guard·사건·mutation/fixture가 소비하도록 후속 구현하고 V2 경합/음성 시험을 공식 체인에서 실행해야 함. 별도 초기 전이 ID나 guard 우회로 대체하지 않음 |
| CI·최종 관문 | 직전fe78c926의 run49839718257은 계정 결제/한도 annotation으로 setup steps0 failure·나머지6잡 skipped. 이전2a0e81e baseline 실제 성공도 새 head 성공 대체가 아님. 새 문서 head CI는 PR 보고에 별도 관찰하고 계정/예산/CI 변경·무의미 재실행은 하지 않음 |

#90은 당시 관찰에서 OPEN·미병합이었다. 지정df2157c8를 포함한 #90 main 반영·같은 당시 head 필수7잡 실제 성공·개발 총괄 최종 검수가 남았던 기록이다. 현재 계정 해소/attempt2와 수정 후 head의 결과는 아래에 구분한다. 이번 V1을 DDL/데이터·앱/API·잠금/성능·운영 실행 검증이나 원장 완료/병합/개방 승인으로 확대하지 않는다.


## 제안 6 당시 독립 검수 필수 수정4건 대조

본 것: 검수 입력 PR #86 e01af5a816057d117fe64765f28a81913211b3d7 · 원본msg_8232ca5d537e/전달msg_e1e3d6a0a6ad · 현재 API/코드 main288d6a72c26f12711eb656fae9173e4d6443e566 · 기획df2157c8 · 관찰2026-12-18. 판정은 조건부 승인이고 기존 C안/FK·이름 목록·기획 전이/해제·V2 합의를 재설계하지 않는다.

| 수정 | 문서 대응·V1 정상/음성 대조 | 실제 미실행/후속 검증 |
| --- | --- | --- |
| M1 이름 FK NULL 우회 | 변경안 §3.1의 known/legacy_unknown × id/snapshot 진리표. known 모두값만 허용→복합 FK; legacy_unknown 모두NULL만 역사 허용. id만NULL·snapshot만NULL·known둘다NULL·unknown둘다값 거부. MATCH SIMPLE과 별도 행/출처 CHECK 구분 | 실제 PG17 거부/shape CHECK 유일 방어 변이·기존 데이터 검사/승인된 보정·NOT VALID→VALIDATE·upgrade/retention/생성 타입은 후속 V2 |
| M2 raw_name 테이블 간 비교 | 동일 parent 원문 한 이름 정상·external_id 명시 여러 이름 정상. raw_name 다른 이름/다른 parent·tenant/퇴역 추가/원문 변경은 제한 경로·부모 잠금 아래 trigger로 거부. 독립 CHECK/FK의 보장으로 쓰지 않음 | 비교 trigger 유일 방어 변이·직접 DML/제한 함수·기존 backfill 검사·부모/이름 불변·퇴역/파기 graph 실제 시험은 후속 |
| M3 writer 전체 순서/성능 | [writer 인수표](T277-79-writer-handoff.md)의 현재 Commands/StateChanges·직접 DML/AFTER root 전파·공개 선택/발주·수기/엑셀/수집·미구현 자동 적용·unknown-name/ORD35/36·fixture를 대조. 당시 source→root는 제안7 R130 정본으로 대체. writer 전체 참여/실제 목록·직접 DML 차단·NFR/성능 착수 관문은 유지 | 실제 service/FK·지연 제약/trigger 호출/모드 trace·V2 race/성능·기아/지연·대표 분포 EXPLAIN은 후속. 기존 timeout을 새 잠금 SLA로 승격하거나 성능 통과라고 하지 않음 |
| M4 현재 API 비교 | #83 MERGED/main288d6a72 API/OpenAPI draft.10·headb0057d46와 blob/바이트 직접 대조. updateMapping.applyFuture 필수 boolean·단일200 Listing·bulk RowReceipt·기존 해제 문구가 남음. DB §17.4 호환 공백 표에 그룹 필드 제거/최초false422/구 client 차단은 별도 API 개정판으로 명시 | API/OpenAPI/타입/client/HTTP 변경·실행 없음. R114/R116 당시 a1fd715·draft.8 증거는 원문 그대로 보존 |
| 추가 색인 | seller+approval_id로 parent 퇴역/해제 시 활성 child 전체를 찾는 쿼리 모양에 `(seller,approval_id) WHERE retired_at IS NULL` 비유일 부분 인덱스 후보 연결. listing 활성 UNIQUE와 다른 탐색 목적 | index DDL·대표 분포 실행계획/쓰기·퇴역 fan-out 비용 검증은 후속 |
| 현재 계정/직전 CI | DevOps 항목358 Done 전달. run49843440353 attempt2를 직접 조회해 headSha=e01af5a8, completed/success·7잡 성공, 실제 기존 PG17 migration/db:verify/checksum/retention/schema/types·앱 통합/단위/계약/빌드/브라우저 단계 실행 확인. 과거 attempt1 차단 기록은 당시 관찰 | 기존 baseline/직전 head 성공이며 신규 제안 모델이나 수정 후 head의 성공을 뜻하지 않음. 수정 head의 run/headSha·잡별·실행 단계는 push 후 PR/코디네이터 보고에 별도 고정 |

V1 명령은 `python3 /tmp/t27779-independent-v1.py`의 지정 API/정책/제약·네 조건·writer 근거·scope/로컬 링크 정적 대조, `python3 scripts/ci/check-planning.py`의 작업 base 원장/투영/hash, `python3 -m unittest -v scripts/ci/test_scope.py`의 영향 판정7개, `git diff --check`다. 정적20항목 성공·로컬 링크95개 누락0, 저장소 기획 검사·영향 판정7개·공백 검사 모두 종료0이다. 구체 결과·출처/blob/hash·진리표·미실행은 [제안6 증거](evidence/T277-79-independent-review-inputs.json)에 둔다. 실제 DB/데이터·DDL/모델 race/성능 검증을 문서 검사로 주장하지 않는다.

제안6 관찰 당시 #90은 OPEN이었다. 현재 #90 main20e70fdb 병합은 아래에 대조했고 새 수정 head의 필수7잡 실제성공·개발 총괄 같은 head 재검수는 별도다. 정상 자동 CI/필요한 동일head 재실행은 기존 권한 안에서 확인하되 설정/계정/예산/결제 변경·원장 완료·계약 최종 확정·병합·DDL/배포/개방은 하지 않는다.


## 제안 7 남은 잠금 충돌 — 정본을 따르는 안

출처: 검수89e5ba9e·개발 총괄msg_9cda2bc87153, T277-17 R130 answered 원문/기준main754655d, R130에 연결된 r129-implementation-notes.md 55줄(SHA-256 b76621de0cbc87ed00858642f57e8f7a1bd703828ced93ddaf1f794daf5ef57e). 필요한 잠금 답/실제 root·purge/refresh/recipient 원본만 이 범위에 소비한다. R130의 xid/다른 작업 구현은 하지 않는다. [제안7 증거](evidence/T277-79-lock-canonical-inputs.json)에 소속·답한 시각·잠금 답 원문·source blob/hash·현재 문서 줄을 고정한다.

**선택안은 정본을 따르는 안**이다. DB.md 기존 §12.1의 rank/UUID/전체 root 선잠금 본문은 검수89e5ba9e와 바이트 동일하게 보존한다. 단일 도메인 순서는 **seller 범위 잠금(필요 시 root 단계 첫 잠금)→영향 root 전체(rank/UUID, 기존 order_items 포함)→Intake→line/source→아직 잡지 않은 종속 행**이다. root 앞 source 행 잠금은 철회했고 FK KEY SHARE보다 약하다는 경로별 대안 증명은 선택하지 않았다. R114/R116 등 회신 JSON은 당시 원문 그대로지만 현재 해석은 이 정본으로 대체한다.

| V1 사례/근거 | 현재 문서 계약·정상/음성 판단 | 미실행·후속 인수 |
| --- | --- | --- |
| seller 직렬화가 필요한 첫 승인/이름 추가/해제/수집·자동 적용 | 같은 seller 범위 잠금을 root 단계 첫 잠금으로 공유 후 기존 item 포함 전체 root rank/UUID, Intake→line/source→남은 종속 행. 모든 source가 필요하면 line/source 단계 | 같은 방식의 범위 잠금/실제 참여·행별 모드는 미구현, 현재 코드가 완료했다고 하지 않음 |
| source를 root 앞에서 FOR UPDATE/NO KEY UPDATE | 현재 허용안 아님·제안 철회. seller scope 잠금을 source 행 선잠금의 다른 이름으로 바꾸지 않음 | 제한 entry/권한·trace/race에서 잘못된 순서 차단·개방 금지 검증 |
| Intake 뒤 기존 order_items를 최초 잠금 | 거부 대상/미해소 시 개방 금지. 기존 item UUID를 root80 입력에 넣어 먼저 잠금 | owner/등록/폐기/자동·공개/발주/취소와 교차 경합. purge/refresh/recipient helper는 R130대로 유지 |
| 이미 잡은 item 재잠금·신규 INSERT | 같은 행 재잠금은 새 단계 아님. 미공개 신규 item/source/종속 INSERT와 기존 공개 행 구분, 신규로 위장 금지 | 새/기존 혼합·FK/지연 제약/수집 경합, 현재 물리 구현 없음 |
| root 선점 후 집합 재대조에서 새 root 발견 | line/source·종속 행 뒤 root를 추가하지 않고 정본 재열거/재시도. 최초 전제 달라지면 전체 무변경/재조회 | 실제 재시도/멱등 재생·공유 root 단일 증분·실패 rollback 후속 |
| 접수 INSERT·FK/actor 부모 잠금 | namespace 잠금/digest·원 결과 재생 논리는 보존. fk_186 sellers 지연 FK와 actor별 SELECT·public receipt guard/commit의 물리 잠금 기록을 별도 인수 | 논리 접수 순서로 domain DAG를 뒤집지 않음. 현재 코드 위치와 실제 모드/시점의 미완을 표에 표시 |
| 기획 병합판 | #90 최종938ec319/main20e70fdb SERVICE_SPEC/planning blob 동일·투영/hash 일치. 이전df2157c8와 연결 BR-007·관련 MAP/ORD 전이/사례 동일 | 전체 파일 차이인 발주 양식 누락값/고정값 두 문단과 service_spec hash만 구분. 이번 연결 계약의 새 의미로 추정하지 않음 |
| 기존 필수4건·모델 | C안/FK/이름 NULL shape·raw_name 테이블 간 trigger·API288d6a72 공백·기존 NFR/성능 착수 관문은 유지. 변경안 §2~5 바이트 보존 | 신규 DDL·앱/쿼리/transaction/fixture·CI·정본/helper/기획/위키 변경 없음 |

V1은 `python3 /tmp/t27779-lock-canonical-v1.py`로 R130 소속/답한 판·연결 원본/hash·기존 DB 정본 불변·현재5문서의 단일 순서/철회·기획 head/main/지정판·정상/음성·line 링크/scope를 대조한다. 저장소 필수 절차 `python3 scripts/ci/check-planning.py`, `python3 -m unittest -v scripts/ci/test_scope.py`, `git diff --check`의 결과와 미실행을 같은 증거에 둔다. 정적19항목 성공·로컬 링크99개 누락0, 작업 base 기획 검사·영향 판정7개·공백 검사 모두 종료0이다. 신규 모델의 실제 PG17 lock/race·성능·운영 실행 증거가 아니며 deadlock-free라고 하지 않는다.

#90 main 반영은 충족했다. 새 수정 head의 run/headSha·필수7잡·실제 단계는 push 뒤 PR/코디네이터 보고에서 별도 확인한다. 직전89e5ba9e run50309062731의 성공으로 대체하지 않는다. 남은 선행은 새 head CI7잡 실제성공·같은 head 개발 총괄 재검수·후속 구현 인수이며 원장 완료·병합·DDL/개방은 하지 않는다.
