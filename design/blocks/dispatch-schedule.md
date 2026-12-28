---
id: dispatch-schedule
name: 발주 시각과 쉬는 날
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50329
tokens: [color.text.tertiary, color.status.urgent-fg, space.related, typography.label, space.group-detail, color.text.link, size.sheet.max-height-ratio, color.bg.surface, border.color.field, typography.label-medium, color.text.primary, color.bg.selected, color.action.primary-bg, typography.label-strong, color.bg.canvas, typography.item-strong, color.text.secondary, typography.item, typography.title, radius.control, border.width.default, size.control.touch-min, color.action.switch-off-bg, space.tight, color.action.primary-fg, color.action.disabled-fg, border.color.subtle, size.icon.md, radius.surface, space.stack, space.box-inner, size.row.list, space.group, space.row-inner, radius.tile, size.control.button-mobile, size.detail.header, space.page, size.control.text-button, size.control.button, space.button-inner, space.section, size.row.detail, size.icon.sm, size.dialog.max-width, shadow.overlay, color.bg.scrim, color.action.outline-bg, color.action.outline-border, color.action.outline-fg, border.width.focus, color.border.focus, border.offset.focus, color.action.disabled-bg, color.bg.row-hover, color.bg.row-pressed, color.action.quiet-bg-hover, color.action.quiet-bg-pressed, color.action.primary-bg-hover, color.action.primary-bg-pressed, color.action.switch-off-bg-hover, color.action.switch-off-bg-pressed, color.action.outline-bg-hover, color.action.outline-bg-pressed, border.color.field-hover, color.bg.skeleton, radius.badge, color.status.caution-fg, layout.stack-below]
states: [기본, 보기만, 정하기 전, 시각 꺼짐, 끌 수 없음, 바꾸기 전, 바꿈, 저장할 수 없음, 불러오는 중, 확인하지 못함, 저장하는 중, 저장하지 못함, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 발주 시각과 쉬는 날

## 목적

이 공급처에 다음 발주가 언제 나가는지 먼저 알고, 발주하는 시각과 발주하지 않는 날을 한 화면에서 미리 정하게 한다. 저장하기 전에 옮겨지는 주문과 기한을 넘기는 주문을 보인다. 이 블록이 없으면 판매자가 공휴일마다 날짜를 따로 넣고, 주문이 밀린 것을 나중에 안다.

정책의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) BR-025다. 글의 원본은 [COPY](../../docs/COPY.md)의 "발주 시각과 쉬는 날(BR-025)"이다. 여기에는 보이는 모양과 화면의 움직임만 적는다. 이 문서의 버튼 이름은 어느 버튼인지 가리키는 이름이다.

휴대폰과 PC 모두 오너가 확정했다(휴대폰 F-048, PC와 휴대폰 새 화면 다섯 장과 누를 때의 색 F-051, 휴대폰 글자 F-052). 규칙과 색은 PC와 휴대폰이 같다. 글자와 크기는 따로 적지 않으면 휴대폰의 값이고, PC에서 다른 것은 아래 "PC"에 모았다.

## 쓰는 때

- 공급처의 발주 시각과 쉬는 날을 보거나 정할 때
- 설정에서 내 발주 시각과 쉬는 날을 정할 때

## 쓰지 않는 때

- 상품 하나만 발주 시각을 따로 정할 때 → [상품의 발주 설정과 공급처 바꾸기](product-dispatch.md)
- 오늘 보낼 발주를 확인하고 보낼 때 → [발주 요약](order-summary.md)
- 공급처 여러 곳을 골라 쉬는 날을 한 번에 넣을 때 → 공급처 목록에서 들어가는 화면. 확정 화면에 없어 아직 정하지 않음
- 공급처 상세와 설정 목록을 볼 때 → 확정 화면에 없어 아직 정하지 않음

## 구성

화면은 셋이고 뼈대가 같다. 이 절의 그림은 휴대폰이고, PC의 그림은 아래 "PC"에 있다.

| 화면 | 언제 | 다른 점 | 확정 화면 |
| --- | --- | --- | --- |
| 보기만 | 연결된 공급처가 등록함 | 스위치와 추가 줄이 없다. 공휴일 줄만 누를 수 있고, 누르면 이름과 날짜를 보는 창이 열린다 | [화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50285) · [쉬는 공휴일 창](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51497) |
| 직접 정하는 공급처 | 연결되지 않았거나 아직 등록하지 않음 | 스위치, 추가 줄, 고치는 창이 있다 | [연결되지 않음](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50329) · [전체 길이](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52377) · [등록 전](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50395) · [처음 정하기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50463) |
| 내 발주 시각과 쉬는 날 | 설정에서 들어감 | 적용할 공급처가 없다. 바뀌면 거래처에 알린다는 글이 있다. 켜진 시각이 하나는 남아야 한다 | [화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51479) · [전체 길이](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52443) |

위에서 아래로 읽는 순서다.

| 순서 | 자리 | 무엇 |
| --- | --- | --- |
| 1 | 돌아가기 줄 | 왼쪽에 chevron-left와 돌아갈 곳의 이름(공급처의 화면은 공급처 이름, 내 화면은 COPY를 따름), 오른쪽 끝에 확인한 시각 |
| 2 | 제목 | 화면 이름 |
| 3 | 누가 정하는지 | 공급처가 등록했는지, 직접 정해야 하는지. 초대할 수 있으면 "초대하기"가 있는 카드이고, 아니면 카드 없이 제목 아래의 글이다 |
| 4 | 다음 발주 | 카드. 이 화면에서 가장 큰 글이다. 보일 수 없을 때는 같은 자리에 같은 크기로 COPY의 다른 말이 온다 |
| 5 | 발주 시각 | 카드. 시각마다 한 줄, 맨 아래에 "발주 시각 추가" |
| 6 | 쉬는 날 | 카드. 발주 시각이 없는 요일, 공휴일, 날짜로 넣은 날의 순서로 한 줄씩, 맨 아래에 "쉬는 날 추가" |

### 발주 시각의 줄

