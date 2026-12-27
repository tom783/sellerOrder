---
id: product-dispatch
name: 상품의 발주 설정과 공급처 바꾸기
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50433
tokens: [space.related, color.text.tertiary, color.status.caution-fg, color.bg.selected, color.bg.surface, border.color.field, typography.label-medium, color.text.primary, typography.label, color.action.primary-bg, typography.label-strong, color.text.link, size.icon.sm, typography.item-strong, color.text.secondary, color.status.urgent-fg, typography.title, typography.item, border.width.default, border.color.subtle, size.layout.detail, space.page, color.bg.canvas, radius.surface, space.box-inner, space.group-detail, space.section, space.stack, space.tight, size.control.button, space.button-inner, radius.control, color.action.outline-bg, color.action.outline-border, color.action.outline-fg, size.control.button-mobile, color.action.primary-fg, size.control.touch-min, size.control.text-button, size.row.detail, size.row.list, space.group, space.row-inner, size.icon.md, radius.tile, border.width.focus, color.border.focus, border.offset.focus, color.action.disabled-bg, color.action.disabled-fg, color.action.outline-bg-hover, color.action.outline-bg-pressed, color.action.primary-bg-hover, color.action.primary-bg-pressed, color.bg.row-hover, color.bg.row-pressed, color.action.quiet-bg-hover, color.action.quiet-bg-pressed, motion.duration.expand, motion.duration.change, motion.opacity.from, motion.easing.default, layout.stack-below]
states: [기본, 공급처 없음, 다음 발주 없음, 시각이 다른 옵션, 고르기 전, 고름, 옵션 접힘, 바꿀 수 없음, 고를 곳 없음, 불러오는 중, 확인하지 못함, 보내는 중, 저장하는 중, 저장하지 못함, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 상품의 발주 설정과 공급처 바꾸기

## 목적

상품 하나를 어느 공급처가 언제 보내는지 보고, 공급처와 발주 시각, 공급가와 품목명을 그 자리에서 고치게 한다. 바꾸기 전에 주문이 어디로 언제 옮겨지는지 보인다. 이 블록이 없으면 판매자가 옵션마다 공급처를 따로 찾고, 바꾼 뒤에야 주문이 멈추거나 늦어진 것을 안다.

정책의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-05의 "상품의 발주 설정"과 BR-025다. 글의 원본은 [COPY](../../docs/COPY.md)다. 여기에는 보이는 모양과 화면의 움직임만 적는다. 이 문서의 버튼과 줄 이름은 어느 것인지 가리키는 이름이다.

오너가 PC와 휴대폰을 확정했다(묶는 법 F-053, 순서 F-054, 화면 F-055). 전체 판은 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50353)와 [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50358)이다. 따로 적지 않으면 PC와 휴대폰이 같다.

## 쓰는 때

- 상품 상세에서 그 상품의 발주 설정을 볼 때
- 공급처를 바꾸거나 처음 정할 때. 품절이나 연결 끊김 같은 할 일의 "공급처 바꾸기"에서 왔을 때도 같다
- 상품이나 옵션만 발주 시각을 따로 정할 때, 공급가와 품목명을 고칠 때

## 쓰지 않는 때

- 주문 하나만 다른 공급처에 보낼 때 → [할 일 상세](task-detail.md)의 "고르는 줄"
- 공급처의 발주 시각과 쉬는 날을 정할 때 → [발주 시각과 쉬는 날](dispatch-schedule.md)
- 상품 코드를 보거나 판매처 상품을 이을 때 → [상품 연결과 변경 확인](product-mapping.md)

## 구성

화면은 다섯이다. PC는 오른쪽 상세 칸이 바뀌고, 휴대폰의 고치는 화면은 아래에서 올라오는 창이다(결정표 B).

| 화면 | 무엇 | 확정 화면 |
| --- | --- | --- |
| 발주 설정 | 공급처마다 한 묶음. 고치는 화면은 모두 여기에서 들어간다 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50433) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50471) |
| 공급처 바꾸기 | 바꿀 옵션, 새 공급처, 공급가와 품목명, 상자, 버튼의 순서 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51438) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50759) |
| 공급처 정하기 | 공급처 바꾸기와 같은 화면. 공급처가 없는 옵션만 나오고 지금 공급처를 적지 않는다 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51212) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-53836) |
| 발주 시각 | 적용할 옵션과 시각 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51265) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-57612) |
| 공급가와 품목명 | 그 공급처가 보내는 옵션의 칸을 모두 모아 한 번에 저장한다 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51182) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-51479) |

### 발주 설정의 묶음

