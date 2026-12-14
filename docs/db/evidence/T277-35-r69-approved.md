# T277-35 R69 승인 조건

출처: 조정자가 이 작업 대화로 전달한 개발 총괄 R69 답변(2026-12-14, 원장 기록 완료). 회신 요청 없음. 입력은 [PR39 병합판](https://github.com/tom783/sellerOrder/pull/39)과 [검수 원문](https://github.com/tom783/sellerOrder/pull/39#issuecomment-7683348859)이다.

판정: ①② 조건부 승인, 기획 확인 불필요. 근거는 API 공개 절의 같은 form mapping/옵션/상품 소속·판매 가능성 변화409 ORDER_FORM_SELECTION_CHANGED와 공개 제출의 receipt/intake/lines 원자성·선택 원본 불변·최초 확인/입금NULL이다. 배포/공개 입구 개방 전이며 실제 사용자 form 자료가 없다.

1. selected_mapping_rule_id/revision/quantity_multiplier·selected_product_id는 생성 때 DB가 채우는 불변 snapshot이다. seller 포함 FK는 대상의 사후 변경을 막지 않는 관계다. mapping ID/revision/quantity_multiplier/product ID 네 항목을 모두 비교한다. snapshot NULL인 옛 선택도 기존409 ORDER_FORM_SELECTION_CHANGED로 BE가 투영하고 새 HTTP 오류는 만들지 않는다. 기존 form 접수가 있으면 preflight55000·전체 중단하며 추정 이관·보정·파기는 하지 않는다.
2. intake_lines.order_form_id/source_form_line_id 복합 FK/UNIQUE, nullable 불변 form_display_price_krw(서버 표시가 NULL-safe 대조, 실구매액/입금 해석 없음, NULL과0 구분), public_form+submitPublicOrderForm의 DB 발급 xid8 일치·성공 receipt·최소1행·최초 확인필요·두확인NULL deferred guard를 포함한다. processing receipt 단독 commit 거부·실패 시 receipt까지 rollback한다.
3. 공개 actor에는 user/seller 로그인 문맥이 없다. form에서 얻은 seller 문맥과 R64/R67과 같은 seller 기준 검사만 사용하며 G11 so_auth_lock_user 또는 user 문맥을 요구하지 않는다. G09-G 금액/source·행 정정, BE 인증/root 잠금/현재 매핑 재검사는 인수 조건이다.
4. PR39 후속 SC07/SC13/SC14와4변이 검출, 최종 V2 1회·동일 head CI·검수 가능한 증거까지 준비한다. 첫 하네스 정리 실패는 원인과 함께 보존하며 V2로 세지 않는다. 승인 시 V2 실행0회다.
5. 기존8개 migration 불변, 운영 미실행, BE/API/CI 경계를 유지한다. 승인 부분은 다시 확인받지 않고 진행한다.