- 왼쪽에 시각, 그 아래에 요일, 오른쪽 끝에 스위치다. 줄을 누르면 고치는 창, 스위치를 누르면 켜거나 끈다
- 끄면 시각과 요일이 모두 `color.text.tertiary`가 되고 요일 뒤에 꺼졌다는 말이 붙는다. 줄은 그 자리에 남는다
- 켜진 시각이 하나뿐인 내 화면에서 그 시각을 끄려 하면 창을 열지 않고 그 줄 아래에 까닭을 `color.status.urgent-fg`로 적는다. 스위치는 켜진 그대로다([화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51690) · [전체 길이](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52531)). 고치는 창에서 그 시각을 지우려 할 때도 지우기 창을 열지 않는다. "지우기" 바로 아래 `space.related`에 까닭을 가운데로 맞춰 `typography.label`과 `color.status.urgent-fg`로 적는다. 창이 글로 끝나므로 아래 여백은 `space.group-detail`이다. [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-51048) · [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50843). 꺼 둔 시각은 하나만 남았어도 지우기 창을 거쳐 지운다

### 쉬는 날의 줄

| 줄 | 모양 | 누르면 |
| --- | --- | --- |
| 발주 시각이 없는 요일 | 한 줄. `color.text.tertiary`, chevron 없음 | 누를 수 없는 글이다. 공급처의 화면과 내 화면, PC와 휴대폰이 같다. 발주 시각 묶음이 바로 위에 있어 갈 곳을 두지 않는다 |
| 공휴일, 고르기 전 | 물음과 오른쪽 끝의 "공휴일 고르기" 글자 버튼, 아래에 안내([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52760)) | 공휴일 고르기 |
| 공휴일, 고른 뒤 | 고른 수와 다음 공휴일, 아래에 적용할 공급처, 오른쪽 끝에 chevron-right([모든 공급처](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51709) · [이 공급처만](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51728)). 내 화면과 보기만 하는 화면에는 아랫줄이 없다 | 공휴일 고르기. 보기만 하는 화면은 쉬는 공휴일 창 |
| 새 공휴일이 생김 | 위의 줄 아래에 한 줄을 더한다. `color.text.link`([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51747)). 공휴일 고르기를 한 번 열면 없어진다 | 공휴일 고르기 |
| 이름이 있는 날 | 이름, 아래에 날짜. 매년 반복과 적용할 공급처는 날짜 줄에 이어 적는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-50828)) | 고치는 창 |
| 이름이 없는 날 | 한 줄. 날짜나 매월의 값만 | 고치는 창 |
| 이름이 긴 날 | 이름을 줄이지 않고 두 줄로 바꾼다. chevron은 줄의 세로 가운데([40자 이름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51089)) | 고치는 창 |

### 공휴일 고르기

위에서부터 안내와 "모두 고르기", 공휴일 버튼, 버튼 아래의 안내, 적용할 공급처, 저장 전에 보이는 상자, 저장이다. 창의 높이는 화면의 `size.sheet.max-height-ratio`로 고정해 고르는 동안 창이 커지거나 줄지 않는다.

버튼은 한 줄에 셋이고 두 줄 글이다. 위가 이름, 아래가 날짜다. 여러 개를 함께 고른다.

| 버튼의 상태 | 면 | 테두리 | 이름 | 날짜 | 확정 화면 |
| --- | --- | --- | --- | --- | --- |
| 고르지 않음 | `color.bg.surface` | `border.color.field` | `typography.label-medium`, `color.text.primary` | `typography.label`, `color.text.tertiary` | [열었을 때](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52827) |
| 고름 | `color.bg.selected` | `color.action.primary-bg` | `typography.label-strong`, `color.text.link` | `typography.label`, `color.text.link` | [네 개 고름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970) · [끝까지 넘김](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-53121) |
| 새로 생김 | 고르지 않음과 같다. 목록 맨 위에 제목과 안내를 따로 두고 폭을 가득 채운다 | 같음 | 같음 | 같음 | [새 공휴일](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-52069) |
| 날짜 미정, 하나 | 고르지 않음과 같다. 두 칸 폭을 쓴다 | 같음 | 같음 | 날짜 자리에 날짜가 나오면 넣는다는 문장 | [네 개 고름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970) |
| 날짜 미정, 둘 이상 | 고르지 않음과 같다. 저마다 한 칸을 쓴다 | 같음 | 같음 | 날짜 자리에 짧은 말. 문장은 버튼 아래에 한 번만 | [날짜 미정 셋](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-52294) |

- 새 공휴일은 꺼진 채로 나온다. 그날이 지날 때까지 창 맨 위에 남는다
- "모두 고르기"는 맨 위의 새 공휴일까지 켠다. 모두 골라져 있으면 "모두 빼기"로 바뀐다. 새 공휴일만 꺼져 있어도 "모두 고르기"다([모두 고름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-50669) · [끝까지 넘김](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-50823))
- 버튼 아래의 안내는 날짜 미정, 대체공휴일, 원래 발주가 없는 날이다. 방금 뺀 날이 직접 넣은 쉬는 날이라 남으면 그 말이 대체공휴일보다 위에 온다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-51845)). 나오는 때는 COPY를 따른다
- "이 공급처만"으로 바꾸면 고른 것은 그대로이고 두 칸 아래의 안내가 바뀐다([바꾼 직후](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-50977) · [추석 연휴를 뺌](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-51193)). 다시 모든 공급처로 돌리면 따로 고른 목록이 없어진다는 말이 저장 위의 상자에 나온다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-51409))
- 내 화면에는 적용할 공급처가 없고 그 자리에 공휴일 이름이 거래처에도 보인다는 글이 온다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-52516))
- 저장하면 창이 닫히고 공휴일 줄과 다음 발주가 바뀐다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-53272))

### 저장 전에 보이는 것

`color.bg.canvas` 상자에 저장하면 바뀌는 것을 적는다. 첫 줄은 저장한 뒤의 다음 발주다. 바뀌는 것이 없는 줄은 두지 않는다.

| 무엇 | 모양 | 확정 화면 |
| --- | --- | --- |
| 다음 발주 | `typography.item-strong`, `color.text.primary` | 아래 모두 |
| 옮겨지는 주문, 발주 하나 | 전과 지금을 말하는 한 문장. 펼치기가 없다. 보고 있는 공급처의 것이 아니면 문장 앞에 공급처 이름을 붙인다 | [시각 추가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50510) · [하루 추가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50713) |
| 옮겨지는 주문, 발주 둘 이상 | 모든 공급처를 더한 한 줄과 오른쪽 끝의 "펼치기" | [뒤로](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970) · [앞당김](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-51629) |
| 펼친 줄 | 발주마다 두 줄. 위에 공급처와 주문 수, 아래에 전 → 지금. "펼치기"는 "접기"가 된다 | [두 개](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-50345) · [넷 이상](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1146-50505) |
| 기한을 넘기는 주문 | 한 줄. `color.status.urgent-fg`. 접어도 늘 보인다 | [그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970) |
| 발주가 오래 없는 기간 | 두세 줄 | [공휴일](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970) · [끝나지 않는 기간](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51317) |
| 함께 바뀌는 공급처 수, 거래처에 알림 | 한 줄이나 두 줄 | [여름휴가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51781) · [내 쉬는 날](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51567) |

