# T277-275 누르는 것의 가리킴·누름·초점·못 누름 · 증거

- 자료는 모두 합성이다(`tests/e2e`의 고정 자료, 지금은 2026-12-24 14:20). 실제 서버 자료로는 보지 않았다.
- 찍은 커밋과 빌드 id는 `source.json`에 있다. 그 빌드 뒤의 커밋은 이 폴더와 위키만 바꿨다.

| 파일 | 무엇 |
|---|---|
| `states-1440.png` | 줄마다 누르는 것 하나, 칸마다 기본·가리킴·누름·초점·못 누름. [상태 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1229-50384)과 나란히 본다. 스위치와 상세의 입력 칸은 아직 쓰는 화면이 없어 부품만 띄워 찍었다 |
| `<장면>-<폭>.png` | 장면 열넷을 1440·1024·768·390·360·320에서 끝까지 찍은 것. 장면은 `scenes.mjs`에 있다 |
| `source.json` | 장면과 폭마다 잰 가로 넘침. 모두 0 |
| `compare.json` | 고치기 전(4c22f008) 빌드와 지금 빌드의 그림 비교. 요약 칸 네 개의 기본·가리킴·누름·초점(1440·390, 32개)은 계산값이 모두 같다. 그림은 29개가 같고 세 개는 1픽셀이 색 값 1만큼 다르다(아래의 잡음 범위) |
| `rest.json` | 같은 두 빌드를 52장면 × 여섯 폭에서 견준 것. 가만히 둔 화면에서 글의 자리·굵기·색, 보이는 면과 테두리, 누르는 높이가 달라진 곳을 모두 적는다. 글자 버튼 222개의 면이 글 양옆으로 8인지도 잰다(`textButtons.wrong`이 비면 모두 맞음) |
| `before-fix.txt` | 검수에서 나온 두 곳("‹ 상품"의 면, 검색 칸의 초점 선)을 고치지 않은 빌드에서 시험 둘이 실패한 기록 |
| `compare-self.json` | 고치기 전 빌드끼리 비교한 잡음. 글자 가장자리의 몇 픽셀은 같은 빌드에서도 달라진다(최대 19픽셀) |
| `lint.json` | 장면별 화면 검사 결과(1440, `--work`) |

- 다른 작업과 함께 돌려 기계가 바쁠 때 한 번, 390 요약 칸의 그림 일곱 개가 계산값은 같은데 다르게 나왔다. 그때는 픽셀 수를 재지 않았다. 재는 것을 넣고 따로 돌린 두 번은 모두 같았다.

## 다시 만드는 법

Node 26에서 production으로 빌드한 뒤 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-275/capture.mjs /tmp/shots
node docs/verification/evidence/T277-275/states.mjs /tmp/shots
node docs/verification/evidence/T277-275/compare.mjs <고치기 전 커밋의 apps/web/.next/standalone, static 포함> /tmp/compare
node docs/verification/evidence/T277-275/rest.mjs <같은 폴더> /tmp/rest
SCENES=../T277-275/scenes.mjs node docs/verification/evidence/T277-257/lint.mjs /tmp/lint
```