같은 공급처가 보내는 옵션끼리 묶는다. 묶음의 차례는 공급처 없음, 상품의 공급처, 옵션만 따로 정한 공급처다. 따로 정한 공급처가 여럿이면 다음 발주가 이른 순서이고, 한 묶음에 시각이 둘이면 이른 것으로 견준다.

묶음 안은 위에서 아래로 아래 순서다.

| 순서 | 자리 | 무엇 | PC | 휴대폰 |
| --- | --- | --- | --- | --- |
| 1 | 머리 | 어떤 묶음인지, 공급처 이름, 다음 발주 | "공급처 바꾸기"가 오른쪽 끝에 온다 | 버튼 없음 |
| 2 | 발주 시각 줄 | 공급처와 같은지, 따로 정한 시각인지. 누르면 발주 시각 화면 | 다음 발주 바로 아래. 다음 발주가 그 시각에서 나오기 때문이다 | 같음 |
| 3 | 버튼 | "공급처 바꾸기" 테두리 버튼 | 머리에 있음 | 폭을 모두 채움 |
| 4 | 옵션 줄 | 옵션 이름, 품목명, 공급가. 누르면 공급가와 품목명 화면 | 한 줄 | 옵션 이름 아래에 품목명을 두어 두 줄 |

- 머리의 글은 COPY의 "발주 설정의 묶음 머리", 발주 시각 줄은 그 아래 "발주 시각의 줄", 옵션 줄은 "옵션의 줄"이다
- 이어진 거래처 상품이 있으면 품목명 대신 그 이름을 보인다. 공급가 옆의 글은 COPY의 "함께 적는 것"을 따른다
- 합의한 공급가와 공급처가 없는 옵션의 줄은 누를 수 없다. chevron-right를 두지 않고 그 자리는 비워 공급가의 오른쪽 끝을 다른 줄과 맞춘다
- 품절인 옵션은 품절이라고 적는다. PC는 품목명 옆, 휴대폰은 옵션 이름 옆이다. 사이는 `space.related`다
- 따로 정한 시각이 공급처보다 늦으면 발주 시각 줄에 실제로 나가는 시각을 잇는다. 글은 COPY의 "공급처보다 늦은 상품"이다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51251))
- 맨 위 줄은 상품 이름이고 길면 줄인다. 휴대폰은 제목 "발주 설정" 아래에 상품의 전체 이름을 다시 적는다

채운 버튼은 한 묶음에 하나이고, 주문이 멈춘 묶음에만 있다(결정표 G).

| 묶음 | 채운 버튼 | "공급처 바꾸기" | 다음 발주 자리 | 확정 화면 |
| --- | --- | --- | --- | --- |
| 다음 발주가 있음 | 없음 | 테두리 버튼 | 다음 발주 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50433) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50471) |
| 공급처 없음 | "공급처 정하기" | 없음 | 기다리는 주문 수. 옵션 줄에는 주문 수만 적는다 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-50534) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-52230) |
| 다음 발주 없음 | "발주 시각 정하기" | 글자 버튼 | COPY의 "상품의 발주 설정에서 다음 발주가 없음"과 그 아래 기다리는 주문 수 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-50710) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51979) |

- 기다리는 주문 수는 알림이 사라진 뒤에도 남는다. 0건이면 숨긴다
- 다음 발주가 없는 묶음의 발주 시각 줄은 옵션 목록의 첫 줄로 내려간다. 시각을 정하면 이 줄과 "공급처 바꾸기"가 다른 묶음과 같은 자리로 돌아간다
- 한 묶음에서 시각이 다른 옵션은 묶음의 아래로 모은다. 그 위에 몇 개만 따로인지, 그 옵션의 다음 발주, 발주 시각 줄을 둔다. 줄마다 시각을 붙이면 묶음의 다음 발주가 어느 옵션의 것인지 흐려지기 때문이다. "공급처 바꾸기"는 다시 두지 않는다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51162) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-52230))
- 옵션이 하나인 상품은 머리에 상품의 공급처라는 말만 적고, 옵션 줄의 이름은 옵션 이름이 상품 이름과 같을 때 "공급가와 품목명"이다. 품목명을 쓰지 않는 공급처면 "공급가"이고 열리는 화면의 이름도 같다. 옵션 이름이 상품 이름과 다르면 옵션 이름을 적는다

### 공급처 바꾸기와 정하기

1. 바꿀 옵션을 고른다. 발주 설정에서 왔으면 그 묶음의 옵션이 모두, 할 일에서 왔으면 그 옵션만 골라져 있다. 정하기는 공급처가 없는 옵션이 모두 골라져 있다. 고를 옵션이 하나뿐이면 이 자리를 두지 않는다
2. 새 공급처를 고른다. 고르면 나머지가 접히고 고른 줄만 남는다. 이름표 오른쪽에 지금 공급처를 적는다. 접힌 때만 적고, 정하기에는 없다
3. 고른 옵션마다 공급가와 품목명을 적는다. 저장된 품목명은 글로만 보이고, 없을 때만 칸이 나온다
4. 상자에서 무엇이 바뀌는지 보고 "바꾸기"나 "정하기"를 누른다. 확인하는 창을 따로 띄우지 않는다. 버튼 위의 상자가 확인이다

