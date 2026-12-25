# T277-233 새 홈의 할 일 0건·확인 중·확인 못 함·판매 현황 · 앞뒤 증거

- 앞: `a563339`(origin/main, clean) · 뒤: `5c824b5`(clean, 최신 main `a66982a`를 합친 것). 그림마다 적힌 줄에 커밋, 빌드 id, 관찰 시각이 있다.
- 독립 검수에서 고친 `390dc25`(빌드 `8QdU5WpqAnHdJZLebR_3M`)에서 모든 장면을 다시 찍어 앞서 찍은 것과 픽셀로 견주었다. 전에 있던 장면은 같아서(초점 그림 둘의 모서리 픽셀 여섯 이하만 다름) 그림을 바꾸지 않았다. 새 장면은 상품을 일부만 읽은 둘(`sales-part`·`sales-part-few`)이고 그 앞은 검수 때의 앱 `c28a2a0`(빌드 `5mVnXQqs9Y3jLMYsgb4iY`)이다. `after.source.json`과 `lint.json`은 `390dc25`의 것이다.
- 자료는 모두 합성이고 앞뒤가 같다(`tests/e2e/empty-states-data.ts`, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- `<장면>-<폭>.png`: 왼쪽이 앞, 오른쪽이 뒤. 폭은 1440·1024·768·390·360·320이고 960 미만은 화면 전체다. 두 source.json의 `observations`에 모든 장면을 여섯 폭에서 잰 가로 넘침이 있다(모두 0). 여기에는 확정 화면의 세 장면(zero·unread·checking)과 기획 답 R414·R431로 바뀐 여덟 장면(zero-dispatch-*·zero-status-unread·zero-shops·zero-empty·zero-long·sales-part·sales-part-few)만 여섯 폭 그림을 두고, 나머지는 1440과 390만 둔다.

| 장면 | 무엇 |
|---|---|
| zero · zero-plain · zero-two-times | 할 일 0건 · 보낸 것도 나갈 것도 없음 · 나가는 시각이 둘 |
| zero-dispatch-unread · zero-dispatch-part | 0건인데 오늘 보낸 발주를 하나도 못 읽음 · 일부만 읽음 |
| zero-status-unread | 0건인데 판매처 상태와 판매 현황을 읽지 못함 |
| zero-shops | 판매처의 상태 일곱 가지(미연결과 해제됨은 줄이 없음), 다 모이지 않은 값과 최근이 아닌 값 |
| zero-empty · zero-long | 연결한 판매처와 상품이 없음 · 긴 이름과 큰 수, 가장 긴 판매처 줄 |
| sales-part · sales-part-few | 0건인데 상품을 스무 개만 읽음 · 하나도 확인 못 한 날 네 개만 읽음. 첫 상품은 파는 판매처가 없다고 확인됐고 둘째는 모름. 휴대폰에서 여섯 개만 보이는 동안에는 줄이 없다 |
| cell | 고른 칸만 0건 |
| unread · unread-partial · unread-all | 홈 요약을 읽지 못함 · 할 일만 하나도 확인하지 못함 · 판매처와 판매 현황까지 읽지 못함 |
| checking | 확인 중 |
| dispatch-unread · dispatch-unread-all | 보낼 발주를 확인하지 못함: 그 칸 · 전체 칸 |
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
