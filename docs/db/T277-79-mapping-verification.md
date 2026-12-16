# T277-79 V1 정적 대조·검토 기록

본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-79-mapping-contract@tom783/T277-79-mapping-contract:ac2efdb(clean)` · 최초 관찰 2026-12-16 23:47 KST · 지정 기획 #77/DB #81/schema 1810f11 · 이후 이 브랜치의 문서 수정만 검토.

판: 제안 1 · 주인: 데이터베이스 설계 · 검증 등급: **V1 지정 문서·제약 정적 대조**.
검토 입력·원장 답 원문은 [입력 증거 JSON](evidence/T277-79-inputs.json), 스키마 검사 결과·범위 판정은 [정적 대조 JSON](evidence/T277-79-static-review.json)이다. 제안 자체의 DB 실행 성공·수렴 승인은 아니다.

## 지정판과 base provenance

| 대상 | 고정판·확인 결과 |
| --- | --- |
| 작업 base | `ac2efdbad3a214260686272da5108018274114d1`, `tom783/T277-79-mapping-contract`, 최초 clean. 원본 체크아웃/main 수정 없음 |
| R110 기획 | PR [#77](https://github.com/tom783/sellerOrder/pull/77), head `e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256`, merge `bdd5e3b5d8e515d587f9dd90b45284e74168157f`. SERVICE_SPEC.md·planning/index.json은 base와 바이트 동일 |
| R111·T277-75 | PR [#81](https://github.com/tom783/sellerOrder/pull/81), head `1e42442fe28c33a9417a6bcff8cdd529c00542f5`, merge=작업 base. DB draft.14 파일은 base와 바이트 동일. API 답은 당시 비교판 d69b546을 제시했지만 그 판을 현재 최종 API 승인으로 사용하지 않음 |
| R112 승인 근거 | [개발 총괄 병합 전 정적 검수](https://github.com/tom783/sellerOrder/pull/81#issuecomment-7774590987). 두 PR의 MERGED/head/merge commit을 `gh pr view`로 재조회. 조회 문서 검수·실제 DB/앱 미실행·이번 후속 범위를 구분 |
| 지정 schema | `1810f1103fc046dedfe3054a8aa3c711717239b8:packages/db/schema.sql` = base = 작업 파일. Git blob `c0c267c2e297ce28dec57b893fa3a8c23d9e540b`, SHA-256은 입력 JSON. 최신 파일만 보고 지정판 생략하지 않음 |
| 원문 답 | 원장 `T277-75` R110/R111/R112 answered 원문·시각을 읽기 전용으로 확보. 원장 상태 변경·신규 카드/질문 생성·완료 처리 없음 |

DB.md 머리말의 “고정 기획 main 미반영” 문구는 위 병합 사실에 맞춰 정리했다. 기존 draft.14의 조회 의미는 유지하고, draft.15 §17과 변경안은 제안/검토 대기로 구분했다.

## 현 제약의 정적 대조

| 지정 schema 근거 | 확인된 사실 | 설계에 미치는 영향 |
| --- | --- | --- |
| `mapping_rules` table | external_product_id NOT NULL/C, listing_id NOT NULL, option_text_exact NOT NULL/C, 양수 배수·revision | ID 없는 K를 저장할 수 없고 공통 규칙 자체가 listing 하나에 묶임 |
| `mapping_exact_active` | 활성 seller/source/external ID/option exact UNIQUE | 동일 K 활성 rule을 listing마다 복제할 수 없음 |
| `fk_273`, `fk_276`, `fk_277` | 각각 rule→source/listing, 주문→source/listing, 주문→rule/listing/판매 옵션 일치 | 단일 rule을 다른 listing 주문에 그대로 대입 불가. C안은 기존 복합 FK 보장 유지 |
| `sales_listings` table | external_product_id/product_name_raw/option_text_raw에 명시 COLLATE 없음 | DB default collation 미조사. 정확값 동치를 보장할 저장·조회 비교 일치가 후속에 필요 |
| `mapping_rules_immutable_snapshot`·`so_snapshot_immutable` | retired_at/updated_at 이외의 승인판 변경 금지 | 기존 rule을 다른 listing/옵션으로 UPDATE하여 이관하지 않음 |
| 공개 주문서·mutation 함수 | `so_form_selection_guard`, `so_public_line_guard`, `so_domain_integrity`, `so_mutation_targets/so_mutation_propagate`가 listing별 현재 rule·승인판/영향 root를 소비 | child 단일성·정책상 퇴역/보류 처리·잠금/중복 증분을 후속 실제 시험에 포함 |

## V1 정상·음성 수용 대조표

아래의 “기대”는 기획/제안의 논리 대조다. 실제 SQL·제약 거부·race·성능 시험은 모두 미실행이다. P1~P3는 미확정으로 남긴다.

| 사례 | 조회/저장·주문 기대 | 현행→C안·판정 |
| --- | --- | --- |
| 같은 seller/source·외부 ID·옵션, listing A/B·각 주문 존재 | 표시줄 1, 승인 parent 1, child A/B 2, 주문은 각각 자신의 child 참조 | 현행 UNIQUE+fk_277 미충족, 제안 §3~4가 대응 |
| 외부 ID NULL·같은 상품명/옵션·다른 자체 key 2개 | 표시줄 1, raw_name parent 1·child 2, 주문마다 올바른 child | 현행 NOT NULL/원문 규칙 부재, C안 shape+부분 UNIQUE 제안 |
| 승인 뒤 같은 K의 신규 listing C 및 신규 주문 | 현재 parent를 찾아 C child를 확보·주문 C가 참조. 새 사람 승인·parent 복제 없음 | 현행 미충족, 제안 §6. 변경 중지 조건은 유지 |
| 외부 ID 문자열 `감귤` vs ID NULL·상품명 `감귤` | 같은 옵션이어도 2줄·다른 parent 영역 | discriminator+shape로 문자열 충돌 분리 |
| 상품명 `ABC`/`abc`, `감귤`/`감 귤`(ID 없음) | 각각 2줄·서로 다른 승인 K | 정규화 금지·C 비교 제안 |
| 옵션 `블랙/L`/`블랙 / L`, `L`/`l`, `''`/공백 | 모두 서로 다른 정확값. 빈 옵션끼리는 같음 | 같은 비교를 그룹/UNIQUE/조회/자동 적용이 공유해야 함 |
| Unicode 조합 형태가 다른 원문 | byte 원문이 다르면 별개, 임의 NFC/NFD 변환 없음 | 저장 비교 제안. 실제 DB collation 시험은 후속 |
| 같은 K 발견됨/제안있음/연결됨/재확인필요 4행 | 조회 1줄. 처리 대상 4행 전체. 옵션 변경 전 기존 연결 확인 범위 필요 | 조회 의미 확정, 덮기 여부 P1 미정·부분 연결/자동 덮기 금지 |
| 재확인필요만 또는 연결됨+재확인필요만 | 연결 필요 수 0. 기존 상품 아래 할 일 유지 | parent/child 수로 연결 필요 수를 대신하면 안 됨 |
| 같은 label·다른 source 또는 다른 seller | 서로 다른 K. 다른 seller는 권한 집합에서 제외 | parent/child/주문 복합 FK+RLS 제안/기존 보장 유지 |
| 주문 A가 B listing child 또는 다른 옵션/배수 parent를 참조 | 관계 불일치 거부, 단순 UUID 존재 확인만으로 통과 불가 | fk_277 유지+parent 복합 FK. 실제 음성 INSERT는 후속 |
| rule 참조가 있으나 listing/option이 NULL | 부분 NULL로 FK 검사를 우회하지 않음 | nullable shape CHECK 추가 제안. 기존 데이터 먼저 조사 |
| 기존 listing의 상품명/옵션/판매상태 변화 | 과거 주문 참조 보존·재확인 중지, 새 원문에 기존판 자동 승계 금지 | 변경 guard 유지. 외부 ID 동일·새 listing 상품명 다름은 P2 답 필요 |
| 같은 K를 동시에 같은/다른 옵션으로 승인 | 활성 승인 1, 현재 listing child 1. stale 승인 충돌/전체 무변경 | source 잠금+UNIQUE+CAS 제안. 실제 race 미검증 |
| 표시줄 조회 뒤 새 구성원 추가/원문 변경 | 구성 집합 재검사, 예상 밖 행을 조용히 포함하거나 누락하지 않음 | 집합 변경 시 무변경 충돌 제안, API 표현/잠금 순서 수렴 대기 |
| commit 전 중간 실패 또는 commit 뒤 응답 유실·재시도 | 전부 rollback 또는 기존 receipt 재생, 승인/사건/증분 중복 없음 | DB-TX-01 계승·실제 BE/DB transaction 시험 후속 |
| 기발주/동결 이행 및 공개 주문서의 옛 고정 선택판 | 새 승인으로 snapshot/UUID 소급 교체 없음 | 공개 제출의 옛 선택판 변경 감지는 유지. 소비자 시험 후속 |
| legacy 승인 당시 이름 근거 없음·한 listing 다중 활성 | 이름을 지어내지 않음·자동 적용 차단, 중복은 자동 병합 없이 이관 중단 | 실제 데이터 미조사. 보존 backfill/재시작/중단 시험 후속 |
| `applyFuture=false` 또는 한 listing 연결 해제 | 미래 승인 유지/퇴역과 형제 listing 영향은 정책 답 후 확정 | P3 미정. API 필드 존재만으로 새 정책 추론하지 않음 |

## 실행한 로컬 절차·미실행

| 명령·검사 출처 | 결과·한계 |
| --- | --- |
| `bash ~/.agents/skills/work-protocol/scripts/provenance.sh .` | 최초 clean/base·CI 링크 확인. 이 base CI를 이번 문서 head CI로 주장하지 않음 |
| `git ls-tree HEAD packages/db/schema.sql` 및 지정판 `git ls-tree 1810f11 packages/db/schema.sql`·바이트/SHA 비교 | 같은 blob·동일 바이트. 입력 JSON으로 보존 |
| 지정판 `git show` 및 원장 답/PR77·81/R112 comment 읽기 | 위 표와 입력 JSON에 고정. 최신 스키마만 비교하지 않음 |
| `python3 /tmp/t27779-static-review.py` | 지정/base/승인 파일 동일·현 제약 10개·변경 경로 허용·문서 scope 정적 확인. 결과 JSON에 보존. 이 일회성 조사 도구는 제품/DB 시험이 아님 |
| `python3 -m unittest -v scripts/ci/test_scope.py` | 저장소 영향 판정 회귀 7개 성공 |
| `python3 scripts/ci/check-planning.py` | 기획 원장/투영 부록/원본 hash 일치, 파일 변경 없음 |
| `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal` | exit 0·14 warnings. API 파일은 base와 동일, 경로 모호성·조건부 required·2XX 응답·미사용 schema 등 기존 경고. API 자체 수정/승인으로 판정하지 않음 |
| `git diff --check` | 공백 오류 없음 |
| `~/.orca/work/work project wiki-flush sellerOrder --into <작업 공간>` | 대기 0줄. T277-75 DB 완료 줄은 원장에 12/16 23:48:59 KST 다른 작업 공간 `T277-73-work-shell`로 flush된 기록이 있어 이번 PR에 도구로 재수록되지 않음. `wiki/log.md` 직접 편집 없음. 코디네이터가 기존 반영 PR/소유를 확인할 잔여 |

추가한 문서/증거를 포함한 영향 판정은 code/server/local/contract=false다. CI의 문서 분기는 코드 lint/typecheck/unit/integration/build/e2e 실제 단계를 생략할 수 있다. 로컬 Node는 v24.13.0이며 프로젝트 요구 Node >=26.15 <27의 앱 시험 환경을 충족한다고 하지 않는다. 이번에는 정적 Python·문서 lint만 실행했다. 실제 PG17 구축·DDL/migration/backfill·데이터 조사/변경·RLS/FK 음성 실행·경합·성능·운영 적용·앱 HTTP는 미실행이다.

## 승인과 후속 경계

이번 변경은 DB.md 머리말/§3.2 인계/§17과 docs/db 문서·증거로 한정한다. API.md/OpenAPI·repository/query/transaction·seed/fixture·schema/DDL/migration·CI는 변경하지 않았다. 정책 원본·다른 주인 위키도 바꾸지 않았다.

API/BE·개발 총괄 질문과 구체 후속 구현 카드는 [협의 인계](T277-79-mapping-handoff.md)에 있다. 현재 승인한 회신은 T277-75 조회 계약의 R110~112이며 T277-79 C안·P1~P3의 회신은 아직 없다. 개발 총괄 검수·기획 판·조건을 같은 head에 연결할 때까지 계약 결론/후속 범위 확정·원장 완료를 하지 않는다.
