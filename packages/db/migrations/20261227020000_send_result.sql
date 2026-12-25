-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 앱이 쓰는 차례(상품주문, 클레임, 이행, 줄, 배정)로 잠근다.
LOCK TABLE public.order_items,public.claims,public.fulfillment_runs,public.po_lines,public.po_assignments IN SHARE ROW EXCLUSIVE MODE;

-- T277-256: 발주서를 보내는 중에 알게 된 취소는 저장만 한다(TRN-CAN-46). 의미는 DB.md §31.
-- 이 발주 줄을 실은 보내기의 결과가 이행에 아직 적히지 않았는가. 참이면 공급처가 받았을 수 있어, 그 주문을 보류하거나 빼거나 취소를 진행하지 못한다.
-- so_batch_maybe_sent와 다르다. 그 함수는 옮길 수 있는지를 정한 때까지의 이력으로 보고, 이 함수는 지금 결과를 기다리는지를 본다. 받은 파일은 여기서 보지 않는다(§23.5).
CREATE FUNCTION public.so_send_result_open(p_seller uuid,p_line uuid,p_run_state text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE l public.po_lines; p public.purchase_orders; run_state text; last_state text; sending boolean; unsure boolean:=false; flying constant text[]:=ARRAY['전송중','사람확인대기','판매자발송대기','방확인대기']; BEGIN
 SELECT * INTO l FROM public.po_lines x WHERE x.seller_id=p_seller AND x.id=p_line;
 SELECT * INTO p FROM public.purchase_orders x WHERE x.seller_id=p_seller AND x.id=l.batch_id;
 -- 자체 출고는 보내는 중이 없다. 확정하기 전의 차수는 아직 나가지 않았다.
 IF p.id IS NULL OR p.channel_snapshot='self' OR p.state IN ('차수열림','전송전확인','검토대기') THEN RETURN false; END IF;
 -- p_run_state는 이행을 고친 뒤에 부르는 쪽이 주는 고치기 전의 상태다. 없으면 지금 상태를 읽는다.
 SELECT coalesce(p_run_state,f.state) INTO run_state FROM public.fulfillment_runs f WHERE f.seller_id=p_seller AND f.id=l.fulfillment_id;
 IF run_state IN ('이행중단','발송처리완료','수취인가림') THEN RETURN false; END IF;
 -- 차수의 상태만 바꾸고 사건을 아직 쓰지 않았으면 결과의 까닭을 모른다. 그동안은 앞의 상태로 본다.
 SELECT e.to_state INTO last_state FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id ORDER BY e.aggregate_version DESC LIMIT 1;
 sending:=p.state=ANY(flying) OR p.state IN ('전달실패','취소됨') AND coalesce(last_state=ANY(flying),false);
 -- 받지 못한 것이 확실한 실패는 마지막 TRN-PO-07의 까닭 셋이다(§27.6.1).
 IF NOT sending AND p.state IN ('전달실패','취소됨') THEN
  unsure:=coalesce((SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
   WHERE k.seller_id=p_seller AND k.batch_id=p.id AND k.to_state='전달실패' AND k.from_state<>'전달실패' ORDER BY k.aggregate_version DESC LIMIT 1),p.state='전달실패'); END IF;
 IF run_state='발주대기' THEN
  -- 받은 차수인데 발주전송됨이 되지 않은 주문도 결과가 이행에 적히기 전이다.
  IF NOT (sending OR unsure OR p.delivered_at IS NOT NULL OR p.state NOT IN ('전달실패','취소됨')) THEN RETURN false; END IF;
 ELSIF run_state IN ('신규','매칭필요','발주보류') THEN
  -- 이 판부터 이런 줄을 실은 채 보내기를 시작하지 못한다. 전에 저장된 줄은 결과가 나온 뒤에 끝낼 수 있게 둔다.
  IF NOT sending THEN RETURN false; END IF;
 -- 이미 보낸 주문은 다시 보내는 중이어도 앞의 전달이 유효하다. 한 번도 전달되지 않았으면 이행의 상태만 앞서 적힌 것이다.
 ELSIF NOT (sending OR unsure) OR p.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.to_state='전달됨') THEN RETURN false; END IF;
 -- 품절로 돌아온 주문(TRN-ORD-18)의 옛 줄은 결과가 정해졌다. 대체 공급처의 줄은 아니다(so_run_left_sent와 같은 조건).
 IF EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
   WHERE e.seller_id=p_seller AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at) THEN RETURN false; END IF;
 -- 전송 직전 재확인에서 뺀 줄은 그 차수로 나가지 않는다.
 RETURN NOT public.so_line_left_out(p_seller,l.id);
