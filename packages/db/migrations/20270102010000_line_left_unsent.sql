-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-295: 보내기 전에 발주서에서 뺀 주문을 나머지가 나간 뒤에도 다른 공급처로 옮긴다. 근거는 줄을 끝내는 순간 DB가 적는다(DB.md §27.6.1). 있던 줄은 NULL(모름)이고 전처럼 막는다.
ALTER TABLE public.po_lines ADD COLUMN left_unsent boolean;
COMMENT ON COLUMN public.po_lines.left_unsent IS '줄을 끝낼 때 그 주문이 아직 나갔을 수 없었는가. DB만 적는다. 거짓은 나갔을 수 있었음, NULL은 모름이고 판정은 같다. DB.md §27.6.1';

CREATE FUNCTION public.so_line_left_unsent() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE p public.purchase_orders; BEGIN
 -- 앱이 적은 값은 쓰지 않는다. 끝난 채로 넣은 줄은 언제 빠졌는지 모르고, 이미 끝난 줄은 끝낼 때의 값을 지킨다.
 IF TG_OP='INSERT' THEN NEW.left_unsent:=NULL; RETURN NEW; END IF;
 NEW.left_unsent:=OLD.left_unsent;
 IF OLD.ended_at IS NOT NULL OR NEW.ended_at IS NULL THEN RETURN NEW; END IF;
 -- 보내기를 시작하거나 결과를 적거나 파일을 받는 쪽은 차수 행을 고치므로 여기서 기다린다. po_line_freeze가 먼저 잡는 잠금과 같다.
 SELECT * INTO p FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id FOR SHARE;
 NEW.left_unsent:=
  -- 상태를 바꾼 사건이 하나라도 아직 적히지 않았으면 그사이 무엇이 있었는지 모른다. 판은 0에서 시작해 상태를 바꿀 때마다 1씩 오르고 판마다 사건이 하나라서, 지금 판까지의 사건 수가 판과 같아야 빠진 것이 없다.
  -- 앞의 세 상태는 보내기 전이고, 보낸 뒤에 돌아오는 전이가 없어 사건을 묻지 않는다.
  (p.state IN ('차수열림','전송전확인','검토대기') OR p.state IN ('전달실패','취소됨') AND p.state=(SELECT e.to_state FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id ORDER BY e.aggregate_version DESC LIMIT 1)
   AND p.version=(SELECT count(*) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.aggregate_version<=p.version))
  AND NOT public.so_batch_maybe_sent(NEW.seller_id,NEW.batch_id,NEW.order_item_id,'infinity')
  -- 이 주문이 든 파일을 받은 적이 있으면 대체된 판이어도 참이 아니다. TRN-PO-39와 같다. 든 주문을 모르는 판은 든 것으로 본다.
  AND NOT EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=NEW.seller_id AND h.batch_id=NEW.batch_id
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=NEW.order_item_id)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)))
  -- 받았는지 모르는 실패가 한 번이라도 있었으면 그 뒤에 확실히 실패했어도 참이 아니다.
  AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state='전달실패' AND e.from_state<>'전달실패'
   AND (e.transition_id='TRN-PO-07' AND e.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE);
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.so_line_left_unsent() FROM PUBLIC;

-- 이름은 po_line_freeze보다 뒤여야 한다. 앞이면 확정한 차수의 줄을 끝낼 때 이 열이 목록을 고친 것으로 보여 거부된다.
CREATE TRIGGER po_line_left_unsent BEFORE INSERT OR UPDATE ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_line_left_unsent();

