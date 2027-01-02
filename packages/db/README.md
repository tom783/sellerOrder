# @sellerorder/db

- 마이그레이션: `migrations/*.sql`(dbmate 형식, `-- migrate:up` / `-- migrate:down`). 작성자는 데이터베이스 설계(DB.md M01~M05).
- 이미 적용한 마이그레이션은 고치지 않고 새 파일로 고친다. `db:migrate`는 `--strict`(순서가 어긋나면 실패)로 돈다.
- 스키마 push·reset으로 마이그레이션을 대신하지 않는다(DB.md M05). 이 패키지에는 그런 명령이 없다.
- `db:migrate`·`db:dump`는 `DATABASE_URL`을 읽고, dump에는 `pg_dump`가 필요하다. `schema.sql`은 첫 마이그레이션 PR부터 커밋해 schema diff에 쓴다.

첫 스키마는 DB `0.1.0-draft.5`/R30의 확정 저장 모델 76개 테이블이다. SQL migration이 원본이고 `src/database.ts`는 실제 PostgreSQL catalog에서 생성한 Kysely 타입이다. `bigint`·`numeric`·`xid8`는 pg 기본 codec의 문자열이며 금액·epoch를 JS Number로 바꾸지 않는다. `timestamptz`는 Date, `bytea`는 Buffer다.

