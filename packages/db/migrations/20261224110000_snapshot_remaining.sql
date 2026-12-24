-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-194: 끝난 발주 줄의 종료 시각을 고정하고 처음 끝내는 시각을 확인하며, 홈 스냅샷의 주문마다 남은 주문인지 적는다. 의미는 DB.md §18.2·§23.6, 적용은 §24.12.

-- 1. 한 번 찬 ended_at은 고치거나 비우지 못한다. 모든 차수의 모든 줄이다. 줄 종료(NULL에서 값으로), 같은 값, 다른 열의 UPDATE는 WHEN에서 걸러진다.
-- OLD와 NEW만 보므로 표를 읽지도 잠그지도 않는다. 이름 순서로 po_line_freeze보다 먼저 돈다.
CREATE FUNCTION public.so_line_end_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RAISE EXCEPTION '끝난 발주 줄의 종료 시각은 고치거나 비울 수 없음' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION public.so_line_end_guard() FROM PUBLIC;
CREATE TRIGGER po_line_ended_once BEFORE UPDATE ON public.po_lines FOR EACH ROW
 WHEN (OLD.ended_at IS NOT NULL AND NEW.ended_at IS DISTINCT FROM OLD.ended_at) EXECUTE FUNCTION public.so_line_end_guard();

-- 줄을 처음 끝내는 시각은 지금보다 뒤이거나, 그 차수의 마지막 전달과 같거나 앞일 수 없다. 전달되지 않은 차수에는 뒤의 조건이 걸리지 않는다.
-- po_line_freeze(BEFORE)와 z_mutation_propagate가 차수를 잠근 뒤에 돌아야 기다리는 사이 commit된 전달을 본다. 그래서 AFTER이고 이름이 z_mutation_propagate보다 뒤다.
CREATE FUNCTION public.so_line_end_time() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.ended_at>clock_timestamp() THEN RAISE EXCEPTION '발주 줄의 종료 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id AND p.delivered_at>=NEW.ended_at) THEN
  RAISE EXCEPTION '전달된 차수의 발주 줄은 전달보다 늦은 시각으로만 끝낼 수 있음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_line_end_time() FROM PUBLIC;
CREATE TRIGGER zz_po_line_end_time AFTER UPDATE ON public.po_lines FOR EACH ROW
 WHEN (OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL) EXECUTE FUNCTION public.so_line_end_time();
-- 처음부터 끝난 줄도 같다. 미래에 끝난 줄을 넣고 확정해 전달하면 보내지 않은 줄이 보낸 주문으로 세어진다. 지난 시각은 받는다.
CREATE TRIGGER zz_po_line_end_time_insert AFTER INSERT ON public.po_lines FOR EACH ROW
 WHEN (NEW.ended_at IS NOT NULL) EXECUTE FUNCTION public.so_line_end_time();

-- 전달 시각도 지금보다 뒤일 수 없다. 뒤이면 위 두 조건이 함께 걸려 그때까지 그 차수의 줄을 전혀 끝낼 수 없다.
-- 사건의 recorded_at을 비우면 state_events_check1이 이미 막는다. commit 때 보므로 그 검사를 통과한 전달은 여기서 새로 거부되지 않는다. 바로 보면 앱 시계가 조금 빠른 전달이 차수를 먼저 고칠 때 거부된다.
CREATE FUNCTION public.so_batch_delivery_time() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.delivered_at>clock_timestamp() THEN RAISE EXCEPTION '발주서의 전달 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_batch_delivery_time() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER batch_delivery_time AFTER UPDATE ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.delivered_at IS DISTINCT FROM OLD.delivered_at) EXECUTE FUNCTION public.so_batch_delivery_time();
CREATE CONSTRAINT TRIGGER batch_delivery_time_insert AFTER INSERT ON public.purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.delivered_at IS NOT NULL) EXECUTE FUNCTION public.so_batch_delivery_time();

-- 2. 이 차수에 그 상품주문의 남은 발주 줄(§23.1)이 있는가. NULL은 이 열이 생기기 전의 행뿐이고 모름이다. 옛 행은 채우지 않는다.
ALTER TABLE public.read_snapshot_dispatch_items ADD COLUMN remaining boolean;
CREATE FUNCTION public.so_read_snapshot_remaining() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE kept boolean:=false; line uuid; BEGIN
 -- 끝나지 않은 줄에서 so_self_line_kept는 확정할 때 제외하지 않은 줄인지만 본다. 제외 조건을 여기에 또 적지 않는다.
 -- 한 차수에 같은 주문의 줄이 둘 이상일 수 있어 하나라도 있는지 본다. 차수 전체를 읽는 so_handoff_open_items는 행마다 부르지 않는다.
 -- 함수를 SELECT 안이 아니라 대입으로 부른다. SELECT 안에서 부르면 행마다 함수의 계획을 새로 세워 5,000건에 1초가 더 든다.
 FOR line IN SELECT l.id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id AND l.ended_at IS NULL LOOP
  kept:=public.so_self_line_kept(NEW.seller_id,line); EXIT WHEN kept;
 END LOOP;
 -- 이 열을 모르는 서버가 비워 두면 채운다.
 NEW.remaining:=coalesce(NEW.remaining,kept);
 IF NEW.remaining<>kept THEN RAISE EXCEPTION '남은 주문 표시와 발주 줄 불일치' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_read_snapshot_remaining() FROM PUBLIC;
-- 이름 순서로 read_snapshot_guard 뒤에 돈다. 판매자와 생성판의 거부가 먼저이고, 저장한 행의 UPDATE도 그 trigger가 모두 거부한다.
CREATE TRIGGER read_snapshot_remaining BEFORE INSERT ON public.read_snapshot_dispatch_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_remaining();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. remaining은 길어야 900초짜리 사본이고 원본은 그대로다(DB.md §24.12).
DROP TRIGGER batch_delivery_time_insert ON public.purchase_orders;
DROP TRIGGER batch_delivery_time ON public.purchase_orders;
DROP FUNCTION public.so_batch_delivery_time();
DROP TRIGGER zz_po_line_end_time_insert ON public.po_lines;
DROP TRIGGER zz_po_line_end_time ON public.po_lines;
DROP FUNCTION public.so_line_end_time();
DROP TRIGGER po_line_ended_once ON public.po_lines;
DROP FUNCTION public.so_line_end_guard();
DROP TRIGGER read_snapshot_remaining ON public.read_snapshot_dispatch_items;
DROP FUNCTION public.so_read_snapshot_remaining();
ALTER TABLE public.read_snapshot_dispatch_items DROP COLUMN remaining;
