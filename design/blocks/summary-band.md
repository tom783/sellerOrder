---
id: summary-band
name: 요약 띠
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1596
tokens: [color.bg.band, color.bg.surface, color.bg.summary-cell-hover, color.bg.summary-cell-pressed, color.border.focus, color.text.brand, color.text.primary, color.text.secondary, color.text.tertiary, border.width.focus, border.offset.focus, space.tight, space.related, space.group, radius.surface, radius.tile, shadow.raised, layout.stack-below, size.summary.band, size.summary.band-mobile, size.summary.cell, size.summary.cell-mobile, size.control.touch-min, typography.title, typography.label, typography.label-strong]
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
| 띠 | `color.bg.band` 면, 모서리 `radius.surface`, 안쪽 여백 `space.tight`. 높이는 PC `size.summary.band`, 휴대폰 `size.summary.band-mobile` | 예 |
| 칸 넷 | 모서리 `radius.tile`. 높이는 PC `size.summary.cell`, 휴대폰 `size.summary.cell-mobile`. 네 칸의 폭은 같고 칸 사이는 띄우지 않는다 | 예 |
| 칸 제목 | `typography.label-strong`, `color.text.secondary` | 예 |
| 건수 | `typography.title`. 고른 칸만 `color.text.brand`(남색)이고 나머지는 `color.text.primary`다(결정표 D) | 예 |
| 설명 | `typography.label`, `color.text.tertiary` | 적을 것이 있을 때 |
| 판매처 기준 시각 | 보낼 발주 칸에만. `typography.label`, `color.text.tertiary`, 아이콘 없음. 칸을 골라도 색은 같다 | 새 주문을 못 가져온 판매처가 있을 때 |

칸의 순서와 뜻은 아래와 같다. 세는 법의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-01이고, 글의 원본은 [COPY](../../docs/COPY.md)의 "홈 큰 숫자"다.

| 순서 | 칸 제목 | 뜻 | 건수의 예 | 설명의 예 |
| --- | --- | --- | --- | --- |
| 1 | 전체 할 일 | 먼저 확인할 일과 남은 할 일의 합. 보낼 발주도 여기에 든다 | 11건 | 상품 6 · 발주 3 · 연결 2 |
| 2 | 먼저 확인할 일 | 급한 할 일 | 4건 | 가장 가까운 마감 오늘 15:00 |
| 3 | 보낼 발주 | 판매자가 직접 보내거나 전할 발주서 수. 저절로 나갈 발주는 넣지 않는다 | 3장 | 주문 13건 · 밀린 1장 |
| 4 | 남은 할 일 | 급하지 않은 할 일 | 7건 | 상품 3 · 발주 2 · 연결 2 |

보낼 발주는 다른 칸과 겹쳐 센다. 전체 할 일에 보낼 발주를 더하지 않는다.

칸 안의 자리는 아래와 같다. 값은 Figma의 Auto Layout에서 읽었다. px로 적은 값은 맞는 토큰이 아직 없는 값이다.

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 좌우 여백 | `space.group` | `space.related` |
| 제목과 건수 | 두 줄. 제목 아래 `space.tight`에 높이 36px인 건수 줄이 온다 | 한 줄. 제목은 왼쪽, 건수는 오른쪽 |
| 설명 | 건수와 같은 줄, 건수 뒤 12px | 제목과 건수의 아래 줄. 두 줄 사이는 띄우지 않는다 |
| 판매처 기준 시각 | 제목 줄에서 "보낼 발주" 바로 뒤, 사이 `space.related`. 건수와 설명의 자리는 그대로 | 설명 바로 아래 셋째 줄, 왼쪽에 맞춤. 줄 사이는 띄우지 않는다 |
| 세로 자리 | 두 줄을 묶어 칸의 세로 가운데 | 두 줄(판매처 기준 시각이 있으면 세 줄)을 묶어 칸의 세로 가운데. 위아래로 적어도 4px을 남긴다 |

