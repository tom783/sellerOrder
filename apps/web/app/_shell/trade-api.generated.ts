// docs/contracts/openapi.yaml의 거래·수불 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 본인의 기기별 세션 목록
         * @description 현재 판매자 세션의 본인과 대표 권한을 확인하고 본인의 기기별 로그인 세션 목록을 반환한다. 기기별 세션은 독립이며 개별 회수는 해당 세션에만 적용한다.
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
         * @description 현재 인증된 대표의 본인 기기 세션만 회수한다. 다른 판매자 또는 다른 사용자의 세션은 404로 가린다. 대상 세션만 회수하며 거래 연결이나 다른 세션은 회수하지 않는다. 현재 인증과 대상 귀속을 다시 검사한다. 동일 멱등키는 기존 계약에 따라 재생하고 성공은 204다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
         */
        post: operations["createTradeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-invitations/{invitationId}/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 거래 초대 확인 코드 검증
         * @description 가입 전 세션도 토큰과 여섯 자리 코드를 제출해 확인할 수 있다. 유효하면 초대한 판매자의 사업자명만 돌려주며 확인 성공은 저장하지 않는다. 로그인, 토큰과 경로가 일치하는 초대 행 잠금, 접수 재생, 종결·기한, 자기 초대, 코드 비교 순서다. 일치하는 대상이 없으면 404다. 자기 초대는 코드 비교나 대표 검사 없이 409이며 변경과 접수가 없다. 다른 사용자의 오답은 수락·거절과 공유 횟수를 올리고 오류와 함께 커밋한다. 만든 판매자는 SELF를 받지만 다른 사용자에게는 자기 초대 갈래를 알리지 않는다. R270 재생은 최초 남은 횟수를 보존하며 탈퇴로 닫힌 초대는 일반 회수와 같다. T277-165의 저장 계약 개정과 T277-144 저장 구현 및 동작 시험이 선행이다.
         */
        post: operations["verifyTradeInvitation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-invitations/{invitationId}/reject": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 받은 초대 거절
         * @description 로그인 후 토큰으로 경로의 초대와 일치하는 행을 잠그고 같은 키 접수, 종결과 기한, 자기 초대를 순서대로 판정한다. 토큰과 경로가 다르면 404다. 자기 초대는 코드·대표 여부를 보지 않고 409이며 변경이나 접수가 없다. 다른 사용자는 확인 코드를 비교하고 실패 횟수를 확인·수락과 공유한다. 거절에는 가입 완료 판매자의 현재 대표가 필요하며 사업자명과 거절 사유는 필요 없다. 재생·경합과 최초 오답의 남은 횟수는 R270과 T277-162를 따른다. 탈퇴로 거둔 초대도 일반 회수와 동일하게 답한다. T277-165 문서 및 T277-144 저장 구현이 선행이다.
         */
        post: operations["rejectTradeInvitation"];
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
         * @description 로그인 후 토큰으로 경로의 초대와 일치하는 행을 잠그고 같은 키 접수, 종결과 기한, 자기 초대를 순서대로 판정한다. 토큰과 경로가 다르면 404다. 자기 초대는 코드·대표 여부를 보지 않고 409이며 변경이나 접수가 없다. 그 밖에는 코드를 비교하고 수락에는 가입 완료 판매자의 대표, 사업자명과 같은 방향의 활성 연결 부재가 필요하다. 확인·수락·거절의 실패 횟수와 재생은 R270을 따른다. 탈퇴로 거둔 초대도 일반 회수와 동일하게 답한다. T277-165 문서 및 T277-144 저장 구현이 선행이다.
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
         * @description 초대한 판매자의 현재 대표가 아직 대기 중인 자기 초대를 거둔다. 현재 세션·대표와 초대 귀속을 효과 전에 검사하고 잠금 뒤 기한을 확인한다. 수락·거절·회수·새 초대·잠김·만료는 먼저 확정된 결과가 우선한다. 다른 키의 종결된 요청은 409, 만료는 410이다. 정당한 같은 요청은 현재 자격을 재검사한 뒤 204만 재생한다. 같은 operation에서 다른 초대에 같은 키를 쓰면 충돌하며 다른 operation의 같은 키는 독립이다. 기한 지난 대기 초대는 만료 전이를 확정하고 410으로 답한다. DB draft.26 병합판에 대조한 R248 초안이며 구현 승인 아님.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 정당한 동일 회수 요청은 현재 자격 확인 뒤 204만 재생하며 회수된 연결의 발주·파일·클레임·수취인을 반환하지 않는다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·각 수신 줄 귀속 및 가림을 검사해 해당 줄 배송 정보를 붙이고 허가된 열람을 기록한다. 연결된 공급처의 받은 발주에는 판매처 이름·계정·판매처 원래 주문번호(상품주문번호 포함)가 없다(BR-009·DEC-051).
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·각 수신 줄 귀속 및 가림을 검사해 해당 줄 배송 정보를 붙이고 허가된 열람을 기록한다. 받은 발주 상세는 공급 B에만 제공하고 구매 A는 기존 거래 인가 규칙으로 거부한다. 연결된 공급처의 받은 발주에는 판매처 이름·계정·판매처 원래 주문번호(상품주문번호 포함)가 없다(BR-009·DEC-051).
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 시스템 게시가 활성 연결 자료를 공개한다. 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시하지 않는다. 목록에는 수취인 정보가 없고 상세만 현재 연결·게시 귀속·각 수신 줄 귀속 및 가림을 검사해 해당 줄 배송 정보를 붙이고 허가된 열람을 기록한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
    "/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/unavailable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 받은 상품주문의 공급 불가 회신
         * @description DB §19.29.1·R263 확정 계약. 공급 측 대표와 활성 연결, 연결에 게시된 발주와 그 수신 줄의 귀속, 현재 상태와 사유를 쓰기 직전에 확인한다. 발주전송됨 또는 공급사확인에서만 공급사불가로 옮기고 예외를 만들며 배정은 유지한다. 같은 키·같은 요청은 현재 자격과 연결을 재검사한 후 원 접수 결과를 재생하고 다른 입력은 409다. 원본 파기 뒤에는 결과·완료 시각만 돌려준다. 이미 처리되었거나 허용되지 않은 상태는 409로 거절하며 상태·접수를 만들지 않는다. 연결 해제 경합은 기존 회수 오류를 따른다. 교환 재발송 줄이면 RET-08도 같은 회신에서 남긴다. 발주서 집계는 같은 트랜잭션에서 PO-11·13을 남길 수 있다.
         */
        post: operations["reportTradeOrderUnavailable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/orders/{orderId}/lines/{orderLineId}/can-ship": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 품절 회신을 보낼 수 있음으로 정정
         * @description 자기 줄의 품절 회신을 새 회신으로 정정한다. 같은 상품주문에 열린 취소 클레임이 있으면 거부하지만 반품·교환 클레임은 막지 않는다. 대체 공급처를 정했거나 교환 처리가 끝났으면 거부한다.
         */
        post: operations["correctTradeOrderCanShip"];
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
         */
        post: operations["replyTradeClaim"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/replies/{replyId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 거래 상대의 자기 회신 조회
         * @description 공급 측 대표는 현재 활성 연결에서 자기 회신만 조회한다. 자유 글·사진은 수취인 정보를 포함할 수 있다. 연결·대상·가림·각 파일 보관 유효성을 매번 확인하고 삭제된 사진은 unavailable로 표시한다. 구매자와 회수 주소는 반환하지 않는다. 연결 종료 후 공급 측에 과거 회신을 노출하지 않는다. 구매 측 자기 기록은 클레임 상세의 별도 조회 계약을 따른다. DB §19.29 기준이며 서버 동작 검증은 후속 작업이다.
         */
        get: operations["getTradeReply"];
        put?: never;
        post?: never;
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료와 제공 허가의 사용·무효 여부를 재검사한다. 연결 회수는 미사용 제공 허가를 무효화하며 이미 보낸 바이트는 회수할 수 없다. order_file은 구매 측 시스템이 발주 차수에 생성하고 양측이 볼 수 있다. tracking_import는 공급 측만 업로드·열람한다. claim_attachment는 공급 측이 현재 회신 가능한 해당 클레임에 업로드하며 사진은 구매 측 소유다(R248 초안). 미첨부 사진은 구매 측에 보이지 않으며 첨부 후 양측은 각자 인가 범위에서 열람한다. 바이트 수신·격리·검사와 업무 귀속은 별도이며 검사 완료 및 연결·대상 재검증 후에만 attached로 201을 반환한다. 검사 또는 귀속 실패는 201이나 TradeFile을 반환하지 않는다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료와 제공 허가의 사용·무효 여부를 재검사한다. 연결 회수는 미사용 제공 허가를 무효화하며 이미 보낸 바이트는 회수할 수 없다. 목적별 소유·열람 권한을 현재 연결에서 검사한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 파일 바이트 수신·격리·검사와 업무 귀속은 별도 단계다. 실제 다운로드 직전 현재 세션·연결·게시 대상·가림·만료와 제공 허가의 사용·무효 여부를 재검사한다. 연결 회수는 미사용 제공 허가를 무효화하며 이미 보낸 바이트는 회수할 수 없다. 상대 파일은 바이트 전송 전에 현재 활성 연결·목적·방향·대상 귀속·가림·만료를 검사하고 제공 허가와 접근 기록을 함께 확정한다. 이 기록은 전송 완료나 수신자 열람의 증거가 아니다. 제공 실행 시 허가의 사용·무효 여부와 현재 연결·귀속 상태 attached·목적·방향·가림·만료를 다시 확인하고 withdrawn은 거절하며 회수 시 미사용 허가를 무효화한다. 제공 허가 하나는 전송 시작에 한 번만 소비된다. 회수가 먼저면 미사용 허가는 무효여서 시작하지 못하고 시작 인가가 먼저면 그 허가로 이미 인가된 전송 한 건만 진행한다. 만료·회수·사용된 허가는 재사용하지 못한다. 제공 승인 기록은 전송 완료·수신자 읽음 증거가 아니다. 허가 수명 값은 정하지 않았다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 각 성공 행의 송장 효과·행 결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 실패 행만 수정·재시도한다. 끝난 줄은 해당 행만 실패하고 다른 유효한 행은 저장하며 이 사유로 요청 전체를 409로 거부하지 않는다. 행에 대상 거래·주문 줄의 현재 상태나 판을 내보내지 않는다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
    "/claims/{claimId}/manual-message": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공급처에 직접 전할 취소·반품 안내 조회
         * @description 서버가 판매자전달대기의 출고 중지 문구는 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명, 판매자회수안내대기의 회수 문구는 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명·사유·회수 송장으로 만든다. 세 문구의 이름과 문장은 함께 이 규칙을 따른다(R457~R460, 글의 원본은 COPY). ① 사업자명을 아직 넣지 않았으면 첫 문장 "{상점명}입니다."만 빼고 문구를 준다. ② {상품}과 {판매 옵션}은 판매자가 정한 지금 이름이고, 상품이 연결되지 않은 주문이면 판매처의 상품명만 쓰고 판매 옵션과 품목명은 적지 않는다. {n}개는 내 판매 옵션 수량(판매처 주문 수량 × 상품 연결의 수량 배수), 연결되지 않은 주문이면 판매처 주문 수량이다(R466). 배수는 그 발주를 받은 공급처의 줄에 남긴 것이라 발주 뒤에 바뀐 배수를 쓰지 않는다(§26 읽는 차례). 적어 둔 공급처 품목명이 있고 앞의 이름과 다르면 "주문 {주문번호}"가 든 첫 문장 바로 뒤에 "품목명은 {공급처 품목명}입니다."를 붙이고, 적어 두지 않았거나 같으면 붙이지 않는다. 품목명은 상품에 지금 정해진 공급처가 아니라 그 발주를 받은 공급처의 것이다. ③ 판매처 조회로 취소가 끝난 것이 확인됐을 때만 "{n}개에 취소 요청이 왔습니다" 대신 "{n}개는 취소됐습니다"로 쓴다. ④ 다시 보내 달라는 문구에도 {판매 옵션}을 적는다. ⑤ 판매 옵션이 상품명과 같은 말이면 적지 않는다. ⑥ 보낸 수량을 모르면(optionQuantity=null) 세 문구 모두 "{n}개" 자리에 "건"을 쓴다(R480). 취소 요청은 "주문 {주문번호} {상품} {판매 옵션} 건에 취소 요청이 왔습니다", 취소가 끝난 것이 확인됐으면 "주문 {주문번호} {상품} {판매 옵션} 건은 취소됐습니다", 회수 안내는 "주문 {주문번호} {상품} {판매 옵션} 건에 반품 요청이 왔습니다"(교환이면 교환), 다시 보내 달라는 글은 "출고 중지를 부탁드린 주문 {주문번호} {상품} {판매 옵션} 건은 취소가 없어졌습니다"다. 판매처 주문 수량은 문구에 넣지 않는다. 나머지 문장과 이름을 쓰는 법은 같다. ⑦ R492의 경우 품목명과 수량은 마지막으로 실제 전달된 같은 줄을 따른다. 받은 줄 없이 확정 뒤 첫 전송 전에 제외된 줄만 남았으면 기존 문구의 수량 자리에 "건"을 쓴다. 이 제외만으로 알림 할 일이나 문구를 새로 만들지 않는다(§26). 판매자확인필요는 전하지 않은 채 기한이 지나 들어온 때(TRN-CAN-27)에만 판매자전달대기와 같은 출고 중지 문구로 답하고, 전한 뒤 기한이 지난 때(TRN-CAN-06), 기한이 지난 뒤 전달함을 누른 때(TRN-CAN-47), 직접 출고(TRN-CAN-28)는 409 INVALID_TRANSITION이다. 어느 쪽인지는 그 클레임이 판매자확인필요로 들어온 마지막 상태 전이 사건으로 가린다(T277-168). 사유는 허용된 정형 사유만 사용하며 고객이 쓴 자유 글 사유 원문을 넣지 않는다. 고객철회됨이나 취소거부됨으로 끝난 취소는 그 취소로 생긴 다시 보내 달라고 알리기(shipment_resume_notice)가 열려 있을 때만 다시 보내 달라는 문구를 상점명·주문번호·상품·판매 옵션·수량·공급처 품목명으로 만든다(T277-168). 그 할 일이 닫혔으면 409 INVALID_TRANSITION이다. 돌려보내기에는 전할 문구가 없어 409다. 수취인 이름·연락처·주소를 넣지 않는다. 공급처 연락처는 저장할 자리(supplier_contacts)가 있지만 암호화와 읽는 worker(T277-63)가 아직 없어 null과 이유를 반환한다. 위에 적은 때가 모두 아니면 409 INVALID_TRANSITION이다. 읽기만 하며 클레임 상태를 바꾸거나 전달 여부를 기록하거나 공유 시도를 만들지 않는다. ⑧ 세 문구의 {주문번호}는 그 공급처가 실제로 받은 발주 줄의 자체 발주 번호를 발주 파일과 같은 모양으로 쓴다(DEC-051, COPY). 그 줄 번호가 없으면 "주문 {주문번호} " 부분만 빼고 상품과 다른 문장(품목명 문장 포함)을 유지한다. 옮기기 전후나 교환 재발송의 다른 줄 번호와 판매처 번호를 쓰지 않는다.
         */
        get: operations["getClaimManualMessage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/claims/{claimId}/manual-delivered": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 판매자가 직접 전한 취소·반품 안내 표시
         * @description 대표가 공급처에 직접 전한 사실을 표시한다. 미가입 공급처이거나 살아 있는 거래 연결로 올리지 않은 발주다(BR-024, T277-285). 지금 연결된 공급처인지로 거절하지 않는다. 공유 시도는 요구하지 않으며 seller_mark·대표·사건 시각을 한 번 기록한다. 판매자전달대기와 판매자회수안내대기에서 받고, 전하지 않은 채 기한이 지난 판매자확인필요(그 클레임의 마지막 상태 전이 사건이 TRN-CAN-27)에서도 한 번 받는다(TRN-CAN-47, R416). 이때 클레임 상태는 판매자확인필요 그대로이고 판만 오른다. 새 기한을 세지 않고 할 일은 급한 일로 남으며, 이때부터 공급처는 멈춘 상태다(x-claim-followup-contract). 한 번 누른 뒤(TRN-CAN-47), 전했지만 답이 없어 기한이 지난 때(TRN-CAN-06), 직접 출고(TRN-CAN-28)와 그 밖의 상태는 409 INVALID_TRANSITION이다. 순서는 현재 권한, 같은 요청의 재생(멱등), 표시할 수 없는 상태(409), 판(412)이다. 상태가 맞지 않으면 판이 달라도 409를 먼저 낸다. 같은 키·같은 입력은 최초 결과를 재생하고 같은 키·다른 입력은 409 IDEMPOTENCY_KEY_REUSED다. 다른 키의 경합도 업무 기록은 한 번이며 DB 40001은 412 VERSION_CONFLICT로 바꾼다. 공급처가 실제로 받거나 이행했다는 뜻이 아니다.
         */
        post: operations["markClaimManualDelivered"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/claims/{claimId}/resume-delivered": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 다시 보내 달라고 전했다고 표시
         * @description 살아 있는 거래 연결로 올리지 않은 발주(미가입 공급처 포함)의 공급처에 다시 보내 달라고 직접 전한 판매자가 "전달함"을 누른다(T277-168, T277-285, R398, R421). 경로의 클레임은 고객철회됨이나 취소거부됨으로 끝난 취소이며 HomeTaskDetail.claimId다. 본문은 없다. 그 취소로 생긴 열린 할 일 shipment_resume_notice을 닫고 누른 시각과 사람을 한 번 남긴다. 이 시각부터 공급처는 멈춘 상태가 아니고, 그 발주 줄의 확인 기한도 이 시각부터 센다(SERVICE_SPEC 확인 기한, 저장은 T277-266). 클레임, 이행, 발주서의 상태는 바뀌지 않고 판매처와 공급처에는 아무것도 보내지 않는다. 공급처가 실제로 받았다는 뜻이 아니다. 순서는 현재 권한, 같은 요청의 재생(멱등), 닫을 수 없는 사유(409), 판(412)이다. 사유가 있으면 판이 달라도 409를 먼저 낸다. 같은 키를 다시 보내면 최초 결과를 재생한다. 다른 키로 이미 누른 할 일을 다시 누르면 409 INVALID_TRANSITION과 FOLLOWUP_ALREADY_COMPLETED이고 시각은 바뀌지 않는다. 누르기 전에 취소가 다시 오거나, 송장이 들어오거나, 판매처에서 이미 발송됐거나, 공급처가 품절로 답해 저절로 닫혔으면 409와 FOLLOWUP_AUTO_CLOSED이고 전한 것으로 기록하지 않는다. 취소가 다시 와서 닫힌 것이면 공급처는 여전히 멈춘 상태로 남는다. 새 취소의 저장과 이 요청이 겹치면 먼저 잠근 쪽대로다. 두 요청이 겹치면 상품주문을 잠근 뒤 다시 보아 한 건만 저장하고 DB 40001은 412 VERSION_CONFLICT로 바꾼다. 남의 클레임, 없는 클레임, 보관 기간이 지나 지운 클레임은 모두 404다. 누른 것을 되돌리는 요청은 없다.
         */
        post: operations["markClaimResumeDelivered"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/claims/{claimId}/sent-back": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 회수한 물건을 고객에게 돌려보냈다고 표시
         * @description 도착이나 검수 기록이 있는 반품·교환이 철회되거나 거부된 뒤, 판매자가 물건을 고객에게 돌려보냈다고 "돌려보냈어요"로 표시한다(T277-168, TRN-RET-09·15·16·23·24·25). 도착이나 검수 기록은 이 클레임의 것이거나, 돌려보냈다고 표시하지 않은 앞 클레임의 것이다(R421). 경로의 클레임은 고객철회됨이나 거부완료로 끝난 반품·교환이며 HomeTaskDetail.claimId다. 본문은 없다. 연결된 공급처와 미가입 공급처가 같다. 그 클레임으로 생긴 열린 할 일 send_back_to_customer를 닫고 누른 시각과 사람을 한 번 남긴다. 받는 사람 정보를 가린 뒤에도 누를 수 있고 가린 정보를 다시 보이지 않는다. 클레임, 이행, 가림 시각은 바뀌지 않고 판매처와 공급처에는 아무것도 보내지 않는다. 순서는 현재 권한, 같은 요청의 재생(멱등), 닫을 수 없는 사유(409), 판(412)이다. 사유가 있으면 판이 달라도 409를 먼저 낸다. 같은 키를 다시 보내면 최초 결과를 재생한다. 다른 키로 이미 누른 할 일을 다시 누르면 409 INVALID_TRANSITION과 FOLLOWUP_ALREADY_COMPLETED이고 시각은 바뀌지 않는다. 누르기 전에 같은 주문에 반품이나 교환이 다시 들어와 저절로 닫혔으면 409와 FOLLOWUP_AUTO_CLOSED이고 돌려보낸 것으로 기록하지 않는다. 두 요청이 겹치면 상품주문을 잠근 뒤 다시 보아 한 건만 저장하고 DB 40001은 412 VERSION_CONFLICT로 바꾼다. 남의 클레임, 없는 클레임, 보관 기간이 지나 지운 클레임은 모두 404다. 누른 것을 되돌리는 요청은 없다.
         */
        post: operations["markClaimItemSentBack"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/handoff-file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 직접 전달할 발주 파일 확정과 첫 받기
         * @description 차수를 닫거나 상태를 바꾸기 전에 자격을 검사한다. 확정 전 현재 활성 연결이 없는 공급처만, 확정 후 manual 차수 또는 trade_link 확정 후 연결이 비활성인 차수만 허용한다. 자체 출고와 활성 연결 차수(활성 상태 게시 최종 실패 포함)는 409 INVALID_TRANSITION이며 상태 변경이 없다. 현재 유효한 판이 있으면 새 키도 새 판 없이 현재 판을 제공하고 받은 기록 한 줄만 더한다. 같은 키 재생도 현재 판·보관 기한을 재검사해 대체는 409 INVALID_TRANSITION, 파기는 410 FILE_EXPIRED다. 파일 생성·저장 실패는 503 TEMPORARILY_UNAVAILABLE이며 이미 확정된 전달실패를 유지한다. 동일 키 재호출은 권한·판 검증 뒤 미완료 파일 준비부터 복구하고 전이·파일 판은 중복하지 않는다. 성공된 접수는 현재 판 유효성 확인 후 재생한다. 주문 증가와 재확인 실패는 각각 orders_increased와 recheck_failed이며 파일을 만들지 않는다. ready_for_file의 batchRevision을 예상 판으로 보낸다. 현재 판매자 세션·대표 권한과 차수 소유권을 확인하고 타 판매자의 차수는 404로 가린다. 확정한 차수에 공급처 양식이 있으면 그 양식을, 없으면 기본 열 파일을 사용하며 특정 파일 포맷은 강제하지 않는다. 파일에 판매자 사업자명이 들어가야 하는데 없으면 422 BUSINESS_NAME_REQUIRED다. 공급처 양식의 고정 보내는 사람 값만 있으면 막지 않는다. 조기 요청 전에 차수가 닫히고 이후 주문은 다음 차수에 들어감을 알린다. 누른 순간 재조회해 주문이 늘면 파일을 만들지 않고 다시 확인하게 한다. 확인 불가도 파일을 만들지 않는다. 차수열림이면 PO-01로 닫은 뒤 검토 방식 PO-02·04 또는 자동 방식 PO-03을 거쳐 PO-07을 먼저 확정한다. 검토대기면 PO-04→PO-07을 먼저 확정하고 이미 전달실패면 이 전이를 건너뛴다. 파일 생성은 transaction 밖에서 수행하며 남은 발주 줄과 asset_order_items가 정확히 일치할 때만 현재 파일 판과 첫 받은 기록을 함께 저장한다. 생성 실패는 전달실패와 현재 판 없음으로 남는다. 재생 시 현재 권한과 가림을 재확인한다. 제공 승인과 받은 기록은 바이트 전송 전에 확정하며 전송이 중간에 끊겨도 받은 것으로 본다. 동일 키 재생은 파일 판과 발주 효과를 새로 만들지 않지만 바이트를 다시 제공할 때마다 받은 기록을 남긴다. 다운로드는 전달 표시가 아니며 발주서는 전달함까지 한 건이다. 기본 파일의 상품주문번호 칸과 공급처 양식의 order_item_number 칸에는 그 공급처가 받는 파일의 각 발주 줄 자체 발주 번호를 문자열로 싣는다. 판매처 주문번호는 파일에 넣지 않는다(DEC-051). 번호가 없어 기본 파일을 준비할 수 없으면 파일 바이트나 제공 기록 없이 기존 준비 실패인 503 TEMPORARILY_UNAVAILABLE(retryable=true)을 반환한다.
         */
        post: operations["prepareBatchHandoffFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/handoff-resolution": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 받은 파일 속 취소·이미 발송된 주문의 전달 여부 답변
         * @description 받은 파일에 취소된 주문이나 판매처에서 이미 발송된 주문이 있을 때 파일을 이미 전했는지에 대한 답이다. 멈춰야 할 재발송(TRN-RET-26)과 이미 보냈는지 확인할 주문(TRN-ORD-70, T277-276)도 같은 물음과 같은 답이다. 이미 보냈는지 확인할 주문은 already_delivered면 발주한 것으로 보고 발송 확인을 묻지 않으며, not_delivered면 새 파일에서 빼고 발주대기에 둔 채 "발송 확인"으로 묻는다. 둘 다 있어도 물음과 답은 한 번이고 답은 그 파일 전체에 적용한다(TRN-ORD-61, T277-241). 이미 발송된 주문은 already_delivered면 PO-17·ORD-08 뒤 ORD-53으로, not_delivered면 현재 판을 대체하며 취소된 주문과 같이 빼고 ORD-51로 끝낸다. 같은 transaction으로 확정하며 답하는 사이에 더 발송된 주문도 잠근 뒤 다시 읽어 같은 답을 쓴다. 취소가 열린 주문은 이미 발송됐어도 취소 쪽을 따른다. 아래의 취소 물음 규칙은 이미 발송된 주문의 물음에도 같다. 전달실패·전달 이력 없음·현재 파일 판·그 판 안의 취소 감지됨·해당 주문 발주대기인 경우에만 묻는다. 과거 전달 후 ORD-18로 발주대기에 돌아간 주문은 예전 파일 판에 있어도 다시 묻지 않는다. 공급처→상품주문 UUID 순→발주서 순으로 잠그고 현재 판과 revision을 재확인한다. already_delivered는 PO-17 뒤 파일의 모든 주문 ORD-08, 취소 주문 ORD-12·CAN-23을 한 transaction으로 확정한다. not_delivered는 현재 판 대체, 취소 주문 ORD-05·CAN-02 또는 이미 취소 완료면 ORD-05·CAN-01·ORD-07, 줄 종료·배정 해제 후 PO-33을 확정한다. 남은 주문 0건이면 PO-34로 취소하고 빈 파일은 만들지 않는다. 새 주문은 편입하지 않는다. 새 판을 받기 전에는 전달함이 불가하다. 같은 키·같은 입력은 현재 권한 확인 뒤 revision 검사보다 먼저 결과 재생, 같은 키·다른 입력은 409 IDEMPOTENCY_KEY_REUSED다. 다른 키로 동시에 진 요청은 DB 40001을 412 VERSION_CONFLICT로 바꾸며 업무 기록은 한 번이다. 대체 판은 409 INVALID_TRANSITION, 보관 기한 경과 판은 410 FILE_EXPIRED다.
         */
        post: operations["resolveBatchHandoffCancellation"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/delivered": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 판매자 직접 파일 전달 기록
         * @description 확정된 manual 차수 또는 trade_link 확정 뒤 연결이 비활성인 차수의 manual_file만 허용한다. 자체 출고와 활성 연결 차수(활성 상태 게시 최종 실패 포함)는 409 INVALID_TRANSITION이며 상태 변경이 없다. 기본 파일 GET 또는 파일 준비 POST 성공 응답의 X-File-Id를 downloadFileId로 받아 현재 판매자의 소유권과 같은 판매자·차수의 동결 파일 다운로드 감사 기록을 서버가 다시 확인한 뒤 전달실패를 전달됨(판매자 직접)으로 기록한다. 파일명·저장 경로·Batch.previewFileId에서 ID를 추정하지 않는다. GET 다운로드만으로 전이하지 않으며 기존 확인완료 경계를 유지한다 (TRN-PO-17, SCN-PO-07). X-File-Id와 downloadFileId는 발주서의 현재 불변 파일 판을 가리킨다. 전달 이력이 없고 현재 판에 감지됨인 취소와 발주대기 주문이 있으면 전달 표시를 막고 이미 전했는지 묻는다. 과거 전달 뒤 ORD-18로 발주대기에 돌아간 주문은 이전 판에 있어도 다시 묻지 않는다. 고객 철회 CAN-17 뒤에는 물음이 사라지고 동일 판을 유지한다. 그 주문이 이미 발송됐으면 발송 물음(TRN-ORD-61)으로 바뀌어 계속 묻는다. 이미 전달한 뒤 재전송 실패한 발주의 발주전송된 주문은 물음 없이 CAN-23으로 간다. 공급처→상품주문 UUID 순→발주서를 잠그고 다시 읽으며, 판매자·시각·파일 판을 공유 시도 없이 seller_mark로 한 번 남긴다. 같은 키는 기존 결과를 재생하고 다른 키의 경합도 기록은 한 번이다. DB 40001은 412 VERSION_CONFLICT다. 대체 판은 409 INVALID_TRANSITION, 보관 기한이 지난 판은 410 FILE_EXPIRED로 구분하며 파기된 원본은 재생성하지 않는다. 현재 판의 취소 물음이 있으면 409 CLAIM_OPEN이며 답변 전 승인 안내도 보류한다. 취소 없이 이미 발송된 주문만 있어 묻는 중이면 409 INVALID_TRANSITION이고 errors[0].code는 HANDOFF_ANSWER_REQUIRED다(T277-241). 각 쓰기는 현재 대표·대상 소유권을 재검사하고 같은 키·다른 입력은 409 IDEMPOTENCY_KEY_REUSED다. 같은 키·같은 입력은 revision 검사보다 먼저 최초 성공을 재생하며 다른 키로 동시에 진 요청은 412 VERSION_CONFLICT다.
         */
        post: operations["markBatchDelivered"];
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
         * @description 현재 판매자 세션·대표 권한 및 해당 차수의 소유·가림·만료를 확인한 뒤 기본 발주 파일을 내려준다. 성공 전에 다운로드 감사 기록을 확정한다. 성공 응답 X-File-Id는 실제 제공한 동결 파일을 현재 판매자·차수·다운로드 감사 기록에 결박한 불투명 ID로, 후속 직접 전달 POST의 downloadFileId에 사용한다. 파일명·저장 경로·Batch.previewFileId로 ID를 추정하지 않는다. GET 성공은 차수 상태를 전이하지 않는다. 기존 현재 판이 없으면 GET에서 생성하거나 차수를 닫지 않고 409 FILE_NOT_READY를 반환한다. 선택적 fileId를 생략하면 기존 호출과 같이 현재 판을 내려준다. fileId가 주어지면 같은 판매자·차수의 판인지 확인한다. 대체된 판은 409 INVALID_TRANSITION, 보관 기한이 지나 파기된 판은 410 FILE_EXPIRED다. 타 판매자·알 수 없는 판은 404로 가린다. 파일 판을 다시 받으면 같은 내용이며 mutation_revision은 변하지 않는다. 대체 판과 보관 기한이 지난 판은 서로 다른 사유로 거부하고 파기된 원본은 재생성하지 않는다. 미가입 거래처 전달을 위한 판매자 자신의 파일이며 거래 연결이나 상대 파일 제공 허가를 요구하지 않는다. 기본 파일의 상품주문번호 칸과 공급처 양식의 order_item_number 칸에는 그 공급처가 받는 파일의 각 발주 줄 자체 발주 번호를 문자열로 싣는다. 판매처 주문번호는 파일에 넣지 않는다(DEC-051). 이 계약을 만족하는 현재 판이 없으면 409 FILE_NOT_READY다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
         */
        get: operations["listTradeSupplyProducts"];
        put?: never;
        /**
         * proposeTradeSupplyProduct
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다. 맞아요에서 배수를 고칠 수 있고 본문이나 배수 생략 시 현재 배수를 유지한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 다른 연결 대상은 404로 가리고 회수된 연결의 업무 자료는 차단한다. 타 판매자·알 수 없는 연결은 404로 가리고, 현재 인증된 자기 연결이 회수됐으면 409 TRADE_CONNECTION_REVOKED 및 retryable=false다. 원 호출자·같은 연결·operation·멱등키·지문과 회수 전 완료한 자기 성공 receipt까지 모두 입증된 동일 쓰기 재시도만 409 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 및 retryable=false다. 업무 본문·receipt 식별자·시각은 제공하지 않는다. 쓰기는 현재 세션의 판매자와 대상 연결의 귀속을 효과 직전에 확인하고 회수와 직렬화한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-021: 양측 승인과 활성 거래 연결이 공유·발주의 전제다. 재고 수량·전체 원가·다른 거래처는 공개하지 않는다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다. 거래 연결 회수는 로그인 세션을 유지하며 그 연결의 접근만 즉시 차단한다. 쓰기 직전에 현재 세션·판매자·대표 권한·대상 연결과 귀속을 다시 확인한다.
         */
        post: operations["unlinkTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 받은 제안이나 요청을 상대가 거절한다
         * @description 받은 제안이나 요청을 상대가 거절한다. 승인과 거절 경합은 연결 행에서 한쪽만 성공하며 이미 상태가 바뀐 쪽은 409 INVALID_TRANSITION과 현재 공개 상태를 받는다. 현재 인증·대표·연결·귀속 확인과 같은 요청의 재생을 먼저 검사한다. 회수된 연결과 다른 요청의 멱등키는 기존 거래 오류를 따른다.
         */
        post: operations["declineTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/withdraw": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 내가 낸 제안이나 요청을 제안자가 거둔다
         * @description 내가 낸 제안이나 요청을 제안자가 거둔다. 승인과 거두기 경합은 연결 행에서 한쪽만 성공한다. 승인이 먼저면 거두기는 409 INVALID_TRANSITION과 현재 상태 active를 받고, 거두기가 먼저면 승인은 409와 현재 상태 unlinked를 받는다. 현재 인증·대표·연결·귀속 확인과 같은 요청의 재생을 먼저 검사한다. 회수된 연결과 다른 요청의 멱등키는 기존 거래 오류를 따른다.
         */
        post: operations["withdrawTradeSupplyProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/price-proposals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 공급 측만 기존과 다른 가격을 제안한다
         * @description 공급 측만 기존과 다른 가격을 제안한다. 열린 제안이 있으면 새 제안으로 대체한다. 승인 전과 거절 뒤에는 기존 가격을 쓰고 발주는 멈추지 않는다. 현재 인증·대표·연결·귀속 확인과 같은 요청의 재생을 먼저 검사한다. 회수된 연결과 다른 요청의 멱등키는 기존 거래 오류를 따른다. 같은 가격인지 합의한 공급가와만 비교한다. 합의가 없으면 같은 가격이라는 이유로 거부하지 않는다.
         */
        post: operations["proposeTradeSupplyPrice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/price-proposals/{proposalId}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 구매 측만 열린 공급가 제안을 승인한다
         * @description 구매 측만 열린 공급가 제안을 승인한다. 승인 뒤 게시되는 발주부터 적용하며 이미 게시된 발주는 바뀌지 않는다. 현재 인증·대표·연결·귀속 확인과 같은 요청의 재생을 먼저 검사한다. 회수된 연결과 다른 요청의 멱등키는 기존 거래 오류를 따른다.
         */
        post: operations["approveTradeSupplyPrice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/price-proposals/{proposalId}/decline": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 구매 측만 열린 공급가 제안을 거절한다
         * @description 구매 측만 열린 공급가 제안을 거절한다. 연결과 기존 가격은 유지한다. 현재 인증·대표·연결·귀속 확인과 같은 요청의 재생을 먼저 검사한다. 회수된 연결과 다른 요청의 멱등키는 기존 거래 오류를 따른다.
         */
        post: operations["declineTradeSupplyPrice"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/trade-connections/{connectionId}/supply-products/{linkId}/multiplier": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 수량 배수 변경 전 영향 주문 수 확인
         * @description 구매 측에 아직 게시하지 않은 주문 수와 연결 판을 반환한다. 공급 측은 이 확인 경로를 호출하지 않는다. 공급 측에는 주문 수를 제공하지 않으며 권한 없는 호출은 기존 거래 인가 오류를 따른다.
         */
        get: operations["previewTradeSupplyMultiplier"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 구매 측 수량 배수 변경
         * @description 구매 측만 영향 주문 수를 확인한 뒤 변경한다. 새 배수는 아직 게시하지 않은 주문에만 적용하고 기존 발주 스냅샷은 유지한다. 연결과 권한을 확인하고 같은 요청은 재생한 뒤 예상 판을 검사한다. 확인한 주문 수가 누르는 사이 달라졌으면 409 PENDING_ORDER_COUNT_CHANGED와 현재 수를 반환하고 다시 확인받는다. 기획 회신 전까지 적용한다.
         */
        patch: operations["updateTradeSupplyMultiplier"];
        trace?: never;
    };
    "/trade-connections/{connectionId}/order-lines/{orderLineId}/not-shipped": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 공급 측이 직배송 주문이 나가지 않았음을 확인
         * @description B의 받은 발주 줄과 연결만 지정하고 수량·사건·원장 ID와 예상 판을 받지 않는다. 권한·활성 연결 확인 후 같은 키 재생, B 잔액 잠금 후 재생 재확인, 이미 복원된 출고 확인, 거부 검사, 저장 순서다. 같은 출고는 다른 키로 재호출해도 효과가 한 번이며 현재 B 재고를 반환한다. 원 출고만 남은 복원 가능 수량을 B 단위로 복원하고 누적 상한을 지킨다. 없는 줄과 다른 연결 줄은 동일한 404다. 끊긴 연결은 TRADE_CONNECTION_REVOKED 또는 TRADE_CONNECTION_REVOKED_AFTER_EFFECT 409이며 B는 센 수량으로 조정한다. 거부 우선순위는 INVENTORY_NOT_DEDUCTED, INVENTORY_NOTHING_TO_RESTORE, INVENTORY_NOT_CANCELLED, INVENTORY_NOT_ACTIVE 순이고 오류에는 수량과 시각을 싣지 않는다. A의 취소 정정과 주문 파기는 동일한 INVENTORY_NOT_CANCELLED다. 실제 개방은 T277-155와 해당 서버 기록·B 차감 경로 뒤다.
         */
        post: operations["confirmTradeOrderNotShipped"];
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 양품 0은 처리 결과로 남고 동일 효과는 재생, 다른 양품 수량은 409다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 양품 0은 처리 결과로 남고 동일 효과는 재생, 다른 양품 수량은 409다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다. resume은 재확인 대기이며 이전 잔액이 음수면 retain을 422 INVENTORY_COUNT_REQUIRED로 거부한다. 권한 확인 → 같은 키 재생 → 잔액 잠금 → 예상 판 → method 상태 검사 → 저장 순서다. 꺼져 있고 예전 잔액이 있으면 initial·retain·count는 INVENTORY_RESUME_REQUIRED, 예전 잔액이 없을 때 resume·retain은 INVENTORY_NO_PREVIOUS_BALANCE, 이미 켜진 경우에는 표에 따라 INVENTORY_ALREADY_TRACKING이다. 끔과 이전 잔액 없음 또는 켬과 미입력일 때 count는 받는다. 재확인 대기의 음수 retain은 INVENTORY_COUNT_REQUIRED다. 같은 키 재생은 효과 없이 현재 재고를 반환한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다. 재고 관리가 꺼졌거나 기초 재고 미입력·재확인 대기이면 409 INVALID_TRANSITION으로 거부한다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다. 재고 관리가 꺼졌거나 재확인 대기이면 409 INVALID_TRANSITION이다. 기초 재고 미입력에서는 0 이상 target만 받고 delta는 409 INVALID_TRANSITION으로 거부한다. 기초 재고 미입력의 target은 opening 줄을 만든다.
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
         * @description 매 요청 기존 판매자 세션의 판매자·대표 권한과 대상 귀속을 검사한다. 타 판매자 또는 알 수 없는 옵션은 404로 가린다. 쓰기는 현재 세션의 판매자와 옵션 귀속을 효과 직전에 확인한다. 재생은 현재 권한 재검사 후 원 접수를 확인하고 CAS보다 먼저 처리한다. 활성 연결에서 동일 키의 다른 지문은 409다. 회수 뒤 다른 연결은 404로 가리고, 현재 권한이 확인된 자기 연결에서 키·지문이 다르거나 완료 근거가 없으면 409 TRADE_CONNECTION_REVOKED다. BR-020: 정수 단위·기초 미입력 null·실제 출고 음수 보존·원인 사건 중복 방지·누적 복원 상한. 자동 차감·복원은 확정 사건에서 처리한다. 개인 비활성화는 해당 사람의 모든 세션, 개별 세션 회수는 해당 세션만 차단한다.  쓰기 직전에 현재 세션·판매자·대표 권한·옵션 귀속을 다시 확인한다. 공급자 송장 접수만으로 차감하지 않고 실제 송장 확정·발송 처리 완료에만 차감한다. 반품 회수 완료만으로 복원하지 않고 출고 주체가 양품 수량을 확인·확정해야 한다. 동일 사건과 동일 의미 재생만 기존 효과로 처리하고 사용자 기대 판 충돌은 412다. 현재 인가 뒤 같은 원인과 같은 효과의 성공을 신규 CAS보다 먼저 재생한다. 동일 클레임 줄의 서버 회수 완료 사건과 원 출고를 검증한다. 양품 0도 원장 행 없는 처리 결과로 남고 같은 효과는 재생하며 다른 양품 수량은 409다. 상한 초과·FK·다른 제약 오류는 성공으로 바꾸지 않는다. 사용자 기대 판 충돌만 412이며 일반 DB 직렬화 실패·재시도와 구분한다. 공급자 송장 접수만으로 차감하지 않고 실제 출고 확정 근거로 차감한다. 반품은 출고 주체 회수 완료가 서버에서 확인된 경우에만 양품 확정하며 B2B 근거 기록 명령은 미확정이다. recordReturnHandling이나 replyTradeClaim 자유 텍스트는 회수 완료 증거가 아니다. B2B 출고 주체의 회수 완료 사실 원천과 기록 명령이 승인되기 전 B2B 복원 명령은 거절한다. 취소 미출고 확정은 출고 주체의 나가지 않았어요 확인이다. 직접 출고는 T277-126과 서버 확정 기록 뒤, 직배송은 T277-155 및 서버 기록 뒤에 연다.
         */
        post: operations["confirmInventoryReturnRestoration"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/replenishments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매 옵션의 보충 발주 기록 조회
         * @description 현재 판매자와 옵션 귀속을 확인한다. 열린 기록이 없으면 미입고 합은 0이며 조회 실패는 0으로 표시하지 않는다.
         */
        get: operations["listInventoryReplenishments"];
        put?: never;
        /**
         * 보충 발주 기록 추가
         * @description 재고 관리가 켜지고 현재고를 확인한 옵션에서 적는다. 품절과 불일치에서도 가능하며 먼저 적은 기록부터 입고를 차감한다. 현재 권한 확인 후 같은 키·같은 요청의 효과는 한 번만 적용하고 재호출에는 현재 재고를 반환한다. 재고 관리가 꺼졌거나 확인 전이면 409 INVALID_TRANSITION으로 거부한다. 이 명령은 예상 판을 요구하지 않는다.
         */
        post: operations["createInventoryReplenishment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/replenishments/{replenishmentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 열린 보충 발주의 수량 수정
         * @description 이미 입고된 수량보다 작으면 거절하고 같으면 입고 완료로 닫는다. 날짜와 닫힌 기록은 고칠 수 없다. 예상 판은 이 보충 발주 기록의 판이다. 같은 요청의 효과는 한 번만 적용하고 재호출에는 현재 재고를 반환한다. 이미 들어온 수량보다 작으면 422 INVENTORY_REPLENISHMENT_BELOW_RECEIVED와 receivedQuantity를 반환한다. 닫힌 기록은 409 INVALID_TRANSITION이다.
         */
        patch: operations["updateInventoryReplenishment"];
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/replenishments/{replenishmentId}/close": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 열린 보충 발주 기록 닫기
         * @description 남은 입고를 취소하거나 더 기다리지 않을 때 닫는다. 닫힌 기록은 다시 열지 않는다. 예상 판은 이 기록의 판이다. 같은 요청의 효과는 한 번만 적용하고 재호출에는 현재 재고를 반환한다.
         */
        post: operations["closeInventoryReplenishment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{optionId}/inventory/order-items/{orderItemId}/not-shipped": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 직접 출고 후 전량 취소된 주문이 나가지 않았음을 확인
         * @description 현재 판매자 소유 상품주문의 원 출고와 전량 취소를 서버가 확인한다. 출고에서 이미 복원한 수량을 뺀 만큼만 복원한다. 수량·원장 ID·취소 사건 ID는 받지 않는다. 이미 복원한 출고를 다시 누르면 다른 멱등키여도 효과 없이 현재 재고를 반환한다. 출고 후 판매처가 상품주문을 나눠 새 주문에 출고 원장이 없으면 거절하고 센 수량으로 맞춘다. 직배송 구매 측에는 자기 원장에 원 출고가 없어 INVENTORY_NOT_DEDUCTED다. B는 confirmTradeOrderNotShipped를 쓴다. 실제 직접 출고 개방에는 T277-126과 취소·출고 확정 시각을 기록하는 서버 경로가 필요하며 T277-114는 필요 없다. 권한·대상과 직배송 연결 확인 → 같은 키 재생 → 잔액 잠금과 재생 재확인 → 이미 복원 확인 → 거부 검사 → 저장 순서다. 거부 우선순위는 INVENTORY_NOT_DEDUCTED → INVENTORY_NOTHING_TO_RESTORE → INVENTORY_NOT_CANCELLED → INVENTORY_NOT_ACTIVE이며 오류에 수량·시각을 넣지 않는다.
         */
        post: operations["confirmInventoryOrderNotShipped"];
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
        SellerSessionPage: {
            items: components["schemas"]["SellerSessionSummary"][];
        };
        SellerSessionSummary: {
            id: string;
            current: boolean;
            /** Format: date-time */
            createdAt: string;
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
        /** @description 최초 발급에만 토큰과 확인 코드가 있고 동일 요청 재생에서는 둘 다 null이다. */
        TradeInvitationIssued: {
            invitationId: string;
            /** Format: date-time */
            expiresAt: string;
            token: string | null;
            confirmationCode: string | null;
        };
        /** @description 서버가 초대 만료를 정한다. BR-024에 따라 발급 후 7×24시간이며 확인 코드는 여섯 자리, 다섯 번째 실패에 잠긴다. 클라이언트가 기한을 지정하지 않는다. */
        TradeInvitationCreate: Record<string, never>;
        TradeInvitationAccept: {
            token: string;
            confirmationCode: string;
        };
        /** @description 유효한 확인 코드에서만 초대한 판매자의 사업자명을 반환한다. */
        TradeInvitationVerified: {
            inviterBusinessName: string;
        };
        TradeInvitationLookupProblem: {
            /** Format: uri */
            type: string;
            title: string;
            /** @enum {integer} */
            status: 404 | 410;
            /** @enum {string} */
            code: "NOT_FOUND" | "LINK_EXPIRED";
            traceId: string;
            retryable: boolean;
        } & ({
            /** @constant */
            status?: 404;
            /** @constant */
            code?: "NOT_FOUND";
        } | {
            /** @constant */
            status?: 410;
            /** @constant */
            code?: "LINK_EXPIRED";
        });
        TradeInvitationProblem: {
            /** Format: uri */
            type: string;
            title: string;
            status: number;
            /** @enum {string} */
            code: "INVALID_TRANSITION" | "IDEMPOTENCY_KEY_REUSED" | "TRADE_INVITATION_SELF" | "TRADE_ALREADY_CONNECTED" | "VALIDATION_FAILED" | "SIGNUP_CONSENT_REQUIRED" | "BUSINESS_NAME_REQUIRED";
            traceId: string;
            retryable: boolean;
            /** @enum {string} */
            currentState?: "연결됨" | "초대거둠" | "초대거절됨" | "초대잠김";
            /** @constant */
            currentStateDomain?: "trade_link_invite";
        } & unknown;
        /** @description 상대 내부 식별자는 반환하지 않는다. revision의 DB 투영은 교차 검토 대상. */
        TradeConnection: {
            id: string;
            /** @description 상대 sellers.business_name. 미입력은 null이며 닉네임으로 대체하지 않는다. */
            otherSellerName: string | null;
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
        TradeConflictProblem: components["schemas"]["TradeHiddenTransitionProblem"] | components["schemas"]["TradeVisibleTransitionProblem"] | (components["schemas"]["Problem"] & {
            code?: unknown;
            /** @constant */
            status?: 409;
            currentRevision?: never;
        });
        TradeHiddenTransitionProblem: components["schemas"]["Problem"] & {
            /** @constant */
            type?: "about:blank";
            /** @constant */
            title?: "INVALID_TRANSITION";
            /** @constant */
            code?: "INVALID_TRANSITION";
            /** @constant */
            status?: 409;
            /** @constant */
            retryable?: false;
            /** @constant */
            detail?: "지금은 고칠 수 없어요. 판매자에게 직접 알려 주세요";
            currentState?: never;
            currentStateDomain?: never;
            currentRevision?: never;
            errors?: never;
            retryAfterSeconds?: never;
            accountClosure?: never;
        };
        TradeVisibleTransitionProblem: components["schemas"]["Problem"] & {
            /** @constant */
            code?: "INVALID_TRANSITION";
            /** @constant */
            status?: 409;
            currentRevision?: never;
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
            /** @description BR-021·R180. 게시 시 고정된 B 판매 옵션 단위 수량이며 A 수량 × 적용 배수로 한 번 산출한다. 송장·출고·부분 취소/반품은 이 수량을 쓰며 A 원 주문을 다시 읽거나 배수를 재적용하지 않는다. */
            quantity: number;
        };
        /** @description 현재 연결·게시 귀속과 각 조회 행의 귀속·가림을 확인한 상세. 수취인은 해당 줄에만 속하며 줄별 열람 허가를 기록한다. */
        TradeOrder: {
            id: string;
            connectionId: string;
            /** @enum {string} */
            state: "전달됨" | "확인완료" | "취소됨";
            /** Format: date-time */
            publishedAt: string;
            lines: components["schemas"]["TradeOrderDetailLine"][];
            revision: components["schemas"]["Revision"];
        };
        /** @description 공개된 수신 줄 ID와 해당 줄의 배송 정보만 결합한다. 다른 줄이나 거래 연결의 수취인은 반환하지 않는다. */
        TradeOrderDetailLine: {
            id: string;
            productName: string;
            optionName: string;
            /** @description BR-021·R180. 게시 시 고정된 B 판매 옵션 단위 수량이며 A 수량 × 적용 배수로 한 번 산출하고 송장·출고·부분 취소/반품에서 A 주문 수량이나 배수를 다시 적용하지 않는다. */
            quantity: number;
            /** @description 공급 B 전용. DB can_confirm_not_shipped의 읽기 시점 값이며 명령에서 다시 검사한다. */
            canConfirmNotShipped: boolean;
            /** @description true면 공급처가 송장을 넣기 전에 판매자가 판매처에 송장을 넣어 끝난 줄이다(TRN-ORD-53·54·56, T277-241). 끝날 때 살아 있는 거래 연결로 올린 발주의 줄에만 준다(BR-024, T277-289). 파일로 전했거나 끊긴 옛 연결로 올린 발주는 지금 연결된 공급처라도 받은 발주에 없으므로 보일 줄이 없다. 파일로 전한 발주를 나중에 연결로 다시 올릴 때 이미 끝난 줄은 올리지 않으므로 그 줄도 받은 발주에 없다. 화면은 "판매자가 판매처에 송장을 넣었어요. 직접 보낸 주문이 아니면 보내지 마세요"를 보인다. 판매처의 송장번호와 발송 시각, 판매자가 누른 표시는 공급처에 주지 않는다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다. null은 쓰지 않는다. */
            sellerShippedOnMarketplace?: boolean;
            recipient: components["schemas"]["TradeOrderRecipient"];
            /** @description 해당 발주 줄 이행의 판. 유효하지 않거나 다른 공급처로 넘어간 줄은 null이며 숫자가 회신 가능함을 보장하지 않는다. */
            revision: components["schemas"]["Revision"] | null;
            /** @description 이 연결에서 자기 발주 줄에 남긴 회신 공개 ID를 target_version 오름차순으로 반환한다. 과거 확인 회신도 포함한다. */
            ownReplyIds: string[];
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
        TradeVersionConflict: components["schemas"]["Problem"] & {
            /** @constant */
            code?: "VERSION_CONFLICT";
            /** @constant */
            status?: 412;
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
        /** @description DB §19.29.10의 상대 회신 상태와 클레임 판을 투영한다. 재발송이 다른 공급처로 간 때부터 원 공급처는 done이며 뒤에 품절로 돌아와도 바뀌지 않는다. */
        TradeClaim: {
            id: string;
            connectionId: string;
            orderId: string;
            orderLineId: string;
            /** @enum {string} */
            kind: "cancel" | "return" | "exchange";
            /**
             * @description 출고 중지 대기·중지함 정정 가능·도착 대기·검수 대기·검수 가능 또는 정정 가능·회신 끝 순서다. 판매처 원 상태가 아니다.
             * @enum {string}
             */
            replyState: "stop_pending" | "stopped_correctable" | "arrival_pending" | "inspection_pending" | "inspection_correctable" | "done";
            /**
             * Format: date-time
             * @description trade_link_claims.reply_due_at의 상대 회신 기한. 회신 끝이면 null이며 기한 경과만으로 늦은 답을 거부하지 않는다.
             */
            replyDueAt: string | null;
            revision: components["schemas"]["Revision"] | null;
            /** @description 현재 활성 연결에서 본인이 보낸 이 클레임의 회신 공개 ID를 target_version 오름차순으로 반환한다. */
            ownReplyIds: string[];
            /** @description 반품·교환 검수 사진에서 현재 HEIC 업로드 운영 관문이 열려 있으면 true다. 취소 클레임은 null이다. 업로드 시 서버가 현재 관문을 다시 확인한다. */
            inspectionPhotoHeicEnabled: boolean | null;
        } & (unknown & unknown & unknown & unknown);
        TradeOrderUnavailable: {
            /** @enum {string} */
            reasonCode: "sold_out" | "discontinued" | "undeliverable_area";
        } | {
            /** @constant */
            reasonCode: "custom";
            reason: string;
        };
        /** @description 상품주문별 회신의 접수 또는 원본 파기 후 결과·완료 시각이다. 검수 사진 부재 표지는 이 회신에 없다. */
        TradeLineReplyReceipt: {
            replyId: string;
        } | {
            /** @constant */
            result: "completed";
            /** Format: date-time */
            completedAt: string;
        };
        /** @description 완료는 회신 접수의 완료이며 판매처 처리 완료가 아니다. 재생에 사진 부재만 표시하거나 원본 파기 뒤 접수 결과·완료 시각만 돌려준다. 파기된 식별자·원문·파일 URL을 복원하지 않는다. */
        TradeReplyReceipt: {
            replyId: string;
        } | {
            replyId: string;
            /** @constant */
            photosUnavailable: true;
        } | {
            /** @constant */
            result: "completed";
            /** Format: date-time */
            completedAt: string;
        };
        /** @description 회수 도착·검수·출고 중지만 받는다. 교환 재고 없음은 재발송 줄의 품절 한 번으로 처리한다. */
        TradeClaimReply: {
            /** @constant */
            kind: "stop";
            /** @constant */
            result: "stopped";
        } | {
            /** @constant */
            kind: "stop";
            /** @constant */
            result: "already_shipped";
            tracking: {
                deliveryCompanyId: string;
                trackingNumber: string;
            };
        } | {
            /** @constant */
            kind: "arrival";
        } | {
            /** @constant */
            kind: "inspection";
            /** @constant */
            result: "normal";
            photoFileIds?: string[];
        } | {
            /** @constant */
            kind: "inspection";
            /** @constant */
            result: "abnormal";
            detail?: string;
            photoFileIds: string[];
        };
        /** @description 현재 활성 연결의 자기 회신만 반환한다. 글과 사진은 가림 뒤 null 또는 unavailable이다. 발생 시각과 종류·결과는 남는다. */
        TradeReplyView: {
            replyId: string;
            /** @constant */
            kind: "confirm";
            /** @constant */
            result: "confirmed";
            /** Format: date-time */
            occurredAt: string;
        } | ({
            replyId: string;
            /** @constant */
            kind: "unavailable";
            /** @enum {string} */
            reasonCode: "sold_out" | "discontinued" | "undeliverable_area" | "custom";
            reason: string | null;
            /** Format: date-time */
            occurredAt: string;
        } & unknown) | {
            replyId: string;
            /** @constant */
            kind: "can_ship";
            /** Format: date-time */
            occurredAt: string;
        } | {
            replyId: string;
            /** @constant */
            kind: "stop";
            /** @constant */
            result: "stopped";
            /** Format: date-time */
            occurredAt: string;
        } | {
            replyId: string;
            /** @constant */
            kind: "stop";
            /** @constant */
            result: "already_shipped";
            /** Format: date-time */
            occurredAt: string;
            tracking: {
                deliveryCompanyId: string;
                trackingNumber: string;
            };
        } | {
            replyId: string;
            /** @constant */
            kind: "arrival";
            /** Format: date-time */
            occurredAt: string;
        } | ({
            replyId: string;
            /** @constant */
            kind: "inspection";
            /** @enum {string} */
            result: "normal" | "abnormal";
            /** Format: date-time */
            occurredAt: string;
            detail: string | null;
            photos: ({
                /** @constant */
                state: "available";
                /** @description 거래 파일 공개 ID */
                fileId: string;
            } | {
                /** @constant */
                state: "unavailable";
            })[];
        } & (unknown & unknown));
        TradeFile: {
            id: string;
            connectionId: string;
            /**
             * @description 거래 업무 귀속 상태이며 바이트 저장·격리·검사 상태가 아니다.
             * @enum {string}
             */
            state: "attached" | "withdrawn";
            /** @enum {string} */
            purpose: "order_file" | "tracking_import" | "claim_attachment";
            /**
             * @description 용도별 고정 표시명이다. 원 파일명이나 저장 경로를 사용하지 않는다.
             * @enum {string}
             */
            name: "발주 파일" | "송장 업로드 파일" | "검수 사진";
            revision: components["schemas"]["Revision"];
        } & (unknown & unknown & unknown);
        TradePhotoBytesProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 413;
            /** @constant */
            code?: "PAYLOAD_TOO_LARGE";
            /** @constant */
            detail: "사진이 너무 커서 올릴 수 없어요. 카메라 설정에서 사진 크기를 줄여 다시 찍거나, 사진을 화면에 띄우고 캡처해서 올려 주세요";
        };
        /** @description HEIC 관문이 닫힌 동안 두 번째 문구를, 열린 동안 첫 번째 문구를 쓴다. */
        TradePhotoFormatProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 415;
            /** @constant */
            code?: "FILE_TYPE_UNSUPPORTED";
            /** @enum {string} */
            detail: "JPG, PNG, HEIC 사진만 올릴 수 있어요" | "JPG, PNG 사진만 올릴 수 있어요";
        };
        /** @description 거래 검수 사진의 원본 대표 사진 가로 곱하기 세로. 회전 정보로 바꾸지 않는다. */
        TradeInspectionPixelCount: number;
        TradePhotoUploadProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 422;
        };
        TradeInspectionWaitProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 503;
            /** @constant */
            code?: "TEMPORARILY_UNAVAILABLE";
            /** @constant */
            retryable?: true;
        };
        /** @description 공급 측만 tracking_import와 해당 클레임 첨부를 업로드한다. 시스템 생성 order_file은 이 입력으로 업로드하지 않는다. */
        TradeFileUpload: {
            /** @constant */
            purpose: "tracking_import";
            /** Format: binary */
            file: string;
        } | {
            /** @constant */
            purpose: "claim_attachment";
            /** Format: binary */
            file: string;
            /** @description 해당 연결의 클레임 공개 참조 */
            claimId: string;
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
            /** @description 가져오기 행 자신의 판이며 대상 거래·주문 줄의 판이 아니다. */
            revision: components["schemas"]["Revision"];
        };
        TradeImportCreate: {
            fileId: string;
        };
        TradeTrackingRowUpdate: {
            tracking: components["schemas"]["TradeTracking"];
        };
        TradeTrackingImportConflictProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 409;
            /** @enum {unknown} */
            code?: "TRADE_CONNECTION_REVOKED" | "TRADE_CONNECTION_REVOKED_AFTER_EFFECT" | "IDEMPOTENCY_KEY_REUSED";
            currentStateDomain?: never;
            currentState?: never;
            currentRevision?: never;
        };
        ClaimManualMessage: {
            /** @description 공급처가 실제로 받은 발주 줄의 자체 발주 번호를 쓰는 서버 생성 문구. 번호가 없으면 번호 부분만 뺀다. 판매처 원래 주문번호와 수취인 개인정보는 없다. */
            message: string;
            supplierContact: null;
            /** @constant */
            supplierContactUnavailableReason: "supplier_contact_storage_pending";
            /** @description 문구의 "{n}개"에 쓴 수(R466, T277-341). 실제 전달이 있으면 품목명과 수량을 마지막으로 받은 같은 줄에서 읽는다. 실제 수량을 모르거나, 어느 차수에도 받은 줄이 없고 확정 뒤 첫 전송 전에 제외된 줄만 남으면 null이고 기존 문구의 그 자리는 "건"이다(R480·R492). 다른 경우의 연결되지 않은 주문은 판매처 주문 수량을 쓴다. 판매처 주문 수량이 있으면 판매자 화면의 문구 위에 "수량 확인 못 함(판매처 주문 {listingQuantity}개)"와 "보낸 수량을 확인하지 못해 문구에서 뺐어요. 필요하면 적어서 보내 주세요"를 보인다. 필드가 없으면 모름이 아니라 이 값을 내지 않는 옛 서버이고, 화면은 문구만 보인다. */
            optionQuantity?: number | null;
            /** @description 판매처 주문 수량(T277-341). 문구에 넣지 않고 수량을 모를 때 화면에만 보인다. null은 직접 입력처럼 내 판매 옵션으로 적은 주문이라 판매처 주문 수량이 없는 것이다. 필드가 없으면 옛 서버다. */
            listingQuantity?: number | null;
        } & unknown;
        /** @description 조회·판매자 안내 모델이다. approve/reject/cancel 요청 API는 없다. 환불은 판매처 값만 표시한다. */
        Claim: {
            /** @description 상세 조회에서 includeTradeInspectionReplies=true로 요청한 경우에만 포함. 같은 클레임의 거래 검수 회신을 target_version 오름차순으로 반환한다. 사진은 실제 첨부된 것만 포함한다. 다른 기존 응답과 목록에는 포함하지 않는다. */
            tradeInspectionReplies?: components["schemas"]["BuyerTradeInspectionReply"][];
            /** @description 현재 받은 파일의 취소 물음에 대한 답변 전이면 true이며 판매처 취소 승인 안내를 표시하지 않는다. CAN-17 고객 철회로 취소 물음이 사라지면 false이며 기존 파일 판은 바뀌지 않는다. 실제 승인 완료를 뜻하지 않는다. */
            approvalGuidanceWithheld?: boolean;
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            revision: components["schemas"]["Revision"];
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            orderItemId: string;
            productName: string;
            optionName: string;
            /** @enum {string} */
            kind: "CANCEL" | "RETURN" | "EXCHANGE" | "ORDER_CANCELED";
            rawState: string;
            cancelState: components["schemas"]["CancelState"] | null;
            returnState: components["schemas"]["ReturnState"] | null;
            reason: string;
            /** @description 판매처가 준 실제 클레임 생성·요청 시각(RFC 3339 UTC, Z 표기). 확인된 시각이 없으면 null이다. 최초 감지나 이행종결의 대체 시각을 쓰지 않는다(R124). */
            occurredAt: string | null;
            /**
             * Format: date-time
             * @description 신뢰된 커넥터가 이 데이터를 실제로 조회해 관측한 시각(RFC 3339 UTC, Z 표기). DB 수용·기록 시각은 별도다.
             */
            observedAt: string;
            dueAt: string | null;
            /** @description 같은 클레임에서 회신 종류와 상관없이 마지막으로 기록된 회신의 허용된 정형 결과다. 회신이 없거나 정형 결과를 제공할 수 없으면 null이다. */
            supplierResponse: string | null;
            /** @description supplierResponse와 같은 회신이 실제 일어난 시각이다. 회신은 recorded_at 내림차순, 같은 시각이면 ID 오름차순으로 고른다. 회신이 없으면 null이다. */
            supplierRespondedAt: string | null;
            collectionTracking: components["schemas"]["Tracking"] | null;
            /** @description 최신 검수 사건의 결과. 거래 검수는 이력의 target_version이 가장 큰 회신이며 직접 기록이 최신이면 그 기록을 쓴다. 검수가 없으면 null이다. */
            inspection: ("정상" | "이상") | null;
            photoFileIds: string[];
            replacementOrderItemId: string | null;
            refundRawState: string | null;
            refundAmount: components["schemas"]["Money"] | null;
            externalUrl: string | null;
        };
        /** @description 구매자 소유 클레임의 거래 검수 회신. 사진 ID는 거래 공개 ID가 아니라 구매자 file_assets ID다. 파기된 글은 null, 사진은 ID 없는 unavailable이다. */
        BuyerTradeInspectionReply: {
            /** @enum {string} */
            result: "normal" | "abnormal";
            /** Format: date-time */
            occurredAt: string;
            /** @description 미작성과 삭제 모두 null이며 이 값만으로 구별할 수 없다. */
            detail: string | null;
            photos: ({
                /** @constant */
                state: "available";
                /** @description 구매자 소유 file_assets ID */
                fileId: string;
            } | {
                /** @constant */
                state: "unavailable";
            })[];
        };
        /** @enum {string} */
        CancelState: "감지됨" | "판매자전달대기" | "출고확인중" | "판매자확인필요" | "판매처처리가능" | "출고됨" | "취소완료" | "취소거부됨" | "고객철회됨" | "출고후취소확인";
        /** @enum {string} */
        ReturnState: "접수감지" | "판매자회수안내대기" | "회수진행" | "검수대기" | "판매처처리대기" | "재발송대기" | "처리완료" | "거부완료" | "고객철회됨";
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
        /** @description 원 단위 정수. null은 정보 없음이며 0원과 다르다. */
        Money: {
            /** @enum {string} */
            currency: "KRW";
            amount: number;
        };
        /** @description 클레임이 끝난 뒤의 할 일을 닫은 결과(T277-168). 받는 사람 정보, 공급처 연락처, 보낼 문구를 담지 않는다. 클레임과 이행의 상태는 바뀌지 않는다. */
        ClaimFollowupResult: {
            /** @description 이미 끝난 클레임. 경로의 claimId와 같다. */
            claimId: string;
            orderItemId: string;
            /** @description 클레임의 판(Claim.revision). 할 일을 닫아도 클레임은 바뀌지 않으므로 보낸 판과 같다. */
            revision: components["schemas"]["Revision"];
            /**
             * @description 닫은 할 일의 종류. HomeTaskDetail.claimTask와 같은 문자열이다.
             * @enum {string}
             */
            taskKind: "shipment_resume_notice" | "send_back_to_customer";
            /**
             * Format: date-time
             * @description 누른 시각. 그 할 일의 TRN-EXC-02 사건 시각과 같다. shipment_resume_notice면 그 발주 줄의 확인 기한을 이 시각부터 센다.
             */
            completedAt: string;
        };
        /** @description 할 일을 닫지 못한 사유 하나(T277-168). FOLLOWUP_ALREADY_COMPLETED는 이미 누른 할 일, FOLLOWUP_AUTO_CLOSED는 누르기 전에 저절로 닫힌 할 일(취소나 반품·교환이 다시 왔거나, 송장이 들어왔거나, 판매처에서 이미 발송됐거나, 공급처가 품절로 답함), STATE_NOT_ELIGIBLE은 그 클레임으로 이 할 일이 열린 적이 없는 것이다. 화면은 홈을 다시 읽어 지금 할 일을 보이고, 사유의 글(x-claim-followup-contract의 writes.reasonLines, R418)을 다시 읽은 뒤에도 보인다. 글은 code로 고르고 message를 그대로 보이지 않는다. message에 받는 사람 정보를 넣지 않는다. */
        ClaimFollowupConflict: components["schemas"]["Problem"] & {
            /** @constant */
            status: 409;
            /** @enum {unknown} */
            code: "INVALID_TRANSITION" | "IDEMPOTENCY_KEY_REUSED";
        };
        /** @description 현재 판매자·차수·다운로드 감사 기록에 결박된 실제 제공 불변 파일 판 batch_handoff_files.id의 불투명 ID이며 file_assets.id가 아니다. */
        BasicOrderFileId: string;
        /** @description 보내지 않았고 새로 읽은 주문 수와 읽은 시각이다. */
        DispatchIncreasedResult: {
            batchId: string;
            /** @constant */
            outcome: "orders_increased";
            addedOrderCount: number;
            currentOrderCount: number;
            /** Format: date-time */
            asOf: string;
        };
        /** @description 확인하지 못해 보내지 않았다. 화면의 이전 값과 시각을 유지한다. */
        DispatchRecheckFailedResult: {
            batchId: string;
            /** @constant */
            outcome: "recheck_failed";
        };
        BatchHandoffResolution: {
            /** @enum {string} */
            decision: "already_delivered" | "not_delivered";
            fileId: components["schemas"]["BasicOrderFileId"];
        };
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
        /** @description 같은 판매자·차수·현재 파일 판의 서버 다운로드 감사 기록을 다시 확인한다. */
        ManualBatchDeliveredInput: {
            /** @constant */
            method: "manual_file";
            /** @description 기본 발주 파일 GET 또는 직접 파일 준비 성공 응답 X-File-Id의 불변 파일 판 값. */
            downloadFileId: components["schemas"]["BasicOrderFileId"];
        };
        /** @description 제안·승인·재확인 필요·해제 상태를 구별한다. 공유 상태는 현재 B 원천을 읽어 계산하며 품절 예외·사건 전파와 구분하고 시간 상한을 정하지 않는다. */
        TradeSupplyProductPage: {
            items: components["schemas"]["SupplyProductLink"][];
            nextCursor: string | null;
        };
        /** @description ownOptionId는 호출자의 옵션만, otherOptionReference는 이 연결에서만 유효한 불투명 참조다. 다른 판매자의 내부 상품·옵션 ID, 정확 재고·전체 원가·다른 거래처 데이터는 반환하지 않는다. otherOptionReference는 같은 연결의 상대 공급/구매 끝 행 공개 참조이며 상대 끝이 없으면 null이다. */
        SupplyProductLink: {
            id: string;
            connectionId: string;
            /** @enum {string} */
            proposerSide: "supplier" | "buyer";
            /**
             * @description 현재 권한을 확인한 호출자의 이 연결에서의 역할.
             * @enum {string}
             */
            viewerSide: "buyer" | "supplier";
            ownOptionId: string | null;
            otherOptionReference: string | null;
            /** @description 구매 측 호출자에게 구매 측 끝이 있을 때만 현재 배수를 반환한다. 공급 측 호출자 또는 구매 측 끝이 없으면 null이며 미연결 제안과 과거 발주에 기본값을 보충하지 않는다. 상대 재고 수량이 아니다. */
            quantityMultiplier: number | null;
            /** @description 공급 측이 구매 측 요청에서 볼 상품명. 판매처명·판매가는 제외한다. */
            buyerProductName?: string | null;
            /** @description 공급 측이 구매 측 요청에서 볼 옵션명. */
            buyerOptionName?: string | null;
            /** @description 공급 측이 보는 구매 측의 배수. 구매 측 끝이 없으면 null이다. */
            buyerQuantityMultiplier?: number | null;
            /** @description 이 거래 연결에서 합의한 공급가. null은 미입력이다. */
            agreedSupplyPriceKrw: number | null;
            /** @description 이 거래 연결의 열린 가격 제안. 없으면 null이다. */
            priceProposal: components["schemas"]["TradeSupplyPriceOffer"] | null;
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
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        TradeSupplyPriceOffer: {
            id: string;
            unitPriceKrw: number;
        };
        /** @description 제안자는 자기 옵션만 지정하며 상대 옵션을 본문으로 지정하지 않는다. 공급가는 공급 측, 배수는 구매 측만 적는다. */
        SupplyProductProposal: {
            /** @constant */
            proposerSide: "supplier";
            ownOptionId: string;
            /** @description 공급 측이 적는 제안 단가. 비우면 구매 측 자체 공급가를 쓴다. */
            supplyPriceKrw?: number | null;
        } | {
            /** @constant */
            proposerSide: "buyer";
            ownOptionId: string;
            /**
             * @description 구매 측 판매 옵션 1개에 대응하는 공급 측 수량
             * @default 1
             */
            quantityMultiplier: number;
        };
        TradeSupplyTransitionProblem: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 409;
            /** @constant */
            code: "INVALID_TRANSITION";
            traceId: string;
            /** @constant */
            retryable: false;
            /** @enum {string} */
            currentState: "proposed" | "active" | "reconfirmation_required" | "unlinked";
            /** @constant */
            currentStateDomain: "trade_supply";
        };
        /** @description 내 요청의 최종 승인에서 ownOptionId가 요청 때 옵션과 다르면 409 INVALID_TRANSITION으로 거부한다. 반대편 판매자는 자기 옵션만 고른다. 구매 측은 배수를 정하고 공급 측은 공급가를 적거나 비운다. 공급가가 적힌 요청 수락은 구매 측의 최종 승인 전까지 연결되지 않는다. */
        SupplyProductApproval: {
            ownOptionId: string;
            /** @description 구매 측 승인에서만 허용한다. 받은 제안에서 생략하면 1이며 내 요청 최종 승인에서 생략하면 요청 배수를 유지한다. */
            quantityMultiplier?: number;
            /** @description 공급 측 요청 수락에서만 허용한다. 값을 적으면 구매 측 최종 승인을 기다린다. */
            supplyPriceKrw?: number | null;
        };
        TradeSupplyReconfirmation: {
            /** @description 생략하면 현재 배수를 유지한다. */
            quantityMultiplier?: number;
        };
        TradeSupplyPriceProposal: {
            /** @description 공급 단위의 정수 원화 단가 */
            unitPriceKrw: number;
        };
        TradeSupplyMultiplierPreview: {
            pendingOrderCount: number;
            revision: components["schemas"]["Revision"];
        };
        TradeSupplyMultiplierUpdate: {
            quantityMultiplier: number;
            /** @description 변경 전에 판매자에게 보여 확인받은 주문 수 */
            confirmedPendingOrderCount: number;
        };
        TradeSupplyCountChangedProblem: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 409;
            /** @constant */
            code: "PENDING_ORDER_COUNT_CHANGED";
            traceId: string;
            /** @constant */
            retryable: false;
            pendingOrderCount: number;
        };
        /** @description BR-020: 미입력과 재확인 대기는 다르며 이 동안 자동 차감·복원·알림·추천을 중지한다. 미입고 진행 수량이나 산식 필수값 미확인은 0으로 대체하지 않고 recommendation=null이다. */
        OptionInventory: {
            optionId: string;
            /** @enum {string} */
            managementState: "uninitialized" | "active" | "disabled" | "reconfirmation_required";
            /** @description 미입력·관리 끔·재확인 대기는 null. 활성 추적의 실제 출고로 생긴 음수는 보존. */
            quantity: number | null;
            /** @description 재확인 대기에서만 제공하는 이전 잔액이며 음수를 허용한다. */
            previousQuantity?: number;
            safetyStock: number | null;
            targetStock: number | null;
            manualOutOfStock: boolean;
            /** @enum {string} */
            stockStatus: "unknown" | "normal" | "low_stock" | "out_of_stock" | "discrepancy";
            recommendation: components["schemas"]["InventoryRecommendation"] | null;
            /** @description 열린 보충 발주 기록이 있는지(T277-251, R360). true일 때만 화면이 "발주 진행 중"을 쓴다. 필드가 없으면 옛 서버이고 null은 기록을 읽지 못한 것이다. 추천 0과 들어올 수량 0의 값은 그대로다. 관리를 꺼도 열린 기록은 남으므로 관리 상태와 상관없이 준다. */
            hasOpenReplenishment?: boolean | null;
            revision: components["schemas"]["Revision"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 품절·안전재고 부족 시 표시 전용. max(기준 목표 - 현재고 - 미입고 발주, 0). 기존 목표가 없거나 안전재고 이하면 목표를 없는 것으로 보고 안전재고의 두 배를 쓴다. 안전재고도 없으면 기준이 없어 recommendation은 null이다. */
        InventoryRecommendation: {
            quantity: number;
            currentStock: number;
            safetyStock: number | null;
            targetStock: number | null;
            effectiveTarget: number;
            pendingInbound: number;
        };
        InventoryCommandConflict: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 409;
            /** @enum {unknown} */
            code: "INVENTORY_NOT_DEDUCTED" | "INVENTORY_NOTHING_TO_RESTORE" | "INVENTORY_NOT_CANCELLED" | "INVENTORY_NOT_ACTIVE" | "INVENTORY_RESUME_REQUIRED" | "INVENTORY_NO_PREVIOUS_BALANCE" | "INVENTORY_ALREADY_TRACKING";
            traceId: string;
            /** @constant */
            retryable: false;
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
            /** @description 이 원장 행 적용 직후의 현재고. 음수를 보존한다. */
            balanceAfter: number;
            /**
             * @description DB source_kind. 수동·재개는 원천 객체가 없다.
             * @enum {string}
             */
            sourceType: "order_item" | "trade_inbound_line" | "manual" | "tracking_resume" | "carried_balance";
            /** @description DB source_ref. 호출 판매자 소유 주문줄·수신 행·클레임의 참조만 제공하며 수동·재개는 null이다. 상대 테넌트 ID는 제공하지 않는다. */
            sourceId: string | null;
            recordedAt: string | null;
            /** @description 이 출고 뒤에 수량을 다시 센 기록이 있는지(T277-251, R360). kind=dispatch인 줄에만 준다. true면 화면이 "나가지 않았어요" 위에 다시 센 수량에 이미 들어 있을 수 있다고 알린다. 판매자와 거래처가 각자 자기 원장에서 같은 뜻으로 읽는다. 필드가 없으면 옛 서버이거나 출고 줄이 아니고 null은 모르는 것이다. */
            recountedAfterDispatch?: boolean | null;
            /**
             * @description 되돌린 까닭(TRN-ORD-60·62, T277-276). kind=reversal인 줄에만 준다. supplier_did_not_ship이면 화면은 "보내지 않은 주문이라 되돌림"으로 적는다. 연결된 공급처가 자기 재고 이력에서 보며, 원인은 그 공급처가 받은 발주 줄(trade_inbound_line)이다. 필드가 없으면 그 밖의 되돌림이거나 옛 서버다. 판매자 이름, 금액, 누른 사람은 이 이력에 없다.
             * @enum {string}
             */
            reversalReason?: "supplier_did_not_ship";
        } & (unknown & unknown & unknown & unknown);
        InventoryValidationProblem: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 422;
            /** @enum {unknown} */
            code: "INVENTORY_BELOW_ZERO" | "INVENTORY_COUNT_REQUIRED" | "INVENTORY_TARGET_NOT_ABOVE_SAFETY" | "INVENTORY_REPLENISHMENT_BELOW_RECEIVED";
            traceId: string;
            /** @constant */
            retryable: false;
            maxReducibleQuantity?: number;
            receivedQuantity?: number;
            requestedSafetyStock?: number | null;
        } & (unknown & unknown & unknown);
        /** @description 최종 요청값의 targetStock은 null이거나 safetyStock이 null이면 0보다, 숫자면 해당 값보다 커야 한다. 부적합하면 422 INVENTORY_TARGET_NOT_ABOVE_SAFETY와 이번에 보낸 requestedSafetyStock을 반환한다. 안전재고 인상 시 목표도 같은 요청에서 높이거나 null로 비운다. */
        InventorySettings: {
            safetyStock: number | null;
            targetStock: number | null;
            manualOutOfStock: boolean;
        };
        /** @description 최초는 기초 수량 입력 전 null로 유지. resume은 다시 켠 뒤 재확인 대기에 둔다. 기존 잔액이 음수면 retain을 거부하고 센 수량을 입력한다. */
        InventoryActivation: {
            /** @constant */
            method: "initial";
        } | {
            /** @constant */
            method: "resume";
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
            /**
             * @description true이면 보충 발주를 줄이지 않는 입고다. 생략하면 기존 입고처럼 열린 보충 발주를 적은 순서대로 줄인다.
             * @default false
             */
            replenishmentUnrelated: boolean;
        };
        InventoryAdjustmentInput: {
            delta: number;
        } | {
            target: number;
        };
        /** @description 서버에 기록된 출고 주체의 회수 완료 사건과 같은 클레임 줄·원 출고 귀속을 검사한다. 클레임 줄당 한 번 처리한다. 양품 0도 원장 행 없이 이미 처리한 결과로 남으며 같은 효과는 재생하고 다른 양품 수량은 409 충돌이다. B2B 회수 완료 원천이 승인되기 전에는 B2B 복원을 열지 않는다. */
        InventoryReturnInput: {
            claimId: string;
            /** @description 현재 판매자 범위의 해당 클레임 줄 참조. */
            claimLineId: string;
            /** @description 서버가 발급한 회수 완료 사건의 참조. 서버가 클레임 줄에서 직접 찾은 사건과 같아야 하며 요청 참조가 멱등 기준을 정하지 않는다. */
            returnCollectionEventId: string;
            shipmentId: string;
            /** @description R180 거래 복원 시 게시된 B 판매 옵션 단위의 양품 수량이다. B 원 출고 범위 안에서만 처리한다. */
            goodQuantity: number;
        };
        InventoryReplenishmentPage: {
            items: components["schemas"]["InventoryReplenishment"][];
            nextCursor: string | null;
            /** @description 확인한 열린 기록의 미입고 합. 읽기 실패로 모르면 null이며 빈 기록은 0이다. */
            pendingInbound: number | null;
        };
        /** @description 남은 수량은 quantity에서 receivedQuantity를 뺀 값이다. 받은 수량은 주문 수량을 넘지 않는다. 두 필드의 비교는 서버가 검사한다. */
        InventoryReplenishment: {
            id: string;
            quantity: number;
            receivedQuantity: number;
            /** Format: date */
            orderedOn: string;
            /** Format: date-time */
            createdAt: string;
            /** Format: date-time */
            closedAt: string | null;
            /** @enum {string|null} */
            closeReason: "received" | "seller" | null;
            revision: components["schemas"]["Revision"];
        } & unknown;
        InventoryReplenishmentCreate: {
            quantity: number;
            /**
             * Format: date
             * @description 판매자가 적은 주문 날짜
             */
            orderedOn: string;
        };
        InventoryReplenishmentUpdate: {
            /** @description 이미 입고된 수량 이상이어야 한다. */
            quantity: number;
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
        /** @description 거래 회신 또는 초대 오류 (400) */
        TradeDraftError400: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (401) */
        TradeDraftError401: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (403) */
        TradeDraftError403: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 알 수 없거나 토큰이 일치하지 않는 초대. */
        TradeInvitationError404: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeInvitationLookupProblem"];
            };
        };
        /** @description 초대 종결·잠김, 멱등 충돌, 자기 초대 또는 TRADE_ALREADY_CONNECTED. 자기 초대에는 남은 횟수나 코드 일치 정보를 제공하지 않는다. */
        TradeInvitationError409: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeInvitationProblem"];
            };
        };
        /** @description 만료된 초대. */
        TradeInvitationError410: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeInvitationLookupProblem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (429) */
        TradeDraftError429: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (503) */
        TradeDraftError503: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (412) */
        TradeDraftError412: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (428) */
        TradeDraftError428: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (404) */
        TradeDraftError404: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 인가된 대상의 INVALID_TRANSITION에는 현재 상태와 영역을 함께 제공한다. 끝난 줄 또는 다른 공급처가 맡은 재발송의 거부에는 상태·영역·현재 판을 모두 생략한다. */
        TradeDraftError409: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeConflictProblem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (410) */
        TradeDraftError410: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 거래 회신 또는 초대 오류 (422) */
        TradeDraftError422: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"];
            };
        };
        /** @description 대상의 최신 판을 제공하는 거래 판 충돌 (412) */
        TradeVersionError412: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeVersionConflict"];
            };
        };
        /** @description 413 오류: PAYLOAD_TOO_LARGE */
        TradeDraftError413: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradePhotoBytesProblem"];
            };
        };
        /** @description 415 오류: FILE_TYPE_UNSUPPORTED */
        TradeDraftError415: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradePhotoFormatProblem"];
            };
        };
        /** @description 검수 결과 확정 뒤 화소 초과 또는 그 밖의 유효성 오류 */
        TradePhotoUploadError422: {
            headers: {
                "Cache-Control"?: "no-store";
                /** @description 거래 검수 사진의 대표 원본 화소 상한. 화소 초과 응답에서 제공할 수 있다. */
                "X-Max-Photo-Pixels"?: components["schemas"]["TradeInspectionPixelCount"] & 25000000;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradePhotoUploadProblem"];
            };
        };
        /** @description 검사 대기 한도를 넘긴 재시도 가능한 오류 */
        TradeInspectionWaitError503: {
            headers: {
                "Cache-Control"?: "no-store";
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["TradeInspectionWaitProblem"];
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
    verifyTradeInvitation: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 코드 일치. 초대한 판매자의 사업자명만 반환한다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeInvitationVerified"];
                };
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeInvitationError404"];
            409: components["responses"]["TradeInvitationError409"];
            410: components["responses"]["TradeInvitationError410"];
            /** @description 코드 오답에는 X-Confirmation-Attempts-Remaining이 필수이며 코드 형식 오류에는 없다. */
            422: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Confirmation-Attempts-Remaining"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["TradeInvitationProblem"];
                };
            };
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    rejectTradeInvitation: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 거절 기록 또는 자격 확인을 통과한 성공 재생 */
            204: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeInvitationError404"];
            409: components["responses"]["TradeInvitationError409"];
            410: components["responses"]["TradeInvitationError410"];
            /** @description 코드 오류 또는 가입 미완료. 코드 오답에는 X-Confirmation-Attempts-Remaining이 필수이며 코드 형식 오류에는 없다. */
            422: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Confirmation-Attempts-Remaining"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["TradeInvitationProblem"];
                };
            };
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    acceptTradeInvitation: {
        parameters: {
            query?: never;
            header: {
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeInvitationError404"];
            409: components["responses"]["TradeInvitationError409"];
            410: components["responses"]["TradeInvitationError410"];
            412: components["responses"]["TradeDraftError412"];
            /** @description 코드 오류 또는 가입 미완료. 코드 오답에는 X-Confirmation-Attempts-Remaining이 필수이며 코드 형식 오류에는 없다. */
            422: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Confirmation-Attempts-Remaining"?: number;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["TradeInvitationProblem"];
                };
            };
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    revokeTradeInvitation: {
        parameters: {
            query?: never;
            header: {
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    confirmTradeOrder: {
        parameters: {
            query?: never;
            header: {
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeVersionError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    submitTradeTracking: {
        parameters: {
            query?: never;
            header: {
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeVersionError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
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
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    reportTradeOrderUnavailable: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                orderId: string;
                orderLineId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TradeOrderUnavailable"];
            };
        };
        responses: {
            /** @description 회신 접수 또는 같은 회신의 재생 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed": "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeLineReplyReceipt"];
                };
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            412: components["responses"]["TradeVersionError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    correctTradeOrderCanShip: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                orderId: string;
                orderLineId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 회신 접수 또는 같은 회신의 재생 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed": "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeLineReplyReceipt"];
                };
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            412: components["responses"]["TradeVersionError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    replyTradeClaim: {
        parameters: {
            query?: never;
            header: {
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
                    "Idempotency-Replayed": "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReplyReceipt"];
                };
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeVersionError412"];
            422: components["responses"]["TradeDraftError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    getTradeReply: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                replyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 볼 수 있는 자기 회신 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeReplyView"];
                };
            };
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            503: components["responses"]["TradeDraftError503"];
        };
    };
    uploadTradeFile: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 바이트 검사 완료 및 연결 귀속 뒤 attached를 반환한다. 실패 또는 미완료는 201이 아니다. */
            201: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeFile"];
                };
            };
            400: components["responses"]["TradeDraftError400"];
            401: components["responses"]["TradeDraftError401"];
            403: components["responses"]["TradeDraftError403"];
            404: components["responses"]["TradeDraftError404"];
            409: components["responses"]["TradeDraftError409"];
            410: components["responses"]["TradeDraftError410"];
            412: components["responses"]["TradeDraftError412"];
            413: components["responses"]["TradeDraftError413"];
            415: components["responses"]["TradeDraftError415"];
            422: components["responses"]["TradePhotoUploadError422"];
            428: components["responses"]["TradeDraftError428"];
            429: components["responses"]["TradeDraftError429"];
            503: components["responses"]["TradeInspectionWaitError503"];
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
            /** @description 현재 귀속·권한·가림·만료를 확인하고 상대 파일 제공 승인을 기록한 뒤 바이트 전송을 시작한다. */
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
            /** @description 연결 회수 또는 멱등키 충돌. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["TradeTrackingImportConflictProblem"];
                };
            };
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
    getClaimManualMessage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                claimId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 직접 전달 문구와 연락처의 제공 가능 여부 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimManualMessage"];
                };
            };
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            503: components["responses"]["Error503"];
        };
    };
    markClaimManualDelivered: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                claimId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 직접 전달 표시 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed"?: "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Claim"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            412: components["responses"]["Error412"];
            428: components["responses"]["Error428"];
            503: components["responses"]["Error503"];
        };
    };
    markClaimResumeDelivered: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                claimId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 닫은 결과. 같은 키의 재전송이면 최초 결과다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimFollowupResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 멱등 충돌이거나 닫을 수 없는 사유가 있다. 사유는 errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ClaimFollowupConflict"];
                };
            };
            412: components["responses"]["Error412"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    markClaimItemSentBack: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                claimId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 닫은 결과. 같은 키의 재전송이면 최초 결과다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ClaimFollowupResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 멱등 충돌이거나 닫을 수 없는 사유가 있다. 사유는 errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["ClaimFollowupConflict"];
                };
            };
            412: components["responses"]["Error412"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    prepareBatchHandoffFile: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 확정된 파일 판. 파일 주소 원천은 R237 수렴 대기. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-File-Id": components["schemas"]["BasicOrderFileId"];
                    /** @description 안전한 파일명 attachment */
                    "Content-Disposition"?: string;
                    "Idempotency-Replayed"?: "true" | "false";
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
            /** @description 주문 증가 또는 재확인 실패의 발주서 결과와 그 밖의 공통 충돌 */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchIncreasedResult"] | components["schemas"]["DispatchRecheckFailedResult"];
                    "application/problem+json": components["schemas"]["Problem"];
                };
            };
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            503: components["responses"]["Error503"];
        };
    };
    resolveBatchHandoffCancellation: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BatchHandoffResolution"];
            };
        };
        responses: {
            /** @description 파일을 이미 전했는지에 대한 답을 취소된 주문과 이미 발송된 주문에 함께 반영한 현재 발주서 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "Idempotency-Replayed"?: "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Batch"];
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
            503: components["responses"]["Error503"];
        };
    };
    markBatchDelivered: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ManualBatchDeliveredInput"];
            };
        };
        responses: {
            /** @description 판매자 직접 전달 기록 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    "Idempotency-Replayed"?: "true" | "false";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Batch"];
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
            query?: {
                /** @description 생략하면 기존과 같이 현재 판. 지정하면 같은 차수의 해당 불변 판을 확인한다. */
                fileId?: components["schemas"]["BasicOrderFileId"];
            };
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
                    /** @description 실제 제공한 동결 기본 발주 파일의 불투명 ID; 현재 판매자·차수·다운로드 감사 기록에 결박되며 직접 전달 표시의 downloadFileId에 사용한다. */
                    "X-File-Id": components["schemas"]["BasicOrderFileId"];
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
            /** @description 거래 공통 충돌 또는 승인과 거두기 경합에서 공개 가능한 현재 연결 상태. */
            409: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradeSupplyTransitionProblem"];
                };
            };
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
        requestBody?: {
            content: {
                "application/json": components["schemas"]["TradeSupplyReconfirmation"];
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
    unlinkTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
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
    declineTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            /** @description 거래 공통 충돌 또는 승인과 거두기 경합에서 공개 가능한 현재 연결 상태. */
            409: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradeSupplyTransitionProblem"];
                };
            };
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    withdrawTradeSupplyProduct: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            /** @description 거래 공통 충돌 또는 승인과 거두기 경합에서 공개 가능한 현재 연결 상태. */
            409: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradeSupplyTransitionProblem"];
                };
            };
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    proposeTradeSupplyPrice: {
        parameters: {
            query?: never;
            header: {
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
                "application/json": components["schemas"]["TradeSupplyPriceProposal"];
            };
        };
        responses: {
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    approveTradeSupplyPrice: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                linkId: string;
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    declineTradeSupplyPrice: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                connectionId: string;
                linkId: string;
                proposalId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    previewTradeSupplyMultiplier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                connectionId: string;
                linkId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 영향 주문 수와 연결 판. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TradeSupplyMultiplierPreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    updateTradeSupplyMultiplier: {
        parameters: {
            query?: never;
            header: {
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
                "application/json": components["schemas"]["TradeSupplyMultiplierUpdate"];
            };
        };
        responses: {
            /** @description 변경 뒤 이 연결에서 공개 가능한 상태. */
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
            /** @description 거래 오류 또는 확인한 주문 수 변경. */
            409: {
                headers: {
                    "X-Request-ID"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["TradeSupplyCountChangedProblem"];
                };
            };
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    confirmTradeOrderNotShipped: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                connectionId: string;
                orderLineId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description B의 현재 재고. */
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
            /** @description 기존 공통 충돌 또는 재고 명령 거부. */
            409: {
                headers: {
                    "X-Request-ID"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryCommandConflict"];
                };
            };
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
            /** @description 멱등키의 다른 요청 및 동일 클레임 줄의 다른 양품 수량을 거절한다. */
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
            412: components["responses"]["Error412"];
            /** @description 일반 유효성 오류 또는 이 재고 명령의 전용 유효성 오류. */
            422: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryValidationProblem"];
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    activateOptionInventory: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 기존 공통 충돌 또는 재고 명령 거부. */
            409: {
                headers: {
                    "X-Request-ID"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryCommandConflict"];
                };
            };
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
            412: components["responses"]["Error412"];
            /** @description 일반 유효성 오류 또는 이 재고 명령의 전용 유효성 오류. */
            422: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryValidationProblem"];
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    deactivateOptionInventory: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 멱등키의 다른 요청 및 동일 클레임 줄의 다른 양품 수량을 거절한다. */
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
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
            /** @description 멱등키의 다른 요청 및 동일 클레임 줄의 다른 양품 수량을 거절한다. */
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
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
            /** @description 멱등키의 다른 요청 및 동일 클레임 줄의 다른 양품 수량을 거절한다. */
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
            412: components["responses"]["Error412"];
            /** @description 일반 유효성 오류 또는 이 재고 명령의 전용 유효성 오류. */
            422: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryValidationProblem"];
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    confirmInventoryReturnRestoration: {
        parameters: {
            query?: never;
            header: {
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
            /** @description 멱등키의 다른 요청 및 동일 클레임 줄의 다른 양품 수량을 거절한다. */
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            /** @description 사용자 기대 재고 판이 현재 판과 다른 경우. DB 직렬화 재시도 실패와 구별한다. */
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listInventoryReplenishments: {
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
            /** @description 보충 발주 기록과 현재 확인된 미입고 합. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InventoryReplenishmentPage"];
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
    createInventoryReplenishment: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                optionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryReplenishmentCreate"];
            };
        };
        responses: {
            /** @description 기록을 추가한 뒤 현재 재고. */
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
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    updateInventoryReplenishment: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
                replenishmentId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["InventoryReplenishmentUpdate"];
            };
        };
        responses: {
            /** @description 수정한 뒤 현재 재고. */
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
            412: components["responses"]["Error412"];
            /** @description 수량 오류와 이미 입고된 수량. */
            422: {
                headers: {
                    "X-Request-ID"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryValidationProblem"];
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    closeInventoryReplenishment: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                optionId: string;
                replenishmentId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 닫은 뒤 현재 재고. */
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
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    confirmInventoryOrderNotShipped: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                optionId: string;
                orderItemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 효과를 중복 적용하지 않은 현재 재고. */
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
            /** @description 기존 공통 충돌 또는 재고 명령 거부. */
            409: {
                headers: {
                    "X-Request-ID"?: string;
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["Problem"] | components["schemas"]["InventoryCommandConflict"];
                };
            };
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
}
