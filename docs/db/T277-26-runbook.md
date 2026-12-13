# T277-26 보관 후속 migration 실행·복구 메모

작성: 데이터베이스 설계 · DB draft.6 §9·10.4 · 개발 총괄 R35(`msg_9d8575041403`) · 2026-12-14.
이 문서는 파일 인계이며 공유/운영 DB 실행 승인이 아니다. 운영 실행자는 오너 승인 뒤 DevOps다.

## 적용 범위와 개방 관문

첫 revision `20261213133000`과 보안 revision `20261213140000`을 보존하고 `20261213143000_order_retention.sql`을 추가한다. 최초 migration의 SHA-256은 `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939`, 보안 migration은 `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da`다. 새 파일 checksum·전체 파일 지문은 [검증 기록](T277-26-verification.md)의 증거에 연결한다.

| 경로 | DB 저장/실행 경계 | 개방 조건 |
| --- | --- | --- |
| 미확인 생성+168시간 | `so_discard_intake(id,'auto')`: 부모 잠금 뒤 fresh DB 시각·현재 상태 확인, TRN-INT-10·원 기한·목록 알림 outbox 원자 반영 | BE의 인증/tenant 전달·알림 소비·실제 통합 별도 |
| 입금 기한 초과 | 같은 함수의 `payment`: 정확히 `DB 시각 > payment_due_at`, 유효 폐기 시각은 원 `payment_due_at` | 확인된 결제대기는 생성7일 폐기의 대상이 아님 |
| 수동 폐기 | 같은 함수의 `manual`: 미도래 때 대표 user context와 DB 수용 시각 사용. 이미 미확인7일이 도래했으면 TRN-INT-10 원 기한/알림을 우선 적용 | API의 대표 인증·세션/대상 권한 확인 별도 |
| 폐기+720시간 / 주문 가림 | `so_purge_pii(kind,id)`: DB 민감 값 제거·`pii_db` 단계 완료, 주문은 TRN-ORD-32/33 | 객체 단계는 별도이며 이 반환만으로 전체 PII 파기를 완료 처리하지 않음 |
| 객체 원본/사본 | DB PII 제거 transaction의 파일 기준 고정 → `so_prepare_asset_purge` → 외부 작업 → `so_finish_asset_purge` | PII 완료 세대가 아니면 공개 준비 함수는 `55000`. private 준비 primitive는 owner만 실행. 실행자는 모든 버전·미완료 업로드·복제·캐시·로컬 임시본의 실제 삭제 결과를 확인. 이번 시험은 합성 결과 전달만 검증 |
| 기록5년 | 저장 시계와 `so_purge_record_primitive`를 검증하되 primitive는 owner 전용 | **T277-27의 공유 참조 분리·파기 증거 종료 계약 확정 전 기능 개방 차단**. cleanup의 공개 `so_purge_record`는 항상 `55000` |
| 탈퇴 전체30일 | `so_purge_account`는 항상 `55000` | GAP-11 효력 사건·재가입 귀속 및 T277-27 선행. 요청/완료/withdrawn_at을 효력으로 치환하지 않음 |

7일·30일 경로를 T277-27 때문에 함께 중지하지 않는다. 전체 기록 파기 primitive 시험 통과는 실제 전체 기록 파기 기능의 개방 승인이 아니다. 앱/cleanup에 owner 멤버십·BYPASSRLS·전체 DELETE·private primitive EXECUTE를 주지 않는다.

## 사전 점검

