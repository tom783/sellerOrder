# T277-79 표시줄 승인·listing별 적용 저장 변경안

판: 제안 1 · 주인: 데이터베이스 설계 · 상태: API/BE·개발 총괄 등급 2 검토 및 기획 확인 대기.
승인 입력은 DB.md §17과 [검토 기록](T277-79-mapping-verification.md), 질문·후속 카드는 [협의 인계](T277-79-mapping-handoff.md)를 따른다. 이 문서는 실행 SQL이 아니다.

## 1. 확정 의미와 미확정 정책

R110과 병합된 기획 #77은 표시줄 키 두 영역, 원문 정확값, 모든 구성 listing에 적용, 이후 같은 값의 자동 적용을 확정했다. R111은 `Listing.id`를 저장행 UUID로 보존하고 SCR-05 그룹 표현을 별도로 수렴하도록 답했다. R112는 저장 모델·collation·혼합 재확인 상태를 이번 후속 범위로 지정했다. 그 답이 이번 모델의 승인을 대신하지 않는다.

| 구분 | 내용·이번 취급 |
| --- | --- |
| 확정 | 외부 ID 있음: K=(seller, source, external_id 영역, external_product_id, option_text_raw). 없음: K=(seller, source, raw_name 영역, product_name_raw, option_text_raw). 영역 간 문자열 충돌을 합치지 않는다 |
| 확정 | 같은 권한·활성 조건·snapshot의 구성행을 먼저 묶고 발견됨/제안있음 존재로 연결 필요를 판정한다. 목록·페이지·전체 수와 승인 키의 동치가 같아야 한다 |
| 확정 | 미연결 전부 적용과 이후 같은 값 자동 적용은 단일 대표행 연결로 충족하지 않는다. BR-004 취소 보류·이미 발주된 이행 snapshot 불변은 유지한다 |
| 미정 P1 | 발견됨·제안있음과 재확인필요/연결됨이 섞인 K를 다른 판매 옵션으로 연결할 때, 줄 전체 선택이 기존 연결 변경의 확인까지 포함하는가. 추가 확인 정보·충돌 처리·기존 미발주 주문 재지정 범위는 기획 답 필요 |
| 미정 P2 | 외부 ID 영역은 상품명이 키가 아니지만 BR-007의 상품명 변경 자동 적용 중지는 유지된다. 서로 다른 이름이 섞인 K, 새 listing의 이름이 과거 승인 이름과 다른 경우의 변경 판단 기준과 승인 범위 필요 |
| 미정 P3 | 현 `updateMapping`/bulk의 `applyFuture=false`, listing별 해제와 표시줄 규칙의 관계. R110의 이후 자동 적용과 충돌 없이 허용할 요청·기존 client 처리·해제 전파 범위를 API/기획이 확정해야 한다 |

P1~P3 답 전에는 관련 writer를 열지 않는다. 특히 P1을 이유로 구성행 일부만 성공시키거나 기존 연결을 조용히 바꿔서 완료로 처리하지 않는다. 기술적으로는 줄 전체의 사전 조건 검사 후 성공 또는 전체 무변경을 제안하며, 사용자에게 보일 확인/오류 의미는 API/기획 소유다.

## 2. 최소 모델 대안과 추천

