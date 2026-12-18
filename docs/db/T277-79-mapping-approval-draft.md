# T277-79 표시줄 승인·listing별 적용 저장 변경안

판: 제안 6 · 주인: 데이터베이스 설계 · 상태: 독립 검수 e01af5a8의 네 조건 반영, #90 main·현 head CI·개발 총괄 최종 검수 대기.
승인 입력은 DB.md §17과 [검토 기록](T277-79-mapping-verification.md), 질문·후속 카드는 [협의 인계](T277-79-mapping-handoff.md)를 따른다. 이 문서는 실행 SQL이 아니다.

## 1. 확정 정책 입력과 남은 수렴

R110과 병합된 기획 #77은 표시줄 키 두 영역, 원문 정확값, 모든 구성 listing에 적용, 이후 같은 값의 자동 적용을 확정했다. R111은 `Listing.id`를 저장행 UUID로 보존하고 SCR-05 그룹 표현을 별도로 수렴하도록 답했다. R112는 저장 모델·collation·혼합 재확인 상태를 이번 후속 범위로 지정했다. 그 답이 이번 모델의 승인을 대신하지 않는다.

이전 정책 #87 main38cbcbaf와의 대조는 보존한다. 최신 지정 입력은 [기획 #90 df2157c82bb3a5295fa279adf1c39f885fcb95f5](https://github.com/tom783/sellerOrder/blob/df2157c82bb3a5295fa279adf1c39f885fcb95f5/docs/SERVICE_SPEC.md)의 BR-007③④·TRN-MAP-02/05/06/07·TRN-ORD-35/36·SCN-MAP-09/10·SCN-ORD-18/19다. 이름 목록의 이전 지정7f7ed642, 해제 효과의 이전 지정5bc1f66과 구분하고 두 메모 해소 근거를 [새 증거](evidence/T277-79-policy-convergence-inputs.json)에 둔다. 원격 #90은 관찰 시 OPEN·미병합이며 이 정책 답을 구현/최종 병합 승인으로 확대하지 않는다. R117(검토 DB headd682985)의 충분 판정 범위와 C안/FK는 그대로 유지한다.

| 구분 | 내용·이번 취급 |
| --- | --- |
| 확정 | 외부 ID 있음: K=(seller, source, external_id 영역, external_product_id, option_text_raw). 없음: K=(seller, source, raw_name 영역, product_name_raw, option_text_raw). 영역 간 문자열 충돌을 합치지 않는다 |
| 확정 | 같은 권한·활성 조건·snapshot의 구성행을 먼저 묶고 발견됨/제안있음 존재로 연결 필요를 판정한다. 목록·페이지·전체 수와 승인 키의 동치가 같아야 한다 |
| 확정 | 미연결 전부 적용과 이후 같은 값 자동 적용은 단일 대표행 연결로 충족하지 않는다. BR-004 취소 보류·이미 발주된 이행 snapshot 불변은 유지한다 |
| P1 확정·main 반영 | 발견됨만 있는 줄은 추가 확인 없이 연결한다. 기존 연결 행(연결됨/재확인필요)이 섞여 X→Y로 바꾸면 현재/새 연결과 영향 미발주 상품주문 수를 보이고 추가 확인한다. 전체 구성원과 잠금 아래 여전히 대상인 미발주 주문을 원자 변경하며 확인 취소는 무변경. 취소 보류·기발주·공개 고정 선택판 보존(TRN-MAP-08) |
| P2 정책 답 확정·#90 main 대기 | 한 줄의 상품명 원문을 모두 표시/확인해 부모의 확인한 이름 목록으로 정확값 저장. 목록 비교는 같은 줄에 처음 온 listing만: known-name 자동 적용, unknown-name 저장행 재확인필요 시작·새 주문 매칭필요·줄 연결됨/현재 parent 유지. TRN-MAP-06 확인 후 목록에 명시 추가. 기존 listing A→B는 다른 구성원 B가 목록에 있어도 중지(TRN-MAP-05). ID 없는 K 변화는 새 발견 줄+옛 제안 |
| P3 정책 답 확정·#90 main 대기 | 필드 제거/최초 false422와 줄 전체 parent/현재 child 퇴역은 유지. 확인 창에서 미발주 n건의 매칭 필요 복귀·기발주 유지 영향을 먼저 보임. 확인 후 대상 주문은 매칭 필요·열린 차수 제외(사유 매칭 필요). 전송 시작 차수/기발주는 보호하고 집합/전송 상태 변화는 무변경·재확인. 취소는 업무 변경 없음 |

P2-NEW 미정은 SCN-MAP-09로 해소됐다. R116의 “해제만으로 기존 미발주를 재지정하지 않음”은 당시 API 제안이며 기획 확정으로 썼던 제안3을 정정한다. R117 직후 미정으로 되돌리라는 지시도 최신 SCN-MAP-10 답으로 해소됐고, 현재 계약은 위 미발주 복귀/열린 차수 제외다. #90 main·최종 검수·새 API/DB 실제 준비 전에는 해제 writer/자동 child 생성을 열지 않는다.

## 2. 최소 모델 대안과 추천

| 대안 | 장점 | 비용·판정 |
| --- | --- | --- |
| A: 현 단일 rule 유지, 대표 listing 선택 또는 listing마다 같은 exact rule 복제 | 열 변화가 작아 보임 | 대표 선택은 누락, 복제는 `mapping_exact_active` 위반. 그 UNIQUE만 삭제하면 이후 자동 적용에 서로 다른 승인 결과가 경합한다. 제외 |
| B: `mapping_rules`를 listing 없는 공통 규칙으로 바꾸고 새 적용 관계 추가 | 공통 승인과 적용을 분리 | `fk_277`의 참조 대상을 대체해야 하고 기존 rule을 listing 적용으로 읽는 공개 주문서·함수·이력 계약을 폭넓게 전환해야 함. 유효한 대안이나 이번 최소 변경으로 추천하지 않음 |
| C: 공통 승인 `mapping_approvals` 1개 추가, 현 `mapping_rules`를 listing별 승인 적용판으로 유지 | 기존 rule UUID·주문 FK·listing별 reader 의미를 보존하며 승인 중복을 parent에서 막음 | 신규 parent 및 불변식/호환 전환 필요. exact UNIQUE의 소유 위치를 parent로 이동해야 함. **추천·승인 대기** |
| D: 새 표 없이 같은 K의 활성 rule은 옵션·배수가 같도록 EXCLUDE 제약으로 대체 | listing별 복수 적용과 기존 fk_277을 작은 변경으로 유지 가능, `btree_gist` 필요 | listing과 무관한 공통 승인 사실·퇴역·이후 자동 적용의 주체를 담지 못함. K의 마지막 listing이 없어도 남을 승인 수명주기가 필요하여 기각. SQL·extension 도입 없음 |

