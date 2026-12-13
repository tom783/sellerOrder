---
id: prep-table-row
name: 상품 발주 준비 표 행
kind: 블록
status: 후보
figma: https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-3528
tokens: [size.thumb-list, color.status.success, color.status.warning, color.bg.selected, typography.body]
states: [연결 필요, 준비됨, 선택 가능, 선택됨]
code: 없음
owner: 웹디자이너
---

# 상품 발주 준비 표 행

## 목적

상품의 발주 조건과 빠진 정보를 한 줄에서 비교한다.

## 쓰는 때

상품별 발주 조건을 확인하거나 여러 상품을 함께 지정할 때 쓴다.

## 쓰지 않는 때

상품을 전환하는 왼쪽 목록에는 상품 색인 행을 쓴다.

## 구성

고정 썸네일과 이름·옵션을 같은 줄에 놓고 SKU, 공급처, 시각, 상태를 열에 맞춘다.

## 상태

연결 필요는 빠진 공급처나 저장 대기 문구를 표시한다. 준비됨은 저장한 상태를 표시한다.
여러 상품을 고를 때는 행 앞에 체크 칸을 둔다. 선택 가능 상태는 빈 칸으로, 선택됨 상태는 체크와 노랑 50 배경으로 표시한다. 발주 준비 상태는 별도 열에 유지한다.

## 동작

상품별 보기에서 미완료 상품을 먼저 읽고 아래 편집 영역에서 내용을 바꾼다.

## 접근성

상태는 글자로 읽히며 판매처 이미지 유무와 관계없이 열 정렬을 유지한다.

## 올바른 예

[첫 발주 설정 확정 화면](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=212-8984)

감귤 사진과 햇당근 빈 사진 자리가 같은 열에 놓인다. [발주 준비 표](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=201-2885)

## 잘못된 예

표 셀에 색인 카드 배경을 넣거나 사진이 없을 때 이름을 앞으로 당기면 행 사이 비교가 어렵다.
