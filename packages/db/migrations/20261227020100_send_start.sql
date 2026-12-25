-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-256(R403): 보류됐거나 상품 연결이 풀린 주문의 줄을 실은 채 보내기를 시작하지 못한다. 공급처는 받는데 우리는 보류로 남는 모습을 막는다. 의미는 DB.md §30.
CREATE FUNCTION public.so_send_start_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE held uuid; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다(so_handoff_open_items).
 SELECT l.order_item_id INTO held FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL AND f.state IN ('발주보류','매칭필요') AND l.order_item_id=ANY(public.so_handoff_open_items(NEW.seller_id,NEW.id)) ORDER BY l.order_item_id LIMIT 1;
 IF held IS NOT NULL THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||held; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_send_start_guard() FROM PUBLIC;
CREATE TRIGGER zz_send_start AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (NEW.state='전송중' AND OLD.state NOT IN ('전송중','사람확인대기')) EXECUTE FUNCTION public.so_send_start_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

DROP TRIGGER zz_send_start ON public.purchase_orders;
DROP FUNCTION public.so_send_start_guard();
