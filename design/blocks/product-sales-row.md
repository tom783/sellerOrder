---
id: product-sales-row
name: 판매 현황 행
kind: 블록
status: 실험
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=190-84
tokens: [color.bg.canvas, color.bg.placeholder, color.line.subtle, color.text.primary, color.icon.placeholder, radius.surface, size.thumb-list, space.related, typography.body, typography.body-strong]
states: [판매 있음, 판매 없음]
code: 없음
owner: 웹디자이너
---

# 판매 현황 행

## 목적

판매자가 여러 상품의 판매 조건과 금액을 같은 열에서 비교한다. [승인된 홈 기준 이미지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=181-611)

## 쓰는 때

상품별 판매 현황에서 상위 상품과 판매 금액을 훑을 때.

## 쓰지 않는 때

상품 하나의 판매처별 수량을 펼칠 때는 옵션·판매처 명세를 사용한다.

## 구성

상품 선택, 판매 옵션, 판매처, 취소·반품, 판매 금액 순이다. 사진과 빈자리는 같은 너비를 쓴다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 판매 있음 | 해당 기간에 집계된 판매처와 실제 금액을 표시한다. |
| 판매 없음 | 확인된 건수와 금액을 0으로 표시한다. |

## 동작

상품명을 누르면 해당 상품을 연다. 금액은 오른쪽 정렬을 유지한다. 열 너비가 필요한 표는 좁은 화면에서 표 단위로 가로 이동한다.

## 접근성

표 머리와 각 값을 연결해 읽는다. 상품명 링크에는 상품 이름을 포함하고 사진은 중복으로 설명하지 않는다.

## 올바른 예

판매자가 여러 상품의 판매 조건과 금액을 같은 열에서 비교한다. [A 홈의 인스턴스](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=191-2277)

## 잘못된 예

미집계된 금액에 판매 없음 상태를 사용하지 않는다.
