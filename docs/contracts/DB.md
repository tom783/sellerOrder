# sellerOrder DB 계약 — P2 초안

> 출처: `/Users/hellground/dev/sellerOrder` · 기준 기획 커밋 `0e01ff75ca6d8bbd56484841d402bf4f07aa0088` · planning `r7-draft-2026-12-12` · 작성 데이터베이스 설계 · 작업 T277-02 · 2026-12-13
> 계약 판 `0.1.0-draft.2`. 문서 설계이며 ORM·DDL·마이그레이션 파일과 실제 DB 검증은 P3에서 한다. 이 파일은 커밋하지 않는다. 인프라 R13·API R15·TECH_SPEC R20의 원래 질문은 r6 기준이므로 이 답변과 수렴 표는 r7으로 갱신한다.

기준 갱신: 개발 총괄 지정 `a3f702f`→보존 교정 `4a34b82`, 이어 서비스 기획 총괄의 R25 답으로 전달된 커밋 `0e01ff7`(세트 공급처·TRN-DEV-11)을 원문 대조해 반영했다. R13·R15·R20 답은 최초 공개판 draft.1·4a34b82에서 기록했고, draft.2의 수용 변경은 R25·R26 및 11절에 남겼다.

## 1. 기준·범위·읽는 법

기획 원본은 지정 커밋의 [FUNCTIONAL](../FUNCTIONAL.md), [SERVICE_SPEC](../SERVICE_SPEC.md) 0~6절·부록 A~D, [planning 원장](../planning/index.json), [CORE_VALUE](../CORE_VALUE.md)다. 관계·열·제약 이름은 DB 설계 제안이며 제품 정책을 추가하지 않는다. 아래 `DB-*`는 이 문서 내부의 저장 결정 식별자다. 물리 타입은 PostgreSQL 17 후보를 기준으로 하되 버전·운영 용량의 최종 선택은 인프라 계약과 수렴한다.

| 근거 ID | 이번 계약에 적용하는 의미 | 출처·한계 |
| --- | --- | --- |
| DEC-001·BR-001 | 통합 판매처 연결은 토스쇼핑만. 직접·SNS는 판매 경로, 엑셀·붙여넣기는 접수 방식 | FUNCTIONAL FR-001·015. 엑셀을 판매처 계정으로 만들지 않음 |
| DEC-031·032·034·BR-017 | 상품 → 판매 옵션 → 판매처별 판매, 왼쪽 상품 색인·상품별 업무 조회 | CORE_VALUE, SERVICE_SPEC 공통 뼈대·BEH-PRODUCT |
| BR-003~010·012 | 원 상태·이행·클레임·차수·실행 축 분리, 쓰기 뒤 재조회·취소 보류·중복 억제 | SERVICE_SPEC 1절·정책 본문·부록 A |
| DEC-004·005·025·BR-011·015 | 판매처 비밀번호·쿠키·판매자 AI 자격 비저장. AI 결과는 제안 | [ADR-0003](../adr/ADR-0003-runtime-ai-revision.md) 3·4절, [ADR-0004](../adr/ADR-0004-subscription-ai-runner.md) 5절이 ADR-0001의 상충 부분을 대체 |
| DEC-008·024·029·BR-009 | 운영 원본 가림, 사본·증거 정리, 백업 최대 가림+7일, 카톡 파일 임시본 즉시 삭제 | r7 정책 본문·BEH-PO·DEC-024. 앞부분에 남은 미정·제안 문구보다 구체적인 r7 보강을 적용 |
| DEC-017·BR-014 | 판매자 알림은 PC만. 공급사 전달 채널은 별도 | FR-011·014, BEH-EXC |
| DB-SOURCE | Figma는 조회 슬롯 근거이며 정책 상태의 원본은 아님 | [22 확정 페이지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1-11) 메타데이터 관찰: 흐름 01 `212:8983`, 02 `228:6579`, 03 `269:4718`, 04 `296:11718`, 05 `324:14395`. 06 섹션 존재를 봤으나 담당의 확정 링크 전달은 별도 대기 |

공유 원본의 미커밋 파일은 입력으로 쓰지 않았다. r6에서 보였던 DEC-034·TRN-CAN-06·기기 생애·회수 링크의 공백은 지정 r7에서 해소됐다. 남은 미확인·미합의는 11절에만 적는다. 가입 결제·구독 요금·재고·마진 분석·직원 초대의 테이블은 이 작업 범위 밖이다.

## 2. 공통 저장 규약과 경계

| 결정 ID·근거 | 저장 규약 | DB 보장 / 앱 책임 |
| --- | --- | --- |
| DB-KEY · ACT-01~04·DR-001~015 | 주요 행 `id uuid`, 판매자 소유 행 `seller_id uuid NOT NULL`. 모든 참조에 `UNIQUE(seller_id,id)`와 복합 FK 사용 | 타 판매자 부모 참조 거부. `id`가 전역 고유하다는 이유로 tenant 검사를 생략하지 않음 |
| DB-OWNER · ACT-02·BEH-DEVICE | `sellers.owner_user_id` 필수·고유. 1단계 대표 한 계정, 역할 값은 `owner`만 | 직원·세부 역할 테이블을 미리 열지 않음. 연결 해제·자격 변경·기기 등록/회수는 대표 검사 |
| DB-TYPE · BR-010·018·DR-001 | 원 식별자·전화·우편번호·송장번호는 text. 수량은 양수 정수. 금액은 `bigint` 원 단위·통화 KRW, 음수 불가. 모르는 금액은 NULL | 비정상·오버플로 거부. 토스 가격/할인 단가 여부는 PoC 뒤 변환. NULL을 0으로 바꾸지 않음 |
| DB-TIME · BR-006·014·016·018 | 사건 시각 `timestamptz` UTC, 표시/날짜 경계 `Asia/Seoul`. 업무 시각은 `time`+시간대+익일 종료 여부 | `occurred_at`과 `recorded_at` 분리. 날짜 구간은 시작 포함·끝 미포함 |
| DB-STATE · 부록 A | 독립 축마다 `state text`+허용 값 CHECK, `version bigint >=0`, `state_changed_at`. 원 상태는 별도 `external_status_raw` | 허용 값과 허용 전이는 다름. 전이 함수/제약 트리거와 CAS로 5절의 from→to를 검증. 상태 ordinal로 전이 판단 금지 |
| DB-HISTORY · DR-010·FR-012 | 상태 변경과 `state_events` 삽입을 같은 트랜잭션에. 사건 ID·전이 ID·전후 상태·actor·reason·correlation·기획 판 보존 | 추가만 허용하는 앱 권한. 가림 시 개인정보 제거는 별도 제한된 정리 역할. 기록을 event sourcing으로 취급하지 않음 |
| DB-SCHEMA · DR-001·007·013 | 핵심 키·상태·기한·금액·검색값은 관계형 열. JSONB는 가변 제안/검증 오류/가린 부가정보에만 | schema_version·허용 키·크기 한도는 API와 수렴. 원 API payload 전체·PII를 JSON 로그로 복사하지 않음 |
| DB-DELETE · BR-009·FR-012 | 업무 참조는 기본 RESTRICT. 상품·연결 해제는 retired_at/revoked_at으로 비활성 | 과거 주문·차수의 명칭·SKU·양식 판 snapshot 유지. 판매자 탈퇴 일괄 CASCADE 금지 |
| DB-RLS · ACT-03·FR-014 | 앱의 tenant 행에 RLS, 테이블 소유자와 앱 역할 분리. 신뢰한 인증 결과로 트랜잭션 범위 seller context 설정 | 클라이언트 seller_id를 신뢰하지 않음. 공급사 접근은 tenant뿐 아니라 supplier+차수/클레임 권한 재검사. P3 실제 우회·음성 시험 필요 |

시스템 스케줄러의 tenant 선택은 통제된 작업 선점 경로로 제한하고, 일반 요청 역할에 BYPASSRLS를 주지 않는다. FK는 `(seller_id, id)`와 함께 부모-자식의 소속도 포함한다. 예: 차수 회신의 `(seller_id,batch_id,line_id)`와 클레임의 `(seller_id,order_item_id,claim_id)`를 같은 소속 키로 묶는다.

## 3. 엔티티·관계·주요 열

모든 표의 열은 논리 최소 목록이다. 주요 행에는 `created_at,updated_at`, 상태 행에는 2절의 `version,state_changed_at`이 공통으로 붙는다. `?`는 NULL 허용이며 NULL의 의미를 행에 적었다. 불변 버전 행은 수정 대신 새 판을 추가한다.

```mermaid
erDiagram
  USERS ||--|| SELLERS : owns
  SELLERS ||--o{ PRODUCTS : has
  PRODUCTS ||--|{ SALE_OPTIONS : groups
  SALE_OPTIONS ||--|{ OPTION_COMPONENTS : contains
  SKUS ||--o{ OPTION_COMPONENTS : used_by
  SALES_SOURCES ||--o| CHANNEL_CONNECTIONS : connects
  SALES_SOURCES ||--o{ SALES_LISTINGS : lists
  SALE_OPTIONS ||--o{ MAPPING_RULES : maps_to
  SALES_LISTINGS ||--o{ MAPPING_RULES : approved_versions
  SALES_SOURCES ||--o{ ORDERS : receives
  ORDERS ||--|{ ORDER_ITEMS : includes
  ORDER_ITEMS ||--o{ FULFILLMENT_RUNS : fulfills
  FULFILLMENT_RUNS ||--o{ PO_LINES : history
  SUPPLIERS ||--o{ PURCHASE_ORDERS : receives
  PURCHASE_ORDERS ||--|{ PO_LINES : freezes
  ORDER_ITEMS ||--o{ CLAIMS : claimed
  FULFILLMENT_RUNS ||--o{ SHIPMENTS : revisions
  PURCHASE_ORDERS ||--o{ PORTAL_GRANTS : authorizes
  CLAIMS ||--o{ SUPPLIER_REPLIES : receives
  SELLERS ||--o{ JOBS : schedules
  JOBS ||--o{ JOB_ATTEMPTS : executes
  SELLERS ||--o{ RUNNER_DEVICES : registers
  SELLERS ||--o{ AI_TASKS : proposes
  SELLERS ||--o{ EXCEPTIONS : resolves
  SELLERS ||--o{ NOTIFICATIONS : notifies
```

ERD의 사용자–판매자 1:1은 1단계 경계다. 공급사·상품·주문 등 모든 노드는 위에서 생략한 SELLERS 소속 FK를 가진다. 상품주문에 이행 이력을 분리한 것은 교환 재발송과 대체 공급처의 이전 이행 기록을 보존하기 위해서다.

### 3.1 대표·판매 경로·인증·기기

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `users` | id, auth_subject, display_name, disabled_at? | auth_subject UNIQUE, 비밀번호·AI 로그인 정보 없음 | ACT-01·BR-011·DEC-025 |
| `sellers` | id, owner_user_id, name, timezone, role=owner, registered_at | owner_user_id UNIQUE·FK, 역할 CHECK owner. 가입/결제 계약은 별도 | ACT-02·BEH-DEVICE·DB-OWNER |
| `sales_sources` | id, seller_id, kind(toss/manual), label, retired_at? | API 없는 인스타그램·전화 등의 판매 경로도 여기. intake_method와 분리 | DEC-001·FR-015·DR-015 |
| `channel_connections` | id, sales_source_id, provider=toss, external_account_id, state, credential_ref?, credential_generation, expires_at?, last_success_at?, next_collect_at?, revoked_at? | `(seller_id,provider,external_account_id)` UNIQUE, source UNIQUE. 방식 변경·재인증에도 같은 내부 계정 ID. 비밀 원문 없음 | DR-009·BR-001·011·ADR-0003 §3 |
| `connection_operations` | connection_id, operation_kind, method, execution_location, auto_ack_enabled, enabled, config_version | `(seller_id,connection_id,operation_kind)` UNIQUE. 읽기/쓰기·방식·위치는 독립. 클레임 승인/거부 operation 없음 | BR-001·012·ADR-0003 §3 |
| `credential_secrets` | id(credential_ref), seller_id, connection_id?, supplier_connection_id?, generation, ciphertext, wrapped_dek, kms_key_ref, nonce, algorithm_version, rotated_at?, revoked_at? | 비즈니스 열은 참조만. 암호문은 격리된 이 테이블에 보관하는 인프라 R13 조건부 안. 두 소유 FK 중 정확히 하나. 키/토큰뿐, 비밀번호·쿠키·판매자 AI 키 금지 | BR-011·DEC-004·005·025·DB-SECRET |
| `runner_registrations` | id, seller_id, state, code_hash?, issued_at?, expires_at?, consumed_at?, replacement_confirmed_by? | 판매자당 미사용 등록 코드 하나. 원 코드 비저장·10분·1회용. 새 코드 발급은 이전 미사용 코드 무효화 | TRN-DEV-01~03·ACT-02 |
| `runner_devices` | id, seller_id, state, public_key, key_generation, device_name, os, app_version, min_version_seen, heartbeat_at?, revoked_at?, revoke_requested_at? | 판매자당 미회수 기기 최대 1개 부분 UNIQUE. 꺼짐·업데이트필요도 미회수에 포함. 개인키는 Mac 키체인에만 | BEH-DEVICE·TRN-DEV-02·07~10·BR-011 |

### 3.2 상품·판매 옵션·연결·공급처·스케줄

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `products` | id, name, default_supplier_id?, default_schedule_id?, representative_image_id?, retired_at? | 상품은 최상위 묶음. 공급처/스케줄 NULL이면 준비 미완료 | DEC-031·BR-017·DR-003·015 |
| `sale_options` | id, product_id, name, supplier_override_id?, schedule_override_id?, retired_at? | 옵션은 상품 하나 소속. NULL override는 상품 기본값 상속, 미상과 구별 | CORE_VALUE 세 층·DEC-010·DR-003 |
| `skus`, `option_components` | skus(id,code,name,supplier_id?,supplier_item_code?); components(sale_option_id,sku_id,units) | SKU code 판매자별 UNIQUE, `(seller_id,sale_option_id,sku_id)` UNIQUE, units>0. 옵션 판매 수량×구성 수량으로 발주. 구성 SKU가 모두 같은 유효 공급처여야 준비됨. 공급처가 갈리면 매칭필요·분할 발주 없음 | DR-003·BR-007 세트 예외·BR-008 R25 보강 |
| `sales_listings` | id, sales_source_id, source_listing_key, external_product_id?, external_option_id?, product_name_raw, option_text_raw, price_krw?, sale_status_raw?, observed_at?, missing_since?, mapping_state, retired_at? | `(seller_id,sales_source_id,source_listing_key)` UNIQUE. 외부 옵션 ID는 탐지 보조키. 매칭은 승인된 원문 3값을 따로 검사. 직접/SNS는 자체 listing key | DR-004·015·BR-007·017 |
| `mapping_rules`, `mapping_proposals` | rule(listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at,retired_at?); proposal(listing_id,candidate_option_id,input_revision,status,origin,confidence?,rejected_at?) | 활성 규칙 `(seller_id,sales_source_id,external_product_id,option_text_exact)` 부분 UNIQUE·정확 비교. 수량 배수>0. 제안 거절 identity 보존, 같은 후보 반복 제안 금지 | BR-007·TRN-MAP-01~07·DR-004 |
| `option_cost_versions` | id, sale_option_id, amount_krw, recorded_at, effective_from?, initial_backfill, approved_by | amount>=0, 최초 값은 과거 주문 전체 적용; 다음 값은 변경 이후 결제부터. 최초 버전과 이후 유효구간 중복 금지. 미입력은 0원 행을 만들지 않음 | TRN-PRD-11·12·BR-018 r7 보강 |
| `suppliers` | id, name, kind(supplier/self/3pl), contact_ref, delivery_channel, send_mode, mode_enabled_at?, confirmed_batch_count, confirmation_due_rule, template_asset_id?, last_room_fingerprint? | 공급처도 seller 소속. 기본 검토 후 전송, 판매자가 자동 전환. 카톡 파일 공유는 방 식별값 NULL(시스템이 모름) | DR-005·DEC-007·011·029·030 |
| `supplier_connections` | id, supplier_id, platform_name, external_account_id, credential_ref?, state, browser_profile_ref? | 비밀번호·쿠키 값 없음. 실행기 프로필의 로컬 참조는 비밀 값 아님. 공급사 플랫폼도 계정별 실행 범위 | BEH-PO·ADR-0003 supplier.upload/tracking·BR-011 |
| `product_schedules`, `schedule_slots`, `schedule_occurrences` | schedule(id,product_id,timezone,enabled,revision); slot(id,schedule_id,local_time,day_rule); occurrence(id,schedule_id,slot_id,scheduled_at,collect_at,revision) | 일정 한 개에 하루 여러 시각 slot. `(seller_id,schedule_id,scheduled_at)` UNIQUE. collect_at=scheduled_at−45분. 옵션 override도 같은 상품 소속. 차수는 공급처+실제 발생 시각으로 묶음 | DEC-010·BR-006·008 |
| `execution_scopes` | id, connection_id?, supplier_connection_id? | 두 소유 FK 중 정확히 하나·각 소유자별 UNIQUE. 같은 계정의 lease·checkpoint·업무 시간/속도 예산을 연결하는 FK 대상 | BR-006·016·ADR-0003 §3 |
| `execution_windows`, `browser_budget_windows` | window(scope_id,start_local,end_local,ends_next_day,timezone); budget(scope_id,window_started_at,window_ends_at,page_count,minute_count,hour_count,blocked_until?,signal_count) | 반열림 업무 구간·자정 넘김 지원, 하루=업무 구간 하나. API는 업무 시간 제한 대상 아님. 계정/기기별 상한 확인·예약 원자성 | BR-016 r7 보강·DEC-027 |

