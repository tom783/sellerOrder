-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-209: 이미 있는 주문의 발송 기한이 저장 규칙(DB.md §27.8)에 맞는지 훑는다. 읽기와 쓰기를 막지 않는다.
-- 어긋난 행이 있으면 23514로 실패한다. 그 행을 고친 뒤 다시 실행한다.
ALTER TABLE public.order_items VALIDATE CONSTRAINT order_item_dispatch_due;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 검증 표시만 되돌리는 문장이 없어 같은 식을 다시 더한다.
ALTER TABLE public.order_items DROP CONSTRAINT order_item_dispatch_due,
 ADD CONSTRAINT order_item_dispatch_due CHECK(dispatch_due_at IS NULL OR (isfinite(dispatch_due_at)
  AND (date_trunc('second',dispatch_due_at AT TIME ZONE 'Asia/Seoul')=dispatch_due_at AT TIME ZONE 'Asia/Seoul'
   OR (dispatch_due_at AT TIME ZONE 'Asia/Seoul')::time='23:59:59.999'))) NOT VALID;
