# T277-232 보낼 발주 목록과 발주 요약(읽기) · 앞뒤 증거

- 앞: `a197930`(origin/main, #274 병합 뒤, clean) · 뒤: `9b52105`(clean). 빌드 id와 관찰 시각은 `*.source.json`과 그림마다 적힌 줄에 있다. 그 뒤의 커밋은 `docs/`만 바꾼다.
- 독립 검수에서 고친 네 장면(dispatch-recheck-new, dispatch-recheck-none, dispatch-list-error, dispatch-product-sent-unknown)만 앞이 검수받은 `bfc6b32`(clean, `before-reviewed.source.json`)다.
- 자료는 모두 합성이고 앞뒤가 같다(`tests/e2e/dispatch-fixture.ts`, 화면 속 시각은 2026-12-24 14:20). 실제 판매처나 공급처의 자료가 아니다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤.
  - 1440·1024·768·390·360·320
    - dispatch(보낼 발주를 고름), dispatch-product(상품의 발주 내역), dispatch-sent(모두 보냄), products(상품 목록), product-detail(상품 상세)
  - 1440·390
    - dispatch-checking(확인 중), dispatch-failed(확인 못 함, 읽은 발주 없음), dispatch-first-read(처음 읽는 중)
    - dispatch-stale(한 번 읽은 뒤 발주를 다시 읽지 못함), dispatch-stale-home(한 번 읽은 뒤 홈 요약을 다시 읽지 못함)
    - dispatch-partial(일부만 읽음), dispatch-partial-checking(일부를 읽고 나머지는 확인 중), dispatch-partial-list(상품 목록만 일부), dispatch-product-partial(고른 상품의 발주를 일부만 읽음)
    - dispatch-search-empty(검색 결과 없음), dispatch-partial-search(일부만 읽었고 검색 결과 없음), task-row(할 일 목록의 발주서 줄을 누름)
    - dispatch-recheck-new(다시 읽은 답이 확인 중이고 새로 읽은 발주가 있음), dispatch-recheck-none(확인 중이고 새로 읽은 발주가 없음)
    - dispatch-list-error(상품 목록을 읽지 못함), dispatch-product-sent-unknown(보낸 시각을 모름)
- products와 product-detail은 여섯 폭 모두 앞뒤 그림이 바이트까지 같다.
- 장면은 응답의 `taskCheckState`·`pendingDispatch`·줄을 바꿔 만들었다(`capture.mjs`의 `scenes`). dispatch-stale, dispatch-stale-home, dispatch-recheck-new, dispatch-recheck-none은 한 번 읽은 뒤 자료나 읽기 결과를 바꾸고 다른 칸을 다녀와 만들었다.
- 가로 넘침은 그림을 남기지 않은 폭까지 21장면을 여섯 폭에서 모두 쟀다(`after.source.json`의 `observations`).
- `focus-*.png`: 키보드로 옮긴 초점. focus-returned는 "발주 요약 보기"를 누른 뒤이고 초점은 "발주 요약" 이름에 있다(누를 수 있는 것이 아니라 테두리는 그리지 않는다). `lint.json`: 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다(함께 돌리면 정적 파일 복사가 겹친다). 서버는 빈 포트에 띄우고 스스로 내린다. 앞은 그 커밋을 빌드한 `.next`를 두고 이 브랜치의 도구로 `SOURCE_HEAD=<커밋>`을 붙여 찍었다. `ONLY=<장면,장면>`을 붙이면 그 장면만 찍는다.

```sh
E=docs/verification/evidence/T277-232
node $E/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node $E/focus.mjs /tmp/focus
node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint 'dispatch=/?homeFilter=today_dispatch' 'dispatch-product=/?homeFilter=today_dispatch&product=product-6'
SCENE=partial node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint 'dispatch-partial=/?homeFilter=today_dispatch'   # sent, failed, checking, partial-checking, list-error도 같다
SEARCH=수박 node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint 'dispatch-search-empty=/?homeFilter=today_dispatch'   # SCENE=partial을 붙이면 dispatch-partial-search
```