대표 이미지는 `image_assets`의 썸네일 저장 참조와 원본 주소를 함께 쓴다(8절). 상품이나 옵션을 보관 처리해도 이미 발주한 주문의 연결·구성 snapshot은 바꾸지 않는다. 옵션명·상품명·판매상태 변경 시 규칙을 ID만 보고 자동 승계하지 않고 `mapping_state=재확인필요`로 만든다. 토스 `productItemId`가 유지돼도 P-14 뒤 별도 정책 변경 없이 원문 일치 조건을 완화하지 않는다.

### 3.3 주문·이행·발주·송장·클레임

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `orders` | id, sales_source_id, connection_id?, external_order_id, origin, ordered_at, paid_at?, seller_confirmed_at?, payment_confirmed_by?, intake_id? | `(seller_id,sales_source_id,external_order_id)` UNIQUE. 연결 FK는 같은 source 소속. manual은 연결 NULL, 결제 미확인은 paid_at NULL | DR-001·012·BR-013·018 |
| `order_items` | id, order_id, sales_source_id, external_order_item_id, listing_id?, sale_option_id?, mapping_rule_id?, quantity, name/option_snapshot, external_status_raw, external_order_type, external_observed_at, dispatch_due_at?, gross_line_krw?, discount_line_krw?, price_basis?, cost_version_id?, cancel_confirmed_at?, return_confirmed_at? | `(seller_id,sales_source_id,external_order_item_id)` UNIQUE; 주문 소속 복합 FK. 수집으로 확정된 원 상태만 갱신. 미연결 listing/option은 NULL로 드러냄 | DR-001·BR-006·007·018·SCR-02 |
| `order_recipients` | order_item_id, encrypted_name?, encrypted_phone?, phone_kind?, encrypted_address?, encrypted_postcode?, encrypted_memo?, privacy_state, masked_at?, mask_due_at?, restore_reapplied_at? | 상품주문 1:1. 배송 메모 등도 PII 검사. 가림 후 해당 값/복호화 가능한 별도 원본 남기지 않음. 주소 변경은 최신 값·시각만, 장기 PII 이력 금지 | DR-002·BR-009·TRN-ORD-32·33 |
| `fulfillment_runs` | id, order_item_id, kind(primary/replacement), state, supplier_id?, option_snapshot, components_snapshot, mapping_revision?, replacement_claim_id?, prior_run_id?, dispatched_confirmed_at?, stopped_at?, ended_at?, terminal_outcome?, current_shipment_id?, portal_locked_at? | 원 판매와 재발송 분리. 같은 상품주문 활성 이행 하나. 교환 claim당 유효 replacement 하나 부분 UNIQUE. source EXCHANGE_REPLACEMENT는 신규 매출 아님. 수취인가림 뒤에도 terminal_outcome에 발송/중단 결과 유지 | BEH-ORDER·BR-008·018·TRN-RET-06·TRN-ORD-32·33 |
| `purchase_orders` | id, supplier_id, scheduled_at, state, channel_snapshot, mode_snapshot, template_revision, frozen_at?, completed_at?, confirmation_due_at?, locked_at?, expires_at?, send_idempotency_key | `(seller_id,supplier_id,scheduled_at)` UNIQUE. 예정 차수의 동일 발생은 재생성하지 않음. 수동 지금 발주는 별도 실제 발생 instant·명령키. 발송 뒤 snapshot 고정 | DR-006·BR-008·TRN-PO-* |
| `po_lines`, `po_assignments`, `po_exclusions` | line(id,batch_id,fulfillment_id,order_item_id,product/option/sku_snapshot,quantity,supplier_id,ended_at?); assignment(order_item_id,fulfillment_id,batch_id,line_id); exclusion(batch_id,order_item_id,reason,checked_at,override_by?,override_at?) | assignment PK `(seller_id,order_item_id)`로 활성 차수 1개. line의 차수·상품주문·공급처 소속 복합 FK. 이전 발주 종료 뒤에만 새 assignment로 이동. 전송 후 포함 행 불변 | BR-004·005·008·DR-006 |
| `shipments`, `tracking_reservations` | shipment(id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at,superseded_at?); reservation(order_item_id,shipment_id,tracking_number_key) | 잘못된/중복 입력도 검증 기록으로 보관. 유효 reservation은 판매자별 송장번호 UNIQUE; 택배사쌍 검색 색인은 별도. carrier가 달라도 같은 번호면 먼저 멈춤 | BR-010·DEC-016·DR-007 |
| `claims` | id, order_item_id, sales_source_id, connection_id?, external_claim_group_id?, external_claim_key, origin, kind, external_status_raw, external_created_at?, observed_at, cancel_state? / return_state?, deadline_at?, supplier_reply_due_at?, closed_at?, replacement_run_id?, original_item_ref? | `(seller_id,sales_source_id,external_claim_key,order_item_id,kind)` UNIQUE. 판매처 클레임 없는 취소는 `order-state-cancel:<원 상품주문ID>` 합성 key와 origin 기록. kind별 상태 열 XOR. 환불은 판매처 원 금액/상태 snapshot만 | DR-008·BR-004·012·TRN-CAN-*·TRN-RET-* |
| `supplier_replies` | id, batch_id?, line_id?, claim_id?, grant_id?, reply_kind, reply_source, actor_user_id?, client_request_uuid, request_digest, occurred_at, recorded_at, result, reason?, shipment_id?, photo_asset_id? | 대상은 차수 확인 또는 해당 claim+item. `(seller_id,grant_id,client_request_uuid)` UNIQUE(포털), 수동은 대표+명령키. 이미 출고면 송장 필수, 검수 이상이면 사진 필수 | EVT-005·TRN-CAN-05·08·26·TRN-RET-03·19 |
| `delivery_attempts` | id, batch_id?/claim_id?, channel, provider_event_id?, room_fingerprint?, confirmation_kind, confirmed_by?, confirmed_at?, file_downloaded_at?, failure_code? | 서버 확인/웹훅/판매자 표시 구별. provider_event_id 중복 억제. 카톡 파일 “보냈어요”는 방 확인·웹훅으로 과장하지 않음 | TRN-PO-17~29·DEC-023·029·030 |
| `portal_grants` | id, supplier_id, batch_id?, claim_id?, order_item_id?, purpose(order/return), token_hash, verified_phone_ref, verified_at?, locked_at?, expires_at?, revoked_at? | 원 토큰 비저장. 발주 grant는 차수, 회수 grant는 한 claim+item·수취인 없음. 발주 링크 재개 없음. 회수용은 종결+7일 | BR-009·DEC-024·BEH-PO r7 |

발송처리 시작부터 해당 상품주문 `portal_locked_at`을 세워 공급사가 그 행을 수정할 수 없게 한다. 나머지 미완료 행은 수정 가능하다. 차수 마지막 행이 끝난 시각에 링크 전체 잠금과 +7일 만료 시계를 시작한다. 차수 상태만으로 부분 잠금을 대신하지 않는다.

### 3.4 접수·AI·예외·실행·알림

| 테이블 | 주요 저장 열 | 키·불변식·NULL 의미 | 근거 ID |
| --- | --- | --- | --- |
| `intakes`, `intake_lines`, `intake_batches` | intake(id,sales_source_id,intake_method,state,received_at,seller_confirmed_at?,payment_confirmed_at?,payment_due_at?,discard_reason?,encrypted_original_text?,original_asset_id?,registered_order_id?); line(id,intake_id,batch_id?,source_row_number?,row_number,sale_option_id?,quantity?,encrypted_recipient?,field_errors,field_confidence); batch(id,file_hash,form_version,original_asset_id) | source는 판매 경로, method는 direct/excel/form/paste. `(seller_id,intake_id,row_number)` UNIQUE. 같은 파일 digest·행의 재접수 결과를 재사용하며 등록 order는 intake당 하나. 외부번호가 있으면 source+주문번호+줄번호 업무키도 유지. 확인·결제 둘 다 있어야 주문 생성. 원문/초안 PII는 등록 주문 가림/폐기 보존 정책을 같이 적용 | BR-013·DR-012·TRN-INT-*·TOSS_AND_PRODUCT_SYNC §4 |
| `ai_tasks` | id, intake_id?/listing_id?, kind,kind_version,state,redacted_input?,output_schema_version,validated_proposal?,confidence?,provider?,cli_version?,template_version?,rejection_code?,proposal_arrived_at?,expires_at,applied_by?,applied_at? | 제안만. 대기=생성+7일, 제안도착=도착+7일로 expires_at 재산정·본문 정리. AI 실행 중/AI 실패를 새 업무 상태로 만들지 않고 제출/실패 기록으로 보임. 서버 프롬프트·AI 비밀 없음 | DR-013·014·BR-015·TRN-AI-*·R25 |
| `ai_submissions` | id,task_id,runner_device_id,client_submission_id,validation_result,rejection_code?,provider,cli_version,template_version,recorded_at | `(seller_id,task_id,client_submission_id)` UNIQUE. 원문 거절 결과를 로그에 남기지 않음. 재시도 1회는 실행기 통제, 서버도 상태/범위 재검사 | ADR-0004 §5·TRN-AI-02·07 |
| `exceptions`, `exception_targets` | exception(id,kind,cause_domain,cause_id,state,category,due_at?,urgent_at?,immediate_action,assignee_id?,snoozed_until?,resolved_at?,validation_result?); targets(exception_id,order_item_id?/connection_id?/runner_id?) | 열린 원인 `(seller_id,kind,cause_domain,cause_id)` 부분 UNIQUE. cause는 등록된 typed FK 중 하나. 영향 수는 targets에서 계산, 종료 사건 재발은 새 이력 | DR-011·BR-014·BEH-EXC |
| `jobs`, `job_targets` | job(id,kind,read_write,method,execution_location,state,connection_id?/supplier_connection_id?,runner_id?,scheduled_at,available_at,deadline_at?,idempotency_key,policy_revision,lease_owner?,lease_generation,lease_expires_at?,attempt_count,confirmed_absent_retry_count,procedure_version?,finished_at?); targets(job_id,order_item_id?/batch_id?/claim_id?,target_revision,result,observed_at?) | `(seller_id,kind,idempotency_key)` UNIQUE. 부분 성공은 대상별 결과. 결과 모호한 쓰기를 새 idempotency_key로 재접수 금지 | DR-010·BR-003·006·ADR-0003 §3 |
| `job_attempts`, `job_attempt_events`, `account_leases` | attempt(id,job_id,sequence,lease_generation,started_at); attempt_event(id,attempt_id,event_kind,occurred_at,result_code?,masked_evidence_asset_id?); lease(id,connection_id?/supplier_connection_id?,job_id,generation,expires_at,external_write_uncertain) | attempt `(seller_id,job_id,sequence)` UNIQUE. 시작·단계·종료는 attempt_event를 추가해 기록, DR-010 이력을 덮지 않음. 계정 lease는 소유 connection XOR·각 UNIQUE. 기기 실행 슬롯도 기기당 하나. 6절 참조 | DR-010·BR-003·006·016 |
| `collection_checkpoints` | scope_id,operation_kind,last_complete_until?,page_cursor?,window_from?,window_to?,last_success_at?,last_observed_at? | `(seller_id,scope_id,operation_kind)` UNIQUE. 주문/클레임/상품 cursor 독립. 성공한 범위만 이동. 열린 주문 재조회는 별도 대상 유지 | BR-006·TOSS_AND_PRODUCT_SYNC §1 |
| `command_receipts` | id,actor_id,operation_kind,idempotency_key,request_digest,status,response_ref?,received_at,completed_at?,expires_at? | `(seller_id,actor_id,operation_kind,idempotency_key)` UNIQUE. 동일 key+다른 digest 거부. PII 응답 본문 무단 복제 금지 | BR-003·TRN-PO-04·BR-013·DB-TX |
| `state_events`, `outbox_events` | event(id,domain,connection_id?/job_id?/fulfillment_id?/batch_id?/claim_id?/exception_id?/intake_id?/listing_id?/ai_task_id?/device_id?/registration_id?/sale_option_id?,transition_id,from_state,to_state,actor_id?,reason_code?,occurred_at,recorded_at,policy_revision,correlation_id); outbox(id,event_id,topic,payload_version,payload_redacted,published_at?,attempts) | domain에 맞는 대상 FK 정확히 하나 CHECK+복합 FK. event_id/topic UNIQUE로 동일 발행 의도 억제. 정책/현재값과 동일 transaction. outbox 발행·소비는 at-least-once | FR-012·DR-010·EVT-001~009·DB-TX |
| `notifications`, `notification_deliveries` | notification(id,event_id,recipient_user_id,kind,product_id?,order_item_id?,exception_id?,created_at,read_at?); delivery(notification_id,channel,client_event_id,delivered_at?,failure_code?) | `(seller_id,event_id,recipient_user_id,kind)` UNIQUE. 판매자 채널은 web_pc/runner_pc만. PC 전달 실패와 읽음을 분리. 공급사 통지는 delivery_attempts | DEC-017·EVT-007·008·FR-011 |
| `image_assets`, `file_assets`, `asset_order_items` | image(id,thumbnail_object_key?,original_url,source_listing_id?,fetched_at?,content_hash?,status); file(id,purpose,object_key?,local_temp_ref?,contains_pii,created_at,delete_due_at?,deleted_at?,content_hash,inspection_state,verified_media_type?,verified_byte_size?,checked_at?); membership(asset_id,order_item_id) | 썸네일·사진·양식·발주서·증거의 객체 참조만. 검사를 마친 객체만 업무 참조에 연결. 실제 형식·바이트 크기와 검사 상태 보관. 원본 주소 인증 query는 제거. 자산 안의 주문 목록으로 정리 기한 계산 | DR-002·003·010·BR-009·DEC-029·DB-IMAGE·R26 |

