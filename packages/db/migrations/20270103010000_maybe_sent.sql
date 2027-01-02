-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-401: 받았는지 모르는 실패가 한 번이라도 있던 차수의 주문은 그 뒤에 확실히 실패해도 다른 공급처로 옮기지 않는다. 차수의 사건을 다 적기 전에는 보류·빼기·취소도 받지 않는다(DB.md §27.6.1·§31.2·§31.3).
-- 함수의 본문만 바꾼다. 표·열·권한과 저장된 행은 그대로다.
CREATE OR REPLACE FUNCTION public.so_batch_maybe_sent(p_seller uuid, p_batch uuid, p_item uuid, p_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN coalesce((SELECT p.delivered_at<=p_at FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch),false)
  OR EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=p_seller AND h.batch_id=p_batch AND (h.superseded_at IS NULL OR h.superseded_at>p_at)
   -- 이 주문을 뺀 새 판은 이 주문과 무관하다. 든 주문을 모르는 판은 든 것으로 본다. 끝난 시각은 앱이 적는 값이라 판을 받은 때와 견주지 않는다.
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=p_item)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)))
  -- 받지 못한 것이 확실한 실패는 TRN-PO-07의 까닭 셋이다. 그때까지 받았는지 모르는 실패가 한 번이라도 있었으면 그 뒤에 확실히 실패했어도 나갔을 수 있다(DB.md §31.2).
  OR coalesce((SELECT e.to_state NOT IN ('차수열림','전송전확인','검토대기','전달실패','취소됨') OR e.to_state IN ('전달실패','취소됨') AND EXISTS(SELECT 1 FROM public.state_events k
     WHERE k.seller_id=p_seller AND k.batch_id=p_batch AND k.to_state='전달실패' AND k.from_state<>'전달실패' AND k.recorded_at<=p_at AND (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE)
    FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p_batch AND e.recorded_at<=p_at ORDER BY e.aggregate_version DESC LIMIT 1),false);
END $$;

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
      -- 취소와 한 저장에서 "아직 안 전했어요"(TRN-PO-33·34)로 대체한 파일은, 취소를 먼저 적었어도 뺄 때 이미 대체된 것으로 본다. 적는 차례에 따라 결과가 갈리지 않는다.
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,greatest(o.recorded_at,(SELECT max(h.superseded_at) FROM public.batch_handoff_files h JOIN public.state_events z ON z.seller_id=h.seller_id AND z.id=h.superseded_event_id
        WHERE h.seller_id=p_seller AND h.batch_id=l.batch_id AND z.transition_id IN ('TRN-PO-33','TRN-PO-34') AND z.transaction_id=o.transaction_id))))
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

CREATE OR REPLACE FUNCTION public.so_line_left_unsent() RETURNS trigger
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
  -- 받았는지 모르는 실패가 한 번이라도 있었는지도 여기서 본다.
  AND NOT public.so_batch_maybe_sent(NEW.seller_id,NEW.batch_id,NEW.order_item_id,'infinity')
  -- 이 주문이 든 파일을 받은 적이 있으면 대체된 판이어도 참이 아니다. TRN-PO-39와 같다. 든 주문을 모르는 판은 든 것으로 본다.
  AND NOT EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=NEW.seller_id AND h.batch_id=NEW.batch_id
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=NEW.order_item_id)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)));
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_send_result_open(p_seller uuid, p_line uuid, p_run_state text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE l public.po_lines; p public.purchase_orders; run_state text; last_state text; sending boolean; unsure boolean:=false; flying constant text[]:=ARRAY['전송중','사람확인대기','판매자발송대기','방확인대기']; BEGIN
 SELECT * INTO l FROM public.po_lines x WHERE x.seller_id=p_seller AND x.id=p_line;
 SELECT * INTO p FROM public.purchase_orders x WHERE x.seller_id=p_seller AND x.id=l.batch_id;
 -- 자체 출고는 보내는 중이 없다. 확정하기 전의 차수는 아직 나가지 않았다.
 IF p.id IS NULL OR p.channel_snapshot='self' OR p.state IN ('차수열림','전송전확인','검토대기') THEN RETURN false; END IF;
 -- p_run_state는 이행을 고친 뒤에 부르는 쪽이 주는 고치기 전의 상태다. 없으면 지금 상태를 읽는다.
 SELECT coalesce(p_run_state,f.state) INTO run_state FROM public.fulfillment_runs f WHERE f.seller_id=p_seller AND f.id=l.fulfillment_id;
 IF run_state IN ('이행중단','발송처리완료','수취인가림') THEN RETURN false; END IF;
 -- 상태를 바꾼 사건이 하나라도 아직 적히지 않았으면 그사이 무엇이 있었는지 모르므로 보내는 중으로 본다. 지금 판까지의 사건 수가 판과 같고 마지막 사건이 지금 상태여야 빠진 것이 없다(so_line_left_unsent와 같은 조건).
 SELECT e.to_state INTO last_state FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id ORDER BY e.aggregate_version DESC LIMIT 1;
 sending:=p.state=ANY(flying) OR p.state IN ('전달실패','취소됨') AND (last_state=p.state
  AND p.version=(SELECT count(*) FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p.id AND e.aggregate_version<=p.version)) IS NOT TRUE;
 -- 받지 못한 것이 확실한 실패는 마지막 TRN-PO-07의 까닭 셋이다(§27.6.1). 여기서는 마지막 실패만 본다: 확실히 실패한 뒤의 취소·보류·빼기는 두 공급처로 나가지 않는다.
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

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 직전 판의 본문 그대로다. 저장된 행은 고치지 않는다.
CREATE OR REPLACE FUNCTION public.so_batch_maybe_sent(p_seller uuid, p_batch uuid, p_item uuid, p_at timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN coalesce((SELECT p.delivered_at<=p_at FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch),false)
  OR EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=p_seller AND h.batch_id=p_batch AND (h.superseded_at IS NULL OR h.superseded_at>p_at)
   -- 이 주문을 뺀 새 판은 이 주문과 무관하다. 든 주문을 모르는 판은 든 것으로 본다. 끝난 시각은 앱이 적는 값이라 판을 받은 때와 견주지 않는다.
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=p_item)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)))
  OR coalesce((SELECT e.to_state NOT IN ('차수열림','전송전확인','검토대기','전달실패','취소됨') OR e.to_state IN ('전달실패','취소됨') AND (SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
     WHERE k.seller_id=p_seller AND k.batch_id=p_batch AND k.to_state='전달실패' AND k.from_state<>'전달실패' AND k.recorded_at<=p_at ORDER BY k.aggregate_version DESC LIMIT 1)
    FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p_batch AND e.recorded_at<=p_at ORDER BY e.aggregate_version DESC LIMIT 1),false);
END $$;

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

CREATE OR REPLACE FUNCTION public.so_line_left_unsent() RETURNS trigger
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

CREATE OR REPLACE FUNCTION public.so_send_result_open(p_seller uuid, p_line uuid, p_run_state text DEFAULT NULL::text) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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