END $$;
REVOKE ALL ON FUNCTION public.so_send_result_open(uuid,uuid,text) FROM PUBLIC;

-- 이 상품주문이 든 받은 파일이 아직 살아 있고 차수가 전달되지 않았는가. 거부할 때 어느 글을 낼지만 고른다(§23.5의 판정은 so_handoff_event_guard에 있다).
CREATE FUNCTION public.so_handoff_unanswered(p_seller uuid,p_item uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files h ON h.seller_id=m.seller_id AND h.asset_id=m.asset_id AND h.superseded_at IS NULL
  JOIN public.purchase_orders p ON p.seller_id=h.seller_id AND p.id=h.batch_id AND p.delivered_at IS NULL WHERE m.seller_id=p_seller AND m.order_item_id=p_item)
$$;
REVOKE ALL ON FUNCTION public.so_handoff_unanswered(uuid,uuid) FROM PUBLIC;

-- 쓰는 순간에 본다. commit 때만 보면 검사를 당기거나 뒤이어 결과를 적어 지나갈 수 있다. 그래서 결과를 먼저 적은 뒤에만 다음 전이를 쓸 수 있다.
CREATE FUNCTION public.so_send_result_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; item uuid:=NEW.order_item_id; line uuid; was text; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN line:=NEW.id; ELSIF TG_TABLE_NAME='po_assignments' THEN line:=OLD.line_id; ELSIF TG_TABLE_NAME='fulfillment_runs' THEN was:=OLD.state; END IF;
 -- 상품주문, 차수(UUID 순) 차례로 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다. 보내기를 시작하거나 결과를 적는 쪽은 차수 행을 고치므로 여기서 기다린다.
 -- 차수는 이 주문의 판 trigger(z_mutation_)가 잠그는 것과 같은 것을 같은 차례로 잠근다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(ARRAY(SELECT l.batch_id FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item UNION SELECT x.batch_id FROM public.po_exclusions x WHERE x.seller_id=s AND x.order_item_id=item)) ORDER BY p.id FOR UPDATE;
 IF line IS NOT NULL THEN
  -- 끝난 줄의 배정은 옮겨도 된다. 줄을 끝낼 때 이미 봤다.
  IF TG_TABLE_NAME='po_assignments' AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.id=line AND l.ended_at IS NOT NULL) THEN RETURN NULL; END IF;
  IF public.so_send_result_open(s,line) THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 취소는 상품주문의 모든 이행을 본다. 교환 재발송을 보내는 중에 온 취소도 결과를 기다린다. 보류는 그 이행만 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item AND l.ended_at IS NULL AND (TG_TABLE_NAME='claims' OR l.fulfillment_id=NEW.id) AND public.so_send_result_open(s,l.id,was)) THEN
  -- 받은 파일을 전했는지도 답하지 않았으면 그 물음이 먼저다(§23.5). 거부는 같고 글만 다르다.
  IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='claims' THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주를 보류할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_send_result_guard() FROM PUBLIC;
-- 고객 철회(TRN-CAN-17)와 판매처 거부(TRN-CAN-32)는 언제나 지난다.
CREATE TRIGGER zz_send_result AFTER UPDATE ON public.claims FOR EACH ROW WHEN (OLD.cancel_state='감지됨' AND NEW.cancel_state NOT IN ('감지됨','고객철회됨','취소거부됨')) EXECUTE FUNCTION public.so_send_result_guard();
CREATE TRIGGER zz_send_result AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (OLD.state='발주대기' AND NEW.state='발주보류') EXECUTE FUNCTION public.so_send_result_guard();
CREATE TRIGGER zz_send_result AFTER UPDATE ON public.po_lines FOR EACH ROW WHEN (OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL) EXECUTE FUNCTION public.so_send_result_guard();
CREATE TRIGGER zz_send_result AFTER UPDATE ON public.po_assignments FOR EACH ROW WHEN (OLD.line_id IS DISTINCT FROM NEW.line_id OR OLD.batch_id IS DISTINCT FROM NEW.batch_id) EXECUTE FUNCTION public.so_send_result_guard();