## 4. 주요 불변식과 금액·기한 계산

| ID | 저장 불변식·산식 | 강제 지점·소비자 | 근거 ID |
| --- | --- | --- | --- |
| DB-INVARIANT-01 | 원 주문/상품주문 key와 연결 ID는 방식 전환에도 유지. 계정 A·B의 동일 번호는 별개 | 업무 UNIQUE+source 소속 FK. API 수집·수동 접수 모두 적용 | BR-006·ADR-0003 §3 |
| DB-INVARIANT-02 | 상품주문 활성 차수 0..1, 이미 보낸 목록 불변 | po_assignments PK·차수 freeze 제약. 대체 발주 전에 기존 assignment 해제+종료 기록 | BR-008·DR-006 |
| DB-INVARIANT-03 | 열린 클레임/취소 원 상태면 자동 발주·송장 쓰기 불가, 모르는 외부 상태도 자동 진행 중지 | BE가 대상 행 잠금 후 상태/최신 관측을 검사하고 업무 상태·작업 생성 원자 확정. DB 전이 함수에서 자동/수동 구분·근거 기록 | BR-004·005·SCR-02 |
| DB-INVARIANT-04 | 재조회 실패 기본 다음 차수. 오늘 기한 건은 재조회·위험 확인 후 전송·다음 차수 중 판매자 선택 | exclusions.reason=refresh_failed, override actor/time. 취소가 확인된 건을 이 예외로 우회하는 허용은 없음 | BR-005 r7 보강 |
| DB-INVARIANT-05 | 같은 송장번호가 다른 상품주문이면 정지. 판매자 간에는 조회·노출·유일성 공유 금지 | 원 입력은 shipments, 승인 가능 값은 tracking_reservations UNIQUE(seller,tracking_number_key). carrier+number 비유일 검색 인덱스 추가 | BR-010·DEC-016 |
| DB-INVARIANT-06 | 교환 claim 하나당 재발송 하나. 외부 replacement가 먼저면 그것을 사용. 자체 발주 뒤 외부 건 도착은 자동 재발주 금지 | replacement_claim_id 부분 UNIQUE+원 claim 잠금. 자체 발주 전 교체는 종료/재연결을 한 transaction. 부모 연결이 없으면 추측 병합 금지 | BR-008 r7·BR-018 |
| DB-INVARIANT-07 | 판매 금액=결제 확인 원 주문의 line 가격−line 할인. 취소/반품 확인 건은 원 결제일 기간에서 제외, replacement 제외 | 조회식이며 일별 장부를 새로 만들지 않음. 미상 금액·미연결·수집 지연 건수/시각 함께 반환 | BR-018·DR-015 |
| DB-INVARIANT-08 | 공급가 차액=선택된 유효 공급가×판매 수량을 뺀 금액. 최초 값은 과거 전체, 변경 값은 변경 후 결제부터 | option_cost_versions 유효구간 사용. 과거 cost 값 덮어쓰기 금지, 없음은 차액 대상 제외 건수로 반환 | BR-018 r7·TRN-PRD-11 |
| DB-INVARIANT-09 | 최근30일=[한국 날짜 29일 전00시, 내일00시). 직접/SNS paid_at=결제 확인 표시 시각 | UTC로 변환해 경계 저장/조회. 토스 paid_at은 외부 결제 시각 | BR-018 r7 |
| DB-INVARIANT-10 | 준비 N=판매 중 상품 수(직접/SNS 포함), M=그중 판매 중 옵션의 SKU·공급처·스케줄이 모두 있는 상품 수. 세트의 구성SKU 유효 공급처도 모두 같아야 함 | 파생 조회. 대량 수정은 옵션 줄별 원자 저장·독립 성공, 한 줄의 세 칸은 같이 저장. 세트 공급처가 갈리면 매칭필요·“공급처를 하나로 정하기” | SCR-05 r7 보강·BR-008·R25 |
| DB-INVARIANT-11 | 예외 category는 원인 도메인으로 판정. 취소 유래 공급사 무응답은 클레임, 발주 확인 무응답은 송장 | cause_domain+kind로 category 결정, 같은 문구를 category key로 쓰지 않음 | BEH-EXC r7 |
| DB-INVARIANT-12 | 발주 urgent_at=스케줄−30분, 발송=한국 발송기한 당일15시, 클레임=기한−4시간. 즉시 취소 무응답은 발송 기준 | due_at과 urgent_at 별개. TRN-ORD-31은 immediate_action=true, due_at NULL·처음부터 긴급 | DEC-017·TRN-CAN-06·BEH-EXC r7 |
| DB-INVARIANT-13 | 클레임 “지금 확인”은 상품주문 한 건·1분 1회. 정기 클레임 확인15분, 발주 수집45분 전 | 계정 lease 외 대상별 last_requested_at/CAS로 중복 접수 제한. 조회 실패를 성공 checkpoint로 기록하지 않음 | BEH-CANCEL·SCR-04·BR-006 r7 |

토스 API의 실제 시간 필터 의미·단가/합계·원 교환 주문 참조값은 PoC 미확인이다. `price_basis`가 확인되지 않으면 line 가격을 추측 계산하지 않고 금액 NULL+사유로 둔다. 판매 상태/가격의 마지막 관측 시각을 값과 함께 노출한다.

## 5. 부록 A 전이 → 저장 칼럼 대조

아래 전이 표는 지정 r7의 **186개 전이 전부**에 대응한다. 화면 상태인 BEH-PRODUCT는 업무 status를 만들지 않고 선택 맥락으로 다룬다. 전이의 사건·조건·부작용은 원장 그대로이며, 각 표의 `저장 열/부수 저장`이 DB 계약이다. 전이 ID마다 `state_events.transition_id`를 기록한다. 화면 이동/거부 입력처럼 저장이 없는 전이는 예외를 명시한다.

상태가 같은 전이(TRN-AI-02·07 등)도 자기 전이로 허용하되 제출 결과/오류 metadata만 남긴다. 전이 함수는 from_state와 version을 함께 검사한다. 화면 상태를 제외한 API 일반 역할의 직접 상태 UPDATE를 제한하고, P3에서 함수/제약 트리거·음성 시험을 구현한다. 여러 축이 동시에 바뀌는 사건은 하나의 transaction에 포함한다.

### 5.1 BEH-CONNECT

허용 상태: 미연결 · 확인중 · 연결됨 · 만료임박 · 재인증필요 · 연결실패 · 해제됨. 근거: planning `BEH-CONNECT`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-CON-01 | channel_connections.state | 미연결 → 확인중 | 연결 정보 제출(판매처, 작업별 연동 방식, 필요한 인증 수단). BR-001 판매처×작업별로 사용 가능한 방식만 선택 가능(브라우저 방식은 지원 OS의 로컬 실행기 등록 필요), BR-011 자격증명 보관 원칙 안내에 동의 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-02 | channel_connections.state | 확인중 → 연결됨 | 시험 호출 성공. 선택한 작업(수집·발주확인·송장·클레임)에 필요한 권한이 모두 확인됨 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-03 | channel_connections.state | 확인중 → 연결실패 | 시험 호출 실패. 인증 오류·권한 부족·IP 미등록·다른 연동업체 지정 중 하나 | 2절 CAS/허용전이·tenant + 실패 credential 영구 저장 금지·오류 code만 |
| TRN-CON-04 | channel_connections.state | 연결실패 → 확인중 | 정보 수정 후 다시 시도. 수정된 값이 있음 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-05 | channel_connections.state | 연결됨 → 만료임박 | 자격 만료 14일 전 도래. 만료일을 아는 연결만(예: 주기적 재발급이 필요한 API 키) | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-06 | channel_connections.state | 만료임박 → 연결됨 | 새 키·토큰으로 갱신, 시험 호출 성공. 시험 호출 성공 | 2절 CAS/허용전이·tenant + credential_generation 교체·새 expires_at·만료 예외 해소 |
| TRN-CON-07 | channel_connections.state | 만료임박 → 재인증필요 | 만료일 도래. 갱신되지 않음 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-08 | channel_connections.state | 연결됨 → 재인증필요 | 인증 오류 감지(토큰 폐기·비밀번호 변경·세션 만료·솔루션 해지), 또는 브라우저 방식 예약 60분 전 사전 점검에서 로그인 풀림 확인. 같은 인증 오류가 연속 확인됨(일시 오류와 구분). 브라우저 방식의 로그인 화면은 한 번 확인되면 바로 인정 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-09 | channel_connections.state | 재인증필요 → 확인중 | 재인증(재로그인·새 키 입력). 판매자 본인 인증 완료 | 2절 CAS/허용전이·tenant + credential_generation/expires_at·실패 code·last_success_at(비밀 원문 없음) |
| TRN-CON-10 | channel_connections.state | 연결됨 → 해제됨 | 연결 해제. 진행 중인 쓰기 작업이 없음(있으면 끝난 뒤 해제) | 2절 CAS/허용전이·tenant + 진행 쓰기/확인 조회 종료 확인·credential 회수·예약 취소 |
| TRN-CON-11 | channel_connections.state | 재인증필요 → 해제됨 | 연결 해제. 진행 중인 쓰기 작업이 없음 | 2절 CAS/허용전이·tenant + credential 회수·대기 쓰기 취소/미처리 목록, 기록 보존 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.2 BEH-JOB

허용 상태: 예약됨 · 에이전트대기 · 실행중 · 재시도대기 · 사람확인대기 · 결과확인필요 · 성공 · 부분성공 · 실패 · 건너뜀. 근거: planning `BEH-JOB`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-JOB-01 | jobs.state | 예약됨 → 실행중 | 상품 스케줄 시각 직전의 수집 예약 도래, 판매자 “지금 수집”, 또는 판매자가 켠 선택 주기. BR-006 연결 상태가 연결됨·만료임박이고 같은 판매처 계정에 실행 중인 작업이 없음 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-02 | jobs.state | 예약됨 → 건너뜀 | 실행 조건 불충족. BR-006 연결이 재인증필요·해제됨이거나 같은 계정 작업 실행 중(읽기 작업만 건너뜀) | 2절 CAS/허용전이·tenant + checkpoint 미전진 |
| TRN-JOB-03 | jobs.state | 예약됨 → 에이전트대기 | 로컬 실행 방식인데 로컬 실행기 오프라인. BR-001 해당 작업의 방식이 로컬 브라우저 실행 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-04 | jobs.state | 에이전트대기 → 실행중 | 실행기 온라인 복귀. 대기 중 기한을 넘지 않음 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-05 | jobs.state | 에이전트대기 → 건너뜀 | 읽기 작업의 다음 예약 시각 도래. BR-006 읽기 작업만 | 2절 CAS/허용전이·tenant + checkpoint 미전진·다음 읽기 window 확장 |
| TRN-JOB-06 | jobs.state | 에이전트대기 → 실패 | 쓰기 작업의 처리 기한 도달. BR-014 발송 기한·발주 마감·클레임 처리 기한 중 가장 이른 것 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-07 | jobs.state | 실행중 → 성공 | 모든 단계 성공. BR-003 쓰기 작업은 판매처 재조회로 반영이 확인됨 | 2절 CAS/허용전이·tenant + 쓰기 target별 verification 관측·확인된 범위 checkpoint만 전진 |
| TRN-JOB-08 | jobs.state | 실행중 → 부분성공 | 일부 대상만 성공. 실패 대상이 식별됨(예: 주문은 수집·클레임 조회는 실패, 10건 중 2건 반영 실패) | 2절 CAS/허용전이·tenant + job_targets별 성공/실패·operation별 checkpoint 분리 |
| TRN-JOB-09 | jobs.state | 실행중 → 재시도대기 | 일시 오류(시간 초과·요청 한도). BR-003 쓰기 작업은 요청이 판매처에 도달하지 않았음이 확실한 경우만 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-10 | jobs.state | 재시도대기 → 실행중 | 재시도 시각 도래. 재시도 한도 안 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-11 | jobs.state | 재시도대기 → 실패 | 재시도 한도 초과. 한도 초과 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-12 | jobs.state | 실행중 → 사람확인대기 | 캡챠·2단계 인증·예상과 다른 화면 감지. BR-002 자동으로 풀거나 우회하지 않음 | 2절 CAS/허용전이·tenant + 사람확인 기한·가린 evidence file 참조 |
| TRN-JOB-13 | jobs.state | 사람확인대기 → 실행중 | 본인이 직접 해결 후 “계속”. BR-002 판매자 본인이 전용 브라우저 창에서 로그인·캡챠·인증을 직접 해결 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-14 | jobs.state | 사람확인대기 → 실패 | 대기 시간 초과. 판매자 미응답(기본값은 DEC-010) | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-15 | jobs.state | 실행중 → 결과확인필요 | 쓰기 요청 후 응답 없음·모호. BR-003 쓰기 작업 | 2절 CAS/허용전이·tenant + external_write_uncertain=true·확인용 읽기 Job/outbox |
| TRN-JOB-16 | jobs.state | 결과확인필요 → 성공 | 재조회 결과 이미 반영됨. BR-003 판매처 상태가 요청한 결과와 일치 | 2절 CAS/허용전이·tenant + 확인 관측·uncertain 해소, 재쓰기 없음 |
| TRN-JOB-17 | jobs.state | 결과확인필요 → 실행중 | 재조회 결과 미반영 확인. BR-003 미반영이 확실하고 이 작업의 재실행이 처음 | 2절 CAS/허용전이·tenant + 미반영 관측·confirmed_absent_retry_count 증가<=1, 같은 업무 key |
| TRN-JOB-18 | jobs.state | 결과확인필요 → 실패 | 재조회 불가 또는 여전히 모호. BR-003 | 2절 CAS/허용전이·tenant + job_targets 결과·job_attempts·lease_generation·기한/재시도 시각 |
| TRN-JOB-19 | jobs.state | 실행중 → 재시도대기 | 판매처가 요청 한도·차단 신호(요청 제한 응답·차단 화면)를 보냄. BR-016 즉시 중단하고 이 계정의 간격을 늘려 재시도한다. 쓰기 작업은 BR-003 재조회를 먼저 한다 | 2절 CAS/허용전이·tenant + browser_budget_windows 간격/blocked_until·차단 신호, 쓰기면 재조회 우선 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.3 BEH-ORDER