| 대안 | 장점 | 비용·판정 |
| --- | --- | --- |
| A: 현 단일 rule 유지, 대표 listing 선택 또는 listing마다 같은 exact rule 복제 | 열 변화가 작아 보임 | 대표 선택은 누락, 복제는 `mapping_exact_active` 위반. 그 UNIQUE만 삭제하면 이후 자동 적용에 서로 다른 승인 결과가 경합한다. 제외 |
| B: `mapping_rules`를 listing 없는 공통 규칙으로 바꾸고 새 적용 관계 추가 | 공통 승인과 적용을 분리 | `fk_277`의 참조 대상을 대체해야 하고 기존 rule을 listing 적용으로 읽는 공개 주문서·함수·이력 계약을 폭넓게 전환해야 함. 유효한 대안이나 이번 최소 변경으로 추천하지 않음 |
| C: 공통 승인 `mapping_approvals` 1개 추가, 현 `mapping_rules`를 listing별 승인 적용판으로 유지 | 기존 rule UUID·주문 FK·listing별 reader 의미를 보존하며 승인 중복을 parent에서 막음 | 신규 parent 및 불변식/호환 전환 필요. exact UNIQUE의 소유 위치를 parent로 이동해야 함. **추천·승인 대기** |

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
| `mapping_rules` | 기존 id/listing_id/source/option/output/배수/revision/승인 사실·retired_at을 보존. approval_id 추가. external_product_id는 신규 ID 없는 적용을 위해 nullable로 전환 필요. listing의 승인 당시 `product_name_snapshot`을 추가 제안: 신규판은 원문 비NULL, 출처 없는 legacy는 NULL·미상으로 분리 |
| child UNIQUE | (seller,listing_id) 활성 적용 하나. 같은 승인+listing의 유효 적용 중복도 이 제약으로 막는다. 같은 listing의 과거 retired 판은 여러 개 보존. parent의 키 UNIQUE가 설치·검증된 뒤 기존 `mapping_exact_active`를 대체 |
| parent-child FK | parent에 UNIQUE(seller,id,source,sale_option_id,quantity_multiplier)를 두고 child의 같은 열+approval_id로 복합 참조. tenant·판매 경로·판매 옵션·배수가 따로 존재하기만 하는 오류를 거부 |
| listing·order FK | child의 `fk_273`(seller,source,listing)와 order의 `fk_275/276/277` 유지. `fk_277`의 rule ID는 parent ID로 바꾸지 않음. 주문마다 자신의 listing에 해당하는 child ID를 참조 |
| nullable 주문 shape | `mapping_rule_id IS NOT NULL`이면 listing_id·sale_option_id 모두 비NULL인 CHECK 추가 제안. MATCH SIMPLE의 일부 NULL로 fk_277을 우회하지 못하게 함. rule 없는 기존 수동/미연결 경로의 별도 shape는 조사 후 보존 |
| 감사·접수 | 새 parent의 사람 승인은 기존 seller·actor·operation·key 범위 `command_receipts`에 귀속. 같은 seller receipt FK와 승인 actor 소속 검증. 자동 child 생성은 parent 승인 사실을 상속하며 현재 자동 실행을 새 사람 승인으로 기록하지 않음. 실제 적용 시각은 created_at·처리 사건으로 구분 |

`mapping_rules.revision`은 해당 parent 승인 판을 상속한다. child ID는 listing마다 다르다. 재승인 시 기존 parent/child 출력 열을 UPDATE하지 않고 retire+새 판으로 생성한다. 과거 주문/공개 주문서가 참조한 UUID·revision·배수는 남는다. 기술적 backfill은 새 판매자 승인으로 간주하지 않는다.

## 4. DB 강제와 BE 책임의 경계

| 불변식 | DB 제약·제한 경로 제안 | BE 책임 |
| --- | --- | --- |
| MAP-I1 표시줄 동치=승인 동치 | 위 두 partial UNIQUE·shape CHECK·C collation. parent의 같은 seller/source sale_option FK, approved_by의 기존 user/seller 소속 보장 | §3.2/Q03과 같은 영역·원문·활성 조건을 소비. opaque 그룹 ID를 저장행 UUID로 대체하지 않음 |
| MAP-I2 parent-child-listing 일관성 | 복합 FK+신규 child 생성 시 제한 함수/제약 트리거가 child exact 값=parent K=해당 listing의 현재 원문 K, 승인 revision/actor/time 일치를 검사. parent+listing 잠금으로 동시 변경 방지 | 현재 권한·기기/복구 차단·판매자 승인 대상/원문을 재조회해 검증 |
| MAP-I3 한 listing의 현재 적용 하나 | 활성 child UNIQUE. child 출력·parent 귀속은 불변, retire만 허용. parent retirement 뒤 새 자동 child 생성 거부 | 승인 교체는 같은 transaction에서 현재 child 정리·새 child 생성·상태 사건 기록. legacy 한 listing 다중 활성은 이관 중단 |
| MAP-I4 주문 참조는 자신의 적용판 | 기존 fk_277과 fk_273/276·주문 shape CHECK. 다른 tenant·source·listing·sale_option child 참조 거부 | 새 주문은 K로 parent를 찾고 **자신의 listing child**를 확보한 뒤 참조. parent UUID 직접 대입 금지 |
| MAP-I5 변경 후 자동 승계 중지 | 새 적용 진입 시 parent 유효·현재 원문·기획의 변경 중지 조건을 제한 경로가 검사. 이전 child를 새 listing 원문에 맞춰 소급 수정하지 않음 | 기존 listing의 이름/옵션/판매상태 변화는 기존 전이 규칙으로 재확인필요, 자동 적용 보류. P2 미정 사례 차단 유지 |
| MAP-I6 줄 전체 원자성 | 모든 child·주문 재지정 대상·state_events·receipt가 한 transaction에. 일부 성공 금지. FK만으로 행 전체 열거/phantom 해결 주장하지 않음 | 아래 잠금·구성 집합 검증, 취소 보류·기발주 불변·기획이 정한 기존 주문 변경 경계 |
| MAP-I7 이력·삭제 | parent/child는 업무 참조 RESTRICT·retire, seller RLS·FORCE RLS·기존 제한 역할. 불변 snapshot guard의 신규 nullable 열 처리 포함 | BR-009 보존/파기·복구 절차 연계. PII 원 payload나 응답 전문 복사 없음 |

