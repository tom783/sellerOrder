-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-358: 앞 파일의 사유 검사를 이미 있는 제외에 확인한다. 읽기와 쓰기를 막지 않는다. 표에 없는 값이 있으면 23514로 멈추고 앞 파일의 검사는 남는다(DB.md §16.3.1).
ALTER TABLE public.po_exclusions VALIDATE CONSTRAINT po_exclusions_reason;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 검증 표시만 되돌리는 문장이 없어 같은 식을 다시 더한다.
ALTER TABLE public.po_exclusions DROP CONSTRAINT po_exclusions_reason,
 ADD CONSTRAINT po_exclusions_reason CHECK (reason IN ('재조회 실패','클레임 보류','ORDER_CANCELED','매칭 필요','quantity_unknown','양식 필수 칸 비어 있음','발송 확인','받는 사람 없음','판매처에서 이미 발송됨','거래처 상품 연결 끊김','거래처 상품 바뀜','거래처 품절','교환 중복 의심')) NOT VALID;