-- 직전 본문에서 셋이 다르다. 보내는 중인 차수의 출고 중지 묻기를 받던 예외를 없앴고, 발주를 보낸 뒤의 TRN-CAN-01·02를 거부하고, 종결 시각의 오류 글에 "하루 넘게"를 넣었다.
CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=one;
  ELSE SELECT r.order_item_id INTO item FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id; END IF;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id; one:=NEW.id;
 ELSE item:=NEW.id; END IF;
 -- 품절이나 송장이 들어온 사건은 같은 transaction에서 공급처에 묻기 시작한 취소가 있을 때만 다시 본다. 묻는 쪽의 검사를 먼저 당겨 지났을 수 있다.
 IF answers AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') WHERE c.seller_id=s AND c.order_item_id=item) THEN RETURN NULL; END IF;
 IF ending THEN
  -- 이 시각에서 가림 기한을 센다. 앞날의 시각은 state_events의 CHECK가 막는다. 주문하기 전에 끝날 수 없고, 이른 시각은 받는 사람 정보를 곧바로 지우게 한다. 판매처의 시각은 초나 날짜까지만 오기도 하므로 하루까지는 받는다.
  IF NEW.occurred_at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN RAISE EXCEPTION '이행과 취소의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
  IF NEW.to_state='발송처리완료' THEN RETURN NULL; END IF;
 END IF;
 -- 판매처의 취소는 원 이행과 견준다. 교환 재발송이 도는 중이어도 같다.
 SELECT * INTO f FROM public.so_original_run(s,item);
 -- 이 transaction에서 원 이행이 이행중단이 됐으면 그 사건.
 SELECT * INTO stop FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id();

 IF answers OR t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') THEN
  -- 공급처에 묻는 것은 지금 보내는 이행이다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  -- 품절이거나 송장을 받은 뒤면 묻지 않는다. 이 transaction에 들어올 때(began)와 끝날 때(reached)를 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다.
  -- 들어올 때는 아니었고 출고 중지를 요청한 답으로 바뀐 것(asked)은 묻기와 답을 한 번에 저장한 것이라 받는다.
  SELECT (array_agg(e.from_state ORDER BY e.aggregate_version))[1],max(e.from_state) FILTER (WHERE e.to_state='이행중단'),bool_or(e.from_state='출고중지요청') INTO began,reached,asked
   FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.transaction_id=pg_current_xact_id();
  reached:=coalesce(reached,CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END); began:=coalesce(began,reached);
  IF began=ANY(late) OR reached=ANY(late) AND asked IS NOT TRUE THEN
   IF '공급사불가' IN (began,reached) THEN RAISE EXCEPTION '품절로 답한 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '송장을 받은 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
  IF answers THEN RETURN NULL; END IF;
  -- 보내는 중이어도 같다. 보낸 것이 확인되면 이행이 발주전송됨이 된 뒤에 묻는다(TRN-CAN-46). 보내기의 결과를 기다리는 동안은 so_send_result_guard가 먼저 막는다.
  IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN
   IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '발주를 보내기 전에는 출고 중지를 확인하지 않음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-01','TRN-CAN-02') THEN
  -- 발주를 보내기 전의 길이다. 이력이 아니라 이행의 지금 상태를 본다. 대체 공급처를 정해 발주대기로 돌아온 주문은 지난다.
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 지금처럼 지난다(T277-253이 정한다).
  -- 원 이행을 이 transaction에서 끝냈으면 그 직전 상태가 지금 상태다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  reached:=CASE WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;
  IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN RAISE EXCEPTION '발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF (f.state='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF (stop.transition_id='TRN-ORD-19' AND stop.occurred_at=NEW.occurred_at) IS NOT TRUE THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-42' THEN
  -- 발송으로 끝난 뒤 가린 주문도 같다. 수취인가림의 앞 상태는 두 종결 시각이 말한다. 둘 가운데 하나만 있고 그 사건과 같아야 한다(so_terminal_integrity).
  IF (f.state IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료') OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL OR stop.transition_id IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44')) IS NOT TRUE THEN RAISE EXCEPTION '송장을 받은 주문만 바로 출고됨으로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN
  IF (f.stopped_at IS NULL) IS NOT TRUE THEN RAISE EXCEPTION '취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-22' THEN
  IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0 THEN RAISE EXCEPTION '이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음' USING ERRCODE='23514'; END IF;
  -- 가림 기한은 이 표시부터 센다. 출고됨이 되기 전의 시각이면 기한이 짧아진다.
  IF NEW.occurred_at<(SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.to_state='출고됨') THEN RAISE EXCEPTION '반송 처리 표시는 출고됨보다 이를 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-43','TRN-CAN-44') THEN
  IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44') THEN
  -- 반송 처리까지 한 transaction에 표시했으면 출고후취소확인이다.
  IF NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id='TRN-CAN-22' WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고후취소확인')
   AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-18' THEN
  PERFORM public.so_replacement_supplier_check(s,NEW.fulfillment_id);
 END IF;
 -- 이행중단으로 끝난 주문에서 감지됨을 떠나는 길은 TRN-CAN-43뿐이다. 그 이행중단과 함께 저장하는 취소는 여기서 빼고 아래가 본다.
 IF leaves AND f.stopped_at IS NOT NULL AND stop.id IS NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리' USING ERRCODE='23514'; END IF;

 IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN RETURN NULL; END IF;
 -- 끝난 주문에 앞의 취소가 열려 있으면(반송 처리 전, 확인 필요) 새로 열지 않고 그 기록에 잇는다.
 IF f.stopped_at IS NOT NULL AND (TG_TABLE_NAME='claims' OR t IN ('TRN-CAN-43','TRN-CAN-44')) AND (SELECT count(*) FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR c.id=one))>1 THEN
  RAISE EXCEPTION '앞의 취소가 열려 있으면 그 기록에 이어야 함' USING ERRCODE='23514'; END IF;
 -- 이행중단과 함께 남을 수 있는 열린 취소는 반송 처리를 기다리는 출고됨뿐이다. 감지됨이 남으면 끝난 뒤에 읽힌 취소와 가를 수 없다.
 IF stop.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '이행중단과 함께 처리하지 않은 취소가 남음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND e.transition_id='TRN-ORD-18' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '열린 취소 요청이 있으면 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 -- 송장반영중은 결과를 확인한 뒤에, 발송처리완료는 그대로 둔다. 결과를 저장하는 쪽은 막지 않는다.
 IF f.state IN ('송장수령','송장오류','반영확인필요') AND NOT run_event THEN
  SELECT i.cancel_confirmed_at INTO confirmed FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
  IF confirmed IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '취소 완료를 확인한 주문은 이행중단과 함께 저장' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;

