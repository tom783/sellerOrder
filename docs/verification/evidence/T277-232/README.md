# T277-232 보낼 발주 목록과 발주 요약(읽기) · 앞뒤 증거

- 앞: `982e252`(origin/main, clean) · 뒤: `208ca4c`(clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다. `208ca4c` 뒤의 커밋은 이 폴더와 위키만 바꾼다.
- 자료는 모두 합성이고 앞뒤가 같다(`tests/e2e/dispatch-fixture.ts`, 화면 속 시각은 2026-12-24 14:20). 실제 판매처나 공급처의 자료가 아니다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤.
  - 1440·1024·768·390·360·320: dispatch(보낼 발주를 고름), dispatch-product(상품의 발주 내역), dispatch-sent(모두 보냄), products(상품 목록), product-detail(상품 상세)
  - 1440·390: dispatch-checking(확인 중), dispatch-failed(확인 못 함), dispatch-first-read(처음 읽는 중), dispatch-stale(한 번 읽은 뒤 다시 읽지 못함), task-row(할 일 목록의 발주서 줄을 누름)
- products와 product-detail은 여섯 폭 모두 앞뒤 그림이 바이트까지 같다.
- 확인 중과 확인 못 함은 응답의 `counts.pendingDispatch`를 바꾸고 보낼 발주 주소로 바로 열어 만들었다. dispatch-stale은 한 번 읽은 뒤 발주 읽기를 실패로 바꾸고 다른 칸을 다녀와 만들었다.
- `focus-*.png`: 키보드로 옮긴 초점. `lint.json`: 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다(함께 돌리면 정적 파일 복사가 겹친다). 서버는 빈 포트에 띄우고 스스로 내린다. 앞은 `982e252`를 빌드한 `.next`를 옮겨 놓고 `SOURCE_HEAD=982e252`를 붙여 찍었다.

```sh
E=docs/verification/evidence/T277-232
node $E/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node $E/focus.mjs /tmp/focus
node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint 'dispatch=/?homeFilter=today_dispatch' 'dispatch-product=/?homeFilter=today_dispatch&product=product-6'
SCENE=sent node $E/serve.mjs -- bash $E/lint.sh {url} /tmp/lint 'dispatch-sent=/?homeFilter=today_dispatch'   # failed, checking도 같다
```
