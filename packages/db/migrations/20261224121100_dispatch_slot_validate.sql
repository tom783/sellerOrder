-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-184 4/6: 새 CHECK로 기존 행을 훑고, 일정 변경으로 비운 차수만 빼는 부분 UNIQUE를 만든다.
-- 훑는 동안 SHARE UPDATE EXCLUSIVE라 읽기와 쓰기를 막지 않는다. 색인을 만드는 동안에는 차수의 쓰기만 기다린다. 옛 UNIQUE는 다음 파일이 지우므로 그 사이에도 같은 시각에 차수가 둘 생기지 않는다.
ALTER TABLE public.purchase_orders VALIDATE CONSTRAINT purchase_orders_slot_released;
ALTER TABLE public.purchase_orders VALIDATE CONSTRAINT purchase_orders_advanced;
ALTER TABLE public.order_items VALIDATE CONSTRAINT order_items_dispatch_wait;
ALTER TABLE public.read_snapshot_dispatches VALIDATE CONSTRAINT read_snapshot_dispatches_urgent_again;
ALTER TABLE public.read_snapshot_tasks VALIDATE CONSTRAINT read_snapshot_tasks_target_kind_check;
CREATE UNIQUE INDEX purchase_orders_slot_once ON public.purchase_orders(seller_id,supplier_id,scheduled_at) WHERE NOT slot_released;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 훑은 것은 되돌릴 것이 없다. 제약은 앞 파일의 down이 지운다.
DROP INDEX public.purchase_orders_slot_once;
