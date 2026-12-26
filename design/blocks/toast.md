---
id: toast
name: 잠깐 뜨는 알림
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50750
tokens: [color.bg.surface, radius.tile, shadow.overlay, size.icon.sm, color.status.ok, typography.label-medium, color.text.primary, space.related, motion.duration.change]
states: [떠 있음, 두 줄, 가리킴, 사라짐]
code: 없음
owner: 웹디자이너
---

# 잠깐 뜨는 알림

## 목적

저장이 끝나 화면이 이미 바뀐 뒤, 무엇이 어떻게 바뀌었는지 한두 문장으로 알린다. 이 블록이 없으면 판매자가 바뀐 화면에서 주문이 언제 나가는지 스스로 찾아야 한다.

글의 원본은 [COPY](../../docs/COPY.md)의 "상품의 공급처를 바꿈" 아래 "바꾼 뒤"와 "상품의 공급처를 처음 정함"이다. 오너가 [상품의 발주 설정과 공급처 바꾸기](product-dispatch.md)와 함께 확정했다(F-055).

## 쓰는 때

- 저장이 끝나 앞 화면으로 돌아왔고, 판매자가 더 할 일 없이 결과만 알면 될 때. 지금은 공급처를 바꾼 뒤와 처음 정한 뒤에 쓴다

## 쓰지 않는 때

- 저장하지 못했거나 지금 할 수 없을 때 → 버튼 위의 알리는 글. 고친 값과 다시 누를 버튼이 그 자리에 있어야 한다([저장하지 못함](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54494) · [보내는 중](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54094))
- 판매자가 정해야 할 것이 있을 때 → 그 묶음의 주 버튼. 알림에는 누를 것을 두지 않는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-50710))
- 화면에 남아 있어야 하는 사실 → 화면의 글. 알림이 말한 것이라도 멈춘 주문 수처럼 나중에 다시 봐야 하는 것은 묶음에도 남긴다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51979))
- 앱 안의 새 소식이나 휴대폰 긴급 알림 → 이 블록이 아니다

## 구성

| 자리 | 무엇 | PC | 휴대폰 |
| --- | --- | --- | --- |
| 놓이는 자리 | 내용 위에 떠 있다 | 오른쪽 상세 칸 안의 맨 아래. 좌우 16px, 아래 8px 떨어진다 | 화면의 맨 아래. 좌우와 아래 12px 떨어진다 |
| 면 | `color.bg.surface`, 모서리 `radius.tile`, 그림자 `shadow.overlay`. 안쪽 위아래 12px, 좌우 16px | 한 줄이면 높이 44px | 두 줄이면 높이 64px |
| 아이콘 | circle-check `size.icon.sm`, `color.status.ok`. 글이 두 줄이면 첫 줄에 맞춘다 | 같음 | 같음 |
| 글 | `typography.label-medium`, `color.text.primary`. 아이콘과 `space.related` | 같음 | 같음 |

- 버튼, 링크, 닫기를 두지 않는다
- 날짜와 요일과 시각은 한 덩어리로 줄을 바꾼다. 규칙은 [상품의 발주 설정과 공급처 바꾸기](product-dispatch.md)의 "줄을 바꾸는 규칙"과 같다

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 떠 있음 | 약 6초 동안 떠 있다 |
| 두 줄 | 한 줄에 들어가지 않으면 줄을 바꾸고 높이가 늘어난다. 글을 줄이지 않는다([좁은 창](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-55623)) |
| 가리킴 | 모습은 그대로이고 시간이 멈춘다. 벗어나면 남은 시간만큼 더 떠 있다 |
| 사라짐 | 시간이 다 되면 저절로 없어진다 |

누르는 것이 아니므로 누름, 초점, 비활성이 없다([상태 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-56786)).

## 동작

- 바뀐 화면이 보인 뒤에 뜬다. 화면을 다시 열거나 다른 곳에서 돌아왔을 때는 다시 뜨지 않는다
- 떠 있는 동안 본문 끝에 여백을 더해, 끝까지 넘기면 알림에 가린 줄이 보이게 한다. PC는 알림의 높이에 8px을 더한 만큼, 휴대폰은 알림의 높이만큼이다
- 사라지면 여백도 없앤다. 끝까지 넘겨 둔 상태였으면 내용이 그만큼 내려가므로 `motion.duration.change` 동안 함께 움직인다. 움직임 줄이기를 켰으면 바로 바뀐다
- 알림이 나타나고 사라질 때의 움직임과, 떠 있는 동안 새 알림이 생겼을 때는 아직 정하지 않음

## 접근성

- `role=status`로 알린다. 화면 읽기 도구가 읽던 것을 끊지 않는다
- 초점을 받지 않고, 떠도 초점이 움직이지 않는다
- 됐다는 것을 체크 표시의 색만으로 알리지 않는다. 글이 늘 함께 있다
- 놓쳐도 되는 내용만 담는다. 바뀐 값은 화면에 남아 있다

## 올바른 예

- PC, 공급처를 바꾼 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50750
- PC, 알림이 떠 있는 동안의 전체 길이 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51054
- PC, 새 공급처에 다음 발주가 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-50710
- PC, 다음 발주가 나뉨 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51771
- 휴대폰 390, 공급처를 바꾼 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50471
- 휴대폰 390, 새 공급처에 다음 발주가 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51979
- 휴대폰 390, 다음 발주가 나뉨 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-53095

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-26 첫 판. 오너가 확정한 공급처 바꾸기의 알림에서 옮김(F-055)
