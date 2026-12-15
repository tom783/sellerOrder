# T277-46 공급처 양식판 적용·복구와 BE 인수

작성 데이터베이스 설계 · 계약 draft.12 §16 · R79/R87 · 2026-12-15. 파일 작성/격리 PG17 검증용 문서이며 운영 실행 승인이 아니다. 기존 [첫 runbook](first-migration-runbook.md)과 [T277-44 인계](T277-44-local-identity-handoff.md)의 역할·G11·local gate·운영 이름 배제 조건도 유지한다.

## 실행 전

1. 실행자 DevOps가 오너의 대상 환경·실행 승인을 확인한다. 실제 DB 이름/연결·역할·PG17·backup/PITR/복구 가능성을 확인하고 비밀 DSN은 출력하지 않는다. 운영·staging·복구에 예약 로컬 이름을 쓰지 않는다.
2. 적용 원본은 [고정 입력](evidence/T277-46-implementation-inputs.json)의 R87 main91f236a·PR49 날짜 정책과 기존10개 SQL이다. 새 파일은 `20261214160000_supplier_templates.sql` **하나**다. 적용 DB의 `schema_migrations`와 배포 파일 hash가 다르거나 미지원 순서가 있으면 중단한다.
3. 작업 중인 writer/Job·미확인 외부 쓰기를 대조하고 필요한 drain을 수행한다. 새 양식 writer는 T277-47의 API/BE/파서·파일 writer 인수 전에는 켜지 않는다. 기존 API의 파일 자산 ID를 새 양식판 ID로 바꾸지 않는다.
4. 현재 자료의 공급처 자산 참조·동결 차수·preview/Job의 연결을 값 없이 집계한다. 원본 파일을 다시 읽거나 원본 주문/수취인 값을 preflight 로그에 출력하지 않는다. 다음 조회는 상태 확인 예시이며 자동 보정 명령이 아니다.

```sql
SELECT count(*) FROM suppliers WHERE template_asset_id IS NOT NULL;
SELECT count(*) FROM purchase_orders WHERE frozen_at IS NOT NULL;
SELECT count(*) FROM batch_preview_assets;
SELECT count(*) FROM job_input_snapshots WHERE kind='supplier.upload';
SELECT version FROM schema_migrations ORDER BY version;
```

새 migration은 신규표/nullable FK만 더하고 과거 자료·양식 asset·template_revision을 새 판으로 추정하지 않는다. nullable snapshot의 기존 값은 미상으로 남는다. SQL 원본 자체가 승인 입력과 다르거나 기존자료의 참조 정합성이 깨졌다면 중단하고 별도 원인을 조사한다. 운영 자료를 새 기본값으로 맞추지 않는다.

## 적용과 중단

### 운영: 같은 SHA의 migrate 이미지

