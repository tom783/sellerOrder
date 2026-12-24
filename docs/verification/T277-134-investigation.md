# T277-134 독립 조사

> 이 문서는 R319·R322·R324 확정 전 조사 기록이다. 이후 독립 구현과 검증은 [T277-134 독립 구현](T277-134-independent.md)을 따른다.

- 기준: `origin/main` `bc6f4c17c2144c31baec0263a27c0a8738d19523`(PR #213의 `5ec981c563504597b8bf6850927641ab28cb8609` 포함), 2026-12-24 11:39 KST. 공개 계약과 구현은 바꾸지 않았다.
- 결정 대기: R319. 상품별 보낼 발주 읽기 계약과 OpenAPI 변경 순서는 개발 총괄의 답을 따른다. 실제 HTTP·DB·웹 연결, 원격 CI와 독립 검수는 아직 하지 않았다.

## 재사용 경로와 한계

`OwnerApi.read` → `OwnerSessions.authenticate` → `inTenant`는 매 요청 현재 인증·판매자 문맥과 repeatable-read 경계를 적용한다(`packages/server/src/owner-api.ts`, `transaction.ts`). `ReadSnapshotRepository.select`/`lock`은 현재 visibility와 토큰을 검증한다(`read-snapshot.ts`). `HomeReader.model`은 같은 홈 snapshot의 발주·상품주문을 읽고 `HomeReadModel`의 `overdue`, `today`, `automatic` 판정에 넘긴다(`home-reader.ts`, `home-read-model.ts`). 상품 목록은 이 결과에서 상품 ID별 주문을 집계한다(`read-provider.ts`).

DB 계약 §18.4 및 §22.2의 `read_snapshot_products`는 보관 여부를, `read_snapshot_dispatches`와 `read_snapshot_dispatch_items`는 같은 seller/snapshot의 차수·상품·판매 옵션·상품주문 ID를 보존한다. 상품·차수·주문 구성원을 결합할 수 있지만 주문 상세 표시값 전체를 고정한 표는 아니다. DB §23.10은 전달 후 종료된 줄도 보낸 기록을 위해 보존한다고 규정하므로 단순히 snapshot item의 존재만으로 남은 주문이라고 가정할 수 없다. 현재 `read-home.ts`는 전송 실패 시 보낸 집합과 남은 집합이 다르면 coverage를 부분으로 두며, `HomeReader.model`은 저장된 구성원을 소비한다. 실제 상세 표시값의 현재성·스냅샷 경계와 권한 재확인은 계약 결정과 DB/API 수렴이 필요하다.

기존 `listHomeDispatches`는 seller 전체이며 자동 차수의 `productPreview`는 null, 수동 미리보기는 일부 상품만 제공한다. 기존 `getBatch`의 `BatchLine.included`는 차수 포함 여부이지 홈 snapshot 시점의 남은 집합이라는 계약이 아니다. `listBatches`는 단일 상태 조건만 제공한다. 현재 서버의 `routing.ts`에는 `getProduct`, `listBatches`, `getBatch` 경로가 없다. `DashboardReader.batches`는 `ended_at`을 읽지 않고 각 `po_lines`를 `included=true`로 투영하므로 선택 상품의 남은 주문 판정에 그대로 쓰지 않는다.

`work-shell.tsx`는 홈 선택 시 `homeFilter`와 동일한 `homeSnapshot`으로 상품 목록을 읽고, `dashboard-header.tsx`는 선택된 상품에 `ProductDetail`을 표시한다. 11:38 KST에 확인한 T277-132 워크트리의 변경 경로는 `read-home.ts`, `home-api.ts`, `home-reads.tsx`, `home-api.test.ts`, `home-read.integration.test.ts`, `home-filters.spec.ts`이며 `dashboard-header.tsx`와 `product-detail.tsx`의 실제 변경은 없었다. 소유권까지 확정한 뜻은 아니며 연결은 T277-132 병합 후 확인한다. `design/blocks/order-summary.md`는 새 화면 확정 전 사용 금지이며 상품 상세 블록도 없다고 명시한다.

## 시험 인계

`packages/server/src/home-product-membership.test.ts`는 합성 입력에서 밀린·자동 차수의 선택 상품주문만 남기고 제외·이월·미래·전달 완료·다른 상품을 구분하는 순수 모델 시험이다. 상품 ID 문자열을 보관 상품의 대역으로만 사용하므로 DB 보관 상태·인증·테넌트를 증명하지 않는다. 자동 발주 미리보기가 null인 것도 확인한다.

기존 합성 DB 준비는 `packages/server/test/fixtures/read-provider.ts`의 `seedReadProvider`와 `seedTodayDispatch`, 실제 인증 HTTP는 `read-provider-http.ts` 및 `pg-fixture.ts`를 재사용할 수 있다. `home-pending-summary.integration.test.ts`는 보관 상품 포함·다른 판매자·snapshot·재전송·전달 후 종료·수집 실패 사례를 제공한다. 후속 상세 HTTP 시험에는 같은 상품의 밀림과 자동, 타 상품·타 seller, 무인증, 종료/이월/취소/미래/전달 완료, 빈 결과·실패·스냅샷 교체를 별도로 검증한다. 실제 브라우저에서도 승인 진입점과 빈·오류 상태를 확인한다.

로컬 Node 26.15.0, pnpm 12.29.0, frozen lockfile 설치 후 대상 단위 시험 1건, 서버 typecheck, 새 시험 파일 eslint가 통과했다. 최초 단위 시험은 이월 fixture의 인수 위치를 잘못 넣어 실패했고 fixture 수정 후 통과했다. 제품 기준 상세·판매자 권한·기존 활성 상품 호환은 구현 및 실제 연결 시험 전에는 완료로 판정하지 않는다.