허용 상태: 신규 · 매칭필요 · 발주대기 · 발주보류 · 발주전송됨 · 공급사확인 · 공급사불가 · 출고중지요청 · 출고중지됨 · 송장수령 · 송장오류 · 송장반영중 · 반영확인필요 · 발송처리완료 · 이행중단 · 수취인가림. 근거: planning `BEH-ORDER`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-ORD-01 | fulfillment_runs.state | 신규 → 발주대기 | 수집 직후 매칭·클레임 확인. BR-007 매칭 규칙 있음 AND BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-02 | fulfillment_runs.state | 신규 → 매칭필요 | 매칭 규칙 없음(새 상품·옵션명 변경). BR-007 판매처 상품 ID와 옵션 문자열이 일치하는 규칙 없음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-03 | fulfillment_runs.state | 매칭필요 → 발주대기 | 상품 연결에서 내 상품(SKU)·수량·공급처 지정. BR-007 지정 완료 AND BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + 매칭 규칙 승인 판 snapshot·활성 assignment 추가 |
| TRN-ORD-04 | fulfillment_runs.state | 신규 → 발주보류 | 수집 시점에 클레임이 이미 있음. BR-004 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-05 | fulfillment_runs.state | 발주대기 → 발주보류 | 클레임 감지(정기 수집 또는 전송 직전 재확인). BR-004 열린 클레임 있음, BR-005 전송 직전 재확인 결과 포함 | 2절 CAS/허용전이·tenant + po_exclusions 사유·미전송 assignment 해제 |
| TRN-ORD-06 | fulfillment_runs.state | 발주보류 → 발주대기 | 클레임 종료(고객 철회·거부 확정). BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-07 | fulfillment_runs.state | 발주보류 → 이행중단 | 판매처에서 취소 완료 확인. 판매처 상태가 취소 완료 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-08 | fulfillment_runs.state | 발주대기 → 발주전송됨 | 발주 차수 전달됨(BEH-PO). BR-005 전송 직전 재확인 통과, BR-008 이번 차수 포함 | 2절 CAS/허용전이·tenant + 차수 freeze·전달 증거가 확정된 포함 행만 |
| TRN-ORD-09 | fulfillment_runs.state | 발주전송됨 → 공급사확인 | 포털에서 발주 확인(또는 판매자가 “공급사 확인 받음” 표시). 확인 주체와 시각 기록 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-10 | fulfillment_runs.state | 발주전송됨 → 송장수령 | 확인 없이 송장 회신(포털 입력·회신 파일·메일). 상품주문과 송장 연결 성공 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-11 | fulfillment_runs.state | 공급사확인 → 송장수령 | 송장 입력. 상품주문과 송장 연결 성공 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-12 | fulfillment_runs.state | 발주전송됨 → 출고중지요청 | 클레임 감지. BR-004 열린 클레임 있음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-13 | fulfillment_runs.state | 공급사확인 → 출고중지요청 | 클레임 감지. BR-004 열린 클레임 있음 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-14 | fulfillment_runs.state | 출고중지요청 → 출고중지됨 | 출고 중지 확인. 공급사가 “출고 안 함” 회신 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-15 | fulfillment_runs.state | 출고중지요청 → 송장수령 | 이미 출고 — 송장 회신. BR-004 송장을 받아도 자동 반영하지 않음 | 2절 CAS/허용전이·tenant + 송장 입력 보존하되 claim guard로 자동 반영 차단 |
| TRN-ORD-16 | fulfillment_runs.state | 발주전송됨 → 공급사불가 | 품절·출고 불가 회신(사유). 사유 입력 필수 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-17 | fulfillment_runs.state | 공급사확인 → 공급사불가 | 확인 뒤 품절 회신(사유). 사유 입력 필수 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-18 | fulfillment_runs.state | 공급사불가 → 발주대기 | 대체 공급처 지정. BR-008 대체 공급처의 다음 차수로 이월 | 2절 CAS/허용전이·tenant + 원 po_line 종료·assignment 교체를 원자 수행 |
| TRN-ORD-19 | fulfillment_runs.state | 공급사불가 → 이행중단 | 판매자가 판매처에서 품절 판매취소를 처리한 것을 조회로 확인. BR-012 sellerOrder는 판매취소를 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-20 | fulfillment_runs.state | 송장수령 → 송장반영중 | 자동 반영 시작. BR-010 송장 검증 통과 AND BR-004 열린 클레임 없음 AND 판매처 상태가 취소 완료가 아님(BR-005 송장 반영 직전 재조회 결과) | 2절 CAS/허용전이·tenant + 검증/최신 관측·portal_locked_at·송장 write Job/outbox |
| TRN-ORD-21 | fulfillment_runs.state | 송장수령 → 송장반영중 | 열린 클레임이 있는 건에서 판매자가 판매처에서 거부 처리한 뒤 “지금 확인”을 누름. BR-004 즉시 조회로 클레임이 거부·종결로 확인됨(확인되지 않으면 보류 유지). BR-012 sellerOrder는 거부를 쓰지 않음 | 2절 CAS/허용전이·tenant + 판매처에서 거부/종결한 조회 증거·portal_locked_at·송장 Job |
| TRN-ORD-22 | fulfillment_runs.state | 송장수령 → 송장오류 | 송장 검증 실패. BR-010 형식·택배사 불일치·다른 상품주문과 중복(합포장은 1단계에서 지원하지 않음, DEC-016) | 2절 CAS/허용전이·tenant + shipment.validation_result·중복 대상, reservation 충돌이면 반영 Job 없음 |
| TRN-ORD-23 | fulfillment_runs.state | 송장오류 → 송장수령 | 송장 수정 입력(또는 판매자 수정). 새 값 입력 | 2절 CAS/허용전이·tenant + 새 shipment revision·예약 교체/재검증 |
| TRN-ORD-24 | fulfillment_runs.state | 송장반영중 → 발송처리완료 | 판매처 재조회로 발송 상태 확인. BR-003 | 2절 CAS/허용전이·tenant + dispatched_confirmed_at·mask_due_at·차수 종료 집계 |
| TRN-ORD-25 | fulfillment_runs.state | 송장반영중 → 반영확인필요 | 쓰기 결과 불명·실패. BR-003 BEH-JOB 결과확인필요 후 실패 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-26 | fulfillment_runs.state | 반영확인필요 → 송장반영중 | 판매처 화면 확인 뒤 “다시 반영”. 판매처에 미반영 확인 | 2절 CAS/허용전이·tenant + 새 write 업무 key가 아닌 같은 효과 확인/attempt 원칙, BR-003 재실행 한도 |
| TRN-ORD-27 | fulfillment_runs.state | 반영확인필요 → 발송처리완료 | 재조회 또는 판매자 확인으로 이미 반영됨 확인. BR-003 판매처 상태가 발송 | 2절 CAS/허용전이·tenant + 원 상태=발송 증거·확인 시각·중복 쓰기 없음 |
| TRN-ORD-28 | fulfillment_runs.state | 출고중지됨 → 이행중단 | 판매처에서 취소 완료 확인. 판매처 상태=취소 완료 | 2절 CAS/허용전이·tenant + order_items 원 상태·관측 시각, 현재 연결/차수/송장 참조 |
| TRN-ORD-29 | fulfillment_runs.state | 출고중지됨 → 발주전송됨 | 고객이 취소 요청 철회. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + 같은 po_line/assignment 유지·출고 재개 전달 사건, 새 발주 금지 |
| TRN-ORD-30 | fulfillment_runs.state | 출고중지요청 → 발주전송됨 | 공급사 회신 전 고객이 취소 요청 철회. BR-004 열린 클레임 없음 | 2절 CAS/허용전이·tenant + 같은 po_line 유지·출고 중지 요청 철회 전달 사건 |
| TRN-ORD-31 | fulfillment_runs.state | 송장수령 → 이행중단 | 판매처에서 이미 취소 완료된 상품주문의 송장 수령. 판매처 상태=취소 완료(판매처 직접·자동 취소 뒤 출고된 경우) | 2절 CAS/허용전이·tenant + loss_risk 사유·immediate_action 긴급 예외, shipment.write 없음 |
| TRN-ORD-32 | fulfillment_runs.state | 발송처리완료 → 수취인가림 | 발송처리 뒤 가림 기간 경과(30일, DEC-024 확정). BR-009 열린 클레임이 없음. 열린 클레임이 있으면 종결 뒤 같은 기간 경과 후 | 2절 CAS/허용전이·tenant + order_recipients PII 제거·masked_at·자산 정리. 직전 이행 상태는 비민감 이력 보존 |
| TRN-ORD-33 | fulfillment_runs.state | 이행중단 → 수취인가림 | 이행중단 뒤 가림 기간 경과(30일, DEC-024 확정). BR-009 열린 클레임이 없음 | 2절 CAS/허용전이·tenant + order_recipients PII 제거·masked_at·자산 정리 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.4 BEH-PO

허용 상태: 차수열림 · 전송전확인 · 검토대기 · 전송중 · 사람확인대기 · 전달실패 · 전달됨 · 무응답 · 확인완료 · 취소됨 · 판매자발송대기 · 방확인대기 · 링크잠김 · 링크만료. 근거: planning `BEH-PO`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-PO-01 | purchase_orders.state | 차수열림 → 전송전확인 | 공급처 마감 시각 도래 또는 판매자 “지금 발주”. BR-008 이번 차수에 발주대기 상품주문 1건 이상 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-02 | purchase_orders.state | 전송전확인 → 검토대기 | 재확인 완료, 공급처 전송 모드=검토 후 전송. BR-005 재조회 완료 AND BR-008 전송 모드 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-03 | purchase_orders.state | 전송전확인 → 전송중 | 재확인 완료, 공급처 전송 모드=자동. BR-005 재조회 완료 AND BR-008 전송 모드 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-04 | purchase_orders.state | 검토대기 → 전송중 | 미리보기 확인 후 “전송”. 같은 차수 전송 요청이 처음(중복 클릭 무시) | 2절 CAS/허용전이·tenant + receipt/send key 유일·freeze 포함 snapshot·전송 Job |
| TRN-PO-05 | purchase_orders.state | 검토대기 → 취소됨 | 이번 차수 전송 취소. 취소 사유 선택 | 2절 CAS/허용전이·tenant + cancel reason·assignment 해제·차수 이력 보존 |
| TRN-PO-06 | purchase_orders.state | 전송중 → 전달됨 | 채널 접수 확인. BR-009 메일 발송 성공·알림 발송 성공·포털 게시·공급사 플랫폼 업로드 결과 확인 중 채널에 맞는 것 | 2절 CAS/허용전이·tenant + delivery confirmation kind/시각·포함 이행 축 동시 변경 |
| TRN-PO-07 | purchase_orders.state | 전송중 → 전달실패 | 채널 오류(메일 반송·알림 실패·업로드 실패). 실패 이유 식별 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-08 | purchase_orders.state | 전달실패 → 전송중 | 대체 채널 선택 또는 재전송. BR-009 공급처에 등록된 다른 채널 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-09 | purchase_orders.state | 전송중 → 사람확인대기 | 공급사 플랫폼 업로드 중 캡챠·인증. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-10 | purchase_orders.state | 사람확인대기 → 전송중 | 본인이 해결 후 “계속”. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-11 | purchase_orders.state | 전달됨 → 확인완료 | 포털에서 “발주 확인”(또는 판매자 수동 표시). 확인 주체·시각 기록 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-12 | purchase_orders.state | 전달됨 → 무응답 | 확인 기한 경과. BR-014 기본값은 DEC-010 | 2절 CAS/허용전이·tenant + confirmation_due_at·공급사 재알림1회·원인 도메인=발주 |
| TRN-PO-13 | purchase_orders.state | 무응답 → 확인완료 | 늦은 확인. 확인 주체·시각 기록 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-14 | purchase_orders.state | 무응답 → 전송중 | 다른 채널로 재전송. BR-009 등록된 다른 채널 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-15 | purchase_orders.state | 전송전확인 → 취소됨 | 재확인 결과 보낼 상품주문 0건. BR-005 전부 클레임 보류 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-16 | purchase_orders.state | 사람확인대기 → 전달실패 | 사람 확인 대기 초과. BR-002 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-17 | purchase_orders.state | 전달실패 → 전달됨 | 발주서 파일을 내려받아 직접 전달 후 “전달함” 표시. 파일 내려받기 기록 존재 | 2절 CAS/허용전이·tenant + file_downloaded_at 필수·confirmed_by/manual 증거 |
| TRN-PO-18 | purchase_orders.state | 전송중 → 판매자발송대기 | 포털 게시 완료. DEC-023 공급처 채널이 카카오톡 공유(판매자 발송) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-19 | purchase_orders.state | 판매자발송대기 → 전달됨 | 카카오 웹훅 수신. 웹훅이 알려 준 방이 기억한 방과 같거나 이 공급처의 첫 발송 — BR-003 예외(웹훅을 전달 확인으로 봄) | 2절 CAS/허용전이·tenant + provider_event_id 멱등·room_fingerprint 비교/최초 기억 |
| TRN-PO-20 | purchase_orders.state | 판매자발송대기 → 방확인대기 | 카카오 웹훅 수신. 웹훅이 알려 준 방이 이 공급처에 기억한 방과 다름 | 2절 CAS/허용전이·tenant + 관측 방 fingerprint·기억 방 불일치 증거 |
| TRN-PO-21 | purchase_orders.state | 방확인대기 → 전달됨 | “이 방이 맞아요” 선택. 판매자 확정 | 2절 CAS/허용전이·tenant + 대표 승인·기억 방 교체·포함 이행 축 변경 |
| TRN-PO-22 | purchase_orders.state | 방확인대기 → 판매자발송대기 | “다시 보낼게요” 선택. 판매자 선택 | 2절 CAS/허용전이·tenant + 다른 방 기록 감사 보존·재전송 대기 |
| TRN-PO-23 | purchase_orders.state | 판매자발송대기 → 전달실패 | 발주 마감 기준 시각 도달. BR-014 기준 시각까지 웹훅 미수신 — 전달 미확인 (카톡 파일 공유 채널은 “보냈어요” 미표시) | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-24 | purchase_orders.state | 방확인대기 → 전달실패 | 발주 마감 기준 시각 도달. BR-014 기준 시각까지 방 확정 없음 | 2절 CAS/허용전이·tenant + po_lines/assignments/exclusions와 delivery_attempts |
| TRN-PO-25 | purchase_orders.state | 전달실패 → 전달됨 | “카톡으로 보냈어요” 직접 표시. 웹훅 미수신(전달 미확인) 상태에서 판매자가 직접 표시 | 2절 CAS/허용전이·tenant + confirmation_kind=seller_unverified·confirmed_by/at |
| TRN-PO-26 | purchase_orders.state | 확인완료 → 링크잠김 | 이 차수의 모든 상품주문이 발송처리완료·이행중단으로 끝남. BR-009 발송처리 뒤에는 링크에서 수정할 수 없다 | 2절 CAS/허용전이·tenant + 마지막 행 종료 computed completed_at·전체 grant.locked_at/expires_at. 행별 잠금은 ORD-20부터 |
| TRN-PO-27 | purchase_orders.state | 링크잠김 → 링크만료 | 링크 만료 기한 도래(발송처리 뒤 7일, DEC-024 확정). BR-009 만료 뒤에는 열람할 수 없다. 클레임 건은 새 링크 | 2절 CAS/허용전이·tenant + grant 만료·접근 거부. 회수 grant는 별도로 claim 종결+7일 |
| TRN-PO-28 | purchase_orders.state | 전송중 → 판매자발송대기 | 공급처 양식 엑셀 생성 완료(실행기). DEC-029 공급처 채널이 카카오톡 파일 공유이고 Mac 실행기가 켜져 있음. 파일은 공급처가 준 양식 그대로 그 공급처 발주분만 | 2절 CAS/허용전이·tenant + 공급처 양식 revision·local_temp_ref·file membership, 서버 PII 파일 자동 복제 안 함 |
| TRN-PO-29 | purchase_orders.state | 판매자발송대기 → 전달됨 | 공유 창에서 보낸 뒤 “보냈어요” 누름. 카카오톡 파일 공유 채널은 보낸 방을 알 수 없어 판매자 표시를 전달 확인으로 봄(BR-003 예외) | 2절 CAS/허용전이·tenant + confirmation_kind=seller_file_share·confirmed_by/at·임시 파일 deleted_at |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.5 BEH-CANCEL

