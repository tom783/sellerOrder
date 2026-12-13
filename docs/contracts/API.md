# sellerOrder API 계약 — 웹·실행기·공급사 포털

> 작업 T277-08 · API 판 `0.1.0-draft.3` · 기획 **r7 `ef00bb7051156b2a34153c28be37f4176d16d1c7`** · P2 계약 초안
> 2026-12-13 · T277-05 조건부 수렴 후 API 조건 보강. 서버 및 외부 연동의 실행 검증은 P3에서 진행한다.

## 1. 근거·판·범위

착수 때 원래 체크아웃과 전용 작업 공간 HEAD는 `f11711bb02daea0b95b93202c844e5a8c654d3f9`였다. 개발 총괄 R17의 후속 지정에 따라 `a3f702f` → `4a34b82` → **`0e01ff7`**의 지정 원본을 `git show`와 커밋 간 diff로 재대조했다. 작업 공간의 git 베이스는 f11711b 그대로이며, 아래 계약 내용은 지정 r7에서 읽었다. 원래 체크아웃·기획·동료 계약을 수정하지 않았다. 이 문단은 draft.2의 착수 기록이다.

원본은 `PROJECT.md`, `wiki/index.md`, `docs/CORE_VALUE.md`, `docs/FUNCTIONAL.md`, `docs/SERVICE_SPEC.md` 0~6절·부록 A~D, `docs/planning/index.json`, ADR-0001·0003·0004, 연구 `TOSS_AND_PRODUCT_SYNC.md`·`CHANNEL_INTEGRATION.md`다. 상태·전이 ID는 지정 커밋의 planning을 사용하고, r7 본문의 보강(기간·공급가·준비 수·직전 재조회 실패 선택·단일 공급처 세트·회수 링크)을 함께 적용했다. FUNCTIONAL의 남은 제안/미정 요약은 더 구체적인 r7 본문·확정 DEC로 판정했다. AI는 ADR-0004가 이전 ADR의 원격 MCP·API 키 선택안을 대체한다.

토스쇼핑만 판매처 커넥터로 연다(DEC-001). 직접 입력·범용 엑셀·SNS는 `sales_sources`의 접수 경로이며 외부 API 판매처로 승격하지 않는다. 클레임 승인·거부·판매 취소·교환 재배송 쓰기는 판매자가 판매처에서 한다(DEC-014). sellerOrder는 조회·동기화·사실 기록만 한다. 상품 등록·가격 수정, 직원 초대·역할 편집, 재고·마진/정산, 환불 계산은 범위 밖이다. 판매자 화면/알림은 PC, 공급사 포털은 모바일 우선이다.

기획의 확정 규칙과 **기술 수렴 제안**을 구분한다. API 경로·필드 형식은 이 초안의 제안 계약이며, `KG-*`가 붙은 저장/인증/수명 세부는 구현 승인 전 해소한다. YAML의 `x-known-gaps`, `x-db-source`, `x-db-status`, `x-state-transitions`, `x-screen-ids`, `x-fr-ids`가 동일 정보를 기계 판독 형태로 제공한다. 구현·타입/클라이언트 생성·mock·운영 계정/실데이터·커밋/push/PR은 수행하지 않았다.

T277-08은 TECH_REVIEW §2·3과 TECH_SPEC §1-5~1-8을 따른다. 기획은 기존 r7에 BR-016 보강 `1dfd8ea` 및 SCR-11 보강 `ef00bb7`을 적용했다. TECH_REVIEW C-01·C-06~09를 반영한 이 판에서는 계약으로만 존재하던 실행기·AI JSON 필드를 camelCase로 통일하고, 실행기 신호를 축소했다. draft.2의 필드명과 신호 값은 새 생성 타입·계약 mock에서 교체한다. [TECH_REVIEW](../tech/TECH_REVIEW.md) · [TECH_SPEC](../tech/TECH_SPEC.md)

### 동료 계약 교환 판

| 상대 | 읽은 절대경로·판 | 관찰 SHA-256·판정 |
| --- | --- | --- |
| DB R15/R26 | /Users/hellground/dev/sellerOrder/docs/contracts/DB.md · 0.1.0-draft.2 | 53e69f7b77ade276a3fe03b36dd25cd28619ce805fdd9d1e2acca9bd7edd1985 · §3·4·6·9·11.1 대조, DDL 실행 전 설계 |
| 인프라 R16 | /Users/hellground/dev/sellerOrder/docs/contracts/INFRA.md · INFRA-draft-3 | 03a713a2cacf7fc745d409b247751e98a8e40f5b70430e5885eea096834988c7 · §2-2·3·4·5·6-3·9·12, 구축/실측 전 |
| 기술 | [TECH_SPEC 0.2.0-p2](../tech/TECH_SPEC.md) · [TECH_REVIEW 1.0-p2](../tech/TECH_REVIEW.md) | TECH_REVIEW §2·3, TECH_SPEC §1-5~8·3-2~4를 대조했다. |

R17 즉시 권한 지시도 반영했다: 판매자당 대표 한 계정·활성 실행기 한 대, 연결 해제/자격 변경/등록·교체·회수는 대표만. 이 내용은 현재 r7 BEH-DEVICE와 DB-OWNER로 재대조됐다. 회수는 새 선점을 먼저 막고 진행 쓰기 확인 및 DB 밖 원장 내구 기록까지 마친 뒤 완료한다.

## 2. 공통 전송·필드·오류 규칙

- 기준 경로 `/v1`, 같은 출처 HTTPS. 배포 주소는 미정이므로 YAML의 `.invalid` 주소는 자리표시다. 외부 판매처는 브라우저에서 직접 부르지 않는다.
- 경로/쿼리의 ID는 불투명 문자열이다. 외부 상품/주문/송장/전화/우편번호를 숫자로 바꿔 앞자리 0이나 정밀도를 잃지 않는다. 원 주문·상품주문은 `(seller, sales_source, 외부 ID)` 범위로 중복 방지한다.
- 시각은 RFC 3339 UTC `Z`, 표시·업무 날짜는 `Asia/Seoul`. 구간은 시작 포함·끝 미포함이다. 일반 목록은 cursor+limit(기본 50·최대 100, 기술 제안), 안정 tie-breaker `id`. cursor는 권한/필터/정렬/스냅샷에 묶인다. 잘못된 cursor 400, 보존 창 지난 cursor 410 후 목록 전체 재동기화. 배열의 빈 값은 정상이다.
- 명시하지 않은 null과 누락은 같지 않다. `required` 필드는 null 허용 스키마일 때만 null이다. 미상 금액은 null, 실제 0원은 0. 원 단위 정수·KRW, JSON 안전 정수 범위 ±9,007,199,254,740,991 이내다. 단가/합계 PoC 전 토스 금액을 추측하지 않는다.
- 서버는 요청의 알 수 없는 필드를 422로 거절한다. 외부 API의 새 필드는 어댑터가 수용하고 새 **상태 값**은 원문 보존·자동 진행 중지로 처리한다. 공개 응답의 새 enum/error는 클라이언트가 일반 미확인 상태로 표시하며 자동 쓰기를 재시도하지 않는다.
- 오류 매체는 `application/problem+json`: 필수 `type,title,status,code,traceId,retryable`; 선택 `detail,currentRevision,retryAfterSeconds,errors[]`. `errors[].path`는 JSON Pointer/행·열 위치다. 오류/로그에 PII·자격·원 파일 내용을 넣지 않는다. 429는 `Retry-After` 초를 보낸다. retryable은 전송 재요청 가능성이지 외부 쓰기 반복 허가가 아니다.
- 자원 최초 변경은 강한 `If-Match: "version"` 또는 일괄 행 `expectedRevision`으로 CAS한다. 미제출 428, 오래된 버전 412 `VERSION_CONFLICT`. 같은 멱등 요청 재생은 버전 재검사보다 먼저 기존 접수 결과를 확인한다. 단 인증/권한/가림은 매 요청 다시 검사한다. ETag 합성 대상은 KG-06 수렴 전까지 확정 저장 열로 꾸미지 않는다.

### 멱등·부분 성공·완료의 의미

판매자·공급사·실행기·가입 대기 주체가 보내는 상태 변경 요청에는 `Idempotency-Key` UUID가 필요하다. 카카오 로그인 콜백은 브라우저에 묶인 일회용 `state`, 공유 웹훅은 공급자 이벤트 ID, 연결 해제 웹훅은 현재 카카오 연결에 대한 회수 처리 상태로 중복을 막는다. 사용자 행동당 한 번 생성해 네트워크 재요청/오프라인 재전송에 재사용한다. 서버 범위는 인증된 seller+actor/grant/device+operationId+키, 지문은 경로 대상·의미 쿼리·입력·최초 버전·검증된 업로드 ID다. 인증 토큰/추적 ID는 의미 지문에 넣지 않는다. 같은 키/같은 지문은 최초 상태 코드·결과 참조 또는 동일 commandId, 다른 지문은 409 `IDEMPOTENCY_KEY_REUSED`다. 권한이 회수되거나 개인정보가 가려진 뒤 옛 PII 응답 본문을 재생하지 않고 현재 권한으로 참조를 투영한다.

`command_receipts` 접수·현재 상태/CAS·업무 변경·후속 Job·`state_events`·`outbox_events`는 한 DB transaction(DB-TX-01)이다. 외부 HTTP 중 DB 잠금을 길게 유지하지 않는다. outbox는 적어도 한 번 전달될 수 있어 event/topic/수신자/업무 효과 ID로 중복을 억제한다. 미완료·외부 결과 미확인 명령을 TTL로 잊지 않는다. 종료 명령·오프라인 재전송·PC 재생의 정확 TTL은 KG-05/06이다.

`202 CommandReceipt`는 접수다. `Location: /v1/commands/{commandId}`와 `getCommand`, `getJob`, 대상 조회를 따른다. 공급사 `200 RowReceipt`도 **회신 접수**이며 발송 처리 완료가 아니다. 행/차수 간에는 부분 성공, 한 판매 옵션의 SKU·공급처·스케줄 또는 한 포털 회신 행 내부는 원자적이다. 실패 행의 입력은 보존하고 성공 행을 재등록하지 않는다. 포털 갱신 요청202는 최종 명령 폴링 대상이 아닌 알림 요청 접수다.

서로 다른 키로 같은 차수를 홈/상세/스케줄에서 눌러도 같은 차수 전송 효과만 만든다. 송장 효과는 `(fulfillment_id, shipment revision, operation kind)`를 유지하고 미반영 확인 재실행도 같은 업무 키에 attempt만 추가한다(DB-TX-05). 같은 송장번호가 다른 상품주문에 있으면 판매자 범위에서 택배사와 무관하게 멈춘다. 다른 판매자의 번호 존재는 노출하지 않는다. 활성 차수는 전송 뒤 아직 종료 안 된 배정도 포함해 상품주문당 0..1, freeze 뒤 포함 행 불변이다.

## 3. 인증·인가·테넌트 경계

| 호출자 | 인증·권한 | 거절/PII 경계 |
| --- | --- | --- |
| 대표 웹 | so_session Secure/HttpOnly/SameSite + 같은 출처 Origin + 쓰기 X-CSRF-Token. seller는 세션에서만. 역할은 대표 하나. | 가입을 마친 대표만 사용한다. 대표 아닌 주체 403 OWNER_REQUIRED, 타 테넌트 대상 404. 쿠키·토큰/자격 응답 캐시 no-store. |
| Mac 실행기 | 대표의 1회 10분 코드 → Mac 키체인 키쌍/공개키 귀속 → nonce 서명 → 단기 token. seller/device/key generation/recovery epoch/scopes를 매 요청 검사. | 기본 5분 토큰·nonce/갱신 수치는 제안. 최소 버전은 새 인수에 검사, 유효 진행/확인 임대 결과는 수신. 회수/만료/옛 epoch/세대 결과는 업무 반영 거절. 비밀번호·쿠키·AI 자격 없음. |
| 공급사 | 링크 capability(hash만 저장) + 등록 휴대폰 코드 확인 → so_portal 한정 cookie + X-Portal-CSRF-Token. | 발주 grant=seller/supplier/batch, 회수 grant=claim+item 하나. 인증 전 발주/수취인/전화 원문 없음. 사용자 입력 전화로 다른 사람 인증 못 함. OTP 비용/방식/TTL은 KG-01. |
| 구매자 주문서 | 링크 fragment capability를 UI에서 제거한 뒤 Authorization bearer로 전송. form이 고른 상품/옵션만. | 결제/등록 권한 없음. 자기 제출 ID 접수만, 다른 제출 열람·판매자/공급사 API 접근 불가. |
| 가입 대기 | so_signup 단기 쿠키 + 같은 출처 Origin + X-Signup-CSRF-Token. | 동의 제출 권한만 부여한다. SellerSession이 필요한 API에는 401이다. |
| 카카오 웹훅 | 공식 Authorization: KakaoAK 대표 어드민 키. 공유는 X-Kakao-Resource-ID와 share_attempt, 연결 해제는 app_id와 user_id를 대조한다. | worker가 키를 상수 시간으로 비교하고 헤더 원문을 기록하지 않는다. |

복구 중 승인도 별도 경계다. DB 밖 제어 원장에 회수·가림·만료와 복구 epoch를 내구 기록하고 DB 반영과 둘 다 확인한 뒤 완료한다. 복구 뒤 옛 credential/lease 세대가 유효해지지 않게 매 요청 검증한다. 원장 불가·복구 중은 503 `CONTROL_LEDGER_UNAVAILABLE`/`SERVER_RECOVERY_IN_PROGRESS`, 옛 epoch는 403 `RECOVERY_EPOCH_MISMATCH`. 제어 원장의 원자성·장애 보상·runtime 서명 직렬화는 KG-02이며 실제 보장을 시험했다고 주장하지 않는다.

### 대표 카카오 로그인·가입·종료

| 호출 | 성공 | 검사 및 실패 |
| --- | --- | --- |
| startKakaoLogin | 302 카카오 인가 화면으로 이동하고 로그인 거래 쿠키를 발급한다. | 공유와 같은 카카오 개발자 앱을 쓴다. 서버 설정의 콜백 주소와 동일 출처 화면만 리다이렉트에 사용한다. |
| completeKakaoLogin | 303. 정상 가입 완료 계정은 새 so_session과 작업 홈, 첫 로그인·가입 미완료 계정은 so_signup과 가입 동의 화면을 받는다. | 서버가 거래 쿠키와 일회용 state를 대조한다. 만료·재생·잘못된 콜백은 400 KAKAO_CALLBACK_INVALID, 취소는 400 KAKAO_LOGIN_CANCELED, 토큰 검증 실패는 401 KAKAO_ID_TOKEN_INVALID다. 탈퇴 처리 중인 계정은 403 OWNER_REQUIRED다. |
| submitSignupConsents | 204. 동의 기록과 대표 계정 활성화를 원자적으로 반영하고 so_session을 발급한다. 대기 세션은 폐기한다. | 가입 대기 쿠키·전용 CSRF·같은 출처 Origin·멱등 키가 필요하다. 필수 동의 하나라도 false면 422 SIGNUP_CONSENT_REQUIRED로 가입 미완료를 유지한다. 문서 판이 바뀌면 409 CONSENT_VERSION_CONFLICT로 최신 판을 다시 보여 준다. |
| logoutSeller | 204. 현재 서버 세션을 폐기하고 so_session을 만료한다. | 대표 세션·CSRF·같은 출처 Origin·멱등 키가 필요하다. 카카오 계정 연결과 실행기 등록은 유지한다. |
| requestAccountClosure | 202 AccountClosureReceipt. 대표가 서비스에서 요청한 연결 끊기 또는 탈퇴를 접수하고 so_session을 만료한다. | 대표 세션·CSRF·같은 출처 Origin·멱등 키가 필요하다. 접수와 동시에 모든 판매자 세션과 신규 작업·기기 등록을 차단한다. 접수 응답은 최종 완료와 구분한다. |
| receiveKakaoUnlinkCallback | 200, 3초 안에 응답한다. | 카카오 대표 어드민 키와 app_id가 맞으면 user_id로 현재 연결을 찾아 회수·탈퇴 절차를 접수한다. 기존 연결이 없거나 동일 연결의 처리가 이미 시작됐으면 추가 상태 변경 없이 응답한다. 잘못된 요청이나 내부 오류도 카카오 명세에 따라 200으로 응답하며, 내부 오류는 재처리 대상으로 기록한다. |