T277-67 문서 정정 기준은 [승인 CI_PLAN draft-9](https://github.com/tom783/sellerOrder/blob/12f55e7f599f25cc7477c3cf4139ad75773fea6e/docs/tech/CI_PLAN.md) 4절·4-3절과 [G09 런북의 same-SHA migrate 이미지 배치 계약](T277-17-core-runbook.md#same-sha-migrate-이미지의-배치-계약)이다. [draft-10 대조판](https://github.com/tom783/sellerOrder/blob/eb8c75c66825b1c05887fcbe941b24b7f105db01/docs/tech/CI_PLAN.md)의 preflight 신원 미확정·배포 차단 명시와도 대조했다. 운영은 승인된 같은 SHA 이미지의 진입점이 **고정 DBROOT**에서 아래 순서로 실행한다. 같은 SHA의 dbmate·migrations·schema.sql·schema-security.json·preflight SQL·번들 `scripts/schema-snapshot.mjs`와 그 runtime 의존/PG17 도구 배치를 함께 인수한다. 운영 이미지에 pnpm·저장소 소스 트리·격리 시험 도구를 요구하지 않는다. 이미지/진입점의 실제 구현·검수와 운영 실행 승인은 별도이며 이 문서 정정으로 완료 처리하지 않는다.

1. writer drain·DB 대상 대조·승인 SHA/파일 checksum 확인 뒤 선행 history와 적용 예정 파일을 확인한다.

   ```sh
   dbmate --migrations-dir ./migrations --schema-file ./schema.sql --migration-lock status
   ```

2. **migrate 전에** [G09 실행 신원과 사전점검](T277-17-core-runbook.md#실행-신원과-사전점검)을 충족한 승인 신원으로 같은 SHA의 preflight를 실행한다. 다음 명령의 `DATABASE_URL`은 이 단계에 승인된 실제 전역 검사 신원의 연결이어야 한다. migration LOGIN의 연결로 자동 대체하지 않는다.

   ```sh
   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f ./scripts/preflight-g09.sql
   ```

   현재 실행 역할은 검사 대상 **모든 seller를 가림 없이 읽을 실제 능력과 필요한 SELECT**를 갖춰야 한다. migration LOGIN·READ ONLY·owner 전환만으로 전역 읽기가 보장되지 않는다. `row_security=off`는 RLS 우회 권한을 주지 않으며 FORCE RLS 아래 owner의 `USING(true)` 정책만으로도 이 조건을 충족하지 못한다. 고정 6그룹에 BYPASSRLS를 추가하거나 preflight의 `row_security=off`를 완화하지 않는다.

   **전용 전역 읽기 신원의 선정·발급·실증은 미완료이고 별도 인프라/DevOps 후속이다.** 분리 권고안은 확정된 권한 계약이 아니다. 승인된 실제 신원으로 정상 자료의 4검사 0건·다른 seller에만 둔 합성 위반 탐지·RLS/SELECT 권한 부족 실패·프로세스 비정상 종료 전달을 격리 실증하기 전까지 **실제 배포 차단을 유지한다**. 기존 SQL의 READ ONLY/ROLLBACK과 `psql -X -v ON_ERROR_STOP=1`을 유지하고 진입점은 `set -eu` 또는 동등한 실패 전달로 하나라도 실패하면 다음 단계로 가지 않는다. 신원 제공·단계별 연결 선택을 문서 예시만으로 완료했다고 간주하지 않는다.

3. preflight 성공 후 승인된 migration 연결로 적용하고, 같은 SHA의 번들 checker를 검사 모드로 실행한다.

   ```sh
   dbmate --migrations-dir ./migrations --no-dump-schema --migration-lock migrate --strict
   node ./scripts/schema-snapshot.mjs
   ```

`--no-dump-schema`로 변경 불가 대조 원본을 보존하며 checker에 `--record`를 쓰지 않는다. migration 내부는 owner 역할·lock_timeout5초·statement_timeout60초의 단일 transaction이다. SQL 도중 실패하면 실패한 파일의 DDL/history 전체가 rollback되어야 한다(그 전에 성공한 파일의 history는 보존). lock 대기·권한·FK/CHECK·hash/drift·history 불일치가 있으면 재실행으로 밀어붙이지 않는다.

적용 뒤 history11개·신규5표/전체99표와 ENABLE/FORCE RLS·함수 PUBLIC 권한 회수·현재 참조 FK·codec CHECK·불변 trigger를 승인 artifact와 비교한다. 실제 운영 테이블 수가 다르면 임의로99를 정답 처리하지 않고 배포 기준판을 먼저 맞춘다. schema·역할/ACL·checksum drift 0과 기대 history를 번들 checker로 대조하고, G11 활성화·local gate·같은 SHA 기동/health의 공통 관문을 모두 유지한다.

런타임은 owner 직접/간접 비구성원·NOSUPERUSER·NOBYPASSRLS여야 한다. 신규 불변판/품목명/생성 snapshot 직접 DML은 주지 않고 승인 primitive만 쓴다. 다른 역할에 고정값 읽기를 추가하지 않는다. local identity 표/gate/세션·동의 권한을 이번 적용에서 열지 않는다.

### 로컬/CI 대응 명령과 types 인수

다음 pnpm 명령은 소스 트리와 고정 도구를 갖춘 **로컬/CI 환경의 대응 이름**이다. 운영 진입점의 실행 명령으로 사용하지 않는다.

```sh
pnpm --filter @sellerorder/db db:status
pnpm --filter @sellerorder/db db:migrate
pnpm --filter @sellerorder/db db:status
pnpm --filter @sellerorder/db db:schema:check
pnpm --filter @sellerorder/db db:types:check
```

`db:types:check`는 운영에서 실행하지 않고 **해당 배포 SHA의 CI가 검사를 실제 실행해 성공한 근거**를 인수한다. run의 headSha와 배포 SHA, 실제 DB/types 검사 단계·결과를 대조하며 **문서 전용 생략이나 검사 0건의 녹색은 실제 DB/types 검사 성공 근거가 아니다**. `db:verify*`·아래 suite는 합성 자료를 넣는 격리 시험 전용으로 운영 이미지/실행에서 제외한다.

## 새 소비자의 순서

- 등록/편집은 원 xlsx를 비영속 파싱해 codec 판1의 정적 구조만 조립한다. 원 자료 행·다른 시트·XML·원 파일/파일명/시트명을 저장하지 않는다. 미지원 서식은 원형 보존을 주장하지 않고 이유를 보여 저장을 멈춘다. 실제 원본 두 파일 전체의 스타일 수용은 파서가 별도 검증한다.
- 검증된 대표/user/seller·현재 세션/동의/Origin/CSRF를 공통 BE 경로에서 확인한 뒤 `so_publish_supplier_template`에 supplier root expected를 전달한다. 새 판과 현재 참조는 원자 저장한다. 후보/편집 취소/필수 오류는 primitive를 호출하지 않는다.
- 품목명은 옵션+현재 유효 공급처 관계에 `so_set_supplier_item_name`으로 저장한다. SKU 이름은 자동 확정하지 않는다. 품목 코드와 동기화하지 않는다. 같은 이름은 no-op, NULL은 해당 관계 비움이다.
- 파일을 준비할 때 필수 공백을 BE가 실제 값에서 검사한다. 배송 메모 미입력은 제외가 아니다. 필수 누락은 po_exclusions의 새 reason·동일 xid의 양식판/칸 근거·같은 item의 exception/target을 함께 저장한다. 제외 근거는 **양식판 직접 참조**라 생성 실패한 주문도 먼저 제외할 수 있다.
- 그 뒤 `so_create_batch_template_snapshot`으로 정상 행의 판/문자 사실을 고정한다. 새 양식판이 없으면 과거 자산 유무와 무관하게 기본 열이다(PR68·R100). 55000/LEGACY_TEMPLATE_UNRESOLVED로 내려받기를 막지 않는다. 예전 자산을 출력으로 재사용하지 않고 카카오 엑셀 공유는 고를 수 없으며, PR68 COPY.md의 예전 양식 안내를 보여 다시 올리도록 한다. snapshot만으로 구 양식의 출처를 합성하지 않는다.
- caller도 기존 user 인증 잠금 뒤 supplier→product→option→listing→item→batch 순서와 UUID 정렬을 지킨다. snapshot primitive는 실제 root 집합을 잠그고 다시 읽는다. freeze caller도 전제 root를 먼저 잠근 뒤 실제 선택 snapshot/판으로 batch를 갱신한다. raw batch UPDATE 후 supplier를 역순으로 잠그는 코드를 만들지 않는다. 40001/40P01의 HTTP 투영과 원자 재시도는 BE 소유다.
- 생성 파일은 snapshot의 비수취인 값과 현재 허용 원본 PII로 조립한다. 모든 셀은 문자이며 수식 요소/원 cache를 만들지 않는다. `=`, `+`, `-`, `@`와 앞0을 원문 그대로 보존한다. 날짜는 batch_date의 KST 연/월/일을 저장된 네 형식으로만 조립한다. 파일 생성 now() 날짜로 바꾸지 않는다.
- preview에 같은 snapshot/실제 file_assets ID를 연결한다. 이미 만든 파일은 현재 설정 변경으로 재작성하지 않는다. freeze는 선택한 snapshot을 고정하고, supplier.upload의 snapshot/기존 template_file_id를 같은 생성 파일에 연결한다. frozen_at은 DB→DB INSERT SELECT 또는 마이크로초를 보존한 시각 문자열로 전달한다. JS Date 절삭값으로 재조립하지 않는다.
- 일부 제외는 정상 행만 파일로 만들고, 전량 제외는 파일/공유/Job 전송을 만들지 않고 TRN-PO-15로 처리한다. DB는 빈 snapshot의 파일 연결/freeze를 거부한다. 예외 기한·알림·실제 값 공백/클레임 재조회·상태 전이는 BE가 소유한다.

구성1개의 낱개 수량은 주문 수×구성 units다. 구성2개 이상은 선택 칸이면 NULL→writer 문자 빈칸으로 보내고, 필수 칸이면 해당 주문만 필수 칸 누락 reason/칸 근거/exception/target을 같은 transaction에 저장해 제외한다. 사유 표시 문구는 PR68 COPY.md를 쓴다. 구성0개는 선택/필수와 무관하게 MAPPING_INCOMPLETE로 제외하고 상품 매칭 필요로 돌리며 빈칸으로 보내지 않는다(R100). BE는 기존 정렬 root를 잠그고 다시 읽은 실제 구성/값으로 행 단위 제외를 먼저 저장하고, 갱신된 batch mutation_revision으로 snapshot을 호출한다. 미제외 미정 행은 DB가23514로 차단하는 불변식 실패이며 UNIT_QUANTITY_UNRESOLVED 업무409/55000이 아니다. 나머지 정상 행은 같은 transaction에서 생성·파일 연결·freeze할 수 있다. 실제 XLSX writer·외부 전송/업로드·HTTP의 검증을 DB CHECK/합성 file_assets 시험과 혼동하지 않는다.

## 복귀와 보존

새 migration의 down은55000으로 차단한다. 새 writer를 닫고 확장 schema는 유지하는 전환 복귀를 우선 검토한다. 이미 생긴 불변판/생성 파일/상태 사실을 삭제하거나 과거 판을 current로 재지정하지 않는다. 수정은 새 판 또는 새 후속 migration의 roll-forward로 한다. restore/PITR은 승인된 DevOps 복구 절차로 수행하고 복구 epoch·가림/백업 잔존·local gate 조건을 다시 확인한다.

정제 고정값은 보내는 사람 개인정보일 수 있다. 설정/역사판의 별도 보관 기간을 임의로 정하지 않는다. 생성 파일은 기존 BR-009 파일 membership과 가장 이른 가림 시계로 정리하고 원 업로드 파일은 처음부터 남기지 않는다. 신규 FK를 전체 파기 graph에 포함해야 하며 기존 전체파기55000·T277-27/29 관문을 이번에 열지 않는다. DR-016의30일 진단 보관은 별도 T277-54다.

## 격리 검증 재현

PG17 도구·Node26.15/pnpm12.29를 PATH에 둔 격리 로컬 환경에서만 실행한다. suite는 매번 새 `/tmp` 클러스터/Unix socket·TCP 미수신·합성 자료를 만들고 자기 클러스터만 종료한다.

```sh
python3 packages/db/scripts/verify-supplier-template-suite.py <새-V1-label> --mutations
python3 packages/db/scripts/verify-supplier-template-suite.py <새-V2-label> --v2 --mutations
```

V2는 clean source에서 최종1회, 같은 원인 재실행은2회 상한이다. 같은 label의 근거 덮어쓰기는 거부한다. 현재 실행/실패와 미실행은 [검증 기록](T277-46-verification.md)을 따른다.
