# T277-44 시험용 신원 DB 소비·이관 인계

기준: R74·R78·R80(2026-12-14), 저장 의미의 승인 입력 `756171b`의 [조사 §1~8](../tech/T277-44-local-identity-db-review.md). 새 revision `20261214140000_local_identity.sql`, 기존9개 바이트는 [입력 checksum](evidence/T277-44-inputs.json)으로 고정했다. R78/R80의 후속 판정은 [전달 근거](evidence/T277-44-r78-r80.md)를 따른다. 이 문서는 앱/운영 실행 승인이 아니다.

## 상태와 인수 경계

DB는 신원 확인 사건과 같은 user·연결·단일 결과 세션의 원자성을 보장한다. 실제 loopback·production/cloud404·Origin/CSRF·서버 selector·쿠키 발급·HTTP 오류 투영은 T277-42/45가 소유한다. T277-37의 일반 요청 인증은 같은 `so_assert_auth_access`를 소비한다. 별도 동의/세션 교체 서비스는 만들지 않는다.

R80은 R74 조건②를 **운영·임시 staging·복구 DB 이름에서 로컬 예약 패턴을 배제하는 계약**으로 충족하도록 조정했다. 운영 이름 미정, 배제 규칙은 T277-53이다. 실제 DB 이름은 만들지 않으며 현재 실제 환경의 비중복 대조를 실행했다는 뜻이 아니다. INFRA가 규칙의 원본이고 CI_PLAN은 실행 위치만 참조한다. T277-53은 T277-49 뒤에 반영하며 T277-44는 그 병합을 기다리지 않는다. T277-55는 그 병합판을 참조할 DevOps 문서 후속이고 이 작업의 선행이 아니다.

| 구분 | 실제 원본의 이름 | `^sellerorder_verify[a-z_]*$`와 대조 |
| --- | --- | --- |
| 격리 로컬 | `sellerorder_verify_local` (`docs/LOCAL.md:92`) | 허용 |
| DB 격리 검증 | `sellerorder_verify`와 소문자/밑줄 접미 (기존 isolated-verification.ts) | 허용 |
| 클라우드 운영 | 미정 유지(R80) | 예약 패턴 배제 계약 T277-53, 실제 적용 전 DevOps 대조 |
| 임시 staging | 미정 유지(R80) | 같은 배제 계약, 실제 적용 전 DevOps 대조 |
| 복구 DB | 미정 유지(R80) | 같은 배제 계약, 실제 적용 전 DevOps 대조 |

## 역할과 기본 차단

새 migration은 `auth_local_test_gate`를 비워 둔다. 일반 auth/app/PUBLIC 및 다른 실행 역할은 이 표나 등록/해제 함수에 권한0이다. 런타임 LOGIN은 NOINHERIT·NOSUPERUSER·NOBYPASSRLS·NOCREATEDB·NOCREATEROLE이고 owner 직접/간접 비구성원이어야 한다. 각 요청 transaction은 `SET LOCAL ROLE sellerorder_auth`를 명시한다.

로컬 DB 준비 담당자만 실제 DB 이름을 대조해 별도 owner 신원으로 다음 SQL을 실행한다. 운영 번들·앱 요청에는 넣지 않는다. 이 SQL은 대상 DB의 OID/이름에만 허용 행을 귀속시키며 이름 변경·잘못된 복사/조회 실패는 차단한다. owner의 DDL/행 관리 능력은 신뢰된 배포 예외다.

```sql
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SELECT public.so_register_local_identity_database(:'expected_local_database_name'::name);
COMMIT;
```

해제는 같은 신원의 `so_unregister_local_identity_database(expected_name)`이다. gate를 공유 잠근 진행 transaction이 끝날 때까지 해제가 기다리고, 해제 commit 뒤 기존 local owner/동의 문맥도 사용 불가하다. 등록·해제는 gate만 만지며 user/연결/fence 역순 잠금을 하지 않는다. DB는 Docker 호스트의 포트 바인딩이나 앱 NODE_ENV를 판정하지 않는다. custom GUC·Host/헤더로 gate를 활성화할 수 없다.

