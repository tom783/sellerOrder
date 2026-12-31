# sellerOrder 디자인 위키

화면을 만들거나 검수하거나 구현하기 전에 이 한 장을 먼저 읽는다. 지난 대화는 읽지 않는다. 120줄 안으로 둔다.

- 주인: 디자인 총괄 · 마지막 정리: 2026-12-31
- 현재 홈 기준은 판매자 홈 v2 확정판이다. Figma 페이지 끝의 `v1`과 `v2`는 12월 20일 재설계 전후의 이관 버전이다.

## 읽는 순서

1. 이 문서 → 2. [정책](../DESIGN.md)(결정표: 왜 이 디자인인가) → 3. 맡은 화면에 쓰이는 블록 문서 → 4. 값이 필요하면 [토큰](base.tokens.json)
- 오너가 싫다고 한 것과 좋다고 한 것은 [피드백](feedback.md)과 공용 `design-charter`의 오너 취향 원장에 있다.
- 시안과 검수 자료는 [20 디자인 · 방향 시안 · v2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1-9)와 [21 디자인 · 작업 · 과거 v1 포함 · v2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1-10)에서 찾는다. 개발 기준은 아래 22 확정판에서 찾는다.

## 지금 상태

- 결정표: 확정 13 · 미정 0 · [DESIGN.md](../DESIGN.md)
- 화면 개발을 시작한다. 결정표 열세 줄과 홈이 모두 확정되어 오너가 둔 조건(F-028)이 채워졌다(F-042). 자리를 비운 동안 카드(F-039)는 홈보다 나중에 붙어도 된다
- [22 디자인 · 확정 · 과거 v1 포함 · v2](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1-11)의 [개발 목차](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=351-10039)에서 시작한다. 판매자 홈 v2 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=652-1190) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=892-50048) 확정판(F-042, 오너 2026-12-24)과 [개발 메모](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1034-12434)도 같은 페이지에 있다. [구 홈 v1](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=581-11791)은 개발 금지다.
- 확정: 홈에서 할 일을 눌렀을 때의 상세 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1051-50156) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1057-50164)(오너 2026-12-25, F-043). 나머지 할 일의 상세 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1097-50221) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1098-50251)(오너 2026-12-25, F-047)
- 확정: 발주 시각과 쉬는 날 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1205-50324) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50282)(오너 2026-12-25, F-048·F-051·F-052). 누르는 것의 [상태 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1229-50384)
- [22 디자인 · 확정 · v2 (2)](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1580-13384)에는 상품의 발주 설정과 공급처 바꾸기 [PC](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1519-50353) · [휴대폰](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1520-50358) 확정판(오너 2026-12-26, F-053·F-054·F-055)과 아래 주문 상세·목록 확정판이 있다.
- 주문 상세의 배치 확정: [주문 상세](blocks/order-detail.md). 기본은 받는 사람과 송장 먼저(F-056)다. 이미 발주한 주문의 출고 중지를 직접 전하기 전에는 공급처 연락처와 전할 문구가 먼저다(F-058). [확정 섹션](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1630-2) · [Figma 개발 메모](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1632-13385)
- 이전 판, 쓰지 않음: 판매자 홈 v1 열두 장([네 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-110) · [여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=585-189)). 확정하지 않았던 할 일 0건·확인 중·확인 못 함 [여덟 장](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=613-11848)은 v2가 대신한다. 발주 시각과 쉬는 날의 [앞선 휴대폰 흐름](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=978-1032)과 [공휴일 비교 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1082-50157). PC에서 고치는 자리의 [고르기 판](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1174-50397)은 견준 그림이다(F-049). 견준 그림 셋도 쓰지 않는다: [발주 설정을 묶는 법](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1267-50346)(F-053), [공급처 바꾸기의 순서](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1267-50347)(F-054), [주문을 열었을 때의 순서](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1348-50348)(F-056)
- 주문 목록과 검색 결과의 줄 순서 확정(F-059). 일반 목록에서는 상태를 먼저 훑고, 홈과 목록의 검색 결과에서는 일치값과 주문을 구별할 정보를 먼저 본다. [주문 목록과 검색 결과](blocks/order-list.md) · [확정 섹션](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1689-2) · [Figma 개발 메모](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1702-2175)
- [22 디자인 · 확정 · v2 (3)](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1800-2)에서 기존 상품 연결의 새 상품·옵션·수량을 고르는 중 바뀔 주문을 먼저 보고, 저장 직전에 최신 연결과 주문을 다시 확인하는 흐름을 확정했다(오너 2026-12-27, F-060). [상품 연결과 변경 확인](blocks/product-mapping.md) · [확정 시안과 시작점](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1803-11433) · [Figma 개발 메모](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1803-11452)
- [22 디자인 · 확정 · v2 (4)](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1946-2)에서 홈 발송 확인의 판매처 상태·송장과 발송 기한을 나누고, 판매처 확인을 PC는 두 답 옆에, 휴대폰은 고정된 두 답 위에 두기로 확정했다(오너 2026-12-28, F-061). 발주 요약의 빠진 주문과 받은 파일, 주문 상세의 공급처 발송 정정도 확정판에서 이어 본다. [할 일 상세](blocks/task-detail.md#발송-확인) · [발주 요약](blocks/order-summary.md) · [주문 상세](blocks/order-detail.md#공급처-발송-정정) · [개발 인계](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1947-20)
- 2026-12-31 기준 `main`에서 확인한 분할판의 웹 구현 범위는 (2) 다음 발주 조회와 기본 주문 목록, (3) 홈에서 연결 필요 목록으로 이동해 조회, (4) 발주 요약의 빠진 주문·까닭 표시와 확인 가능한 할 일로 이동이다. 발주 설정 편집·주문 상세·주문 검색, 연결 변경의 미리보기·확인·저장, 발송 확인의 두 답과 공급처 발송 정정 화면은 각각 개발에 참고할 확정 시안이다.

## 과거 디자인 기록

- 파일 맨 아래 [구분선](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=2063-38)과 [과거 버전](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=2063-39) 아래에 [[과거] 20 디자인 · 방향 시안 · v1](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=2077-83925), [[과거] 21 디자인 · 작업 · v1](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=2077-83926), [[과거] 22 디자인 · 확정 · v1](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=2077-83927), [[과거] 23 새 기준 · v1](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=442-2)이 차례로 있다. 22 과거 페이지에서 흐름 01·02·04·05 기록과 구조 점검을 찾을 수 있다.
- 시작점·원본·링크가 있는 과거 작업 묶음은 21 본판에, 이전 흐름 01~06 화면과 구 홈은 22 본판에 남아 있다. [공통 참조](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=571-512)는 21·22의 (2)에서 사용한다.

## 아직 정하지 않은 것

아래 둘은 디자인 총괄이 정한 임시 기준이다. 그림이 없고 오너가 아직 보지 않았다. 그림으로 정하기 전까지 이대로 만든다.

- 왼쪽 메뉴의 하위 메뉴(주문·발주 화면을 그릴 때 그림으로 정함)
  - 고른 메뉴 바로 아래에 펼친다. 메뉴 창과 휴대폰 메뉴도 같다. 줄 높이는 PC `size.row.nav`, 메뉴 창 `size.row.menu-panel`이다
  - 아이콘 없이 글자의 왼쪽 끝을 위 메뉴의 글자와 맞춘다. 새 색과 크기를 만들지 않는다
  - `color.bg.nav-current` 면은 한 곳에만 둔다. 하위 메뉴를 보고 있으면 그 줄에 면과 `color.text.brand`를 두고, 위 메뉴는 면 없이 글자와 아이콘만 `color.text.brand`다
- `layout.stack-below` 아래의 상품 상세(상품 화면을 그릴 때 그림으로 정함)
  - 목록을 숨기고 상세만 보인다. 맨 위에 "‹ 상품" 돌아가기 줄을 둔다. 그 이상의 폭에는 두지 않는다
  - 누르면 늘 상품 목록으로 간다. 목록에서 들어왔으면 보던 자리로 돌아간다
  - 줄의 모양은 [발주 시각과 쉬는 날](https://www.figma.com/design/QOAkekHUgPFNWlHx5S6K8O?node-id=1143-50282) 휴대폰 화면의 맨 위 줄을 본보기로 한다

## 파일

| 파일 | 무엇 | 누가 고치나 |
| --- | --- | --- |
| [base.tokens.json](base.tokens.json) | 색·간격·모서리·글자·선·그림자·크기의 값과 쓰는 곳. **값은 여기에만** | 웹디자이너(디자인 총괄 사전 검토) |
| [blocks/](blocks/) | 부품·블록·패턴 문서(표준 양식) | 만든 봇 |
| [map.json](map.json) | 블록 ↔ Figma ↔ 코드 경로 | 디자인 쪽은 웹디자이너, 코드 쪽은 풀스택 개발자 |
| [feedback.md](feedback.md) | 오너 피드백 원문과 반영한 곳 | 디자인 총괄 |

- Figma의 변수와 글자 스타일 이름은 토큰 경로와 같다. 확정 묶음 여덟의 간격과 모서리도 쓰임에 맞는 이름으로 묶었다. 남은 것은 문서에 토큰이 없는 12px 자리 셋(메뉴 줄의 아이콘과 글 사이, 휴대폰 할 일 목록 카드의 위아래, 화면의 위아래 사이)과 그림자 스타일이다. 12px 자리는 메뉴와 화면 뼈대의 블록 문서를 만들 때 정한다.

## 블록 목록

| 이름 | 종류 | 상태 | 쓰는 때 한 줄 | 문서 |
| --- | --- | --- | --- | --- |
| 요약 띠 | 블록 | 후보 | 홈 맨 위에서 할 일과 보낼 발주의 수를 보고 목록을 거를 때 | [summary-band](blocks/summary-band.md) |
| 사업자 칸 | 블록 | 후보 | 왼쪽 메뉴 맨 위에 판매자의 사업자명을 보일 때 | [business-name](blocks/business-name.md) |
| 발주 요약 | 블록 | 후보 | 홈에서 보낼 발주를 확인하고 한 번에 보낼 때 | [order-summary](blocks/order-summary.md) |
| 할 일 상세 | 블록 | 후보 | 홈에서 할 일을 눌러 까닭을 보고 그 자리에서 처리할 때 | [task-detail](blocks/task-detail.md) |
| 상품 연결과 변경 확인 | 패턴 | 후보 | 판매처 상품·옵션 줄에서 연결을 확인하거나 바꾸고 주문에 미칠 영향을 볼 때 | [product-mapping](blocks/product-mapping.md) |
| 발주 시각과 쉬는 날 | 블록 | 후보 | 다음 발주를 확인하고 발주하는 시각과 쉬는 날을 정할 때 | [dispatch-schedule](blocks/dispatch-schedule.md) |
| 상품의 발주 설정과 공급처 바꾸기 | 블록 | 후보 | 상품을 어느 공급처가 언제 보내는지 보고 바꿀 때 | [product-dispatch](blocks/product-dispatch.md) |
| 주문 목록과 검색 결과 | 블록 | 후보 | 주문 상태를 훑거나 문의받은 주문을 찾을 때 | [order-list](blocks/order-list.md) |
| 잠깐 뜨는 알림 | 블록 | 후보 | 저장이 끝나 화면이 바뀐 뒤 결과를 알릴 때 | [toast](blocks/toast.md) |

## 점검

`python3 -I ~/.claude/skills/design-charter/scripts/ds_check.py design --root .` — 흐름을 검수에 올리기 전과 티켓을 닫을 때 저장소 맨 위 폴더에서 돌리고, 결과 한 줄을 메모 카드와 완료 기록에 적는다.
