# T277-178 공급처 발주 시각과 쉬는 날 — 설계 까닭, 계산 사례, 시험 기록

계약은 [DB.md §27](../contracts/DB.md)이다. 이 문서는 그 까닭과 시험이 옮겨 쓸 값이다. 둘이 다르면 DB.md를 따른다.

- 기준 main `2897f6e`(T277-159 포함). `packages/db`는 시험한 `3f56423`과 같다. 시험은 그 main의 migration을 올린 PostgreSQL 17.12에서 했다. 자료는 모두 합성이다.
- 기획 근거: BR-025, DEC-049, SCN-EXC-09, R282, R286, R298, R314. 개발 결정: R285, R287, R296.
- "SQL 초안에서 통과한 값"은 맨 아래 초안을 격리 DB에서 돌린 결과다. migration이 아니며, 서버 코드로 확인한 값도 아니다.

## 1. 다음 발주 시각 계산 사례

T277-183의 서버 함수가 같은 값으로 옮긴다. **44건 모두 SQL 초안에서 통과한 값이다.** 1~30은 주문이 온 때와 지금이 같고, 표의 "기준 시각"이 그것이다. 요일은 발주 시각이 켜진 요일이다. 시각은 모두 KST다. 2026-12-24는 목요일이다.

| # | 공급처 | 상품 | 쉬는 날 | 기준 시각 | 다음 발주 |
| --- | --- | --- | --- | --- | --- |
| 1 | 월~금 16:00 | 같게 | 12-25 | 12-24 17:00 | 12-28 16:00 |
| 2 | 월~금 16:00 | 같게 | 12-25 | 12-26 10:00 | 12-28 16:00 |
| 3 | 월~금 16:00 | 같게 | 12-25~28 | 12-24 17:00 | 12-29 16:00 |
| 4 | 월~금 16:00 | 월~금 17:00 | 없음 | 12-28 09:00 | 12-28 16:00(당김) |
| 5 | 월~금 16:00 | 월~금 14:00 | 없음 | 12-28 09:00 | 12-28 14:00 |
| 6 | 월~금 10:00·16:00 | 토 12:00 | 없음 | 12-24 09:00 | 12-28 10:00 |
| 7 | 월~금 10:00·16:00 | 토 12:00 | 없음 | 12-28 11:00 | 12-28 16:00 |
| 8 | 월~금 16:00 | 금 12:00 | 12-25 | 12-24 17:00 | 12-28 16:00 |
| 9 | 정한 적 없음 | 매일 12:00 | 12-25 | 12-24 13:00 | 12-26 12:00 |
| 10 | 정한 적 없음 | 같게 | 없음 | 12-24 13:00 | 없음(켜진 시각 없음) |
| 11 | 모두 끔 | 매일 12:00 | 없음 | 12-24 13:00 | 없음(켜진 시각 없음) |
| 12 | 월~금 16:00 | 모두 끔 | 없음 | 12-24 13:00 | 없음(켜진 시각 없음) |
| 13 | 월~금 10:00·16:00 | 같게 | 없음 | 12-24 10:00 | 12-24 16:00(기준 시각과 같은 시각은 뺌) |
| 14 | 매일 16:00 | 같게 | 매월 31일 | 2027-04-29 17:00 | 2027-04-30 16:00(없는 날짜는 안 쉼) |
| 15 | 매일 16:00 | 같게 | 매월 31일 | 2027-03-30 17:00 | 2027-04-01 16:00 |
| 16 | 매일 16:00 | 같게 | 매월 마지막 날 | 2027-02-27 17:00 | 2027-03-01 16:00 |
| 17 | 매일 16:00 | 같게 | 매월 마지막 날 | 2028-02-28 17:00 | 2028-03-01 16:00(윤년) |
| 18 | 매일 16:00 | 같게 | 매월 둘째 월요일 | 2027-01-10 17:00 | 2027-01-12 16:00 |
| 19 | 매일 16:00 | 같게 | 매월 마지막 금요일 | 2027-01-28 17:00 | 2027-01-30 16:00(다섯째가 마지막) |
| 20 | 매일 16:00 | 같게 | 매월 넷째 금요일 | 2027-01-21 17:00 | 2027-01-23 16:00 |
| 21 | 매일 16:00 | 같게 | 2026-12-24~2028-01-01 | 12-24 13:00 | 없음(1년 안에 없음) |
| 22 | 매일 16:00 | 같게 | 12-24~31 | 12-24 13:00 | 2027-01-01 16:00 |
| 23 | 월~금 10:00·16:00 | 월~금 14:00 | 12-25 | 12-25 09:00 | 12-28 14:00(R286 ①) |
| 24 | 월~금 10:00·16:00 | 월~금 11:00·14:00 | 12-25 | 12-25 09:00 | 12-28 11:00(그 상품의 첫 시각) |
| 25 | 월~금 10:00·16:00 | 월~금 17:00·18:00 | 12-25 | 12-25 09:00 | 12-28 16:00(공급처의 마지막) |
| 26 | 매일 00:10 | 같게 | 없음 | 12-25 00:05 | 12-25 00:10(UTC로는 전날) |

1~22와 26은 처음 만든 23건이고, 23~25는 R286 뒤에 더했다. 1~26은 쓸 수 없는 시각의 목록이 비어 있다.

**쓸 수 없는 시각을 받을 때**(DB.md §27.5). 쉬는 날은 없다.

| # | 공급처 | 상품 | 쓸 수 없는 시각 | 기준 시각 | 다음 발주 |
| --- | --- | --- | --- | --- | --- |
| 27 | 월~금 16:00 | 같게 | 12-24 16:00 | 12-24 15:00 | 12-25 16:00 |
| 28 | 월~금 10:00·16:00 | 같게 | 12-24 16:00 | 12-24 15:00 | 12-25 10:00 |
| 29 | 월~금 16:00 | 같게 | 12-24 16:00, 12-25 16:00 | 12-24 15:00 | 12-28 16:00 |
| 30 | 월~금 10:00·16:00 | 토 12:00 | 12-28 10:00 | 12-26 13:00 | 12-28 16:00 |

7과 30은 R298로 값이 바뀌었다. 전에는 대신하는 날의 첫 시각만 썼다.

**주문이 온 때와 지금을 따로 받을 때.** 공급처는 38과 42를 빼고 월~금 10:00·16:00이다.

| # | 상품 | 쉬는 날 | 쓸 수 없는 시각 | 주문이 온 때 | 지금 | 다음 발주 |
| --- | --- | --- | --- | --- | --- | --- |
| 31 | 토 12:00 | 없음 | 없음 | 12-26 13:00 | 같음 | 12-28 10:00 |
| 32 | 토 12:00 | 없음 | 12-28 10:00·16:00 | 12-26 13:00 | 같음 | 12-29 10:00 |
| 33 | 토 12:00 | 없음 | 없음 | 12-28 10:30 | 같음 | 12-28 16:00 |
| 34 | 토 12:00 | 없음 | 없음 | 12-28 16:01 | 같음 | 2027-01-04 10:00 |
| 35 | 토 12:00 | 없음 | 12-28 10:00·16:00 | 12-26 13:00 | 12-28 17:00 | 12-29 10:00(들어 있던 그대로) |
| 36 | 토 12:00 | 없음 | 없음 | 12-26 13:00 | 12-28 17:00 | 12-29 10:00(지난 시각은 쓴 시각과 같음) |
| 37 | 금 12:00 | 12-25(나중에 넣음) | 없음 | 12-24 17:00 | 12-28 09:00 | 12-28 10:00 |
| 38 | 공급처 매일 16:00, 같게 | 2026-12-01~2027-12-19 | 없음 | 12-02 09:00 | 12-24 10:00 | 2027-12-20 16:00(1년의 끝은 지금에서 셈) |
| 39 | 금 12:00 | 12-25(나중에 넣음) | 없음 | 12-24 17:00 | 12-28 17:00 | 12-29 10:00(지난 월 10:00이 나오지 않음) |
| 40 | 토 12:00, 월 11:00·14:00 | 없음 | 12-28 11:00·14:00 | 12-26 13:00 | 같음 | 2027-01-04 11:00(그 상품의 다음 시각) |
| 41 | 토 12:00, 월 11:00·14:00 | 없음 | 12-28 11:00 | 12-26 13:00 | 같음 | 12-28 14:00 |
| 42 | 공급처 월~금 16:00, 같게 | 없음 | 없음 | 10-20 09:00 | 12-26 10:00 | 12-28 16:00 |
| 43 | 수 14:00 | 12-25 | 없음 | 12-25 09:00 | 같음 | 12-30 14:00(금요일은 그 상품의 날이 아니라 대신하는 날이 없음) |
| 44 | 토 12:00 | 없음 | 없음 | 12-02 09:00 | 12-26 10:00 | 12-28 10:00(오래 보류한 주문) |

31~35가 R298 표의 다섯 줄과 그 설정 저장이다. 둘째 줄(월 10:00을 이미 씀)은 30이다.

**목록을 만드는 쪽의 사례.** 공급처는 매일 한 번 발주한다. 서버가 옮긴다. 모두 SQL 초안에서 통과했다.

