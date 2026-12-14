# T277-35 공개 선택 원본 적용·BE 인계

주인: 데이터베이스 설계. [R69 승인](evidence/T277-35-r69-approved.md)·[DB 계약 §3.5·6.1·11.2.2-e](../contracts/DB.md)·[검증 기록](T277-35-public-selection-verification.md)이 원본이다. SQL 작성/로컬 격리 검증이며 운영 적용·공개 입구 개방 승인이 아니다.

## 적용 전제와 순서

1. DevOps/오너는 승인된 동일 PR head의 SQL·[기존8개 checksum](evidence/T277-35-inputs.json)·배포 산출물과 대상 history를 대조한다. 원본 체크아웃이나 운영에서 검증 fixture를 실행하지 않는다.
2. **공개 입구 개방 전·실사용 form 접수 없음**을 확인하고 공개 신규 쓰기를 닫은 상태에서 진행한다. 이미 공개 접수나 해당 operation receipt가 있으면 새 SQL은55000으로 중단한다. 현재값을 근거로 옛 선택을 추정하거나 자동 보정/파기하지 않고 DB 설계에 원 자료를 보존해 보고한다.
3. 대상에 기존8개가 순서대로 적용됐는지 확인한 뒤 `20261214103000_public_order_selection.sql`을 승인 실행자가 dbmate strict/동일 migration 잠금으로 적용한다. 개발 도구의 `--record`, 타입 생성, 테스트 fixture는 운영 실행 전제가 아니다. 기존8개 바이트를 교체하지 않는다.
4. 새 SQL은 ALTER/CHECK/FK/UNIQUE의 lock·scan을 수행하며 lock_timeout5초·statement_timeout60초다. 규모·변경 창·backup/PITR·용량·실행 계정은 DevOps/오너가 별도 판단한다. timeout/사전점검/제약 실패 시 해당 SQL의 DDL/history가 rollback되며 무작정 재시도하지 않는다.
5. 적용 뒤 history9개·checksum 배열·schema/ACL/RLS drift를 승인 기준과 대조한다. 테이블92개와 FORCE RLS·기존 역할 권한을 유지하며 새 trigger 함수5개는 owner 소유·고정 search_path·PUBLIC/app 직접 EXECUTE 없음이다. 새 snapshot/xid8는 DB가 발급한다.
6. BE는 아래 조건을 인수하고 실제 HTTP/DB/웹 시험을 마친 뒤 별도 공개 입구 개방 결정을 받는다. 로컬 기간 공개 비개방·T277-27/29의 기존 관문은 유지한다.

```sql
-- 승인 실행자용 읽기 전용 사전 조사. 이 작업은 운영에서 실행하지 않았다.
SELECT count(*) AS must_be_zero FROM intakes
WHERE intake_method='form' OR order_form_id IS NOT NULL OR submission_receipt_id IS NOT NULL;
SELECT count(*) AS must_be_zero FROM command_receipts
WHERE actor_type='public_form' AND operation_kind='submitPublicOrderForm';
SELECT version FROM schema_migrations ORDER BY version;
-- 적용 후: 옛 선택은 자동 보정되지 않으며 새 제출에 사용할 수 없다.
SELECT count(*) AS legacy_choices FROM order_form_lines WHERE selected_mapping_rule_id IS NULL;
```

## BE 인수 조건

