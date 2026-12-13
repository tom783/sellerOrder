본 것: `/Users/hellground/orca/workspaces/sellerOrder/T277-17-g09-convergence` · 고정 main `178e9f367693c0603c8e20477b83419b06159d8f` · DB `0.1.0-draft.6`·API/OpenAPI `0.1.0-draft.3` · 관찰 2026-12-14 KST · 설계 제안/문서 대조, DB 실행 없음.

# T277-17 G09-A~L 저장 설계 수렴 초안

상태: **R42 수정 조건부 모델 승인, R43·T277-26 실제 병합·API draft.4 지정 입력 대기**. 이 문서는 설계 문서이며 DB.md·schema·migration 확정판이 아니다. G09-A~L의 구현 해소/제외 판정은 아직 없다. 첫 구현 경계는 R40의 **A·B·C·H**다. 나머지 항목은 아래 대조표에서 계속 추적한다.

## 1. 입력 판·실제 파일·소비자

작업 시작 때 전용 브랜치는 main과 같은 `178e9f3`였으며 `git fetch origin main` 뒤에도 같은 full SHA였다. 원본 체크아웃은 수정하지 않았다. 아래 파일의 모든 행 번호는 이 revision에 대한 것이며, 이후 main에 들어오는 파일을 승인 판으로 자동 승격하지 않는다.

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

| 대상 | 승인/수정 조건 | 아직 열려 있는 것 |
| --- | --- | --- |
| A | 상태 version 유지·별도 root mutation_revision, migration의 명시적 전파 DAG, 고정 root 종류 순서→UUID 오름차순 잠금, 직접 대입·감소·재초기화 DB 거부. Batch/PortalBatch/BatchLine 공통 batch CAS의 재조회 비용을 1단계에 수용. 동적 GET ETag는 별도로 약한 ETag 또는 생략 | API draft.4의 CAS/ETag 문구·numeric codec·R43 의미 답. 다른 revision DTO는 각 모듈 첫 구현 전 추가 대조하며 자동 제외 없음 |
| B | schedule_settings/default slots와 기존 scope 실행 창 snapshot·진행 예산 보존 | defaultTimes·선택 수집·자동 확인 적용 범위는 API/기획 답 전 미정. 기본값 주입 금지 |
| C | 연락처 암호문 키는 F-4a worker 전용 로컬 비밀 경계, web에는 키 없음. 현재 supplier_connection 선택 UNIQUE/부분 UNIQUE를 **1차 PR에서 확정**. contact_ref/confirmation_due_rule 조사 전 변환 금지 | 구체 현재 연결 선택 및 보고·연락처 의미 R43 답. V2에 평문 연락처의 event/receipt/outbox/log 유출 부재를 포함하되 실제 web/worker 암호화 통합은 별도 실증 |
| H | enqueue 입력 snapshot 고정·attempt 참조. 미리보기 생성/asset 연결은 batch mutation_revision 증분에서 제외. 생성 기준 batch_revision보다 현재 판이 높으면 stale. supplier.upload 양식 판도 입력에 고정 | target 없는 supplier.tracking 결과는 결합 금지·API 수정 전 writer 차단. 다른 입력/시각 의미는 R43 답 |
| PR·검증 | A·B·C·H 하나의 후속 migration PR, 추정 backfill 금지·§6 V2/DevOps 인계 승인. A 답이 늦으면 F-2용 H만 별도 PR로 먼저 낼 수 있음 | H 분리는 R40 직렬 순서/후속34·36·35 개방 승인이 아님. G09-I는 F-2 전 필수, D·E·F·G·I·J·K·L 미해소 유지 |

의존 구현을 열기 전의 조건은 **R43 답·정책 미정 해소, T277-26 PR #14 실제 병합 뒤 main/새 checksum 고정, A·H 조건을 소비한 API draft.4 지정 판**이다. 조정자 전달 시 PR #14는 OPEN·미병합이었다. API draft.4가 없으면 A 쓰기 CAS/ETag를 구현하지 않는다. 현재는 문서만 수정하며 미병합26 파일·새 정책/기본값·후속34/36/35 구현을 가져오지 않는다.

## 2. G09-A~L 전체 대조표

아래는 전체 설계 대조표다. A·B·C·H의 모델은 §1.1 R42 조건부 승인을 소비하며 나머지는 검토 대기다. 추가 migration의 필요 여부는 현재 파일과 제안 모델의 차이를 뜻하며 실제 적용/해소 판정이 아니다. 보존 영향에서 새 TTL·삭제 정책은 정하지 않는다.

