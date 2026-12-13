출처: 고정 main a8fedb385ca0f2ea2cd443748bdeff350e6fd97d(DB PR32 merge96e8b34·기획 PR34 merge55086b6·CI PR33/CI_PLAN draft-6)·R58·DevOps msg_fe8cd8408529/msg_1e5a02304e3d. 실행 문서이며 운영 실행/자격 생성 승인이 아니다.

# T277-17 DB 적용·중단·복구 인계

이 후속의 선행은 적용된4개 migration이며 추가는 `20261214043600_unmatched_cancel.sql`이다. 성공 후 history는5개다. [R58 검증 기록](T277-17-r58-verification.md)에 기존4개 byte/checksum과 새 입력 판을 고정한다. PR32/796d163·run49151304484는 **이전4개 판의 증거**이며 새 후속 PR의 CI를 대신하지 않는다. 운영/공유 DB는 실행하지 않았다.

## 실행 신원과 사전점검

환경·대상 DB·PG17 exact minor·이미지 SHA/digest·실제 history가 승인 입력과 같은지 확인한다. 선행4개가 아니면 중단하고 다른 적용 경로를 임의 추정하지 않는다. DB URL/비밀번호/PII를 출력하거나 shell trace에 남기지 않는다. versioned DB 계약은 NOLOGIN 권한 그룹·DDL/함수/ACL을 소유하고, 환경별 실제 LOGIN/secret/membership의 생성·회수는 DevOps bootstrap 소유다. 운영에서 `prepare-isolated`를 호출해 그룹/LOGIN을 만들지 않는다.

