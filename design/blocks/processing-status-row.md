---
id: processing-status-row
name: 처리 상황 줄
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=355-13060
tokens: [space.row-gap, primitive.size.14, color.text.secondary, color.bg.panel]
states: [취소, 반품·교환, 처리 기록, 직접·SNS]
code: 없음
owner: 웹디자이너
---

# 처리 상황 줄

## 목적

판매자가 할 일 목록에서 관련 처리 현황과 기록을 확인한다.

## 쓰는 때

홈의 종류별 목록에서 칸 머리 바로 아래에 쓴다.

## 쓰지 않는 때

한 상품의 수동 처리 과업에는 종류별 할 일 줄을 쓴다.

## 구성

기존 홈의 상태 바탕과 텍스트 스타일로 집계 한 줄을 표시한다.

## 상태

취소, 반품·교환, 처리 기록, 직접·SNS의 실제 조회 결과를 표시한다.

## 동작

줄을 열면 해당 조건의 목록이나 처리 기록으로 이동한다.

## 접근성

처리 종류와 건수를 한 문장으로 읽을 수 있게 한다.

## 올바른 예

취소 요청 9건 · 처리 중 7 · 출고 중지 완료 2 [확정 홈](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=296-11719)

## 잘못된 예

집계의 대상 기간이나 종류를 숨긴 채 건수만 표시한다.