| 오늘 시각의 발주서 | 목록 | 주문이 들 시각 | 화면의 "다음 발주" |
| --- | --- | --- | --- |
| 먼저 보냄 | 오늘 | 내일 | 오늘 |
| "빼기"로 뺌 | 오늘 | 내일 | 오늘 |
| TRN-PO-41로 비움 | 없음 | 오늘, 새 발주서 | 오늘 |
| 열려 있음 | 없음 | 오늘, 그 발주서 | 오늘 |

41로 비운 경우의 시험은 내일 시각으로 했다. 규칙은 같다.

## 2. 준비 상태 진리표

쉬는 날을 30일 넣어도 값이 같다. 외부 발주 켜짐은 사업자명을 묻는 판정(§20.5)이고, 자체 출고는 언제나 거짓이다.

| 공급처 | 상품·옵션 | 준비됨 | 외부 발주 켜짐 |
| --- | --- | --- | --- |
| 정한 적 없음 | 같게 | 아니오 | 아니오 |
| 정한 적 없음 | 따로, 켬 | 예 | 예 |
| 정한 적 없음 | 따로, 끔 | 아니오 | 아니오 |
| 모두 끔(마지막 줄을 지운 것도 같음) | 같게 | 아니오 | 아니오 |
| 모두 끔 | 따로, 켬 | 아니오 | 예 |
| 모두 끔 | 따로, 끔 | 아니오 | 아니오 |
| 켬 | 같게 | 예 | 예 |
| 켬 | 따로, 켬 | 예 | 예 |
| 켬 | 따로, 끔 | 아니오 | 예 |

"공급처" 칸은 그 공급처가 쓰는 일정이다. DB.md §27.3의 SQL 둘을 문서에서 그대로 읽어 주인 셋에서 돌렸다: 판매자가 정하는 공급처(supplier·3pl), 자체 출고, 공급처가 등록한 곳. 자체 출고와 등록한 곳은 켜진 줄이 언제나 하나는 있으므로 "모두 끔"이 없다.

**주인과 정한 사람의 시험**

| 하는 일 | 결과 |
| --- | --- |
| 주인 없음, 주인 둘 / 내 사업장 둘 | 23514 / 23505 |
| 내 발주 시각을 켜진 줄 없이 저장, 마지막 켜진 줄을 끄거나 지움, 쉬는 날만 저장 | commit 때 23514 |
| 두 세션이 서로 다른 마지막 두 줄을 하나씩 끔 | 뒤 세션이 23514 |
| 자체 출고 공급처에 새 일정, 자체 출고를 고른 공급처로 | 23514 |
| 앱 역할이 사본을 만듦, `set_by`를 바꿈, 사본의 줄·쉬는 날·대상을 고침 | 42501 |
| 등록한 공급처를 판매자의 고른 공급처로, 사본의 쉬는 날에 이름 | 23514 |
| 판매자의 옛 쉬는 날을 끝내지 않고 등록을 받음, 일정만 판매자 것으로 돌림 | commit 때 23514 |
| 등록 → 끊음 | 발주 발생이 가리키는 옛 줄이 남음. 옛 시각과 고른 쉬는 날은 되살아나지 않음. "직접 정하는 모든 공급처"의 쉬는 날이 다시 걸림 |
| 다른 판매자의 내 사업장 | 표와 view에서 0행, 그 이름으로 넣으면 42501 |

## 3. 확인 기한 사례

T277-157이 옮긴다. "저장값"은 서버가 넣는 `confirmation_wait_until`이고 "기한"은 `greatest(저장값, 시작 + 지금의 분)`이다.

**넣는 값**(T277-183의 함수). 공급처는 월~금 16:00이고 12-25가 쉬는 날이다.

| 기다리기 시작한 때 | 저장값 |
| --- | --- |
| 12-24(목) 17:00, 발주하는 날 | NULL |
| 12-25(금) 10:00, 쉬는 날 | 12-28 16:00 |
| 12-26(토) 10:00, 발주 시각이 없는 요일 | 12-28 16:00 |
| 12-25 00:30(UTC로는 목요일) | 12-28 16:00 |
| 12-25 10:00, 1년 안에 다음 발주 없음 | NULL |
| 공급처 모두 끔, 토요일 | NULL |
| 정한 적 없음, 토요일 | NULL |
| 정한 적 없음, 쉬는 날, 따로 정한 상품 없음 | NULL |
| 정한 적 없음, 쉬는 날(12-25), 상품이 토 12:00 | 12-26 12:00 |
| 정한 적 없음, 일요일, 상품이 토 12:00 | NULL |

**판정.** 일요일은 쉬는 날이고 월요일 첫 발주가 00:30이다. 시험은 실행한 날의 전날과 그날을 일요일과 월요일 자리에 놓고 돌렸다.

| 보낸 때 | 분 | 저장값 | 기한 |
| --- | --- | --- | --- |
| 일 23:30 | 120 | 월 00:30 | 월 01:30 |
| 일 23:30 | 30 | 월 00:30 | 월 00:30 |
| 일 23:30 | 1440(24시간) | 월 00:30 | 월 23:30 |
| 일 23:30 | NULL(기본 120) | 월 00:30 | 월 01:30 |
| 일 23:30, 기다리는 중 120 → 30 | 30 | 월 00:30 그대로 | 월 00:30 |
| 이어서 30 → 1440 | 1440 | 월 00:30 그대로 | 월 23:30 |
| 이어서 1440 → 120 | 120 | 월 00:30 그대로 | 월 01:30 |
| 발주하는 날 00:00 | 120 / 30 / 1440 | NULL | 02:00 / 00:30 / 이튿날 00:00 |
| 쉬는 날 00:00, 다음 발주가 이튿날 16:00 | 120 | 이튿날 16:00 | 이튿날 16:00 |
| 쉬는 날에 보내고 발주하는 날 00:10에 다시 기다림 | 120 | NULL | 02:10 |
| 서버가 값을 빠뜨림(쉬는 날 00:00) | 120 | NULL | 02:00. DB는 모른다 |

**guard**

| 하는 일 | 결과 |
| --- | --- |
| TRN-ORD-08·29·30과 같은 UPDATE, 사건 순서는 차수 먼저와 이행 먼저 모두 | 저장 |
| 다시 보내 전달됨이 될 때 기다리는 줄을 NULL로 | 저장 |
| 기다림이 끝남(TRN-ORD-12) | DB가 NULL로 비움 |
| 전이 없이 다른 값·NULL·1초 뒤로 바꿈 | 23514 |
| 무응답(TRN-PO-12)이나 되돌아온 전달됨(TRN-PO-37)과 함께 바꿈 | 23514 |
| 기다리지 않는 줄에 값, 새 이행에 값, 무한대 | 23514 |
| 시작보다 앞, 시작과 같음 / 1초 뒤 | 23514 / 저장 |
| KST로 1년 되는 날 23:59 / 그 이튿날 00:00 | 저장 / 23514 |

## 4. 같은 공급처·같은 시각

| 순서 | 결과 |
| --- | --- |
| 일정 변경으로 취소 → 설정을 되돌림 → 같은 시각에 새 차수 | 저장 |
| 그 시각에 또 하나 | 23505 |
| "빼기"로 취소 → 같은 시각에 새 차수 | 23505, 새 주문은 다음 시각 |
| 뒤 날짜를 미리 보냄 → 새 주문 없음 | 원래 시각의 차수 0장 |
| 뒤 날짜를 미리 보냄 → 확인 못 한 주문과 새 주문 | 원래 시각의 한 장에 모임 |
| 오늘 차수를 먼저 보냄 → 그 뒤 주문 | 다음 발주로 감 |
| 오늘 것을 먼저 보내거나 뺌 → 내일 발주서에 주문이 있음 → 닷새 뒤를 쉬는 날로 저장 | 저장 성공. 내일 주문은 내일 그대로 |
| 이어서 내일을 쉬는 날로 저장 | 내일 주문은 오늘이 아니라 모레로 감 |
| 같은 저장을 이미 쓴 시각을 건너뛰지 않고 돌림 | 23505. 저장이 실패한다 |
| 두 세션이 함께 만듦 | 하나만 남음 |

**배정 없는 주문 싣기**(DB.md §27.6). 검수자가 찾은 주문 3건을 앞 초안에서 먼저 실패로 재현했다(모두 끔 → 다시 켬 뒤 셋 다 배정 없음). 고친 뒤의 값이다.

| 순서 | 결과 |
| --- | --- |
| 주문 3건 → 모두 끔 → 다시 켬 | 3건 모두 같은 시각의 새 차수에 실림 |
| 첫 시각을 켬. 쌓인 주문, 보류, 취소 확인 중, 양식 필수 칸이 빈 주문 | 쌓인 주문만 실림. 그 차수가 발송 기한을 넘기는 발주로 세어짐 |
| 이어서 바꾼 것 없이 다시 저장 | 옮긴 주문 0, 살아 있는 줄 하나 |
| 1년 안에 없음 → 그 쉬는 날을 지움 | 실림 |
| 종류 변경, 공급처의 첫 등록(소유자 역할) | 새로 쓰는 값의 시각에 실림 |
| 상품 하나만 모두 끔 → 다시 켬 | 남아 있던 같은 차수로 돌아옴 |
| 설정 저장과 보류 해제를 두 세션에서, 앞뒤를 바꿔 | 한 번만 실림 |

**그 밖에 확인한 것**

