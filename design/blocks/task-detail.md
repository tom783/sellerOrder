---
id: task-detail
name: 할 일 상세
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50157
tokens: [size.photo.detail, space.stack, size.photo.detail-mobile, space.related, color.status.urgent-fg, color.status.caution-fg, color.status.urgent-bg, color.status.caution-bg, size.icon.sm, typography.label-medium, size.badge, radius.badge, color.text.tertiary, typography.title, color.text.primary, typography.item, typography.label, typography.item-strong, color.text.link, typography.label-strong, color.text.secondary, color.status.ok, typography.item-regular, color.action.primary-bg, color.action.primary-fg, size.control.button, size.control.button-mobile, color.action.outline-bg, color.action.outline-border, color.action.outline-fg, space.button-inner, radius.control, color.bg.selected, border.width.default, border.color.subtle, color.bg.surface, size.layout.detail, space.page, space.group-detail, size.sheet.header, size.control.touch-min, color.action.quiet-bg, color.action.quiet-fg, size.row.detail, size.row.detail-mobile, space.tight, size.row.list, space.row-inner, border.color.field, color.bg.canvas, color.action.primary-bg-hover, color.action.outline-bg-hover, color.bg.row-hover, color.action.quiet-bg-hover, border.color.field-hover, border.width.focus, color.border.focus, border.offset.focus, color.action.primary-bg-pressed, color.action.outline-bg-pressed, color.bg.row-pressed, color.action.quiet-bg-pressed, color.action.disabled-bg, color.action.disabled-fg, space.box-inner, space.group, layout.stack-below, size.control.text-button]
states: [기본, 고르는 중, 입력 전, 입력함, 입력 오류, 일부 확인 못 함, 누른 동안, 알림, 처리한 뒤, 종료된 할 일, 상품과 무관한 할 일 상세, 할 일 여럿, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 할 일 상세

## 목적

할 일 하나가 왜 생겼는지 한 줄로 알고, 처리에 필요한 정보만 보고, 그 자리에서 끝내게 한다. 이 블록이 없으면 판매자가 주문이나 상품 화면을 돌아다니며 까닭과 처리할 곳을 찾는다.

정책의 원본은 [SERVICE_SPEC](../../docs/SERVICE_SPEC.md) SCR-01의 "할 일의 상세"와 "다른 공급처 고르기"다. 글의 원본은 [COPY](../../docs/COPY.md)다. 여기에는 보이는 모양과 화면의 움직임만 적는다. 이 문서의 버튼 이름은 어느 버튼인지 가리키는 이름이다.

## 쓰는 때

- 홈의 할 일 목록에서 상품 줄, 공급처 응답 없음 줄, 발주 시각이 없어 기다리는 주문 줄을 눌렀을 때. PC는 오른쪽 상세 자리, 휴대폰은 아래에서 올라오는 창
- 홈에서 상품과 무관한 할 일을 눌렀을 때. 자리는 같다

## 쓰지 않는 때

- 발주서 줄을 눌렀을 때와 보낼 발주를 골랐을 때 → [발주 요약](order-summary.md)
- 상품 하나의 발주 내역 → 블록 문서는 아직 없음
- 주문 하나의 받는 사람과 주소를 보는 일 → [주문 상세](order-detail.md)

## 구성

위에서 아래로 읽는 순서다.

| 순서 | 자리 | 무엇 | PC | 휴대폰 |
| --- | --- | --- | --- | --- |
| 1 | 머리 | 이름표. 휴대폰은 오른쪽에 "닫기" | 내용과 함께 넘어감 | 창 위에 고정 |
| 2 | 상품명 | 가장 큰 글자. 길면 줄이지 않고 줄을 바꿔 끝까지 보임 | 발송 마감은 왼쪽에 상품 사진 | 같음 |
| 3 | 까닭 글 | 아이콘과 글 | 한 줄. 문장이 둘이고 길면 두 줄 | 길면 줄을 바꿈, 아이콘은 첫 줄에 맞춤 |
| 4 | 정보 줄 | 이름표와 값 | 값은 이름표 자리 뒤에 왼쪽으로 맞춤 | 값은 오른쪽 끝에 맞춤 |
| 5 | 더할 자리 | 공급처 고르기, 입력 칸, 보낼 문구, 걸린 상품. 있는 할 일에만 | 정보 줄 아래 | 같음 |
| 6 | 버튼 | 아래 "버튼" | 왼쪽에 맞춤, 나란히 | 창 아래에 고정 |

감귤 상세([652:1596](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1596))와 사과 상세([782:6091](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-6091))도 뼈대가 같다. 다른 점은 셋이다.

- 감귤은 상품명 왼쪽에 상품 사진이 있다. PC는 `size.photo.detail`이고 이름과 `space.stack` 떨어진다. 휴대폰은 `size.photo.detail-mobile`이고 `space.related` 떨어진다. 나머지 상세에는 사진이 없다
- 둘 다 버튼이 주 버튼 하나다
- 사과는 정보 줄이 지금 재고부터 시작한다. 처리할 일, 판매 옵션, 판매채널 줄이 없다. 판매 옵션이 둘 이상인 상품이면 맨 앞에 판매 옵션 줄을 둔다

### 까닭 글과 배지

- 색: 먼저 확인할 일에 드는 할 일이면 `color.status.urgent-fg`, 아니면 `color.status.caution-fg`. 할 일의 종류로 정하지 않는다. 목록 줄의 배지도 같은 규칙이고 면은 `color.status.urgent-bg`나 `color.status.caution-bg`다
- 아이콘: 글에 시각이 있으면 시계(clock-3), 없으면 그 일을 처리하는 메뉴의 아이콘이다. 주문·발주는 clipboard-list, 상품은 package, 재고 수불은 warehouse. 크기는 `size.icon.sm`, 색은 글과 같다. 이 규칙은 까닭 글에만 쓴다
- 까닭이 두 줄이면 아이콘은 첫 줄의 까닭을 따르고 둘째 줄에는 두지 않는다. 내 재고와 거래처 재고가 함께 품절이면 package다
- 연결로 보낸 발주가 아니라서 앱으로 알릴 수 없다는 글은 까닭 글 아래 `space.tight`에 둔다. 왼쪽은 아이콘 뒤 글자가 시작하는 자리에 맞춘다. `typography.label`, `color.text.tertiary`이고 아이콘이 없다. 까닭이 급해도 같다. 글은 COPY의 "연결됐지만 앱으로 알릴 수 없는 발주"다
- 교환의 클레임 확인 필요에서 재발송을 말하는 글은 까닭 글의 둘째 줄이다. 아이콘을 따로 두지 않고 색은 첫 줄과 같다
- 앞 반품의 물건이 아직 있을 수 있다는 글은 버튼 바로 위의 알리는 글이다. 버튼이 없으면 그 자리에 글만 둔다. 회수 지연에서 누른 결과를 알리는 글과 함께 있으면 이 글이 위이고 사이는 `space.related`다. 글은 COPY의 "앞 반품의 물건이 아직 있을 수 있음"이다
- 버튼 위의 알리는 글의 아이콘은 circle-alert다. 크기는 `size.icon.sm`, 색은 글과 같다. 발주 요약의 "주문 늘어남" 알림과 같은 규칙이다

### 글자와 색

| 글자 | 스타일 | 색 |
| --- | --- | --- |
| 머리의 이름표 | `typography.label-medium` | `color.text.tertiary` |
| 상품명 | `typography.title` | `color.text.primary` |
| 까닭 글, 버튼 위의 알리는 글 | `typography.item` | 위 규칙. 알리는 글은 `color.status.caution-fg` |
| 정보 줄의 이름표 | `typography.label` | `color.text.tertiary` |
| 정보 줄의 값 | `typography.item-strong` | `color.text.primary`. 누르는 값(반품 사진, 겹친 주문)은 `color.text.link` |
| 전과 지금을 견주는 값 | 아래 "전과 지금" | 아래 "전과 지금" |
| 공급처 고르기의 제목 | `typography.item-strong` | `color.text.primary` |
| 고르기 안내, 칸 아래의 안내, 칸 이름 옆의 글 | `typography.label` | `color.text.tertiary` |
| 칸 이름, "보낼 문구" | `typography.label-strong` | `color.text.secondary` |
| 숫자 칸 앞뒤의 글 | `typography.item` | `color.text.secondary` |
| 칸에 적은 값 | `typography.item` | `color.text.primary`. 고르기 전의 글은 `color.text.secondary` |
| 보낼 문구의 글 | `typography.label` | `color.text.primary` |
| 걸린 상품의 이름 | `typography.item` | `color.text.primary` |
| 걸린 상품의 판매 옵션 | `typography.label` | `color.text.tertiary` |
| 걸린 상품의 주문 건수 | `typography.item-strong` | `color.text.primary` |
| "나머지 상품" 줄 | `typography.label-strong` | `color.text.link` |
| 결과 글 | `typography.label` | `color.text.tertiary`. 아이콘 circle-check는 `color.status.ok` |

### 전과 지금

판매처나 거래처에서 바뀐 값을 정보 줄 하나에 "전 → 지금"으로 적는다. 바뀐 것만 적는다.

- 지금 쪽에서 달라진 낱말만 `typography.item-strong`이다. 나머지는 모두 `typography.item-regular`다
- 전은 `color.text.secondary`, 화살표와 지금은 `color.text.primary`다
- 낱말은 띄어쓰기로 나눈다. 전과 지금의 낱말 수가 같으면 같은 순서의 낱말끼리 견준다. 수가 다르면 앞에서부터 같은 낱말과 뒤에서부터 같은 낱말을 빼고, 지금 쪽에 남은 낱말만 굵게 한다. 남은 낱말이 없으면(빠지기만 했으면) 굵게 하지 않는다
- 한 줄에 들어가지 않으면 줄을 바꿔 "→ 지금"을 적는다. 줄이 길어진 모양은 아래 "간격과 크기"에 있다

### 버튼

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 주 버튼 | 할 일을 끝내는 버튼 하나. `color.action.primary-bg`, `color.action.primary-fg`, 높이 `size.control.button`, 폭은 글자에 맞춤 | 같은 색. 높이 `size.control.button-mobile`, 안쪽 폭을 모두 채움 |
| 나머지 버튼 | 테두리 버튼. `color.action.outline-bg`, `color.action.outline-border`, `color.action.outline-fg`, 높이는 주 버튼과 같음 | 같음 |
| 두 버튼의 배치 | 나란히, 사이 `space.related`. 주 버튼이 왼쪽 | 위아래, 사이 `space.related`. 주 버튼이 위 |
| 사실을 묻거나 맞는지 확인을 묻는 두 버튼(보냈는지, 거래처 상품 바뀜, 연결 확인, 재고 확인) | 둘 다 테두리 버튼이고 폭이 같다. 나란히, 사이 `space.related` | 둘 다 테두리 버튼이고 폭이 같다. 나란히, 사이 `space.related`. 폭 360에서도 두 글이 저마다 한 줄에 들어가면(글의 좌우에 `space.button-inner`) 나란히, 하나라도 안 들어가면 둘 다 위아래로 쌓는다. 같은 할 일은 휴대폰 폭이 달라져도 놓는 방식이 바뀌지 않는다. 연결 확인은 위아래다 |
| 놓이는 자리 | 제자리. 칸 아래로 밀려 안 보이면 칸 아래에 붙는다(결정표 J) | 늘 창 아래에 고정. 할 일이 여럿이면 펼친 상자 안 |

묻는 두 버튼의 한쪽을 칠하면 견주지 않고 칠한 쪽을 누르기 때문에 둘 다 테두리로 둔다.

글자는 `typography.item-strong`, 모서리는 `radius.control`, 글자 좌우는 `space.button-inner`다. 누르면 글이 바뀌는 버튼은 가장 긴 글의 폭으로 고정한다. 저장 버튼을 누른 동안의 폭은 아래 상태 표를 따른다. PC에서 "지금 확인" 버튼은 174px, "문구 복사" 버튼은 105px이다.

### 고르는 줄

"다른 공급처 고르기"를 누르면 정보 줄 아래에 나온다. 순서와 접는 규칙은 SERVICE_SPEC을 따른다.

- 고른 줄은 결정표 G의 목록 줄과 같다. 면 `color.bg.selected`, 모서리 `radius.control`, 공급처 이름과 다음 발주는 `color.text.link`, 체크 표시는 `size.icon.sm`. 이름은 `typography.item-strong`, 다음 발주는 `typography.label-strong`이 된다
- 고르지 않은 줄의 이름은 `typography.item`과 `color.text.primary`, 다음 발주는 `typography.label`과 `color.text.secondary`다
- 이름 아래에 공급가를 `typography.label-medium`과 `color.text.tertiary`로 적는다. 기한을 넘기는 곳은 그 자리에 `color.status.caution-fg` 글을 둔다. 고른 뒤에도 이 색은 그대로다
- 다음 발주는 PC에서 줄의 오른쪽 끝, 휴대폰에서 이름 바로 아래 줄이다. 휴대폰의 체크 표시는 오른쪽 끝에 있다
- 고른 공급처의 품목명을 모르면 목록 아래에 품목명 칸이 나온다. 비워 두어도 버튼을 누를 수 있다
- 기한을 넘기는 곳을 고르면 버튼 위에 `color.status.caution-fg`로 한 줄 알린다. 버튼은 누를 수 있다
- 고를 곳이 없으면 목록 대신 제목과 안내를 두고, 주 버튼이 "공급처 추가"가 된다

### 간격과 크기

값은 Figma의 Auto Layout에서 읽었다. px로 적은 값은 맞는 토큰이 아직 없는 값이다. 선은 모두 `border.width.default`와 `border.color.subtle`이고, 상자의 안쪽 여백은 선까지 든 값이다.

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 면 | `color.bg.surface`. 폭 `size.layout.detail`, 왼쪽에 선 | `color.bg.surface`. 창은 아래 "휴대폰의 창" |
| 안쪽 여백 | `space.page` | 좌우 `space.group-detail`. 넘어가는 내용의 위아래 `space.related` |
| 머리 | 이름표 아래 `space.stack`에 상품명 | 높이 `size.sheet.header`. "닫기"는 폭 68px, 높이 `size.control.touch-min`, 면 `color.action.quiet-bg`, 글자 `color.action.quiet-fg` |
| 상품명과 까닭 글 사이 | `space.stack` | `space.stack` |
| 까닭 글 | 높이 24px, 아이콘과 글 사이 `space.related` | 같음. 두 줄이면 높이가 늘어남 |
| 까닭 글과 정보 줄 사이 | `space.group-detail` | `space.stack` |
| 정보 줄 | 높이 `size.row.detail`, 아래에 선. 이름표 자리 124px, 값과의 사이 12px | 높이 `size.row.detail-mobile`, 아래에 선. 이름표와 값 사이 `space.related` |
| 값이 한 줄에 들어가지 않는 정보 줄 | 값만 제자리에서 줄을 바꾸고 이름표는 첫 줄에 맞춘다. 위아래 16px | 이름표 아래로 값을 내려 왼쪽에 맞춘다. 이름표와 값 사이 `space.tight`, 위아래 12px |
| 겹친 주문의 안내(송장 확인) | 주문번호 아래 `space.tight`, 값의 왼쪽에 맞춤. `typography.label`, `color.text.tertiary`, 아이콘 없음. 줄은 내용만큼 높아진다 | 주문번호 아래 `space.tight`, 오른쪽에 맞춤. 나머지는 같음 |
| 정보 줄과 더할 자리 사이 | `space.group-detail` | `space.group-detail` |
| 더할 자리(없으면 정보 줄)와 버튼 사이 | `space.group-detail` | 버튼 자리는 창 아래에 고정. 선과 안쪽 여백은 아래 "휴대폰의 창" |
| 고르기 안의 제목, 목록, 칸 사이 | 16px. 제목과 안내 사이 `space.tight` | 같음 |
| 고르는 줄 | 높이 `size.row.list`, 좌우 `space.row-inner`, 두 줄 사이 `space.tight` | 높이는 내용에 맞춤. 위아래 `space.related`, 좌우 `space.row-inner`, 줄 사이 `space.tight` |
| 고르는 목록과 버튼 사이 | 16px | 버튼 자리에 고정 |
| 입력 칸 | 높이 44px, 좌우 `space.row-inner`, 모서리 `radius.control`, 테두리 `border.width.default`와 `border.color.field`, 면 `color.bg.surface` | 높이 `size.control.touch-min`, 나머지는 같음 |
| 칸 이름, 칸, 아래 글의 사이 | `space.related` | `space.related` |
| 택배사와 송장번호 | 나란히 같은 폭, 사이 12px | 나란히, 사이 `space.related`. 택배사는 폭 132px, 나머지는 송장번호. 오류 글은 송장번호 칸 아래에 그 폭으로 |
| 짧은 숫자 칸(수량 배수, 지금 수량) | 폭 가득 늘리지 않는다. 수량 배수 64px, 지금 수량 96px. 앞뒤 글과의 사이 `space.related`. 나머지는 입력 칸과 같음 | 같음 |
| 칸에 딸린 안내(적용되는 주문 수) | 칸 아래 `space.related`. 아이콘 없음 | 같음 |
| 보낼 문구 상자 | 면 `color.bg.canvas`, 모서리 `radius.control`, 안쪽 여백 16px. 이름과의 사이 `space.related` | 같음 |
| 걸린 상품 한 줄 | 높이 `size.row.list`, 이름과 판매 옵션 사이 `space.tight`, 아래에 선 | 같음 |
| "나머지 상품" 줄 | 높이 44px | 높이 `size.control.touch-min` |
| 버튼 위의 알리는 글과 버튼 사이 | `space.stack` | `space.stack`. 알리는 글도 창 아래에 고정 |
| 다시 요청한 결과 글과 버튼 사이 | 누른 버튼이 있던 왼쪽에 두고 버튼과 나란히, 사이 16px | 버튼 위, 사이 `space.stack`. 창 아래에 고정 |

### 휴대폰의 창

창의 면, 폭, 높이, 머리, 아래 버튼 자리는 [발주 요약](order-summary.md)의 "휴대폰의 창"과 같다.

## 상태

| 상태 | 어떻게 보이나 |
| --- | --- |
| 기본 | 구성의 여섯 자리를 순서대로 보인다. 어느 정보 줄과 버튼이 오는지는 아래 "할 일 종류" |
| 고르는 중 | 품절에서만. 고르기 전에는 "이 공급처로 정하기"가 비활성이고, 한 곳을 고르면 주 버튼이 된다 |
| 입력 전 | 송장 넣기, 발주서 빈칸, 지금 수량을 열었을 때. 빈칸이 있고 주 버튼은 비활성, 테두리 버튼은 누를 수 있다. 송장 확인은 받은 값이 채워져 있고, 하나라도 바꾸기 전에는 주 버튼이 비활성이다. 수량 배수는 지금 배수가 채워져 있고 두 버튼을 모두 누를 수 있다. 송장 넣기의 택배사는 미리 골라 둔 곳이 보이고, 기록이 없으면 고르라는 글이 보인다 |
| 입력함 | 필요한 칸을 모두 채우면 주 버튼을 누를 수 있다. 송장 확인은 받은 값에서 하나라도 바꾸면 누를 수 있다. 수량 배수를 고치면 칸 아래에 적용되는 주문 수를 알린다 |
| 입력 오류 | 송장번호가 택배사와 맞지 않을 때. 누른 뒤에 나온다. 칸의 테두리와 칸 아래 글이 `color.status.urgent-fg`다. 적은 값은 그대로 있고 주 버튼도 누를 수 있다(결정표 G) |
| 일부 확인 못 함 | 값 일부만 읽지 못했을 때. 읽은 값은 그대로 보인다. 아래 "값 일부를 읽지 못했을 때" |
| 누른 동안 | "전달함", "돌려보냈어요", 송장 넣기, 저장하기, 확인했다고 표시하기 등 저장하는 버튼은 누른 버튼만 [발주 시각과 쉬는 날](dispatch-schedule.md)의 "저장하는 중"과 같은 비활성 모양이 된다. 글은 [COPY](../../docs/COPY.md)의 "발주 시각과 쉬는 날을 저장하는 동안"에 있는 "저장하는 중"을 쓰고, 버튼에 따로 정한 글이 있으면 그 글을 쓴다. PC에서는 왼쪽 끝을 고정하고 글 길이에 맞춰 오른쪽으로 늘린다. 휴대폰은 폭이 그대로다. 다른 버튼은 모습이 그대로이고 "문구 복사"는 계속 쓸 수 있다. 저장하지 못하면 버튼의 글과 동작이 돌아오고 버튼 위에 알리는 글을 보인다("전달함"과 "돌려보냈어요"의 글은 R487). "지금 확인"은 두 버튼이 모두 비활성이 되고 누른 버튼의 글이 "확인하는 중"으로 바뀐다. 상품과 무관한 할 일의 확인 버튼도 같은 비활성 모양이다 |
| 알림 | 누른 결과가 끝나지 않았을 때 버튼 위에 `color.status.caution-fg`로 한 줄 알린다. 아이콘은 circle-alert다. 아래 "누른 뒤" |
| 처리한 뒤 | 까닭 자리에 circle-check와 결과 글을 둔다. 처리할 일 줄, 끝난 일의 공급처 줄, 버튼이 없어진다. 확인된 취소는 기한 줄도 없어진다 |
| 종료된 할 일 | 이어 읽는 목록의 ‘해결됨’과 ‘저절로 해결됨’ 배지는 고른 줄과 가리킨 줄에서도 면 `color.bg.surface`, 안쪽 선 `border.width.default`·`border.color.field`(#D9DFE7), 글자 `color.text.tertiary`를 쓴다. 높이 22px, 모서리 4px, 글자 14px/500이다. 상세의 ‘이미 해소됐어요’는 펼친 상자 안에서도 기존 위치와 간격에 16px circle-check를 `color.status.ok`(#217353), 15px/500 글자를 `color.text.primary`로 표시한다. 상품과 무관한 목록에서는 이름 아래 4px에 같은 배지를 두고, 누를 수 있는 종료 줄에만 16px chevron-right를 `color.text.tertiary`로 표시한다. 세로 중앙에서 글과 8px 이상 떼고 아이콘 오른쪽 끝을 아래 선 끝에 맞춘다(1440px 화면에서 x=1384). 글 시작점과 줄 초점 선은 유지한다 |
| 상품과 무관한 할 일 상세 | 종료되었거나 다시 열린 상세를 읽는 동안에도 왼쪽의 ‘상품과 무관한 할 일’ 줄을 현재 선택으로 표시한다. 면은 `color.bg.selected`, 글자와 아이콘은 `color.text.link`, 체크는 16px이다. 줄을 누르면 상품과 무관한 할 일 목록으로 돌아간다 |
| 할 일 여럿 | 급한 하나를 상자로 펼치고 나머지는 접힌 줄이다. 아래 "한 상품에 할 일이 여럿" |
| 가리킴 | 면: 주 버튼 `color.action.primary-bg-hover`, 테두리 버튼 `color.action.outline-bg-hover`, 고르는 줄과 접힌 줄과 이름 줄 `color.bg.row-hover`, 글자 버튼 `color.action.quiet-bg-hover`. 입력 칸은 면은 그대로이고 테두리만 `border.color.field-hover`다. 고른 줄은 그대로다(F-051) |
| 초점 | `border.width.focus`, `color.border.focus`, 바깥으로 `border.offset.focus`(F-051) |
| 누름 | 면: 주 버튼 `color.action.primary-bg-pressed`, 테두리 버튼 `color.action.outline-bg-pressed`, 고르는 줄과 접힌 줄과 이름 줄 `color.bg.row-pressed`, 글자 버튼 `color.action.quiet-bg-pressed`. 입력 칸은 가리킴과 같다. 고른 줄은 그대로다(F-051) |
| 비활성 | 면 `color.action.disabled-bg`, 글자 `color.action.disabled-fg`, 테두리 없음. 필요한 칸을 채우기 전, 확인하는 동안, 다시 확인할 수 있을 때까지 쓴다. 못 누르는 글자 버튼은 바탕 없이 글자만 `color.text.tertiary`다. 남은 시간처럼 읽어야 하는 글이라 `color.action.disabled-fg`를 쓰지 않는다 |

### 할 일 종류

정보 줄은 처리할 일, 판매 옵션, 판매채널로 시작한다. 재고의 할 일은 이 세 줄로 시작하지 않고 표의 줄만 둔다. 거래처 상품의 할 일은 판매채널 줄을 두지 않는다. 표에는 그 뒤에 이어지는 줄을 적는다. 발송 마감, 안전재고 부족, 공급처 응답 없음은 줄을 처음부터 모두 적었다. 값을 모를 때 줄을 숨기는 규칙은 SERVICE_SPEC을 따른다. "까닭"과 "글"은 COPY의 묶음 이름이다.

| 종류 | 까닭 | 정보 줄 | 버튼 | 버튼의 글 | 확정 화면 |
| --- | --- | --- | --- | --- | --- |
| 발송 마감 | 상품 상세의 마감 안내 | 처리할 일, 판매 옵션, 판매채널, 최근 30일 판매 | 주 버튼 하나 | 상품 상세의 버튼 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1596) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-50183) |
| 발송 확인 | 판매처 송장 또는 재발송의 반품·교환 표시를 확인하는 까닭 | {판매처} 상태·확인 시각, 있는 경우 {판매처} 송장, 선 아래 발송 기한 | 같은 폭의 테두리 버튼 둘과 판매처 링크 | 아직 안 보냈어요 · 이미 보냈어요 · {판매처}에서 확인하기 | [안 1 확정 기준](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-3) |
| 안전재고 부족 | 상품 상세의 안전재고 안내 | 지금 재고, 안전재고, 추천 발주, 추천 근거, 최근 30일 판매. 판매 옵션이 둘 이상인 상품이면 맨 앞에 판매 옵션 | 주 버튼 하나 | 상품 상세의 버튼 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=782-6091) |
| 품절 | 품절의 상세 | 주문번호, 공급처와 답한 시각, 발송 기한 | 주 버튼과 테두리 버튼 | 품절의 상세, 다른 공급처 고르기 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50157) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50191) |
| 취소 차단, 공급처가 멈춤 | 취소 차단의 상세 | 주문번호, 공급처 답, 취소 처리 기한 | 주 버튼과 테두리 버튼 | 취소 차단의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50509) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50924) |
| 취소 차단, 직접 출고 | 자체 출고 주문의 취소 요청 | 주문번호, 취소 처리 기한 | 같은 폭의 테두리 버튼 둘 | 자체 출고 주문의 취소 요청 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50756) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-51241) |
| 취소 차단, 연결되지 않은 공급처 | 취소 차단의 상세 | 주문번호, 공급처, 연락처, 취소 처리 기한, 아래에 보낼 문구 | 주 버튼과 테두리 버튼 | 취소 차단의 상세, 위의 보낼 문구 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50800) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-51309) |
| 반품 확인 | 반품 확인의 상세 | 주문번호, 반품 까닭, 확인 결과, 처리 기한 | 주 버튼과 테두리 버튼 | 반품 확인의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50844) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-51564) |
| 공급처 없음 | 공급처 없음의 상세 | 비어 있는 것, 최근 30일 판매 | 주 버튼 하나 | 공급처 없음의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50880) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-53866) |
| 연결 필요 | 연결 필요의 상세 | 판매 옵션 자리에 판매처 옵션, 이어서 기다리는 주문, 가장 이른 발송 기한 | 주 버튼 하나 | 연결 필요의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50916) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-54182) |
| 송장 입력 | 송장 입력의 상세 | 주문번호, 발송 기한. 아래에 입력 칸 둘 | 주 버튼과 테두리 버튼 | 송장 입력의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50968) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-51896) |
| 발주서 빈칸 | 발주서 빈칸의 상세 | 주문번호, 공급처, 발주 시각. 아래에 빠진 칸 | 주 버튼 하나 | 발주서 빈칸의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-51137) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-52557) |
| 공급처 응답 없음 | 공급처 응답 없음의 상세 | 처리할 일, 공급처, 보낸 시각, 답을 기다린 시각, 연락처. 아래에 걸린 상품 | 주 버튼과 테두리 버튼 | 공급처 응답 없음의 상세, 여러 상품에 걸친 할 일의 상품 줄 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50616) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-52891) |
| 거래처 상품 바뀜 | 거래처 상품 바뀜의 상세 | 거래처, 바뀐 내용(전과 지금), 기다리는 주문, 가장 이른 발송 기한. 아래에 수량 배수 칸 | 같은 폭의 테두리 버튼 둘 | 거래처 상품 바뀜의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50222) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50252) |
| 거래처 상품 연결 끊김 | 거래처 상품 연결 끊김의 상세 | 거래처, 끊긴 때, 기다리는 주문, 가장 이른 발송 기한 | 주 버튼과 테두리 버튼 | 거래처 상품 연결 끊김의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50418) |
| 연결 확인 | 연결 확인의 상세 | 바뀐 판매처 옵션이나 판매처 상품명(전과 지금), 기다리는 주문, 가장 이른 발송 기한 | 같은 폭의 테두리 버튼 둘 | 연결 확인의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50594) · [PC, 긴 상품명](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50684) · [휴대폰, 긴 상품명](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50668) |
| 재고 확인 | 재고 확인의 상세 | 끄기 전 재고. 판매 옵션이 둘 이상인 상품이면 맨 앞에 판매 옵션 | 같은 폭의 테두리 버튼 둘 | 재고 확인의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50774) |
| 재고 불일치 | 재고 불일치의 상세 | 지금 재고. 판매 옵션이 둘 이상인 상품이면 맨 앞에 판매 옵션 | 주 버튼과 테두리 버튼 | 재고 불일치의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50913) |
| 송장 확인 | 송장 확인의 상세 | 주문번호, 공급처, 연락처, 받은 송장, 겹친 주문(겹쳤을 때만), 발송 기한. 아래에 입력 칸 둘 | 주 버튼 하나 | 송장 확인의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50983) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-51067) · [PC, 겹침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51083) · [휴대폰, 겹침](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1101-50432) |
| 송장 반영 확인 | 송장 반영 확인의 상세 | 주문번호, 송장, 올린 시각, 발송 기한 | 주 버튼과 테두리 버튼 | 송장 반영 확인의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51187) |
| 취소 확인, 이미 출고됨 | 이미 출고됨의 상세 | 주문번호, 공급처 답, 송장, 취소 처리 기한 | 주 버튼과 테두리 버튼 | 이미 출고됨의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51365) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-51473) |
| 취소 확인, 취소된 주문 출고 | 취소된 주문 출고의 상세 | 주문번호, 공급처, 연락처, 송장 | 주 버튼 하나 | 취소된 주문 출고의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51450) |
| 취소 확인, 클레임 확인 필요 | 클레임 확인 필요의 상세 | 주문번호, 판매처 상태, 처리 기한 | 주 버튼과 테두리 버튼 | 클레임 확인 필요의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51533) |
| 교환 확인, 클레임 확인 필요. 재발송을 이미 보냄 | 클레임 확인 필요의 상세 | 주문번호, 공급처, 연락처, 판매처 상태 | 주 버튼과 테두리 버튼 | 클레임 확인 필요의 상세 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1101-50967) |
| 상품과 무관한 할 일 | 줄마다 이름과 아래 글 | 없음 | 줄마다 테두리 버튼 하나 | 주문 수집 지연, 클레임 확인 지연, 위 둘이 안 됨 | [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1053-50156) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-54486) |

