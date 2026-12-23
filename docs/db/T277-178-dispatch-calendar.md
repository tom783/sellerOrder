# T277-178 공급처 발주 시각과 쉬는 날 — 설계 까닭, 계산 사례, 시험 기록

계약은 [DB.md §27](../contracts/DB.md)이다. 이 문서는 그 까닭과 시험이 옮겨 쓸 값이다. 둘이 다르면 DB.md를 따른다.

- 기준 main `0424995`, 시험은 그 위에 T277-159(PR #211, `b88d0bb`)의 migration을 얹은 PostgreSQL 17.12에서 했다. 자료는 모두 합성이다. 시험 뒤 main이 `1daf67d`로 갔지만 migration과 DB.md는 바뀌지 않았다.
- 기획 근거: BR-025, R282, R286. 개발 결정: R285, R287.
- "SQL 초안에서 통과한 값"은 맨 아래 초안을 격리 DB에서 돌린 결과다. migration이 아니며, 서버 코드로 확인한 값도 아니다.

## 1. 다음 발주 시각 계산 사례

T277-183의 서버 함수가 같은 값으로 옮긴다. **30건 모두 SQL 초안에서 통과한 값이다.** 요일은 발주 시각이 켜진 요일이다. 시각은 모두 KST다. 2026-12-24는 목요일이다.

| # | 공급처 | 상품 | 쉬는 날 | 기준 시각 | 다음 발주 |
| --- | --- | --- | --- | --- | --- |
| 1 | 월~금 16:00 | 같게 | 12-25 | 12-24 17:00 | 12-28 16:00 |
| 2 | 월~금 16:00 | 같게 | 12-25 | 12-26 10:00 | 12-28 16:00 |
| 3 | 월~금 16:00 | 같게 | 12-25~28 | 12-24 17:00 | 12-29 16:00 |
| 4 | 월~금 16:00 | 월~금 17:00 | 없음 | 12-28 09:00 | 12-28 16:00(당김) |
| 5 | 월~금 16:00 | 월~금 14:00 | 없음 | 12-28 09:00 | 12-28 14:00 |
| 6 | 월~금 10:00·16:00 | 토 12:00 | 없음 | 12-24 09:00 | 12-28 10:00 |
| 7 | 월~금 10:00·16:00 | 토 12:00 | 없음 | 12-28 11:00 | 2027-01-04 10:00 |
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
| 30 | 월~금 10:00·16:00 | 토 12:00 | 12-28 10:00 | 12-26 13:00 | 2027-01-04 10:00 |

30은 7과 같은 규칙이다. 그 상품은 월요일에 첫 시각에만 나가므로, 월요일 10:00을 이미 썼으면 월요일 16:00이 아니라 다음 주로 간다.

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

DB.md §27.3의 SQL 둘을 문서에서 그대로 읽어 세 종류의 공급처(supplier·3pl·self)에서 돌렸다.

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

## 6. "n일 지남"이 파일을 받은 날과 다른 경우

DB.md는 언제나 `scheduled_at`의 날짜부터 센다. BR-025는 미리 보낸 발주를 "파일을 받은 날부터" 센다고 적었다. 발주를 확정한 뒤에 파일을 만들기 때문에(§23.4) 두 날이 다를 수 있다. **실제로 생긴다.** 모두 뒤 날짜를 미리 보낸 발주서에서만이다.

| 경우 | 24일에 누르고 26일에 처음 받음 |
| --- | --- |
| 파일 만들기가 실패하고 나중에 다시 받음 | `scheduled_at`은 24일. 27일에 "3일 지남", 받은 날부터면 "1일 지남" |
| 확정은 됐는데 내려받기가 끝나지 않음 | 위와 같음 |
| 연결된 공급처에 보내다 실패하고, 연결이 끊긴 뒤 파일로 받음 | 위와 같음 |
| "아직 안 전했어요" 뒤 새 판을 받음 | 첫 판을 받은 날은 24일이다. 새 판을 받은 날로 세면 다르다 |

예정 날짜가 오늘이던 발주서는 처음부터 예정 날짜로 세므로 다르지 않다. 이 계약은 고객이 기다린 날에 가까운 `scheduled_at`을 쓴다.

## 7. 시험 결과

| 묶음 | 통과 | 실패 | 무엇 |
| --- | --- | --- | --- |
| 저장·전이·경합·할 일·snapshot | 233 | 0 | 표의 제약, 이관, 판매자 경계, 예정 시각, TRN-PO-41, 두 세션 경합 9건, 확인 기한, 할 일, 홈 snapshot |
| 계산 사례 | 30 | 0 | 1절의 1~30 |
| DB.md §27.3의 SQL | 108 | 0 | 2절. 문서에서 읽어 실행 |
| 되돌리기 | 17 | 0 | T277-184의 거부 10건(조건 9가지), T277-157의 거부 1건, 정상 되돌리기 뒤 구조가 전과 같음, 다시 올리기 |
| 옮기기 전 점검 | 3 | 0 | 모르는 `day_rule`에서 멈춤, 멈춘 뒤 구조가 그대로임, 고친 뒤 적용 |

- 지금 있는 `db:verify` 33개를 이 초안과 T277-159를 올린 DB에서 돌렸다. 27개는 그대로 통과했다. 나머지 6개는 T277-184가 고칠 것이다. 넷은 고정값이다(migration checksum, 표 수, `so_mutation_targets` 본문 둘). 둘은 예정 시각을 바로 바꾸는 줄이 있는 공급처 양식 시험이고, 그 줄만 바꾸면 52건과 13건이 통과한다.
- **서버로 옮긴 시험:** 다음 발주 계산, 그날 발주가 있는지, 발주 발생의 줄, 확인 기한에 넣는 값, 기한을 넘기는 주문은 DB 함수로 두지 않는다. 위 시험에서는 SQL로 쓴 대역이 서버 노릇을 했다. T277-183과 서버 작업이 1~3절과 DB.md §27.4·27.8의 값으로 다시 시험해야 한다. 통과한 수를 서버가 통과한 것으로 읽지 않는다.

**하지 않은 것**

- 실제 서버 코드의 경합과 저장. 코드가 없다. 본보기 SQL로만 돌렸다.
- 보존 시험 묶음. 전용 DB가 필요해 우회하지 않았다. T277-184가 `pnpm --filter @sellerorder/db db:verify:retention:suite`로 돌리고, 5년 파기 뒤 `dispatch_after_due` 예외와 대상 행이 0건인지 더한다.
- 많은 자료의 시간. T277-184가 공급처 50곳, 열린 발주서 50장, 주문 5,000건에서 잰다.
- T277-157의 나머지 전이와 합친 시험. TRN-PO-37·38은 전이 표에만 임시로 더해 봤다. TRN-PO-40은 보지 않았다.
- 운영 DB와 공용 개발 DB에는 접속하지 않았다.

## 8. 서버가 지킬 것

DB가 대신 막아 주지 않는다.

1. 확인 기한의 네 전이를 함수 하나로만 쓴다. 다시 전달됨이 되면 NULL도 쓴다(§27.7).
2. `ON CONFLICT … WHERE NOT slot_released`(§27.5).
3. 새 공급처를 만들 때 다른 행보다 먼저 발주 달력을 공유로 잠근다(§27.6).
4. 새 차수의 예정 시각과 옮길 시각은 공급처를 잠근 뒤 계산한다. 이미 쓴 시각의 목록을 그때 읽어 계산 함수에 넘긴다. 화면의 "다음 발주"와 확인 기한에는 넘기지 않는다(§27.3·27.5). DB는 쉬는 날의 차수를 막지 않는다.
5. 수집 작업의 키를 연결과 `collect_at`으로 만든다(§27.4).
6. 할 일의 대상 주문 행을 빠뜨리지 않는다. 건수는 그 행으로 세지 않는다(§27.8·27.9).
7. `exceptions`를 읽는 곳은 모두 합치기를 지킨다(§27.9).
8. 날짜만 온 발송 기한은 그날 끝으로 저장한다(§27.8).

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

-- 1. 발주 시각: 일정의 주인은 상품이나 공급처 하나다. 공급처 일정 행이 있으면 "정한 적 있음"이다.
ALTER TABLE product_schedules ALTER COLUMN product_id DROP NOT NULL, ADD COLUMN supplier_id uuid,
 ADD CONSTRAINT product_schedules_owner CHECK (num_nonnulls(product_id,supplier_id)=1),
 ADD CONSTRAINT product_schedules_supplier_enabled CHECK (supplier_id IS NULL OR enabled),
 ADD CONSTRAINT product_schedules_supplier_fk FOREIGN KEY (seller_id,supplier_id) REFERENCES suppliers(seller_id,id);
CREATE UNIQUE INDEX product_schedules_supplier_once ON product_schedules(seller_id,supplier_id) WHERE supplier_id IS NOT NULL;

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
 applies_to_all boolean NOT NULL, day_rule text NOT NULL,
 month_day smallint, week_ordinal smallint, weekday smallint, starts_on date, ends_on date,
 retired_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,id,applies_to_all),
 CONSTRAINT supplier_closed_days_name CHECK (name IS NULL OR (name=btrim(name) AND length(name) BETWEEN 1 AND 40)),
 CONSTRAINT supplier_closed_days_rule CHECK (CASE day_rule
  WHEN 'month_day' THEN month_day IS NOT NULL AND month_day BETWEEN 1 AND 31 AND num_nonnulls(week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_last_day' THEN num_nonnulls(month_day,week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_weekday' THEN num_nonnulls(week_ordinal,weekday)=2 AND week_ordinal IN (1,2,3,4,-1) AND weekday BETWEEN 1 AND 7 AND num_nonnulls(month_day,starts_on,ends_on)=0
  WHEN 'dates' THEN num_nonnulls(starts_on,ends_on)=2 AND isfinite(starts_on) AND isfinite(ends_on) AND ends_on>=starts_on AND num_nonnulls(month_day,week_ordinal,weekday)=0
  ELSE false END));