| ID·모듈/첫 소비자 | API DTO·쓰기/조회 | 현재 저장 근거(고정판) | 빠진 필드·관계·제약/제안 | 추가 migration | 기획·보관·tenant 영향/의존 |
| --- | --- | --- | --- | --- | --- |
| G09-A · MAP-1/2·PO-1/2, 포털·접수로 확장 | Product/SalesOption/Listing/OrderItem/BatchLine/Batch/PortalLine/PortalBatch/ScheduleSettings 등 revision. update*·savePreparationRows의 If-Match/expectedRevision 및 GET | D:1279·561·566~567; Y:21272·21396·22181·22438·24009·24089. S:2096·2241·1861에는 products/sale_options/order_items.version 자체가 없다. 상태가 있는 부모의 version은 S:446~488 전이/event 전용이다 | §3-A의 명시적 root mutation_revision과 자식 증분. 포함/제외 줄은 batch revision을 같이 쓰는 보수적 CAS 후보. PortalLine은 item root. 합계/MAX·state version 재사용 금지. 동적 GET의 강한 ETag 의미는 API 확인 필요 | 필요(상태 version과 구분) | 상품→옵션→판매 연결 유지. tenant FK·root 잠금/일괄 행별 원자·receipt 우선 재생. 값/비움 원가는 T277-36, form 선택은35의 후속 자식으로 연결만 예고 |
| G09-B · COL-1·PO-1 | ScheduleSettings.defaultTimes/optionalCollectionEnabled/optionalCollectionMinutes/autoOrderAck/browserWindow/revision; get/updateScheduleSettings·계정별 다음 Job | D:1280·140~142; Y:21920; S:2076·2330 상품 일정/slot, S:1227 scope별 업무 창, S:1060 operation별 auto_ack/config_version | seller당 설정 원본+정렬 default slots, optional >=15, 실제 CHECK 창, revision. 전역 autoAck와 계정별 값/기존·신규 연결 적용, defaultTimes의 신규 template/기존 상속 여부는 미정 | 필요 | 새 기본 시각·autoAck 기본값 발명 금지. 진행 중 창 snapshot·예산 유지. 미확인 기존 설정 변환 금지. A·H·API 적용 범위 답 선행 |
| G09-C · CONN-2·PO-1/6·RUN | Supplier 연락처/확인분/platformMethod, configureSupplierPlatform.expectedSupplierRevision, Connection.loginState/failureCode, SupplierPlatformConnection.loginState/skipReason, RunnerLoginState.state/checkedAt·heartbeat | D:1281; Y:21991·21766·27607·27743; S:2607 contact_ref/confirmation_due_rule는 text, S:2554 method/version 없음, S:1210 scope XOR, S:2186 heartbeat | 공급처 1:1 암호화 연락처와 확인분, 플랫폼 방식·CAS, 기기+scope+키 세대별 최신 점검 보고. 실패/skip는 event reason 및 registry로 파생. 토스 API loginState=해당없음 | 필요(파생값 전용 테이블 불필요) | 공급처 연락처는 구매자 PII와 분리. 새 연락처 TTL 없음. 상태의 신선도·미보고와 stale 표현은 API 확인. 외부계정 NULL 입력과 현 NOT NULL 충돌도 수렴. L 인증/K 보고와 공유 기기 근거만 연동 |
| G09-D · CLM-1·CLM-2/3·POR-4 | Claim/ClaimSnapshot.reason/occurredAt/isRefunded, collectionTracking/refundRawState/refundAmount, SupplierFact.note/inspection/stopResult/photoFileIds, recordReturnHandling.handledAt/note | D:1282; Y:22664·25856·23776; S:975 nullable external_created_at, S:2574 회신 result/reason·단일 photo·출고 shipment만 | nullable 환불 bool/원 상태/금액 snapshot, 사유 안전 저장, **회수** tracking typed 관계, 회신 typed fact·복수 사진 자식·처리 기록. occurredAt 출처 표시·현재 유효 fact 선택은 API와 수렴 | 필요 | 환불 계산/승인 없음. NULL≠false/0. 별도 회수는 출고 current_shipment에 합치지 않음. claim/item/reply/asset tenant·소속 FK, 사진/메모 정리는 기존 주문 기한에 연결; T277-26/27 파기 영향 검토 |
| G09-E · PO-2·POR-2·INT-2 | File.name/errors[].path/code/message; uploadFile/getFile/포털 업로드 및 거절 결과 조회 | D:1283; Y:23289·20958; S:1252 실제 검사 상태/형식/크기/hash/기한 있음, 표시명·오류 없음 | safe_display_name(정제명) 및 검사 오류 code/path 순서/registry판. message는 원 입력 없는 코드 문구로 재생. 거절 검사 기록은 객체 유무와 구분 | 필요 | 원 파일명·object_key·원 PII를 응답/오류에 쓰지 않음. 기존 asset 소속·기한을 소비하며 새 보관기간 없음. H 미리보기 참조와 함께 PO-2 전 필요 |
| G09-F · POR-2·INT-2 | Import/ImportRow/ImportRowValues 전 kind orders/products/tracking, ignoredColumns/집계, 행 수정 및 expectedRevision commit·RowReceipt 재생 | D:1284·1267; Y:23393·23452·27457; S:1373·1390 주문 초안 일부, S:1035 receipt·2574 회신만 | imports/rows(안정 row UUID·원 행번호·CAS·상태), kind별 검증 전 입력/오류, 적용 receipt와 typed domain 결과 FK. 누락/null 구분·성공행 불변·동일 파일 수정 별 revision. 집계는 같은 snapshot에서 파생 | 필요 | 비정상 원 수량/외부ID 후보를 정상 domain FK/CHECK로 소거하지 않음. PII 후보 암호화. portal grant의 차수·행 잠금, source별 업무키 재검사. orders staging의 PII/파일 시계와 G09-G·T277-26/27 경계 필요 |
| G09-G · INT-1/2/3 | IntakeLine/IntakeDraftLine.saleAmount/salesChannel, create/updateIntake.orderedAt, Intake.recipient·duplicateIntakeIds/duplicateDisposition | D:1285·1268; Y:23534·23565·23603; S:1390 행 option/양수 quantity/암호화 recipient, S:1416 intake_method/sales_source·등록 참조 | 초안 ordered_at, 행별 amount nullable·source 후보/확정 FK와 raw 표시, 음수/0수량 초안 보존. header recipient는 기존 행 투영; 다행 선택 근거/중복 후보는 승인 동작 대조 후 typed 관계·확인 감사 | 필요 | 미상 금액0 금지·행 합계 의미 확인. header PII 사본을 새로 만들지 않음. 다른 수취인 중 임의 첫행 선택 금지. 공개 선택 원본 FK는 T277-35, 원가 clear는36. 접수↔order 행 대응의 파기 문제는27로 임의 해소 금지 |
| G09-H · F-2·COL-1·PO-2·RUN-2/PO-6 | Task 8종의 이번 고정 입력, Job 추가시각/decisionReason, Batch.previewFileId/전달·확인 시각, Observation 및 JobProgress 건수, ResultSupplierTracking 행 결합 | D:1286; Y:24924~25152·25597·25693; S:1561 jobs, S:1501 targets.result JSON/observed_at, S:1013 mutable checkpoint, S:1450 progress sequence/digest | §3-H의 kind별 typed 입력 snapshot/attempt 귀속·송장 revision/양식 파일·target 소속, 관측 typed snapshot/단계·건수. 미리보기는 batch+revision+asset 연결. 이유/재개·긴급은 실제 사건/판정 snapshot에서. supplier cutoff 근거 없으면 unknown | 필요. 이유/시각 일부는 기존 파생 | checkpoint를 과거 task 입력으로 재사용 금지. 업로드 자산은 검증/tenant/차수 supplier 일치. Tracking[] 무대상 결과는 API 입력 확인 전 안전 결합 불가. I 표현·KG-02 유한 읽기 상한은 별도 관문 |
| G09-I · F-2·RUN-2 | Job.notAfter 조회 nullable/임대 nonNULL, confirmationUntil source, recoveryEpoch 문자열 정규 범위·서버 읽기 상한 | D:1287·595~601; Y:25152·JobLease/LeaseContext/JobProgress/JobResultSubmission/AILease/AIResult/RunnerCredential; S:1561·1472·1524·1967 | 현재 DB bigint>0·예약 nullable·attempt/permit nonNULL은 있음. API null/source/정규10진 1~9223372036854775807·BigInt codec 정정. 새 동일 열/테이블 불필요 | 원칙상 불필요(기존 보장 대조). 실제 해소는 API 승인·시험 뒤 | 표현/API 담당 풀스택. 1차 F-2에 앞서 필요(P:217); P:234의 후순위 나열대로 미룰 수 없음. deadline 없는 읽기의 유한 상한을 새 숫자로 만들지 않음 |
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
| products.mutation_revision | 이름/대표 이미지/기본 공급처·일정, 활성 옵션의 구성/상속 설정, 활성 mapping/판매경로의 쓰기 의미 변경 | Product·updateProductFulfillment. 판매 집계/시간 경과 stale까지 모두 쓰기 CAS에 넣을지는 API 확인. 현재 default 공급처 상속 변경은 영향 옵션 root도 증가 |
| sale_options.mutation_revision | 이름/구성 SKU/수량, 공급처·일정 override, 상속 공급처·일정의 실제 변경, mapping 적용 및 공급가 이력 추가 | SalesOption/준비 행. 공급가 값/비움 구현 자체는36. 스케줄 slot·SKU 공급처 변경도 영향 옵션 root 전파 |
| sales_listings.mutation_revision | 원문/판매 상태·가격 관측의 실제 값 변경, 활성 mapping 승인/대체/해제 | Listing/매핑 CAS. mapping_state 전이 version은 별도 유지 |
| order_items.mutation_revision | 원 주문 상태·수량/연결/기한, 필요한 orders 결제/주문시각·판매경로 변경, recipient 가림/수정, 현재 이행의 변경/교체·송장/예약·claim·활성 차수 배정 | OrderItem/PortalLine. active run ID를 바꿔도 revision을 초기화하지 않음. 발송 snapshot과 현재 잠금/권한은 별도로 검사 |
| purchase_orders.mutation_revision | 차수 설정/상태, 포함·제외·assignment/freeze, 해당 줄 item/이행의 회신/잠금/송장 변화, 유효 전달 사실. **미리보기 생성/자산 연결은 증분하지 않음** | Batch/PortalBatch/BatchLine 공통 batch CAS의 재조회 비용을 R42가 1단계에 수용했다. 포함↔제외 때 다른 테이블의 같은 숫자로 revision이 되돌아오는 문제를 피한다. 줄 단위 CAS는 실사용 충돌 측정 뒤 별도 검토 |
| suppliers.mutation_revision | 이름/연락처/채널·전송 모드/확인분/양식/플랫폼 구성 변경 및 자동 전환 자격에 쓰는 확인 실적 | Supplier·expectedSupplierRevision. 플랫폼 설정은 supplier를 먼저 잠그고 변경. 단순 heartbeat를 공급처 설정 CAS에 포함할지는 별도 확인 |
| supplier_connections.mutation_revision / channel_connections.mutation_revision | 플랫폼/계정·방식 구성 또는 판매처 이름/operation/capability 구성·연결 상태/세대 변경 | SupplierPlatformConnection/Connection. 관측만의 변경을 강한 GET ETag로 표현하는 문제는 아래 미정 사항 |
| schedule_settings.mutation_revision | 전역 설정과 그 기본 시각 child의 실제 변경 | ScheduleSettings. 상품별 일정 수정 때문에 무관한 전역 판을 증가시키지 않는 제안 |

