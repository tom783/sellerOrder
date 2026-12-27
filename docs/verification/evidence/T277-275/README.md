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

## 다시 확인하기(두 번째 PR) · `recheck/`

| 파일 | 무엇 |
|---|---|
| `recheck/<장면>-<폭>.png` | 장면 열셋을 여섯 폭에서 끝까지 찍은 것(아래 표) |
| `recheck/source.json` | 찍은 커밋과 빌드 id, 장면과 폭마다 잰 가로 넘침(모두 0) |
| `recheck/lint.json` | 장면별 화면 검사 결과(1440, `--work`). 눌러서 만드는 장면 셋과 답이 끝내 오지 않는 `checking`은 검사가 볼 수 없어 뺐다(`lint-scenes.mjs`) |
| `recheck/before-fix.txt` | 고치기 전 코드에서 "목록이 늦으면 할 일이 없다고 하지 않는다" 시험 셋이 실패한 기록 |
| `recheck/before-fix-2.txt` | 검수 뒤에 더한 시험 열아홉이 고치기 전 코드에서 실패한 기록 |
| `recheck/mutations.txt` | 고친 코드를 열여섯 가지로 하나씩 망가뜨려 시험이 잡는지 본 결과. 모두 잡음 |
| `recheck/titles.json` | 가운데 제목의 높이와 세로로 넘기는 길이를 고치기 전후로 잰 것(창 높이 900, 휴대폰 844). 쌓는 폭(768부터 320)은 그림도 견줌. 24장 가운데 `checking` 768 한 장만 픽셀 5개가 색 값 1만큼 다르고(같은 빌드에서도 생기는 잡음) 나머지는 같다 |

| 장면 | 무엇 |
|---|---|
| `zero` `checking` `unread` `stale-zero` `unknown-row` | 가운데 제목의 네 상태(다 확인하지 못함은 줄이 없을 때와 있을 때). 1440·1024에서 제목이 흰 면의 위 끝에서 28 아래 |
| `partial-rows` | 제목 위에 상품과 무관한 할 일 줄이 있어 자리가 전과 같음 |
| `late-list` `late-checking` `late-search` | 새 요약이 먼저 오고 목록이 늦음: 1건, 확인 중, "참외"를 찾은 채 |
| `stale-zero-unread` | 다시 확인하기가 넷 |
| `record-automatic` | 저절로 나갈 발주만 읽지 못함. 달라진 것은 읽어 주는 이름뿐이다 |
| `waiting` `detail-partial` | 429로 기다림, 열어 둔 할 일을 다 읽지 못함 |

읽어 주는 말은 그림에 나오지 않는다. `tests/e2e/home-recheck.spec.ts`가 화면의 알림 자리에 새로 생긴 글을 기록해 잰다(실제 화면 읽기 프로그램은 아니다).

## 다시 만드는 법

Node 26에서 production으로 빌드한 뒤 돌린다. 서버는 빈 포트에 띄우고 스스로 내린다.

```sh
node docs/verification/evidence/T277-275/capture.mjs /tmp/shots
node docs/verification/evidence/T277-275/states.mjs /tmp/shots
node docs/verification/evidence/T277-275/compare.mjs <고치기 전 커밋의 apps/web/.next/standalone, static 포함> /tmp/compare
node docs/verification/evidence/T277-275/rest.mjs <같은 폴더> /tmp/rest
SCENES=../T277-275/scenes.mjs node docs/verification/evidence/T277-257/lint.mjs /tmp/lint
# 다시 확인하기의 장면
node docs/verification/evidence/T277-275/capture.mjs /tmp/recheck docs/verification/evidence/T277-275/recheck/scenes.mjs
node docs/verification/evidence/T277-275/recheck/titles.mjs <고치기 전 커밋의 standalone 폴더> /tmp/titles.json
SCENES=../T277-275/recheck/lint-scenes.mjs node docs/verification/evidence/T277-257/lint.mjs /tmp/recheck-lint
```