허용 상태: 감지됨 · 판매자전달대기 · 출고확인중 · 판매자확인필요 · 판매처처리가능 · 출고됨 · 취소완료 · 취소거부됨 · 고객철회됨 · 출고후취소확인. 근거: planning `BEH-CANCEL`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-CAN-01 | claims.cancel_state | 감지됨 → 취소완료 | 판매처 상태가 이미 취소 완료(고객 즉시 취소). 판매처 상태=취소 완료 AND 발주 전송 전 | 2절 CAS/허용전이·tenant + 판매처 취소 원 상태·closed_at·이행중단·assignment 제외 |
| TRN-CAN-02 | claims.cancel_state | 감지됨 → 판매처처리가능 | 아직 발주 전송 전. BR-004 이행 축을 발주보류로 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-03 | claims.cancel_state | 감지됨 → 출고확인중 | 이미 발주 전송됨. BR-004 이행 축을 출고중지요청으로 AND 공급처 채널이 카톡 엑셀 공유가 아님(카톡 공급처는 TRN-CAN-23) | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-04 | claims.cancel_state | 출고확인중 → 판매처처리가능 | 출고 중지 확인. 공급사 회신 기록 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-05 | claims.cancel_state | 출고확인중 → 출고됨 | 이미 출고(송장 함께 회신). 송장 입력 필수 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-06 | claims.cancel_state | 출고확인중 → 판매자확인필요 | 공급사 응답 기한 초과. BR-014 판매처 클레임 처리 기한을 고려한 기한. 판매처에서 이미 취소 완료된 건(토스쇼핑 상품준비중 즉시 취소)은 클레임 처리 기한이 없으므로 DEC-017의 판매처 발송 기한 당일 15시를 긴급 기준으로 쓴다(공급처가 당일 출고하기 전 확인) | 2절 CAS/허용전이·tenant + 응답 기한, 취소완료로 claim 기한 없으면 발송기한 당일15시 urgent_at |
| TRN-CAN-07 | claims.cancel_state | 판매자확인필요 → 판매처처리가능 | 공급사와 직접 확인 — “출고 중지됨” 표시. 확인 방법 메모 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-08 | claims.cancel_state | 판매자확인필요 → 출고됨 | “이미 출고” 표시와 송장 입력. 송장 입력 필수 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-09 | claims.cancel_state | 판매처처리가능 → 취소완료 | 판매자가 판매처에서 취소를 승인한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인. 판매처 상태=취소 완료 | 2절 CAS/허용전이·tenant + external 관측·closed_at·이행중단 |
| TRN-CAN-10 | claims.cancel_state | 출고됨 → 취소거부됨 | 판매자가 판매처에서 취소를 거부한 것을 조회로 확인. BR-012 sellerOrder는 거부를 쓰지 않고 판매처 값을 조회로만 확인. 판매처에서 클레임이 거부·종결됨 | 2절 CAS/허용전이·tenant + external 관측·closed_at·이행/송장 보류 재검사 |
| TRN-CAN-17 | claims.cancel_state | 감지됨 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-18 | claims.cancel_state | 판매처처리가능 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + closed_at·assignment 다음 차수, 전송 뒤 재출고 경로는 별도 |
| TRN-CAN-19 | claims.cancel_state | 출고확인중 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-20 | claims.cancel_state | 감지됨 → 출고확인중 | 판매처에서 이미 취소 완료됐으나 발주는 전송됨(판매처 직접·자동 취소). BR-004 판매처 상태=취소 완료 AND 발주 전송됨 | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-21 | claims.cancel_state | 출고확인중 → 취소완료 | 출고 중지 확인. 판매처 상태가 이미 취소 완료(판매처 쓰기 불필요) | 2절 CAS/허용전이·tenant + external_status_raw·observed_at·공급사 회신/전달 사실 |
| TRN-CAN-22 | claims.cancel_state | 출고됨 → 출고후취소확인 | 반송·회수를 직접 처리했다고 표시. BR-012 판매처 상태가 이미 취소 완료라 거부 불가, 판매자만 표시 | 2절 CAS/허용전이·tenant + 대표의 반송/회수 처리 사실·loss_risk 기록, 판매처 쓰기 없음 |
| TRN-CAN-23 | claims.cancel_state | 감지됨 → 판매자전달대기 | 이미 발주 전송됨, 공급처 채널이 카톡 엑셀 공유. DEC-030 BR-004 이행 축을 출고중지요청으로. 요청 문구에는 수취인 정보 없음(BR-009) | 2절 CAS/허용전이·tenant + PII 없는 요청 문구·전달대기 exception, 이행 출고중지요청 |
| TRN-CAN-24 | claims.cancel_state | 판매자전달대기 → 출고확인중 | 공유 창으로 보낸 뒤 “보냈어요”. DEC-030 보낸 방은 시스템이 알 수 없어 판매자 표시로 기록 | 2절 CAS/허용전이·tenant + seller 표시 actor/시각·delivery_attempt, 방 자동 관측 없음 |
| TRN-CAN-25 | claims.cancel_state | 출고확인중 → 판매처처리가능 | 공급처가 카톡으로 “중지함” 답 — 판매자가 기록. DEC-030 카톡 엑셀 공유 공급처. 공급처 답은 카톡으로 와 판매자만 볼 수 있음 | 2절 CAS/허용전이·tenant + supplier_replies.source=seller_recorded·표시 주체 |
| TRN-CAN-26 | claims.cancel_state | 출고확인중 → 출고됨 | 공급처가 카톡으로 “이미 출고” 답 — 판매자가 기록하고 송장 입력. DEC-030 송장 입력 필수 | 2절 CAS/허용전이·tenant + seller_recorded reply·shipment 필수·이행 송장수령 |
| TRN-CAN-27 | claims.cancel_state | 판매자전달대기 → 판매자확인필요 | “보냈어요” 없이 기한 초과. BR-014 판매처 클레임 처리 기한을 고려한 기한(긴급 기준 값은 DEC-017) | 2절 CAS/허용전이·tenant + 원인 도메인=취소, category=클레임 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.6 BEH-RETURN

허용 상태: 접수감지 · 판매자회수안내대기 · 회수진행 · 검수대기 · 판매처처리대기 · 재발송대기 · 처리완료 · 거부완료 · 고객철회됨. 근거: planning `BEH-RETURN`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-RET-01 | claims.return_state | 접수감지 → 회수진행 | 판매처 회수 접수 확인(자동 수거 또는 판매자 수거 지시). BR-009 공급사에 회수 예정 알림(상품·수량·사유·회수 송장) AND 공급처 채널이 카톡 엑셀 공유가 아님(카톡 공급처는 TRN-RET-17) | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-02 | claims.return_state | 회수진행 → 검수대기 | 회수 도착 표시(또는 회수 송장 배송완료 감지). 도착 기록 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-03 | claims.return_state | 검수대기 → 판매처처리대기 | 검수 결과 회신(정상·이상, 사진). 결과 필수, 이상이면 사진 필수 | 2절 CAS/허용전이·tenant + 검수 결과·이상이면 photo_asset_id 필수·PC 알림 사건 |
| TRN-RET-04 | claims.return_state | 회수진행 → 판매처처리대기 | 회수 기한 초과. BR-014 판매처 클레임 처리 기한 고려 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-05 | claims.return_state | 판매처처리대기 → 처리완료 | 판매자가 판매처에서 반품을 승인·완료한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + external 관측·closed_at·PII/회수링크 정리 시각 재산정 |
| TRN-RET-06 | claims.return_state | 판매처처리대기 → 재발송대기 | 판매자가 판매처에서 교환을 승인한 것을 조회로 확인. BR-012 sellerOrder는 승인을 쓰지 않고 판매처 값을 조회로만 확인 | 2절 CAS/허용전이·tenant + claim 잠금·replacement 유일성·외부 원본 연결 대조 후 새 이행/발주 하나 |
| TRN-RET-07 | claims.return_state | 재발송대기 → 처리완료 | 재발송 송장 수령·검증을 통과하고 판매자가 판매처에서 재배송 송장을 입력한 것을 조회로 확인. BR-010 송장 검증 통과(재배송 송장은 판매자가 판매처에 입력하도록 화면에 보여 줌), BR-012 판매처 값으로만 확인 | 2절 CAS/허용전이·tenant + 재배송 송장 검증·판매자의 판매처 입력을 조회 확인·closed_at, 자동 교환 송장 쓰기 없음 |
| TRN-RET-08 | claims.return_state | 재발송대기 → 판매처처리대기 | 교환 재고 없음 회신. 사유 필수 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-09 | claims.return_state | 판매처처리대기 → 거부완료 | 판매자가 판매처에서 반품·교환을 거부한 것을 조회로 확인. BR-012 sellerOrder는 거부를 쓰지 않고 판매처 값을 조회로만 확인. 거부 사유·증빙은 판매자가 판매처에 직접 첨부 | 2절 CAS/허용전이·tenant + 외부 거부 관측·closed_at·공급사 통지 |
| TRN-RET-15 | claims.return_state | 접수감지 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-16 | claims.return_state | 회수진행 → 고객철회됨 | 판매처에서 고객 철회 감지. 판매처 상태=철회 | 2절 CAS/허용전이·tenant + 회수·검수 회신·사진 참조·external_status_raw/closed_at |
| TRN-RET-17 | claims.return_state | 접수감지 → 판매자회수안내대기 | 판매처 회수 접수 확인, 공급처 채널이 카톡 엑셀 공유. DEC-030 범위 확장. 회수 안내 문구(상점명·주문번호·상품·수량·사유·회수 송장)에 수취인 정보 없음(BR-009) | 2절 CAS/허용전이·tenant + PII 없는 안내·대표 전달대기·별도 회수 grant |
| TRN-RET-18 | claims.return_state | 판매자회수안내대기 → 회수진행 | 공유 창으로 보낸 뒤 “보냈어요”. DEC-030 보낸 방은 시스템이 알 수 없어 판매자 표시로 기록 | 2절 CAS/허용전이·tenant + seller 표시 actor/시각·delivery_attempt |
| TRN-RET-19 | claims.return_state | 회수진행 → 판매처처리대기 | 공급처가 카톡으로 도착·검수 결과(정상·이상, 사진)를 답함 — 판매자가 기록. DEC-030 공급처 답은 카톡으로 와 판매자만 볼 수 있음. 이상이면 사진 첨부 필수 | 2절 CAS/허용전이·tenant + seller_recorded 검수 결과·이상 사진 필수 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.7 BEH-EXC

허용 상태: 열림 · 긴급 · 담당중 · 미룸 · 해결됨 · 자동해소됨. 근거: planning `BEH-EXC`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-EXC-01 | exceptions.state | 열림 → 담당중 | 예외를 열어 처리 시작. 열람자 기록 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-02 | exceptions.state | 담당중 → 해결됨 | 조치 완료. BR-014 원인 상태가 실제로 해소됨을 시스템이 재검증 | 2절 CAS/허용전이·tenant + 원인 재검증 결과·resolved_at·재개 Job/이력 원자 |
| TRN-EXC-03 | exceptions.state | 담당중 → 열림 | 재검증 실패. BR-014 원인 미해소 | 2절 CAS/허용전이·tenant + 재검증 거절 사유·자동 해결 기록 없음 |
| TRN-EXC-04 | exceptions.state | 열림 → 자동해소됨 | 원인 해소 감지(다음 수집 성공·공급사 확인 도착 등). 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-05 | exceptions.state | 열림 → 긴급 | 처리 기한 임박. BR-014 기한 전 기준 시간 도달 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-06 | exceptions.state | 긴급 → 담당중 | 예외를 열어 처리 시작. 열람자 기록 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-07 | exceptions.state | 긴급 → 자동해소됨 | 원인 해소 감지. 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-08 | exceptions.state | 열림 → 미룸 | 지정 시각까지 미루기. BR-014 긴급 기준 시각 이전으로만 미룰 수 있음 | 2절 CAS/허용전이·tenant + snoozed_until<urgent_at 강제 |
| TRN-EXC-09 | exceptions.state | 미룸 → 열림 | 지정 시각 도래. 원인 미해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-10 | exceptions.state | 미룸 → 긴급 | 미룬 사이 처리 기한 임박. BR-014 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |
| TRN-EXC-11 | exceptions.state | 미룸 → 자동해소됨 | 원인 해소 감지. 원인 상태 해소 | 2절 CAS/허용전이·tenant + cause_domain·category·due_at·urgent_at·담당/재검증 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.8 BEH-INTAKE

허용 상태: 접수됨 · 확인필요 · 결제대기 · 등록됨 · 폐기됨. 근거: planning `BEH-INTAKE`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-INT-01 | intakes.state | 접수됨 → 확인필요 | 주문서 링크 제출 또는 대화 붙여넣기 해석 초안 생성. BR-013 해석 결과는 초안이며 필드별로 확인 필요 표시. 규칙이 먼저 풀고 AI 보조는 판매자 구독 AI가 연결된 경우 BR-015 범위에서만. AI 미연결·구독 한도 소진·AI 실패면 규칙 결과만 두고 빈 칸 강조 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-02 | intakes.state | 확인필요 → 결제대기 | 항목 확인 후 저장(결제 미확인). 상품·옵션·수량·수취인 필수 항목 확인 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-03 | intakes.state | 결제대기 → 등록됨 | 결제 확인 표시. BR-013 판매자 확인 후에만 등록 | 2절 CAS/허용전이·tenant + 결제/확인·orders/items/이행 생성·registered_order_id·outbox 원자 |
| TRN-INT-04 | intakes.state | 확인필요 → 등록됨 | 항목과 결제를 함께 확인. BR-013 | 2절 CAS/허용전이·tenant + 확인/결제·등록 주문 유일성·orders/items/이행 원자 |
| TRN-INT-05 | intakes.state | 확인필요 → 폐기됨 | 중복·장난 주문 폐기. 폐기 사유 선택 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-06 | intakes.state | 결제대기 → 폐기됨 | 판매자가 정한 입금 기한 초과. 판매자 설정 기한 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-07 | intakes.state | 접수됨 → 결제대기 | 판매자가 상품 줄의 “주문 추가”(기본 입구, 상품·판매 옵션·판매처 가격이 미리 채워짐) 또는 웹 직접 입력·범용 엑셀로 넣은 주문이 필수 항목 검증을 통과(결제 확인 안 됨). BR-013 입력자가 판매자이므로 판매자 확인으로 본다. 결제는 확인 전 | 2절 CAS/허용전이·tenant + intake_lines 오류/확신도·판매자 확인·결제 확인 |
| TRN-INT-08 | intakes.state | 접수됨 → 등록됨 | 상품 줄 “주문 추가”·직접 입력·엑셀 주문이 필수 항목 검증을 통과하고 “결제 확인됨”으로 표시됨. BR-013 판매자 확인(입력)과 결제 확인이 모두 있음 | 2절 CAS/허용전이·tenant + 행별 필수 검증·확인/결제·orders/items/이행 원자 |
| TRN-INT-09 | intakes.state | 접수됨 → 확인필요 | 직접 입력·엑셀 행에 필수 항목 누락·형식 오류. BR-013 오류 행은 등록하지 않고 행별 이유를 표시, 통과한 행만 위 경로로 진행 | 2절 CAS/허용전이·tenant + row/field별 오류·해당 행 주문 생성 금지·통과 행 독립 처리 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.9 BEH-MAP

