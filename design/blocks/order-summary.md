---
id: order-summary
name: 오늘 발주 요약
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-190
tokens: [color.bg.surface, color.text.primary, color.text.secondary, color.text.tertiary, color.text.link, color.action.primary-bg, color.action.primary-fg, border.width.default, border.color.subtle, space.related, space.group, space.group-detail, space.page, radius.control, radius.surface, size.layout.detail, size.control.button, size.control.button-mobile, size.control.touch-min, typography.title, typography.item, typography.item-strong, typography.label, typography.label-medium, typography.label-strong]
states: [기본, 펼침, 모두 보냄, 빈 값, 로딩, 오류, 보내는 중, 일부만 보내짐, 실패, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 오늘 발주 요약

이 문서는 2026-12-24 아침에 확정한 화면을 적은 것이다. 이름("보낼 발주"), 세는 방법, 접고 펴는 방법, 휴대폰에서 상품 내역이 열리는 자리가 바뀌는 중이라 새 화면(PC T236-147, 휴대폰 T236-148)이 확정되면 다시 쓴다. 그때까지 이 문서로 새로 만들지 않는다.

## 목적

판매자가 "오늘 발주"를 골랐을 때 아직 안 보낸 발주가 몇 건인지 먼저 보고, 그 자리에서 한 번에 보내게 한다. 빠진 주문과 그 까닭, 이미 보낸 발주도 이어서 확인한다. 이 카드가 없으면 상품 줄을 하나씩 열어 보아야 무엇이 아직 안 나갔는지 안다.

정책의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-01의 "고른 칸의 오른쪽과 빈 상태"다. 여기에는 보이는 모양과 화면의 움직임만 적는다.

## 쓰는 때

- 판매자 홈에서 [요약 띠](summary-band.md)의 "오늘 발주"를 골랐을 때. PC는 오른쪽 상세 자리, 휴대폰은 요약 띠와 상품 목록 사이

## 쓰지 않는 때

- 상품 하나의 오늘 발주 내역 → 상품 상세(블록 문서는 아직 없음). "이대로 보내기"도 두지 않는다
- 할 일이 0건일 때 가운데에 보이는 오늘 보낸 발주 기록 → [DESIGN.md](../../DESIGN.md) 결정표 G

## 구성

위에서 아래로 읽는 순서다.

| 순서 | 자리 | 무엇 | 꼭 있나 |
| --- | --- | --- | --- |
| 1 | 머리 | 왼쪽 "오늘 발주 요약"(`typography.label-medium`), 오른쪽 기준 시각(`typography.label`). 둘 다 `color.text.tertiary` | 예 |
| 2 | 제목 | "아직 안 보낸 발주 8건". `typography.title`, `color.text.primary` | 예 |
| 3 | 공급처 줄 | 첫 줄은 공급처 이름, 시각, 건수. 둘째 줄은 상품별 건수와 "빼기", "자세히". 공급처마다 하나 | 안 보낸 발주가 있을 때 |
| 4 | "이대로 보내기" | 주 버튼. 면 `color.action.primary-bg`, 글자 `color.action.primary-fg`와 `typography.item-strong`, 모서리 `radius.control` | 안 보낸 발주가 있을 때 |
| 5 | 빠진 주문 | 제목 "이번 발주에서 빠진 주문 3건" 아래에 상품 이름과 건수, 그 밑에 까닭. 상품마다 하나 | 빠진 주문이 있을 때 |
| 6 | 이미 보낸 발주 | "이미 보낸 발주 72건"과 "자세히"를 한 줄로 접어 둔다 | 보낸 발주가 있을 때 |

글자와 색은 아래와 같다.

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 공급처 이름, 모든 건수, 빠진 주문의 제목 | `typography.item-strong` | `color.text.primary` |
| 빠진 상품 이름 | `typography.item` | `color.text.primary` |
| 시각, 공급처의 상품별 건수, 빠진 까닭 | `typography.label` | `color.text.tertiary` |
| "이미 보낸 발주 72건" | `typography.label-strong` | `color.text.secondary` |
| "빼기", "자세히" | `typography.label-strong` | `color.text.link` |

간격과 크기는 아래와 같다. px로 적은 값은 쓰는 곳이 맞는 토큰이 아직 없는 값이다. 세로 간격은 글자 상자의 끝에서 잰다.

| 자리 | PC | 휴대폰 390 |
| --- | --- | --- |
| 면 | `color.bg.surface`. 폭 `size.layout.detail`, 왼쪽에 `border.width.default`·`border.color.subtle` 선 | `color.bg.surface`. 화면 양쪽에서 12px씩 들어간 카드, 모서리 `radius.surface` |
| 안쪽 여백 | 네 쪽 모두 `space.page` | 위아래 `space.group`, 좌우 `space.group-detail` |
| 큰 묶음 사이(보낼 발주, 빠진 주문, 이미 보낸 발주) | 32px | `space.group-detail` |
| 머리와 제목 사이 | 12px | 12px |
| 제목과 첫 공급처 사이 | `space.group` | `space.group` |
| 공급처의 첫 줄과 둘째 줄 사이 | 12px | 12px |
| 시각과 건수 사이 | 12px | 12px |
| 공급처를 나누는 선의 위와 아래 | 각각 16px | 각각 16px |
| 마지막 공급처의 선과 "이대로 보내기" 사이 | `space.group-detail` | `space.group` |
| "이대로 보내기" | 높이 `size.control.button`, 글자 좌우 20px, 왼쪽에 맞춤 | 높이 `size.control.button-mobile`, 카드 안쪽 폭을 모두 채움 |
| 빠진 주문의 제목과 첫 상품 사이 | 12px | 12px |
| 빠진 상품 이름과 까닭 사이 | 4px | 4px |
| 까닭과 그 아래 선 사이 | `space.related` | `space.related` |
| 빠진 상품의 선과 다음 상품 사이 | 12px | 12px |
| "빼기"를 누르는 자리 | 44×36px | 폭 44px, 높이 `size.control.touch-min` |
| "자세히"를 누르는 자리 | 52×36px | 폭 52px, 높이 `size.control.touch-min` |
| "빼기"와 "자세히"의 누르는 자리 사이 | 4px | 4px |
| 이미 보낸 발주 줄 높이 | 44px | `size.control.touch-min` |

- 선은 모두 `border.width.default`와 `border.color.subtle`이다. 공급처와 빠진 상품마다 아래에 하나씩 둔다
- "자세히" 글자의 오른쪽 끝은 건수의 오른쪽 끝과 맞춘다. 누르는 자리는 글자 왼쪽으로 넓힌다

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 안 보낸 발주가 있다. 구성의 여섯 자리를 순서대로 보이고, 이미 보낸 발주는 접혀 있다 |
| 펼침 | "이미 보낸 발주"의 "자세히"를 누른 뒤다. 카드 안에서 공급처, 실제로 보낸 시각, 건수 줄이 펼쳐진다. 펼친 줄의 간격과 다시 접는 모양은 확정 화면에 없어 아직 정하지 않음 |
| 모두 보냄 | 제목이 "오늘 보낼 발주를 모두 보냈어요"로 바뀐다. 공급처 줄, "빼기", "이대로 보내기"가 없어지고 빠진 주문과 이미 보낸 발주가 차례로 올라온다. 제목의 자리와 글자는 기본과 같다 |
| 빈 값 | 오늘 발주가 0건일 때다. 가운데 글자는 SERVICE_SPEC을 따르고, 이 카드의 모양은 아직 정하지 않음 |
| 로딩 | 모르는 건수를 0으로 보이지 않는다(결정표 G). 이 카드의 모양은 아직 정하지 않음 |
| 오류 | 오늘 발주를 확인하지 못했을 때다. 원칙은 결정표 G를 따르고, 이 카드의 모양은 아직 정하지 않음 |
| 보내는 중 | 주문·발주 흐름에서 따로 정한다 |
| 일부만 보내짐 | 주문·발주 흐름에서 따로 정한다 |
| 실패 | 주문·발주 흐름에서 따로 정한다 |
| 가리킴 | 아직 정하지 않음(부품을 만들 때 정함) |
| 초점 | 아직 정하지 않음(부품을 만들 때 정함) |
| 누름 | 아직 정하지 않음(부품을 만들 때 정함) |
| 비활성 | 아직 정하지 않음(결정표 G) |

사업자명 없이 나가는 예약 발주를 알리는 한 줄(SERVICE_SPEC "왼쪽 메뉴 위의 사업자명")은 확정 화면에 없다. 글은 [docs/COPY.md](../../docs/COPY.md)를 따르고, 자리와 모양은 T236-108에서 정함.

## 동작

보내기와 펼치기

- "이대로 보내기"는 카드에 하나만 있고, 안 보낸 발주를 한 번에 보낸다
- "빼기"와 "자세히"는 공급처마다 있다. "빼기"의 뜻은 SERVICE_SPEC을 따른다. 공급처의 "자세히"를 눌렀을 때 열리는 모양은 아직 정하지 않음
- "이미 보낸 발주"의 "자세히"는 다른 화면으로 가지 않고 카드 안에서 펼친다
- 시각은 보내기 전에는 예정 시각(오늘 16:00), 보낸 뒤에는 실제로 보낸 시각(오늘 14:25)이다. 펼친 줄과 상품의 오늘 발주 내역에 똑같이 쓴다. 판매처의 발송 마감 시각과는 다른 값이다

상품을 골랐을 때

| | PC | 휴대폰 |
| --- | --- | --- |
| 상품 줄을 누르면 | 오른쪽의 요약이 그 상품의 오늘 발주 내역으로 바뀐다 | 요약은 목록 위에 그대로 있고, 목록 아래에 내역이 열리며 그 자리로 내려간다 |
| "오늘 발주 요약 보기"를 누르면 | 오른쪽이 다시 요약으로 바뀐다 | 같은 화면의 요약 카드로 올라간다. 고른 상품은 그대로 남는다 |
| "목록으로"를 누르면 | 없음 | 같은 화면의 목록으로 올라간다. 고른 상품은 그대로 남는다 |

목록을 넘길 때

- PC에서 목록이 창보다 길면 요약 띠와 오른쪽은 창에 머물고 목록만 넘어간다. 오른쪽도 창보다 길면 오른쪽만 따로 넘긴다
- 휴대폰은 화면 전체가 한 번에 넘어간다. 요약 카드는 화면에 붙어 있지 않고 목록 위의 제자리에 있다
- PC 배치와 휴대폰 배치를 바꾸는 폭은 아직 정하지 않음(결정표 J)

## 접근성

- 휴대폰에서 "빼기", "자세히", "이대로 보내기"를 누르는 자리의 높이는 `size.control.touch-min` 이상이다
- 글자 대비는 `color.text.tertiary`, `color.text.link`, `color.action.primary-fg`의 대비 검사로 잰다
- "빼기"와 "자세히"가 여러 번 나온다. 화면 읽기 도구가 어느 공급처의 것인지 함께 읽어야 한다. 읽는 말은 아직 정하지 않음
- 키보드 순서와, 펼치거나 자리를 옮긴 뒤의 초점은 아직 정하지 않음

## 올바른 예

- PC, 안 보낸 발주 8건 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-190
- 휴대폰 390, 안 보낸 발주 8건 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-742
- PC, 상품을 골라 내역으로 바뀜 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-374
- 휴대폰 390, 상품을 골라도 요약이 남음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-886
- PC, 모두 보낸 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=605-218
- 휴대폰 390, 모두 보낸 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=605-509

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-24 첫 판. 오너가 확정한 여덟 장에서 옮김(F-024)