글자는 저마다 제 줄 안에서 세로 가운데에 온다.

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 고르지 않은 칸. 칸에 따로 면을 두지 않아 띠의 면이 그대로 보이고, 건수는 `color.text.primary` |
| 고름 | 흰 면 `color.bg.surface`와 `shadow.raised`. 글자 가운데 건수만 `color.text.brand`로 바뀐다 |
| 빈 값 | 건수 자리에 "0건", 보낼 발주는 "0장". 모양은 아래 표 |
| 로딩 | 건수 자리에 "확인 중"을 적고 설명을 비운다. 모양은 아래 표 |
| 오류 | 건수 자리에 "확인 못 함"을 적고 설명을 비운다. 모양은 아래 표 |
| 가리킴 | 고르지 않은 칸의 면이 `color.bg.summary-cell-hover`. 고른 칸은 그대로다(F-057) |
| 초점 | `border.width.focus`, `color.border.focus`, 안쪽으로 `border.offset.focus`. PC와 휴대폰이 같다(F-051) |
| 누름 | 고르지 않은 칸의 면이 `color.bg.summary-cell-pressed`. 고른 칸은 그대로다(F-057) |
| 비활성 | 쓰지 않음. 네 칸 모두 "확인 중"이나 "확인 못 함"이어도 누를 수 있고 가리킴과 누름의 색도 같다 |

가리키거나 누르는 동안 그 칸의 설명과 판매처 기준 시각은 `color.text.tertiary`에서 `color.text.secondary`로 바뀐다. 짙어진 면 위에서도 읽히게 하려는 것이다. 고른 칸은 면이 바뀌지 않으므로 글자도 그대로다.

빈 값, 로딩, 오류에서 칸의 크기, 면, 글자 스타일, 색은 기본·고름과 같다. "확인 중"과 "확인 못 함"도 건수처럼 `typography.title`이고 고른 칸만 `color.text.brand`다. 달라지는 자리는 아래와 같다.

| 상태 | PC | 휴대폰 |
| --- | --- | --- |
| 빈 값 | 전체 할 일은 "0건" 뒤에 "지금 할 일 없음". 먼저 확인할 일과 남은 할 일은 "0건"만. 보낼 발주는 "0장" 뒤에 저절로 나갈 발주의 장 수 등 COPY가 정한 글 | 글은 PC와 같다. 건수는 오른쪽에 맞춘다. 설명을 비운 칸도 제목과 건수의 높이는 그대로 두고 아래 줄 자리를 비워 둔다 |
| 로딩 | 건수 자리에 "확인 중"만 | 제목 바로 아래 줄에 왼쪽으로 맞춰 "확인 중". 둘 사이는 띄우지 않고 두 줄을 묶어 칸의 세로 가운데에 둔다 |
| 오류 | 건수 자리에 "확인 못 함"만 | 로딩과 같은 자리에 "확인 못 함" |

- 전체 할 일, 먼저 확인할 일, 남은 할 일은 함께 "확인 중"이나 "확인 못 함"이 된다. 보낼 발주는 따로 읽는다. 읽었으면 나머지가 확인 중이거나 확인 못 함이어도 장 수와 설명을 그대로 보이고, 읽지 못했으면 다른 칸과 같은 모양이 된다
- 새 주문을 못 가져온 판매처가 있으면 보낼 발주 칸에 판매처 기준 시각을 적는다. 글은 COPY의 "판매처에서 새 주문을 못 가져옴", 여러 곳일 때와 오늘이 아닐 때의 규칙은 SERVICE_SPEC의 "판매처 기준 시각"을 따른다. 0장일 때의 설명과도 함께 보이고, 보낼 발주가 "확인 중"이나 "확인 못 함"이면 보이지 않는다. 칸의 높이는 그대로다

어느 칸이 언제 0건이나 확인 중이 되는지는 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md)의 "고른 칸의 오른쪽과 빈 상태"를 따른다.

## 동작

- 늘 한 칸이 골라져 있다. 처음 열면 전체 할 일이다
- 칸 전체가 누르는 자리다. 누르면 그 칸이 골라지고 목록이 그 조건으로 걸러진다
- 고른 칸을 다시 눌러도 그대로다. 모두 보려면 전체 할 일을 누른다
- 보낼 발주를 확인하지 못한 채 고르면 아래처럼 보인다

