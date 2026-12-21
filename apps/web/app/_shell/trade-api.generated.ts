// docs/contracts/openapi.yaml의 거래·수불 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/session/working-seller": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 현재 세션의 작업 판매자 전환
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        put: operations["switchWorkingSeller"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 본인의 기기별 세션 목록
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["listSellerSessions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sessions/{sessionId}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 본인의 한 세션 회수
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["revokeSellerSession"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/trade-invitations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 거래 초대 발급
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["createTradeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-invitations/{invitationId}/accept": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 현재 판매자 대표가 토큰과 확인 코드로 수락
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["acceptTradeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/trade-invitations/{invitationId}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 초대 회수
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["revokeTradeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 양측 판매자 관점의 거래 연결 목록
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["listTradeConnections"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeConnection
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["getTradeConnection"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/revoke": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 현재 판매자의 대표가 연결 회수
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["revokeTradeConnection"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * listTradeOrders
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·가림을 검사해 열람 성공 사실을 남긴다.
         */
        get: operations["listTradeOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/orders/{orderId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeOrder
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·가림을 검사해 열람 성공 사실을 남긴다.
         */
        get: operations["getTradeOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/orders/{orderId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * confirmTradeOrder
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·가림을 검사해 열람 성공 사실을 남긴다.
         */
        post: operations["confirmTradeOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/tracking": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * submitTradeTracking
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["submitTradeTracking"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/claims": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * listTradeClaims
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["listTradeClaims"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/claims/{claimId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeClaim
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["getTradeClaim"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/claims/{claimId}/reply": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * replyTradeClaim
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["replyTradeClaim"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * uploadTradeFile
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료를 재검사하고 성공 열람 사실을 기록한다. 수신 확정 및 감사 원자성은 DB와 수렴한다.
         */
        post: operations["uploadTradeFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeFile
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료를 재검사하고 성공 열람 사실을 기록한다. 수신 확정 및 감사 원자성은 DB와 수렴한다.
         */
        get: operations["getTradeFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/files/{fileId}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeFileContent
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료를 재검사하고 성공 열람 사실을 기록한다. 수신 확정 및 감사 원자성은 DB와 수렴한다.
         */
        get: operations["getTradeFileContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/tracking-imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * createTradeTrackingImport
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
         */
        post: operations["createTradeTrackingImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/tracking-imports/{importId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeTrackingImport
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
         */
        get: operations["getTradeTrackingImport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/tracking-imports/{importId}/rows/{rowId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * correctTradeTrackingRow
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
         */
        put: operations["correctTradeTrackingRow"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/tracking-imports/{importId}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * commitTradeTrackingImport
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
         */
        post: operations["commitTradeTrackingImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * getTradeReceipt
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["getTradeReceipt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/basic-order-file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * downloadBasicOrderFile
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료를 재검사하고 성공 열람 사실을 기록한다. 수신 확정 및 감사 원자성은 DB와 수렴한다.
         */
        get: operations["downloadBasicOrderFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 거래 연결의 공급 상품 목록; BR-021 네 가지 상태 및 양측 승인
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        get: operations["listTradeSupplyProducts"];
        put?: never;
        /**
         * proposeTradeSupplyProduct
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["proposeTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * approveTradeSupplyProduct
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["approveTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/reconfirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * reconfirmTradeSupplyProduct
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["reconfirmTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/unlink": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * unlinkTradeSupplyProduct
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다.
         */
        post: operations["unlinkTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매 옵션 재고; BR-020 정책
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        get: operations["getOptionInventory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory-ledger": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매 옵션 수불 원장; BR-020 정책
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        get: operations["listOptionInventoryLedger"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * updateInventorySettings
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        put: operations["updateInventorySettings"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/activate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * activateOptionInventory
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        post: operations["activateOptionInventory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/deactivate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * deactivateOptionInventory
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        post: operations["deactivateOptionInventory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * recordInventoryReceipt
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        post: operations["recordInventoryReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/adjustments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * adjustOptionInventory
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        post: operations["adjustOptionInventory"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/return-restorations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * confirmInventoryReturnRestoration
         * @description 매 요청 현재 판매자·세션·소속·대표 권한과 연결 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결은 접근을 차단한다. 쓰기는 화면 범위와 현재 세션 범위가 다르면 409이며 효과 직전에 전환·회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 동일 키의 다른 지문은 409다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 멤버십 회수는 해당 소속의 모든 기기 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·사람·소속·역할·작업 판매자·대상 연결을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 다른 내용·복원 상한·양품 0건은 DB와 수렴한다.
         */
        post: operations["confirmInventoryReturnRestoration"];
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
        WorkingSellerSession: {
            sellerId: string;
            principalId: string;
        };
        /** @description application/problem+json. code가 기계 판독 계약이며 title/detail은 표시 문구다. 모르는 code는 일반 실패로 표시하고 쓰기를 재시도하지 않는다. */
        Problem: {
            /** Format: uri */
            type: string;
            title: string;
            status: number;
            /** @enum {string} */
            code: "BAD_REQUEST" | "IDEMPOTENCY_KEY_REQUIRED" | "INVALID_CURSOR" | "UNAUTHENTICATED" | "DEVICE_TOKEN_INVALID" | "OTP_INVALID" | "CALLBACK_AUTH_INVALID" | "OWNER_REQUIRED" | "SCOPE_FORBIDDEN" | "DEVICE_REVOKED" | "CSRF_INVALID" | "RECOVERY_EPOCH_MISMATCH" | "NOT_FOUND" | "IDEMPOTENCY_KEY_REUSED" | "INVALID_TRANSITION" | "ACTIVE_BATCH_CONFLICT" | "TRACKING_DUPLICATE" | "CLAIM_OPEN" | "ORDER_CANCELED" | "PREFLIGHT_FAILED" | "EXTERNAL_RESULT_UNKNOWN" | "RETRY_NOT_SAFE" | "CAUSE_NOT_RESOLVED" | "ROW_LOCKED" | "DEVICE_REPLACEMENT_REQUIRED" | "DEVICE_REPLACEMENT_PENDING" | "PAIRING_CODE_USED" | "LEASE_LOST" | "SEQUENCE_CONFLICT" | "TASK_ALREADY_CLAIMED" | "AI_PROPOSAL_CONFLICT" | "POLICY_UNRESOLVED" | "FILE_NOT_READY" | "EXCHANGE_DUPLICATE_SUSPECTED" | "BUSINESS_WINDOW_CLOSED" | "BUDGET_EXHAUSTED" | "LINK_EXPIRED" | "PAIRING_CODE_EXPIRED" | "CHALLENGE_EXPIRED" | "TASK_EXPIRED" | "FILE_EXPIRED" | "CURSOR_EXPIRED" | "NOT_AFTER_EXCEEDED" | "VERSION_CONFLICT" | "PAYLOAD_TOO_LARGE" | "FILE_TYPE_UNSUPPORTED" | "VALIDATION_FAILED" | "TRACKING_INVALID" | "PHOTO_REQUIRED" | "MAPPING_INCOMPLETE" | "PROCEDURE_SIGNATURE_INVALID" | "NORMALIZATION_INVALID" | "PII_NOT_REDACTED" | "AI_RESULT_INVALID" | "CAPABILITY_UNAVAILABLE" | "RUNTIME_SIGNATURE_INVALID" | "RUNNER_UPDATE_REQUIRED" | "PRECONDITION_REQUIRED" | "RATE_LIMITED" | "OTP_RATE_LIMITED" | "CLAIM_REFRESH_COOLDOWN" | "KAKAO_CALLBACK_INVALID" | "KAKAO_LOGIN_CANCELED" | "KAKAO_ID_TOKEN_INVALID" | "SIGNUP_SESSION_INVALID" | "CONSENT_VERSION_CONFLICT" | "SIGNUP_CONSENT_REQUIRED" | "BUSINESS_WINDOW_START_EQUALS_END" | "TEMPORARILY_UNAVAILABLE" | "CONTROL_LEDGER_UNAVAILABLE" | "SERVER_RECOVERY_IN_PROGRESS" | "CONSENT_SESSION_INVALID" | "CONSENT_REPLAY_ONLY" | "CONSENT_SUBMISSION_PENDING" | "RECONSENT_REQUIRED" | "ACCOUNT_CLOSURE_PENDING" | "KAKAO_LINK_UNCONFIRMED" | "ORDER_FORM_SELECTION_CHANGED" | "JOB_INPUT_REVISION_MISMATCH" | "RECONSENT_CONSENT_REQUIRED";
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            traceId: string;
            retryable: boolean;
            detail?: string;
            currentRevision?: components["schemas"]["Revision"];
            retryAfterSeconds?: number;
            errors?: components["schemas"]["FieldError"][];
            accountClosure?: components["schemas"]["AccountClosureStatus"];
        } & unknown;
        /** @description JSON 쓰기 판은 0~9007199254740991 안전 정수. 상태 전이 version/합성 root mutation_revision의 의미는 자원별로 구별한다. DB bigint는 BigInt 범위 검사 뒤에만 Number로 변환, 초과/증분 고갈은 실패·감소/순환 금지. HTTP ETag와 동일시하지 않는다. */
        Revision: number;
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
        WorkingSellerSwitch: {
            sellerId: string;
        };
        SellerSessionPage: {
            items: components["schemas"]["SellerSessionSummary"][];
        };
        SellerSessionSummary: {
            id: string;
            current: boolean;
            /** Format: date-time */
            createdAt: string;
        };
        /** @description 최초 발급에만 토큰과 확인 코드가 있고 동일 요청 재생에서는 둘 다 null이다. */
        TradeInvitationIssued: {
            invitationId: string;
            /** Format: date-time */
            expiresAt: string;
            token: string | null;
            confirmationCode: string | null;
        };
        /** @description 서버가 초대 만료를 발급한다. 구체 만료·시도 수치는 기획·DB 수렴 전 미확정이며 클라이언트가 지정하지 않는다. */
        TradeInvitationCreate: Record<string, never>;
        /** @description 상대 내부 식별자는 반환하지 않는다. revision의 DB 투영은 교차 검토 대상. */
        TradeConnection: {
            id: string;
            otherSellerName: string;
            /** @enum {string} */
            perspective: "buyer" | "supplier";
            /** @enum {string} */
            state: "active" | "revoked";
            /** Format: date-time */
            acceptedAt: string;
            /** Format: date-time */
            revokedAt: string | null;
            revision: components["schemas"]["Revision"];
        };
        TradeInvitationAccept: {
            token: string;
            confirmationCode: string;
        };
        TradeConnectionPage: {
            items: components["schemas"]["TradeConnection"][];
            nextCursor: string | null;
        };
        TradeOrderPage: {
            items: components["schemas"]["TradeOrderSummary"][];
            nextCursor: string | null;
        };
        /** @description 목록은 수취인 정보를 포함하지 않는다. */
        TradeOrderSummary: {
            id: string;
            connectionId: string;
            /** @enum {string} */
            state: "전달됨" | "확인완료" | "취소됨";
            /** Format: date-time */
            publishedAt: string;
            lines: components["schemas"]["TradeOrderLine"][];
            revision: components["schemas"]["Revision"];
        };
        TradeOrderLine: {
            id: string;
            productName: string;
            optionName: string;
            quantity: number;
        };
        /** @description 현재 연결·게시 귀속과 가림을 확인한 상세. 수취인 열람 성공 사실을 기록하며 감사 원자성은 DB 수렴 대상. */
        TradeOrder: {
            id: string;
            connectionId: string;
            /** @enum {string} */
            state: "전달됨" | "확인완료" | "취소됨";
            /** Format: date-time */
            publishedAt: string;
            lines: components["schemas"]["TradeOrderLine"][];
            revision: components["schemas"]["Revision"];
            recipient: components["schemas"]["TradeOrderRecipient"];
        };
        /** @description 가림 후 수취인 원문을 복원하지 않는다. */
        TradeOrderRecipient: {
            /** @constant */
            state: "available";
            name: string;
            phone: string;
            address: string;
            postalCode: string;
            deliveryNote: string | null;
        } | {
            /** @constant */
            state: "redacted";
        };
        /** @description 원 접수 참조. 현재 연결 권한으로만 조회·재생한다. */
        TradeReceipt: {
            id: string;
            connectionId: string;
            /** Format: date-time */
            acceptedAt: string;
        };
        TradeOrderConfirm: {
            orderId: string;
        };
        TradeTracking: {
            orderId: string;
            orderLineId: string;
            deliveryCompanyId: string;
            trackingNumber: string;
        };
        TradeClaimPage: {
            items: components["schemas"]["TradeClaim"][];
            nextCursor: string | null;
        };
        /** @description 열 고정 조회와 판의 DB 투영을 교차 검토한다. */
        TradeClaim: {
            id: string;
            connectionId: string;
            orderId: string;
            orderLineId: string;
            /** @enum {string} */
            kind: "cancel" | "return";
            /** @description 상대가 볼 수 있는 회신 상태. */
            replyState: string;
            /** Format: date-time */
            replyDueAt: string | null;
            revision: components["schemas"]["Revision"];
        };
        /** @description 회신 접수이며 판매처 취소·환불 완료가 아니다. */
        TradeClaimReply: {
            message: string;
            fileIds: string[];
        };
        TradeFile: {
            id: string;
            connectionId: string;
            /** @description 격리·검사 상태. 검사를 통과해야 업무 대상에 연결된다. */
            state: string;
            name: string;
            revision: components["schemas"]["Revision"];
        };
        TradeFileUpload: {
            /** @enum {string} */
            purpose: "tracking_import" | "claim_attachment";
            /** Format: binary */
            file: string;
        };
        /** @description 행별 성공·실패; 재시도 때 성공 행을 다시 처리하지 않는다. */
        TradeTrackingImport: {
            id: string;
            connectionId: string;
            fileId: string;
            rows: components["schemas"]["TradeTrackingImportRow"][];
            revision: components["schemas"]["Revision"];
        };
        TradeTrackingImportRow: {
            id: string;
            sourceRow: number;
            tracking: components["schemas"]["TradeTracking"] | null;
            /** @enum {string} */
            result: "pending" | "succeeded" | "failed";
            error: string | null;
            revision: components["schemas"]["Revision"];
        };
        TradeImportCreate: {
            fileId: string;
        };
        TradeTrackingRowUpdate: {
            tracking: components["schemas"]["TradeTracking"];
        };
        /** @description 제안·승인·재확인 필요·해제 상태를 구별해 목록화한다. */
        TradeSupplyProductPage: {
            items: components["schemas"]["SupplyProductLink"][];
            nextCursor: string | null;
        };
        /** @description ownOptionId는 호출자의 옵션만, otherOptionReference는 이 연결에서만 유효한 불투명 참조다. 다른 판매자의 내부 상품·옵션 ID, 정확 재고·전체 원가·다른 거래처 데이터는 반환하지 않는다. */
        SupplyProductLink: {
            id: string;
            connectionId: string;
            /** @enum {string} */
            proposerSide: "supplier" | "buyer";
            ownOptionId: string | null;
            otherOptionReference: string | null;
            supplyProductName: string | null;
            supplyOptionName: string | null;
            /** @enum {string} */
            state: "proposed" | "active" | "reconfirmation_required" | "unlinked";
            /** Format: date-time */
            unlinkedAt: string | null;
            availability: ("available" | "low_stock" | "out_of_stock" | "unknown") | null;
            /** Format: date-time */
            availabilityChangedAt: string | null;
            revision: components["schemas"]["Revision"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 제안자는 자기 옵션만 지정하며 상대 옵션을 본문으로 지정하지 않는다. 상대는 승인할 때 자기 옵션을 선택한다. */
        SupplyProductProposal: {
            /** @constant */
            proposerSide: "supplier";
            ownOptionId: string;
        } | {
            /** @constant */
            proposerSide: "buyer";
            ownOptionId: string;
        };
        /** @description 반대편 판매자가 자기 옵션만 선택한다. 상대 옵션은 현재 제안 참조에서 확인하며 소유·현재 연결·권한·판을 재검사한다. */
        SupplyProductApproval: {
            ownOptionId: string;
        };
        /** @description BR-020: 미입력과 재확인 대기는 다르며 이 동안 자동 차감·복원·알림·추천을 중지한다. 미입고 진행 수량이나 산식 필수값 미확인은 0으로 대체하지 않고 recommendation=null이다. */
        OptionInventory: {
            optionId: string;
            /** @enum {string} */
            managementState: "uninitialized" | "active" | "disabled" | "reconfirmation_required";
            /** @description 미입력·관리 끔·재확인 대기는 null. 활성 추적의 실제 출고로 생긴 음수는 보존. */
            quantity: number | null;
            safetyStock: number | null;
            targetStock: number | null;
            manualOutOfStock: boolean;
            /** @enum {string} */
            stockStatus: "unknown" | "normal" | "low_stock" | "out_of_stock";
            recommendation: components["schemas"]["InventoryRecommendation"] | null;
            revision: components["schemas"]["Revision"];
        } & unknown;
        /** @description 품절·안전재고 부족 시 표시 전용. max(기준 목표 - 현재고 - 미입고 발주, 0). 목표 미설정 시 안전재고의 두 배. */
        InventoryRecommendation: {
            quantity: number;
            currentStock: number;
            safetyStock: number | null;
            targetStock: number | null;
            effectiveTarget: number;
            pendingInbound: number;
        };
        InventoryLedgerPage: {
            items: components["schemas"]["InventoryLedgerEntry"][];
            /** Format: date-time */
            nextCursor: string | null;
        };
        /** @description 출고·취소·반품은 원인 사건 단위 1회. 누적 복원 수량은 원 출고를 초과하지 않는다. */
        InventoryLedgerEntry: {
            id: string;
            optionId: string;
            /** @enum {string} */
            kind: "opening" | "reversal" | "receipt" | "dispatch" | "adjustment" | "cancel_restoration" | "return_restoration";
            /** @description 현재고에 적용된 부호 있는 변화량. */
            quantity: number;
            recordedAt: string | null;
        };
        InventorySettings: {
            safetyStock: number | null;
            targetStock: number | null;
            manualOutOfStock: boolean;
        };
        /** @description 최초는 기초 수량 입력 전 null로 유지. 재개는 기존 잔액 유지 확인 또는 새 실사 수량 입력 후 활성화. */
        InventoryActivation: {
            /** @constant */
            method: "initial";
        } | {
            /** @constant */
            method: "retain";
        } | {
            /** @constant */
            method: "count";
            quantity: number;
        };
        InventoryReceiptInput: {
            quantity: number;
        };
        InventoryAdjustmentInput: {
            delta: number;
        } | {
            target: number;
        };
        /** @description 회수 완료 뒤 출고 주체가 양품 수량을 확정한다. 누적 복원은 원 출고 수량을 초과할 수 없다. */
        InventoryReturnInput: {
            claimId: string;
            shipmentId: string;
            eventId: string;
            goodQuantity: number;
        };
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
        /** @description 409 오류: IDEMPOTENCY_KEY_REUSED, INVALID_TRANSITION, ACTIVE_BATCH_CONFLICT, TRACKING_DUPLICATE, CLAIM_OPEN, ORDER_CANCELED, PREFLIGHT_FAILED, EXTERNAL_RESULT_UNKNOWN, RETRY_NOT_SAFE, CAUSE_NOT_RESOLVED, ROW_LOCKED, DEVICE_REPLACEMENT_REQUIRED, DEVICE_REPLACEMENT_PENDING, PAIRING_CODE_USED, LEASE_LOST, SEQUENCE_CONFLICT, TASK_ALREADY_CLAIMED, AI_PROPOSAL_CONFLICT, POLICY_UNRESOLVED, FILE_NOT_READY, EXCHANGE_DUPLICATE_SUSPECTED, BUSINESS_WINDOW_CLOSED, BUDGET_EXHAUSTED, CONSENT_VERSION_CONFLICT, CONSENT_SUBMISSION_PENDING, JOB_INPUT_REVISION_MISMATCH, ORDER_FORM_SELECTION_CHANGED */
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
        /** @description 422 오류: VALIDATION_FAILED, TRACKING_INVALID, PHOTO_REQUIRED, MAPPING_INCOMPLETE, PROCEDURE_SIGNATURE_INVALID, NORMALIZATION_INVALID, PII_NOT_REDACTED, AI_RESULT_INVALID, CAPABILITY_UNAVAILABLE, RUNTIME_SIGNATURE_INVALID, SIGNUP_CONSENT_REQUIRED, BUSINESS_WINDOW_START_EQUALS_END, RECONSENT_CONSENT_REQUIRED */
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
        /** @description 429 오류: RATE_LIMITED, OTP_RATE_LIMITED, CLAIM_REFRESH_COOLDOWN */
        Error429: {
            headers: {
                /** @description 추적 ID */
                "X-Request-ID"?: string;
                /** @description 초 단위 재시도 가능 시점. 외부 쓰기 재실행 허가는 아님. */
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
    };
    parameters: {
        /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
        IdempotencyKey: string;
        /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
        Cursor: string;
        Limit: number;
        /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
        ExpectedRevision: string & unknown;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    switchWorkingSeller: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WorkingSellerSwitch"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WorkingSellerSession"];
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
    listSellerSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SellerSessionPage"];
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
    revokeSellerSession: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                sessionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            204: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content?: never;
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
    createTradeInvitation: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeInvitationCreate"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            201: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeInvitationIssued"];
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
    acceptTradeInvitation: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeInvitationAccept"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeConnection"];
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
    revokeTradeInvitation: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: string;
                invitationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            204: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content?: never;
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
    listTradeConnections: {
        parameters: {
            query?: {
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
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeConnectionPage"];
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
    getTradeConnection: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeConnection"];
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
    revokeTradeConnection: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            204: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content?: never;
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
    listTradeOrders: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeOrderPage"];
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
    getTradeOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                orderId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeOrder"];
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
    confirmTradeOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                orderId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeOrderConfirm"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReceipt"];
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
    submitTradeTracking: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeTracking"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReceipt"];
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
    listTradeClaims: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeClaimPage"];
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
    getTradeClaim: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                claimId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeClaim"];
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
    replyTradeClaim: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                claimId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeClaimReply"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReceipt"];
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
    uploadTradeFile: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["TradeFileUpload"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            201: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeFile"];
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
    getTradeFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeFile"];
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
    getTradeFileContent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 귀속·권한·가림·만료 확인 뒤 바이트 반환. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 안전한 파일명 attachment */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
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
    createTradeTrackingImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeImportCreate"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            201: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeTrackingImport"];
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
    getTradeTrackingImport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                importId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeTrackingImport"];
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
    correctTradeTrackingRow: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                importId: string;
                rowId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeTrackingRowUpdate"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeTrackingImport"];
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
    commitTradeTrackingImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                importId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeTrackingImport"];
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
    getTradeReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                receiptId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReceipt"];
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
    downloadBasicOrderFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 귀속·권한·가림·만료 확인 뒤 바이트 반환. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 안전한 파일명 attachment */
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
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
    listTradeSupplyProducts: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeSupplyProductPage"];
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
    proposeTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                connectionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplyProductProposal"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            201: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplyProductLink"];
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
    approveTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                linkId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplyProductApproval"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplyProductLink"];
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
    reconfirmTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                linkId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplyProductLink"];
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
    unlinkTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                linkId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplyProductLink"];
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
    getOptionInventory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    listOptionInventoryLedger: {
        parameters: {
            query?: {
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InventoryLedgerPage"];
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
    updateInventorySettings: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventorySettings"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    activateOptionInventory: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryActivation"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    deactivateOptionInventory: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    recordInventoryReceipt: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryReceiptInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    adjustOptionInventory: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryAdjustmentInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
    confirmInventoryReturnRestoration: {
        parameters: {
            query?: never;
            header: {
                /** @description 화면에서 작업 중인 판매자. 세션의 현재 판매자·소속과 비교하며 이 값 자체는 권한이 아니다. */
                "X-Working-Seller": string;
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryReturnInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한과 가림을 확인한 결과. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OptionInventory"];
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
