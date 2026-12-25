// docs/contracts/openapi.yaml의 홈 안내 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/home/open": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 사람이 홈을 열거나 돌아온 때 기록하고 안내 조회
         * @description 사람이 실제 홈을 새로 열거나 켜 둔 홈을 다시 볼 때에만 호출한다. 자동 새로고침, 미리 읽기, 알림으로 다른 화면 진입은 호출하지 않는다. DB 시각으로 열기 commit 뒤 별도 transaction으로 세고 commit한 다음 읽는다. 실패 시 기록은 유지하며 안내는 unavailable이다. 홈의 다른 GET은 이 요청을 기다리지 않는다. 실제 호출은 T277-208에서 연결한다.
         */
        post: operations["openHomeVisit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/away-notice": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 자리를 비운 동안의 안내 읽기
         * @description 홈을 연 때를 기록하거나 다시 세지 않는다. none은 안내 없음 또는 두 수가 모두 0이며 unavailable은 세지 못함이다. visible만 보인다.
         */
        get: operations["getAwayNotice"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/home/away-notice/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 현재 안내를 모든 기기에서 확인
         * @description 화면이 받은 noticeDay를 그대로 보낸다. 같은 요청을 반복해도 처음 확인 시각이 유지되며 과거 안내 요청은 새 안내를 확인하지 않는다. 처리 후 GET으로 현재 상태를 맞춘다.
         */
        post: operations["confirmAwayNotice"];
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
        /** @description BR-026. visible만 표시한다. 기준 날짜는 한국 날짜이며 기간은 시작 포함 끝 제외다. */
        AwayNotice: {
            /** @constant */
            state: "none";
        } | {
            /** @constant */
            state: "unavailable";
        } | ({
            /** @constant */
            state: "visible";
            /** Format: date */
            noticeDay: string;
            /** Format: date-time */
            periodStart: string;
            /** Format: date-time */
            periodEnd: string;
            sent: number;
            shipped: number;
            /** @description 오래된 순서. day가 null인 첫 줄은 최근 7일보다 앞선 모든 날의 합이다. 두 수가 모두 0인 줄은 없다. */
            days: {
                /** Format: date */
                day: string | null;
                sent: number;
                shipped: number;
            }[];
        } | {
            sent?: unknown;
        } | {
            shipped?: unknown;
        });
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
        /** @description 413 오류: PAYLOAD_TOO_LARGE */
        Error413: {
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
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    openHomeVisit: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 안내 상태. 집계할 수 없으면 unavailable이다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AwayNotice"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            503: components["responses"]["Error503"];
        };
    };
    getAwayNotice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 안내 상태. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AwayNotice"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            503: components["responses"]["Error503"];
        };
    };
    confirmAwayNotice: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date */
                    noticeDay: string;
                };
            };
        };
        responses: {
            /** @description 요청 처리. 새 안내가 생겼거나 이미 끝난 요청도 같은 응답이다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        processed: true;
                    };
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            413: components["responses"]["Error413"];
            503: components["responses"]["Error503"];
        };
    };
}
