---
id: order-detail-row
name: 발주 명세 행
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=214-6290
tokens: [color.line.subtle, color.text.primary, typography.body, typography.body-strong, space.cell, space.related]
states: [기본]
code: 없음
owner: 웹디자이너
---

# 발주 명세 행

## 목적

상품 주문과 공급처 묶음을 같은 열에서 비교한다.

## 쓰는 때

상품별 발주 내역, 공급처별 묶음, 양식 미리보기에 쓴다.

## 쓰지 않는 때

판매 옵션의 SKU를 수정할 때는 발주 준비 상품표를 쓴다.

## 구성

첫 열에 비교 기준을 두고 뒤에 수량과 전송 정보를 둔다. 열 너비는 표 머리와 맞추고 쓰지 않는 열은 숨긴다. 각 줄 아래에는 옅은 구분선 하나를 둔다. 상품 표는 40픽셀 사진 자리와 이름을 첫 칸에 놓는다. 토스쇼핑 사진이 없는 상품은 같은 크기의 빈 사진 자리를 쓴다.

## 상태

기본 상태는 투명한 면이다. 선택을 표시할 때는 줄 전체에 노랑 50과 체크 표시를 함께 쓴다.

## 동작

읽는 표에서는 값을 비교한다. 공급처 상세가 연결된 경우 공급처 줄에서 차수 내역을 연다.

## 접근성

수량에는 주문 건수와 포장 단위를 붙인다. 모바일에서 표가 좁아지면 수취인과 배송지를 다음 줄로 나눈다.

## 올바른 예

[정상 발주의 상품·옵션별 내역](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=228-6580) · [첫 발주 공급처별 묶음](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-9617)

## 잘못된 예

행마다 테두리 상자를 하나씩 넣거나 상태가 같은 모든 상품에 배지를 반복하면 수량 비교가 어렵다.