공급처 줄의 차례는 지금 공급처, 고를 수 있는 곳, 나머지 공급처를 펼치는 줄, 고를 수 없는 곳, "공급처 추가"다. 순서와 접는 수는 SERVICE_SPEC을 따른다.

| 줄 | 모양 |
| --- | --- |
| 지금 공급처 | 누를 수 없다. 이름과 다음 발주가 모두 `color.text.tertiary`이고 이름 아래에 지금 공급처라고 적는다. 품절인 옵션이 있으면 뒤에 잇는다 |
| 고를 수 있는 곳 | 이름과 그 아래 공급가, 다음 발주. 기한을 넘기는 곳은 공급가 자리에 그 말을 `color.status.caution-fg`로 적는다 |
| 고를 수 없는 곳 | 이름은 `color.text.tertiary`, 아래에 까닭. 할 수 있는 일이 있으면 오른쪽 끝에 글자 버튼("연결 요청하기", "확인하기"). 일부 옵션만 걸리면 까닭 앞에 그 옵션을 적는다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-52453) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-58350)) |
| 고른 곳 | 면 `color.bg.selected`, 체크 표시. 공급가의 색은 그대로다. 아래에 "다른 공급처 보기". 다시 펼치면 "접기"가 된다([펼침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-52034)) |

- 옵션마다 다음 발주가 다르면 공급처 줄과 상자의 굵은 줄에는 가장 이른 것을 적는다. 다른 시각은 상자에 한 줄씩 적는다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51578) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-52879))
- 고를 곳이 하나도 없으면 목록 대신 COPY의 "공급처 바꾸기에 고를 곳이 없음"과 "공급처 추가" 주 버튼을 둔다. "바꾸기"는 두지 않는다

### 옵션 고르기

- 버튼은 한 줄에 둘이고 두 줄 글이다. 위가 옵션 이름, 아래가 주문 수다. 지금 공급처에서 품절이면 주문 수 뒤에 붙인다
- 이름표 오른쪽에 "모두 고르기"를 둔다. 모두 골라져 있으면 "모두 빼기"다
- 공급처 바꾸기에서 옵션이 여섯을 넘으면 처음부터 한 줄로 접어 둔다. 버튼이 화면을 다 채우면 공급처가 보이지 않기 때문이다. "옵션 다시 고르기"를 누르면 펼쳐지고 "모두 고르기" 옆에 "접기"가 생긴다. 하나도 고르지 않은 동안에는 접을 수 없고 "접기"를 숨긴다. 글은 COPY의 "옵션이 많은 상품"이다([접힘](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54940) · [펼침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-55230) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-58839))

| 버튼 | 면 | 테두리 | 이름 | 둘째 줄 |
| --- | --- | --- | --- | --- |
| 고르지 않음 | `color.bg.surface` | `border.color.field` | `typography.label-medium`, `color.text.primary` | `typography.label`, `color.text.tertiary` |
| 고름 | `color.bg.selected` | `color.action.primary-bg` | `typography.label-strong`, `color.text.link` | `typography.label`, `color.text.link`. 오른쪽에 체크 표시 `size.icon.sm` |

### 공급가와 품목명 칸

- 공급가 칸과 품목명 칸을 나란히 둔다. 칸 이름은 맨 위에 한 번만 적고 옵션마다 한 줄이다. 옵션이 하나면 옵션 이름을 두지 않는다
- 합의한 공급가는 칸이 아니라 글이다. 오른쪽을 맞춰 칸의 "원"과 같은 줄에 세우고, 합의한 값이라는 말과 개수를 곁에 적는다([합의한 값 셋](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51044) · [옵션 하나](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-52600))
- 공급가와 품목명 화면에서는 저장된 품목명도 칸으로 보여 고칠 수 있다. 누른 옵션의 첫 빈칸에 초점을 둔다
- 있던 공급가를 바꾸면 언제부터 적용되는지 저장 버튼 위에 한 번만 적는다. 칸마다 적으면 값을 고칠 때 아래 칸이 밀린다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51263))
- 안내는 칸들 아래에 한 번만 둔다. 글과 나오는 때는 COPY의 "함께 적는 것"을 따른다

### 상자

