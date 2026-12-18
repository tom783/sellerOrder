본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-96-snapshot-identity@tom783/T277-96-snapshot-identity:f3262ba6b47b74fdef12523322e9785657d58c05 · 코드 검증93162be981d1bf869682c1f14323f385a6451724 · 선행4635a2c451cd2f6d76bebbd8efb487cf50d53794 · R167 조건부 승인 운영 인계 문서 보완.

# T277-96 SCR-05 외부 상품 ID 원문 저장·PG 검증·BE 인계

현재 상태는 DB 파일 구현·로컬 최종 V2 32명령 성공 및 R167 독립 DB 소스 검수 조건부 승인이다. R167은 원격 CI를 검수하지 않았으며, 아래 C1~C3와 최종 공동 head 관문을 충족한 독립 DB 판정의 최종 인수는 미완료다. 이 문서는 DB 작성/로컬 검증 증거다. 원장 T277-96·항목377의 done, 공동 PR 최종 승인, 운영 실행·병합·배포를 뜻하지 않는다. 원본 checkout과 다른 BE 작업 공간·repository·서비스 transaction·API.md·앱 fixture/seed·HTTP 회귀·CI/인프라는 수정하지 않았다. 최종 응답 모양은 승인 API §16을 유지하므로 API author 수정은 현재 필요하지 않으며, BE가 응답 필드/설명 변경을 발견하면 같은 공동 PR에서 API author 수정과 독립 API 검수를 받아야 한다.

## 입력·원인·DB 판단

R159 전문과 필수 db-schema/migration-playbook, dev-rules, work-protocol/team-dev/verification, PROJECT.md·wiki/index.md·CORE_VALUE를 대조했다. 최초에는 최종 솔트 입력이 없어 독립 조사 뒤 조정자에게 한 번 요청하고 멈췄다. 후속 확정 전달을 받은 뒤 `git fetch origin tom783/T277-94-snapshot-salt`와 `git rev-parse origin/tom783/T277-94-snapshot-salt`로 최종 SHA `4635a2c451cd2f6d76bebbd8efb487cf50d53794`를 확인하고 자기 브랜치를 그 계보로 fast-forward했다. 미커밋 파일/중간판·선행 검증 증거를 새 증분의 성공 근거로 소비하지 않았다.