- 실행·역할 사전 조건·호환·중단·복구: [첫 마이그레이션 runbook](../../docs/db/first-migration-runbook.md)
- 입력 판·M05·V01~V17 실행/미실행: [T277-16 검증 기록](../../docs/db/T277-16-verification.md)
- 후속 판매자 검사·함수 기본 권한·down 거부: [T277-24 검증 기록](../../docs/db/T277-24-verification.md)
- R59/R60의 모든 run 취소 근거·CAN01 원 시각·guard/down 메시지: [작은 후속 검증](../../docs/db/T277-34-r59-verification.md) · [적용 인계](../../docs/db/T277-34-r59-runbook.md). G11 계정 저장 구현과 구분한다.
- 보관 후속(draft.6, 당시 78개 테이블): [T277-26 검증 기록](../../docs/db/T277-26-verification.md) · [실행/복구·R35 차단 경로](../../docs/db/T277-26-runbook.md). 7일/30일 경로와 owner 전용 기록 primitive를 분리하며, 전체 기록 파기 개방은 T277-27 관문으로 차단한다.
- 사업자명(T277-117): 계약·적용 순서·되돌리기는 [DB.md §20](../../docs/contracts/DB.md), 시험은 `scripts/verify-business-name.ts`(`db:verify`에 포함). `sellers.name`은 화면·상대에게 쓰지 않는다.
- 홈 할 일의 상품·판매 옵션 대상(T277-125): 계약·판정식·적용 순서·되돌리기는 [DB.md §22](../../docs/contracts/DB.md), 시험은 `scripts/verify-home-snapshot-targets.ts`(`db:verify`에 포함). 판정식 SQL은 시험이 DB.md에서 읽어 그대로 실행한다.
- 기다리는 주문이 있는 상품을 "발주 준비 안 됨"과 한 번만 세기(T277-255): 식은 [DB.md §22.6](../../docs/contracts/DB.md), 규칙은 §27.14, 시험은 `scripts/verify-schedule-count.ts`(`db:verify`에 포함). 조회 시간은 `scripts/measure-schedule-count.ts`로 재며 `db:verify`에는 넣지 않는다.
- 차수의 전송 방식·전달 경로 고정, 자체 출고 전이, 보낼 발주 할 일(T277-140): [DB.md §24](../../docs/contracts/DB.md), 시험은 `scripts/verify-self-dispatch.ts`(`db:verify`에 포함). 홈 snapshot 저장 시간은 `scripts/measure-home-snapshot.ts`로 재며 `db:verify`에는 넣지 않는다.
- 자체 출고 차수가 보내기와 공급사 취소 확인으로 새는 길 막기(T277-159): [DB.md §24.4](../../docs/contracts/DB.md), 시험은 `scripts/verify-self-dispatch-guard.ts`(`db:verify`에 포함).
- 파일 최초 검사 결과(T277-142): 계약·부르는 순서·되돌리기는 [DB.md §25](../../docs/contracts/DB.md), 시험은 `scripts/verify-file-inspection.ts`(`db:verify`에 포함). 시험 자료도 `scripts/file-asset-test.ts`의 두 함수로 만든다. `file_assets` 직접 INSERT는 이 판 전의 자료를 흉내 낼 때만 쓴다.
- 검사 목록 v2와 검수 사진의 JPEG 미리보기 참조·삭제 확인(T277-200): 계약·worker가 지킬 순서·되돌리기는 [DB.md §25.9·§25.10](../../docs/contracts/DB.md), 시험은 `scripts/verify-file-preview.ts`(`db:verify`에 포함).
- 취소 중단과 가림 기한(T277-163): 종결 상태 한곳, 수집 시각의 근거, 닫지 못한 클레임을 찾고 고치는 SQL은 [DB.md §26](../../docs/contracts/DB.md), 시험은 `scripts/verify-cancel-stop.ts`(`db:verify`에 포함).
- 자리를 비운 동안의 안내(T277-186): 홈을 여는 문장·세는 문장·확인하는 문장·읽는 문장과 서버가 지킬 것은 [DB.md §28](../../docs/contracts/DB.md), 시험은 `scripts/verify-home-visits.ts`(`db:verify`에 포함). 네 문장은 시험이 DB.md에서 읽어 그대로 실행한다.
- 홈 스냅샷의 발주서별 가장 이른 발송 기한과 초과 주문 수, 원본 발송 기한의 저장 규칙(T277-209): 뜻·모름·읽는 법·적용 순서와 되돌리기는 [DB.md §24.10·§27.8](../../docs/contracts/DB.md), 시험은 `scripts/verify-home-snapshot-deadline.ts`(`db:verify`에 포함).
- 직접 전달 발주 파일의 판과 확인 기한(T277-157): 파일 판·받은 기록·전달함 기록, 취소를 묻는 두 답, 확인완료의 셈, 확인 기한은 [DB.md §23](../../docs/contracts/DB.md)과 §19.29.1·§27.7, 시험은 `scripts/verify-manual-handoff*.ts` 네 개(`db:verify`에 포함)와 `scripts/verify-manual-handoff-upgrade.ts`(`db:verify:migrations`에 포함)다. 시험 자료는 `scripts/manual-handoff-fixture.ts`로 만든다.
- 발송 확정과 닫힌 차수의 빈틈(T277-176): 확정 없는 전송중, 확정한 차수의 줄 옮기기, 취소된 차수에 남는 주문의 거부와 적용 전에 세는 조회는 [DB.md §24.11](../../docs/contracts/DB.md), 다시 보내기의 업무 키는 §6.7, 시험은 `scripts/verify-dispatch-freeze.ts`·`verify-dispatch-freeze-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-dispatch-freeze-upgrade.ts`(`db:verify:migrations`에 포함)
- 양식 저장의 공급처, 끝난 줄과 제외, 품목명과 할 일의 짝(T277-205): 규칙과 상품 공급처를 바꿀 때 SKU를 고치는 문장은 [DB.md §16.2·§22.4](../../docs/contracts/DB.md), 시험은 `scripts/verify-template-supplier.ts`·`verify-template-supplier-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-template-supplier-upgrade.ts`(`db:verify:migrations`에 포함)다. 시험 자료는 `scripts/template-supplier-fixture.ts`로 만든다.
- 남은 주문과 오늘 보낸 주문, 끝난 줄의 고정(T277-194): 홈 스냅샷의 `remaining`, 두 수를 세는 법과 조회, 한 번 끝난 발주 줄을 고치지 못하고 틀린 종료 시각과 미래의 전달을 거부하는 규칙은 [DB.md §24.12](../../docs/contracts/DB.md), 시험은 `scripts/verify-snapshot-remaining.ts`(`db:verify`에 포함)와 `scripts/verify-snapshot-remaining-upgrade.ts`(`db:verify:migrations`에 포함)이다. 운영 DB에는 적용하지 않았다.
- 공급처 발주 시각과 쉬는 날(T277-184): 일정과 쉬는 날의 표, 쓰는 값의 view, 차수의 예정 시각과 TRN-PO-41, 두 할 일의 저장 조건, 적용과 되돌리기는 [DB.md §27](../../docs/contracts/DB.md), 시험은 `scripts/verify-dispatch-calendar.ts`·`verify-dispatch-slot.ts`·`verify-dispatch-calendar-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-dispatch-calendar-upgrade.ts`(`db:verify:migrations`에 포함). 다음 발주 시각의 계산은 서버 함수 하나이고 `scripts/dispatch-calendar-ref.sql`은 시험용 대역이다. 많은 자료의 시간은 `scripts/measure-dispatch-calendar.ts`로 따로 잰다.
- 판을 문장마다 올리기(T277-226): 줄마다 잠그고 문장마다 한 번 올리는 표와 까닭, 판을 견주는 곳, 적용과 되돌리기는 [DB.md §12.1](../../docs/contracts/DB.md), 잰 시간은 §27.11, 시험은 `scripts/verify-mutation-propagate.ts`(`db:verify`에 포함)와 `scripts/verify-mutation-propagate-upgrade.ts`(`db:verify:migrations`에 포함)이다.
- 상품의 공급처나 연결을 바꿔 옮기는 저장(T277-206): 옮긴 기록(TRN-ORD-46·47), 빈 발주서 닫기(TRN-PO-42), 보내는 중에 빼기 막기, 서버가 쓸 순서와 거부하는 때, 적용 전에 세는 조회는 [DB.md §27.6.1](../../docs/contracts/DB.md), 시험은 `scripts/verify-supplier-switch.ts`·`verify-supplier-switch-guard.ts`·`verify-supplier-switch-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-supplier-switch-upgrade.ts`(`db:verify:migrations`에 포함)다. 서버를 흉내 내는 SQL 대역은 `scripts/supplier-switch-fixture.ts`이고, 저장 시간은 `scripts/measure-supplier-switch.ts`로 재며 `db:verify`에는 넣지 않는다.
- 상태를 바꿀 때의 사건 검사가 색인을 타게 하기(T277-245): 규칙은 그대로이고 바꾼 조건, 적용과 되돌리기, 잰 시간은 [DB.md §27.11](../../docs/contracts/DB.md), 사건의 대상 열을 늘릴 때 함께 고칠 것은 §19.27.3, 시험은 `scripts/verify-state-event-index.ts`(`db:verify`에 포함)와 `scripts/verify-state-event-index-upgrade.ts`(`db:verify:migrations`에 포함)다. 옛 사건이 쌓인 때의 시간은 `scripts/measure-state-event.ts`로 재며 `db:verify`에는 넣지 않는다.
- 취소가 온 주문을 끝내기와 받는 사람 정보의 기한(T277-171): 전이와 짝, 조합 표, 회차, 이미 있는 자료의 조회, 서버의 의무는 [DB.md §29](../../docs/contracts/DB.md), 시험은 `scripts/verify-cancel-close.ts`·`verify-cancel-close-retention.ts`·`verify-cancel-close-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-cancel-close-upgrade.ts`(`db:verify:migrations`에 포함)다.
- 새 홈 조회 값을 홈 스냅샷에 고정하기(T277-259): 값마다의 나눔, NULL의 뜻, 빠진 주문의 규칙, 서버의 의무는 [DB.md §30](../../docs/contracts/DB.md), 시험은 `scripts/verify-home-snapshot-facts.ts`(`db:verify`에 포함)와 `scripts/verify-home-snapshot-facts-upgrade.ts`(`db:verify:migrations`에 포함), 시간은 `MEASURE_ONLY=facts node scripts/measure-home-snapshot.ts`다.
- 발주서를 보내는 중에 온 취소(T277-256): 판정 하나, 조합 표, 두 세션, 할 일 "취소 확인"에 쓸 값, 이미 있는 자료의 조회, 서버의 의무는 [DB.md §31](../../docs/contracts/DB.md), 시험은 `scripts/verify-send-result.ts`·`verify-send-result-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-send-result-upgrade.ts`(`db:verify:migrations`에 포함)다.
- 클레임이 끝난 뒤의 할 일과 늦은 "전달함"(T277-286): 홈 스냅샷의 두 종류와 새 열은 [DB.md §30.11](../../docs/contracts/DB.md), TRN-CAN-47은 §23.13, 시험은 `scripts/verify-claim-followup.ts`·`verify-claim-followup-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-claim-followup-upgrade.ts`(`db:verify:migrations`에 포함)다.
- 회수와 교환이 끝나는 길(T277-253): 전이와 짝, 교환 재발송의 멈춤, 교환 승인 뒤 다른 결과의 기한, 돌려보내기, 이미 있는 자료의 조회, 서버의 의무는 [DB.md §32](../../docs/contracts/DB.md), 시험은 `scripts/verify-return-exchange.ts`·`verify-exchange-outcome.ts`·`verify-exchange-retention.ts`·`verify-exchange-beside.ts`·`verify-exchange-concurrency.ts`(`db:verify`에 포함)와 `scripts/verify-return-exchange-upgrade.ts`(`db:verify:migrations`에 포함)다.
- "정상 자동 처리 중"은 준비된 상품만 셈(T277-301): 준비됨을 홈 스냅샷에 고정하는 열과 식, 적용 순서와 되돌리기는 [DB.md §22](../../docs/contracts/DB.md), 시험은 `scripts/verify-ready-count.ts`(`db:verify`에 포함)와 `scripts/verify-ready-count-upgrade.ts`(`db:verify:migrations`에 포함)다.
- `db:schema:record`: migration 적용 DB에서 `schema.sql`과 `schema-security.json` 생성. 검토한 변경만 커밋한다.
- `db:schema:check`: dump·역할/ACL·함수 기본 ACL·소유자·migration 파일 checksum·history 집합 대조. dbmate history 자체는 version만 저장한다.
- `db:types` / `db:types:check`: catalog에서 타입 생성 / 현재 타입과 대조.
- `db:verify`: 명시한 격리 DB에서 52개 제약/권한 시험 후 데이터 rollback.
- `db:verify:migrations`: **빈 격리 DB** clean install·drift 음성 시험·재실행·보안 down 거부. `DB_VERIFY_DATABASE_URL`과 `DB_VERIFY_ISOLATED=1` 필요. 첫 revision up/down/up·데이터 보존 upgrade는 별도 빈 DB에서 `pnpm --filter @sellerorder/db exec node scripts/verify-migrations.ts --from-initial`로 실행한다.
- `db:prepare:isolated`: 빈 격리 로컬/CI DB의 NOLOGIN 역할 준비 전용. 운영 권한 설정 명령이 아니다.
- `db:verify:retention:suite`: 이 작업 소유 `/tmp/sellerorder-t27726-*` socket의 빈 PG17 DB만 허용한다. clean/initial/직전 보안판 upgrade·부적합 사건·보관/경합/실행계획·실제 합성 dump/restore를 새 DB에서 검증한다. 기존 DB는 재사용하거나 삭제하지 않는다. `DB_VERIFY_ISOLATED=1`·`DB_VERIFY_DATABASE_URL`과 `dbmate`/`pg_dump`/`pg_restore` PATH가 필요하다. 전체 기록 primitive 시험은 owner 전용이며 운영 기능 개방이 아니다.

