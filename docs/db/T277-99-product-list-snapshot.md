# T277-99 일반 상품 목록 DB 증분·인계

## 입력과 작성 경계

- 작업 T277-99 / 항목 378. 작업 원장 시작·종료 및 공동 PR 통합은 조정자 소유다.
- 착수 HEAD/main `6946765a20c040e533083a799685237d3c819174`(PR101 병합), PR103 조회 head `960daf660e6cd01d65a1262762e11af577214aca`, base는 같은 main이다.
- 지정 API 입력 `f664be4698f27263828ce212fac05f92f10e2168` §16, DB §18, R146·R153·R163 및 작업 카드가 일반 목록의 독립900초/+24시간 보존과 표시 집계 고정을 승인한다.
- 조정자 `msg_9dc60ddb5f20`이 migration 순서를 T277-94 `20261219030000` → T277-96 `20261219040000` → T277-99 `20261219050000`으로 확정했다. T277-96 원격 고정 입력 수신 전에는 공유 DB 파일을 수정하지 않는다.
- 원본 체크아웃·위키·API/OpenAPI·repository/service/transaction·BE fixture·HTTP 시험은 수정하지 않는다. 운영 DB 실행·배포·병합·별도 PR 생성도 하지 않는다.

## 저장 설계

기존 `read_snapshots`에 일반 목록의 `products` 종류를 추가하고 별도 행을 root로 사용한다. 기존 `read_snapshot_products`에는 두 count를 복원할 불변 원본이 없다. 일반 목록 전용 `read_snapshot_product_list_items`에 순번·이름·고정30일 `work_revenue`와 최초 요청 from/to의 `display_revenue`, `todo_count bigint NOT NULL CHECK(todo_count>=0)`, `urgent_count bigint NOT NULL CHECK(urgent_count>=0)`를 저장한다. SELECT의 TS 필드는 `todo_count: string`, `urgent_count: string`이며 pg bigint 무손실 규칙을 따른다. Kysely 열 선언은 각각 `ColumnType<string, string, never>`다. 응답의 안전 정수 변환과 필수 `Product.todoCount/urgentCount` 조립은 BE가 담당한다. 현재 예외 집계로 채우지 않는다. work 순번과 두 수·매출이 같은 최초 build_xid에만 INSERT되고 늦은 추가·UPDATE가 금지되므로 같은 판을 유지한다. 기존 home/sales payload에0을 보충하거나 nullable 공유 열을 추가하지 않는다. 미상 금액은 JSON null이고 `unknown_amount_count`를0으로 바꾸지 않는다. 상품·옵션·판매처 구조와 기존 금액 정책은 바꾸지 않는다.

첫 페이지의 REPEATABLE READ(또는 SERIALIZABLE) 한 transaction에서 현재 인가 → 독립 SCR 집합/요약 → 일반 목록 root → 전체 상품 payload/coverage → 내부 namespace token 및 첫 cursor를 만든다. root·고정 payload는 같은 `build_xid`만 허용하고 commit 때 namespace/coverage 완결을 검증한다. 원천 집합의 완전성·정렬 codec·실제 매출 계산식은 BE가 인수한다.

일반 root의 `connection_token_id`/전체 수는 같은 최초 경계의 독립 SCR root에서 복사하되 FK를 두지 않는다. 홈 root와도 FK가 없다. 홈 삭제·만료·정리·재발급은 일반 목록의 root/payload/token과 수명을 바꾸지 않는다. 홈 root의 `display_revenue` 금지와 요청시점 현재 표시 매출 계약은 유지한다.

내부 namespace는 `product_list`, 외부 cursor operation은 기존 `listProducts`다. 일반 cursor는 같은 root의 namespace·최초 표시기간·정렬·요청 digest와 결합한다. home cursor는 기존 home namespace를 사용한다. root의32byte 무작위 솔트/판2, 현재 actor/visibility 검증, 저장 hash 비노출, 생략 binding 복원, 현재 요청 재계산은 T277-94를 그대로 소비한다. 일반 token을 홈 operation에 쓰거나 다른 root로 결합하는 것을 거부한다.

