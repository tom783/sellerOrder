# @sellerorder/db

- 마이그레이션: `migrations/*.sql`(dbmate 형식, `-- migrate:up` / `-- migrate:down`). 작성자는 데이터베이스 설계(DB.md M01~M05).
- 이미 적용한 마이그레이션은 고치지 않고 새 파일로 고친다. `db:migrate`는 `--strict`(순서가 어긋나면 실패)로 돈다.
- 스키마 push·reset으로 마이그레이션을 대신하지 않는다(DB.md M05). 이 패키지에는 그런 명령이 없다.
- `db:migrate`·`db:dump`는 `DATABASE_URL`을 읽고, dump에는 `pg_dump`가 필요하다. `schema.sql`은 첫 마이그레이션 PR부터 커밋해 schema diff에 쓴다.

첫 스키마는 DB `0.1.0-draft.5`/R30의 확정 저장 모델 76개 테이블이다. SQL migration이 원본이고 `src/database.ts`는 실제 PostgreSQL catalog에서 생성한 Kysely 타입이다. `bigint`·`numeric`·`xid8`는 pg 기본 codec의 문자열이며 금액·epoch를 JS Number로 바꾸지 않는다. `timestamptz`는 Date, `bytea`는 Buffer다.

- 실행·역할 사전 조건·호환·중단·복구: [첫 마이그레이션 runbook](../../docs/db/first-migration-runbook.md)
- 입력 판·M05·V01~V17 실행/미실행: [T277-16 검증 기록](../../docs/db/T277-16-verification.md)
- 후속 판매자 검사·함수 기본 권한·down 거부: [T277-24 검증 기록](../../docs/db/T277-24-verification.md)
- 보관 후속(draft.6, 현재 78개 테이블): [T277-26 검증 기록](../../docs/db/T277-26-verification.md) · [실행/복구·R35 차단 경로](../../docs/db/T277-26-runbook.md). 7일/30일 경로와 owner 전용 기록 primitive를 분리하며, 전체 기록 파기 개방은 T277-27 관문으로 차단한다.
- `db:schema:record`: migration 적용 DB에서 `schema.sql`과 `schema-security.json` 생성. 검토한 변경만 커밋한다.
- `db:schema:check`: dump·역할/ACL·함수 기본 ACL·소유자·migration 파일 checksum·history 집합 대조. dbmate history 자체는 version만 저장한다.
- `db:types` / `db:types:check`: catalog에서 타입 생성 / 현재 타입과 대조.
- `db:verify`: 명시한 격리 DB에서 52개 제약/권한 시험 후 데이터 rollback.
- `db:verify:migrations`: **빈 격리 DB** clean install·drift 음성 시험·재실행·보안 down 거부. `DB_VERIFY_DATABASE_URL`과 `DB_VERIFY_ISOLATED=1` 필요. 첫 revision up/down/up·데이터 보존 upgrade는 별도 빈 DB에서 `pnpm --filter @sellerorder/db exec node scripts/verify-migrations.ts --from-initial`로 실행한다.
- `db:prepare:isolated`: 빈 격리 로컬/CI DB의 NOLOGIN 역할 준비 전용. 운영 권한 설정 명령이 아니다.
- `db:verify:retention:suite`: 이 작업 소유 `/tmp/sellerorder-t27726-*` socket의 빈 PG17 DB만 허용한다. clean/initial/직전 보안판 upgrade·부적합 사건·보관/경합/실행계획·실제 합성 dump/restore를 새 DB에서 검증한다. 기존 DB는 재사용하거나 삭제하지 않는다. `DB_VERIFY_ISOLATED=1`·`DB_VERIFY_DATABASE_URL`과 `dbmate`/`pg_dump`/`pg_restore` PATH가 필요하다. 전체 기록 primitive 시험은 owner 전용이며 운영 기능 개방이 아니다.

앱 역할은 `so_insert_command_receipt(...)`로만 receipt를 삽입한다. 이 함수는 tenant/typed actor와 DB UNIQUE를 검사하며 HTTP 멱등 재생·인증·대상 권한·digest 충돌 응답은 BE가 처리한다. 상태 변경은 이전 `version` 조건을 쓰고 새 `version=이전+1` 및 같은 transaction의 `state_events`를 함께 기록한다. `so_transition_rules()`가 전이 ID·도메인·대상 열의 실제 대응표다. `transaction_id`/`aggregate_version`은 그 원자성 검사를 위한 DB 내부 증거이며 Product 등 합성 revision의 구현이 아니다.