- 펼친 줄의 차례: 보고 있는 공급처가 맨 앞이고 나머지는 시각 차례다. 세 발주까지 보이고, 더 있으면 남은 발주 수와 주문 수를 한 줄로 적는다. 전 → 지금에서는 바뀐 쪽만 `typography.label-strong`과 `color.text.primary`다
- 공휴일 고르기에서는 상자가 둘이다. 다음 발주, 옮겨지는 주문, 기한을 넘기는 주문은 저장 버튼과 함께 창 아래에 고정한다. 발주가 오래 없는 기간과 함께 바뀌는 공급처 수는 넘어가는 내용의 맨 끝에 있다. 내 화면의 거래처에 알린다는 글은 고정한 쪽에 있다
- 나머지 창은 상자가 하나이고 저장 버튼과 함께 창 아래에 고정한다

### 발주 시각 추가와 고치기

시각 칸 하나와 요일 버튼 일곱 개다. 요일은 여러 개를 고른다([추가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50510) · [고치기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50611)).

### 쉬는 날 추가와 고치기

맨 위에서 셋 가운데 하나를 고른다. 그 아래의 이름과 적용할 공급처는 같다. 내 화면에는 적용할 공급처가 없고 이름 칸 아래에 누가 볼 수 있는지 적는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51567)).

| 고르는 것 | 넣는 자리 | 확정 화면 |
| --- | --- | --- |
| 하루나 기간 | 시작과 끝 칸. 칸을 누르면 바로 아래에 달력이 펴지고 누른 칸의 테두리가 `color.action.primary-bg`가 된다. 끝이 다른 해면 해를 함께 적는다. 달력 아래에 매년 반복 스위치 | [하루](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50713) · [달력](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50822) · [달력, 전체 길이](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52621) · [모든 공급처의 기간](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51781) |
| 매월 날짜 | 날짜 버튼. 여러 개를 고른다. 마지막 날은 끝줄의 남은 폭을 채운다 | [그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51034) |
| 매월 몇째 요일 | 몇째와 요일. 저마다 여러 개를 고른다 | [그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51202) |

매년 반복

- "하루나 기간"에만 있다([꺼짐](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-50401) · [켬](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-54030)). 1년보다 짧은 기간에만 켤 수 있다. 1년 이상인지 셈하는 규칙은 SERVICE_SPEC을 따른다
- 1년 이상인 기간에 켜면 스위치는 켜진 채로 두고 바로 아래에 까닭을 `color.status.urgent-fg`로 적는다. 저장을 누를 수 없다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1159-50394))
- 해마다 날짜가 다른 공휴일과 겹치면 같은 자리에 안내와 "공휴일 고르기" 글자 버튼을 둔다. 글은 `color.text.secondary`이고 저장은 막지 않는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-50647))
- 2월 29일은 같은 자리에 안내만 둔다. 버튼은 없다. 그림은 없고 디자인 총괄이 정한 자리다

고칠 때는 적용할 공급처를 고르지 않고 글로만 보인다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51892)).

### 끄기, 켜기, 지우기

| 무엇 | 창을 여는 때 | 확정 화면 |
| --- | --- | --- |
| 끄기 | 바뀌는 것이 있을 때만. 없으면 바로 꺼진다 | [끄기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51329) · [끈 뒤](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51411) · [마지막 시각](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52080) · [끈 뒤](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52310) |
| 켜기 | 바뀌는 것이 있을 때만. 없으면 바로 켜진다 | [켜기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52163) |
| 지우기 | 늘 연다. 고치는 창의 맨 아래 "지우기"를 누르면 이 창이 된다 | [쉬는 날 지우기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-51998) · [지운 뒤](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52249) · [40자 이름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-51162) |

첫 줄은 바꾸는 값이고(`typography.item-strong`, `color.text.primary`), 그 아래에 저장 전에 보이는 것과 같은 상자, 맨 아래에 주 버튼 하나다. 함께 바뀌는 것이 없으면 상자를 두지 않는다. 닫는 버튼은 창 이름 옆의 "닫기" 하나다. "취소"를 따로 두지 않는다. 지우기의 주 버튼도 색은 `color.action.primary-bg`다.

### 글자와 색

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 돌아가기 줄의 이름 | `typography.item` | `color.text.secondary`. chevron-left도 같은 색 |
| 돌아가기 줄의 시각 | `typography.label` | `color.text.tertiary` |
| 화면 제목 | `typography.title` | `color.text.primary` |
| 누가 정하는지 알리는 글 | `typography.label` | `color.text.secondary`. 초대 버튼 옆의 글은 `color.text.tertiary` |
| "다음 발주"라는 이름 | `typography.label-strong` | `color.text.tertiary` |
| 다음 발주의 값 | `typography.title` | `color.text.primary` |
| 창 이름 | `typography.title` | `color.text.primary` |
| 카드의 묶음 이름 | `typography.label-strong` | `color.text.tertiary` |
| 달력의 달 | `typography.item-strong` | `color.text.primary` |
| 발주 시각 | `typography.title` | `color.text.primary`. 꺼지면 `color.text.tertiary` |
| 발주 시각의 요일 | `typography.label` | `color.text.secondary`. 꺼지면 `color.text.tertiary` |
| 쉬는 날 줄의 이름이나 값 | `typography.item` | `color.text.primary` |
| 쉬는 날 줄의 아랫줄, 발주 시각이 없는 요일 | `typography.label` | `color.text.tertiary` |
| 새 공휴일이 생겼다는 줄 | `typography.label-strong` | `color.text.link` |
| 추가 줄, "초대하기", 줄과 안내 옆의 "공휴일 고르기" | `typography.item-strong` | `color.text.link`. plus도 같은 색 |
| "모두 고르기", "펼치기", "접기" | `typography.label-strong` | `color.text.link` |
| 칸 이름 | `typography.label-strong` | `color.text.secondary` |
| 칸에 적은 값 | `typography.item` | `color.text.primary` |
| 창 안의 안내 | `typography.label` | `color.text.tertiary` |
| 저장을 막는 까닭, 기한을 넘기는 주문 | `typography.label` | `color.status.urgent-fg` |
| 새 공휴일의 제목 | `typography.label-strong` | `color.text.primary` |
| 상자의 둘째 줄부터 | `typography.label` | `color.text.secondary` |
| 펼친 줄의 공급처와 주문 수 | `typography.label-medium` | `color.text.primary` |
| 펼친 줄 끝의 남은 발주 | `typography.label` | `color.text.tertiary` |
| 고치는 창의 "지우기" | `typography.item-strong` | `color.status.urgent-fg` |