- 안전재고 부족에서 판매 옵션 줄을 두는 것은 재고가 옵션마다 다르기 때문이다. 옵션이 하나면 확정 화면 그대로다
- 송장 확인의 겹친 주문: 판매처에 이미 올라간 주문번호 아래에만 안내 한 줄을 둔다. 주문번호가 여럿이면 그 번호 아래에만 둔다. 까닭 글은 그대로다. 글은 COPY의 "송장 확인의 상세"
- "처리할 일" 줄과 접힌 줄, 이름 줄의 이름은 급해도 그 종류의 이름이다. "발송 마감 임박"은 발송 마감의 상세에서만 쓴다
- 연결 확인에서 판매처 상품명이 빈 글이면 줄을 숨기지 않고 COPY의 "연결 확인의 상세"가 정한 상품명이 없다는 말을 적는다
- 까닭 글이 바뀌는 때(발주 시각, 품목명, 상품 코드가 없음, 교환 확인, 발주하기 전에 온 취소, 상품이 연결되지 않은 주문의 취소와 반품)는 COPY를 따른다. 확정 화면은 없다
- 판매처 연결의 할 일은 확정 화면에 없어 아직 정하지 않음
- 아래 여덟은 글과 줄만 다르고 모양은 위의 종류와 같아 그림을 따로 두지 않는다. 정보 줄은 SERVICE_SPEC의 "할 일의 상세" 표를, 글과 버튼 이름은 COPY의 묶음을 따른다. 버튼이 둘이면 앞의 것이 주 버튼이다