선택 이유는 이미 승인된 복수 listing 요구다. C의 공통 parent+기존 listing별 적용 방향은 바꾸지 않는다. 최신 이름 목록은 명시 추가 이력/원문 UNIQUE/참조가 필요하므로 **이름 멤버십과 최초 추가 사실을 한 관계로 겸하는** `mapping_approval_names`를 최소 추가 제안한다. parent의 JSON 배열을 덮거나 child에서 이름을 자동 수집하면 승인 사실·추가 actor/receipt·정확값 일치를 독립적으로 보존하지 못한다. 범용 이력/EAV 모델이나 별도 이름 캐시는 추가하지 않는다.

```mermaid
erDiagram
  MAPPING_APPROVALS ||--o{ MAPPING_RULES : "하나의 승인에서 listing별 적용"
  MAPPING_APPROVALS ||--o{ MAPPING_APPROVAL_NAMES : "확인한 이름의 명시 추가 이력"
  MAPPING_APPROVAL_NAMES |o--o{ MAPPING_RULES : "정확히 일치한 이름 근거"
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
| `mapping_rules` | 기존 id/listing_id/source/option/output/배수/revision/승인 사실 유지. approval_id·confirmed_name_id?·product_name_snapshot?·적용 출처 추가 제안. 신규 적용은 확인한 이름 FK/원문 필수. legacy_unknown만 근거/원문 미상 허용·자동 적용 차단. child 출처 automatic_copy는 적용 사실일 뿐 이름 승인 권한 아님 |
| `mapping_approval_names` | id, seller_id, approval_id, name_exact text/C, add_sequence>0, approved_by, approved_at, source_receipt_id?, source_kind(initial_link/reconfirm/legacy_verified), legacy_proof_ref?, recorded_at. parent 귀속 확인 이름의 **유일 원본**이자 불변 최초 추가 사실. 기존 행 수정/덮기·일반 삭제 금지 |
| 이름 UNIQUE/FK·출처 shape | UNIQUE(seller,approval_id,name_exact/C), UNIQUE(seller,approval_id,add_sequence). parent/receipt/승인 actor는 같은 tenant 귀속으로 강제. initial_link/reconfirm은 유효한 같은 tenant receipt 필수·legacy는 같은 승인판 당시 근거 필수, 없는 receipt/승인 시각을 이관 때 만들지 않음 |
| 이름↔child 정확값 | child의 (seller,approval_id,confirmed_name_id,product_name_snapshot)가 이름 관계의 같은 tuple을 복합 FK로 참조하도록 대상 UNIQUE를 둠. 이름 근거 출처는 비NULL·허용값만, 두 이름 열은 모두 비NULL인 known 또는 모두 NULL인 legacy_unknown만 허용하는 별도 행 shape CHECK. MATCH SIMPLE만으로 부분 NULL을 막았다고 하지 않음 |
| raw_name 이름 일치 | membership.name_exact=parent.product_name_exact는 테이블 간 비교. 같은 tenant/parent FK·정확값 UNIQUE와 별개로 생성/추가 제한 경로 및 부모 잠금 아래 trigger에서 강제. raw_name의 확인 이름은 parent 원문 하나뿐이며 다른 이름 append 금지 |
| child UNIQUE | (seller,listing_id) 활성 적용 하나. 같은 승인+listing의 유효 적용 중복도 이 제약으로 막는다. 같은 listing의 과거 retired 판은 여러 개 보존. parent의 키 UNIQUE가 설치·검증된 뒤 기존 `mapping_exact_active`를 대체 |
| parent-child FK | parent에 UNIQUE(seller,id,source,sale_option_id,quantity_multiplier)를 두고 child의 같은 열+approval_id로 복합 참조. tenant·판매 경로·판매 옵션·배수가 따로 존재하기만 하는 오류를 거부 |
| listing·order FK | child의 `fk_273`(seller,source,listing)와 order의 `fk_275/276/277` 유지. `fk_277`의 rule ID는 parent ID로 바꾸지 않음. 주문마다 자신의 listing에 해당하는 child ID를 참조 |
| nullable 주문 shape | `mapping_rule_id IS NOT NULL`이면 listing_id·sale_option_id 모두 비NULL인 CHECK 추가 제안. NOT VALID로 설치→기존 데이터 검사/승인된 보정→VALIDATE 순서. NOT VALID여도 새/변경 행에는 적용되므로 신구 writer 전환과 함께 검증. MATCH SIMPLE의 부분 NULL 우회 차단, rule 없는 수동/미연결 경로는 조사 후 보존 |
| 해제 전 참조 이력 | 대상 주문의 현재 연결을 비우기 전에 fulfillment의 state_events에 이전 rule/listing/판매 옵션을 보존할 nullable typed detail 확장 제안. 세 값은 전부 NULL 또는 전부 비NULL, 이전 tuple→mapping_rules의 fk_277과 같은 복합 FK로 참조. 기존 이벤트는 NULL 유지. 기존 state_events에는 이 detail이 없으므로 이미 저장되는 이력이라고 주장하지 않음 |
| 감사·접수 | 새 parent의 사람 승인은 기존 seller·actor·operation·key 범위 `command_receipts`에 귀속. 같은 seller receipt FK와 승인 actor 소속 검증. 자동 child 생성은 parent 승인 사실을 상속하며 현재 자동 실행을 새 사람 승인으로 기록하지 않음. 실제 적용 시각은 created_at·처리 사건으로 구분 |

### 3.1 child 이름 근거 shape와 테이블 간 일치

이름 근거 출처 discriminator 자체도 비NULL·허용값이어야 한다. known은 판매자가 실제 확인한 근거 또는 같은 승인판의 legacy_verified 근거를 참조하는 적용이며, automatic_copy도 유효한 확인 이름 FK가 필요한 known 적용이다. 자동 적용이 이름을 승인하는 것은 아니다. 다음은 **행 shape CHECK의 진리표**이며 엔진 실행 결과가 아니다.

| child 근거 | confirmed_name_id | product_name_snapshot | 판정 |
| --- | --- | --- | --- |
| known | 값 | 값 | shape 허용 뒤 tenant/parent/정확값 복합 FK로 실제 근거 검사 |
| known | NULL | 값 | 거부: id만 NULL인 부분 NULL |
| known | 값 | NULL | 거부: snapshot만 NULL인 부분 NULL |
| known | NULL | NULL | 거부: known 근거 누락 |
| legacy_unknown | NULL | NULL | 역사 보존용만 허용·자동 적용 차단 |
| legacy_unknown | NULL | 값 | 거부: id만 NULL인 부분 NULL |
| legacy_unknown | 값 | NULL | 거부: snapshot만 NULL인 부분 NULL |
| legacy_unknown | 값 | 값 | 거부: 미상 출처와 입증된 근거의 shape 불일치 |

FK의 MATCH SIMPLE은 참조 열 일부가 NULL이면 존재 검사를 생략할 수 있으므로 위 별도 CHECK와 출처 shape를 결합해야 한다. 전체 복합 FK에 MATCH FULL만 붙이면 항상 값인 seller/parent와 legacy_unknown의 NULL 쌍도 충돌하므로 이 예외를 대체하지 못한다. 신규/기존 child 모두 id만NULL·snapshot만NULL·known둘다NULL·미상인데값존재·다른 tenant/parent·다른 정확값을 검사한다. CHECK는 NOT VALID 설치→기존 데이터 검사/승인된 보정→VALIDATE 순서이며 미상 이름을 현재 이름으로 채우지 않는다. 후속 표적 변이는 이름 shape 방어만 제거한 뒤 각 음성 입력이 수용되면 시험이 실패하도록 하고 복원 후 정상/음성을 재검사한다.

raw_name의 parent.product_name_exact와 membership.name_exact는 서로 다른 테이블의 열이다. **독립 CHECK/FK만으로 그 등식을 강제하지 않는다.** 생성·추가 제한 함수와 INSERT/허용된 이관의 trigger가 부모의 tenant/identity_kind/활성 상태를 같은 잠금 아래 읽고 C 정확값 일치를 검사한다. raw_name의 확인 목록은 그 parent 원문 하나뿐(확인된 신규 승인에는 한 이름, 입증 불가 legacy_unknown은 확인 목록을 지어내지 않고 차단)이며 external_id에서만 여러 원문을 명시 확인·추가할 수 있다. 다른 raw 이름은 새 K이지 같은 parent의 목록 확장이 아니다.

parent 식별/원문과 기존 membership은 불변이므로 이후 UPDATE로 비교를 깨는 것도 거부하며 퇴역 뒤 추가는 닫고 역사 FK는 보존한다. 후속 정상은 raw 이름 동일·external_id의 명시 복수 이름, 음성은 raw 이름 불일치·다른 parent/tenant·원문/영역 변경·퇴역 추가다. parent FK와 UNIQUE가 정상이어도 raw 등식만 깨진 입력을 거부해야 한다. 이 비교의 유일 방어 trigger 조건만 표적 변이하고 제한 경로/직접 DML 거부·backfill 기존 행 대조·복원 후 정상까지 공식 시험 체인에 넣는다. [PG17 CHECK와 FK 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)는 CHECK의 다른 행/테이블 참조 한계와 NULL 참조 예외를 설명하며 이번에는 정적 대조만 했다.

`mapping_rules.revision`은 해당 parent 승인 판을 상속한다. child ID는 listing마다 다르다. 재승인 시 기존 parent/child 출력 열을 UPDATE하지 않고 retire+새 판으로 생성한다. 과거 주문/공개 주문서가 참조한 UUID·revision·배수는 남는다. 기술적 backfill은 새 판매자 승인으로 간주하지 않는다.

부모의 키·대상 옵션·배수·출력 승인 revision/actor/시각은 불변이다. 이름은 별도 멤버십에 **추가만** 하므로 TRN-MAP-06으로 이름이 늘어도 부모의 원 승인 사실을 덮지 않는다. parent를 잠근 뒤 현재 max(add_sequence)를 이름 집합 판으로 소비하고 새 정확값마다 다음 sequence를 부여한다. 기존 이름 추가 요청은 UNIQUE로 같은 멤버십을 재사용하고 원 승인 actor/시각을 바꾸지 않는다. 동일 이름의 재확인 행동은 기존 state_events·receipt로 별도 남긴다. parent 출력 변경은 종전대로 retire+새 parent이며 옛 이름 목록을 자동 복사하지 않는다.

최초 연결은 잠금 아래 줄의 상품명 원문 전체를 정확값 중복 제거한 집합과 **화면에 모두 표시/확인한 집합**을 대조하고 이름 행·child·상태 사건·receipt를 같은 transaction에 저장한다. UI가 대표 이름 하나만 보였다면 나머지 이름을 승인으로 채우지 않고 새 계약의 전제를 충족하지 못한 것으로 처리한다. 자동 수집/automatic_copy/현재 이름 조회는 이름 멤버십을 만들 권한이 없다.

새 listing은 같은 K의 **활성 parent+확인한 이름 멤버십 정확값**이 있으면 자동 child를 만든다(SCN-MAP-09). 처음 본 이름은 재확인필요·새 주문 매칭 필요이며 자동으로 목록에 넣지 않는다. 판매자가 TRN-MAP-06으로 그 이름을 명시 확인하면 같은 K/출력 유지 시 이름을 append하고 필요한 새 child 판·사건·receipt를 원자 처리한다. K/옵션이 바뀌는 경우를 이름 추가로 우회하지 않는다. 출력 변경은 새 parent/전부 재확인 경로다.

지정df2157c8 TRN-MAP-05는 목록 비교를 같은 줄에 처음 들어오는 판매로 한정한다. 기존 listing A→B는 다른 구성원의 B를 빌려 자기 원문 변화 중지를 우회하지 않는다. 신규 unknown-name은 그 저장행만 재확인필요로 시작·새 주문은 TRN-ORD-02로 매칭필요이며 줄의 연결됨/현재 규칙은 유지한다. 별도 초기 전이는 필요하지 않고 현재 listing_initial/제한 생성·상태 사건 경로가 이 TRN-MAP-05 의미를 소비하도록 후속 DB 인수가 필요하다. Q03은 재확인필요만 또는 연결됨+재확인필요만 있는 줄을 연결 필요 수에서 제외한다.

legacy_unknown은 현재 이름으로 채우지 않고, 같은 승인판 당시 원문을 입증한 제한 이관만 legacy_verified 이름을 추가할 수 있다. parent 퇴역 뒤 이름 행은 역사 참조로 남고 새 이름 추가/자동 적용은 거부한다. 일반 역할의 UPDATE/DELETE는 금지하며 BR-009 제한 파기의 FK graph·순서에는 새 관계도 포함한다.

## 4. DB 강제와 BE 책임의 경계

| 불변식 | DB 제약·제한 경로 제안 | BE 책임 |
| --- | --- | --- |
| MAP-I1 표시줄 동치=승인 동치 | 두 partial UNIQUE·shape CHECK·정확값 동치. parent는 (seller,source)→sales_sources와 (seller,sale_option)→sale_options를 각각 FK로 참조. sale_options에 source 열이 있는 것처럼 연결하지 않음. child는 parent의 seller/source/옵션/배수를 복합 참조 | §3.2/Q03과 같은 영역·원문·활성 조건. 읽기 snapshot의 opaque ID를 쓰기 capability/저장행 UUID로 대체하지 않음 |
| MAP-I2 parent-child-listing 일관성 | 복합 FK+신규 child 생성 시 제한 함수/제약 트리거가 child exact 값=parent K=해당 listing의 현재 원문 K, 승인 revision/actor/time 일치를 검사. parent+listing 잠금으로 동시 변경 방지 | 현재 권한·기기/복구 차단·판매자 승인 대상/원문을 재조회해 검증 |
| MAP-I3 한 listing의 현재 적용 하나 | 활성 child UNIQUE. child 출력·parent 귀속은 불변, retire만 허용하고 퇴역 판 재활성화 금지. parent retirement 뒤 새 자동 child 생성 거부 | 승인 교체는 같은 transaction에서 현재 child 정리·새 child 생성·상태 사건 기록. legacy 한 listing 다중 활성은 이관 중단 |
| MAP-I4 주문 참조는 자신의 적용판 | 기존 fk_277과 fk_273/276·주문 shape CHECK. 다른 tenant/source/listing/옵션 child 참조 거부. 퇴역 child도 과거 주문/이력 FK로 참조 가능 | 새 주문은 K→활성 parent→확인한 이름→자기 child. 해제 대상 주문은 현 rule/옵션을 함께 NULL로 하고 listing/source/원주문 식별은 유지, 이전 연결은 typed event detail에 보존 |
| MAP-I5 이름 목록·변경 중지 | name_exact/C UNIQUE·parent/receipt/actor 귀속·불변 추가 row·child 이름 FK+별도 NULL/출처 CHECK·제한 append 함수/생성 trigger. raw_name 등식은 부모 잠금 아래 제한 경로/trigger의 테이블 간 검사. 자동/현재 이름으로 멤버십 추가·새 판에 옛 이름 자동 승계 금지 | 최초 전체 이름 표시/확인, 새 listing은 목록 정확값만 자동. 처음 본 이름은 중지·TRN-MAP-06 명시 확인 후 추가. 기존 A→B 보호는 별도 검사, legacy_unknown 차단 |
| MAP-I6 줄 전체 원자성 | 모든 child·주문 재지정 대상·state_events·receipt가 한 transaction에. 일부 성공 금지. FK만으로 행 전체 열거/phantom 해결 주장하지 않음 | 아래 잠금·구성 집합 검증, 취소 보류·기발주 불변·기획이 정한 기존 주문 변경 경계 |
| MAP-I7 이력·삭제 | parent/child는 업무 참조 RESTRICT·retire, seller RLS·FORCE RLS·기존 제한 역할. 불변 snapshot guard의 신규 nullable 열 처리 포함 | BR-009 보존/파기·복구 절차 연계. PII 원 payload나 응답 전문 복사 없음 |
| MAP-I8 이름 추가의 원자성 | 같은 parent 잠금→멤버십 정확값 UNIQUE/sequence→이름 추가·child·TRN-MAP-06 사건·receipt commit. 퇴역 parent append 거부. 동일 key 재생/기존 이름 재확인은 원 멤버십을 수정하지 않음 | 이름 집합 판/표시 집합/확인 전제 재대조. 부모 출력 승인 revision과 이름 추가 sequence를 혼동하지 않음 |
| MAP-I9 해제 대상/보호 구분 | parent/현재 child 퇴역·대상 현재 연결 NULL·매칭 필요 전이·열린 line 종료/assignment 해제·매칭 필요 exclusion·사건/receipt 단일 commit. 보호 주문은 퇴역 child FK·차수/이행 snapshot 유지 | 영향 주문 ID/판 및 차수 전송·발주 상태 잠금 후 재대조. 전송 시작 차수/기발주는 단순 미발주로 간주하지 않음. 취소/보류 의미 유지 |

원문 변화 때문에 과거 child가 현재 listing K와 달라질 수 있다. 따라서 과거 child에 현재 listing의 변경 가능한 원문으로 영구 FK를 걸지 않는다. 생성 시 일치를 강제하고, 이후 변경은 재확인 상태로 드러내며 역사 참조를 보존한다. 재확인으로 보류된 child가 남아 있다는 것과 현재 자동 적용 허가는 다르다. 활성 parent를 과거 주문 FK의 조건으로 삼아 퇴역 때 과거 주문이 깨지게 하지 않는다.

P1의 X→Y 추가 확인 뒤 전체 현재 child를 교체하고 parent는 retire+새 판으로 만든다. 확인 전제는 상품주문 수뿐 아니라 영향 주문 ID 집합·관련 판을 포함한다. 잠금 아래 여전히 대상인 미발주만 변경하고 취소 보류·기발주·공개 고정 선택판을 보존한다. 같은 수여도 ID가 바뀌면 전체 무변경·재조회다.

**최신 해제 계약(SCN-MAP-10):** 확인 창은 “아직 발주하지 않은 n건이 매칭 필요로 돌아감·기발주 유지” 영향을 먼저 보인다. 전제에는 대상 ID 집합·주문/이행/차수/전송 관련 판을 묶는다. 잠금 후 집합·전송/발주 상태가 달라졌으면 무변경·재확인, 취소는 업무 변경 없음이다. 미발주라는 한 값만으로 보호 대상을 고르지 않는다.

대상 후보는 현재 주문의 mapping_rule_id가 **해제 parent의 적용판**에 속하는지를 seller/source/listing 귀속과 함께 확인해 정한다. 같은 판매 옵션이라는 이유만으로 다른 승인/다른 줄의 주문을 섞지 않는다. 그 후보에서 아래 전송 시작/기발주 보호 대상을 빼고 최종 영향 ID 집합/판을 확인 전제와 대조한다.

| 잠금 아래 분류 | 저장/소비 조건 제안 |
| --- | --- |
| 아직 전송이 시작되지 않은 대상 주문, 열린 차수 포함 | 현재 order_items의 mapping_rule_id/sale_option_id를 함께 NULL, listing_id/source/원 주문 ID·원문/금액 사실은 유지. 이행은 매칭 필요로 복귀하고 기존 snapshot은 역사 자료로만 소비해 옛 연결로 발주하지 않음. 열린 po_lines는 ended_at으로 종료·po_assignments 해제·po_exclusions.reason=매칭 필요를 같은 transaction에 기록 |
| 전송이 시작된 차수 또는 이미 발주된 주문 | 주문 rule/옵션 참조·차수 membership·이행/발주 snapshot을 보존. parent/현재 child가 퇴역해도 기존 fk_277은 역사 참조를 허용하며 이 보호 주문을 NULL 처리하지 않음. enum 순서/단순 “미발주” 판정으로 바꾸지 않음 |
| 전송 시작/발주 판단 근거 | 현재 차수 상태/전송 시작 사건·Job/이행의 관련 판을 잠금 아래 다시 대조. frozen_at 등 실제 원본 필드와 전이/시작 근거의 매핑은 BE 인수표로 고정하고 보호 여부 불명확한 경로를 임의 대상화하지 않음 |

해제 전에 잠근 주문의 이전 연결을 기존 fulfillment 사건의 typed detail로 남기는 안은 새 FK/shape/제약 trigger가 필요하다. 제한 함수가 이벤트의 fulfillment→order 귀속 및 실제 변경 전 tuple을 검사해 다른 주문의 과거 rule을 이력으로 붙이지 못하게 한다. 현재 연결 NULL과 역사 FK 보존을 분리하며 rule/이름 행을 삭제해 이관하지 않는다. 기존 rule 없는 수동 경로의 NULL 의미도 이 작업 때문에 확대하지 않는다. 새 관계/이력 FK는 retention 파기 순서·schema-security·ACL/변이 시험 범위에 포함한다.

**전이 원본 수렴:** 지정df2157c8의 TRN-ORD-35는 발주대기→매칭필요, TRN-ORD-36은 발주보류→매칭필요다. 둘 다 전송 시작 차수·기발주를 제외하며 SCN-ORD-18/19를 위 해제 저장/보호 경합에 연결한다. TRN-ORD-36에서는 열린 클레임/보류 표시를 유지하고 클레임 종료만으로 발주대기에 보내지 않는다. 재연결은 TRN-ORD-03을 소비하되 열린 클레임이 있으면 발주보류로 돌아간다. 열린 차수 제외·사유 매칭 필요·현재 연결 NULL·사건/receipt는 위 단일 transaction 경계다.

이전5bc1f66의 “주문 전이 부재/이름 비교 범위 충돌” 두 메모는 이 원본과 TRN-MAP-05의 신규 한정으로 해소됐다. 현 schema에는 TRN-ORD-35/36 등록이 없으므로 실제 전이/guard·클레임 조건·mutation/fixture 소비는 후속 구현/V2 대상이다. 새 unknown-name 경로도 TRN-MAP-05를 소비하며 임의 초기 전이 ID·guard 우회는 만들지 않는다. 원본 기획과 실제 DDL은 이번에 수정하지 않는다.

## 5. 원문과 collation

지정 schema에서 `mapping_rules.external_product_id/option_text_exact`에는 `COLLATE pg_catalog."C"`가 있고 `sales_listings.external_product_id/product_name_raw/option_text_raw`에는 명시 collation이 없어 PG17 DB 기본값을 상속한다. **제안 1의 “명시 collation 부재로 등가 비교 동치를 증명할 수 없다”는 주장을 정정한다.** PG17 DB 기본 locale에는 비결정적 비교 옵션이 없고 deterministic text의 `=`·UNIQUE는 같은 byte sequence만 같은 값으로 취급한다. 명시 C가 없다는 사실 자체는 이 원문 동치의 결함이 아니다.

**필수:** 문자열 cursor·정렬·범위 조건·tie-break에는 명시 `COLLATE pg_catalog."C"`를 일관되게 적용하여 locale에 따른 순서 차이로 누락/중복이 생기지 않게 한다. 해당 정렬 인덱스/범위 비교도 같은 collation을 소비해야 한다. **선택:** listing 원문 열 자체의 C 전환은 정확값 동치 확보를 위한 필수가 아니며 후속 migration에서 필요성·인덱스/lock 영향을 판단한다. 새 parent/child의 식별·snapshot 열은 기존 exact 열처럼 C로 선언하는 안을 유지한다. 이번 PR은 열/쿼리를 바꾸지 않는다. cursor/그룹 token도 영역·각 값 길이·원문을 보존하고 단순 이어붙임·정규화·hash만으로 동등 판정하지 않는다.

trim/lower/공백 축약·Unicode NFC/NFD 정규화를 적용하지 않는다. `ABC`/`abc`, `감귤`/`감 귤`, `블랙/L`/`블랙 / L`, `''`/공백, 같은 모양의 Unicode 조합 차이를 구분한다. 새 Unicode 사례는 원문을 변환하지 않는다는 저장 제안이며 기획이 다른 동치를 정하면 상류 계약부터 바꿔야 한다. 외부 ID 영역의 상품명은 K가 아니라 BR-007 변경 중지 판단용 snapshot이다(P2).

기술 근거: PG17 [CREATE DATABASE](https://www.postgresql.org/docs/17/sql-createdatabase.html) Notes의 DB locale 제한과 [CREATE COLLATION](https://www.postgresql.org/docs/17/sql-createcollation.html) DETERMINISTIC의 bytewise tie 비교를 대조했다. [collation §23.2.2.4](https://www.postgresql.org/docs/17/collation.html#COLLATION-NONDETERMINISTIC)는 deterministic 동치를 설명한다. R115 리뷰어는 임시 PG17.12에서 ABC≠abc·감귤≠감 귤을 시험했다고 보고했으나 이 워커는 문서/제약만 대조했고 해당 시험을 직접 실행하지 않았다. 운영 검증도 아니다. [제약 문서](https://www.postgresql.org/docs/17/ddl-constraints.html)에 따라 타 행 일치는 CHECK 하나로 대신하지 않는다.

## 6. 트랜잭션·경합·재시도 제안

승인·해제뿐 아니라 수집·주문 연결·자동 적용 writer 모두의 수용 순서는 접수별 잠금 이후 **seller 범위의 모든 source를 ID 순으로 먼저 잠금**이다. 현 `so_mutation_rank`에는 sales_sources가 없어 source는 별도 선행 계층이다. source 비키 변경/직렬화에는 FOR NO KEY UPDATE를 우선 검토하되 키 변경/삭제와 root FOR UPDATE의 충돌은 별도 검증한다. 수집·수기/엑셀·승인·해제·원문/상태·주문 연결·자동 적용은 공통 경계에 참여해야 하며 제한 역할의 직접 DML 우회를 차단한다. 이것은 문서 수용 순서이지 실제 호출/FK/지연 제약까지 구현 검증한 순서가 아니다.

1. 현재 권한/fence→같은 접수 namespace 잠금/digest. **현재 인가 뒤 구성/CAS/확인 만료보다 먼저** 유효한 동일 접수를 재생한다. 지문은 K 복원 참조·최초 전제·확인/요청값을 포함한다. 같은 key/지문은 원 승인/적용판의 정제 결과 참조를 복원하며 최신 Listing으로 원 결과를 바꾸지 않는다. 다른 지문의 동일 key는 기존 409다.
2. 최초 실행만 seller 범위 모든 source를 ID 순으로 선잠금한다. **잠금 대기 뒤 별도 문장**에서 최신 집합을 열거한다. 이전/새 연결과 준비 변경의 영향 root 전체를 모아 `so_lock_mutation_roots`의 rank/UUID 순서로 선잠금한다. root/FK 부모를 선점한 채 source로 역진입하지 않는다.
3. 모든 root 뒤 parent/child·비root 주문/이행을 고정 테이블/ID 순으로 잠그고 전체 구성/판을 재대조한다. 안 잡은 root가 새로 필요하면 중간에 잠금을 추가하지 않고 해당 쓰기를 종료하여 처음부터 집합/순서를 잡는다. 재시도 횟수는 제한하고, 최초 확인 전제가 달라졌다면 전체 무변경·재조회다.
4. 서버 불투명 쓰기 전제는 seller/권한·K·옵션/배수·전체 구성원/원문/상태/현재 적용판·**영향 주문 ID 집합/차수·전송 관련 판·표시/확인한 이름 집합/이름 목록 판**을 묶는다. 같은 수여도 ID·전송 상태가 바뀌면 무변경·재확인이다. 읽기 snapshot ID만으로 쓰지 않는다. 누락428/불일치412·현재/새 연결·해제 영향/건수·이름 전체 표시/추가 확인 응답은 API author 소유다.
5. 명시 확인한 요청만 전체 구성원과 여전히 대상인 미발주 주문에 원자 적용한다. 잠금 아래 최신 취소/발주 상태를 확인하고 취소 보류·기발주·공개 선택판을 보존한다. 적용·state_events·outbox·결과/receipt는 같은 transaction이고 공유 root는 **그룹의 실질 변경당 한 번**만 증분한다. 중간 실패는 전체 rollback이며 연결 성공이 자동 발주 승인은 아니다.
6. 승인 전 commit된 새 구성행은 최초 전제 불일치이고 승인 뒤 새 listing은 공통 잠금 아래 K→활성 parent→확인한 이름 정확값→자기 child를 검사한다. 처음 본 이름/legacy_unknown은 자동 적용/목록 확장하지 않는다. 해제된 parent에는 새 자동 child를 만들지 않고 연결 필요로 남긴다. 기존 listing 변화 보호와 신규 listing의 목록 재사용을 구분한다. 개방은 #90 main·최종 검수·별도 API/DB 준비 이후다.

잠금 모드와 호출 인수표는 다음과 같다. 현재 확인한 호출과 **후속 구현/실제 측정이 필요한 칸**을 구분한다. [PG17 행 잠금 표13.3](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS)에서 FOR NO KEY UPDATE는 자기 모드끼리 직렬화하고 KEY SHARE와 호환되지만, 이 사실만으로 전체 업무 경로의 deadlock 부재를 증명하지 않는다.

| 경계·현재 호출 | 현재 확인/제안 모드·순서 | 후속 실제 호출·충돌 검증 |
| --- | --- | --- |
| `Commands.execute`의 접수 namespace | 현재 pg_advisory_xact_lock(namespace hash). 현재 권한/fence 뒤·source 앞에서 동일 접수 재생/digest 판정 | 접수 row INSERT와 namespace 잠금을 구분. 현 `so_insert_command_receipt`가 effect 앞에 실행되므로 receipt의 FK 부모 잠금 시점도 추적하고 source 역진입이 생기지 않게 통합 |
| 신규 공통 source 경계 | seller의 모든 sales_sources를 ID 순, 비키 직렬화는 FOR NO KEY UPDATE 우선 검토 | 키 변경/삭제·FK KEY SHARE·기존 root FOR UPDATE·source 추가/변경 진입점의 실제 모드/호출표와 경합 시험 필요 |
| `so_lock_mutation_roots` | 현 함수는 DISTINCT root를 rank/UUID 순 FOR UPDATE. source 후 영향 root 전부를 한 번에 선잠금 | 수집·수기/엑셀·공개 주문서·발주·취소·해제 호출별 root 집합/SQL과 trigger 전파를 추적. 재대조에서 새 root면 전체 쓰기 재시작 |
| parent/child·비root 주문/이행 | 모든 root 뒤 고정 테이블/ID 순으로 변경 대상 잠금 제안 | 후속 구현에서 테이블 우선순위·SQL·FOR UPDATE/다른 모드 선택을 명시하고 order_items처럼 root인 행은 앞 단계에서 획득했음을 대조 |
| `fk_273/276/277` 및 신규 FK·지연 제약 | 부모 키 존재 검사/commit 시 지연 제약의 추가 잠금은 실제 시점·모드 확인 대상 | 제약별 부모·자식·현재 모드·트리거 호출·충돌 대상을 표로 완성. root/FK 부모 선점 후 source 역진입 거부 |
| `so_relational_guard`·공개 선택/발주/취소 guard | 현재 DB 소비자로 확인. 새 source 경계와 parent/근거 검사 참여는 아직 미구현 | 실제 service→제한 함수→trigger→지연 제약까지 호출 trace/모드 표와 PG17 경합으로 전체 순서를 인수. 현재 문서/기존 CI로 완료 처리하지 않음 |

실제 writer/guard/fixture의 현재 순서와 역진입 해소 인수표·성능 관문은 [writer 인수](T277-79-writer-handoff.md)에 고정한다. **그 목록·공통 경계로 옮길 정렬 계획·성능 관문 정의를 DB/BE가 인수하기 전에는 후속 schema PR에 착수하지 않는다.** 실제 V2 race/성능 실행은 구현 뒤 관문이며 현재 계획과 구분한다. parent 퇴역/해제의 관계 순회는 seller+approval_id로 활성 child 전체를 찾으므로 `(seller,approval_id) WHERE retired_at IS NULL` 비유일 부분 인덱스를 후보로 둔다. listing별 활성 UNIQUE는 이 parent별 탐색을 대신하지 않으며 index DDL/대표 분포 EXPLAIN·쓰기 비용 검증은 후속이다.

동시 동일 승인: partial UNIQUE가 마지막 방어이며 충돌 시 성공인 척 결과를 합치지 않는다. 동시에 다른 옵션을 승인하면 직렬화 후 stale 조건을 충돌로 처리한다. deadlock/serialization failure는 전체 transaction을 제한 횟수로 재시도하고 재인가·멱등 확인 뒤 최초 접수인 경우만 현재 CAS를 검사한다. UNIQUE 위반은 무조건 retry하지 않고 기존 승인 결과와 digest/출력을 대조한다. 최초 업무 내용과 receipt는 함께 rollback하고 응답 유실 뒤 재생은 parent/child/사건/root 증분을 늘리지 않는다. 재시도 한도/지연은 BE 계약에서 확정한다.

READ COMMITTED의 단순 구성행 SELECT FOR UPDATE는 아직 없는 listing을 잠그지 못한다. [PG17 격리 문서](https://www.postgresql.org/docs/17/transaction-iso.html)의 phantom/재시도 의미를 참고했다. 경로 잠금 참여 검증 또는 동등한 SERIALIZABLE 전체 재시도 증거 없이는 “줄 전체”를 보장했다고 하지 않는다. 외부 서비스 호출·파일 생성 중 DB 잠금은 유지하지 않는다.

## 7. 기존 데이터·reader/writer 전환과 중단

실제 데이터 수·분포는 조사하지 않았다. 아래는 이관 계획이며 아직 실행하지 않았다.

| 단계 | 변경·호환·다음 단계 조건 |
| --- | --- |
| 0 조사·승인 | 현재/퇴역 rule·중복/불일치/NULL/orphan·확인한 이름의 승인 당시 근거·열린/전송 시작/기발주 참조를 읽기 전용 조사. 운영 조사/이관은 별도 승인. #90 두 정책 main 반영·같은 head 최종 검수와 실제 전이/시작 근거 인수 전 구현 금지 |
| 1 확장 | parent+확인한 이름 멤버십/추가 사실·child nullable name FK/원문·이전 연결 typed event detail을 확장. 기존 exact UNIQUE/NOT NULL/fk_277 유지. shape NOT VALID 설치로 새/변경 쓰기부터 강제. 기존 writer 중지/전환 경로 준비 전 개방 없음 |
| 2 보존 backfill | 기존 rule UUID/출력/판/승인 사실을 유지. 이름 행은 같은 승인판 당시 원문을 입증한 경우만 legacy_verified로 추가하고 원 승인 시각과 기록 시각 분리. 현재 이름·이관 시각으로 승인/receipt를 만들지 않음. 입증 불가 legacy_unknown은 역사 참조 유지·자동 적용 차단. 기존 승인 자동 병합 금지 |
| 3 검증·읽기 전환 | 기존 검증/승인된 보정→shape VALIDATE. parent/child/name/event FK·원문 UNIQUE/append·퇴역 차단·해제 현재 NULL/보호 참조 검증. schema-security·ACL·retention/파기 graph·전이 원장·guard·mutation/types/fixture 소비를 대조. 목록·전체 수를 이름/parent 행 수로 대신하지 않음 |
| 4 쓰기 전환 | 구버전 writer/수집기·원문 정규화 client와 false/단일 해제 허용 경로의 차단·교체 확인. parent UNIQUE 검증 뒤 `mapping_exact_active` 대체·child external ID NOT NULL 완화. cursor/정렬/범위/tie-break의 명시 C와 인덱스 일치 필수, listing 열 C 전환은 선택. 새 형식 허용 뒤 옛 writer 복귀 불가 기록 |
| 5 개방 | 별도 DB 구현의 PG17 실제 시험+동일 head CI+API/BE 인수 뒤 기능 개방. SCR-05 writer/API 구현은 본 계약 병합 뒤의 별도 작업. 운영 전환은 오너 승인 뒤 DevOps |

backfill은 원 rule→parent를 안정적으로 기록하여 재시작해도 중복 생성하지 않는다. 이관 중 새 writer가 동시에 만드는 rule을 놓치지 않도록 짧은 writer 중지/최종 delta 검증 방식을 제안한다. 무중단 dual-write 성공을 증거 없이 전제하지 않는다. 기존 승인값에 불일치가 있으면 자동으로 큰 revision·최근값·대표 listing을 고르지 말고 중단·기획/개발 총괄에 반환한다.

현 `so_snapshot_immutable`은 `to_jsonb`로 비교하므로 새 nullable 열의 NULL→backfill 값도 그대로는 거부한다. 이관 revision의 제한된 backfill 경로에서 **새 열만 최초 1회** 채우도록 guard를 보강하고, 기존 id/listing/원문 키/출력/배수/revision/승인 actor·시각은 전후 바이트/값 동일을 검사해야 한다. 전역 trigger 비활성화·일반 앱 역할의 이관 예외는 허용하지 않는다. backfill 뒤에는 parent 귀속과 snapshot을 포함해 불변으로 닫고 이 guard 전환/재시작을 실제 upgrade 시험에 포함한다.

R114는 고정 main의 앱에서 직접 mapping_rules reader/writer를 찾지 못했다고 보고했다. 존재하지 않는 앱 소비자를 단정하지 않는다. exact 키→단일 rule 방식의 소비자가 추가 조사에서 발견되면 K→유효 parent→자기 listing child로 전환한다. 실제 DB 소비자는 `so_form_selection_guard`·`so_public_line_guard`·`so_relational_guard`·`so_mutation_targets/so_mutation_propagate`이며 활성 child·parent 효력·P2 근거·root 중복 증분/잠금 순서를 후속 검증한다. `public-order-fixture.ts`, `verify-public-order-concurrency.ts`, `verify-g09.ts`, `verify-supply-cost-concurrency.ts`의 직접 rule 작성과 `packages/db/src/database.ts` 생성 타입도 전환 대상이다. 신규 선택은 현재 유효 child, 역사 조회는 저장된 child UUID를 소비한다. 이번에는 소비자를 수정하지 않았다.

현재 비교 기준은 [병합 main288d6a72 API/OpenAPI draft.10](https://github.com/tom783/sellerOrder/blob/288d6a72c26f12711eb656fae9173e4d6443e566/docs/contracts/API.md)이다. R114/R116 당시 지정 a1fd715·draft.8은 역사 증거로 그대로 보존한다. main updateMapping은 아직 applyFuture 필수 boolean·단일 200 Listing이고 unlinkMapping/savePreparationRows도 이전 쓰기다. 별도 그룹 쓰기의 필드 제거/최초 false422·과거 접수만 구 응답 재생·구 client 전환은 **다음 API 개정판의 요구**이며 이미 main에 반영된 동작이 아니다. 해제 주문 효과만 R116 당시 제안에서 최신 SCN-MAP-10으로 대체했다. 연결 완료 줄의 인가된 상세에서도 현재 승인판·영향 주문 ID/판·열린/전송 상태와 해제 확인 내용을 조회할 수 있어야 한다.

후속 API 전환에서 구 단일 PUT/DELETE의 200 Listing과 bulk RowReceipt는 **유효한 과거 접수의 원 응답 재생만** 지원하도록 요구한다. 신규 구버전 쓰기는 전환 안내가 담긴 명시 오류로 닫는다. 새 결과/원자성 단위는 그룹이고 일괄 연결도 listing별 RowReceipt 확장이 아니다. API.md/OpenAPI·생성 타입·웹/가져오기 client를 같은 별도 API 개정판으로 전환하고 구 경로 차단을 확인해야 개방할 수 있다. 이 DB 워커는 DTO/경로/새 확인 응답을 정하거나 해당 파일을 수정하지 않는다.

이름 정책의 API 인계는 줄의 **모든 상품명 원문과 확인한 이름 목록/판** 표시, 처음 연결 시 전체 표시 집합 확인, 재확인 시 TRN-MAP-06 이름 추가의 명시 사용자 행동/receipt, 해제 영향 건수·전송/기발주 보호 전제다. 기존 v10의 단일 대표 displayProductName은 화면 표시 기준일 뿐 전체 이름 승인 증거가 아니다. 새 API/웹·가져오기 client가 전체 이름 표시/명시 추가를 소비하기 전 이름 승인/추가 writer를 열지 않는다.

중단 조건: 승인 정책 공백, source/tenant/출력/원문 불일치, 신구 writer 혼재, 미상 legacy snapshot을 자동 허용, 복수 활성 child, 멱등 재생 시 추가 사건, 구성 집합 일부 누락, 실제 migration lock/시간 예산 초과, 과거 주문/이행/선택판 변경. 중단 시 해당 기능을 닫고 마지막 성공 revision·receipt·차이를 보존한다. 신규 형식 데이터가 생긴 뒤 NOT NULL/옛 UNIQUE를 즉시 복구하는 down은 불가하므로 writer 중지 후 수정 migration으로 전진 복구한다. 데이터 삭제·과거 rule 합치기를 롤백 수단으로 쓰지 않는다.

## 8. 수렴에 필요한 남은 근거

R117은 headd682985의 조건부 최종 검수로 지난 7지적·P1/P3·잠금/소비자·V2 카드 방향을 유지했다. 이름 재사용은 #90 7f7ed642, 해제 효과는5bc1f66, 두 원본 메모 해소는df2157c8로 답이 왔다. 현재 입력은df2157c8이며 #90은 main 미반영이다. 남은 선행은 지정df2157c8를 포함한 #90 main 반영·후속 DB 소비 인수·이 조건을 반영한 같은 최종 head CI7잡 실제 성공·개발 총괄 최종 검수다. source 전체 잠금은 seller 단위 직렬화이므로 성능은 후속 V2 실측에서 판단하며 현재 보장하지 않는다. 계정 차단은 DevOps 항목358 Done 및 직전 e01af5a8 run49843440353 attempt2의 실제7잡 성공으로 해소 확인했다. 그 결과는 수정 후 새 head의 성공이 아니며 결제/예산/CI 우회·무의미 재실행·추가 정책 질문·원장 완료/병합/개방은 하지 않는다.
