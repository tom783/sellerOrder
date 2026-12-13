---
id: product-index-row
name: 상품 색인 행
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=185-86
tokens: [color.bg.panel, color.bg.placeholder, color.bg.selected, color.bg.hover, color.bg.pressed, color.text.primary, color.text.secondary, color.text.selected, color.text.disabled, opacity.disabledPhoto, color.icon.placeholder, color.line.subtle, color.focus.ring, size.thumb-list, size.index-row, space.related, space.row-gap, space.tight, typography.body-strong, typography.caption, typography.action]
states: [기본, 선택, 가리킴, 초점, 누름, 비활성]
code: 없음
owner: 웹디자이너
---

# 상품 색인 행

## 목적

상품명과 옵션 정보를 함께 읽고 작업할 상품을 고른다. 홈에서 상품으로 이동해도 색인의 위치와 순서를 유지한다. [승인된 A 기준 이미지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=181-611)

## 쓰는 때

판매자가 왼쪽 색인에서 상품 하나를 골라 오른쪽의 판매·주문 정보를 열 때 쓴다.

## 쓰지 않는 때

판매 금액·수량을 열 단위로 비교하는 본문에서는 판매 표의 행을 쓴다.

## 구성

상품 썸네일, 이름과 판매 정보, 이동 또는 선택 표시를 가로로 놓는다. 토스쇼핑 사진이 없으면 같은 크기의 브랜드 중립면에 상자 윤곽을 둔다. 이름과 판매 정보는 인스턴스에서 바꾼다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 기본 | 중립면과 이동 표시 |
| 선택 | 선택 면, 진한 상품명과 체크 |
| 가리킴 | 행 전체에 브랜드 색을 섞은 중립 면 표시. 노랑 50은 선택에만 사용 |
| 초점 | 행 둘레에 키보드 초점선 표시 |
| 누름 | 행 전체에 누름 면 표시 |
| 비활성 | 예를 들어 상품 목록을 갱신하며 해당 상세를 잠시 열 수 없을 때 쓴다. 이름과 판매 정보는 color.text.disabled, 사진과 빈자리 상자는 opacity.disabledPhoto를 쓴다. 이동 표시를 대시로 바꾸고 이유를 적는다. |

사진 있음과 사진 없음 모두 같은 여섯 상태를 지원한다.

## 동작

상품을 선택하면 오른쪽 작업면은 해당 상품의 개요로 바뀐다. 이름이 길면 텍스트 열만 줄바꿈하고 행은 내용만큼 늘어난다. 좁은 폭에서도 썸네일과 선택 표시 크기는 유지한다.

## 접근성

구현 시 행 전체를 하나의 키보드 조작 대상으로 삼고, 현재 상품에는 선택 상태를 전달한다. 읽기 순서는 상품명 다음 판매 정보다. 장식용 사진·상자·체크의 중복 낭독은 생략한다. 선택 면의 글자 대비는 color.text.selected에 기록했다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-8984)

선택한 긴 이름의 상품과 키보드 초점을 받은 좁은 행을 비교한다. [긴 이름과 좁은 폭](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=186-4)

## 잘못된 예

사진이 없는 상품에서 사진 칸을 접으면 이웃한 행과 이름의 시작선이 어긋난다.
