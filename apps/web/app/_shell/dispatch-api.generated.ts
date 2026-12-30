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
         * @description 현 권한과 설정 판을 검사하고 설정 변경과 주문 이동을 원자적으로 수행한다. 상품·판매 옵션 대상은 새 SCR-05 저장과 같은 함수로 고르지 않은 묶음을 보존할 수 있을 때만 개방한다. 사업자명이 필요하면 422 BUSINESS_NAME_REQUIRED로 전부 되돌린다. 상대 등록값 수정은 거부한다. 사업장 마지막 시각 제거와 향후 1년 내 발주일 없음은 422 VALIDATION_FAILED의 errors[].code를 각각 WORKPLACE_LAST_ENABLED_TIME, WORKPLACE_NO_DISPATCH_WITHIN_YEAR로 구분한다.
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
         * @description 변경하지 않고 이동과 파일 수령으로 남는 주문을 보여 준다. 대상 옵션에 전송전확인·전송중 주문이 있으면 409 DISPATCH_IN_PROGRESS 사유다.
         */
        post: operations["previewDispatchSupplierChange"];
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
         * @description 화면의 비교 근거와 현재 인가·전송 전 재확인을 거쳐 접수한다. 두 행동 모두 집합을 비교하며 예상 판 차이만으로 거부하지 않는다. 미래 날짜의 차수는 실제 예정 시각을 지금으로 바꾸고 원래 시각을 보존한다. 확인에서 빠진 주문은 원래 시각의 차수로 보내되 쓸 수 없으면 새로 계산한다. 같은 날짜의 차수는 예정 시각을 바꾸지 않는다. 202는 실제 전송이나 파일 전달 완료를 뜻하지 않는다.
         */
        post: operations["advanceDispatchBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 차수 상세·제외 사유 조회
         * @description 홈을 다시 연 뒤에도 이 응답의 revision과 manualHandoff.currentFileId로 전달함에 필요한 발주서 판과 파일 판을 얻는다. 상세의 Batch.lines에서 included인 상품주문의 orderItemId 집합을 단건 보내기 비교에 사용한다. 전달 대상은 서버가 잠금 뒤 다시 읽는다.
         */
        get: operations["getBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/dispatch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 차수 하나 전송 접수
         * @description 차수열림 또는 검토대기의 상세 포함 주문 집합과 현재 남은 주문을 비교한다. 전달실패는 409 INVALID_TRANSITION이며 retryBatchDelivery를 사용한다. 이미 보냈거나 전송중이면 집합 비교보다 먼저 상태를 판정한다. 발주 시각 전이면 비교와 TRN-PO-01을 함께 확정하고 재확인 뒤 PO-02·04 순서다.  홈·상세·스케줄이 동일 차수 send effect 키를 공유. 포함 행 freeze·버전·상태 검사, 외부 전송은 Job. 취소 재조회 재수행. kakao_excel은 공유 준비만으로 전달됨 아님. BR-019/R98·기획 PR68: 새 양식판이 없으면 예전 파일 자산 유무와 무관하게 양식 없음이다. 기본 열 내려받기는 허용하되 과거 파일 재사용/카카오톡 엑셀 공유는 금지하고 COPY.md 예전 양식 안내를 쓴다. 구성0개는 낱개 수량 칸 필수/선택/미사용 모두 해당 주문만 MAPPING_INCOMPLETE(상품 매칭 필요)로 제외한다. 구성 정확히1개는 주문 수×구성 수량, 2개 이상은 선택 칸이면 해당 셀만 빈 문자열·필수 칸이면 그 주문만 TEMPLATE_REQUIRED_EMPTY와 빠진 칸/예외로 제외한다. 나머지 유효 줄은 보내고0줄이면 파일/전송 효과0이다. 파일 생성 때 실제 판 선택→자산/snapshot 결합→freeze 때 그 실제 snapshot 고정, 재시도 불변·문자 셀·KST 날짜·선잠금/다시 읽기를 유지한다. 혼합 공급처는 잠금 뒤 실제 업무 조건을 확인한 해당 operation의409 PREFLIGHT_FAILED다. 이전 DB55000을 SQLSTATE만으로 공개409에 매핑하지 않는다.
         */
        post: operations["dispatchBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/dispatch": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 보이는 열린 차수 이대로 보내기
         * @description 화면이 읽은 complete homeSnapshot과 명시적 batchId 목록만 보낸다. 전달실패인 연결 공급처 발주서도 같은 요청에서 집합을 비교하고 PO-08로 다시 보낸다. 전달 이력이 있거나 받은 파일의 취소 물음이 풀리지 않으면 recheck_failed이고 보내지 않는다. 결과와 sendVersion은 보내기와 같다. 과거 전달된 차수는 T277-194의 남은 줄이 없으면 확인하지 못해 보내지 않는다.  새로 열린 차수를 몰래 포함하지 않는다. 차수별 원자적/사이 부분 성공은 getCommand. 단건과 같은 차수의 전송 잠금 및 업무 키를 쓴다. BR-019/R98·기획 PR68: 새 양식판이 없으면 예전 파일 자산 유무와 무관하게 양식 없음이다. 기본 열 내려받기는 허용하되 과거 파일 재사용/카카오톡 엑셀 공유는 금지하고 COPY.md 예전 양식 안내를 쓴다. 구성0개는 낱개 수량 칸 필수/선택/미사용 모두 해당 주문만 MAPPING_INCOMPLETE(상품 매칭 필요)로 제외한다. 구성 정확히1개는 주문 수×구성 수량, 2개 이상은 선택 칸이면 해당 셀만 빈 문자열·필수 칸이면 그 주문만 TEMPLATE_REQUIRED_EMPTY와 빠진 칸/예외로 제외한다. 나머지 유효 줄은 보내고0줄이면 파일/전송 효과0이다. 파일 생성 때 실제 판 선택→자산/snapshot 결합→freeze 때 그 실제 snapshot 고정, 재시도 불변·문자 셀·KST 날짜·선잠금/다시 읽기를 유지한다. 혼합 공급처는 잠금 뒤 실제 업무 조건을 확인한 해당 operation의409 PREFLIGHT_FAILED다. 이전 DB55000을 SQLSTATE만으로 공개409에 매핑하지 않는다.
         */
        post: operations["dispatchBatches"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/batches/{batchId}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 홈에서 이번 발주서 빼기
         * @description 사유 입력 없이 홈에서 뺌으로 기록한다. 검토대기 PO-05, 시각 전 차수열림 PO-38, 확정한 외부 차수로 전달된 적 없고 대체된 판을 포함해 파일을 받은 적 없는 파일 직접 전달의 전달실패 PO-39를 받는다. 시각이 되면 저절로 나갈 자동 발주의 PO-38과 자체 출고를 거부한다. PO-39는 자동 발주에서 시작했어도 현재 연결이 끊겨 파일로 전하는 발주라면 허용한다. 현재 연결이 살아 있으면 다시 보내기만 가능하며 빼기를 숨기고 서버도 거부한다. 파일을 받았거나 자동으로 나갈 차수이거나 자체 출고이거나 연결이 활성인 경우를 구분한다. post_failed 뒤 연결이 끊기면 PO-39를 허용하고 link_inactive 뒤 다시 연결되면 거부한다. 신규 요청은 현재 연결·파일 수령·상태와 예상 판을 다시 확인한다. 시각 전에 뺐으면 그 시각까지 새로 온 주문도 다음 차수로 가며 같은 시각 차수를 다시 열지 않는다. 상태와 거부 사유를 먼저 판정하고 홈은 예상 판 없이 새 주문도 옮긴다.
         */
        post: operations["cancelBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/commands/{commandId}/dispatch-results": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 발주 명령의 발주서별 처리 결과 조회
         * @description 현재 판매자 권한과 명령 소유권을 확인한다. 보내기·다시 보내기와 앞당긴 파일 요청 명령의 접수 대상마다 결과를 하나 반환하고 아직 처리 전인 발주서도 pending으로 보인다. 전송중인 시도의 다음 판에 PO-06이나 PO-07이 없으면 결과 미확정으로 둔다. 다른 종류의 명령과 타 판매자의 명령은 404다. 결과 조회는 다시 보내지 않는다.
         */
        get: operations["getDispatchCommandResults"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/fulfillment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 상품 기본 공급처·스케줄 저장
         * @description 상품 기본값 변경. 이미 전송한 차수·주문의 스냅샷은 바꾸지 않는다. 옵션 override는 유지한다.
         */
        put: operations["updateProductFulfillment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/sales-options/{salesOptionId}/fulfillment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 판매 옵션 공급처·스케줄 예외 저장
         * @description 상품 소속 옵션만. inheritProductDefaults=true는 DB NULL override로 상속하며 미입력과 구분한다. 발주된 스냅샷은 불변.
         */
        put: operations["updateOptionFulfillment"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/listings/{listingId}/mapping": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * 판매자가 확인한 상품 연결 저장
         * @description 지정한 SKU·공급처·스케줄을 한 줄 안에서 원자 저장. 완전 일치 원문 규칙만 자동 적용, 취소 주문 보류 유지, 이미 발주된 건 불변. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다.
         */
        put: operations["updateMapping"];
        post?: never;
        /**
         * 상품 연결 해제
         * @description TRN-ORD-35·36에 따라 주문을 매칭 필요로 돌린다. 클레임 보류 주문도 매칭 필요가 되며 보류 표시는 남는다. 이미 발주된 이행은 영향 없음.
         */
        delete: operations["unlinkMapping"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mappings/bulk": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 판매 옵션별 발주 준비 일괄 저장
         * @description 판매 옵션 줄별 성공/실패. 한 줄 SKU·공급처·스케줄 3칸은 전부 저장 또는 전부 거절. 성공 줄만 다음 스케줄 차수로. 중복 같은 옵션 줄은 422. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다.
         */
        post: operations["savePreparationRows"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mapping-line": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 연결 줄 하나 읽기
         * @description 연결 줄 하나의 상품명 원문 전체, 이름마다 확인했는지, 확인한 이름 목록과 그 판, 지금 연결, 다시 확인할 까닭, 할 수 있는 일을 준다(T277-265, BR-007). 지금 연결이 없는 줄이면 바로 앞 연결의 판매 옵션과 배수도 준다(R475). 줄은 판매처(salesSourceId)와 두 식별 영역의 원문 정확값으로 찾는다. 홈의 연결 필요와 연결 확인은 HomeTask.target의 salesSourceId와 listingIdentity를, 연결 필요 목록은 ListingConnectionRow의 salesSourceId와 identity를 그대로 넣는다. listListings의 저장 행이면 원문으로 같은 값을 만든다. ListingConnectionRow.id와 Listing.id는 넣지 않는다. 연결된 줄과 재확인필요만 있는 줄도 읽는다. names는 자르지 않으며 전부 담지 못하면 503이다. 남의 판매처, 없는 판매처, 살아 있는 저장 행이 없는 줄은 모두 404다. 식별 영역과 맞지 않는 값의 조합은 400이다. 아무것도 바꾸지 않는다.
         */
        get: operations["getMappingLine"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mapping-line/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 연결이 맞아요
         * @description 재확인필요인 줄의 지금 연결을 그대로 두고 맞다고 확인한다(TRN-MAP-06). 화면에 보인 이름 전부(shownNames)와 보인 연결(shownConnection)을 보내면 그 이름만 확인한 이름에 더한다. 그사이 사라진 이름도 화면에 보였으면 더한다(R476). 확인한 이름의 기록이 없던 연결이면 같은 상품으로 새 목록을 만든다. 배수를 고치지 않은 확인이면 전에 확인한 이름은 처음 확인한 때를 그대로 둔다. 읽은 뒤에 화면에 없던 새 이름이 들어왔으면 아무것도 저장하지 않고 409 LINE_NAMES_CHANGED와 지금 줄을 준다. 보인 이름이 사라지기만 했으면 저장한다(R476). 연결이 그사이 바뀌었으면 409 LINE_CONNECTION_CHANGED다. 그래서 보이지 않은 이름은 확인한 것이 되지 않는다. 확인하면 줄의 모든 저장 행이 연결됨이 되고(발견됨이 섞였어도 줄 전체가 같은 상품에 연결된다), 기다리던 주문은 발견됨이던 판매의 것까지 발주대기로 간다(TRN-ORD-03). 취소가 열린 주문은 발주보류로 간다(TRN-ORD-48). 그 주문은 어느 수에도 세지 않지만 이 연결을 따른다(R476). 반품·교환이 들어온 원 주문과 이미 보냈는지 묻는 주문은 가지 않는다. 연결된 상품과 이미 발주된 주문은 바뀌지 않는다. 판매처가 담는 수량을 바꾼 때는 quantityMultiplier로 배수만 고쳐 확인할 수 있다(R466). 보내지 않으면 지금 배수를 그대로 쓴다. 줄의 연결은 새 배수 하나가 되고 기다리던 주문과 새 주문부터 쓴다. 이미 지금 연결을 따르던 주문은 바뀌기 전 이름으로 팔린 것이라 전 배수 그대로다. 배수를 고치면 확인한 이름 목록은 shownNames만으로 새로 시작하고 확인한 때도 그때가 된다(R467). 그 판매 줄을 고른 주문서는 다시 고를 때까지 409 ORDER_FORM_SELECTION_CHANGED다. 옮기는 주문이 없으므로 확인 창과 impactToken이 없다. 발주서에 든 주문을 옮기지 않으므로 보내는 중이어도 받는다. 연결된 내 상품이 삭제됐으면 MAPPED_PRODUCT_REMOVED, 한 줄에 지금 연결이 둘 이상이면 MULTIPLE_CONNECTIONS, 다시 확인할 것이 없으면 STATE_NOT_ELIGIBLE이다. 순서는 현재 권한, 줄을 찾음(404), 같은 요청의 재생(멱등), 연결이 둘 이상(409), 연결의 바뀜(409), 받아들일 수 없는 사유(409), 보이지 않은 새 이름(409), 판(412)이다. 같은 키의 재전송은 최초 결과를 재생하고 이름을 다시 더하지 않는다. 다른 키로 같은 내용을 다시 보내면 배수를 고쳤던 요청은 shownConnection이 지금 연결과 달라 409 LINE_CONNECTION_CHANGED이고, 고치지 않았던 요청은 연결이 그대로이고 다시 확인할 것이 없어 409 STATE_NOT_ELIGIBLE이다.
         */
        post: operations["confirmMappingLine"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mapping-line/change-preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 연결을 바꾸거나 해제하기 전 미리보기
         * @description 다른 상품에 연결하거나 해제하면 무엇이 바뀌는지 먼저 준다(TRN-MAP-07·08, SCN-MAP-06·10). 아무것도 바꾸지 않는다. 지금 연결이 있으면 confirmationRequired=true이고 확인 창에 보일 지금 연결, 새 연결, 아직 발주 안 된 주문 수, 연결을 기다리던 주문 수, 공급처를 따로 정한 주문 수와 확인값(impactToken)을 준다. 대상 주문이 0건이어도 연결이 바뀌므로 확인한다. 지금 연결이 없는 줄의 첫 연결이면 false이고 확인값은 null이다. 연결됨에 발견됨이나 제안있음이 섞이고 재확인필요가 없는 줄을 지금과 같은 옵션과 배수로 연결할 때도 바뀌는 연결과 옮길 주문이 없어 false이고 확인값은 null이다(R476). affectedOrderCount는 옛 연결로 남은 주문도 포함하며 변경 때 새 옵션과 이미 같은 주문은 제외한다(R507). 확인값은 연결(줄, 하려는 일, 지금 연결, 새 연결)과 주문(화면에 보인 세 수의 주문 집합)을 따로 견줄 수 있게 묶은 것이다. 수가 같아도 주문이 다르면 달라진다. 서버는 확인값을 저장하지 않고 저장할 때 다시 계산해 견준다. 대상 주문이 재확인 중이거나 보내는 중인 발주서에 있으면 409 DISPATCH_IN_PROGRESS다. 모든 저장 행이 연결됨인 줄을 지금과 똑같은 연결로 바꾸려 하거나 재확인필요가 있는 줄에서 똑같은 연결을 고르거나 연결됨이 없는 줄을 해제하려 하면 409 STATE_NOT_ELIGIBLE이다. 옵션은 같고 배수만 다르면 재확인필요가 없는 줄은 409 MULTIPLIER_ONLY_CHANGE이고, 있는 줄은 confirmMappingLine에서 고치므로 409 STATE_NOT_ELIGIBLE이다. 연결할 옵션에 이미 있는 SKU, 공급처, 발주 시각과 다른 값을 보내면 409 OPTION_SETUP_ALREADY_SET이고 다른 칸과 그 옵션의 지금 값 셋(currentSetup)을 준다. 연결할 판매 옵션이 없거나 남의 것이면 404다. 있지만 그 옵션이나 상품이 삭제되거나 보관됐으면 409 TARGET_PRODUCT_REMOVED다. 정한 뒤에도 상품 코드나 공급처가 비거나 구성 SKU의 공급처가 나뉘면 422 MAPPING_INCOMPLETE다. 발주 시각이 빈 것은 422가 아니다. 순서는 현재 권한, 줄을 찾음(404), 고른 옵션을 찾음(404), 고른 옵션이 삭제되거나 보관됨(409), 받아들일 수 없는 사유(409), 이미 있는 값과 다름(409), 빈 칸(422), 보내는 중(409)이다. 해제에는 고른 옵션과 칸의 검사가 없다.
         */
        post: operations["previewMappingLineChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mapping-line/connect": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 줄 전체를 상품에 연결
         * @description 줄 전체를 내 상품의 판매 옵션 하나에 연결한다. 지금 연결이 없으면 첫 연결이고(TRN-MAP-02·03) impactToken=null로 보낸다. 지금 연결이 있으면 바꾸는 것이고(TRN-MAP-08) previewMappingLineChange를 보이고 확인받은 impactToken이 있어야 한다. 저장하는 순간 다시 계산해 연결이 다르면 409 LINE_CONNECTION_CHANGED, 주문이 다르면 409 LINE_ORDERS_CHANGED이고 둘 다 지금 줄과 지금 미리보기를 준다. 연결됨에 발견됨이나 제안있음이 섞이고 재확인필요가 없는 줄을 지금과 같은 옵션과 배수로 연결할 때도 impactToken=null로 보낸다(R476). 바뀌는 연결이 없으므로 확인한 이름 목록은 그대로 두고 shownNames를 더한다. impactToken=null인데 그사이 다른 연결이 생겼거나 바뀌었으면 연결이 바뀐 것이다. 지금 연결이 보낸 target과 똑같으면 바뀐 것이 아니고, 옵션은 같고 배수만 다르면 보낸 판이 지금 판과 같을 때만 바뀐 것이 아니다. 둘 다 바뀌었으면 연결이 바뀐 것만 준다. 화면은 새 내용으로 다시 확인받고 새 멱등 키로 보낸다. shownNames는 화면에 보인 이름 전부이고 그 이름만 새 연결의 확인한 이름이 된다. 새 연결은 앞 연결의 이름 목록을 물려받지 않는다. 화면에 없던 새 이름이 들어왔으면 409 LINE_NAMES_CHANGED다. 보인 이름이 사라지기만 했으면 저장한다(R476). 저장하는 것은 판매 옵션과 배수다. SKU, 공급처, 발주 시각은 그 옵션에 비어 있던 값을 처음 정할 때만 함께 저장한다. 이미 있는 값과 같으면 받고, 다르면 아무것도 저장하지 않고 409 OPTION_SETUP_ALREADY_SET과 다른 칸, 그 옵션의 지금 값 셋(currentSetup)을 준다. 있던 값은 상품의 발주 설정에서 바꾼다. 비어 있던 값을 채우면 같은 옵션에 연결된 다른 줄에서 그 값이 없어 기다리던 주문도 발주에 들어갈 수 있다. 상품의 발주 설정에서 채운 것과 같고, 이 줄의 수와 확인값에는 넣지 않는다. 연결할 판매 옵션이 없거나 남의 것이면 404다. 있지만 그 옵션이나 상품이 삭제되거나 보관됐으면 409 TARGET_PRODUCT_REMOVED이고 다른 상품을 고르게 한다(R476). 정한 뒤에도 상품 코드나 공급처가 비거나 구성 SKU의 공급처가 나뉘면 422 MAPPING_INCOMPLETE다. 발주 시각이 빈 것은 422가 아니다. 연결을 저장하고 주문은 발주 시각이 생길 때까지 기다린다(TRN-MAP-02, BR-025). 옵션은 같고 배수만 다르면 재확인필요가 없는 줄은 409 MULTIPLIER_ONLY_CHANGE이고 해제한 뒤 다시 연결한다. 재확인필요가 있는 줄은 confirmMappingLine에서 고치므로 409 STATE_NOT_ELIGIBLE이다. 모든 저장 행이 연결됨인 줄을 똑같은 연결로 보내도 409 STATE_NOT_ELIGIBLE이다. 지금 연결이 둘 이상이면 그 가운데 하나를 골라 맞출 수 있다. 연결은 늘 앞으로도 적용되므로 applyFuture를 받지 않는다. 바꾸면 이 줄의 아직 발주 안 된 대상 주문이 새 연결을 따른다(TRN-ORD-46·47). 옛 주문서 링크로 뒤늦게 등록된 주문과 옛 상품에서 대체 공급처를 정해 발주대기가 된 주문도 포함한다(R507). 새 옵션과 이미 같은 주문은 그대로 두고 배수도 유지한다. 옮긴 주문 수(movedOrderCount)는 확인받은 affectedOrderCount와 같다. 어느 발주서의 주문을 옮기고 두는지는 x-dispatch-supplier-change-contract의 moves, retained, fileException과 같다. 공급처가 받았는지 모르는 주문, 이미 나갔을 수 있는 발주서에서 빠진 주문, 교환 재발송(공급처를 따로 정한 것도), 품절로 답했고 대체 공급처를 아직 정하지 않은 주문도 둔다. 출고할 목록이 된(TRN-PO-30) 자체 출고 주문은 이미 발주한 것으로 보고 둔다. 시각만 지났고 아직 열린 발주서면 옮긴다. 공급처를 따로 정한 주문만 그 계약과 다르게 옮긴다. 클레임 보류는 그대로다. 연결을 기다리던 주문 가운데 취소가 열린 것은 발주보류로 가고(TRN-ORD-48) 어느 수에도 세지 않지만 새 연결을 따른다(R476). 이 줄에서 취소 요청으로 보류된 대상 주문은 affectedOrderCount에 센다(R463). 판매자가 그 주문만 다른 공급처로 정해 둔 주문도 새 상품의 공급처로 간다. 따로 정한 공급처는 앞 상품을 보고 고른 곳이라 새 상품을 팔지 않을 수 있기 때문이다. 해제했다가 다시 연결할 때도 같다. 보냈거나 파일을 받은 발주서의 주문과 이미 발주된 주문은 바뀌지 않는다. 대상 주문이 재확인 중이거나 보내는 중인 발주서에 있으면 저장하지 않고 409 DISPATCH_IN_PROGRESS다. 비게 된 발주서는 닫는다. 순서는 현재 권한, 줄을 찾음(404), 같은 요청의 재생(멱등), 고른 옵션을 찾음(404), 연결의 바뀜(409), 고른 옵션이 삭제되거나 보관됨(409), 받아들일 수 없는 사유(409), 이미 있는 값과 다름(409), 빈 칸(422), 보내는 중(409), 보이지 않은 새 이름(409), 주문의 바뀜(409), 판(412)이다. 같은 키의 재전송은 최초 결과를 재생하고 주문을 다시 옮기지 않는다.
         */
        post: operations["connectMappingLine"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/mapping-line/unlink": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 줄 전체의 연결 해제
         * @description 줄 전체의 연결을 해제한다(TRN-MAP-07). 저장 행 하나만 풀지 않는다. previewMappingLineChange의 돌아갈 주문 수를 보이고 확인받은 impactToken이 있어야 한다. 저장하는 순간 다시 계산해 연결이 다르면 409 LINE_CONNECTION_CHANGED, 주문이 다르면 409 LINE_ORDERS_CHANGED이고 아무것도 저장하지 않는다. 둘 다 바뀌었으면 연결이 바뀐 것만 준다. 해제하면 이 줄의 아직 발주 안 된 대상 주문이 매칭 필요로 돌아가 발주서에서 빠지고(TRN-ORD-35·36, 제외 사유 매칭 필요) 클레임 보류 표시는 남는다. 옛 주문서 링크로 뒤늦게 등록된 주문과 옛 상품에서 대체 공급처를 정해 발주대기가 된 주문도 포함한다(R507). 받은 파일을 "아직 안 전했어요"라고 답했고 새 파일을 받기 전인 주문도 돌아간다. 보냈거나 파일을 받은 발주서의 주문과 이미 발주된 주문은 그대로다. 대상 주문이 재확인 중이거나 보내는 중인 발주서에 있으면 저장하지 않고 409 DISPATCH_IN_PROGRESS다. 비게 된 발주서는 닫는다. 해제한 뒤 같은 정확값으로 들어오는 판매는 자동으로 연결되지 않는다. 연결됨과 재확인필요가 섞인 줄이면 재확인필요 행도 발견됨이 된다(TRN-MAP-09). 재확인필요만 있는 줄처럼 연결됨인 저장 행이 하나도 없으면 409 STATE_NOT_ELIGIBLE이다. 판매자가 그 주문만 다른 공급처로 정해 둔 주문도 돌아가고, 다시 연결하면 연결한 상품의 공급처로 간다. 출고할 목록이 된(TRN-PO-30) 자체 출고 주문은 그대로다. 두는 주문은 connectMappingLine과 같다. 순서는 현재 권한, 줄을 찾음(404), 같은 요청의 재생(멱등), 연결의 바뀜(409), 받아들일 수 없는 사유(409), 보내는 중(409), 주문의 바뀜(409), 판(412)이다. 같은 키의 재전송은 최초 결과를 재생하고 다시 해제하지 않는다. 다른 키로 다시 누르면 확인받은 연결이 이미 없으므로 409 LINE_CONNECTION_CHANGED다. 이때 current.preview가 null이고 화면은 STATE_NOT_ELIGIBLE의 글을 보인다(R476).
         */
        post: operations["unlinkMappingLine"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 상품의 발주 설정 읽기
         * @description 보관되지 않은 판매 옵션을 실효 공급처별로 모아 읽는다. 설정·보기용 후보 계산·조회 실패는 상태를 바꾸지 않는다.
         */
        get: operations["getProductOrderSettings"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/supplier-candidates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 옵션이 갈 수 있는 공급처 보기
         * @description 고른 옵션에 실제로 적용될 일정과 공급처별 공급가를 계산한다. 지금 공급처와 고를 수 없는 공급처도 사유와 함께 반환하며 어떤 설정도 바꾸지 않는다.
         */
        post: operations["listProductDispatchSupplierCandidates"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/supplier-change/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 옵션의 공급처 변경 미리보기
         * @description 선택·대상 공급처의 자격을 다시 검사한다. 처음 정할 때 풀리는 주문과 공급처를 바꿀 때 이동하는 주문을 구별하고 남는 옵션과 시각을 보여 준다. 전송전확인·전송중이면 409다.
         */
        post: operations["previewProductDispatchSupplierChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/supplier-change": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 옵션의 공급처와 수정한 품목명·공급가 저장
         * @description 공급처 변경과 수정한 모든 칸, 주문 이동과 할 일 반영을 한 트랜잭션으로 확정한다. 일정 설정값은 보존하며 저장 때 실제 이동을 다시 계산한다. 전송전확인·전송중이면 전체 무변경 409다.
         */
        post: operations["saveProductDispatchSupplierChange"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/schedule/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 옵션의 발주 시각 미리보기
         * @description 같은 공급처 묶음의 선택에 대해 옵션별 앞·뒤 실제 시각과 옮겨지는 주문을 계산한다. 설정과 주문은 바꾸지 않는다.
         */
        post: operations["previewProductDispatchSchedule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/schedule": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 고른 옵션의 발주 시각 저장
         * @description 같은 공급처 묶음의 선택에 일정만 적용하고 선택 밖 옵션의 실효 시각을 보존한다. 저장 시 실제 영향을 다시 계산한다.
         */
        post: operations["saveProductDispatchSchedule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/order-settings/option-details": {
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
         * 공급처 묶음의 품목명과 공급가 변경분 저장
         * @description 같은 현재 공급처가 보내는 옵션의 지정한 칸만 한 트랜잭션으로 저장한다. 어느 칸이든 실패하면 모두 되돌린다.
         */
        patch: operations["saveProductOrderOptionDetails"];
        trace?: never;
    };
    "/sales-options/{salesOptionId}/supply-cost/{supplierId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 지정한 공급처의 판매 옵션 공급가 읽기
         * @description 판매자 소유 옵션과 공급처의 짝을 조회하고 공급가가 없으면 200과 모름을 돌려준다.
         */
        get: operations["getSupplierOptionSupplyCost"];
        /**
         * 지정한 공급처의 판매 옵션 공급가 기록 또는 비움
         * @description 지정한 공급처와 옵션의 짝에만 판매자가 정한 내 판매 옵션 한 개의 공급가를 저장한다. 합의한 공급가가 있는 짝은 읽기 전용이다.
         */
        put: operations["updateSupplierOptionSupplyCost"];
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
        /** @description slots는 선택된 설정이며 실제 나갈 시각은 nextDispatch다. 공급처 상대 등록값은 보기만 가능하다. 옵션은 상품을 상속하거나 공급처 상속을 명시할 수 있고, 상품은 공급처를 상속할 수 있다. 판매 옵션의 inherit_supplier는 T277-377 뒤에만 반환한다. */
        DispatchCalendarRead: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** @description 사업장 일정이 등록되기 전에는 null이다. */
            revision: components["schemas"]["Revision"] | null;
            /** @enum {string} */
            source: "seller" | "counterparty" | "workplace" | "product";
            editable: boolean;
            /** @enum {string} */
            mode: "unset" | "own" | "inherit_supplier" | "inherit_product" | "aggregate";
            slots: components["schemas"]["DispatchTimeSlot"][];
            closedDays: components["schemas"]["DispatchClosedDay"][];
            nextDispatch: components["schemas"]["DispatchNextOccurrence"] | null;
            supplierCalendars?: components["schemas"]["DispatchSupplierCalendarRead"][];
            /** @constant */
            timezone: "Asia/Seoul";
            /** @description all_suppliers의 예상 판 */
            calendarVersion?: string;
            separatelyScheduledProductCount: number;
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        DispatchCalendarTarget: {
            /** @enum {string} */
            kind: "workplace" | "all_suppliers" | "supplier" | "product" | "sales_option";
            id: string | null;
        } & unknown;
        /** @description JSON 쓰기 판은 0~9007199254740991 안전 정수. 상태 전이 version/합성 root mutation_revision의 의미는 자원별로 구별한다. DB bigint는 BigInt 범위 검사 뒤에만 Number로 변환, 초과/증분 고갈은 실패·감소/순환 금지. HTTP ETag와 동일시하지 않는다. */
        Revision: number;
        /** @description 시간대는 Asia/Seoul, HTTP 요일은 월요일 1부터 일요일 7이다. 공통 함수는 일요일 0, DB는 월요일 1부터 2의 거듭제곱 비트로 변환한다. 같은 시각과 같은 요일 집합을 중복할 수 없다. */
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
            /** @description HTTP 월요일 1~일요일 7 */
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
        DispatchSupplierCalendarRead: {
            supplierId: string;
            revision: components["schemas"]["Revision"];
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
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
        /** @description 시각과 쉬는 날 변경을 한 요청으로 원자 저장한다. mode=unchanged이면 slots는 빈 배열이다. 공급처 화면은 새 쉬는 날에 이 공급처만 또는 직접 정하는 모든 공급처만 허용하고 다른 공급처 ID를 거부한다. 대상 ID와 선택 ID의 일치는 서버에서 검증한다. 여러 공급처 선택과 적용 대상 변경은 all_suppliers에서만 가능하다. 이미 바뀐 쉬는 날 행은 412다. 상품과 옵션의 상속은 대상을 검증하며 연결된 공급처의 등록값과 쉬는 날을 변경하려 하면 거부한다. expectedRevision은 설정 판이며 주문 수 변동 때문에 변경되지 않는다. */
        DispatchCalendarMutation: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** @description 사업장 최초 등록과 공급처 전체에는 null이며 그 밖에는 자원 판을 준다. 공급처 전체는 calendarVersion으로 검사한다. */
            expectedRevision: components["schemas"]["Revision"] | null;
            /** @description all_suppliers 조회에서 받은 예상 판 */
            calendarVersion?: string;
            /** @enum {string} */
            intent: "requested" | "closed_days_only";
            /** @enum {string} */
            mode: "unchanged" | "own" | "inherit_supplier" | "inherit_product";
            slots: components["schemas"]["DispatchTimeSlot"][];
            closedDayChanges: components["schemas"]["DispatchClosedDayChange"][];
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown & unknown);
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
        /** @description 부작용 없는 현재 추정치. 오늘을 포함한 1년 안에 발주일이 없으면 기간은 null이다. 다음 발주 none_within_year만으로 발주일이 없다고 판단하지 않는다. 오늘 발주 시각이 이미 지났으면 none_within_year와 기간이 함께 가능하다. 주문 수는 판매자 자신의 주문만 포함한다. 공유 쉬는 날의 기한 초과 수는 모든 적용 공급처의 합이고 다른 공급처 이동 수를 별도로 준다. 사업장 미리보기의 거래 상대 정보는 거래처 수만 있으며 상대의 주문 수와 발송 기한은 포함하지 않는다. */
        DispatchCalendarPreview: {
            target: components["schemas"]["DispatchCalendarTarget"];
            /** Format: date-time */
            asOf: string;
            /** @description 이미 쓴 시각을 건너뛰지 않는 달력 기준 */
            before: components["schemas"]["DispatchComputedNextOccurrence"] | null;
            /** @description 이미 쓴 시각을 건너뛰지 않는 달력 기준 */
            after: components["schemas"]["DispatchComputedNextOccurrence"] | null;
            movedBatches: components["schemas"]["DispatchMovedBatch"][];
            movedOrderCount: number;
            lateOrderCount: number;
            waitingOrderCount: number;
            affectedSupplierCount: number;
            otherSupplierMovedOrderCount: number;
            noOrderPeriod: components["schemas"]["DispatchNoOrderPeriod"] | null;
            supplierChanges: components["schemas"]["DispatchSupplierCalendarChange"][];
            connectedCounterpartyCount: number | null;
        } & (unknown & unknown);
        /** @description 계산 실패는 성공 응답에 넣지 않고 503으로 반환한다. */
        DispatchComputedNextOccurrence: components["schemas"]["DispatchNextOccurrence"] & {
            /** @enum {unknown} */
            state?: "scheduled" | "no_enabled_time" | "none_within_year";
        };
        /** @description 같은 발주서가 여러 시각으로 나뉘면 이동마다 한 줄이다. */
        DispatchMovedBatch: {
            batchId: string;
            /** Format: date-time */
            originalScheduledAt: string;
            orderCount: number;
            /** @description 이미 쓴 시각을 건너뛴 실제 시각 */
            nextDispatch: components["schemas"]["DispatchComputedNextOccurrence"];
        };
        /** @description R328. 오늘부터 1년 안에서 시작하는 새로 생기거나 길어지는 3일 이상의 가장 이른 기간. 종료가 오늘 기준 1년 경계를 넘어도 시작일부터 1년 안에 끝나면 실제 종료일을 준다. 시작일부터 1년 안에 끝나지 않으면 endsOn=null이고 시작일부터 발주가 없다고 표시한다. 날짜 양끝 포함이다. 종료가 시작보다 앞이거나 기간이 3일 미만이면 거부한다. 날짜 간 비교와 일수 계산은 서버 계약 시험으로 검증한다. */
        DispatchNoOrderPeriod: {
            /** Format: date */
            startsOn: string;
            /** Format: date */
            endsOn: string | null;
        };
        /** @description 직접 정하는 공급처 각각의 달력 기준 이전과 이후 값이다. */
        DispatchSupplierCalendarChange: {
            supplierId: string;
            before: components["schemas"]["DispatchComputedNextOccurrence"];
            after: components["schemas"]["DispatchComputedNextOccurrence"];
        };
        /** @description 사업장의 마지막 켜진 시각 제거와 향후 1년 내 발주일 없음은 errors 항목의 고유 코드로 구분한다. */
        DispatchWorkplaceValidationProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status: 422;
            /** @constant */
            code: "VALIDATION_FAILED";
            errors: unknown[];
        };
        /** @description 저장 시 다시 계산한 실제 수다. 미리보기 뒤 주문이 늘어도 이 이유로 저장을 거부하지 않는다. 사업자명 요청을 닫으면 시각 변경을 제외한 새로운 요청만 closed_days_only로 구분한다. */
        DispatchCalendarSaveResult: {
            calendar: components["schemas"]["DispatchCalendarRead"];
            actualMovedOrderCount: number;
            movedBatches: components["schemas"]["DispatchMovedBatch"][];
            /** @enum {string} */
            savedPart: "requested" | "closed_days_only";
        };
        /** @description 상품의 공급처를 고르거나 옵션이 상품의 공급처를 다시 따른다. 전송 중이면 409다. */
        DispatchSupplierChange: {
            target: components["schemas"]["DispatchCalendarTarget"];
            expectedRevision: components["schemas"]["Revision"];
            /** @enum {string} */
            mode: "own" | "inherit_product";
            supplierId: string | null;
        } & unknown;
        /** @description 상태를 바꾸지 않는다. 보류 주문을 포함하며 nextDispatch는 이미 쓴 시각을 건너뛴 실제 주문의 다음 시각이다. 계산 실패는 503이다. */
        DispatchSupplierChangePreview: {
            /** Format: date-time */
            asOf: string;
            movedOrderCount: number;
            nextDispatch: components["schemas"]["DispatchComputedNextOccurrence"];
            lateOrderCount: number;
            retainedFileOrderCount: number;
        };
        /** @description R321의 구별 가능한 공통 409 사유. 오류 코드는 기존 Problem을 유지하고 errors 항목의 고유 code로 구분한다. */
        DispatchInProgressProblem: components["schemas"]["Problem"] & {
            /** @constant */
            status: 409;
            /** @constant */
            code: "INVALID_TRANSITION";
            errors: unknown[];
        };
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
        /** @description 지금 보내기 또는 파일 받기와 화면의 비교 근거를 구분한다. 실제 전달은 기존 Job 또는 파일 전달 완료 절차를 따른다. */
        DispatchAdvanceRequest: {
            /** @enum {string} */
            action: "send_now" | "receive_file";
            comparison: components["schemas"]["DispatchAdvanceComparison"];
        };
        DispatchAdvanceComparison: {
            /** @constant */
            source: "home";
            homeSnapshot: string;
        } | {
            /** @constant */
            source: "detail";
            orderItemIds: string[];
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
        DispatchRetryRequest: {
            /** @enum {string} */
            channel: "portal_notification" | "email_file" | "supplier_platform" | "kakao_link" | "kakao_excel" | "manual";
            comparison: components["schemas"]["DispatchAdvanceComparison"];
        };
        DispatchBatchRequest: {
            /** @description getBatch에서 본 포함 상품주문 ID이며 비교에만 사용한다. */
            orderItemIds: string[];
        };
        DispatchBatchesRequest: {
            /** @description 발주 coverage가 complete인 홈 조회의 snapshot */
            homeSnapshot: string;
            /** @description 화면에서 누른 발주서만 명시한다. */
            batchIds: string[];
        };
        /** @description 다음 발주의 예정 없음과 확인 못 함도 DispatchNextOccurrence로 구분한다. */
        BatchRemoveResult: {
            batchId: string;
            /** @description 실제 이월한 고유 상품주문 수 */
            movedOrderCount: number;
            nextDispatch: components["schemas"]["DispatchNextOccurrence"];
        };
        /** @description 사유가 겹칠 때의 우선순위는 정하지 않는다. 멱등 충돌은 사유 코드를 요구하지 않는다. */
        BatchRemoveConflict: components["schemas"]["Problem"] & {
            /** @constant */
            status: 409;
            /** @enum {unknown} */
            code: "INVALID_TRANSITION" | "IDEMPOTENCY_KEY_REUSED";
        };
        /** @description 요청한 발주서마다 정확히 한 결과가 있어야 한다. 중복 batchId와 요청 대상 일치는 서버가 검사한다. */
        DispatchCommandResults: {
            commandId: string;
            results: components["schemas"]["DispatchBatchResult"][];
        };
        /** @description 각 발주서의 접수·판정·전송 결과를 구분한다. */
        DispatchBatchResult: components["schemas"]["DispatchNothingResult"] | components["schemas"]["DispatchPendingResult"] | components["schemas"]["DispatchFailedResult"] | components["schemas"]["DispatchReadyForFileResult"] | components["schemas"]["DispatchSentResult"] | components["schemas"]["DispatchAlreadySentResult"] | components["schemas"]["DispatchIncreasedResult"] | components["schemas"]["DispatchRecheckFailedResult"] | components["schemas"]["DispatchUnknownResult"];
        /** @description no_orders는 남은 주문 없음, removed는 다른 화면의 PO-05·38·39, moved는 PO-41·42다. 재확인 실패로 확인된 주문이 0건이면 recheck_failed다. */
        DispatchNothingResult: {
            batchId: string;
            /** @constant */
            outcome: "nothing_to_send";
            /** @enum {string} */
            reason: "no_orders" | "removed" | "moved";
            refreshedSummary: components["schemas"]["HomePendingDispatchSummary"];
            excludedOrderCount?: number;
            canceledOrderCount?: number;
            unconfirmedOrderCount?: number;
            otherExcludedOrderCount?: number;
            /** @constant */
            remainingOrderCount?: 0;
        } & unknown;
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
        /** @description 접수됐고 아직 비교나 전송을 마치지 않았다. */
        DispatchPendingResult: {
            batchId: string;
            /** @constant */
            outcome: "pending";
        };
        /** @description 이 시도의 전송 실패를 확인했다. */
        DispatchFailedResult: {
            batchId: string;
            /** @constant */
            outcome: "delivery_failed";
        };
        /** @description 앞당긴 파일 요청의 비교와 선행 처리가 끝나 파일 준비를 호출할 수 있다. 파일 수령이나 전달 완료가 아니다. */
        DispatchReadyForFileResult: {
            batchId: string;
            /** @constant */
            outcome: "ready_for_file";
            batchRevision: components["schemas"]["Revision"];
            excludedOrderCount: number;
            canceledOrderCount: number;
            unconfirmedOrderCount: number;
            otherExcludedOrderCount: number;
        };
        /** @description 취소된 주문을 제외한 실제 전송 결과와 해당 발주서를 뺀 새 요약이다. */
        DispatchSentResult: {
            batchId: string;
            /** @constant */
            outcome: "sent";
            excludedOrderCount: number;
            canceledOrderCount: number;
            unconfirmedOrderCount: number;
            otherExcludedOrderCount: number;
            refreshedSummary: components["schemas"]["HomePendingDispatchSummary"];
        };
        DispatchAlreadySentResult: {
            batchId: string;
            /** @constant */
            outcome: "already_sent";
            /** Format: date-time */
            sentAt: string;
            refreshedSummary: components["schemas"]["HomePendingDispatchSummary"];
        };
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
        /** @description 전송 결과를 알 수 없으며 실패나 미발송으로 단정하지 않는다. 화면의 이전 값과 시각을 유지한다. */
        DispatchUnknownResult: {
            batchId: string;
            /** @constant */
            outcome: "result_unknown";
        };
        ProductFulfillmentWriteResult: components["schemas"]["Product"] & unknown;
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
        OptionFulfillmentWriteResult: components["schemas"]["SalesOption"] & unknown;
        SalesOption: {
            /** @description 저장 응답에서 필수. 공급처 미변경이면 null이며 읽기 응답에서는 생략 가능. */
            supplierChangeResult?: components["schemas"]["DispatchSupplierChangeResult"] | null;
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            id: string;
            /** @description sale_options의 독립 쓰기 root 판. 상태 version·집계/MAX·강한 GET ETag와 다르다. */
            revision: components["schemas"]["Revision"];
            /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
            productId: string;
            name: string;
            sku: string | null;
            /** @description 1단계 구성 SKU는 같은 공급처 하나여야 한다. 공급처가 나뉘면 준비 미완료, 분할 발주하지 않는다(BR-008/0e01ff7). */
            components: {
                sku: string;
                quantity: number;
            }[];
            fulfillment: components["schemas"]["FulfillmentSettings"];
            supplyCost: components["schemas"]["SupplyCost"];
            revenue: components["schemas"]["Revenue"];
            todoCount: number;
        };
        /** @description 기존 응답 이름을 유지한 SupplyCostVersion 투영. 실제 기록/무기록·nullable·시간·판 의미는 SupplyCostVersion과 같다. */
        SupplyCost: {
            amount: components["schemas"]["Money"] | null;
            recordedAt: string | null;
            effectiveFrom: string | null;
        } & WithRequired<components["schemas"]["SupplyCostVersion"], "amount" | "recordedAt" | "effectiveFrom">;
        /**
         * @description 현재 공급가 판의 투영. 기존 SupplyCost와 같은 세 필드이며 별도 이력 ID/쓰기 판을 노출하지 않는다. 세 키는 required nullable. 전부 null은 실제 기록이 없는 상태로 판/기록 시각을 만들지 않는다. 실제 수치/비움 기록은 recordedAt가 UTC Z 시각이다. 최초 실제 수치 한 번만 effectiveFrom:null로 과거 소급, 이후 수치/비움은 effectiveFrom=recordedAt. 두 시각의 동등성과 증가 경계는 T277-36/소비자가 검사하며 JSON Schema만으로 보장하지 않는다. CAS는 상위 SalesOption.revision, DB cost_version_id와 다르다. 재생은 원 접수가 확정한 판이고 이후 현재판으로 대체하지 않는다. R39 value/cleared 저장·구 reader 전환 전 writer 비개방.
         * @example {
         *       "amount": null,
         *       "recordedAt": null,
         *       "effectiveFrom": null
         *     }
         * @example {
         *       "amount": {
         *         "currency": "KRW",
         *         "amount": 0
         *       },
         *       "recordedAt": "2026-12-14T01:00:00Z",
         *       "effectiveFrom": null
         *     }
         * @example {
         *       "amount": null,
         *       "recordedAt": "2026-12-14T03:00:00Z",
         *       "effectiveFrom": "2026-12-14T03:00:00Z"
         *     }
         * @example {
         *       "amount": {
         *         "currency": "KRW",
         *         "amount": 0
         *       },
         *       "recordedAt": "2026-12-14T04:00:00Z",
         *       "effectiveFrom": "2026-12-14T04:00:00Z"
         *     }
         */
        SupplyCostVersion: {
            amount: components["schemas"]["Money"] | null;
            recordedAt: string | null;
            effectiveFrom: string | null;
        } & ({
            amount: null;
            recordedAt: null;
            effectiveFrom: null;
        } | {
            amount: components["schemas"]["Money"];
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z 표기. 서버가 정한 시각.
             */
            recordedAt: string;
            effectiveFrom: string | null;
        } | {
            amount: null;
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z 표기. 서버가 정한 시각.
             */
            recordedAt: string;
            /**
             * Format: date-time
             * @description RFC 3339 UTC Z 표기. 서버가 정한 시각.
             */
            effectiveFrom: string;
        });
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
        /** @description 성공 행은 supplierChangeResult를 주고 공급처를 바꾸지 않으면 null이다. 전송 중인 행만 실패하며 나머지 행은 독립 처리한다. */
        DispatchPreparationRowReceipt: {
            receiptId: components["schemas"]["RowReceipt"]["receiptId"];
            acceptedAt: components["schemas"]["RowReceipt"]["acceptedAt"];
            results: (((components["schemas"]["RowResult"] & {
                /** @enum {unknown} */
                outcome?: "duplicate" | "rejected";
            }) | components["schemas"]["DispatchPreparedRowResult"]) & {
                errors?: [
                    unknown
                ];
            } & unknown)[];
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
        /** @description 변경하지 않으면 supplierChangeResult=null. 변경하면 실제 이동 수·실제 다음 발주·남긴 주문 수를 준다. */
        DispatchPreparedRowResult: {
            rowId: components["schemas"]["RowResult"]["rowId"];
            /** @constant */
            outcome: "accepted";
            revision: components["schemas"]["RowResult"]["revision"];
            code: components["schemas"]["RowResult"]["code"];
            errors: components["schemas"]["RowResult"]["errors"];
            supplierChangeResult: components["schemas"]["DispatchSupplierChangeResult"] | null;
        };
        /** @description 여러 줄 저장에서 전송 중인 옵션의 한 줄만 거부한다. 다른 줄은 독립적으로 저장한다. */
        DispatchInProgressRowResult: components["schemas"]["RowResult"] & {
            /** @constant */
            outcome?: "rejected";
            /** @constant */
            code?: "INVALID_TRANSITION";
            errors?: unknown[];
        };
        /** @description 연결 줄 하나의 지금 모습(T277-265). */
        MappingLine: {
            line: components["schemas"]["MappingLineKey"];
            /** @description 줄 전체의 판. 쓰기의 X-Expected-Revision에 넣는다. 저장 행이 들어오거나 빠지거나, 이름이나 상태나 연결이나 확인한 이름이 바뀌면 오르고 줄어들지 않는다. 한 번의 저장에 2 이상 오를 수 있으므로 다음 값을 짐작하지 않는다. 주문이 들어온 것만으로는 오르지 않지만 그 주문 때문에 새 저장 행이 생기면 오른다. 이 값은 getMappingLine과 previewMappingLineChange에만 있다. Listing.revision과 다르다. */
            revision: components["schemas"]["Revision"];
            /** @description 표시용 판매처 이름. */
            salesChannel: string;
            /** @description 줄에 든 저장 행의 상태 전부. 하나로 줄이지 않는다. */
            states: components["schemas"]["MapState"][];
            /** @description 줄에 든 살아 있는 저장 행 수. */
            memberCount: number;
            /** @description 줄 안의 상품명 원문 전부. 자르지 않는다. 정확값이 다르면 다른 이름이다. 화면은 전부 보이고 그 이름을 shownNames로 보낸다. */
            names: components["schemas"]["MappingLineName"][];
            /** @description 지금 연결의 확인한 이름 목록. null은 연결이 없거나(connections가 빔), 이름을 남기기 전에 만든 연결이거나, 판매처의 옵션 글이 바뀌어 새 줄이 된 연결이다. 뒤의 둘에서 연결이 맞아요를 누르면 같은 상품으로 이름 목록이 새로 생긴다. */
            confirmedNames: components["schemas"]["MappingLineConfirmedNames"] | null;
            /** @description 줄의 지금 연결. 빈 배열은 연결이 없는 것이고 보통은 하나다. 옵션 이름이 바뀌어 서로 다른 연결이던 판매가 한 줄에 모이면 둘 이상일 수 있다. 그때는 다른 상품에 연결로 하나로 맞춘다. */
            connections: components["schemas"]["MappingLineConnection"][];
            /** @description 바로 앞 연결. 지금 연결이 없는 줄에만 있다(R475). */
            previousConnection?: components["schemas"]["MappingLinePreviousConnection"];
            /** @description 다시 확인할 까닭과 바뀐 것. 홈의 HomeTaskDetail.connectionCheck와 같은 값이고 같은 규칙이다. 재확인필요가 있을 때만 주고, null은 까닭을 모르거나 지금 값을 읽지 못한 것이다. */
            connectionCheck?: components["schemas"]["HomeTaskConnectionCheck"] | null;
            /** @description 연결을 확인하거나 연결하면 다음 발주에 들어갈 기다리는 주문 수. 홈의 HomeTaskDetail.waitingOrderCount와 같은 집합이다. 취소가 열린 주문, 반품·교환이 들어온 원 주문, 이미 보냈는지 묻는 주문, 판매자가 내 상품을 직접 고른 주문(R478)은 뺀다. 연결한 수량을 확인하지 못해 매칭 필요가 된 주문은 센다. 취소가 열린 주문은 세지 않지만 새 연결을 따른다(R476). ListingConnectionRow.waitingOrderCount와는 세는 범위가 다르다. */
            joiningOrderCount: number;
            /** @description 이 줄에서 할 수 있는 일. confirm은 연결이 맞아요, connect는 상품에 연결(다른 상품에 연결 포함), unlink는 해제다. 화면은 없는 버튼을 그리지 않는다. 보내는 중인지는 여기에 담지 않고 누를 때 409로 알린다. */
            actions: ("confirm" | "connect" | "unlink")[];
        } & (unknown & unknown & unknown & unknown & unknown & unknown & unknown);
        /** @description 연결 줄 하나를 가리키는 값(T277-265). 두 값이 같으면 같은 줄이다. 새 ID를 만들지 않는다. 권한이 아니므로 서버는 부를 때마다 현재 판매자의 판매처인지 본다. */
        MappingLineKey: {
            /** @description 현재 판매자의 판매처. HomeTask.target.salesSourceId, ListingConnectionRow.salesSourceId와 같은 값이다. */
            salesSourceId: string;
            identity: components["schemas"]["ListingConnectionIdentity"];
        };
        /** @description seller/salesSourceId 안에서 비교하는 두 식별 영역. external_product_id는 외부ID IS NOT NULL, product_name은 외부ID IS NULL일 때만 사용한다. ID 또는 상품명과 옵션 원문을 정확 비교하며 trim/NFC/대소문자 변환/유사도 비교를 하지 않는다. 빈 옵션은 유효한 정확값이고 빈 문자열을 NULL로 바꾸지 않는다. 외부ID 영역의 productNameRaw=null은 상품명이 없다는 뜻이 아니라 그룹 키에 상품명을 쓰지 않는다는 뜻이다. */
        ListingConnectionIdentity: {
            /** @enum {string} */
            kind: "external_product_id" | "product_name";
            externalProductId: string | null;
            productNameRaw: string | null;
            optionText: string;
        } & unknown;
        /** @description 줄 안에 있는 상품명 원문 하나. */
        MappingLineName: {
            /** @description 판매처 상품명 원문. 원문이 비었으면 빈 문자열이다. */
            name: string;
            /** @description 지금 연결에서 판매자가 확인한 이름인지. null은 모르는 것이다. 이름을 남기기 전에 만든 연결과, 판매처의 옵션 글이 바뀌어 새 줄이 된 연결이 그렇다. 모르는 것을 확인한 것으로 보이지 않는다. */
            confirmed: boolean | null;
        };
        /** @description 확인한 이름 목록과 그 판(SCN-MAP-09). */
        MappingLineConfirmedNames: {
            /** @description 확인한 이름 목록의 판. 같은 연결에서 이름을 더할 때마다 오른다. 다른 상품에 연결하거나 다시 연결하거나 배수를 고쳐 확인하면 새로 시작하므로 앞의 값보다 작을 수 있다. 다른 연결의 판과 크기를 견주지 않는다. 쓰기의 X-Expected-Revision에는 이것이 아니라 MappingLine.revision을 넣는다. */
            revision: components["schemas"]["Revision"];
            /** @description 지금 연결에서 확인한 이름 전부. 지금은 팔지 않아 names에 없는 이름도 있다. 이 이름으로 처음 들어온 판매는 자동으로 연결된다. */
            items: {
                name: string;
                /**
                 * Format: date-time
                 * @description 지금 연결에서 그 이름을 처음 확인한 때. 배수를 고치지 않고 다시 확인하면 바뀌지 않는다. 배수를 고쳐 확인하면 목록이 새로 시작하므로 그때가 된다.
                 */
                confirmedAt: string;
            }[];
        };
        /** @description 줄이 연결된 내 상품의 판매 옵션 하나. */
        MappingLineConnection: {
            saleOptionId: string;
            /** @description 내 상품 이름. null은 모르는 것이고 화면은 그 줄을 숨긴다. */
            productName: string | null;
            /** @description 판매 옵션 이름. 옵션이 없으면 빈 문자열이고 null은 모르는 것이다. */
            optionName: string | null;
            /** @description 판매처 상품 1개가 내 판매 옵션 몇 개인지. 내 판매 옵션 수량 = 판매처 주문 수량 × 이 배수다(R466). 화면은 2 이상이면 연결된 상품과 함께 보인다. */
            quantityMultiplier: number;
            /** @description 내 상품이나 판매 옵션이 삭제됐는지. true면 "연결이 맞아요"를 할 수 없다. */
            removed: boolean;
        };
        /** @description 지금 연결이 없는 줄의 바로 앞 연결(R475). 화면은 known이고 joiningOrderCount가 0이 아니고 고른 배수가 connection.quantityMultiplier와 다르면 연결하기 전에 "연결을 기다리던 주문 {n}건도 {k}개씩 보내요. 전에는 {전 배수}개씩이었어요"를 보인다. n은 joiningOrderCount, k는 고른 배수다. unknown이면 "전에는" 문장을 쓰지 않는다. 모르는 배수를 1로 채우지 않는다. */
        MappingLinePreviousConnection: {
            /**
             * @description none은 전에 연결된 적이 없음, unknown은 있었지만 하나로 말할 수 없음, known은 앎이다. 저장 행마다 바로 앞 연결의 판매 옵션이나 배수가 다르거나, 앞 연결이 있는 저장 행과 없는 저장 행이 섞였거나, 기록을 읽지 못하면 unknown이다.
             * @enum {string}
             */
            state: "none" | "unknown" | "known";
            /** @description 바로 앞 연결. 해제하기 직전의 판매 옵션과 배수다. 그 뒤 상품이 삭제됐으면 removed=true다. */
            connection?: components["schemas"]["MappingLineConnection"];
        };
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
        /** @description "연결이 맞아요"를 누른 줄과 그때 보인 연결과 이름. 배수를 고쳤으면 새 배수. */
        MappingLineConfirm: {
            line: components["schemas"]["MappingLineKey"];
            /** @description 화면에 보인 지금 연결. MappingLine.connections의 하나뿐인 값이다. 줄의 지금 연결과 다르면 409 LINE_CONNECTION_CHANGED다. */
            shownConnection: {
                saleOptionId: string;
                quantityMultiplier: number;
            };
            shownNames: components["schemas"]["MappingLineShownNames"];
            /** @description 고친 배수. 보내지 않거나 지금 배수와 같으면 고친 것이 아니다. shownConnection에는 고치기 전의 배수를 넣는다. 기다리던 주문과 새 주문부터 쓰고, 이미 지금 연결을 따르던 주문은 전 배수 그대로다(R466). */
            quantityMultiplier?: number;
        };
        /** @description 화면에 보인 상품명 원문 전부. MappingLine.names의 name을 그대로 넣는다. 순서는 보지 않는다. 줄의 지금 이름 가운데 여기에 없는 것이 하나라도 있으면 409 LINE_NAMES_CHANGED다. 여기에는 있고 지금은 사라진 이름은 막지 않으며 확인한 이름으로 저장한다(R476). */
        MappingLineShownNames: string[];
        /** @description 연결이 맞다고 확인한 결과. */
        MappingLineConfirmResult: {
            /** @description 확인한 뒤의 줄. connections의 하나뿐인 값에 지금 쓰는 배수가 있다. */
            line: components["schemas"]["MappingLine"];
            /** @description 이번 확인으로 다음 발주에 들어간 주문 수. 0이면 화면은 앞 문장만 보인다. 발주보류로 간 주문은 세지 않는다. */
            nextDispatchOrderCount: number;
        };
        /** @description 다시 확인받아도 받을 수 없는 사유(T277-265). STATE_NOT_ELIGIBLE은 지금 상태에서 할 수 없는 일(이을 판매가 없는데 똑같은 연결을 고르는 것 포함), MAPPED_PRODUCT_REMOVED는 연결된 내 상품이 삭제됨, MULTIPLE_CONNECTIONS는 지금 연결이 둘 이상이다. 뒤의 둘은 confirmMappingLine에만 있다. TARGET_PRODUCT_REMOVED는 연결하려고 고른 옵션이나 그 상품이 삭제되거나 보관된 것이고 previewMappingLineChange와 connectMappingLine에만 있다. 연결된 상품이 아니라 고른 상품이므로 화면은 다른 상품을 고르게 한다(R476). MULTIPLIER_ONLY_CHANGE는 다시 확인할 것이 없는 줄에서 같은 옵션의 배수만 바꾸려 한 것이고 previewMappingLineChange와 connectMappingLine에만 있다(R466). 화면은 줄을 다시 읽는다. */
        MappingLineConflict: components["schemas"]["Problem"] & {
            /** @constant */
            status?: 409;
            /** @enum {unknown} */
            code?: "IDEMPOTENCY_KEY_REUSED" | "INVALID_TRANSITION";
        } & unknown;
        /** @description 화면에 보인 이름, 연결, 주문이 그사이 바뀌어 아무것도 저장하지 않았다(T277-265, R463). errors[0].code로 가르고 current로 지금 값을 보인다. 화면은 창을 닫지 않고 새 값과 글을 보인 뒤 다시 확인받는다. 자동으로 다시 보내지 않는다. LINE_CONNECTION_CHANGED인데 그 일을 더 할 수 없으면 화면은 이 글 대신 STATE_NOT_ELIGIBLE의 글을 보인다(R476). 연결과 해제는 current.preview가 null인 것으로, 연결이 맞아요는 preview가 늘 null이므로 current.line.actions에 confirm이 없는 것으로 가른다. 코드와 message는 그대로다. */
        MappingLineChanged: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 409;
            /** @constant */
            code: "INVALID_TRANSITION";
            detail?: string;
            traceId: string;
            /** @constant */
            retryable: false;
            errors: ({
                /** @constant */
                path: "/shownNames";
                /** @constant */
                code: "LINE_NAMES_CHANGED";
                /** @constant */
                message: "그사이 새 상품 이름이 들어왔어요. 이름을 확인하고 다시 눌러 주세요";
            } | {
                /** @enum {unknown} */
                path: "/shownConnection" | "/impactToken";
                /** @constant */
                code: "LINE_CONNECTION_CHANGED";
                /** @constant */
                message: "그사이 상품 연결이 바뀌었어요. 확인하고 다시 눌러 주세요";
            } | {
                /** @constant */
                path: "/impactToken";
                /** @constant */
                code: "LINE_ORDERS_CHANGED";
                /** @constant */
                message: "그사이 주문이 바뀌었어요. 확인하고 다시 눌러 주세요";
            })[];
            current: {
                line: components["schemas"]["MappingLine"];
                /** @description 같은 변경을 지금 다시 미리 본 값. confirmMappingLine이거나 그 변경을 지금 미리 볼 수 없으면 null이다. LINE_ORDERS_CHANGED에는 늘 있다. */
                preview: components["schemas"]["MappingLineChangePreview"] | null;
            };
        };
        /** @description 확인 창에 보일 값과 확인값. */
        MappingLineChangePreview: {
            /** @enum {string} */
            action: "connect" | "unlink";
            /** @description 미리보기를 만든 때의 줄의 판. 쓰기의 X-Expected-Revision에 넣는다. */
            revision: components["schemas"]["Revision"];
            /** Format: date-time */
            asOf: string;
            /** @description 한 번 더 확인받아야 하는지. 지금 연결을 바꾸거나 해제하면 true다. 대상 주문이 0건이어도 같다. false는 첫 연결(from이 빔)이거나, 바뀌는 것이 없는 연결(from이 to와 같은 하나)이다(R476). */
            confirmationRequired: boolean;
            /** @description 확인받은 뒤 쓰기에 넣는 값. confirmationRequired=false면 null이다. */
            impactToken: components["schemas"]["MappingLineImpactToken"] | null;
            /** @description 지금 연결. */
            from: components["schemas"]["MappingLineConnection"][];
            /** @description 새 연결. 해제면 null이다. */
            to: components["schemas"]["MappingLineConnection"] | null;
            /** @description 이 줄의 저장 행에서 팔렸고 판매 옵션이 남아 있는, 아직 발주 안 된 상품주문 수(R467·R507). 판매자가 내 상품을 직접 고른 주문(직접 입력, 대화 붙여넣기, 엑셀에서 바로 고른 줄)은 연결을 따르지 않으므로 옮기지도 돌리지도 세지도 않는다(R478). 배수는 견주지 않으므로 전 배수로 남은 주문도 센다. 옛 주문서 링크로 뒤늦게 등록된 주문과 옛 상품에서 대체 공급처를 정해 발주대기가 된 주문도 센다. 다른 상품에 연결할 때 새 옵션과 이미 같은 주문은 옮기지 않고 전 배수 그대로이며 세지 않는다. 같은 판매 옵션을 쓰는 다른 줄의 주문은 세지 않고, 옵션 글이 바뀌어 다른 줄로 옮겨 간 판매의 주문은 옮겨 간 줄에서 센다. 해제면 매칭 필요로 돌아갈 수, 연결이면 새 연결로 옮길 수다. 발주대기와 발주보류를 센다. 이미 매칭 필요인 주문은 joiningOrderCount로 따로 주고, 보냈거나 파일을 받은 발주서의 주문, 공급처가 받았는지 모르는 주문, 교환 재발송, 출고할 목록이 된(TRN-PO-30) 자체 출고 주문도 세지 않는다. 받은 파일을 아직 안 전했다고 답했고 새 파일을 받기 전이면 센다. */
            affectedOrderCount: number;
            /** @description 연결하면 새로 다음 발주에 들어갈 기다리는 주문 수. MappingLine.joiningOrderCount와 같은 집합이고 affectedOrderCount와 겹치지 않는다. 취소가 열린 주문은 세지 않지만 새 연결을 따른다(R476). 화면은 0이 아니면 따로 보인다. 해제면 0이다. */
            joiningOrderCount: number;
            /** @description affectedOrderCount 가운데 판매자가 그 주문만 다른 공급처로 정해 둔 주문 수. 대체 공급처를 정했고(TRN-ORD-18), 그 뒤에 해제나 옮김(TRN-ORD-35·36·46·47)이 없고, 지금 이행의 공급처가 그 주문에 저장된 판매 옵션의 발주 설정이 가리키는 공급처와 다른 것이다. 바꾸면 새 상품의 공급처로 가고, 해제하면 다시 연결할 때 연결한 상품의 공급처로 간다. affectedOrderCount보다 클 수 없다. */
            reroutedOrderCount: number;
        } & (unknown & unknown & unknown);
        /** @description 미리보기의 확인값. 화면은 뜻을 읽지 않고 그대로 돌려보낸다. 연결 부분과 주문 부분을 따로 견줄 수 있다. 주문 부분은 affectedOrderCount, joiningOrderCount, reroutedOrderCount 각각에 해당하는 주문 집합을 묶는다. 읽을 수 없는 값은 연결이 바뀐 것으로 본다. 주문 ID나 개인정보를 읽어 낼 수 없다. */
        MappingLineImpactToken: string;
        /** @description 미리 볼 변경. 연결이면 target이 있고 해제면 없다. */
        MappingLineChange: {
            line: components["schemas"]["MappingLineKey"];
            /** @enum {string} */
            action: "connect" | "unlink";
            target?: components["schemas"]["MappingLineTarget"];
        };
        /** @description 연결할 내 상품의 판매 옵션과 배수. sku, supplierId, scheduleTimes는 그 옵션에 비어 있던 값을 처음 정할 때만 보낸다. 이미 있는 값과 같으면 받고 다르면 아무것도 저장하지 않고 409 OPTION_SETUP_ALREADY_SET이다. 있던 공급처를 여기서 바꾸면 확인받지 않은 다른 줄의 주문까지 옮겨지기 때문이다. applyFuture는 받지 않는다. 연결은 늘 앞으로도 적용된다(BR-007). */
        MappingLineTarget: {
            saleOptionId: string;
            /** @description 판매처 상품 1개가 내 판매 옵션 몇 개인지. 내 판매 옵션 수량 = 판매처 주문 수량 × 이 배수다(R466). 화면의 처음 값은 1이다. */
            quantityMultiplier: number;
            /** @description 이 옵션에 비어 있던 SKU를 처음 정할 때만 보낸다. */
            sku?: string;
            /** @description 이 옵션에 비어 있던 공급처를 처음 정할 때만 보낸다. */
            supplierId?: string;
            /** @description 이 옵션에 비어 있던 발주 시각을 처음 정할 때만 보낸다. 빈 배열은 공급처와 같게이고, 시각을 넣어야 따로 정한 것이 된다. 요일이 없는 시각이라 매일(월요일부터 일요일까지)로 읽는다. 따로 정한 시각이 저장돼 있거나 공급처에 켜진 시각이 있으면 빈 칸이 아니다(R282). 따로 정한 시각은 공급처의 시각이 모두 꺼져 지금 나가지 않아도 있는 값이다. 시각을 보내면 지금 따로 정한 켜진 시각이 모두 같고 저마다 일곱 요일이 켜져 있을 때만 같은 값이고, 빈 배열은 지금 공급처와 같게일 때만 같은 값이다. 순서는 보지 않는다. */
            scheduleTimes?: string[];
        };
        /** @description 연결할 옵션에 이미 있는 SKU, 공급처, 발주 시각과 다른 값을 보내 아무것도 저장하지 않았다(T277-265). 다른 칸을 모두 errors의 path로 준다. 그 옵션의 지금 값 셋은 currentSetup으로 준다. 화면은 이미 정한 값을 칸이 아니라 값으로 보이므로 이 거절은 그사이 다른 곳에서 값이 정해진 때만 생긴다. 새 값과 글을 보이고 다시 확인받는다. 칸이 둘 이상이어도 글은 하나다(R472). LINE_* 거절의 current와 다른 값이다. */
        MappingLineSetupConflict: {
            /** Format: uri */
            type: string;
            title: string;
            /** @constant */
            status: 409;
            /** @constant */
            code: "INVALID_TRANSITION";
            detail?: string;
            traceId: string;
            /** @constant */
            retryable: false;
            errors: {
                /** @enum {unknown} */
                path: "/target/sku" | "/target/supplierId" | "/target/scheduleTimes";
                /** @constant */
                code: "OPTION_SETUP_ALREADY_SET";
                /** @constant */
                message: "그사이 이 상품에 정한 값이 생겨 저장하지 않았어요. 확인하고 다시 눌러 주세요";
            }[];
            currentSetup: components["schemas"]["MappingLineOptionSetup"];
        } & (unknown & unknown & unknown);
        /** @description 연결할 판매 옵션의 지금 상품 코드, 공급처, 발주 시각(R472). 비어 있는 것도 비었다고 알 수 있게 셋을 모두 준다. */
        MappingLineOptionSetup: {
            /** @description 보낸 target.saleOptionId와 같다. */
            saleOptionId: string;
            /** @description 지금 상품 코드. 빈 배열은 비어 있는 것이고, 여러 상품을 묶은 옵션이면 둘 이상이다. */
            skus: string[];
            /** @description 지금 공급처. 상품에서 물려받은 것도 준다. null은 비어 있는 것이다. */
            supplier: {
                id: string;
                name: string;
            } | null;
            /** @description 지금 발주 시각. */
            schedule: {
                /**
                 * @description same_as_supplier는 공급처와 같게, own은 따로 정한 것이다. 상품에 따로 정한 시각을 물려받은 옵션도 own이다.
                 * @enum {string}
                 */
                mode: "same_as_supplier" | "own";
                /** @description 켜진 발주 시각. same_as_supplier면 공급처의 시각이고, own이면 따로 정해 저장한 시각이다. own은 공급처의 시각이 모두 꺼져 지금 나가지 않아도 준다. 비어 있는 것은 same_as_supplier이고 빈 배열일 때뿐이다. own이고 빈 배열이면 따로 정했지만 모두 꺼 둔 것이다. */
                slots: components["schemas"]["DispatchTimeSlot"][];
            };
        };
        /** @description 줄 전체의 연결. */
        MappingLineConnect: {
            line: components["schemas"]["MappingLineKey"];
            shownNames: components["schemas"]["MappingLineShownNames"];
            target: components["schemas"]["MappingLineTarget"];
            /** @description 바꾸는 연결이면 확인받은 미리보기의 값이다. 첫 연결이거나 바뀌는 것이 없는 연결(confirmationRequired=false)이면 null이다. 생략하지 않는다. */
            impactToken: components["schemas"]["MappingLineImpactToken"] | null;
        };
        /** @description 연결한 결과. */
        MappingLineConnectResult: {
            line: components["schemas"]["MappingLine"];
            /**
             * @description first는 첫 연결, changed는 있던 연결을 바꾼 것, extended는 있던 연결을 그대로 두고 아직 연결되지 않은 판매까지 이은 것이다(R476). extended의 글은 첫 연결과 같다.
             * @enum {string}
             */
            change: "first" | "changed" | "extended";
            /** @description 새 연결로 옮긴 주문 수. 확인받은 affectedOrderCount와 같은 주문을 센다. 옛 연결로 남아 있던 대상 주문과 발주보류인 대상 주문도 포함한다. */
            movedOrderCount: number;
            /** @description 매칭 필요로 멈춰 있다가 이번 연결로 다음 발주에 들어간 주문 수. movedOrderCount와 겹치지 않는다. 바꾼 뒤의 글은 둘을 더한 수를, 첫 연결과 extended의 글은 이 수를 보인다. */
            joinedOrderCount: number;
        };
        /** @description 줄 전체의 해제. 확인값이 늘 있다. */
        MappingLineUnlink: {
            line: components["schemas"]["MappingLineKey"];
            impactToken: components["schemas"]["MappingLineImpactToken"];
        };
        /** @description 해제한 결과. */
        MappingLineUnlinkResult: {
            line: components["schemas"]["MappingLine"];
            /** @description 매칭 필요로 돌아간 주문 수. 확인받은 affectedOrderCount와 같다. */
            returnedOrderCount: number;
        };
        /** @description 판매자 범위의 불투명 ID. 주문 ID나 표시 줄 ID를 옵션 또는 공급처 ID로 쓰지 않는다. */
        ProductOrderSettingsId: string;
        ProductOrderSettingsRead: {
            productName: string;
            productId: components["schemas"]["ProductOrderSettingsId"];
            revision: components["schemas"]["Revision"];
            optionCount: number;
            /** Format: date-time */
            asOf: string;
            /** @constant */
            timezone: "Asia/Seoul";
            groups: components["schemas"]["ProductOrderSettingsGroup"][];
        };
        /** @description 상품 기본 묶음은 항상 첫 줄에 둔다. 기본 공급처가 있더라도 현재 그 공급처가 보내는 옵션이 없으면 기본 묶음은 빈 options로 준다. */
        ProductOrderSettingsGroup: {
            supplier: components["schemas"]["ProductOrderSettingsSupplier"] | null;
            /** @description 이 묶음의 공급처를 새 옵션이 따른다. 상품 기본 공급처가 비었으면 공급처 없음 묶음이 true다. */
            productDefault: boolean;
            /** @description 묶음 옵션의 실효 시각 가운데 가장 이른 값 */
            nextDispatch: components["schemas"]["ProductOrderSettingsNextDispatch"];
            /** @description 공급처 자체의 시각. 상품의 별도 시각을 반영하기 전 값이다. */
            supplierNextDispatch: components["schemas"]["ProductOrderSettingsNextDispatch"];
            /** @description 이 공급처 또는 발주 시각을 정할 때까지 기다리는 상품주문 수. */
            waitingOrderCount: number;
            options: components["schemas"]["ProductOrderSettingsOption"][];
        };
        ProductOrderSettingsSupplier: {
            id: components["schemas"]["ProductOrderSettingsId"];
            name: string;
            /**
             * @description 자체 출고의 일정 화면은 내 발주 시각과 쉬는 날이다.
             * @enum {string}
             */
            kind: "supplier" | "self" | "3pl";
        };
        /** @description 설정한 적 없음·모두 꺼짐·1년 안에 없음·공급처 없음을 구분한다. 계산 실패는 503이다. */
        ProductOrderSettingsNextDispatch: {
            /** @enum {string} */
            state: "scheduled" | "not_configured" | "all_disabled" | "none_within_year" | "no_supplier";
            /** Format: date-time */
            at: string | null;
        };
        ProductOrderSettingsOption: {
            option: components["schemas"]["ProductOrderSettingsOptionRef"];
            revision: components["schemas"]["Revision"];
            schedule: components["schemas"]["ProductOrderSettingsSchedule"];
            /**
             * @description 상품의 일정 설정을 따르는지, 옵션에서 명시했는지 가른다.
             * @enum {string}
             */
            scheduleSource: "product" | "option";
            nextDispatch: components["schemas"]["ProductOrderSettingsNextDispatch"];
            /** @description 공급처 없음 묶음에서는 null이다. */
            details: components["schemas"]["ProductOrderSettingsOptionDetails"] | null;
            /** @description 이 옵션을 골라 공급처를 바꾸면 옮길 상품주문 수. 공급처 없는 옵션이면 공급처를 정할 때 풀릴 주문 수다. 미리보기의 orderImpact.orderCount와 같은 범위이며 파일 수령으로 남는 주문은 제외한다. */
            unsentOrderCount: number;
            /** @description 현재 공급처의 품절 여부. T277-126·155 전에는 생략하며 필드가 없으면 화면에 품절을 표시하지 않는다. */
            currentSupplierSoldOut?: boolean;
        };
        ProductOrderSettingsOptionRef: {
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            name: string;
        };
        /** @description mode가 공급처와 같게와 따로 정함을 가른다. 따로 정한 일정에서 줄이 없거나 모두 꺼져 있어도 그 설정을 보존한다. */
        ProductOrderSettingsSchedule: {
            /** @enum {string} */
            mode: "supplier_default" | "custom";
            slots: components["schemas"]["DispatchTimeSlot"][];
        };
        /** @description 현재 또는 고를 공급처에 대한 옵션 품목명과 공급가. 이어진 거래처 상품이 있으면 itemName은 null, itemNameRequired는 false다. */
        ProductOrderSettingsOptionDetails: {
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            revision: components["schemas"]["Revision"];
            /** @description 이 공급처의 발주 파일에 필요한 판매자 입력 품목명이다. */
            itemNameRequired: boolean;
            itemName: string | null;
            supplyCost: components["schemas"]["ProductOrderSettingsCost"];
            /** @description 판매자가 볼 수 있는 이어진 거래처 상품 이름. 활성 연결이 없거나 거래 기능 개방 전에는 생략한다. 배수는 supplyCost에 있다. */
            tradeProduct?: {
                name: string;
            };
        };
        /** @description 합의한 경우에만 거래처 상품 단가에 배수를 곱한다. 판매자가 적은 금액에는 배수를 곱하지 않는다. 다른 공급처의 금액으로 대신하지 않는다. */
        ProductOrderSettingsCost: {
            supplierId: components["schemas"]["ProductOrderSettingsId"];
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            revision: components["schemas"]["ProductOrderSettingsCostRevision"];
            /** @enum {string} */
            source: "entered" | "agreed" | "unknown";
            /** @description 내 판매 옵션 한 개의 공급가 */
            optionAmountKrw: components["schemas"]["ProductOrderSettingsAmount"] | null;
            /** @description 합의한 거래처 상품 한 개의 공급가 */
            partnerUnitAmountKrw?: components["schemas"]["ProductOrderSettingsAmount"];
            /** @description 내 판매 옵션 한 개에 해당하는 거래처 상품 수량. 연결로 확인된 배수는 합의한 공급가가 없어도 제공한다. */
            partnerQuantityMultiplier?: number;
        } & (unknown & unknown & unknown);
        /** @description 공급처와 옵션의 짝에 판매자가 기록한 공급가의 판. 기록한 판이 없으면 합의가가 있어도 null이다. 비운 기존 판과 최초 미기록을 구별한다. */
        ProductOrderSettingsCostRevision: number | null;
        /** @description 원 단위 정수. 0원도 수치이며 빈 금액은 null이다. */
        ProductOrderSettingsAmount: number;
        /** @description 옵션 ID마다 한 번만 받는다. 1000개를 넘으면 400 형식 오류다. 같은 상품의 현재 같은 공급처 묶음에서만 고를 수 있다. 서로 다른 판으로 같은 ID를 반복해도 422다. */
        ProductOrderSettingsSelection: {
            /** @description null은 공급처 최초 지정에 사용하는 공급처 없음 묶음이다. */
            sourceSupplierId: components["schemas"]["ProductOrderSettingsId"] | null;
            options: components["schemas"]["ProductOrderSettingsSelectedOption"][];
        };
        ProductOrderSettingsSelectedOption: {
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            expectedRevision: components["schemas"]["Revision"];
        };
        /** @description 지금 공급처가 있으면 첫 줄이다. 나머지는 실제 다음 시각·표시 이름·ID 순이며 시각이 없으면 맨 뒤다. 설정할 공급처가 없으면 빈 목록이다. 후보 수의 상한은 두지 않는다. 나눠 받기를 추가하면 요청이 명시적으로 원할 때만 나눈다. */
        ProductOrderSettingsCandidates: {
            productId: components["schemas"]["ProductOrderSettingsId"];
            revision: components["schemas"]["Revision"];
            /** Format: date-time */
            asOf: string;
            items: components["schemas"]["ProductOrderSettingsCandidate"][];
        };
        /** @description 대상 공급처에 대해 고른 옵션마다 optionDetails 한 줄을 준다. 한 옵션이라도 차단되면 그 후보 전체를 고를 수 없다. */
        ProductOrderSettingsCandidate: {
            supplier: components["schemas"]["ProductOrderSettingsSupplier"];
            /** @enum {string} */
            status: "current" | "selectable" | "blocked";
            /** @description 이 후보를 쓸 때 이미 쓴 차수를 건너뛴 고른 옵션의 실제 다음 시각 중 가장 이른 값 */
            nextDispatch: components["schemas"]["ProductOrderSettingsNextDispatch"];
            supplierNextDispatch: components["schemas"]["ProductOrderSettingsNextDispatch"];
            /** @description 기존 발송 기한을 실제 다음 발주가 넘기는 대상 상품주문 수. 1 이상이면 늦음 표시다. */
            lateOrderCount: number;
            blockers?: components["schemas"]["ProductOrderSettingsBlocker"][];
            optionDetails: components["schemas"]["ProductOrderSettingsOptionDetails"][];
        };
        /** @description 재확인이 필요하면 열린 할 일과 관계없이 connectionId와 linkId로 해당 상품 연결 확인 화면을 연다(R520). 읽지 못했으면 503이다. */
        ProductOrderSettingsBlocker: {
            option: components["schemas"]["ProductOrderSettingsOptionRef"];
            /** @enum {string} */
            reason: "connection_required" | "sold_out" | "reconfirmation_required";
            connectionId?: components["schemas"]["ProductOrderSettingsId"];
            linkId?: components["schemas"]["ProductOrderSettingsId"];
            /**
             * Format: date-time
             * @description 답을 기다리는 연결 요청의 시각. null이면 요청 대기가 없다.
             */
            requestedAt?: string | null;
        } & (unknown & unknown);
        /** @description initialSchedule은 기존 공급처 없는 옵션을 처음 정할 때만 보낼 수 있다. 생략하면 저장된 시각 설정을 그대로 사용한다. 대상이 지금 실효 공급처와 같으면 422 TARGET_SUPPLIER_UNCHANGED다. */
        ProductOrderSettingsSupplierChange: {
            selection: components["schemas"]["ProductOrderSettingsSelection"];
            targetSupplierId: components["schemas"]["ProductOrderSettingsId"];
            initialSchedule?: components["schemas"]["ProductOrderSettingsSchedule"];
        };
        ProductOrderSettingsSupplierPreview: {
            /** Format: date-time */
            asOf: string;
            revision: components["schemas"]["Revision"];
            /** @description 최초 지정에서 시각을 함께 보낼 때 이번 저장으로 새로 생기거나 길어지는 3일 이상의 기간 중 앞으로 1년 안에 가장 먼저 시작하는 하나. 시작일이 같을 때만 끝이 null인 쪽, 그다음 끝이 늦은 쪽을 택한다(R520). 해당 기간이 없으면 null이다. 그 밖에는 null이다. */
            noOrderPeriod: components["schemas"]["DispatchNoOrderPeriod"] | null;
            comparison: components["schemas"]["ProductOrderSettingsComparison"];
            effect: components["schemas"]["ProductOrderSettingsSupplierEffect"];
            /** @description 미리보기 시점의 대상 공급처별 품목명과 공급가 판이다. */
            optionDetails: components["schemas"]["ProductOrderSettingsOptionDetails"][];
        };
        /** @description 지정한 상품·판매자·선택·종류·예상 판과 미리보기에서 보여 준 합의가·거래처 상품 배수 등 비교 사실에 묶인 값. 합의가나 배수가 바뀌면 412다. 권한이 아니며 URI나 로그에 남기지 않는다. */
        ProductOrderSettingsComparison: string;
        /** @description assign의 orderImpact는 공급처가 없어 기다리던 주문이 새 공급처에 이어지는 결과, change는 아직 보내지 않은 주문을 옮기는 결과다. */
        ProductOrderSettingsSupplierEffect: {
            /** @enum {string} */
            kind: "assign" | "change";
            targetSupplier: components["schemas"]["ProductOrderSettingsSupplier"];
            /** @description 저장 후 새로 생긴 옵션도 새 상품 기본 공급처를 따른다. */
            productSupplierChanges: boolean;
            /** @description 상품의 보관되지 않은 옵션이 하나면 true다. */
            singleOptionProduct: boolean;
            retainedOptions: components["schemas"]["ProductOrderSettingsRetainedOption"][];
            optionDispatches: components["schemas"]["ProductOrderSettingsOptionDispatch"][];
            orderImpact: components["schemas"]["ProductOrderSettingsOrderImpact"];
            /** @description 파일 수령으로 남는 주문 수. retainedOrderCount에 포함된다. */
            retainedFileOrderCount: number;
            /** @description 고른 옵션에서 주문 이동 규칙에 따라 남기는 상품주문 전체의 수. 파일 수령으로 남는 주문도 한 번 센다. */
            retainedOrderCount: number;
            /** @description 최초 지정에서 시각을 함께 저장해 상품 기본 일정이 바뀌면 true다. */
            productScheduleChanges: boolean;
            /** @description 최초 지정과 함께 상품 기본 시각을 바꾸는 경우 이전 설정을 명시해 보존할 다른 공급처 묶음의 옵션이다. 해당 옵션이 없으면 빈 목록이다. */
            preservedSalesOptionIds: components["schemas"]["ProductOrderSettingsId"][];
        };
        ProductOrderSettingsRetainedOption: {
            option: components["schemas"]["ProductOrderSettingsOptionRef"];
            supplier: components["schemas"]["ProductOrderSettingsSupplier"] | null;
        };
        /** @description 설정으로 계산한 발주 시각과 설정 원문을 모두 제공한다. 설정 원문이 유지되어도 실제로 나갈 때는 공급처 일정에 맞춰 달라질 수 있다. */
        ProductOrderSettingsOptionDispatch: {
            option: components["schemas"]["ProductOrderSettingsOptionRef"];
            before: components["schemas"]["ProductOrderSettingsNextDispatch"];
            after: components["schemas"]["ProductOrderSettingsNextDispatch"];
            beforeSchedule: components["schemas"]["ProductOrderSettingsSchedule"];
            afterSchedule: components["schemas"]["ProductOrderSettingsSchedule"];
        };
        /** @description 실제 배정 기준으로 이미 쓴 시각은 건너뛴다. 시각마다 옵션별 주문 수를 표시한다. 배정된 총합과 기다리는 수의 합이 orderCount다. */
        ProductOrderSettingsOrderImpact: {
            orderCount: number;
            /**
             * Format: date-time
             * @description 옮기거나 풀리는 주문이 배정되는 가장 이른 시각. byTime이 비면 null이다.
             */
            nextDispatchAt: string | null;
            byTime: components["schemas"]["ProductOrderSettingsOrdersAt"][];
            /** @description 발주 시각이 없어 기다리는 영향 대상 주문 수 */
            waitingOrderCount: number;
            waitingOptions: components["schemas"]["ProductOrderSettingsOrderCount"][];
            lateOrderCount: number;
        };
        ProductOrderSettingsOrdersAt: {
            /** Format: date-time */
            at: string;
            orderCount: number;
            options: components["schemas"]["ProductOrderSettingsOrderCount"][];
        };
        ProductOrderSettingsOrderCount: {
            option: components["schemas"]["ProductOrderSettingsOptionRef"];
            orderCount: number;
        };
        ProductOrderSettingsSupplierSave: {
            change: components["schemas"]["ProductOrderSettingsSupplierChange"];
            comparison: components["schemas"]["ProductOrderSettingsComparison"];
            /** @description 기존 공급처에서 옮겨지는 주문의 확인을 받았을 때만 true다. 최초 지정은 false다. */
            confirmedOrderMove: boolean;
            /** @description 고른 모든 옵션의 대상 공급처 공급가 판. 같은 옵션은 한 번만. */
            expectedCosts: components["schemas"]["ProductOrderSettingsExpectedCost"][];
            /** @description 고른 옵션 중 바꾼 칸만 포함한다. 같은 옵션은 한 번만. 변경한 칸이 없으면 빈 배열이다. */
            optionChanges: components["schemas"]["ProductOrderSettingsOptionPatch"][];
        } & unknown;
        ProductOrderSettingsExpectedCost: {
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            expectedRevision: components["schemas"]["ProductOrderSettingsCostRevision"];
        };
        ProductOrderSettingsOptionPatch: {
            salesOptionId: components["schemas"]["ProductOrderSettingsId"];
            /** @description 생략하면 유지. null이면 비운다. */
            itemName?: string | null;
            /** @description 생략하면 유지. null이면 모름. 0은 0원. */
            supplyCostKrw?: components["schemas"]["ProductOrderSettingsAmount"] | null;
        } | unknown | unknown;
        /** @description 저장할 때 다시 계산한 실제 배정 또는 대기와 품목명·공급가다. */
        ProductOrderSettingsSupplierResult: {
            /** Format: date-time */
            asOf: string;
            revision: components["schemas"]["Revision"];
            effect: components["schemas"]["ProductOrderSettingsSupplierEffect"];
            optionDetails: components["schemas"]["ProductOrderSettingsOptionDetails"][];
        };
        /** @description 공급처 없는 옵션은 일정만 고칠 수 없다. SOURCE_SUPPLIER_REQUIRED 사유의 422다. */
        ProductOrderSettingsScheduleChange: {
            selection: components["schemas"]["ProductOrderSettingsSelection"];
            schedule: components["schemas"]["ProductOrderSettingsSchedule"];
        };
        ProductOrderSettingsSchedulePreview: {
            /** Format: date-time */
            asOf: string;
            revision: components["schemas"]["Revision"];
            /** @description 이번 저장으로 새로 생기거나 길어지는 3일 이상의 기간 중 앞으로 1년 안에 가장 먼저 시작하는 하나. 시작일이 같을 때만 끝이 null인 쪽, 그다음 끝이 늦은 쪽을 택한다(R520). 해당 기간이 없으면 null이다. */
            noOrderPeriod: components["schemas"]["DispatchNoOrderPeriod"] | null;
            comparison: components["schemas"]["ProductOrderSettingsComparison"];
            effect: components["schemas"]["ProductOrderSettingsScheduleEffect"];
        };
        ProductOrderSettingsScheduleEffect: {
            /** @description 저장 뒤 새 옵션에 적용할 상품 기본 시각이 바뀐다. */
            productScheduleChanges: boolean;
            optionDispatches: components["schemas"]["ProductOrderSettingsOptionDispatch"][];
            /** @description 상품 기본값 변경 전에 이전 상품 설정을 옵션에 명시해 실효 값을 보존할 다른 공급처 묶음 옵션. 공급처와 같게도 모드로 보존한다. */
            preservedSalesOptionIds: components["schemas"]["ProductOrderSettingsId"][];
            movedBatches: components["schemas"]["DispatchMovedBatch"][];
            orderImpact: components["schemas"]["ProductOrderSettingsOrderImpact"];
        };
        ProductOrderSettingsScheduleSave: {
            change: components["schemas"]["ProductOrderSettingsScheduleChange"];
            comparison: components["schemas"]["ProductOrderSettingsComparison"];
        };
        ProductOrderSettingsScheduleResult: {
            /** Format: date-time */
            asOf: string;
            revision: components["schemas"]["Revision"];
            effect: components["schemas"]["ProductOrderSettingsScheduleEffect"];
        };
        /** @description 선택 옵션, 비용 판, 변경 행의 ID 집합은 같고 각 배열에서 한 번만 나와야 한다. */
        ProductOrderSettingsDetailsSave: {
            selection: components["schemas"]["ProductOrderSettingsAssignedSelection"];
            expectedCosts: components["schemas"]["ProductOrderSettingsExpectedCost"][];
            optionChanges: components["schemas"]["ProductOrderSettingsOptionPatch"][];
        };
        ProductOrderSettingsAssignedSelection: components["schemas"]["ProductOrderSettingsSelection"] & {
            sourceSupplierId: components["schemas"]["ProductOrderSettingsId"];
        };
        ProductOrderSettingsDetailsResult: {
            revision: components["schemas"]["Revision"];
            optionDetails: components["schemas"]["ProductOrderSettingsOptionDetails"][];
        };
        ProductOrderSettingsCostRead: {
            productId: components["schemas"]["ProductOrderSettingsId"];
            productRevision: components["schemas"]["Revision"];
            optionRevision: components["schemas"]["Revision"];
            supplyCost: components["schemas"]["ProductOrderSettingsCost"];
        };
        ProductOrderSettingsCostWrite: {
            expectedProductRevision: components["schemas"]["Revision"];
            expectedSupplyCostRevision: components["schemas"]["ProductOrderSettingsCostRevision"];
            amountKrw: components["schemas"]["ProductOrderSettingsAmount"] | null;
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
        /** @description 사업장 발주 시각의 저장 조건, 사업자명 필요 또는 기타 입력 오류 */
        DispatchCalendarValidation422: {
            headers: {
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["DispatchWorkplaceValidationProblem"] | (components["schemas"]["Problem"] & {
                    /** @constant */
                    status?: 422;
                } & unknown);
            };
        };
        /** @description 전송전확인·전송중인 주문의 R321 사유 또는 기존 409 오류 */
        DispatchChangeConflict409: {
            headers: {
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["DispatchInProgressProblem"] | (components["schemas"]["Problem"] & {
                    /** @constant */
                    status?: 409;
                } & unknown);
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
        /** @description 빼기 불허 사유 또는 멱등키 충돌. 불허 시 상태를 바꾸지 않는다. */
        BatchRemoveConflict409: {
            headers: {
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["BatchRemoveConflict"];
            };
        };
        /** @description 대상 옵션의 발주가 진행 중이거나 공급처 자격·주문 이동 확인을 다시 받아야 하거나 멱등키를 다른 요청에 썼다. 변경은 적용되지 않았다. */
        ProductOrderSettingsConflict409: {
            headers: {
                "Cache-Control"?: "no-store";
                "X-Request-ID"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/problem+json": components["schemas"]["DispatchInProgressProblem"] | (components["schemas"]["Problem"] & {
                    /** @constant */
                    status?: 409;
                    /** @constant */
                    code?: "PREFLIGHT_FAILED";
                    errors: unknown;
                }) | (components["schemas"]["Problem"] & {
                    /** @constant */
                    status?: 409;
                    /** @constant */
                    code?: "IDEMPOTENCY_KEY_REUSED";
                });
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
                kind: "workplace" | "all_suppliers" | "supplier" | "product" | "sales_option";
                /** @description workplace와 all_suppliers는 생략하고 나머지는 필수다. */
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
            422: components["responses"]["DispatchCalendarValidation422"];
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
            422: components["responses"]["DispatchCalendarValidation422"];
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
            409: components["responses"]["DispatchChangeConflict409"];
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
                /** @description 두 행동 모두 선택적인 비교 힌트이며 판 차이만으로 412를 내지 않는다. */
                "X-Expected-Revision"?: components["schemas"]["Revision"];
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
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getBatch: {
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
                    "application/json": components["schemas"]["Batch"];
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
    dispatchBatch: {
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
                "application/json": components["schemas"]["DispatchBatchRequest"];
            };
        };
        responses: {
            /** @description 요청 접수. 최종 완료는 대상/작업 재조회로 확인한다. */
            202: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    /** @description /v1/commands/{commandId}; 최종 결과 조회 경로 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommandReceipt"];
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
    dispatchBatches: {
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
                "application/json": components["schemas"]["DispatchBatchesRequest"];
            };
        };
        responses: {
            /** @description 요청 접수. 최종 완료는 대상/작업 재조회로 확인한다. */
            202: {
                headers: {
                    /** @description 개인정보·권한별 응답은 저장 캐시 금지. */
                    "Cache-Control"?: "no-store";
                    /** @description 추적 ID */
                    "X-Request-ID"?: string;
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    /** @description /v1/commands/{commandId}; 최종 결과 조회 경로 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CommandReceipt"];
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
    cancelBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 홈은 생략하고 상세는 선택한다. 상태와 거부 사유 판정 뒤 상세 판 충돌만 412다. */
                "X-Expected-Revision"?: components["schemas"]["Revision"];
            };
            path: {
                batchId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 옮긴 상품주문 수와 다음 발주 시각 */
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
                    "application/json": components["schemas"]["BatchRemoveResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["BatchRemoveConflict409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getDispatchCommandResults: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                commandId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 접수한 모든 발주서의 현재 확인 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DispatchCommandResults"];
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
    updateProductFulfillment: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                productId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentSettings"];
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
                    "application/json": components["schemas"]["ProductFulfillmentWriteResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["DispatchChangeConflict409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    updateOptionFulfillment: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                salesOptionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["FulfillmentSettings"];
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
                    "application/json": components["schemas"]["OptionFulfillmentWriteResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["DispatchChangeConflict409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    updateMapping: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                listingId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                    saleOptionId: string;
                    sku: string;
                    /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                    supplierId: string;
                    scheduleTimes: string[];
                    quantityMultiplier: number;
                    applyFuture: boolean;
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
                    "application/json": components["schemas"]["Listing"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["DispatchChangeConflict409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    unlinkMapping: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                listingId: string;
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
                    /** @description 최초 접수 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Listing"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["DispatchChangeConflict409"];
            410: components["responses"]["Error410"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    savePreparationRows: {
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
                    rows: {
                        /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                        listingId: string;
                        expectedRevision: components["schemas"]["Revision"];
                        /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                        saleOptionId: string;
                        sku: string;
                        /** @description 불투명 ID. 판매처 원 식별자도 문자열로 보존한다. */
                        supplierId: string;
                        scheduleTimes: string[];
                        quantityMultiplier: number;
                        applyFuture: boolean;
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
                    "application/json": components["schemas"]["DispatchPreparationRowReceipt"];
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
    getMappingLine: {
        parameters: {
            query: {
                /** @description 판매처. MappingLineKey.salesSourceId와 같다. */
                salesSourceId: string;
                /** @description ListingConnectionIdentity.kind와 같다. */
                identityKind: "external_product_id" | "product_name";
                /** @description identityKind=external_product_id면 필수이고 product_name이면 넣지 않는다. 원문 그대로 넣는다. */
                externalProductId?: string;
                /** @description identityKind=product_name이면 필수이고 external_product_id면 넣지 않는다. 원문 그대로 넣는다. */
                productNameRaw?: string;
                /** @description 옵션 원문. 옵션이 없으면 빈 문자열이고 생략하지 않는다. 앞뒤 빈칸과 대소문자를 바꾸지 않는다. */
                optionText: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 지금 줄 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingLine"];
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
    confirmMappingLine: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MappingLineConfirm"];
            };
        };
        responses: {
            /** @description 확인한 결과. 같은 키의 재전송이면 최초 결과다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingLineConfirmResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 멱등 충돌이거나 받아들일 수 없는 사유가 있거나 이름이나 연결이 바뀌었다. errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["MappingLineConflict"] | components["schemas"]["MappingLineChanged"];
                };
            };
            412: components["responses"]["Error412"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    previewMappingLineChange: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MappingLineChange"];
            };
        };
        responses: {
            /** @description 아무것도 바꾸지 않은 미리보기 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingLineChangePreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 미리 볼 수 없는 사유가 있다. errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["MappingLineConflict"] | components["schemas"]["MappingLineSetupConflict"] | components["schemas"]["DispatchInProgressProblem"];
                };
            };
            422: components["responses"]["Error422"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    connectMappingLine: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MappingLineConnect"];
            };
        };
        responses: {
            /** @description 연결한 결과. 같은 키의 재전송이면 최초 결과다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingLineConnectResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 멱등 충돌, 받아들일 수 없는 사유, 보내는 중, 이름이나 연결이나 주문의 바뀜이다. errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["MappingLineConflict"] | components["schemas"]["MappingLineSetupConflict"] | components["schemas"]["DispatchInProgressProblem"] | components["schemas"]["MappingLineChanged"];
                };
            };
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    unlinkMappingLine: {
        parameters: {
            query?: never;
            header: {
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["MappingLineUnlink"];
            };
        };
        responses: {
            /** @description 해제한 결과. 같은 키의 재전송이면 최초 결과다. */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    /** @description 최초 결과 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MappingLineUnlinkResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            /** @description 멱등 충돌, 받아들일 수 없는 사유, 보내는 중, 연결이나 주문의 바뀜이다. errors[0].code로 가른다. */
            409: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/problem+json": components["schemas"]["MappingLineConflict"] | components["schemas"]["DispatchInProgressProblem"] | components["schemas"]["MappingLineChanged"];
                };
            };
            412: components["responses"]["Error412"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    getProductOrderSettings: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 조회 또는 저장 전 계산 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsRead"];
                };
            };
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    listProductDispatchSupplierCandidates: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsSelection"];
            };
        };
        responses: {
            /** @description 현재 조회 또는 저장 전 계산 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsCandidates"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    previewProductDispatchSupplierChange: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsSupplierChange"];
            };
        };
        responses: {
            /** @description 현재 조회 또는 저장 전 계산 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsSupplierPreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["ProductOrderSettingsConflict409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    saveProductDispatchSupplierChange: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsSupplierSave"];
            };
        };
        responses: {
            /** @description 원자 저장 완료 또는 동일 요청의 최초 확정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    /** @description 최초 확정 응답 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsSupplierResult"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            409: components["responses"]["ProductOrderSettingsConflict409"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    previewProductDispatchSchedule: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsScheduleChange"];
            };
        };
        responses: {
            /** @description 현재 조회 또는 저장 전 계산 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsSchedulePreview"];
                };
            };
            400: components["responses"]["Error400"];
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            412: components["responses"]["Error412"];
            422: components["responses"]["Error422"];
            428: components["responses"]["Error428"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    saveProductDispatchSchedule: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsScheduleSave"];
            };
        };
        responses: {
            /** @description 원자 저장 완료 또는 동일 요청의 최초 확정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    /** @description 최초 확정 응답 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsScheduleResult"];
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
    saveProductOrderOptionDetails: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsDetailsSave"];
            };
        };
        responses: {
            /** @description 원자 저장 완료 또는 동일 요청의 최초 확정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    /** @description 최초 확정 응답 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsDetailsResult"];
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
    getSupplierOptionSupplyCost: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                salesOptionId: components["schemas"]["ProductOrderSettingsId"];
                supplierId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 현재 조회 또는 저장 전 계산 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsCostRead"];
                };
            };
            401: components["responses"]["Error401"];
            403: components["responses"]["Error403"];
            404: components["responses"]["Error404"];
            429: components["responses"]["Error429"];
            503: components["responses"]["Error503"];
        };
    };
    updateSupplierOptionSupplyCost: {
        parameters: {
            query?: never;
            header: {
                /** @description 해당 operation의 쓰기 root 또는 명시 상태 판. 따옴표 없는 정규 10진 0~9007199254740991. JSON 배열은 행별 expectedRevision. 인증 후 receipt 재생 우선, 최초 누락428·범위/형식400·충돌412. 동적 GET ETag로 쓰지 않는다. */
                "X-Expected-Revision": components["parameters"]["ExpectedRevision"];
                /** @description 사용자 행동/전송 단위로 한 번 발행하고 같은 요청의 재전송에 재사용하는 UUID. 보존 TTL은 DB·기술 수렴 대기. */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                salesOptionId: components["schemas"]["ProductOrderSettingsId"];
                supplierId: components["schemas"]["ProductOrderSettingsId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductOrderSettingsCostWrite"];
            };
        };
        responses: {
            /** @description 원자 저장 완료 또는 동일 요청의 최초 확정 결과 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    "X-Request-ID"?: string;
                    /** @description 최초 확정 응답 재생 여부 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductOrderSettingsCostRead"];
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
type WithRequired<T, K extends keyof T> = T & {
    [P in K]-?: T[P];
};