CREATE OR REPLACE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   -- 끝난 시각(ended_at)은 앱이 적는 값이라 믿지 않는다. 앞선 transaction에서 옮기거나 연결을 푼 사건이 저장됐다면 그때는 이미 빠진 줄이다. 그런 사건이 없으면 지금까지의 일을 모두 본다.
   -- 그 transaction에서 이 이행의 마지막 사건만 근거다. commit 때 남은 줄은 이행의 공급처와 같아야 하므로, 떠난 채로 끝났을 때만 옛 줄이 빠졌다고 할 수 있다.
   -- 공급처가 같은 연결 변경은 그 줄이 남았을 수도 있어, 뒤이어 만든 새 줄이 있을 때만 근거로 본다.
   -- 사건이 없어도 차수가 움직이기 전(첫 사건 앞)에 끝난 줄은 그때 빠진 것이다. 이 시각은 so_line_end_time이 지킨다.
   CROSS JOIN LATERAL (SELECT coalesce(min(greatest(e.recorded_at,n.t)),(SELECT CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id),'infinity') t FROM public.state_events e
     LEFT JOIN LATERAL (SELECT min(m.created_at) t FROM public.po_lines m WHERE m.seller_id=p_seller AND m.fulfillment_id=p_run AND m.created_at>l.created_at AND m.created_at<transaction_timestamp()) n
      ON e.transition_id IN ('TRN-ORD-46','TRN-ORD-47') AND (e.switch_snapshot#>>'{to,supplier_id}')::uuid=l.supplier_id
     WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id<>pg_current_xact_id() AND e.recorded_at>l.created_at AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')
      AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e.switch_snapshot#>>'{to,supplier_id}')::uuid<>l.supplier_id OR n.t IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)) gone
   WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NOT NULL
    AND (p.state='전송전확인' AND gone.t='infinity' OR public.so_batch_maybe_sent(p_seller,p.id,l.order_item_id,gone.t))
    -- 품절로 돌아온 주문(TRN-ORD-18)은 옛 차수에서 나가지 않는 것이 정해졌다. 대체 공급처의 줄에는 쓰지 않는다: 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄이다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
      WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at)
    -- 취소로 뺀 주문은 뺄 때 아직 나갔을 수 없던 차수일 때만 봐준다. 보내는 중에 뺀 주문은 위의 검사를 그대로 받는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events o WHERE o.seller_id=p_seller AND o.fulfillment_id=p_run AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
      AND (public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id)
        OR public.so_handoff_removed_by_exchange(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id))
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    -- 발주하기 전에 판매처의 발송으로 끝난 주문(TRN-ORD-49~52)은 끝날 때까지 나갔을 수 없던 차수를 봐준다. 끝난 이행은 그 뒤의 보내기에 실리지 않는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events d WHERE d.seller_id=p_seller AND d.fulfillment_id=p_run AND d.transition_id IN ('TRN-ORD-49','TRN-ORD-50','TRN-ORD-51','TRN-ORD-52')
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,d.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id)
    -- 줄을 끝낼 때 DB가 아직 나갔을 수 없다고 적은 줄은 나머지가 나간 뒤에도 봐준다(DB.md §27.6.1). 거짓과 NULL(모름)은 똑같이 봐주지 않는다.
    -- 재확인 중인 차수, 이번 저장에서 움직인 차수, 확정한 고정본의 파일을 그대로 올리는 Job이 있는 차수는 그대로 막는다.
    AND NOT (l.left_unsent IS TRUE AND p.state<>'전송전확인'
     AND NOT EXISTS(SELECT 1 FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id AND b.transaction_id=pg_current_xact_id())
     AND NOT EXISTS(SELECT 1 FROM public.job_input_snapshots j WHERE j.seller_id=p_seller AND j.batch_id=l.batch_id AND j.kind='supplier.upload')));
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 쓰는 중인 저장이 새 함수와 옛 표를 섞어 보지 않게 표를 먼저 잠근다. 적힌 근거는 지워지고 다시 올려도 돌아오지 않는다.
DROP TRIGGER po_line_left_unsent ON public.po_lines;
DROP FUNCTION public.so_line_left_unsent();

CREATE OR REPLACE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   -- 끝난 시각(ended_at)은 앱이 적는 값이라 믿지 않는다. 앞선 transaction에서 옮기거나 연결을 푼 사건이 저장됐다면 그때는 이미 빠진 줄이다. 그런 사건이 없으면 지금까지의 일을 모두 본다.
   -- 그 transaction에서 이 이행의 마지막 사건만 근거다. commit 때 남은 줄은 이행의 공급처와 같아야 하므로, 떠난 채로 끝났을 때만 옛 줄이 빠졌다고 할 수 있다.
   -- 공급처가 같은 연결 변경은 그 줄이 남았을 수도 있어, 뒤이어 만든 새 줄이 있을 때만 근거로 본다.
   -- 사건이 없어도 차수가 움직이기 전(첫 사건 앞)에 끝난 줄은 그때 빠진 것이다. 이 시각은 so_line_end_time이 지킨다.
   CROSS JOIN LATERAL (SELECT coalesce(min(greatest(e.recorded_at,n.t)),(SELECT CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id),'infinity') t FROM public.state_events e
     LEFT JOIN LATERAL (SELECT min(m.created_at) t FROM public.po_lines m WHERE m.seller_id=p_seller AND m.fulfillment_id=p_run AND m.created_at>l.created_at AND m.created_at<transaction_timestamp()) n
      ON e.transition_id IN ('TRN-ORD-46','TRN-ORD-47') AND (e.switch_snapshot#>>'{to,supplier_id}')::uuid=l.supplier_id
     WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id<>pg_current_xact_id() AND e.recorded_at>l.created_at AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')
      AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e.switch_snapshot#>>'{to,supplier_id}')::uuid<>l.supplier_id OR n.t IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)) gone
   WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NOT NULL
    AND (p.state='전송전확인' AND gone.t='infinity' OR public.so_batch_maybe_sent(p_seller,p.id,l.order_item_id,gone.t))
    -- 품절로 돌아온 주문(TRN-ORD-18)은 옛 차수에서 나가지 않는 것이 정해졌다. 대체 공급처의 줄에는 쓰지 않는다: 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄이다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
      WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at)
    -- 취소로 뺀 주문은 뺄 때 아직 나갔을 수 없던 차수일 때만 봐준다. 보내는 중에 뺀 주문은 위의 검사를 그대로 받는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events o WHERE o.seller_id=p_seller AND o.fulfillment_id=p_run AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
      AND (public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id)
        OR public.so_handoff_removed_by_exchange(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id))
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    -- 발주하기 전에 판매처의 발송으로 끝난 주문(TRN-ORD-49~52)은 끝날 때까지 나갔을 수 없던 차수를 봐준다. 끝난 이행은 그 뒤의 보내기에 실리지 않는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events d WHERE d.seller_id=p_seller AND d.fulfillment_id=p_run AND d.transition_id IN ('TRN-ORD-49','TRN-ORD-50','TRN-ORD-51','TRN-ORD-52')
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,d.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $$;

ALTER TABLE public.po_lines DROP COLUMN left_unsent;
