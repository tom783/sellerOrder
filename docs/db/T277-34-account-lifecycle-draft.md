> 현재 상태: 이 문서는 d151726의 사전 검토 이력이며 R61 조건부 승인을 받았다. 현재 구현 개발판은 DB.md §13과 AUTH-1 변경 목록을 따른다. 최종 DB/CI/병합 완료 기록이 아니다.

# T277-34 계정 종료·재동의 저장 계약 — 사전 검토판 1

> 본 것: 전용 워크트리 `/Users/hellground/orca/workspaces/sellerOrder/T277-34-account-lifecycle` · 브랜치 `tom783/T277-34-account-lifecycle` · 고정 main `99aa982a496d1758a3ce2b0c4bfd7fb9b076bebb`를 통상 merge한 `f0c510cb829ceb6b36b7a41cbff23396cb052364` · 2026-12-14 KST.
> 이 문서는 **새 G11 저장 의미의 등급 2 사전 검토안**이다. 지정 기획/API의 의미는 승인 입력으로 소비하되 아래 새 모델은 검토 전이다. G11 DDL·실제 DB·V2·CI·검수·병합 완료를 뜻하지 않는다.

## 1. 지정 입력과 이전 초안의 차이

고정 객체·원격 SHA·ancestry·파일 SHA-256·기존 migration 5개 checksum·R59 원문은 [고정 입력 증거](evidence/T277-34-fixed-inputs.json)에 있다. 최신 main을 묵시적으로 인수하지 않는다.