## 제한 auth 소비 순서

1. 앱의 모든 local 진입 조건과 Origin/CSRF·서버 입력 allowlist를 검사한다. provider는 정확히 `local-test:auth-1`, subject는 `local-test:auth-1:<user UUID>`다. UUID는 서버가 selector에 안정적으로 대응시켜 같은 내부 user 문맥으로 재접속한다. 전체 users 조회·OIDC 거래·owner 권한을 쓰지 않는다.
2. BEGIN·요청 timeout·SET LOCAL ROLE 뒤 검증한 `app.user_id`와 배포 manifest를 transaction-local로 전달한다. 최초 생성도 같은 고정 user ID로 INSERT한다. UNIQUE 경합은 rollback 후 같은 ID를 다시 조회하며 다른 신원으로 덮지 않는다.
3. user FOR UPDATE → 현재 연결 FOR UPDATE → 필요한 원 세션/제한 문맥 → fence FOR SHARE 순서다. local gate는 현재 연결 확인 뒤 FOR SHARE로 추가된다. 최초 user INSERT의 gate 확인도 해제와 직렬화하며 새 transaction에서 역순 user 인수를 하지 않는다. 기존 연결을 로그인마다 새 generation으로 복제하지 않는다.
4. 같은 잠금 아래 공통 판정으로 signup/owner/reconsent를 고른다. 새 확인 사건과 결과 세션 UUID는 한 transaction에서 완결한다. DB의 마이크로초를 JS Date로 왕복해 잘라내지 않도록 **INSERT RETURNING/INSERT SELECT**로 발급 시각을 그대로 전달한다.
5. FK/deferred guard까지 성공한 COMMIT 뒤 쿠키를 응답한다. 응답 유실은 새 신원 확인으로 처리한다. 기록된 사건으로 쿠키를 복원하거나 새 결과 세션을 발급하지 않는다.

다음은 소비 순서를 설명하는 DB SQL 형태다. 앱 repository 구현/새 HTTP 계약이 아니다. token/CSRF는 저장소에 고정하지 않은 서버 생성값의 hash만 전달한다. 원문은 SQL/로그/receipt에 넣지 않는다.

```sql
-- 위 user→현재 연결→필요 세션 잠금과 manifest 문맥 설정 뒤
SELECT public.so_lock_consent_fence(:'manifest_digest');
INSERT INTO public.local_identity_verifications
    (id,user_id,provider_app_ref,auth_subject,connection_id,connection_generation,result_session_id)
VALUES (:'new_verification_id',:'verified_user_id','local-test:auth-1',
          'local-test:auth-1:'||:'verified_user_id',
          :'current_connection_id',:'current_generation',:'new_session_id');
INSERT INTO public.seller_sessions
  (id,user_id,seller_id,session_kind,token_hash,csrf_secret_hash,
   issued_at,expires_at,local_identity_verification_id)
SELECT :'new_session_id',user_id,:'verified_seller_or_null'::uuid,
       :'validated_session_kind',:'server_token_hash',:'server_csrf_hash',
       verified_at,verified_at+:'validated_ttl'::interval,id
FROM public.local_identity_verifications
WHERE id=:'new_verification_id' AND user_id=:'verified_user_id';
```

signup/reconsent 최대15분·owner 최대12시간과 현재 동의판·연결·종료 차단은 G11 그대로다. 첫 가입/재동의 성공 owner는 기존 signup/reconsent receipt만 원인으로 사용하고 local 원인 열은 NULL이다. 교체 proof·같은 key 재생·현재 동의판·로그아웃은 기존 함수/서비스를 사용한다.

