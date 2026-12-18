출처: 전용 워크트리 `/Users/hellground/orca/workspaces/sellerOrder/T277-89-snapshot-db` · 브랜치 `tom783/T277-89-snapshot-db` · 검수 기준 `2562656c44d6824607d18099794afccd6b0d3c89` · API98 병합 `a9aed1d` · R146/R147 승인 B안·R152 수정·R153 새 독립 SCR-05 규칙 · 실행 head/소스는 [검증 기록](T277-89-snapshot-verification.md) · 2026-12-19 KST.

# T277-89 최소 조회 저장 설계

현재 계약은 [DB §18](../contracts/DB.md#18-t277-89-홈목록-snapshot-저장--r146r147)이고 실제 DDL은 [12번째 migration](../../packages/db/migrations/20261219010000_read_snapshots.sql)이다. 최초 검토 후보 A의13표·모든 결제 이력 복제는 채택하지 않았다. 개발 총괄이 R146으로 승인한 B안·R147의 유한 만료 기록을 유지하고 R152 필수3건/참고1건과 R153의 새 독립 SCR-05 보존 규칙을 반영한다. 초기 후보는 조정자가 `/Users/hellground/orca/artifacts/sellerOrder/T277-89-design-review-20261219-c1`에 동결했다.

## 선택과 범위

| 비교 | 결과/이유 |
| --- | --- |
| 전체 거래 fact 복제 | 제외. home의 이후 표시 매출은 현재 읽기라는 R146 구분으로 불필요 |
| 집합·정렬과 필요한 sales 집계 | 채택. 최초 home membership/순서는 고정하고 work30일 근거만 보존. 별도 sales는 첫 표시기간의 행/합계를 고정 |
| 장기 exported snapshot keeper | 제외. 연결 점유·VACUUM 지연·재시작/배포 복구와 새 운영 경로 필요 |
| 전체 DTO/임의 JSON 직렬화 | 제외. 수취인·원문/로그·미승인 값 복제 위험. 집계/구성원은 닫힌 codec만 저장 |
| 모든 관계를 개별 임시 표로 보관 |13표에서8표로 축소. 처리 줄의 짧은 불변 UUID 집합과 SCR-05 구성원은 검증된 배열/닫힌 JSON으로 합침. domain 원본의 FK/관계는 유지 |
| 서명/암호 envelope | 제외. 무작위 UUID와 seller/actor/범위 검증, 유한 비민감 tombstone으로400/410 구분. 새 키/인프라 없음 |

8표는 root·token/cursor/tombstone·상품·처리줄·차수·차수포함item·SCR-05그룹·coverage다. 거대한 한 문서로 합치면 전체 TOAST/읽기/삭제 비용과 근거별 tenant 검증이 커지고, 조회별 페이지/집합 인덱스를 잃는다. 반대로 별도 cursor표·tombstone표·task source/product link표·SCR member표는 독립 수명 없이 같은 만료에 묶이므로 합쳤다. FK로 실익이 큰 product와 차수/item 관계는 관계형으로 유지한다.

## 같은 token에서 무엇이 고정되는가

- home: seller/actor·현재 인가/활성/가림 digest, 전체 상품·처리줄/차수 구성원·수량·순번 및 최초 SCR token UUID/확인된 수 요약, KST 날짜/정렬30일 근거가 고정된다. `listProducts` 표시 매출은 현재 요청의 읽기이며 응답 asOf도 그 시각이다. 새로운 표시 매출이 원 home expires_at을 늘리지 않는다.
- SCR-05: 공개 공유값은 home과 같은 최초 DB asOf 시각뿐인 **독립 connection_rows root·payload·무작위 token·해당 페이지 cursor**다. 정확키·전체 listing/상태·영향주문 수·순번과 전체 수를 그대로 읽는다. home은 최초 token UUID/전체 수 요약만 복사하며 FK/CASCADE가 없다. 각 root를 독립 정리하므로 home 삭제가 SCR payload/token/cursor 수명을 결정하지 않는다. SCR만 직접 발급하는 경로도 있다. 재확인필요-only와 home 처리줄의 차이는 유지한다.
- sales: home/SCR token과 별도 root·token이다. 첫 기간(생략 시 해당 asOf의 KST30일)·전체 현재 상품 행의 숫자 집계가 고정된다. 합계는 같은 전체 행에서 산출하며 페이지 합/기존 Dashboard 합계를 가져오지 않는다. 정렬30일과 표시기간은 별도다.
- getDashboard: 공개 예외ID 수를 처리줄 수로 덮어쓰지 않는다. 같은 현재 read boundary의 정본 predicate/전체 원천으로 구 필드를 만들고 표시는 기존 API를 유지한다.

API.md 수정은 T277-90 소유다. API98이 제외했던 SCR 보존은 **API102 head0c169c0·병합f664be4**의 새 R153 규칙으로 대조했다. API 선병합 조건을 충족했다. 같은 RR/MVCC/build_xid는 이 DB의 내부 구현이며 API에 새 공통 MVCC 식별자/조건을 요구하지 않는다. API author의 asOf/보존 문구 개정과 DB판 대조는 소비 선행이며 이 DB PR이 API/HTTP 지원 완료를 의미하지 않는다.

## 보존/오류/정리

home/sales는 R146, SCR-05는 **기존값 재사용이 아닌 새 R153**의 최초 DB asOf+900초, 연장 없음. 일반 cursor는 이번 보존 대상이 아니다. 현재 인증401/403을 먼저 적용한 뒤 유효 token의 seller/actor/namespace·visibility·cursor 요청 지문을 대조한다. 범위 변경400, 만료410이다. cursor는 operation·정규화 q·기간·필터·sort·homeFilter/task 범위·원 snapshot에 결박되며 limit는 모집단을 바꾸지 않는다. q/token/PII를 일반 로그에 남기지 않는다.

R147: 만료+86400초 전까지만 비민감 발급 이력을 유지한다. 그 안의 같은 seller/actor/종류/visibility/요청 범위를 통과한 만료 UUID는410이고 미발급은400이다. 기한에 도달하면 row가 남아 있어도400이다. 이 유한 기억 이후에는 과거 발급/미발급을 구별하지 못하며 API가 이를 명시해야 한다. 무기한 tombstone이나 미발급 UUID의410 처리는 없다.

cleanup은 기존 실행기의 현재 seller 문맥으로 parent 만료분만1..1000개씩 FOR UPDATE SKIP LOCKED로 삭제한다. 각 독립 root의 payload CASCADE와 자기 token의 parent FK/순번 제거는 원자적이다. `(seller_id,expires_at,id)`·`(seller_id,forget_at,id)`의 seller 선두 색인을 사용한다. tombstone에는 범위 검증 hash·요청 digest와 원 token UUID·첫 기간/정렬의 비민감 binding을 forget_at까지 남긴다. 원 token 참조에도 FK가 없고 원 actor/visibility/q 원문을 복제하지 않는다. 기간/snapshot query 생략은 내부 so_read_cursor_binding에서 복원한 뒤 명시 query를 유지해 현재 지문을 재계산한다. 저장 요청 hash를 그대로 재전달하지 않는다. 정리 전후 모두 범위 불일치는400, 같은 범위 만료는410이다. 같은 호출에서 parent 없는 tombstone의 forget_at 도래분을 별도 동일 상한으로 지운다. 읽기는 parent를 먼저 FOR SHARE하고 fresh clock을 재검사한다. 잠금 순서는 cleanup과 같으며40001은 BE의 전체 읽기 재시도 대상이다. 새 스케줄러/운영 실행은 없다.

## 생성 충돌의 인수 경계

정본 writer rank/UUID 잠금 순서는 유지한다. FK KEY SHARE 생성과 실제 root 갱신의40P01/40001은 생성 transaction 전체 rollback 후 **최초 포함 최대3회(자동2회)** 새 MVCC에서 현재 인가/source부터 재구축한다. 기존 HTTP 총 시간·statement10초/idle5초 예산 중 먼저 소진된 한도를 지킨다. 실패 UUID/부분 결과는 발급하지 않고 한도 소진은 기존503 TEMPORARILY_UNAVAILABLE(retryable=true)다. BE의 횟수/503 구현은 T277-88 소유이며 실제 DB 경합 증거는 RS07이다.

## 원천 키와 남은 결손

Q01/Q03/Q04/Q06/Q08의 구체 키·동치 범위는 DB §18.4가 원본이다. Q06은 동결한 포함 내역과 현재 assignment를 혼동하지 않으며 차수별 item을 한 번 센다. 전달은 실제 성공의 시각/attempt/event3값으로 판단한다. Q08은 모든 typed target·연관 상품을 모으고 현재 처리 action 하나로 정규화한다. coverage/원인 진실성·현실 데이터의 전체 모집단은 공급자가 검증해야 한다.

collection_delayed의 connection×`order.collect/claim.read/product.list`와 Job opening2/resolving1 저장은 기존 구현을 소비한다. Job.kind·connection을 예외와 직접 결박한 경우에만 연결×작업 종류로 묶고 원천 없는 기존 예외는 backfill/삭제하지 않는다. fileKind 정본은 없다. R146의 임시 연결별 한 줄 집계만 지원하며 purpose/Import.kind를 재사용하지 않는다. R144 목표인 연결×fileKind의 정본/parser·정책·저장은 별도 T277-91이며 이번 PR 병합 뒤 착수한다.

## 규모·측정·한계

자료량은 거래 이력 N 대신 `P상품+T처리줄+그 원천 UUID+포함 item+SCR 전체 구성원+요청한 sales 상품`에 비례한다. 초기 A안의10만 거래 snapshot당30~70MB 예시는 가정일 뿐 실측/용량 기준이 아니며 현 모델의 근거가 아니다. B안의1001상품 합성 자료에 대해 행 폭/관계 총 크기·후반50행 keyset 실행계획을 실제 PG17에서 기록한다. 수치는 [검증 기록](T277-89-snapshot-verification.md)에 둔다. 운영 상품명 길이·target fan-out·반복 snapshot/cursor 수·24시간 tombstone 증가·WAL/VACUUM과 실제 Q01~Q08 JOIN 성능은 별도 부하 인수다. 작은 자료의 밀리초를 운영 SLO로 사용하지 않는다.

## 과거 실행과 현재 판정

초기 A의 native PG sharedir/timezone 사전 실패4건과 12판 빈 DB 적용/TTL0 분류 실패를 보존한다. 그때의 schema/type 생성은 후보 A의 이력이고 현재 판정으로 재사용하지 않는다. R146 후 B의 국소 검증은 SQL CASE 경계·공유 trigger의 다른 record 필드 참조·합성 source enum·새 guard alias 충돌을 실제 실패로 발견해 해당 원인을 교정했다. 실패 로그는 덮어쓰지 않는다. 전체 V2 횟수·현재 source/CI·미실행은 검증 기록에서 별도로 관리한다.
