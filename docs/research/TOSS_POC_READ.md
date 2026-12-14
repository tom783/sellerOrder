# 토스쇼핑 읽기 PoC(CONN-0) — 도구·안전 장치·가린 결과 기록

> 작성: 개발 총괄 · 2026-12-14 · 원장 T277-43 · 티켓 #277 · 검증 등급 V1 · 보강: PR #43 병합 전 확인 후속 5건(2026-12-14) · 6절 토큰 실패 조사(T277-43 후속, 2026-12-14) · 3절 실제 실행 결과·7절 호출 종류와 오류 형식(T277-43 마무리, 2026-12-14)
> 입력: [TOSS 조사](TOSS_AND_PRODUCT_SYNC.md) 6절 · [P3_PLAN](../tech/P3_PLAN.md) CONN-0 · [TECH_SPEC](../tech/TECH_SPEC.md) 4-2·11-1 · [INFRA](../contracts/INFRA.md) 3-6·4·8절 · [LOCAL](../LOCAL.md) 실데이터 사전 점검
> 오너 결정(2026-12-14): 첫 읽기 시험은 암호화 볼륨·백업 제외 준비 없이 진행한다. 대신 응답을 **디스크·DB·로그에 저장하지 않고 메모리에서만** 처리하는 단독 스크립트로 한다. worker 실데이터 모드·`EXTERNAL_SERVICES_MODE=real`은 켜지 않는다.
> 이 문서에는 칸 이름·형식·건수만 적는다. 키·토큰·원 응답·개인정보(이름·주소·전화)는 어디에도 없다.

## 0. 지금 상태