| 경로 | 인수할 내용 |
| --- | --- |
| 선택 생성 | 유효 capability 발급 및 seller/선택 listing/옵션/상품 권한·판매 가능성 검사. 기존 G09 영향 root를 순서대로 잠그고 재조회한 뒤 form/선택을 같은 transaction으로 생성한다. selected_* 네 값은 입력하지 않고 DB 발급값을 소비한다. 목록 DTO에는 구매 quantity/실구매액을 만들지 않는다. |
| 신규 공개 제출 | capability에서 검증한 form→seller만 tenant 문맥으로 전달한다. 공개 actor는 로그인 user가 없으며 G11 user 잠금/owner 세션으로 위장하지 않는다. 현재 capability/만료/회수·선택 ID/listing/옵션/상품·판매 가능성을 같은 transaction에서 검증한다. 영향 집합을 구하고 상품→옵션→listing/동일 순위UUID 순서로 잠근 뒤 집합과 현재값을 다시 확인한다. DB INSERT guard의 조회만으로 race를 막았다고 보지 않는다. |
| 매핑 변경 | 선택의 mapping ID·revision·quantity_multiplier·product ID **전부**를 현재와 비교한다. snapshot NULL인 옛 선택·네 항목 중 하나라도 다름·판매 가능성 변화는 기존409 ORDER_FORM_SELECTION_CHANGED다. form/tenant에 없는 listing은 기존404, capability 무효401·만료/회수410을 유지한다. 새 HTTP 오류 없음. 매핑 승인 판은 기존 불변 규칙대로 retirement+새 판이며 강제로 UPDATE하지 않는다. |
| 원자 접수 | receipt(public_form/form/submitPublicOrderForm)→접수됨 intake→선택 원본이 있는 최소1행→TRN-INT-01/같은 transaction 사건→확인필요→성공 receipt/원 intake resourceId 순서다. deferred 제약은 commit 때 대조한다. 두 확인 시각은 INSERT뿐 아니라 최초 transaction 전체에서NULL이다. processing receipt 단독 commit 금지, 어떤 실패도 receipt까지 rollback한다. xid8를 직접 입력/수정하지 않는다. |
| 가격·행 | listing의 서버 표시가를 form_display_price_krw로 보내고 NULL을 그대로 유지한다. 구매자 price를 신뢰하거나 수량을 곱해 실구매액/입금으로 만들지 않는다. 같은 옵션의 다른 listing은 각 source_form_line_id로 구별하고 같은 선택 중복은 금지한다. G09-G의 실구매액/source·행 정정은 별도 인수이며 원 선택/표시가 참조를 바꾸지 않는다. |
| 재전송 | 같은 form/operation/UUID namespace를 직렬화하고 현재 capability/조회 범위를 재인가한다. 기존 digest가 같으면 원 receipt/intake의 비PII 결과만 재생하고 다르면409다. DB UNIQUE 경쟁에서 commit 승자는 효과1회, rollback 승자는 다음 접수 허용이다. 과거 결과를 최신 매핑/가격/접수로 대체하지 않는다. 다른 form의 같은 UUID는 별개다. |
| 원본·보관 | 원 선택/접수/form/option/receipt/표시가는 불변이다. 참조되는 선택 DELETE는 FK23503, 공개 접수/행/receipt의 DELETE는55000이다. 후속 대표 확인·기존 PII 가림은 가능하다. 실제 기록 파기·새 보존 의미는 T277-27/29에서 인수한다. |
| MAP-3 공급가 | TRN-PRD-11 사건+receipt 원자화, 원 옵션 revision/원 공급가판 참조 보존·실제 HTTP/웹 재생은 BE 인수로 유지한다. 이 PR은 해당 repository/query/transaction을 수정하지 않는다. |

DB guard의23514에는 SQL 함수/메시지로 선택 변경·가격 불일치·원자성 위반을 구분할 수 있으나 외부에 DB 세부를 노출하지 않는다. 새 HTTP 계약을 만들거나 모든23514를 무조건 같은 사용자 오류로 숨기지 않는다. 재시도 가능 오류와 입력/원자성 결함은 기존 API 계약에 따라 분리한다.

## 중단·되돌리기

적용 중 실패는 해당9번째 SQL 전체 rollback이다. 적용 성공 후 down은 빈 DB도55000/`공개 선택 원본 계약은 roll-forward만 허용`으로 거부한다. 구 공개 writer는 선택 원본/xid8/원자 완료를 충족하지 못하므로 구 앱으로 되돌려 새 공개 제출을 열 수 없다. 신규 제출을 닫고 기존 reader/원본을 유지한 채 승인 후속 SQL로 교정한다. receipt/선택을 지우거나 snapshot을 현재값으로 덮어 복구하지 않는다. backup/PITR 복구는 다른 쓰기의 손실·외부 효과·원장 재적용을 별도 판단해야 한다.

전체파기55000·실제 전체 파기 전 재가입 차단·운영 미실행을 유지한다. 이 작업자는 원장 완료·PR 병합·배포를 수행하지 않는다.
