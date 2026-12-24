# T277-134 병합판 연결 검증

기준: `origin/main` `83ada749f63393528af9cb05e6ce9f1c0e12e794`(T277-132 PR #239, T277-179 PR #241, T277-151 포함), 독립 구현 `a7ad5c4`, 병합 `614be79`. 로컬 Node 26.15.0·pnpm 12.29.0·격리 PostgreSQL 17.12. 원격 PR CI와 독립 검수는 별도다.

홈의 `today_dispatch` 상품 선택만 `HomeProductDispatch`로 연결하고 다른 홈 조건의 `ProductDetail` 및 T277-132의 할 일 표시줄 선택은 유지했다. 계약·생성 타입은 병합판으로 재생성하고 양쪽 추가 operation을 과거 wire 회귀 비교에서 각각 분리했다. 위키 원장 대기열 한 줄은 `wiki-flush`로 받았다.

- 합성 로그인·실제 Next 웹·실제 API·전용 PG로 보관 상품과 활성 상품의 발주 상세를 선택하고 각 요청의 HTTP 200을 확인했다([실행](evidence/T277-88-t277134-merged-web-03.log), [화면](evidence/T277-134-real-web.png)). 로컬 화면 캡처는 사용자 UX의 독립 검수가 아니다.
- 실제 웹 시험은 격리 PostgreSQL 17의 `DATABASE_URL`을 지정하고 `pnpm --filter @sellerorder/server test:real-web`으로 실행한다. 이 명령은 이전 `.next/standalone`을 재사용하지 않도록 먼저 웹을 빌드하고 시험한다.
- 같은 병합판에서 격리 PG·HTTP 9건을 통과했다([실행](evidence/T277-88-t277134-merged-01.log)). 상품별 500/501줄, 목록 주문 수 대조, 타 판매자·무인증·만료, 값 재조회와 미확인을 확인했다. 5,000상품과 대상 발주 한 줄의 실제 HTTP 174.65ms, 수량 SQL 0.115ms이며 [계획](evidence/T277-134-merged-perf.json)은 한 회의 로컬 합성 측정이다.
- 홈 표시줄과 선택·빈 결과·실패 등의 Chromium fixture 회귀 18건이 통과했다([결과](evidence/T277-134-home-regression.json)). 첫 회는 Next의 별도 alert가 추가로 잡혀 선택자가 모호해 실패했고([기록](evidence/T277-134-web-first-failed.json)) 해당 상태 영역으로 선택자를 좁힌 뒤 통과했다. fixture 회귀는 실서버 성공의 대체가 아니다.
- 기존 활성 상품 상세의 실서버 성공은 미검증이다. 병합 전 main `83ada74`의 격리 워크트리에서 동일 라우팅을 HTTP로 호출하면 `404 NOT_FOUND`이며, 변경판 실제 웹에서도 해당 활성 상품의 `GET /v1/products/{id}`가 `404 NOT_FOUND`이고 그 직후 같은 브라우저에서 신규 상세를 성공적으로 열었다. `getProduct` operation·`Product` schema·기존 상세 컴포넌트는 기준판과 같다. 기존 경로 서버 구현은 별도 T277-220이며 이 작업에서 대체하지 않았다. 기존 상세의 화면 성공은 fixture 회귀에서만 확인했다.
- 전체 계약 시험 579건, 전체 lint·typecheck, 생성 타입 검사와 웹 빌드가 로컬 통과했다.
- PR #252 최초 계약 CI는 OpenAPI flow 형식의 설명 문장에 쉼표를 따옴표 없이 넣어 잘못된 속성으로 해석되어 실패했다. 문자열을 따옴표로 감싼 뒤 동일 Redocly 명령을 로컬에서 통과했다. 이전 판 V2는 해당 오류가 발견된 뒤 서버 통합 시험 중 직접 중단했으며 전체 통과가 아니다([기록](evidence/T277-88-t277134-merged-v2-01.log)); 전용 DB는 종료했다.
- 수정 커밋 `4d851e9fdddefe71f037bec2acffa0324c90c73c`의 clean V2는 34명령 종료 0이다([명령·입력 지문](evidence/T277-88-t277134-merged-v2-02.json), [원 기록](evidence/T277-88-t277134-merged-v2-02.log)). 서버 통합은 241건 통과·1건 건너뜀이며, 건너뛴 것은 `HOME_BATCH_BASELINE=1`에서만 실행하는 이전 구현 기준 시험이다. 계약 579건과 브라우저 smoke 101건은 모두 통과했다. V2 뒤 추가한 커밋은 이 기록과 증거뿐이며 코드·계약·생성물은 V2 입력과 같다. 현재 PR head의 원격 CI와 독립 검수는 따로 확인한다.

핵심 가치: 상품과 판매 옵션을 기준으로 표시하고 공급처는 현재 표시값으로 제공한다. 타 판매자의 상품과 주문을 노출하지 않는다.
