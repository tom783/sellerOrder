본 것: 전용 워크트리 `tom783/T277-17-g09-convergence` · 고정 main `178e9f367693c0603c8e20477b83419b06159d8f` · 지정 DB revision `982de666a3dab4eadb1359fc77346ab7619ed9f0` · 기획 PR #19 head `d76072fa9059e7d7f89c6c933bd18c66a2acd172` · 관찰 2026-12-14 KST · 문서/DDL 정적 검토만 수행.

# R39: GAP-10·11·12 DB 사전 검토 입력

조정자의 추가 읽기·설계검토 요청에 대한 결과다. T277-17 G09-A~L 구현이나 T277-26 보관 migration의 범위·정책 변경 승인이 아니다. 원장 R39 답변은 조정자가 한 번에 전달한다.

## 1. 고정 출처와 판정 범위

- [지정 DB draft.6](https://github.com/tom783/sellerOrder/blob/982de666a3dab4eadb1359fc77346ab7619ed9f0/docs/contracts/DB.md): §3.5 `193~197`, §6.5 `635~649`, §6.6 `651~667`, §9.1 `754`, §11.2.2-e `1295~1313`, §11.3 GAP-10~12 `1323~1325`행. 이 파일·schema·migration은 고정 main과 차이 0이다(`git diff 982de666a3dab4eadb1359fc77346ab7619ed9f0 178e9f367693c0603c8e20477b83419b06159d8f -- docs/contracts/DB.md packages/db/schema.sql packages/db/migrations`).
- [기획 PR #19](https://github.com/tom783/sellerOrder/pull/19)의 위 head를 `gh pr view/diff` 및 `git fetch origin pull/19/head`로 읽었다. 관찰 시 OPEN·mergedAt/mergeCommit 없음·리뷰 없음이다. CI 성공을 기획 승인/병합으로 바꾸지 않는다. SERVICE_SPEC의 판 이름은 r7이지만 바이트는 main과 다르다.
- 기획 원문: [PR head SERVICE_SPEC](https://github.com/tom783/sellerOrder/blob/d76072fa9059e7d7f89c6c933bd18c66a2acd172/docs/SERVICE_SPEC.md#L259) `259`행 BR-018, `419`행 SCR-11, `754`행 TRN-PRD-11. planning 원장 `4113`행 effects도 변경됐다. 이 정책 후보를 이미 반영한 DB라고 말하지 않는다.
- 물리 근거는 이하 모두 고정 main의 [schema.sql](../../packages/db/schema.sql)이다. initial checksum `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939`, 보안 후속 checksum `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da`는 변경하지 않았다.
- API R39의 새 DTO/TTL은 조정자가 전달한 검토 제안이다. 현 API/YAML draft.3을 이미 수정한 계약으로 취급하지 않는다.

## 2. GAP-10: 공개 form 선택과 접수

**판정: 선택 목록 DTO 분리는 저장 의미와 맞는다. 제출 행의 선택 listing 영속 연결은 후속 저장 계약·migration이 필요하다.**

| 항목 | 실제 DB 보장 | 남는 일/제안 |
| --- | --- | --- |
| form의 선택 목록 | `order_form_lines` `1823~1837`행, UNIQUE(seller,form,listing) `3760`행, form/listing/option 각각 tenant FK `8811~8827`행 | FK 세 개만으로 listing–option 상호 일치까지 보장하는 것은 아니다. `so_relational_guard` `222~224`행과 지연 trigger `6650`행이 목록 INSERT/UPDATE 시 활성 mapping_rules의 같은 seller/listing/option을 검사한다. mapping 자체가 나중에 바뀌어도 form 행이 자동 갱신/검사되는 구조는 아니다. 제출 transaction에서 현재 mapping·옵션·판매 가능성 재검사가 필요하다. |
| 공개 제출 접수 | `intakes` `1416~1441`행의 form+receipt 필수 CHECK, submission_receipt_id UNIQUE `3384`행, tenant FK `7891~7899`행; guard `232~234`행이 public_form actor와 form 귀속을 검사 | receipt+intake 관계는 있다. `intake_lines` `1390~1410`행에는 listing_id/form_line_id가 없다. 같은 옵션으로 연결된 여러 listing 중 제출자가 선택한 하나를 현재 구조로 보존할 수 없다. |
| 선택된 listing의 원본 | 현 저장에는 없음 | 접수 행에 `source_form_line_id`를 추가하고 `(seller_id,intake_id,order_form_id)`의 접수 소속 및 `(seller_id,order_form_id,source_form_line_id,sale_option_id)`의 선택 소속을 복합 FK로 보장하는 안을 제안한다. 이를 위한 UNIQUE와 form-line 참조 ID/option 불변 규칙을 함께 정한다. form/listing/option을 각각 독립 FK로만 연결하지 않는다. 최초 선택의 FK와 제출 당시 현재 mapping 재검사는 서로 다른 책임이다. |
| 상품·옵션·표시가 | 상품은 선택 option→product, 표시가는 선택 listing의 현재 `price_krw`; NULL 유지(`sales_listings` `2260~2283`행) | create/GET은 구매 수량·실구매 합계를 만들지 않는다. 제출은 listingId+quantity를 검증하고 서버가 판매 경로/option과 알려진 가격을 해석한다. 수량으로 표시가를 곱해 실구매 금액으로 확정할 수 있는지는 단가/합계 정책·어댑터 근거가 필요하다. 미상은 NULL, 실제 0원과 구분한다. |
| 접수 source/amount/확정 | `intakes.sales_source_id NOT NULL`은 헤더 판매 경로다. `intake_lines`에는 행별 source·sale amount가 없다. form 접수의 seller/payment 확인 자동 금지는 DB 계약 §3.5 `195`행·§3.4 `168`행에 있다 | 행별 source/금액 저장은 G09-G와 접점이 있지만 GAP-10 제출 선택 보존을 T277-17에 자동 편입하지 않는다. 담당·작업 경계를 개발 총괄이 지정해야 한다. 현 CHECK는 **등록됨이면** order·두 확인 시각이 있다는 필요조건이고 반대 방향이나 해당 form의 최초 접수에서 두 확인값이 NULL이라는 조건까지 보장하지 않는다. BE 검증과 필요한 DB guard를 후속 계약으로 확정한다. |

같은 멱등 요청은 기존 receipt와 접수 참조를 먼저 찾아 동일 결과를 돌리고 새 행을 만들지 않는다. 새 요청만 form/grant 만료·현재 선택/option·수량을 검사하고 receipt+intake+lines를 같은 transaction으로 만든다. 공개 form 기본 TTL은 이번 R39 제안으로 정해지지 않는다. 이전 선택 목록을 삭제해 과거 접수 참조를 깨뜨리지 않는 호환/폐기 경계도 후속 DB 계약에 포함한다.

## 3. GAP-12: 공급가 비움 구간

**판정: 제안 의미는 PR #19의 BR-018과 맞지만 현 NOT NULL/불변 이력으로는 구현할 수 없다. 기획 승인 판 고정 후 별도 DB 계약·후속 migration이 필요하다.**

현 `option_cost_versions` `1801~1813`행은 amount_krw NOT NULL·0 이상, initial_backfill=(effective_from IS NULL)이다. `4669`행은 옵션당 최초 판 하나, `3736`행은 동일 effective_from 중복을 막고 `6643`행은 UPDATE/DELETE를 막는다. `order_items`의 `(seller,option,cost_version)` FK `9043`행은 다른 옵션 원가 연결을 거부하지만 결제 시각에 맞는 판 선택 자체는 보장하지 않는다.

제안 모델은 기존 이력에 `value_state IN ('value','cleared')`를 추가한다. 기존 행은 모두 value로 backfill하고 금액·시각·ID·FK는 보존한다. amount_krw는 nullable로 바꾸되 `value이면 amount IS NOT NULL AND amount>=0`, `cleared이면 amount IS NULL AND initial_backfill=false AND effective_from IS NOT NULL`의 분기 CHECK를 둔다. CHECK의 UNKNOWN 통과를 피하도록 IS NOT NULL을 명시한다. 0원은 value·0이며 cleared와 다르다.

- **최초 누락:** 이력 0행이다. 처음부터 null 또는 이미 cleared에서 null 재요청은 새 판/유효 경계를 만들지 않는다. 같은 요청 receipt는 재사용한다.
- **첫 실제 값:** 옵션에 과거 value가 한 번도 없을 때만 initial_backfill=true/effective_from=NULL인 값 판 하나를 기록한다. 최초 판의 과거 범위는 음의 무한대부터 첫 후속 경계 전까지다. 기존 최초 판 UNIQUE를 유지한다.
- **후속 값/비움/재입력:** 승인된 서버 사건 시각 T를 recorded_at/effective_from에 고정한 새 이력만 추가한다. 다음 판의 T 전까지 `[T,next_T)`가 해당 값/비움 구간이다. 빈 구간의 결제 건은 모름이다. 재입력은 유효한 최초 판이 이미 있으므로 과거 소급하지 않는다. 과거 행을 UPDATE하거나 과거 cost_version_id를 최신 값으로 일괄 교체하지 않는다.
- **경합:** 같은 sale_option 행을 잠그고 기존 CAS 판을 검사한 뒤 최신 값과 최초 기록 존재를 확인한다. 첫 입력 경쟁/clear 경쟁도 같은 잠금 순서를 쓴다. 서버 시각이 기존 경계와 같거나 더 이전이면 과거 구간을 덮어쓰거나 임의 +1마이크로초를 만들지 않고 충돌/재시도 조건을 정한다. monotonic 경계·첫 판 자격·동일 null 무변경은 row CHECK만으로 해결되지 않으므로 DB 제한 쓰기 함수/guard와 BE transaction을 함께 계약한다.
- **조회:** 결제 시각에 맞는 판을 고르고 cleared 판 또는 최초 미입력을 amount:null로 투영한다. 기록 시각·효력 시각을 제공하되 첫 미입력의 시각은 지어내지 않는다. 과거 결제 건에 늦게 첫 값이 입력되는 초기 소급은 기존 BR-018 규칙대로 별도 적용/조회 책임을 명시한다. 구 reader가 항상 금액 비NULL로 가정하므로 새 writer를 열기 전에 소비자 타입/조회 전환이 필요하다.

현재 이력의 유효구간은 시작점만 가진다. 다음 경계를 정렬해서 끝을 유도하는 안이면 과거 불변 행을 수정할 필요가 없다. 물리 valid_to나 범위 타입을 의무로 추가하지 않는다. 다른 두 writer가 유효구간을 겹치게 만들지 못하는 DB 보장과 실제 시험은 후속 구현에서 필요하다.

## 4. GAP-11(인증): TTL·proof·종료

**판정: 절대시각 열·연결/receipt FK는 이미 있다. 정확 TTL·불변성·요청 시 현재 권한/경합 보장은 아직 구현되지 않았다. 제안 TTL은 DB draft.6의 확정 수치가 아니다.**

| 항목 | 현 DDL/계약 | 제안 검토·필요한 후속 |
| --- | --- | --- |
| OIDC 10분 | `oidc_login_transactions` `1755~1776`행: issued/expires/consumed와 hash·state. `so_oidc_consume_guard` `168~178`행: pending→exchanging 때 fresh DB 시각으로 OLD.expires_at 검사, consumed 재변경·terminal 되돌림 거부 | 10분 CHECK·issued/expires/hash 불변 guard는 없다. pending인 동안 만료를 먼저 늘리는 UPDATE가 전용 불변 guard로 차단되지 않는다. issued_at/expires_at/state_hash/nonce_hash/login_cookie_hash의 발급 귀속을 고정하고 TTL 관계를 제약한다(업무 state는 허용 전이를 유지한다). callback은 조건부 UPDATE의 영향행 1개로 소비하고 외부 교환 뒤 완료 기록 전 user/연결/종료 차단을 다시 검사한다. 잠금 대기 후 fresh DB 시각을 쓴다. |
| signup 15분·owner 12시간 | `seller_sessions` `2356~2376`행: 절대 issued/expires, kind와 seller NULL 분기, source XOR·교체 쌍. 현 CHECK는 issued<expires뿐. `session_issuance` `6734`행은 AFTER INSERT만 | kind별 정확 TTL 및 issued/expires/token/user/source 불변 guard 필요. 만료를 UPDATE로 연장하지 않는다. 현재 guard `274~302`행은 발급 당시 연결·종료·최신 필수 action=agree를 보지만 현재 배포 문서 판 일치나 매 요청 만료를 자동 보장하지 않는다. 요청 인증에서 `DB now<expires_at AND revoked_at IS NULL AND replaced_at IS NULL`과 현재 user/연결/종료·문서 판을 검사한다. |
| 교체 proof | DB §6.5 `647`행, receipt.source_signup_session_id 및 같은 user 결과 FK/세션 교체 guard `327~351`행 | 교체 source proof는 원 expires_at 전·명시 revoked_at 전의 **동일 user+operation+UUID+digest 기존 receipt**만 허용한다. replaced_at을 일반 권한으로 되살리지 않는다. 응답/CSRF/토큰은 hash에서 복원하지 않고 새 owner 쿠키도 발급하지 않는다. owner 인증도 현재 유효할 때 기존 receipt만 확인한다. 미완료는 임의 성공으로 만들거나 TTL 삭제하지 않는다. |
| logout·closure 경합 | §3.5 `197`행의 signup 로그아웃 허용처럼 보이는 일반 문구와 §6.5 `649`행 owner-only가 충돌. closure는 user/연결 잠금·전체 차단(§6.6 `653`) | §3.5는 owner-only로 교정해야 한다. logout은 해당 owner 세션만 revocation commit부터 무효이며 카카오 연결·기기·다른 세션을 종료하지 않는다. source signup proof를 owner logout만으로 일괄 회수한다는 정책은 제안에 없다. 모든 proof 차단은 계정 종료/명시 회수 규칙이다. 재생/가입 transaction과 logout/closure가 같은 user→연결→세션→receipt 순서로 직렬 검사하도록 BE와 정한다. TTL 만료는 권한 종료이고 FK/audit/receipt의 물리 정리 시계가 아니다. |
| 활성 동의판 | consent 이력은 제출 당시 판이며 활성 registry가 아니다. 현 가입/세션 guard는 최신 action만 확인 | 읽기 전용 배포 설정을 원본으로 하는 안이면 새 DB registry가 필수인 것은 아니다. 요청이 본 판과 수용 판을 동의 receipt/events에 고정하고 배포 중 판 전환 race를 처리해야 한다. DB에 활성판이 없는데 DB가 현행 판 일치를 이미 강제한다고 쓰지 않는다. |
| 카카오 callback | §6.6 `661~665`행과 inbox/closure 단계, FK·완료 guard `22~35`행 | 200/3초는 영속/완료 보장이 아니다. 귀속 불명은 ambiguous·현재 접근 잠정 차단/운영 대조를 유지하고 **새 탈퇴 효력/30일 파기 시작으로 만들지 않는다.** 기존 명확한 탈퇴는 계속 처리한다. 외부 상관 한계/DB 불가 유실을 DB 저장만으로 해결했다는 판정은 불가하다. |

FK의 감사 보존과 권한 검사는 다르다. 만료 행을 삭제해야만 token이 무효가 되는 구조로 만들지 않는다. 세션 회수와 제한 receipt 확인 중 하나가 먼저 검사된 뒤 다른 작업이 commit되는 경합은 HTTP/BE 실제 통합 시험이 필요하다.

## 5. R38 계정 종료·재가입·재동의의 저장 영향

| 새 기획 의미(PR #19, 아직 미병합) | 재사용 가능한 현 모델 | 새 계약/작업이 필요한 부분 |
| --- | --- | --- |
| 세 경로 모두 탈퇴, 첫 유효 접수 T부터30일 | owner reason 두 종류·webhook source, 같은 연결 UNIQUE closure와 requested_at·inbox.first_received_at, users.withdrawn_at/disabled_at 및 연결·기기 회수 단계 | DB draft.6 `754`행은 T 미정이다. 최초 **명확히 귀속된** 유효 탈퇴의 immutable effective_at/closure 참조·T+30일을 명시하고 재시도/회수 완료로 재기산하지 않도록 후속 계약 필요. ambiguous 최초 수신 시각을 T로 소급하면 안 된다. requested_at에 단순 alias를 붙이는 것만으로 user 전체 단일 최초 효력/불변성이 보장되지 않는다. 현 closure 완료 guard는 완료 조건이며 접수 시 전체 차단 원자성과 효력 시계 불변 guard를 대신하지 않는다. |
| 처리 중 재가입/철회 금지, 전체 파기 뒤 새 가입 | 현재 연결/closure가 있으면 세션 발급 차단. `users.auth_subject UNIQUE NOT NULL`(`2677`, `4640`행), seller.owner UNIQUE | 구 user가 실제 삭제된 뒤 새 user/seller를 만들 수는 있으나, 전체 파기 완료 증거·공유 참조/FK 종료·외부 원장 종료는 현 schema에 구현되지 않았다. 만료일 경과만으로 재가입을 열지 않는다. 과거 user/seller/동의·세션·receipt를 새 가입에 재사용하지 않으며, 늦은 callback은 새 가입 귀속을 추측하지 않는다. 예전 sub 연결을 조기에 지우고 전부 파기로 간주하는 우회도 금지한다. |
| 다음 로그인에서 개정 필수 문서 재동의 | user_consent_events는 새 판 agree/decline 추가 가능 | 현 signup은 completed user/seller를 거부(`so_session_guard` `289~292`행), succeeded signup receipt는 seller 생성/가입 세션 교체를 전제한다. 기존 seller를 유지한 재동의 제한 문맥을 signup으로 위장할 수 없다. 별도 제한 인증 문맥·멱등 receipt·기존 seller 유지·문서판/동의 CAS·owner 발급 경계를 API/DB로 수렴하고 필요한 후속 migration을 배정해야 한다. |

여기서 **인증 GAP-11(G11-A~D, T277-18)**과 **T277-27의 파기 잔여(GAP-07 및 기록에서 쓰는 파기 GAP-11 표현)**는 다른 대상이다. 후자의 원장 카드는 공유 JSON 참조 분리·intake↔order 행 대응·최소 파기 증거/retention_steps·DB 밖 원장 종료를 다룬다. 계정 종료 정책 보강이 T277-26/27에 영향을 주지만 이번 읽기 요청은 해당 구현 범위를 변경하지 않는다. 개발 총괄이 승인 입력 판·작업/소유 경계·DB PR 직렬 순서를 지정해야 한다.

## 6. 조정자 전달 판정과 미실행

R39에 대한 답은 **조건부 수정 제안**이다. GAP-10의 선택 목록 DTO·listingId 제출, GAP-12의 값/비움 판, 인증 TTL/proof/owner-only logout 방향은 위 조건으로 설명 가능하다. 현 저장으로 모두 해소됐다는 승인은 불가하다. 특히 선택 listing 접수 FK, 공급가 cleared 이력, TTL/발급 불변성, 탈퇴 효력 시계·전체 파기 뒤 새 가입·기존 seller 재동의 제한 문맥은 각 후속 DB 계약/실행 경계가 필요하다.

실제 DB/동시성/HTTP/OIDC/카카오/운영 적용·파기·복원은 미실행이다. 새 테스트·schema/migration·API·repository·업무 transaction·CI·기획 파일을 수정하지 않았다. G09-A~L와 GAP-10~12를 구분하며, 이 검토로 T277-17 G09 항목을 제외/완료 처리하지 않는다.
