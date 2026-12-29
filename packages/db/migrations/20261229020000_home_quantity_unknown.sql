-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-355: 이번 발주에서 빠진 주문이 "수량을 확인하지 못함"(quantity_unknown)을 받는다. ship_check와 recipient_unavailable은 T277-310이 연다.
-- 짝은 계약(openapi HomeExcludedOrderRow)을 따른다. 상품이 있어야 하고, 할 일이 없음(none)일 수 없고, 빠진 칸과 끝난 때는 없다. 뒤의 둘은 있던 CHECK가 이미 막는다.
-- 세 검사를 한 문장에 두어 표를 한 번만 훑는다. 이미 있는 행은 모두 앞 판의 까닭이라 어긋날 수 없다. 이 표 하나만 잡으므로 홈을 저장하는 transaction과 서로 기다리지 않는다(DB.md §30.12).
ALTER TABLE public.read_snapshot_excluded_orders
 DROP CONSTRAINT read_snapshot_excluded_orders_reason_check,
 DROP CONSTRAINT read_snapshot_excluded_product,
 ADD CONSTRAINT read_snapshot_excluded_orders_reason_check CHECK(reason IN ('marketplace_canceled','marketplace_shipped','cancel_requested','exchange_check','mapping_required','quantity_unknown','missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty','recheck_failed')),
 ADD CONSTRAINT read_snapshot_excluded_product CHECK(product_id IS NOT NULL OR reason NOT IN ('quantity_unknown','missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty')),
 ADD CONSTRAINT read_snapshot_excluded_task_required CHECK(task_state<>'none' OR reason<>'quantity_unknown');

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 홈을 저장하는 transaction과 같은 차례로 먼저 잡는다. 거꾸로 잡으면 서로 기다린다(40P01, DB.md §30.8).
LOCK TABLE public.read_snapshots, public.read_snapshot_excluded_orders IN ACCESS EXCLUSIVE MODE;
-- 앞 판은 이 까닭을 담지 못한다. 그 행만 지우면 확인한 수와 어긋나고 까닭을 바꿔 적으면 거짓이 되므로 그 홈 snapshot을 토큰까지 통째로 지운다.
-- 홈 snapshot은 15분 동안 쓰는 읽기용 사본이고 다시 읽으면 새로 만들어진다. 나머지 홈은 그대로다(DB.md §30.12).
DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_excluded_orders x WHERE x.seller_id=s.seller_id AND x.snapshot_id=s.id AND x.reason='quantity_unknown');
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.read_snapshot_excluded_orders
 DROP CONSTRAINT read_snapshot_excluded_task_required,
 DROP CONSTRAINT read_snapshot_excluded_product,
 DROP CONSTRAINT read_snapshot_excluded_orders_reason_check,
 ADD CONSTRAINT read_snapshot_excluded_orders_reason_check CHECK(reason IN ('marketplace_canceled','marketplace_shipped','cancel_requested','exchange_check','mapping_required','missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty','recheck_failed')),
 ADD CONSTRAINT read_snapshot_excluded_product CHECK(product_id IS NOT NULL OR reason NOT IN ('missing_supplier','supply_connection_removed','supply_product_changed','supply_out_of_stock','template_required_empty'));
