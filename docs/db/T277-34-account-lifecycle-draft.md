# T277-34 계정 종료·재동의 저장 계약 독립 초안

> 출처: `/Users/hellground/orca/workspaces/sellerOrder/T277-34-account-lifecycle` · 브랜치 `tom783/T277-34-account-lifecycle` · 착수 HEAD `1eaf46edeb1f29a428b4443dfa199961bb9117b7`(깨끗함) · 관찰 2026-12-14 00:38 KST · 작성 데이터베이스 설계 Codex 워커 · 원장 T277-34 / 조정자 항목 301.
> **미승인 독립 대조·제안 문서다.** R41이 요구한 기획 #19와 API draft.4의 두 main 병합 커밋은 아직 지정되지 않았다. R38·R39 전문도 확인하지 못했다. 이 문서는 DB 계약 승인·모듈 구현 허용·V2 통과의 근거가 아니다.

## 1. 입력 판·확인 범위

### 1.1 승인 상태와 재현 출처

| 입력 | 실제 읽은 판·상태 | 이번 문서에서의 용도 |
| --- | --- | --- |
| [DB draft.6 지정판](https://github.com/tom783/sellerOrder/blob/982de666a3dab4eadb1359fc77346ab7619ed9f0/docs/contracts/DB.md) | `982de666a3dab4eadb1359fc77346ab7619ed9f0` · §3.1·3.6·4·6.5·6.6·9·10.4·11.2.2-e | 지정된 **기존 저장 계약** 기준. 후보 기획/API의 승인까지 대신하지 않음 |
| [기획 PR #19](https://github.com/tom783/sellerOrder/pull/19) | `gh pr view/diff`로 OPEN, head `022d23beb459d42a013b16febc00b9b7d72b5d72`, mergeCommit 없음 확인 · 브랜치 `plan/r38-supply-account` | SCR-11의 계정 종료·재동의와 BR-009/DEC-035 후보 의미 대조. 최신 head를 승인 판으로 사용하지 않음 |
| API draft.4 지정판 | PR·병합 커밋·승인 판 **미지정** | 미확인. 아래 API 의미는 관찰한 draft.3와 작업 지시의 요구를 구별해 적음 |
| 지정 API 참고 워크트리 | `/Users/hellground/orca/workspaces/sellerOrder/T277-18-API-draft-4` · 브랜치 `tom783/T277-18-API-draft-4` · clean HEAD `1eaf46edeb1f29a428b4443dfa199961bb9117b7` | 관찰한 [API.md](https://github.com/tom783/sellerOrder/blob/1eaf46edeb1f29a428b4443dfa199961bb9117b7/docs/contracts/API.md)·[openapi.yaml](https://github.com/tom783/sellerOrder/blob/1eaf46edeb1f29a428b4443dfa199961bb9117b7/docs/contracts/openapi.yaml)은 둘 다 `0.1.0-draft.3`. 이 경로명만으로 draft.4를 읽었다고 판정하지 않음 |
| R38·R39·R41 | `work show T277-34/T277-18` 및 `work asks --all` | R41의 전문 지정 사실은 작업 지시에 있음. CLI 출력은 질문/답 일부만 보여 주므로 **R38·R39 원문과 지정 입력 사이 미확인** 유지. 전문을 추정하거나 별도 원장 내부 파일로 우회하지 않음 |
| 선행/접점 카드 | `work show T277-26/T277-27/T277-17` | 범위와 직렬 순서 확인만 함. 실행 중인 T277-26·17의 산출물을 이번 입력으로 소비하지 않음 |
| 물리 기준 | 착수 HEAD의 `packages/db/migrations` 두 파일·인증/종료 제약, README·package.json·검증 스크립트·[기존 runbook](first-migration-runbook.md) | 기존 계약과 실제 파일의 차이 확인. DB에 접속하거나 과거 시험을 이번 결과로 재사용하지 않음 |
| 프로젝트 지침 | [PROJECT](../../PROJECT.md), [위키 목차](../../wiki/index.md), [핵심 가치](../CORE_VALUE.md), AGENTS.md | 수정 경계와 상품/판매자 소유 원칙 확인 |

읽은 고정 git 객체의 파일 SHA-256은 다음과 같다. 기획 후보와 API 관찰판은 승인 입력으로 격상하지 않는다.

| 판 | 파일 | SHA-256 |
| --- | --- | --- |
| DB `982de666` | `docs/contracts/DB.md` | `3d47bace18f4c69c4d8b2abdde99afee6df921e1f9083ca67126135bf4cfaa68` |
| 기획 `022d23be` | `docs/SERVICE_SPEC.md` | `0539aefb5ea84fcf77f9a19cf7842c05fa2d0aef26ad7b0c54cfbefee1969bb3` |
| 기획 `022d23be` | `docs/planning/index.json` | `9b4ef85f11213b4219bac51a02faa362eca415ffcf5be70813ab43d854d08e6b` |
| 기획 `022d23be` | `wiki/decisions.md` | `3eedbec2daffb66dc60621c53954071cc2188981401199e7c0ef2658f0675172` |
| API 관찰 `1eaf46ed` | `docs/contracts/API.md` | `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd` |
| API 관찰 `1eaf46ed` | `docs/contracts/openapi.yaml` | `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b` |
| 물리 `1eaf46ed` | `packages/db/migrations/20261213133000_initial.sql` | `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939` |
| 물리 `1eaf46ed` | `packages/db/migrations/20261213140000_snapshot_context_and_function_defaults.sql` | `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da` |
| 도구 `1eaf46ed` | `packages/db/scripts/verify-migrations.ts` | `45a5406166bac78ae1d5e0fed460504cf937913a8fa7fc8b756108ef66ca8091` |
| 도구 `1eaf46ed` | `packages/db/package.json` | `ff38e4f5ebe12ae9c4bcb5189cc1d832ca451c7e86cd430cba7ac6dd03f77194` |

재현은 이 워크트리에서 `git show <전체 커밋>:<파일>`의 바이트에 `shasum -a 256`을 적용한다. API 참고 워크트리의 `git status --short --branch`, `git log -1`과 파일 판 표기도 확인했다. 후보 기획의 계정 종료 의미는 SERVICE_SPEC SCR-11 본문에 있고, planning의 이번 변경은 다른 기능의 전이 보강과 SERVICE_SPEC hash다. **계정 종료 전이 ID나 수용 사례가 추가됐다고 주장하지 않는다.** DEC-035의 기간 원문은 같은 후보 SERVICE_SPEC BR-009 및 DB 지정판 §9에 있다.

### 1.2 허용 범위와 후속 착수 조건

이번 변경은 이 새 문서 하나다. DB.md·schema/DDL/migration/SQL/검증 파일·다른 봇 소유 문서와 원본 체크아웃은 수정하지 않는다. 앱·DB 실행, 의존성 설치, push·PR·병합·배포·운영 변경, 원장 카드 등록/종료는 수행하지 않는다.

공유 DB의 통합 순서는 **T277-26 → T277-17 1차(G09-A·B·C·H) → T277-34(AUTH-1) → T277-36 → T277-35**다. 정식 계약 반영은 개발 총괄이 T277-34 메모에 기획 #19의 main 병합 커밋과 API draft.4 PR의 main 병합 커밋을 모두 지정한 뒤다. 그때 선행 migration의 실제 최종 revision/checksum을 다시 인수하고 이 초안과 차이를 재검토한다.

## 2. 대조 결과와 발급 판단

기획 후보 SCR-11은 서비스 탈퇴·서비스 카카오 연결 끊기·현재 연결 귀속이 확실한 공급자 해제를 모두 같은 탈퇴로 다룬다. 첫 유효 접수부터 30일이며 회수 완료 시각이 기준이 아니다. 처리 중 재가입/재연결·탈퇴 철회는 없고, 전체 파기 뒤 같은 카카오 계정으로 **새 가입**한다. 개정된 필수 문서는 기존 판매자가 다음 로그인 때 다시 동의해야 한다. 이는 **후보 원문 대조 사실**이며 R41의 승인 입력 고정은 아직 남았다.

| 상황 | 제안하는 발급/사용 경계 | 기존 구조와 빠진 부분 |
| --- | --- | --- |
| 신원 미확정 로그인 시작 | user/seller에 임의 결합하지 않은 OIDC 거래만 발급. 거래 쿠키·state·nonce hash를 한 거래에 고정 | 거래 테이블·hash·RLS 있음. 정확 TTL·발급 snapshot 불변/최종 경합 시험은 후속 |
| 유효 OIDC 성공·가입 미완료·현재 연결 유효·종료 없음 | 가입 제한 문맥만. seller 없는 `signup`으로 동의 처리 | 현재 `signup` 구조 재사용. 필수 false면 seller/owner 생성 0 |
| 기존 가입자·현재 필수 판 agree 충족·종료 없음 | 기존 user/seller에 새 owner 발급 | 현재 guard는 최신 **action**만 세고 활성 **판**을 검사하지 않음 |
| 기존 가입자·개정 필수 판 미충족 | 재동의 전용 제한 문맥만. 기존 seller는 유지하되 업무 권한 부여 0 | `signup`은 완료 user에게 금지되므로 재사용 불가. 별도 종류/receipt 필요 |
| 제한 문맥에서 필수 미동의 또는 낡은 판 제출 | 거절/동의 사건의 승인된 분기만 기록. 가입/owner 발급·업무 변경 0 | 최초 가입 false와 기존 회원 미동의의 결과를 혼용하지 않아야 함 |
| 가입/재동의 성공 뒤 응답 유실 | 유효한 원 proof 또는 같은 user의 현재 허용 인증으로 **기존 동일 접수만** 재확인. 쿠키 유실은 새 OIDC | 새 키/달라진 digest/새 권한 발급은 재생 아님. API draft.4 인증 허용표 미확인 |
| 첫 유효 종료 접수 또는 기왕 종료/귀속 불명 차단 | owner/signup/재동의·기존 receipt 재확인·기기 등록·새 선점 차단. 유효 진행 쓰기의 확인 drain만 별도 | 신원 미확정 OIDC는 소비 후 sub 확인 시 재검사. 아직 시작하지 않은 익명 거래까지 user 거래로 추정하지 않음 |
| T+30일 도래, 전체 파기 증거 미완료/실패 | 신규 user/seller/연결·세션 발급 0 | 기한 도래·closure completed·user 행 없음은 전체 파기 증거가 아님 |
| 기한 도래 + T277-27의 최종 증거/콜백 귀속 계약 충족 | 새 user/seller/연결/동의 이력으로 첫 가입. 옛 ID·seller·동의·receipt·자격 재사용 0 | 이 허용 경로는 현재 **차단**. 증거 형식/소비/원장 종료가 미수렴 |

기존 owner 세션을 문서 게시 순간 전부 강제 종료하는 정책은 SCR-11의 “다음 로그인”에서 도출하지 않는다. 새 로그인/가입·재동의 성공의 현재 판 검사는 필요하지만, 이미 발급된 owner의 개정 후 사용 범위와 오류 투영은 지정 API 판에서 확인할 항목이다. 미확인을 즉시 전 세션 회수 또는 무제한 계속 사용으로 확정하지 않는다.

## 3. G11-A — 제한 접수 재확인·로그아웃

**기획·API 의미:** 최초 가입의 필수2/선택1은 유지한다. API draft.3 §3/`submitSignupConsents`의 security는 SignupSession+SignupCsrf뿐이고 성공 시 대기 세션 폐기다. DB 지정판 §6.5는 교체된 source signup proof와 현재 owner의 **동일 기존 receipt 확인**을 허용한다. 로그아웃은 API/DB §6.5의 owner 전용이고, DB §3.5 뒤 일반 문장과 차이가 있다. draft.4가 이 불일치를 어떻게 해소했는지는 미확인이다.

**현재 저장 모델:** `signup_command_receipts`의 UNIQUE(user,operation,key), 세 판/값·digest, source/result 복합 FK, `seller_sessions.replaced_at/replaced_by_session_id`, source별 session UNIQUE, `so_signup_receipt_guard`의 원자 교체 검사가 있다. 그러나 receipt의 요청·완료 결과 불변 guard, 제한 재확인 전용 권한 함수, 정확 proof TTL은 이 물리 기준에서 확인되지 않는다.

**빠진 불변식과 최소 제안:**

| 저장/조회 경계 | DB가 보장할 것(후속 제안) | BE 트랜잭션·인증 책임 |
| --- | --- | --- |
| 최초 접수 identity | user/operation/key·digest·원 source session·제출 판/값·received_at은 생성 뒤 불변. terminal 결과 참조도 덮어쓰지 않음 | 정규화 후 동일 키 선점. UNIQUE 경쟁은 기존 접수를 다시 읽고 같은 digest면 재확인, 다르면 지정 API의 충돌 응답 |
| 교체된 proof | 같은 user의 원 source와 원 receipt를 복합 FK/제한 조회로 묶음. 원 `expires_at`·명시 회수·종료 차단을 검사 | 원 쿠키/CSRF/Origin 검증 후 지정 함수만 호출. 기존 접수 확인 허용을 일반 세션/새 동의 권한으로 확대하지 않음 |
| 현재 owner의 확인 | 같은 user·기존 접수에 한정하고 현재 접근 차단을 재검사 | API가 허용한 인증으로만 요청. 타 user/seller는 결과 존재도 노출하지 않음 |
| 확인 결과 | 저장된 안전 결과 참조만 반환. 새 session row/hash·seller·동의 사건·쿠키 원문 복원 0 | 현재 활성 판·필수 동의·연결·종료를 검사한 뒤 안전 결과를 투영. 재확인 자체가 새 owner 자격을 발급하지 않음 |
| 로그아웃 | 현재 owner의 회수 시각 단조화. signup/재동의 일반 로그아웃을 새로 허용하지 않음 | 쿠키 만료·현재 세션 회수. 카카오 해제/기기 회수·다른 세션 일괄 회수로 바꾸지 않음 |

성공 접수는 과거 사실이다. 이후 필수 판 교체/회수/종료 때도 과거 결과가 “현재 다시 사용 가능”을 뜻하지 않는다. 재검사 실패 시 기존 성공 receipt를 rejected로 덮어쓰지 않고 현재 거절 응답을 낸다. 특정 HTTP 코드·이름은 미확인 draft.4 대신 만들지 않는다.

**PG17 시험/성공 기준:** §9 P03·P04·P06·P07. 동일 요청 병렬 접수는 receipt/동의/결과 session 각 한 묶음, 다른 digest는 효과 0, 교체 proof로 새 키는 거부, 원 만료 정각·명시 회수·탈퇴 뒤 재확인은 거부, 판 교체 뒤 옛 성공 재확인은 owner 추가 발급 0이어야 한다. 실제 시험은 미실행이다.

## 4. G11-B — 활성 판 제공·판 교체 경합

**기획·API 의미:** 후보 SCR-11의 문서 개정은 자동 동의가 아니다. 관찰 API는 가입 화면에 서버 현재 판 제공을 약속하지만 `getSession`은 owner 전용이고 Session에 판 필드가 없다. signup/재동의가 읽는 경로와 draft.4 표현을 아직 확인하지 못했다.

**현재 모델:** receipt/동의 사건에는 **제출 당시 판**이 있다. 활성 문서 registry는 없으며 `so_signup_guard`/`so_session_guard`는 최신 action=agree만 검사한다. 과거 동의의 판을 활성 판으로 간주하면 개정 미동의 기존 user도 owner를 받을 수 있는 설계 공백이 있다. 이를 실제 재현된 결함으로 보고하지는 않는다.

**최소 저장 후보:** 문서 본문 CMS를 만들지 않고 `consent_policy_sets`(불변 revision·terms/privacy/news 각 version·승인 입력 참조)와 단일 `consent_policy_head`(현재 revision FK)만 둔다. 열/테이블명은 제안이다. 해당 판이 가리키는 본문은 API/기획의 소유 자원이며 사용자 요청이 head를 바꾸지 못한다. 승인 원본이 배포 manifest로 지정되면 동등한 불변 revision/원자 교체·DB guard 계약을 먼저 대조하고 중복 원본을 만들지 않는다. 현재는 그 원본 배치 자체가 미수렴이다.

| 필요한 보장 | DB 제안 | BE/게시 책임 |
| --- | --- | --- |
| 판 원본 하나 | 불변 판 묶음 + 현재 포인터, 같은 version의 다른 의미 덮어쓰기 금지 | 승인 본문·판·노출 경로가 같은 배포 입력임을 확인. 약관 본문 출시 전 오너 확인은 별도 |
| 표시와 제출의 연관 | 제한 문맥/receipt에 표시한 revision과 제출 판을 고정. 필수 판이 현재와 다르면 owner/가입 완료를 거부 | 409 등 지정 API의 최신 판 재표시. 새 판 동의는 새로운 사용자 행동/새 키이며 기존 키의 digest를 바꾸지 않음 |
| 활성화와 동의 CAS | 판 head 공유 잠금 → user 잠금 → 연결/제한 문맥 → receipt 순서. 활성화는 같은 head 배타 잠금으로 직렬화 | 활성화가 user를 역순 잠그지 않도록 설계. 기다린 뒤 fresh DB 시각과 판을 다시 읽음 |
| 두 요청의 순서 | 가입/재동의가 먼저 commit하면 그 시점 판 동의만 사실로 남음. 활성화가 먼저 commit하면 옛 제출은 실패 | commit 뒤 새 판 게시가 과거 동의 사실을 바꾸지 않음. 이후 로그인 시 새 판 미충족으로 분기 |
| 거절 기록 | 낡은 판 rejected receipt는 제출 판/값만 보존, 새 유효 agree·완료·session 생성 0 | 거절을 예외 rollback으로 잊지 않고 승인된 분기에서 기록. 미동의와 판 충돌의 사건 저장 차이를 유지 |

타 행·현재 판·권한은 단일 CHECK로 보장할 수 없으므로 FK/UNIQUE와 제한 쓰기/전이 guard 및 같은 잠금 규약을 조합한다. 행 잠금은 트랜잭션 종료까지 유지되므로 짧은 DB 작업으로 한정하고 문서/외부 HTTP를 잠금 안에서 가져오지 않는다. 기술 근거는 [PG17 제약](https://www.postgresql.org/docs/17/ddl-constraints.html)과 [명시 잠금](https://www.postgresql.org/docs/17/explicit-locking.html)이며, 이 문서 대조가 엔진 실행 증거는 아니다.

**PG17 시험/성공 기준:** P05·P06·P08. 활성화와 제출의 두 연결 경합에서 위 두 결과만 허용하고, 낡은 판으로 새 owner 발급 0, 자동 동의 사건 0, 기존 기록 덮어쓰기 0이어야 한다. 표시 경로/본문의 실제 HTTP 검증은 BE/API 담당이다.

## 5. G11-C — TTL·재동의 전용 문맥·전체 파기 뒤 신규 가입

### 5.1 기술 TTL과 발급 snapshot

정확한 기술 TTL은 지정 API draft.4를 받기 전 **미확인**이다. 다음 표에 분/일 값을 발명하지 않는다. API 수치가 고정되면 발급 설정 revision과 절대 expires_at을 기록하고 DB 시각으로 검사한다. 권한 만료와 감사/FK 정리는 서로 다른 일이다.

| 대상 | 현재 구조 | 제안하는 사용/소비 한계 |
| --- | --- | --- |
| OIDC 거래/브라우저 거래 쿠키 | issued_at/expires_at·state/nonce/cookie hash·consumed_at·pending/exchanging/completed/failed | 거래와 쿠키 둘 다 유효할 때만 `pending→exchanging` 조건부 쓰기 1행. 만료 정각부터 거부. 발급 hash/app/issued/expires 불변, 소비/실패/응답 유실 뒤 되살림·연장 금지 |
| signup | user 소유, seller 없음, 원 거래 또는 가입 접수 원인 | 만료/교체/명시 회수/종료 후 신규 처리 불가. 미동의·판 충돌이 기존 만료를 늘리지 않음 |
| owner | 같은 user/seller, source 원인 XOR | 새 발급 때 현재 필수 판 agree·가입 완료·현재 연결·종료/ambiguous 차단 검사. 폐기 행 UPDATE로 재활성화 금지 |
| 재동의 제한 문맥 | 없음 | 새 OIDC에서 확인한 기존 user/seller·연결 판·표시 정책 revision·자체 만료를 가진 별도 `session_kind=reconsent` 후보. seller가 있어도 owner 권한은 없음 |
| 교체된 제한 proof | signup 교체 참조 있음 | **원 만료 전**·명시 회수 전·현재 종료 차단 없음·같은 source/기존 key/digest만 확인. 재동의의 동등 경로도 별도로 승인받음 |
| receipt/동의/closure/attempt FK 정리 | 미완료 TTL 삭제 금지, 전체 파기 상한 존재 | 권한 TTL로 결과불명·멱등 기록을 먼저 지우지 않음. 그렇다고 탈퇴 전체 파기 상한 밖 무기한 보존하지도 않음. T277-27 참조 정리/원장 종료 계약 필요 |

기존 `so_oidc_consume_guard`는 pending→exchanging 때 만료/재소비를 검사하지만 발급 hash·expires_at 등 전체 snapshot 불변을 선언하지 않는다. 이미 소비한 거래의 검증 결과/세션 귀속 변경도 차단 대상으로 추가 대조한다. 최초 소비 CAS 후 외부 코드 교환/서명·iss/aud/exp/nonce 검증은 DB 잠금 밖에서 수행하고, 결과 commit 때 user/연결/종료를 다시 검사한다. 검증 전 user가 없었다는 이유로 종료 차단을 건너뛰지 않는다. 종료 계정으로 확인되면 거래를 실패로 닫고 세션은 만들지 않는다.

### 5.2 최초 가입과 혼용하지 않는 재동의 저장

`signup_completed_at`을 NULL로 되돌리거나 기존 seller를 지운 뒤 `signup`에 넣는 방식은 배제한다. 원 가입 사실·상품/주문 소유권을 유지해야 한다. 현재 `so_session_guard`도 완료 user의 signup을 거부하므로 별도 문맥이 필요하다.

| 최소 변경 후보 | 관계·제약·권한 제안 |
| --- | --- |
| `seller_sessions`의 reconsent 종류 | signup은 seller NULL, owner/reconsent는 같은 user의 기존 seller 필수. 종류·user·seller·발급 원인·연결 판·만료 snapshot 불변. reconsent는 현재 연결/종료 차단 검사 후 발급하되 현재 필수 agree를 **발급 전제**로 요구하지 않음 |
| `reconsent_command_receipts` 별도 테이블 | user/전용 operation/key UNIQUE, source_reconsent_session_id·기존 seller·표시/검증 revision·실제 제출 항목의 판/값·digest·상태/안전 결과 참조·서버 시각. source 종류와 같은 user/seller를 복합 FK+guard로 검사. signup receipt와 키 namespace 분리 |
| 재동의 사건의 원인 | `user_consent_events.source_reconsent_receipt_id` 추가 후보. 기존 signup 원인과 동시 지정 금지. 같은 user/receipt/kind UNIQUE, 서버 수용 사건 시각/순서 유지. 기존 원인 없는 이력은 조사 후 보존 |
| 결과 owner 원인 | `reconsent_receipt_id` 후보 추가, login_transaction/signup_receipt/reconsent_receipt 중 발급 원인 하나. source별 결과 session 한 개, 같은 user/seller FK. 제한 source의 replaced_by와 결과를 원자 검증 |
| 현재 판 합격 guard | 해당 user의 종류별 최신 사건의 action과 **현재 필수 policy_version**을 모두 검사. 동의 철회/미동의·종료가 있으면 owner 불가. 같은 user 잠금으로 sequence 할당/완료 경쟁 직렬화 |
| 권한 범위 | reconsent의 현재 판 읽기/제출/승인된 기존 접수 재확인만. 업무 API·seller 신규 생성·기기 등록·권한 변경은 허용하지 않음. 일반 앱에 새 user 인증 테이블 직접 쓰기 권한을 주지 않음 |

성공 transaction은 재동의 receipt·실제 수용한 동의 사건·현재 판 합격·기존 seller 확인·새 owner·원 제한 문맥 교체를 함께 commit한다. 기존 user/seller의 생성/가입 완료 시각과 과거 사건을 재작성하지 않는다. 필수 거절이면 지정 API의 거절 기록만 남기고 제한 상태를 유지한다. 종료가 먼저 접수되면 모두 거부하고, 재동의가 먼저 끝나도 뒤따른 종료는 새 owner까지 회수한다.

**초안에서 미확정인 요청 세부:** 재동의의 정확 operationId/security·선택 문서 개정만 있는 경우·미변경 항목 재제출 여부·선택 항목 생략은 API draft.4/기획 지정판으로 확인한다. 최초 가입의 `productUpdatesAccepted` 생략=false를 재동의에 자동 적용해 과거 선택 동의를 철회하거나, 미제출 문서의 agree를 자동 추가하지 않는다. 최소 저장에는 실제 제출 항목 표시를 고정 세 종류의 명시 값으로 남겨 생략과 false를 구분할 수 있어야 한다. 임의 JSON payload나 완성 DTO/repository/service는 이 초안에서 만들지 않는다.

**PG17 시험/성공 기준:** P01~P08·P10. 기존 user/seller 수와 ID 불변, signup과 reconsent source 교차 연결 거부, 같은 UUID를 두 namespace에서 써도 상대 receipt를 읽지 않음, 같은 재동의의 사건/새 owner 한 묶음, 낡은 판·필수 false·종료 때 새 권한 0이어야 한다.

### 5.3 전체 파기 완료와 신규 계정 경계

`users.auth_subject UNIQUE`는 살아 있는 user의 중복을 막지만 과거 user의 전체 파기 완료를 증명하지 않는다. 유니크를 부분 조건으로 느슨하게 하거나 auth_subject를 임의 문자열로 바꾸어 새 user를 만드는 방법은 사용하지 않는다. 옛 user/seller/연결을 되살리는 재활성화도 새 가입과 다르다.

T277-34는 첫 효력·범위·발급 차단을 연결한다. **공유 참조 분리·최소 파기 증거·retention_steps·DB 밖 원장 종료는 T277-27** 입력이다. T277-26의 생성7일·폐기30일 및 제한된 독립 정리 경로를 “탈퇴 전부 지움 완료”로 사용하지 않는다. R35의 미해결 공유 참조/미도래 자식 흡수 차단은 그대로 인수해야 한다.

| 필요한 증거 | 완료로 인정할 수 없는 표시 | 인수 책임 |
| --- | --- | --- |
| 고정 T·T+30일·대상 user/seller/연결·정책판과 파기 실행 identity | 현재 시각이 due 이후라는 사실, 일반 closure completed_at | T277-34 계약 + T277-27 실행 범위 |
| 상품/업무·자식·receipt/event/outbox·인증/동의/닉네임/식별자/비밀 등 전체 대상의 잔존·고아 0 | user 한 행 삭제, tenant 비활성, FK 임시 해제·임의 CASCADE | DB 설계의 T277-27 계약/제한 migration |
| 공유 JSON/response_ref/행 대응 분리와 대상별 단계 성공, 부분 실패/재시도 내구 상태 | object_key=NULL, 단계 시작 표시, 성공 개수만 있는 총합 | T277-27 + BE의 실제 단계 처리 |
| 객체 모든 버전/복제·실행기 임시본·백업/PITR/export 및 복원 재파기 근거 | DB 체크 하나, 공급자 unlink 성공, 백업 설정만 존재 | 인프라/DevOps 증거를 T277-27 인수 조건과 연결 |
| DB 밖 최소 제어 원장의 복원 차단 적용 판·종료/정리·최종 증거의 수명과 조회권한 | 원장 참조 문자열 존재, 영구 sub/HMAC/tombstone 추가 | T277-27에서 승인 형식/종료 규칙 수렴 |
| 같은 sub의 새 가입과 지연된 옛 callback을 구분/재확인하는 프로토콜 | 새 로컬 generation=1, users에 옛 행이 없음 | API/BE + T277-27 최소 증거 경계와 공동 대조 |

백업의 각 D+7일 잔존 상한은 이미 정해진 정책이며 T+30일 운영 원본 파기를 늦추지 않는다. 이를 재가입 대기 **37일**이라는 새 정책으로 만들지 않는다. 그 잔존 창과 “전체 파기 뒤 신규 가입”을 만족시키는 최종 증거의 충분조건·복원 차단 방식은 아직 미수렴이다. **날짜만으로 재가입을 열지 않고 해당 경로를 차단**한다. 영구 카카오 식별자나 해시 장부를 신설해 이 공백을 숨기지 않는다.

최종 계약이 정해지면 서버가 검증한 sub/app와 그 증거의 대상성을 확인하고, 같은 식별자에 대한 신규 가입 선점을 직렬화해 user UNIQUE로 중복 승자를 막는다. 증거 확인·소비/무효화·user 생성 사이 부분 실패와 TOCTOU를 같은 DB 근거 또는 명시 외부 프로토콜로 해결해야 한다. DB 밖 증거와 DB 삽입을 한 트랜잭션으로 원자화했다고 쓰지 않는다. 새 user/seller/연결 ID·새 동의·새 자격을 만들며 옛 주문/상품/receipt FK는 연결하지 않는다. 이 설계는 T277-27 증거 형식 전에는 구현하지 않는다.

**PG17/통합 시험·성공 기준:** P12~P16. due 전·due 정각 증거 없음·일부 단계 실패·원장 불가·공유 참조 미해결 때 신규 user/session 0, 전체 증거 수용 뒤 동시 신규 가입은 승자 1, 옛 데이터/세션/콜백의 새 계정 효과 0, 복원 시 재파기 전 개방 0. 실제 외부 시스템 증명은 PG17만으로 대체할 수 없다.

## 6. G11-D — 첫 유효 탈퇴 효력·콜백 귀속

**기획·API 의미:** 후보 SCR-11은 세 종료 경로를 같은 탈퇴로 보되 현재 연결 귀속이 확실한 알림만 유효하다. 관찰 API draft.3는 현재 연결을 찾아 중복 처리한다고만 쓴다. DB §6.6은 observed/assigned·ambiguous·attempt CAS와 외부 원장 실패를 이미 다룬다. payload에 사건 ID·공급자 발생 시각·연결 판이 없다는 한계는 저장 열을 추가해도 사라지지 않는다.

**현재 모델:** closure UNIQUE(user,connection), user/connection/generation 복합 FK, 요청/하위3단계·attempt_sequence·inbox가 있다. `requested_at`과 user 종료 시각은 있으나 첫 유효 **탈퇴 효력**의 출처·불변 시각·전체 파기 due는 없다. 최초 closure의 source/reason, 추가 owner receipt, callback inbox를 보존하는 기존 계약을 유지한다.

### 6.1 첫 효력의 최소 구조와 CAS

후보는 `account_closure_requests.effective_at/account_purge_due_at/closure_policy_revision`과 `users.first_effective_closure_request_id`다. 첫 요청 소유 관계는 `(users.id, first_effective_closure_request_id)→closure(user_id,id)`로 강제한다. 기존 `withdrawn_at`의 의미를 자동 치환해 중복 원본으로 만들지 않고 승인된 계약에서 파생/동기화 관계를 정한다.

1. 검증한 actor 또는 귀속 확인 callback으로 user→현재 연결 판을 잠근다. 앱/sub·현재 연결·종료 대상성을 확인하고 **첫 유효 접수를 commit하는 서버 사건 시각 T**와 판을 기록한다. 클라이언트 시각·callback의 미제공 발생 시각은 사용하지 않는다.
2. 같은 transaction에서 closure를 생성/재사용하고 user의 첫 참조가 NULL일 때만 결합한다. 기존 참조가 있으면 그 T/due를 읽는다. 연결별 UNIQUE와 별개로 계정 생애의 첫 효력은 하나다. source/reason을 최신 요청으로 덮지 않고 추가 원인은 receipt/inbox에 남긴다.
3. 첫 참조·T·due·정책판·user/연결 귀속은 불변 guard로 변경/해제 금지다. due는 `T + 30×24시간`, 기존 대상 기한과는 최솟값이다. 시도/회수/카카오 확인/원장 적용/완료 시각으로 재계산하지 않는다.
4. 접수와 동시에 모든 user 세션·제한 재확인·귀속 확정 거래·새 선점/등록 차단 및 회수 의도를 기록한다. 알려지지 않았던 OIDC도 신원 확정 직후 user 잠금을 잡고 다시 검사한다. 신원 확인만으로 새 연결 판을 만들지 않는다.
5. 외부 해제/기기 drain/원장 적용은 잠금 밖에서 수행한다. `(closure,user,connection,generation,attempt_sequence)` 조건부 결과 반영 1행만 허용하고 낡은 결과는 현재 상태를 갱신하지 못한다. 실패/재시작은 T를 바꾸거나 차단을 해제하지 않는다.

이는 후보 의미를 저장으로 표현한 제안이다. ambiguous 수신 시각을 소급 유효 시각으로 볼지 등 전문에만 있을 수 있는 세부는 승인 입력 고정 때 재대조한다. 이번 초안은 불명확한 수신만으로 T를 생성하지 않는다. 탈퇴 철회/종료 중 재연결을 허용하는 전이도 만들지 않는다.

### 6.2 알려진/불명 콜백의 차이

| 콜백 분류 | 저장/전이 제안 |
| --- | --- |
| 앱·인증 불일치 또는 미지 sub | 임의 users/seller/closure 생성·추측 결합 0. 기존 inbox.user_id는 내부 users.id NOT NULL이므로 가상 user에 저장하지 않음. 필요한 운영 실패 관측은 비밀/원 payload 없이 기존 경계로 처리 |
| 현재 연결 귀속 확실 | inbox와 같은 closure·첫 효력 및 접근 차단을 한 transaction으로 결합. API form의 user_id 문자열은 내부 UUID가 아니라 auth_subject로 검증 |
| 이미 배정된 같은 연결의 반복 | 동일 inbox/closure·T/due 유지. duplicate_count/last_received_at만 증가. local dedup key는 공급자 사건 ID가 아님 |
| 옛 연결 해제와 새 연결을 구분할 수 없음 | ambiguous 유지, assigned/closure 자동 생성·새 T/파기 개시 0. 현재 인증/새 선점은 차단하고 외부 현재 연결 사실 재확인을 요구 |
| 재확인 후 배정 | 관찰 판을 과거 공급자 판으로 바꾸지 않음. 배정 근거·검증 판을 기록하고 원래 user/연결의 배정 CAS로 한 번만 확정. 기존 assigned를 다른 판으로 이동 금지 |
| 전체 파기 뒤 같은 sub 새 가입에 늦은 옛 알림 | sub가 같다는 이유만으로 새 user의 탈퇴로 연결 금지. 로컬 generation/수신 순서만으로 해결 불가. §5.3의 확인 프로토콜 미수렴 동안 재가입 경로 차단 |

closure의 `completed`는 provider 확인+기기 회수/not_required+원장 적용+DB 차단의 종료 절차 완료다. T+30일 **전체 파기 완료**와 다른 축이다. signup 미완료 user는 seller/기기가 없는 정상 경로로 처리하며 허구 tenant receipt를 만들지 않는다. callback 200/3초는 전달 응답이고 DB 영속/업무 완료 증거가 아니다. DB가 불가해 inbox를 못 쓴 경우는 성공으로 기록하지 않고 관측·외부 상태 대조가 필요하다.

**PG17 시험/성공 기준:** P09~P11·P16. 서로 다른 키/owner·callback 동시 요청도 첫 참조/T/due 1개, 실패/중복/순서 역전/재시작 뒤 동일 T, 과거 sequence/연결 결과의 현재 상태 변경 0, ambiguous의 파기 시작 0이어야 한다. HTTP 200 뒤 DB 실패·외부 재확인/원장 실패는 BE/운영 통합 시험에서 분리 검증한다.

## 7. 후속 DB 계약 반영 위치와 작업 경계

| 예상 DB.md 절/표 | 승인 입력 고정 뒤 검토할 변경 |
| --- | --- |
| §1·11 입력/해시 표 | 지정 기획·API main 두 커밋과 선행 migration/검증 revision 고정. 과거 입력/검토 이력 보존 |
| §3.1·3.6 모델 표 | 재동의 제한 세션/receipt/동의 원인, 활성 판 원본, 첫 효력/범위·증거 참조의 최소 구조 |
| §4 DB-INVARIANT-16·20 및 인증/종료 불변식 | 현재 필수 판·재동의/발급·접수 재확인, 첫 효력 불변과 전체 파기 상한. 새 ID는 기존 원장과 충돌 없이 배정 |
| §6.5 | signup/reconsent/owner 발급·로그아웃·재확인 인증 허용표·정확 TTL·판 교체 잠금/멱등 |
| §6.6 | 세 경로의 첫 유효 탈퇴, user/연결/attempt CAS, ambiguous·미지 sub·늦은 callback과 파기 이후 경계 |
| §7 Q18~20 | user/kind/sequence 최신 동의, user/전용 operation/key receipt, 활성 판 head, 미완료 종료/due 조회. UNIQUE와 실제 실행계획 대조 |
| §9·9.1·9.2·9.4 | 첫 T의 의미·기존 기한 최솟값·전체 인증/업무 범위·T277-27 증거/원장 종료 및 복원 차단. 새 보존 기간 추가 없음 |
| §10.4 R06·R07 / 후속 인계표 | 이관 근거·직렬 순서·제한 권한·실제 PG17/BE/외부 인수 경계 |
| §11.2.2-e G11-A~D·§11.3 GAP-11 | 승인판 대조로 해소한 부분과 실제 미시험/파기 차단을 구분. 과거 시험 미통과 이력 유지 |

T277-17 1차의 상태/원자 쓰기·scope 보고와 T277-26의 제한 정리 함수/권한·파기 단계 구조는 후속 실제 baseline을 인수한다. 이번 초안에서는 그 파일/함수 이름·병합 커밋을 추정하지 않는다. T277-34가 이들의 migration을 다시 쓰거나 T277-27의 차단을 임의 해제하지 않는다. T277-36·35는 이 저장 계약 이후 배정된 순서를 유지한다.

## 8. 마이그레이션·호환·실패 복구 계획(미실행)

| 단계 | 후속 구현/인수할 내용 | 중단·복구/성공 조건 |
| --- | --- | --- |
| 기준 고정/조사 | 승인 두 main 커밋·T277-26/17 최종 PR·migration revision/체크섬, 엔진/도구, null/중복/고아·현재 writer 조사 | 지정판/적용 history가 다르면 중단. 현재 head의 두 migration 해시를 보존하되 미래 baseline이라고 단정하지 않음 |
| expand | 별도 재동의 receipt·활성 판 원본·session 종류/원인·동의 원인·첫 효력 참조 추가. FK/종류·source XOR·불변 guard·user/tenant RLS·제한 함수 권한 설계 | migration 순서 잠금·DDL timeout/lock/rewrite를 PG17에서 실측. PUBLIC 실행/일반 앱 직접 쓰기 확대 0. 기존 snapshot·타 tenant 차단 보존 |
| backfill | 안정 PK/checkpoint·작은 batch로 원 사건/접수·동의 판 대조. 기존 가입/동의 사실 보존. 새 재동의/활성 판을 소급 합성하지 않음 | 최초 유효 종료 근거가 없으면 requested/withdrawn/disabled/completed/이관 시각으로 T를 채우지 않고 해당 경로 차단. 오류 행 수/원인 공개, 중단·재개·재실행 누락/덮어쓰기 0 |
| 제약 강화 | 같은 user/seller/연결 FK, source 종류·한 결과·정책판 guard, 완료 receipt/첫 효력 불변, 제한 재확인 권한 검증 후 필요한 NOT NULL/검증 전환 | 유효 NULL/구 이력의 의미를 조사한 뒤 강화. 맞지 않는 과거 행을 지우거나 허구 사건으로 채우지 않음 |
| 소비자 전환 | 신규 DB를 소비하는 인증/동의/종료 BE revision과 묶어 전환. 구 writer는 reconsent/현재 판/첫 효력을 모르므로 영향 경로를 함께 차단 | 구 reader가 새 종류를 owner로 오해하지 않는지 확인. 일반 업무 소비자는 T277-17/26 호환 유지. 기능 flag만으로 DB 직접 쓰기 불변식 보장을 대신하지 않음 |
| 실패 복구 | commit 전 원자 rollback·안전한 전체 transaction 재시도, 외부 실패는 attempt별 확인 후 roll-forward. 기존 완료 receipt/소비 OIDC 되살림 금지 | 40001/40P01/UNIQUE 경쟁의 재시도 범위는 BE와 합의. 외부 호출 반복 허가로 해석하지 않음. 파기 뒤 down/restore로 계정 부활 금지 |
| 전환 후 정리 | 구 writer/reader 사용 0·backfill/제약/권한 검증·승인된 복구조건 충족 후 불필요한 호환 구조 제거 검토 | 근거 없는 고정 관측 기간 없음. 운영 실행은 별도 오너 승인 후 DevOps. restore는 격리·최신 원장·실제 재파기 전 개방 금지 |

**기존 migration 보존:** `20261213133000_initial.sql`과 `20261213140000_snapshot_context_and_function_defaults.sql`을 소급 편집하지 않는다. T277-26/17의 병합 파일도 같은 원칙이다. 새 revision은 선행 최종 revision 뒤에 발급하며 번호를 미리 예약하지 않는다. `schema.sql`/타입/권한 snapshot은 실제 migration 적용 결과로만 갱신한다. 기존 검증기의 테이블 수 76·함수 ACL 동등 비교는 새 구조/의도된 guard 교체에 맞춘 기대값 검토가 필요하며, 무조건 검사 삭제로 통과시키지 않는다.

## 9. 실제 PG17·통합 V2 실행 인수 계획(전부 미실행)

대상은 합성 fixture만 있는 전용 `/tmp` Unix socket의 PostgreSQL 17 격리 클러스터다. 현 baseline은 PG/pg_dump 17.12, Node 26.15.0·pnpm 12.29.0·dbmate 2.39.0이다. 후속 실행자는 선행 계약의 정확 판을 다시 핀한다. clean과 upgrade는 별도 빈 DB를 쓰고 공유/운영 DB나 실제 카카오 자격·사용자 자료를 사용하지 않는다.

| 시험 ID·연결 | 실제 시험/장애 주입 | 성공 기준·담당 |
| --- | --- | --- |
| P01 G11-C | clean 전체 적용, 초기 revision·T277-26/17 최종 revision 각각에서 fixture upgrade | migration history/checksum·dump·타입·RLS/ACL drift 0, 기존 사실 값/ID 보존 · DB |
| P02 G11-C | OIDC·signup·reconsent·owner·교체 proof의 만료 직전/정각/직후, 잠금 대기로 기한 넘김 | fresh DB 시각에 정각부터 권한 0, 원 TTL/hash 연장·거래 재소비 0 · DB+BE |
| P03 G11-A/C | 같은 거래 동시 callback 두 연결, 외부 교환 응답 유실/중간 실패 | pending 선점 1·동일 거래 교환 시작 1·결과 세션 최대1, 실패 후 새 거래 필요 · DB+BE |
| P04 G11-A | 같은/다른 digest 병렬 접수, 성공 commit 뒤 응답 유실, 교체 proof/현재 owner로 재확인 | 기존 receipt/사건/결과 각1, 다른 digest/새 키/타 user 거부, 재확인 자격 추가0 · DB+BE |
| P05 G11-B | 활성 판 읽기와 교체·동의 제출을 barrier로 순서 두 경우 강제 | 현재 판의 유효 동의만 새 발급, 낡은 제출의 agree/완료0, 자동 동의0 · DB+BE |
| P06 G11-A/B | 성공 receipt 뒤 필수 판 교체·선택 항목 변화·철회/미동의·명시 회수 | 과거 성공 결과 불변, 현재 접근 재검사, 원문 쿠키/CSRF 재구성0 · DB+BE/API |
| P07 G11-A/C | signup↔reconsent source·receipt·결과 session 교차 결합, 부분 성공 단계마다 강제 오류 | FK/guard 거부, success의 동의/교체/결과 전부 원자적, 잔여 부분 owner0 · DB |
| P08 G11-C | 기존 완료 user 재동의 정상/필수 false·생략 선택값·같은 UUID 교차 namespace | 기존 user/seller/가입시각 보존, signup 생성0, 별도 namespace·제출 의미 보존 · DB+BE/API |
| P09 G11-D | owner 서로 다른 키·callback 동시, callback 먼저/나중, 반복·순서 역전·재시작 | 첫 유효 참조/T/due1, 이후 변경0, duplicate_count만 증가 · DB+BE |
| P10 G11-C/D | 로그인 신원 확정/owner 발급/재동의 완료와 종료 접수 경합 | 종료가 먼저면 발급0, 뒤면 새 세션도 회수, 새 선점/등록0 · DB+BE |
| P11 G11-D | 과거 generation/attempt 응답, provider uncertain·기기 drain·원장 실패 | 현재 sequence CAS만1, 늦은 응답의 현재 권한/효력 변경0, 완료 거짓표시0 · DB+BE |
| P12 G11-C | due 전·정각·이후, 부분 파기 실패/재시도·미완료 공유 참조·증거 누락 | 신규 가입0, 최초 due 불변, T277-26/27의 차단 유지 · DB+BE |
| P13 G11-C | 증거 충족 뒤 같은 sub 병렬 가입·증거 대조 중 실패·재시도 | 새 user/seller 승자1, 옛 ID/기록/FK 재사용0, 실패가 증거 검사를 건너뛰지 않음 · DB+BE/T277-27 |
| P14 G11-C | 인증/동의/상품/업무/참조 자식·공유 자료 전체 잔존/고아 음성 fixture | 목표 범위 잔존0, 미도래 다른 대상 손상0, 자유 JSON/response_ref 잔존 탐지 · T277-27 DB+BE |
| P15 G11-C | 객체 일부 삭제 실패·백업 잔존·DB 밖 원장 불가, 격리 restore/재파기 | 허위 완료0·재개 누락0·D+7 상한·원장 종료 근거, 재파기 전 권한 개방0 · T277-27 인수 + 인프라/DevOps |
| P16 G11-D/C | unknown/app 불일치·ambiguous·옛 계정 콜백이 새 가입 뒤 도착, DB 불가인데 HTTP200 | 임의 user/closure 결합0·불명 파기0·새 계정 영향0, 영속 실패가 관측/대조로 연결 · DB+BE/API/DevOps |
| P17 전 항목 | auth/app/cleanup·다른 user/tenant·문맥 없음·직접 UPDATE/DELETE·함수 호출 | 타 소유 참조/조회·snapshot/첫 효력/terminal 변조 거부, PUBLIC/owner 우회 없음 · DB |
| P18 전 항목 | 구/신 writer/reader, backfill 중 신규 쓰기·중단/재개/재실행, 복구 후 옛 자격 | 의미 손실/덮어쓰기0, 새 종류 오인 권한0, 옛 자격 부활0 · DB+BE |

아래는 **향후 실행할 명령**이다. 전용 DB 생성과 비밀 없는 격리 URL 주입을 실행자가 마친 뒤, 승인 revision에 맞춘 검증 파일에서 실행한다. 이 문서 작성 중에는 실행하지 않았다.

```sh
# 빈 clean DB: 환경변수 DATABASE_URL, DB_VERIFY_DATABASE_URL, DB_VERIFY_ISOLATED=1 사전 설정
pnpm --filter @sellerorder/db db:prepare:isolated
pnpm --filter @sellerorder/db db:verify:migrations
pnpm --filter @sellerorder/db db:schema:check
pnpm --filter @sellerorder/db db:types:check
pnpm --filter @sellerorder/db db:verify
# 별도 빈 upgrade DB에 초기 revision 데이터 보존 시험
pnpm --filter @sellerorder/db exec node scripts/verify-migrations.ts --from-initial
```

P01~18의 추가 직접 SQL/두 연결 경합은 후속 카드에서 `packages/db/scripts/verify-account-lifecycle.ts` 같은 전용 검증기로 구현할 **제안**이며 현재 파일/명령은 존재하지 않는다. T277-26/17 직전 revision upgrade도 새 검증 진입점이 필요하다. 기존 `--from-initial`만으로 그 시험을 했다고 보고하지 않는다. DB 작성자가 clean/upgrade·제약/권한·경합 증거를 만들고, BE는 실제 HTTP/OIDC/종료 처리와 DB를 연결한 시험을 수행하며, 외부 객체/원장/백업·복원은 인프라/DevOps가 실행한다.

미래 V2는 변경 DB 패키지 전체의 clean/upgrade·schema/type/권한/checksum·기존 회귀와 위 영향 시험을 대상으로 한다. 정확한 최종 명령/시험 목록은 구현 PR head에서 고정한다. 동일 head 필수 CI 녹색(run headSha 일치)과 개발 총괄 검수가 추가로 필요하다. 이번 문서의 링크/hash 대조나 착수 baseline의 녹색 CI는 미래 V2를 대신하지 않는다.

## 10. 조정자에게 반환할 후속 작업 제안 카드

다음 카드는 **미등록 제안**이다. 조정자가 최종 승인 입력·기존 T277-34 산출물과의 중복·선행 순서를 확인해 등록/배정한다. 여기서 다른 봇에게 발송하거나 새 원장 번호를 만들지 않는다.

| 항목 | 제안 카드 A — 인증 생애 저장 구현 |
| --- | --- |
| 제목·담당 | `[P3] 계정 재동의·첫 탈퇴 효력 DB 마이그레이션과 PG17 검증` · 데이터베이스 설계 |
| 입력 | 개발 총괄 지정 기획/API 두 main 커밋, T277-34 정식 DB 계약판, T277-26·T277-17 1차 병합 revision/checksum, R38·R39 전문 확인 |
| 산출물 | 새 migration/DDL·schema/type/권한 snapshot·제한 쓰기/조회 경계·실제 PG17 검증기/로그·이관/호환/실패 복구 runbook |
| 완료 기준 | 기존 migration 바이트 보존, P01~11·17~18의 DB 책임 검증, 재가입 미해결 차단 유지, 동일 head CI·검수 후 merge-ready. DB ready와 운영 실행을 구분 |
| 검증 등급·선행 | V2(공개 저장 구조·제약/권한 변경). T277-34 계약판 + T277-26 + T277-17 1차. T277-34에 실제 구현까지 이미 배정한다면 별도 중복 카드 없이 하위 단계로 기록 |

| 항목 | 제안 카드 B — 실제 인증/종료 트랜잭션 통합 |
| --- | --- |
| 제목·담당 | `[P3] AUTH-1 재동의·제한 접수 재확인·첫 탈퇴 효력 실제 DB 통합 시험` · 풀스택 개발자 |
| 입력 | 지정 API/OpenAPI·기획, 카드 A의 준비된 migration/schema/검증 revision, T277-34 DB 보장/BE 책임표 |
| 산출물 | repository/service의 실제 transaction·인증/Origin/CSRF·정규화/멱등·외부 코드 교환/종료 재처리, 실제 PG17+HTTP 통합 시험과 실패 로그 |
| 완료 기준 | P02~11·16~18의 BE 책임 충족, 응답 유실/경합/판 교체/DB 불가200에서도 권한/효력 이동0, 같은 승인 revision으로 재현. DTO 코드 작성은 해당 API 담당 범위 |
| 검증 등급·선행 | V2(인증·권한·공개 계약 영향). 카드 A DB ready + 지정 API main. 재가입 차단 해제는 카드 C 이전 불가 |

| 항목 | 제안 카드 C — 전체 파기 증거 소비와 신규 가입 개방 |
| --- | --- |
| 제목·담당 | `[P3] 전체 파기 증거 뒤 신규 가입과 늦은 콜백 귀속 통합` · 풀스택 개발자 주관, DB 저장 변경은 데이터베이스 설계, 외부 실증은 인프라/DevOps |
| 입력 | T277-27 공유 참조·최소 증거·원장 종료 계약/실제 파기 경로 및 증거, 승인 신규 가입/콜백 API, 카드 A/B 결과 |
| 산출물 | 증거 대상성·확인/소비·원자성/실패 보상 경계, 필요한 후속 DB migration, 신규 ID 발급·옛 기록 단절·지연 callback 처리 및 객체/백업/restore 인수 기록 |
| 완료 기준 | P12~16의 DB/BE/외부 책임 모두 충족, 미완료 증거로 발급0·최종 증거 후 승자1·옛 계정 데이터/콜백 결합0. 증거가 불충분하면 재가입 차단 상태로 남기고 해소로 보고하지 않음 |
| 검증 등급·선행 | V2(계정 발급·공개 저장/권한 영향). T277-27 계약/제한 migration·실제 증거 인수 + 카드 A/B. 공유 DB 변경 순서는 개발 총괄이 T277-36·35를 포함해 지정 |

## 11. 이번 단계의 실제 확인과 남은 제한

이번 확인은 고정 입력 파일 SHA-256 10개 일치, 로컬 링크 4개 존재, 기획 #19 상태/변경 파일, G11-A~D와 현재 저장 파일의 의미 대조, P01~P18 연결, 새 문서의 표·공백/변경 범위에 한정한다. hash/로컬 링크/시험 ID는 Python 표 대조로 확인하고, 스테이징한 단일 파일은 `git diff --cached --check`로 검사한다. **실제 PG17·앱·DB 제약·HTTP·OIDC·카카오·객체·백업·restore 시험·V2는 전부 미실행**이다. 과거 워커/CI의 통과를 이 작업 검증으로 전재하지 않는다.

조정자에게 남길 입력 확인은 R38·R39 전문, 기획/API 지정 main 두 커밋, 정확 TTL/재동의 요청·활성 판 제공 경로, T277-26/17 최종 물리 baseline이다. 전체 파기 증거·DB 밖 원장 종료와 새 계정에 대한 늦은 callback 귀속이 미해결이면 재가입은 계속 차단한다. 별도 초안 작성으로 T277-34 원장이나 항목을 완료 처리하지 않는다.

핵심 가치 끝 점검:

- [x] 기존 판매자의 재동의가 상품/옵션/판매처 소유 연결을 새 계정으로 옮기지 않는다.
- [x] 파기 뒤 새 가입을 옛 상품·주문·동의 기록으로 자동 연결하지 않는다.
- [x] 계정 설정의 저장 계약이며 상품 중심 화면/동선·금액 정의를 바꾸지 않는다.
- [x] 미상 귀속/증거를 가상 user·seller·성공값으로 채우지 않는다.
- [x] 정책/기간을 새로 만들지 않고 후보·승인·미확인·실행 증거를 구분했다.
