-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-184 3/6: 차수, 상품주문, 홈 스냅샷의 새 열과 CHECK. 의미는 DB.md §27.5·§27.8·§24.10·§27.14.
-- CHECK는 NOT VALID로 더해 새로 쓰는 행만 막는다. 기존 행은 다음 파일이 읽기와 쓰기를 막지 않고 훑는다.
ALTER TABLE public.purchase_orders ADD COLUMN slot_released boolean NOT NULL DEFAULT false, ADD COLUMN advanced_from_at timestamptz,
 ADD CONSTRAINT purchase_orders_slot_released CHECK (NOT slot_released OR (state='취소됨' AND advanced_from_at IS NULL)) NOT VALID,
 ADD CONSTRAINT purchase_orders_advanced CHECK (isfinite(advanced_from_at) AND advanced_from_at>scheduled_at) NOT VALID;
-- "기다리기"로 고른 때. 한 번만 넣는다(6/6의 trigger).
ALTER TABLE public.order_items ADD COLUMN dispatch_wait_chosen_at timestamptz,
 ADD CONSTRAINT order_items_dispatch_wait CHECK (isfinite(dispatch_wait_chosen_at)) NOT VALID;
-- "기다리기"로 숨긴 발주서가 다시 긴급이 되는 때. 채우는 것은 T277-199다. 계산하지 않은 행은 late_order_count가 NULL이다.
ALTER TABLE public.read_snapshot_dispatches ADD COLUMN urgent_again_at timestamptz,
 ADD CONSTRAINT read_snapshot_dispatches_urgent_again CHECK (urgent_again_at IS NULL OR (isfinite(urgent_again_at) AND late_order_count IS NOT NULL)) NOT VALID;
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_target_kind_check,
 ADD CONSTRAINT read_snapshot_tasks_target_kind_check CHECK (target_kind IN ('mapping_group','order_item','batch','claim','connection','device','collection_scope','operation_scope','product','sale_option','supplier')) NOT VALID;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.purchase_orders,public.order_items,public.read_snapshot_tasks IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(x.why,', ') INTO r FROM (VALUES
  ('일정 변경으로 비운 발주서',EXISTS(SELECT 1 FROM public.purchase_orders WHERE slot_released)),
  ('미리 보낸 발주서',EXISTS(SELECT 1 FROM public.purchase_orders WHERE advanced_from_at IS NOT NULL)),
  ('기다리기로 고른 주문',EXISTS(SELECT 1 FROM public.order_items WHERE dispatch_wait_chosen_at IS NOT NULL)),
  ('공급처를 가리키는 홈 할 일',EXISTS(SELECT 1 FROM public.read_snapshot_tasks WHERE target_kind='supplier'))) x(why,found) WHERE x.found;
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_target_kind_check,
 ADD CONSTRAINT read_snapshot_tasks_target_kind_check CHECK (target_kind IN ('mapping_group','order_item','batch','claim','connection','device','collection_scope','operation_scope','product','sale_option'));
ALTER TABLE public.read_snapshot_dispatches DROP CONSTRAINT read_snapshot_dispatches_urgent_again, DROP COLUMN urgent_again_at;
ALTER TABLE public.order_items DROP CONSTRAINT order_items_dispatch_wait, DROP COLUMN dispatch_wait_chosen_at;
ALTER TABLE public.purchase_orders DROP CONSTRAINT purchase_orders_slot_released, DROP CONSTRAINT purchase_orders_advanced, DROP COLUMN slot_released, DROP COLUMN advanced_from_at;