1. 대상 환경·승인 PR/head·DB revision·writer/worker revision·오너 승인·실행자·중단/복구 담당을 기록한다. 비밀 연결 문자열을 문서/명령 출력에 남기지 않는다.
2. 기존 [첫 migration runbook](first-migration-runbook.md)의 NOLOGIN/NOBYPASSRLS 역할 6개·소유자·기본 함수 ACL 조건을 확인한다. 실제 적용 이력은 `20261213133000`, `20261213140000`이어야 한다. 파일 checksum이 다르면 중단한다.
3. 아래 자료의 **건수/원인**을 조회한다. 원문 PII를 export하지 않는다: 폐기 intake의 최초 폐기 사건 수/전이/actor/판/occurred_at/recorded_at·입금 기한, 생성 시각, 이행 완료/중단 사건과 저장 시각, 종결 claim 사건, 가림 원 기한/실제 완료, 파일 소속·미완료 업로드·미분류 PII 파일, 미확인 외부 효과/활성 Job, 공유 응답/JSON.
4. 폐기 사건 누락·중복·시각/정책/상태 모순은 자동 보정하지 않는다. migration은 `55000`으로 중단한다. 기존 `(seller,domain,target,aggregate_version)` UNIQUE도 같은 판의 중복 사건을 거부한다. NULL 기준을 migration 시각으로 채우지 않는다.
5. 쓸 수 있는 복구 지점·최신 외부 원장·각 원래 파기 기한 D+168시간의 백업 잔존 상한을 DevOps가 검토한다. 실제 PITR/객체/백업 통합과 최신 외부 원장 검증은 이 PR에서 수행하지 않았다.

이관 뒤 아래처럼 미분류 PII 자산의 **건수만** 점검한다. 이런 행에는 기한을 추정하지 않으며 원본 소속 확인 전 기록 primitive도 차단한다.

```sql
SELECT count(*) FROM file_assets f
WHERE contains_pii AND deleted_at IS NULL
AND NOT EXISTS (SELECT 1 FROM asset_order_items a WHERE a.seller_id=f.seller_id AND a.asset_id=f.id)
AND NOT EXISTS (SELECT 1 FROM asset_intakes a WHERE a.seller_id=f.seller_id AND a.asset_id=f.id);
```

## 실행 순서·writer 호환

1. BE/DevOps가 해당 범위의 신규 수집/확인/결제/등록·PII 변경·claim/파일 writer를 drain한다. 구 writer를 계속 실행하는 온라인 이관으로 취급하지 않는다. 외부 쓰기 불명은 담당자에게 대조하고 자동 재전송하지 않는다.
2. 승인된 migrate 역할로 기존 `pnpm --filter @sellerorder/db db:migrate`를 실행한다. dbmate `--migration-lock --strict`와 한 transaction을 사용한다. `lock_timeout=5s`, `statement_timeout=60s`다. 잠금/시간 상한에 걸리면 재시도를 반복하지 말고 건수·lock/WAL/여유 용량과 변경 창을 재검토한다.
3. 생성 시각은 저장 generated 시계로, 폐기는 원 사건→최초 기준/event→정책판→기한 순서로 이관한다. intake는 UUID 순서 250개 단위 내부 배치, 주문은 seller+UUID 순서다. **배치 사이 commit은 없다.** 내부 마지막 UUID는 transaction 안의 checkpoint이며 내구 checkpoint는 migration revision 전체다. 실패/중단 시 모든 DDL·backfill·history가 rollback되고 같은 원 사건에서 처음부터 재시작한다. 대량 온라인 row 단위 재개를 구현했다고 주장하지 않는다.
4. DML 뒤 지연 제약 검사를 완료한 후 후속 DDL을 실행한다. `intakes`/`order_items` 등의 DDL lock이 writer와 직렬화된다. 원 사건/기준을 신규 writer 값으로 덮어쓰지 않는다. 이 순서와 대기 writer의 전환 후 원 시계 보존을 실제 두 연결로 검증했다.
5. dump·역할/테이블·열 ACL·함수 ACL/owner/search_path·기본 함수 ACL·migration checksum·Kysely 타입을 대조한다. `db:schema:check`, `db:types:check`, 기존 `db:verify`와 이 PR의 보관 전용 시험을 승인된 격리 환경에서 실행한다. `schema.sql`/보안 snapshot은 운영 DB에서 임의로 재기록하지 않는다.
6. 새 writer는 직접 폐기 UPDATE 대신 제한 함수를 소비한다. 구 writer의 폐기·기한 뒤 확인/결제/등록·폐기 후 주문 INSERT는 DB에서 거부된다. 일반 조회/변경 없는 metadata 갱신은 유지되지만 모든 구 writer의 호환을 보장하지 않는다. BE 소비 revision·계약과 실제 통합을 확인한 뒤 7일·30일 경로를 개방한다.