권한/비활성은42501, namespace/source/시각·현재 연결/동의 불변식은23514, 중복은23505, 같은 user/결과의 FK는23503, manifest/fence는기존55000이다. 발생 function/constraint와 자격을 함께 판정하고 SQLSTATE 전체를 재동의나 단일 HTTP 오류로 변환하지 않는다.

## 운영 기동 전 필수 차단 검사

운영·임시 staging·복구에 적용하기 전에 DevOps는 INFRA의 T277-53 배제 계약과 **실제 DB 이름·실제 연결 대상**을 대조한다. DB 이름만 보고 다른 인스턴스/연결에 적용하지 않는다. 아래 결과는 모두 true여야 하며 실행 신원 비구성원/함수 권한도 별도로 확인한다. 검사 중 조회 실패는 writer 기동 차단이다. 지금 이 작업에서 실제 환경 접속/실행은 하지 않았다.

```sql
SELECT current_database() !~ '^sellerorder_verify[a-z_]*$' AS database_name_not_reserved;
SELECT NOT EXISTS(SELECT 1 FROM public.auth_local_test_gate) AS gate_empty,
       NOT EXISTS(SELECT 1 FROM public.users WHERE public.so_is_local_identity(auth_subject)) AS local_users_empty,
       NOT EXISTS(SELECT 1 FROM public.kakao_connections WHERE public.so_is_local_identity(provider_app_ref)) AS local_connections_empty,
       NOT EXISTS(SELECT 1 FROM public.local_identity_verifications) AS local_verifications_empty;
SELECT NOT has_function_privilege('sellerorder_auth',
         'public.so_register_local_identity_database(name)','EXECUTE') AS runtime_cannot_enable,
       NOT has_table_privilege('sellerorder_auth','public.auth_local_test_gate','INSERT') AS runtime_cannot_write_gate;
```

dump/restore가 허용 행을 운영으로 활성 이관하지 않도록 한다. 본 기능은 위키/앱의 loopback·cloud404 증거를 대신하지 않으며, 보호된 owner가 일부러 제약/운영 이름을 바꾸는 행위를 막는 경계도 아니다.

## migration·보존·복구

선행 [T277-37 PR45](https://github.com/tom783/sellerOrder/pull/45)의 MERGED·mergeCommit `70e8801043c03875eb2b541ea79bb40e432bc05c`·2026-12-14T14:19:53Z를 원격에서 확인했다(R78). 이를 포함한 최신 main `2e43d07`을 정상 merge했다. 이후 변경은 PR47의 로컬 제한 DB 로그인 준비와 PR50의 원화 예산/인프라 문서이며 DB SQL/생성 catalog는 바뀌지 않았다. 새 열은 NULL 확장, 두 새 표는 빈 상태다. 예약 namespace 오염 preflight 실패는 자료 보정 없이 새 DDL/history 전체를 rollback한다. 원인 CHECK는 같은 transaction 안에서 네 원인 XOR로 교체하며 기존 세 원인 행은 변형하지 않는다. writer drain·5초 lock_timeout/60초 statement_timeout을 따른다.

확인 사건은 세션/receipt의 FK 근거이므로 TTL로 삭제하지 않는다. 새 기간을 만들지 않고 DB §9·13.5의 동일 user 인증/동의 증거와 계정 종료·전체 파기 관문을 따른다. 현재 전체 계정 파기는55000으로 닫혀 있으며 source만 먼저 지우는 새 cleanup 권한은 없다. 해제 가능한 gate는 로컬 실행 설정이며 신원 확인 이력과 구분한다. down은55000, 실패 근거 보존 후 후속 migration으로 교정한다.

DB 작성자는 DB.md·새 SQL·DB 시험·catalog/type 생성·이 인계를 소유한다. 앱/시드·fixture·HTTP·CI workflow와 운영 실행은 작성하지 않았다. 필수7잡의 현재 head CI·개발 총괄 독립 검수·main 병합은 별도 관문이다.
