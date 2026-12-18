# T277-79 writer 잠금 전환·성능 관문 인수

본 것: PR #86 독립 검수 입력 e01af5a816057d117fe64765f28a81913211b3d7 · 코드/API/보안/NFR 대조판 [main288d6a72](https://github.com/tom783/sellerOrder/commit/288d6a72c26f12711eb656fae9173e4d6443e566) · 관찰 2026-12-18.
판: 제안6 · 주인: 데이터베이스 설계 · 검증 V1 문서/호출 정적 대조. 실행 SQL·수정된 writer·실측 결과가 아니다. [변경안 §6](T277-79-mapping-approval-draft.md#6-트랜잭션경합재시도-제안)·[후속 카드](T277-79-mapping-handoff.md)를 소비한다.

## 공통 경계와 적용 범위

승인·해제·수집·주문 연결·자동 적용 writer 모두 **현재 권한/fence→접수 namespace 잠금/digest/원 결과 재생→최초 실행만 seller의 모든 source ID순→대기 뒤 별도 문장의 최신 집합→영향 root 전체 rank/UUID 선잠금→parent/child/비root의 고정 테이블/ID순→집합/판 재대조→업무/사건/receipt commit**을 준수한다. 수기/엑셀·공개 주문서·발주/취소·unknown-name 시작/주문 전이처럼 같은 집합/보호 상태에 영향을 주는 진입점도 포함한다. 자동 처리에도 최초 처리와 재생을 판별할 내구 접수/멱등 단위가 필요하며 operation/key의 외부 형식은 BE/API author가 정한다.

source 직렬화는 비키 FOR NO KEY UPDATE 우선 검토, root는 기존 FOR UPDATE다. 이미 root/FK 부모를 확보한 실행이 뒤늦게 source를 잡으면 안 된다. 아래의 기존 함수를 effect로 호출하기 전에 source와 root 합집합을 선잠금하고, 기존 내부 root 잠금은 이미 정렬·보유한 집합의 재확인으로 제한한다. 새 root가 필요하면 중간에 추가하지 않고 쓰기를 끝내 재접수/전제 재대조부터 시작한다. source 추가/키 변경/삭제·지연 FK의 commit 잠금·인가 fence의 부모 잠금도 호출표에서 구분한다. 외부 수집/네트워크/파일 작업 동안 이 DB 잠금을 보유하지 않는다.

## 실제 현재 경로와 정렬 전환 인수표

모든 파일/줄은 위 고정 main288d6a72 기준이다. 현재의 일반 함수·DB guard와 시험용 fixture를 제품 writer 구현과 혼동하지 않는다. 미래 writer의 미구현을 확인 완료된 순서로 꾸미지 않는다.

| 경로·실제 근거 | 현재 순서/공백 | 후속 공통 경계로 옮길 방법·인수 |
| --- | --- | --- |
| [owner-api.ts](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/server/src/owner-api.ts#L18), [Commands.execute](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/server/src/commands.ts#L38) | 인가 문맥→advisory namespace→digest/receipt 조회→최초 so_insert_command_receipt→effect. source/root 공통 선잠금은 없음 | 현재 인가 뒤 원 결과 재생은 유지. 최초 effect 전에 source→root 합집합을 확보. receipt INSERT의 seller FK(fk_186, 지연)·actor/인가 guard의 잠금 시점/모드를 전체 호출표에 포함하고 업무 FK 부모를 effect에서 먼저 잡지 않음 |
| [StateChanges.transition](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/server/src/state-changes.ts#L23)·listing_initial·전이 catalog | catalog 조회→동적 대상 UPDATE의 선행 행 잠금→상태/관계 guard·AFTER mutation 전파→event/outbox. source 선잠금 없음. 새 ORD35/36 및 unknown-name 시작 소비는 미구현 | listing 원문/상태·주문/이행·claim/batch 전이 호출자는 공통 접수/source/root wrapper에 먼저 참여. unknown-name 제한 생성과 ORD35/36/TRN-ORD-03의 열린 클레임/전송 보호 재대조를 같은 경계에 배치. 사건 기록만으로 부모/집합 잠금 완료라 하지 않음 |
| 앱 수집·주문 연결·자동 적용·수기/엑셀 확정·그룹 승인/해제 | 고정판 apps/worker/src·packages/server/src에서 mapping_rules/sales_listings/order_items 전용 reader/writer 구현을 찾지 못함. API에는 operation이 있으나 실행 순서 증거가 아님 | 새 writer 작성 전 전체 진입점/actor/처리 단위·예상 쓰기표/참조 FK·현재 구현 유무를 BE가 인수. 수집 결과 저장/직접·엑셀 확정/자동 child/주문 매칭이 각각 접수→source→root부터 시작하도록 같은 제한 경로에 결합. 순서를 이미 구현했다고 하지 않음 |
| schema.sql의 so_mutation_propagate·so_mutation_targets·so_relational_guard | 직접 listing/rule/order UPDATE는 대상 행을 먼저 잠그고 AFTER trigger가 영향 root를 rank/UUID로 잡음. so_relational_guard는 공개 선택 등 관계를 검사. 과거 문서의 so_domain_integrity는 이 판에 없는 함수명 | DB·BE가 원래/새 연결의 root 합집합을 쓰기 전에 한 번에 확보하고 공유 root 중복 증분을 제거. trigger가 뒤에서 source를 잡도록 덧붙이지 않음. 실제 guard 이름/호출을 인수하고 이전 증거 원문은 보존 |
| schema.sql의 so_form_selection_guard·so_public_line_guard·intake 부모 guard | order_form_lines/intake_lines DML→선택·현재 rule 재조회, intake_lines 관련 guard는 intakes FOR UPDATE도 획득. source 선행 경계 없음 | 공개 선택 생성/제출·확정과 수기/엑셀의 intake→order 연결을 effect 앞 공통 경계로 이동. product/option/listing/order/batch root 합집합 선점 뒤 intake/form/비root FK 부모를 고정 순서로 잠금. 과거 공개 선택 UUID/snapshot 보호·새 parent 효력 재검사 |
| schema.sql의 so_create_batch_template_snapshot(963행)·so_set_supplier_item_name(2915행)·so_write_option_cost(3863행) | 각 함수가 자체 root 집합을 FOR UPDATE로 선잠금. 공급가는 root 뒤 option 재조회/잠금. source 계층은 없음. 공급가/명칭 변경도 rule/listing/발주 선택의 영향 root와 충돌 가능 | 이 범위에 영향을 주는 호출은 source 확보 뒤 **외부 호출 전체의 root 합집합**을 선점하고 함수 진입. 각 함수의 subset 선잠금 후 source로 돌아가는 조합 금지. 발주/차수 생성·동결·취소/클레임 호출까지 FK/지연 제약/trigger 모드·실제 호출 trace로 인수 |
| [public-order-fixture.ts](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/db/scripts/public-order-fixture.ts#L6)·verify-public-order-concurrency.ts·verify-g09.ts·verify-supply-cost-concurrency.ts | 시험에서 listing/rule 직접 INSERT/retire, lockPublicRoots는 source 없이 product/option/listing root부터 시작. 제품 writer 아님 | 보존 backfill/양성 fixture를 새 공통 writer/제한 함수 소비로 전환. 직접 DML은 의도된 음성 시험에 한정, source 역진입·한 source/다른 source·공유 root·protected 주문 경합을 시험 체인에 연결 |
| schema-security.json·기존 role grant | sellerorder_app에 mapping_rules/sales_listings/order_items의 INSERT/SELECT/UPDATE(arw) 권한이 남음. RLS는 tenant만 분리하며 선잠금 순서를 대신하지 않음 | 해당 승인/적용/원문·상태/주문 연결 DML을 제한 함수 전용으로 회수·열 권한 분리하거나 동등한 DB guard로 우회 차단. 단순 세션 GUC 표시는 일반 앱이 위조할 수 있으므로 증거 아님. app/connector/worker/이관/cleanup 역할별 허용·거부/파기 graph와 생성 타입/fixture 소비 인수 |

현재 호출의 정적 목록은 위 범위에 고정했다. 후속 schema PR 착수 전에 BE/DB가 그때의 실제 main에 다시 검색해 새 writer/함수/직접 DML을 추가하고 파일·함수·행/actor·현재 잠금·전환 순서·FK/지연 제약·우회 방어·시험 ID가 빠진 행을 채워야 한다. **이 writer 목록·역진입 해소 계획·아래 성능 관문 정의를 인수하지 않으면 후속 schema PR 착수 금지**다. 미구현 제품 경로의 실제 trace와 전체 잠금 모드 검증은 구현 뒤 V2에서 채우며, 계획 승인과 실행 성공을 구분한다.

## seller 단위 직렬화 성능 관문 정의

새 임의 수치나 운영 처리량을 보장하지 않는다. 참조 원본은 고정판 [FUNCTIONAL NFR](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/docs/FUNCTIONAL.md#L302)의 수집+5분/긴급 예외1분 **제안**, [TECH_SPEC A14](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/docs/tech/TECH_SPEC.md#L548)의 p95≤5분 **제안**, [transaction.ts](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/server/src/transaction.ts#L8)의 현재 statement10초/idle5초 제한, [T277-35 잠금 인계](T277-35-public-selection-handoff.md)의 migration lock5초/statement60초다. DDL 예산은 앱 source 잠금의 허용 대기 SLA가 아니고 제안 NFR도 자동 확정값으로 승격하지 않는다.

| 관문 | 인수할 정의·완료 증거 |
| --- | --- |
| schema PR 착수 전 계획 | BE/DB가 대표 seller의 source 수·listing/주문 분포·최대 일괄 구성·수집 쓰기 빈도/트랜잭션 크기와 baseline을 고정. 기존 NFR/transaction 제한 내부의 source 대기/보유 예산·총 응답 지연·재시도/기아·기한 영향 판정 기준을 근거와 함께 정하고 개발 총괄이 인수. 미정 수치/대표 부하가 남으면 착수 보류. 이번 문서가 그 값을 정하거나 관문 통과를 뜻하지 않음 |
| 구현 뒤 V2 측정 | 같은 seller의 같은/다른 source 수집↔연결/해제/자동 적용, 역순 source 일괄·신규 listing/unknown-name·전송/취소·열린 클레임 재연결을 겹침. 다른 seller 병렬과 비교하고 pg_locks/pg_blocking_pids·source 대기/보유 시간·총/분위 응답 지연·deadlock/timeout/재시도·큐/수집 반영 지연·처리량을 기록. 대표 분포 parent→활성 child 탐색 index/실행계획·쓰기 비용도 확인 |
| 기능 개방 전 판정 | 같은 구현 head의 공식 db:verify/db:verify:migrations/retention 체인과 CI에서 정합성·보호/원자성·잠금 순서·승인된 성능 예산을 함께 확인. 예산 초과/기아/기한 위반·역진입이면 개방 중단, scope/lock 설계를 DB·BE·총괄에 반환. 임계값/운영 인프라를 임의로 늘려 통과 처리하지 않음 |

실제 PG17 race·성능·운영 데이터/DDL 실행은 후속 구현의 책임이다. 이 목록은 정적 관찰과 전환 계획이며 새 공통 경계가 현재 모든 writer에 배포됐다는 증거가 아니다.
