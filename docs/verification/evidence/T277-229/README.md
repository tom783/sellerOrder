# T277-229 새 홈 셸 · 앞뒤 증거

- 앞: `4decf81`(origin/main, clean) · 뒤: `d5ac3e2`(clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다. `d5ac3e2` 뒤의 커밋은 이 폴더와 위키만 바꾼다.
- 자료는 모두 합성이고 앞뒤가 같다. 폭은 1440·1024·768·390·360·320이다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. 장면은 home(홈), home-product(홈에서 상품을 고름), products(상품 목록), product-detail(상품 상세), orders(주문함), settings(판매처 연결), menu(발주 차수에서 메뉴를 연 모습).
- `focus-*.png`: 키보드로 옮긴 초점. `lint.json`: 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-229/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node docs/verification/evidence/T277-229/focus.mjs /tmp/focus
node docs/verification/evidence/T277-118/serve.mjs -- bash docs/verification/evidence/T277-229/lint.sh {url} /tmp/lint
```
