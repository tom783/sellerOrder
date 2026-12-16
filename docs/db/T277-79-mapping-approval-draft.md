# T277-79 표시줄 승인·listing별 적용 저장 변경안

판: 제안 3 · 주인: 데이터베이스 설계 · 상태: R116 조건부 동의와 기획 #87 main 병합판 반영, 신규 listing의 다중 이름 근거 재사용 한 건 기획 확인·개발 총괄 최종 검수 대기.
승인 입력은 DB.md §17과 [검토 기록](T277-79-mapping-verification.md), 질문·후속 카드는 [협의 인계](T277-79-mapping-handoff.md)를 따른다. 이 문서는 실행 SQL이 아니다.

## 1. 확정 정책 입력과 남은 수렴

R110과 병합된 기획 #77은 표시줄 키 두 영역, 원문 정확값, 모든 구성 listing에 적용, 이후 같은 값의 자동 적용을 확정했다. R111은 `Listing.id`를 저장행 UUID로 보존하고 SCR-05 그룹 표현을 별도로 수렴하도록 답했다. R112는 저장 모델·collation·혼합 재확인 상태를 이번 후속 범위로 지정했다. 그 답이 이번 모델의 승인을 대신하지 않는다.

정책 입력은 [기획 #87 main 병합판 38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668](https://github.com/tom783/sellerOrder/blob/38cbcbaffc4b1b189488aa7fc7a3f75ecbce9668/docs/SERVICE_SPEC.md)의 BR-007·TRN-MAP-05/07/08·SCN-MAP-06~08이다. SERVICE_SPEC.md와 planning/index.json은 지정 head 08dd634a6ff562becd585a15f4059ccc17d35e60과 각각 같은 blob임을 직접 대조했다. 종전 OPEN/미병합은 제안 2 관찰 당시 상태이며 현재는 MERGED다. R116은 DB 검토 head 2a0e81e45d5834b941d5003d04e65faf158856f6의 V1 조건부 동의로, 신규 listing의 다중 이름 근거 재사용 한 건을 기획 확인 대기로 남겼다. 구현/최종 병합 승인은 아니다.

| 구분 | 내용·이번 취급 |
| --- | --- |
| 확정 | 외부 ID 있음: K=(seller, source, external_id 영역, external_product_id, option_text_raw). 없음: K=(seller, source, raw_name 영역, product_name_raw, option_text_raw). 영역 간 문자열 충돌을 합치지 않는다 |
| 확정 | 같은 권한·활성 조건·snapshot의 구성행을 먼저 묶고 발견됨/제안있음 존재로 연결 필요를 판정한다. 목록·페이지·전체 수와 승인 키의 동치가 같아야 한다 |
| 확정 | 미연결 전부 적용과 이후 같은 값 자동 적용은 단일 대표행 연결로 충족하지 않는다. BR-004 취소 보류·이미 발주된 이행 snapshot 불변은 유지한다 |
| P1 확정·main 반영 | 발견됨만 있는 줄은 추가 확인 없이 연결한다. 기존 연결 행(연결됨/재확인필요)이 섞여 X→Y로 바꾸면 현재/새 연결과 영향 미발주 상품주문 수를 보이고 추가 확인한다. 전체 구성원과 잠금 아래 여전히 대상인 미발주 주문을 원자 변경하며 확인 취소는 무변경. 취소 보류·기발주·공개 고정 선택판 보존(TRN-MAP-08) |
| P2 확정·main 반영/한 건 미정 | 기존 listing의 상품명/옵션 정확값이 달라지면 재확인필요·새 주문 매칭 필요·기존 연결 유지. 다른 구성원의 승인 이름과 같아도 우회하지 않음. ID 없는 K 변화는 새 발견 줄+옛 연결 제안. **처음 들어온 별도 listing의 다중 이름 근거 재사용만 미정·자동 적용 닫힘** |
| P3 확정·main 반영 | 새 그룹 요청의 applyFuture 필드는 제거. 최초 false는 422 VALIDATION_FAILED이며 true로 바꾸지 않음. 해제는 현재 승인판을 확인해 parent+전체 현재 child 원자 퇴역, 이후 같은 K는 연결 필요. 해제만으로 기존 미발주 주문 일괄 재지정은 추가하지 않음. 개별 제외/별도 미래 적용 여부 열 없음(TRN-MAP-07) |

R115의 종전 P3 보류는 해제됐고 잠정 미래 적용/개별 제외 열안은 폐기했다. 다만 P2 한 건의 정책 확인·최종 DB 계약 검수와 별도 신규 쓰기 API 개정·DB 구현/검증 전에는 **해제 writer와 자동 child 생성 모두 닫는다**. 부분 연결·조용한 기존 연결 변경은 허용하지 않는다. 확인/집합 불일치의 DTO·오류는 API author가 별도 수렴한다.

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

P2의 이름 근거 저장은 R116에서 조건부 유지했다. `seller_confirmed`는 **그 승인 transaction에서 실제 표시하고 판매자가 확인한 원문만** 기록한다. UI에 대표 이름 A만 보였다면 다른 구성행의 B를 이 출처로 저장할 수 없다. 같은 승인 receipt/새 parent transaction의 제한 경로만 이 출처를 만들며, legacy_verified도 **같은 승인판 당시 원문을 입증한** 제한 이관만 허용한다. 현재 이름/automatic_copy로 다른 listing의 근거를 추가하지 않고 새 parent 판에 옛 이름을 자동 승계하지 않는다.

기존 listing은 자신의 적용판 원문과 비교한다. A→B로 바뀌었다면 같은 parent의 다른 listing에 B 승인 근거가 있어도 재확인필요·새 주문 매칭 필요이며 기존 연결을 보존한다. legacy_unknown은 현재 이름으로 채우지 않고 재승인 전 자동 적용을 차단한다. 원문 변화 뒤에도 과거 child/주문/기발주 snapshot을 보존한다.

**P2-NEW 기획 확인 한 건:** 같은 K의 서로 다른 이름 A·B를 판매자가 각각 실제 보고 확인한 뒤, 처음 나타난 별도 listing B가 B 근거를 재사용할 수 있는가. #87은 기존 listing의 변경은 다루지만 이 경우는 명시하지 않았다. 제안 2의 허용 가능성 서술을 확정 정책으로 쓰지 않으며, 이 다중 이름 재사용 자동 적용은 닫는다. 현재 임의 대표 이름 하나를 고르거나 일부 근거를 버려 해결하지 않는다. 승인 근거 저장과 신규 listing이 이를 재사용할 권한은 별개이며, 생성 일치 guard는 미결 경우의 자동 child 생성을 거부해야 한다. 구체 사례 두 개와 영향은 [협의 인계](T277-79-mapping-handoff.md)에 둔다.

## 4. DB 강제와 BE 책임의 경계

| 불변식 | DB 제약·제한 경로 제안 | BE 책임 |
| --- | --- | --- |
| MAP-I1 표시줄 동치=승인 동치 | 두 partial UNIQUE·shape CHECK·정확값 동치. parent는 (seller,source)→sales_sources와 (seller,sale_option)→sale_options를 각각 FK로 참조. sale_options에 source 열이 있는 것처럼 연결하지 않음. child는 parent의 seller/source/옵션/배수를 복합 참조 | §3.2/Q03과 같은 영역·원문·활성 조건. 읽기 snapshot의 opaque ID를 쓰기 capability/저장행 UUID로 대체하지 않음 |
| MAP-I2 parent-child-listing 일관성 | 복합 FK+신규 child 생성 시 제한 함수/제약 트리거가 child exact 값=parent K=해당 listing의 현재 원문 K, 승인 revision/actor/time 일치를 검사. parent+listing 잠금으로 동시 변경 방지 | 현재 권한·기기/복구 차단·판매자 승인 대상/원문을 재조회해 검증 |
| MAP-I3 한 listing의 현재 적용 하나 | 활성 child UNIQUE. child 출력·parent 귀속은 불변, retire만 허용하고 퇴역 판 재활성화 금지. parent retirement 뒤 새 자동 child 생성 거부 | 승인 교체는 같은 transaction에서 현재 child 정리·새 child 생성·상태 사건 기록. legacy 한 listing 다중 활성은 이관 중단 |
| MAP-I4 주문 참조는 자신의 적용판 | 기존 fk_277과 fk_273/276·주문 shape CHECK. 다른 tenant·source·listing·sale_option child 참조 거부 | 새 주문은 K로 parent·P2 승인 근거를 검사하고 **자신의 listing child**를 확보한 뒤 참조. parent UUID 직접 대입 금지. 해제 후 parent 없음은 자동 생성/적용 없이 연결 필요 |
| MAP-I5 변경 후 자동 승계 중지 | parent 유효·현재 원문·§3의 승인 근거 출처/불변성·P2-NEW 미결 자동 생성 차단을 제한 경로/생성 trigger가 검사. 현재/자동 이름으로 근거 추가·새 판에 옛 근거 자동 승계 금지 | 기존 A→B는 다른 구성원의 B 근거와 무관하게 중지. 대표 이름만 표시한 UI의 나머지 원문은 seller_confirmed 아님. ID 없는 변화는 새 발견 줄+옛 제안, legacy_unknown 차단 |
| MAP-I6 줄 전체 원자성 | 모든 child·주문 재지정 대상·state_events·receipt가 한 transaction에. 일부 성공 금지. FK만으로 행 전체 열거/phantom 해결 주장하지 않음 | 아래 잠금·구성 집합 검증, 취소 보류·기발주 불변·기획이 정한 기존 주문 변경 경계 |
| MAP-I7 이력·삭제 | parent/child는 업무 참조 RESTRICT·retire, seller RLS·FORCE RLS·기존 제한 역할. 불변 snapshot guard의 신규 nullable 열 처리 포함 | BR-009 보존/파기·복구 절차 연계. PII 원 payload나 응답 전문 복사 없음 |

원문 변화 때문에 과거 child가 현재 listing K와 달라질 수 있다. 따라서 과거 child에 현재 listing의 변경 가능한 원문으로 영구 FK를 걸지 않는다. 생성 시 일치를 강제하고, 이후 변경은 재확인 상태로 드러내며 역사 참조를 보존한다. 재확인으로 보류된 child가 남아 있다는 것과 현재 자동 적용 허가는 다르다. 활성 parent를 과거 주문 FK의 조건으로 삼아 퇴역 때 과거 주문이 깨지게 하지 않는다.

P1의 X→Y 추가 확인 뒤 전체 현재 child를 교체하고 parent는 retire+새 판으로 만든다. 확인 전제는 상품주문 **수뿐 아니라 영향 주문 ID 집합과 관련 판**을 포함한다. 잠금 아래 여전히 대상인 미발주 주문만 새 연결을 따르며 취소 보류·기발주·공개 고정 선택판을 보존한다. 같은 수여도 주문 ID가 바뀌면 전체 무변경·재조회다. P3 해제는 현재 승인판 확인 뒤 parent+전체 현재 child·해제 사건·listing 상태를 원자 처리하되 해제만으로 기존 미발주 주문을 일괄 재지정하지 않는다. 과거 주문 FK는 퇴역 판을 계속 참조한다.

## 5. 원문과 collation

지정 schema에서 `mapping_rules.external_product_id/option_text_exact`에는 `COLLATE pg_catalog."C"`가 있고 `sales_listings.external_product_id/product_name_raw/option_text_raw`에는 명시 collation이 없어 PG17 DB 기본값을 상속한다. **제안 1의 “명시 collation 부재로 등가 비교 동치를 증명할 수 없다”는 주장을 정정한다.** PG17 DB 기본 locale에는 비결정적 비교 옵션이 없고 deterministic text의 `=`·UNIQUE는 같은 byte sequence만 같은 값으로 취급한다. 명시 C가 없다는 사실 자체는 이 원문 동치의 결함이 아니다.

**필수:** 문자열 cursor·정렬·범위 조건·tie-break에는 명시 `COLLATE pg_catalog."C"`를 일관되게 적용하여 locale에 따른 순서 차이로 누락/중복이 생기지 않게 한다. 해당 정렬 인덱스/범위 비교도 같은 collation을 소비해야 한다. **선택:** listing 원문 열 자체의 C 전환은 정확값 동치 확보를 위한 필수가 아니며 후속 migration에서 필요성·인덱스/lock 영향을 판단한다. 새 parent/child의 식별·snapshot 열은 기존 exact 열처럼 C로 선언하는 안을 유지한다. 이번 PR은 열/쿼리를 바꾸지 않는다. cursor/그룹 token도 영역·각 값 길이·원문을 보존하고 단순 이어붙임·정규화·hash만으로 동등 판정하지 않는다.

trim/lower/공백 축약·Unicode NFC/NFD 정규화를 적용하지 않는다. `ABC`/`abc`, `감귤`/`감 귤`, `블랙/L`/`블랙 / L`, `''`/공백, 같은 모양의 Unicode 조합 차이를 구분한다. 새 Unicode 사례는 원문을 변환하지 않는다는 저장 제안이며 기획이 다른 동치를 정하면 상류 계약부터 바꿔야 한다. 외부 ID 영역의 상품명은 K가 아니라 BR-007 변경 중지 판단용 snapshot이다(P2).

기술 근거: PG17 [CREATE DATABASE](https://www.postgresql.org/docs/17/sql-createdatabase.html) Notes의 DB locale 제한과 [CREATE COLLATION](https://www.postgresql.org/docs/17/sql-createcollation.html) DETERMINISTIC의 bytewise tie 비교를 대조했다. [collation §23.2.2.4](https://www.postgresql.org/docs/17/collation.html#COLLATION-NONDETERMINISTIC)는 deterministic 동치를 설명한다. R115 리뷰어는 임시 PG17.12에서 ABC≠abc·감귤≠감 귤을 시험했다고 보고했으나 이 워커는 문서/제약만 대조했고 해당 시험을 직접 실행하지 않았다. 운영 검증도 아니다. [제약 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)에 따라 타 행 일치는 CHECK 하나로 대신하지 않는다.

## 6. 트랜잭션·경합·재시도 제안

R116의 수용 순서는 접수별 잠금 이후 **seller 범위의 모든 source를 ID 순으로 먼저 잠금**이다. 현 `so_mutation_rank`에는 sales_sources가 없어 source는 별도 선행 계층이다. source 비키 변경/직렬화에는 FOR NO KEY UPDATE를 우선 검토하되 키 변경/삭제와 root FOR UPDATE의 충돌은 별도 검증한다. 수집·수기/엑셀·승인·해제·원문/상태·주문 연결·자동 적용은 공통 경계에 참여해야 하며 제한 역할의 직접 DML 우회를 차단한다. 이것은 문서 수용 순서이지 실제 호출/FK/지연 제약까지 구현 검증한 순서가 아니다.

1. 현재 권한/fence→같은 접수 namespace 잠금/digest. **현재 인가 뒤 구성/CAS/확인 만료보다 먼저** 유효한 동일 접수를 재생한다. 지문은 K 복원 참조·최초 전제·확인/요청값을 포함한다. 같은 key/지문은 원 승인/적용판의 정제 결과 참조를 복원하며 최신 Listing으로 원 결과를 바꾸지 않는다. 다른 지문의 동일 key는 기존 409다.
2. 최초 실행만 seller 범위 모든 source를 ID 순으로 선잠금한다. **잠금 대기 뒤 별도 문장**에서 최신 집합을 열거한다. 이전/새 연결과 준비 변경의 영향 root 전체를 모아 `so_lock_mutation_roots`의 rank/UUID 순서로 선잠금한다. root/FK 부모를 선점한 채 source로 역진입하지 않는다.
3. 모든 root 뒤 parent/child·비root 주문/이행을 고정 테이블/ID 순으로 잠그고 전체 구성/판을 재대조한다. 안 잡은 root가 새로 필요하면 중간에 잠금을 추가하지 않고 해당 쓰기를 종료하여 처음부터 집합/순서를 잡는다. 재시도 횟수는 제한하고, 최초 확인 전제가 달라졌다면 전체 무변경·재조회다.
4. P1의 서버 발급 불투명 쓰기 전제는 현재 seller/권한·K·대상 옵션/배수·전체 구성원/원문/상태/현재 적용판·**영향 주문 ID 집합과 관련 판**을 묶는다. 같은 수여도 주문 ID가 바뀌면 불일치다. 읽기 snapshot ID만으로 쓰지 않는다. 전제 누락428/불일치412 및 새 사전 확인 응답은 API author 소유다. 확인 응답에는 현재/새 연결·영향 미발주 상품주문 수를 보인다.
5. 명시 확인한 요청만 전체 구성원과 여전히 대상인 미발주 주문에 원자 적용한다. 잠금 아래 최신 취소/발주 상태를 확인하고 취소 보류·기발주·공개 선택판을 보존한다. 적용·state_events·outbox·결과/receipt는 같은 transaction이고 공유 root는 **그룹의 실질 변경당 한 번**만 증분한다. 중간 실패는 전체 rollback이며 연결 성공이 자동 발주 승인은 아니다.
6. 승인 전 commit된 새 구성행은 최초 전제 불일치이고 승인/해제 뒤 도착한 행은 공통 잠금 아래 현재 parent·BR-007·P2-NEW 닫힘 조건을 검사한다. 해제 parent에는 자동 child/연결을 만들지 않는다. 신규 다중 이름 재사용·미상 근거를 기존 승인의 정상 자동 적용으로 우회하지 않는다. writer 개방은 최종 계약/별도 API·DB 준비 이후다.

잠금 모드와 호출 인수표는 다음과 같다. 현재 확인한 호출과 **후속 구현/실제 측정이 필요한 칸**을 구분한다. [PG17 행 잠금 표13.3](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS)에서 FOR NO KEY UPDATE는 자기 모드끼리 직렬화하고 KEY SHARE와 호환되지만, 이 사실만으로 전체 업무 경로의 deadlock 부재를 증명하지 않는다.

| 경계·현재 호출 | 현재 확인/제안 모드·순서 | 후속 실제 호출·충돌 검증 |
| --- | --- | --- |
| `Commands.execute`의 접수 namespace | 현재 pg_advisory_xact_lock(namespace hash). 현재 권한/fence 뒤·source 앞에서 동일 접수 재생/digest 판정 | 접수 row INSERT와 namespace 잠금을 구분. 현 `so_insert_command_receipt`가 effect 앞에 실행되므로 receipt의 FK 부모 잠금 시점도 추적하고 source 역진입이 생기지 않게 통합 |
| 신규 공통 source 경계 | seller의 모든 sales_sources를 ID 순, 비키 직렬화는 FOR NO KEY UPDATE 우선 검토 | 키 변경/삭제·FK KEY SHARE·기존 root FOR UPDATE·source 추가/변경 진입점의 실제 모드/호출표와 경합 시험 필요 |
| `so_lock_mutation_roots` | 현 함수는 DISTINCT root를 rank/UUID 순 FOR UPDATE. source 후 영향 root 전부를 한 번에 선잠금 | 수집·수기/엑셀·공개 주문서·발주·취소·해제 호출별 root 집합/SQL과 trigger 전파를 추적. 재대조에서 새 root면 전체 쓰기 재시작 |
| parent/child·비root 주문/이행 | 모든 root 뒤 고정 테이블/ID 순으로 변경 대상 잠금 제안 | 후속 구현에서 테이블 우선순위·SQL·FOR UPDATE/다른 모드 선택을 명시하고 order_items처럼 root인 행은 앞 단계에서 획득했음을 대조 |
| `fk_273/276/277` 및 신규 FK·지연 제약 | 부모 키 존재 검사/commit 시 지연 제약의 추가 잠금은 실제 시점·모드 확인 대상 | 제약별 부모·자식·현재 모드·트리거 호출·충돌 대상을 표로 완성. root/FK 부모 선점 후 source 역진입 거부 |
| `so_domain_integrity`·공개 선택/발주/취소 guard | 현재 DB 소비자로 확인. 새 source 경계와 parent/근거 검사 참여는 아직 미구현 | 실제 service→제한 함수→trigger→지연 제약까지 호출 trace/모드 표와 PG17 경합으로 전체 순서를 인수. 현재 문서/기존 CI로 완료 처리하지 않음 |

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

R116의 기존 API 호환 결론은 별도 그룹 쓰기다. 새 그룹 요청에서 applyFuture 필드는 제거하고 최초 false는 **422 VALIDATION_FAILED**, true로 고쳐 처리하지 않는다. 연결 필요 목록에 없는 연결 완료 줄도 현재 권한의 연결 상세에서 쓰기 대상을 확인할 수 있어야 한다. 해제는 현재 승인판을 확인하고 parent+전체 현재 child를 원자 퇴역하며 기존 미발주 주문의 일괄 재지정을 추가하지 않는다.

구 단일 PUT/DELETE의 200 Listing과 bulk RowReceipt는 **유효한 과거 접수의 원 응답 재생만** 지원한다. 신규 구버전 쓰기는 전환 안내가 담긴 명시 오류로 닫는다. 새 결과/원자성 단위는 그룹이고 일괄 연결도 listing별 RowReceipt 확장이 아니다. API.md/OpenAPI·생성 타입·웹/가져오기 client를 같은 별도 API 개정판으로 전환하고 구 경로 차단을 확인해야 개방할 수 있다. 이 DB 워커는 DTO/경로/새 확인 응답을 정하거나 해당 파일을 수정하지 않는다.

중단 조건: 승인 정책 공백, source/tenant/출력/원문 불일치, 신구 writer 혼재, 미상 legacy snapshot을 자동 허용, 복수 활성 child, 멱등 재생 시 추가 사건, 구성 집합 일부 누락, 실제 migration lock/시간 예산 초과, 과거 주문/이행/선택판 변경. 중단 시 해당 기능을 닫고 마지막 성공 revision·receipt·차이를 보존한다. 신규 형식 데이터가 생긴 뒤 NOT NULL/옛 UNIQUE를 즉시 복구하는 down은 불가하므로 writer 중지 후 수정 migration으로 전진 복구한다. 데이터 삭제·과거 rule 합치기를 롤백 수단으로 쓰지 않는다.

## 8. 수렴에 필요한 남은 근거

R116은 head 2a0e81e의 V1 조건부 동의이며 기획 main38cbcbaf를 확인한 답이다. 비교 API는 draft.8 main0dfacb5와 #83 draft.10 a1fd715이고, #83 86dcc2e의 SCR-05 쓰기 경계 유지도 확인했다. 신규 그룹 쓰기는 별도 API 개정판/소비자 전환이 필요하다. C안/FK를 다시 묻지 않고 **P2-NEW 신규 다중 이름 재사용 한 건**과 이를 반영한 같은 최종 head의 개발 총괄 검수를 코디네이터에게 넘긴다. API 두 회 검토 한도를 넘겨 직접 재질문하거나 정책을 임의 확정하지 않는다. 실제 잠금 표/PG17 검증·새 API/DB 구현 개방은 후속 범위이며 계약 최종 확정·원장 완료·병합은 하지 않는다.
