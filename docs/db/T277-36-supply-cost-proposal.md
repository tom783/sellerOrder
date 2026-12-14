본 것: /Users/hellground/orca/workspaces/sellerOrder/T277-36-supply-cost@tom783/T277-36-supply-cost:06089f3(clean) · 커밋 2026-12-14 08:18 · 빌드 지정 안 함 · 관찰 2026-12-14 08:25 KST

# T277-36 공급가 저장·결제 시점 조회 — 등급 2 사전 검토안

작성·소유: 데이터베이스 설계. 최초 검토판은 `90a37de`/SHA `df7b6c6`이며 이 판의 §3~6은 [R67](evidence/T277-36-r67-approved.md)에서 조건부 승인됐다. 이 문서는 승인 조건을 반영한 구현 인수 기준이며 최종 실행 판정은 [검증 기록](T277-36-supply-cost-verification.md)에서 구분한다.
첫 줄은 `bash ~/.agents/skills/work-protocol/scripts/provenance.sh "$PWD"`의 관찰 결과를 그대로 고정했다.
최초 사전 검토 단계에서는 이 문서와 [읽기 전용 조사 증거](evidence/T277-36-review-inputs.json)만 작성했다. 승인 후에는 아래 DB 소유 범위만 구현한다. 최초 검토 바이트는 git `90a37de`에 보존한다.

## 1. 검토 대상과 고정 입력