`expires_at=as_of+900초`, `forget_at=expires_at+86400초`를 DB가 부여하며 변경·열람·추가 cursor 발급·lock·cleanup으로 연장하지 않는다. 최초 만료부터 forget_at 미만의 올바른 범위는 P0002(HTTP410), 범위 변경은22023(HTTP400), forget_at 이상은 row 잔존 여부와 무관하게22023이다. cleanup은 만료 payload를 지우고 솔트/비가역 binding의 최소 root를 남긴 뒤 forget_at에 지운다. 기존 정리 함수의 seller/상한/SKIP LOCKED/parent 선잠금을 재사용한다.

## DB 검증과 소비자 인수

실제 격리 PostgreSQL17에서 빈 DB·직전040000판→050000판·재실행·기존 자료와 솔트/외부 ID 불변, RR 강제·payload 불변·후속 추가 거부·닫힌 집계·tenant/actor/visibility·operation/root binding·권한·900초/+24시간 양 끝·홈 정리 독립·cleanup/읽기 경합을 검증한다. 생성 schema/catalog/types를 같은 DB로 대조하고 프로젝트 기존 snapshot suite의 V2 전체 범위를 clean commit에서 실행한다. 같은 사유 V2 재실행은 최대2회다.

DB 검증은 DB에 저장된 최초 payload의 안정성만 주장한다. 페이지 사이 주문 추가와 확인 취소 및 예외 추가/해결·긴급도 변경 뒤 최초 `todo_count/urgent_count`·순번·매출이 불변이고 새 root에 변경값을 저장하는 DB 회귀를 포함한다. 실제 reader/HTTP가 최초 `todoCount/urgentCount`, `unknownAmountCount`, `Product.revenue`, `workSortRevenue`, asOf/기간·순서를 재사용하는 시험은 풀스택 소유다. 새로고침은 새 root에서 변경값을 읽어야 하며 homeSnapshot을 사용한 표시 매출에는 그 변경이 현재 읽기로 반영되어야 한다.

## BE 적용 서명·페이지 선택

아래는 050000 구현과 실제 PG17.12 catalog에서 확인한 저장/호출 서명이다. 새 stored page 함수는 만들지 않는다. 기존 함수를 재사용하고 BE repository가 잠근 root의 전용 payload를 keyset으로 읽는다.

| 대상 | 입력·반환 또는 순서 |
| --- | --- |
| root | `public.read_snapshots`, `kind='products'`; INSERT seller/actor/visibility·CSPRNG salt32·표시 from/to·같은 최초 SCR token. DB RETURNING `id uuid, as_of timestamptz, expires_at timestamptz, work_from/work_to timestamptz, display_from/display_to timestamptz, request_fingerprint_salt bytea, request_fingerprint_version integer` |
| payload | `public.read_snapshot_product_list_items`; seller/root/product UUID, 이름/정규화 이름 text, `last_checked_at timestamptz` nullable, `registered_position/urgent_position/work_position bigint NOT NULL`, `todo_count/urgent_count bigint NOT NULL`, `work_revenue/display_revenue jsonb NOT NULL`(기존 닫힌8키). 같은 seller product FK·root FK ON DELETE CASCADE·product/각 순번 UNIQUE |
| namespace | `read_snapshot_tokens.kind='product_list'`는 일반 root의 내부 namespace 하나. CSPRNG UUID를 미리 만들고 그 UUID를 canonical 요청 scope에 넣어 salt 재해시한 digest로 INSERT한다. 처음 from/to·sort는 root와 일치하며 후속 cursor도 같은 digest/기간/정렬을 사용한다. 공개 cursor operation은 `kind='listProducts'`, scope_token_id는 이 namespace UUID다. home의 listProducts는 기존 home namespace를 유지한다 |
| binding | `so_read_cursor_binding(p_token_id uuid,p_kind text,p_visibility_digest bytea) RETURNS TABLE(scope_token_id uuid,period_from timestamptz,period_to timestamptz,sort text,request_fingerprint_salt bytea,request_fingerprint_version integer)`; kind=`listProducts`. 저장 digest는 반환하지 않는다 |
| lock | `so_lock_read_snapshot(p_token_id uuid,p_kind text,p_visibility_digest bytea,p_request_digest bytea DEFAULT NULL) RETURNS TABLE(snapshot_id uuid,as_of timestamptz,expires_at timestamptz,after_position bigint)`; kind=`listProducts`, 현재 명시 query를 유지해 binding 복원 후 재계산한 salt digest를 준다. 일반 namespace 자체를 잠글 때 kind=`product_list`이며 같은 최초 digest를 준다 |
| selector | lock과 같은 transaction에서 `read_snapshot_product_list_items WHERE seller_id=$1 AND snapshot_id=$2 AND <position> > $3 ORDER BY <position> LIMIT $4`; sort의 허용목록만 `registered_position/urgent_position/work_position`으로 대응한다. after는 첫0/후속 lock.after_position, limit는 요청값+1. 현재 예외/매출/상품 JOIN으로 고정 열을 교체하지 않는다. 현재 인가/가림 검사는 그 전에 수행한다 |
| cleanup | 기존 `so_cleanup_read_snapshots(p_limit integer) RETURNS integer`, cleanup 역할의 seller 문맥에서1..1000. 전용 payload purge를 기존 root 선잠금 경로에 포함하고 최초 forget_at은 유지한다. app EXECUTE 없음 |

