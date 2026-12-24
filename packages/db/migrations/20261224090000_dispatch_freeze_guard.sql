-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-176: 확정 없는 전송중, 확정한 차수의 줄 옮기기, 취소된 차수에 남는 주문을 막는다. 의미는 DB.md §23.7·§24.4, 적용은 §24.11.
-- 차수를 먼저 잠근다. 이 잠금을 얻으면 줄과 배정을 쓰던 transaction도 모두 끝난 뒤다.
LOCK TABLE public.purchase_orders IN ACCESS EXCLUSIVE MODE;

-- 1. 이미 저장된 행. 고치지 않는다. 확정 시각은 지어낼 수 없으므로 멈추고, 취소된 차수에 남은 것은 옮겨 풀 수 있으므로 건수만 알린다.
DO $$ DECLARE sending bigint; lines bigint; assigned bigint; BEGIN
 SELECT count(*) INTO sending FROM public.purchase_orders WHERE state='전송중' AND frozen_at IS NULL;
 IF sending>0 THEN RAISE EXCEPTION 'T277-176: 발송 확정 없이 전송중인 차수 %건. DB.md §24.11의 조회로 확인한 뒤 다시 적용',sending USING ERRCODE='55000'; END IF;
 SELECT count(*) INTO lines FROM public.purchase_orders p CROSS JOIN LATERAL unnest(public.so_handoff_open_items(p.seller_id,p.id)) WHERE p.state='취소됨';
 SELECT count(*) INTO assigned FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id WHERE p.state='취소됨';
 IF lines+assigned>0 THEN RAISE WARNING 'T277-176: 취소된 차수에 남은 주문 %건, 배정 %건. DB.md §24.11',lines,assigned; END IF;
END $$;

-- 2. 전송중이면 발송 확정이 있다. 채운 frozen_at은 so_snapshot_immutable이 비우지 못하게 한다.
ALTER TABLE public.purchase_orders ADD CONSTRAINT purchase_orders_sending_frozen CHECK (state<>'전송중' OR frozen_at IS NOT NULL);

