---
id: business-name
name: 사업자 칸
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-692
tokens: [color.bg.surface, color.text.brand, color.text.primary, color.text.link, space.related, space.row-inner, radius.tile, size.business-name, size.icon.lg, size.icon.stroke, typography.label-strong, color.text.tertiary]
states: [보통, 긴 이름, 없음, 읽는 중, 못 읽음, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 사업자 칸

## 목적

지금 어느 사업자로 일하고 있는지 판매자가 자기 사업자명으로 바로 알게 한다. "내 판매자 작업공간" 같은 말은 어색하다는 오너 피드백(F-021)에 따라 사업자명을 그대로 보인다.

## 쓰는 때

- PC 왼쪽 메뉴의 맨 위(서비스 이름 아래, 메뉴 줄 위)
- 휴대폰에서 "메뉴"를 열었을 때 맨 위

## 쓰지 않는 때

- 휴대폰 머리 줄처럼 메뉴를 열기 전의 자리 → 두지 않는다
- 거래처 이름을 보이는 자리 → 대신 쓸 블록은 아직 정하지 않음

## 구성

| 자리 | 무엇 | 꼭 있나 |
| --- | --- | --- |
| 칸 | `color.bg.surface` 면, 모서리 `radius.tile`, 폭 187, 높이 `size.business-name`, 좌우 안쪽 `space.row-inner` | 예 |
| 아이콘 | 가게 모양, `size.icon.lg`, 선은 `size.icon.stroke`를 크기에 맞춘 굵기와 `color.text.brand` | 예 |
| 이름 | 한 줄, `typography.label-strong`. 아이콘과의 사이는 `space.related` | 예 |

## 상태

다섯 상태(보통, 긴 이름, 없음, 읽는 중, 못 읽음)의 칸 크기는 모두 같다.

| 상태 | 어떻게 보이나 |
| --- | --- |
| 보통 | 사업자명 전체를 `color.text.primary`로 보인다 |
| 긴 이름 | 원문은 그대로 두고, 한 줄로 보이면서 끝을 …로 줄인다 |
| 없음 | 이름 자리에 "사업자명 입력하기"를 `color.text.link`로 보인다. 비어 있음을 확인했을 때만 보인다 |
| 읽는 중 | 칸과 가게 아이콘만 두고 글은 비운다 |
| 못 읽음 | 이름과 같은 자리에 "확인 못 함"을 `color.text.tertiary`로 보인다. 칸을 누를 수 없고 다시 시도하는 버튼도 없다 |
| 가리킴 | 긴 이름이면 전체 이름이 보인다. 전체 이름이 뜨는 모양과 칸의 모양은 아직 정하지 않음(결정표 G) |
| 초점 | 긴 이름이면 키보드 초점을 두었을 때 전체 이름이 보인다. 모양은 아직 정하지 않음(결정표 G) |
| 누름 | 아직 정하지 않음(결정표 G) |
| 비활성 | 아직 정하지 않음(결정표 G) |

읽는 중과 못 읽음은 그림이 없다. 이미 사업자명을 넣은 판매자가 다시 넣지 않게 "없음"과 나누었다.

## 동작

- "사업자명 입력하기"를 누르면 설정에서 사업자명을 넣는다
- 이름이 있을 때 칸을 누르면 어떻게 되는지는 아직 정하지 않음
- 휴대폰에서 메뉴를 열었을 때의 칸 폭과, 손가락으로 긴 이름 전체를 보는 방법은 아직 정하지 않음
- 사업자명에 관한 정책은 여기에 적지 않는다. [SERVICE_SPEC](../../docs/SERVICE_SPEC.md)의 "왼쪽 메뉴 위의 사업자명"을 따른다

## 접근성

- 긴 이름은 화면에서 줄여도 화면 읽기 도구가 전체 이름을 읽는다
- 긴 이름의 전체는 마우스로 가리킬 때와 키보드 초점을 둘 때 모두 볼 수 있다
- 이름과 링크의 글자 대비는 `color.text.primary`와 `color.text.link`의 대비 검사로 잰다
- 키보드 순서는 아직 정하지 않음

## 올바른 예

- 보통 이름, 긴 이름, 이름 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-692

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록