DB trigger/제한 함수가 선언된 자식 변경을 같은 transaction에서 root까지 전파하며, root revision 직접 덮어쓰기·감소/재초기화를 제한한다. 같은 transaction에서 여러 자식이 바뀌면 여러 번 증가해도 된다. API는 연속번호/요청 횟수로 해석하지 않는다. 일반 컬럼의 단순 `updated_at` 갱신은 의미 변경으로 세지 않는다. 메타 순환 증분을 피하도록 명시한 변경 열과 전파 DAG를 migration에 고정한다. 조회 SUM/MAX/hash를 expectedRevision으로 바꾸지 않는다.

BE는 receipt 재생 여부를 먼저 확인하고 인증/가림은 매번 재검사한다. 신규 쓰기는 영향 root를 정해 안정된 종류/UUID 순으로 잠그고 예상 revision을 확인한 뒤 업무 쓰기·사건·outbox를 commit한다. 배열은 행별 부분 성공, 같은 옵션 내부 구성/공급처/시각은 원자적이다. DB에 직접 들어오는 잘못된 writer도 제약·revision propagation을 피하지 못하게 하고, 경합 deadlock은 전체 transaction rollback/retry로 다룬다. 구 소비자가 새 mutation_revision을 모르는 상태에서 stale expectedRevision 쓰기를 허용하지 않는다.