| 순서 | 결과 |
| --- | --- |
| 자체 출고 둘에 주문이 있고 내 쉬는 날을 저장 | 두 차수를 함께 옮김. 발주 발생은 한 행, 발주서는 둘 |
| 외부 발주서가 열린 채 자체 출고로 바꿈 | 그 발주서와 그 뒤 온 주문은 전 방식 그대로. 발주서가 나간 뒤 온 주문은 내 발주 시각으로 |
| 상품의 공급처를 바꾼 뒤 그 상품의 일정을 바꿈 | 주문이 든 옛 공급처의 시각으로 옮김 |
| 미리 보낸 발주서에서 빠진 주문. 원래 날이 쉬는 날이 됨 / 원래 시각을 이미 씀 | 다음 시각 |
| `send_idempotency_key`를 예정 시각에서 만듦 → 41 → 다시 만듦 | 23505 |
| 저장 도중 발주 시각이 지남 | 41이 23514. 처음부터 다시 하면 저장되고 그 차수는 그대로 |
| 열 둘을 더하고 `so_dispatch_slot_guard`만 바꿈(T277-195 대역) | 바꾼 때가 발주 시각보다 앞이면 지난 차수의 41도 저장, 뒤면 23514 |

**거래처 상품으로 멈춘 주문**(DB.md §27.6의 조건 4번). 조건을 넣기 전에는 셋 다 다시 실렸다(10건 실패). 원인 도메인 `sale_option`은 T277-126이 만들므로 guard 한 줄을 대역으로 더하고 예외를 직접 열었다.

| 순서 | 결과 |
| --- | --- |
| 품절, 재확인 필요, 연결 끊김인 채로 쉬는 날을 저장 | 그 주문만 실리지 않음. 담당중이어도 같음 |
| 까닭이 풀림. 시각이 없음 / 시각을 켬 | 발주 시각 없는 할 일에 셈 / 한 번만 실림 |
| 거래 연결이 끊겨 끝난 상품(열린 예외 없음) | 실림 |
| 열린 차수에 든 채 품절이 됐고 그 차수를 옮김 | 새 차수에 넣지 않고 배정을 풂 |

**합친 main의 새 거부**(T277-159, DB.md §24.4)

| 순서 | 결과 |
| --- | --- |
| 자체 출고. 배정 없는 주문 가운데 둘이 `출고확인중`, `판매자전달대기`. 내 쉬는 날을 저장 | 나머지만 실리고 저장은 성공 |
| 그 둘을 조건 없이 실음 | 23514. 조건이 없으면 저장이 통째로 거부된다 |
| 자체 출고 차수에 든 주문의 취소가 `감지됨`. `출고확인중`으로 보냄 / 41로 옮김 | 23514 / 옮겨짐 |

**발주 시각이 없어 기다리는 주문**(DB.md §27.14)

| 순서 | 결과 |
| --- | --- |
| 초안 전 DB에 원인이 공급처인 예외 / 공급처가 대상인 홈 줄 | 23514 / 23503 |
| 하나 남은 시각을 끔, 주문 2건 | 할 일 1건, 가장 이른 기한과 그날 15:00 |
| 새 주문이 옴 / 기한만 바뀜 | 1건 그대로, 두 값만 다시 씀 |
| 공급처는 켜져 있고 상품 하나만 모두 끔 | 그 상품의 주문만 셈 |
| 만들 때 15:00이 지남 | 바로 긴급, 알림 1번 |
| 켰다가 다시 끔 | 새 예외. 이미 알린 주문이면 알림 없음, 새 주문이 섞이면 1번 더 |
| 긴급이 되기 전에 닫혔다가 다시 생기고 긴급이 됨 | 알림 1번 |
| 미룬 사이 기한이 당겨짐 | `urgent_at`만 고치면 23514. `snoozed_until`도 함께 당김 |
| 보류 → 풀림 → 매칭 해제 → 다시 연결 | 닫힘 → 열림 → 닫힘 → 열림. 매칭 해제의 전이는 아직 없어 상태를 직접 바꿈 |
| 공급처가 등록함 / 자체 출고로 바꿈 | 닫히고 실림 |
| 기한을 넘기는 발주 → 모두 끔 → 다시 켬 | 두 할 일이 서로 닫히고 열림. 함께 열리지 않음 |
| 두 수집이 함께 새 주문을 넣음 | 뒤가 기다리고 1건. 공급처를 잠그지 않으면 23505 |

**여러 공급처에 걸린 쉬는 날**

| 순서 | 결과 |
| --- | --- |
| S1·S2에 걸린 쉬는 날을 S1 화면에서 지움. S1만 봄 / 걸린 곳을 모두 봄 | S2의 주문이 옛 날짜에 남음 / 둘 다 옮겨짐 |
| 적용할 공급처를 S1·S2에서 S2·S3으로 바꿈 | 셋을 모두 봄 |
| 두 화면에서 같은 쉬는 날을 고침 | 뒤가 거부되고 새 행은 하나 |
| 공급처를 뺐다가 다시 넣음(두 번) | 저장. 고치기 전 초안은 23505 |
| 끝난 쉬는 날에 공급처를 더함 | 23514. 고치기 전 초안은 저장됐다 |
| 끝내기와 더하기를 두 세션에서, 앞뒤를 바꿔 | 끝내기가 먼저면 더하기가 거부됨. 더하기가 먼저면 끝내는 쪽이 새 대상까지 봄 |

**연결된 공급처의 값을 받을 때**(DB.md §27.13). 실제 연결 표가 없어 대역으로 봤다.

| 순서 | 결과 |
| --- | --- |
| 내 사업장의 시각이나 쉬는 날을 더함, 끔, 끝냄 | 변경 번호가 오름. 고치기 전 초안은 오르지 않았다. 이름만 고치면 그대로 |
| 내 쉬는 날과 내 발주 시각을 두 세션이 함께 저장 | 뒤가 기다림. trigger가 일정 행을 달력보다 먼저 잠그면 40P01이라 순서를 바꿨다 |
| 등록하지 않은 공급처 | 번호가 같다고 봄. 전 규칙(`set_by`를 보지 않음)은 늘 다르다고 봤다 |
| 첫 등록을 받지 않았고 두 번호가 0과 0 | 다르다고 봄. 전 규칙은 같다고 봤다 |
| 매일 16:00. 15:58에 12-31만 쉬는 날로 더하고 16:00:05에 맞춤 | 오늘 16:00 그대로. 전 규칙은 내일 16:00이었다 |
| 같은 때 오늘이 쉬는 날이 됨 / 16:00 대신 18:00 / 모두 끔 | 내일 16:00 / 오늘 18:00 / 배정을 풂 |
| 공급처 문맥에서 `so_lock_dispatch_calendar` / 연결 ID를 받는 함수 | 판매자의 저장과 부딪치지 않음 / 판매자의 저장을 기다림. 끝난 연결과 남의 연결은 23514 |

## 5. 할 일을 남기는 곳의 비교

| | 가. 발주서마다 예외 한 행(고름) | 나. 발주서에 안 때·알린 때 |
| --- | --- | --- |
| 긴급으로 올린 때 | TRN-EXC-05의 시각 | 새 열 |
| 알림 한 번 | 그 사건의 `notifications` | 가리킬 사건이 없다. 새 전이가 필요하다 |
| 예정일이 내일 이후 | 같은 예외 | 예외도 있어야 하므로 두 곳에 남음 |
| 홈 snapshot | 보낼 발주 줄에 긴급과 기한만 옮김. 새 열 없음 | 같음 |
| 약점 | `exceptions`를 바로 읽는 곳이 합치기를 지켜야 함 | 두 사실이 어긋날 수 있음 |

홈 snapshot에서 확인한 것: 오늘 검토 발주와 어제 파일 발주는 한 줄로 합쳐지고, 뒤 날짜와 자체 출고는 예외가 근거인 한 줄로 담긴다. 다섯 발주서를 담으면 발주 2, 상품 3으로 세어진다. 같은 발주서를 두 모양으로 담으면 23505다.

자체 출고의 예외 줄은 T277-159 전의 DB가 거부한다. 그래서 T277-184는 T277-159 뒤에 나간다.

## 6. "n일 지남"은 누른 날부터 센다

R298 1번으로 정했다. DB.md는 언제나 `scheduled_at`의 날짜부터 센다. 미리 보낸 발주서는 누른 날이 `scheduled_at`이다. 파일을 처음 받은 날로 세면 아래처럼 고객이 기다린 날보다 짧게 보이고, 파일을 다시 만들 때 숫자가 줄어든다. 발주를 확정한 뒤에 파일을 만들기 때문이다(§23.4).

| 경우 | 24일에 누르고 26일에 처음 받음 |
| --- | --- |
| 파일 만들기가 실패하고 나중에 다시 받음 | `scheduled_at`은 24일. 27일에 "3일 지남", 받은 날부터면 "1일 지남" |
| 확정은 됐는데 내려받기가 끝나지 않음 | 위와 같음 |
| 연결된 공급처에 보내다 실패하고, 연결이 끊긴 뒤 파일로 받음 | 위와 같음 |
| "아직 안 전했어요" 뒤 새 판을 받음 | 첫 판을 받은 날은 24일이다. 새 판을 받은 날로 세면 다르다 |

예정 날짜가 오늘이던 발주서는 예정 날짜부터 센다.

## 7. 시험 결과

