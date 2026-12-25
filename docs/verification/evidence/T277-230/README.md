# T277-230 새 홈 가운데 목록 · 앞뒤 증거

- 앞: `8db71b9`(origin/main, clean) · 뒤: `78390d3`(clean). 빌드 id와 관찰 시각은 `*.source.json`에 있다. 그 뒤의 커밋은 `docs/`만 바꾼다.
- 뒤의 26장면은 `78390d3`에서 모두 다시 찍었다. 검수 지적으로 바뀐 장면(loading 여섯 폭, row-default, row-gone, search-cells)만 새 그림으로 바꿨고, 나머지는 `3456de7`에서 찍은 그림 그대로다. 두 번 찍은 그림의 차이는 모서리의 점 42개 이하, 밝기 2단계 이하였다.
- 자료는 모두 합성이다(`tests/e2e/task-list-data.ts`, 화면 속 시각은 2026-12-24 14:20). 실제 판매처나 공급처의 자료가 아니다.
- 왼쪽이 앞이고 오른쪽이 뒤인 그림(1440·1024·768·390·360·320)
  - old-badge: 지금 서버가 주는 줄(배지와 공급처 할 일이 없음). 병합한 날 판매자가 볼 화면이다.
  - list: 새 서버(T277-228)가 줄 줄. 앞의 웹은 새 필드가 오면 목록을 통째로 읽지 못한다.
  - products, product-detail: 여섯 폭 모두 앞뒤 그림이 바이트까지 같다.
- 뒤만 있는 그림
  - 1440·1024·768·390·360·320: many(보낼 발주 12장이라 접힘), long(긴 이름), loading(처음 읽는 중)
  - 1440·390: many-open(접힌 발주를 폄), urgent(먼저 확인할 일), remaining(남은 할 일), unrelated(상품과 무관한 할 일), search(검색), search-empty(검색 결과 없음), partial(다 확인하지 못함), partial-checking(나머지는 확인 중), partial-search(다 확인하지 못했고 검색 결과 없음), failed(읽지 못함), expired(새로 읽은 기준이 또 만료됨), row-batch(발주서 줄을 누름), row-future(발송 기한을 넘기는 줄이 내일 이후 발주서를 엶), row-order(할 일이 여럿인 상품에서 누른 줄의 일이 먼저 펴짐), batch-missing(주소의 발주서가 발주 요약에 없음)
  - 1440: nothing-opens(홈 안에서 열 줄이 없어 오른쪽을 비움), row-default(줄을 적지 않은 주소 `/?product=product-3`), row-gone(없어진 줄을 적은 주소 `&row=stock_claim`), search-cells(검색 결과가 없는 채로 남은 할 일에 갔다가 전체 할 일로 돌아옴)
- `focus-*.png`: 키보드로 옮긴 초점. focus-unfold는 Enter로 편 뒤다. `lint.json`: 화면 검사 결과(FAIL 0, 예외 1). `78390d3`에서 loading, checking, many, urgent, search를 다시 검사해 같은 결과였다. 예외는 접힌 줄의 꺾쇠(F10)로, 확정 화면 663:1454에 있는 펼침 표시다.
- 가로 넘침은 그림을 남기지 않은 폭까지 26장면을 여섯 폭에서 모두 쟀다(`after.source.json`의 `observations`, 156개 모두 0).
- 확정 화면은 Figma를 열지 않고 같은 프레임의 PNG(T236-160·T236-159·T236-142·T236-176)와 견줬다. loading은 782:7233과 견줬다.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다(함께 돌리면 정적 파일 복사가 겹친다). 서버는 빈 포트에 띄우고 스스로 내린다. 앞은 그 커밋을 빌드한 `.next`를 두고 이 브랜치의 도구로 `SOURCE_HEAD=<커밋> ONLY=list,old-badge,products,product-detail`을 붙여 찍었다.

```sh
E=docs/verification/evidence/T277-230
node $E/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair   # /tmp/after에는 앞에도 있는 장면만 둔다
node $E/focus.mjs /tmp/focus
SCENE=many node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint home=/ 'urgent=/?homeFilter=urgent'   # partial, checking, failed, loading, long도 같다
SEARCH=수박 node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint search=/
```