허용 상태: 발견됨 · 제안있음 · 연결됨 · 재확인필요. 근거: planning `BEH-MAP`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-MAP-01 | sales_listings.mapping_state | 발견됨 → 제안있음 | 새 판매처 상품·옵션이 목록에 올라온 뒤 비슷한 후보를 찾음. BR-007 이름·옵션·가격이 비슷한 연결된 항목이나 내 상품 후보가 있음. 제안만 하고 자동 연결하지 않음. 후보 찾기에 AI를 쓰면 BR-015를 따름 | 2절 CAS/허용전이·tenant + mapping_rules 승인 판/원문키·mapping_proposals 거절 기록 |
| TRN-MAP-02 | sales_listings.mapping_state | 발견됨 → 연결됨 | 묶기 화면에서 내 상품(SKU)·수량·공급처를 지정(새 내 상품 만들기 포함). BR-007 지정 완료. 같은 (판매처·상품 ID·옵션)만 앞으로 자동 적용 | 2절 CAS/허용전이·tenant + 규칙 승인 판·원문 키·옵션 SKU/공급처/스케줄 줄 단위 원자 저장 |
| TRN-MAP-03 | sales_listings.mapping_state | 제안있음 → 연결됨 | 제안 수락(수정해서 수락 가능). BR-007 판매자 확인 뒤에만 연결 | 2절 CAS/허용전이·tenant + proposal.accepted·규칙 승인 판·동일 원문 대기 주문 재평가 |
| TRN-MAP-04 | sales_listings.mapping_state | 제안있음 → 발견됨 | 제안 거절. BR-007 거절한 제안은 같은 후보로 다시 제안하지 않음 | 2절 CAS/허용전이·tenant + proposal.rejected_at·동일 후보 identity 보존 |
| TRN-MAP-05 | sales_listings.mapping_state | 연결됨 → 재확인필요 | 판매처에서 같은 상품 ID의 상품명·옵션 문자열이 바뀌거나 상품이 삭제·판매중지됨, 또는 연결된 내 상품이 삭제됨. BR-007 바뀐 문자열은 자동 적용하지 않음 | 2절 CAS/허용전이·tenant + 관측 원문·외부 option ID·규칙 invalidation, 이미 발주한 snapshot 불변 |
| TRN-MAP-06 | sales_listings.mapping_state | 재확인필요 → 연결됨 | 그대로 유지하거나 수정해 확인. BR-007 판매자 확인 | 2절 CAS/허용전이·tenant + 새 원문 exact rule 승인 판 |
| TRN-MAP-07 | sales_listings.mapping_state | 연결됨 → 발견됨 | 연결 해제. BR-007 해제 이력 보존 | 2절 CAS/허용전이·tenant + 규칙 retired_at·해제 이력·과거 주문 연결 유지 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.10 BEH-AI

허용 상태: 대기 · 제안도착 · 반영됨 · 폐기됨 · 만료. 근거: planning `BEH-AI`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-AI-01 | ai_tasks.state | 대기 → 제안도착 | 판매자가 누른 "AI로 채우기" 또는 판매자가 실행기에서 켠 예약 시각에 실행기가 일감(전화·주소를 가린 입력)을 받아 판매자 PC의 공식 AI 프로그램을 도구 없이 띄워 칸을 채우고(또는 판매자가 자기 AI 프로그램에서 실행기 도구로 처리), 결과를 제출해 서버의 스키마·값 범위 검증을 통과. BR-015 판매자가 시작하거나 켠 실행에서만 일어나고 결과는 제안. 서버는 AI 제공사를 호출하지 않고 실행 시점·지시문을 정하지 않음(DEC-025) | 2절 CAS/허용전이·tenant + 검증 통과 제출·제안 본문/출처·업무 자동 확정 없음 |
| TRN-AI-02 | ai_tasks.state | 대기 → 대기 | 제출된 결과가 스키마·값 범위(존재하는 상품·옵션 ID, 양수 수량) 검증에 실패. BR-015 검증 실패는 반영하지 않는다. 실행기가 검증 오류를 붙여 1회만 다시 부르고, 서버 검증 실패는 거절 사유를 돌려준다 | 2절 CAS/허용전이·tenant + state/version 자기전이·거절 code/가린 오류·원문 거절 payload 미보관 |
| TRN-AI-03 | ai_tasks.state | 제안도착 → 반영됨 | 판매자가 제안을 확인·수정해 받아들임. BR-015 사람이 확인해야 반영. BR-013·BR-007의 판매자 확인 규칙을 그대로 따름 | 2절 CAS/허용전이·tenant + applied_by/at·연결 또는 초안 확인 transaction, 실제 주문은 BR-013 검사 |
| TRN-AI-04 | ai_tasks.state | 제안도착 → 폐기됨 | 판매자가 제안을 버림. BR-015 제안은 언제든 버릴 수 있음 | 2절 CAS/허용전이·tenant + ai_submissions 검증 결과·제안·출처·만료 |
| TRN-AI-05 | ai_tasks.state | 대기 → 만료 | 일감이 7일 안에 처리되지 않음(판매자가 AI로 채우기를 누르지 않음·예약 꺼짐·PC 꺼짐·AI 실패 지속). BR-015 AI가 없어도 흐름은 막지 않는다 | 2절 CAS/허용전이·tenant + 본문/결과 제거·만료 tombstone·outbox에는 비민감 ID만 |
| TRN-AI-06 | ai_tasks.state | 제안도착 → 만료 | 제안이 7일 안에 확인되지 않음. BR-015 AI가 없어도 흐름은 막지 않는다 | 2절 CAS/허용전이·tenant + 제안 본문 제거·만료 tombstone |
| TRN-AI-07 | ai_tasks.state | 대기 → 대기 | AI 프로그램 없음·로그인 만료·판매자 구독 한도 소진·하루 상한 도달·스키마 검증 2번 실패를 실행기가 보고. BR-015 실행기는 로그인을 대신하거나 다른 과금 경로로 넘어가지 않는다. 그 묶음은 멈추고 다음 판매자 실행(버튼·예약)까지 재시도하지 않는다(DEC-025) | 2절 CAS/허용전이·tenant + 자기전이·실행기 failure code 기록, 새 자동 AI Job 없음 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.11 BEH-PRODUCT

허용 상태: 상품목록 · 상품상세 · 판매옵션상세 · 연결필요목록. 근거: planning `BEH-PRODUCT`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-PRD-01 | 클라이언트 view_context | 상품목록 → 상품상세 | 판매 옵션이 둘 이상인 상품을 누름. BR-017 상품에 속한 판매 옵션이 둘 이상 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-02 | 클라이언트 view_context | 상품목록 → 판매옵션상세 | 판매 옵션이 하나인 상품을 누름. BR-017 판매 옵션이 하나 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-03 | 클라이언트 view_context | 상품상세 → 판매옵션상세 | 판매 옵션을 누름. BR-017 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-04 | 클라이언트 view_context | 판매옵션상세 → 상품상세 | 뒤로. BR-017 판매 옵션이 둘 이상 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-05 | 클라이언트 view_context | 상품상세 → 상품목록 | 뒤로. BR-017 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-06 | 클라이언트 view_context | 판매옵션상세 → 상품목록 | 뒤로. BR-017 판매 옵션이 하나 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-07 | 클라이언트 view_context | 상품목록 → 상품목록 | 기간·판매처 거르기·공급처로 묶어 보기를 바꿈. BR-017 바꿔도 줄의 단위는 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-08 | 클라이언트 view_context | 상품목록 → 연결필요목록 | “연결 필요”를 누름. BR-017 상품에 연결 안 된 판매처 상품·주문이 있음(BR-007) | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-09 | 클라이언트 view_context | 연결필요목록 → 상품목록 | 연결(BEH-MAP)을 마치거나 뒤로. BR-017 연결은 판매자가 확인한 것만(BR-007) | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-10 | 클라이언트 view_context | 상품목록 → 판매옵션상세 | 할 일 줄(취소 요청·발송 기한 등)을 누름. BR-017 할 일은 상품·판매 옵션 이름으로 시작 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-11 | option_cost_versions (화면 state는 그대로) | 판매옵션상세 → 판매옵션상세 | 공급가를 적거나 고침. BR-018 0 이상의 원 단위 금액 | 2절 CAS/허용전이·tenant + option_cost_versions 새 유효판·actor/시각 저장(0원 허용, NULL과 구분) |
| TRN-PRD-12 | 클라이언트 view_context | 판매옵션상세 → 판매옵션상세 | 음수·글자 등 잘못된 공급가를 저장. BR-018 저장할 수 없는 값 | DB 변경 없음. 음수/비숫자 입력은 오류 응답·UI 입력값 유지 |
| TRN-PRD-13 | 클라이언트 view_context | 상품상세 → 상품상세 | 왼쪽 목록에서 다른 상품을 누름. BR-017 판매 옵션이 둘 이상인 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |
| TRN-PRD-14 | 클라이언트 view_context | 판매옵션상세 → 상품상세 | 왼쪽 목록에서 다른 상품을 누름. BR-017 판매 옵션이 둘 이상인 상품 | 선택 상품/옵션·기간·필터·목록 cursor/위치. 업무 상태 DB 쓰기 없음 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.

### 5.12 BEH-DEVICE

허용 상태: 미등록 · 등록대기 · 연결됨 · 꺼짐 · 업데이트필요 · 회수됨. 근거: planning `BEH-DEVICE`.

| 전이 ID·근거 | 저장 열 | 허용 from → to | 사건·전제(원장) | 부수 저장·DB guard |
| --- | --- | --- | --- | --- | --- |
| TRN-DEV-01 | runner_registrations.state | 미등록 → 등록대기 | 웹 “실행기 연결”에서 등록 코드 받기. 대표(소유자)만. 코드는 1회용·10분 유효 | 2절 CAS/허용전이·tenant + 등록대기·code_hash/issued/expires(10분), 기존 미사용 코드 무효 |
| TRN-DEV-02 | runner_registrations.state + runner_devices.state | 등록대기 → 연결됨 | 실행기에 등록 코드 입력. 코드가 유효하고 아직 쓰이지 않음. 1단계는 판매자당 실행기 한 대 — 이미 연결된 기기가 있으면 대표가 “이전 기기 연결을 끊어요”를 확인 | 2절 CAS/허용전이·tenant + 등록 코드 소모·기기 public_key 저장·판매자당 미회수 기기1개·이전 기기 회수 transaction |
| TRN-DEV-03 | runner_registrations.state | 등록대기 → 미등록 | 등록 코드 10분 경과. 코드 미사용 | 2절 CAS/허용전이·tenant + 만료 code_hash 폐기·등록미완료 상태, 기기 행 생성 없음 |
| TRN-DEV-04 | runner_devices.state | 연결됨 → 꺼짐 | 하트비트가 기술 설계의 기준 시간 동안 없음. — | 2절 CAS/허용전이·tenant + heartbeat_at으로 꺼짐 판정·PC 작업 영향 수/에이전트대기 |
| TRN-DEV-05 | runner_devices.state | 꺼짐 → 연결됨 | 하트비트 재개. 기기 키 유효·최소 버전 이상 | 2절 CAS/허용전이·tenant + 유효 key generation·최소버전 검사·대기 작업 재개 |
| TRN-DEV-06 | runner_devices.state | 연결됨 → 업데이트필요 | 실행기 버전이 서버가 정한 최소 버전보다 낮음(접속 때 또는 최소 버전 상향 때). 진행 중인 한 건은 마침 | 2절 CAS/허용전이·tenant + min_version_seen·새 lease 금지, 현재 한 건과 확인 조회까지 종료 |
| TRN-DEV-07 | runner_devices.state | 연결됨 → 회수됨 | 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만. 진행 중 쓰기 작업이 있으면 확인 조회(BR-003)까지 마친 뒤 | 2절 CAS/허용전이·tenant + revoke_requested_at·진행 쓰기 확인 조회 종료 후 revoked_at/key_generation 회수 |
| TRN-DEV-08 | runner_devices.state | 업데이트필요 → 연결됨 | 업데이트 뒤 접속. 최소 버전 이상 | 2절 CAS/허용전이·tenant + app_version 갱신·새 lease 허용 |
| TRN-DEV-09 | runner_devices.state | 꺼짐 → 회수됨 | 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만 | 2절 CAS/허용전이·tenant + revoked_at/key_generation 회수·다음 접속 거부 |
| TRN-DEV-10 | runner_devices.state | 업데이트필요 → 회수됨 | 기기 목록 “연결 끊기” 또는 새 기기 등록. 대표만 | 2절 CAS/허용전이·tenant + revoked_at/key_generation 회수·새 등록코드 필요 |
| TRN-DEV-11 | runner_devices.state | 꺼짐 → 업데이트필요 | 꺼져 있던 실행기가 다시 접속했는데 버전이 최소 버전보다 낮음. — | 2절 CAS/허용전이·tenant + runner_registrations 코드 상태·기기 키 세대·하트비트·버전·회수 |

부작용의 원문은 [SERVICE_SPEC 부록 A](../SERVICE_SPEC.md)와 원장 해당 전이 ID다. 3·4·6절의 관계/불변식과 같은 transaction으로 반영한다.


## 6. 경합·멱등·외부 쓰기와 복구

| ID | DB 구조·트랜잭션 경계 | BE/API·실행기의 책임 | 근거 ID |
| --- | --- | --- | --- |
| DB-TX-01 | command_receipts UNIQUE → 현재 상태/버전 검사 → 업무 변경+state_events+jobs+outbox_events+접수 결과를 같은 transaction으로 commit | 같은 멱등키 재요청은 기존 결과, digest가 다르면 충돌. PII 응답은 복제 저장하지 않고 결과 참조 | BR-003·013·TRN-PO-04·EVT-* |
| DB-TX-02 | 동일 Postgres 영속 jobs를 짧은 `FOR UPDATE SKIP LOCKED`로 선점, account_leases generation과 기기 실행 슬롯을 함께 획득 | 외부 API/브라우저 실행 중 DB transaction·행 잠금을 계속 잡지 않음. dequeue만 SKIP LOCKED, 업무 조회에는 사용하지 않음 | BR-006·016·ADR-0003 §3·R13·R20 |
| DB-TX-03 | 결과 반영은 `(seller,job,lease_owner,generation,lease_expires_at>DB now,state)` 및 기기 키 generation 유효성 검사 후 CAS | 만료·회수·옛 세대 결과 거부. 성공/부분성공을 대상별로 기록하고 모호한 쓰기는 결과확인필요 | BR-003·TRN-JOB-15~18·BEH-DEVICE |
| DB-TX-04 | lease 만료가 외부 작업 종료 증거는 아님. `external_write_uncertain=true`인 계정에는 새 쓰기를 주지 않음 | 늦은 실행기의 외부 요청을 DB fencing만으로 취소할 수 없음. 정지/회수 확인·외부 재조회 후 재개. 외부 시스템의 exactly-once를 보장한다고 쓰지 않음 | BR-003·DEC-012·R13·R15 |
| DB-TX-05 | 송장 업무 key=`fulfillment_id+shipment_revision+operation_kind`. 동일 효과의 자동 미반영 재실행도 같은 key에 attempt 추가 | 미반영 확실할 때 confirmed_absent_retry_count<=1. 새 key로 예산 초기화 금지. 새 송장 수정은 새 revision이며 재조회 필요 | BR-003·010·TRN-JOB-17·TRN-ORD-26 |
| DB-TX-06 | 차수 전송 시 assignment·line·주문/클레임 최신 상태·버전을 잠금/검사, freeze+delivery job+이력을 원자 확정 | 외부 전달 전 재조회와 freeze 후 외부 전송 사이 취소 경합은 완전히 없앨 수 없음. 뒤늦은 취소는 출고 중지/긴급 경로로 처리 | BR-004·005·008 |
| DB-TX-07 | 포털 회신 grant+line 소속·locked_at·expires_at·client UUID 검사와 회신/이행 변경/outbox를 원자 처리 | 동일 UUID 다른 payload 거부. 사진 업로드는 완료 참조만, 미완료 객체는 정리 대상. 완료한 상품주문은 공급사 수정 거부 | BR-009·BEH-PO r7·FR-014 |
| DB-TX-08 | outbox는 commit된 event만 발행, event/topic 유일. notification 수신자별 유일성과 전달 cursor로 재연결 복구 | 중복 발행/소비를 허용하고 event ID로 중복 효과 억제. 판매자 read_at은 전달 성공과 다름 | DEC-017·FR-011·EVT-007·008 |
| DB-TX-09 | 수집 checkpoint는 operation별. 전체 페이지와 해당 범위 저장 성공 후 last_complete_until 이동 | 토스 날짜 필터 미확인 때문에 watermark만으로 변경 감지를 완료 처리하지 않음. 열린 주문 재조회·31일 창 분할·부분 실패 이어받기 | BR-006·TOSS_AND_PRODUCT_SYNC §1 |

