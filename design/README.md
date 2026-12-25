# sellerOrder 디자인 위키

화면을 만들거나 검수하거나 구현하기 전에 이 한 장을 먼저 읽는다. 지난 대화는 읽지 않는다. 120줄 안으로 둔다.

- 주인: 디자인 총괄 · 마지막 정리: 2026-12-25
- 지금 판: 판매자 홈 v2 · 확정

## 읽는 순서

1. 이 문서 → 2. [정책](../DESIGN.md)(결정표: 왜 이 디자인인가) → 3. 맡은 화면에 쓰이는 블록 문서 → 4. 값이 필요하면 [토큰](base.tokens.json)
- 오너가 싫다고 한 것과 좋다고 한 것은 [피드백](feedback.md)과 공용 `design-charter`의 오너 취향 원장에 있다.

## 지금 상태

- 결정표: 확정 13 · 미정 0 · [DESIGN.md](../DESIGN.md)
- 화면 개발을 시작한다. 결정표 열세 줄과 홈이 모두 확정되어 오너가 둔 조건(F-028)이 채워졌다(F-042). 자리를 비운 동안 카드(F-039)는 홈보다 나중에 붙어도 된다
- 확정: 판매자 홈 v2 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1190) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-50048)(오너 2026-12-24, F-042)
- 확정: 홈에서 할 일을 눌렀을 때의 상세 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50156) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50164)(오너 2026-12-25, F-043)
- 이전 판, 쓰지 않음: 판매자 홈 v1 열두 장([네 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-110) · [여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-189)). 확정하지 않았던 할 일 0건·확인 중·확인 못 함 [여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=613-11848)은 v2가 대신한다
- 만드는 중: 발주 시각과 쉬는 날(F-038·F-040·F-041·F-044). 오너가 [휴대폰 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=978-1032)의 방향은 좋다고 했고, 공휴일을 고르는 두 안을 오너에게 묻고 있다

## 파일

| 파일 | 무엇 | 누가 고치나 |
| --- | --- | --- |
| [base.tokens.json](base.tokens.json) | 색·간격·모서리·글자·선·그림자·크기의 값과 쓰는 곳. **값은 여기에만** | 웹디자이너(디자인 총괄 사전 검토) |
| [blocks/](blocks/) | 부품·블록·패턴 문서(표준 양식) | 만든 봇 |
| [map.json](map.json) | 블록 ↔ Figma ↔ 코드 경로 | 디자인 쪽은 웹디자이너, 코드 쪽은 풀스택 개발자 |
| [feedback.md](feedback.md) | 오너 피드백 원문과 반영한 곳 | 디자인 총괄 |

- Figma 변수 이름은 아직 토큰 경로와 다르다. 진행 중인 화면이 끝난 뒤 웹디자이너가 토큰 경로에 맞춘다.

## 블록 목록

| 이름 | 종류 | 상태 | 쓰는 때 한 줄 | 문서 |
| --- | --- | --- | --- | --- |
| 요약 띠 | 블록 | 후보 | 홈 맨 위에서 할 일과 보낼 발주의 수를 보고 목록을 거를 때 | [summary-band](blocks/summary-band.md) |
| 사업자 칸 | 블록 | 후보 | 왼쪽 메뉴 맨 위에 판매자의 사업자명을 보일 때 | [business-name](blocks/business-name.md) |
| 발주 요약 | 블록 | 후보 | 홈에서 보낼 발주를 확인하고 한 번에 보낼 때 | [order-summary](blocks/order-summary.md) |
| 할 일 상세 | 블록 | 후보 | 홈에서 할 일을 눌러 까닭을 보고 그 자리에서 처리할 때 | [task-detail](blocks/task-detail.md) |

## 점검

`python3 -I ~/.claude/skills/design-charter/scripts/ds_check.py design --root .` — 흐름을 검수에 올리기 전과 티켓을 닫을 때 저장소 맨 위 폴더에서 돌리고, 결과 한 줄을 메모 카드와 완료 기록에 적는다.
