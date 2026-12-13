---
id: work-notice
name: 업무 알림
kind: 블록
status: 실험
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=190-29
tokens: [color.status.urgent-bg, color.status.urgent, color.status.warning, color.text.primary, space.cell, space.row-gap, radius.surface, typography.body, typography.action, typography.caption]
states: [긴급, 주의]
code: 없음
owner: 웹디자이너
---

# 업무 알림

## 목적

취소 마감과 수집 장애를 발견하고 처리할 곳으로 이동한다. [승인된 홈 기준 이미지](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=181-611)

## 쓰는 때

판매처에서 취소 요청을 확인하거나 멈춘 수집 연결을 점검할 때.

## 쓰지 않는 때

평상시 판매 실적이나 준비율을 요약할 때는 발주 요약이나 판매 현황 행을 사용한다.

## 구성

상태 아이콘과 이름, 대상 상품 또는 연결, 처리 시각, 처리 경로 순이다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 긴급 | 긴급 면에 삼각형과 건수, 취소 마감 시각을 표시한다. |
| 주의 | 흰 바탕에서 마름모와 주의 문구, 마지막 확인 시각을 표시한다. |

## 동작

오른쪽 행동을 선택하면 해당 판매처나 연결 화면으로 이동한다. 좁은 폭에서는 대상과 시각을 먼저 줄바꿈한다.

## 접근성

상태 이름과 마감을 읽고 행동 링크에 초점을 옮긴다. 긴급·주의의 모양과 글자가 흑백에서도 구별된다.

## 올바른 예

취소 마감과 수집 장애를 발견하고 처리할 곳으로 이동한다. [A 홈의 인스턴스](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=191-2231)

## 잘못된 예

일반 업무 건수에 긴급 띠를 반복하지 않는다.

## 흐름 01 반영

긴급 원본의 ‘긴급 1건’ 라벨 칸을 70px에서 108px로 넓혔다. ‘감귤 3kg 취소 요청’의 시작선을 같은 크기의 A 홈 기준 이미지에 맞춘다. [최종 검수 카드](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=194-2372)