송장번호 key는 앞자리 0을 보존하고 허용한 구분기호만 정규화한다. 같은 번호를 carrier 차이로 우회하지 않는다. 확정 송장의 중복 방지 예약은 발송이 끝났다는 이유로 자동 삭제하지 않으며, 잘못된 송장 교체/무효화는 검사 사실과 actor를 남긴다. 과거 번호 재사용의 허용 기간은 아직 정의되지 않았으므로 임의 TTL을 만들지 않는다.

정상 상태의 UNIQUE/FK/CHECK/RLS 보장은 DB 소유다. 행 잠금 순서·deadlock/serialization retry·업무 idempotency·외부 호출·재조회·outbox 발행 코드는 풀스택 소유다. 전이 제약이 있어도 서비스가 서로 다른 transaction으로 나누면 원자성이 깨지므로, 통합 시험은 DB author와 풀스택이 함께 검증한다.

## 7. 조회 패턴과 인덱스 제안

아래는 실제 query shape를 위한 **후보**이며 성능 통과 판정이 아니다. tenant를 첫 경계로 하고 동순위에는 id로 안정 정렬한다. 상태 정렬의 순위는 코드/명시 식이며 상태 문자열 사전순에 기대지 않는다. 순위가 바뀌면 keyset cursor의 판을 바꾼다.

| 조회 ID·사용처 | 조건·정렬·페이지 | 후보 인덱스 / 원천 | 근거 ID |
| --- | --- | --- | --- |
| Q01 왼쪽 상품 색인·상품 홈 | seller, 활성상품, 검색/판매처/공급처, 긴급 먼저·상품명·id, keyset | products(seller_id,retired_at,name,id), sale_options(seller_id,product_id,id), exception_targets의 item→product JOIN. 임의 부분검색은 측정 뒤 별도 결정 | SCR-13·DEC-034·BR-017 |
| Q02 상품→옵션→판매처 판매 | seller+product/option, source, 마지막 관측 | sale_options(seller_id,product_id,id), mapping_rules(seller_id,sale_option_id) 활성 부분, listings(seller_id,sales_source_id,id) | FR-016·DR-015 |
| Q03 연결 필요·옵션명 변경 | seller,mapping_state,observed_at,id / exact rule lookup | listings(seller_id,mapping_state,observed_at,id), 활성 rule의 exact 업무 UNIQUE. raw 정확 비교와 유사검색 별개 | BR-007·SCR-05 |
| Q04 기간 판매 금액·취소/반품 | seller+paid_at 범위, product/option/source JOIN | orders(seller_id,paid_at,id), items(seller_id,order_id,id), items(seller_id,sale_option_id,order_id). 교환제외·미상 개수 파생 | BR-018·SCR-01·13 |
| Q05 통합 주문함·오늘 기한 | seller,source,이행상태/클레임,dispatch_due_at,id | items(seller_id,dispatch_due_at,id), fulfillment(seller_id,state,order_item_id), claims(seller_id,order_item_id,closed_at). 조합별 실행계획 비교 | SCR-02·FR-003 |
| Q06 차수 준비·상세 | seller,supplier,scheduled_at,state / batch별 lines·exclusions | batch(seller_id,supplier_id,scheduled_at) UNIQUE, lines(seller_id,batch_id,id), exclusions(seller_id,batch_id,reason) | SCR-06·BR-008 |
| Q07 취소·반품 진행/할 일/종료 | seller,kind,closed_at,deadline_at,id | claims(seller_id,kind,closed_at,deadline_at,id), replies(seller_id,claim_id,recorded_at,id) | SCR-08·BEH-CANCEL·RETURN |
| Q08 예외 종류 칸·긴급 띠 | seller,열린 상태/category,urgent_at/due_at,id | exceptions(seller_id,category,urgent_at,due_at,id) 열린 부분, exceptions(seller_id,urgent_at,id) 긴급 부분. 원인 UNIQUE 별도 | BR-014·BEH-EXC |
| Q09 송장 중복 검증 | seller+tracking_number_key, carrier 보조 | shipments(seller_id,tracking_number_key), shipments(seller_id,carrier_code,tracking_number_key), reservation UNIQUE | BR-010·DEC-016 |
| Q10 Job 선점·기한·실행 이력 | available_at<=now,예약/재시도, 실행 scope, id keyset | jobs(available_at,id) 대기 부분, jobs(seller_id,deadline_at,id) 미완료 부분; attempts(seller_id,job_id,sequence) | DR-010·BR-006·016 |
| Q11 AI 대기·만료 / 접수 대기 | seller,state,expires/payment_due_at,id | ai_tasks(seller_id,state,expires_at,id), intakes(seller_id,state,payment_due_at,id) | BR-013·015 |
| Q12 포털 인증·회신 재전송 | token_hash, scope, 회신 UUID | grants(token_hash) UNIQUE; grants(seller_id,supplier_id,batch_id); replies 멱등 UNIQUE | BR-009·FR-014 |
| Q13 PC 알림 재연결·읽음 | seller,recipient,event cursor/read_at | notifications(seller_id,recipient_user_id,created_at,id), event 수신 UNIQUE; outbox(id) 미발행 부분 | DEC-017·FR-011 |
| Q14 가림·파일 정리·링크 만료 | mask_due_at/delete_due_at/expires_at<=now | recipients(mask_due_at,order_item_id) 미가림 부분; assets(delete_due_at,id) 미삭제 부분; grants(expires_at,id) 미회수 부분 | BR-009·DEC-024 |

FK 자식의 조회·삭제 검사 인덱스도 P3 DDL에서 확인한다. 초기에는 파티션·샤딩·별도 Redis·영구 집계 테이블을 넣지 않는다. DR-010 보존량·실제 일별 행 증가·VACUUM/삭제 부하를 확인한 뒤 분할 여부를 판단한다. 파티션을 도입할 때 전역 유일성과 FK가 깨지는지 별도로 검토한다.

## 8. 비밀·대표 이미지·파일

| 결정 ID | 저장 경계와 접근 | 복구·삭제 영향 | 근거 ID |
| --- | --- | --- | --- |
| DB-SECRET | connection/supplier 업무 행은 credential_ref만. 비밀 본문은 격리 credential_secrets의 KMS envelope 암호문. 앱 일반 조회 역할은 암호문도 읽지 못하고 커넥터 역할만 접근 | 해제/갱신은 ref generation 회수·이전 세대 거부. 서버 토큰 발급·refresh 정책은 API 담당. failed credential은 영구 저장 안 함 | DR-009·BR-011·R13 |
| DB-NO-SECRET | 판매처 비밀번호·OTP·브라우저 쿠키·AI API 키/구독 토큰·AI 설정 폴더는 DB/객체/로그에 저장하지 않음 | 전용 Chrome 세션과 Mac 기기 개인키는 서버 백업 대상 아님. 기기 회수가 Chrome 세션 삭제를 뜻하지 않음 | DEC-004·005·025·BEH-DEVICE |
| DB-SECRET-RESTORE | 암호문 DB 백업에는 wrapped DEK도 있으므로 행 삭제만으로 과거 백업의 암호학적 파기가 되지 않음 | DB 밖 회수/가림 원장을 복원보다 먼저 대조하고 이전 credential generation을 차단. 공급자 토큰 폐기·키 회전 여부는 DevOps 확인. 7일 넘는 수동 snapshot/export 금지 또는 동일 파기 정책 | BR-009·011·R13 |
| DB-IMAGE | image_assets에 thumbnail_object_key(비공개 객체 key)와 original_url(외부 원 주소) 모두 보관. products.representative_image_id로 대표 지정 | 원본 링크 만료와 썸네일 실패는 독립. thumbnail 미생성은 NULL+상태/기본 이미지, 성공한 기존 썸네일을 0/빈 값으로 덮지 않음. 서명 URL 자체를 영구 저장하지 않음 | 작업 카드 ⑤·DR-015·BR-017 |
| DB-FILE | 사진·양식·업로드·발주서·가린 증거는 file_assets 참조. DB에 base64·원본 바이너리 저장 안 함. 자산별 seller·purpose·PII 여부·관련 order_item 목록 | 민감 파일은 매번 권한 검사하는 서버 경유 다운로드, 짧은 서명 URL은 썸네일만. 만료/가림 때 객체 버전·미완료 업로드·로컬 임시본·캐시도 같은 정리 경계 | BR-009·DEC-029·DR-010·R26 |

썸네일 저장소 공급자·버킷·CDN·TTL은 인프라가 정한다. URL의 query에 자격값이 있으면 original_url에는 안전한 주소만 저장하고 필요 credential은 별도 참조한다. 원 주소만으로 재수집할 수 없으면 실패 상태를 보이며 URL 안에 비밀을 보존하지 않는다.

## 9. 보존 기간·가림·삭제

이 표는 법정 보존 기간을 새로 정하지 않는다. 실제 법령/판매처 의무 확인은 미완료다. 확정된 가림은 화면 마스킹만이 아니라 운영 원본에서 실제 PII 제거/가림이다. 정리 작업은 제한된 역할·재실행 가능한 배치·가림/삭제 증거를 남긴다.

| 대상 | 기준 시점·보존/정리 규칙 | 저장 열·구현 경계 | 근거 ID |
| --- | --- | --- | --- |
| 수취인 이름·연락처·주소·PII 메모 | 발송완료+30일, 열린 클레임이면 최종 종결+30일. 이행중단+30일도 적용 | mask_due_at,masked_at,privacy_state. 열린 클레임 생성/종결 시 재산정. 재취득한 정보에도 새 기한 기록 | DEC-008·024·BR-009·TRN-ORD-32·33 |
| 발주 포털 | 상품주문 송장반영중부터 그 행 수정 금지, 마지막 행 종료 즉시 전체 읽기 전용·종료+7일 만료 | fulfillment.portal_locked_at, batch.completed_at, grant.locked_at/expires_at. 미완료 행만 쓰기 | BEH-PO r7·TRN-PO-26·27 |
| 회수 전용 포털 | 해당 claim 종결+7일까지, 한 상품주문·회수/도착/검수/사진만. 수취인 정보 없음 | purpose=return,claim_id,order_item_id,expires_at. 기존 발주 grant 재개 금지. 종결 전에는 종결 기준 만료시각 NULL | DEC-024 r7 |
| 업로드 원본·사진·진단·PII 로그 사본 | 그 주문의 가림 시각보다 오래 보관 안 함. 일반 로그에는 처음부터 PII 없음 | asset_order_items로 대상 추적, delete_due_at. 민감 원본을 감사 JSON으로 복사하지 않음 | BR-009 r7 |
| 여러 주문이 든 발주서·화면 증거 | 파일 내 주문 중 가장 이른 가림 시각에 파일 전체 삭제, 이후 내려받기 사실만 유지 | shared asset delete_due_at=min(대상 mask_due_at). 가린 사본 재생성·접근만 차단한 보관 없음. 지운 뒤 내려받음/보냄 감사 사실만 유지 | BR-009 r7 기술 설계 질문 보강 |
| 카톡 파일 공유 임시 발주서 | 판매자 “보냈어요” 뒤 실행기 임시 파일 삭제 | local_temp_ref,deleted_at. 전송 취소/실행기 종료·재부팅 잔여 파일 정리 기준은 인프라와 수렴. 공급처가 받은 사본은 우리 삭제 범위 밖 | DEC-029·TRN-PO-28·29 |
| AI 일감·제안 | 미처리 대기는 일감 생성+7일, 도착 제안은 제안 도착+7일. 만료 시 입력/제안 본문 미보관 | expires_at,state=만료,redacted_input/validated_proposal=NULL. proposal_arrived_at으로 상태별 기산점 구분, 만료 사실·비민감 ID만 감사 | TRN-AI-05·06·BR-015·R25 |
| 미결제 직접/SNS 접수 | 입금 기한 기본48시간, 초과 폐기. 폐기는 발주대상 제외이며 PII 즉시 파기와 동의어 아님 | payment_due_at,discard_reason. 폐기 초안 PII의 정확한 기한은 정책 확인 필요 | DEC-013·TRN-INT-05·06 |
| 기기 등록 코드·인증 참조 | 등록 코드10분·1회용. 연결 해제/기기 회수 시 해당 자격 즉시 사용 금지 | code_hash 만료·소모; revoked_at·generation. 실제 과거 감사 이력의 보존 기간은 별도 | TRN-DEV-01~03·07~10·BR-011 |
| 주문·상품·송장·상태·단계 기록 | PII만 가리고 비민감 업무 기록은 유지. 전체 기록의 최종 삭제 기간은 기획 미정 | FR-012 이력 추가만. 무기한 보존 승인으로 해석하지 않음. 기간 확정 전 임의 자동 삭제 금지 | FR-012·DR-010·BR-009 r7 |
| PC 알림·전달 기록 | PII 없는 알림은 생성+30일 정리 제안, 기획 오너 결정 대상이 아닌 기술 수명(R25). 업무 예외/단계 기록은 이 TTL로 지우지 않음 | notification/notification_deliveries 정리. event 재생·클라이언트 재접속 창은 API와 수렴 전이며 30일은 제품 확정값 아님 | DEC-017·R25·R26 |
| outbox·접수 멱등키·실패 상세 | 정확한 TTL 미정. 미완료 작업/미확인 외부 쓰기 멱등키를 단순 TTL로 제거하면 안 됨 | expires_at은 기술 합의 뒤 설정. 사용자 재전송 창보다 짧게 dedup 행을 없애지 않음 | DB-TX·BR-003 |
| 백업/PITR·객체 버전·수동 snapshot | 인프라 제안 자동백업7일. PII는 백업까지 가림+7일 이내 | DB와 객체 저장소 버전·스냅샷·export 복사본 전부 같은 상한. 복구 후 외부 회수/가림 원장을 적용하고 트래픽 개방 | BR-009 r7·R13 |

계정 탈퇴·테넌트 전량 삭제·데이터 이관은 별도 오너 결정과 실행 계획을 요구한다. 이 계약은 그 작업의 실행 승인이 아니다. 법적 보존 목적의 별도 사본이 필요하면 목적·권한·기간·정리 정책을 새로 합의하고 현재 가림을 임의로 끄지 않는다.

## 10. 첫 마이그레이션 순서·되돌리기·엔진 인계

### 10.1 P3 첫 PR의 적용 순서

기획 BR의 적용 대상은 첫 출시 이후 계정이며 기존 운영 데이터가 있다고 가정하지 않는다. 시범/기존 DB가 발견되면 P3에서 revision·중복·NULL·고아·현재 소비자를 먼저 조사하고 자동 reset/복사하지 않는다.

