---
id: product-prep-row
name: 상품 발주 준비 행
kind: 블록
status: 실험
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=196-134
tokens: [color.status.success, color.status.warning, color.text.primary, space.cell, typography.body]
states: [연결 필요, 준비됨]
code: 없음
owner: 웹디자이너
---

# 상품 발주 준비 행

## 목적

상품을 발주할 수 있는지 한 줄에서 판단한다.

## 쓰는 때

판매 옵션의 SKU·공급처·스케줄을 비교할 때 쓴다.

## 쓰지 않는 때

공급처 단위 전송 작업은 발주 요약에서 처리한다.

## 구성

상품 색인 행의 사진·옵션 정보에 SKU·공급처·시각·상태를 이어 붙인다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 연결 필요 | 빠진 조건 또는 저장 대기 표시 |
| 준비됨 | 세 조건을 저장한 상태 |

## 동작

빠진 공급처를 추가하고 같은 옵션에 지정한다. 세 값 저장 뒤 준비됨으로 센다.

## 접근성

빠진 항목과 완료 상태를 글자로 표시한다.

## 올바른 예

토스쇼핑 감귤에만 사진이 있고 직접 입력 단감은 상자 윤곽으로 표시한다. [첫 설정 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=197-2372)

## 잘못된 예

사진이 없다고 상품명을 왼쪽으로 당기면 옵션별 열 정렬이 어긋난다.
