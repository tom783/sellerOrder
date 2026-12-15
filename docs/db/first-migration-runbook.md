# 첫 DB 마이그레이션 실행·되돌리기 인계

T277-16 · DB `0.1.0-draft.5`/R30 · 대상 PostgreSQL 17 · 첫 version `20261213133000`, 보안 후속 version `20261213140000`(T277-24).
검증 근거: [검증 기록](T277-16-verification.md), [SQL](../../packages/db/migrations/20261213133000_initial.sql), [dump](../../packages/db/schema.sql), [권한/checksum snapshot](../../packages/db/schema-security.json).

## 실행 경계와 사전 조건

파일 author는 DB 설계, 공유/운영 실행은 오너 승인 뒤 DevOps다. 이 문서와 PR은 운영 접속·권한 발급·DDL 실행 승인이 아니다. 이번 워커는 전용 `/tmp` PostgreSQL만 사용했다. CI workflow·배포·루트 설정은 변경하지 않았다.

첫 migration은 빈 `public` 스키마와 PostgreSQL 17만 허용한다. `schema_migrations` 외 테이블/뷰/sequence가 있으면 중단한다. 이미 운영/시범 데이터가 있으면 revision·중복·NULL·고아·writer를 먼저 조사하는 별도 upgrade 작업이 필요하다. reset·schema push·기존 데이터 복사는 금지한다.

DevOps가 별도로 준비할 NOLOGIN/NOSUPERUSER/NOBYPASSRLS 그룹은 `sellerorder_owner`, `sellerorder_app`, `sellerorder_auth`, `sellerorder_connector`, `sellerorder_delivery`, `sellerorder_cleanup`이다. DB 소유자는 `sellerorder_owner`로 두며 migration 접속자는 이 역할로 전환하고 history 소유권을 넘길 수 있어야 한다. 런타임 로그인 역할은 owner의 직접/간접 구성원이면 안 된다. migration은 역할을 생성하거나 로그인 자격을 발급하지 않는다.