| 고른 보낼 발주 칸 | PC 가운데 | PC 오른쪽 | 휴대폰 |
| --- | --- | --- | --- |
| 확인 중 | 목록의 빈 줄([782:7233](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-7233)) | [발주 요약](order-summary.md)의 "처음 읽는 동안" | 발주 요약 카드가 "처음 읽는 동안"의 모양 |
| 확인 못 함 | COPY의 "보낼 발주를 확인하지 못함"과 "다시 확인하기". 모양은 하나도 확인하지 못한 화면([652:1191](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1191))과 같음 | 판매처 상태와 상품별 판매 현황. 이번에 읽은 것만 | 발주 요약 카드를 숨기고 목록 자리에 같은 글. 모양은 [900:859](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-859)와 같음 |

- 이미 열어 둔 발주 요약을 다시 확인하지 못했을 때는 위 표가 아니라 발주 요약의 "확인 못 함과 확인 중"을 따른다
- 판매처 기준 시각이 한 줄에 들어가지 않으면 판매처 이름이나 판매처 수 뒤에서 줄을 바꾼다. 시각이나 날짜와 "기준"은 한 덩어리다
- 폭이 `layout.stack-below` 이상이면 네 칸을 한 줄에 놓는다. 그 아래에서는 휴대폰 배치로 바꾸어 두 칸씩 두 줄에 놓는다
- 휴대폰 배치의 첫 줄은 전체 할 일과 먼저 확인할 일, 둘째 줄은 보낼 발주와 남은 할 일이다
- 휴대폰 배치에서는 건수를 칸의 오른쪽에 맞춘다. 폭 390에서 건수의 오른쪽 끝은 화면 왼쪽 끝에서 187과 366이다
- 설명이 칸보다 길면 항목 단위로 줄을 바꾼다. "연결 2"와 "오늘 15:00"은 각각 한 덩어리다. 줄이 바뀌는 자리의 가운뎃점은 숨긴다
- 폭 360: 칸은 폭 164, 높이 `size.summary.cell-mobile`이고 띠 높이는 `size.summary.band-mobile` 그대로다. 먼저 확인할 일의 설명만 두 줄이 되어 "오늘 15:00"이 둘째 줄로 간다
- 설명이 하나라도 두 줄이 되거나 판매처 기준 시각이 줄을 바꾸어 칸이 높아지면 네 칸의 높이를 함께 맞춘다(결정표 J)

## 접근성

- 가장 낮은 글자 대비는 띠 위의 설명 글자다. `color.text.tertiary`의 대비 검사로 잰다. 가리키거나 누르는 동안에는 `color.text.secondary`로 잰다
- 고른 칸은 건수 색만이 아니라 흰 면과 그림자로도 구분된다
- 휴대폰 칸의 높이는 `size.control.touch-min`보다 크다
- 키보드 순서와 화면 읽기 도구가 읽는 이름은 아직 정하지 않음

## 올바른 예

- PC, 전체 할 일을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1596
- PC, 보낼 발주를 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-5264
- PC, 할 일 0건 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=654-1190
- PC, 확인 중, 확인한 것 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-7233
- PC, 확인 중, 보낼 발주 먼저 확인됨 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=847-2320
- PC, 하나도 확인하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1191
- PC, 일부만 확인 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1843
- 휴대폰 390, 전체 할 일을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-50049
- 휴대폰 390, 할 일 0건 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-1460
- 휴대폰 390, 확인 중, 보낼 발주 먼저 확인됨 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-1083
- 휴대폰 390, 하나도 확인하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-859
- 휴대폰 390, 일부만 확인 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-971
- 휴대폰 360, 전체 할 일을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-50347

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-26 가리킴과 누름의 색을 확정으로 바꾸고, 그동안 설명과 판매처 기준 시각의 글자색을 적음(F-057)
- 2026-12-25 초점의 색과 굵기를 확정으로 바꿈(F-051). 가리킴과 누름은 오너에게 보이지 않아 가정으로 남김
- 2026-12-25 초점을 안쪽으로 고침. 확인하지 못한 보낼 발주를 골랐을 때와 판매처 기준 시각의 자리를 적음. 그림이 없는 값은 디자인 총괄이 정함
- 2026-12-25 오너가 확정한 판매자 홈 v2에 맞춰 칸 이름, 설명의 예, 0건·확인 중·확인 못 함의 PC와 휴대폰 모양, 배치를 바꾸는 폭을 고침(F-042)
- 2026-12-24 오너가 고른 2안에 맞춰 빈 값과 로딩의 글자와 PC 모양, 오류의 글자를 적음. 비활성은 쓰지 않음으로 바꿈(F-025)