앱 역할은 `so_insert_command_receipt(...)`로만 receipt를 삽입한다. 이 함수는 tenant/typed actor와 DB UNIQUE를 검사하며 HTTP 멱등 재생·인증·대상 권한·digest 충돌 응답은 BE가 처리한다. 상태 변경은 이전 `version` 조건을 쓰고 새 `version=이전+1` 및 같은 transaction의 `state_events`를 함께 기록한다. `so_transition_rules()`가 전이 ID·도메인·대상 열의 실제 대응표다. `transaction_id`/`aggregate_version`은 그 원자성 검사를 위한 DB 내부 증거이며 Product 등 합성 revision의 구현이 아니다.

T277-17 draft.7의 현재 물리 경계는89개 테이블·추가 `20261214021000_g09_core.sql`이다. [실행/복구](../../docs/db/T277-17-core-runbook.md)·[고정 입력/검증/미실행](../../docs/db/T277-17-core-verification.md)을 소비한다. 상태 version과 업무 mutation_revision, 공통 일정 PUT의 정확히1회, worker 연락처 ACL, enqueue typed 입력과 원 사건 완결성을 구분한다.

- `db:verify`는 기존52개와 G09 직접 제약/실제 로그인·경합 검사를 이어 실행한다.
- `db:verify:g09`, `db:verify:g09:concurrency`는 명시된 격리 DB에서만 실행한다. 후자는 합성 자료를 commit하고 실제 임시 non-superuser 로그인을 만든 뒤 역할을 제거한다. 운영/공유 DB용이 아니다.
- `db:verify:migrations`는 기존 clean/history/drift 뒤 선행3개 자료 upgrade/부적합 원 사건의 원자 차단을 새 격리 DB에서 검사한다. 과거3개 checksum을 보존한다.
- 입력 snapshot/근거와 mutation_revision·DB 발급 순서는 생성 타입에서도 직접 갱신하지 못하게 투영한다. 실제 HTTP/서비스 인증/복호화/스케줄러/운영 보장은 각 소비자의 별도 인수다.


