본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-26-retention-migration` · `tom783/T277-26-retention-migration` · 시작 main `162466cac20db076fe081d3f408e4e7d97b3834b`, V2 전 CI PR #11 포함 main `ecbc6c8d327cec19eaa265aa70261467ce3d73a2`로 fast-forward, V2 뒤 main `52dc400`을 `5efb739`로 통합(DB 입력 불변) · PostgreSQL 17.12 · 2026-12-14 KST.

# T277-26 주문 보관·파기 후속 DB 검증

## 승인 입력과 인수 경계

| 입력 | 고정 근거 |
| --- | --- |
| 최초 스키마 PR #6 | head `b2b61a90b8ed10f03746a6a63c419f5587d7f50a`, merge `69c927cd085e07862e12638eabb224779e4d9c07` |
| DB draft.6 PR #9 | head `39c1b2dfba34292514e32b6640624b641d7f14e9`, merge `4902eeed61c8445061ebdae7062591fdd267e719`, 승인 DB.md SHA-256 `3d47bace18f4c69c4d8b2abdde99afee6df921e1f9083ca67126135bf4cfaa68` |
| 보안 보강 PR #12 | head `36d102360a2a738d07c4b5a3120bf059ad3d5c40`, merge `162466cac20db076fe081d3f408e4e7d97b3834b` |
| 원 기획/분리 승인 | PR #4 merge `0776dbd003daa893ecd7e5cfa9039e180c916485`, BR-009 판2·DEC-035·R31 |
| 제한 인수 승인 | R35 `msg_9d8575041403`, 조정자 전달 `msg_4d9e07b14173`: 명시 FK로 분리 가능한 primitive와 불명 경로의 `55000` 차단을 T277-26 인수 범위로 인정. 공유 분리/증거 종료는 보류 T277-27 |
| initial checksum | `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939` |
| 보안 checksum | `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da` |

시작 시 `git fetch origin`, 세 PR의 `gh pr view --json state,headRefOid,mergeCommit` 및 실제 파일/지정 head의 SHA-256으로 재확인했다. 기존 migration 두 파일은 변경하지 않았다. 새 migration·schema/type/검증 도구의 최종 지문은 증거 파일에 남긴다.

## R01~07 구현 대조

| 항목 | 구현/검증과 경계 |
| --- | --- |
| R01 기준·조사 | 위 revision/checksum 고정. 폐기 원 사건 수/actor/판/상태·시각·입금 기한, 원 이행/claim 사건, 가림 기준 누락/모순은 추정하지 않고 차단. 기존 사건 bytes/정책판 보존 |
| R02 확장 | 생성 generated 168시간, 최초 폐기 기준/event·720시간 PII·한국 달력5년·명시 정책판, 주문 최초 보관 기준/근거·PII 세대와 기록 시계 분리, 접수/공용 원본 membership, 단계 결과·TRN-INT-10/event/outbox·원자 등록 guard |
| R03 이관·색인 | UUID 순서 250개 내부 배치와 migration revision checkpoint. 직전판의 302개 폐기 접수/실제 주문 source 이관, 동시 writer의 DDL lock 대기/이후 metadata 호환. Q21 tenant 후보 3종의 자연 실행계획. 한 migration transaction이므로 부분 commit/온라인 row 재개는 제공하지 않음 |
| R04 제한 파기 | cleanup 직접 민감 UPDATE 회수·최소 후보 열/RLS·기한 함수, owner 전용 graph primitive·동결/불변 제한 DELETE 예외·107 FK의 지연 NO ACTION. 미도래 공유 자식/마스터 보존·중간 실패 rollback·고아/잔존 확인. 공개 기록 기능은 55000 gate |
| R05 소비 전환 | 구 폐기 writer/기한 후 확인·결제·등록·늦은 AI/결제 주문 INSERT 차단. DB 직접 경합만 실행. API/스케줄러/repository/앱 transaction·알림/외부 객체 통합은 미실행 |
| R06 탈퇴 | `so_purge_account` 55000. GAP-11 효력/재가입을 새 정책으로 채우지 않음. 증거 종료/T277-27과 함께 전체 기록 기능 개방 관문 유지 |
| R07 인수 | clean·initial up/down/up·직전 보안판 데이터 upgrade·기한/시간대/윤일·실제 경합·재실행·부분 실패·권한·잔존/고아·drift·격리 dump/restore 재파기. 실제 최신 원장/객체/PITR/백업/운영은 미실행 |

## 실제 격리 환경·V1

읽기 전용 PG17.12 바이너리 `/tmp/sellerorder-t27716-pg/install/bin`를 사용했고, 이 작업 소유 클러스터는 `/tmp/sellerorder-t27726-pg/data`, socket은 같은 작업의 `socket` 디렉터리다. TCP listener는 빈 값이다. 공유 포트/DB·다른 작업자의 프로세스·원본 checkout은 변경하지 않았다. Node 26.15.0, pnpm 12.29.0, dbmate 2.39.0, pg_dump/pg_restore 17.12다. 실사용 PII를 복제하지 않았다.

V1에서 기존 보안/제약 52그룹, 변경 보관 시험 20그룹, 실제 두 연결 경합 5그룹, 직전판 upgrade·부적합 원 사건의 원자 차단과 Q21 계획을 확인했다. 데이터 있는 upgrade에서 지연 trigger가 남은 상태의 후속 ALTER/INDEX가 55006으로 거부되는 원인을 찾고 DML→제약 검사 완료→DDL 순서로 교정했다. 실패 때 DDL/backfill/history가 모두 rollback되는 것도 확인했다.

추가 자가 검토로 파일의 과거 저장 기한이 열린 claim의 현재 보류를 우회할 수 있는 경로를 찾아, 현재 원 사건 검사→DB PII 제거와 파일 기준 고정→공개 객체 준비 순서로 교정했다. 고정된 파일의 원본 교체/새 대상 연결을 막고 삭제 완료 표시만 있는 과거 자료에도 객체 단계 확인을 요구한다. 동일 기한의 서로 다른 종결 사건은 PII 단계 identity를 구분하며, 등록 접수 원본의 첫 PII 기한은 주문 재취득과 분리한다. 이 판의 V1에서 보관22그룹·기존52그룹·실제 경합5그룹과 새 빈 직전판 upgrade/pg_dump·restore·schema/type 일치를 확인한 뒤 마지막 V2 입력을 동결한다.

격리 dump/restore에서는 `platform_control`의 명시 owner-only table ACL이 pg_restore 후 기본 ACL(NULL)로 바뀌는 표현 차이를 발견했다. `schema-snapshot.ts`가 NULL table ACL을 `acldefault('r',owner)`로 정규화하도록 수정했다. 유효 권한은 같고 추가 grant를 생략하지 않으며, 실제 민감 테이블 SELECT/기본 PUBLIC EXECUTE drift 음성 시험을 계속 수행한다. 표현 차이를 권한 완화로 우회하지 않았다.

## 최종 V2 재현

빈 작업 소유 PG17 DB와 `/tmp/sellerorder-t27726-*` socket을 준비하고 연결 값은 실행 환경으로만 주입한다. 하네스는 `_clean`, `_initial`, `_upgrade`, `_ambiguous` 및 별도 `_restored` DB를 새로 만들며 기존 대상이 있으면 실패한다. 다른 DB를 reset/drop하지 않는다.

```sh
pnpm --filter @sellerorder/db db:verify:retention:suite
pnpm lint
pnpm typecheck
pnpm unit
pnpm build
git diff --check
```

2026-12-14 01:12 KST **최종 V2 통과·수정 후 재실행2회(상한)**. 입력 구현 head는 `e1c0d49e6b50d75f341f7e40f776764d2f08dd26`이며 이후 packages/db 변경은 없다. [DB 입력 SHA-256 manifest](evidence/T277-26-db-inputs.json)의 모든 packages/db 파일이 최종 PR에서도 같은지 대조한다. 새 migration SHA-256은 `c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a`다. 재실행 상한은 같은 사유 두 번까지이며 V1의 개별 수정 확인과 전수 V2를 구분한다. 추가 V2 재실행이 필요하면 조정자에게 원인/선택지를 보고하고 멈춘다.

00:06의 [초회 V2](evidence/T277-26-v2-first.log)/[초회 입력](evidence/T277-26-db-inputs-first.json)은 당시 시험을 통과했지만, 자가 검토에서 기한 뒤 수동 폐기가 자동 폐기의 원 기한을 늦출 수 있는 미포착 경로를 발견했다. `manual` 요청에도 도래한 TRN-INT-10/원 기한/알림을 우선 적용하고 회귀 사례를 추가한 뒤 00:15에 [두 번째 V2](evidence/T277-26-v2-second.log)/[당시 입력](evidence/T277-26-db-inputs-second.json)을 통과했다. 이어 파일·PII 세대 경계를 V1으로 보강하고 위 동결 head로 마지막 V2를 수행했다. 앞선 두 판정을 현재 코드의 판정으로 재사용하지 않는다. 총 V2 실행은 초회+수정 후 두 번이며 재실행 상한을 소진했다.

| 실행 | 실제 결과·증거 |
| --- | --- |
| clean / 최초 revision | 78개 테이블/RLS FORCE, 3개 revision, clean 및 initial up/down/up→최신 upgrade. 기존 제약/보안52그룹을 down 거부 전/후, 두 경로에서 각각 실행해 **208그룹 통과**. DDL·민감 SELECT·함수 기본 PUBLIC ACL drift 탐지/원복, 최신 down 거부 후 정상/음성 경로와 schema/type 일치. [PG17 V2 로그](evidence/T277-26-v2.log) |
| 보관 / 경합 | **22개 보관 그룹·5개 실제 두 연결 경합 그룹 통과**. 기간/정각 후보·tenant/권한·재실행·PII 재취득/5년 불변·고아/잔존·공유/활성 Job 차단·늦은 실패 rollback 포함. 같은 시각 다른 원 사건의 단계 identity, 등록 원본의 첫 PII 기한, 열린 claim/파일 기준 고정·권한/원자성·원본 교체/새 소속 거부 포함. 같은 로그의 그룹 이름으로 범위를 구분 |
| 직전 보안판 upgrade | 폐기302행(250개 내부 배치를 넘김)·주문/파일 원 사건 기반 이관, source event bytes/정책판·금액 NULL 보존, 대기 DDL 뒤 신규 writer 실제 lock 대기/전환 후 원 시계 보존. 자연 재실행과 schema/type/기존 함수 보안 metadata 일치 |
| 부적합 원 사건 | 첫 스키마가 수용한 입금 초과 사건의 정각 모순을 후속이 55000 차단. 새 열/DDL/backfill 없음·history2 유지·원 자료 보존. 정상 파기 성공으로 세지 않음 |
| 실제 격리 복원 | pg_dump/pg_restore로 되살아난 합성 PII를 실제 재제거하고 원 due 유지. 공개 기록 gate55000, owner primitive의 복원된 만료 접수/이력 제거, 객체 단계 미완료 유지. 복원 후 schema/security/checksum 차이0 |
| Q21 / 분포 | 합성 intake6000/각 후보300/제한50, 실제 cleanup RLS/열 권한으로 auto·PII·기록 후보의 자연 계획/ANALYZE/BUFFERS 기록. `q21_seller_auto_discard`, `q21_intake_pii`, `q21_intake_record` 사용. small synthetic 표본이며 운영 성능 보장 아님 |
| 저장소 전수 | Node26.15.0·pnpm12.29.0, lint/typecheck/unit(4파일·5개)/build·diff 공백 모두 종료0. [저장소 V2 로그](evidence/T277-26-static-v2.log). 실제 DB 시험/원격 CI와 별도 판정 |

최종 검증 경로의 하네스 벽시계는 clean7741ms, initial4950ms, upgrade/restore3537ms, 부적합 자료1536ms다. 실환경 lock/WAL·용량·운영 batch/rate 예산으로 사용하지 않는다.

V2 뒤 최신 main `52dc400`의 서버 기반/로컬 안전/CI 변경을 일반 merge `5efb739103b641a8914b247ddb3110fe039dc5b8`로 통합했다. 충돌은 도구 생성 `wiki/log.md`의 추가 기록뿐이며 Git의 union driver로 양쪽 기록을 보존했다. `packages/db` 23개 SHA-256은 V2 manifest와 전부 같고, API/BE/워크플로/러너 파일은 최신 main 대비 수정0이다. `pnpm install --frozen-lockfile` 뒤 root lint/typecheck/unit(6파일21개)/build를 별도로 다시 실행해 종료0을 확인했다([main 통합 로그](evidence/T277-26-main-integration.log)). 이는 변경되지 않은 DB V2를 추가 재실행한 판정이 아니다. 최신 head의 원격 필수 CI는 별도로 판정한다.

추가 V1 계측은 당시 `b708935`의 upgrade 도구 사본 `/tmp/sellerorder-t27726-pg/measure-upgrade.ts`에 관측 SQL만 넣어 수행했다. 부모 lock 획득 뒤 migration 시작 직전에 `pg_current_wal_insert_lsn()`·`pg_total_relation_size('intakes')`를 읽고, migration 및 대기 metadata writer commit 뒤 LSN 차이/같은 크기와 경과 시간을 읽었다. [계측 로그](evidence/T277-26-upgrade-cost-v1.log): 후속 DDL225.190ms, 해당 구간310ms, intake 전체 관계557056→745472bytes, WAL1996520bytes. WAL에는 동시 metadata writer와 전용 클러스터 background 기록이 포함될 수 있다. 합성302행의 과거 판 관측이며 최종판 migration 단독 WAL 상한이나 운영 비용/성능 보장이 아니다. 실행 명령은 `pnpm --filter @sellerorder/db exec node /tmp/sellerorder-t27726-pg/measure-upgrade.ts`이며 연결 값은 환경 주입만 사용했다. 최종판의 upgrade/restore는 위 V2로 따로 확인했다.

## 시험의 판정 범위

- 원 시계: 늦은 폐기/PII/복원으로 7일·30일·5년을 연장하지 않는다. 시간대 3종/DST 경과 시간·윤일5주년, 저장된 PII/기록 due의 후보 조회 직전/정각/직후를 검증했다. 실제 mutation은 fresh DB 시각을 사용하며 미도래 거부/도래 허용과 잠금 중 경계 통과를 시험했다. 시험용 현재 시각 인자를 공개 mutation에 넣지 않았다.
- 경합: 동시 자동 폐기 event/outbox 하나, 기한 전 확인 선점, transaction 시작 후 잠금 대기 중 7일 도래, claim 생성 선점 시 가림 보류, 최종 claim 종결+720시간 재산정과 기록5년 불변을 실제 PG lock 대기로 확인했다. BE transaction 통합 시험은 아니다.
- 단일/FK primitive: 순환 discard/event·이행/송장/claim/단계/알림/접수 자식 및 조건부 빈 부모 정리, 강제 늦은 실패의 전체 rollback, 재실행 no-op와 미도래 공유 자식/마스터 보존을 구분했다. 생성된 임시 삭제 집합은 owner 소유인지도 검사해 이름 가리기 우회를 거부한다.
- 객체: 실패 때 locator 보존/앱 접근 차단, 합성 삭제 확인 결과의 재시도/완료 identity와 공용 파일 최소 기한을 검증했다. 열린 claim의 현재 보류가 과거 파일 기한을 이기는지, DB PII 완료와 파일 기준/단계 고정의 rollback, 고정 뒤 원본 교체/새 대상 소속 차단, 과거 삭제 표시의 재확인과 최초 삭제 시각 보존을 확인했다. 실제 외부 객체 삭제/백업 잔존 시험으로 세지 않는다.
- 복원: 실제 PG dump/restore로 PII가 되살아난 것을 확인한 뒤 합성 ID 목록·원 due로 DB 값을 실제 다시 제거했다. owner private primitive의 복원된 만료 기록/이력 제거와 cleanup 공개 gate 55000을 따로 확인했다. 최신 외부 원장이나 운영 개방 시험은 아니다.

## R35 차단 목록·미실행

`so_purge_record`는 cleanup에서도 항상 55000이고 private primitive EXECUTE는 owner뿐이다. `so_purge_account`도 GAP-11 때문에 55000이다. 임의 GUC/실행 시각/역할 입력으로 기능 gate를 열 수 없다.

private primitive도 다음을 55000으로 차단한다: 미도래 주문 자식 흡수, 공유 등록 intake 행 귀속 미확정, 집합 밖 receipt 응답/outbox/share 본문의 대상 귀속 불명(같은 tenant의 다른 업무 본문도 보수적으로 포함), 미분류 PII 자산, 객체 삭제 미확인, 활성/불명 외부 효과·열린 claim·공유 활성 Job. 공개 객체 준비는 DB PII 완료/파일 기준 고정 전 55000이며 가림 완료 뒤 추가된 주문 자산의 세대 귀속이 불명인 경우에도 55000이다. 이런 결과는 **도래 대상 누락/기한 위반**으로 기록하며 정상 파기 성공이 아니다. T277-27이 공유 관계/응답 분리와 최소 증거/외부 원장의 종료를 확정해야 전체 기록 기능 개방을 검토할 수 있다. 새 TTL·무기한 보존은 정하지 않았다.

운영·공유 DB 연결/실행, BE/API/스케줄러/repository·앱 transaction·알림 실제 통합, 외부 객체/모든 버전/미완료 업로드/실행기 로컬본의 실제 정리, 최신 외부 원장·PITR·백업 D+7일 상한·실환경 부하/RPO/RTO는 미실행이다. 기획 정책·환불·매출 의미는 바꾸지 않았다. 상품→판매 옵션→판매처별 판매 관계·미상 금액 NULL·상품 마스터 보존으로 CORE_VALUE를 유지했다.

DevOps의 승인 대상·실행/중단·복구/사후 점검은 [실행·복구 메모](T277-26-runbook.md)에 있다. 원격 CI/검수/병합은 PR과 최종 인계에서 정확한 head/run 링크로 판정한다. 이 작업자는 main 병합·배포·원장 종료를 하지 않는다.
