---
id: setup-action
name: 설정 실행
kind: 부품
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=196-61
tokens: [color.action.primary-bg, color.action.primary-fg, radius.control, typography.action]
states: [기본, 가리킴, 초점, 누름, 비활성, 보조]
code: 없음
owner: 웹디자이너
---

# 설정 실행

## 목적

판매자가 방금 확인한 값으로 연결을 시험하거나 설정을 저장한다.

## 쓰는 때

폼 아래에서 현재 과업을 마칠 때 쓴다.

## 쓰지 않는 때

탐색이나 닫기는 보조 행동으로 제공한다.

## 구성

노랑 면과 진한 행동 이름, 8px 모서리로 구성한다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 보조 | 같은 과업의 보조 동작 |
| 기본 | 입력 전 또는 실행 가능 |
| 가리킴 | 행동 면의 가리킴 표시 |
| 초점 | 키보드 초점선 표시 |
| 누름 | 누르는 동안 면 변경 |
| 비활성 | 변경할 수 없는 값이나 행동 |

## 동작

저장 후 원래 편집하던 상품으로 복귀한다.

## 접근성

키보드 초점선을 표시하고 결과를 행동 이름으로 예측할 수 있게 한다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-8984)

공급처 저장을 누르면 감귤 3kg 설정으로 복귀한다. [첫 설정 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=197-2372)

## 잘못된 예

시험과 저장을 설명 없이 같은 이름으로 표시하면 결과를 예측하기 어렵다.
