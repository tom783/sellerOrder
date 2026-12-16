# T277-79 표시줄 승인·listing별 적용 저장 변경안

판: 제안 2 · 주인: 데이터베이스 설계 · 상태: R114·R115 조건 및 기획 #87 고정판 반영, API 한정 재검토·기획 main 반영·개발 총괄 최종 검수 대기.
승인 입력은 DB.md §17과 [검토 기록](T277-79-mapping-verification.md), 질문·후속 카드는 [협의 인계](T277-79-mapping-handoff.md)를 따른다. 이 문서는 실행 SQL이 아니다.

## 1. 확정 정책 입력과 남은 수렴

R110과 병합된 기획 #77은 표시줄 키 두 영역, 원문 정확값, 모든 구성 listing에 적용, 이후 같은 값의 자동 적용을 확정했다. R111은 `Listing.id`를 저장행 UUID로 보존하고 SCR-05 그룹 표현을 별도로 수렴하도록 답했다. R112는 저장 모델·collation·혼합 재확인 상태를 이번 후속 범위로 지정했다. 그 답이 이번 모델의 승인을 대신하지 않는다.

추가 정책 입력은 [기획 #87 고정판](https://github.com/tom783/sellerOrder/blob/08dd634a6ff562becd585a15f4059ccc17d35e60/docs/SERVICE_SPEC.md)의 BR-007·TRN-MAP-05/07/08·SCN-MAP-06~08이다. 12/17 원격 조회 시 OPEN·미병합이며, 정책 답이 왔다는 사실을 main 반영/구현 승인으로 바꾸지 않는다. R114/R115는 앞선 0834a4c를 검토한 조건부 의견이고 #87을 소비한 최종 교차 승인 답은 아직 아니다.

| 구분 | 내용·이번 취급 |
| --- | --- |
| 확정 | 외부 ID 있음: K=(seller, source, external_id 영역, external_product_id, option_text_raw). 없음: K=(seller, source, raw_name 영역, product_name_raw, option_text_raw). 영역 간 문자열 충돌을 합치지 않는다 |
| 확정 | 같은 권한·활성 조건·snapshot의 구성행을 먼저 묶고 발견됨/제안있음 존재로 연결 필요를 판정한다. 목록·페이지·전체 수와 승인 키의 동치가 같아야 한다 |
| 확정 | 미연결 전부 적용과 이후 같은 값 자동 적용은 단일 대표행 연결로 충족하지 않는다. BR-004 취소 보류·이미 발주된 이행 snapshot 불변은 유지한다 |
| P1 정책 답 확정·#87 미병합 | 발견됨만 있는 줄은 추가 확인 없이 연결한다. 기존 연결 행(연결됨/재확인필요)이 섞여 X→Y로 바꾸면 현재/새 연결과 영향 미발주 주문 수를 보이고 한 번 더 확인한다. 확인 후 줄 전체·그 미발주 주문이 Y를 따르고, 확인 취소는 전체 무변경. 기발주는 불변(TRN-MAP-08) |
| P2 정책 답 확정·#87 미병합 | 같은 외부 상품 ID라도 승인 당시 상품명/옵션 원문과 하나라도 정확값이 다르면 재확인필요·새 주문 매칭 필요, 기존 연결 유지. ID 없는 경로의 이름/옵션 변경은 새 줄(발견됨)+이전 연결 제안. 상품명은 ID 영역의 K가 아니라 변경 중지 근거(TRN-MAP-05) |
| P3 정책 답 확정·#87 미병합 | 연결은 항상 미래 같은 값의 규칙 저장. applyFuture=false/이번만 연결 없음. 해제는 줄 전체 parent 퇴역이며 이후 같은 값은 자동 적용 없이 연결 필요. listing별 제외/별도 미래 적용 여부 열은 두지 않음(TRN-MAP-07) |

R115의 종전 P3 보류는 위 최신 정책/개발 총괄 전달로 해제됐다. 잠정 미래 적용/개별 제외 열 가능성은 폐기한다. 다만 #87 main 반영·새 정책에 대한 API 한정 검토·최종 계약 검수 전에는 **해제 writer와 자동 child 생성 모두 닫는다**. 부분 연결·조용한 기존 연결 변경은 허용하지 않는다. 확인/집합 불일치의 DTO·오류는 API author가 별도 수렴한다.

## 2. 최소 모델 대안과 추천

| 대안 | 장점 | 비용·판정 |
| --- | --- | --- |
| A: 현 단일 rule 유지, 대표 listing 선택 또는 listing마다 같은 exact rule 복제 | 열 변화가 작아 보임 | 대표 선택은 누락, 복제는 `mapping_exact_active` 위반. 그 UNIQUE만 삭제하면 이후 자동 적용에 서로 다른 승인 결과가 경합한다. 제외 |
| B: `mapping_rules`를 listing 없는 공통 규칙으로 바꾸고 새 적용 관계 추가 | 공통 승인과 적용을 분리 | `fk_277`의 참조 대상을 대체해야 하고 기존 rule을 listing 적용으로 읽는 공개 주문서·함수·이력 계약을 폭넓게 전환해야 함. 유효한 대안이나 이번 최소 변경으로 추천하지 않음 |
| C: 공통 승인 `mapping_approvals` 1개 추가, 현 `mapping_rules`를 listing별 승인 적용판으로 유지 | 기존 rule UUID·주문 FK·listing별 reader 의미를 보존하며 승인 중복을 parent에서 막음 | 신규 parent 및 불변식/호환 전환 필요. exact UNIQUE의 소유 위치를 parent로 이동해야 함. **추천·승인 대기** |
| D: 새 표 없이 같은 K의 활성 rule은 옵션·배수가 같도록 EXCLUDE 제약으로 대체 | listing별 복수 적용과 기존 fk_277을 작은 변경으로 유지 가능, `btree_gist` 필요 | listing과 무관한 공통 승인 사실·퇴역·이후 자동 적용의 주체를 담지 못함. K의 마지막 listing이 없어도 남을 승인 수명주기가 필요하여 기각. SQL·extension 도입 없음 |

선택 이유는 이미 승인된 복수 listing 요구다. 미래의 임의 N:M 확장을 위해 범용 연결/JSON 모델을 만들지 않는다. C에서 업무상 승인 규칙은 parent 하나이고, 기존 이름 `mapping_rules`는 그 승인이 개별 listing에 적용된 불변 판을 뜻한다. API에 이 내부 구분을 그대로 노출할 의무는 없다.

```mermaid
erDiagram
  MAPPING_APPROVALS ||--o{ MAPPING_RULES : "하나의 승인에서 listing별 적용"
  SALES_LISTINGS ||--o{ MAPPING_RULES : "과거 적용판 보존"
  SALE_OPTIONS ||--o{ MAPPING_APPROVALS : "승인 대상 옵션"
  MAPPING_RULES |o--o{ ORDER_ITEMS : "기존 fk_277 유지"
```

## 3. C안의 논리 열·관계

새 이름은 제안이며 실제 DDL 이름은 후속 구현에서 고정한다. PostgreSQL 17·현 dbmate migration/Kysely 타입 생성을 유지한다.

| 저장 대상 | 제안 열·불변식 |
| --- | --- |
| `mapping_approvals` | id, seller_id, sales_source_id, identity_kind(external_id/raw_name), external_product_id?, product_name_exact?, option_text_exact, sale_option_id, quantity_multiplier>0, revision>0, approved_by, approved_at, origin_receipt_id?, retired_at?, created_at. 식별·대상·배수·승인 사실은 생성 후 불변 |
| external_id 영역 shape | external_product_id 비NULL, product_name_exact NULL. 이름을 외부 ID 대신 넣지 않는다. 빈 외부 ID는 NULL로 임의 변환하지 않으며 유효성 정책은 기존 수집 계약 유지 |
| raw_name 영역 shape | external_product_id NULL, product_name_exact 비NULL. 옵션은 두 영역 모두 비NULL이며 빈 문자열도 정확값. discriminator와 NULL 조합을 CHECK로 강제 |
| parent UNIQUE | 활성 external_id: (seller,source,external_product_id,option_text_exact), 활성 raw_name: (seller,source,product_name_exact,option_text_exact). 각각 identity_kind 조건과 retired_at IS NULL의 부분 UNIQUE. NULL을 sentinel로 합치는 COALESCE 키를 쓰지 않음 |
| `mapping_rules` | 기존 id/listing_id/source/option/output/배수/revision/승인 사실·retired_at을 보존. approval_id 추가. external_product_id는 신규 ID 없는 적용을 위해 nullable로 전환 필요. 승인 당시 `product_name_snapshot`과 `name_evidence_origin` 추가 제안. seller_confirmed/automatic_copy/legacy_verified는 근거 원문 비NULL, legacy_unknown은 NULL. origin은 이름 근거의 출처이며 개별 제외 표시가 아님 |
| child UNIQUE | (seller,listing_id) 활성 적용 하나. 같은 승인+listing의 유효 적용 중복도 이 제약으로 막는다. 같은 listing의 과거 retired 판은 여러 개 보존. parent의 키 UNIQUE가 설치·검증된 뒤 기존 `mapping_exact_active`를 대체 |
| parent-child FK | parent에 UNIQUE(seller,id,source,sale_option_id,quantity_multiplier)를 두고 child의 같은 열+approval_id로 복합 참조. tenant·판매 경로·판매 옵션·배수가 따로 존재하기만 하는 오류를 거부 |
| listing·order FK | child의 `fk_273`(seller,source,listing)와 order의 `fk_275/276/277` 유지. `fk_277`의 rule ID는 parent ID로 바꾸지 않음. 주문마다 자신의 listing에 해당하는 child ID를 참조 |
| nullable 주문 shape | `mapping_rule_id IS NOT NULL`이면 listing_id·sale_option_id 모두 비NULL인 CHECK 추가 제안. NOT VALID로 설치→기존 데이터 검사/승인된 보정→VALIDATE 순서. NOT VALID여도 새/변경 행에는 적용되므로 신구 writer 전환과 함께 검증. MATCH SIMPLE의 부분 NULL 우회 차단, rule 없는 수동/미연결 경로는 조사 후 보존 |
| 감사·접수 | 새 parent의 사람 승인은 기존 seller·actor·operation·key 범위 `command_receipts`에 귀속. 같은 seller receipt FK와 승인 actor 소속 검증. 자동 child 생성은 parent 승인 사실을 상속하며 현재 자동 실행을 새 사람 승인으로 기록하지 않음. 실제 적용 시각은 created_at·처리 사건으로 구분 |

`mapping_rules.revision`은 해당 parent 승인 판을 상속한다. child ID는 listing마다 다르다. 재승인 시 기존 parent/child 출력 열을 UPDATE하지 않고 retire+새 판으로 생성한다. 과거 주문/공개 주문서가 참조한 UUID·revision·배수는 남는다. 기술적 backfill은 새 판매자 승인으로 간주하지 않는다.

P2의 이름 근거는 **같은 불변 parent에 속하며 판매자가 승인한 child snapshot 집합**으로 저장하는 기술안을 제안한다. 최초/재승인 transaction에서 확인받은 전체 구성행 각각의 상품명 원문을 seller_confirmed로 고정한다. 이 출처는 새 parent의 같은 승인 receipt·판매자 확인 transaction에서만 허용하고 자동 경로/일반 직접 DML이 주장하지 못하게 제한한다. legacy_verified도 승인 당시 원문을 검증한 제한 이관 경로만 허용한다. 기존 listing은 자신의 승인판 원문과 비교하므로 다른 구성행의 이름과 우연히 같아져도 변경 중지를 우회하지 못한다. 새로운 listing은 동일 parent의 seller_confirmed 또는 역사적 승인 근거를 확인한 legacy_verified snapshot과 이름·옵션 원문이 정확히 같을 때만 automatic_copy child를 생성할 수 있다. 생성 함수/제약 트리거는 parent 귀속·원문·출처를 검사하고 자동 child의 이름으로 승인 근거 집합을 넓히는 쓰기를 거부한다.

ID 영역의 한 K에 판매자가 서로 다른 이름을 실제로 확인한 경우 각 원문을 모두 남기며, 현재 임의 대표행·최신 이름을 승인 기준으로 택하지 않는다. 이 frozen 근거 집합의 채택은 이번 DB 기술 제안으로 API 한정 재검토/총괄 최종 검수 대상이다. 근거가 없거나 비교되지 않은 새 이름이면 자동 적용을 멈추고 재확인필요·새 주문 매칭 필요로 둔다. legacy_unknown은 현재 이름으로 채우지 않고 사람의 재승인으로 새 parent/child 판을 만들어야 한다. 원문 변경 뒤에도 과거 child·주문·기발주 snapshot을 보존한다.

## 4. DB 강제와 BE 책임의 경계

| 불변식 | DB 제약·제한 경로 제안 | BE 책임 |
| --- | --- | --- |
| MAP-I1 표시줄 동치=승인 동치 | 두 partial UNIQUE·shape CHECK·정확값 동치. parent는 (seller,source)→sales_sources와 (seller,sale_option)→sale_options를 각각 FK로 참조. sale_options에 source 열이 있는 것처럼 연결하지 않음. child는 parent의 seller/source/옵션/배수를 복합 참조 | §3.2/Q03과 같은 영역·원문·활성 조건. 읽기 snapshot의 opaque ID를 쓰기 capability/저장행 UUID로 대체하지 않음 |
| MAP-I2 parent-child-listing 일관성 | 복합 FK+신규 child 생성 시 제한 함수/제약 트리거가 child exact 값=parent K=해당 listing의 현재 원문 K, 승인 revision/actor/time 일치를 검사. parent+listing 잠금으로 동시 변경 방지 | 현재 권한·기기/복구 차단·판매자 승인 대상/원문을 재조회해 검증 |
| MAP-I3 한 listing의 현재 적용 하나 | 활성 child UNIQUE. child 출력·parent 귀속은 불변, retire만 허용하고 퇴역 판 재활성화 금지. parent retirement 뒤 새 자동 child 생성 거부 | 승인 교체는 같은 transaction에서 현재 child 정리·새 child 생성·상태 사건 기록. legacy 한 listing 다중 활성은 이관 중단 |
| MAP-I4 주문 참조는 자신의 적용판 | 기존 fk_277과 fk_273/276·주문 shape CHECK. 다른 tenant·source·listing·sale_option child 참조 거부 | 새 주문은 K로 parent·P2 승인 근거를 검사하고 **자신의 listing child**를 확보한 뒤 참조. parent UUID 직접 대입 금지. 해제 후 parent 없음은 자동 생성/적용 없이 연결 필요 |
| MAP-I5 변경 후 자동 승계 중지 | 새 적용 진입 시 parent 유효·현재 원문·§3의 승인 근거 출처/불변성을 제한 경로/생성 일치 trigger가 검사. 이전 child 원문·출처를 소급 수정하거나 자동 child로 근거 집합을 확장하지 못함 | ID 영역의 이름/옵션 변화는 재확인필요·새 주문 매칭 필요·기존 연결 유지. ID 없는 K 변화는 새 발견 줄+이전 연결 제안. 미상 legacy 이름은 재승인 전 자동 적용 차단 |
| MAP-I6 줄 전체 원자성 | 모든 child·주문 재지정 대상·state_events·receipt가 한 transaction에. 일부 성공 금지. FK만으로 행 전체 열거/phantom 해결 주장하지 않음 | 아래 잠금·구성 집합 검증, 취소 보류·기발주 불변·기획이 정한 기존 주문 변경 경계 |
| MAP-I7 이력·삭제 | parent/child는 업무 참조 RESTRICT·retire, seller RLS·FORCE RLS·기존 제한 역할. 불변 snapshot guard의 신규 nullable 열 처리 포함 | BR-009 보존/파기·복구 절차 연계. PII 원 payload나 응답 전문 복사 없음 |

원문 변화 때문에 과거 child가 현재 listing K와 달라질 수 있다. 따라서 과거 child에 현재 listing의 변경 가능한 원문으로 영구 FK를 걸지 않는다. 생성 시 일치를 강제하고, 이후 변경은 재확인 상태로 드러내며 역사 참조를 보존한다. 재확인으로 보류된 child가 남아 있다는 것과 현재 자동 적용 허가는 다르다. 활성 parent를 과거 주문 FK의 조건으로 삼아 퇴역 때 과거 주문이 깨지게 하지 않는다.

P1의 X→Y 확인 뒤 기존 parent와 전체 현재 child를 retire하고 새 parent/child를 만든다. 잠금 아래 최신 취소/발주 상태를 확인한 미발주 주문만 새 연결을 따르며 기발주·공개 고정 선택판은 소급 재지정하지 않는다. 확인 취소는 업무 변경 없음이다. P3의 해제는 parent와 줄 전체 현재 child 퇴역·해제 사건·listing 상태를 원자 처리하고 이후 같은 K의 자동 적용을 막는다. 과거 주문 FK는 퇴역 판을 계속 참조할 수 있다. 과거 미발주 주문의 해제 시 상태/참조 정리 세부는 기존 TRN-MAP-07 의미와 API author의 후속 계약에서 수렴하며 기술적 backfill로 먼저 바꾸지 않는다.

## 5. 원문과 collation

지정 schema에서 `mapping_rules.external_product_id/option_text_exact`에는 `COLLATE pg_catalog."C"`가 있고 `sales_listings.external_product_id/product_name_raw/option_text_raw`에는 명시 collation이 없어 PG17 DB 기본값을 상속한다. **제안 1의 “명시 collation 부재로 등가 비교 동치를 증명할 수 없다”는 주장을 정정한다.** PG17 DB 기본 locale에는 비결정적 비교 옵션이 없고 deterministic text의 `=`·UNIQUE는 같은 byte sequence만 같은 값으로 취급한다. 명시 C가 없다는 사실 자체는 이 원문 동치의 결함이 아니다.

**필수:** 문자열 cursor·정렬·범위 조건·tie-break에는 명시 `COLLATE pg_catalog."C"`를 일관되게 적용하여 locale에 따른 순서 차이로 누락/중복이 생기지 않게 한다. 해당 정렬 인덱스/범위 비교도 같은 collation을 소비해야 한다. **선택:** listing 원문 열 자체의 C 전환은 정확값 동치 확보를 위한 필수가 아니며 후속 migration에서 필요성·인덱스/lock 영향을 판단한다. 새 parent/child의 식별·snapshot 열은 기존 exact 열처럼 C로 선언하는 안을 유지한다. 이번 PR은 열/쿼리를 바꾸지 않는다. cursor/그룹 token도 영역·각 값 길이·원문을 보존하고 단순 이어붙임·정규화·hash만으로 동등 판정하지 않는다.

trim/lower/공백 축약·Unicode NFC/NFD 정규화를 적용하지 않는다. `ABC`/`abc`, `감귤`/`감 귤`, `블랙/L`/`블랙 / L`, `''`/공백, 같은 모양의 Unicode 조합 차이를 구분한다. 새 Unicode 사례는 원문을 변환하지 않는다는 저장 제안이며 기획이 다른 동치를 정하면 상류 계약부터 바꿔야 한다. 외부 ID 영역의 상품명은 K가 아니라 BR-007 변경 중지 판단용 snapshot이다(P2).

기술 근거: PG17 [CREATE DATABASE](https://www.postgresql.org/docs/17/sql-createdatabase.html) Notes의 DB locale 제한과 [CREATE COLLATION](https://www.postgresql.org/docs/17/sql-createcollation.html) DETERMINISTIC의 bytewise tie 비교를 대조했다. [collation §23.2.2.4](https://www.postgresql.org/docs/17/collation.html#COLLATION-NONDETERMINISTIC)는 deterministic 동치를 설명한다. R115 리뷰어는 임시 PG17.12에서 ABC≠abc·감귤≠감 귤을 시험했다고 보고했으나 이 워커는 문서/제약만 대조했고 해당 시험을 직접 실행하지 않았다. 운영 검증도 아니다. [제약 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)에 따라 타 행 일치는 CHECK 하나로 대신하지 않는다.

## 6. 트랜잭션·경합·재시도 제안

R114는 명령 접수별 잠금 이후 **관련 source 전부를 ID 순으로 먼저 잠그는** 제안을 조건부 수용했다. 존재하지 않는 K의 listing 삽입을 같은 진입점으로 직렬화한다. 현 `so_mutation_rank`에는 sales_sources가 없으므로 source는 별도 선행 계층이다. 승인·해제·수집·직접/엑셀 확정·원문/상태 변경·자동 적용 모두가 참여하며 직접 DML 권한으로 우회할 수 없도록 제한 함수/권한 또는 동등한 DB 가드가 필요하다. 실제 FK/부모 행의 숨은 잠금까지 포함한 전체 순서는 최종 API/BE 수렴·후속 PG17 경합 시험 대상이다. 성능 보장은 없다.

1. 현재 권한/fence 검사→`commands.ts`의 같은 명령 접수별 잠금→digest 검사/receipt 조회. 같은 key·같은 지문은 원 승인/적용판을 복원할 정제 참조를 현재 권한으로 재생한다. 이후 구성 변경이나 낡은 CAS로 재거절하지 않는다. 최신 Listing 재조회로 원 결과를 바꾸지 않으며 다른 지문은 충돌이다. 지문은 그룹 대상·최초 쓰기 전제·옵션/배수·1단계의 항상 미래 적용 의미를 포함하고 false를 true로 바꾸지 않는다.
2. 최초 요청만 관련 source 전부를 ID 순으로 먼저 잠그고 대기 뒤 최신 snapshot에서 구성행을 다시 읽는다. 이전/새 연결과 준비 변경의 영향 root 전체를 모아 `so_lock_mutation_roots`의 rank/UUID 순서로 쓰기 전 한 번에 선잠금한다. root/listing을 잡은 뒤 source로 역진입하는 경로는 금지한다. parent·주문/이행과 FK/부모 잠금까지 포함한 전체 순서의 최종 고정은 재검토 대기다.
3. 서버가 인가된 K를 복원하고 전체 구성원·원문·상태·현재 연결·관련 root revision·P1 확인 내용을 재대조한다. 읽기 snapshot ID는 쓰기 capability가 아니다. 집합/판/영향이 다르면 전체 무변경·재조회다. 구체 쓰기 전제/DTO/오류는 API author 소유다.
4. #87 및 API 계약 수렴 뒤 parent 한 판과 각 listing child를 만들거나 같은 유효 판을 재사용한다. P1은 X→Y와 미발주 주문 수의 명시 확인을 요구한다. 잠금 아래 최신 취소/발주 상태를 재조회하여 승인 범위만 갱신하며 실패하면 전체 rollback한다. G09-A의 SKU/공급처/스케줄 원자 저장과 결합하고 child별 전파로 같은 root를 중복 증분하지 않는다.
5. 주문별 적용 child 참조·상태 사건·필요한 기존 outbox·receipt 결과를 같은 transaction에 저장한다. 연결 성공이 자동 발주 승인은 아니며 BR-004와 현재 준비 조건을 별도로 검사한다.
6. 승인 뒤 도착한 새 listing/주문은 source 잠금 아래 K→현재 parent→§3의 P2 승인 근거→자신의 child 순으로 검사한다. 승인 전에 commit된 새 구성행은 최초 요청의 구성 불일치다. P3 해제로 parent가 없거나 퇴역했으면 child를 자동 생성/적용하지 않고 연결 필요로 남긴다. 이름이 승인 근거와 다르거나 미상이면 P2대로 중지한다. 이 자동 생성과 해제 writer는 최신 정책/API 재검토·최종 수렴 전 개방하지 않는다.

동시 동일 승인: partial UNIQUE가 마지막 방어이며 충돌 시 성공인 척 결과를 합치지 않는다. 동시에 다른 옵션을 승인하면 직렬화 후 stale 조건을 충돌로 처리한다. deadlock/serialization failure는 전체 transaction을 제한 횟수로 재시도하고 재인가·멱등 확인 뒤 최초 접수인 경우만 현재 CAS를 검사한다. UNIQUE 위반은 무조건 retry하지 않고 기존 승인 결과와 digest/출력을 대조한다. 최초 업무 내용과 receipt는 함께 rollback하고 응답 유실 뒤 재생은 parent/child/사건/root 증분을 늘리지 않는다. 재시도 한도/지연은 BE 계약에서 확정한다.

READ COMMITTED의 단순 구성행 SELECT FOR UPDATE는 아직 없는 listing을 잠그지 못한다. [PG17 격리 문서](https://www.postgresql.org/docs/17/transaction-iso.html)의 phantom/재시도 의미를 참고했다. 경로 잠금 참여 검증 또는 동등한 SERIALIZABLE 전체 재시도 증거 없이는 “줄 전체”를 보장했다고 하지 않는다. 외부 서비스 호출·파일 생성 중 DB 잠금은 유지하지 않는다.

## 7. 기존 데이터·reader/writer 전환과 중단

실제 데이터 수·분포는 조사하지 않았다. 아래는 이관 계획이며 아직 실행하지 않았다.

| 단계 | 변경·호환·다음 단계 조건 |
| --- | --- |
| 0 조사·승인 | 현재/퇴역 rule, 한 listing 다중 활성, 원문-규칙 불일치, NULL shape, orphan, parent 후보별 서로 다른 옵션/배수·승인판과 승인 당시 이름 근거를 읽기 전용 조사. 운영 데이터 조사/이관은 별도 승인. #87 main 반영·그 정책을 소비한 API/BE·개발 총괄 최종 입력판 고정 전 구현 금지 |
| 1 확장 | 신규 parent와 child nullable approval_id/snapshot/근거 출처 및 제약을 후속 migration으로 추가하되 기존 exact UNIQUE/NOT NULL/fk_277 유지. 주문 nullable shape CHECK는 NOT VALID로 설치해 신규/변경 쓰기부터 강제. 기존 writer의 parent 보강 경로를 준비하거나 중지. ID 없는 쓰기·복수 listing·해제·자동 child 생성은 닫힘 |
| 2 보존 backfill | 기존 각 rule UUID·listing·출력·revision·승인 사실·retired_at을 유지하며 대응 parent를 만든다. 활성 exact 키가 같다는 이유로 과거 승인을 합치지 않는다. legacy receipt가 없으면 origin_receipt_id NULL과 이관 증거를 남기고 승인 사건을 만들지 않음. 승인 당시 상품명 근거가 없으면 현재 이름을 당시 snapshot으로 꾸미지 않고 legacy_unknown으로 취급해 새 자동 적용 차단 |
| 3 검증·읽기 전환 | 기존 데이터 검사→승인된 보정/예외 확인→shape CHECK VALIDATE의 순서를 지킨다. approval_id 필수화·parent-child FK·활성 child UNIQUE와 제한 경로 검증. schema-security·ACL·retention/파기 FK graph·공개 선택판 guard·mutation·types·fixture 영향을 대조. 기존 listing별 역사 reader는 child ID를 유지하고 그룹 수를 parent 수로 대체하지 않음 |
| 4 쓰기 전환 | 구버전 writer/수집기·원문 정규화 client와 false/단일 해제 허용 경로의 차단·교체 확인. parent UNIQUE 검증 뒤 `mapping_exact_active` 대체·child external ID NOT NULL 완화. cursor/정렬/범위/tie-break의 명시 C와 인덱스 일치 필수, listing 열 C 전환은 선택. 새 형식 허용 뒤 옛 writer 복귀 불가 기록 |
| 5 개방 | 별도 DB 구현의 PG17 실제 시험+동일 head CI+API/BE 인수 뒤 기능 개방. SCR-05 writer/API 구현은 본 계약 병합 뒤의 별도 작업. 운영 전환은 오너 승인 뒤 DevOps |

backfill은 원 rule→parent를 안정적으로 기록하여 재시작해도 중복 생성하지 않는다. 이관 중 새 writer가 동시에 만드는 rule을 놓치지 않도록 짧은 writer 중지/최종 delta 검증 방식을 제안한다. 무중단 dual-write 성공을 증거 없이 전제하지 않는다. 기존 승인값에 불일치가 있으면 자동으로 큰 revision·최근값·대표 listing을 고르지 말고 중단·기획/개발 총괄에 반환한다.

현 `so_snapshot_immutable`은 `to_jsonb`로 비교하므로 새 nullable 열의 NULL→backfill 값도 그대로는 거부한다. 이관 revision의 제한된 backfill 경로에서 **새 열만 최초 1회** 채우도록 guard를 보강하고, 기존 id/listing/원문 키/출력/배수/revision/승인 actor·시각은 전후 바이트/값 동일을 검사해야 한다. 전역 trigger 비활성화·일반 앱 역할의 이관 예외는 허용하지 않는다. backfill 뒤에는 parent 귀속과 snapshot을 포함해 불변으로 닫고 이 guard 전환/재시작을 실제 upgrade 시험에 포함한다.

R114는 고정 main의 앱에서 직접 mapping_rules reader/writer를 찾지 못했다고 보고했다. 존재하지 않는 앱 소비자를 단정하지 않는다. exact 키→단일 rule 방식의 소비자가 추가 조사에서 발견되면 K→유효 parent→자기 listing child로 전환한다. 실제 DB 소비자는 `so_form_selection_guard`·`so_public_line_guard`·`so_domain_integrity`·`so_mutation_targets/so_mutation_propagate`이며 활성 child·parent 효력·P2 근거·root 중복 증분/잠금 순서를 후속 검증한다. `public-order-fixture.ts`, `verify-public-order-concurrency.ts`, `verify-g09.ts`, `verify-supply-cost-concurrency.ts`의 직접 rule 작성과 `packages/db/src/database.ts` 생성 타입도 전환 대상이다. 신규 선택은 현재 유효 child, 역사 조회는 저장된 child UUID를 소비한다. 이번에는 소비자를 수정하지 않았다.

기존 API 의미는 R114의 비교 입력이지 #87 뒤에도 보존할 정책이 아니다. `Listing.id` 저장행 UUID는 유지한다. snapshot 표시줄 ID를 기존 updateMapping/unlinkMapping에 넣거나 기존 endpoint의 단일 200 Listing을 그룹 결과로 몰래 확대하지 않는다. savePreparationRows의 RowReceipt·줄별 경계도 별도 영향 검토가 필요하다. #87의 항상 규칙 저장·줄 전체 해제에 맞춰 applyFuture를 제거/true 고정하고 false는 명시 거부해야 하며, 기존 listing별 unlink가 그룹 변경을 하게 되는 대상/확인·응답/버전 호환을 API author가 개정해야 한다. API의 새 입력 판·기존 client 차단/전환 계획이 없으면 writer를 열지 않는다. false를 true로 조용히 해석하거나 옛 단일 해제를 계속 허용하지 않는다.

중단 조건: 승인 정책 공백, source/tenant/출력/원문 불일치, 신구 writer 혼재, 미상 legacy snapshot을 자동 허용, 복수 활성 child, 멱등 재생 시 추가 사건, 구성 집합 일부 누락, 실제 migration lock/시간 예산 초과, 과거 주문/이행/선택판 변경. 중단 시 해당 기능을 닫고 마지막 성공 revision·receipt·차이를 보존한다. 신규 형식 데이터가 생긴 뒤 NOT NULL/옛 UNIQUE를 즉시 복구하는 down은 불가하므로 writer 중지 후 수정 migration으로 전진 복구한다. 데이터 삭제·과거 rule 합치기를 롤백 수단으로 쓰지 않는다.

## 8. 수렴에 필요한 남은 근거

R114의 0834a4c 조건부 동의와 R115의 같은 판 사전 검토 5조건을 반영했다. P1~P3 정책은 #87 08dd634에 있으나 main 미반영이며, 현재 API #83의 최신 head가 바뀌었다는 사실을 R114 지정 입력 a1fd715의 승인 대용으로 쓰지 않는다. 남은 것은 #87을 소비한 API 한정 재검토(그룹 쓰기 전제·항상 미래 적용/줄 전체 해제 호환·잠금 전체 순서·P2 이름 근거), #87 main 반영 재확인 및 **모든 회신을 반영한 같은 최종 head**의 개발 총괄 검수다. 코디네이터가 이 순서로 검토를 요청한다. 최종 수렴·원장 완료·의존 구현·해제 writer/자동 child 생성 개방은 하지 않는다.
