# AUTH-1/T277-37 계정 저장 변경 한 장 — 개발 인수판

출처: 전용 워크트리 `tom783/T277-34-account-lifecycle` · 지정 main `f55ea11f0f5e6fde0c8b4c1789e66b52ac0c90e8` · 설계 d151726/R61 · 새 `20261214063000_auth_lifecycle.sql` 개발판. 로컬 최종 V2는 실행했고 동일 head CI/검수/main 반영은 별도다. AUTH-1 준비 완료 인계가 아니다.

| 변경 | DB 보장 / 소비자가 인수할 것 |
| --- | --- |
| 세션 종류 | signup(판매자 없음)/reconsent(기존 판매자·일반 권한 없음)/owner. user·연결/generation·원인·발급/만료·hash는 불변. 원인 login_transaction/signup_receipt/reconsent_receipt 중 하나 |
| 새 발급 상한 | OIDC10분, signup/reconsent15분, owner12시간 이내. 한 서버 사건 시각에서 issued/expires를 계산. 활동/재확인으로 연장하지 않음. OIDC는 pending→exchanging 단일 소비→검증 성공 결과 세션/같은 user로 completed |
| 배포 fence | auth_consent_snapshots/head는 버전·본문 digest/manifest digest만 수용. 본문은 배포 snapshot 단일 원본. owner의 so_activate_consent_snapshot만 활성화, auth/app 직접 DML·임의 활성화 금지. 시작 전 SQL/digest 인수는 runbook |
| 요청 문맥 | BE가 사용자 요청의 검증된 user/seller·거래 state/cookie hash·app.consent_manifest_digest를 transaction-local로 전달. 잠금 user→연결→세션→fence 공유, 활성화는 head 배타만. CSRF/Origin·토큰 검증/외부 진위는 BE |
| 첫 가입 | 기존 signup receipt user namespace·세 판/값·세 agree/decline 유지. 성공의 seller/owner/교체/결과 원자성. 선택 생략=false. 미동의422·낡은 판409 분리 |
| 기존 재동의 | reconsent_command_receipts, 두 필수판/boolean·별도 source/FK/namespace. 선택 뉴스·가입 완료 시각·기존 seller 변경0. R63: 값별 true=agree/false=decline. 혼합은 두 사건+422/권한0, 새 receipt true/true 성공. 이전 agree를 withdraw로 바꾸지 않음 |
| 제한 재확인 | so_confirm_consent_receipt는 같은 source/user/operation/key/digest 기존 receipt만. 원 TTL/회수·현재 필수판/종료 재검사. 안전 결과 참조만, 새 세션/쿠키/CSRF 복원0. 문서 읽기/로그아웃은 교체 proof 불가 |
| 첫 종료 | users.first_effective_closure_request_id·closure accepted_at/due가 서버 최초 유효 접수의 불변 참조. T+720시간, 요청/회수 완료/재시작으로 이동0. 세션·귀속 거래 회수/신규 인수 차단과 원자화 |
| 종료 재처리 | so_claim_closure_attempt/so_finish_closure_attempt/so_complete_account_closure는 같은 user/연결 판/현재 sequence CAS만. auth의 직접 단계 UPDATE 금지. provider·기기·원장 근거를 BE가 확인하고 제한 함수로 반영 |
| callback | auth의 기본 INSERT는 ambiguous만, assignment/검증 열 쓰기 권한 없음. 고정 verification_revision은 격리 검증용 synthetic_fixture_v1뿐이며 owner/verify DB에서만 합성 assigned 시험. 실제 카카오 대조 전 배정 실행 경로 없음 |
| 재가입 | 전체 파기55000과 실제 증거 전 재가입 차단 유지. auth_subject UNIQUE 유지. T277-27/29·외부 원장 종료/물리 잔존 전 해제/영구 식별자 장부 없음 |

최종 로컬 source는 a8abc3f이며 두 번째 V2의26명령이 모두 exit0이다. 실제 두 세션·upgrade/불명T·TTL/소속·R62 변이/격리·R63 혼합·R64 seller admission과 BE16/16을 포함한다. 첫 V2 뒤 직접 쓰기 누락/실패와 수정 source는 검증 기록에 구분했다. 전체 코드 SHA는 evidence/T277-34-g11-final-source.json에 고정한다. HTTP G11 기능/실제 카카오·운영·전체 파기/백업/물리 잔존·브라우저는 미실행이다.

