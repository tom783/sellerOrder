본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-24-DB-security` @ `tom783/T277-24-db-security-followup:5c2791b`(구현 dirty) · 로컬 PostgreSQL 17.12 · 2026-12-13 23:04 KST · 최종 PR head/CI는 PR 본문과 인계 보고에서 대조한다.

# T277-24 판매자 검사·함수 기본 권한 후속 검증

## 기준과 변경

PR [#6 검수 원문](https://github.com/tom783/sellerOrder/pull/6#issuecomment-7673531402)을 `gh pr view 6 --json comments,mergeCommit,mergedAt`으로 읽었다. 병합 시각은 `2026-12-13T13:53:45Z`다. 시작 시 fetch 뒤 최신 `2818e30`에서 전용 브랜치를 만들었고, 검증 뒤 DB 구현 파일이 바뀌지 않은 최신 main `5c2791b`를 fast-forward로 인수했다. DB draft.6 보존 계약·로컬 실행 환경 변경은 이 보안 migration의 구현 범위로 넓히지 않았다. 원본 checkout과 main은 수정하지 않았다.

initial `20261213133000_initial.sql`의 SHA-256은 시작/검증/최종 대조 모두 `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939`다. 검증 스크립트도 이 baseline을 고정 대조한다. 후속 [version 20261213140000](../../packages/db/migrations/20261213140000_snapshot_context_and_function_defaults.sql)만 추가했다.

- `so_snapshot_guard` 첫 실행문에서 NULL/문맥 누락/타 판매자를 `42501`과 고유 오류로 거부한다. 추가 검사 3줄을 빼면 initial 함수 본문과 일치한다. `CREATE OR REPLACE`로 owner·EXECUTE ACL·`SECURITY DEFINER`·search_path를 보존한다.
- initial과 후속 migration의 실제 함수 생성 역할은 `SET LOCAL ROLE sellerorder_owner`다. 이 역할의 현재 DB 전체 신규 함수/프로시저 기본 `PUBLIC EXECUTE`를 회수하고 public 스키마의 가산 PUBLIC grant도 제거한다. 기존 함수 ACL/앱 명시 grant는 그대로다.
- 기본 ACL은 생성 시점의 current role에만 적용되며 역할 구성원의 기본 ACL은 상속되지 않는다. 스키마별 기본 ACL은 전역에 더해지므로 스키마 한정 REVOKE만으로 전역 기본 PUBLIC 권한을 제거할 수 없다([PG17 공식 문서](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html)). 다른 생성 역할·다른 스키마에 별도로 더한 grant까지 제거한 것으로 주장하지 않는다.
- `schema.sql`·`schema-security.json`은 기존 `db:schema:record`로 갱신했다. dbmate dump가 ACL을 생략하므로 보안 snapshot에 owner 역할의 기본 ACL도 포함했다. 테이블/열 타입 변경이 없어 `src/database.ts` 재생성은 필요 없었고 실제 catalog 대조가 일치했다.

## 실제 격리 DB 실행(V1)

기존에 검증된 PostgreSQL 17.12 바이너리 `/tmp/sellerorder-t27716-pg/install/bin`를 읽기 전용으로 재사용했다. 이 작업 전용 `/tmp/sellerorder-t27724-pg/data`를 새로 initdb했고 socket도 같은 작업 경로에 두었다. TCP listener는 빈 값이다. 다른 작업자의 클러스터·포트·프로세스는 변경하지 않았다. Node 26.15.0·pnpm 12.29.0·dbmate 2.39.0·pg_dump 17.12다.

```sh
# 새 작업 전용 클러스터: initdb --auth-local=trust --auth-host=reject --encoding=UTF8 --no-locale
# pg_ctl start 옵션: -c listen_addresses= -c unix_socket_directories=/tmp/sellerorder-t27724-pg/socket
# 대상마다 DATABASE_URL과 DB_VERIFY_DATABASE_URL을 같은 격리 DB로 주입한다.
export DB_VERIFY_ISOLATED=1
pnpm --filter @sellerorder/db db:prepare:isolated
pnpm --filter @sellerorder/db db:verify:migrations
# 위 대상과 다른 새 빈 DB에서 역할 준비 후:
pnpm --filter @sellerorder/db exec node scripts/verify-migrations.ts --from-initial
pnpm --filter @sellerorder/db typecheck
pnpm exec eslint packages/db/scripts
git diff --check
```

| 실행 | 결과·근거 |
| --- | --- |
| 전체 clean install | `sellerorder_verify_security_clean_final`, version 0→2개 revision, 업무 테이블/RLS FORCE 76개, [로그](evidence/T277-24-clean.log) |
| 첫 revision upgrade | `sellerorder_verify_security_upgrade`, initial up/down/up→데이터가 있는 첫 revision→후속 적용, user 보존·모든 함수 owner/ACL/search_path/보안 정의자 속성 보존, [로그](evidence/T277-24-upgrade.log) |
| schema/type/history | 두 경로 모두 dump·역할/ACL/기본 ACL/checksum 차이 0, Kysely 76개 일치, history Applied 2/Pending 0·재실행 2개 유지 |
| 직접 제약/권한 | 기존 46개 + 새 6개 = 52개 시험 그룹. 두 경로 각각 down 거부 전/후 52개씩 통과(총 208개 그룹 실행), 검증 데이터 rollback |
| drift 음성 시험 | 두 경로 모두 임시 열·민감 테이블 SELECT·전역 기본 PUBLIC EXECUTE·스키마별 가산 PUBLIC EXECUTE 탐지, 원복 뒤 차이 0 |
| down | initial의 데이터 있는 down 차단·빈 up/down/up 실행. 후속 down은 데이터 유무와 관계없이 차단되며 history/함수/기본 ACL 유지 |
| 정적 검사 | DB 패키지 typecheck, DB scripts ESLint, diff 공백 검사 종료 0. V1이며 저장소 전수 V2/운영 실행은 아님 |

첫 V1 실행에서 새 사람 확인 정상 시험의 attempt/device 복합 FK 입력 불일치를 발견했다. 해당 시험만 독립 savepoint 안에 유효한 runner attempt를 만들고 즉시 제약 검사하도록 고친 뒤, 위 두 경로를 새 빈 DB에서 통과했다. 업무 migration/기존 앱 fixture를 바꿔 우회하지 않았다.

## 새 음성 시험의 증거

1. 5개 테이블(`ai_claims`, `runner_commands`, `job_attempts`, `human_checks`, `job_write_permits`) 모두 설정되지 않은 판매자 문맥, 빈 문맥, NULL seller_id, A 문맥의 B 행 INSERT를 거부한다(20개 음성 쓰기). owner 정책이 모든 행을 허용하는 `sellerorder_owner`로 수행하므로 기존 RLS 거부를 보강 증거로 쓰지 않는다. 필수 열/복구 세대 등이 없는 입력에서도 guard의 고유 `42501` 메시지가 먼저 나온다.
2. 앱 역할의 교차 판매자 명령도 guard 고유 오류로 거부하고, 같은 판매자의 명령·사람 확인은 허용한다. 기존 AI 인수·Job 시도·쓰기 허가 정상/실패 경로도 52개 안에 포함한다.
3. 실제 migration 역할로 새 probe 함수를 만들고 owner·PUBLIC ACL을 catalog에서 확인한다. PUBLIC EXECUTE가 없으며 명시 grant 전 app/auth/connector/delivery/cleanup의 실제 호출 5개가 `42501`로 거부된다. app에만 명시 grant하면 app 호출/기존 helper는 성공하고 auth 호출은 계속 거부된다. probe는 명시 DROP하고 전체 transaction도 rollback한다.
4. 최종 별도 조회에서 clean DB의 `users` 0행·probe 함수 0개·owner 전역 함수 기본 ACL `{sellerorder_owner=X/sellerorder_owner}`를 확인했다.

## down 판단과 인계

후속 down은 SQLSTATE `55000`으로 거부한다. guard 제거·PUBLIC 일괄 GRANT는 보안 후퇴이며, 적용 전부터 회수돼 있던 권한이나 스키마별 가산 grant를 정확히 복원하지 못한다. 최신 revision의 up/down/up 성공을 주장하지 않는다. initial만의 up/down/up과 최신 down의 원자적 거부 후 정상/음성 경로를 구분해 실행했다. 운영 복구는 writer 중지·문맥 호환 대조 후 승인한 후속 migration으로 수정한다. 순서·실행/복구 책임은 [runbook](first-migration-runbook.md)에 있다.

운영/공유 DB·PITR·외부 효과 복구는 미실행이다. 상품/판매 옵션/판매처 구조·상품 기준 동선·금액/미상 의미를 바꾸지 않아 CORE_VALUE와 충돌하지 않는다. API/repository/앱 transaction·시드·앱 fixture·CI workflow·인프라는 변경하지 않았다. CI의 DB verify/schema/types 연결은 별도 DevOps 후속 범위이며, 로컬 DB 통과와 PR head의 필수 CI 7잡 판정은 구분한다. 개발 총괄의 검수·병합이 남아 있으며 PR 준비를 작업 전체 완료로 처리하지 않는다.