**R42 판정/남은 API 관문:** Y 공통 Revision은 숫자와 강한 ETag를 같은 것으로 설명한다. Product의 기간별 revenue/todo·서명 URL·stale, PortalBatch의 grant·만료/권한에 따라 응답 표현이 달라진다. 이때 설정 CAS 숫자 하나를 전체 표현의 강한 ETag라고 주장할 수 없다. R42는 mutation_revision을 쓰기 전제 집합 CAS로, 동적 GET의 HTTP ETag를 별도 약한 ETag 또는 생략으로 정했다. 정확 문구/전송 표현은 풀스택 API draft.4가 소유하며 해당 판과 R43 답 전에는 구현하지 않는다. DB bigint 전체를 JSON 숫자에 손실 없이 담을 수 있다고 가정하지 않고, numeric revision의 범위/codec·상한 도달 처리를 API와 DB에서 맞춰야 한다. 이 쟁점은 G09-I recoveryEpoch의 정규10진 문자열 계약과 구분해 R43에서 확인한다. 다른 revision-bearing DTO(Claim/Intake/Import/Runner/Job/HumanCheck/AITask/PortalReturn/RowResult)는 각 모듈 첫 구현 전에 쓰기 집합과 현재 state version 적합성을 추가 대조하며 자동 제외하지 않는다.

### 3-B. 전역 일정 원본과 계정별 실행 snapshot

제안하는 최소 정규화 모델은 `schedule_settings`의 seller PK/FK, optional_collection_enabled/minutes(15 이상), auto_order_ack, browser_start/end/ends_next_day/timezone, mutation_revision 및 `schedule_default_slots(seller_id,position,local_time)`다. 기본 시각은 1~24개·중복 없음·분 단위·KST이고 start≠end/익일 flag 일치를 DB CHECK로 보장한다. 부모/자식 tenant와 동일 seller 설정을 FK로 묶고 빈 시각 배열은 transaction 종료 제약으로 거부한다. 최초 숫자/시각은 승인 입력 없이 migration default로 만들지 않는다.

기존 execution_windows는 scope별 **적용 판/실제 창 snapshot**을 유지한다. 설정 변경으로 진행 browser_budget_windows의 시작/끝/사용량을 덮지 않는다(D:141~142·235). 새 설정 판은 다음 창에 적용되며 각 scope의 적용 판을 추적한다. 기존 상품 일정과 이 전역 기본값은 같은 행이 아니다. 다음 Job은 실제 등록 jobs.scheduled_at/available_at과 계정 scope에서 조회하며 전역 설정 값을 성공/예정 기록처럼 꾸미지 않는다.

**검토 필요:** defaultTimes가 신규 상품 일정 생성 template인지 기존 상품의 live default인지, optional collection이 모든 기존/신규 토스 연결에 같은 값인지, autoOrderAck가 전역 authoritative 값인지 계정별 default인지 API/BE 답이 필요하다. 추천은 현 API의 단일 설정 자원에 맞춰 적용 범위를 명시하는 것이다. 계정별 다른 값이 이미 있거나 텍스트 설정을 해석 못 하면 이관 시각/임의 다수결·0/기본값으로 채우지 않고 사전 조사에서 멈춘다. 기존 상품별 override를 일괄 재작성하지 않는다.

### 3-C. 연락처·플랫폼 설정·관측을 구분

제안하는 `supplier_contacts`는 `(seller_id,supplier_id)` PK·suppliers 복합 FK인 1:1 연락처다. 이름·휴대폰·선택 email은 역할 분리된 암호문이며 전달/본인확인에 필요한 검증된 phone 참조를 제공한다. **R42 조건상 암호문 키는 F-4a의 worker 전용 로컬 비밀 경계에서만 읽고 web에는 키를 주지 않는다.** 실제 연락처를 일반 event/receipt/outbox/log에 복제하지 않는다. DB 저장/권한·유출 부재의 시험과 실제 web/worker 암호화 통합의 증거를 구분한다. 기존 `suppliers.contact_ref text NOT NULL`은 구 reader 호환만 유지하며 값의 실제 뜻을 조사하기 전 UUID/암호문으로 강제 변환하지 않는다. 임의 외부 주소록/공유 연락처 모델은 만들지 않는다.

`suppliers.confirmation_due_minutes integer NULL CHECK (>0)`와 플랫폼의 명시적 method를 제안한다. 확인분 NULL은 아직 지정 근거 없음이고 +2시간 등 제안값으로 채우지 않는다. confirmation_due_rule 텍스트의 변환 가능한 값/불명 값과 API nullable externalAccountId ↔ 현재 S:2559 NOT NULL 차이를 조사하고 승인한다. 현 supplier_connections는 seller+supplier당 단일 행 UNIQUE가 없으므로(S:4536~4544) API의 단일 플랫폼 설정 조회와 맞는 현재 연결 선택/중복 방지 규칙도 확인해야 한다. **R42 조건대로 UNIQUE 또는 부분 UNIQUE 선택을 1차 PR에서 확정하며 writer 개방 뒤로 미루지 않는다.** 브라우저·수동 외 신규 API 능력을 추가하지 않는다. 외부 URL은 허용 registry에서 만들며 비밀번호·cookie 저장 열은 없다.

`runner_scope_login_reports`는 `(seller_id,runner_device_id,device_key_generation,scope_id)`의 최신 보고만 갖는다. runner/scope의 tenant FK, 현재 키·회수 상태와 동일 scope의 connection XOR를 검사한다. state는 기존 3종·checked_at nullable·received_at DB 시각이다. 원 기기 보고와 현재 기기 보고를 섞지 않는다. 서버 token의 인증된 기기·수신 시각으로 귀속하고 클라이언트 checkedAt로 권한/유효기간을 늘리지 않는다. 세션 점검 명령의 현재 scope와 대응하며 토스 연결의 loginState는 브라우저 보고에서 만들지 않고 해당없음으로 투영한다.

