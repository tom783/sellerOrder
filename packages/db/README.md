# @sellerorder/db

- 마이그레이션: `migrations/*.sql`(dbmate 형식, `-- migrate:up` / `-- migrate:down`). 작성자는 데이터베이스 설계(DB.md M01~M05).
- 이미 적용한 마이그레이션은 고치지 않고 새 파일로 고친다. `db:migrate`는 `--strict`(순서가 어긋나면 실패)로 돈다.
- 스키마 push·reset으로 마이그레이션을 대신하지 않는다(DB.md M05). 이 패키지에는 그런 명령이 없다.
- `db:migrate`·`db:dump`는 `DATABASE_URL`을 읽고, dump에는 `pg_dump`가 필요하다. `schema.sql`은 첫 마이그레이션 PR부터 커밋해 schema diff에 쓴다.
