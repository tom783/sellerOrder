본 것: T277-17 초안 `cd3a96f94adbf39930f31fc41a649e3b64ff26e6` · 추가 고정 입력 `ed72fdef7e1e931ad4e5dfefacd13bdc01add6b6`의 DB draft.6/병합 T277-26 · R47/R48/PR24/R49 전달 원문 · 2026-12-14 KST 정적 대조. DB·BE·CI·운영 실행 없음.

# T277-17 R49 후속 저장 변경 계획

이 문서는16fc8e8 당시 정적 검토/승인 이력이다. 현재는 고정 f45d5d6 + B/C e98b253·R51/PR27·R53/R54로1차 구현이 재개됐다. 아래 과거 block/질문/NULL 보류 표현은 현재 지시가 아니며 실제 구현/검증은 [DB draft.7](../contracts/DB.md) §12와 [1차 검증 기록](T277-17-core-verification.md)을 따른다.

현재 허용 범위는 **독립 정적 검토와 문서 보존**이다. PR #14 병합 선행만 해소됐다. 지정 기획/API draft.4 실제 main 입력과 개발 주관 resume 전에는 DB.md·schema·migration·검증 코드·앱·API·CI를 변경하거나 DB 시험을 실행하지 않는다. 이 문서의 구현/시험은 다음 DB PR의 계획이며 완료 증거가 아니다. 전체 G09-A~L 대조와 A·B·C·H 1차 경계는 [수렴 초안](T277-17-g09-convergence.md)에 유지한다.

## 1. 입력 판과 재현

기존 저장 대조 기준 `178e9f367693c0603c8e20477b83419b06159d8f`와 브랜치 head `cd3a96f`를 보존했다. `git fetch origin main`으로 관찰한 `origin/main=61b82d2645371181517ad022b7b3dafad4dab32b`는 자동 승인 입력으로 쓰지 않았고 브랜치에 merge하지 않았다. 이번 추가 비교 범위는 지정된 **ed72fdef**의 DB·보관 migration/schema와 관련 승인 기획이다.

| 별칭/고정 파일 | SHA-256 또는 근거 |
| --- | --- |
| RM = `packages/db/migrations/20261213143000_order_retention.sql` | `c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a` |
| RS = `packages/db/schema.sql` | `73bcece799bcdc5f3dbafe4660801d2a9e8c4be2ce5139c289a5c3e5d94c9c5d` |
| RD = `docs/contracts/DB.md` | draft.6, `61d83759eafddc811fe70c491e8b102742ad636c0c1def1c32f583166bbec344` |
| RP = `docs/planning/index.json` | `5b29bd1bf37f5bb32d15850b96b3a7a35f185316eb19876c305f4f72c14127b4` |
| RF = `docs/SERVICE_SPEC.md` | `a2636b5fdfbaac89b143c981eb272d2d7893cc182715e369d730b27092628819` |
| 최초 migration `20261213133000_initial.sql` | 178e9f3/ed72fdef 모두 `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939` |
| 보안 migration `20261213140000_snapshot_context_and_function_defaults.sql` | 두 판 모두 `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da` |
| 추가 승인 전문 | 조정자 보존 `/tmp/T277-17-approved-storage-r47-r48-pr24.md`, SHA-256 `f85954c43197e796b271301e7cb19e3c94f8de48dcd3e082067f86846411f334`. 조건을 §2에 보존하며 임시 파일만을 재개 근거로 삼지 않음 |

`RM:390`은 ed72fdef의 위 migration 390행을 뜻한다. 재현은 `git show ed72fdef7e1e931ad4e5dfefacd13bdc01add6b6:<경로>`와 `nl -ba`/`rg`로 한다. DB.md는 기존 기준 대비 22행 추가, 보관 migration 신규, schema는 보관 실제 catalog 투영으로 변경됐다. 최초 두 migration은 바이트 동일이다. 이번 브랜치에는 이 파일들을 가져오지 않았다.

