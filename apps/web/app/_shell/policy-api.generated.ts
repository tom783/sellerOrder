// docs/contracts/openapi.yaml의 알림·송금·전환 계약 초안. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/desktop-subscriptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 동의한 PC Web Push 구독 등록
         * @description PC에서 사용자 동의 후 현재 판매자 작업 공간·인증 사용자·구독 기기를 결합한다. 현재 요청은 deviceType=pc만 허용한다. mobile은 DB 이관과 소비자 검증 뒤 별도 PR에서 공개한다. HTTPS·허용 목적지·사설망 차단과 요청 제한을 검증하고 endpoint/key를 일반 응답·로그·오류에 남기지 않는다.
         */
        post: operations["registerDesktopSubscription"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/desktop-subscriptions/{subscriptionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * 기기별 Web Push 구독 해제
         * @description 현재 판매자 작업 공간과 인증된 대표 자신의 해당 구독 기기만 해제한다. 다른 사용자·판매자의 구독은 가린다. 암호화 구독 원문을 제거하며 알림/할 일 원본은 지우지 않는다.
         */
        delete: operations["removeDesktopSubscription"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/auto-send-history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매자 본인의 전송 모드 이력
         * @description 판매자 본인 거래처 범위만 조회하며 거래 상대에게 자료를 제공하지 않는다. 시스템 및 판매자 변경의 행위·근거를 구분한다. 현재 권한과 대상 귀속을 검사한다.
         */
        get: operations["listSupplierAutoSendHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-account": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 송금 계좌 마스킹 조회
         * @description 현재 대표의 자기 거래처만 조회한다. 은행명과 계좌 끝 4자리만 제공하며 계좌번호·예금주 원문은 제공하지 않는다. 미등록은 account=null이다.
         */
        get: operations["getSupplierPayoutAccount"];
        /**
         * 송금 기준 계좌 등록 또는 수정
         * @description 판매자가 직접 확인한 값으로 자기 거래처의 계좌를 등록·수정한다. 상대가 저장한 참조 계좌를 ID로 선택·채택하는 별도 입력이나 저장은 제공하지 않고 거래 상대는 덮어쓰지 못한다. 번호·예금주 원문은 저장 시 암호화하며 요청·로그·오류·receipt에 복제하지 않는다. 현재 권한·예상 판과 멱등키를 검사한다.
         */
        put: operations["saveSupplierPayoutAccount"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-account/reveal": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 송금 화면의 명시적 계좌 보기 또는 복사
         * @description 현재 판매자 대표가 송금 화면에서 명시적으로 보기 또는 복사를 요청할 때만 현재 권한을 검사하고 원문을 no-store로 반환한다. 반환 전 시각·행위자·대상 거래처만 감사한다. 응답 외 로그·오류·감사 본문·receipt에 번호·예금주 원문을 저장하지 않는다. 재요청마다 재인가·감사하며 자동 프리페치하지 않는다. 감사 기록이 확정되지 않으면 원문을 반환하지 않는다.
         */
        post: operations["revealSupplierPayoutAccount"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 공급처별 송금 후보 집계
         * @description 현재 판매자 대표·공급처만. 연결·미가입은 송장 확정 및 판매처 발송 완료, 직접·SNS는 송장 확정 및 출고 완료 기록 KST를 기준으로 하고 자기 재고 직접 출고는 제외한다. 발주 게시·생성 시 단가 기준 단위·정수 원화 단가·확정 수량·금액을 고정한다. 연결 합의 공급가 우선, 없으면 판매자 옵션 공급가이며 미가입은 옵션 공급가다. 미완료 null만 명시 보완하고 고정된 숫자는 소급 변경하지 않는다. 확인 합계와 미상 건수를 분리하고 해당 공급처의 미정산 음수 조정은 자동 포함한다. snapshot·보완 경로 검증 전 개방하지 않는다.
         */
        get: operations["getSupplierPayoutSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-completions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매자 송금 완료 이력 조회
         * @description 현재 판매자 대표의 자기 거래처 장부만 조회한다. 완료·voided 원 기록을 보존하며 거래 상대에 제공하지 않는다. cursor는 현재 판매자·대표·공급처에 결합하고 매 요청 권한을 재검사한다. 저장·인가 수렴 전 개방하지 않는다.
         */
        get: operations["listSupplierPayoutCompletions"];
        put?: never;
        /**
         * 판매자의 송금 완료 표시
         * @description 실제 은행 이체가 아닌 판매자 표시다. 현재 권한·공급처·집계 예상 판·선택 행·금액·계좌 판을 원자 검증 및 동결한다. 해당 공급처의 미정산 음수 조정은 서버가 전부 자동 포함하며 adjustmentIds는 그 전체 집합의 확인용이다. 누락·추가 또는 예상 판·총액·계좌 판 불일치는 전체를 원자적으로 거절하고 사용자는 조정을 선별하지 않는다. 저장판 검증 전 개방하지 않는다. 미상 행과 조정 후 합계 0 이하를 거절하고 이미 완료된 행은 제외한다. 동일 행의 동시 완료는 한 건만 성공한다. 미상 줄은 제외 후 확인된 줄만 선택할 수 있다. receipt·동시성·DB 판은 승인 DB 계약의 구현·경합 검증 전 비개방이다.
         */
        post: operations["completeSupplierPayout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-completions/{completionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 판매자 송금 완료 기록 조회
         * @description 판매자 본인 장부만 조회하며 거래 상대에게 비공개다. 완료 원 snapshot은 고정되고 voided는 원 기록과 취소 시각·사유를 보존한다.
         */
        get: operations["getSupplierPayoutCompletion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payout-completions/{completionId}/void": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 송금 완료 취소 기록
         * @description 현재 대표가 사유를 입력한다. 원 완료와 감사는 삭제하지 않고 voided와 취소 시각·사유를 남기며 포함 발주 줄과 음수 조정 행을 같은 transaction에서 미완료 후보로 되돌린다. 현재 권한·예상 판·멱등키를 확인한다. 역분개·음수 조정의 중복 효과 방지와 미해제 줄 유일성 표현은 승인 DB 계약의 구현·경합 검증 전 개방하지 않는다.
         */
        post: operations["voidSupplierPayoutCompletion"];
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
        /** @description 현재 판매자 자신의 거래처 이력만. 타 판매자·거래 상대 이력은 제공하지 않는다. */
        AutoSendHistory: {
            items: components["schemas"]["AutoSendEvent"][];
        };
        /** @description 자기 판매자 소유 거래처의 실제 이력만 투영한다. owner_reenabled의 DB basis는 재전환 사실이며 공개 basis는 null, cause로 구별한다. 전환 행 근거가 없는 수락·회수·review의 count는 null이고 상대 대표의 신원을 공개하지 않는다. 과거 연결 공개 범위는 확대하지 않는다. */
        AutoSendEvent: {
            /** Format: date-time */
            occurredAt: string;
            /** @enum {string} */
            actor: "system" | "owner" | "trade_counterparty";
            /** @enum {string} */
            mode: "review" | "automatic";
            /** @enum {string} */
            cause: "system_auto" | "owner_review" | "owner_reenabled" | "link_accepted" | "link_revoked";
            /** @enum {string|null} */
            basis: "period" | "clean_batches" | null;
            cleanBatchCount: number | null;
        } & (unknown & unknown & unknown & unknown);
        /** @description 일반 계좌 투영. null은 미등록이며 번호·예금주 원문 필드가 없다. */
        PayoutAccountView: {
            account: components["schemas"]["PayoutAccountMasked"] | null;
        };
        PayoutAccountMasked: {
            bankName: string;
            lastFour: string;
            revision: components["schemas"]["Revision"];
        };
        /** @description 판매자가 확인한 기준 계좌. 번호·예금주는 로그·오류·감사 본문에 기록하지 않는다. */
        PayoutAccountInput: {
            bankName: string;
            accountNumber: string;
            holderName: string;
        };
        /** @description 명시적 보기·복사에만 반환. no-store 및 현재 대표 재인가·열람 감사 필수. */
        PayoutAccountSecret: {
            bankName: string;
            accountNumber: string;
            holderName: string;
        };
        /** @description 확인된 합계와 미상 줄 수를 별도로 표시한다. 음수 및 0 이하는 이월로 표시하고 완료를 막는다. 집계 판의 저장·일관성은 DB 수렴 필요. */
        PayoutSummary: {
            revision: components["schemas"]["Revision"];
            /** @description 확인된 줄 금액 합계와 자동 포함되는 음수 조정 합계를 더한 값. */
            knownTotalKrw: number;
            unknownLineCount: number;
            /** @description 완료 전 후보 줄. 완료 전에 "공급처가 보낸 것이 아니에요"를 누른 줄은 여기에 없다. 완료한 뒤에 누른 줄은 그 완료를 취소하면 여기로 돌아오고 marketplaceTracking.supplierDidNotShip.markedAt에 값이 있다(BR-023). 아직 정산하지 않은 음수 조정과 함께 보이므로 서로 지워진다. 눌렀다는 이유로 이 줄을 빼면 음수 조정만 남는다. */
            lines: components["schemas"]["PayoutLine"][];
            adjustments: components["schemas"]["PayoutAdjustment"][];
        };
        /** @description 금액 null은 미상이며 0원과 다르다. 상품이나 옵션이 없어도 미상 후보를 숨기거나 식별자를 추측하지 않는다. 완료 줄은 금액이 확정돼야 하며 상품 연결 여부를 별도 완료 조건으로 만들지 않는다. */
        PayoutLine: {
            /** @description 판매자·공급처 범위의 불투명 발주 줄 공개 참조. 완료 취소 뒤 재집계해도 동일하며 새 내부 정산 행 ID가 아니다. 매 요청 현재 권한을 재확인한다. */
            lineId: string;
            /** @description 실제 주문 줄에 연결된 상품만 반환하며 미연결은 null이다. */
            productId: string | null;
            /** @description 실제 주문 줄에 연결된 판매 옵션만 반환하며 미연결은 null이다. */
            optionId: string | null;
            amountKrw: number | null;
            /** @description 발주한 뒤 공급처의 송장 없이 판매처에서 발송되어 끝난 줄(TRN-ORD-53·54·56)이면 값이 있다. 송장을 읽은 줄은 "판매처에서 읽은 송장"으로, 송장을 읽지 못한 줄(trackingKnown=false)은 "판매처에서 발송 확인됨"으로 표시한다. null은 그런 줄이 아닌 것이다. 공급처가 송장을 넣은 줄(TRN-ORD-58·59)도 null이다. 필드가 없으면 옛 서버이거나 저장이 준비되지 않은 것이다(T277-241). */
            marketplaceTracking?: components["schemas"]["PayoutMarketplaceTracking"] | null;
        };
        /** @description 송금 줄의 "판매처에서 읽은 송장"·"판매처에서 발송 확인됨" 표시와 "공급처가 보낸 것이 아니에요" 버튼의 재료(T277-241). 완료 전에 누르면 목록에서 빠지고, 완료한 뒤에 누른 줄은 원 완료에 그대로 남아 markedAt이 있을 수 있다. 완료를 취소해 후보로 돌아온 줄도 markedAt이 있을 수 있으므로 후보 줄의 markedAt을 늘 null로 보지 않는다. 완료 때 고정한 금액이 아니라 지금 상태다. 받는 사람 정보와 송장번호는 담지 않는다. */
        PayoutMarketplaceTracking: {
            /** @description markSupplierDidNotShip의 경로에 넣는다. OrderItem.id와 같은 값이다. */
            orderItemId: string;
            /** @description 그 상품주문의 지금 판. markSupplierDidNotShip의 X-Expected-Revision에 넣는다. 개인정보가 든 getOrder를 읽지 않게 준다. */
            orderRevision: components["schemas"]["Revision"];
            /** @description false면 판매처의 송장을 읽지 못한 것이고 화면은 "송장번호는 판매처에서 확인해 주세요"를 보인다. */
            trackingKnown: boolean;
            supplierDidNotShip: components["schemas"]["SupplierDidNotShip"];
        };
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
        /** @description 완료 후 확정 취소·반품 수량과 원 단가를 같은 단위로 곱해 음수 조정한다. 완료 후 "공급처가 보낸 것이 아니에요"를 누른 줄(TRN-ORD-60·62)도 그 줄의 남은 금액만큼 음수 조정한다. 이때 claimId는 null이고 표시 사건이 원인 사건이다. claimId는 없을 수 있으나 null만으로 같은 원인이라고 판단하지 않는다. 새 원인 사건 키와 누적 상한은 BR-023 정책이며 DB 저장·안전한 공개 참조 및 인가 검증 전 생성·조회는 비개방이다. 저장 PK·서버 사건 ID·PII를 대체 참조로 공개하지 않는다. */
        PayoutAdjustment: {
            id: string;
            amountKrw: number;
            orderId: string;
            claimId: string | null;
            /** @description 같은 판매자·공급처의 원 발주 줄 공개 참조. PayoutLine.lineId와 동일하며 안전한 발급·DB 대응 검증 전 개방하지 않는다. */
            sourceLineRef: string;
            /** @description 같은 판매자 범위의 원 주문 줄 공개 참조. OrderItem.id와 대응하며 현재 권한·귀속을 재검사한다. */
            sourceOrderItemId: string;
            /** @description 같은 판매자·공급처의 원 송금 완료 공개 참조. PayoutCompletion.id와 대응하며 현재 권한·귀속을 재검사한다. */
            sourceCompletionId: string;
        };
        /** @description 해당 판매자와 공급처의 완료·취소 이력. cursor 일관성·DB 구현은 T277-111에서 수렴한다. */
        PayoutCompletionPage: {
            items: components["schemas"]["PayoutCompletion"][];
            nextCursor: string | null;
        };
        /** @description 은행 성공이 아닌 판매자 완료 표시. 완료 snapshot은 불변이고 완료 취소 시 원 행과 시각·사유를 보존한다. 완료 줄의 amountKrw는 null일 수 없다. */
        PayoutCompletion: {
            id: string;
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            state: "completed" | "voided";
            totalKrw: number;
            account: components["schemas"]["PayoutAccountMasked"];
            lines: (components["schemas"]["PayoutLine"] & {
                amountKrw: number;
            })[];
            adjustments: components["schemas"]["PayoutAdjustment"][];
            /** Format: date-time */
            completedAt: string;
            /** Format: date-time */
            voidedAt: string | null;
            voidReason: string | null;
        } & (unknown & unknown);
        /** @description 선택한 줄의 미상 금액은 허용하지 않는다. 자동 포함되는 미정산 음수 조정 전체와 adjustmentIds가 다르거나 예상 판·총액·계좌 판이 다르면 전체 완료를 원자적으로 거절한다. 조정은 사용자가 선택적으로 제외할 수 없다. 저장판 검증 전 개방하지 않는다. */
        PayoutCompletionInput: {
            lineIds: string[];
            /** @description 서버가 자동 포함하는 미정산 음수 조정 전체의 확인용 집합. 사용자가 선별할 수 없다. */
            adjustmentIds: string[];
            expectedTotalKrw: number;
            expectedAccountRevision: components["schemas"]["Revision"];
        };
        PayoutVoidInput: {
            reason: string;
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
    };
    parameters: {
        /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
        IdempotencyKey: string;
        /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
        ExpectedRevision: string & unknown;
        Limit: number;
        /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
        Cursor: string;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    registerDesktopSubscription: {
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
                    /** Format: uri */
                    endpoint: string;
                    p256dh: string;
                    auth: string;
                    /**
                     * @description 현재 pc만 허용한다. mobile은 DB 이관과 소비자 검증 뒤 별도 PR에서 공개한다.
                     * @constant
                     */
                    deviceType: "pc";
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
                    "application/json": {
                        /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                        subscriptionId: string;
                    };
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
    removeDesktopSubscription: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                subscriptionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 정상 결과. 빈 목록도 정상이다. */
            204: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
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
    listSupplierAutoSendHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AutoSendHistory"];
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
    getSupplierPayoutAccount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutAccountView"];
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
    saveSupplierPayoutAccount: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PayoutAccountInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutAccountView"];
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
    revealSupplierPayoutAccount: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutAccountSecret"];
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
    getSupplierPayoutSummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutSummary"];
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
    listSupplierPayoutCompletions: {
        parameters: {
            query?: {
                limit?: components["parameters"]["Limit"];
                /** @description 불투명 cursor. 같은 권한·필터·정렬에서만 재사용한다. */
                cursor?: components["parameters"]["Cursor"];
            };
            header?: never;
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 판매자 본인 장부. 은행 이체 성공이 아닌 표시다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutCompletionPage"];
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
    completeSupplierPayout: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                supplierId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PayoutCompletionInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            201: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutCompletion"];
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
    getSupplierPayoutCompletion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: string;
                completionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutCompletion"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    voidSupplierPayoutCompletion: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                supplierId: string;
                completionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PayoutVoidInput"];
            };
        };
        responses: {
            /** @description 성공. 현재 권한을 검사하며 no-store를 적용한다. */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PayoutCompletion"];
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
}