첫 발급은 현재 인가 → RR transaction → 독립 SCR 완성 → products root/기간·salt 확인 → namespace UUID 선발급/현재 요청 canonical 재해시 → 전체 payload/coverage/namespace/cursor → commit/응답 순서다. 후속은 현재 인가 → transaction → binding 복원 → 명시 query 반영·현재 요청 재해시 → lock → 전용 payload keyset·다음 cursor INSERT → commit/응답 순서다. 페이지 사이 예외 추가/해결·긴급도 변경은 기존 payload와 work 순번을 다시 계산하지 않는다.

아래 실행 결과는 DB 작성 범위다. 실제 reader/HTTP 인수와 독립 검수는 남아 있다. guard만 먼저 통합하지 않고 DB 증분·API §16 교정·reader/HTTP 회귀가 같은 PR103에서 인수되어야 한다. 같은 head 원격 CI7잡 및 개발 총괄 독립 DB/API 검수 전 전체 완료라고 판정하지 않는다.


## 고정 입력·이관·되돌리기

T277-96 작성자의 최종 원격 `refs/heads/tom783/T277-96-snapshot-identity@f3262ba6b47b74fdef12523322e9785657d58c05`를 fetch한 뒤 이 작업 브랜치를 fast-forward했다. 로컬 중간8d3999d를 최종 입력으로 추정하지 않았고 원격 최종 보고 및 조정자의 R165 최종 답변(msg_636bcaf8bc8f)과 대조했다. 승인 main6946765 → 솔트 e9a0f24/c081106/5918d3d/4635a2c → 외부 ID8d3999d/93162be/f3262ba → 본050000 순서다. [입력14판 체크섬](evidence/T277-99-inputs.json)과 디스크 바이트 차이0이다. 030000 SHA256은48ca349b729d93c22b74766b745d7a3e0d39f929588e4d89c927adf17e509f94,040000은e1f1aef631d8143a274938e31a4695ace3d651de13cc269f0d505c8dccd2abd4다.

R167 조건에 따라 [guard 추출 대조](evidence/T277-99-guard-preservation.json)는040000의 UPDATE/scrub 분기와 SCR-05 원문/오류 정제 분기를050000과 바이트 단위로 대조해 동일함을 기록한다. type generator의 root actor/visibility 및 salt INSERT 필수·SELECT nullable·발급 열 undefined/UPDATE never·external_product_id 명시 INSERT 특례는 파일을 수정하지 않고 유지했다. DB verify에 identity/salt 회귀와 새 일반 목록 회귀를 모두 연결했다.

실행자는 기존 원격/환경/PG17/14개 history·checksum·schema/ACL·백업 및 승인된 변경 창을 먼저 대조한다. 발급/cleanup을 기존 절차로 drain한 뒤 동일 artifact의050000을 transaction으로 적용하고15판/108표·FORCE RLS·schema/security/type을 확인한다. 5초 lock/60초 statement 제한을 유지하며 table CHECK/색인 교체와 새 payload표 생성의 잠금이 있다. 과거 일반 cursor/상품 count/매출을 추정 backfill하지 않는다. 신 reader 개방 전 일반 목록을 새 products root로 발급하고 namespace/digest/전용 selector와 API §16 변경·실제 HTTP 회귀를 함께 인수한다. 홈은 현재 요청 표시 매출을 계속 읽는다.