preflight는 **현재 실행 신원**이 모든 seller를 볼 수 있어야 한다. session_user/current_user의 superuser·BYPASSRLS·SELECT·전환 역할을 비민감 catalog로 확인한다. 고정6개 그룹은 NOLOGIN/NOBYPASSRLS,89개 업무 테이블은 FORCE RLS다. 현재 owner에는 전역 `migration_owner USING(true)` 정책이 있지만 단순 owner/READ ONLY라는 이유만으로 전역0을 보장하지 않는다. 새 preflight의 `SET LOCAL row_security=off`는 정책이 적용될 쿼리를 오류로 닫으며 **우회 권한을 주지 않는다**([PostgreSQL17 공식 의미](https://www.postgresql.org/docs/17/runtime-config-client.html#GUC-ROW-SECURITY)). owner의 무조건 허용 정책도 이 검사에선 오류 대상이다. 승인된 전역 실행 신원의 선택/제공은 DevOps/인프라 후속이며 app/owner/cleanup에 BYPASSRLS나 LOGIN을 붙이지 않는다.

`preflight-g09.sql`은 READ ONLY transaction에서 public 관계가 먼저 해석되는 고정 search_path와 row_security=off를 LOCAL로 사용해4개 전역 집계를 수행한다. RLS/SELECT 오류는 실패이고 위반>0도SQLSTATE55000으로 중단한다. `psql -X -v ON_ERROR_STOP=1`의 실패를 실제 실행기가 그대로 전달해야 한다(`set -e`, subprocess check 등). 비정상 exit를 무시하거나 출력0만 추출해 migrate하지 않는다. 실패한 연결은 닫거나 ROLLBACK하고 원 자료를 조사한다. NULL을 now로 채우거나 행을 삭제해 통과시키지 않는다.

## 구 writer 정지와 같은 SHA 전환

worker 신규 선점·웹훅을 포함한 신규 쓰기를 막고, **web 쓰기 경로도 Caddy 점검503 또는 web 정지로 닫는다**. 시작한 web transaction 종료와 worker의 확인 조회까지 drain을 확인한다. CI_PLAN draft-6/INFRA의 확인 상한을 넘긴 외부 효과는 결과확인필요·계정 새 쓰기 차단으로 남기며 자동 재쓰기하지 않는다. drain 뒤 구 web/worker 및 다른 구 writer 전부 정지하고 남은 쓰기 transaction이 없음을 확인한 뒤에만 migration한다.

검사/적용 성공 후 web·worker를 같은 SHA/같은 Job 계약으로 함께 기동한다. health/build-info·자료 확인이 끝날 때까지 쓰기/선점 차단을 유지한다. 불일치/이상은 writer 정지를 유지하며 직전 이미지로 자동 복귀하지 않는다.

## same-SHA migrate 이미지의 배치 계약

운영 VM의 pnpm·Git·소스트리를 전제하지 않는다. 현재 저장소에는 이 운영 migrate 이미지/진입점의 구현·게시/배포 증거가 없다. 아래는 DevOps/BE가 구현·검수할 **같은 SHA 이미지 번들 인수 조건**이며 이 PR이 이미지/secret을 구현하지 않는다.

DB 작업 디렉터리를 이미지의 고정 DBROOT로 두고 아래 상대 배치를 보존한다. checker 원본은 `packages/db/scripts/schema-snapshot.ts`; 번들 출력 `./scripts/schema-snapshot.mjs`도 import.meta.url 기준 부모 경로를 유지해야 한다.

| 경로/의존 | 실제 checker가 쓰는 항목 |
| --- | --- |
| `./migrations/*.sql` | 버전 목록·실제 바이트 SHA256·dbmate의 상대 migration 경로. 이번5개 전부 |
| `./schema.sql`·`./schema-security.json` | 같은 SHA의 변경 불가 대조 원본. 역할/소유자/열·함수/ACL·기본 ACL·checksum/history |
| `./scripts/preflight-g09.sql` | 전역 조회 능력 오류/위반 중단을 포함한 사전점검 |
| `./scripts/schema-snapshot.mjs` | 원본 checker의 같은 SHA 번들. Node built-ins와 pg를 쓰고 dbmate dump를 임시 디렉터리에 실행 |
| Node26.15.0(현재 고정 입력)과 `pg@8.23.1`/lockfile 고정 transitive | 번들 내 포함 또는 같은 상대 해석이 되는 runtime dependency. 운영 설치/pnpm 금지 |
| PATH의 dbmate2.39.0·PG17 pg_dump | 승인된 exact minor 도구. PG17 대상/고정 dump 결과와 일치 검수 필요 |
| 쓰기 가능한 전용 임시 디렉터리 | checker의 mkdtemp/dump만 허용. 대조 snapshot은 덮어쓰지 않음 |

`schema-snapshot`은 source schema만이 아니라 security snapshot·migration 파일/이력을 읽는다. 위 자산·CWD·Node/pg·dump를 실제 이미지에서 검수하기 전 운영 가능하다고 판정하지 않는다. 환경 LOGIN이 `sellerorder_%` 역할 집계에 추가되어 drift가 나는 경우도 실제 이름/bootstrap이 결정되기 전엔 정합을 보장하지 않는다. 이 PR은 LOGIN 이름을 정하거나 checker를 무차별 예외 처리하지 않는다.

승인 진입점은 DBROOT에서 다음 순서를 직접 실행하고 하나라도 실패하면 중단한다. 이는 호스트에서 실행할 명령이나 현재 배포 구현이 아니다.

```sh
set -eu
dbmate --migrations-dir ./migrations --schema-file ./schema.sql --migration-lock status
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f ./scripts/preflight-g09.sql
dbmate --migrations-dir ./migrations --no-dump-schema --migration-lock migrate --strict
node ./scripts/schema-snapshot.mjs
```

적용 전 같은 SHA 이미지의 승인 manifest로 선행4개 byte/checksum을 대조하고, 적용 뒤 checker가 history5/schema·권한/ACL·checksum drift0을 확인한다. `--no-dump-schema`는 변경 불가 대조 원본을 migrate가 덮어써 헛통과시키지 않기 위해 사용한다. checker는 검사 모드로만 실행한다. 운영 `--record`·`isolated`·fixture·reset/seed·verify suite는 이미지에서도 제외한다. `db:types:check`는 운영에서 실행하지 않고 **해당 배포 SHA CI의 실제 실행/성공**으로 대체한다. 문서 전용 생략/0건 녹색은 대체 증거가 아니다.

cleanup의 실제 LOGIN은 NOINHERIT/NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE/NOCREATEDB이고 cleanup만 SET ROLE 가능해야 한다. app/owner/admin capability를 가진 로그인과 공유하지 않는다. worker의 app/connector와 cleanup은 별도 credential/pool을 선택하며 GUC로 수동 권한을 만들지 않는다. 실제 runtime LOGIN/secret/명명과 환경 bootstrap 검수는 DevOps 후속이다.

## 소비자 전환

| 소비자 | 필수 계약/호환 |
| --- | --- |
| 공통 일정 PUT | 전체 root 정렬/CAS→`so_write_schedule_settings` 공통 필드+배열 **1회 호출**→포함 연결만 명시 변경→event/receipt/outbox commit. 어느 충돌이든 전체 rollback. 공통/slot 직접 app DML은 금지. NULL ID/expected0은 최초 명시 생성 |
| 상품/옵션/판매/주문/공급처/연결 | 상태 version과 mutation_revision 구분. 기존 receipt 재인가·재생이 CAS보다 먼저. 누락428/충돌412·안전 정수 codec·실제 GET validator는 BE/API. 모든 관련 root를 so_lock_mutation_roots의 고정 종류/UUID 순으로 **변경 전에 선잠금**하고, 동결 batch 입력판도 해당 batch 잠금 뒤 비교한다. 내부 후행 잠금/무잠금 비교로 이를 대체하지 않는다. deadlock은 전체 rollback/retry |
| 신규8종 Job/attempt | Job+같은 transaction의 typed snapshot/필터/대상을 enqueue. 같은 inputRevision/최초 예정 시각/정책/절대 한계 유지. 새 attempt는 그 입력 FK. 범위/targetId/양식/파일·결과 unknown·checkpoint의 BE 소비 검수 필요 |
| legacy Job/명령/플랫폼 | 새 입력/발급 순서/방식을 추정하지 않음. 입력 미상 Job은 인수/종결하지 않고 담당자가 원 생성 기록/정리 방침을 확인. 옛 명령은 새 점검 순서가 없어 최신 보고에 쓰지 않음. 방식 미상/수동/과거 공급처 연결은 자동 임대 차단 |
| 취소완료/발송완료 writer | 현재 유효 이행·claim·사건·원 시각과 typed 출처를 같은 transaction에 확정. 신규 최초 취소는 PR27의 판매처 시각 우선/없으면 확인 수집 시각. 보관 NULL 보류/현재 migration 시각 backfill 없음 |
| 연락처 | 기존 opaque contact_ref 호환 원본과 신규 worker 암호문 write/resolve 책임을 BE가 명시. DB는 기존 NOT NULL 참조를 변환하지 않음. 현재 대표/세션/tenant 재인가·내부 서비스 인증/복호화·no-store·필수 투영 실패503은 실제 PO-1 통합에서 검증 |

새 DB 제약을 소비하지 못하는 구 writer를 켜 둔 채 rollout하지 않는다. 기존 F-1 `packages/server/test/foundation.integration.test.ts`의 order.collect 합성 enqueue는 풀스택 원본 b60b521을 author 보존 수용한211c79b에서 같은 transaction의 입력 snapshot을 공급하도록 전환했고 최종 BE16/16으로 영향 검증했다. 이 시험 fixture의 성공은 실제 신규 enqueue 소비자/F-2의 구현 완료가 아니다. DB worker는 앱/BE 파일을 직접 재작성하거나 제약을 낮추지 않았다.


TRN-ORD-34의 판매처 취소 완료 직전 재조회·발주 전송 전 여부/불명 외부 효과 대조는 BE다. 같은 transaction에 TRN-CAN-01과 현재 run의 중단·typed 원 시각을 기록한다. 같은 판매처·상품ID·옵션의 매칭필요 잔여0 판단과 예외 자동 해소는 기존 EXC04/07/11/12를 쓰는 BE 책임이며 새 EXC/삭제 정책은 없다.

## 중단·roll-forward와 남는 관문

DDL lock_timeout5초/statement_timeout60초, migration 파일당 transaction을 유지한다. 사전점검·잠금/timeout·제약/역할·예상 history 불일치면 writer 정지를 유지하고 rollback/history 미전진을 확인한다. 이미 적용된 새 판의 down은55000이며 과거4개 migration 수정/down으로 우회하지 않는다. 기본은 마지막 정상 SHA·실제 history·비민감 대상 ID/사유/영향 건수를 수집한 뒤 **승인 후속 migration으로 roll-forward**다. 직전 이미지 복귀는 새 DB와의 호환이 확인된 경우에만 같은 차단/drain 절차로 web·worker 함께 수행한다.

백업 복원은 schema 되돌리기와 다르며 T277-29의 외부 원장/회수·가림·재파기/객체·백업 잔존 실증이 필요하다. 연락처 KEK/비밀 슬롯·암호화 형식/AAD·key_reference/회전은 BE/인프라가 수렴하며 결정 전 실제 contact writer/resolve·F-4a 키 설정은 차단한다. DB가 토스 KEK 재사용/별도 키를 정하지 않는다.

R58 작은 DB PR→계정 T277-34→공급가 T277-36→공개 form T277-35와27/29·공유 분리/증거 종료를 유지한다. 공개 전체 기록/계정 파기는 계속55000이며 실제 전체 파기 증거 전 재가입을 열지 않는다. 다른 G09/개인정보 정책·운영 배포 성공을 이 DB/CI 검증으로 대신하지 않는다.