| 그림이 없는 종류 | COPY의 묶음 | 모양이 같은 종류 |
| --- | --- | --- |
| 품절, 재고 품절 | 재고 품절의 상세 | 안전재고 부족 |
| 품절, 거래처 재고 품절 | 거래처 재고 품절의 상세 | 거래처 상품 연결 끊김. 버튼은 주 버튼 하나 |
| 취소 확인, 다시 보내 달라고 알리기 | 다시 보내 달라고 알리기의 상세 | 취소 차단, 연결되지 않은 공급처 |
| 반품 확인이나 교환 확인, 회수 안내 | 회수 안내의 상세, 위의 보낼 문구 | 취소 차단, 연결되지 않은 공급처 |
| 반품 확인이나 교환 확인, 회수 지연 | 회수 지연의 상세 | 취소 확인, 클레임 확인 필요 |
| 반품 확인이나 교환 확인, 돌려보내기 | 돌려보내기의 상세 | 취소 확인, 취소된 주문 출고 |
| 교환 확인, 클레임 확인 필요. 재발송을 보내기 전 | 클레임 확인 필요의 상세 | 취소 확인, 클레임 확인 필요 |
| 발주 시각이 없어 기다리는 주문 | 발주 시각이 없어 기다림 | 공급처 응답 없음. 다른 점은 아래 |