**검토 필요:** 미보고/옛 기기/오래된 checkedAt의 조회 표현과 수신 역전 처리 근거가 현재 DTO에 충분하지 않다. 마지막 heartbeat에 실린 낡은 보고가 더 최신 점검을 덮어쓰지 않도록 report sequence/서버 명령 완료 귀속 중 어느 것을 소비할지 합의한다. 새 freshness TTL은 만들지 않는다. Connection.failureCode는 최신 해당 연결 state_event.reason_code, 플랫폼 skipReason은 해당 tracking Job의 실제 reason code를 registry 문구로 투영하면 되며 별도 자유문구 테이블은 제안하지 않는다.

### 3-H. 실행 고정 입력·관측·파일 관계

이번 실행 입력과 이동 가능한 collection_checkpoints를 분리한다. `job_input_snapshots`는 `(seller_id,job_id,input_revision)` UNIQUE·kind/input schema 판/생성근거를 가진 불변 입력이다. kind별 최소 실제 컬럼/관계는 아래와 같다. 핵심 FK/집계 대상은 JSON 봉투로 저장하지 않는다. **R42 승인대로 enqueue 때 의미 범위·대상을 고정하고 attempt는 그 입력을 참조한다.** 이후 checkpoint/상품 현재값으로 입력을 재작성하지 않는다. retry/page cursor와 빈 필터의 구체 의미는 R43 답을 기다린다.

| Task kind | 불변 입력의 typed 원본 제안 | 검증/재시도 경계 |
| --- | --- | --- |
| order.collect | query_start/query_end CHECK start<end, status_filter child 집합 | 실제 window/statuses 전체 보존. 빈 statuses는 API가 허용하므로 의미를 임의 ‘전체’/‘없음’으로 정하지 않음. cursor 진행은 동일 고정 window 안의 실행 상태이고 다음 Job 성공 checkpoint와 구분 |
| claim.read | 같은 query window와 선택 order_item child(빈 집합 허용) | 같은 seller·connection/source 소속 item만. 전체 확인/선택 item 구분과 빈 집합 의미는 API 확인 |
| product.list | full_scan NOT NULL boolean | 현재 목록 상태에서 fullScan을 나중에 역추론하지 않음 |
| order.ack | 선택 job_target/order_item·그때의 mutation_revision | targets가 해당 job/input에 속하고 source/connection 일치. 최신 취소/claim 검사는 쓰기 직전 별도 |
| shipment.write / shipment.update | job_target의 item/fulfillment/shipment_id+revision·검증된 carrier/number의 불변 shipment 참조 | 현재 current_shipment_id를 결과 수용 때 입력으로 재구성하지 않음. shipment snapshot에 있는 번호를 별도 전체 payload로 복제하지 않음 |
| supplier.upload | batch_id+template_file_id+template revision·발주 freeze 판 | 같은 supplier/tenant·검사 통과·미삭제 asset·해당 차수/입력 판 FK. 최신 공급처 template로 과거 실행 바꾸지 않음 |
| supplier.tracking | batch_id 및 대상 줄의 안정 식별/target 관계 | 현재 ResultSupplierTracking.items=Tracking[]에는 item/line 식별자가 없다(D:1286). 송장번호/배열 순서로 임의 결합하지 않는다. target 식별 포함 결과 또는 검증된 파일/row 결합 규약은 API/BE에 요구 |

job_attempts는 확정 input_revision의 같은 job FK를 참조하고 관측/결과는 그 attempt·target·입력판으로 고정한다. 선택 입력 집합이 반드시 맞는 kind의 relation에만 존재하도록 discriminator/check·복합 FK/지연 검사로 보장한다. targets를 수정해 이전 attempt의 의미를 바꾸지 못하도록 입력 target의 immutable 식별과 새 attempt 실행 상태를 구분한다. 신규 인수 시 유효 not_after/epoch가 기존 snapshot guard와 일치해야 한다. 결과 kind/대상/lease/attempt/세대·epoch·유효기간 검사는 현재 발급 계보와 함께 BE가 처리한다.

`job_target_observations`는 seller·job/attempt/target 복합 FK, 단계(preflight/result/reconcile; 서버가 호출 경로로 정함), 관측 시각/DB 수신 시각, external_state, nullable carrier/번호 쌍, result(applied/not_applied/unknown), 검증된 evidence FK다. 재생 key/digest로 같은 수용 건을 중복 적용하지 않으며 **외부 결과 미확인**을 미반영으로 바꾸지 않는다. 기존 job_targets.result JSON은 새 writer의 만능 결과 원본으로 키우지 않는다. 구조 전환은 구 reader와 호환 기간을 계약한다.

JobProgress는 기존 attempt+progress_sequence UNIQUE·digest·event를 유지하고 stage/completed_items/total_items를 typed 저장한다. 기존 DTO의 각 count>=0을 보장한다. completed<=total처럼 아직 없는 정책을 DB CHECK로 추가하지 않는다. 입력 건수는 업무 완료 증거/외부 성공이 아니다.

`batch_preview_assets(seller_id,batch_id,batch_revision,asset_id,created_at)`의 batch_revision은 **미리보기 생성에 사용한 불변 입력판**이다. 현재 purchase_orders.mutation_revision과 파생 자산의 식별/생성 근거를 구분한다. R42대로 생성 요청·파일 생성·자산 연결/완료만으로 mutation_revision을 증가시키지 않는다. 이 관계를 §3-A의 증분 DAG에서 제외해 ‘판 n으로 생성→연결 때문에 n+1→완료 직후 stale’ 순환을 막는다. input의 현재판을 참조하는 가변 FK 때문에 과거 생성근거가 무효화되지 않도록 batch 소속 FK와 불변 생성근거의 보장을 구분한다.