버튼 위의 상자에 바꾸면 일어나는 일을 적는다. 멈추거나 늦어지는 것이 먼저이고 바뀌지 않는 것이 뒤다. 해당하지 않는 줄은 두지 않는다.

| 차례 | 무엇 | 모양 |
| --- | --- | --- |
| 1 | 옮겨지는 주문 수와 새 공급처, 가장 이른 다음 발주. 다음 발주가 없으면 그 자리에 기다린다는 말. 두 줄 | `typography.item-strong`, `color.text.primary` |
| 2 | 다른 시각에 나가거나 기다리는 주문. 시각마다 한 줄 | `typography.label`, `color.text.secondary` |
| 3 | 발송 기한을 넘기는 주문([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-52784)) | `typography.label`, `color.status.urgent-fg` |
| 4 | 품목명을 비워 발주 파일에서 빠지는 옵션 | `typography.label`, `color.status.caution-fg` |
| 5 | 따로 정한 발주 시각이 그대로인 것과 실제로 나가는 시각 | `typography.label`, `color.text.secondary` |
| 6 | 새 옵션이 따르는 공급처 | 같음 |
| 7 | 그대로 남는 옵션과 주문 | 같음 |

- 옮겨지는 주문이 없고 알릴 것도 없으면 상자를 두지 않는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-50757))
- 글은 COPY의 "상품의 공급처를 바꿈"과 "상품의 공급처를 처음 정함"이다

### 발주 시각 고치기

- 위에서부터 적용할 옵션, 공급처와 같게 할지 따로 할지 하나만 고르는 칸, 시각과 요일, 상자, 저장이다. 누른 줄과 시각이 같은 옵션만 골라져 있다. 칸과 버튼의 모양은 [발주 시각과 쉬는 날](dispatch-schedule.md)의 "고르는 버튼과 스위치"를 따른다
- 고르지 않은 옵션이 있으면 옵션 버튼 바로 아래에 그대로라는 안내를 둔다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-52058))
- 고른 옵션의 지금 시각이 서로 다르면 버튼의 이름 옆(휴대폰은 이름 아래 줄)에 지금 시각을 적고, 하나만 고르는 칸은 골라 두지 않는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-52201))
- 시각이 둘 이상이면 시각마다 이름 줄 오른쪽 끝에 "지우기"가 생긴다. 누르면 묻지 않고 바로 빠진다. 아직 저장하기 전이기 때문이다. 하나만 남으면 "지우기"가 없어진다. "발주 시각 추가"를 누르면 새 시각이 보이게 넘긴다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-52423))

공급처에 다음 발주가 없으면 까닭을 `typography.label`과 `color.status.caution-fg`로 적는다. 글은 COPY의 "공급처와 같게를 골랐을 때"와 "따로 정해도 나가지 않음"이다.

| 공급처의 상태 | "공급처와 같게" 아래 | 따로 정하는 칸 아래 | 확정 화면 |
| --- | --- | --- | --- |
| 정한 적이 없음 | 까닭과 글자 버튼 | 없음. 정한 시각에 나간다 | [그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51642) |
| 모두 꺼짐 | 까닭과 글자 버튼 | 까닭 | [그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51812) |
| 1년 안에 발주하는 날이 없음 | 까닭과 글자 버튼 | 까닭 | 그림 없음. 자리는 위와 같다 |
| 직접 출고이고 내 발주 시각이 없음 | 까닭과 글자 버튼. 버튼은 내 발주 시각으로 간다 | 없음 | 그림 없음. 자리는 위와 같다 |

### 글자와 색

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 묶음의 윗글 | `typography.label-strong` | `color.text.tertiary` |
| 상품의 공급처 이름, 공급처 없음 | `typography.title` | `color.text.primary` |
| 상품의 공급처의 다음 발주 | `typography.item-strong` | `color.text.primary` |
| 따로 정한 공급처의 이름 | `typography.item-strong` | `color.text.primary` |
| 따로 정한 공급처의 다음 발주 | `typography.label` | `color.text.secondary` |
| 기다리는 주문 | 공급처 없음은 `typography.item-strong`, 다음 발주 없음은 `typography.item` | `color.text.primary` |
| 발주 시각 줄 | `typography.label` | `color.text.secondary` |
| 시각이 다른 옵션의 구분 글 | `typography.label-strong` | `color.text.tertiary` |
| 옵션 이름 | `typography.item-strong` | `color.text.primary` |
| 품목명 | `typography.label` | `color.text.secondary` |
| 품절 | `typography.label-strong` | `color.status.urgent-fg` |
| 공급가 | `typography.item` | `color.text.primary`. 모르면 `color.text.tertiary` |
| 합의와 개수 | `typography.label` | `color.text.tertiary` |
| 고치는 화면의 이름 | `typography.title` | `color.text.primary` |
| 그 아래의 공급처, 옵션, 상품 이름 | `typography.item` | `color.text.secondary` |
| 고르는 자리의 이름표 | `typography.label-strong` | `color.text.tertiary` |
| 이름표 옆의 지금 공급처, 안내 | `typography.label` | `color.text.tertiary` |
| 공급처 줄의 이름 | `typography.item`. 고르면 `typography.item-strong` | `color.text.primary`. 고르면 `color.text.link` |
| 공급처 줄의 공급가 | `typography.label-medium` | `color.text.tertiary` |
| 공급처 줄의 다음 발주 | `typography.label`. 고르면 `typography.label-strong` | `color.text.secondary`. 고르면 `color.text.link` |
| 접힌 옵션 줄 | 이름 `typography.item-strong`, 주문 수 `typography.label-strong` | `color.text.link` |
| 글자 버튼 | `typography.label-strong`. 휴대폰의 "공급처 추가"는 `typography.item-strong` | `color.text.link` |
| 칸 이름, 공급가가 적용되는 때 | 칸 이름은 `typography.label-strong`, 적용되는 때는 `typography.label` | `color.text.secondary` |
| 하나도 고르지 않은 까닭 | `typography.label` | `color.text.secondary` |

