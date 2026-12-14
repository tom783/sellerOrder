# T277-44 AUTH-1 시험용 신원 발급 근거 — 마지막 사전 검토안

상태: **조사 결과 및 미승인 제안**. R73은 조사 인수 승인이다. 아래 추가 저장 의미는 개발 총괄의 마지막 사전 검토 답을 받기 전에는 구현하거나 확정 DB 계약으로 소비하지 않는다. DB.md·SQL·생성 타입·앱·CI는 수정하지 않았다.

출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-44-local-identity-db` · 브랜치 `tom783/T277-44-local-identity-db` · 조사 기준 HEAD/origin/main `1b48eaa36b1d7fad8fe3d4c72ac28cc4cc801384` · 2026-12-14 KST. 지정 G11 main `06089f3`의 migration은 현재 파일과 SHA-256 `32e3e81e61bddd7bf67b86b4b43e378d1f895b1710942b2dd1cb6033179ad76f`가 같다.

입력은 T277-44/R73·T277-42/R71/R72·T277-37 카드, [API draft.6](../contracts/API.md) §3, [DB 계약](../contracts/DB.md) §3.6/6.5/13, [G11 인계](../db/T277-34-auth-handoff.md), [G11 runbook](../db/T277-34-auth-runbook.md)과 지정 T277-42 작업 공간의 `docs/tech/T277-42-auth-integration-notes.md`다. 다른 작업 공간의 노트는 읽기만 했다.

## 1. 조사 결론: 기존 계약만으로 첫 세션 발급 불가

접두 문자열을 저장하는 것과 신원을 확인한 사건으로 세션을 발급하는 것은 별개다. 기존 세 원인 중 시험용 첫 세션에 사용할 수 있는 원인이 없다.

| 조사 대상 | 정확한 근거 | 결론 |
| --- | --- | --- |
| subject/app 저장 | `packages/db/migrations/20261213133000_initial.sql:27`, `:146`; `docs/contracts/DB.md:125`, `:231` | 물리 type은 text이나 계약의 기존 의미는 카카오 sub/앱이다. 접두 저장 가능만으로 시험용 검증 의미나 혼용 방지 제약이 생기지 않는다. |
| 세션 원인 XOR | `packages/db/migrations/20261214063000_auth_lifecycle.sql:97`~`:102`; 현재 catalog 투영 `packages/db/schema.sql:113` | `seller_sessions_check1`: `num_nonnulls(login_transaction_id,signup_receipt_id,reconsent_receipt_id)=1`. 원인 없는 INSERT는 CHECK23514다. |
| OIDC 원인 | 같은 G11 migration `:206`~`:207`, `:228`~`:235` | `so_session_guard`는 completed·verified_user·result_session을 요구하고 `so_auth_oidc_result`는 결과 세션의 역방향 거래 원인을 검사한다. OIDC 없는 사건을 이 값으로 표현하면 검증 사실을 위조한다. |
| OIDC 소비 | initial migration `:3200`~`:3208`; G11 `:211`~`:225` | pending→exchanging 단일 소비, 초기 상태/TTL·최종 snapshot 불변이다. 완료 거래를 직접 만들거나 실패 거래를 되살리는 경로도 없다. |
| 첫 가입 영수증 | G11 `:257`~`:265`, `:315`~`:320`; initial `:3140`~`:3145` | `so_auth_receipt_snapshot`은 유효한 원 signup 세션을 먼저 요구한다. 결과 owner는 그 receipt와 원 signup의 교체에 결합한다. 최초 제한 세션을 이 결과 영수증으로 시작할 수 없다. |
| 재동의 영수증 | G11 `:76`~`:88`, `:258`~`:265`, `:315`~`:320` | 기존 seller·유효한 원 reconsent 문맥과 결과 owner/교체를 요구한다. 첫 reconsent 문맥의 발급 근거로 재사용할 수 없다. |
| 가입 완료 합성 | G11 `:380`~`:400` | `so_auth_user_snapshot`이 auth의 완료 사실 INSERT 및 source/세 사건 없는 최초 완료를 거부한다. 가입 우회/owner 위장은 해법이 아니다. |
| 현재 공통 접근 | G11 `:128`~`:145`, `:328`~`:344` | 같은 user·현재 연결·종료/불명·세션·필수판과 fresh DB 시각을 검사한다. 신원 확인 원인을 새로 표현하더라도 유지할 공통 경계다. |

signup/reconsent receipt는 **이미 확인된 신원 아래의 동의 제출 결과**다. 신원을 처음 확인한 사건을 대신하는 것으로 의미를 바꾸지 않는다. 실제 SQL 수정 없이 정석적으로 인수 가능한 등급 1 경로는 발견하지 못했다.

## 2. 권장안과 대안

권장안은 **같은 transaction에서 확인·소비되는 시험용 사건 한 표 + owner만 관리하는 로컬 DB 허용 한 표 + 세션 원인 FK 하나**다. 별도 pending 로그인 거래·가짜 OIDC·별도 가입 서비스는 만들지 않는다.

| 안 | 장점 | 비용/채택 판단 |
| --- | --- | --- |
| A. 전용 확인 사건 + 보호된 DB 허용 행(권장) | 일회성/같은 user·연결·결과 세션을 FK/guard로 보장. 기존 auth 그룹과 공통 동의 경로 유지. 모든 DB에서 기본 차단 | 새 표2개·세션 열1개 및 국소 guard. 허용 행은 로컬 준비에서만 따로 등록하고 운영에는 만들지 않는다. |
| B. 전용 확인 사건 + 새 local issuer 그룹 | 새 역할을 운영 LOGIN에 부여하지 않는 ACL 경계 | 클러스터 전역 역할·DevOps 사전 준비/멤버십·추가 역할 전환이 필요. 연결별 DB 차단과 기존 여섯 역할 구조를 유지하는 A보다 변경 범위가 크다. |
| C. 세션 source 문자열/boolean만 추가 | 열 수가 적음 | 검증 사실·결과 귀속·재사용 금지의 독립 근거가 없음. 앱 주장만 저장하므로 채택하지 않는다. |
| D. OIDC 위조, receipt 재사용, auth_contract_revision NULL, owner 실행, CHECK 제거 | 없음 | 승인된 금지 사항이며 공통 인증/동의·보안 제약을 훼손한다. 구현하지 않는다. |

아래 객체명/고정 namespace는 사전 검토용 구체안이며 승인 후 DB 계약에 반영한다. 보존 기간·새 HTTP 오류·추가 세션 종류는 제안하지 않는다.

## 3. 구체 저장 의미

### 3.1 namespace와 사용자 귀속

- 시험용 provider는 정확히 `local-test:auth-1`, subject는 정확히 `local-test:auth-1:<users.id의 정규 UUID 문자열>`로 제안한다. 임의 접미·빈 접미·대소문자 변형을 수용하지 않는다. `local-test:` 전체를 예약하고 다른 변형도 거부한다.
- `users` CHECK로 예약 접두이면 위 정규형과 `id` 일치를 요구한다. 기존 `auth_subject UNIQUE` 및 `so_auth_user_snapshot`의 subject 불변을 유지한다. 물리 users.id와 subject가 결합하므로 auth RLS가 허용하는 알려진 내부 user 문맥에서 재로그인할 수 있다. 전체 users 조회/subject 검색용 SECURITY DEFINER를 새로 열지 않는다.
- `so_auth_connection_snapshot`의 기존 user 잠금 아래 `users.auth_subject`와 `kakao_connections.provider_app_ref`의 시험용 여부가 양방향으로 일치하는지 검사한다. 일반 subject+시험용 app, 시험용 subject+일반 app은 모두23514다. 기존 연결 소속/단조 generation/해제 불변 검사를 유지한다.
- OIDC의 새 거래 app에 예약 접두를 금지하고, verified_user가 정해지는 UPDATE 및 completed 결과 guard에서도 시험용 user/연결을 금지한다. 세션의 OIDC 원인 검사에서도 같은 분리를 확인한다. 일반 OIDC가 시험용 user로 끝나는 우회를 차단한다.
- 시험용 세션은 시험용 확인 사건 또는 그로부터 공통 경로로 생성된 signup/reconsent receipt만 원인으로 갖는다. 가입/재동의 결과 owner에 새 확인 사건을 다시 붙이지 않는다. 같은 user FK와 subject 불변으로 receipt를 통한 실제 카카오 신원과의 교차도 막는다.
- 로컬 연결은 공통 저장 구조의 시험용 어댑터 판이며 실제 카카오 연결/외부 검증 성공을 뜻하지 않는다. 실제 카카오 HTTP·unlink/webhook 어댑터도 예약 접두를 외부 sub로 보내지 않도록 풀스택에 소비 조건을 인계한다.

### 3.2 `local_identity_verifications` 제안

독립 pending credential 대신 **결과 세션 하나에 즉시 소비된 서버 확인 사건**을 저장한다.

| 열/제약 | 제안 의미 |
| --- | --- |
| `id uuid PK`, `user_id uuid NOT NULL` | 기존 users FK·`UNIQUE(user_id,id)`; user는 `so_user_id()`와 같아야 한다. |
| `provider_app_ref text`, `auth_subject text` NOT NULL | 위 고정 namespace·현재 user/연결의 정확한 snapshot. 서버가 user 잠금 아래 검증한다. |
| `connection_id uuid`, `connection_generation bigint` NOT NULL | `FOREIGN KEY(user_id,connection_id,connection_generation)` → 기존 연결의 같은 user/판. 현재 연결이고 linked이어야 한다. |
| `verified_at timestamptz`, `consumed_at timestamptz` NOT NULL | DB guard가 잠금 뒤 얻은 같은 fresh `clock_timestamp()` 사건 시각으로 고정한다. 클라이언트 시각 입력을 허용하지 않는다. |
| `transaction_id xid8 NOT NULL` | guard가 `pg_current_xact_id()`로 고정한다. 결과 세션 INSERT가 같은 xid에서만 가능하다. 다른 transaction으로 넘기는 미소비 proof/독립 TTL은 만들지 않는다. |
| `result_session_id uuid NOT NULL UNIQUE` | `FOREIGN KEY(user_id,result_session_id)` → seller_sessions, DEFERRABLE INITIALLY DEFERRED. 결과 세션이 이 사건을 역참조해야 commit된다. |
| `verification_revision text NOT NULL` | 정확한 `LOCAL-TEST-1`; guard가 고정한다. 외부 OIDC 검증 revision으로 표시하지 않는다. |

전체 snapshot은 UPDATE/DELETE 불변이다. auth는 입력에 필요한 열 INSERT와 자기 user SELECT만 갖고 timestamp/xid/revision 직접 INSERT 및 UPDATE/DELETE 권한은 갖지 않는다. source만 commit하거나 결과 없는 사건을 남기면 deferred guard23514로 transaction 전체를 거부한다.

### 3.3 세션 원인과 검증

- `seller_sessions.local_identity_verification_id uuid UNIQUE NULL` 추가, 같은 user의 사건으로 복합 지연 FK를 건다. 기존 세 원인과 새 원인 **네 개 중 정확히 하나**라는 이름 있는 CHECK로 교체한다. 기존 행은 새 열 NULL로 그대로 만족한다.
- `so_auth_session_snapshot`의 불변 열에 새 FK를 포함한다. 새 local source에는 같은 xid·user·현재 연결/generation·고정 namespace·정확한 result_session_id와 DB 허용을 BEFORE INSERT에서 검사한다. `session.issued_at=verification.verified_at=verification.consumed_at`로 같은 사건에 결합해 확인 뒤 발급 시각만 늦추는 것을 금지한다. signup/owner/reconsent의 기존 분류·TTL·현재 fence 채움은 그대로 소비한다.
- 신규 source 자체의 유효성은 `so_session_guard`의 회수/교체 세션 조기 반환(`auth_lifecycle.sql:190`)보다 앞이나 독립된 guard에서 보장한다. 삽입 직후 revoked/replaced로 바꿔 근거 검사를 건너뛰는 경우도 negative 시험한다.
- deferred 결과 guard는 사건↔세션의 양방향 일치와 같은 transaction의 완결을 검사한다. 세션1개당 원인1개, 확인 사건1개당 결과1개, 다른 user/연결/세션으로 이동0이다. 새 transaction에서 같은 확인을 재활용할 수 없다.
- 첫 signup의 seller=NULL/가입 미완료, owner의 기존 seller/현재 두 필수 agree, reconsent의 기존 seller/가입 완료는 기존 guard를 유지한다. owner/reconsent 중 무엇을 선택할지는 같은 현재 동의판을 읽는 공통 서버 판정이다. 신원 확인만으로 owner 권한을 합성하지 않는다.

## 4. 운영 차단·RLS·제한 역할

### 4.1 보호된 로컬 DB 허용 행

`auth_local_test_gate`에는 `singleton=true` PK와 `database_name name`·`database_oid oid`·DB 등록 시각/실행 신원·고정 revision을 제안한다. migration은 **빈 표만 생성**하며 허용 행이나 로컬 user/동의를 seed하지 않는다.

- 허용 DB 이름은 기존 로컬 경로의 `sellerorder_verify_local`과 DB 시험의 `sellerorder_verify[a-z_]*`로 한정한다. 실제 이름 근거는 `docs/LOCAL.md:92`, 기존 시험 검사는 `packages/db/scripts/isolated-verification.ts`다. 업무 운영 DB 이름을 임의로 로컬이라고 간주하지 않는다.
- owner만 쓰는 등록 함수는 기대 DB 이름과 실제 `current_database()`·pg_database OID를 대조한다. 허용 행은 해당 DB 안에만 유효하다. auth/app 및 나머지 실행 역할/PUBLIC에는 등록·해제 함수 EXECUTE나 표 DML 권한을 주지 않는다. 런타임 로그인은 기존대로 owner 직접/간접 비구성원이다.
- local user/연결 생성과 확인 사건 INSERT에서 허용 부재·이름/OID 불일치·조회 실패를 거부한다. 공통 `so_auth_current_connection`의 local 분기에도 허용 검사를 두어 local receipt 결과 발급/기존 세션 사용까지 같은 차단을 받게 한다. 실제 카카오 분기에는 gate가 필요 없다.
- 운영 runtime이 `app.*`/임의 custom GUC·요청 Host/헤더·`NODE_ENV` 값을 바꾸어도 보호된 행을 만들 수 없다. 기본 운영 migration 직후에는 같은 local INSERT/발급/접근이 DB에서42501로 닫혀야 한다.
- 허용 행의 공유 잠금과 owner 해제의 배타 잠금으로 직렬화한다. 해제 commit 뒤 새 발급/접근은 거부한다. 이미 실행 중인 transaction의 공유 잠금은 해제가 기다린다. 해제 함수는 gate만 만지고 user/연결/세션/fence를 역으로 잠그지 않는다.

이것은 **신뢰된 배포 owner와 비신뢰 런타임을 분리하는 기본 차단**이다. DB가 앱의 실제 loopback listen·컨테이너 호스트 바인딩·운영 빌드·cloud 여부를 스스로 증명한다고 주장하지 않는다. 로컬 PG는 Docker 안에서 외부 listen을 사용할 수 있으므로 DB 서버의 listen_addresses를 앱의 loopback 증거로 오인하지 않는다. owner가 운영 DB를 로컬 허용 이름으로 만들고 허용 행까지 등록하는 행위나 DDL 제약 제거를 방어하는 경계도 아니다.

DevOps에는 로컬 준비에서만 owner 등록하고 운영 번들은 등록을 포함하지 않을 소비 SQL/runbook을 인계한다. 운영 기동 전 gate 행0·runtime owner 비구성원·등록 EXECUTE 없음·local 발급 거부를 검사한다. dump/restore 시 gate를 운영으로 활성 이관하지 않으며 이름/OID 불일치는 닫힌 상태다. 앱의 기본 꺼짐+명시 true+명시 mock/local+실제 loopback+production/cloud404 조건은 T277-42/R72·T277-45가 별도로 보장한다.

### 4.2 RLS/ACL

- 두 표 모두 owner 소유·ENABLE/FORCE RLS·owner 정책. `local_identity_verifications`의 auth 정책은 `user_id=so_user_id()` USING/WITH CHECK이고 SELECT·입력 열 INSERT만 허용한다. 다른 user를 잠그는 SECURITY DEFINER도 기존 principal 검사를 지킨다.
- gate는 owner 외 기본 거부다. gate 확인/새 source 검증은 고정 `search_path=pg_catalog,public,pg_temp`, public 명시 테이블로 수행하며 임시 동명 표를 신뢰하지 않는다. 새 함수 PUBLIC EXECUTE 기본 회수와 승인 함수만 GRANT한다.
- 기존 auth/app/cleanup/connector/delivery의 업무 권한을 넓히지 않는다. 시험용 발급을 owner로 실행하지 않는다. 실제 제한 LOGIN은 NOINHERIT·NOSUPERUSER·NOBYPASSRLS·NOCREATEDB·NOCREATEROLE, transaction마다 `SET LOCAL ROLE sellerorder_auth`를 사용한다.

## 5. 풀스택 소비 순서·거부 의미(승인 후 인계 예정)

1. 앱의 local 진입 조건과 Origin/CSRF·입력 allowlist를 검증한다. 신원 selector→내부 UUID→고정 subject는 서버가 정하고 실제 카카오 sub를 입력받지 않는다. 쿠키/CSRF 원문은 서버 메모리에서만 생성하고 DB에는 hash만 넣는다.
2. BEGIN·timeout·`SET LOCAL ROLE sellerorder_auth`; 검증한 `app.user_id`와 배포 `app.consent_manifest_digest`를 transaction-local로 설정한다. 신규 user이면 **같은 고정 ID**로 INSERT하고 경쟁 UNIQUE 충돌은 rollback 후 같은 신원을 재조회한다. 전체 user 검색/owner 상승으로 해결하지 않는다.
3. 기존 순서 **user FOR UPDATE → 현재 연결 FOR UPDATE → 세션/제한 문맥 → fence FOR SHARE**를 보존한다. local gate FOR SHARE는 공통 연결 확인 직후에만 추가하며, gate 해제자는 다른 자원을 잠그지 않는다. 신규 local 연결도 기존 연결 snapshot/같은 user 규칙을 따른다. 로그인마다 generation을 올리지 않는다.
4. 기존 공통 판정으로 signup/owner/reconsent를 정하고 결과 세션 UUID를 미리 정한다. 세션/현재 fence 확인 뒤 새 확인 사건 INSERT에서 DB 시각을 받는다. 해당 시각으로 기존 상한 안의 session issued/expires를 계산하여 새 local 원인 세션을 INSERT한다. 같은 transaction에서만 완료한다. 별도 미소비 proof나 두 transaction에 걸친 신원 교환은 없다.
5. COMMIT까지 양방향 FK/deferred guard가 검사되기 전 쿠키를 응답하지 않는다. 실패는 rollback한다. 응답 유실은 새 신원 확인으로 처리하며 기존 확인 사건으로 새 세션/쿠키를 재발급하지 않는다.
6. 이후 최초 가입은 기존 `submitSignupConsents`의 receipt·세 사건·seller·owner·원 signup 교체 경로다. 재동의도 기존 receipt·두 사건·같은 seller owner/교체 경로다. 결과 owner 원인은 각각 signup/reconsent receipt이고 local FK는 NULL이다. `getSession`/업무/로그아웃은 T277-37의 공통 `so_assert_auth_access` 경로를 소비한다.

거부 의미는 DB 식별자/constraint/function과 함께 판정한다. gate/RLS/다른 user는42501, source/namespace/현재 연결·TTL·필수 동의 불변식은23514, 중복 source/result는23505, 다른 소속 FK는23503, manifest/fence 부재·불일치는 기존55000이다. 42501 전체를 재동의로, 23514 전체를 하나의 HTTP 오류로 투영하지 않는다. 잘못된 구현/설정은 별도 실패이고 기존 API의 자격별 오류와 섞지 않는다. HTTP mapping과 신규 local 라우트·앱 query/transaction 코드는 풀스택 소유다.

같은 user의 동시 로그인/종료/가입은 user 잠금으로 직렬화한다. proof는 신규 행이며 다른 transaction의 proof 잠금을 먼저 잡고 user를 역순 잠그는 경로를 만들지 않는다. fence 활성화는 기존처럼 head만 배타 잠근다. 마지막 잠금 대기 후 fresh DB 시각으로 세션 상한을 재검사한다.

## 6. PG17 검증 계획 — 현재 전부 미실행

새 변경 구현은 승인 전이므로 실제 PG17 시험이나 V2를 실행하지 않았다. 기존 기록의 PG17/CI 성공을 이번 변경의 시험으로 재사용하지 않는다. 승인 후 Unix socket·작업 전용 `/tmp` 클러스터·격리 DB에서 수행하고, 실제 서버 버전/대상 검사를 기존 helper로 확인한다. 운영/다른 작업 공간 DB에는 접속하지 않는다.

| 시험 묶음 | 필수 positive/negative |
| --- | --- |
| L01 제한 신원·RLS | 실제 LOGIN NOINHERIT→SET LOCAL ROLE auth에서 local user/연결/확인 사건/결과 세션 성공. 다른 user SELECT0·INSERT 거부, app/cleanup/connector/delivery DML/등록 함수 거부. owner 멤버십 없음·COMMIT/ROLLBACK 뒤 문맥 소멸. |
| L02 기본 차단 | clean migrate 직후 허용 행0·runtime local 생성/발급/접근 거부. custom GUC/role 명 문자열/임시 동명 표 위장 거부. owner의 기대 DB/이름/OID 불일치 등록 거부. local 허용 후 성공, 해제 후 기존 local owner/receipt도 거부. |
| L03 namespace | local user+일반 app 및 역조합 거부, 비정규 local 접두/UUID 불일치 거부. OIDC app local 접두 거부, 일반 OIDC verified_user를 local로 지정·완료 거부. subject/연결 snapshot 이동 거부. 일반 카카오 기존 값은 보존. |
| L04 source 완결/일회성 | source/세션 단독 commit 거부, 네 원인0·2개 거부, 다른 user·연결판·result session 거부, source 재사용/다중 결과 거부. 저장된 xid를 다음 transaction에서 재사용/변경 거부, 삽입 후 revoked/replaced 우회도 거부. |
| L05 첫 가입 | local signup 발급, documents만 허용·업무/owner logout 거부. 기존 세 판/값·미동의422·낡은 판409·같은 키 재생/다른 digest/다른 source 거부. true/true 성공의 seller·동의·receipt·owner·교체 원자성, 중간 실패 효과0. |
| L06 기존 owner/재동의 | 기존 seller·필수 두 agree가 있을 때 local owner. 판 교체 뒤 owner 접근 거부, 같은 신원 reconsent 발급·업무 차단. true/true는 같은 seller owner/교체, 혼합/false·낡은 판은 기존 거절·선택 뉴스/가입 완료 시각 불변. |
| L07 TTL/종료/연결 | signup/reconsent15분·owner12시간 상한·절대 만료/정각·user/gate/fence 잠금 대기 후 만료. 회수·옛 교체 세션·현재 연결/generation 불일치·unlink_pending/unlinked·ambiguous·최초 종료 차단. |
| L08 실제 두 세션 경합 | 같은 user/동일 source 두 발급의 단일 결과·다른 user 정상 병행·로그인↔첫 종료·발급↔fence 활성화 양순서·gate 공유↔해제 배타의 실제 blocker 관찰. 잠금 순서/실패 rollback·효과0. |
| L09 OIDC/가입 회귀 | 기존 `verify-g11*.ts`의 제한 역할·OIDC CAS/TTL/양방향 귀속·signup/reconsent receipt·판 교체·종료·seller admission 실행. 기존 공개 주문/공급가·보관 및 checksum/schema/type 검증도 V2에 포함. |
| L10 migrate | 빈 DB 전체 bootstrap, initial→현재→신규 upgrade와 직전 main 전체 revision→신규 upgrade. 기존 OIDC/signup/reconsent·동의·seller/연결 사실과 함수 OID/ACL/RLS 보존. 예약 namespace 기존 오염 행은 preflight 실패·DDL/history 전체 rollback. 재실행 무변경·down55000. |

시험은 정확 SQLSTATE뿐 아니라 발생 constraint/function·행/효과 수를 함께 기록한다. 최종 V2는 한 번 계획하고 같은 사유 재실행은2회 상한을 지킨다. 실패/미실행/로컬 통과/동일 PR head CI 통과를 별도로 쓴다.

## 7. migration·호환·승인 후 수정 소유권

- 선행은 **T277-37 → T277-44 → T277-42**다. 조사 시점 원장 T277-37은 진행 중이고 원격 open PR에는 T277-37 PR이 아직 관찰되지 않았다. 선행 병합 전에는 이 독립 조사만 수행하며 DB PR 기준 main을 먼저 확정하지 않는다.
- 승인과 T277-37 병합 뒤 그 main을 fetch/재대조해 기존 모든 migration checksum을 고정한다. 현재9개 기존 SQL은 편집하지 않는다. 새 revision은 당시 최대 version보다 큰 하나를 추가한다. 예약 local 접두의 기존 user/연결/OIDC 오염을 전역 사전점검하고 발견 시 자료를 바꾸지 않고55000으로 멈춘다.
- 새 표2개는 빈 상태, 세션 source 열은 nullable 확장이므로 일반 카카오/기존 receipt 행은 그대로 보존한다. 원인 CHECK 교체는 transaction 안에서 수행하며 기존 세 원인의 각 독점 의미를 유지한다. 허용 gate·확인 사건·신원/동의를 migration으로 채우지 않는다.
- 변경 대상 함수만 `CREATE OR REPLACE`로 OID/ACL을 보존하고 snapshot/RLS/권한 기대치를 명시한다. 적용은 기존 lock_timeout5초/statement_timeout60초의 실패 원자성·writer drain을 따른다. 실패 시 전체 rollback, 성공 후 down은55000·후속 migration roll-forward다.
- 기존 historical upgrade 시험은 해당 당시 revision/expected catalog를 유지한다. 전체 최신 schema 기대값만 승인 추가 객체에 맞추고 옛 보장/회귀 assertion을 삭제하지 않는다. `schema.sql`·`schema-security.json`·`src/database.ts`는 실제 승인 PG17 catalog로 다시 생성한다. checksum은 `{file,sha256}[]` 계약을 유지한다.
- DB 작성 범위는 DB.md와 이관/소비 인계·새 migration·DB 검증/생성 타입·snapshot이다. repository/HTTP/API 계약·앱 fixture/시드·CI workflow·로컬 기동 구현은 수정하지 않는다. 새 검증 진입점은 DB 패키지 안에 연결하고 CI 연결/로컬 gate 등록은 조정자를 통해 DevOps에 인계한다.
- PR 전 `work project wiki-flush sellerOrder --into <이 워크트리>`를 수행한다. wiki/log.md는 손으로 고치지 않는다. 필수7잡의 실제 최신 PR head/headSha와 run 링크·PG17 근거를 제출하고 개발 총괄 독립 검수/병합은 조정자가 담당한다. 현재는 PR/이번 변경 CI/운영 실행 모두 없다.

## 8. 조정자에게 요청할 마지막 사전 검토

R73에 따른 두 번째이자 마지막 질문으로 **A안의 저장 의미와 범위**를 개발 총괄에게 묶어 요청한다. 확인할 결정은 고정 namespace/사용자 귀속, 같은 transaction 확인 사건·결과 양방향 FK·네 원인 XOR, owner만 등록하는 DB별 기본 차단 gate 및 기존 제한 역할, 공통 동의/접근/잠금 순서 보존, 위 PG17·bootstrap/upgrade·회귀 묶음이다. 승인 답과 T277-37 병합 기준을 받은 뒤에만 DB 구현을 시작한다.

핵심 가치 끝 점검: 인증 예외를 상품·판매처 모델의 새 최상위 구조나 별도 업무 권한으로 확장하지 않는다. 가입 후 상품 기준 업무 진입은 공통 owner 경로를 유지한다. 상품 화면/금액/사용자 동선은 이번 조사에서 변경하지 않았다.