같은 batch 입력판의 조회 대상 하나를 UNIQUE로 정하는 안과 재생성 결과 선택은 API/BE 의미 검토를 계속 받는다. 파생 asset ID/생성 근거를 쓰기 CAS 숫자와 합성하지 않는다. asset 목적=batch_export·사용가능·tenant 일치와 실제 파일 소속을 검사한다. 생성 기준 batch_revision이 현재 mutation_revision보다 낮으면 stale이며 현재판 미리보기로 응답하지 않는다. generation 실패 때 옛 판의 파일을 현재판이라고 채우지 않는다. T277-26의 intake/주문 파일 membership·기한을 대체하지 않고 그 기한을 소비한다. supplier.upload는 enqueue 입력 snapshot에 고정한 양식 파일 판을 쓰며 미리보기 파일의 완료/교체를 양식 판 변경으로 해석하지 않는다. 양식/미리보기는 H에서 연결을 만들되 표시명/검사 오류는 E가 필요하다.

아래는 문서상 상태 추적으로 확인할 승인 조건이며 **실제 DB 시험 결과가 아니다**. 후속 V2 H가 동일 조건을 실행해야 한다.

| 상황 | 입력판과 파생 결과 | 요구되는 판정 |
| --- | --- | --- |
| 생성 중 업무 입력 불변 | batch n → 입력 n의 asset A 연결 → batch n 유지 | A 연결 자체로 stale이 되지 않음 |
| 생성 중 포함/제외 등 업무 입력 변경 | batch n으로 생성 시작 → batch n+1 → 입력 n의 A 완료 | 생성근거 n 보존·stale. 완료가 현재판을 n으로 되돌리거나 자동 n+2로 올리지 않음 |
| 동일 입력의 재생성 | batch n → 입력 n의 A/B 생성 | 파생 결과 식별/선택만 처리. batch n 유지. 정확 재생/현재 결과 선택 규칙은 R43/후속 검토를 소비 |

Job.decisionReason은 선택한 실제 state_event.reason_code와 판정판/등록된 문구에서, resumeScheduledAt은 해당 이월 이유가 있는 jobs.available_at에서 투영한다(A:410~414). urgentAt은 해당 결정 시 실제 order/claim/batch 기한과 BR-014 기준을 참조/고정한다. supplierCutoffAt의 현 기획/설정에 확인 가능한 원본은 없으므로 새 마감 정책을 만들지 않으며 unknown/null 유지 여부를 검토받는다. Batch.deliveredAt/deliveryEvidence는 현재 유효 시도의 confirmation_kind·confirmed_at을 함께 선택하고, confirmedAt은 유효한 행별 확인이 차수 전체를 충족한 시각을 기록/투영하는 안이다. 단순 MAX/최신 callback을 전체 확인으로 추측하지 않는다. 어떤 fact가 전체 확인을 구성하는지 기존 BEH-PO/부분 회신과 API의 단일 시각 의미를 함께 고정해야 한다.

## 4. 후속 D·E·F·G·I·J·K·L 모델 경계

1차 승인은 아래 후속 구현 승인/제외가 아니다. 각 항목 첫 소비자 전에 별도 DB 계약·migration 또는 개발 총괄의 명시적 제외 판정이 필요하다.

- **D:** claim의 현재 외부 snapshot에 reason/nullable refund boolean·raw state·amount를 추가하고 source 시각/관측시각을 구분한다. 회수 tracking은 claim/item 소속의 별도 typed 관계, supplier fact는 note/stop_result/inspection과 사진 child를 갖는다. 같은 reply/claim·파일 검사/tenant 및 이상 검수의 사진 필수 조건을 실제 DB가 검사해야 한다. free text의 PII 처리·occurredAt 부재 표시·늦은 외부 snapshot/회신 판 선택은 API/BE 답이 필요하다. 외부 시각이 없을 때 이를 아는 표시 없이 observed_at을 발생시각이라고 꾸미지 않는다.
- **E:** 자산의 정제 표시명과 bounded code/path 오류 저장만 추가한다. message는 입력값을 포함하지 않는 registry판의 문구다. 사용가능 조건의 형식·크기·해시와 기존 참조 guard는 유지한다. 자산 삭제 뒤 거절 metadata의 조회 가능 범위도 기존 보존 주체에 연결하며 신규 독립 TTL은 정하지 않는다.
- **F:** imports·import_rows의 정체성/row revision·수용 receipt/result FK와 kind별 staging을 구분한다. orders/products/tracking의 원문 후보는 검증 전 값이라 nullable typed 후보+입력 원문/존재 여부가 필요하다. 정상 FK는 해석된 유효 참조에만 두고 잘못된 ID·빈/음수 수량·빈 송장을 지우지 않는다. recipient/PII 원문은 암호화한다. PATCH 누락=유지/null=명시 비움을 저장·검증하고, 이미 적용한 행은 원래 결과 FK/receipt로 재생한다. 집계 COUNT는 한 조회 snapshot으로 계산해 별도 카운터 불일치를 만들지 않는다. 파일 hash는 수정판 CAS/도메인 효과 key를 대신하지 않는다. 포털 수정은 해당 grant 차수/행과 현재 잠금을 검사한다.
- **G:** intake ordered_at·행 sale amount/source 후보·정상 매핑 참조·등록 당시 고정을 추가한다. 헤더 recipient는 현재 행에서 조립하는 것이 기본이며 임의 첫행/별도 PII 사본을 만들지 않는다. 여러 다른 수취인과 salesChannel의 ‘표시 문자열/선택 source ID’ 의미, saleAmount의 행 합계 및 할인 반영 방식·duplicateDisposition 허용값/검토 대상 snapshot을 승인 기획과 API에서 고정해야 한다. 후보 관계는 같은 seller intake FK와 canonical pair 중복 방지, 확인 감사는 receipt/배우·시각과 연결한다. 등록 주문 연결/PII 정리 소속은26/27/35 경계와 재대조한다.
- **I:** 현재 DB bigint·임대/notAfter·permit source를 재사용하고 API와 codec/nullable 문구·KG-02 상한을 검토받는다. 같은 epoch 열을 새로 만들 필요가 없다는 판단은 ‘API 수정 완료/실제 인수 실행 통과’가 아니다.
- **J:** 사건/시도별 operation·method·검증시각의 유일한 근거가 없는 경우만 작은 typed context를 추가한다. actorType은 state_events.actor_type에서 투영한다. ManualAction은 H 입력 snapshot/현재 권한·가림/안전 URL·파일과 현재 이유/기한으로 계산한다. 가린 복사값의 화면 응답을 보관 테이블로 복제하지 않는다. 과거 사건의 누락 metadata를 현재 actor ID 모양/현재 Job 설정으로 backfill하지 않는다.
- **K:** 최신 기기 로컬 보고 scalar와 프로그램별 상태를 따로 저장하고, server task counts는 기존 모델에서 조립한다. 로컬 사용량의 날짜/보고시각·역전 방지 정보가 현 heartbeat에 없으므로 자정 너머 지연 보고를 새날 usedToday로 확정하지 않는다. 미보고/만료/회수 기기 표현과 lastProcessedAt이 모든 유효 제출/성공만 중 무엇인지 API와 정한다. 서버 AI 설정/원격 예약·새 TTL은 추가하지 않는다.
- **L:** runner challenge는 OIDC나 등록 code와 별도 typed 인증 객체다. 기기·key_generation·recovery_epoch 및 issued/expires/consumed는 발급 때 고정하고 DB fresh 시각 CAS로 단일 소비한다. 원 nonce를 서명 검증/같은 challenge 응답 재생에 어떻게 재구성하는지, 발급 credential 응답 유실 때 기존 결과 재현/새 challenge 중 무엇인지 KG-02 계약이 선행한다. 짧다는 이유로 미완료 receipt 삭제나 토큰 평문 보관을 추가하지 않는다.