### 간격과 크기

값은 Figma의 Auto Layout에서 읽었다. px로 적은 값은 맞는 토큰이 아직 없는 값이다. 선은 모두 `border.width.default`와 `border.color.subtle`이다. PC의 맨 위 줄과 저장의 자리, 휴대폰의 바탕과 돌아가기 줄은 [발주 시각과 쉬는 날](dispatch-schedule.md)과 같다. 휴대폰의 창은 [발주 요약](order-summary.md)의 "휴대폰의 창"과 같다.

발주 설정

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 바탕과 묶음 | 흰 면 하나. 폭 `size.layout.detail`, 안쪽 위 12px, 좌우와 아래 `space.page` | 바탕 `color.bg.canvas`. 묶음마다 카드 하나. 면 `color.bg.surface`, 모서리 `radius.surface`, 안쪽 위 `space.box-inner`, 좌우 `space.group-detail`, 아래 12px |
| 묶음 사이 | `space.section` | `space.stack` |
| 머리의 줄 사이 | `space.tight` | `space.tight` |
| 머리, 발주 시각 줄, 버튼, 옵션 목록 사이 | 머리와 옵션 목록 사이 `space.tight`. 공급처 없음과 다음 발주 없음은 `space.stack` | `space.box-inner` |
| "공급처 바꾸기" 테두리 버튼 | 높이 `size.control.button`, 좌우 `space.button-inner`, 머리와 12px. 모서리 `radius.control`, `color.action.outline-bg`, `color.action.outline-border`, `color.action.outline-fg`, 글자 `typography.item-strong` | 높이 `size.control.button-mobile`, 폭을 모두 채움. 나머지는 같음 |
| 채운 버튼 | 높이 `size.control.button`. 면 `color.action.primary-bg`, 글자 `color.action.primary-fg` | 높이 `size.control.button-mobile`. 아래 글자 버튼은 높이 `size.control.touch-min`, 사이 `space.tight`, 가운데 |
| 발주 시각 줄 | 높이 `size.control.text-button`. chevron-right `size.icon.sm`, 사이 `space.tight` | 높이 `size.control.touch-min` |
| 옵션 줄 | 높이 `size.row.detail`. 옵션 이름의 폭 124px, 칸 사이 12px, 오른쪽 끝의 chevron-right 자리 16px | 높이 `size.row.list`. 공급가가 여러 개분이면 그 개수를 공급가 아래에 적는다. 공급처가 없는 옵션은 52px |
| 옵션 줄의 선 | 목록 위와 줄마다 아래. 마지막 줄 아래에도 둔다 | 마지막 줄 아래에는 두지 않는다. 뒤에 아무것도 없기 때문이다 |
| 시각이 다른 옵션 | 앞 줄과 16px | 같음 |