### 고르는 버튼과 스위치

고르는 버튼은 모두 모서리 `radius.control`, 테두리 `border.width.default`다. 고르면 면 `color.bg.selected`, 테두리 `color.action.primary-bg`, 글자 `color.text.link`다.

| 버튼 | 크기 | 고르지 않은 글자 | 고른 글자 |
| --- | --- | --- | --- |
| 공휴일 | 위 표. 높이 52px, 사이 `space.related` | 위 표 | 위 표 |
| 요일, 매월 날짜 | 44px 정사각형. 일곱 개를 줄의 양 끝에 맞춰 고르게 둔다. 줄 사이 `space.related` | `typography.label`, `color.text.secondary` | `typography.label-strong` |
| 몇째 | 폭 64px, 높이 `size.control.touch-min`. 다섯 개를 양 끝에 맞춘다 | `typography.label`, `color.text.secondary` | `typography.label-strong` |
| 하나만 고르는 칸(쉬는 날의 종류, 적용할 공급처) | 높이 `size.control.touch-min`, 폭을 똑같이 나눔. 바탕 `color.bg.canvas` | `typography.label`, `color.text.secondary`. 면과 테두리 없음 | `typography.label-strong` |

고르지 않은 버튼은 하나만 고르는 칸을 빼고 면 `color.bg.surface`, 테두리 `border.color.field`다.

- 스위치: 폭 44px, 높이 28px, 모서리 16px. 누르는 자리는 `size.control.touch-min` 정사각형이다. 켜짐의 면은 `color.action.primary-bg`, 손잡이는 지름 20px의 `color.bg.surface`이고 가장자리와 4px 떨어진다. 꺼짐의 면은 `color.action.switch-off-bg`이고 손잡이는 켜짐과 같다
- 달력: 한 칸의 높이 `size.control.touch-min`, 줄 사이 `space.tight`, 요일 줄의 높이 24px. 시작과 끝 날은 면 `color.action.primary-bg`, 글자 `typography.item-strong`과 `color.action.primary-fg`, 모서리 `radius.control`이다. 그 사이의 날은 면 `color.bg.selected`, 글자 `typography.label-strong`과 `color.text.link`, 모서리 없음이다. 나머지 날은 `typography.label`과 `color.text.secondary`, 요일은 `color.text.tertiary`다. 이전 달과 다음 달 버튼의 누르는 자리는 `size.control.touch-min` 정사각형이다
- 달력에서 고를 수 없는 날: 오늘보다 앞선 날은 누를 수 없다. 글자는 `typography.label`과 `color.action.disabled-fg`이고 면과 테두리가 없다. 오늘은 고를 수 있다. 이번 달을 보고 있으면 이전 달 버튼도 누를 수 없고 색은 `color.action.disabled-fg`다. 고치는 기간이 앞 달에 시작했을 때만 앞 달로 갈 수 있다. PC와 휴대폰이 같다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1236-50398). 휴대폰 그림은 없다)
- 이미 시작한 기간을 고칠 때: 시작은 원래 날짜로 둘 수 있고, 바꾸면 오늘부터 고른다. 끝은 오늘부터 고른다. 원래 시작 날은 오늘보다 앞이어도 시작 날의 모양 그대로다

### 간격과 크기

값은 Figma의 Auto Layout에서 읽었다. px로 적은 값은 맞는 토큰이 아직 없는 값이다. 선은 모두 `border.width.default`와 `border.color.subtle`이다.

화면

| 자리 | 값 |
| --- | --- |
| 바탕 | `color.bg.canvas`. 카드는 화면 양쪽에서 12px, 마지막 카드 아래 24px |
| 돌아가기 줄 | 높이 `size.control.touch-min`, 좌우 12px. 아이콘 `size.icon.md`, 글과의 사이 `space.tight` |
| 제목 | 높이 40px, 좌우 12px |
| 카드 | 면 `color.bg.surface`, 모서리 `radius.surface`, 좌우 `space.group-detail`. 카드 사이 `space.stack` |
| 누가 정하는지, 카드 | 위 `space.box-inner`, 아래 4px. 초대 줄의 높이 `size.control.touch-min` |
| 누가 정하는지, 글만 | 제목과 `space.related`, 좌우 12px, 첫 카드와 20px |
| 다음 발주 카드 | 위아래 14px, 이름과 값 사이 `space.tight` |
| 발주 시각과 쉬는 날 카드 | 위 `space.box-inner`, 아래 4px. 추가 줄이 없으면 아래 12px. 묶음 이름과 첫 줄 사이 `space.related` |
| 두 줄짜리 줄 | 높이 `size.row.list`, 아래에 선 |
| 한 줄짜리 줄 | 높이 48px, 아래에 선 |
| 카드의 마지막 줄 | 뒤에 아무것도 없으면 아래에 선을 두지 않는다. PC는 묶음의 마지막 줄 아래에도 선을 둔다 |
| 새 공휴일이 있는 공휴일 줄 | 높이 84px |
| 이름이 두 줄인 줄 | 높이는 내용에 맞춤. 위아래 11px, 글과 오른쪽 끝 사이 30px |
| 공휴일을 고르기 전의 줄 | 물음 줄의 높이 `size.control.touch-min`, 안내 아래 12px |
| 추가 줄 | 높이 48px, plus `size.icon.md`, 글과의 사이 6px |
| chevron-right | `size.icon.md`, `color.text.tertiary` |
| 끌 수 없는 까닭 | 줄과 `space.related`, 아래 20px 뒤에 선. 그 줄의 아래 선은 두지 않는다 |

창