-- 직전 본문에 상품주문 행의 잠금만 더했다.
CREATE OR REPLACE FUNCTION public.so_claim_round_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE before_state text; BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '클레임의 판매처 번호·상품주문·종류·회차 변경 금지' USING ERRCODE='23514'; END IF;
 -- 상품주문 행을 직접 잠근 뒤에 읽는다. 앞 회차를 닫는 쪽도 같은 행을 잠가야 끝나므로, 여기서 읽은 상태는 commit까지 바뀌지 않는다. 먼저 도는 trigger의 이름 순서에 기대지 않는다.
 -- 앞 회차 줄은 잠그지 않는다. 닫는 UPDATE는 클레임 줄을 먼저 잡고 상품주문을 기다리므로 서로 기다리게 된다(40P01).
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id FOR UPDATE;
 SELECT c.cancel_state INTO before_state FROM public.claims c WHERE c.seller_id=NEW.seller_id AND c.sales_source_id=NEW.sales_source_id AND c.external_claim_key=NEW.external_claim_key
  AND c.order_item_id=NEW.order_item_id AND c.kind=NEW.kind AND c.claim_round=NEW.claim_round-1;
 IF before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨') THEN RAISE EXCEPTION '같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 이 판은 저장을 더 거부할 뿐이라 이 판에서 저장된 자료는 모두 직전 판에서도 저장할 수 있다. 자료가 있어도 되돌린다.
