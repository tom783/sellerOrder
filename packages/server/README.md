# 서버 공통 기반

기준은 API `0.1.0-draft.3` §2·3, DB `0.1.0-draft.6` §6.1, TECH_SPEC `0.2.1-p2` §1-8과 P3_PLAN F-1이다. 공개 API·DB 계약과 마이그레이션은 이 패키지에서 바꾸지 않는다.

- `OwnerApi`: HTTP 입력 검증·현재 세션/권한·CSRF/Origin·트랜잭션·응답을 연결한다. 기능 route는 strict 입력 schema, 현재 대상 권한 검사, 원자적 effect, 현재 권한으로 만든 응답 projection을 전달한다. 인증·권한은 재생 때도 검사하며 최초 CAS는 새 receipt에서만 한다.
- `Commands`: 인증된 seller + actor 종류/ID + operationId + UUID를 잠금 범위로 삼는다. DB의 `so_insert_command_receipt`와 UNIQUE를 사용하고, 같은 지문은 최초 HTTP status와 결과 참조를 재사용한다. 토큰·추적 ID는 지문에 넣지 않는다. 대상 경로·의미 쿼리·정규화 입력·최초 If-Match·검증된 업로드 ID는 넣는다.
- `StateChanges`: 설치된 `so_transition_rules()`로 대상 테이블/열·전이를 얻고 `version` CAS, 사건, outbox를 같은 transaction에 쓴다. 반환 revision은 문자열이며 합성 revision을 만들지 않는다. 공급가의 별도 원장 전이는 이 helper로 대신하지 않는다.
- `AccountLeases`: 계정 UNIQUE 충돌 때 만료·결과 불명확 아님을 검사하고 같은 행의 generation을 증가시킨다. Job 선택·선점·attempt 생성·회수/epoch 정책은 F-2 소유다.
- `TenantTransactions`: 이미 인증·인가된 주체만 전달한다. `SET LOCAL ROLE sellerorder_app`과 `set_config('app.seller_id', ..., true)`를 transaction 안에서만 실행한다. 요청별 seller/actor/transaction은 객체에 보관하지 않는다.

`OwnerSessions`는 기존 `so_session`을 매 요청 DB에서 확인한다. 쿠키 내부 형식은 `user UUID.base64url 난수 문자열`이며 난수 부분은 32자 이상을 받는다(시험 발급은 32바이트 난수). user UUID는 auth RLS의 조회 selector일 뿐이며, **쿠키 전체의 SHA-256**, 세션 종류/만료/회수/교체, 소유자/가입 완료, 현재 카카오 연결, 필수 동의와 현재 연결의 종료 요청을 확인한 뒤에만 tenant를 얻는다. CSRF도 SHA-256으로 비교한다. 토큰 발급·로그인·신규 TTL·활성 약관판 registry는 AUTH-1 범위다. 시험 fixture 발급 코드는 패키지 export나 런타임 경로에서 가져오지 않는다.

DB 연결은 기존 `DATABASE_URL`을 사용한다. 접속 역할은 소유자/BYPASSRLS 권한 없이 `sellerorder_auth`와 `sellerorder_app`으로 전환할 수 있어야 한다. 일반 업무 쿼리는 app 역할, 인증 쿼리는 auth 역할의 기존 RLS를 사용한다. 이 PR은 운영 역할·권한을 설정하지 않는다.

서비스와 DB 풀은 web composition root에서 프로세스당 하나로 생성한다. 정상 Next 진입점은 `apps/web/app/v1/[...path]/route.ts`다. `GET /v1/commands/{id}`만 현재 구현됐으며, worker 전용 `/v1/runner/*`·`/v1/webhooks/*`는 기존 Caddy 분기를 유지한다. worker의 미구현 경로도 동일 Problem 형식이다.

`response_ref` 내부 형식은 `{httpStatus, resourceId, jobIds, errors}`다. 자원·Job UUID와 안전한 오류 위치/코드/문구만 보관하며 응답 본문/PII/자격을 복제하지 않는다. 기능별 projection은 매 요청 현재 권한·가림을 적용해야 한다. 미완료 receipt의 만료 시각은 설정하지 않는다.

시험 명령은 루트 `pnpm ci:integration`, `pnpm ci:contract`다. integration은 명시한 로컬 `sellerorder_ci` 또는 `sellerorder_verify*`의 관리자 접속을 입력으로 받아 **새 시험 DB와 NOBYPASSRLS·NOSUPERUSER·NOINHERIT 로그인 역할**을 만들고 끝에 제거한다. 기존 DB 하네스로 현재 migration을 적용하며 합성 데이터만 쓴다. TCP CI DB와 `/tmp` Unix socket 모두 지원한다. `pnpm build` 뒤 `pnpm --filter @sellerorder/server runtime:smoke`는 같은 격리 입력으로 빌드된 Next 서버를 실제 기동해 조회·인증·tenant 경계를 확인한다. 시험이 관리하는 새 프로세스·DB·역할만 정리한다.
