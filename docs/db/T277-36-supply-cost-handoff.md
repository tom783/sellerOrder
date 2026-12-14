본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-36-supply-cost@tom783/T277-36-supply-cost:90a37de(dirty 28) · 커밋 2026-12-14 08:32 · 빌드 지정 안 함 · 관찰 2026-12-14 08:47 KST

# T277-36 공급가 저장 인수·전환 runbook

주인: 데이터베이스 설계. 파일 작성/로컬 검증과 운영 적용은 다른 단계다. 운영 실행은 오너 승인 후 DevOps가 담당한다.
입력은 main `06089f3`/migration 7개·API6 `8047184`·[R67](evidence/T277-36-r67-approved.md), 신규 revision은 `20261214090000`이다.
실제 실행판·실행/미실행은 [검증 기록](T277-36-supply-cost-verification.md), 의미/제약은 [DB.md §14](../contracts/DB.md#14-t277-36-r67-공급가-저장결제-시점-조회)를 따른다.

## BE·조회 소비자 인수

| 소비자 | 인수 조건 |
| --- | --- |
| 공급가 writer/MAP-3 | app.seller_id 문맥의 so_write_option_cost(option,expected,amount)만 사용. expected는 옵션 mutation_revision. 현재 권한→receipt→효과 순서, stale CAS와 저장 재시도 구별, 전체 transaction 원자화. app 직접 INSERT 사용 중이면 열지 않음 |
| 일반 동일 숫자/비움 | 새 판/시각/revision/TRN-PRD-11 사건 0. 새 키 정상 무변경 receipt는 남기며 Idempotency-Replayed:false. 비움 뒤 같은 숫자는 실제 변경. 0원과 NULL 구별(R67) |
| 원 접수 재생 | 당시 옵션 판 + 공급가판 ID(미입력은 NULL)를 기존 정제 참조에 보존. 이후 최신값으로 원 clear/무기록을 바꾸지 않음. commands.ts의 현재 참조 스키마는 아직 이 정보를 지원하지 않으므로 BE 후속 필요 |
| 홈/상품/옵션/판매/매출 reader | value_state/nullable 및 so_option_cost_at(option,paid_at) 인수. 과거 pin을 최신판으로 일괄 변경하지 않음. 미입력 NULL pin도 결제 시점 resolver로 최초 값 소급. clear 구간 모름·0원 유효 |
| 주문 수집·늦은 과거 결제 | 수집 시각이 아닌 orders.paid_at으로 판 선택. 신규 pin/paid_at 수정은 결제 구간 적합성 재검사. 기존 pin의 tenant/option FK와 결제 구간도 대조 |
| 시각·금액 codec | 반환 UTC Z 문자열의 µs 정밀도 유지. 기본 pg Date→toISOString()으로 ms 절삭하지 않음. bigint는 string으로 읽고 API 안전 정수 범위를 검증한 뒤 변환 |
| 집계 | 수치 공급가가 있는 같은 판매 부분집합의 비용/차액만 합산. missingCostSaleCount는 미입력/비움 포함·0원 제외. 취소/반품/replacement 제외 유지 |
| AUTH-1/T277-37 | auth.ts→so_assert_auth_access 및 owner 요청 principal, owner-api If-Match→X-Expected-Revision 지문 전환. DB 함수는 사용자 문맥을 owner로 주입하거나 G11 so_auth_lock_user를 호출하지 않음 |

DB 작업이 HTTP/웹·Origin/CSRF·토큰·receipt BE 구현을 완료하지 않는다. 이 항목들이 미완료면 새 공급가 writer는 닫힌 상태로 둔다.

## 역할·배포 신원

운영 런타임 LOGIN은 **NOINHERIT, NOSUPERUSER, NOBYPASSRLS**이며 sellerorder_owner의 직접/간접 구성원이 아니어야 한다.
각 transaction은 **SET LOCAL ROLE sellerorder_auth / sellerorder_app / 해당 최소 역할**을 명시한다.
membership만 있고 current_setting('role')이 none인 실행은 G11 검사 계약을 만족하지 않는다.
인증 검증 후 trusted 서버가 transaction-local 문맥을 주입한다. 요청 본문에서 user/seller/manifest 값을 가져오지 않는다.
COMMIT/ROLLBACK 후 역할·문맥이 pool에 남지 않는지 확인하며 runtime에 owner membership을 추가해 우회하지 않는다.

```sql
-- 런타임 LOGIN 접속에서 실제 session_user의 속성과 owner membership을 확인한다.
SELECT session_user,current_user,current_setting('role'),r.rolinherit,r.rolsuper,r.rolbypassrls,
       pg_has_role(session_user,'sellerorder_owner','MEMBER') AS must_be_false
FROM pg_roles r WHERE r.rolname=session_user;
-- 실제 요청마다 BEGIN 뒤 해당 역할로 전환한다. 아래는 검증된 seller 문맥이 있는 저장 호출의 모양이다.
BEGIN;
SET LOCAL ROLE sellerorder_app;
-- trusted 서버가 set_config(...,true)로 문맥 주입 후 파라미터화된 함수 호출을 수행한다.
SELECT current_setting('role')='sellerorder_app' AS must_be_true;
ROLLBACK;
```

G11 “head 활성화 함수 하나만”은 **auth/app 기준**이다. sellerorder_owner는 승인 배포 신원으로 DDL·직접 변경 능력이 있는 예외다.
owner 권한을 일반 사용자 요청/웹/worker에 부여하지 않는다. 운영 LOGIN 생성·자격 발급은 이 DB PR의 범위가 아니다.

## 적용 순서와 중단 조건

1. 승인 PR head·PG/pg_dump 17.12·배포 번들·역할·7개 기존 checksum·schema_migrations를 대조한다. 최신 main을 지정 입력으로 조용히 교체하지 않는다.
2. 모든 공급가 reader/writer·수집 worker를 목록화하고 nullable/state·결제 구간·원 결과 참조 인수 여부를 확인한다. 새 번들을 준비하고 기존 공급가 writer를 차단/drain한다.
3. 승인된 대상에서 아래 읽기 전용 조사와 기존 pin의 결제 구간 적합성 대조를 수행한다. 비유한 시각/최초판 부재·모호한 경계/범위 밖 금액/부적합 pin은 writer 개방을 중단하고 원 사실을 보존해 보고한다. 보정/최초판 합성/핀 일괄 교체는 하지 않는다.
4. 승인 실행자가 8번째 migration을 같은 배포판으로 적용한다. ALTER의 ACCESS EXCLUSIVE 및 CHECK scan을 고려한다. lock_timeout 5초·statement_timeout 60초는 이 개발판/runbook 제안값이며 실제 변경 창·용량·동시 writer 확인과 운영 실행 승인은 DevOps/오너 책임이다.
5. schema/history 8개·types·역할/함수 ACL·7개 checksum 보존·array 소비·새 제약과 SELECT/함수/직접 INSERT 권한을 확인한다. 기존 이력/주문 pin은 그대로여야 한다.
6. 모든 새 reader를 먼저 전환해 과거 값/미입력/clear/0원·취소/반품·제외 건수를 확인한다. 구 numeric-only reader와 구 직접 INSERT writer 잔존이 있으면 새 writer를 열지 않는다.
7. 제한 writer를 개방하고 실패·CAS/시각 재시도·원 결과 재생·lock 대기·미입력/비움 집계의 이상을 관측한다. 검증되지 않은 고정 관측 기간을 만들지 않는다.

```sql
-- migration 전: 오류 조사 결과를 승인 실행자가 판단한다. 운영에서 이 문서 작성 중 실행하지 않았다.
SELECT seller_id,sale_option_id,count(*) FILTER(WHERE initial_backfill) AS initial_count
FROM option_cost_versions GROUP BY seller_id,sale_option_id
HAVING count(*) FILTER(WHERE initial_backfill)<>1;
SELECT count(*) AS invalid_time FROM option_cost_versions
WHERE NOT isfinite(recorded_at) OR (effective_from IS NOT NULL AND NOT isfinite(effective_from));
SELECT count(*) AS unsafe_api_amount FROM option_cost_versions WHERE amount_krw>9007199254740991;
-- false이면 구 numeric-only reader로 복귀할 수 없다. true만으로 소비자 인수 완료는 아니다.
SELECT NOT EXISTS(SELECT 1 FROM option_cost_versions WHERE value_state='cleared') AS numeric_reader_data_compatible;
-- 적용 뒤: app 직접 INSERT=false, 제한 함수=true여야 한다.
SELECT has_table_privilege('sellerorder_app','option_cost_versions','INSERT') AS must_be_false,
 has_function_privilege('sellerorder_app','so_write_option_cost(uuid,bigint,bigint)','EXECUTE') AS must_be_true;
SELECT version FROM schema_migrations ORDER BY version;
```

시각 동률·역행은 40001/`공급가 서버 시각 경계 재시도`, root 집합 변화는40001/`영향 root 집합 재시도`, CAS는40001/`옵션 CAS 충돌`로 구분한다.
전체 transaction의 bounded retry 외에 시각 +1µs 합성·오래된 판 숨김·과거 범위 변경을 하지 않는다. 지속 역행은 writer 정지·운영 시계 대조 대상이다.

## checksum 소비 형식

schema-security.json의 migrationChecksums는 **정렬된 `{file,sha256}[]`**다. 파일명→digest 객체였던 과거 형식을 가정하지 않는다.
현재 schema-snapshot.ts와 migration-checksums.ts는 basename/64자리 lowercase digest/중복 없음/정렬/실제 파일 집합·바이트를 대조한다.
향후 운영 checker는 같은 형식을 검증 후 배열 순회 또는 Map으로 변환해 소비한다. 새 운영 번들을 이 PR에서 만들지 않는다.
DB의 schema_migrations는 dbmate version history이며 과거 적용 SQL 바이트를 DB가 checksum으로 기록했다는 뜻은 아니다.
운영자는 승인 head·배포 SQL 파일 digest·대상 history·실행 로그/시각을 함께 남긴다.

## 실패·rollback·남는 관문

DDL transaction 실패는 schema/history 전체 rollback이다. 성공 뒤 8번째 down은55000/`공급가 이력 계약은 roll-forward만 허용`으로 거부한다.
성공 후에는 구 writer 직접 INSERT 권한이 없어 구 앱 재기동만으로 복귀할 수 없다. 비움판이 생기면 구 numeric reader 회귀도 금지한다.
writer 정지→새 reader 유지→승인 후속 migration 교정이 기본이다. 이력 삭제/0원화·최초 소급 재기산·schema down으로 업무 사실을 되돌리지 않는다.
backup/PITR/restore·실제 카카오·객체/원장/물리 잔존은 운영 승인/별도 증거가 필요하다.
T277-27/29·전체 파기55000·실제 전체 파기 전 재가입 차단을 유지하며 이 워커는 PR 병합/배포/운영/원장 done을 하지 않는다.
