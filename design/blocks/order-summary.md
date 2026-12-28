---
id: order-summary
name: 발주 요약
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-5264
tokens: [radius.control, color.text.link, typography.label-medium, color.text.tertiary, typography.label, typography.title, color.text.primary, typography.label-strong, typography.item-strong, typography.item, color.text.secondary, color.action.quiet-fg, color.action.primary-bg, color.action.primary-fg, size.control.button, size.control.button-mobile, color.action.outline-bg, color.action.outline-border, color.action.outline-fg, space.button-inner, border.width.default, border.color.subtle, color.bg.surface, size.layout.detail, radius.surface, space.page, space.group-detail, space.group, space.related, space.section, space.stack, size.control.touch-min, size.control.text-button, space.tight, size.icon.sm, space.box-inner, space.row-inner, size.row.fold, size.row.list, size.row.fold-mobile, color.bg.scrim, radius.tile, size.sheet.max-width, size.sheet.max-height-ratio, size.sheet.header, color.action.quiet-bg, color.status.ok, color.status.caution-fg, color.action.primary-bg-hover, color.action.outline-bg-hover, color.bg.row-hover, color.action.quiet-bg-hover, border.width.focus, color.border.focus, border.offset.focus, color.action.primary-bg-pressed, color.action.outline-bg-pressed, color.bg.row-pressed, color.action.quiet-bg-pressed, color.bg.skeleton, radius.badge, space.group-mobile, motion.duration.expand, motion.easing.default, layout.stack-below]
states: [기본, 펼침, 모두 보냄, 보낸 결과, 주문 늘어남, 보내는 중, 일부만 보냄, 확인 못 함, 확인 중, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 발주 요약

## 목적

판매자가 직접 보내야 하는 발주가 몇 장인지 먼저 보고, 무엇이 나가는지 확인한 자리에서 보내게 한다. 저절로 나갈 발주, 빠진 주문과 그 까닭, 이미 보낸 발주도 이어서 확인한다. 이 블록이 없으면 상품 줄을 하나씩 열어 보아야 무엇이 아직 안 나갔는지 안다.

정책의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-01의 "고른 칸의 오른쪽과 빈 상태"와 "발주 요약" 카드다. 글의 원본은 [COPY](../../docs/COPY.md)다. 여기에는 보이는 모양과 화면의 움직임만 적는다. 보내기 버튼의 글과 안내, 결과를 알리는 글은 COPY에서 보고 옮겨 적지 않는다. 이 문서의 "빼기", "발주 파일 받기" 등은 어느 버튼인지 가리키는 이름이다.

전에는 "오늘 발주 요약"이었고 안 보낸 주문을 건으로 셌다. 지금은 판매자가 직접 보내거나 전할 발주서를 장으로 센다. 밀린 발주와 파일로 전할 발주도 "보낼 발주"에 든다. 저절로 나갈 발주는 들지 않는다.

## 쓰는 때

- 홈의 [요약 띠](summary-band.md)에서 "보낼 발주"를 골랐을 때. PC는 오른쪽 상세 자리, 휴대폰은 요약 띠와 상품 목록 사이의 카드
- 홈의 할 일 목록에서 발주서 줄을 눌렀을 때. PC는 오른쪽 상세 자리, 휴대폰은 아래에서 올라오는 창. 누른 발주서가 펼쳐져 있다

## 쓰지 않는 때

- 상품 하나의 발주 내역 → 상품 상세(블록 문서는 아직 없음). 보내기 버튼도 두지 않는다
- 할 일이 0건일 때 가운데에 보이는 오늘 보낸 발주 기록 → [DESIGN.md](../../DESIGN.md) 결정표 G
- 발주서 한 장의 주문과 공급처 양식을 모두 보는 일 → 발주서 화면(SCR-06)

## 구성

위에서 아래로 읽는 순서다. 든 것이 없는 묶음은 이름까지 숨긴다.

| 순서 | 자리 | 무엇 | PC | 휴대폰 |
| --- | --- | --- | --- | --- |
| 1 | 머리 | 이름과 확인한 시각 | 이름은 왼쪽, 시각은 오른쪽 | 본문은 PC와 같다. 창은 이름과 시각을 한 줄로 잇고 오른쪽에 "닫기"를 둔다 |
| 2 | 제목 | 보낼 발주의 장 수 | 늘 보임 | 늘 보임 |
| 3 | 밀린 발주 | 예정 날짜가 지난 발주서 | 늘 폄 | 늘 폄 |
| 4 | 오늘 보낼 발주 | 확인하고 보낼 발주서, 그 아래 보내기 버튼, 그 아래 파일로 전할 발주서 | 늘 폄 | 늘 폄 |
| 5 | 저절로 나갈 발주 | 시각이 되면 저절로 나가는 발주서 | 늘 폄 | 보낼 발주가 있으면 한 줄로 접음 |
| 6 | 이번 발주에서 빠진 주문 | 상품과 건수, 빠진 까닭 | 늘 폄 | 한 줄로 접음 |
| 7 | 내일 이후 | 예정 날짜가 내일부터인 발주서 | 늘 폄 | 한 줄로 접음 |
| 8 | 오늘 보낸 발주 | 이미 나간 발주 | 한 줄로 접음 | 한 줄로 접음 |

휴대폰에서 접지 않는 때의 원본은 SERVICE_SPEC의 "휴대폰에서 접는 묶음"이다. 판매자가 보아야 할 발주가 든 묶음은 접지 않는다. 본문의 카드와 창의 규칙은 같다.

### 발주서 한 장

| 줄 | 접힌 모양 | 펼친 모양 |
| --- | --- | --- |
| 이름 줄 | 공급처 이름, 바로 뒤에 chevron-down, 오른쪽 끝에 주문 건수 | 공급처 이름, 바로 뒤에 chevron-up, 오른쪽 끝에 주문 건수 |
| 둘째 줄 | 예정 시각, 오른쪽에 "빼기"와 "자세히" | 접힌 모양과 같다 |
| 상품 줄 | 상품마다 이름과 주문 건수. 줄이는 규칙은 SERVICE_SPEC의 "접힌 발주서의 상품 줄" | 상품마다 이름, 주문 건수와 수량 |
| 두르는 선 | 아래에 한 줄 | 네 쪽을 두른 상자, 모서리 `radius.control` |

- 밀린 발주: 둘째 줄에 예정 날짜와 시각, 지난 날 수를 적는다. 상자나 글자를 붉게 하지 않는다. 급하다는 표시는 할 일 목록의 줄이 맡는다
- 파일로 전하는 발주: 둘째 줄의 시각 뒤에 파일로 전한다고 적는다. 보내기 버튼으로 나가지 않으므로 그 버튼보다 아래에 둔다. 펼치면 상자 안에 "발주 파일 받기" 버튼과 안내가 나온다. 파일을 받은 뒤에는 버튼이 "전달함"으로 바뀌고 "빼기"가 없어진다
- 저절로 나갈 발주: 이름 줄에 chevron과 건수가 없고, 둘째 줄에 자동으로 나가는 시각과 지금까지 모인 주문 건수를 적는다. "자세히"만 있다
- 보내는 방법을 확인하지 못한 발주: 이름 줄에 공급처와 주문 건수, 둘째 줄에 COPY의 표시만 있다. chevron, 상품 줄, "빼기"가 없다. "자세히"가 나중에 들어와도 높이가 달라지지 않게 둘째 줄의 높이를 미리 둔다. 밀린 발주와 내일 이후에서는 표시 앞에 예정 날짜와 시각을 붙이고 지난 날 수는 붙이지 않는다. 오늘 보낼 발주에서는 표시만 적는다
  - 자리는 예정 날짜에 맞는 묶음의 맨 끝이다. 지난 날은 밀린 발주, 오늘은 오늘 보낼 발주(보내기 버튼, 안내, 파일로 전할 발주보다 아래), 내일부터는 내일 이후다. 저절로 나갈 발주에는 넣지 않는다
  - 제목과 보내기 버튼의 장 수에 세지 않는다. 보낼 발주로 거른 가운데 상품 목록에도 넣지 않는다. 휴대폰에서 이런 발주가 든 묶음은 접지 않는다
- 내일 이후: 이름 줄에 chevron 없이 건수만 있다. 둘째 줄에 예정 날짜와 시각, 저절로 나가면 자동이라는 말, "자세히"가 있다

### 빠진 주문 한 줄

상품 이름은 `color.text.link`로 적고 바로 뒤에 chevron-right를 둔다. 오른쪽 끝에 주문 건수, 그 아래에 까닭을 적는다. 누르면 할 일의 그 줄로 간다. 그 할 일을 이번에 읽지 못했으면 누를 수 없고, 그때의 모양은 아직 정하지 않음.

이미 보냈는지 확인하느라 빠진 주문은 해당 상품주문의 [발송 확인](task-detail.md#발송-확인)으로 연다. 처리 뒤 빠진 주문 묶음에서 그 줄을 없앤다. 전체 할 일로 돌아오면 갱신한 목록과 건수, 처리한 일을 보인다. [빠진 주문에서 발송 확인과 복귀](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-10497)

### 오늘 보낸 발주 한 줄

발주 하나가 한 줄이고 세 칸이다. 왼쪽부터 공급처, 보낸 시각, 오른쪽에 맞춘 주문 건수다. 최근에 보낸 순서로 두고, 같으면 건수가 많은 순, 그것도 같으면 공급처 이름순이다. 같은 공급처에 두 번 보냈으면 두 줄이다. 줄 수를 줄이지 않고 모두 보인다. 공급처 이름이 길면 이름만 끝을 …로 줄인다.

### 글자와 색

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 머리의 이름 | `typography.label-medium` | `color.text.tertiary` |
| 머리의 시각 | `typography.label`. 휴대폰 창에서는 이름과 이어 `typography.label-medium` | `color.text.tertiary` |
| 제목 | `typography.title` | `color.text.primary` |
| 묶음 이름, 접힌 묶음의 이름 | `typography.label-strong` | `color.text.tertiary` |
| 공급처 이름, 오른쪽 끝의 주문 건수 | `typography.item-strong` | `color.text.primary` |
| 빠진 상품 이름 | `typography.item` | `color.text.link` |
| 예정 시각, 상품 줄, 빠진 까닭, 버튼 옆 안내 | `typography.label` | `color.text.tertiary` |
| 오늘 보낸 발주의 공급처와 시각 | `typography.label` | `color.text.tertiary` |
| 오늘 보낸 발주의 주문 건수 | `typography.item` | `color.text.secondary` |
| 접힌 묶음의 둘째 줄 | `typography.label` | `color.text.secondary` |
| "빼기", "자세히", "펼치기", "접기" | `typography.label-strong` | `color.text.link` |
| "닫기" | `typography.label-strong` | `color.action.quiet-fg` |

### 버튼

| 버튼 | PC | 휴대폰 |
| --- | --- | --- |
| 보내기 | 주 버튼. `color.action.primary-bg`, `color.action.primary-fg`, 높이 `size.control.button`, 왼쪽에 맞춤 | 같은 색. 높이 `size.control.button-mobile`, 안쪽 폭을 모두 채움 |
| 발주 파일 받기 | 테두리 버튼. `color.action.outline-bg`, `color.action.outline-border`, `color.action.outline-fg`, 높이 `size.control.button`. 펼친 상자 안에 있다 | 보내기 버튼으로 보낼 발주가 없으면 창 아래에 주 버튼으로 온다. 보내기 버튼과 함께 있을 때의 자리는 확정 화면에 없어 아직 정하지 않음 |
| 전달함 | 발주 파일 받기와 같은 테두리 버튼 | 확정 화면에 없어 아직 정하지 않음 |
| 다시 확인하기 | 주 버튼. 보내기와 같다 | 열어 둔 요약을 다시 확인하지 못했을 때는 주 버튼, 높이 `size.control.button-mobile`, 안쪽 폭을 모두 채움. 누른 순간 확인하지 못했을 때는 확정 화면에 없어 아직 정하지 않음 |

글자는 모두 `typography.item-strong`, 모서리는 `radius.control`이다. PC 버튼은 글자 좌우가 `space.button-inner`이고 폭은 글자에 맞춘다. 버튼이 보낼 발주가 없으면 버튼과 안내를 함께 없앤다. 안내는 버튼과 늘 함께 보인다.

### 간격과 크기

값은 Figma의 Auto Layout에서 읽었다. 간격은 글자가 아니라 줄과 줄 사이다. 글자는 저마다 제 줄 안에서 세로 가운데에 온다. px로 적은 값은 맞는 토큰이 아직 없는 값이다. "휴대폰"에 따로 적지 않으면 본문의 카드와 창이 같다.

선은 모두 `border.width.default`와 `border.color.subtle`이고 상자 안쪽에 그려 바깥 크기를 키우지 않는다. 펼친 상자의 안쪽 여백은 선까지 든 값이고, 나머지 여백은 선을 뺀 값이다.

블록 전체

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 면 | `color.bg.surface`. 폭 `size.layout.detail`, 왼쪽에 선 | 본문은 `color.bg.surface` 카드, 화면 양쪽에서 12px, 모서리 `radius.surface`. 창은 아래 "휴대폰의 창" |
| 안쪽 여백, 좌우 | `space.page` | `space.group-detail` |
| 안쪽 여백, 위아래 | `space.page` | 본문 카드 위 `space.group`, 아래 28px |
| 머리와 제목 사이 | `space.group` | 본문 `space.group-detail`, 창 `space.related` |
| 제목과 첫 묶음 사이 | `space.group` | `space.group-detail` |
| 묶음과 묶음 사이 | `space.section` | `space.group-detail` |
| 묶음 이름과 첫 발주서 사이 | `space.stack` | 펼친 발주서 앞은 `space.related`, 접힌 발주서 앞은 0 |
| 발주서와 발주서 사이 | `space.stack` | 4px. 묶음 이름 바로 아래의 첫 발주서 앞에는 두지 않는다 |

발주서 한 장

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 이름 줄의 높이 | 글자의 줄 높이 그대로 | `size.control.touch-min` |
| 이름 줄을 누르는 자리 | 줄의 폭 전체, 높이 `size.control.text-button`. 이름 줄 가운데에서 위아래로 넓힌다 | 줄의 폭 전체, 줄 높이 그대로 |
| 공급처 이름과 chevron 사이 | `space.tight` | `space.tight` |
| chevron | `size.icon.sm` | `size.icon.sm` |
| 둘째 줄의 높이 | `size.control.text-button` | 36px |
| "빼기"를 누르는 자리 | 폭 44px, 높이 `size.control.text-button` | 폭 44px, 높이 `size.control.touch-min`. 둘째 줄 가운데에서 위아래로 넓힌다 |
| "자세히"를 누르는 자리 | 폭 52px, 높이 `size.control.text-button` | 폭 52px, 높이 `size.control.touch-min`. 둘째 줄 가운데에서 위아래로 넓힌다 |
| "빼기"와 "자세히"의 누르는 자리 사이 | `space.tight` | `space.tight` |
| 이름 줄, 둘째 줄, 상품 줄의 사이 | 접힘 `space.tight`, 펼침 `space.related` | 접힘 `space.tight`, 펼침 `space.related` |
| 접힌 발주서의 안쪽 여백 | 위 `space.related`, 아래 16px | 위 0, 아래 `space.stack` |
| 펼친 상자의 안쪽 여백, 위아래 | `space.box-inner` | 위 4px, 아래 `space.box-inner` |
| 펼친 상자의 안쪽 여백, 좌우 | `space.group-detail` | `space.row-inner` |

PC에서 이름 줄과 "빼기", "자세히"의 누르는 자리가 겹친 곳은 버튼이 받는다.

"빼기" 글자는 누르는 자리의 가운데에, "자세히"와 "펼치기", "접기" 글자는 누르는 자리의 오른쪽 끝에 둔다. 펼친 상자 밖에서는 글자의 오른쪽 끝이 건수의 오른쪽 끝과 맞는다.

버튼과 그 밖의 줄

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 발주서의 아래 선과 보내기 버튼 사이 | 28px | 본문 `space.stack` |
| 보내기 버튼과 안내 사이 | `space.related` | `space.related` |
| 안내와 파일로 전하는 발주 사이 | 안내 아래 `space.stack`에 선, 선 아래 `space.stack`에 발주서. 이 발주서의 위쪽 안쪽 여백은 16px | 본문은 28px을 띄우고 발주서 앞의 4px을 더한다. 선은 두지 않는다 |
| 펼친 상자 안에서 상품 줄과 파일 버튼, 버튼과 안내 사이 | `space.stack` | 창의 버튼과 안내 사이는 `space.related` |
| 저절로 나갈 발주, 내일 이후의 한 장 | 이름 줄과 둘째 줄 사이 `space.tight`, 안쪽 여백은 위아래 `space.related` | 저절로 나갈 발주는 둘째 줄의 글이 두 줄이고 줄 높이는 `size.control.touch-min`이다. 사이 `space.tight`, 아래 `space.stack`. 내일 이후도 둘째 줄의 글이 한 줄인 것 말고는 같다 |
| 보내는 방법을 확인하지 못한 발주 | 위 줄과 같음. 둘째 줄의 높이 `size.control.text-button` | 위 줄과 같음. 둘째 줄의 높이 `size.control.touch-min` |
| 오늘 보낸 발주 한 줄 | 높이 48px(아래 선 포함). 공급처 220px, 시각 171px, 건수 120px. 이름 줄 바로 아래에 띄우지 않고 붙는다 | 높이 48px(아래 선 포함). 공급처 158px, 시각 96px, 건수 64px. 나머지는 같음 |
| 빠진 주문 한 줄 | 상품 이름 줄과 까닭 사이 `space.tight`, 안쪽 여백은 위 `space.related`, 아래 16px | 상품 이름 줄의 높이 `size.control.touch-min`, 까닭과의 사이 `space.tight`. 까닭은 글자의 줄 높이 그대로. 아래 `space.stack` 뒤에 선 |
| 접힌 묶음 한 줄의 높이 | `size.row.fold` | 두 줄짜리 `size.row.list`, 한 줄짜리 `size.row.fold-mobile`. 아래 선까지 든 높이다 |
| 두 줄짜리 접힌 묶음의 글자 | 없음 | 위쪽 안쪽 여백 `space.related`, 두 줄 사이 `space.tight` |
| "펼치기", "접기"를 누르는 자리 | 폭 52px, 높이 `size.control.text-button` | 폭 52px, 높이 `size.control.touch-min` |

### 휴대폰의 창

- 화면 아래에 붙고 뒤는 `color.bg.scrim`으로 덮는다. 면은 `color.bg.surface`, 위쪽 모서리만 `radius.tile`
- 폭은 화면을 가득 쓰고 `size.sheet.max-width`를 넘지 않는다. 768에서는 가운데에 온다. 높이는 내용에 맞추고 화면 높이에 `size.sheet.max-height-ratio`를 곱한 값을 넘지 않는다
- 머리 자리의 높이는 `size.sheet.header`다. "닫기"는 폭 68px, 높이 `size.control.touch-min`이고 머리 자리의 세로 가운데에 온다. 면은 `color.action.quiet-bg`, 모서리는 `radius.control`이다
- 아래 버튼 자리의 위쪽 선은 버튼 자리 뒤로 내용이 더 남아 있을 때만 둔다. 가려진 것이 빈 여백뿐이면 선을 두지 않는다. 안쪽 여백은 선이 있으면 선 아래 `space.stack`, 없으면 위 16px이고, 아래는 안내 글로 끝나면 `space.group-detail`, 버튼으로 끝나면 16px이다. 좌우는 `space.group-detail`이다
- 넘치면 가운데 내용만 넘기고 머리와 버튼 자리는 제자리에 있다

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 보낼 발주가 있다. 구성의 여덟 자리를 순서대로 보인다 |
| 펼침 | 발주서는 네 쪽을 두른 상자가 되고 상품 줄에 수량이 붙는다. 휴대폰의 접힌 묶음은 "펼치기"가 "접기"로 바뀌고 이름 줄은 그대로 남으며 그 아래에 발주서가 나온다. 묶음마다 편 모양은 위 "간격과 크기"의 한 줄, 한 장과 같다 |
| 모두 보냄 | 제목이 COPY의 "보낼 발주를 모두 보냄"으로 바뀌고 자리와 글자는 기본과 같다. 밀린 발주, 오늘 보낼 발주, 보내기 버튼이 없어지고 저절로 나갈 발주부터 올라온다. 휴대폰은 저절로 나갈 발주를 펴 두고 나머지는 접어 둔다. 보내는 방법을 확인하지 못한 발주만 남았으면 모두 보냈다고 적지 않는다. 그때의 제목도 COPY의 같은 줄에 있다 |
| 보낸 결과 | 이미 보냈거나 취소된 주문을 빼고 보냈을 때다. 결과를 제목 바로 아래에 둔다. 제목과 `space.stack`, 다음 묶음과 28px 떨어진다. circle-check는 `size.icon.sm`과 `color.status.ok`, 글자는 `typography.label`과 `color.text.tertiary`, 둘 사이는 `space.related`다. 보낸 발주서는 없어지고 머리의 시각이 새로 읽은 시각으로 바뀐다. "빼기"를 누른 결과도 자리와 모양이 같다. 뺀 발주서는 없어지고, 제목의 장 수와 보내기 버튼의 장 수가 줄며, 뺀 주문은 내일 이후로 옮겨 간다. 다른 발주서를 빼면 새 결과로 바뀐다. 휴대폰에서 글이 길면 두 줄로 두고 아이콘은 첫 줄에 맞춘다 |
| 주문 늘어남 | 누른 순간 주문이 늘어 보내지 않았을 때다. 늘어난 건수와 새로 읽은 시각을 보인다. 알림은 보내기 버튼 바로 위에 두고 버튼과 `space.stack` 떨어진다. circle-alert는 `size.icon.sm`, 아이콘과 글자는 `color.status.caution-fg`, 글자는 `typography.label`이다. 버튼은 그대로 누를 수 있다 |
| 보내는 중 | 확정 화면에 없어 아직 정하지 않음. 정책은 주문·발주 흐름에서 정한다 |
| 일부만 보냄 | 확정 화면에 없어 아직 정하지 않음. 정책은 주문·발주 흐름에서 정한다 |
| 확인 못 함 | 두 가지다. 아래 "확인 못 함과 확인 중" |
| 확인 중 | 두 가지다. 누른 결과를 아직 모를 때는 아래 "확인 못 함과 확인 중", 발주 요약을 처음 읽을 때는 아래 "처음 읽는 동안" |
| 가리킴 | 면: 주 버튼 `color.action.primary-bg-hover`, 테두리 버튼 `color.action.outline-bg-hover`, 이름 줄 `color.bg.row-hover`, 글자 버튼과 "닫기" `color.action.quiet-bg-hover`(F-051) |
| 초점 | `border.width.focus`, `color.border.focus`, 바깥으로 `border.offset.focus`(F-051) |
| 누름 | 면: 주 버튼 `color.action.primary-bg-pressed`, 테두리 버튼 `color.action.outline-bg-pressed`, 이름 줄 `color.bg.row-pressed`, 글자 버튼과 "닫기" `color.action.quiet-bg-pressed`(F-051) |
| 비활성 | 확정 화면에서는 쓰지 않는다. 누를 수 없는 버튼은 없앤다. 못 누르는 버튼이 필요해지면 결정표 G의 비활성을 따른다 |

### 처음 읽는 동안

머리에 이름만 두고 시각과 제목은 비운다. 그 아래에 빈 줄 세 묶음을 둔다. 모양은 [782:7233](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-7233)의 오른쪽 칸과 같고, 그림이 없는 휴대폰도 막대의 크기가 같다. 새 글은 적지 않는다.

| 자리 | 값 |
| --- | --- |
| 머리와 첫 묶음 사이 | PC `space.group`, 휴대폰 `space.group-detail` |
| 한 묶음 | 높이 64px. 막대는 위에 맞춘다 |
| 왼쪽 막대 둘 | 높이 12px, 사이 12px. 폭은 첫째와 셋째 묶음이 212px과 88px, 둘째 묶음이 156px과 116px |
| 오른쪽 끝 막대 하나 | 폭 80px, 높이 12px. 왼쪽 첫 막대와 같은 높이 |
| 막대의 면과 모서리 | `color.bg.skeleton`, `radius.badge` |

한 번 읽은 뒤 다시 읽는 동안에는 빈 줄로 바꾸지 않고 보던 내용을 그대로 둔다.

### 확인 못 함과 확인 중

| 언제 | 알리는 자리와 모양 | 없어지는 것 | 그대로 두는 것 |
| --- | --- | --- | --- |
| 누른 순간 확인하지 못해 보내지 않음 | 보내기 버튼이 있던 자리 위. 주문 늘어남의 알림과 같은 모양이고 버튼은 "다시 확인하기"로 바뀐다 | 방금 누른 발주서의 "빼기"와 "자세히", 보내기 안내 | 누르기 전의 건수와 머리의 시각. 누르지 않은 발주서와 저절로 나갈 발주의 버튼 |
| 보냈는지 아직 모름(확인 중) | 보내기 버튼이 있던 자리. clock-3은 `size.icon.sm`, 아이콘과 글자는 `color.text.tertiary`, 글자는 `typography.label` | 방금 누른 발주서의 "빼기"와 "자세히", 보내기 버튼과 안내 | 위와 같다 |
| 열어 둔 요약을 다시 확인하지 못함 | 제목 아래 `space.group`에 확인했던 시각을 말하는 글(`typography.label`, `color.text.tertiary`), 그 아래 `space.group-detail`에 "다시 확인하기", 다음 묶음과 `space.section` | 머리의 시각, 모든 발주서의 "빼기"와 "자세히", 보내기 버튼과 안내 | 발주서의 내용 |

- "방금 누른 발주서"는 보내기 버튼이 보내는 발주서 모두다. 파일로 전하는 발주와 저절로 나갈 발주는 들지 않는다
- 하나도 확인하지 못하면 이 블록을 보이지 않는다. 화면의 모양은 [DESIGN.md](../../DESIGN.md) 결정표 G를 따른다
- 휴대폰에서 열어 둔 요약을 다시 확인하지 못했을 때: 순서와 없어지는 것은 PC와 같다. 제목 아래 `space.stack`에 확인했던 시각을 말하는 글, 그 아래 `space.group-mobile`에 "다시 확인하기", 다음 묶음과 `space.group-detail`이다. 본문의 카드와 창이 같다. 창에서도 이 버튼을 창 아래로 내리지 않고, 창 아래의 버튼 자리는 없앤다. 접힌 묶음의 "펼치기"와 "접기"는 그대로 둔다
- 휴대폰에서 누른 순간 확인하지 못했을 때와 보냈는지 아직 모를 때의 모양은 확정 화면에 없어 아직 정하지 않음

## 동작

펼치기와 자세히

- 접고 펴는 자리는 발주서의 이름 줄 전체다. chevron만 누르게 하지 않는다. 저절로 나갈 발주와 내일 이후의 발주서는 접고 펴지 않는다
- "자세히"는 발주서 화면으로 간다. 이 자리에서 펼치지 않는다
- 접힌 묶음은 "펼치기"를 눌러 그 자리에서 편다. 펼친 것은 홈을 새로 열 때까지 그대로 둔다
- 펼치는 시간은 `motion.duration.expand`, 움직임은 `motion.easing.default`

보내기

- 보내기 버튼은 하나다. 밀린 발주와 오늘 보낼 발주 가운데 확인하고 보내는 것을 한 번에 보낸다. 파일로 전할 발주와 저절로 나갈 발주는 보내지 않는다
- "빼기"는 발주서마다 하나다. 상품 하나만 빼는 버튼은 두지 않는다. 뜻은 SERVICE_SPEC을 따른다
- 버튼의 제자리는 그 버튼이 보내는 마지막 발주서 바로 아래다. 붙는 규칙은 결정표 J와 같다

| 자리 | 버튼이 어디에 있나 | 확정 화면 |
| --- | --- | --- |
| PC, 제자리가 보임 | 제자리 | [782:5264](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-5264) |
| PC, 제자리가 칸 아래로 밀려 안 보임 | 칸 아래에 붙는다. 칸 폭 전체에 선을 두고 선 아래 16px에 버튼, 안내 아래 16px. 제자리까지 넘기면 제자리에 선다 | [675:2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=675-2) |
| 휴대폰 창 | 늘 창 아래 | [892:51222](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-51222) |
| 휴대폰 본문 | 늘 제자리. 화면에 붙이지 않는다 | [896:513](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=896-513) |

### 받은 발주 파일

- 이미 받은 파일에서 확인할 주문이 생기면 발주서 한 장마다 한 번 묻는다. 빼야 할 주문의 까닭은 취소됨 → 이미 발송됨 → 멈춰야 할 재발송 → 발송 확인 순서로 판정한다. 한 주문 줄에는 처음 맞는 사유 하나만 적고 한 번만 센다. 뺀 건수는 저장 결과로 보인다.
- ‘아직 안 전했어요’로 답하면 해당 줄을 뺀 최신 파일을 보인다. 발송 확인에 해당한 줄은 최신 홈에서 해당 상품주문의 할 일로 이어지고, 멈춰야 할 재발송은 기존 클레임 경로로 이어진다. 남은 주문이 없으면 결과에 0건을 보이고 파일 받기 동작을 숨긴다. 바탕의 보낼 발주는 0장이다.
- 답하기 전에 닫으면 원래 주문 수와 미답변 상태로 돌아온다. ‘이미 전했어요’로 답하면 원래 주문 수와 ‘전달함’을 남기고 물음을 닫는다. 해당 발주서 주문의 발송 확인은 열지 않는다.

[받은 발주 파일의 문답·빈 차수·복귀](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-5713) · [사유 재판정·제외 수·새 파일 개발 인계](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1947-20)

### 상품을 골랐을 때

| 누르는 것 | PC | 휴대폰 |
| --- | --- | --- |
| 상품 줄 | 오른쪽의 요약이 그 상품의 발주 내역으로 바뀐다 | 요약은 목록 위에 그대로 있고 내역은 아래에서 올라오는 창에 열린다 |
| "발주 요약 보기" | 오른쪽이 다시 요약으로 바뀐다 | 창이 닫히고 같은 화면의 요약 카드로 올라간다. 고른 표시는 남는다 |
| "닫기" | 없음 | 창이 닫히고 보던 자리로 돌아간다. 고른 표시는 남는다 |

- PC에서 요약이 칸보다 길면 요약만 제 칸 안에서 넘어간다. 휴대폰 본문은 화면 전체가 넘어간다
- `layout.stack-below` 아래에서 휴대폰 배치를 쓴다

## 접근성

- 휴대폰에서 이름 줄과 모든 버튼의 누르는 자리는 높이가 `size.control.touch-min` 이상이다
- 글자 대비는 `color.text.tertiary`, `color.text.link`, `color.status.caution-fg`, `color.action.primary-fg`의 대비 검사로 잰다
- 결과와 알림은 색만으로 알리지 않는다. 아이콘과 글을 함께 둔다
- 이름 줄은 접혔는지 펼쳐졌는지를 화면 읽기 도구에 알린다
- "빼기"와 "자세히"가 여러 번 나온다. 화면 읽기 도구가 어느 공급처의 것인지 함께 읽어야 한다. 읽는 말은 아직 정하지 않음
- 휴대폰의 창을 열고 닫을 때의 키보드와 초점은 Radix Primitives의 동작을 쓴다(결정표 K). 펼치거나 보낸 뒤의 초점은 아직 정하지 않음

## 올바른 예

- PC, 보낼 발주 3장 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-5264
- PC, 버튼이 칸 아래에 붙음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=675-2
- PC, 두 장 보낸 뒤 파일로 전할 발주만 남음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-8877
- PC, 발주 파일을 받은 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-9087
- PC, 모두 보낸 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-6419
- PC, 이미 보냄 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=851-6
- PC, 취소된 주문을 빼고 보냄 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=851-131
- PC, 주문이 늘어남 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=851-256
- PC, 누른 순간 확인하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=851-384
- PC, 보냈는지 확인 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=851-512
- PC, 열어 둔 요약을 다시 확인하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-7323
- PC, 여수를 뺀 직후 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1053-50388
- PC, 여수를 뺀 직후의 요약 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1053-50699
- PC, 오늘 보낸 발주를 편 줄 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=811-1588
- PC, 처음 읽는 동안의 빈 줄 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-7233
- 휴대폰 390, 오늘 보낸 발주의 줄 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-1460
- 휴대폰 390, 본문의 카드 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=896-513
- 휴대폰 390, 아래에서 올라온 창 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-51222
- 휴대폰 390, 두 장 보낸 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-52635
- 휴대폰 390, 모두 보낸 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=900-1202
- 휴대폰 390, 여수를 뺀 직후 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1058-50584
- 휴대폰 390, 여수를 뺀 직후의 요약 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1058-50895
- 세로 태블릿 768, 창 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=903-139

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-28 빠진 주문의 발송 확인과 최신 홈 복귀, 받은 파일에서 빼는 네 사유와 빈 차수·문답 뒤 복귀를 적음(F-061)
- 2026-12-25 가리킴, 누름, 초점의 색을 확정으로 바꾸고 이름 줄과 글자 버튼의 색을 적음(F-051)
- 2026-12-25 휴대폰의 창에서 가려진 것이 빈 여백뿐이면 버튼 위에 선을 두지 않는다고 적음
- 2026-12-25 처음 읽는 동안, 보내는 방법을 확인하지 못한 발주, 오늘 보낸 발주를 편 줄, 휴대폰의 편 묶음과 다시 확인하지 못했을 때를 적음. 그림이 없는 값은 디자인 총괄이 정함
- 2026-12-25 "빼기"를 누른 결과와, PC에서 누르는 자리가 겹친 곳을 적음(F-043)
- 2026-12-25 오너가 확정한 판매자 홈 v2에 맞춰 전체를 다시 씀. 이름을 "발주 요약"으로 바꾸고 보낼 발주를 장으로 셈. 사업자명 없이 나가는 발주를 알리는 줄은 없앰(F-042)
- 2026-12-24 첫 판. 오너가 확정한 여덟 장에서 옮김(F-024)
