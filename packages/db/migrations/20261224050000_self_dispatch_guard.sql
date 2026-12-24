-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-159: 자체 출고 차수가 보내기와 공급사 취소 확인으로 새는 길을 막는다. 의미는 DB.md §24.
LOCK TABLE public.claims,public.fulfillment_runs,public.purchase_orders,public.po_lines,public.po_assignments,public.po_exclusions IN SHARE ROW EXCLUSIVE MODE;

-- 1. 발송 확정할 때 남은 줄(DB.md §23.1)인가. 출고할 목록, 취소 요청, 나간 적이 있는지를 모두 이 함수로 본다.
CREATE FUNCTION public.so_self_line_kept(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.id=p_line AND (l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END)
$$;
REVOKE ALL ON FUNCTION public.so_self_line_kept(uuid,uuid) FROM PUBLIC;

-- 2. 자체 출고 구분은 차수를 만들 때 정한다. 직전 판에 이 조건만 더한다.
CREATE OR REPLACE FUNCTION public.so_snapshot_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_TABLE_NAME='ai_claims' THEN
    IF (to_jsonb(NEW)-'ended_at'-'end_reason'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'end_reason'-'updated_at') THEN
      RAISE EXCEPTION 'AI 인수 발급 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='jobs' THEN
    IF OLD.lease_generation=NEW.lease_generation AND OLD.attempt_count=NEW.attempt_count AND OLD.not_after IS NOT NULL AND (NEW.not_after,NEW.recovery_epoch) IS DISTINCT FROM (OLD.not_after,OLD.recovery_epoch) THEN
      RAISE EXCEPTION '현재 Job 인수 상한/복구 세대 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='browser_budget_windows' THEN
    IF (NEW.scope_id,NEW.window_started_at,NEW.window_ends_at) IS DISTINCT FROM (OLD.scope_id,OLD.window_started_at,OLD.window_ends_at) THEN
      RAISE EXCEPTION '진행 창 시작/끝 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='platform_control' THEN
    IF NEW.recovery_epoch<OLD.recovery_epoch THEN RAISE EXCEPTION '복구 세대 감소 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='purchase_orders' THEN
    -- 전송 방식은 차수를 만들 때 정한다. 나머지 값과 달리 발송 확정 전에도 바꾸지 않는다.
    IF NEW.mode_snapshot IS DISTINCT FROM OLD.mode_snapshot THEN
      RAISE EXCEPTION '차수 생성 때 고정한 전송 방식 변경 금지' USING ERRCODE='23514'; END IF;
    -- 자체 출고인지 아닌지도 만들 때 정한다. trade_link와 manual 사이는 전과 같이 발송 확정 전까지 바꿀 수 있다.
    IF (NEW.channel_snapshot='self') IS DISTINCT FROM (OLD.channel_snapshot='self') THEN
      RAISE EXCEPTION '차수에 고정한 자체 출고 구분 변경 금지' USING ERRCODE='23514'; END IF;
    IF OLD.frozen_at IS NOT NULL AND (NEW.supplier_id,NEW.scheduled_at,NEW.channel_snapshot,NEW.mode_snapshot,NEW.template_revision,NEW.frozen_at) IS DISTINCT FROM (OLD.supplier_id,OLD.scheduled_at,OLD.channel_snapshot,OLD.mode_snapshot,OLD.template_revision,OLD.frozen_at) THEN
      RAISE EXCEPTION '발송 확정 차수 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='mapping_rules' THEN
    IF (to_jsonb(NEW)-'retired_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'retired_at'-'updated_at') THEN
      RAISE EXCEPTION '매칭 승인 판 수정 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='shipments' THEN
    IF (to_jsonb(NEW)-'superseded_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at'-'updated_at') THEN
      RAISE EXCEPTION '송장 revision 수정 금지' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
-- 3. 차수, 이행, 취소의 전이
CREATE OR REPLACE FUNCTION public.so_self_dispatch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE pair text; self_batch boolean; listed boolean; item uuid; run uuid; run_state text; line_ended timestamptz; BEGIN
 -- 앞서 도는 z_mutation_propagate가 상품주문, 차수 순서로 이미 잠갔다. 여기서는 새 잠금을 잡지 않는다.
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF NEW.channel_snapshot='self' AND NEW.frozen_at IS DISTINCT FROM OLD.frozen_at
   AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at>NEW.frozen_at) THEN
   -- 확정보다 늦게 끝난 줄은 목록에 오른 것으로 읽힌다. 먼저 끝낸 줄이 그렇게 읽히지 않게 한다. 같은 시각은 먼저 끝난 것이다.
   RAISE EXCEPTION '자체 출고 차수의 확정 시각은 이미 끝난 줄보다 이르지 않아야 함' USING ERRCODE='23514'; END IF;
  IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
  pair:=OLD.state||'→'||NEW.state;
  IF pair='전송전확인→확인완료' AND NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL) THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수만 바로 확인완료' USING ERRCODE='23514'; END IF;
  -- 허용 목록이다. 전이 표에 새 전이가 생겨도 여기에 넣기 전까지 자체 출고 차수에서는 거부한다.
  IF NEW.channel_snapshot='self' AND pair NOT IN ('차수열림→전송전확인','전송전확인→확인완료','전송전확인→취소됨') THEN RAISE EXCEPTION '자체 출고 차수에 없는 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 item:=NEW.order_item_id;
 IF TG_TABLE_NAME='claims' THEN
  pair:=OLD.cancel_state||'→'||NEW.cancel_state;
  IF pair NOT IN ('감지됨→판매자확인필요','감지됨→출고확인중','감지됨→판매자전달대기') THEN RETURN NULL; END IF;
  -- 지금 이행. 살아 있는 이행이 없는 상품주문도 저장될 수 있어 그때는 마지막에 끝난 이행을 본다.
  SELECT f.id,CASE WHEN f.ended_at IS NULL THEN f.state ELSE '끝남' END INTO run,run_state FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item
   ORDER BY f.ended_at DESC NULLS FIRST,f.created_at DESC,f.id LIMIT 1;
 ELSE
  pair:=OLD.state||'→'||NEW.state; run:=NEW.id;
  -- 전이 이름이 아니라 도착 상태로 가른다. 나중에 생기는 전이도 여기를 지난다.
  IF NEW.state NOT IN ('발주전송됨','공급사확인') THEN RETURN NULL; END IF;
 END IF;
 -- 지금 이행이 배정된 차수로 가른다. 공급처의 지금 종류와 지난 차수는 보지 않는다. FK는 commit 때 보므로 줄이 아직 없는 배정도 있다.
 SELECT p.channel_snapshot='self',l.ended_at,CASE WHEN p.channel_snapshot='self' AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN public.so_self_line_kept(a.seller_id,a.line_id) ELSE false END INTO self_batch,line_ended,listed
  FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id LEFT JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id
  WHERE a.seller_id=NEW.seller_id AND a.order_item_id=item AND a.fulfillment_id=run;
 -- 배정이 없으면 이 이행이 들었던 차수를 본다. 자체 출고가 있으면 목록에 오르지 않은 자체 출고 주문이다.
 IF self_batch IS NULL THEN SELECT bool_or(p.channel_snapshot='self') INTO self_batch FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run; END IF;
 IF TG_TABLE_NAME='claims' THEN
  IF pair='감지됨→판매자확인필요' THEN
   IF listed IS NOT TRUE OR run_state NOT IN ('공급사확인','출고중지요청') THEN RAISE EXCEPTION '출고할 목록에 오른 자체 출고 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  ELSIF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 공급사 출고 중지 확인 금지' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state='발주전송됨' THEN
  IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF (self_batch OR pair IN ('발주대기→공급사확인','출고중지요청→공급사확인','출고중지됨→공급사확인')) AND listed IS NOT TRUE THEN RAISE EXCEPTION '출고할 목록이 된 자체 출고 차수의 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  -- 처음 목록에 오를 때는 줄이 지금도 살아 있어야 한다. 이미 오른 주문의 되돌림에는 요구하지 않는다.
  IF pair='발주대기→공급사확인' AND line_ended IS NOT NULL THEN RAISE EXCEPTION '끝난 줄의 주문은 출고할 목록에 올릴 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER z_self_dispatch AFTER UPDATE ON public.purchase_orders FOR EACH ROW
 WHEN (OLD.state IS DISTINCT FROM NEW.state OR (NEW.channel_snapshot='self' AND OLD.frozen_at IS DISTINCT FROM NEW.frozen_at))
 EXECUTE FUNCTION public.so_self_dispatch_guard();

