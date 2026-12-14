# T277-35 공개 선택 원본 저장 구현 검토안

주인: 데이터베이스 설계. 상태: R69 개발 총괄 조건부 승인 반영. [승인 조건](evidence/T277-35-r69-approved.md)을 구현·검증하며 운영 적용/공개 입구 개방은 하지 않는다.

## 고정 입력

작업 폴더는 T277-35 전용 워크트리, 브랜치는 `tom783/T277-35-공개주문-선택원본`이다. 기준은 [PR39 병합판](https://github.com/tom783/sellerOrder/pull/39)이며 [원 검수](https://github.com/tom783/sellerOrder/pull/39#issuecomment-7683348859)를 직접 조회했다. git HEAD와 fetch 후 origin/main이 지정 입력과 같고 기존 migration 8개가 git blob·현재 파일·schema-security 배열과 일치한다. [고정 입력/checksum](evidence/T277-35-inputs.json)에 실제 값을 남겼다. API 현재판은 draft.6이지만 `공개 주문서 선택 목록·제출 범위` 원문은 지정 draft.4 병합판과 바이트가 같다. 연결 일정·공급가의 후속 변경은 공개 주문 의미에 소비하지 않는다.

## 승인 의미를 저장하는 최소 변경

- `intake_lines.order_form_id/source_form_line_id`와 `(seller,intake,form)`, `(seller,form,source_form_line,option)`의 복합 FK·UNIQUE를 추가한다. 같은 옵션의 서로 다른 판매 목록은 다른 선택 ID로 보존하며 동일 제출의 같은 선택은 한 번만 허용한다.
- 주문서 선택의 seller/form/listing/option/ID와 공개 접수·행의 원 참조는 불변이다. 참조 대상 삭제를 RESTRICT하고 선택 행을 다른 판매 목록/옵션으로 재연결하지 못한다. 공개 행의 원본 삭제는 실제 파기 후속에서 별도 인수한다.
- receipt·접수·행에 DB 발급 xid8를 두고 성공 receipt·최소 한 행·최초 확인필요 상태·두 확인값 NULL을 deferred guard로 대조한다. 실패는 receipt까지 rollback한다. 이후 대표 확인/입금/행 정정은 기존 전이와 G09-G가 담당하며 최초 선택 참조는 바꾸지 않는다.
- 표시가는 `intake_lines.form_display_price_krw`의 nullable 원본 snapshot으로 보존한다. 실구매액/입금으로 해석하거나 수량을 곱하지 않으며 NULL과 실제 0을 구분한다. 행별 실구매액·판매 경로 일반화는 G09-G를 변경하지 않는다.
- 새 제출의 현재 capability·매핑·상품/옵션·판매 가능성·서버 표시가 재검사는 BE가 G09 root 순서로 잠그고 같은 transaction에서 다시 읽는 인수 조건이다. DB의 참조/직접 쓰기 검사와 HTTP 인증·잠금 직렬화 책임을 구분한다.

## R69로 승인된 구현 경계

1. 현재 `order_form_lines`에는 생성 당시 mapping ID/revision·상품 ID가 없어 같은 옵션으로 매핑을 교체한 경우와 옵션의 상품 이동을 식별할 수 없다. 선택 생성 때 `selected_mapping_rule_id`, `selected_mapping_revision`, `selected_quantity_multiplier`, `selected_product_id`를 DB가 채우고 불변으로 유지하는 안으로 구현한다. mapping과 product에는 seller 포함 FK를 두되 현재 매핑/상품의 사후 변경을 막는 관계로 만들지 않고 제출 시 snapshot과 현재값을 비교한다. 기존 선택 행의 원본은 현재값으로 추측하지 않으며 새 snapshot이 NULL인 옛 선택은 제출을 차단한다. 기존 form 접수가 하나라도 있으면 선택 출처를 추정 이관하지 않고 사전점검55000으로 DDL 전체를 중단한다.
2. form 제출 receipt는 `public_form + submitPublicOrderForm`만 연결하고 성공 receipt/접수/행의 최초 transaction 일치를 강제한다. 기존 공용 `processing` receipt는 이 공개 operation에서 단독 commit하지 못하며 검증 실패는 전체 rollback한다. 새 표시가 snapshot은 선택 listing의 서버 가격과 NULL-safe 대조하고 후속 수정은 금지한다. 이 필드와 원자성 경계를 이번 승인 범위로 포함한다. 공개 actor에는 로그인 user가 없으므로 form에서 얻은 seller 문맥만 사용하고 G11 user 잠금을 호출하지 않는다.

## 독립 준비와 남는 인수

PR39 후속 시험은 별도 DB 시험 코드에서 보강했다. SC07은 대기자가 함수에 진입해 root를 기다린 뒤 승자가 시각을 기록하도록 바꿨다. SC13은 A가 root를 보유하고 B가 기다리는 동안 A가 옵션을 잡는 교차 순서다. SC14는 유효 owner 임시 문맥을 만든 뒤 직접 INSERT 값과 시각을 각각 다르게 넣어 guard의 대조를 검증한다. 잠금 전 시각·옵션 선잠금·값 대조 제거·시각 대조 제거 변이를 정상 대조군과 구분한다.

TRN-PRD-11 사건·receipt는 MAP-3 BE 인수로 유지한다. BE/API/OpenAPI/시드/앱 fixture/CI workflow는 수정하지 않는다. T277-27/29·전체파기55000·실제 전체 파기 전 재가입 차단과 공개 입구 비개방을 유지한다. 운영 실행·PR 병합·배포는 하지 않는다.

R69 보강: snapshot NULL인 옛 선택과 네 항목 중 하나라도 바뀐 선택은 BE가 기존 `409 ORDER_FORM_SELECTION_CHANGED`로 투영한다. 새 HTTP 오류는 추가하지 않는다. 개방 전 적용과 실제 사용자 form 자료 없음이 전제다.
