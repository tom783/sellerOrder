# T277-79 V1 정적 대조·검토 기록

본 것: [PR #86 최초 검토판 0834a4c](https://github.com/tom783/sellerOrder/commit/0834a4ceefb3a9a4a2e8d58530e65cee60a3604f) · base [#81 병합 ac2efdb](https://github.com/tom783/sellerOrder/commit/ac2efdbad3a214260686272da5108018274114d1) · 최초 관찰 2026-12-16 23:47 KST · R114/R115 및 기획 #87 지정판 추가 대조 2026-12-17.

판: 제안 2 · 주인: 데이터베이스 설계 · 검증 등급: **V1 지정 문서·제약 정적 대조** 유지.
최초 입력·R110~112는 [초안 1 입력 증거](evidence/T277-79-inputs.json), 최초 스키마 대조는 [초안 1 결과](evidence/T277-79-static-review.json)로 보존한다. 이번 회신/추가 정책·API 판과 정적 검사는 [초안 2 증거](evidence/T277-79-review-inputs.json)다. DB 실행 성공·최종 수렴 승인은 아니다.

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
| 추가 기획 #87 | [고정 SERVICE_SPEC](https://github.com/tom783/sellerOrder/blob/08dd634a6ff562becd585a15f4059ccc17d35e60/docs/SERVICE_SPEC.md)·같은 판 planning/index.json의 BR-007/TRN-MAP-05·07·08/SCN-MAP-06~08 직접 대조. head 08dd634a6ff562becd585a15f4059ccc17d35e60, 조회 시 OPEN·미병합. 작업 base와 달라졌으므로 승인 정책의 변경분을 별도 소비 |
| R114 지정 API | main 0dfacb5b0ee89cfdd94bc8c2d86a3ec05cb893ba의 draft.8 쓰기·#83 a1fd7158624715c2bf32f7643b3bc01b7c9e5c14의 draft.10 §16 읽기. 지정 파일 blob/hash를 초안 2 증거에 고정. #83은 OPEN이며 최신 head가 달라도 R114 입력으로 바꿔치기하지 않음 |

DB.md 머리말의 “고정 기획 main 미반영” 문구는 위 병합 사실에 맞춰 정리했다. 기존 draft.14의 조회 의미는 유지하고, draft.15 §17과 변경안은 제안/검토 대기로 구분했다.

## 현 제약의 정적 대조

| 지정 schema 근거 | 확인된 사실 | 설계에 미치는 영향 |
| --- | --- | --- |
| `mapping_rules` table | external_product_id NOT NULL/C, listing_id NOT NULL, option_text_exact NOT NULL/C, 양수 배수·revision | ID 없는 K를 저장할 수 없고 공통 규칙 자체가 listing 하나에 묶임 |
| `mapping_exact_active` | 활성 seller/source/external ID/option exact UNIQUE | 동일 K 활성 rule을 listing마다 복제할 수 없음 |
| `fk_273`, `fk_276`, `fk_277` | 각각 rule→source/listing, 주문→source/listing, 주문→rule/listing/판매 옵션 일치 | 단일 rule을 다른 listing 주문에 그대로 대입 불가. C안은 기존 복합 FK 보장 유지 |
| `sales_listings` table | external_product_id/product_name_raw/option_text_raw에 명시 COLLATE 없음·PG17 기본 text 상속 | 기본 deterministic `=`/UNIQUE의 바이트 정확값 동치는 성립. 명시 C 부재를 동치 결함으로 설명한 초안 1 정정. cursor·정렬·범위·tie-break의 명시 C 필수, 원문 열 전환은 선택 |
| `mapping_rules_immutable_snapshot`·`so_snapshot_immutable` | retired_at/updated_at 이외의 승인판 변경 금지 | 기존 rule을 다른 listing/옵션으로 UPDATE하여 이관하지 않음 |
| 공개 주문서·mutation 함수 | `so_form_selection_guard`, `so_public_line_guard`, `so_domain_integrity`, `so_mutation_targets/so_mutation_propagate`가 listing별 현재 rule·승인판/영향 root를 소비 | child 단일성·정책상 퇴역/보류 처리·잠금/중복 증분을 후속 실제 시험에 포함 |

## V1 정상·음성 수용 대조표

아래의 “기대”는 기획/제안의 논리 대조다. 실제 SQL·제약 거부·race·성능 시험은 이 워커에서 미실행이다. P1~P3 정책 답은 #87로 확정됐지만 아직 main 미반영·API 재검토/최종 수렴 전이다.

| 사례 | 조회/저장·주문 기대 | 현행→C안·판정 |
| --- | --- | --- |
| 같은 seller/source·외부 ID·옵션, listing A/B·각 주문 존재 | 표시줄 1, 승인 parent 1, child A/B 2, 주문은 각각 자신의 child 참조 | 현행 UNIQUE+fk_277 미충족, 제안 §3~4가 대응 |
| 외부 ID NULL·같은 상품명/옵션·다른 자체 key 2개 | 표시줄 1, raw_name parent 1·child 2, 주문마다 올바른 child | 현행 NOT NULL/원문 규칙 부재, C안 shape+부분 UNIQUE 제안 |
| 승인 뒤 같은 K·승인 이름 근거와 일치하는 신규 listing C/주문 | 현재 parent·입증된 불변 이름 snapshot을 검사하고 C child 확보·주문 C가 참조. 새 사람 승인·parent 복제 없음 | 현행 미충족. 생성 origin/근거 검사를 제안하며 자동 child로 승인 이름 집합을 넓히지 않음. 최종 수렴 전 자동 생성 닫힘 |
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
| ID·옵션 동일, 새 listing 상품명만 다름 | 승인 당시 frozen 근거와 다르면 자동 중지·재확인필요/새 주문 매칭 필요·기존 연결 유지·기발주 불변 | P2·TRN-MAP-05/SCN-MAP-07. 현재 대표행/이관 시점 이름을 과거 근거로 쓰지 않음 |
| 기존 listing 이름 A→B, 같은 parent의 다른 listing에 B가 이미 승인됨 | 자신의 승인판 A와 비교하므로 변경 중지. 다른 listing 근거를 빌려 자동 승계하지 않음 | P2 snapshot 집합 기술안의 음성 사례·한정 재검토 대상 |
| ID 없는 경로에서 이름/옵션 정확값 변경 | 새 K의 발견됨 줄+이전 연결 제안, 이전 규칙 자동 적용 없음 | P2의 ID 없음 분기, exact 키/표시줄 동치 유지 |
| 같은 K를 동시에 같은/다른 옵션으로 승인 | 활성 승인 1, 현재 listing child 1. stale 승인 충돌/전체 무변경 | source 잠금+UNIQUE+CAS 제안. 실제 race 미검증 |
| 표시줄 조회 뒤 새 구성원 추가/원문 변경 | 구성 집합 재검사, 예상 밖 행을 조용히 포함하거나 누락하지 않음 | 집합 변경 시 무변경 충돌 제안, API 표현/잠금 순서 수렴 대기 |
| commit 전 중간 실패 또는 commit 뒤 응답 유실·구성 변경 후 재시도 | 업무/receipt 전체 rollback 또는 현재 권한에서 원 승인/적용판 결과 재생. 최신 Listing·낡은 CAS로 재거절/결과 변경 없음 | R114 receipt 잠금/digest·원 정제 참조 조건 반영. 실제 race/transaction 시험 후속 |
| 기발주/동결 이행 및 공개 주문서의 옛 고정 선택판 | 새 승인으로 snapshot/UUID 소급 교체 없음 | 공개 제출의 옛 선택판 변경 감지는 유지. 소비자 시험 후속 |
| legacy 승인 당시 이름 근거 없음·한 listing 다중 활성 | 이름을 지어내지 않음·자동 적용 차단, 중복은 자동 병합 없이 이관 중단 | 실제 데이터 미조사. 보존 backfill/재시작/중단 시험 후속 |
| `applyFuture=false` 또는 한 listing만 해제 요청 | 1단계 false/개별 해제는 허용하지 않음. true로 몰래 바꾸지 않고 API 제거/true 고정·구 client 거부/전환 수렴 필요 | P3·SCN-MAP-08. listing별 제외/별도 미래 적용 열 없음. 기존 단일 응답 의미의 무단 확대 금지 |
| 줄 전체 해제 뒤 같은 K 신규 listing/주문 | parent/현재 child 전체 퇴역, 과거 주문 참조·기발주 보존. 이후 자동 child/연결 없이 연결 필요 | P3·TRN-MAP-07. 해제 writer/자동 생성은 API 재검토·최종 수렴 전 닫힘 |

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

추가한 문서/증거를 포함한 영향 판정은 code/server/local/contract=false다. CI의 문서 분기는 코드 lint/typecheck/unit/integration/build/e2e 실제 단계를 생략할 수 있다. 로컬 Node는 v24.13.0이며 프로젝트 요구 Node >=26.15 <27의 앱 시험 환경을 충족한다고 하지 않는다. 이번에는 정적 Python·문서 lint만 실행했다. 실제 PG17 구축·DDL/migration/backfill·데이터 조사/변경·RLS/FK 음성 실행·경합·성능·운영 적용·앱 HTTP는 미실행이다.

## 승인과 후속 경계

이번 변경은 DB.md 머리말/§3.2 인계/§17과 docs/db 문서·증거로 한정한다. API.md/OpenAPI·repository/query/transaction·seed/fixture·schema/DDL/migration·CI는 변경하지 않았다. 정책 원본·다른 주인 위키도 바꾸지 않았다.

R114/R115와 #87의 반영·두 번째 API 한정 검토안·후속 카드는 [협의 인계](T277-79-mapping-handoff.md)에 있다. R114는 이전 0834a4c의 조건부 동의, R115는 같은 판 방향 유지/수정 조건이다. #87을 소비한 API 한정 회신 및 #87 main 반영 확인 뒤 모든 조건이 반영된 같은 head로 개발 총괄 최종 검수해야 한다. 그 전 계약 결론/후속 범위 확정·원장 완료·의존 구현·해제 writer/자동 child 생성 개방은 하지 않는다.

## 제안 2의 수정 조건별 정적 대조

| 조건·출처 | 이번 결과·실행 경계 |
| --- | --- |
| R115 D안 | 새 표 없는 EXCLUDE/btree_gist 대안을 비교하고 listing과 독립된 공통 승인 수명주기 부재로 기각. SQL/extension 도입 없음 |
| R115 fk_277/shape | fk_277 유지·retire 새 판·퇴역 parent를 과거 FK 조건으로 쓰지 않음·NOT VALID→기존 검증→VALIDATE 명시 |
| R115 collation | PG17 [CREATE DATABASE](https://www.postgresql.org/docs/17/sql-createdatabase.html)·[CREATE COLLATION](https://www.postgresql.org/docs/17/sql-createcollation.html)·[deterministic 설명](https://www.postgresql.org/docs/17/collation.html#COLLATION-NONDETERMINISTIC) 대조. 기본 text의 정확 동치는 유지되고 명시 C는 cursor/정렬/범위/tie-break에 필수. 열 전환은 선택 |
| 리뷰어 시험/이 워커 | R115 리뷰어가 임시 PG17.12 ABC≠abc·감귤≠감 귤 시험을 보고함. 이 워커는 공식 문서만 대조했고 PG17·운영 시험 직접 실행 없음 |
| R115 시험 체인/변이·보안 | 후속 카드에 V2 사유(저장 관계/공개 타입·권한/파기 graph 변경), db:verify·db:verify:migrations·retention suite 연결과 같은 head CI 실제 시험 실행 수 확인을 명시. UNIQUE/CHECK/복합 FK/생성 일치 trigger별 유일 방어 표적 변이·복원 정상·schema-security/ACL/파기 FK graph를 추가. 이번에는 시험/CI 파일 수정 없음 |
| R115 P3 보류의 최신 대체 | #87 및 개발 총괄 전달로 보류 해제. parent 퇴역=줄 전체 해제, 항상 규칙 저장, 개별 제외/미래 적용 여부 열 없음. 새 정책을 소비한 API 검토/최종 수렴 전 해제·자동 생성 닫힘은 유지 |
| R114 FK/API 경계 | source/판매 옵션을 parent가 각각 같은 seller로 참조하도록 정정. 읽기 표시줄 ID를 capability로 사용하지 않고 기존 단일 응답을 그룹 의미로 확대하지 않음. false·단일 해제와 #87의 호환 공백/후속 API author 수렴을 기록 |
| R114 잠금/멱등 | receipt 잠금 먼저·최초만 source ID순·전체 root rank/UUID 선잠금·원 결과판 재생을 반영. source 별도 계층/직접 DML·FK 잠금까지 전체 순서의 최종 검토는 남음 |
| R114 실제 소비자 | 고정 main 앱 직접 rule reader/writer 없음은 리뷰어 조사로 구분. DB guard·mutation, 지정 public-order/concurrency/g09/supply-cost fixture·생성 타입을 실제 후속 전환 목록에 연결 |
| 추가 정책의 지정판 검사 | #87 원장→SERVICE_SPEC 투영/hash와 TRN/SCN 원문, 지정 API 파일/스키마 바이트·입력판 hash 대조를 초안 2 증거로 보존. 정책 파일은 작업 브랜치에서 수정하지 않음 |
| 제안 2 로컬 절차 | `python3 /tmp/t27779-review-v1.py`로 지정판·원장 답·#87 투영/hash·수정 조건 14항목·문서 scope를 대조. `python3 scripts/ci/check-planning.py`는 작업 base 원장/부록 일치도 별도로 확인. `git diff --check` 성공. 모두 V1이며 정책/DDL/CI 파일 변경 없음 |

초안 1 head 0834a4c의 [CI run 49825947733](https://github.com/tom783/sellerOrder/actions/runs/49825947733)은 이 워커가 head 일치·7잡 success와 integration의 db:verify/db:verify:migrations skipped를 직접 재조회했다. 새 문서 head CI 결과와 구분한다. 이번 V1은 문서·제약만의 대조이며 후속 카드에 요구한 실제 DB 시험을 실행한 것이 아니다.
