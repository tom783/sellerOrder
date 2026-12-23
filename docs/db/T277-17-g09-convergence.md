본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-17-g09-convergence` · 최초 고정 main `178e9f367693c0603c8e20477b83419b06159d8f` · DB `0.1.0-draft.6`·API/OpenAPI `0.1.0-draft.3` · 추가 고정 보관 입력 `ed72fdef7e1e931ad4e5dfefacd13bdc01add6b6`와 R47/R48/PR24/R49는 §1.6 · 관찰 2026-12-14 KST · 설계 제안/문서 대조, DB 실행 없음.

# T277-17 G09-A~L 저장 설계 수렴 초안

상태: **고정 f45d5d6에서1차 A/B/C/H·R49/R51 구현 재개, B/C는 승인 API draft.5 e98b253/R53/R54까지 반영**. 현재 실제 모델은 DB draft.7 §12, 검증/미실행은 [1차 검증 기록](T277-17-core-verification.md)이다. 아래 과거 미정/대기 표현은 승인 이력으로 보존하며 §1.7이 현재 입력을 지정한다. 전체 G09-A~L 완료/제외는 없다. D/E/F/G/I/J/K/L과 다른 revision DTO의 첫 소비자 관문을 유지한다.

## 1. 입력 판·실제 파일·소비자

작업 시작 때 전용 브랜치는 main과 같은 `178e9f3`였으며 당시 `git fetch origin main` 뒤에도 같은 full SHA였다. 원본 체크아웃은 수정하지 않았다. 아래 D/A/Y/S/P 별칭의 행 번호는 이 revision에 대한 것이며, 이후 main에 들어오는 파일을 승인 판으로 자동 승격하지 않는다. 추가 지정 ed72fdef의 보관 파일은 별도 RM/RS/RD/RP/RF로 구분한다(§1.6의 후속 계획 문서).

| 별칭/입력 경로 | 판·SHA-256/고정 근거 |
| --- | --- |
| D = `docs/contracts/DB.md` | draft.6, `3d47bace18f4c69c4d8b2abdde99afee6df921e1f9083ca67126135bf4cfaa68` |
| A = `docs/contracts/API.md` | draft.3, `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd` |
| Y = `docs/contracts/openapi.yaml` | draft.3, `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b` |
| S = `packages/db/schema.sql` | PostgreSQL 17.12 dump, `5a085bab2cf0ba889d3a03db828a6fd78f64e47613d9549a3c3ae12d8f524710` |
| P = `docs/tech/P3_PLAN.md` | p3-plan-1, 작성 commit `044eeb91ebe7f8db9a089dfd59c1628940fcd36a`, [PR #17](https://github.com/tom783/sellerOrder/pull/17)은 고정 main의 선행 병합 |
| 초기 migration | `20261213133000_initial.sql` / `1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939` |
| 보안 후속 migration | `20261213140000_snapshot_context_and_function_defaults.sql` / `4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da` |
| 선행 실제 DB 증거 | [T277-16 M05](https://github.com/tom783/sellerOrder/blob/b2b61a90b8ed10f03746a6a63c419f5587d7f50a/docs/db/evidence/T277-16-m05.log), [T277-24](T277-24-verification.md). 기존 시험 결과이며 이번 변경의 실행 결과가 아니다. |

`D:1279`는 위 고정판의 `docs/contracts/DB.md:1279`라는 뜻이다. 재현은 `git show 178e9f367693c0603c8e20477b83419b06159d8f:<경로>`로 한다. G09 원문은 D:1273~1290, GAP-09는 D:1322다. API draft.3의 두 SHA는 T277-16/DB draft.5 전체 대조 입력과 동일하다. DB는 draft.5에서 draft.6 보관 계약이 추가됐지만, 현재 S는 draft.5 첫 구현+T277-24 보안 후속이고 draft.6 보관 추가 열을 이미 구현한 것은 아니다(D:218, D:835~853).

`apps/`와 `packages/contracts/`를 검색한 고정 main에는 G09 모델을 소비하는 업무 repository/query가 없다. `packages/contracts/src/index.ts:1`은 Job 봉투가 이후 PR이라는 placeholder이고, `packages/db/src/index.ts:9`는 Kysely 연결만 제공한다. persistence 타입은 `packages/db/src/database.ts`, schema 생성/검사 소비자는 `packages/db/scripts/{generate-types,schema-snapshot,verify-constraints,verify-migrations}.ts`다. 미병합 다른 워크트리 코드로 소비자 구현을 추측하지 않는다. 향후 BE/타입/화면 소비자는 P의 F-2·CONN/COL/MAP/PO/POR/CLM/EXC/RUN/INT 표로 특정한다.

추가 지시 R40(`msg_a58698c0cfc1`)와 원장 읽기(T277-34·35·36)로 확정된 **직렬 순서**는 T277-26 병합 → T277-17 1차 A·B·C·H 병합 → T277-34 계정 종료/재동의 → T277-36 공급가 비움 → T277-35 공개 선택 원본이다. R40 자체는 모델 승인이 아니다. T277-34/35/36의 구현·API draft.4 작성·기획 PR #19 변경은 이번 작업에 흡수하지 않는다. 이후 지정되는 API draft.4는 §1.1의 소비 입력으로만 사용한다. 별도 [R39 정적 검토](T277-17-r39-review.md)는 비교 자료이며 그 문서의 미병합 기획을 본 초안의 승인 정책으로 사용하지 않는다.

### 1.1 R42 승인 판과 남은 관문

개발 총괄 R42 답 `msg_823fb1299ac5`를 조정자 전달 `msg_eeaf792d8853`으로 받았다. 검토 입력은 본 문서 **`70dd826fba151a9f68ce86d5fc51c0a52ecb72a6`의 §3~7**과 위 고정 main이다. 아래는 **정적 모델의 수정 조건부 승인**이며 실제 DB·CI·운영 판정이 아니다. 조정자 선행 조건 `msg_b4855a16330e`의 미리보기 입력판/파생 자산 구분도 H에 반영했다.70dd826의 원문과 기존 정적 대조 로그는 그 고정 commit에서 재현할 수 있다.

| 대상 | R42 승인/수정 조건 | R42 당시 남은 것(후속 답은 §1.2~1.3) |
| --- | --- | --- |
| A | 상태 version 유지·별도 root mutation_revision, migration의 명시적 전파 DAG, 고정 root 종류 순서→UUID 오름차순 잠금, 직접 대입·감소·재초기화 DB 거부. Batch/PortalBatch/BatchLine 공통 batch CAS의 재조회 비용을 1단계에 수용. 동적 GET ETag는 별도로 약한 ETag 또는 생략 | API draft.4의 CAS/ETag 문구·numeric codec·R43 의미 답. 다른 revision DTO는 각 모듈 첫 구현 전 추가 대조하며 자동 제외 없음 |
| B | schedule_settings/default slots와 기존 scope 실행 창 snapshot·진행 예산 보존 | defaultTimes·선택 수집·자동 확인 적용 범위는 API/기획 답 전 미정. 기본값 주입 금지 |
| C | 연락처 암호문 키는 F-4a worker 전용 로컬 비밀 경계, web에는 키 없음. 현재 supplier_connection 선택 UNIQUE/부분 UNIQUE를 **1차 PR에서 확정**. contact_ref/confirmation_due_rule 조사 전 변환 금지 | 구체 현재 연결 선택 및 보고·연락처 의미 R43 답. V2에 평문 연락처의 event/receipt/outbox/log 유출 부재를 포함하되 실제 web/worker 암호화 통합은 별도 실증 |
| H | enqueue 입력 snapshot 고정·attempt 참조. 미리보기 생성/asset 연결은 batch mutation_revision 증분에서 제외. 생성 기준 batch_revision보다 현재 판이 높으면 stale. supplier.upload 양식 판도 입력에 고정 | target 없는 supplier.tracking 결과는 결합 금지·API 수정 전 writer 차단. 다른 입력/시각 의미는 R43 답 |
| PR·검증 | A·B·C·H 하나의 후속 migration PR, 추정 backfill 금지·§6 V2/DevOps 인계 승인. A 답이 늦으면 F-2용 H만 별도 PR로 먼저 낼 수 있음 | H 분리는 R40 직렬 순서/후속34·36·35 개방 승인이 아님. G09-I는 F-2 전 필수, D·E·F·G·I·J·K·L 미해소 유지 |

R42는 의존 구현 전 **R43 답·정책 의미, T277-26 PR #14 실제 병합 뒤 main/새 checksum 고정, A·H 조건을 소비한 API draft.4 지정 판**을 요구했다. R43 답은 아래 수령했지만 병합 입력 조건은 남는다. API draft.4가 없으면 A 쓰기 CAS/ETag를 구현하지 않는다. 현재는 문서만 수정하며 미병합26 파일·임의 정책/기본값·후속34/36/35 구현을 가져오지 않는다.

### 1.2 R43/R44 의미 답과 저장 모델 교정

풀스택 R43 답 `msg_61f1944eba1f`(2026-12-14 00:47 KST)을 조정자 전달 `msg_3f6b259175d1`로 받았다. 검토 입력은70dd826 §3·7, R42와 기획 R44다. 기획 원문은 [PR #22](https://github.com/tom783/sellerOrder/pull/22) head **`f6b0d730a0f057c62619ad5b920cfd03b4aa5b1a`**, `docs/SERVICE_SPEC.md:276,353~354`(SHA-256 `cfa46067c83b27b48ae59269f34768e9aaa9a4aa3c39b7c4d3ae964f1649191e`)와 `docs/planning/index.json` DEC-010이다. `gh pr view/diff 22`와 해당 head의 `git show`를 읽었다. 관찰 시 #22는 **OPEN·mergeCommit/mergedAt 없음·리뷰 없음**, #14도 **OPEN**, head `181decda207107b542c11bb7e57796e4b7c93440`이었다. 아래는 API draft.4에 반영할 합의이며 이미 병합된 API/DB라는 뜻이 아니다.

| 항목 | R43/R44로 정해진 의미 |70dd826/현 저장에 대한 교정 |
| --- | --- | --- |
| A CAS/codec | mutation_revision은 쓰기 CAS. JSON Revision 정수0~9007199254740991, 정규10진 X-Expected-Revision 또는 배열 expectedRevision. 전제 누락428/충돌412, 재인가 후 기존 receipt를 CAS보다 먼저 확인. If-Match는 실제 강한 GET validator가 있는 표상에서만 | bigint→안전 정수는 범위 검사 후 변환하며 초과 실패. 동적 GET 약한 ETag/생략과 혼용 금지. 순수 집계/시간/서명 URL/heartbeat·관측 시각만의 변경은 증분 제외. 상품 기본값 변경은 실제 상속 옵션만 전파. 원래 If-Match 공통 설명을 API author가 정정 |
| B 설정 원본 | defaultTimes는 상품 첫 스케줄 제안값. 선택 주기/autoAck는 연결별 명시 설정, 신규 꺼짐/켬(토스 P-11·12 조건), 전역 상속/덮어쓰기 없음 | seller settings에서 optional/autoAck authoritative 열 제안을 철회하고 연결 ID·판으로 분리. 기존 상품·옵션·확정 발생분·기존 불명 연결값 추정 이관 없음. 새 예약은 저장 뒤 유효 판, 이미 enqueue/인수한 입력·시각 불변 |
| C 확인분/플랫폼 | 확인분 정수30~1440, NULL이면 유효 전달 시각+120분. 아직 기한 전인 미확인 차수는 원 전달 시각에 변경값 적용. browser/manual 모두 externalAccountId nullable, seller+supplier 현재 연결1개 부분 UNIQUE | 기존 text를 NULL/기본값으로 일괄 치환 금지. 동일 계정/방식 수정은 내부 ID 유지, 다른 계정은 옛 이력 보존한 새 scope. manual 자동 임대 없음, browser NULL은 외부 ID 미확인이지 자동 권한 아님 |
| C 점검 원본 | 기기+키세대+epoch+scope의 서버 session_check 명령이 인증되어 완료한 typed 결과, 서버 발급 순서가 더 높을 때만 최신 반영 | heartbeat/client checkedAt를 원본/순서로 삼던 안 교정. 현재 기기/세대의 수용 보고 없으면 확인못함/checkedAt:null, 기존 보고는 마지막 시각 표시. 새 TTL 없음. 토스 해당없음·failure/skip 실제 코드 투영 유지 |
| H 고정/범위/결과 | enqueue 입력·같은 Job inputRevision 불변. statuses:[]는 승인 수집 상태 전체+정책판 고정, claim.read 빈 대상은 예약/전체 조회만. supplier.tracking 입력/결과에 안정 targetId | 선택 빈 배열을 전체 조회로 확대 금지, 신뢰된 enqueue 원인/선택 범위 저장. page cursor는 고정 입력 범위·필터에 종속, 만료 때 같은 입력 재조회+업무키 중복 억제. 전체 페이지·검증·저장 확정 전 성공 checkpoint 미전진 |
| H 시각/미리보기 | deliveredAt/evidence는 같은 유효 전달 시도의 성공 사실. confirmedAt은 TRN-PO-11/13 전체 확인 전이 시각을 한 번 기록. previewBatchRevision을 동반해 stale 구분 | 부분 회신/송장/최근 callback으로 전체 확인 생성 금지. freeze의 확인 대상에 명시 확인 필요. 미리보기 연결 비증분·양식 enqueue snapshot 유지. cutoff 승인 원본 없으면 NULL |

**관문:** 의미 답 수령과 저장 구현/소비자 반영은 다르다. 지정 기획 PR #22와 API draft.4의 승인·실제 병합 입력, #14 실제 병합을 받기 전 DB.md/schema/migration을 시작하지 않는다. G09-I의 유한 읽기 상한은 후속 R45를 소비하지만 API 수정·F-2 대조/실증·아래 전이 차이는 남는다. GAP-10~12/후속34·36·35는 흡수하지 않는다.

### 1.3 R45: 최초 예정 시각에서 계산하는 서버 읽기 상한

조정자 전달 `msg_85ffff9386b6`의 개발 총괄 R45 기술 결정을 받았다. 기준은 main **`81c85b89de64c56b58eb9ee9f86a7325cbdba6ea`**의 `docs/tech/TECH_SPEC.md:115~130`(§1-5), `172`행 FR-002·§4, TECH_SPEC `0.2.1-p2`, SHA-256 `dd204486c5aa936f65cd0506a26fe2a7716d88343c30c610ec2f75830fe3e8d0`다. `git fetch origin main` 뒤 이 revision과 파일을 읽었으며 worktree에 merge하지 않았다. 이 revision의 DB.md/API/YAML/schema/migration은 최초 고정178e9f3과 차이0이다. R45의 종류별 상한은 **전달된 추가 기술 결정**이며 위 TECH_SPEC에 이미 그 숫자표가 수록됐다고 주장하지 않는다.

| deadline 없는 서버 읽기 | 상한의 원점·P3 시작값(실측 조정 대상) |
| --- | --- |
| order.collect | 최초 jobs.scheduled_at +30분 |
| claim.read | 최초 jobs.scheduled_at +15분 |
| product.list | 최초 jobs.scheduled_at +60분 |

인수 시 fresh DB now와 이 상한을 비교한다. 처리 기한이 있으면 해당 기한을 쓰고, 업무 창 제한 대상이면 유효 창 끝과 비교해 이른 값을 적용한다. 종류표에 없고 기한도 없으면 인수 차단이다. 같은 Job 재시도·재인수·lease 갱신은 최초 scheduled_at/상한을 늘리지 않는다. **인수 시각+상한으로 계산하는 안과 수치 미정 제안을 대체**한다. R45의 ‘상한 도달/초과 읽기는 인수 없이 건너뜀’은 후속 R46에서 **한 transaction의 상태 종결 의도이며 기획 승인 전 미구현 관문**으로 정정됐다(§1.4). 성공 checkpoint를 전진시키지 않고 다음 **기존 예약**이 이어받는 의미는 유지한다. 새 예약·우회 인수는 만들지 않는다. 임대 TTL·쓰기 확인 유예는 별개다.

런타임 숫자표는 향후 API/BE 서버 코드의 종류별 상수 한 곳이 원본이며 DB 설정 테이블/중복 상한 열을 만들지 않는다. 기존 jobs/attempt.not_after snapshot과 조회nullable/lease nonNULL·현재 permit source·epoch BigInt codec을 유지한다. H의 불변 입력과 함께 **기존 jobs.scheduled_at 최초값을 바꾸지 않는 저장/검증 경계**를 지켜야 한다. R45 계산 자체와 실제 scheduler/선점은 BE의 API draft.4/F-2 대조·시험이며 DB 정적 대조로 통과 처리하지 않는다.

**전이 차이:** 고정 DB 계약 D:280·283·287~289와 실제 `so_transition_rules()` S:507·510·514~516, 81c85b8 planning의 BEH-JOB를 대조했다.

| 현재 출발 상태 | 실제 계약/DDL 대응 | R45 상한 처리와의 차이 |
| --- | --- | --- |
| 예약됨 | TRN-JOB-02 예약됨→건너뜀 | 방향은 있으나 현재 전제는 연결 재인증/해제·같은 계정 작업 실행이다. 새 종류별 상한 만료 사유의 대응을 API/기획·계약에서 명시해야 하며 기존 조건과 같다고 단정하지 않음 |
| 에이전트대기 | TRN-JOB-05 에이전트대기→건너뜀 | 현재 전제는 다음 예약 시각 도래다. R46은 이번 서버 읽기 만료 전이 범위에서 제외하고 기존 TRN-JOB-05를 유지한다고 정정 |
| 재시도대기 | TRN-JOB-10→실행중, TRN-JOB-11→실패만 있음 | **재시도대기→건너뜀 대응이 없다.** 상한 초과를 핑계로 실행중에 먼저 넣거나 재시도 한도 초과/새 전이를 발명하지 않음 |

이 차이는 F-2의 만료 처리 계약 관문으로 남긴다. 아직 전이 원장·DB 허용 전이를 수정하지 않았으며 R45 수치 결정만으로 해당 경로를 구현 완료/개방했다고 보고하지 않는다.

### 1.4 R46 당시 승인 대기 후보와 not_after 정적 대조

개발 총괄 R46 답 `msg_1902b1275e3d`를 조정자 전달 `msg_2f7580d7b295`로 받았다. 검토 입력은 **`dcf9adc1cdc06d843df91202f1a52d2cace23d3b`의 본 문서 §1.3/[후속 대조 로그](evidence/T277-17-r43-r45-design.log)**와 R45다. 아래는 R46 수령 당시의 정적 검토/승인 대기 기록이다. **이후 병합 PR #23이 전이를 승인한 현재 판정은 §1.5**이며 이력의 미승인 표현으로 되돌리지 않는다. 이 워커가 안건을 중복 질문하거나 DB 카탈로그를 먼저 변경하지 않는다.

| R46 승인 대기 후보 | 조건/효과 | 소유/관문 |
| --- | --- | --- |
| 예약됨→건너뜀 | 서버 읽기 order.collect/claim.read/product.list, fresh DB now≥not_after, reason_code=read_deadline_passed, actor=system(스케줄러) | 기존 TRN-JOB-02와 만료 조건의 대응을 승인 기획판에서 명시해야 한다. 임의 새 전이 ID는 부여하지 않음 |
| 재시도대기→건너뜀 | 같은 서버 읽기/만료 조건·사유·행위자 | 현재 허용 전이 대응 없음. **기획 승인/판 반영 전까지 공백 미해소** |
| 두 후보의 종결 | 기존 CAS/상태 event/outbox를 같은 transaction에 기록, cursor·성공 checkpoint 미전진(DB-TX-09), 인수/가짜 실행중/실패·새 예약 없음 | 승인 후 DB 설계가 카탈로그/제약, 풀스택 F-2가 인수 시도/주기 정리의 SKIP LOCKED·fresh 시각/CAS·원자 종결 실행을 같은 판으로 소비 |

에이전트대기는 서버 API 읽기와 무관하므로 이번 후보에 포함하지 않는다. 기존 TRN-JOB-05와 실행중의 lease/fencing 규칙은 유지한다. 승인 전 문서상 임시 의미는 **expired 행 인수 제외·조회 상태 유지·기한 지남 투영 가능**일 뿐이며 **임시 구현 허용이 아니다**. 예약됨/재시도대기 행을 실제 건너뜀으로 저장하는 구현도 기획/API/선행26 병합 관문 전에는 열지 않는다. 최초 scheduled_at+30/15/60분·갱신으로 연장 금지·lease TTL/쓰기 확인 유예 분리는 R45 그대로다.

**정적 저장 대조:** D/S의 고정판은 §1의178e9f3이며81c85b8과 같은 바이트다. H의 enqueue 입력 고정은 조회 범위/대상/양식/정책판 고정이고 현재 D:173·174의 **인수 권한 snapshot**을 자동으로 enqueue 시각에 확정한다는 뜻은 아니다.

| 실제 저장 계약/제약 | R46 후보와의 충돌/남은 결정 |
| --- | --- |
| D:173: jobs.not_after/recovery_epoch는 현재 유효 인수 transaction snapshot이며 인수 전 NULL. S:1574~1575 실제 nullable, S:1592는 두 값 NULL 동치 CHECK | 최초 예약의 물리 jobs.not_after가 NULL이면 `fresh_now >= jobs.not_after`는 참이 되지 않는다. 후보의 논리 만료 상한과 현재 임대 snapshot 열의 의미/확정 시점·판이 아직 일치하지 않는다. not_after만 enqueue에 채우면 기존 CHECK에도 맞지 않음 |
| H는 enqueue의 최초 scheduled_at/입력판을 고정하고 R45 숫자 원본은 서버 상수 한 곳 | 인수 전 만료 판단이 어떤 고정 정책판/값을 소비하고 실제 not_after가 언제 확정되는지 기획/API·DB 계약이 지정해야 한다. 현재 서버 상수/인수 시각으로 기한을 임의 재계산·연장하거나 NULL을 임의 무한대/기본값으로 채우지 않음 |
| S:421~422의 jobs snapshot guard는 같은 lease_generation/attempt_count이고 OLD.not_after가 nonNULL일 때 변경을 거부 | 최초 NULL 예약과 새 인수 세대는 그 조건과 다르므로 이 guard만으로 ‘enqueue부터 고정·모든 재시도 불연장’이 이미 보장됐다고 주장할 수 없음. 승인된 확정 시점/판을 받은 뒤에만 필요한 검증 경계를 정함 |
| S:1481~1487 attempt는 epoch/not_after nonNULL·started_at<not_after. S:383~385는 실제 현재 lease/실행중 Job snapshot과 일치 요구 | 만료 종결을 위해 가짜 인수/attempt/epoch를 만들지 않는다. 만료 행을 실행중으로 옮겨 기존 attempt 제약을 우회하는 안도 금지 |

R46 당시 후속 지정 판에는 예약 nullable 표현·인수 전 종결 조건·H 고정 입력·기존 not_after/epoch snapshot의 수렴이 필요했다. 여기서 새 열/기한 재계산·연장 경로를 선택하지 않았다. 현재 기획 승인과 남은 DB/API 구현 관문은 다음 절로 갱신한다.

### 1.5 병합 PR #23 당시: TRN-JOB-20·21과 수집 지연의 저장 범위

이 절은 cd3a96f의 조사 이력이다. 논리 읽기 한계 저장 위치/예외 식별값/일반 자동 해소의 현재 답은 §1.6이 대체한다.

개발 총괄 전달 `msg_b98f68cec004` 및 조정자 `msg_92cb2c24077b`를 소비했다. [PR #23](https://github.com/tom783/sellerOrder/pull/23)을 gh로 읽어 **MERGED**, merge **`52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5`**, head `5561e3caf2682e0419cd67887d2bb0a824ba5bd0`, mergedAt `2026-12-13T16:04:37Z`를 확인했다. merge 판의 `docs/SERVICE_SPEC.md:179,182,522~523,865~866` 및 `docs/planning/index.json:1912,1925,6341~6380`을 고정 추가 입력으로 읽었다. SHA-256은 SERVICE_SPEC `8cf1412e871b44be62502af1fb166cc31c53a3c7d1cdb04d148139612007e2be`, planning `877e1c7572afeeabbdf6de4804d225961147932e9dfcce81ad99ace0c96c0524`다. 원장 수용 사례는 **SCN-JOB-15·16**이다. fetch한 main은52dc400이지만 worktree/DB 기준 파일을 merge하지 않았고 DB/API/schema/migration은81c85b8과 차이0이다.

| 승인된 의미 | DB 설계 소유 | 풀스택 F-2 소유 |
| --- | --- | --- |
| TRN-JOB-20 예약됨→건너뜀, TRN-JOB-21 재시도대기→건너뜀. 서버 API 읽기3종·최초 scheduled_at+R45 상한 만료, reason_code=read_deadline_passed·actor=system | 승인 ID/from/to·typed Job 대상·서버 API read/kind/행위자/사유 제약을 후속 카탈로그/guard에 대응. 상태/event/outbox 원자성 유지 | 인수 시도와 주기 정리에서 SKIP LOCKED/fresh DB 시각·CAS·만료 판단과 한 transaction 종결. 성공 cursor/checkpoint 미전진·다음 기존 예약 이어받기 |
| 같은 연결·같은 읽기 kind가 이 사유로 연속2회 건너뛰면 ‘수집 지연’, 연결·실행기 칸. 다음 같은 범위 읽기 성공으로 자동 해소 | 예외 종류·연결/읽기 kind·발생/해소 근거 사건의 저장 소속·중복 방지 | 연속2회 판단·동시성/순서와 같은 범위 성공 재검증·자동 해소 실행. SCN-JOB-16 통합 시험 |

**현재 판정:** 상태 의미의 기획 승인 관문은 해소됐다. 에이전트대기 TRN-JOB-05·쓰기·실행중의 기존 규칙은 유지한다. **DB에는 아직 TRN-JOB-20/21이 없고 API/BE도 미반영**이므로 실제 적용/통합 관문을 해소한 것은 아니다. R46의 인수 제외·상태 유지라는 임시 문서 설명을 최종 정책으로 구현하지 않는다. 기획/API/선행26의 지정 입력을 받은 뒤 두 전이를 원자 종결로 소비한다.

**nullable not_after 접점:** 승인 기획은 최초 scheduled_at+기술 상한을 명시하므로 이 **논리 읽기 만료 한계**와 기존 ‘현재 유효 인수 not_after/epoch snapshot’은 구분해야 한다. 아직 인수하지 않은 예약 Job의 조회 notAfter가 NULL이어도 가짜 임대/epoch를 만들어 채우지 않는다. H의 고정 최초 scheduled_at/입력·정책판과 R45 단일 서버 상수 원본을 만료 판단에 어떻게 결합하고 API 문구의 not_after가 어느 개념인지 지정 API draft.4/F-2 계약이 명시해야 한다. 현재 NULL 물리 열 비교만으로 최초 예약의 만료를 검출할 수 없다는 §1.4 사실은 유지하지만, 이를 이유로 승인된 TRN-JOB-20의 정책 공백을 다시 주장하지 않는다. 새 저장 열·중복 숫자표·인수 시각 재기산/연장 경로는 제안하지 않는다.

#### 수집 지연: cd3a96f 당시 저장 한계와 제안 이력

아래 미정/후보 표현은 cd3a96f 당시 기록이다. **현재 승인 의미·부분 UNIQUE·근거 role 수·wire 값·담당중 일반 자동 해소는 §1.6/R47/R48/PR24가 대체**한다. 지정 파일 인계 전 구현 차단은 유지한다.

기존 S:1179~1200 exceptions는 kind/cause_domain/cause_id/category/state, S:1160~1169 exception_targets는 item/connection/runner XOR를 가진다. S:200~204의 guard는 connection 원인이 같은 seller의 실제 연결인지 검사하고, S:4690 `exception_open_cause`는 열린 `(seller,kind,cause_domain,cause_id)`를 UNIQUE로 묶는다. 따라서 **연결 귀속과 기존 예외 상태/자동해소됨은 재사용 가능**하지만 같은 연결의 서로 다른 읽기 kind 및 발생/해소 근거 사건을 정확히 구분하는 열/관계는 없다. 기존 cause_id를 특정 Job으로 바꾸면 연결+kind의 계속되는 한 원인이라는 정체성이 깨진다. validation_result JSON에 kind/연속 횟수/사건을 넣어 저장 공백을 숨기지 않는다.

자동 해소의 방향도 소비자 계약과 대조해야 한다. 실제 S:622~632에는 열림/긴급/미룸→자동해소됨(TRN-EXC-04/07/11)은 있지만 **담당중→자동해소됨은 없다**. PR23은 JOB 전이만 추가했으므로 담당중인 수집 지연의 성공 자동 해소를 기존 수동 해결 전이로 간주하거나 새 EXC ID를 임의 부여하지 않는다. 승인 API/F-2 인계에서 이 상태 대응도 확인할 구현 관문으로 남긴다.

최소 후보는 다음과 같다. **API draft.4의 실제 식별값 대조·DB 검토 전에는 물리 확정/구현하지 않는다.**

- exceptions에 nullable `read_operation_kind`를 추가하고, 수집 지연일 때만 승인3종(order.collect/claim.read/product.list)·cause_domain=connection·category=연결·실행기와 결합한 분기 CHECK를 둔다. 그 외 종류는 NULL로 유지한다. 기존 열린 원인 UNIQUE에 이 typed 구분을 포함하되 다른 예외의 기존 유일성은 그대로 유지한다. 연결은 기존 typed cause guard와 exception_targets의 connection FK를 소비한다.
- `exception_job_evidence(seller_id,exception_id,job_id,state_event_id,role)` 같은 작은 typed 연결로 원인을 만든 skip 사건/해소 성공 사건을 참조한다. parent exception·Job·state_event의 같은 seller/job 소속을 복합 FK로 묶고, 해당 Job의 connection/kind가 root 원인과 같으며 skip은 TRN-JOB-20/21·read_deadline_passed·system, recovery는 해당 승인 성공 사건/입력 범위에 속하는지 지연 guard로 검사하는 안이다. role은 이 근거 목적만 구분하며 원문/문구/중복 counter를 저장하지 않는다. 필요한 state_events의 같은 job 복합 UNIQUE도 함께 검토한다.
- 연속2회 여부·다음 같은 범위 성공 판정은 BE가 원 Job/상태 사건과 H 입력 snapshot으로 계산한다. DB에 새로운 streak_count/실패 카운터를 복제하지 않는다. 원인 두 사건과 해소 근거 참조는 감사/중복 억제를 지원하며 계산 알고리즘/종결 실행을 DB 설계가 대신 구현하지 않는다.

**API 대조 상태:** 현재 고정 Y의 Exception(`22850`행 이후)은 category enum에 연결·실행기가 있지만 kind/causeType은 일반 문자열이고 read_operation_kind/근거 사건 식별 필드는 없다. `read_deadline_passed`도 고정 draft.3에 없다. `work show T277-18`의 갱신 카드는 PR #23 전이·예외를 draft.4/F-2 인계에 포함한다고 명시했으며, `gh pr list --state all --search T277-18`에서 API draft.4 PR을 찾지 못했다. 따라서 wire 예외 kind의 정확 식별값/enum·노출할 읽기 kind·이유/대상 표시는 **미대조/지정 입력 대기**다. 한국어 표시명으로 DB/API kind 식별값을 임의 확정하지 않는다.

이 추가 전이/예외 저장은 조정자가 지정한 **1차 H 입력**이다. G09-J의 활동/ManualAction이나 EXC-1 전체 구현·후속34/36/35를 흡수하지 않는다. 당시 PR14 병합 관문은 §1.6에서 해소됐고 지정 기획/API 입력과 개발 주관 resume 관문은 유지한다.

### 1.6 R47/R48·병합 PR24·R49 현재 승인 입력과 관문

출처는 R47 `msg_94ee40775c96`, R48 `msg_7c23a9482c73`, PR24 인계 `msg_4602ef761450`, R49 조정자 지시 `msg_fa3e3c830f39` 및 원장 T277-17 최신 note다. 조정자가 보존한 승인 전문과 gh/고정 소스를 읽었다. 상세 조건·파일:줄·SHA-256·R49 수정/부정 시험안·정책 질문은 [R49 후속 저장 변경 계획](T277-17-r49-followup-plan.md)에 보존한다. 과거 절의 ‘미정/OPEN’은 그때의 이력이며 현재 상태를 되돌리는 근거가 아니다.

| 추가 입력 | 현재 수령한 의미/남은 실행 관문 |
| --- | --- |
| R48 논리 읽기 한계 | H `job_input_snapshots.read_deadline_at`에 enqueue 때 최초 scheduled_at+당시 승인 종류 상한을 불변 저장. inputRevision/정책판/최초 예정 시각을 보존, 재시도·상수 변경으로 재계산 금지. 만료는 이 입력으로 판단. 실제 인수 not_after는 이 한계와 유효 업무 창 끝의 최솟값, 미발급 not_after/epoch의 NULL 동치 유지. jobs 중복 deadline/숫자표·공개 readDeadlineAt 없음 |
| R47 수집 지연 저장 | collection_delayed에서만 read_operation_kind 승인3종 필수·cause_domain=connection·category=연결·실행기. 열린 seller+connection+kind 전용 부분 UNIQUE와 기존 다른 예외 UNIQUE 보존. exception_job_evidence의 opening_skip 2행/해소 resolving_success 1행, 같은 seller/연결/kind/Job/사건·actor/reason을 FK/guard로 보장. counter/자유 JSON 없음 |
| R48 wire/책임 | collectionScope={connectionId,readKind}는 해당 분기에 필수·다른 예외 NULL. causeId=connectionId, 상품 ID/이름 임의 연결 없음. Job 판정값은 같은 사건 투영. 두 번째 skip+예외+opening 2행과 같은 범위 성공+resolving+자동 해소의 원자 실행/연속 판단은 F-2, DB는 무결성/카탈로그. 지정 API draft.4 파일 대조·실증은 아직 아님 |
| PR24 일반 전이 | merge ef070c7679d1a994a770fb60d19a980696784570, head1b35df8d7215e83824af7d0b7d72ed52a7875fd2, MERGED. TRN-EXC-12 담당중→자동해소됨은 일반 전이·system 원인 해소+BR-014 재검증. 수집 지연 전용 제한/담당중 진입 차단/수동 해결 우회 없음. SCN-EXC-07의 시각/이유/무알림/열린 화면 처리는 API/F-2/UI |
| PR14 병합·고정 추가 소스 | head19e1152dbee1f546b80afbae64bcc9e7d5d596a7, merge ed72fdef7e1e931ad4e5dfefacd13bdc01add6b6, mergedAt2026-12-13T16:27:05Z. gh로 MERGED 재조회. 원장 block은 유지. fetch한 origin/main61b82d2는 자동 소비하지 않고 브랜치 merge/구현 없음 |
| R49-1~3 | 다음 DB PR에 cleanup manual capability 분리·GUC/역할 우회 부정 검증, receipt→owner closure 공유 참조 차단, 과거 checksum을 보존한 실제 지연 NO ACTION catalog COMMENT/DB.md §10.5 의미 설명 교정을 계획. 지금 코드/DB 변경 없음 |
| R49-4~6 | 발주 전 취소도 승인 기획상 이행중단이다. DB의 원 사건/시각 누락 허용 차이와 질문안을 상세 문서 §6에 기록. 새 기간/종결 사건/now backfill 금지. IMMUTABLE/Asia/Seoul은 낮은 위험 관찰, CI 연결은 DevOps 별도 |

**현재 구현 관문:** PR14와 EXC 기획 선행은 해소됐지만 지정 나머지 기획/API draft.4 실제 main 판·개발 주관 resume 전에는 DB.md/schema/migration/검증 코드/앱/API/CI 변경과 DB 시험을 하지 않는다. H/R47/R48/PR24 및 R49 후속 계획은 승인 입력일 뿐 실제 DB 적용/BE 통합 판정이 아니다. T277-27 공유 분리/증거 종료·55000 및 T277-29 물리 파기/백업 잔존 실증은 유지하고 후속34/36/35를 시작하지 않는다. 전체 G09 12개는 여전히 미해소다.

### 1.7 1차 구현 재개와 API draft.5 확정

개발 총괄 재개 msg_8f85b9027f78/msg_6c5f88f341f6·조정자 msg_00d969ef22a0로 앞선 전체 block을1차 승인 범위에서 해제했다. 고정 main f45d5d62a0105583c4fa93aabc37bb8c6fb49008의 선행14/기획19·22·23·24·27/API26/CI25·28을 읽고 기존 세 migration checksum을 확인한 뒤 같은 브랜치에 정상 반영했다. R51 msg_1a2610202f0c 및 최종 PR27/개발 총괄 msg_1ec745763c5d의 단일 원 시각·typed 출처·현재 run/양방향·교차 축 제약을 소비한다. 최초 취소 수집의 과거 NULL 보류 제안은 폐기됐고 원 확인 기록 없는 과거 NULL을 현재 시각으로 채우지 않는다.

R53 msg_90598a27ec87/조정자 msg_4303bfa36685로 B/C의 동일 연결 root·defaultTimes 위치·keyless web 연락처 resolve 경계를 수령했다. 후속 API PR29의 승인 head443f98fbd65d5cb00a92ae8640af0a67317fb6b4/merge e98b253d1a7473da973f60f2aeb9c08e7357ab33(MERGED,2026-12-13T17:29:59Z)를 조정자 msg_9f86bc86391c로 받아 읽고 checkpoint9c3a956 뒤 반영했다. 이 API draft.5의 공통 일정은 **PUT의 공통 필드+slot 변경에 정확히1회, no-op/연결만 변경에는0회**다. 일반 A root 복수 증분과 다르며 DB 제한 쓰기 함수/권한/실제 경합 검사로 구분한다. API SHA f135560cf646e96285ce109f70b7c76377a673e5de0045e5c49f39f0182ff58f, YAML267c30f0048dfe97331c7128d294d808d81fd0ce669e175e5ed7e7b60d49f278을 고정했다.

현재 저장은 DB draft.7 §12/20261214021000_g09_core.sql·89개 테이블 실제 catalog/type다. 신규 Job/입력의 원 transaction xid8·legacy 입력 미상 인수 차단, 서버 명령 순서/typed 결과, 연락처 제한 ACL, common 일정1회 경로, JOB20/21·EXC12/근거, R49 manual 권한/closure 보호·NO ACTION COMMENT·R51 원 사건 완결성을 구현한다. 실제 DB/CI 판정·실행 로그와 consumer 차이는 [검증](T277-17-core-verification.md), 실행/중단/roll-forward는 [runbook](T277-17-core-runbook.md)을 따른다. API/BE/암호화/운영 통합과 전체 G09 완료는 이 구현으로 승격하지 않는다.

## 2. G09-A~L 전체 대조표

아래는 전체 설계 대조표다. A·B·C·H의 모델은 §1.1 R42 조건부 승인을 소비하며 나머지는 검토 대기다. 추가 migration의 필요 여부는 현재 파일과 제안 모델의 차이를 뜻하며 실제 적용/해소 판정이 아니다. 보존 영향에서 새 TTL·삭제 정책은 정하지 않는다.

| ID·모듈/첫 소비자 | API DTO·쓰기/조회 | 현재 저장 근거(고정판) | 빠진 필드·관계·제약/제안 | 추가 migration | 기획·보관·tenant 영향/의존 |
| --- | --- | --- | --- | --- | --- |
| G09-A · MAP-1/2·PO-1/2, 포털·접수로 확장 | Product/SalesOption/Listing/OrderItem/BatchLine/Batch/PortalLine/PortalBatch/ScheduleSettings 등 revision. 고정 draft.3 If-Match/expectedRevision 및 GET, R43의 X-Expected-Revision 분리 | D:1279·561·566~567; Y:21272·21396·22181·22438·24009·24089. S:2096·2241·1861에는 products/sale_options/order_items.version 자체가 없다. 상태가 있는 부모의 version은 S:446~488 전이/event 전용이다 | §3-A root mutation_revision과 자식 증분·안전 정수 범위, 포함/제외 줄 batch CAS, PortalLine item CAS. R43의 안정 키·헤더/배열·GET ETag 분리와 재인가 후 receipt 우선 | 필요(상태 version과 구분) | 상품→옵션→판매 연결 유지. 실제 상속 옵션에만 전파·순수 집계/시각 변경 제외. API draft.4 반영 전 구현 금지. 원가 clear는36·form 선택은35 |
| G09-B · COL-1·PO-1 | 고정 draft.3 ScheduleSettings의 혼합 범위와 get/update; R43/R44의 seller 기본 시각/업무 창 대 연결별 선택 수집·autoAck 분리 | D:1280·140~142; Y:21920; S:2076·2330 상품 일정/slot, S:1227 scope별 창, S:1060 operation별 auto_ack/config_version | seller settings+default slots는 첫 스케줄 제안/전역 업무 창만. optional collection은 connection ID+판, autoAck는 기존 connection_operations 원본 재사용·connection root CAS. 전역 authoritative optional/autoAck 제안 교정 | 필요 | 신규 연결 꺼짐/켬만 R44 승인, 토스 P-11·12 조건. 기존 상품/연결/확정 발생분 불변·불명 값 추정 이관 금지. PR #22/API draft.4 실제 병합 입력 대기 |
| G09-C · CONN-2·PO-1/6·RUN | Supplier 연락처/확인분/platformMethod·configure CAS·Connection/platform loginState·RunnerLoginState, completeRunnerCommand typed 결과·heartbeat 재전달 | D:1281; Y:21991·21766·27607·27743; S:2607 contact/rule text, S:2554 method/version 없음, S:1210 scope XOR, S:2186 heartbeat | 암호화1:1 연락처·확인분30~1440/NULL=전달+120분, 현재 플랫폼 연결1개 부분 UNIQUE, 명령+기기/키세대/epoch/scope·발급 순서의 수용 점검 원본. 실패/skip 실제 코드 투영 | 필요(파생값 전용 테이블 불필요) | worker 키 전용, web 키 없음·평문 유출 금지. 미보고 확인못함/null·새 TTL 없음. 아직 기한 전 미확인 차수만 원 전달에 새 확인분 적용. browser/manual 외부 ID nullable·옛 scope 이력 보존. 미병합 정책/API 관문 유지 |
| G09-D · CLM-1·CLM-2/3·POR-4 | Claim/ClaimSnapshot.reason/occurredAt/isRefunded, collectionTracking/refundRawState/refundAmount, SupplierFact.note/inspection/stopResult/photoFileIds, recordReturnHandling.handledAt/note | D:1282; Y:22664·25856·23776; S:975 nullable external_created_at, S:2574 회신 result/reason·단일 photo·출고 shipment만 | nullable 환불 bool/원 상태/금액 snapshot, 사유 안전 저장, **회수** tracking typed 관계, 회신 typed fact·복수 사진 자식·처리 기록. occurredAt 출처 표시·현재 유효 fact 선택은 API와 수렴 | 필요 | 환불 계산/승인 없음. NULL≠false/0. 별도 회수는 출고 current_shipment에 합치지 않음. claim/item/reply/asset tenant·소속 FK, 사진/메모 정리는 기존 주문 기한에 연결; T277-26/27 파기 영향 검토 |
| G09-E · PO-2·POR-2·INT-2 | File.name/errors[].path/code/message; uploadFile/getFile/포털 업로드 및 거절 결과 조회 | D:1283; Y:23289·20958; S:1252 실제 검사 상태/형식/크기/hash/기한 있음, 표시명·오류 없음 | safe_display_name(정제명) 및 검사 오류 code/path 순서/registry판. message는 원 입력 없는 코드 문구로 재생. 거절 검사 기록은 객체 유무와 구분 | 필요 | 원 파일명·object_key·원 PII를 응답/오류에 쓰지 않음. 기존 asset 소속·기한을 소비하며 새 보관기간 없음. H 미리보기 참조와 함께 PO-2 전 필요. **DB는 T277-142가 해소: safe_display_name은 만들지 않고 `file_inspection_errors`에 저장(DB.md §25)** |
| G09-F · POR-2·INT-2 | Import/ImportRow/ImportRowValues 전 kind orders/products/tracking, ignoredColumns/집계, 행 수정 및 expectedRevision commit·RowReceipt 재생 | D:1284·1267; Y:23393·23452·27457; S:1373·1390 주문 초안 일부, S:1035 receipt·2574 회신만 | imports/rows(안정 row UUID·원 행번호·CAS·상태), kind별 검증 전 입력/오류, 적용 receipt와 typed domain 결과 FK. 누락/null 구분·성공행 불변·동일 파일 수정 별 revision. 집계는 같은 snapshot에서 파생 | 필요 | 비정상 원 수량/외부ID 후보를 정상 domain FK/CHECK로 소거하지 않음. PII 후보 암호화. portal grant의 차수·행 잠금, source별 업무키 재검사. orders staging의 PII/파일 시계와 G09-G·T277-26/27 경계 필요 |
| G09-G · INT-1/2/3 | IntakeLine/IntakeDraftLine.saleAmount/salesChannel, create/updateIntake.orderedAt, Intake.recipient·duplicateIntakeIds/duplicateDisposition | D:1285·1268; Y:23534·23565·23603; S:1390 행 option/양수 quantity/암호화 recipient, S:1416 intake_method/sales_source·등록 참조 | 초안 ordered_at, 행별 amount nullable·source 후보/확정 FK와 raw 표시, 음수/0수량 초안 보존. header recipient는 기존 행 투영; 다행 선택 근거/중복 후보는 승인 동작 대조 후 typed 관계·확인 감사 | 필요 | 미상 금액0 금지·행 합계 의미 확인. header PII 사본을 새로 만들지 않음. 다른 수취인 중 임의 첫행 선택 금지. 공개 선택 원본 FK는 T277-35, 원가 clear는36. 접수↔order 행 대응의 파기 문제는27로 임의 해소 금지 |
| G09-H · F-2·COL-1·PO-2·RUN-2/PO-6 | Task8종 고정 입력·Job 시각·Batch 미리보기 판/전달/확인·Observation/Progress·tracking target, PR23/24 전이·수집 지연 | D:1286; Y:24924~25152·25597·25693; S:1561·1501·1013·1450, 추가 승인 §1.6 | enqueue/attempt·read_deadline_at·선택 원인·상태 정책판·target 결과, 비증분 미리보기·전체 확인 시각, JOB20/21·EXC12·collection_delayed/typed evidence | 필요. 일부 파생 재사용 | R47/R48로 모델/식별값 의미 수령·DB 미반영. 연속 판단/해소 실행은 F-2. 지정 API/기획 main 입력·resume 관문 §1.6 |
| G09-I · F-2·RUN-2 | Job.notAfter 조회 nullable/임대 nonNULL, 현재 permit confirmationUntil, recoveryEpoch 정규 문자열·서버 읽기 상한 | D:1287·595~601; Y:25152·임대/진행/결과/AI/기기 자격; S:1561·1472·1524·1967, R43~48/PR23·24 | 현재 발급 DB 열/BigInt codec 재사용. R48의 논리 읽기 한계는 H typed 입력 snapshot에만 저장, 현재 인수 not_after/epoch와 구분. 종류 상한은 API/BE 상수 한 곳 | jobs 중복 열/설정 불필요. API/실증·DB 전이 반영 미해소 | 최초 scheduled_at 기준30/15/60분·enqueue 판 불변. 정책/저장 의미 수령과 DB/API/BE 반영은 구분. F-2 전 필수 유지 |
| G09-J · COL-2 활동·EXC-1 | Activity.actorType/operationId/method/verificationAt/traceId, ManualAction.reasonCode/reason/copyValues/dueAt | D:1288; Y:22998·27543; S:2511 actor_type/occurred/correlation, S:1450 attempt event. A:410 이유/재개 | actorType은 저장된 actor_type에서 매핑. 사건/attempt에 필요한 operation·수행 방식·검증시각의 작은 typed context 연결(기존 receipt/Job으로 유일하게 도출되면 중복 저장 없음). ManualAction은 현재 Job/안전 registry/가림된 값·파일/기한에서 투영 | context 근거가 부족한 부분에 필요. ManualAction 전문 테이블 불필요 | 자유 PII copyValues/문구·URL 저장 금지. 여러 사건과 receipt를 correlation만으로 1:1이라고 추측 금지. 원 이벤트와 같은 보관 소속. first 활동 구현 전 필요 |
| G09-K · RUN-4 | heartbeat.aiStatus·Runner.aiStatus·AIStatus enabledLocally/programs/scheduledLocally/dailyLimit/usedToday/failureCode/lastProcessedAt | D:1289; Y:26449; S:2186 heartbeat, S:848 task집계·822 submissions 있음 | 기기 최신 로컬 보고 typed 열+program 행, 서버 수신시각/키세대·보고판. pendingCount/oldestExpiresAt 서버 task 집계, lastProcessedAt은 유효 제출 recorded_at 기준 후보 | 보고 저장에 필요, task/claim 중복 생성 불필요 | 원격 설정/예약 없음. 미보고를 enabled=false·limit40·used0으로 만들지 않음. 보고의 day/time/신선도 없음으로 자정 지연 보고·stale 표시 의미 API 수렴 필요. 새 TTL 없음 |
| G09-L · RUN-1 | createRunnerChallenge/issueRunnerToken의 nonce/challengeId/expiresAt·기기 귀속·소비 CAS/응답 유실 | D:1290·1262; Y:14026·14175·24738; S:2215 등록 code hash·2186 기기 공개키/세대만 있음 | runner_auth_challenges(typed device+key generation+epoch·issued/expires/consumed·request/result issuance 귀속). nonce 재생/서명 검증을 위한 저장/재구성 방식은 KG-02 확인 후 선택 | 필요, OIDC 테이블 재사용 금지 | 현재 token 입력은 nonce 없이 signature만이라 nonce hash만 저장하면 원 서명 입력을 재구성할 수 없다. 제한 암호문 또는 합의된 서명 입력/재구성 규약 필요. 평문 로그/receipt 비저장, 정확 TTL·토큰 재수신은 API/BE 승인 전 확정 금지 |

현재 설계로 **새 테이블 없이 파생할 수 있는 후보**는 G09-I 표현, C의 토스 해당없음·failureCode/skipReason, H의 reason/resumeScheduledAt/전달 시각 일부, J의 actorType/ManualAction, K의 서버 task집계다. 이는 개별 근거를 제시한 제안이며 개발 총괄의 G09 제외 판정이 아니다.

## 3. 1차 A·B·C·H 구체 모델 제안

### 3-A. 합성 revision과 상태 전이 version 분리

근본 원인은 API가 논리 DB-STATE를 모든 DTO에 적용했지만 실제 첫 schema는 **상태 행에만** version을 만들고 그 증분마다 허용 전이와 같은 transaction의 event를 요구한다는 점이다(S:446~488). 단순 상품 이름 변경/자식 변경을 이 version에 억지로 넣으면 허위 상태 사건이 필요하거나 정상 쓰기가 거부된다. 새 상태 전이·event를 발명해 우회하지 않는다.

제안은 기존 상태 `version`을 유지하고 필요한 실제 root에 `mutation_revision bigint NOT NULL >=0`를 추가하는 것이다. 이는 **쓰기 전제/설정 집합의 CAS**이며, 시간 경과·가림·권한별 동적 표현 전체의 강한 ETag와 자동으로 같다는 의미가 아니다. 아래는 승인받을 증분 범위 초안이다.

| CAS 자원/저장 root | 증분하는 실제 변경 | 관련 DTO·주의 |
| --- | --- | --- |
| products.mutation_revision | 이름/대표 이미지/기본 공급처·일정, 활성 옵션의 구성/상속 설정, 활성 mapping/판매경로의 쓰기 의미 변경 | Product·updateProductFulfillment. R43대로 기본 공급처/일정 변경은 실제 상속 옵션에만 전파. 순수 집계/시간 경과·서명 URL은 증분하지 않음 |
| sale_options.mutation_revision | 이름/구성 SKU/수량, 공급처·일정 override, 상속 공급처·일정의 실제 변경, mapping 적용 및 공급가 이력 추가 | SalesOption/준비 행. 공급가 값/비움 구현 자체는36. 스케줄 slot·SKU 공급처 변경도 영향 옵션 root 전파 |
| sales_listings.mutation_revision | 원문/판매 상태·가격 관측의 실제 값 변경, 활성 mapping 승인/대체/해제 | Listing/매핑 CAS. mapping_state 전이 version은 별도 유지 |
| order_items.mutation_revision | 원 주문 상태·수량/연결/기한, 필요한 orders 결제/주문시각·판매경로 변경, recipient 가림/수정, 현재 이행의 변경/교체·송장/예약·claim·활성 차수 배정 | OrderItem/PortalLine. active run ID를 바꿔도 revision을 초기화하지 않음. 발송 snapshot과 현재 잠금/권한은 별도로 검사 |
| purchase_orders.mutation_revision | 차수 설정/상태, 포함·제외·assignment/freeze, 해당 줄 item/이행의 회신/잠금/송장 변화, 유효 전달 사실. **미리보기 생성/자산 연결은 증분하지 않음** | Batch/PortalBatch/BatchLine 공통 batch CAS의 재조회 비용을 R42가 1단계에 수용했다. 포함↔제외 때 다른 테이블의 같은 숫자로 revision이 되돌아오는 문제를 피한다. 줄 단위 CAS는 실사용 충돌 측정 뒤 별도 검토 |
| suppliers.mutation_revision | 이름/연락처/채널·전송 모드/확인분/양식/플랫폼 구성 변경 및 자동 전환 자격에 쓰는 확인 실적 | Supplier·expectedSupplierRevision. 플랫폼 설정은 supplier를 먼저 잠그고 변경. 순수 heartbeat/관측 시각은 증분 제외. 확인분 변경의 미확인/미도래 차수 재산정은 R44와 batch CAS 전파 범위로 명시 |
| supplier_connections.mutation_revision / channel_connections.mutation_revision | 플랫폼/계정·방식 구성 또는 판매처 이름/operation/capability 구성·연결 상태/세대 변경 | SupplierPlatformConnection/Connection. 관측만의 변경을 강한 GET ETag로 표현하는 문제는 아래 미정 사항 |
| schedule_settings.mutation_revision | seller 전역 업무 창·첫 스케줄 제안 시각 child의 실제 변경 | R43대로 연결별 선택 수집/autoAck는 connection root 판. seller 전역 변경으로 기존 상품/옵션·연결 설정을 덮거나 무관한 판을 증가시키지 않음 |

DB trigger/제한 함수가 선언된 자식 변경을 같은 transaction에서 root까지 전파하며, root revision 직접 덮어쓰기·감소/재초기화를 제한한다. 같은 transaction에서 여러 자식이 바뀌면 일반 A root는 여러 번 증가해도 된다. 단, 공통 일정 PUT은 후속 API draft.5/R54의 정확히1회/no-op0회가 이 제안을 대체한다(§1.7·DB §12.2). API는 연속번호/요청 횟수로 해석하지 않는다. 일반 컬럼의 단순 `updated_at` 갱신은 의미 변경으로 세지 않는다. 메타 순환 증분을 피하도록 명시한 변경 열과 전파 DAG를 migration에 고정한다. 조회 SUM/MAX/hash를 expectedRevision으로 바꾸지 않는다.

BE는 receipt 재생 여부를 먼저 확인하고 인증/가림은 매번 재검사한다. 신규 쓰기는 영향 root를 정해 안정된 종류/UUID 순으로 잠그고 예상 revision을 확인한 뒤 업무 쓰기·사건·outbox를 commit한다. 배열은 행별 부분 성공, 같은 옵션 내부 구성/공급처/시각은 원자적이다. DB에 직접 들어오는 잘못된 writer도 제약·revision propagation을 피하지 못하게 하고, 경합 deadlock은 전체 transaction rollback/retry로 다룬다. 구 소비자가 새 mutation_revision을 모르는 상태에서 stale expectedRevision 쓰기를 허용하지 않는다.

**R42/R43 판정/남은 API 관문:** 고정 Y는 numeric Revision과 강한 ETag를 같은 것으로 설명하지만 R42/R43은 쓰기 CAS와 동적 GET validator를 분리했다. 단건 새 합성 CAS는 정규10진 `X-Expected-Revision`, 배열은 `expectedRevision`이며 값은 정수0~9007199254740991이다. bigint를 먼저 정수로 범위 검사한 뒤 안전 정수로 변환하고 범위를 넘으면 실패한다. DB 제약/증분도 이 상한에서 순환·반올림·재초기화 없이 거부하도록 후속 구현/검증한다. If-Match는 실제 강한 GET validator를 제공하는 표상에서만 쓰고 약한 ETag/생략을 쓰기 CAS에 전달하지 않는다. 누락428/충돌412, 재인가 뒤 기존 receipt를 CAS보다 먼저 확인한다. F-1/T277-32 상태 CAS 파서·currentRevision/expectedRevision·DTO source 정정은 API/BE 소유다. API draft.4 지정 병합 입력 전에는 이를 구현하지 않는다. 이 numeric 범위는 G09-I recoveryEpoch의 정규10진 양수bigint 문자열·BigInt codec과 다르다. 다른 revision-bearing DTO(Claim/Intake/Import/Runner/Job/HumanCheck/AITask/PortalReturn/RowResult)는 각 모듈 첫 구현 전에 추가 대조하며 자동 제외하지 않는다.

R43의 안정 줄 키는 **batchId+orderItemId**다. Batch/PortalBatch/BatchLine 전체 변경·전송은 batch CAS, PortalLine 행 회신은 grant의 batch 내 orderItemId에 대한 **item CAS+현재 grant/소속/잠금**을 함께 검사한다. active fulfillment 교체는 item root 판을 초기화하지 않는다. 순수 heartbeat/관측 시각만의 갱신은 제외해도 실제 수취인 가림·연결/활성/업무 진입 조건은 매 요청 재검사하며, 수취인 가림 등 실질 쓰기 전제 변경의 item revision은 증가시킨다.

### 3-B. 전역 일정 원본과 계정별 실행 snapshot

R43/R44에 따라70dd826의 전역 authoritative optional_collection/auto_order_ack 열 제안을 교정한다. seller `schedule_settings`는 **기본 시각·승인된 전역 업무 창**만 소유하고 `schedule_default_slots(seller_id,position,local_time)`를 갖는다. 기본 시각은 상품 첫 발주 스케줄에 미리 채우는 제안이며 이미 정한 상품·옵션·확정 발생분을 바꾸지 않는다. 시각1~24개·중복 없음·분 단위·KST, start≠end/익일 flag 일치를 DB 제약으로 보장한다. 빈 시각 배열은 transaction 종료에 검사한다. 기본 시각 자체의 새로운 숫자를 만들지 않는다.

선택 주기 수집은 **connection ID/해당 설정 판**의 명시 값이다. 물리 후보는 `connection_collection_settings(seller_id,connection_id,optional_collection_enabled,optional_collection_minutes)`의 `(seller_id,connection_id)` PK와 연결 소속1:1 복합 FK이며 기존 `channel_connections.mutation_revision`을 CAS root로 쓴다. 주기 하한15분과 미설정 분의 nullable/required 표현은 지정 API draft.4와 맞추며, 승인받지 않은 주기 숫자를 기본값으로 넣지 않는다. autoOrderAck 원본은 이미 있는 `connection_operations.auto_ack_enabled`의 해당 연결 order.ack 설정을 재사용하는 안으로, 두 테이블에 권위 값을 중복 저장하지 않는다. connection root/config 판과 enqueue 입력의 귀속을 함께 기록한다. 현 draft.3의 단일 ScheduleSettings 응답을 DB 임의 전역값으로 채우지 않고 API가 자원/필드 귀속을 정정한다.

기존 execution_windows는 scope별 **적용 판/실제 창 snapshot**을 유지한다. 설정 변경으로 진행 browser_budget_windows의 시작/끝/사용량을 덮지 않는다(D:141~142·235). 새 설정 판은 다음 창에 적용되며 각 scope의 적용 판을 추적한다. 기존 상품 일정과 이 전역 기본값은 같은 행이 아니다. 다음 Job은 실제 등록 jobs.scheduled_at/available_at과 계정 scope에서 조회하며 전역 설정 값을 성공/예정 기록처럼 꾸미지 않는다.

R44는 **신규 연결만** optional collection=꺼짐·autoAck=켬을 승인했고 토스 autoAck는 P-11·12 조건을 유지한다. 전역 상속/덮어쓰기 예외는 없다. 기존 연결 값이 불명확하면 이 기본값/다수결로 채우지 않고 승인된 출처를 확인한다. 저장 뒤 새 예약은 그때 유효한 판을 쓰며 이미 enqueue/인수한 입력·시각을 조용히 바꾸지 않는다. 실행 직전 연결/활성/업무 창은 다시 검사한다. 전역 기본 시각 변경이 기존 상품별 override를 일괄 재작성하지 않는다. PR #22/API draft.4 실제 병합 입력 전에는 이 저장 구조·신규 기본값을 구현하지 않는다.

### 3-C. 연락처·플랫폼 설정·관측을 구분

제안하는 `supplier_contacts`는 `(seller_id,supplier_id)` PK·suppliers 복합 FK인 1:1 연락처다. 이름·휴대폰·선택 email은 역할 분리된 암호문이며 전달/본인확인에 필요한 검증된 phone 참조를 제공한다. **R42 조건상 암호문 키는 F-4a의 worker 전용 로컬 비밀 경계에서만 읽고 web에는 키를 주지 않는다.** 실제 연락처를 일반 event/receipt/outbox/log에 복제하지 않는다. DB 저장/권한·유출 부재의 시험과 실제 web/worker 암호화 통합의 증거를 구분한다. 기존 `suppliers.contact_ref text NOT NULL`은 구 reader 호환만 유지하며 값의 실제 뜻을 조사하기 전 UUID/암호문으로 강제 변환하지 않는다. 임의 외부 주소록/공유 연락처 모델은 만들지 않는다.

R43/R44에 맞춘 확인분 후보는 nullable integer와 `CHECK (confirmation_due_minutes BETWEEN 30 AND 1440)`다. NULL은 미설정이며 **유효 전달 시각+120분**으로 해석한다. NULL을 권한/기한 미정이나 무응답 유예로 바꾸지 않고, 저장값을120으로 채워 사용자가 명시한 값처럼 꾸미지도 않는다. 기준은 차수가 전달됨이 된 유효 시도/사건이며 카톡은 검증된 전달 웹훅 또는 판매자 ‘보냈어요’ 시각이다. 확인분 변경은 **아직 기한 전인 미확인 차수**의 원 전달 시각에 새 값을 적용한다. 기존 기한 도래 여부는 잠금 뒤 fresh DB 시각으로 검사하고 원 전달 시각·적용 근거/판을 보존한다. 전달 시각을 변경 시각으로 재기산하거나 이미 기한 지난 차수를 새 유예로 되살리지 않는다. 영향을 받는 batch의 기한/쓰기 전제 변경도 명시적 revision 전파/transaction 범위에 포함하며 DEC-017 긴급 기준과 분리한다. 기존 confirmation_due_rule 텍스트는 근거 없이 NULL/120으로 일괄 변환하지 않는다.

현재 S:2559의 외부 ID NOT NULL은 R43의 browser/manual 모두 nullable 의미와 다르므로 지정 API와 후속 migration으로 맞춘다. browser NULL은 외부 ID 미확인이고 등록된 내부 scope·검증된 세션/커넥터로 판단하며, 가짜 계정 ID/동작 권한을 만들지 않는다. manual에는 자동 임대를 주지 않는다. seller+supplier의 **현재 연결1개를 부분 UNIQUE와 supplier CAS**로 보장한다(현 S:4536~4544에는 그 UNIQUE가 없음). 동일 계정/방식 수정은 내부 ID를 유지하고 다른 계정은 옛 연결/Job 이력을 보존한 새 scope로 처리한다. 현재/과거 구분의 물리 열과 predicate는 1차 migration의 명시 계약으로 확정한다. 외부 ID 확인 가능성은 어댑터 PoC이며 신규 API 능력·비밀번호/cookie 저장 열을 추가하지 않는다.

`runner_scope_login_reports`의 원본은 **서버가 발급한 session_check 명령의 인증된 typed 완료 결과**다. seller/device/key_generation/recovery_epoch/scope와 source_command_id·서버 발급 점검 순서·수용 시각을 typed FK/제약으로 묶는다. 동일 scope의 connection XOR, 현재 기기/키·회수/epoch와 명령 귀속을 검사하고 **더 높은 유효 발급 순서만** 최신 판에 반영한다. 체크 명령의 안정 identity/세대와 순서의 실제 발급 원본·DB 순서 보장은 후속 저장 계약에 명시한다. 기존 `completeRunnerCommand`의 outcome/code만으로 typed 점검 상태가 존재한다고 가정하지 않고 API draft.4 입력을 소비한다.

heartbeat는 재전달 채널일 뿐 점검 원본/최신 판/권한을 바꾸지 않는다. client checkedAt도 발급 순서를 대신하지 않는다. 현재 유효 기기/세대의 수용 보고가 없으면 **확인못함·checkedAt:null**, 있으면 마지막 점검 시각을 표시하며 꺼짐/미보고와 구분한다. 옛 기기 보고를 현재 값에 결합하지 않고 새 TTL은 만들지 않는다. 토스 API 연결 loginState는 해당없음이다. Connection.failureCode는 최신 해당 연결 state_event.reason_code, 플랫폼 skipReason은 해당 tracking Job의 실제 코드+registry로 투영하며 별도 자유문구 테이블은 제안하지 않는다.

### 3-H. 실행 고정 입력·관측·파일 관계

이번 실행 입력과 이동 가능한 collection_checkpoints를 분리한다. `job_input_snapshots`는 `(seller_id,job_id,input_revision)` UNIQUE·kind/input schema 판/생성근거를 가진 불변 입력이다. 핵심 FK/집계 대상은 JSON 봉투로 저장하지 않는다. **enqueue 때 window/대상/양식/발주 freeze/판을 고정하고 attempt는 그 입력을 참조하며 같은 Job retry는 같은 inputRevision**을 쓴다. 신뢰된 enqueue 원인(예약/명시적 전체/선택 재조회)과 선택 범위·적용 상태 정책판을 보존한다. 이후 checkpoint/상품 현재값으로 입력을 재작성하지 않는다. page cursor는 범위/필터/입력판에 묶고 만료 때 같은 입력을 재조회하되 업무키로 중복을 억제한다. 실패/중단/부분 페이지만으로 성공 checkpoint를 앞당기지 않고 전체 범위의 페이지·검증·저장 확정 뒤에만 진행한다.

| Task kind | 불변 입력의 typed 원본 제안 | 검증/재시도 경계 |
| --- | --- | --- |
| order.collect | query_start/query_end CHECK start<end, status_filter child 집합·유효 상태 정책판 | statuses:[]는 해당 연결/기간의 승인 수집 상태 전체(추가 필터 없음). 실제 window/filter/정책판을 보존하고 현재 상태 registry 변화로 과거 의미를 바꾸지 않음 |
| claim.read | 같은 query window와 선택 order_item child, 신뢰된 enqueue 원인/선택 범위 | orderItemIds:[]는 계정 기간의 예약/전체 조회에만 허용. 선택 재조회는 비어 있으면 전체로 확대하지 않으며 빈 **결과**는0건. 같은 seller·connection/source 소속 item만 |
| product.list | full_scan NOT NULL boolean | 현재 목록 상태에서 fullScan을 나중에 역추론하지 않음 |
| order.ack | 선택 job_target/order_item·그때의 mutation_revision | targets가 해당 job/input에 속하고 source/connection 일치. 최신 취소/claim 검사는 쓰기 직전 별도 |
| shipment.write / shipment.update | job_target의 item/fulfillment/shipment_id+revision·검증된 carrier/number의 불변 shipment 참조 | 현재 current_shipment_id를 결과 수용 때 입력으로 재구성하지 않음. shipment snapshot에 있는 번호를 별도 전체 payload로 복제하지 않음 |
| supplier.upload | batch_id+template_file_id+template revision·발주 freeze 판 | 같은 supplier/tenant·검사 통과·미삭제 asset·해당 차수/입력 판 FK. 최신 공급처 template로 과거 실행 바꾸지 않음 |
| supplier.tracking | batch_id·고정 대상 줄의 안정 targetId/inputRevision | R43대로 Task 고정 대상과 Result 각 항목에 같은 targetId를 제공. 서버는 inputRevision/attempt/batch/줄 소속을 검증한 항목만 반영. 고정 draft.3에는 ID가 없으므로 API draft.4 반영 전 writer 차단. 배열 순서/송장번호 결합 금지 |

job_attempts는 확정 input_revision의 같은 job FK를 참조하고 관측/결과는 그 attempt·target·입력판으로 고정한다. 선택 입력 집합이 반드시 맞는 kind의 relation에만 존재하도록 discriminator/check·복합 FK/지연 검사로 보장한다. targets를 수정해 이전 attempt의 의미를 바꾸지 못하도록 입력 target의 immutable 식별과 새 attempt 실행 상태를 구분한다. 신규 인수 시 유효 not_after/epoch가 기존 snapshot guard와 일치해야 한다. 결과 kind/대상/lease/attempt/세대·epoch·유효기간 검사는 현재 발급 계보와 함께 BE가 처리한다.

R48로 승인된 `job_input_snapshots.read_deadline_at`은 명시 기한 없는 승인3종 서버 읽기의 최초 scheduled_at+enqueue 당시 상한을 한 번 고정한다. inputRevision·정책판·최초 예정 시각과 함께 보존하고 이후 상수 변경/재시도/재인수로 재계산하지 않는다. 인수 전 만료도 이 snapshot으로 판정하며 누락이면 추정 처리하지 않는다. 실제 인수 not_after는 이 한계와 적용 업무 창 끝 중 이른 시각, 창 비대상이면 이 한계다. 현재 발급 not_after/epoch NULL 동치·attempt 비NULL/시작<기한을 유지한다. 숫자표/jobs 중복 deadline/공개 readDeadlineAt은 추가하지 않는다. JOB20/21·EXC12·collection_delayed/evidence의 승인 조건은 §1.6/후속 계획 §2를 소비한다.

`job_target_observations`는 seller·job/attempt/target 복합 FK, 단계(preflight/result/reconcile; 서버가 호출 경로로 정함), 관측 시각/DB 수신 시각, external_state, nullable carrier/번호 쌍, result(applied/not_applied/unknown), 검증된 evidence FK다. 재생 key/digest로 같은 수용 건을 중복 적용하지 않으며 **외부 결과 미확인**을 미반영으로 바꾸지 않는다. 기존 job_targets.result JSON은 새 writer의 만능 결과 원본으로 키우지 않는다. 구조 전환은 구 reader와 호환 기간을 계약한다.

JobProgress는 기존 attempt+progress_sequence UNIQUE·digest·event를 유지하고 stage/completed_items/total_items를 typed 저장한다. 기존 DTO의 각 count>=0을 보장한다. completed<=total처럼 아직 없는 정책을 DB CHECK로 추가하지 않는다. 입력 건수는 업무 완료 증거/외부 성공이 아니다.

`batch_preview_assets(seller_id,batch_id,batch_revision,asset_id,created_at)`의 batch_revision은 **미리보기 생성에 사용한 불변 입력판**이다. 현재 purchase_orders.mutation_revision과 파생 자산의 식별/생성 근거를 구분한다. R42대로 생성 요청·파일 생성·자산 연결/완료만으로 mutation_revision을 증가시키지 않는다. 이 관계를 §3-A의 증분 DAG에서 제외해 ‘판 n으로 생성→연결 때문에 n+1→완료 직후 stale’ 순환을 막는다. input의 현재판을 참조하는 가변 FK 때문에 과거 생성근거가 무효화되지 않도록 batch 소속 FK와 불변 생성근거의 보장을 구분한다.

같은 batch 입력판의 조회 대상 하나를 UNIQUE로 정하는 안과 재생성 결과 선택은 구체 API/BE 입력으로 확정한다. 파생 asset ID/생성 근거를 쓰기 CAS 숫자와 합성하지 않는다. asset 목적=batch_export·사용가능·tenant 일치와 실제 파일 소속을 검사한다. 생성 기준 batch_revision이 현재 mutation_revision보다 낮으면 stale이며 현재판 미리보기로 응답하지 않는다. **R43은 previewFileId에 사용가능·현재판 파일만 제공하고 생성 판 previewBatchRevision을 동반**하도록 정했다. generation 실패 때 옛 판의 파일을 현재판이라고 채우지 않는다. T277-26의 intake/주문 파일 membership·기한을 대체하지 않고 그 기한을 소비한다. supplier.upload는 enqueue 입력 snapshot에 고정한 발주/파일/양식 판을 쓰며 미리보기 파일의 완료/교체를 양식 판 변경으로 해석하지 않는다. 양식/미리보기는 H에서 연결을 만들되 표시명/검사 오류는 E가 필요하다.

아래는 문서상 상태 추적으로 확인할 승인 조건이며 **실제 DB 시험 결과가 아니다**. 후속 V2 H가 동일 조건을 실행해야 한다.

| 상황 | 입력판과 파생 결과 | 요구되는 판정 |
| --- | --- | --- |
| 생성 중 업무 입력 불변 | batch n → 입력 n의 asset A 연결 → batch n 유지 | A 연결 자체로 stale이 되지 않음 |
| 생성 중 포함/제외 등 업무 입력 변경 | batch n으로 생성 시작 → batch n+1 → 입력 n의 A 완료 | 생성근거 n 보존·stale. 완료가 현재판을 n으로 되돌리거나 자동 n+2로 올리지 않음 |
| 동일 입력의 재생성 | batch n → 입력 n의 A/B 생성 | 파생 결과 식별/선택만 처리. batch n 유지. 정확 재생/현재 결과 선택 규칙은 R43/후속 검토를 소비 |

Job.decisionReason은 실제 판정 사건코드/정책판/registry, resumeScheduledAt은 실제 이월 사건의 available_at, urgentAt은 대상 기한+BR-014의 해당 판정값에서 투영한다. supplierCutoffAt은 승인된 원본이 없으면 **NULL**이다. Batch.deliveredAt/deliveryEvidence는 **같은 유효 전달 시도**의 성공 사건/근거에서 고른다. confirmedAt은 **TRN-PO-11/13의 전체 확인 전이 시각을 한 번 기록**하며(D:359·361, S:568·570), freeze된 확인 대상에 명시적 발주 확인이 갖춰져야 한다. 부분 회신/송장/최근 callback이나 단순 MAX만으로 전체 확인을 만들지 않는다. 이 시각과 C의 확인분 재산정은 서로 다른 사실이며 원 전달 기준을 덮지 않는다.

## 4. 후속 D·E·F·G·I·J·K·L 모델 경계

1차 승인은 아래 후속 구현 승인/제외가 아니다. 각 항목 첫 소비자 전에 별도 DB 계약·migration 또는 개발 총괄의 명시적 제외 판정이 필요하다.

- **D:** claim의 현재 외부 snapshot에 reason/nullable refund boolean·raw state·amount를 추가하고 source 시각/관측시각을 구분한다. 회수 tracking은 claim/item 소속의 별도 typed 관계, supplier fact는 note/stop_result/inspection과 사진 child를 갖는다. 같은 reply/claim·파일 검사/tenant 및 이상 검수의 사진 필수 조건을 실제 DB가 검사해야 한다. free text의 PII 처리·occurredAt 부재 표시·늦은 외부 snapshot/회신 판 선택은 API/BE 답이 필요하다. 외부 시각이 없을 때 이를 아는 표시 없이 observed_at을 발생시각이라고 꾸미지 않는다.
- **E:** 자산의 정제 표시명과 bounded code/path 오류 저장만 추가한다. message는 입력값을 포함하지 않는 registry판의 문구다. 사용가능 조건의 형식·크기·해시와 기존 참조 guard는 유지한다. 자산 삭제 뒤 거절 metadata의 조회 가능 범위도 기존 보존 주체에 연결하며 신규 독립 TTL은 정하지 않는다.
- **F:** imports·import_rows의 정체성/row revision·수용 receipt/result FK와 kind별 staging을 구분한다. orders/products/tracking의 원문 후보는 검증 전 값이라 nullable typed 후보+입력 원문/존재 여부가 필요하다. 정상 FK는 해석된 유효 참조에만 두고 잘못된 ID·빈/음수 수량·빈 송장을 지우지 않는다. recipient/PII 원문은 암호화한다. PATCH 누락=유지/null=명시 비움을 저장·검증하고, 이미 적용한 행은 원래 결과 FK/receipt로 재생한다. 집계 COUNT는 한 조회 snapshot으로 계산해 별도 카운터 불일치를 만들지 않는다. 파일 hash는 수정판 CAS/도메인 효과 key를 대신하지 않는다. 포털 수정은 해당 grant 차수/행과 현재 잠금을 검사한다.
- **G:** intake ordered_at·행 sale amount/source 후보·정상 매핑 참조·등록 당시 고정을 추가한다. 헤더 recipient는 현재 행에서 조립하는 것이 기본이며 임의 첫행/별도 PII 사본을 만들지 않는다. 여러 다른 수취인과 salesChannel의 ‘표시 문자열/선택 source ID’ 의미, saleAmount의 행 합계 및 할인 반영 방식·duplicateDisposition 허용값/검토 대상 snapshot을 승인 기획과 API에서 고정해야 한다. 후보 관계는 같은 seller intake FK와 canonical pair 중복 방지, 확인 감사는 receipt/배우·시각과 연결한다. 등록 주문 연결/PII 정리 소속은26/27/35 경계와 재대조한다.
- **I:** 현재 DB bigint·임대/notAfter·현재 permit source를 재사용한다. §1.2~1.6의 R43~48·PR23/24를 소비하며 새 상한 설정/jobs 중복 열은 만들지 않는다. 논리 읽기 한계는 H의 승인 typed snapshot 열로 구분한다. 만료 종결/자동 해소 의미는 승인됐고 DB 카탈로그·예외 저장/API/F-2 입력 반영은 남는다. 예약 nullable not_after와 논리 읽기 한계·epoch codec 실증은 지정 API draft.4와 대조한다. 기존 열 재사용 판단은 ‘API 수정 완료/실제 인수 실행 통과’가 아니다.
- **J:** 사건/시도별 operation·method·검증시각의 유일한 근거가 없는 경우만 작은 typed context를 추가한다. actorType은 state_events.actor_type에서 투영한다. ManualAction은 H 입력 snapshot/현재 권한·가림/안전 URL·파일과 현재 이유/기한으로 계산한다. 가린 복사값의 화면 응답을 보관 테이블로 복제하지 않는다. 과거 사건의 누락 metadata를 현재 actor ID 모양/현재 Job 설정으로 backfill하지 않는다.
- **K:** 최신 기기 로컬 보고 scalar와 프로그램별 상태를 따로 저장하고, server task counts는 기존 모델에서 조립한다. 로컬 사용량의 날짜/보고시각·역전 방지 정보가 현 heartbeat에 없으므로 자정 너머 지연 보고를 새날 usedToday로 확정하지 않는다. 미보고/만료/회수 기기 표현과 lastProcessedAt이 모든 유효 제출/성공만 중 무엇인지 API와 정한다. 서버 AI 설정/원격 예약·새 TTL은 추가하지 않는다.
- **L:** runner challenge는 OIDC나 등록 code와 별도 typed 인증 객체다. 기기·key_generation·recovery_epoch 및 issued/expires/consumed는 발급 때 고정하고 DB fresh 시각 CAS로 단일 소비한다. 원 nonce를 서명 검증/같은 challenge 응답 재생에 어떻게 재구성하는지, 발급 credential 응답 유실 때 기존 결과 재현/새 challenge 중 무엇인지 KG-02 계약이 선행한다. 짧다는 이유로 미완료 receipt 삭제나 토큰 평문 보관을 추가하지 않는다.

## 5. 첫 구현 순서·PR 경계·동시 파일 통제

P:87의 ‘한 번에 DB migration PR 하나’와 P:213~241의 순서를 소비한다. 단, P:217에 F-2 전이라고 적힌 I를 P:234의 ‘이후’ 나열만 보고 늦추지 않는다. R40이 후속34/36/35의 순서를 추가했다.

| 경계 | 포함/첫 소비자 | 선행/계약 인계 |
| --- | --- | --- |
| 0: T277-26 | draft.6의 승인 보관·파기 파일/primitive | PR14 실제 병합 ed72fdef는 §1.6에서 읽기 대조 완료. 브랜치 merge/구현 재개는 아님. 기존3개 checksum 보존, R49 후속1~4 계획 반영 |
| 1: T277-17 1차 DB PR | **A·B·C·H** root CAS/전역·연결별 설정/공급처·typed 점검/Job 입력·관측·자산 관계 + 각 제약·인계, 추가 승인/R49 계획 | R42~48 조건 + 지정 기획/API draft.4 main 입력·개발 주관 resume. 26 실제 병합은 확인. H→F-2, A/B/C→CONN/COL/MAP/PO. 하나의 후속 migration PR이 기본이며 R42는 A 답이 늦을 때 F-2용 H만 먼저 내는 세부 PR 분리를 허용. R40 직렬 순서와 I/F-2 관문 유지 |
| 별도 직렬 작업 | **T277-34 → T277-36 → T277-35** | 지정 API draft.4/기획판·R39를 각 새 작업이 소비. 이번 워커 미구현. 전체 파기 실증27 전 재가입 차단 유지 |
| T277-17 후속 2 | I(API 표현), J(COL-2 활동), E(PO-2 파일) | I는 F-2 구현 전에 API 수정. J는 COL-2 활동 칸 전, E는 PO-2 전. 1차 PR이 M1 모든 화면을 무조건 개방하는 것은 아님 |
| 후속 3 | D(CLM-1)·F(POR-2) | M2 첫 모듈 전, typed snapshot/회신·import/행 재생 각각 검토 가능한 DB PR로 직렬화 |
| 후속 4 | L(RUN-1)·K(RUN-4) | F-2 뒤 실행기 병렬 트랙 착수 전 KG-02/auth 저장과 로컬 보고. 기존 task/claim 저장은 재작성 없음 |
| 후속 5 | G(INT-1) | M5 접수 전. T277-35 선택 원본·26 시계/27 행 대응을 재대조하며 미승인 파기 문제를 자체 확정하지 않음 |

후속 묶음 순서는 실제 소비자 착수에 맞춰 조정하되 **D·E·F·G·I·J·K·L은 전부 미해소**로 유지한다. 각 DB PR의 계약/검증 head가 소비자 첫 구현 PR보다 먼저 제공돼야 한다. 현재1차 입력/resume는 §1.7에서 해소됐으며 전체를 한 번에 마칠 수 없는 이유는 R40 직렬 순서와 후속 모듈/소비자 차이다. PR14 실제 병합은 해소됐지만 R43~48 의미 답 수령을 구현·소비자 반영 완료로 바꾸지 않는다.

## 6. 승인 뒤 migration·V2·DevOps 인계 계획

과거 계획을 §1.7의 재개/고정 입력에 맞춰 실행한다. DB.md draft.7과 후속 migration을 만들었고 실제 V2/미실행은 별도 검증 기록에 고정한다. 번호는 그때 migration 목록/실제 history를 대조해 배정하며 기존 두 파일 checksum과26 파일 checksum을 보존한다. version 날짜를 미리 예약하지 않는다. `schema.sql`, `schema-security.json`, `src/database.ts`는 실제 적용 catalog로 생성/검사한다. R49 영향별 후속 V2/권한/복구 계획은 [별도 문서 §3~7](T277-17-r49-followup-plan.md)에 둔다.

Expand/이전 데이터 방침: 신규 typed 관계·revision은 추가 방식으로 구현한다. 기존 텍스트 contact/rule·다른 계정별 설정·고정되지 않은 과거 Job 입력을 최신 값으로 추정 backfill하지 않는다. 전환 전 조사로 NULL/중복/소속/사용자/미완료 Job 건수를 확인하고 해석 불명은 차단 보고한다. 기존 P3 업무 writer 미구현이라는 사실은 운영 DB 데이터가 무조건 없다는 보장이 아니다. 새 writer를 켜기 전에 구 reader의 NOT NULL/old version 가정·새 자식 relation/권한을 확인하고 consumer 변경은 풀스택이 소유한다.

V2(공개 DB 계약/스키마 변경)는 PostgreSQL17 격리 Unix socket·합성 fixture에서 다음을 실제 실행한다. 운영/공유 DB는 대상이 아니다.

| 검증 | 합격 근거/증거 계획 |
| --- | --- |
| clean install | 빈 DB에 initial→보안→26→1차 후속을 적용, engine/tool version·모든 적용 version·파일 SHA 기록 |
| 이전 revision upgrade |26까지인 별도 DB에 대표 기존 supplier/일정/Job/관계 데이터를 넣어 후속 적용. 기존 ID/금액/상태·시각/PII·권한·과거 history가 유지되는지 비교. 의미 불명 기존 값은 조용히 변환하지 않는 실패 경로도 실행 |
| schema/history/drift·재실행 | dump/ACL/기본 ACL/생성 타입·파일 checksum·history/status 대조. 동일 migrate 재실행 때 추가 history/업무 변경0. 임시 열/권한 drift의 실제 탐지·원복. 기존 도구를 재사용하고 변경 영향에 맞게만 확장 |
| A | 부모/자식 정상 증분·상태 version/event 분리, 실제 상속 옵션에만 전파·순수 집계/시각 변경 제외. 포함/제외·active run 교체에도 옛 CAS 무효·batch/item 안정 키 분리. 두 session 경쟁·receipt 재생 무증분·rollback 보존, tenant 교차/직접 감소·대입·재초기화 거부. 안전 정수 상한/초과와 codec·새 헤더/배열은 DB 범위 시험과 API/BE 통합 책임을 구분 |
| B/C | 연결별 신규 꺼짐/켬·전역 변경으로 기존 설정/상품/예약 불변·선택 주기 경계·tenant FK, 진행 창/예산 보존. 확인분29/30/1440/1441·NULL120 해석·원 전달 기준·미확인/기한 도래 경합, text 불명 변환 거부. 현재 연결1개 부분 UNIQUE·옛 scope 보존. source_command/기기/키/epoch/scope·발급 순서 역전/재전달·회수/교차 tenant 거부. 평문 연락처 event/receipt/outbox/log 유출 부재와 실제 web/worker 암호화 통합은 증거 분리 |
| H |8종 입력/Job/attempt/target·범위·파일/양식/shipment 판/tenant, selected empty 전체 확대 거부. snapshot/최초 scheduled_at 불변·retry inputRevision·cursor/전체 완료 checkpoint는 BE 통합 구분. targetId·Progress 재생/옛 세대/건수·unknown·미리보기 무증분/stale·전체 확인 시각. 지정 판 뒤 TRN-JOB-20/21의 허용/쓰기·실행중·잘못된 actor/reason/kind 거부·event 원자성과 typed 수집 지연 소속/중복 제약을 시험. 연속2회/같은 범위 성공 해소·SKIP LOCKED 종결은 F-2의 SCN-JOB-15·16 통합 증거로 분리 |
| 변경 영향 | 기존52 제약/권한 그룹 중 영향 guard/ACL·파일/attempt/상태/event를 재실행하고 새 모듈 제약을 추가. 앱 없는 DB 검사로 BE/API/외부 쓰기·운영 통합을 통과시켰다고 하지 않음. 저장소 필수 CI는 작성 PR의 정확 head로 별도 확인 |

같은 사유 V2 재실행은 2회까지만 하며 초과 필요 시 조정자에게 묻는다. 명령/입력/엔진 버전/stdout/종료코드/미실행은 `docs/db/evidence/`에 보존한다. 새 모델에 필요한 시험만 추가하고 구현을 그대로 다시 쓰는 미러 테스트는 만들지 않는다.

DevOps 실행·중단·복구 인계: 승인한 exact PR head/checksum·26→1차 순서·migration 역할/기존 최소 ACL·lock/statement timeout을 먼저 확인한다. NULL/불명 backfill·FK/CHECK·history/drift 불일치·미완료 입력 미확정이면 writer/스케줄러를 열지 않는다. 적용 실패는 같은 dbmate transaction rollback 후 원인을 보고하고 무한 재시도하지 않는다. 성공 후 새 저장 계약을 소비하는 reader 검증→허용 writer 순서로 켠다. 이미 새 데이터가 생겼으면 down/drop으로 잃지 않고 writer 중지·이전 reader 호환 확인 뒤 승인한 후속 roll-forward를 기본으로 한다. DB restore/PITR·외부 효과 보상·실제 파기/백업+7일은 별도 승인/26·27·DevOps 경계이며 이 PR의 schema rollback으로 해결했다고 주장하지 않는다.

## 7. 제출한 사전 검토 안건과 결과 추적

아래 질문은 고정 초안70dd826에서 조정자에게 제출한 원래 안건이다. 개발 총괄 R42·풀스택 R43/기획 R44·R45~49·병합 PR23/24/14는 §1.1~1.6과 해당 모델 절에 기록했다. 전이/추가 모델 의미와26 실제 병합은 수령했고 지정 나머지 기획/API main 입력·resume·실제 DB/API/BE 반영/실증은 남는다. 아래 원 질문은 이력으로 보존하고 중복 제출하지 않는다. R49-4 원 사건/누락 처리의 새 확인안은 [후속 계획 §6.2](T277-17-r49-followup-plan.md)에만 묶었다.

**질문 1 — 개발 총괄 등급2:** 위 고정 DB draft.6/API draft.3과 R40 순서를 입력으로 §3의 A·B·C·H 모델/§5 첫 PR 경계를 검토해 달라. mutation_revision과 상태 version 분리, coarse batch CAS, 전역 원본+scope 실행 snapshot, 공급처 1:1 typed 연락처/설정+기기 관측, Job kind별 immutable 입력/attempt/observation/asset 관계를 승인할지·수정할지와 지정 입력 판/조건을 기록해 달라.26 실제 병합 전 공유 파일 구현을 하지 않는 조건을 유지한다. 후속 I/J/E 등은 제외하지 않는다.

**질문 2 — 풀스택에 묶어 전달할 의미 확인:** 아래 묶음의 답을 API/BE author로부터 받아 같은 검토에 연결해 달라. 초안의 추천을 정책 결정으로 간주하지 않는다.

| 묶음 | 확인받을 결정/추천과 영향 |
| --- | --- |
| A CAS/ETag | root mutation_revision은 쓰기 전제 집합의 CAS, 동적 GET 강한 ETag는 별도 표현으로 정정하는 안을 추천한다. 어떤 자식 변경이 어느 root를 무효화하는지 §3-A 표와 포함/제외 BatchLine의 batch 공통 판을 확인한다. 현재 numeric Revision 설명/source 수정은 API 소유 |
| B 적용 범위 | defaultTimes는 신규 template/기존 상속 중 무엇인지, optionalCollection·autoAck는 기존/신규 모든 connection에 같은 값인지 계정별 override인지, 설정 변경→새 예약/진행 창/이미 예약한 Job 적용을 명시한다. 미정 기본값은 주입하지 않는다 |
| C 공급처/점검 | contact_ref 실제 의미·보관 접근 역할, confirmation_due_rule의 승인 변환·NULL 의미, nullable externalAccountId와 플랫폼 method 조합, 기기 report 역전/미보고/옛 체크의 표현·서버 귀속 근거를 확인한다. 토스는 해당없음·failure/skip은 typed event code 파생을 추천한다 |
| H 실행 입력/시각 | enqueue 입력 고정과 retry/page cursor·checkpoint 경계, status/선택 item 빈 배열 의미, supplier tracking 결과의 안정 target ID, preview/양식 파일 판 귀속, delivered/confirmed 시각의 부분 회신 집계 규칙을 확인한다. cutoff 원본 없는 nullable 값과 reason/resume/urgent source를 명시한다 |
| I 기존 합의 | F-2 전 notAfter nullable/lease nonNULL·현재 permit source·정규 bigint 문자열/API codec 정정과 유한 읽기 상한 KG-02를 별도 소유자가 확정하도록 연결한다.1차 DB 모델 승인으로 I 표현 수정 완료를 대신하지 않는다 |

## 8. 이번 정적 확인·미실행·CORE_VALUE

이번 단계는 고정 파일/실제 DDL/DTO 필드·사용 모듈을 읽은 **정적 설계 대조**다. 최초70dd826의12개 묶음 누락/중복·출처 SHA·기존 migration checksum 보존/파일 경계는 [설계 대조 로그](evidence/T277-17-design.log), R43~46/PR23 추가 입력의 실제 PR 상태/판·전이 차이·문서 범위 검사는 [후속 대조 로그](evidence/T277-17-r43-r45-design.log)의 각 관찰 구간에 남긴다. DB.md·API/YAML·schema/migration·repository/query·업무 transaction·seed·앱·CI·인프라 변경은 없다. PG17 clean/upgrade/제약·경합·BE/API·운영/공유 적용은 **미실행**이며 승인 뒤 V2 계획과 구분한다. 아직 PR은 열지 않았으며 전체 작업 완료가 아니다.

- [x] 상품→판매 옵션→판매처 판매의 FK/소속과 상품별 내역을 유지한다(P1~P3).
- [x] 미연결·미상 금액·미보고 관측을 숨기거나 0/거짓 기본값으로 만들지 않는다(P6·P7).
- [x] 공급처 일괄 차수/포털 회신은 유지하고 revision·입력 보존이 행별/한 옵션 원자성을 지원한다(P4·P8).
- [x] 긴급/기한은 승인 BR-014 근거로 드러내며 새 마감 정책을 만들지 않는다(P5).


## PR32 후속 정합·통합 입력

조정자 msg_5ff8ad3db3b8은 R47/R48 메모의 `연결/실행기`를 표기 오차로 정정하고 공식 API draft.5의 `연결·실행기`를 저장 CHECK/시험/DB 계약에 그대로 쓰도록 승인했다. 위 보존 표도 이 정정을 따른다. 별도 응답 변환 계약은 없다. 지정 base743ec5b를 정상 merge한15616eca6dac7958289f040ff58efc0c1c17a259는 DB 파일을 바꾸지 않았고 B/C의 일정·연락처·CAS·예외 schema/operation/확장 블록은 e98b253과 바이트 동일하다. 충돌은 위키 도구가 양쪽에 추가한 두 기록뿐으로 Git union merge에서 모두 보존했다. 상세 [고정 입력/블록 hash](evidence/T277-17-core-base-category-inputs.json)를 따른다. 공급가 API/CI 소유자 commit은 통합 입력이며 T277-36/39를 이번 구현 범위로 흡수하지 않는다.

R57 msg_765f36720826/조정자 msg_92150183b9cf에 따라 BE 담당자의 시험 fixture 한정 commit을 author 보존 cherry-pick으로 같은 PR32에 받을 예정이다. DB worker는 server 파일을 직접 작성하지 않는다. category/base/BE patch를 합친 코드 판에서 최종 DB V2·BE 영향·동일 head CI를 확인하며 과거 V2와 BE15/16·adapter PREPARE를 최종 결과로 재사용하지 않는다. 이 문서 반영 시점에는 BE patch 수용/최종 검증 전이며 전체 T277-17/다른 G09·운영 gate는 유지한다.


후속 R56 msg_0a389d5db3ed/조정자 msg_2f0d2685d1aa: BE 원본 b60b521은211c79b로 author/patch를 보존해 수용했다. 합친 source의 실제 최종 DB V2·보관 영향/경합·BE16/16·계약117/117과 소스 지문 불변은 [최종 검증 기록](T277-17-core-verification.md)의 마지막 절에 고정한다. 앞 문단의 patch/최종 로컬 실행 대기는 이 결과로 해소됐고 원격 동일 head CI·리뷰/검수와 다른 G09·운영 gate는 계속 남는다.
