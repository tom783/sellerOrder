출처: [승인 DB 병합 PR #101](https://github.com/tom783/sellerOrder/pull/101) · [SCR-05 독립 보존 PR #102](https://github.com/tom783/sellerOrder/pull/102) · [공동 PR #103](https://github.com/tom783/sellerOrder/pull/103) · T277-88 전용 워크트리 `tom783/T277-88-read-provider` · 실행별 소스 SHA256/명령/실제 결과는 아래 evidence 원본 · 최종 공동 검수 전.

# 상품 목록·대시보드 실제 조회 공급자

입력은 #83/#95/#98/#102/#101 및 최신 기획 #104, 개발 총괄 R142/R157/R159/R163/R164/R167/R168이다. 최신 main d468289를 일반 병합했다. 작업 원장 T277-88의 시작·최종 마감은 조정자가 맡는다. 원본 체크아웃은 변경하지 않는다. DB.md·migration·schema/type은 T277-94·96·99 작성 커밋을 저자 순서대로 인수했다.

## 공통 접점

| 접점 | 소비 방법 |
| --- | --- |
| `OwnerApi.read(request, operation, work)` | 현재 정상 OwnerSessions 인증→RLS tenant→요청 검증→RR 읽기/생성. 새 transaction에서 최대3회, 40001/40P01만 재시도한다. statement10초/idle5초와 전체10초 예산을 유지한다. 커밋 전 결과를 발급하지 않는다. |
| `ReadProvider.source` / `ReadSourceRepository` | Q01 상품·옵션·승인 판매 경로, Q03 원문 정확키 집합, Q04 결제 기간/취소·반품·교환 재발송 제외·금액 미상, 현재 활성/가림/coverage 원천. PII 본문/암호문은 읽지 않는다. |
| `ReadProvider.current(context)` | 홈 공통 typed 근거·현재 coverage/인가 범위를 조립한다. 불명 action/대상은 `home.gaps`로 남긴다. 예외 UUID/표시 reason을 처리 줄 key로 쓰지 않는다. |
| `ReadProvider.snapshots` / `ReadSnapshotRepository` | products/home/SCR/sales의 독립 root 생성, 현재 요청 codec v2, binding→현재 지문 재계산→lock→root.kind 확인→같은 transaction의 payload/다음 cursor. 일반 products 전용 payload는 최초 표시 집계·두 count·1..N 순번을 고정한다. 내부 root·솔트·지문을 HTTP 응답에 넣지 않는다. |
| `HomeReadRepository` | R144의 차수/상품주문/클레임·연결 범위별 typed action과 전체 상품 ID 합집합. DB 저장 task와 현재 예외 ID 집계를 분리한다. |
| `GET /v1/products`, `GET /v1/dashboard` | 기존 Next catch-all→routeWebApi→같은 OwnerApi. 화면별 독립 공급자를 만들지 않는다. |
| `GET /v1/listing-connection-rows` | 제품 응답의 독립 SCR-05 snapshot으로 같은 전체 구성/상태/순번을 읽는 Q03 접점. |

네 홈 HTTP(`getHomeSummary`, `listHomeTasks`, `listHomeDispatches`, `listHomeProductSales`)와 화면 연결은 후속 T277-87 [PR #99](https://github.com/tom783/sellerOrder/pull/99)가 위 공통 접점을 소비한다. 이 PR은 홈 네 HTTP 라우트나 T277-72 Chromium 최종 검증을 구현하지 않는다. `readQuery`/`readFingerprint`에는 그 후속 operation의 승인 query/default를 함께 제공한다.

## 승인 경계와 인수 대기

- **R157 금액:** 현재 `price_basis`는 nullable 자유 text이며 승인된 저장값/producer가 없다. gross/discount/basis non-NULL을 확인 근거로 사용하지 않는다. 적격 거래는 금액 미상 개수에 포함하고 합계·공급가 부분집합·차액에서 제외한다. 전액 미상은 null, 확인된 빈 모집단만0이다. 토스 가격 산식 자체의 승인과 각 거래 저장값의 입증을 구별한다. 실제 확인 금액·확인된0원 거래·판매처별 원 work 순서를 여는 producer/reader/저장은 T277-95 후속이다.
- **coverage:** 판매 경로별 기존 checkpoint의 last_complete_until/window_to/last_success_at과 연결 상태를 사용한다. 새 신선도 시간 임계값을 만들지 않는다. 과거 완료는 known/stale로, 미완료 모집단은 partial/uncollected·정확 전체 수 null로 둔다. SCR-05 complete는 현재 DB의 전체 행 집합을 뜻하며 판매처 원격 수집 완료를 뜻하지 않는다.
- **홈 처리 줄:** 원문 매핑 그룹의 발견/제안/재확인, 입증된 현재 차수·이행·클레임 상태, typed 연결 재인증, collection_delayed의 readKind, 실제 Job 연결/kind가 있는 사람 확인 초과를 소비한다. typed 원천/현재 action/전체 상품 연관이 부족한 행은 `gaps`와 partial coverage로 남긴다. 로그인·접근 제한·실행기·파일 양식 원인의 세부 producer/현재 상태 대응은 근거 확보 전 임의 기본 action으로 묶지 않는다.
- **DB 인수:** T277-94의 작성4커밋+보존 runbook, T277-96의 작성3커밋+운영 runbook, T277-99 코드/증거2커밋을 원 순서로 인수했다. DB.md 충돌은 저자의 해결 blob2285ee0f만 적용했다. [저자 바이트 대조](evidence/T277-88-db-author-bytes.json)는 기존12판 SQL·신규13/14/15판·schema/security/type/생성기/DB 검증 파일 보존을 기록한다. 작성판의 독립 소스 승인은 공동 최종 head 승인이 아니다.
- **R163/R168 일반 상품:** 독립 products root/product_list namespace에서 최초 표시 집계/unknownAmountCount/취소·반품·todoCount/urgentCount·asOf와 정렬 순번을 유지한다. 최초900초 무연장·추가24시간410·forget 뒤400이며 SCR 요약 token/asOf/전체 수를 최초판에서 복사한다. home의 현재 표시 읽기와 구분하고 lock 직후 같은 transaction에서 root.kind를 검사한다.

## 합성 데이터·실행 절차

Node26.15.0·pnpm12.29.0·PG17.12를 사용한다. 공유 인스턴스를 재사용하지 않는다. 다음 runner는 새 `/tmp/sellerorder-t27788-*`(V2는 기존 보관 하네스의 안전 경로를 충족하는 `/tmp/sellerorder-t27726-t27788-*`)에 PG cluster/socket/출력 디렉터리를 만들고 TCP 수신을 끄며, 서버 HTTP 포트는 `listen(0, 127.0.0.1)`로만 할당한다. 마지막에는 자기가 띄운 PG만 종료한다. fixture는 별도 DB와 NOSUPERUSER/NOBYPASSRLS LOGIN을 만들고 새 DB에 정본 migration을 적용한다.

```sh
pnpm install --frozen-lockfile
python3 scripts/verify-read-provider.py http-final-01 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12 \
  --file test/read-provider.integration.test.ts --file test/read-snapshot.integration.test.ts \
  --file test/read-retention.integration.test.ts --file test/read-identity.integration.test.ts
# clean source에서 DB 인수 뒤 V2를 한 번 실행한다.
python3 scripts/verify-read-provider.py v2-final-01 --v2 --pg-source /opt/homebrew/Cellar/postgresql@17/17.12
```

정상 경로의 PG17 설치에서는 `--pg-source`를 생략한다. 이 옵션은 Homebrew compile-time 경로 문제를 작업 디렉터리의 사본/링크로 해결하며 전역 설치는 바꾸지 않는다. 이미 있는 evidence label은 덮어쓰지 않는다. 전체 V2의 같은 사유 반복은 작업 규약의2회 상한을 따른다.

T277-72와 T277-87은 `packages/server/test/pg-fixture.ts`의 `fixture()`→`owner()`와 `packages/server/test/fixtures/read-provider.ts`의 `seedReadProvider(pg, owner, count)`를 재사용한다. count를125 이상으로 주면 페이지 후반을 검증할 수 있다. `seedTodayDispatch(pg,owner,data)`는 같은 상품들을 오늘 차수의 실제 원천/assignment로 묶는다. seed는 DB에만 쓰며 HTTP 응답을 대체하지 않는다. `readProviderHttp(pg)`는 기존 routeWebApi/OwnerApi를 임의 loopback 포트로 열고 `base/api/get/close`를 제공한다. 브라우저 인수자는 별도 Next 인스턴스의 기존 API 진입점에 fixture의 appUrl·manifestDigest를 주입하고 guarded OIDC 거래에서 생성한 owner.token을 so_session 쿠키로 설정한 뒤 실제 앱을 연다. 시험 프로세스가 살아 있는 동안만 DB를 쓰며 종료는 HTTP→fixture.close() 순서다. setup 관리자 연결을 앱에 전달하거나 합성 로그인 값을 산출물에 출력하지 않는다. 요청 query·세션·솔트·지문·원문은 일반 로그에 넣지 않는다.

## 실행 기록

통합 시험은 실제 HTTP 호출과 DB 원천 직접 관측을 함께 포함한다. 최종 공급자32건 중27건은 실제 HTTP를 호출하고5건은 같은 정상 인증/RLS의 DB 원천을 직접 대조한다.

| 실행 | 실제 결과 | 판정 |
| --- | --- | --- |
| [source-01](evidence/T277-88-source-01.log) | setup SQL의 UUID/text 동일 parameter 타입 충돌로 suite 실패, 검사2건 건너뜀 | 실패 원본 보존, 명시 cast로 교정 |
| [source-02](evidence/T277-88-source-02.log) | DB 원천2건 성공 | 당시 non-NULL 금액 가설의 역사 증거. R157로 폐기한 확인 금액 판정은 현재 결과에 승계하지 않음 |
| [http-source-03](evidence/T277-88-http-source-03.log) | DB/정상 HTTP3건 성공·실패0·건너뜀0 | R157 금액 미상·대시보드 정상/401/400 |
| [http-source-04](evidence/T277-88-http-source-04.log) |5건 성공·실패0·건너뜀0 | 위 경계+Q03 정확키 전체 그룹6개·실제 HTTP의 예외107건/표시100개 독립 집계 |
| [source-and-retention-01](evidence/T277-88-source-and-retention-01.log) |14건 성공·실패0·건너뜀0 | 현재 세션 회수/다른 seller·미수집·PG40001/40P01의3회 상한·typed 근거 합침·마이크로초 등록순서·salt/보존4건 |
| [salt-home-02](evidence/T277-88-salt-home-02.log) | 홈 현재 읽기1건 선택 실행 성공, 일반 목록7건 선택 제외 |125상품의 오늘 차수 회원/고정 이름·순서·임의 표시기간. 일반 목록은 DB99 대기로 실행하지 않은 국소 확인 |
| [salt-retention-03](evidence/T277-88-salt-retention-03.log) |4건 성공·실패0·건너뜀0 | home/SCR 독립 솔트·만료/변경범위·정리 후410/400·forget 물리 공동삭제·잠금 skip·web 정리 권한 거부 |
| [identity-retention-02](evidence/T277-88-identity-retention-02.log) |8건 성공·실패0·건너뜀0 | 외부 ID/이름/옵션 고정, 실제 writer 불일치 rollback·legacy503, 실제 parent 잠금/cleanup 경합과 새 MVCC 재인가 |
| [general-http-01](evidence/T277-88-general-http-01.log) |27건 성공·2건 실패·건너뜀0 | 가림 기한 위조 seed와 RLS가 숨긴 native CHECK DETAIL에 대한 잘못된 시험 전제를 발견 |
| [general-http-02](evidence/T277-88-general-http-02.log) |29건 성공·2건 실패·건너뜀0 | 신규 이행 최초 상태/버전 제약을 반영하고 salt 비교를 해당 시험 root로 제한 |
| [general-http-03](evidence/T277-88-general-http-03.log) |31건 성공·실패0·건너뜀0 | 일반 최초 집계·두 count 고정, 양방향 root400, native count CHECK23514/상세 있는 PG 오류 비노출, 일반 410/400/정리와 부분 SCR503 |
| [general-http-04](evidence/T277-88-general-http-04.log) |상품 snapshot13건 성공·실패0·건너뜀0 | 위 범위+일반 최초 업무 순번/새 root 변경, 명시/생략 기간·q/판매처/groupBy/정렬 변경400, 현재 세션 회수401 |
| [v2-final-01](evidence/T277-88-v2-final-01.log) | DB 적용·db:verify·schema/type·전체 migration·initial upgrade 성공 뒤 보관 하네스 진입 실패 | 기존 `/tmp/sellerorder-t27726-*` 안전 경로 조건을 실행기가 충족하지 못한 실패. DB 검증 스크립트는 그대로 두고 V2 전용 새 임시 경로를 맞췄다. 전체 V2 성공으로 판정하지 않음 |
| [v2-final-02 원본](evidence/T277-88-v2-final-02.json) · [표시 로그](evidence/T277-88-v2-final-02.log) | clean c72547c의 전수 명령35개 모두 exit0 | 단위192·통합76(이 공급자32건: 실제 HTTP27·DB 원천5 포함)·계약387·기존 Chromium smoke77건 성공, 실패0·건너뜀0. DB 적용/제약·schema/type·migration/initial·보관4경로·정적/보안·빌드·운영/runtime smoke·기획/CI 범위 검사 포함 |

초기 salt-home-01/retention-01은 homeSnapshot 단독 요청을 허용한 parser 빈칸을 발견하기 전 이력이다. 승인 HomeSnapshot parameter의 homeFilter 동반 조건을 parser/fixture에 반영했고 현재 판정에는 승계하지 않는다. retention-02/진단 실행은 실제 오늘 차수의 scheduled_at/delivered_at이 JS Date에서 밀리초로 잘려 DB guard23514가 난 실패 원본이다. writer를 INSERT SELECT로 바꿔 원천 시각을 DB 안에서 그대로 복사했고 등록순서도 native 마이크로초 비교를 보존했다. JSON에는 원 stdout/stderr, 표시 로그에는 줄 말미 공백만 정리한다.

R168의 실제 count CHECK는 app RLS에서 tuple DETAIL을 숨긴다. 제약 이름/SQLSTATE를 확인하고 같은 정상 인증 HTTP에서 상세를 가진 PostgreSQL23502 fault도 발생시켜 응답과 일반 로그가 payload를 복사하지 않음을 구분해 확인했다. DB 오류 메시지/DETAIL/SQL 인자는 판정과 로그에 쓰지 않는다.

전체 V2는 성공했다. [최종 소스 대조](evidence/T277-88-final-source-check.json)는 실행 시작의 소스 SHA256 전부와 종료 후 파일이 같고 DB 작성 트리 바이트도 보존됨을 확인한다. 이후 커밋은 이 실행 증거와 검증 문서만 추가한다. 최종 PR head와 같은 원격 CI7잡·공동 독립 DB/API/BE 인수는 아직 별도 조건이며, run headSha와 PR head가 같은지는 PR 본문/조정자 인수 기록에서 최종 대조한다. 기존 e2e-smoke는 T277-72의 최종 상품 Chromium 검증으로 확대하지 않는다.

중간 head7996917의 [CI 실행](https://github.com/tom783/sellerOrder/actions/runs/50369810597)은 계약 설명의 조사 차이로 contract386성공/1실패였다. 기존400/410 재동기화 의미를 유지하며 “같은 필터로 첫 페이지” 문구와 생성 주석을 맞춘 뒤 국소 계약387건 성공을 확인했다. 이 중간 head의 Chromium smoke77건 성공·실패0·건너뜀0은 기존 DB 없는 앱 오류/탐색 시험이며 실제 상품 브라우저 인수의 대체가 아니다.

핵심 가치 점검: 상품→판매 옵션→판매처 판매 구조를 유지하고, 미연결 판매를 독립 SCR-05 전체 집합으로 보존한다. 금액 미상을0으로 바꾸지 않고 차액을 이익이라 부르지 않는다. 별도 화면/동작 정책을 만들지 않는다.
