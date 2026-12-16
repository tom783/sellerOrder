// docs/contracts/openapi.yaml의 읽기 모델. pnpm api:web-types로 재생성합니다.
export type paths = Record<string, never>;
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description 권한 필터 뒤 목록. 빈 items와 hasMore=false가 정상 빈 결과다. cursor는 동일 필터/정렬/스냅샷에만 유효하다. */
        ProductPage: {
            items: components["schemas"]["Product"][];
            nextCursor: string | null;
            hasMore: boolean;
            /**
             * Format: date-time
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            asOf: string;
        };
        /** @description 왼쪽 상품 색인과 오른쪽 상품 머리의 공용 조회 모델. 공급처/판매처는 필터·묶어 보기다. */
        Product: {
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
            lastCheckedAt: string | null;
            stale: boolean;
        };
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
            scheduleTimes: string[];
            /** @enum {string} */
            timezone: "Asia/Seoul";
            inheritProductDefaults: boolean;
        };
        /** @description 왼쪽 상품 목록은 listProducts로 독립 조회. 긴급/할 일은 상품명과 함께 홈 위에 모인다. 기본 정렬 긴급→열림→미룸·동순위 기한→id. */
        Dashboard: {
            connections: components["schemas"]["Connection"][];
            preparation: components["schemas"]["Preparation"];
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
        /** @description 내역은 상품별, 전달은 공급처별. 전체 링크 잠금과 7일은 마지막 상품주문 종료 시각 기준. 줄은 송장반영중부터 수정 불가. */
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
             * @description RFC 3339 UTC, Z 표기. 업무 판정은 Asia/Seoul.
             */
            scheduledAt: string;
            state: components["schemas"]["PoState"];
            /** @enum {string} */
            channel: "portal_notification" | "email_file" | "supplier_platform" | "kakao_link" | "kakao_excel" | "manual";
            includedCount: number;
            excludedCount: number;
            lines: components["schemas"]["BatchLine"][];
            confirmationDueAt: string | null;
            deliveredAt: string | null;
            confirmedAt: string | null;
            lockedAt: string | null;
            expiresAt: string | null;
            /** @description 사용 가능하고 현재 batch revision에 맞는 미리보기만 ID 반환, 없거나 stale이면null. 참조 생성은 batch 판 증가 없음. */
            previewFileId: string | null;
            deliveryEvidence: ("channel_receipt" | "external_requery" | "kakao_callback" | "seller_mark") | null;
            /** @description 반환한 미리보기 파일 생성 batch 판. 현재 사용 가능한 파일 없거나 stale이면null. previewFileId와 같이null 또는 같이현재판, 참조 생성으로 판을 올리지 않는다. */
            previewBatchRevision: components["schemas"]["Revision"] | null;
            /** @description previewFileId 파일의 실제 생성 선택. 미선택/stale일 때 null. 파일을 만든 뒤 공급처 현재판이 바뀌어도 그 파일의 선택판은 그대로다. */
            previewTemplateSelection?: components["schemas"]["BatchTemplateSelection"] | null;
            /** @description purchase_orders.template_snapshot_id 투영. freeze 전null, 새 freeze 후 실제 선택 snapshot. 증명 불가 과거 freeze는 legacy_unknown. 현재 공급처 판을 투영하지 않는다. */
            frozenTemplateSelection?: components["schemas"]["BatchTemplateSelection"] | null;
        } & (unknown & unknown & unknown);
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
            quantity: number;
            included: boolean;
            /** @description 공개 제외 사유의 닫힌 enum. DB reason 원문·화면 문구와 구별한다. 양식 필수 누락은 TEMPLATE_REQUIRED_EMPTY와 templateMissingColumns로 투영하며 표시 문장은 목록의 header/binding에서 조립한다. 새 값/알 수 없는 사유를 안전하게 처리하는 소비자 전환 검증 전 새 값 실제 발행 금지. */
            exclusionReason: ("CLAIM_OPEN" | "ORDER_CANCELED" | "MAPPING_INCOMPLETE" | "PREFLIGHT_FAILED" | "EXCHANGE_DUPLICATE_SUSPECTED" | "TEMPLATE_REQUIRED_EMPTY") | null;
            /** @description purchase_orders의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            /** @description TEMPLATE_REQUIRED_EMPTY에서 필수·최소1개인 빠진 칸 목록. 포함 행/다른 제외 사유는 없거나[]다. 기존 enum을 자유 문자열로 바꾸지 않는다. 화면은 header/binding으로 문구를 조립하며 원문 수취인 값은 없다. */
            templateMissingColumns?: components["schemas"]["TemplateMissingColumn"][];
        } & (unknown & unknown);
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
        /** @description 취소/반품에서 생긴 무응답·카톡 미전달·취소 주문 출고는 클레임 칸. 취소 주문 출고는 immediate=true, dueAt=null. 같은 원인은 하나로 묶는다. collection_delayed(수집 지연)는 같은 연결/읽기 종류의 read_deadline_passed 종결이 연속2건일 때 하나. 같은 scope의 다음 읽기 성공만 자동 해소, 다른 연결/종류/중복 Job은 횟수/해소에 영향 없음. causeId는 같은 connectionId이며 상품을 임의 생성하지 않음. API 표현이며 DB 예외 registry/유일성·F-2 시험 선행. R48 collection_delayed는 causeId=collectionScope.connectionId·권한 범위 연결명/읽기 종류로 표시, productId/salesOptionId/productName=null·optionName=""·affectedCount=1. 다른 kind의 상품명 제약은 유지. PR24 TRN-EXC-12: 담당중도 원인 실제 재검증 후 자동해소됨, 해소 시각/이유 제공·판매 알림 생성/발송0·조치 화면 유지. 이미 해소한 조치는 새 효과 없음. 수동/자동 경합은 같은 exception 잠금/CAS·receipt 재생/현재 상태 투영으로 처리, DB/F-2/UI 실제 검증은 후속. */
        Exception: {
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            revision: components["schemas"]["Revision"];
            /** @enum {string} */
            category: "발주·상품" | "송장" | "연결·실행기" | "클레임";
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
        } & (unknown & unknown);
        /** @enum {string} */
        ExcState: "열림" | "긴급" | "담당중" | "미룸" | "해결됨" | "자동해소됨";
        /** @description 수집 지연 예외를 세는 같은 연결·같은 서버 읽기 종류. 다른 연결/종류·같은 Job 중복 tick/receipt 재생은 횟수에 넣지 않는다. 저장/유일성은 DB catalog/F-2 후속. */
        CollectionDelayScope: {
            connectionId: string;
            /** @enum {string} */
            readKind: "order.collect" | "claim.read" | "product.list";
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
