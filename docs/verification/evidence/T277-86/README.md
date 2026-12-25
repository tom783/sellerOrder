# T277-86 새 홈 요약 띠 · 앞뒤 증거

- 앞: `982e252`(origin/main, clean) · 뒤: `792b227`(clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다. `792b227` 뒤의 커밋은 이 폴더만 바꾼다.
- 자료는 모두 합성이고 앞뒤가 같다. 건수는 확정 화면(T236-159·160)과 같게 맞췄다. 폭은 1440·1024·768·390·360·320이다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤.
  - 여섯 폭: home(전체 할 일), urgent(먼저 확인할 일), partial(할 일을 다 확인하지 못함), search-empty(검색에 맞는 것이 없음), long(네 자리 건수)
  - 1440·390: dispatch(보낼 발주), remaining(남은 할 일), dispatch-unread(보낼 발주를 확인하지 못함), search-partial(다 확인하지 못한 채 검색), zero(0건), loading(읽는 중), failed(요약을 읽지 못함)
- `*.source.json`에는 열두 장면 × 여섯 폭의 칸·글자 위치, 머리 줄 가운데 이름의 위치, 가로 넘침이 있다. `lint.json`은 화면 검사 결과다.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-86/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node docs/verification/evidence/T277-118/serve.mjs -- bash docs/verification/evidence/T277-86/lint.sh {url} /tmp/lint
```