| 순서·식별자 | P3에서 만들 파일/적용 내용 | 확인·중단·복구 | 근거 ID |
| --- | --- | --- | --- |
| M01 기반 | migration history, users/sellers, 권한 역할, 공통 키·기획 판 | 빈 DB만 적용, 기존 DB revision이 다르면 중단. 앱/worker 아직 미연결 | DB-KEY·DB-OWNER |
| M02 참조·상품 | sources/connections/격리 secrets/기기, suppliers, 제품·옵션·SKU·구성·일정·목록·규칙·이미지 | source·tenant·부모 소속 UNIQUE/FK·원문 비교 검증. 비밀·기기 키는 fixture 값만 | DR-003~005·009·015 |
| M03 업무 | 주문/PII 분리·이행·발주·송장·claim·포털·접수·AI·예외 | 최초 상태/허용값·교환 유일성·부분잠금·가림 일시 검증. 실제 외부 연동은 꺼짐 | 부록 A·BR-003~015 |
| M04 원자 처리 기반 | jobs/targets/attempts/lease/checkpoint/receipts/events/outbox/알림·자산 membership | 상태 함수·허용전이·CAS·복합 FK·유일성·RLS·최소권한을 함께 구현. 운영 payload/seed 없음 | DB-TX·FR-012 |
| M05 검증·앱 연결 | 대표 분포 fixture로 clean install, 이전 revision upgrade, schema diff, 동시성·정리·복구 리허설 | 실패면 새 writer/스케줄러 개방 금지. ORM push/reset로 migration 대체 금지 | db-schema·BR-003·009 |
| M06 운영 적용 | 승인된 runbook·복구 지점·앱 호환표·migration checksum을 DevOps에 인계 | 오너 승인 후 DevOps 실행. 새 코드 읽기 확인→읽기 수집→명시적 허용 후 외부 쓰기. DB author는 운영 실행 안 함 | 역할 경계·DEC-003 |

DDL 파일은 이 작업에서 만들지 않았다. `products↔schedule`, `fulfillment↔shipment`, `claim↔replacement`처럼 서로 참조하는 테이블은 선행 테이블을 만든 뒤 참조 열/FK를 추가하고 M04 완료 전에 검증한다. 임시로 FK 없는 채 앱을 연결하지 않는다. P3에서는 선택 migration 도구·정확한 엔진 마이너·실행 명령·시간/lock 예상·중단 기준을 실제 프로젝트 구조에 맞춰 기록한다. 이미 적용한 migration은 편집하지 않고 후속 migration으로 고친다.

### 10.2 되돌리기·복구

| 상황 | 처리와 안전 경계 | 실행자·근거 ID |
| --- | --- | --- |
| 빈 격리 DB의 최초 구축 실패 | 실제 적용 이력 확인 후 transaction rollback 또는 새 격리 DB 재생성. 운영 데이터가 없음을 확인한 환경만 | DB author 로컬 · M01~05 |
| 운영 최초 적용 뒤 아직 쓰기 없음 | 이전 앱이 새 열/상태를 해석하는지 확인. 호환되면 앱 되돌림+확장 구조 유지, 파괴적 down은 기본 경로 아님 | DevOps · DB-STATE·M06 |
| 신규 주문/회신이 이미 저장됨 | 데이터가 있는 테이블 drop/down 금지. writer 정지 후 roll-forward 교정, 데이터 손실이 있는 restore는 오너 결정 | DevOps·개발 총괄 · BR-003·009 |
| PITR restore | 새 DB 인스턴스를 네트워크 격리 상태로 복구. 스케줄러·outbox·외부 쓰기 정지, 옛 lease/기기 session/접수 상태를 그대로 재개하지 않음 | DevOps · R13·DB-TX |
| restore 뒤 다시 열기 | 복구 DB 밖 회수·가림 원장 재적용→만료 링크/PII/자산 정리→현재 판매처 상태 재조회→불명확한 작업 대조→새 lease generation/키 세대→읽기 검증→승인된 쓰기 재개 | DevOps 실행·풀스택 reconciliation · BR-003·009·011 |
| 이미 외부에 보낸 발주/송장 | DB restore나 schema down은 외부 발송을 취소하지 않음. 외부 사실과 비교하고 같은 업무 key 재사용·판매자 판단 경로로 | 풀스택/판매자 · BR-003·004·012 |

자동백업7일·PITR, RPO5분·RTO2시간은 **인프라 제안·미실측**이다. DB 계약은 이 목표를 성능/복구 보장으로 승인하지 않는다. 데이터뿐 아니라 KMS 접근·회수 원장·객체 수명·외부 상태 reconciliation까지 포함한 복구 시험에서 실측한다.

### 10.3 인프라에 넘기는 DB 요구

| ID | 필수 능력·초기 추천의 수용 범위 | 확인할 점 | 근거 ID |
| --- | --- | --- | --- |
| DB-ENGINE-01 | RDS PostgreSQL17 계열 후보 수용. exact minor는 구축 시 지원 버전으로 핀. transaction·FK·UNIQUE·CHECK·부분 index·RLS·JSONB·timestamptz 필요 | ORM·migration 도구 선택은 TECH_SPEC 수렴, 앱 superuser/owner 금지 | DB-KEY·STATE·RLS·R13·R20 |
| DB-ENGINE-02 | 같은 Postgres의 영속 Job·짧은 SKIP LOCKED·CAS·lease, 별도 Redis 없는 초기안 수용 | 큐 선점·가림 배치가 업무 조회를 막지 않게 batch/transaction/연결 수 제한. 외부 호출 동안 잠금 유지 금지 | BR-006·016·DB-TX-02 |
| DB-ENGINE-03 | 서울 단일AZ db.t4g.small 2GiB·gp3 20GiB는 PoC 시작 용량 후보 | 생산 처리량·가용성 보장 아님. 행 증가/인덱스/WAL/백업 여유·CPU credit·메모리/연결 수·VACUUM 지연 측정 필요. MultiAZ/증설 선택은 인프라·오너 | R13·Q01~14 |
| DB-ENGINE-04 | 전송/저장 암호화, 분리 KMS 역할, DB 비공개 네트워크·접속 제한·백업7일·PITR·격리 restore | credential/PII 열 접근, 객체 version 정리와 restore 이전 회수/가림 원장 위치·가용성 필수 | BR-009·011·R13 |
| DB-ENGINE-05 | 관측: 가장 오래된 대기 Job·lease 초과·쓰기 결과불명·outbox 지연·가림 backlog·보존 위반·DB 연결/lock·저장량 | 로깅에 수취인/토큰 제외. 장애 알림은 운영용, 판매자 알림 PC 채널과 구분 | DR-010·BR-003·009·DEC-017 |

기술 확인 출처: 큐에서 사용하는 SKIP LOCKED의 제한은 [PostgreSQL17 SELECT 문서](https://www.postgresql.org/docs/17/sql-select.html), FK/UNIQUE/CHECK의 범위는 [제약조건 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)를 대조했다. 다른 행/외부 시스템 상태를 CHECK 하나로 보장하지 않는다. [RDS PITR 문서](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html)는 새 인스턴스 복구와 최신 복구 가능 시각 확인을 설명한다. 이 문서 열람은 sellerOrder의 복구 시간 실측이 아니다.

## 11. 계약 대조·Known Gaps·검증

### 11.1 초안 교환 대조표

| 상대·입력 판 | 대조 결과·DB 근거 | 담당·다음 확인 | 근거 ID |
| --- | --- | --- | --- |
| API T277-03 `/Users/hellground/orca/workspaces/sellerOrder/sellerOrder-P2-API-계약/docs/contracts/API.md`와 같은 폴더 `openapi.yaml`, `0.1.0-draft.1` r6 골격 | 파일 직접 대조+R26 교차 검토 수신. getJob의 id/kind/state 일치, updatedAt=jobs.state_changed_at(heartbeat/lease 시각 아님). 활성 차수·송장·세대 검사·transaction 책임 일치. 파일 실제형식/크기/검사 상태·민감다운로드 서버 경유 수정 수용 | 전체 DTO는 아직 getJob 한 개뿐. API의 r7 전체 operation/DTO 대조는 T277-03/수렴 단계에 남음. not_after는 업무 창 종료와 deadline_at으로 계산, lease/attempt/세대는 account_leases.id/job_attempts.id/lease_generation | R15·R26·DB-TX |
| 인프라 T277-04 R13, r6 기반 질문 | PostgreSQL17·DB 영속 Job·초기 소형 단일AZ는 조건부 수용. secrets는 격리 암호문, 업무행은 ref. 공유 KMS로는 과거 백업 crypto-erasure가 안 되므로 DB 밖 회수/가림 원장과7일 상한 필요 | 인프라: 백업/객체/원장 위치·권한·restore runbook 수렴. 실측·유료 승인 별도 | R13·DB-SECRET·DB-ENGINE |
| TECH_SPEC T277-01 `/Users/hellground/orca/workspaces/sellerOrder/t277-01-tech-spec/docs/tech/TECH_SPEC.md` §11-2, r6 | 유일성에 seller/account 경계 추가. “열린 차수”만이 아니라 발송 후 미종료 assignment도 1개. 송장은 carrier쌍 index 외 번호 단독 충돌도 막음. 버전·같은DB transaction·원단위 정수/UTC 수용 | 개발 총괄: r7 기준으로 원고 반영. P-14는 옵션 ID 보조만, 정책 변경 없이 주키 승격 금지 | R20·BR-007·008·010 |
| 서비스 기획 총괄 R25·보강 커밋0e01ff7 | AI 대기 생성+7일/제안 도착+7일, 세트 구성SKU 같은 공급처·분할발주 없음, TRN-DEV-11 추가를 본문/원장 직접 대조 | 폐기초안 PII·미확인 초안 자동폐기·주문 전체 보존은 기획이 오너 결정으로 별도 묻기로 답함. PC 알림30일은 DB 기술 제안 | R25·BR-008·TRN-DEV-11 |

### 11.2 Known Gaps

| ID | 현재 사실·영향 | 담당·수렴/후속 조건 | 근거 ID |
| --- | --- | --- | --- |
| GAP-01 | 토스 실호출0. 가격/할인 단가·합계, 날짜 필터, option ID 변경, 교환 원본 참조·재조회 결과 확인 미완료 | 개발 총괄/커넥터 PoC P-00~17. 미확인 금액/연결을 추측하지 않음 | TOSS_AND_PRODUCT_SYNC §6·8·BR-018 |
| GAP-02 정책 결정 남음 | 폐기/미결제 접수 PII 파기(기획 제안 폐기+30일), 확인 안 된 초안 자동폐기(기획 제안7일), 주문 기록 전체 보존은 오너 미확정. 제안값을 자동 정리에 적용하지 않음 | R25로 미정 확인. 서비스 기획 총괄이 P3 자동 정리 전 오너에게 묻는 담당. AI 상태별7일은 해소, PC 알림30일은 기술 제안으로 구분 | R25·TRN-INT-05·06·FR-012 |
| GAP-03 해소 | 구성SKU가 같은 공급처일 때만 세트 준비됨, 분할 발주1단계 제외 | R25·0e01ff7 BR-008 확인, 공급처 분리 세트는 매칭필요로 유지 | BR-007·008·R25 |
| GAP-04 해소 | 꺼짐→업데이트필요 TRN-DEV-11 추가됨 | R25·0e01ff7 원장에서 확인·5절 대조표에 포함 | BEH-DEVICE·TRN-DEV-11 |
| GAP-05 | r7 본문에 구체 값이 보강됐으나 BR-018·SCR-05 제안 표기, DR-014 등 일부 옛 표현과 생성 부록의 설명이 다름 | 서비스 기획 총괄: 표현 정리. 본문 구체 답·확정 DEC 우선으로 계약에 출처 명시 | BR-018·SCR-05·DEC-025 |
| GAP-06 | 계정 lease/heartbeat/연결 pool·request/response schema 최대크기·접수 재전송 수명·PC event 재생 TTL·순서 계약 최종 판 미교환. AI 일감 읽기와 원자 인수 분리는 API의 R21 기술 제안으로 미채택. 업무 창 시작=끝·창 변경 중 예산 승계도 미정 | API·TECH_SPEC·인프라: generation/idempotency 구조에 맞춰 값·실패 동작 수렴. AI 인수 채택 시 device/attempt/generation/claim_expires_at 저장을 함께 합의. not_after는 새 작업 시작 제한과 진행 중 한 건+확인 조회 drain을 구분해야 함. 하드코딩하지 않음 | R13·R15·R20·R26·BR-016·DB-TX |
| GAP-07 | 백업/객체 version의7일 상한·DB 밖 회수/가림 원장·KMS 권한·카톡 임시파일 실패 정리·복구 리허설 미구현 | 인프라/DevOps: 실행 가능한 위치/수명/복구 순서. 복구 전 재적용 경로가 없으면 운영 개방 안 함 | BR-009 r7·R13 |
| GAP-08 | 흐름06 확정 링크는 개발 총괄의 공식 전달 대기. 메타데이터 섹션 존재만 확인 | 개발 총괄: 확정 링크 도착 시 SCR-10 입력·중복·다상품 주문 조회 요구만 재대조. 숫자 예시를 정책값으로 쓰지 않음 | Figma 22·FR-015 |

### 11.3 P2 문서 검증과 P3 시험 인수

이 문서는 설계 초안이다. 실제 DB·부하·복구 시험은 미실행이다. P2 문서 정적 대조는 Python3로 지정 커밋의 planning과 이 파일을 읽어 수행했다: 행동12개·전이186개와 문서 전이행186개, 전이 ID 누락/초과/중복0·from/to 불일치0·존재하지 않는 근거ID0·깨진 로컬 링크0·필수 산출8항목 누락0. API getJob 골격과 R26 답을 교차 대조했고, 수정 제안은 draft.2에 반영했다. 이것은 전체 API 수렴 또는 P3 DB 시험 통과 판정이 아니다.

변경 범위 확인: 이 작업자가 작성한 프로젝트 파일은 `docs/contracts/DB.md` 하나다. 기획·API·인프라·TECH_SPEC 파일은 읽기만 했다. 커밋·스키마/DDL 생성·운영 실행은 하지 않았다. 아래 시험은 P3 담당자가 실제 엔진에서 수행할 인수 기준이다.

| 시험 ID | P3에서 재현할 사례·합격 기준 | 소유 | 근거 ID |
| --- | --- | --- | --- |
| V01 | 빈DB 구축/직전 migration upgrade·schema diff·checksum 일치, 잘못된 FK/tenant 교차/음수/중복 거부 | DB author | DB-KEY·M01~05 |
| V02 | 동시 수집·동일 접수·차수 중복 클릭·교환 지연 도착에서 주문/활성 차수/유효 replacement 하나 | DB+풀스택 | BR-006·008·013 |
| V03 | 같은 번호·다른 택배사/다른 주문, 같은 주문의 같은값 재입력/송장 수정 revision을 구별 | DB+풀스택 | BR-010·DEC-016 |
| V04 | 만료/회수/옛 세대 결과 거부, 외부 쓰기 뒤 crash·timeout은 재조회 전 재전송 없음 | DB+풀스택 | DB-TX-03~05·BR-003 |
| V05 | 업무/receipts/jobs/events 중간 오류 rollback, commit 후 outbox 중복 발행에도 한 업무 효과 | DB+풀스택 | DB-TX-01·08 |
| V06 | 부분 완료 차수의 한 행은 잠기고 나머지 입력 가능, 잘못된 공급처/다른 주문 사진/만료 링크 접근 거부 | DB+풀스택 | BR-009·DEC-024 |
| V07 | 30일 경계·클레임 종결 연장·공유파일 정리·AI7일 만료·가림 뒤 복구 재적용, PII 사본 미잔존 | DB+DevOps | BR-009·TRN-ORD-32·33 |
| V08 | r7 전이186개 허용/거부·불법 자기전이·CAS 경합, 금액 NULL/기간 경계/공급가 유효구간·재발송 매출 제외 | DB+풀스택 | 부록A·BR-018 |
| V09 | Q01~14 대표 분포 EXPLAIN/응답시간/lock·WAL/큐 지연, 복구 실측 RPO/RTO와 외부 정합성 | 풀스택+DevOps, DB 검토 | DB-ENGINE·R13 |