history/checksum/ACL/원천 drift·timeout·schema/type 불일치·namespace/coverage 미완결이면 전체 transaction을 rollback하고 발급 중단 상태로 원인을 조사한다. down은55000으로 거부한다. 소비를 중지하고 확장 schema를 보존한 채 새 versioned forward 증분으로 교정한다. root 수명/솔트/tombstone을 임의 수정하거나 예외/주문을 정리해서 우회하지 않는다. 운영 실행·백업 복원·부하/용량 검증은 이 작업에서 하지 않는다. T277-96 운영 전환의 세부 원문/drain SQL은 해당 담당 문서가 원본이며 여기서 재작성하지 않는다.

## 실제 실행 기록

Node26.15.0·pnpm12.29.0·PostgreSQL17.12, 작업 소유 /tmp Unix socket 및 TCP 미수신의 새 격리 DB만 사용했다. 기존 클러스터/전역 설치/원본 checkout은 수정하지 않았다. PG 설치의 깨진 sharedir는 기존 suite의 --pg-source 작업 전용 재배치를 재사용했다.

- V1-01은15판 빈 DB 적용·schema/type 생성 및 RS/upgrade/SALT/기존 identity 회귀가 성공했으며, 새 시험의 동일asOf/다른판 합성에서 deferred trigger가 남아 ALTER TABLE을 거부(55006)했다. 검증 fixture에서 완결 constraint를 먼저 flush하도록 교정했고 운영 SQL은 바꾸지 않았다. 실패 [원 명령/출력](evidence/T277-99-list-v1-01.json)을 보존했다.
- V1-02는 PL01~06·요약/권한/수명/정리·schema/type 대조10명령 모두 종료0이다. [명령/소스](evidence/T277-99-list-v1-02.json).
- V1-03은030000→040000→050000의 실제 table 목록·ACL/RLS·함수 본문 hash/서명·보안 메타데이터 대조까지 보강해10명령 모두 종료0이다. [명령/소스 및 CATALOG 출력](evidence/T277-99-list-v1-03.json). 변경 허용 함수는 guard/complete/cleanup뿐이고 binding/lock 및 다른 기존 함수·ACL은 그대로다.

위 V1은 전체 V2가 아니다. 최종 clean commit의 V2 결과·코드 SHA·원격 ref는 후속 기록에 고정한다. 같은 사유 V2 재실행 상한2회를 지키며 공동 PR103의 실제 HTTP·CI7/독립 DB/API 판정은 조정자가 확인한다.

## 최종 V2·원격 인계

clean 코드판 `0884c9efe1c4a773c43d01ea536b22cfc01138e3`에서 아래 명령으로 전체 V2를1회 실행했고 **32명령 모두 종료0**이다. 같은 사유 재실행0회다. [명령/원 출력/source258개 SHA](evidence/T277-99-list-v2-01.json), [표시 로그](evidence/T277-99-list-v2-01.log), [최종 source/산출물 SHA 대조](evidence/T277-99-final-source-check.json)를 남겼다. 검증 후258개 source 차이0·기존14판 checksum 차이0이며 type generator 자체도 선행판과 같다. 로그는 표시용 말미 공백만 제거했고 JSON의 원 command output/exit는 보존했다.

실제 PG17.12의 DB 전수(신규 PL/기존 RS/SALT/identity 포함), schema/type, 빈 DB·직전판/initial upgrade·반복 migrate·down 거부·보존 전수, lint/typecheck·token/API 생성 대조·audit high·static·unit·integration·contract·build·기획 검사·diff 검사가 모두 성공했다. 함수/권한/tenant·900초/+24시간·SKIP LOCKED/범위 우선·home 정리 독립과 최초 고정 payload를 검증했다. 실제 HTTP의 신규 일반 snapshot reader 검증은 이 integration/contract 성공으로 인수하지 않는다.

