# sellerOrder 디자인 위키

화면을 만들거나 검수하거나 구현하기 전에 이 한 장을 먼저 읽는다. 지난 대화는 읽지 않는다. 120줄 안으로 둔다.

- 주인: 디자인 총괄 · 마지막 정리: 2026-12-17
- 지금 판은 함께 정하기 1~6회의 세 칸 뼈대·글자 B·아이콘과 글자 메뉴·시트론, 홈 가운데 제품 목록·첫 숫자 칸 흰 바탕이다. [색·글자 기준판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=418-65882) · [오너 원문 F-030~035](feedback.md) · [현재 좁은 화면 인계](../03_outputs/T236-86/개발-인계.md) · [홈 흰 면 토큰 인계](../03_outputs/T236-85/토큰-문서-인계.md)

## 읽는 순서

1. 이 문서 → 2. [정책](../DESIGN.md) → 3. 맡은 화면에 쓰이는 블록 문서 → 4. [색·치수·글자 토큰](base.tokens.json)
- 오너가 싫다고 한 것과 좋다고 한 것은 [피드백](feedback.md)과 공용 `design-charter`의 오너 취향 원장에 있다.
- 새 섹션은 Figma `23 디자인 · 새 기준` 페이지의 원점 가까이, 마지막 섹션 오른쪽 또는 아래 빈 곳에 배치하고 x·y가 30,000을 넘지 않게 한다(F-036).

## 지금 상태

- 12월 16일 확정: 왼쪽 메뉴·가운데 제품 목록·오른쪽 상세. 상세에서 가장 큰 글자는 제품명이다. 글자·메뉴·색 값은 `base.tokens.json`을 따른다. 원문 e5340과 답 e5351·e5366·e5380은 F-030~032에 말줄임 없이 기록했다.
- 홈 큰 숫자 세 칸 D와 발주서 양식 오른쪽 편집 칸 B는 12월 15일 확정했다(F-029). 12월 17일 홈 가운데 칸은 C 제품 목록(F-033), 첫 숫자 칸은 흰 바탕(F-034)으로 정했다. [이전 개발표](../03_outputs/T236-75/토큰-개발표.md)의 홈 글자·수치·그림자 값은 유지하고 첫 숫자 칸의 파란 그라디언트는 흰 면으로 바꾼다.
- 기준 이미지와 기반 굳히기 통과(2026-12-13): [A 홈의 블록 조립과 좁은 폭 검증](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=191-2126). 흐름 01 첫 발주 설정·흐름 02 정상 발주·흐름 03 취소 차단·흐름 04 예외 확인·흐름 05 반품·교환은 오너 통과(2026-12-13). 흐름 06 직접·SNS 주문도 오너 통과(F-027).
- 개발 인계(2026-12-13): 22 확정은 구조 점검 0·색·글자 변수 100%. 보충 상태 10장(업무 시간 경고·공급처 송장 건너뜀·발주 미룸·판매자 직접 처리·실행기 기기 5상태) 기획 대조 다름 0, 인계 문서 [03_outputs/T236-63/개발-인계.md](../03_outputs/T236-63/개발-인계.md). 브라우저 판매처 업무 시간은 2단계 참고로 21에만. 부품으로 안 바꾼 예외 30장·흐름 06 간격 예외는 [T236-60 인계](../03_outputs/T236-60/개발-인계.md)
- 통과한 흐름: 흐름 01 첫 발주 설정([r3](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=205-6292), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-8983)) · 흐름 02 정상 발주([r2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=216-12087) + [카톡 공유 r3](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=219-11567), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=228-6579)) · 흐름 03 취소 차단([r7](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=266-28314), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=269-4718)) · 흐름 04 예외 확인([r6](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=293-31800), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=296-11718), 흐름 03 홈은 r9로 바뀜) · 흐름 05 반품·교환([r6](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=320-1928), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=324-14395), 흐름 03·04 펼치는 줄도 카드·좌우 24로 교체) · 흐름 06 직접·SNS 주문([r3](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=345-4268), [22 디자인 확정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=350-7976))

## 색·글자·뼈대

