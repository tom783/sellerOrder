# T277-134 독립 구현과 검증

기준: `origin/main` `bc6f4c17c2144c31baec0263a27c0a8738d19523`(PR #213 포함), Node 26.15.0, pnpm 12.29.0. 2026-12-24 KST의 로컬 결과다. 원격 CI, 독립 검수, 웹 실제 연결 및 병합 판정은 별개다. 직전 독립 조사의 시험 결과는 이 구현의 시험 결과로 세지 않는다.

R319·R322·R324에 따라 `listHomeProductDispatches`를 OpenAPI, API.md와 생성 타입에 추가했다. 새 종류의 cursor나 DB 열을 추가하지 않고 현재 인증·판매자와 홈 snapshot을 검사한다. 기존 `HomeReadModel`이 제공하는 집합·그룹과 snapshot 상품주문·옵션을 사용하며, 수량은 같은 seller·차수·주문의 현재 `po_lines`에서 미종료 줄 우선·최신 생성 줄 순으로 한 줄만 고른다. 현재 공급처와 수량은 `valueAsOf`, 구성과 순서는 `snapshotAsOf`로 구분한다. 부분 확인 시 알 수 없는 수량은 null이고 R203·R297처럼 안전하게 분리하지 못하는 경우 이 구현은 확인되지 않은 전체 발주 줄을 내보내지 않는다. 선택한 상품의 표시를 위한 이름은 snapshot의 상품명과 현재 판매 옵션 이름을 제공한다.

## 독립 검증

- 작업 전용 PG 17.12와 별도 socket·임의 loopback 포트를 사용한 실제 HTTP·DB 시험은 [실행 기록](evidence/T277-88-t277134-http-09.log), [입력 지문·명령 결과](evidence/T277-88-t277134-http-09.json)에 있다. 합성 보관 상품·미인증·타 판매자·타 홈 snapshot·빈 결과·만료 410 및 잘못된 범위 400, 수량·공급처 변경, 500/501줄, 원본 줄 누락·중복·동결, R203과 R297, 밀린·자동·오늘 보냄을 검증했다. 같은 snapshot에서 상품 목록의 보낼 주문 수와 자동 주문 수를 각 상세 줄의 주문 수와 대조했다.
- 첫 공급처 변경 시험은 양쪽 복합 FK를 같은 트랜잭션에서 갱신하지 않아 실패했다([원 기록](evidence/T277-88-t277134-http-01.log)). `purchase_orders`와 해당 `po_lines`의 공급처를 함께 바꾼 뒤 재실행했다. 최초 계약 전체 검사는 새 operation을 기존 고정 해시에 포함해 실패했고, 신규 경로를 별도로 검증하면서 이전 계약은 이전 해시로 계속 대조하도록 고쳤다. 이후 screen 추적성 목록의 신규 operation을 예전 목록과 그대로 비교한 실패도 보존했다([기록](evidence/T277-134-contract-03.log)). 전체 계약 시험을 다른 검사와 함께 실행한 회차에서는 기존 시험 하나가 5초 제한을 넘어 실패해([기록](evidence/T277-134-contract-04.log)) 단독으로 재실행했다.
- `pnpm api:web-types`, `pnpm api:web-types:check`, `pnpm typecheck`, 변경 경로 eslint, `pnpm build`, 전체 `pnpm ci:contract`를 실행했다. 빌드는 작업 워크트리에 `.next`가 없던 상태에서 생성했다. 새 타입은 수동 편집하지 않았다.
- [실행 계획·측정](evidence/T277-134-perf-04.json)은 합성 상품 5,000개와 해당 상품의 발주 한 줄, PostgreSQL 17.12에서 실제 인증 HTTP 단일 조회 258.09ms, 수량 조회에 해당하는 SQL의 `EXPLAIN ANALYZE` 실행 0.348ms다. 해당 계획은 snapshot 구성원과 발주 줄에 각각 기존 index scan을 사용한다. 이 수치는 한 번의 로컬 측정이며 5,000개 발주 줄이나 동시 부하에 대한 성능 보장은 아니다.

## 남은 작업

`home-product-dispatch.tsx`는 별도로 작성했지만 진입점에 연결하지 않았다. T277-132 PR #239가 병합된 최신 main에서 `dashboard-header.tsx`의 선택 상품 경로와 R323/R206의 `home-reader.ts`, `read-provider.ts`, `home-read-model.ts`, 공용 홈 화면/시험을 대조하고 연결한다. 서버 실행판과 화면 실행판을 같은 출처로 띄워 실제 웹 진입·로딩·빈 결과·실패·보관 및 활성 상품 상세 호환을 확인한다. 최신 OpenAPI 동시 작업의 순서를 조정하고 clean V2, 현재 PR head의 필수 CI와 독립 검수를 완료하기 전까지 이 작업을 완료로 보지 않는다.

핵심 가치 점검: 선택한 상품과 판매 옵션을 기준으로 묶고 공급처를 현재 표시 정보로 둔다. 구매자 정보를 반환하지 않는다. 보관 여부가 상품의 소유권 검사를 우회하지 않는다.