## 5. 첫 구현 순서·PR 경계·동시 파일 통제

P:87의 ‘한 번에 DB migration PR 하나’와 P:213~241의 순서를 소비한다. 단, P:217에 F-2 전이라고 적힌 I를 P:234의 ‘이후’ 나열만 보고 늦추지 않는다. R40이 후속34/36/35의 순서를 추가했다.

| 경계 | 포함/첫 소비자 | 선행/계약 인계 |
| --- | --- | --- |
| 0: T277-26 | draft.6의 승인 보관·파기 파일/primitive | 이 워커는 PR/미병합 작업 내용을 가져오지 않는다. schema/DB.md/migration 번호 점유 없음. 실제 병합 head·로그를 조정자가 주면 origin/main을 재고정하고 새 증분과 교차 검토 |
| 1: T277-17 1차 DB PR | **A·B·C·H** root CAS/전역 설정/공급처·관측/Job 입력·관측·자산 관계 + 각 제약·인계 | R42 조건 충족 + R43/API draft.4 지정 판 +26 실제 병합. 모듈 순서는 H→F-2, A/B/C→CONN/COL/MAP/PO. 하나의 후속 migration PR이 기본이며 R42는 A 답이 늦을 때 F-2용 H만 먼저 내는 세부 PR 분리를 허용. R40 직렬 순서는 유지 |
| 별도 직렬 작업 | **T277-34 → T277-36 → T277-35** | 지정 API draft.4/기획판·R39를 각 새 작업이 소비. 이번 워커 미구현. 전체 파기 실증27 전 재가입 차단 유지 |
| T277-17 후속 2 | I(API 표현), J(COL-2 활동), E(PO-2 파일) | I는 F-2 구현 전에 API 수정. J는 COL-2 활동 칸 전, E는 PO-2 전. 1차 PR이 M1 모든 화면을 무조건 개방하는 것은 아님 |
| 후속 3 | D(CLM-1)·F(POR-2) | M2 첫 모듈 전, typed snapshot/회신·import/행 재생 각각 검토 가능한 DB PR로 직렬화 |
| 후속 4 | L(RUN-1)·K(RUN-4) | F-2 뒤 실행기 병렬 트랙 착수 전 KG-02/auth 저장과 로컬 보고. 기존 task/claim 저장은 재작성 없음 |
| 후속 5 | G(INT-1) | M5 접수 전. T277-35 선택 원본·26 시계/27 행 대응을 재대조하며 미승인 파기 문제를 자체 확정하지 않음 |

후속 묶음 순서는 실제 소비자 착수에 맞춰 조정하되 **D·E·F·G·I·J·K·L은 전부 미해소**로 유지한다. 각 DB PR의 계약/검증 head가 소비자 첫 구현 PR보다 먼저 제공돼야 한다. 현재 전체를 한 번에 구현할 수 없는 이유는 R40 직렬 순서·26의 공유 파일 소유/실행 중 상태 및 아래 의미 미정 때문이다.

## 6. 승인 뒤 migration·V2·DevOps 인계 계획

지금은 실행하지 않는다. 승인 답/입력판/조건을 문서에 기록하고 **T277-26 실제 병합 뒤** fetch한 main에서 DB.md 다음 draft와 후속 파일을 만든다. 번호는 그때 migration 목록/실제 history를 대조해 배정하며 기존 두 파일 checksum과26 파일 checksum을 보존한다. version 날짜를 미리 예약하지 않는다. `schema.sql`, `schema-security.json`, `src/database.ts`는 실제 적용 catalog로 생성/검사한다.

Expand/이전 데이터 방침: 신규 typed 관계·revision은 추가 방식으로 구현한다. 기존 텍스트 contact/rule·다른 계정별 설정·고정되지 않은 과거 Job 입력을 최신 값으로 추정 backfill하지 않는다. 전환 전 조사로 NULL/중복/소속/사용자/미완료 Job 건수를 확인하고 해석 불명은 차단 보고한다. 기존 P3 업무 writer 미구현이라는 사실은 운영 DB 데이터가 무조건 없다는 보장이 아니다. 새 writer를 켜기 전에 구 reader의 NOT NULL/old version 가정·새 자식 relation/권한을 확인하고 consumer 변경은 풀스택이 소유한다.