R58의 DB draft.8은 기존4개 바이트를 보존하고 `20261214043600_unmatched_cancel.sql`로 TRN-ORD-34만 추가한다(89테이블 유지, catalog180+1). `db:verify`에는 승인 취소 경로의 실제 commit/부정·tenant 검사가, `db:verify:migrations`에는 직전4개 upgrade/기존 카탈로그·사건/함수 OID·ACL과 preflight 권한·전역 집계/실패 전달 검사가 추가됐다. 이 검사는 격리 합성 자료를 commit할 수 있으므로 운영에서 실행하지 않는다. [별도 R58 증거](../../docs/db/T277-17-r58-verification.md)와 [same-SHA migrate 인계](../../docs/db/T277-17-core-runbook.md)를 따른다. 운영 pnpm/소스트리/--record/types 검사·fixture는 전제하지 않는다.

T277-242는 `20261230010000_marketplace_shipped.sql`로 판매처에서 이미 발송된 주문을 끝내는 저장을 더한다. `db:verify`에 전이·받은 파일·두 세션·저장 시간 시험 넷, `db:verify:migrations`에 직전 판에서 올리고 내리는 시험 하나가 있다. 판매처에서 읽은 송장은 `submitted_by`와 `carrier_code`가 비므로 생성 타입이 null을 받는다. 규칙과 적용 순서는 [DB.md §36](../../docs/contracts/DB.md)이다.

