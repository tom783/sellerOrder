# 서버 공통 기반

기준은 API `0.1.0-draft.3` §2·3, DB `0.1.0-draft.6` §6.1, TECH_SPEC `0.2.1-p2` §1-8과 P3_PLAN F-1이다. 공개 API·DB 계약과 마이그레이션은 이 패키지에서 바꾸지 않는다.

- `OwnerApi`: 쿠키 형식→멱등키/제출된 예상 판 형식→본문 실제 바이트/JSON/strict schema를 DB 연결 획득 전에 검사한다. 본문 최대 1MiB(정각 포함), 총 읽기 10초이며 헤더 없는 청크도 센다. 초과413, 읽기 시간 초과·취소·깨진 UTF-8/JSON은400 BAD_REQUEST, schema 오류422다. 읽기 종료·실패 모두 lock/timer/listener를 정리한다. 이후 현재 세션·CSRF/Origin·대상 권한을 검사하고 재생→새 접수의 CAS/효과→투영을 연결한다. 기능 route는 schema·인가·원자 효과·projection을 공급한다.
- `Commands`: 인증된 seller + actor 종류/ID + operationId + UUID를 잠금 범위로 삼는다. DB의 `so_insert_command_receipt`와 UNIQUE를 사용하고, 같은 지문은 최초 HTTP status와 결과 참조를 재사용한다. 토큰·추적 ID는 지문에 넣지 않는다. 대상 경로·의미 쿼리·정규화 입력·최초 정규 `X-Expected-Revision`·검증된 업로드 ID는 넣는다. If-Match는 지문에 쓰지 않는다. create처럼 판이 없는 동작은 null이며, 판 필수 여부는 기능 effect의 expectedRevision 호출로 검사한다. 동일 receipt는 CAS보다 먼저 재생한다.
- `StateChanges`: 설치된 `so_transition_rules()`로 대상 테이블/열·전이를 얻고 `version` CAS, 사건, outbox를 같은 transaction에 쓴다. 반환 revision은 문자열이며 합성 revision을 만들지 않는다. 공급가의 별도 원장 전이는 이 helper로 대신하지 않는다.
- `AccountLeases`: 계정 UNIQUE 충돌 때 만료·결과 불명확 아님을 검사하고 같은 행의 generation을 증가시킨다. Job 선택·선점·attempt 생성·회수/epoch 정책은 F-2 소유다.
- `TenantTransactions`: 이미 인증·인가된 주체만 전달한다. `SET LOCAL ROLE sellerorder_app`과 `set_config('app.seller_id', ..., true)`를 transaction 안에서만 실행한다. owner 요청과 이 helper 모두 statement_timeout=10초·idle_in_transaction_session_timeout=5초를 SET LOCAL로 적용한다. 요청별 seller/actor/transaction은 객체에 보관하지 않는다. scheduler/worker/기기는 seller만 주입하며 owner user나 manifest를 부여하지 않는다. G11 내부 user FOR SHARE를 유지한다.

`OwnerSessions`는 기존 `so_session`을 매 요청 DB에서 확인한다. 쿠키 내부 형식은 `user UUID.base64url 난수 문자열`이며 난수 부분은 32~256자다(시험 발급은 32바이트 난수). user UUID로 auth RLS 조회 범위를 좁히고 **쿠키 전체 SHA-256** 일치와 owner 소속을 확인한다. 현재 동의판·연결·종료·회수/만료는 저장에서 `so_assert_auth_access(session, 'owner')`, 읽기에서 `so_assert_auth_read(session)`로 확인한다. 일반 읽기는 확인 직후 읽기 전용이다. `getHomeSummary`, `listHomeTasks`, `listHomeDispatches`, `listHomeProductDispatches`, `listHomeProductSales`, `listProducts`, `listListingConnectionRows`만 스냅숏용 `so_assert_auth_read(session, true)`를 호출하고 이어 읽기에도 같은 확인을 쓴다. 초기 JOIN은 판매자 행을 선잠금하지 않는다. 검증된 user/seller와 배포 manifest는 transaction-local이다. 명명된 G11 오류의 SQLSTATE와 사유를 함께 검사해 재동의403/세션401/현재 연결 거부403을 구별하고, fence 불일치/다른 DB 오류는503으로 닫는다. 가입·로그인 구현과 실제 카카오 호출은 AUTH-1 범위다.

