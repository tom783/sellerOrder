# T277-305 할 일이 0건이지만 최근 값이 아닌 홈 · 앞뒤 증거

- 앞: `9e11d7aa`(origin/main, clean, 빌드 `SlLZL_wXuHOUyWu7QRR33`) · 뒤: `b6c2f4c4`(clean, 빌드 `NTvRHrTF8B3Ckd1YYCWPJ`, 최신 main `815592d8`을 합친 것). 그림마다 적힌 줄에 커밋, 빌드 id, 관찰 시각이 있다.
- 자료는 모두 합성이고 앞뒤가 같다(`scenes.mjs`와 `tests/e2e/empty-states-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. 960 미만은 화면 전체다. `stale-zero`는 여섯 폭(1440·1024·768·390·360·320), 나머지는 1440과 390(검색은 768도)만 둔다. 두 source.json의 `observations`에 모든 장면을 여섯 폭에서 잰 가로 넘침이 있다(모두 0).

| 장면 | 무엇 |
|---|---|
| stale-zero | 할 일이 0건이고 최근 값이 아님. 저절로 나갈 발주와 오늘 보낸 발주가 있음. 첫 상품은 파는 판매처를 모르고 둘째는 없다고 확인됨 |
| stale-zero-plain | 같은 날, 저절로 나갈 발주도 오늘 보낸 발주도 없음 |
| stale-zero-search | 같은 날, 맞는 상품이 없는 검색 |
| stale-zero-record | 같은 날, 오늘 보낸 발주를 일부만 읽음 |
| stale-zero-dispatch-unread | 같은 날, 발주도 확인하지 못함 |
| stale-tasks | 최근 값이 아니지만 할 일이 2건(앞뒤가 같아야 함) |
| zero | 0건이고 최근 값(좁은 자리의 "파는 판매처 정보 없음" 말고는 앞뒤가 같아야 함) |

- `lint.json`: 장면별 화면 검사 결과.

## 다시 만드는 법

Node 26에서 보고 싶은 커밋을 production으로 빌드한 뒤 차례로 돌린다. 찍고 검사하는 스크립트는 T277-233의 것을 쓰고 장면만 바꾼다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
export SCENES=docs/verification/evidence/T277-305/scenes.mjs
node docs/verification/evidence/T277-233/capture.mjs 뒤 /tmp/after
node docs/verification/evidence/T277-118/pair.mjs /tmp/before /tmp/after /tmp/pair
node docs/verification/evidence/T277-233/lint.mjs /tmp/lint
```