원문 변화 때문에 과거 child가 현재 listing K와 달라질 수 있다. 따라서 과거 child에 현재 listing의 변경 가능한 원문으로 영구 FK를 걸지 않는다. 생성 시 일치를 강제하고, 이후 변경은 재확인 상태로 드러내며 역사 참조를 보존한다. 재확인으로 보류된 child가 남아 있다는 것과 현재 자동 적용 허가는 다르다. 활성 parent를 과거 주문 FK의 조건으로 삼아 퇴역 때 과거 주문이 깨지게 하지 않는다.

parent 퇴역 시 이후 자동 적용만 즉시 막고, 같은 K의 child 교체/퇴역 범위는 P1/P3의 승인 정책에 따른다. 기존 미발주 주문의 연결 변경·미연결화도 기술적 backfill로 수행하지 않는다. 이미 발주된 이행의 option/components/mapping snapshot과 공개 주문서의 고정 선택판은 자동으로 최신 승인으로 재지정하지 않는다.

## 5. 원문과 collation

지정 schema에서 `mapping_rules.external_product_id/option_text_exact`에는 `COLLATE pg_catalog."C"`가 있지만 `sales_listings.external_product_id/product_name_raw/option_text_raw`에는 명시 collation이 없다. 후자는 DB 기본값을 상속하므로 schema 텍스트만으로 운영의 대소문자·공백·Unicode 동치를 증명하지 못한다.

제안: parent 식별 text, child exact/snapshot text, 위 세 listing 원문 열의 비교·그룹화·UNIQUE·정렬 tie-break는 `pg_catalog."C"`로 통일한다. 실제 열 collation 변경은 후속 migration에서 영향/lock을 검증한다. 그 전의 조회는 명시 C 비교를 사용해야 한다는 요구만 남기며 query 코드는 이번에 바꾸지 않는다. cursor/그룹 token의 인코딩도 영역·각 값 길이와 원문을 보존해야 하고 문자열 단순 이어붙임·정규화·hash만의 동등 판정을 쓰지 않는다. hash를 가속에 쓰면 원문도 재대조한다.

trim/lower/공백 축약·Unicode NFC/NFD 정규화를 적용하지 않는다. `ABC`/`abc`, `감귤`/`감 귤`, `블랙/L`/`블랙 / L`, `''`/공백, 같은 모양의 Unicode 조합 차이를 구분한다. 새 Unicode 사례는 원문을 변환하지 않는다는 저장 제안이며 기획이 다른 동치를 정하면 상류 계약부터 바꿔야 한다. 외부 ID 영역의 상품명은 K가 아니라 BR-007 변경 중지 판단용 snapshot이다(P2).

