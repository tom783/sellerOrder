# T277-79 writer 잠금 정본·성능 관문 인수

본 것: PR #86 검수89e5ba9e6e1c37e0d17fd7536ed565a210dda161 · T277-17 R130(기준 main754655d40b889f00b8a067f1d9b3436e44041ae4) · 기획 #90 병합main20e70fdba420c5b8edbd7857becee149d55f9278 · 관찰2026-12-18.
판: 제안7 · 주인: 데이터베이스 설계 · V1 정적 대조. [변경안 §6](T277-79-mapping-approval-draft.md#6-트랜잭션경합재시도-제안)·[후속 카드](T277-79-mapping-handoff.md)·[정본 증거](evidence/T277-79-lock-canonical-inputs.json)를 소비한다. 실제 writer/잠금 구현이나 PG17 lock/race·성능 실측이 아니다.

## 선택안과 단일 도메인 잠금 순서

**정본을 따르는 안을 선택했다.** DB.md의 기존 root rank/UUID·전체 선잠금 규약과 R130을 변경하지 않는다. source가 모든 경로에서 FK KEY SHARE보다 약하다는 대안 증명은 선택하지 않았다. R114/R116과 제안6까지의 source→root는 역사 원문이며 현재 계약에서는 철회됐다.

권한/fence·접수 namespace 멱등 잠금/digest·원 결과 재생의 논리 경계는 보존한다. 그 뒤 최초 업무 실행의 단일 도메인 순서는 **seller 범위 잠금(필요 시 root 단계 첫 잠금)→영향 root 전체(rank/UUID, 기존 order_items 포함)→Intake→line/source→아직 잡지 않은 종속 행**이다. seller 직렬화가 필요한 모든 관련 writer는 같은 방식으로 root 단계 첫 잠금을 공유해야 한다. 구현 수단/모드는 BE/DB 인수·실제 PG17 검증 대상이며 현재 참여 완료로 쓰지 않는다.

```mermaid
flowchart LR
  S["root 단계 첫 잠금: 필요 시 seller 범위"] --> R["영향 root 전체: rank/UUID·기존 order_items 포함"]
  R --> I["Intake: 정본 순서"]
  I --> L["line/source: 정본 순서"]
  L --> D["아직 안 잡은 종속 행"]
```

seller 범위 대기 뒤 별도 문장으로 최신 집합을 열거하고 전체 root를 선점한다. Intake 뒤 처음 기존 order_items를 잡거나 line/source·종속 행을 잡은 뒤 미선점 root를 추가하는 경로는 금지한다. 재대조에서 새 root면 정본 재열거/재시도로 돌아간다. seller의 모든 sales_sources가 필요해도 line/source 단계에서 잡고 root 앞 source FOR UPDATE/NO KEY UPDATE 제안은 철회한다. 비어 있는 단계는 건너뛰며 이미 잠근 같은 행의 재잠금은 새로운 단계가 아니다. 신규 order_items/input/source/종속 행 INSERT는 R130의 미공개 신규 행 구분을 따르고 기존 공개 행을 신규로 간주하지 않는다. 외부 수집/네트워크/파일 작업 동안 도메인 잠금을 유지하지 않는다.

R130은 기존 purge('order_item')의 order_items(root80) 선행과 공유 so_refresh_order_retention/recipient guard를 유지한다. 반대편 신규 owner·등록·폐기·자동/AI 등 entry가 기존 item을 만지면 그 UUID를 Intake 앞 root 입력에 넣어야 한다. 이 워커는 purge/helper를 바꾸거나 T277-17의 xid/기타 구현을 하지 않는다.

## 현재 호출/물리 부모 잠금과 정본 전환 인수표

main288d6a72의 코드 관찰은 아래 파일/함수로 고정했고 commands/state-changes/owner-api/transaction/schema는 main20e70fdb와 바이트 동일함을 대조했다. 현재 동작과 필요한 seller scope-first-root 참여, 미해소 경로를 구분한다. 모든 경로가 이미 정본에 참여한다거나 deadlock-free라고 하지 않는다.

| 경로·실제 근거 | 현재 잠금/참여 관찰 | seller scope-first-root 필요·정본 전환 인수 |
| --- | --- | --- |
| [owner-api.ts](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/packages/server/src/owner-api.ts#L18)·[Commands.execute](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/packages/server/src/commands.ts#L38) | 인가→namespace advisory→digest/receipt 조회·최초 so_insert_command_receipt→effect. seller 범위 직렬화/전체 domain root 경계는 없음. 재생은 업무 쓰기 없음 | 재생은 현재 인가 뒤 원 결과 복원, 최초 관련 업무는 같은 seller 범위 잠금을 root 단계 첫 잠금으로 두는 공통 entry로 인수. 접수 논리 단계가 root/Intake/line-source를 뒤집는 허가가 아님 |
| receipt INSERT/actor guard/FK | so_insert_command_receipt가 effect 전에 INSERT. fk_186의 부모는 sellers, DEFERRABLE INITIALLY DEFERRED. BEFORE so_command_actor_guard는 sellers/portal_grants/runner_devices/order_forms를 actor별 일반 SELECT하며 명시 FOR 절 없음. 공개 receipt guard·지연 완결도 있음 | FK/SET CONSTRAINTS·guard·commit의 실제 부모 행/모드/시점을 포함한 호출표는 미완. 논리 receipt와 물리 부모 잠금을 분리하고 업무 root 선행과 충돌하는 실제 배치면 제한 entry의 정렬을 인수할 때까지 개방 금지. FK 강도가 약하다는 대안 안전성 증명으로 대체하지 않음 |
| [StateChanges.transition](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/packages/server/src/state-changes.ts#L23)·원문/상태·이름 재확인 | catalog→대상 UPDATE 행 잠금→guard/AFTER root 전파→event/outbox. seller 범위 잠금/전체 root 선점은 없음. ORD35/36·unknown-name 시작 소비도 미구현 | 표시줄 승인·재확인/이름 추가·해제와 수집·주문/이행·claim/batch 전이는 관련 그룹 직렬화가 필요함. 현재 미참여. 전체 root 입력에 기존 item UUID를 포함하고 Intake→line/source→종속 행 뒤 업무 쓰기. 제한 entry/권한 전환 전 개방 금지 |
| 수집·주문 연결·자동 적용·수기/엑셀 확정·그룹 writer | 고정 apps/worker/src·packages/server/src에서 mapping_rules/sales_listings/order_items 전용 구현 부재. API operation은 실행 순서 증거가 아님 | 모두 관련 seller 그룹 직렬화 필요. 새 구현의 처리 단위/actor/멱등·root 입력·Intake·line/source·종속 행을 같은 entry 경계로 인수. 신규 listing/unknown-name과 주문 연결도 빠뜨리지 않음. 현재 구현/참여 완료 아님 |
| 직접 DML·so_mutation_propagate/targets·so_relational_guard | listing/rule/order 대상 행 UPDATE 뒤 AFTER trigger가 root를 rank/UUID로 잠금. sellerorder_app의 mapping_rules/sales_listings/order_items arw 권한 잔존 | 앞선 source/종속 행→뒤늦은 root나 Intake→기존 item 최초 잠금을 허용하지 않음. 관련 seller 범위 잠금/전체 root 선점이 필요한 제한 진입점으로 이동하고 직접 DML 권한 회수/열 분리 또는 동등 DB 가드. 일반 GUC 표시는 위조 가능하므로 참여 증거 아님 |
| 공개 선택·제출·수기/엑셀 Intake 확정 | so_form_selection_guard/so_public_line_guard의 현재 rule 재조회, intake_lines 관련 guard의 Intake FOR UPDATE 존재. seller scope-first-root는 없음 | 공개/수기/엑셀의 관련 그룹·주문 연결은 같은 seller 직렬화 필요. 기존 order_items 포함 전체 root→Intake→line/source→나머지 form/recipient/종속 행으로 배치. 공개 고정 선택판/보호 snapshot 보존. source를 root 앞에 끼워 넣지 않음 |
| 발주/차수·취소·공급가/명칭 함수 | so_create_batch_template_snapshot·so_set_supplier_item_name·so_write_option_cost는 현재 자체 root subset 선잠금. 공급가는 root 뒤 option 재잠금. 공통 seller 범위 참여는 없음 | 관련 연결/주문·보호 판에 영향을 주는 entry는 같은 seller scope-first-root 필요. 호출 전체 root 합집합을 미리 확보하고 필요한 Intake/line-source 뒤 미선점 종속 행으로 진행. subset 뒤 새 root 추가·뒤늦은 seller scope 취득 금지. 실제 호출/FK/지연 제약/보호 경합 인수 미완 |
| R130의 purge/refresh/recipient·교차 신규 entry | 기존 item은 root80에서 먼저 잠금, 같은 item 재잠금은 새 단계 아님. 공유 helper 자체는 R130이 유지. 새 seller 범위 수단의 참여는 현재 없음 | 정본을 바꾸거나 purge/helper에 일괄 새 잠금을 삽입하지 않음. 교차 신규 entry의 기존 item 선잠금·필요 seller 범위 참여 집합/호출 위치를 BE/DB가 인수. 미해소한 교차 경로는 개방 금지, purge 대 owner/등록/폐기 race는 후속 V2 |
| [public-order-fixture.ts](https://github.com/tom783/sellerOrder/blob/20e70fdba420c5b8edbd7857becee149d55f9278/packages/db/scripts/public-order-fixture.ts#L6)·verify-public-order-concurrency/verify-g09/verify-supply-cost-concurrency | 시험용 직접 listing/rule INSERT/retire·lockPublicRoots의 product/option/listing 선잠금. 제품 writer 아님, seller 범위 참여 없음 | 양성 fixture는 동일 정본 entry를 소비하고 직접 DML은 의도한 거부 시험에 한정. seller scope 선행·root/Intake/line-source 역순·공유 root·신규/기존 item·보호 주문 race를 공식 체인에 연결 |

writer 목록·관련 seller 참여 집합/동일 수단·정본 root 입력과 역진입 해소 계획·기존 NFR/lock 예산 성능 관문 정의를 BE/DB/총괄이 인수하기 전 **후속 schema PR 착수 금지**다. 실제 코드의 행별 모드/호출 trace·참여/경합 결과는 구현 뒤 V2에서 채우며 현재 계획 승인과 실행 성공을 구분한다. 접수 FK 부모 등으로 충돌할 수 있는 칸을 미완으로 드러낸 채 개방하지 않는다.

## seller 단위 직렬화 성능 관문 정의

새 임의 수치나 운영 처리량을 보장하지 않는다. 참조 원본은 고정판 [FUNCTIONAL NFR](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/docs/FUNCTIONAL.md#L302)의 수집+5분/긴급 예외1분 **제안**, [TECH_SPEC A14](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/docs/tech/TECH_SPEC.md#L548)의 p95≤5분 **제안**, [transaction.ts](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/packages/server/src/transaction.ts#L8)의 현재 statement10초/idle5초 제한, [T277-35 잠금 인계](T277-35-public-selection-handoff.md)의 migration lock5초/statement60초다. DDL 예산은 앱 source 잠금의 허용 대기 SLA가 아니고 제안 NFR도 자동 확정값으로 승격하지 않는다.

| 관문 | 인수할 정의·완료 증거 |
| --- | --- |
| schema PR 착수 전 계획 | BE/DB가 대표 seller의 source 수·listing/주문 분포·최대 일괄 구성·수집 쓰기 빈도/트랜잭션 크기와 baseline을 고정. 기존 NFR/transaction 제한 내부의 seller 범위/line-source 대기·보유 예산·총 응답 지연·재시도/기아·기한 영향 판정 기준을 근거와 함께 정하고 개발 총괄이 인수. 미정 수치/대표 부하가 남으면 착수 보류. 이번 문서가 그 값을 정하거나 관문 통과를 뜻하지 않음 |
| 구현 뒤 V2 측정 | 같은 seller의 같은/다른 source 수집↔연결/해제/자동 적용, 역순 source 일괄·신규 listing/unknown-name·전송/취소·열린 클레임 재연결을 겹침. 다른 seller 병렬과 비교하고 pg_locks/pg_blocking_pids·seller 범위/line-source 대기·보유 시간·총/분위 응답 지연·deadlock/timeout/재시도·큐/수집 반영 지연·처리량을 기록. 대표 분포 parent→활성 child 탐색 index/실행계획·쓰기 비용도 확인 |
| 기능 개방 전 판정 | 같은 구현 head의 공식 db:verify/db:verify:migrations/retention 체인과 CI에서 정합성·보호/원자성·잠금 순서·승인된 성능 예산을 함께 확인. 예산 초과/기아/기한 위반·역진입이면 개방 중단, scope/lock 설계를 DB·BE·총괄에 반환. 임계값/운영 인프라를 임의로 늘려 통과 처리하지 않음 |

실제 PG17 race·성능·운영 데이터/DDL 실행은 후속 구현의 책임이다. 이 목록은 정적 관찰과 전환 계획이며 새 공통 경계가 현재 모든 writer에 배포됐다는 증거가 아니다.