기한 후보는 tenant를 고정하고 `due_at,id` 순서로 제한 조회한다. 후보 선별 시각은 fresh DB 시각을 사용하고 실행 함수가 부모 잠금 뒤 다시 검사한다. 후보 SELECT 자체의 선점/스케줄러는 이 패키지의 구현 범위가 아니다. 중복 후보가 들어와도 최초 사건/outbox와 단계 identity를 재사용한다. 정확한 batch/rate·관측 창은 실환경 계측 후 DevOps/BE가 정한다.

## 제한 primitive의 참조 정리

`so_purge_record_primitive`는 owner만 실행할 수 있는 **격리 검증용 저장 primitive**다. 운영 실행 지시로 사용하지 않는다. 공개 gate를 임의 GUC·권한 변경·함수 직접 호출로 우회하지 않는다.

1. 별도 cleanup transaction에서 실행한다. 선행 지연 제약을 먼저 검사한 뒤 대상/정책/도래 기한을 검증하고 intake 또는 상품주문 부모를 잠근다. 미완성 앱 업무 쓰기와 같은 transaction으로 섞지 않는다.
2. 실제 FK catalog에서 자식의 폐쇄 집합을 만든다. 모든 대상이 포함된 빈 order/차수/intake batch·독립 Job/예외·단일 결과 receipt만 부모 집합에 추가한다. 공유 차수의 미도래 line·현재 상품/옵션/공급처 마스터는 남긴다.
3. 집합의 행을 안정 순서로 잠그고 미도래 주문 자식 흡수·등록 intake의 부분 행 귀속·활성/불명 효과·미분류 PII 자산·객체 단계·공유 JSON을 검사한다. source graph 밖의 비어 있지 않은 receipt 응답/outbox/share 본문이 같은 tenant에 있으면 **다른 업무의 본문일 수도 있어도** 추정 없이 `55000`으로 차단한다.
4. outbox/알림 전달→알림→상태 이력/회신/assignment/line 등 자식→이행/송장/claim/recipient/접수 자식→도래 item/intake→빈 order 등의 순서로 제거한다. 삭제 확인된 자산 metadata는 모든 FK 소비자가 집합에 있을 때만 제거한다.
5. 삭제 집합 내부의 기존 107개 FK는 키/tenant/DEFERRABLE을 유지하고 RESTRICT를 `NO ACTION`으로 바꿔 transaction 끝에서 순환 참조를 검사한다. CASCADE를 쓰지 않는다. 그 밖의 부모 FK는 유지한다. 불변 이력·동결 차수 DELETE 예외는 owner가 만든 현재 transaction의 정확한 임시 집합 안에서만 허용한다.
6. 강제 중간 실패/참조 검사 실패는 전체 statement/transaction rollback이다. 선점 실패·`55000`·대상 누락을 파기 성공으로 기록하지 않는다. 도래 대상이 남으면 **누락/기한 위반**으로 기록하고 T277-27/담당 계약의 후속 조치를 받는다. 미도래 공유 자식 보존과 도래 대상 잔존0을 서로 다른 항목으로 확인한다.

## 객체·재실행·복구