- 발주 시각이 없어 기다리는 주문: 제목은 공급처 이름이다. 처리할 일 줄과 공급처 줄을 두지 않고 정보 줄은 가장 이른 발송 기한 하나다. 모르면 숨긴다. 까닭 글의 아이콘은 package다. 아래에 걸린 상품을 둔다. "발주 시각 정하기"가 주 버튼, "지금 발주"가 테두리 버튼이다. "발주 시각 정하기"를 누르면 그 공급처의 [발주 시각과 쉬는 날](dispatch-schedule.md)로 간다
- 연결된 내 상품이 삭제된 연결 확인은 연결 필요와 같은 모양이다. 버튼은 주 버튼 하나이고 판매 금액은 비운다. 연결됐던 상품 줄을 포함한 정보 줄과 글은 SERVICE_SPEC의 "연결 확인의 버튼"과 COPY의 "연결 확인의 상세"를 따른다
- 돌려보내기에서 받는 사람 정보가 가려진 뒤에는 "돌려보냈어요" 버튼 위에 알리는 글을 둔다. 모양은 위 "까닭 글과 배지"의 버튼 위의 알리는 글과 같고, 길면 줄을 바꾸고 아이콘은 첫 줄에 맞춘다. 까닭 글은 그대로다. 누른 결과를 알리는 글이 함께 있으면 이 글이 위, 누른 결과가 아래이고 사이는 `space.related`다. 그림은 없다. 글은 COPY의 "돌려보내기의 상세"

