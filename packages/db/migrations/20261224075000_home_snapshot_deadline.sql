-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-209: 홈 스냅샷에 발주서별 가장 이른 발송 기한과 기한을 넘기는 주문 수를 고정한다. 의미는 DB.md §24.10.
-- 수가 NULL이면 모름이다. 이미 있는 행과 두 열을 모르는 서버가 넣는 행이 그렇다.
-- 식이 NULL이 되는 모순(수는 있는데 기한 없음)도 거부하려면 끝의 IS TRUE가 있어야 한다.
ALTER TABLE public.read_snapshot_dispatches
 ADD COLUMN earliest_dispatch_due_at timestamptz,
 ADD COLUMN late_order_count integer,
 ADD CONSTRAINT read_snapshot_dispatch_deadline CHECK(((late_order_count IS NULL AND earliest_dispatch_due_at IS NULL)
  OR (late_order_count=0 AND (earliest_dispatch_due_at IS NULL OR earliest_dispatch_due_at>=scheduled_at))
  OR (late_order_count>0 AND earliest_dispatch_due_at<scheduled_at)) IS TRUE);

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 고정한 두 값이 사라진다. 두 열을 쓰는 서버를 먼저 되돌린다(DB.md §24.10).
ALTER TABLE public.read_snapshot_dispatches DROP CONSTRAINT read_snapshot_dispatch_deadline,
 DROP COLUMN late_order_count,DROP COLUMN earliest_dispatch_due_at;
