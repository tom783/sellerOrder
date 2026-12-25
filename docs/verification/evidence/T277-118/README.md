# T277-118 새 디자인 토큰 적용 · 앞뒤 증거

- 앞: `d25b905`(origin/main, clean) · 뒤: `33bfe76`(clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다.
- 자료는 모두 합성이고 앞뒤가 같다. 폭은 1440·1024·768·390·360·320, 초점 장면은 1440만 찍었다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. `lint.json`: 화면 검사 결과의 앞뒤.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-118/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node docs/verification/evidence/T277-118/serve.mjs -- bash docs/verification/evidence/T277-118/lint.sh {url} /tmp/lint
```