| 구분 | 실제 입력·관찰 |
| --- | --- |
| 지정 DB/main | `06089f3f15c24c6141c4a9de1c85f7f1525fdf39`, migration 7개. 조사 시 GitHub main과 작업 HEAD도 이 판이다. 이후 main이 움직여도 입력을 자동 교체하지 않는다. |
| 기획 | [PR19 병합 b4ed7ae](https://github.com/tom783/sellerOrder/commit/b4ed7ae0a58c6b3aa95292a8df0574c9f0e010ab)의 BR-018·TRN-PRD-11/12. 현재 SERVICE_SPEC의 BR-018, planning 원장의 TRN-PRD-11 효과와 대조한다. 기획 파일은 수정하지 않는다. |
| 승인 API | [PR30 병합 8047184의 API §11](https://github.com/tom783/sellerOrder/blob/8047184a819f2baaac3ace655fd5f374167e7457/docs/contracts/API.md#L804)·[x-supply-cost-contract](https://github.com/tom783/sellerOrder/blob/8047184a819f2baaac3ace655fd5f374167e7457/docs/contracts/openapi.yaml#L597). 두 파일은 지정 DB 입력까지 diff 0이다. |
| R38/R39·과거 DB | [R39 저장 검토 §3](T277-17-r39-review.md#3-gap-12-공급가-비움-구간), DB.md의 draft.6·DB-INVARIANT-08·GAP-12. API draft.4는 당시 비교 이력이며 구현 기준은 승인 draft.6이다. |
| PR37 후속 원문 | [issuecomment-7682434275](https://github.com/tom783/sellerOrder/pull/37#issuecomment-7682434275)을 `gh api`로 직접 읽었다. 원문·작성/수정 시각은 조사 증거에 보존한다. |
| G11 인수 | 지정 판의 [인계 문서](T277-34-auth-handoff.md)·[운영 runbook](T277-34-auth-runbook.md). 과거 V2 기록을 이번 작업의 실행으로 재분류하지 않는다. |

사전 검토 필요 근거는 `db-schema`의 모델 변경 경계, `memory/db-playbook.md` §3의
“등급 2(의미·타입 변경, 삭제, 관계·보존 기간 변경): 개발 총괄에게 사전 검토”와 작업 카드의 첫 단계다.
조정자에게 질문을 모아 전달하고, 조정자가 개발 총괄의 원장 검토 결과를 돌려줄 때까지 의존 구현을 시작하지 않는다.

## 2. 기존 저장·소비자 조사

| 근거 | 현재 사실·영향 |
| --- | --- |
| initial SQL `option_cost_versions` | `amount_krw bigint NOT NULL CHECK(amount_krw>=0)`. 금액은 0을 허용하지만 NULL 비움판은 저장할 수 없다. `recorded_at NOT NULL`, `initial_backfill=(effective_from IS NULL)`이다. |
| 최초·유효경계 UNIQUE | `cost_one_initial(seller_id,sale_option_id) WHERE initial_backfill`·`UNIQUE(seller_id,sale_option_id,effective_from)`·PK/소속 UNIQUE를 유지해야 한다. 현재 제약만으로 첫 행의 자격·증가 순서·서버 시각은 보장되지 않는다. |
| 이력 불변 | `option_cost_versions_immutable`이 UPDATE/DELETE를 거부한다. 기존 판을 지우거나 끝 시각을 갱신하는 이관은 쓰지 않는다. |
| FK | `fk_048/049/050/304`는 seller·옵션·승인 user/대표 소속, `order_items.fk_076/278`은 seller·옵션·공급가판을 묶는다. 모두 RESTRICT/deferred 조건과 기존 참조를 보존한다. FK만으로 결제 시점 판의 적합성을 보장하지 않는다. |
| G09 전파 | `z_mutation_propagate`의 공급가 INSERT가 옵션→상품/연결 판매 root를 증가시킨다. `so_mutation_rank`: 상품50→옵션60→판매70. 추가 수동 증분으로 옵션 판을 두 번 올리면 안 된다. |
| 생성 타입 | `packages/db/src/database.ts`의 `OptionCostVersionsTable.amount_krw`는 현재 string 비NULL, timestamptz는 기본 Date codec이다. 새 nullable/state와 시각 정밀도 소비가 필요하다. catalog 생성 원칙을 유지한다. |
| DB 직접 시험 | `verify-constraints.ts`는 현재 NULL을 23502로 거부하고 최초 0원·최초판 중복·불변을 시험한다. 승인 뒤 nullable 자체 거부에서 state/금액 조합 거부로 시험 의미를 교체한다. 기존 7개 SQL은 바꾸지 않는다. |
| DB schema/checksum 소비 | `scripts/schema-snapshot.ts`가 정렬된 `{file,sha256}[]`를 생성·대조한다. 저장소의 실행 코드에서 `migrationChecksums` 직접 소비는 이 파일뿐이다. 기존 upgrade 스크립트의 고정 이전 파일 목록은 회귀 기준이며 최신 총 migration 수와 구분해야 한다. |
| HTTP/조회 소비 | `packages/server/src`에는 공급가 저장/결제 시점 조회 구현이 없다. `test/supply-cost.contract.test.ts`는 API 선언·예시 시험이다. 해당 시험 성공을 실제 DB/라우트 성공으로 보지 않는다. |
| 접수 결과 소비 | `commands.ts`의 정제 참조는 현재 httpStatus/resourceId/jobIds/errors뿐이다. `owner-api.ts`의 일반 지문은 아직 if-match를 읽는다. 원 revision·무기록 결과 보존 및 X-Expected-Revision 소비는 MAP-3/공급가 BE 인수 사항이며 이 DB 작업에서 수정하지 않는다. |
| 인증 소비 | `auth.ts`는 `so_assert_auth_access`를 사용하지 않는다. 필수판/fence·ambiguous·첫 종료 및 owner 요청 principal은 T277-37/AUTH-1에 남기며 이 작업의 시험용 우회로 바꾸지 않는다. |

승인 뒤 DB.md는 §3.2 공급가 표, §4 DB-INVARIANT-08, §5.11 TRN-PRD-11/12,
§7 Q04 및 공급가 조회, §11.3 GAP-12의 현재 해소 범위와 새 §14를 바꾼다.
§11.2/11.2.2의 과거 DTO 비교와 §12/13의 역사 입력은 보존하고 현재 절을 연결한다.
§13.2/13.6에는 PR37의 역할·배포 신원 예외·checksum 인수를 명확히 한다.

## 3. 공급가 저장 제안

추가할 migration 후보는 **8번째 `20261214090000_supply_cost_intervals.sql`** 하나다.
R67에서 이 번호로 구현을 승인했다. 기존 7개 파일은 그대로 보존한다.

### 3.1 값·비움·무기록과 기존 판 보존

`option_cost_versions`에 `value_state`(NOT NULL, value/cleared)를 추가하고 기존 행은 value로 해석한다.
PG17의 상수 DEFAULT 확장을 사용하여 기존 행별 UPDATE·시각 재기록·revision 전파를 피한다.
`cost_contract_revision`은 기존 행에서 NULL(기존 계약), 신규 행은 guard가 `SUPPLY-COST-1`로 고정한다.
이 구분으로 기존 계약이 허용한 recorded_at/effective_from 차이를 보존하고 새 판에만 시각 동등성을 강제한다.
일반 writer는 legacy NULL을 지정해 새 guard를 회피할 수 없다. amount_krw의 NOT NULL만 해제하고 다음 CHECK 조합으로 저장 의미를 강화한다.

| 상태 | 필수 조건 | 시각/소급 |
| --- | --- | --- |
| 미입력 | 행 0개, 가짜 비움판 없음 | API amount/recordedAt/effectiveFrom 모두 NULL |
| value | amount IS NOT NULL AND amount>=0; 새 입력은 API 안전 정수 범위 | 최초만 initial_backfill=true/effective_from=NULL. 신규 후속판은 recorded_at=effective_from. 기존 판의 두 시각은 보존 |
| cleared | amount IS NULL AND initial_backfill=false AND effective_from IS NOT NULL | recorded_at=effective_from; 과거 실제 숫자판이 있는 옵션에만 추가 |

CHECK에서 NULL/UNKNOWN 통과를 막도록 각 분기의 IS NULL/IS NOT NULL을 명시한다.
기존 PK·FK·소속 UNIQUE·최초판 부분 UNIQUE·이력 UPDATE/DELETE 거부는 그대로 둔다.
과거 값/ID/recorded_at/effective_from/approved_by/주문 pin을 재작성하지 않는다.

이관 사전점검은 옵션별 최초판 존재·1회성, 기록/효력 시각의 유한성·효력 순서의 모호성,
기존 범위/참조를 조사한다. 기존 후속판 recorded_at와 effective_from이 다른 사실 자체는 오류로 만들지 않는다.
기존 DDL이 허용했으나 새 의미와 충돌하는 행이 있으면 내용을 보존한 채 **55000으로 migration 전체 중단**한다.
실제 운영 데이터가 정상이라는 가정이나 일괄 보정/최초판 합성으로 진행하지 않는다.
기존 bigint 금액을 안전 정수로 자르거나 문자열을 Number로 바꾸지 않는다. API 범위 밖 기존 값은 소비 전환 차단 근거로 보고한다.

### 3.2 제한 쓰기·CAS·시각·직접 쓰기

제안 진입점은 `so_write_option_cost(p_option uuid,p_expected bigint,p_amount bigint)`다.
seller는 trusted transaction-local 문맥에서 얻고 승인 대표는 그 seller의 owner_user_id에서 얻는다. **R67 조건: G11 so_auth_lock_user를 호출하거나 사용자 문맥을 owner로 주입하지 않는다.** 사용자 요청의 user 문맥·인증은 T277-37 소유다.
반환은 원 접수 결과를 저장할 수 있는 `cost_version_id(nullable), mutation_revision, changed, amount/state, recorded/effective`다.
HTTP·CSRF·receipt 재생·세션 검증을 이 저장 함수로 대신하지 않는다.

1. BE는 승인 API 순서로 현재 인증/대상 권한→기존 receipt를 확인한다. 동일 지문 재생이면 이 함수를 다시 호출하지 않는다.
2. 신규 효과는 G11 사용자 잠금/receipt 뒤 G09의 전체 영향 root를 순위·UUID 순으로 선잠금한다.
   함수가 옵션을 먼저 잡고 나중에 상품을 잡는 순서는 금지한다. 영향 집합을 재확인하고 달라졌으면 40001로 transaction 전체를 재시도하며 높은 순위 잠금 뒤 낮은 순위를 추가하지 않는다.
3. 옵션 `sale_options.mutation_revision`을 잠금 후 expected와 비교한다. NULL/범위 오류·불일치는 명명된 CAS 오류로 반환한다.
   BE는 누락428/형식400을 선검사하고 유효 판 불일치만412로 투영한다. 이력 수/ID·state version/ETag와 혼용하지 않는다.
4. CAS를 먼저 통과한 후 미입력→NULL, cleared→NULL이면 기존 판/시각/root를 그대로 반환한다.
   오래된 판의 clear는 무변경으로 숨기지 않는다. 새 키의 정상 무변경 receipt는 BE가 별도로 남긴다.
5. 실제 숫자 최초판 자격은 옵션 전체 이력으로 검사한다. 최초 비움판은 허용하지 않으며, 재입력은 반드시 후속판이다.
6. **모든 잠금 뒤 `clock_timestamp()`**를 얻는다. 최초도 recorded_at을 서버에서 고정한다.
   후속 T는 이전 recorded_at과 모든 기존 effective_from보다 커야 한다. 동률/역행이면 과거 경계를 덮거나 임의 +1µs를 만들지 않고 명명된 40001 `공급가 서버 시각 경계 재시도`로 효과 없이 중단한다.
   BE는 CAS 불일치와 이 저장 재시도를 구분해 bounded retry하고, 지속 역행은 개방을 중지해 운영 판단으로 넘긴다. HTTP 새 오류 정책을 만들지 않는다.
7. 새 판 INSERT 한 번이 기존 G09 전파를 실행하므로 옵션 +1 및 의존 root를 같은 transaction으로 확정한다.
   실패/시각 충돌/음수/잘못된 상태/오버플로는 판·이력·사건의 부분 효과를 남기지 않는다.

app의 이력 직접 INSERT는 회수하고 제한 함수만 허용한다. SECURITY DEFINER는 고정 search_path·명시 public 참조·PUBLIC EXECUTE 회수·최소 app EXECUTE를 쓴다.
owner의 배포 능력은 신뢰 경계 예외지만 잘못된 새 행은 guard로 검사한다. 최초 자격/증가 시각/서버 시각은 일반 writer가 임의로 직접 지정할 수 없게 한다.
기존 `so_event_guard`는 새 공급가판 없는 사건을 거부한다. 무변경에는 TRN-PRD-11 사건을 만들지 않고, 실제 변경의 사건/receipt 원자화는 BE가 기존 계약에 맞게 수행한다.

**R67 확정:** 새 키·같은 숫자는 실질 변경이 없어 새 판 0·시각/revision 유지·TRN-PRD-11 사건 없음이다.
0원도 같으며 cleared→과거와 같은 숫자는 실제 변경이다. 새 키의 정상 무변경 receipt/Idempotency-Replayed:false는 BE가 남긴다.
개발 총괄이 API 실질 변경 원칙으로 판정하고 API author에게 표 한 행 보강을 요청했다. 그 문서 PR은 DB 구현 선행이 아니다.

### 3.3 결제 시점 조회·최초 소급·pin

DB 조회 계약/진입점 후보 `so_option_cost_at(p_option uuid,p_paid_at timestamptz)`는 seller RLS 범위의
`initial_backfill OR effective_from<=paid_at` 후보에서 **effective_from DESC NULLS LAST** 한 행을 선택한다.
최초판만 음의 무한대 fallback이며 이후 판은 `[T,다음 T)`다. 최신 numeric 행만 찾거나 cleared를 필터로 제거하지 않는다.
결제 시각 NULL은 미상이며 현재 시각/주문일로 대체하지 않는다. 현재 공급가와 결제 시점 공급가 조회를 구분한다.

기존 `(seller,option,effective_from)` UNIQUE index의 조회 계획을 비교하고 실제 필요가 있을 때만 같은 범위의 보조 index를 추가한다.
결제 비교는 PG의 µs 정밀도로 수행한다. DTO 시각은 UTC Z 문자열로 원 정밀도를 유지하고 기본 pg→JS Date의 ms 절삭 후 재직렬화로 경계를 합치지 않도록 소비자에게 인계한다.

첫 실제 값이 나중에 생겨도 기존 cost_version_id=NULL 주문은 결제 시점 resolver를 통해 최초판을 적용한다.
이후 늦게 수집된 과거 결제도 같은 규칙이다. 기존 non-NULL pin은 유지하며 현재 최신값으로 일괄 교체하지 않는다.
전환 전 기존 pin이 seller/option뿐 아니라 결제 구간과도 일치하는지 대조하고, 불일치면 개방을 중단하여 별도 판단을 받는다.
새 조회의 정답은 결제 구간이며 pin은 그 결과를 가리키는 참조다. 신규 pin/결제 변경의 정합성은 소비자 transaction 검증에 포함한다.

비움판과 행 없음은 missingCostSaleCount에 포함하고 0원은 제외한다.
차액·비용은 유효 numeric 공급가가 있는 **같은 판매 부분집합**만 집계한다.
전체 salesAmount에서 일부 비용만 빼 전체 차액처럼 보이지 않게 하며 취소/반품/replacement 제외를 유지한다.
실제 repository·HTTP·웹 구현은 MAP-3 인수 범위다.

## 4. 호환 전환·중단·rollback 경계

| 단계 | reader/writer 조합·필수 조건 | 실패 시 복귀 가능 범위 |
| --- | --- | --- |
| A 지정7개 유지 | 구 reader/구 writer. 신규 clear 없음. checksum·pin·이력 사전점검 및 대상/역할 확인 | 기존 실행 그대로. 실제 대상 조회/DDL은 이 워커가 하지 않는다. |
| B 전환 준비 | BE가 nullable/state·결제 resolver·µs·원 접수 결과/판 저장을 인수한 새 reader/writer 번들을 준비. 공급가 writer는 drain | 아직 공급가 새 효과가 없으므로 기존7개 기준 유지 가능. |
| C 8번째 적용 | 짧은 변경 창에 공급가 writer 차단. lock_timeout 5초/statement_timeout 60초, ACCESS EXCLUSIVE 획득·CHECK scan을 예상하고 테이블 규모/lock을 승인 실행자가 확인 | migration transaction 실패는 DDL/history 원복. 성공 뒤 SQL down은55000·roll-forward만. 무검증 무중단 이관이라고 하지 않는다. |
| D reader 전환 | 모든 홈/상품/옵션/판매/주문·통계/지연 수집 reader가 새 의미 인수. 실제 조회·pin 대조·배포 SHA/checksum 확인 | 새 행/비움 없는 동안에도 구 writer는 INSERT 권한 회수 때문에 그대로 열 수 없다. 구 reader의 숫자 전용 재개는 clear0 및 해당 의미 검증 때만 가능. |
| E 새 writer 개방 | 새 제한 함수/CAS·시각 재시도·receipt·원 결과 재생 검증 후 개방. 구 writer/worker 잔존0 | 비움 또는 새 효과가 생기면 구 reader로 회귀 금지. 기록 삭제/0원화 없이 새 writer 정지→새 reader 유지→승인 후속 migration으로 교정. |

구 writer의 직접 INSERT를 허용하는 dual-write 기간을 만들지 않는다. 번호/DDL만 되돌리는 것은 데이터/업무 복구가 아니다.
운영 backup/PITR·restore는 오너 승인 후 DevOps 소유이며 이 작업에서 실행/성공을 주장하지 않는다.
새 비움판이 있으면 소비자 rollback으로 사라진 것으로 처리할 수 없다. feature 개방 승인과 DB PR 병합을 구별한다.

원 접수 재생에는 최소한 **당시 옵션 revision + 당시 공급가판 ID(미입력은 NULL)**가 필요하다.
기존 command_receipts의 정제 참조를 소비자가 확장·검증해 보존하고, 최신 SalesOption 조회로 대체하지 않아야 한다.
이 제안은 별도 범용 snapshot 표/응답 PII 저장을 추가하지 않는다. 현재 BE 참조 스키마의 공백은 조정자가 소비자 작업에 연결한다.

## 5. PR37 후속 5건 인수안

| 후속 | DB 범위의 구체 처리·확인 |
| --- | --- |
| 부정시험 ① inbox generation CAS | `G11-INBOX-GENERATION-CAS`: 현재 generation=2인 같은 user/app/connection ID·합성 검증 revision·근거/시각은 모두 정상이고 observed_generation만 1인 ambiguous inbox를 격리 transaction 안에 구성한다. observed_generation=0과 NULL connection의 기존 CHECK를 건드리지 않는다. FK가 deferred인 동안 먼저 assigned 문장의 BEFORE guard가 23514 + `so_auth_inbox_guard` + `같은 user/연결/generation 검증 근거 필요`로 거부하는지 확인한다. 이 부정 자료는 commit하지 않는다. generation 비교만 제거한 변이에서는 assigned 문장 자체의 기대 거부가 없어 시험이 실패해야 하며, 이후 FK 오류를 검출 성공으로 바꾸지 않는다. 현재 generation과 일치하는 대조군은 정상 commit한다. |
| 부정시험 ② 다른 user 잠금 | `G11-LOCK-OTHER-USER`: 실제 NOINHERIT auth 로그인에서 SET LOCAL ROLE auth, app.user_id=A인 채 B의 신규 inbox INSERT로 BEFORE guard를 통과시켜 `so_auth_lock_user`의42501/`다른 user 문맥`을 확인. 세션 RLS로 먼저 보이지 않는 기존 다른-user 세션 시험과 구분. 같은 user는 정상 경로. |
| 부정시험 ③ 첫 종료 참조/현재 연결 | `G11-CLOSURE-USER-IMMUTABLE`: 유효 첫 종료와 회수 완료까지 정상 저장한 뒤 두 독립 savepoint에서 first_effective_closure_request_id=NULL, current_kakao_connection_id=NULL/다른 연결을 각각 시도. auth 또는 owner의 허용 DML로 `so_auth_user_snapshot`의23514/`첫 종료 효력 변경 금지`에 도달하고 원 참조/T/due/연결 보존 확인. 단순 권한/FK 거부로 통과시키지 않는다. |
| LOGIN/역할 | G11 runbook·첫 migration runbook에 운영 LOGIN **NOINHERIT**, NOSUPERUSER/NOBYPASSRLS·owner 비구성원, 매 transaction의 **SET LOCAL ROLE** auth/app/해당 최소 역할을 필수로 쓴다. current_setting('role') 검사 때문에 membership만으로 실행하면 안 된다. pool 재사용은 COMMIT/ROLLBACK 후 transaction-local 문맥 소멸을 검증한다. 로그인/운영 자격은 만들지 않는다. |
| head 함수 하나 경계 | “활성화 함수 하나만”은 **auth/app의 비신뢰 호출 경계**다. owner는 배포 신원으로 DDL·직접 변경 능력이 있는 예외이며 이를 보안 불변으로 숨기지 않는다. 운영 owner 요청 principal은 T277-37/AUTH-1에 유지한다. |
| checksum 형식 | schema-security.json의 정렬된 `migrationChecksums: [{file,sha256},…]`를 그대로 인수해8번째 행을 추가. basename/중복 없음/64자리 lowercase SHA-256/정렬/실제 SQL 바이트를 검증하고 배열→Map 변환은 검증 뒤 수행. 기존 checker는 이 배열을 이미 생성·대조한다. 향후 운영 checker도 배열을 순회하여 같은 의미로 소비하며 옛 filename→digest 객체로 가정하지 않도록 문서화. 새 운영 번들은 만들지 않는다. |

세 부정시험은 세 가지 명명된 범주이며 세 번째에 NULL 복귀·연결 변경을 각각 포함한다.
각 표적 조건만 제거한 변이를 **격리 PG**에서 주입해 그 이름 시험이 실패하는지 확인한다.
오류 SQLSTATE뿐 아니라 함수명/메시지·대조군·원상 metadata 복원을 확인하며 기존12변이9검출 결과를 소급 변경하지 않는다.

## 6. 승인 후 파일·검증 계획

변경할 DB 소유 파일은 DB.md, 위8번째 SQL, catalog 생성 schema.sql/schema-security.json/src/database.ts,
packages/db/package.json의 DB 검사 연결, 기존 verify-constraints·upgrade 검사 중 최신 이력 수/새 제약 의미에 영향을 받는 부분,
새 `verify-supply-cost.ts`·`verify-supply-cost-concurrency.ts`·`verify-supply-cost-upgrade.ts`, G11 security 시험,
기존 인수/runbook과 `docs/db/T277-36-supply-cost-verification.md`/evidence다.
기존7개 SQL·API/OpenAPI·BE/auth/repository/transaction/fixture/seed·워크플로·인프라·운영 번들·wiki/log.md는 편집하지 않는다.

### 6.1 실제 대상·격리·명령

조사한 대상 도구는 PostgreSQL/pg_dump **17.12**, Node26.15.0/pnpm12.29.0이다.
기본 PATH는 Node24.13.0이고 기본 pnpm 전환은 실행 오류였다. 기존 로컬 버전 고정 도구를 별도 PATH로 사용하되
공용 도구/원본 체크아웃을 변경하지 않는다. 이 워크트리는 아직 node_modules가 없어 승인 후 lockfile 고정 설치가 필요하다.
이번 단계에서 도구 `--version`·정적 비교만 실행했고 **initdb/DB 연결/DDL/새 시험/V2는 미실행**이다.

승인 뒤 새 `mkdtemp` 작업 전용 `/tmp/sellerorder-t27736-*`에 initdb를 실행한다.
`--auth-local=trust --auth-host=reject`, listen_addresses='', 전용 Unix socket, 합성 데이터만 사용한다.
실제 current_database·server_version_num=170012·inet_server_addr IS NULL·listen_addresses를 쿼리하고
`DB_VERIFY_ISOLATED=1`·sellerorder_verify[a-z_]* 이름·선언 URL/실제 DB 일치를 검사한다.
두 non-superuser LOGIN NOINHERIT 세션/제어 세션의 서로 다른 backend PID와 pg_blocking_pids/Lock 대기를 남긴다.
남의 클러스터·TCP/공유 DB·운영 자격은 사용하지 않는다. 끝에 본인 클러스터만 종료한다.

재현 명령은 승인 후 구현 파일을 같은 commit으로 고정하고 실행 기록에 실제 argv·stdout/stderr·exit·시간·버전을 남긴다.

```sh
pnpm install --frozen-lockfile
pnpm --filter @sellerorder/db db:prepare:isolated
pnpm --filter @sellerorder/db db:migrate
pnpm --filter @sellerorder/db exec node scripts/verify-supply-cost.ts
pnpm --filter @sellerorder/db exec node scripts/verify-supply-cost-concurrency.ts
pnpm --filter @sellerorder/db exec node scripts/verify-supply-cost-upgrade.ts
pnpm --filter @sellerorder/db exec node scripts/verify-g11-security.ts
pnpm --filter @sellerorder/db db:schema:check
pnpm --filter @sellerorder/db db:types:check
```

위 신규 스크립트는 **승인 후 작성할 계획**이다. 명령 목록 자체를 실행 증거로 쓰지 않는다.
DATABASE_URL/DB_VERIFY_DATABASE_URL은 본인 전용 Unix socket의 합성 주소로만 주입하고 운영 DSN은 기록하지 않는다.

### 6.2 재현 가능한 확인 표

| ID | 자료·실행 | 합격 기준 | 현재 |
| --- | --- | --- | --- |
| SC01 | 빈 DB에 1→8, 별도 DB에 지정 7개→8, 같은 migrate 재실행 | history 8개·schema/ACL/types 같음, 7개 원본 checksum 같음 | 계획 |
| SC02 | 7개 DB에 최초/후속 숫자·0원·기존 recorded_at≠effective_from·주문 FK pin·미입력 과거 주문을 commit 후 8번째만 적용 | 과거 모든 열/ID/참조/최초 소급 보존, legacy marker NULL·새 판 marker 고정, 유일성·불변/tenant FK 유지 | 계획 |
| SC03 | 이력 0행→NULL 두 번, 숫자→NULL 두 번, NULL→0원 | 최초/반복 clear의 행·판·시각 변화 0; 실제 clear/0원 재입력만 각각 새 행 1개·옵션 +1 | 계획 |
| SC04 | 최초 9000 T0→9500 T1→비움 Tc→0원 Tr, 별도 최초 0원 | 결제<T0/정각 T0=9000; T1 직전=9000/정각=9500; Tc 직전=9500/정각~Tr 직전=모름; Tr 정각/이후=0. µs 직전/동률/직후 포함 | 계획 |
| SC05 | 이력0일 때의 과거 주문, 첫 숫자 뒤 늦게 수집된 과거 결제, 기존 non-NULL pin | 첫 값1회 소급·clear 구간/과거 값 보존·pin 일괄 최신 교체0 | 계획 |
| SC06 | 동일 expected의 두 app 세션: 최초/후속·clear/재입력, 순서 반전·rollback | 실제 Lock 대기 후 한 승자·다른 CAS 충돌, 최초판 1개·겹친 경계 0·최종 판 +1. 최초 승자 rollback 시 경쟁자가 정상 최초판 생성 | 계획 |
| SC07 | 옵션 잠금 전 transaction 시작, 다른 세션이 새 판 commit한 뒤 해제 | T가 transaction 시작시각이 아닌 잠금 후 DB 시각, 이전 경계보다 증가 | 계획 |
| SC08 | app EXECUTE가 없는 내부 경계 비교 helper에 동률/역행 단독 자료를 넣고 실제 서버 시각 경합도 실행 | 동률/역행은 명명된 40001·부분 효과 0, +1µs 합성/과거 경계 덮기 0, 재조회/새 시각 재시도 정상. app 진입점에 시각 주입 인수를 만들지 않음 | 계획 |
| SC09 | fresh/오래된 expected의 반복 clear·동일 키 재생 참조 | CAS 우선, 오래된 판 거부·유효 clear 무변경; 원 revision/무기록·비움 참조로 재생 가능, 최신값으로 바꾸지 않음. HTTP 실제 재생은 BE 후속 | 계획 |
| SC10 | state/금액 불일치·음수·최초clear·두 최초판·역행/과거 시각·다른 seller/option/actor·직접 INSERT/UPDATE/DELETE | 해당 CHECK/guard/UNIQUE/FK/권한명과 SQLSTATE, 대조군 정상 | 계획 |
| SC11 | pin·NULL·clear·0원 혼합 집계, 취소/반품/replacement | 같은 판매 부분집합의 비용/차액·missing count,0원은 missing 아님 | 계획 |
| SC12 | 새/구 reader 자료·잔존 구 writer·writer 차단·down 시도 | 새 reader 전환 전 개방 0, 구 writer 직접 쓰기 거부, down 55000·자료/history 보존 | 계획 |
| G1101~03 | §5의 세 명명 시험 + 각 표적만 제거한 변이 | 원 guard 거부·해당 변이 검출·함수/ACL/search_path 복원, 무관한 RLS/FK 실패는 합격 아님 | 계획 |
| SEC01 | 실제 NOINHERIT LOGIN→SET LOCAL ROLE, 권한/소속·pool transaction 종료 | auth/app의 owner 비구성원·PUBLIC 접근 없음, 문맥 잔존 0·head 경계 예외 명시 | 계획 |
| SUM01 | schema-security 배열·7개 git blob 대조·임시 drift 입력 | 중복/누락/형식/바이트 변조 거부, 기존 7쌍 보존·8번째만 추가 | 정적 7쌍 대조 실행, DB/checker 시험 계획 |

작업 중은 V1로 영향 시험만 실행한다. 최종은 **V2(저장 제약 변경) 1회**로 기존 DB 제약·G09/G11·upgrade·보관/경합,
schema/types·workspace lint/typecheck/unit·계약·BE integration·build 및 저장소 필수 게이트를 묶어 기록한다.
같은 사유 V2 재실행은 2회 한도를 지키며 한도에 도달하면 임의 재실행하지 않는다.
기존 BE AUTH-1 실패/미구현이 드러나면 원 실패·실행/skip 수를 보존해 조정자에게 보고하고 DB 밖을 고치거나 기대값을 낮추지 않는다.

## 7. 7개 원본 checksum

아래는 지정 main의 git blob·현재 파일·schema-security 배열이 일치한 SHA-256이다.
8번째 파일이 추가돼도 이7개 쌍을 그대로 소비하며 파일명→digest 객체로 재직렬화하지 않는다.

| 파일 | sha256 |
| --- | --- |
| 20261213133000_initial.sql | 1971f9a059e68392db95e6d8d2af8392d0db01ff81314a30f275940b531d8939 |
| 20261213140000_snapshot_context_and_function_defaults.sql | 4dd9b292a94368c797d89aa0801cff426b50e88504b6b77fa6af2dc42eb938da |
| 20261213143000_order_retention.sql | c070122fd40c005b856214e7e4c8f09fa8a885b323800f92c9212aaffe93543a |
| 20261214021000_g09_core.sql | 5a5fc3d443f7a0babaef1aa579d02fbd6c6b807440980d5e8aa8b88734f64187 |
| 20261214043600_unmatched_cancel.sql | dbab15553033d14f1c861422b3276a1302e6de824596e32e527e9b0098110bc7 |
| 20261214060000_unmatched_cancel_evidence.sql | 3e0979d7957d847245f09a70a6a2ff96bb2afc95ff5c1f98c8c13e2d92ac4f28 |
| 20261214063000_auth_lifecycle.sql | 32e3e81e61bddd7bf67b86b4b43e378d1f895b1710942b2dd1cb6033179ad76f |

## 8. 현재 판정과 승인 후 인계

사전 검토 두 질문은 R67에서 답변 완료됐다. 조정자 중단 알림 뒤 원장과 승인 입력 SHA를 직접 대조하고 유효한 승인이 있으므로 구현을 재개했다. 무응답을 승인으로 간주하지 않았다.
실행판·V1/V2·동일 head CI·미실행 범위는 [검증 기록](T277-36-supply-cost-verification.md)을 따른다. C 단계 timeout은 runbook 제안값이며 운영 실행은 DevOps가 오너 승인 뒤 수행한다.

승인 후 이 워커가 같은 브랜치에서 구현·V1·최종 V2·커밋/push·초안 PR·동일 head 필수 CI/검토 추적까지 담당한다.
PR을 열 때 `~/.orca/work/work project wiki-flush sellerOrder --into <본인 워크트리>`로 대기 줄을 같은 PR에 넣는다.
수기 wiki/log.md 편집·원본 체크아웃 변경·다른 봇/새 워커·PR 병합·배포·운영 실행·작업/항목 done은 하지 않는다.
T277-27/29·전체 파기 SQLSTATE 55000·실제 전체 파기 전 재가입 차단, BE AUTH-1/T277-37 및 공급가/MAP-3 소비자 전환을 명시한 채 조정자에게 인계한다.

핵심 가치 점검: 판매옵션은 상품 소속으로 유지하고, 금액 미상/비움은0원으로 바꾸지 않는다(P2·P6).
차액은 같은 판매 부분집합과 제외 건수를 설명하며 이익/마진으로 바꾸지 않는다(BR-018).
이 작업은 화면/정책을 추가하지 않으므로 나머지 화면 점검은 해당 소비자 인수에 남긴다.