- DB PII 단계는 ciphertext 제거와 최소 `pii_db` 완료를 원자 반영한다. 파일 단계는 `pending/failed/completed`, 시도 수/제한 error code로 구분한다. 실패 시 locator를 보존하고 앱의 도래 파일 SELECT를 차단한다. NULL locator만으로 완료를 만들지 않는다. 함수의 외부 완료 인자는 실행자의 실제 삭제 결과 전달이며 DB가 외부 저장소를 확인한 것으로 보고하지 않는다.
- 같은 target+stage+기준시각+원 사건 identity의 단계를 재사용한다. 주문 PII의 identity는 정렬한 원 이행/claim 종결 사건 ID 해시이며 같은 기한의 다른 사건은 구분한다. 접수 원본과 고정 파일은 재사용하지 않는 단일 lifecycle ID를 쓴다. 늦은 실행·복원·파일 재시도는 원 due를 연장하지 않는다. 등록 접수 원본의 첫 PII 기한도 저장해 이후 주문 재취득과 분리한다.
- 첫 PII 처리 전의 파일 기한은 현재 원 사건/claim을 따른다. 열린 claim을 과거 저장 `delete_due_at`으로 우회하지 않는다. DB PII 제거와 파일 due/단계 고정은 같은 transaction이며 실패하면 함께 rollback한다. 고정 후 파일 원본/해시 교체와 새 대상 연결을 거부한다. 파일 생성 시각은 앱 INSERT 때 DB 시각이며 이후 변경할 수 없다.
- PII 재취득 때 현재 가림 기한은 새 claim 규칙으로 바뀔 수 있지만 최초 기록5년 시계/근거와 이미 고정된 파일 원 기한은 유지한다. BE는 수취인/첨부 파일을 포함한 현재 PII 세대와 membership을 함께 기록해야 한다. 가림 완료 뒤 새 파일만 붙여 세대가 불명인 주문은 `55000`이며 임의 TTL을 만들지 않는다. 이미 파기한 접수 원본의 늦게 발견된 사본은 저장된 원 기한을 따른다. 실제 BE/첨부 writer 통합은 미실행이다.
- 파기 전 실패는 writer를 닫은 채 원인 수정/원 자료 검토 뒤 같은 migration으로 재시작한다. 적용 완료 뒤 down은 항상 `55000`이다. 신 writer 전환 전이라도 확장 구조를 남기고 수정은 후속 migration으로 한다.
- 파기 뒤 기본 복구는 roll-forward다. schema down/앱 rollback이 삭제된 PII를 복구하지 않는다. 실제 restore는 오너 승인·DevOps 책임이며, 격리 복원→최신 외부 원장/epoch 대조→원래 due 기준 실제 재파기→객체/백업 잔존 상한·자격·외부 효과 검증 전 웹/다운로드/outbox/스케줄러를 개방하지 않는다.
- 이번 PG dump/restore 시험은 **합성 DB와 합성 비민감 ID 목록**만 사용했다. 복원된 PII를 실제 다시 제거했고, 공개 기록 gate는 닫힌 채 owner primitive의 만료 기록/자식 제거를 확인했다. 최신 외부 원장·실제 객체/실행기·PITR·D+7일 백업 잔존 통합 및 실환경 RPO/RTO는 미실행이다.
- 최소 증거에는 원문/이름/주소/원 주문 사실·금액을 복제하지 않는다. `retention_steps`와 외부 원장의 종료/정리 시각은 T277-27 관문이며 새 TTL이나 무기한 보존 정책을 발명하지 않는다. 이 미정 때문에 전체 기록 파기 기능을 계속 차단한다.

사후에는 원 사건/기한/정책판 보존, 처리 단계별 잔존 PII·객체 미완료, 참조 고아, 공유 미도래 자식, migration/type/security drift와 기능 gate를 확인한다. BE/API·객체·백업 실제 통합 및 개발 총괄의 검수/병합은 별도 결과다.

PG17 근거: [FK의 RESTRICT/NO ACTION](https://www.postgresql.org/docs/17/ddl-constraints.html#DDL-CONSTRAINTS-FK), [잠금 수명과 경합](https://www.postgresql.org/docs/17/explicit-locking.html). 시험 분포의 실행계획은 운영 성능 보장이 아니다.