원격 인계 ref는 `refs/heads/tom783/T277-99-product-list-snapshot`이다. 공동 브랜치에 선행4635a2c/f3262ba가 없으면 위 선행 체인부터 인수하고, 이미 있으면 중복 적용하지 않는다. 그 뒤 코드 `0884c9e` → 이 V2/최종 인계 기록 커밋 순서로 인수한다. 마지막 기록 커밋의 전체 SHA는 worker_done에 고정한다. 별도 PR을 만들거나 공동 브랜치에 직접 쓰지 않았다. 최종 대조 당시 PR103 head는 `960daf660e6cd01d65a1262762e11af577214aca`, base는 `6946765a20c040e533083a799685237d3c819174`이며 이 DB 전용 head의 CI/통합 상태로 해석하지 않는다.

풀스택이 바로 적용할 회귀는 다음과 같다.

1. 첫 RR에서 상품A의 `todoCount=2`, `urgentCount=1`, 표시 `salesAmount=100000`, `unknownAmountCount=1`과 상품B의 미상 금액null을 고정한다. 정렬30일과 요청 표시기간을 다르게 두고 namespace UUID를 먼저 발급해 root salt로 canonical 요청을 재해시한다. 같은 최초 SCR 요약 token/asOf/전체수1을 root에서 읽는다.
2. 첫 페이지 뒤 알려진100000원 주문을 확인 취소하고 미상 주문을 추가한다. 예외 하나를 해결하고 두 개를 추가하며 기존 하나의 긴급도를 바꿔 현재 count가3/2가 되게 한다. SCR 원천 이름을 바꾸고 다른 정확키 한 줄을 추가한다.
3. 기존 cursor로 후속 페이지를 읽어 최초 count2/1·매출/미확인 수·work 근거/순번·표시기간·asOf·요약 token/전체수1이 모두 불변인지 확인한다. DB fixture는 같은 소스 변경 후 lock→전용 payload keyset에서 이 불변을 확인했지만 실제 HTTP 응답/codec/현재 인가는 BE 인수다.
4. cursor 없이 새로고침하면 새 root/salt와 새 집계(count3/2·표시금액null/미확인2·새 요약수2)를 읽는다. 이 값은 합성 DB 시나리오의 결과이며 실제 BR-018 및 예외 정규화/전체 모집단 계산은 기존 producer 정책으로 검증한다.
5. homeSnapshot을 쓰는 별도 기존 상품 목록은 순서/work 최초판을 유지하면서 표시 매출에 현재 주문 변경을 반영해야 한다. 일반 목록의 고정 표시 매출로 home 동작을 바꾸지 않는다.
6. 생략 기간 복원/명시 q·기간·sort·salesChannel·groupBy 변경, 다른 actor/seller/visibility/root/namespace, 최초900초 직전/도달·scrub 후410·+24시간400과 재동기화를 실제 HTTP로 대조한다. 부분 SCR coverage의 NULL을0으로 응답하지 않고 기존503으로 처리한다.

다음 인수자는 `dispatch:ctx_cd9a3c3e85ef`이며 조정자를 통해 이 증분을 공동 PR103에 통합한다. API §16 수정·producer/reader/transaction·실제 HTTP 회귀·최종 동일 head CI7·개발 총괄 독립 DB/API 검수는 남아 있다. **이 보고는 DB 파일 작성·격리 검증·전용 원격 push의 인계이며 전체 T277-99/공동 PR 완료 판정이 아니다.** 작업 원장·항목은 닫지 않는다.

핵심 가치 점검: 상품 중심·상품→옵션→판매처 구조를 유지하고 상품의 할 일/긴급 수와 금액을 같은 최초판으로 보인다(P1~P4). 미상 금액null/미확인 수를 유지하며0을 추정하지 않는다(P6). 연결 필요의 최초 요약을 보존하고 별도 SCR 표시와 연결한다(P7). 판매처별 정렬·정책·묶음 처리·원 거래·수취인/PII는 이번 범위를 넓혀 저장하지 않는다(P8).

- V1-04는 최종 두 count·요약·keyset selector·후속 cursor 무연장까지 포함해 RS/upgrade/SALT/identity/일반 목록·schema/type의15명령 모두 종료0이다. [최종 V1 명령/소스](evidence/T277-99-list-v1-04.json). R167의 선행 source 조건부 검수는 이번050000 최종 독립 검수로 승계하지 않는다.