기술 근거: PostgreSQL 17 [collation](https://www.postgresql.org/docs/17/collation.html)은 열·연산 단위 collation 및 deterministic 비교를 설명한다. [제약 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)에 따라 타 행 일치는 CHECK 하나로 대신하지 않고 FK·제약 트리거·잠금으로 나눈다. 문서 검토를 실제 엔진 시험으로 판정하지 않는다.

## 6. 트랜잭션·경합·재시도 제안

최초안은 모든 관련 writer가 **같은 판매 경로 행 `sales_sources`를 먼저 잠그는** 규약을 제안한다. 존재하지 않는 K의 새 listing 삽입도 직렬화할 수 있는 공통 부모다. 승인·수집·직접/엑셀 확정·해제·원문/상태 변경·재적용이 모두 같은 제한 진입점을 사용해야 한다. 기존 CAS/mutation 전파의 잠금 순서와 충돌 여부는 BE 검토·후속 실제 race 시험 사항이며 현재 안전성을 단정하지 않는다. 규모가 커지면 K 단위 잠금으로 바꾸는 별도 판단이 필요하고 지금 성능 보장은 없다.

1. 재인가·현재 제어 fence 검사 뒤 기존 `command_receipts`를 먼저 찾는다. 같은 digest면 기존 결과 참조를 현재 권한으로 투영한다. 다른 digest면 충돌. 최초 receipt와 이하 변경을 함께 commit한다.
2. 경로→승인 K/현재 parent→옵션 등 기존 mutation root→정렬한 listing UUID→정렬한 주문/이행의 합의된 순서로 잠근다. **전체 순서는 BE가 현 `so_mutation_propagate` 순서와 대조해 수렴하기 전 미확정**이다. 경로 잠금을 생략하는 legacy writer가 있으면 개방하지 않는다.
3. 서버에서 K를 복원해 Q03의 권한·활성 집합 전부를 조회한다. expected 구성원/상태/원문/기존 연결·root revision을 대조한다. UI 조회 뒤 구성원이 추가/변경되면 새 집합을 몰래 승인한 것으로 취급하지 않고 무변경 충돌로 돌려 재조회·확인하도록 제안한다. 구체 token/오류/확인 표현은 API 담당이 정한다.
4. P1/P2/P3가 해소된 조건에서 parent 한 판과 각 listing child를 만들거나 동일한 유효 판을 재사용한다. 현재 연결이 다르면 승인한 정책대로 처리하며 실패하면 전체 rollback한다. 준비 SKU/공급처/스케줄 원자 저장은 기존 G09-A와 결합하고 여러 child 때문에 같은 root를 중복 증분하지 않는다.
5. 주문별 적용 child 참조·상태 사건·필요한 기존 outbox·receipt 결과를 같은 transaction에 저장한다. 연결 성공이 자동 발주 승인은 아니며 BR-004와 현재 준비 조건을 별도로 검사한다.
6. commit 뒤 도착한 새 listing/주문도 경로 잠금 뒤 K와 현재 parent를 검사해 child를 확보한다. 아직 없는 child는 자동 생성하되 승인 parent에 귀속하고 새 사람 승인을 만들지 않는다. 기존 listing의 재확인 중지/원문 변경 guard를 우회하지 않는다. parent가 없거나 퇴역/충돌이면 매칭 필요로 남긴다.

동시 동일 승인: partial UNIQUE가 마지막 방어이며 충돌 시 성공인 척 결과를 합치지 않는다. 동시에 다른 옵션을 승인하면 직렬화 후 stale 조건을 충돌로 처리한다. deadlock/serialization failure는 전체 transaction을 제한 횟수로 재시도하고 매번 재인가·멱등·현재 CAS를 검사한다. UNIQUE 위반은 무조건 retry하지 않고 기존 승인 결과와 digest/출력을 대조한다. 재시도 한도/지연은 BE 정책에 맞춰 확정한다. 응답 유실 후 재요청도 parent/child/상태 사건·root 증분이 늘지 않아야 한다.

READ COMMITTED의 단순 구성행 SELECT FOR UPDATE는 아직 없는 listing을 잠그지 못한다. [PG17 격리 문서](https://www.postgresql.org/docs/17/transaction-iso.html)의 phantom/재시도 의미를 참고했다. 경로 잠금 참여 검증 또는 동등한 SERIALIZABLE 전체 재시도 증거 없이는 “줄 전체”를 보장했다고 하지 않는다. 외부 서비스 호출·파일 생성 중 DB 잠금은 유지하지 않는다.

## 7. 기존 데이터·reader/writer 전환과 중단

실제 데이터 수·분포는 조사하지 않았다. 아래는 이관 계획이며 아직 실행하지 않았다.

| 단계 | 변경·호환·다음 단계 조건 |
| --- | --- |
| 0 조사·승인 | 현재/퇴역 rule, 한 listing 다중 활성, 원문-규칙 불일치, NULL shape, orphan, parent 후보별 서로 다른 옵션/배수·승인판을 읽기 전용 조사. 운영 데이터 조사/이관 실행은 별도 승인. P1~P3 및 API/BE·개발 총괄 입력판 고정 전 구현 금지 |
| 1 확장 | 신규 parent와 child nullable approval_id/snapshot 및 제약을 후속 migration으로 추가하되 기존 exact UNIQUE/NOT NULL/fk_277 유지. 기존 writer가 만든 새 legacy rule의 parent 보강 경로를 명시적으로 준비하거나 해당 writer를 중지. 이 단계에서 ID 없는 쓰기·복수 listing 기능은 닫힘 |
| 2 보존 backfill | 기존 각 rule UUID·listing·출력·revision·승인 사실·retired_at을 유지하며 대응 parent를 만든다. 활성 exact 키가 같다는 이유로 과거 승인을 합치지 않는다. legacy receipt가 없으면 origin_receipt_id NULL과 이관 증거를 남기고 승인 사건을 만들지 않음. 승인 당시 상품명 근거가 없으면 현재 이름을 당시 snapshot으로 꾸미지 않고 legacy_unknown으로 취급해 새 자동 적용 차단 |
| 3 검증·읽기 전환 | 누락/중복/NULL/불일치 0 또는 승인된 예외 경로 확인 후 approval_id 필수화·새 제한 경로 강제. parent-child FK·활성 child UNIQUE·order shape VALIDATE. 공개 주문서 함수/선택판 guard·mutation 전파·파기 의존성·types·관련 fixture 소비도 대조. 기존 listing별 reader는 child ID로 계속 읽고 SCR-05 그룹 수는 parent 수로 대체하지 않음 |
| 4 쓰기 전환 | 구버전 모든 writer/수집기와 원문 정규화 client를 차단·교체했음을 확인. parent 영역별 UNIQUE 검증 뒤에만 `mapping_exact_active`를 대체하고 child external ID NOT NULL 완화·C 비교를 적용. ID 없는 child/동일 K 여러 child를 처음 허용한 뒤 옛 writer로 돌아갈 수 없음을 기록 |
| 5 개방 | 별도 DB 구현의 PG17 실제 시험+동일 head CI+API/BE 인수 뒤 기능 개방. SCR-05 writer/API 구현은 본 계약 병합 뒤의 별도 작업. 운영 전환은 오너 승인 뒤 DevOps |

backfill은 원 rule→parent를 안정적으로 기록하여 재시작해도 중복 생성하지 않는다. 이관 중 새 writer가 동시에 만드는 rule을 놓치지 않도록 짧은 writer 중지/최종 delta 검증 방식을 제안한다. 무중단 dual-write 성공을 증거 없이 전제하지 않는다. 기존 승인값에 불일치가 있으면 자동으로 큰 revision·최근값·대표 listing을 고르지 말고 중단·기획/개발 총괄에 반환한다.

현 `so_snapshot_immutable`은 `to_jsonb`로 비교하므로 새 nullable 열의 NULL→backfill 값도 그대로는 거부한다. 이관 revision의 제한된 backfill 경로에서 **새 열만 최초 1회** 채우도록 guard를 보강하고, 기존 id/listing/원문 키/출력/배수/revision/승인 actor·시각은 전후 바이트/값 동일을 검사해야 한다. 전역 trigger 비활성화·일반 앱 역할의 이관 예외는 허용하지 않는다. backfill 뒤에는 parent 귀속과 snapshot을 포함해 불변으로 닫고 이 guard 전환/재시작을 실제 upgrade 시험에 포함한다.

구버전 reader 중 exact 키로 rule 한 개를 기대하는 소비자는 C안에서도 호환되지 않는다. 검색상 공개 주문서 `so_form_selection_guard`·`so_public_line_guard`·`so_domain_integrity`는 listing별 조회라 의도는 유지하지만 활성 child 단일성·parent 퇴역/보류 처리를 추가 검토해야 한다. `so_mutation_targets/so_mutation_propagate` 계열은 child 한 행씩 영향 root를 전파하므로 그룹 transaction의 중복 증분/잠금 순서를 재검증한다. `packages/db/src/database.ts`, 제약·공개 주문서·migration checksum 시험, seed/fixture도 후속 소비자다. 이번에는 수정하지 않았다.

중단 조건: 승인 정책 공백, source/tenant/출력/원문 불일치, 신구 writer 혼재, 미상 legacy snapshot을 자동 허용, 복수 활성 child, 멱등 재생 시 추가 사건, 구성 집합 일부 누락, 실제 migration lock/시간 예산 초과, 과거 주문/이행/선택판 변경. 중단 시 해당 기능을 닫고 마지막 성공 revision·receipt·차이를 보존한다. 신규 형식 데이터가 생긴 뒤 NOT NULL/옛 UNIQUE를 즉시 복구하는 down은 불가하므로 writer 중지 후 수정 migration으로 전진 복구한다. 데이터 삭제·과거 rule 합치기를 롤백 수단으로 쓰지 않는다.

## 8. 수렴에 필요한 남은 근거

API/BE 담당의 C안·group 식별/구성 검증·applyFuture/해제·기존 writer 목록·잠금 순서 수용 답과, 개발 총괄의 등급 2 검수 및 P1/P2/P3에 대한 기획 원본 판이 필요하다. 답한 head·수정 조건·남은 차이를 DB.md §17에 연결한 뒤 후속 구현 카드를 확정한다. 그 전에는 이 문서의 제약 이름이나 제안 동작을 최종 승인으로 읽지 않는다.
