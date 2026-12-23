---
id: summary-band
name: 요약 띠
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-111
tokens: [color.bg.band, color.bg.surface, color.text.brand, color.text.primary, color.text.secondary, color.text.tertiary, space.tight, radius.surface, radius.tile, shadow.raised, size.summary.band, size.summary.band-mobile, size.summary.cell, size.summary.cell-mobile, size.control.touch-min, typography.title, typography.label, typography.label-strong]
states: [기본, 고름, 빈 값, 로딩, 오류, 가리킴, 초점, 누름]
code: 없음
owner: 웹디자이너
---

# 요약 띠

## 목적

판매자가 홈을 열자마자 손댈 일이 몇 건인지 보고, 칸을 눌러 아래 목록을 그 일로 거르게 한다. 이 띠가 없으면 목록을 끝까지 훑어야 급한 일이 몇 건인지 안다. 지금 무엇을 보고 있는지도 고른 칸으로 안다(오너 피드백 F-020).

## 쓰는 때

- 판매자 홈의 맨 위. PC와 휴대폰 모두

## 쓰지 않는 때

- 홈이 아닌 화면의 요약 → 아직 정하지 않음

## 구성

| 자리 | 무엇 | 꼭 있나 |
| --- | --- | --- |
| 띠 | `color.bg.band` 면, 모서리 `radius.surface`. 높이는 PC `size.summary.band`, 휴대폰 `size.summary.band-mobile` | 예 |
| 칸 넷 | 모서리 `radius.tile`. 높이는 PC `size.summary.cell`, 휴대폰 `size.summary.cell-mobile`. 네 칸의 폭은 같다 | 예 |
| 칸 제목 | `typography.label-strong`, `color.text.secondary` | 예 |
| 건수 | `typography.title`. 고른 칸은 `color.text.brand`, 나머지는 `color.text.primary` | 예 |
| 설명 | `typography.label`, `color.text.tertiary` | 예 |

칸의 순서와 뜻은 아래와 같다. 세는 법의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-01이다.

| 순서 | 칸 제목 | 뜻 | 설명의 예 |
| --- | --- | --- | --- |
| 1 | 전체 할 일 | 먼저 확인할 일과 남은 할 일의 합. 오늘 발주는 넣지 않는다 | 상품 6 · 기기·연결 2 |
| 2 | 먼저 확인할 일 | 급한 할 일 | 가장 가까운 마감 오늘 15:00 |
| 3 | 오늘 발주 | 오늘 발주에 들어간 상품주문 수 | 보낼 8 · 보냄 72 |
| 4 | 남은 할 일 | 급하지 않은 할 일을 종류별로 나눔 | 발주·상품 3 · 연결·실행기 2 |

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 고르지 않은 칸. 칸에 따로 면을 두지 않아 띠의 면이 그대로 보이고, 건수는 `color.text.primary` |
| 고름 | 흰 면 `color.bg.surface`와 `shadow.raised`. 글자 가운데 건수만 `color.text.brand`로 바뀐다 |
| 빈 값 | 건수 자리에 "0건". 설명 자리의 "지금 할 일 없음"은 전체 할 일 칸에만 적고, 먼저 확인할 일과 남은 할 일은 설명을 비운다. 모양은 아래 표 |
| 로딩 | 전체 할 일, 먼저 확인할 일, 남은 할 일은 건수 자리에 "확인 중"을 적고 설명을 비운다. 오늘 발주는 따로 센 값이라, 확인한 적이 있으면 건수를 그대로 두고 설명 자리에 "{시각} 기준"을 적는다. 모양은 아래 표 |
| 오류 | 전체 할 일, 먼저 확인할 일, 남은 할 일은 건수 자리에 "확인 못 함"을 적는다. 오늘 발주는 로딩과 같다. 모양은 T236-108 화면이 확정되면 적음 |
| 가리킴 | 아직 정하지 않음(부품을 만들 때 정함) |
| 초점 | 아직 정하지 않음(부품을 만들 때 정함) |
| 누름 | 아직 정하지 않음(부품을 만들 때 정함) |
| 비활성 | 쓰지 않음. 칸은 늘 누를 수 있다 |

빈 값과 로딩의 PC 모양은 아래와 같다. 글자만 바뀌고 칸의 크기, 여백, 글자 자리는 기본·고름과 같다.

| 자리 | 고른 칸 | 고르지 않은 칸 |
| --- | --- | --- |
| 면 | `color.bg.surface`와 `shadow.raised` | 따로 두지 않는다. 띠의 `color.bg.band`가 보인다 |
| 칸 제목 | `typography.label-strong`, `color.text.secondary` | 고른 칸과 같다 |
| "0건", "확인 중", 오늘 발주의 건수 | `typography.title`, `color.text.brand` | `typography.title`, `color.text.primary` |
| "지금 할 일 없음", "{시각} 기준" | `typography.label`, `color.text.tertiary` | 고른 칸과 같다 |

빈 값과 로딩의 휴대폰 모양은 T236-108 화면이 확정되면 적음.

어느 칸이 언제 0건이나 확인 중이 되는지는 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md)의 "고른 칸의 오른쪽과 빈 상태"를 따른다.

## 동작

- 늘 한 칸이 골라져 있다. 처음 열면 전체 할 일이다
- 칸 전체가 누르는 자리다. 누르면 그 칸이 골라지고 목록이 그 조건으로 걸러진다
- 고른 칸을 다시 눌러도 그대로다. 모두 보려면 전체 할 일을 누른다
- PC는 네 칸을 한 줄에 놓는다
- 휴대폰은 두 칸씩 두 줄이다. 첫 줄은 전체 할 일과 먼저 확인할 일, 둘째 줄은 오늘 발주와 남은 할 일
- 휴대폰에서는 건수를 칸의 오른쪽에 맞춘다. 폭 390에서 건수의 오른쪽 끝은 화면 왼쪽 끝에서 187과 366이다
- 폭 360: 칸은 폭 164, 높이 `size.summary.cell-mobile`이고 띠 높이는 `size.summary.band-mobile` 그대로다
  - 남은 할 일의 설명은 첫 줄 "발주·상품 3", 둘째 줄 "연결·실행기 2"로 나누고, 둘 사이의 가운뎃점은 숨긴다
  - 먼저 확인할 일의 "오늘 15:00"은 한 덩어리로 줄을 바꾼다
- PC 배치와 휴대폰 배치를 바꾸는 폭은 아직 정하지 않음(결정표 J)

## 접근성

- 가장 낮은 글자 대비는 띠 위의 설명 글자다. `color.text.tertiary`의 대비 검사로 잰다
- 고른 칸은 건수 색만이 아니라 흰 면과 그림자로도 구분된다
- 휴대폰 칸의 높이는 `size.control.touch-min`보다 크다
- 키보드 순서와 화면 읽기 도구가 읽는 이름은 아직 정하지 않음

## 올바른 예

- PC, 전체 할 일을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-111
- 휴대폰 390, 전체 할 일을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-450
- PC, 할 일 0건 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=596-627
- PC, 확인 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=596-875

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-24 오너가 고른 2안에 맞춰 빈 값과 로딩의 글자와 PC 모양, 오류의 글자를 적음. 비활성은 쓰지 않음으로 바꿈(F-025)