| 자리 | 값 |
| --- | --- |
| 창의 면, 폭, 높이, 머리, "닫기", 버튼 자리 | [발주 요약](order-summary.md)의 "휴대폰의 창"과 같다 |
| 묶음 사이 | `space.group`. 마지막 묶음과 상자나 버튼 사이도 같다 |
| 칸 이름, 칸이나 버튼, 아래 글의 사이 | `space.related` |
| 입력 칸 | 높이 `size.control.touch-min`, 좌우 `space.row-inner`, 모서리 `radius.control`, 면 `color.bg.surface`, 테두리 `border.width.default`와 `border.color.field` |
| 시작과 끝 칸 | 나란히 같은 폭, 사이 12px |
| 매년 반복 줄 | 높이 `size.control.touch-min`. 아래 글과 `space.related` |
| 안내와 "모두 고르기" 줄 | 높이 `size.control.touch-min` |
| 공휴일 버튼 묶음 | 위아래 12px |
| 버튼 아래의 안내가 여럿일 때 | 사이 `space.tight` |
| 새 공휴일 묶음 | 위 12px, 아래 4px. 안내와 버튼 사이 `space.related` |
| 저장 전 상자 | 면 `color.bg.canvas`, 모서리 `radius.tile`, 안쪽 `space.box-inner`, 줄 사이 `space.related`. 버튼과 `space.stack` |
| 펼치는 줄이 있는 상자 | 옮겨지는 주문 줄의 높이가 `size.control.touch-min`이고 줄 사이를 따로 띄우지 않는다. 이 줄이 상자의 마지막이면 상자의 아래 안쪽은 4px |
| 펼친 줄 | 발주 사이 `space.stack`, 두 줄은 붙인다. 기한을 넘기는 줄과 12px |
| 끄기, 켜기, 지우기의 첫 줄 | 아래 12px |
| 저장, 끄기, 켜기, 지우기 버튼 | 높이 `size.control.button-mobile`, 안쪽 폭을 모두 채움, 모서리 `radius.control`, 면 `color.action.primary-bg`, 글자 `typography.item-strong`과 `color.action.primary-fg` |
| 고치는 창의 "지우기" | 저장 아래 24px, 높이 `size.control.touch-min`, 폭을 모두 채움, 글자는 가운데 |
| 쉬는 공휴일 창의 한 줄 | 높이 48px. 이름은 왼쪽(`typography.item`), 날짜는 오른쪽 끝(`typography.label`, `color.text.tertiary`). 줄 사이에만 선. 목록과 대체공휴일 글 사이 12px |

### PC

오른쪽 상세 칸 안에서 보고 고친다. 창을 띄우지 않는다. 칸 안에는 카드를 두지 않고 흰 면 하나에 묶음을 쌓는다. 가운데 공급처 목록의 모양은 임시이고 공급처 흐름에서 정한다.

| 화면 | 확정 화면 |
| --- | --- |
| 직접 정하는 공급처 | [기본](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50325) · [넘긴 모습](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50326) · [등록 전](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50340) · [처음 정하기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50390) · [공휴일 고르기 전](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50444) · [마지막 시각을 끈 뒤](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50502) |
| 보기만 | [화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50388) · [쉬는 공휴일](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50566) |
| 내 발주 시각과 쉬는 날 | [화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50632) · [쉬는 날 추가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50709) · [공휴일 고르기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50884) · [하나 남은 시각을 끄려 함](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50763) · [하나 남은 시각을 지우려 함](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50843) |
| 발주 시각 | [추가](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50696) · [고치기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1223-50376) · [끄기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1222-63071) · [마지막 시각 끄기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1223-50417) · [켜기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1223-50458) |
| 공휴일 고르기 | [열었을 때](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50340) · [네 개 고름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50521) · [펼침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50599) · [모두 고름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50429) · [이 공급처만](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50520) · [모든 공급처로 되돌림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50609) · [앞당겨짐](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50702) · [직접 넣은 날이 남음](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50791) · [새 공휴일](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50882) · [날짜 미정 셋](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1225-50978) · [창 폭 960](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1209-51109) |
| 쉬는 날 | [하루](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-50334) · [기간과 달력](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50768) · [매월 날짜](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-50491) · [매월 몇째 요일](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-50716) · [매년 반복](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-50899) · [설 연휴와 겹침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-51056) · [1년 이상](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-51218) · [이름이 김](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-51377) · [여러 곳에 걸린 날 고치기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-51533) · [지우기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1224-51692) |

고치는 자리

- 줄, 추가, 스위치를 누르면 오른쪽 상세 칸이 고치는 화면으로 바뀐다. 가운데 목록과 고른 줄은 그대로다. 저장하면 이 칸이 발주 시각과 쉬는 날로 돌아온다
- 끄기, 켜기, 지우기도 오른쪽 칸이 바뀐다. 바뀌는 것이 없어 바로 꺼지거나 켜지는 때는 휴대폰과 같다. 가운데 창에 띄우면 끄려는 시각이 창에 가린다
- 닫는 버튼이 따로 없다. 맨 위 줄의 "‹"로 돌아간다
- 화면 가운데 창은 고친 것을 저장하지 않고 나가려 할 때 하나뿐이다. 아래 "나가기 전에 묻는 창"

맨 위 줄

- 높이 `size.detail.header`. 글은 칸 위에서 28px 아래에서 시작하고 좌우는 `space.page`다. 큰 글은 이 줄 바로 아래에서 시작한다. 기본 화면과 고치는 화면이 같다
- 칸 위에 붙어 넘겨도 늘 보인다. 넘겼을 때만 아래에 선을 둔다(`border.width.default`, `border.color.subtle`)
- 누르는 글은 `typography.label-strong`과 `color.text.link`다. chevron-left는 `size.icon.md`이고 같은 색이며 글과의 사이는 `space.tight`다. 누르는 자리의 높이는 `size.control.text-button`이다
- 오른쪽 끝에 확인한 시각을 둔다(`typography.label`, `color.text.tertiary`). 고치는 화면에는 두지 않는다

| 화면 | 맨 위 줄 | 누르면 |
| --- | --- | --- |
| 공급처의 기본 화면 | "‹ {공급처}" | 그 공급처의 상세 |
| 공급처의 고치는 화면 | "‹ {공급처} / 발주 시각과 쉬는 날". 모두 누르는 글이고 "/" 앞뒤는 빈칸 하나다 | 발주 시각과 쉬는 날 |
| 내 기본 화면 | "‹ 설정" 뒤에 "/"와 화면 이름을 잇는다. "‹ 설정"만 누르는 글이다. "/"와 화면 이름은 `typography.label-strong`과 `color.text.tertiary`이고 "/" 앞뒤는 `space.stack`이다. 가리킴의 면과 초점 선은 "‹ 설정"만 감싼다 | 설정 |
| 내 고치는 화면 | "‹"와 화면 이름. 모두 누르는 글이다 | 내 발주 시각과 쉬는 날 |