T277-381은 `20261230030000_auth_read_access.sql`로 읽기의 확인(`so_assert_auth_read`)과 사람마다의 확인용 행(`auth_access_gates`)을 더한다. `db:verify`에 확인이 읽는 값, 두 확인의 비교, 두 세션 시험 셋, `db:verify:migrations`에 직전 판에서 올리고 내리는 시험 하나가 있다. **`so_assert_auth_access`의 조건을 고치면 `so_assert_auth_read`와 trigger도 함께 고친다.** 서버가 지키는 것과 켜는 조건, 적용 순서는 [DB.md §38](../../docs/contracts/DB.md)이다.

T277-391은 `20261230040000_snapshot_source_refs.sql`로 스냅숏 표에서 업무 행을 가리키는 외래 키 18개를 없앤다. 읽기가 스냅숏을 넣으며 저장과 교착하지 않게 하려는 것이다. **업무 행을 가리키는 스냅숏 열을 더하면 외래 키를 걸지 않고 `so_snapshot_source_refs()`에 적는다**(DB.md §39). `verify-snapshot-source-refs.ts`가 지키고, 되돌리기는 `verify-snapshot-source-refs-upgrade.ts`가 본다.

T277-359는 `20261231010000_revived_exclusion.sql`로 판매자가 되살린 제외를 `양식 필수 칸 비어 있음`으로 다시 뺄 수 있게 하고, 비운 되살리기를 `po_exclusions.last_override_by`·`last_override_at`에 남긴다. 이 두 열은 DB만 적는다(DB.md §16.3.1). 생성 타입도 `template_transaction_id`처럼 넣기와 고치기를 막고, `db-owned-columns.type-test.ts`가 `tsc`에서 지킨다. `verify-revived-exclusion.ts`와 두 세션 시험, 올리고 되돌리는 시험이 하나씩 있다.

