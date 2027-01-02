// docs/contracts/openapi.yaml의 셸 조회·송장 입력 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공통 왼쪽 상품 색인 조회
         * @description 공통 왼쪽 상품 색인 조회
         */
        get: operations["listProducts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 상품 머리·기본 발주 조건 조회
         * @description 상품 머리·기본 발주 조건 조회
         */
        get: operations["getProduct"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/dashboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 홈 할 일·발주·판매 현황 조회
         * @description 홈 할 일·발주·판매 현황 조회 R47/R48: 기한 없는 서버 API 읽기는 enqueue 때 불변 저장한 job_input_snapshots.read_deadline_at(최초 scheduled_at+당시 승인30/15/60분)을 원본으로 fresh DB now와 검사한다. 정책값 변경/재인수/갱신으로 연장 없음, 저장값 누락은 차단·현재 상한 fallback 금지, 명시기한 경로 유지. 실제 인수 때만 not_after/recovery_epoch 함께 고정하고 창 대상은 min(저장 절대시각,창 끝). 조회 Job.notAfter nullable·임대 nonNULL이며 공용 readDeadlineAt 필드 추가 없음. PR23의 예약됨/재시도대기 서버 읽기3종만 system/read_deadline_passed·CAS/이력/조건부 outbox 원자 종결, 성공 checkpoint 미전진·다음 기존 예약. 쓰기/실행중/에이전트대기 제외. DB 저장/catalog 및 F-2 실제 시험은 후속. R48/PR24: collection_delayed는 동일 seller/connection/readKind의 실제 종결 Job 연속2건으로 예외1, causeId=collectionScope.connectionId. 연결명/읽기 종류로 표시·상품 ID/옵션 ID/상품명null·옵션명빈문자열·영향 연결1, 다른 kind 상품명 제약 유지. 같은 scope 다음 읽기 성공을 시스템이 재검증하면 담당중도 TRN-EXC-12 자동해소, resolvedAt/같은 resolutionReason 제공. 판매 알림 생성/전송0·조치 화면 유지. 다른 scope/중복 tick·이벤트 재처리로 횟수/해소 영향 없음. 이미 해소한 조치 새 효과0, 수동/자동 경합은 같은 exception 잠금/CAS; 새 요청은 낡은 판412 또는 현재 해소 상태409 INVALID_TRANSITION, 기존 receipt 재생은 현재 권한/상태 투영 후 효과 재실행 없음. getException 재조회로 이미 해소됨/시각/이유를 표시한다. DB catalog/유일성·F-2 transaction/UI 시험은 후속.
         */
        get: operations["getDashboard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 통합 상품주문 조회
         * @description 통합 상품주문 조회
         */
        get: operations["listOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공급처별 차수·상품 내역 조회
         * @description 공급처별 차수·상품 내역 조회
         */
        get: operations["listBatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exceptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 원인별 할 일·긴급·미룸 조회
         * @description 원인별 할 일·긴급·미룸 조회 R47/R48: 기한 없는 서버 API 읽기는 enqueue 때 불변 저장한 job_input_snapshots.read_deadline_at(최초 scheduled_at+당시 승인30/15/60분)을 원본으로 fresh DB now와 검사한다. 정책값 변경/재인수/갱신으로 연장 없음, 저장값 누락은 차단·현재 상한 fallback 금지, 명시기한 경로 유지. 실제 인수 때만 not_after/recovery_epoch 함께 고정하고 창 대상은 min(저장 절대시각,창 끝). 조회 Job.notAfter nullable·임대 nonNULL이며 공용 readDeadlineAt 필드 추가 없음. PR23의 예약됨/재시도대기 서버 읽기3종만 system/read_deadline_passed·CAS/이력/조건부 outbox 원자 종결, 성공 checkpoint 미전진·다음 기존 예약. 쓰기/실행중/에이전트대기 제외. DB 저장/catalog 및 F-2 실제 시험은 후속. R48/PR24: collection_delayed는 동일 seller/connection/readKind의 실제 종결 Job 연속2건으로 예외1, causeId=collectionScope.connectionId. 연결명/읽기 종류로 표시·상품 ID/옵션 ID/상품명null·옵션명빈문자열·영향 연결1, 다른 kind 상품명 제약 유지. 같은 scope 다음 읽기 성공을 시스템이 재검증하면 담당중도 TRN-EXC-12 자동해소, resolvedAt/같은 resolutionReason 제공. 판매 알림 생성/전송0·조치 화면 유지. 다른 scope/중복 tick·이벤트 재처리로 횟수/해소 영향 없음. 이미 해소한 조치 새 효과0, 수동/자동 경합은 같은 exception 잠금/CAS; 새 요청은 낡은 판412 또는 현재 해소 상태409 INVALID_TRANSITION, 기존 receipt 재생은 현재 권한/상태 투영 후 효과 재실행 없음. getException 재조회로 이미 해소됨/시각/이유를 표시한다. DB catalog/유일성·F-2 transaction/UI 시험은 후속. R48/PR24: collection_delayed는 동일 seller/connection/readKind의 실제 종결 Job 연속2건으로 예외1, causeId=collectionScope.connectionId. 연결명/읽기 종류로 표시·상품 ID/옵션 ID/상품명null·옵션명빈문자열·영향 연결1, 다른 kind 상품명 제약 유지. 같은 scope 다음 읽기 성공을 시스템이 재검증하면 담당중도 TRN-EXC-12 자동해소, resolvedAt/같은 resolutionReason 제공. 판매 알림 생성/전송0·조치 화면 유지. 다른 scope/중복 tick·이벤트 재처리로 횟수/해소 영향 없음. 이미 해소한 조치 새 효과0, 수동/자동 경합은 같은 exception 잠금/CAS; 새 요청은 낡은 판412 또는 현재 해소 상태409 INVALID_TRANSITION, 기존 receipt 재생은 현재 권한/상태 투영 후 효과 재실행 없음. getException 재조회로 이미 해소됨/시각/이유를 표시한다. DB catalog/유일성·F-2 transaction/UI 시험은 후속.
         */
        get: operations["listExceptions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/listings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 연결 필요와 판매처별 판매 조회
         * @description 연결 필요와 판매처별 판매 조회
         */
        get: operations["listListings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/listing-connection-rows": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * SCR-05 연결 필요 표시줄과 전체 수 조회
         * @description 저장행 listListings와 별개인 읽기 표현. DB PR81 1e42442 §3.2/Q03의 같은 seller/source 권한·활성·snapshot 집합을 원문 정확값으로 묶은 뒤 발견됨/제안있음 존재로 포함한다. 목록·페이지·페이지 절단 전 전체 수와 ProductPage.connectionSummary가 같은 집합을 공유한다. 그룹 연결/자동 적용 쓰기를 지원하지 않으며 기존 Listing.id/쓰기 API를 재사용해 이 행을 연결하지 않는다.
         */
        get: operations["listListingConnectionRows"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * DEC-046 처리 줄과 보낼 발주의 전체 요약 조회
         * @description 기존 getDashboard/counts는 변경하지 않는다. 처리 화면의 한 줄을 한 건으로 정규화한 seller 전체 집합과 보낼 발주를 같은 home snapshot에 고정한다. 상품 검색·선택·표시 기간과 독립이며 x-home-filter-contract와 API.md §17을 따른다.
         */
        get: operations["getHomeSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/menu-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 메뉴의 먼저 확인할 일 수와 확인 상태 조회
         * @description T277-384. 같은 확인 기준과 시각에서 getHomeSummary.urgent와 같은 seller 전체 처리 줄 수다. 두 읽기는 처리 줄 분류와 확인·집계 규칙을 한 곳에서 재사용한다. 상품·검색·기간 조건을 받지 않는다. 홈·연결 스냅숏과 cursor를 만들거나 갱신하지 않는다. 옛 서버의 404 NOT_FOUND는 미지원으로 보고 기존 getHomeSummary로 읽는다.
         */
        get: operations["getHomeMenuSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/tasks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 전체·긴급·남은 할 일의 처리 줄과 상품과 무관한 일 조회
         * @description 원 예외 행 목록이 아닌 읽기 전용 처리 줄 또는 가운데 표시줄이다. 같은 연결 줄의 개별 주문 예외를 합치고 같은 처리 ID를 긴급과 남은 할 일에 중복 배치하지 않는다. filter 생략은 전체 할 일 선택과 같다. q는 view=rows에서만, productId는 view=tasks(생략 포함)에서만 허용한다. 표시 기간은 받지 않는다. view=rows에서는 scope/category를 받지 않는다. 요약은 검색과 독립이다. 원 예외 상세·조치는 기존 getException 등에서 현재 권한/판을 재확인한다. R538에 따라 이어 읽는 처리 줄과 표시줄은 현재 종료 상태를 표시하되 최초 집합·순서·묶음·건수를 유지한다. 종료 줄은 처리할 수 없다.
         */
        get: operations["listHomeTasks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/dispatches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 보낼 발주와 자동·미래·오늘 보낸 발주 요약 순회
         * @description 같은 home snapshot에서 기간 제한 없이 보낼 발주와 자동·미래·오늘 보낸 발주를 조회한다. 자체 출고와 보낼 발주의 취소 차수는 제외하며 오늘 성공 후 취소된 차수는 보낸 기록에 포함한다. 경로 미확인을 별도로 준다. 상세는 getBatch로 조회한다.
         */
        get: operations["listHomeDispatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/products/{productId}/dispatches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 선택 상품의 보낼 발주와 오늘 보낸 발주 조회
         * @description R319·R322·R324. 필수 homeSnapshot의 같은 seller·상품·발주서×판매 옵션 구성과 순서를 한 응답으로 읽는다. 오늘 이하 미전송·오늘 보냄·경로 미확인을 제공하며 미래와 자체 출고는 제외한다. 공급처와 수량은 응답 valueAsOf 시점의 현재 값이다. 구매자 정보와 전체 합계는 제공하지 않는다.
         */
        get: operations["listHomeProductDispatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/product-sales": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 기본 홈의 상품별 판매 금액과 공급가 차감 조회
         * @description DEC-039 기본·무선택·숫자 무필터 상태의 BR-018 읽기. 기존 listProducts의 현재 인가/활성 상품 전체와 getProduct의 Revenue 의미를 재사용한다. 행과 totals는 같은 상품 집합·표시 기간·snapshot이며 현재 페이지나 Dashboard.revenue에서 역산하지 않는다. 표 모양·새 분석 지표·새 정렬 정책을 확정하지 않는다. API.md §17의 R139 보강 참조.
         */
        get: operations["listHomeProductSales"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderItemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 상품주문 상태 축·수취인·기록 조회
         * @description 상품주문 상태 축·수취인·기록 조회 판매자 주문 상세는 주문 묶음의 판매처 주문번호(externalOrderId)와 공급처와 발주 묶음의 자체 발주 번호(purchaseOrderLineNumber)를 구별한다(DEC-051).
         */
        get: operations["getOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderItemId}/tracking": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 판매자가 송장 입력·수정
         * @description 송장 검증·동일 번호 다른 상품주문 충돌 차단. 입력은 판매처 반영 완료 아님. 클레임/취소 보류 유지, 유효 송장은 판매자 범위 예약 원자성. 미가입 공급처의 송장 엑셀에서 온 입력은 purchaseOrderLineNumber를 함께 보낸다. 띄어쓰기·하이픈(-)·영문 대소문자를 무시하고 판매자·공급처·실제 전달된 대상 발주 줄에서 전체 일치시킨다. 미발급·형식 오류·미일치·다른 줄 번호는 송장과 접수를 저장하기 전에 422 TRACKING_INVALID로 거절하고 errors에 번호 칸과 까닭을 넣는다. 판매자가 해당 주문을 열어 직접 송장을 입력하는 기존 호출은 번호 칸을 생략한다.
         */
        put: operations["recordTracking"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 업로드 엑셀 행별 검증 시작
         * @description 검사 완료 uploadId+형식 판 고정. 같은 원본/행은 원 판매 경로+외부 주문번호+줄 번호 또는 자체 import identity로 중복 억제. 아직 주문 등록 아님. kind=tracking인 미가입 공급처 송장 엑셀은 실제 전달된 발주 줄의 자체 발주 번호(purchaseOrderLineNumber)로 검증한다. 번호가 빠졌거나 자기 발주 줄과 일치하지 않는 행은 확인필요와 행의 errors를 반환한다(DEC-051·R512).
         */
        post: operations["createImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/imports/{importId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 엑셀 검증/부분 성공·행 오류 조회
         * @description 엑셀 검증/부분 성공·행 오류 조회
         */
        get: operations["getImport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/imports/{importId}/rows/{rowId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 엑셀 오류 행 수정 후 재검사
         * @description 검증 완료·아직 반영 안 된 해당 행만. 입력한 칸으로 수정한 뒤 행 전체 재검증. 잘못된 수량/연락처는 이유와 입력 유지, 재검증 통과 전 등록 금지. 반영된 다른 행을 재등록하지 않는다. 미가입 공급처 송장 엑셀의 번호는 values.purchaseOrderLineNumber로 고친다. 대상 줄이 이미 정해졌다면 다른 발주 줄의 번호로 바꿔 끼우지 않는다.
         */
        put: operations["correctImportRow"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/imports/{importId}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 선택한 통과 행만 반영
         * @description 행별 원자적·부분 성공. 검증 실패 행 등록 금지, 결제 N은 결제대기만. 같은 파일 재업로드도 의미상 원 키로 중복 감지, 달라진 행은 판매자 확인. 반영/오류 수정 완료 또는 폐기 때 원본 실제 삭제, 대상 가림보다 오래 보관 불가. 미가입 공급처 송장 엑셀의 통과 행도 반영 시 현재 귀속과 실제 전달된 대상 발주 줄의 자체 발주 번호 전체 일치를 다시 검사한다. 일치하지 않는 행은 확인필요와 errors를 반환하며, 그 행의 송장·효과·성공 접수를 기록하지 않는다.
         */
        post: operations["commitImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description 권한 필터 뒤 목록. today_dispatch는 보관 상품도 포함하며 그룹 순서와 각 그룹의 이름순을 고정한다. 빈 items와 hasMore=false는 정상 빈 결과다. cursor는 현재 seller/권한·정규화 q·from/to·salesChannel·groupBy·sort·snapshot에 묶인다. R163 일반 상품 조회는 최초 MVCC의 상품 구성·순서·정렬 키·표시기간 Revenue와 unknownAmountCount/취소·반품 집계를 독립 snapshot에 고정한다. 다음 페이지 사이 주문·취소가 변해도 최초 asOf·기간·표시 결과를 유지한다. homeFilter/homeSnapshot은 구성·순서만 고정하고 표시 매출과 ProductPage.asOf는 현재 요청에서 읽으며 homeSelection.asOf로 소급하지 않는다. 같은 homeSnapshot의 다른 표시기간은 cursor 없이 첫 페이지부터 읽는다. 일반 상품과 홈 상품의 각 snapshot/cursor는 최초 DB asOf+900초 비연장, expires_at+24시간 안 범위가 같은 만료410·이후 확인 불가400이며 두 경우 첫 페이지부터 새 조회한다. 일반 상품 root와 home/SCR-05의 payload·수명·정리는 독립이다. 현재 인가와 활성·연결·수집 범위를 매 호출 재검사하고 범위 변경은400으로 차단한다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 상품 이외의 일반 cursor 보존은 바꾸지 않는다. */
        ProductPage: {
            /** @description today_dispatch에서 필수. 같은 snapshot에서 각 묶음을 마지막 줄까지 읽은 경우에만 true이며 확인 미완료는 false. 묶음은 건수를 표시하지 않는다. */
            dispatchGroups?: {
                overdue: boolean;
                today: boolean;
                automatic: boolean;
            };
            /** @description homeFilter 지정 시 새 공급자에서 필수이며 q/기존 필터 적용 뒤 고유 상품 전체 수·같은 home snapshot을 반환한다. 기존 요청/구 응답은 생략을 유지한다. connectionSummary는 homeFilter와 무관한 기존 전체 연결 필요 표시줄 수를 그대로 제공한다. */
            homeSelection?: components["schemas"]["HomeProductSelection"];
            items: components["schemas"]["Product"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** @description work_priority 요청의 첫/후속 페이지에서 필수. 기존 sort 응답은 생략 가능. 기준 기간/정렬 키/이름을 cursor의 동일 snapshot에 고정한다. */
            workSort?: components["schemas"]["ProductWorkSort"];
            /** @description 새 listProducts 공급자는 모든 sort/검색/페이지에서 필수로 제공한다. 제품 필터와 무관한 seller 전체 SCR-05 연결 필요 집합이다. 첫 페이지에 결합한 요약 snapshot을 제품 cursor의 후속 페이지에도 유지한다. */
            connectionSummary?: components["schemas"]["ListingConnectionSummary"];
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z. 일반 상품 cursor는 최초 표시 snapshot의 시각을 모든 페이지에 유지한다. homeFilter/homeSnapshot의 상품 조회는 표시 매출을 읽은 현재 요청 시각이며 homeSelection.asOf와 다를 수 있다.
             */
            asOf: string;
        } & unknown;
        /** @description homeFilter 지정 시 새 공급자에서 필수. total은 검색 q와 기존 상품 필터를 AND 적용한 조건 안의 중복 없는 상품 수이며 처리 줄 수·영향 주문 수와 다르다. unrelatedTodos는 검색과 독립인 summary의 해당 seller 전체 값이고 today_dispatch에서는 비표시이므로 null이다. 확인된 0의 줄만 숨기며 미확인을 0으로 숨기지 않는다. date와 이 객체의 asOf는 최초 home snapshot 기준으로 표시 from/to와 독립이다. listProducts의 표시 매출·ProductPage.asOf는 현재 요청의 읽기이며 여기의 asOf로 소급하지 않는다. 구 응답의 필드 생략은 미지원이며 빈 결과가 아니다. */
        HomeProductSelection: {
            filter: components["schemas"]["HomeFilter"];
            snapshot: string;
            /** Format: date-time */
            asOf: string;
            /** Format: date */
            date: string;
            coverage: components["schemas"]["HomeCoverage"];
            total: components["schemas"]["CountObservation"];
            unrelatedTodos: components["schemas"]["CountObservation"] | null;
        } & (unknown & unknown);
        /**
         * @description 한 번에 한 조건. 같은 상품에 긴급·비긴급 처리 줄이 각각 있으면 urgent와 remaining_todos 양쪽에서 찾을 수 있다. 해제는 homeFilter를 생략한 새 요청이다.
         * @enum {string}
         */
        HomeFilter: "urgent" | "today_dispatch" | "remaining_todos";
        /**
         * @description complete만 해당 snapshot의 모집단 확인 완료다. partial은 일부 자료만 확인했고 uncollected는 필요한 자료를 아직 확인하지 못했다. 두 경우 정확한 전체 수는 CountObservation.uncollected로 표시하며 관측한 부분 수/빈 배열을 전체 수나 확인된 0으로 승격하지 않는다. 완전했던 과거 snapshot은 complete + known/stale=true/실제 asOf로 표현한다.
         * @enum {string}
         */
        HomeCoverage: "complete" | "partial" | "uncollected";
        /** @description known의 0만 확인된 0이다. 필요한 대상 범위의 수집/완전한 집계가 미확인이면 uncollected·value/asOf=null·stale=true다. 확인된 과거 snapshot은 known·stale=true·실제 asOf로 표현하며 현재값이라고 부르지 않는다. Dashboard.asOf는 응답 평가 시각이며 수집 성공 시각의 대용이 아니다. 새로운 신선도 임계값을 만들지 않고 기존 연결 상태/최종 성공·수집 범위를 재사용한다. */
        CountObservation: {
            value: number | null;
            /** @enum {string} */
            state: "known" | "uncollected";
            /** Format: date-time */
            asOf: string | null;
            stale: boolean;
        } & unknown;
        /** @description 왼쪽 상품 색인과 오른쪽 상품 머리의 공용 조회 모델. 공급처/판매처는 필터·묶어 보기다. */
        Product: {
            /** @description 저장 응답에서 필수. 공급처 미변경이면 null이며 읽기 응답에서는 생략 가능. */
            supplierChangeResult?: components["schemas"]["DispatchSupplierChangeResult"] | null;
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description products의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            name: string;
            thumbnailUrl: string | null;
            optionCount: number;
            salesChannels: string[];
            todoCount: number;
            urgentCount: number;
            revenue: components["schemas"]["Revenue"];
            fulfillment: components["schemas"]["FulfillmentSettings"];
            /** @description 공급처 일정·쉬는 날과 상품·옵션 상속을 적용한 상품 전체 다음 발주. 미확인은 unknown이며 판매·차수 페이지의 MIN으로 대체하지 않는다. */
            nextDispatch?: components["schemas"]["NextDispatch"];
            /** @description homeFilter=today_dispatch에서 필수. 다른 상품 읽기에는 제공하지 않는다. */
            pendingDispatch?: components["schemas"]["HomePendingProduct"];
            /** @description listProducts sort=work_priority의 각 행에서 필수. 기존 Revenue 계산식을 정렬 snapshot의 KST 고정30일에 적용한다. 표시용 revenue의 from/to와 독립이며 period는 ProductPage.workSort.period와 같다. 부분 확인 합과 unknownAmountCount를 그대로 보존한다. */
            workSortRevenue?: components["schemas"]["Revenue"];
            lastCheckedAt: string | null;
            stale: boolean;
        };
        /** @description 저장 시 다시 계산한 실제 수와 실제 다음 시각. 보류 주문도 옮기고 보류 상태는 유지한다. */
        DispatchSupplierChangeResult: {
            actualMovedOrderCount: number;
            nextDispatch: components["schemas"]["DispatchComputedNextOccurrence"];
            retainedOrderCount: number;
        };
        /** @description 계산 실패는 성공 응답에 넣지 않고 503으로 반환한다. */
        DispatchComputedNextOccurrence: components["schemas"]["DispatchNextOccurrence"] & {
            /** @enum {unknown} */
            state?: "scheduled" | "no_enabled_time" | "none_within_year";
        };
        /** @description KST 규칙으로 평가한다. unknown은 확인 실패이며 시각 없음과 구별한다. 예정은 주문이 온 때와 평가 시각 모두보다 뒤다. 1년 끝은 평가 시각에서 센다. */
        DispatchNextOccurrence: {
            /** @enum {string} */
            state: "scheduled" | "no_enabled_time" | "none_within_year" | "unknown";
            /** Format: date-time */
            at: string | null;
            /** Format: date-time */
            asOf: string;
        } & unknown;
        /** @description JSON 쓰기 판은 0~9007199254740991 안전 정수. 상태 전이 version/합성 root mutation_revision의 의미는 자원별로 구별한다. DB bigint는 BigInt 범위 검사 뒤에만 Number로 변환, 초과/증분 고갈은 실패·감소/순환 금지. HTTP ETag와 동일시하지 않는다. */
        Revision: number;
        /** @description 결제 확인 판매의 가격-할인 합. 확인된 취소/반품은 원 결제 기간에서 제외. 교환 재발송 제외. 공급가 없는 판매는 차액 계산에서 제외하고 건수 표시. 토스 가격 의미 PoC 전 미확인 금액은 null. */
        Revenue: {
            period: components["schemas"]["Period"];
            salesAmount: components["schemas"]["Money"] | null;
            supplyCostAmount: components["schemas"]["Money"] | null;
            salesLessSupplyCost: components["schemas"]["SignedMoney"] | null;
            unknownAmountCount: number;
            missingCostSaleCount: number;
            cancelCount: number;
            returnCount: number;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
            stale: boolean;
        };
        /** @description from 포함·to 미포함. 기본 KST 오늘 포함 최근 30일. 토스는 판매처 결제 시각, 직접/SNS는 결제 확인 표시 시각. */
        Period: {
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            from: string;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            to: string;
            /** @enum {string} */
            timezone: "Asia/Seoul";
            /** @enum {string} */
            basis: "payment_confirmed_at";
        };
        /** @description 원 단위 정수. null은 정보 없음이며 0원과 다르다. */
        Money: {
            /** @enum {string} */
            currency: "KRW";
            amount: number;
        };
        /** @description 차액은 음수 가능. 이익·마진이 아니다. */
        SignedMoney: {
            /** @enum {string} */
            currency: "KRW";
            amount: number;
        };
        FulfillmentSettings: {
            supplierId: string | null;
            /** @description 상품이 따로 정한 시각 가운데 켜져 있고 끝나지 않은 시각만 준다(R504). 공급처와 같게 설정했거나 따로 정한 시각을 모두 끈 경우에는 둘 다 빈 배열을 준다. 두 경우는 getDispatchCalendar의 mode와 slots로 구분한다. 이 배열은 요일을 나타내지 않는다. */
            scheduleTimes: string[];
            /** @enum {string} */
            timezone: "Asia/Seoul";
            inheritProductDefaults: boolean;
        };
        /** @description 공급처 일정과 쉬는 날 및 상품·옵션 상속을 적용한 다음 발주. 전체를 확인할 수 없으면 unknown이며 none으로 바꾸지 않는다. */
        NextDispatch: {
            /** @enum {string} */
            state: "scheduled" | "none" | "unknown";
            /**
             * @description state=none의 구체적 원인
             * @enum {string}
             */
            reason?: "no_enabled_time" | "none_within_year";
            /**
             * Format: date-time
             * @description scheduled일 때만 RFC3339 UTC Z. none은 예정 없음, unknown은 전체 집합 판정 불가다.
             */
            at: string | null;
            /** Format: date-time */
            asOf: string;
        } & (unknown & unknown);
        /** @description 미발송 오늘 이하 차수의 상품별 고유 상품주문 수. 여러 묶음에 들면 overdue, today, automatic 순으로 먼저 해당하는 한 묶음만 반환한다. 보관 상품도 포함한다. */
        HomePendingProduct: {
            /** @enum {string} */
            group: "overdue" | "today" | "automatic";
            pendingOrderCount: number;
            automaticOrderCount: number;
            archived: boolean;
        };
        /** @description 첫 페이지 asOf의 KST 날짜 기준 [29일 전00:00, 다음날00:00). 후속 cursor가 자정을 넘어도 같은 기간·asOf·정렬 키를 사용한다. 각 Product.workSortRevenue.period와 같으며 Product.revenue의 자유 표시 기간과 다를 수 있다. */
        ProductWorkSort: {
            /** @constant */
            sort: "work_priority";
            period: components["schemas"]["Period"];
        };
        /** @description ProductPage.connectionSummary와 ListingConnectionRowPage.connectionSummary가 같은 token/asOf에서 같은 전체 집합을 공유한다. count0은 그 DB 조회 집합에 줄이 없다는 뜻이며 판매처 전체 수집 완료를 증명하지 않는다. 집계 불가를0으로 대체하지 않고503으로 반환한다. 구 ProductPage에서 생략되면 미지원이다. */
        ListingConnectionSummary: {
            /** @description 동일 권한·활성·snapshot의 연결 필요 표시줄을 페이지 절단 전에 센 수. 저장행/주문 수나 페이지 길이가 아니다. 제품 q/from/to/salesChannel/groupBy/sort와 독립인 seller 전체 값이다. */
            totalCount: number;
            /** Format: date-time */
            asOf: string;
            /** @description 전체 집합·행 ID/순서·구성행·상태·영향 주문 수와 totalCount를 고정하는 불투명 읽기 token. listListingConnectionRows의 snapshot query로 재사용한다. R153에 따라 SCR-05 snapshot과 그 token·후속 cursor는 최초 DB asOf+900초에 만료되며 읽기·페이지·재생으로 연장하지 않는다. 비민감 만료 판별 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 확인할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 홈과 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 원문 키/PII를 평문·가역 사본으로 담지 않으며 쓰기 capability가 아니다. */
            snapshot: string;
        };
        /** @description application/problem+json. code가 기계 판독 계약이며 title/detail은 표시 문구다. 모르는 code는 일반 실패로 표시하고 쓰기를 재시도하지 않는다. */
        Problem: {
            /** Format: uri */
            type: string;
            title: string;
            status: number;
            /** @enum {string} */
            code: "BAD_REQUEST" | "IDEMPOTENCY_KEY_REQUIRED" | "INVALID_CURSOR" | "UNAUTHENTICATED" | "DEVICE_TOKEN_INVALID" | "OTP_INVALID" | "CALLBACK_AUTH_INVALID" | "OWNER_REQUIRED" | "SCOPE_FORBIDDEN" | "DEVICE_REVOKED" | "CSRF_INVALID" | "RECOVERY_EPOCH_MISMATCH" | "NOT_FOUND" | "TRADE_CONNECTION_REVOKED" | "TRADE_CONNECTION_REVOKED_AFTER_EFFECT" | "TRADE_INVITATION_SELF" | "TRADE_ALREADY_CONNECTED" | "IDEMPOTENCY_KEY_REUSED" | "INVALID_TRANSITION" | "ACTIVE_BATCH_CONFLICT" | "TRACKING_DUPLICATE" | "CLAIM_OPEN" | "ORDER_CANCELED" | "PREFLIGHT_FAILED" | "EXTERNAL_RESULT_UNKNOWN" | "RETRY_NOT_SAFE" | "CAUSE_NOT_RESOLVED" | "ROW_LOCKED" | "DEVICE_REPLACEMENT_REQUIRED" | "DEVICE_REPLACEMENT_PENDING" | "PAIRING_CODE_USED" | "LEASE_LOST" | "SEQUENCE_CONFLICT" | "TASK_ALREADY_CLAIMED" | "AI_PROPOSAL_CONFLICT" | "POLICY_UNRESOLVED" | "FILE_NOT_READY" | "EXCHANGE_DUPLICATE_SUSPECTED" | "BUSINESS_WINDOW_CLOSED" | "BUDGET_EXHAUSTED" | "LINK_EXPIRED" | "PAIRING_CODE_EXPIRED" | "CHALLENGE_EXPIRED" | "TASK_EXPIRED" | "FILE_EXPIRED" | "CURSOR_EXPIRED" | "NOT_AFTER_EXCEEDED" | "VERSION_CONFLICT" | "PAYLOAD_TOO_LARGE" | "FILE_TYPE_UNSUPPORTED" | "VALIDATION_FAILED" | "TRACKING_INVALID" | "PHOTO_REQUIRED" | "PHOTO_PIXEL_LIMIT_EXCEEDED" | "MAPPING_INCOMPLETE" | "PROCEDURE_SIGNATURE_INVALID" | "NORMALIZATION_INVALID" | "PII_NOT_REDACTED" | "AI_RESULT_INVALID" | "CAPABILITY_UNAVAILABLE" | "RUNTIME_SIGNATURE_INVALID" | "RUNNER_UPDATE_REQUIRED" | "PRECONDITION_REQUIRED" | "RATE_LIMITED" | "OTP_RATE_LIMITED" | "CLAIM_REFRESH_COOLDOWN" | "KAKAO_CALLBACK_INVALID" | "KAKAO_LOGIN_CANCELED" | "KAKAO_ID_TOKEN_INVALID" | "SIGNUP_SESSION_INVALID" | "CONSENT_VERSION_CONFLICT" | "SIGNUP_CONSENT_REQUIRED" | "BUSINESS_WINDOW_START_EQUALS_END" | "TEMPORARILY_UNAVAILABLE" | "CONTROL_LEDGER_UNAVAILABLE" | "SERVER_RECOVERY_IN_PROGRESS" | "CONSENT_SESSION_INVALID" | "CONSENT_REPLAY_ONLY" | "CONSENT_SUBMISSION_PENDING" | "RECONSENT_REQUIRED" | "ACCOUNT_CLOSURE_PENDING" | "KAKAO_LINK_UNCONFIRMED" | "ORDER_FORM_SELECTION_CHANGED" | "JOB_INPUT_REVISION_MISMATCH" | "RECONSENT_CONSENT_REQUIRED" | "BUSINESS_NAME_REQUIRED";
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            traceId: string;
            retryable: boolean;
            detail?: string;
            currentRevision?: components["schemas"]["Revision"];
            /** @description 거래 회신과 초대에서 현재 인가된 대상에 한해 공개 가능한 상태만 제공한다. */
            currentState?: string;
            /** @enum {string} */
            currentStateDomain?: "fulfillment" | "cancel" | "return" | "trade_link_invite";
            retryAfterSeconds?: number;
            errors?: components["schemas"]["FieldError"][];
            accountClosure?: components["schemas"]["AccountClosureStatus"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description path는 JSON Pointer 또는 엑셀 행/열 위치. 입력 원문·PII는 오류 message에 넣지 않는다. */
        FieldError: {
            path: string;
            code: string;
            message: string;
        };
        /** @description OIDC 신원 확인 후 확실히 귀속된 최초 유효 접수만 투영. waiting은 기한 전, purgePending은 기한 도래 후 실제 전체 파기 증거 대기. 날짜 경과는 재가입 허가가 아니다. 불명 callback에는 만들지 않는다. */
        AccountClosureStatus: {
            /** @enum {string} */
            state: "waiting" | "purgePending";
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z 표기. 서버가 정한 시각.
             */
            acceptedAt: string;
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z 표기. 서버가 정한 시각.
             */
            purgeDueAt: string;
        };
        /** @description 상품 목록은 listProducts로 독립 조회. 긴급/할 일은 상품명과 함께 홈 위에 모인다. 기본 정렬 긴급→열림→미룸·동순위 기한→id. urgentItems/openBatches는 최대100개의 표시용 부분 목록이며 전체 수가 아니다. 기존 exceptionGroups.count/urgentCount는 유지하고 새 counts.otherTodos만 긴급 중복을 제거한다. from/to는 revenue 표시 기간이며 counts의 오늘/전체 범위를 바꾸지 않는다. */
        Dashboard: {
            connections: components["schemas"]["Connection"][];
            preparation: components["schemas"]["Preparation"];
            /** @description 예외 ID로 세는 seller 전체 집계. 메뉴의 홈 수와 홈 요약 띠는 이 값이 아니라 getHomeSummary를 쓴다. 신규 공급자는 필수로 투영한다. 구 응답 생략은 미지원이며 배열 길이/0으로 대체하지 않는다. */
            counts?: components["schemas"]["DashboardCounts"];
            openBatches: components["schemas"]["Batch"][];
            exceptionGroups: {
                /** @enum {string} */
                category: "발주·상품" | "송장" | "연결·실행기" | "클레임";
                count: number;
                urgentCount: number;
                earliestDueAt: string | null;
            }[];
            urgentItems: components["schemas"]["Exception"][];
            claimInProgressCount: number;
            revenue: components["schemas"]["Revenue"];
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 인증 값·토큰·비밀 저장소 참조는 응답에 포함하지 않는다. 방식 전환 후에도 id와 원 식별자는 유지한다. */
        Connection: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description ConnectionScheduleSettings.revision과 같은 channel_connections.mutation_revision. 선택 수집/해당 연결 order.ack·실제 구성/권한·계정/자격 세대·상태 변경을 반영. 실제 시험/해제 변경 뒤 이전 판412, 순수 관측/heartbeat 제외. 상태 version·HTTP validator와 별개. */
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            provider: "toss_shopping";
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            externalAccountId: string;
            name: string;
            state: components["schemas"]["ConnectState"];
            capabilities: components["schemas"]["Capability"][];
            credentialConfigured: boolean;
            credentialExpiresAt: string | null;
            lastSuccessAt: string | null;
            nextCollectionAt: string | null;
            /**
             * @description 1단계 토스 서버 API 연결. 브라우저 점검/heartbeat로 만들지 않는다.
             * @constant
             */
            loginState: "해당없음";
            disconnectPending: boolean;
            failureCode: string | null;
            helpUrl: string | null;
        };
        /** @enum {string} */
        ConnectState: "미연결" | "확인중" | "연결됨" | "만료임박" | "재인증필요" | "연결실패" | "해제됨";
        Capability: {
            /** @enum {string} */
            kind: "order.collect" | "order.ack" | "shipment.write" | "shipment.update" | "claim.read" | "product.list" | "supplier.upload" | "supplier.tracking";
            /** @enum {string} */
            method: "api" | "file" | "browser" | "manual";
            /** @enum {string} */
            availability: "verified" | "conditional" | "unavailable";
            reason: string;
            pocRefs: string[];
        };
        /** @description N은 판매 중 상품(중지/삭제 제외, 직접/SNS 포함). M은 판매 중 옵션 모두 SKU·공급처·스케줄이 찬 상품. r7 SCR-05. */
        Preparation: {
            readyProductCount: number;
            activeProductCount: number;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 표시용 최대100개 배열과 독립인 전체 집계. 같은 응답 평가snapshot에서 비중복 할 일 집합을 만든다. exceptionGroups의 기존 count/urgentCount 의미는 보존하며 otherTodos를 그 합으로 추정하지 않는다. 날짜·범위별 수집 미확인을 0으로 숨기지 않고 connections의 상태·마지막 수집도 함께 반환한다. */
        DashboardCounts: {
            /** @description 먼저 확인할 일 전체 수. seller의 미해소·현재 행동 필요 긴급/immediate 예외 ID를 중복 없이 센다. affectedCount/주문 수/urgentItems.length가 아니다. 읽을 때 판정하는 보낼 발주(예외로 저장하지 않는 것)는 넣지 않아 getHomeSummary의 urgent와 다를 수 있다. 메뉴의 홈 수와 홈 요약 띠는 getHomeSummary의 urgent를 쓴다. */
            urgent: components["schemas"]["CountObservation"];
            todayDispatch: components["schemas"]["TodayDispatchCounts"];
            /** @description 종류별 할 일 전체 수. seller의 현재 행동 필요 예외 중 urgent 집합을 ID로 뺀 나머지. 해소/종결·단순 클레임 진행 상황은 제외한다. 제외 주문은 실제 미해소 할 일일 때만 해당 집합에 세고 주문마다 임의 할 일을 만들지 않는다. */
            otherTodos: components["schemas"]["CountObservation"];
        };
        /** @description CountObservation과 같은 확인/미확인 의미. known에서는 total=toSend+sent. 오늘 KST 차수 날짜의 포함 상품주문을 차수별 order_item_id 단위로 세고 SKU 전개 행 수/수량은 쓰지 않는다. 취소됨 차수, 다음 차수로 옮긴 주문, 확정 시 제외된 주문과 전달 전에 취소로 끝난 줄은 제외한다. 전달 뒤 끝난 줄은 보낸 내역으로 포함한다. 현재 유효한 전달 성공 사실이 있는 차수는 sent, 나머지 열린 차수는 toSend로 중복 없이 센다. 전송중/전달실패/판매자발송대기/방확인대기를 성공으로 추정하지 않고, 재전송 대기라도 이전 성공 사실이 유지되는 차수는 sent를 유지한다. 상태 이름만 보고 성공 사실을 잃지 않는다. 전날 snapshot을 오늘의 확인된 0으로 쓰지 않는다. */
        TodayDispatchCounts: {
            /**
             * Format: date
             * @description Dashboard.asOf의 Asia/Seoul 날짜. 표시 기간 from/to와 독립이다.
             */
            date: string;
            total: number | null;
            toSend: number | null;
            sent: number | null;
            /** @enum {string} */
            state: "known" | "uncollected";
            /** Format: date-time */
            asOf: string | null;
            stale: boolean;
        } & unknown;
        /** @description 내역은 상품별, 전달은 공급처별. 전체 링크 잠금과 7일은 마지막 상품주문 종료 시각 기준. 줄은 송장반영중부터 수정 불가. 자체 출고(channel=self)는 링크잠김으로 가지 않지만 DB가 locked_at·expires_at 값을 막지는 않으므로 이 스키마도 lockedAt·expiresAt을 거부하지 않는다. */
        Batch: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description purchase_orders의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            supplierId: string;
            supplierName: string;
            /**
             * Format: date-time
             * @description 미래 발주를 미리 보낸 때 원래 예정 시각.
             */
            originalScheduledAt?: string | null;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            scheduledAt: string;
            state: components["schemas"]["PoState"];
            /**
             * @description 1단계 경로는 trade_link(서비스 연결), manual(직접 파일 전달), self(자체 출고). 확인하지 못한 저장 값은 unknown이며 정상이나 자동으로 추정하지 않는다. 나머지는 기존 경로 호환 값이다.
             * @enum {string}
             */
            channel: "portal_notification" | "email_file" | "supplier_platform" | "kakao_link" | "kakao_excel" | "manual" | "trade_link" | "self" | "unknown";
            /** @description 제외되지 않은 남은 발주 줄을 주문 단위로 센다. 전달 전에 취소로 끝난 줄은 제외하고 전달 후 종료된 줄은 보낸 내역으로 포함한다. */
            includedCount: number;
            excludedCount: number;
            lines: components["schemas"]["BatchLine"][];
            confirmationDueAt: string | null;
            deliveredAt: string | null;
            confirmedAt: string | null;
            lockedAt: string | null;
            expiresAt: string | null;
            /**
             * @description file_delivery_required는 미가입 또는 현재 연결이 끊긴 차수의 직접 파일 전달 대기, delivery_failed는 현재 활성 연결의 실제 게시 실패다. post_failed 뒤 연결이 끊기면 file_delivery_required로 보이지만 원 reason_code와 전송 실패 집계는 바뀌지 않는다. 직접 전달과 실제 게시 실패를 같은 실패로 표시하지 않는다.
             * @enum {string}
             */
            deliveryPresentation?: "file_delivery_required" | "delivery_failed";
            /** @description 직접 전달 상태의 계산 결과. 받은 파일에 취소된 주문, 판매처에서 이미 발송된 주문, 멈춰야 할 재발송, 이미 보냈는지 확인할 주문이 있으면 파일을 이미 전했는지 한 번만 묻는다(TRN-CAN-31, TRN-ORD-61, TRN-RET-26, TRN-ORD-70). 이미 발송된 주문의 물음도 취소 물음과 같은 때에만 계산한다. 취소 물음은 전달실패·전달 이력 없음·현재 판에 든 주문의 취소 감지됨·발주대기에서만 계산한다. 과거 전달 뒤 ORD-18로 발주대기에 돌아간 주문은 물음 대상이 아니다. */
            manualHandoff?: {
                /**
                 * @description 미가입 공급처 및 연결이 끊긴 차수의 직접 전달 대기이며 실제 게시 실패와 구별하는 보낼 발주의 한 종류다.
                 * @constant
                 */
                kind: "file_delivery_required";
                /**
                 * Format: date-time
                 * @description 해당 발주의 예정 시각.
                 */
                dueAt: string;
                /**
                 * Format: date-time
                 * @description 발주 시각 30분 전과 판매처 발송 기한 당일 15시 중 이른 때. 취소 물음이 있으면 클레임 기한 4시간 전도 비교한다.
                 */
                urgentAt: string;
                currentFileId: components["schemas"]["BasicOrderFileId"] | null;
                cancelledOrderCount: number;
                /** @description 받은 현재 파일 안에서 판매처가 이미 발송한 주문 수(TRN-ORD-61, T277-241). 아직 발주하기 전이므로 반품이나 교환만 들어온 주문도 센다. 취소가 열린 주문은 이미 발송됐어도 cancelledOrderCount에만 센다. 두 수에 함께 드는 주문은 없다. 0은 확인된 0건이다. 필드가 없으면 옛 서버이거나 아직 세지 않는 것이다. 1 이상이면 requiresDecision=true다. */
                marketplaceShippedOrderCount?: number;
                /** @description 멈춰야 할 교환 재발송 건수(TRN-RET-26, R497). 내려받은 현재 확정 발주 파일의 전달 표시 전, 우리가 만든 재발송의 교환이 거부, 반품 전환, 철회로 끝났거나 판매처에서 “교환 완료”인데 검증된 재발송 송장이 없는 경우를 센다. 취소됨 또는 이미 발송됨에 해당하면 그쪽에만 센다. 0은 확인된 0건이고 필드가 없으면 옛 서버이거나 아직 세지 않는 것이다. 1 이상이면 requiresDecision=true다. */
                heldReplacementOrderCount?: number;
                /** @description 받은 현재 파일 안에서 이미 보냈는지 확인할 주문 수(TRN-ORD-70, T277-276). 판매처에 송장만 있거나, 판매처가 만든 교환 재발송에 반품·교환이 있는 주문이다. 같은 송장과 같은 반품·교환에 이미 답한 주문은 세지 않는다. 취소가 열렸거나 이미 발송된 주문은 그쪽에만 센다. 0은 확인된 0건이고 필드가 없으면 옛 서버이거나 아직 세지 않는 것이다. 1 이상이면 requiresDecision=true이고 그 주문의 "발송 확인"은 아직 없다. */
                shipCheckOrderCount?: number;
                /** @description "아직 안 전했어요"로 뺀 주문의 종류별 수(TRN-PO-33, T277-276). 1 이상인 수가 하나면 그 종류의 말을, 둘 이상이면 합계의 말을 보인다. 새 파일을 받기 전까지만 준다. 남는 주문이 없어 발주서를 취소했으면(TRN-PO-34) 주지 않는다. 필드가 없으면 옛 서버이거나 뺀 주문이 없는 것이고, 화면은 물음의 수를 뺀 수로 바꿔 적지 않는다. */
                removedByAnswer?: {
                    canceled: number;
                    marketplaceShipped: number;
                    heldReplacement: number;
                    shipCheck: number;
                } | {
                    canceled?: unknown;
                } | {
                    marketplaceShipped?: unknown;
                } | {
                    heldReplacement?: unknown;
                } | {
                    shipCheck?: unknown;
                };
                /** @description 취소된 주문, 이미 발송된 주문, 멈춰야 할 재발송, 이미 보냈는지 확인할 주문이 하나라도 있으면 true다. 여럿이 함께 있어도 물음은 하나이고 답도 resolveBatchHandoffCancellation 한 번이다. */
                requiresDecision: boolean;
                canMarkDelivered: boolean;
            } & (unknown & unknown & unknown & unknown & unknown);
            /** @description 사용 가능하고 현재 batch revision에 맞는 미리보기만 ID 반환, 없거나 stale이면null. 참조 생성은 batch 판 증가 없음. */
            previewFileId: string | null;
            deliveryEvidence: ("channel_receipt" | "external_requery" | "kakao_callback" | "seller_mark") | null;
            /** @description 반환한 미리보기 파일 생성 batch 판. 현재 사용 가능한 파일 없거나 stale이면null. previewFileId와 같이null 또는 같이현재판, 참조 생성으로 판을 올리지 않는다. */
            previewBatchRevision: components["schemas"]["Revision"] | null;
            /** @description previewFileId 파일의 실제 생성 선택. 미선택/stale일 때 null. 파일을 만든 뒤 공급처 현재판이 바뀌어도 그 파일의 선택판은 그대로다. */
            previewTemplateSelection?: components["schemas"]["BatchTemplateSelection"] | null;
            /** @description purchase_orders.template_snapshot_id 투영. freeze 전null, 새 freeze 후 실제 선택 snapshot. 증명 불가 과거 freeze는 legacy_unknown. 현재 공급처 판을 투영하지 않는다. */
            frozenTemplateSelection?: components["schemas"]["BatchTemplateSelection"] | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @enum {string} */
        PoState: "차수열림" | "전송전확인" | "검토대기" | "전송중" | "사람확인대기" | "전달실패" | "전달됨" | "무응답" | "확인완료" | "취소됨" | "판매자발송대기" | "방확인대기" | "링크잠김" | "링크만료";
        /**
         * @description 포함/제외와 무관한 안정 줄 키는 상위 batchId+orderItemId. revision은 상위 Batch/PortalBatch와 같은 purchase_orders root 판. 한 줄 실질 변경도 전체 batch CAS를 무효화한다.
         * @example {
         *       "orderItemId": "order-example",
         *       "productId": "product-example",
         *       "salesOptionId": "option-example",
         *       "productName": "예시 상품",
         *       "optionName": "예시 옵션",
         *       "quantity": 1,
         *       "included": true,
         *       "exclusionReason": null,
         *       "revision": 7,
         *       "templateMissingColumns": []
         *     }
         * @example {
         *       "orderItemId": "missing-example",
         *       "productId": "product-example",
         *       "salesOptionId": "option-example",
         *       "productName": "예시 상품",
         *       "optionName": "예시 옵션",
         *       "quantity": 1,
         *       "included": false,
         *       "exclusionReason": "TEMPLATE_REQUIRED_EMPTY",
         *       "revision": 7,
         *       "templateMissingColumns": [
         *         {
         *           "templateVersionId": "version-example",
         *           "templateRevision": 1,
         *           "position": 1,
         *           "header": "낱개 수량",
         *           "binding": "unit_quantity",
         *           "code": "TEMPLATE_REQUIRED_VALUE_MISSING"
         *         }
         *       ]
         *     }
         * @example {
         *       "orderItemId": "unmapped-example",
         *       "productId": "product-example",
         *       "salesOptionId": "option-example",
         *       "productName": "예시 상품",
         *       "optionName": "예시 옵션",
         *       "quantity": 1,
         *       "included": false,
         *       "exclusionReason": "MAPPING_INCOMPLETE",
         *       "revision": 7,
         *       "templateMissingColumns": []
         *     }
         */
        BatchLine: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            orderItemId: string;
            productId: string | null;
            salesOptionId: string | null;
            productName: string;
            optionName: string;
            /** @description 저장한 수 그대로다. 판매처 주문 수량인지 내 판매 옵션 수량인지 이 칸만으로는 모른다(T277-322). 화면은 optionQuantity를 쓰고, 그 칸이 없을 때만 이 값을 보인다. */
            quantity: number;
            /** @description 이 발주 줄의 내 판매 옵션 수량(R466, T277-322). 확정 전·확정 당시 제외·확정 이전 종료는 주문의 mapping_rule_id를, 확정에 포함된 줄은 줄의 mapping_multiplier를 읽는다(x-quantity-unit-contract.reading.lineCases). excludedBeforeFirstSend가 true이면 확정 당시 예정 수량이며 해당 차수의 이력 표시에만 쓴다(R492). 발송·발주 합계·송금·재고에 넣지 않는다. null은 수량을 확인할 수 없다는 뜻이며 화면은 "수량 확인 못 함"을 보인다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다. */
            optionQuantity?: number | null;
            /**
             * @description 양식 고정본 없이 확정할 때 포함됐다가 첫 전송 전에 제외되어 실제 전달되지 않은 줄을 기존 발주 이력에 표시할 때만 준다(R492). included는 false이며 optionQuantity는 확정 당시 예정 수량 또는 null이다. 필드가 없으면 이 표시를 적용하지 않는다.
             * @constant
             */
            excludedBeforeFirstSend?: true;
            included: boolean;
            /** @description 공개 제외 사유의 닫힌 enum. DB reason 원문·화면 문구와 구별한다. 양식 필수 누락은 TEMPLATE_REQUIRED_EMPTY와 templateMissingColumns로 투영하며 표시 문장은 목록의 header/binding에서 조립한다. SHIP_CHECK_REQUIRED는 이미 보냈는지 확인해야 하는 주문, RECIPIENT_UNAVAILABLE은 받는 사람 정보를 가져오지 못했거나 가져오는 중인 주문이다(T277-276). 홈의 빠진 까닭 ship_check, recipient_unavailable과 같은 사실이다. QUANTITY_UNKNOWN은 상품은 연결됐는데 연결한 수량을 확인하지 못한 주문이고 홈의 quantity_unknown과 같은 사실이다(R478). 새 값/알 수 없는 사유를 안전하게 처리하는 소비자 전환 검증 전 새 값 실제 발행 금지. */
            exclusionReason: ("CLAIM_OPEN" | "ORDER_CANCELED" | "MAPPING_INCOMPLETE" | "PREFLIGHT_FAILED" | "EXCHANGE_DUPLICATE_SUSPECTED" | "TEMPLATE_REQUIRED_EMPTY" | "SHIP_CHECK_REQUIRED" | "RECIPIENT_UNAVAILABLE" | "QUANTITY_UNKNOWN" | "RECHECK_FAILED" | "MARKETPLACE_SHIPPED" | "SUPPLY_CONNECTION_REMOVED" | "SUPPLY_PRODUCT_CHANGED" | "SUPPLY_OUT_OF_STOCK") | null;
            /** @description purchase_orders의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            /** @description TEMPLATE_REQUIRED_EMPTY에서 필수·최소1개인 빠진 칸 목록. 포함 행/다른 제외 사유는 없거나[]다. 기존 enum을 자유 문자열로 바꾸지 않는다. 화면은 header/binding으로 문구를 조립하며 원문 수취인 값은 없다. */
            templateMissingColumns?: components["schemas"]["TemplateMissingColumn"][];
        } & (unknown & unknown & unknown);
        /** @description TEMPLATE_REQUIRED_EMPTY의 기계 판독 가능한 불변 양식판/필수 칸 근거. header로 표시 문장을 만들며 binding=unit_quantity 누락은 구성2개 이상일 때만 묶음 문구를 덧붙인다. 구성0개는 MAPPING_INCOMPLETE라 이 목록에 넣지 않는다. 생성 snapshot 없이 먼저 제외 가능, 값/수취인 사본 없음. */
        TemplateMissingColumn: {
            /** @description 같은 seller 범위의 불투명 ID. 파일 자산·양식판·snapshot ID를 서로 대체하지 않는다. */
            templateVersionId: string;
            templateRevision: components["schemas"]["Revision"];
            position: number;
            header: string;
            /** @enum {string} */
            binding: "recipient_name" | "recipient_phone" | "recipient_postal_code" | "recipient_address" | "supplier_item_name" | "order_quantity" | "unit_quantity" | "order_item_number" | "purchase_order_date" | "constant";
            /** @constant */
            code: "TEMPLATE_REQUIRED_VALUE_MISSING";
        };
        /** @description 현재 판매자·차수·다운로드 감사 기록에 결박된 실제 제공 불변 파일 판 batch_handoff_files.id의 불투명 ID이며 file_assets.id가 아니다. */
        BasicOrderFileId: string;
        /** @description 파일 생성 시 실제 선택 근거의 외부 투영. source는 새 업무 상태/DB enum 추가가 아닌 판 출처 구분이다. unselected는 이 객체를 담는 필드의 null. default는 양식 없이 만든 기본 열 내려받기, legacy_unknown은 과거 판 증거 없음. 알려지지 않은 과거 판/날짜를 현재값으로 채우지 않는다. */
        BatchTemplateSelection: {
            snapshotId: string | null;
            /** @enum {string} */
            source: "supplier_template" | "default" | "legacy_unknown";
            templateVersionId: string | null;
            templateRevision: components["schemas"]["Revision"] | null;
            ruleFormatVersion: 1 | null;
            generationBatchRevision: components["schemas"]["Revision"] | null;
            batchDate: string | null;
            generatedAt: string | null;
        } & (unknown & unknown & unknown);
        /** @description 취소/반품에서 생긴 무응답·카톡 미전달·취소 주문 출고는 클레임 칸. 취소 주문 출고는 immediate=true, dueAt=null. 같은 원인은 하나로 묶는다. collection_delayed(수집 지연)는 같은 연결/읽기 종류의 read_deadline_passed 종결이 연속2건일 때 하나. 같은 scope의 다음 읽기 성공만 자동 해소, 다른 연결/종류/중복 Job은 횟수/해소에 영향 없음. causeId는 같은 connectionId이며 상품을 임의 생성하지 않음. API 표현이며 DB 예외 registry/유일성·F-2 시험 선행. R48 collection_delayed는 causeId=collectionScope.connectionId·권한 범위 연결명/읽기 종류로 표시, productId/salesOptionId/productName=null·optionName=""·affectedCount=1. 다른 kind의 상품명 제약은 유지. PR24 TRN-EXC-12: 담당중도 원인 실제 재검증 후 자동해소됨, 해소 시각/이유 제공·판매 알림 생성/발송0·조치 화면 유지. 이미 해소한 조치는 새 효과 없음. 수동/자동 경합은 같은 exception 잠금/CAS·receipt 재생/현재 상태 투영으로 처리, DB/F-2/UI 실제 검증은 후속. */
        Exception: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            category: "발주·상품" | "송장" | "연결·실행기" | "클레임";
            /** @description file_delivery_required는 미가입 또는 연결이 끊긴 차수의 직접 전달 대기이며 delivery_failed는 현재 활성 연결의 게시 실패다. post_failed 뒤 연결이 끊기면 file_delivery_required로 표시하되 원 reason_code와 오류 집계는 유지한다. 전자는 보낼 발주의 한 종류로 차수당 한 번만 센다. self_ship_tracking_required는 자체 출고 상품주문 하나의 “직접 출고 · 송장 입력 필요”이며 causeId는 그 상품주문이다. dueAt과 urgentAt은 함께 있거나 함께 없고 urgentAt은 dueAt보다 늦지 않다. 앞뒤 비교는 스키마로 쓸 수 없어 만드는 서버가 지킨다(x-self-ship-task-contract). shipment_resume_notice(다시 보내 달라고 알리기)와 send_back_to_customer(회수한 물건을 고객에게 돌려보내기)는 끝난 클레임 하나가 원인이고(causeId) 대상은 그 상품주문 하나다. 앞의 것은 dueAt과 urgentAt이 함께 있거나 함께 없고, 뒤의 것은 둘 다 없어 긴급이 되지 않는다(x-claim-followup-contract). ship_check(발송 확인)는 상품주문 하나가 원인이고(causeId) 상품이 연결되지 않은 주문에도 생긴다. dueAt과 urgentAt은 함께 있거나 함께 없다(x-ship-check-contract). */
            kind: string;
            state: components["schemas"]["ExcState"];
            productId: string | null;
            salesOptionId: string | null;
            /** @description collection_delayed만null, 다른 kind의 기존 비어 있지 않은 상품명 제약은 유지한다. */
            productName: string | null;
            optionName: string;
            causeType: string;
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            causeId: string;
            affectedCount: number;
            dueAt: string | null;
            urgentAt: string | null;
            immediate: boolean;
            deferredUntil: string | null;
            reason: string;
            actions: string[];
            collectionScope: components["schemas"]["CollectionDelayScope"] | null;
            /** @description 현재 해소 전이의 state_event 서버 시각. 자동해소됨이면 비NULL, 열린 상태에서는null. 단순 조회 시각/updated_at으로 만들지 않는다. */
            resolvedAt: string | null;
            /** @description resolvedAt와 같은 실제 원인 해소 재검증 사건의 registry 표시 이유. 자동해소됨이면 비NULL, 열린 상태null. 자유 PII/추정 사유 없음. */
            resolutionReason: string | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @enum {string} */
        ExcState: "열림" | "긴급" | "담당중" | "미룸" | "해결됨" | "자동해소됨";
        /** @description 수집 지연 예외를 세는 같은 연결·같은 서버 읽기 종류. 다른 연결/종류·같은 Job 중복 tick/receipt 재생은 횟수에 넣지 않는다. 저장/유일성은 DB catalog/F-2 후속. */
        CollectionDelayScope: {
            connectionId: string;
            /** @enum {string} */
            readKind: "order.collect" | "claim.read" | "product.list";
        };
        /** @description 권한 필터 뒤 목록. 빈 items와 hasMore=false가 정상 빈 결과다. cursor는 동일 필터/정렬/스냅샷에만 유효하다. */
        OrderPage: {
            items: components["schemas"]["OrderItem"][];
            nextCursor: string | null;
            hasMore: boolean;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 판매처 원 상태·이행·클레임은 별도 축. 교환 원 연결 ID가 없으면 추측 병합하지 않고 중복 의심으로 자동 발주를 멈춘다. */
        OrderItem: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description order_items의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            productId: string | null;
            salesOptionId: string | null;
            listingId: string | null;
            productName: string;
            optionName: string;
            connectionId: string | null;
            salesChannel: string;
            /** @description 공급처와 발주 묶음에 표시할 현재 발주 줄의 자체 발주 번호. 직접 출고·발주 줄 없음·번호 없음·옛 서버면 필드가 없고 화면은 발주 번호 줄을 숨긴다. */
            purchaseOrderLineNumber?: components["schemas"]["PurchaseOrderLineNumber"];
            /** @description listOrders.q가 일치한 공급처에 전달된 현재 또는 이전 발주 줄의 표시 번호. 자체 발주 번호로 일치한 결과에서만 준다. 현재 발주 줄과 달라도 이 값을 검색 결과에 보인다. */
            matchedPurchaseOrderLineNumber?: components["schemas"]["PurchaseOrderLineNumber"];
            externalOrderId: string | null;
            externalOrderProductId: string | null;
            rawState: string;
            stateRecognized: boolean;
            fulfillmentState: components["schemas"]["OrderState"];
            claimIds: string[];
            /** @description 저장한 수 그대로다. 판매처 주문 수량인지 내 판매 옵션 수량인지 이 칸만으로는 모른다(T277-322). 화면은 optionQuantity와 listingQuantity를 쓰고, 두 칸이 모두 없을 때만 이 값을 보인다. */
            quantity: number;
            /** @description 내 판매 옵션 수량(R466, T277-322). 연결되지 않은 주문이면 판매처 주문 수량과 같다. null은 읽어야 할 배수를 읽지 못한 것이며 1을 곱한 수로 채우지 않는다. 발주서에 들었지만 확정 전인 주문은 모름이 아니다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다. 읽는 차례와 어느 줄을 볼지는 x-quantity-unit-contract.reading이다. */
            optionQuantity?: number | null;
            /** @description 판매처 주문 수량(T277-322). null은 직접 입력처럼 내 판매 옵션으로 적은 주문이라 판매처 주문 수량이 없는 것이고 모름이 아니다. optionQuantity와 다르면 화면은 "{optionQuantity}개(판매처 주문 {listingQuantity}개)"를, 같거나 null이면 "{optionQuantity}개"를 보인다. optionQuantity가 null이면 "수량 확인 못 함(판매처 주문 {listingQuantity}개)"다(R478). 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다. */
            listingQuantity?: number | null;
            paidAt: string | null;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            orderedAt: string;
            shipmentDueAt: string | null;
            recipient: components["schemas"]["RecipientView"];
            deliveryMemo: string | null;
            supplierId: string | null;
            batchId: string | null;
            tracking: components["schemas"]["Tracking"] | null;
            automationBlockReasons: string[];
            isExchangeReplacement: boolean;
            replacementOfOrderItemId: string | null;
            exchangeClaimId: string | null;
            lastCheckedAt: string | null;
            externalUrl: string | null;
            /** @description 판매처에서 이미 발송된 것을 확인해 끝낸 주문의 사실(TRN-ORD-49~59, T277-241). null은 그렇게 끝난 주문이 아닌 것이고 모름이 아니다. 우리가 올린 송장으로 끝난 주문(TRN-ORD-24·27)도 null이다. 이때 판매처에 들어 있는 송장이 우리가 올린 것과 다르면 tracking.source는 marketplace다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이며 화면은 이 주문에 관한 말과 버튼을 보이지 않는다. */
            closedByMarketplace?: components["schemas"]["MarketplaceClosure"] | null;
            /** @description 이미 보냈는지 판매자에게 묻고 있거나 받는 사람 정보를 가져오는 주문(T277-276). 홈의 "발송 확인"이 열린 동안만 준다. null은 물을 것이 없는 것이고 모름이 아니다. 받은 파일의 물음(TRN-ORD-70)으로 묻는 동안과 보내는 중에는 null이다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이며 화면은 물음과 버튼을 보이지 않는다. */
            shipCheck?: components["schemas"]["ShipCheckStatus"] | null;
            /** @description 판매자가 "이미 보냈어요"라고 답해 끝난 주문(TRN-ORD-66·67, T277-276). null은 그렇게 끝난 주문이 아닌 것이고 모름이 아니다. 판매처에서 발송을 확인해 끝난 주문(closedByMarketplace)과 함께 오지 않는다. 누를 때 판매처에서 사라진 송장은 지금 송장으로 주지 않고 이력에만 남겨 tracking이 null이다. tracking이 null이면 화면은 "송장번호는 판매처에서 확인해 주세요"를 보이고, 발송한 때의 줄은 숨긴다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다. */
            closedByShipCheck?: components["schemas"]["ShipCheckClosure"] | null;
            /** @description 공급처에 전했다고 표시하기 전에 클레임이 없어진 주문에 보일 한 줄의 까닭(T277-168, T277-285). 할 일이 아니며 "먼저 확인할 일"과 "남은 할 일"에 세지 않는다. stop_unsent_*는 마지막 취소가 그렇게 끝났고 공급처가 멈춘 상태가 아니며 이행이 발주전송됨인 동안만 준다. 새 취소가 오거나 공급처의 답이나 송장이 와서 이행이 바뀌면 null이다. collection_unsent_withdrawn은 마지막 반품·교환이 TRN-RET-23으로 끝난 동안 주고 새 반품이나 교환이 오면 null이다. null은 보일 줄이 없는 것이고 모름이 아니다. 필드가 없으면 옛 서버이거나 이력을 확인하지 못한 것이며 줄을 보이지 않는다. */
            claimEndNotice?: components["schemas"]["ClaimEndNotice"] | null;
            /** @description 반품이나 교환이 다시 들어온 주문에 앞 물건이 아직 있을 수 있는지(T277-285, R421). 새 클레임이 열려 있고 그 클레임에 도착이나 검수 기록이 없는 동안만 준다. null은 보일 줄이 없는 것이고 모름이 아니다. 필드가 없으면 옛 서버이거나 이력이나 공급처를 확인하지 못한 것이며 줄을 보이지 않는다. */
            priorReturn?: components["schemas"]["PriorReturn"] | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /**
         * @description DEC-051·R512. 발주 줄을 만들 때 무작위 여덟 글자를 부여하며 판매자 안에서 유일하다. 첫 글자는 허용 영문이고 나머지는 허용 영문과 2~9다. 서버 공통 포매터가 가운데 하이픈(-)을 한 번 넣어 파일·문구·송장 엑셀의 출력과 주문 화면에 같은 값을 준다.
         * @example K7M9-4X2P
         */
        PurchaseOrderLineNumber: string;
        /** @enum {string} */
        OrderState: "신규" | "매칭필요" | "발주대기" | "발주보류" | "발주전송됨" | "공급사확인" | "공급사불가" | "출고중지요청" | "출고중지됨" | "송장수령" | "송장오류" | "송장반영중" | "반영확인필요" | "발송처리완료" | "이행중단" | "수취인가림";
        /** @description masked=true면 모든 수취인 원 필드는 null. 마스킹 문자열로 원문 일부를 새지 않는다. 안심번호 우선. masked=false이고 notCollected=true가 아닌데 나머지 칸이 모두 null이면 받는 사람 정보를 모르는 것이다. notCollected 필드가 있는지로 판단하지 않는다. recipient=null로 온 멈춘 주문과, 이미 발송됐지만 취소가 열려 있어 끝내지 못한 주문이 이 모양이다. 모르는 동안에는 발주하지 않는다(T277-241). */
        RecipientView: {
            masked: boolean;
            name: string | null;
            phone: string | null;
            phoneKind: ("안심번호" | "일반번호") | null;
            postalCode: string | null;
            address1: string | null;
            address2: string | null;
            maskAt: string | null;
            /** @description true면 처음 읽을 때 판매처에서 이미 발송된 주문이라 받는 사람 정보를 가져오지 않은 것이다(TRN-ORD-49, BR-009). 화면은 "이미 발송된 주문이라 받는 사람 정보를 가져오지 않았어요"를 보인다. 가린 것이 아니므로 masked=false이고 가릴 기한이 없어 maskAt=null이다. 30일이 지나 주문이 수취인가림이 되어도 이 값은 그대로다. 처음 읽을 때 끝난 주문에 쓰므로 OrderItem에서는 closedByMarketplace.phase=before_order와 함께 오고, 받는 사람 정보를 받은 적이 없는 채 판매자가 "이미 보냈어요"라고 답해 끝난 주문(closedByShipCheck, T277-276)에도 쓴다. 뒤의 것은 화면의 말이 "이미 보낸 주문이라 받는 사람 정보를 가져오지 않았어요"다. 공급처 포털과 직접 입력에는 오지 않는다. 멈춘 주문이나 취소가 열려 있어 끝내지 못한 주문에는 쓰지 않고 빼며, 그때는 받는 사람 정보를 모르는 모양이다. 필드가 없으면 옛 서버이거나 받는 사람 정보를 가져온 주문이고 false와 같다. null은 쓰지 않는다. */
            notCollected?: boolean;
        } & unknown;
        /** @description source=marketplace면 판매처에 이미 들어가 있는 값이라 겹치거나 형식이 달라도 멈추지 않는다(BR-010). 우리가 올린 송장으로 끝난 주문도 판매처에 다른 송장이 들어 있으면 판매처의 것이 지금 송장이고 우리 것은 이력이다(TRN-ORD-24·27). 검사 결과는 늘 미검증이고 오류는 없으며, receivedAt은 우리가 읽은 시각, confirmedAt은 판매처에서 발송을 확인한 시각이다. 판매자가 "이미 보냈어요"라고 답해 끝난 주문은 발송을 확인한 것이 아니므로 confirmedAt이 null이다(T277-276). 택배사와 송장번호를 둘 다 읽었을 때만 만들고 하나라도 모르면 만들지 않는다. 그 밖의 송장은 공백/하이픈 정규화 뒤 같은 송장번호가 다른 상품주문에 있으면 차단. 택배사가 달라도 중복 검사를 건너뛰지 않는다(DEC-016). */
        Tracking: {
            carrierCode: string;
            trackingNumber: string;
            /** @enum {string} */
            validationState: "미검증" | "통과" | "오류";
            validationErrors: components["schemas"]["FieldError"][];
            /**
             * @description 송장이 어디서 왔는지. marketplace는 판매처에 이미 들어가 있던 송장을 읽은 것이며 넣은 사람을 모른다(T277-241). platform은 공급사 플랫폼이고 판매처가 아니다.
             * @enum {string}
             */
            source: "portal" | "seller" | "file" | "platform" | "marketplace";
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            receivedAt: string;
            confirmedAt: string | null;
        } & unknown;
        /** @description 판매처에서 이미 발송되어 끝난 주문(T277-241). 판매처의 송장을 읽었는지는 OrderItem.tracking.source=marketplace로 안다. 읽지 못했으면 phase가 무엇이든(발주하기 전에 끝난 주문도) 화면은 "송장번호는 판매처에서 확인해 주세요"를 보인다. 그때 먼저 받은 송장이 있으면 tracking은 그 송장이고 source도 넣은 쪽 그대로다. 받는 사람 정보와 송장번호는 담지 않는다. 우리가 만든 교환 재발송 건에는 없다. */
        MarketplaceClosure: {
            /**
             * @description 언제 끝났는지. before_order는 발주하기 전(TRN-ORD-49~52), sold_out은 공급처가 품절로 답한 뒤(TRN-ORD-55), after_order는 발주한 뒤(TRN-ORD-53·54·56~59)다. 주문 상세의 말이 이 값으로 갈린다.
             * @enum {string}
             */
            phase: "before_order" | "sold_out" | "after_order";
            /**
             * Format: date-time
             * @description 우리가 판매처에서 발송을 확인한 시각. 화면의 "발송처리 완료(판매처 확인 시각)"이다. 송장을 읽지 못한 주문에도 있다.
             */
            confirmedAt: string;
            /**
             * Format: date-time
             * @description 판매처가 준 발송 시각(NormalizedOrder.dispatchedAt). null은 판매처가 주지 않아 모르는 것이며 confirmedAt으로 채우지 않는다. 모를 때의 재고는 전이마다 다르다(x-marketplace-dispatched-contract.stock). 처음 읽은 주문(TRN-ORD-49)은 빼지 않고, TRN-ORD-50~52는 마지막으로 발송 전이라고 확인한 시각이 수량을 센 시각보다 뒤일 때만 한 번 빼고, 발주한 뒤 끝난 주문은 몰라도 보통처럼 한 번 뺀다(BR-020). 발주하기 전에 반품이나 교환이 들어와 발송됨으로 본 주문(TRN-ORD-49~52)도 발송 시각이 없으면 null이다. 발주한 뒤에는 반품이나 교환만으로 끝내지 않는다.
             */
            dispatchedAt: string | null;
            /** @description "공급처가 보낸 것이 아니에요"를 누를 수 있는 주문인지와 눌렀는지. 발주한 뒤 공급처의 송장 없이 끝난 주문(TRN-ORD-53·54·56)에만 있다. null은 누를 수 없는 주문이고 모름이 아니다. 발주 전, 품절, 출고 중지 뒤(TRN-ORD-57), 공급처가 송장을 넣은 주문(TRN-ORD-58·59), 직접 출고가 여기에 든다. 그래서 객체가 있으면 OrderItem.tracking은 null이거나 source=marketplace다. */
            supplierDidNotShip: components["schemas"]["SupplierDidNotShip"] | null;
        } & unknown;
        /** @description 이 객체가 있으면 누를 수 있거나 이미 누른 주문이다. 누를 수 없는 주문은 객체 대신 null을 준다. 누를 수 있는 것은 판매자 대표뿐이라 누른 사람은 싣지 않고 단계 기록(Activity)에 남긴다. */
        SupplierDidNotShip: {
            /** @description 누르기 전 확인 창에 보일 금액과 송금을 마쳤는지(T277-276). markedAt이 null일 때만 준다. markSupplierDidNotShip의 본문에 받은 값 그대로 넣는다. 필드가 없으면 옛 서버이거나 이미 누른 것이고, markedAt=null인데 없으면 금액을 확인받을 수 없으므로 화면은 버튼을 보이지 않는다. 그래서 markSupplierDidNotShip을 켜는 서버와 함께 주고 먼저 주지 않는다. */
            deduction?: components["schemas"]["SupplierDidNotShipDeduction"];
            /**
             * Format: date-time
             * @description "공급처가 보낸 것이 아니에요"를 누른 시각. null은 아직 누르지 않은 것이라 버튼을 보인다. 값이 있으면 버튼을 없애고 "송금할 금액에서 뺐어요"를 보인다. 가리기 전(TRN-ORD-60)과 가린 뒤(TRN-ORD-62)를 합쳐 한 번이다.
             */
            markedAt: string | null;
        } & unknown;
        /** @description "공급처가 보낸 것이 아니에요"를 누르기 전에 보인 금액과 송금을 마쳤는지(T277-276). 읽을 때와 누를 때 같은 모양을 쓴다. 완료 줄은 금액이 확정돼 있으므로 payoutCompleted=true와 null은 함께 오지 않는다. 판매자만 보며 공급처에 주지 않는다. */
        SupplierDidNotShipDeduction: {
            /** @description 누른 뒤 이 주문 때문에 그 공급처에 줄 돈이 0원이 되게 하는 금액이고, 확인 창에 보이는 금액이다. 그 줄의 금액에서 이 주문에 이미 생긴 조정을 모두 뺀 것이다. 송금을 완료했다가 취소한 줄도 남아 있는 조정을 넣어 센다. 10,000원을 완료하고 반품으로 4,000원을 조정한 뒤 완료를 취소했으면 6,000원이고 PayoutLine.amountKrw(10,000원)와 다르다. 0은 확인된 0원이고 null은 모르는 것이다. 화면은 둘을 다르게 말한다. */
            amountKrw: number | null;
            /** @description 그 줄의 송금을 마쳤는지. true면 다음에 송금할 금액에서 뺀다. */
            payoutCompleted: boolean;
        } & unknown;
        /** @description 주문 상세의 "발송 확인"(T277-276). 새 이행 상태가 아니라 지금 상태에 붙는 까닭이다. 판매처 상태, 확인한 시각, 발송 기한, 판은 OrderItem의 rawState, lastCheckedAt, shipmentDueAt, revision을 쓴다. */
        ShipCheckStatus: {
            /**
             * @description asking은 이미 보냈는지 물음, fetching_recipient는 받는 사람 정보를 가져오는 중, recipient_unavailable은 가져오지 못해 "다시 가져오기"를 보임이다. 뒤의 둘에서는 이미 보냈는지 다시 묻지 않는다.
             * @enum {string}
             */
            stage: "asking" | "fetching_recipient" | "recipient_unavailable";
            /**
             * @description 묻는 까닭. tracking_only는 반품·교환 없이 판매처에 송장만 있음, exchange_replacement_claim은 판매처가 만든 교환 재발송 주문에 반품이나 교환이 있음, shipped_answer_unsaved는 "이미 보냈어요"를 접수했지만 저장하지 못했고 물을 때 보인 까닭이 지금은 판매처에서 사라짐이다(R452). 저장하지 못했어도 그 까닭이 아직 있으면 앞의 둘이다. shipped_answer_unsaved는 asking에서만 온다. asking이면 늘 값이 있다. 뒤의 두 단계에서는 화면이 쓰지 않으며, 그 까닭이 이미 사라졌으면 null이다.
             * @enum {string|null}
             */
            reason: "tracking_only" | "exchange_replacement_claim" | "shipped_answer_unsaved" | null;
            /** @description 판매처에 들어 있는 송장. null은 판매처에 송장이 없는 것이고 모름이 아니다. 화면은 줄을 숨긴다. "이미 보냈어요"를 저장하지 못해 남은 할 일인데 그 뒤 송장이 사라졌으면 물을 때 보인 송장이고 trackingGone이 true다(x-ship-check-contract.answers.unsavedShipped). */
            tracking: components["schemas"]["ObservedTracking"] | null;
            /** @description 보인 송장이 지금은 판매처에 없는지(R452). reason과 따로 정한다. true면 화면은 송장 줄의 값 뒤에 지금은 판매처에 없다고 붙인다. 저장하지 못한 "이미 보냈어요"로 다시 묻는 때에만 true다. tracking이 null이면 늘 false다. 사라진 반품·교환은 따로 알리지 않는다. */
            trackingGone: boolean;
        } & (unknown & unknown & unknown & unknown);
        /** @description 판매처에서 읽었지만 우리 주문의 송장(Tracking)으로 삼지 않은 송장(T277-276). 번호가 있으면 택배사를 몰라도 송장이 있는 것이다. 누가 넣었는지는 모른다. */
        ObservedTracking: {
            /** @description 판매처가 준 택배사. null은 모르는 것이고 번호만 보인다. */
            carrierCode: string | null;
            trackingNumber: string;
        };
        /** @description 판매자가 "이미 보냈어요"라고 답해 발주하지 않고 끝낸 주문(TRN-ORD-66·67, T277-276). 판매처에서 발송된 것을 확인한 것이 아니므로 MarketplaceClosure와 다르다. 누를 수 있는 것은 판매자 대표뿐이라 누른 사람은 싣지 않고 단계 기록에 남긴다. */
        ShipCheckClosure: {
            /**
             * Format: date-time
             * @description "이미 보냈어요"를 누른 요청을 저장한 시각. 발송한 때가 아니다.
             */
            answeredAt: string;
        };
        /**
         * @description 공급처에 전했다고 표시하지 않은 채 클레임이 없어진 까닭(T277-168, T277-285). stop_unsent_withdrawn은 출고 중지를 전하기 전에 고객이 취소를 철회함(TRN-CAN-37, 전하지도 표시하지도 않고 기한만 지난 TRN-CAN-27 뒤의 TRN-CAN-30), stop_unsent_rejected는 판매처에서 취소를 거부함(TRN-CAN-35, TRN-CAN-27 뒤의 TRN-CAN-36)이다. 뒤 문장은 둘이 같다. collection_unsent_withdrawn은 회수를 안내하기 전에 고객이 반품이나 교환을 철회함(TRN-RET-23)이다. 화면이 모르는 값이면 줄을 보이지 않는다.
         * @enum {string}
         */
        ClaimEndNotice: "stop_unsent_withdrawn" | "stop_unsent_rejected" | "collection_unsent_withdrawn";
        /** @description 앞 반품·교환으로 받은 물건이 아직 돌아가지 않았을 수 있다는 사실(T277-285, R421). 철회나 거부로 끝난 앞 클레임에 도착이나 검수 기록이 있고 그 뒤 "돌려보냈어요"를 누르지 않은 채 반품이나 교환이 다시 들어왔을 때만 준다. 새 클레임이 앞의 도착이나 검수를 이어받았다는 뜻이 아니다. 받은 시각과 받는 사람 정보는 주지 않는다. 글은 x-claim-followup-contract의 priorReturn에 있다. */
        PriorReturn: {
            /**
             * @description 앞 클레임이 반품인지 교환인지. 새 클레임의 종류가 아니다. 화면은 "앞 반품"과 "앞 교환"을 이 값으로 고른다.
             * @enum {string}
             */
            claimType: "return" | "exchange";
            /** @description 앞 물건을 받은 공급처. 필드가 없으면 직접 출고라 판매자가 받은 것이다. 공급처를 확인하지 못했으면 이 객체를 주지 않고 priorReturn 필드 자체를 뺀다. */
            supplier?: components["schemas"]["HomeTaskSupplier"];
        };
        /** @description 그 할 일의 공급처. 개인정보인 연락처는 홈 응답에 넣지 않는다. 연락처는 getClaimManualMessage의 자리이고, 암호화와 읽는 worker(T277-63)가 들어오기 전까지 그 응답이 null과 까닭을 준다. */
        HomeTaskSupplier: {
            supplierId: string;
            name: string;
        };
        /** @description 권한 필터 뒤 목록. 빈 items와 hasMore=false가 정상 빈 결과다. cursor는 동일 필터/정렬/스냅샷에만 유효하다. */
        BatchPage: {
            items: components["schemas"]["Batch"][];
            nextCursor: string | null;
            hasMore: boolean;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 권한 필터 뒤 목록. 빈 items와 hasMore=false가 정상 빈 결과다. cursor는 동일 필터/정렬/스냅샷에만 유효하다. */
        ExceptionPage: {
            items: components["schemas"]["Exception"][];
            nextCursor: string | null;
            hasMore: boolean;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 권한 필터 뒤 목록. 빈 items와 hasMore=false가 정상 빈 결과다. cursor는 동일 필터/정렬/스냅샷에만 유효하다. */
        ListingPage: {
            items: components["schemas"]["Listing"][];
            nextCursor: string | null;
            hasMore: boolean;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 연결 안 된 항목도 숨기지 않는다. 토스 옵션 ID는 보조 값이며 문자열 변경을 자동 확정하지 않는다(P-14). */
        Listing: {
            /** @description 공급처 일정과 쉬는 날을 적용한 다음 발주. 구 nextDispatchAt의 null은 미확인과 예정 없음을 구분하지 못한다. */
            nextDispatch?: components["schemas"]["NextDispatch"];
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description sales_listings의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            productId: string | null;
            salesOptionId: string | null;
            connectionId: string | null;
            salesChannel: string;
            externalProductId: string | null;
            externalOptionId: string | null;
            externalProductName: string;
            externalOptionText: string;
            mappingState: components["schemas"]["MapState"];
            quantityMultiplier: number;
            price: components["schemas"]["Money"] | null;
            rawSaleState: string | null;
            lastCheckedAt: string | null;
            stale: boolean;
            waitingOrderCount: number;
            nextDispatchAt: string | null;
            suggestions: components["schemas"]["MappingSuggestion"][];
            externalUrl: string | null;
        } & (unknown & unknown);
        /** @enum {string} */
        MapState: "발견됨" | "제안있음" | "연결됨" | "재확인필요";
        MappingSuggestion: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            salesOptionId: string;
            /** @enum {string} */
            source: "규칙" | "문자열유사도" | "AI";
            confidence: number;
            reason: string;
            provider: string | null;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            createdAt: string;
        };
        /** @description 표시줄 단위 페이지이며 같은 키의 구성행을 페이지로 나누지 않는다. asOf=connectionSummary.asOf, 전체 수와 snapshot은 모든 페이지에서 동일하다. seller/source·식별 영역·상품 식별 원문·옵션 원문 Unicode scalar 오름차순과 최종 불투명 행 ID로 순서를 고정한다. R153에 따라 SCR-05 snapshot과 그 token·후속 cursor는 최초 DB asOf+900초에 만료되며 읽기·페이지·재생으로 연장하지 않는다. 비민감 만료 판별 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 확인할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 홈과 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존은 바꾸지 않는다. hasMore와 nextCursor 유무가 일치한다. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사한다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 범위가 달라지면 전체 snapshot을 무효화해400 INVALID_CURSOR로 재조회하고 낡은 count와 축소한 행을 섞지 않는다. */
        ListingConnectionRowPage: {
            items: components["schemas"]["ListingConnectionRow"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** Format: date-time */
            asOf: string;
            connectionSummary: components["schemas"]["ListingConnectionSummary"];
        };
        /** @description SCR-05 연결 필요 표시줄 전용 읽기 표현. 먼저 같은 seller의 권한·판매 경로/저장행 활성·snapshot을 적용한 뒤 두 식별 영역으로 묶고, 발견됨/제안있음 존재로 포함한다. 상태를 먼저 잘라 구성행을 잃지 않는다. 주문에서 처음 발견된 판매도 같은 대상이다. 구성행 전체 연결과 이후 자동 적용은 T277-79 저장/쓰기 수렴 전 지원하지 않는다. */
        ListingConnectionRow: {
            /** @description 같은 snapshot에서 같은 표시줄을 가리키는 불투명 읽기 ID. Listing.id/UUID·mapping rule·쓰기 대상 ID가 아니며 기존 쓰기 경로에 전달하지 않는다. 새 snapshot에서 같다는 보장은 없다. */
            id: string;
            /** @description 현재 seller의 sales_sources.id. 같은 label/인증 계정처럼 보여도 다른 source는 묶지 않는다. 엑셀은 접수 방식이며 별도 source를 합성하지 않는다. */
            salesSourceId: string;
            /** @description 표시용 sales_sources.label이며 그룹 키가 아니다. */
            salesChannel: string;
            identity: components["schemas"]["ListingConnectionIdentity"];
            /** @description snapshot 구성행 중 저장행 id Unicode scalar 오름차순 첫 행의 product_name_raw. 표시용 결정적 선택일 뿐 대표 연결 대상/규칙이 아니다. 외부ID 영역은 다른 상품명 원문도 같은 그룹에 포함할 수 있다. */
            displayProductName: string;
            /** @description 권한·활성·snapshot 조건을 적용한 뒤 같은 키에 속한 저장행 전체 수. 발견됨/제안있음 행만 센 값이 아니다. */
            memberCount: number;
            /** @description 모든 구성행 상태의 고유 집합. MapState 선언 순서로 반환한다. 발견됨/제안있음 중 하나 이상이며 연결됨·재확인필요가 함께 있어도 보존한다. 단일 대표 상태로 축약하지 않는다. */
            mappingStates: components["schemas"]["MapState"][];
            /** @description 구성행 전체에 연결된 현재 매칭필요/발주대기 상품주문의 고유 order_item_id 수. 기존 Listing.waitingOrderCount의 상태 범위를 재사용하고 표시줄 수·주문 수량과 구별한다. */
            waitingOrderCount: number;
        };
        /** @description seller/salesSourceId 안에서 비교하는 두 식별 영역. external_product_id는 외부ID IS NOT NULL, product_name은 외부ID IS NULL일 때만 사용한다. ID 또는 상품명과 옵션 원문을 정확 비교하며 trim/NFC/대소문자 변환/유사도 비교를 하지 않는다. 빈 옵션은 유효한 정확값이고 빈 문자열을 NULL로 바꾸지 않는다. 외부ID 영역의 productNameRaw=null은 상품명이 없다는 뜻이 아니라 그룹 키에 상품명을 쓰지 않는다는 뜻이다. */
        ListingConnectionIdentity: {
            /** @enum {string} */
            kind: "external_product_id" | "product_name";
            externalProductId: string | null;
            productNameRaw: string | null;
            optionText: string;
        } & unknown;
        /** @description DEC-039 전용 처리 줄 전체 집계. 기존 Dashboard.counts의 예외 ID 단위는 보존한다. urgent/remainingTodos는 처리 줄 ID 단위로 배타적이며 무관 작업과 미연결 판매도 각 처리 줄을 한 번만 센다. unrelated는 그중 상품 없이 처리하는 부분집합이다. pendingDispatch는 DEC-046의 장·주문 단위와 실제 보낸 KST 날짜를 사용한다. q·선택 상품·from/to·salesChannel로 seller 전체를 줄이지 않는다. connectionSummary는 숫자 조건/검색과 무관한 기존 SCR-05 전체이며 home token과 이름 공간이 다른 기존 snapshot token을 갖는다. */
        HomeSummary: {
            snapshot: string;
            /** Format: date-time */
            asOf: string;
            /** @description 전체 할 일 전체의 상품·발주·연결 분할. */
            todoBreakdown?: components["schemas"]["HomeTodoBreakdown"];
            /** @description remainingTodos에 포함된 남은 할 일만 상품·발주·연결로 분할. */
            remainingTodoBreakdown?: components["schemas"]["HomeTodoBreakdown"];
            taskCoverage: components["schemas"]["HomeCoverage"];
            /** @description 새 공급자의 할 일 확인 상태. 과거 공급자의 생략은 미지원이다. */
            taskCheckState?: components["schemas"]["HomeTaskCheckState"];
            dispatchCoverage: components["schemas"]["HomeCoverage"];
            urgent: components["schemas"]["CountObservation"];
            remainingTodos: components["schemas"]["CountObservation"];
            remainingByCategory: components["schemas"]["HomeCategoryCounts"];
            unrelatedUrgent: components["schemas"]["CountObservation"];
            unrelatedRemaining: components["schemas"]["CountObservation"];
            pendingDispatch: components["schemas"]["HomePendingDispatchSummary"];
            connectionSummary: components["schemas"]["ListingConnectionSummary"];
            /** @description 새 공급자가 제공하는 할 일이 없는 판매 중 상품 수. 상품 범위와 새 종류를 포함한 할 일을 모두 확인하기 전에는 uncollected/null이며 확인된 0과 구별한다. taskCoverage가 complete가 아니면 반드시 미확인이다. 기존 activeProductCount는 근거가 아니다. 상품과 무관한 일은 수를 줄이지 않는다. 0 또는 미확인이면 안내를 숨긴다. */
            automaticProductCount?: components["schemas"]["CountObservation"];
            /** @description 숫자 조건과 검색에 상관없이 전체 할 일의 묶음별 건수(T277-251). 키는 HomeTaskGroup의 이름이고, 화면이 모르는 새 묶음 이름도 그대로 담는다. 모르는 이름이 있으면 화면은 메뉴의 홈 수를 확인 못 함으로 둔다. 0건인 묶음은 넣지 않고 빈 객체는 확인된 0건이다. 상품과 무관한 일은 묶음이 없어 넣지 않으므로 합은 urgent와 remainingTodos의 합에서 unrelatedUrgent와 unrelatedRemaining을 뺀 수다. 필드가 없으면 옛 서버이고 null은 모르는 것이다. */
            taskGroupCounts?: {
                [key: string]: number;
            } | null;
            /** @description 먼저 확인할 일 칸의 "가장 가까운 마감"(T277-227). 필드가 없으면 옛 서버다. */
            nearestDeadline?: components["schemas"]["HomeNearestDeadline"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description R325 상품·발주·연결의 배타 분할. 송장·클레임은 상품에 포함한다. 발주는 보낼 발주 줄, 연결은 연결·실행기, 상품은 나머지다. 보낼 발주의 기한 초과 예외는 중복하지 않는다. 전체 집계의 세 수 합은 긴급+남은 할 일이고 남은 집계의 합은 remainingTodos다. 확인 미완료면 모두 uncollected다. */
        HomeTodoBreakdown: {
            product: components["schemas"]["CountObservation"];
            dispatch: components["schemas"]["CountObservation"];
            connection: components["schemas"]["CountObservation"];
        };
        /**
         * @description 할 일 확인 진행 및 재확인은 checking, 실패는 failed, 확인 완료는 complete다. 주문 수집 시각이나 오늘 발주 확인 상태가 아니다. 실패·확인 중에도 이미 확인된 처리 줄은 제공한다.
         * @enum {string}
         */
        HomeTaskCheckState: "checking" | "failed" | "complete";
        /** @description remainingTodos와 같은 모집단·기준시각·확인 상태의 배타적 분할이다. known이면 네 value 합이 remainingTodos.value다. 긴급 처리 줄은 모든 종류 수에서 제외한다. 응답은 0인 종류도 제공하고 화면에서 0인 문구만 숨긴다. 부분 확인이면 네 값 모두 미확인이다. */
        HomeCategoryCounts: {
            /** @description 발주·상품 */
            preparation: components["schemas"]["CountObservation"];
            /** @description 송장 */
            tracking: components["schemas"]["CountObservation"];
            /** @description 연결·실행기 */
            connection: components["schemas"]["CountObservation"];
            /** @description 클레임 */
            claim: components["schemas"]["CountObservation"];
        };
        /** @description 보낼 발주는 오늘 이하 예정일의 검토·파일·실패 재전송 차수이고 주문이 하나 이상이어야 한다. 버튼은 파일·자동을 뺀 차수 수다. 자체 출고와 경로 미확인은 집계하지 않는다. 취소 차수는 보낼 발주에서 빼되 오늘 실제 성공한 주문은 보낸 내역에 포함한다(R303). sentTodayOrderCount는 KST 오늘 실제 성공 사건별 상품주문 ID의 합집합이며 공급처가 달라도 한 번 센다(R301). R297에 따라 같은 차수의 오늘 보낸 주문과 실패 후 남은 주문 집합이 다르면 전체 발주 확인 상태는 partial이고 수치는 null이다. 실패 판매처는 최신 로컬 주문을 유지하되 마지막 수집 시각을 준다. 미확인에서는 이전 값을 반환하지 않는다. */
        HomePendingDispatchSummary: {
            /**
             * Format: date
             * @description 기준 시각의 한국 날짜
             */
            date: string;
            /** @enum {string} */
            state: "known" | "uncollected";
            /** Format: date-time */
            asOf: string | null;
            pendingBatchCount: number | null;
            pendingOrderCount: number | null;
            overdueBatchCount: number | null;
            automaticBatchCount: number | null;
            automaticOrderCount: number | null;
            sentTodayOrderCount: number | null;
            sendButtonBatchCount: number | null;
            /** @description 보내는 경로를 확인하지 못해 각 발주 집계에서 제외한 발주서 수 */
            unknownRouteBatchCount: number | null;
            failedSources: {
                sourceId: string;
                /** @description 현재 sales_sources.label 원문. 길이 제한이나 대체 문구 없이 반환하며 snapshot의 정렬·집계 기준이 아니다. */
                sourceName: string;
                /** Format: date-time */
                lastCollectedAt: string | null;
            }[] | null;
        } & unknown;
        /** @description 먼저 확인할 일의 발송 기한, 발주 시각, 클레임 처리 기한 가운데 snapshot asOf 뒤에 올 가장 이른 것(R371 6번). 날짜만 아는 기한은 그날 끝으로 견주고 when.precision=date로 알린다. 이미 지난 기한은 넣지 않는다. 보낼 발주가 먼저 확인할 일이면 그 발주 시각과 발송 기한을 모두 견준다. none일 때의 밀린 발주 장수는 pendingDispatch.overdueBatchCount다. */
        HomeNearestDeadline: {
            /**
             * @description scheduled는 앞으로 올 기한이 있음, none은 다 확인했고 앞으로 올 기한이 없음, uncollected는 확인하지 못함이다.
             * @enum {string}
             */
            state: "scheduled" | "none" | "uncollected";
            deadline: components["schemas"]["HomeTaskDeadline"] | null;
        } & unknown;
        /** @description 기한의 종류와 때는 늘 함께 온다. 날짜만 아는 기한은 when.precision=date이고 시각은 null이다. 긴급 기준 시각(BR-014의 그날 15시 등)을 기한 시각으로 넣지 않는다. 지났는지는 화면이 when으로 판단한다. 날짜만 알면 한국 시간 그날이 끝나야 지난 것이다. */
        HomeTaskDeadline: {
            /**
             * @description shipping은 판매처 발송 기한, dispatch_schedule은 발주 시각, 나머지 셋은 취소·반품·교환 클레임의 처리 기한이다. 직접 출고한 교환 재발송의 송장 입력은 exchange_claim이고 원 주문의 발송 기한을 쓰지 않는다(R374·R375).
             * @enum {string}
             */
            kind: "shipping" | "dispatch_schedule" | "cancel_claim" | "return_claim" | "exchange_claim";
            when: components["schemas"]["DispatchDeadline"];
        } & unknown;
        DispatchDeadline: {
            /** @enum {string} */
            precision: "date" | "datetime";
            /**
             * Format: date
             * @description Asia/Seoul 날짜
             */
            date: string;
            /** Format: date-time */
            at: string | null;
        } & unknown;
        /** @description 같은 권한과 확인 기준에서 홈 요약 띠와 같은 먼저 확인할 일 수다. 분류되지 않은 일이나 미확인 근거 때문에 전체를 확인하지 못했거나, 홈의 전체 할 일이 0이지만 최근 값이 아니면(R439) failed와 uncollected/null을 준다. complete의 알려진 0은 확인된 0이다. */
        HomeMenuSummary: {
            urgent: components["schemas"]["CountObservation"];
            /**
             * @description 서버는 확인을 끝낸 뒤 응답한다. 요청 중 표시는 웹에서만 한다.
             * @enum {string}
             */
            taskCheckState: "complete" | "failed";
        } & unknown;
        /**
         * @description 처리 줄마다 정확히 하나. 상품 연결 필요·재확인필요·매칭 필요는 발주·상품이다. R144 발주서 업로드 사람 확인 초과는 batch 정본·상품 연관을 유지하면서 연결·실행기에 속한다. 복수 업무 정본 대상을 임의 한 category로 고정하지 않는다.
         * @enum {string}
         */
        HomeTaskCategory: "발주·상품" | "송장" | "연결·실행기" | "클레임";
        /** @description T277-392. 한 요청의 처리 줄 선택 조건 하나. 원문 키는 정확 비교한다. task_ids의 UUID는 소문자로 정규화해 오름차순으로 정렬한다. 발주 시각 없음의 공급처 대상 UUID도 소문자로 정규화한다. 객체의 키 순서와 JSON 공백은 선택 범위를 바꾸지 않는다. */
        HomeTaskSelection: {
            /** @constant */
            kind: "listing";
            /** @constant */
            relation: "unlinked_claim";
            salesSourceId: components["schemas"]["ListingConnectionRow"]["salesSourceId"];
            listingIdentity: components["schemas"]["ListingConnectionIdentity"];
        } | {
            /** @constant */
            kind: "task_ids";
            ids: string[];
        } | {
            /** @constant */
            kind: "processing_target";
            processingAction: components["schemas"]["HomeTask"]["processingAction"];
            target: components["schemas"]["HomeTaskTarget"];
        };
        /** @description 한 건은 현재 처리 화면의 한 줄. seller + processingAction + 정본 대상을 같은 snapshot에서 불투명 ID 하나로 투영한다. 연결은 같은 SCR-05 원문 키의 전체 구성행·영향 주문·예외를 먼저 결합해 한 줄, 주문별 송장/클레임/양식 입력은 각각의 처리 줄이다. 예외 ID·영향 수·누락 칸 수를 건수로 쓰지 않는다. 같은 처리 줄의 근거가 하나라도 긴급이면 줄 전체를 긴급에만 귀속한다. action 분류는 기존 처리 화면/원인 registry와 일치시키고 미정의 근거를 임의 기본값으로 묶지 않는다. relation은 NULL productId로 추정하지 않고 실제 처리 대상으로 판정한다. ID와 target은 읽기용이며 기존 쓰기의 revision/인가 확인을 생략하지 않는다. */
        HomeTask: {
            id: string;
            processingAction: string;
            target: components["schemas"]["HomeTaskTarget"];
            category: components["schemas"]["HomeTaskCategory"];
            /**
             * @description 공급 상품은 연결 해제 → 재확인 → 거래처 품절 순으로 한 옵션에 하나만 열린다. 내 재고 재확인·불일치·안전재고 부족은 별도로 센다. 내 재고 품절과 거래처 품절이 겹치면 한 건과 두 원인을 표시한다. 발주 준비는 상품 단위, 나머지는 판매 옵션 단위다. self_ship_tracking_required(직접 출고 · 송장 입력 필요)는 상품주문 단위다. ship_check(발송 확인)는 상품주문 단위이고 상품이 연결되지 않은 주문에도 생긴다.
             * @enum {string}
             */
            taskKind?: "order_preparation" | "inventory_out_of_stock" | "inventory_low_stock" | "inventory_discrepancy" | "inventory_reconfirmation" | "mapping_missing_fields" | "supplier_item_name_missing" | "supply_connection_removed" | "supply_product_reconfirmation" | "dispatch_after_due" | "dispatch_time_missing" | "self_ship_tracking_required" | "ship_check";
            dispatchAttention?: components["schemas"]["DispatchAttention"];
            /** @description 재고 품절의 자사·거래처 원인. 둘 다 있을 때 한 건에 둘을 표시하며 둘 다 해소돼야 닫힌다. */
            stockCauses?: ("own" | "trading_partner")[];
            /** @description 안전재고 부족의 추천량. 미확인은 null이며 확인된 0은 해당 일을 세지 않으므로 이 줄에 오지 않는다. */
            recommendedOrderQuantity?: number | null;
            /** @description 새 공급자가 상품 관련 및 미연결 판매 처리 줄에 제공하는 배타적인 묶음. 상품과 무관한 일에는 생략한다. */
            group?: components["schemas"]["HomeTaskGroup"];
            urgent: boolean;
            /** @enum {string} */
            relation: "product" | "unlinked_sale" | "unrelated" | "unlinked_claim" | "unlinked_order";
            products: components["schemas"]["HomeTaskProduct"][];
            /**
             * @description R538. 읽는 시점의 상태다. 열린 근거가 있으면 그 근거로 정하고 모두 닫혔으면 마지막으로 닫힌 근거를 따른다. 다시 열린 근거가 있으면 열린 상태로 돌아간다.
             * @enum {string}
             */
            state: "열림" | "긴급" | "담당중" | "미룸" | "해결됨" | "자동해소됨";
            /** Format: date-time */
            dueAt: string | null;
            reason: string;
            affectedCount: number;
            actions: string[];
            /** @description dueAt이 가리키는 기한의 종류와 날짜만 아는지(T277-227). 필드가 없으면 옛 서버다. null은 셋 가운데 하나다. 기한이 없는 할 일이거나, 기한을 모르거나(둘 다 dueAt=null), dueAt은 있지만 이 계약이 이름 붙인 종류가 아니다. 화면은 셋 모두 기한을 적지 않으므로 값으로 가르지 않는다. 값이 있으면 dueAt과 같은 기한이다. */
            deadline?: components["schemas"]["HomeTaskDeadline"] | null;
            /** @description 이 할 일의 배지 종류. 필드가 없으면 옛 서버이거나 배지가 없는 할 일(보낼 발주, 발송 기한을 넘기는 발주, 발주 시각이 없어 기다리는 주문, 상품과 무관한 할 일)이다. null은 종류를 확인하지 못한 것이다. */
            badgeKind?: components["schemas"]["HomeTaskBadgeKind"] | null;
            /** @description 종류가 클레임인 할 일에만 준다. 필드가 없으면 옛 서버이거나 클레임이 아니다. */
            claim?: components["schemas"]["HomeTaskClaim"];
            /**
             * Format: date-time
             * @description 주문한 날(R374). target.kind=order_item일 때만 준다. 원천은 orders.ordered_at이다. 필드가 없으면 옛 서버이거나 대상이 상품주문이 아니고 null은 모르는 것이다.
             */
            orderedAt?: string | null;
            /** @description 이 할 일이 걸린 판매처. 발송 확인은 상품 연결 여부와 관계없이 이 주문의 판매처 하나 또는 모르면 null이다(x-ship-check-contract.homeTask.salesChannels). 그 밖에는 상세에 판매채널 줄이 있는 종류에만 준다. 재고의 할 일(안전재고 부족, 재고 품절, 재고 불일치, 재고 확인)과 거래처 상품의 할 일(거래처 재고 품절, 바뀜, 연결 끊김)에는 없다. 필드가 없으면 옛 서버이거나 그 줄이 없는 종류이고 null은 모름이다. 발송 확인 외의 할 일에서 빈 목록은 확인된 없음이다. */
            salesChannels?: components["schemas"]["HomeSalesChannel"][] | null;
            /** @description 상품과 연결되지 않은 할 일의 연결 줄. unlinked_claim과 unlinked_order에서 필수이고 unlinked_sale에는 줄 수 있다. */
            listing?: components["schemas"]["HomeTaskListing"];
            /** @description 상세 정보 줄의 값. 필드가 없으면 옛 서버이거나 더 줄 값이 없는 할 일이다. */
            detail?: components["schemas"]["HomeTaskDetail"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 읽기용 처리 대상. listing_connection은 DB §3.2/Q03의 seller/source와 두 원문 정확값 영역을 재사용하며 저장행 UUID·parent 승인 UUID를 그룹 키로 쓰지 않는다. 다른 대상은 기존의 현재 인가된 실체 ID다. connection.id는 범위를 합성하지 않은 기존 연결 ID이며 범위가 필요한 원인에만 scope를 넣고 나머지는 null 대신 생략한다. 처리 action은 안정된 동작 분류이며 scope를 문자열에 붙이지 않는다. 새 영속 테이블이나 쓰기 capability가 아니다. */
        HomeTaskTarget: {
            /** @enum {string} */
            kind: "listing_connection" | "order_item" | "claim" | "batch" | "connection" | "device" | "intake" | "job" | "ai_task" | "fulfillment" | "product" | "sale_option" | "supplier";
            id: string | null;
            salesSourceId: string | null;
            listingIdentity: components["schemas"]["ListingConnectionIdentity"] | null;
            scope?: components["schemas"]["HomeTaskConnectionScope"];
        } & (unknown & unknown);
        /** @description R146 연결 범위. 수집 지연은 read, 기존 Job.kind와 connection 근거가 있는 판매처 작업 사람 확인 초과는 job이다. 정확히 한 종류만 허용한다. 파일 양식 변경은 연결당 한 줄로 세고 scope를 생략한다. file 분기와 fileKind는 T277-91 정본 후속이며 제공하지 않는다. */
        HomeTaskConnectionScope: {
            /** @constant */
            kind: "read";
            readKind: components["schemas"]["CollectionDelayScope"]["readKind"];
        } | {
            /** @constant */
            kind: "job";
            /** @description DB §3.5/§13의 jobs.kind 및 job_input_snapshots.kind와 같은 승인 작업 종류. 파일·연결·Job ID가 아니다. */
            jobKind: components["schemas"]["Job"]["kind"];
        };
        /** @description 서버·실행기·수동 커넥터 공용. 실행기와 웹이 같은 camelCase JSON 필드명을 쓴다. notAfter 뒤 새 쓰기 불가, 이미 시작한 건 확인만 confirmationUntil까지. AI는 이 Job 큐로 원격 시작하지 않는다. R47/R48: read_deadline_at은 enqueue 당시 최초 scheduled_at+승인 종류 상한의 비공개 불변 입력 snapshot. 정책 상한 변경이 과거 Job을 바꾸지 않으며 누락 저장값을 현재 상한으로 대체하지 않는다. 조회 notAfter나 발급 snapshot만을 판단 원본으로 쓰지 않는다. */
        Job: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            revision: components["schemas"]["Revision"];
            task: components["schemas"]["JobTask"];
            connectionId: string | null;
            supplierId: string | null;
            /** @enum {string} */
            executionLocation: "server" | "runner" | "manual";
            /** @enum {string} */
            method: "api" | "file" | "browser" | "manual";
            state: components["schemas"]["JobState"];
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            idempotencyKey: string;
            /** @description 조회 키 필수·값 nullable인 실제 인수 snapshot. 예약null은 무기한 아님. 기한 없는 서버 읽기는 enqueue의 불변 job_input_snapshots.read_deadline_at을 원본으로 검사하고 현재 상한 재계산/fallback 금지. 실제 인수 때만 not_after/recovery_epoch를 함께 고정, 현재 창 제한 대상은 min(저장 read_deadline_at,창 끝). 발급/갱신 LeasedJob는 유한 nonNULL, 재인수/갱신으로 원 기한 증가 없음. 명시기한 경로 유지, 공용 readDeadlineAt 필드 없음. */
            notAfter: string | null;
            confirmationUntil: string | null;
            attemptId: string | null;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            scheduledAt: string;
            startedAt: string | null;
            completedAt: string | null;
            retryAt: string | null;
            replayCount: number;
            resultCode: string | null;
            /** @enum {string} */
            kind: "order.collect" | "order.ack" | "shipment.write" | "shipment.update" | "claim.read" | "product.list" | "supplier.upload" | "supplier.tracking";
            /**
             * Format: date-time
             * @description jobs.state_changed_at, 업무 실행 상태 변경 시각. heartbeat/임대 연장 시각과 다르다.
             */
            updatedAt: string;
            /** @description 같은 판정 사건의 code/정책판을 registry로 표시한다. read_deadline_passed는 건너뜀: 처리 시간 초과. 조건만 읽어 과거 수용 사건을 만들지 않는다. */
            decisionReason: string | null;
            supplierConnectionId: string | null;
            resumeScheduledAt: string | null;
            urgentAt: string | null;
            supplierCutoffAt: string | null;
            /** @description enqueue의 불변 typed 입력판. 모든 retry/attempt는 같은 판. T277-17 저장 선행. */
            inputRevision: components["schemas"]["Revision"];
            /** @description 현재 수용된 판정 state_event.reason_code. 처리 기한 초과 종결은 read_deadline_passed. 단순 조회/예약 notAfter:null만으로 가상 사건을 만들지 않는다. */
            decisionCode: string | null;
            /** @description decisionCode와 같은 판정 사건의 정책판. 사건 없으면null, 현재 활성판으로 과거 사실을 재작성하지 않는다. */
            decisionPolicyRevision: string | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 토스쇼핑 API 수집과 연결 공급사 시스템 발주·송장은 24시간 무인 허용 범위다. 브라우저 방식만 KST 업무 창과 기존 속도·호출 예산을 적용한다. 기존 예정 시각·검토·권한·기한과 호출 한도는 계속 지킨다. */
        JobTask: components["schemas"]["TaskOrderCollect"] | components["schemas"]["TaskOrderAck"] | components["schemas"]["TaskShipmentWrite"] | components["schemas"]["TaskShipmentUpdate"] | components["schemas"]["TaskClaimRead"] | components["schemas"]["TaskProductList"] | components["schemas"]["TaskSupplierUpload"] | components["schemas"]["TaskSupplierTracking"];
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskOrderCollect: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskOrderCollect";
            input: {
                window: components["schemas"]["QueryWindow"];
                /** @description 빈 배열은 이 연결/고정 조회기간·고정 statusPolicyRevision에서 승인된 수집 상태 전체(추가 필터 없음), 결과0건과 다르다. */
                statuses: string[];
                statusPolicyRevision: string;
            };
        };
        /** @description start 포함/end 미포함. 토스 조회 API 기간/커서 변환은 서버 어댑터 책임. */
        QueryWindow: {
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            start: string;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            end: string;
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskOrderAck: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskOrderAck";
            input: {
                orderItemIds: string[];
            };
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskShipmentWrite: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskShipmentWrite";
            input: {
                /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                orderItemId: string;
                carrierCode: string;
                trackingNumber: string;
            };
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskShipmentUpdate: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskShipmentUpdate";
            input: {
                /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                orderItemId: string;
                carrierCode: string;
                trackingNumber: string;
            };
        };
        /** @description accountWindow의 orderItemIds:[]는 계정 해당 기간의 예약/전체 조회만. selectedItems는1개 이상, 빈 선택을 전체 조회로 확대하지 않는다. 빈 결과는 항목0건. enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskClaimRead: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskClaimRead";
            input: {
                window: components["schemas"]["QueryWindow"];
                orderItemIds: string[];
                /** @enum {string} */
                queryScope: "accountWindow" | "selectedItems";
            } & unknown;
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskProductList: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskProductList";
            input: {
                fullScan: boolean;
            };
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. BR-019 새 입력의 templateSelection은 차수 고정 snapshot이고 재시도/재인수 때 최신 현재판을 읽지 않는다. 구 실행기의 지원 확인 전 새 writer를 열지 않는다. */
        TaskSupplierUpload: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskSupplierUpload";
            input: {
                /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                batchId: string;
                /** @description 기존 의미대로 실제 전송할 생성 파일의 file_assets ID. 원 업로드 파일·양식판 UUID가 아니다. 같은 batch/freeze/snapshot의 자산이어야 한다. */
                templateFileId: string;
                batchRevision: components["schemas"]["Revision"];
                /** @description 기존 동결 template_revision. 새 typed 입력이면 templateSelection.templateRevision과 동일, 쓰기 CAS 판이 아니다. 과거 값을 최신판으로 해석하지 않는다. */
                templateRevision: components["schemas"]["Revision"];
                /** @description BR-019 신규 supplier.upload에는 실제 frozen snapshot을 반드시 포함. 같은 batch/supplier·파일·generation 판·frozen_at과 대조한다. 구 입력의 생략은 legacy이며 지원 확인 없이 재작성·자동 재전송하지 않는다. */
                templateSelection?: components["schemas"]["BatchTemplateSelection"] & {
                    /** @constant */
                    source?: "supplier_template";
                };
            };
        };
        /** @description enqueue에서 window/대상/양식·발주 freeze/정책 판을 불변 고정. 같은 Job 재시도/재인수는 같은 inputRevision, 현재 값·mutable checkpoint로 입력 재작성 금지. */
        TaskSupplierTracking: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "TaskSupplierTracking";
            input: {
                /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                batchId: string;
                batchRevision: components["schemas"]["Revision"];
                targets: components["schemas"]["SupplierTrackingTarget"][];
            };
        };
        /** @description 같은 job/inputRevision/batch에 고정된 안정 targetId와 원 주문 root. 배열 순서/송장번호를 대상 식별자로 쓰지 않는다. */
        SupplierTrackingTarget: {
            targetId: string;
            orderItemId: string;
            orderItemRevision: components["schemas"]["Revision"];
        };
        /** @enum {string} */
        JobState: "예약됨" | "에이전트대기" | "실행중" | "재시도대기" | "사람확인대기" | "결과확인필요" | "성공" | "부분성공" | "실패" | "건너뜀";
        /** @description 예정 발주 시각은 언제나 포함한다. 기한이 긴급 사유일 때 미선택 주문 중 가장 이른 발송 기한을 준다. 기한 초과 수는 기다리기를 선택한 주문을 포함한 전체다. 자동 발주와 자체 출고는 기다리면 할 일이 닫혀 urgentAgainAt=null을 허용한다. 보낼 발주만 다시 긴급해질 때가 이미 지났으면 canWait=false다. 집계 정확성은 서버 인수 시험에서 검증한다. 기다리지 않은 초과 주문이 없으면 lateOrderCount=0이며 하나라도 있으면 그 발주서의 기한 초과 주문 전체를 센다. */
        DispatchAttention: {
            /** @enum {string|null} */
            taskKind: "dispatch_after_due" | null;
            /** Format: date-time */
            scheduledAt: string;
            /** @enum {string} */
            urgentReason: "shipping_deadline" | "dispatch_schedule" | "none";
            earliestDeadline: components["schemas"]["DispatchDeadline"] | null;
            lateOrderCount: number;
            canWait: boolean;
            /** Format: date-time */
            urgentAgainAt: string | null;
        } & (unknown & unknown);
        /**
         * @description 판정은 stock_claim → pending_dispatch → shipping_deadline → connection_inventory → other 순으로 처음 맞는 하나다. 표시는 shipping_deadline → pending_dispatch → stock_claim → connection_inventory → other 순이다. 상품과 무관한 일은 묶음에 넣지 않는다.
         * @enum {string}
         */
        HomeTaskGroup: "shipping_deadline" | "pending_dispatch" | "stock_claim" | "connection_inventory" | "other";
        /** @description 현재 seller의 열람 가능한 상품·판매 옵션. 중복 제거 키는 (productId, salesOptionId)이며 같은 상품의 서로 다른 옵션은 각각 보존한다. 옵션을 특정하지 않는 연관은 salesOptionId=null로 한 번 보존한다. 처리 줄/category 집계의 배타성과 별개이며 이 배열 길이를 처리 줄 수로 세지 않는다. 첫 예외 행의 productId 하나로 축약하지 않는다. */
        HomeTaskProduct: {
            productId: string;
            productName: string;
            salesOptionId: string | null;
            optionName: string | null;
            /** @description 이 할 일에 걸린 이 상품·옵션의 상품주문 수(T277-227). 모르면 null, 필드가 없으면 옛 서버이거나 주문이 걸리지 않은 할 일이다. 이 필드를 주는 서버는 products를 대표 상품 먼저, 그다음 최근 30일 판매 금액이 많은 순(모르면 뒤, 같으면 이름순)으로 준다. */
            orderCount?: number | null;
        };
        /**
         * @description SCR-01 "줄의 배지"의 이름 하나와 1대1인 할 일 종류(T277-227, R371). 이 순서가 기획 표의 순서이며 급한 정도와 기한이 같을 때 고르는 순서다. 배지 문구는 서버가 만들지 않고 화면이 COPY로 적는다. 어느 이름이 어느 값인지는 x-home-v2-contract.badges가 원본이다.
         * @enum {string}
         */
        HomeTaskBadgeKind: "out_of_stock" | "cancel_block" | "cancel_check" | "return_check" | "exchange_check" | "connection_required" | "connection_check" | "missing_supplier" | "missing_order_time" | "missing_item_name" | "missing_sku" | "supply_connection_removed" | "supply_product_changed" | "low_stock" | "stock_discrepancy" | "stock_check" | "tracking_check" | "tracking_input" | "tracking_apply_check" | "ship_check" | "order_sheet_blank" | "supplier_no_response";
        /** @description 클레임의 구분과 물건이 나갔는지. 취소된 주문 출고처럼 target.kind가 claim이 아니어도 종류가 클레임인 할 일이면 준다. */
        HomeTaskClaim: {
            /** @enum {string} */
            type: "cancel" | "return" | "exchange";
            /** @description 물건이 나갔는지. 확인하지 못하면 null이며 나가지 않은 것으로 보지 않는다. */
            shipped: boolean | null;
        };
        /** @description 화면이 판매채널로 적는 판매처 하나. 같은 이름이라도 salesSourceId가 다르면 다른 판매처다. */
        HomeSalesChannel: {
            salesSourceId: string;
            /** @description 지금 sales_sources.label. 묶는 기준이 아니다. */
            name: string;
        };
        /** @description 상품과 연결되지 않은 판매의 연결 줄. salesSourceId와 listingIdentity가 같으면 같은 연결 줄이고, 연결 필요 할 일의 target과 같은 값이다. 상품 ID를 짐작해 넣지 않는다. */
        HomeTaskListing: {
            salesSourceId: string;
            listingIdentity: components["schemas"]["ListingConnectionIdentity"];
            /** @description 판매처 상품명 원문. 원문이 비었으면 빈 문자열이다. */
            productName: string;
            /** @description 판매처 옵션 원문. 옵션이 없으면 빈 문자열이다. */
            optionName: string;
        };
        /** @description 할 일의 상세 정보 줄(SCR-01 "할 일의 상세")에 필요한데 다른 계약에 없던 값. 필드가 없으면 그 줄이 없는 할 일이거나 옛 서버다. null의 뜻은 필드마다 적는다. 수취인 이름·전화·주소, 고객이 쓴 글, 공급처 연락처는 넣지 않는다. */
        HomeTaskDetail: {
            /** @description 판매처 주문번호 원문(OrderItem.externalOrderId와 같은 값). 상품주문 하나가 걸린 할 일에만 준다. null은 판매처 주문번호가 없는 주문(직접·SNS)이고 모름이 아니다. 주문을 읽지 못했으면 그 할 일을 확인하지 못한 것이다(HomeCoverage). */
            orderNumber?: string | null;
            /**
             * Format: uri
             * @description 열린 할 일의 판매처에서 그 주문 하나를 바로 여는 HTTPS 주소(R550, T277-284). 판매처와 상점, 해당 주문을 검증한 판매자 화면 주소만 준다. 받는 사람 정보, 송장번호, 인증 정보는 주소 어디에도 넣지 않는다. 확인하지 못했으면 null이다. 주문·클레임 목록, 파트너스 입구, 데이터 API 주소는 허용하지 않는다. 필드가 없으면 적용 대상이 아니거나 이 값을 아직 제공하지 않는 서버다. null 또는 누락이면 판매처로 나가는 버튼을 숨기고, 지금 확인이 있는 상세에서는 서버가 그 기능을 제공할 때 처음부터 지금 확인을 보인다.
             */
            marketplaceOrderUrl?: string | null;
            /** @description null은 공급처를 확인하지 못한 것이다. 발주 전 취소처럼 공급처가 없는 할 일에는 필드를 주지 않는다. */
            supplier?: components["schemas"]["HomeTaskSupplier"] | null;
            /** @description 품절과 클레임 할 일의 공급처 답. null은 확인하지 못한 것이고 답이 없는 것은 state=waiting이다. */
            supplierAnswer?: components["schemas"]["HomeTaskSupplierAnswer"] | null;
            /** @description 클레임 할 일의 지금 상태. 취소는 CancelState, 반품·교환은 ReturnState다. 까닭 한 줄과 버튼을 고르는 재료다. null은 모르는 것이다. */
            claimState?: components["schemas"]["CancelState"] | components["schemas"]["ReturnState"] | null;
            /** @description null은 확인 결과를 읽지 못한 것이고 아직 확인하지 않은 것은 state=not_checked다. 재발송 품절이 풀리기 전에도 같은 교환 회차의 최신 검수 결과는 state=checked로 별도 표시한다(R554). 이 때 state=not_checked면 확인 결과 줄을 숨기고 null이면 “확인 못 함”을 보인다. */
            inspection?: components["schemas"]["HomeTaskInspection"] | null;
            /** @description 비어 있는 칸 전부. 적은 순서(공급처, 발주 시각, 품목명, 상품 코드)로만 준다. 첫 칸이 badgeKind와 같다. null은 모르는 것이다. */
            missingFields?: ("supplier" | "order_time" | "item_name" | "sku")[] | null;
            /** @description 그 할 일을 끝내면 발주될 주문 수. 연결 필요, 연결 확인, 거래처 상품의 할 일(재고 품절, 바뀜, 연결 끊김)에만 준다. 연결 필요는 R376대로 취소가 열린 주문과 반품·교환이 들어온 원 주문은 빼고 교환 재발송 건은 센다. 이미 보냈는지 묻는 주문은 답하기 전에 넣지 않고 "아직 안 보냈어요"라고 답하면 넣는다(T277-276). 연결 필요와 연결 확인에서는 판매자가 내 상품을 직접 고른 주문을 넣지 않는다(R478). 0은 확인된 0건이고 그래도 할 일은 남는다. null은 모르는 것이다. */
            waitingOrderCount?: number | null;
            /** @description waitingOrderCount로 센 주문 가운데 가장 이른 발송 기한. null의 뜻은 waitingOrderCount로 갈린다. 0이면 센 주문이 없고, 1 이상이면 아는 기한이 없고, null이면 모른다. */
            earliestShippingDeadline?: components["schemas"]["DispatchDeadline"] | null;
            /** @description 발주서 양식에서 비어 있는 필수 칸. 칸 이름과 종류만 있고 값은 없다. 판매처에서 온 값은 getOrder가 지금 권한과 가림 규칙으로 준다. null은 모르는 것이다. */
            templateMissingColumns?: components["schemas"]["TemplateMissingColumn"][] | null;
            /** @description 발주서 빈칸 할 일의 다음 발주. 기존 NextDispatch로 정해진 시각(scheduled), 확인된 없음(none), 모름(unknown)을 가른다. */
            nextDispatch?: components["schemas"]["NextDispatch"];
            /** @description 발송 확인의 상세(T277-276). 그 할 일에는 늘 있고 다른 할 일에는 없다. 주문을 읽지 못했으면 그 할 일을 확인하지 못한 것이다(HomeCoverage). */
            shipCheck?: components["schemas"]["HomeTaskShipCheck"];
            /** @description 클레임 할 일의 종류. 필드가 없으면 옛 서버이거나 클레임이 아니거나 이 목록에 없는 종류다. null은 모르는 것이다. */
            claimTask?: components["schemas"]["HomeTaskClaimKind"] | null;
            /**
             * @description 판매처에서 처리할 반품·교환의 까닭(T277-284). 같은 클레임 회차의 현재 판매처처리대기 까닭이 TRN-RET-27이면 supplier_did_not_ship, 검수 결과(TRN-RET-03·19·20)면 inspection_recorded다. 재발송 품절(TRN-RET-08)이 TRN-RET-21·22로 풀리기 전에는 같은 회차에 검수(TRN-RET-20)가 몇 번 와도 null로 두고 HomeTask.reason에 품절 까닭을 유지한다(R554). 최신 검수 결과는 inspection으로 준다. 자체 출고는 TRN-RET-27에 포함하지 않으며, 뒤늦게 상품을 연결해도 당시 전이는 그대로 읽는다. 그 밖의 null은 까닭 근거 미확인 또는 이 목록에 없는 까닭이다. null 또는 화면이 모르는 값이면 HomeTask.reason을 쓴다. 필드가 없으면 적용 대상이 아니거나 이 값을 아직 제공하지 않는 서버다.
             * @enum {string|null}
             */
            marketplaceProcessingReason?: "supplier_did_not_ship" | "inspection_recorded" | null;
            /**
             * @description 열린 취소에서 기존 승인 안내를 보이는 claimState=판매처처리가능에만 준다(R444·R553·R555, T277-284). 판매자전달대기·출고확인중·판매자확인필요에서는 이 값을 주지 않고 기존 화면·버튼·전할 문구와 재발송을 맡은 공급처·연락처를 유지한다. 우리가 만든 재발송의 송장 수령 전 취소가 회수 판단 대상이다. 읽기 기준까지 같은 교환 회차 원 상품의 실제 도착·검수 사건(TRN-RET-02·03·19·20)이 하나라도 있으면 recorded다. 기록이 없음을 확인했으면 not_recorded, 적용 대상은 확인했지만 기록을 확인할 수 없으면 unconfirmed다. TRN-RET-27로 시작한 교환은 도착·검수 기록이 있으면 recorded, 없거나 확인하지 못하면 unconfirmed다. 회수 접수, 기한 경과, 판매처 교환 완료, 앞 회차나 다른 물건의 기록은 근거에서 뺀다. R444 대상이 아님을 확인하면 not_applicable이다. 대상인지조차 확인하지 못하면 null이며 서버 까닭을 보인다. not_recorded이면 “교환할 물건을 아직 돌려받지 못했어요. 돌려받은 것을 확인한 뒤 판매처에서 처리해 주세요”를 보인다. unconfirmed이면 “교환할 물건을 돌려받았는지 확인하지 못했어요. 돌려받은 것을 확인한 뒤 판매처에서 처리해 주세요”를 보인다. 둘의 이름표와 버튼은 같으며 “판매처에서 확인하기 / 지금 확인”에 R550의 주소와 서버 지원 조건을 적용한다. 승인 안내 자리에서 필드가 없거나 화면이 모르는 값이면 HomeTask.reason을 보이고 승인을 권하지 않는다. recorded와 not_applicable에서만 기존 승인 조건을 평가한다. 서버도 그 외에는 승인을 권하는 reason을 주지 않는다.
             * @enum {string|null}
             */
            cancelReplacementRecovery?: "recorded" | "not_recorded" | "unconfirmed" | "not_applicable" | null;
            /**
             * @description claimState=판매처처리가능에서 R444 대상인 같은 교환 회차가 TRN-RET-27로 시작했음을 확인한 때만 준다(R553). 화면은 이 자리에서 공급처와 연락처 줄을 숨긴다. 필드가 없으면 이 근거를 표시하지 않는다. 이 값은 취소 완료 전이나 완료 뒤의 상태 전이를 바꾸지 않는다.
             * @constant
             */
            cancelReplacementOriginalSupplierDidNotShip?: true;
            /** @description 클레임 할 일의 클레임. 취소된 주문 출고처럼 target.kind가 claim이 아니어도 getClaim과 recordReturnHandling을 부를 수 있게 준다. 취소된 주문 출고의 target.kind가 order_item이면 필수다. 다시 보내 달라고 알리기와 돌려보내기는 이미 끝난 클레임이며 늘 필수이고, 문구와 닫는 요청의 경로에 넣는다. target.kind가 claim이면 target.id와 같다. 모르면 그 할 일을 확인하지 못한 것이다(HomeCoverage). */
            claimId?: string;
            /** @description 이미 출고됨, 취소된 주문 출고, 송장 확인, 송장 반영 확인의 송장. null은 송장을 읽지 못한 것이다. */
            shipment?: components["schemas"]["HomeTaskShipment"] | null;
            /** @description 이미 출고됨에서 판매처가 이미 발송 처리했는지. true면 발송 기한을 기한으로 쓰지 않고, 화면은 거부가 확인되면 송장을 이어서 올린다는 말을 뺀다. null은 모르는 것이고 화면은 그 말을 하지 않는다. */
            marketplaceDispatched?: boolean | null;
            /**
             * @description 교환의 클레임 확인 필요에서 재발송이 어떻게 됐는지. none은 재발송이 없거나 멈추지도 보내지도 않음, stopped는 멈춤, shipped는 직접 출고 이외의 이미 보냄, self_ship_shipped는 직접 출고로 송장을 넣음(송장수령·송장오류·발송처리완료), self_ship_tracking_pending은 직접 출고이고 송장 입력 전(공급사확인)이다. 우리가 만든 재발송은 송장반영중·반영확인필요가 생기지 않으며, 해당 상태를 읽으면 self_ship_shipped로 낸다(TRN-ORD-20). supplier는 shipped에만 줄 수 있고 relation=unlinked_claim이면 생략한다(T277-334). 새 값을 켠 서버는 직접 출고를 shipped로 내보낼 수 없다. null은 모름이며 T277-343 서버가 새 값 도입 전 직접 출고에 사용한다(R484).
             * @enum {string|null}
             */
            replacement?: "none" | "stopped" | "shipped" | "self_ship_shipped" | "self_ship_tracking_pending" | null;
            /** @description 직접 출고 · 송장 입력 필요 상세에만 준다(T277-342). true면 해당 재발송의 교환이 승인 뒤 판매처에서 다르게 끝나 SCN-ORD-28의 송장 입력 안내를 쓴다. 교환 승인으로 돌아오면 false로 원래 글을 쓴다. 일반 주문이나 아직 교환이 다르게 끝나지 않은 재발송도 false다. 필드가 없으면 옛 서버이거나 다른 할 일이다. */
            exchangeEndedDifferently?: boolean;
            /** @description 돌려보내기에서 받는 사람 정보를 가렸는지(T277-168, R401). RecipientView.masked와 같은 뜻이다. true면 화면은 "돌려보냈어요" 바로 위에 "받는 사람 정보를 가렸어요. 주소는 판매처에서 확인해 주세요"를 보인다. 할 일과 버튼은 그대로 둔다. 현재 쪽의 돌려보내기 주문만 그 요청의 DB 시각으로 확인한다. 수취인 행에 가린 시각이 있거나 가림 기한이 DB 시각과 같거나 앞섰으면 true다. 수취인 행이 있고 가림 기한이 아직 오지 않았거나 비어 있으면 false다. null은 그 상품주문에 수취인 행과 미수집 근거가 모두 없어 모르는 값이다. 같은 스냅숏으로 다시 읽어도 조회 시점의 가림 표시를 받는다. false와 null이면 가렸다는 글을 보이지 않는다. 가린 시각과 받는 사람 정보는 주지 않는다. 미리 알리지 않으므로 가릴 예정도 주지 않는다. 처음 읽을 때 이미 발송되어 받는 사람 정보를 가져오지 않은 주문은 위 조건보다 먼저 false를 적용하며, 30일이 지나도 false다. 그 사실은 getOrder(target.id)의 recipient.notCollected로 알고, 화면은 그것을 먼저 보아 true면 "이미 발송된 주문이라 받는 사람 정보를 가져오지 않았어요. 주소는 판매처에서 확인해 주세요"를 같은 자리에 보인다(T277-285, R425). 필드가 없으면 돌려보내기가 아니다. */
            recipientMasked?: boolean | null;
            /** @description 지금 연결된 공급처인데 그 발주를 살아 있는 거래 연결로 올리지 않아 판매자가 직접 알려야 하는지(T277-285, BR-024, R421). true면 화면은 "연결로 보낸 발주가 아니라서 앱으로 알릴 수 없어요"를 보인다. 연결 전에 파일로 전했거나 끊긴 옛 연결로 올린 발주다. false면 그 줄이 없다. 미가입이거나 지금 연결이 끊긴 공급처도 false다. null은 모르는 것이고 줄을 보이지 않는다. 취소 차단, 다시 보내 달라고 알리기, 회수 안내와 송장 확인(T277-289)에만 준다. 다시 보내 달라고 알리기에는 필수이고, 나머지에서 필드가 없으면 옛 서버다. 송장 확인에서는 trackingIssue.sentBy와 짝이다. true면 unregistered_supplier, false면 connected_supplier나 unregistered_supplier, null이면 sentBy도 모르는 것이고, 직접 보낸 주문에는 필드가 없다. */
            sentOutsideConnection?: boolean | null;
            /** @description 회수 안내와 회수 지연에서 앞 반품·교환으로 받은 물건이 아직 있을 수 있는지(T277-285, R421). OrderItem.priorReturn과 같은 뜻이다. null은 보일 줄이 없는 것이고 모름이 아니다. 필드가 없으면 옛 서버이거나 확인하지 못한 것이며 줄을 보이지 않는다. */
            priorReturn?: components["schemas"]["PriorReturn"] | null;
            /** @description 송장 확인의 까닭. null은 모르는 것이다. */
            trackingIssue?: components["schemas"]["HomeTaskTrackingIssue"] | null;
            /** @description 연결 확인의 까닭과 바뀐 것. null은 모르는 것이다. */
            connectionCheck?: components["schemas"]["HomeTaskConnectionCheck"] | null;
            /** @description 상품과 무관한 판매처 연결 할 일에서 그 연결을 확인할 까닭(T277-284). 판매처 이름은 HomeTask.salesChannels[0].name에서 읽는다. null은 네 까닭 가운데 어느 것인지 확인하지 못했다는 뜻이다. 값이 없으면 해당 할 일이 아니거나 이 값을 아직 제공하지 않는 서버다. 화면은 null이나 필드 누락, 모르는 reason에서 HomeTask.reason을 쓴다. */
            salesChannelConnectionIssue?: components["schemas"]["HomeTaskSalesChannelConnectionIssue"] | null;
            /**
             * @description 연결 필요의 까닭이 상품을 연결하지 않은 것이 아닐 때만 준다(R478, T277-322). quantity_unknown은 상품은 연결됐는데 연결한 수량을 확인하지 못한 주문이 기다리는 것이고, 화면은 "연결한 수량을 확인하지 못했어요. 연결을 해제하고 다시 연결해 주세요"를 보인다. 필드가 없으면 보통의 연결 필요이거나 옛 서버다. 줄에 재확인필요가 있으면 연결 확인이 먼저이고 이 필드를 주지 않는다. 연결을 해제한 뒤에는 기다리던 주문의 판매 옵션도 비우므로 보통의 연결 필요이고 이 필드를 주지 않는다.
             * @enum {string}
             */
            connectionIssue?: "quantity_unknown";
            /** @description 거래처 상품 바뀜과 연결 끊김의 상품 연결. null은 모르는 것이고 화면은 그 연결을 고치는 버튼을 쓸 수 없다. */
            supplyLink?: components["schemas"]["HomeTaskSupplyLink"] | null;
            /**
             * Format: date-time
             * @description 수집 지연 할 일에서 마지막으로 성공한 읽기 시각. null은 아직 한 번도 성공하지 않은 것이고 모름이 아니다. 읽기 기록을 확인하지 못했으면 그 할 일을 확인하지 못한 것이다(HomeCoverage).
             */
            lastCollectedAt?: string | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 공급처의 답과 답한 시각. 이 상품주문의 지금 유효한 답 하나이며 지난 답의 기록이 아니다. */
        HomeTaskSupplierAnswer: {
            /**
             * @description before_order는 발주 전이라 물을 공급처가 없음(R376). 화면이 승인을 권하는 근거라 보내는 중에 온 취소, 이미 출고됨, 취소된 주문 출고, 클레임 확인 필요에는 주지 않는다(BR-005). self_ship은 판매자가 직접 답함, needs_delivery는 판매자가 직접 알려야 하는 공급처(미가입이거나 살아 있는 거래 연결로 올리지 않은 발주)에 아직 전하지 않음, waiting은 전했지만 답이 없음(기한이 지난 뒤 전달함을 누른 TRN-CAN-47도 같음), answered는 답을 받음, not_asked는 송장이 먼저 와서 물은 적이 없음(T277-251). not_asked이면 화면은 답 대신 shipment.receivedAt을 받은 시각으로 적는다.
             * @enum {string}
             */
            state: "before_order" | "self_ship" | "needs_delivery" | "waiting" | "answered" | "not_asked";
            /** @enum {string|null} */
            result: "out_of_stock" | "stopped" | "already_shipped" | null;
            /**
             * Format: date-time
             * @description 답한 시각. 답은 있지만 시각을 모르면 null이다.
             */
            answeredAt: string | null;
            /**
             * @description 품절 답의 까닭. 모르면 null이며 sold_out으로 채우지 않는다.
             * @enum {string|null}
             */
            reasonCode: "sold_out" | "discontinued" | "undeliverable_area" | "custom" | null;
            /** @description 공급처가 직접 쓴 까닭. reasonCode=custom일 때만 값이 있다. */
            reasonText: string | null;
        } & (unknown & unknown & unknown);
        /** @enum {string} */
        CancelState: "감지됨" | "판매자전달대기" | "출고확인중" | "판매자확인필요" | "판매처처리가능" | "출고됨" | "취소완료" | "취소거부됨" | "고객철회됨" | "출고후취소확인";
        /** @enum {string} */
        ReturnState: "접수감지" | "판매자회수안내대기" | "회수진행" | "검수대기" | "판매처처리대기" | "재발송대기" | "처리완료" | "거부완료" | "고객철회됨";
        /** @description 반품·교환으로 돌아온 물건의 확인 결과. */
        HomeTaskInspection: {
            /** @enum {string} */
            state: "not_checked" | "checked";
            /** @enum {string|null} */
            result: "정상" | "이상" | null;
            /** @description 사진 장수. 0은 사진이 없는 것이고 null은 모르는 것이다. 사진은 getClaim.photoFileIds로 연다. */
            photoCount: number | null;
            /** Format: date-time */
            checkedAt: string | null;
        } & unknown;
        /** @description 홈 "발송 확인"의 상세(T277-276). 주문번호는 HomeTaskDetail.orderNumber다. 받는 사람 정보를 싣지 않는다. */
        HomeTaskShipCheck: {
            stage: components["schemas"]["ShipCheckStatus"]["stage"];
            reason: components["schemas"]["ShipCheckStatus"]["reason"];
            tracking: components["schemas"]["ShipCheckStatus"]["tracking"];
            trackingGone: components["schemas"]["ShipCheckStatus"]["trackingGone"];
            /** @description 판매처가 준 상태 원문(OrderItem.rawState). 화면은 COPY "주문의 판매처 상태"의 말로 적고 원문을 그대로 보이지 않는다. */
            marketplaceState: string;
            /**
             * Format: date-time
             * @description 그 상태와 송장을 판매처에서 읽은 시각(OrderItem.lastCheckedAt).
             */
            marketplaceCheckedAt: string;
            /** @description 판매처 발송 기한. null은 모르는 것이고 화면은 줄을 숨긴다. 할 일의 deadline은 다음 발주와 이것 가운데 이른 것이라 다를 수 있다. */
            shippingDeadline: components["schemas"]["DispatchDeadline"] | null;
            /** @description 그 상품주문의 판. OrderItem.revision과 같은 값이며 두 요청의 X-Expected-Revision에 넣는다. 화면이 보인 값과 같은 시점의 판이고, 지금 판만 새로 읽어 옛 값과 함께 주지 않는다. */
            orderRevision: components["schemas"]["Revision"];
        } & (unknown & unknown & unknown & unknown);
        /**
         * @description 클레임 할 일의 까닭과 버튼을 가르는 종류(T277-251). cancel_before_shipping은 나가기 전의 취소, cancel_while_sending은 발주를 보냈는지 확인하는 중에 온 취소(TRN-CAN-46)이고 버튼이 없음(R400. 기한은 cancel_claim, 모르면 shipping, 둘 다 모르면 null이고 급하지 않음(R404)), already_shipped는 이미 출고됨, canceled_shipment는 취소된 주문 출고, claim_check는 클레임 확인 필요, collection_notice는 회수 안내, collection_delayed는 회수 지연, marketplace_processing은 판매처에서 처리할 반품·교환이다. shipment_resume_notice는 다시 보내 달라고 알리기, send_back_to_customer는 회수한 물건을 고객에게 돌려보내기이며 둘 다 클레임이 끝난 뒤의 할 일이다(T277-168). 이 둘은 HomeTask.processingAction과 Exception.kind도 같은 문자열이다. 여닫는 조건은 x-claim-followup-contract에 있다.
         * @enum {string}
         */
        HomeTaskClaimKind: "cancel_before_shipping" | "cancel_while_sending" | "already_shipped" | "canceled_shipment" | "claim_check" | "collection_notice" | "collection_delayed" | "marketplace_processing" | "shipment_resume_notice" | "send_back_to_customer";
        /** @description 그 상품주문의 지금 송장(T277-251). 회수 송장이 아니다. 회수 송장은 getClaim.collectionTracking이다. */
        HomeTaskShipment: {
            /** @description Tracking.carrierCode와 같은 값이다. */
            carrierCode: string;
            /** @description Tracking.trackingNumber와 같은 값이다. */
            trackingNumber: string;
            /**
             * Format: date-time
             * @description 송장을 받은 시각(shipments.observed_at). null은 모르는 것이다.
             */
            receivedAt: string | null;
            /** @description 이 송장의 저장 판. requestShipmentSync의 shipmentRevision에 그대로 넣는다. */
            shipmentRevision: number;
            /** @description 그 상품주문의 판. OrderItem.revision과 같은 값이며 recordTracking과 requestShipmentSync의 X-Expected-Revision에 넣는다. 홈에서 개인정보가 든 getOrder를 읽지 않게 준다. 이 판은 같은 snapshot의 송장 값과 같은 시점의 판이다. 그 뒤 주문이 바뀌었으면 저장이 412로 거절되고 화면이 다시 읽는다. 서버는 지금 판만 새로 읽어 옛 송장 값과 함께 주지 않는다. 판매자가 보지 못한 변경을 덮을 수 있기 때문이다. */
            orderRevision: components["schemas"]["Revision"];
            /**
             * Format: date-time
             * @description 이 송장을 판매처에 올리기 시작한 시각. 송장 반영 확인에서만 준다. null은 모르는 것이고 올린 적이 없다는 뜻이 아니다.
             */
            uploadedAt?: string | null;
            /**
             * @description Tracking.source와 같은 값이다. marketplace면 공급처에게서 받은 송장이 아니라 판매처에서 읽은 송장이고 receivedAt은 읽은 시각이다. 화면은 "송장 받음"으로 적지 않는다. 필드가 없으면 옛 서버다(T277-241).
             * @enum {string}
             */
            source?: "portal" | "seller" | "file" | "platform" | "marketplace";
            /** @description 송장 반영 확인에서 판매처에 들어 있는 것으로 읽은 송장(T277-276). 위의 송장은 올리려던 것이다. state=absent일 때만 "다시 올리기"를 보인다. different면 숨기고 두 송장과 확인한 시각을 함께 보인다. 필드가 없으면 옛 서버이거나 확인하지 못한 것이며, 화면은 "다시 올리기"를 보이지 않고 "지금 확인"만 보인다. */
            observedMarketplaceTracking?: components["schemas"]["MarketplaceTrackingObservation"];
        };
        /** @description 송장 반영 확인에서 판매처에 들어 있는 송장(TRN-ORD-25, T277-276). 확인하지 못했으면 이 객체를 주지 않는다. 객체가 없는 것을 송장이 없는 것으로 보지 않는다. */
        MarketplaceTrackingObservation: {
            /**
             * @description absent는 판매처에 송장이 없는 것을 확인함, different는 우리 것과 다른 송장이 있음이다. absent일 때만 "다시 올리기"를 보인다.
             * @enum {string}
             */
            state: "absent" | "different";
            tracking: components["schemas"]["ObservedTracking"] | null;
            /**
             * Format: date-time
             * @description 판매처에서 이 값을 읽은 시각.
             */
            checkedAt: string;
        } & unknown;
        /** @description 송장 확인의 까닭과 겹친 주문(T277-251, BR-010). */
        HomeTaskTrackingIssue: {
            /**
             * @description format은 자릿수나 글자가 맞지 않음, carrier_mismatch는 고른 택배사의 번호가 아닌 것으로 보임, duplicate는 같은 송장번호가 다른 주문에도 있음. null은 까닭을 모르는 것이다.
             * @enum {string|null}
             */
            reason: "format" | "carrier_mismatch" | "duplicate" | null;
            /**
             * @description 틀린 송장을 다시 넣어 달라고 앱이 공급처에 요청했는지를 가르는 값(TRN-ORD-22, BR-024, T277-289). 지금 연결됐는지가 아니라 그 발주를 전한 길로 정한다(x-app-dispatch-only-contract). connected_supplier는 지금 살아 있는 거래 연결로 올린 발주에서 올린 뒤에 틀린 것이라 앱이 요청한 것이고, 화면은 "공급처에 다시 넣어 달라고 요청했어요. 직접 고쳐도 돼요"를 보인다. unregistered_supplier는 앱이 요청하지 않은 공급처의 주문이다. 미가입 공급처뿐 아니라 파일로 전했거나 끊긴 연결로 올린 발주와 연결로 올리기 전에 틀린 것도 들고, 지금 연결된 공급처여도 같다. 화면은 "공급처에 확인하고 고쳐 주세요"를 보인다. seller는 직접 보낸 주문이고 화면은 "확인하고 고쳐 주세요"를 보인다. null은 모르는 것이고 화면은 요청했다고 말하지 않는다. 공급처가 가입했는지 알리는 값으로 쓰지 않는다.
             * @enum {string|null}
             */
            sentBy: "connected_supplier" | "unregistered_supplier" | "seller" | null;
            /** @description 같은 송장번호를 쓰는 다른 주문. 빈 목록은 겹치지 않은 것이고 null은 모르는 것이다. */
            duplicates: {
                /** @description 누르면 열 주문. 같은 판매자의 주문만 준다. */
                orderItemId: string;
                /** @description 판매처 주문번호 원문. null은 판매처 주문번호가 없는 주문(직접·SNS)이고 모름이 아니다. */
                orderNumber: string | null;
                /** @description 이미 판매처에 올라갔는지. null은 모르는 것이고 올라가지 않은 것으로 보지 않는다. */
                uploaded: boolean | null;
            }[] | null;
        } & (unknown & unknown & unknown);
        /** @description 연결 확인의 까닭과 바뀐 것(T277-251). */
        HomeTaskConnectionCheck: {
            /**
             * @description renamed는 판매처에서 이름이나 옵션이 바뀜, first_seen은 처음 보는 이름, sales_stopped는 판매처에서 판매를 멈춤, product_removed는 연결된 내 상품이 삭제됨. null은 까닭을 모르는 것이고, 이름이 바뀌었는지도 모르면 productName과 optionName을 함께 준다.
             * @enum {string|null}
             */
            reason: "renamed" | "first_seen" | "sales_stopped" | "product_removed" | null;
            /** @description 판매처 상품명의 전과 지금. before는 판매자가 마지막으로 연결을 확인한 때의 상품명이다. 필드가 없으면 바뀌지 않은 것이다. 앞 값을 모르면 필드를 빼지 않고 before=null로 준다. */
            productName?: components["schemas"]["HomeTaskTextChange"];
            /** @description 판매처 옵션의 전과 지금. before는 판매자가 마지막으로 연결을 확인한 때의 옵션이다. productName.before가 null이면 옵션이 바뀌지 않았어도 필수다. 화면이 판매처 상품명과 판매처 옵션을 둘 다 보이기 때문이다(R395). 그 밖에 필드가 없으면 바뀌지 않은 것이다. */
            optionName?: components["schemas"]["HomeTaskTextChange"];
            /** @description 연결됐던 내 상품과 판매 옵션의 이름. 내 상품이 삭제됐을 때만 준다. null은 모르는 것이고 화면은 줄을 숨긴다. */
            previousProduct?: {
                productName: string;
                /** @description 옵션이 없던 상품이면 빈 문자열이다. */
                optionName: string;
            } | null;
        } & (unknown & unknown & unknown & unknown);
        /** @description 바뀐 글 하나의 전과 지금(T277-251). 바뀐 것만 준다. 앞 값을 몰라 바뀌었는지 모르는 것도 준다. 앞 값을 모르면 바뀌지 않았다고 적지 않는다. */
        HomeTaskTextChange: {
            /** @description 앞 값. 판매자가 마지막으로 연결을 맞다고 확인한 때의 값이다(R395). 처음 연결한 것도 확인이다. 확인하지 않은 사이에 A에서 B, 다시 C로 바뀌었으면 A이고 바로 앞의 값 B를 주지 않는다. null은 앞 값을 모르는 것이고 화면은 화살표 없이 지금 값만 보인다. 전에 값이 없었던 것은 빈 문자열이다. */
            before: string | null;
            /** @description 지금 값. 읽었는데 지금 값이 없으면 빈 문자열이다. 읽지 못했으면 빈 글이 아니라 connectionCheck나 changes를 null로 준다. 빈 글로 주면 화면이 옵션 없음으로 틀리게 보인다. */
            now: string;
        };
        /** @description 상품과 무관한 판매처 연결 할 일의 확인된 까닭(T277-284). disconnect_scheduled는 연결 단절 예고, disconnected는 이미 끊김, access_restricted는 확인된 접속 제한, file_format_changed는 확인된 판매처 파일 양식 변경이다. 단절 예고에 날짜가 없으면 화면은 HomeTask.reason을 쓴다. */
        HomeTaskSalesChannelConnectionIssue: {
            /** @enum {string} */
            reason: "disconnect_scheduled" | "disconnected" | "access_restricted" | "file_format_changed";
            /**
             * Format: date
             * @description 판매자가 다시 연결해야 하는 것으로 확인된 연결 단절 예정일(한국 날짜). disconnect_scheduled에서만 날짜를 줄 수 있다. null은 예정일 미확인 또는 날짜 안내 대상 아님이다. 토스쇼핑의 예정일은 미확인이라 null이며, 발급 토큰의 expires_in으로 채우지 않는다.
             */
            disconnectsOn: string | null;
        } & unknown;
        /** @description 거래처 상품 할 일의 상품 연결과 바뀐 내용(T277-251, BR-021). */
        HomeTaskSupplyLink: {
            /** @description 거래 연결. 거래처 상품 operation의 경로에 넣는다. */
            connectionId: string;
            /** @description 이 할 일을 만든 상품 연결. SupplyProductLink.id와 같은 값이다. */
            linkId: string;
            /** @description 지금 수량 배수. SupplyProductLink.quantityMultiplier와 같은 값이다. 거래처 상품 바뀜에서만 준다. null은 모르는 것이며 1로 채우지 않는다. */
            quantityMultiplier?: number | null;
            /** @description 바뀐 규격이나 구성의 전과 지금. before는 판매자가 마지막으로 연결을 확인한 때의 값이다(R395). 거래처 상품 바뀜에서만 준다. null은 무엇이 바뀌었는지 모르는 것이고 화면은 줄을 숨긴다. */
            changes?: components["schemas"]["HomeTaskTextChange"][] | null;
            /**
             * Format: date-time
             * @description 끊긴 시각. SupplyProductLink.unlinkedAt과 같은 때다. 거래처 상품 연결 끊김에서만 준다. null은 모르는 것이다.
             */
            unlinkedAt?: string | null;
            /**
             * @description 끊은 쪽. seller는 나, trading_partner는 거래처다. 거래처 상품 연결 끊김에서만 준다. null은 모르는 것이며 거래처로 보지 않는다.
             * @enum {string|null}
             */
            unlinkedBy?: "seller" | "trading_partner" | null;
            /**
             * Format: date-time
             * @description 끊긴 뒤 내가 다시 요청해 아직 답을 기다리는 요청의 시각. 거래처 상품 연결 끊김에서만 준다. null은 기다리는 요청이 없는 것이고 모름이 아니다. 요청을 읽지 못했으면 supplyLink 전체를 null로 준다.
             */
            requestedAt?: string | null;
        };
        /**
         * @description R538. 같은 홈 스냅숏에서 줄의 근거가 모두 닫힌 상태. 마지막으로 닫힌 근거를 따른다.
         * @enum {string}
         */
        HomeTaskClosedState: "해결됨" | "자동해소됨";
        /** @description 전체 대상을 정규화·긴급 제외·종류별 유일 귀속한 뒤 filter/scope/category를 AND 적용해 total을 세고 페이지를 자른다. 요청 filter 생략은 응답 filter=all이며 종류 미지정일 때 total은 summary의 urgent와 remainingTodos 합이다. unrelated는 해당 무관 수의 합이다. urgent/remaining 및 종류 지정은 해당 집계와 같다. 이 처리 줄 조회는 화면 표시줄 조회와 구별한다. 순서는 긴급→열린 줄(담당중 포함)→미룸, 같은 단계는 dueAt 오름차순 NULL 마지막→처리 ID Unicode scalar 오름차순이다. 처리 줄을 페이지 사이에서 나누지 않는다. hasMore는 nextCursor!=null과 같다. partial의 빈 페이지는 확인된 0이 아니다. productId를 주면 상품 조건까지 적용한 뒤 total을 세고 페이지를 자른다. coverage와 total은 그 상품 상세의 요청 범위 전체에 대한 값이고 후속 페이지에도 같다. 미확인 근거가 그 범위에 영향을 줄 수 있으면 complete로 답하지 않는다. taskSelection도 적용한 전체 범위의 coverage와 total을 모든 쪽에 동일하게 반환한다. */
        HomeTaskPage: {
            items: components["schemas"]["HomeTask"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** Format: date-time */
            asOf: string;
            snapshot: string;
            /**
             * Format: uuid
             * @description 상품 조건을 적용했을 때만 모든 페이지에 정규화한 요청 상품 UUID를 반환한다. 빈 페이지에도 포함한다.
             */
            productId?: string;
            /** @description 이 조건을 적용한 모든 쪽에 정규화한 요청 조건을 반환한다. 빈 쪽에도 포함한다. */
            taskSelection?: components["schemas"]["HomeTaskSelection"];
            /** @description processing_target의 처리 종류가 dispatch_time_missing이고 대상이 supplier인 쪽에만 준다. 해당 할 일과 같은 homeSnapshot의 발주 시각 없음 표시줄과 같은 값이다. 해당 줄을 읽지 못했거나 빈 결과면 null이다. */
            supplierTask?: components["schemas"]["HomeTaskRow"]["supplierTask"] | null;
            /** @enum {string} */
            filter: "all" | "urgent" | "remaining_todos";
            /** @enum {string} */
            scope: "all" | "unrelated";
            category: components["schemas"]["HomeTaskCategory"] | null;
            coverage: components["schemas"]["HomeCoverage"];
            total: components["schemas"]["CountObservation"];
            /** @description 송장 입력 상세에서 미리 골라 둘 택배사(T277-227). 이 사업장이 직접 출고한 주문에 마지막으로 넣은 송장의 Tracking.carrierCode다. 공급처가 보낸 송장은 기준으로 쓰지 않는다. null은 그런 기록이 없거나 확인하지 못한 것이고 화면은 둘 다 비워 둔다. 필드가 없으면 옛 서버다. 모든 페이지에서 같다. */
            selfShipCarrierCode?: string | null;
        } & (unknown & unknown);
        /** @description 상품별 전용 일은 묶음마다 한 줄. 여러 상품에 걸친 일은 그 자체가 별도 한 줄·한 건이며 상품 전용 줄에 중복하지 않는다. id와 taskId는 snapshot 안에서만 유효하고 새 snapshot의 동일 처리 일은 target과 processingAction으로 찾는다. 상품 줄은 대표 상품 ID와 group으로 찾는다. 선택한 filter의 일만 건수와 urgent에 포함하고 0건인 줄은 반환하지 않는다. 할 일의 group 자체는 선택에 따라 바뀌지 않는다. 대표는 금액 내림차순·미상 마지막·이름순으로 정한다. 검색이 대표 아닌 상품에 맞으면 대표 선택 순서에서 첫 일치 상품을 matchedProductName에 준다. 정렬과 대표는 검색 전 snapshot 기준이다. */
        HomeTaskRow: {
            /** @description 같은 snapshot 안의 불투명 표시줄 ID */
            id: string;
            /**
             * @description supplier는 이름이 공급처인 줄(발송 기한을 넘기는 발주와 발주 시각이 없어 기다리는 주문)이고 unlinked_claim은 상품과 연결되지 않은 주문의 취소·반품·교환 줄이다. 두 값은 T277-227에서 더했다. unlinked_order는 상품과 연결되지 않은 주문의 발송 확인 줄이고 모으는 법은 unlinked_claim과 같다(T277-276).
             * @enum {string}
             */
            kind: "product" | "shared" | "unlinked_sale" | "dispatch" | "supplier" | "unlinked_claim" | "unlinked_order";
            /** @description 발주서 줄에만 제공한다. */
            dispatch?: components["schemas"]["HomeDispatchRow"];
            group: components["schemas"]["HomeTaskGroup"];
            /** @description 대표 상품명 또는 미연결 판매의 판매처 상품명 */
            displayName: string;
            representativeProductId: string | null;
            /** @description 관련 상품 수. 공유 일의 외 n개는 productCount-1 */
            productCount: number;
            /** @description 검색에 맞은 대표 아닌 상품의 이름. 그 외 null */
            matchedProductName: string | null;
            taskCount: number;
            /** @description 표시줄에 모인 할 일이 모두 닫힌 경우만 제공한다. 열린 근거가 있는 줄은 생략한다. 종료 상태는 줄 수·순서·묶음별 수·확인 여부를 바꾸지 않는다. */
            state?: components["schemas"]["HomeTaskClosedState"];
            /** @description 선택된 일 가운데 긴급이 하나라도 있음 */
            urgent: boolean;
            /** @description 공유 일 또는 미연결 판매의 해당 snapshot HomeTask.id */
            taskId?: string;
            /** @description 공유 일 또는 미연결 판매의 정본 처리 대상 */
            target?: components["schemas"]["HomeTaskTarget"];
            /** @description target과 함께 처리 일을 구분하는 안정된 동작 분류 */
            processingAction?: string;
            /** @description 미연결 판매의 판매 옵션 표시 이름. 실제 옵션 표기가 비었을 때만 빈 문자열 */
            optionName?: string;
            /** @description 최초 snapshot의 대표 상품 최근 30일 판매 금액. 미확인은 null이며 확인된 0과 다르다. T277-95 제공 전에는 확인된 0도 포함해 모든 줄을 null로 둔다. */
            sortRevenue: components["schemas"]["Money"] | null;
            /** @description 배지 재료(R371). 필드가 없으면 옛 서버이거나 배지가 없는 줄(kind가 dispatch 또는 supplier)이다. null은 재료를 확인하지 못한 것이다. */
            badge?: components["schemas"]["HomeTaskBadge"] | null;
            /** @description unlinked_claim과 unlinked_order 줄의 연결 줄. 같은 값의 listing을 가진 HomeTask가 이 줄에 모인 할 일이다. */
            listing?: components["schemas"]["HomeTaskListing"];
            /** @description supplier 줄의 문구 재료. displayName도 같은 공급처 이름이다. */
            supplierTask?: {
                /** @enum {string} */
                taskKind: "dispatch_after_due" | "dispatch_time_missing";
                supplierId: string;
                supplierName: string;
                /** @description 발송 기한을 넘기는 주문 수 또는 발주 시각이 없어 기다리는 주문 수. */
                orderCount: number;
                /**
                 * Format: date-time
                 * @description 다음 발주 시각. 발주 시각이 없는 줄은 null이다.
                 */
                scheduledAt: string | null;
                /** @description 그 주문들의 가장 이른 발송 기한. 기다리는 주문에 아는 기한이 없으면(직접·SNS 주문이거나 모름) null이다. 이 줄의 문구에는 기한이 없어 값으로 가르지 않는다. */
                earliestDeadline: components["schemas"]["DispatchDeadline"] | null;
            } & unknown;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 목록에는 최대 5000개의 Batch.lines를 싣지 않는다. 펼침은 getBatch를 현재 권한으로 조회한다. 예정 시각은 저장값이며 다음 일정을 계산하지 않는다. */
        HomeDispatchRow: {
            id: string;
            supplierId: string;
            supplierName: string;
            /** Format: date-time */
            scheduledAt: string;
            /** Format: date-time */
            deliveredAt: string | null;
            /**
             * @description 차수 생성 때 고정된 mode_snapshot의 실효 구분. 확인하지 못하면 null이다.
             * @enum {string|null}
             */
            mode: "review" | "automatic" | null;
            /**
             * @description manual은 파일로 직접 전달한다. self는 이 목록에 없다.
             * @enum {string}
             */
            route: "trade_link" | "manual" | "unknown";
            /** @description 현재 공급자는 전달 경로와 관계없이 null. null이면 빼기를 제공하지 않으며 구형 file_downloaded_at은 쓰지 않는다. 실제 수령 기록은 T277-188에서 연동한다. */
            fileReceived: boolean | null;
            /** @description 저장된 예정일 다음 날부터 한국 달력 날짜 차이. 예정일 이전이나 확인 불가는 null이다. 미래 발주 파일 수령일 기준은 저장 계약 이후 추가한다. */
            daysOverdue: number | null;
            /** @enum {string} */
            group: "overdue" | "today" | "automatic" | "future" | "sent_today" | "unknown_route";
            /** @description 제외·전달 전 취소를 뺀 포함 상품주문의 고유 수 */
            includedOrderCount: number;
            dispatchAttention?: components["schemas"]["DispatchAttention"];
            productPreview: components["schemas"]["HomeDispatchProductPreview"] | null;
        } & unknown;
        /** @description 세 상품 이하면 전부, 네 상품 이상이면 상위 두 상품과 나머지 상품·주문 수. 같은 상품 옵션은 합치고 주문 수 내림차순, 같은 수는 이름순. 제외 주문을 빼고 상품주문을 세며 줄의 주문 합은 발주서 포함 주문 수와 같다. */
        HomeDispatchProductPreview: {
            products: {
                productId: string;
                name: string;
                orderCount: number;
            }[];
            remainingProductCount: number;
            remainingOrderCount: number;
        } & unknown;
        /** @description 표시줄 하나의 배지 재료(R371). 고른 칸에 드는 그 줄의 할 일만 보고 급한 것, 기한이 이른 것(기한이 없으면 뒤, 날짜만 알면 그날 끝), HomeTaskBadgeKind 순으로 하나를 고른다. 전체 건수는 HomeTaskRow.taskCount다. */
        HomeTaskBadge: {
            /** @description 고른 칸에 드는 이 줄의 할 일 가운데 고른 하나의 종류. */
            kind: components["schemas"]["HomeTaskBadgeKind"];
            /** @description 고른 칸에 드는 이 줄의 할 일이 배지 이름으로 둘 이상이면 true. 화면이 이름 뒤에 "외"를 붙이는 재료다. */
            multipleKinds: boolean;
            /** @description 고른 할 일의 기한. null의 뜻은 HomeTask.deadline과 같고 화면은 이름과 건수만 적는다. */
            deadline: components["schemas"]["HomeTaskDeadline"] | null;
            /** @description 고른 할 일이 취소·반품·교환일 때만 준다. */
            claim?: components["schemas"]["HomeTaskClaim"];
            /** @description 고른 할 일이 안전재고 부족일 때만 주는 추천 발주 수량. 모르면 null이다. 줄에 할 일이 한 건일 때만 화면이 쓴다. */
            recommendedOrderQuantity?: number | null;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description total은 접힘 이전 표시줄 수, groupCounts는 접힌 발주서를 포함한 묶음별 할 일 건수다. 검색 없는 complete에서 모든 표시된 페이지의 taskCount 합에 접힌 발주서 장 수와 해당 상품과 무관한 일 수를 더하면 해당 칸 숫자와 같다. 펼치면 발주서가 items에 포함되므로 접힌 장 수를 다시 더하지 않는다. 선택한 일로만 줄과 건수·긴급 여부를 만들고 0건인 줄과 묶음은 반환하지 않는다. 묶음 순서→선택된 일의 긴급 먼저→대표 최근 30일 판매 금액 내림차순(미상 마지막)→NFC 이름의 Unicode scalar 순→안정 ID 순으로 최초 snapshot에서 고정한다. 줄을 나눠 페이지하지 않는다. cursor는 seller·권한·snapshot·view·정규화 검색과 숫자 조건에 묶고 hasMore는 nextCursor 존재와 같다. taskCoverage가 미확인이면 total과 groupCounts는 미확인이며 기존 확인된 줄은 읽을 수 있다. */
        HomeTaskRowPage: {
            /** @constant */
            view: "rows";
            items: components["schemas"]["HomeTaskRow"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** Format: date-time */
            asOf: string;
            snapshot: string;
            /** @enum {string} */
            filter: "all" | "urgent" | "remaining_todos";
            coverage: components["schemas"]["HomeCoverage"];
            total: components["schemas"]["CountObservation"];
            /** @description 선택·검색·선택 발주서를 반영한 접힘 요약. 미확인은 null이며 0으로 표시하지 않는다. */
            dispatchFold: components["schemas"]["HomeDispatchFold"] | null;
            /** @description 확인 완료면 0건 묶음을 제외한 건수 객체, 확인 전에는 null이다. */
            groupCounts: components["schemas"]["HomeTaskGroupCounts"] | null;
        } & unknown;
        /** @description 예정 시각순 세 줄 뒤를 접되 나머지가 한 장이면 접지 않는다. 선택 줄과 검색에 맞은 줄은 접지 않는다. 필터와 검색을 적용한 전체 집합에서 페이지 절단 전에 산출한다. 이 숫자는 상품주문이 아닌 발주서 장 수다. */
        HomeDispatchFold: {
            foldedBatchCount: number;
            overdueBatchCount: number;
            /** Format: date-time */
            earliestScheduledAt: string | null;
            sameScheduledAt: boolean | null;
            hasUrgent: boolean | null;
        } & unknown;
        /** @description 선택한 숫자와 검색 조건에 드는 1건 이상인 묶음별 할 일 건수. 전체 페이지 절단 전에 세고 모든 페이지에서 같으며 무관한 일은 포함하지 않는다. 0건인 묶음은 속성을 제공하지 않는다. 확인 완료 후 해당 묶음이 모두 0이면 빈 객체다. */
        HomeTaskGroupCounts: {
            shipping_deadline?: components["schemas"]["CountObservation"];
            pending_dispatch?: components["schemas"]["CountObservation"];
            stock_claim?: components["schemas"]["CountObservation"];
            connection_inventory?: components["schemas"]["CountObservation"];
            other?: components["schemas"]["CountObservation"];
        };
        /** @description 저장된 예정 시각과 발송 시각에 따라 밀림·오늘·자동·미래·오늘 보냄·경로 미확인을 제공한다. 상품 미리보기는 같은 snapshot의 발주 줄을 이용한다. 페이지 배열에서 전체 합계를 계산하지 않는다. */
        HomeDispatchPage: {
            items: components["schemas"]["HomeDispatchRow"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** Format: date-time */
            asOf: string;
            snapshot: string;
            coverage: components["schemas"]["HomeCoverage"];
            pendingDispatch: components["schemas"]["HomePendingDispatchSummary"];
            /** @description 발주 요약의 "이번 발주에서 빠진 주문"(T277-227, R381). 필드가 없으면 옛 서버다. 확인하지 못한 것은 state=uncollected이고 빠진 주문이 없는 것은 state=known과 0건이다. 발주서 줄이 아니라 요약 전체의 값이라 같은 snapshot의 모든 페이지에서 같다. */
            excludedOrders?: components["schemas"]["HomeExcludedOrders"];
            /** @description 공급처 전체에서 가장 이른 다음 발주(T277-251). 발주 요약에 보낼 것도 저절로 나갈 것도 없을 때 "다음 발주"로 보인다. 필드가 없으면 옛 서버다. scheduled는 모든 공급처의 일정을 확인한 가장 이른 시각, none은 모든 공급처를 확인했고 예정이 없음, unknown은 일부 공급처라도 일정을 모름이다. 확인한 공급처의 시각만으로 scheduled를 주지 않는다. 요약 전체의 값이라 같은 snapshot의 모든 페이지에서 같고 asOf는 페이지의 asOf와 같다. */
            nextDispatch?: components["schemas"]["NextDispatch"];
        };
        /** @description 오늘까지 나갔어야 하는데 나가지 않는 주문(R381). 무엇을 세는지는 API.md §21 "이번 발주에서 빠진 주문"이 원본이다. items의 orderCount 합과 omittedOrderCount를 더하면 orderCount와 같다. */
        HomeExcludedOrders: {
            /**
             * @description known은 빠진 주문을 모두 확인함, uncollected는 확인하지 못함이다. 일부만 확인한 수를 known으로 주지 않는다.
             * @enum {string}
             */
            state: "known" | "uncollected";
            /** @description 빠진 상품주문의 고유 수. 0은 확인된 0건이고 null은 모르는 것이다. */
            orderCount: number | null;
            /** @description 까닭의 순서, 같으면 주문이 많은 순, 이름순으로 준다. null은 모르는 것이고 빈 목록은 확인된 없음이다. */
            items: components["schemas"]["HomeExcludedOrderRow"][] | null;
            /** @description 100줄을 넘어 items에 싣지 못한 주문 수. 모두 실었으면 0이다. */
            omittedOrderCount: number | null;
        } & (unknown & unknown & unknown & unknown);
        /** @description 상품(연결되지 않았으면 판매처 상품의 연결 줄)과 까닭이 같은 주문을 모은 한 줄. 양식 필수 칸이면 빠진 칸까지 같아야 한 줄이다. 공급처와 주문번호, 수취인 정보는 넣지 않는다. */
        HomeExcludedOrderRow: {
            /** @description 상품명. 상품과 연결되지 않은 주문은 판매처 상품명이다. */
            displayName: string;
            /** @description 연결된 내 상품. 연결되지 않은 주문은 null이고 짐작해 넣지 않는다. */
            productId: string | null;
            reason: components["schemas"]["HomeExcludedReason"];
            /** @description 이 줄의 주문 수. 할 일 수가 아니다. */
            orderCount: number;
            /** @description 양식에서 비어 있는 필수 칸의 이름. reason=template_required_empty에서만 필수다. 머리글이 빈 칸은 "열 {position}"으로 주고, 머리글이 같은 칸이 둘 이상이면 이름을 한 번만 준다. 이름의 길이는 양식 계약이 정하지 않아 여기서도 막지 않는다. 칸의 값과 판매처에서 온 값은 넣지 않는다. */
            missingColumnNames?: string[];
            /**
             * @description available은 누르면 갈 할 일이 있음, none은 갈 할 일이 없음(끝난 주문 등), uncollected는 그 할 일을 이번에 읽지 못해 누를 수 없음이다.
             * @enum {string}
             */
            taskState: "available" | "none" | "uncollected";
            /** @description 누르면 펼칠 할 일. 같은 snapshot의 HomeTask.id다. 이 줄의 주문을 막는 할 일이 여럿이면 줄의 배지와 같은 순서로 첫 것이다. */
            taskId: string | null;
        } & (unknown & unknown & unknown & unknown & unknown);
        /**
         * @description 발주에서 빠진 까닭(R381). COPY "빠진 까닭"의 문구 하나와 1대1이다. 적힌 차례가 세는 순서이고 한 주문은 앞의 것 하나로만 센다. 클레임 보류는 취소 요청(cancel_requested)과 교환 재발송의 클레임 확인 필요(exchange_check)로 나눴고 세는 순서는 같다. ship_check는 이미 보냈는지 확인해야 하는 주문, recipient_unavailable은 받는 사람 정보를 가져오지 못했거나 가져오는 중인 주문이다(T277-276). quantity_unknown은 상품은 연결됐는데 연결한 수량을 확인하지 못한 주문이다(R478). mapping_required 다음이고 missing_supplier 앞이다. 연결을 다시 확인해야 하는 줄이면 mapping_required로 센다. 어느 문구가 어느 값인지는 x-home-v2-contract.excludedOrders가 원본이다. BatchLine.exclusionReason과는 다른 목록이다.
         * @enum {string}
         */
        HomeExcludedReason: "marketplace_canceled" | "marketplace_shipped" | "cancel_requested" | "exchange_check" | "ship_check" | "recipient_unavailable" | "mapping_required" | "quantity_unknown" | "missing_supplier" | "supply_connection_removed" | "supply_product_changed" | "supply_out_of_stock" | "template_required_empty" | "recheck_failed";
        /** @description 501줄 이상이면 앞 500줄만 반환하고 partial이다. 부분 확인·R203·R297은 확인할 수 없는 줄이나 수를 만들지 않는다. 합계를 제공하지 않는다. */
        HomeProductDispatches: {
            snapshot: string;
            /** Format: date-time */
            snapshotAsOf: string;
            /**
             * Format: date-time
             * @description 현재 공급처와 수량을 읽은 시각. 최초 snapshot 시각과 다를 수 있다.
             */
            valueAsOf: string;
            /** @description snapshot에 있으면 고정 상품명, 해당 상품이 snapshot에 없으면 현재 상품명. */
            productName: string;
            coverage: components["schemas"]["HomeCoverage"];
            items: components["schemas"]["HomeProductDispatchRow"][];
        } & unknown;
        /** @description 같은 발주서와 판매 옵션의 고유 상품주문을 한 줄로 합한다. 순서는 묶음, 예정 시각, 발주서 ID, 판매 옵션 ID 순이다. 공급처와 수량은 순서에 영향을 주지 않는다. */
        HomeProductDispatchRow: {
            batchId: string;
            salesOptionId: string;
            /** @description 현재 판매 옵션 이름. 정렬 기준이 아니다. */
            salesOptionName: string;
            supplierId: string;
            supplierName: string;
            /** Format: date-time */
            scheduledAt: string;
            /** Format: date-time */
            deliveredAt: string | null;
            /** @enum {string|null} */
            mode: "review" | "automatic" | null;
            /** @enum {string} */
            route: "trade_link" | "manual" | "unknown";
            /** @enum {string} */
            group: "overdue" | "today" | "automatic" | "sent_today" | "unknown_route";
            orderCount: number;
            /** @description 내 판매 옵션 수량의 합(R466). 더한 주문 가운데 하나라도 수량을 모르면 null이고 화면은 "수량 확인 못 함"을 보인다(R478). 원본 줄이 없거나 수량을 모르는 줄이 든 것이며 전체 coverage는 partial이다. 확정 전 줄과 확정할 때 제외된 줄은 모름이 아니라 주문의 연결로 읽는다(x-quantity-unit-contract.reading.lineCases). 배수를 저장하기 전(T277-321)에는 현재 po_lines.quantity 합이고 그때는 배수가 모두 1이라 같은 수다. */
            quantity: number | null;
        };
        /** @description 페이지 절단 전 동일 상품 집합에서 상품별 Revenue를 계산하고 totals를 집계한다. totals는 현재 페이지 합이 아니며 모든 페이지에서 같다. 처음 표시한 기간의 행·합계와 asOf를 salesSnapshot에 고정하며 후속 페이지도 유지한다. 행/합계 period=페이지 period, Revenue.asOf는 최초 집계 경계이며 homeSnapshot의 현재 표시 매출·수집 시각과 구별한다. 최초 asOf+900초 비연장과 만료 기록 expires_at+24시간의410/그 뒤400 및 같은 필터 첫 페이지 재조회는 ProductSalesSnapshot 설명을 따른다. 금액은 확인된 부분 합·null·0을 보존하며 unknownAmountCount/missingCostSaleCount·coverage/stale를 함께 읽는다. 공급가 차감은 전체 salesAmount에서 일부 비용을 빼지 않고 유효 수치 공급가와 판매 금액이 확인된 같은 판매 부분집합의 차액이다. 미연결 판매/목록 밖 상품을 임의 귀속하지 않아 Dashboard.revenue 전체 총계와 다를 수 있다. q/선택 상품/homeFilter/가운데 페이지는 이 전체 범위를 바꾸지 않는다. */
        HomeProductSalesPage: {
            items: components["schemas"]["HomeProductSalesRow"][];
            nextCursor: string | null;
            hasMore: boolean;
            /** Format: date-time */
            asOf: string;
            snapshot: string;
            /** @constant */
            scope: "visible_products";
            period: components["schemas"]["Period"];
            /** @enum {string} */
            sort: "urgent_first" | "registered" | "work_priority";
            workSort?: components["schemas"]["ProductWorkSort"];
            /** @description 현재 권한/활성 조건을 적용한 전체 고유 상품 수. 판매자료 coverage와 별개인 상품 모집단 확인 수이며 페이지 수/판매 수가 아니다. 상품 집합 자체가 미확인이면 null이다. */
            productCount: components["schemas"]["CountObservation"];
            coverage: components["schemas"]["HomeCoverage"];
            totals: components["schemas"]["Revenue"] | null;
        } & (unknown & unknown);
        /** @description 동일 현재 상품 집합의 상품당 한 행. revenue는 같은 상품·기간을 요청한 기존 getProduct.revenue와 같은 계산이다. coverage는 판매 자료 모집단 수집 범위이며 금액 필드 확인 여부와 별개다. complete라도 unknownAmountCount 또는 missingCostSaleCount가 있으면 해당 금액은 부분 확인이다. partial은 관측한 부분만, uncollected는 revenue=null이다. lastCheckedAt은 기존 Product.lastCheckedAt의 실제 확인 시각이며 응답 평가시각으로 채우지 않는다. 오너가 확정한 홈 v2의 옵션 수와 판매처 열은 선택 필드 salesOptionCount와 salesChannels로 준다. 두 값을 몰라도 판매 금액은 그대로 준다. */
        HomeProductSalesRow: {
            productId: string;
            productName: string;
            coverage: components["schemas"]["HomeCoverage"];
            revenue: components["schemas"]["Revenue"] | null;
            /** Format: date-time */
            lastCheckedAt: string | null;
            /** @description work_priority 응답에서 필수인 기존 고정30일 정렬 근거. 표시 revenue.period와 독립이며 페이지 workSort.period와 같다. */
            workSortRevenue?: components["schemas"]["Revenue"];
            /** @description 이 상품의 판매 옵션 수(T277-227). Product.optionCount와 같은 수다. 필드가 없으면 옛 서버, null은 모름, 0은 확인된 0개다. */
            salesOptionCount?: number | null;
            /** @description 지금 이 상품을 파는 판매처(T277-227). 필드가 없으면 옛 서버, null은 모름, 빈 목록은 확인된 없음이다. 이름의 NFC Unicode scalar 순, 같으면 salesSourceId 순이다. */
            salesChannels?: components["schemas"]["HomeSalesChannel"][] | null;
        } & unknown;
        /** @description 송장 입력의 원문. 띄어쓰기·하이픈(-)을 제거하고 영문 대소문자를 무시한 뒤 허용 문자로 된 여덟 글자 전체가 전달된 대상 줄 번호와 일치해야 한다. 모양 또는 귀속이 틀리면 발주 번호 칸 오류로 처리한다. */
        PurchaseOrderLineNumberInput: string;
        /** @description 검증과 등록 분리. 통과 행만 선택해 반영한다. 원본과 검증 스냅샷을 동일 업로드 ID로 고정한다. */
        Import: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            kind: "orders" | "products" | "tracking";
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            fileId: string;
            /** @enum {string} */
            state: "검증중" | "검증완료" | "반영중" | "반영완료" | "일부반영" | "실패";
            validRowCount: number;
            invalidRowCount: number;
            ignoredColumns: string[];
            rows: components["schemas"]["ImportRow"][];
        };
        ImportRow: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            rowId: string;
            rowNumber: number;
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            state: "통과" | "확인필요" | "반영됨";
            intakeId: string | null;
            errors: components["schemas"]["FieldError"][];
            values: components["schemas"]["ImportRowValues"];
            /** @description 이 줄을 지금 반영하면 보낼 내 판매 옵션 수량(R478, T277-322). 연결되지 않은 줄이면 판매처 주문 수량과 같다. null은 연결됐는데 배수를 읽지 못한 것이고 화면은 "수량 확인 못 함(판매처 주문 {listingQuantity}개)"를 보인다. 주문 엑셀(kind=orders)이고 values.quantity가 1 이상의 정수일 때만 준다. 그런데도 필드가 없으면 옛 서버다. */
            optionQuantity?: number | null;
            /** @description 판매처 주문 수량. null은 이 화면에서나 파일에서 내 상품을 바로 고른 줄이라 판매처 주문 수량이 없는 것이고 모름이 아니다. 보이는 규칙은 OrderItem.listingQuantity와 같다. */
            listingQuantity?: number | null;
            /** @description 상품을 연결하거나 내 상품을 바로 골라 보낼 개수가 바뀐 줄의 바꾸기 전 optionQuantity(R478). 화면은 줄 아래에 "보낼 개수가 {quantityChangedFrom}개에서 {optionQuantity}개로 바뀌었어요. 확인해 주세요"를 보인다. 필드가 없으면 그렇게 바뀐 적이 없거나, 바꾸기 전이나 지금의 수를 모르거나, 판매자가 그 뒤에 수량 칸을 직접 고친 것이다. */
            quantityChangedFrom?: number;
        } & (unknown & unknown & unknown);
        /** @description 행의 입력 값. 형식 오류는 fieldErrors로 보존하고 등록 필수 값을 느슨하게 만들지 않는다. 대상 kind별 허용 칸만 서버 검증. 원문은 일반 로그에 없음. */
        ImportRowValues: {
            productId?: string | null;
            salesOptionId?: string | null;
            salesChannel?: string | null;
            quantity?: number | null;
            recipient?: components["schemas"]["RecipientDraft"] | null;
            paymentConfirmed?: boolean | null;
            orderedAt?: string | null;
            saleAmount?: components["schemas"]["Money"] | null;
            carrierCode?: string | null;
            trackingNumber?: string | null;
            /** @description kind=tracking의 미가입 공급처 발주 번호 칸. 번호가 없는 줄은 null이며 검증 오류가 붙는다. 반영할 때는 현재 전달 줄에 일치한 번호만 쓴다. 그 밖의 kind와 값을 읽을 수 없는 옛 서버에서는 생략한다. */
            purchaseOrderLineNumber?: components["schemas"]["PurchaseOrderLineNumberInput"] | null;
            externalOrderId?: string | null;
            externalOrderProductId?: string | null;
            productName?: string | null;
            optionText?: string | null;
        };
        /** @description 초안은 누락/잘못된 입력을 보존한다. 등록 검증은 Recipient로 별도 수행하며 API가 임의 값을 채우지 않는다. */
        RecipientDraft: {
            name?: string | null;
            phone?: string | null;
            postalCode?: string | null;
            address1?: string | null;
            address2?: string | null;
        };
        /** @description 200은 행별 접수 결과이며 판매처 발송 완료가 아니다. 각 행 내부 원자적, 행 사이 부분 성공. 같은 키 재전송은 최초 행별 결과 전체 재현. */
        RowReceipt: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            receiptId: string;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            acceptedAt: string;
            results: components["schemas"]["RowResult"][];
        };
        RowResult: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            rowId: string;
            /** @enum {string} */
            outcome: "accepted" | "duplicate" | "rejected";
            revision: number | null;
            code: ("BAD_REQUEST" | "IDEMPOTENCY_KEY_REQUIRED" | "INVALID_CURSOR" | "UNAUTHENTICATED" | "DEVICE_TOKEN_INVALID" | "OTP_INVALID" | "CALLBACK_AUTH_INVALID" | "OWNER_REQUIRED" | "SCOPE_FORBIDDEN" | "DEVICE_REVOKED" | "CSRF_INVALID" | "RECOVERY_EPOCH_MISMATCH" | "NOT_FOUND" | "IDEMPOTENCY_KEY_REUSED" | "INVALID_TRANSITION" | "ACTIVE_BATCH_CONFLICT" | "TRACKING_DUPLICATE" | "CLAIM_OPEN" | "ORDER_CANCELED" | "PREFLIGHT_FAILED" | "EXTERNAL_RESULT_UNKNOWN" | "RETRY_NOT_SAFE" | "CAUSE_NOT_RESOLVED" | "ROW_LOCKED" | "DEVICE_REPLACEMENT_REQUIRED" | "DEVICE_REPLACEMENT_PENDING" | "PAIRING_CODE_USED" | "LEASE_LOST" | "SEQUENCE_CONFLICT" | "TASK_ALREADY_CLAIMED" | "AI_PROPOSAL_CONFLICT" | "POLICY_UNRESOLVED" | "FILE_NOT_READY" | "EXCHANGE_DUPLICATE_SUSPECTED" | "BUSINESS_WINDOW_CLOSED" | "BUDGET_EXHAUSTED" | "LINK_EXPIRED" | "PAIRING_CODE_EXPIRED" | "CHALLENGE_EXPIRED" | "TASK_EXPIRED" | "FILE_EXPIRED" | "CURSOR_EXPIRED" | "NOT_AFTER_EXCEEDED" | "VERSION_CONFLICT" | "PAYLOAD_TOO_LARGE" | "FILE_TYPE_UNSUPPORTED" | "VALIDATION_FAILED" | "TRACKING_INVALID" | "PHOTO_REQUIRED" | "MAPPING_INCOMPLETE" | "PROCEDURE_SIGNATURE_INVALID" | "NORMALIZATION_INVALID" | "PII_NOT_REDACTED" | "AI_RESULT_INVALID" | "CAPABILITY_UNAVAILABLE" | "RUNTIME_SIGNATURE_INVALID" | "RUNNER_UPDATE_REQUIRED" | "PRECONDITION_REQUIRED" | "RATE_LIMITED" | "OTP_RATE_LIMITED" | "CLAIM_REFRESH_COOLDOWN" | "TEMPORARILY_UNAVAILABLE" | "CONTROL_LEDGER_UNAVAILABLE" | "SERVER_RECOVERY_IN_PROGRESS") | null;
            errors: components["schemas"]["FieldError"][];
        } & unknown;
    };
    responses: {
        /** @description 400 오류: BAD_REQUEST, IDEMPOTENCY_KEY_REQUIRED, INVALID_CURSOR, KAKAO_CALLBACK_INVALID, KAKAO_LOGIN_CANCELED */
        Error400: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 401 오류: UNAUTHENTICATED, DEVICE_TOKEN_INVALID, OTP_INVALID, CALLBACK_AUTH_INVALID, KAKAO_ID_TOKEN_INVALID, SIGNUP_SESSION_INVALID, CONSENT_SESSION_INVALID */
        Error401: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 403 오류: OWNER_REQUIRED, SCOPE_FORBIDDEN, DEVICE_REVOKED, CSRF_INVALID, RECOVERY_EPOCH_MISMATCH, ACCOUNT_CLOSURE_PENDING, CONSENT_REPLAY_ONLY, KAKAO_LINK_UNCONFIRMED, RECONSENT_REQUIRED */
        Error403: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 404 오류: NOT_FOUND */
        Error404: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 410 오류: LINK_EXPIRED, PAIRING_CODE_EXPIRED, CHALLENGE_EXPIRED, TASK_EXPIRED, FILE_EXPIRED, CURSOR_EXPIRED, NOT_AFTER_EXCEEDED */
        Error410: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 429 오류: RATE_LIMITED, OTP_RATE_LIMITED, CLAIM_REFRESH_COOLDOWN */
        Error429: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                /** @description 초 단위 재시도 가능 시점. 외부 쓰기 재실행 허가는 아님. CLAIM_REFRESH_COOLDOWN이면 본문 retryAfterSeconds와 같은 1 이상의 값이다. */
                "Retry-After"?: number;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 503 오류: TEMPORARILY_UNAVAILABLE, CONTROL_LEDGER_UNAVAILABLE, SERVER_RECOVERY_IN_PROGRESS */
        Error503: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 409 오류: TRADE_CONNECTION_REVOKED, TRADE_CONNECTION_REVOKED_AFTER_EFFECT, TRADE_INVITATION_SELF, TRADE_ALREADY_CONNECTED, IDEMPOTENCY_KEY_REUSED, INVALID_TRANSITION, ACTIVE_BATCH_CONFLICT, TRACKING_DUPLICATE, CLAIM_OPEN, ORDER_CANCELED, PREFLIGHT_FAILED, EXTERNAL_RESULT_UNKNOWN, RETRY_NOT_SAFE, CAUSE_NOT_RESOLVED, ROW_LOCKED, DEVICE_REPLACEMENT_REQUIRED, DEVICE_REPLACEMENT_PENDING, PAIRING_CODE_USED, LEASE_LOST, SEQUENCE_CONFLICT, TASK_ALREADY_CLAIMED, AI_PROPOSAL_CONFLICT, POLICY_UNRESOLVED, FILE_NOT_READY, EXCHANGE_DUPLICATE_SUSPECTED, BUSINESS_WINDOW_CLOSED, BUDGET_EXHAUSTED, CONSENT_VERSION_CONFLICT, CONSENT_SUBMISSION_PENDING, JOB_INPUT_REVISION_MISMATCH, ORDER_FORM_SELECTION_CHANGED */
        Error409: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 412 오류: VERSION_CONFLICT */
        Error412: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 422 오류: VALIDATION_FAILED, TRACKING_INVALID, PHOTO_REQUIRED, PHOTO_PIXEL_LIMIT_EXCEEDED, MAPPING_INCOMPLETE, PROCEDURE_SIGNATURE_INVALID, NORMALIZATION_INVALID, PII_NOT_REDACTED, AI_RESULT_INVALID, CAPABILITY_UNAVAILABLE, RUNTIME_SIGNATURE_INVALID, SIGNUP_CONSENT_REQUIRED, BUSINESS_WINDOW_START_EQUALS_END, RECONSENT_CONSENT_REQUIRED, BUSINESS_NAME_REQUIRED */
        Error422: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 428 오류: PRECONDITION_REQUIRED */
        Error428: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
    };
    parameters: {
        /** @description R146/R147 getHomeSummary 또는 homeFilter 상품 응답의 불투명 token. 첫 요청의 처리 줄·차수·상품 집합과 정렬 순서를 고정한다. 공급처 이름과 예외 상태는 조회 시점의 현재 값이다. 어떤 줄이 있는지, 순서, 개수는 스냅숏에 고정한다. 같은 token으로 cursor 없이 임의 from/to의 listProducts를 읽으면 표시 매출과 ProductPage.asOf는 요청 시점의 현재 읽기이며 최초 MVCC/asOf로 소급하지 않는다. homeSelection.asOf와 작업/차수의 기준은 최초 시각이다. 상품 요청은 homeFilter와 함께만 허용하며 단독은400 BAD_REQUEST. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사하고 범위·token/cursor/기존 cursor 조건 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초에 만료되며 조회·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. R153의 SCR-05와 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존 시간·PII/원문/일반 로그 규범은 바꾸지 않는다. */
        HomeSnapshot: string;
        /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
        Cursor: string;
        Limit: number;
        /** @description 기간 시작(포함). to와 함께 지정. 생략은 KST 오늘 포함 최근 30일. */
        From: string;
        /** @description 기간 끝(미포함). from과 함께 지정. */
        To: string;
        /** @description R146/R147 판매 읽기 전용 불투명 token. homeSnapshot/연결 필요 token과 별도 이름 공간이다. 처음 표시한 기간의 상품·결제/클레임·유효 공급가·정렬·행·합계·asOf를 고정한다. from/to는 함께 지정한 UTC Z의 from<to 구간이며 생략은 첫 asOf의 KST 오늘 포함30일이다. 후속 기간 생략은 고정 기간을 유지하고 다른 기간/정렬·현재 인가와 활성·연결·수집 범위·token/cursor 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초 만료이며 요청·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor 보존 시간·PII/일반 로그 규범은 바꾸지 않는다. */
        ProductSalesSnapshot: string;
        /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
        IdempotencyKey: string;
        /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
        ExpectedRevision: string & unknown;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listProducts: {
        parameters: {
            query?: {
                /** @description DEC-039 단일 조건. today_dispatch는 이름은 호환을 위해 유지하지만 아직 안 보낸 예정일 오늘 이하 발주의 상품만 포함한다. 밀림→오늘 보낼 발주→자동 묶음, 묶음 안 이름순이며 중복 상품은 앞 묶음에 한 번만 나온다. q·기존 상품 필터와 AND 적용한다. 보관 상품도 포함한다. */
                homeFilter?: components["schemas"]["HomeFilter"];
                /** @description R146/R147 getHomeSummary 또는 homeFilter 상품 응답의 불투명 token. 첫 요청의 처리 줄·차수·상품 집합과 정렬 순서를 고정한다. 공급처 이름과 예외 상태는 조회 시점의 현재 값이다. 어떤 줄이 있는지, 순서, 개수는 스냅숏에 고정한다. 같은 token으로 cursor 없이 임의 from/to의 listProducts를 읽으면 표시 매출과 ProductPage.asOf는 요청 시점의 현재 읽기이며 최초 MVCC/asOf로 소급하지 않는다. homeSelection.asOf와 작업/차수의 기준은 최초 시각이다. 상품 요청은 homeFilter와 함께만 허용하며 단독은400 BAD_REQUEST. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사하고 범위·token/cursor/기존 cursor 조건 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초에 만료되며 조회·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. R153의 SCR-05와 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존 시간·PII/원문/일반 로그 규범은 바꾸지 않는다. */
                homeSnapshot?: components["parameters"]["HomeSnapshot"];
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                /** @description 기간 시작(포함). to와 함께 지정. 생략은 KST 오늘 포함 최근 30일. */
                from?: components["parameters"]["From"];
                /** @description 기간 끝(미포함). from과 함께 지정. */
                to?: components["parameters"]["To"];
                /** @description 현재 seller의 상품명만 검색. 앞뒤 공백 제거→NFC→Unicode 기본 소문자 변환 뒤 리터럴 부분 문자열 비교. 와일드카드·정규식 없음. 빈 정규화 결과400 BAD_REQUEST. 주문 검색과는 listOrders q로 별도 페이지를 읽는다. */
                q?: string;
                salesChannel?: string;
                groupBy?: "product" | "supplier";
                /** @description 기존 생략/urgent_first의 긴급 우선·등록 시각·id 안정 정렬과 registered의 등록 시각·id 정렬은 유지한다. work_priority만 DEC-038 긴급→할 일 있음→나머지, 각 묶음 최근30일 확인 판매 금액 내림차순→이름→id 오름차순, 전액 미상은 묶음 끝 이름→id를 선택한다. 이름은 NFC Unicode scalar 순서, 부분 금액은 확인 합과 미확인 건수 보존. 표시 from/to와 정렬30일을 혼용하지 않는다. ProductPage.workSort와 x-work-read-contract 참조. */
                sort?: "urgent_first" | "registered" | "work_priority";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductPage"];
                };
            };
            /** @description BAD_REQUEST 입력 오류는 유지한다. R163 일반 상품 cursor와 홈에 결합한 상품 cursor의 범위 불일치 또는 expires_at+24시간 뒤 발급 여부 확인 불가는400 INVALID_CURSOR다. token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 현재 인증/인가401/403을 우선 적용한다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description R163 일반 상품 cursor와 R146 홈에 결합한 상품 cursor는 각 최초 DB asOf+900초에 만료되고 요청·페이지로 연장되지 않는다. expires_at+24시간까지 범위가 같은 기록으로 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 확인 불가는400 INVALID_CURSOR다. token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 두 snapshot의 payload·수명·정리는 독립이다. */
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getProduct: {
        parameters: {
            query?: {
                /** @description 기간 시작(포함). to와 함께 지정. 생략은 KST 오늘 포함 최근 30일. */
                from?: components["parameters"]["From"];
                /** @description 기간 끝(미포함). from과 함께 지정. */
                to?: components["parameters"]["To"];
            };
            header?: never;
            path: {
                productId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getDashboard: {
        parameters: {
            query?: {
                /** @description 기간 시작(포함). to와 함께 지정. 생략은 KST 오늘 포함 최근 30일. */
                from?: components["parameters"]["From"];
                /** @description 기간 끝(미포함). from과 함께 지정. */
                to?: components["parameters"]["To"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Dashboard"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listOrders: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                /** @description SCR-02·DEC-051·R512. 주문번호(externalOrderId/externalOrderProductId, 공급처에 전달한 현재·이전 발주 줄의 자체 발주 번호) 또는 현재 열람 가능한 RecipientView.name을 찾는다. NFC로 정규화하고 띄어쓰기·하이픈(-)·영문 대소문자를 가리지 않는다. 주문번호는 전체 일치 또는 앞에서부터 네 글자 이상, 받는 사람 이름은 전체 일치만 허용한다. 자체 발주 번호가 일치하면 해당 주문을 한 번 반환하고 matchedPurchaseOrderLineNumber에 일치한 발주 줄의 표시값을 넣는다. 상품명은 listProducts q, 구매자 이름은 제외한다. 빈 정규화 결과는 400 BAD_REQUEST다. 현재 판매자·권한·가림을 먼저 적용하며 숨긴 원문·가린 이름·다른 판매자의 값은 결과·cursor·건수에 영향이 없다. 다른 필터와 AND, cursor는 정규화 q·권한·필터·정렬·snapshot에 결합한다. 검색어·cursor·원문을 로그·추적·오류·URL 이력에 남기지 않는다. */
                q?: string;
                productId?: string;
                salesOptionId?: string;
                connectionId?: string;
                supplierId?: string;
                fulfillmentState?: components["schemas"]["OrderState"];
                hasClaim?: boolean;
                dueToday?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderPage"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listBatches: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                productId?: string;
                salesOptionId?: string;
                connectionId?: string;
                supplierId?: string;
                state?: components["schemas"]["PoState"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BatchPage"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listExceptions: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                productId?: string;
                salesOptionId?: string;
                connectionId?: string;
                supplierId?: string;
                category?: "발주·상품" | "송장" | "연결·실행기" | "클레임";
                state?: components["schemas"]["ExcState"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExceptionPage"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listListings: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                productId?: string;
                salesOptionId?: string;
                connectionId?: string;
                supplierId?: string;
                mappingState?: components["schemas"]["MapState"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListingPage"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listListingConnectionRows: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                /** @description ProductPage.connectionSummary.snapshot 또는 이 목록의 첫 응답 token. 생략한 첫 요청은 새 seller 전체 집합을 고정한다. 후속 cursor는 같은 token에 결합되며 token을 함께 보내면 일치해야 한다. R153에 따라 SCR-05 snapshot과 그 token·후속 cursor는 최초 DB asOf+900초에 만료되며 읽기·페이지·재생으로 연장하지 않는다. 비민감 만료 판별 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 확인할 수 없으면400 INVALID_CURSOR다. 잘못됨/권한 범위 변경/다른 snapshot 조합도400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 홈과 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존은 바꾸지 않는다. 제품 q/from/to/판매처 필터를 전달하거나 목록 집합을 줄이지 않는다. */
                snapshot?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ListingConnectionRowPage"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getHomeSummary: {
        parameters: {
            query?: {
                /** @description R146/R147 getHomeSummary 또는 homeFilter 상품 응답의 불투명 token. 첫 요청의 처리 줄·차수·상품 집합과 정렬 순서를 고정한다. 공급처 이름과 예외 상태는 조회 시점의 현재 값이다. 어떤 줄이 있는지, 순서, 개수는 스냅숏에 고정한다. 같은 token으로 cursor 없이 임의 from/to의 listProducts를 읽으면 표시 매출과 ProductPage.asOf는 요청 시점의 현재 읽기이며 최초 MVCC/asOf로 소급하지 않는다. homeSelection.asOf와 작업/차수의 기준은 최초 시각이다. 상품 요청은 homeFilter와 함께만 허용하며 단독은400 BAD_REQUEST. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사하고 범위·token/cursor/기존 cursor 조건 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초에 만료되며 조회·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. R153의 SCR-05와 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존 시간·PII/원문/일반 로그 규범은 바꾸지 않는다. */
                homeSnapshot?: components["parameters"]["HomeSnapshot"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 전체 요약. 미확인·부분 확인은 확인된 0과 구분한다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeSummary"];
                };
            };
            /** @description BAD_REQUEST 입력 오류는 유지한다. 홈·판매 snapshot/cursor의 범위 불일치 또는 expires_at+24시간 뒤 발급 여부 확인 불가는 INVALID_CURSOR다. INVALID_CURSOR이면 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor의 보존 시간은 바꾸지 않는다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            /** @description 홈·판매 snapshot/cursor는 최초 DB asOf+900초에 만료되고 요청·페이지 이동으로 연장되지 않는다. expires_at+24시간까지 기록으로 확인되는 만료는 CURSOR_EXPIRED다. 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 그 뒤 확인 불가는400 INVALID_CURSOR다. */
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getHomeMenuSummary: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 먼저 확인할 일 수와 확인 상태. 확인 실패는 미확인이고 확인된 0과 구별한다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeMenuSummary"];
                };
            };
            /** @description 본문 또는 쿼리 매개변수는 받지 않는다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listHomeTasks: {
        parameters: {
            query?: {
                /** @description 생략은 전체 할 일(urgent와 remaining_todos의 합), urgent는 긴급 처리 줄, remaining_todos는 같은 긴급 처리 ID를 뺀 현재 판매자 행동 필요 처리 줄이다. 빈 문자열이나 all을 명시하는 것은 허용하지 않는다. */
                filter?: "urgent" | "remaining_todos";
                /** @description unrelated는 상품 없이 처리하는 판매처 연결·실행기 등의 일만. productId=null 또는 미연결 판매의 동의어가 아니다. */
                scope?: "all" | "unrelated";
                /** @description 종류별 칸을 열 때 사용한다. 각 처리 줄은 정확히 한 종류에 속한다. */
                category?: components["schemas"]["HomeTaskCategory"];
                /** @description 기존 처리 줄 조회는 tasks. 가운데 목록용 rows는 표시줄을 만든 뒤 페이지한다. */
                view?: "tasks" | "rows";
                /** @description rows에서만 허용하는 상품명 검색. 대상 상품 하나라도 맞으면 공유 줄을 한 번 반환한다. */
                q?: string;
                /** @description T277-380. tasks에서 scope=all(생략 포함)과 함께 쓴다. 현재 권한 내 상품 UUID를 소문자로 정규화한다. products에 그 상품이 속한 처리 줄을 한 번씩, filter·category와 함께 페이지 절단 전에 고른다. 공유 일은 해당하면 포함하고, 다른 상품의 일·상품과 무관한 일·미연결 판매와 클레임· 별도 발주서 줄(pending_dispatch)·발주 시각이 없어 기다리는 공급처 줄(dispatch_time_missing)은 제외한다. 보관된 내 상품도 허용한다. 첫 페이지와 모든 다음 페이지에 현재 홈의 homeSnapshot이 필수다. 다음 페이지에 같은 productId와 homeSnapshot을 쓴다. 첫 페이지의 400 BAD_REQUEST 또는 productId 없는 200이면 같은 homeSnapshot에서 기존 전체 처리 줄을 limit=100으로 끝까지 읽어 같은 조건으로 거른다. 서버 지원 여부를 기억하지 않는다. 이어 읽기의 BAD_REQUEST는 회차 실패다. */
                productId?: string;
                /** @description T277-392. JSON 객체 하나를 쿼리 값 하나로 URL 인코딩한다. tasks와 scope=all(각각 생략 포함)에서만 허용한다. productId와 함께 보낼 수 없다. 첫 쪽과 모든 다음 쪽에 현재 홈의 homeSnapshot이 필수다. 현재 판매자에게 보이는 정규화된 처리 줄에 기존 filter·category와 함께 적용한 뒤 전체 수를 세고 페이지를 자른다. 모든 쪽은 정규화한 taskSelection을 돌려준다. 유효한 첫 쪽의 400 BAD_REQUEST나 200의 taskSelection 생략은 그 응답을 버리고 같은 homeSnapshot의 기존 전체 처리 줄을 limit=100으로 끝까지 읽어 대체한다. 공급처 상세 대체에는 같은 기준의 기존 표시줄에서 찾은 supplierTask도 필요하다. 지원 여부를 기억하지 않는다. 첫 쪽의 다른 taskSelection, 이어 읽기의 taskSelection 누락·불일치나 BAD_REQUEST는 회차 실패다. 다른 판매자 또는 현재 열람할 수 없는 대상은 같은 형식의 미일치 대상과 구별하지 않는다. 입력 형식과 cursor 검사는 대상의 존재와 독립이고 정규화와 선택은 판매자 범위 안에서만 한다. taskSelection 값을 화면 주소로 옮기지 않는다. 쿼리의 taskSelection 값은 Referer·일반 요청 로그·추적·오류에 복제하지 않는다. 웹은 보내기 전에 UUID 형식과 입력 길이를 스키마와 대조한다. 자동 재시작은 같은 홈 확인 회차를 이어가고 판매자가 누른 다시 확인은 새 회차를 연다. 같은 홈 기준에서 이미 재시작했으면 그 기준의 다른 오류로 다시 시작하지 않는다. 직전 수동·자동 재조회 요청 시각부터 900초가 지났거나 판매자가 다른 칸을 고르면 자동 재시작을 한 번 더 허용한다. 그 전에는 막 다시 읽은 기준이 거부돼도 거듭 재시작하지 않는다. 900초가 지난 뒤에는 만료가 원인이 아닌 INVALID_CURSOR도 한 번 자동으로 다시 시작할 수 있다. */
                taskSelection?: string;
                /** @description rows에서만 허용한다. false는 접힌 발주서를 items에서 제외하고 true는 전체를 제공한다. cursor 범위에 결합한다. */
                expandDispatch?: boolean;
                /** @description rows의 선택 발주서는 접지 않는다. 조건 밖의 발주서를 포함한다는 뜻은 아니다. cursor 범위에 결합한다. */
                selectedBatchId?: string;
                /** @description R146/R147 getHomeSummary 또는 homeFilter 상품 응답의 불투명 token. 첫 요청의 처리 줄·차수·상품 집합과 정렬 순서를 고정한다. 공급처 이름과 예외 상태는 조회 시점의 현재 값이다. 어떤 줄이 있는지, 순서, 개수는 스냅숏에 고정한다. 같은 token으로 cursor 없이 임의 from/to의 listProducts를 읽으면 표시 매출과 ProductPage.asOf는 요청 시점의 현재 읽기이며 최초 MVCC/asOf로 소급하지 않는다. homeSelection.asOf와 작업/차수의 기준은 최초 시각이다. 상품 요청은 homeFilter와 함께만 허용하며 단독은400 BAD_REQUEST. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사하고 범위·token/cursor/기존 cursor 조건 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초에 만료되며 조회·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. R153의 SCR-05와 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존 시간·PII/원문/일반 로그 규범은 바꾸지 않는다. */
                homeSnapshot?: components["parameters"]["HomeSnapshot"];
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 처리 줄 페이지와 같은 조건의 페이지 절단 전 전체 수. 상품 조건을 적용한 모든 페이지에 HomeTaskPage.productId가 있어야 한다. taskSelection 조건을 적용한 모든 페이지에 HomeTaskPage.taskSelection이 있어야 한다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeTaskPage"] | components["schemas"]["HomeTaskRowPage"];
                };
            };
            /** @description tasks에 q를 보내거나 rows에 scope·category·productId를 보내거나 scope=unrelated와 productId를 함께 보내면 400 BAD_REQUEST다. 빈 값·잘못된 UUID·중복 productId 또는 상품 요청의 homeSnapshot 누락도 BAD_REQUEST다. 다른 상품(또는 상품 조건의 유무가 다름)을 포함한 홈·판매 snapshot/cursor 범위 불일치나 expires_at+24시간 뒤 발급 여부 확인 불가는 INVALID_CURSOR다. 만료된 cursor라도 확인 가능한 범위가 다르면 INVALID_CURSOR가 우선이다. INVALID_CURSOR이면 기존 token/cursor를 버린다. 상품 조회는 getHomeSummary로 새 homeSnapshot을 받은 뒤 같은 상품의 첫 페이지부터 한 번만 자동 재조회한다. 기존 전체 조회는 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor의 보존 시간은 바꾸지 않는다. T277-119 이후 실제 서버는 filter 생략을 전체로 처리하며 view·q 요청은 T277-132 구현 전까지 400으로 거절한다. 빈 값·중복 쿼리·정규화 후 중복 ID·잘못된 taskSelection·taskSelection 요청의 homeSnapshot 누락 또는 view=rows·scope=unrelated·productId와의 조합은 BAD_REQUEST다. taskSelection이 다르거나 한쪽에만 있는 cursor는 INVALID_CURSOR다. 홈 화면의 taskSelection 조회와 기존 전체 조회도 getHomeSummary로 새 homeSnapshot을 받은 뒤 첫 페이지부터 한 번만 자동 재조회한다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            /** @description productId가 현재 권한으로 읽을 수 없는 상품이거나 없는 상품이면 같은 NOT_FOUND다. 보관된 내 상품을 허용하며 할 일이 없다고 확인된 내 상품은 빈 200과 total.value=0이다. */
            404: components["responses"]["Error404"];
            /** @description 홈·판매 snapshot/cursor는 최초 DB asOf+900초에 만료되고 요청·페이지 이동으로 연장되지 않는다. expires_at+24시간까지 기록으로 확인되는 만료는 CURSOR_EXPIRED다. 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 그 뒤 확인 불가는400 INVALID_CURSOR다. 상품 조회는 getHomeSummary로 새 homeSnapshot을 받은 뒤 같은 상품의 첫 페이지부터 한 번만 자동 재조회한다. 홈 화면의 taskSelection 조회와 기존 전체 조회도 getHomeSummary로 새 homeSnapshot을 받은 뒤 첫 페이지부터 한 번만 자동 재조회한다. */
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listHomeDispatches: {
        parameters: {
            query?: {
                /** @description R146/R147 getHomeSummary 또는 homeFilter 상품 응답의 불투명 token. 첫 요청의 처리 줄·차수·상품 집합과 정렬 순서를 고정한다. 공급처 이름과 예외 상태는 조회 시점의 현재 값이다. 어떤 줄이 있는지, 순서, 개수는 스냅숏에 고정한다. 같은 token으로 cursor 없이 임의 from/to의 listProducts를 읽으면 표시 매출과 ProductPage.asOf는 요청 시점의 현재 읽기이며 최초 MVCC/asOf로 소급하지 않는다. homeSelection.asOf와 작업/차수의 기준은 최초 시각이다. 상품 요청은 homeFilter와 함께만 허용하며 단독은400 BAD_REQUEST. 현재 권한과 활성·연결·수집 범위를 매 요청 재검사하고 범위·token/cursor/기존 cursor 조건 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초에 만료되며 조회·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. R153의 SCR-05와 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 일반 cursor 보존 시간·PII/원문/일반 로그 규범은 바꾸지 않는다. */
                homeSnapshot?: components["parameters"]["HomeSnapshot"];
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 발주서 페이지와 같은 snapshot의 보낼 발주 요약. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeDispatchPage"];
                };
            };
            /** @description BAD_REQUEST 입력 오류는 유지한다. 홈·판매 snapshot/cursor의 범위 불일치 또는 expires_at+24시간 뒤 발급 여부 확인 불가는 INVALID_CURSOR다. INVALID_CURSOR이면 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor의 보존 시간은 바꾸지 않는다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            /** @description 홈·판매 snapshot/cursor는 최초 DB asOf+900초에 만료되고 요청·페이지 이동으로 연장되지 않는다. expires_at+24시간까지 기록으로 확인되는 만료는 CURSOR_EXPIRED다. 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 그 뒤 확인 불가는400 INVALID_CURSOR다. */
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listHomeProductDispatches: {
        parameters: {
            query: {
                homeSnapshot: string;
            };
            header?: never;
            path: {
                productId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 상품의 발주 줄. 확인된 빈 집합은 빈 items다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeProductDispatches"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listHomeProductSales: {
        parameters: {
            query?: {
                /** @description 기간 시작(포함). to와 함께 지정. 생략은 KST 오늘 포함 최근 30일. */
                from?: components["parameters"]["From"];
                /** @description 기간 끝(미포함). from과 함께 지정. */
                to?: components["parameters"]["To"];
                /** @description 기존 listProducts와 동일. 생략/urgent_first는 기존 긴급 우선·등록 시각·id, registered는 등록 시각·id, work_priority는 기존 고정30일 금액·NFC 이름·id 정렬이다. 표시 기간으로 급한 순 금액을 바꾸지 않는다. 신규 정렬을 만들지 않는다. */
                sort?: "urgent_first" | "registered" | "work_priority";
                /** @description R146/R147 판매 읽기 전용 불투명 token. homeSnapshot/연결 필요 token과 별도 이름 공간이다. 처음 표시한 기간의 상품·결제/클레임·유효 공급가·정렬·행·합계·asOf를 고정한다. from/to는 함께 지정한 UTC Z의 from<to 구간이며 생략은 첫 asOf의 KST 오늘 포함30일이다. 후속 기간 생략은 고정 기간을 유지하고 다른 기간/정렬·현재 인가와 활성·연결·수집 범위·token/cursor 불일치는400 INVALID_CURSOR다. 받는 사람 정보의 가림 기한 도래나 물리 파기만으로 토큰이나 cursor가 무효가 되지 않는다. 최초 DB asOf+900초 만료이며 요청·페이지로 연장하지 않는다. 비민감 만료 기록은 expires_at+24시간까지 유지해 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor 보존 시간·PII/일반 로그 규범은 바꾸지 않는다. */
                salesSnapshot?: components["parameters"]["ProductSalesSnapshot"];
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 상품별 판매 페이지와 페이지 절단 전 동일 상품 집합의 판매 합계. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HomeProductSalesPage"];
                };
            };
            /** @description BAD_REQUEST 입력 오류는 유지한다. 홈·판매 snapshot/cursor의 범위 불일치 또는 expires_at+24시간 뒤 발급 여부 확인 불가는 INVALID_CURSOR다. INVALID_CURSOR이면 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 일반 cursor의 보존 시간은 바꾸지 않는다. */
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            /** @description 홈·판매 snapshot/cursor는 최초 DB asOf+900초에 만료되고 요청·페이지 이동으로 연장되지 않는다. expires_at+24시간까지 기록으로 확인되는 만료는 CURSOR_EXPIRED다. 기존 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 그 뒤 확인 불가는400 INVALID_CURSOR다. */
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orderItemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderItem"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    recordTracking: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                orderItemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description 미가입 공급처 송장 엑셀에서 온 입력에 필요하다. 직접 입력 호출은 생략하며 엑셀에서 번호가 빠진 행은 직접 입력으로 처리하지 않는다. */
                    purchaseOrderLineNumber?: components["schemas"]["PurchaseOrderLineNumberInput"];
                    carrierCode: string;
                    trackingNumber: string;
                };
            };
        };
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderItem"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    createImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    kind: "orders" | "products" | "tracking";
                    /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                    fileId: string;
                };
            };
        };
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            201: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Import"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                importId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Import"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    correctImportRow: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                importId: string;
                rowId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ImportRowValues"];
            };
        };
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ImportRow"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    commitImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                importId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    rows: {
                        /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                        rowId: string;
                        expectedRevision: components["schemas"]["Revision"];
                    }[];
                };
            };
        };
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            200: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RowReceipt"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
}
