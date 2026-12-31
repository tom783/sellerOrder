-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 연결을 풀며 되살린 제외를 고쳐 쓸 때도 사유를 매칭 필요로만 받는다. 앞선 검사는 created_at으로 갈라 UPDATE로 다시 쓴 행을 놓쳤다. DB.md §34.3.
CREATE FUNCTION public.so_unlink_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; x xid8:=pg_current_xact_id(); run uuid; BEGIN
 IF TG_TABLE_NAME='state_events' THEN run:=NEW.fulfillment_id;
 ELSE SELECT l.fulfillment_id INTO run FROM public.po_lines l WHERE l.seller_id=s AND l.id=NEW.line_id;
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.transaction_id=x AND e.actor_type='owner' AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36')) THEN RETURN NULL; END IF;
 END IF;
 -- 이번에 쓴 제외인지는 앱이 적는 시각이 아니라 행의 xmin으로 가른다. savepoint 안에서 쓴 행은 xmin이 하위 transaction이라 끝났는지로 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   JOIN public.po_exclusions e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id
   WHERE l.seller_id=s AND l.fulfillment_id=run AND p.frozen_at IS NULL AND (e.reason<>'매칭 필요' OR e.override_by IS NOT NULL)
    AND age(e.xmin)<=0 AND pg_xact_status((x::text::bigint-age(e.xmin))::text::xid8)='in progress') THEN
  RAISE EXCEPTION '연결을 풀며 다시 쓴 제외의 사유는 매칭 필요' USING ERRCODE='23514',CONSTRAINT='po_exclusions_unlink_reason'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_unlink_exclusion_guard() FROM PUBLIC;

-- 해제하는 저장처럼 제외, 사건 차례로 표를 잠근다.
CREATE CONSTRAINT TRIGGER unlink_exclusion_reason AFTER UPDATE ON public.po_exclusions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.reason IS DISTINCT FROM NEW.reason OR OLD.override_by IS DISTINCT FROM NEW.override_by) EXECUTE FUNCTION public.so_unlink_exclusion_guard();
CREATE CONSTRAINT TRIGGER unlink_exclusion_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-ORD-35','TRN-ORD-36') AND NEW.actor_type='owner') EXECUTE FUNCTION public.so_unlink_exclusion_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

DROP TRIGGER unlink_exclusion_reason ON public.po_exclusions;
DROP TRIGGER unlink_exclusion_event ON public.state_events;
DROP FUNCTION public.so_unlink_exclusion_guard();