-- 4. 배정을 옮겨 판정을 바꾸는 길
CREATE FUNCTION public.so_self_assignment_guard() RETURNS trigger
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
REVOKE ALL ON FUNCTION public.so_self_assignment_guard() FROM PUBLIC;
CREATE TRIGGER z_self_dispatch AFTER INSERT OR UPDATE OR DELETE ON public.po_assignments FOR EACH ROW EXECUTE FUNCTION public.so_self_assignment_guard();

-- 5. 확정한 뒤 목록을 고치는 길
CREATE FUNCTION public.so_self_list_guard() RETURNS trigger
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
REVOKE ALL ON FUNCTION public.so_self_list_guard() FROM PUBLIC;
CREATE TRIGGER z_self_dispatch AFTER INSERT OR UPDATE OR DELETE ON public.po_exclusions FOR EACH ROW EXECUTE FUNCTION public.so_self_list_guard();
-- UPDATE OF 열 목록은 SET에 적힌 열만 본다. 다른 BEFORE trigger가 바꾼 값도 보려고 WHEN으로 가른다.
CREATE TRIGGER z_self_dispatch AFTER UPDATE ON public.po_lines FOR EACH ROW WHEN (OLD.ended_at IS DISTINCT FROM NEW.ended_at OR OLD.batch_id IS DISTINCT FROM NEW.batch_id) EXECUTE FUNCTION public.so_self_list_guard();
CREATE TRIGGER z_self_dispatch_insert AFTER INSERT ON public.po_lines FOR EACH ROW EXECUTE FUNCTION public.so_self_list_guard();