-- 3. 줄과 배정. 직전 판에 취소된 차수와 떠나는 차수의 검사만 더한다. 새 잠금은 없다.
CREATE OR REPLACE FUNCTION public.so_self_list_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; frozen timestamptz; into_state text; BEGIN
 -- 확정한 자체 출고 차수에서 무엇이 나갔는지는 제외 기록과 줄 종료 시각으로 읽는다. 뒤에 고치면 그 기록이 바뀐다.
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
  s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id];
 ELSIF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id];
 ELSE s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; END IF;
 -- 줄과 제외 기록이 차수보다 먼저 들어오면 어느 차수의 것인지 모르는 채 전이와 확정 검사를 지난다. FK는 commit 때에야 본다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '줄과 제외 기록을 넣을 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 END IF;
 -- 자체 출고만이 아니라 모든 차수에서 본다. z_mutation_propagate가 두 차수를 이미 잠가 확정·닫기와 서로 기다린다(DB.md §23.7).
 IF TG_TABLE_NAME='po_lines' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
  IF into_state='취소됨' THEN RAISE EXCEPTION '취소된 차수에 발주 줄을 넣을 수 없음' USING ERRCODE='23514'; END IF;
  -- 옮겨 갈 차수의 확정은 so_freeze_guard가 막는다. 여기서는 떠나는 차수를 본다.
  IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.frozen_at IS NOT NULL) THEN
   RAISE EXCEPTION '전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- 줄에서는 종료 시각만 본다. 확정한 차수에 줄을 넣는 것은 so_freeze_guard가 막는다.
 IF TG_TABLE_NAME='po_lines' THEN
  IF TG_OP='INSERT' THEN RETURN NULL; END IF;
  IF NEW.ended_at IS NOT DISTINCT FROM OLD.ended_at THEN RETURN NULL; END IF;
 END IF;
 -- 제외와 줄 종료도 z_mutation_propagate가 차수를 잠근 뒤에 본다. 발송 확정과 서로 기다린다.
 SELECT max(p.frozen_at) INTO frozen FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self';
 IF frozen IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='po_exclusions' THEN RAISE EXCEPTION '확정한 자체 출고 차수의 제외 기록 변경 금지' USING ERRCODE='23514'; END IF;
 IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION '확정한 자체 출고 차수의 끝난 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.ended_at<=frozen THEN RAISE EXCEPTION '확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_assignment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; runs uuid[]; into_state text; BEGIN
 IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id]; runs:=ARRAY[NEW.fulfillment_id];
 ELSIF TG_OP='DELETE' THEN s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id]; runs:=ARRAY[OLD.fulfillment_id];
 ELSE
  IF ROW(NEW.seller_id,NEW.order_item_id,NEW.batch_id,NEW.fulfillment_id,NEW.line_id) IS NOT DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id,OLD.batch_id,OLD.fulfillment_id,OLD.line_id) THEN RETURN NULL; END IF;
  s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; runs:=ARRAY[OLD.fulfillment_id,NEW.fulfillment_id];
 END IF;
 -- FK는 commit 때 본다. 아직 없는 차수로 먼저 옮기면 자체 출고인지 모르는 채 지나가고, 그 뒤 같은 id로 자체 출고 차수가 생긴다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '배정할 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  -- 자체 출고만이 아니라 모든 차수에서 본다. 취소된 차수에 배정이 남으면 그 주문은 다른 차수에 넣지 못한다(DB.md §23.7).
  IF into_state='취소됨' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
   RAISE EXCEPTION '취소된 차수에 배정을 넣을 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- z_mutation_propagate가 상품주문을 잠근 뒤에 돈다. 같은 주문의 이행 전이와 서로 기다린다.
 IF NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self') THEN RETURN NULL; END IF;
 -- 출고가 진행 중이 아닌 상태의 목록이다. 상태가 새로 생기면 여기에 넣기 전까지 거부한다.
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=ANY(runs)
   AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')) THEN
  RAISE EXCEPTION '출고가 진행 중인 주문의 자체 출고 배정 변경 금지' USING ERRCODE='23514'; END IF;
 -- 공급사에 출고 중지를 묻는 중이면 답이 오기 전에 자체 출고로 옮기지 않는다. 옮긴 뒤에는 그 물음이 갈 곳이 없다.
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.claims c ON c.seller_id=p.seller_id AND c.order_item_id=NEW.order_item_id AND c.cancel_state IN ('출고확인중','판매자전달대기')
   WHERE p.seller_id=s AND p.id=NEW.batch_id AND p.channel_snapshot='self') THEN
  RAISE EXCEPTION '공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지' USING ERRCODE='23514'; END IF;
 -- 차수가 출고할 목록이 됐는데 주문은 아직 오르지 않은 틈이다. 여기서 옮기면 한 주문이 두 곳에서 나갈 수 있다.
 -- 목록에 오른 적이 있으면(공급사불가를 거쳐 발주대기로 돌아온 대체 공급처) 옮긴다. 앞뒤는 앱이 적는 사건 시각이 아니라 저장된 차례로 본다.
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.fulfillment_runs f ON f.seller_id=p.seller_id AND f.id=OLD.fulfillment_id JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.id=OLD.line_id
   WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.channel_snapshot='self' AND p.state='확인완료' AND f.state IN ('발주대기','발주보류') AND l.ended_at IS NULL AND public.so_self_line_kept(s,OLD.line_id)
    AND NOT EXISTS(SELECT 1 FROM public.state_events b JOIN public.state_events e ON e.seller_id=b.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-37'
     WHERE b.seller_id=s AND b.batch_id=p.id AND b.transition_id='TRN-PO-30' AND (e.transaction_id=b.transaction_id OR e.recorded_at>=b.recorded_at))) THEN
  RAISE EXCEPTION '출고할 목록이 된 주문의 배정 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

-- 4. 판매자가 닫은 차수에는 남은 줄과 배정이 없다. TRN-PO-35·36과 같은 지연 검사이고 미루면 commit 때의 모습으로 본다.
CREATE FUNCTION public.so_closed_batch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 그 사이에 줄과 배정이 들어온다. 이미 취소된 차수에서만 세야 그 뒤의 넣기를 위 두 함수가 막는다.
 IF (SELECT p.state FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id) IS DISTINCT FROM '취소됨' THEN
  RAISE EXCEPTION '차수를 닫은 사건은 취소됨으로 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 IF cardinality(public.so_handoff_open_items(NEW.seller_id,NEW.batch_id))>0 THEN
  RAISE EXCEPTION '남은 발주 줄이 있는 차수는 취소할 수 없음' USING ERRCODE='23514'; END IF;
 -- 확정할 때 제외한 주문은 남은 줄이 아니지만 배정은 남아 있을 수 있다.
 IF EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=NEW.seller_id AND a.batch_id=NEW.batch_id) THEN
  RAISE EXCEPTION '배정이 남은 차수는 취소할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_closed_batch_guard() FROM PUBLIC;
