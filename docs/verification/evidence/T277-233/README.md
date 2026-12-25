# T277-233 새 홈의 할 일 0건·확인 중·확인 못 함·판매 현황 · 앞뒤 증거

- 앞: `a563339`(origin/main, clean) · 뒤: `577b0ee`(clean). 빌드 id와 관찰 시각은 `before.source.json`·`after.source.json`과 그림마다 적힌 줄에 있다.
- 자료는 모두 합성이고 앞뒤가 같다(`tests/e2e/empty-states-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. 폭은 1440·1024·768·390·360·320이고 960 미만은 화면 전체다. 두 source.json의 `observations`에 모든 장면을 여섯 폭에서 잰 가로 넘침이 있다(모두 0). 여기에는 네 장면만 여섯 폭 그림을 두고 나머지는 1440과 390만 둔다.

| 장면 | 무엇 |
|---|---|
| zero · zero-plain · zero-two-times | 할 일 0건 · 보낸 것도 나갈 것도 없음 · 나가는 시각이 둘 |
| zero-dispatch-unread · zero-long | 0건인데 발주 기록을 읽지 못함 · 긴 이름과 큰 수 |
| cell | 고른 칸만 0건 |
| unread · unread-partial · unread-all | 홈 요약을 읽지 못함 · 할 일만 하나도 확인하지 못함 · 판매처와 판매 현황까지 읽지 못함 |
| checking | 확인 중 |
| dispatch-unread · dispatch-unread-all | 보낼 발주를 확인하지 못함: 그 칸 · 전체 칸(뒤만) |
| tasks-day | 할 일이 있는 날 |
| midnight | 23:59:30에 연 뒤 자정을 넘겼고 새로 읽은 답도 아직 어제. 오른쪽 위 확인 시각이 달라진다 |

- `focus-*.png`: 키보드로 옮긴 초점. `lint.json`: 장면별 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-233/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair   # focus-*는 빼고
node docs/verification/evidence/T277-233/lint.mjs /tmp/lint
```
