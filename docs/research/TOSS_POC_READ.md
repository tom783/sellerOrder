# 토스쇼핑 읽기 PoC(CONN-0) — 도구·안전 장치·가린 결과 기록

> 작성: 개발 총괄 · 2026-12-14 · 원장 T277-43 · 티켓 #277 · 검증 등급 V1 · 보강: PR #43 병합 전 확인 후속 5건(2026-12-14)
> 입력: [TOSS 조사](TOSS_AND_PRODUCT_SYNC.md) 6절 · [P3_PLAN](../tech/P3_PLAN.md) CONN-0 · [TECH_SPEC](../tech/TECH_SPEC.md) 4-2·11-1 · [INFRA](../contracts/INFRA.md) 3-6·4·8절 · [LOCAL](../LOCAL.md) 실데이터 사전 점검
> 오너 결정(2026-12-14): 첫 읽기 시험은 암호화 볼륨·백업 제외 준비 없이 진행한다. 대신 응답을 **디스크·DB·로그에 저장하지 않고 메모리에서만** 처리하는 단독 스크립트로 한다. worker 실데이터 모드·`EXTERNAL_SERVICES_MODE=real`은 켜지 않는다.
> 이 문서에는 칸 이름·형식·건수만 적는다. 키·토큰·원 응답·개인정보(이름·주소·전화)는 어디에도 없다.

## 0. 지금 상태

| 단계 | 상태 | 근거 |
|---|---|---|
| 도구·안전 장치 | 완료 | `tools/toss-poc/` · 단위 시험 73개(`pnpm --filter @sellerorder/toss-poc unit`) |
| 모의 응답 시험 | 완료(합성 fixture) | 2절 |
| 실제 토스 1회 실행 | **미실행** — 오너가 키 파일을 채운 뒤 개발 총괄이 따로 지시 | 3절 칸이 비어 있음 |

실호출은 이번 작업에서 **0건**이다.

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

호출 계획(실제 1회): 토큰 1(거절되면 `clientId`로 1회 더) · 주문 31일 쪽 수 · 주문 7일 쪽 수 · 단건 3 · 택배사 1 · 클레임 6조합 쪽 수 · 상품 목록·옵션 목록 쪽 수 · 상품 상세 3. 오너 상점 규모(주문 수백 건 이하)면 약 30~60회, 초당 5회로 15초 안팎[계산].

## 2. 모의 응답 결과(합성 fixture — 실제 토스 아님)

fixture는 토스 공식 OpenAPI(2026-12-14 읽음, 4절)의 모양을 따른 합성 값이다. `pnpm toss-poc:mock`으로 다시 볼 수 있다. 판정 로직이 맞는지 보는 시험이지 실제 사실이 아니다.

| 시험 | 모의 결과 | 확인한 로직 |
|---|---|---|
| P-01 | `client_id` 본문 수락, 응답 칸 `access_token, expires_in, scope, token_type` | 거절 시 `clientId`로 한 번만 바꿈(별도 시험) |
| P-02 | 3쪽·5건, `productItemId` null 1/5, 실번호 null 5/5, 가격 관계 6개 성립 건수 | 커서 끝까지, 값 없이 관계 건수만 |
| P-03 | 판별 후보 1건이 7일 창에 안 나옴 → 주문일 기준 | 변경일 기준 서버로 바꾸면 "주문일 기준 아님"으로 판정(별도 시험) |
| P-04 | 단건 3건 칸 집합·값 목록과 같음 | — |
| P-06 | CANCEL+REQUESTED 빈 쪽인데 hasNext 1회 처리, 문서 밖 상태 1건 셈 | 묶음 ID 중복 제거 |
| P-08 | 옵션 ID 연결 3/4(카탈로그에 없는 옵션 1), 옵션 이름 공백 무시 3/3 | 미연결이면 "확인 필요" |
| P-15 | 호출 4회 | 상세 전체 읽기 시간 계산 |
| 전체 | 호출 21회, 간격 200ms | 초당 5회 이하 |

## 3. 실제 1회 실행 결과 — [미실행]

오너가 키 파일을 채우고 개발 총괄이 실행을 지시하면 `pnpm toss-poc:read`의 출력(칸 이름·형식·건수만)을 여기에 옮긴다. 원 출력은 파일로 저장하지 않고 이 표만 남긴다.

| 기록할 것 | 시험 | 결과 |
|---|---|---|
| 토큰 요청 본문 필드명(`client_id` vs `clientId`), 응답 칸 | P-01 | [미실행] |
| 주문 목록 필드 목록·`productItemId` null 비율·실번호 null 여부 | P-02 | [미실행] |
| 가격·할인 칸 뜻(KG-06): 6개 관계 성립 건수 | P-02 | [미실행] |
| 날짜 필터 기준(주문일/변경일) | P-03 | [미실행] |
| 단건 = 목록 칸 | P-04 | [미실행] |
| 택배사 수 | P-05 | [미실행] |
| 클레임 조합별 쪽·중복·빈 쪽 hasNext·문서 밖 상태 | P-06 | [미실행] |
| 상품·옵션 수, 쪽 수 | P-07 | [미실행] |
| 주문 옵션 ID ↔ 상품 옵션 ID 연결률 | P-08 | [미실행] |
| 전체 다시 읽기 시간·호출 수 | P-15 | [미실행] |

### GAP-01 읽기 항목 해소 표

| GAP-01 항목 | 시험 | 지금 | 실제 실행 뒤 |
|---|---|---|---|
| 가격/할인 단가·합계 | P-02 | 문서 정의만 있음(4절). 미해소 | [미실행] → MAP-3 계산식 |
| 날짜 필터 기준 | P-03 | 문서에 없음. 미해소 | [미실행] |
| 주문 옵션 ID ↔ 상품 옵션 연결 | P-08 | 미해소 | [미실행] |
| 옵션명 바꿔도 옵션 ID 유지 | P-14(쓰기) | **이 PoC 범위 밖** — M2 쓰기 시험, 오너 승인 | 미해소 유지 |
| 교환 원본 참조 | P-02 | 문서: `fastExchange` 객체(원 주문·원 상품주문·원 클레임·대체 주문 ID) | [미실행] — 실데이터에 교환 대체 주문이 없으면 미해소 유지 |
| 재조회 확인 | P-04 | 문서: 단건 = 목록 칸 | 읽기 쪽만 [미실행]. 쓰기 뒤 반영은 P-09·P-10(M2) |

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
