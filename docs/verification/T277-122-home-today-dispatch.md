# T277-122 오늘 발주 조회 검증

- 기준: 기획 PR #145·[#158](https://github.com/tom783/sellerOrder/pull/158) 병합판 `3856295`, 계약 PR #146과 R203·R209·R211·R212·R215·R216 답변. 이후 main의 #153은 외부 플랫폼 전달과 홈 완료 기록 단위를 바꿨고 #152는 홈 할 일 필터를 보강했다. 오늘 발주 상품 집계·정렬은 유지하며 이번 PR은 차수 발송 방식 조회를 추가한다.
- `dispatchOrder=priority`는 선택적이며 이전 정렬 호출과 cursor 지문을 보존한다. 판매처 필터는 홈 snapshot에 동결되지 않으므로 전용 정렬과 조합하지 않는다. 기존 `salesChannel` 호출 자체는 바꾸지 않는다.
- 포함 상품주문은 차수별 고유 item으로 센다. 보관 상품도 포함하고, 매핑 없는 포함 item은 차수 수에 두되 상품 목록 coverage를 partial로 내리며 내부 차수/item ID만 기록한다. R203에 따른다.
- `pnpm ci:contract`: 454개 통과. `pnpm api:web-types:check`, `pnpm typecheck`, `pnpm lint`, `pnpm unit`, `pnpm build`: 통과.
- 실제 HTTP와 격리 PostgreSQL 17: `pnpm --filter @sellerorder/server exec vitest run --config vitest.integration.config.ts test/home-dispatch.integration.test.ts` 6개 통과. 차수 발송 방식, 공급처 설정 변경, trade_link/manual/self/기존 미지원 경로, 20건 중 버튼 14건·직접 파일 및 미확인 분리, 자체 출고 제외와 여러 페이지를 검증한다. 105상품·여러 페이지·동률 ID·변경 중 고정 이름·보낼/보냄·보관 상품·부분 확인·검색·테넌트 격리·KST 경계·빈 결과와 실제/예정 시각을 검증한다. HTTP 응답은 OpenAPI 스키마로도 검증한다.
- 전체 `pnpm ci:integration`은 기존 `home-read.integration.test.ts`의 두 fixture가 PostgreSQL `state_events_check1`(recorded_at ≥ occurred_at)을 위반해 실패했다. fixture는 호스트 시계의 occurred_at과 PostgreSQL 서버 시계의 recorded_at을 혼용한다. 로컬 Docker에서는 양쪽 시계가 약 1~2ms 차이 나 위반이 재현됐다. 별도 작업 T277-135에서 처리한다. 실행 도중 변경한 신규 검사의 일시적 실패는 수정 후 위 단독 재실행으로 확인했다.
- 판매 금액 공급자는 원 거래의 금액 산식을 아직 승인하지 않아 `read-source.ts`에서 NULL만 공급한다. 전용 표시 금액도 전부 NULL이다. 금액 공급 후 최근 30일·부분 확인·미상·이름·ID와 페이지 순서의 실제 DB/HTTP 검증은 T277-95 공급 연결 뒤 실행해야 한다. 합성 금액으로 공급 완료를 주장하지 않는다.
- 보관 상품의 목록 선택 이후 상세 GET은 현재 서버 라우트가 없으며 T277-134에 분리했다. 저장상 NULL 옵션 포함 주문은 시험 fixture의 직접 UPDATE로 재현했고 현재 서버에서 해당 차수를 만드는 실제 쓰기 경로는 확인하지 못했다. 운영 경로가 존재한다는 뜻은 아니다.
- 핵심 가치 점검: 상품별 한 줄과 보낼·보냄 건수로 상품을 기준으로 하며, 미상 금액을 0으로 표시하지 않고 공급처는 차수 상세에만 둔다. 화면 작업과 DB 계약·스키마·운영 데이터 변경은 없다.

- 추가 인계: 차수 발송 방식은 `purchase_orders.mode_snapshot`의 review·automatic·그 밖의 unknown으로 읽는다. 현 DB는 차수 동결 전 변경을 물리적으로 막지 않고 홈 snapshot은 방식을 보관하지 않는다. R209는 별도 읽기 snapshot 열 없이 원본을 조회하고, 생성 직후 원본 고정 강제는 첫 차수 생성 제품 코드의 선행 작업 R210으로 분리했다. R211은 확인된 버튼 대상 상품주문 수와 미확인 상품주문 수를 각각 반환하도록 확정했다. R216에 따라 자체 출고는 오늘 발주 모집단에서 제외한다. 자동 차수를 받은 보내기 명령의 계약은 미확정이다. 전달 경로는 발송 확정 전 변경 가능하며 같은 읽기 snapshot에도 저장되지 않으므로, 원본 변경 시 기존 snapshot의 경로와 버튼 합계가 달라질 수 있다. T277-140은 읽기 snapshot 저장을 추가하고 이 공급자의 전환은 별도 후속이다. 차수 생성 뒤 연결 회수는 거래 연결 저장 후속 범위다. 기존 Dashboard.openBatches는 별도 Batch 계약을 쓰므로 저장 trade_link 등과의 정합은 T277-147로 분리했다.
