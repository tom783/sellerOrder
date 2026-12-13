# T277-34 R59/R60 작은 DB 후속 검증 기록

출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-34-account-lifecycle` · 브랜치 `tom783/T277-34-r59-r60` · 고정 main `99aa982a496d1758a3ce2b0c4bfd7fb9b076bebb`. 최종 source/검사·CI의 상태는 아래에서 구분한다.

## 범위·입력

R61의 작은 PR 우선 조건에 따라 R59/R60의 guard·시험·BE 책임 문서만 반영한다. 기존 G11 검토안/입력과 초안 커밋은 `tom783/T277-34-account-lifecycle`의 `d1517260023a32ff45a23c39696e59ec6fdb81dd`에 보존한다. 같은 워크트리에서 고정 main 기반 새 작업 브랜치로 통상 전환했으며 reset/강제 push/새 워크트리·워커는 사용하지 않았다. 이 PR diff에 미구현 G11 모델을 포함하지 않는다.

[입력 증거](evidence/T277-34-r59-inputs.json)에 고정 기획 SHA-256·R60 전이6개·R59 원문과 기존 migration5개 checksum을 기록했다. R59 comment7679942232의 updated_at은2026-12-13T20:38:43Z로 고정 인계와 일치한다. R60은 이전 run 전송 뒤 매칭필요로 돌아오는 승인 경로가 없고, 같은 seller/item 어느 run의 전송/전달/발송 이력도 없어야 한다고 확정했다. 새 기획/HTTP 오류·다른 G09·G11 모델은 만들지 않는다.

## R59 1~7 대응

| 원문 번호 | 실제 변경 | 실제 결과/확인 범위 |
| --- | --- | --- |
| 1 전송 부정 자료의 aggregate_version0 | verify-r58.ts의 current_send는 기존 ORD02 v1과 겹치지 않는 양수 v2 이력과 직접 과거 v3를 구성. CHECK/UNIQUE/FK를 먼저 검증하고 user trigger 복원 | V1-02/03에서 named 전송 이력 guard23514에 도달. 다른 CHECK 거부를 성공으로 세지 않음 |
| 2 다른 seller CAN01 | 같은 transaction에서 다른 seller의 CAN01+정상 ORD34를 생성하고 그 transaction_id/건수를 확인한 뒤 대상 seller의 근거 없는 ORD34 실행 | V1-02/03의 `같은 transaction의 다른 seller CAN01`은 목표 guard 이름/23514/정확 메시지 확인 |
| 3 SQLSTATE만 검사 | 부정16건 모두 정확 code/message, PL/pgSQL where의 함수 이름 또는 FK constraint 이름 검사. 필요한 constraint를 명시 flush해 목표 guard 도달 확인 | 목표 so_unmatched_cancel_event 거부10건, 기존 guard5건·tenant FK1건을 구분. 범용 코드 목록으로 완화하지 않음 |
| 4 CAN01 원 시각 | 새 후속 migration의 guard가 ce.occurred_at=NEW.occurred_at 검사. 기존 R51이 NEW.occurred_at=stopped_at 검사 | 정상 channel/fallback commit과, CAN01만 다른 시각/stop만 다른 시각 부정 시험 통과 |
| 5/R60 모든 run | 같은 seller/item 모든 fulfillment와 전송/발송 사건·delivered_at·dispatched_confirmed_at을 조회 | 현재 run 전송·이전 run 전송/차수전달/발송4건 named guard 거부, 다른 item/seller 이력2건 정상 비간섭 |
| 6 system 신뢰 | DB.md §12.8·migration 주석·runbook에 문자열≠인증, 시스템 요청/권한·직전 외부 사실·root/동결 batch 선잠금은 BE라고 명시 | 실제 app 역할로 저장 검사. 외부 진위·BE 잠금/HTTP 통합이 검증됐다고 보고하지 않음 |
| 7 down 메시지 | verify-migrations.ts의 빈/데이터 있는 최신 down에 `(55000)`과 `매칭 전 취소 근거 보강은 roll-forward만 허용`을 모두 요구 | 최종 V2의 clean/초기판 upgrade 경로에서 실행 예정. 현재 이 항목의 실제 down 시험은 미실행 |

R60 직접 과거 자료는 정상 승인 그래프로 만들 수 없는 조합이다. 격리 DB의 과거 구성에만 USER trigger를 잠시 중지하고 CHECK/UNIQUE/FK를 유지·flush한다. 모든 trigger의 전후 catalog 상태를 비교해 복원한 다음 **실제 app 역할**에서 새 ORD34와 목표 constraint를 실행한다. 런타임/운영에서 쓰는 진입점·fixture가 아니다.

## 실제 V1

- [V1-01 로그](evidence/T277-34-r59-v1-01.log) / [명령 원문](evidence/T277-34-r59-v1-01.json): 정상 commit 뒤 사건 누락 시험이 R51 guard에 먼저 걸려 기대 guard 단정이 실패했다. 코드/DB 거부를 숨기지 않았고 이 실행을 통과로 세지 않았다.
- 수정: 사건 누락은 fulfillment_event, typed 출처 누락은 terminal_integrity_event를 명시 검사해 각 목적의 함수/메시지를 검증한다. SQL의 거부 조건은 낮추지 않았다.
- [V1-02 로그](evidence/T277-34-r59-v1-02.log) / [명령 원문](evidence/T277-34-r59-v1-02.json): PG17.12 전용 `/tmp` socket·TCP 없음, 신규6개 적용·정상4/부정16(목표 guard10) 통과. 실제 catalog에서 schema/security snapshot 기록, Kysely 타입 차이0.
- [V1-03 로그](evidence/T277-34-r59-v1-03.log) / [명령 원문](evidence/T277-34-r59-v1-03.json): 신규 direct 시험에 더해 **직전5→6 upgrade**·기존 파일5개 hash·사실/모든 기존 함수 OID/ACL/owner/search_path·기존 deferred trigger/전이·재실행·schema/type 대조 통과.
- 변경 스크립트 ESLint·DB typecheck 및 git diff 공백 검사 통과. 실행 source 파일 SHA는 각 로그 첫머리의 작업중 바이트와 구분해 남겼다. 도구는 Node26.15.0·pnpm12.29.0·PG/pg_dump17.12·dbmate2.39.0, 기존/운영 클러스터는 사용하지 않았다.

## 최종 V2·CI 상태

현재 최종 V2와 원격 CI는 **미실행**이다. 최종 source를 커밋으로 고정한 뒤 다음을 한 V2 묶음으로 수행할 계획이며, 결과와 실제 run headSha 링크를 이 절에 추가한다. 같은 사유 로컬 V2 재실행 상한2회를 유지한다.

검사 대상은 패키지의 전체 db:verify:migrations(clean·drift·down·기존 업그레이드·새 직전5 upgrade)·db:verify·retention:suite·초기판 --from-initial·schema/types, root lint/typecheck/unit/build, 실제 격리 BE integration/contract 소비자 회귀다. 전용 합성 DB/소켓만 사용한다. DB snapshot과 해당 head 필수 CI가 모두 녹색인지 별도로 확인한다. 운영 migrate/이미지·외부 판매처/카카오·실제 시스템 요청·연락처 키·파기·백업/물리 잔존·G11 기능은 미실행이다.

## 남은 일·인수 경계

이 작은 PR의 CI/검수용 ready 뒤 조정자가 main 병합을 확인하고 같은 워커에 새 입력을 지정한다. 그 뒤 R61 조건의 G11 구현/별도 PR을 진행한다. 이 ready 보고나 작은 PR 병합으로 T277-34/항목301을 닫지 않는다. T277-27/29와 전체 파기55000·실제 전체 파기 전 재가입 차단은 유지한다. [적용·중단/roll-forward 인계](T277-34-r59-runbook.md)를 따른다.

핵심 가치 점검: 상품/옵션/판매처 소유/화면·금액 정의를 바꾸지 않았고, 같은 상품주문 경계의 저장된 사실만 대조한다. 새 가상 상품·새 EXC/기간·재가입 우회를 만들지 않았다.