### 발송 확인

`{판매처}`는 상세 맨 위 ‘{판매처} · 주문번호’에 나오는 이 주문의 실제 쇼핑몰 이름(예: 토스쇼핑)이다. 이름을 모르거나 `HomeSalesChannel.name` 계약 범위인 1~80자를 벗어나면 ‘판매처’로 적는다. 까닭 글, ‘{판매처} 상태’, ‘{판매처} 송장’, ‘{판매처}에서 확인하기’, 누른 동안의 ‘{판매처}에서 확인하는 중’, 값 변경·발송 확인됨·재조회 실패 문구에서 같은 이름을 쓴다. [오너 결정 F-062](../feedback.md) · [문구 기준](../../docs/COPY.md) · [기획 PR #402](https://github.com/tom783/sellerOrder/pull/402)

상품과 판매 옵션으로 시작하고, ‘{판매처} 상태’와 확인 시각, ‘{판매처} 송장’을 발송 기한과 선으로 나눈다. 정보마다 줄을 따로 둔다. 송장은 값이 있을 때 보이고, 사라진 번호를 다시 물을 때는 이전 번호 뒤에 ‘지금은 {판매처}에 없어요’를 적는다. [안 1 확정 기준](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-3) · [PC 1440px](https://www.figma.com/proto/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-342&starting-point-node-id=1946-342) · [휴대폰 390px](https://www.figma.com/proto/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-469&starting-point-node-id=1946-469) · [휴대폰 320px](https://www.figma.com/proto/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-575&starting-point-node-id=1946-575)

- ‘아직 안 보냈어요’와 ‘이미 보냈어요’는 같은 폭의 테두리 버튼이다. ‘{판매처}에서 확인하기’는 PC에서 두 답 옆 같은 줄에 둔다. 휴대폰은 위에서부터 ‘{판매처}에서 확인하기’, 재조회 실패 알림이 있으면 그 알림, 창 아래에 고정한 두 답 순서다. 알림이 없을 때만 링크가 두 답 바로 위에 온다.
- 까닭 글에는 `clipboard-list`를 두고, 먼저 확인할 일이면 `color.status.urgent-fg`, 그 밖에는 `color.status.caution-fg`를 쓴다. 다시 읽지 못해 답을 다시 할 수 있을 때는 `circle-alert`와 `color.status.caution-fg`로 두 답 버튼 바로 위에 알린다. 휴대폰에서는 이 알림이 ‘{판매처}에서 확인하기’와 두 답 사이에 온다.
- 휴대폰 320px에서도 최대 80자의 공백 없는 쇼핑몰 이름을 포함해 이름, 까닭 글, 이름표, 재조회 실패 알림은 폭 안에서 줄을 바꾼다. 본문이 길어지면 창 아래의 고정된 두 답과 안전 영역 위에서 스크롤할 수 있게 하여 글이 버튼에 가려지지 않게 한다. ‘{판매처}에서 확인하기’가 두 줄을 넘으면 화면에서는 이름 부분만 말줄임하고 ‘에서 확인하기’를 끝까지 보인다. 보조기술에는 전체 쇼핑몰 이름이 들어간 동작 이름을 제공한다. [320px 18자 긴 이름 검증](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1986-634)
- 누르는 순간 까닭이 사라져도 발주하기 전이면 ‘이미 보냈어요’를 저장해 끝낸다. 사라진 번호는 이력에만 남긴다(R450). 그사이 보낸 발주서나 받은 발주 파일에 들어갔으면 공급처에 알리는 안내로 잇는다. ‘이미 보냈어요’를 저장하지 못한 채 까닭이 사라지면 발주를 막고 다시 묻는다. 물을 때의 송장 뒤에 ‘지금은 {판매처}에 없어요’를 적고, 새 송장이나 반품·교환 표시가 들어오면 그 값으로 묻는다(R452). 까닭이 모두 사라져 다시 묻는 중 ‘아직 안 보냈어요’를 눌렀으나 판매처를 읽지 못하면 할 일을 닫는다(R456). 누르는 사이 취소가 들어오면 취소를 먼저 처리한다. [까닭 소실과 재질문](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-32059)
- ‘아직 안 보냈어요’의 다음 처리는 최신 결과를 따른다. 받는 사람 정보를 가져오는 중에는 보던 상세를 다시 열어도 진행 상태가 이어지고, 실패가 확인되면 ‘다시 가져오기’를 보인다. 수집은 끝났으나 주소 등 필수값이 비었으면 발주서 필수 칸의 안내로 이어진다. 직접 출고 주문은 직접 출고 목록으로, 발주 시각을 기다리는 주문은 ‘발주 시각 정하기’로 잇는다. 공급처와 같은 시각을 쓰는 주문은 해당 공급처의 ‘발주 시각과 쉬는 날’을 연다(R430). [받는 사람 정보와 다음 처리](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-33477)
- 상품이 미연결이면 ‘상품 연결하기’가 해당 판매처 상품·옵션을 연다. 휴대폰 ‘닫기’는 창을 닫고 보던 자리를 복원한다. ‘전체 할 일’은 전체 목록을 열고, PC에서는 닫기 없이 이 경로를 쓴다. 두 경로 모두 처리 결과와 최신 목록·건수를 보여 준다. [최신 홈 복귀](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-30474)

개발에서는 판과 권한, 접수 후 60초와 늦은 응답, 중복 요청을 확인한다. 취소 우선과 저장 실패 뒤 재발주 차단, 실제 받는 사람 정보 재수집과 빈 주소 필수 칸, 원래 상품·옵션으로 가는 경로를 대조한다. 판매처 확인 링크가 해당 상품주문의 판매처를 열고, 돌아올 때 최신 값과 목록·건수, 보던 자리를 확인한다. R488의 버튼·결과 초점과 낭독은 키보드와 화면 읽기 도구로 확인하고 320px 실제 브라우저에서 값과 행동이 겹치지 않는지 본다. [개발 인계](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1947-20)

### 한 상품에 할 일이 여럿

- 순서는 목록 줄의 배지와 같다. 첫 건을 펼치고 나머지는 한 줄씩 접는다. 접힌 줄을 누르면 그 줄이 펼쳐지고 펼쳐 있던 줄이 접힌다
- 상품명 아래의 까닭 글은 없애고 펼친 상자 안에 둔다. 처리할 일은 상자의 이름 줄이 말하므로 정보 줄에서 뺀다
- 이름 줄: 왼쪽에 종류와 건수(`typography.item-strong`, `color.text.primary`), 바로 뒤에 `space.tight`를 두고 chevron(`size.icon.sm`), 오른쪽 끝에 기한(`typography.label`, `color.text.tertiary`). 취소된 주문 출고는 기한 대신 COPY가 정한 글을 같은 모양으로 적는다([1097:51614](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51614))
- 접힌 줄이 먼저 확인할 일이면 오른쪽 끝의 글(기한이나 그 자리의 글)은 `color.status.urgent-fg`다. 펼친 상자의 이름 줄은 급해도 `color.text.tertiary` 그대로다(F-057)
- 버튼은 휴대폰에서도 펼친 상자 안에 있다. 창 아래에 고정하지 않는다

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 상품명과 첫 상자 사이 | `space.group-detail` | `space.stack` |
| 상자 | 네 쪽에 선, 모서리 `radius.control` | 같음 |
| 상자의 안쪽 여백 | 위 `space.stack`, 좌우와 아래 `space.group-detail` | 위 4px, 좌우 `space.row-inner`, 아래 `space.box-inner` |
| 이름 줄의 높이 | 36px | `size.control.touch-min` |
| 상자 안의 이름 줄, 까닭 글, 정보 줄 사이 | `space.stack` | `space.related` |
| 정보 줄과 버튼 사이 | `space.group` | `space.group` |
| 접힌 줄 | 높이 52px, 아래에 선. 앞 줄이나 상자와 `space.tight` | 같음 |

### 누른 뒤

"지금 확인"

| 언제 | 까닭 글 | 버튼 위의 알림 | 판매처에서 처리하기 | 지금 확인 버튼 | PC | 휴대폰 |
| --- | --- | --- | --- | --- | --- | --- |
| 확인하는 중 | 그대로 | 없음 | 비활성 | 비활성 | [1068:50670](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50670) | 그림 없음 |
| 아직 반영되지 않음 | 그대로 | 있음 | 누를 수 있음 | 비활성. 남은 초를 보임 | [1068:50714](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50714) | [1068:51137](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-51137) |
| 확인하지 못함 | 그대로 | 있음 | 누를 수 있음 | 누를 수 있음. 다시 확인하기 | [1068:50769](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50769) | 그림 없음 |
| 확인됨 | 결과 글로 바뀜 | 없음 | 없어짐 | 없어짐 | [1068:50824](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50824) | 그림 없음 |

글은 COPY의 "지금 확인을 누른 뒤"와 "지금 확인으로 확인됨"이다. 품절에서는 판매처 화면을 연 뒤 "판매처에서 품절 취소하기"가 "지금 확인" 버튼으로 바뀌고, 상세를 다시 열면 처음 버튼으로 돌아간다.

그 밖의 버튼

- 문구 복사, 됨: 버튼의 글만 잠시 바뀌었다가 돌아온다. 폭과 색은 그대로다([1068:50851](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50851))
- 문구 복사, 안 됨: 버튼 위에 알리는 글이 나오고 버튼은 그대로다([1068:50903](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50903)). 글은 COPY의 "문구 복사를 누른 뒤"
- 직접 출고의 "이미 보냈어요": 같은 자리에 송장 입력과 같은 칸이 열린다. 까닭 글의 색은 그대로 급함이고, 버튼은 "송장 넣기"와 "돌아가기"가 된다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50618) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1068-50966))
- 거래처 상품 연결 끊김의 "다시 요청하기": 그 버튼 자리에 circle-check와 결과 글이 오고 "공급처 바꾸기"는 그대로 테두리 버튼으로 남는다. 까닭 글과 정보 줄은 그대로다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50504) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50463))
- 재고 확인의 "수량 다시 넣기": 정보 줄 아래에 지금 수량 칸이 열리고 버튼은 "저장하기"와 "돌아가기"가 된다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50840) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50872)). 재고 불일치의 "지금 수량 넣기"도 같다. 칸이 처음부터 열린 때는 "저장하기"만 둔다
- 송장 반영 확인에서 송장이 없는 것을 확인함: 까닭 글은 그대로이고 버튼 위에 알리는 글이 나온다. 버튼은 "다시 올리기"가 주 버튼, "판매처에서 확인하기"가 테두리 버튼이 된다([PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-51272) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-51267)). 판매처 화면을 연 뒤에는 테두리 버튼이 "지금 확인"이 된다
- 직접 출고의 "아직 안 보냈어요"를 누른 뒤는 확정 화면에 없어 아직 정하지 않음
- 공급처를 정한 뒤: 처리한 뒤의 모양([1054:50720](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50720)). 송장, 발주서 빈칸, 응답 없음과 그 밖의 할 일도 같은 모양에 COPY의 글을 쓴다