기존 저장은 representative_listing_id FK·정확키 digest·표시/옵션 원문을 보존했지만 외부 상품 ID 원문은 보존하지 않았다. listing의 external_product_id는 mutation guard가 고정하지 않으며, 변경 후 현재 listing을 읽으면 최초 ListingConnectionIdentity를 재생할 수 없다. 새14판 `20261219040000_read_snapshot_connection_identity.sql`은 payload에 `external_product_id text COLLATE "C"` 하나를 추가하고 최초 원천 exact 비교를 의무화한다. 원본13판 SQL은 보존했다. 정본 계약은 [DB §18.7](../contracts/DB.md#187-t277-96-scr-05-identity-원문-고정--r159)이다.

| 항목 | 구현·검증 경계 |
| --- | --- |
| 원문 위치 | external_id payload 새 열에만 원문. root/token/tombstone/members에 새 원문 열/사본 없음. 기존 payload DELETE와 RLS 유지 |
| 최초 검증 | 같은 root build_xid의 대표 source/domain/원문/상품명/옵션과 전체 member 정확키·상태 대조. 누락/NULL/가짜·trim/NFC/소문자 변화 거부 |
| 고정 | source ID/옵션/상품명을 바꿔도 같은 snapshot의 보존 값·domain·digest가 같음. owner UPDATE와 앱 UPDATE 모두 거부 |
| 기존 행 | nullable ADD COLUMN/default 없음·backfill0. 12판 snapshot→13판→14판 및 13판 snapshot→14판 단계 시험 |
| 옵션 | 기존 option_text NOT NULL·원천 대조·불변 UPDATE guard로 이미 고정됨. 새 옵션 열 불필요. 빈값/공백/전후공백/NFC·NFD/A·a를 별개 값으로 PG 확인. raw_name 상품명/옵션 변경 뒤 기존 payload 유지 |
| 오류 | CHECK/NOT NULL의 실패 tuple 전에 입력을 검증하고 SCR-05 분기의 잘못된 UUID cast 등의 상세를 SQLSTATE 보존 일반 오류로 정제. app 및 격리 superuser 실제 오류 필드의 합성 원문 노출0 |
| 선행 보존 | guard의 SCR-05 분기 외 솔트/판·만료 scrub·token 순번 제거 동작 유지. binding/lock/cleanup 등 모든 비변경 함수 OID/본문/권한·설정/신원 불변. root/token의 salt·binding6열·TTL/정리도 실제 기존 회귀로 확인 |
| 생성 산출물 | 실제 PG17.12 catalog에서 schema.sql/schema-security.json/src/database.ts 생성. 새 열 SELECT string|null / INSERT string|null 명시 / UPDATE never. 기존 root actor/visibility SELECT nullable·INSERT 필수 및 salt SELECT nullable/INSERT Buffer 필수 유지 |

일반 SQL 구문·typed parameter 변환 전 오류, 원문 parameter 로깅까지 DB trigger가 숨긴다고 보장하지 않는다. BE는 parameterized query와 기존 안전한 오류 매핑을 사용하고 DB 오류 객체/detail/SQL parameter를 일반 로그/HTTP로 복제하지 않아야 한다. 작은 합성 데이터로 운영 성능·무잠금 migration·디스크 안전 삭제를 보장하지 않는다.

## 환경·실제 명령·사례

Node26.15.0·pnpm12.29.0·dbmate2.39.0·PostgreSQL17.12(Homebrew, arm64)다. 고정 Node PATH에서 frozen-lockfile 설치를 했고 lockfile 변경은 없다. 각 실행은 새 `/tmp/sellerorder-t27726-t277-96-*` cluster·고유 Unix socket이며 TCP listen_addresses는 빈 값이다. 검증 helper가 실제 DB명·PG17·Unix socket·TCP 미수신·app/cleanup LOGIN의 NOSUPERUSER/NOBYPASSRLS/NOINHERIT·권한을 확인한 뒤 합성 자료만 쓴다. 포트5432는 각 전용 socket에서만 쓰며 타 서버/공유 DB를 재사용하거나 종료하지 않는다. DSN/비밀은 출력하지 않는다. 종료 때 자기 pg_ctl만 stop한다.

공통 명령은 아래이며 `--record`는 격리 catalog 생성에만 사용한다. 운영 명령이 아니다.

```sh
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-01 --task T277-96 --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-02 --task T277-96 --identity-only --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH \
python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v1-03 --task T277-96 --identity-only --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
```

| 실행 | 실제 결과·증거 |
| --- | --- |
| V1-01 | [명령/exit/입력 source](evidence/T277-96-identity-v1-01.json)·[로그](evidence/T277-96-identity-v1-01.log). 빈 DB14판·catalog 생성·기존 RS/upgrade/솔트/양식 upgrade 성공 뒤 새 ID04 검증에서 실패. 앱 RLS에 UNIQUE detail이 생략되는데 반드시 있어야 한다고 잘못 단언한 검증 결함이다. ID01~03은 성공했고 SQL 제품 실패는 없었다. 원출력 보존 |
| V1-02 | [JSON](evidence/T277-96-identity-v1-02.json)·[로그](evidence/T277-96-identity-v1-02.log). 오류 detail 검증을 권한별로 고친 뒤 바뀐 identity 검증부터 실행. 12명령 모두0, ID01~05·schema/type 일치. 격리 superuser UNIQUE 상세에도 외부 원문 없음 |
| V1-03 | [JSON](evidence/T277-96-identity-v1-03.json)·[로그](evidence/T277-96-identity-v1-03.log). raw_name 원천 변경과 guard의 OID/ACL/설정 보존·서버 로그 원문 탐지를 보강한 최종 검증. 10명령 모두0, 실제 PG 오류33건 원문 노출0, PG 서버 로그 원문 표식0, schema/type 일치 |
| 정적 사전 확인 | 새 검증/타입 생성 TS eslint와 DB typecheck 성공. 생성 파일은 수동 수정하지 않음 |
| 최종 V2 | 아래 최종 증거 절에서 실행 commit·전체 명령 결과를 고정한다. 선행 T277-94 V2와 구별한다 |

ID01은 기존13판 checksum·source/행 무보충·12/13판 upgrade·재실행·비변경 함수와 guard ACL을 대조한다. ID02는 최초 대조·잘못된 새 쓰기·source 변경 후 고정·seller/actor/visibility 경계·app/owner 수정 거부다. ID03은 옵션 원문9종·외부 ID NULL/빈/공백·영역 분리·raw_name source 변경 뒤 고정이다. ID04는 PostgreSQL의 message/detail/where 등 실제 필드를 원문 표식과 비교하며 실패 상세가 기록으로 유출되지 않게 요약만 출력한다. ID05는 기존/신규 snapshot의 같은 TTL 정리·payload 원문0·tombstone 무원문·salt/binding6열·다른 살아 있는 snapshot 보존이다. +24h 직전/도달 이후·독립 home/SCR·cleanup 경합·40P01/40001 전체 생성 rollback은 동일 최종판 전체 V2의 기존 RS/SALT 회귀도 함께 확인해야 한다.

JSON에는 실제 명령/exit/stdout/stderr/source SHA가 있고, 로그는 커밋용 말미 공백만 정리한다. V1-03 이후 서버 로그는 원문 표식 발생 수·byte 수·SHA만 저장하고 원 서버 로그를 일반 증거에 복사하지 않는다. 이 원문 탐지는 합성 canary의 검증이며 모든 가능한 애플리케이션 로그를 검사한 결과가 아니다.

## BE·후속 DB 작성자 인수

1. 선행 T277-94 네 커밋이 공동 브랜치에 포함됐는지 먼저 대조하고 중복 cherry-pick하지 않는다. 그다음 이 T277-96 작성 증분만 가져간다. 정리/솔트 SQL을 다시 쓰지 않는다. 최종 원격 ref·전체 커밋 순서·migration checksum은 마지막 인계에 고정한다.
2. 최초 SCR producer가 대표 listing을 고르는 같은 RR transaction에서 external_id면 원천 external_product_id를 그대로 새 열에 넣고 raw_name이면 NULL을 명시한다. key_digest는 DB 발급값이다. root마다 CSPRNG salt32, 기존 build_xid/현재 인가/전체 member 원천 대조와 생성 재시도 상한을 유지한다.
3. **C2:** reader는 같은 snapshot payload의 external_product_id / display_product_name / option_text로 기존 ListingConnectionIdentity를 구성한다. external_id에서 NULL을 만나면 현재 listing의 ID/상품명/옵션으로 복원하거나 빈 문자열로 바꾸지 않고 기존 안전한 실패 경로로 처리한다. response kind·외부 필드·nullable 의미·정렬·memberCount·waitingOrderCount는 그대로이며 새 공개 오류를 만들지 않는다.
4. **C1:** SELECT nullable은 기존 external_id NULL과 정상 raw_name NULL을 구별한다. 운영 순서는 **SCR-05 발급 drain·중단 → 14판 적용 → 새 writer/reader 배포 → 살아 있는 snapshot 중 key_domain='external_id' AND external_product_id IS NULL이0건인지 확인(남으면 최초900초 자연 만료와 기존 cleanup 뒤 다시 확인) → reader 개방**이다. 14판 적용 뒤 구 writer의 원문 없는 INSERT는23514로 실패하므로 구 writer 발급을 다시 열지 않는다. 아래 읽기 전용 SQL/신원·scope 관문을 거치기 전에 신규 reader를 개방하지 않는다. backfill·강제 만료·TTL 연장·새 공개 오류는 없고 기존 token의 정당 만료410/+24h 뒤400은 유지한다.
5. HTTP 필수: 최초200→source ID/이름/옵션 변경→같은 snapshot/cursor identity·순서·전체수 불변, 새 snapshot은 변경값, 옵션 빈/공백/정규화 차이·raw_name/external_id 영역 분리, 다른 seller/actor/visibility 거부, 최초 writer 불일치 전체 rollback, 불변 payload 수정 거부, 잘못된 DB 입력의 HTTP/로그에 원문 노출0, legacy 혼합 경계·만료 cleanup 뒤410/forget400을 확인한다. C2의 external_id NULL 안전 실패·현재값 복원0과 C3의 DB 오류 문구 변화에도 SQLSTATE 기준 매핑·detail/parameter의 로그/HTTP 복사0을 실제 같은 head에서 입증한다. 이 HTTP 증거는 BE 소유이며 DB V2 보고를 완료 근거로 대신하지 않는다.
6. **C3:** writer는 parameterized query를 사용하고 DB error detail/parameter를 로그·HTTP로 복사하지 않는다. 오류 매핑은 개별 오류 문구가 아닌 SQLSTATE만 기준으로 한다. SCR-05 분기의 WHEN OTHERS 정제로 메시지가 일반화되므로 메시지를 파싱하지 않으며 SQLSTATE만 오류 의미로 소비한다. T277-94 인수의 binding6열·token 허용 열 SELECT·현재 요청 salt 재해시·새/구 fingerprint판·cleanup scrub/forget CASCADE·동시 생성/정리 경합도 유지한다. API 응답 설명 변경이 필요하면 조정자가 API author의 같은 PR 수정/독립 검수를 연결한다.
7. T277-99는 기존 R165 고정 코드 입력 `f3262ba6b47b74fdef12523322e9785657d58c05`에서 `20261219050000`의 별도 증분을 작성한다. R167 문서 보완 커밋 때문에 선행 계보를 다시 인수하지 않는다. 현재14판 guard의 전체 본문에서 출발하고 external ID exact 비교/오류 정제·13판 salt/scrub/token 가드와 생성 타입 특례를 유지한다. schema/security/type은 다음 실제 PG catalog에서 재생성한다.

BE repository/writer 소비·실제 HTTP 통합·개발 총괄 독립 DB 검수·공동 [PR #103](https://github.com/tom783/sellerOrder/pull/103) 최종 같은 head 원격7잡은 이 DB 작성 검증으로 대체할 수 없으며 미완료다. 최종 입력은 조정자에게 한 번 보고하고 R165에는 직접/중복 답변하지 않는다.

## 실행·호환·되돌리기

공동 PR의 같은 head에 대한 BE C2/C3 HTTP·원격7잡·독립 DB 판정 최종 인수는 아래 별도 관문이며 운영 실행 결과가 아니다. 운영 실행은 DevOps가 승인된 대상/backup/실행 신원/PG17.12/history·checksum을 대조한 뒤 별도로 수행한다. SCR-05 발급을 drain·중단한 상태에서14판을 적용하고 새 writer/reader를 배포한 다음 아래 SQL로 살아 있는 원문 누락0건을 확인한 뒤 reader를 개방한다. 구 writer 발급은 재개하지 않고, reader 개방 뒤에14판을 적용하는 순서는 허용하지 않는다. 공동 승인 자산에050000이 포함되면 승인된030000→040000→050000 순서의 migration을 모두 같은 중단 구간에서 적용한 뒤 새 공급자를 배포한다. 기존 cleanup을 migration 동안 drain했다면 적용/배포 후 승인된 기존 정리 경로를 재개할 수 있으나 SCR-05 발급 중단·reader 닫힘은0건 관문까지 유지한다. 실제 배포 승인·실행은 DevOps/총괄 소유다.

### C1 운영0건 관문 — 실제 운영 미실행

확인 대상은 **승인된 해당 DB의 모든 seller**다. 아래 SQL은 원문을 SELECT하지 않고 확인 시각·실행 신원·DB·scope·살아 있는 누락 payload 수만 반환한다. root/payload를 `(seller_id,snapshot_id=id)`로 결합하고 `kind='connection_rows'`, `expires_at>checked_at`, `payload_purged_at IS NULL`인 root의 external_id/원문NULL 행만 센다. 만료 시각과 같은 시각은 이미 만료이며, 정리된 최소 root도 살아 있는 payload에 포함하지 않는다. 이 count는 표시줄 누락 수이고 snapshot 수가 아니다.

실행 전 DevOps는 승인 기록의 실제 DB/환경·LOGIN/실행 역할·**모든 seller 조회 scope**가 이번 개방 대상과 같은지 확인하고, [첫 migration 인계의 전역 읽기 신원 조건](first-migration-runbook.md)을 충족한 별도 허용 운영 신원을 사용한다. 일반 app/cleanup 신원이나 seller GUC 하나를 지정한 조회, migration LOGIN/owner 전환·READ ONLY만으로 전역 조회를 충족했다고 보지 않는다. 고정6그룹의 NOBYPASSRLS를 바꾸거나 새 권한/신원을 이 문서로 발급하지 않는다. 허용 신원·scope가 미확정/미실증이면 **실패로 중단하고 reader를 닫아 둔다**. 기존 승인 same-SHA schema/security 대조에서 두 표의 FORCE RLS·SELECT 권한도 먼저 확인한다.

승인된 전역 조회 신원은 RLS에 의해 행이 가려지지 않을 능력(실제 실행 역할의 BYPASSRLS 또는 SUPERUSER와 두 표 SELECT)을 별도 승인 범위 안에서 실증해야 한다. 아래 `row_security=off`는 우회 권한을 주지 않으며, 현재 두 표의 FORCE RLS에 영향을 받는 신원이 실행하면 오류로 중단시킨다. 따라서 RLS가 숨긴 행을0건으로 받아들이지 않는다. 신원 확인을 통과하지 못하면 SQL을 실행하지 않는다. 실행 실패·권한 오류·결과 없음·scope/DB 불일치는0건이 아니다. psql 사용 시 `-X --set=ON_ERROR_STOP=1`로 실행하고 비밀 연결 정보는 출력하지 않는다.

```sql
BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY;
SET LOCAL row_security = off;

-- 이 신원이 승인된 전역 조회 신원인지 운영 승인 기록과 대조한다.
SELECT current_database() AS database_name,
       session_user AS login_role,
       current_user AS execution_role,
       r.rolbypassrls,
       r.rolsuper,
       has_table_privilege(current_user, 'public.read_snapshots', 'SELECT')
         AS can_select_roots,
       has_table_privilege(current_user, 'public.read_snapshot_connection_rows', 'SELECT')
         AS can_select_payload
FROM pg_catalog.pg_roles AS r
WHERE r.rolname = current_user;

WITH check_time AS MATERIALIZED (
  SELECT clock_timestamp() AS checked_at
)
SELECT current_database() AS database_name,
       session_user AS login_role,
       current_user AS execution_role,
       'all_sellers_in_database'::text AS checked_scope,
       t.checked_at,
       (
         SELECT count(*)
         FROM public.read_snapshots AS s
         JOIN public.read_snapshot_connection_rows AS p
           ON p.seller_id = s.seller_id
          AND p.snapshot_id = s.id
         WHERE s.kind = 'connection_rows'
           AND s.expires_at > t.checked_at
           AND s.payload_purged_at IS NULL
           AND p.key_domain = 'external_id'
           AND p.external_product_id IS NULL
       ) AS live_missing_external_id_payload_count
FROM check_time AS t;

ROLLBACK;
```

첫 결과의 실제 신원/DB가 승인 기록과 일치하고 `rolbypassrls OR rolsuper` 및 두 SELECT가 true여야 한다. 이 전제 미충족 결과는 폐기하고 중단한다. 두 번째 결과는 한 행이어야 하며 `checked_scope=all_sellers_in_database`·`checked_at`과 count를 함께 기록한다. count0은 이 확인 시각에 해당 DB 전체 seller의 살아 있는 누락 payload가 없다는 뜻이다. seller 하나의 count나 다른 DB의0으로 전 seller를 개방하지 않는다. 개방 대상이 여러 DB면 승인된 각 대상 DB에 같은 관문/증거가 필요하다.

count가 양수이면 reader를 닫아 둔 채 최초 asOf+900초의 자연 만료를 기다리고 승인된 기존 cleanup이 해당 만료 payload를 정리한 뒤 같은 승인 scope에서 새 transaction/새 확인 시각으로 다시 확인한다. 현재 listing으로 backfill하거나 강제 만료·TTL 연장·새 공개 오류를 만들지 않는다. count0도 cleanup 실행 자체를 증명하지 않으므로 정리를 기다린 경우에는 기존 cleanup 실행 근거를 별도로 남긴다. 14판 이후 구 writer 발급을 다시 열어23514 실패를 반복시키지 않는다.

실제 운영0건 결과는 **미실행 인수 증거**다. DevOps가 승인된 실행 때 최종 배포 head/환경·DB·실제 LOGIN/역할·승인 scope·확인 시각·count·reader 개방 판단과, 필요 시 자연 만료/cleanup/재확인 근거를 남겨야 한다. 이 문서의 SQL/schema 대조나 기존 격리 PG V2를 운영0건 결과로 대신하지 않는다.

### 최종 공동 head 인수 관문 — 운영 실행과 별도

R167 독립 DB 소스 검수는 조건부 승인이고 원격 CI 미검수다. 최종 공동 PR의 같은 head에서 다음을 모두 대조한 후 독립 DB 판정의 최종 인수를 받는다.

1. 기존13판 checksum 불변과 `20261219040000_read_snapshot_connection_identity.sql` SHA-256 `e1f1aef631d8143a274938e31a4695ace3d651de13cc269f0d505c8dccd2abd4` 일치.
2. migration 순서 `20261219030000`(솔트) → `20261219040000`(외부 ID) → `20261219050000`(일반 목록 root)와050000 재정의 guard에서040000 SCR-05 원문 대조·오류 정제 및 기존 UPDATE 사슬(030000 root 만료 scrub·token 순번 제거·그 밖의 변경 거부) 보존.
3. 같은 실제 catalog의 schema/security/type과 생성 타입 특례 보존: root actor/visibility SELECT nullable·INSERT 필수, salt SELECT nullable·INSERT Buffer 필수, 내부 발급 열 writer 수정 금지, payload external_product_id SELECT nullable·INSERT string|null 명시·UPDATE never. `db:verify`에 `verify-read-snapshot-identity.ts`가 포함되어 실제 실행됨.
4. 같은 head의 BE C2/C3 실제 HTTP 회귀와 원격 필수7잡 성공(run headSha=공동 PR head)을 확인한 뒤 그 head의 독립 DB 판정을 최종 인수. 현재 문서 보완은 이 증거들을 확보한 결과가 아니다.

guard만 선병합하거나 독립 DB PR을 먼저 병합하지 않는다. 문서 보완 후에도 기존 R165의 고정 **코드 입력 f3262ba6b47b74fdef12523322e9785657d58c05는 유효**하다. T277-99에 선행 계보 재인수를 요구하지 않으며 BE는 이 R167 보완의 문서 커밋 하나만 추가 cherry-pick할 수 있다. 이 문서 커밋으로 제품/시험/생성 소스·기존14판 SQL을 바꾸지 않는다.

ALTER TABLE lock5초/statement60초와 transaction을 사용한다. timeout/history/checksum/ACL/원천 drift면 전체 rollback하고 발급 중단을 유지한다. down은55000으로 거부한다. 오류 시 공급자를 닫고 확장 schema를 보존한 채 새 versioned forward 교정을 수행하며 원문·salt/tombstone 수동 변경으로 우회하지 않는다. 이전 writer는 외부 원문을 주지 않으므로 신규 외부 그룹 발급에 사용할 수 없다. 운영 migration/backup restore·부하·배포·HTTP/UI·독립 검수·최종 CI는 미실행이다.

핵심 가치 점검: 상품→판매 옵션→판매처별 판매 구조와 연결 필요 노출·상품별 행동을 유지하고, 표시줄의 최초 상품 식별/옵션을 정확히 재생하도록 저장을 보강했다. 화면·상품 귀속·수량·금액·모르는 값 표현·묶음 처리 정책은 바꾸지 않았다.

## V2 첫 실패·수정 확인

clean `8d3999d65946ea6962f1b97c50e6ae6837c89ee8`에서 [V2-01 JSON](evidence/T277-96-identity-v2-01.json)·[로그](evidence/T277-96-identity-v2-01.log)를 남겼다. 13명령 중 db:verify:migrations가 실패했다. 전체 DB 제약/새 identity·솔트·schema/type은 성공했고 M05의14판/history/107표·drift 검증도 성공한 뒤, down의 실제55000 문구가 기존 `읽기 snapshot은 roll-forward만 허용` 접두어 단언과 달라 중단됐다. down 자체는 거부됐으며 데이터 손실/부분 이관은 없었다. 새14판의 down 문구만 기존 snapshot 범주와 일치시켰고 up/guard/보존 정책은 바꾸지 않았다. 원본13판은 그대로다.

의미 있는 실패 뒤 전체 V2부터 반복하지 않고 `identity-v1-04 --task T277-96 --migrations-only --record --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`로 해당 빈DB 이관/보안 down 검증을 먼저 실행했다. [JSON](evidence/T277-96-identity-v1-04.json)·[로그](evidence/T277-96-identity-v1-04.log)의14명령 모두0, history14/107표·빈/자료 있는 down 거부·DDL/ACL drift 탐지/복원·schema/type 일치를 확인했다. source와 checksum을 새 커밋에 고정한 뒤 아래 최종 V2로 재실행1회를 완료했다. 같은 사유 V2 재실행 한도2회는 유지하며 필요 시 조정자에게 보고한다.

## 최종 V2·고정 소비 순서

최종 검증 소스는 clean `93162be981d1bf869682c1f14323f385a6451724`다. `PATH=/Users/hellground/.nvm/versions/node/v26.15.0/bin:$PATH python3 packages/db/scripts/verify-read-snapshot-suite.py identity-v2-02 --task T277-96 --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12`의 [32명령/원출력 JSON](evidence/T277-96-identity-v2-02.json)·[로그](evidence/T277-96-identity-v2-02.log)는 **모두 exit0**이다. [최종 소스/기존13판 대조](evidence/T277-96-final-source-check.json)의 source256개 차이0·기존 SQL13개 차이0이며 history14/업무107표·schema/security/type 일치를 확인했다. 전체 실행2회/같은 사유 재실행1회다. 마지막 실패 뒤 down만 표준 문구로 교정하고 관련 M05부터 확인한 후 clean 소스를 고정했으며 V2 성공 뒤 제품·검증 소스 변경은 없다.

새 identity ID01~05와 기존 RS/SALT·제약/경합, 빈 DB/기존12·13판/initial upgrade, 보존/restore·drift 검증 및 lint/typecheck·token/API 타입·audit/static·unit·통합44·계약387·build·기획/CI scope 검사가 모두 로컬 성공이다. PostgreSQL 서버 로그1106631바이트에서 합성 원문 표식0도 별도 기록했다. 원 서버 로그를 일반 증거로 복제하지 않았다. 이 실행은 실제 새 격리 PostgreSQL17.12이며 mock DB 성공이 아니다. 다만 저장소의 통합/계약 검사는 아직 BE가 새 writer/reader를 소비하기 전 승인 main 코드의 회귀이므로 T277-96 실제 HTTP 인수 성공으로 확대하지 않는다.

기존 R165 고정 코드 입력은 `f3262ba6b47b74fdef12523322e9785657d58c05`이고 원격 ref는 `refs/heads/tom783/T277-96-snapshot-identity` / `origin/tom783/T277-96-snapshot-identity`다. 아래 선행 작성4개와 자체 작성3개를 포함한 코드 계보는 그대로 유효하다. R167은 그 뒤 문서 전용 커밋 하나이며 BE는 추가 문서 커밋만 cherry-pick하고 T277-99는 기존 코드 입력을 유지한다. 기록 커밋을 코드 검증 SHA와 혼동하지 않는다.

| 구분 | 적용 순서·커밋 |
| --- | --- |
| 선행 T277-94 | 1. `e9a0f24e7f23f5d1e2120bdff28dae532afb4423` → 2. `c08110611fc1e7de9f8a2b379abe71d628ab8ecd` → 3. `5918d3df276711c8ca3577ee9c4fd810903eb069` → 4. `4635a2c451cd2f6d76bebbd8efb487cf50d53794` |
| 자체 T277-96 | 5. `8d3999d65946ea6962f1b97c50e6ae6837c89ee8`(DB 계약/14판/catalog/type/identity 회귀) → 6. `93162be981d1bf869682c1f14323f385a6451724`(down 공통 진단 형식과 V1 수정 확인/첫 V2 실패 근거) → 7. `f3262ba6b47b74fdef12523322e9785657d58c05`(기존 성공 V2/소스 대조 기록) |
| 다음 T277-99 | 기존 고정 코드 입력 `f3262ba6b47b74fdef12523322e9785657d58c05`에서 `20261219050000` 증분 작성. R165 원장 답변은 조정자 소유 |

최종14판 파일은 `packages/db/migrations/20261219040000_read_snapshot_connection_identity.sql`, SHA-256은 **`e1f1aef631d8143a274938e31a4695ace3d651de13cc269f0d505c8dccd2abd4`**다. 선행13판 `20261219030000_read_snapshot_fingerprint_salt.sql` SHA-256 **`48ca349b729d93c22b74766b745d7a3e0d39f929588e4d89c927adf17e509f94`**를 유지한다. 다음 author는14판 guard 전체에서 이어받고 source exact 비교/원문 불변·오류 상세 정제와13판 salt/binding/lock/cleanup/scrub/forget 동작을 유지한다. 실제 PG catalog에서 schema/security/type을 재생성하되 root actor/visibility SELECT nullable·INSERT 필수, salt SELECT nullable·INSERT Buffer 필수, 새 payload 외부 ID SELECT nullable·INSERT string|null 명시·UPDATE never 특례를 보존한다.

현재 남은 작업은 BE의 동일 공동 PR 소비와 실제 HTTP/legacy 전환 회귀, 개발 총괄 독립 DB 검수, 그 공동 PR **최종 같은 head 원격7잡**이다. 로컬 작성 브랜치의 V2를 최종 공동 head CI로 대신하지 않는다. 별도 PR·운영 실행·main 직접 push·병합·배포·원장 T277-96/항목377 done은 하지 않았다.

## R167 문서 보완 확인·미실행

R167 보완은 작성 기준 `f3262ba6b47b74fdef12523322e9785657d58c05` 뒤의 **문서 커밋 하나**다. `git diff --name-only f3262ba6b47b74fdef12523322e9785657d58c05` 결과는 이 문서와 DB.md의 운영 인계 문구 두 Markdown뿐이며, 제품/시험/생성 파일·원본14판 SQL·schema/catalog/type은 바꾸지 않았다. 기존 V2 source manifest 중 비Markdown250개를 Python3 hashlib로 대조해 차이0, 기존13판과040000 checksum도 모두 동일함을 확인했다. 기존 V2의 문서 SHA/실행 원출력은 당시 판의 증거로 그대로 보존한다.

문서 SQL은 기존 PG17.12 생성 `schema.sql`의 두 표 열·복합 FK·ENABLE/FORCE RLS,030000의 만료/payload 상태, 기존 identity V2의 무보충/정리 증거와 대조했다. SQL의 root/payload 복합 join·`expires_at>checked_at`·`payload_purged_at IS NULL`·원문 NULL 조건·전 seller scope·원문 미출력·READ ONLY/ROLLBACK·RLS 오류 중단 조건을 정적 확인했고, 상대 링크/코드 fence 및 `git diff --check`도 통과했다. SQL parser/새 PG 실행 검증·전체 V2 재실행은 하지 않았다. 실제 운영 신원/scope 실증·운영0건 출력·BE C2/C3 HTTP·최종 같은 head 원격7잡·독립 DB 판정 최종 인수는 여전히 미완료다. 원장/항목 done·운영 실행·main push·별도 PR·병합·배포도 하지 않는다.