| 입력 | 실제 고정/관찰 | 사용 범위 |
| --- | --- | --- |
| DB draft.8 / 실제 schema | [99aa982](https://github.com/tom783/sellerOrder/tree/99aa982a496d1758a3ce2b0c4bfd7fb9b076bebb) | 인증 구조 §3.1/3.6·6.5/6.6·G11-A~D, 파기 §9·10.5, R58 §12.7 |
| 기획 | 같은 commit의 SERVICE_SPEC SCR-11·BR-009/DEC-035 및 planning | 계정 종료/재동의와 R60의 ORD02/18/29/30/34·MAP07·BR007 |
| 기획 PR19 | MERGED, 실제 merge `b4ed7ae0a58c6b3aa95292a8df0574c9f0e010ab` | 인계의 “기획 f45d5d6”은 계보 표기로 구별한다. f45d5d6 자체는 API PR26 merge다 |
| API draft.4 포함 계보 | `f45d5d62a0105583c4fa93aabc37bb8c6fb49008`(PR26) | 이전에 미확인이었던 가입/재동의·제한 receipt·TTL·첫 효력 계약이 통합됨 |
| API draft.5 / draft.6 | `e98b253d1a7473da973f60f2aeb9c08e7357ab33` / `8047184a819f2baaac3ace655fd5f374167e7457` | 둘 다 고정 main의 조상. 현재 API/OpenAPI는 draft.6이며 G11은 §3의 의미로 대조 |
| R38·R39 | 원장 요약 + [기존 R39 검토 문서](T277-17-r39-review.md) + 지정 main API | 원장 출력의 전문 미확인은 숨기지 않는다. 이번 재개 지시가 지정한 실제 기획/API 파일을 기준으로 삼음 |
| R59 | [검수 원문](https://github.com/tom783/sellerOrder/pull/35#issuecomment-7679942232), updated_at `2026-12-13T20:38:43Z` | 인계 7건과 원문 일치. 과거 PG17/CI 통과는 이번 source 검증으로 재사용하지 않음 |
| R60 | 재개 지시의 개발 총괄/기획 확인과 고정 planning | 모든 run 전송 이력 금지는 이미 확정. 새 정책 질문으로 되돌리지 않음 |

이전 `f83eed91`의 독립 초안은 git 이력으로 보존한다. 미고정 API, 재동의 선택 항목 미정, DB 활성 registry 제안은 현재 계약이 아니다. **배포 서버의 세 문서 snapshot이 원본**, 재동의는 **필수 두 판/boolean만** 제출하고 선택 동의는 건드리지 않는다는 현재 API로 교정한다.

## 2. DB8이 이미 보장하는 것과 새 의미

| 항목 | 현재 DB8의 실제 기반 | 이번 새 저장/강화 제안 |
| --- | --- | --- |
| G11-A | user namespace signup receipt·세 판/값/digest·source/result FK·원자 가입 교체 guard | 제한 재확인 함수·receipt 요청/완료 snapshot 불변·원 proof/owner 재인가·owner-only 로그아웃 설명 |
| G11-B | 사건/receipt의 제출 당시 판 | 배포 원본을 바꾸지 않는 **수용 판 fence**, 판 활성화/제출 직렬화·새 owner의 현재 필수판 검사 |
| G11-C | OIDC hash/소비 상태·signup/owner·최신 action 검사 | OIDC10분·signup/reconsent15분·owner12시간의 새 발급 상한, snapshot 불변·재동의 전용 세션/receipt/사건 source |
| G11-D | closure UNIQUE(user,connection), inbox assigned/ambiguous, attempt_sequence/하위 단계·완료 guard | user 생애 첫 유효 acceptedAt/due 고정, 배정 근거/CAS·잠정 차단, 접수 시 자격 회수의 원자 검사 |
| 전체 파기/재가입 | T277-26/17의 공개 전체 기록·계정 파기55000 | **차단 유지**. T277-27 증거 종료·T277-29 물리 잔존 실증을 이 작업으로 대체하지 않음 |

## 3. 검토할 최소 물리 구조

### 3.1 배포 문서 원본과 DB 수용 fence

API의 version/content/required는 배포 manifest 한 snapshot에서 제공한다. DB에는 본문·편집 기능·독립 활성 registry를 만들지 않고 다음 수용용 복제값만 둔다.

| 제안 구조 | 키/제약·권한 |
| --- | --- |
| `auth_consent_snapshots` | PK id, UNIQUE manifest_digest, 배포 revision·terms/privacy/news version·각 본문 digest·registered_at. 불변. 실제 약관/처리방침 본문은 저장하지 않음 |
| `auth_consent_head` | 상수 PK 한 행, current_snapshot_id FK. 배포/migration 역할만 교체. auth/app의 임의 INSERT/UPDATE/DELETE 금지 |
| signup/reconsent receipt의 `policy_snapshot_id` | 같은 수용 snapshot 참조, 실제 제출 판/값을 함께 기록. 선택 항목 생략=false는 signup에만 적용 |
| 세션의 `policy_snapshot_id` | 발급 시 검증한 수용 판의 고정 참조. 현재 owner 발급/재확인 시 최신 필수 두 판과 최신 action을 함께 대조 |

배포 역할이 승인된 manifest를 등록/활성화한 뒤 그 manifest를 읽는 writer만 연다. fence가 없거나 BE의 manifest_digest와 다르면 새 동의/owner 발급을 닫는다. 본문 오너 확인 전 실제 문서를 seed하지 않는다.

BE는 user→현재 연결→세션을 먼저 잠그고, DB의 fence 공유 잠금→receipt 순으로 수용 판을 확인한다. 활성화는 head만 배타 잠금하며 user를 역순 잠그지 않는다. 동의가 먼저 commit하면 그 판 수용 사실이 남고, 활성화가 먼저 끝나면 옛 제출은 rejected receipt만 남긴다. 현재 판을 CHECK 안의 임의 외부 함수로 보장한다고 쓰지 않는다. 새 owner 발급 guard와 제한 검증 함수가 같은 fence 잠금을 사용한다.

이 구조의 **배포 fence 추가 및 활성화 주체/순서**가 첫 검토 논점이다. 동일 원본을 원자 수용하는 더 단순한 기존 배포 계약이 지정되면 그 방식으로 수렴하며, 파일 판 문자열을 DB의 최신 배포판이라고 주장하는 방식은 채택하지 않는다.

### 3.2 재동의와 최초 가입의 분리

| 제안 변경 | 제약·원자성 |
| --- | --- |
| `seller_sessions.session_kind=reconsent` 추가 | signup만 seller NULL. reconsent는 가입 완료 user·기존 seller·현재 연결 ID/generation·표시 snapshot에 고정. owner와 별개 제한 권한이며 seller 존재로 승격하지 않음 |
| `reconsent_command_receipts` | PK id, UNIQUE(user_id,operation_kind,idempotency_key), operation_kind=submitReconsents, source_reconsent_session_id, 기존 seller, policy_snapshot_id, terms/privacy 판·boolean, request_digest, state, 안전한 결과 참조/오류, 서버 접수/완료 시각 |
| source/result FK | 같은 user·seller·원 세션/현재 연결. source의 종류=reconsent와 교체/결과를 deferred guard로 검사. 다른 user/seller/session/source로 이동 금지 |
| `user_consent_events.source_reconsent_receipt_id` | signup 원인과 동시 지정 금지, 같은 user/receipt/kind UNIQUE. 재동의 source는 terms/privacy 두 사건만 허용, 선택 뉴스 사건 추가/변경 금지 |
| owner의 `reconsent_receipt_id` | login_transaction/signup_receipt/reconsent_receipt 중 하나만 원인, 각 source 결과 최대1. 원 제한 문맥 replaced_by와 같은 결과를 한 commit으로 검증 |
| signup receipt | 기존 operation/namespace/세 필드 의미 유지. 불변 요청 digest·원인·판/값·원 접수 시각과 terminal 결과 보호 추가 |

성공은 두 agree 사건+성공 receipt+기존 seller owner 세션+제한 문맥 교체가 원자적이다. 기존 seller/user/가입 완료 시각/선택 동의는 유지한다. false는 두 제출 사실의 agree/decline 및 422 RECONSENT_CONSENT_REQUIRED receipt만 기록하고 제한 상태를 유지하는 안이다. 판 충돌은 유효 사건 없이409 receipt만 기록한다. **재동의 false에서도 제출 두 사건을 남기는 분기**는 최초 가입과의 일관성을 위한 새 저장 제안이며 검토 대상으로 명시한다.

`signup_completed_at`은 과거 가입 사실로 유지한다. 기존 최신 action 기반 과거 사실 guard를 활성판 게시 때 과거 데이터 재작성 용도로 쓰지 않는다. 신규 성공 receipt/새 owner의 실제 발급에서는 현재 필수판까지 검사한다. 가입 완료 사실 하나로 현재 권한이 생기지 않는다.

### 3.3 TTL·불변 필드·요청 시 검증

| 대상 | 새 발급 상한/보장 |
| --- | --- |
| OIDC 거래/거래 쿠키 | issued_at+10분 동일 상한, fresh DB 시각>=expires_at부터 거부. pending→exchanging CAS·consumed_at 한 번. hash/app/발급·만료/검증 결과 귀속 불변 |
| signup / reconsent | 발급+15분. 조회·거절·응답 유실/재확인으로 연장 금지. user/seller/kind/연결 판/source/token_hash/csrf_hash/발급/만료 snapshot 불변 |
| owner | 발급+12시간. 새 OIDC 또는 정상 동의 성공 원인으로 새 row만 발급. 과거 revoked/replaced 값을 NULL로 되돌릴 수 없음 |
| 교체 proof | 원15분 전·명시 회수 전·현재 연결/종료/불명 차단 없음·같은 source의 기존 key/digest만. 문서 읽기/새 제출/로그아웃/새 세션 발급 금지 |
| 현재 owner 재확인 | 현재 필수판·연결·종료/불명·만료 재검사, 같은 user/seller의 기존 receipt만. 새 key403·다른 digest409, 성공200/쿠키 없음 |

이는 API에 기록된 **기술 시작값을 저장에서 검토·구현**하는 것이며 새 제품 보존 기간이 아니다. TTL은 권한 종료이며 FK/감사/미완료 receipt를 정각 삭제하지 않는다. 발급 snapshot과 회수/교체 시각은 별도 축이다.

DB는 새 행·snapshot 불변/동의 결과·소속·현재 fence guard와 `so_assert_auth_access`/기존 receipt 한정 조회 같은 제한 함수를 제공한다. HTTP 쿠키 hash 대조·CSRF/Origin·검증한 user 문맥 전달·안전 응답 투영·함수 호출은 BE 책임이다. DB가 시간 경과만으로 열린 HTTP 연결을 자동 인증 취소한다고 쓰지 않는다. 미교체 제한 문맥만 getConsentDocuments를 읽고 logoutSeller는 현재 owner만 허용한다.

외부 코드 교환/ID 토큰 검증은 잠금 밖이다. 소비 후 실패한 거래는 재사용하지 않는다. sub를 확인한 결과 commit 시 user/현재 연결/종료/불명을 다시 검사해 새 세션 발급을 막는다. user가 없던 거래를 임의 계정에 미리 귀속하지 않는다.

### 3.4 첫 유효 종료·불명 callback

| 구조 | 제안하는 보장 |
| --- | --- |
| closure의 `accepted_at/purge_due_at/closure_policy_revision` | 처음 **검증·원자 접수한 서버 시각 T**, due=T+720시간. requested/completed/회수 완료의 단순 별칭 금지. 일단 확정 후 source/reason·user/연결·T/due 불변 |
| `users.first_effective_closure_request_id` | 같은 user의 closure 복합 FK·NULL→첫 값 한 번만. 연결별 closure UNIQUE와 별개로 계정 생애 최초 효력 하나. 세 경로/다른 키/재시도도 첫 참조 재사용 |
| 접수 원자 guard | user/현재 연결 잠금 아래 첫 참조+모든 세션/제한 proof 회수+기귀속 OIDC 무효화+연결 unlink_pending·기기 회수 의도 기록. 새 선점/등록은 기존 시스템 차단 경계를 소비 |
| inbox의 배정 증거 | `association_evidence_ref/verified_at/verification_revision` 후보. 원 observed 판/수신시각은 그대로 두고 같은 user/연결/generation의 명시 검증 결과에만 한 번 assigned. payload/행 개수/sub 일치는 증거가 아님 |
| ambiguous | 현재 user/연결에 대해 잠정 인증/새 선점 차단만, closure accepted_at/due 생성0. 이미 확정된 다른 종료는 계속 처리. 미지 user에 가상 user/seller/closure 만들지 않음 |
| attempts | 현재 closure/user/연결/generation/attempt_sequence 조건의 CAS만 상태 변경. 낡은 callback/시도는 새 연결/첫 효력/완료를 덮지 못함 |

DB의 배정 증거 필드는 **검증한 BE/worker의 주장과 참조를 소속/판으로 제한**한다. 공급자 상태·외부 응답의 진위를 DB가 판정하지 않는다. 카카오 사용자 조회 성공/오류만으로 옛 callback의 사건 판을 알아냈다고 쓰지 않는다. 검증 방법 revision과 비민감 근거를 먼저 고정하고 불명/timeout은 ambiguous로 남긴다. 실제 카카오 대조가 검증되지 않은 실행 경로는 열지 않는다.

이 **최소 배정 증거 형식/신뢰 책임과 불명 기본 차단**이 두 번째 검토 논점이다. 사용자에게 새 수동 확인 행동이나 HTTP 오류를 추가하지 않는다.

기한 전 waiting·정각 이후 purgePending은 고정 T/due의 파생이다. closure completed는 provider·기기·원장 단계 완료이며 전체 파기 완료가 아니다. **전체 계정/공개 기록 파기55000과 실제 파기 증거 전 재가입 차단을 유지**한다. auth_subject UNIQUE를 완화하거나 영구 sub/HMAC/tombstone을 만들어 재가입을 우회하지 않는다. T277-27의 최종 증거·최소 원장 종료/소비 프로토콜과 T277-29의 물리 잔존 실증 전에는 신규 가입 해제 기능을 구현하지 않는다.

## 4. DB/BE 책임과 소비자 영향

DB는 구조/FK·UNIQUE·immutable snapshot·상태/발급/원자 결과 guard·제한 조회/검증 함수·DB 시각/판 CAS를 보장한다. BE는 검증한 principal·요청 신뢰/CSRF/Origin·배포 manifest·카카오·기기 drain·외부 원장/객체 연동·안전 오류 투영과 transaction 재시도를 담당한다. callback200·영속 접수·회수 완료·전체 파기는 구분한다.

신규 reconsent 종류·source XOR·두 필수판 receipt·fence 인계는 AUTH-1의 실제 DB 통합 선행이다. API/OpenAPI·repository/service/transaction·앱 fixture는 이 워커가 수정하지 않는다. DB의 합성 검증 fixture는 직접 작성한다. 기존 BE fixture/소비자에서 새 발급 상한/source/fence 때문에 변경이 필요하면 영향 파일/실패를 조정자에게 반환하고 담당자 인수 없이 고치지 않는다.

일반 업무 tenant를 위한 과거 가입 사실과 현재 인증 자격 발급은 분리한다. 기존 상품/옵션·주문 소유권과 mutation_revision·다른 G09는 변경하지 않는다.

## 5. migration·호환·복구

1. **기준**: 고정 main의 migration5개 checksum을 보존한다. R59/R60 guard 보강은 별도 후속 migration, G11은 이 검토 유효 답 뒤 그 다음 revision으로 작성한다.
2. **expand**: fence·재동의 receipt/source·세션 종류·첫 효력/배정 근거 열과 FK·guard·최소권한을 추가한다. 본문/실제 외부 자격 seed는 없다.
3. **backfill/preflight**: 기존 auth 행의 수/소속/TTL·동의판·최초 명확 접수 증거를 조사한다. 최초 T가 불명하면 requested/withdrawn/completed/migration now로 채우지 않고 해당 계정 경로를 닫는다. 과거 TTL을 임의 연장/축소하거나 동의를 합성하지 않는다.
4. **기존 호환**: 구 행은 과거 snapshot으로 유지하고 회수는 허용하되 새 자격 부활 금지. 신규 발급부터 계약 revision을 고정해 상한을 강제한다. 활성 fence 없는 새 인증 발급은 실패한다. 구 writer와 reconsent를 모르는 reader는 영향 경로 전환 전 차단한다.
5. **강화/전환**: 실제 preflight가 통과한 범위에 FK/NOT NULL·새 행 guard를 강화하고 새 AUTH-1 소비 revision과 연결한다. 일반 앱의 광역 DELETE/owner/BYPASSRLS는 부여하지 않는다.
6. **실패/복구**: DB 안 부분 효과는 원자 rollback·허용된 transaction 재시도, 외부 불명은 attempt 확인 후 roll-forward. 이전 migration 수정/down/파기 데이터 복원으로 계정/거래를 되살리지 않는다. 원장/복원 재파기 미확인 상태 개방 금지.

예상 DB.md 변경은 §3.1/3.6·4·6.5/6.6·7 Q18~20·9.1/9.2·10.4/10.5·11.2.2-e/GAP-11 및 새 현재 입력/검증 절이다. 과거 검토/시험 이력은 보존하고 현재 해소 상태만 새 절로 연결한다. 새 법적 기간·정책·HTTP 오류를 만들지 않는다.

## 6. 실제 PG17 시험표와 V2 계획

현재 이 재개 source에서 DB/앱/PG17/V2는 **미실행**이다. 기존 통과 로그는 참고 입력이다.

| 번호 | 직접 정상/부정·경합 시험 | 성공 기준 |
| --- | --- | --- |
| A01 | clean, 초기/직전5개 revision에서 upgrade·재실행·schema/types/ACL/checksum drift | 기존 파일 바이트/사실/함수 OID·ACL 보존, 의도된 추가와 guard 본문 교체만, 누락0 |
| A02 | OIDC 소비·실패 복원·hash/expiry/결과 귀속 변조, 두 연결 callback | 선점1·세션 최대1, 재소비/만료 정각/발급 연장 거부 |
| A03 | signup/reconsent/owner의 TTL 직전/정각/직후·잠금 대기 초과 | fresh DB 시각 검사·만료 이후 권한0, 회수/교체 해제 거부 |
| A04 | signup/reconsent 성공/false/판 충돌·중간 강제 실패 | 사건/receipt/교체 원자성, 선택 사건 변경0, 기존 user/seller/가입시각 보존 |
| A05 | 같은 key/digest·다른 digest·교체 proof 새 key/다른 source/user/seller | 기존 receipt만, 중복 효과0, 새 권한/원문 자격 복원0 |
| A06 | 배포 fence 교체와 제출/owner 발급·옛 성공 재확인 | 두 직렬 순서만, 낡은 판 신규 agree/권한0, 과거 성공 덮어쓰기0 |
| A07 | 첫 탈퇴 세 경로/다른 키/콜백 반복·순서 역전·provider/원장 실패 | 첫 참조/T/due1·이동0, 완료 거짓표시0 |
| A08 | 재동의/신원 미확정 OIDC 결과와 종료 접수 경합 | 종료 먼저면 발급0, 뒤면 새 세션도 회수, 새 선점0 |
| A09 | assigned/ambiguous·미지 sub/app·배정 근거 누락/다른 판·낡은 attempt | 추측 결합/불명 시계 생성0, 명시 소속/CAS만 수용 |
| A10 | T+30일 정각·이후·파기55000·증거 없음·행 삭제를 성공처럼 제시 | 날짜만으로 신규/기존 권한0, T277-27/29 차단 유지 |
| A11 | 일반 app/auth/cleanup·다른 user/tenant·문맥 없음·직접 쓰기 | 소속/권한/불변 guard 거부, 실제 오류 이름/메시지 확인 |
| A12 | 구 auth 행·불명 최초 T·backfill 중단/재개·직전판 소비자 회귀 | 사실 날조/기한 연장0, 영향 소비자 실패는 숨기지 않음 |

기존 패키지의 db:verify:migrations·db:verify·db:verify:retention:suite·schema/type/권한 drift, 초기판 --from-initial 및 새 auth 두 연결 시험을 최종 source의 V2로 한 번 묶는다. 구체 실행 명령/소켓/PG17.12·도구 버전·대상 DB·exit/log/hash를 저장소 docs/db/evidence에 남긴다. 같은 사유 V2 재실행은2회 상한이며 부분 변경은 V1으로 확인한다. 실제 HTTP/OIDC·카카오·기기·운영/파기/백업·물리 잔존은 별도 미실행으로 인계한다.

## 7. 독립 진행 가능한 R59/R60 확정 보강

아래는 새 G11 모델 검토 결과에 의존하지 않는다. 현재 표는 **구현/실행 전 계획**이며 이후 파일/로그로 각 행을 갱신한다.

| R59 | 확정 수정·검증 계획 |
| --- | --- |
| 1 | aggregate_version>0·다른 UNIQUE/CHECK/FK를 통과하는 직접 과거 전송 이력을 구성, 전송 거부 분기의 guard 이름·23514·메시지 확인 |
| 2 | 같은 transaction에서 다른 seller의 유효 CAN01/ORD34를 생성한 뒤 대상 seller ORD34는 CAN01 없음으로 거부되는지 확인 |
| 3 | 각 부정 시험의 SQLSTATE와 **실제 guard 함수/메시지**를 확인. 다른 guard/CHECK 선행 차단을 성공으로 세지 않음 |
| 4 | channel CAN01.occurred_at=ORD34.occurred_at=stopped_at 결합. 둘은 같은 transaction이어도 시각이 다르면 named guard23514 |
| 5/R60 | 같은 seller/order item의 모든 run에서 전송 사건·차수 delivered_at·발송 원 시각/사건을 조회. 이전 run 각각의 부정 자료와 다른 seller/다른 item 비간섭 정상 시험 |
| 6 | actor_type=system 문자열은 신뢰 인증이 아님을 DB 계약/runbook에 명시. 실제 시스템 요청/권한·최신 판매처 취소·외부 효과 판단, root/동결 batch 선잠금은 BE 책임 |
| 7 | down 차단은55000뿐 아니라 해당 migration의 roll-forward 메시지도 확인. 빈/데이터 있는 DB 모두 검증 |

기존5개 migration은 바꾸지 않고 CREATE OR REPLACE의 새 후속 migration으로 guard를 보강해 OID/ACL/search_path·DEFERRABLE trigger를 보존한다. 정상 그래프로 만들 수 없는 과거 이력은 R60이 허용한 **DB 직접 부정 fixture**이며 런타임 우회 기능으로 넣지 않는다.

## 8. 검토 요청 범위·끝 점검

첫 논점은 배포 원본에 종속된 fence와 별도 재동의 저장/TTL/거절 사건·첫 유효 종료 구조의 승인 여부다. 둘째는 callback 최소 배정 증거와 신뢰 책임을 고정하되 실제 외부 대조/전체 파기 전에는 차단하는 경계다. 답한 입력 판과 조건을 같은 T277-34에 기록한 뒤 G11 DB.md/DDL로 진행한다.

핵심 가치: 재동의는 기존 상품/옵션/판매처·주문 소유 연결을 유지하고, 파기 뒤 새 가입은 옛 기록과 연결하지 않는다. 계정 설정 작업으로 상품 중심 화면/금액/다른 G09 정책을 바꾸지 않는다. 원장/항목 종료·PR 병합·운영 변경은 하지 않는다.