CREATE INDEX supplier_closed_days_active ON supplier_closed_days(seller_id) WHERE retired_at IS NULL;
-- "고른 공급처"만 대상 행을 가진다. 상수 열을 FK에 넣어 "모든 공급처"의 대상 행을 막는다.
CREATE TABLE supplier_closed_day_targets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, closed_day_id uuid NOT NULL, supplier_id uuid NOT NULL, applies_to_all boolean NOT NULL DEFAULT false CHECK (NOT applies_to_all),
 UNIQUE(seller_id,closed_day_id,supplier_id),
 FOREIGN KEY(seller_id,closed_day_id,applies_to_all) REFERENCES supplier_closed_days(seller_id,id,applies_to_all),
 FOREIGN KEY(seller_id,supplier_id) REFERENCES suppliers(seller_id,id));
CREATE INDEX supplier_closed_day_targets_supplier ON supplier_closed_day_targets(seller_id,supplier_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['supplier_closed_days','supplier_closed_day_targets'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY; ALTER TABLE %I FORCE ROW LEVEL SECURITY',t,t);
 EXECUTE format('CREATE POLICY migration_owner ON %I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('CREATE POLICY tenant_scope ON %I TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id())',t);
 EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
END LOOP; END $$;
GRANT SELECT,INSERT,UPDATE ON supplier_closed_days TO sellerorder_app;
GRANT SELECT,INSERT ON supplier_closed_day_targets TO sellerorder_app;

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
-- 8. 발주 달력 잠금: "모든 공급처"의 쉬는 날 저장과 새 공급처 만들기를 줄 세운다.
CREATE FUNCTION so_lock_dispatch_calendar(p_exclusive boolean) RETURNS void LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $$
DECLARE k bigint:=hashtextextended('dispatch_calendar:'||so_seller_id()::text,0); BEGIN
 IF so_seller_id() IS NULL THEN RETURN; END IF;
 IF p_exclusive THEN PERFORM pg_advisory_xact_lock(k); ELSE PERFORM pg_advisory_xact_lock_shared(k); END IF;
END $$;
CREATE FUNCTION so_dispatch_calendar_lock_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $$ BEGIN PERFORM so_lock_dispatch_calendar(TG_TABLE_NAME='supplier_closed_days'); RETURN NEW; END $$;
CREATE TRIGGER a_dispatch_calendar BEFORE INSERT ON suppliers FOR EACH ROW EXECUTE FUNCTION so_dispatch_calendar_lock_trigger();
CREATE TRIGGER a_dispatch_calendar BEFORE INSERT OR UPDATE ON supplier_closed_days FOR EACH ROW WHEN (NEW.applies_to_all) EXECUTE FUNCTION so_dispatch_calendar_lock_trigger();

-- 10. 전이 표와 판 전파. 본 migration에서는 함수 전체를 다시 쓴다. 초안은 한 곳만 바꾼다.
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_transition_rules()'::regprocedure);
 n:=replace(s,'(''TRN-PO-01'',','(''TRN-PO-41'',''batch'',''차수열림'',''취소됨'',''purchase_orders'',''state'',''batch_id''),'||chr(10)||'(''TRN-PO-01'','); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_mutation_targets(text,jsonb,text[])'::regprocedure);
 n:=replace(s,' WHEN ''order_items'' THEN items:=ARRAY[rid];',
 '   SELECT coalesce(array_agg(supplier_id) FILTER(WHERE supplier_id IS NOT NULL),''{}'') INTO sup FROM product_schedules WHERE seller_id=s AND id=CASE WHEN t=''product_schedules'' THEN rid ELSE (j->>''schedule_id'')::uuid END;'||chr(10)||
 ' WHEN ''supplier_closed_days'' THEN IF (j->>''applies_to_all'')::boolean THEN SELECT coalesce(array_agg(id),''{}'') INTO sup FROM suppliers WHERE seller_id=s; ELSE SELECT coalesce(array_agg(supplier_id),''{}'') INTO sup FROM supplier_closed_day_targets WHERE seller_id=s AND closed_day_id=rid; END IF;'||chr(10)||
 ' WHEN ''supplier_closed_day_targets'' THEN sup:=ARRAY[(j->>''supplier_id'')::uuid];'||chr(10)||' WHEN ''order_items'' THEN items:=ARRAY[rid];'); ASSERT n<>s; EXECUTE n;
END $$;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('schedule_id,local_time,weekdays,enabled,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON supplier_closed_days FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('name,applies_to_all,day_rule,month_day,week_ordinal,weekday,starts_on,ends_on,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT ON supplier_closed_day_targets FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('supplier_id');
-- 11. T277-159가 고친 함수 둘에 한 곳씩 더한다. 자체 출고도 TRN-PO-41로만 비우고, "발송 기한을 넘기는 발주"는 그 발주서를 대상으로 긴급하게만 담는다.
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_self_dispatch_guard()'::regprocedure);
 n:=replace(s,'''전송전확인→취소됨'') THEN','''전송전확인→취소됨'') AND NOT (pair=''차수열림→취소됨'' AND NEW.slot_released) THEN'); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_read_snapshot_guard()'::regprocedure);
 n:=replace(s,'   IF ex.kind=''collection_delayed'' AND','   IF ex.kind=''dispatch_after_due'' AND ROW(NEW.target_kind,NEW.target_id,NEW.category,NEW.urgent) IS DISTINCT FROM ROW(''batch''::text,ex.cause_id,''발주·상품''::text,true) THEN RAISE EXCEPTION ''발송 기한 할 일의 발주서 대상 불일치'' USING ERRCODE=''23514''; END IF;'||chr(10)||'   IF ex.kind=''collection_delayed'' AND'); ASSERT n<>s; EXECUTE n;
END $$;
DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname = ANY(ARRAY['so_lock_dispatch_calendar','so_dispatch_slot_guard','so_schedule_cancel_guard','so_dispatch_wait_guard','so_dispatch_calendar_lock_trigger']) LOOP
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
LOCK TABLE product_schedules,schedule_slots,schedule_occurrences,supplier_closed_days,supplier_closed_day_targets,purchase_orders,order_items,exceptions IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(x.why,', ') INTO r FROM (VALUES
  ('공급처 발주 시각',EXISTS(SELECT 1 FROM product_schedules WHERE supplier_id IS NOT NULL)),
  ('쉬는 날',EXISTS(SELECT 1 FROM supplier_closed_days)),
  ('요일을 고른 줄',EXISTS(SELECT 1 FROM schedule_slots WHERE weekdays<>127)),
  ('끄거나 지운 줄',EXISTS(SELECT 1 FROM schedule_slots WHERE NOT enabled OR retired_at IS NOT NULL)),
  ('하루 수집',EXISTS(SELECT 1 FROM schedule_occurrences WHERE kind<>'dispatch')),
  ('일정 변경으로 비운 발주서',EXISTS(SELECT 1 FROM purchase_orders WHERE slot_released)),
  ('미리 보낸 발주서',EXISTS(SELECT 1 FROM purchase_orders WHERE advanced_from_at IS NOT NULL)),
  ('기다리기로 고른 주문',EXISTS(SELECT 1 FROM order_items WHERE dispatch_wait_chosen_at IS NOT NULL)),
  ('열린 발송 기한 할 일',EXISTS(SELECT 1 FROM exceptions WHERE kind='dispatch_after_due' AND state NOT IN ('해결됨','자동해소됨')))) x(why,found) WHERE x.found;
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER z_mutation_propagate ON supplier_closed_day_targets; DROP TRIGGER z_mutation_propagate ON supplier_closed_days; DROP TRIGGER z_mutation_propagate ON schedule_slots;
DO $$ DECLARE s text; n text; BEGIN
 s:=pg_get_functiondef('so_transition_rules()'::regprocedure);
 n:=replace(s,'(''TRN-PO-41'',''batch'',''차수열림'',''취소됨'',''purchase_orders'',''state'',''batch_id''),'||chr(10),''); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_mutation_targets(text,jsonb,text[])'::regprocedure);
 n:=regexp_replace(s,'   SELECT coalesce\(array_agg\(supplier_id\) FILTER\(WHERE supplier_id IS NOT NULL\),''\{\}''\) INTO sup FROM product_schedules.*?( WHEN ''order_items'' THEN)','\1'); ASSERT n<>s; EXECUTE n;
END $$;
DO $$ DECLARE s text:=pg_get_functiondef('so_read_snapshot_guard()'::regprocedure); n text; BEGIN
 n:=regexp_replace(s,'   IF ex\.kind=''dispatch_after_due''[^\n]*\n',''); ASSERT n<>s; EXECUTE n;
 s:=pg_get_functiondef('so_self_dispatch_guard()'::regprocedure); n:=replace(s,' AND NOT (pair=''차수열림→취소됨'' AND NEW.slot_released)',''); ASSERT n<>s; EXECUTE n;
END $$;
DROP TRIGGER a_dispatch_calendar ON suppliers; DROP TRIGGER a_dispatch_calendar ON supplier_closed_days; DROP FUNCTION so_dispatch_calendar_lock_trigger(); DROP FUNCTION so_lock_dispatch_calendar(boolean);
DROP TRIGGER dispatch_wait_insert ON order_items; DROP TRIGGER dispatch_wait_update ON order_items; DROP FUNCTION so_dispatch_wait_guard(); ALTER TABLE order_items DROP COLUMN dispatch_wait_chosen_at;
DROP TRIGGER schedule_cancel_event ON state_events; DROP TRIGGER schedule_cancel_batch ON purchase_orders; DROP TRIGGER dispatch_slot ON purchase_orders; DROP FUNCTION so_schedule_cancel_guard(); DROP FUNCTION so_dispatch_slot_guard();
DROP INDEX purchase_orders_slot_once;
ALTER TABLE purchase_orders DROP COLUMN slot_released, DROP COLUMN advanced_from_at, ADD CONSTRAINT purchase_orders_seller_id_supplier_id_scheduled_at_key UNIQUE(seller_id,supplier_id,scheduled_at);
DROP INDEX schedule_occurrences_daily_once;
ALTER TABLE schedule_occurrences DROP COLUMN kind, ALTER COLUMN schedule_id SET NOT NULL, ALTER COLUMN slot_id SET NOT NULL, ADD CONSTRAINT schedule_occurrences_check CHECK (collect_at=scheduled_at-interval '45 minutes');
DROP TABLE supplier_closed_day_targets; DROP TABLE supplier_closed_days;
DROP INDEX schedule_slots_line_once;
ALTER TABLE schedule_slots DROP COLUMN weekdays, DROP COLUMN enabled, DROP COLUMN retired_at, DROP CONSTRAINT schedule_slots_minute, ADD COLUMN day_rule text;
ALTER TABLE schedule_slots DISABLE TRIGGER USER; UPDATE schedule_slots SET day_rule='daily'; ALTER TABLE schedule_slots ENABLE TRIGGER USER;
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE schedule_slots ALTER COLUMN day_rule SET NOT NULL, ADD CONSTRAINT schedule_slots_seller_id_schedule_id_local_time_day_rule_key UNIQUE(seller_id,schedule_id,local_time,day_rule);
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('schedule_id,local_time,day_rule');
DROP INDEX product_schedules_supplier_once;
ALTER TABLE product_schedules DROP COLUMN supplier_id, ALTER COLUMN product_id SET NOT NULL;
COMMIT;
```

</details>
