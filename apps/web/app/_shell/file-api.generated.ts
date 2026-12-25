// docs/contracts/openapi.yaml의 파일 계약. pnpm api:web-types로 재생성합니다.
export interface paths {
    "/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 권한 범위의 파일 격리 업로드
         * @description 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. BR-019 양식 원본은 이 자산 업로드로 받지 않는다. enum 밖 purpose=supplier_template은422 VALIDATION_FAILED, 전용 inspect의 비영속 파싱을 사용한다. 과거 File.purpose 값/기존 자산 조회를 삭제하거나 양식판으로 이관하지 않는다. 실제 파일 형식/미디어 오류만 기존415 FILE_TYPE_UNSUPPORTED다. 공급처 새 양식은 현재 대표가 /suppliers/{supplierId}/template/inspect에서 비영속으로 읽는다. portal/runner의 대표 전용 경로 권한은 열지 않는다.
         */
        post: operations["uploadFile"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 파일 검사 상태·삭제 시각 조회
         * @description 매 요청 대상 권한 검사. 거래 검수 사진이 회신에 미첨부이거나 다른 판매자의 파일이면 404다. 삭제 후 410 FILE_EXPIRED. 개인정보 없는 감사 ID만 유지. 원본 객체 URL은 응답하지 않는다.
         */
        get: operations["getFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/files/{fileId}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 민감 파일 서버 경유 내려받기
         * @description 판매자에게 내려준 발주 파일 판은 이 경로로 내주지 않는다. 대상/소유/grant/현재 lease/만료/가림/검사 상태를 요청마다 검사하고 감사 기록. 민감 파일에 서명된 원본 URL을 반환하지 않는다. Range/캐시로 권한/삭제를 우회하지 않는다. 삭제 후 410 FILE_EXPIRED. 거래 검수 사진은 구매자 소유 file_assets ID만 받으며 소유 클레임에 실제 첨부된 사진인지 요청 및 전송 시작 직전 확인한다. 미첨부·타 판매자·거래 공개 ID는 404다. 연결 활성은 구매자의 자기 기록에 요구하지 않는다. 가림 전 첨부는 주문 가림 때 삭제하며 이미 가린 뒤 늦게 첨부된 사진은 API.md의 R284 보존 규칙을 따른다. API가 30일을 재계산해 차단하지 않고 retention_fixed_at 또는 deleted_at을 확인한다. 기한 후 정리 시작 전에는 열릴 수 있다. 정당한 소유와 첨부가 확인된 파일의 정리 시작 또는 삭제는 410이다.
         */
        get: operations["getFileContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/runner/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 권한 범위의 파일 격리 업로드
         * @description 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. BR-019 양식 원본은 이 자산 업로드로 받지 않는다. enum 밖 purpose=supplier_template은422 VALIDATION_FAILED, 전용 inspect의 비영속 파싱을 사용한다. 과거 File.purpose 값/기존 자산 조회를 삭제하거나 양식판으로 이관하지 않는다. 실제 파일 형식/미디어 오류만 기존415 FILE_TYPE_UNSUPPORTED다. 공급처 새 양식은 현재 대표가 /suppliers/{supplierId}/template/inspect에서 비영속으로 읽는다. portal/runner의 대표 전용 경로 권한은 열지 않는다.
         */
        post: operations["uploadRunnerEvidence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/runner/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 파일 검사 상태·삭제 시각 조회
         * @description 매 요청 대상 권한 검사. 삭제 후 410 FILE_EXPIRED. 개인정보 없는 감사 ID만 유지. 원본 객체 URL은 응답하지 않는다.
         */
        get: operations["getRunnerFile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/runner/files/{fileId}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 민감 파일 서버 경유 내려받기
         * @description 대상/소유/grant/현재 lease/만료/가림/검사 상태를 요청마다 검사하고 감사 기록. 민감 파일에 서명된 원본 URL을 반환하지 않는다. Range/캐시로 권한/삭제를 우회하지 않는다. 삭제 후 410 FILE_EXPIRED.
         */
        get: operations["getRunnerFileContent"];
        put?: never;
        post?: never;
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
        /** @description 업로드 원본·증거는 비공개. 타입/매크로/수식/악성파일 검사 통과 전 업무에 연결하지 않는다. PII 사본 보관은 BR-009. 여러 주문 파일은 min(asset_order_items→order_recipients.mask_due_at)에 파일 전체 실제 삭제, 가린 사본 재생성/접근 차단 보관 없음. 백업 상한 가림+7일. 삭제 뒤 410 FILE_EXPIRED. */
        File: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @enum {string} */
            purpose: "order_import" | "product_import" | "tracking_import" | "supplier_template" | "inspection_photo" | "redacted_evidence" | "batch_export";
            /** @enum {string} */
            state: "검사중" | "사용가능" | "거절됨" | "만료됨";
            /** @description 용도별 고정 표시명. 원 파일명, 경로, 시트명과 객체 키는 이름 원천이 아니다. */
            name: string;
            mediaType: string | null;
            sizeBytes: number | null;
            sha256: string;
            expiresAt: string | null;
            /** @description 검사중 또는 상세 원본이 없는 과거 파일은 null, 검사 완료 사용가능은 빈 배열, 기록된 거절은 1~100개. */
            errors: components["schemas"]["FileInspectionError"][] | null;
            /** @description batch_export 생성 파일에 쓰인 snapshot/양식판. 새 생성 응답에는 필수로 투영하고 업로드 원본에는 만들지 않는다. 구 응답 생략은 legacy 미상이며 default로 추정 금지. */
            templateSelection?: components["schemas"]["BatchTemplateSelection"];
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description file-inspection-v1 또는 v2의 영속 검사 결과. 정렬·중복·상한 및 고정 문구는 API.md 부록을 따른다. */
        FileInspectionError: {
            path: string;
            /** @enum {string} */
            code: "INSPECTION_CONTENT_TYPE_UNSUPPORTED" | "INSPECTION_UNREADABLE" | "INSPECTION_EXPANDED_LIMIT" | "INSPECTION_MACRO" | "INSPECTION_FORMULA" | "INSPECTION_UNSAFE" | "INSPECTION_IMAGE_METADATA" | "INSPECTION_MORE_ERRORS" | "INSPECTION_IMAGE_TOO_LARGE";
            /** @description catalog와 code의 당시 고정 문구. 검사기 원문은 포함하지 않는다. */
            message: string;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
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
        /** @description JSON 쓰기 판은 0~9007199254740991 안전 정수. 상태 전이 version/합성 root mutation_revision의 의미는 자원별로 구별한다. DB bigint는 BigInt 범위 검사 뒤에만 Number로 변환, 초과/증분 고갈은 실패·감소/순환 금지. HTTP ETag와 동일시하지 않는다. */
        Revision: number;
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
        /** @description 415 오류: FILE_TYPE_UNSUPPORTED */
        Error415: {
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
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    uploadFile: {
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
                "multipart/form-data": {
                    /**
                     * @description 이 enum 밖 목적은422 VALIDATION_FAILED. supplier_template은 자산 업로드 목적이 아니며 대표 전용 inspect를 안내한다.
                     * @enum {string}
                     */
                    purpose: "order_import" | "product_import" | "tracking_import" | "inspection_photo" | "redacted_evidence" | "batch_export";
                    /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                    targetId: string;
                    /** Format: binary */
                    file: string;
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
                    "application/json": components["schemas"]["File"] & ({
                        /** @enum {string} */
                        purpose?: "order_import" | "product_import" | "tracking_import" | "inspection_photo" | "redacted_evidence" | "batch_export";
                    } & {
                        [key: string]: unknown;
                    });
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            413: components["responses"]["Error413"];
            415: components["responses"]["Error415"];
            /** @description 422 VALIDATION_FAILED: enum 밖 purpose 등 요청 필드 오류. 실제 파일 형식 오류415와 구별한다. */
            422: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "type": "about:blank",
                     *       "title": "업로드 목적을 확인해 주세요",
                     *       "status": 422,
                     *       "code": "VALIDATION_FAILED",
                     *       "traceId": "synthetic-trace",
                     *       "retryable": false,
                     *       "errors": [
                     *         {
                     *           "path": "/purpose",
                     *           "code": "VALIDATION_FAILED",
                     *           "message": "공급처 양식은 대표 전용 양식 읽기 경로를 사용해 주세요"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/problem+json": components["schemas"]["Problem"] & ({
                        /** @constant */
                        code?: "VALIDATION_FAILED";
                        /** @constant */
                        status?: 422;
                        errors: components["schemas"]["FieldError"][];
                    } & {
                        [key: string]: unknown;
                    });
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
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
                    "application/json": components["schemas"]["File"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getFileContent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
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
                    "application/octet-stream": string;
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    uploadRunnerEvidence: {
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
                "multipart/form-data": {
                    /**
                     * @description 이 enum 밖 목적은422 VALIDATION_FAILED. supplier_template은 자산 업로드 목적이 아니며 대표 전용 inspect를 안내한다.
                     * @enum {string}
                     */
                    purpose: "order_import" | "product_import" | "tracking_import" | "inspection_photo" | "redacted_evidence" | "batch_export";
                    /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                    targetId: string;
                    /** Format: binary */
                    file: string;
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
                    "application/json": components["schemas"]["File"] & ({
                        /** @enum {string} */
                        purpose?: "order_import" | "product_import" | "tracking_import" | "inspection_photo" | "redacted_evidence" | "batch_export";
                    } & {
                        [key: string]: unknown;
                    });
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            413: components["responses"]["Error413"];
            415: components["responses"]["Error415"];
            /** @description 422 VALIDATION_FAILED: enum 밖 purpose 등 요청 필드 오류. 실제 파일 형식 오류415와 구별한다. */
            422: {
                headers: {
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    /**
                     * @example {
                     *       "type": "about:blank",
                     *       "title": "업로드 목적을 확인해 주세요",
                     *       "status": 422,
                     *       "code": "VALIDATION_FAILED",
                     *       "traceId": "synthetic-trace",
                     *       "retryable": false,
                     *       "errors": [
                     *         {
                     *           "path": "/purpose",
                     *           "code": "VALIDATION_FAILED",
                     *           "message": "공급처 양식은 대표 전용 양식 읽기 경로를 사용해 주세요"
                     *         }
                     *       ]
                     *     }
                     */
                    "application/problem+json": components["schemas"]["Problem"] & ({
                        /** @constant */
                        code?: "VALIDATION_FAILED";
                        /** @constant */
                        status?: 422;
                        errors: components["schemas"]["FieldError"][];
                    } & {
                        [key: string]: unknown;
                    });
                };
            };
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getRunnerFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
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
                    "application/json": components["schemas"]["File"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getRunnerFileContent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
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
                    "application/octet-stream": string;
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["Error409"];
            410: components["responses"]["Error410"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
}