고치는 화면

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 안쪽 | 맨 위 줄 바로 아래에서 이름이 시작한다. 좌우와 아래 `space.page` | 좌우와 아래 `space.group-detail` |
| 묶음 사이 | `space.group` | `space.group` |
| 이름표 줄 | 높이 `size.control.text-button`. 접혀도 같다. 글자 버튼이 둘이면 사이 `space.group` | 높이 `size.control.touch-min` |
| 옵션 버튼 | 높이 52px, 좌우 `space.row-inner`, 모서리 `radius.control`, 버튼 사이 `space.related`. 이름표 줄과 `space.tight`. 이름이 길면 줄을 바꾸고 높아진다 | 높이 60px. 이름표 줄과 `space.related` |
| 접힌 옵션 줄 | 면 `color.bg.selected`, 모서리 `radius.control`, 안쪽 위아래 16px, 좌우 `space.row-inner` | 같음 |
| 공급처 줄 | 높이 `size.row.list`, 좌우 `space.row-inner`, 아래에 선. 이름과 공급가 사이 `space.tight`. 다음 발주는 오른쪽 끝. 이름표 줄과 `space.stack` | 세 줄(이름, 다음 발주, 공급가). 위아래 `space.related`, 좌우 `space.row-inner`, 줄 사이 `space.tight`. 체크 표시는 오른쪽 끝의 세로 가운데. 이름표 줄과 `space.related` |
| 고른 공급처 줄 | 모서리 `radius.control`, 선 없음 | 같음 |
| "다른 공급처 보기", "옵션 다시 고르기" | 높이 `size.control.text-button`, 좌우 `space.row-inner`. 뒤에 chevron-down | 높이 48px |
| "공급처 추가" | plus `size.icon.md` | 높이 48px |
| 공급가와 품목명 | 옵션 이름 108px, 공급가 칸 148px, 나머지가 품목명. 사이 12px, 줄 사이 `space.related` | 옵션 이름은 칸 위 `space.tight`에 `typography.label-medium`. 공급가 칸 140px, 나머지가 품목명, 사이 `space.related`. 옵션 사이 `space.stack` |
| 입력 칸 | 높이 44px, 좌우 `space.row-inner`, 모서리 `radius.control`, 테두리 `border.color.field` | 높이 `size.control.touch-min`. 나머지는 같음 |
| 발주 시각의 칸 | 폭 96px. 이름 줄에 "지우기"가 있으면 칸과 `space.tight`, 없으면 `space.related`. 시각과 요일 사이 `space.group` | 같음 |
| 요일 버튼 | 44px 정사각형, 사이 `space.related` | 높이 44px. 폭은 일곱이 한 줄에 들어가게 나눈다(폭 390에서 42px, 360에서 38px) |
| 까닭과 글자 버튼 | 고르는 칸이나 요일과 `space.stack`, 버튼은 그 아래 `space.tight` | 같음 |
| 상자 | 면 `color.bg.canvas`, 모서리 `radius.tile`, 안쪽 `space.box-inner`, 줄 사이 `space.tight`. 발주 시각의 상자는 줄 사이 `space.related`. 버튼과 `space.stack` | 같음 |
| 버튼 자리 | 넘칠 때만 칸 아래에 붙는다(결정표 J) | 창 아래에 고정 |

### 좁은 창

창이 좁아 오른쪽 칸이 줄어들면(창 폭 960에서 칸 폭 434) 옵션 줄은 휴대폰처럼 두 줄이 되고 고른 공급처 줄은 세 줄이 된다. 한 줄로는 공급가와 다음 발주가 겹친다. 칸의 폭은 옵션 이름 92px, 공급가 112px이고 칸 이름은 두 줄까지 늘어난다. 바뀌는 경계는 창이 아니라 칸 안쪽의 폭으로 개발에서 정한다([발주 설정](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-55623) · [공급처 바꾸기](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-56287)).

### 줄을 바꾸는 규칙