**승인 배포 LOGIN 조건(T277-67):** [승인 CI_PLAN draft-9 4절 3a단계](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/tech/CI_PLAN.md)에 따라 동일 migration LOGIN을 동의판 활성화에도 사용할 수 있다. migration/활성화 전에 실제 `sellerorder_owner` membership이 **`INHERIT FALSE`·`SET TRUE`**인지 `pg_auth_members`의 `inherit_option`·`set_option`으로 확인하고, 다른 직접·간접 membership 경로로 전환 전에 owner 권한을 상속하지 않는지도 확인한다. LOGIN의 `NOINHERIT` 속성만으로 통과시키지 않는다. **SET TRUE는 owner 전환 가능 조건, INHERIT FALSE는 전환 전 owner 권한 비상속 조건**이다([PG17 SET ROLE](https://www.postgresql.org/docs/17/sql-set-role.html)·[membership](https://www.postgresql.org/docs/17/role-membership.html)). 미확인·조회 실패·불일치면 migration/활성화·writer 기동을 중단한다.

활성화는 writer drain·DB 대상 대조 뒤 migrate와 분리된 **별도 transaction에서 `SET LOCAL ROLE sellerorder_owner`**로 수행한다. [G11 런북](T277-34-auth-runbook.md#승인-배포-login의-owner-membership-조건t277-67)의 기존 활성화 함수·COMMIT·ready/권한/digest 확인 순서를 따른다. 이 LOGIN의 자격·owner 전환 권한·연결 풀은 일반 런타임(web·worker·cleanup)과 공유하지 않는다. 이 문서 보강은 실제 LOGIN/membership의 발급·변경을 승인하거나 실행 완료한 기록이 아니며 새 권한 부여 SQL을 추가하지 않는다.

preflight는 승인된 실제 실행 역할의 **모든 seller를 가림 없이 읽을 능력과 필요한 SELECT**를 따로 요구한다. migration LOGIN·READ ONLY·owner 전환만으로 충족되지 않으며 `row_security=off`는 RLS 우회 권한을 주지 않는다. [G09 사전점검](T277-17-core-runbook.md#실행-신원과-사전점검)과 [T277-46의 배포 차단 조건](T277-46-runbook.md#운영-같은-sha의-migrate-이미지)을 유지한다. 전용 전역 읽기 신원의 선정·발급·실증은 별도 인프라/DevOps 후속이며, 승인된 실제 신원으로 정상 4검사 0건·다른 seller 합성 위반 탐지·권한 부족 실패·프로세스 실패 전달을 격리 실증하기 전까지 실제 배포 차단은 유지된다. 고정 6그룹의 NOBYPASSRLS와 preflight SQL은 바꾸지 않는다.

앱·auth·connector·delivery·cleanup 역할은 테이블 소유자와 분리한다. 업무 행은 tenant RLS, 가입/세션/종료 행은 user RLS, OIDC 거래는 state/cookie hash 문맥, platform_control은 일반 역할 차단이다. FORCE RLS와 명시적 owner 정책을 함께 쓴다. trusted 서버가 인증을 검증한 뒤 transaction 범위 `app.seller_id`, `app.user_id`, OIDC 경로의 `app.oidc_state_hash`/`app.oidc_cookie_hash`를 설정한다. 클라이언트가 이 값이나 SQL 접속 자격을 정하지 않는다. context 설정 자체는 인증을 대신하지 않는다.

PR37 후속(T277-36/R67): 런타임 LOGIN은 **NOINHERIT·NOSUPERUSER/NOBYPASSRLS**이며 owner 직접/간접 비구성원이다. 매 transaction에 **SET LOCAL ROLE**로 auth/app/해당 최소 역할을 명시하고 종료 뒤 pool 문맥 소멸을 확인한다. schema-security.json의 migrationChecksums는 현재 정렬된 **file/sha256 배열**이며 기존/향후 checker도 검증 후 이 형식을 소비한다. [공급가 후속 전환/runbook](T277-36-supply-cost-handoff.md)을 함께 인수한다.

connector만 credential 암호문을 읽고 delivery만 Push 비밀을 읽는다. 앱의 Push 조회는 안전 열만 허용한다. cleanup은 tenant 내 PII/파일 참조/AI 본문에 제한된 UPDATE만 할 수 있으며 전량 DELETE 권한이 없다. 공급사 grant·차수/행·기기 현재 세대의 요청 권한 재검사는 BE 책임이다.

## M01~M04 실행

한 dbmate transaction 안에서 다음 순서로 적용한다. SQL의 실제 생성 순서 뒤 전체 FK를 추가해 순환 참조를 같은 commit에서 검증한다.

1. M01: user/가입/동의/세션/OIDC/종료·seller·platform 기반.
2. M02: 판매 경로/연결/기기·상품/옵션/SKU/공급처/일정/매칭.
3. M03: 주문/PII·이행·발주·송장/클레임·접수/form·AI·예외.
4. M04: Job/임대/시도/허가·명령/사람 확인/공유·receipt/event/outbox/알림·파일 소속, 전체 복합 FK·인덱스·전이 guard·RLS·최소 권한.

다음은 소스 트리와 고정 도구를 갖춘 **로컬/CI의 대응 명령**이다. 운영은 [G09 same-SHA migrate 배치 계약](T277-17-core-runbook.md#same-sha-migrate-이미지의-배치-계약)과 [T277-46 운영 순서](T277-46-runbook.md#운영-같은-sha의-migrate-이미지)의 dbmate·번들 checker를 사용한다. types는 해당 배포 SHA CI의 실제 검사 실행·성공 근거로 인수하며 문서 전용 생략/검사 0건 녹색으로 대신하지 않는다.

```sh
# 로컬/CI 대상의 환경변수로 주입한다. 연결 문자열을 출력/커밋하지 않는다.
pnpm --filter @sellerorder/db db:status
pnpm --filter @sellerorder/db db:migrate
pnpm --filter @sellerorder/db db:status
pnpm --filter @sellerorder/db db:schema:check
pnpm --filter @sellerorder/db db:types:check
```

Node 26.15.0·pnpm 12.29.0·Kysely 0.29.9·pg 8.23.1·dbmate 2.39.0을 사용한다. `pg_dump`는 검증한 17.12로 맞춘다. 다른 마이너의 dump 헤더 차이도 자동으로 무시하지 않으며 도구 갱신 시 검토한다. `db:migrate`의 `--migration-lock`은 전역 옵션이고 `--strict`는 `migrate` 뒤의 command 옵션이다. lock timeout 5초·DDL statement timeout 60초이며 무한 재시도하지 않는다.

빈 DB 구조 생성이므로 기존 데이터 backfill·기존 reader/writer 호환 기간은 없다. 앱/worker를 아직 연결하지 않은 상태에서 먼저 적용한다. 예전 빈 타입 골격은 persistence 구현이 아니므로 업무 데이터 호환을 보장한 것으로 쓰지 않는다. 플랫폼 epoch/원장 적용값은 migration이 seed하지 않는다. DevOps가 외부 원장과 대조해 `platform_control`을 준비하기 전에는 인수/허가 발급 guard가 차단한다.

`schema_migrations`는 dbmate version history다. `schema-security.json`의 SHA-256은 검증한 **저장소 파일**의 checksum이다. dbmate가 과거 적용 바이트의 checksum을 DB에 기록한다고 주장하지 않는다. 운영 적용 시 DevOps가 승인 PR head·파일 checksum·실행 로그/시각을 함께 남겨야 한다. 이미 공유 환경에 적용한 파일은 바꾸지 않고 후속 migration을 쓴다.

## M05 격리 재현

이미 운영/공유 환경인 DB에는 다음 명령을 쓰지 않는다. 새 격리 클러스터·빈 `sellerorder_verify*` DB·`/tmp` Unix socket만 M05 스크립트가 허용한다.

```sh
# 격리 클러스터 관리자가 빈 DB를 만든 뒤 실행. 아래 변수는 비밀 없는 격리 예시다.
export DATABASE_URL='postgresql:///sellerorder_verify_secure?host=/tmp/sellerorder-t27716-pg/socket&sslmode=disable'
export DB_VERIFY_DATABASE_URL="$DATABASE_URL"
export DB_VERIFY_ISOLATED=1
pnpm --filter @sellerorder/db db:prepare:isolated
pnpm --filter @sellerorder/db db:verify:migrations
```

현재 M05는 clean install→history/status→dump/ACL/함수 기본 ACL/checksum/type 대조→52개 직접 시험(rollback)→재실행→DDL/ACL/기본 ACL drift 탐지→보안 revision의 down 거부→같은 schema/정상·거부 경로를 확인한다. 별도의 빈 격리 DB에서 `pnpm --filter @sellerorder/db exec node scripts/verify-migrations.ts --from-initial`을 실행하면 첫 revision의 데이터 있는 down 거부·빈 up/down/up 뒤 기존 데이터와 함수 owner/ACL/search_path를 보존하는 후속 upgrade도 시험한다. 임의의 운영 revision·HTTP·실행기·외부 통합 검증은 아니다. [T277-24 실제 결과](T277-24-verification.md).

## 보안 후속 적용(T277-24)

이미 병합한 initial은 수정하지 않는다. 빈 DB는 initial→`20261213140000_snapshot_context_and_function_defaults.sql`, 첫 revision DB는 후속 파일만 `db:migrate`로 적용한다. 같은 PostgreSQL 17·역할 사전 조건을 쓰며 데이터 재작성/삭제는 없다. `so_snapshot_guard`는 기존 조회보다 먼저 판매자 문맥을 검사한다. 교체된 함수의 owner·기존 EXECUTE ACL·`pg_catalog,public,pg_temp` 경로는 유지된다. 앱/실행기는 인증한 판매자를 transaction-local `app.seller_id`로 전달해야 한다. 이 문맥 전달의 앱 구현은 별도 BE 작업이다.

실제 함수 생성 역할은 initial과 후속 SQL의 `SET LOCAL ROLE sellerorder_owner`다. 이 역할의 **현재 DB 전체** 신규 함수/프로시저 기본 `PUBLIC EXECUTE`를 회수하고, public 스키마의 별도 PUBLIC 가산 grant도 제거한다. PostgreSQL의 스키마별 기본 ACL은 전역 ACL에 더해지므로 `IN SCHEMA public REVOKE`만으로는 기본 허용을 없애지 못한다([PG17 공식 설명](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html)). 다른 생성 역할에는 전파되지 않으며 다른 스키마에 별도로 더한 grant는 별도 검토 대상이다. 새 공개 함수는 같은 migration transaction에서 필요한 역할에만 명시적으로 grant한다. 기존 함수 ACL은 initial의 회수/명시 grant를 그대로 보존한다.

CI의 격리 PostgreSQL에도 NOLOGIN 역할 사전 준비가 필요하다. `db:prepare:isolated`는 `sellerorder_ci`/`sellerorder_verify*`와 명시 플래그·로컬 주소를 확인한 후 역할 6개/DB owner를 준비하며 기존 역할 속성을 바꾸지 않는다. CI workflow 연결은 DevOps 변경 범위이며, R32의 별도 DevOps 커밋 5c806444ca236d9fca67f66abbacb3e7b8c4929f가 이 명령을 migration 앞에 연결했다. 일반 migration에 CREATEROLE 권한을 요구하거나 앱에 owner 권한을 주어 해결하지 않는다.

## 중단과 되돌리기

엔진/역할/기존 schema/history 불일치, timeout, 제약 실패, schema/ACL drift, 회수·가림 원장 미적용이면 writer·스케줄러·외부 쓰기를 열지 않는다. 새 앱의 읽기 검증→읽기 수집→별도 허용된 외부 쓰기 순서다. 미수렴 경로와 deadline 없는 서버 읽기 상한을 임의 활성화하지 않는다.

첫 SQL의 down은 **업무 테이블이 모두 비어 있는 격리 DB**에서만 실행되고 데이터가 있으면 먼저 차단한다. 알려진 FK와 테이블/함수만 역순으로 제거하며 CASCADE를 사용하지 않는다. 일반 운영 복구 명령은 패키지에 추가하지 않았다. 빈 격리 시험에서는 `dbmate --migrations-dir ./migrations --no-dump-schema --migration-lock rollback --strict`를 사용했다.

후속 version `20261213140000`의 down은 빈 DB에서도 SQLSTATE `55000`으로 거부한다. 판매자 검사 제거와 PUBLIC 기본 실행 허용은 보안 후퇴이며, 적용 전에 이미 회수됐던 권한/스키마별 가산 grant의 정확한 상태를 일괄 GRANT로 복원할 수 없기 때문이다. 실패한 dbmate transaction은 함수·기본 ACL·history를 유지한다. 따라서 최신 DB에서 rollback을 반복해 initial down으로 내려가지 않는다. 되돌리기는 writer 중지 후 기존 앱과의 문맥 호환을 확인하고, 승인한 후속 migration으로 수정한다. 최신 격리 DB의 완전 정리는 해당 작업 전용 클러스터를 종료/폐기하며 초기 down 시험은 initial만 적용한 별도 격리 단계에서 한다.

down은 데이터 복구가 아니며 schema down/DB restore는 외부 발주·송장 반영을 취소하지 않는다. 운영 쓰기가 시작됐으면 drop/down 대신 writer 정지 후 roll-forward를 기본으로 검토한다. 데이터 손실을 수반하는 restore는 별도 승인·RPO/RTO·외부 사실 대조가 필요하다. down 뒤에도 사전 준비한 역할과 `public` CREATE 권한 제한은 유지한다.

PITR 복원은 네트워크 격리·scheduler/outbox/외부 쓰기 중지→DB 밖 epoch 증가→회수/가림 원장과 적용 판 대조→PII/객체 정리→외부 불명 작업 대조→옛 명령/허가/AI 인수 차단→읽기 확인→승인된 쓰기 재개 순서다. 이번 시험은 PITR·객체/KMS·외부 원장 복구나 RPO/RTO 실측이 아니다.

## 후속 계약

R30에 따라 G09-A~L은 T277-17, GAP-10~12는 T277-18에서 해당 모듈 구현 전에 수렴한다. NULL 공급가 clear는 만들지 않으며 실제 0원과 미상 NULL을 구별한다. form 선택 목록에 구매 수량/금액, 임의 TTL/활성 약관 registry/재가입 정책을 추가하지 않았다. T277-19의 DEC-035 보존·파기 개정은 별도 계약/후속 migration 대상이며 이 첫 파일을 소급 편집하지 않는다.
