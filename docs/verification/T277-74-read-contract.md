# T277-74 조회 API 계약 보강 — 독립 초안 검증

T277-74-work-read-contract@tom783/T277-74-work-read-contract:1810f11+변경 소스 · 로컬 `pnpm build` 성공 · 기준 main 1810f110/기획73 병합·기획77 heade35fbd4f(R105/R108/R110, OPEN)·DB1810f110/R107 · 관찰 2026-12-16 23:35 KST

이 문서는 **독립 초안의 로컬 확인**이며 최종 V2·동일 head 원격 CI·개발 총괄 검수·병합 확인이 아니다. 새 source 회차가 오면 이전 판정을 그대로 전용하지 않는다.

## 입력과 미결 선행

- `git fetch origin main` 뒤 HEAD와 origin/main이 `1810f1103fc046dedfe3054a8aa3c711717239b8`임을 확인했다. 원본 체크아웃과 T277-73 작업공간은 수정하지 않았다.
- 기존 조사 입력은 `/Users/hellground/orca/workspaces/sellerOrder/T277-73-work-shell/docs/verification/T277-73-contract-audit.md`이며 전체 조사를 반복하지 않고 다섯 누락의 계약 지점만 소비했다.
- [기획 PR #73](https://github.com/tom783/sellerOrder/pull/73)은 병합됐다. [기획 PR #77](https://github.com/tom783/sellerOrder/pull/77)은 최초 head c3c97b97, R108 이후 고정 head `62df43bc7bfd2f768e821f936756900ba9588ec9`의 diff를 읽었다. 이후 R110의 head e35fbd4f1cc63f3c91a637bc51e8b9c46f8a2256 diff도 읽었다. R110은 외부ID 없는 경로의 상품명 원문·옵션 정확값과 발견됨/제안있음 존재 조건을 명시한다. 각 판을 구별하며 현재 OPEN이고 DB 표시줄/연결 대상 main 대응은 여전히 선행이다.
- R108: 구매자 이름은 1단계 검색에서 제외한다. 상품명·주문번호·현재 볼 수 있는 수취인 이름만 지원한다. 부분 확인 금액은 확인 합으로 정렬하고 미확인 건수를 보존한다.
- R107: `sales_listings`의 저장 UNIQUE는 `(seller_id,sales_source_id,source_listing_key)`다. 기획의 외부 상품 ID/옵션 원문이 같아도 여러 저장행이 가능하며 직접/SNS의 외부ID 없는 행 기준도 미정이다. Listing.id를 새 집계 키로 바꾸거나 저장행 수를 화면 줄 수로 간주하지 않았다.
- 개발 총괄 R109에 따라 **T277-75 DB 조회 계약이 선행**이다. SCR-05 표시줄 식별·상태·연결 대상과 목록/전체 수의 같은 집합이 main에 합쳐진 뒤 대조한다. 연결 필요 전체 수의 공개 필드/저장 대응은 아직 추가하지 않았다. 기획77과 T277-75의 main 반영 대조 전 최종 계약 승인·병합 검수 요청을 하지 않는다.

## 반영한 계약과 범위

| 요구 | 계약·생성물·회귀 연결 |
| --- | --- |
| 기존 정렬 호환·DEC-038 | 기존 sort 유지 + work_priority, ProductPage.workSort·Product.workSortRevenue. 고정30일/표시 기간 분리·부분 확인 합·0/null·NFC 이름/최종ID·자정 이후 동일 cursor snapshot |
| 상품 전체 다음 발주 | getProduct의 optional NextDispatch, 새 공급자는 필수. 전체 비보관 옵션의 override/상속→현재 유효 일정 발생분 MIN. scheduled/none/unknown과 asOf 구분 |
| 홈 수량·공통 홈 배지 | optional Dashboard.counts, 새 공급자는 필수. urgent/otherTodos 전체 집합·중복 제거, 오늘 KST 차수 포함 상품주문의 total/toSend/sent, 미수집/null·확인0·실제 기준시각 |
| 검색 | 기존 상품 q 재사용·listOrders q 가산. 주문번호/현재 수취인 OR·다른 필터 AND·현재 seller/가림을 먼저 적용·숨긴 원문/구매자 제외·PII query/cursor 로그/이력 미기록 인수 조건 |
| 기존 상품별 기능 | listOrders/listBatches/listExceptions productId, getProduct Revenue/공급가 차액을 재사용. 경로·권한·금액 계산식 보존 |

생성기 `scripts/web-api-types.ts`는 일곱 읽기 operation과 모든 참조 스키마/파라미터/오류 응답을 재귀 생성한다. 생성 파일을 손으로 수정하지 않았다. 기존 웹 projection과 화면 코드는 바꾸지 않았다. 구 응답은 새 필드 생략을 계속 허용하며 새 공급자의 필수 조건은 API.md §16과 OpenAPI `x-work-read-contract.newWriterRequired`에 고정했다.

## 실제 로컬 결과

환경: Node26.15.0·pnpm12.29.0, lockfile 고정 설치. 아래 결과의 source SHA-256과 출력 요약은 [증거 JSON](evidence/T277-74-local.json)에 고정한다. 실제 DB·서버 라우트·검색 색인·복호화·성능·브라우저 성공 조회를 실행한 증거는 아니다.

| 명령 | 실제 결과 |
| --- | --- |
| `pnpm api:web-types` 뒤 `pnpm api:web-types:check` | 재생성·바이트 대조 성공 |
| `pnpm ci:contract` | 4파일·283건 성공. 기존243 + 신규40 |
| `pnpm lint` | 성공·오류0 |
| `pnpm typecheck` | 전체 workspace와 생성기/fixture 타입 검사 성공 |
| `pnpm build` | 앱 전체 빌드 성공, Next 웹 포함 |
| `pnpm --filter @sellerorder/web unit` | 4파일·20건 성공. 기존 projection/fixture 회귀 포함 |
| `pnpm --filter @sellerorder/server unit` | 8파일·44건 성공 |
| `pnpm unit` | **실패**. 기존 토스 PoC CLI 1건 실패·81건 성공, contracts1건·DB1건 성공. 재귀 실행이 중단돼 서버는 SIGTERM, 이 결과를 전체 성공이라 부르지 않음 |
| Redocly2.91.0 minimal | 오류0·기준과 같은14경고. T277-70 기존 경고는 수정하지 않음 |
| 기획 원장/투영 검사·CI scope 회귀 | 원본 hash/부록 일치·scope7건 성공 |
| `git diff --check` | 성공 |

신규40건은 일곱 operation의 권한/성공 모델·기존 필터, schema의 긍정/부정 조합, 구 응답 호환, 정렬/금액/기간/커서, 다음 발주의 전체 집합·상속/override 사례, 홈 수량/미수집·취소/이월/제외·SKU 중복, 가림/다른 seller/리터럴 검색의 **합성 인수 oracle**이다. 공급자 구현이 없는 읽기 경로의 실제 HTTP/저장 의미가 통과했다고 주장하지 않는다.

초기 확인에서 생성기의 RegExp 배열 tuple 변환 타입 오류와 신규 fixture의 미사용 변수 lint2건을 발견해 수정했다. 최종 위 정적/계약 결과는 수정 뒤 실행한 결과다. 전체 V2를 같은 실패 때문에 반복 실행하지 않았다.

## 범위 밖 단위 시험 실패

`tools/toss-poc/src/cli.test.ts:60`은 출력에 “가림 그물”이 없어야 한다고 요구한다. 기존 `cli.ts:38`이 주입 Clock 대신 실제 `new Date()`로 실행 날짜를 만들고, `mock.ts:28`의 `shippingDeadlineAt=고정12/14+2일` 값이 실제12/16과 같아 `shape.ts:82`의 기존 응답값 가림이 보고서 머리 날짜를 가린다. 이번 diff에 `tools/toss-poc` 변경은 없다. 별도 원장 **T277-77 “토스 PoC CLI 시험의 실제 날짜와 합성 응답 날짜 충돌 제거”**를 등록했으며 이 API 계약 PR에서 해당 코드를 고치지 않는다. 원격 unit도 같은 날짜에서 실패할 수 있으므로 CI7잡 녹색 판정을 내릴 수 없다.

## 남은 확인과 전달

1. 기획77·T277-75의 main 병합과 동일 내용 대조, 승인 DB 표시줄 집합에 맞춘 연결 필요 전체 수/fixture 추가.
2. T277-77 해소판 인수 후 필요한 계약/소비자 회귀와 최종 V2·생성 재현성을 같은 판에서 확인.
3. 조정자의 브랜치 게시 뒤 독립 초안 PR 개설. 직접 push·강제 push·main 병합은 하지 않는다.
4. PR head와 run.headSha가 같은 원격7잡을 확인하고 run/잡 링크·실제 실행 수를 PR에 기록. 기획/DB 선행과 전체 unit 실패가 남은 동안 최종 검수 요청 금지.
5. 개발 총괄 검수·병합·T277-74 원장과 Orca 항목 종료는 조정자가 맡는다.

핵심 가치 끝 점검: 상품 기준 조회를 유지했고 금액 미상/수량 미확인을0으로 만들지 않았다. 상품·옵션·판매처 계층과 상품별 주문/발주/예외 연결을 재사용했다. 연결 필요는 숨기거나 임의 집계하지 않고 선행 계약 미결로 드러냈다. 이 작업은 화면 변경이 없어 시각 검수·캡처는 수행하지 않았다.