-- 이름 순서로 handoff_event 뒤에 돈다. 행위자와 받은 파일의 거부가 먼저 나온다.
CREATE CONSTRAINT TRIGGER handoff_left_empty AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-PO-05','TRN-PO-38','TRN-PO-39')) EXECUTE FUNCTION public.so_closed_batch_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.purchase_orders IN ACCESS EXCLUSIVE MODE;
-- 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. 막을 자료가 없다(DB.md §24.11).
DROP TRIGGER handoff_left_empty ON public.state_events;
DROP FUNCTION public.so_closed_batch_guard();
ALTER TABLE public.purchase_orders DROP CONSTRAINT purchase_orders_sending_frozen;
CREATE OR REPLACE FUNCTION public.so_self_list_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; frozen timestamptz; BEGIN
 -- 확정한 자체 출고 차수에서 무엇이 나갔는지는 제외 기록과 줄 종료 시각으로 읽는다. 뒤에 고치면 그 기록이 바뀐다.
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
  s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id];
 ELSIF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id];
 ELSE s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; END IF;
 -- 줄과 제외 기록이 차수보다 먼저 들어오면 어느 차수의 것인지 모르는 채 전이와 확정 검사를 지난다. FK는 commit 때에야 본다.
 IF TG_OP<>'DELETE' AND NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id) THEN
  RAISE EXCEPTION '줄과 제외 기록을 넣을 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 -- 줄에서는 종료 시각만 본다. 확정한 차수에 줄을 넣는 것은 so_freeze_guard가 막는다.
 IF TG_TABLE_NAME='po_lines' THEN
  IF TG_OP='INSERT' THEN RETURN NULL; END IF;
  IF NEW.ended_at IS NOT DISTINCT FROM OLD.ended_at THEN RETURN NULL; END IF;
 END IF;
 -- 제외와 줄 종료도 z_mutation_propagate가 차수를 잠근 뒤에 본다. 발송 확정과 서로 기다린다.
 SELECT max(p.frozen_at) INTO frozen FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self';
 IF frozen IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='po_exclusions' THEN RAISE EXCEPTION '확정한 자체 출고 차수의 제외 기록 변경 금지' USING ERRCODE='23514'; END IF;
 IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION '확정한 자체 출고 차수의 끝난 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.ended_at<=frozen THEN RAISE EXCEPTION '확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_assignment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; runs uuid[]; BEGIN
 IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id]; runs:=ARRAY[NEW.fulfillment_id];
 ELSIF TG_OP='DELETE' THEN s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id]; runs:=ARRAY[OLD.fulfillment_id];
 ELSE
  IF ROW(NEW.seller_id,NEW.order_item_id,NEW.batch_id,NEW.fulfillment_id,NEW.line_id) IS NOT DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id,OLD.batch_id,OLD.fulfillment_id,OLD.line_id) THEN RETURN NULL; END IF;
  s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; runs:=ARRAY[OLD.fulfillment_id,NEW.fulfillment_id];
 END IF;
 -- FK는 commit 때 본다. 아직 없는 차수로 먼저 옮기면 자체 출고인지 모르는 채 지나가고, 그 뒤 같은 id로 자체 출고 차수가 생긴다.
 IF TG_OP<>'DELETE' AND NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id) THEN
  RAISE EXCEPTION '배정할 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 -- z_mutation_propagate가 상품주문을 잠근 뒤에 돈다. 같은 주문의 이행 전이와 서로 기다린다.
 IF NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self') THEN RETURN NULL; END IF;
 -- 출고가 진행 중이 아닌 상태의 목록이다. 상태가 새로 생기면 여기에 넣기 전까지 거부한다.
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=ANY(runs)
   AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')) THEN
  RAISE EXCEPTION '출고가 진행 중인 주문의 자체 출고 배정 변경 금지' USING ERRCODE='23514'; END IF;
 -- 공급사에 출고 중지를 묻는 중이면 답이 오기 전에 자체 출고로 옮기지 않는다. 옮긴 뒤에는 그 물음이 갈 곳이 없다.
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.claims c ON c.seller_id=p.seller_id AND c.order_item_id=NEW.order_item_id AND c.cancel_state IN ('출고확인중','판매자전달대기')
   WHERE p.seller_id=s AND p.id=NEW.batch_id AND p.channel_snapshot='self') THEN
  RAISE EXCEPTION '공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지' USING ERRCODE='23514'; END IF;
 -- 차수가 출고할 목록이 됐는데 주문은 아직 오르지 않은 틈이다. 여기서 옮기면 한 주문이 두 곳에서 나갈 수 있다.
 -- 목록에 오른 적이 있으면(공급사불가를 거쳐 발주대기로 돌아온 대체 공급처) 옮긴다. 앞뒤는 앱이 적는 사건 시각이 아니라 저장된 차례로 본다.
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.fulfillment_runs f ON f.seller_id=p.seller_id AND f.id=OLD.fulfillment_id JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.id=OLD.line_id
   WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.channel_snapshot='self' AND p.state='확인완료' AND f.state IN ('발주대기','발주보류') AND l.ended_at IS NULL AND public.so_self_line_kept(s,OLD.line_id)
    AND NOT EXISTS(SELECT 1 FROM public.state_events b JOIN public.state_events e ON e.seller_id=b.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-37'
     WHERE b.seller_id=s AND b.batch_id=p.id AND b.transition_id='TRN-PO-30' AND (e.transaction_id=b.transaction_id OR e.recorded_at>=b.recorded_at))) THEN
  RAISE EXCEPTION '출고할 목록이 된 주문의 배정 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