V2(공개 DB 계약/스키마 변경)는 PostgreSQL17 격리 Unix socket·합성 fixture에서 다음을 실제 실행한다. 운영/공유 DB는 대상이 아니다.

| 검증 | 합격 근거/증거 계획 |
| --- | --- |
| clean install | 빈 DB에 initial→보안→26→1차 후속을 적용, engine/tool version·모든 적용 version·파일 SHA 기록 |
| 이전 revision upgrade |26까지인 별도 DB에 대표 기존 supplier/일정/Job/관계 데이터를 넣어 후속 적용. 기존 ID/금액/상태·시각/PII·권한·과거 history가 유지되는지 비교. 의미 불명 기존 값은 조용히 변환하지 않는 실패 경로도 실행 |
| schema/history/drift·재실행 | dump/ACL/기본 ACL/생성 타입·파일 checksum·history/status 대조. 동일 migrate 재실행 때 추가 history/업무 변경0. 임시 열/권한 drift의 실제 탐지·원복. 기존 도구를 재사용하고 변경 영향에 맞게만 확장 |
| A | 부모/자식 각각 정상 증분·상태 version/event 분리, 포함/제외·active run 교체에도 옛 CAS 무효, rollback 때 revision도 rollback. 두 session 동일 root 경쟁의 성공/실패와 receipt 재생 무증분. tenant 교차/직접 revision 감소·임의 overwrite 거부 |
| B/C | 선택 주기<15/동일 창/익일 flag·빈/중복 default slot 거부, 기존 진행 창/예산 보존. 타 supplier/scope/device 세대·회수·교차 tenant 보고 거부. 설정/연락처 CAS 원자성, NULL·불명 값의 승인 없는 변환 거부. supplier별 현재 연결 UNIQUE/부분 UNIQUE 보장. R42의 연락처 event/receipt/outbox/log 평문 유출 부재를 확인하고 DB 수준 결과와 실제 web/worker 암호화 통합 미실행을 구분 |
| H | 잘못된 kind 입력·다른 Job/attempt/target/supplier/batch/file/shipment revision 참조 거부. 정상8종/재시도 입력 고정, snapshot 수정 거부, mutable checkpoint 이동 뒤 과거 입력 불변. progress 같은 sequence/digest 재생·다른 digest/옛 세대 거부, counts 경계·관측 unknown 보존. enqueue 고정·미리보기 생성/연결의 batch 무증분·동시 입력 변경 시 stale 판정을 실제 실행 |
| 변경 영향 | 기존52 제약/권한 그룹 중 영향 guard/ACL·파일/attempt/상태/event를 재실행하고 새 모듈 제약을 추가. 앱 없는 DB 검사로 BE/API/외부 쓰기·운영 통합을 통과시켰다고 하지 않음. 저장소 필수 CI는 작성 PR의 정확 head로 별도 확인 |

같은 사유 V2 재실행은 2회까지만 하며 초과 필요 시 조정자에게 묻는다. 명령/입력/엔진 버전/stdout/종료코드/미실행은 `docs/db/evidence/`에 보존한다. 새 모델에 필요한 시험만 추가하고 구현을 그대로 다시 쓰는 미러 테스트는 만들지 않는다.

DevOps 실행·중단·복구 인계: 승인한 exact PR head/checksum·26→1차 순서·migration 역할/기존 최소 ACL·lock/statement timeout을 먼저 확인한다. NULL/불명 backfill·FK/CHECK·history/drift 불일치·미완료 입력 미확정이면 writer/스케줄러를 열지 않는다. 적용 실패는 같은 dbmate transaction rollback 후 원인을 보고하고 무한 재시도하지 않는다. 성공 후 새 저장 계약을 소비하는 reader 검증→허용 writer 순서로 켠다. 이미 새 데이터가 생겼으면 down/drop으로 잃지 않고 writer 중지·이전 reader 호환 확인 뒤 승인한 후속 roll-forward를 기본으로 한다. DB restore/PITR·외부 효과 보상·실제 파기/백업+7일은 별도 승인/26·27·DevOps 경계이며 이 PR의 schema rollback으로 해결했다고 주장하지 않는다.

## 7. 제출한 사전 검토 안건과 결과 추적

아래 질문은 고정 초안70dd826에서 조정자에게 제출한 원래 안건이다. 개발 총괄 R42의 수정 조건부 답은 §1.1과 해당 모델 절에 기록했으며, 풀스택 R43/API·정책 의미 답은 아직 열려 있다. 문서 수정은 원 질문/승인 입력판을 소급 변경하지 않는다.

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

이번 단계는 고정 파일/실제 DDL/DTO 필드·사용 모듈을 읽은 **정적 설계 대조**다. 12개 묶음 누락/중복·출처 SHA·기존 migration checksum 보존/파일 경계를 확인하고 [설계 대조 로그](evidence/T277-17-design.log)에 명령·결과를 남긴다. DB.md·API/YAML·schema/migration·repository/query·업무 transaction·seed·앱·CI·인프라 변경은 없다. PG17 clean/upgrade/제약·경합·BE/API·운영/공유 적용은 **미실행**이며 승인 뒤 V2 계획과 구분한다. 아직 PR은 열지 않았으며 전체 작업 완료가 아니다.

- [x] 상품→판매 옵션→판매처 판매의 FK/소속과 상품별 내역을 유지한다(P1~P3).
- [x] 미연결·미상 금액·미보고 관측을 숨기거나 0/거짓 기본값으로 만들지 않는다(P6·P7).
- [x] 공급처 일괄 차수/포털 회신은 유지하고 revision·입력 보존이 행별/한 옵션 원자성을 지원한다(P4·P8).
- [x] 긴급/기한은 승인 BR-014 근거로 드러내며 새 마감 정책을 만들지 않는다(P5).
