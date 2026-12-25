-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- T277-206: 앞 파일이 NOT VALID로 더한 CHECK를 읽기와 쓰기를 막지 않고 훑는다.
ALTER TABLE public.state_events VALIDATE CONSTRAINT state_events_switch_snapshot;
ALTER TABLE public.state_events VALIDATE CONSTRAINT state_events_switch_closed;

-- migrate:down
-- 확인한 표시만 되돌릴 것이 없다. 열과 CHECK는 앞 파일이 없앤다.
SELECT 1;