### 값 일부를 읽지 못했을 때

상세의 값 가운데 일부만 읽지 못했을 때다. 상세 전체를 다시 확인하지 못했을 때는 결정표 G를 따른다. 따로 그린 화면은 없고 개발된 화면으로 확정했다(F-057).

- 읽지 못한 줄의 값은 COPY의 "확인 못 함"이다. 모르면 숨기는 줄도 이때는 숨기지 않는다
- 마지막 정보 줄 아래 `space.related`에 왼쪽을 맞춘 글자 버튼 "다시 확인하기"를 하나만 둔다. `typography.label-strong`, `color.text.link`, 높이는 PC `size.control.text-button`, 휴대폰 `size.control.touch-min`이다. 아래와는 `space.group-detail` 떨어진다. 보낼 문구나 입력 칸이 있으면 그 위에 온다
- 휴대폰에서는 창 아래에 고정하지 않고 내용과 함께 넘어간다. 할 일이 여럿이면 펼친 상자 안의 같은 자리다
- 누르면 읽지 못한 것을 모두 다시 읽는다. 누른 동안 값은 "확인 중"이 되고 버튼은 제자리에서 못 누르는 글자 버튼이 된다
- 맨 위에 같은 버튼이 있으면 두지 않는다
- 읽지 못한 값이 있어야 쓸 수 있는 처리 버튼은 두지 않는다