LOCK TABLE public.order_items,public.claims,public.fulfillment_runs,public.po_lines,public.po_assignments IN SHARE ROW EXCLUSIVE MODE;
DROP TRIGGER zz_send_result ON public.claims;
DROP TRIGGER zz_send_result ON public.fulfillment_runs;
DROP TRIGGER zz_send_result ON public.po_lines;
DROP TRIGGER zz_send_result ON public.po_assignments;
DROP FUNCTION public.so_send_result_guard();
DROP FUNCTION public.so_send_result_open(uuid,uuid,text);
DROP FUNCTION public.so_handoff_unanswered(uuid,uuid);

-- 직전 본문 그대로다.
CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; batch uuid; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=one;
  ELSE SELECT r.order_item_id INTO item FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id; END IF;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id; one:=NEW.id;
 ELSE item:=NEW.id; END IF;
 -- 품절이나 송장이 들어온 사건은 같은 transaction에서 공급처에 묻기 시작한 취소가 있을 때만 다시 본다. 묻는 쪽의 검사를 먼저 당겨 지났을 수 있다.
 IF answers AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') WHERE c.seller_id=s AND c.order_item_id=item) THEN RETURN NULL; END IF;
 IF ending THEN
  -- 이 시각에서 가림 기한을 센다. 앞날의 시각은 state_events의 CHECK가 막는다. 주문하기 전에 끝날 수 없고, 이른 시각은 받는 사람 정보를 곧바로 지우게 한다. 판매처의 시각은 초나 날짜까지만 오기도 하므로 하루까지는 받는다.
  IF NEW.occurred_at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN RAISE EXCEPTION '이행과 취소의 종결 시각은 주문한 때보다 이를 수 없음' USING ERRCODE='23514'; END IF;
  IF NEW.to_state='발송처리완료' THEN RETURN NULL; END IF;
 END IF;
 -- 판매처의 취소는 원 이행과 견준다. 교환 재발송이 도는 중이어도 같다.
 SELECT * INTO f FROM public.so_original_run(s,item);
 -- 이 transaction에서 원 이행이 이행중단이 됐으면 그 사건.
 SELECT * INTO stop FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id();

 IF answers OR t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') THEN
  -- 공급처에 묻는 것은 지금 보내는 이행이다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  -- 품절이거나 송장을 받은 뒤면 묻지 않는다. 이 transaction에 들어올 때(began)와 끝날 때(reached)를 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다.
  -- 들어올 때는 아니었고 출고 중지를 요청한 답으로 바뀐 것(asked)은 묻기와 답을 한 번에 저장한 것이라 받는다.
  SELECT (array_agg(e.from_state ORDER BY e.aggregate_version))[1],max(e.from_state) FILTER (WHERE e.to_state='이행중단'),bool_or(e.from_state='출고중지요청') INTO began,reached,asked
   FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.transaction_id=pg_current_xact_id();
  reached:=coalesce(reached,CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END); began:=coalesce(began,reached);
  IF began=ANY(late) OR reached=ANY(late) AND asked IS NOT TRUE THEN
   IF '공급사불가' IN (began,reached) THEN RAISE EXCEPTION '품절로 답한 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '송장을 받은 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
  IF answers THEN RETURN NULL; END IF;
  IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN
  -- 전송중처럼 이미 나갔을 수 있는 차수는 전과 같이 받는다. 보내는 중에는 저장만 한다는 답(R379, TRN-CAN-46)은 T277-256이 넣는다(DB.md §29.13).
  SELECT a.batch_id INTO batch FROM public.po_assignments a WHERE a.seller_id=s AND a.order_item_id=item AND a.fulfillment_id=shipping.id;
  IF batch IS NULL OR NOT public.so_batch_maybe_sent(s,batch,item,'infinity') THEN RAISE EXCEPTION '발주를 보내기 전에는 출고 중지를 확인하지 않음' USING ERRCODE='23514'; END IF;
  END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF (f.state='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF (stop.transition_id='TRN-ORD-19' AND stop.occurred_at=NEW.occurred_at) IS NOT TRUE THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-42' THEN
  -- 발송으로 끝난 뒤 가린 주문도 같다. 수취인가림의 앞 상태는 두 종결 시각이 말한다. 둘 가운데 하나만 있고 그 사건과 같아야 한다(so_terminal_integrity).
  IF (f.state IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료') OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL OR stop.transition_id IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44')) IS NOT TRUE THEN RAISE EXCEPTION '송장을 받은 주문만 바로 출고됨으로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN
  IF (f.stopped_at IS NULL) IS NOT TRUE THEN RAISE EXCEPTION '취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-22' THEN
  IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0 THEN RAISE EXCEPTION '이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음' USING ERRCODE='23514'; END IF;
  -- 가림 기한은 이 표시부터 센다. 출고됨이 되기 전의 시각이면 기한이 짧아진다.
  IF NEW.occurred_at<(SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.to_state='출고됨') THEN RAISE EXCEPTION '반송 처리 표시는 출고됨보다 이를 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-43','TRN-CAN-44') THEN
  IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44') THEN
  -- 반송 처리까지 한 transaction에 표시했으면 출고후취소확인이다.
  IF NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id='TRN-CAN-22' WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고후취소확인')
   AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-18' THEN
  PERFORM public.so_replacement_supplier_check(s,NEW.fulfillment_id);
 END IF;
 -- 이행중단으로 끝난 주문에서 감지됨을 떠나는 길은 TRN-CAN-43뿐이다. 그 이행중단과 함께 저장하는 취소는 여기서 빼고 아래가 본다.
 IF leaves AND f.stopped_at IS NOT NULL AND stop.id IS NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리' USING ERRCODE='23514'; END IF;

 IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN RETURN NULL; END IF;
 -- 끝난 주문에 앞의 취소가 열려 있으면(반송 처리 전, 확인 필요) 새로 열지 않고 그 기록에 잇는다.
 IF f.stopped_at IS NOT NULL AND (TG_TABLE_NAME='claims' OR t IN ('TRN-CAN-43','TRN-CAN-44')) AND (SELECT count(*) FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR c.id=one))>1 THEN
  RAISE EXCEPTION '앞의 취소가 열려 있으면 그 기록에 이어야 함' USING ERRCODE='23514'; END IF;
 -- 이행중단과 함께 남을 수 있는 열린 취소는 반송 처리를 기다리는 출고됨뿐이다. 감지됨이 남으면 끝난 뒤에 읽힌 취소와 가를 수 없다.
 IF stop.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '이행중단과 함께 처리하지 않은 취소가 남음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND e.transition_id='TRN-ORD-18' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '열린 취소 요청이 있으면 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 -- 송장반영중은 결과를 확인한 뒤에, 발송처리완료는 그대로 둔다. 결과를 저장하는 쪽은 막지 않는다.
 IF f.state IN ('송장수령','송장오류','반영확인필요') AND NOT run_event THEN
  SELECT i.cancel_confirmed_at INTO confirmed FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
  IF confirmed IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '취소 완료를 확인한 주문은 이행중단과 함께 저장' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_claim_round_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE before_state text; BEGIN
 IF TG_OP='UPDATE' THEN RAISE EXCEPTION '클레임의 판매처 번호·상품주문·종류·회차 변경 금지' USING ERRCODE='23514'; END IF;
 -- 이름이 앞서 먼저 도는 aa_claim_retention_lock의 상품주문 행 잠금(FOR UPDATE)에 기댄다. 앞 회차를 닫는 쪽도 같은 행을 잠가야 끝나므로, 여기서 읽은 상태는 commit까지 바뀌지 않는다.
 -- 앞 회차 줄은 잠그지 않는다. 닫는 UPDATE는 클레임 줄을 먼저 잡고 상품주문을 기다리므로 서로 기다리게 된다(40P01).
 SELECT c.cancel_state INTO before_state FROM public.claims c WHERE c.seller_id=NEW.seller_id AND c.sales_source_id=NEW.sales_source_id AND c.external_claim_key=NEW.external_claim_key
  AND c.order_item_id=NEW.order_item_id AND c.kind=NEW.kind AND c.claim_round=NEW.claim_round-1;
 IF before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨') THEN RAISE EXCEPTION '같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
