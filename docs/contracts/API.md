# T277-105 웹 푸시·송금·자동 발주 계약 초안

> 기준: [기획 PR #126 병합판](https://github.com/tom783/sellerOrder/commit/0c7fb09a09e034a7f3e5c86bdb0ca791b648da14)의 BR-022·BR-023, [기획 PR #112](https://github.com/tom783/sellerOrder/pull/112), [DB §19.10~19.13](DB.md#1910-웹-푸시-구독발송-원장-t277-106--dec-017-개정), [INFRA §6-2·9](INFRA.md#6-2-업무-시간-0822시-판정-r7-확정). DEC-043의 각자 판매자 작업 공간과 활성 거래 연결을 사용한다. 이 절과 구 이력 설명이 충돌하면 이 절이 우선한다. 교차 검토·구현·개방은 별도다.

| 결정 | API 영향·기존 소비자 | DB/인프라 및 개방 의존성 |
| --- | --- | --- |
| DEC-017 | 기존 `registerDesktopSubscription`과 `removeDesktopSubscription`의 경로·operationId·PC 요청/응답을 유지하고 `deviceType=mobile`을 추가한다. 새 enum 수신은 구현·소비자 검증 뒤 개방한다. 저장 목록·SSE·읽음 API는 유지한다. | DB §19.10의 pc 전용 CHECK 확장·구독 기기 귀속·전달 원장·암호값 제거와 worker 검사 선행. iOS 16.4 이상 홈 화면 추가·알림 허용 안내는 설정/온보딩 담당. 보존 1년은 제안이고 정기 정리 기준과 함께 기획 미정. |
| DEC-042 | BR-023에 따라 판매자 기준 계좌·집계·완료·완료 취소의 wire 초안을 아래에 제시한다. 실제 은행 이체와 거래 상대 열람은 없다. | DB §19.12는 구 정책판이다. T277-111의 계좌·금액·역분개·동시성·인가 수렴 전 조회·쓰기 모두 개방하지 않는다. |
| DEC-011 | BR-022에 따라 기존 `updateSupplier`의 mode wire를 유지하고 연결별 자격·수동 전환과 본인 이력 조회를 명시한다. | DB §19.11의 구 미정 설명은 정책이 아니다. T277-111의 사건·권한·기존 모드 이행 수렴과 검증이 개방 선행이다. |
| DEC-027 | 토스쇼핑 API 수집·연결 공급사 시스템 발주/송장에 24시간 무인 허용. 브라우저 방식에만 KST 기본 [08:00, 22:00) 및 기존 속도·창 제한 적용. Job의 예정 시각·검토·권한·기한·호출 한도는 유지. | DB §19.13은 저장 변경 없음. INFRA §6-2의 시작=끝 422는 유지하며 이를 24시간으로 해석하지 않는다. 브라우저 24시간 확장은 확정이나 설정 표현·창 경계·600회 초기화·전환 규칙은 T277-109에서 수렴한다. INFRA 원본 개정은 T277-110이다. |

### 푸시 전달과 호환성

등록은 사용자 동의 뒤 현재 판매자·인증 사용자·기기를 묶고, 해제는 그 사용자의 해당 기기 구독만 대상으로 한다. 다른 판매자의 구독은 가린다. PC 기존 경로는 이름이 `desktop`이어도 wire를 유지해 기존 호출을 깨지 않는다. 저장 구현은 `desktop_push_subscriptions`의 현재 `pc` 전용 제약을 바꾸기 전 mobile을 받지 않는다. 저장 코드와 전용 웹 호출자는 검색 범위(`apps`, `packages/server`, `packages/contracts`)에서 발견되지 않았고 생성된 OpenAPI 소비자와 DB 스키마가 있다. 실제 배포 외부 소비자 목록은 확인되지 않았다. 기존 셸 읽기 12개 경로와 거래·수불 37개 경로의 생성 범위는 그대로다. 구독과 BR-022·023 초안은 `scripts/web-api-types.ts`가 별도 `policy-api.generated.ts`로 생성하며 mobile 입력 타입도 포함한다. 생성은 실제 구독 호출자나 서버·DB 구현을 뜻하지 않는다. 구독 소비자와 DB 이관·실제 동작을 검증한 뒤 mobile을 개방한다.

서버가 `exceptions`를 원본으로 허용된 사실과 인증 뒤 화면 링크만 조립한다. 수취인 개인정보·증명 토큰은 제외하고 임의 endpoint·대상·본문을 받는 공개 발송 API는 두지 않는다. 거래 상대에게도 수신자 측 현재 판매자 대표 권한·활성 연결 및 대상 귀속을 발송 직전 재검사한다. 접수, 공급자 전달 시도, 앱 읽음, 업무 해결은 서로 다른 사실이다. 알림 ID·채널·구독·client_event_id로 중복을 억제하고 철회·무효 구독에는 발송하지 않는다. 서비스 무효 응답을 즉시 기록하고 암호화 구독 값을 제거한다. R185에 따라 원장은 중복 의도·기록을 억제할 뿐 외부 발송 한 번이나 OS 표시를 보증하지 않는다. 공급자 접수·실패·불명과 앱 읽음·해결을 구분한다. HTTPS 허용 목적지와 사설망 차단 및 요청 제한을 적용하고 구독 원문·비밀은 일반 응답·로그에 남기지 않는다. VAPID private은 서버 worker 경계에서만 사용하며 키 주입·회전과 실제 기기 검증은 구현 후속이다. 앱 목록은 권한 거부·오프라인에서도 원본이며 OS 전달은 보장하지 않는다.

기존 API §8 및 OpenAPI의 PC SSE·Mac 문구는 [SERVICE_SPEC DEC-017](../SERVICE_SPEC.md) 휴대폰·PC OS 알림은 웹 푸시만이라는 최신 결정과 [INFRA §9](INFRA.md#9-관측pc-알림공급사-알림)의 PC SSE·PC Web Push·Mac 알림 기술안이 다르다. SSE는 앱 내 목록 동기화로 유지하며 별도 Mac OS 알림을 새 발송 경로로 보장하지 않는다. 인프라 R185는 이 구분을 확인했으며 INFRA 원본 개정은 T277-110에서 담당한다. 실행기 사람 확인과 기기 신호는 유지한다. API는 SSE를 종료하거나 알림톡·SMS·email 대체를 추가하지 않는다.

### BR-022 자동 전환·이력

새 활성 연결 수락 시 기존 수동 설정과 무관하게 `review`로 초기화하고, 회수 시 즉시 `review` 및 해당 연결의 새 효과를 차단한다. 재연결은 새로운 연결이며 이전 자격·누적을 승계하지 않는다. 비연결 거래처는 기본 파일 내려받기 대기만 하며 기존 `automatic` 값이 남아도 시스템 무인 발송하지 않는다. 이미 열린 차수는 당시 정책·입력 판을 고정하지만 이 고정은 회수 뒤 권한 없는 새 효과를 허용하지 않는다.

해당 연결의 첫 정상 발주 게시 시각부터 `14 × 24시간` 경과 및 무오류 확인완료 1차수 이상 또는 누적 무오류 20차수 중 먼저 충족한다. 과거 차수라도 미해소 오류가 하나라도 있으면 보류하고 최신 차수의 해소만으로 전환하지 않는다. 별도 타이머 없이 공급 측 차수 확인완료 시점 또는 다음 차수 생성·평가 때 자격과 **미해소 오류 차수 전체 0건**을 확인한다. 매칭·필수값·전송 실패·공급사 거부/오류가 0건인 공급 측 확인완료 차수만 무오류로 센다. 공급 측 오류에는 확인 기한(기본 120분) 내 무응답도 포함한다. 오류 차수는 재전송 뒤 확인완료 또는 해당 차수의 열린 예외 0건일 때 해소하지만 무오류에 가산하지 않고 기존 누적은 보존한다. 판매자는 현재 권한·예상 판 아래 언제든 `review`로 바꾸고 시스템은 이를 다시 자동으로 덮지 않는다. 자격 있는 활성 연결에서만 판매자가 `automatic`으로 다시 켤 수 있다. 시스템·수동 행위와 근거를 기록한다. 재확인 필요·해제·품절 옵션은 BR-007·021대로 제외한다.

GET `/suppliers/{supplierId}/auto-send-history`는 현재 판매자의 해당 거래처 이력만 반환하는 초안이다. 거래 상대에게 전환 이력의 어떤 자료도 제공하지 않는다. 이력 `cause`는 시스템 자동 전환·대표 review·대표 재전환·연결 수락·회수를 구별하고 `trade_counterparty` 행위 범주를 포함하되 상대 대표 신원은 제공하지 않는다. 대표 수동 재전환은 `actor=owner`, `cause=owner_reenabled`, `basis=null`이며 실제 전환 행 근거가 있는 자동·수동 전환만 무오류 차수 수가 있고 수락·회수·review 사건은 null이다. 확인되지 않은 과거 연결의 공개 범위는 확대하지 않는다. 기존 `updateSupplier`의 요청·응답 wire는 보존한다. 현재 DB §19.11은 구 미정 문구와 시스템 전환 중심 모델이므로 수동·연결 수락/회수 사건과 권한·기존 모드 이행은 T277-111에서 수렴해야 한다. 새 이력 경로와 정책 실행은 DB 및 인가·경합 검증 전 개방하지 않는다.

**R188 오류와 개방 전제:** [DB 초안 §19.27.2](https://github.com/tom783/sellerOrder/blob/4d6e9881011ba0a7346e802323dbd904a22fd8ed/docs/contracts/DB.md#L2805-L2861)의 활성 연결 카드에서 `mode=automatic` 쓰기에 전환 근거가 없어 해당 커밋 가드가 거부한 경우만 기존 409 `INVALID_TRANSITION`, `retryable=false`다. 현재 권한 확인 → 기존 멱등 재생 → 최초 요청 예상 판 검사 순서는 유지한다. 이 거부는 transaction 전체 rollback이며 함께 수정한 카드 필드·전환 행·사건·성공 receipt는 남지 않는다. 일반 DB 오류나 임의 제약 오류를 이 경우로 치환하지 않으며 DB 초안에서 확인한 진단은 실제 `updateSupplier` automatic 변경 요청의 `err.code=23514`와 `err.constraint=supplier_send_mode_automatic_basis` 일치이며 DB가 기록하는 table은 `suppliers`, schema는 `public`이다. `supplier_send_mode_open_conversion`, 다른 23514·일반 DB 오류·MESSAGE/DETAIL/HINT는 이 매핑에 쓰지 않는다. 카드 잠금 뒤 자격 선검사가 기본이고 지연 가드의 COMMIT/즉시 검사 실패는 전체 rollback이다. 이는 [DB 초안 L2844~2855](https://github.com/tom783/sellerOrder/blob/4d6e9881011ba0a7346e802323dbd904a22fd8ed/docs/contracts/DB.md#L2844-L2855)의 계약이며 실제 런타임 검증 전이다. 자격 있는 재전환의 자격 행과 `owner_reenabled` 기록은 원자 처리해야 하지만 새 실행 경로는 개방하지 않는다. `review` 변경과 전환 행 종료, 수락·회수 시 초기화, 재연결 시 자격·누적 미승계도 같은 §19.27.2의 제약·사건과 대조한다. 이는 계약 요구이며 DB rollback·경합을 실제 검증했다는 뜻이 아니다.

[DB PR #124 이전 초안](https://github.com/tom783/sellerOrder/blob/4c9f5b858a58e4ace39c9db0302ddc266e7dc684/docs/contracts/DB.md)의 §19.27.2 직전 오류 한 건 판정은 새 승인판의 미해소 오류 차수 전체 0건과 다르다. 평가·시스템 자동 전환은 새 정책·저장판의 개발 총괄 등급 2 재검수와 실제 구현 검증 전에 닫는다. R188의 진단 식별자는 DB 초안에서 확인했으며 실제 검증과 등급 2 전 개방하지 않는다.

### BR-023 공급대금 계좌·집계·완료

판매자는 직접 확인한 은행명·번호·예금주를 자기 거래처에 등록·수정한다. 상대가 저장한 참조 계좌를 ID로 선택·채택하는 별도 입력이나 저장은 제공하지 않는다. 상대는 판매자의 기준 계좌를 덮어쓰지 못한다. 번호와 예금주명은 암호화한다. 일반 응답은 은행명·끝 네 자리와 판만, 현재 대표가 송금 화면에서 명시적으로 보기·복사를 요청한 전용 응답만 원문을 `no-store`로 제공한다. 매 요청 현 권한과 귀속을 재검사하고 시각·행위자·거래처만 감사하며 원문을 그 외 응답·로그·오류·감사 본문·receipt에 남기지 않는다.

연결·미가입은 판매자 주문의 송장 확정·판매처 발송 완료 기록(KST), 판매처 송장 없는 직접·SNS는 송장 확정·출고 완료 기록을 기준으로 한다. 자기 보유 재고 직접 출고는 집계에서 제외한다. 게시·생성 시 발주 줄 또는 1:1 snapshot에 단가 기준 단위·정수 원화 공급가·확정 수량·금액을 고정한다. 연결은 합의 공급가를 우선하고 없으면 판매자 옵션 공급가, 미가입은 판매자 옵션 공급가를 쓴다. 미완료의 null만 명시 보완할 수 있으며 이미 숫자가 고정된 값은 소급 변경하지 않는다.

확인된 합계와 금액 미상 줄 수를 따로 보여 주며 미상 줄은 0이 아니다. `PayoutLine.lineId`는 현재 판매자·공급처 범위의 불투명 발주 줄 공개 참조로, 완료 취소 뒤 재집계해도 같으며 새 내부 정산 행 ID가 아니다. 주문 줄의 판매 옵션이 미연결이면 `productId`·`optionId`를 필수 키의 null로 표시하고 미상 행을 숨기거나 임의 상품·옵션으로 보충하지 않는다. 상품·옵션 연결 여부를 새로운 완료 가드로 삼지 않으며 완료 줄의 금액 미상만 금지한다. 판매자가 미상 줄을 제외하고 확인된 줄을 선택할 수 있으나 미상이나 조정 후 0 이하의 묶음은 완료할 수 없다.

완료 전 확정 취소·반품 환불은 후보에서 차감·제외한다. 완료 후 원 snapshot은 보존하고 동일 단위 `-(원 고정 공급가 단가 × 확정 취소·반품 수량)`을 다음 미완료 묶음에 음수 조정으로 자동 포함한다. 판매자가 음수 조정만 임의로 제외할 수 없으며 반품비 등 비정형 항목을 산식에 더하지 않는다. 대표가 사유를 적어 완료를 취소하면 원 이력·시각·사유·감사를 보존하고 그 묶음의 발주 줄과 음수 조정 행을 같은 transaction에서 미완료 후보로 되돌린다. `claimId`는 nullable이며 null만으로 두 사건을 같은 원인으로 판단하지 않는다. 클레임 기반은 원 발주 줄·조정 유형·claimId/claimLineId, 클레임 없는 주문 상태 취소·환불은 원 발주 줄·조정 유형·서버 확정 사건 ID를 원인 멱등 근거로 한다. 같은 사건만 재생하고 서로 다른 확정 사건은 구별한다. 동일 원 발주 줄의 누적 음수 조정 수량은 원 확정 수량, 누적 절대 금액은 원 송금 완료 고정 금액을 각각 초과할 수 없다. 서버의 원인 사건 ID는 클라이언트에 제공하거나 클라이언트가 지정하지 않는다. 송금 완료는 판매자의 표시이며 은행 이체 성공이 아니다. 상대는 장부를 열람할 수 없다.

`knownTotalKrw`는 확인된 줄 금액과 미정산 음수 조정의 합이다. `adjustmentIds`는 서버가 자동 포함하는 음수 조정 전체의 확인용 집합이며 판매자 선택 수단이 아니다. 누락·추가 또는 예상 판·총액·계좌 판의 불일치는 원자적으로 거절한다. 사후 조정의 `sourceLineRef`·`sourceOrderItemId`·`sourceCompletionId`는 각각 원 발주 줄·원 주문 줄·원 송금 완료의 필수 공개 참조다. 주문 줄은 기존 `OrderItem.id`, 완료는 이 초안의 `PayoutCompletion.id`, 발주 줄은 이 초안의 `PayoutLine.lineId`와 대응한다. 기존 `BatchLine`은 `batchId+orderItemId`를 줄 키로 쓰며 발주 줄 PK를 직접 공개하지 않으므로, 새 발주 줄 공개 참조의 안전한 발급·연결과 세 참조의 동일 판매자·공급처 귀속은 DB 및 구현 검증이 필요하다. 임의 DB PK·서버 원인 사건 ID·PII를 공개 참조로 대신하지 않고 매 호출 현재 권한을 확인한다. 참조·인가·멱등·누적 상한 수렴 전 신규 조회와 조정 생성은 열지 않는다.

완료 transaction은 현재 대표·판매자·공급처와 예상 판·선택 행·금액·계좌 기준을 확인해 상품·옵션별 행과 원화 금액·계좌 판을 함께 고정한다. 이미 완료된 행은 제외하고 동시 완료는 한 건만 성공한다. 동일 키·동일 요청은 재인가 후 원 결과를 재생하고 다른 내용은 충돌한다. 전환·정산은 읽기·쓰기 모두 계약 초안이며 현행 라우트나 배포를 보장하지 않는다.

| 동작 | 초안 operation | 보안·경계 |
| --- | --- | --- |
| 계좌 조회·저장 | `getSupplierPayoutAccount`, `saveSupplierPayoutAccount` | 일반 조회는 마스킹만. 저장은 현재 대표·CSRF·멱등키·예상 판, 본인 거래처만 |
| 계좌 보기·복사 | `revealSupplierPayoutAccount` | 명시적 요청·대표 재인가·no-store·비원문 감사. 재요청마다 확인하며 사전 호출 금지 |
| 후보 집계 | `getSupplierPayoutSummary` | 확인된 합계·미상 건수·상품/옵션별 줄·음수 조정 분리 |
| 완료·조회·취소 | `completeSupplierPayout`, `listSupplierPayoutCompletions`, `getSupplierPayoutCompletion`, `voidSupplierPayoutCompletion` | 선택 행·예상 판·계좌 판·금액 확인, 미상/0 이하 거부·원 snapshot 불변·취소 사유 |

[OpenAPI](openapi.yaml)가 경로·입력·출력·공통 오류를 정의한다. 이 이름과 DTO는 계약 초안으로 DB 저장 열을 확정하지 않는다. T277-111의 새 승인판 반영 DB 계약에서 불변 계좌 판·마스킹·예금주 암호화, 게시 시 공급가 snapshot과 미상 보완, 자동 음수 조정·완료 취소 시 양쪽 행 복귀, 원인 식별자와 중복 효과, 미해제 행 유일성·동시성·조회 권한 및 receipt를 대조한다. 구 `payout_paid_lines` 영구 유일성은 이전 DB 초안에서 폐기되었으며 새 제약은 아직 구현·검증되지 않았다. 새 정책의 스냅샷·보완 경로와 저장판의 등급 2 재검수·구현 검증 전 신규 조회·쓰기와 실제 송금 완료는 닫는다. 정책상 미상인 줄을 0·현재 단가·근거 없는 과거 값으로 채우지 않으며 검증 전 전체 줄이 영구 미상이라고 확정하지 않는다.

**DB 교차 대조:** [PR #124 초안 `0856957`](https://github.com/tom783/sellerOrder/blob/08569577449e71c630abc30eaaf6bb54dbcddfc8/docs/contracts/DB.md#L2813-L3040)의 §19.27.2는 336시간·사건 기반 판정·미해소 오류 전체 0건·해소 뒤 비가산을 새 기획에 맞췄다. §19.27.5~.6은 경로별 출고 시각·1:1 단가 snapshot·미상 보완과 미정산 조정 자동 포함 및 완료 취소 때 발주 줄·조정 원자 복귀를 제안한다. §19.27.1의 R188 조건 1은 범위 밖 `send_mode` 값이 있으면 제약을 걸기 전 중단하는 이관 선행이고, §19.27.5·.7의 조건 2는 자식 행 쓰기 전에 부모를 잠그는 DB 보강이다. §19.27.5는 미상 원천 `none`, 원 참조와 미해제 행 기준 상한·완료 취소 복귀를 제안한다. [L2924~2930](https://github.com/tom783/sellerOrder/blob/08569577449e71c630abc30eaaf6bb54dbcddfc8/docs/contracts/DB.md#L2924-L2930)은 동일 유형의 서로 다른 두 사건을 구분하는 별도 원인 참조를 제안하고 주문줄·원인 종류를 사건 ID로 쓰지 않는다. 안정적인 사건 ID 원천 T277-114가 확정되기 전 클레임 없는 경로는 닫힌다. 클레임 기반 경로도 DB 설계일 뿐 이 PR은 실제 실행을 개방하지 않는다. 이 DB판은 초안이며 실제 migration·인가·경합을 검증한 증거가 아니다.

**남은 검증:** §19.27.2의 명명 진단과 `updateSupplier`의 한정 매핑은 대조했으며 실제 DB·런타임 진단과 롤백을 검증해야 한다. §19.27.6의 조정 행 집합은 서버가 자동 포함하는 전체와 클라이언트의 확인용 `adjustmentIds`가 일치해야 하며 사용자의 조정 선택이 아니다. 계좌 마스킹·원문 감사는 [L2881·L2886~2887](https://github.com/tom783/sellerOrder/blob/4d6e9881011ba0a7346e802323dbd904a22fd8ed/docs/contracts/DB.md#L2881-L2887), 집계·스냅샷·완료/취소·유일성은 [L2894~L2943](https://github.com/tom783/sellerOrder/blob/4d6e9881011ba0a7346e802323dbd904a22fd8ed/docs/contracts/DB.md#L2894-L2943), 명명 진단 시험 요구는 [L2994](https://github.com/tom783/sellerOrder/blob/4d6e9881011ba0a7346e802323dbd904a22fd8ed/docs/contracts/DB.md#L2994)와 대조한다. PR #126에서 클레임 없는 사후 취소와 원인별 멱등·누적 상한 정책은 확정됐다. DB #124 `0856957`은 #126에 맞춰 별도 원인 참조를 제안했으나 안정적인 사건 ID 원천 T277-114는 미확정이다. 원천·상한·동시성 검증 전 생성 경로를 개방하지 않는다. 오류 대응표·단가 snapshot/보완·완료 취소/중복 방지·권한과 함께 T277-111이 확정하기 전 기능을 열지 않는다.

변경 분류: 구독 `mobile` 입력 enum 추가와 BR-022의 기존 `updateSupplier` 행동 변경은 소비자 전환이 필요하다. 정산·이력 경로는 기존 wire에 추가하는 미구현 초안이다. SSE wire와 세션 회수의 기존 권한·대상·204는 유지한다. T277-109·110과 R185의 푸시·업무 창 경계는 그대로 적용한다.

핵심 가치 점검: 상품·옵션과 일괄 발주 행의 연결을 유지하고 금액 미상을 0으로 표시하지 않는다. 화면·상품 계층 변경은 없다.

---

# DEC-043 판매자 거래 API 계약

> 입력: 승인 기획 `45a3d8014ac67fca86e67d4bb2a440acb4b376c8`, [FUNCTIONAL DEC-043](../FUNCTIONAL.md), [SERVICE_SPEC DEC-043·R172·BR-020·BR-021](../SERVICE_SPEC.md), [planning/index.json](../planning/index.json)의 DEC-043. 이전 본문의 공급사 포털·카카오 공유와 충돌하는 부분은 이 기획이 우선한다. API·DB 교차 검토 및 등급 2 검토가 선행되며 실제 구현·개방 여부와 구별한다.

## 확정된 의미와 격리 경계

- 모든 로그인 사용자는 자기 판매자 작업 공간을 사용한다. 같은 사람이 거래 상대에게만 공급사로 보이고 상대의 발주는 자신의 B2B 판매채널 주문으로 투영한다. 공급사 전용 테넌트·가입 분기·세션이나 쿠키를 만들지 않는다. 3PL·택배사는 거래 연결과 구분하며 자동화 대상이 아니다.
- 기존 카카오/로컬 시험 로그인·필수 동의·판매자 세션과 CSRF를 따른다. R179에 따라 1단계는 판매자당 대표 1명이며 다중 소속·작업 판매자 전환을 제공하지 않는다. 휴대폰과 PC는 독립 세션이며 개별 세션 회수는 해당 세션만, 개인 비활성화는 그 사람의 모든 세션을 끊는다. 매 탭 요청과 쓰기 직전에 현재 판매자 세션·대표 권한·연결 및 대상 귀속을 검증하고 회수와 직렬화한다. 거래 연결 회수는 로그인 세션을 유지하고 해당 연결을 차단한다.
- 판매자가 발급한 만료 있는 일회용 초대 토큰과 별도 확인 코드가 모두 유효해야 상대 판매자의 대표가 수락한다. 연락처 일치나 가입만으로 연결하지 않는다. 수락과 회수·만료 경합에서 한 결과만 성립하며, 비밀은 로그·재생 응답에 담지 않는다. 최초 수락 멱등은 연결 생성 전 초대와 사용자 범위로 검사한다.
- 연결이 활성화된 뒤 그 불변 연결에 게시한 발주만 상대에게 제공한다. 연결 전 수집 주문이라도 활성화 뒤 게시한 것은 볼 수 있으나 기본 파일로 이미 처리했거나 이전 발주로 종료된 과거 차수는 소급 게시할 수 없다. 시스템 게시가 공개 수단이며 이전 연결의 발주·개인정보·파일·회신·receipt는 재연결해도 보이지 않는다. 연결 회수는 모든 기기의 해당 연결 접근을 즉시 끊지만 로그인 세션 자체를 회수하지 않는다. 목록·상세·쓰기·파일·receipt·재생에서도 현재 권한과 귀속을 확인한다. 이미 전송한 바이트의 회수는 보장하지 않는다.
- 거래 명령의 멱등과 receipt는 불변 거래 연결을 포함한다. 재생은 먼저 현재 인증·권한과 대상 가시성을 검사한 뒤 원 접수를 참조하며 다른 연결에서 과거 결과를 찾지 않는다. 동일 키의 다른 요청은 충돌로 거절한다.
- 연결된 양측에는 상품·옵션을 유지한 주문, 건별 또는 엑셀 송장, 취소·반품과 공급 상품 연결 및 품절/재고 가능 상태를 제공한다. 다른 거래처와 전체 원가는 노출하지 않는다. 엑셀 행은 개별 결과와 실패를 구분하며 파일 업로드·조회·바이너리 반환 때 현재 연결·대상 권한을 확인한다. 미가입 거래처에는 판매자의 기본 발주 파일 내려받기만 지원한다.
- 판매 옵션별 현재고와 입고·출고·조정 원장, 출고 확정 차감과 취소·반품 복원, 위탁 재고 관리 끔, 안전재고 부족 시 추천 발주 수량은 단일 창고 범위다. 다중 창고와 자동 발주 실행은 후속 단계이며 LOT 관리는 제외한다. 세부 계산 및 상태 전이는 BR-020·021과 아래 규칙을 따른다.
- 알림·송금·자동 전환·24시간 무인 API는 T277-105 소관이다. DEC-017·042 및 DEC-011·027 개정의 처리에는 판매자 작업 공간과 활성 거래 연결이 필요한 의존 관계만 여기에서 인계한다.

## wire 초안과 소비자 전환

OpenAPI는 이 절의 필수 필드·응답 원본이다. `pnpm api:web-types`는 기존 셸 읽기 12경로와 별도 거래·수불 36경로를 각각 독립 생성 파일로 만든다. 기존 셸 타입은 유지하며 새 파일 생성과 재현 검사를 같은 명령에서 수행한다. 전체는 구현 전 초안이고 기존 API의 이력성 설명과 충돌하면 이 절과 `x-dec-043-trade-draft`가 우선한다. 모든 새 읽기는 `SellerSession`, 쓰기는 `SellerSession` + 기존 `SellerCsrf`와 `Idempotency-Key`를 쓴다. 서버가 기존 세션의 판매자·대표와 거래 연결·대상 귀속을 확인한다. `X-Expected-Revision`을 지정한 변경은 현재 인가와 같은 receipt 확인 뒤 CAS한다. 401은 인증 실패, 403은 대표 등 현재 권한 없음, 404는 타 판매자·연결·대상 가림, 409는 멱등 충돌 또는 확인된 자기 거래 연결 회수(`TRADE_CONNECTION_REVOKED`, retryable=false), 410은 만료, 412는 판 충돌, 422는 유효성 실패, 428은 쓰기 판 누락이다. 세부 오류 코드와 범위·요청 제한은 DB·기획 수렴 뒤 확정한다.

| 기능 | 메서드와 경로 | 응답·경계 |
| --- | --- | --- |
| 기기 세션 | GET `/sessions`; POST `/sessions/{sessionId}/revoke` | 본인 세션은 각각 회수한다. 한 세션 회수는 다른 기기·연결을 회수하지 않는다. |
| 초대 | POST `/suppliers/{supplierId}/trade-invitations`; POST `/trade-invitations/{invitationId}/accept`; POST `/suppliers/{supplierId}/trade-invitations/{invitationId}/revoke` | 발급201의 비밀은 최초에만 제공하고 재생 시 null. 만료·시도 수치는 미확정이며 만료 시각을 클라이언트가 정하지 않는다. 대표가 수락200하며 수락·회수 경합은 한 결과만 반영한다. |
| 거래 연결 | GET `/trade-connections`; GET `/trade-connections/{connectionId}`; POST `/trade-connections/{connectionId}/revoke` | 현재 판매자 관점의 연결, 상대의 공급사/B2B 판매채널 투영. 회수204. 재연결은 다른 연결 ID다. |
| 주문·송장 | GET `/trade-connections/{connectionId}/orders` 및 `.../orders/{orderId}`; POST `.../orders/{orderId}/confirm`, `.../tracking` | 목록에는 수취인 정보가 없다. 상세에서는 활성 연결·게시 귀속·각 수신 줄의 귀속과 가림을 검사해 줄마다 해당 배송 정보만 반환하고 허가된 열람을 기록한다. 가려진 값은 복원하지 않는다. 수신 줄 수량은 게시 시 고정한 B 판매 옵션 단위이며 A 주문 수량이나 배수를 다시 적용하지 않는다. 접수 receipt200. 송장 접수는 판매처 발송 완료가 아니다. |
| 취소·반품 | GET `.../claims`, `.../claims/{claimId}`; POST `.../claims/{claimId}/reply` | 해당 연결에 게시한 발주에 속한 취소·반품만. 회신은 판매처 환불·승인으로 간주하지 않는다. |
| 파일·엑셀 | POST `.../files`; GET `.../files/{fileId}` 및 `.../content`; POST `.../tracking-imports`, GET `.../tracking-imports/{importId}`, PUT `.../rows/{rowId}`, POST `.../commit` | 격리·검사 후 연결; 가져오기 행별 대기·성공·실패와 수정·부분 재시도. 각 행의 송장 효과·결과·receipt는 원자적이며 성공 행은 재실행하지 않는다. 바이트 반환 직전에 현재 귀속·권한·가림·만료를 검사하고 `application/octet-stream`, `no-store`, 안전한 attachment 파일명을 준다. |
| receipt·미가입 | GET `.../receipts/{receiptId}`; GET `/batches/{batchId}/basic-order-file`; POST `/batches/{batchId}/delivered` | receipt는 현재 연결 인가 후 반환한다. 기본 발주 파일은 판매자가 내려받으며 같은 바이너리·캐시·파일명 규칙을 따른다. 성공 응답의 `X-File-Id`는 실제 내려준 동결 기본 발주 파일의 불투명 ID이며 현재 판매자·차수·다운로드 감사 기록에 결박된다. 화면은 이 헤더 값을 후속 직접 전달 표시의 `downloadFileId`로 사용하고 파일명·저장 경로 또는 `Batch.previewFileId`에서 추정하지 않는다. 다운로드만으로는 상태가 전이되지 않는다. 서버는 후속 POST에서 현재 소유권과 같은 차수·동결 파일의 다운로드 감사 근거를 다시 확인한다. 활성 거래 연결이 없는 미가입 거래처에 직접 보낸 판매자는 동일 판매자·차수·동결 파일의 다운로드 감사 기록을 서버가 확인한 뒤 manual_file 전달 표시를 하고 전달실패에서 전달됨(판매자 직접)으로 전이한다(TRN-PO-17); 이후 기존 확인완료 경계를 유지한다(SCN-PO-07). 특정 파일 포맷은 확정하지 않는다. |
| 상품·수불 조회 | GET `.../supply-products`; GET `/sales-options/{optionId}/inventory`, `/sales-options/{optionId}/inventory-ledger` | 상품·옵션을 보존한다. 미확인 수량은 null이고 BR-020·021의 네 상태와 수불 규칙을 표현한다. 저장 계약 수렴 전 구현 승인하지 않는다. |

`...`는 `/trade-connections/{connectionId}`를 뜻한다. 초대 최초 수락의 멱등 범위는 발급 판매자·초대·수락 사용자·operation·키다. 거래 명령은 호출자 소유 거래 receipt에서 불변 연결 ID와 인증된 판매자·행위자·operation·키에 묶고 서로 다른 연결의 같은 키는 독립이다. 활성 연결에서 같은 연결·키의 다른 지문은 409이고 지문은 대상·입력·최초 판·검증된 업로드 ID를 포함한다. 비거래 receipt 범위는 유지한다. 회수 명령 자체의 정당한 동일 요청은 현재 자격을 확인한 뒤 204만 재생하고 업무자료를 열지 않는다. 타 테넌트·알 수 없는 대상은 먼저 404로 가리고, 현재 인증된 자기 연결의 회수 뒤 업무 요청은 원칙적으로 409 `TRADE_CONNECTION_REVOKED`·`retryable=false`다. 현재 인증·자기 연결과 권한, 원 호출자, 같은 불변 연결·operation·멱등키·지문 및 회수 전 자기 성공 receipt가 모두 입증된 동일 쓰기 재시도만 409 `TRADE_CONNECTION_REVOKED_AFTER_EFFECT`·`retryable=false`다. 타 테넌트·알 수 없는 연결·다른 연결은 404로 가린다. 현재 권한을 확인한 회수된 자기 연결에서는 원 호출자·키·지문이 다르거나 접수가 없고 미완료 또는 회수 후 완료된 경우 일반 회수 거절 409로 처리한다. 두 409는 회수된 업무 본문을 반환하지 않는다. 특례 응답 본문은 공용 필수 오류 필드만 포함하고 접수 식별자·시각·업무 본문은 본문과 헤더 어디에도 넣지 않는다. 같은 인증·권한·근거의 동일 재시도는 같은 오류 응답이다. 호출자는 일반 회수 거절을 “연결이 해제되어 처리할 수 없음”, 완료 특례를 “처리는 끝났지만 연결이 끊겨 결과를 볼 수 없음”으로 구분해 종료한다. 어느 경우에도 자동 재시도하거나 회수된 업무 자료를 다시 조회하지 않는다. 비밀과 토큰은 지문·로그·receipt에 보관하지 않는다. 대표 권한·세션·연결 회수와 거래 쓰기는 효과 직전에 직렬화한다. 파일과 receipt는 URL을 알고 있어도 현 연결과 발주 귀속을 증명하지 못하면 주지 않는다. 업로드 바이트 수신·격리·검사와 업무 귀속은 구분한다. 수신·검사 완료와 현재 연결·대상 재검증 뒤에만 201 `TradeFile`을 반환하며, 실패·미완료 때는 성공이나 첨부된 파일로 표현하지 않는다. `TradeFile.state`의 `attached`/`withdrawn`은 업무 귀속 상태이며 저장·검사 진행 상태가 아니다. 구매 측이 시스템 생성한 `order_file`은 같은 연결에 게시된 차수에서 양측이 열람하고, 공급 측 `tracking_import`는 공급 측만 업로드·열람하며, 공급 측 `claim_attachment`는 귀속된 클레임에 첨부해 양측이 열람한다. 상대 파일은 제공 승인 시 현재 연결·목적·방향·귀속·가림·만료를 검사하고 제공 허가 사실을 기록한다. 바이트 제공을 시작하기 직전에 현재 연결·파일 귀속 상태 attached·목적·방향·가림·만료와 허가의 단회 사용 가능 여부를 다시 보호해 확인하고 withdrawn은 거절하며 허가 하나를 전송 시작 한 번에만 소비한다. 연결 회수가 먼저 확정되면 미사용 허가가 무효화돼 전송을 시작하지 못하고, 전송 시작 인가가 먼저 확정되면 그 허가로 인가된 전송 한 건만 진행할 수 있다. 만료·회수·소비된 허가는 다시 사용하지 못한다. 제공 승인 감사 행은 허가 사실만 뜻하며 전송 완료나 수신자 읽음의 증거가 아니다. 이미 전송된 바이트를 회수할 수 있다고 주장하지 않으며 허가 수명 값은 미정이다.

이는 경로 제거와 응답·인가 의미의 **호환성 파괴 변경**이다. 구 포털·카카오 공유 웹/실행기 호출, 포털 파일 및 송장 import, 계약 mock과 구 타입 소비자는 구현 전 별도 전환이 필요하다. 이전 본문에서 설명한 단발 포털·카카오 공유는 역사 기록이며 활성 명세가 아니다. 수불·공급 상품 쓰기의 구체 wire는 OpenAPI를 따른다. 실제 서버·DB·화면이 동작한다는 증거는 이 문서에 없다.

### DB 교차 검토 대응표

| API 불변식 | T277-106·107에 확인할 저장·경합 조건 |
| --- | --- |
| 판매자·대표·세션 | R179 판매자당 대표 1명, 기기별 세션, 매 탭의 현재 판매자·대상 귀속 검사 및 회수와 쓰기 직렬화 |
| 초대와 불변 연결 | 토큰·코드 보호, 만료·소비·회수 경합, 초대 단위 최초 수락 멱등, 새 연결 ID, 만료·시도 수치 근거 |
| 게시 후 가시성 | 연결·발주 게시 귀속과 이전 연결 배제, 상대 이력 보존과 즉시 권한 차단 |
| 거래 쓰기·receipt | R178: 연결별 receipt의 같은 키 독립, 초대 수락 전용 범위, 현재 인가 뒤 CAS 전에 재생, 회수 명령은 204만 재생 |
| 파일과 엑셀 | 수신·격리·검사와 업무 귀속, 다운로드 직전 재인가·감사 범위, 행별 효과·결과·receipt 원자성 및 성공 행 재실행 차단 |
| 수불 | R180 직배송은 B 차감/복원, 입고형은 B 출고와 A 입고; 배수 읽기는 구매 측 끝 기준, 쓰기 주체·변경 명령은 대기. 판매 옵션과 원장·현재고 일관성, 같은 효과 재생·다른 양품 수량 409·양품 0의 처리 결과, opening/reversal API kind와 DB kind 대응, initial/retain/count 재개 경합; R183 회수 전 완료 최소 오류 및 파일 허가의 단회 사용·회수 순서를 병합 DB bf122ad와 대조 |

## BR-020 수불 및 BR-021 공급 상품

기준 기획은 [BR-020](../SERVICE_SPEC.md#BR-020)과 [BR-021](../SERVICE_SPEC.md#BR-021), R175·R180이다. 재고 관리 상태는 최초 미입력·활성 추적·관리 끔·재확인 대기를 구별하며, 미입력과 재확인 대기에는 차감·복원·알림·추천을 멈춘다. 재고 수량은 개 단위 정수이며 최초 기초 수량 입력 전 null이다. 입고는 양의 정수, 실사 조정은 0이 아닌 정수 변화량 또는 0 이상 목표 잔액이다. 공급자 송장 접수만으로 차감하지 않으며 실제 송장 확정·발송 처리 완료에 주문 수량을 한 번 차감하고 음수도 보존하며 재고 불일치 알림을 남긴다. 발주 전 주문만으로는 차감하지 않는다. 관리를 끄면 이력을 유지하면서 자동 차감·복원·알림을 중단하고, 재개는 기존 잔액 유지 확인 또는 0 이상 새 실사 수량 확인 뒤다.

취소는 차감 후 미출고가 확정된 수량만 복원한다. 반품 회수 완료만으로 복원하지 않으며 출고 주체가 확인·확정한 양품 수량만 복원한다. 양품 0도 원장 행 없이 클레임 줄의 처리 결과를 남기며 같은 효과는 재생하고 다른 양품 수량은 409 충돌이다. 출고 주체의 회수 완료가 서버에서 확인된 경우에만 확정하며 B2B 회수 완료를 기록하는 명령과 증거가 승인되기 전에는 B2B 반품 복원 명령을 거절한다. 취소 미출고 확정의 사실 원천이 정해지기 전에도 취소 복원 효과를 만들지 않는다. `recordReturnHandling`이나 `replyTradeClaim` 자유 텍스트를 회수 완료 근거로 쓰지 않는다. 권한 있는 출고 주체가 서버에 기록한 회수 완료 사건과 현재 클레임 줄·원 출고의 귀속을 함께 검증하고 클레임 줄당 한 번을 복원 경계로 둔다. 요청의 `claimId`·`claimLineId`·`shipmentId`·`returnCollectionEventId`·`goodQuantity`는 현재 귀속과 서버가 클레임 줄에서 직접 찾은 회수 완료 사건·원 출고에 대조한다. 서버 발급 사건 참조가 요청에 포함돼도 클라이언트가 멱등 근거를 정하지 않는다. 누적 복원은 원 출고 수량을 넘지 않으며 현재 인가 뒤 신규 CAS 전에 정당한 동일 요청의 재생 여부를 확인한다. 복원 상한·FK·다른 제약 실패는 성공으로 바꾸지 않는다. 사용자 기대 재고 판 충돌만 412 `VERSION_CONFLICT`이며 일반 DB 직렬화 실패 및 재시도와 구분한다. 원장 각 행은 부호 있는 `quantity`와 적용 후 `balanceAfter`, 호출 판매자 범위의 `sourceType`·`sourceId`를 함께 제공한다. 수동 또는 재개 행은 유형을 유지하고 원천 객체가 없으므로 `sourceId=null`이며 상대 테넌트 ID는 반환하지 않는다. 설정한 안전재고는 0 이상 정수이며 미설정이면 안전재고 부족 알림이 꺼진다. 재고가 0 이하이면 품절, 0 초과이고 양의 안전재고 이하면 부족이다. 추천 수량은 표시 전용 `max(기준 목표 - 현재고 - 미입고 진행 발주, 0)`이며 기준 목표는 설정한 목표 또는 안전재고 두 배다. 관리 끔·기초 미설정은 품절·안전재고 판단 및 추천에서 제외한다. 품절·부족에서 추천이 0이면 진행 발주 수량을 함께 표시한다. 미입고 진행 발주 수량 또는 산식 필수 입력을 확인할 수 없으면 0으로 대입하지 않고 추천을 null로 둔다. 소유자에게 재고 판정(정상·안전재고 부족·품절·미확인)을 함께 제공한다.

**R180 직배송·입고형 수불 경계.** A가 B에 발주하고 B가 최종 구매자에게 직접 보내는 직배송은 B의 실제 출고 확정 때 B 원장만 차감한다. A가 같은 옵션의 재고 관리를 켰더라도 그 직배송 줄은 A 원장을 차감하지 않으며, 취소·반품 복원은 B의 해당 원 출고에만 연결한다. 예외적으로 재판매품이 A 창고로 회수되어 재입고되면 A의 일반 수동 입고로 별도 기록한다. 입고형 발주에서는 B가 실제 출고할 때 B 원장을 차감하고 A가 자기 창고 입고를 확인할 때 A 원장을 증가한다. 송장 접수는 어느 쪽에서도 출고 차감 사건이 아니다. 실제 복원은 기존의 승인된 취소·회수 완료 사실 선행 조건이 충족되기 전에는 열지 않는다. 회수 전에 게시된 줄의 실제 출고 확정이라는 시스템 사실은 회수 후에도 B 원장에 기록하되, 거래 상대의 회수 후 업무 API 접근은 허용하지 않는다. 입고형의 A 입고 확인 명령은 기획·저장 원천이 정해지기 전까지 열지 않는다.

**R180 판매 옵션 간 배수와 게시 스냅샷.** 단일 A 판매 옵션 1개에 B 공급 옵션 `k`개를 연결하며 `k`는 1 이상 정수이고 기본값은 1이다. A 주문 수량 2개·배수 3이면 발주 게시에서 B 수량 6개를 한 번 산출한다. 게시 시 원 A 수량·적용 배수·환산 B 수량을 줄 근거로 고정하고, 이후 B 수신·송장/출고·부분 취소/반품 복원은 그 B 단위를 소비한다. 배수 변경은 기존 게시 줄에 소급하지 않으며 후속 처리에서 원 A 수량을 다시 읽거나 배수를 다시 곱하지 않는다. B의 정확한 창고 재고·원가·다른 거래처 데이터는 이 근거 때문에 공개하지 않는다. `SupplyProductLink.quantityMultiplier`는 현재 연결에서 구매 측이 권한을 갖고 구매 측 끝이 있을 때만 1 이상 정수이고 공급 측 B나 구매 측 끝이 아직 없으면 null이며 미연결 제안이나 과거 게시 줄을 1로 임의 보충하지 않는다. 배수의 입력·쓰기 주체·변경 명령은 별도 수렴 전까지 공개하지 않는다. 승인 뒤 배수 변경은 BR-007·BR-021 재확인 근거와 기존 명령의 지원 범위를 교차 검토하며 별도 자동 경로를 열지 않는다.

활성 거래에서 공급 측이 자기 옵션을 제안하고 구매 측이 자기 옵션에 연결해 승인하거나 반대 방향으로 제안·수락한다. 제안과 승인은 각각 호출자가 소유한 옵션만 제출하고 상대 옵션은 연결 범위의 제안 참조로 이어받는다. 목록은 제안·연결·재확인 필요·해제를 구별하며 제안과 해제 상태에는 공유 재고를 반환하지 않는다. 상대 내부 상품·옵션 ID와 정확 재고·전체 원가·타 거래처 데이터는 노출하지 않는다. `otherOptionReference`는 같은 연결의 상대 공급/구매 끝 행의 공개 참조이며 상대 내부 옵션 키가 아니다. 아직 상대 끝이 없으면 null이다. 양측 승인 전에는 발주·공유하지 않는다. 규격·구성의 오발주 위험 변경은 구매 측 재확인 전 자동 발주를 막고, 공급가 변경은 이미 게시·확정된 발주에 소급하지 않는다. 양측 모두 개별 연결을 해제할 수 있고 상대에게 해제 사실·시각을 알리며 이후 자동 발주를 중단한다. 거래 연결 자체가 유효하면 해제 전 발주·송장·클레임은 각자 보존한다.

상대에게 정확한 재고 수량·전체 원가·다른 거래처 단가는 내보내지 않고 `available`, `low_stock`, `out_of_stock`, `unknown` 네 상태만 공유한다. 관리 켬은 수동 품절 또는 현재고 0 이하이면 품절, 양의 안전재고 이하의 양수면 부족, 나머지 양수는 가능이다. 관리 끔은 수동 품절이 아니면 가능이다. 기초 미입력·재개 재확인 전·공급 연결 재확인 필요는 확인 불가이며, 일반 확인 불가만으로 자동 발주를 임의 중단하지 않는다. 품절·재확인 필요·해제는 각각 기획의 중단 규칙을 따른다. 화면 공유 상태와 발주 차단 판단은 그 시점의 B 원천을 읽어 계산하며 품절 예외·사건 전파는 별도다. 이 전파에 근거 없는 시간 상한을 두지 않는다. 실제 알림·자동화는 T277-105 후속이다.

수불은 GET `/sales-options/{optionId}/inventory` 및 `/inventory-ledger`, PUT `/inventory/settings`, POST `/inventory/activate`, `/deactivate`, `/receipts`, `/adjustments`, `/return-restorations`에서 같은 옵션 범위·판·멱등을 쓴다. 공급 상품은 GET/POST `/trade-connections/{connectionId}/supply-products`, POST `.../{linkId}/approve`, `/reconfirm`, `/unlink`를 쓴다. 요청과 응답의 필수 필드·오류는 OpenAPI를 따른다. 출고 차감 및 취소 복원은 확정 사건에 의해 원자적으로 일어나며 별도 클라이언트 수동 차감 API로 대체하지 않는다.

## DB 교차 검토

[병합 DB a23779b](https://github.com/tom783/sellerOrder/blob/a23779b7de68547a5c1035d5511730f874e7c39f/docs/contracts/DB.md#L2475-L2486)의 회수 뒤 두 내부 진단 및 R184 오류 조건을 대조했다. 회수 전 완료의 외부 응답은 DB 진단이 제안한 receipt 참조·시각을 노출하지 않고 공용 최소 오류만 제공한다. [파일 제공 허가](https://github.com/tom783/sellerOrder/blob/bf122ad637586be07219f24c832c24041a970756/docs/contracts/DB.md#L2541-L2568)는 단회 사용과 회수·시작 인가의 순서만 API 의미로 반영한다. DB T277-106/107에는 판매자당 대표와 현재 세션, 초대 소비/회수 경합, 불변 거래 연결 및 게시 귀속, 연결 범위 권한과 receipt, 엑셀 행·파일 귀속, 판매 옵션별 잔액/원장 및 사건 중복 방지, R180 배수 쓰기·투영과 게시 스냅샷을 같은 계약 판으로 대조할 것을 요청한다. 이전 PR #115의 공급사 조직·멤버십·전용 쿠키와 저장 모델은 근거로 승계하지 않는다. 실제 인가·경합 구현 검증 및 배포 승인은 별도다.

핵심 가치 점검: 상품과 판매 옵션을 발주·송장·재고의 기준으로 보존하고 일괄 작업 결과도 상품별로 추적한다. 알 수 없는 재고를 0으로 단정하지 않는다.

---

# 기존 공통 계약과 과거 판의 검토 이력

> 작업 T277-88 · API 판 `0.1.0-draft.14` · **R163 일반 상품 cursor 보강, 공동 구현·독립 검수는 별도**
> R163 후속: 일반 listProducts는 최초 표시 집계·asOf를 독립 snapshot에 고정하고 최초900초/만료 판별24시간을 적용한다. homeFilter/homeSnapshot의 현재 표시 읽기와 구별한다. 근거와 실제 검증은 [공동 PR #103](https://github.com/tom783/sellerOrder/pull/103)·[공급자 기록](../verification/T277-88-read-provider.md)을 따른다.
> R153 후속: SCR-05 snapshot·token의 독립 보존은 §16·17과 [후속 검증 기록](../verification/T277-90-scr05-snapshot-contract.md)을 따른다. 이 계약 PR을 먼저 병합하고 DB #101을 그 뒤에 병합한다.
> 2026-12-19 · R145/R146 연결 read/job 범위·R141 보정 및 R146/R147 홈/판매 스냅샷 경계는 §17과 [현재 검증 기록](../verification/T277-90-home-task-target-scope.md)을 따른다. DEC-039 홈 거르기와 R139 BR-018 기본 홈 상품별 판매 금액·공급가 차감 읽기는 §17. R138 기획94 병합6639f08·R139 원장 결정을 소비하고 기존 기본 상품/홈·Dashboard.counts·Revenue 의미를 보존한다. 현재 [R139 포함 검증 기록](../verification/T277-85-home-product-sales.md)과 같은 PR head의 원격 CI를 대조한다. 이전 DEC-038/표시줄 §16·PR83 검증과 그룹 writer T277-79·공급처 양식 개방 조건은 유지한다.

## 1. 근거·판·범위

착수 때 원래 체크아웃과 전용 작업 공간 HEAD는 `f11711bb02daea0b95b93202c844e5a8c654d3f9`였다. 개발 총괄 R17의 후속 지정에 따라 `a3f702f` → `4a34b82` → **`0e01ff7`**의 지정 원본을 `git show`와 커밋 간 diff로 재대조했다. 작업 공간의 git 베이스는 f11711b 그대로이며, 아래 계약 내용은 지정 r7에서 읽었다. 원래 체크아웃·기획·동료 계약을 수정하지 않았다. 이 문단은 draft.2의 착수 기록이다.

원본은 `PROJECT.md`, `wiki/index.md`, `docs/CORE_VALUE.md`, `docs/FUNCTIONAL.md`, `docs/SERVICE_SPEC.md` 0~6절·부록 A~D, `docs/planning/index.json`, ADR-0001·0003·0004, 연구 `TOSS_AND_PRODUCT_SYNC.md`·`CHANNEL_INTEGRATION.md`다. 상태·전이 ID는 지정 커밋의 planning을 사용하고, r7 본문의 보강(기간·공급가·준비 수·직전 재조회 실패 선택·단일 공급처 세트·회수 링크)을 함께 적용했다. FUNCTIONAL의 남은 제안/미정 요약은 더 구체적인 r7 본문·확정 DEC로 판정했다. AI는 ADR-0004가 이전 ADR의 원격 MCP·API 키 선택안을 대체한다.

토스쇼핑만 판매처 커넥터로 연다(DEC-001). 직접 입력·범용 엑셀·SNS는 `sales_sources`의 접수 경로이며 외부 API 판매처로 승격하지 않는다. 클레임 승인·거부·판매 취소·교환 재배송 쓰기는 판매자가 판매처에서 한다(DEC-014). sellerOrder는 조회·동기화·사실 기록만 한다. 상품 등록·가격 수정, 직원 초대·역할 편집, 마진/정산 및 환불 계산은 이 계약 범위 밖이다. 재고는 BR-020으로 1단계에 포함되며 판매자 화면은 PC와 휴대폰을 지원한다.

기획의 확정 규칙과 **기술 수렴 제안**을 구분한다. API 경로·필드 형식은 이 초안의 제안 계약이며, `KG-*`가 붙은 저장/인증/수명 세부는 구현 승인 전 해소한다. YAML의 `x-known-gaps`, `x-db-source`, `x-db-status`, `x-state-transitions`, `x-screen-ids`, `x-fr-ids`가 동일 정보를 기계 판독 형태로 제공한다. T277-08 당시에는 구현·타입/클라이언트 생성·mock·운영 계정/실데이터·커밋/push/PR을 수행하지 않았다.

T277-08은 TECH_REVIEW §2·3과 TECH_SPEC §1-5~1-8을 따른다. 기획은 기존 r7에 BR-016 보강 `1dfd8ea` 및 SCR-11 보강 `ef00bb7`을 적용했다. TECH_REVIEW C-01·C-06~09를 반영한 이 판에서는 계약으로만 존재하던 실행기·AI JSON 필드를 camelCase로 통일하고, 실행기 신호를 축소했다. draft.2의 필드명과 신호 값은 새 생성 타입·계약 mock에서 교체한다. [TECH_REVIEW](../tech/TECH_REVIEW.md) · [TECH_SPEC](../tech/TECH_SPEC.md)

### T277-18 현재 입력·호환성

기준은 2026-12-14 최종 확인한 `origin/main` **`61b82d2645371181517ad022b7b3dafad4dab32b`**다. 사전 검토 기준 `982de666a3dab4eadb1359fc77346ab7619ed9f0`와 비교하면 API draft.3/OpenAPI는 동일하고 DB draft.6에는 PR #14의 §10.5 제한 인수·실제 개방 차단이 추가됐다. 기획 PR #19·#22·#23·#24와 보관 DB PR #14의 병합 커밋이 모두 이 main에 포함됨을 확인했다. 로컬 시험 포털 본인 확인(PR #18)·인프라/CI와 비밀 경계(PR #20)·F-1(PR #21)도 읽었다. 계약 범위는 GAP-10 공개 선택 목록/제출, G11-A~D 가입·재동의·종료, GAP-12 공급가 비움과 R42/R43의 G09-A·B·C·H·I 및 R45·R46·R47/R48①의 enqueue 읽기 상한·수집 지연·담당중 자동해소다. T277-08의 r7 문자열만으로 내용판을 식별하지 않고 아래 실제 병합 판·소스 커밋·파일 해시를 고정한다.

| 입력 | 실제 판·소스 | 적용/검토 경계 |
| --- | --- | --- |
| 현재 main 기획 | SERVICE_SPEC·planning `61b82d2645371181517ad022b7b3dafad4dab32b` · r7 문자열 유지 | R38/R44 및 PR23/24 통합. 로컬 기간 공개 구매자 링크를 열지 않는 정책 유지. 공개 DTO 교정으로 신규 노출을 허가하지 않음 |
| R38 기획 | [PR #19](https://github.com/tom783/sellerOrder/pull/19) 병합 `b4ed7ae0a58c6b3aa95292a8df0574c9f0e010ab` · BR-018·TRN-PRD-11·SCR-11·DEC-035 | **MERGED·지정 main 포함**. 과거 원문 head d76072f와 위키 추가 head 022d23b는 역사 입력이며 최종 규범은 실제 병합 판. r7·BR-018판1 문자열은 유지돼 내용 해시로 구별 |
| DB | [DB draft.6](DB.md) · 마지막 변경 `e1c0d49e6b50d75f341f7e40f776764d2f08dd26` · SHA-256 `61d83759eafddc811fe70c491e8b102742ad636c0c1def1c32f583166bbec344` | §3.5·6.1·6.5·6.6·10.5·11.2.2-e·11.3 GAP-10~12. R39는 API 표현 **조건부 동의**, 현 DDL 충분 판정 아님 |
| 보관 물리 후속 | [PR #14](https://github.com/tom783/sellerOrder/pull/14) 병합 `ed72fdef7e1e931ad4e5dfefacd13bdc01add6b6` · T277-26 | DB §10.5의 제한 primitive·불명 경로 차단만 인수. 계정 전체 파기/공유 분리·원장 증거 종료(T277-27), G11 및 T277-34/35/36 구현 완료가 아님 |
| 첫 스키마 | [PR #6](https://github.com/tom783/sellerOrder/pull/6) 병합 `69c927cd085e07862e12638eabb224779e4d9c07` · R39 고정 관찰 main `178e9f367693c0603c8e20477b83419b06159d8f` | 현재 스키마/마이그레이션은 읽기만. 재동의·공개 선택 원본·비움 이력 지원을 가정하지 않음 |
| 기존 API | draft.3 소스 `84f88f478012755bab360800d19ab1f21f25e23a` | API-KG-09와 DB GAP-10~12의 차이를 본 판에서 교정. T277-08의 검증은 아래 역사 기록이며 현재 실행 검증으로 재사용하지 않음 |
| R42/R43 저장 초안/답 | [70dd826의 §§3·7](https://github.com/tom783/sellerOrder/blob/70dd826fba151a9f68ce86d5fc51c0a52ecb72a6/docs/db/T277-17-g09-convergence.md) · 문서 SHA `2f422c7ba4f0fa7dadab376127180174301be44fe9d99d1a0dc049a90423a9ca` | 초안 자체는 미정 표시가 남은 당시 문서다. R42 조건부 승인·R43 API/BE 답으로 수용한 A·B·C·H·I만 반영, 저장 구현은 T277-17 선행 |
| R44 기획 | [PR #22](https://github.com/tom783/sellerOrder/pull/22) 병합 `61b82d2645371181517ad022b7b3dafad4dab32b` · SCR-04·DEC-009·010 | **MERGED·지정 main 포함**. 일정 첫 제안·연결별 신규 기본값·공급사 확인30~1440분/null120분을 적용. 기존 값 추정 이관 없음 |
| R45~R48 기술/기획 | R45 개발 총괄 결정·[PR #23](https://github.com/tom783/sellerOrder/pull/23) 병합 `52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5`·[PR #24](https://github.com/tom783/sellerOrder/pull/24) 병합 `ef070c7679d1a994a770fb60d19a980696784570` | enqueue 불변 상한30/15/60분, 승인된 만료 종결·수집 지연·담당중 자동해소. TECH_SPEC §1-5만 동기화. DB catalog/F-2 실제 구현·시험은 후속 |


호환성: `OrderForm.lines`의 IntakeLine→OrderFormListing, `PublicForm.options`의 listingId/공개 이름 필수화, 공개 제출 lines의 listingId+quantity 전용화는 생성 타입을 바꾸는 변경이다. publicUrl은 required nullable로 바꾸어 최초 발급과 정제 재생을 구별한다. 첫 가입204는 유지하고 기존 receipt 확인200·오류·security 대안을 추가한다. 재동의 경로·전용 문맥은 추가 계약이며 기존 signup을 재사용해 seller를 만들지 않는다. 공급가 null은 비움 동작으로 해석하되 저장 writer 개방은 선행 조건을 따른다.

직접 소비자를 최신 main에서 다시 검색했다. OpenAPI codegen/세 GAP의 기능 fixture/mock는 없지만 **PR #21 F-1**이 들어와 `packages/contracts/src/http.ts`(오류 registry·Problem), `packages/server/src/state-changes.ts`(따옴표 If-Match 파서·상태 CAS), `owner-api.ts`(지문의 if-match), `foundation.test.ts`·`test/foundation.integration.test.ts`·`test/http.contract.test.ts` 및 `apps/web/app/v1/[...path]/route.ts`가 실제 영향 소비자다. F-1은 MAX_SAFE_INTEGER 경계도 쓰기 증가 한계와 입력 허용을 구별해 대조해야 한다. **R50 수정 범위로 공용 오류 registry/Problem·서버 승인 오류 옵션·실제 계약 시험만 이 PR에서 동기화한다. 헤더 파서/지문과 나머지 기능 필드 타입·실행 경로는 draft.4 승인 뒤 해당 소비자 PR에서 맞춘다.** 그 전 새 계약 경로를 열지 않는다. CI의 Redocly·기획 읽기 검사는 실행한다. DB 생성 타입/제약 시험은 DB 소유이며 새 생성기를 추가하지 않는다.

위 T277-08 문단과 아래 동료 표는 **당시 입력 이력**이다. 그 뒤의 본문에서 새로 고친 세 GAP만 위 DB draft.6/R38/R39를 소비하며, 추가 지정한 A·B·C·H·I의 외부 계약만 교정하고 전체 G09 저장 구현(T277-17)·F-1/F-2·새 인프라 수렴을 완료로 주장하지 않는다.

### T277-38 입력·호환성·후속 인계 (R53/R52)

기준은 [PR #26](https://github.com/tom783/sellerOrder/pull/26) 병합 `f45d5d62a0105583c4fa93aabc37bb8c6fb49008`의 API/OpenAPI draft.4와 SERVICE_SPEC SCR-04·DEC-010, [DB 초안 `16fc8e8` §3-A~C](https://github.com/tom783/sellerOrder/blob/16fc8e8268a557c4a98f5dbfceeed6225d61ae1d/docs/db/T277-17-g09-convergence.md) 및 원장 R53/R52다. R53은 두 연결 DTO의 공통 root, 일정 전체 CAS·슬롯 순서, keyless web의 기존 worker 연락처 투영을 확정했다. R52의 구 ETag 설명 네 곳은 JSON 판 의미로 교정하며 기존 요청·응답 모델/상태 코드·검증/전이/멱등·재시도 규칙을 보존한다.

호환성은 기존 wire 필드·경로·인증 방식의 의미 명확화다. defaultTimes의 정규 HH:MM 검증은 후행 개행도 422로 거절한다. 연락처 전용 공개 endpoint/인증 헤더·키 배포 방식은 추가하지 않는다. OpenAPI codegen과 일정/공급처 기능 타입·mock·업무 라우트는 기준판에 없다. 기존 `packages/server/test/http.contract.test.ts`에서 실제 OpenAPI와 공용 오류 계약을 대조하며, 이 차이의 스키마·권한 경계 회귀를 같은 계약 시험에 추가한다. 기존 F-1 헤더 파서의 draft.4 전환은 별도 소비자 작업이다.

| 인계 대상 | 승인 계약을 소비한 뒤 실제로 검증할 항목 |
| --- | --- |
| T277-17 DB | `channel_connections.mutation_revision` 공유·실질 변경 전파/순수 관측 제외, `schedule_default_slots.position` 순서·1~24개/유일성, 공통 설정과 슬롯 전체 교체의 원자성·공통 root 단일 증분/no-op. 연락처 1:1·제한 권한·평문 event/receipt/outbox/log 미복제 |
| 연결 시험·해제 / 일정 GET·PUT BE·웹 | 시험 결과/해제 접수·완료로 전제가 바뀐 뒤 옛 행 판412, 순수 관측은 무증분. 공통 헤더 또는 연결 행 충돌 시 전체 rollback 후 연결·일정 재조회, 동시 쓰기/receipt 재생·현재 소속 재인가, 입력 위치→저장 position→GET/PUT 순서 보존, 정규 배열422·다음 창/예약 snapshot 보존 |
| 대표 Supplier 목록·생성·수정 BE·worker | 기존 비공개 resolve의 목적 제한 서비스 인증·현재 세션/대표·seller/supplier 재인가·ID 대응, 타 tenant/공개·포털·실행기 거절. 키/암호문/contact_ref의 web 미전달, 필수 투영 불가503·no-store·평문 log/trace/event/receipt/outbox/캐시 미복제, 재생 시 현재 권한으로 재투영 |

이 PR의 계약 시험은 저장 트랜잭션·실제 복호화/서비스 인증·실제 소비자 통합의 증거가 아니다. 개발 총괄이 검수·승인한 PR 판을 관련 DB/소비자 PR 전에 지정·인계한다. DB/worker 실행·키·인프라·기획 정책·공급가 T277-39 및 R40 직렬 순서는 이번 범위에 포함하지 않는다.

### T277-39 입력·호환성·후속 인계 (R38/R39/R50⑤)

착수 기준 `origin/main`은 [PR #29](https://github.com/tom783/sellerOrder/pull/29) 병합 `e98b253d1a7473da973f60f2aeb9c08e7357ab33`이며 전용 워크트리 HEAD와 같다. [PR #26](https://github.com/tom783/sellerOrder/pull/26) 병합 `f45d5d62a0105583c4fa93aabc37bb8c6fb49008`과 두 선행 병합이 모두 작업 기반의 조상임을 확인했다. draft.4→5의 연결 일정·연락처 계약을 유지하고 공급가만 구체화한다. 정책 원본은 [PR #19](https://github.com/tom783/sellerOrder/pull/19)의 BR-018·TRN-PRD-11/12, 저장 입력은 R39의 DB draft.6 지정 `982de666a3dab4eadb1359fc77346ab7619ed9f0`·GAP-12와 원장 T277-36이다. R50⑤의 응답 코드/형태는 아래 §11에서 확정한다.

기존 `200 SalesOption`·`SalesOption.supplyCost: SupplyCost`와 세 필드의 wire 형태를 유지한다. `SupplyCostVersion`은 같은 현재판/무기록 투영을 명명한 스키마이며 `SupplyCost`가 이를 함께 검증한다. 새 응답 envelope·이력 ID·valueState·독립 cost revision을 추가하지 않는다. 실제 기록·무기록의 의미를 구체화한 behavioral 계약이고 기존 0원·null 허용과 필수 필드를 보존한다. codegen/공급가 기능 타입·mock 생성기는 기준판에 없어 재생성 산출물은 없다. 기존 계약 시험 경로에 회귀를 추가하며 실제 라우트·DB·소비자는 바꾸지 않는다.

대표 대안은 실제 기록201/무변경204 또는 공급가 전용 DTO/envelope다. 둘 다 기존 PUT의 `200 SalesOption` 소비를 바꾸고 무변경 뒤 옵션 쓰기 판을 별도로 얻어야 하므로 기존 형태를 선택했다. 멱등 재생은 공통 서버 스타일의 현재 재인가→기존 결과 참조→CAS 순서를 따르며, 공급가 참조는 **원 접수 당시 판**으로 고정한다. 현재 권한으로 정제한다는 말이 이후 최신 공급가/옵션 판 재조회를 뜻하지 않는다. F-1의 구 If-Match 파서/지문 전환은 여전히 소비자 후속이며 이 계약 시험이 해당 전환을 실행한 것은 아니다.

T277-36에는 §11의 결과·실패·결제 경계 표와 OpenAPI `x-supply-cost-contract` 사례를 전달한다. R39의 최초0행·value/cleared 제약·최초판 UNIQUE·기존 행/금액/ID/FK·불변 이력, 최초 실제 값의 늦은 소급 책임을 유지한다. 옵션 잠금/CAS·동일 잠금 순서·서버 사건 시각/증가 경계·충돌 처리를 제한 쓰기 함수/guard와 공동 계약하고, 과거 cost_version_id를 최신으로 일괄 교체하지 않는다. 구 reader의 비NULL 가정을 전환한 뒤 새 writer를 연다. MAP-3는 승인 저장 계약 뒤 실제 HTTP/DB/웹에서 같은 사례와 원 결과 재생·최신 GET 분리를 검증한다. 저장·마이그레이션·정책의 새 의미는 이 PR에서 결정하지 않는다. 승인 문서 인계·리뷰 요청·병합·원장 완료는 조정자가 맡는다.

### T277-47 승인 입력·인계 범위

전용 워크트리 `T277-47-supplier-template-api`에서 원격 main `4fb633b56dc6db52c094d3bf06e51b3be12588fc`를 조회·인수했다. 기획 [PR #44](https://github.com/tom783/sellerOrder/pull/44) 병합 `1e7df5605e7b594bd48bfb9ace5286bac8a5eda6`와 [PR #49](https://github.com/tom783/sellerOrder/pull/49) 병합 `78619ca1e44305f80e814e6fdd1a8ac66d637ff3`가 실제 기반 조상이다. BR-019·DEC-036·BEH-FORM·SCR-04~06·SCN-FORM-01~07·SCN-PO-17/18을 소비한다. 날짜는 차수 날짜(KST)·시각 없음·네 형식·후보 저장 후 적용·문자 셀로 고정한다.

PR 개설 전 원격을 다시 조회하고 공통 쓰기 경계 후속 [PR #55](https://github.com/tom783/sellerOrder/pull/55) 병합 `7eaa146d62e1699119b9df3bd0eb97310c3468ee`까지 현재 워크트리에 인수했다. 기획/계약 원본의 변경은 없고 원본 체크아웃에는 쓰지 않았다.

DB 작업공간의 `git show`로 승인 `c1051c06bb927726e751b0f70eef3c7303328739` §2~6과 `dce4f4a672500638075ed17dc3f7b22f4e9d8c8d`의 draft.2·codec 판1 및 원장 R79 답 전문을 읽었다. R87의 PR #52·#49 병합 인수를 확인했으며 최초 초안 공개 시점에는 승인 초안 의미만 대조했다. 이후 실제 개발판 대조는 아래 추가 기록과 구별하고, 최종 확인도 같은 API head를 기준으로 한다. DB 원본·서버/파서/writer·화면·시각 작업·DR-016/T277-54는 수정하지 않는다. 12/14 시각 작업 보류를 API 계약 보류로 넓히지 않는다.

다음은 **이전 API24de887의 검증 이력**이다. R98/기획68 이후 현재 상태는 §15의 병합 기획/DB65ec764 대조이며 이전 V2 성공을 새 정책 최종 V2로 사용하지 않는다. 지정된 저장 비교 대상은 [DB 초안 PR #64](https://github.com/tom783/sellerOrder/pull/64)의 확인된 head `f45c2f8af20abefbdd413f544bfdda63df0274a5`다. [DB draft.12 §16](https://github.com/tom783/sellerOrder/blob/f45c2f8af20abefbdd413f544bfdda63df0274a5/docs/contracts/DB.md)·[runbook](https://github.com/tom783/sellerOrder/blob/f45c2f8af20abefbdd413f544bfdda63df0274a5/docs/db/T277-46-runbook.md)·새 migration `20261214160000_supplier_templates.sql`과 [최종 source JSON](https://github.com/tom783/sellerOrder/blob/f45c2f8af20abefbdd413f544bfdda63df0274a5/docs/db/evidence/T277-46-final-source.json)·[V2 JSON](https://github.com/tom783/sellerOrder/blob/f45c2f8af20abefbdd413f544bfdda63df0274a5/docs/db/evidence/T277-46-v2-01.json)을 직접 읽었다. clean source `d10c44d`에서 실제 격리 PG17.12 V2 --mutations 32명령 종료0·136파일 source·양식 변이5/5를 확인했고, 기존 API `0e89d55`의 codec/DTO·root 선잠금·생성/freeze/Job·직접 누락 근거·미선택/default/legacy/다중 구성 실패와 재대조해 의미 불일치0이다. API/DB PR은 조회 시점에 모두 초안이며 DB 독립 판정/병합·운영 적용은 이 증거와 구별한다. 이후 PR 재조회에서 공백 보강 head `802aac3f9898e02630291a40e6544288cbaeeed4`를 확인해 [새 최종 source](https://github.com/tom783/sellerOrder/blob/802aac3f9898e02630291a40e6544288cbaeeed4/docs/db/evidence/T277-46-final-source-v2-02.json)·[V2-02](https://github.com/tom783/sellerOrder/blob/802aac3f9898e02630291a40e6544288cbaeeed4/docs/db/evidence/T277-46-v2-02.json)도317개 확인으로 별도 대조했다. clean source `ec21ba3`에서32명령·136파일·양식 변이5/5가 다시 성공했으며 전체 V2는2회, 코드 교정에 따른 재실행은1회다. 새 migration hash는 `68db950f8e0b74c3aa5a38495c56cff99511880cf7d6a0917ff9cce7581144e7`로 첫 판과 구별한다. API의 기존 고정값/품목명 공백 거부·DTO 의미는 그대로이며 최신판 대조도 불일치0이다.

기존 operationId·공통 오류/권한/헤더·SupplyCost wire를 유지한다. 새 operation과 DTO의 추가, `supplier_template` 원본 자산 업로드 종료 및 공급처 자산 참조 쓰기 제한은 소비자 전환이 필요한 계약 변경이다. 엄격한 구 응답 검증기·실행기와 새 writer는 함께 개방하지 않고 지원판 확인 후 전환한다. 생성 타입/클라이언트·양식 mock 생성기는 기준 저장소에 없어 재생성 산출물은 없고, 기존 공통 타입과 계약 시험을 실행해 영향 범위를 확인한다.

### 동료 계약 교환 판

| 상대 | 읽은 절대경로·판 | 관찰 SHA-256·판정 |
| --- | --- | --- |
| DB R15/R26 | /Users/hellground/dev/sellerOrder/docs/contracts/DB.md · 0.1.0-draft.2 | 53e69f7b77ade276a3fe03b36dd25cd28619ce805fdd9d1e2acca9bd7edd1985 · §3·4·6·9·11.1 대조, DDL 실행 전 설계 |
| 인프라 R16 | /Users/hellground/dev/sellerOrder/docs/contracts/INFRA.md · INFRA-draft-3 | 03a713a2cacf7fc745d409b247751e98a8e40f5b70430e5885eea096834988c7 · §2-2·3·4·5·6-3·9·12, 구축/실측 전 |
| 기술 | [TECH_SPEC 0.2.0-p2](../tech/TECH_SPEC.md) · [TECH_REVIEW 1.0-p2](../tech/TECH_REVIEW.md) | TECH_REVIEW §2·3, TECH_SPEC §1-5~8·3-2~4를 대조했다. |

R17 즉시 권한 지시도 반영했다: 판매자당 대표 한 계정·활성 실행기 한 대, 연결 해제/자격 변경/등록·교체·회수는 대표만. 이 내용은 현재 r7 BEH-DEVICE와 DB-OWNER로 재대조됐다. 회수는 새 선점을 먼저 막고 진행 쓰기 확인 및 DB 밖 원장 내구 기록까지 마친 뒤 완료한다.

## 2. 공통 전송·필드·오류 규칙

- 기준 경로 `/v1`, 같은 출처 HTTPS. 배포 주소는 미정이므로 YAML의 `.invalid` 주소는 자리표시다. 외부 판매처는 브라우저에서 직접 부르지 않는다.
- 경로/쿼리의 ID는 불투명 문자열이다. 외부 상품/주문/송장/전화/우편번호를 숫자로 바꿔 앞자리 0이나 정밀도를 잃지 않는다. 원 주문·상품주문은 `(seller, sales_source, 외부 ID)` 범위로 중복 방지한다.
- 시각은 RFC 3339 UTC `Z`, 표시·업무 날짜는 `Asia/Seoul`. 구간은 시작 포함·끝 미포함이다. 일반 목록은 cursor+limit(기본 50·최대 100, 기술 제안), 안정 tie-breaker `id`. cursor는 권한/필터/정렬/스냅샷에 묶인다. 잘못된 cursor 400, 보존 창 지난 cursor 410 후 목록 전체 재동기화. 배열의 빈 값은 정상이다.
- 명시하지 않은 null과 누락은 같지 않다. `required` 필드는 null 허용 스키마일 때만 null이다. 미상 금액은 null, 실제 0원은 0. 원 단위 정수·KRW, JSON 안전 정수 범위 ±9,007,199,254,740,991 이내다. 단가/합계 PoC 전 토스 금액을 추측하지 않는다.
- 서버는 요청의 알 수 없는 필드를 422로 거절한다. 외부 API의 새 필드는 어댑터가 수용하고 새 **상태 값**은 원문 보존·자동 진행 중지로 처리한다. 공개 응답의 새 enum/error는 클라이언트가 일반 미확인 상태로 표시하며 자동 쓰기를 재시도하지 않는다.
- 오류 매체는 `application/problem+json`: 필수 `type,title,status,code,traceId,retryable`; 선택 `detail,currentRevision,retryAfterSeconds,errors[],accountClosure`. accountClosure는 ACCOUNT_CLOSURE_PENDING에서만 필수이며 다른 code에는 금지한다. `errors[].path`는 JSON Pointer/행·열 위치다. 오류/로그에 PII·자격·원 파일 내용을 넣지 않는다. 429는 `Retry-After` 초를 보낸다. retryable은 전송 재요청 가능성이지 외부 쓰기 반복 허가가 아니다.
- 자원 최초 변경은 정규 `X-Expected-Revision: version` 또는 일괄 행 `expectedRevision`으로 CAS한다. 미제출 428, 오래된 버전 412 `VERSION_CONFLICT`. 같은 멱등 요청 재생은 버전 재검사보다 먼저 기존 접수 결과를 확인한다. 단 인증/권한/가림은 매 요청 다시 검사한다. createOrderForm은 원 capability를 저장하지 않아 재생201의 publicUrl=null이고, 동의 성공 receipt 확인200은 쿠키/CSRF 없는 비PII 결과만 반환한다. 합성 root mutation_revision은 T277-17 저장 선행이며 상태 version·전체 표상 ETag로 바꾸어 쓰지 않는다.

### 쓰기 판·합성 CAS·HTTP validator (R42/R43)

JSON `Revision`·행 expectedRevision·currentRevision은 **0~9007199254740991 정수**다. DB bigint는 BigInt로 이 범위를 먼저 확인한 뒤에만 Number로 바꾸고 초과/증분 고갈은 실패 처리한다. 감소·초기화·순환/정밀도 손실은 금지다. 단건 쓰기 전제는 따옴표 없는 정규10진 `X-Expected-Revision`, 배열은 행별 expectedRevision이다. 최초 전제 누락428·범위/형식400·판 충돌412, 재인가 뒤 동일 receipt 재생이 CAS보다 먼저다. `configureSupplierPlatform`도 supplier root 헤더로 통일해 기존 body expectedSupplierRevision은 제거한다.

독립 root mutation_revision은 상태 전이 version과 다르며 SUM/MAX/updated_at로 만들지 않는다. Product/SalesOption/Listing/OrderItem/Batch/PortalBatch/BatchLine/PortalLine/Supplier/Connection/플랫폼/일정 DTO의 revision은 아래 root를 투영하고 새 저장은 T277-17이 소유한다.

| root·DTO | 같은 transaction에서 판을 올리는 실질 변경 |
| --- | --- |
| 상품·옵션·판매 | 상품 기본 공급처/일정은 **실제 상속 옵션만** 전파. 옵션 SKU·수량·적용 슬롯/공급처·활성 mapping은 옵션과 그 판단에 의존하는 상품/판매 root 증가. listing 원문·가격·판매/매핑의 실제 변경도 반영 |
| 주문·PortalLine | 수량·결제/기한·수취인 수정/가림·활성 이행/송장·claim·배정. 활성 이행을 바꾸어도 원 order-item root/ID 유지 |
| 차수·PortalBatch·BatchLine | 포함/제외·배정/freeze·회신/잠금/송장·유효 전달 사실에 **공통 batch revision**. 포함↔제외 안정 줄 키=batchId+orderItemId. 미리보기 연결은 제외 |
| 공급처 | 연락처·확인분·플랫폼/계정 및 저장한 현재 양식판 변경은 공급처 root와 실제 의존 root로만 전파. 비영속 후보 편집/합성 미리보기/취소는 무증분(§14) |
| 연결·연결 일정 | `Connection.revision`과 `ConnectionScheduleSettings.revision`은 같은 `channel_connections.mutation_revision`. 선택 수집/해당 연결 order.ack·실제 구성/권한·계정/자격 세대·상태 변경을 함께 반영. 순수 시험 관측·heartbeat/관측시각은 제외 |
| 공통 일정 | `schedule_settings.mutation_revision`. defaultTimes의 시각/순서 또는 업무 창의 실질 변경만, 설정과 슬롯 전체 교체 transaction에서 한 번 증분. 공통 설정 불변인 동일 배열 재입력·연결 행만 변경하면 공통 판은 유지 |

전파 DAG/변경 열은 DB가 명시하며 순환/중복 증분을 막는다. 순수 읽기 집계·시간 경과·서명 URL·heartbeat/관측시각만의 변경은 판을 올리지 않는다. 현재 권한/가림/업무 진입 조건은 매 요청 따로 검사한다. 거래 회신은 현재 연결·귀속·행 판을 확인하고 차수 전송/전체 변경은 batch CAS다. 기존 포털 grant는 활성 경계가 아니다.

현재 GET은 동적 표상 전체를 보장하는 강한 ETag를 선언하지 않아 기존 ETag 헤더를 제거했다. **If-Match는 실제 강한 GET validator를 제공한 동일 표상에만** 사용할 수 있고 약한 ETag/생략·쓰기 root 숫자와 혼용하지 않는다. [RFC 9110 §13.1.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-13.1.1)의 strong 비교 요구를 적용한 API 규격 제안이다. `/v1` 실제 헤더 처리·타입/F-1 시험은 승인 뒤 소비자 PR에서 전환한다.

### 멱등·부분 성공·완료의 의미

판매자·공급사·실행기·가입/재동의 제한 주체가 보내는 상태 변경 요청에는 `Idempotency-Key` UUID가 필요하다. 카카오 로그인 콜백은 브라우저에 묶인 일회용 `state`, 연결 해제 웹훅은 수신 중복 억제와 확실히 배정된 연결의 동일 종료 처리로 중복을 막는다. 연결 해제에는 공급자 사건 ID가 없다. 사용자 행동당 한 번 생성해 네트워크 재요청/오프라인 재전송에 재사용한다. 서버 범위는 인증된 seller+actor/grant/device+operationId+키, 지문은 경로 대상·의미 쿼리·입력·최초 버전·검증된 업로드 ID다. 인증 토큰/추적 ID는 의미 지문에 넣지 않는다. 같은 키/같은 지문은 해당 operation의 정제 재생 규칙에 따른 상태 코드·결과 참조 또는 동일 commandId다. createOrderForm은 같은201/공개 URL null, 동의 첫 성공204의 receipt 확인은200/쿠키 없음이 예외다. 다른 지문은 409 `IDEMPOTENCY_KEY_REUSED`다. 권한이 회수되거나 개인정보가 가려진 뒤 옛 PII 응답 본문을 재생하지 않고 현재 권한으로 참조를 투영한다.

`command_receipts` 접수·현재 상태/CAS·업무 변경·후속 Job·`state_events`·`outbox_events`는 한 DB transaction(DB-TX-01)이다. 외부 HTTP 중 DB 잠금을 길게 유지하지 않는다. outbox는 적어도 한 번 전달될 수 있어 event/topic/수신자/업무 효과 ID로 중복을 억제한다. 미완료·외부 결과 미확인 명령을 TTL로 잊지 않는다. 종료 명령·오프라인 재전송·PC 재생의 정확 TTL은 KG-05/06이다.

`202 CommandReceipt`는 접수다. `Location: /v1/commands/{commandId}`와 `getCommand`, `getJob`, 대상 조회를 따른다. 거래 상대의 200 receipt는 **회신 접수**이며 발송 처리 완료가 아니다. 행/차수 간에는 부분 성공이며 각 엑셀 행의 송장 효과·결과·receipt는 함께 원자적으로 기록한다. 실패 행의 입력은 보존하고 성공 행을 재실행하지 않는다.

서로 다른 키로 같은 차수를 홈/상세/스케줄에서 눌러도 같은 차수 전송 효과만 만든다. 송장 효과는 `(fulfillment_id, shipment revision, operation kind)`를 유지하고 미반영 확인 재실행도 같은 업무 키에 attempt만 추가한다(DB-TX-05). 같은 송장번호가 다른 상품주문에 있으면 판매자 범위에서 택배사와 무관하게 멈춘다. 다른 판매자의 번호 존재는 노출하지 않는다. 활성 차수는 전송 뒤 아직 종료 안 된 배정도 포함해 상품주문당 0..1, freeze 뒤 포함 행 불변이다.

## 3. 인증·인가·테넌트 경계

| 호출자 | 인증·권한 | 거절/PII 경계 |
| --- | --- | --- |
| 대표 웹 | so_session Secure/HttpOnly/SameSite + 같은 출처 Origin + 쓰기 X-CSRF-Token. seller는 세션에서만. 역할은 대표 하나. | 가입을 마친 대표만 사용한다. 대표 아닌 주체 403 OWNER_REQUIRED, 타 테넌트 대상 404. 쿠키·토큰/자격 응답 캐시 no-store. |
| Mac 실행기 | 대표의 1회 10분 코드 → Mac 키체인 키쌍/공개키 귀속 → nonce 서명 → 단기 token. seller/device/key generation/recovery epoch/scopes를 매 요청 검사. | 기본 5분 토큰·nonce/갱신 수치는 제안. 최소 버전은 새 인수에 검사, 유효 진행/확인 임대 결과는 수신. 회수/만료/옛 epoch/세대 결과는 업무 반영 거절. 비밀번호·쿠키·AI 자격 없음. |
| 상대 거래처 판매자 | 공통 판매자 `so_session`과 쓰기 `X-CSRF-Token`. | 현재 판매자 세션·대표 권한·활성 연결·게시 대상 귀속을 확인한다. 공급사 전용 세션·쿠키는 사용하지 않는다. |
| 구매자 주문서 | 링크 fragment capability를 UI에서 제거한 뒤 Authorization bearer로 전송. form이 고른 상품/옵션만. | 결제/등록 권한 없음. 자기 제출 ID 접수만, 다른 제출 열람·판매자/공급사 API 접근 불가. |
| 재동의 제한 | so_reconsent + 같은 출처 Origin + X-Reconsent-CSRF-Token. 15분 절대 만료 제안. | 기존 user/seller에 묶인 활성 문서 읽기·필수 재동의만. 일반 seller 권한/가입·로그아웃 권한 없음, 새 seller 생성 없음. 저장은 T277-34 선행. |
| 가입 대기 | so_signup + 같은 출처 Origin + X-Signup-CSRF-Token. 발급+15분 절대 만료. | 첫 가입 제출과 활성 문서 읽기만. 성공 교체 뒤에는 원 만료/회수 전 source receipt 한정 확인, seller 일반 API·logoutSeller 불가. |
| 카카오 연결 해제 웹훅 | 공식 KakaoAK 대표 어드민 키와 app_id/user_id/referrer_type 검증. | 연결 해제 payload는 현재 연결 귀속 증거가 아님. 불명은 후보·대조/잠정 차단만, 탈퇴 시계 없음. |

복구 중 승인도 별도 경계다. DB 밖 제어 원장에 회수·가림·만료와 복구 epoch를 내구 기록하고 DB 반영과 둘 다 확인한 뒤 완료한다. 복구 뒤 옛 credential/lease 세대가 유효해지지 않게 매 요청 검증한다. 원장 불가·복구 중은 503 `CONTROL_LEDGER_UNAVAILABLE`/`SERVER_RECOVERY_IN_PROGRESS`, 옛 epoch는 403 `RECOVERY_EPOCH_MISMATCH`. 제어 원장의 원자성·장애 보상·runtime 서명 직렬화는 KG-02이며 실제 보장을 시험했다고 주장하지 않는다.

### 대표 카카오 로그인·가입·재동의·종료

| 호출 | 성공 | 검사 및 실패 |
| --- | --- | --- |
| startKakaoLogin | 302, 거래 쿠키 so_kakao_flow | OIDC state/nonce hash와 같은 거래, 서버 발급+10분 절대 만료 |
| completeKakaoLogin | 303, 작업 홈/가입/재동의 화면과 해당 쿠키 | code와 error 중 하나만, 일회 state·거래 쿠키·worker의 인가 코드 교환/ID 토큰 검증. 기존 seller 필수판 변경은 so_reconsent이며 일반 seller 권한 없음. 종료 중403 ACCOUNT_CLOSURE_PENDING, 귀속불명403 KAKAO_LINK_UNCONFIRMED |
| getConsentDocuments | 200 ConsentContext | 유효하고 미교체인 signup/재동의 문맥만. purpose·현재 세 문서·전용 CSRF·원 expiresAt, no-store. owner/getSession/교체 proof로 조회 불가 |
| submitSignupConsents | 최초204/쿠키, 기존 성공 receipt 확인200 ConsentReceiptResult/쿠키 없음 | security는 SignupSession+SignupCsrf 또는 SignupReplayProof+SignupCsrf 또는 SellerSession+SellerCsrf. 뒤 두 대안은 같은 user의 기존 receipt만 |
| submitReconsents | 최초204/기존 seller owner 쿠키, 기존 성공 receipt 확인200/쿠키 없음 | ReconsentSession+ReconsentCsrf 또는 ReconsentReplayProof+ReconsentCsrf 또는 SellerSession+SellerCsrf. 신규 전이는 첫 대안만, 기존 user/seller 유지 |
| logoutSeller | 204, 현재 so_session 만료 | 현재 유효 owner-only. signup/재동의 제한 문맥은 거절. 카카오 연결·기기 등록 유지 |
| requestAccountClosure | 202 AccountClosureReceipt, so_session 만료 | 현재 owner·CSRF·Origin·멱등키. 최초 유효 접수 시각 acceptedAt·purgeDueAt만, 완료/일반 명령 조회 권한 아님 |
| receiveKakaoUnlinkCallback | 3초 안200, 본문 없음 | 오류/대상 없음도200. 확실한 현재 연결만 동일 종료에 접수, 불명은 후보·대조와 잠정 차단만 |

카카오 프로필은 검증한 sub와 닉네임만 사용한다. worker가 인가 코드를 교환하고 ID 토큰 서명·iss·aud·exp·nonce를 검증한다. web은 같은 호스트의 인증된 web→worker 내부 요청으로 이를 맡기며 worker는 검증된 sub와 닉네임 두 값만 web에 전달한다. 인가 코드·토큰·관리자 키 원문을 브라우저 응답이나 로그에 넣지 않는다. 로그인 거래 쿠키와 가입 대기 so_signup 쿠키는 Secure·HttpOnly·SameSite=Lax를 쓴다. openid/profile_nickname 외 이메일·전화·사진 동의/저장은 없다. ID 토큰의 서명·iss·aud·exp·nonce를 확인하고 원 code/state/nonce/token·쿠키/CSRF를 로그/receipt/본문에 복제하지 않는다. [카카오 로그인 REST API](https://developers.kakao.com/docs/ko/kakaologin/rest-api) · [ID 토큰 검증](https://developers.kakao.com/docs/ko/kakaologin/utilize). 다음 10분/15분/12시간의 정확 TTL은 sellerOrder 기술 제안이며 카카오 제공 TTL이나 현 DDL 보장으로 간주하지 않는다. 절대 만료·정각 거절·회수 의미는 유지한다.

| 자격 | 절대 상한 | 만료·회수 의미 |
| --- | --- | --- |
| OIDC 거래와 쿠키 | 발급+10분 기술 제안, 두 상한 동일 | 잠금 뒤 fresh DB 시각>=expiresAt부터 만료. 한 번 소비, 실패/응답 유실 뒤 거래 복원 없이 새 OIDC |
| signup | 발급+15분 기술 제안 | 최초 가입 전용. 성공 후 일반 권한 소멸, 같은 source receipt proof만 원 만료/명시 회수 전 |
| 재동의 제한 문맥 | 발급+15분 제안 | 원래 기존 user/seller에 고정, 교체 뒤 동일 source receipt 확인 상한도 그대로. T277-34 저장 검토/구현 필요 |
| owner | 발급+12시간 기술 제안 | 활동·문서 조회·receipt 확인으로 연장 없음. 새 OIDC로만 새 세션 |

TTL은 접근권 종료다. session/receipt/OIDC의 FK·감사·미완료 이력을 TTL 정각에 삭제하지 않는다. 연결 종료·명시 회수는 원 TTL보다 먼저 모든 제한 proof를 막는다. user→현재 연결→세션/제한 문맥→receipt 순 잠금 뒤 DB 시각·최종 권한을 다시 검사한다. R39에서 현 DDL의 정확 TTL·불변 필드/로그아웃 §3.5 문구·최신 배포판 경쟁 방지 보강이 필요하다고 확인했으며 구현 완료가 아니다.

### 활성 문서·첫 가입·기존 receipt

`GET /auth/consents`는 배포 서버 원본의 현재 세 문서 snapshot(version/content/required)을 반환한다. terms/privacyPolicy는 필수, productUpdates는 선택이다. 본문과 판은 함께 불변이며 활성판 교체는 snapshot 단위다. DB의 consent 사건/receipt는 제출 당시 이력이고 활성 registry가 아니다. 약관·처리방침 본문 출시 전 오너 확인은 유지한다. 읽기와 제출 사이 판이 바뀌면409 CONSENT_VERSION_CONFLICT, 이 경로로 최신판을 읽고 새 사용자 행동의 새 키로 제출한다. 첫 가입은 세 판을 검증하고 productUpdatesAccepted 생략=false, 재동의는 두 필수판만 검증한다.

첫 가입 namespace는 user+submitSignupConsents+UUID다. 세 판/세 boolean(선택 생략=false)을 정규화해 digest로 묶고 seller 생성 전후에도 namespace를 바꾸지 않는다. 필수false는422 SIGNUP_CONSENT_REQUIRED이며 가입 미완료·세 agree/decline 사건과 rejected receipt만 저장한다. 버전 거절은 유효 동의 사건 없이 rejected receipt만 남긴다. 성공은 동의 사건·seller/owner 연결·signup 완료·owner 세션·signup 교체·receipt를 한 transaction에 commit하고 중간 오류는 rollback한다. 동의 시각은 서버 검증 수용 시각이며 클라이언트가 제출하지 않는다.

| 기존 receipt 재생 조건 | 응답·경계 |
| --- | --- |
| 같은 user·operation·UUID·digest, 유효 source signup 교체 proof 또는 같은 user 현재 owner | 성공은200 ConsentReceiptResult, Idempotency-Replayed:true. 현재 owner는 useCurrentSession, 교체 proof만 있으면 loginRequired. Set-Cookie/CSRF 복원·새 세션 발급 없음 |
| 기존 rejected / processing | rejected는 최초409/422 오류, processing은409 CONSENT_SUBMISSION_PENDING·동일 키로 상태 확인. 처리 중 새 seller/권한 발급 없음 |
| 같은 UUID 다른 digest | 409 IDEMPOTENCY_KEY_REUSED, 교체 proof/owner에도 같은 검사 |
| 교체 proof/owner의 새 UUID 또는 source/주체 불일치 | 403 CONSENT_REPLAY_ONLY, 다른 user receipt 내용·존재를 노출하지 않음 |
| 원15분 정각·회수·종료·연결 불명 | signup proof401 SIGNUP_SESSION_INVALID 또는 현재 종료/불명403. 현재 owner도 필수판 재동의 필요면403 RECONSENT_REQUIRED |

원 owner 쿠키 응답을 잃으면 새 OIDC 로그인을 한다. 원 쿠키/CSRF를 receipt에서 복원하지 않으며 새 UUID로 첫 가입을 다시 수행하지 않는다. 이 제한 확인은 일반 receipt 검색 API가 아니다.

### 기존 판매자의 필수 문서 재동의

필수 이용약관/처리방침 판이 바뀌면 **다음 로그인**에서 OIDC로 같은 user·기존 seller를 확인하고 so_reconsent로 보낸다. 그 문맥으로 getSession·상품/주문·실행기 등록·첫 가입·logoutSeller를 호출하면401/403이며 seller 일반 권한이 없다. `GET /auth/consents`와 `POST /auth/reconsents`만 허용한다. 재동의는 필수 두 판과 boolean만 받고 userId/sellerId·선택 소식·클라이언트 시각·상태 입력은422다. 기존 선택 agree/decline/withdraw와 판을 자동 변경하지 않는다.

최신 두 판 true를 잠금/배포판 경쟁 검사 뒤 원자 기록하고 같은 seller의 새 owner를 발급한다. 새 seller·signup_completed_at 재설정·기존 업무/권한 연결 변경 없음. false는422 RECONSENT_CONSENT_REQUIRED로 제한 상태 유지, 판 교체는409 후 최신 조회, 만료/회수401 CONSENT_SESSION_INVALID. namespace user+submitReconsents+UUID 및 같은 user/seller/source 문맥·두 판/값 digest를 유지한다. 교체 proof의 원15분/회수 전 또는 같은 user/seller 현재 owner는 기존 receipt만 확인하고 성공200/쿠키 없음·기존 거절 원오류·processing409·다른 digest409·새 키403을 첫 가입과 같은 원칙으로 적용한다. 다른 user/seller 문맥을 옮기거나 만료 문맥을 되살리지 않는다. **이 문맥·receipt·CAS는 현 DB가 지원한다고 가정하지 않으며 T277-34가 AUTH-1 구현 병합 선행이다.**

### 최초 유효 종료·30일·카카오 callback

탈퇴, 서비스의 카카오 끊기, 현재 연결 귀속이 확실한 카카오 끊기의 세 경로는 같은 최초 유효 종료 접수에 수렴한다. `acceptedAt`은 서버가 검증·원자 접수한 **불변 효력 시각**이며 requested_at 단순 별칭이 아니다. `purgeDueAt=acceptedAt+30×24시간`. 늦은 기기 회수/외부 응답/중복 통지로 다시 세지 않는다. 접수 transaction에서 모든 user 세션/제한 proof/귀속 OIDC와 새 작업·기기·AI 선점을 막는다. 이미 시작한 쓰기는 BEH-DEVICE 확인 조회/drain·기기 세대 회수와 늦은 결과 거부를 따른다. worker는 저장된 카카오 sub로 카카오 연결 해제 API를 호출한다. 공급자 실패·timeout에도 서비스 접근 차단을 유지하며 provider 확인·기기 회수·DB 밖 원장 내구 확인은 별개 완료 단계다. 응답 불명·원장 실패에도 접근 차단을 유지한다.

30일 동안 철회·재가입·재연결은 불가하다. OIDC 신원 확인 후403 ACCOUNT_CLOSURE_PENDING의 accountClosure에 고정 acceptedAt/purgeDueAt와 waiting(기한 전)/purgePending(정각 이후 실제 전체 파기 대기)을 준다. 기한이 지나도 실제 전체 파기 증거가 없으면 기존 seller 권한·신규 가입 모두 부여하지 않는다. 실제 전체 파기와 복구 차단 증거가 확인된 뒤 같은 카카오로 새 user/seller·새 동의만 생성하며 과거 계정/주문/receipt와 연결하지 않는다. 운영 원본의 기한은30일, 백업은 원 기한+7일 이내 잔존 종료이며 파기 지연/실패가 새 유예가 되지 않는다. 최소 증거·원장 정리/복구와 실제 파기(T277-26/27)는 별도 관문이고 이 문서는 저장장치를 발명하지 않는다.

연결 해제 callback은 **POST application/x-www-form-urlencoded**, app_id/user_id/referrer_type와 KakaoAK 대표 어드민 키를 검사한다. 사용자 정보 없음/오류도3초 내200이며 **HTTP200·영속 inbox 접수·회수/원장 완료·실제 전체 파기는 서로 다르다**. 서비스 unlink API 호출에는 이 callback이 오지 않으므로 외부 결과 확인을 따로 수행한다. [공식 연결 해제 웹훅](https://developers.kakao.com/docs/ko/kakaologin/callback), 2026-12-14 문서 확인; 실제 호출은 미실행.

이 payload에는 공급자 사건 ID·발생시각·연결 판이 없다. 수신 서버 시각/observed 판·referrer_type는 우리 수신 중복 억제 근거이며 공급자 사건 identity가 아니다. app_id/user_id 일치나 현재/과거 연결 행 개수만으로 귀속하지 않는다. **전체 파기 뒤 과거 행이 없고 같은 카카오가 새 계정으로 가입한 후 도착한 옛 callback**도 현재 연결 후보일 뿐이다. 확실한 현재 연결만 동일 종료에 배정하고, 불명은 잠정 접근/새 선점 차단과 대조만 하며 acceptedAt/purgeDueAt를 만들거나 새 연결 자동 회수·기존 inbox 이동을 하지 않는다. OIDC에는403 KAKAO_LINK_UNCONFIRMED이며 종료 날짜를 보내지 않는다.

[공식 사용자 정보 조회](https://developers.kakao.com/docs/ko/kakaologin/rest-api#req-user-info)는 현재 연결 사실을 확인할 후보지만 과거 callback 사건 ID를 제공하지 않는다. HTTP 오류·timeout·응답 불명은 확정 근거가 아니다. 필요한 최소 조회/연결 대조·비민감 증거·경합은 T277-34/R39와 실제 카카오 검증 관문에서 확정한다. 영속 inbox 뒤 실패는 같은 종료의 attempt·재처리로 이어가고, DB 불가로 영속 접수 자체가 실패해도200일 수 있어 수락/재전송 보장 없이 운영 관측·복구 뒤 외부 대조가 필요하다. 새 큐/공급자 보장은 추가하지 않는다.

### 공개 주문서 선택 목록·제출 범위

`createOrderForm`은 title·고유 listingIds(1~100개, 요청 순서 유지)·expiresAt(키 필수 nullable)을 받는다. 선택 listing·판매 옵션·상품이 같은 seller 소속이고 유효한지 검사한다. 판매자 `OrderForm.lines`와 구매자 `PublicForm.options`는 같은 **OrderFormListing**을 같은 원 position 순서로 투영한다. 필수 listingId/productId/salesOptionId/productName/optionName/listingName/price이며 price는 Money 또는 null이다. 같은 옵션의 두 listing도 listingId로 구별하고 구매 quantity/실구매 saleAmount는 목록에 없다. 기존 공용 IntakeLine은 변경하지 않는다.

최초201은 Idempotency-Replayed:false·required publicUrl 비NULL로 fragment capability를 한 번 제공하고 서버는 hash만 저장한다. 같은 actor·UUID·digest 재생201은 Idempotency-Replayed:true·같은 form ID·정제 결과 참조와 **required publicUrl:null**이다. 같은 UUID 재시도로 새 form/token이 생기거나 원 URL이 복원되지 않는다. 웹은 네트워크/로그 전 fragment를 제거하고 Authorization bearer만 보내며 no-store/no-referrer를 적용한다. 새 토큰 재발급/회전 경로는 이 계약에 추가하지 않는다.

공개 제출의 각 lines는 **현재 form의 listingId와 양의 정수 quantity만** 받는다. 같은 옵션의 다른 listing은 정상이고 동일 listingId 반복은422다. 별도 productId/optionId/salesOptionId·price/saleAmount·상태/결제·클라이언트 시각은422, 타 form/tenant listing은404 NOT_FOUND로 차단한다. 같은 form의 mapping/옵션/상품 소속·판매 가능성 변화는409 ORDER_FORM_SELECTION_CHANGED이며 임의의 새 연결로 대체하지 않는다. 무효 capability401, 만료/회수410 LINK_EXPIRED다.

같은 제출 transaction에서 capability/form·선택 원본·현재 listing/mapping/옵션/상품 소속·판매 가능성·서버 표시가를 다시 검사한다. receipt+intake+lines는 원자적이고 첫 판매자 확인과 입금 확인은 **둘 다NULL**이며 결과는 확인필요 초안이다. 서버 표시가 snapshot은 실구매액/입금 확인이 아니다. 선택 source_form_line_id 등 접수/form/선택/옵션 소속을 함께 묶는 복합 FK·UNIQUE·참조 불변은 T277-35의 저장 후보이며, 기존 선택 행 삭제/재연결로 접수 소속을 바꾸지 못해야 한다. 현재 목록 guard가 이 제출 경계를 이미 보장한다고 가정하지 않는다.

재생 scope는 seller+public_form+form ID+operation+UUID다. 같은 form·같은 UUID/digest와 현재 capability/접수 참조 조회 권한으로 같은 비PII PublicSubmission만 반환한다. 다른 digest409, 다른 form의 같은 UUID는 별개다. receipt/submission ID만으로 다른 제출이나 PII를 읽을 수 없고 만료/회수 뒤 재생도 거절한다. 주문 등록·결제/판매자 확인 권한이 생기지 않는다. 공개 기본 만료·배포 전 신규 노출은 별도 정책이며 로컬 기간 구매자 링크를 열지 않는 기존 정책을 유지한다.

## 4. 화면 → operationId

대표 화면 공통은 `getSession`, `listProducts`(왼쪽 색인), `listNotifications`/`streamNotifications`, 관련 `getCommand`다. 이 목록은 YAML `x-screen-operations`와 정확히 같으며 실행기·포털의 보조 호출도 포함한다. 화면 탐색 GET은 읽기 전용이다. 카카오 로그인 콜백 GET은 검증된 일회용 거래를 소비하고 세션을 발급한다. 예외 처리 시작은 `beginException`이다. 단순 상품→옵션 이동은 TRN-PRD-*의 표시 전이이지 서버 업무 mutation이 아니다.

아래 표는 웹의 직접 호출과 화면을 지원하는 실행기·공급사 포털·공개 접수·카카오 콜백 operation을 함께 연결한 목록이다. 호출 주체별 권한은 §3과 §12의 actor, YAML의 `x-actor`·`security`를 따른다.

| 화면 | 호출 operationId |
| --- | --- |
| SCR-01 홈 | `beginException`, `cancelBatch`, `claimJob`, `collectConnection`, `decidePreflightFailure`, `deferException`, `dispatchBatch`, `dispatchBatches`, `getBatch`, `getClaim`, `getCommand`, `getDashboard`, `getException`, `getJob`, `getManualAction`, `getOrder`, `getProduct`, `getSession`, `listActivities`, `listBatches`, `listClaims`, `listConnections`, `listExceptions`, `listHumanChecks`, `listJobs`, `listListings`, `listNotifications`, `listProducts`, `markBatchDelivered`, `markClaimMessageSent`, `markNotificationRead`, `prepareBatchShare`, `prepareBatches`, `prepareClaimMessage`, `reconcileJob`, `recordClaimSupplierFact`, `recordReturnHandling`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `replaceSupplier`, `reportJobProgress`, `requestHumanCheck`, `requestShipmentSync`, `retryBatchDelivery`, `revalidateException`, `streamNotifications`, `submitJobResult`, `syncClaim` |
| SCR-02 주문함/상세 | `getActivity`, `getCommand`, `getJob`, `getOrder`, `getSession`, `listActivities`, `listDeliveryCompanies`, `listJobs`, `listNotifications`, `listOrders`, `listProducts`, `markNotificationRead`, `reconcileJob`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `replaceSupplier`, `requestShipmentSync`, `streamNotifications`, `submitJobResult` |
| SCR-03 판매처 연결 | `completeRunnerCommand`, `createConnection`, `createPairingCode`, `disconnectConnection`, `focusHumanCheck`, `getCommand`, `getConnection`, `getConnectionCapabilities`, `getJob`, `getRunnerBudgets`, `getScheduleSettings`, `getSession`, `heartbeatRunner`, `listConnections`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `listRunners`, `markNotificationRead`, `openRunnerHintChannel`, `pairRunner`, `refreshProductList`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `testConnection`, `updateConnectionMethods`, `updateScheduleSettings` |
| SCR-04 일정·공급처 설정 | `collectConnection`, `configureSupplierPlatform`, `createSupplier`, `getCommand`, `getConnection`, `getFile`, `getFileContent`, `getScheduleSettings`, `getSession`, `getSupplierPlatformConnection`, `listConnections`, `listNotifications`, `listProducts`, `listSuppliers`, `markNotificationRead`, `openSupplierPlatformLogin`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `updateProductFulfillment`, `updateScheduleSettings`, `updateSupplier`, `uploadFile`, `getSupplierTemplate`, `inspectSupplierTemplate`, `previewSupplierTemplate`, `saveSupplierTemplate` |
| SCR-05 상품 연결/발주 준비 | `acceptAIProposal`, `commitImport`, `correctImportRow`, `createImport`, `createListing`, `createProduct`, `createSalesOption`, `createSupplier`, `getAIStatus`, `getCommand`, `getFile`, `getFileContent`, `getImport`, `getImportTemplate`, `getProduct`, `getSalesOption`, `getScheduleSettings`, `getSession`, `listAIProposals`, `listListingConnectionRows`, `listListings`, `listNotifications`, `listProductOptions`, `listProducts`, `listSuppliers`, `markNotificationRead`, `refreshProductList`, `registerDesktopSubscription`, `rejectAIProposal`, `rejectMappingSuggestion`, `removeDesktopSubscription`, `reportAIFailure`, `savePreparationRows`, `streamNotifications`, `submitAIResult`, `unlinkMapping`, `updateMapping`, `updateOptionFulfillment`, `updateProductFulfillment`, `updateSupplier`, `uploadFile`, `getSupplierTemplate`, `inspectSupplierTemplate`, `previewSupplierTemplate`, `saveSupplierTemplate`, `getSupplierItemName`, `saveSupplierItemName` |
| SCR-06 차수 상세/전송 | `cancelBatch`, `completeRunnerCommand`, `confirmKakaoRoom`, `decidePreflightFailure`, `dispatchBatch`, `getBatch`, `getBatchPreview`, `getCommand`, `getFile`, `getFileContent`, `getJob`, `getManualAction`, `getSession`, `listActivities`, `listBatches`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `markBatchDelivered`, `markNotificationRead`, `prepareBatchShare`, `prepareBatches`, `receiveKakaoShareCallback`, `registerDesktopSubscription`, `removeDesktopSubscription`, `retryBatchDelivery`, `startJobWrite`, `streamNotifications`, `submitJobResult`, `uploadFile` |
| SCR-07 공급사 포털 | `commitPortalTrackingImport`, `correctPortalTrackingRow`, `createPortalTrackingImport`, `getPortalBatch`, `getPortalFile`, `getPortalFileContent`, `getPortalReturn`, `getPortalTrackingImport`, `listDeliveryCompanies`, `requestPortalChallenge`, `requestPortalRenewal`, `submitPortalReply`, `submitPortalReturnReply`, `uploadPortalFile`, `verifyPortalChallenge` |
| SCR-08 클레임 조회 | `createReturnPortalLink`, `getActivity`, `getClaim`, `getCommand`, `getFile`, `getFileContent`, `getOrder`, `getSession`, `listActivities`, `listClaims`, `listDeliveryCompanies`, `listNotifications`, `listProducts`, `markClaimMessageSent`, `markNotificationRead`, `prepareClaimMessage`, `recordClaimSupplierFact`, `recordReturnHandling`, `recordSupplierFact`, `recordTracking`, `registerDesktopSubscription`, `removeDesktopSubscription`, `requestShipmentSync`, `streamNotifications`, `syncClaim`, `uploadFile` |
| SCR-09 사람 확인 | `claimJob`, `completeRunnerCommand`, `focusHumanCheck`, `getCommand`, `getHumanCheck`, `getJob`, `getManualAction`, `getRunnerFile`, `getRunnerFileContent`, `getSession`, `listHumanChecks`, `listJobs`, `listNotifications`, `listProducts`, `listRunnerCommands`, `markNotificationRead`, `openSupplierPlatformLogin`, `reconcileJob`, `registerDesktopSubscription`, `removeDesktopSubscription`, `renewJobLease`, `reportJobProgress`, `requestHumanCheck`, `resolveHumanCheck`, `startJobWrite`, `streamNotifications`, `submitJobResult`, `uploadRunnerEvidence` |
| SCR-10 직접·엑셀·SNS 접수 | `acceptAIProposal`, `commitImport`, `confirmIntake`, `confirmIntakePayment`, `correctImportRow`, `createImport`, `createIntake`, `createListing`, `createOrderForm`, `createProduct`, `createSalesOption`, `discardIntake`, `getAIStatus`, `getCommand`, `getFile`, `getFileContent`, `getImport`, `getImportTemplate`, `getIntake`, `getPublicOrderForm`, `getSalesOption`, `getSession`, `listAIProposals`, `listDeliveryCompanies`, `listIntakes`, `listListings`, `listNotifications`, `listProductOptions`, `listProducts`, `markNotificationRead`, `registerDesktopSubscription`, `rejectAIProposal`, `removeDesktopSubscription`, `reportAIFailure`, `streamNotifications`, `submitAIResult`, `submitPublicOrderForm`, `updateIntake`, `uploadFile` |
| SCR-11 연결된 기기 | `claimAITask`, `claimJob`, `completeKakaoLogin`, `createPairingCode`, `createRunnerChallenge`, `getAIStatus`, `getActivity`, `getCommand`, `getConnection`, `getConsentDocuments`, `getJob`, `getRunnerBudgets`, `getRunnerFile`, `getRunnerFileContent`, `getSession`, `getSupplierPlatformConnection`, `heartbeatRunner`, `issueRunnerToken`, `listAITasks`, `listActivities`, `listConnections`, `listJobs`, `listNotifications`, `listProducts`, `listRunners`, `logoutSeller`, `markNotificationRead`, `openRunnerHintChannel`, `openSupplierPlatformLogin`, `pairRunner`, `receiveKakaoUnlinkCallback`, `registerDesktopSubscription`, `removeDesktopSubscription`, `renewJobLease`, `reportJobProgress`, `requestAccountClosure`, `revokeRunner`, `startKakaoLogin`, `streamNotifications`, `submitReconsents`, `submitSignupConsents`, `uploadRunnerEvidence` |
| SCR-12 AI 연결 | `claimAITask`, `getAIStatus`, `getCommand`, `getSession`, `heartbeatRunner`, `listAIProposals`, `listAITasks`, `listNotifications`, `listProducts`, `listRunners`, `markNotificationRead`, `registerDesktopSubscription`, `removeDesktopSubscription`, `reportAIFailure`, `streamNotifications`, `submitAIResult` |
| SCR-13 상품/옵션/판매처별 판매 | `createIntake`, `createListing`, `createProduct`, `createSalesOption`, `getCommand`, `getOrder`, `getProduct`, `getSalesOption`, `getSession`, `listBatches`, `listClaims`, `listExceptions`, `listListingConnectionRows`, `listListings`, `listNotifications`, `listOrders`, `listProductOptions`, `listProducts`, `markNotificationRead`, `prepareBatches`, `registerDesktopSubscription`, `removeDesktopSubscription`, `streamNotifications`, `unlinkMapping`, `updateMapping`, `updateOptionFulfillment`, `updateProductFulfillment`, `updateSupplyCost`, `getSupplierItemName`, `saveSupplierItemName` |

SCR-12의 AI 켜기/끄기·예약·프로그램 선택·가짜 견본 시험·AI로 채우기는 실행기 **로컬 제어**다. 웹은 상태/대기/제안과 설치 안내를 보여 주며, 서버가 CLI를 깨우는 endpoint나 원격 예약 설정을 만들지 않는다(ADR-0004). 로컬 IPC/앱 열기 방식·호환 버전은 KG-07에서 수렴한다. AI 없이 직접 입력·주문/발주가 끝나야 한다.

## 5. 실행기↔서버 공통 Job

ADR-0003 §3의 종류는 `order.collect`, `order.ack`, `shipment.write`, `shipment.update`, `claim.read`, `product.list`, `supplier.upload`, `supplier.tracking`이다. 종류/읽기·쓰기/위치/방식은 독립 축이다. 서버 API·파일 파서·실행기·판매자 직접이 `JobTask`와 `NormalizedResult`를 공유한다. 로그인 점검·창 열기·Mac 공유는 제한된 `RunnerCommand`; AI는 판매자 시작 전용 AI 일감 계약으로 나눈다.

| 호출 | 요청/응답 | 허용/실패 의미 |
| --- | --- | --- |
| claimJob | supportedKinds·절차 호환판·execute/reconcile → JobLease 또는 204 | 현재 seller/device/key/epoch, 최소 버전, 같은 계정 1·기기 1, 기한/업무 창/예산을 검사한 뒤 원자 선점. 토스 server Job은 실행기에 주지 않음. |
| renewJobLease | leaseId·attemptId·leaseGeneration·recoveryEpoch + X-Lease-Token → JobLease | DB now 기준 만료 전 CAS만. WSS 재연결/heartbeat가 임대를 주지 않음. 종료된 임대를 되살리지 않음. |
| startJobWrite | 현재 임대+targetRevision+직전 Observation → WritePermit | 쓰기 시작을 영속 접수한 뒤 한 번 실행. 응답 불명은 같은 키로 접수 확인. 새 permit/키로 외부 재송신 금지. 창 종료/notAfter 뒤 새 쓰기 금지. |
| reportJobProgress | sequence·stage·건수·발생 시각 → Job | 같은 seq 같은 내용 재생, 다른 내용 409. 자유 로그/PII 없음. stage만으로 업무 완료 아님. |
| requestHumanCheck | 현재 임대+gate+가린 증거 → HumanCheck | 실행중→사람확인대기, PC 알림 outbox. 웹 resume 202→로컬 세션 재검증 성공 뒤만 실행중. 실패/시간 초과는 수동 경로. |
| submitJobResult | 정규화 result·outcome·쓰기 뒤 Observation → 202 동일 commandId | 서버 schema 재검증·CAS. 외부 쓰기 성공은 조회 증거 대상/예상 상태·송장 일치가 필요. partial은 실패 대상만 후속. 임대 만료/회수/옛 세대 409/403. |
| getJob/getRunnerBudgets/listRunnerCommands | 재접속 때 현재 서버 상태 조회 | Job.updatedAt=jobs.state_changed_at. 하트비트 및 leaseExpiresAt과 구분. 가용 신호 유실에도 서버 상태로 복구. |

`Job`에는 `idempotency_key`, 서버 발급 `notAfter`, `attemptId`, `updatedAt`가 있고, `JobLease`에는 `leaseId/leaseGeneration/leaseExpiresAt`, `runnerId`, 기기 키 세대·복구 epoch·runtime proof가 있다. DB 대응은 `jobs.id`, `job_attempts.id`, `account_leases.id` 및 동일 선점 generation이다. `notAfter`는 브라우저 작업의 업무 창 끝과 `jobs.deadline_at` 중 이른 값이다(API 작업에는 업무 창을 적용하지 않음). 이미 쓰기 시작을 접수한 한 건은 별도의 `confirmationUntil` 동안 **확인 조회만** 한다. 유예는 notAfter + 5분을 초기 기본값으로 적용한다. 초과한 미확인 쓰기는 결과확인필요로 전환하고 그 연결의 새 쓰기를 막는다. 유예 실측·runtime/원장 검증은 KG-02다. 서버 읽기 상한의 승인값과 불변 저장 원본은 아래 R45~R48 절을 따르며 수치 미정으로 보류하지 않는다.

위 용어는 JSON 필드명이다. DB 열과 외부 공급자의 필드명은 각 원본에서 정의한다.

임대 120초·heartbeat 30초·단기 토큰 300초·프록시 90초 이상은 R21/인프라의 **수렴·실측 전 제안**이다. 동적 Job 봉투는 worker runtime 키, 실행 절차는 분리된 release 키로 검증한다. runtime 봉투의 canonical 직렬화·알고리즘·교체·신뢰 키와 초기 pairing proof 형식은 KG-02다. 이 초안의 Ed25519 절차 표기도 기술 제안이며 확정 플랫폼 사실이 아니다. 임의 코드/셸/URL/AI 지시문을 Job으로 내려보내지 않는다. 웹의 연결 시험/파일 서명은 인증된 worker 내부 호출에서 seller/대상/목적을 검사하고 평문 자격을 되돌려 주지 않는다. 일반 복호화 도구도 없다(INFRA-draft-3).

WSS의 RunnerHint는 브라우저 Job 도착(jobs_available)과 연결 상태 변경(credential_revoked, minimum_version_changed)을 전달한다. 인수·임대·진행·쓰기 시작·사람 확인·결과·예산·파일과 유실·중복 복구는 기기 인증 outbound HTTPS가 원본이다. 제한 로컬 명령은 listRunnerCommands에서 조회하고, PC 알림은 §8 전달 경로를 사용한다. AI 일감은 판매자가 시작한 로컬 실행이 HTTPS로 조회·인수한다.

외부 쓰기 요청이 도달했는지 모호하거나 임대가 끊기면 결과확인필요다. `account_leases.external_write_uncertain`을 유지해 해당 계정 새 쓰기 선점을 막는다. DB fencing은 외부 사이트에서 옛 요청을 취소하지 못한다. 실행 정지 확인과 외부 재조회 뒤 이미 반영=완료, 미반영 확실+처음=동일 업무 키 1회 재실행, 여전히 모호=판매자 확인으로 간다. exactly-once 외부 효과를 보장하지 않는다(DB-TX-04). 최소 버전 미달은 새 인수만 거절하고 토큰/임대가 유효한 진행/확인 결과는 받는다. 회수·교체도 동일 drain 경계다.

브라우저 기본 업무 창은 KST [08:00,22:00)다. 넓히기·좁히기·익일 종료를 지원하며 600회는 창 단위다. updateScheduleSettings는 시작=끝을 422 BUSINESS_WINDOW_START_EQUALS_END로 거절하고 기존 설정을 유지한다. 예정 브라우저 작업이 새 창 밖에 있으면 저장 후 200 ScheduleSettingsResult의 warnings에 BUSINESS_WINDOW_OUTSIDE_SCHEDULE을 담는다. 경고에는 점검·수집·전송 구분과 예정 시각이 포함되며 좁히기와 넓히기에 같은 경고를 사용한다. 변경한 업무 시간은 다음 창부터 적용하고 진행 중인 창의 사용량은 유지한다. 창 밖 읽기/세션 점검은 건너뛰고 다음 기존 예약의 조회 창으로 이어받는다. 창 밖 쓰기는 다음 창 시작이 긴급 기준보다 앞이면 이월, 아니면 예정 시각에 판매자 직접 예외다. 서버 API/파일 해석/포털/가림/PC 알림은 이 창 제한을 받지 않는다. 카카오 Excel 공유 창·AI 로컬 실행의 업무 창과 일반 브라우저 예산 분류는 기술 수렴에서 분리한다.

### 연결별 설정·공급처 연락처·로그인 관측 (R43/R44·R53)

`ScheduleSettings.revision`은 공통 `schedule_settings.mutation_revision`, `connections[].revision`(`ConnectionScheduleSettings`)과 `Connection.revision`은 같은 `channel_connections.mutation_revision`이다. 연결 전용 설정 판을 따로 만들지 않는다. 선택 수집·해당 연결 order.ack, 실제 연결 구성/권한·계정/자격 세대·상태의 변경은 같은 transaction에서 연결 root를 올린다. 시험 결과나 해제 접수/완료로 전제가 실제 달라진 뒤 옛 `connections[].expectedRevision`은 412 VERSION_CONFLICT다. 상태·세대가 그대로인 시험 관측·heartbeat·관측시각만의 갱신은 판을 올리지 않는다.

`defaultTimes`는 KST(Asia/Seoul) 정규 `HH:MM` 1~24개의 중복 없는 배열이다. 요청 배열 위치를 `schedule_default_slots.position`에 저장하고 GET/PUT 결과는 position 오름차순으로 복원한다. 예를 들어 `["18:00", "09:00"]`는 그대로 응답하며 시각순 정렬·중복 제거를 하지 않는다. 빈 배열·25개 이상·중복·비정규 형식은 기존 422 VALIDATION_FAILED다. 시각/순서의 실질 변경은 공통 root를 한 번 올리고, 다른 공통 설정도 그대로인 동일 배열 재입력이나 연결 행만 변경하면 공통 root는 올리지 않는다. 공통 설정·슬롯 전체 교체·포함 연결 설정은 하나의 transaction이다. `PUT /v1/schedule-settings`는 공통 `X-Expected-Revision`과 포함 연결의 `expectedRevision`을 모두 검사하며, 하나라도 충돌하면 전체 변경 없이 412 후 연결·공통 일정을 재조회한다. 현재 권한/소속은 별도로 재검사하고 재인가 뒤 같은 receipt 재생을 CAS보다 먼저 처리한다. 정규10진 안전 정수·누락428/형식400 계약은 §2를 유지한다.

`ScheduleSettings`의 공통 revision/defaultTimes/browserWindow와 `connections[]`의 connectionId/revision/선택 수집/autoOrderAck를 구별한다. defaultTimes는 **상품 첫 스케줄 설정의 미리 채우는 제안**이며 기존 상품/옵션·확정 발생분을 고치지 않는다. 선택 주기 수집은 연결별 명시 설정(신규 꺼짐, 켤 때15분 이상), 자동 발주확인은 연결별(신규 켬, 토스 P-11/12 조건)이다. 전역 상속/덮어쓰기는 없다. `ScheduleSettingsUpdate`는 공통 X-Expected-Revision과 각 connectionId/expectedRevision을 검사해 한 transaction으로 저장하고 미포함 연결은 유지한다. 신규 기본값만 승인됐으므로 구 값 추정 이관은 없다. 저장 후 새 예약에 그때 유효한 판을 쓰며 이미 예약/인수한 입력·시각을 조용히 바꾸지 않는다. 업무 창 변경은 다음 창부터, 진행 창/사용 예산 유지다.

공급처의 confirmationDueMinutes는30~1440 정수 또는null이다. null은 **미설정 그대로 저장**하고 유효 전달 시각+120분을 조회/스케줄링에 적용한다. 카톡은 검증된 전달 웹훅/판매자 보냈어요 시각을 쓰며, 변경 시 아직 기한 전인 미확인 차수의 같은 전달 시각에 새 값을 적용한다. 이미 지난 기한의 판정을 되돌리지 않고 DEC-017 긴급 기준은 독립이다. contact_ref는 기존 불투명 참조이며 이름/등록 휴대폰/선택 이메일의 1:1 supplier_contacts 역할 분리 암호화는 T277-17 저장 후보다. 승인 출처 확인 전 기존 값을 형식/기본값으로 추정 이관하지 않는다.

대표 웹은 기존 `GET /v1/suppliers`(`listSuppliers`)의 `SupplierPage/Supplier`에서 contactName·phone·email을 받는다. email은 미등록일 때만 null이며 필수 연락처 조회 실패를 null/빈 성공으로 바꾸지 않는다. web은 현재 대표 세션·가입/계정 상태를 확인하고 자신의 seller 범위에서 조회한 페이지의 supplier ID만 기존 worker 비공개 리스너 `POST /internal/v1/supplier-contacts/resolve`로 한정 전달한다. 기존 web→worker 서비스 인증에 **공급처 연락처 조회 목적·현재 actor/세션 참조·seller ID·요청 supplier IDs**를 결합한다. seller/역할을 브라우저 입력·헤더에서 받지 않는다. worker는 호출자/목적과 현재 세션·대표 권한, 동일 seller의 각 공급처·연락처 소속/조회 가능 상태를 다시 확인한 뒤 worker 전용 키로 해당 행만 복호화하여 **supplier ID별 이름·휴대폰·선택 이메일**만 내부 응답한다. web은 ID로 대응해 기존 Supplier DTO를 조립한다.

내부 resolve는 Caddy·브라우저·공급사 포털·실행기에 공개하지 않는다. 키·암호문·contact_ref는 web에 전달하지 않고 필요한 평문은 응답 조립 메모리에서만 사용한다. 내부/대표 응답은 `Cache-Control: no-store`; 평문을 log/trace·event·receipt·outbox·캐시에 복제하지 않는다. 세션/대표·타 tenant 거절은 기존 401/403/404, worker/키 장애·필수 연락처 투영 불가는 기존 503 TEMPORARILY_UNAVAILABLE이다. 타 seller 존재 힌트와 contact_ref 추정 변환은 금지다. 기존 `createSupplier`/`updateSupplier`의 Supplier 응답과 접수 재생도 현재 권한을 다시 검사한 같은 제한 투영을 쓰며 receipt에는 상태/결과 참조만 둔다. 이 절은 기존 내부 서비스 인증의 의미 경계이며 새로운 wire 필드·인증 방식이나 worker 구현을 정의하지 않는다.

플랫폼은 seller+supplier 현재 연결 한 개를 supplier CAS·부분 UNIQUE로 교체한다. 같은 계정·방식 업데이트는 내부 ID 유지, 다른 계정은 옛 이력을 보존한 새 scope다. browser/manual의 externalAccountId:null은 허용하며 manual은 자동 임대 없음, browser null은 외부 ID 미확인이다. 임의 계정/동작 권한으로 채우지 않고 등록 내부 scope·검증된 세션/커넥터 조건으로 판단한다. ID 확인 가능 여부는 어댑터 PoC, 현 NOT NULL DDL 변경은 T277-17 소유다.

로그인 상태의 권위는 현재 기기·키세대·epoch·scope에 묶여 서버가 발급한 **session_check 명령의 인증된 완료**다. `RunnerCommand.checkSequence`는 이 종류만 양수, 다른 종류null. `completeRunnerCommand.sessionCheckObservation`은 completed/session_check일 때만 같은 checkSequence/state를 요구하고 서버 발급 순서와 대조한다. 더 높은 유효 순서만 최신으로 반영하며 역전/동일 다른 보고409 SEQUENCE_CONFLICT, 클라이언트 checkedAt/다른 명령 관측422다. 수용 checkedAt은 서버 완료/수용 시각이다. 유효 현재 기기 보고가 없으면 확인못함/checkedAt:null/checkSequence:null, 마지막 유효 관측과 꺼짐/미보고는 구분하고 새 TTL은 두지 않는다. heartbeat.loginStates 재전달은 상태·판·권한을 갱신하지 않는다. 토스 Connection.loginState는 해당없음, failureCode/skipReason은 해당 연결 사건/tracking Job의 실제 code와 registry에서만 투영한다.

### 고정 Job 입력·결과 대상·기한 (R43-H/I·R45)

enqueue 시 window/대상/양식·발주 freeze·정책/입력판을 불변 저장하고 `Job.inputRevision`으로 전달한다. 같은 Job의 retry/재인수는 같은 판, LeaseContext/JobProgress/JobResultSubmission도 같은 inputRevision을 요구한다. 다른 판은409 JOB_INPUT_REVISION_MISMATCH다. mutable checkpoint나 현재 상품/양식으로 과거 입력을 재구성하지 않는다. 페이지 cursor는 고정 범위·필터·판에 묶고 만료 시 같은 입력을 다시 읽어 업무키로 중복 억제한다. 실패/중단/부분 페이지로 계정 성공 checkpoint를 전진시키지 않으며 전체 고정 범위의 페이지·검증·저장 확정 뒤에만 이동한다.

order.collect statuses:[]는 연결·기간에 고정 statusPolicyRevision으로 승인된 상태 전체(추가 필터 없음)다. claim.read는 queryScope=accountWindow/orderItemIds:[]일 때만 계정 기간의 예약/전체 조회이고 selectedItems는1개 이상이다. 빈 선택을 전체로 넓히지 않는다. 빈 결과는0건이다. supplier.tracking 입력은 batchId/batchRevision과 targets의 안정 targetId/orderItemId/orderItemRevision을 싣고 결과는 targetId+Tracking을 돌려준다. 서버는 같은 inputRevision·attempt·batch·줄에 검증한 항목만 반영하며 순서/송장번호로 결합하지 않는다. supplier.upload는 batchRevision·templateFileId/templateRevision을 enqueue에 고정한다. templateFileId는 실제 생성 파일 자산이며 양식판 ID가 아니다. BR-019 새 입력은 templateSelection으로 같은 차수/공급처/파일의 frozen snapshot·선택판을 함께 고정한다(§14).

Batch.deliveredAt/deliveryEvidence는 **같은 유효 전달 시도 성공 사건**의 시각/근거를 함께 고른다. confirmedAt은 freeze 확인 대상의 명시적 발주 확인이 갖춰져 TRN-PO-11/13 전체 확인으로 전이한 기록 시각이다. 부분 회신/송장 수신/최근 callback으로 만들지 않는다. previewFileId는 사용 가능하고 현재 batch 판에 맞는 파일만, previewBatchRevision은 그 파일의 생성 판이며 stale/없음은 둘 다null이다. 미리보기 참조 생성은 batch 판을 올리지 않는다. Job.decisionReason은 실제 사건 code/정책 판·registry, resumeScheduledAt은 이월 사건 available_at, urgentAt은 대상 기한/BR-014 판정값, supplierCutoffAt은 승인 원본 없으면null이다.

Job 조회 notAfter는 키 필수 nullable(첫 인수 전null), 임대 발급/갱신의 LeasedJob.notAfter/attemptId는 유한 비NULL이다. confirmationUntil은 현재 attempt의 **permit 저장값**, permit 전/읽기는null, WritePermit에서는 필수다. recoveryEpoch는 원장 원본·DB 적용 snapshot·자격 발급 snapshot을 구분하고 **1~9223372036854775807 정규10진 문자열**을 BigInt codec으로 검사한다. 선행0/부호/소수/지수/범위초과·JS Number 경유는 금지다.

| 처리기한 없는 서버 읽기 | enqueue 때 승인된 상한 | 불변 원본 |
| --- | --- | --- |
| order.collect |30분|job_input_snapshots.read_deadline_at=최초 scheduled_at+30분|
| claim.read |15분|job_input_snapshots.read_deadline_at=최초 scheduled_at+15분|
| product.list |60분|job_input_snapshots.read_deadline_at=최초 scheduled_at+60분|

R45 규칙4·5: **승인 상한이 없는 읽기 종류는 인수 금지**다. 판매자는 설정으로 이 상한을 변경할 수 없다. 승인된 종류별 서버 정책만 신규 enqueue 상한의 원본이며 기존 Job의 저장 절대시각은 그대로 유지한다.

**R47/R48 확정:** 위 상한은 enqueue 당시의 승인값으로 절대 시각을 한 번 저장한다. 정책 상한이 바뀌어도 이미 enqueue된 Job은 저장 read_deadline_at을 쓴다. 인수 전 fresh DB now>=저장 시각부터 인수 금지/만료 종결이다. 누락 저장값을 현재 상한으로 대체하거나 재기산하지 않는다. 명시 기한의 기존 경로는 보존한다. 현재 업무 창을 적용하는 종류의 인수 not_after는 min(저장 read_deadline_at,창 끝), 실제 인수 때만 not_after와 recovery_epoch를 함께 snapshot으로 고정하고 retry/재인수/갱신으로 기한을 늘리지 않는다. 조회 Job.notAfter는 키 필수 nullable인 **인수 snapshot**, JobLease.job.notAfter는 필수nonNULL이다. 공용 readDeadlineAt 응답 필드는 추가하지 않는다. 새 비공개 입력 snapshot/FK·누락값 차단은 DB/F-2 선행이며 조회/발급 snapshot만을 판정 원본으로 쓰지 않는다. 향후 종류별 상수 한 곳이 신규 enqueue의 승인값 원본이고 P3 실측으로 조정한다. R28/R43의 인수시각+상한 및 R46의 현재 정책 재계산 표현은 이 확정안으로 대체한다.

**읽기 만료 정책 승인:** PR #23의 TRN-JOB-20(예약됨→건너뜀)·21(재시도대기→건너뜀), SCN-JOB-15·16을 소비한다. 서버 API 읽기3종에만 인수 시도·주기 정리에서 저장 read_deadline_at과 fresh DB now를 검사하고 system/read_deadline_passed·현재 Job CAS·state_event·조건부 outbox를 한 transaction에 저장한다. 쓰기·실행중·에이전트대기는 제외한다. 성공 checkpoint는 유지, 다음 기존 예약이 이어받는다. TRN-JOB-05·실행중 lease/fencing·명시 기한 경로는 기존 의미다. 정책 승인과 DB catalog/F-2 실제 구현/시험은 다르며 임시 런타임 우회를 허용하지 않는다.

Job.decisionCode/decisionPolicyRevision/decisionReason은 같은 수용 판정 사건의 code/판/표시 문구다. 이 종결은 read_deadline_passed·“건너뜀: 처리 시간 초과”이고 조회에서 가상 사건을 만들지 않는다. 같은 seller·connection·readKind의 서로 다른 실제 종결 Job이 이 사유로 연속2건이면 kind=collection_delayed·category=연결·실행기 예외 하나를 원자적으로 만든다. causeType=connection, causeId=collectionScope.connectionId, collectionScope는 {connectionId,readKind} 필수(다른 kind는null)다. 같은 scope의 다음 읽기 성공을 재검증한 뒤 자동 해소하며 다른 scope·중복 tick/동일 Job·이벤트 재처리는 횟수/해소에 영향이 없다. FK/유일성·연속 사건 근거/카탈로그는 R47 DB 선행이다.

수집 지연 대상은 기존 권한으로 읽는 연결명·읽기 종류로 표시한다. productId·salesOptionId·productName=null, optionName="", affectedCount=연결1개다. 다른 kind의 기존 비어 있지 않은 productName 제약은 유지하며 가상 상품으로 연결 예외를 채우지 않는다.

**담당중 자동해소 정책 승인:** PR #24의 TRN-EXC-12·SCN-EXC-07에 따라 시스템이 BR-014 원인 해소를 실제로 재검증하면 담당중→자동해소됨이다. 조회 Exception.state/resolvedAt/resolutionReason은 같은 해소 사건의 상태·서버 시각·registry 이유를 투영한다. 담당자가 보던 줄에는 자동 해소 시각/이유를 남기며 **판매 알림을 만들거나 보내지 않는다**. 기존 업무 사건/조회 갱신을 소비하고 새 판매 알림용 outbox/Push를 만들지 않는다. 열린 조치 화면은 유지하고 “이미 해소됐어요”를 보여 준다. 실제 F-2 트랜잭션·UI 시험은 아직 없다.

수동 조치/자동 해소는 같은 exception 잠금/CAS로 직렬화한다. 자동 해소가 먼저면 낡은 전제412 또는 현재 해소 상태의409 INVALID_TRANSITION이며 새 효과를 만들지 않는다. 기존 receipt 재생도 현재 권한/상태를 투영하고 외부 효과를 반복하지 않는다. 클라이언트는 기존 getException 재조회로 상태/시각/이유를 받아 조치 화면을 닫지 않고 표시한다. 수동 조치가 먼저 담당중을 만들었어도 같은 범위 수집 성공 후 재검증하면 TRN-EXC-12로 해소한다. 같은 범위/다른 범위 성공·중복/경합·알림0은 SCN-EXC-07과 연결한 DB catalog/F-2 시험 선행이다.

## 6. 폐기된 공급사 포털·오프라인 계약 이력

> 아래 본문은 DEC-043 이전 판의 이력이다. 경로·전용 쿠키·단발 링크·카카오 공유는 활성 계약이 아니며 위 거래 계약과 OpenAPI를 따른다.

발주 알림은 링크와 발주 사실만. 등록 휴대폰 확인 뒤 그 판매자·공급처·차수만 열고 수취인은 안심번호 우선 온전히 보인다. `requestPortalChallenge`에 linkToken만 보내며 전화번호를 선택하지 못한다. `verifyPortalChallenge`가 scoped 쿠키를 발급한다. 코드 TTL/시도·세션 TTL·발송 업체는 KG-01이다. 링크 토큰은 URL fragment에서 초기 UI가 꺼내 Authorization/교환 요청에만 쓰고 URL·Referer·로그에 남기지 않는다.

포털 `getPortalBatch` → `submitPortalReply`(명시적 행+expectedRevision+fact) 또는 송장 파일 격리→검증→행 수정→`commitPortalTrackingImport`다. 발주 확인·품절 사유·송장·출고 중지(이미 출고면 송장)·검수 이상(사진 필수)의 조건은 SupplierFact 스키마와 허용 전이로 검사한다. 공급사는 클레임 승인/거부/환불을 입력하지 않는다. 행별 접수 결과 `RowReceipt`는 success/duplicate/rejected를 구분한다. 원인·잠금·만료·버전은 재접수 때도 검사한다.

송장반영중부터 그 상품주문 행은 `ROW_LOCKED`, 다른 행은 계속 입력 가능하다. 마지막 상품주문 종료 때 차수 전체 읽기 전용, 그때부터 7일 만료다. 만료는 410 `LINK_EXPIRED`, 권한 없음은 404/403이며 PII를 보내지 않는다. 원 링크를 다시 열지 않고 대표가 `createReturnPortalLink`로 해당 claim+상품주문 하나만 회수 링크를 만든다. 회수/도착/검수/사진만, **수취인 필드가 없는 PortalReturn**, 클레임 종결+7일이다. 종결 전 만료 시각은 null이며 무기한 보관 승인으로 해석하지 않는다. 카톡 Excel 공급처는 DEC-030 판매자 문구/회신 기록을 따른다.

오프라인 입력은 grant/대상별 임시 보관하고 같은 Idempotency-Key로 재전송한다. reconnect 뒤 인증·만료·행 버전을 다시 조회한다. 성공 뒤 임시 본 제거, 409/412 충돌은 입력을 보존해 현재 값과 대조, 410은 자동 재전송을 멈추고 새 접근 요청을 안내한다. 만료·로그아웃·가림 이후 PII 캐시를 계속 열지 않도록 클라이언트 정리를 구현해야 하며 브라우저 저장 보안/정확 수명은 KG-01/06이다.

## 7. 토스 어댑터·카카오 경계

토스 연동 연구는 문서 확인/실호출 0건이다. 아래 외부 API 기능은 P-00~17 검증을 전제로 한 **조건부 경로**다. 키·운영 데이터에 접근하지 않았다.

| 공통 종류 | 서버 작업자(고정 EIP) 외부 호출 | 실행기/웹 경계 |
| --- | --- | --- |
| 연결 시험/토큰 | oauth2.cert.toss.im/token + 택배사/최근 주문 읽기. 토큰은 재사용, 본문 인증명/IP 실제 검증 전. | 웹은 키 입력→worker 내부 검사, 실행기에는 키/토큰 없음. worker만 KMS/격리 암호문 접근. |
| order.collect | GET /orders/v2 + /orders/products/{id}. 31일 분할·cursor 끝까지·열린 주문 재훑기·상품주문 ID 멱등. | 실행기 토스 수집 없음. 날짜 필터의 주문일/변경일 의미는 P-03 전 추측하지 않음. |
| order.ack | PUT /orders/products/status, PREPARING_PRODUCT만, 100건 묶음/건별 실패+재조회. | 클레임 승인/판매 취소 값을 동일 API로 보내지 못하게 허용 목록 제한. 발주 확인이 취소 방지 보장 아님. |
| shipment.write/update | 직전 GET 취소/클레임 조회→PUT /orders/products/delivery→단건 GET 송장·상태 확인. | 송장 등록과 수정이 같은 외부 호출이라 동일 업무 키/재시도 제한 필수. 교환 클레임 재배송 입력은 판매자 직접. |
| claim.read | claim-groups/claims/detail + 주문 상태 취소 감지. 빈 items여도 hasNext면 계속, 중복 묶음 제거. | 정기 목록 15분 하한, 지금 확인은 상품주문 1건 60초 하한. 토스 반영 시차 동안 기존 상태 유지. |
| product.list | products/v2, product-items/grouped-by-products 및 상세, 전체 읽기 비교. | 옵션 ID 유지는 PoC 전 보조 값, 옵션 문자열 변경은 재확인. 웹 판매처 가격/상태 쓰기 없음. |
| supplier.upload/tracking | 공급사 플랫폼 공식 API가 검증된 경우만 worker. | API 없으면 등록 Mac의 공급사 플랫폼 전용 브라우저, 안 되면 판매자 직접 파일. 1단계 브라우저 예시는 토스가 아닌 공급사 플랫폼. |
| AI | 서버는 가린 AI 일감·결과 검증만. | AI는 판매자 버튼·로컬 예약·도구 0개. 서버 AI 호출 없음. 카카오 엑셀 공유는 DEC-043으로 제외. |

발주 전송과 송장 반영 직전에는 취소·클레임·원 주문 상태를 재조회한다. 발주 재조회 실패는 해당 판매처 주문만 제외/다음 차수다. r7 BR-005 당일 기한 예외는 `decidePreflightFailure`의 다시 확인 1회/확인 없이 보내기(대표 위험 선택·시각 감사)/다음 차수이며, 미선택은 이월이다. 차수 이미 전송이면 같은 공급처 지금 발주로 처리한다. **알려진 취소·열린 클레임·송장 직전 재조회는 이 예외로 우회하지 않는다.** 전송 freeze와 외부 호출 사이 취소 경합은 없앨 수 없고 늦게 발견하면 출고 중지/긴급 경로로 보낸다.

토스 HTTP 200도 resultType/FAIL 및 ErrorType/errorCode의 TOO_MANY_REQUEST를 검사한다. HTTP 상태만 성공 판정하지 않는다. 401 한 번 갱신 실패는 재인증필요, 외부 제한/시간 초과 쓰기는 미도달을 가정하지 않고 재조회 먼저다. 외부 호출 수치는 연구의 문서 정보며 P3 실제 적용 확인 전 보장하지 않는다.

**역사 기록(DEC-043에서 카카오 링크 공유 제외):** 카카오 링크 공유는 판매자 클릭 SDK→콜백이었다. 공식 `Authorization: KakaoAK`, `X-Kakao-Resource-ID`, `CHAT_TYPE/HASH_CHAT_ID`와 서버 발급 만료 share_attempt를 검사해 영속 접수한 뒤 3초 내 2xx. 콜백 중복/지난 시도는 현재 차수 상태를 바꾸지 않는다. 방 타입/비교용 ID만 있고 방 이름은 없으므로 이름 표시를 지어내지 않는다. PC 콜백 실동작은 KG-04. 근거: [카카오 공유 웹훅 명세](https://developers.kakao.com/docs/ko/kakaotalk-share/callback), [SDK 콜백 설정](https://developers.kakao.com/docs/ko/kakaotalk-share/js-link#webhook), 2026-12-13 공식 문서 재확인. 이 문단은 문서상 인증/응답 요건의 대조이며 실기 성공 증거가 아니다.

## 8. PC 알림·파일·개인정보 수명

현재 보관 정책은 PR #4/DB draft.6의 미확인 생성+7일 자동 폐기·폐기+30일 PII 파기·가린 기록5년과 R38 최초 유효 탈퇴 접수+30일 전체 파기·각 원기한+7일 백업 잔존 종료를 따른다. 공개 form 기본 TTL과 이 접수/PII/업무 기록 시계는 별개다. 이번은 해당 보관 구현을 완료하거나 운영 삭제를 승인하지 않는다. 계정 파기 지연/실패 및 재가입 차단은 §3·§11의 T277-26/27 관문이다.

앱 알림은 `state_events→outbox_events→notifications→notification_deliveries`의 같은 알림 ID를 쓴다. 앱 SSE + Last-Event-ID와 저장 목록 cursor는 동기화용이며 동의한 휴대폰·PC OS 알림은 Web Push다. 기존 INFRA의 별도 Mac 알림 문구는 위 T277-105 대조표를 따른다. readAt과 해결/전달은 별개, 알림 읽음으로 예외를 닫지 않는다. cursor 만료 410이면 전체 미해결 목록을 다시 읽는다. 취소 공급사확인/회수 검수대기에는 조용히 진행, 판매자 행동 발생 시 PC 알림, 긴급은 발주−30분/발송 기한 당일 15시/클레임−4시간이다. 이미 취소완료 무응답도 발송 기한 당일 15시, 취소 주문 출고는 dueAt=null·immediate=true로 바로 긴급이다.

브라우저 종료·알림 권한 거부·PC 꺼짐 때 OS 전달은 보장하지 않는다. 다음 PC 접속에 저장 알림·긴급 원인을 복구한다. 휴대폰 알림톡/SMS/메일 대체를 추가하지 않는다. 공급사 발주/휴대폰 확인 발송은 별도이며 업체 응답 ID만으로 외부 멱등 발송을 보장하지 않는다. 알림 30일 보관은 DB 기술 제안, 최종 재생/수신 cursor·내구 확인 방식은 KG-05다.

파일은 private 저장소 목적별 분리·격리 업로드·실제 형식/압축 해제량/매크로/악성/이미지 메타데이터 검사 후에만 업무 연결한다. 정확 상한(10MiB·행 수 등)은 기술 제안이며 YAML 확정 기본값으로 숨겨 고정하지 않았다. `File.state/mediaType/sizeBytes/sha256`는 검사 결과, 미확인 형식/바이트는 null이다. 민감 파일은 서버 경유 GET마다 권한/만료/가림 검사와 감사, 짧은 서명 URL은 상품 썸네일에만 쓴다. 링크/다운로드 권한보다 URL 수명이 길지 않게 한다.

수취인은 발송 처리+30일, 열린 클레임은 종결+30일, 이행중단도+30일에 운영 원본에서 실제 제거/가림한다. 단일 주문 검수 사진도 그 주문 시계다. 여러 주문 발주서·증거·남은 엑셀은 **포함 주문 가림 시각 최솟값에 파일 전체 실제 삭제**(4a34b82 BR-009), 가린 사본 재생성/접근만 막은 원본 보존 없음. 그 뒤 `410 FILE_EXPIRED`, 민감 객체 URL/과거 버전/파생 본도 정리하고 내려받음·보냄의 비민감 감사 사실만 남긴다. 업로드 엑셀은 검증/오류 수정 완료·폐기 시 더 일찍 삭제, Mac 카톡 임시 본은 보냈어요 뒤 즉시 삭제·충돌/재부팅 잔여도 정리한다. 백업/PITR/수동 사본까지 최대 가림+7일, 복구 전 외부 원장을 재적용하고 옛 세대를 차단한다. 정확 정리/원장 장애 복구는 P3/P4 검증 대상이다.

## 9. 화면 필드 → DB 대응

기존 표는 DB draft.2에서 작성한 baseline이며 G09 저장 설계는 T277-17 소유다. 이 판은 세 GAP에 DB draft.6/R39, 추가 지정 A·B·C·H·I에 R42/R43/R44/R45 외부 표현과 저장 선행 조건을 반영한다. 현 저장 원본과 후속 요구를 구분하며 API DTO 이름을 새 DB 열의 존재 근거로 쓰지 않는다. 아래 기존 화면 대응은 역사 baseline으로 보존한다.

| 화면 | 표시/입력 DTO | 실제 열·파생 경로 |
| --- | --- | --- |
| SCR-01 | Dashboard, Product, Exception, Preparation, Revenue, Batch | products→sale_options→승인 mapping_rules→sales_listings; exceptions/exception_targets; purchase_orders/po_lines/po_exclusions; DB-INVARIANT-07~12 파생 |
| SCR-02 | OrderItem 상태 3축·수취인·송장·Activity | orders→order_items→활성 fulfillment_runs, claims, order_recipients, shipments/current_shipment_id, state_events/job_attempt_events |
| SCR-03 | Connection 능력·만료·IP·PairingCode | channel_connections/connection_operations; credential_ref 존재만; runner_registrations/runner_devices; 고정 출구 IP는 인프라 설정(업무 DB 열 아님) |
| SCR-04 | ScheduleSettings, Supplier, File | product_schedules/schedule_slots/schedule_occurrences; execution_windows; suppliers/supplier_connections; file_assets. 전역 기본값·연락처 상세는 KG-06 |
| SCR-05 | Listing, MappingSuggestion, SalesOption, Preparation | sales_listings→mapping_rules.sale_option_id→sale_options.product_id; option_components/skus; suppliers/product_schedules; SKU/공급처/시각 옵션 줄 원자 저장 |
| SCR-06 | Batch, BatchLine, ShareAttempt, File | purchase_orders→po_lines/po_assignments/po_exclusions; delivery_attempts.confirmation_kind/provider_event_id/room_fingerprint; file_assets/asset_order_items |
| SCR-07 | PortalAccess/Batch/Line/Return, ReplyRow | portal_grants(supplier_id, batch_id 또는 claim_id+order_item_id, purpose, locked_at, expires_at); fulfillment_runs.portal_locked_at; supplier_replies. 회수 DTO는 PII 없음 |
| SCR-08 | Claim·SupplierFact·회수/검수·환불 원문 | claims(cancel_state/return_state, external_status_raw, deadline_at, closed_at, replacement_run_id); supplier_replies/result/reason/shipment/photo. 회수 송장/환불 snapshot 세부 KG-06 |
| SCR-09 | HumanCheck, JobLease, ManualAction | jobs.state 및 account_leases/job_attempts/job_attempt_events; state_events/outbox. 관문 대기/수동 표현 상세 저장 KG-06 |
| SCR-10 | OrderFormListing·PublicSubmissionLine·PublicSubmission | order_forms/order_form_lines의 listing·option·position이 기존 원본. 동일 제출 transaction의 현재 mapping/소속/판매 가능성 재검사·접수 선택 원본 불변/FK는 T277-35 추가 |
| SCR-11 | ConsentContext·ConsentReceiptResult·ReconsentSubmission·AccountClosureReceipt/Status | signup/owner·receipt·동의 사건·연결/inbox/종료 단계는 DB §6.5·6.6. 활성판은 배포 서버. 정확 TTL/최초 유효 효력·제한 재동의 문맥/receipt/CAS는 T277-34 추가 |
| SCR-12 | AIStatus·AITask·제안, 로컬 제어 | ai_tasks/ai_submissions; 기기/일감 소유 범위; enabled/program/schedule/사용량은 로컬 상태 읽기 보고(서버 저장 상세 KG-06), 원자 인수 KG-07 |
| SCR-13 | SupplyCost·Revenue | 현재 option_cost_versions는 숫자 이력 원본. value/cleared 저장 후보·경계/CAS/reader는 T277-36 추가, 아직 현행 x-db-source로 단정하지 않음 |

### DTO 필드별 실제 칼럼·파생식

세부 필드의 required/null/type은 §12와 YAML이 원본이다. 다음 표의 “수렴 필요”는 실제 컬럼이 없는/미명시한 부분이며 이 표를 근거로 DB 컬럼을 임의 생성하지 않는다.

| DTO.field | 실제 table.column 또는 파생 | 판정 |
| --- | --- | --- |
| Product.id | products.id | 대응/파생 |
| Product.revision | products.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| Product.name | products.name | 대응/파생 |
| Product.thumbnailUrl | products.representative_image_id → image_assets.thumbnail_object_key → 권한 확인 뒤 짧은 서명 URL(내부 object key 비노출) | 대응/파생 |
| Product.optionCount | COUNT(sale_options.id WHERE product_id=products.id AND retired_at IS NULL) | 대응/파생 |
| Product.salesChannels | sale_options → mapping_rules.sale_option_id(승인 활성) → sales_listings.sales_source_id → sales_sources.label DISTINCT | 대응/파생 |
| Product.todoCount | exceptions + exception_targets → order_items.sale_option_id → sale_options.product_id 집계 | 대응/파생 |
| Product.urgentCount | 위 조회에서 exceptions.state=긴급 또는 immediate_action 집계 | 대응/파생 |
| Product.revenue | Revenue 파생식 | 대응/파생 |
| Product.fulfillment | products.default_supplier_id/default_schedule_id → product_schedules/schedule_slots | 대응/파생 |
| Product.lastCheckedAt | sales_listings.observed_at 집계 | 대응/파생 |
| Product.stale | channel_connections.last_success_at/상태 + sales_listings.observed_at으로 파생 | 대응/파생 |
| SalesOption.id | sale_options.id | 대응/파생 |
| SalesOption.revision | sale_options.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| SalesOption.productId | sale_options.product_id | 대응/파생 |
| SalesOption.name | sale_options.name | 대응/파생 |
| SalesOption.sku | option_components.sku_id → skus.code(단일 구성일 때; 복수는 components) | 대응/파생 |
| SalesOption.components | option_components(sale_option_id, sku_id, units) → skus.code | 대응/파생 |
| SalesOption.fulfillment | sale_options.supplier_override_id/schedule_override_id, NULL은 products.default_* 상속 | 대응/파생 |
| SalesOption.supplyCost | 기존 숫자 이력과 R39 value/cleared 후보의 현재판 투영 | T277-36 저장·reader 전환 대기 |
| SalesOption.revenue | Revenue 파생식 | 대응/파생 |
| SalesOption.todoCount | exception_targets→order_items.sale_option_id 집계 | 대응/파생 |
| SupplyCost.amount | 행 없음은null, 유효 수치는Money(0원 포함), 비움판은null. value_state=value/cleared 후보 | R39 조건부 동의·T277-36 저장 대기 |
| SupplyCost.recordedAt | 행 없음만null. 수치/비움은 서버가 확정한 시각 | 기존 수치 원본+비움판 T277-36 저장 대기 |
| SupplyCost.effectiveFrom | 행 없음/최초 수치만null. 이후 수치·비움은 recordedAt와 같은 경계 | R39 조건부 동의·T277-36 저장 대기 |
| Revenue.period | API from/to 또는 KST [오늘-29일 00:00, 내일 00:00), UTC 변환; DB-INVARIANT-09 | 대응/파생 |
| Revenue.salesAmount | SUM(order_items.gross_line_krw-discount_line_krw), orders.paid_at 기간, 취소/반품 확인/EXCHANGE_REPLACEMENT 제외; price_basis 미확인 금액 제외 | 대응/파생 |
| Revenue.supplyCostAmount | 위 집합에서 유효 option_cost_versions.amount_krw × order_items.quantity(구성/배수는 해당 옵션 스냅샷), 공급가 미상 제외 | 대응/파생 |
| Revenue.salesLessSupplyCost | 공급가가 있는 동일 판매 부분집합의 salesAmount - supplyCostAmount. 전체 판매 합계와 부분집합 차액을 혼동하지 않음 | 대응/파생 |
| Revenue.unknownAmountCount | gross_line_krw/discount_line_krw/price_basis 미확인 건수 | 대응/파생 |
| Revenue.missingCostSaleCount | 행 없음 또는 해당 결제시각 유효 공급가판이cleared인 판매 건수. 0원 제외 | T277-36 reader 전환 선행 |
| Revenue.cancelCount | 원 결제 기간 order_items.cancel_confirmed_at IS NOT NULL 건수 | 대응/파생 |
| Revenue.returnCount | 원 결제 기간 order_items.return_confirmed_at IS NOT NULL 건수 | 대응/파생 |
| Revenue.asOf | DB 조회 스냅샷 시각 | 대응/파생 |
| Revenue.stale | 관련 channel_connections.state/last_success_at 및 external_observed_at으로 파생 | 대응/파생 |
| Listing.id | sales_listings.id | 대응/파생 |
| Listing.revision | sales_listings.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| Listing.productId | 활성 승인 mapping_rules.sale_option_id → sale_options.product_id; 미연결 null | 대응/파생 |
| Listing.salesOptionId | 활성 승인 mapping_rules.sale_option_id; 미연결 null | 대응/파생 |
| Listing.connectionId | sales_listings.sales_source_id → channel_connections.sales_source_id | 대응/파생 |
| Listing.salesChannel | sales_sources.label | 대응/파생 |
| Listing.externalProductId | sales_listings.external_product_id | 대응/파생 |
| Listing.externalOptionId | sales_listings.external_option_id(보조) | 대응/파생 |
| Listing.externalProductName | sales_listings.product_name_raw | 대응/파생 |
| Listing.externalOptionText | sales_listings.option_text_raw | 대응/파생 |
| Listing.mappingState | sales_listings.mapping_state | 대응/파생 |
| Listing.quantityMultiplier | mapping_rules.quantity_multiplier(미연결은 전달 기본 1, 저장 규칙 아님) | 대응/파생 |
| Listing.price | sales_listings.price_krw | 대응/파생 |
| Listing.rawSaleState | sales_listings.sale_status_raw | 대응/파생 |
| Listing.lastCheckedAt | sales_listings.observed_at | 대응/파생 |
| Listing.stale | 관측 시각 + 연결 상태 파생 | 대응/파생 |
| Listing.waitingOrderCount | order_items.listing_id → fulfillment_runs.state=매칭필요/발주대기 COUNT | 대응/파생 |
| Listing.nextDispatchAt | 매핑 옵션의 유효 product_schedules → schedule_occurrences.scheduled_at MIN | 대응/파생 |
| Listing.suggestions | mapping_proposals(candidate_option_id, input_revision, status, origin, confidence) | 대응/파생 |
| Listing.externalUrl | provider+external_product_id로 허용 판매처 URL 생성; 저장 열 아님 | 대응/파생 |
| Connection.id | channel_connections.id | 대응/파생 |
| Connection.revision | channel_connections.mutation_revision, ConnectionScheduleSettings와 같은 root. HTTP validator 아님 | R53 수용·T277-17 저장/소비자 검증 선행 |
| Connection.provider | channel_connections.provider → toss_shopping 직렬화 | 대응/파생 |
| Connection.externalAccountId | channel_connections.external_account_id | 대응/파생 |
| Connection.name | sales_sources.label | 대응/파생 |
| Connection.state | channel_connections.state | 대응/파생 |
| Connection.capabilities | connection_operations(operation_kind, method, execution_location, enabled) + 검증된 어댑터 registry | 대응/파생 |
| Connection.credentialConfigured | credential_ref 존재 여부(값/참조 비노출) | 대응/파생 |
| Connection.credentialExpiresAt | channel_connections.expires_at | 대응/파생 |
| Connection.lastSuccessAt | channel_connections.last_success_at | 대응/파생 |
| Connection.nextCollectionAt | channel_connections.next_collect_at | 대응/파생 |
| Connection.loginState | 1단계 토스 서버 API의 해당없음 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Connection.disconnectPending | 해제 command_receipts.status + 진행 jobs/계정 lease 파생 | 대응/파생 |
| Connection.failureCode | state_events.reason_code(연결 대상 최신) | 대응/파생 |
| Connection.helpUrl | 어댑터 허용 안내 링크 registry | 대응/파생 |
| Supplier.id | suppliers.id | 대응/파생 |
| Supplier.revision | suppliers.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| Supplier.name | suppliers.name | 대응/파생 |
| Supplier.type | suppliers.kind(supplier/self/3pl) 표시 변환 | 대응/파생 |
| Supplier.channel | suppliers.delivery_channel | 대응/파생 |
| Supplier.contactName | 1:1 supplier_contacts의 worker 제한 복호화→ID 대응 대표 응답 투영, web에 키/contact_ref 없음 | R53 수용·T277-17 저장/worker·소비자 검증 선행 |
| Supplier.phone | 같은 제한 경로의 등록 휴대폰. 승인 출처 전 추정 이관 금지 | R53 수용·T277-17 저장/worker·소비자 검증 선행 |
| Supplier.email | 같은 제한 경로의 선택 이메일. 미등록일 때만 null, 투영 장애503 | R53 수용·T277-17 저장/worker·소비자 검증 선행 |
| Supplier.mode | suppliers.send_mode | 대응/파생 |
| Supplier.templateFileId | suppliers.template_asset_id의 기존 파일 자산 참조, 양식판/새 원본 업로드 아님 | legacy 보존·새 쓰기 제한(§14) |
| Supplier.currentTemplateVersionId | suppliers.current_template_version_id | R79 승인 초안·실제 저장판 대조 대기 |
| Supplier.confirmationDueMinutes | 30~1440 또는null(미설정 유지), 유효 전달 시각+120분 파생 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Supplier.platformName | supplier_connections.platform_name | 대응/파생 |
| Supplier.platformMethod | supplier_connections→execution_scopes에 묶인 커넥터 방식(저장 상세 KG-06) | 수렴 필요 |
| Supplier.rememberedRoomReference | suppliers.last_room_fingerprint(링크 공유만, 파일 공유 null) | 대응/파생 |
| OrderItem.id | order_items.id | 대응/파생 |
| OrderItem.revision | order_items.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| OrderItem.productId | order_items.sale_option_id → sale_options.product_id | 대응/파생 |
| OrderItem.salesOptionId | order_items.sale_option_id | 대응/파생 |
| OrderItem.listingId | order_items.listing_id | 대응/파생 |
| OrderItem.productName | order_items.name_snapshot(본문 name/option_snapshot 표기) | 대응/파생 |
| OrderItem.optionName | order_items.option_snapshot | 대응/파생 |
| OrderItem.connectionId | orders.connection_id | 대응/파생 |
| OrderItem.salesChannel | order_items.sales_source_id → sales_sources.label | 대응/파생 |
| OrderItem.externalOrderId | orders.external_order_id | 대응/파생 |
| OrderItem.externalOrderProductId | order_items.external_order_item_id | 대응/파생 |
| OrderItem.rawState | order_items.external_status_raw | 대응/파생 |
| OrderItem.stateRecognized | 어댑터 상태 허용 집합 포함 여부, 미인식은 자동 중지 | 대응/파생 |
| OrderItem.fulfillmentState | 활성 fulfillment_runs.state | 대응/파생 |
| OrderItem.claimIds | claims.order_item_id 일치 ID 집계 | 대응/파생 |
| OrderItem.quantity | order_items.quantity | 대응/파생 |
| OrderItem.paidAt | orders.paid_at | 대응/파생 |
| OrderItem.orderedAt | orders.ordered_at | 대응/파생 |
| OrderItem.shipmentDueAt | order_items.dispatch_due_at | 대응/파생 |
| OrderItem.recipient | order_recipients → 권한별 RecipientView 투영 | 대응/파생 |
| OrderItem.deliveryMemo | order_recipients.encrypted_memo 복호화·가림 정책 | 대응/파생 |
| OrderItem.supplierId | fulfillment_runs.supplier_id | 대응/파생 |
| OrderItem.batchId | po_assignments.order_item_id → batch_id(활성 assignment) | 대응/파생 |
| OrderItem.tracking | fulfillment_runs.current_shipment_id → shipments | 대응/파생 |
| OrderItem.automationBlockReasons | 원 상태/claim·mapping·tracking reservation·계정 불명·교환 중복 guard 파생 | 대응/파생 |
| OrderItem.isExchangeReplacement | order_items.external_order_type 또는 fulfillment_runs.kind | 대응/파생 |
| OrderItem.replacementOfOrderItemId | fulfillment_runs.prior_run_id → order_item_id, claims.original_item_ref | 대응/파생 |
| OrderItem.exchangeClaimId | fulfillment_runs.replacement_claim_id | 대응/파생 |
| OrderItem.lastCheckedAt | order_items.external_observed_at | 대응/파생 |
| OrderItem.externalUrl | provider+원 ID로 허용 판매처 URL 파생 | 대응/파생 |
| RecipientView.masked | order_recipients.privacy_state/masked_at | 대응/파생 |
| RecipientView.name | order_recipients.encrypted_name 권한별 복호화 또는 null | 대응/파생 |
| RecipientView.phone | order_recipients.encrypted_phone(안심번호 우선) 또는 null | 대응/파생 |
| RecipientView.phoneKind | order_recipients.phone_kind | 대응/파생 |
| RecipientView.postalCode | order_recipients.encrypted_postcode 복호화 또는 null | 대응/파생 |
| RecipientView.address1 | order_recipients.encrypted_address에서 분리 투영 또는 null | 대응/파생 |
| RecipientView.address2 | order_recipients.encrypted_address에서 분리 투영 또는 null | 대응/파생 |
| RecipientView.maskAt | order_recipients.mask_due_at | 대응/파생 |
| Batch.id | purchase_orders.id | 대응/파생 |
| Batch.revision | purchase_orders.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| Batch.supplierId | purchase_orders.supplier_id | 대응/파생 |
| Batch.supplierName | suppliers.name | 대응/파생 |
| Batch.scheduledAt | purchase_orders.scheduled_at | 대응/파생 |
| Batch.state | purchase_orders.state | 대응/파생 |
| Batch.channel | purchase_orders.channel_snapshot | 대응/파생 |
| Batch.includedCount | po_lines COUNT(차수 freeze 목록) | 대응/파생 |
| Batch.excludedCount | po_exclusions COUNT | 대응/파생 |
| Batch.lines | po_lines + po_exclusions → BatchLine | 대응/파생 |
| Batch.confirmationDueAt | purchase_orders.confirmation_due_at | 대응/파생 |
| Batch.deliveredAt | deliveryEvidence와 같은 유효 전달 시도의 성공 사건 시각 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Batch.confirmedAt | freeze 확인 대상 명시 확인을 갖춘 TRN-PO-11/13 전체 전이 기록 시각 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Batch.lockedAt | purchase_orders.locked_at | 대응/파생 |
| Batch.expiresAt | purchase_orders.expires_at 및 portal_grants.expires_at | 대응/파생 |
| Batch.previewFileId | 현재 판·사용가능 미리보기만, 생성 previewBatchRevision 동반·stale이면null | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Batch.deliveryEvidence | delivery_attempts.confirmation_kind | 대응/파생 |
| BatchLine.orderItemId | po_lines.order_item_id 또는 po_exclusions.order_item_id | 대응/파생 |
| BatchLine.productId | po_lines.product_snapshot의 참조 또는 option_snapshot→상품 | 대응/파생 |
| BatchLine.salesOptionId | po_lines.option_snapshot 참조 | 대응/파생 |
| BatchLine.productName | po_lines.product_snapshot 표시명 | 대응/파생 |
| BatchLine.optionName | po_lines.option_snapshot 표시명 | 대응/파생 |
| BatchLine.quantity | po_lines.quantity | 대응/파생 |
| BatchLine.included | po_lines 존재 여부 vs po_exclusions | 대응/파생 |
| BatchLine.exclusionReason | po_exclusions.reason을 공개 enum 코드로 변환. 양식 필수 누락은 TEMPLATE_REQUIRED_EMPTY, 표시 문장은 templateMissingColumns로 조립 | 기존5개 유지·신규 enum/소비자 전환 gate(§15) |
| BatchLine.revision | purchase_orders.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| Tracking.carrierCode | shipments.carrier_code | 대응/파생 |
| Tracking.trackingNumber | shipments.tracking_number_raw(정규화 키는 비노출) | 대응/파생 |
| Tracking.validationState | shipments.validation_result 표시 변환 | 대응/파생 |
| Tracking.validationErrors | shipments.validation_result의 필드 오류 투영 | 대응/파생 |
| Tracking.source | shipments.source | 대응/파생 |
| Tracking.receivedAt | shipments.observed_at | 대응/파생 |
| Tracking.confirmedAt | job_targets.observed_at + fulfillment_runs.dispatched_confirmed_at | 대응/파생 |
| Claim.id | claims.id | 대응/파생 |
| Claim.revision | claims.version (DB-STATE) | 대응/파생 |
| Claim.orderItemId | claims.order_item_id | 대응/파생 |
| Claim.productName | order_items.name_snapshot | 대응/파생 |
| Claim.optionName | order_items.option_snapshot | 대응/파생 |
| Claim.kind | claims.kind/origin(주문 상태 취소 합성) | 대응/파생 |
| Claim.rawState | claims.external_status_raw | 대응/파생 |
| Claim.cancelState | claims.cancel_state | 대응/파생 |
| Claim.returnState | claims.return_state | 대응/파생 |
| Claim.reason | claims 사유 상세 저장 열 미명시(KG-06) | 수렴 필요 |
| Claim.occurredAt | claims.external_created_at(없으면 observed_at + 출처 표시 필요 KG-06) | 수렴 필요 |
| Claim.observedAt | claims.observed_at | 대응/파생 |
| Claim.dueAt | claims.deadline_at | 대응/파생 |
| Claim.supplierResponse | supplier_replies.result/reason | 대응/파생 |
| Claim.supplierRespondedAt | supplier_replies.occurred_at/recorded_at 구별 | 대응/파생 |
| Claim.collectionTracking | 회수 송장 저장 상세 DB 미명시(KG-06) | 수렴 필요 |
| Claim.inspection | supplier_replies.result | 대응/파생 |
| Claim.photoFileIds | supplier_replies.photo_asset_id → file_assets | 대응/파생 |
| Claim.replacementOrderItemId | claims.replacement_run_id → fulfillment_runs.order_item_id | 대응/파생 |
| Claim.refundRawState | claims 외부 환불 snapshot(세부 열 미명시 KG-06) | 수렴 필요 |
| Claim.refundAmount | claims 외부 환불 snapshot(세부 열 미명시 KG-06) | 수렴 필요 |
| Claim.externalUrl | provider+원 claim key 허용 URL 파생 | 대응/파생 |
| Exception.id | exceptions.id | 대응/파생 |
| Exception.revision | exceptions.version (DB-STATE) | 대응/파생 |
| Exception.category | exceptions.category, cause_domain+kind로 판정 | 대응/파생 |
| Exception.kind | exceptions.kind | 대응/파생 |
| Exception.state | exceptions.state | 대응/파생 |
| Exception.productId | exception_targets→order_items→sale_options.product_id | 대응/파생 |
| Exception.salesOptionId | exception_targets→order_items.sale_option_id | 대응/파생 |
| Exception.productName | 대상 order_items/상품 스냅샷 표시명 | 대응/파생 |
| Exception.optionName | 대상 order_items.option_snapshot | 대응/파생 |
| Exception.causeType | exceptions.cause_domain | 대응/파생 |
| Exception.causeId | exceptions.cause_id | 대응/파생 |
| Exception.affectedCount | exception_targets COUNT | 대응/파생 |
| Exception.dueAt | exceptions.due_at | 대응/파생 |
| Exception.urgentAt | exceptions.urgent_at | 대응/파생 |
| Exception.immediate | exceptions.immediate_action | 대응/파생 |
| Exception.deferredUntil | exceptions.snoozed_until | 대응/파생 |
| Exception.reason | 원인 reason_code + 서버 표시 문구(원 PII 미복제) | 대응/파생 |
| Exception.actions | 현재 상태/권한/원인별 허용 operationId 파생 | 대응/파생 |
| Job.id | jobs.id | 대응/파생 |
| Job.revision | jobs.version (DB-STATE) | 대응/파생 |
| Job.kind | jobs.kind | 대응/파생 |
| Job.task | enqueue 불변 typed 입력 snapshot·inputRevision. mutable checkpoint로 재구성 금지 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Job.connectionId | jobs.connection_id | 대응/파생 |
| Job.supplierId | jobs.supplier_connection_id → supplier_connections.supplier_id | 대응/파생 |
| Job.executionLocation | jobs.execution_location | 대응/파생 |
| Job.method | jobs.method | 대응/파생 |
| Job.state | jobs.state | 대응/파생 |
| Job.idempotencyKey | jobs.idempotency_key | 대응/파생 |
| Job.notAfter | 조회 nullable, 현재 attempt의 저장 상한. R47/R48 enqueue의 불변 read_deadline_at·실제 인수 창/명시기한 경계 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Job.confirmationUntil | 현재 attempt의 permit.confirmation_until, permit 전/읽기null | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| Job.attemptId | 현재 job_attempts.id | 대응/파생 |
| Job.scheduledAt | jobs.scheduled_at | 대응/파생 |
| Job.startedAt | 현재 job_attempts.started_at | 대응/파생 |
| Job.completedAt | jobs.finished_at | 대응/파생 |
| Job.retryAt | jobs.available_at(재시도대기에서만) | 대응/파생 |
| Job.replayCount | jobs.confirmed_absent_retry_count | 대응/파생 |
| Job.resultCode | 최신 job_attempt_events.result_code | 대응/파생 |
| Job.updatedAt | jobs.state_changed_at (heartbeat·lease 연장과 구분) | 대응/파생 |
| Job.decisionReason | state_events.reason_code + execution_windows·긴급 기준 판정 문구. 자유 로그 저장 아님. | 대응/파생 |
| Job.supplierConnectionId | jobs.supplier_connection_id | 대응/파생 |
| Job.resumeScheduledAt | 업무 창 이월 reason_code인 경우 jobs.available_at(재개 예정만), 실제 성공 시각 아님; 그 외 null | 대응/파생 |
| Job.urgentAt | job_targets의 주문/차수/클레임과 exceptions.urgent_at 또는 BR-014 파생 | 대응/파생 |
| Job.supplierCutoffAt | 공급처 마감 설정의 정확 저장 열은 DB 미명시(KG-06); 확인 가능한 설정 없으면 null, Job 예정 시각으로 추정 금지 | 수렴 필요 |
| JobLease.job | Job 투영 | 대응/파생 |
| JobLease.leaseId | account_leases.id | 대응/파생 |
| JobLease.attemptId | job_attempts.id | 대응/파생 |
| JobLease.leaseExpiresAt | jobs.lease_expires_at/account_leases.expires_at 동일 선점 transaction | 대응/파생 |
| JobLease.leaseToken | 서버 검증용 임대 capability, 평문 DB 저장 없음; 저장/검증 상세 KG-02 | 수렴 필요 |
| JobLease.mode | 현재 jobs.state/account_leases.external_write_uncertain로 execute/reconcile 파생 | 대응/파생 |
| JobLease.procedure | jobs.procedure_version + 서명 절차 릴리스 저장소 | 대응/파생 |
| JobLease.budget | browser_budget_windows + execution_windows | 대응/파생 |
| JobLease.runnerId | jobs.runner_id / lease_owner 기기 소속 검사 | 대응/파생 |
| JobLease.leaseGeneration | jobs.lease_generation = account_leases.generation = job_attempts.lease_generation | 대응/파생 |
| JobLease.deviceKeyGeneration | runner_devices.key_generation | 대응/파생 |
| JobLease.recoveryEpoch | DB 밖 제어 원장 복구 epoch. DB 저장 상세 아님(KG-02) | 수렴 필요 |
| JobLease.runtimeProof | worker 런타임 서명, DB 열 아님; 직렬화·키 교체 KG-02 | 수렴 필요 |
| Runner.id | runner_devices.id | 대응/파생 |
| Runner.revision | runner_devices.version (DB-STATE) | 대응/파생 |
| Runner.name | runner_devices.device_name | 대응/파생 |
| Runner.os | runner_devices.os | 대응/파생 |
| Runner.version | runner_devices.app_version | 대응/파생 |
| Runner.state | runner_devices.state | 대응/파생 |
| Runner.lastSeenAt | runner_devices.heartbeat_at | 대응/파생 |
| Runner.minimumVersion | runner_devices.min_version_seen + 현재 서버 최소 버전 registry | 대응/파생 |
| Runner.revokePending | runner_devices.revoke_requested_at 존재 + revoked_at null | 대응/파생 |
| Runner.replacementPending | runner_registrations.replacement_confirmed_by + 이전 기기 drain 상태 | 대응/파생 |
| Runner.loginStates | supplier_connections.id → execution_scopes별 실제 세션 점검의 상태/시각. 상세 저장 KG-06 | 수렴 필요 |
| Runner.aiStatus | 실행기 로컬 상태 읽기 보고; 서버 저장 상세 KG-06 | 수렴 필요 |
| Runner.affectedJobCount | 같은 판매자/해당 기기 범위 jobs.execution_location=runner AND state=에이전트대기 AND kind IN(supplier.upload, supplier.tracking) COUNT; 진행 중/주문/예외 제외 | 대응/파생 |
| Runner.availableActions | 대표 권한+runner_devices.state/revoke_requested_at+진행 쓰기로 허용 행동 파생 | 대응/파생 |
| Runner.waitingJobsByKind | 위 대기 Job만 jobs.kind별 GROUP BY COUNT, 현재 공급사 업로드·송장 내려받기 두 유형. 미래 예약·진행 중 작업 제외 | 대응/파생 |
| File.id | file_assets.id | 대응/파생 |
| File.purpose | file_assets.purpose | 대응/파생 |
| File.state | file_assets.inspection_state/deleted_at → API 검사 상태 | 대응/파생 |
| File.name | 정제 표시 파일명 저장 열 DB 미명시(KG-06); 원 파일명에 PII 포함 시 응답 제거 | 수렴 필요 |
| File.mediaType | file_assets.verified_media_type | 대응/파생 |
| File.sizeBytes | file_assets.verified_byte_size | 대응/파생 |
| File.sha256 | file_assets.content_hash | 대응/파생 |
| File.expiresAt | file_assets.delete_due_at=min(asset_order_items 대상 order_recipients.mask_due_at), 업로드 완료/폐기/임시 본 즉시 삭제 중 더 이른 시각 | 대응/파생 |
| File.errors | 검사 거절 상세 보관 열 DB 미명시(KG-06) | 수렴 필요 |
| Intake.id | intakes.id | 대응/파생 |
| Intake.revision | intakes.version (DB-STATE) | 대응/파생 |
| Intake.source | intakes.intake_method | 대응/파생 |
| Intake.state | intakes.state | 대응/파생 |
| Intake.lines | intake_lines(sale_option_id, quantity, row_number) + sales_sources/가격 저장 상세 KG-06 | 수렴 필요 |
| Intake.recipient | intake_lines.encrypted_recipient 권한 투영 | 대응/파생 |
| Intake.paymentConfirmed | intakes.payment_confirmed_at IS NOT NULL | 대응/파생 |
| Intake.paymentConfirmedAt | intakes.payment_confirmed_at | 대응/파생 |
| Intake.paymentDueAt | intakes.payment_due_at | 대응/파생 |
| Intake.duplicateSuspected | 정규화 전화 연락처+같은 상품 24h 후보 파생, 자동 병합 아님 | 대응/파생 |
| Intake.duplicateIntakeIds | 동일 판매자 내 위 후보 ID | 대응/파생 |
| Intake.fieldConfidence | intake_lines.field_confidence | 대응/파생 |
| Intake.errors | intake_lines.field_errors | 대응/파생 |
| Intake.orderItemIds | intakes.registered_order_id → order_items.order_id | 대응/파생 |
| AITask.id | ai_tasks.id | 대응/파생 |
| AITask.revision | ai_tasks.version (DB-STATE) | 대응/파생 |
| AITask.kind | ai_tasks.kind | 대응/파생 |
| AITask.kindVersion | ai_tasks.kind_version | 대응/파생 |
| AITask.state | ai_tasks.state | 대응/파생 |
| AITask.maskedInput | ai_tasks.redacted_input | 대응/파생 |
| AITask.candidates | listing/옵션 후보 registry, ai_tasks 입력 판 연결; 저장 상세 KG-07 | 수렴 필요 |
| AITask.outputSchema | ai_tasks.output_schema_version → 배포 스키마 registry | 대응/파생 |
| AITask.expiresAt | ai_tasks.expires_at(대기 생성+7일/제안도착+7일) | 대응/파생 |
| AITask.proposal | ai_tasks.validated_proposal/confidence/provider + proposal_arrived_at | 대응/파생 |
| Notification.id | notifications.id | 대응/파생 |
| Notification.eventId | notifications.event_id | 대응/파생 |
| Notification.kind | notifications.kind | 대응/파생 |
| Notification.productId | notifications.product_id | 대응/파생 |
| Notification.productName | product_id 또는 order_item_id 스냅샷 표시명 | 대응/파생 |
| Notification.targetType | notifications의 order_item_id/exception_id FK 종류 | 대응/파생 |
| Notification.targetId | notifications.order_item_id/exception_id 및 event 대상 | 대응/파생 |
| Notification.title | kind+가린 event payload로 표시 문구 파생 | 대응/파생 |
| Notification.occurredAt | notifications.created_at / state_events.occurred_at(의미 차이 KG-05) | 수렴 필요 |
| Notification.dueAt | 연결 exceptions.due_at 또는 order_items.dispatch_due_at | 대응/파생 |
| Notification.readAt | notifications.read_at | 대응/파생 |
| Notification.resolvedAt | 연결 exceptions.resolved_at(알림 읽음과 별개) | 대응/파생 |
| CommandReceipt.commandId | command_receipts.id | 대응/파생 |
| CommandReceipt.state | command_receipts.status → accepted | 대응/파생 |
| CommandReceipt.resourceId | command_receipts.response_ref 대상 | 대응/파생 |
| CommandReceipt.jobIds | 동일 command correlation의 jobs.id | 대응/파생 |
| CommandReceipt.acceptedAt | command_receipts.received_at | 대응/파생 |
| Activity.id | state_events.id 또는 job_attempt_events.id/전달·다운로드 감사 ID | 대응/파생 |
| Activity.occurredAt | state_events.occurred_at(기록 시각과 구분) | 대응/파생 |
| Activity.actorType | state_events.actor_id + 서버 인증 actor 분류 | 대응/파생 |
| Activity.actorId | state_events.actor_id | 대응/파생 |
| Activity.targetType | state_events.domain | 대응/파생 |
| Activity.targetId | state_events domain에 맞는 FK | 대응/파생 |
| Activity.operationId | command_receipts.operation_kind + correlation_id로 파생 | 대응/파생 |
| Activity.method | jobs.method / delivery_attempts.channel / 명령 출처 | 대응/파생 |
| Activity.result | state_events.to_state/reason_code 또는 job_attempt_events.result_code | 대응/파생 |
| Activity.verificationAt | job_targets.observed_at/fulfillment_runs.dispatched_confirmed_at | 대응/파생 |
| Activity.evidenceFileIds | job_attempt_events.masked_evidence_asset_id | 대응/파생 |
| Activity.traceId | state_events.correlation_id | 대응/파생 |
| PortalBatch.batchId | portal_grants.batch_id → purchase_orders.id | 대응/파생 |
| PortalBatch.revision | purchase_orders.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| PortalBatch.supplierName | portal_grants.supplier_id → suppliers.name | 대응/파생 |
| PortalBatch.sellerName | 인증된 seller_id → sellers.name | 대응/파생 |
| PortalBatch.scheduledAt | purchase_orders.scheduled_at | 대응/파생 |
| PortalBatch.confirmationDueAt | purchase_orders.confirmation_due_at | 대응/파생 |
| PortalBatch.state | purchase_orders.state | 대응/파생 |
| PortalBatch.readOnly | portal_grants.locked_at 또는 purchase_orders.locked_at | 대응/파생 |
| PortalBatch.expiresAt | portal_grants.expires_at | 대응/파생 |
| PortalBatch.lines | grant 소속 po_lines→fulfillment_runs/order_items→PortalLine | 대응/파생 |
| PortalLine.orderItemId | po_lines.order_item_id | 대응/파생 |
| PortalLine.revision | order_items.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| PortalLine.productName | po_lines.product_snapshot | 대응/파생 |
| PortalLine.optionName | po_lines.option_snapshot | 대응/파생 |
| PortalLine.quantity | po_lines.quantity | 대응/파생 |
| PortalLine.recipient | 권한 grant 확인 뒤 order_recipients 투영 | 대응/파생 |
| PortalLine.deliveryMemo | order_recipients.encrypted_memo 복호화/가림 | 대응/파생 |
| PortalLine.dueAt | order_items.dispatch_due_at | 대응/파생 |
| PortalLine.fulfillmentState | fulfillment_runs.state | 대응/파생 |
| PortalLine.writeLocked | fulfillment_runs.portal_locked_at / 송장반영중 이후 상태 | 대응/파생 |
| PortalLine.tracking | current_shipment_id → shipments | 대응/파생 |
| PortalReturn.claimId | portal_grants.claim_id | 대응/파생 |
| PortalReturn.orderItemId | portal_grants.order_item_id | 대응/파생 |
| PortalReturn.revision | claims.version | 대응/파생 |
| PortalReturn.productName | order_items.name_snapshot | 대응/파생 |
| PortalReturn.optionName | order_items.option_snapshot | 대응/파생 |
| PortalReturn.quantity | order_items.quantity | 대응/파생 |
| PortalReturn.reason | claims 사유 저장 상세 KG-06 | 수렴 필요 |
| PortalReturn.collectionTracking | 회수 송장 저장 상세 KG-06 | 수렴 필요 |
| PortalReturn.returnState | claims.return_state | 대응/파생 |
| PortalReturn.inspection | supplier_replies.result | 대응/파생 |
| PortalReturn.photoFileIds | supplier_replies.photo_asset_id | 대응/파생 |
| PortalReturn.expiresAt | portal_grants.expires_at=claims.closed_at+7일; 종결 전 null | 대응/파생 |
| PortalAccess.grantId | portal_grants.id | 대응/파생 |
| PortalAccess.sellerName | sellers.name(인증 뒤) | 대응/파생 |
| PortalAccess.supplierName | suppliers.name(인증 뒤) | 대응/파생 |
| PortalAccess.kind | portal_grants.purpose(order/return) 표시 변환 | 대응/파생 |
| PortalAccess.batchId | portal_grants.batch_id | 대응/파생 |
| PortalAccess.claimId | portal_grants.claim_id | 대응/파생 |
| PortalAccess.orderItemId | portal_grants.order_item_id | 대응/파생 |
| PortalAccess.expiresAt | portal_grants.expires_at | 대응/파생 |
| PortalAccess.readOnly | portal_grants.locked_at + 대상 상태 | 대응/파생 |
| PortalAccess.csrfToken | scope-bound 세션 보안 값. DB 열 미복제 | 대응/파생 |
| RunnerBudget.accountId | execution_scopes.id(판매처/공급사 계정 XOR) | 대응/파생 |
| RunnerBudget.windowStart | browser_budget_windows.window_started_at | 대응/파생 |
| RunnerBudget.windowEnd | browser_budget_windows.window_ends_at | 대응/파생 |
| RunnerBudget.remainingMinute | 해당 계정 최소 허용 분당 한도 - minute_count | 대응/파생 |
| RunnerBudget.remainingHour | 시간 한도 - hour_count | 대응/파생 |
| RunnerBudget.remainingWindow | 600 또는 낮춘 한도 - page_count | 대응/파생 |
| RunnerBudget.blockedUntil | browser_budget_windows.blocked_until | 대응/파생 |
| RunnerBudget.retryAt | jobs.available_at 및 차단 간격 파생 | 대응/파생 |
| Preparation.readyProductCount | DB-INVARIANT-10: 활성 판매 상품 중 활성 옵션 모두 구성 SKU/동일 공급처/유효 스케줄이 있는 상품 COUNT | 대응/파생 |
| Preparation.activeProductCount | 중지/삭제 제외, 직접/SNS 포함 상품 COUNT | 대응/파생 |
| Preparation.asOf | DB 조회 스냅샷 시각 | 대응/파생 |
| ScheduleSettings.revision | schedule_settings.mutation_revision, 공통 설정·슬롯 전체 교체의 실질 변경에 단일 증분/no-op 유지. HTTP validator 아님 | R53 수용·T277-17 저장/소비자 검증 선행 |
| ScheduleSettings.defaultTimes / ScheduleSettingsUpdate.defaultTimes | schedule_default_slots(seller_id,position,local_time). KST HH:MM 1~24개·중복 없음, 입력 위치 저장→position 오름차순 응답 | R53 수용·T277-17 저장/순서 검증 선행 |
| ConnectionScheduleSettings.revision / ConnectionScheduleUpdate.expectedRevision | Connection.revision과 같은 channel_connections.mutation_revision. 실제 시험/해제 전제 변경 뒤 이전 판412, 순수 관측 제외 | R53 수용·T277-17 저장/소비자 검증 선행 |
| ScheduleSettings.timezone | sellers.timezone=Asia/Seoul | 대응/파생 |
| ScheduleSettings.collectLeadMinutes | BR-006 상수 45, schedule_occurrences.collect_at=scheduled_at−45분 | 대응/파생 |
| ScheduleSettings.connections[].optionalCollectionEnabled | 명시 connectionId/해당 revision 범위의 값. 전역 상속/덮어쓰기 없음 | R44·T277-17 저장 선행 |
| ScheduleSettings.connections[].optionalCollectionMinutes | 명시 connectionId/해당 revision 범위의 값. 전역 상속/덮어쓰기 없음 | R44·T277-17 저장 선행 |
| ScheduleSettings.connections[].autoOrderAck | 명시 connectionId/해당 revision 범위의 값. 전역 상속/덮어쓰기 없음 | R44·T277-17 저장 선행 |
| ScheduleSettings.browserWindow | execution_scopes→execution_windows(start_local, end_local, ends_next_day, timezone) | 대응/파생 |
| Import.id | 검증/반영 접수 command_receipts.id 표현; 전용 import 집계/동일 파일 중복 저장 KG-06 | 수렴 필요 |
| Import.revision | 검증 스냅샷 CAS 판; 저장 KG-06 | 수렴 필요 |
| Import.kind | file_assets.purpose와 검증 종류 | 대응/파생 |
| Import.fileId | file_assets.id | 대응/파생 |
| Import.state | 검증 Job/command_receipts.status에서 파생 | 대응/파생 |
| Import.validRowCount | intake_lines.field_errors 빈 행 또는 상품/송장 검증 통과 행 COUNT | 대응/파생 |
| Import.invalidRowCount | 오류 행 COUNT | 대응/파생 |
| Import.ignoredColumns | 해석기 결과. 저장 상세 KG-06 | 수렴 필요 |
| Import.rows | intake_lines.row_number/field_errors/field_confidence 및 상품·송장 검증 행 모델 KG-06 | 수렴 필요 |
| ImportRow.rowId | intake_lines.id 또는 상품·송장 검증 행 ID(저장 KG-06) | 수렴 필요 |
| ImportRow.rowNumber | intake_lines.row_number/업로드의 원 행 번호 | 대응/파생 |
| ImportRow.revision | 행 수정 CAS 판 저장 KG-06 | 수렴 필요 |
| ImportRow.state | 검증 오류/이미 반영한 원 키로 파생 | 대응/파생 |
| ImportRow.intakeId | intake_lines.intake_id(주문 행만) | 대응/파생 |
| ImportRow.errors | intake_lines.field_errors 또는 동일 형식 검증 오류 | 대응/파생 |
| ImportRow.values | intake_lines와 암호화 수취인 입력; 상품·송장오류행값저장 KG-06 | 수렴 필요 |
| SupplierPlatformConnection.id | supplier_connections.id | 대응/파생 |
| SupplierPlatformConnection.revision | supplier_connections.mutation_revision 독립 쓰기 root 후보·전파 DAG, HTTP validator 아님 | R42/R43 수용·T277-17 저장 선행 |
| SupplierPlatformConnection.supplierId | supplier_connections.supplier_id | 대응/파생 |
| SupplierPlatformConnection.platformName | supplier_connections.platform_name | 대응/파생 |
| SupplierPlatformConnection.externalAccountId | browser/manual nullable 유지, 미확인 외부 ID로 임의 권한 생성 금지 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| SupplierPlatformConnection.method | execution_scopes의 공급사 작업 방식(설정 저장 상세 KG-06) | 수렴 필요 |
| SupplierPlatformConnection.loginState | 현재 기기/키세대/epoch/scope의 session_check 인증 완료·발급 순서 최신 보고 | R43/R44/R45 표현·해당 저장/소비자 후속 검증 선행 |
| SupplierPlatformConnection.externalUrl | 플랫폼 허용 origin registry로 생성; 임의 사용자 URL 금지 | 대응/파생 |
| SupplierPlatformConnection.lastTrackingJobId | supplier_connection_id 같은 jobs.kind=supplier.tracking 최신 실제 Job.id | 대응/파생 |
| SupplierPlatformConnection.lastTrackingState | 그 Job.state(건너뜀도 그대로) | 대응/파생 |
| SupplierPlatformConnection.lastTrackingScheduledAt | 그 Job.scheduledAt, 결과 시각 아님 | 대응/파생 |
| SupplierPlatformConnection.lastTrackingSuccessAt | 실제 성공 supplier.tracking jobs.finished_at MAX, 없으면 null | 대응/파생 |
| SupplierPlatformConnection.nextTrackingScheduledAt | 그 계정의 등록된 미래 supplier.tracking jobs.scheduled_at MIN, 없으면 null | 대응/파생 |
| SupplierPlatformConnection.skipReason | 해당 Job state_events.reason_code 표시 문구 | 대응/파생 |
| SupplierPlatformConnection.nextUploadScheduledAt | 현재 계정의 미래 supplier.upload jobs.scheduled_at MIN, 없으면 null. 실행 성공과 구분 | 대응/파생 |

## 10. Figma 승인 근거·상태/슬롯 대조

공식 Figma 커넥터 세션 `9e0742d6-9ad7-4282-b852-9e299fd539d5`. 파일 QOAkekHUgPFNWlHx5S6K8O의 22 확정 페이지(1:11) 구조·아래 대표 화면의 design context/렌더·prototype interaction을 읽었다. 화면 전체의 시각/접근성 검수·서버 실행 검증은 아니다. 흐름 01 큰 화면 sparse 응답은 하위 212:9416을 다시 읽었다. 시안 숫자·연락처·상품 가격은 예시로만 썼다.

| 흐름·관찰 | 노드 | 확인 슬롯/상태 → API·DB |
| --- | --- | --- |
| 01 · 2026-12-13 08:02Z까지 | 212:9333 → 212:9416 | 상품·옵션/SKU/공급처/발주 시각·빠진 값·묶어 보기 → listProducts/listListings/savePreparationRows; sale_options/option_components/suppliers/product_schedules |
| 02 · 같은 시각 | 228:6580, 228:6904 | 열린 차수/상품별 수량/제외 사유/이대로 보내기/모두 확인 → dispatchBatches/getBatch/submitPortalReply; purchase_orders/po_lines/po_exclusions/supplier_replies |
| 03 · 같은 시각 | 269:5074 | 취소완료·응답기한·출고 중지/이미출고 → getClaim/recordClaimSupplierFact; claims/supplier_replies/shipments |
| 04 · 같은 시각 | 296:11978 | 송장 중복 대상/원인 재검증 실패/수정 결과 → getException/revalidateException/recordTracking; exceptions/tracking_reservations/job_targets |
| 05 · 같은 시각 | 324:15127 | 반품 할 일/진행/종료, 도착·검수 정상/이상/사진 → listClaims/recordClaimSupplierFact/uploadFile/syncClaim; claims/supplier_replies/file_assets |
| 06 승인 공유 뒤 · 2026-12-13 08:42Z | 350:7976 → 350:8430,350:8681,350:12297,350:8798 | 상품 더하기/선택 옵션·판매 경로 가격/대화 수량·받는 사람/48시간·결제 2버튼/행별 연락처 오류/주소 없는 초안/중복 폐기·따로 등록 → createIntake/confirmIntake/confirmIntakePayment/correctImportRow/commitImport/discardIntake; intakes/intake_lines/orders/order_items |

흐름 06 확정 전달 출처는 개발 총괄 R17 [확정 목차351:10039](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=351-10039)와 [흐름 06 350:7976](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=350-7976), `/Users/hellground/dev/sellerOrder/03_outputs/T236-60/개발-인계.md` 및 `T236-61/개발-인계.md`다. 링크 전달 대기였던 KnownGap은 해소했다. 여러 상품은 lines[]로, 주문서 제출/붙여넣기는 확인필요, 직접/엑셀은 입력자 확인, 미결제는 결제대기, 행 오류는 수정 후 재검사·실패 행 미등록, 중복은 의심 표시 후 대표 판단으로 대조했다. 받는 사람 우편번호는 화면 필수가 아니므로 등록 DTO에서 선택 값이며 수취인 이름/연락처/주소 필수다.

보충 시안의 최종 출처는 `/Users/hellground/dev/sellerOrder/03_outputs/T236-63/개발-인계.md` r4다. 22 확정 흐름 01~06과 보충 10장이 1단계이며, 브라우저 판매처 업무 시간(358:2)은 2단계 참고로 제외했다. 공식 커넥터로 358:1831(공급사 송장 확인 건너뜀), 358:1968(업무 시작까지 미룸), 358:372(꺼짐), 358:492(업데이트 필요)의 렌더와 필드를 재조회했다(2026-12-13 08:56Z 이후). Runner.waitingJobsByKind/affectedJobCount는 해당 기기의 대기 Job을 업로드/송장 내려받기별로 세며 주문·예외·이미 진행 중인 작업·미래 예약은 제외한다. availableActions는 꺼짐/업데이트필요에서도 대표의 연결 끊기·새 기기 연결을 표현한다. SupplierPlatformConnection의 실제 송장 Job.state/scheduledAt/lastSuccess/nextScheduled를 분리하고 Job.decisionReason/getManualAction으로 다음 업무 시작과 긴급 기준 비교를 설명한다. 예정 재개를 실제 성공이나 송장 건수로 추정하지 않는다. 기존 보충 세 곳의 수정 중 공백은 r4 대조로 해소했다. 시안 예시 숫자는 규범 기본값이 아니다.

## 11. Known Gaps·구현 인계

| ID | 남은 사실/미정 | 영향 화면/operation | 담당 | 수렴 전 조건 |
| --- | --- | --- | --- | --- |
| KG-01 <a id="kg-01"></a> | 포털 OTP·휴대폰 확인 업체/비용·실제 본인 확인 강도·코드 시도/세션 TTL·오프라인 임시 입력 정리 | SCR-07; requestPortalChallenge/verifyPortalChallenge/포털 파일·회신 | 인프라·API | 링크·등록 번호·grant 범위는 확정. OTP 5분/5회 등은 제안으로만 유지. 업체/P3 권한·만료·offline 음성 시험. |
| KG-02 <a id="kg-02"></a> | 런타임 봉투 직렬화/알고리즘/키 교체·신뢰 키, nonce/1회 secret 응답 재생, lease/확인 timeout 실측·승인된 R45~R48 읽기 상한/만료 전이의 실제 DB/F-2 구현 검증, DB 밖 제어 원장 장애 원자성/epoch | SCR-03/09/11; pairRunner/issueRunnerToken/claimJob/startJobWrite/renewJobLease/submitJobResult/revokeRunner | 개발 총괄·API·인프라·DB·DevOps | INFRA-draft-3와 R21 방향 일치, 임대/확인 수치5분/30초/120초·절차 Ed25519는 기술 제안. 유효 임대·세대 검사/확인 drain·옛 결과 거절을 P3 실행 검증. |
| KG-03 <a id="kg-03"></a> | 토스 실호출 0: 가격/할인 단가·합계, 날짜 필터, 즉시 취소·교환 연계·option ID·단건 검증 시차/실제 한도 | SCR-01/03/05/06/08/13; 토스 관련 operation | 개발 총괄·커넥터 | P-00~17 결과로 verified 승격. 미확인 금액 null/원 교환 연계 없으면 중복 의심·자동 병합 금지. 외부 판매자 통합솔루션 계약 별도. |
| KG-04 <a id="kg-04"></a> | 카카오 PC 콜백 실기, 방 이름 미제공, 공급사 플랫폼 API/절차·발송 업체 결과 조회/멱등 기능 | SCR-04/06/08; prepareBatchShare/receiveKakaoShareCallback/retryBatchDelivery | 개발 총괄·인프라·디자인 | 공식 헤더/3초 응답만 문서 확인. 공급사 플랫폼은 대상별 검증 전 conditional. 방 표시는 비교 ID/대표 표시로 기획·디자인 문구 수렴. |
| KG-05 <a id="kg-05"></a> | PC 알림 30일 보관은 기술 제안, 정확 cursor 순서/재생 TTL/다중 채널 수신 확인·연결 p95 목표 미실측 | SCR-01/09/11; listNotifications/streamNotifications/registerDesktopSubscription | API·DB·인프라 | 저장 ID+SSE 복구·휴대폰/PC Web Push 경계 대조. INFRA의 Mac 알림 문구는 재수렴 필요. TTL 만료 뒤 전체 조회, 원 업무 기록과 분리. P3 유실/중복/권한 거부 시험. |
| KG-06 <a id="kg-06"></a> | G09-D/E/F/G/J/K/L 등 저장/표현 잔여 | §9 baseline, T277-17 후속 | API·DB·풀스택 | A/B/C/H/I 외부 계약은 R43·R44·R45로 교정했으나 해당 저장/실제 시험은 KG-12로 분리. 나머지 G09 전체 해소를 선언하지 않음. |
| KG-07 <a id="kg-07"></a> | AI 원자 인수 저장, 로컬 IPC·설정 화면 열기·미확인 CLI 제약 | SCR-05/10/11/12; claimAITask/submitAIResult | API·DB·개발 총괄 | TECH_REVIEW X-4에서 claimAITask 원자 인수를 채택했다. 인수 기기·시도·세대·만료 저장 형태는 C-03 DB 보강 대상이다. 제출 UUID 멱등은 인수와 구분한다. |
| KG-08 <a id="kg-08"></a> | 공개 주문서 기본 만료·노출/배포 관문 | SCR-10; create/get/submitOrderForm | 기획·API·DB | 폐기/미확인 PII·5년 기록/탈퇴30일 기간은 PR #4·R38로 해소. form 기본TTL은 계속 별도, 로컬 기간 공개 입구 비개방 유지. T277-26/27 실제 파기·복구는 별도. |
| KG-09 <a id="kg-09"></a> | 공급가 비움의 저장·reader 전환 대기 | SCR-13; updateSupplyCost/SupplyCost/Revenue | T277-36 DB, API·BE | R38 정책/R39 표현 동의 반영. null clear·0원·무변경/구간은 §11 공급가 절, API의 POLICY_UNRESOLVED 차단은 제거. value_state=value/cleared 후보와 제약·CAS·과거 핀·구 reader 비NULL 전환 전 새 writer 개방 금지. 현 DB 지원 완료 아님. |
| KG-10 <a id="kg-10"></a> | G11-A~D API 표현 교정, 저장/경합·실제 카카오 대기 | SCR-11; 인증·문서·재동의·종료/callback | T277-34 DB, API·BE | 정확 TTL·원 source proof/receipt·최신 배포판 경쟁·불변 최초 유효 효력·재동의 별도 문맥/receipt/CAS·callback 귀속. AUTH-1 구현 병합 전, 기존 DDL이 충분하다고 가정하지 않음. T277-26/27 실제 파기·원장/복구 별도. |
| KG-11 <a id="kg-11"></a> | 공개 목록 DTO/입력 표현 교정, 제출 원본 저장 대기 | SCR-10; create/get/submitOrderForm | T277-35 DB, API·BE | source_form_line_id 등 선택/form/접수/옵션을 묶는 복합 FK·UNIQUE·참조 불변 후보, 기존 선택 행 삭제/재연결 금지. 같은 제출 transaction의 현재 소속/판매 가능성 검사·receipt/intake/lines 원자성, 최초 판매자/입금 확인 둘 다NULL. 공개 제출 개방 전. |
| KG-12 <a id="kg-12"></a> | R42/R43 A/B/C/H/I 외부 의미 교정, 저장/파서/F-2·전이 매핑 대기 | 전체 CAS·연결 설정/점검·Job | T277-17(DB), F-1/F-2 API·BE | 독립 mutation root/DAG·설정/연락처/순서 관측·고정 입력/target·미리보기 저장은 T277-17 1차. F-1의 헤더/지문·registry/타입/시험은 draft.4 승인 뒤 소비자 PR. I는 기존 bigint/attempt/permit 근거를 소비하며 새 같은 열 없음. R45 시간상한/담당중 자동해소 정책은 PR23/24로 승인. enqueue 불변 read_deadline_at·예외 FK/유일성·DB catalog·F-2 구현/UI 시험은 후속. 나머지 G09/F-2/M1 해소 승인 아님. |

### 공급가 비움·구간·집계의 외부 의미

`PUT /sales-options/{salesOptionId}/supply-cost`는 body와 amountKrw가 필수다. `{ "amountKrw": null }`은 명시적 비움, `{ "amountKrw": 0 }`은 유효0원이다. 누락 body/키·음수·소수·문자·추가 필드는422, 깨진 JSON은400이다. 성공은 모든 결과에서 **200 `SalesOption`**, `application/json`, `Cache-Control:no-store`, `X-Request-ID`, `Idempotency-Replayed`를 반환한다. `supplyCost`는 해당 접수 결과의 `SupplyCostVersion` 투영이고, 현재 쓰기 판은 상위 `SalesOption.revision`이다. 이 판은 `sale_options.mutation_revision`이며 공급가 이력 ID·행 개수·시각·HTTP ETag가 아니다. 실제 새 공급가판 추가는 옵션 root를 같은 transaction에서 한 번 올리고, 아래 같은 숫자 재입력·clear 무변경은 유지한다. 의존 root 전파는 기존 R42/R43 규칙을 따른다.

| 결과(새 키·유효 CAS) | HTTP/본문 | supplyCost | revision·새 기록 | Idempotency-Replayed |
| --- | --- | --- | --- | --- |
| 최초 실제 숫자 기록(0원 포함) | 200 SalesOption | Money·T0·null | 옵션 판 +1·최초 수치판 추가 | false |
| 후속 다른 숫자 기록/비운 뒤 재입력 | 200 SalesOption | Money·Tn·Tn | 옵션 판 +1·수치판 추가 | false |
| 새 키로 현재 값과 같은 숫자를 다시 입력(0원 포함) | 200 SalesOption | 기존 Money·recordedAt·effectiveFrom 유지 | 옵션 판 유지·새 공급가판0·TRN-PRD-11 없음 | false |
| 수치가 있던 값 실제 비움 | 200 SalesOption | null·Tc·Tc | 옵션 판 +1·비움판 추가 | false |
| 처음부터 미입력인 값 비움 | 200 SalesOption | null·null·null | 판 유지·공급가 행0 유지 | false |
| 이미 빈 값 다시 비움 | 200 SalesOption | 기존 null·Tc·Tc | 기존 판/시각 유지·추가 이력0 | false |
| 동일 키/동일 지문 재생 | 원 결과200 SalesOption | 원 접수 결과 그대로 | 원 접수의 판·시각, 새 효과0 | true |

새 키로 현재 값과 같은 숫자를 다시 입력하거나 빈 값을 다시 비운 정상 무변경은 공급가판·recordedAt/effectiveFrom·옵션 revision을 유지하고 TRN-PRD-11 사건 없이 새 접수 결과만 남기므로 `Idempotency-Replayed:false`다(R67). 비운 뒤 비우기 전과 같은 숫자를 다시 입력하면 `cleared→value`의 실제 변경이므로 새 공급가판을 만들고 옵션 판을 올린다. 숫자0원도 이 규칙을 따르며 null과 구별한다. 같은 키/같은 본문만으로 지문 일치를 가정하지 않는다. 공통 지문에는 경로 대상·의미 쿼리·입력과 **최초 X-Expected-Revision**도 들어간다. 같은 키에 amountKrw나 최초 예상 판을 바꾸거나 헤더를 빠뜨리면409 `IDEMPOTENCY_KEY_REUSED`다. null과0은 서로 다른 입력이다.

검사 순서는 공통 서버의 인증·CSRF·입력·현재 대상 권한·receipt·효과 구조에 맞춘다. 재생과 무변경도 현재 세션/대표·Origin/CSRF·대상 권한 검사를 생략하지 않는다. 아래 순서는 정상 서비스 상태의 요청 검사 우선순위이며 전역 429/503 제어의 새 우선순위를 정하지 않는다.

| 순서 | 조건·겹치는 실패 사례 | HTTP/code·본문 |
| --- | --- | --- |
| 1 | 세션 무효, 대표 아님 | 401 UNAUTHENTICATED 또는403 OWNER_REQUIRED / Problem |
| 2 | Origin/CSRF 실패 + 기존 receipt·변조 키·낡은 판 | 403 CSRF_INVALID / Problem |
| 3 | 멱등키 누락/UUID 형식 오류 + 본문·판 오류 | 400 IDEMPOTENCY_KEY_REQUIRED / BAD_REQUEST / Problem |
| 4 | 깨진 JSON / 본문 미제출·스키마 실패 + 기존 receipt·낡은 판 | 400 BAD_REQUEST / 422 VALIDATION_FAILED / Problem |
| 5 | 현재 대상 없음/타 seller + 기존 receipt·낡은 판 | 404 NOT_FOUND / Problem, 타 seller 존재 미노출 |
| 6 | 같은 키 다른 유효 지문 + CAS 누락·낡은 판 | 409 IDEMPOTENCY_KEY_REUSED / Problem |
| 6 | 같은 키/동일 지문 + 이후 다른 요청이 변경한 현재 판 | 원200 SalesOption, CAS 재검사·새 효과 없음 |
| 7 | 기존 receipt 없는 새 키: 예상 판 누락/형식·범위 오류/현재 판 불일치 | 428 PRECONDITION_REQUIRED / 400 BAD_REQUEST / 412 VERSION_CONFLICT / Problem |
| 8 | CAS 통과 후 실제 변경 또는 같은 숫자 재입력·빈 값 clear | 위 성공 표. 무변경 판정도 CAS 뒤 |

Problem은 공통 필수 `type,title,status,code,traceId,retryable`와 허용 선택 필드만 사용한다. 412의 `currentRevision`은 권한 검증 후 제공 가능한 현재 옵션 root 판이며 새 키와 재조회 결과로 다시 사용자 행동을 시작한다. 현재와 같은 숫자이거나 이미 빈 상태여도 다른 새 키로 오래된 판을 보내면412이고200 무변경으로 숨기지 않는다. 같은 키/동일 지문의 원 결과 재생은 이후 최신값 조회가 아니다. 예를 들어 비움 접수 결과가 revision10·Tc이고 다른 요청으로0원·revision11·Tr가 됐더라도 원 키/본문/최초 판의 재생은 revision10·비움 Tc다. 최초 미입력 clear의 원 결과도 이후 값이 생겼다고 바꾸지 않는다. 최신 상태는 `getSalesOption`으로 별도 조회하고 웹은 과거 재생 판으로 최신 화면을 덮지 않도록 재조회한다. receipt에는 공통 상태/정제 결과 참조를 쓰되 원 판을 식별·복원할 수 있어야 하며 최신 SalesOption만 조회해 원 결과를 대체하지 않는다. MAP-3의 `commands` 정제 결과 참조에는 원 옵션 revision과 원 공급가판 ID(무기록은 NULL)를 보존한다.

처음 실행의 옵션 잠금/CAS 뒤 fresh DB 시각으로 기존 경계보다 증가하는 새 경계를 정하고, 시각 충돌 시 과거 경계를 덮지 않는다. DB 시각·직렬화/증가 보장·충돌 처리는 T277-36 공동 저장 계약/검증 대상이다.

| 상태 | amount | recordedAt | effectiveFrom |
| --- | --- | --- | --- |
| 한 번도 기록한 행 없음 | null | null | null |
| 그 옵션의 최초 수치판 | Money(0원 허용) | 서버 시각 T0 | null(과거 전체 소급) |
| 이후 수치/재입력판 | Money(0원 허용) | 서버 시각 Tn | 같은 Tn |
| 비움판 | null | 서버 시각 Tc | 같은 Tc |

`SupplyCostVersion`과 기존 이름 `SupplyCost`는 위 세 키를 항상 required nullable로 갖는다. `amount`가 수치이면 원시 정수가 아니라 `{currency:"KRW",amount:원단위안전정수}`다. 전부 null인 형태는 **실제 기록/판이 없음**이며 가짜 최초 비움판·시각을 뜻하지 않는다. 실제 기록은 recordedAt가 반드시 UTC Z 시각이고, effectiveFrom:null은 최초 실제 수치판에서만 허용한다. 이후 수치·비움은 effectiveFrom=recordedAt다. JSON Schema는 필드 조합을 검사하며 두 필드 동등성·최초판 자격/한 번·증가 경계는 별도 의미 불변식으로 T277-36/소비자가 보장한다. 이 DTO에는 이력 ID/revision이 없고 CAS는 상위 옵션 판을 쓴다.

수치를 한 번도 적지 않은 옵션에만 최초 수치 소급을 허용한다. 행 없음/이미 비움에 clear를 반복하면200 무변경으로 amount/시각/판/revision을 유지하고 무의미한 비움판을 만들지 않는다. 같은 UUID/digest 재생도 새 판/시각을 만들지 않는다. 금액 기록 뒤 늦게 수집된 과거 결제도 해당 결제 구간을 고르며, 첫 실제 값이 늦게 입력됐을 때 기존 과거 주문 소급 책임을 유지한다. 과거 행과 cost_version_id를 최신값으로 일괄 교체하지 않는다.

검증 사례는 YAML의 완전한 SalesOption 응답 예시 8종과 `x-supply-cost-contract`에 있다. T0 최초9000원 → T1 후속9500원 → Tc 비움 → Tr 0원 재입력의 결제 경계는 다음과 같다.

| 결제 시각 | 적용 공급가·검증 조건 |
| --- | --- |
| 값 최초 입력 전, 아직 공급가 이력0행 | 모름. 최초/반복 미입력 clear는0행·null 시각 유지 |
| 첫 실제 값 입력 후 결제<T0 또는 결제=T0 | 9000원. 첫 실제 값 한 번만 과거 소급 |
| T0 이후~T1 직전 / 정확히 T1 | 9000원 / 9500원 |
| T1 이후~Tc 직전 / 정확히 Tc | 9500원 / 모름 |
| [Tc,Tr) / 정확히 Tr 및 이후 | 모름 / 유효0원, missingCostSaleCount에0원 제외 |
| 최초 값 자체가0원인 별도 옵션 | 유효0원·최초판 소급. 모름과 구별 |

재입력 Tr을 빈 구간/과거 수치판에 소급하지 않는다. 반복 clear·동일 키 재생은 Tc와 이력 수를 유지한다. TRN-PRD-12 검증 거절은 저장/판 변화 없이 필드 이유와 입력을 유지하는 소비자 사례다.

`missingCostSaleCount`는 행 없음과 비움 구간의 판매 건수를 포함하고 유효0원은 제외한다. `supplyCostAmount`·`salesLessSupplyCost`는 유효 수치 공급가가 있는 같은 판매 부분집합만 계산한다. 전체 salesAmount에서 부분집합 비용을 빼 전체 차액처럼 표시하지 않으며 제외 건수를 함께 보인다. 숫자 이력·과거 결제구간 핀·취소/반품/교환 제외는 유지한다. 저장 제안은 R39의 value_state=value/cleared이며 물리 설계는 DB author가 확정한다. 현재 amount 비NULL DDL/구 reader가 이 뜻을 지원한다고 선언하지 않는다.

### 모듈 구현 선행 조건·승인과 분리

| 작업 | 열기 전 필요한 저장/검증 | 개방 시점 |
| --- | --- | --- |
| T277-17 1차 | A/B/C/H의 독립 root/DAG·설정/연락처/점검 순서·typed 불변 입력/target/미리보기. I는 기존 저장 대조, 승인된 읽기 만료·수집 지연의 DB catalog/F-2 구현 별도 | 해당 CAS/CONN/COL/PO/RUN 모듈 쓰기 개방 전 |
| F-1/F-2 소비자 | X-Expected-Revision 파서/지문·오류 registry/Problem·타입·동일 head 시험, R45 종류별 상수·PR23 전이/예외의 DB catalog 및 F-2 구현 시험 | draft.4 승인 뒤 소비자 PR, 해당 기능 개방 전 |
| T277-34 | user→연결→세션/제한문맥→receipt 잠금, fresh DB 시각/최종 권한, TTL·불변 최초 유효 종료/효력 근거, 배포판 경합, 별도 재동의 문맥/receipt/CAS·불명 callback 경계 | **AUTH-1 구현 병합 전**. 그 전 개발 PR은 저장 경로를 닫은 상태만 허용 |
| T277-36 | value/cleared·0/NULL CHECK, 기존 수치/최초판 UNIQUE 보존·옵션 잠금/CAS/증가 경계·과거 핀, 구 reader 전환 | **공급가 새 writer 개방 전** |
| T277-35 | 선택 원본/접수/form/옵션 소속 복합 FK·UNIQUE·참조 불변, 현재 mapping/판매 가능성 재검사·원자 receipt/intake/lines | **공개 주문 제출 개방 전** |
| T277-26/27 | #14의 T277-26 제한 primitive 인수와 계정 전체 물리 파기·원장/백업·복구 차단의 실제 증거를 구별. T277-27·G11 후속과 위 세 저장 작업은 별도 | **실제 전체 파기 증거 전 재가입 차단** |

DB 진행 순서는 코디네이터 R40 입력의 26→17의 1차 G09-A/B/C/H PR→34→36→35다. #14의 제한 인수로 26의 해당 단계만 병합됐고, 17/34/36/35 및 27의 실제 전체 파기 관문을 완료로 바꾸지 않는다. 이 API 표현 합의가 작업 완료/DB 구현·운영 파기 승인·R27 검토 통과를 대신하지 않는다. R50의 공용 오류 registry/Problem·서버 승인 오류 옵션·계약 시험 동기화만 구현 범위에 추가한다. DB.md·스키마/마이그레이션·나머지 기능 구현·인프라/운영/CI scope/워크플로는 수정하지 않는다. 추가 허용된 TECH_SPEC §1-5의 R45 표/규칙만 함께 맞춘다.

이전 r6의 DEC-034/BR-017 3판·TRN-CAN-06·기기 생애·DR-014·준비 수·회수 링크 공백은 지정 r7 커밋으로 해소됐다. 다중 주문 파일 보존의 INFRA KG-04도 4a34b82→0e01ff7 및 INFRA-draft-3에서 해소돼 다시 미정으로 남기지 않았다. 단일 공급처 세트/꺼짐→업데이트필요 TRN-DEV-11도 0e01ff7에서 반영했다. 실행 검증이 필요한 사항과 미정 정책을 구분한다.

P3/P4 인계 시험: 다른 seller/grant/기기 접근 거부, 동일 키/다른 입력 409·CAS 412, 홈/상세/스케줄 동시 차수 1회, 창 끝 직전·직후/자정 넘는 600창, 쓰기 전 취소·응답 유실·임대 만료·옛 세대 결과 거부, 재조회 전 재쓰기 0, 송장 같은 번호 다른 택배사/다른 판매자 분리, 교환 늦게 도착 중복, 포털 부분 잠금/회수 PII 없음·종결+7일, 행 수정/성공 행 재전송/초안 결제 분리, PC cursor 누락/중복·가림 파일 전체 삭제/원장 복구 재적용. 이 시험은 이번 문서 검증 결과가 아니다.

## 12. operation·필드·전이 원본 대조

각 operation의 인증은 §3과 아래 actor, 필드/required는 요청·응답 schema로 연결한다. YAML은 모든 operation에 x-fr-ids/x-screen-ids와 상태 변경의 멱등·허용 전이·guard·오류를 함께 담았다. 공통 오류(400/401/403/404/429/503, 변경 409/410/412/422/428)는 공통 규칙, 개별 오류는 x-error-codes다. 아래 표는 같은 정의로 작성해 이름/형식/코드를 이중 편집하지 않았다.

| operationId | method/path | actor | 요청 schema | 성공 응답 |
| --- | --- | --- | --- | --- |
| startKakaoLogin | GET /auth/kakao/start | public | 없음 | 302:본문 없음 |
| completeKakaoLogin | GET /auth/kakao/callback | public | query + 로그인 거래 쿠키 | 303:본문 없음 |
| logoutSeller | POST /auth/logout | owner | 없음 | 204:본문 없음 |
| submitSignupConsents | POST /auth/signup/consents | signup | SignupConsentSubmission | 204:본문 없음, 200:ConsentReceiptResult |
| getConsentDocuments | GET /auth/consents | consent | 없음 | 200:ConsentContext |
| submitReconsents | POST /auth/reconsents | reconsent | ReconsentSubmission | 204:본문 없음, 200:ConsentReceiptResult |
| requestAccountClosure | POST /auth/account/closure | owner | AccountClosureRequest | 202:AccountClosureReceipt |
| receiveKakaoUnlinkCallback | POST /webhooks/kakao/unlink | callback | KakaoUnlinkNotice | 200:본문 없음 |
| getSession | GET /session | owner | 없음 | 200:Session |
| getCommand | GET /commands/{commandId} | owner | 없음 | 200:Command |
| getDashboard | GET /dashboard | owner | 없음 | 200:Dashboard |
| listProducts | GET /products | owner | 없음 | 200:ProductPage |
| createProduct | POST /products | owner | object | 201:Product |
| getProduct | GET /products/{productId} | owner | 없음 | 200:Product |
| listProductOptions | GET /products/{productId}/options | owner | 없음 | 200:OptionPage |
| createSalesOption | POST /products/{productId}/options | owner | object | 201:SalesOption |
| getSalesOption | GET /sales-options/{salesOptionId} | owner | 없음 | 200:SalesOption |
| updateSupplyCost | PUT /sales-options/{salesOptionId}/supply-cost | owner | object | 200:SalesOption |
| updateProductFulfillment | PUT /products/{productId}/fulfillment | owner | FulfillmentSettings | 200:Product |
| updateOptionFulfillment | PUT /sales-options/{salesOptionId}/fulfillment | owner | FulfillmentSettings | 200:SalesOption |
| listListingConnectionRows | GET /listing-connection-rows | owner | 없음 | 200:ListingConnectionRowPage · 그룹 쓰기 없음(§16) |
| listListings | GET /listings | owner | 없음 | 200:ListingPage |
| createListing | POST /listings | owner | object | 201:Listing |
| updateMapping | PUT /listings/{listingId}/mapping | owner | object | 200:Listing |
| unlinkMapping | DELETE /listings/{listingId}/mapping | owner | 없음 | 200:Listing |
| savePreparationRows | POST /mappings/bulk | owner | object | 200:RowReceipt |
| rejectMappingSuggestion | POST /listings/{listingId}/mapping-suggestion/reject | owner | object | 200:Listing |
| listConnections | GET /connections | owner | 없음 | 200:ConnectionPage |
| createConnection | POST /connections | owner | object | 202:CommandReceipt |
| getConnectionCapabilities | GET /connections/capabilities | owner | 없음 | 200:ConnectionCapabilities |
| getConnection | GET /connections/{connectionId} | owner | 없음 | 200:Connection |
| testConnection | POST /connections/{connectionId}/test | owner | object | 202:CommandReceipt |
| updateConnectionMethods | PUT /connections/{connectionId}/methods | owner | object | 200:Connection |
| disconnectConnection | POST /connections/{connectionId}/disconnect | owner | 없음 | 202:CommandReceipt |
| collectConnection | POST /connections/{connectionId}/collect | owner | 없음 | 202:CommandReceipt |
| refreshProductList | POST /connections/{connectionId}/products/refresh | owner | 없음 | 202:CommandReceipt |
| getScheduleSettings | GET /schedule-settings | owner | 없음 | 200:ScheduleSettings |
| updateScheduleSettings | PUT /schedule-settings | owner | ScheduleSettingsUpdate | 200:ScheduleSettingsResult |
| listSuppliers | GET /suppliers | owner | 없음 | 200:SupplierPage — 현재 대표·seller 범위의 worker 제한 연락처 투영 |
| createSupplier | POST /suppliers | owner | object | 201:Supplier — 현재 권한 재검사·동일 제한 투영 |
| updateSupplier | PUT /suppliers/{supplierId} | owner | object | 200:Supplier — 재생도 현재 권한 재검사·동일 제한 투영 |
| listOrders | GET /orders | owner | 없음 | 200:OrderPage |
| getOrder | GET /orders/{orderItemId} | owner | 없음 | 200:OrderItem |
| recordTracking | PUT /orders/{orderItemId}/tracking | owner | object | 200:OrderItem |
| requestShipmentSync | POST /orders/{orderItemId}/shipment-sync | owner | object | 202:CommandReceipt |
| recordSupplierFact | POST /orders/{orderItemId}/supplier-facts | owner | SupplierFact | 200:OrderItem |
| replaceSupplier | POST /orders/{orderItemId}/supplier-replacement | owner | object | 200:OrderItem |
| decidePreflightFailure | POST /orders/{orderItemId}/preflight-decision | owner | object | 202:CommandReceipt |
| listBatches | GET /batches | owner | 없음 | 200:BatchPage |
| prepareBatches | POST /batches/prepare | owner | object | 202:CommandReceipt |
| getBatch | GET /batches/{batchId} | owner | 없음 | 200:Batch |
| getBatchPreview | GET /batches/{batchId}/preview | owner | 없음 | 200:File |
| dispatchBatch | POST /batches/{batchId}/dispatch | owner | 없음 | 202:CommandReceipt |
| dispatchBatches | POST /batches/dispatch | owner | object | 202:CommandReceipt |
| cancelBatch | POST /batches/{batchId}/cancel | owner | object | 200:Batch |
| retryBatchDelivery | POST /batches/{batchId}/retry | owner | object | 202:CommandReceipt |
| prepareBatchShare | POST /batches/{batchId}/share | owner | 없음 | 201:ShareAttempt |
| markBatchDelivered | POST /batches/{batchId}/delivered | owner | object | 200:Batch |
| confirmKakaoRoom | POST /batches/{batchId}/room-confirmation | owner | object | 200:Batch |
| listClaims | GET /claims | owner | 없음 | 200:ClaimPage |
| getClaim | GET /claims/{claimId} | owner | 없음 | 200:Claim |
| syncClaim | POST /claims/{claimId}/sync | owner | 없음 | 202:CommandReceipt |
| recordClaimSupplierFact | POST /claims/{claimId}/supplier-facts | owner | SupplierFact | 200:Claim |
| prepareClaimMessage | POST /claims/{claimId}/message-share | owner | object | 201:ShareAttempt |
| markClaimMessageSent | POST /claims/{claimId}/message-sent | owner | object | 200:Claim |
| recordReturnHandling | POST /claims/{claimId}/return-handling | owner | object | 200:Claim |
| createReturnPortalLink | POST /claims/{claimId}/portal-link | owner | 없음 | 201:ShareAttempt |
| listExceptions | GET /exceptions | owner | 없음 | 200:ExceptionPage |
| getException | GET /exceptions/{exceptionId} | owner | 없음 | 200:Exception |
| beginException | POST /exceptions/{exceptionId}/begin | owner | 없음 | 200:Exception |
| deferException | POST /exceptions/{exceptionId}/defer | owner | object | 200:Exception |
| revalidateException | POST /exceptions/{exceptionId}/revalidate | owner | 없음 | 202:CommandReceipt |
| listActivities | GET /activities | owner | 없음 | 200:ActivityPage |
| getActivity | GET /activities/{activityId} | owner | 없음 | 200:Activity |
| listNotifications | GET /notifications | owner | 없음 | 200:NotificationPage |
| streamNotifications | GET /notifications/stream | owner | 없음 | 200:string |
| markNotificationRead | POST /notifications/{notificationId}/read | owner | 없음 | 200:Notification |
| registerDesktopSubscription | POST /desktop-subscriptions | owner | object | 201:object |
| removeDesktopSubscription | DELETE /desktop-subscriptions/{subscriptionId} | owner | 없음 | 204:본문 없음 |
| getSupplierTemplate | GET /suppliers/{supplierId}/template | owner | 없음 | 200:SupplierTemplateSettings |
| saveSupplierTemplate | PUT /suppliers/{supplierId}/template | owner | SupplierTemplateSaveRequest | 200:SupplierTemplateSaved |
| inspectSupplierTemplate | POST /suppliers/{supplierId}/template/inspect | owner | object | 200:SupplierTemplateInspection |
| previewSupplierTemplate | POST /suppliers/{supplierId}/template/preview | owner | SupplierTemplateDraft | 200:SupplierTemplatePreview |
| getSupplierItemName | GET /sales-options/{salesOptionId}/supplier-item-names/{supplierId} | owner | 없음 | 200:SalesOptionSupplierItemName |
| saveSupplierItemName | PUT /sales-options/{salesOptionId}/supplier-item-names/{supplierId} | owner | object | 200:SalesOptionSupplierItemName |
| uploadFile | POST /files | owner | object | 201:File |
| uploadPortalFile | POST /portal/files | portal | object | 201:File |
| uploadRunnerEvidence | POST /runner/files | runner | object | 201:File |
| getFile | GET /files/{fileId} | owner | 없음 | 200:File |
| getFileContent | GET /files/{fileId}/content | owner | 없음 | 200:string |
| getPortalFile | GET /portal/files/{fileId} | portal | 없음 | 200:File |
| getPortalFileContent | GET /portal/files/{fileId}/content | portal | 없음 | 200:string |
| getRunnerFile | GET /runner/files/{fileId} | runner | 없음 | 200:File |
| getRunnerFileContent | GET /runner/files/{fileId}/content | runner | 없음 | 200:string |
| createImport | POST /imports | owner | object | 201:Import |
| getImport | GET /imports/{importId} | owner | 없음 | 200:Import |
| commitImport | POST /imports/{importId}/commit | owner | object | 200:RowReceipt |
| getImportTemplate | GET /imports/templates/{templateKind} | owner | 없음 | 200:string |
| listIntakes | GET /intakes | owner | 없음 | 200:IntakePage |
| createIntake | POST /intakes | owner | object | 201:Intake |
| getIntake | GET /intakes/{intakeId} | owner | 없음 | 200:Intake |
| updateIntake | PUT /intakes/{intakeId} | owner | object | 200:Intake |
| confirmIntake | POST /intakes/{intakeId}/confirm | owner | IntakeConfirmed | 200:Intake |
| confirmIntakePayment | POST /intakes/{intakeId}/payment-confirmation | owner | object | 200:Intake |
| discardIntake | POST /intakes/{intakeId}/discard | owner | object | 200:Intake |
| createOrderForm | POST /order-forms | owner | object | 201:OrderForm |
| getPublicOrderForm | GET /public/order-form | publicform | 없음 | 200:PublicForm |
| submitPublicOrderForm | POST /public/order-form/submissions | publicform | object | 201:PublicSubmission |
| listJobs | GET /jobs | owner | 없음 | 200:JobPage |
| getJob | GET /jobs/{jobId} | owner | 없음 | 200:Job |
| reconcileJob | POST /jobs/{jobId}/reconcile | owner | 없음 | 202:CommandReceipt |
| createPairingCode | POST /runner-pairings | owner | object | 201:PairingCode |
| pairRunner | POST /runner/registrations | public | object | 201:RunnerCredential |
| createRunnerChallenge | POST /runner/auth/challenges | public | object | 201:object |
| issueRunnerToken | POST /runner/auth/tokens | public | object | 201:RunnerCredential |
| listRunners | GET /runners | owner | 없음 | 200:RunnerPage |
| revokeRunner | POST /runners/{runnerId}/revoke | owner | 없음 | 202:CommandReceipt |
| heartbeatRunner | POST /runner/heartbeat | runner | object | 200:Runner |
| openRunnerHintChannel | GET /runner/channel | runner | 없음 |  |
| getRunnerBudgets | GET /runner/budgets | runner | 없음 | 200:object |
| claimJob | POST /runner/jobs/claim | runner | object | 200:JobLease, 204:본문 없음 |
| renewJobLease | POST /runner/jobs/{jobId}/lease | runner | LeaseContext | 200:JobLease |
| reportJobProgress | POST /runner/jobs/{jobId}/progress | runner | JobProgress | 200:Job |
| startJobWrite | POST /runner/jobs/{jobId}/write-start | runner | object | 200:WritePermit |
| submitJobResult | POST /runner/jobs/{jobId}/result | runner | JobResultSubmission | 202:CommandReceipt |
| requestHumanCheck | POST /runner/jobs/{jobId}/human-check | runner | object | 201:HumanCheck |
| listHumanChecks | GET /human-checks | owner | 없음 | 200:HumanCheckPage |
| getHumanCheck | GET /human-checks/{humanCheckId} | owner | 없음 | 200:HumanCheck |
| focusHumanCheck | POST /human-checks/{humanCheckId}/focus | owner | 없음 | 202:CommandReceipt |
| resolveHumanCheck | POST /human-checks/{humanCheckId}/resolve | owner | object | 202:CommandReceipt |
| listRunnerCommands | GET /runner/commands | runner | 없음 | 200:RunnerCommandPage |
| completeRunnerCommand | POST /runner/commands/{runnerCommandId}/result | runner | object | 200:RunnerCommand |
| getAIStatus | GET /ai/status | owner | 없음 | 200:AIStatus |
| listAIProposals | GET /ai/proposals | owner | 없음 | 200:AITaskPage |
| acceptAIProposal | POST /ai/proposals/{taskId}/accept | owner | object | 200:AITask |
| rejectAIProposal | POST /ai/proposals/{taskId}/reject | owner | 없음 | 200:AITask |
| listAITasks | GET /ai-tasks | runner | 없음 | 200:AITaskPage |
| claimAITask | POST /ai-tasks/{taskId}/claim | runner | object | 200:AILease |
| submitAIResult | POST /ai-tasks/{taskId}/result | runner | AIResult | 200:AITask |
| reportAIFailure | POST /ai-tasks/{taskId}/failure | runner | object | 200:AITask |
| requestPortalChallenge | POST /portal/access/challenges | public | object | 201:object |
| verifyPortalChallenge | POST /portal/access/verify | public | object | 200:PortalAccess |
| requestPortalRenewal | POST /portal/access/renewal-requests | public | object | 202:object |
| getPortalBatch | GET /portal/batch | portal | 없음 | 200:PortalBatch |
| submitPortalReply | POST /portal/batch/replies | portal | object | 200:RowReceipt |
| getPortalReturn | GET /portal/return | portal | 없음 | 200:PortalReturn |
| submitPortalReturnReply | POST /portal/return/replies | portal | object | 200:RowReceipt |
| listDeliveryCompanies | GET /delivery-companies | owner | 없음 | 200:object |
| receiveKakaoShareCallback | POST /webhooks/kakao/share | callback | object | 204:본문 없음 |
| correctImportRow | PUT /imports/{importId}/rows/{rowId} | owner | ImportRowValues | 200:ImportRow |
| createPortalTrackingImport | POST /portal/imports | portal | object | 201:Import |
| getPortalTrackingImport | GET /portal/imports/{importId} | portal | 없음 | 200:Import |
| correctPortalTrackingRow | PUT /portal/imports/{importId}/rows/{rowId} | portal | object | 200:ImportRow |
| commitPortalTrackingImport | POST /portal/imports/{importId}/commit | portal | object | 200:RowReceipt |
| getManualAction | GET /jobs/{jobId}/manual-action | owner | 없음 | 200:ManualAction |
| getSupplierPlatformConnection | GET /suppliers/{supplierId}/platform-connection | owner | 없음 | 200:SupplierPlatformConnection |
| configureSupplierPlatform | PUT /suppliers/{supplierId}/platform-connection | owner | object | 200:SupplierPlatformConnection |
| openSupplierPlatformLogin | POST /suppliers/{supplierId}/platform-login-window | owner | 없음 | 202:CommandReceipt |

### 상태 변경 operation별 허용 전이·guard

상태 변경은 원칙적으로 Idempotency-Key가 필요하고 쿠키 쓰기는 CSRF가 함께 필요하다. OIDC callback은 일회 state, 카카오 웹훅은 공급자/배정된 수신 중복 경계이며 Idempotency-Key를 요구하지 않는다. X-Expected-Revision 또는 줄 버전 여부는 아래 표시다. 전이 없는 기술 자원도 의미를 명시했다. 결과 제출이 업무 상태를 직접 지정하는 API는 없다.

| operationId | 버전/임대 | 전이(현재→다음)·근거 | 허용 조건/충돌 |
| --- | --- | --- | --- |
| createProduct | 행/입력 판 또는 기술 멱등 | 판매자 상품 원장만 생성한다. 판매처에 상품을 등록하지 않는다. | 판매자 상품 원장만 생성한다. 판매처에 상품을 등록하지 않는다. |
| createSalesOption | X-Expected-Revision | 양수 구성 수량, 같은 판매자 SKU. 세트를 여러 공급처로 나누는 동작은 미정이며 CAPABILITY_UNAVAILABLE. | 양수 구성 수량, 같은 판매자 SKU. 세트를 여러 공급처로 나누는 동작은 미정이며 CAPABILITY_UNAVAILABLE. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| completeKakaoLogin | 일회용 state·10분 | 로그인 거래 소비/정상 owner·signup·재동의 제한 분기 | §3. 필수판 변경 기존 seller는 제한 재동의, 확실한 종료는403/고정 날짜·불명은403/시계 없음. 만료/소비 거래 재사용 금지. |
| logoutSeller | Idempotency-Key | 현재 세션 종료 | 대표·같은 출처 Origin·CSRF 검사. |
| submitSignupConsents | Idempotency-Key·user namespace | 최초 가입 또는 기존 receipt 한정 확인 | §3. 첫 성공204/쿠키, 성공 재생200/쿠키 없음. source proof 원15분/회수 상한·같은 user owner. 새 키403/다른 digest409/만료401. |
| submitReconsents | Idempotency-Key·user namespace | 기존 seller의 필수 두 판 재동의 | §3. 별도 제한 문맥, 최신판·필수true 뒤 같은 seller owner. 선택 의사 불변. 교체 proof/owner의 기존 receipt만. T277-34 선행. |
| requestAccountClosure | Idempotency-Key | 최초 유효 탈퇴 접수/BEH-DEVICE 회수 | §3. acceptedAt 효력 근거 고정·+30일. 늦은 회수/중복 연장0, 철회/재가입 금지·실제 전체 파기 증거 전 차단. |
| receiveKakaoUnlinkCallback | 수신 dedup·배정된 동일 종료 | 확실한 현재 연결만 동일 유효 종료 | §3. 공식 URL encoding/3초200. 사건 ID/시각/판 없음, 파기 후 새 계정의 늦은 콜백도 후보만. 불명 잠정 차단·시계 없음,200 수락 보장 아님. |
| updateSupplyCost | X-Expected-Revision·Idempotency-Key | TRN-PRD-11 판매옵션상세→판매옵션상세 | §11. 명시null clear·0원 구별. 최초수치만 소급, 비움[Tc,Tr) 미상/재입력Tr포함, 반복 clear 무변경·과거 핀. T277-36 writer 선행. |
| updateProductFulfillment | X-Expected-Revision | 상품 기본값 변경. 이미 전송한 차수·주문의 스냅샷은 바꾸지 않는다. 옵션 override는 유지한다. | 상품 기본값 변경. 이미 전송한 차수·주문의 스냅샷은 바꾸지 않는다. 옵션 override는 유지한다. |
| updateOptionFulfillment | X-Expected-Revision | 상품 소속 옵션만. inheritProductDefaults=true는 DB NULL override로 상속하며 미입력과 구분한다. 발주된 스냅샷은 불변. | 상품 소속 옵션만. inheritProductDefaults=true는 DB NULL override로 상속하며 미입력과 구분한다. 발주된 스냅샷은 불변. |
| createListing | 행/입력 판 또는 기술 멱등 | 접수 경로의 상품 원장만. 토스 등 외부 판매처 쓰기 없음. | 접수 경로의 상품 원장만. 토스 등 외부 판매처 쓰기 없음. |
| updateMapping | X-Expected-Revision | TRN-MAP-02 발견됨→연결됨; TRN-MAP-03 제안있음→연결됨; TRN-MAP-06 재확인필요→연결됨 | 지정한 SKU·공급처·스케줄을 한 줄 안에서 원자 저장. 완전 일치 원문 규칙만 자동 적용, 취소 주문 보류 유지, 이미 발주된 건 불변. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| savePreparationRows | 행/입력 판 또는 기술 멱등 | TRN-MAP-02 발견됨→연결됨; TRN-MAP-03 제안있음→연결됨; TRN-MAP-06 재확인필요→연결됨 | 판매 옵션 줄별 성공/실패. 한 줄 SKU·공급처·스케줄 3칸은 전부 저장 또는 전부 거절. 성공 줄만 다음 스케줄 차수로. 중복 같은 옵션 줄은 422. 구성 SKU가 같은 공급처 하나인지 검사하고 나뉘면 MAPPING_INCOMPLETE로 남긴다. 분할 발주는 1단계 범위 밖이다. |
| rejectMappingSuggestion | X-Expected-Revision | TRN-MAP-04 제안있음→발견됨 | 같은 입력 판·후보 거절 기록을 보존하고 재제안을 억제한다. |
| unlinkMapping | X-Expected-Revision | TRN-MAP-07 연결됨→발견됨 | 새 주문만 매칭 필요로. 이미 발주된 이행은 영향 없음. |
| createConnection | 행/입력 판 또는 기술 멱등 | TRN-CON-01 미연결→확인중; TRN-CON-02 확인중→연결됨; TRN-CON-03 확인중→연결실패 | 대표만. 서버 작업자 고정 출구 IP에서 시험. 실패 자격 비저장, 성공 전 연결됨 표시 금지. 키는 응답·감사·Job payload에 없음. |
| testConnection | X-Expected-Revision | TRN-CON-04 연결실패→확인중; TRN-CON-06 만료임박→연결됨; TRN-CON-09 재인증필요→확인중; TRN-CON-02 확인중→연결됨; TRN-CON-03 확인중→연결실패 | 같은 판매처 계정 식별자 유지, 자격 변경은 대표만. 다른 계정 ID로 덮어쓰기 금지. |
| updateConnectionMethods | X-Expected-Revision | 능력 검증된 작업만. 토스 지원 API를 브라우저로 임의 우회하지 않는다. 조건부 기능은 PoC 전 CAPABILITY_UNAVAILABLE. 계정 ID/외부 ID는 유지. | 능력 검증된 작업만. 토스 지원 API를 브라우저로 임의 우회하지 않는다. 조건부 기능은 PoC 전 CAPABILITY_UNAVAILABLE. 계정 ID/외부 ID는 유지. |
| disconnectConnection | X-Expected-Revision | TRN-CON-10 연결됨→해제됨; TRN-CON-11 재인증필요→해제됨 | 대표만. 진행 중 쓰기·결과 불명은 확인까지 drain, 신규 선점 즉시 금지. 완료 뒤 자격 파기·예약 취소, 주문 이력 유지. |
| collectConnection | 행/입력 판 또는 기술 멱등 | TRN-JOB-01 예약됨→실행중; TRN-JOB-02 예약됨→건너뜀 | 같은 계정 동시 1, 정기 수집과 중복 창은 합친다. 토스 클레임 목록 15분 하한 준수. 건너뛴 조회 창은 다음 성공이 이어받는다. |
| refreshProductList | 행/입력 판 또는 기술 멱등 | product.list 서버 API. 옵션 원문 변경은 재확인 필요, 자동 연결 확정하지 않는다. | product.list 서버 API. 옵션 원문 변경은 재확인 필요, 자동 연결 확정하지 않는다. |
| updateScheduleSettings | X-Expected-Revision | 브라우저 창(KST)은 넓히거나 좁힐 수 있고 자정을 넘을 수 있다. 시작과 끝이 같으면 422 BUSINESS_WINDOW_START_EQUALS_END로 저장을 거부한다. 창 밖의 브라우저 작업 예정 시각은 200 응답 warnings에 포함한다. 45분 선행·15분 하한과 기존 상품 스케줄은 유지한다. | 공통 schedule_settings root의 X-Expected-Revision + connections 행별 공통 연결 root expectedRevision. 어느 판이든 충돌하면 전체412·재조회. 설정/슬롯 전체 교체 원자성·공통 단일 증분/no-op·position 순서. 첫 제안/다음 창 적용·진행 창/기존 예약 불변. |
| createSupplier | 행/입력 판 또는 기술 멱등 | 대표만. 원 공급처 양식·해당 공급처 범위 검증. 플랫폼 비밀번호 입력 없음, 채널 업체 검증 전 conditional. | 대표만 새 공급처를 등록하며 처음 전송 모드는 review다(DEC-011). 원 공급처 양식과 해당 공급처 범위를 검사한다. 공급사 플랫폼 비밀번호 입력은 없고 업체/플랫폼 기능은 검증 전 conditional이다. |
| updateSupplier | X-Expected-Revision | BR-022: 현재 권한·예상 판에서 review는 언제나 가능하며 시스템이 덮지 않는다. 자격 있는 활성 연결에서만 수동 automatic이 가능하다. 수락·회수는 review, 재연결은 이전 자격·누적 미승계. 비연결 legacy automatic은 시스템 발송 금지. 열린 차수의 정책·입력 판은 고정하되 회수 뒤 새 효과는 차단한다. BR-022 변경 동작은 T277-111 수렴 전 개방하지 않는다. | BR-022: 현재 권한·예상 판에서 review는 언제나 가능하며 시스템이 덮지 않는다. 자격 있는 활성 연결에서만 수동 automatic이 가능하다. 수락·회수는 review, 재연결은 이전 자격·누적 미승계. 비연결 legacy automatic은 시스템 발송 금지. 열린 차수의 정책·입력 판은 고정하되 회수 뒤 새 효과는 차단한다. BR-022 변경 동작은 T277-111 수렴 전 개방하지 않는다. |
| recordTracking | X-Expected-Revision | TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-23 송장오류→송장수령 | 송장 검증·동일 번호 다른 상품주문 충돌 차단. 입력은 판매처 반영 완료 아님. 클레임/취소 보류 유지, 유효 송장은 판매자 범위 예약 원자성. |
| requestShipmentSync | X-Expected-Revision | TRN-ORD-20 송장수령→송장반영중; TRN-ORD-21 송장수령→송장반영중; TRN-ORD-24 송장반영중→발송처리완료; TRN-ORD-25 송장반영중→반영확인필요; TRN-ORD-26 반영확인필요→송장반영중; TRN-ORD-27 반영확인필요→발송처리완료; TRN-ORD-31 송장수령→이행중단 | 반영 직전 주문/클레임 재조회. 열린 클레임·취소·중복은 차단. 재시도는 미반영 확실한 동일 fulfillment+shipment revision+operation 업무 키로 1회. 교환 클레임 재배송 쓰기는 판매자 직접, 일반 EXCHANGE_REPLACEMENT 주문 쓰기만 어댑터 대상으로 구분. |
| recordSupplierFact | X-Expected-Revision | TRN-ORD-09 발주전송됨→공급사확인; TRN-ORD-14 출고중지요청→출고중지됨; TRN-ORD-15 출고중지요청→송장수령; TRN-ORD-16 발주전송됨→공급사불가; TRN-ORD-17 공급사확인→공급사불가 | 판매자가 실제 확인한 사실·방법·시각만 기록. 공급사 확인과 외부 판매처 확인을 구분, 상태 전이 조건에 맞는 fact만 허용. |
| replaceSupplier | X-Expected-Revision | TRN-ORD-18 공급사불가→발주대기 | 공급사불가에서만. 원 발주 종료와 assignment 해제 뒤 대체 공급처 다음 차수에 배정. 발송 후 미종료 활성 차수도 잠금 유지. |
| decidePreflightFailure | X-Expected-Revision | BR-005 r7. 당일 발송 기한+재조회 실패인 발주대기만. 다시 확인 1회/확인 없이 보내기/다음 차수. 우회는 대표 선택·시각 감사, 차수 이미 발행이면 같은 공급처 지금 발주. 알려진 취소/열린 클레임/송장 직전 재조회는 우회 불가. 미선택은 다음 차수. | BR-005 r7. 당일 발송 기한+재조회 실패인 발주대기만. 다시 확인 1회/확인 없이 보내기/다음 차수. 우회는 대표 선택·시각 감사, 차수 이미 발행이면 같은 공급처 지금 발주. 알려진 취소/열린 클레임/송장 직전 재조회는 우회 불가. 미선택은 다음 차수. |
| prepareBatches | 행/입력 판 또는 기술 멱등 | TRN-PO-01 차수열림→전송전확인; TRN-PO-02 전송전확인→검토대기; TRN-PO-03 전송전확인→전송중; TRN-PO-15 전송전확인→취소됨 | 동일 공급처/실제 발생 시각으로 묶고 활성 차수 중복 차단. 전송 직전 재조회, 전부 제외면 빈 차수 전송 금지. |
| dispatchBatch | X-Expected-Revision | TRN-PO-04 검토대기→전송중; TRN-PO-06 전송중→전달됨; TRN-PO-07 전송중→전달실패; TRN-PO-18 전송중→판매자발송대기; TRN-PO-28 전송중→판매자발송대기 | 검토대기·처음 전송만. 홈·상세·스케줄이 동일 차수 send effect 키를 공유. 포함 행 freeze·버전·상태 검사, 외부 전송은 Job. 취소 재조회 재수행. kakao_excel은 공유 준비만으로 전달됨 아님. |
| dispatchBatches | 행/입력 판 또는 기술 멱등 | TRN-PO-04 검토대기→전송중; TRN-PO-06 전송중→전달됨; TRN-PO-07 전송중→전달실패; TRN-PO-18 전송중→판매자발송대기; TRN-PO-28 전송중→판매자발송대기 | 화면 스냅샷의 명시적 batchId 목록만. 새로 열린 차수를 몰래 포함하지 않는다. 차수별 원자적/사이 부분 성공은 getCommand. 단건 dispatchBatch와 동일 업무 멱등 키·버전 검사. |
| cancelBatch | X-Expected-Revision | TRN-PO-05 검토대기→취소됨 | 검토대기만. 포함 주문은 다음 차수, 이미 전송한 차수 취소 불가. assignment 이동 원자적. |
| retryBatchDelivery | X-Expected-Revision | TRN-PO-08 전달실패→전송중; TRN-PO-14 무응답→전송중 | 등록된 채널만. 외부 전달 결과 불명은 확인 먼저, 새 요청 키로 중복 발주 금지. 같은 주문 발주 내용·차수 ID 유지. |
| prepareBatchShare | X-Expected-Revision | 판매자발송대기에서만. kakao_link는 SDK+만료형 callbackArg, kakao_excel은 등록 Mac 공유 명령. 콜백·판매자 표시 전에 전달 완료 아님. PII 파일은 원 공급처 양식·그 공급처분만. | 판매자발송대기에서만. kakao_link는 SDK+만료형 callbackArg, kakao_excel은 등록 Mac 공유 명령. 콜백·판매자 표시 전에 전달 완료 아님. PII 파일은 원 공급처 양식·그 공급처분만. |
| markBatchDelivered | X-Expected-Revision | TRN-PO-17 전달실패→전달됨 | 활성 연결이 없는 미가입 거래처의 manual_file만 허용한다. 같은 판매자·차수·동결 기본 파일의 다운로드 감사 기록을 확인하고 판매자 직접 전달 표시를 기록한다. 다운로드만으로는 전이하지 않으며 이후 확인완료 경계는 유지한다(SCN-PO-07). |
| confirmKakaoRoom | X-Expected-Revision | TRN-PO-21 방확인대기→전달됨; TRN-PO-22 방확인대기→판매자발송대기 | 현재 시도의 방확인대기만. 확인은 비교용 방 ID 갱신, 재전송은 잘못 보낸 이력 보존. 방 이름을 추측하지 않는다. |
| syncClaim | X-Expected-Revision | TRN-CAN-09 판매처처리가능→취소완료; TRN-CAN-10 출고됨→취소거부됨; TRN-CAN-17 감지됨→고객철회됨; TRN-CAN-18 판매처처리가능→고객철회됨; TRN-CAN-19 출고확인중→고객철회됨; TRN-RET-05 판매처처리대기→처리완료; TRN-RET-06 판매처처리대기→재발송대기; TRN-RET-07 재발송대기→처리완료; TRN-RET-09 판매처처리대기→거부완료 | 상품주문 단건·묶음 상세 읽기, 목록 재폴링 아님. 같은 상품주문 60초 하한은 429 CLAIM_REFRESH_COOLDOWN+Retry-After. 조회 반영 전 상태 유지. 교환은원 주문/클레임 연계 확인, 자체/판매처 재발송 중복은 자동 발주 차단. |
| recordClaimSupplierFact | X-Expected-Revision | TRN-CAN-07 판매자확인필요→판매처처리가능; TRN-CAN-08 판매자확인필요→출고됨; TRN-CAN-25 출고확인중→판매처처리가능; TRN-CAN-26 출고확인중→출고됨; TRN-RET-02 회수진행→검수대기; TRN-RET-19 회수진행→판매처처리대기; TRN-RET-08 재발송대기→판매처처리대기 | 이미 출고는 송장, 검수 이상은 사진 필수. 공급사 불응 직접 확인/카톡 공급처 답 기록과 출처 구분. 판매처 승인/거부를 대신하지 않는다. |
| prepareClaimMessage | X-Expected-Revision | 카톡 엑셀 공급처에 판매자가 보낼 문구만 생성. 상점·주문·상품·수량·사유·회수 송장까지, 수취인 정보 없음. Mac 공유 창 명령은 판매자 클릭에만 생성. | 카톡 엑셀 공급처에 판매자가 보낼 문구만 생성. 상점·주문·상품·수량·사유·회수 송장까지, 수취인 정보 없음. Mac 공유 창 명령은 판매자 클릭에만 생성. |
| markClaimMessageSent | X-Expected-Revision | TRN-CAN-24 판매자전달대기→출고확인중; TRN-RET-18 판매자회수안내대기→회수진행 | 판매자전달대기/판매자회수안내대기에서 현재 공유 시도만. 방 식별/전달을 서버 확인했다고 과장하지 않는다. 회수 철회 안내는 종료 상태 바꾸지 않고 감사만. |
| recordReturnHandling | X-Expected-Revision | TRN-CAN-22 출고됨→출고후취소확인 | 이미 판매처 취소 완료+출고됨의 판매자 수동 사실만. 송장을 판매처에 반영하지 않는다. |
| createReturnPortalLink | X-Expected-Revision | RETURN/EXCHANGE 한 클레임+상품주문·같은 공급처. 원 링크 재개 없음. 회수/도착/검수/사진만, 수취인 없음, 클레임 종결+7일. 링크는 등록 휴대폰 인증 뒤만. 카톡 엑셀 공급처에는 DEC-030 직접 문구 경로. | RETURN/EXCHANGE 한 클레임+상품주문·같은 공급처. 원 링크 재개 없음. 회수/도착/검수/사진만, 수취인 없음, 클레임 종결+7일. 링크는 등록 휴대폰 인증 뒤만. 카톡 엑셀 공급처에는 DEC-030 직접 문구 경로. |
| beginException | X-Expected-Revision | TRN-EXC-01 열림→담당중; TRN-EXC-06 긴급→담당중 | GET은 상태를 바꾸지 않는다. 화면을 열어 처리 시작할 때 별도 POST로 담당중 기록. |
| deferException | X-Expected-Revision | TRN-EXC-08 열림→미룸 | 열림에서만. until<urgentAt. immediate=true는 미루기 불가. 현재 시각·기한을 서버가 검사한다. |
| revalidateException | X-Expected-Revision | TRN-EXC-02 담당중→해결됨; TRN-EXC-03 담당중→열림 | 담당중에서 원인을 실제 재검증. 실패면 열림+CAUSE_NOT_RESOLVED, 요청 접수 시 해결됨 표시 금지. |
| markNotificationRead | 행/입력 판 또는 기술 멱등 | 앱 읽음은 업무 해결과 별개. SSE는 앱 내 동기화, OS 발송은 Web Push만 사용하며 같은 알림 ID의 중복 표시를 억제한다. | 앱 읽음은 업무 해결과 별개. SSE는 앱 내 동기화, OS 발송은 Web Push만 사용하며 같은 알림 ID의 중복 표시를 억제한다. |
| registerDesktopSubscription | 행/입력 판 또는 기술 멱등 | 현재 판매자·인증 사용자·PC 또는 휴대폰 기기별 동의 구독. HTTPS 및 허용 도메인 검증, endpoint/key 로그 금지. mobile은 DB 이관 및 소비자 검증 뒤 개방. | 현재 판매자·인증 사용자·PC 또는 휴대폰 기기별 동의 구독. HTTPS 및 허용 도메인 검증, endpoint/key 로그 금지. mobile은 DB 이관 및 소비자 검증 뒤 개방. |
| removeDesktopSubscription | 행/입력 판 또는 기술 멱등 | 자기 대표 구독만. 알림/할 일 원본을 지우지 않는다. | 자기 대표 구독만. 알림/할 일 원본을 지우지 않는다. |
| uploadFile | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| uploadPortalFile | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| uploadRunnerEvidence | 행/입력 판 또는 기술 멱등 | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. | 목적과 대상 소속·PII 수명 검사. 공급사는 검사 사진/송장만 자기 grant 범위, 실행기는 가린 증거만 현재 임대 범위. 검사 중 참조는 FILE_NOT_READY. 상한은 인프라 제안값으로 수렴 대기. |
| createImport | 행/입력 판 또는 기술 멱등 | 검사 완료 uploadId+형식 판 고정. 같은 원본/행은 원 판매 경로+외부 주문번호+줄 번호 또는 자체 import identity로 중복 억제. 아직 주문 등록 아님. | 검사 완료 uploadId+형식 판 고정. 같은 원본/행은 원 판매 경로+외부 주문번호+줄 번호 또는 자체 import identity로 중복 억제. 아직 주문 등록 아님. |
| commitImport | X-Expected-Revision | TRN-INT-07 접수됨→결제대기; TRN-INT-08 접수됨→등록됨; TRN-INT-09 접수됨→확인필요 | 행별 원자적·부분 성공. 검증 실패 행 등록 금지, 결제 N은 결제대기만. 같은 파일 재업로드도 의미상 원 키로 중복 감지, 달라진 행은 판매자 확인. 반영/오류 수정 완료 또는 폐기 때 원본 실제 삭제, 대상 가림보다 오래 보관 불가. |
| createIntake | 행/입력 판 또는 기술 멱등 | TRN-INT-01 접수됨→확인필요; TRN-INT-07 접수됨→결제대기; TRN-INT-08 접수됨→등록됨; TRN-INT-09 접수됨→확인필요 | 직접 입력은 검증 통과/결제 확인으로 등록 또는 결제대기. 붙여넣기는 확인필요 초안, 상품 맥락 고정하고 받는 사람·수량만 규칙으로. 빠진 값은 추측하지 않는다. 대화/PII 원문은 로그 제외. |
| updateIntake | X-Expected-Revision | 확인필요에서만. 등록된 주문을 초안 수정으로 변경하지 않는다. 결제대기는 confirmIntakePayment, 등록은 confirmIntake 별도 동작. | 확인필요에서만. 등록된 주문을 초안 수정으로 변경하지 않는다. 결제대기는 confirmIntakePayment, 등록은 confirmIntake 별도 동작. |
| confirmIntake | X-Expected-Revision | TRN-INT-02 확인필요→결제대기; TRN-INT-04 확인필요→등록됨 | 확인필요에서 필수 상품/옵션/수량/수취인 검증. 중복 의심이면 별도 주문 확인 또는 폐기. 결제 false는 48시간 결제대기, true만 주문 등록. 한 intake에 한 orders 원자 생성. |
| confirmIntakePayment | X-Expected-Revision | TRN-INT-03 결제대기→등록됨 | 결제대기만. 서버 확인 표시 시각을 paid_at으로. 입금 자동 조회 없음, 만료/폐기 뒤 자동 재등록 금지. |
| discardIntake | X-Expected-Revision | TRN-INT-05 확인필요→폐기됨 | 확인필요에서만 수동 폐기. 결제대기 기한 초과는 스케줄러 TRN-INT-06. PR #4·DB draft.6의 폐기 기준+30일 PII 파기·미확인 생성+7일 자동 폐기는 별도 시계이며 공개 form 기본 TTL이 아니다. 실제 저장/정리 구현은 T277-26/27 선행. |
| createOrderForm | Idempotency-Key | 선택 목록·순서·form 발급 | §3·11. OrderFormListing에 quantity/saleAmount 없음. 최초201 URL 비NULL, 동일 UUID/digest 재생201/URL null·새 form/token0. 공개 노출 별도. |
| submitPublicOrderForm | Idempotency-Key·form actor | TRN-INT-01 접수됨→확인필요 | §11. listingId+quantity만, 같은 제출 transaction의 mapping/소속/가격 재검사·최초 확인/입금NULL. receipt/intake/lines 원자·선택 원본 불변, T277-35 선행. |
| reconcileJob | X-Expected-Revision | TRN-JOB-16 결과확인필요→성공; TRN-JOB-17 결과확인필요→실행중; TRN-JOB-18 결과확인필요→실패 | 결과확인필요에서만. 새 업무 key/새 쓰기 생성 아님. 같은 계정 새 쓰기 선점 잠금은 재조회·조정 완료까지 유지. 미반영 확실+최초 재실행만 1회. |
| createPairingCode | 행/입력 판 또는 기술 멱등 | TRN-DEV-01 미등록→등록대기 | 대표만·10분·1회용, 이전 미사용 코드 무효. 기존 미회수 기기 있으면 정확한 ID+교체 확인을 웹에서 받고 기록한다. 진행 쓰기 drain 전에 새 기기 활성화 금지. |
| pairRunner | 행/입력 판 또는 기술 멱등 | TRN-DEV-02 등록대기→연결됨; TRN-DEV-07 연결됨→회수됨; TRN-DEV-09 꺼짐→회수됨; TRN-DEV-10 업데이트필요→회수됨 | pairingId+코드가 대표 승인 범위의 capability. 새 공개키 소유증명. 기존 기기 drain 중이면 409 DEVICE_REPLACEMENT_PENDING(코드 소모 안 함), 신규 선점 금지. 완료 뒤 이전 세대 토큰/lease 폐기. 개인키는 Mac 키체인. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. |
| createRunnerChallenge | 행/입력 판 또는 기술 멱등 | 현재 미회수 공개키용 1회 nonce. 실패/없는 기기 식별 응답을 균일하게 하고 rate 제한. 토큰은 발급하지 않는다. | 현재 미회수 공개키용 1회 nonce. 실패/없는 기기 식별 응답을 균일하게 하고 rate 제한. 토큰은 발급하지 않는다. |
| issueRunnerToken | 행/입력 판 또는 기술 멱등 | nonce·만료·키 세대·공개키 signature 검증 후 한 번 소모. 토큰은 seller/device/key generation/scopes에 묶는다. 회수 대기는 기존 확인 작업만 허용. AI/판매처 자격과 무관. | nonce·만료·키 세대·공개키 signature 검증 후 한 번 소모. 토큰은 seller/device/key generation/scopes에 묶는다. 회수 대기는 기존 확인 작업만 허용. AI/판매처 자격과 무관. |
| revokeRunner | X-Expected-Revision | TRN-DEV-07 연결됨→회수됨; TRN-DEV-09 꺼짐→회수됨; TRN-DEV-10 업데이트필요→회수됨 | 대표만. 즉시 새 선점 금지. 진행 쓰기는 확인 조회까지 기존 시도의 제한 권한만 유지한 뒤 회수 완료. 끊긴 쓰기 결과 불명은 서버 재조회, 회수 완료 뒤 토큰/채널/임대/늦은 결과 거절. Chrome 세션 접근/삭제 없음. DB와 DB 밖 회수/가림 제어 원장 내구 기록을 모두 확인해야 완료다. 복구 epoch가 옛 값이면 403 RECOVERY_EPOCH_MISMATCH, 원장 확인 불가/복구 중이면 503. 만료/회수 뒤 결과의 업무 상태 갱신은 거절한다. |
| heartbeatRunner | 행/입력 판 또는 기술 멱등 | TRN-DEV-05 꺼짐→연결됨; TRN-DEV-06 연결됨→업데이트필요; TRN-DEV-08 업데이트필요→연결됨; TRN-DEV-11 꺼짐→업데이트필요 | heartbeat는 Job 상태 변경 시각이 아니다. 최소 버전 미달 새 작업 금지, 진행 1건 확인만 허용. 30초/꺼짐120초는 제안. 로컬 AI 설정은 읽기 보고만, 원격 시작 명령 없음. |
| claimJob | 행/입력 판 또는 기술 멱등 | TRN-JOB-01 예약됨→실행중; TRN-JOB-04 에이전트대기→실행중; TRN-JOB-10 재시도대기→실행중 | R43 고정 inputRevision/target, LeasedJob 유한 notAfter. R45 최초 scheduled_at 상한 정각 인수금지·cursor 보존, 정책 PR23 승인·DB catalog/F-2 구현 대기 KG-12. |
| renewJobLease | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | seller/job/owner/generation/attempt/key generation/DB now 만료 전 CAS. lease 연장은 새 외부 쓰기를 허용하지 않음. notAfter 불변. drain/창 종료는 진행 1건 확인만. 만료된 임대 재활성화 금지. | inputRevision/attempt/세대·epoch/현재 만료 검사. R47/R48 저장 read_deadline_at 기준·정책 변경/재시도로 연장 없음. 발급 응답 LeasedJob nonNULL. |
| reportJobProgress | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | 현재 임대+단조 sequence, 동일 seq 다른 내용 409 SEQUENCE_CONFLICT. 카운터 범위 검사. stage 보고만으로 성공/완료 판정하지 않음. | 현재 임대+단조 sequence, 동일 seq 다른 내용 409 SEQUENCE_CONFLICT. 카운터 범위 검사. stage 보고만으로 성공/완료 판정하지 않음. |
| startJobWrite | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | 새 외부 쓰기 전 영속 기록과 계정 불명 잠금 준비. 현재 타깃/클레임·취소/기한/예산/notAfter/창/절차 검사. confirmed 미반영 재실행도 동일 업무 key. 응답 유실 같은 키 재요청, 허가를 새 외부 재전송 권한으로 읽지 않는다. | 새 외부 쓰기 전 영속 기록과 계정 불명 잠금 준비. 현재 타깃/클레임·취소/기한/예산/notAfter/창/절차 검사. confirmed 미반영 재실행도 동일 업무 key. 응답 유실 같은 키 재요청, 허가를 새 외부 재전송 권한으로 읽지 않는다. |
| submitJobResult | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-JOB-07 실행중→성공; TRN-JOB-08 실행중→부분성공; TRN-JOB-09 실행중→재시도대기; TRN-JOB-15 실행중→결과확인필요; TRN-JOB-16 결과확인필요→성공; TRN-JOB-17 결과확인필요→실행중; TRN-JOB-18 결과확인필요→실패; TRN-JOB-19 실행중→재시도대기 | 고정 inputRevision·attempt·targetId로 결합, 다른판409. 전체 입력 페이지·검증·저장 전 성공 checkpoint 전진 금지. §5 H/I/R45. |
| requestHumanCheck | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-JOB-12 실행중→사람확인대기 | 캡챠·로그인·예상 밖 화면에서 즉시 멈춤. 가린 증거만, 비밀번호/OTP/쿠키 수집 없음. 중복 작업/관문은 같은 요청 반환, PC 알림 outbox 원자 등록. |
| focusHumanCheck | X-Expected-Revision | 자기 등록 Mac/작업/연결에 묶인 focus_browser 명령만. 임의 URL/입력 전달 없음. 실행기 오프라인이면 상태 안내, 서버에서 캡챠 풀이 없음. | 자기 등록 Mac/작업/연결에 묶인 focus_browser 명령만. 임의 URL/입력 전달 없음. 실행기 오프라인이면 상태 안내, 서버에서 캡챠 풀이 없음. |
| resolveHumanCheck | X-Expected-Revision | TRN-JOB-13 사람확인대기→실행중; TRN-JOB-14 사람확인대기→실패 | resume는 resume_requested까지, 실행기가 같은 세션 관문을 재검증해야 실행중. give_up은 실패+수동 경로. 대기 30분은 r6 제안값이라 기술 수렴 대기. OTP 필드 없음. |
| completeRunnerCommand | 행/입력 판 또는 기술 멱등 | 서버 발급 허용 명령만. 공유 창 실행 결과는 발송 확인 아님. 보냈어요 최종 기록 뒤 임시 본 정리, 진단 원문/PII 없음. | session_check의 서버 발급 순서/현재 기기·키세대·epoch·scope typed 관측만, 높은 순서 최신 수용. client checkedAt·heartbeat 권위 없음. |
| acceptAIProposal | X-Expected-Revision | TRN-AI-03 제안도착→반영됨 | 서버가 현재 제안/후보/수량/상품 맥락 재검증. 상품 매핑은 동일 판매자 확인 규칙, 접수는 초안 칸에만. 수락으로 결제 확인·주문 등록·외부 쓰기 자동 실행하지 않음. |
| rejectAIProposal | X-Expected-Revision | TRN-AI-04 제안도착→폐기됨 | 제안도착에서만, 규칙 결과/빈칸 유지. 후보 거절 identity도 보존. |
| claimAITask | 행/입력 판 또는 기술 멱등 | 판매자가 시작한 로컬 실행에서만 일감을 원자적으로 인수한다. 기기·시도·세대·인수 만료 저장은 TECH_REVIEW X-4·C-03에 따른 DB 계약 보강 대상이다. | 판매자가 시작한 로컬 실행에서만 일감을 원자적으로 인수한다. 기기·시도·세대·인수 만료 저장은 TECH_REVIEW X-4·C-03에 따른 DB 계약 보강 대상이다. |
| submitAIResult | 행/입력 판 또는 기술 멱등 + 임대 토큰/세대 | TRN-AI-01 대기→제안도착; TRN-AI-02 대기→대기 | seller/device/AI scope/일감 임대·만료/후보·가림·schema 검증. 제출 UUID 멱등과 인수 멱등 별개. 최초 검증 통과 1개만 제안, 다른 결과 409 AI_PROPOSAL_CONFLICT. 검증 실패 422 AI_RESULT_INVALID 대기 유지, 로컬 1회 재시도만. |
| reportAIFailure | 행/입력 판 또는 기술 멱등 | TRN-AI-07 대기→대기 | 업무 상태는 대기 유지. 원문 출력/자격/추가 과금 전환 없음. 다음 판매자 시작 전 재호출 금지. 만료는 대기 생성+7일/제안도착+7일. |
| requestPortalChallenge | 행/입력 판 또는 기술 멱등 | 링크 원 토큰 hash로 범위 조회. 사용자가 다른 전화번호를 지정하지 못하고 등록 번호로만 발송. 내용/수취인/발주 수 인증 전 노출 없음. OTP 5분/5회는 기술 제안. | 링크 원 토큰 hash로 범위 조회. 사용자가 다른 전화번호를 지정하지 못하고 등록 번호로만 발송. 내용/수취인/발주 수 인증 전 노출 없음. OTP 5분/5회는 기술 제안. |
| verifyPortalChallenge | 행/입력 판 또는 기술 멱등 | 코드 hash·시도/만료·링크 권한 재확인. 서버가 Secure HttpOnly SameSite cookie so_portal과 동일 scope CSRF 발급. 등록 전화 확인일 뿐 법정 본인 인증 보장을 주장하지 않음. | 코드 hash·시도/만료·링크 권한 재확인. 서버가 Secure HttpOnly SameSite cookie so_portal과 동일 scope CSRF 발급. 등록 전화 확인일 뿐 법정 본인 인증 보장을 주장하지 않음. |
| requestPortalRenewal | 행/입력 판 또는 기술 멱등 | 정상/잘못된/만료 토큰에 일반 접수 응답. 중복 요청 rate 제한, 기존 grant 자동 재개 없음. RETURN/EXCHANGE면 대표가 별도 회수 링크 발급. 구매자 정보 응답 없음. | 정상/잘못된/만료 토큰에 일반 접수 응답. 중복 요청 rate 제한, 기존 grant 자동 재개 없음. RETURN/EXCHANGE면 대표가 별도 회수 링크 발급. 구매자 정보 응답 없음. |
| submitPortalReply | 행/입력 판 또는 기술 멱등 | TRN-PO-11 전달됨→확인완료; TRN-PO-13 무응답→확인완료; TRN-ORD-09 발주전송됨→공급사확인; TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-14 출고중지요청→출고중지됨; TRN-ORD-15 출고중지요청→송장수령; TRN-ORD-16 발주전송됨→공급사불가; TRN-ORD-17 공급사확인→공급사불가; TRN-ORD-23 송장오류→송장수령; TRN-CAN-04 출고확인중→판매처처리가능; TRN-CAN-05 출고확인중→출고됨; TRN-CAN-21 출고확인중→취소완료 | grant seller/supplier/batch/line 소속·현재 버전·행 잠금/만료를 각 행에서 원자 검사. 송장반영중부터 ROW_LOCKED, 나머지 행 부분성공. 발송 처리 최종 확인과 회신 접수 분리. 같은 offline UUID 재전송 동일 결과, 충돌 행 입력 유지·새 버전 재조회. |
| submitPortalReturnReply | 행/입력 판 또는 기술 멱등 | TRN-RET-02 회수진행→검수대기; TRN-RET-03 검수대기→판매처처리대기; TRN-RET-08 재발송대기→판매처처리대기 | 회수 grant의 단일 claim+item에만. 검수 이상 사진 필수/검사 완료·같은 대상 사진 참조. 승인 거부/환불 입력 없음. 종결 뒤 7일 이내도 종결 상태 쓰기 전이는 없으면 거절, 열람만. |
| receiveKakaoShareCallback | 행/입력 판 또는 기술 멱등 | TRN-PO-19 판매자발송대기→전달됨; TRN-PO-20 판매자발송대기→방확인대기 | Authorization KakaoAK 대표 어드민 키 상수 시간 비교. X-Kakao-Resource-ID+현재 만료형 share_attempt 중복 억제. 인증 이벤트 영속 접수 뒤 3초 내 204. 늦거나 취소된 시도는 감사만, 현재 상태 변경 없음. 방 이름 제공 없음. 본문 HMAC 가정 없음. |
| correctImportRow | X-Expected-Revision | 검증 완료·아직 반영 안 된 해당 행만. 입력한 칸으로 수정한 뒤 행 전체 재검증. 잘못된 수량/연락처는 이유와 입력 유지, 재검증 통과 전 등록 금지. 반영된 다른 행을 재등록하지 않는다. | 검증 완료·아직 반영 안 된 해당 행만. 입력한 칸으로 수정한 뒤 행 전체 재검증. 잘못된 수량/연락처는 이유와 입력 유지, 재검증 통과 전 등록 금지. 반영된 다른 행을 재등록하지 않는다. |
| createPortalTrackingImport | 행/입력 판 또는 기술 멱등 | 인증 grant의 차수에 속한 업로드만. 다른 판매자/차수 주문번호는 행별 거절, 원본 다른 정보 응답 금지. 행 잠금 대상은 수정 불가. | 인증 grant의 차수에 속한 업로드만. 다른 판매자/차수 주문번호는 행별 거절, 원본 다른 정보 응답 금지. 행 잠금 대상은 수정 불가. |
| correctPortalTrackingRow | X-Expected-Revision | 같은 grant/미반영/미잠금 행만. 대상 주문 변경 불가. 같은 송장번호 다른 상품주문은 차단. | 같은 grant/미반영/미잠금 행만. 대상 주문 변경 불가. 같은 송장번호 다른 상품주문은 차단. |
| commitPortalTrackingImport | X-Expected-Revision | TRN-ORD-10 발주전송됨→송장수령; TRN-ORD-11 공급사확인→송장수령; TRN-ORD-23 송장오류→송장수령 | 유효 grant/소속/행 잠금/송장 중복을 다시 검사, 줄별 원자적 부분성공. 판매처 반영 완료 아님. 서버의 직전 재조회와 반영 Job은 별도. offline 재전송은 같은 키 최초 결과. |
| configureSupplierPlatform | 필수 X-Expected-Revision | 대표만. parent supplier 버전을 검사하고 supplier_connections/execution_scopes를 원자 설정한다. API 인증은 플랫폼 PoC별 후속 계약, 이 일반 입력에는 자격 필드 없음. 기존 계정 범위 ID와 업무 이력을 유지한다. | supplier X-Expected-Revision, browser/manual nullable 외부 ID·현재 연결 하나·다른 계정 새 scope. §5 R43·T277-17 선행. |
| openSupplierPlatformLogin | X-Expected-Revision | 대표와 등록 Mac·해당 supplier_connection에 묶인 focus_browser 명령만. 전용 프로필에서 판매자가 직접 로그인. 비밀번호/OTP 수집·자동 입력 없음. 공급사 플랫폼 허용 origin·서명 절차가 검증된 때만. | 대표와 등록 Mac·해당 supplier_connection에 묶인 focus_browser 명령만. 전용 프로필에서 판매자가 직접 로그인. 비밀번호/OTP 수집·자동 입력 없음. 공급사 플랫폼 허용 origin·서명 절차가 검증된 때만. |

### 규범 schema의 필드·required·null

요청 body가 표의 inline object이면 YAML 해당 operation의 properties/required를 읽는다. 아래는 공용 schema 원본 목록이다. object는 별도 명시 없으면 additionalProperties=false다. nullable 초안은 등록 필수 검증과 분리된다.

| schema | 필드(type; *=required) |
| --- | --- |
| ScheduleSettingsResult | **settings**: ScheduleSettings, **warnings**: BusinessWindowWarning[] |
| BusinessWindowWarning | **code**: string, **phase**: string, **scheduledAt**: string |
| ConsentDocument | **version**: string, **content**: string, **required**: boolean |
| ActiveConsentDocuments | **terms**: ConsentDocument & object, **privacyPolicy**: ConsentDocument & object, **productUpdates**: ConsentDocument & object |
| ConsentContext | **purpose**: string, **documents**: ActiveConsentDocuments, **csrfToken**: string, **expiresAt**: string |
| ConsentReceiptResult | **state**: string, **nextAction**: string |
| ReconsentSubmission | **termsVersion**: string, **termsAccepted**: boolean, **privacyPolicyVersion**: string, **privacyPolicyAccepted**: boolean |
| AccountClosureStatus | **state**: string, **acceptedAt**: string, **purgeDueAt**: string |
| OrderFormListing | **listingId**: string, **productId**: string, **salesOptionId**: string, **productName**: string, **optionName**: string, **listingName**: string, **price**: Money/null |
| PublicSubmissionLine | **listingId**: string, **quantity**: integer |
| Revision | integer |
| RecoveryEpoch | object |
| ConnectionScheduleSettings | **connectionId**: string, **revision**: Revision, **optionalCollectionEnabled**: boolean, **optionalCollectionMinutes**: integer/null, **autoOrderAck**: boolean |
| ConnectionScheduleUpdate | **connectionId**: string, **expectedRevision**: Revision, **optionalCollectionEnabled**: boolean, **optionalCollectionMinutes**: integer/null, **autoOrderAck**: boolean |
| ScheduleSettingsUpdate | **defaultTimes**: string[], **browserWindow**: object, **connections**: ConnectionScheduleUpdate[] |
| SessionCheckObservation | **checkSequence**: integer, **state**: string |
| SupplierTrackingTarget | **targetId**: string, **orderItemId**: string, **orderItemRevision**: Revision |
| SupplierTrackingResultItem | **targetId**: string, **tracking**: Tracking |
| LeasedJob | Job & object |
| CollectionDelayScope | **connectionId**: string, **readKind**: string |
| SignupConsentSubmission | **termsVersion**: string, **termsAccepted**: boolean, **privacyPolicyVersion**: string, **privacyPolicyAccepted**: boolean, **productUpdatesNoticeVersion**: string, productUpdatesAccepted: boolean |
| AccountClosureRequest | **reason**: string |
| AccountClosureReceipt | **state**: string, **acceptedAt**: string, **purgeDueAt**: string |
| KakaoUnlinkReason | ACCOUNT_DELETE, FORCED_ACCOUNT_DELETE, UNLINK_FROM_ADMIN, UNLINK_FROM_APPS, INCOMPLETE_SIGN_UP |
| KakaoUnlinkNotice | **app_id**: string, **user_id**: string, **referrer_type**: KakaoUnlinkReason, group_user_token: string |
| ConnectState | 미연결, 확인중, 연결됨, 만료임박, 재인증필요, 연결실패, 해제됨 |
| JobState | 예약됨, 에이전트대기, 실행중, 재시도대기, 사람확인대기, 결과확인필요, 성공, 부분성공, 실패, 건너뜀 |
| OrderState | 신규, 매칭필요, 발주대기, 발주보류, 발주전송됨, 공급사확인, 공급사불가, 출고중지요청, 출고중지됨, 송장수령, 송장오류, 송장반영중, 반영확인필요, 발송처리완료, 이행중단, 수취인가림 |
| PoState | 차수열림, 전송전확인, 검토대기, 전송중, 사람확인대기, 전달실패, 전달됨, 무응답, 확인완료, 취소됨, 판매자발송대기, 방확인대기, 링크잠김, 링크만료 |
| CancelState | 감지됨, 판매자전달대기, 출고확인중, 판매자확인필요, 판매처처리가능, 출고됨, 취소완료, 취소거부됨, 고객철회됨, 출고후취소확인 |
| ReturnState | 접수감지, 판매자회수안내대기, 회수진행, 검수대기, 판매처처리대기, 재발송대기, 처리완료, 거부완료, 고객철회됨 |
| ExcState | 열림, 긴급, 담당중, 미룸, 해결됨, 자동해소됨 |
| IntakeState | 접수됨, 확인필요, 결제대기, 등록됨, 폐기됨 |
| MapState | 발견됨, 제안있음, 연결됨, 재확인필요 |
| AiState | 대기, 제안도착, 반영됨, 폐기됨, 만료 |
| ProductState | 상품목록, 상품상세, 판매옵션상세, 연결필요목록 |
| DeviceState | 미등록, 등록대기, 연결됨, 꺼짐, 업데이트필요, 회수됨 |
| Money | **currency**: string, **amount**: integer |
| SignedMoney | **currency**: string, **amount**: integer |
| Period | **from**: string, **to**: string, **timezone**: string, **basis**: string |
| Revenue | **period**: Period, **salesAmount**: Money/null, **supplyCostAmount**: Money/null, **salesLessSupplyCost**: SignedMoney/null, **unknownAmountCount**: integer, **missingCostSaleCount**: integer, **cancelCount**: integer, **returnCount**: integer, **asOf**: string, **stale**: boolean |
| Recipient | **name**: string, **phone**: string, phoneKind: string, postalCode: string/null, **address1**: string, address2: string/null |
| RecipientView | **masked**: boolean, **name**: string/null, **phone**: string/null, **phoneKind**: string/null, **postalCode**: string/null, **address1**: string/null, **address2**: string/null, **maskAt**: string/null |
| FieldError | **path**: string, **code**: string, **message**: string |
| Problem | **type**: string, **title**: string, **status**: integer, **code**: string, **traceId**: string, **retryable**: boolean, detail: string, currentRevision: Revision, retryAfterSeconds: integer, errors: FieldError[], accountClosure: AccountClosureStatus |
| Session | **sellerId**: string, **principalId**: string, **role**: string, **csrfToken**: string, **serverTime**: string |
| CommandReceipt | **commandId**: string, **state**: string, **resourceId**: string/null, **jobIds**: string[], **acceptedAt**: string |
| Command | **id**: string, **state**: string, **resourceId**: string/null, **jobIds**: string[], **acceptedAt**: string, **completedAt**: string/null, **errors**: FieldError[] |
| FulfillmentSettings | **supplierId**: string/null, **scheduleTimes**: string[], **timezone**: string, **inheritProductDefaults**: boolean |
| NextDispatch | **state**: scheduled/none/unknown, **at**: string/null, **asOf**: string; 조합·파생 의미는 §16 |
| ProductWorkSort | **sort**: work_priority, **period**: Period; cursor snapshot 고정30일, §16 |
| CountObservation | **value**: integer/null, **state**: known/uncollected, **asOf**: string/null, **stale**: boolean; 확인0과 미확인 구별, §16 |
| TodayDispatchCounts | **date**: date, **total**/**toSend**/**sent**: integer/null, **state**: known/uncollected, **asOf**: string/null, **stale**: boolean |
| DashboardCounts | **urgent**: CountObservation, **todayDispatch**: TodayDispatchCounts, **otherTodos**: CountObservation |
| ListingConnectionIdentity | **kind**: external_product_id/product_name, **externalProductId**: string/null, **productNameRaw**: string/null, **optionText**: string; 두 식별 영역의 정확값(§16) |
| ListingConnectionRow | **id**: 불투명 읽기 ID, **salesSourceId**: string, **salesChannel**: string, **identity**: ListingConnectionIdentity, **displayProductName**: string, **memberCount**: integer, **mappingStates**: MapState[], **waitingOrderCount**: integer; 쓰기 대상 아님 |
| ListingConnectionSummary | **totalCount**: integer, **asOf**: string, **snapshot**: 불투명 읽기 token |
| ListingConnectionRowPage | **items**: ListingConnectionRow[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string, **connectionSummary**: ListingConnectionSummary |
| Product | **id**: string, **revision**: Revision, **name**: string, **thumbnailUrl**: string/null, **optionCount**: integer, **salesChannels**: string[], **todoCount**: integer, **urgentCount**: integer, **revenue**: Revenue, **fulfillment**: FulfillmentSettings, **lastCheckedAt**: string/null, **stale**: boolean, nextDispatch: NextDispatch, workSortRevenue: Revenue (호환 optional, 신규 공급자 조건은 §16) |
| SupplyCostVersion | **amount**: Money/null, **recordedAt**: string/null, **effectiveFrom**: string/null; 무기록/실제 기록의 허용 조합은 §11 |
| SupplyCost | SupplyCostVersion과 같은 필드·검증, 기존 응답 이름 유지 |
| SalesOption | **id**: string, **revision**: Revision, **productId**: string, **name**: string, **sku**: string/null, **components**: object[], **fulfillment**: FulfillmentSettings, **supplyCost**: SupplyCost, **revenue**: Revenue, **todoCount**: integer |
| MappingSuggestion | **id**: string, **salesOptionId**: string, **source**: string, **confidence**: number, **reason**: string, **provider**: string/null, **createdAt**: string |
| Listing | **id**: string, **revision**: Revision, **productId**: string/null, **salesOptionId**: string/null, **connectionId**: string/null, **salesChannel**: string, **externalProductId**: string/null, **externalOptionId**: string/null, **externalProductName**: string, **externalOptionText**: string, **mappingState**: MapState, **quantityMultiplier**: integer, **price**: Money/null, **rawSaleState**: string/null, **lastCheckedAt**: string/null, **stale**: boolean, **waitingOrderCount**: integer, **nextDispatchAt**: string/null, **suggestions**: MappingSuggestion[], **externalUrl**: string/null |
| Preparation | **readyProductCount**: integer, **activeProductCount**: integer, **asOf**: string |
| Capability | **kind**: string, **method**: string, **availability**: string, **reason**: string, **pocRefs**: string[] |
| Connection | **id**: string, **revision**: Revision, **provider**: string, **externalAccountId**: string, **name**: string, **state**: ConnectState, **capabilities**: Capability[], **credentialConfigured**: boolean, **credentialExpiresAt**: string/null, **lastSuccessAt**: string/null, **nextCollectionAt**: string/null, **loginState**: string, **disconnectPending**: boolean, **failureCode**: string/null, **helpUrl**: string/null |
| ConnectionCapabilities | **provider**: string, **outboundIps**: string[], **capabilities**: Capability[], **notice**: string |
| ScheduleSettings | **revision**: Revision, **defaultTimes**: string[], **timezone**: string, **collectLeadMinutes**: 45, **browserWindow**: object, **connections**: ConnectionScheduleSettings[] |
| Supplier | **id**: string, **revision**: Revision, **name**: string, **type**: string, **channel**: string, **contactName**: string, **phone**: string, **email**: string/null, **mode**: string, **templateFileId**: string/null, **confirmationDueMinutes**: integer/null, **platformName**: string/null, **platformMethod**: string/null, **rememberedRoomReference**: string/null, currentTemplateVersionId: string/null (호환 optional, §14) |
| Tracking | **carrierCode**: string, **trackingNumber**: string, **validationState**: string, **validationErrors**: FieldError[], **source**: string, **receivedAt**: string, **confirmedAt**: string/null |
| OrderItem | **id**: string, **revision**: Revision, **productId**: string/null, **salesOptionId**: string/null, **listingId**: string/null, **productName**: string, **optionName**: string, **connectionId**: string/null, **salesChannel**: string, **externalOrderId**: string/null, **externalOrderProductId**: string/null, **rawState**: string, **stateRecognized**: boolean, **fulfillmentState**: OrderState, **claimIds**: string[], **quantity**: integer, **paidAt**: string/null, **orderedAt**: string, **shipmentDueAt**: string/null, **recipient**: RecipientView, **deliveryMemo**: string/null, **supplierId**: string/null, **batchId**: string/null, **tracking**: Tracking/null, **automationBlockReasons**: string[], **isExchangeReplacement**: boolean, **replacementOfOrderItemId**: string/null, **exchangeClaimId**: string/null, **lastCheckedAt**: string/null, **externalUrl**: string/null |
| BatchLine | **orderItemId**: string, **productId**: string/null, **salesOptionId**: string/null, **productName**: string, **optionName**: string, **quantity**: integer, **included**: boolean, **exclusionReason**: 닫힌 enum/null, **revision**: Revision, templateMissingColumns: array (호환 optional, §14) |
| Batch | **id**: string, **revision**: Revision, **supplierId**: string, **supplierName**: string, **scheduledAt**: string, **state**: PoState, **channel**: string, **includedCount**: integer, **excludedCount**: integer, **lines**: BatchLine[], **confirmationDueAt**: string/null, **deliveredAt**: string/null, **confirmedAt**: string/null, **lockedAt**: string/null, **expiresAt**: string/null, **previewFileId**: string/null, **deliveryEvidence**: string/null, **previewBatchRevision**: Revision/null, previewTemplateSelection: BatchTemplateSelection/null, frozenTemplateSelection: BatchTemplateSelection/null (호환 optional, §14) |
| Claim | **id**: string, **revision**: Revision, **orderItemId**: string, **productName**: string, **optionName**: string, **kind**: string, **rawState**: string, **cancelState**: CancelState/null, **returnState**: ReturnState/null, **reason**: string, **occurredAt**: string, **observedAt**: string, **dueAt**: string/null, **supplierResponse**: string/null, **supplierRespondedAt**: string/null, **collectionTracking**: Tracking/null, **inspection**: string/null, **photoFileIds**: string[], **replacementOrderItemId**: string/null, **refundRawState**: string/null, **refundAmount**: Money/null, **externalUrl**: string/null |
| Exception | **id**: string, **revision**: Revision, **category**: string, **kind**: string, **state**: ExcState, **productId**: string/null, **salesOptionId**: string/null, **productName**: string/null, **optionName**: string, **causeType**: string, **causeId**: string, **affectedCount**: integer, **dueAt**: string/null, **urgentAt**: string/null, **immediate**: boolean, **deferredUntil**: string/null, **reason**: string, **actions**: string[], **collectionScope**: CollectionDelayScope/null, **resolvedAt**: string/null, **resolutionReason**: string/null |
| Activity | **id**: string, **occurredAt**: string, **actorType**: string, **actorId**: string/null, **targetType**: string, **targetId**: string, **operationId**: string, **method**: string, **result**: string, **verificationAt**: string/null, **evidenceFileIds**: string[], **traceId**: string |
| Notification | **id**: string, **eventId**: string, **kind**: string, **productId**: string/null, **productName**: string, **targetType**: string, **targetId**: string, **title**: string, **occurredAt**: string, **dueAt**: string/null, **readAt**: string/null, **resolvedAt**: string/null |
| Dashboard | **connections**: Connection[], **preparation**: Preparation, **openBatches**: Batch[], **exceptionGroups**: object[], **urgentItems**: Exception[], **claimInProgressCount**: integer, **revenue**: Revenue, **asOf**: string, counts: DashboardCounts (호환 optional, §16) |
| File | **id**: string, **purpose**: string, **state**: string, **name**: string, **mediaType**: string/null, **sizeBytes**: integer/null, **sha256**: string, **expiresAt**: string/null, **errors**: FieldError[], templateSelection: BatchTemplateSelection (호환 optional, §14) |
| ImportRow | **rowId**: string, **rowNumber**: integer, **revision**: Revision, **state**: string, **intakeId**: string/null, **errors**: FieldError[], **values**: ImportRowValues |
| Import | **id**: string, **revision**: Revision, **kind**: string, **fileId**: string, **state**: string, **validRowCount**: integer, **invalidRowCount**: integer, **ignoredColumns**: string[], **rows**: ImportRow[] |
| IntakeLine | **productId**: string, **salesOptionId**: string, **salesChannel**: string, **quantity**: integer, **saleAmount**: Money/null |
| IntakeDraftLine | **productId**: string/null, **salesOptionId**: string/null, **salesChannel**: string/null, **quantity**: integer/null, **saleAmount**: Money/null |
| Intake | **id**: string, **revision**: Revision, **source**: string, **state**: IntakeState, **lines**: IntakeDraftLine[], **recipient**: RecipientView/null, **paymentConfirmed**: boolean, **paymentConfirmedAt**: string/null, **paymentDueAt**: string/null, **duplicateSuspected**: boolean, **duplicateIntakeIds**: string[], **fieldConfidence**: object[], **errors**: FieldError[], **orderItemIds**: string[] |
| IntakeConfirmed | **lines**: IntakeLine[], **recipient**: Recipient, **deliveryMemo**: string, **paymentConfirmed**: boolean, **duplicateDisposition**: string/null |
| SupplierFact | **kind**: string, **observedAt**: string, **note**: string, reason: string, tracking: object, stopResult: string, inspection: string, photoFileIds: string[] |
| PortalAccess | **grantId**: string, **sellerName**: string, **supplierName**: string, **kind**: string, **batchId**: string/null, **claimId**: string/null, **orderItemId**: string/null, **expiresAt**: string/null, **readOnly**: boolean, **csrfToken**: string |
| PortalLine | **orderItemId**: string, **revision**: Revision, **productName**: string, **optionName**: string, **quantity**: integer, **recipient**: RecipientView, **deliveryMemo**: string/null, **dueAt**: string/null, **fulfillmentState**: OrderState, **writeLocked**: boolean, **tracking**: Tracking/null |
| PortalBatch | **batchId**: string, **revision**: Revision, **supplierName**: string, **sellerName**: string, **scheduledAt**: string, **confirmationDueAt**: string/null, **state**: PoState, **readOnly**: boolean, **expiresAt**: string/null, **lines**: PortalLine[] |
| PortalReturn | **claimId**: string, **orderItemId**: string, **revision**: Revision, **productName**: string, **optionName**: string, **quantity**: integer, **reason**: string, **collectionTracking**: Tracking/null, **returnState**: ReturnState, **inspection**: string/null, **photoFileIds**: string[], **expiresAt**: string/null |
| ReplyRow | **orderItemId**: string, **expectedRevision**: Revision, **fact**: SupplierFact |
| RowResult | **rowId**: string, **outcome**: string, **revision**: integer/null, **code**: string/null, **errors**: FieldError[] |
| RowReceipt | **receiptId**: string, **acceptedAt**: string, **results**: RowResult[] |
| ShareAttempt | **id**: string, **batchId**: string/null, **claimId**: string/null, **expiresAt**: string, **kind**: string, **message**: string, **fileId**: string/null, **callbackArgs**: object, **runnerCommandId**: string/null, **linkUrl**: string/null |
| Runner | **id**: string, **revision**: Revision, **name**: string, **os**: string, **version**: string, **state**: DeviceState, **lastSeenAt**: string/null, **minimumVersion**: string, **revokePending**: boolean, **replacementPending**: boolean, **loginStates**: RunnerLoginState[], **aiStatus**: string/null, **affectedJobCount**: integer, **availableActions**: string[], **waitingJobsByKind**: object[] |
| PairingCode | **pairingId**: string, **code**: string, **expiresAt**: string, **replacesRunnerId**: string/null |
| RunnerCredential | **runnerId**: string, **accessToken**: string, **expiresAt**: string, **scopes**: string[], **recoveryEpoch**: RecoveryEpoch |
| RunnerBudget | **accountId**: string, **windowStart**: string, **windowEnd**: string, **remainingMinute**: integer, **remainingHour**: integer, **remainingWindow**: integer, **blockedUntil**: string/null, **retryAt**: string/null |
| SignedProcedure | **id**: string, **version**: string, **sha256**: string, **keyId**: string, **algorithm**: string, **signature**: string, **allowedOrigins**: string[], **steps**: object[] |
| QueryWindow | **start**: string, **end**: string |
| TaskOrderCollect | **kind**: 'order.collect', **input**: object |
| TaskOrderAck | **kind**: 'order.ack', **input**: object |
| TaskShipmentWrite | **kind**: 'shipment.write', **input**: object |
| TaskShipmentUpdate | **kind**: 'shipment.update', **input**: object |
| TaskClaimRead | **kind**: 'claim.read', **input**: object |
| TaskProductList | **kind**: 'product.list', **input**: object |
| TaskSupplierUpload | **kind**: 'supplier.upload', **input**: object |
| TaskSupplierTracking | **kind**: 'supplier.tracking', **input**: object |
| JobTask | TaskOrderCollect/TaskOrderAck/TaskShipmentWrite/TaskShipmentUpdate/TaskClaimRead/TaskProductList/TaskSupplierUpload/TaskSupplierTracking |
| Job | **id**: string, **revision**: Revision, **task**: JobTask, **connectionId**: string/null, **supplierId**: string/null, **executionLocation**: string, **method**: string, **state**: JobState, **idempotencyKey**: string, **notAfter**: string/null, **confirmationUntil**: string/null, **attemptId**: string/null, **scheduledAt**: string, **startedAt**: string/null, **completedAt**: string/null, **retryAt**: string/null, **replayCount**: integer, **resultCode**: string/null, **kind**: string, **updatedAt**: string, **decisionReason**: string/null, **supplierConnectionId**: string/null, **resumeScheduledAt**: string/null, **urgentAt**: string/null, **supplierCutoffAt**: string/null, **inputRevision**: Revision, **decisionCode**: string/null, **decisionPolicyRevision**: string/null |
| JobLease | **job**: LeasedJob, **leaseId**: string, **attemptId**: string, **leaseExpiresAt**: string, **leaseToken**: string, **mode**: string, **procedure**: SignedProcedure/null, **budget**: RunnerBudget/null, **runnerId**: string, **leaseGeneration**: integer, **deviceKeyGeneration**: integer, **recoveryEpoch**: RecoveryEpoch, **runtimeProof**: RuntimeProof |
| LeaseContext | **leaseId**: string, **attemptId**: string, **leaseGeneration**: integer, **recoveryEpoch**: RecoveryEpoch, **inputRevision**: Revision |
| JobProgress | **leaseId**: string, **attemptId**: string, **sequence**: integer, **stage**: string, **completedItems**: integer, **totalItems**: integer, **occurredAt**: string, **leaseGeneration**: integer, **recoveryEpoch**: RecoveryEpoch, **inputRevision**: Revision |
| WritePermit | **permitId**: string, **leaseId**: string, **attemptId**: string, **guardRevision**: Revision, **expiresAt**: string, **confirmationUntil**: string |
| Observation | **targetId**: string, **observedAt**: string, **externalState**: string, **carrierCode**: string/null, **trackingNumber**: string/null, **result**: string, **evidenceFileId**: string/null |
| NormalizedOrder | **externalOrderProductId**: string, **externalOrderId**: string, **externalProductId**: string, **externalOptionId**: string/null, **productName**: string, **optionText**: string, **quantity**: integer, **rawState**: string, **orderedAt**: string, **paidAt**: string/null, **recipient**: Recipient, **deliveryMemo**: string/null, **shipmentDueAt**: string/null, **lineGrossAmount**: Money/null, **lineDiscountAmount**: Money/null, **orderType**: string, **originalExternalOrderProductId**: string/null, **externalExchangeClaimId**: string/null |
| ClaimSnapshot | **externalClaimId**: string, **externalClaimGroupId**: string/null, **externalOrderProductId**: string, **kind**: string, **rawState**: string, **reason**: string, **occurredAt**: string, **observedAt**: string, **dueAt**: string/null, **isRefunded**: boolean/null |
| ProductItem | **externalProductId**: string, **externalOptionId**: string/null, **productName**: string, **optionText**: string, **price**: Money/null, **rawSaleState**: string, **observedAt**: string |
| ResultOrderCollect | **kind**: 'order.collect', **items**: NormalizedOrder[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultClaimRead | **kind**: 'claim.read', **items**: ClaimSnapshot[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultProductList | **kind**: 'product.list', **items**: ProductItem[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultOrderAck | **kind**: 'order.ack', **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultShipmentWrite | **kind**: 'shipment.write', **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultShipmentUpdate | **kind**: 'shipment.update', **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultSupplierUpload | **kind**: 'supplier.upload', **items**: Observation[], **hasMore**: boolean, **nextCursor**: string/null |
| ResultSupplierTracking | **kind**: 'supplier.tracking', **items**: SupplierTrackingResultItem[], **hasMore**: boolean, **nextCursor**: string/null |
| NormalizedResult | ResultOrderCollect/ResultClaimRead/ResultProductList/ResultOrderAck/ResultShipmentWrite/ResultShipmentUpdate/ResultSupplierUpload/ResultSupplierTracking |
| JobResultSubmission | **leaseId**: string, **attemptId**: string, **outcome**: string, **result**: NormalizedResult/null, **observations**: Observation[], **evidenceFileIds**: string[], **completedAt**: string, **leaseGeneration**: integer, **recoveryEpoch**: RecoveryEpoch, **inputRevision**: Revision |
| HumanCheck | **id**: string, **revision**: Revision, **jobId**: string, **runnerId**: string, **connectionId**: string/null, **gate**: string, **state**: string, **expiresAt**: string, **impact**: string, **evidenceFileId**: string/null, **supplierConnectionId**: string/null |
| RunnerCommand | **id**: string, **kind**: string, **connectionId**: string/null, **jobId**: string/null, **shareAttemptId**: string/null, **notAfter**: string, **state**: string, **supplierConnectionId**: string/null, **checkSequence**: integer/null |
| RunnerHint | **eventId**: string, **type**: string, **occurredAt**: string |
| AIStatus | **runnerId**: string/null, **enabledLocally**: boolean, **programs**: object[], **scheduledLocally**: boolean, **dailyLimit**: integer, **usedToday**: integer, **pendingCount**: integer, **oldestExpiresAt**: string/null, **lastProcessedAt**: string/null, **failureCode**: string/null |
| AITask | **id**: string, **revision**: Revision, **kind**: string, **kindVersion**: string, **state**: AiState, **maskedInput**: string, **candidates**: object[], **outputSchema**: object, **expiresAt**: string, **proposal**: object/null |
| AILease | **task**: AITask, **leaseId**: string, **attemptId**: string, **leaseExpiresAt**: string, **leaseToken**: string, **leaseGeneration**: integer, **recoveryEpoch**: RecoveryEpoch |
| AIResult | **leaseId**: string, **attemptId**: string, **output**: object, **provider**: string, **cliVersion**: string, **model**: string, **templateVersion**: string, **leaseGeneration**: integer, **recoveryEpoch**: RecoveryEpoch |
| OrderForm | **id**: string, **title**: string, **lines**: OrderFormListing[], **publicUrl**: string/null, **expiresAt**: string/null |
| PublicForm | **title**: string, **options**: OrderFormListing[], **expiresAt**: string/null |
| PublicSubmission | **submissionId**: string, **state**: '확인필요', **receivedAt**: string |
| ProductPage | **items**: Product[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string, workSort: ProductWorkSort (호환 optional, work_priority는 필수, §16), connectionSummary: ListingConnectionSummary (호환 optional, 새 공급자는 모든 요청에서 필수, §16) |
| OptionPage | **items**: SalesOption[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ListingPage | **items**: Listing[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ConnectionPage | **items**: Connection[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| SupplierPage | **items**: Supplier[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| OrderPage | **items**: OrderItem[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| BatchPage | **items**: Batch[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ClaimPage | **items**: Claim[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ExceptionPage | **items**: Exception[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| ActivityPage | **items**: Activity[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| NotificationPage | **items**: Notification[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| IntakePage | **items**: Intake[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RunnerPage | **items**: Runner[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| JobPage | **items**: Job[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| HumanCheckPage | **items**: HumanCheck[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| AITaskPage | **items**: AITask[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RunnerCommandPage | **items**: RunnerCommand[], **nextCursor**: string/null, **hasMore**: boolean, **asOf**: string |
| RuntimeProof | **keyId**: string, **algorithm**: string, **serializationVersion**: string, **sha256**: string, **signature**: string |
| RecipientDraft | name: string/null, phone: string/null, postalCode: string/null, address1: string/null, address2: string/null |
| ImportRowValues | productId: string/null, salesOptionId: string/null, salesChannel: string/null, quantity: integer/null, recipient: RecipientDraft/null, paymentConfirmed: boolean/null, orderedAt: string/null, saleAmount: Money/null, carrierCode: string/null, trackingNumber: string/null, externalOrderId: string/null, externalOrderProductId: string/null, productName: string/null, optionText: string/null |
| ManualAction | **jobId**: string, **reasonCode**: string, **reason**: string, **platformUrl**: string/null, **copyValues**: object[], **fileId**: string/null, **dueAt**: string/null |
| SupplierPlatformConnection | **id**: string, **revision**: Revision, **supplierId**: string, **platformName**: string, **externalAccountId**: string/null, **method**: string, **loginState**: string, **externalUrl**: string/null, **lastTrackingJobId**: string/null, **lastTrackingState**: JobState/null, **lastTrackingScheduledAt**: string/null, **lastTrackingSuccessAt**: string/null, **nextTrackingScheduledAt**: string/null, **skipReason**: string/null, **nextUploadScheduledAt**: string/null, **loginCheckedAt**: string/null, **loginCheckSequence**: integer/null |
| RunnerLoginState | **connectionId**: string/null, **supplierConnectionId**: string/null, **state**: string, **checkedAt**: string/null, **checkSequence**: integer/null |

### T277-08 역사 입력 해시 정정

기존 표는 draft.2의 SERVICE_SPEC 해시와 draft.3의 planning 해시를 같은 ‘지정 커밋’으로 묶었다. `ef00bb7051156b2a34153c28be37f4176d16d1c7`의 git blob을 다시 읽어 SERVICE_SPEC를 아래 값으로 바로잡았다. 이전 `5ffa6a48…` 값은 현재 기획 해시로 재사용하지 않는다. 이 정정은 T277-08 검증을 소급 재실행/승인한 것이 아니다.

아래는 T277-08 당시 ef00bb7 내용판이다. 현재 작업의 기획 해시는 다음 표와 분리한다.

| 지정 커밋 파일 | 내용 SHA-256 |
| --- | --- |
| PROJECT.md | 9d99fc3ce9c03c0262be005e1521490615482a712cd984f0f9319dc79dd98aff |
| wiki/index.md | 2054f25ef7e5e1556707cf0bc77e3f6ecbabc3240f18d63b8e962bf3877fb40e |
| docs/CORE_VALUE.md | 1ca43f3ca778011d1edf65fa571323d06d132ebb125c8211e869d7df0ab75e1c |
| docs/FUNCTIONAL.md | eeb117742bbfac0627d04a007ae3d02e8328e2ae3d1bd7818696767f94f3b958 |
| docs/SERVICE_SPEC.md | 922282e0a965c7e43c0c226edb04978056da146bd17a8734b628aabe617eeef6 |
| docs/planning/index.json | fc4b99a4e253a0a82f22c47dcf51b63c108fa9cd2ef5ffd159a659f973786175 |
| docs/adr/ADR-0001-runtime.md | c26edf7ad244b5e7e1e95830d7c5af37b9b3f07e388827d379addcc3ced398cf |
| docs/adr/ADR-0003-runtime-ai-revision.md | d17755b1ba61729a322dbe34e29440ad6d5eeeee2b8636639b8d1788fc2689ab |
| docs/adr/ADR-0004-subscription-ai-runner.md | ae65b459ffc6455cf2d21f636b33bd8e3513f3874cca65229bf89c737879955c |
| docs/research/TOSS_AND_PRODUCT_SYNC.md | 6f53a27853a370e384471b91b0161ec700b7c2e8ab2128be7d84501a650979d9 |
| docs/research/CHANNEL_INTEGRATION.md | 0eae199da1da74c83bd440a781834bb00fd9d1b721efbb510159744b116b905b |

### T277-18 현재 고정 입력

revision은 여전히 r7-draft-2026-12-12, 정책판은 원장의 BR별 version을 그대로 쓴다. 문자열을 임의 증분하지 않고 **최종 지정 main과 실제 병합 커밋**으로 내용판을 식별한다. 기획 원장의 service_spec.sha256(본문·부록 분리 방식)과 실제 파일 전체 해시를 구별한다. R38 원문 head d76072f와 R44 원문 head f6b0d73의 별도 기록은 당시 검토 입력이며 현재 main 통합 판을 대신하지 않는다.

| 소스 | 파일 | 전체 SHA-256 |
| --- | --- | --- |
| main 61b82d2645371181517ad022b7b3dafad4dab32b | docs/FUNCTIONAL.md | `eeb117742bbfac0627d04a007ae3d02e8328e2ae3d1bd7818696767f94f3b958` |
| main 61b82d2645371181517ad022b7b3dafad4dab32b | docs/SERVICE_SPEC.md | `689a480b11f61a25dc3b5c5bb191efe2ff56e52973489ec7b8b167680663ec7d` |
| main 61b82d2645371181517ad022b7b3dafad4dab32b | docs/planning/index.json | `6b993ef731fdd852e2ee700d13e660990235933615d90b5c97b99be3dff8c41a` |
| DB draft.6 61b82d2645371181517ad022b7b3dafad4dab32b | docs/contracts/DB.md | `61d83759eafddc811fe70c491e8b102742ad636c0c1def1c32f583166bbec344` |
| API draft.3 61b82d2645371181517ad022b7b3dafad4dab32b | docs/contracts/API.md | `8df6965f258bb6773fded384c8d25986cdc875aab4a6b44036b38a84e5f153bd` |
| OpenAPI draft.3 61b82d2645371181517ad022b7b3dafad4dab32b | docs/contracts/openapi.yaml | `413502a4b1404d22c96ae938c265dab5a4eb913a2c515bc3ba1a0140535b526b` |
| R38 PR19 병합 b4ed7ae0a58c6b3aa95292a8df0574c9f0e010ab | docs/SERVICE_SPEC.md | `4a7f4d4aeaaa90378e1215158c62c511c743a38ae47ad4f81e20d5e385df2f75` |
| R38 PR19 병합 b4ed7ae0a58c6b3aa95292a8df0574c9f0e010ab | docs/planning/index.json | `f1adb6383c673af6d1285ce7aab6fb3381071d3948670fd19ea4dfbde1bbef98` |
| R44 PR22 병합 61b82d2645371181517ad022b7b3dafad4dab32b | docs/SERVICE_SPEC.md | `689a480b11f61a25dc3b5c5bb191efe2ff56e52973489ec7b8b167680663ec7d` |
| R44 PR22 병합 61b82d2645371181517ad022b7b3dafad4dab32b | docs/planning/index.json | `6b993ef731fdd852e2ee700d13e660990235933615d90b5c97b99be3dff8c41a` |

### R43/R44/R45 추가 고정 입력

| 소스 | 파일 | 전체 SHA-256 |
| --- | --- | --- |
| 70dd826fba151a9f68ce86d5fc51c0a52ecb72a6 | docs/db/T277-17-g09-convergence.md | `2f422c7ba4f0fa7dadab376127180174301be44fe9d99d1a0dc049a90423a9ca` |
| f6b0d730a0f057c62619ad5b920cfd03b4aa5b1a | docs/SERVICE_SPEC.md | `cfa46067c83b27b48ae59269f34768e9aaa9a4aa3c39b7c4d3ae964f1649191e` |
| f6b0d730a0f057c62619ad5b920cfd03b4aa5b1a | docs/planning/index.json | `f40a226f0031c9443f498aed90d398a3a0d8dbb7b25fa2faca5ea83dc6d627c6` |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | docs/tech/TECH_SPEC.md | `dd204486c5aa936f65cd0506a26fe2a7716d88343c30c610ec2f75830fe3e8d0` |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | packages/contracts/src/http.ts | `035f37e7c08f2ff6d7c2d0843f580c788d3b181bb5f5b3eeac880d6e844ea5ba` |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | packages/server/src/state-changes.ts | `661a00de6f329143f9817bc7d1bdac03514f8d26c912d31fe2ff32b6fcd5f02d` |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | packages/server/src/owner-api.ts | `de0e4463767e95c188ddc0c519773d59bd68b9b5db6ce3a6b361fe9a68822bfc` |

### R46 읽기 만료 승인 입력

| 소스 | 내용/상태 | 전체 SHA-256 |
| --- | --- | --- |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | docs/SERVICE_SPEC.md | `8cf1412e871b44be62502af1fb166cc31c53a3c7d1cdb04d148139612007e2be` |
| 52dc400f5b6dea233363a9a20abd8bfd4e6f8fb5 | docs/planning/index.json | `877e1c7572afeeabbdf6de4804d225961147932e9dfcce81ad99ace0c96c0524` |
| dcf9adc1cdc06d843df91202f1a52d2cace23d3b | docs/db/T277-17-g09-convergence.md | `6bdb35bcd753b5ed6f6ae4646cf64f992e27fcea387b27a9202477197bd50ff4` |

### R47/R48 추가 지정 입력

[PR #24](https://github.com/tom783/sellerOrder/pull/24) 병합 `ef070c7679d1a994a770fb60d19a980696784570` · TRN-EXC-12/SCN-EXC-07. 기획 원문/원장 SHA는 각각 `a2636b5fdfbaac89b143c981eb272d2d7893cc182715e369d730b27092628819` / `5b29bd1bf37f5bb32d15850b96b3a7a35f185316eb19876c305f4f72c14127b4`다. 비공개 enqueue 절대시각·수집 지연 DTO·경합/알림0은 R47/R48 확정 전달을 소비하며 실제 DB/F-2 완료가 아니다.

## 13. 검증·핵심 가치 확인

### T277-39 V2 공개 계약 검증

검증 출처: T277-39 전용 워크트리 · 기준 main/PR29 병합 `e98b253d1a7473da973f60f2aeb9c08e7357ab33` · 선행 PR26 병합 `f45d5d62a0105583c4fa93aabc37bb8c6fb49008` · 실제 PR head/동일 head CI는 PR 본문에 고정한다. Node26.15.0·pnpm12.29.0의 작업 전용 실행 경로와 frozen lockfile을 사용했다. 전역 도구·lockfile·CI scope/워크플로는 바꾸지 않았다.

| 검증 명령/범위 | 로컬 결과·해석 |
| --- | --- |
| `pnpm ci:contract` | 117건(기존48+공급가69). 실제 YAML 요청/완전한 SalesOption 응답7종·SupplyCostVersion의 required/null/Money/시각 조합·0원/미입력·무변경/재생/실패 선언·결제 경계 모델 검증. 13개 실패 사례는 공용 `problemResponse`를 실제 실행해 code/status/Problem 형태도 대조. 공급가 HTTP 라우트 실행은 아님 |
| `python -m openapi_spec_validator docs/contracts/openapi.yaml` 및 JSON Schema2020-12/FormatChecker 보조 대조 | 전체 parser 성공. 중복키 거절·operationId151개 유일·schema153개 메타 검증, 요청/응답/스키마 예시14종, 기존 SupplyCost 허용 집합625개 경계 표본 동등. 다른 operation/schema·공통 오류/인증/헤더 불변, 선행 병합 조상 관계 포함 보조 확인793개 |
| `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal` | 전체 문법/참조 오류0·기존 경고14, 기준판과 rule/pointer 동일 |
| `pnpm lint`, `pnpm typecheck`, `pnpm unit`, `pnpm build` | 정적 검사·전체 타입·단위21건·local/Next 빌드 통과. 원격 결과는 PR head 검증에 함께 고정 |
| `python3 scripts/ci/check-planning.py`, `python3 -m unittest discover -s scripts/ci -p test_scope.py`, `git diff --check` | 기획 원장/투영/hash 일치·경로 판정7건·차이 공백 검사. 기획 변경 없음 |

기존 CI는 `docs/contracts/openapi.yaml` 변경을 CONTRACT_INPUTS로 판정하고 새 계약 시험 파일도 코드 변경이므로 실제 contract 단계를 실행한다. 필수7잡 녹색만으로 실행 여부를 추정하지 않고 해당 PR head의 contract 로그에서 OpenAPI lint와117건 실행을 확인한다. 원격 기존 HTTP/PG 기반 통합과 DB 검증·브라우저 명령 미구현의 범위도 PR 본문에서 구분한다. 재생/CAS 우선순위는 계약 선언·사례 검증이며 실제 경쟁 요청·옵션 잠금·서버 사건 시각·불변 receipt 결과 참조/구 reader 전환·최초 늦은 소급·결제 FK 핀·MAP-3 화면은 승인 저장 계약 뒤 별도로 실행해야 한다.

CORE_VALUE 끝 점검: 공급가는 상품→판매 옵션 안에서 기록하고 본 자리 응답을 유지한다. 미입력/비움 구간은 모름·null이며 유효0원을 누락으로 세지 않는다. 차액은 같은 판매 부분집합의 수수료·배송비 전 금액으로 유지하고 이익/마진으로 부르지 않는다. 상품/옵션/판매 계층·오너 결정·기획 정책·화면 구조를 변경하지 않았다. 위키는 `project wiki-flush sellerOrder --into <현재 워크트리>`로 대기 T277-38 한 줄만 반영했고 T277-39 원장을 닫지 않았다.

### R50 지정 수정·실제 소비자 검증

2026-12-14 R50은 PR #26의 `2ad71134aa826c29ccb5f5d49d0a5deb32caa552` 이후 ①오류 계약 소비 ②기존 인증 처리 경계 복원 ③R45 규칙4·5 ④낡은 대기/ETag 안내 ⑥TTL 기술 제안 표시 ⑨공급사 플랫폼 CAS 행만 수정한다. ⑤공급가 응답·⑦일정판/정규 슬롯·⑧공급처 연락처 조회는 별도 작업이며 응답/동작·DDL을 확장하지 않는다. 기존 draft.3의 worker 인가 코드 교환·ID 토큰 검증, 인증된 내부 호출과 검증된 두 프로필 값, 가입 쿠키 보안·worker 연결 해제 책임을 복원한다.

신규 오류9개의 공용 응답 설명·operation별 상태·런타임 errorStatus를 대조한다. `Problem.accountClosure`는 외부 schema를 바꾸지 않고 runtime의 optional 필드와 ACCOUNT_CLOSURE_PENDING일 때 필수/다른 오류일 때 금지 조건을 동기화한다. 서버 `ApiError`의 승인 옵션에만 이 투영을 허용하며 요청 body/권한을 추가하지 않는다. 실제 `http.contract.test.ts`는 전체 매핑·필드/필수값과 탈퇴 접수 두 상태의 서버 오류 응답, 누락/null/추가 필드/미귀속 시계 거절을 시험한다. contract 전용 reporter만 verbose로 바꿔 CI 로그에 파일/사례를 남기고 CI scope/워크플로는 바꾸지 않는다.

로컬 검증 환경은 Node26.15.0·pnpm12.29.0이며 `pnpm ci:contract` 10시험, `pnpm lint`, `pnpm typecheck`, `pnpm unit`가 종료0이다. 기본 셸의 Node24·전역 pnpm 실행 오류는 고정 버전의 작업 전용 실행 경로로 해결했고 환경/lockfile을 변경하지 않았다. R50 문서 정적 대조는 보조 확인7,058개·입출력 경계196사례와 지정 범위 추가39개 실패0, Redocly 오류0·기존 동일 경고14, 기획 대조/diff check 종료0이다. 원격 CI는 새 PR head의 contract 로그에서 이 시험 실행을 확인한 뒤 필수7잡과 함께 PR 본문/인계에 고정한다. 실제 OIDC/카카오 호출·저장/경합·전체 파기·F-2 구현은 미실행이다.

아래 T277-18 V2 결과는 R50 전 계약 후보의 검증 기록이다. R50의 실제 소비자 시험을 문서 전용 CI 성공과 구별한다.

### T277-18 V2 정적 검증 범위·재현

코드 생성/기능 mock이 없는 저장소 관례를 유지하며 임시 도구는 `/tmp/t277-18-api/`에만 둔다. 재현 명령은 `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal`, `python3 scripts/ci/check-planning.py`, `git diff --check`다. 추가 계약 대조는 PyYAML6.0.3 중복키 거절 loader, openapi-spec-validator, JSON Schema2020-12/format checker로 §12의 **전체 operation·schema 필드/required/null**·FR/화면 양방향·전이 방향·오류 code/status와 아래 사례를 검사한다. 보조 실행본/JSON 결과는 인계에 고정하고 지속할 계약 사례는 이 표와 YAML schema/metadata가 원본이다.

| 경계 | 계약 기대 | 이번 확인의 종류 |
| --- | --- | --- |
| 같은 옵션의 listing-A/B 선택 | 두 listingId·서버 가격·원 순서 유지, 구매 quantity/saleAmount 없음 | DTO schema 허용/추가필드 거절·본문 대조 |
| 공개 lines의 임의 상품/옵션/price·수량0/소수 | listingId+양의 정수만, 추가 입력422 | 요청 schema 거절 |
| 타 form/tenant·mapping/판매 가능성 변경 |404/409, 같은 제출 transaction 검사·선택 원본 불변 | status/guard·T277-35 조건 대조, DB/HTTP 미실행 |
| 같은 actor·UUID/digest의 create 재전송 |같은 form201, Idempotency-Replayed:true·publicUrl:null, 새 form/token0 | 응답/헤더 계약·required null 대조, 실제 재생 미실행 |
| 공개 접수/receipt |확인필요·비PII, 최초 판매자/입금 확인NULL, 다른 제출 조회권한0 | DTO/guard 대조, DB 원자성 미실행 |
| 가입 선택 생략·필수false |선택false 정규화, 필수false 입력은 유효 형식/업무422 | schema/오류 분기 대조 |
| 동일 UUID 다른digest·교체proof 새키 |409/403, 현재 owner도 기존 receipt만 | security/오류/문맥 대조, 실제 경쟁 미실행 |
| source proof 원15분 정각·회수·owner12시간 |정각부터 만료·재생/조회로 연장0·원 쿠키 복원0 | 명세 UTC 계산/guard 대조 |
| 필수판 읽기↔제출 변경·재동의 |409 최신 재조회·기존 seller 유지·선택 의사 불변 | 필드/security/오류 대조, 배포판 경합 미실행 |
| 미귀속·파기 뒤 새 계정의 늦은 callback |잠정 차단/대조만·종료 시계0,200은 접수/완료 보장 아님 | 공식 문서·guard·종료오류에 임의 날짜 거절 |
| 최초 유효 종료30일·실제 파기 지연 |시계 불변, 정각 이후 증거 전 기존/신규 권한0·백업 원기한+7일 | UTC 날짜/응답/선행 대조, 실제 파기 미실행 |
| 공급가 행 없음·최초 수치·비움 |required nullable 세 키의 조합 구별,0원은 수치 | DTO 조합 허용/거절 |
| 비움Tc·재입력Tr 정각 |[Tc,Tr) 미상,Tr포함0원 유효·과거 핀 | UTC 구간·미상건수/부분집합 차액 계산 |
| 반복clear·누락body·낡은CAS |반복clear200 무변경·누락422·최초 전제428/412·재생 우선 | schema/metadata 대조, 실제 receipt/잠금 미실행 |
| Revision/헤더/epoch 최댓값±1·선행0/지수 |JSON 안전정수·정규10진 string/BigInt 범위, JS Number 경유0 | schema 양끝/거절·공통 참조 대조 |
| 상속 옵션·포함↔제외·활성 이행 교체 |실제 의존 root만 증가·공통 batch 판·order item root 유지 | 전파 DAG/DTO source 대조, DB 경합 미실행 |
| 연결별 설정·공급처 확인분 |전역 autoAck 거절·연결 ID/판 필수,30~1440/null120분 | schema 양끝/추가필드 거절·정책 대조 |
| 점검 명령 순서 역전·heartbeat/client시각 |서버 명령 높은 순서만·미보고NULL·재전달 권위0 | typed 관측/null·추가시각 거절·guard 대조 |
| 고정 입력/선택 빈 배열/송장 대상 |동일 inputRevision·선택 빈 전체확대0·targetId 결합 | 요청/결과 구 DTO 거절·metadata 대조 |
| Job 조회null/임대nonNULL·permit 시각 |예약null은 무기한 아님, enqueue 저장 절대시각 검사·발급은유한 | schema/발급 참조/계산 규칙 대조 |
| R45 최초/재시도 동일30/15/60분·정각·미등록종류 |enqueue 절대시각 불변·정책값 변경에도 유지, now>=저장상한 인수0·명시기한/창min·무기한0 | UTC 계산/종류표·TECH_SPEC 대조 |
| PR23/24 만료 종결·수집 지연/담당중 자동해소 |TRN20/21·SCN15/16, 쓰기/실행중/에이전트 제외, 같은scope 연속2개 Job 예외1·다음 같은scope 성공 해소·담당중도자동해소/알림0 | 승인 원장/상태 메타데이터 대조, DB catalog/F-2 실제 시험 미실행 |

R47/R48 추가 확인: enqueue 당시30분을 저장한 Job은 정책값이60분으로 바뀌어도 원30분을 유지하고 저장값 누락은 현재값 fallback 없이 차단한다. 수집 지연의 상품null/빈옵션/연결1개·다른 예외의 상품명 제약·자동해소 상태의 서버 시각/이유 필수는 schema로 허용/거절한다. causeId=scope.connectionId·다른 범위 성공·중복/수동 조치 경합·알림0·조치 화면 유지의 실제 동작은 SCN-EXC-07/F-2 시험 선행이다.

원격 CI 필수7잡은 현재 `.github/workflows/ci.yml`의 **setup·static·unit·integration·contract·build·e2e-smoke**다. PR #19·#22의 병합과 지정 main 포함을 확인했다. 이 문서의 로컬 검증 시점에는 **현재 계약 PR head의 CI 판정이 없으며**, 개방 뒤 해당 head 결과를 PR/인계에 기록한다. 문서 변경은 scope상 code/server=false여서 CI의 일부 잡은 문서 전용 단계로 성공할 수 있으며 이를 DB/HTTP 시험 통과로 쓰지 않는다. PR 개방 후 그 정확한 headSha의7잡을 확인하고 리뷰/실패를 관리한다.

2026-12-14 01:39 KST 로컬 결과: **정적 검증 통과**. 고유 operationId151/경로141·공용 schema152, 전체 필드/required/null·오류/권한/화면/전이·metadata 유일성 대조 및 입력·응답 경계196사례를 포함한 보조 확인7,058개 실패0이다. 지정 main 61b82d2의 PR19/22/14/23/24 포함·병합 blob/현재 파일 해시, R47/R48①의 불변 저장 시각·정책값 변경/누락 차단·연결 예외 상품null/기존 상품명 제약·자동해소 시각/이유를 대조했다. Redocly2.91.0 오류0·경고14는 draft.3 baseline과 rule/pointer14개가 동일하다. 기획 검사·git diff --check 종료0, TECH_SPEC §1-5 밖 바이트 불변이다. wiki-flush는 대기 줄0·변경0이며 최종 전수 검증 뒤에는 이 결과 문장만 추가했다. **HTTP·실제 DB/DDL/경합·OIDC/카카오 실호출·provider 재확인·운영 파기/원장/복원·F-1/F-2 새 소비자 실행은 하지 않았다.** R39/R42/R43 조건부 동의·PR23 정책 승인과 구현/운영 검증을 분리한다.

### T277-08 당시 실행 기록(현재 판정 아님)

2026-12-13 18:40 KST · 당시 **로컬 계약 검증 통과**. TECH_REVIEW·TECH_SPEC의 지정 변경판, SCR-11과 BR-016 보강 판을 기준으로 대조했다.

- OpenAPI 3.1 문법 검사 결과는 docs/contracts/openapi.yaml: OK다. YAML 중복 키 0건, 내부 참조 1,856개, 고유 operationId 149개, 화면 13개, 공용 schema 134개, 기획 전이 참조 150개를 확인했다.
- 기존 경계 검사를 draft.3 필드명으로 갱신하고 입력 사례 79개를 확인했다. 첫 가입 동의 요청의 필수 필드·선택 생략, 탈퇴 접수의 테넌트 필드 차단, 카카오 식별자의 문자열 보존, 제거한 WSS 신호와 옛 임대 필드 거절, 업무 창 경고 응답 형식을 포함한다. x-known-gaps의 링크 9개가 각각 §11의 해당 항목을 가리키는지 검사했다.
- 422 동일 시각 판정, 필수 미동의 시 가입 대기 유지, 웹훅 후 실행기 회수와 실제 카카오 연결 해제는 operation의 계약을 대조했다. HTTP 서버·DB·카카오 실호출은 구현 단계에서 검증한다.

핵심 가치 점검: 시작점 상품(listProducts)·계층 Product→SalesOption→Listing·모든 주문/예외/차수의 상품 맥락·본 자리 행동·판매처/공급처는 필터/묶기·미상 값 null/마지막 확인 시각·미연결 공개·공급처 일괄 전송 유지를 계약에 반영했다. 차액은 salesLessSupplyCost로 수수료/배송비 전임을 설명하고 이익/마진이라고 표시하지 않는다. 순이익/분석 API는 없다. 위 점검은 계약 대조이며 렌더 품질이나 실제 업무 완료 검증은 아니다.

## 14. 공급처 양식 칸 연결 — T277-47 / BR-019

### 경로·권한·저장 경계

기준 경로는 §2의 `/v1`이다. 모든 새 경로는 현재 대표만 자신의 seller/공급처/판매 옵션 소속을 확인한 뒤 호출한다. seller/대표/확인자·생성 시각을 브라우저 입력으로 결정하지 않는다. 매 요청 동의·계정 종료·현재 권한을 다시 검사하고, 타 seller는 존재 힌트 없이404, 대표 아닌 접근403, 세션 없음401이다. 공급사 포털·공개 주문서·실행기에는 설정 고정값이나 편집/후보 권한을 주지 않는다. 성공/오류의 캐시·추적은 기존 no-store와 X-Request-ID 규칙을 따른다.

| operationId | 경로 | 요청 경계 | 성공 | 오류 HTTP |
| --- | --- | --- | --- | --- |
| `getSupplierTemplate` | `GET /suppliers/{supplierId}/template` | 현재 대표 세션 | `200 SupplierTemplateSettings` | 400·401·403·404·429·503 |
| `saveSupplierTemplate` | `PUT /suppliers/{supplierId}/template` | 현재 대표 세션+CSRF, 멱등 키, supplier root CAS | `200 SupplierTemplateSaved` | 400·401·403·404·409·412·422·428·429·503 |
| `inspectSupplierTemplate` | `POST /suppliers/{supplierId}/template/inspect` | 현재 대표 세션+CSRF, 비영속 계산 | `200 SupplierTemplateInspection` | 400·401·403·404·413·415·422·429·503 |
| `previewSupplierTemplate` | `POST /suppliers/{supplierId}/template/preview` | 현재 대표 세션+CSRF, 비영속 계산 | `200 SupplierTemplatePreview` | 400·401·403·404·422·429·503 |
| `getSupplierItemName` | `GET /sales-options/{salesOptionId}/supplier-item-names/{supplierId}` | 현재 대표 세션 | `200 SalesOptionSupplierItemName` | 400·401·403·404·429·503 |
| `saveSupplierItemName` | `PUT /sales-options/{salesOptionId}/supplier-item-names/{supplierId}` | 현재 대표 세션+CSRF, 멱등 키, salesOption root CAS | `200 SalesOptionSupplierItemName` | 400·401·403·404·409·412·422·428·429·503 |

`inspectSupplierTemplate` 본문은 multipart의 `file`, `sheetIndex`, `headerRowNumber`가 모두 필수다. 시트/행은1부터의 기술 좌표이며 선택하지 않은 시트는 보관하지 않는다. xlsx만 읽는다(TRN-FORM-01/02). CSV·xls·xlsm은415 FILE_TYPE_UNSUPPORTED, 암호·손상·머리글 없음·불명/미지원 구조는422 VALIDATION_FAILED다. 상한 초과413 PAYLOAD_TOO_LARGE는 기존 인프라 파일 한도 계약을 따르며 이 작업에서 새 크기/TTL을 정하지 않는다. 읽기 성공은200 정제 구조와 후보이며 파일 자산/저장판/현재 참조 생성은0이다.

서버는 요청 메모리에서 파싱하고 성공·실패 모두 원본을 폐기한다. 자료 줄·다른 시트·원 파일·원 파일명/시트명·수식/계산 캐시·임의 OOXML을 자산·초안·임시파일·로그/감사/trace/receipt·캐시에 넣지 않는다. 첫 자료 줄의 보내는 사람 같은 constant 칸만 후보 text로 메모리 투영할 수 있고, 전체 행·예시 수취인은 응답하지 않는다. 정제 양식 고정값에는 보내는 사람 개인정보가 있을 수 있어 설정 전체를 “개인정보 없음”으로 선언하지 않는다.

후보와 편집 초안은 **클라이언트의 현재 편집 화면 메모리**에서만 유지한다. 서버 draft ID/초안 저장·재조회/자동 저장·별도 수명 TTL은 없다. 취소/화면 이탈 때 원본과 정제 후보를 폐기한다. 기존판 고치기를 취소하면 그 판을 계속 쓰고, 첫 등록 취소는 양식 없음 그대로다. 이 두 계산 POST는 영속 변경이 없으므로 Idempotency-Key/X-Expected-Revision/receipt를 만들지 않는다. CSRF와 현재 대표/소속 검사는 적용한다. 저장 PUT만 §2의 공통 멱등/CAS transaction이다.

### 후보·판매자 확정·닫힌 codec

머리글 기반 연결·날짜 형식은 제안이다. `candidates[].needsConfirmation`은 항상true이며 판매자 저장 없이 적용하지 않는다. 새 파일은 머리글 이름이 정확히 같고 중복 때문에 모호하지 않은 칸만 기존 연결을 **후보로** 이어받는다. 나머지는 origin=unresolved로 “확인 필요”다. 중복 머리글을 금지하거나 같은 값을 여러 칸에 연결하지 못하게 하지 않는다. 필수 표시는 판매자 확정값이며 노란색을 자동 필수 정책으로 만들지 않는다.

허용 binding은 `recipient_name`, `recipient_phone`, `recipient_postal_code`, `recipient_address`, `delivery_memo`, `supplier_item_name`, `order_quantity`, `unit_quantity`, `order_item_number`, `purchase_order_date`, `constant`, `blank` 열둘뿐이다. 연락처는 안심번호 먼저, 주소는 기본+상세 전체(BR-009). 주문 수량은 옵션 주문 개수, 낱개 수량은 구성이 정확히1개일 때 그 주문 개수×구성 수량이다. 구성0개는 필수/선택/미사용 모두 MAPPING_INCOMPLETE로 해당 주문만 제외한다. 구성2개 이상은 선택 낱개 수량 셀만 비우고 필수이면 그 주문만 TEMPLATE_REQUIRED_EMPTY/빠진 칸/예외로 제외한다. 나머지 유효 주문은 보낸다. 임의 합산/자유 수식은 없다. 연결하지 않은 칸은 보유 값이 있어도 빈 문자열이다.

공급처 품목명은 판매 옵션+공급처의 별도 확인값이다. SKU code/name과 동기화하지 않고 공급처 변경 시 옛 공급처 명칭을 가져오지 않는다. GET은 미입력에 null/확인 시각null, PUT은 공백 아닌 itemName과 **옵션 root** CAS로 현재 실효 공급처/구성 전제를 검사한다. 실제 변경은 option→product/listing root에 전파한다. 같은 이름 재저장은 무변경이다. SKU 이름/“x n” 추천은 기획의 제안 범위라 자동 저장·생성 시 대체하지 않는다. 삭제/비우기 정책은 추가하지 않는다.

저장 body는 `definition`과 `confirmed:true`다. `SupplierTemplateDraft`는 불완전 연결을 편집/미리보기할 수 있고 `SupplierTemplateDefinition`만 저장한다. 저장된 칸은 required+blank 금지, constant는 required 여부와 무관하게 공백 아닌 문자열 필수, 그 밖 binding의 constantValue는null이다. purchase_order_date는 네 dateDisplay 중 하나 필수, 다른 binding은null이다. 키 누락/알 수 없는 키·숫자 강제변환은 모든 깊이에서 거부한다. 열 position=배열 위치(1부터), 최소 한 머리글은 공백이 아니며 숨긴 열도 위치를 차지한다. 원 열 순서·머리글·서식은 정제 구조대로 보존하고 편집은 연결·필수·고정값·허용 날짜를 대상으로 한다.

API camelCase는 codec 판1의 snake_case에 대응한다: `ruleFormatVersion→rule_format_version`, `layout→layout_spec`, `columns→column_specs`, `headerHeightPt/bodyHeightPt→header_height_pt/body_height_pt`, `widthChars→width_chars`, `constantValue→constant_value`, `dateDisplay→date_display`, `sizePt→size_pt`, `colorArgb/foregroundArgb/backgroundArgb→color_argb/foreground_argb/background_argb`, `wrapText/shrinkToFit/justifyLastLine/textRotation/readingOrder→wrap_text/shrink_to_fit/justify_last_line/text_rotation/reading_order`. 나머지 키는 그대로다. 모든 명세 key는 required이고 null을 허용한 곳만null이다.

정적 서식은 header/body 각각 font·fill·border(left/right/top/bottom)·alignment 및 고정 행높이·열폭/숨김이다. ARGB는 대문자8자리, font 크기/행높이는양수, 폭은0 이상, indent는0~4294967295 정수·양수일 때 left/right/distributed, textRotation은0~180, readingOrder는0/1/2다. fill none은두색null, solid는전경색 필수·배경null, 나머지는두색 필수. border line none은색null이다. enum 전체는 OpenAPI의 닫힌 schema가 원본이다. 원 theme/style index는 해석된 정적 값으로 바꾸고 원 XML·계산식/스크립트·관계/외부 링크·다른 시트/자료를 숨겨 넣지 않는다.

병합/다중 머리글·복수 본문 서식·gradient/조건부 서식·대각선 테두리·rich text/위아래첨자·그림/인쇄 배치·테이블 자동 스타일·outline/group·해석 불명/콘텐츠 의존 자동 크기처럼 codec 판1이 재현하지 못하는 선택 시트의 서식은422 TEMPLATE_STYLE_UNSUPPORTED 필드 오류로 거부한다. 조용히 버린 뒤 “양식 그대로”라고 응답하지 않는다. 원본 두 양식 전체 스타일의 실제 수용을 문서만으로 보장하지 않는다.

발주 날짜 원본은 **차수 scheduledAt의 Asia/Seoul 날짜**이며 생성 now/UTC 날짜·클라이언트 날짜가 아니다. 시각 없이 `yyyy-MM-dd`, `yyyy.MM.dd`, `yyyyMMdd`, `yyyy/MM/dd`만 허용한다. 업로드 칸 서식이 정확히 넷 중 하나면 그것, 아니면 yyyy-MM-dd를 **후보로만** 제시하고 판매자 저장 때 적용한다. `2026-12-15`의 출력은 각각 `2026-12-15`, `2026.12.15`, `20261215`, `2026/12/15`다. 임의 numFmt/SQL·JS 표현식/대소문자 변환·시간 패턴은 허용하지 않는다. 머리글·수량·날짜·전화·우편번호를 포함한 모든 xlsx 셀은 문자열이다. 앞0을 보존하고 `=`, `+`, `-`, `@`로 시작한 글을 수식으로 실행하거나 임의 문자를 덧붙여 바꾸지 않는다.

### 저장 오류·합성 미리보기

필수 칸 미연결과 고정값 누락은 기존 **422 VALIDATION_FAILED + Problem.errors[]**로 문제 칸을 전부 반환한다. 별도 Problem key/새 전역 오류 enum을 만들지 않는다. path는 `/definition/columns/{0부터의 배열 인덱스}/binding` 또는 `/constantValue` 등 JSON Pointer, code는 `REQUIRED_BINDING_MISSING`, `CONSTANT_VALUE_REQUIRED`, `DATE_DISPLAY_REQUIRED`, `DATE_DISPLAY_INVALID`, `COLUMN_POSITION_INVALID`, `HEADER_REQUIRED`, `RULE_FORMAT_UNSUPPORTED` 등 기계 코드다. 파싱 실패도 `/file` 또는 시트/열 위치와 `TEMPLATE_UNREADABLE`, `TEMPLATE_ENCRYPTED`, `TEMPLATE_STYLE_UNSUPPORTED`로 표시한다. message/detail에는 누락한 실제 값/자료 원문·PII가 없다. 필수 예: 두 번째 칸이면 path=`/definition/columns/1/constantValue`, code=`CONSTANT_VALUE_REQUIRED`.

최초 쓰기의 전제 누락428 PRECONDITION_REQUIRED, 정규10진 안전정수 위반400 BAD_REQUEST, supplier/option root 충돌412 VERSION_CONFLICT와 currentRevision, 다른 의미의 같은 키409 IDEMPOTENCY_KEY_REUSED다. 현재 재인가→원 지문/receipt 재생→최초 요청의 관련 전체 root 선잠금/CAS→업무 저장 순서다. 오류/취소는 양식판·현재 참조·root 증가0, 성공은 새 완성판/현재 참조를 원자로 저장하고 supplier root 실제 변경1회다. 같은 내용이어도 **새 저장 행동**은 새 판이고 같은 키 재생은 원 판이다. 결과 참조만 receipt에 두며 고정값 평문을 복제하지 않는다.

`previewSupplierTemplate`는 실제 주문을 읽지 않고 합성 한 줄과 정적 모양을 반환한다. 불완전 연결/빈 고정값도 구조가 맞으면200 `errors[]`로 짚고 표본을 보여 준다. 구조/codec 오류는422다. 반환 `synthetic:true`, `rowCount:1`, `cells[].value`는 모두 문자열이며 미연결은 빈칸이다. 고정값·첫 자료 후보·저장된 공급처 품목명도 실제 값을 쓰지 않고 합성 표본으로 바꾼다. 실제 수취인/배송 요청/보내는 사람 개인정보가 행에 들어가지 않는다. `saveSupplierTemplate` 성공도 같은 합성 preview를 포함한다. 파일 자산/다운로드 원본·서버 초안·현재판 변경을 미리보기로 만들지 않는다. 실제 차수의 `getBatchPreview`는 기존 생성 파일을 조회하는 별도 기능이며 BR-009/감사/가림을 그대로 따른다.

### 파일 자산·생성 선택·차수 동결·호환

`Supplier.templateFileId`는 기존 파일 자산 ID 그대로이며 새 업로드 원본/양식판 ID가 아니다. 새 `Supplier.currentTemplateVersionId`와 `getSupplierTemplate.currentVersion.id`가 불변 양식판 ID다. 현재판이 없고 legacy asset만 있어도 새 양식 지원으로 추정하지 않는다. createSupplier는 호환 templateFileId 필드에null, updateSupplier는 기존 참조와 같은 값만 받는다. 새 지정/해제/판 UUID 대입은422다. 기존 `/files`, `/portal/files`, `/runner/files`는 operationId/기타 목적을 유지하되 enum 밖 `purpose=supplier_template`은422 VALIDATION_FAILED로 거부하고 대표 전용 `/suppliers/{supplierId}/template/inspect`를 안내한다. 실제 파일 형식 오류의415 FILE_TYPE_UNSUPPORTED는 유지한다. 과거 File.purpose enum/기존 자산은 보존하며 원본을 다시 열어 새 판으로 backfill하지 않는다.

판은 다섯 개를 구별한다: supplier root CAS, option/batch root CAS, 공급처 안 templateRevision(양수 순번), ruleFormatVersion=1, 생성 snapshot ID. `BatchTemplateSelection`의 source는 판 출처 투영이며 새 업무 상태/DB enum을 확정하지 않는다. 필드null은 아직 미선택, source=default는 양식 없이 실제 생성한 기본 열 내려받기, supplier_template는 실제 선택한 지원판, legacy_unknown은 과거 판 증거 없음이다. default/legacy는 templateVersionId/templateRevision/ruleFormatVersion이 모두null, legacy는 snapshot/생성판/날짜/시각도null이다. default에 가짜 공급처 판을 만들지 않는다.

**파일 생성 사건에서** 관련 전체 root를 선잠금한 뒤 현재 저장판·품목명·차수 날짜를 다시 읽어 선택한다. 파일마다 실제 선택 snapshot을 만들고 asset+batch+생성 batchRevision을 결합한다. `File.templateSelection`, `Batch.previewTemplateSelection`은 그 파일의 실제 선택 근거다. 공급처 현재판을 나중에 고쳐도 이미 만든 파일/선택판은 재작성하지 않는다. 파일 생성/미리보기 참조만으로 batch root를 올리지 않는 기존 계약을 유지한다. 주문 등으로 batch 판이 바뀌어 stale이면 previewFileId/previewBatchRevision/previewTemplateSelection은 모두null이며 과거 파일 자산 자체의 선택 근거는 유지한다.

**freeze 사건에서는 실제 사용할 생성 snapshot을** `purchase_orders.template_snapshot_id`로 고정하고 Batch.frozenTemplateSelection에 투영한다. 파일 전 freeze가 필요한 경로는 그 transaction에서 판 선택을 완성한다. freeze 때 최신 supplier 현재판을 이미 만든 파일에 덮지 않는다. freeze 후 양식판/규칙판·옵션 품목명/수량 line snapshot·포함 목록은 불변이다. 기존 prepareBatches의202는 접수이며 실제 파일 생성·전송 완료는 command/batch/job을 재조회한다. getBatchPreview는 조회만 하고 파일 생성/freeze 명령으로 쓰지 않는다.

선잠금 대상/순서는 **공통 일정→판매처 연결→공급처 연결→공급처→상품→옵션→판매→상품주문→차수**, 같은 종류 UUID 오름차순이다. 관련 전체 root 선잠금/CAS 후 영향 집합·현재판·실효 공급처/구성·취소/차수를 다시 검사한다. 잠금 후 집합/전제가 달라지면 효과0 rollback/기존 충돌 처리한다. 단순 SELECT→INSERT나 후행 trigger 잠금을 완결된 업무 경합 보장으로 주장하지 않는다.

`TaskSupplierUpload.input.templateFileId`는 전송할 **생성 파일 자산**이다. BR-019 신규 입력의 templateSelection은 같은 seller/supplier/batch·파일 자산·batchRevision/frozen_at과 결합된 frozen snapshot이고 templateRevision과 같은 선택판 번호를 가진다. 재시도/재인수는 원 입력/snapshot을 쓰며 최신 현재판이나 mutable checkpoint로 바꾸지 않는다. 구 Job/구 응답의 새 필드 생략은 legacy 미상으로 읽고 현재판/default로 추정하지 않는다. 새 writer는 각 응답의 선택 근거를 모두 채워야 하지만 schema의 새 필드를 optional로 두어 구 응답 읽기 창을 보존한다. strict 구 소비자/구 실행기의 지원 확인 전 새 writer/자동 업로드를 열지 않고, 미지원/미확정 양식은409 PREFLIGHT_FAILED 또는422 RULE_FORMAT_UNSUPPORTED 필드 오류로 중단한다.

새 양식판이 없으면 과거 파일 자산 유무와 무관하게 양식 없음이다. 기본 열 내려받기는 허용하되 과거 파일로 새 발주 파일을 만들지 않고 카카오톡 엑셀 공유를 금지한다. 예전 파일만 있는 공급처에는 기획 COPY.md의 “예전 양식 안내”를 보여 다시 올리기를 안내한다. 구성0개는 BR-007 매칭 필요이므로 낱개 수량 칸이 필수·선택·미사용 모두 그 주문만 MAPPING_INCOMPLETE(상품 매칭 필요)로 제외한다. 구성 정확히1개는 주문 수×구성 수량, 구성2개 이상은 선택 칸이면 해당 셀만 빈 문자열, 필수 칸이면 그 주문만 TEMPLATE_REQUIRED_EMPTY/빠진 칸/예외로 제외한다. 나머지 유효 줄은 보내고0줄이면 파일/전송 효과0이다. 이 두 정책을 차수 전체409로 바꾸지 않는다. 기존 DB802aac3/07dd3dd의55000 거부는 이전판 이력이며 현재 API 오류 매핑으로 사용하지 않는다. 기획 PR68 병합 c26897c와 DB65ec764에서 이 분기 제거를 확인했다. 최종 V2/독립 판정과 소비자 인수 전 writer는 열지 않는다.

### 주문의 필수 값 누락·예외

완성 양식 저장과 실제 주문 값 존재 검사는 다르다. 필수 값이 없는 상품주문은 이번 파일에서 빼고 공개 `BatchLine.exclusionReason=TEMPLATE_REQUIRED_EMPTY`를 반환한다. 기존 CLAIM_OPEN·ORDER_CANCELED·MAPPING_INCOMPLETE·PREFLIGHT_FAILED·EXCHANGE_DUPLICATE_SUSPECTED는 유지하며 **닫힌 enum**을 자유 문자열로 바꾸지 않는다. 새 코드일 때 `templateMissingColumns[]`는 필수·최소1개이고 각 원소는 양식판 ID·판 번호/position/header/binding/code를 모두 가진다. 표시 문장 “양식 필수 칸 비어 있음: {칸 이름}”은 이 구조화 목록의 header로 조립하며 unit_quantity 누락에만 COPY.md 묶음 상품 문구를 쓴다. 구성0개는 기존 MAPPING_INCOMPLETE와 “상품 매칭 필요”이며 새 코드·묶음 문구로 분류하지 않는다. 포함 행/다른 제외 사유의 목록은 없거나[]다. 생성 snapshot 전에 제외하므로 snapshotId를 선행 필수로 요구하지 않고 값/수취인 사본은 근거에 넣지 않는다. DB 저장 reason과 공개 enum·화면 문구를 구별하며 저장의 template_required_missing 예외/같은 item target은 DB65ec764의 직접 양식판 FK·같은 xid 지연 검사와 대조했다.

배송 메모는 required=true여도 주문에 없으면 빈칸으로 보내며 제외하지 않는다. 공급처 품목명 미입력도 required이면 누락이다. 원자 transaction으로 제외 근거와 같은 상품주문 예외함의 “양식 필수 칸 비어 있음”을 남기고 상품/옵션 맥락·해당 공급처 발주 시각의 긴급 기준(BR-014)을 유지한다. 나머지 정상 행은 그대로 보낸다. 전량 제외면 TRN-PO-15 “보낼 주문 없음”으로 차수를 취소하고 파일/전송 효과는0이다. 상품주문은 발주대기로 남아 값을 보완한 뒤 “지금 발주”할 수 있다. 예외만 수동 해소해 우회하지 않고 원인을 재검증한다. 값 공백/안심번호·배송메모 예외의 실제 판단과 전송 직전 취소 재조회는 BE 소유이며 DB FK나 문서만으로 완료하지 않는다.

### DTO 필수값·DB 대응·시나리오

아래 새 객체의 나열 필드는 **모두 required**다. `/null`만null 허용, 객체마다 additionalProperties:false다. 저장판은 완성 definition, inspect/미리보기 입력은 draft를 쓴다. 기존 Supplier·Batch·BatchLine·File·TaskSupplierUpload의 추가 필드만 호환 optional이며 위 신규 writer 의무를 따른다. 정확한 enum/조건부 required는 OpenAPI schema가 원본이다.

| 새 DTO/닫힌 구조 | required 필드·타입 |
| --- | --- |
| `SupplierTemplateFont` | `name`: string, `sizePt`: number, `bold`: boolean, `italic`: boolean, `strike`: boolean, `underline`: string, `colorArgb`: SupplierTemplateArgb/null |
| `SupplierTemplateFill` | `pattern`: string, `foregroundArgb`: SupplierTemplateArgb/null, `backgroundArgb`: SupplierTemplateArgb/null |
| `SupplierTemplateBorderSide` | `line`: string, `colorArgb`: SupplierTemplateArgb/null |
| `SupplierTemplateBorder` | `left`: SupplierTemplateBorderSide, `right`: SupplierTemplateBorderSide, `top`: SupplierTemplateBorderSide, `bottom`: SupplierTemplateBorderSide |
| `SupplierTemplateAlignment` | `horizontal`: string, `vertical`: string, `wrapText`: boolean, `shrinkToFit`: boolean, `justifyLastLine`: boolean, `indent`: integer, `textRotation`: integer, `readingOrder`: integer |
| `SupplierTemplateCellStyle` | `font`: SupplierTemplateFont, `fill`: SupplierTemplateFill, `border`: SupplierTemplateBorder, `alignment`: SupplierTemplateAlignment |
| `SupplierTemplateLayout` | `headerHeightPt`: number, `bodyHeightPt`: number |
| `SupplierTemplateDraftColumn` | `position`: integer, `header`: string, `hidden`: boolean, `widthChars`: number, `style`: object, `binding`: SupplierTemplateBinding, `required`: boolean, `constantValue`: string/null, `dateDisplay`: SupplierTemplateDateDisplay/null |
| `SupplierTemplateColumn` | `position`: integer, `header`: string, `hidden`: boolean, `widthChars`: number, `style`: object, `binding`: SupplierTemplateBinding, `required`: boolean, `constantValue`: string/null, `dateDisplay`: SupplierTemplateDateDisplay/null |
| `SupplierTemplateDraft` | `ruleFormatVersion`: 1, `layout`: SupplierTemplateLayout, `columns`: SupplierTemplateDraftColumn[] |
| `SupplierTemplateDefinition` | `ruleFormatVersion`: 1, `layout`: SupplierTemplateLayout, `columns`: SupplierTemplateColumn[] |
| `SupplierTemplateCandidate` | `position`: integer, `binding`: SupplierTemplateBinding, `constantValue`: string/null, `dateDisplay`: SupplierTemplateDateDisplay/null, `needsConfirmation`: true, `origin`: string |
| `SupplierTemplateInspection` | `supplierId`: string, `supplierRevision`: Revision, `baseTemplateVersionId`: string/null, `draft`: SupplierTemplateDraft, `candidates`: SupplierTemplateCandidate[] |
| `SupplierTemplateVersion` | `id`: string, `supplierId`: string, `templateRevision`: Revision, `previousVersionId`: string/null, `definition`: SupplierTemplateDefinition, `createdAt`: string |
| `SupplierTemplateSettings` | `supplierId`: string, `supplierRevision`: Revision, `currentVersion`: SupplierTemplateVersion/null, `legacyTemplateFileId`: string/null |
| `SupplierTemplateSaveRequest` | `definition`: SupplierTemplateDefinition, `confirmed`: true |
| `SupplierTemplatePreviewCell` | `position`: integer, `header`: string, `hidden`: boolean, `widthChars`: number, `style`: object, `value`: string |
| `SupplierTemplatePreview` | `synthetic`: true, `ruleFormatVersion`: 1, `layout`: SupplierTemplateLayout, `rowCount`: 1, `cells`: SupplierTemplatePreviewCell[], `errors`: FieldError[] |
| `SupplierTemplateSaved` | `supplierId`: string, `supplierRevision`: Revision, `version`: SupplierTemplateVersion, `preview`: SupplierTemplatePreview |
| `SalesOptionSupplierItemName` | `salesOptionId`: string, `supplierId`: string, `optionRevision`: Revision, `itemName`: string/null, `confirmedAt`: string/null |
| `BatchTemplateSelection` | `snapshotId`: string/null, `source`: string, `templateVersionId`: string/null, `templateRevision`: Revision/null, `ruleFormatVersion`: 1/null, `generationBatchRevision`: Revision/null, `batchDate`: string/null, `generatedAt`: string/null |
| `TemplateMissingColumn` | `templateVersionId`: string, `templateRevision`: Revision, `position`: integer, `header`: string, `binding`: string, `code`: "TEMPLATE_REQUIRED_VALUE_MISSING" |

| 승인 DB 입력(R79 §2~6·draft.2/codec 판1) | API 대응·대조 |
| --- | --- |
| supplier_template_versions + suppliers.current_template_version_id | Version.id/templateRevision/previousVersionId/definition, Supplier.currentTemplateVersionId. 같은 seller/supplier 완성 불변판 원자 저장, supplier root CAS와 구별 |
| column_specs/layout_spec·rule_format_version=1 | Definition/Draft와 12종 binding, 모든 깊이의 닫힌 서식 키·타입, camel↔snake 대응, 날짜4종/KST/문자 셀 |
| sale_option_supplier_items | 옵션+공급처 itemName/확인 시각, 옵션 root CAS·실효 공급처 재검사·snapshot 보존 |
| batch_template_snapshots·batch_preview_assets | BatchTemplateSelection·File/Batch.previewTemplateSelection, 실제 생성판/파일 자산·생성 batch 판·KST 날짜 결합 |
| purchase_orders.template_snapshot_id·job_input_snapshots.template_snapshot_id | Batch.frozenTemplateSelection·TaskSupplierUpload.input.templateSelection, 실제 생성 선택→freeze 고정·재시도 불변 |
| batch_template_line_snapshots | 생성에 사용한 옵션/공급처 품목명·주문/낱개 수량 text. 새 수취인 JSON 사본 없음 |
| po_exclusions + typed 누락 근거·exceptions | 생성 snapshot 없이 불변 양식판 직접 참조의 BatchLine.templateMissingColumns 목록·공개 닫힌 enum+구조화 빠진 칸 목록·template_required_missing/item target 원자 저장 |
| 기존 template_asset_id/template_revision·legacy 자료 | 파일 자산 ID 의미 유지·새 판 미추정·default/legacy_unknown/미선택 구분 |

SCN-FORM-01은 inspect→명시 저장→합성 preview, 02는415/422·저장0, 03은 칸별422 후 수정 저장, 04는 자료/다른 시트/원본 미보관과 실제 개인정보 없는 합성 한 줄, 05는 같은 머리글 후보/현재판 유지/새 파일부터 새 판, 06·07은 클라이언트 초안 폐기와 기존판 또는 양식 없음 유지다. SCN-PO-17은 필수 누락 제외 목록/예외·배송메모 예외·문자 셀/열 순서·숨김, 18은 전량 제외/파일·전송0/발주대기 후 재검증으로 대응한다. TRN-FORM-01~07·TRN-PO-15의 상태/부작용을 새 API 편의로 바꾸지 않는다.

| 시나리오 | API·결과 대조 |
| --- | --- |
| SCN-FORM-01 | inspect 후보→명시 save200→합성 preview. 확인 전 적용 금지 |
| SCN-FORM-02 | inspect415/422와 이유·저장 효과0 |
| SCN-FORM-03 | save422 errors의 문제 칸 전체→수정 후 새 저장 요청 |
| SCN-FORM-04 | 원본/자료/다른 시트 미보관·개인정보 없는 합성 한 줄 |
| SCN-FORM-05 | 같은 머리글 연결 후보·저장 전 현재판 유지·기존 생성 파일 불변 |
| SCN-FORM-06 | 기존판 편집 취소는 클라이언트 초안 폐기, 현재판 유지 |
| SCN-FORM-07 | 첫 등록 취소는 초안 폐기, 양식판/자산/서버 초안0 |
| SCN-PO-17 | 필수 누락 목록/예외 원자 저장·배송메모 예외·문자 셀/열 순서·숨김 |
| SCN-PO-18 | 전량 제외 차수 취소·파일/전송0·주문 발주대기 후 재검증 |

### 검증 범위와 남은 의존성

검증 등급 V1이다. 다음 표와 서식 정리 문단은 **R98 이전 API24de887의 검증 이력**이다. 당시 API0e89d55/24de887와 DB f45c2f8/802aac3를 대조한 결과이며 정책이 바뀐 현재판의 성공으로 소급하지 않는다. 현재 시험·DB65ec764 대조는 §15와 PR의 같은 head 증거를 따른다. 파서/writer·원본 미보관·xlsx 문자 셀/서식 재현·대표 확인·동시 transaction·웹 화면 실행의 증거를 문서 검증으로 대신하지 않는다. API/DB CI·독립 판정·병합은 각각 구분하며 이 PR은 초안으로 둔다.

| 실제 로컬 실행 | 결과·범위 |
| --- | --- |
| `pnpm ci:contract`(Node26.15.0·pnpm12.29.0) | 기존 회귀118건 통과. 공급가 시험이 전체 문서 draft.6을 고정하던 단언만 제거했고 공급가 필드·응답·CAS 검사는 유지했다 |
| `python -m openapi_spec_validator docs/contracts/openapi.yaml` | OpenAPI3.1 파싱 성공 |
| `npx --yes @redocly/cli@2.91.0 lint docs/contracts/openapi.yaml --extends minimal` | 오류0·기존 경고14. 추가 schema 예시와 조건부 제약을 포함해 검증 |
| JSON Schema2020-12·FormatChecker 보조 대조 | 856개 확인: schema178개 메타, operationId157개 유일(신규6), 신규 schema25개, 경계/예시·범위 밖 경로/공통 오류·인증·헤더 불변·승인 codec/시나리오 대조. 실행 스크립트/출력은 PR 증거에 보존 |
| 최종 DB V2/source 대조 보조 스크립트 | 고정 PR64 head f45c2f8, clean 실행 d10c44d의 PG17.12 V2 --mutations32명령 종료0·136파일 source를314개 확인으로 대조, DTO 의미 불일치0. SQL SHA-256 `14d7d5d342f091a1764f00dd49e3974a43b96398e85b94a0fe3df09107cbafb2`·codec·기존 SQL10개 바이트 일치. 동료의 실제 격리 실행 증거 대조이며 독립 DB 판정/병합·운영 적용과 별도 |
| 조회 시점 최신 DB source 대조 | 802aac3·clean ec21ba3의 V2-02 32명령 종료0·136파일·양식 변이5/5를317개 확인으로 대조, 불일치0. 공백만인 고정값/머리글/품목명 거부 보강이며 새 SQL hash는 `68db950f8e0b74c3aa5a38495c56cff99511880cf7d6a0917ff9cce7581144e7`. API 기존 공백 거부 규칙과 일치, 독립 DB 승인/병합 별도 |
| `pnpm lint`, `pnpm typecheck` | 로컬 정적 검사·전체 타입 검사 통과 |
| `python3 scripts/ci/check-planning.py`, `python3 -m unittest discover -s scripts/ci -p test_scope.py`, `git diff --check` | 기획 원장/투영/hash 일치·scope 회귀7건·공백 검사 통과 |

원장 `project wiki-flush sellerOrder --into <이 워크트리>` 실행 결과 대기 줄은0이었다. 최종 DB V2 증거 대조와 동일 API head 원격7잡 CI 판정은 분리해 PR에 갱신한다. YAML 비교에서 요청·응답·헤더·권한의 의미 변경0을 확인했고 Batch/File 기존 조건문의 따옴표·배열 들여쓰기8줄만 원 서식으로 복원했다. 기존 노드의 불필요한 위치 이동은 없으며 큰 삭제/추가 묶음은 반복 구조에 따른 diff 표시로 구분한다.

CORE_VALUE 끝 점검: 상품→판매 옵션에서 공급처 품목명을 확인하고, 누락 주문/예외에 상품·옵션 맥락을 유지한다. 공급처별 한 번 전송은 보존하고 새 최상위 작업 구조/시각 흐름을 만들지 않는다. 금액·모름/0·차액 의미와 기존 판매처 정책은 바꾸지 않는다. 결정 변경이 없는 계약 작업이므로 결정 위키는 편집하지 않으며 PR 개설 시 원장 wiki-flush의 대기 줄만 현재 워크트리에 반영한다.

## 15. R98 조건부 수정·기획 PR68 인수

최신 정책 입력은 [기획 PR #68](https://github.com/tom783/sellerOrder/pull/68)의 고정 head `5e526fcb5dbf9ed2ed5bfab8cd4835267aa6d9bd`와 개발 총괄의 즉시 정정이다. 직접 읽은 BR-019·BR-007·[COPY.md](https://github.com/tom783/sellerOrder/blob/5e526fcb5dbf9ed2ed5bfab8cd4835267aa6d9bd/docs/COPY.md)를 적용한다. 입력 고정 당시 OPEN이던 PR68은 실제 병합 `c26897c4dfae8e1be89835d0c1c1f374274db8c3`·mergedAt `2026-12-14T15:54:31Z`를 직접 재조회했다. 원격 main에 포함된 BR-007/BR-019·시나리오/COPY 원문 바이트를 고정 head와 대조했다. 앞선 답 대기 두 건은 이 병합 정책으로 대체했으며 중복 질문하지 않는다. DB64는 충돌 해소/정책 반영 head `65ec764ca71b8a5aff853b05d46066a340a5f5e9`를 읽었고 최종 V2·독립 판정/병합은 별도 gate다.

### 제외 코드·구조화 목록·소비자 호환

| 공개 제외 enum | 뜻/표시 자료 |
| --- | --- |
| CLAIM_OPEN | 기존 열린 클레임 사유 유지 |
| ORDER_CANCELED | 기존 취소 사유 유지 |
| MAPPING_INCOMPLETE | 기존 매칭 필요. 구성0개도 낱개 수량 칸의 사용 여부와 무관하게 이 코드와 “상품 매칭 필요” |
| PREFLIGHT_FAILED | 기존 사전 조건 실패 사유 유지 |
| EXCHANGE_DUPLICATE_SUSPECTED | 기존 교환 중복 의심 사유 유지 |
| TEMPLATE_REQUIRED_EMPTY | 신규 양식 필수 값 누락. templateMissingColumns 최소1개 필수, included=false |

화면 문구를 exclusionReason 안에 넣거나 enum을 자유 문장으로 넓히지 않는다. `templateMissingColumns`의 기존 필드가 칸 이름과 binding을 담으므로 별도 표시 문자열/빈 사유 필드를 추가하지 않는다. 각 원소는 `templateVersionId`, `templateRevision`, `position`, `header`, `binding`, `code`가 모두 필수다. 원 머리글이 빈 사용 열은 header를 바꾸지 않고 기존 position으로 “열 {position}”을 표시한다. binding=unit_quantity의 이 사유는 구성2개 이상에만 해당하므로 묶음 문구를 고를 수 있다. 구성0개는 별도 기존 코드라 묶음으로 잘못 표시하지 않는다. 실제 양식판의 required 칸인지·제외/예외 원자 저장은 BE/DB 인수 사항이다.

새 enum·비어 있지 않은 목록 수용과 알 수 없는 사유의 안전한 표시가 **실제 소비자에서 검증되기 전 새 값을 발행하지 않는다**. 알 수 없는 제외 사유는 “알 수 없는 제외 사유”로 표시하고 자동 포함·해제·재전송하지 않는다. 생산 스키마는 닫힌 enum을 유지하며 이 fallback 선언/계약 시험을 실제 웹·실행기 전환 증거로 대신하지 않는다.

### 기획68의 주문별 처리

| 구성 수·낱개 수량 칸 | 해당 주문 | 유효한 나머지 주문 |
| --- | --- | --- |
| 0개·필수 | MAPPING_INCOMPLETE, “상품 매칭 필요”, 파일 행 없음 | 보냄 |
| 0개·선택 | MAPPING_INCOMPLETE, “상품 매칭 필요”, 빈칸/수량0 행으로 보내지 않음 | 보냄 |
| 0개·미사용 | MAPPING_INCOMPLETE, “상품 매칭 필요”, TEMPLATE_REQUIRED_EMPTY/묶음 문구 금지 | 보냄 |
| 정확히1개 | 주문 수×구성 수량을 문자열 셀로 넣음 | 보냄 |
| 2개 이상·선택 | 그 셀만 빈 문자열로 두고 보냄 | 보냄 |
| 2개 이상·필수 | TEMPLATE_REQUIRED_EMPTY+빠진 칸·예외함, COPY.md 묶음 사유 | 보냄 |
| 전부 제외 | 빈 파일/전송 없음(TRN-PO-15) | 보낼 줄0 |

예전 파일 자산만 있는 공급처는 양식 없음으로 보고 기본 열 내려받기를 허용한다. 과거 파일 재사용과 카카오 엑셀 공유는 금지하며 COPY.md의 “예전 양식 안내”를 사용한다. 이 경우와 복수 구성의 미정 낱개 수량을 차수 전체409로 막지 않는다.

### 일반 업로드·미리보기 호환·업무 조건 매핑

| operation/조건 | 현재 계약 |
| --- | --- |
| uploadFile/uploadPortalFile/uploadRunnerEvidence의 enum 밖 purpose=supplier_template | 422 VALIDATION_FAILED, errors.path=/purpose. 새 양식은 대표 전용 inspect 안내, portal/runner 권한 확대 없음 |
| 위 일반 업로드의 실제 파일 형식/미디어 오류 | 기존415 FILE_TYPE_UNSUPPORTED 유지 |
| inspectSupplierTemplate의 실제 비xlsx 형식 | 기존415 유지. enum 밖 목적422와 별개 |
| getBatchPreview GET 미생성/가림·만료/stale | 409 FILE_NOT_READY / 410 FILE_EXPIRED / 412 VERSION_CONFLICT. 기존200 File과 operationId를 유지하는 오류 응답 추가이므로 소비자 호환 표에 포함 |
| 생성 대상 구성 SKU의 공급처가 차수 공급처와 다름 | 재인가/같은 seller 소속 확인→관련 root 선잠금/CAS→구성 다시 읽기로 확인한 업무 조건에서 prepareBatches/dispatchBatch/dispatchBatches/retryBatchDelivery/prepareBatchShare의409 PREFLIGHT_FAILED |
| saveSupplierItemName에서 현재 실효 공급처와 요청 supplierId 불일치 | 같은 seller/권한 확인 후 supplier→product→option 잠금·다시 읽기로 확인한 해당 조건의409 PREFLIGHT_FAILED |

이미202로 접수된 command/행은 같은 승인 code를 기존 비동기 결과로 보고하며 나중에 HTTP409 응답을 보내지 않는다. 교차 tenant는 존재 힌트 없는404, 현재 권한 실패403을 유지한다. 23514·42501 전체를409로 낮추지 않는다.

현재 대조한 DB head는 **`65ec764ca71b8a5aff853b05d46066a340a5f5e9`**다. [R100 인수](https://github.com/tom783/sellerOrder/blob/65ec764ca71b8a5aff853b05d46066a340a5f5e9/docs/db/T277-46-r100-api-handoff.md)·[소비 diff/hash](https://github.com/tom783/sellerOrder/blob/65ec764ca71b8a5aff853b05d46066a340a5f5e9/docs/db/evidence/T277-46-r100-consumer-diff.json)·[DB 계약 §16](https://github.com/tom783/sellerOrder/blob/65ec764ca71b8a5aff853b05d46066a340a5f5e9/docs/contracts/DB.md)·[runbook](https://github.com/tom783/sellerOrder/blob/65ec764ca71b8a5aff853b05d46066a340a5f5e9/docs/db/T277-46-runbook.md)·실제 migration을 읽기 전용으로 확인했다. 예전 자산/미정 낱개 수량의 종전55000 두 분기는 제거됐으며 현재 API의 차수 전체409가 아니다.

| DB 고정 입력 | 현재 API 대응·대조 결과 |
| --- | --- |
| 공개 primitive4개 | signature/default/반환형·실행 권한 유지. 양식 저장 supplier CAS·품목명 option CAS·snapshot batch CAS·날짜4형식 동일 |
| 공개 컬럼/codec 판1 | snake↔camel key·required/null·enum·수치·문자/date 의미 유지. codec SHA-256 `9bb9051c540eb864fe27157916919a7f2bc1e59a0582111a03c6554ff6fa428a` |
| 변경 함수2개 | so_template_snapshot_guard/so_create_batch_template_snapshot의 legacy 허용·구성0/1/복수 조건 변경을 DTO 모양 유지와 구분해 대조 |
| 제외·생성/freeze/Job | 인가·같은 seller 확인→정렬 root 선잠금→CAS/실제 구성·현재판·필수 값 재검사→주문별 제외·필수 누락 칸/예외/같은 item target 원자 저장→**갱신 batch revision**으로 정상 행 snapshot 생성→실제 자산 연결→그 snapshot freeze. templateFileId는 파일 자산 ID, 재시도는 동결판 유지 |
| 양식판 직접 누락 근거 | snapshot 생성 전에 불변 양식판/position을 직접 참조하고 같은 xid의 예외/target을 검사. 구성0은 기존 MAPPING_INCOMPLETE이며 template_required_missing으로 바꾸지 않음 |
| DB 정책 V1 | [r100-v1-04 JSON](https://github.com/tom783/sellerOrder/blob/65ec764ca71b8a5aff853b05d46066a340a5f5e9/docs/db/evidence/T277-46-r100-v1-04.json)의 PG17.12·16명령 종료0·혼합 차수6종/legacy·양식 변이13/13 확인. SQL/양식 검증 코드는 현재판과 같음 |
| 최종 PG17 V2/CI | V1 뒤 AUTH-1 통합으로140 source 중8개 변경. V1을 최종 clean V2로 대신하지 않으며 최종 source/JSON·같은 DB head CI·독립 검수/병합 대기 |

현재 migration SHA-256은 `18759b542a2194173292e5b3fb67a6b2e7a5c6e39391ab4a5f000e7f3e5a52dc`다. 이전802aac3의 공개 signature/권한/컬럼/codec이 유지된 사실과 정책 동작 변경을 직접 확인했으며 현재 API의 DTO/승인 정책 의미 불일치는0이다. DB 독립 승인·운영 적용·최종 V2 성공을 뜻하지 않는다.

현재 SQL의 혼합/실효 공급처23514에는 안정 CONSTRAINT/DETAIL/HINT 식별자가 없고 RAISE의 ERRCODE와 자연어 message만 있다. SQLSTATE만으로 분류하거나 메시지 문자열을 안정 식별자로 발명하지 않는다. 위 업무 조건을 잠금 뒤 선행 검사하고, DB 거부를 매핑할 때도 확인 가능한 명명 조건/진단이 필요하다. 근거가 없으면 다른 사유로 추정해 공개하지 않고 기존 공통 서버 오류 경로로 처리한다. 이 부족분은 조정자에게 보고했고 DB 파일은 수정하지 않는다. **미제외 구성0개·필수 복수 구성 미정 행을 강제로 snapshot에 넣을 때의23514는 잘못된 writer의 DB 불변식 실패**이며 새 차수 전체 업무409로 바꾸지 않는다.

### 시험·남은 BE 인수

새6개 operation의 실제 OpenAPI 요청/완전한 성공 응답·필드 required/null·추가 필드 거부·조건부 필수·오류 payload·헤더/권한·상태를 contract 시험에서 검증한다. 기존 공급가 전역판 고정 실패 단언은 `0.1.0-draft.N` 형식 단언으로 복원하고 공급가 응답·CAS 단언을 유지한다. Zod 변환기가 if/then/else를 지원하지 않아 시험 전용 Ajv2020+formats를 사용하며 런타임 의존성은 추가하지 않는다. 실제 HTTP/DB/화면 실행 증거는 아니다.

| R98 실제 로컬 실행 | 결과·한계 |
| --- | --- |
| `pnpm ci:contract` | 243건/3파일 통과(기존118+신규125). 새6개 operation·enum/필수 목록·0개 필수/선택/미사용·나머지 정상 주문·legacy 기본 열·업로드422/형식415의 긍정/부정 사례 |
| OpenAPI3.1 parser / Redocly2.91.0 minimal | 파싱 성공·오류0·기준과 같은14경고 |
| `pnpm lint`, `pnpm typecheck` | 전체 정적/타입 검사 통과 |
| 고정 기획 병합판·DB65ec764 보조 소스 대조 | 242개 확인·DTO/정책 의미 불일치0. SQL/codec·함수4개 signature/권한·변경 본문2개·기존 SQL10개·V1 source/실행 기록 대조. DB 실행을 이 작업에서 반복한 것은 아님 |
| 기획 투영·CI scope 회귀·공백 | 기존 검사 명령으로 확인하며 PR에 실제 종료 결과를 기록 |

YAML은24de887의 기존 노드 위치·서식을 보존해 의미가 바뀐 노드와 새 사례/인수 근거만 추가했다. 계약/시험 수정 외 DB·앱·화면 코드는 바꾸지 않는다. 동일 API head 원격7잡·contract 실제 실행 수는 PR 본문에 별도 고정하며 이전 head 녹색을 현재 성공으로 옮기지 않는다.

미결 BE 인수는 ① Excel 소문자 mm·내장 날짜 numFmt를 네 날짜 후보로 해석하는 정확한 규칙과 대표 파일 확인 ② 시트 이름이 없는 inspect에서 사용자가 sheetIndex를 고르고 실제 workbook 순서/숨김 시트와 대응하는 절차다. 이 PR은 첫 시트 자동선택이나 추가 날짜 패턴 정책을 확정하지 않는다. 기획68 병합판/DB65ec764 정책·DTO 대조는 완료했고 DB 최종 clean V2·같은 DB/API head CI·독립 검수·새 enum 소비자 전환을 구분해 R98 최종 판정을 받는다. 승인·병합·원장 종료는 조정자가 맡는다.

## 16. DEC-038 상품·홈·검색 조회 보강 (T277-74)

### 입력과 호환성

착수 워크트리 `T277-74-work-read-contract`의 HEAD와 fetch한 `origin/main`은 `1810f1103fc046dedfe3054a8aa3c711717239b8`다. [DEC-038 기획 PR #73](https://github.com/tom783/sellerOrder/pull/73)의 병합판과 읽기 전용 조사 `/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/docs/verification/T277-73-contract-audit.md`를 입력으로 삼았다. 조사 문서는 T277-73 워크트리의 읽기 전용 입력이며, 이번 검증 근거는 별도 [T277-74 기록](../verification/T277-74-read-contract.md)에 남긴다. R105/R108/R110의 정책 원문은 [기획 PR #77](https://github.com/tom783/sellerOrder/pull/77) 고정 head `e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256`다. 초기에는 OPEN으로 읽었고 이후 기획 병합 `bdd5e3b5d8e515d587f9dd90b45284e74168157f`의 main 내용이 이 고정판과 같음을 확인했다. R107 뒤 받은 DB 조회 초안은 [PR #81](https://github.com/tom783/sellerOrder/pull/81) 고정 head `1e42442fe28c33a9417a6bcff8cdd529c00542f5`의 §3.2/Q03이다. 이 판도 최초 대조 때는 OPEN이었고 DB 병합 `ac2efdbad3a214260686272da5108018274114d1`의 main 내용 일치를 확인·인수했다. R111은 읽기 집합 대조와 그룹 쓰기 저장 미충족을 구분한다. 아래 별도 읽기 표현은 승인 기획/DB의 읽기 의미를 소비한다. 공통 unit PR84의 main `0dfacb5b0ee89cfdd94bc8c2d86a3ec05cb893ba`도 인수했으며 최종 V2와 같은 head 원격7잡은 해당 PR83 검증 증거로 판정한다. Listing.id/저장 키와 기존 쓰기 의미는 바꾸지 않는다.

기존 operationId·SellerSession·오류 형태·Revenue 계산식과 `listOrders`/`listBatches`/`listExceptions`의 `productId` 필터를 재사용한다. 상품 주문·발주·예외 전용 endpoint, 판매 금액의 새 정의, DB 열·일정/발주 정책은 만들지 않는다. 새 query enum/필터와 응답 필드는 가산 변경이며 다음 조건을 구분한다.

- 구 공급자 응답은 새 optional 필드 없이도 검증된다. 생략은 미지원이며 null·0·예정 없음으로 해석하지 않는다.
- 새 `listProducts(sort=work_priority)` 공급자는 `ProductPage.workSort`와 각 행 `Product.workSortRevenue`를 반드시 제공한다. 기존 sort 응답에서는 생략할 수 있다.
- 새 `listProducts` 공급자는 sort·검색·페이지와 무관하게 `ProductPage.connectionSummary`를 제공한다. SCR-05 전용 `listListingConnectionRows`는 별도 읽기 모델을 반환하며 기존 `listListings`를 바꾸지 않는다.
- 새 `getProduct` 공급자는 `Product.nextDispatch`, 새 `getDashboard` 공급자는 `Dashboard.counts`를 반드시 제공한다. 목록의 상품 응답에 nextDispatch를 강제하지 않는다.
- `listProducts`와 `listOrders`는 cursor의 기존 보존 창이 만료되면 `410 CURSOR_EXPIRED`를 반환하는 계약을 포함한다. 잘못된 cursor의 `400 INVALID_CURSOR`와 구분하며, 만료 뒤에는 목록 전체를 재동기화한다.
- 상품 검색 `listProducts.q`가 공백뿐이어서 앞뒤 공백 제거·정규화 뒤 빈 값이 되면 `400 BAD_REQUEST`다. q를 생략해 기존 목록을 읽는 경우와 구분한다.
- 엄격한 구 응답 검증기는 가산 필드에도 실패할 수 있다. 현재 웹은 Zod 소비 projection으로 새 필드를 허용하며 기존 컴파일/fixture 회귀로 확인한다. 새 UI 기능은 생성 타입이 있다는 이유만으로 개방하지 않고 새 공급자 지원을 확인한다.

### 상품 목록과 고정 정렬 snapshot

`sort` 생략과 `urgent_first`의 기존 긴급 우선·등록 시각·id, `registered`의 기존 등록 시각·id 의미는 바꾸지 않는다. DEC-038 소비자는 새 `work_priority`를 명시한다. 서버는 다음 키로 정렬하고 첫 페이지 snapshot에 고정한다.

1. `urgentCount>0`인 상품, 그 밖에 `todoCount>0`인 상품, 나머지 순이다. 긴급과 할 일이 모두 있으면 첫 묶음 하나에만 둔다.
2. 각 묶음 안에서 고정30일 `salesAmount`가 있는 상품을 금액 내림차순으로, 금액 동률은 이름 오름차순으로 둔다. 0원은 유효한 금액이다. 부분 확인 합은 그대로 사용하고 `unknownAmountCount`를 보존해 “미확인 n건 제외”를 표시한다. 확인10만 원·미확인1건인 A는 전액 확인8만 원인 B보다 앞선다(R108).
3. 확인 금액이 전혀 없어 `salesAmount=null`인 상품만 해당 묶음 끝에 이름순으로 둔다. null을0으로 바꾸지 않는다. 이름 비교는 NFC 정규화한 Unicode scalar 순서이며 대소문자/공백은 유지한다. 이름까지 같으면 불투명 상품 ID의 Unicode scalar 오름차순을 최종 키로 쓴다. DB/브라우저의 기본 locale 정렬에 맡기지 않는다.

정렬 기간은 첫 페이지 `asOf`의 KST 날짜 기준 `[29일 전00:00, 다음날00:00)`이며 `Revenue.period`의 기존 기간 규칙과 같다. 결제 기준은 기존 BR-018대로 토스 `orderedAt`, 직접/SNS 결제 확인 시각이고 확인된 취소·반품/교환 재발송 제외·부분 금액 규칙을 재사용한다. `ProductPage.workSort.period`와 각 행 `workSortRevenue.period`는 같다. 표시용 `Product.revenue`는 요청 `from/to`를 사용하므로 자유 기간과 정렬30일은 다를 수 있다. 같은 판매처 필터가 적용되는 기존 Revenue 범위를 재사용하며 새 금액 집계 정책을 추가하지 않는다.

cursor는 seller/현재 권한·정규화 q·표시 from/to·salesChannel·groupBy·sort·snapshot에 묶인다. **R163의 일반 상품 조회(homeFilter/homeSnapshot 없이 시작)는 독립 `products` root와 내부 `product_list` namespace를 사용하며 최초 MVCC의 전체 상품 집합·순서·정렬 키와 요청 표시기간의 Product.revenue·unknownAmountCount/취소·반품 집계를 독립 snapshot에 고정한다.** 후속 페이지는 최초 `asOf`, 기간, 이름·할 일·금액 정렬 키와 표시 집계를 그대로 유지한다. 중간에 주문·취소가 추가되거나 KST 자정을 지나도 현재 집계를 최초 asOf에 붙이거나 재정렬하지 않는다. cursor 없이 명시 새로고침할 때 새 snapshot을 받는다. 일반 상품 cursor는 **최초 DB asOf+900초**에 만료되며 요청·후속 페이지로 연장하지 않는다. 만료 판별용 비민감 기록은 `expires_at+24시간`까지 보존하여 범위를 통과한 정당한 만료는410 `CURSOR_EXPIRED`, 그 뒤 발급 여부를 확인할 수 없으면400 `INVALID_CURSOR`다. 범위 밖은 만료 전후 모두400이고, 두 오류 모두 token/cursor를 버리고 같은 필터의 첫 페이지부터 새 조회한다. 현재 인증/인가·가림·활성·coverage는 매 호출 재검사한다. 일반 상품 snapshot은 home/SCR-05와 FK·CASCADE·수명을 결합하지 않는다. §17의 homeFilter/homeSnapshot은 구성·순서만 고정하고 표시 매출/asOf는 현재 요청에서 읽는 별도 경계다. 이 결정은 상품 이외의 일반 cursor 보존 시간을 변경하지 않는다.

### SCR-05 연결 필요 표시줄과 제품 뼈대 전체 수

`GET /listing-connection-rows`의 `listListingConnectionRows`는 `ListingConnectionRowPage`를 반환하는 **읽기 전용** 가산 endpoint다. 기존 `/listings`·`listListings`·`Listing.id=sales_listings.id` 저장행 UUID와 모든 쓰기 operation/요청/응답은 그대로다. `ListingConnectionRow.id`는 snapshot 안에서 안정적인 별도 불투명 표시줄 ID이며 저장행 UUID·규칙 ID·쓰기 capability가 아니다. 소비자는 이 ID나 표시용 대표 원문을 기존 `updateMapping`/`savePreparationRows` 등에 전달해 그룹 연결을 수행하지 않는다.

DB81의 §3.2/Q03과 같은 순서로 집합을 만든다. 먼저 현재 seller 권한·sales_source/저장행의 기존 활성 조건(retired_at 등)·snapshot을 적용한다. 그 뒤 같은 seller/source 안에서 다음 두 영역을 구분해 묶는다.

| 영역 | 그룹 정확값 | 그룹화에 쓰지 않는 값 |
| --- | --- | --- |
| 외부 상품 ID IS NOT NULL | source + external_product_id + option_text_raw | 상품명·외부 옵션 ID·source_listing_key·Listing.id |
| 외부 상품 ID IS NULL | source + product_name_raw + option_text_raw | source_listing_key·Listing.id·비슷한 상품명 |

외부 ID `감귤`과 ID 없는 상품명 `감귤`은 별개 영역이다. trim·NFC·대소문자·띄어쓰기·유사도 정규화를 하지 않는다. 빈 옵션은 정확값이며 빈 문자열을 NULL로 치환하지 않는다. 판매처는 `salesSourceId=sales_sources.id`로 구분하고 같은 표시 이름/계정처럼 보인다는 이유로 다른 source를 합치지 않는다. 직접/SNS도 자기 source를 사용하고 엑셀은 접수 방식이라 별도 판매처를 만들지 않는다. 주문에서 처음 발견된 판매도 같은 원문 집합에 들어온다.

전체 구성행으로 그룹을 만든 뒤 `발견됨` 또는 `제안있음`이 하나라도 있으면 연결 필요 집합에 넣는다. `연결됨`·`재확인필요` 구성행이 함께 있어도 하나의 표시줄로 세고 `mappingStates`에 모든 상태를 보존한다. 상태를 먼저 필터링하거나 단일 대표 상태로 축약하지 않는다. 재확인필요만 있거나 연결됨/재확인필요만 섞인 그룹은 제외한다. 재확인필요의 기존 상품 아래 노출과 새 매칭 필요 주문의 상품 할 일/홈 발주·상품 할 일은 기존 계약을 유지한다.

`memberCount`는 대상 저장행 전체 수다. 구성행은 페이지로 쪼개지지 않으며 응답에 일부 저장행 UUID를 연결 대상으로 제공하지 않는다. `displayProductName`은 snapshot 구성행의 저장행 ID Unicode scalar 순 첫 행의 상품명 원문으로 결정한다. 이 선택은 화면 표시를 결정적으로 만들기 위한 것이고 대표 연결 대상을 정하는 정책이 아니다. 외부 ID가 있는 그룹의 서로 다른 상품명도 그대로 같은 집합에 속한다. `waitingOrderCount`는 기존 Listing.waitingOrderCount의 매칭필요/발주대기 범위를 구성행 전체에 적용해 고유 order_item_id를 센 별도 영향 주문 수다. 표시줄 수나 주문 수량과 혼동하지 않는다.

목록은 source ID→식별 영역→상품 식별 원문→옵션 원문→최종 표시줄 ID의 Unicode scalar 순서로 고정한다. 같은 그룹의 행들을 먼저 페이지로 자르거나 source_listing_key별로 분할하지 않는다. `connectionSummary.totalCount`는 이 전체 그룹 집합을 페이지 절단 전에 센 수다. `ProductPage.connectionSummary`도 정확히 같은 정의를 사용한다. 제품 검색 q·표시 기간·판매처 필터·선택 상품·정렬·페이지와 무관한 seller 전체 SCR-05 집합이다. 확인된0은 현재 조회 snapshot에 표시줄이 없다는 뜻이며 판매처의 미수집 자료까지0이라고 주장하지 않는다. 집계 불가를0으로 반환하지 않고 기존503을 사용한다.

`connectionSummary`는 `{totalCount,asOf,snapshot}`이고 snapshot은 불투명 읽기 token이다. 제품 목록 첫 응답에 결합한 요약 token을 같은 제품 cursor의 후속 페이지에도 유지한다. SCR-05 목록을 열 때 이 token을 새 `snapshot` query로 전달하면 같은 그룹/구성행·상태·영향 수·순서·전체 수를 읽는다. SCR-05를 직접 열어 token을 생략하면 새 집합을 고정한다. 이어지는 cursor는 token에 결합되며, token도 함께 보냈으면 일치해야 한다. 페이지의 asOf와 요약 asOf도 같아야 한다. `hasMore`는 `nextCursor!=null`과 일치한다.

새 목록에는 제품 검색/거르기 query를 추가하지 않는다. cursor·limit(기존 기본50/최대100)·snapshot만 받으므로 전체 수가 다른 검색 집합의 수로 바뀌지 않는다. **R153의 새 독립 규칙에 따라 SCR-05 snapshot과 그 token·후속 cursor는 최초 DB asOf + 900초에 만료되며 읽기·페이지·재생으로 연장하지 않는다.** 만료 판별용 비민감 기록은 `expires_at + 24시간`까지 유지한다. 이 기록으로 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 확인할 수 없으면400 INVALID_CURSOR다. 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 새 snapshot을 읽는다. 홈 snapshot과는 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다. 홈의 재발급·만료·정리로 SCR-05를 연장하거나 함께 제거하지 않는다. 일반 cursor의 기존 보존 계약은 바꾸지 않는다. 현재 권한은 매 요청 재검사한다. 권한 범위가 달라진 snapshot은400 INVALID_CURSOR로 무효화해 낡은 전체 수와 축소된 행을 섞지 않는다. 최초 인증/인가 실패는 기존401/403이다. token에 원문 키/PII를 평문·가역 사본으로 넣거나 일반 로그/오류에 복제하지 않는다.

**R111 저장/쓰기 경계:** 현재 mapping_rules의 외부 ID NOT NULL, 같은 정확키 활성 UNIQUE와 단일 listing_id, order_items.fk_277은 한 그룹의 전체 구성행 연결과 외부 ID 없는 그룹의 후속 자동 적용을 보장하지 않는다. T277-79가 이 저장 계약을 수렴한다. 이번 응답은 그룹 연결 지원·기존 writer의 의미 변경·새 쓰기 endpoint/동작을 승인하지 않는다. 읽기/전체 수의 계약 검증과 실제 그룹 연결/자동 적용 검증을 구분한다. 두 고정 입력과 공통 unit 수정의 main 병합판을 인수·재대조했다. 최종 검증의 source/head와 실행 결과는 PR83 증거로 고정한다. 읽기 계약 검수는 그룹 writer의 저장 미충족 해소로 간주하지 않는다.

### 상품 전체 다음 발주

`getProduct`의 `nextDispatch: NextDispatch`는 `{state,at,asOf}`다. `scheduled`는 at이 UTC Z 시각, `none`은 확인된 예정 없음·at=null, `unknown`은 전체 판정 불가·at=null이다. asOf는 평가 기준 시각이다. 구 응답의 필드 생략은 이 세 상태와 별개다.

기존 `Listing.nextDispatchAt`의 “유효 옵션 일정→발생분 MIN”과 DB §3.2를 재사용한다. 보관되지 않은 상품 전체 옵션을 대상으로 옵션 `schedule_override_id`가 있으면 override, NULL이면 상품 `default_schedule_id`를 쓴다. 현재 유효하고 enabled인 일정판의 `schedule_occurrences.scheduled_at>=asOf` 중 MIN이다. 판매처별 판매가 아직 없는 옵션도 포함한다. 유효 옵션0개, 확인된 일정 없음/disabled/예정 발생분 없음은 none이며, 필요한 전체 집합의 확인에 실패하면 unknown이다. 활성 일정의 발생분 전개 미완료는 none으로 바꾸지 않는다. 일부 옵션/판매/차수 페이지의 MIN을 전체 다음 발주로 반환하지 않는다. 공급처/주문 존재를 새 일정 조건으로 추가하거나 로컬 HH:MM에서 일정을 생성하지 않는다. 실제 쿼리·성능/동시성 검증은 공급자 인수 범위다.

### 홈 세 수량과 공통 홈 배지

`Dashboard.counts`는 기존 홈 정책의 전체 집계 표현이다. `urgentItems`와 `openBatches`는 최대100개의 표시용 부분 배열이므로 길이/행 합으로 전체 수를 만들지 않는다. 홈과 셸의 홈 배지는 같은 `counts.urgent`를 소비한다. `from/to`는 revenue 표시만 바꾸고 아래 전체/오늘 범위는 바꾸지 않는다.

| 필드 | 단위·포함 범위 |
| --- | --- |
| `urgent` | seller 전체 미해소·현재 판매자 행동 필요 긴급/immediate 예외의 고유 ID 수. 영향 주문 수나 affectedCount가 아니다 |
| `todayDispatch.total` | 오늘 KST 차수 날짜의 포함 상품주문 수. `toSend+sent`와 같다 |
| `todayDispatch.toSend` | 오늘 차수 중 현재 유효한 전달 성공 사실이 없는 열린 차수의 포함 상품주문 수 |
| `todayDispatch.sent` | 오늘 차수 중 현재 유효한 전달 성공 사실이 있는 차수의 포함 상품주문 수. 보낸 뒤0으로 떨어지지 않으며 “보낼 n · 보냄 m”으로 표시한다 |
| `otherTodos` | seller의 현재 행동 필요 예외에서 urgent 집합을 ID로 뺀 전체 수. 종류별로 중복 가산하지 않고 단순 클레임 진행 상황·해소/종결 건은 제외한다 |

오늘 범위는 `Dashboard.asOf`의 KST 날짜인 `todayDispatch.date`다. 상품주문은 차수 안에서 order_item_id로 한 번 세며 SKU 전개 행 수·주문 수량을 더하지 않는다. 취소 차수, 다음 차수로 미룬 주문, 차수 제외 주문(보류·매칭 필요·재조회 실패·양식 필수 누락)은 오늘 수량에서 뺀다. 제외 주문은 실제 미해소 할 일일 때만 할 일 집합에 센다. 상태 이름으로 전달 성공을 추정하지 않고 기존 `Batch.deliveredAt`의 현재 유효한 전달 성공 근거를 재사용한다. 전송중/전달실패/판매자발송대기/방확인대기는 그 자체로 보냄이 아니다. 재전송 대기 중에도 유효한 이전 성공이 남으면 sent를 유지한다. 새 상태/전이를 만들지 않는다.

`urgent`와 `otherTodos`의 `CountObservation`은 `{value,state,asOf,stale}`다. 오늘 수량도 같은 확인 의미와 날짜별 total/toSend/sent를 갖는다. 확인된0은 `known`·숫자0·실제 asOf다. 필요한 수집 범위나 전체 집계가 확인되지 않았으면 `uncollected`·값/asOf=null·stale=true로 “확인 중”을 표시한다. 확인된 과거 snapshot을 보일 때는 known·stale=true·실제 asOf로 “{시각} 기준”을 보인다. 전날 snapshot을 오늘 확인된0에 쓰지 않는다. 응답 평가시각 `Dashboard.asOf`를 수집 성공시각으로 복사하지 않는다. 기존 연결 상태·lastSuccessAt·수집 범위를 재사용하며 새 수집 주기/신선도 임계값을 정하지 않는다. 판매처 연결/마지막 수집 상태도 기존 `connections`로 계속 제공한다.

기존 `exceptionGroups.count/urgentCount`, `preparation`, `claimInProgressCount`, `openBatches`의 형태와 의미는 보존한다. 새 otherTodos를 구 count 합으로 추정하지 않고 같은 집합 snapshot에서 중복 제거한다. 실제 공급자는 전체 집계·표시 부분 목록을 같은 읽기 경계에서 산출해야 하며 이 계약 시험이 그 DB 보장을 실행한 것은 아니다.

### 검색의 권한·가림·페이지네이션

R108에 따라 1단계 검색은 상품명·주문번호·현재 열람 가능한 수취인 이름이다. 구매자 이름은 제외하며 수취인으로 대체하지 않는다. 상품명은 기존 `listProducts.q`를 재사용한다. `listOrders.q`만 가산해 `externalOrderId`, `externalOrderProductId`, 현재 `RecipientView.name` 중 하나에 일치하면 반환한다. 결과는 기존 OrderPage/OrderItem이고 상품명 검색과 주문 검색은 각자의 cursor/빈 결과/오류를 유지한다. 합친 전역 페이지나 숨은 전체 수를 만들지 않는다.

두 q는 최대200자이며 앞뒤 공백 제거→NFC→Unicode 기본 소문자 변환 후 리터럴 부분 문자열을 비교한다. SQL LIKE의 `%`/`_`, 정규식, 초성/오타/형태소 확장은 없다. q 생략은 기존 목록, 정규화 후 빈 값은400 BAD_REQUEST다. 다른 필터는 AND이며 정렬과 기본 limit50/최대100을 바꾸지 않는다.

인증된 현재 seller 범위와 현재 역할/보관/가림을 **매 요청 검색 전에** 적용한다. 숨긴 이름의 원문·암호문·과거 snapshot·복호화 가능한 별도 검색 인덱스·공급사 포털/구매자 링크 범위에 검색하지 않는다. `RecipientView.masked=true` 또는 name=null이면 이름 검색에는 불일치다. 마스킹 표시 문자열 자체도 원 이름 검색의 대용으로 쓰지 않는다. 같은 주문이 현재 볼 수 있는 주문번호로 일치하는 것은 가능하다. 다른 seller/가린 이름만 일치한 행은 결과 존재·hasMore·nextCursor·오류·별도 건수에 영향을 주지 않아야 한다. 신규 페이지에서 권한/가림을 다시 적용하고 숨긴 값의 일치 여부를 cursor로 복원하지 않는다.

cursor는 정규화 q·seller/권한·필터·정렬·snapshot에 묶인 불투명 값이다. PII 원문/가역 사본을 cursor에 담거나 응답에 q/일치 원문/강조 조각을 추가하지 않는다. API fetch URL의 q/cursor를 브라우저 탐색 이력·Referer·일반 요청 로그/추적/분석/오류 본문에 남기지 않는 것이 소비자/공급자의 인수 조건이다. 같은 기존429·no-store·대표 세션 경계를 쓴다. 새 검색 전용 권한/직원 역할·보관 기간·색인을 승인하지 않는다.

### 생성물·인수와 검증 범위

OpenAPI가 유일한 생성 원본이다. `pnpm api:web-types`는 기존 파일에 여덟 읽기 operation(`listProducts`, `getProduct`, `getDashboard`, `listOrders`, `listBatches`, `listExceptions`, `listListings`, `listListingConnectionRows`)의 요청/응답 및 모든 참조 스키마를 재귀 생성한다. 쿼리 enum·q·productId를 수기 타입으로 복제하지 않는다. `pnpm api:web-types:check`는 같은 생성 결과와의 바이트 일치를 검사한다. 현재 웹 projection·단위 fixture는 기존 동작을 유지하고 T277-73이 새 필드를 소비한다. 공급자 라우트/DB·화면 코드는 이번 범위 밖이다.

계약 fixture는 부분 금액/미상/0·자정 경계·동명 최종ID·옵션 override/상속/예정 없음/미상·표시 배열100개 초과 전체 수·보낼/보냄·미수집/확인0·가린 이름/다른 seller 검색을 다룬다. SCR-05의 두 식별 영역·원문/상태·권한/활성·같은 페이지 전 전체 수와 기존 목록/쓰기 지문 회귀는 [표시줄 보강 검증](../verification/T277-74-connection-rows.md)에 기록한다. 구조/참조/계약 사례 검증이며 실제 DB 검색·복호화·전체집계·성능·화면 검증이라고 주장하지 않는다. 원격 동일 head7잡과 기존14개 OpenAPI 경고 대조는 별도 검증 기록/PR에서 고정한다. 검수/병합·원장 종료는 조정자가 맡는다.

## 17. DEC-039 홈 단일 거르기와 처리 줄 조회 (T277-85)

### 입력·호환성과 소비 경계

기획 [#91 병합판](https://github.com/tom783/sellerOrder/pull/91) DEC-039와 R138 [#94 병합판](https://github.com/tom783/sellerOrder/blob/6639f08657305acafb72adf3860a77277d453f56/docs/SERVICE_SPEC.md)을 소비한다. #94 지정 head `b51cefd44b071591e3b94e07c25cb7062658a577`과 병합판의 SERVICE_SPEC·planning/index.json은 같다. 기존 [조회 계약 #83](https://github.com/tom783/sellerOrder/pull/83)의 기본 요청/응답·SellerSession·공통 오류·페이지 기본50/최대100·검색·급한 순·안정 동률·cursor 보존 창을 유지한다.

**기존 `getDashboard`와 `Dashboard.counts`는 예외 ID 기반 공개 의미 그대로다.** 처리 줄로 중복 제거한 DEC-039 수량을 구 필드에 덮어쓰거나 두 종류 수량을 혼합하지 않는다. 새 소비자는 아래 `getHomeSummary`의 수량·목록·상품 membership을 함께 사용한다. 구 공급자가 새 필드/operation을 제공하지 않으면 미지원으로 처리하며 `urgentItems`·`openBatches`·현재 상품 페이지로 기능을 추정해 열지 않는다. 새 작업 흐름은 새 공급자 지원 확인 이후에만 개방한다. 화면 소비는 T277-86이며 이 PR은 라우트·쿼리·화면·DB 구현을 포함하지 않는다.

| 읽기 | 요청과 응답 | 범위·단위 |
| --- | --- | --- |
| `GET /products` / `listProducts` | optional `homeFilter=urgent\|today_dispatch\|remaining_todos`, `homeSnapshot`; 기존 q/sort/cursor 등 유지. 새 요청은 `ProductPage.homeSelection` 필수 | q·기존 상품 필터와 조건의 AND 집합에서 고유 상품 수와 전체 상품 페이지. 같은 상품은 한 조건 안에서 한 번 |
| `GET /home/summary` / `getHomeSummary` | optional `homeSnapshot`; `HomeSummary` | 권한 내 seller 전체 처리 줄 수·남은 종류별 수·무관 수·오늘 상품주문 수·기존 연결 필요 요약 |
| `GET /home/tasks` / `listHomeTasks` | required `filter=urgent\|remaining_todos`, optional `scope=all\|unrelated`(기본all), `category`, `homeSnapshot`, cursor/limit; `HomeTaskPage` | 처리 줄을 정규화한 뒤 filter/scope/category를 AND 적용한 전체 목록/수. 한 처리 줄은 페이지 사이에서 쪼개지지 않음 |
| `GET /home/dispatches` / `listHomeDispatches` | optional `homeSnapshot`, cursor/limit; `HomeDispatchPage` | 오늘 KST의 차수 요약 카드를 보낼/보냄 모두 순회. total은 차수 수, todayDispatch는 별도의 상품주문 수 |

권한 내 전체 모집단에서 먼저 대상을 고르고, 전체 수를 센 뒤 페이지를 자른다. 최대100개 표시 배열·현재 페이지·집계 숫자는 조회 모집단이 아니다. 응답 `hasMore`는 `nextCursor!=null`과 같고 후속 페이지에도 전체 수와 snapshot을 유지한다. 홈 작업·차수와 `homeSelection.asOf`는 최초 home snapshot 시각이며, `listProducts`의 표시 매출·응답 `asOf`는 R146의 현재 읽기 경계를 따른다.

### 처리 줄 동치와 상품 연관

한 건은 **처리 화면에서 처리 한 번으로 끝나는 한 줄**이다. `HomeTask.id`는 그 줄을 같은 snapshot 안에서 식별하는 불투명 읽기 ID다. 영속 ID·예외 UUID·쓰기 capability로 바꾸지 않는다. 서버는 현재 seller와 인가/활성/가림을 적용한 전체 근거를 먼저 모아 `processingAction + target`의 동일한 처리 줄로 정규화한다. `processingAction`은 기존 처리 화면의 처리 action 분류이며 버튼 목록 `actions`를 정렬/해시한 값이나 상태마다 달라지는 임의 키가 아니다. 해당 분류가 같은 처리 화면에서 한 줄인지 공급자 인수 시 대조한다.

| 처리 줄 | 정본 키와 기존 DB 근거 | 세지 않는 중복 |
| --- | --- | --- |
| 상품 연결로 풀리는 줄 | DB §3.2/Q03과 기존 `ListingConnectionIdentity`: 같은 seller/source, 외부 ID 있음은 외부ID+옵션 원문, 외부 ID 없음은 상품명+옵션 원문. 두 영역 분리·trim/NFC/대소문자/유사도 비교 없음 | 같은 줄의 여러 listing, 영향 주문5개, 개별 매칭 예외. 저장행 UUID/승인 parent UUID로 분할하지 않음 |
| 주문별 송장·클레임·양식 입력 | 현재 처리 화면의 action과 해당 주문/클레임 등 정본 처리 대상. `exception_targets→order_items`, typed 원인 및 기존 업무 root 참조 | 같은 처리 줄을 설명하는 반복 근거·양식 누락 칸 여러 개. 주문이 다르거나 별도 처리 action이면 별도 줄 |
| 판매처 연결·실행기 등 | 해당 처리 action과 현재 seller의 connection/device 등 정본 처리 대상 | 영향 상품/주문 수. collection_delayed는 기존 connection/readKind scope도 보존하며 다른 읽기 종류를 임의 병합하지 않음 |

`HomeTaskTarget`은 위 정본 대상을 읽기로 표현한다. 연결 필요만 반환하는 기존 `listListingConnectionRows`를 그대로 홈 할 일 모집단으로 사용하지 않는다. 홈 정규화는 같은 원문 키를 사용하되 **재확인필요와 매칭 필요의 실제 처리 근거도 포함**한다. 재확인필요만 있는 그룹은 기존 연결 필요 수에서 계속 제외되지만 상품 아래의 발주·상품 할 일에서 사라지지 않는다. 기존 연결 필요 줄의 전체 수와 읽기 token·상태 의미는 변경하지 않는다.

R145/R146의 연결 범위 보강에서 `HomeTaskTarget`의 기존 네 필드와 required 목록은 그대로다. `kind=connection`의 `id`는 언제나 **기존 정본 연결 ID**다. 범위가 필요한 원인에만 선택 필드 `scope`를 넣으며 일반 연결·다른 대상에는 null 대신 필드 자체를 생략한다. `scope`는 판별자 `kind`에 맞는 종류 필드 하나만 갖는 `oneOf`다. `read`는 `{kind: read, readKind: order.collect|claim.read|product.list}`로 기존 `CollectionDelayScope.readKind`를 OpenAPI `$ref`로 재사용한다. `job`은 `{kind: job, jobKind: <승인 Job.kind>}`로 `Job.kind`의 OpenAPI `$ref`를 재사용하며 DB §3.5/§13의 `jobs.kind`·`job_input_snapshots.kind` 8종과 같다. 발주서 업로드 사람 확인 초과(TRN-PO-16)는 기존 정본 `batch`를 유지하고 상품에 연관되며 판매처 작업(TRN-JOB-14)의 연결×작업 범위로 바꾸지 않는다.

**같은 seller·snapshot 안에서 연결 ID + 정규화한 원인 + 범위가 같은 처리 줄의 중복 제외 기준이다.** 범위는 판별 종류와 해당 값으로 비교하므로 JSON 속성 순서·근거 예외 UUID·영향 주문 수로 분할하지 않는다. `processingAction`은 기존의 안정된 처리 동작 분류이고 범위나 ID를 문자열에 합성하지 않는다. 같은 연결의 `collection_delayed`에서 `read/order.collect`와 `read/claim.read`는 동작 분류가 같아도 두 줄이다. 같은 범위의 여러 지연 근거만 한 줄로 합친다. R144에서 같은 동작으로 묶은 연결 만료 임박·재인증 필요는 같은 정규화 원인으로 한 줄을 유지하고 로그인 필요·접근 제한은 각 기존 동작대로 분리한다. 원인 정규화 registry는 공급자 인수 대상이며 응답에 별도 원인 필드를 추가하거나 표시 문자열 `reason`을 키로 삼지 않는다.

**R146의 파일 범위 후속 경계:** 파일 양식 변경은 현재 연결당 한 처리 줄로 세며 `scope`를 생략한다. `file` 분기·`fileKind` 필드·schema는 제공하지 않는다. `file_assets.purpose`는 자산 용도, `Import.kind`는 접수 분류여서 판매처 파일 종류와 합성하지 않는다. 정본 enum·저장 원천·parser 매핑과 정책 의미는 T277-91이 확정한 뒤 별도 계약으로 추가한다. 이번 T277-90은 read/job 두 분기와 기존 무범위 응답을 완성하며 R143의 파일 답을 기다리지 않는다. 작업 종류도 기존 Job.kind와 connection 근거가 있는 경우만 사용하고 미확인 예외의 종류를 추정하거나 backfill·삭제하지 않는다. DB 계약·DDL·마이그레이션·인덱스는 DB 소유 작업이다.

상품 연관은 해당 처리 줄 **전체 근거**의 현재 열람 가능한 연결·대상 주문→판매 옵션→상품을 `(productId, salesOptionId)`로 중복 제거해 모은 `products`다. 같은 상품의 서로 다른 옵션은 각각 보존하며 옵션 미특정 연관은 null 옵션으로 한 번 남긴다. 이 옵션별 반복은 처리 줄·종류 집계의 배타성과 다르고 배열 길이를 건수로 더하지 않는다. 첫 예외의 productId 하나나 현재 페이지로 축약하지 않는다. 같은 상품에 긴급 줄과 별도의 비긴급 줄이 있으면 urgent와 remaining_todos 양쪽에 나온다. 한 처리 줄에 긴급 근거와 비긴급 근거가 같이 있으면 그 **처리 줄 전체**를 긴급에만 귀속한다. 긴급 판단 시각/immediate·미룸·해소·행동 필요 여부는 기존 BR-014/BEH-EXC 규칙을 재사용하며 신규 임계값을 만들지 않는다. 판매자가 행동할 일이 없는 클레임 진행 상황과 해소/종결은 할 일에서 제외한다.

각 처리 줄의 category는 정확히 하나다. HomeTask 스키마도 명확한 정본 대상의 의미를 제한한다: listing_connection/intake는 발주·상품, connection/device는 연결·실행기, claim은 클레임이다. order_item·batch·job·ai_task·fulfillment처럼 복수 업무에서 쓰는 대상은 임의로 한 종류에 고정하지 않고 기존 처리 action registry를 따른다. 연결 필요·재확인필요·매칭 필요는 `발주·상품`이다. R144의 발주서 업로드 사람 확인 초과는 `batch` 대상·`product` 연관을 유지하면서 `연결·실행기`에 속한다. `remainingByCategory`의 네 필드(preparation/tracking/connection/claim)는 같은 snapshot의 `remainingTodos`를 배타적으로 분할한다. known일 때 네 value 합은 remainingTodos.value이며 긴급 처리 줄은 이 네 값에서 모두 빠진다. 0인 종류도 API에는 제공하며 화면의 나눔 문구에서만 숨긴다. 기존 exceptionGroups의 count/urgentCount를 합산해 이 값을 만들지 않는다.

R149의 무관 작업 제약은 `relation=unrelated`일 때만 `category=연결·실행기`, `target.kind=connection|device`, `products=[]`를 요구한다. category 전체를 connection/device로 역제약하지 않는 근거는 [R144 기획 #97](https://github.com/tom783/sellerOrder/pull/97)의 발주서 업로드 사람 확인 대기 초과(TRN-PO-16)가 `batch` 대상이면서 상품에 걸리는 연결·실행기 일이라는 점이다.

**저장/공급자 공백:** 현재 exceptions UNIQUE는 kind/cause별이며 그것만으로 처리 줄 중복 제거가 보장되지 않는다. 상품 연결 키·typed 대상·현재 상품 JOIN은 기존 저장 사실에서 읽기로 파생할 수 있으나, 모든 원인 종류에서 처리 화면 action/대상 registry가 일치하는지, 여러 예외/누락 칸과 복수 상품의 집합을 같은 snapshot에서 모으는지는 아직 실제 공급자 검증이 없다. 새 영속 처리 줄 테이블이나 mapping_approvals 구현 완료를 가정하지 않는다. action/대상·상품 연관을 확정할 수 없는 근거가 있으면 전체 범위를 complete로 주장하거나 임의 exception.id/첫 상품/0으로 대체하지 않는다. 공급자 인수는 원인별 처리 화면 대응표·다중 target·current 상태·실제 DB snapshot/권한 회귀를 증명해야 한다. 필요한 저장 변경은 별도 DB 소유 작업이며 이 계약 PR이 승인하지 않는다.

### 검색과 오른쪽 범위·무관 작업

상품명 q와 숫자 조건은 가운데 상품 목록에 함께 적용한다. 예를 들어 q=사과+urgent의 `homeSelection.total`은 사과인 긴급 상품 전체 수다. 정렬은 기존 요청 sort를 그대로 사용하며 DEC-039 소비자는 `work_priority`를 명시한다. 부분 확인 판매 금액·전액 미상·확인0·NFC 이름/최종ID·고정30일 순서는 §16 그대로다. homeFilter 해제는 해당 query를 생략하고 cursor 없이 새 조회다. 새 조건과 old cursor를 조합하면400 INVALID_CURSOR다.

**오른쪽 작업 요약/관련 목록·상단 수량·종류 나눔·무관 작업 수/목록은 검색·선택 상품·표시 기간·상품 판매처 필터와 독립인 현재 권한 내 seller 전체다.** 위 작업용 세 읽기는 q/productId/from/to/salesChannel query를 제공하지 않는다. 상품 선택 시 오른쪽 아래를 상품 상세로 바꾸는 기존 규칙과 `getProduct`·상품별 기존 목록을 재사용하고, 전체 작업 요약에 선택 상품 필터를 끼워 넣지 않는다. 아래 R139 기본 판매 현황은 BR-018의 표시 기간을 따르는 별도 읽기다.

`relation=unrelated`는 판매처 연결 끊김·실행기 꺼짐처럼 상품 없이 처리하는 일이다. `productId=null`을 일괄 분류하는 규칙이 아니다. 미연결 판매는 `unlinked_sale`, 상품에 연관된 작업은 `product`다. 미연결 판매의 처리 줄은 전체 처리 줄 집계에는 한 번 포함되며 별도의 항상 보이는 기존 “연결 필요 n개” 줄이 맡는다. 무관 작업 줄에 중복 귀속하지 않는다. “연결 필요 n개”는 숫자 조건/q와 무관한 기존 전체 수다.

`homeSelection.unrelatedTodos`는 urgent/remaining 조건의 summary.unrelatedUrgent/unrelatedRemaining과 같고 상품 검색으로 줄지 않는다. 확인된0일 때만 줄을 숨긴다. today_dispatch에서는 null이며 무관 작업 줄을 표시하지 않는다. 해당 목록은 같은 homeSnapshot과 filter에 `scope=unrelated`를 붙인 `listHomeTasks`로 끝까지 읽는다.

### 오늘 발주와 일관 snapshot

today_dispatch는 첫 home snapshot.asOf의 KST 날짜에 속한 차수의 **포함 상품주문이 하나라도 연관된 상품**이다. 보낼·보냄 모두 포함한다. 기존 TodayDispatchCounts 정의대로 차수 안의 고유 order_item_id를 세고 SKU 전개 행 수·quantity·차수 수를 더하지 않는다. 취소 차수·다음 차수 이월·제외 주문은 membership/수량에서 뺀다. 전달 성공은 상태명으로 추정하지 않고 기존 현재 유효한 delivery 성공 사실/Batch.deliveredAt를 재사용한다. 재전송 대기여도 유효한 과거 성공은 sent에 남는다. todayDispatch.total=toSend+sent다.

`HomeDispatchRow.batch`는 기존 Batch의 공급처/시각·상품별 내역·제외 사유·기한·상태·공유/전송/확인 근거를 그대로 재사용한다. 새 `includedOrderCount`만 전체 포함 상품주문을 SKU 중복 없이 센 수다. 기존 Batch.includedCount/lines의 의미를 바꾸지 않고 페이지 배열에서 오늘 수량을 역산하지 않는다. 차수 상세/전송은 기존 getBatch/쓰기 경계로 현재 인가·판을 다시 검사한다. 순서는 scheduledAt→batch.id이며 같은 snapshot 안에서 고정한다.

첫 `getHomeSummary` 또는 homeFilter 상품 조회에서 seller 전체 처리 줄·차수·상품 집합·정렬 순서(구성원과 순서)만 같은 읽기 경계에 고정하고 불투명 `homeSnapshot`을 반환한다. 이후 세 읽기와 상품 조건 조회는 이 token을 공유할 수 있다. summary의 connectionSummary.snapshot은 별도 이름 공간의 SCR-05 token이다. R153에 따라 양쪽은 최초 DB asOf 시각만 공유하며 만료·수명·판별 근거·정리는 독립이다(§16). 후속 cursor는 operation·seller/현재 권한/활성/가림·homeSnapshot·정규화 q·기존 상품 필터/sort·homeFilter 또는 task filter/scope/category에 묶인다. 함께 보낸 token은 cursor의 token과 같아야 한다. limit 변경은 모집단/순서를 바꾸지 않으며 기본50/최대100을 따른다.

R146에 따라 같은 `homeSnapshot`으로 cursor 없이 임의 `from/to`를 지정해 `listProducts`를 읽을 수 있다. **homeSnapshot은 표시 매출을 고정하지 않으며 매출과 응답 `ProductPage.asOf`는 그 요청 시점의 현재 읽기다. 최초 home MVCC/asOf로 소급하지 않는다.** 상품별 표시 `Revenue.asOf`도 현재 집계 경계이며 `homeSelection.asOf`는 집합·정렬을 고정한 최초 시각이다. 고정30일 `work_priority` 정렬의 키·순서는 현재 표시 매출이 바뀌어도 유지한다. 기존 cursor와 다른 기간을 조합하면 여전히400 INVALID_CURSOR이고, 같은 homeSnapshot의 새 기간 읽기는 cursor 없이 첫 페이지에서 시작한다. 홈 작업·차수의 집합·날짜·순서는 KST 자정·판매 금액/할 일 변경으로 바뀌지 않는다.

R146/R147에 따라 `homeSnapshot`과 그 cursor는 **최초 DB asOf + 900초에 만료되며 요청·후속 페이지로 연장되지 않는다.** 현재 인가·가림·활성은 매 요청 재검사하고 범위 밖은400 INVALID_CURSOR다. 만료 판별용 비민감 기록(tombstone)은 `expires_at + 24시간`까지 보존하며, 이 기록으로 확인되는 만료는410 CURSOR_EXPIRED다. 그 뒤 발급 여부를 구별할 수 없는 token/cursor는400 INVALID_CURSOR다. 두 응답 모두 기존 token과 cursor를 버리고 같은 필터로 첫 페이지부터 새 snapshot을 읽는다. 최초 인증/인가 실패401/403은 유지한다. SCR-05는 §16의 R153 독립 규칙을 따르며 일반 cursor의 보존 시간은 바꾸지 않는다. token은 서명된 원문/가역 PII 사본이 아니며 q/token을 브라우저 이력·Referer·일반 요청 로그/추적/오류에 복제하지 않는 §16 인수 조건을 유지한다.

### 확인된0·부분·오래됨과 생성/검증

기존 CountObservation/TodayDispatchCounts의 known/uncollected·null·실제 asOf/stale를 재사용한다. `HomeCoverage`는 complete/partial/uncollected로 필요한 모집단의 확인 상태를 별도로 표시한다. partial/uncollected에서는 정확한 전체 수를 null로 제공한다. 관측한 부분 합이나 빈 페이지는 확인된0이 아니다. 같은 taskCoverage의 urgent/remaining/종류별/무관 집계는 동일 확인 상태를 사용한다. 오늘은 독립 dispatchCoverage를 사용한다. 완전했던 과거 집합은 complete와 known/stale=true·그 집합의 실제 asOf로만 표시하며 응답 평가시각을 수집 성공시각으로 복사하지 않는다. 전날 snapshot을 오늘 확인0으로 바꾸지 않는다. 새 수집 주기·신선도 임계값을 정하지 않는다.

숫자 작업용 세 읽기 path와 아래 R139 판매 읽기 path를 기존 생성기에 추가해 같은 OpenAPI의 참조 스키마/요청/응답을 재귀 생성한다. 기존 operation 타입과 새 타입을 fixture에서 함께 소비한다. 구 기본 상품/홈 타입은 그대로 유효하며, 새 homeFilter 요청에서만 homeSelection 필수 의미를 인수한다. 숫자 계약 검증은125상품·긴급127/남은128 처리 줄·125차수의 전체 순회, 연결 줄5개 예외·같은 상품 두 필터·배타 종류 합계·KST 경계·보낼63/보냄62·검색과 독립 무관 값·cursor 범위/권한·부분/null/확인0/오래됨을 다룬다. 이는 합성 fixture/mock의 계약 증거이며 실제 HTTP·DB JOIN/성능/원인 registry·화면 동작 실증이 아니다. 초기 [검증 이력](../verification/T277-85-home-filter-contract.md)과 현재 [R139 포함 V2 기록](../verification/T277-85-home-product-sales.md)을 구분하고 같은 head 원격 CI를 계약 PR에 남긴다.

### 기본 홈의 상품별 판매 현황 — R139

R139 원장 완료 기준에 따라 **숫자 무필터·상품 무선택인 기본 홈**의 BR-018 상품별 판매 금액과 “판매 금액 − 공급가(수수료·배송비 빼기 전)”를 `GET /home/product-sales` / `listHomeProductSales`로 읽는다. 오른쪽의 판매처 상태는 기존 `getDashboard.connections`를 사용한다. 상품/옵션/판매처 열의 표 모양·행동·판매 수량·분석 지표를 새 필수 화면으로 정하지 않는다. 상품 선택 시 기존 상품 상세로 대체하고 숫자 조건에서는 위 작업별 읽기를 사용한다. 이 operation은 새 공급자 기능이며 구 Dashboard.revenue/일부 listProducts 페이지에서 상품별 값이나 합계를 추정해 대체하지 않는다.

`from/to`·cursor/limit과 기존 `sort` enum을 재사용하며 `salesSnapshot`만 별도 읽기 token으로 추가한다. q/productId/homeFilter/salesChannel/groupBy를 받지 않는다. 가운데 검색·선택 상품·숫자 조건·가운데 페이지는 오른쪽 기본 판매 현황 모집단을 줄이지 않는다. **상품 집합은 기존 listProducts/Q01의 현재 seller 인가·활성 조건을 통과한 전체 상품**이다. 판매가 없는 상품도 한 번 반환하며 미연결 판매를 임의 상품에 귀속하거나 가상 합계 상품을 만들지 않는다. 행의 `revenue`는 동일 상품·표시 기간의 기존 `getProduct.revenue` 의미 그대로다. 현재 옵션 수/판매처 표시 배열로 과거 거래를 잘라내지 않고 기존 Revenue의 상품 귀속·원 결제 이력 범위를 재사용한다.

`HomeProductSalesPage.items`는 상품당 한 행(`productId,productName,coverage,revenue,lastCheckedAt`)이고 `productCount`는 페이지 절단 전 해당 상품 집합의 고유 상품 수다. `totals: Revenue|null`은 **같은 전체 상품 집합·권한·기간·snapshot**에서 산출한 합계다. 모든 페이지에서 productCount/period/totals가 같고 `hasMore=nextCursor!=null`이다. 현재 items 합이나 앞100개·Dashboard.revenue를 가져다 합계로 쓰지 않는다. Dashboard의 seller 전체 거래에는 미연결 판매/현재 목록 밖 상품이 있을 수 있으므로 새 totals와 범위가 다를 수 있다. 새로운 전체 매출 정책으로 맞추거나 차이를0으로 숨기지 않는다.

행/합계는 기존 `Revenue`, `Period`, `Money`, `SignedMoney`를 그대로 참조한다. 판매 금액은 결제가 확인된 상품주문 줄의 가격−할인이고 토스 price는 이미 줄 총액이므로 수량을 다시 곱하지 않는다. `totalDiscountPrice`는 빼고 토스페이 포인트는 결제 수단이라 빼지 않는다. 현재 확인된 취소·반품은 원 결제일이 속한 기간에서 제외하고 기존 cancelCount/returnCount를 따로 제공한다. 기존에 확인된 교환 재발송은 제외하며 원 주문 연결/근거가 미확인인 외부 상태를 추정해 새 판매에서 빼지 않는다. 기존 BR-018의 확정 사실 범위를 넘지 않는다.

`salesAmount`는 금액이 확인된 판매의 부분 합이고 `unknownAmountCount`를 보존한다. `supplyCostAmount`와 `salesLessSupplyCost`는 **판매 금액과 유효 수치 공급가가 모두 확인된 동일 판매 부분집합**에서 계산한다. 공급가×수량과 차액의 부호·KRW 안전 정수 범위를 유지한다. 예를 들어 전체 확인 매출15,000원 중 공급가가 있는 판매는10,000원이고 그 비용이6,000원이면 차액은4,000원이다. 전체15,000−일부6,000=9,000원으로 바꾸지 않는다. 누락 공급가 판매 수를 함께 표시하며 차액을 이익/마진으로 부르지 않는다. totals의 차액도 각 상품의 같은 부분집합을 합친 값이고 전체 salesAmount−부분 공급가를 계산한 값이 아니다.

공급가는 기존 §11·DB §14의 **결제 시점 resolver**를 사용한다. 첫 실제 수치는 과거 전체에 한 번 소급, 후속 수치/비움은 서버 기록 시각부터 다음 경계 전까지다. 비움·미입력 구간은 공급가 모름으로 차액에서 제외하고 missingCostSaleCount에 보존하며 유효0원은 비용0·누락 아님이다. 과거 핀/숫자 이력을 최신 값으로 바꾸지 않는다. 이 조회가 새 공급가 저장 규칙이나 writer 개방을 승인하지 않는다.

from/to는 기존처럼 둘 다 지정하거나 모두 생략한다. 명시 구간은 UTC Z의 `from<to`, from 포함/to 미포함이며 잘못된 쌍/구간은400 BAD_REQUEST다. 기본은 첫 snapshot.asOf의 KST 오늘을 포함한30일(`[29일 전00:00,다음날00:00)`)이다. 토스는 orderedAt, 직접/SNS는 결제 확인 표시 시각을 사용한다. 행/합계의 Revenue.period는 페이지 period와 같다. 기존 sort 생략/urgent_first·registered·work_priority를 그대로 사용하고 새 매출/분석 순서를 만들지 않는다. work_priority를 선택하면 기존 `ProductWorkSort`와 각 행의 `workSortRevenue`를 제공하며 **정렬용 고정30일과 표시용 자유 기간을 분리**한다. 기존 부분 확인 금액·전액 미상·NFC 이름/최종ID 동률과 snapshot 동안 재정렬 금지를 유지한다.

coverage는 **판매 자료 모집단의 수집 범위**다. complete라도 관측한 주문의 금액 미상/공급가 누락이 있으면 기존 unknownAmountCount/missingCostSaleCount에 따라 해당 금액은 부분 확인이다. partial에서는 확인한 부분의 Revenue만 제공하며 건수도 관측한 부분의 수이지 미수집 주문 수의 추정이 아니다. 전혀 확인하지 못했으면 행 revenue/합계 totals를 null로 제공한다. 상품 목록 자체는 확인돼 productCount가 known이어도 판매자료가 미수집일 수 있다. 반대로 상품 집합 자체가 확인되지 않으면 productCount는 uncollected/null이며 관측한 행 수를 전체 수로 만들지 않는다. 확인된 전체0은 필요한 수집 범위가 complete이고 해당 미확인/누락이 없는 실제 빈 판매 집합의0이다. 부분 확인0을 표시할 때는 coverage·제외 건수를 붙이고 전체 확인0으로 읽지 않는다. null을0으로 더하지 않는다.

Revenue.asOf는 기존 **집계 DB snapshot 시각**이고 수집 성공시각이 아니다. 행 lastCheckedAt은 기존 Product.lastCheckedAt, 판매처 연결/최근 성공은 기존 Dashboard.connections로 보며 가짜 시각으로 채우지 않는다. 오래된 확인 자료는 실제 기준시각·stale=true를 유지하고 새로운 신선도 임계값을 만들지 않는다. 한 snapshot의 행/합계에서 현재 자료와 과거 합계를 섞지 않는다.

salesSnapshot은 작업용 homeSnapshot·SCR-05 token과 다른 이름 공간이다. 현재 인가/활성 상품 집합, 결제/클레임·공급가 판, **처음 표시한 기간의 행·합계와 asOf**를 같은 salesSnapshot 경계에 고정한다. homeSnapshot의 임의 기간 현재 매출과 섞지 않으며 후속 페이지도 최초 기간·행·합계·집계 시각을 유지한다. 이어지는 cursor는 operation/seller/현재 권한·가림/활성/salesSnapshot/기간/sort에 결합한다. token/cursor 뒤 기간 생략은 첫 확정 기간을 유지하므로 KST 자정 통과로 바뀌지 않는다. 명시 기간/정렬 변경이나 잘못된 token·범위 변경은400 INVALID_CURSOR, `salesSnapshot`과 그 cursor는 최초 DB asOf + 900초에 만료되며 조회·페이지 이동으로 연장하지 않는다. 비민감 만료 기록은 expires_at + 24시간까지 유지하고 확인되는 만료는410 CURSOR_EXPIRED, 그 뒤 발급 여부를 구별할 수 없으면400 INVALID_CURSOR다. 범위 밖400은 유지하며 두 응답 모두 token/cursor를 버리고 같은 필터로 첫 페이지부터 재조회한다. 인증/인가401/403·429/503·no-store와 로그/PII 규범을 재사용한다. 이 GET에는 본문이나 의미 검증으로422를 만드는 입력이 없다. from/to의 누락 쌍·역전·형식, 잘못된 sort/limit는400 BAD_REQUEST이고 token/cursor 범위 오류는400 INVALID_CURSOR다. 따라서 listHomeProductSales만 근거 없는422/VALIDATION_FAILED 응답을 제거하며 다른 operation의 오류 표면은 유지한다. R146/R147의 보존·만료 판별 외 새 권한/색인이나 일반 cursor 보존 변경은 없다.

생성기에 이 path를 추가해 이전 세 읽기와 함께 재생성하고 기존 기본 요청/응답·생성 타입을 보존한다. fixture는125상품의 페이지 후반 양수 매출·개별 상품/전체 합계·서로 다른 Dashboard 범위·할인/포인트·원 결제 기간의 취소/반품·확인된 재발송·공급가 부분집합/비움/0원/음수 차액·KST/기간·30일 정렬 분리·null/부분/stale·권한/커서를 대조한다. 실제 전체 상품/거래 JOIN, 기존 결제 시점 resolver, 동일 snapshot에서 행/합계의 동치와 관측 범위·권한/성능은 **공급자 인수 선행**이다. 현실 데이터·DB 구조·라우트·화면 구현은 이 계약 PR 범위 밖이며 #93 화면/워크트리는 수정하지 않는다. R139 당시의 검증은 [기존 기록](../verification/T277-85-home-product-sales.md)에 보존한다. R145/R146/R147과 R141을 반영한 현재 판의 V2·같은 head 원격 잡·독립 검수는 [T277-90 검증 기록](../verification/T277-90-home-task-target-scope.md)과 해당 PR을 따른다.