신뢰 입력은 `new OwnerSessions(manifestDigest, publicOrigin)` 또는 프로세스의 `CONSENT_MANIFEST_DIGEST`·`PUBLIC_ORIGIN`이다. 전자는 승인 배포 snapshot의 SHA-256, 후자는 경로 없는 정규 공개 Origin(운영 HTTPS)이다. DB head를 읽어 기대 digest로 쓰거나 요청/전달 헤더를 믿지 않는다. 누락·잘못된 값은 닫힌 상태다. TLS 종단 뒤 내부 Next URL/포트는 CSRF 기대 Origin이 아니다. 운영 배포 전 DevOps가 같은 배포 snapshot/fence 대조와 공개 Origin을 인수해야 하며 이 작업은 운영 설정을 배포하지 않는다.

예상 밖 요청 오류 로그는 `{event,traceId,category}`만 남긴다. category는 고정 분류이며 Error/SQLSTATE/메시지/stack·요청값을 직렬화하지 않는다. 풀은 PG의 비동기 세션 종료를 처리해 프로세스 종료를 방지하며 죽은 연결은 재사용하지 않는다. 풀의 독립 소켓 오류도 안전한 고정 이벤트만 기록한다.

DB 연결은 기존 `DATABASE_URL`을 사용한다. 접속 역할은 소유자/BYPASSRLS 권한 없이 `sellerorder_auth`와 `sellerorder_app`으로 전환할 수 있어야 한다. 일반 업무 쿼리는 app 역할, 인증 쿼리는 auth 역할의 기존 RLS를 사용한다. 이 PR은 운영 역할·권한을 설정하지 않는다.

서비스와 DB 풀은 web composition root에서 프로세스당 하나로 생성한다. 정상 Next 진입점은 `apps/web/app/v1/[...path]/route.ts`다. `GET /v1/commands/{id}`만 현재 구현됐으며, worker 전용 `/v1/runner/*`·`/v1/webhooks/*`는 기존 Caddy 분기를 유지한다. worker의 미구현 경로도 동일 Problem 형식이다.

`response_ref` 내부 형식은 `{httpStatus, resourceId, jobIds, errors}`다. 자원·Job UUID와 안전한 오류 위치/코드/문구만 보관하며 응답 본문/PII/자격을 복제하지 않는다. 기능별 projection은 매 요청 현재 권한·가림을 적용해야 한다. 미완료 receipt의 만료 시각은 설정하지 않는다.

시험 명령은 루트 `pnpm ci:integration`, `pnpm ci:contract`다. integration은 명시한 로컬 `sellerorder_ci` 또는 `sellerorder_verify*`의 관리자 접속을 입력으로 받아 **새 시험 DB와 NOBYPASSRLS·NOSUPERUSER·NOINHERIT 로그인 역할**을 만들고 끝에 제거한다. 병합된 G11 정상 인증 fixture를 사용한다. TCP CI DB와 `/tmp` Unix socket 모두 지원한다. TLS 시험은 별도 임시 Next 앱/자체 인증서/loopback HTTPS 프록시를 만들며 실제 Next 쓰기·재생·Origin 거부·413과 저장 효과를 검사한다. 운영 앱에는 시험 route가 없다. `pnpm build` 뒤 `pnpm --filter @sellerorder/server runtime:smoke`는 빌드된 Next 조회와 시험 route 부재를 확인한다. 자신이 만든 프로세스·DB·역할만 정리한다.