| 묶음 | 통과 | 실패 | 무엇 |
| --- | --- | --- | --- |
| 저장·전이·경합·할 일·snapshot | 425 | 0 | 표의 제약, 이관, 판매자 경계, 주인 셋과 정한 사람, 예정 시각, TRN-PO-41, 배정 없는 주문 싣기, 두 세션 경합, 확인 기한, 할 일 둘, 홈 snapshot, 변경 번호 |
| 계산 사례 | 44 | 0 | 1절의 1~44 |
| DB.md §27.3의 SQL | 103 | 0 | 2절. 문서에서 읽어 실행 |
| 되돌리기 | 20 | 0 | T277-184의 거부 13건(조건 12가지), T277-157의 거부 1건, 정상 되돌리기 뒤 구조가 전과 같음, 다시 올리기 |
| 옮기기 전 점검 | 3 | 0 | 모르는 `day_rule`에서 멈춤, 멈춘 뒤 구조가 그대로임, 고친 뒤 적용 |

- 지금 있는 `db:verify` 34개(T277-159의 새 시험 포함)를 이 초안을 올린 DB에서 돌렸다. 28개는 그대로 통과했다. 나머지 6개는 T277-184가 고칠 것이다. 넷은 고정값이다(migration checksum, 표와 권한 목록, 바뀐 함수의 허용 목록 둘에 `so_mutation_targets`와 `so_relational_guard`가 없음). 허용 목록 둘은 사본에 두 이름을 더해 통과를 확인했다. 둘은 예정 시각을 바로 바꾸는 줄이 있는 공급처 양식 시험이고, 사본에서 그 줄만 바꾸면 52건과 14건이 통과한다.
- **서버로 옮긴 시험:** 다음 발주 계산, 그날 발주가 있는지, 발주 발생의 줄, 확인 기한에 넣는 값, 기한을 넘기는 주문, 배정 없는 주문과 영향받는 공급처를 찾는 질의는 DB 함수로 두지 않는다. 위 시험에서는 SQL로 쓴 대역이 서버 노릇을 했다. T277-183과 서버 작업이 1~4절과 DB.md §27.4·27.6·27.8의 값으로 다시 시험해야 한다. 통과한 수를 서버가 통과한 것으로 읽지 않는다.

**하지 않은 것**

- 실제 서버 코드의 경합과 저장. 코드가 없다. 본보기 SQL로만 돌렸다.
- 보존 시험 묶음. 전용 DB가 필요해 우회하지 않았다. T277-184가 `pnpm --filter @sellerorder/db db:verify:retention:suite`로 돌리고, 5년 파기 뒤 `dispatch_after_due` 예외와 대상 행이 0건인지 더한다.
- 많은 자료의 시간. T277-184가 공급처 50곳, 열린 발주서 50장, 주문 5,000건에서 잰다.
- T277-157의 나머지 전이와 합친 시험. TRN-PO-37·38은 전이 표에만 임시로 더해 봤다. TRN-PO-40은 보지 않았다.
- 연결된 공급처의 값을 보내고 받는 일(T277-195). 등록과 끊기, 번호 견주기, 지난 차수의 계산, 판매자의 달력을 잠그는 함수는 대역으로만 봤다. 실제 연결 표, outbox, 공급처의 번호를 읽는 함수, 알림은 보지 않았다. T277-195의 완료 기준에 적었다(§27.13).
- 당긴 시각이 늦게 반영된 때(R314). 저장하고 보내는 방법을 T277-195가 정하고 시험한다.
- 거래처 상품 예외를 실제 연결 표로 여는 것. T277-155의 완료 기준에 적었다(§27.11).
- 매칭 해제(TRN-ORD-35)의 실제 전이. 전이 표에 아직 없다.
- 내 발주 시각의 "1년 안에 하루". 서버의 몫이라 DB 시험이 없다.
- 운영 DB와 공용 개발 DB에는 접속하지 않았다.

## 8. 서버가 지킬 것

DB가 대신 막아 주지 않는다.

1. 확인 기한의 네 전이를 함수 하나로만 쓴다. 다시 전달됨이 되면 NULL도 쓴다(§27.7).
2. `ON CONFLICT … WHERE NOT slot_released`(§27.5).
3. 새 공급처를 만들거나 종류를 바꿀 때 다른 행보다 먼저 발주 달력을 공유로 잠근다. 주문을 `발주대기`로 보낼 때도 공급처를 먼저 잠근다(§27.6).
4. 새 차수의 예정 시각과 옮길 시각은 공급처를 잠근 뒤 계산한다. 이미 쓴 시각의 목록을 그때 읽고, 주문이 온 때(`fulfillment_runs.created_at`)와 지금을 따로 넘긴다. 화면의 "다음 발주"와 확인 기한에는 넘기지 않는다(§27.3·27.5). DB는 쉬는 날의 차수를 막지 않는다.
5. 수집 작업의 키를 연결과 `collect_at`으로 만든다(§27.4).
6. 할 일의 대상 주문 행을 빠뜨리지 않는다. 건수는 그 행으로 세지 않는다(§27.8·27.9).
7. `exceptions`를 읽는 곳은 모두 합치기를 지킨다(§27.9).
8. 날짜만 온 발송 기한은 그날 끝으로 저장한다(§27.8). 발송 기한만 바뀌어도 할 일의 조건을 다시 본다(§27.9).
9. 설정을 저장할 때 배정 없는 발주대기 주문도 싣는다(§27.6).
10. `send_idempotency_key`를 예정 시각에서 만들지 않는다(§27.5).
11. 41이 23514로 거부되면 처음부터 다시 계산한다(§27.6).
12. 내 발주 시각을 저장할 때 1년 안에 발주하는 날이 하루는 있는지 본다(§27.2).
13. 쓰는 값은 view로만 읽는다. `kind`와 `set_by`로 다시 가르지 않는다(§27.2).
14. 실을 수 있는 주문의 조건은 함수 하나로 둔다. 새 주문, 다시 싣기, 새 할 일의 건수가 모두 그것을 쓴다(§27.6).
15. 여러 공급처에 걸린 쉬는 날은 옛 대상과 새 대상을 모두 잠근다. 쉬는 날 행을 끝낸 뒤 대상을 다시 읽는다(§27.6).
16. 하루 한 번, 발주 시각이 없는 할 일이 열린 공급처를 다시 계산한다(§27.6).
17. 발주 시각이 없는 할 일의 알림은 "이미 알린 주문"으로 가른다. 기한을 당길 때 `snoozed_until`도 같은 UPDATE에서 당긴다(§27.14).
18. 내 사업장 일정의 `revision`을 쓰지 않는다. DB가 올린다(§27.2).

## 9. SQL 초안

시험에 쓴 초안이다. **migration이 아니다.** 구현할 때는 그때의 최신 함수 본문에서 다시 만들고, `pg_get_functiondef`로 본문을 바꾸는 부분은 함수 전체를 새로 쓴다.

<details>
<summary>T277-157 몫: 확인 기한</summary>

