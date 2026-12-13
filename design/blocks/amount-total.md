---
id: amount-total
name: 금액 합계 행
kind: 블록
status: 실험
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=190-91
tokens: [color.bg.canvas, color.text.primary, color.text.secondary, color.line.subtle, typography.body-strong, typography.metric, typography.body]
states: [기본, 값 없음]
code: 없음
owner: 웹디자이너
---

# 금액 합계 행

## 목적

합계의 범위와 기간을 금액 바로 옆에서 확인한다. [승인된 홈 기준 이미지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=181-611)

## 쓰는 때

판매 목록이나 명세 아래에서 범위가 같은 항목의 합계를 읽을 때.

## 쓰지 않는 때

발주 수량의 실행 여부를 판단하는 곳에서는 발주 요약을 사용한다.

## 구성

왼쪽은 대상과 기간, 오른쪽은 합계다. 하단 구분선으로 다음 업무와 나눈다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 기본 | 확인된 합계를 통화 단위와 함께 표시한다. |
| 값 없음 | 수집되지 않은 합계를 정보 없음으로 표시한다. |

## 동작

읽기 전용이다. 긴 집계 범위는 왼쪽에서 줄바꿈하고 금액에는 원 단위를 보존한다.

## 접근성

집계 이름을 먼저, 값과 통화 단위를 이어 읽는다. 정보 없음과 실제 0원을 구분한다.

## 올바른 예

합계의 범위와 기간을 금액 바로 옆에서 확인한다. [A 홈의 인스턴스](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=191-2325)

## 잘못된 예

최근 30일 합계에 열린 발주 차수의 수량을 더하지 않는다.
