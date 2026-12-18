출처: [승인 DB 병합 PR #101](https://github.com/tom783/sellerOrder/pull/101) · [SCR-05 독립 보존 PR #102](https://github.com/tom783/sellerOrder/pull/102) · T277-88 전용 워크트리 `tom783/T277-88-read-provider` · 실행별 소스 SHA256/명령/실제 결과는 아래 evidence 원본 · 공동 구현 중.

# 상품 목록·대시보드 실제 조회 공급자

입력은 #83/#95/#98/#102/#101, 개발 총괄 R142, DB 인수 R143/R154와 후속 R157이다. 작업 원장 T277-88의 시작·최종 마감은 조정자가 맡는다. 원본 체크아웃은 변경하지 않는다. DB.md·migration·schema/type은 T277-94 작성 커밋만 이 브랜치에 인수한다.

## 공통 접점

| 접점 | 소비 방법 |
| --- | --- |
| `OwnerApi.read(request, operation, work)` | 현재 정상 OwnerSessions 인증→RLS tenant→요청 검증→RR 읽기/생성. 새 transaction에서 최대3회, 40001/40P01만 재시도한다. statement10초/idle5초와 전체10초 예산을 유지한다. 커밋 전 결과를 발급하지 않는다. |
| `ReadProvider.source` / `ReadSourceRepository` | Q01 상품·옵션·승인 판매 경로, Q03 원문 정확키 집합, Q04 결제 기간/취소·반품·교환 재발송 제외·금액 미상, 현재 활성/가림/coverage 원천. PII 본문/암호문은 읽지 않는다. |
| `ReadProvider.current(context)` | 홈 공통 typed 근거·현재 coverage/인가 범위를 조립한다. 불명 action/대상은 `home.gaps`로 남긴다. 예외 UUID/표시 reason을 처리 줄 key로 쓰지 않는다. |
| `ReadProvider.snapshots` / `ReadSnapshotRepository` | home/SCR/sales의 독립 root 생성, 현재 요청 codec v2, binding→현재 지문 재계산→lock, 커서 발급, coverage/상품/처리 줄/오늘 차수의 같은 snapshot 저장. 내부 root·솔트·지문을 HTTP 응답에 넣지 않는다. |
| `HomeReadRepository` | R144의 차수/상품주문/클레임·연결 범위별 typed action과 전체 상품 ID 합집합. DB 저장 task와 현재 예외 ID 집계를 분리한다. |
| `GET /v1/products`, `GET /v1/dashboard` | 기존 Next catch-all→routeWebApi→같은 OwnerApi. 화면별 독립 공급자를 만들지 않는다. |
| `GET /v1/listing-connection-rows` | 제품 응답의 독립 SCR-05 snapshot으로 같은 전체 구성/상태/순번을 읽는 Q03 접점. |

네 홈 HTTP(`getHomeSummary`, `listHomeTasks`, `listHomeDispatches`, `listHomeProductSales`)와 화면 연결은 후속 T277-87 [PR #99](https://github.com/tom783/sellerOrder/pull/99)가 위 공통 접점을 소비한다. 이 PR은 홈 네 HTTP 라우트나 T277-72 Chromium 최종 검증을 구현하지 않는다. `readQuery`/`readFingerprint`에는 그 후속 operation의 승인 query/default를 함께 제공한다.

## 승인 경계와 인수 대기

- **R157 금액:** 현재 `price_basis`는 nullable 자유 text이며 승인된 저장값/producer가 없다. gross/discount/basis non-NULL을 확인 근거로 사용하지 않는다. 적격 거래는 금액 미상 개수에 포함하고 합계·공급가 부분집합·차액에서 제외한다. 전액 미상은 null, 확인된 빈 모집단만0이다. 토스 가격 산식 자체의 승인과 각 거래 저장값의 입증을 구별한다. 실제 확인 금액·확인된0원 거래·판매처별 원 work 순서를 여는 producer/reader/저장은 T277-95 후속이다.
- **coverage:** 판매 경로별 기존 checkpoint의 last_complete_until/window_to/last_success_at과 연결 상태를 사용한다. 새 신선도 시간 임계값을 만들지 않는다. 과거 완료는 known/stale로, 미완료 모집단은 partial/uncollected·정확 전체 수 null로 둔다. SCR-05 complete는 현재 DB의 전체 행 집합을 뜻하며 판매처 원격 수집 완료를 뜻하지 않는다.
- **홈 처리 줄:** 원문 매핑 그룹의 발견/제안/재확인, 입증된 현재 차수·이행·클레임 상태, typed 연결 재인증, collection_delayed의 readKind, 실제 Job 연결/kind가 있는 사람 확인 초과를 소비한다. typed 원천/현재 action/전체 상품 연관이 부족한 행은 `gaps`와 partial coverage로 남긴다. 로그인·접근 제한·실행기·파일 양식 원인의 세부 producer/현재 상태 대응은 근거 확보 전 임의 기본 action으로 묶지 않는다.
- **DB 인수:** T277-94의 작성4커밋과 runbook 기록을 원 순서로 인수했다. R164 독립 DB 소스 승인은 작성자 판에 대한 승인이고 공동 최종 head 승인이 아니다. 후속 T277-96 외부 ID 고정 payload와 R163/T277-99 일반 상품 전용 snapshot·두 count·최초 SCR 요약 저장은 별도 작성 증분으로 인수한다. 그 전에는 이 초안을 ready로 전환하지 않는다.
- **R163 일반 상품:** home root의 현재 표시 읽기를 일반 cursor에 확대하지 않는다. API draft14·생성 주석은 최초 표시 집계/unknownAmountCount/취소·반품·todoCount/urgentCount·asOf 고정과 독립900초/24시간을 명시한다. DB99 전용 items/namespace 인수 전에는 이 경계를 구현 완료로 표시하지 않는다.

## 합성 데이터·실행 절차

Node26.15.0·pnpm12.29.0·PG17.12를 사용한다. 공유 인스턴스를 재사용하지 않는다. 다음 runner는 새 `/tmp/sellerorder-t27788-*`에 PG cluster/socket/출력 디렉터리를 만들고 TCP 수신을 끄며, 서버 HTTP 포트는 `listen(0, 127.0.0.1)`로만 할당한다. 마지막에는 자기가 띄운 PG만 종료한다. fixture는 별도 DB와 NOSUPERUSER/NOBYPASSRLS LOGIN을 만들고 새 DB에 정본 migration을 적용한다.

```sh
pnpm install --frozen-lockfile
python3 scripts/verify-read-provider.py http-final-01 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
# clean source에서 DB 인수 뒤 V2를 한 번 실행한다.
python3 scripts/verify-read-provider.py v2-final-01 --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
```

정상 경로의 PG17 설치에서는 `--pg-source`를 생략한다. 이 옵션은 Homebrew compile-time 경로 문제를 작업 디렉터리의 사본/링크로 해결하며 전역 설치는 바꾸지 않는다. 이미 있는 evidence label은 덮어쓰지 않는다. 전체 V2의 같은 사유 반복은 작업 규약의2회 상한을 따른다.

T277-72와 T277-87은 `packages/server/test/pg-fixture.ts`의 `fixture()`→`owner()`와 `packages/server/test/fixtures/read-provider.ts`의 `seedReadProvider(pg, owner, count)`를 재사용한다. count를125 이상으로 주면 페이지 후반을 검증할 수 있다. seed는 합성 상품/옵션/직접 판매/미상 거래만 DB에 넣으며 HTTP 응답을 대체하지 않는다. 앱은 fixture의 appUrl·manifestDigest로 기존 OwnerApi/Next 개발 진입점을 구성하고, guarded OIDC 거래에서 생성한 owner 세션 쿠키로 실제 HTTP를 호출한다. 테스트에서만 가진 setup 관리자 연결을 앱에 전달하지 않는다. 요청 query·세션·솔트·지문·원문을 일반 로그/브라우저 이력/Referer에 저장하지 않는다.

## 실행 기록

| 실행 | 실제 결과 | 판정 |
| --- | --- | --- |
| [source-01](evidence/T277-88-source-01.log) | setup SQL의 UUID/text 동일 parameter 타입 충돌로 suite 실패, 검사2건 건너뜀 | 실패 원본 보존, 명시 cast로 교정 |
| [source-02](evidence/T277-88-source-02.log) | DB 원천2건 성공 | 당시 non-NULL 금액 가설의 역사 증거. R157로 폐기한 확인 금액 판정은 현재 결과에 승계하지 않음 |
| [http-source-03](evidence/T277-88-http-source-03.log) | DB/정상 HTTP3건 성공·실패0·건너뜀0 | R157 금액 미상·대시보드 정상/401/400 |
| [http-source-04](evidence/T277-88-http-source-04.log) |5건 성공·실패0·건너뜀0 | 위 경계+Q03 정확키 전체 그룹6개·실제 HTTP의 예외107건/표시100개 독립 집계 |
| [source-and-retention-01](evidence/T277-88-source-and-retention-01.log) |14건 성공·실패0·건너뜀0 | 현재 세션 회수/다른 seller·미수집·PG40001/40P01의3회 상한·typed 근거 합침·마이크로초 등록순서·salt/보존4건 |
| [salt-home-02](evidence/T277-88-salt-home-02.log) | 홈 현재 읽기1건 선택 실행 성공, 일반 목록7건 선택 제외 |125상품의 오늘 차수 회원/고정 이름·순서·임의 표시기간. 일반 목록은 DB99 대기로 실행하지 않은 국소 확인 |
| [salt-retention-03](evidence/T277-88-salt-retention-03.log) |4건 성공·실패0·건너뜀0 | home/SCR 독립 솔트·만료/변경범위·정리 후410/400·forget 물리 공동삭제·잠금 skip·web 정리 권한 거부 |

초기 salt-home-01/retention-01은 homeSnapshot 단독 요청을 허용한 parser 빈칸을 발견하기 전 이력이다. 승인 HomeSnapshot parameter의 homeFilter 동반 조건을 parser/fixture에 반영했고 현재 판정에는 승계하지 않는다. retention-02/진단 실행은 실제 오늘 차수의 scheduled_at/delivered_at이 JS Date에서 밀리초로 잘려 DB guard23514가 난 실패 원본이다. writer를 INSERT SELECT로 바꿔 원천 시각을 DB 안에서 그대로 복사했고 등록순서도 native 마이크로초 비교를 보존했다. JSON에는 원 stdout/stderr, 표시 로그에는 줄 말미 공백만 정리한다.

최종 상품 snapshot/cursor·인가/가림/활성·만료/망각·SCR 독립 수명/경합·저장 지문 대체 방어·전체 V2·PR 현재 head와 같은 CI7잡은 DB 작성 커밋을 인수한 뒤 이 문서에 추가한다. 현재 국소 검증을 전체 공급자/최종 브라우저 검증으로 확대하지 않는다.

핵심 가치 점검: 상품→판매 옵션→판매처 판매 구조를 유지하고, 미연결 판매를 독립 SCR-05 전체 집합으로 보존한다. 금액 미상을0으로 바꾸지 않고 차액을 이익이라 부르지 않는다. 별도 화면/동작 정책을 만들지 않는다.