```sql
-- T277-157 몫의 초안(계약 T277-178 §27.7). 격리 PG17 시험용이며 migration이 아니다.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
-- 값은 서버가 계산한 "다음 발주 시각"뿐이다. 기다리는 줄(발주전송됨)에만 있다.
ALTER TABLE fulfillment_runs ADD COLUMN confirmation_wait_until timestamptz,
 ADD CONSTRAINT fulfillment_runs_wait_until CHECK (confirmation_wait_until IS NULL OR (state='발주전송됨' AND isfinite(confirmation_wait_until)));
-- 기다리기 시작한 때: 지금 줄이 든 차수의 전달 시각과 다시 기다리기 시작한 때(TRN-ORD-29·30) 가운데 늦은 것.
CREATE FUNCTION so_confirmation_started_at(p_run uuid) RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT greatest((SELECT max(b.delivered_at) FROM po_lines l JOIN purchase_orders b ON b.seller_id=l.seller_id AND b.id=l.batch_id WHERE l.seller_id=f.seller_id AND l.fulfillment_id=f.id AND l.ended_at IS NULL),
  (SELECT max(e.occurred_at) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.transition_id IN ('TRN-ORD-29','TRN-ORD-30'))) FROM fulfillment_runs f WHERE f.id=p_run $$;
-- 확인 기한의 식은 여기 한 곳이다. 분은 지금 값을 읽는다. 기다리는 줄이 아니거나 전달 전이면 NULL.
CREATE FUNCTION so_confirmation_due_at(p_run uuid) RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT CASE WHEN x.started_at IS NOT NULL THEN greatest(f.confirmation_wait_until,x.started_at+make_interval(mins=>coalesce(s.confirmation_due_minutes,120))) END
 FROM fulfillment_runs f JOIN suppliers s ON s.seller_id=f.seller_id AND s.id=f.supplier_id CROSS JOIN LATERAL (SELECT so_confirmation_started_at(f.id) started_at) x WHERE f.id=p_run AND f.state='발주전송됨' $$;
-- 기다림이 끝나면 DB가 비운다.
CREATE FUNCTION so_confirmation_wait_clear() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN NEW.confirmation_wait_until:=NULL; RETURN NEW; END $$;
CREATE TRIGGER confirmation_wait_clear BEFORE UPDATE ON fulfillment_runs FOR EACH ROW WHEN (OLD.state='발주전송됨' AND NEW.state<>'발주전송됨' AND NEW.confirmation_wait_until IS NOT NULL) EXECUTE FUNCTION so_confirmation_wait_clear();
CREATE FUNCTION so_confirmation_wait_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE r fulfillment_runs; started timestamptz; BEGIN
 SELECT * INTO r FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF NOT FOUND OR r.state<>'발주전송됨' THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=r.seller_id AND e.fulfillment_id=r.id AND e.transition_id IN ('TRN-ORD-08','TRN-ORD-29','TRN-ORD-30') AND e.transaction_id=pg_current_xact_id())
  AND NOT EXISTS(SELECT 1 FROM po_lines l JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.to_state='전달됨' AND e.from_state NOT IN ('무응답','확인완료') AND e.transaction_id=pg_current_xact_id() WHERE l.seller_id=r.seller_id AND l.fulfillment_id=r.id AND l.ended_at IS NULL) THEN
  RAISE EXCEPTION '확인 기한은 기다리기 시작할 때만 정함' USING ERRCODE='23514'; END IF;
 IF r.confirmation_wait_until IS NULL THEN RETURN NULL; END IF;
 started:=so_confirmation_started_at(r.id);
 IF started IS NULL OR r.confirmation_wait_until<=started THEN RAISE EXCEPTION '확인 기한은 기다리기 시작한 때보다 뒤' USING ERRCODE='23514'; END IF;
 IF (r.confirmation_wait_until AT TIME ZONE 'Asia/Seoul')::date>((started AT TIME ZONE 'Asia/Seoul')::date+interval '1 year')::date THEN RAISE EXCEPTION '확인 기한은 1년 안' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER confirmation_wait_insert AFTER INSERT ON fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.confirmation_wait_until IS NOT NULL) EXECUTE FUNCTION so_confirmation_wait_guard();
CREATE CONSTRAINT TRIGGER confirmation_wait_update AFTER UPDATE ON fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.confirmation_wait_until IS DISTINCT FROM OLD.confirmation_wait_until) EXECUTE FUNCTION so_confirmation_wait_guard();
CREATE FUNCTION so_release_ended_assignment(p_batch uuid, p_item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 DELETE FROM po_assignments a USING po_lines l WHERE a.seller_id=so_seller_id() AND a.batch_id=p_batch AND a.order_item_id=p_item AND l.seller_id=a.seller_id AND l.id=a.line_id AND l.ended_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION '끝난 줄의 배정 없음' USING ERRCODE='23514'; END IF;
END $$;
DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname = ANY(ARRAY['so_confirmation_started_at','so_confirmation_due_at','so_confirmation_wait_clear','so_confirmation_wait_guard','so_release_ended_assignment']) LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO sellerorder_app',f); END LOOP; END $$;
COMMIT;
```

</details>

<details>
<summary>T277-184 몫: 일정, 쉬는 날, 예정 시각, 할 일</summary>

