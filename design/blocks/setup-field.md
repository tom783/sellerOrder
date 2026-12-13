---
id: setup-field
name: 설정 입력
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=196-50
tokens: [color.line.control, color.text.primary, radius.surface, space.row-gap, typography.body]
states: [기본, 입력됨, 오류, 비활성, 초점, 가리킴, 누름]
code: 없음
owner: 웹디자이너
---

# 설정 입력

## 목적

필드 이름과 현재 값을 함께 읽고 바꾼다.

## 쓰는 때

판매처 인증·공급처 설정·상품 옵션 편집에 쓴다.

## 쓰지 않는 때

읽기 전용 판매 명세에는 판매 현황 행을 쓴다.

## 구성

라벨과 입력 영역을 세로로 묶는다. 오류 안내도 같은 블록 안에서 입력 바로 아래에 둔다.

## 상태

| 상태 | 표시 |
| --- | --- |
| 기본 | 입력 전 또는 실행 가능 |
| 입력됨 | 현재 값 표시 |
| 오류 | 입력 아래에 고칠 값 안내 |
| 비활성 | 변경할 수 없는 값이나 행동 |
| 초점 | 키보드 초점선 표시 |
| 가리킴 | 행동 면의 가리킴 표시 |
| 누름 | 누르는 동안 면 변경 |

## 동작

오류 뒤에도 입력값을 유지하고 포커스를 오류 항목으로 돌린다.

## 접근성

API 키는 마스킹하고 이름을 입력 컨트롤에 연결한다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-9109)

공급처 저장 뒤 선택한 공급처 이름이 같은 칸에 남는다. [첫 설정 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-2948)

## 잘못된 예

입력 예시를 유일한 항목 이름으로 사용하면 값 입력 뒤 항목을 식별하기 어렵다.