[PR #14](https://github.com/tom783/sellerOrder/pull/14)는 gh 재조회에서 MERGED, head `19e1152dbee1f546b80afbae64bcc9e7d5d596a7`, merge ed72fdef, mergedAt `2026-12-13T16:27:05Z`였다. [개발 총괄 검수](https://github.com/tom783/sellerOrder/pull/14#issuecomment-7675928988)는 그 head의 CI/PG17 재실행을 보고한 **타 검수자의 선행 증거**다. 이를 이번 워커의 DB 시험 결과나 API/운영 통합 증거로 쓰지 않는다.

## 2. R47/R48와 PR24의 추가 승인 조건

출처는 개발 총괄 R47 `msg_94ee40775c96`, 풀스택 R48 `msg_7c23a9482c73`, 개발 총괄 PR24 인계 `msg_4602ef761450`다. R49 실제 답은 조정자가 지정한 `msg_12f0a7d4f612`이며 원장 T277-17 note/PR14 검수 링크와 추가 지시 `msg_fa3e3c830f39`로 읽었다. 다음은 설계 승인 입력이고 저장 구현은 아직 없다. 이번 조회/문서 무결성 확인은 [정적 기록](evidence/T277-17-r49-static.log)에 분리한다.

| 대상 | 보존할 승인 조건/담당 |
| --- | --- |
| H 불변 읽기 한계 | `job_input_snapshots.read_deadline_at`에 명시 기한 없는 서버 읽기의 **최초 scheduled_at+enqueue 당시 승인 종류 상한**을 enqueue transaction에서 한 번 저장. inputRevision/정책판/최초 예정 시각과 묶고 모든 attempt가 같은 판을 참조. R45의 order.collect 30분/claim.read 15분/product.list 60분은 신규 Job 생성의 서버 상수 한 곳이 원본. 이후 상수 변경·재시도·재인수로 과거 입력을 재계산/연장하지 않음 |
| H 만료/인수 구분 | F-2는 잠근 Job의 입력 snapshot과 fresh DB now≥read_deadline_at으로 TRN-JOB-20/21 종결. snapshot 없으면 추정 인수/종결 금지. 실제 인수 jobs.not_after는 min(read_deadline_at, 적용 업무 창 끝), 창 비대상이면 read_deadline_at. 명시 업무 기한의 기존 경로 유지. jobs.not_after/recovery_epoch의 인수 전 NULL 동치와 attempt 비NULL·started_at<not_after를 보존. 가짜 인수/epoch·jobs 중복 deadline/숫자표 없음 |
| 수집 지연 분기 | `kind=collection_delayed`, nullable `read_operation_kind`는 이 종류에서만 필수이며 승인3종만 허용. cause_domain=connection·category=`연결·실행기` CHECK. 다른 종류의 read_operation_kind는 NULL, 전체 kind를 닫힌 enum으로 바꾸지 않음 |
| 열린 중복 방지 | 열림/긴급/담당중/미룸의 seller+connection+read kind 전용 부분 UNIQUE. 기존 열린 원인 UNIQUE는 수집 지연만 제외하고 나머지 종류의 유일성을 그대로 유지. NULL로 기존 중복을 허용하지 않음 |
| 근거 관계 | `exception_job_evidence(seller_id,exception_id,job_id,state_event_id,role)`: `opening_skip` 정확히 2행, `resolving_success` 해소 시 1행. opening은 서로 다른 Job·같은 seller/connection/kind·TRN-JOB-20/21·read_deadline_passed/system, resolving은 같은 연결/kind의 성공 사건. 같은 tenant/Job/exception 소속 FK와 지연 guard. 자유 JSON·원문·중복 counter 없음 |
| F-2 원자성 | 연속은 같은 연결/kind의 최근 서로 다른 종결 Job 두 건이 모두 해당 skip인 경우. 판단은 F-2. 두 번째 skip+예외+opening 2행, 같은 범위 성공+resolving+자동 해소는 각각 같은 transaction. DB는 저장 무결성/카탈로그, 종결 실행·순서 판단은 풀스택 |
| API 투영 | collection_delayed에서 `collectionScope={connectionId,readKind}` 필수, causeType=connection·causeId=그 connectionId·category=연결·실행기. 다른 예외 collectionScope=NULL. Connection.name+kind로 대상 표시, productId/salesOptionId/productName=NULL, optionName="", affectedCount=1. Job.decisionCode=read_deadline_passed·정책판/이유는 같은 사건에서 투영. 공개 event ID/원문/readDeadlineAt 추가 없음. 조회 Job.notAfter는 미발급 NULL, lease 응답은 비NULL |

[PR #24](https://github.com/tom783/sellerOrder/pull/24)는 gh 재조회로 MERGED, head `1b35df8d7215e83824af7d0b7d72ed52a7875fd2`, merge `ef070c7679d1a994a770fb60d19a980696784570`, mergedAt `2026-12-13T16:16:10Z`였다. 이 merge는 ed72fdef의 조상이다. RP:3548의 **TRN-EXC-12 담당중→자동해소됨**과 RP:6032 SCN-EXC-07, RF:682·854를 읽었다. 일반 전이이며 system의 원인 해소 감지+BR-014 재검증이 조건이다. 수집 지연 전용으로 제한하거나 담당중 진입을 막거나 수동 해결로 우회하지 않는다. 자동 해소 시각·이유는 일관된 사건 원본에서 투영한다. 알림 없음/열린 화면의 ‘이미 해소됐어요’는 API/F-2/UI 소비 조건이다.

이로써 초안 cd3a96f의 ‘논리 한계 저장 위치·수집 지연 wire 값·담당중 자동 해소 정책 미정’은 **승인 의미를 수령한 상태**로 바뀐다. ed72fdef의 RS에는 이 신규 입력 테이블/예외 열/근거 관계/EXC-12가 아직 없다. **정책 승인과 DB/API 실제 반영·통합 실증은 구분**한다. 지정 API draft.4의 실제 파일/판은 아직 이 워커에게 구현 입력으로 인계되지 않았다.

## 3. R49-1: cleanup의 수동 폐기 권한

**정적 발견:** RM:379~400의 `so_discard_intake(uuid,text)`는 SECURITY DEFINER이고 app/cleanup 모두 EXECUTE가 있다. RM:390은 manual·확인필요·seller.owner_user_id=`so_user_id()`만 검사한다. RS:1066~1070/1497~1501에서 seller/user identity는 사용자 설정 GUC다. RM:126~133은 seller 존재만 검사하며 호출자의 수동 폐기 capability를 검증하지 않는다. 따라서 cleanup이 owner UUID를 GUC로 설정하면 manual 분기에 도달할 수 있는 구조다. 실제 공격/DB 실행은 하지 않았다.

**후속 변경안:** 함수 인수/GUC와 DB 역할 capability를 분리한다. cleanup이 호출할 기존 진입점은 auto/payment만 수용하고 **manual은 상태·기한·기존 폐기 여부와 무관하게 권한 검사에서 거부**한다. 수동 폐기는 별도 app 전용 진입점으로 분리하고 owner actor/seller 일치를 다시 검사한다. 자동 기한을 이미 지났으면 기존 TRN-INT-10/원 기한 우선 의미는 수동 전용 경로에서도 보존한다. 공통 실행 primitive가 필요하면 owner만 실행하고 PUBLIC/app/cleanup의 직접 권한을 주지 않는다. app 전용 이름/BE 호출 전환은 resume 뒤 계약으로 고정하며 repository는 풀스택이 바꾼다.

공유 SECURITY DEFINER dispatcher에서 app 전용 helper를 대신 호출하면 owner 권한으로 다시 통과하므로 권한 분리가 되지 않는다. 함수 내부 `current_user`도 owner이므로 그것을 원 호출자라고 검사하지 않는다. **직접 진입점 EXECUTE ACL+역할 membership**이 권한 원본이며 GUC는 기존 신뢰 서버의 actor/tenant 문맥일 뿐이다. 초기 migration:11~12는 owner membership만 차단하므로 cleanup→app 승격 불가도 확인해야 한다. 실서비스 cleanup 로그인에는 app/owner/admin 권한·역할 멤버십이 없어야 하며 필요한 최소 DB 검사/배포 사전 조건을 다음 PR에 명시한다. 역할 생성/credential/서비스 연결 변경은 DevOps 인계다.

향후 부정 시험은 **cleanup만 상속/SET ROLE 가능한 실제 비-superuser 격리 로그인**으로 한다. superuser가 `SET ROLE cleanup`한 결과만으로 원 로그인 승격이 차단됐다고 판정하지 않는다. owner UUID/타 seller/임의 custom GUC 변경, 허용 역할 전환 후 manual 호출·app 수동 진입점·owner primitive 직접 호출이 모두 거부되고 intake/event/outbox가 그대로인지 확인한다. `SET ROLE app/owner`도 거부돼야 한다. 정상 auto 7일·payment 도래, app owner 수동, 기한 지난 수동의 원래 자동 시각 우선·재요청은 별도 정상 사례다. 이 권한 수정은 T277-27 개방 전 필수지만 전체 기록 파기를 개방하지 않는다.

## 4. R49-2: receipt 공유와 계정 종료 부모 흡수

**정적 경로:** RM:1077~1086은 삭제 집합의 자식이 참조하는 command_receipts를 역으로 추가한다. 다음 순회 RM:1039~1050은 그 receipt를 참조하는 모든 FK 자식을 다시 넣는다. RS:10067의 `account_closure_requests.owner_receipt_id`(seller 복합 FK `fk_265`)가 여기에 포함된다. 이 FK는 여전히 RESTRICT지만 삭제 집합 소유권을 뜻하지 않는다. RS:1540~1572의 owner closure는 receipt가 필수이고 계정 종료 상태/요청·완료 시각을 가지며 주문 기록 파기 기한은 없다. RM:1110~1114의 미도래 검사는 order_items/intakes만, RM:1115~1123의 공유 검사도 order_items 참조만 본다.

따라서 **명시 FK가 있다는 이유로 계정 종료 부모를 먼저 삭제 집합에 흡수하고 ‘집합 밖 소비자 없음’을 만족시키는 방식은 안전하지 않다.** 실제 삭제 성공을 관찰한 것은 아니다. 특히 account_closure_attempts는 RS:1512~1531에서 user 소속이고 seller_id가 없어 현재 범용 순회의 seller_id 가정에도 맞지 않는다. 이 오류에 우연히 걸리는 것을 보호 제약으로 쓰지 않는다.

**최소 후속 변경안:** receipt 후보를 추가할 때부터, 그리고 최종 잠금/삭제 전 검증에서, 해당 receipt의 **account_closure_requests 참조가 하나라도 있으면 명시 `55000`으로 차단**한다. closure가 이미 삭제 후보 집합에 들어왔더라도 똑같이 차단한다. 계정 종료 관계로 재귀 진입하기 전에 검사하여 다른 테이블의 우연한 열 오류보다 앞서 실패하게 한다. 공유 receipt의 그 밖의 typed 소비자도 명시 소유 집합 밖 참조가 있으면 차단하며, closure/auth 생명주기를 주문 자식으로 편입하지 않는다. FK/owner_receipt_id를 NULL로 바꾸거나 receipt를 옮기거나 부모까지 지우는 우회는 금지한다. 계정 종료 보존 기간/전체 계정 파기 순서는 T277-27/34의 승인 계약 없이 여기서 만들지 않는다.

후속 검증은 도래 주문→동일 receipt를 쓰는 업무 자식과 owner closure를 구성하여 `55000`과 transaction rollback을 확인한다. accepted/running/retry_wait/completed closure, closure가 이미 후보에 흡수된 경우, 다른 주문 소비자·타 tenant 참조를 각각 구분한다. 적법한 FK/actor fixture를 쓰며 receipt·closure·attempt·주문·이력·outbox/단계의 행/값이 바뀌지 않아야 한다. 비공유 정상 제한 집합은 owner primitive에서만 기존 인수 경계에 따라 확인한다. 공개 `so_purge_record`는 RM:1173~1177처럼 **계속 항상 55000**이어야 한다. 공개 gate 때문에 private 검사를 호출할 수 없었다는 결과를 private 검사 통과로 기록하지 않는다.

## 5. R49-3: 지연 NO ACTION의 설명 교정

RM:1013의 ‘모두 DEFERRABLE RESTRICT 유지’ 주석은 RM:773~985의 **107개 FK를 ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED로 교체한 실제 DDL**과 다르다. 예시는 order_items→orders의 fk_071(RM:775, RS:8515)·fk_275(RM:947, RS:10147)다. RS dump의 ON DELETE 절 생략은 기본 NO ACTION이며 RESTRICT가 아니다. closure의 fk_265처럼 변경 대상 밖에 남은 RESTRICT까지 모두 NO ACTION이라고 쓰지 않는다.

과거 migration 파일/체크섬은 보존한다. 다음 migration에서 `COMMENT ON FUNCTION public.so_purge_record_primitive(text,uuid)`로 변경 대상 FK의 실제 지연 검사 의미를 설명하고, 필요하면 그 명시 목록의 constraint COMMENT도 함께 남긴다. catalog가 이미 맞으면 FK를 재생성하거나 동작을 바꾸지 않는다. schema snapshot은 후속 적용 catalog에서 다시 투영한다. RD §10.5의 후속 문구에는 **같은 transaction에서 참조 부모를 삭제한 뒤 같은 키를 재삽입하면 최종 참조가 유효하여 통과할 수 있는 의미 변화**를 명시한다. 이는 즉시 RESTRICT와 다르며, 삭제 허용이 무조건이라는 뜻은 아니다.

향후 검증은 107개 명시 대상의 `pg_constraint.confdeltype='a'`, `condeferrable=true`, `condeferred=true`와 대상 밖 FK의 기존 값 보존, COMMENT 이후 FK OID/동작·owner/ACL/search_path 보존을 확인한다. 실제 orders/order_items fixture에서 자식 유지 상태의 부모 삭제→같은 키/필수 값 재삽입→SET CONSTRAINTS IMMEDIATE 성공과, 재삽입 누락 시 `23503`/rollback을 대조한다. 별도 모형 테이블만으로 실제 FK 의미를 검증했다고 하지 않는다. R49가 승인한 것은 후속 설명 교정이며 과거 파일 수정/추가 의미 변경이 아니다.

## 6. R49-4: 종결 주문의 원 사건과 NULL 시계

### 6.1 승인 기획 경로와 실제 저장 차이

| 승인 경로(ed72fdef의 RP/RF) | 요구하는 이행 효과 | 실제 DB의 보장/공백 |
| --- | --- | --- |
| 발주 전 즉시 취소 TRN-CAN-01, RP:2899/RF:616·SCN-CAN-01 RP:5422/RF:828 | 이행 축 보류→이행중단. 주문 축은 TRN-ORD-04/05 뒤 TRN-ORD-07(RP:2076/RF:540)에 대응 | cancel 사건만으로 fulfillment 전이/원 시각을 강제하는 교차 aggregate 제약이 없다 |
| 발주 전 요청 뒤 판매처 승인 확인 TRN-CAN-02→09, RP:2994/RF:624·SCN-CAN-02 RP:5438/RF:829 | TRN-CAN-09 효과에 BEH-ORDER 이행중단이 명시됨 | 취소완료 claim.closed_at 사건만 있으면 보관 시계가 생기는 것이 아님 |
| 발주 뒤 취소 확인 TRN-CAN-09/21, RP:3071/RF:630; 품절 취소 TRN-ORD-19, RP:2224/RF:552; 출고 중지 뒤 취소 TRN-ORD-28, RP:2341/RF:561 | 모두 이행중단. 이미 취소된 주문 송장 수령도 TRN-ORD-31(RP:2379/RF:564)로 이행중단 | 종결 상태 전이/event가 존재해도 stopped_at 자체가 NULL일 수 있는 제약 공백이 별도로 있음 |
| 이행중단 뒤 가림 TRN-ORD-33, RP:2406/RF:566·SCN-ORD-16 RP:6469/RF:871 | 열린 claim이 없으면 중단 뒤30일 가림 | 정책상 ‘이행 전 취소는 가림 대상 제외’라는 근거가 아님 |

**읽은 승인 취소완료 경로에는 이행중단을 생략하는 정책이 없다.** 취소거부/고객철회처럼 claim만 종결되고 주문 이행은 이어지는 경로는 주문 자체의 종결과 구분해야 하므로 모든 claim.closed_at을 주문 종료로 승격할 수 없다. 기획상 중단 의무와 실제 DB에서 그 사건/시각의 존재가 보장되는지는 별개다.

RS:2125~2140은 dispatched_confirmed_at/stopped_at을 nullable로 두며 종결 state와 연계한 존재 CHECK가 없다. RS:1264~1302의 상태/event guard는 같은 aggregate의 허용 방향/version/동일 transaction 사건만 검사한다. RM:487~493의 지연 source-evidence trigger도 **시각이 있으면 사건을 요구**하지만 반대로 종결 state/event가 있으면 시각이 반드시 있다는 제약은 아니다. 그러므로 다음 두 누락은 정적으로 가능하며 실제 데이터에서 발생했다는 판정은 아니다.

1. TRN-CAN-01/09/21의 취소완료와 claim 종결 사건을 저장했지만 기획의 이행중단 후속 사건/fulfillment 변경을 생략한다. 교차 축 기록 의무가 DB에 없다.
2. TRN-ORD-07/19/28/31의 이행중단 전이와 그 event까지 저장했지만 fulfillment.stopped_at을 NULL로 남긴다. 시각→사건 단방향 검사는 통과할 수 있다. 발송완료 시각에도 같은 역방향 공백이 있다.

RM:437~453은 열린 claim이면 시계를 보류하며, **종결 이행 시각이 하나도 없으면 claim.closed_at이 있어도 t/basis=NULL**로 만든다. RM:459~461은 그 NULL을 order_items.retention_base_at/record_purge_due_at·order_recipients.mask_due_at에 쓴다. RM:71~75는 이 NULL 조합을 허용한다. 따라서 보관 함수가 새 종결 사건을 발명한 문제가 아니라 **기획의 종료 효과→이행 사건→원 시각 기록의 완결성이 저장/업무 transaction에서 빠질 수 있는 문제**다.

### 6.2 조정자가 개발 총괄에게 묶어 물을 질문안

> 고정 ed72fdef의 TRN-CAN-01/09/21은 발주 전 취소를 포함해 이행중단을 명시하고 TRN-ORD-07/19/28/31·33으로 가림에 연결됩니다. 현재 DB는 그 교차 축 사건과 stopped_at 존재를 역으로 강제하지 않습니다. ① 이 경로들은 취소완료 처리 transaction에서 대응 이행중단 사건 및 그 원 사건 occurred_at과 일치하는 stopped_at을 함께 확정해야 한다는 기존 의미로 수렴해도 되는지, 원 사건의 어떤 시각/정책판을 소비할지와 DB 지연 제약·BE writer 책임을 지정해 주세요. ② 수집 시점에 이미 취소되어 이행 원 사건/시각을 확인할 수 없는 행의 승인 처리 기준과 추가 확인 주관을 지정해 주세요. ③ 이행중단을 거치지 않는 별도 승인 주문 종결 경로가 있다면 전이/사례 ID와 보관 기준 원 사건을 알려 주세요. 새 기간·현재 시각 backfill·claim 종결만으로 주문 종료 승격은 하지 않으며 답 전에는 이 부분을 구현하지 않겠습니다.

질문은 새 ‘취소 후30일’ 정책을 요청하는 것이 아니라 **기존 중단/가림 계약의 원 사건과 누락 처리 경계**를 확인하려는 것이다. 타이밍/사건을 확정한 뒤에만 필요한 최소 DB 역방향/교차 축 지연 검사를 설계하고 BE가 동일 transaction으로 소비한다. 수취인가림 이후 상태에서도 원 종결 근거는 보존해야 하므로 현재 state 하나로 과거 원 시각을 지우거나 요구를 느슨하게 만들지 않는다. 과거 누락은 승인 출처 조사 없이는 추정 backfill하지 않는다.

## 7. 구현 재개 뒤 영향 검증과 DevOps 인계

| 범위 | 다음 V2에서 실제 실행할 것 | 지금 하지 않은 것 |
| --- | --- | --- |
| 설치/upgrade/history | 지정 resume 기준+후속 migration의 PG17 격리 clean install/ed72fdef upgrade, 기존3개 checksum/history/drift·재실행. 번호는 실제 main을 받은 뒤 배정 | DB 시작/접속·migration/시험 실행 없음. 과거26 동결 전수 suite 재실행 없음 |
| R49-1 | 실제 최소 로그인/ACL/역할 전환/GUC 우회 부정, 정상 owner/auto/payment·tenant·event/outbox 원자성/rollback | web/worker 실제 호출·배포 credential 통합은 BE/DevOps 별도 |
| R49-2 | 공유 receipt/closure 흡수 사전 차단, 보호 부모/자식/증거 불변·55000·미도래/타 주문/tenant·private 정상 제한 집합·공개 gate 보존 | 전체 기록/계정 파기 개방, 공유 참조 분리·최소 증거 종료 실증 없음 |
| R49-3 | 실제107개 catalog+비대상 보존·COMMENT·부모 동일 키 재삽입/누락 실패·과거 checksum 불변 | 이미 맞는 FK 재생성 없음 |
| R49-4 | 승인 원 사건/시각 입력 뒤 정상 취소·발송/열린 claim 보류·종결 시계, 누락/모순 사건·타 item/tenant 거부와 원자성 | 승인 전 새 trigger/사건/기간/NULL 채움·소급 날짜 없음 |
| H/R47/R48/PR24 | 불변 read_deadline/input/attempt, scheduled 상한 불연장·미발급 NULL, JOB20/21·EXC12 카탈로그·수집 지연 부분 UNIQUE/typed evidence의 수·소속·actor/사유·transaction 제약 | 연속 판단/성공 해소/SKIP LOCKED·SCN-JOB-15/16·SCN-EXC-07은 풀스택 F-2 통합 증거로 분리 |

실제 실행 명령·엔진 버전·입력 판·정상/부정 결과·미실행은 `docs/db/evidence`에 기록한다. 같은 사유 V2 재실행은 2회까지만 하며 초과 필요는 조정자에게 묻는다. 기존 T277-26 전수 동결 시험을 반복하는 대신 새 변경의 직접 영향과 필수 V2 인수 경계를 검증한다. DB 시험으로 BE/API/암호화/외부 객체/운영 통합을 통과 처리하지 않는다.

배포 전 인계는 DB 계약판/consumer 함수 호출/role ACL/로그인 membership을 고정하고, 새 권한 경로를 소비할 writer가 준비될 때 전환한다. 구 함수에서 cleanup manual이 차단되도록 DB 권한 경계를 먼저 보장하되 app 수동 호출 호환 변경은 풀스택과 같은 릴리스 입력으로 맞춘다. 중단 시 신규 writer를 닫고 transaction rollback/미적용 원인을 보존한다. 기존 파기 migration의 down 금지(RM:1179~1180)를 지키며 후속 roll-forward로 교정한다. 운영/공유 DB에는 실행하지 않는다.

R49-5의 RM:9~12 **IMMUTABLE+Asia/Seoul 규칙 의존성**은 낮은 위험 관찰만 남긴다. timezone 규칙/DB 환경 변경 검토 때 재현성을 점검할 사항이며 이 작업에서 함수 성격·기간을 바꾸지 않는다. R49-6의 retention suite/verify-migrations CI 연결은 개발 총괄→DevOps 별도 소유이고 CI 파일은 수정하지 않는다.

**유지 관문:** T277-27 공유 참조 분리/최소 증거 종료·전체 기록/계정 파기 `55000`, T277-29 물리 파기/객체/백업 잔존 실증, 후속34/36/35 분리와 전체 파기 증거 전 재가입 차단은 그대로다. R49-1/2를 수정해도 전체 파기가 열리지 않는다. G09-A~L 전체 완료/제외는 없으며 이번 문서 보존을 전체 task 완료로 보고하지 않는다.


## PR32 후속 정합·통합 입력

조정자 msg_5ff8ad3db3b8은 R47/R48 메모의 `연결/실행기`를 표기 오차로 정정하고 공식 API draft.5의 `연결·실행기`를 저장 CHECK/시험/DB 계약에 그대로 쓰도록 승인했다. 위 보존 표도 이 정정을 따른다. 별도 응답 변환 계약은 없다. 지정 base743ec5b를 정상 merge한15616eca6dac7958289f040ff58efc0c1c17a259는 DB 파일을 바꾸지 않았고 B/C의 일정·연락처·CAS·예외 schema/operation/확장 블록은 e98b253과 바이트 동일하다. 충돌은 위키 도구가 양쪽에 추가한 두 기록뿐으로 Git union merge에서 모두 보존했다. 상세 [고정 입력/블록 hash](evidence/T277-17-core-base-category-inputs.json)를 따른다. 공급가 API/CI 소유자 commit은 통합 입력이며 T277-36/39를 이번 구현 범위로 흡수하지 않는다.

R57 msg_765f36720826/조정자 msg_92150183b9cf에 따라 BE 담당자의 시험 fixture 한정 commit을 author 보존 cherry-pick으로 같은 PR32에 받을 예정이다. DB worker는 server 파일을 직접 작성하지 않는다. category/base/BE patch를 합친 코드 판에서 최종 DB V2·BE 영향·동일 head CI를 확인하며 과거 V2와 BE15/16·adapter PREPARE를 최종 결과로 재사용하지 않는다. 이 문서 반영 시점에는 BE patch 수용/최종 검증 전이며 전체 T277-17/다른 G09·운영 gate는 유지한다.


후속 R56 msg_0a389d5db3ed/조정자 msg_2f0d2685d1aa: BE 원본 b60b521은211c79b로 author/patch를 보존해 수용했다. 합친 source의 실제 최종 DB V2·보관 영향/경합·BE16/16·계약117/117과 소스 지문 불변은 [최종 검증 기록](T277-17-core-verification.md)의 마지막 절에 고정한다. 앞 문단의 patch/최종 로컬 실행 대기는 이 결과로 해소됐고 원격 동일 head CI·리뷰/검수와 다른 G09·운영 gate는 계속 남는다.