```sql
-- T277-184 몫의 초안(계약 T277-178). 격리 PG17 시험용이며 migration이 아니다.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';

-- 0. 사전 점검: 뜻을 모르는 day_rule이나 초가 있는 시각이 있으면 멈춘다.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM schedule_slots WHERE day_rule<>'daily') THEN RAISE EXCEPTION '뜻을 모르는 day_rule: 값을 확인한 뒤 옮긴다' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM schedule_slots WHERE extract(second FROM local_time)<>0) THEN RAISE EXCEPTION '분 단위가 아닌 발주 시각' USING ERRCODE='55000'; END IF;
END $$;

-- 1. 발주 시각: 일정의 주인은 상품, 공급처, 내 사업장 가운데 하나다. 공급처 일정 행이 있으면 "정한 적 있음"이다.
ALTER TABLE product_schedules ALTER COLUMN product_id DROP NOT NULL, ADD COLUMN supplier_id uuid, ADD COLUMN workplace boolean NOT NULL DEFAULT false, ADD COLUMN set_by text NOT NULL DEFAULT 'seller',
 ADD CONSTRAINT product_schedules_owner CHECK (num_nonnulls(product_id,supplier_id)+workplace::int=1),
 ADD CONSTRAINT product_schedules_line_switch CHECK (product_id IS NOT NULL OR enabled),
 ADD CONSTRAINT product_schedules_set_by CHECK (set_by='seller' OR (set_by='counterparty' AND supplier_id IS NOT NULL)),
 ADD CONSTRAINT product_schedules_supplier_fk FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers(seller_id,id);
CREATE UNIQUE INDEX product_schedules_supplier_once ON product_schedules(seller_id,supplier_id) WHERE supplier_id IS NOT NULL;
CREATE UNIQUE INDEX product_schedules_workplace_once ON product_schedules(seller_id) WHERE workplace;

ALTER TABLE schedule_slots ADD COLUMN weekdays smallint, ADD COLUMN enabled boolean NOT NULL DEFAULT true, ADD COLUMN retired_at timestamptz;
-- 판 증가 trigger를 깨우지 않고 옮긴다. 뜻은 그대로다.
ALTER TABLE schedule_slots DISABLE TRIGGER z_mutation_propagate;
UPDATE schedule_slots SET weekdays=127;
ALTER TABLE schedule_slots ENABLE TRIGGER z_mutation_propagate;
SET CONSTRAINTS ALL IMMEDIATE;
DROP TRIGGER z_mutation_propagate ON schedule_slots;
ALTER TABLE schedule_slots DROP CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key, DROP COLUMN day_rule,
 ALTER COLUMN weekdays SET NOT NULL,
 ADD CONSTRAINT schedule_slots_weekdays CHECK (weekdays BETWEEN 1 AND 127), -- 월=1, 화=2, 수=4 ... 일=64
 ADD CONSTRAINT schedule_slots_minute CHECK (extract(second FROM local_time)=0 AND local_time<'24:00');
CREATE UNIQUE INDEX schedule_slots_line_once ON schedule_slots(seller_id,schedule_id,local_time,weekdays) WHERE retired_at IS NULL;

-- 2. 쉬는 날: 한 행이 한 가지 규칙이다. 고칠 때는 옛 행을 끝내고 새 행을 넣는다.
CREATE TABLE supplier_closed_days(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL REFERENCES sellers(id), name text,
 scope text NOT NULL, set_by text NOT NULL DEFAULT 'seller', day_rule text NOT NULL,
 month_day smallint, week_ordinal smallint, weekday smallint, starts_on date, ends_on date,
 retired_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,id,scope),
 CONSTRAINT supplier_closed_days_scope CHECK (scope IN ('workplace','all_suppliers','suppliers')),
 CONSTRAINT supplier_closed_days_set_by CHECK (set_by='seller' OR (set_by='counterparty' AND scope='suppliers' AND name IS NULL)),
 CONSTRAINT supplier_closed_days_name CHECK (name IS NULL OR (name=btrim(name) AND length(name) BETWEEN 1 AND 40)),
 CONSTRAINT supplier_closed_days_rule CHECK (CASE day_rule
  WHEN 'month_day' THEN month_day IS NOT NULL AND month_day BETWEEN 1 AND 31 AND num_nonnulls(week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_last_day' THEN num_nonnulls(month_day,week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_weekday' THEN num_nonnulls(week_ordinal,weekday)=2 AND week_ordinal IN (1,2,3,4,-1) AND weekday BETWEEN 1 AND 7 AND num_nonnulls(month_day,starts_on,ends_on)=0
  WHEN 'dates' THEN num_nonnulls(starts_on,ends_on)=2 AND isfinite(starts_on) AND isfinite(ends_on) AND ends_on>=starts_on AND num_nonnulls(month_day,week_ordinal,weekday)=0
  ELSE false END));
CREATE INDEX supplier_closed_days_active ON supplier_closed_days(seller_id) WHERE retired_at IS NULL;
-- "고른 공급처"만 대상 행을 가진다. 상수 열을 FK에 넣어 다른 범위의 대상 행을 막는다. 한 공급처만 뺄 때는 대상 행을 끝낸다.
CREATE TABLE supplier_closed_day_targets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, closed_day_id uuid NOT NULL, supplier_id uuid NOT NULL, scope text NOT NULL DEFAULT 'suppliers' CHECK (scope='suppliers'), retired_at timestamptz,
 FOREIGN KEY(seller_id,closed_day_id,scope) REFERENCES supplier_closed_days(seller_id,id,scope),
 FOREIGN KEY(seller_id,supplier_id) REFERENCES suppliers(seller_id,id));
CREATE UNIQUE INDEX supplier_closed_day_targets_once ON supplier_closed_day_targets(seller_id,closed_day_id,supplier_id) WHERE retired_at IS NULL; -- 뺐다가 다시 넣을 수 있다.
CREATE INDEX supplier_closed_day_targets_supplier ON supplier_closed_day_targets(seller_id,supplier_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['supplier_closed_days','supplier_closed_day_targets'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY; ALTER TABLE %I FORCE ROW LEVEL SECURITY',t,t);
 EXECUTE format('CREATE POLICY migration_owner ON %I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id())',t);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
END LOOP; END $$;
GRANT SELECT,INSERT,UPDATE ON supplier_closed_days TO sellerorder_app;
GRANT SELECT,INSERT,UPDATE(retired_at) ON supplier_closed_day_targets TO sellerorder_app;

-- 3. 어느 값을 쓰는지는 이 view 한 곳이다. 시각과 쉬는 날이 같은 source를 따르므로 섞이지 않는다.
CREATE VIEW supplier_dispatch_sources WITH (security_invoker=true) AS
 SELECT s.seller_id,s.id supplier_id,CASE WHEN s.kind='self' THEN 'workplace' ELSE coalesce(h.set_by,'seller') END source,CASE WHEN s.kind='self' THEN w.id ELSE h.id END schedule_id
 FROM suppliers s LEFT JOIN product_schedules h ON h.seller_id=s.seller_id AND h.supplier_id=s.id LEFT JOIN product_schedules w ON w.seller_id=s.seller_id AND w.workplace;
CREATE VIEW supplier_dispatch_closed_days WITH (security_invoker=true) AS
 SELECT d.seller_id,d.supplier_id,c.id closed_day_id FROM supplier_dispatch_sources d JOIN supplier_closed_days c ON c.seller_id=d.seller_id AND c.retired_at IS NULL AND CASE c.scope
  WHEN 'workplace' THEN d.source='workplace' WHEN 'all_suppliers' THEN d.source='seller'
  ELSE d.source=c.set_by AND EXISTS(SELECT 1 FROM supplier_closed_day_targets t WHERE t.seller_id=c.seller_id AND t.closed_day_id=c.id AND t.supplier_id=d.supplier_id AND t.retired_at IS NULL) END;
REVOKE ALL ON supplier_dispatch_sources,supplier_dispatch_closed_days FROM PUBLIC; GRANT SELECT ON supplier_dispatch_sources,supplier_dispatch_closed_days TO sellerorder_app;

-- 4. 발주 발생과 09:00 수집
ALTER TABLE schedule_occurrences ADD COLUMN kind text NOT NULL DEFAULT 'dispatch', ALTER COLUMN schedule_id DROP NOT NULL, ALTER COLUMN slot_id DROP NOT NULL,
 DROP CONSTRAINT schedule_occurrences_check,
 ADD CONSTRAINT schedule_occurrences_kind CHECK (CASE kind
  WHEN 'dispatch' THEN num_nonnulls(schedule_id,slot_id)=2 AND collect_at=scheduled_at-interval '45 minutes'
  WHEN 'daily_collect' THEN num_nonnulls(schedule_id,slot_id)=0 AND collect_at=scheduled_at AND (scheduled_at AT TIME ZONE 'Asia/Seoul')::time='09:00'
  ELSE false END);
CREATE UNIQUE INDEX schedule_occurrences_daily_once ON schedule_occurrences(seller_id,scheduled_at) WHERE kind='daily_collect';
-- 5. 차수의 예정 시각
ALTER TABLE purchase_orders ADD COLUMN slot_released boolean NOT NULL DEFAULT false, ADD COLUMN advanced_from_at timestamptz,
 DROP CONSTRAINT purchase_orders_seller_id_supplier_id_scheduled_at_key,
 ADD CONSTRAINT purchase_orders_slot_released CHECK (NOT slot_released OR (state='취소됨' AND advanced_from_at IS NULL)),
 ADD CONSTRAINT purchase_orders_advanced CHECK (advanced_from_at>scheduled_at);
CREATE UNIQUE INDEX purchase_orders_slot_once ON purchase_orders(seller_id,supplier_id,scheduled_at) WHERE NOT slot_released;
CREATE FUNCTION so_dispatch_slot_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE at timestamptz:=clock_timestamp(); today date:=(at AT TIME ZONE 'Asia/Seoul')::date; BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.slot_released OR NEW.advanced_from_at IS NOT NULL THEN RAISE EXCEPTION '새 차수의 예정 시각 표시 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.slot_released IS DISTINCT FROM OLD.slot_released AND NOT (NEW.slot_released AND OLD.state='차수열림' AND NEW.state='취소됨' AND OLD.frozen_at IS NULL AND NEW.scheduled_at=OLD.scheduled_at AND OLD.scheduled_at>at) THEN
  RAISE EXCEPTION '발주 시각 전의 열린 차수만 일정 변경으로 취소' USING ERRCODE='23514'; END IF;
 IF NEW.advanced_from_at IS DISTINCT FROM OLD.advanced_from_at OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
  IF NOT (OLD.advanced_from_at IS NULL AND NEW.advanced_from_at IS NOT DISTINCT FROM OLD.scheduled_at AND OLD.state='차수열림' AND NEW.state='전송전확인' AND OLD.frozen_at IS NULL
   AND (OLD.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today AND NEW.scheduled_at<=at AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date=today) THEN
   RAISE EXCEPTION '예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 지금으로 바꿈' USING ERRCODE='23514'; END IF;
 END IF;
 IF OLD.state='차수열림' AND NEW.state='전송전확인' AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today THEN
  RAISE EXCEPTION '뒤 날짜의 발주는 지금 시각의 발주로 바꿔 보냄' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dispatch_slot BEFORE INSERT OR UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_dispatch_slot_guard();
CREATE FUNCTION so_schedule_cancel_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE b purchase_orders; BEGIN
 SELECT * INTO b FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=CASE WHEN TG_TABLE_NAME='state_events' THEN (to_jsonb(NEW)->>'batch_id')::uuid ELSE NEW.id END;
 IF NOT b.slot_released OR NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id='TRN-PO-41' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '일정 변경 취소의 사건과 예정 시각 비움 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM po_assignments a WHERE a.seller_id=b.seller_id AND a.batch_id=b.id) THEN RAISE EXCEPTION '옮기지 않은 상품주문이 남음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER schedule_cancel_batch AFTER UPDATE ON purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.slot_released AND NOT OLD.slot_released) EXECUTE FUNCTION so_schedule_cancel_guard();
CREATE CONSTRAINT TRIGGER schedule_cancel_event AFTER INSERT ON state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.transition_id='TRN-PO-41') EXECUTE FUNCTION so_schedule_cancel_guard();

-- 7. "기다리기": 고른 때를 상품주문에 한 번 남긴다. 바꾸거나 지우지 않는다. 누가 눌렀는지는 예외 사건에 있다.
ALTER TABLE order_items ADD COLUMN dispatch_wait_chosen_at timestamptz;
CREATE FUNCTION so_dispatch_wait_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 RAISE EXCEPTION '기다리기로 고른 때는 한 번만 남김' USING ERRCODE='23514';
END $$;
CREATE TRIGGER dispatch_wait_insert BEFORE INSERT ON order_items FOR EACH ROW WHEN (NEW.dispatch_wait_chosen_at IS NOT NULL) EXECUTE FUNCTION so_dispatch_wait_guard();
CREATE TRIGGER dispatch_wait_update BEFORE UPDATE ON order_items FOR EACH ROW WHEN (OLD.dispatch_wait_chosen_at IS NOT NULL AND NEW.dispatch_wait_chosen_at IS DISTINCT FROM OLD.dispatch_wait_chosen_at) EXECUTE FUNCTION so_dispatch_wait_guard();
-- 8. 발주 달력 잠금: 여러 공급처에 걸리는 저장(내 사업장, "직접 정하는 모든 공급처")과 새 공급처 만들기·종류 변경을 줄 세운다.
CREATE FUNCTION so_lock_dispatch_calendar(p_exclusive boolean) RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $$
DECLARE k bigint:=hashtextextended('dispatch_calendar:'||so_seller_id()::text,0); BEGIN
 IF so_seller_id() IS NULL THEN RETURN; END IF;
 IF p_exclusive THEN PERFORM pg_advisory_xact_lock(k); ELSE PERFORM pg_advisory_xact_lock_shared(k); END IF;
END $$;
CREATE FUNCTION so_supplier_calendar_lock() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $$ BEGIN PERFORM so_lock_dispatch_calendar(false); RETURN NEW; END $$;
CREATE TRIGGER a_dispatch_calendar BEFORE INSERT OR UPDATE OF kind ON suppliers FOR EACH ROW EXECUTE FUNCTION so_supplier_calendar_lock();
-- 9. 주인과 정한 사람. 받아 둔 값(counterparty)은 소유자의 함수만 쓴다. 끝난 행과 주인은 바꾸지 않는다.
CREATE FUNCTION so_dispatch_owner_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END; n jsonb:=to_jsonb(NEW); k text; h product_schedules; c supplier_closed_days; copied boolean:=false; src text; BEGIN
 FOREACH k IN ARRAY ARRAY['product_id','supplier_id','workplace','schedule_id','closed_day_id','scope'] LOOP
  IF o IS NOT NULL AND o->k IS DISTINCT FROM n->k THEN RAISE EXCEPTION '일정과 쉬는 날의 주인 변경 금지' USING ERRCODE='23514'; END IF; END LOOP;
 IF o->>'retired_at' IS NOT NULL AND o IS DISTINCT FROM n THEN RAISE EXCEPTION '끝난 발주 시각과 쉬는 날은 고치지 않음' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='product_schedules' THEN
  copied:=NEW.set_by='counterparty' OR o->>'set_by'='counterparty';
  IF TG_OP='INSERT' AND NEW.supplier_id IS NOT NULL AND EXISTS(SELECT 1 FROM suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id AND kind='self') THEN RAISE EXCEPTION '자체 출고는 내 발주 시각을 씀' USING ERRCODE='23514'; END IF;
  IF NEW.workplace THEN PERFORM so_lock_dispatch_calendar(true); END IF;
 ELSIF TG_TABLE_NAME='schedule_slots' THEN
  -- 달력을 먼저 잡고 일정 행을 잡는다. 거꾸로면 번호를 올리는 쪽과 교착이 난다. 주인은 바뀌지 않으므로 먼저 읽어도 된다.
  IF EXISTS(SELECT 1 FROM product_schedules WHERE seller_id=NEW.seller_id AND id=NEW.schedule_id AND workplace) THEN PERFORM so_lock_dispatch_calendar(true); END IF;
  SELECT * INTO h FROM product_schedules WHERE seller_id=NEW.seller_id AND id=NEW.schedule_id FOR SHARE; copied:=h.set_by='counterparty';
 ELSIF TG_TABLE_NAME='supplier_closed_days' THEN
  copied:=NEW.set_by='counterparty' OR o->>'set_by'='counterparty';
  IF NEW.scope<>'suppliers' THEN PERFORM so_lock_dispatch_calendar(true); END IF;
 ELSE
  SELECT * INTO c FROM supplier_closed_days WHERE seller_id=NEW.seller_id AND id=NEW.closed_day_id FOR SHARE; copied:=c.set_by='counterparty';
  IF TG_OP='INSERT' AND c.retired_at IS NOT NULL THEN RAISE EXCEPTION '끝난 쉬는 날에 공급처를 더하지 않음' USING ERRCODE='23514'; END IF;
  IF TG_OP='INSERT' AND c.id IS NOT NULL THEN SELECT source INTO src FROM supplier_dispatch_sources WHERE seller_id=NEW.seller_id AND supplier_id=NEW.supplier_id;
   IF src<>c.set_by THEN RAISE EXCEPTION '그 공급처가 쓰는 값이 아닌 쉬는 날' USING ERRCODE='23514'; END IF;
   IF copied AND EXISTS(SELECT 1 FROM supplier_closed_day_targets WHERE seller_id=c.seller_id AND closed_day_id=c.id) THEN RAISE EXCEPTION '받아 둔 쉬는 날의 공급처는 하나' USING ERRCODE='23514'; END IF; END IF;
 END IF;
 IF copied AND current_user<>'sellerorder_owner' THEN RAISE EXCEPTION '공급처가 등록한 발주 시각과 쉬는 날은 고칠 수 없음' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
-- commit 때 본다. 등록한 값에는 켜진 줄이 하나는 있고, 공급처의 일정과 쉬는 날을 정한 사람이 같다.
CREATE FUNCTION so_dispatch_registered_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE j jsonb:=to_jsonb(CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END); s uuid:=(j->>'seller_id')::uuid; h product_schedules; BEGIN
 SELECT * INTO h FROM product_schedules WHERE seller_id=s AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN id=(j->>'schedule_id')::uuid WHEN 'supplier_closed_days' THEN workplace ELSE id=(j->>'id')::uuid END;
 IF h.id IS NULL AND TG_TABLE_NAME<>'supplier_closed_days' AND j->>'workplace' IS DISTINCT FROM 'true' THEN RETURN NULL; END IF;
 IF (h.id IS NULL OR h.workplace OR h.set_by='counterparty') AND NOT EXISTS(SELECT 1 FROM schedule_slots WHERE seller_id=s AND schedule_id=h.id AND enabled AND retired_at IS NULL) THEN
  RAISE EXCEPTION '등록한 발주 시각은 하나는 켜져 있어야 함' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='product_schedules' AND h.supplier_id IS NOT NULL AND EXISTS(SELECT 1 FROM supplier_closed_day_targets t JOIN supplier_closed_days c ON c.seller_id=t.seller_id AND c.id=t.closed_day_id
   WHERE t.seller_id=s AND t.supplier_id=h.supplier_id AND t.retired_at IS NULL AND c.retired_at IS NULL AND c.set_by<>h.set_by) THEN RAISE EXCEPTION '발주 시각과 쉬는 날을 정한 사람이 다름' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['product_schedules','schedule_slots','supplier_closed_days','supplier_closed_day_targets'] LOOP
 EXECUTE format('CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION so_dispatch_owner_guard()',t); END LOOP; END $$;
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE OR DELETE ON product_schedules DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE OR DELETE ON schedule_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT ON supplier_closed_days DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.scope='workplace') EXECUTE FUNCTION so_dispatch_registered_guard();

-- 내 사업장의 변경 번호. 연결된 상대에게 보내는 값(시각, 쉬는 날)이 바뀔 때마다 오른다. 이름은 보내지 않으므로 오르지 않는다.
CREATE FUNCTION so_workplace_revision() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD)-'name'-'updated_at' END; n jsonb:=to_jsonb(NEW)-'name'-'updated_at'; BEGIN
 IF o IS DISTINCT FROM n THEN UPDATE product_schedules SET revision=revision+1 WHERE seller_id=NEW.seller_id AND workplace AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN id=(n->>'schedule_id')::uuid ELSE n->>'scope'='workplace' END; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_workplace_revision();
CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON supplier_closed_days FOR EACH ROW EXECUTE FUNCTION so_workplace_revision();

-- 10. 전이 표와 판 전파. 본 migration에서는 함수 전체를 다시 쓴다. 초안은 한 곳만 바꾼다.
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_transition_rules()'::regprocedure);
 n:=replace(s,'(''TRN-PO-01'',','(''TRN-PO-41'',''batch'',''차수열림'',''취소됨'',''purchase_orders'',''state'',''batch_id''),'||chr(10)||'(''TRN-PO-01'','); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_mutation_targets(text,jsonb,text[])'::regprocedure);
 n:=replace(s,' WHEN ''order_items'' THEN items:=ARRAY[rid];',
 '   SELECT coalesce(array_agg(x.id),''{}'') INTO sup FROM product_schedules h JOIN suppliers x ON x.seller_id=h.seller_id AND (x.id=h.supplier_id OR (h.workplace AND x.kind=''self'')) WHERE h.seller_id=s AND h.id=CASE WHEN t=''product_schedules'' THEN rid ELSE (j->>''schedule_id'')::uuid END;'||chr(10)||
 ' WHEN ''supplier_closed_days'' THEN IF j->>''scope''=''suppliers'' THEN SELECT coalesce(array_agg(supplier_id),''{}'') INTO sup FROM supplier_closed_day_targets WHERE seller_id=s AND closed_day_id=rid; ELSE SELECT coalesce(array_agg(supplier_id),''{}'') INTO sup FROM supplier_dispatch_sources WHERE seller_id=s AND source=CASE j->>''scope'' WHEN ''workplace'' THEN ''workplace'' ELSE ''seller'' END; END IF;'||chr(10)||
 ' WHEN ''supplier_closed_day_targets'' THEN sup:=ARRAY[(j->>''supplier_id'')::uuid];'||chr(10)||' WHEN ''order_items'' THEN items:=ARRAY[rid];'); ASSERT n<>s; EXECUTE n;
END $$;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('schedule_id,local_time,weekdays,enabled,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON supplier_closed_days FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('name,scope,set_by,day_rule,month_day,week_ordinal,weekday,starts_on,ends_on,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON supplier_closed_day_targets FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('supplier_id,retired_at');
DROP TRIGGER z_mutation_propagate ON product_schedules;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON product_schedules FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('enabled,timezone,product_id,supplier_id,workplace,set_by');
-- 11. T277-159가 고친 함수 둘에 한 곳씩 더한다. 자체 출고도 TRN-PO-41로만 비우고, "발송 기한을 넘기는 발주"는 그 발주서를 대상으로 긴급하게만 담는다.
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_self_dispatch_guard()'::regprocedure);
 n:=replace(s,'''전송전확인→취소됨'') THEN','''전송전확인→취소됨'') AND NOT (pair=''차수열림→취소됨'' AND NEW.slot_released) THEN'); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_read_snapshot_guard()'::regprocedure);
 n:=replace(s,'   IF ex.kind=''collection_delayed'' AND','   IF ex.kind=''dispatch_after_due'' AND ROW(NEW.target_kind,NEW.target_id,NEW.category,NEW.urgent) IS DISTINCT FROM ROW(''batch''::text,ex.cause_id,''발주·상품''::text,true) THEN RAISE EXCEPTION ''발송 기한 할 일의 발주서 대상 불일치'' USING ERRCODE=''23514''; END IF;'||chr(10)||'   IF ex.kind=''collection_delayed'' AND'); ASSERT n<>s; EXECUTE n;
END $$;
-- 12. "발주 시각이 없어 기다리는 주문". 예외의 원인과 홈 줄의 대상에 공급처를 더한다. 긴급은 강제하지 않는다.
ALTER TABLE read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_target_kind_check, ADD CONSTRAINT read_snapshot_tasks_target_kind_check CHECK (target_kind IN ('mapping_group','order_item','batch','claim','connection','device','collection_scope','operation_scope','product','sale_option','supplier'));
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_relational_guard()'::regprocedure);
 n:=replace(s,'WHEN ''order_item'' THEN ''order_items'' END;','WHEN ''order_item'' THEN ''order_items'' WHEN ''supplier'' THEN ''suppliers'' END;'); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_read_snapshot_guard()'::regprocedure);
 n:=replace(s,'WHEN ''sale_option'' THEN ''sale_options'' ELSE','WHEN ''sale_option'' THEN ''sale_options'' WHEN ''supplier'' THEN ''suppliers'' ELSE'); ASSERT n<>s; s:=n;
 n:=replace(s,'   IF ex.kind=''collection_delayed'' AND','   IF ex.kind=''dispatch_time_missing'' AND ROW(NEW.target_kind,NEW.target_id,NEW.category) IS DISTINCT FROM ROW(''supplier''::text,ex.cause_id,''발주·상품''::text) THEN RAISE EXCEPTION ''발주 시각이 없는 할 일의 공급처 대상 불일치'' USING ERRCODE=''23514''; END IF;'||chr(10)||'   IF ex.kind=''collection_delayed'' AND'); ASSERT n<>s; EXECUTE n;
END $$;
DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname = ANY(ARRAY['so_lock_dispatch_calendar','so_dispatch_slot_guard','so_schedule_cancel_guard','so_dispatch_wait_guard','so_supplier_calendar_lock','so_dispatch_owner_guard','so_dispatch_registered_guard','so_workplace_revision']) LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO sellerorder_app',f); END LOOP; END $$;
COMMIT;
```