같은 카드의 `20261231020000_unlink_exclusion_reason.sql`은 연결을 풀며 고쳐 쓴 제외의 사유를 `매칭 필요`로만 받는다(DB.md §34.3). `verify-unlink-exclusion.ts`와 `verify-unlink-exclusion-upgrade.ts`가 지킨다.

T277-358은 `20261231030000_exclusion_reason_check.sql`로 `po_exclusions.reason`을 DB.md §16.3.1의 열세 값만 받게 하고, `20261231030100_exclusion_reason_validate.sql`로 있던 행을 확인한다. **올리기 전에 §16.3.1의 조회로 표에 없는 값을 센다. 시험도 표의 값만 쓴다.** `verify-exclusion-reason.ts`와 `verify-exclusion-reason-upgrade.ts`가 지킨다.

같은 카드의 `20261231040000_exclusion_write_transaction.sql`은 연결을 풀며 쓴 제외인지를 행의 `xmin` 대신 `po_exclusions.write_transaction_id`로 가르고, 검사를 먼저 당긴 뒤 넣는 길도 막는다(DB.md §34.3). 이 열은 DB만 적는다. `verify-unlink-exclusion-write.ts`와 `verify-exclusion-write-upgrade.ts`가 지킨다.

T277-295는 `20270102010000_line_left_unsent.sql`로 발주 줄을 끝내는 순간 보내기 전에 빠진 줄인지를 `po_lines.left_unsent`에 적는다(DB.md §27.6.1). 이 열은 DB만 적고, 거짓과 NULL(이 판 전에 끝난 줄)은 판정이 같다. **확실한 실패의 까닭(`TRN-PO-07`의 세 값)을 바꾸면 이미 적힌 줄을 어떻게 볼지 함께 정한다.** `verify-line-left-unsent.ts`가 장면과 변이를, `verify-line-left-unsent-concurrency.ts`가 두 세션을, `verify-line-left-unsent-upgrade.ts`가 올리기와 되돌리기를 본다.

T277-393은 `20270102030000_home_unfinished_orders.sql`로 홈을 만든 때 연결 할 일의 끝나지 않은 상품주문 수를 `read_snapshot_tasks.unfinished_order_count`에 저장한다(DB.md §30.3). **이 열을 쓰는 서버보다 먼저 올린다.** 서버가 먼저면 홈 저장이 통째로 `42703`으로 실패한다. 되돌릴 때는 서버가 먼저고 홈 스냅숏은 지우지 않는다(DB.md §30.8). `verify-home-unfinished-orders.ts`가 값과 거부와 변이를, `verify-home-unfinished-orders-upgrade.ts`가 올리기와 되돌리기, 두 세션을 본다.

T277-365는 `20270102040000_po_line_number.sql`로 발주 줄마다 우리 번호 여덟 글자를 `po_lines.line_number`에 적는다(DB.md §16.6). 번호는 DB만 붙이고, 이미 있는 줄에는 올릴 때 함께 붙는다. **`po_lines`에 줄을 넣는 시험은 이 열을 적지 않고, 번호가 붙은 줄의 `supplier_id`는 바꾸지 않는다.** 번호를 붙이는 trigger만 `ENABLE ALWAYS`라 `session_replication_role=replica`에서도 돈다. `verify-po-line-number.ts`가 글자와 거부와 찾기를, `verify-po-line-number-concurrency.ts`가 두 세션을, `verify-po-line-number-upgrade.ts`가 올리기와 되돌리기를 본다.

T277-401은 `20270103010000_maybe_sent.sql`로 공급처가 받았는지 모르는 실패가 한 번이라도 있던 차수의 주문을 전 공급처에 둔다(DB.md §27.6.1·§31.2). 차수의 사건을 다 적기 전의 보류·빼기·취소도 거부한다(§31.3). **시험에서 한 저장에 차수의 상태를 여러 번 바꿀 때는 그 사건을 모두 적은 뒤에 줄을 끝낸다.** `verify-maybe-sent.ts`가 빼는 길과 그 뒤의 일, 연결 변경, 세는 조회를, `verify-maybe-sent-substitute.ts`가 품절 뒤의 대체 공급처를, `verify-send-event-order.ts`가 사건을 늦게 적는 차례를, `verify-maybe-sent-upgrade.ts`가 올리기와 되돌리기와 적용 전에 세는 조회를 본다.