저장의 자리

- 결정표 J를 따른다. 저장이 칸 안에 보이면 제자리에 두고, 넘칠 때만 저장 전 상자와 함께 칸 아래에 붙인다. 붙은 자리는 위에 선, 안쪽은 위 `space.box-inner`, 좌우 `space.page`, 아래 24px이다
- 공휴일 고르기의 상자 둘은 저장이 붙지 않으면 나란히 이어지고 사이가 `space.related`다
- 저장, 끄기, 켜기, 지우기 버튼은 왼쪽에 두고 폭은 글에 맞춘다. 높이 `size.control.button`, 좌우 `space.button-inner`. 상자와 `space.stack`
- 고치는 화면의 "지우기"는 저장 아래 `space.stack`에 왼쪽을 맞춘 글자 버튼이다. 지울 수 없는 까닭은 그 아래 `space.related`에 왼쪽을 맞춘다

휴대폰과 다른 글자

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 다음 발주 | `typography.title`. 이름과 값을 한 줄에 적는다 | `color.text.primary` |
| 고치는 화면의 이름 | `typography.title` | `color.text.primary` |
| 발주 시각 | `typography.item-strong`. 요일은 같은 줄의 오른쪽에 온다 | 휴대폰과 같음 |
| 추가 줄, "초대하기", "지우기" | `typography.label-strong` | 휴대폰과 같음 |

휴대폰과 다른 간격과 크기

| 자리 | 값 |
| --- | --- |
| 칸의 안쪽 | 좌우와 아래 `space.page` |
| 기본 화면의 묶음 사이 | `space.section`. 다음 발주와 누가 정하는지는 한 묶음이고 사이가 `space.stack` |
| 묶음 이름과 첫 줄, 마지막 줄과 추가 줄 | `space.stack` |
| 시각 줄, 한 줄짜리 쉬는 날 줄, 쉬는 공휴일 한 줄 | 높이 `size.row.detail`, 아래에 선. 시각이나 공휴일 이름의 폭 124px, 그 옆에 요일이나 날짜. 사이 `space.stack` |
| 두 줄짜리 쉬는 날 줄 | 높이 `size.row.list`, 아래에 선 |
| 끌 수 없는 까닭 | 시각 줄 바로 아래에 붙이고 `space.box-inner` 뒤에 선. 시각 줄의 아래 선은 두지 않는다 |
| chevron-right | `size.icon.sm` |
| 글자 버튼(추가, "초대하기", "모두 고르기", "펼치기", "지우기") | 높이 `size.control.text-button`. plus와 글 사이 `space.tight` |
| 고치는 화면의 묶음 사이 | `space.group` |
| 하나만 고르는 칸 | 높이 `size.control.button` |
| 발주 시각의 입력 칸 | 폭 96px. 높이는 휴대폰과 같다 |
| 매년 반복 줄, 안내와 "모두 고르기" 줄, 옮겨지는 주문 줄 | 높이 `size.control.text-button` |
| 요일, 매월 날짜, 몇째 버튼 | 크기는 휴대폰과 같다. 왼쪽부터 놓고 사이 `space.related`. 매월 날짜는 한 줄에 일곱이고 "마지막 날"의 폭은 200px |
| 공휴일 버튼 | 한 줄에 넷. 한 칸이 104px보다 좁아지면 셋. 위의 안내와 아래의 글과는 `space.stack` |
| 새 공휴일과 날짜 미정 | 새 공휴일 하나는 줄을 가득 채운다. 날짜 미정은 하나면 두 칸, 둘 이상이면 저마다 한 칸 |
| 이전 달과 다음 달 버튼 | `size.control.text-button` 정사각형. 달력은 칸의 폭을 채우고 줄 높이는 휴대폰과 같다 |

긴 이름은 칸의 폭에 들어가면 한 줄이고, 넘치면 휴대폰처럼 두 줄이 된다.

### 나가기 전에 묻는 창

묻는 때는 아래 "저장하지 않고 나갈 때"에 있다. 글은 COPY의 "저장하지 않고 나가기"다.

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 창 | 화면 가운데. 폭 `size.dialog.max-width`, 면 `color.bg.surface`, 모서리 `radius.tile`, 그림자 `shadow.overlay`, 뒤는 `color.bg.scrim`([화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1209-50621)) | 고치던 창 위에 아래에서 올라오는 창. 면, 폭, 위쪽 모서리, 뒤의 색은 고치는 창과 같다. 고치던 창도 함께 어두워진다([화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1209-50935)) |
| 안쪽 | 네 쪽 24px | 위와 좌우 `space.group-detail`, 아래 `space.box-inner` |
| 묻는 글 | `typography.title`, `color.text.primary` | 같음 |
| 아래 글 | `typography.label`, `color.text.secondary`. 묻는 글과 `space.related` | 같음 |
| 글과 버튼 사이 | 24px | `space.group` |
| 버튼 | 왼쪽부터 "나가기", "계속 고치기". 폭은 글에 맞춤. 높이 `size.control.button`, 사이 `space.related` | 같은 폭의 두 버튼. 높이 `size.control.button-mobile`, 사이 `space.related` |

