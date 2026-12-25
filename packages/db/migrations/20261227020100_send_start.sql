-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-256(R403, R413): 보낼 수 없는 주문의 줄을 실은 채 보내기를 시작하지 못한다. 공급처는 받는데 우리는 보류나 취소로 남는 모습을 막는다. 의미는 DB.md §31.4.
CREATE FUNCTION public.so_send_start_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE going uuid[]; fixed boolean; bad record; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다. 목록은 한 번만 읽는다.
 going:=public.so_handoff_open_items(NEW.seller_id,NEW.id);
 -- 제외가 이미 늦었을 수 있는 차수인가: 보내기를 시작한 적이 있거나, 양식 고정본으로 확정해 보낼 주문이 정해졌다. 그 밖의 첫 보내기의 제외는 보내기와 한 transaction에 적어도 된다.
 fixed:=NEW.template_snapshot_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.to_state='전송중');
 -- 이 줄이 생긴 뒤에 발주전송됨이 된 주문은 이미 이 발주서로 나갔다. 다른 발주서로 나갔던 것은 줄이 생기기 전이다.
 SELECT x.item,x.why INTO bad FROM (SELECT l.order_item_id item,CASE
   WHEN fixed AND EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) AND NOT public.so_line_left_out(l.seller_id,l.id) AND NOT sent.yes THEN '제외'
   WHEN l.order_item_id<>ALL(going) THEN NULL
   WHEN f.state IN ('신규','매칭필요','발주보류') THEN '보류'
   WHEN (f.state='이행중단' OR f.state='수취인가림' AND f.stopped_at IS NOT NULL) AND NOT sent.yes THEN '중단' END why
  FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at) yes) sent
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL) x WHERE x.why IS NOT NULL ORDER BY x.item LIMIT 1;
 IF bad.why='제외' THEN RAISE EXCEPTION '제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='중단' THEN RAISE EXCEPTION '보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='보류' THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item; END IF;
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
