출처: 고정 main f45d5d62a0105583c4fa93aabc37bb8c6fb49008·B/C 승인 API draft.5 e98b253d1a7473da973f60f2aeb9c08e7357ab33·R42~54/PR24·27·DB draft.7 §12. 이 문서는 DevOps 인계이며 운영 실행 승인이 아니다.

# T277-17 1차 DB 실행·중단·복구

대상은 `20261214021000_g09_core.sql` 하나다. 기존 초기/보안/보관3개 checksum은 [입력/검증](T277-17-core-verification.md)에 고정하며 과거 파일을 편집하지 않는다. 운영·공유 DB는 이 워커가 실행하지 않았다. 역할/서비스 신원·비밀/키·CI 변경은 각 DevOps/BE 소유다.

## 적용 전

승인 환경·DB 이름·PG17 exact minor·실제 적용 history와 PR head/checksum을 확인한다. 수신 URL/자격/PII는 로그에 출력하지 않는다. `db:status`로 선행3개를 확인하고 `scripts/preflight-g09.sql`을 읽기 전용 권한/승인 범위에서 실행해 현재 플랫폼 중복·종결/취소 원 사건 위반·cleanup→app membership이0인지 확인한다. 1건 이상이면 **적용하지 않고 원 기록/소유자를 조사**한다. 연락처 참조/확인 규칙·legacy 방식/Job 입력은 불명 값을 추정 채우지 않는다. migration 자체도 unique/preflight 위반 시 transaction 전체를 중단한다.

신규 writer는 DB draft.7의 실제 타입/함수 입력을 먼저 소비해야 한다. 배포는 신규 선점 정지·진행 drain→승인된 migrate→같은 판 web/worker 전환→health/자료 확인 순서다. AccessExclusive DDL과 FK/index/사전 조사 비용이 있으며 lock_timeout5초·statement_timeout60초다. 합성 소규모 실행 시간은 운영 규모/무중단 보장이 아니다. 대기/timeout/위반이면 전체 transaction rollback과 선행3개 history 보존을 확인하고 원인/재개 판을 고정한다.

cleanup runtime 로그인은 cleanup만 상속/SET ROLE 가능하고 app/owner/admin capability는 없어야 한다. 같은 로그인에 app을 함께 주면 기능 개방을 차단한다. GUC의 seller/user/role 문자열은 수동 권한이 아니다. 신규 앱 수동 호출은 `so_discard_intake_manual(uuid)`, 기존 `so_discard_intake(uuid,text)`는 auto/payment 전용이다. worker의 supplier_contacts는 기존 connector 역할·seller RLS로만 접근하고 web에는 키·암호문·contact_ref를 전달하지 않는다.

## 소비자 전환

| 소비자 | 필수 계약/호환 |
| --- | --- |
| 공통 일정 PUT | 전체 root 정렬/CAS→`so_write_schedule_settings` 공통 필드+배열 **1회 호출**→포함 연결만 명시 변경→event/receipt/outbox commit. 어느 충돌이든 전체 rollback. 공통/slot 직접 app DML은 금지. NULL ID/expected0은 최초 명시 생성 |
| 상품/옵션/판매/주문/공급처/연결 | 상태 version과 mutation_revision 구분. 기존 receipt 재인가·재생이 CAS보다 먼저. 누락428/충돌412·안전 정수 codec·실제 GET validator는 BE/API. 모든 관련 root를 고정 종류/UUID 순으로 선잠금하고 deadlock은 전체 rollback/retry |
| 신규8종 Job/attempt | Job+같은 transaction의 typed snapshot/필터/대상을 enqueue. 같은 inputRevision/최초 예정 시각/정책/절대 한계 유지. 새 attempt는 그 입력 FK. 범위/targetId/양식/파일·결과 unknown·checkpoint의 BE 소비 검수 필요 |
| legacy Job/명령/플랫폼 | 새 입력/발급 순서/방식을 추정하지 않음. 입력 미상 Job은 인수/종결하지 않고 담당자가 원 생성 기록/정리 방침을 확인. 옛 명령은 새 점검 순서가 없어 최신 보고에 쓰지 않음. 방식 미상/수동/과거 공급처 연결은 자동 임대 차단 |
| 취소완료/발송완료 writer | 현재 유효 이행·claim·사건·원 시각과 typed 출처를 같은 transaction에 확정. 신규 최초 취소는 PR27의 판매처 시각 우선/없으면 확인 수집 시각. 보관 NULL 보류/현재 migration 시각 backfill 없음 |
| 연락처 | 기존 opaque contact_ref 호환 원본과 신규 worker 암호문 write/resolve 책임을 BE가 명시. DB는 기존 NOT NULL 참조를 변환하지 않음. 현재 대표/세션/tenant 재인가·내부 서비스 인증/복호화·no-store·필수 투영 실패503은 실제 PO-1 통합에서 검증 |