- 색: 시트론 `color.action.primary-bg`는 주 버튼 채움에만 쓴다. 그 위 글자는 `color.action.primary-fg`, 메뉴 위치·고른 줄·누른 숫자 칸·거르기 띠(고른 상태)는 `color.bg.selected`와 `color.text.selected`다. 흰 메뉴의 기본 글자·아이콘은 `color.text.on-nav`. 흰 바탕 위 링크·포커스는 별도 진한 `color.text.link`·`color.focus.ring`이다. 시트론을 흰 바탕 위 글자·선·링크에 쓰지 않는다.
- 선택 면은 주 행동·메뉴 위치·고른 줄·누른 숫자 칸·거르기 띠(고른 상태). 고르지 않은 숫자 칸과 거르기 띠는 흰 면을 기본으로 한다(F-034).
- 글자: 상세 제품명 `typography.title.product`, 목록 이름 `typography.list-title`, 본문 `typography.body`, 보조 `typography.caption`. Figma 이름은 점을 슬래시로 바꾼 같은 경로다. 기존 `typography.title`은 `$root`에 보존하며 생성기의 호환 처리는 개발 이관 사항이다.
- 좁은 화면 A(F-035): `layout.menu-collapse-below` 미만에서 `layout.menu-collapsed-width`로 접는다. hover·외부 초점 진입 시 메뉴 전체를 `layout.menu-width`의 불투명 면으로 목록 위에 덮고 좌표를 유지한다. `motion.*`·`effect.menu-overlay`를 쓰고 Escape 뒤 새 진입 전까지 닫힘을 유지한다. 움직임 줄이기에서는 지연·전환 모두 0이다.
- 뼈대: 메뉴 폭 `layout.menu-width`, 메뉴 아이콘 `layout.menu-icon`, 메뉴 글자 `layout.menu-label`. 칸 사이 선은 `stroke.rule`·`color.line.subtle`이다. 마케팅·분석 메뉴는 기획대로 1단계에 숨긴다.
- 유지: `typography.metric-head` 등 홈 글자·수치·그림자 역할과 상태색은 바꾸지 않는다. `color.gradient.metric-start`와 전용 옅은 파랑 원색은 삭제했다. 기존 `color.gradient.metric-header`는 양 끝이 흰색인 호환 채우기로 남기며 선택 면을 참조하지 않는다.

## 파일

| 파일 | 무엇 | 누가 고치나 |
| --- | --- | --- |
| [base.tokens.json](base.tokens.json) | 색·간격·모서리·글자의 값과 쓰는 곳 | 웹디자이너 |
| [blocks/](blocks/) | 부품·블록·패턴의 사용 조건과 동작 | 만든 봇 |
| [map.json](map.json) | 블록과 Figma 컴포넌트, 코드 경로 대응 | 디자인 쪽은 웹디자이너, 코드 쪽은 풀스택 개발자 |
| [feedback.md](feedback.md) | 오너 피드백 원문과 반영한 곳 | 디자인 총괄 |

## 블록 목록

| 이름 | 종류 | 상태 | 쓰는 때 |
| --- | --- | --- | --- |
| [상품 색인 행](blocks/product-index-row.md) | 블록 | 후보 | 상품을 선택해 오른쪽 작업면을 열 때 |
| [업무 알림](blocks/work-notice.md) | 블록 | 실험 | 판매처에서 취소 요청을 확인하거나 멈춘 수집 연결을 점검할 때. |
| [발주 요약](blocks/purchase-summary.md) | 블록 | 후보 | 열린 차수가 있거나 상품 연결 준비를 살필 때. |
| [판매 현황 행](blocks/product-sales-row.md) | 블록 | 실험 | 상품별 판매 현황에서 상위 상품과 판매 금액을 훑을 때. |
| [금액 합계 행](blocks/amount-total.md) | 블록 | 실험 | 판매 목록이나 명세 아래에서 범위가 같은 항목의 합계를 읽을 때. |
| [설정 입력](blocks/setup-field.md) | 블록 | 후보 | 판매처 인증·공급처 설정·상품 옵션 편집에 쓴다. |
| [설정 실행](blocks/setup-action.md) | 부품 | 후보 | 폼 아래에서 현재 과업을 마칠 때 쓴다. |
| [상품 발주 준비 행](blocks/product-prep-row.md) | 블록 | 실험 | 판매 옵션의 SKU·공급처·스케줄을 비교할 때 쓴다. |
| [발주 준비 목록](blocks/product-prep-list.md) | 블록 | 실험 | 준비할 상품 목록과 공급처별 일괄 선택 범위를 볼 때 쓴다. |
| [하단 설정 실행 줄](blocks/setup-footer.md) | 블록 | 후보 | 연결 시험 후 수집, 공급처 추가, 선택한 상품 저장에 쓴다. |
| [상품 발주 준비 표 행](blocks/prep-table-row.md) | 블록 | 후보 | 발주 준비 표와 첫 발주 일정표의 본문에 쓴다. |
| [발주 준비 상품표](blocks/prep-table.md) | 블록 | 후보 | 공급처를 설정하기 전과 상품에 변경을 저장하기 직전에 쓴다. |
| [발주 명세 행](blocks/order-detail-row.md) | 블록 | 후보 | 상품 주문과 공급처 묶음을 열 단위로 비교할 때 |
| [펼치는 주문 줄](blocks/expandable-order-row.md) | 블록 | 후보 | 목록 안에서 한 주문의 안내·사진·처리를 열 때 |
| [종류별 할 일 줄](blocks/home-task-row.md) | 블록 | 후보 | 홈에서 상품별 할 일과 처리 기한을 볼 때. |
| [처리 상황 줄](blocks/processing-status-row.md) | 블록 | 후보 | 취소·반품·직접 주문의 집계와 처리 기록을 열 때. |

## 점검

`python3 -I ~/.claude/skills/design-charter/scripts/ds_check.py <이 폴더> --root <프로젝트 폴더>`(Codex는 ~/.agents/skills/…) — 흐름을 검수에 올리기 전과 티켓을 닫을 때 돌리고 결과 한 줄을 메모 카드·완료 기록에 적는다. Figma 감사는 흐름 섹션 id를 ROOT_ID로 넣어 잰다(글자 스타일 묶임 흐름 95% 이상, 22 확정 100%).
