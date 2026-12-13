---
id: prep-table
name: 발주 준비 상품표
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-3565
tokens: [color.text.primary, color.bg.panel, space.row-gap, typography.body-strong]
states: [상품별, 공급처별]
code: 없음
owner: 웹디자이너
---

# 발주 준비 상품표

## 목적

전체 상품에서 준비가 덜 된 상품이나 공급처 묶음을 찾는다.

## 쓰는 때

공급처를 설정하기 전과 상품에 변경을 저장하기 직전에 쓴다.

## 쓰지 않는 때

왼쪽 상품 탐색에는 상품 색인을 쓴다.

## 구성

보기 전환과 열 머리를 유지하고 본문에 상품 발주 준비 표 행을 조립한다.

## 상태

상품별은 미완료 상품을 맨 위에 둔다. 공급처별은 미지정 또는 저장 대기 묶음을 먼저 표시한다.

## 동작

상품 30개를 스크롤하며 보고 같은 자리에서 공급처별 보기로 전환한다.
함께 지정할 때는 보기 전환 뒤에도 같은 상품의 체크를 유지한다. 공급처와 발주 스케줄은 선택한 상품에 함께 적용하고, SKU는 상품별 줄에서 편집한다.

## 접근성

묶음 이름, 개수와 선택 상태를 글자로 제공하고 보기 전환 이름으로 다음 보기를 안내한다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-9333)

공급처 미지정 두 상품을 같이 확인해 제주농원을 지정한다. [발주 준비 표](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-2885)

## 잘못된 예

미지정 묶음을 숨기면 첫 발주를 준비하기 어렵다.
