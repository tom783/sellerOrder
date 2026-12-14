# T277-46 공급처 양식 판·칸 연결 저장 계약 초안

- 판: `draft.1` · 작성: 데이터베이스 설계 · 2026-12-14
- 상태: **등급 2 사전 검토 전 설계안**. 이 문서는 현재 DB 계약의 확정판이 아니며 SQL·생성 타입·API를 변경하지 않는다.
- 작업: T277-46 / Orca 항목 314. 범위는 저장 계약·신규 migration 하나·DB 전용 검증·DB runbook이다.
- 고정 입력: `origin/main=1e7df5605e7b594bd48bfb9ace5286bac8a5eda6`. [기획 PR #44](https://github.com/tom783/sellerOrder/pull/44)는 2026-12-14 23:01 KST에 병합됐다. 파일별 SHA-256과 이전 migration 9개는 [입력 명세](evidence/T277-46-draft-inputs.json)에 고정한다.
- 선행: T277-44는 원장 조회 시 진행 중이다. R74의 `756171b` A안 승인은 **T277-44**에 대한 답이며 본 계약의 승인으로 재사용하지 않는다. 해당 commit의 `docs/tech/T277-44-local-identity-db-review.md` §1~8을 읽고 user/대표·현재 동의·로컬 gate 경계와 기존9개 SQL 보존 조건을 후속 회귀 입력으로 고정했다. 이번 초안만 선행 예외를 적용한다. 본 초안 승인과 T277-44 main 병합을 모두 확인하고 구현 입력을 다시 고정하기 전에는 migration/확정 DB 계약 구현·PR 개설을 하지 않는다.

## 1. 원본 정책과 확정 범위

| 원본 | 소비 의미 | 확정/미정 구분 |
| --- | --- | --- |
| [SERVICE_SPEC BR-019](../SERVICE_SPEC.md#BR-019), DEC-036 | 열 순서·머리글·서식·숨긴 열, 칸 연결·필수·고정값을 판으로 저장. 저장마다 새 판, 기존 파일 보존 | 병합된 기획이다. 원문 내부의 `[제안]`까지 확정으로 올리지 않는다 |
| SERVICE_SPEC BEH-FORM, SCR-04~06 | 편집 중 현재 판 유지, 판매자 저장 후 적용, 가짜 값 미리보기, 필수 값 없는 상품주문 제외 | 편집 화면의 `칸연결중`을 DB의 업무 상태로 추가하지 않는다 |
| [planning 원장](../planning/index.json) TRN-FORM-01~07 | 읽기 실패/저장 실패/취소 시 영속 변경 없음, 완전한 저장만 새 판 | 수용 사례 SCN-FORM-01~07·SCN-PO-17/18, 전량 제외 TRN-PO-15도 함께 소비 |
| [FUNCTIONAL DR-003·005](../FUNCTIONAL.md) | 공급처 품목명은 판매 옵션 값. 공급처 양식은 판을 가진 설정 | `skus.supplier_item_code`와 별개 |
| FUNCTIONAL DR-016 | 호출 종류·HTTP 상태·판매처 오류 코드·추적 ID·응답 칸 이름 구성 지문·건수만 진단 기록 | **보관 30일은 원문에서 `[제안]`**. 승인 없이 30일 default·삭제 함수로 구현하지 않는다 |
| [SUPPLIER_FORMS](../research/SUPPLIER_FORMS.md) | 10열/22열, 숨긴 O·P열, 필수 배송 메모의 빈칸 예외, 수량 1과 구성 2의 차이 | 머리글로 읽은 연결 후보는 기획 제안이다. 공급처 공통 preset/자동 승인값으로 심지 않는다 |
| BR-009·DEC-029·CORE_VALUE | 업로드 자료 줄·다른 시트·원본 파일 미보관, 상품→옵션을 따라 내역을 보며 공급처 단위로 전달 | 기존 주문 PII·생성 파일 보관 규칙을 유지. 양식 설정 자체의 별도 보관 연수는 원문에 없음 |

계획된 변경은 새 저장 의미를 더하는 등급 2다. 지금 실행한 것은 지정 파일·SQL·직접 소비자 대조뿐이며 실제 PG17 불변식 시험·V2·CI를 실행했다는 뜻이 아니다.

## 2. 현행과 변경표

현재 SQL은 dbmate, PostgreSQL 17이고 Kysely 타입은 catalog에서 생성한다. 기존 9개 SQL을 보존한다. 현행 `docs/contracts/DB.md`는 제목 draft.10이며 §3.1·3.3·3.5, §6·9, §12.1/12.4 및 실제 SQL을 함께 보았다.

| 현행 저장/직접 소비자 | 부족한 보장 | 이번 저장 변경안 | 소유 경계 |
| --- | --- | --- | --- |
| `suppliers.template_asset_id → file_assets` | 파일 identity일 뿐 머리글/규칙/불변판이 없다 | `current_template_version_id`와 별도 불변 양식판 | 원 업로드 파일의 asset 생성 경로를 새 양식판의 원본으로 쓰지 않음 |
| `purchase_orders.template_revision bigint` | 공급처의 어느 판인지 FK가 없고 규칙 형식판도 없다 | freeze snapshot FK·선택한 양식판/규칙판 identity 연결 | 기존 revision 값을 현재판으로 추정 backfill하지 않음 |
| `batch_preview_assets(batch, batch_revision, asset)` | 파일 생성에 쓴 양식판이 없다 | 생성 snapshot FK. 파일 identity와 판 identity 분리 | 생성 때문에 batch root revision이 오르지 않는 기존 계약 유지 |
| `job_input_snapshots.template_file_id/template_revision/frozen_at`, `so_job_input_guard` | 사용 가능한 파일·batch/freeze는 검사하나 새 양식판 연결이 없다 | 새 snapshot FK와 batch/asset/판 일치 제약을 추가 | 현재 파일 ID를 양식판 UUID로 치환하지 않음 |
| `sale_options`·`option_components`·`skus.supplier_item_code` | 옵션별 공급처 품목명 없음 | 옵션+공급처 귀속 품목명과 생성 시점 snapshot | SKU 코드·SKU 이름 자동 복사 없음 |
| `po_exclusions.reason text`·`exception_cases.kind` | 필수 누락 칸과 판의 typed 근거 없음 | 새 양식 누락 사유와 해당 판/column position 연결 | 과거 reason·다른 예외 kind를 새 닫힌 enum으로 재정의하지 않음 |
| `so_mutation_targets/propagate`·root CAS | 새 설정·품목명 변경의 revision 전파 없음 | supplier/option의 기존 root 전파에 명시 source 추가 | 상태 version·양식 revision·규칙판·root revision을 혼용하지 않음 |
| 진단 영속 모델 없음; `tools/toss-poc/src/client.ts/shape.ts`는 조사 출력 도구 | DR-016의 typed 저장/보관 없음 | 허용 필드 전용 테이블·제한 writer·별도 기한 정책 | PoC의 shape 출력/날짜 모양/enum 집계 전문을 DB payload로 저장하지 않음 |

소비자 검색 범위는 `packages/server`, `apps/worker`, `apps/local`, `packages/contracts`, API.md/OpenAPI 및 DB SQL/시험이다. 앱 코드에서는 해당 snake_case 저장 참조 구현을 찾지 못했다. 이것은 소비자 부재의 보장이 아니다. OpenAPI에는 `Supplier.templateFileId`, create/updateSupplier의 `templateFileId`, `TaskSupplierUpload.input.templateFileId/templateRevision`, `BatchLine.exclusionReason`이 있고 BR-019 칸 연결을 담는 새 DTO는 없다. API/BE 후속에서 명시 수렴이 필요하다. 이 작업에서는 해당 파일·repository·transaction을 수정하지 않는다.

## 3. 양식판 모델 제안

### 3.1 불변 값 객체와 현재 참조

`supplier_template_versions`의 한 행을 완전한 양식판으로 한다. 열 목록은 서로 독립 수정하는 행보다 **순서가 있는 완성된 값 객체**이므로 엄격한 형식의 JSONB로 함께 저장한다. 핵심 관계/판은 관계형 열에 둔다. 거대한 자유 workbook JSON이나 XML/zip blob은 저장하지 않는다.

| 열/키 | 의미·제약 제안 |
| --- | --- |
| `id uuid`, `seller_id`, `supplier_id` | PK, `UNIQUE(seller_id,supplier_id,id)`, `(seller_id,supplier_id)→suppliers`, 삭제 RESTRICT |
| `revision bigint` | 공급처 안 저장판의 양수 증가값. `UNIQUE(seller_id,supplier_id,revision)`. API Revision과 연결될 경우 기존 안전 정수 상한을 따름 |
| `previous_version_id?` | 최초만 NULL, 다음은 직전 현재판. 같은 seller/supplier 복합 FK. 현재보다 낮은 판 재지정·다른 공급처 판 연결 금지 |
| `rule_format_version` | JSON의 해석 방식 판. 초안의 첫 codec 판 1은 **저장 표현 제안**이지 제품의 새 허용값이 아님. 미지원 판은 거부하며 자유 실행 경로를 두지 않음 |
| `column_specs jsonb` | 아래 3.2의 순서·머리글·숨김·서식·연결·필수·고정값. JSON 배열의 위치/형식/허용 키를 DB에서 검증 |
| `created_by_user_id`, `created_at` | 저장한 대표와 DB 기록 시각. `(created_by_user_id,seller_id)→sellers(owner_user_id,id)`로 다른 user의 확인 가장 금지 |

`suppliers.current_template_version_id`는 NULL이면 **저장한 새 양식판 없음**이다. FK는 `(seller_id,id,current_template_version_id)→supplier_template_versions(seller_id,supplier_id,id)`로 같은 판매자의 다른 공급처 판까지 막는다. 새 판 생성·유효성 검사·현재 참조 갱신은 한 원자 저장이며 실패하면 모두 rollback한다. 구현 시 DB 제한 쓰기 primitive/지연 제약 중 실제 보장 방법을 정하고 직접 DML 우회 시험을 붙인다. 미참조 불완전 판을 먼저 commit하거나 현재 참조만 과거판으로 돌리는 저장은 허용하지 않는다.

판 내용·소속·revision·기록자/시각은 INSERT 후 UPDATE 금지다. 모든 열이 한 행 안에 있어 늦게 자식을 덧붙이는 우회도 없다. 일반 DELETE·공급처 삭제 CASCADE를 허용하지 않는다. 이것을 무기한 보관 정책으로 해석하지 않으며 제한 파기 경계는 7절을 따른다. 양식판 저장과 현재 참조 변경은 supplier root를 실제 변경 1회로 관측하게 하고 후보 편집·미리보기·취소는 올리지 않는다. 저장판 revision은 root CAS의 대체물이 아니다.

### 3.2 칸 연결의 닫힌 의미

아래 코드는 BR-019 표를 저장하기 위한 이름 제안이다. 원문 밖 값은 추가하지 않는다. 연락처는 BR-009의 안심번호 우선, 주소는 기본+상세 전체다.

| 저장 코드 제안 | 원문 값 |
| --- | --- |
| `recipient_name` | 받는 사람 이름 |
| `recipient_phone` | 받는 사람 연락처 |
| `recipient_postal_code` | 받는 사람 우편번호 |
| `recipient_address` | 받는 사람 주소 |
| `delivery_memo` | 배송 메모 |
| `supplier_item_name` | 공급처 품목명 |
| `order_quantity` | 주문 수량 |
| `unit_quantity` | 낱개 수량 |
| `order_item_number` | 상품주문번호 |
| `purchase_order_date` | 발주 날짜 |
| `constant` | 고정값 |
| `blank` | 비움 |

각 column spec에는 `position`(원 열 순서), `header`(text), `hidden`(boolean), 정제된 `style`, `binding`, `required`(boolean), `constant_value`(text 또는 NULL), 날짜 연결의 표시 형식만 둔다. position은 양수·중복 없음·연속이고 숨긴 열도 포함한다. 머리글 이름 중복을 금지하거나 이름으로 UNIQUE를 걸지 않는다. 같은 값을 E·G 두 열에 쓰는 양식1도 허용한다.

- DB가 모르는 key·binding·형식판·비문자 constant/header·자유 수식/스크립트 구조를 거부한다. `constant`만 비어 있지 않은 문자 고정값을 갖고, 다른 binding은 고정값을 갖지 않는다. required+blank는 저장 실패다.
- `delivery_memo`는 required로 표시할 수 있다. **주문에 메모가 없다는 이유로 제외하지 않는다.** required 표시를 강제로 false로 바꾸지 않는다.
- 날짜 표시 형식의 선택 목록/기본값은 원문에 없다. 임의 enum/SQL format string을 정하지 않는다. 승인된 codec의 비실행 표시 규칙만 수용해야 하며 구체 표현은 검토 쟁점이다.
- 서식은 원 시트의 정적인 표시 속성만 정제한다. 원 OOXML, 셀 수식·캐시 결과·매크로·외부 링크·댓글/하이퍼링크·다른 시트·자료 행·임의 문자열 payload를 서식 JSON에 숨겨 보관하지 못하도록 닫힌 codec을 둔다. 구체적인 서식 codec 키/타입은 SQL 작성 전에 명세하고 DB 검증 함수와 동일 판으로 고정한다. 미지원 서식을 조용히 버려 “양식 그대로”라고 보고하지 않는다.
- 셀 값인 머리글·고정값·품목명·파일 출력값은 text다. 전화/우편번호 앞 0, 숫자처럼 보이는 상품주문번호를 보존한다. 열 position·필수 boolean·revision·수량의 업무 원본까지 text로 바꾸는 뜻은 아니다. 파일 writer가 수량/날짜도 문자열 셀로 내보내야 한다.
- `=`, `+`, `-`, `@`로 시작하는 구매자 글은 실행식이 아닌 **문자열 값**이다. DB가 임의 평가하지 않으며 원문을 수식으로 변환하는 칸 연결 종류도 없다. 실제 xlsx 셀 타입/수식 비실행은 파일 writer 검증이 별도 필요하다.

### 3.3 업로드와 편집의 비영속 경계

TRN-FORM-01/05의 정제 결과만 저장 입력 후보이며 판매자가 저장하기 전에는 DB 판·현재 참조·원본 asset를 만들지 않는다. 처음 등록 취소/읽기 실패/필수 검증 실패는 0행이다. 고치기 취소 시 현재 참조·현재 내용은 바뀌지 않는다. 첫 자료 줄의 보내는 사람 고정값은 메모리에서 후보로만 보여 주고 판매자가 확인한 text만 constant에 들어갈 수 있다. 첫 자료 줄 전체·예시 수취인·지난 시트·파일 원본을 후보 JSON/로그/오류/감사에 남기지 않는다.

머리글 이름으로 같은 칸을 제안하는 것과 판매자의 저장 승인은 다르다. 이름 중복·정확히 이어받지 못한 칸의 확정 여부를 DB가 추측하지 않는다. 저장 API/파서의 확인 사실은 BE 인수이며 DB에는 완전하게 검증한 판만 넣는다.

## 4. 판매 옵션별 공급처 품목명

`sale_option_supplier_items(seller_id,sale_option_id,supplier_id,item_name,confirmed_by_user_id,confirmed_at)`를 제안한다. `(seller_id,sale_option_id,supplier_id)`가 업무 UNIQUE이고 option/supplier/대표 소속을 각각 복합 FK로 검사한다. 품목명은 text이며 미입력은 행 없음으로 표현한다. 상품·옵션에 붙은 현재 공급처를 바꿔도 이전 공급처 품목명을 새 공급처 값으로 쓰지 않는다. 과거 파일은 snapshot을 유지한다.

이 모델은 다중 공급처로 분할 발주하는 기능을 추가하지 않는다. 현재 사용 시 `coalesce(option.supplier_override_id,product.default_supplier_id)`와 확정 구성의 동일 공급처 규칙을 함께 검사한다. 기존 구성·mapping·공급처 경합 잠금 규약을 따른다. 명칭의 변경은 option→product/listing root로 전파하며 root 직접 대입은 여전히 거부한다.

BR-019의 SKU 이름/`x n` 후보는 `[제안]`이며 자동 저장·자동 대체하지 않는다. 낱개 수량은 주문 개수×구성 수량이라는 원문 의미만 저장/검증한다. 여러 구성 SKU의 총수량 해석이 필요하면 자유 수식이나 임의 합산 규칙을 추가하지 않고 BE/기획의 근거를 먼저 받는다. SKU code와 이 이름 사이 UNIQUE나 동기화 trigger를 만들지 않는다.

## 5. 파일 생성과 freeze snapshot

**판 선택은 파일 생성 시각**(BR-019·원장 policy의 적용 시점)이다. freeze 때의 최신 현재판을 이미 만든 파일에 덮어씌우면 원문과 충돌한다. 다음은 두 시점을 연결하는 저장안이며 사전 검토 대상이다.

1. 파일을 만들 때 같은 supplier root·관련 option/item/batch root의 현재 전제를 검사하고 정제한 양식판을 선택한다. 양식이 없으면 기본 열 파일 내려받기라는 구분을 남긴다. 기본 양식의 가짜 supplier 판을 만들지 않는다.
2. `batch_template_snapshots`는 seller/batch/supplier, 생성 기준 batch revision, 선택한 template version/revision/rule format version, 생성 시각을 불변 고정한다. 양식 없음과 legacy 미상은 서로 구분하며 새 임의 제품 enum으로 표현을 확정하지 않는다. **서로 다른 생성 파일은 서로 다른 snapshot을 가질 수 있고 기존 파일은 재작성하지 않는다.**
3. `batch_preview_assets.template_snapshot_id`는 같은 seller/batch/snapshot을 참조하고 실제 생성 asset identity와 결합한다. 미리보기 생성으로 batch root 판이 오르지 않는 기존 규칙을 보존한다. 주문 수정 등으로 기준 batch revision이 바뀌면 기존 stale 판단을 유지한다.
4. `batch_template_line_snapshots`는 snapshot+po_line/order_item의 동일 차수 FK를 가진다. 판매 옵션/공급처 품목명, 주문 개수·낱개 수량의 **생성에 사용한 비수취인 값**을 고정한다. 출력 셀 snapshot은 `*_text` 문자열이며 업무 수량 원본과 구별한다. 수취인 값/배송 메모를 새 JSON 사본으로 만들지 않는다. 필요한 원본과 생성 파일은 기존 BR-009 가림 경계를 따른다.
5. `purchase_orders.template_snapshot_id`는 freeze 때 실제 선택한 생성 snapshot을 참조한다. 파일이 만들어지기 전의 freeze가 필요한 경로에서는 그 transaction에서 판 선택/고정을 완성한다. freeze 이후 판 FK·판 번호·rule format·line snapshot 변경/추가/삭제를 거부한다. 기존 포함 목록 불변식도 유지한다.
6. `job_input_snapshots.template_snapshot_id`를 추가하고 supplier.upload의 batch/supplier/frozen_at/batch_revision, 파일 자산과 선택 snapshot 판을 연결한다. 파일ID는 계속 파일 자산 ID이며 양식판 ID가 아니다. Job 재시도/재인수는 원 snapshot을 사용하고 새 supplier 현재판을 읽어 덮지 않는다.

같은 seller의 다른 공급처 판/다른 batch snapshot/다른 파일을 연결할 수 없게 복합 UNIQUE/FK와 지연 검사를 조합한다. pointer 변경과 파일 생성/freeze의 동시성은 단순 SELECT 후 INSERT로 보장하지 않는다. 기존 순서 **일정→판매처연결→공급처연결→공급처→상품→옵션→판매→상품주문→차수, 같은 종류 UUID 순**를 유지해 전제 잠금·다시 읽기를 BE에 인계한다. DB 검증에서는 실제 별도 연결의 commit/rollback을 관찰한다. API/BE transaction 자체 구현은 하지 않는다.

## 6. 제외 근거와 예외

새 의미 `양식 필수 칸 비어 있음`을 기존 `po_exclusions`에 추가하고, typed 근거는 별도 자식(예: `po_exclusion_template_columns`)으로 exclusion/seller/batch/template snapshot/column position을 참조한다. 여러 누락 칸을 한 reason 문자열에 JSON으로 끼워 넣지 않는다. 기존 자유 reason을 과거 값 목록 조사 없이 새 enum으로 축소하지 않는다.

DB는 해당 판에 실제 존재하며 required인 칸이고 `blank` 또는 `delivery_memo`가 아닌지 확인한다. 누락 값 자체·수취인·배송 메모는 보관하지 않는다. 화면의 칸 이름은 불변판의 header로 투영한다. 수취인 값 부재·배송 요청 부재 구분의 정확성은 해독/파일 조립을 수행하는 BE가 검사한다. DB는 값을 받지 않은 상태에서 실제 공백을 검증했다고 쓰지 않는다.

예외함은 기존 item 대상·상품/옵션 경로와 BR-014 기한(공급처 발주 시각)을 유지한다. `exception_cases.kind`에 새 사유를 연결하되 다른 kind를 재정의하지 않는다. 누락 제외가 하나라도 있으면 관련 근거·예외가 원자 저장되어야 하고, 남은 정상 행은 보낼 수 있다. 전부 제외면 TRN-PO-15의 취소와 같은 원인 사건, 전송 효과 0을 확인한다. 양식 수정/값 보완 후 원인 재검증 없이 예외만 수동 해소하는 우회를 허용하지 않는다. 전이/예외 생성/알림의 실제 실행은 BE 소유다.

## 7. DR-016 진단과 보관

`channel_call_diagnostics`의 저장 payload는 DR-016의 **호출 종류·HTTP 상태·판매처 오류 코드·추적 ID·응답 칸 이름 구성 지문·건수** 여섯 범주만이다. 별도 relational metadata는 id/seller/connection/발생·기록 시각/정책판·산정 기한이다. seller+connection FK와 tenant RLS를 두고, 기록 writer와 기한 삭제 경로의 권한을 나눈다.

- 자유 `payload/json/body/request/response/headers/url/query/message/stack` 열을 두지 않는다. 원 주문번호·이름·전화·주소·배송 메모·token·cookie·응답 본문은 저장하지 않는다. 칸 이름 목록/날짜 예시/오류 설명도 추가 저장하지 않는다. 구성 지문은 값 없이 만든 고정 길이 digest다.
- 호출 종류는 원본이 정한 의미 집합과 연결해야 한다. 오류 코드는 문서의 기계 코드, trace는 제공자가 정한 추적 식별자다. 식별자 정규식만으로 PII 무포함을 보장했다고 판정하지 않는다. 구체 허용 종류·오류/trace 표현과 최대 크기는 승인된 connector 정의로 고정해야 하며 이 초안에서 제품 enum을 발명하지 않는다. 미등록 항목은 원문/사유 문장으로 대체 저장하지 않는다.
- HTTP 상태는 실제 HTTP 상태 또는 호출 결과가 없는 경우의 NULL로 구분하고 0/가짜 성공을 넣지 않는다. 건수는 0 이상 정수이며 본문 배열/건수별 주문 ID를 대신 저장하지 않는다. 건수의 세분 필드 목록도 DR-016 범위 안에서 먼저 명세한다.
- **30일 삭제는 아직 제안이다.** 사건 시각/기록 시각 중 보관 시계 원점·정확 기간·백업 경계도 이번 원문에는 확정돼 있지 않다. migration에서 임의로 `now()+30 days`를 넣지 않는다. 개발 총괄이 기획 소유자에게 확인해 정책 근거를 남겨야 한다.
- 정책 확정 뒤 DB가 기록 시계/기한을 발급하고 재기록·UPDATE·복원으로 연장하지 못하게 한다. 기한 전 삭제 거부, 경계 정각 도래·기한 뒤 삭제, 재실행/복원 검증을 구현한다. 이 실제 시험은 승인값으로만 작성한다. 응답 본문에서 추출한 값이 없는 진단을 일반 주문 이력의 5년 정책에 임의 편입하지 않는다.

원본 업로드는 처음부터 저장하지 않는다. 정제 양식의 고정값에는 보내는 사람 개인정보가 포함될 수 있으므로 “PII 없음”을 일괄 선언하지 않는다. 양식판/품목명/기존 생성 파일 각각의 접근·참조 수명을 구분한다. 생성 파일은 `file_assets/asset_order_items`와 BR-009 사본 정리를 계속 따른다. 새 line snapshot에는 수취인 사본을 만들지 않는다.

양식 설정과 참조된 역사판의 독립 보관 기간은 원문에 없으므로 기간을 만들지 않는다. 일반 DELETE 금지는 수정 우회 방지이지 파기 면제가 아니다. 기존 전체파기 `55000`, T277-27/29 및 계정 종료 관문을 완화하지 않고 신규 참조를 파기 FK graph/runbook에 포함한다. 이 작업에서 실제 전체파기를 개방하거나 새 임의 보존 연수를 확정하지 않는다.

## 8. 이관·호환·복구 계획

사전 검토 승인과 T277-44 병합 후 main을 다시 fetch하고 그 병합 commit·기획/API·migration hash를 새 구현 입력으로 고정한다. 지금의 9개가 최종 선행 개수라고 전제하지 않는다. 새 migration은 그 뒤 **한 파일**로 추가한다.

- 새 양식판/진단/품목명/생성 snapshot 구조를 추가하며, 구 양식 asset·revision·발주/Job 자료를 새 의미로 추정 변환하지 않는다. 과거 파일의 실제 생성 판이 증명되지 않으면 legacy 미상으로 남긴다. 원본 파일을 다시 열어 backfill하지 않는다.
- preflight는 기존 template_asset 참조·frozen batch·preview/Job 파일 identity와 불일치·seller/supplier 경계를 집계한다. 안전한 호환 표현이 불가능한 행이 있으면 전체 DDL을 원자 중단한다. 원문/수취인 값을 preflight 로그에 출력하지 않는다.
- 새 writer 개방 전 기존 API `templateFileId` 처리와 새 저장 의미를 수렴해야 한다. DB FK가 추가됐다고 HTTP/worker가 BR-019 지원 완료가 되는 것은 아니다. 필요한 API/BE 변경 목록은 인계만 한다.
- 실행 순서는 역할/승인/백업·현재 migration hash 확인 → 제한 writer 정지/호환 확인 → preflight → dbmate strict migrate → history/schema/types/제약 대조 → 승인된 소비자 개방이다. DDL lock 대기·guard 실패·drift·미지원 codec·알 수 없는 원본은 중단 조건이다. 실제 운영 실행은 이 작업에서 하지 않는다.
- 새 데이터가 쓰인 뒤 down으로 역사판을 지우지 않는다. 호환 구간에서 소비자 writer를 닫고 확장 schema는 유지한다. 오류는 새 후속 migration으로 roll-forward하며, restore/PITR은 DevOps가 별도 승인된 RPO/RTO·복구 원장/epoch 규약으로 수행한다. 기존 source/checksum은 변경하지 않는다.

## 9. 승인 후 실제 PG17 검증 계획

DB 시험은 작업 전용 `/tmp` Unix socket·TCP 미수신·`sellerorder_verify*` DB에서 `assertIsolatedVerificationDb`로 실제 DB명/PG17을 확인한다. 합성 자료만 사용하며 운영/스테이징 DB·원본 체크아웃 DB에는 접속하지 않는다. 새 시험에 필요한 합성 자료는 DB 전용 시험 안에서 만든다. `packages/server/test/pg-fixture.ts`와 기존 공유 fixture/seed는 수정하지 않는다.

| ID | 실제 SQL/동시 연결로 확인할 보장 | 기대 결과 |
| --- | --- | --- |
| FORM-DB-01 | 빈 DB 전체 migrate, 재실행, schema/history/checksum/types/security drift | 신규 한 개·기존 SQL hash 보존·재실행 효과 0 |
| FORM-DB-02 | 최초판·직전 T277-44 병합판의 대표 정상/legacy 자료 upgrade; 부적합 preflight | 원 값 유지·판 추정 없음·부적합이면 DDL/history 전체 rollback |
| FORM-DB-03 | 다른 seller/supplier의 current 판, 다른 user 확인, 다른 option/supplier 이름 | FK/RLS/제한 LOGIN 경계로 거부 |
| FORM-DB-04 | 판 중복·previous/current 역전·재지정·직접 revision 대입·완전하지 않은 저장 commit | UNIQUE/guard·지연 제약으로 거부 |
| FORM-DB-05 | 판 UPDATE/DELETE, JSON 부분 변경, 모르는 key·binding·rule format·원본/자료행 payload | 실제 DB 쓰기 실패. 정상 10열/22열·숨김·E/G 중복 binding은 성공 |
| FORM-DB-06 | required+blank, 비문자/빈 constant, 불필요 constant, 날짜/서식의 미승인 표현 | CHECK/검증 함수 거부. required delivery_memo 연결 자체는 성공 |
| FORM-DB-07 | 별도 제한 LOGIN 두 개로 같은 현재판에서 동시 새 저장, 한쪽 rollback | 순서/유일성·CAS 유지, 현재 참조와 완성판 일치 |
| FORM-DB-08 | 파일 생성과 양식 저장/freeze 동시 진행, 오래된 preview/file·다른 batch snapshot | 파일의 선택판 유지 또는 전제 충돌 거부. freeze 후 현재판 변경이 과거 파일/Job에 영향 0 |
| FORM-DB-09 | 생성/동결 뒤 line 이름·수량·판 변경/추가/삭제, 양식 없음/legacy 구분 | 불변 guard·복합 FK 거부, 허용된 기존 종료 표시는 유지 |
| FORM-DB-10 | 품목명 변경/공급처 교체·교차 공급처 이름·SKU 코드 변경 | option/supplier 경계·root 전파·기존 파일 명칭 불변 |
| FORM-DB-11 | 필수 누락 근거의 다른 판/비필수/배송메모 칸; 정상 누락·일부/전부 제외 | 잘못된 근거 거부, 허용 경로 저장. 전송/예외 업무효과는 BE 후속으로 분리 |
| FORM-DB-12 | 선행 로그인/동의/대표/탈퇴 차단·worker/portal 직접 읽기 및 함수 ACL | G11/T277-44 경계 유지. secret/고정값 권한 우회 없음 |
| FORM-DB-13 | 진단 허용 여섯 범주·기계 식별자·0건, 본문/알 수 없는 키·본문을 가장한 코드 | 닫힌 저장/쓰기 경로로 거부; 구현의 구조 검사와 의미 검사의 한계 명시 |
| FORM-DB-14 | **확정 정책 뒤** 진단 기한 직전/정각/직후·시계 변조·재삽입/복원·비권한 삭제 | 승인된 원점/기간 유지. 일반 writer의 기한 수정·삭제 거부 |
| FORM-DB-15 | 앞 0·한글·긴 머리글·수식 시작 글·주문1×구성2의 문자열 저장 | DB 왕복 후 값 일치. xlsx 셀 타입·수식 비실행은 writer의 별도 검증 필요 |
| FORM-DB-16 | 기존 FK/UNIQUE/CHECK·보관·공개접수·공급가·auth·Job 회귀, down 중단 | 기존 경계 약화 없음. DB 밖 미검증을 함께 표시 |

작업 중에는 영향 범위 V1만 실행한다. 공개 저장 계약의 최종 구현 head에서 main 통합 전 V2 1회를 수행하고 같은 원인 재실행은 2회까지만 한다. 세 번째가 필요하면 중단해 코디네이터에게 보고한다. 현재 문서 단계의 입력 hash/링크/정책 대조를 PG17 불변식 통과로 쓰지 않는다.

PR 전 `work project wiki-flush sellerOrder --into <이 워크트리>`를 실행해 대기 줄을 같은 PR에 포함한다. 원본 위키와 wiki/log.md를 손으로 수정하지 않는다. 브랜치 commit/push·초안 PR 후 동일 head의 setup/static/unit/build/integration/contract/e2e-smoke **필수 7잡 성공과 run.headSha 일치**를 확인해 run 링크·검증 보고서를 넘긴다. e2e-smoke가 CI_PLAN §3-1의 보류 모드이면 “보류·검사 0건”을 명시하고 브라우저 검증 통과로 쓰지 않는다. CI/검수 대기는 완료 기준 충족과 구분한다. 병합/원장 완료는 코디네이터와 개발 총괄 소유다.

## 10. 사전 검토 요청 두 쟁점

1. **저장 구조/호환:** 불변 완성판+동일 공급처 현재 참조, 옵션+공급처 품목명, 파일 생성 시 판 선택→freeze 때 선택 snapshot 고정, 구 파일ID 유지와 legacy 무추정의 안을 승인할 수 있는가? DB 외부 API/BE 후속 소유자에게 §2·5·6의 인수 조건을 연결해 달라.
2. **원문 미정값:** DR-016의 30일 제안·시계 원점/백업 경계, 진단의 구체 허용 기계 식별자, 발주 날짜 표시 표현은 어떤 승인 원본으로 고정할 것인가? 이 초안은 임의 목록/기간을 정하지 않았으며 정책 소유자가 원본을 보강하거나 현재 값의 승인 근거를 주기 전 해당 제약·보관 동작을 확정하지 않는다.

CORE_VALUE 끝 점검: 상품→옵션의 품목명과 상품주문별 제외 내역을 유지하고 공급처는 전달 묶음으로만 사용한다. 연결 필요·누락을 숨기지 않고, 모르는 값/legacy를 0·빈 성공·현재 값으로 바꾸지 않는다. 새 최상위 화면·매출/이익 계산 정책은 추가하지 않는다.