월, 일, 요일, 시각과 그 뒤에 붙은 말은 한 덩어리다. 자리가 모자라면 덩어리 전체가 다음 줄로 간다. 빗금이 든 옵션 이름과 그 뒤의 조사도 같다. 나머지 글은 낱말 단위로 줄을 바꾼다.

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 묶음마다 다음 발주가 보인다 |
| 공급처 없음 | 위 "발주 설정의 묶음". 맨 위에 온다 |
| 다음 발주 없음 | 위 "발주 설정의 묶음" |
| 시각이 다른 옵션 | 위 "발주 설정의 묶음" |
| 고르기 전 | 공급처를 고르기 전. 목록이 펼쳐져 있고 공급가 칸과 상자가 없다. 버튼은 비활성이다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51438)) |
| 고름 | 나머지가 접히고 공급가 칸, 상자가 나온다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51722)) |
| 옵션 접힘 | 위 "옵션 고르기" |
| 바꿀 수 없음 | 옵션을 하나도 고르지 않았을 때. 버튼이 비활성이고 그 위 `space.stack`에 까닭을 적는다. 고른 공급처는 남고 공급가 칸은 없어진다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-52636)). 발주 시각과 공급가, 품목명은 처음 값과 같으면 저장이 비활성이다 |
| 고를 곳 없음 | 위 "공급처 바꾸기와 정하기"([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54730)) |
| 불러오는 중 | 발주 설정은 제목 자리에 확인하고 있다는 글을 `typography.title`로 두고 `space.group` 아래에 빈 줄 넷을 둔다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51568)). 공급처 목록만 읽는 중이면 이름표 아래에 글(`typography.item`, `color.text.secondary`)과 빈 줄 셋이다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54635)). 빈 줄은 [발주 시각과 쉬는 날](dispatch-schedule.md)과 같다. 확인한 시각과 버튼은 두지 않는다 |
| 확인하지 못함 | 발주 설정 전체면 [발주 시각과 쉬는 날](dispatch-schedule.md)의 "확인하지 못함"과 같다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-51583) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-59339)). 공급처 목록만이면 고른 옵션은 남기고 목록 자리에 까닭과 "다시 확인하기" 주 버튼을 둔다. "바꾸기"는 비활성이다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54684) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-59488)) |
| 보내는 중 | 발주를 보내는 중이라 바꾸지 못할 때. 상자와 버튼 사이에 알리는 글을 두고 고른 값은 그대로다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54094)) |
| 저장하는 중 | 누른 버튼만 비활성이 되고 글이 바뀐다. 다른 칸은 모습이 그대로이고 눌러도 바뀌지 않는다([그림](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54254)) |
| 저장하지 못함 | 상자와 버튼 사이에 알리는 글. 고친 값은 남고 버튼을 다시 누를 수 있다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-54494) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-59235)) |
| 가리킴 | 아래 표 |
| 초점 | `border.width.focus`, `color.border.focus`, 바깥으로 `border.offset.focus`. 공급처 줄만 안쪽이다 |
| 누름 | 아래 표 |
| 비활성 | 버튼은 면 `color.action.disabled-bg`, 글자 `color.action.disabled-fg`, 테두리 없음. 못 누르는 글자 버튼은 바탕 없이 `color.text.tertiary`다 |

보내는 중과 저장하지 못함의 알리는 글은 circle-alert `size.icon.sm`과 `typography.item`이고 둘 다 `color.status.caution-fg`, 사이 `space.related`, 위아래 `space.stack`이다.

| 누르는 것([상태 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-56786)) | 가리킴 | 누름 |
| --- | --- | --- |
| 옵션 버튼, 고르지 않음 | 면 `color.action.outline-bg-hover` | 면 `color.action.outline-bg-pressed` |
| 옵션 버튼, 고름 | 면은 그대로, 테두리와 글자만 `color.action.primary-bg-hover` | 면은 그대로, 테두리와 글자만 `color.action.primary-bg-pressed` |
| 공급처 줄 | 면 `color.bg.row-hover` | 면 `color.bg.row-pressed` |
| 고른 공급처 줄, 누를 수 없는 줄 | 그대로 | 그대로 |
| 발주 시각 줄, 옵션 줄 | 면 `color.bg.row-hover`. 줄 양옆으로 `space.row-inner` 넓어진다 | 면 `color.bg.row-pressed`. 폭은 같음 |
| 글자 버튼 | 면 `color.action.quiet-bg-hover`. 글 양옆으로 `space.related` 넓어진다 | 면 `color.action.quiet-bg-pressed`. 폭은 같음 |
| 주 버튼, 테두리 버튼, 입력 칸, 요일 | [발주 시각과 쉬는 날](dispatch-schedule.md)의 "가리킴, 누름, 초점"과 같음 | 같음 |

## 동작

공급처를 고를 때(F-054)

- 누르는 순간 고른 줄이 고른 모습이 된다. `motion.duration.expand` 동안 다른 줄이 접히고 고른 줄이 위로 올라간다. 아래의 칸, 상자, 버튼은 `motion.duration.change` 동안 투명도 `motion.opacity.from`에서 1이 된다. 곡선은 `motion.easing.default`다
- 접힌 뒤 빈칸이 아래로 밀려 있으면 "새 공급처"가 맨 위에 오게 넘긴다
- "다른 공급처 보기"는 반대로 펼친다. 펼친 만큼 화면을 함께 넘겨 고른 줄이 제자리에 있게 한다
- 움직임 줄이기를 켰으면 모두 바로 바뀐다

오가는 길

| 누르는 것 | 가는 곳 |
| --- | --- |
| 발주 설정의 "‹" 줄 | 그 상품의 상세. 할 일에서 왔어도 같다 |
| 고치는 화면의 "‹" 줄, "닫기" | 발주 설정 |
| 묶음의 "발주 시각 정하기", 발주 시각 화면의 까닭 아래 글자 버튼 | 그 공급처의 [발주 시각과 쉬는 날](dispatch-schedule.md). 직접 출고면 내 화면. 저장하면 이 상품의 발주 설정으로 돌아온다 |
| "연결 요청하기" | 그 자리에서 요청했다는 글로 바뀐다. 공급처는 바뀌지 않는다 |
| "확인하기" | 거래처 상품 바뀜의 [할 일 상세](task-detail.md). 확인한 뒤 공급처 바꾸기로 돌아와 목록을 다시 읽는다. 고르던 값은 남기지 않는다. 돌아오는 줄의 그림은 없다 |
| "바꾸기", "정하기", 저장 | 발주 설정. 바뀐 묶음을 보인다. 공급처를 바꾸거나 정했으면 [잠깐 뜨는 알림](toast.md)으로 결과를 알린다 |