카카오에서 사용하는 프로필 정보는 **회원 식별자(sub)와 닉네임**이다. 인가 요청은 openid와 profile_nickname 범위를 사용한다. 회원 식별자는 문자열로 보존하고 users.auth_subject와 대조하며 닉네임은 표시용이다. 이메일·전화번호·프로필 사진 동의를 요청하거나 값을 저장하지 않는다. web이 같은 호스트의 인증된 내부 호출로 인가 코드 교환을 맡기면 worker가 카카오 토큰 서명, 발급자, 대상 앱, 만료, nonce를 확인하고 검증된 두 프로필 값만 web에 전달한다. 인가 코드·state·토큰·비밀 원문은 로그와 브라우저 응답 본문에 남기지 않는다. 로그인 거래·가입 대기 쿠키는 짧은 유효 기간과 Secure·HttpOnly·SameSite=Lax를 쓴다. 서버는 관리자 키·카카오 토큰을 브라우저에 전달하지 않는다. [카카오 인가 코드·토큰 명세](https://developers.kakao.com/docs/ko/kakaologin/rest-api) · [ID 토큰 검증](https://developers.kakao.com/docs/ko/kakaologin/utilize).

첫 가입에서 이용약관과 개인정보 처리방침(구매자 정보 처리 위탁 포함)은 필수다. 새 기능 소식은 선택이며 생략은 미동의다. 두 문서와 선택 동의 안내의 판, 항목별 동의 여부, 서버 기록 시각을 저장한다(TECH_REVIEW C-04). 사용자가 판을 선택하거나 클라이언트 시각을 증거로 제출하지 않는다. 가입 화면에는 서버가 현재 판을 제공한다. 약관·처리방침 본문은 출시 전 오너 확인 대상이다.

연결 끊기와 탈퇴는 같은 회수 절차를 사용한다. 카카오에서 먼저 끊은 경우에는 POST로 등록한 인증 웹훅으로 시작하고, 가입 미완료자라면 대기 세션만 폐기한다. sellerOrder에서 먼저 요청하면 worker가 카카오 연결 해제 API를 호출하고 그 결과를 확인한다. 이미 끊긴 상태도 확인한 뒤 같은 접수로 처리한다. 두 경로 모두 신규 선점을 즉시 차단하고 진행 중 쓰기는 BEH-DEVICE에 따라 확인 조회만 허용한다. 확인 유예를 넘긴 쓰기는 결과확인필요로 남기고 차단하며, 새 쓰기를 자동으로 재할당하지 않는다. DB 및 DB 밖 회수 원장에 기록한 뒤 토큰·임대·채널과 늦은 결과를 거절한다. 외부 응답 불명·원장 기록 실패 중에는 접근 차단을 유지한다. 보관·가림·백업 파기는 BR-009와 §8을 따르며 전량 즉시 삭제를 트리거하지 않는다. [카카오 연결 해제 웹훅](https://developers.kakao.com/docs/ko/kakaologin/callback).

## 4. 화면 → operationId

대표 화면 공통은 `getSession`, `listProducts`(왼쪽 색인), `listNotifications`/`streamNotifications`, 관련 `getCommand`다. 이 목록은 YAML `x-screen-operations`와 정확히 같으며 실행기·포털의 보조 호출도 포함한다. 화면 탐색 GET은 읽기 전용이다. 카카오 로그인 콜백 GET은 검증된 일회용 거래를 소비하고 세션을 발급한다. 예외 처리 시작은 `beginException`이다. 단순 상품→옵션 이동은 TRN-PRD-*의 표시 전이이지 서버 업무 mutation이 아니다.

아래 표는 웹의 직접 호출과 화면을 지원하는 실행기·공급사 포털·공개 접수·카카오 콜백 operation을 함께 연결한 목록이다. 호출 주체별 권한은 §3과 §12의 actor, YAML의 `x-actor`·`security`를 따른다.

| 화면 | 호출 operationId |
| --- | --- |
| SCR-01 홈 | `beginException`, `cancelBatch`, `claimJob`, `collectConnection`, `decidePreflightFailure`, `deferException`, `dispatchBatch`, `dispatchBatches`, `getBatch`, `getClaim`, `getCommand`, `getDashboard`, `getException`, `getJob`, `getManualAction`, `getOrder`, `getProduct`, `getSession`, `listActivities`, `listBatches`, `listClaims`, `listConnections`, `listExceptions`, `listHumanChecks`, `listJobs`, `listListings`, `listNotifications`, `listProducts`, `markBatchDelivered`, `markClaimMessageSent`, `markNotificationRead`, `prepareBatchShare`, `prepareBatches`, `prepareClaimMessage`, `reconcileJob`, `recordClaimSupplierFact`, `recordReturnHandling`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `replaceSupplier`, `reportJobProgress`, `requestHumanCheck`, `requestShipmentSync`, `retryBatchDelivery`, `revalidateException`, `streamNotifications`, `submitJobResult`, `syncClaim` |
| SCR-02 주문함/상세 | `getActivity`, `getCommand`, `getJob`, `getOrder`, `getSession`, `listActivities`, `listDeliveryCompanies`, `listJobs`, `listNotifications`, `listOrders`, `listProducts`, `markNotificationRead`, `reconcileJob`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `replaceSupplier`, `requestShipmentSync`, `streamNotifications`, `submitJobResult` |
| SCR-03 판매처 연결 | `completeRunnerCommand`, `createConnection`, `createPairingCode`, `disconnectConnection`, `focusHumanCheck`, `getCommand`, `getConnection`, `getConnectionCapabilities`, `getJob`, `getRunnerBudgets`, `getScheduleSettings`, `getSession`, `heartbeatRunner`, `listConnections`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `listRunners`, `markNotificationRead`, `openRunnerHintChannel`, `pairRunner`, `refreshProductList`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `testConnection`, `updateConnectionMethods`, `updateScheduleSettings` |
| SCR-04 일정·공급처 설정 | `collectConnection`, `configureSupplierPlatform`, `createSupplier`, `getCommand`, `getConnection`, `getFile`, `getFileContent`, `getScheduleSettings`, `getSession`, `getSupplierPlatformConnection`, `listConnections`, `listNotifications`, `listProducts`, `listSuppliers`, `markNotificationRead`, `openSupplierPlatformLogin`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `updateProductFulfillment`, `updateScheduleSettings`, `updateSupplier`, `uploadFile` |
| SCR-05 상품 연결/발주 준비 | `acceptAIProposal`, `commitImport`, `correctImportRow`, `createImport`, `createListing`, `createProduct`, `createSalesOption`, `createSupplier`, `getAIStatus`, `getCommand`, `getFile`, `getFileContent`, `getImport`, `getImportTemplate`, `getProduct`, `getSalesOption`, `getScheduleSettings`, `getSession`, `listAIProposals`, `listListings`, `listNotifications`, `listProductOptions`, `listProducts`, `listSuppliers`, `markNotificationRead`, `refreshProductList`, `registerDesktopSubscription`, `rejectAIProposal`, `rejectMappingSuggestion`, `removeDesktopSubscription`, `reportAIFailure`, `savePreparationRows`, `streamNotifications`, `submitAIResult`, `unlinkMapping`, `updateMapping`, `updateOptionFulfillment`, `updateProductFulfillment`, `updateSupplier`, `uploadFile` |
| SCR-06 차수 상세/전송 | `cancelBatch`, `completeRunnerCommand`, `confirmKakaoRoom`, `decidePreflightFailure`, `dispatchBatch`, `getBatch`, `getBatchPreview`, `getCommand`, `getFile`, `getFileContent`, `getJob`, `getManualAction`, `getSession`, `listActivities`, `listBatches`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `markBatchDelivered`, `markNotificationRead`, `prepareBatchShare`, `prepareBatches`, `receiveKakaoShareCallback`, `registerDesktopSubscription`, `removeDesktopSubscription`, `retryBatchDelivery`, `startJobWrite`, `streamNotifications`, `submitJobResult`, `uploadFile` |
| SCR-07 공급사 포털 | `commitPortalTrackingImport`, `correctPortalTrackingRow`, `createPortalTrackingImport`, `getPortalBatch`, `getPortalFile`, `getPortalFileContent`, `getPortalReturn`, `getPortalTrackingImport`, `listDeliveryCompanies`, `requestPortalChallenge`, `requestPortalRenewal`, `submitPortalReply`, `submitPortalReturnReply`, `uploadPortalFile`, `verifyPortalChallenge` |
| SCR-08 클레임 조회 | `createReturnPortalLink`, `getActivity`, `getClaim`, `getCommand`, `getFile`, `getFileContent`, `getOrder`, `getSession`, `listActivities`, `listClaims`, `listDeliveryCompanies`, `listNotifications`, `listProducts`, `markClaimMessageSent`, `markNotificationRead`, `prepareClaimMessage`, `recordClaimSupplierFact`, `recordReturnHandling`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `requestShipmentSync`, `streamNotifications`, `syncClaim`, `uploadFile` |
| SCR-09 사람 확인 | `claimJob`, `completeRunnerCommand`, `focusHumanCheck`, `getCommand`, `getHumanCheck`, `getJob`, `getManualAction`, `getRunnerFile`, `getRunnerFileContent`, `getSession`, `listHumanChecks`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `markNotificationRead`, `openSupplierPlatformLogin`, `reconcileJob`, `registerDesktopSubscription`, `removeDesktopSubscription`, `renewJobLease`, `reportJobProgress`, `requestHumanCheck`, `resolveHumanCheck`, `startJobWrite`, `streamNotifications`, `submitJobResult`, `uploadRunnerEvidence` |
| SCR-10 직접·엑셀·SNS 접수 | `acceptAIProposal`, `commitImport`, `confirmIntake`, `confirmIntakePayment`, `correctImportRow`, `createImport`, `createIntake`, `createListing`, `createOrderForm`, `createProduct`, `createSalesOption`, `discardIntake`, `getAIStatus`, `getCommand`, `getFile`, `getFileContent`, `getImport`, `getImportTemplate`, `getIntake`, `getPublicOrderForm`, `getSalesOption`, `getSession`, `listAIProposals`, `listDeliveryCompanies`, `listIntakes`, `listListings`, `listNotifications`, `listProductOptions`, `listProducts`, `markNotificationRead`, `registerDesktopSubscription`, `rejectAIProposal`, `removeDesktopSubscription`, `reportAIFailure`, `streamNotifications`, `submitAIResult`, `submitPublicOrderForm`, `updateIntake`, `uploadFile` |
| SCR-11 연결된 기기 | `claimAITask`, `claimJob`, `completeKakaoLogin`, `createPairingCode`, `createRunnerChallenge`, `getAIStatus`, `getActivity`, `getCommand`, `getConnection`, `getJob`, `getRunnerBudgets`, `getRunnerFile`, `getRunnerFileContent`, `getSession`, `getSupplierPlatformConnection`, `heartbeatRunner`, `issueRunnerToken`, `listAITasks`, `listActivities`, `listConnections`, `listJobs`, `listNotifications`, `listProducts`, `listRunners`, `logoutSeller`, `markNotificationRead`, `openRunnerHintChannel`, `openSupplierPlatformLogin`, `pairRunner`, `receiveKakaoUnlinkCallback`, `registerDesktopSubscription`, `removeDesktopSubscription`, `renewJobLease`, `reportJobProgress`, `requestAccountClosure`, `revokeRunner`, `startKakaoLogin`, `streamNotifications`, `submitSignupConsents`, `uploadRunnerEvidence` |
| SCR-12 AI 연결 | `claimAITask`, `getAIStatus`, `getCommand`, `getSession`, `heartbeatRunner`, `listAIProposals`, `listAITasks`, `listNotifications`, `listProducts`, `listRunners`, `markNotificationRead`, `registerDesktopSubscription`, `removeDesktopSubscription`, `reportAIFailure`, `streamNotifications`, `submitAIResult` |
| SCR-13 상품/옵션/판매처별 판매 | `createIntake`, `createListing`, `createProduct`, `createSalesOption`, `getCommand`, `getOrder`, `getProduct`, `getSalesOption`, `getSession`, `listBatches`, `listClaims`, `listExceptions`, `listListings`, `listNotifications`, `listOrders`, `listProductOptions`, `listProducts`, `markNotificationRead`, `prepareBatches`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `unlinkMapping`, `updateMapping`, `updateOptionFulfillment`, `updateProductFulfillment`, `updateSupplyCost` |

SCR-12의 AI 켜기/끄기·예약·프로그램 선택·가짜 견본 시험·AI로 채우기는 실행기 **로컬 제어**다. 웹은 상태/대기/제안과 설치 안내를 보여 주며, 서버가 CLI를 깨우는 endpoint나 원격 예약 설정을 만들지 않는다(ADR-0004). 로컬 IPC/앱 열기 방식·호환 버전은 KG-07에서 수렴한다. AI 없이 직접 입력·주문/발주가 끝나야 한다.

## 5. 실행기↔서버 공통 Job

ADR-0003 §3의 종류는 `order.collect`, `order.ack`, `shipment.write`, `shipment.update`, `claim.read`, `product.list`, `supplier.upload`, `supplier.tracking`이다. 종류/읽기·쓰기/위치/방식은 독립 축이다. 서버 API·파일 파서·실행기·판매자 직접이 `JobTask`와 `NormalizedResult`를 공유한다. 로그인 점검·창 열기·Mac 공유는 제한된 `RunnerCommand`; AI는 판매자 시작 전용 AI 일감 계약으로 나눈다.

| 호출 | 요청/응답 | 허용/실패 의미 |
| --- | --- | --- |
| claimJob | supportedKinds·절차 호환판·execute/reconcile → JobLease 또는 204 | 현재 seller/device/key/epoch, 최소 버전, 같은 계정 1·기기 1, 기한/업무 창/예산을 검사한 뒤 원자 선점. 토스 server Job은 실행기에 주지 않음. |
| renewJobLease | leaseId·attemptId·leaseGeneration·recoveryEpoch + X-Lease-Token → JobLease | DB now 기준 만료 전 CAS만. WSS 재연결/heartbeat가 임대를 주지 않음. 종료된 임대를 되살리지 않음. |
| startJobWrite | 현재 임대+targetRevision+직전 Observation → WritePermit | 쓰기 시작을 영속 접수한 뒤 한 번 실행. 응답 불명은 같은 키로 접수 확인. 새 permit/키로 외부 재송신 금지. 창 종료/notAfter 뒤 새 쓰기 금지. |
| reportJobProgress | sequence·stage·건수·발생 시각 → Job | 같은 seq 같은 내용 재생, 다른 내용 409. 자유 로그/PII 없음. stage만으로 업무 완료 아님. |
| requestHumanCheck | 현재 임대+gate+가린 증거 → HumanCheck | 실행중→사람확인대기, PC 알림 outbox. 웹 resume 202→로컬 세션 재검증 성공 뒤만 실행중. 실패/시간 초과는 수동 경로. |
| submitJobResult | 정규화 result·outcome·쓰기 뒤 Observation → 202 동일 commandId | 서버 schema 재검증·CAS. 외부 쓰기 성공은 조회 증거 대상/예상 상태·송장 일치가 필요. partial은 실패 대상만 후속. 임대 만료/회수/옛 세대 409/403. |
| getJob/getRunnerBudgets/listRunnerCommands | 재접속 때 현재 서버 상태 조회 | Job.updatedAt=jobs.state_changed_at. 하트비트 및 leaseExpiresAt과 구분. 가용 신호 유실에도 서버 상태로 복구. |

`Job`에는 `idempotency_key`, 서버 발급 `notAfter`, `attemptId`, `updatedAt`가 있고, `JobLease`에는 `leaseId/leaseGeneration/leaseExpiresAt`, `runnerId`, 기기 키 세대·복구 epoch·runtime proof가 있다. DB 대응은 `jobs.id`, `job_attempts.id`, `account_leases.id` 및 동일 선점 generation이다. `notAfter`는 브라우저 작업의 업무 창 끝과 `jobs.deadline_at` 중 이른 값이다(API 작업에는 업무 창을 적용하지 않음). 이미 쓰기 시작을 접수한 한 건은 별도의 `confirmationUntil` 동안 **확인 조회만** 한다. 유예는 notAfter + 5분을 초기 기본값으로 적용한다. 초과한 미확인 쓰기는 결과확인필요로 전환하고 그 연결의 새 쓰기를 막는다. 유예 실측과 읽기 시간 상한은 KG-02다.

위 용어는 JSON 필드명이다. DB 열과 외부 공급자의 필드명은 각 원본에서 정의한다.

임대 120초·heartbeat 30초·단기 토큰 300초·프록시 90초 이상은 R21/인프라의 **수렴·실측 전 제안**이다. 동적 Job 봉투는 worker runtime 키, 실행 절차는 분리된 release 키로 검증한다. runtime 봉투의 canonical 직렬화·알고리즘·교체·신뢰 키와 초기 pairing proof 형식은 KG-02다. 이 초안의 Ed25519 절차 표기도 기술 제안이며 확정 플랫폼 사실이 아니다. 임의 코드/셸/URL/AI 지시문을 Job으로 내려보내지 않는다. 웹의 연결 시험/파일 서명은 인증된 worker 내부 호출에서 seller/대상/목적을 검사하고 평문 자격을 되돌려 주지 않는다. 일반 복호화 도구도 없다(INFRA-draft-3).

WSS의 RunnerHint는 브라우저 Job 도착(jobs_available)과 연결 상태 변경(credential_revoked, minimum_version_changed)을 전달한다. 인수·임대·진행·쓰기 시작·사람 확인·결과·예산·파일과 유실·중복 복구는 기기 인증 outbound HTTPS가 원본이다. 제한 로컬 명령은 listRunnerCommands에서 조회하고, PC 알림은 §8 전달 경로를 사용한다. AI 일감은 판매자가 시작한 로컬 실행이 HTTPS로 조회·인수한다.

외부 쓰기 요청이 도달했는지 모호하거나 임대가 끊기면 결과확인필요다. `account_leases.external_write_uncertain`을 유지해 해당 계정 새 쓰기 선점을 막는다. DB fencing은 외부 사이트에서 옛 요청을 취소하지 못한다. 실행 정지 확인과 외부 재조회 뒤 이미 반영=완료, 미반영 확실+처음=동일 업무 키 1회 재실행, 여전히 모호=판매자 확인으로 간다. exactly-once 외부 효과를 보장하지 않는다(DB-TX-04). 최소 버전 미달은 새 인수만 거절하고 토큰/임대가 유효한 진행/확인 결과는 받는다. 회수·교체도 동일 drain 경계다.

브라우저 기본 업무 창은 KST [08:00,22:00)다. 넓히기·좁히기·익일 종료를 지원하며 600회는 창 단위다. updateScheduleSettings는 시작=끝을 422 BUSINESS_WINDOW_START_EQUALS_END로 거절하고 기존 설정을 유지한다. 예정 브라우저 작업이 새 창 밖에 있으면 저장 후 200 ScheduleSettingsResult의 warnings에 BUSINESS_WINDOW_OUTSIDE_SCHEDULE을 담는다. 경고에는 점검·수집·전송 구분과 예정 시각이 포함되며 좁히기와 넓히기에 같은 경고를 사용한다. 변경한 업무 시간은 다음 창부터 적용하고 진행 중인 창의 사용량은 유지한다. 창 밖 읽기/세션 점검은 건너뛰고 다음 기존 예약의 조회 창으로 이어받는다. 창 밖 쓰기는 다음 창 시작이 긴급 기준보다 앞이면 이월, 아니면 예정 시각에 판매자 직접 예외다. 서버 API/파일 해석/포털/가림/PC 알림은 이 창 제한을 받지 않는다. 카카오 Excel 공유 창·AI 로컬 실행의 업무 창과 일반 브라우저 예산 분류는 기술 수렴에서 분리한다.

## 6. 공급사 링크·회신·오프라인

발주 알림은 링크와 발주 사실만. 등록 휴대폰 확인 뒤 그 판매자·공급처·차수만 열고 수취인은 안심번호 우선 온전히 보인다. `requestPortalChallenge`에 linkToken만 보내며 전화번호를 선택하지 못한다. `verifyPortalChallenge`가 scoped 쿠키를 발급한다. 코드 TTL/시도·세션 TTL·발송 업체는 KG-01이다. 링크 토큰은 URL fragment에서 초기 UI가 꺼내 Authorization/교환 요청에만 쓰고 URL·Referer·로그에 남기지 않는다.

포털 `getPortalBatch` → `submitPortalReply`(명시적 행+expectedRevision+fact) 또는 송장 파일 격리→검증→행 수정→`commitPortalTrackingImport`다. 발주 확인·품절 사유·송장·출고 중지(이미 출고면 송장)·검수 이상(사진 필수)의 조건은 SupplierFact 스키마와 허용 전이로 검사한다. 공급사는 클레임 승인/거부/환불을 입력하지 않는다. 행별 접수 결과 `RowReceipt`는 success/duplicate/rejected를 구분한다. 원인·잠금·만료·버전은 재접수 때도 검사한다.

송장반영중부터 그 상품주문 행은 `ROW_LOCKED`, 다른 행은 계속 입력 가능하다. 마지막 상품주문 종료 때 차수 전체 읽기 전용, 그때부터 7일 만료다. 만료는 410 `LINK_EXPIRED`, 권한 없음은 404/403이며 PII를 보내지 않는다. 원 링크를 다시 열지 않고 대표가 `createReturnPortalLink`로 해당 claim+상품주문 하나만 회수 링크를 만든다. 회수/도착/검수/사진만, **수취인 필드가 없는 PortalReturn**, 클레임 종결+7일이다. 종결 전 만료 시각은 null이며 무기한 보관 승인으로 해석하지 않는다. 카톡 Excel 공급처는 DEC-030 판매자 문구/회신 기록을 따른다.

오프라인 입력은 grant/대상별 임시 보관하고 같은 Idempotency-Key로 재전송한다. reconnect 뒤 인증·만료·행 버전을 다시 조회한다. 성공 뒤 임시 본 제거, 409/412 충돌은 입력을 보존해 현재 값과 대조, 410은 자동 재전송을 멈추고 새 접근 요청을 안내한다. 만료·로그아웃·가림 이후 PII 캐시를 계속 열지 않도록 클라이언트 정리를 구현해야 하며 브라우저 저장 보안/정확 수명은 KG-01/06이다.

## 7. 토스 어댑터·카카오 경계

토스 연동 연구는 문서 확인/실호출 0건이다. 아래 외부 API 기능은 P-00~17 검증을 전제로 한 **조건부 경로**다. 키·운영 데이터에 접근하지 않았다.

| 공통 종류 | 서버 작업자(고정 EIP) 외부 호출 | 실행기/웹 경계 |
| --- | --- | --- |
| 연결 시험/토큰 | oauth2.cert.toss.im/token + 택배사/최근 주문 읽기. 토큰은 재사용, 본문 인증명/IP 실제 검증 전. | 웹은 키 입력→worker 내부 검사, 실행기에는 키/토큰 없음. worker만 KMS/격리 암호문 접근. |
| order.collect | GET /orders/v2 + /orders/products/{id}. 31일 분할·cursor 끝까지·열린 주문 재훑기·상품주문 ID 멱등. | 실행기 토스 수집 없음. 날짜 필터의 주문일/변경일 의미는 P-03 전 추측하지 않음. |
| order.ack | PUT /orders/products/status, PREPARING_PRODUCT만, 100건 묶음/건별 실패+재조회. | 클레임 승인/판매 취소 값을 동일 API로 보내지 못하게 허용 목록 제한. 발주 확인이 취소 방지 보장 아님. |
| shipment.write/update | 직전 GET 취소/클레임 조회→PUT /orders/products/delivery→단건 GET 송장·상태 확인. | 송장 등록과 수정이 같은 외부 호출이라 동일 업무 키/재시도 제한 필수. 교환 클레임 재배송 입력은 판매자 직접. |
| claim.read | claim-groups/claims/detail + 주문 상태 취소 감지. 빈 items여도 hasNext면 계속, 중복 묶음 제거. | 정기 목록 15분 하한, 지금 확인은 상품주문 1건 60초 하한. 토스 반영 시차 동안 기존 상태 유지. |
| product.list | products/v2, product-items/grouped-by-products 및 상세, 전체 읽기 비교. | 옵션 ID 유지는 PoC 전 보조 값, 옵션 문자열 변경은 재확인. 웹 판매처 가격/상태 쓰기 없음. |
| supplier.upload/tracking | 공급사 플랫폼 공식 API가 검증된 경우만 worker. | API 없으면 등록 Mac의 공급사 플랫폼 전용 브라우저, 안 되면 판매자 직접 파일. 1단계 브라우저 예시는 토스가 아닌 공급사 플랫폼. |
| kakao_excel/AI | 서버는 공급처 양식·대상 참조/가린 AI 일감·결과 검증만. | Mac 공유 창+판매자 방 선택/보냈어요, AI는 판매자 버튼·로컬 예약·도구 0개. 카톡 앱 자동 조작/서버 AI 호출 없음. |

발주 전송과 송장 반영 직전에는 취소·클레임·원 주문 상태를 재조회한다. 발주 재조회 실패는 해당 판매처 주문만 제외/다음 차수다. r7 BR-005 당일 기한 예외는 `decidePreflightFailure`의 다시 확인 1회/확인 없이 보내기(대표 위험 선택·시각 감사)/다음 차수이며, 미선택은 이월이다. 차수 이미 전송이면 같은 공급처 지금 발주로 처리한다. **알려진 취소·열린 클레임·송장 직전 재조회는 이 예외로 우회하지 않는다.** 전송 freeze와 외부 호출 사이 취소 경합은 없앨 수 없고 늦게 발견하면 출고 중지/긴급 경로로 보낸다.

토스 HTTP 200도 resultType/FAIL 및 ErrorType/errorCode의 TOO_MANY_REQUEST를 검사한다. HTTP 상태만 성공 판정하지 않는다. 401 한 번 갱신 실패는 재인증필요, 외부 제한/시간 초과 쓰기는 미도달을 가정하지 않고 재조회 먼저다. 외부 호출 수치는 연구의 문서 정보며 P3 실제 적용 확인 전 보장하지 않는다.

카카오 링크 공유는 판매자 클릭 SDK→콜백이다. 공식 `Authorization: KakaoAK`, `X-Kakao-Resource-ID`, `CHAT_TYPE/HASH_CHAT_ID`와 서버 발급 만료 share_attempt를 검사해 영속 접수한 뒤 3초 내 2xx. 콜백 중복/지난 시도는 현재 차수 상태를 바꾸지 않는다. 방 타입/비교용 ID만 있고 방 이름은 없으므로 이름 표시를 지어내지 않는다. PC 콜백 실동작은 KG-04. 근거: [카카오 공유 웹훅 명세](https://developers.kakao.com/docs/ko/kakaotalk-share/callback), [SDK 콜백 설정](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link#webhook), 2026-12-13 공식 문서 재확인. 이 문단은 문서상 인증/응답 요건의 대조이며 실기 성공 증거가 아니다.

## 8. PC 알림·파일·개인정보 수명

PC 알림은 `state_events→outbox_events→notifications→notification_deliveries`의 같은 알림 ID를 쓴다. 웹은 SSE + Last-Event-ID, 유실/재접속은 저장 목록 cursor, 동의한 PC Web Push와 해당 Mac 알림도 같은 ID다. readAt과 해결/전달은 별개, 알림 읽음으로 예외를 닫지 않는다. cursor 만료 410이면 전체 미해결 목록을 다시 읽는다. 취소 공급사확인/회수 검수대기에는 조용히 진행, 판매자 행동 발생 시 PC 알림, 긴급은 발주−30분/발송 기한 당일 15시/클레임−4시간이다. 이미 취소완료 무응답도 발송 기한 당일 15시, 취소 주문 출고는 dueAt=null·immediate=true로 바로 긴급이다.

브라우저 종료·알림 권한 거부·PC 꺼짐 때 OS 전달은 보장하지 않는다. 다음 PC 접속에 저장 알림·긴급 원인을 복구한다. 휴대폰 알림톡/SMS/메일 대체를 추가하지 않는다. 공급사 발주/휴대폰 확인 발송은 별도이며 업체 응답 ID만으로 외부 멱등 발송을 보장하지 않는다. 알림 30일 보관은 DB 기술 제안, 최종 재생/수신 cursor·내구 확인 방식은 KG-05다.

파일은 private 저장소 목적별 분리·격리 업로드·실제 형식/압축 해제량/매크로/악성/이미지 메타데이터 검사 후에만 업무 연결한다. 정확 상한(10MiB·행 수 등)은 기술 제안이며 YAML 확정 기본값으로 숨겨 고정하지 않았다. `File.state/mediaType/sizeBytes/sha256`는 검사 결과, 미확인 형식/바이트는 null이다. 민감 파일은 서버 경유 GET마다 권한/만료/가림 검사와 감사, 짧은 서명 URL은 상품 썸네일에만 쓴다. 링크/다운로드 권한보다 URL 수명이 길지 않게 한다.

수취인은 발송 처리+30일, 열린 클레임은 종결+30일, 이행중단도+30일에 운영 원본에서 실제 제거/가림한다. 단일 주문 검수 사진도 그 주문 시계다. 여러 주문 발주서·증거·남은 엑셀은 **포함 주문 가림 시각 최솟값에 파일 전체 실제 삭제**(4a34b82 BR-009), 가린 사본 재생성/접근만 막은 원본 보존 없음. 그 뒤 `410 FILE_EXPIRED`, 민감 객체 URL/과거 버전/파생 본도 정리하고 내려받음·보냄의 비민감 감사 사실만 남긴다. 업로드 엑셀은 검증/오류 수정 완료·폐기 시 더 일찍 삭제, Mac 카톡 임시 본은 보냈어요 뒤 즉시 삭제·충돌/재부팅 잔여도 정리한다. 백업/PITR/수동 사본까지 최대 가림+7일, 복구 전 외부 원장을 재적용하고 옛 세대를 차단한다. 정확 정리/원장 장애 복구는 P3/P4 검증 대상이다.

## 9. 화면 필드 → DB 대응

아래는 DB draft.2의 실제 설계 열 또는 명시적 파생식이다. ORM/테이블을 실행했다는 뜻이 아니다. API ID는 허용된 업무 ID만 노출하고 seller_id/credential_ref/object_key/KMS 키/내부 scope는 클라이언트가 자유 선택할 수 없다. 원문 3값 승인 매핑, 세트 동일 공급처, 연결 ID 유지·모르는 값 null을 기본으로 대조했다.

| 화면 | 표시/입력 DTO | 실제 열·파생 경로 |
| --- | --- | --- |
| SCR-01 | Dashboard, Product, Exception, Preparation, Revenue, Batch | products→sale_options→승인 mapping_rules→sales_listings; exceptions/exception_targets; purchase_orders/po_lines/po_exclusions; DB-INVARIANT-07~12 파생 |
| SCR-02 | OrderItem 상태 3축·수취인·송장·Activity | orders→order_items→활성 fulfillment_runs, claims, order_recipients, shipments/current_shipment_id, state_events/job_attempt_events |
| SCR-03 | Connection 능력·만료·IP·PairingCode | channel_connections/connection_operations; credential_ref 존재만; runner_registrations/runner_devices; 고정 출구 IP는 인프라 설정(업무 DB 열 아님) |
| SCR-04 | ScheduleSettings, Supplier, File | product_schedules/schedule_slots/schedule_occurrences; execution_windows; suppliers/supplier_connections; file_assets. 전역 기본값·연락처 상세는 KG-06 |
| SCR-05 | Listing, MappingSuggestion, SalesOption, Preparation | sales_listings→mapping_rules.sale_option_id→sale_options.product_id; option_components/skus; suppliers/product_schedules; SKU/공급처/시각 옵션 줄 원자 저장 |
| SCR-06 | Batch, BatchLine, ShareAttempt, File | purchase_orders→po_lines/po_assignments/po_exclusions; delivery_attempts.confirmation_kind/provider_event_id/room_fingerprint; file_assets/asset_order_items |
| SCR-07 | PortalAccess/Batch/Line/Return, ReplyRow | portal_grants(supplier_id, batch_id 또는 claim_id+order_item_id, purpose, locked_at, expires_at); fulfillment_runs.portal_locked_at; supplier_replies. 회수 DTO는 PII 없음 |
| SCR-08 | Claim·SupplierFact·회수/검수·환불 원문 | claims(cancel_state/return_state, external_status_raw, deadline_at, closed_at, replacement_run_id); supplier_replies/result/reason/shipment/photo. 회수 송장/환불 snapshot 세부 KG-06 |
| SCR-09 | HumanCheck, JobLease, ManualAction | jobs.state 및 account_leases/job_attempts/job_attempt_events; state_events/outbox. 관문 대기/수동 표현 상세 저장 KG-06 |
| SCR-10 | Intake, IntakeLine/Draft, ImportRow, FieldError | intakes(intake_method, state, seller_confirmed_at, payment_confirmed_at, payment_due_at, registered_order_id)→intake_lines(field_errors, field_confidence, encrypted_recipient, sale_option_id, quantity). 업로드 집계/상품·송장오류행·공개 form 저장 KG-06/08 |
| SCR-11 | Runner 상태·영향 작업 수·교체/회수, RunnerBudget | runner_devices(state, key_generation, app_version, heartbeat_at, revoke_requested_at, revoked_at), runner_registrations; jobs execution_location=runner 대상 COUNT; browser_budget_windows/execution_windows |
| SCR-12 | AIStatus·AITask·제안, 로컬 제어 | ai_tasks/ai_submissions; 기기/일감 소유 범위; enabled/program/schedule/사용량은 로컬 상태 읽기 보고(서버 저장 상세 KG-06), 원자 인수 KG-07 |
| SCR-13 | Product→SalesOption→Listing, Revenue/SupplyCost | products.id→sale_options.product_id→mapping_rules.sale_option_id→sales_listings; option_cost_versions 유효 구간과 orders.paid_at/order_items 금액·취소·반품·교환 제외 파생 |

### DTO 필드별 실제 칼럼·파생식

세부 필드의 required/null/type은 §12와 YAML이 원본이다. 다음 표의 “수렴 필요”는 실제 컬럼이 없는/미명시한 부분이며 이 표를 근거로 DB 컬럼을 임의 생성하지 않는다.

| DTO.field | 실제 table.column 또는 파생 | 판정 |
| --- | --- | --- |
| Product.id | products.id | 대응/파생 |
| Product.revision | products.version (DB-STATE) | 대응/파생 |
| Product.name | products.name | 대응/파생 |
| Product.thumbnailUrl | products.representative_image_id → image_assets.thumbnail_object_key → 권한 확인 뒤 짧은 서명 URL(내부 object key 비노출) | 대응/파생 |
| Product.optionCount | COUNT(sale_options.id WHERE product_id=products.id AND retired_at IS NULL) | 대응/파생 |
| Product.salesChannels | sale_options → mapping_rules.sale_option_id(승인 활성) → sales_listings.sales_source_id → sales_sources.label DISTINCT | 대응/파생 |
| Product.todoCount | exceptions + exception_targets → order_items.sale_option_id → sale_options.product_id 집계 | 대응/파생 |
| Product.urgentCount | 위 조회에서 exceptions.state=긴급 또는 immediate_action 집계 | 대응/파생 |
| Product.revenue | Revenue 파생식 | 대응/파생 |
| Product.fulfillment | products.default_supplier_id/default_schedule_id → product_schedules/schedule_slots | 대응/파생 |
| Product.lastCheckedAt | sales_listings.observed_at 집계 | 대응/파생 |
| Product.stale | channel_connections.last_success_at/상태 + sales_listings.observed_at으로 파생 | 대응/파생 |
| SalesOption.id | sale_options.id | 대응/파생 |
| SalesOption.revision | sale_options.version (DB-STATE) | 대응/파생 |
| SalesOption.productId | sale_options.product_id | 대응/파생 |
| SalesOption.name | sale_options.name | 대응/파생 |
| SalesOption.sku | option_components.sku_id → skus.code(단일 구성일 때; 복수는 components) | 대응/파생 |
| SalesOption.components | option_components(sale_option_id, sku_id, units) → skus.code | 대응/파생 |
| SalesOption.fulfillment | sale_options.supplier_override_id/schedule_override_id, NULL은 products.default_* 상속 | 대응/파생 |
| SalesOption.supplyCost | option_cost_versions(amount_krw, recorded_at, effective_from, initial_backfill) | 대응/파생 |
| SalesOption.revenue | Revenue 파생식 | 대응/파생 |
| SalesOption.todoCount | exception_targets→order_items.sale_option_id 집계 | 대응/파생 |
| SupplyCost.amount | option_cost_versions.amount_krw, 미입력은 행 없음→null | 대응/파생 |
| SupplyCost.recordedAt | option_cost_versions.recorded_at | 대응/파생 |
| SupplyCost.effectiveFrom | option_cost_versions.effective_from(최초 initial_backfill=true는 null) | 대응/파생 |
| Revenue.period | API from/to 또는 KST [오늘-29일 00:00, 내일 00:00), UTC 변환; DB-INVARIANT-09 | 대응/파생 |
| Revenue.salesAmount | SUM(order_items.gross_line_krw-discount_line_krw), orders.paid_at 기간, 취소/반품 확인/EXCHANGE_REPLACEMENT 제외; price_basis 미확인 금액 제외 | 대응/파생 |
| Revenue.supplyCostAmount | 위 집합에서 유효 option_cost_versions.amount_krw × order_items.quantity(구성/배수는 해당 옵션 스냅샷), 공급가 미상 제외 | 대응/파생 |
| Revenue.salesLessSupplyCost | 공급가가 있는 동일 판매 부분집합의 salesAmount - supplyCostAmount. 전체 판매 합계와 부분집합 차액을 혼동하지 않음 | 대응/파생 |
| Revenue.unknownAmountCount | gross_line_krw/discount_line_krw/price_basis 미확인 건수 | 대응/파생 |
| Revenue.missingCostSaleCount | 유효 option_cost_versions 없는 판매 건수 | 대응/파생 |
| Revenue.cancelCount | 원 결제 기간 order_items.cancel_confirmed_at IS NOT NULL 건수 | 대응/파생 |
| Revenue.returnCount | 원 결제 기간 order_items.return_confirmed_at IS NOT NULL 건수 | 대응/파생 |
| Revenue.asOf | DB 조회 스냅샷 시각 | 대응/파생 |
| Revenue.stale | 관련 channel_connections.state/last_success_at 및 external_observed_at으로 파생 | 대응/파생 |
| Listing.id | sales_listings.id | 대응/파생 |
| Listing.revision | sales_listings.version (DB-STATE) | 대응/파생 |
| Listing.productId | 활성 승인 mapping_rules.sale_option_id → sale_options.product_id; 미연결 null | 대응/파생 |
| Listing.salesOptionId | 활성 승인 mapping_rules.sale_option_id; 미연결 null | 대응/파생 |
| Listing.connectionId | sales_listings.sales_source_id → channel_connections.sales_source_id | 대응/파생 |
| Listing.salesChannel | sales_sources.label | 대응/파생 |
| Listing.externalProductId | sales_listings.external_product_id | 대응/파생 |
| Listing.externalOptionId | sales_listings.external_option_id(보조) | 대응/파생 |
| Listing.externalProductName | sales_listings.product_name_raw | 대응/파생 |
| Listing.externalOptionText | sales_listings.option_text_raw | 대응/파생 |
| Listing.mappingState | sales_listings.mapping_state | 대응/파생 |
| Listing.quantityMultiplier | mapping_rules.quantity_multiplier(미연결은 전달 기본 1, 저장 규칙 아님) | 대응/파생 |
| Listing.price | sales_listings.price_krw | 대응/파생 |
| Listing.rawSaleState | sales_listings.sale_status_raw | 대응/파생 |
| Listing.lastCheckedAt | sales_listings.observed_at | 대응/파생 |
| Listing.stale | 관측 시각 + 연결 상태 파생 | 대응/파생 |
| Listing.waitingOrderCount | order_items.listing_id → fulfillment_runs.state=매칭필요/발주대기 COUNT | 대응/파생 |
| Listing.nextDispatchAt | 매핑 옵션의 유효 product_schedules → schedule_occurrences.scheduled_at MIN | 대응/파생 |
| Listing.suggestions | mapping_proposals(candidate_option_id, input_revision, status, origin, confidence) | 대응/파생 |
| Listing.externalUrl | provider+external_product_id로 허용 판매처 URL 생성; 저장 열 아님 | 대응/파생 |
| Connection.id | channel_connections.id | 대응/파생 |
| Connection.revision | channel_connections.version (DB-STATE) | 대응/파생 |
| Connection.provider | channel_connections.provider → toss_shopping 직렬화 | 대응/파생 |
| Connection.externalAccountId | channel_connections.external_account_id | 대응/파생 |
| Connection.name | sales_sources.label | 대응/파생 |
| Connection.state | channel_connections.state | 대응/파생 |
| Connection.capabilities | connection_operations(operation_kind, method, execution_location, enabled) + 검증된 어댑터 registry | 대응/파생 |
| Connection.credentialConfigured | credential_ref 존재 여부(값/참조 비노출) | 대응/파생 |
| Connection.credentialExpiresAt | channel_connections.expires_at | 대응/파생 |
| Connection.lastSuccessAt | channel_connections.last_success_at | 대응/파생 |
| Connection.nextCollectionAt | channel_connections.next_collect_at | 대응/파생 |
| Connection.loginState | 전용 프로필 점검 결과 표현; 상세 저장 열 DB 미명시(KG-06) | 수렴 필요 |
| Connection.disconnectPending | 해제 command_receipts.status + 진행 jobs/계정 lease 파생 | 대응/파생 |
| Connection.failureCode | state_events.reason_code(연결 대상 최신) | 대응/파생 |
| Connection.helpUrl | 어댑터 허용 안내 링크 registry | 대응/파생 |
| Supplier.id | suppliers.id | 대응/파생 |
| Supplier.revision | suppliers.version (DB-STATE) | 대응/파생 |
| Supplier.name | suppliers.name | 대응/파생 |
| Supplier.type | suppliers.kind(supplier/self/3pl) 표시 변환 | 대응/파생 |
| Supplier.channel | suppliers.delivery_channel | 대응/파생 |
| Supplier.contactName | suppliers.contact_ref가 참조하는 연락처 구조 미명시(KG-06) | 수렴 필요 |
| Supplier.phone | suppliers.contact_ref가 참조하는 등록 휴대폰 구조 미명시(KG-06) | 수렴 필요 |
| Supplier.email | suppliers.contact_ref 연락처 구조 미명시(KG-06) | 수렴 필요 |
| Supplier.mode | suppliers.send_mode | 대응/파생 |
| Supplier.templateFileId | suppliers.template_asset_id | 대응/파생 |
| Supplier.confirmationDueMinutes | suppliers.confirmation_due_rule의 표현·파생(정확 구조 미명시 KG-06) | 수렴 필요 |
| Supplier.platformName | supplier_connections.platform_name | 대응/파생 |
| Supplier.platformMethod | supplier_connections→execution_scopes에 묶인 커넥터 방식(저장 상세 KG-06) | 수렴 필요 |
| Supplier.rememberedRoomReference | suppliers.last_room_fingerprint(링크 공유만, 파일 공유 null) | 대응/파생 |
| OrderItem.id | order_items.id | 대응/파생 |
| OrderItem.revision | order_items.version + 활성 fulfillment_runs.version의 DTO 합성 ETag; 단일 버전/CAS 합성 규칙은 KG-06 | 수렴 필요 |
| OrderItem.productId | order_items.sale_option_id → sale_options.product_id | 대응/파생 |
| OrderItem.salesOptionId | order_items.sale_option_id | 대응/파생 |
| OrderItem.listingId | order_items.listing_id | 대응/파생 |
| OrderItem.productName | order_items.name_snapshot(본문 name/option_snapshot 표기) | 대응/파생 |
| OrderItem.optionName | order_items.option_snapshot | 대응/파생 |
| OrderItem.connectionId | orders.connection_id | 대응/파생 |
| OrderItem.salesChannel | order_items.sales_source_id → sales_sources.label | 대응/파생 |
| OrderItem.externalOrderId | orders.external_order_id | 대응/파생 |
| OrderItem.externalOrderProductId | order_items.external_order_item_id | 대응/파생 |
| OrderItem.rawState | order_items.external_status_raw | 대응/파생 |
| OrderItem.stateRecognized | 어댑터 상태 허용 집합 포함 여부, 미인식은 자동 중지 | 대응/파생 |
| OrderItem.fulfillmentState | 활성 fulfillment_runs.state | 대응/파생 |
| OrderItem.claimIds | claims.order_item_id 일치 ID 집계 | 대응/파생 |
| OrderItem.quantity | order_items.quantity | 대응/파생 |
| OrderItem.paidAt | orders.paid_at | 대응/파생 |
| OrderItem.orderedAt | orders.ordered_at | 대응/파생 |
| OrderItem.shipmentDueAt | order_items.dispatch_due_at | 대응/파생 |
| OrderItem.recipient | order_recipients → 권한별 RecipientView 투영 | 대응/파생 |
| OrderItem.deliveryMemo | order_recipients.encrypted_memo 복호화·가림 정책 | 대응/파생 |
| OrderItem.supplierId | fulfillment_runs.supplier_id | 대응/파생 |
| OrderItem.batchId | po_assignments.order_item_id → batch_id(활성 assignment) | 대응/파생 |
| OrderItem.tracking | fulfillment_runs.current_shipment_id → shipments | 대응/파생 |
| OrderItem.automationBlockReasons | 원 상태/claim·mapping·tracking reservation·계정 불명·교환 중복 guard 파생 | 대응/파생 |
| OrderItem.isExchangeReplacement | order_items.external_order_type 또는 fulfillment_runs.kind | 대응/파생 |
| OrderItem.replacementOfOrderItemId | fulfillment_runs.prior_run_id → order_item_id, claims.original_item_ref | 대응/파생 |
| OrderItem.exchangeClaimId | fulfillment_runs.replacement_claim_id | 대응/파생 |
| OrderItem.lastCheckedAt | order_items.external_observed_at | 대응/파생 |
| OrderItem.externalUrl | provider+원 ID로 허용 판매처 URL 파생 | 대응/파생 |
| RecipientView.masked | order_recipients.privacy_state/masked_at | 대응/파생 |
| RecipientView.name | order_recipients.encrypted_name 권한별 복호화 또는 null | 대응/파생 |
| RecipientView.phone | order_recipients.encrypted_phone(안심번호 우선) 또는 null | 대응/파생 |
| RecipientView.phoneKind | order_recipients.phone_kind | 대응/파생 |
| RecipientView.postalCode | order_recipients.encrypted_postcode 복호화 또는 null | 대응/파생 |
| RecipientView.address1 | order_recipients.encrypted_address에서 분리 투영 또는 null | 대응/파생 |
| RecipientView.address2 | order_recipients.encrypted_address에서 분리 투영 또는 null | 대응/파생 |
| RecipientView.maskAt | order_recipients.mask_due_at | 대응/파생 |
| Batch.id | purchase_orders.id | 대응/파생 |
| Batch.revision | purchase_orders.version (DB-STATE) | 대응/파생 |
| Batch.supplierId | purchase_orders.supplier_id | 대응/파생 |
| Batch.supplierName | suppliers.name | 대응/파생 |
| Batch.scheduledAt | purchase_orders.scheduled_at | 대응/파생 |
| Batch.state | purchase_orders.state | 대응/파생 |
| Batch.channel | purchase_orders.channel_snapshot | 대응/파생 |
| Batch.includedCount | po_lines COUNT(차수 freeze 목록) | 대응/파생 |
| Batch.excludedCount | po_exclusions COUNT | 대응/파생 |
| Batch.lines | po_lines + po_exclusions → BatchLine | 대응/파생 |
| Batch.confirmationDueAt | purchase_orders.confirmation_due_at | 대응/파생 |
| Batch.deliveredAt | delivery_attempts.confirmed_at(confirmation_kind 구별) | 대응/파생 |
| Batch.confirmedAt | supplier_replies 발생/기록 시각 중 발주 확인 성공 시각 | 대응/파생 |
| Batch.lockedAt | purchase_orders.locked_at | 대응/파생 |
| Batch.expiresAt | purchase_orders.expires_at 및 portal_grants.expires_at | 대응/파생 |
| Batch.previewFileId | file_assets 목적=batch_export + 차수 연계 저장 상세 KG-06 | 수렴 필요 |
| Batch.deliveryEvidence | delivery_attempts.confirmation_kind | 대응/파생 |
| BatchLine.orderItemId | po_lines.order_item_id 또는 po_exclusions.order_item_id | 대응/파생 |
| BatchLine.productId | po_lines.product_snapshot의 참조 또는 option_snapshot→상품 | 대응/파생 |
| BatchLine.salesOptionId | po_lines.option_snapshot 참조 | 대응/파생 |
| BatchLine.productName | po_lines.product_snapshot 표시명 | 대응/파생 |
| BatchLine.optionName | po_lines.option_snapshot 표시명 | 대응/파생 |
| BatchLine.quantity | po_lines.quantity | 대응/파생 |
| BatchLine.included | po_lines 존재 여부 vs po_exclusions | 대응/파생 |
| BatchLine.exclusionReason | po_exclusions.reason 기계 코드 변환 | 대응/파생 |
| BatchLine.revision | 참조 이행/대상 버전. freeze 이후 포함 내용 불변, CAS 투영 규칙 KG-06 | 수렴 필요 |
| Tracking.carrierCode | shipments.carrier_code | 대응/파생 |
| Tracking.trackingNumber | shipments.tracking_number_raw(정규화 키는 비노출) | 대응/파생 |
| Tracking.validationState | shipments.validation_result 표시 변환 | 대응/파생 |
| Tracking.validationErrors | shipments.validation_result의 필드 오류 투영 | 대응/파생 |
| Tracking.source | shipments.source | 대응/파생 |
| Tracking.receivedAt | shipments.observed_at | 대응/파생 |
| Tracking.confirmedAt | job_targets.observed_at + fulfillment_runs.dispatched_confirmed_at | 대응/파생 |
| Claim.id | claims.id | 대응/파생 |
| Claim.revision | claims.version (DB-STATE) | 대응/파생 |
| Claim.orderItemId | claims.order_item_id | 대응/파생 |
| Claim.productName | order_items.name_snapshot | 대응/파생 |
| Claim.optionName | order_items.option_snapshot | 대응/파생 |
| Claim.kind | claims.kind/origin(주문 상태 취소 합성) | 대응/파생 |
| Claim.rawState | claims.external_status_raw | 대응/파생 |
| Claim.cancelState | claims.cancel_state | 대응/파생 |
| Claim.returnState | claims.return_state | 대응/파생 |
| Claim.reason | claims 사유 상세 저장 열 미명시(KG-06) | 수렴 필요 |
| Claim.occurredAt | claims.external_created_at(없으면 observed_at + 출처 표시 필요 KG-06) | 수렴 필요 |
| Claim.observedAt | claims.observed_at | 대응/파생 |
| Claim.dueAt | claims.deadline_at | 대응/파생 |
| Claim.supplierResponse | supplier_replies.result/reason | 대응/파생 |
| Claim.supplierRespondedAt | supplier_replies.occurred_at/recorded_at 구별 | 대응/파생 |
| Claim.collectionTracking | 회수 송장 저장 상세 DB 미명시(KG-06) | 수렴 필요 |
| Claim.inspection | supplier_replies.result | 대응/파생 |
| Claim.photoFileIds | supplier_replies.photo_asset_id → file_assets | 대응/파생 |
| Claim.replacementOrderItemId | claims.replacement_run_id → fulfillment_runs.order_item_id | 대응/파생 |
| Claim.refundRawState | claims 외부 환불 snapshot(세부 열 미명시 KG-06) | 수렴 필요 |
| Claim.refundAmount | claims 외부 환불 snapshot(세부 열 미명시 KG-06) | 수렴 필요 |
| Claim.externalUrl | provider+원 claim key 허용 URL 파생 | 대응/파생 |
| Exception.id | exceptions.id | 대응/파생 |
| Exception.revision | exceptions.version (DB-STATE) | 대응/파생 |
| Exception.category | exceptions.category, cause_domain+kind로 판정 | 대응/파생 |
| Exception.kind | exceptions.kind | 대응/파생 |
| Exception.state | exceptions.state | 대응/파생 |
| Exception.productId | exception_targets→order_items→sale_options.product_id | 대응/파생 |
| Exception.salesOptionId | exception_targets→order_items.sale_option_id | 대응/파생 |
| Exception.productName | 대상 order_items/상품 스냅샷 표시명 | 대응/파생 |
| Exception.optionName | 대상 order_items.option_snapshot | 대응/파생 |
| Exception.causeType | exceptions.cause_domain | 대응/파생 |
| Exception.causeId | exceptions.cause_id | 대응/파생 |
| Exception.affectedCount | exception_targets COUNT | 대응/파생 |
| Exception.dueAt | exceptions.due_at | 대응/파생 |
| Exception.urgentAt | exceptions.urgent_at | 대응/파생 |
| Exception.immediate | exceptions.immediate_action | 대응/파생 |
| Exception.deferredUntil | exceptions.snoozed_until | 대응/파생 |
| Exception.reason | 원인 reason_code + 서버 표시 문구(원 PII 미복제) | 대응/파생 |
| Exception.actions | 현재 상태/권한/원인별 허용 operationId 파생 | 대응/파생 |
| Job.id | jobs.id | 대응/파생 |
| Job.revision | jobs.version (DB-STATE) | 대응/파생 |
| Job.kind | jobs.kind | 대응/파생 |
| Job.task | jobs.kind + job_targets 대상 + collection_checkpoints 조회 창으로 typed payload 조립 | 대응/파생 |
| Job.connectionId | jobs.connection_id | 대응/파생 |
| Job.supplierId | jobs.supplier_connection_id → supplier_connections.supplier_id | 대응/파생 |
| Job.executionLocation | jobs.execution_location | 대응/파생 |
| Job.method | jobs.method | 대응/파생 |
| Job.state | jobs.state | 대응/파생 |
| Job.idempotencyKey | jobs.idempotency_key | 대응/파생 |
| Job.notAfter | 브라우저는 min(유효 execution_windows 창 끝, jobs.deadline_at); API는 창 제외 deadline_at. deadline NULL fallback은 KG-02 | 수렴 필요 |
| Job.confirmationUntil | 이미 시작한 1건 확인 timeout의 서버 계산; 정확 수치/저장은 KG-02 | 수렴 필요 |
| Job.attemptId | 현재 job_attempts.id | 대응/파생 |
| Job.scheduledAt | jobs.scheduled_at | 대응/파생 |
| Job.startedAt | 현재 job_attempts.started_at | 대응/파생 |
| Job.completedAt | jobs.finished_at | 대응/파생 |
| Job.retryAt | jobs.available_at(재시도대기에서만) | 대응/파생 |
| Job.replayCount | jobs.confirmed_absent_retry_count | 대응/파생 |
| Job.resultCode | 최신 job_attempt_events.result_code | 대응/파생 |
| Job.updatedAt | jobs.state_changed_at (heartbeat·lease 연장과 구분) | 대응/파생 |
| Job.decisionReason | state_events.reason_code + execution_windows·긴급 기준 판정 문구. 자유 로그 저장 아님. | 대응/파생 |
| Job.supplierConnectionId | jobs.supplier_connection_id | 대응/파생 |
| Job.resumeScheduledAt | 업무 창 이월 reason_code인 경우 jobs.available_at(재개 예정만), 실제 성공 시각 아님; 그 외 null | 대응/파생 |
| Job.urgentAt | job_targets의 주문/차수/클레임과 exceptions.urgent_at 또는 BR-014 파생 | 대응/파생 |
| Job.supplierCutoffAt | 공급처 마감 설정의 정확 저장 열은 DB 미명시(KG-06); 확인 가능한 설정 없으면 null, Job 예정 시각으로 추정 금지 | 수렴 필요 |
| JobLease.job | Job 투영 | 대응/파생 |
| JobLease.leaseId | account_leases.id | 대응/파생 |
| JobLease.attemptId | job_attempts.id | 대응/파생 |
| JobLease.leaseExpiresAt | jobs.lease_expires_at/account_leases.expires_at 동일 선점 transaction | 대응/파생 |
| JobLease.leaseToken | 서버 검증용 임대 capability, 평문 DB 저장 없음; 저장/검증 상세 KG-02 | 수렴 필요 |
| JobLease.mode | 현재 jobs.state/account_leases.external_write_uncertain로 execute/reconcile 파생 | 대응/파생 |
| JobLease.procedure | jobs.procedure_version + 서명 절차 릴리스 저장소 | 대응/파생 |
| JobLease.budget | browser_budget_windows + execution_windows | 대응/파생 |
| JobLease.runnerId | jobs.runner_id / lease_owner 기기 소속 검사 | 대응/파생 |
| JobLease.leaseGeneration | jobs.lease_generation = account_leases.generation = job_attempts.lease_generation | 대응/파생 |
| JobLease.deviceKeyGeneration | runner_devices.key_generation | 대응/파생 |
| JobLease.recoveryEpoch | DB 밖 제어 원장 복구 epoch. DB 저장 상세 아님(KG-02) | 수렴 필요 |
| JobLease.runtimeProof | worker 런타임 서명, DB 열 아님; 직렬화·키 교체 KG-02 | 수렴 필요 |
| Runner.id | runner_devices.id | 대응/파생 |
| Runner.revision | runner_devices.version (DB-STATE) | 대응/파생 |
| Runner.name | runner_devices.device_name | 대응/파생 |
| Runner.os | runner_devices.os | 대응/파생 |
| Runner.version | runner_devices.app_version | 대응/파생 |
| Runner.state | runner_devices.state | 대응/파생 |
| Runner.lastSeenAt | runner_devices.heartbeat_at | 대응/파생 |
| Runner.minimumVersion | runner_devices.min_version_seen + 현재 서버 최소 버전 registry | 대응/파생 |
| Runner.revokePending | runner_devices.revoke_requested_at 존재 + revoked_at null | 대응/파생 |
| Runner.replacementPending | runner_registrations.replacement_confirmed_by + 이전 기기 drain 상태 | 대응/파생 |
| Runner.loginStates | supplier_connections.id → execution_scopes별 실제 세션 점검의 상태/시각. 상세 저장 KG-06 | 수렴 필요 |
| Runner.aiStatus | 실행기 로컬 상태 읽기 보고; 서버 저장 상세 KG-06 | 수렴 필요 |
| Runner.affectedJobCount | 같은 판매자/해당 기기 범위 jobs.execution_location=runner AND state=에이전트대기 AND kind IN(supplier.upload, supplier.tracking) COUNT; 진행 중/주문/예외 제외 | 대응/파생 |
| Runner.availableActions | 대표 권한+runner_devices.state/revoke_requested_at+진행 쓰기로 허용 행동 파생 | 대응/파생 |
| Runner.waitingJobsByKind | 위 대기 Job만 jobs.kind별 GROUP BY COUNT, 현재 공급사 업로드·송장 내려받기 두 유형. 미래 예약·진행 중 작업 제외 | 대응/파생 |
| File.id | file_assets.id | 대응/파생 |
| File.purpose | file_assets.purpose | 대응/파생 |
| File.state | file_assets.inspection_state/deleted_at → API 검사 상태 | 대응/파생 |
| File.name | 정제 표시 파일명 저장 열 DB 미명시(KG-06); 원 파일명에 PII 포함 시 응답 제거 | 수렴 필요 |
| File.mediaType | file_assets.verified_media_type | 대응/파생 |
| File.sizeBytes | file_assets.verified_byte_size | 대응/파생 |
| File.sha256 | file_assets.content_hash | 대응/파생 |
| File.expiresAt | file_assets.delete_due_at=min(asset_order_items 대상 order_recipients.mask_due_at), 업로드 완료/폐기/임시 본 즉시 삭제 중 더 이른 시각 | 대응/파생 |
| File.errors | 검사 거절 상세 보관 열 DB 미명시(KG-06) | 수렴 필요 |
| Intake.id | intakes.id | 대응/파생 |
| Intake.revision | intakes.version (DB-STATE) | 대응/파생 |
| Intake.source | intakes.intake_method | 대응/파생 |
| Intake.state | intakes.state | 대응/파생 |
| Intake.lines | intake_lines(sale_option_id, quantity, row_number) + sales_sources/가격 저장 상세 KG-06 | 수렴 필요 |
| Intake.recipient | intake_lines.encrypted_recipient 권한 투영 | 대응/파생 |
| Intake.paymentConfirmed | intakes.payment_confirmed_at IS NOT NULL | 대응/파생 |
| Intake.paymentConfirmedAt | intakes.payment_confirmed_at | 대응/파생 |
| Intake.paymentDueAt | intakes.payment_due_at | 대응/파생 |
| Intake.duplicateSuspected | 정규화 전화 연락처+같은 상품 24h 후보 파생, 자동 병합 아님 | 대응/파생 |
| Intake.duplicateIntakeIds | 동일 판매자 내 위 후보 ID | 대응/파생 |
| Intake.fieldConfidence | intake_lines.field_confidence | 대응/파생 |
| Intake.errors | intake_lines.field_errors | 대응/파생 |
| Intake.orderItemIds | intakes.registered_order_id → order_items.order_id | 대응/파생 |
| AITask.id | ai_tasks.id | 대응/파생 |
| AITask.revision | ai_tasks.version (DB-STATE) | 대응/파생 |
| AITask.kind | ai_tasks.kind | 대응/파생 |
| AITask.kindVersion | ai_tasks.kind_version | 대응/파생 |
| AITask.state | ai_tasks.state | 대응/파생 |
| AITask.maskedInput | ai_tasks.redacted_input | 대응/파생 |
| AITask.candidates | listing/옵션 후보 registry, ai_tasks 입력 판 연결; 저장 상세 KG-07 | 수렴 필요 |
| AITask.outputSchema | ai_tasks.output_schema_version → 배포 스키마 registry | 대응/파생 |
| AITask.expiresAt | ai_tasks.expires_at(대기 생성+7일/제안도착+7일) | 대응/파생 |
| AITask.proposal | ai_tasks.validated_proposal/confidence/provider + proposal_arrived_at | 대응/파생 |
| Notification.id | notifications.id | 대응/파생 |
| Notification.eventId | notifications.event_id | 대응/파생 |
| Notification.kind | notifications.kind | 대응/파생 |
| Notification.productId | notifications.product_id | 대응/파생 |
| Notification.productName | product_id 또는 order_item_id 스냅샷 표시명 | 대응/파생 |
| Notification.targetType | notifications의 order_item_id/exception_id FK 종류 | 대응/파생 |
| Notification.targetId | notifications.order_item_id/exception_id 및 event 대상 | 대응/파생 |
| Notification.title | kind+가린 event payload로 표시 문구 파생 | 대응/파생 |
| Notification.occurredAt | notifications.created_at / state_events.occurred_at(의미 차이 KG-05) | 수렴 필요 |
| Notification.dueAt | 연결 exceptions.due_at 또는 order_items.dispatch_due_at | 대응/파생 |
| Notification.readAt | notifications.read_at | 대응/파생 |
| Notification.resolvedAt | 연결 exceptions.resolved_at(알림 읽음과 별개) | 대응/파생 |
| CommandReceipt.commandId | command_receipts.id | 대응/파생 |
| CommandReceipt.state | command_receipts.status → accepted | 대응/파생 |
| CommandReceipt.resourceId | command_receipts.response_ref 대상 | 대응/파생 |
| CommandReceipt.jobIds | 동일 command correlation의 jobs.id | 대응/파생 |
| CommandReceipt.acceptedAt | command_receipts.received_at | 대응/파생 |
| Activity.id | state_events.id 또는 job_attempt_events.id/전달·다운로드 감사 ID | 대응/파생 |
| Activity.occurredAt | state_events.occurred_at(기록 시각과 구분) | 대응/파생 |
| Activity.actorType | state_events.actor_id + 서버 인증 actor 분류 | 대응/파생 |
| Activity.actorId | state_events.actor_id | 대응/파생 |
| Activity.targetType | state_events.domain | 대응/파생 |
| Activity.targetId | state_events domain에 맞는 FK | 대응/파생 |
| Activity.operationId | command_receipts.operation_kind + correlation_id로 파생 | 대응/파생 |
| Activity.method | jobs.method / delivery_attempts.channel / 명령 출처 | 대응/파생 |
| Activity.result | state_events.to_state/reason_code 또는 job_attempt_events.result_code | 대응/파생 |
| Activity.verificationAt | job_targets.observed_at/fulfillment_runs.dispatched_confirmed_at | 대응/파생 |
| Activity.evidenceFileIds | job_attempt_events.masked_evidence_asset_id | 대응/파생 |
| Activity.traceId | state_events.correlation_id | 대응/파생 |
| PortalBatch.batchId | portal_grants.batch_id → purchase_orders.id | 대응/파생 |
| PortalBatch.revision | purchase_orders.version | 대응/파생 |
| PortalBatch.supplierName | portal_grants.supplier_id → suppliers.name | 대응/파생 |
| PortalBatch.sellerName | 인증된 seller_id → sellers.name | 대응/파생 |
| PortalBatch.scheduledAt | purchase_orders.scheduled_at | 대응/파생 |
| PortalBatch.confirmationDueAt | purchase_orders.confirmation_due_at | 대응/파생 |
| PortalBatch.state | purchase_orders.state | 대응/파생 |
| PortalBatch.readOnly | portal_grants.locked_at 또는 purchase_orders.locked_at | 대응/파생 |
| PortalBatch.expiresAt | portal_grants.expires_at | 대응/파생 |
| PortalBatch.lines | grant 소속 po_lines→fulfillment_runs/order_items→PortalLine | 대응/파생 |
| PortalLine.orderItemId | po_lines.order_item_id | 대응/파생 |
| PortalLine.revision | fulfillment_runs.version 기반 CAS. 합성 방식 KG-06 | 수렴 필요 |
| PortalLine.productName | po_lines.product_snapshot | 대응/파생 |
| PortalLine.optionName | po_lines.option_snapshot | 대응/파생 |
| PortalLine.quantity | po_lines.quantity | 대응/파생 |
| PortalLine.recipient | 권한 grant 확인 뒤 order_recipients 투영 | 대응/파생 |
| PortalLine.deliveryMemo | order_recipients.encrypted_memo 복호화/가림 | 대응/파생 |
| PortalLine.dueAt | order_items.dispatch_due_at | 대응/파생 |
| PortalLine.fulfillmentState | fulfillment_runs.state | 대응/파생 |
| PortalLine.writeLocked | fulfillment_runs.portal_locked_at / 송장반영중 이후 상태 | 대응/파생 |
| PortalLine.tracking | current_shipment_id → shipments | 대응/파생 |
| PortalReturn.claimId | portal_grants.claim_id | 대응/파생 |
| PortalReturn.orderItemId | portal_grants.order_item_id | 대응/파생 |
| PortalReturn.revision | claims.version | 대응/파생 |
| PortalReturn.productName | order_items.name_snapshot | 대응/파생 |
| PortalReturn.optionName | order_items.option_snapshot | 대응/파생 |
| PortalReturn.quantity | order_items.quantity | 대응/파생 |
| PortalReturn.reason | claims 사유 저장 상세 KG-06 | 수렴 필요 |
| PortalReturn.collectionTracking | 회수 송장 저장 상세 KG-06 | 수렴 필요 |
| PortalReturn.returnState | claims.return_state | 대응/파생 |
| PortalReturn.inspection | supplier_replies.result | 대응/파생 |
| PortalReturn.photoFileIds | supplier_replies.photo_asset_id | 대응/파생 |
| PortalReturn.expiresAt | portal_grants.expires_at=claims.closed_at+7일; 종결 전 null | 대응/파생 |
| PortalAccess.grantId | portal_grants.id | 대응/파생 |
| PortalAccess.sellerName | sellers.name(인증 뒤) | 대응/파생 |
| PortalAccess.supplierName | suppliers.name(인증 뒤) | 대응/파생 |
| PortalAccess.kind | portal_grants.purpose(order/return) 표시 변환 | 대응/파생 |
| PortalAccess.batchId | portal_grants.batch_id | 대응/파생 |
| PortalAccess.claimId | portal_grants.claim_id | 대응/파생 |
| PortalAccess.orderItemId | portal_grants.order_item_id | 대응/파생 |
| PortalAccess.expiresAt | portal_grants.expires_at | 대응/파생 |
| PortalAccess.readOnly | portal_grants.locked_at + 대상 상태 | 대응/파생 |
| PortalAccess.csrfToken | scope-bound 세션 보안 값. DB 열 미복제 | 대응/파생 |
| RunnerBudget.accountId | execution_scopes.id(판매처/공급사 계정 XOR) | 대응/파생 |
| RunnerBudget.windowStart | browser_budget_windows.window_started_at | 대응/파생 |
| RunnerBudget.windowEnd | browser_budget_windows.window_ends_at | 대응/파생 |
| RunnerBudget.remainingMinute | 해당 계정 최소 허용 분당 한도 - minute_count | 대응/파생 |
| RunnerBudget.remainingHour | 시간 한도 - hour_count | 대응/파생 |
| RunnerBudget.remainingWindow | 600 또는 낮춘 한도 - page_count | 대응/파생 |
| RunnerBudget.blockedUntil | browser_budget_windows.blocked_until | 대응/파생 |
| RunnerBudget.retryAt | jobs.available_at 및 차단 간격 파생 | 대응/파생 |
| Preparation.readyProductCount | DB-INVARIANT-10: 활성 판매 상품 중 활성 옵션 모두 구성 SKU/동일 공급처/유효 스케줄이 있는 상품 COUNT | 대응/파생 |
| Preparation.activeProductCount | 중지/삭제 제외, 직접/SNS 포함 상품 COUNT | 대응/파생 |
| Preparation.asOf | DB 조회 스냅샷 시각 | 대응/파생 |
| ScheduleSettings.revision | product_schedules.revision 및 execution_windows 설정 판의 합성; 전역 기본값 별도 저장 KG-06 | 수렴 필요 |
| ScheduleSettings.defaultTimes | schedule_slots.local_time 기본값 표시, 전역 저장 구조 KG-06 | 수렴 필요 |
| ScheduleSettings.timezone | sellers.timezone=Asia/Seoul | 대응/파생 |
| ScheduleSettings.collectLeadMinutes | BR-006 상수 45, schedule_occurrences.collect_at=scheduled_at−45분 | 대응/파생 |
| ScheduleSettings.optionalCollectionEnabled | connection_operations.config_version의 수집 설정; 상세 KG-06 | 수렴 필요 |
| ScheduleSettings.optionalCollectionMinutes | SCR-04의 15분 하한+연결 설정; 상세 KG-06 | 수렴 필요 |
| ScheduleSettings.autoOrderAck | connection_operations.auto_ack_enabled | 대응/파생 |
| ScheduleSettings.browserWindow | execution_scopes→execution_windows(start_local, end_local, ends_next_day, timezone) | 대응/파생 |
| Import.id | 검증/반영 접수 command_receipts.id 표현; 전용 import 집계/동일 파일 중복 저장 KG-06 | 수렴 필요 |
| Import.revision | 검증 스냅샷 CAS 판; 저장 KG-06 | 수렴 필요 |
| Import.kind | file_assets.purpose와 검증 종류 | 대응/파생 |
| Import.fileId | file_assets.id | 대응/파생 |
| Import.state | 검증 Job/command_receipts.status에서 파생 | 대응/파생 |
| Import.validRowCount | intake_lines.field_errors 빈 행 또는 상품/송장 검증 통과 행 COUNT | 대응/파생 |
| Import.invalidRowCount | 오류 행 COUNT | 대응/파생 |
| Import.ignoredColumns | 해석기 결과. 저장 상세 KG-06 | 수렴 필요 |
| Import.rows | intake_lines.row_number/field_errors/field_confidence 및 상품·송장 검증 행 모델 KG-06 | 수렴 필요 |
| ImportRow.rowId | intake_lines.id 또는 상품·송장 검증 행 ID(저장 KG-06) | 수렴 필요 |
| ImportRow.rowNumber | intake_lines.row_number/업로드의 원 행 번호 | 대응/파생 |
| ImportRow.revision | 행 수정 CAS 판 저장 KG-06 | 수렴 필요 |
| ImportRow.state | 검증 오류/이미 반영한 원 키로 파생 | 대응/파생 |
| ImportRow.intakeId | intake_lines.intake_id(주문 행만) | 대응/파생 |
| ImportRow.errors | intake_lines.field_errors 또는 동일 형식 검증 오류 | 대응/파생 |
| ImportRow.values | intake_lines와 암호화 수취인 입력; 상품·송장오류행값저장 KG-06 | 수렴 필요 |
| SupplierPlatformConnection.id | supplier_connections.id | 대응/파생 |
| SupplierPlatformConnection.revision | supplier_connections.version(DB-STATE) | 대응/파생 |
| SupplierPlatformConnection.supplierId | supplier_connections.supplier_id | 대응/파생 |
| SupplierPlatformConnection.platformName | supplier_connections.platform_name | 대응/파생 |
| SupplierPlatformConnection.externalAccountId | supplier_connections.external_account_id | 대응/파생 |
| SupplierPlatformConnection.method | execution_scopes의 공급사 작업 방식(설정 저장 상세 KG-06) | 수렴 필요 |
| SupplierPlatformConnection.loginState | 해당 scope 실제 session_check 결과; 저장 상세 KG-06 | 수렴 필요 |
| SupplierPlatformConnection.externalUrl | 플랫폼 허용 origin registry로 생성; 임의 사용자 URL 금지 | 대응/파생 |
| SupplierPlatformConnection.lastTrackingJobId | supplier_connection_id 같은 jobs.kind=supplier.tracking 최신 실제 Job.id | 대응/파생 |
| SupplierPlatformConnection.lastTrackingState | 그 Job.state(건너뜀도 그대로) | 대응/파생 |
| SupplierPlatformConnection.lastTrackingScheduledAt | 그 Job.scheduledAt, 결과 시각 아님 | 대응/파생 |
| SupplierPlatformConnection.lastTrackingSuccessAt | 실제 성공 supplier.tracking jobs.finished_at MAX, 없으면 null | 대응/파생 |
| SupplierPlatformConnection.nextTrackingScheduledAt | 그 계정의 등록된 미래 supplier.tracking jobs.scheduled_at MIN, 없으면 null | 대응/파생 |
| SupplierPlatformConnection.skipReason | 해당 Job state_events.reason_code 표시 문구 | 대응/파생 |
| SupplierPlatformConnection.nextUploadScheduledAt | 현재 계정의 미래 supplier.upload jobs.scheduled_at MIN, 없으면 null. 실행 성공과 구분 | 대응/파생 |

## 10. Figma 승인 근거·상태/슬롯 대조

공식 Figma 커넥터 세션 `9e0742d6-9ad7-4282-b852-9e299fd539d5`. 파일 QOAkekHUgPFNWlHx5S6K8O의 22 확정 페이지(1:11) 구조·아래 대표 화면의 design context/렌더·prototype interaction을 읽었다. 화면 전체의 시각/접근성 검수·서버 실행 검증은 아니다. 흐름 01 큰 화면 sparse 응답은 하위 212:9416을 다시 읽었다. 시안 숫자·연락처·상품 가격은 예시로만 썼다.

| 흐름·관찰 | 노드 | 확인 슬롯/상태 → API·DB |
| --- | --- | --- |
| 01 · 2026-12-13 08:02Z까지 | 212:9333 → 212:9416 | 상품·옵션/SKU/공급처/발주 시각·빠진 값·묶어 보기 → listProducts/listListings/savePreparationRows; sale_options/option_components/suppliers/product_schedules |
| 02 · 같은 시각 | 228:6580, 228:6904 | 열린 차수/상품별 수량/제외 사유/이대로 보내기/모두 확인 → dispatchBatches/getBatch/submitPortalReply; purchase_orders/po_lines/po_exclusions/supplier_replies |
| 03 · 같은 시각 | 269:5074 | 취소완료·응답기한·출고 중지/이미출고 → getClaim/recordClaimSupplierFact; claims/supplier_replies/shipments |
| 04 · 같은 시각 | 296:11978 | 송장 중복 대상/원인 재검증 실패/수정 결과 → getException/revalidateException/recordTracking; exceptions/tracking_reservations/job_targets |
| 05 · 같은 시각 | 324:15127 | 반품 할 일/진행/종료, 도착·검수 정상/이상/사진 → listClaims/recordClaimSupplierFact/uploadFile/syncClaim; claims/supplier_replies/file_assets |
| 06 승인 공유 뒤 · 2026-12-13 08:42Z | 350:7976 → 350:8430,350:8681,350:12297,350:8798 | 상품 더하기/선택 옵션·판매 경로 가격/대화 수량·받는 사람/48시간·결제 2버튼/행별 연락처 오류/주소 없는 초안/중복 폐기·따로 등록 → createIntake/confirmIntake/confirmIntakePayment/correctImportRow/commitImport/discardIntake; intakes/intake_lines/orders/order_items |

흐름 06 확정 전달 출처는 개발 총괄 R17 [확정 목차351:10039](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=351-10039)와 [흐름 06 350:7976](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=350-7976), `/Users/hellground/dev/sellerOrder/03_outputs/T236-60/개발-인계.md` 및 `T236-61/개발-인계.md`다. 링크 전달 대기였던 KnownGap은 해소했다. 여러 상품은 lines[]로, 주문서 제출/붙여넣기는 확인필요, 직접/엑셀은 입력자 확인, 미결제는 결제대기, 행 오류는 수정 후 재검사·실패 행 미등록, 중복은 의심 표시 후 대표 판단으로 대조했다. 받는 사람 우편번호는 화면 필수가 아니므로 등록 DTO에서 선택 값이며 수취인 이름/연락처/주소 필수다.

보충 시안의 최종 출처는 `/Users/hellground/dev/sellerOrder/03_outputs/T236-63/개발-인계.md` r4다. 22 확정 흐름 01~06과 보충 10장이 1단계이며, 브라우저 판매처 업무 시간(358:2)은 2단계 참고로 제외했다. 공식 커넥터로 358:1831(공급사 송장 확인 건너뜀), 358:1968(업무 시작까지 미룸), 358:372(꺼짐), 358:492(업데이트 필요)의 렌더와 필드를 재조회했다(2026-12-13 08:56Z 이후). Runner.waitingJobsByKind/affectedJobCount는 해당 기기의 대기 Job을 업로드/송장 내려받기별로 세며 주문·예외·이미 진행 중인 작업·미래 예약은 제외한다. availableActions는 꺼짐/업데이트필요에서도 대표의 연결 끊기·새 기기 연결을 표현한다. SupplierPlatformConnection의 실제 송장 Job.state/scheduledAt/lastSuccess/nextScheduled를 분리하고 Job.decisionReason/getManualAction으로 다음 업무 시작과 긴급 기준 비교를 설명한다. 예정 재개를 실제 성공이나 송장 건수로 추정하지 않는다. 기존 보충 세 곳의 수정 중 공백은 r4 대조로 해소했다. 시안 예시 숫자는 규범 기본값이 아니다.

## 11. Known Gaps·구현 인계

| ID | 남은 사실/미정 | 영향 화면/operation | 담당 | 수렴 전 조건 |
| --- | --- | --- | --- | --- |
| KG-01 <a id="kg-01"></a> | 포털 OTP·휴대폰 확인 업체/비용·실제 본인 확인 강도·코드 시도/세션 TTL·오프라인 임시 입력 정리 | SCR-07; requestPortalChallenge/verifyPortalChallenge/포털 파일·회신 | 인프라·API | 링크·등록 번호·grant 범위는 확정. OTP 5분/5회 등은 제안으로만 유지. 업체/P3 권한·만료·offline 음성 시험. |
| KG-02 <a id="kg-02"></a> | 런타임 봉투 직렬화/알고리즘/키 교체·신뢰 키, nonce/1회 secret 응답 재생, lease/확인 timeout·deadline 없는 읽기 상한, DB 밖 제어 원장 장애 원자성/epoch | SCR-03/09/11; pairRunner/issueRunnerToken/claimJob/startJobWrite/renewJobLease/submitJobResult/revokeRunner | 개발 총괄·API·인프라·DB·DevOps | INFRA-draft-3와 R21 방향 일치, 수치 5분/30초/120초·절차 Ed25519는 기술 제안. 유효 임대·세대 검사/확인 drain·옛 결과 거절을 P3 실행 검증. |
| KG-03 <a id="kg-03"></a> | 토스 실호출 0: 가격/할인 단가·합계, 날짜 필터, 즉시 취소·교환 연계·option ID·단건 검증 시차/실제 한도 | SCR-01/03/05/06/08/13; 토스 관련 operation | 개발 총괄·커넥터 | P-00~17 결과로 verified 승격. 미확인 금액 null/원 교환 연계 없으면 중복 의심·자동 병합 금지. 외부 판매자 통합솔루션 계약 별도. |
| KG-04 <a id="kg-04"></a> | 카카오 PC 콜백 실기, 방 이름 미제공, 공급사 플랫폼 API/절차·발송 업체 결과 조회/멱등 기능 | SCR-04/06/08; prepareBatchShare/receiveKakaoShareCallback/retryBatchDelivery | 개발 총괄·인프라·디자인 | 공식 헤더/3초 응답만 문서 확인. 공급사 플랫폼은 대상별 검증 전 conditional. 방 표시는 비교 ID/대표 표시로 기획·디자인 문구 수렴. |
| KG-05 <a id="kg-05"></a> | PC 알림 30일 보관은 기술 제안, 정확 cursor 순서/재생 TTL/다중 채널 수신 확인·연결 p95 목표 미실측 | SCR-01/09/11; listNotifications/streamNotifications/registerDesktopSubscription | API·DB·인프라 | 저장 ID+SSE 복구·PC Web Push·Mac 경계 일치. TTL 만료 뒤 전체 조회, 원 업무 기록과 분리. P3 유실/중복/권한 거부 시험. |
| KG-06 <a id="kg-06"></a> | 일부 DTO 저장 상세: 합성 ETag·전역 기본 설정·공급사 contact_ref·클레임 사유/회수 송장/환불 snapshot·관문/수동 표현·가입 대기 세션·동의 판/시각 및 연결 해제 접수 저장(C-04)·AI 상태 읽기·검증 import 집계/행 수정·공개 form 저장·파일 정제 표시명/거절 상세·공유 시도 만료/서식 | §9의 수렴 필드 및 §3의 가입·연결 해제 | API·DB·풀스택 | 실제 있는 열만 명시했다. 필요한 조회/원자성·목적별 저장 구조를 DB author와 수렴. 가상의 컬럼명을 확정하지 않음. 검사 상태/형식/바이트는 DB draft.2에서 해소. 업로드 상한은 기술 제안. |
| KG-07 <a id="kg-07"></a> | AI 원자 인수 저장, 로컬 IPC·설정 화면 열기·미확인 CLI 제약 | SCR-05/10/11/12; claimAITask/submitAIResult | API·DB·개발 총괄 | TECH_REVIEW X-4에서 claimAITask 원자 인수를 채택했다. 인수 기기·시도·세대·만료 저장 형태는 C-03 DB 보강 대상이다. 제출 UUID 멱등은 인수와 구분한다. |
| KG-08 <a id="kg-08"></a> | 폐기/미확인 초안 PII 정확 삭제 기한·주문 전체 보존 기간·공개 주문서 기본 만료 | SCR-10; discardIntake/createOrderForm | 서비스 기획 총괄·DB | R25에 기획 미정. 폐기+30일/확인 전 7일 자동 폐기 등 제안값을 규범 기본값으로 적용하지 않음. 48시간 미결제 폐기와 PII 파기는 구분. |
| KG-09 <a id="kg-09"></a> | 공급가 비우기 이력 | SCR-13; updateSupplyCost | API·DB·개발 총괄 | 공급가 null clear는 무공급가 구간 저장 표현이 정해질 때까지 409 POLICY_UNRESOLVED다. 업무 시간 시작=끝은 C-01에서 422로 확정해 이 항목에서 해소했다. |

이전 r6의 DEC-034/BR-017 3판·TRN-CAN-06·기기 생애·DR-014·준비 수·회수 링크 공백은 지정 r7 커밋으로 해소됐다. 다중 주문 파일 보존의 INFRA KG-04도 4a34b82→0e01ff7 및 INFRA-draft-3에서 해소돼 다시 미정으로 남기지 않았다. 단일 공급처 세트/꺼짐→업데이트필요 TRN-DEV-11도 0e01ff7에서 반영했다. 실행 검증이 필요한 사항과 미정 정책을 구분한다.

P3/P4 인계 시험: 다른 seller/grant/기기 접근 거부, 동일 키/다른 입력 409·CAS 412, 홈/상세/스케줄 동시 차수 1회, 창 끝 직전·직후/자정 넘는 600창, 쓰기 전 취소·응답 유실·임대 만료·옛 세대 결과 거부, 재조회 전 재쓰기 0, 송장 같은 번호 다른 택배사/다른 판매자 분리, 교환 늦게 도착 중복, 포털 부분 잠금/회수 PII 없음·종결+7일, 행 수정/성공 행 재전송/초안 결제 분리, PC cursor 누락/중복·가림 파일 전체 삭제/원장 복구 재적용. 이 시험은 이번 문서 검증 결과가 아니다.

## 12. operation·필드·전이 원본 대조

각 operation의 인증은 §3과 아래 actor, 필드/required는 요청·응답 schema로 연결한다. YAML은 모든 operation에 x-fr-ids/x-screen-ids와 상태 변경의 멱등·허용 전이·guard·오류를 함께 담았다. 공통 오류(400/401/403/404/429/503, 변경 409/410/412/422/428)는 공통 규칙, 개별 오류는 x-error-codes다. 아래 표는 같은 정의로 작성해 이름/형식/코드를 이중 편집하지 않았다.

| operationId | method/path | actor | 요청 schema | 성공 응답 |
| --- | --- | --- | --- | --- |
| startKakaoLogin | GET /auth/kakao/start | public | 없음 | 302:본문 없음 |
| completeKakaoLogin | GET /auth/kakao/callback | public | query + 로그인 거래 쿠키 | 303:본문 없음 |
| logoutSeller | POST /auth/logout | owner | 없음 | 204:본문 없음 |
| submitSignupConsents | POST /auth/signup/consents | signup | SignupConsentSubmission | 204:본문 없음 |
| requestAccountClosure | POST /auth/account/closure | owner | AccountClosureRequest | 202:AccountClosureReceipt |
| receiveKakaoUnlinkCallback | POST /webhooks/kakao/unlink | callback | KakaoUnlinkNotice | 200:본문 없음 |
| getSession | GET /session | owner | 없음 | 200:Session |
| getCommand | GET /commands/{commandId} | owner | 없음 | 200:Command |
| getDashboard | GET /dashboard | owner | 없음 | 200:Dashboard |
| listProducts | GET /products | owner | 없음 | 200:ProductPage |
| createProduct | POST /products | owner | object | 201:Product |
| getProduct | GET /products/{productId} | owner | 없음 | 200:Product |
| listProductOptions | GET /products/{productId}/options | owner | 없음 | 200:OptionPage |
| createSalesOption | POST /products/{productId}/options | owner | object | 201:SalesOption |
| getSalesOption | GET /sales-options/{salesOptionId} | owner | 없음 | 200:SalesOption |
| updateSupplyCost | PUT /sales-options/{salesOptionId}/supply-cost | owner | object | 200:SalesOption |
| updateProductFulfillment | PUT /products/{productId}/fulfillment | owner | FulfillmentSettings | 200:Product |
| updateOptionFulfillment | PUT /sales-options/{salesOptionId}/fulfillment | owner | FulfillmentSettings | 200:SalesOption |
| listListings | GET /listings | owner | 없음 | 200:ListingPage |
| createListing | POST /listings | owner | object | 201:Listing |
| updateMapping | PUT /listings/{listingId}/mapping | owner | object | 200:Listing |
| savePreparationRows | POST /mappings/bulk | owner | object | 200:RowReceipt |
| rejectMappingSuggestion | POST /listings/{listingId}/mapping-suggestion/reject | owner | object | 200:Listing |
| unlinkMapping | DELETE /listings/{listingId}/mapping | owner | 없음 | 200:Listing |
| listConnections | GET /connections | owner | 없음 | 200:ConnectionPage |
| getConnectionCapabilities | GET /connections/capabilities | owner | 없음 | 200:ConnectionCapabilities |
| createConnection | POST /connections | owner | object | 202:CommandReceipt |
| getConnection | GET /connections/{connectionId} | owner | 없음 | 200:Connection |
| testConnection | POST /connections/{connectionId}/test | owner | object | 202:CommandReceipt |
| updateConnectionMethods | PUT /connections/{connectionId}/methods | owner | object | 200:Connection |
| disconnectConnection | POST /connections/{connectionId}/disconnect | owner | 없음 | 202:CommandReceipt |
| collectConnection | POST /connections/{connectionId}/collect | owner | 없음 | 202:CommandReceipt |
| refreshProductList | POST /connections/{connectionId}/products/refresh | owner | 없음 | 202:CommandReceipt |
| getScheduleSettings | GET /schedule-settings | owner | 없음 | 200:ScheduleSettings |
| updateScheduleSettings | PUT /schedule-settings | owner | ScheduleSettings | 200:ScheduleSettingsResult |
| listSuppliers | GET /suppliers | owner | 없음 | 200:SupplierPage |
| createSupplier | POST /suppliers | owner | object | 201:Supplier |
| updateSupplier | PUT /suppliers/{supplierId} | owner | object | 200:Supplier |
| listOrders | GET /orders | owner | 없음 | 200:OrderPage |
| getOrder | GET /orders/{orderItemId} | owner | 없음 | 200:OrderItem |
| recordTracking | PUT /orders/{orderItemId}/tracking | owner | object | 200:OrderItem |
| requestShipmentSync | POST /orders/{orderItemId}/shipment-sync | owner | object | 202:CommandReceipt |
| recordSupplierFact | POST /orders/{orderItemId}/supplier-facts | owner | SupplierFact | 200:OrderItem |
| replaceSupplier | POST /orders/{orderItemId}/supplier-replacement | owner | object | 200:OrderItem |
| decidePreflightFailure | POST /orders/{orderItemId}/preflight-decision | owner | object | 202:CommandReceipt |
| listBatches | GET /batches | owner | 없음 | 200:BatchPage |
| prepareBatches | POST /batches/prepare | owner | object | 202:CommandReceipt |
| getBatch | GET /batches/{batchId} | owner | 없음 | 200:Batch |
| getBatchPreview | GET /batches/{batchId}/preview | owner | 없음 | 200:File |
| dispatchBatch | POST /batches/{batchId}/dispatch | owner | 없음 | 202:CommandReceipt |
| dispatchBatches | POST /batches/dispatch | owner | object | 202:CommandReceipt |
| cancelBatch | POST /batches/{batchId}/cancel | owner | object | 200:Batch |
| retryBatchDelivery | POST /batches/{batchId}/retry | owner | object | 202:CommandReceipt |
| prepareBatchShare | POST /batches/{batchId}/share | owner | 없음 | 201:ShareAttempt |
| markBatchDelivered | POST /batches/{batchId}/delivered | owner | object | 200:Batch |
| confirmKakaoRoom | POST /batches/{batchId}/room-confirmation | owner | object | 200:Batch |
| listClaims | GET /claims | owner | 없음 | 200:ClaimPage |
| getClaim | GET /claims/{claimId} | owner | 없음 | 200:Claim |
| syncClaim | POST /claims/{claimId}/sync | owner | 없음 | 202:CommandReceipt |
| recordClaimSupplierFact | POST /claims/{claimId}/supplier-facts | owner | SupplierFact | 200:Claim |
| prepareClaimMessage | POST /claims/{claimId}/message-share | owner | object | 201:ShareAttempt |
| markClaimMessageSent | POST /claims/{claimId}/message-sent | owner | object | 200:Claim |
| recordReturnHandling | POST /claims/{claimId}/return-handling | owner | object | 200:Claim |
| createReturnPortalLink | POST /claims/{claimId}/portal-link | owner | 없음 | 201:ShareAttempt |
| listExceptions | GET /exceptions | owner | 없음 | 200:ExceptionPage |
| getException | GET /exceptions/{exceptionId} | owner | 없음 | 200:Exception |
| beginException | POST /exceptions/{exceptionId}/begin | owner | 없음 | 200:Exception |
| deferException | POST /exceptions/{exceptionId}/defer | owner | object | 200:Exception |
| revalidateException | POST /exceptions/{exceptionId}/revalidate | owner | 없음 | 202:CommandReceipt |
| listActivities | GET /activities | owner | 없음 | 200:ActivityPage |
| getActivity | GET /activities/{activityId} | owner | 없음 | 200:Activity |
| listNotifications | GET /notifications | owner | 없음 | 200:NotificationPage |
| streamNotifications | GET /notifications/stream | owner | 없음 | 200:string |
| markNotificationRead | POST /notifications/{notificationId}/read | owner | 없음 | 200:Notification |
| registerDesktopSubscription | POST /desktop-subscriptions | owner | object | 201:object |
| removeDesktopSubscription | DELETE /desktop-subscriptions/{subscriptionId} | owner | 없음 | 204:본문 없음 |
| uploadFile | POST /files | owner | object | 201:File |
| uploadPortalFile | POST /portal/files | portal | object | 201:File |
| uploadRunnerEvidence | POST /runner/files | runner | object | 201:File |
| getFile | GET /files/{fileId} | owner | 없음 | 200:File |
| getFileContent | GET /files/{fileId}/content | owner | 없음 | 200:string |
| getPortalFile | GET /portal/files/{fileId} | portal | 없음 | 200:File |
| getPortalFileContent | GET /portal/files/{fileId}/content | portal | 없음 | 200:string |
| getRunnerFile | GET /runner/files/{fileId} | runner | 없음 | 200:File |
| getRunnerFileContent | GET /runner/files/{fileId}/content | runner | 없음 | 200:string |
| createImport | POST /imports | owner | object | 201:Import |
| getImport | GET /imports/{importId} | owner | 없음 | 200:Import |
| commitImport | POST /imports/{importId}/commit | owner | object | 200:RowReceipt |
| getImportTemplate | GET /imports/templates/{templateKind} | owner | 없음 | 200:string |
| listIntakes | GET /intakes | owner | 없음 | 200:IntakePage |
| createIntake | POST /intakes | owner | object | 201:Intake |
| getIntake | GET /intakes/{intakeId} | owner | 없음 | 200:Intake |
| updateIntake | PUT /intakes/{intakeId} | owner | object | 200:Intake |
| confirmIntake | POST /intakes/{intakeId}/confirm | owner | IntakeConfirmed | 200:Intake |
| confirmIntakePayment | POST /intakes/{intakeId}/payment-confirmation | owner | object | 200:Intake |
| discardIntake | POST /intakes/{intakeId}/discard | owner | object | 200:Intake |
| createOrderForm | POST /order-forms | owner | object | 201:OrderForm |
| getPublicOrderForm | GET /public/order-form | publicform | 없음 | 200:PublicForm |
| submitPublicOrderForm | POST /public/order-form/submissions | publicform | object | 201:PublicSubmission |
| listJobs | GET /jobs | owner | 없음 | 200:JobPage |
| getJob | GET /jobs/{jobId} | owner | 없음 | 200:Job |
| reconcileJob | POST /jobs/{jobId}/reconcile | owner | 없음 | 202:CommandReceipt |
| createPairingCode | POST /runner-pairings | owner | object | 201:PairingCode |
| pairRunner | POST /runner/registrations | public | object | 201:RunnerCredential |
| createRunnerChallenge | POST /runner/auth/challenges | public | object | 201:object |
| issueRunnerToken | POST /runner/auth/tokens | public | object | 201:RunnerCredential |
| listRunners | GET /runners | owner | 없음 | 200:RunnerPage |
| revokeRunner | POST /runners/{runnerId}/revoke | owner | 없음 | 202:CommandReceipt |
| heartbeatRunner | POST /runner/heartbeat | runner | object | 200:Runner |
| openRunnerHintChannel | GET /runner/channel | runner | 없음 | 101:본문 없음 |
| getRunnerBudgets | GET /runner/budgets | runner | 없음 | 200:object |
| claimJob | POST /runner/jobs/claim | runner | object | 200:JobLease; 204:본문 없음 |
| renewJobLease | POST /runner/jobs/{jobId}/lease | runner | LeaseContext | 200:JobLease |
| reportJobProgress | POST /runner/jobs/{jobId}/progress | runner | JobProgress | 200:Job |
| startJobWrite | POST /runner/jobs/{jobId}/write-start | runner | object | 200:WritePermit |
| submitJobResult | POST /runner/jobs/{jobId}/result | runner | JobResultSubmission | 202:CommandReceipt |
| requestHumanCheck | POST /runner/jobs/{jobId}/human-check | runner | object | 201:HumanCheck |
| listHumanChecks | GET /human-checks | owner | 없음 | 200:HumanCheckPage |
| getHumanCheck | GET /human-checks/{humanCheckId} | owner | 없음 | 200:HumanCheck |
| focusHumanCheck | POST /human-checks/{humanCheckId}/focus | owner | 없음 | 202:CommandReceipt |
| resolveHumanCheck | POST /human-checks/{humanCheckId}/resolve | owner | object | 202:CommandReceipt |
| listRunnerCommands | GET /runner/commands | runner | 없음 | 200:RunnerCommandPage |
| completeRunnerCommand | POST /runner/commands/{runnerCommandId}/result | runner | object | 200:RunnerCommand |
| getAIStatus | GET /ai/status | owner | 없음 | 200:AIStatus |
| listAIProposals | GET /ai/proposals | owner | 없음 | 200:AITaskPage |
| acceptAIProposal | POST /ai/proposals/{taskId}/accept | owner | object | 200:AITask |
| rejectAIProposal | POST /ai/proposals/{taskId}/reject | owner | 없음 | 200:AITask |
| listAITasks | GET /ai-tasks | runner | 없음 | 200:AITaskPage |
| claimAITask | POST /ai-tasks/{taskId}/claim | runner | object | 200:AILease |
| submitAIResult | POST /ai-tasks/{taskId}/result | runner | AIResult | 200:AITask |
| reportAIFailure | POST /ai-tasks/{taskId}/failure | runner | object | 200:AITask |
| requestPortalChallenge | POST /portal/access/challenges | public | object | 201:object |
| verifyPortalChallenge | POST /portal/access/verify | public | object | 200:PortalAccess |
| requestPortalRenewal | POST /portal/access/renewal-requests | public | object | 202:object |
| getPortalBatch | GET /portal/batch | portal | 없음 | 200:PortalBatch |
| submitPortalReply | POST /portal/batch/replies | portal | object | 200:RowReceipt |
| getPortalReturn | GET /portal/return | portal | 없음 | 200:PortalReturn |
| submitPortalReturnReply | POST /portal/return/replies | portal | object | 200:RowReceipt |
| listDeliveryCompanies | GET /delivery-companies | owner | 없음 | 200:object |
| receiveKakaoShareCallback | POST /webhooks/kakao/share | callback | object | 204:본문 없음 |
| correctImportRow | PUT /imports/{importId}/rows/{rowId} | owner | ImportRowValues | 200:ImportRow |
| createPortalTrackingImport | POST /portal/imports | portal | object | 201:Import |
| getPortalTrackingImport | GET /portal/imports/{importId} | portal | 없음 | 200:Import |
| correctPortalTrackingRow | PUT /portal/imports/{importId}/rows/{rowId} | portal | object | 200:ImportRow |
| commitPortalTrackingImport | POST /portal/imports/{importId}/commit | portal | object | 200:RowReceipt |
| getManualAction | GET /jobs/{jobId}/manual-action | owner | 없음 | 200:ManualAction |
| getSupplierPlatformConnection | GET /suppliers/{supplierId}/platform-connection | owner | 없음 | 200:SupplierPlatformConnection |
| configureSupplierPlatform | PUT /suppliers/{supplierId}/platform-connection | owner | object | 200:SupplierPlatformConnection |
| openSupplierPlatformLogin | POST /suppliers/{supplierId}/platform-login-window | owner | 없음 | 202:CommandReceipt |

### 상태 변경 operation별 허용 전이·guard

모든 행에 Idempotency-Key가 필요하고 쿠키 쓰기는 CSRF가 함께 필요하다. If-Match 또는 줄 버전 여부는 아래 표시다. 전이 없는 기술 자원도 의미를 명시했다. 결과 제출이 업무 상태를 직접 지정하는 API는 없다.

| operationId | 버전/임대 | 전이(현재→다음)·근거 | 허용 조건/충돌 |
| --- | --- | --- | --- |
| createProduct | 행/입력 판 또는 기술 멱등 | 판매자 상품 원장만 생성한다. 판매처에 상품을 등록하지 않는다. | 판매자 상품 원장만 생성한다. 판매처에 상품을 등록하지 않는다. |
| createSalesOption | If-Match | 양수 구성 수량, 같은 판매자 SKU. 세트를 여러 공급처로 나누는 동작은 미정이며 CAPABILITY_UNAVAILABLE. | 양수 구성 수량, 같은 판매자 SKU. 세트를 여러 공급처로 나누는 동작은 미정이며 CAPABILITY_UNAVAILABLE. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| completeKakaoLogin | 일회용 state | 로그인 거래 소비 | 검증한 ID 토큰 및 가입 상태에 따라 대표 또는 가입 대기 세션 발급. |
| logoutSeller | Idempotency-Key | 현재 세션 종료 | 대표·같은 출처 Origin·CSRF 검사. |
| submitSignupConsents | Idempotency-Key | 가입 대기 → 가입 완료 | 필수 두 항목·현재 문서 판을 검증하고 동의 판/시각 저장. |
| requestAccountClosure | Idempotency-Key | 탈퇴 접수 및 BEH-DEVICE 회수 | 판매자 접근과 새 선점을 차단하고 worker 카카오 연결 해제 및 BR-009 적용. |
| receiveKakaoUnlinkCallback | 현재 연결의 회수 처리 상태 | 카카오 연결 해제 접수 및 BEH-DEVICE 회수 | 카카오 어드민 키·앱·회원 대조. 앱에 알려진 대상만 회수하고 중복 반영 방지. |
| updateSupplyCost | If-Match | TRN-PRD-11 판매옵션상세→판매옵션상세 | 0 이상 원 정수. 최초는 과거 전체, 변경은 서버 기록 시각 뒤 결제부터 적용한다. 과거 이력은 유지한다. null로 비우는 입력은 허용 형식이지만 무공급가 구간의 저장 구조(KG-09) 수렴 전 409 POLICY_UNRESOLVED이며 변경하지 않는다. |
| updateProductFulfillment | If-Match | 상품 기본값 변경. 이미 전송한 차수·주문의 스냅샷은 바꾸지 않는다. 옵션 override는 유지한다. | 상품 기본값 변경. 이미 전송한 차수·주문의 스냅샷은 바꾸지 않는다. 옵션 override는 유지한다. |
| updateOptionFulfillment | If-Match | 상품 소속 옵션만. inheritProductDefaults=true는 DB NULL override로 상속하며 미입력과 구분한다. 발주된 스냅샷은 불변. | 상품 소속 옵션만. inheritProductDefaults=true는 DB NULL override로 상속하며 미입력과 구분한다. 발주된 스냅샷은 불변. |
| createListing | 행/입력 판 또는 기술 멱등 | 접수 경로의 상품 원장만. 토스 등 외부 판매처 쓰기 없음. | 접수 경로의 상품 원장만. 토스 등 외부 판매처 쓰기 없음. |
| updateMapping | If-Match | TRN-MAP-02 발견됨→연결됨; TRN-MAP-03 제안있음→연결됨; TRN-MAP-06 재확인필요→연결됨 | 지정한 SKU·공급처·스케줄을 한 줄 안에서 원자 저장. 완전 일치 원문 규칙만 자동 적용, 취소 주문 보류 유지, 이미 발주된 건 불변. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| savePreparationRows | 행/입력 판 또는 기술 멱등 | TRN-MAP-02 발견됨→연결됨; TRN-MAP-03 제안있음→연결됨; TRN-MAP-06 재확인필요→연결됨 | 판매 옵션 줄별 성공/실패. 한 줄 SKU·공급처·스케줄 3칸은 전부 저장 또는 전부 거절. 성공 줄만 다음 스케줄 차수로. 중복 같은 옵션 줄은 422. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| rejectMappingSuggestion | If-Match | TRN-MAP-04 제안있음→발견됨 | 같은 입력 판·후보 거절 기록을 보존하고 재제안을 억제한다. |
| unlinkMapping | If-Match | TRN-MAP-07 연결됨→발견됨 | 새 주문만 매칭 필요로. 이미 발주된 이행은 영향 없음. |
| createConnection | 행/입력 판 또는 기술 멱등 | TRN-CON-01 미연결→확인중; TRN-CON-02 확인중→연결됨; TRN-CON-03 확인중→연결실패 | 대표만. 서버 작업자 고정 출구 IP에서 시험. 실패 자격 비저장, 성공 전 연결됨 표시 금지. 키는 응답·감사·Job payload에 없음. |
| testConnection | If-Match | TRN-CON-04 연결실패→확인중; TRN-CON-06 만료임박→연결됨; TRN-CON-09 재인증필요→확인중; TRN-CON-02 확인중→연결됨; TRN-CON-03 확인중→연결실패 | 같은 판매처 계정 식별자 유지, 자격 변경은 대표만. 다른 계정 ID로 덮어쓰기 금지. |
| updateConnectionMethods | If-Match | 능력 검증된 작업만. 토스 지원 API를 브라우저로 임의 우회하지 않는다. 조건부 기능은 PoC 전 CAPABILITY_UNAVAILABLE. 계정 ID/외부 ID는 유지. | 능력 검증된 작업만. 토스 지원 API를 브라우저로 임의 우회하지 않는다. 조건부 기능은 PoC 전 CAPABILITY_UNAVAILABLE. 계정 ID/외부 ID는 유지. |
| disconnectConnection | If-Match | TRN-CON-10 연결됨→해제됨; TRN-CON-11 재인증필요→해제됨 | 대표만. 진행 중 쓰기·결과 불명은 확인까지 drain, 신규 선점 즉시 금지. 완료 뒤 자격 파기·예약 취소, 주문 이력 유지. |
| collectConnection | 행/입력 판 또는 기술 멱등 | TRN-JOB-01 예약됨→실행중; TRN-JOB-02 예약됨→건너뜀 | 같은 계정 동시 1, 정기 수집과 중복 창은 합친다. 토스 클레임 목록 15분 하한 준수. 건너뛴 조회 창은 다음 성공이 이어받는다. |
| refreshProductList | 행/입력 판 또는 기술 멱등 | product.list 서버 API. 옵션 원문 변경은 재확인 필요, 자동 연결 확정하지 않는다. | product.list 서버 API. 옵션 원문 변경은 재확인 필요, 자동 연결 확정하지 않는다. |
| updateScheduleSettings | If-Match | 브라우저 창(KST)은 넓히거나 좁힐 수 있고 자정을 넘을 수 있다. 시작과 끝이 같으면 422 BUSINESS_WINDOW_START_EQUALS_END로 저장을 거부한다. 창 밖의 브라우저 작업 예정 시각은 200 응답 warnings에 포함한다. 45분 선행·15분 하한과 기존 상품 스케줄은 유지한다. | 브라우저 창(KST)은 넓히거나 좁힐 수 있고 자정을 넘을 수 있다. 시작과 끝이 같으면 422 BUSINESS_WINDOW_START_EQUALS_END로 저장을 거부한다. 창 밖의 브라우저 작업 예정 시각은 200 응답 warnings에 포함한다. 45분 선행·15분 하한과 기존 상품 스케줄은 유지한다. |
| createSupplier | 행/입력 판 또는 기술 멱등 | 대표만. 원 공급처 양식·해당 공급처 범위 검증. 플랫폼 비밀번호 입력 없음, 채널 업체 검증 전 conditional. | 대표만 새 공급처를 등록하며 처음 전송 모드는 review다(DEC-011). 원 공급처 양식과 해당 공급처 범위를 검사한다. 공급사 플랫폼 비밀번호 입력은 없고 업체/플랫폼 기능은 검증 전 conditional이다. |
| updateSupplier | If-Match | 이미 전송한 차수의 채널/양식 스냅샷 불변. 자동 전송 전환은 DEC-011 자격 검사. 운영 업체 기능 미검증이면 자동 성공 처리 금지. | 이미 전송한 차수의 채널/양식 스냅샷 불변. 자동 전송 전환은 DEC-011 자격 검사. 운영 업체 기능 미검증이면 자동 성공 처리 금지. |
| recordTracking | If-Match | TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-23 송장오류→송장수령 | 송장 검증·동일 번호 다른 상품주문 충돌 차단. 입력은 판매처 반영 완료 아님. 클레임/취소 보류 유지, 유효 송장은 판매자 범위 예약 원자성. |
| requestShipmentSync | If-Match | TRN-ORD-20 송장수령→송장반영중; TRN-ORD-21 송장수령→송장반영중; TRN-ORD-24 송장반영중→발송처리완료; TRN-ORD-25 송장반영중→반영확인필요; TRN-ORD-26 반영확인필요→송장반영중; TRN-ORD-27 반영확인필요→발송처리완료; TRN-ORD-31 송장수령→이행중단 | 반영 직전 주문/클레임 재조회. 열린 클레임·취소·중복은 차단. 재시도는 미반영 확실한 동일 fulfillment+shipment revision+operation 업무 키로 1회. 교환 클레임 재배송 쓰기는 판매자 직접, 일반 EXCHANGE_REPLACEMENT 주문 쓰기만 어댑터 대상으로 구분. |
| recordSupplierFact | If-Match | TRN-ORD-09 발주전송됨→공급사확인; TRN-ORD-14 출고중지요청→출고중지됨; TRN-ORD-15 출고중지요청→송장수령; TRN-ORD-16 발주전송됨→공급사불가; TRN-ORD-17 공급사확인→공급사불가 | 판매자가 실제 확인한 사실·방법·시각만 기록. 공급사 확인과 외부 판매처 확인을 구분, 상태 전이 조건에 맞는 fact만 허용. |
| replaceSupplier | If-Match | TRN-ORD-18 공급사불가→발주대기 | 공급사불가에서만. 원 발주 종료와 assignment 해제 뒤 대체 공급처 다음 차수에 배정. 발송 후 미종료 활성 차수도 잠금 유지. |
| decidePreflightFailure | If-Match | BR-005 r7. 당일 발송 기한+재조회 실패인 발주대기만. 다시 확인 1회/확인 없이 보내기/다음 차수. 우회는 대표 선택·시각 감사, 차수 이미 발행이면 같은 공급처 지금 발주. 알려진 취소/열린 클레임/송장 직전 재조회는 우회 불가. 미선택은 다음 차수. | BR-005 r7. 당일 발송 기한+재조회 실패인 발주대기만. 다시 확인 1회/확인 없이 보내기/다음 차수. 우회는 대표 선택·시각 감사, 차수 이미 발행이면 같은 공급처 지금 발주. 알려진 취소/열린 클레임/송장 직전 재조회는 우회 불가. 미선택은 다음 차수. |
| prepareBatches | 행/입력 판 또는 기술 멱등 | TRN-PO-01 차수열림→전송전확인; TRN-PO-02 전송전확인→검토대기; TRN-PO-03 전송전확인→전송중; TRN-PO-15 전송전확인→취소됨 | 동일 공급처/실제 발생 시각으로 묶고 활성 차수 중복 차단. 전송 직전 재조회, 전부 제외면 빈 차수 전송 금지. |
| dispatchBatch | If-Match | TRN-PO-04 검토대기→전송중; TRN-PO-06 전송중→전달됨; TRN-PO-07 전송중→전달실패; TRN-PO-18 전송중→판매자발송대기; TRN-PO-28 전송중→판매자발송대기 | 검토대기·처음 전송만. 홈·상세·스케줄이 동일 차수 send effect 키를 공유. 포함 행 freeze·버전·상태 검사, 외부 전송은 Job. 취소 재조회 재수행. kakao_excel은 공유 준비만으로 전달됨 아님. |
| dispatchBatches | 행/입력 판 또는 기술 멱등 | TRN-PO-04 검토대기→전송중; TRN-PO-06 전송중→전달됨; TRN-PO-07 전송중→전달실패; TRN-PO-18 전송중→판매자발송대기; TRN-PO-28 전송중→판매자발송대기 | 화면 스냅샷의 명시적 batchId 목록만. 새로 열린 차수를 몰래 포함하지 않는다. 차수별 원자적/사이 부분 성공은 getCommand. 단건 dispatchBatch와 동일 업무 멱등 키·버전 검사. |
| cancelBatch | If-Match | TRN-PO-05 검토대기→취소됨 | 검토대기만. 포함 주문은 다음 차수, 이미 전송한 차수 취소 불가. assignment 이동 원자적. |
| retryBatchDelivery | If-Match | TRN-PO-08 전달실패→전송중; TRN-PO-14 무응답→전송중 | 등록된 채널만. 외부 전달 결과 불명은 확인 먼저, 새 요청 키로 중복 발주 금지. 같은 주문 발주 내용·차수 ID 유지. |
| prepareBatchShare | If-Match | 판매자발송대기에서만. kakao_link는 SDK+만료형 callbackArg, kakao_excel은 등록 Mac 공유 명령. 콜백·판매자 표시 전에 전달 완료 아님. PII 파일은 원 공급처 양식·그 공급처분만. | 판매자발송대기에서만. kakao_link는 SDK+만료형 callbackArg, kakao_excel은 등록 Mac 공유 명령. 콜백·판매자 표시 전에 전달 완료 아님. PII 파일은 원 공급처 양식·그 공급처분만. |
| markBatchDelivered | If-Match | TRN-PO-17 전달실패→전달됨; TRN-PO-25 전달실패→전달됨; TRN-PO-29 판매자발송대기→전달됨 | manual_file은 다운로드 감사 필수, kakao_excel은 공급처 양식+공유 시도 필요. 콜백 미수신 직접 표시는 전달 미확인 꼬리표 보존. 보냈어요 뒤 임시 파일 즉시 삭제 지시. |
| confirmKakaoRoom | If-Match | TRN-PO-21 방확인대기→전달됨; TRN-PO-22 방확인대기→판매자발송대기 | 현재 시도의 방확인대기만. 확인은 비교용 방 ID 갱신, 재전송은 잘못 보낸 이력 보존. 방 이름을 추측하지 않는다. |
| syncClaim | If-Match | TRN-CAN-09 판매처처리가능→취소완료; TRN-CAN-10 출고됨→취소거부됨; TRN-CAN-17 감지됨→고객철회됨; TRN-CAN-18 판매처처리가능→고객철회됨; TRN-CAN-19 출고확인중→고객철회됨; TRN-RET-05 판매처처리대기→처리완료; TRN-RET-06 판매처처리대기→재발송대기; TRN-RET-07 재발송대기→처리완료; TRN-RET-09 판매처처리대기→거부완료 | 상품주문 단건·묶음 상세 읽기, 목록 재폴링 아님. 같은 상품주문 60초 하한은 429 CLAIM_REFRESH_COOLDOWN+Retry-After. 조회 반영 전 상태 유지. 교환은원 주문/클레임 연계 확인, 자체/판매처 재발송 중복은 자동 발주 차단. |
| recordClaimSupplierFact | If-Match | TRN-CAN-07 판매자확인필요→판매처처리가능; TRN-CAN-08 판매자확인필요→출고됨; TRN-CAN-25 출고확인중→판매처처리가능; TRN-CAN-26 출고확인중→출고됨; TRN-RET-02 회수진행→검수대기; TRN-RET-19 회수진행→판매처처리대기; TRN-RET-08 재발송대기→판매처처리대기 | 이미 출고는 송장, 검수 이상은 사진 필수. 공급사 불응 직접 확인/카톡 공급처 답 기록과 출처 구분. 판매처 승인/거부를 대신하지 않는다. |
| prepareClaimMessage | If-Match | 카톡 엑셀 공급처에 판매자가 보낼 문구만 생성. 상점·주문·상품·수량·사유·회수 송장까지, 수취인 정보 없음. Mac 공유 창 명령은 판매자 클릭에만 생성. | 카톡 엑셀 공급처에 판매자가 보낼 문구만 생성. 상점·주문·상품·수량·사유·회수 송장까지, 수취인 정보 없음. Mac 공유 창 명령은 판매자 클릭에만 생성. |
| markClaimMessageSent | If-Match | TRN-CAN-24 판매자전달대기→출고확인중; TRN-RET-18 판매자회수안내대기→회수진행 | 판매자전달대기/판매자회수안내대기에서 현재 공유 시도만. 방 식별/전달을 서버 확인했다고 과장하지 않는다. 회수 철회 안내는 종료 상태 바꾸지 않고 감사만. |
| recordReturnHandling | If-Match | TRN-CAN-22 출고됨→출고후취소확인 | 이미 판매처 취소 완료+출고됨의 판매자 수동 사실만. 송장을 판매처에 반영하지 않는다. |
| createReturnPortalLink | If-Match | RETURN/EXCHANGE 한 클레임+상품주문·같은 공급처. 원 링크 재개 없음. 회수/도착/검수/사진만, 수취인 없음, 클레임 종결+7일. 링크는 등록 휴대폰 인증 뒤만. 카톡 엑셀 공급처에는 DEC-030 직접 문구 경로. | RETURN/EXCHANGE 한 클레임+상품주문·같은 공급처. 원 링크 재개 없음. 회수/도착/검수/사진만, 수취인 없음, 클레임 종결+7일. 링크는 등록 휴대폰 인증 뒤만. 카톡 엑셀 공급처에는 DEC-030 직접 문구 경로. |
| beginException | If-Match | TRN-EXC-01 열림→담당중; TRN-EXC-06 긴급→담당중 | GET은 상태를 바꾸지 않는다. 화면을 열어 처리 시작할 때 별도 POST로 담당중 기록. |
| deferException | If-Match | TRN-EXC-08 열림→미룸 | 열림에서만. until<urgentAt. immediate=true는 미루기 불가. 현재 시각·기한을 서버가 검사한다. |
| revalidateException | If-Match | TRN-EXC-02 담당중→해결됨; TRN-EXC-03 담당중→열림 | 담당중에서 원인을 실제 재검증. 실패면 열림+CAUSE_NOT_RESOLVED, 요청 접수 시 해결됨 표시 금지. |
| markNotificationRead | 행/입력 판 또는 기술 멱등 | 읽음은 업무 해결과 별개. 같은 알림 ID의 Web Push·SSE·Mac 중복을 클라이언트에서 억제한다. | 읽음은 업무 해결과 별개. 같은 알림 ID의 Web Push·SSE·Mac 중복을 클라이언트에서 억제한다. |
| registerDesktopSubscription | 행/입력 판 또는 기술 멱등 | PC 사용자 동의 후. 허용 push 서비스 도메인·HTTPS endpoint 검증(SSRF 방지), endpoint/key 로그 금지. 휴대폰 대체 추가 없음. | PC 사용자 동의 후. 허용 push 서비스 도메인·HTTPS endpoint 검증(SSRF 방지), endpoint/key 로그 금지. 휴대폰 대체 추가 없음. |
| removeDesktopSubscription | 행/입력 판 또는 기술 멱등 | 자기 대표 구독만. 알림/할 일 원본을 지우지 않는다. | 자기 대표 구독만. 알림/할 일 원본을 지우지 않는다. |
| uploadFile | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| uploadPortalFile | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| uploadRunnerEvidence | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| createImport | 행/입력 판 또는 기술 멱등 | 검사 완료 uploadId+형식 판 고정. 같은 원본/행은 원 판매 경로+외부 주문번호+줄 번호 또는 자체 import identity로 중복 억제. 아직 주문 등록 아님. | 검사 완료 uploadId+형식 판 고정. 같은 원본/행은 원 판매 경로+외부 주문번호+줄 번호 또는 자체 import identity로 중복 억제. 아직 주문 등록 아님. |
| commitImport | If-Match | TRN-INT-07 접수됨→결제대기; TRN-INT-08 접수됨→등록됨; TRN-INT-09 접수됨→확인필요 | 행별 원자적·부분 성공. 검증 실패 행 등록 금지, 결제 N은 결제대기만. 같은 파일 재업로드도 의미상 원 키로 중복 감지, 달라진 행은 판매자 확인. 반영/오류 수정 완료 또는 폐기 때 원본 실제 삭제, 대상 가림보다 오래 보관 불가. |
| createIntake | 행/입력 판 또는 기술 멱등 | TRN-INT-01 접수됨→확인필요; TRN-INT-07 접수됨→결제대기; TRN-INT-08 접수됨→등록됨; TRN-INT-09 접수됨→확인필요 | 직접 입력은 검증 통과/결제 확인으로 등록 또는 결제대기. 붙여넣기는 확인필요 초안, 상품 맥락 고정하고 받는 사람·수량만 규칙으로. 빠진 값은 추측하지 않는다. 대화/PII 원문은 로그 제외. |
| updateIntake | If-Match | 확인필요에서만. 등록된 주문을 초안 수정으로 변경하지 않는다. 결제대기는 confirmIntakePayment, 등록은 confirmIntake 별도 동작. | 확인필요에서만. 등록된 주문을 초안 수정으로 변경하지 않는다. 결제대기는 confirmIntakePayment, 등록은 confirmIntake 별도 동작. |
| confirmIntake | If-Match | TRN-INT-02 확인필요→결제대기; TRN-INT-04 확인필요→등록됨 | 확인필요에서 필수 상품/옵션/수량/수취인 검증. 중복 의심이면 별도 주문 확인 또는 폐기. 결제 false는 48시간 결제대기, true만 주문 등록. 한 intake에 한 orders 원자 생성. |
| confirmIntakePayment | If-Match | TRN-INT-03 결제대기→등록됨 | 결제대기만. 서버 확인 표시 시각을 paid_at으로. 입금 자동 조회 없음, 만료/폐기 뒤 자동 재등록 금지. |
| discardIntake | If-Match | TRN-INT-05 확인필요→폐기됨 | 확인필요에서만 수동 폐기. 결제대기 기한 초과는 스케줄러 TRN-INT-06. 폐기 PII 보존 기간은 미정이며 임의 30일/7일 적용 금지. |
| createOrderForm | 행/입력 판 또는 기술 멱등 | 선택 상품·옵션만 공개. 상품 목록/다른 판매자 원장 노출 없음. raw token은 최초 publicUrl fragment에만, 서버는 hash. 웹은 로그 전 토큰 제거 후 Authorization으로만 전송. | 선택 상품·옵션만 공개. 상품 목록/다른 판매자 원장 노출 없음. raw token은 최초 publicUrl fragment에만, 서버는 hash. 웹은 로그 전 토큰 제거 후 Authorization으로만 전송. |
| submitPublicOrderForm | 행/입력 판 또는 기술 멱등 | TRN-INT-01 접수됨→확인필요 | 서명된 form scope의 상품/옵션/가격으로 재검증. public 요청은 paymentConfirmed/상태 지정 불가. 접수 뒤 판매자 확인필요 초안만. rate/크기 제한·개인정보 응답 미포함. |
| reconcileJob | If-Match | TRN-JOB-16 결과확인필요→성공; TRN-JOB-17 결과확인필요→실행중; TRN-JOB-18 결과확인필요→실패 | 결과확인필요에서만. 새 업무 key/새 쓰기 생성 아님. 같은 계정 새 쓰기 선점 잠금은 재조회·조정 완료까지 유지. 미반영 확실+최초 재실행만 1회. |
| createPairingCode | 행/입력 판 또는 기술 멱등 | TRN-DEV-01 미등록→등록대기 | 대표만·10분·1회용, 이전 미사용 코드 무효. 기존 미회수 기기 있으면 정확한 ID+교체 확인을 웹에서 받고 기록한다. 진행 쓰기 drain 전에 새 기기 활성화 금지. |
| pairRunner | 행/입력 판 또는 기술 멱등 | TRN-DEV-02 등록대기→연결됨; TRN-DEV-07 연결됨→회수됨; TRN-DEV-09 꺼짐→회수됨; TRN-DEV-10 업데이트필요→회수됨 | pairingId+코드가 대표 승인 범위의 capability. 새 공개키 소유증명. 기존 기기 drain 중이면 409 DEVICE_REPLACEMENT_PENDING(코드 소모 안 함), 신규 선점 금지. 완료 뒤 이전 세대 토큰/lease 폐기. 개인키는 Mac 키체인. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. |
| createRunnerChallenge | 행/입력 판 또는 기술 멱등 | 현재 미회수 공개키용 1회 nonce. 실패/없는 기기 식별 응답을 균일하게 하고 rate 제한. 토큰은 발급하지 않는다. | 현재 미회수 공개키용 1회 nonce. 실패/없는 기기 식별 응답을 균일하게 하고 rate 제한. 토큰은 발급하지 않는다. |
| issueRunnerToken | 행/입력 판 또는 기술 멱등 | nonce·만료·키 세대·공개키 signature 검증 후 한 번 소모. 토큰은 seller/device/key generation/scopes에 묶는다. 회수 대기는 기존 확인 작업만 허용. AI/판매처 자격과 무관. | nonce·만료·키 세대·공개키 signature 검증 후 한 번 소모. 토큰은 seller/device/key generation/scopes에 묶는다. 회수 대기는 기존 확인 작업만 허용. AI/판매처 자격과 무관. |
| revokeRunner | If-Match | TRN-DEV-07 연결됨→회수됨; TRN-DEV-09 꺼짐→회수됨; TRN-DEV-10 업데이트필요→회수됨 | 대표만. 즉시 새 선점 금지. 진행 쓰기는 확인 조회까지 기존 시도의 제한 권한만 유지한 뒤 회수 완료. 끊긴 쓰기 결과 불명은 서버 재조회, 회수 완료 뒤 토큰/채널/임대/늦은 결과 거절. Chrome 세션 접근/삭제 없음. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. |
| heartbeatRunner | 행/입력 판 또는 기술 멱등 | TRN-DEV-05 꺼짐→연결됨; TRN-DEV-06 연결됨→업데이트필요; TRN-DEV-08 업데이트필요→연결됨; TRN-DEV-11 꺼짐→업데이트필요 | heartbeat는 Job 상태 변경 시각이 아니다. 최소 버전 미달 새 작업 금지, 진행 1건 확인만 허용. 30초/꺼짐120초는 제안. 로컬 AI 설정은 읽기 보고만, 원격 시작 명령 없음. |
| claimJob | 행/입력 판 또는 기술 멱등 | TRN-JOB-01 예약됨→실행중; TRN-JOB-04 에이전트대기→실행중; TRN-JOB-10 재시도대기→실행중 | 현재 등록/최소 버전/기기·계정 동시 1/DB 시각/기한/업무 창·예산 검사. 비밀 없는 Job. 불명 쓰기 계정은 reconcile 읽기만. 서버 API용 토스 Job은 실행기에 할당하지 않음. 없으면 204. 120초 lease/30초 갱신 제안. |
| renewJobLease | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | seller/job/owner/generation/attempt/key generation/DB now 만료 전 CAS. lease 연장은 새 외부 쓰기를 허용하지 않음. notAfter 불변. drain/창 종료는 진행 1건 확인만. 만료된 임대 재활성화 금지. | seller/job/owner/generation/attempt/key generation/DB now 만료 전 CAS. lease 연장은 새 외부 쓰기를 허용하지 않음. notAfter 불변. drain/창 종료는 진행 1건 확인만. 만료된 임대 재활성화 금지. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. |
| reportJobProgress | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | 현재 임대+단조 sequence, 동일 seq 다른 내용 409 SEQUENCE_CONFLICT. 카운터 범위 검사. stage 보고만으로 성공/완료 판정하지 않음. | 현재 임대+단조 sequence, 동일 seq 다른 내용 409 SEQUENCE_CONFLICT. 카운터 범위 검사. stage 보고만으로 성공/완료 판정하지 않음. |
| startJobWrite | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | 새 외부 쓰기 전 영속 기록과 계정 불명 잠금 준비. 현재 타깃/클레임·취소/기한/예산/notAfter/창/절차 검사. confirmed 미반영 재실행도 동일 업무 key. 응답 유실 같은 키 재요청, 허가를 새 외부 재전송 권한으로 읽지 않는다. | 새 외부 쓰기 전 영속 기록과 계정 불명 잠금 준비. 현재 타깃/클레임·취소/기한/예산/notAfter/창/절차 검사. confirmed 미반영 재실행도 동일 업무 key. 응답 유실 같은 키 재요청, 허가를 새 외부 재전송 권한으로 읽지 않는다. |
| submitJobResult | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-JOB-07 실행중→성공; TRN-JOB-08 실행중→부분성공; TRN-JOB-09 실행중→재시도대기; TRN-JOB-15 실행중→결과확인필요; TRN-JOB-16 결과확인필요→성공; TRN-JOB-17 결과확인필요→실행중; TRN-JOB-18 결과확인필요→실패; TRN-JOB-19 실행중→재시도대기 | 현재 임대/시도/세대/키 세대/기한/업무 상태 CAS, 만료/회수 결과 409 LEASE_LOST 또는 403 DEVICE_REVOKED. 서버 정규화 재검증. 결과 불명 시 계정 신규 쓰기 정지/재조회, 완료 클라이언트 주장만 믿지 않음. 동일 제출은 같은 commandId. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. result.kind는 현재 Job.kind와 같아야 하며 쓰기 confirmed는 쓰기 뒤 재조회 증거가 필수다. |
| requestHumanCheck | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-JOB-12 실행중→사람확인대기 | 캡챠·로그인·예상 밖 화면에서 즉시 멈춤. 가린 증거만, 비밀번호/OTP/쿠키 수집 없음. 중복 작업/관문은 같은 요청 반환, PC 알림 outbox 원자 등록. |
| focusHumanCheck | If-Match | 자기 등록 Mac/작업/연결에 묶인 focus_browser 명령만. 임의 URL/입력 전달 없음. 실행기 오프라인이면 상태 안내, 서버에서 캡챠 풀이 없음. | 자기 등록 Mac/작업/연결에 묶인 focus_browser 명령만. 임의 URL/입력 전달 없음. 실행기 오프라인이면 상태 안내, 서버에서 캡챠 풀이 없음. |
| resolveHumanCheck | If-Match | TRN-JOB-13 사람확인대기→실행중; TRN-JOB-14 사람확인대기→실패 | resume는 resume_requested까지, 실행기가 같은 세션 관문을 재검증해야 실행중. give_up은 실패+수동 경로. 대기 30분은 r6 제안값이라 기술 수렴 대기. OTP 필드 없음. |
| completeRunnerCommand | 행/입력 판 또는 기술 멱등 | 서버 발급 허용 명령만. 공유 창 실행 결과는 발송 확인 아님. 보냈어요 최종 기록 뒤 임시 본 정리, 진단 원문/PII 없음. | 서버 발급 허용 명령만. 공유 창 실행 결과는 발송 확인 아님. 보냈어요 최종 기록 뒤 임시 본 정리, 진단 원문/PII 없음. |
| acceptAIProposal | If-Match | TRN-AI-03 제안도착→반영됨 | 서버가 현재 제안/후보/수량/상품 맥락 재검증. 상품 매핑은 동일 판매자 확인 규칙, 접수는 초안 칸에만. 수락으로 결제 확인·주문 등록·외부 쓰기 자동 실행하지 않음. |
| rejectAIProposal | If-Match | TRN-AI-04 제안도착→폐기됨 | 제안도착에서만, 규칙 결과/빈칸 유지. 후보 거절 identity도 보존. |
| claimAITask | 행/입력 판 또는 기술 멱등 | 판매자가 시작한 로컬 실행에서만 일감을 원자적으로 인수한다. 기기·시도·세대·인수 만료 저장은 TECH_REVIEW X-4·C-03에 따른 DB 계약 보강 대상이다. | 판매자가 시작한 로컬 실행에서만 일감을 원자적으로 인수한다. 기기·시도·세대·인수 만료 저장은 TECH_REVIEW X-4·C-03에 따른 DB 계약 보강 대상이다. |
| submitAIResult | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-AI-01 대기→제안도착; TRN-AI-02 대기→대기 | seller/device/AI scope/일감 임대·만료/후보·가림·schema 검증. 제출 UUID 멱등과 인수 멱등 별개. 최초 검증 통과 1개만 제안, 다른 결과 409 AI_PROPOSAL_CONFLICT. 검증 실패 422 AI_RESULT_INVALID 대기 유지, 로컬 1회 재시도만. |
| reportAIFailure | 행/입력 판 또는 기술 멱등 | TRN-AI-07 대기→대기 | 업무 상태는 대기 유지. 원문 출력/자격/추가 과금 전환 없음. 다음 판매자 시작 전 재호출 금지. 만료는 대기 생성+7일/제안도착+7일. |
| requestPortalChallenge | 행/입력 판 또는 기술 멱등 | 링크 원 토큰 hash로 범위 조회. 사용자가 다른 전화번호를 지정하지 못하고 등록 번호로만 발송. 내용/수취인/발주 수 인증 전 노출 없음. OTP 5분/5회는 기술 제안. | 링크 원 토큰 hash로 범위 조회. 사용자가 다른 전화번호를 지정하지 못하고 등록 번호로만 발송. 내용/수취인/발주 수 인증 전 노출 없음. OTP 5분/5회는 기술 제안. |
| verifyPortalChallenge | 행/입력 판 또는 기술 멱등 | 코드 hash·시도/만료·링크 권한 재확인. 서버가 Secure HttpOnly SameSite cookie so_portal과 동일 scope CSRF 발급. 등록 전화 확인일 뿐 법정 본인 인증 보장을 주장하지 않음. | 코드 hash·시도/만료·링크 권한 재확인. 서버가 Secure HttpOnly SameSite cookie so_portal과 동일 scope CSRF 발급. 등록 전화 확인일 뿐 법정 본인 인증 보장을 주장하지 않음. |
| requestPortalRenewal | 행/입력 판 또는 기술 멱등 | 정상/잘못된/만료 토큰에 일반 접수 응답. 중복 요청 rate 제한, 기존 grant 자동 재개 없음. RETURN/EXCHANGE면 대표가 별도 회수 링크 발급. 구매자 정보 응답 없음. | 정상/잘못된/만료 토큰에 일반 접수 응답. 중복 요청 rate 제한, 기존 grant 자동 재개 없음. RETURN/EXCHANGE면 대표가 별도 회수 링크 발급. 구매자 정보 응답 없음. |
| submitPortalReply | 행/입력 판 또는 기술 멱등 | TRN-PO-11 전달됨→확인완료; TRN-PO-13 무응답→확인완료; TRN-ORD-09 발주전송됨→공급사확인; TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-14 출고중지요청→출고중지됨; TRN-ORD-15 출고중지요청→송장수령; TRN-ORD-16 발주전송됨→공급사불가; TRN-ORD-17 공급사확인→공급사불가; TRN-ORD-23 송장오류→송장수령; TRN-CAN-04 출고확인중→판매처처리가능; TRN-CAN-05 출고확인중→출고됨; TRN-CAN-21 출고확인중→취소완료 | grant seller/supplier/batch/line 소속·현재 버전·행 잠금/만료를 각 행에서 원자 검사. 송장반영중부터 ROW_LOCKED, 나머지 행 부분성공. 발송 처리 최종 확인과 회신 접수 분리. 같은 offline UUID 재전송 동일 결과, 충돌 행 입력 유지·새 버전 재조회. |
| submitPortalReturnReply | 행/입력 판 또는 기술 멱등 | TRN-RET-02 회수진행→검수대기; TRN-RET-03 검수대기→판매처처리대기; TRN-RET-08 재발송대기→판매처처리대기 | 회수 grant의 단일 claim+item에만. 검수 이상 사진 필수/검사 완료·같은 대상 사진 참조. 승인 거부/환불 입력 없음. 종결 뒤 7일 이내도 종결 상태 쓰기 전이는 없으면 거절, 열람만. |
| receiveKakaoShareCallback | 행/입력 판 또는 기술 멱등 | TRN-PO-19 판매자발송대기→전달됨; TRN-PO-20 판매자발송대기→방확인대기 | Authorization KakaoAK 대표 어드민 키 상수 시간 비교. X-Kakao-Resource-ID+현재 만료형 share_attempt 중복 억제. 인증 이벤트 영속 접수 뒤 3초 내 204. 늦거나 취소된 시도는 감사만, 현재 상태 변경 없음. 방 이름 제공 없음. 본문 HMAC 가정 없음. |
| correctImportRow | If-Match | 검증 완료·아직 반영 안 된 해당 행만. 입력한 칸으로 수정한 뒤 행 전체 재검증. 잘못된 수량/연락처는 이유와 입력 유지, 재검증 통과 전 등록 금지. 반영된 다른 행을 재등록하지 않는다. | 검증 완료·아직 반영 안 된 해당 행만. 입력한 칸으로 수정한 뒤 행 전체 재검증. 잘못된 수량/연락처는 이유와 입력 유지, 재검증 통과 전 등록 금지. 반영된 다른 행을 재등록하지 않는다. |
| createPortalTrackingImport | 행/입력 판 또는 기술 멱등 | 인증 grant의 차수에 속한 업로드만. 다른 판매자/차수 주문번호는 행별 거절, 원본 다른 정보 응답 금지. 행 잠금 대상은 수정 불가. | 인증 grant의 차수에 속한 업로드만. 다른 판매자/차수 주문번호는 행별 거절, 원본 다른 정보 응답 금지. 행 잠금 대상은 수정 불가. |
| correctPortalTrackingRow | If-Match | 같은 grant/미반영/미잠금 행만. 대상 주문 변경 불가. 같은 송장번호 다른 상품주문은 차단. | 같은 grant/미반영/미잠금 행만. 대상 주문 변경 불가. 같은 송장번호 다른 상품주문은 차단. |
| commitPortalTrackingImport | If-Match | TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-23 송장오류→송장수령 | 유효 grant/소속/행 잠금/송장 중복을 다시 검사, 줄별 원자적 부분성공. 판매처 반영 완료 아님. 서버의 직전 재조회와 반영 Job은 별도. offline 재전송은 같은 키 최초 결과. |
| configureSupplierPlatform | 행/입력 판 또는 기술 멱등 | 대표만. parent supplier 버전을 검사하고 supplier_connections/execution_scopes를 원자 설정한다. API 인증은 플랫폼 PoC별 후속 계약, 이 일반 입력에는 자격 필드 없음. 기존 계정 범위 ID와 업무 이력을 유지한다. | 대표만. parent supplier 버전을 검사하고 supplier_connections/execution_scopes를 원자 설정한다. API 인증은 플랫폼 PoC별 후속 계약, 이 일반 입력에는 자격 필드 없음. 기존 계정 범위 ID와 업무 이력을 유지한다. |
| openSupplierPlatformLogin | If-Match | 대표와 등록 Mac·해당 supplier_connection에 묶인 focus_browser 명령만. 전용 프로필에서 판매자가 직접 로그인. 비밀번호/OTP 수집·자동 입력 없음. 공급사 플랫폼 허용 origin·서명 절차가 검증된 때만. | 대표와 등록 Mac·해당 supplier_connection에 묶인 focus_browser 명령만. 전용 프로필에서 판매자가 직접 로그인. 비밀번호/OTP 수집·자동 입력 없음. 공급사 플랫폼 허용 origin·서명 절차가 검증된 때만. |

### 규범 schema의 필드·required·null

요청 body가 표의 inline object이면 YAML 해당 operation의 properties/required를 읽는다. 아래는 공용 schema 원본 목록이다. object는 별도 명시 없으면 additionalProperties=false다. nullable 초안은 등록 필수 검증과 분리된다.

| schema | 필드(type; *=required) |
| --- | --- |
| ConnectState | 미연결, 확인중, 연결됨, 만료임박, 재인증필요, 연결실패, 해제됨 |
| JobState | 예약됨, 에이전트대기, 실행중, 재시도대기, 사람확인대기, 결과확인필요, 성공, 부분성공, 실패, 건너뜀 |
| OrderState | 신규, 매칭필요, 발주대기, 발주보류, 발주전송됨, 공급사확인, 공급사불가, 출고중지요청, 출고중지됨, 송장수령, 송장오류, 송장반영중, 반영확인필요, 발송처리완료, 이행중단, 수취인가림 |
| PoState | 차수열림, 전송전확인, 검토대기, 전송중, 사람확인대기, 전달실패, 전달됨, 무응답, 확인완료, 취소됨, 판매자발송대기, 방확인대기, 링크잠김, 링크만료 |
| CancelState | 감지됨, 판매자전달대기, 출고확인중, 판매자확인필요, 판매처처리가능, 출고됨, 취소완료, 취소거부됨, 고객철회됨, 출고후취소확인 |
| ReturnState | 접수감지, 판매자회수안내대기, 회수진행, 검수대기, 판매처처리대기, 재발송대기, 처리완료, 거부완료, 고객철회됨 |
| ExcState | 열림, 긴급, 담당중, 미룸, 해결됨, 자동해소됨 |
| IntakeState | 접수됨, 확인필요, 결제대기, 등록됨, 폐기됨 |
| MapState | 발견됨, 제안있음, 연결됨, 재확인필요 |
| AiState | 대기, 제안도착, 반영됨, 폐기됨, 만료 |
| ProductState | 상품목록, 상품상세, 판매옵션상세, 연결필요목록 |
| DeviceState | 미등록, 등록대기, 연결됨, 꺼짐, 업데이트필요, 회수됨 |
| Money | **currency**: string, **amount**: integer |
| SignedMoney | **currency**: string, **amount**: integer |
| Period | **from**: string, **to**: string, **timezone**: string, **basis**: string |
| Revenue | **period**: Period, **salesAmount**: Money/null, **supplyCostAmount**: Money/null, **salesLessSupplyCost**: SignedMoney/null, **unknownAmountCount**: integer, **missingCostSaleCount**: integer, **cancelCount**: integer, **returnCount**: integer, **asOf**: string, **stale**: boolean |
| Recipient | **name**: string, **phone**: string, phoneKind: string, postalCode: string/null, **address1**: string, address2: string/null |
| RecipientView | **masked**: boolean, **name**: string/null, **phone**: string/null, **phoneKind**: string/null, **postalCode**: string/null, **address1**: string/null, **address2**: string/null, **maskAt**: string/null |
| FieldError | **path**: string, **code**: string, **message**: string |
| Problem | **type**: string, **title**: string, **status**: integer, **code**: string, **traceId**: string, **retryable**: boolean, detail: string, currentRevision: integer, retryAfterSeconds: integer, errors: FieldError[] |
| Session | **sellerId**: string, **principalId**: string, **role**: string, **csrfToken**: string, **serverTime**: string |
| CommandReceipt | **commandId**: string, **state**: string, **resourceId**: string/null, **jobIds**: string[], **acceptedAt**: string |
| Command | **id**: string, **state**: string, **resourceId**: string/null, **jobIds**: string[], **acceptedAt**: string, **completedAt**: string/null, **errors**: FieldError[] |
| FulfillmentSettings | **supplierId**: string/null, **scheduleTimes**: string[], **timezone**: string, **inheritProductDefaults**: boolean |
| Product | **id**: string, **revision**: integer, **name**: string, **thumbnailUrl**: string/null, **optionCount**: integer, **salesChannels**: string[], **todoCount**: integer, **urgentCount**: integer, **revenue**: Revenue, **fulfillment**: FulfillmentSettings, **lastCheckedAt**: string/null, **stale**: boolean |
| SupplyCost | **amount**: Money/null, **recordedAt**: string/null, **effectiveFrom**: string/null |
| SalesOption | **id**: string, **revision**: integer, **productId**: string, **name**: string, **sku**: string/null, **components**: object[], **fulfillment**: FulfillmentSettings, **supplyCost**: SupplyCost, **revenue**: Revenue, **todoCount**: integer |
| MappingSuggestion | **id**: string, **salesOptionId**: string, **source**: string, **confidence**: number, **reason**: string, **provider**: string/null, **createdAt**: string |
| Listing | **id**: string, **revision**: integer, **productId**: string/null, **salesOptionId**: string/null, **connectionId**: string/null, **salesChannel**: string, **externalProductId**: string/null, **externalOptionId**: string/null, **externalProductName**: string, **externalOptionText**: string, **mappingState**: MapState, **quantityMultiplier**: integer, **price**: Money/null, **rawSaleState**: string/null, **lastCheckedAt**: string/null, **stale**: boolean, **waitingOrderCount**: integer, **nextDispatchAt**: string/null, **suggestions**: MappingSuggestion[], **externalUrl**: string/null |
| Preparation | **readyProductCount**: integer, **activeProductCount**: integer, **asOf**: string |
| Capability | **kind**: string, **method**: string, **availability**: string, **reason**: string, **pocRefs**: string[] |
| Connection | **id**: string, **revision**: integer, **provider**: string, **externalAccountId**: string, **name**: string, **state**: ConnectState, **capabilities**: Capability[], **credentialConfigured**: boolean, **credentialExpiresAt**: string/null, **lastSuccessAt**: string/null, **nextCollectionAt**: string/null, **loginState**: string, **disconnectPending**: boolean, **failureCode**: string/null, **helpUrl**: string/null |
| ConnectionCapabilities | **provider**: string, **outboundIps**: string[], **capabilities**: Capability[], **notice**: string |
| ScheduleSettings | **revision**: integer, **defaultTimes**: string[], **timezone**: string, **collectLeadMinutes**: const 45, **optionalCollectionEnabled**: boolean, **optionalCollectionMinutes**: integer, **autoOrderAck**: boolean, **browserWindow**: object |
| Supplier | **id**: string, **revision**: integer, **name**: string, **type**: string, **channel**: string, **contactName**: string, **phone**: string, **email**: string/null, **mode**: string, **templateFileId**: string/null, **confirmationDueMinutes**: integer/null, **platformName**: string/null, **platformMethod**: string/null, **rememberedRoomReference**: string/null |
| Tracking | **carrierCode**: string, **trackingNumber**: string, **validationState**: string, **validationErrors**: FieldError[], **source**: string, **receivedAt**: string, **confirmedAt**: string/null |
| OrderItem | **id**: string, **revision**: integer, **productId**: string/null, **salesOptionId**: string/null, **listingId**: string/null, **productName**: string, **optionName**: string, **connectionId**: string/null, **salesChannel**: string, **externalOrderId**: string/null, **externalOrderProductId**: string/null, **rawState**: string, **stateRecognized**: boolean, **fulfillmentState**: OrderState, **claimIds**: string[], **quantity**: integer, **paidAt**: string/null, **orderedAt**: string, **shipmentDueAt**: string/null, **recipient**: RecipientView, **deliveryMemo**: string/null, **supplierId**: string/null, **batchId**: string/null, **tracking**: Tracking/null, **automationBlockReasons**: string[], **isExchangeReplacement**: boolean, **replacementOfOrderItemId**: string/null, **exchangeClaimId**: string/null, **lastCheckedAt**: string/null, **externalUrl**: string/null |
| BatchLine | **orderItemId**: string, **productId**: string/null, **salesOptionId**: string/null, **productName**: string, **optionName**: string, **quantity**: integer, **included**: boolean, **exclusionReason**: string/null, **revision**: integer |
| Batch | **id**: string, **revision**: integer, **supplierId**: string, **supplierName**: string, **scheduledAt**: string, **state**: PoState, **channel**: string, **includedCount**: integer, **excludedCount**: integer, **lines**: BatchLine[], **confirmationDueAt**: string/null, **deliveredAt**: string/null, **confirmedAt**: string/null, **lockedAt**: string/null, **expiresAt**: string/null, **previewFileId**: string/null, **deliveryEvidence**: string/null |
| Claim | **id**: string, **revision**: integer, **orderItemId**: string, **productName**: string, **optionName**: string, **kind**: string, **rawState**: string, **cancelState**: CancelState/null, **returnState**: ReturnState/null, **reason**: string, **occurredAt**: string, **observedAt**: string, **dueAt**: string/null, **supplierResponse**: string/null, **supplierRespondedAt**: string/null, **collectionTracking**: Tracking/null, **inspection**: string/null, **photoFileIds**: string[], **replacementOrderItemId**: string/null, **refundRawState**: string/null, **refundAmount**: Money/null, **externalUrl**: string/null |
| Exception | **id**: string, **revision**: integer, **category**: string, **kind**: string, **state**: ExcState, **productId**: string/null, **salesOptionId**: string/null, **productName**: string, **optionName**: string, **causeType**: string, **causeId**: string, **affectedCount**: integer, **dueAt**: string/null, **urgentAt**: string/null, **immediate**: boolean, **deferredUntil**: string/null, **reason**: string, **actions**: string[] |
| Activity | **id**: string, **occurredAt**: string, **actorType**: string, **actorId**: string/null, **targetType**: string, **targetId**: string, **operationId**: string, **method**: string, **result**: string, **verificationAt**: string/null, **evidenceFileIds**: string[], **traceId**: string |
| Notification | **id**: string, **eventId**: string, **kind**: string, **productId**: string/null, **productName**: string, **targetType**: string, **targetId**: string, **title**: string, **occurredAt**: string, **dueAt**: string/null, **readAt**: string/null, **resolvedAt**: string/null |
| Dashboard | **connections**: Connection[], **preparation**: Preparation, **openBatches**: Batch[], **exceptionGroups**: object[], **urgentItems**: Exception[], **claimInProgressCount**: integer, **revenue**: Revenue, **asOf**: string |
| File | **id**: string, **purpose**: string, **state**: string, **name**: string, **mediaType**: string/null, **sizeBytes**: integer/null, **sha256**: string, **expiresAt**: string/null, **errors**: FieldError[] |
| ImportRow | **rowId**: string, **rowNumber**: integer, **revision**: integer, **state**: string, **intakeId**: string/null, **errors**: FieldError[], **values**: ImportRowValues |
| Import | **id**: string, **revision**: integer, **kind**: string, **fileId**: string, **state**: string, **validRowCount**: integer, **invalidRowCount**: integer, **ignoredColumns**: string[], **rows**: ImportRow[] |
| IntakeLine | **productId**: string, **salesOptionId**: string, **salesChannel**: string, **quantity**: integer, **saleAmount**: Money/null |
| IntakeDraftLine | **productId**: string/null, **salesOptionId**: string/null, **salesChannel**: string/null, **quantity**: integer/null, **saleAmount**: Money/null |
| Intake | **id**: string, **revision**: integer, **source**: string, **state**: IntakeState, **lines**: IntakeDraftLine[], **recipient**: RecipientView/null, **paymentConfirmed**: boolean, **paymentConfirmedAt**: string/null, **paymentDueAt**: string/null, **duplicateSuspected**: boolean, **duplicateIntakeIds**: string[], **fieldConfidence**: object[], **errors**: FieldError[], **orderItemIds**: string[] |
| IntakeConfirmed | **lines**: IntakeLine[], **recipient**: Recipient, **deliveryMemo**: string, **paymentConfirmed**: boolean, **duplicateDisposition**: string/null |
| SupplierFact | **kind**: string, **observedAt**: string, **note**: string, reason: string, tracking: object, stopResult: string, inspection: string, photoFileIds: string[] |
| PortalAccess | **grantId**: string, **sellerName**: string, **supplierName**: string, **kind**: string, **batchId**: string/null, **claimId**: string/null, **orderItemId**: string/null, **expiresAt**: string/null, **readOnly**: boolean, **csrfToken**: string |
| PortalLine | **orderItemId**: string, **revision**: integer, **productName**: string, **optionName**: string, **quantity**: integer, **recipient**: RecipientView, **deliveryMemo**: string/null, **dueAt**: string/null, **fulfillmentState**: OrderState, **writeLocked**: boolean, **tracking**: Tracking/null |
| PortalBatch | **batchId**: string, **revision**: integer, **supplierName**: string, **sellerName**: string, **scheduledAt**: string, **confirmationDueAt**: string/null, **state**: PoState, **readOnly**: boolean, **expiresAt**: string/null, **lines**: PortalLine[] |
| PortalReturn | **claimId**: string, **orderItemId**: string, **revision**: integer, **productName**: string, **optionName**: string, **quantity**: integer, **reason**: string, **collectionTracking**: Tracking/null, **returnState**: ReturnState, **inspection**: string/null, **photoFileIds**: string[], **expiresAt**: string/null |
| ReplyRow | **orderItemId**: string, **expectedRevision**: integer, **fact**: SupplierFact |
| RowResult | **rowId**: string, **outcome**: string, **revision**: integer/null, **code**: string/null, **errors**: FieldError[] |
| RowReceipt | **receiptId**: string, **acceptedAt**: string, **results**: RowResult[] |
| ShareAttempt | **id**: string, **batchId**: string/null, **claimId**: string/null, **expiresAt**: string, **kind**: string, **message**: string, **fileId**: string/null, **callbackArgs**: object, **runnerCommandId**: string/null, **linkUrl**: string/null |
| Runner | **id**: string, **revision**: integer, **name**: string, **os**: string, **version**: string, **state**: DeviceState, **lastSeenAt**: string/null, **minimumVersion**: string, **revokePending**: boolean, **replacementPending**: boolean, **loginStates**: RunnerLoginState[], **aiStatus**: string/null, **affectedJobCount**: integer, **availableActions**: string[], **waitingJobsByKind**: object[] |
| PairingCode | **pairingId**: string, **code**: string, **expiresAt**: string, **replacesRunnerId**: string/null |
| RunnerCredential | **runnerId**: string, **accessToken**: string, **expiresAt**: string, **scopes**: string[], **recoveryEpoch**: string |
| RunnerBudget | **accountId**: string, **windowStart**: string, **windowEnd**: string, **remainingMinute**: integer, **remainingHour**: integer, **remainingWindow**: integer, **blockedUntil**: string/null, **retryAt**: string/null |
| SignedProcedure | **id**: string, **version**: string, **sha256**: string, **keyId**: string, **algorithm**: string, **signature**: string, **allowedOrigins**: string[], **steps**: object[] |
| QueryWindow | **start**: string, **end**: string |
| TaskOrderCollect | **kind**: const order.collect, **input**: object |
| TaskOrderAck | **kind**: const order.ack, **input**: object |
| TaskShipmentWrite | **kind**: const shipment.write, **input**: object |
| TaskShipmentUpdate | **kind**: const shipment.update, **input**: object |
| TaskClaimRead | **kind**: const claim.read, **input**: object |
| TaskProductList | **kind**: const product.list, **input**: object |
| TaskSupplierUpload | **kind**: const supplier.upload, **input**: object |
| TaskSupplierTracking | **kind**: const supplier.tracking, **input**: object |
| JobTask | oneOf(TaskOrderCollect, TaskOrderAck, TaskShipmentWrite, TaskShipmentUpdate, TaskClaimRead, TaskProductList, TaskSupplierUpload, TaskSupplierTracking) |
| ScheduleSettingsResult | **settings**: ScheduleSettings, **warnings**: BusinessWindowWarning[] |
| BusinessWindowWarning | **code**: 'BUSINESS_WINDOW_OUTSIDE_SCHEDULE', **phase**: string, **scheduledAt**: string |
| SignupConsentSubmission | **termsVersion**: string, **termsAccepted**: boolean, **privacyPolicyVersion**: string, **privacyPolicyAccepted**: boolean, **productUpdatesNoticeVersion**: string, productUpdatesAccepted: boolean |
| AccountClosureRequest | **reason**: string |
| AccountClosureReceipt | **state**: 'accepted' |
| KakaoUnlinkNotice | **app_id**: string, **user_id**: string, **referrer_type**: KakaoUnlinkReason, group_user_token: string |
| Job | **id**: string, **revision**: integer, **task**: JobTask, **connectionId**: string/null, **supplierId**: string/null, **executionLocation**: string, **method**: string, **state**: JobState, **idempotencyKey**: string, **notAfter**: string, **confirmationUntil**: string/null, **attemptId**: string/null, **scheduledAt**: string, **startedAt**: string/null, **completedAt**: string/null, **retryAt**: string/null, **replayCount**: integer, **resultCode**: string/null, **kind**: string, **updatedAt**: string, **decisionReason**: string/null, **supplierConnectionId**: string/null, **resumeScheduledAt**: string/null, **urgentAt**: string/null, **supplierCutoffAt**: string/null |
| JobLease | **job**: Job, **leaseId**: string, **attemptId**: string, **leaseExpiresAt**: string, **leaseToken**: string, **mode**: string, **procedure**: SignedProcedure/null, **budget**: RunnerBudget/null, **runnerId**: string, **leaseGeneration**: integer, **deviceKeyGeneration**: integer, **recoveryEpoch**: string, **runtimeProof**: RuntimeProof |
| LeaseContext | **leaseId**: string, **attemptId**: string, **leaseGeneration**: integer, **recoveryEpoch**: string |
| JobProgress | **leaseId**: string, **attemptId**: string, **sequence**: integer, **stage**: string, **completedItems**: integer, **totalItems**: integer, **occurredAt**: string, **leaseGeneration**: integer, **recoveryEpoch**: string |
| WritePermit | **permitId**: string, **leaseId**: string, **attemptId**: string, **guardRevision**: integer, **expiresAt**: string, **confirmationUntil**: string |
| Observation | **targetId**: string, **observedAt**: string, **externalState**: string, **carrierCode**: string/null, **trackingNumber**: string/null, **result**: string, **evidenceFileId**: string/null |
| NormalizedOrder | **externalOrderProductId**: string, **externalOrderId**: string, **externalProductId**: string, **externalOptionId**: string/null, **productName**: string, **optionText**: string, **quantity**: integer, **rawState**: string, **orderedAt**: string, **paidAt**: string/null, **recipient**: Recipient, **deliveryMemo**: string/null, **shipmentDueAt**: string/null, **lineGrossAmount**: Money/null, **lineDiscountAmount**: Money/null, **orderType**: string, **originalExternalOrderProductId**: string/null, **externalExchangeClaimId**: string/null |
| ClaimSnapshot | **externalClaimId**: string, **externalClaimGroupId**: string/null, **externalOrderProductId**: string, **kind**: string, **rawState**: string, **reason**: string, **occurredAt**: string, **observedAt**: string, **dueAt**: string/null, **isRefunded**: boolean/null |
| ProductItem | **externalProductId**: string, **externalOptionId**: string/null, **productName**: string, **optionText**: string, **price**: Money/null, **rawSaleState**: string, **observedAt**: string |
| ResultOrderCollect | **kind**: const order.collect, **items**: NormalizedOrder[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultClaimRead | **kind**: const claim.read, **items**: ClaimSnapshot[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultProductList | **kind**: const product.list, **items**: ProductItem[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultOrderAck | **kind**: const order.ack, **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultShipmentWrite | **kind**: const shipment.write, **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultShipmentUpdate | **kind**: const shipment.update, **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultSupplierUpload | **kind**: const supplier.upload, **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultSupplierTracking | **kind**: const supplier.tracking, **items**: Tracking[], **hasMore**: boolean, **nextCursor**: string/null |
| NormalizedResult | oneOf(ResultOrderCollect, ResultClaimRead, ResultProductList, ResultOrderAck, ResultShipmentWrite, ResultShipmentUpdate, ResultSupplierUpload, ResultSupplierTracking) |
| JobResultSubmission | **leaseId**: string, **attemptId**: string, **outcome**: string, **result**: NormalizedResult/null, **observations**: Observation[], **evidenceFileIds**: string[], **completedAt**: string, **leaseGeneration**: integer, **recoveryEpoch**: string |
| HumanCheck | **id**: string, **revision**: integer, **jobId**: string, **runnerId**: string, **connectionId**: string/null, **gate**: string, **state**: string, **expiresAt**: string, **impact**: string, **evidenceFileId**: string/null, **supplierConnectionId**: string/null |
| RunnerCommand | **id**: string, **kind**: string, **connectionId**: string/null, **jobId**: string/null, **shareAttemptId**: string/null, **notAfter**: string, **state**: string, **supplierConnectionId**: string/null |
| RunnerHint | **eventId**: string, **type**: string, **occurredAt**: string |
| AIStatus | **runnerId**: string/null, **enabledLocally**: boolean, **programs**: object[], **scheduledLocally**: boolean, **dailyLimit**: integer, **usedToday**: integer, **pendingCount**: integer, **oldestExpiresAt**: string/null, **lastProcessedAt**: string/null, **failureCode**: string/null |
| AITask | **id**: string, **revision**: integer, **kind**: string, **kindVersion**: string, **state**: AiState, **maskedInput**: string, **candidates**: object[], **outputSchema**: object, **expiresAt**: string, **proposal**: object/null |
| AILease | **task**: AITask, **leaseId**: string, **attemptId**: string, **leaseExpiresAt**: string, **leaseToken**: string, **leaseGeneration**: integer, **recoveryEpoch**: string |
| AIResult | **leaseId**: string, **attemptId**: string, **output**: object, **provider**: string, **cliVersion**: string, **model**: string, **templateVersion**: string, **leaseGeneration**: integer, **recoveryEpoch**: string |
| OrderForm | **id**: string, **title**: string, **lines**: IntakeLine[], **publicUrl**: string, **expiresAt**: string/null |
| PublicForm | **title**: string, **options**: object[], **expiresAt**: string/null |
| PublicSubmission | **submissionId**: string, **state**: const 확인필요, **receivedAt**: string |
| ProductPage | **items**: Product[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| OptionPage | **items**: SalesOption[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ListingPage | **items**: Listing[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ConnectionPage | **items**: Connection[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| SupplierPage | **items**: Supplier[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| OrderPage | **items**: OrderItem[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| BatchPage | **items**: Batch[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ClaimPage | **items**: Claim[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ExceptionPage | **items**: Exception[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ActivityPage | **items**: Activity[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| NotificationPage | **items**: Notification[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| IntakePage | **items**: Intake[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RunnerPage | **items**: Runner[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| JobPage | **items**: Job[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| HumanCheckPage | **items**: HumanCheck[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| AITaskPage | **items**: AITask[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RunnerCommandPage | **items**: RunnerCommand[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RuntimeProof | **keyId**: string, **algorithm**: string, **serializationVersion**: string, **sha256**: string, **signature**: string |
| RecipientDraft | name: string/null, phone: string/null, postalCode: string/null, address1: string/null, address2: string/null |
| ImportRowValues | productId: string/null, salesOptionId: string/null, salesChannel: string/null, quantity: integer/null, recipient: RecipientDraft/null, paymentConfirmed: boolean/null, orderedAt: string/null, saleAmount: Money/null, carrierCode: string/null, trackingNumber: string/null, externalOrderId: string/null, externalOrderProductId: string/null, productName: string/null, optionText: string/null |
| ManualAction | **jobId**: string, **reasonCode**: string, **reason**: string, **platformUrl**: string/null, **copyValues**: object[], **fileId**: string/null, **dueAt**: string/null |
| SupplierPlatformConnection | **id**: string, **revision**: integer, **supplierId**: string, **platformName**: string, **externalAccountId**: string/null, **method**: string, **loginState**: string, **externalUrl**: string/null, **lastTrackingJobId**: string/null, **lastTrackingState**: JobState/null, **lastTrackingScheduledAt**: string/null, **lastTrackingSuccessAt**: string/null, **nextTrackingScheduledAt**: string/null, **skipReason**: string/null, **nextUploadScheduledAt**: string/null |
| RunnerLoginState | **connectionId**: string/null, **supplierConnectionId**: string/null, **state**: string, **checkedAt**: string/null |

### 입력 원본 고정

| 지정 커밋 파일 | 내용 SHA-256 |
| --- | --- |
| PROJECT.md | 9d99fc3ce9c03c0262be005e1521490615482a712cd984f0f9319dc79dd98aff |
| wiki/index.md | 2054f25ef7e5e1556707cf0bc77e3f6ecbabc3240f18d63b8e962bf3877fb40e |
| docs/CORE_VALUE.md | 1ca43f3ca778011d1edf65fa571323d06d132ebb125c8211e869d7df0ab75e1c |
| docs/FUNCTIONAL.md | eeb117742bbfac0627d04a007ae3d02e8328e2ae3d1bd7818696767f94f3b958 |
| docs/SERVICE_SPEC.md | 5ffa6a48ebd2098588771e6ad352efa38ef21d56690b60148bc40a22c4ec26d3 |
| docs/planning/index.json | fc4b99a4e253a0a82f22c47dcf51b63c108fa9cd2ef5ffd159a659f973786175 |
| docs/adr/ADR-0001-runtime.md | c26edf7ad244b5e7e1e95830d7c5af37b9b3f07e388827d379addcc3ced398cf |
| docs/adr/ADR-0003-runtime-ai-revision.md | d17755b1ba61729a322dbe34e29440ad6d5eeeee2b8636639b8d1788fc2689ab |
| docs/adr/ADR-0004-subscription-ai-runner.md | ae65b459ffc6455cf2d21f636b33bd8e3513f3874cca65229bf89c737879955c |
| docs/research/TOSS_AND_PRODUCT_SYNC.md | 6f53a27853a370e384471b91b0161ec700b7c2e8ab2128be7d84501a650979d9 |
| docs/research/CHANNEL_INTEGRATION.md | 0eae199da1da74c83bd440a781834bb00fd9d1b721efbb510159744b116b905b |

## 13. 검증·핵심 가치 확인

2026-12-13 18:40 KST · **로컬 계약 검증 통과**. TECH_REVIEW·TECH_SPEC의 지정 변경판, SCR-11과 BR-016 보강 판을 기준으로 대조했다.

- OpenAPI 3.1 문법 검사 결과는 docs/contracts/openapi.yaml: OK다. YAML 중복 키 0건, 내부 참조 1,856개, 고유 operationId 149개, 화면 13개, 공용 schema 134개, 기획 전이 참조 150개를 확인했다.
- 기존 경계 검사를 draft.3 필드명으로 갱신하고 입력 사례 79개를 확인했다. 첫 가입 동의 요청의 필수 필드·선택 생략, 탈퇴 접수의 테넌트 필드 차단, 카카오 식별자의 문자열 보존, 제거한 WSS 신호와 옛 임대 필드 거절, 업무 창 경고 응답 형식을 포함한다. x-known-gaps의 링크 9개가 각각 §11의 해당 항목을 가리키는지 검사했다.
- 422 동일 시각 판정, 필수 미동의 시 가입 대기 유지, 웹훅 후 실행기 회수와 실제 카카오 연결 해제는 operation의 계약을 대조했다. HTTP 서버·DB·카카오 실호출은 구현 단계에서 검증한다.

핵심 가치 점검: 시작점 상품(listProducts)·계층 Product→SalesOption→Listing·모든 주문/예외/차수의 상품 맥락·본 자리 행동·판매처/공급처는 필터/묶기·미상 값 null/마지막 확인 시각·미연결 공개·공급처 일괄 전송 유지를 계약에 반영했다. 차액은 salesLessSupplyCost로 수수료/배송비 전임을 설명하고 이익/마진이라고 표시하지 않는다. 순이익/분석 API는 없다. 위 점검은 계약 대조이며 렌더 품질이나 실제 업무 완료 검증은 아니다.