## BE fixture 인수 이력(R57 방식)

[실제 실패 로그](evidence/T277-34-g11-auth-v1-03.log)의 ci:integration은 `packages/server/test/pg-fixture.ts:53`에서 OIDC1시간이 새10분 상한에 거부되어 suite setup이 실패했고 16건은 실행되지 않았다. DB 작성자는 이 파일/앱/BE 코드를 수정하지 않았다.

풀스택 독립 commit ff386d5는 아래 조건을 충족하도록 수정했고 원 author 보존 cherry-pick은0d02711이다. 이후 user 문맥의 실패는 R64에서 DB admission seller 경계로 수정했다. 아래는 인수한 fixture의 조건 이력이다.

- 새 fixture DB에 본문 없는 **합성** manifest/문서판을 승인 활성화 함수로 설정하고 setup 쓰기의 `app.consent_manifest_digest`를 같은 값으로 전달한다. 실제 약관/운영 키를 넣지 않는다.
- OIDC issued/expires를 같은 시각 기준10분 이내로 생성하고, 단일 소비 후 verified user·completed/result session 귀속까지 같은 transaction으로 완결한다. 세션 원인/FK·연결 판은 새 guard를 그대로 소비한다.
- owner는 기존 user/seller·현재 필수판 agree와 결합한다. 기존1시간 owner fixture는12시간 상한 이내이므로 임의로 TTL을 늘릴 필요 없다. 제약/트리거 비활성화·G11 revision NULL·legacy row 위장으로 통과시키지 않는다.
- G11 실제 타입/목적·권한을 낮추지 않고 기존16건을 재실행한다. 직접 외부 호출/앱 서비스 기능은 이 fixture 수정으로 구현된 것으로 보지 않는다.

## R64 seller background와 사용자 요청의 경계

- background admission은 검증 seller 문맥/RLS와 users 내부 FOR SHARE를 사용한다. app.user_id=NULL인 정상 seller worker/기기를 허용하며 owner actor로 위장하지 않는다. 다른 seller·종료·ambiguous는 차단한다. 정상 SHARE끼리는 호환, 종료 FOR UPDATE와 직렬화한다.
- 사용자 요청의 user→연결→세션→fence 잠금과 so_auth_lock_user의 user 검사는 유지한다. owner 세션 요청의 일반 BE principal 정합화는 T277-37 별도 배정이며 G11의 BE helper 변경으로 우회하지 않는다.
- T277-40 독립 fixture ff386d5는 pg-fixture.ts 한 파일만 author를 보존해 인수한다. 원 보고는 실제16건 실행·15통과/1실패(skip0)이며 그 실패는 R64가 DB admission 경계에서 수정하도록 판정했다. 합쳐진 source의 실제16건 결과를 별도 기록하며 과거 실패를 성공으로 재분류하지 않는다.

독립 fixture ff386d5의 author 보존 인수는0d02711이다. consumer-v1-01의 합산 실제 source에서 기존 테스트 본문을 수정하지 않고 BE16/16·skip0·exit0을 확인했다. 과거 setup 실패16건 skipped와 외부 작업자의15/16 결과는 해당 source의 실패 이력으로 유지한다. 최종 V2/동일 head CI는 별도다.

## PR37 후속 인수(T277-36/R67)

세 시험 공백은 G11-INBOX-GENERATION-CAS·G11-LOCK-OTHER-USER·G11-CLOSURE-USER-IMMUTABLE(첫 종료 참조 NULL 복귀/현재 연결 변경)로 명명하고 실제 PG의 표적 변이와 대조한다. [T277-36 검증 기록](T277-36-supply-cost-verification.md)이 현재 실행 근거이며 과거12변이9검출을 소급 변경하지 않는다.
운영 LOGIN NOINHERIT·SET LOCAL ROLE과 owner 배포 신원 예외, checksum의 file/sha256 배열 소비는 [runbook 후속](T277-34-auth-runbook.md#pr37-후속-인수t277-36r67)에 명시한다.
BE auth.ts→so_assert_auth_access·owner 요청 principal 및 지문 헤더 전환은 T277-37/AUTH-1이며 DB 작성자가 BE를 수정하지 않는다. 공급가 원 결과 참조 보존은 MAP-3 소비자 작업 인수 조건이다.
