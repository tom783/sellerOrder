---
id: purchase-summary
name: 발주 요약
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=190-57
tokens: [color.bg.canvas, color.text.primary, color.text.secondary, color.action.primary-bg, color.action.primary-fg, color.line.control, color.line.subtle, space.card, space.cell, radius.surface, radius.control, typography.metric, typography.action]
states: [열린 차수, 준비 현황]
code: 없음
owner: 웹디자이너
---

# 발주 요약

## 목적

언제 무엇을 발주할지, 빠진 상품이 몇 개인지 확인한 뒤 해당 작업을 시작한다. [승인된 홈 기준 이미지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=181-611)

## 쓰는 때

열린 차수가 있거나 상품 연결 준비를 살필 때.

## 쓰지 않는 때

판매 금액과 판매처별 실적을 비교할 때는 판매 현황 행을 사용한다.

## 구성

제목과 기준, 시각·공급처 또는 준비 수, 포함·제외 조건, 행동 줄로 구성한다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 열린 차수 | 발주 시각과 공급처, 포함·제외 건수 및 보내기 행동을 표시한다. |
| 준비 현황 | 전체 대비 준비된 상품 수, 남은 조건과 처리 행동을 표시한다. |

## 동작

보내기·빼기·자세히는 해당 차수에, 처리는 연결이 필요한 상품에 적용한다. 좁은 작업면에서는 두 카드의 표시 순서를 유지해 세로 배치한다.

## 접근성

각 행동을 독립된 조작 대상으로 제공하고 수치에는 기준과 단위를 함께 읽는다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-9211)

언제 무엇을 발주할지, 빠진 상품이 몇 개인지 확인한 뒤 해당 작업을 시작한다. [A 홈의 인스턴스](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=191-2236)

## 잘못된 예

준비율 카드의 행동이 다른 차수의 발주를 보내도록 연결하지 않는다.