- "나가기"는 테두리 버튼(`color.action.outline-bg`, `color.action.outline-border`, `color.action.outline-fg`), "계속 고치기"는 주 버튼이다. 글자는 `typography.item-strong`이다
- 창 이름 옆의 "닫기"는 두지 않는다. 처음 초점은 "계속 고치기"에 둔다. Esc와 창 바깥을 누르는 것은 "계속 고치기"와 같다

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 켜진 시각이 있고 다음 발주가 보인다 |
| 보기만 | 스위치, 추가 줄, 누르는 표시가 없다. 공휴일 줄에만 chevron-right가 있다 |
| 정하기 전 | 다음 발주 자리에 COPY의 다른 말이 온다. 발주 시각 카드에는 추가 줄만 있다. 발주 시각이 없는 요일 줄은 숨긴다 |
| 시각 꺼짐 | 위 "발주 시각의 줄". 켜진 시각이 하나도 없으면 다음 발주는 정하기 전과 같다 |
| 끌 수 없음 | 내 화면에서 켜진 시각이 하나일 때. 그 줄 아래에 까닭을 적는다 |
| 바꾸기 전 | 고치는 창과 공휴일 고르기를 열었을 때. 저장이 비활성이다. 바꿨다가 처음 값으로 되돌려도 같다 |
| 바꿈 | 값이 처음과 다르면 저장을 누를 수 있다. "이 공급처만"으로 바꾼 것도 바꾼 것이다. 고른 공휴일이 같아도 누를 수 있다 |
| 저장할 수 없음 | 저장이 비활성이고 까닭을 그 칸 바로 아래에 `color.status.urgent-fg`로 적는다. 이름이 40자를 넘으면 칸의 테두리도 `color.status.urgent-fg`이고, 적은 글이 다 보이게 칸이 두 줄로 커진다([이름이 김](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1148-50906) · [1년 이상](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1159-50394)). 내 화면에서 1년 안에 발주하는 날이 없으면 어느 한 칸의 잘못이 아니므로 저장 위 상자의 첫 줄, 다음 발주 자리에 까닭을 `color.status.urgent-fg`로 적는다. 이 경우의 그림은 없다 |
| 불러오는 중 | 아래 "읽는 동안과 저장하는 동안"([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-50973) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50763)) |
| 확인하지 못함 | 아래 "읽는 동안과 저장하는 동안"([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1207-50937) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50855)) |
| 저장하는 중 | 아래 "읽는 동안과 저장하는 동안"([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-51054). 휴대폰 그림은 없고 규칙은 같다) |
| 저장하지 못함 | 아래 "읽는 동안과 저장하는 동안"([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1226-51105) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50927)) |
| 가리킴 | 아래 "가리킴, 누름, 초점"(F-051) |
| 초점 | `border.width.focus`, `color.border.focus`, 바깥으로 `border.offset.focus`. 공급처 목록의 줄만 안쪽으로 `border.offset.focus`(F-051) |
| 누름 | 아래 "가리킴, 누름, 초점"(F-051) |
| 비활성 | 저장 버튼과, 누른 뒤 결과를 기다리는 버튼. 면 `color.action.disabled-bg`, 글자 `color.action.disabled-fg`, 테두리 없음. 못 누르는 글자 버튼은 바탕 없이 글자만 `color.text.tertiary`다. 달력의 못 누르는 날은 글자만 `color.action.disabled-fg`다 |

### 가리킴, 누름, 초점

오너가 [상태 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1229-50384)에서 보고 확정했다(F-051). PC와 휴대폰이 같다. 가리킴은 마우스가 있을 때만 있다.

| 누르는 것 | 가리킴 | 누름 |
| --- | --- | --- |
| 공급처 목록의 줄 | 면 `color.bg.row-hover` | 면 `color.bg.row-pressed` |
| 공급처 목록의 고른 줄 | 그대로 | 그대로 |
| "‹" 줄 | 면 `color.action.quiet-bg-hover` | 면 `color.action.quiet-bg-pressed` |
| 시각 줄, 쉬는 날 줄 | 면 `color.bg.row-hover` | 면 `color.bg.row-pressed` |
| 스위치, 켜짐 | 면 `color.action.primary-bg-hover` | 면 `color.action.primary-bg-pressed` |
| 스위치, 꺼짐 | 면 `color.action.switch-off-bg-hover` | 면 `color.action.switch-off-bg-pressed`. 가리킴과 같은 값이다 |
| 공휴일, 요일, 날짜, 몇째 버튼, 고르지 않음 | 면 `color.action.outline-bg-hover` | 면 `color.action.outline-bg-pressed` |
| 공휴일, 요일, 날짜, 몇째 버튼, 고름 | 면은 그대로, 테두리와 글자만 `color.action.primary-bg-hover` | 면은 그대로, 테두리와 글자만 `color.action.primary-bg-pressed` |
| 하나만 고르는 칸, 고르지 않은 쪽 | 면 `color.action.quiet-bg-hover` | 면 `color.action.quiet-bg-pressed` |
| 하나만 고르는 칸, 고른 쪽 | 그대로 | 그대로 |
| 달력의 날 | 면 `color.action.outline-bg-hover` | 면 `color.action.outline-bg-pressed` |
| 달력의 시작과 끝 날. 이미 시작한 기간의 시작 날도 같다 | 면 `color.action.primary-bg-hover` | 면 `color.action.primary-bg-pressed` |
| 달력에서 시작과 끝 사이의 날 | 그대로 | 그대로 |
| 입력 칸, 눌러서 여는 칸(날짜, 시각, 택배사) | 면은 그대로, 테두리만 `border.color.field-hover` | 가리킴과 같다 |
| 글자 버튼("모두 고르기", "초대하기", 추가, "펼치기", "지우기"), "닫기" | 면 `color.action.quiet-bg-hover` | 면 `color.action.quiet-bg-pressed` |
| 주 버튼 | 면 `color.action.primary-bg-hover` | 면 `color.action.primary-bg-pressed` |
| 테두리 버튼 | 면 `color.action.outline-bg-hover` | 면 `color.action.outline-bg-pressed` |

- 초점은 모두 위 상태 표와 같다. 글을 넣는 동안의 입력 칸도 초점의 모양이다
- 면이 넓어지는 폭: "‹" 줄과 글자 버튼은 글 양옆으로 `space.related`, 시각 줄과 쉬는 날 줄은 줄 양옆으로 `space.row-inner`. 글의 자리는 움직이지 않는다
- 스위치를 가리키거나 누를 때 그 줄의 면은 바뀌지 않는다. 누르면 하는 일이 다르기 때문이다
- 누를 수 없는 버튼과 달력의 날은 가리켜도 그대로다

### 읽는 동안과 저장하는 동안

글은 모두 COPY를 따른다. 규칙은 PC와 휴대폰이 같다.

불러오는 중

- 돌아가기 줄, 휴대폰의 화면 제목, 묶음 이름은 바로 보인다. 다음 발주 자리에는 같은 크기로 확인하는 중이라는 글이 온다. 확인한 시각과 누가 정하는지는 아직 모르므로 두지 않는다
- 줄이 올 자리에 빈 줄을 둔다. 발주 시각에 둘, 쉬는 날에 셋이다. 한 줄의 높이는 `size.row.list`이고 막대는 위에 맞춘다. 왼쪽에 폭 212px과 88px의 막대 둘(높이 12px, 사이 `space.stack`), 오른쪽 끝에 폭 80px의 막대 하나다. 막대는 `color.bg.skeleton`과 `radius.badge`다. 선은 두지 않는다

확인하지 못함

