---
id: setup-footer
name: 하단 설정 실행 줄
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-3526
tokens: [color.action.primary-bg, typography.action, space.row-gap]
states: [기본]
code: 없음
owner: 웹디자이너
---

# 하단 설정 실행 줄

## 목적

변경 범위를 확인한 뒤 현재 편집을 마친다.

## 쓰는 때

연결 시험 후 수집, 공급처 추가, 선택한 상품 저장에 쓴다.

## 쓰지 않는 때

단순 조회 화면에서는 본문에 일정을 보여 준다.

## 구성

왼쪽 변경 범위, 오른쪽 주 행동과 보조 행동을 작업면 하단에 고정한다. 본문만 스크롤한다.

## 상태

기본 상태에서 범위와 두 행동을 함께 표시한다. 주 행동의 조작 상태는 설정 실행 부품에서 상속한다.

## 동작

공급처 저장은 편집 중인 상품으로, 취소는 변경 전 발주 준비로 돌아간다.

## 접근성

키보드로 주 행동과 취소에 순서대로 접근하고, 복귀하면 원래 상품 편집 위치에 초점을 둔다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-9109)

공급처를 입력하다 취소하면 발주 준비의 같은 상품으로 돌아간다. [흐름 01 r2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-2948)

## 잘못된 예

취소를 연결 메뉴로 보내면 편집 맥락을 잃는다.