-- 6. 상품 연결 전 취소: 목록이 될 때 남은 줄만 나간 것으로 본다. 직전 판에 이 조건만 더한다.
CREATE OR REPLACE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF NEW.actor_type<>'system' OR f.id IS NULL OR f.ended_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01 필요' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id AND ce.occurred_at=NEW.occurred_at
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: CAN01/ORD34 원 시각 불일치' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.to_state IN ('발주전송됨','발송처리완료')
 ) OR EXISTS(
  -- 자체 출고는 발주전송됨과 전달 시각이 없다. 출고할 목록에 오른 사건이 전송 이력을 대신한다.
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'
   -- 목록이 될 때 이미 끝났거나 제외한 줄은 나간 적이 없다. 목록이 된 뒤에 끝난 줄은 나간 것으로 본다.
   AND public.so_self_line_kept(l.seller_id,l.id)
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND p.delivered_at IS NOT NULL
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
-- 7. 홈 할 일: 읽기에서 판정한 발주만 거부한다. 직전 판에서 이 조건만 바꾼다.
CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF OLD.expires_at<=clock_timestamp() AND OLD.snapshot_id IS NOT NULL AND NEW.snapshot_id IS NOT DISTINCT FROM OLD.snapshot_id AND NEW.after_position IS NULL
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.expires_at,NEW.forget_at,NEW.scope_digest,NEW.scope_token_id,NEW.request_digest,NEW.period_from,NEW.period_to,NEW.sort,NEW.request_fingerprint_version) IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.expires_at,OLD.forget_at,OLD.scope_digest,OLD.scope_token_id,OLD.request_digest,OLD.period_from,OLD.period_to,OLD.sort,OLD.request_fingerprint_version) THEN
   NEW.after_position:=NULL; RETURN NEW;
  END IF;
  END IF;
  IF TG_TABLE_NAME='read_snapshots' THEN
  IF OLD.payload_purged_at IS NULL AND OLD.expires_at<=clock_timestamp()
   AND NEW.payload_purged_at IS NOT NULL AND NEW.payload_purged_at>=OLD.expires_at AND NEW.payload_purged_at<=clock_timestamp()
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.as_of,NEW.expires_at,NEW.forget_at,NEW.request_fingerprint_salt,NEW.request_fingerprint_version)
    IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.as_of,OLD.expires_at,OLD.forget_at,OLD.request_fingerprint_salt,OLD.request_fingerprint_version)
   AND num_nonnulls(NEW.actor_user_id,NEW.visibility_digest,NEW.work_from,NEW.work_to,NEW.display_from,NEW.display_to,NEW.connection_token_id,NEW.connection_row_count,NEW.build_xid,NEW.mvcc_snapshot)=0 THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION '읽기 snapshot 변경 금지' USING ERRCODE='23514';
 END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='read_snapshots' THEN
  IF NEW.request_fingerprint_version IS DISTINCT FROM 2 OR NEW.request_fingerprint_salt IS NULL OR octet_length(NEW.request_fingerprint_salt)<>32 OR NEW.payload_purged_at IS NOT NULL THEN RAISE EXCEPTION '신규 snapshot은 불변 32바이트 솔트 판2 필요' USING ERRCODE='23514'; END IF;
  IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN RAISE EXCEPTION '읽기 snapshot은 고정 MVCC transaction 필요' USING ERRCODE='25001'; END IF;
  NEW.as_of:=transaction_timestamp(); NEW.expires_at:=NEW.as_of+interval '900 seconds'; NEW.forget_at:=NEW.expires_at+interval '86400 seconds';
  NEW.work_from:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date-29)::timestamp AT TIME ZONE 'Asia/Seoul';
  NEW.work_to:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date+1)::timestamp AT TIME ZONE 'Asia/Seoul';
  IF NEW.kind IN ('sales','products') AND NEW.display_from IS NULL AND NEW.display_to IS NULL THEN NEW.display_from:=NEW.work_from; NEW.display_to:=NEW.work_to; END IF;
  NEW.build_xid:=pg_current_xact_id(); NEW.mvcc_snapshot:=pg_current_snapshot()::text;
  IF NEW.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '생성 중 읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  IF NEW.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
  IF NEW.kind IN ('home','products') THEN
   -- 생성 때의 논리 연결만 복사한다. FK/CASCADE로 두 root의 물리 수명을 묶지 않는다.
   SELECT c.* INTO sc FROM public.read_snapshot_tokens t JOIN public.read_snapshots c ON c.seller_id=t.seller_id AND c.id=t.snapshot_id
    WHERE t.seller_id=NEW.seller_id AND t.id=NEW.connection_token_id AND t.kind='listing_connection_rows';
   IF NOT FOUND OR sc.kind<>'connection_rows' OR sc.actor_user_id IS DISTINCT FROM NEW.actor_user_id OR sc.visibility_digest IS DISTINCT FROM NEW.visibility_digest OR sc.as_of IS DISTINCT FROM NEW.as_of OR sc.build_xid IS DISTINCT FROM NEW.build_xid THEN RAISE EXCEPTION '같은 최초 읽기 경계의 독립 SCR-05 원천 필요' USING ERRCODE='23514'; END IF;
   NEW.connection_row_count:=NULL;
   IF EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows')
    AND NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows' AND c.state<>'complete') THEN
    SELECT count(*) INTO NEW.connection_row_count FROM public.read_snapshot_connection_rows r WHERE r.seller_id=NEW.seller_id AND r.snapshot_id=sc.id;
   END IF;
  END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=NEW.seller_id AND id=NEW.snapshot_id FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '같은 seller snapshot 필요' USING ERRCODE='23503'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
 IF s.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF NEW.kind NOT IN ('home','listing_connection_rows','product_sales','product_list') AND NEW.after_position IS NULL THEN RAISE EXCEPTION '신규 cursor 순번 필요' USING ERRCODE='23514'; END IF;
  NEW.request_fingerprint_version:=s.request_fingerprint_version;
  NEW.expires_at:=s.expires_at; NEW.forget_at:=s.expires_at+interval '86400 seconds';
  IF NEW.kind IN ('product_sales','product_list') THEN NEW.period_from:=s.display_from; NEW.period_to:=s.display_to; END IF;
  NEW.scope_digest:=public.so_read_scope_digest(s.actor_user_id,s.visibility_digest,NEW.request_digest);
  IF NEW.kind IN ('home','listing_connection_rows','product_sales','product_list') THEN
   IF s.build_xid<>pg_current_xact_id() OR NEW.kind IS DISTINCT FROM (CASE s.kind WHEN 'home' THEN 'home' WHEN 'sales' THEN 'product_sales' WHEN 'products' THEN 'product_list' ELSE 'listing_connection_rows' END) THEN RAISE EXCEPTION 'snapshot 이름공간/생성판 불일치' USING ERRCODE='23514'; END IF;
  ELSE
   SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND id=NEW.scope_token_id;
   IF NOT FOUND OR tok.snapshot_id IS DISTINCT FROM NEW.snapshot_id OR tok.kind IS DISTINCT FROM (CASE NEW.kind WHEN 'listListingConnectionRows' THEN 'listing_connection_rows' WHEN 'listHomeProductSales' THEN 'product_sales' WHEN 'listProducts' THEN CASE WHEN s.kind='products' THEN 'product_list' ELSE 'home' END ELSE 'home' END) THEN RAISE EXCEPTION 'cursor 원 snapshot/operation 불일치' USING ERRCODE='23514'; END IF;
   IF s.kind='products' AND (NEW.kind<>'listProducts' OR ROW(NEW.period_from,NEW.period_to,NEW.sort,NEW.request_digest) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort,tok.request_digest)) THEN RAISE EXCEPTION '일반 목록 cursor 최초 기간/정렬/요청 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.kind='listHomeProductSales' AND ROW(NEW.period_from,NEW.period_to,NEW.sort) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort) THEN RAISE EXCEPTION 'sales cursor 최초 표시기간/정렬 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF s.build_xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='read_snapshot_product_list_items' THEN
  IF s.kind<>'products' THEN RAISE EXCEPTION '일반 목록 전용 root 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_products' THEN
  IF s.kind='products' THEN RAISE EXCEPTION '일반 목록은 count가 있는 전용 payload 필요' USING ERRCODE='23514'; END IF;
  IF s.kind='home' AND NEW.display_revenue IS NOT NULL THEN RAISE EXCEPTION 'home에는 요청시점 표시 매출을 보존하지 않음' USING ERRCODE='23514'; END IF;
  SELECT p.retired_at IS NOT NULL INTO NEW.archived FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_id;
 ELSIF TG_TABLE_NAME='read_snapshot_tasks' THEN
  -- 빈 배열은 확인할 것이 없다. 걸린 상품이 이 snapshot에 있는지는 문장이 끝날 때 so_read_snapshot_task_products가 한 번에 본다.
  IF s.kind<>'home' OR (cardinality(NEW.product_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'products',NEW.product_ids)) OR (cardinality(NEW.exception_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'exceptions',NEW.exception_ids))
   OR (cardinality(NEW.listing_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',NEW.listing_ids)) OR (cardinality(NEW.job_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'jobs',NEW.job_ids)) THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.target_kind<>'mapping_group' THEN
   tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' WHEN 'product' THEN 'products' WHEN 'sale_option' THEN 'sale_options' ELSE 'channel_connections' END;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2',tbl) INTO target USING NEW.seller_id,NEW.target_id;
   IF target IS NULL THEN RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(NEW.target_kind,NEW.target_id,NEW.operation_kind)::text,'UTF8'));
   IF NEW.target_kind='product' AND NEW.product_ids IS DISTINCT FROM ARRAY[NEW.target_id] THEN RAISE EXCEPTION '상품 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='batch' THEN
    SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    -- 자체 출고는 보내는 발주가 아니다. 상품주문마다 "직접 출고 · 송장 입력 필요"로 센다.
    -- 예외가 근거인 할 일은 저장한다. 한 건 때문에 홈 저장 전체가 실패하지 않게 하며, 화면에 세지 않는 것은 서버가 한다(DB.md §24.6).
    IF b.channel_snapshot='self' AND NEW.derived_on_read THEN RAISE EXCEPTION '자체 출고 차수의 발주 할 일 금지' USING ERRCODE='23514'; END IF;
    IF NEW.derived_on_read THEN
     IF b.channel_snapshot NOT IN ('trade_link','manual') THEN RAISE EXCEPTION '전달 경로를 확인한 차수만 보낼 발주로 저장' USING ERRCODE='23514'; END IF;
     -- 다시 보내다 실패한 차수에는 앞선 전달 시각이 남는다. 다시 보낼 것이므로 보낼 발주다.
     IF (b.delivered_at IS NOT NULL AND b.state<>'전달실패') OR b.state='취소됨' THEN RAISE EXCEPTION '이미 보냈거나 취소한 차수의 보낼 발주 금지' USING ERRCODE='23514'; END IF;
     -- 걸린 상품이 빠지면 그 상품이 나머지 N(정상 자동 상품)에 남는다. 남은 발주 줄(DB.md §23.1)만 본다: 끝났거나 확정할 때 제외한 줄은 보내지 않는다.
     -- 배정은 같은 차수의 줄을 FK로 가리키므로 줄만 봐도 배정된 주문이 빠지지 않는다.
     IF EXISTS(SELECT 1 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
       WHERE x.seller_id=NEW.seller_id AND x.batch_id=NEW.target_id AND x.ended_at IS NULL AND NOT o.product_id=ANY(NEW.product_ids)
        AND CASE WHEN b.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=x.seller_id AND t.snapshot_id=b.template_snapshot_id AND t.line_id=x.id)
         ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) END) THEN RAISE EXCEPTION '보낼 발주에 든 상품 누락' USING ERRCODE='23514'; END IF;
    END IF;
   END IF;
   IF NEW.target_kind='sale_option' THEN
    SELECT * INTO STRICT opt FROM public.sale_options WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    IF NEW.product_ids IS DISTINCT FROM ARRAY[opt.product_id] THEN RAISE EXCEPTION '판매 옵션 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
    -- 연결 자체를 정하거나 다시 확인할 줄은 mapping_group으로 센다. 옵션 한 건의 근거는 이 옵션에 연결된 줄뿐이다.
    IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids) AND (m.mapping_state<>'연결됨'
      OR NOT EXISTS(SELECT 1 FROM public.mapping_rules r WHERE r.seller_id=m.seller_id AND r.listing_id=m.id AND r.sale_option_id=NEW.target_id AND r.retired_at IS NULL))) THEN RAISE EXCEPTION '판매 옵션에 연결된 판매 줄 필요' USING ERRCODE='23514'; END IF;
    NEW.option_name:=opt.name;
   END IF;
   -- 읽기에서 판정한 상품·판매 옵션 할 일에는 걸린 주문이 없다. 보관한 상품에서는 세지 않는다. 보낼 발주에는 주문이 있어 보관해도 센다.
   -- snapshot 행을 훑지 않고 products를 키로 찾는다. 같은 transaction의 같은 MVCC라 archived와 값이 같다.
   IF NEW.derived_on_read AND NEW.target_kind<>'batch' AND EXISTS(SELECT 1 FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=ANY(NEW.product_ids) AND p.retired_at IS NOT NULL) THEN
    RAISE EXCEPTION '보관한 상품의 읽기 판정 할 일 금지' USING ERRCODE='23514'; END IF;
  ELSE
   -- 아래에서 판매처 원문을 채우므로 CHECK/NOT NULL 실패 상세에 원문이 남지 않게 먼저 거부한다(DB.md §18.7과 같은 경계).
   IF (NEW.id IS NOT NULL AND NEW.action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$' AND NEW.category IN ('발주·상품','송장','연결·실행기','클레임') AND NEW.relation IN ('product','unlinked_sale','unrelated')
     AND (NEW.relation='product')=(cardinality(NEW.product_ids)>0) AND NEW.urgent IS NOT NULL AND NEW.position>0 AND NEW.operation_kind IS NULL AND NOT NEW.derived_on_read) IS NOT TRUE THEN
    RAISE EXCEPTION '연결 처리 줄 저장 입력 불일치' USING ERRCODE='23514'; END IF;
   IF cardinality(NEW.listing_ids)=0 THEN RAISE EXCEPTION '연결 처리 줄의 정확키 원천 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=ANY(NEW.listing_ids) ORDER BY id LIMIT 1;
   IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids)
     AND (m.sales_source_id IS DISTINCT FROM l.sales_source_id OR m.option_text_raw IS DISTINCT FROM l.option_text_raw
       OR (l.external_product_id IS NOT NULL AND m.external_product_id IS DISTINCT FROM l.external_product_id)
       OR (l.external_product_id IS NULL AND (m.external_product_id IS NOT NULL OR m.product_name_raw IS DISTINCT FROM l.product_name_raw)))) THEN RAISE EXCEPTION '연결 처리 줄 정확키 불일치' USING ERRCODE='23514'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(l.sales_source_id,CASE WHEN l.external_product_id IS NULL THEN 'raw_name' ELSE 'external_id' END,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
   NEW.listing_source_id:=l.sales_source_id; NEW.listing_external_product_id:=l.external_product_id; NEW.listing_product_name:=l.product_name_raw; NEW.option_name:=l.option_text_raw;
  END IF;
  IF NEW.target_kind IN ('collection_scope','operation_scope') AND cardinality(NEW.exception_ids)=0 THEN RAISE EXCEPTION '연결 종류의 예외 원천 필요' USING ERRCODE='23514'; END IF;
  FOR ex IN SELECT * FROM public.exceptions WHERE seller_id=NEW.seller_id AND id=ANY(NEW.exception_ids) LOOP
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF NEW.target_kind='operation_scope' AND (cardinality(NEW.job_ids)=0 OR EXISTS(SELECT 1 FROM public.jobs j WHERE j.seller_id=NEW.seller_id AND j.id=ANY(NEW.job_ids) AND (j.connection_id IS DISTINCT FROM NEW.target_id OR j.kind IS DISTINCT FROM NEW.operation_kind))) THEN RAISE EXCEPTION '현재 작업 종류/연결 원천 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatches' THEN
  SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF s.kind<>'home' OR ROW(NEW.scheduled_at,NEW.batch_state) IS DISTINCT FROM ROW(b.scheduled_at,b.state) OR NEW.sent IS DISTINCT FROM (b.delivered_at IS NOT NULL)
   OR (NEW.sent AND ROW(NEW.delivery_attempt_id,NEW.delivery_event_id,NEW.delivered_at) IS DISTINCT FROM ROW(b.delivery_attempt_id,b.delivery_evidence_event_id,b.delivered_at)) THEN RAISE EXCEPTION '현재 차수 전달 근거 불일치' USING ERRCODE='23514'; END IF;
  -- 이 열을 모르는 서버가 비워 두면 원본 값을 채운다. NULL로 남는 것은 이 판 전의 행뿐이다.
  NEW.channel_snapshot:=coalesce(NEW.channel_snapshot,b.channel_snapshot);
  IF NEW.channel_snapshot IS DISTINCT FROM b.channel_snapshot THEN RAISE EXCEPTION '현재 차수 전달 경로 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatch_items' THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.po_lines pl JOIN public.order_items i ON i.seller_id=pl.seller_id AND i.id=pl.order_item_id LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE pl.seller_id=NEW.seller_id AND pl.batch_id=NEW.batch_id AND pl.order_item_id=NEW.order_item_id AND i.sale_option_id IS NOT DISTINCT FROM NEW.sale_option_id AND o.product_id IS NOT DISTINCT FROM NEW.product_id) THEN RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_connection_rows' THEN
 BEGIN
  -- CHECK/NOT NULL 실패 tuple 상세에 payload 원문이 복제되지 않게 먼저 거부한다.
  IF NEW.id IS NULL OR NEW.key_domain IS NULL OR NEW.key_domain NOT IN ('external_id','raw_name')
   OR NEW.position IS NULL OR NEW.position<=0 OR NEW.waiting_order_count IS NULL OR NEW.waiting_order_count<0
   OR jsonb_typeof(NEW.members) IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION 'SCR-05 저장 입력 불일치' USING ERRCODE='23514';
  END IF;
  SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=NEW.representative_listing_id;
  IF s.kind<>'connection_rows' OR l.sales_source_id IS DISTINCT FROM NEW.sales_source_id OR (l.external_product_id IS NULL)<>(NEW.key_domain='raw_name') OR NEW.external_product_id COLLATE "C" IS DISTINCT FROM l.external_product_id COLLATE "C"
   OR NEW.display_product_name COLLATE "C" IS DISTINCT FROM l.product_name_raw COLLATE "C" OR NEW.option_text COLLATE "C" IS DISTINCT FROM l.option_text_raw COLLATE "C"
   OR jsonb_typeof(NEW.members)<>'array' OR jsonb_array_length(NEW.members)=0 THEN RAISE EXCEPTION 'SCR-05 원천/구성 필요' USING ERRCODE='23514'; END IF;
  ids:='{}';
  FOR member IN SELECT value FROM jsonb_array_elements(NEW.members) LOOP
   IF jsonb_typeof(member)<>'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(member) k) IS DISTINCT FROM ARRAY['listing_id','mapping_state']
    OR NOT EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=(member->>'listing_id')::uuid AND m.sales_source_id=l.sales_source_id AND m.mapping_state=member->>'mapping_state' AND m.option_text_raw COLLATE "C"=l.option_text_raw COLLATE "C"
     AND ((l.external_product_id IS NOT NULL AND m.external_product_id COLLATE "C"=l.external_product_id COLLATE "C") OR (l.external_product_id IS NULL AND m.external_product_id IS NULL AND m.product_name_raw COLLATE "C"=l.product_name_raw COLLATE "C"))) THEN RAISE EXCEPTION 'SCR-05 정확키/구성 상태 불일치' USING ERRCODE='23514'; END IF;
   ids:=array_append(ids,(member->>'listing_id')::uuid);
  END LOOP;
  IF NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',ids) OR NOT NEW.representative_listing_id=ANY(ids) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.members) m WHERE m->>'mapping_state' IN ('발견됨','제안있음')) THEN RAISE EXCEPTION 'SCR-05 전체 구성/연결 필요 근거 필요' USING ERRCODE='23514'; END IF;
  IF NEW.representative_listing_id::text IS DISTINCT FROM (SELECT min(x::text) FROM unnest(ids) x) THEN RAISE EXCEPTION 'SCR-05 대표 최종ID 불일치' USING ERRCODE='23514'; END IF;
  NEW.key_digest:=sha256(convert_to(jsonb_build_array(l.sales_source_id,NEW.key_domain,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
 EXCEPTION WHEN OTHERS THEN
  -- 구성 JSON의 UUID cast 등 오류 상세에도 입력 원문을 복제하지 않는다.
  RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE=SQLSTATE;
 END;
 ELSIF TG_TABLE_NAME='read_snapshot_coverage' THEN
 IF NOT ((s.kind='home' AND NEW.dataset IN ('products','tasks','dispatches')) OR (s.kind IN ('sales','products') AND NEW.dataset IN ('products','sales')) OR (s.kind='connection_rows' AND NEW.dataset='connection_rows')) THEN RAISE EXCEPTION '독립 snapshot의 coverage 범위 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.checkpoint_id IS NOT NULL THEN
  SELECT * INTO STRICT cp FROM public.collection_checkpoints WHERE seller_id=NEW.seller_id AND id=NEW.checkpoint_id;
  IF ROW(NEW.scope_id,NEW.operation_kind,NEW.last_complete_until,NEW.last_success_at) IS DISTINCT FROM ROW(cp.scope_id,cp.operation_kind,cp.last_complete_until,cp.last_success_at) THEN RAISE EXCEPTION '수집 coverage 근거 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $_$;
-- 8. 새 규칙과 어긋나게 이미 저장된 행은 고치지 않고 건수만 알린다. 찾는 SQL은 DB.md §24.8에 있다.
DO $$ DECLARE batches bigint; runs bigint; cancels bigint; BEGIN
 SELECT count(*) INTO batches FROM public.purchase_orders WHERE channel_snapshot='self' AND state NOT IN ('차수열림','전송전확인','확인완료','취소됨');
 SELECT count(*) INTO runs FROM public.fulfillment_runs f JOIN public.po_assignments a ON a.seller_id=f.seller_id AND a.fulfillment_id=f.id JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id
  WHERE f.ended_at IS NULL AND p.channel_snapshot='self' AND (f.state='발주전송됨' OR (f.state='공급사확인' AND NOT (p.state='확인완료' AND p.frozen_at IS NOT NULL AND public.so_self_line_kept(a.seller_id,a.line_id))));
 SELECT count(*) INTO cancels FROM public.claims c JOIN public.po_assignments a ON a.seller_id=c.seller_id AND a.order_item_id=c.order_item_id JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id
  WHERE p.channel_snapshot='self' AND c.cancel_state IN ('출고확인중','판매자전달대기');
 IF batches+runs+cancels>0 THEN RAISE WARNING 'T277-159: 새 규칙과 어긋난 자체 출고 차수 %건, 이행 %건, 취소 %건. DB.md §24.8',batches,runs,cancels; END IF;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.claims,public.fulfillment_runs,public.purchase_orders,public.po_lines,public.po_assignments,public.po_exclusions IN SHARE ROW EXCLUSIVE MODE;
-- 새 규칙으로 저장한 행은 직전 판에서도 모두 올바르다. 막을 자료가 없다(DB.md §24.8).
DROP TRIGGER z_self_dispatch_insert ON public.po_lines;
DROP TRIGGER z_self_dispatch ON public.po_lines;
DROP TRIGGER z_self_dispatch ON public.po_exclusions;
DROP TRIGGER z_self_dispatch ON public.po_assignments;
CREATE OR REPLACE TRIGGER z_self_dispatch AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION public.so_self_dispatch_guard();
DROP FUNCTION public.so_self_list_guard();
DROP FUNCTION public.so_self_assignment_guard();
-- 직전 판 본문이다.
CREATE OR REPLACE FUNCTION public.so_self_dispatch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE pair text; self_batch boolean; item uuid; run uuid; BEGIN
 -- 앞서 도는 z_mutation_propagate가 상품주문, 차수 순서로 이미 잠갔다. 여기서는 새 잠금을 잡지 않는다.
 IF TG_TABLE_NAME='purchase_orders' THEN
  pair:=OLD.state||'→'||NEW.state;
  IF pair='전송전확인→확인완료' AND NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL) THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수만 바로 확인완료' USING ERRCODE='23514'; END IF;
  IF pair IN ('전송전확인→검토대기','전송전확인→전송중') AND NEW.channel_snapshot='self' THEN RAISE EXCEPTION '자체 출고 차수의 검토·전송 금지' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 item:=NEW.order_item_id;
 IF TG_TABLE_NAME='claims' THEN
  pair:=OLD.cancel_state||'→'||NEW.cancel_state;
  IF pair<>'감지됨→판매자확인필요' THEN RETURN NULL; END IF;
 ELSE
  pair:=OLD.state||'→'||NEW.state; run:=NEW.id;
  IF pair NOT IN ('발주대기→공급사확인','출고중지요청→공급사확인','출고중지됨→공급사확인','출고중지요청→발주전송됨','출고중지됨→발주전송됨') THEN RETURN NULL; END IF;
 END IF;
 -- 지금 배정된 차수로 가른다. 공급처의 지금 종류와 지난 차수는 보지 않는다.
 SELECT p.channel_snapshot='self' AND p.frozen_at IS NOT NULL INTO self_batch FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id
  WHERE a.seller_id=NEW.seller_id AND a.order_item_id=item AND (run IS NULL OR a.fulfillment_id=run);
 IF pair IN ('출고중지요청→발주전송됨','출고중지됨→발주전송됨') THEN
  -- 배정이 없으면 이 이행이 들었던 차수를 본다. 자체 출고를 공급사에 다시 보낸 것으로 적지 않는다.
  IF self_batch IS NULL THEN SELECT bool_or(p.channel_snapshot='self' AND p.frozen_at IS NOT NULL) INTO self_batch FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run; END IF;
  IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 복귀 금지' USING ERRCODE='23514'; END IF;
 ELSIF self_batch IS NOT TRUE THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수의 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_snapshot_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_TABLE_NAME='ai_claims' THEN
    IF (to_jsonb(NEW)-'ended_at'-'end_reason'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'ended_at'-'end_reason'-'updated_at') THEN
      RAISE EXCEPTION 'AI 인수 발급 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='jobs' THEN
    IF OLD.lease_generation=NEW.lease_generation AND OLD.attempt_count=NEW.attempt_count AND OLD.not_after IS NOT NULL AND (NEW.not_after,NEW.recovery_epoch) IS DISTINCT FROM (OLD.not_after,OLD.recovery_epoch) THEN
      RAISE EXCEPTION '현재 Job 인수 상한/복구 세대 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='browser_budget_windows' THEN
    IF (NEW.scope_id,NEW.window_started_at,NEW.window_ends_at) IS DISTINCT FROM (OLD.scope_id,OLD.window_started_at,OLD.window_ends_at) THEN
      RAISE EXCEPTION '진행 창 시작/끝 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='platform_control' THEN
    IF NEW.recovery_epoch<OLD.recovery_epoch THEN RAISE EXCEPTION '복구 세대 감소 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='purchase_orders' THEN
    -- 전송 방식은 차수를 만들 때 정한다. 나머지 값과 달리 발송 확정 전에도 바꾸지 않는다.
    IF NEW.mode_snapshot IS DISTINCT FROM OLD.mode_snapshot THEN
      RAISE EXCEPTION '차수 생성 때 고정한 전송 방식 변경 금지' USING ERRCODE='23514'; END IF;
    IF OLD.frozen_at IS NOT NULL AND (NEW.supplier_id,NEW.scheduled_at,NEW.channel_snapshot,NEW.mode_snapshot,NEW.template_revision,NEW.frozen_at) IS DISTINCT FROM (OLD.supplier_id,OLD.scheduled_at,OLD.channel_snapshot,OLD.mode_snapshot,OLD.template_revision,OLD.frozen_at) THEN
      RAISE EXCEPTION '발송 확정 차수 snapshot 변경 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='mapping_rules' THEN
    IF (to_jsonb(NEW)-'retired_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'retired_at'-'updated_at') THEN
      RAISE EXCEPTION '매칭 승인 판 수정 금지' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='shipments' THEN
    IF (to_jsonb(NEW)-'superseded_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at'-'updated_at') THEN
      RAISE EXCEPTION '송장 revision 수정 금지' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF NEW.actor_type<>'system' OR f.id IS NULL OR f.ended_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01 필요' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id AND ce.occurred_at=NEW.occurred_at
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: CAN01/ORD34 원 시각 불일치' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.to_state IN ('발주전송됨','발송처리완료')
 ) OR EXISTS(
  -- 자체 출고는 발주전송됨과 전달 시각이 없다. 출고할 목록에 오른 사건이 전송 이력을 대신한다.
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND p.delivered_at IS NOT NULL
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF OLD.expires_at<=clock_timestamp() AND OLD.snapshot_id IS NOT NULL AND NEW.snapshot_id IS NOT DISTINCT FROM OLD.snapshot_id AND NEW.after_position IS NULL
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.expires_at,NEW.forget_at,NEW.scope_digest,NEW.scope_token_id,NEW.request_digest,NEW.period_from,NEW.period_to,NEW.sort,NEW.request_fingerprint_version) IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.expires_at,OLD.forget_at,OLD.scope_digest,OLD.scope_token_id,OLD.request_digest,OLD.period_from,OLD.period_to,OLD.sort,OLD.request_fingerprint_version) THEN
   NEW.after_position:=NULL; RETURN NEW;
  END IF;
  END IF;
  IF TG_TABLE_NAME='read_snapshots' THEN
  IF OLD.payload_purged_at IS NULL AND OLD.expires_at<=clock_timestamp()
   AND NEW.payload_purged_at IS NOT NULL AND NEW.payload_purged_at>=OLD.expires_at AND NEW.payload_purged_at<=clock_timestamp()
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.as_of,NEW.expires_at,NEW.forget_at,NEW.request_fingerprint_salt,NEW.request_fingerprint_version)
    IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.as_of,OLD.expires_at,OLD.forget_at,OLD.request_fingerprint_salt,OLD.request_fingerprint_version)
   AND num_nonnulls(NEW.actor_user_id,NEW.visibility_digest,NEW.work_from,NEW.work_to,NEW.display_from,NEW.display_to,NEW.connection_token_id,NEW.connection_row_count,NEW.build_xid,NEW.mvcc_snapshot)=0 THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION '읽기 snapshot 변경 금지' USING ERRCODE='23514';
 END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='read_snapshots' THEN
  IF NEW.request_fingerprint_version IS DISTINCT FROM 2 OR NEW.request_fingerprint_salt IS NULL OR octet_length(NEW.request_fingerprint_salt)<>32 OR NEW.payload_purged_at IS NOT NULL THEN RAISE EXCEPTION '신규 snapshot은 불변 32바이트 솔트 판2 필요' USING ERRCODE='23514'; END IF;
  IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN RAISE EXCEPTION '읽기 snapshot은 고정 MVCC transaction 필요' USING ERRCODE='25001'; END IF;
  NEW.as_of:=transaction_timestamp(); NEW.expires_at:=NEW.as_of+interval '900 seconds'; NEW.forget_at:=NEW.expires_at+interval '86400 seconds';
  NEW.work_from:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date-29)::timestamp AT TIME ZONE 'Asia/Seoul';
  NEW.work_to:=((NEW.as_of AT TIME ZONE 'Asia/Seoul')::date+1)::timestamp AT TIME ZONE 'Asia/Seoul';
  IF NEW.kind IN ('sales','products') AND NEW.display_from IS NULL AND NEW.display_to IS NULL THEN NEW.display_from:=NEW.work_from; NEW.display_to:=NEW.work_to; END IF;
  NEW.build_xid:=pg_current_xact_id(); NEW.mvcc_snapshot:=pg_current_snapshot()::text;
  IF NEW.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '생성 중 읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  IF NEW.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
  IF NEW.kind IN ('home','products') THEN
   -- 생성 때의 논리 연결만 복사한다. FK/CASCADE로 두 root의 물리 수명을 묶지 않는다.
   SELECT c.* INTO sc FROM public.read_snapshot_tokens t JOIN public.read_snapshots c ON c.seller_id=t.seller_id AND c.id=t.snapshot_id
    WHERE t.seller_id=NEW.seller_id AND t.id=NEW.connection_token_id AND t.kind='listing_connection_rows';
   IF NOT FOUND OR sc.kind<>'connection_rows' OR sc.actor_user_id IS DISTINCT FROM NEW.actor_user_id OR sc.visibility_digest IS DISTINCT FROM NEW.visibility_digest OR sc.as_of IS DISTINCT FROM NEW.as_of OR sc.build_xid IS DISTINCT FROM NEW.build_xid THEN RAISE EXCEPTION '같은 최초 읽기 경계의 독립 SCR-05 원천 필요' USING ERRCODE='23514'; END IF;
   NEW.connection_row_count:=NULL;
   IF EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows')
    AND NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sc.id AND c.dataset='connection_rows' AND c.state<>'complete') THEN
    SELECT count(*) INTO NEW.connection_row_count FROM public.read_snapshot_connection_rows r WHERE r.seller_id=NEW.seller_id AND r.snapshot_id=sc.id;
   END IF;
  END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=NEW.seller_id AND id=NEW.snapshot_id FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '같은 seller snapshot 필요' USING ERRCODE='23503'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
 IF s.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF NEW.kind NOT IN ('home','listing_connection_rows','product_sales','product_list') AND NEW.after_position IS NULL THEN RAISE EXCEPTION '신규 cursor 순번 필요' USING ERRCODE='23514'; END IF;
  NEW.request_fingerprint_version:=s.request_fingerprint_version;
  NEW.expires_at:=s.expires_at; NEW.forget_at:=s.expires_at+interval '86400 seconds';
  IF NEW.kind IN ('product_sales','product_list') THEN NEW.period_from:=s.display_from; NEW.period_to:=s.display_to; END IF;
  NEW.scope_digest:=public.so_read_scope_digest(s.actor_user_id,s.visibility_digest,NEW.request_digest);
  IF NEW.kind IN ('home','listing_connection_rows','product_sales','product_list') THEN
   IF s.build_xid<>pg_current_xact_id() OR NEW.kind IS DISTINCT FROM (CASE s.kind WHEN 'home' THEN 'home' WHEN 'sales' THEN 'product_sales' WHEN 'products' THEN 'product_list' ELSE 'listing_connection_rows' END) THEN RAISE EXCEPTION 'snapshot 이름공간/생성판 불일치' USING ERRCODE='23514'; END IF;
  ELSE
   SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND id=NEW.scope_token_id;
   IF NOT FOUND OR tok.snapshot_id IS DISTINCT FROM NEW.snapshot_id OR tok.kind IS DISTINCT FROM (CASE NEW.kind WHEN 'listListingConnectionRows' THEN 'listing_connection_rows' WHEN 'listHomeProductSales' THEN 'product_sales' WHEN 'listProducts' THEN CASE WHEN s.kind='products' THEN 'product_list' ELSE 'home' END ELSE 'home' END) THEN RAISE EXCEPTION 'cursor 원 snapshot/operation 불일치' USING ERRCODE='23514'; END IF;
   IF s.kind='products' AND (NEW.kind<>'listProducts' OR ROW(NEW.period_from,NEW.period_to,NEW.sort,NEW.request_digest) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort,tok.request_digest)) THEN RAISE EXCEPTION '일반 목록 cursor 최초 기간/정렬/요청 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.kind='listHomeProductSales' AND ROW(NEW.period_from,NEW.period_to,NEW.sort) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort) THEN RAISE EXCEPTION 'sales cursor 최초 표시기간/정렬 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF s.build_xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='read_snapshot_product_list_items' THEN
  IF s.kind<>'products' THEN RAISE EXCEPTION '일반 목록 전용 root 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_products' THEN
  IF s.kind='products' THEN RAISE EXCEPTION '일반 목록은 count가 있는 전용 payload 필요' USING ERRCODE='23514'; END IF;
  IF s.kind='home' AND NEW.display_revenue IS NOT NULL THEN RAISE EXCEPTION 'home에는 요청시점 표시 매출을 보존하지 않음' USING ERRCODE='23514'; END IF;
  SELECT p.retired_at IS NOT NULL INTO NEW.archived FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_id;
 ELSIF TG_TABLE_NAME='read_snapshot_tasks' THEN
  -- 빈 배열은 확인할 것이 없다. 걸린 상품이 이 snapshot에 있는지는 문장이 끝날 때 so_read_snapshot_task_products가 한 번에 본다.
  IF s.kind<>'home' OR (cardinality(NEW.product_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'products',NEW.product_ids)) OR (cardinality(NEW.exception_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'exceptions',NEW.exception_ids))
   OR (cardinality(NEW.listing_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',NEW.listing_ids)) OR (cardinality(NEW.job_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'jobs',NEW.job_ids)) THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.target_kind<>'mapping_group' THEN
   tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' WHEN 'product' THEN 'products' WHEN 'sale_option' THEN 'sale_options' ELSE 'channel_connections' END;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2',tbl) INTO target USING NEW.seller_id,NEW.target_id;
   IF target IS NULL THEN RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(NEW.target_kind,NEW.target_id,NEW.operation_kind)::text,'UTF8'));
   IF NEW.target_kind='product' AND NEW.product_ids IS DISTINCT FROM ARRAY[NEW.target_id] THEN RAISE EXCEPTION '상품 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='batch' THEN
    SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    -- 자체 출고는 보내는 발주가 아니다. 상품주문마다 "직접 출고 · 송장 입력 필요"로 센다.
    IF b.channel_snapshot='self' THEN RAISE EXCEPTION '자체 출고 차수의 발주 할 일 금지' USING ERRCODE='23514'; END IF;
    IF NEW.derived_on_read THEN
     IF b.channel_snapshot NOT IN ('trade_link','manual') THEN RAISE EXCEPTION '전달 경로를 확인한 차수만 보낼 발주로 저장' USING ERRCODE='23514'; END IF;
     -- 다시 보내다 실패한 차수에는 앞선 전달 시각이 남는다. 다시 보낼 것이므로 보낼 발주다.
     IF (b.delivered_at IS NOT NULL AND b.state<>'전달실패') OR b.state='취소됨' THEN RAISE EXCEPTION '이미 보냈거나 취소한 차수의 보낼 발주 금지' USING ERRCODE='23514'; END IF;
     -- 걸린 상품이 빠지면 그 상품이 나머지 N(정상 자동 상품)에 남는다. 남은 발주 줄(DB.md §23.1)만 본다: 끝났거나 확정할 때 제외한 줄은 보내지 않는다.
     -- 배정은 같은 차수의 줄을 FK로 가리키므로 줄만 봐도 배정된 주문이 빠지지 않는다.
     IF EXISTS(SELECT 1 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
       WHERE x.seller_id=NEW.seller_id AND x.batch_id=NEW.target_id AND x.ended_at IS NULL AND NOT o.product_id=ANY(NEW.product_ids)
        AND CASE WHEN b.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=x.seller_id AND t.snapshot_id=b.template_snapshot_id AND t.line_id=x.id)
         ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) END) THEN RAISE EXCEPTION '보낼 발주에 든 상품 누락' USING ERRCODE='23514'; END IF;
    END IF;
   END IF;
   IF NEW.target_kind='sale_option' THEN
    SELECT * INTO STRICT opt FROM public.sale_options WHERE seller_id=NEW.seller_id AND id=NEW.target_id;
    IF NEW.product_ids IS DISTINCT FROM ARRAY[opt.product_id] THEN RAISE EXCEPTION '판매 옵션 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
    -- 연결 자체를 정하거나 다시 확인할 줄은 mapping_group으로 센다. 옵션 한 건의 근거는 이 옵션에 연결된 줄뿐이다.
    IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids) AND (m.mapping_state<>'연결됨'
      OR NOT EXISTS(SELECT 1 FROM public.mapping_rules r WHERE r.seller_id=m.seller_id AND r.listing_id=m.id AND r.sale_option_id=NEW.target_id AND r.retired_at IS NULL))) THEN RAISE EXCEPTION '판매 옵션에 연결된 판매 줄 필요' USING ERRCODE='23514'; END IF;
    NEW.option_name:=opt.name;
   END IF;
   -- 읽기에서 판정한 상품·판매 옵션 할 일에는 걸린 주문이 없다. 보관한 상품에서는 세지 않는다. 보낼 발주에는 주문이 있어 보관해도 센다.
   -- snapshot 행을 훑지 않고 products를 키로 찾는다. 같은 transaction의 같은 MVCC라 archived와 값이 같다.
   IF NEW.derived_on_read AND NEW.target_kind<>'batch' AND EXISTS(SELECT 1 FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=ANY(NEW.product_ids) AND p.retired_at IS NOT NULL) THEN
    RAISE EXCEPTION '보관한 상품의 읽기 판정 할 일 금지' USING ERRCODE='23514'; END IF;
  ELSE
   -- 아래에서 판매처 원문을 채우므로 CHECK/NOT NULL 실패 상세에 원문이 남지 않게 먼저 거부한다(DB.md §18.7과 같은 경계).
   IF (NEW.id IS NOT NULL AND NEW.action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$' AND NEW.category IN ('발주·상품','송장','연결·실행기','클레임') AND NEW.relation IN ('product','unlinked_sale','unrelated')
     AND (NEW.relation='product')=(cardinality(NEW.product_ids)>0) AND NEW.urgent IS NOT NULL AND NEW.position>0 AND NEW.operation_kind IS NULL AND NOT NEW.derived_on_read) IS NOT TRUE THEN
    RAISE EXCEPTION '연결 처리 줄 저장 입력 불일치' USING ERRCODE='23514'; END IF;
   IF cardinality(NEW.listing_ids)=0 THEN RAISE EXCEPTION '연결 처리 줄의 정확키 원천 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=ANY(NEW.listing_ids) ORDER BY id LIMIT 1;
   IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids)
     AND (m.sales_source_id IS DISTINCT FROM l.sales_source_id OR m.option_text_raw IS DISTINCT FROM l.option_text_raw
       OR (l.external_product_id IS NOT NULL AND m.external_product_id IS DISTINCT FROM l.external_product_id)
       OR (l.external_product_id IS NULL AND (m.external_product_id IS NOT NULL OR m.product_name_raw IS DISTINCT FROM l.product_name_raw)))) THEN RAISE EXCEPTION '연결 처리 줄 정확키 불일치' USING ERRCODE='23514'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(l.sales_source_id,CASE WHEN l.external_product_id IS NULL THEN 'raw_name' ELSE 'external_id' END,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
   NEW.listing_source_id:=l.sales_source_id; NEW.listing_external_product_id:=l.external_product_id; NEW.listing_product_name:=l.product_name_raw; NEW.option_name:=l.option_text_raw;
  END IF;
  IF NEW.target_kind IN ('collection_scope','operation_scope') AND cardinality(NEW.exception_ids)=0 THEN RAISE EXCEPTION '연결 종류의 예외 원천 필요' USING ERRCODE='23514'; END IF;
  FOR ex IN SELECT * FROM public.exceptions WHERE seller_id=NEW.seller_id AND id=ANY(NEW.exception_ids) LOOP
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF NEW.target_kind='operation_scope' AND (cardinality(NEW.job_ids)=0 OR EXISTS(SELECT 1 FROM public.jobs j WHERE j.seller_id=NEW.seller_id AND j.id=ANY(NEW.job_ids) AND (j.connection_id IS DISTINCT FROM NEW.target_id OR j.kind IS DISTINCT FROM NEW.operation_kind))) THEN RAISE EXCEPTION '현재 작업 종류/연결 원천 필요' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatches' THEN
  SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF s.kind<>'home' OR ROW(NEW.scheduled_at,NEW.batch_state) IS DISTINCT FROM ROW(b.scheduled_at,b.state) OR NEW.sent IS DISTINCT FROM (b.delivered_at IS NOT NULL)
   OR (NEW.sent AND ROW(NEW.delivery_attempt_id,NEW.delivery_event_id,NEW.delivered_at) IS DISTINCT FROM ROW(b.delivery_attempt_id,b.delivery_evidence_event_id,b.delivered_at)) THEN RAISE EXCEPTION '현재 차수 전달 근거 불일치' USING ERRCODE='23514'; END IF;
  -- 이 열을 모르는 서버가 비워 두면 원본 값을 채운다. NULL로 남는 것은 이 판 전의 행뿐이다.
  NEW.channel_snapshot:=coalesce(NEW.channel_snapshot,b.channel_snapshot);
  IF NEW.channel_snapshot IS DISTINCT FROM b.channel_snapshot THEN RAISE EXCEPTION '현재 차수 전달 경로 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatch_items' THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.po_lines pl JOIN public.order_items i ON i.seller_id=pl.seller_id AND i.id=pl.order_item_id LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE pl.seller_id=NEW.seller_id AND pl.batch_id=NEW.batch_id AND pl.order_item_id=NEW.order_item_id AND i.sale_option_id IS NOT DISTINCT FROM NEW.sale_option_id AND o.product_id IS NOT DISTINCT FROM NEW.product_id) THEN RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_connection_rows' THEN
 BEGIN
  -- CHECK/NOT NULL 실패 tuple 상세에 payload 원문이 복제되지 않게 먼저 거부한다.
  IF NEW.id IS NULL OR NEW.key_domain IS NULL OR NEW.key_domain NOT IN ('external_id','raw_name')
   OR NEW.position IS NULL OR NEW.position<=0 OR NEW.waiting_order_count IS NULL OR NEW.waiting_order_count<0
   OR jsonb_typeof(NEW.members) IS DISTINCT FROM 'array' THEN
   RAISE EXCEPTION 'SCR-05 저장 입력 불일치' USING ERRCODE='23514';
  END IF;
  SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=NEW.representative_listing_id;
  IF s.kind<>'connection_rows' OR l.sales_source_id IS DISTINCT FROM NEW.sales_source_id OR (l.external_product_id IS NULL)<>(NEW.key_domain='raw_name') OR NEW.external_product_id COLLATE "C" IS DISTINCT FROM l.external_product_id COLLATE "C"
   OR NEW.display_product_name COLLATE "C" IS DISTINCT FROM l.product_name_raw COLLATE "C" OR NEW.option_text COLLATE "C" IS DISTINCT FROM l.option_text_raw COLLATE "C"
   OR jsonb_typeof(NEW.members)<>'array' OR jsonb_array_length(NEW.members)=0 THEN RAISE EXCEPTION 'SCR-05 원천/구성 필요' USING ERRCODE='23514'; END IF;
  ids:='{}';
  FOR member IN SELECT value FROM jsonb_array_elements(NEW.members) LOOP
   IF jsonb_typeof(member)<>'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(member) k) IS DISTINCT FROM ARRAY['listing_id','mapping_state']
    OR NOT EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=(member->>'listing_id')::uuid AND m.sales_source_id=l.sales_source_id AND m.mapping_state=member->>'mapping_state' AND m.option_text_raw COLLATE "C"=l.option_text_raw COLLATE "C"
     AND ((l.external_product_id IS NOT NULL AND m.external_product_id COLLATE "C"=l.external_product_id COLLATE "C") OR (l.external_product_id IS NULL AND m.external_product_id IS NULL AND m.product_name_raw COLLATE "C"=l.product_name_raw COLLATE "C"))) THEN RAISE EXCEPTION 'SCR-05 정확키/구성 상태 불일치' USING ERRCODE='23514'; END IF;
   ids:=array_append(ids,(member->>'listing_id')::uuid);
  END LOOP;
  IF NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',ids) OR NOT NEW.representative_listing_id=ANY(ids) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.members) m WHERE m->>'mapping_state' IN ('발견됨','제안있음')) THEN RAISE EXCEPTION 'SCR-05 전체 구성/연결 필요 근거 필요' USING ERRCODE='23514'; END IF;
  IF NEW.representative_listing_id::text IS DISTINCT FROM (SELECT min(x::text) FROM unnest(ids) x) THEN RAISE EXCEPTION 'SCR-05 대표 최종ID 불일치' USING ERRCODE='23514'; END IF;
  NEW.key_digest:=sha256(convert_to(jsonb_build_array(l.sales_source_id,NEW.key_domain,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
 EXCEPTION WHEN OTHERS THEN
  -- 구성 JSON의 UUID cast 등 오류 상세에도 입력 원문을 복제하지 않는다.
  RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE=SQLSTATE;
 END;
 ELSIF TG_TABLE_NAME='read_snapshot_coverage' THEN
 IF NOT ((s.kind='home' AND NEW.dataset IN ('products','tasks','dispatches')) OR (s.kind IN ('sales','products') AND NEW.dataset IN ('products','sales')) OR (s.kind='connection_rows' AND NEW.dataset='connection_rows')) THEN RAISE EXCEPTION '독립 snapshot의 coverage 범위 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.checkpoint_id IS NOT NULL THEN
  SELECT * INTO STRICT cp FROM public.collection_checkpoints WHERE seller_id=NEW.seller_id AND id=NEW.checkpoint_id;
  IF ROW(NEW.scope_id,NEW.operation_kind,NEW.last_complete_until,NEW.last_success_at) IS DISTINCT FROM ROW(cp.scope_id,cp.operation_kind,cp.last_complete_until,cp.last_success_at) THEN RAISE EXCEPTION '수집 coverage 근거 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $_$;
DROP FUNCTION public.so_self_line_kept(uuid,uuid);