### 상품과 무관한 할 일

제목 아래에 할 일을 한 줄씩 둔다. 까닭 글, 정보 줄, 이름표가 없다. 줄에는 이름(`typography.item-strong`, `color.text.primary`), 아래 글(`typography.label`, `color.text.tertiary`), 테두리 버튼 하나가 있다.

| 자리 | PC | 휴대폰 |
| --- | --- | --- |
| 제목 | `typography.title`, 아래 `space.stack`에 첫 줄 | 창의 머리 자리에 "닫기"와 나란히 |
| 버튼의 자리 | 줄의 오른쪽 끝, 세로 가운데. 줄마다 폭이 같다 | 글 아래에 안쪽 폭을 모두 채움. 창 아래에 고정하지 않는다 |
| 줄의 안쪽 여백 | 위아래 16px, 아래에 선 | 위 `space.stack`, 아래 16px. 줄 사이에만 선, 선과 다음 줄 사이 `space.stack` |
| 이름과 아래 글 사이 | `space.tight` | `space.tight` |
| 글과 버튼 사이 | 24px 이상 | `space.stack` |
| 누른 동안 | 누른 버튼이 비활성이 되고 글이 바뀐다([1055:50358](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1055-50358)) | 그림 없음. PC와 같은 비활성 |
| 안 됨 | 아래 글이 안 됐다는 글로, 버튼이 "연결 확인하기"로 바뀐다. 줄과 글의 색은 그대로다([1055:50373](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1055-50373)) | 확정 화면에 없어 아직 정하지 않음 |

다시 읽기가 되면 그 줄이 없어진다.

## 동작