</details>

<details>
<summary>T277-157 몫의 되돌리기</summary>

```sql
-- T277-157 몫 가운데 확인 기한의 되돌리기 초안.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
LOCK TABLE fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM fulfillment_runs WHERE confirmation_wait_until IS NOT NULL) THEN RAISE EXCEPTION '되돌릴 수 없는 자료: 저장한 다음 발주 시각' USING ERRCODE='55000'; END IF; END $$;
DROP TRIGGER confirmation_wait_update ON fulfillment_runs; DROP TRIGGER confirmation_wait_insert ON fulfillment_runs; DROP TRIGGER confirmation_wait_clear ON fulfillment_runs;
DROP FUNCTION so_confirmation_wait_guard(); DROP FUNCTION so_confirmation_wait_clear(); DROP FUNCTION so_confirmation_due_at(uuid); DROP FUNCTION so_confirmation_started_at(uuid); DROP FUNCTION so_release_ended_assignment(uuid,uuid);
ALTER TABLE fulfillment_runs DROP COLUMN confirmation_wait_until;
COMMIT;
```

</details>

<details>
<summary>T277-184 몫의 되돌리기</summary>

```sql
-- T277-184 몫의 되돌리기 초안. 새 구조로만 담을 수 있는 자료가 있으면 멈춘다(55000).
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
LOCK TABLE product_schedules,schedule_slots,schedule_occurrences,supplier_closed_days,supplier_closed_day_targets,purchase_orders,order_items,exceptions,read_snapshot_tasks IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(x.why,', ') INTO r FROM (VALUES
  ('내 발주 시각',EXISTS(SELECT 1 FROM product_schedules WHERE workplace)),
  ('공급처 발주 시각',EXISTS(SELECT 1 FROM product_schedules WHERE supplier_id IS NOT NULL)),
  ('쉬는 날',EXISTS(SELECT 1 FROM supplier_closed_days)),
  ('요일을 고른 줄',EXISTS(SELECT 1 FROM schedule_slots WHERE weekdays<>127)),
  ('끄거나 지운 줄',EXISTS(SELECT 1 FROM schedule_slots WHERE NOT enabled OR retired_at IS NOT NULL)),
  ('하루 수집',EXISTS(SELECT 1 FROM schedule_occurrences WHERE kind<>'dispatch')),
  ('일정 변경으로 비운 발주서',EXISTS(SELECT 1 FROM purchase_orders WHERE slot_released)),
  ('미리 보낸 발주서',EXISTS(SELECT 1 FROM purchase_orders WHERE advanced_from_at IS NOT NULL)),
  ('기다리기로 고른 주문',EXISTS(SELECT 1 FROM order_items WHERE dispatch_wait_chosen_at IS NOT NULL)),
  ('열린 발송 기한 할 일',EXISTS(SELECT 1 FROM exceptions WHERE kind='dispatch_after_due' AND state NOT IN ('해결됨','자동해소됨'))),
  ('열린 발주 시각 할 일',EXISTS(SELECT 1 FROM exceptions WHERE kind='dispatch_time_missing' AND state NOT IN ('해결됨','자동해소됨'))),
  ('공급처를 가리키는 홈 줄(만료되면 지워짐)',EXISTS(SELECT 1 FROM read_snapshot_tasks WHERE target_kind='supplier'))) x(why,found) WHERE x.found;
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER workplace_revision ON schedule_slots; DROP TRIGGER dispatch_registered ON product_schedules; DROP TRIGGER dispatch_registered ON schedule_slots; DROP TRIGGER a_dispatch_owner ON product_schedules; DROP TRIGGER a_dispatch_owner ON schedule_slots;
DROP TRIGGER z_mutation_propagate ON product_schedules; CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON product_schedules FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('enabled,timezone,product_id');
DROP TRIGGER z_mutation_propagate ON supplier_closed_day_targets; DROP TRIGGER z_mutation_propagate ON supplier_closed_days; DROP TRIGGER z_mutation_propagate ON schedule_slots;
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_transition_rules()'::regprocedure);
 n:=replace(s,'(''TRN-PO-41'',''batch'',''차수열림'',''취소됨'',''purchase_orders'',''state'',''batch_id''),'||chr(10),''); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_mutation_targets(text,jsonb,text[])'::regprocedure);
 n:=regexp_replace(s,'   SELECT coalesce\(array_agg\(x\.id\),''\{\}''\) INTO sup FROM product_schedules h .*?( WHEN ''order_items'' THEN)','\1'); ASSERT n<>s; EXECUTE n;
END $$;
DO $$ DECLARE s text:=pg_get_functiondef('so_read_snapshot_guard()'::regprocedure); n text; BEGIN
 n:=regexp_replace(s,'   IF ex\.kind=''dispatch_after_due''[^\n]*\n',''); ASSERT n<>s; s:=n;
 n:=regexp_replace(s,'   IF ex\.kind=''dispatch_time_missing''[^\n]*\n',''); ASSERT n<>s; s:=n;
 n:=replace(s,' WHEN ''supplier'' THEN ''suppliers''',''); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_relational_guard()'::regprocedure); n:=replace(s,' WHEN ''supplier'' THEN ''suppliers''',''); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_self_dispatch_guard()'::regprocedure); n:=replace(s,' AND NOT (pair=''차수열림→취소됨'' AND NEW.slot_released)',''); ASSERT n<>s; EXECUTE n;
END $$;
ALTER TABLE read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_target_kind_check, ADD CONSTRAINT read_snapshot_tasks_target_kind_check CHECK (target_kind IN ('mapping_group','order_item','batch','claim','connection','device','collection_scope','operation_scope','product','sale_option'));
DROP TRIGGER a_dispatch_calendar ON suppliers; DROP FUNCTION so_supplier_calendar_lock(); DROP FUNCTION so_lock_dispatch_calendar(boolean);
DROP TRIGGER dispatch_wait_insert ON order_items; DROP TRIGGER dispatch_wait_update ON order_items; DROP FUNCTION so_dispatch_wait_guard(); ALTER TABLE order_items DROP COLUMN dispatch_wait_chosen_at;
DROP TRIGGER schedule_cancel_event ON state_events; DROP TRIGGER schedule_cancel_batch ON purchase_orders; DROP TRIGGER dispatch_slot ON purchase_orders; DROP FUNCTION so_schedule_cancel_guard(); DROP FUNCTION so_dispatch_slot_guard();
DROP INDEX purchase_orders_slot_once;
ALTER TABLE purchase_orders DROP COLUMN slot_released, DROP COLUMN advanced_from_at, ADD CONSTRAINT purchase_orders_seller_id_supplier_id_scheduled_at_key UNIQUE(seller_id,supplier_id,scheduled_at);
DROP INDEX schedule_occurrences_daily_once;
ALTER TABLE schedule_occurrences DROP COLUMN kind, ALTER COLUMN schedule_id SET NOT NULL, ALTER COLUMN slot_id SET NOT NULL, ADD CONSTRAINT schedule_occurrences_check CHECK (collect_at=scheduled_at-interval '45 minutes');
DROP VIEW supplier_dispatch_closed_days; DROP VIEW supplier_dispatch_sources; DROP TABLE supplier_closed_day_targets; DROP TABLE supplier_closed_days; DROP FUNCTION so_workplace_revision(); DROP FUNCTION so_dispatch_registered_guard(); DROP FUNCTION so_dispatch_owner_guard();
DROP INDEX schedule_slots_line_once;
ALTER TABLE schedule_slots DROP COLUMN weekdays, DROP COLUMN enabled, DROP COLUMN retired_at, DROP CONSTRAINT schedule_slots_minute, ADD COLUMN day_rule text;
ALTER TABLE schedule_slots DISABLE TRIGGER USER; UPDATE schedule_slots SET day_rule='daily'; ALTER TABLE schedule_slots ENABLE TRIGGER USER;
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE schedule_slots ALTER COLUMN day_rule SET NOT NULL, ADD CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key UNIQUE(seller_id,schedule_id,local_time,day_rule);
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('schedule_id,local_time,day_rule');
ALTER TABLE product_schedules DROP CONSTRAINT product_schedules_line_switch, DROP COLUMN supplier_id, DROP COLUMN workplace, DROP COLUMN set_by, ALTER COLUMN product_id SET NOT NULL;
COMMIT;
```

</details>