- 돌아가기 줄 아래에 까닭과 "다시 확인하기"만 둔다. 예전 값, 확인한 시각, 누가 정하는지, 스위치와 추가 줄은 보이지 않는다(결정표 G)
- PC: 제목은 `typography.title`, 아래 글은 `typography.label`과 `color.text.tertiary`이고 사이 `space.stack`이다. 24px 아래에 버튼을 왼쪽에 둔다
- 휴대폰: 화면 제목 아래의 카드 하나다. 안쪽은 네 쪽 `space.group-detail`이다. 까닭의 제목은 `typography.item-strong`, 아래 글은 PC와 같고 사이 `space.related`다. `space.group` 아래에 폭을 채운 버튼을 둔다
- "다시 확인하기"는 주 버튼이다. 누른 동안에는 비활성이 되고 글이 바뀐다

저장하는 중

- 누른 버튼이 비활성이 되고 글이 바뀐다. 다른 칸은 모습이 그대로이고 눌러도 바뀌지 않는다. 켜기, 끄기, 지우기를 누른 때도 같다
- 저장됐는지 답이 오지 않으면 다시 읽어 확인할 때까지 이 모습이다
- 이때 나가려 하면 묻지 않고 결과를 기다린다. 저장되면 마지막에 누른 곳으로 간다. 저장하지 못하면 그 자리에 남아 알린다

저장하지 못함

- 버튼 바로 위에 알리는 글을 둔다. circle-alert는 `size.icon.sm`, 글은 `typography.item`, 색은 둘 다 `color.status.caution-fg`이고 사이 `space.related`다. 위의 상자, 아래의 버튼과는 `space.stack`이다.
- 고친 값은 그대로 남고 버튼을 다시 누를 수 있다. 켜기, 끄기, 지우기도 같다
- 그 뒤에 다시 나가려 하면 나가기 전에 묻는 창을 연다

## 동작

돌아가는 길

- 돌아가기 줄의 "‹ {공급처}"는 어디서 왔든 그 공급처의 상세로 간다. 공급처 상세의 모양은 공급처 흐름에서 정한다. 내 화면의 "‹" 줄은 어디서 왔든 설정으로 간다. 글은 COPY를 따른다
- PC의 고치는 화면에서 맨 위 줄은 발주 시각과 쉬는 날로 간다
- 저장하면 발주 시각과 쉬는 날로 돌아와 바뀐 다음 발주를 보인다
- PC의 목록에서 다른 공급처를 누르면 그 공급처의 상세가 열린다
- [상품의 발주 설정](product-dispatch.md)에서 "발주 시각 정하기"로 들어왔으면 저장한 뒤 그 상품의 발주 설정으로 돌아간다

저장하지 않고 나갈 때

- 열려 있는 고치기나 추가의 값이 처음 열었을 때와 다르면 먼저 묻는다. 원래 값으로 되돌렸으면 묻지 않는다
- PC에서는 다른 공급처, 다른 메뉴, "‹" 줄, 같은 칸 안의 다른 고치기를 누를 때다. 휴대폰에서는 "닫기", 뒤로 가기, 창 바깥을 누를 때다
- 끄기, 켜기, 지우기는 고친 값이 없으므로 묻지 않는다. 매년 반복 안내의 "공휴일 고르기"를 누를 때도 묻지 않는다
- 브라우저를 닫거나 새로 고칠 때는 브라우저의 기본 경고를 쓴다
- 창의 모양은 위 "나가기 전에 묻는 창"

넘기기

- 휴대폰의 화면은 맨 위 줄까지 본문 전체가 넘어간다(결정표 J). 공급처 이름이 늘 보이는 것은 PC만이다. 창은 이름과 아래 버튼 자리가 제자리에 있고 가운데 내용만 넘어간다
- 옮겨지는 주문을 펼치면 창 아래의 고정한 자리가 커지고 위의 내용 자리가 그만큼 줄어든다. 가려진 것은 넘겨서 본다
- `layout.stack-below` 아래에서 휴대폰 배치를 쓴다

## 접근성

- 휴대폰에서 누르는 자리는 모두 높이가 `size.control.touch-min` 이상이다. 스위치도 보이는 크기보다 누르는 자리가 크다
- 켜짐과 꺼짐을 색만으로 알리지 않는다. 손잡이의 자리가 바뀌고 요일 뒤에 꺼졌다는 말이 붙는다. 스위치는 어느 시각의 것인지와 켜졌는지를 화면 읽기 도구에 알린다
- 고르는 버튼은 고른 것을 굵기와 테두리로도 나타내고, 골랐는지를 화면 읽기 도구에 알린다
- 저장할 수 없는 까닭은 아이콘 없이 글로 알리므로 화면 읽기 도구가 칸과 그 글을 이어서 읽어야 한다
- "펼치기"는 접혔는지 펼쳐졌는지를 화면 읽기 도구에 알린다
- 글자 대비는 `color.text.tertiary`, `color.text.link`, `color.status.urgent-fg`의 대비 검사로 잰다
- 휴대폰의 창을 열고 닫을 때의 키보드와 초점은 Radix Primitives의 동작을 쓴다(결정표 K). 저장한 뒤의 초점과 달력의 키보드 움직임은 아직 정하지 않음

## 올바른 예

장마다의 그림은 위 표와 글에 있다.

- 휴대폰 390, 묶음 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50282
- 휴대폰 390, 직접 정하는 공급처 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50329
- 휴대폰 390, 공휴일 네 개 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-52970
- 휴대폰 390, ⑬-1 저장하지 않고 나갈 때 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1209-50935
- 휴대폰 390, ⑬-2 불러오는 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50763
- 휴대폰 390, ⑬-3 확인하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50855
- 휴대폰 390, ⑬-4 저장하지 못함 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-50927
- 휴대폰 390, ⑬-5 하나 남은 시각에서 지우기를 누름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1227-51048
- PC, 묶음 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50324
- PC 1440, 직접 정하는 공급처 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50325
- PC 1440, 공휴일 네 개 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50521
- PC 1440, 저장하지 않고 나갈 때 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1209-50621
- 누르는 것의 상태 판 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1229-50384

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-26 못 누르는 글자 버튼, 휴대폰 카드의 마지막 줄, 상품의 발주 설정에서 들어오고 돌아가는 길을 적음
- 2026-12-25 오너가 확정한 PC, 휴대폰 새 화면 다섯 장, 가리킴과 누름의 색을 더함(F-051). 휴대폰의 창 이름, 묶음 이름, 달력의 달을 세 크기 안의 글자로 바꿈(F-052). 그림이 없는 규칙은 디자인 총괄이 정함
- 2026-12-25 첫 판. 오너가 확정한 휴대폰 화면과 PC의 고치는 자리를 옮김(F-048·F-049)