새 DB 제약을 소비하지 못하는 구 writer를 켜 둔 채 rollout하지 않는다. 기존 F-1 `packages/server/test/foundation.integration.test.ts`의 order.collect 합성 enqueue는 풀스택 원본 b60b521을 author 보존 수용한211c79b에서 같은 transaction의 입력 snapshot을 공급하도록 전환했고 최종 BE16/16으로 영향 검증했다. 이 시험 fixture의 성공은 실제 신규 enqueue 소비자/F-2의 구현 완료가 아니다. DB worker는 앱/BE 파일을 직접 재작성하거나 제약을 낮추지 않았다.

## 적용·검증 명령 경계

승인 환경에서 DevOps가 target을 주입한 뒤 `pnpm --filter @sellerorder/db db:status`, `db:migrate`, `db:schema:check`, `db:types:check`를 실행한다. 운영 DB에 `db:prepare:isolated`·fixture/검증 suite·reset/seed를 실행하지 않는다. 로컬/CI V2는 별도의 빈 PG17+TCP 없음+/tmp socket·sellerorder_verify* DB·DB_VERIFY_ISOLATED=1에서만 한다. [검증 기록](T277-17-core-verification.md)의 명령/도구/입력/미실행을 소비한다.

확인할 결과는 migration history4개·기존3개 checksum 불변·schema/ACL/type drift0, 새89개 업무 테이블 RLS/FORCE RLS, app의 연락처 SELECT/직접 공통 DML/수동 cleanup 우회 거부, 실제 FK OID/동작 보존·미도래/공유 closure55000, 신규 입력/원 사건 완결성이다. HTTP/암호화/외부 API/객체/백업 동작은 DB 시험으로 대신하지 않는다.

## 중단·roll-forward

적용 전/중 timeout·위반·예상 밖 revision/역할이면 신규 writer/선점을 닫고 transaction 실패와 history 미전진을 보존한다. 잘못된 행을 지우거나 NULL을 now로 채워 다음 실행을 통과시키지 않는다. 이미 성공한 새 판의 down은 항상55000이며 이전 세 파일의 down/수정으로 되돌리지 않는다.

적용 뒤 문제는 writer를 중단하고 마지막 정상 head·history·비민감 대상 ID/코드·영향 건수를 수집한 뒤 승인 후속 migration으로 roll-forward한다. 원 사건·연락처·입력을 추정 재작성하지 않는다. 새 DB의 제한을 모르는 구 앱으로 단순 복귀하면 거부가 생길 수 있으므로 호환 조합을 확인한다. 백업 복원은 schema down과 다르고 T277-29의 외부 원장·회수/가림/재파기·객체/백업 잔존 상한 검수가 필요하다.

**공개 전체 기록/계정 파기는 계속55000**이다. R49-1/2 수정이 T277-27 공유 분리/최소 증거 종료를 개방하지 않는다. R49-5의 timezone/IMMUTABLE은 관찰만, CI 연결은 DevOps 소유다. 17 1차→34→36→35, T277-39 공급가 응답,27/29 보류 및 실제 전체 파기 증거 전 재가입 차단을 유지한다.