저장하지 않고 나갈 때

아래처럼 고친 것이 있으면 먼저 묻는다. 처음으로 되돌려 놓았으면 묻지 않는다. "확인하기"와 발주 시각 화면의 글자 버튼을 누를 때도 같다. 묻는 때와 창은 [발주 시각과 쉬는 날](dispatch-schedule.md)과 같다.

| 화면 | 고친 것으로 보는 것 |
| --- | --- |
| 공급처 바꾸기, 정하기 | 고른 옵션이 처음과 다름, 공급처를 고름, 공급가나 품목명을 적거나 바꿈 |
| 발주 시각 | 공급처와 같게와 따로를 바꿈, 시각이나 요일을 바꿈, 시각을 더하거나 지움, 고른 옵션이 처음과 다름 |
| 공급가와 품목명 | 칸의 값이 처음과 다름 |

- 펼치기와 접기는 고친 것이 아니다
- 저장하는 중에는 묻지 않고 결과를 기다린다

그리지 않은 경우

| 경우 | 자리와 모양 |
| --- | --- |
| 공급처를 정한 뒤 | 모두 골라 정했으면 그 공급처가 상품의 공급처가 되어 맨 위에 온다. 나머지 묶음은 옵션만 따로 정한 그대로다 |
| 공급처가 없는 옵션 가운데 일부만 정함 | 상자의 새 옵션 줄 자리에, 고르지 않은 옵션이 기다린다는 줄이 온다. 그 공급처는 상품의 공급처가 되지 않는다 |
| 따로 정한 옵션만 나가고 나머지는 기다림 | 상자의 둘째 차례에 기다리는 주문 줄 |
| 다른 시각에 나가는 옵션이 넷 이상 | 상자의 둘째 차례에서 옵션 이름 하나와 나머지 수로 줄인다. 주문이 없는 옵션은 적지 않는다 |
| 나뉜 발주 가운데 하나라도 기한을 넘김 | 공급처 줄의 공급가 자리에 기한을 넘긴다는 말 |
| 고를 곳이 없는데 연결이나 확인을 기다리는 곳이 있음 | "공급처 추가" 아래에 고를 수 없는 곳의 줄이 보인다 |

`layout.stack-below` 아래에서 휴대폰 배치를 쓴다.

## 접근성

- 휴대폰에서 누르는 줄과 버튼의 높이는 `size.control.touch-min` 이상이다. 요일 버튼은 폭이 그보다 좁아져도 높이는 지킨다
- 옵션 버튼과 공급처 줄은 고른 것을 체크 표시와 굵기로도 나타내고, 골랐는지를 화면 읽기 도구에 알린다
- "다른 공급처 보기"와 "옵션 다시 고르기"는 접혔는지 펼쳐졌는지를 화면 읽기 도구에 알린다
- 고를 수 없는 까닭과 버튼이 비활성인 까닭은 색만으로 알리지 않는다. 글이 늘 함께 있다
- 글자 대비는 `color.text.tertiary`, `color.text.link`, `color.status.caution-fg`, `color.status.urgent-fg`의 대비 검사로 잰다
- 휴대폰의 창을 열고 닫을 때의 키보드와 초점은 Radix Primitives의 동작을 쓴다(결정표 K). 저장한 뒤와 목록이 접힌 뒤의 초점은 아직 정하지 않음

## 올바른 예

위에서 가리키지 않은 것만 적는다.

- PC, 옵션 하나만 바꾼 뒤와 알림 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50750
- PC, 네 옵션을 바꾼 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-51132
- PC, 네 옵션을 바꾸는 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-52238
- PC, 다음 발주가 나뉘게 바꾼 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1545-51771
- PC, 새 공급처에 발주 시각이 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-53138
- PC, 따로 정한 시각이 새 공급처보다 늦음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-53487
- PC, 옵션이 하나인 상품 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1536-50383
- 휴대폰 390, 네 옵션을 고르기 전 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50941
- 휴대폰 390, 네 옵션을 바꾸는 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-51326

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-26 첫 판. 오너가 확정한 상품의 발주 설정과 공급처 바꾸기에서 옮김(F-053·F-054·F-055)
