---
id: product-prep-list
name: 발주 준비 목록
kind: 블록
status: 실험
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=197-4173
tokens: [color.text.primary, color.bg.panel, space.row-gap, typography.body-strong]
states: [상품별, 공급처별]
code: 없음
owner: 웹디자이너
---

# 발주 준비 목록

## 목적

상품별 준비 상태를 확인하고 필요할 때 공급처 기준으로 묶는다.

## 쓰는 때

준비할 상품 목록과 공급처별 일괄 선택 범위를 볼 때 쓴다.

## 쓰지 않는 때

첫 설정의 판매처 인증 화면에는 설정 입력을 쓴다.

## 구성

보기 전환·열 제목·준비 행을 조립한다. 공급처 보기에서는 공급처 머리를 행 위에 둔다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 상품별 | 상품과 판매 옵션 순으로 배열 |
| 공급처별 | 미지정 포함 공급처 묶음 머리 표시 |

## 동작

보기 전환은 같은 화면 안에서 동작한다. 저장 전후 같은 상품의 편집 자리를 유지한다.

## 접근성

현재 보기와 전환할 보기의 이름을 구분한다.

## 올바른 예

공급처가 없는 감귤은 미지정 묶음에서 찾을 수 있다. [첫 설정 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=197-2372)

## 잘못된 예

공급처 미지정 상품을 숨기면 첫 발주 준비를 끝낼 수 없다.