- "다른 공급처 고르기"를 누르면 고르는 자리가 다 보이도록 내용을 넘긴다. 다 들어가면 내용의 끝까지 넘기고, 더 길면 고르는 자리의 제목이 맨 위에 온다. 내용의 끝보다 더 넘기지 않는다
- PC는 상세 칸 안에서 넘어간다. 휴대폰은 머리와 아래 버튼이 고정이고 가운데 내용만 넘어간다
- 처리한 뒤의 모양은 다른 줄을 고르거나 홈을 떠날 때까지 남는다. 할 일은 목록과 숫자에서 바로 빠진다
- 목록을 검색해도 열어 둔 상세는 그대로다
- 걸린 상품이 다섯을 넘으면 나머지를 한 줄로 접는다. 펼친 뒤의 모양은 확정 화면에 없어 아직 정하지 않음. 상품마다 버튼을 두지 않는다
- 공급처가 다섯 곳을 넘을 때의 접힌 줄은 확정 화면에 없어 모양은 아직 정하지 않음
- 휴대폰의 창을 닫으면 보던 자리로 돌아가고 방금 본 줄이 고른 모습으로 남는다(결정표 B)
- 연결 확인에서 ‘다른 상품에 연결하기’를 누르거나 연결 필요에서 상품 연결을 열면 [상품 연결과 변경 확인](product-mapping.md)의 정확한 판매처 상품·옵션 줄로 간다. 바꿀 수 있는 줄의 조건은 연결 계약을 따른다.
- `layout.stack-below` 아래에서 휴대폰 배치를 쓴다

## 접근성

- 휴대폰의 버튼, "닫기", 입력 칸, 접힌 줄의 높이는 `size.control.touch-min` 이상이다. 반품 사진은 글자가 작으므로 정보 줄 전체를 누르는 자리로 한다
- 까닭과 알림은 색만으로 알리지 않는다. 글이 늘 함께 있다. 입력 오류는 아이콘 없이 글로 알리므로 화면 읽기 도구가 칸과 그 글을 이어서 읽어야 한다
- 남은 초는 화면 읽기 도구가 매초 읽지 않게 한다
- 접힌 줄은 접혔는지 펼쳐졌는지를 화면 읽기 도구에 알린다
- 글자 대비는 `color.status.urgent-fg`, `color.status.caution-fg`, `color.text.tertiary`, `color.text.link`의 대비 검사로 잰다
- 휴대폰의 창을 열고 닫을 때의 키보드와 초점은 Radix Primitives의 동작을 쓴다(결정표 K). 처리한 결과로 창이 닫히면 아래 목록 초점 규칙을 따른다. 입력 오류가 난 뒤의 초점은 아직 정하지 않음

저장하는 동안과 처리한 뒤의 초점(R488, PC·휴대폰)

- 저장을 시작할 때는 누른 버튼의 초점을 유지한다. `aria-disabled`로 비활성 상태를 알리고 다시 실행되지 않게 막는다
- 저장 응답으로 화면을 갱신하기 직전의 초점을 기준으로 삼는다. 사용자가 같은 상세의 "문구 복사" 버튼이나 다른 줄처럼 다른 곳으로 초점을 옮겼고 갱신 뒤에도 그 대상에 초점을 둘 수 있으면, 성공과 실패 모두 사용자가 옮긴 초점을 유지한다

아래 규칙은 갱신 직전까지 저장 버튼에 초점이 있었을 때 적용한다. 갱신하면서 저장 버튼이 사라져도 이 규칙을 따른다.

- 저장되면 까닭 자리의 결과 글로 초점을 옮긴다. 누른 버튼이 사라지거나 다른 버튼으로 바뀌어도 같다. 기한이 지난 뒤 "전달함"을 누르면 공급처의 답을 표시하는 버튼이 생기므로, 결과 글에 초점을 두어 Enter를 다시 눌렀을 때 바로 답이 기록되는 일을 막는다
- 결과 글이 화면 밖에 있으면 보이는 곳까지 스크롤한다. 키보드로 눌렀을 때 초점 선을 보인다(`:focus-visible`). 화면 읽기 도구가 초점을 따라 결과 글을 한 번 읽는다
- 저장하지 못하면 누른 버튼에 초점을 두고 알리는 글만 읽어 준다
- 처리한 뒤 상세가 닫히면 목록에서 처리한 줄의 다음 줄로 초점을 옮긴다. 다음 줄이 없으면 앞 줄로, 목록이 비었으면 목록 제목으로 옮긴다

## 올바른 예

종류마다의 기본 화면은 위 "할 일 종류" 표에 있다.

- PC, 공급처 고르는 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50413
- PC, 아직 고르지 않음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50225
- PC, 고름과 품목명 칸 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50294
- PC, 기한을 넘기는 곳을 고름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50368
- PC, 고를 곳 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-50412
- PC, 송장 채운 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-51021
- PC, 송장 형식이 맞지 않음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-51075
- PC, 지난번 택배사 없음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-51093
- PC, 발주서 빈칸 채운 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1054-51182
- PC, 응답 없음 상품 일곱 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1055-50231
- PC, 수량 배수를 고친 뒤 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50316
- PC, 할 일 셋 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1055-50287
- PC, 긴 이름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1055-50335
- 휴대폰 390, 공급처 고르는 중 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50537
- 휴대폰 390, 공급처 고르는 중의 전체 내용 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50831
- 휴대폰 390, 송장 형식이 맞지 않음 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-52230
- 휴대폰 390, 할 일 셋 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-53228
- 휴대폰 390, 할 일 상세 새 묶음 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50251
- PC, 할 일 상세 새 묶음 전체 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50221
- 휴대폰 390, 긴 이름 — https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-53548

## 잘못된 예

- 아직 없음 — 쓰지 않는 때 절 참조

## 바뀐 기록

- 2026-12-28 오너가 고른 발송 확인 안 1의 값·기한 배치, 두 답과 판매처 확인, 재질문과 최신 홈 복귀를 적음(F-061). 홈 발송 확인의 실제 쇼핑몰 이름 표기와 긴 이름 표시 기준을 더함(F-062).
- 2026-12-26 저장 버튼을 누른 동안의 모양과 문구, 처리한 뒤와 저장하지 못했을 때의 초점을 적음(R488)
- 2026-12-26 접힌 급한 줄의 글자색과 값 일부를 읽지 못했을 때의 "다시 확인하기"를 적음(F-057). 앞 반품의 글, 앱으로 알릴 수 없는 발주의 글, 까닭이 두 줄일 때의 아이콘, 못 누르는 글자 버튼, 종류의 이름, 판매처 상품명이 빈 때, 휴대폰의 "나머지 상품" 줄 높이를 더함
- 2026-12-25 가리킴, 누름, 초점의 색을 확정으로 바꾸고 줄, 입력 칸, 글자 버튼의 색을 적음(F-051). 그림이 없는 종류에 발주 시각이 없어 기다리는 주문을 더함
- 2026-12-25 송장 확인의 겹친 주문에 안내 한 줄을 더함(F-050). 돌려보내기에서 받는 사람 정보가 가려진 뒤의 알리는 글을 적음. 휴대폰의 창 규칙은 발주 요약 한 곳에만 둠
- 2026-12-25 오너가 확정한 나머지 할 일을 더함. 전과 지금, 짧은 숫자 칸, 묻는 두 버튼의 규칙을 적고 휴대폰의 택배사와 송장번호를 나란히 놓음(F-047)
- 2026-12-25 첫 판. 오너가 확정한 할 일 상세에서 옮김(F-043)
