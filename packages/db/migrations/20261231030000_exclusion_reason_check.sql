-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-358: 제외의 저장 사유를 DB.md §16.3.1의 표에 있는 값만 받는다. 새로 쓰거나 고치는 행부터 막고, 있던 행은 다음 파일이 훑는다.
-- 올리기 전에 §16.3.1의 세는 조회가 0행이어야 한다. 표에 값을 더하면 이 목록도 새 migration으로 더한다.
ALTER TABLE public.po_exclusions ADD CONSTRAINT po_exclusions_reason CHECK (reason IN ('재조회 실패','클레임 보류','ORDER_CANCELED','매칭 필요','quantity_unknown','양식 필수 칸 비어 있음','발송 확인','받는 사람 없음','판매처에서 이미 발송됨','거래처 상품 연결 끊김','거래처 상품 바뀜','거래처 품절','교환 중복 의심')) NOT VALID;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.po_exclusions DROP CONSTRAINT po_exclusions_reason;