| 단계 | 상태 | 근거 |
|---|---|---|
| 도구·안전 장치 | 완료 | `tools/toss-poc/` · 단위 시험 82개(`pnpm --filter @sellerorder/toss-poc unit`) |
| 모의 응답 시험 | 완료(합성 fixture) | 2절 |
| 실제 토스 1회 실행 | 첫 실행 P-01에서 멈춤(2026-12-14, 총 호출 2회, 제휴 솔루션 키) → **직접 연동 키로 다시 실행해 통과**(2026-12-14 오너 PC·prod·`token-check` 1회 + `read` 19회) | 3절·6-7 |
| 토큰 요청 수정 | 문서 형식 1회로 줄임·진단 명령 추가(PR #54) | 6절 |

## 1. 도구와 안전 장치

| 완료 기준 | 구현 | 시험 |
|---|---|---|
| 읽기만(P-00~P-08·P-15·P-17), 쓰기 경로 0 | 전송 전 `assertReadOnly`: 정해진 토큰 주소 POST 1개 + 읽기 경로 7개 GET만 통과(`endpoints.ts`). 메서드 타입 자체가 `GET \| POST`. 발주확인·송장·클레임 처리·상품 수정 경로는 소스에 없음 | `client.test.ts` 쓰기 경로 13종 거절·모의 전체 실행의 요청이 토큰 POST 1회 + 허용 GET뿐 · `static.test.ts` 소스에 PUT·PATCH·DELETE·쓰기 경로 문자열 0, POST는 토큰 한 곳 |
| 저장 0(디스크·DB·로그) | 응답은 `runProbes` 메모리에서 요약 후 버림. 파일 쓰기는 빈 키 파일 생성(`O_EXCL`) 한 곳. DB·server·worker 모듈을 가져오지 않음 | `static.test.ts` fs 사용은 `keys.ts`만·쓰기 1곳·console은 `cli.ts`만·DB/worker import 0 |
| 출력에 값·토큰·PII 0 | 보고는 칸 경로·형식(날짜는 숫자를 9로 가린 모양)·건수·문서 enum 개수만. 값이 키인 객체는 `<키>`로 접음. 출력 직전 **가림 그물**: 키·토큰·응답에서 본 문자열이 섞였으면 ■로 바꾸고 곳 수를 표시. 오류는 고정 문구·코드만(원문·경로·stack 없음). 화면 출력은 `runCli` 한 곳(입출력을 바꿔 끼워 시험) | `probes.test.ts` 보고서에 키·토큰·합성 PII·fixture 값 0(그물 전에도 0) · TOKEN_FAILED(400·401·500, 응답이 키를 되돌려줘도) 원문 보고서에 비밀값 0 · `cli.test.ts` read·check·init 화면에 키·토큰·임시 경로·stack 0, 키 파일 오류는 고정 문구 한 줄(본문 없음), 우리 코드 밖 예외는 `[INTERNAL]` 한 줄 |
| 키 파일: 저장소 밖 600, 소유자 확인, 심볼릭 링크 거부 | `~/.sellerorder/toss-poc-keys.json`(디렉터리 700·파일 600). 경로 모든 단계 링크 거부·`O_NOFOLLOW`·링크 수 1·현재 사용자 소유·Git 작업 트리 밖·64KiB 이하. 환경변수 `TOSS_ACCESS_KEY`·`TOSS_SECRET_KEY`가 있으면 거부 | `keys.test.ts` 10개(하드링크: 원래 이름·다른 이름 모두 거부) |
| 초당 5회 이하 | 직렬 대기열, 호출 간 최소 200ms(토큰 포함). 초당 5 초과 설정은 생성 불가. 한 실행 호출 상한 600 | `client.test.ts` 어떤 1초 구간에도 5회 이하(대기열·모의 전체 실행 둘 다) |
| P-17 한도 응답 | HTTP 200 + `errorCode` 또는 `ErrorType` = `TOO_MANY_REQUEST`, **또는 본문 코드 없는 HTTP 429** → 즉시 멈춤(재시도 없음)·간격 2배(상한 5초). 토큰 발급이 한도 응답이면 다른 본문 이름으로 다시 보내지 않음 | `client.test.ts` 두 이름·HTTP 429(조회·토큰) 모두·멈춘 뒤 추가 호출 0 |
| 리디렉트 안 따라감 | 실제 전송 `redirect: "error"` — 허용 주소 밖으로 나가지 않음. 전송 오류는 원문 없이 `NETWORK` | `client.test.ts` 이 컴퓨터 안 시험 서버 둘(302 → 다른 서버)로 GET·POST 모두 오류, 리디렉트 대상 요청 0 |

### 토큰 scope — 읽기 전용 scope 없음(위험 기록)

공식 문서(2026-12-14 다시 읽음, [인증 API](https://shopping-docs.toss.im/dev/api-2/auth) OpenAPI·[토큰 발급](https://shopping-docs.toss.im/dev/api-1/token)·[통합솔루션사 토큰](https://shopping-docs.toss.im/dev/api-1/integration-solution)·[API 사용 방법](https://shopping-docs.toss.im/dev/api-intro)·[연동 키](https://shopping-docs.toss.im/support/solution-api)·[FAQ](https://shopping-docs.toss.im/dev/faq))에서 `scope`는 요청·응답 모두 "`toss-shopping-fep:write` 고정"이다. 이 문서들에 다른 scope 값은 없다. 직접 연동 키 발급 입력은 업체명·IP 주소 두 칸뿐이라 읽기 전용 키를 고를 수도 없다[문서 확인]. 그래서 scope는 그대로 둔다.

- 위험: PoC가 받는 토큰은 **쓰기(발주확인·송장·클레임 처리·상품 수정)까지 할 수 있는 토큰**이다. 토스 쪽에는 읽기만 허용하는 장치가 없고, "읽기만"을 지키는 것은 **이 도구의 클라이언트 허용 목록(`assertReadOnly` + `READ_PATHS`) 하나뿐**이다. 정적 시험(`static.test.ts`)이 소스에 쓰기 경로·PUT·PATCH·DELETE가 없음을 고정하지만, 이것도 같은 저장소 안의 장치다.
- 줄이는 방법[제안]: 토큰은 메모리에만 두고 실행이 끝나면 버린다(저장·출력 0, 가림 그물). 허용 목록·정적 시험을 고치는 변경은 개발 총괄 검수를 거친다. 실제 실행은 오너 PC 한 곳, 오너가 지켜보는 1회로 한다. 키 파일은 시험이 끝나면 지우거나(오너 결정) Secret Manager로 옮긴다.
- 남는 위험: 이 도구 밖에서 같은 키로 토큰을 받으면 쓰기가 가능하다. 키 노출 자체가 쓰기 권한 노출이다.

호출 계획(실제 1회): 토큰 1(문서 형식 하나, 거절되면 멈춤 — 6절) · 주문 31일 쪽 수 · 주문 7일 쪽 수 · 단건 3 · 택배사 1 · 클레임 6조합 쪽 수 · 상품 목록·옵션 목록 쪽 수 · 상품 상세 3. 오너 상점 규모(주문 수백 건 이하)면 약 30~60회, 초당 5회로 15초 안팎[계산].

## 2. 모의 응답 결과(합성 fixture — 실제 토스 아님)

fixture는 토스 공식 OpenAPI(2026-12-14 읽음, 4절)의 모양을 따른 합성 값이다. `pnpm toss-poc:mock`으로 다시 볼 수 있다. 판정 로직이 맞는지 보는 시험이지 실제 사실이 아니다.

| 시험 | 모의 결과 | 확인한 로직 |
|---|---|---|
| P-01 | 문서 형식(`client_id`·`scope`) 1회 수락, 응답 칸 `access_token, expires_in, scope, token_type`, 응답 scope에 `toss-shopping-fep:write` 있음 | 모의 서버가 키 인증 → grant → scope 순으로 거절(`clientId` 이름이면 `invalid_client`, 허용 밖 scope면 `invalid_scope`). 거절되면 다시 보내지 않음(별도 시험) |
| P-02 | 3쪽·5건, `productItemId` null 1/5, 실번호 null 5/5, 가격 관계 6개 성립 건수 | 커서 끝까지, 값 없이 관계 건수만 |
| P-03 | 판별 후보 1건이 7일 창에 안 나옴 → 주문일 기준 | 변경일 기준 서버로 바꾸면 "주문일 기준 아님"으로 판정(별도 시험) |
| P-04 | 단건 3건 칸 집합·값 목록과 같음 | — |
| P-06 | CANCEL+REQUESTED 빈 쪽인데 hasNext 1회 처리, 문서 밖 상태 1건 셈 | 묶음 ID 중복 제거 |
| P-08 | 옵션 ID 연결 3/4(카탈로그에 없는 옵션 1), 옵션 이름 공백 무시 3/3 | 미연결이면 "확인 필요" |
| P-15 | 호출 4회 | 상세 전체 읽기 시간 계산 |
| 전체 | 호출 21회, 간격 200ms | 초당 5회 이하 |

## 3. 실제 1회 실행 결과 — 통과(2026-12-14)

- 실행: 2026-12-14 · 오너 PC(토스에 등록한 IP) · prod · `pnpm toss-poc:read` 1회 · 읽기만(토큰 POST 1 + 허용 GET) · 초당 5회 이하 · **총 호출 19회**, 마지막 호출 간격 200ms · 한도 응답 0
- 앞서 `pnpm toss-poc:token-check`: 문서 형식 → HTTP 200 · 받은 scope 1개, `toss-shopping-fep:write` 있음 · 총 호출 1회(6-6의 2번 scope 생략 요청은 보내지 않음)
- 저장: 없음. 원 출력은 칸 이름·형식·건수만이고, 이 절은 그것을 옮긴 것이다. 원 출력의 가림 그물이 ■로 가린 4곳은 모두 날짜였다(실행일·31일 창 끝·7일 창 앞뒤 — 응답에 같은 날짜 문자열이 있어 가려짐). 도구의 창 계산(한국 시각 오늘, 오늘−30일, 오늘−6일)으로 아래처럼 날짜로 바꿨다. 이름·주소·전화·주문번호·상품명 값은 출력에 없다(2026-12-14 다시 확인: 4자리 넘는 숫자는 날짜·형식 표시뿐).

### 3-1. 첫 실패 원인과 키 종류(오너 안내)

첫 실행의 `invalid_scope`(6절)는 **오너가 제휴 솔루션 키를 넣었기 때문**이었다. 토스쇼핑 파트너스 **쇼핑 > 연동 관리 > 연동 업체 키**에는 두 종류가 있다. **제휴 솔루션 키**는 플레이오토·사방넷 같은 솔루션 업체를 골라 만들고 로그인 ID·셀러 ID가 함께 보이며, 그 솔루션 업체가 토스와 맺은 계약으로만 쓴다. 이 키로는 토큰이 `toss-shopping-fep:write`를 받지 못한다(실호출 확인: HTTP 400 `invalid_scope`). **직접 연동 키(Direct API 키)**는 업체명과 호출할 PC의 IP를 직접 넣어 만들고, sellerOrder가 쓸 키는 이것이다. 직접 연동 키로 바꾸자 토큰 발급과 읽기 19회가 모두 통과했다. 다른 판매자를 연결할 때도 연결 마법사에서 "직접 연동 키(업체명·IP 입력으로 만든 키)"를 고르라고 안내해야 한다 — `invalid_scope`가 나오면 먼저 키 종류를 의심한다.

### 3-2. 시험별 결과

| 기록할 것 | 시험 | 결과(실호출 2026-12-14) |
|---|---|---|
| 토큰 요청 본문·응답 칸 | P-01 | 통과. 본문 `client_id`·`client_secret`·`grant_type`·`scope=toss-shopping-fep:write`(form-urlencoded) 1회 → HTTP 200. 응답 칸 `access_token, expires_in, scope, token_type`(봉투 없음). `token_type` = Bearer. 응답 scope에 `toss-shopping-fep:write` 있음. **`expires_in`은 반올림해 0일**(12시간 미만) — 문서 예시 31,535,999초(약 1년)와 다르다 → 7-1 |
| 주문 목록 필드·`productItemId` null·실번호 null | P-02 | 31일 창(2026-11-14~2026-12-14) 2쪽·상품주문 87건. 칸 46개. `productItemId` null 0/87. **`ordererRealPhone`·`receiverRealPhone` null 87/87**(칸은 있고 값은 모두 null). `orderProductStatus` PREPARING_PRODUCT 8·PAID 3·DELIVERING 4·DELIVERED 14·CONFIRMED_ORDER 55·CANCELED_PAYMENT 3, `orderType` NORMAL 87, 문서 밖 값 0. `fastExchange` 값 있는 건 0. `productManagementCode`·`productItemManagementCode`·`preferredDeliveryDate` 87/87 null. **결제 시각 칸은 없다**(날짜 칸은 `orderedAt`·`canceledAt`·`confirmedAt`·`dispatchedAt`·`shippingDeadlineAt`) |
| 가격·할인 칸 뜻(KG-06) | P-02 | 아래 3-3 |
| 날짜 필터 기준 | P-03 | **주문일(`orderedAt`)**. 7일 창(2026-12-08~2026-12-14) 26건 모두 `orderedAt`이 창 안. 31일 결과 중 창 밖 0. 창 앞에 주문하고 창 안에 취소·발송·구매확정된 판별 후보 28건 중 7일 창에 나온 것 0 |
| 단건 = 목록 칸 | P-04 | 3/3 칸 집합 같음, 값 같은 칸 138/138 |
| 택배사 수 | P-05 | `deliveryCompanies[]` 문자열 89개 |
| 클레임 조합별 쪽·중복·빈 쪽 hasNext·문서 밖 상태 | P-06 | 필터 없음 1쪽·묶음 90, 5개 조합(CANCEL·EXCHANGE·RETURN+REQUESTED, RETURN·EXCHANGE+COLLECTING) 각 1쪽·0묶음. 같은 조회 안 중복 0, 빈 쪽인데 hasNext 0. `type` CANCEL 76·RETURN 14·**EXCHANGE 0**. 줄 상태 COMPLETED 69·REJECTED_REQUEST 12·REVOKED_REQUEST 4·CANCELLED_ORDER 4·REJECTED 1, 문서 밖 0 |
| 상품·옵션 수, 쪽 수 | P-07 | 상품 3(1쪽)·옵션 6(1쪽, `hasMoreItems=true` 0)·상세 v3 3건. 옵션 판매 속성 `salesOptions[]` 13개 |
| 주문 옵션 ID ↔ 상품 옵션 ID | P-08 | `productItemId` → 옵션 `itemId` **87/87(100%)**, `productId` → 상품 87/87. `optionName` = `itemName`: 그대로 0/87, **공백 무시 87/87**, v3 `salesOptions` 조합과 같음 87/87 |
| 전체 다시 읽기 시간·호출 수 | P-15 | P-07 실측 호출 5회·1초(상품 3·옵션 6). [계산] 상세까지 읽어도 목록 쪽 수 + 상품 수 회, 초당 5회로 약 1초 |
| 한도 응답 | P-17 | 실서버 한도 응답 0. 멈춤·간격 2배는 단위 시험(`client.test.ts`)으로 확인 |

### 3-3. 가격·할인 관계(KG-06, 값 없이 성립 건수만)

할인·포인트 칸 중 하나라도 0이 아닌 건 56/87.

| 관계 | 전체 87 | 할인 있는 56 | 읽기 |
|---|---|---|---|
| `price`가 `quantity`로 나누어떨어짐 | 87 | 56 | 총액 칸과 맞다(4절 문서 정의 `price` = 판매가 × 수량과 같은 방향) |
| `originPrice` ≥ `price` | 87 | 56 | 정상가 총액 ≥ 판매가 총액 |
| `totalDiscountPrice` = `tossShoppingDiscount` + `tossPayDiscount` | **87** | **56** | 문서 정의 그대로 성립 |
| `totalDiscountPrice` = 위 + `tossPayPoint` | 57 | 26 | 포인트는 `totalDiscountPrice`에 들어 있지 않다(포인트 0인 건에서만 성립) |
| `totalDiscountPrice` = `originPrice` − `price` | **0** | **0** | 정상가−판매가 차이는 토스 할인이 아니다. 할인 없는 31건에서도 0이 아니므로 모든 건에서 `originPrice` > `price`[추론] |
| `price` − `totalDiscountPrice` ≥ 0 | 87 | 56 | 토스 할인은 `price`에서 빼는 값으로 맞다 |

결론: **`price`는 줄 총액(판매가 × 수량)이고 토스 할인 전 값이다.** `totalDiscountPrice` = `tossShoppingDiscount` + `tossPayDiscount`이고, `tossPayPoint`는 별도(결제 수단)다. `originPrice` − `price`는 정상가와 판매가의 차이일 뿐 `totalDiscountPrice`와 같지 않다. MAP-3 계산식 후보는 [TOSS 조사](TOSS_AND_PRODUCT_SYNC.md) 6-1절.

### 3-4. GAP-01 읽기 항목 해소 표

| GAP-01 항목 | 시험 | 결과(2026-12-14 실호출) | 상태 |
|---|---|---|---|
| 가격/할인 단가·합계 | P-02 | 3-3. `price` 줄 총액·토스 할인 전, `totalDiscountPrice` = 토스쇼핑 할인 + 토스페이 할인, 포인트 별도 | **해소** → MAP-3 계산식 [제안](TOSS 조사 6-1), 확정은 개발 총괄 |
| 날짜 필터 기준 | P-03 | 주문일(`orderedAt`). 상태가 바뀐 옛 주문은 창에 나오지 않는다 | **해소** |
| 주문 옵션 ID ↔ 상품 옵션 연결 | P-08 | 87/87(100%), null 0. `optionName`은 공백 무시하면 `itemName`과 같음 | **해소** |
| 옵션명 바꿔도 옵션 ID 유지 | P-14(쓰기) | 이 PoC 범위 밖 | 미해소 — M2 쓰기 시험, 오너 승인 |
| 교환 원본 참조 | P-02 | `fastExchange` 칸은 있고 87/87 null, 교환 대체 주문 0·교환 클레임 0 | 미해소 — 실데이터에 교환이 없음 |
| 재조회 확인 | P-04 | 읽기 쪽: 단건 = 목록 칸·값(138/138) | 읽기 해소. 쓰기 뒤 반영은 P-09·P-10(M2) |

## 4. 공식 문서에서 새로 확인한 이름(2026-12-14, 문서 확인 — 실호출 아님)

F-4b 모의 서버와 CONN-1 어댑터가 쓸 이름이다. TOSS 조사 1절을 보완한다.

- 공통 봉투: 성공 `{resultType: "SUCCESS", success: {...}}`, 실패 HTTP 200 `{resultType: "FAIL", error: {errorCode, reason}}`.
- 토큰: `application/x-www-form-urlencoded`, `grant_type`·`client_id`·`client_secret`·`scope`. 응답 `access_token`·`scope`·`token_type`·`expires_in`(봉투 없음).
- `GET /orders/v2`: `startDate`·`endDate`(`yyyy-MM-dd`, 필수, 31일 이하)·`status`·`nextCursor`·`limit`(기본 20, 최대 50). 목록은 `success.results[]`, 다음 쪽 `success.nextCursor`(null이면 끝), `hasNext` 없음.
- 주문 가격 칸 문서 정의: `price` = 판매가 × 수량, `originPrice` = 정상가 × 수량, `totalDiscountPrice` = 토스쇼핑 자체 할인 + 토스페이 할인, `tossShoppingDiscount`·`tossPayDiscount`·`tossPayPoint`(포인트 사용액). 배송비 할인 3칸은 배송비 묶음 단위. **`price`가 할인 전인지 뒤인지는 문서 문장만으로는 정해지지 않는다** → P-02의 `totalDiscountPrice = originPrice − price` 성립 건수로 가린다(KG-06).
- 주문 날짜 칸: `orderedAt`·`canceledAt`·`confirmedAt`·`dispatchedAt`(일시), `shippingDeadlineAt`·`preferredDeliveryDate`(날짜).
- `GET /orders/products/{orderProductId}`: 목록 항목과 같은 칸, `success`가 객체 하나.
- `GET /orders/delivery-companies`: `success.deliveryCompanies[]`(문자열).
- `GET /claim-groups`: `type`·`status`(함께 또는 둘 다 생략)·`fromRequestDate`/`toRequestDate`(REQUESTED, 7일)·`fromRequestRevokedDate`/`toRequestRevokedDate`(REVOKED_REQUEST)·`orderIds`·`nextToken`·`size`(최대 100). 목록 `success.items[]`, `nextToken`(빈 문자열이면 끝)·`hasNext`.
- `GET /products/v2`: 목록 `products[]`, `nextToken`·`hasNext`. `GET /product-items/grouped-by-products`: `pageSize`(최대 50)·`nextCursor`(정수), 목록 `items[].productItems[]`(`itemId`·`itemName`·`originPrice`·`salePrice`…), `hasMoreItems`. `GET /products/{id}/v3`: `items[].productItemId`·`salesOptions[]`(`key`·`value`). 상품 목록 두 경로의 파라미터는 문서 요약으로 읽어 **원문 대조가 덜 됐다** → 실제 실행 때 오류 코드가 나오면 여기부터 고친다.

## 5. 오너가 할 일(실제 1회 실행 전)

1. 저장소 폴더에서 `pnpm toss-poc:init` — `~/.sellerorder/toss-poc-keys.json`을 빈 칸으로 만든다(디렉터리 700·파일 600, 이미 있으면 덮어쓰지 않음).
2. 그 파일을 텍스트 편집기로 열어 `TOSS_ACCESS_KEY`·`TOSS_SECRET_KEY` 칸에 토스쇼핑 파트너스 "자체 개발"에서 발급한 값을 넣고 저장한다. 값을 채팅·메일·저장소에 붙이지 않는다. 편집기가 권한을 바꿨을 수 있으니 `pnpm toss-poc:check`로 "두 칸 채움 — 실행 준비됨"을 확인한다.
3. 실행은 개발 총괄이 따로 지시한다: 토스에 등록한 IP의 이 PC에서 `pnpm toss-poc:read` 한 줄. 출력에는 칸 이름·형식·건수만 나온다.

시험이 끝나면 키 파일을 지울지, 다음 시험(CONN-1·M2 쓰기)까지 둘지는 오너가 정한다. 운영 키 보관은 INFRA 4절 Secret Manager로 옮긴다.

## 6. P-01 토큰 발급 실패 조사(2026-12-14, T277-43 후속)

### 6-1. 사실(실제 실행, 오너 PC·prod·총 호출 2회)

| 시도 | 본문 | 결과 |
|---|---|---|
| 1 | `grant_type`·`client_id`·`client_secret`·`scope=toss-shopping-fep:write` | HTTP 400 `invalid_scope` |
| 2 | 같은 값, 이름만 `clientId`·`clientSecret` | HTTP 400 `invalid_client` |

키 파일 check는 통과했고, 오너는 키가 이 PC IP로 등록돼 있다고 했다.

### 6-2. 공식 문서 대조(2026-12-14 다시 읽음)

| 후보 | 문서 | 판정 |
|---|---|---|
| 본문 이름 | [인증 API OpenAPI](https://shopping-docs.toss.im/dev/api-2/auth): `client_id`·`client_secret` 필수. [토큰 발급](https://shopping-docs.toss.im/dev/api-1/token)·[통합솔루션사](https://shopping-docs.toss.im/dev/api-1/integration-solution) 표만 `clientId`, 같은 페이지 curl은 `client_id` | `client_id`가 맞다. 시도 2의 `invalid_client`가 표 쪽 이름이 틀렸음을 보여 준다[실호출] |
| scope 이름·형식 | 세 문서 모두 `toss-shopping-fep:write` "고정", 응답 예시도 같은 값. 다른 scope 값·scope 생략 안내 없음 | 우리 요청 값은 문서와 같다. scope를 빼라는 문서는 없다 |
| grant_type | `client_credentials` 고정 | 같다 |
| 인증 헤더 | 토큰 요청에 Basic 헤더 안내 없음, 키는 본문에 넣음 | 같다 |
| 본문 인코딩 | `application/x-www-form-urlencoded`, curl `-d`(콜론 그대로) | 같다. 이전 코드는 `URLSearchParams`로 콜론을 `%3A`로 보냈다(form 규칙상 같은 값). 이번에 문서 curl과 바이트까지 같게 바꿨다 |
| prod·alpha | 운영 `oauth2.cert.toss.im`, 테스트 `oauth2-alpha.cert.toss.im`. 테스트 환경은 [별도 신청](https://shopping-docs.toss.im/dev/api-1/test)·테스트용 파트너스 | 오너가 테스트 환경을 신청하지 않았다면 운영 키다. 다른 환경 키라면 키 자체를 몰라 `invalid_client`가 나올 가능성이 크다[추론] |
| 키 종류 | [연동 키 발급](https://shopping-docs.toss.im/support/solution-api): 쇼핑 > 연동 관리 > 연동 업체 키. **제휴 솔루션 키**(업체 선택, 로그인 ID·셀러 ID 함께 표시)와 **Direct API 키**(업체명·IP 주소 입력) 두 종류. [사방넷 안내](https://shopping-docs.toss.im/support/solution-guide)는 상품 관리 > 통합솔루션 상품 등록 화면의 키를 쓴다 | 문서는 두 종류의 scope 차이를 말하지 않는다. 우리가 쓸 것은 Direct API 키다 |
| `invalid_scope` 뜻 | 토스 문서에 오류 설명 없음(문서 검색·문서 AI 답변 모두 "원인 안내 없음, [연동/개발 문의](https://discord.gg/xPz6H9NZ3P)로 확인") | 문서로 확정 불가 |

### 6-3. 원인 판단

- **문서만으로는 확정할 수 없다.** 요청은 이제 문서와 같고, `invalid_scope`의 원인은 문서에 없다.
- 가장 유력한 후보[추론, OAuth 2.0 RFC 6749 5.2]: 서버는 키 인증에 실패하면 `invalid_client`를 낸다(시도 2가 그 경우). 시도 1이 `invalid_scope`였다는 것은 **Access Key·Secret Key 쌍은 받아들여졌고, 그 키에 `toss-shopping-fep:write`가 허용되지 않았다**는 뜻일 가능성이 크다. 그렇다면 원인은 요청 모양이 아니라 **키 쪽**이다: ① 토스쇼핑 Direct API 키가 아닌 다른 키(제휴 솔루션 키·다른 토스 서비스 키) ② 키 발급·권한 설정이 토스 쪽에서 끝나지 않음.
- 같은 요청을 다시 보내도 결과가 바뀔 근거가 없다. 그래서 다음 실제 실행 전에 6-5의 오너 확인을 먼저 한다.

### 6-4. 바꾼 것(이 PR, 실호출 0건)

- `read`의 토큰 요청은 **문서 형식 한 번**만 보낸다: `grant_type=client_credentials&client_id=…&client_secret=…&scope=toss-shopping-fep:write`(form-urlencoded, 키만 인코딩, scope는 문서 그대로). `clientId`로 다시 보내는 시도는 없앴다.
- 실패하면 `HTTP 상태 + error 코드`와 코드별 고정 안내만 낸다(응답 문장·키·토큰 값 없음). 성공하면 응답 scope에 `toss-shopping-fep:write`가 있는지(있음/없음)를 함께 낸다.
- 읽기 허용 목록·쓰기 경로 0은 그대로다(토큰 POST 한 곳·GET 7경로, `static.test.ts`).
- 모의 서버가 OAuth 서버처럼 키 인증 → grant → scope 순으로 거절한다. 2026-12-14와 같은 응답(`clientId`면 `invalid_client`, 허용 밖 scope면 `invalid_scope`)을 시험으로 고정했다.

### 6-5. 오너가 키 값 없이 확인할 것

1. 토스쇼핑 파트너스(토스셀러) → **쇼핑 > 연동 관리 → "연동 업체 키"**에서 지금 쓰는 키 줄을 본다. **업체명·Access Key·Secret Key·IP 주소**가 보이면 Direct API 키, 업체명이 플레이오토·사방넷 같은 솔루션 이름이고 **로그인 ID·셀러 ID**가 보이면 제휴 솔루션 키다. 제휴 솔루션 키면 Direct API(직접 연동) 키를 새로 발급한다(업체명 + 이 PC IP).
2. 키를 **상품 관리 > 통합솔루션 상품 등록** 화면이나 도착보장(CJ대한통운) 연동 화면에서 복사하지 않았는지 확인한다. 그 화면의 키는 솔루션·도착보장용이다.
3. 그 키 줄의 IP 주소가 지금 PC의 공인 IP와 같은지 본다.
4. 테스트 환경(테스트용 파트너스·테스트 앱)을 신청한 적이 있는지 알려 준다. 없으면 prod가 맞다.
5. 위가 모두 맞으면 토스쇼핑 [연동/개발 문의](https://discord.gg/xPz6H9NZ3P)에 "Direct API 키로 `scope=toss-shopping-fep:write` 토큰 요청 시 HTTP 400 `invalid_scope`"라고만 묻는다(키 값·상점 정보는 보내지 않는다).

### 6-6. 다음 실제 실행에서 원인을 가르는 진단(제안, 개발 총괄이 실행 여부 결정)

`pnpm toss-poc:token-check` — 조회 없이 토큰 POST만, **최대 2회**, 값 출력 없음.

1. 문서 형식 1회. 200이면 끝(→ `pnpm toss-poc:read`).
2. 1이 `invalid_scope`일 때만, 같은 키로 **scope를 뺀** 요청 1회. RFC 6749 4.4에서 scope는 선택이고, 빼면 서버가 그 키에 허용된 기본 scope를 준다. 출력은 HTTP 상태·오류 코드·받은 scope **개수**와 `toss-shopping-fep:write` **포함 여부**뿐이다(scope 이름·토큰은 출력하지 않는다). 받은 토큰은 조회에 쓰지 않고 버린다.

| 결과 | 뜻 | 다음 |
|---|---|---|
| 1 = 200 | 문서 형식으로 됨 | `read` |
| 1 = `invalid_client` | 키 값 또는 환경이 틀림 | 6-5 확인 |
| 1 = `invalid_scope`, 2 = 200·write 없음 | 키는 맞지만 토스쇼핑 키가 아님 | Direct API 키 재발급 |
| 1 = `invalid_scope`, 2 = 200·write 있음 | scope 이름은 맞고 요청 모양 문제 | 개발 총괄이 요청 모양 재검토 |
| 1 = `invalid_scope`, 2 = 실패 | 키에 허용 scope 없음 | 토스 연동/개발 문의 |

주의: 2번은 문서에 없는 요청 모양(scope 생략)이다. 진단 전용이고 `read`에는 넣지 않았다. 6-5 확인으로 키 종류가 이미 가려지면 진단 없이 `read` 1회로 충분하다.

### 6-7. 결과(2026-12-14)

원인은 6-3의 ①이었다: 오너가 넣은 키가 **제휴 솔루션 키**였다. 직접 연동 키로 바꾼 뒤 `token-check` 문서 형식 1회가 HTTP 200·`toss-shopping-fep:write` 포함으로 통과했고, 이어 `read`가 통과했다(3절). 요청 모양은 바꾸지 않았다. 오너 안내는 3-1.

## 7. 호출 종류와 오류 코드 형식(T277-54 진단 기록 입력)

2026-12-14 두 실행(실패 2회 + 성공 `token-check` 1회·`read` 19회)에서 본 것만 적는다. 진단 기록(T277-54)이 남길 칸을 정하는 입력이다. 값·토큰·응답 원문은 적지 않는다.

### 7-1. 이번 실행의 호출 종류(`read` 19회)

| 호출 | 메서드·경로 | 횟수 | 성공 응답 모양(실호출) |
|---|---|---|---|
| 토큰 | `POST https://oauth2.cert.toss.im/token` | 1 | HTTP 200, 봉투 없음: `access_token`·`expires_in`(숫자, 12시간 미만)·`scope`·`token_type`(Bearer) |
| 주문 목록 | `GET /orders/v2` | 3(31일 창 2쪽 + 7일 창 1쪽[계산: 19회에서 나머지를 뺌]) | HTTP 200 `resultType=SUCCESS`, `success.results[]`·`success.nextCursor`(마지막 쪽 null) |
| 상품주문 단건 | `GET /orders/products/{orderProductId}` | 3 | HTTP 200 `SUCCESS`, `success`가 객체 하나(목록 항목과 같은 칸) |
| 택배사 목록 | `GET /orders/delivery-companies` | 1 | HTTP 200 `SUCCESS`, `success.deliveryCompanies[]`(문자열) |
| 클레임 묶음 | `GET /claim-groups` | 6(필터 없음 + `type`·`status` 5조합, 각 1쪽) | HTTP 200 `SUCCESS`, `success.items[]`·`hasNext`·`nextToken` |
| 상품 목록 | `GET /products/v2` | 1 | HTTP 200 `SUCCESS`, `products[]` |
| 옵션 묶음 | `GET /product-items/grouped-by-products` | 1 | HTTP 200 `SUCCESS`, `items[].productItems[]`·`productCount` |
| 상품 상세 | `GET /products/{productId}/v3` | 3 | HTTP 200 `SUCCESS`, `items[].salesOptions[]` |

경로 앞의 `https://shopping-fep.toss.im/api/v3/shopping-fep`는 생략했다. 실호출에서 HTTP 200이 아닌 응답·`resultType=FAIL`·HTTP 401·한도 응답은 **0건**이었다.

토큰 수명: `expires_in`이 반올림해 0일(12시간 미만)로 나왔다. 문서 예시(약 1년)와 다르다. 실제 초 단위 값은 출력하지 않았다. 토큰 재사용·만료 전 재발급(CONN-3)은 1년 가정이 아니라 응답의 `expires_in`을 그대로 써야 하고, "과다 재발급은 이용 제한" 문서 문장과 함께 다음 실행에서 정확한 값을 시·분 단위로 남기도록 도구 출력을 고칠지는 개발 총괄이 정한다.

### 7-2. 본 오류 코드 형식

| 출처 | 모양 | 본 값 | 근거 |
|---|---|---|---|
| 토큰 서버(OAuth) | HTTP 400 + 본문 `error`(소문자 밑줄 코드) | `invalid_scope`(제휴 솔루션 키 + `client_id` 형식), `invalid_client`(`clientId` 형식) | 실호출 2026-12-14(6-1) |
| 쇼핑 API 실패 | HTTP 200 + `{resultType: "FAIL", error: {errorCode, reason}}` | 이번 실행 0건 | 문서 확인(4절) |
| 한도 | HTTP 200 + `errorCode` 또는 `ErrorType` = `TOO_MANY_REQUEST`(문서 두 이름), 대비로 HTTP 429 | 0건 | 문서 확인 · 단위 시험 |
| 토큰 거절 | HTTP 401 | 0건 | 문서 확인 |

진단 기록에 남길 칸[제안]: 호출 종류(위 표의 이름) · HTTP 상태 · 코드(OAuth `error` 또는 `error.errorCode`/`ErrorType`, 영문 대문자·소문자 밑줄 형식만) · 쪽 수·건수 · 걸린 시간. `reason`·`error_description` 같은 문장은 남기지 않는다(키·값이 되돌아올 수 있음, 1절 가림 그물 시험과 같은 이유). PoC 도구 자체의 멈춤 코드는 `[코드] 고정 문구` 한 줄이다: `TOKEN_FAILED`·`UNAUTHORIZED`·`HTTP`·`FAIL`·`TOO_MANY_REQUEST`·`NETWORK`·`CALL_CAP`·`WRITE_BLOCKED`·`NO_TOKEN`·`RATE`·`KEY_FILE`·`INTERNAL`(`tools/toss-poc/src/client.ts`·`keys.ts`·`cli.ts`).
