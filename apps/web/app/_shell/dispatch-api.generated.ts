// docs/contracts/openapi.yaml의 발주 일정 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/dispatch-calendar": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 사업장·공급처·상품·옵션의 발주 일정 조회 */
        get: operations["getDispatchCalendar"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/dispatch-calendar/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 발주 일정 저장 전 영향 미리보기
         * @description 설정·주문·차수·할 일·접수 기록을 변경하지 않는다. 실제 저장은 새 주문을 포함해 다시 계산한다.
         */
        post: operations["previewDispatchCalendar"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/dispatch-calendar/save": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 발주 일정과 쉬는 날 저장
         * @description 현 권한과 설정 판을 검사하고 설정 변경과 주문 이동을 원자적으로 수행한다. 사업자명이 필요하면 422 BUSINESS_NAME_REQUIRED로 전부 되돌린다. 상대 등록값 수정은 거부한다. 사업장 마지막 시각 제거와 향후 1년 내 발주일 없음은 422 VALIDATION_FAILED의 errors[].code를 각각 WORKPLACE_LAST_ENABLED_TIME, WORKPLACE_NO_DISPATCH_WITHIN_YEAR로 구분한다.
         */
        post: operations["saveDispatchCalendar"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/dispatch-supplier-change/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 상품이나 옵션의 공급처 변경 전 미리보기
         * @description 변경하지 않고 이동과 파일 수령으로 남는 주문을 보여 준다. 대상 상태와 집계는 R317 기획 정정 및 R316 DB 대응 확인이 선행이다.
         */
        post: operations["previewDispatchSupplierChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/dispatch-supplier-change/save": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 상품이나 옵션의 공급처 변경
         * @description 재인가와 설정 판 확인 뒤 다시 계산하고 실제 이동 수를 돌려준다. 대상 상태·차수 닫기·집계는 R317 기획 정정과 R316 DB 대응 확인 전 개방하지 않는다.
         */
        post: operations["saveDispatchSupplierChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/dispatch-wait": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 기한을 넘기는 발주를 기다리기로 선택
         * @description 대상 주문 모두에 기다리기를 기록한다. 보낼 발주는 그대로 남는다. 예정 시각 30분 전과 기다리지 않은 주문의 R315 기한 기준 중 이른 시각이 이미 지났으면 제공하지 않고 거절한다. 그 밖의 발주서는 할 일을 해결한다.
         */
        post: operations["chooseDispatchWait"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/advance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 예정 발주를 지금 보내거나 파일 받기
         * @description 현재 인가·발주서 판과 전송 전 재확인을 거쳐 접수한다. 미래 날짜의 차수는 실제 예정 시각을 지금으로 바꾸고 원래 시각을 보존한다. 확인에서 빠진 주문은 원래 시각의 차수로 보내되 쓸 수 없으면 새로 계산한다. 같은 날짜의 차수는 예정 시각을 바꾸지 않는다. 202는 실제 전송이나 파일 전달 완료를 뜻하지 않는다.
         */
        post: operations["advanceDispatchBatch"];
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
        /** @description slots는 선택된 설정이며 실제 나갈 시각은 nextDispatch다. 공급처 상대 등록값은 보기만 가능하고 옵션은 상품을, 상품은 공급처를 상속할 수 있다. */
        DispatchCalendarRead: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** @description 사업장 일정이 등록되기 전에는 null이다. */
            revision: components["schemas"]["Revision"] | null;
            /** @enum {string} */
            source: "seller" | "counterparty" | "workplace" | "product";
            editable: boolean;
            /** @enum {string} */
            mode: "unset" | "own" | "inherit_supplier" | "inherit_product";
            slots: components["schemas"]["DispatchTimeSlot"][];
            closedDays: components["schemas"]["DispatchClosedDay"][];
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
            /** @constant */
            timezone: "Asia/Seoul";
        } & (unknown & unknown);
        DispatchCalendarTarget: {
            /** @enum {string} */
            kind: "workplace" | "supplier" | "product" | "sales_option";
            id: string | null;
        } & unknown;
        /** @description JSON 쓰기 판은 0~9007199254740991 안전 정수. 상태 전이 version/합성 root mutation_revision의 의미는 자원별로 구별한다. DB bigint는 BigInt 범위 검사 뒤에만 Number로 변환, 초과/증분 고갈은 실패·감소/순환 금지. HTTP ETag와 동일시하지 않는다. */
        Revision: number;
        /** @description 시간대는 Asia/Seoul, 요일은 월요일 1부터 일요일 7이다. 같은 시각과 같은 요일 집합을 중복할 수 없다. */
        DispatchTimeSlot: {
            localTime: string;
            weekdays: number[];
            enabled: boolean;
        };
        /** @description 이름은 선택이며 앞뒤 공백 없는 1~40자다. 상대가 정한 쉬는 날의 이름은 반환하지 않는다. */
        DispatchClosedDay: {
            id: string;
            name: string | null;
            /** @enum {string} */
            scope: "workplace" | "all_suppliers" | "suppliers";
            supplierIds: string[];
            /** @enum {string} */
            setBy: "seller" | "counterparty";
            rule: components["schemas"]["DispatchClosedDayRule"];
        } & (unknown & unknown);
        /** @description 날짜 범위는 양끝 포함이고 endsOn은 startsOn 이상이다. 없는 날짜는 그 달에는 적용하지 않는다. */
        DispatchClosedDayRule: {
            /** @constant */
            kind: "month_day";
            day: number;
        } | {
            /** @constant */
            kind: "month_last_day";
        } | {
            /** @constant */
            kind: "month_weekday";
            /** @enum {integer} */
            ordinal: -1 | 1 | 2 | 3 | 4;
            weekday: number;
        } | {
            /** @constant */
            kind: "dates";
            /** Format: date */
            startsOn: string;
            /** Format: date */
            endsOn: string;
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
        } & (unknown & unknown & unknown & unknown & unknown);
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
        /** @description 시각과 쉬는 날 변경을 한 요청으로 원자 저장한다. mode=unchanged이면 slots는 빈 배열이다. 상품과 옵션의 상속은 대상을 검증하며 연결된 공급처의 등록값과 쉬는 날을 변경하려 하면 거부한다. expectedRevision은 설정 판이며 주문 수 변동 때문에 변경되지 않는다. */
        DispatchCalendarMutation: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** @description 사업장 최초 등록에만 null이며 그 밖에는 자원 판을 준다. */
            expectedRevision: components["schemas"]["Revision"] | null;
            /** @enum {string} */
            intent: "requested" | "closed_days_only";
            /** @enum {string} */
            mode: "unchanged" | "own" | "inherit_supplier" | "inherit_product";
            slots: components["schemas"]["DispatchTimeSlot"][];
            closedDayChanges: components["schemas"]["DispatchClosedDayChange"][];
        } & (unknown & unknown & unknown & unknown & unknown);
        /** @description 교체·삭제는 현재 행 ID를 검사한다. 공유 행의 적용 대상은 저장 전후의 합집합이며 공급처 화면에서는 기존 공유 범위를 바꿀 수 없다. */
        DispatchClosedDayChange: {
            /** @enum {string} */
            action: "create" | "replace" | "delete";
            id: string | null;
            name: string | null;
            /** @enum {string} */
            scope: "workplace" | "all_suppliers" | "suppliers";
            supplierIds: string[];
            rule: components["schemas"]["DispatchClosedDayRule"] | null;
        } & (unknown & unknown & unknown & unknown);
        /** @description 부작용 없는 현재 추정치. 주문 수는 판매자 자신의 주문만 포함한다. 공유 쉬는 날의 기한 초과 수는 모든 적용 공급처의 합이고 다른 공급처 이동 수를 별도로 준다. 사업장 미리보기의 거래 상대 정보는 거래처 수만 있으며 상대의 주문 수와 발송 기한은 포함하지 않는다. */
        DispatchCalendarPreview: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** Format: date-time */
            asOf: string;
            before: components["schemas"]["DispatchNextOccurrence"];
            after: components["schemas"]["DispatchNextOccurrence"];
            movedBatches: components["schemas"]["DispatchMovedBatch"][];
            movedOrderCount: number;
            lateOrderCount: number;
            waitingOrderCount: number;
            affectedSupplierCount: number;
            otherSupplierMovedOrderCount: number;
            noOrderPeriod: components["schemas"]["DispatchNoOrderPeriod"] | null;
            connectedCounterpartyCount: number | null;
        };
        DispatchMovedBatch: {
            batchId: string;
            orderCount: number;
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
        };
        /** @description 이번 저장으로 새로 생기거나 길어지는 3일 이상의 기간 중 앞으로 1년 안에서 가장 이른 하나. 양끝 포함이다. */
        DispatchNoOrderPeriod: {
            /** Format: date */
            startsOn: string;
            /** Format: date */
            endsOn: string;
        };
        /** @description 저장 시 다시 계산한 실제 수다. 미리보기 뒤 주문이 늘어도 이 이유로 저장을 거부하지 않는다. 사업자명 요청을 닫으면 시각 변경을 제외한 새로운 요청만 closed_days_only로 구분한다. */
        DispatchCalendarSaveResult: {
            calendar: components["schemas"]["DispatchCalendarRead"];
            actualMovedOrderCount: number;
            /** @enum {string} */
            savedPart: "requested" | "closed_days_only";
        };
        /** @description 상품 또는 판매 옵션의 새 공급처. 옮길 대상의 최종 상태와 집계는 R317 기획 정정과 R316 DB 수렴을 선행한다. */
        DispatchSupplierChange: {
            target: components["schemas"]["DispatchCalendarTarget"];
            expectedRevision: components["schemas"]["Revision"];
            supplierId: string;
        };
        /** @description 변경하지 않고 추정한다. 파일을 받아 기존 공급처에 남을 주문 수를 구분한다. */
        DispatchSupplierChangePreview: {
            /** Format: date-time */
            asOf: string;
            movedOrderCount: number;
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
            lateOrderCount: number;
            retainedFileOrderCount: number;
        };
        /** @description 저장할 때 다시 계산한 실제 이동 수다. */
        DispatchSupplierChangeResult: {
            target: components["schemas"]["DispatchCalendarTarget"];
            supplierId: string;
            actualMovedOrderCount: number;
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
            revision: components["schemas"]["Revision"];
        };
        /** @description 예정 발주 시각은 언제나 포함한다. 기한이 긴급 사유일 때 미선택 주문 중 가장 이른 발송 기한을 준다. 기한 초과 수는 기다리기를 선택한 주문을 포함한 전체다. 다시 긴급할 때가 이미 지났으면 canWait=false다. */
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
        /** @description 지금 보내기 또는 파일 받기를 구분한다. 실제 전달은 기존 Job 또는 파일 전달 완료 절차를 따른다. */
        DispatchAdvanceRequest: {
            /** @enum {string} */
            action: "send_now" | "receive_file";
        };
        /** @description 접수 결과이며 실제 전달 완료가 아니다. 다음 날짜 이후 발주를 당기면 scheduledAt은 지금, originalScheduledAt은 원래 시각이다. 원래 시각은 비어 새 주문이 있을 때 새 차수로 쓸 수 있다. 오늘 예정분은 원래 시각을 유지하고 원래 시각 재사용을 허용하지 않는다. */
        DispatchAdvanceReceipt: {
            command: components["schemas"]["CommandReceipt"];
            batchId: string;
            /** Format: date-time */
            scheduledAt: string;
            /** Format: date-time */
            originalScheduledAt: string | null;
            originalSlotAvailable: boolean;
        } & unknown;
        /** @description 202는 접수 확인이다. 최종 결과는 getCommand와 대상 자원 조회. 판매처 반영 완료를 뜻하지 않는다. */
        CommandReceipt: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            commandId: string;
            /** @enum {string} */
            state: "accepted";
            resourceId: string | null;
            jobIds: string[];
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            acceptedAt: string;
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
    getDispatchCalendar: {
        parameters: {
            query: {
                kind: "workplace" | "supplier" | "product" | "sales_option";
                /** @description workplace는 생략하고 나머지는 필수다. */
                id?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 권한에서 보이는 설정과 실제 다음 발주 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchCalendarRead"];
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
    previewDispatchCalendar: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DispatchCalendarMutation"];
            };
        };
        responses: {
            /** @description 아무것도 변경하지 않은 추정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchCalendarPreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    saveDispatchCalendar: {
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
                "application/json": components["schemas"]["DispatchCalendarMutation"];
            };
        };
        responses: {
            /** @description 저장 결과와 실제 이동 수 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchCalendarSaveResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    previewDispatchSupplierChange: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DispatchSupplierChange"];
            };
        };
        responses: {
            /** @description 아무것도 변경하지 않은 추정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchSupplierChangePreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    saveDispatchSupplierChange: {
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
                "application/json": components["schemas"]["DispatchSupplierChange"];
            };
        };
        responses: {
            /** @description 저장 결과와 실제 이동 수 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchSupplierChangeResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    chooseDispatchWait: {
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
            /** @description 기다리기 선택 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchAttention"];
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
    advanceDispatchBatch: {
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
                "application/json": components["schemas"]["DispatchAdvanceRequest"];
            };
        };
        responses: {
            /** @description 당긴 발주 접수. 최종 결과는 command와 batch에서 확인한다. */
            202: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchAdvanceReceipt"];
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
