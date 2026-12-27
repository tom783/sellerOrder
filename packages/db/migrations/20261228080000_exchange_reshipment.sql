-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.claims IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.state_events IN ACCESS EXCLUSIVE MODE;

ALTER TABLE public.state_events
 ADD COLUMN stop_delivery_event_id uuid,
 ADD CONSTRAINT state_events_stop_delivery_kind CHECK (
  stop_delivery_event_id IS NULL OR (domain='fulfillment' AND transition_id='TRN-ORD-14')
 ),
 ADD CONSTRAINT state_events_stop_delivery_fk FOREIGN KEY(seller_id,stop_delivery_event_id)
  REFERENCES public.state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE UNIQUE INDEX state_events_stop_delivery_once ON public.state_events(seller_id,stop_delivery_event_id)
 WHERE stop_delivery_event_id IS NOT NULL;
COMMENT ON COLUMN public.state_events.stop_delivery_event_id IS
 '직접 전달한 출고 중지 요청의 TRN-CAN-24 사건. 이 요청에 실제로 온 TRN-ORD-14 회신에만 쓴다.';

ALTER TABLE public.claims
 DROP CONSTRAINT claims_round,
 ADD CONSTRAINT claims_round CHECK (claim_round>=1),
 ADD COLUMN return_observed_state text,
 ADD CONSTRAINT claims_return_observed_state CHECK (
  return_observed_state IN ('received','processing','completed','withdrawn','rejected','unknown')
 ),
 ADD CONSTRAINT claims_return_observed_kind CHECK (return_observed_state IS NULL OR kind IN ('return','exchange'));

COMMENT ON COLUMN public.claims.return_observed_state IS
 '이 회차에서 마지막으로 읽은 반품·교환 상태. external_status_raw 및 observed_at과 함께 저장한다. NULL은 정규화한 관측 없음.';

CREATE OR REPLACE FUNCTION public.so_claim_round_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE before_state text; before_observed_at timestamptz;
BEGIN
 IF TG_OP='UPDATE' THEN
  RAISE EXCEPTION '클레임의 판매처 번호·상품주문·종류·회차 변경 금지' USING ERRCODE='23514';
 END IF;
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id FOR UPDATE;
 SELECT CASE WHEN NEW.kind='cancel' THEN c.cancel_state ELSE c.return_state END,c.observed_at
 INTO before_state,before_observed_at
 FROM public.claims c WHERE c.seller_id=NEW.seller_id AND c.sales_source_id=NEW.sales_source_id
  AND c.external_claim_key=NEW.external_claim_key AND c.order_item_id=NEW.order_item_id
  AND c.kind=NEW.kind AND c.claim_round=NEW.claim_round-1;

 IF NEW.kind='cancel' THEN
  IF before_state IS NULL OR before_state NOT IN ('고객철회됨','취소거부됨') THEN
   RAISE EXCEPTION '같은 번호의 새 취소는 바로 앞 회차가 철회나 거부로 끝났을 때만 가능' USING ERRCODE='23514';
  END IF;
 ELSE
  IF before_state IS NULL OR before_state NOT IN ('고객철회됨','거부완료') THEN
   RAISE EXCEPTION '같은 번호의 새 반품·교환은 바로 앞 회차가 철회나 거부로 끝났을 때만 가능'
    USING ERRCODE='23514',CONSTRAINT='return_claim_round_predecessor';
  END IF;
  IF (NEW.return_observed_state IN ('received','processing','completed')) IS NOT TRUE
   OR NEW.replacement_run_id IS NOT NULL THEN
   RAISE EXCEPTION '같은 번호의 새 반품·교환은 접수·처리 중·완료 관측으로 회수 기록 없이 시작'
    USING ERRCODE='23514',CONSTRAINT='return_claim_round_observation';
  END IF;
  IF NEW.observed_at<=before_observed_at THEN
   RAISE EXCEPTION '같은 번호의 새 반품·교환은 앞 회차의 마지막 관측보다 늦어야 함'
    USING ERRCODE='23514',CONSTRAINT='return_claim_round_observation';
  END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION public.so_return_observation_guard() RETURNS trigger
 LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
BEGIN
 IF NEW.kind IN ('return','exchange') AND
    (NEW.observed_at<OLD.observed_at OR (OLD.return_observed_state IS NOT NULL AND NEW.return_observed_state IS NULL)) THEN
  RAISE EXCEPTION '반품·교환의 마지막으로 읽은 상태를 지우거나 앞선 관측으로 돌릴 수 없음'
   USING ERRCODE='23514',CONSTRAINT='return_claim_observation_order';
 END IF;
 IF NEW.kind IN ('return','exchange') AND NEW.observed_at=OLD.observed_at AND
    (NEW.external_status_raw IS DISTINCT FROM OLD.external_status_raw OR
     (OLD.return_observed_state IS NOT NULL AND NEW.return_observed_state IS DISTINCT FROM OLD.return_observed_state)) THEN
  RAISE EXCEPTION '같은 시각의 반품·교환 관측은 기록된 원문이나 정규화 상태를 바꿀 수 없음'
   USING ERRCODE='23514',CONSTRAINT='return_claim_observation_order';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_return_observation_guard() FROM PUBLIC;
CREATE TRIGGER return_observation BEFORE UPDATE OF external_status_raw,return_observed_state,observed_at ON public.claims
 FOR EACH ROW EXECUTE FUNCTION public.so_return_observation_guard();

CREATE FUNCTION public.so_handoff_exchange_question(p_outcome text) RETURNS boolean
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog'
 AS $$ SELECT coalesce(p_outcome IN ('rejected','returned','withdrawn','done'),false) $$;
REVOKE ALL ON FUNCTION public.so_handoff_exchange_question(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_handoff_exchange_question(text) TO sellerorder_app;

-- 파일·주문마다 까닭을 내고 호출자는 발주서마다 한 번만 묻는다. 활성 파일과 원천 상태를 함께 읽는다.
CREATE VIEW public.batch_handoff_question_reasons WITH (security_invoker=true) AS
 WITH file_items AS (
  SELECT h.seller_id,h.batch_id,h.id AS file_id,l.order_item_id,l.fulfillment_id
  FROM public.batch_handoff_files h
  JOIN public.purchase_orders b ON b.seller_id=h.seller_id AND b.id=h.batch_id
  JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id
  JOIN public.po_lines l ON l.seller_id=h.seller_id AND l.batch_id=h.batch_id AND l.order_item_id=m.order_item_id
  WHERE h.superseded_at IS NULL AND b.delivered_at IS NULL AND b.state='전달실패' AND l.ended_at IS NULL
 )
 SELECT DISTINCT ON (i.seller_id,i.batch_id,i.file_id,i.order_item_id)
  i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.reason
 FROM file_items i
 JOIN public.fulfillment_runs r ON r.seller_id=i.seller_id AND r.id=i.fulfillment_id AND r.state='발주대기'
 CROSS JOIN LATERAL (
  SELECT 'cancelled'::text AS reason,1 AS priority WHERE EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.order_item_id
    AND c.kind='cancel' AND c.cancel_state='감지됨'
  )
  UNION ALL
  SELECT 'held_replacement'::text,3 WHERE r.kind='replacement' AND EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=r.seller_id AND c.id=r.replacement_claim_id
    AND c.return_state='재발송대기' AND public.so_handoff_exchange_question(c.exchange_outcome)
  )
 ) why
 ORDER BY i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.priority;
GRANT SELECT ON public.batch_handoff_question_reasons TO sellerorder_app;


CREATE FUNCTION public.so_handoff_exchange_outcome_before(p_seller uuid,p_claim uuid,p_at timestamptz) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT coalesce((
  SELECT public.so_handoff_exchange_question(o.outcome)
  FROM public.claim_exchange_outcomes o
  WHERE o.seller_id=p_seller AND o.claim_id=p_claim AND o.recorded_at<=p_at
  ORDER BY o.recorded_at DESC,o.id DESC LIMIT 1
 ),false)
 $$;
REVOKE ALL ON FUNCTION public.so_handoff_exchange_outcome_before(uuid,uuid,timestamptz) FROM PUBLIC;

CREATE FUNCTION public.so_handoff_removed_by_exchange(p_seller uuid,p_batch uuid,p_item uuid,p_after timestamptz,p_transaction xid8) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.batch_handoff_files h
  JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=p_item
  JOIN public.state_events a ON a.seller_id=h.seller_id AND a.id=h.superseded_event_id AND a.transition_id IN ('TRN-PO-33','TRN-PO-34')
  JOIN public.po_lines l ON l.seller_id=h.seller_id AND l.batch_id=h.batch_id AND l.order_item_id=m.order_item_id
  JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
  JOIN public.state_events o ON o.seller_id=r.seller_id AND o.fulfillment_id=r.id AND o.transition_id='TRN-ORD-05'
   AND o.transaction_id=a.transaction_id AND o.occurred_at=l.ended_at AND o.recorded_at>=a.recorded_at
  WHERE h.seller_id=p_seller AND h.batch_id=p_batch AND o.occurred_at>p_after
   AND (p_transaction IS NULL OR a.transaction_id=p_transaction)
   AND public.so_handoff_exchange_outcome_before(r.seller_id,r.replacement_claim_id,a.recorded_at)
 )
 $$;
REVOKE ALL ON FUNCTION public.so_handoff_removed_by_exchange(uuid,uuid,uuid,timestamptz,xid8) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.so_handoff_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; reached bigint; BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다. 상태를 이미 옮긴 뒤에만 센다.
 SELECT CASE WHEN NEW.batch_id IS NOT NULL THEN (SELECT p.version FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id)
  WHEN NEW.claim_id IS NOT NULL THEN (SELECT c.version FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id)
  ELSE (SELECT f.version FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id) END INTO reached;
 IF (reached>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 판매처의 거부나 철회를 조회로 확인한 결과다. 커넥터와 시스템은 모두 system으로 적는다.
 IF t IN ('TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37') THEN
  IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처의 취소 거부와 철회는 조회한 시스템만 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NEW.batch_id IS NOT NULL THEN SELECT * INTO b FROM public.purchase_orders WHERE seller_id=s AND id=NEW.batch_id; END IF;
 IF t IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18') THEN
  SELECT * INTO d FROM public.delivery_attempts WHERE seller_id=s AND mark_event_id=NEW.id;
  IF d.id IS NULL OR NEW.actor_type<>'owner' OR (d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id) THEN
   RAISE EXCEPTION '전달함 사건과 판매자 표시 기록 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-PO-17' THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND id=d.handoff_file_id;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  -- 다시 보내다 실패한 차수에는 전달된 뒤 끝난 줄(대체 공급처)이 있을 수 있다. 그 줄은 남은 줄이 아니지만 파일에는 들어 있다.
  IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version) THEN
   SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO items FROM unnest(items) x WHERE x=ANY(remaining) OR NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
     JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=x AND l.ended_at IS NOT NULL AND e.occurred_at<=l.ended_at);
  END IF;
  IF h.id IS NULL OR h.superseded_at IS NOT NULL OR items IS DISTINCT FROM remaining THEN RAISE EXCEPTION '전달함은 지금 받은 발주 파일로만 가능' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items)
    AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨')) THEN
   RAISE EXCEPTION '전달함에는 파일에 든 모든 주문의 발주전송됨 필요' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-08' AND e.transaction_id=pg_current_xact_id()
    JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL) THEN
   RAISE EXCEPTION '전달함과 함께 취소의 출고 중지 요청 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-25' THEN
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN RAISE EXCEPTION '발주 파일을 받은 차수의 전달함은 TRN-PO-17만 허용' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-08' THEN
  -- 이 사건이 나온 전달실패가 묻는 중이었는가. 같은 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id JOIN public.claims c ON c.seller_id=m.seller_id AND c.order_item_id=m.order_item_id AND c.kind='cancel'
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))
     AND (c.cancel_state='감지됨' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.from_state='감지됨' AND e.transition_id NOT IN ('TRN-CAN-17','TRN-CAN-32') AND e.transaction_id=pg_current_xact_id()))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files file
   JOIN public.asset_order_items m ON m.seller_id=file.seller_id AND m.asset_id=file.asset_id
   JOIN public.po_lines l ON l.seller_id=file.seller_id AND l.batch_id=file.batch_id AND l.order_item_id=m.order_item_id
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE file.seller_id=s AND file.batch_id=NEW.batch_id AND file.created_at<=NEW.recorded_at
    AND (file.superseded_at IS NULL OR file.superseded_at>NEW.recorded_at)
    AND (b.delivered_at IS NULL OR b.delivered_at>NEW.recorded_at)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())
    AND NOT public.so_handoff_removed_by_exchange(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c
   WHERE c.seller_id=s AND c.kind='cancel' AND c.cancel_state='감지됨'
    AND (c.order_item_id=ANY(items) AND c.order_item_id<>ALL(remaining)
     OR c.order_item_id=ANY(remaining) AND EXISTS(SELECT 1 FROM public.fulfillment_runs f
     WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기'))) THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  -- 뺀 줄은 위에서 취소를 먼저 확인했다. 여기서는 멈출 재발송이 남았는지만 본다.
  IF EXISTS(SELECT 1 FROM public.po_lines l
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=ANY(items) AND l.order_item_id=ANY(remaining)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일의 멈춰야 할 재발송을 모두 보류하고 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_assignments a JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id WHERE a.seller_id=s AND a.batch_id=NEW.batch_id AND l.ended_at IS NOT NULL) THEN
   RAISE EXCEPTION '끝난 줄의 배정이 남아 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-35','TRN-PO-36') THEN
  IF NEW.actor_type<>'system' OR cardinality(public.so_handoff_open_items(s,NEW.batch_id))>0 THEN RAISE EXCEPTION '보낼 상품주문이 하나도 없는 차수만 시스템이 취소' USING ERRCODE='23514'; END IF;
  -- 받은 파일이 살아 있으면 이미 전했을 수 있다. 전달된 적이 있으면 물을 것이 없다.
  IF b.delivered_at IS NULL AND EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id AND x.superseded_at IS NULL) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 판매자가 답해야 끝나는 차수' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-38' THEN
  IF NEW.actor_type<>'owner' OR b.channel_snapshot='self' OR b.mode_snapshot='automatic' THEN RAISE EXCEPTION '자동 발주와 자체 출고가 아닌 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-39' THEN
  -- 전달실패가 된 자동 발주는 저절로 나가지 않으므로 뺄 수 있다.
  IF NEW.actor_type<>'owner' OR NOT public.so_handoff_direct_batch(s,NEW.batch_id) THEN RAISE EXCEPTION '파일로 전할 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
  -- 대체된 판을 받은 기록도 센다. 이미 전한 파일의 주문이 다음 발주로 또 나가지 않게 한다.
  IF b.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN
   RAISE EXCEPTION '발주 파일을 받은 차수는 뺄 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-05' OR NEW.domain='cancel' AND NEW.from_state='감지됨' THEN
  -- 답을 기다리는 취소(DB.md §23.5). 전송중에도 같다. 차수가 전달됐거나 판이 대체됐으면 답한 것이다.
  IF NEW.claim_id IS NOT NULL THEN SELECT order_item_id INTO item FROM public.claims WHERE seller_id=s AND id=NEW.claim_id;
  ELSE SELECT order_item_id INTO item FROM public.fulfillment_runs WHERE seller_id=s AND id=NEW.fulfillment_id; END IF;
  IF EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files x ON x.seller_id=m.seller_id AND x.asset_id=m.asset_id AND x.superseded_at IS NULL
    JOIN public.purchase_orders p ON p.seller_id=x.seller_id AND p.id=x.batch_id AND p.delivered_at IS NULL JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id
    WHERE m.seller_id=s AND m.order_item_id=item
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR public.so_handoff_removed_by_exchange(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$$;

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
    AND NOT public.so_line_left_out(p_seller,l.id));
END $$;



ALTER TABLE public.claims
 ADD COLUMN cancel_replacement_run_id uuid,
 ADD COLUMN replacement_cancel_confirmed_at timestamptz,
 ADD CONSTRAINT claims_cancel_replacement_run FOREIGN KEY(seller_id,order_item_id,cancel_replacement_run_id)
  REFERENCES public.fulfillment_runs(seller_id,order_item_id,id) DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT claims_replacement_cancel_kind CHECK (
  (cancel_replacement_run_id IS NULL OR kind='cancel')
  AND (replacement_cancel_confirmed_at IS NULL OR
    cancel_replacement_run_id IS NOT NULL AND isfinite(replacement_cancel_confirmed_at) AND replacement_cancel_confirmed_at<=observed_at)
 );
CREATE INDEX claims_cancel_replacement_run_idx ON public.claims(seller_id,order_item_id,cancel_replacement_run_id)
 WHERE cancel_replacement_run_id IS NOT NULL;
CREATE UNIQUE INDEX claims_replacement_cancel_confirmed_once_idx ON public.claims(seller_id,cancel_replacement_run_id)
 WHERE replacement_cancel_confirmed_at IS NOT NULL;

COMMENT ON COLUMN public.claims.cancel_replacement_run_id IS '이 취소 회차의 대상이었던 자체 생성 재발송 이행. 같은 판매자·상품주문에 고정한다.';
COMMENT ON COLUMN public.claims.replacement_cancel_confirmed_at IS '그 취소 회차로 판매처 취소 완료를 처음 읽은 시각.';

CREATE FUNCTION public.so_bind_replacement_cancel() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$
DECLARE candidate uuid;
BEGIN
 IF TG_OP='UPDATE' AND OLD.cancel_replacement_run_id IS NOT NULL THEN
  IF NEW.cancel_replacement_run_id IS DISTINCT FROM OLD.cancel_replacement_run_id
   OR OLD.replacement_cancel_confirmed_at IS NOT NULL
      AND NEW.replacement_cancel_confirmed_at IS DISTINCT FROM OLD.replacement_cancel_confirmed_at THEN
   RAISE EXCEPTION '취소 회차의 재발송과 처음 확인한 완료 시각 변경 금지' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
  END IF;
 ELSIF NEW.kind='cancel' AND (TG_OP='INSERT' OR OLD.closed_at IS NULL) THEN
  -- aa_claim_retention_lock에서 같은 상품주문을 먼저 잠근다.
  SELECT r.id INTO candidate FROM public.fulfillment_runs r
  WHERE r.seller_id=NEW.seller_id AND r.order_item_id=NEW.order_item_id AND r.kind='replacement'
    AND r.created_at<=NEW.created_at
    AND (r.ended_at IS NULL AND r.state IN ('신규','매칭필요','발주대기','발주보류','발주전송됨','공급사확인','공급사불가','출고중지요청','출고중지됨')
      OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=r.seller_id AND e.fulfillment_id=r.id
       AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-34')))
  ORDER BY r.created_at DESC,r.id DESC LIMIT 1;
  IF NEW.cancel_replacement_run_id IS NOT NULL AND NEW.cancel_replacement_run_id IS DISTINCT FROM candidate THEN
   RAISE EXCEPTION '취소의 대상은 송장을 받기 전의 해당 재발송이어야 함' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
  END IF;
  NEW.cancel_replacement_run_id:=candidate;
 ELSIF NEW.cancel_replacement_run_id IS NOT NULL THEN
  RAISE EXCEPTION '이미 끝난 취소의 재발송 귀속 변경 금지' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
 END IF;
 IF NEW.replacement_cancel_confirmed_at>clock_timestamp() THEN
  RAISE EXCEPTION '판매처 취소 완료를 확인한 시각은 앞날일 수 없음' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_confirmation';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_bind_replacement_cancel() FROM PUBLIC;
CREATE TRIGGER ac_bind_replacement_cancel BEFORE INSERT OR UPDATE OF cancel_state,cancel_replacement_run_id,replacement_cancel_confirmed_at
 ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_bind_replacement_cancel();

-- CAN-39를 연 바로 그 재발송이 나중에 교환 결과로 먼저 끝났다는 이력.
CREATE FUNCTION public.so_replacement_cancel_stock_exit(p_seller uuid,p_cancel uuid,p_run uuid) RETURNS xid8
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$
 SELECT o.transaction_id FROM public.fulfillment_runs r
 JOIN public.state_events o ON o.seller_id=r.seller_id AND o.fulfillment_id=r.id AND o.transition_id='TRN-ORD-42'
 JOIN public.state_events k ON k.seller_id=r.seller_id AND k.claim_id=r.replacement_claim_id
  AND k.transaction_id=o.transaction_id AND k.occurred_at=o.occurred_at AND k.transition_id IN ('TRN-RET-05','TRN-RET-09','TRN-RET-25')
 WHERE r.seller_id=p_seller AND r.id=p_run AND r.stopped_at=o.occurred_at
  AND EXISTS(SELECT 1 FROM (
   SELECT e.transition_id FROM public.state_events e WHERE e.seller_id=p_seller AND e.claim_id=p_cancel
    AND e.recorded_at<o.recorded_at ORDER BY e.aggregate_version DESC LIMIT 1
  ) a WHERE a.transition_id='TRN-CAN-39')
 $$;
REVOKE ALL ON FUNCTION public.so_replacement_cancel_stock_exit(uuid,uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.so_replacement_cancel_retention_fixed(p_seller uuid,p_claim uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$
 SELECT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=p_seller AND c.id=p_claim AND c.cancel_replacement_run_id IS NOT NULL AND (
  public.so_replacement_cancel_stock_exit(c.seller_id,c.id,c.cancel_replacement_run_id) IS NOT NULL
  OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
   AND e.transition_id IN ('TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'))
 ))
 $$;
REVOKE ALL ON FUNCTION public.so_replacement_cancel_retention_fixed(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.so_cancel_used_connected_delivery(p_seller uuid,p_run uuid) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT coalesce((
  SELECT p.channel_snapshot='trade_link' AND d.confirmation_kind<>'seller_mark' AND d.provider_event_id IS NOT NULL
  FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  JOIN public.delivery_attempts d ON d.seller_id=p.seller_id AND d.id=p.delivery_attempt_id
  WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND p.delivered_at IS NOT NULL
  ORDER BY p.delivered_at DESC,l.created_at DESC,l.id LIMIT 1
 ),false)
 $$;
REVOKE ALL ON FUNCTION public.so_cancel_used_connected_delivery(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.so_stop_delivery_reply_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$
BEGIN
 -- 이행과 취소가 공유하는 상품주문을 잠근 상태에서 현재 판을 확인한다.
 PERFORM 1 FROM public.order_items i JOIN public.fulfillment_runs r
  ON r.seller_id=i.seller_id AND r.order_item_id=i.id
 WHERE r.seller_id=NEW.seller_id AND r.id=NEW.fulfillment_id FOR UPDATE OF i;
 IF NOT EXISTS(
  SELECT 1 FROM public.state_events mark
  JOIN public.claims c ON c.seller_id=mark.seller_id AND c.id=mark.claim_id
  JOIN public.fulfillment_runs r ON r.seller_id=c.seller_id AND r.order_item_id=c.order_item_id
  WHERE mark.seller_id=NEW.seller_id AND mark.id=NEW.stop_delivery_event_id AND mark.transition_id='TRN-CAN-24'
   AND c.kind='cancel' AND c.cancel_state='출고확인중' AND c.closed_at IS NULL AND c.version=mark.aggregate_version
   AND r.id=NEW.fulfillment_id AND r.state='출고중지됨' AND r.version=NEW.aggregate_version
   AND r.id=coalesce(c.cancel_replacement_run_id,(SELECT f.id FROM public.so_original_run(c.seller_id,c.order_item_id) f))
 ) THEN
  RAISE EXCEPTION '출고 중지 회신에는 현재 취소 회차와 해당 이행의 전달 사건 필요'
   USING ERRCODE='23514',CONSTRAINT='stop_delivery_reply_scope';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_stop_delivery_reply_guard() FROM PUBLIC;
CREATE TRIGGER stop_delivery_reply BEFORE INSERT ON public.state_events
 FOR EACH ROW WHEN (NEW.stop_delivery_event_id IS NOT NULL) EXECUTE FUNCTION public.so_stop_delivery_reply_guard();

-- 현재 취소의 직접 전달을 참조하는 종결 직전 회신만 근거가 된다.
CREATE FUNCTION public.so_cancel_manual_stop_reply(p_seller uuid,p_claim uuid,p_run uuid,p_cancel_version bigint,p_stop_version bigint) RETURNS boolean
 LANGUAGE sql STABLE SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT EXISTS(
  SELECT 1 FROM public.state_events mark
  JOIN public.state_events reply ON reply.seller_id=mark.seller_id AND reply.fulfillment_id=p_run
   AND reply.aggregate_version=p_stop_version-1 AND reply.transition_id='TRN-ORD-14'
   AND reply.stop_delivery_event_id=mark.id
  WHERE mark.seller_id=p_seller AND mark.claim_id=p_claim
   AND mark.aggregate_version=p_cancel_version-1 AND mark.transition_id='TRN-CAN-24'
 )
 $$;
REVOKE ALL ON FUNCTION public.so_cancel_manual_stop_reply(uuid,uuid,uuid,bigint,bigint) FROM PUBLIC;

CREATE FUNCTION public.so_replacement_cancel_end_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp'
 AS $$
DECLARE
 s uuid:=NEW.seller_id;
 t text:=NEW.transition_id;
 x xid8:=NEW.transaction_id;
 closing text[]:=ARRAY['TRN-CAN-01','TRN-CAN-09','TRN-CAN-21','TRN-CAN-29','TRN-CAN-40','TRN-CAN-45','TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 return_to_sender text[]:=ARRAY['TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 stops text[]:=ARRAY['TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-34'];
 r public.fulfillment_runs;
 c public.claims;
 e public.state_events;
 o public.state_events;
 k public.state_events;
 stock_exit xid8;
 prior text;
 connected_delivery boolean;
 had_arrival boolean;
BEGIN
 IF NEW.domain='cancel' THEN
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=NEW.claim_id;
  IF c.cancel_replacement_run_id IS NULL THEN
   IF t=ANY(return_to_sender) THEN
    RAISE EXCEPTION '취소 완료 원천이 되는 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
   END IF;
   IF t='TRN-CAN-45' THEN
    SELECT * INTO r FROM public.so_original_run(s,c.order_item_id);
    SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
     AND v.transaction_id=x AND v.transition_id='TRN-ORD-28' AND v.occurred_at=NEW.occurred_at;
    IF NEW.actor_type<>'owner' OR c.origin<>'channel' OR public.so_cancel_used_connected_delivery(s,r.id)
     OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,NEW.aggregate_version,o.aggregate_version) THEN
     RAISE EXCEPTION '직접 전한 일반 발주의 취소 완료에는 해당 이행의 출고 중지 회신과 종결 필요'
      USING ERRCODE='23514',CONSTRAINT='cancel_manual_stop_basis';
    END IF;
   END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=c.cancel_replacement_run_id;
 ELSIF NEW.domain='fulfillment' THEN
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id;
  IF r.kind IS DISTINCT FROM 'replacement' THEN RETURN NULL; END IF;
 ELSE
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.replacement_claim_id=NEW.claim_id
   ORDER BY f.created_at DESC,f.id DESC LIMIT 1;
  IF r.id IS NULL THEN
   RAISE EXCEPTION '취소로 닫을 교환의 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
 END IF;

 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=r.order_item_id FOR UPDATE;
 IF t='TRN-ORD-42' THEN
  IF EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
    AND q.cancel_replacement_run_id=r.id AND q.closed_at IS NULL
    AND q.replacement_cancel_confirmed_at<=NEW.recorded_at) THEN
   RAISE EXCEPTION '취소 완료를 먼저 읽은 품절 재발송은 취소와 교환을 함께 닫아야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  RETURN NULL;
 END IF;
 IF t='TRN-CAN-42' THEN
  IF r.stopped_at IS NULL AND r.state NOT IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료','수취인가림') THEN
   RAISE EXCEPTION '송장을 받기 전의 취소는 교환 재발송의 이행으로 판단' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.domain='cancel' AND NOT (t=ANY(closing)) THEN
  IF t='TRN-CAN-02' AND r.state<>'발주보류'
   AND NOT public.so_event_beside(s,NULL,r.id,ARRAY['TRN-ORD-07']) THEN
   RAISE EXCEPTION '보내기 전 재발송의 취소에는 발주보류 필요'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF NEW.to_state IN ('고객철회됨','취소거부됨') AND r.state='발주보류'
   AND EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.id=r.replacement_claim_id
       AND q.return_state='재발송대기' AND q.exchange_outcome IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
       AND q.id NOT IN (c.id,r.replacement_claim_id) AND q.closed_at IS NULL) THEN
   RAISE EXCEPTION '취소가 철회·거부된 재발송의 발주보류를 함께 해제해야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_resume';
  END IF;
  RETURN NULL;
 END IF;

 IF NEW.domain='cancel' THEN
  e:=NEW;
 ELSE
  SELECT ce.* INTO e FROM public.claims q JOIN public.state_events ce ON ce.seller_id=q.seller_id AND ce.claim_id=q.id
  WHERE q.seller_id=s AND q.order_item_id=r.order_item_id AND q.cancel_replacement_run_id=r.id
   AND ce.transaction_id=x AND ce.occurred_at=NEW.occurred_at AND ce.transition_id=ANY(closing);
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=e.claim_id;
 END IF;
 IF e.id IS NULL OR c.replacement_cancel_confirmed_at IS NULL OR c.origin<>'channel'
   OR c.replacement_cancel_confirmed_at>e.recorded_at THEN
  RAISE EXCEPTION '같은 취소 회차가 판매처에서 완료된 관측 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_confirmation';
 END IF;

 stock_exit:=public.so_replacement_cancel_stock_exit(s,c.id,r.id);
 SELECT v.transition_id INTO prior FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=c.id
  AND v.aggregate_version<e.aggregate_version ORDER BY v.aggregate_version DESC LIMIT 1;

 IF stock_exit IS NOT NULL AND stock_exit<>x AND prior='TRN-CAN-39' AND e.transition_id IN ('TRN-CAN-09','TRN-CAN-49') THEN
  -- 교환 결과에 따른 종결과 그 뒤 취소 완료를 가른다. 이미 끝난 두 축은 다시 쓰지 않는다.
  NULL;
 ELSE
  SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=ANY(stops);
  SELECT * INTO k FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=CASE o.transition_id WHEN 'TRN-ORD-19' THEN 'TRN-RET-05' ELSE 'TRN-RET-28' END;
  IF o.id IS NULL OR k.id IS NULL OR r.stopped_at IS DISTINCT FROM o.occurred_at THEN
   RAISE EXCEPTION '취소·교환·재발송 종결을 같은 시각의 한 transaction에 저장'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  IF (CASE e.transition_id
    WHEN 'TRN-CAN-01' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-34')
    WHEN 'TRN-CAN-40' THEN o.transition_id='TRN-ORD-19'
    WHEN 'TRN-CAN-48' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-34')
    WHEN 'TRN-CAN-21' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-45' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-29' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-50' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-51' THEN o.transition_id='TRN-ORD-28'
    ELSE CASE prior WHEN 'TRN-CAN-39' THEN o.transition_id='TRN-ORD-19'
     WHEN 'TRN-CAN-02' THEN o.transition_id='TRN-ORD-07'
     ELSE prior IN ('TRN-CAN-04','TRN-CAN-07','TRN-CAN-25') AND o.transition_id='TRN-ORD-28' END
   END) IS NOT TRUE THEN
   RAISE EXCEPTION '재발송이 멈춘 근거와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF e.transition_id IN ('TRN-CAN-21','TRN-CAN-45','TRN-CAN-50') THEN
   connected_delivery:=public.so_cancel_used_connected_delivery(s,r.id);
  END IF;
  IF (e.transition_id='TRN-CAN-45' AND (e.actor_type<>'owner' OR connected_delivery
         OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version)))
    OR (e.transition_id='TRN-CAN-21' AND (prior IS NULL OR prior NOT IN ('TRN-CAN-03','TRN-CAN-20') OR NOT connected_delivery))
    OR (e.transition_id='TRN-CAN-50' AND (CASE WHEN connected_delivery THEN prior IN ('TRN-CAN-03','TRN-CAN-20')
        ELSE e.actor_type='owner' AND public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version) END) IS NOT TRUE) THEN
   RAISE EXCEPTION '재발송 출고 중지 확인 경로와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF o.transition_id='TRN-ORD-19' AND NOT EXISTS(
   SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
    AND v.transition_id='TRN-RET-08' AND v.aggregate_version<k.aggregate_version
  ) THEN
   RAISE EXCEPTION '품절 취소는 교환이 품절로 판매처처리대기에 돌아온 뒤 가능'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
    AND v.aggregate_version<o.aggregate_version AND v.to_state='송장수령') THEN
   RAISE EXCEPTION '송장을 이미 받은 재발송은 취소와 함께 미전송으로 끝낼 수 없음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.so_original_run(s,r.order_item_id) f WHERE f.dispatched_confirmed_at IS NOT NULL) THEN
  RAISE EXCEPTION '재발송 취소 완료의 원 상품 출고 기록 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
 END IF;
 SELECT EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
   AND v.transition_id IN ('TRN-RET-02','TRN-RET-03','TRN-RET-19','TRN-RET-20')
   AND v.recorded_at<=c.replacement_cancel_confirmed_at) INTO had_arrival;
 IF had_arrival=(e.transition_id=ANY(return_to_sender)) THEN
  RAISE EXCEPTION '같은 교환 회차의 원 상품 도착·검수 여부와 취소 완료 전이가 맞지 않음'
   USING ERRCODE='23514',CONSTRAINT='replacement_cancel_recovery_evidence';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_replacement_cancel_end_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER replacement_cancel_end AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW WHEN (
  NEW.transition_id IN ('TRN-RET-28','TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-34','TRN-ORD-42',
   'TRN-CAN-01','TRN-CAN-02','TRN-CAN-09','TRN-CAN-21','TRN-CAN-29','TRN-CAN-40','TRN-CAN-42','TRN-CAN-45','TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51')
  OR NEW.domain='cancel' AND NEW.to_state IN ('고객철회됨','취소거부됨')
 ) EXECUTE FUNCTION public.so_replacement_cancel_end_guard();

CREATE OR REPLACE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON public.claims
 FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at,exchange_outcome,exchange_outcome_at,return_observed_state,cancel_replacement_run_id,replacement_cancel_confirmed_at');

CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
('TRN-RET-28','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-CAN-45','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-48','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-49','cancel','판매처처리가능','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-50','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-51','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-PO-33','batch','전달실패','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-34','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-35','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-36','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-37','batch','무응답','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-38','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-39','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-40','batch','확인완료','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-41','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-42','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-ORD-35','fulfillment','발주대기','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-36','fulfillment','발주보류','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-45','fulfillment','송장수령','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-44','fulfillment','송장오류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-38','cancel','출고됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-39','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-40','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-42','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-43','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-44','cancel','감지됨','감지됨','claims','cancel_state','claim_id'),
('TRN-CAN-47','cancel','판매자확인필요','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-ORD-46','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-47','fulfillment','발주보류','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-32','cancel','감지됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-33','cancel','판매처처리가능','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-34','cancel','출고확인중','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-35','cancel','판매자전달대기','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-36','cancel','판매자확인필요','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-37','cancel','판매자전달대기','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-38','fulfillment','출고중지요청','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-39','fulfillment','출고중지됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-30','batch','전송전확인','확인완료','purchase_orders','state','batch_id'),
('TRN-CAN-28','cancel','감지됨','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-29','cancel','판매자확인필요','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-30','cancel','판매자확인필요','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-34','fulfillment','매칭필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-JOB-20','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-21','job','재시도대기','건너뜀','jobs','state','job_id'),
('TRN-EXC-12','exception','담당중','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-10','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-CON-01','connection','미연결','확인중','channel_connections','state','connection_id'),
('TRN-CON-02','connection','확인중','연결됨','channel_connections','state','connection_id'),
('TRN-CON-03','connection','확인중','연결실패','channel_connections','state','connection_id'),
('TRN-CON-04','connection','연결실패','확인중','channel_connections','state','connection_id'),
('TRN-CON-05','connection','연결됨','만료임박','channel_connections','state','connection_id'),
('TRN-CON-06','connection','만료임박','연결됨','channel_connections','state','connection_id'),
('TRN-CON-07','connection','만료임박','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-08','connection','연결됨','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-09','connection','재인증필요','확인중','channel_connections','state','connection_id'),
('TRN-CON-10','connection','연결됨','해제됨','channel_connections','state','connection_id'),
('TRN-CON-11','connection','재인증필요','해제됨','channel_connections','state','connection_id'),
('TRN-JOB-01','job','예약됨','실행중','jobs','state','job_id'),
('TRN-JOB-02','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-03','job','예약됨','에이전트대기','jobs','state','job_id'),
('TRN-JOB-04','job','에이전트대기','실행중','jobs','state','job_id'),
('TRN-JOB-05','job','에이전트대기','건너뜀','jobs','state','job_id'),
('TRN-JOB-06','job','에이전트대기','실패','jobs','state','job_id'),
('TRN-JOB-07','job','실행중','성공','jobs','state','job_id'),
('TRN-JOB-08','job','실행중','부분성공','jobs','state','job_id'),
('TRN-JOB-09','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-JOB-10','job','재시도대기','실행중','jobs','state','job_id'),
('TRN-JOB-11','job','재시도대기','실패','jobs','state','job_id'),
('TRN-JOB-12','job','실행중','사람확인대기','jobs','state','job_id'),
('TRN-JOB-13','job','사람확인대기','실행중','jobs','state','job_id'),
('TRN-JOB-14','job','사람확인대기','실패','jobs','state','job_id'),
('TRN-JOB-15','job','실행중','결과확인필요','jobs','state','job_id'),
('TRN-JOB-16','job','결과확인필요','성공','jobs','state','job_id'),
('TRN-JOB-17','job','결과확인필요','실행중','jobs','state','job_id'),
('TRN-JOB-18','job','결과확인필요','실패','jobs','state','job_id'),
('TRN-JOB-19','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-ORD-01','fulfillment','신규','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-02','fulfillment','신규','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-03','fulfillment','매칭필요','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-04','fulfillment','신규','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-05','fulfillment','발주대기','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-06','fulfillment','발주보류','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-07','fulfillment','발주보류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-08','fulfillment','발주대기','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-09','fulfillment','발주전송됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-10','fulfillment','발주전송됨','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-11','fulfillment','공급사확인','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-12','fulfillment','발주전송됨','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-13','fulfillment','공급사확인','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-14','fulfillment','출고중지요청','출고중지됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-15','fulfillment','출고중지요청','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-16','fulfillment','발주전송됨','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-17','fulfillment','공급사확인','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-18','fulfillment','공급사불가','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-19','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-20','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-21','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-22','fulfillment','송장수령','송장오류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-23','fulfillment','송장오류','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-24','fulfillment','송장반영중','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-25','fulfillment','송장반영중','반영확인필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-26','fulfillment','반영확인필요','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-27','fulfillment','반영확인필요','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-28','fulfillment','출고중지됨','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-29','fulfillment','출고중지됨','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-30','fulfillment','출고중지요청','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-31','fulfillment','송장수령','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-32','fulfillment','발송처리완료','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-33','fulfillment','이행중단','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-01','batch','차수열림','전송전확인','purchase_orders','state','batch_id'),
('TRN-PO-02','batch','전송전확인','검토대기','purchase_orders','state','batch_id'),
('TRN-PO-03','batch','전송전확인','전송중','purchase_orders','state','batch_id'),
('TRN-PO-04','batch','검토대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-05','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-06','batch','전송중','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-07','batch','전송중','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-08','batch','전달실패','전송중','purchase_orders','state','batch_id'),
('TRN-PO-09','batch','전송중','사람확인대기','purchase_orders','state','batch_id'),
('TRN-PO-10','batch','사람확인대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-11','batch','전달됨','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-12','batch','전달됨','무응답','purchase_orders','state','batch_id'),
('TRN-PO-13','batch','무응답','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-14','batch','무응답','전송중','purchase_orders','state','batch_id'),
('TRN-PO-15','batch','전송전확인','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-16','batch','사람확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-17','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-18','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-19','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-20','batch','판매자발송대기','방확인대기','purchase_orders','state','batch_id'),
('TRN-PO-21','batch','방확인대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-22','batch','방확인대기','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-23','batch','판매자발송대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-24','batch','방확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-25','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-26','batch','확인완료','링크잠김','purchase_orders','state','batch_id'),
('TRN-PO-27','batch','링크잠김','링크만료','purchase_orders','state','batch_id'),
('TRN-PO-28','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-29','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-CAN-01','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-02','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-03','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-04','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-05','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-06','cancel','출고확인중','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-07','cancel','판매자확인필요','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-08','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-09','cancel','판매처처리가능','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-10','cancel','출고됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-17','cancel','감지됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-18','cancel','판매처처리가능','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-19','cancel','출고확인중','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-20','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-21','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-22','cancel','출고됨','출고후취소확인','claims','cancel_state','claim_id'),
('TRN-CAN-23','cancel','감지됨','판매자전달대기','claims','cancel_state','claim_id'),
('TRN-CAN-24','cancel','판매자전달대기','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-25','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-26','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-27','cancel','판매자전달대기','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-RET-01','return','접수감지','회수진행','claims','return_state','claim_id'),
('TRN-RET-02','return','회수진행','검수대기','claims','return_state','claim_id'),
('TRN-RET-03','return','검수대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-04','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-05','return','판매처처리대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-06','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-07','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-08','return','재발송대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-09','return','판매처처리대기','거부완료','claims','return_state','claim_id'),
('TRN-RET-15','return','접수감지','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-16','return','회수진행','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-17','return','접수감지','판매자회수안내대기','claims','return_state','claim_id'),
('TRN-RET-18','return','판매자회수안내대기','회수진행','claims','return_state','claim_id'),
('TRN-RET-19','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-21','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-23','return','판매자회수안내대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-24','return','검수대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-25','return','판매처처리대기','고객철회됨','claims','return_state','claim_id'),
('TRN-EXC-01','exception','열림','담당중','exceptions','state','exception_id'),
('TRN-EXC-02','exception','담당중','해결됨','exceptions','state','exception_id'),
('TRN-EXC-03','exception','담당중','열림','exceptions','state','exception_id'),
('TRN-EXC-04','exception','열림','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-05','exception','열림','긴급','exceptions','state','exception_id'),
('TRN-EXC-06','exception','긴급','담당중','exceptions','state','exception_id'),
('TRN-EXC-07','exception','긴급','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-08','exception','열림','미룸','exceptions','state','exception_id'),
('TRN-EXC-09','exception','미룸','열림','exceptions','state','exception_id'),
('TRN-EXC-10','exception','미룸','긴급','exceptions','state','exception_id'),
('TRN-EXC-11','exception','미룸','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-01','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-INT-02','intake','확인필요','결제대기','intakes','state','intake_id'),
('TRN-INT-03','intake','결제대기','등록됨','intakes','state','intake_id'),
('TRN-INT-04','intake','확인필요','등록됨','intakes','state','intake_id'),
('TRN-INT-05','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-INT-06','intake','결제대기','폐기됨','intakes','state','intake_id'),
('TRN-INT-07','intake','접수됨','결제대기','intakes','state','intake_id'),
('TRN-INT-08','intake','접수됨','등록됨','intakes','state','intake_id'),
('TRN-INT-09','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-MAP-01','listing','발견됨','제안있음','sales_listings','mapping_state','listing_id'),
('TRN-MAP-02','listing','발견됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-03','listing','제안있음','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-04','listing','제안있음','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-05','listing','연결됨','재확인필요','sales_listings','mapping_state','listing_id'),
('TRN-MAP-06','listing','재확인필요','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-07','listing','연결됨','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-AI-01','ai_task','대기','제안도착','ai_tasks','state','ai_task_id'),
('TRN-AI-02','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-AI-03','ai_task','제안도착','반영됨','ai_tasks','state','ai_task_id'),
('TRN-AI-04','ai_task','제안도착','폐기됨','ai_tasks','state','ai_task_id'),
('TRN-AI-05','ai_task','대기','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-06','ai_task','제안도착','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-07','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-PRD-11','sale_option','판매옵션상세','판매옵션상세','sale_options','name','sale_option_id'),
('TRN-DEV-01','device','미등록','등록대기','runner_devices','state','device_id'),
('TRN-DEV-01','registration','미등록','등록대기','runner_registrations','state','registration_id'),
('TRN-DEV-02','device','등록대기','연결됨','runner_devices','state','device_id'),
('TRN-DEV-02','registration','등록대기','연결됨','runner_registrations','state','registration_id'),
('TRN-DEV-03','device','등록대기','미등록','runner_devices','state','device_id'),
('TRN-DEV-03','registration','등록대기','미등록','runner_registrations','state','registration_id'),
('TRN-DEV-04','device','연결됨','꺼짐','runner_devices','state','device_id'),
('TRN-DEV-05','device','꺼짐','연결됨','runner_devices','state','device_id'),
('TRN-DEV-06','device','연결됨','업데이트필요','runner_devices','state','device_id'),
('TRN-DEV-07','device','연결됨','회수됨','runner_devices','state','device_id'),
('TRN-DEV-08','device','업데이트필요','연결됨','runner_devices','state','device_id'),
('TRN-DEV-09','device','꺼짐','회수됨','runner_devices','state','device_id'),
('TRN-DEV-10','device','업데이트필요','회수됨','runner_devices','state','device_id'),
('TRN-DEV-11','device','꺼짐','업데이트필요','runner_devices','state','device_id')
$$;

CREATE OR REPLACE FUNCTION public.so_exchange_run_pairs() RETURNS TABLE(claim_transitions text[], run_transitions text[], same_time boolean, claim_only text, run_only text)
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ VALUES
 (ARRAY['TRN-RET-28'],ARRAY['TRN-ORD-07','TRN-ORD-28','TRN-ORD-34'],true,'취소로 끝낸 교환은 같은 시각의 재발송 이행중단과 함께 저장',NULL),
 (ARRAY['TRN-RET-07'],ARRAY['TRN-ORD-45'],true,'교환의 정상 종료는 같은 시각의 TRN-ORD-45와 함께 저장','재발송 건의 정상 종료는 같은 시각의 TRN-RET-07과 함께 저장'),
 (ARRAY['TRN-RET-05','TRN-RET-09','TRN-RET-25'],ARRAY['TRN-ORD-42'],true,NULL,'재발송하지 않는 이행중단은 같은 시각에 끝난 교환과 함께 저장'),
 (ARRAY['TRN-RET-08'],ARRAY['TRN-ORD-16','TRN-ORD-17'],false,'교환 불가는 재발송 건의 품절과 함께 저장','재발송 건의 품절은 TRN-RET-08과 함께 저장'),
 (ARRAY['TRN-RET-21'],ARRAY['TRN-ORD-18'],false,'다시 재발송을 기다리는 교환은 TRN-ORD-18과 함께 저장','재발송 건의 대체 공급처는 TRN-RET-21과 함께 저장') $$;

CREATE OR REPLACE FUNCTION public.so_exchange_run_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; dom text:=''; reached text; at timestamptz; item uuid; claim uuid; c public.claims; r public.fulfillment_runs; p record; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN item:=NEW.order_item_id; claim:=NEW.replacement_claim_id;
 ELSE t:=NEW.transition_id; dom:=NEW.domain; reached:=NEW.to_state; at:=NEW.occurred_at;
  IF dom='return' THEN claim:=NEW.claim_id; SELECT x.order_item_id INTO item FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
  ELSE SELECT x.order_item_id,x.replacement_claim_id INTO item,claim FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id; END IF;
 END IF;
 IF claim IS NULL THEN
  IF t IN ('TRN-ORD-42','TRN-ORD-45') THEN RAISE EXCEPTION '우리가 만든 교환 재발송 건만 가능한 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 교환과 재발송을 고치는 두 세션이 모두 지나는 상품주문 행을 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 SELECT * INTO c FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
 -- 이 교환의 재발송 건. 사건이 재발송 건의 것이면 그 건이고, 클레임의 것이면 살아 있는 것, 마지막에 만든 것 차례다. 앞 교환의 재발송은 다른 클레임이라 섞이지 않는다.
 IF dom='fulfillment' THEN SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id;
 ELSE SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=claim ORDER BY (x.stopped_at IS NULL) DESC,x.created_at DESC,x.id LIMIT 1; END IF;

 IF t IN ('TRN-RET-06','TRN-RET-07','TRN-RET-08','TRN-RET-21','TRN-RET-28') AND c.kind<>'exchange' THEN RAISE EXCEPTION '교환만 재발송을 기다릴 수 있음' USING ERRCODE='23514'; END IF;
 -- 종결 시각에서 가림 기한을 센다. 취소와 같은 까닭으로 주문한 때보다 하루 넘게 이른 시각은 받지 않는다(§29.5).
 IF dom='return' AND reached=ANY(public.so_claim_terminal_states()) AND at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN
  RAISE EXCEPTION '반품과 교환의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
 -- 거부, 반품 전환, 철회로 끝났다는 값이 있던 교환은 정상 종료로 닫지 않는다. 이 transaction에서 비웠어도 들어올 때의 값으로 본다.
 IF t='TRN-RET-07' AND EXISTS(SELECT 1 FROM public.claim_exchange_outcomes h WHERE h.seller_id=s AND h.claim_id=claim AND h.outcome IN ('rejected','returned','withdrawn')
   AND (h.transaction_id=pg_current_xact_id() OR NOT EXISTS(SELECT 1 FROM public.claim_exchange_outcomes n WHERE n.seller_id=s AND n.claim_id=claim AND n.transaction_id<>pg_current_xact_id() AND n.recorded_at>h.recorded_at))) THEN
  RAISE EXCEPTION '판매처가 교환 완료가 아닌 결과를 알린 교환은 정상 종료로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 -- 재발송 건이 없는 교환의 정상 종료는 짝 없이 받는다. 판매처가 재발송을 새 주문으로 만든 교환이다(§32.11). 품절로 돌아옴(08)과 대체 공급처(21)는 재발송 건이 없으면 짝이 없어 거부된다.
 IF r.id IS NULL AND t='TRN-RET-07' THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.so_exchange_run_pairs() x WHERE t=ANY(x.claim_transitions||x.run_transitions);
 IF FOUND THEN
  IF dom='return' THEN
   IF p.claim_only IS NOT NULL AND NOT public.so_event_beside(s,NULL,r.id,p.run_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.claim_only USING ERRCODE='23514'; END IF;
  ELSIF p.run_only IS NOT NULL AND NOT public.so_event_beside(s,c.id,NULL,p.claim_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.run_only USING ERRCODE='23514'; END IF;
 END IF;
 -- 아래는 재발송 건이 있는 교환만 본다. 승인을 읽은 적 없이 끝난 교환은 여기까지다.
 IF r.id IS NULL THEN RETURN NULL; END IF;

 IF t IN ('TRN-ORD-20','TRN-ORD-21') THEN RAISE EXCEPTION '교환 재발송 건의 송장은 판매처에 반영하지 않음' USING ERRCODE='23514';
 ELSIF dom='fulfillment' AND reached='발송처리완료' AND t<>'TRN-ORD-45' THEN RAISE EXCEPTION '교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남' USING ERRCODE='23514'; END IF;
 IF t='TRN-ORD-45' AND NOT EXISTS(SELECT 1 FROM public.shipments h WHERE h.seller_id=s AND h.fulfillment_id=r.id AND h.superseded_at IS NULL) THEN RAISE EXCEPTION '재발송 건의 정상 종료에는 지금 송장이 필요' USING ERRCODE='23514'; END IF;
 -- 아래 둘은 마지막 상태다. 짝의 사건을 앞의 것과 맞춘 뒤 한 transaction에서 더 옮긴 묶음도 여기서 본다.
 IF c.return_state=ANY(public.so_claim_terminal_states()) AND EXISTS(SELECT 1 FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=c.id AND num_nonnulls(x.dispatched_confirmed_at,x.stopped_at)=0) THEN
  RAISE EXCEPTION '끝나지 않은 재발송 건이 있는 교환은 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 IF c.return_state='재발송대기' AND r.state='공급사불가' THEN RAISE EXCEPTION '품절인 재발송 건의 교환은 대체 공급처를 정해야 재발송을 기다림' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; done boolean:=false; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; replacement uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  done:=NEW.to_state='취소완료'; ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id,c.cancel_replacement_run_id INTO item,replacement FROM public.claims c WHERE c.seller_id=s AND c.id=one;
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

 -- 원 이행은 발송으로 끝났고 재발송은 앞에서 이미 이행중단으로 끝난 주문이다. 끝난 재발송은 이 취소의 근거가 아니고 그 출고 중지를 물을 것도 없다. 감지됨을 떠나는 길은 TRN-CAN-42와 고객 철회(17), 거부(32)뿐이다. 이 transaction에서 재발송을 함께 끝내는 취소는 지난다.
 IF (leaves AND t NOT IN ('TRN-CAN-17','TRN-CAN-32','TRN-CAN-42') OR done) AND f.dispatched_confirmed_at IS NOT NULL THEN
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  IF shipping.kind='replacement' AND shipping.stopped_at IS NOT NULL
   AND NOT (t='TRN-CAN-09' AND public.so_replacement_cancel_stock_exit(s,one,replacement) IS NOT NULL)
   AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;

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
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 위에서 막았다.
  -- 원 이행을 이 transaction에서 끝냈으면 그 직전 상태가 지금 상태다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  reached:=CASE WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;
  IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN RAISE EXCEPTION '발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF replacement IS NOT NULL THEN
   SELECT r.state INTO reached FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=replacement;
  ELSE reached:=f.state;
  END IF;
  IF (reached='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF NOT public.so_event_beside(s,NULL,coalesce(replacement,f.id),ARRAY['TRN-ORD-19'],NEW.occurred_at) THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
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
 -- 재발송 건을 취소 때문에 끝내는 TRN-ORD-07·19·28도 같다. 먼저 끝내면 판매처가 이미 완료한 취소를 닫을 길이 없고 받는 사람 정보의 기한도 서지 않는다. 교환이 끝난 TRN-ORD-42는 취소가 열려 있어도 받는다.
 IF (stop.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND r.kind='replacement' AND e.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28') AND e.transaction_id=pg_current_xact_id()))
  AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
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

CREATE OR REPLACE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF f.kind='replacement' THEN
  -- 이 경우 원 상품은 이미 출고됐다. 재발송 직전 상태와 세 전이는 별도 검사한다.
  IF NEW.actor_type<>'system' THEN
   RAISE EXCEPTION '매칭 전 재발송의 취소 완료는 시스템 전이' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
 END IF;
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

CREATE OR REPLACE FUNCTION public.so_purge_pii(p_kind text, p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; i intakes; f fulfillment_runs; ev uuid; asset uuid; basis_key text;
BEGIN
  IF p_kind='intake' THEN
    SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 접수 없음' USING ERRCODE='42501'; END IF;
    IF i.state='등록됨' THEN
      -- 등록 사본은 연결 주문 중 가장 이른 가림 기한을 따른다.
      SELECT coalesce(i.pii_purge_due_at,min(retention_base_at)) INTO t FROM order_items WHERE seller_id=s AND order_id=i.registered_order_id;
    ELSE t:=i.pii_purge_due_at; END IF;
    basis_key:=coalesce(i.discard_event_id,i.id)::text;
  ELSIF p_kind='order_item' THEN
    PERFORM 1 FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 상품주문 없음' USING ERRCODE='42501'; END IF;
    PERFORM public.so_refresh_order_retention(p_id);
    SELECT mask_due_at INTO t FROM order_recipients WHERE seller_id=s AND order_item_id=p_id;
    IF NOT FOUND THEN SELECT retention_base_at INTO t FROM order_items WHERE seller_id=s AND id=p_id; END IF;
    -- 동일 기한의 서로 다른 종결 사건을 같은 PII 세대로 합치지 않는다.
    -- 확인 필요로 남은 교환의 결과는 종결 사건이 없어 그 결과의 이력 줄이 근거다.
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM (SELECT e.id FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at AND NOT public.so_cancel_after_stop(s,x.id) AND NOT public.so_replacement_cancel_retention_fixed(s,x.id)))
      UNION ALL SELECT h.id FROM claims x CROSS JOIN LATERAL (SELECT o.id FROM claim_exchange_outcomes o WHERE o.seller_id=x.seller_id AND o.claim_id=x.id ORDER BY o.recorded_at DESC,o.id LIMIT 1) h
        WHERE x.seller_id=s AND x.order_item_id=p_id AND x.exchange_outcome IS NOT NULL) e;
  ELSE RAISE EXCEPTION 'PII 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION 'PII 파기 기한/원 사건 미도래' USING ERRCODE='23514'; END IF;
  IF basis_key IS NULL THEN RAISE EXCEPTION 'PII 파기 원 사건 identity 누락' USING ERRCODE='55000'; END IF;
  IF p_kind='intake' AND i.state='등록됨' THEN
    UPDATE intakes SET pii_purge_due_at=coalesce(pii_purge_due_at,t) WHERE seller_id=s AND id=p_id;
  END IF;
  -- 최초 파기 세대의 파일 기한을 외부 처리 전에 고정해 재취득으로 연장하지 않는다.
  FOR asset IN SELECT asset_id FROM asset_intakes WHERE p_kind='intake' AND seller_id=s AND intake_id=p_id
    UNION SELECT asset_id FROM asset_order_items WHERE p_kind='order_item' AND seller_id=s AND order_item_id=p_id
    UNION SELECT a.asset_id FROM asset_intakes a JOIN intakes x ON x.seller_id=a.seller_id AND x.id=a.intake_id
      JOIN order_items oi ON oi.seller_id=x.seller_id AND oi.order_id=x.registered_order_id WHERE p_kind='order_item' AND oi.seller_id=s AND oi.id=p_id
  LOOP
    IF EXISTS(SELECT 1 FROM file_assets fa WHERE fa.id=asset AND fa.retention_fixed_at IS NULL AND
      p_kind='order_item' AND EXISTS(SELECT 1 FROM order_recipients r WHERE r.seller_id=s AND r.order_item_id=p_id AND r.masked_at IS NOT NULL AND fa.created_at>r.masked_at)
      AND NOT EXISTS(SELECT 1 FROM asset_intakes ai JOIN intakes x ON x.seller_id=ai.seller_id AND x.id=ai.intake_id WHERE ai.seller_id=s AND ai.asset_id=fa.id AND x.pii_purged_at IS NOT NULL)) THEN
      RAISE EXCEPTION '완료 뒤 추가된 PII 자산의 기준 세대 귀속 미확정' USING ERRCODE='55000'; END IF;
    PERFORM public.so_prepare_asset_purge_primitive(asset);
    UPDATE file_assets SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=asset;
  END LOOP;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,p_kind,p_id,'pii_db',t,t,basis_key,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind=p_kind AND target_id=p_id AND stage='pii_db' AND basis_at=t AND basis_event_key=basis_key FOR UPDATE;
  IF p_kind='intake' THEN
    UPDATE intake_lines SET encrypted_recipient=NULL WHERE seller_id=s AND intake_id=p_id;
    UPDATE intakes SET encrypted_original_text=NULL,pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
  ELSE
    UPDATE order_recipients SET encrypted_name=NULL,encrypted_phone=NULL,encrypted_address=NULL,encrypted_postcode=NULL,encrypted_memo=NULL,
      phone_kind=NULL,privacy_state='가림',masked_at=coalesce(masked_at,clock_timestamp()) WHERE seller_id=s AND order_item_id=p_id;
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
    FOR f IN SELECT * FROM fulfillment_runs WHERE seller_id=s AND order_item_id=p_id AND state IN ('발송처리완료','이행중단') ORDER BY id FOR UPDATE LOOP
      ev:=gen_random_uuid();
      UPDATE fulfillment_runs SET state='수취인가림',version=version+1 WHERE id=f.id;
      INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version)
        VALUES(ev,s,'fulfillment',f.id,CASE f.state WHEN '발송처리완료' THEN 'TRN-ORD-32' ELSE 'TRN-ORD-33' END,f.state,'수취인가림','system',t,public.so_retention_policy(),ev,f.version+1);
    END LOOP;
    -- 등록 주문의 접수 사본도 같은 transaction에서 제거한다.
    UPDATE intake_lines l SET encrypted_recipient=NULL FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND l.intake_id=o.intake_id AND l.seller_id=s;
    UPDATE intakes x SET encrypted_original_text=NULL,pii_purge_due_at=coalesce(pii_purge_due_at,t),pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND x.id=o.intake_id AND x.seller_id=s;
  END IF;
  UPDATE retention_steps SET state='completed',completed_at=coalesce(completed_at,clock_timestamp()),attempts=attempts+CASE WHEN state='completed' THEN 0 ELSE 1 END WHERE id=result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.so_recipient_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND NOT public.so_replacement_cancel_retention_fixed(seller_id,id) AND exchange_outcome IS NULL) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT coalesce(closed_at,exchange_outcome_at) FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND NOT public.so_cancel_after_stop(seller_id,id) AND NOT public.so_replacement_cancel_retention_fixed(seller_id,id)
      ) clock_sources;
    END IF;
    IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NULL THEN NEW.mask_due_at:=expected; END IF;
  END IF;
  IF NEW.mask_due_at IS DISTINCT FROM expected AND (TG_OP='INSERT' OR OLD.masked_at IS NULL OR NEW.masked_at IS NULL) THEN
    RAISE EXCEPTION '가림 기한은 원 이행/클레임 사건에서 계산' USING ERRCODE='23514'; END IF;
  IF NEW.masked_at IS NOT NULL AND (NEW.mask_due_at IS NULL OR clock_timestamp()<NEW.mask_due_at OR NEW.masked_at<NEW.mask_due_at) THEN
    RAISE EXCEPTION '미도래 가림 완료 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NOT NULL AND
    (NEW.masked_at IS DISTINCT FROM OLD.masked_at OR NEW.mask_due_at IS DISTINCT FROM OLD.mask_due_at) THEN
    RAISE EXCEPTION '완료된 PII 세대의 가림 증거 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb; again timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    -- 확인 필요로 남은 교환이 5년의 근거였으면 기록의 기한만 다시 센다. 가린 때의 기준과 가린 시각은 그대로다.
    IF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
      again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
      UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
    END IF;
    RETURN;
  END IF;
  -- 이행중단으로 끝난 뒤 새로 읽힌 취소(TRN-CAN-43·44)는 열려 있어도 닫혀도 기한을 바꾸지 않는다.
  -- 승인 뒤 다른 결과로 끝났다는 값이 있는 교환은 재발송대기로 남아도 그 결과의 시각부터 센다. 그 교환에만 쓰고 다른 열린 클레임은 그대로 기다린다.
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND NOT public.so_replacement_cancel_retention_fixed(seller_id,id) AND exchange_outcome IS NULL) THEN
    t:=NULL; basis:=NULL;
  ELSE
    SELECT max(at),jsonb_agg(jsonb_build_object('kind',kind,'id',id,'at',at,'events',events) ORDER BY kind,id)
    INTO t,basis FROM (
      SELECT 'fulfillment' kind,f.id,coalesce(f.dispatched_confirmed_at,f.stopped_at) at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id
          AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(f.dispatched_confirmed_at,f.stopped_at)) events FROM fulfillment_runs f
      WHERE f.seller_id=i.seller_id AND f.order_item_id=i.id AND coalesce(f.dispatched_confirmed_at,f.stopped_at) IS NOT NULL
      UNION ALL SELECT 'claim',c.id,c.closed_at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
          AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL AND NOT public.so_cancel_after_stop(c.seller_id,c.id) AND NOT public.so_replacement_cancel_retention_fixed(c.seller_id,c.id)
      UNION ALL SELECT 'exchange_outcome',c.id,c.exchange_outcome_at,
        (SELECT jsonb_build_array(jsonb_build_object('outcome_id',h.id)) FROM claim_exchange_outcomes h WHERE h.seller_id=c.seller_id AND h.claim_id=c.id ORDER BY h.recorded_at DESC,h.id LIMIT 1)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.exchange_outcome IS NOT NULL
    ) x;
    -- 클레임 종결만으로 아직 끝나지 않은 주문의 새 가림 시계를 만들지 않는다.
    IF NOT EXISTS(SELECT 1 FROM fulfillment_runs WHERE seller_id=i.seller_id AND order_item_id=i.id
      AND coalesce(dispatched_confirmed_at,stopped_at) IS NOT NULL) THEN t:=NULL; basis:=NULL; END IF;
    t:=public.so_retention_hours(t,720);
  END IF;
  IF r.masked_at IS NOT NULL AND r.mask_due_at IS DISTINCT FROM t THEN
    RAISE EXCEPTION '보관 이관 차단: 가림 원 기한과 이행/클레임 사건 모순' USING ERRCODE='55000'; END IF;
  IF i.retention_fixed_at IS NULL THEN
    UPDATE order_items SET retention_base_at=t,record_purge_due_at=public.so_retention_five_years(t),retention_basis=basis,retention_fixed_at=r.masked_at WHERE id=i.id;
  ELSIF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
    -- 받는 사람 정보가 없는 주문도 가리기를 마치면 기준이 고정된다. 위와 같게 기록의 기한만 다시 센다.
    again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
    UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;


CREATE OR REPLACE FUNCTION public.so_terminal_integrity(p_seller uuid, p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료'
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id
    AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL
    AND CASE WHEN c.cancel_replacement_run_id IS NULL THEN f.ended_at IS NULL ELSE f.id=c.cancel_replacement_run_id END)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.claims IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.state_events IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.batch_handoff_files IN ACCESS EXCLUSIVE MODE;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.state_events WHERE stop_delivery_event_id IS NOT NULL) THEN
  RAISE EXCEPTION '취소 회차에 연결한 출고 중지 회신이 있어 되돌릴 수 없음' USING ERRCODE='55000';
 END IF;
 IF EXISTS (SELECT 1 FROM public.claims WHERE return_observed_state IS NOT NULL
     OR (kind<>'cancel' AND claim_round>1) OR cancel_replacement_run_id IS NOT NULL)
  OR EXISTS (SELECT 1 FROM public.state_events WHERE transition_id IN ('TRN-RET-28','TRN-CAN-45','TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51')) THEN
  RAISE EXCEPTION '반품·교환 관측·새 회차 또는 재발송 취소가 저장되어 되돌릴 수 없음' USING ERRCODE='55000';
 END IF;
 IF EXISTS(SELECT 1 FROM public.batch_handoff_files h JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id
  WHERE h.superseded_event_id IS NOT NULL AND public.so_handoff_removed_by_exchange(h.seller_id,h.batch_id,m.order_item_id,h.created_at,NULL)) THEN
  RAISE EXCEPTION '교환 재발송을 뺀 받은 파일의 답이 저장되어 되돌릴 수 없음' USING ERRCODE='55000';
 END IF;
END $$;
DROP VIEW public.batch_handoff_question_reasons;
DROP TRIGGER return_observation ON public.claims;
DROP FUNCTION public.so_return_observation_guard();
ALTER TABLE public.claims
 DROP COLUMN return_observed_state,
 DROP CONSTRAINT claims_round,
 ADD CONSTRAINT claims_round CHECK (claim_round=1 OR claim_round>1 AND kind='cancel');
CREATE OR REPLACE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON public.claims
 FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at,exchange_outcome,exchange_outcome_at');

CREATE OR REPLACE FUNCTION public.so_claim_round_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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

CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$$;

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
      AND public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id) AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $$;

CREATE OR REPLACE FUNCTION public.so_handoff_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; reached bigint; BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다. 상태를 이미 옮긴 뒤에만 센다.
 SELECT CASE WHEN NEW.batch_id IS NOT NULL THEN (SELECT p.version FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id)
  WHEN NEW.claim_id IS NOT NULL THEN (SELECT c.version FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id)
  ELSE (SELECT f.version FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id) END INTO reached;
 IF (reached>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 판매처의 거부나 철회를 조회로 확인한 결과다. 커넥터와 시스템은 모두 system으로 적는다.
 IF t IN ('TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37') THEN
  IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처의 취소 거부와 철회는 조회한 시스템만 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NEW.batch_id IS NOT NULL THEN SELECT * INTO b FROM public.purchase_orders WHERE seller_id=s AND id=NEW.batch_id; END IF;
 IF t IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18') THEN
  SELECT * INTO d FROM public.delivery_attempts WHERE seller_id=s AND mark_event_id=NEW.id;
  IF d.id IS NULL OR NEW.actor_type<>'owner' OR (d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id) THEN
   RAISE EXCEPTION '전달함 사건과 판매자 표시 기록 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-PO-17' THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND id=d.handoff_file_id;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  -- 다시 보내다 실패한 차수에는 전달된 뒤 끝난 줄(대체 공급처)이 있을 수 있다. 그 줄은 남은 줄이 아니지만 파일에는 들어 있다.
  IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version) THEN
   SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO items FROM unnest(items) x WHERE x=ANY(remaining) OR NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
     JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=x AND l.ended_at IS NOT NULL AND e.occurred_at<=l.ended_at);
  END IF;
  IF h.id IS NULL OR h.superseded_at IS NOT NULL OR items IS DISTINCT FROM remaining THEN RAISE EXCEPTION '전달함은 지금 받은 발주 파일로만 가능' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items)
    AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨')) THEN
   RAISE EXCEPTION '전달함에는 파일에 든 모든 주문의 발주전송됨 필요' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-08' AND e.transaction_id=pg_current_xact_id()
    JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL) THEN
   RAISE EXCEPTION '전달함과 함께 취소의 출고 중지 요청 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-25' THEN
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN RAISE EXCEPTION '발주 파일을 받은 차수의 전달함은 TRN-PO-17만 허용' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-08' THEN
  -- 이 사건이 나온 전달실패가 묻는 중이었는가. 같은 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id JOIN public.claims c ON c.seller_id=m.seller_id AND c.order_item_id=m.order_item_id AND c.kind='cancel'
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))
     AND (c.cancel_state='감지됨' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.from_state='감지됨' AND e.transition_id NOT IN ('TRN-CAN-17','TRN-CAN-32') AND e.transaction_id=pg_current_xact_id()))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c JOIN public.fulfillment_runs f ON f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기' WHERE c.seller_id=s AND c.order_item_id=ANY(remaining) AND c.kind='cancel' AND c.cancel_state='감지됨') THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_assignments a JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id WHERE a.seller_id=s AND a.batch_id=NEW.batch_id AND l.ended_at IS NOT NULL) THEN
   RAISE EXCEPTION '끝난 줄의 배정이 남아 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-35','TRN-PO-36') THEN
  IF NEW.actor_type<>'system' OR cardinality(public.so_handoff_open_items(s,NEW.batch_id))>0 THEN RAISE EXCEPTION '보낼 상품주문이 하나도 없는 차수만 시스템이 취소' USING ERRCODE='23514'; END IF;
  -- 받은 파일이 살아 있으면 이미 전했을 수 있다. 전달된 적이 있으면 물을 것이 없다.
  IF b.delivered_at IS NULL AND EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id AND x.superseded_at IS NULL) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 판매자가 답해야 끝나는 차수' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-38' THEN
  IF NEW.actor_type<>'owner' OR b.channel_snapshot='self' OR b.mode_snapshot='automatic' THEN RAISE EXCEPTION '자동 발주와 자체 출고가 아닌 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-39' THEN
  -- 전달실패가 된 자동 발주는 저절로 나가지 않으므로 뺄 수 있다.
  IF NEW.actor_type<>'owner' OR NOT public.so_handoff_direct_batch(s,NEW.batch_id) THEN RAISE EXCEPTION '파일로 전할 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
  -- 대체된 판을 받은 기록도 센다. 이미 전한 파일의 주문이 다음 발주로 또 나가지 않게 한다.
  IF b.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN
   RAISE EXCEPTION '발주 파일을 받은 차수는 뺄 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-05' OR NEW.domain='cancel' AND NEW.from_state='감지됨' THEN
  -- 답을 기다리는 취소(DB.md §23.5). 전송중에도 같다. 차수가 전달됐거나 판이 대체됐으면 답한 것이다.
  IF NEW.claim_id IS NOT NULL THEN SELECT order_item_id INTO item FROM public.claims WHERE seller_id=s AND id=NEW.claim_id;
  ELSE SELECT order_item_id INTO item FROM public.fulfillment_runs WHERE seller_id=s AND id=NEW.fulfillment_id; END IF;
  IF EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files x ON x.seller_id=m.seller_id AND x.asset_id=m.asset_id AND x.superseded_at IS NULL
    JOIN public.purchase_orders p ON p.seller_id=x.seller_id AND p.id=x.batch_id AND p.delivered_at IS NULL JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id
    WHERE m.seller_id=s AND m.order_item_id=item
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;

DROP FUNCTION public.so_handoff_removed_by_exchange(uuid,uuid,uuid,timestamptz,xid8);
DROP FUNCTION public.so_handoff_exchange_outcome_before(uuid,uuid,timestamptz);
DROP FUNCTION public.so_handoff_exchange_question(text);

CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
('TRN-PO-33','batch','전달실패','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-34','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-35','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-36','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-37','batch','무응답','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-38','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-39','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-40','batch','확인완료','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-41','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-42','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-ORD-35','fulfillment','발주대기','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-36','fulfillment','발주보류','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-45','fulfillment','송장수령','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-44','fulfillment','송장오류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-38','cancel','출고됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-39','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-40','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-42','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-43','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-44','cancel','감지됨','감지됨','claims','cancel_state','claim_id'),
('TRN-CAN-47','cancel','판매자확인필요','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-ORD-46','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-47','fulfillment','발주보류','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-32','cancel','감지됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-33','cancel','판매처처리가능','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-34','cancel','출고확인중','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-35','cancel','판매자전달대기','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-36','cancel','판매자확인필요','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-37','cancel','판매자전달대기','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-38','fulfillment','출고중지요청','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-39','fulfillment','출고중지됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-30','batch','전송전확인','확인완료','purchase_orders','state','batch_id'),
('TRN-CAN-28','cancel','감지됨','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-29','cancel','판매자확인필요','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-30','cancel','판매자확인필요','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-34','fulfillment','매칭필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-JOB-20','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-21','job','재시도대기','건너뜀','jobs','state','job_id'),
('TRN-EXC-12','exception','담당중','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-10','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-CON-01','connection','미연결','확인중','channel_connections','state','connection_id'),
('TRN-CON-02','connection','확인중','연결됨','channel_connections','state','connection_id'),
('TRN-CON-03','connection','확인중','연결실패','channel_connections','state','connection_id'),
('TRN-CON-04','connection','연결실패','확인중','channel_connections','state','connection_id'),
('TRN-CON-05','connection','연결됨','만료임박','channel_connections','state','connection_id'),
('TRN-CON-06','connection','만료임박','연결됨','channel_connections','state','connection_id'),
('TRN-CON-07','connection','만료임박','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-08','connection','연결됨','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-09','connection','재인증필요','확인중','channel_connections','state','connection_id'),
('TRN-CON-10','connection','연결됨','해제됨','channel_connections','state','connection_id'),
('TRN-CON-11','connection','재인증필요','해제됨','channel_connections','state','connection_id'),
('TRN-JOB-01','job','예약됨','실행중','jobs','state','job_id'),
('TRN-JOB-02','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-03','job','예약됨','에이전트대기','jobs','state','job_id'),
('TRN-JOB-04','job','에이전트대기','실행중','jobs','state','job_id'),
('TRN-JOB-05','job','에이전트대기','건너뜀','jobs','state','job_id'),
('TRN-JOB-06','job','에이전트대기','실패','jobs','state','job_id'),
('TRN-JOB-07','job','실행중','성공','jobs','state','job_id'),
('TRN-JOB-08','job','실행중','부분성공','jobs','state','job_id'),
('TRN-JOB-09','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-JOB-10','job','재시도대기','실행중','jobs','state','job_id'),
('TRN-JOB-11','job','재시도대기','실패','jobs','state','job_id'),
('TRN-JOB-12','job','실행중','사람확인대기','jobs','state','job_id'),
('TRN-JOB-13','job','사람확인대기','실행중','jobs','state','job_id'),
('TRN-JOB-14','job','사람확인대기','실패','jobs','state','job_id'),
('TRN-JOB-15','job','실행중','결과확인필요','jobs','state','job_id'),
('TRN-JOB-16','job','결과확인필요','성공','jobs','state','job_id'),
('TRN-JOB-17','job','결과확인필요','실행중','jobs','state','job_id'),
('TRN-JOB-18','job','결과확인필요','실패','jobs','state','job_id'),
('TRN-JOB-19','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-ORD-01','fulfillment','신규','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-02','fulfillment','신규','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-03','fulfillment','매칭필요','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-04','fulfillment','신규','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-05','fulfillment','발주대기','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-06','fulfillment','발주보류','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-07','fulfillment','발주보류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-08','fulfillment','발주대기','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-09','fulfillment','발주전송됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-10','fulfillment','발주전송됨','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-11','fulfillment','공급사확인','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-12','fulfillment','발주전송됨','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-13','fulfillment','공급사확인','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-14','fulfillment','출고중지요청','출고중지됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-15','fulfillment','출고중지요청','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-16','fulfillment','발주전송됨','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-17','fulfillment','공급사확인','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-18','fulfillment','공급사불가','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-19','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-20','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-21','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-22','fulfillment','송장수령','송장오류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-23','fulfillment','송장오류','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-24','fulfillment','송장반영중','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-25','fulfillment','송장반영중','반영확인필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-26','fulfillment','반영확인필요','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-27','fulfillment','반영확인필요','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-28','fulfillment','출고중지됨','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-29','fulfillment','출고중지됨','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-30','fulfillment','출고중지요청','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-31','fulfillment','송장수령','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-32','fulfillment','발송처리완료','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-33','fulfillment','이행중단','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-01','batch','차수열림','전송전확인','purchase_orders','state','batch_id'),
('TRN-PO-02','batch','전송전확인','검토대기','purchase_orders','state','batch_id'),
('TRN-PO-03','batch','전송전확인','전송중','purchase_orders','state','batch_id'),
('TRN-PO-04','batch','검토대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-05','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-06','batch','전송중','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-07','batch','전송중','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-08','batch','전달실패','전송중','purchase_orders','state','batch_id'),
('TRN-PO-09','batch','전송중','사람확인대기','purchase_orders','state','batch_id'),
('TRN-PO-10','batch','사람확인대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-11','batch','전달됨','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-12','batch','전달됨','무응답','purchase_orders','state','batch_id'),
('TRN-PO-13','batch','무응답','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-14','batch','무응답','전송중','purchase_orders','state','batch_id'),
('TRN-PO-15','batch','전송전확인','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-16','batch','사람확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-17','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-18','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-19','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-20','batch','판매자발송대기','방확인대기','purchase_orders','state','batch_id'),
('TRN-PO-21','batch','방확인대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-22','batch','방확인대기','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-23','batch','판매자발송대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-24','batch','방확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-25','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-26','batch','확인완료','링크잠김','purchase_orders','state','batch_id'),
('TRN-PO-27','batch','링크잠김','링크만료','purchase_orders','state','batch_id'),
('TRN-PO-28','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-29','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-CAN-01','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-02','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-03','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-04','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-05','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-06','cancel','출고확인중','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-07','cancel','판매자확인필요','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-08','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-09','cancel','판매처처리가능','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-10','cancel','출고됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-17','cancel','감지됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-18','cancel','판매처처리가능','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-19','cancel','출고확인중','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-20','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-21','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-22','cancel','출고됨','출고후취소확인','claims','cancel_state','claim_id'),
('TRN-CAN-23','cancel','감지됨','판매자전달대기','claims','cancel_state','claim_id'),
('TRN-CAN-24','cancel','판매자전달대기','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-25','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-26','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-27','cancel','판매자전달대기','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-RET-01','return','접수감지','회수진행','claims','return_state','claim_id'),
('TRN-RET-02','return','회수진행','검수대기','claims','return_state','claim_id'),
('TRN-RET-03','return','검수대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-04','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-05','return','판매처처리대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-06','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-07','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-08','return','재발송대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-09','return','판매처처리대기','거부완료','claims','return_state','claim_id'),
('TRN-RET-15','return','접수감지','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-16','return','회수진행','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-17','return','접수감지','판매자회수안내대기','claims','return_state','claim_id'),
('TRN-RET-18','return','판매자회수안내대기','회수진행','claims','return_state','claim_id'),
('TRN-RET-19','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-21','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-23','return','판매자회수안내대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-24','return','검수대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-25','return','판매처처리대기','고객철회됨','claims','return_state','claim_id'),
('TRN-EXC-01','exception','열림','담당중','exceptions','state','exception_id'),
('TRN-EXC-02','exception','담당중','해결됨','exceptions','state','exception_id'),
('TRN-EXC-03','exception','담당중','열림','exceptions','state','exception_id'),
('TRN-EXC-04','exception','열림','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-05','exception','열림','긴급','exceptions','state','exception_id'),
('TRN-EXC-06','exception','긴급','담당중','exceptions','state','exception_id'),
('TRN-EXC-07','exception','긴급','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-08','exception','열림','미룸','exceptions','state','exception_id'),
('TRN-EXC-09','exception','미룸','열림','exceptions','state','exception_id'),
('TRN-EXC-10','exception','미룸','긴급','exceptions','state','exception_id'),
('TRN-EXC-11','exception','미룸','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-01','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-INT-02','intake','확인필요','결제대기','intakes','state','intake_id'),
('TRN-INT-03','intake','결제대기','등록됨','intakes','state','intake_id'),
('TRN-INT-04','intake','확인필요','등록됨','intakes','state','intake_id'),
('TRN-INT-05','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-INT-06','intake','결제대기','폐기됨','intakes','state','intake_id'),
('TRN-INT-07','intake','접수됨','결제대기','intakes','state','intake_id'),
('TRN-INT-08','intake','접수됨','등록됨','intakes','state','intake_id'),
('TRN-INT-09','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-MAP-01','listing','발견됨','제안있음','sales_listings','mapping_state','listing_id'),
('TRN-MAP-02','listing','발견됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-03','listing','제안있음','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-04','listing','제안있음','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-05','listing','연결됨','재확인필요','sales_listings','mapping_state','listing_id'),
('TRN-MAP-06','listing','재확인필요','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-07','listing','연결됨','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-AI-01','ai_task','대기','제안도착','ai_tasks','state','ai_task_id'),
('TRN-AI-02','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-AI-03','ai_task','제안도착','반영됨','ai_tasks','state','ai_task_id'),
('TRN-AI-04','ai_task','제안도착','폐기됨','ai_tasks','state','ai_task_id'),
('TRN-AI-05','ai_task','대기','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-06','ai_task','제안도착','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-07','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-PRD-11','sale_option','판매옵션상세','판매옵션상세','sale_options','name','sale_option_id'),
('TRN-DEV-01','device','미등록','등록대기','runner_devices','state','device_id'),
('TRN-DEV-01','registration','미등록','등록대기','runner_registrations','state','registration_id'),
('TRN-DEV-02','device','등록대기','연결됨','runner_devices','state','device_id'),
('TRN-DEV-02','registration','등록대기','연결됨','runner_registrations','state','registration_id'),
('TRN-DEV-03','device','등록대기','미등록','runner_devices','state','device_id'),
('TRN-DEV-03','registration','등록대기','미등록','runner_registrations','state','registration_id'),
('TRN-DEV-04','device','연결됨','꺼짐','runner_devices','state','device_id'),
('TRN-DEV-05','device','꺼짐','연결됨','runner_devices','state','device_id'),
('TRN-DEV-06','device','연결됨','업데이트필요','runner_devices','state','device_id'),
('TRN-DEV-07','device','연결됨','회수됨','runner_devices','state','device_id'),
('TRN-DEV-08','device','업데이트필요','연결됨','runner_devices','state','device_id'),
('TRN-DEV-09','device','꺼짐','회수됨','runner_devices','state','device_id'),
('TRN-DEV-10','device','업데이트필요','회수됨','runner_devices','state','device_id'),
('TRN-DEV-11','device','꺼짐','업데이트필요','runner_devices','state','device_id')
$$;

CREATE OR REPLACE FUNCTION public.so_exchange_run_pairs() RETURNS TABLE(claim_transitions text[], run_transitions text[], same_time boolean, claim_only text, run_only text)
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ VALUES
 (ARRAY['TRN-RET-07'],ARRAY['TRN-ORD-45'],true,'교환의 정상 종료는 같은 시각의 TRN-ORD-45와 함께 저장','재발송 건의 정상 종료는 같은 시각의 TRN-RET-07과 함께 저장'),
 (ARRAY['TRN-RET-05','TRN-RET-09','TRN-RET-25'],ARRAY['TRN-ORD-42'],true,NULL,'재발송하지 않는 이행중단은 같은 시각에 끝난 교환과 함께 저장'),
 (ARRAY['TRN-RET-08'],ARRAY['TRN-ORD-16','TRN-ORD-17'],false,'교환 불가는 재발송 건의 품절과 함께 저장','재발송 건의 품절은 TRN-RET-08과 함께 저장'),
 (ARRAY['TRN-RET-21'],ARRAY['TRN-ORD-18'],false,'다시 재발송을 기다리는 교환은 TRN-ORD-18과 함께 저장','재발송 건의 대체 공급처는 TRN-RET-21과 함께 저장') $$;

CREATE OR REPLACE FUNCTION public.so_exchange_run_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; dom text:=''; reached text; at timestamptz; item uuid; claim uuid; c public.claims; r public.fulfillment_runs; p record; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN item:=NEW.order_item_id; claim:=NEW.replacement_claim_id;
 ELSE t:=NEW.transition_id; dom:=NEW.domain; reached:=NEW.to_state; at:=NEW.occurred_at;
  IF dom='return' THEN claim:=NEW.claim_id; SELECT x.order_item_id INTO item FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
  ELSE SELECT x.order_item_id,x.replacement_claim_id INTO item,claim FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id; END IF;
 END IF;
 IF claim IS NULL THEN
  IF t IN ('TRN-ORD-42','TRN-ORD-45') THEN RAISE EXCEPTION '우리가 만든 교환 재발송 건만 가능한 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 교환과 재발송을 고치는 두 세션이 모두 지나는 상품주문 행을 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 SELECT * INTO c FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
 -- 이 교환의 재발송 건. 사건이 재발송 건의 것이면 그 건이고, 클레임의 것이면 살아 있는 것, 마지막에 만든 것 차례다. 앞 교환의 재발송은 다른 클레임이라 섞이지 않는다.
 IF dom='fulfillment' THEN SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id;
 ELSE SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=claim ORDER BY (x.stopped_at IS NULL) DESC,x.created_at DESC,x.id LIMIT 1; END IF;

 IF t IN ('TRN-RET-06','TRN-RET-07','TRN-RET-08','TRN-RET-21') AND c.kind<>'exchange' THEN RAISE EXCEPTION '교환만 재발송을 기다릴 수 있음' USING ERRCODE='23514'; END IF;
 -- 종결 시각에서 가림 기한을 센다. 취소와 같은 까닭으로 주문한 때보다 하루 넘게 이른 시각은 받지 않는다(§29.5).
 IF dom='return' AND reached=ANY(public.so_claim_terminal_states()) AND at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN
  RAISE EXCEPTION '반품과 교환의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
 -- 거부, 반품 전환, 철회로 끝났다는 값이 있던 교환은 정상 종료로 닫지 않는다. 이 transaction에서 비웠어도 들어올 때의 값으로 본다.
 IF t='TRN-RET-07' AND EXISTS(SELECT 1 FROM public.claim_exchange_outcomes h WHERE h.seller_id=s AND h.claim_id=claim AND h.outcome IN ('rejected','returned','withdrawn')
   AND (h.transaction_id=pg_current_xact_id() OR NOT EXISTS(SELECT 1 FROM public.claim_exchange_outcomes n WHERE n.seller_id=s AND n.claim_id=claim AND n.transaction_id<>pg_current_xact_id() AND n.recorded_at>h.recorded_at))) THEN
  RAISE EXCEPTION '판매처가 교환 완료가 아닌 결과를 알린 교환은 정상 종료로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 -- 재발송 건이 없는 교환의 정상 종료는 짝 없이 받는다. 판매처가 재발송을 새 주문으로 만든 교환이다(§32.11). 품절로 돌아옴(08)과 대체 공급처(21)는 재발송 건이 없으면 짝이 없어 거부된다.
 IF r.id IS NULL AND t='TRN-RET-07' THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.so_exchange_run_pairs() x WHERE t=ANY(x.claim_transitions||x.run_transitions);
 IF p.run_only IS NOT NULL THEN
  IF dom='return' THEN
   IF p.claim_only IS NOT NULL AND NOT public.so_event_beside(s,NULL,r.id,p.run_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.claim_only USING ERRCODE='23514'; END IF;
  ELSIF NOT public.so_event_beside(s,c.id,NULL,p.claim_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.run_only USING ERRCODE='23514'; END IF;
 END IF;
 -- 아래는 재발송 건이 있는 교환만 본다. 승인을 읽은 적 없이 끝난 교환은 여기까지다.
 IF r.id IS NULL THEN RETURN NULL; END IF;

 IF t IN ('TRN-ORD-20','TRN-ORD-21') THEN RAISE EXCEPTION '교환 재발송 건의 송장은 판매처에 반영하지 않음' USING ERRCODE='23514';
 ELSIF dom='fulfillment' AND reached='발송처리완료' AND t<>'TRN-ORD-45' THEN RAISE EXCEPTION '교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남' USING ERRCODE='23514'; END IF;
 IF t='TRN-ORD-45' AND NOT EXISTS(SELECT 1 FROM public.shipments h WHERE h.seller_id=s AND h.fulfillment_id=r.id AND h.superseded_at IS NULL) THEN RAISE EXCEPTION '재발송 건의 정상 종료에는 지금 송장이 필요' USING ERRCODE='23514'; END IF;
 -- 아래 둘은 마지막 상태다. 짝의 사건을 앞의 것과 맞춘 뒤 한 transaction에서 더 옮긴 묶음도 여기서 본다.
 IF c.return_state=ANY(public.so_claim_terminal_states()) AND EXISTS(SELECT 1 FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=c.id AND num_nonnulls(x.dispatched_confirmed_at,x.stopped_at)=0) THEN
  RAISE EXCEPTION '끝나지 않은 재발송 건이 있는 교환은 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 IF c.return_state='재발송대기' AND r.state='공급사불가' THEN RAISE EXCEPTION '품절인 재발송 건의 교환은 대체 공급처를 정해야 재발송을 기다림' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; done boolean:=false; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  done:=NEW.to_state='취소완료'; ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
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

 -- 원 이행은 발송으로 끝났고 재발송은 앞에서 이미 이행중단으로 끝난 주문이다. 끝난 재발송은 이 취소의 근거가 아니고 그 출고 중지를 물을 것도 없다. 감지됨을 떠나는 길은 TRN-CAN-42와 고객 철회(17), 거부(32)뿐이다. 이 transaction에서 재발송을 함께 끝내는 취소는 지난다.
 IF (leaves AND t NOT IN ('TRN-CAN-17','TRN-CAN-32','TRN-CAN-42') OR done) AND f.dispatched_confirmed_at IS NOT NULL THEN
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  IF shipping.kind='replacement' AND shipping.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;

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
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 위에서 막았다.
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
 -- 재발송 건을 취소 때문에 끝내는 TRN-ORD-07·19·28도 같다. 먼저 끝내면 판매처가 이미 완료한 취소를 닫을 길이 없고 받는 사람 정보의 기한도 서지 않는다. 교환이 끝난 TRN-ORD-42는 취소가 열려 있어도 받는다.
 IF (stop.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND r.kind='replacement' AND e.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28') AND e.transaction_id=pg_current_xact_id()))
  AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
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

CREATE OR REPLACE FUNCTION public.so_purge_pii(p_kind text, p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; i intakes; f fulfillment_runs; ev uuid; asset uuid; basis_key text;
BEGIN
  IF p_kind='intake' THEN
    SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 접수 없음' USING ERRCODE='42501'; END IF;
    IF i.state='등록됨' THEN
      -- 등록 사본은 연결 주문 중 가장 이른 가림 기한을 따른다.
      SELECT coalesce(i.pii_purge_due_at,min(retention_base_at)) INTO t FROM order_items WHERE seller_id=s AND order_id=i.registered_order_id;
    ELSE t:=i.pii_purge_due_at; END IF;
    basis_key:=coalesce(i.discard_event_id,i.id)::text;
  ELSIF p_kind='order_item' THEN
    PERFORM 1 FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 상품주문 없음' USING ERRCODE='42501'; END IF;
    PERFORM public.so_refresh_order_retention(p_id);
    SELECT mask_due_at INTO t FROM order_recipients WHERE seller_id=s AND order_item_id=p_id;
    IF NOT FOUND THEN SELECT retention_base_at INTO t FROM order_items WHERE seller_id=s AND id=p_id; END IF;
    -- 동일 기한의 서로 다른 종결 사건을 같은 PII 세대로 합치지 않는다.
    -- 확인 필요로 남은 교환의 결과는 종결 사건이 없어 그 결과의 이력 줄이 근거다.
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM (SELECT e.id FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at AND NOT public.so_cancel_after_stop(s,x.id)))
      UNION ALL SELECT h.id FROM claims x CROSS JOIN LATERAL (SELECT o.id FROM claim_exchange_outcomes o WHERE o.seller_id=x.seller_id AND o.claim_id=x.id ORDER BY o.recorded_at DESC,o.id LIMIT 1) h
        WHERE x.seller_id=s AND x.order_item_id=p_id AND x.exchange_outcome IS NOT NULL) e;
  ELSE RAISE EXCEPTION 'PII 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION 'PII 파기 기한/원 사건 미도래' USING ERRCODE='23514'; END IF;
  IF basis_key IS NULL THEN RAISE EXCEPTION 'PII 파기 원 사건 identity 누락' USING ERRCODE='55000'; END IF;
  IF p_kind='intake' AND i.state='등록됨' THEN
    UPDATE intakes SET pii_purge_due_at=coalesce(pii_purge_due_at,t) WHERE seller_id=s AND id=p_id;
  END IF;
  -- 최초 파기 세대의 파일 기한을 외부 처리 전에 고정해 재취득으로 연장하지 않는다.
  FOR asset IN SELECT asset_id FROM asset_intakes WHERE p_kind='intake' AND seller_id=s AND intake_id=p_id
    UNION SELECT asset_id FROM asset_order_items WHERE p_kind='order_item' AND seller_id=s AND order_item_id=p_id
    UNION SELECT a.asset_id FROM asset_intakes a JOIN intakes x ON x.seller_id=a.seller_id AND x.id=a.intake_id
      JOIN order_items oi ON oi.seller_id=x.seller_id AND oi.order_id=x.registered_order_id WHERE p_kind='order_item' AND oi.seller_id=s AND oi.id=p_id
  LOOP
    IF EXISTS(SELECT 1 FROM file_assets fa WHERE fa.id=asset AND fa.retention_fixed_at IS NULL AND
      p_kind='order_item' AND EXISTS(SELECT 1 FROM order_recipients r WHERE r.seller_id=s AND r.order_item_id=p_id AND r.masked_at IS NOT NULL AND fa.created_at>r.masked_at)
      AND NOT EXISTS(SELECT 1 FROM asset_intakes ai JOIN intakes x ON x.seller_id=ai.seller_id AND x.id=ai.intake_id WHERE ai.seller_id=s AND ai.asset_id=fa.id AND x.pii_purged_at IS NOT NULL)) THEN
      RAISE EXCEPTION '완료 뒤 추가된 PII 자산의 기준 세대 귀속 미확정' USING ERRCODE='55000'; END IF;
    PERFORM public.so_prepare_asset_purge_primitive(asset);
    UPDATE file_assets SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=asset;
  END LOOP;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,p_kind,p_id,'pii_db',t,t,basis_key,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind=p_kind AND target_id=p_id AND stage='pii_db' AND basis_at=t AND basis_event_key=basis_key FOR UPDATE;
  IF p_kind='intake' THEN
    UPDATE intake_lines SET encrypted_recipient=NULL WHERE seller_id=s AND intake_id=p_id;
    UPDATE intakes SET encrypted_original_text=NULL,pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
  ELSE
    UPDATE order_recipients SET encrypted_name=NULL,encrypted_phone=NULL,encrypted_address=NULL,encrypted_postcode=NULL,encrypted_memo=NULL,
      phone_kind=NULL,privacy_state='가림',masked_at=coalesce(masked_at,clock_timestamp()) WHERE seller_id=s AND order_item_id=p_id;
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
    FOR f IN SELECT * FROM fulfillment_runs WHERE seller_id=s AND order_item_id=p_id AND state IN ('발송처리완료','이행중단') ORDER BY id FOR UPDATE LOOP
      ev:=gen_random_uuid();
      UPDATE fulfillment_runs SET state='수취인가림',version=version+1 WHERE id=f.id;
      INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version)
        VALUES(ev,s,'fulfillment',f.id,CASE f.state WHEN '발송처리완료' THEN 'TRN-ORD-32' ELSE 'TRN-ORD-33' END,f.state,'수취인가림','system',t,public.so_retention_policy(),ev,f.version+1);
    END LOOP;
    -- 등록 주문의 접수 사본도 같은 transaction에서 제거한다.
    UPDATE intake_lines l SET encrypted_recipient=NULL FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND l.intake_id=o.intake_id AND l.seller_id=s;
    UPDATE intakes x SET encrypted_original_text=NULL,pii_purge_due_at=coalesce(pii_purge_due_at,t),pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND x.id=o.intake_id AND x.seller_id=s;
  END IF;
  UPDATE retention_steps SET state='completed',completed_at=coalesce(completed_at,clock_timestamp()),attempts=attempts+CASE WHEN state='completed' THEN 0 ELSE 1 END WHERE id=result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.so_recipient_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND exchange_outcome IS NULL) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT coalesce(closed_at,exchange_outcome_at) FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND NOT public.so_cancel_after_stop(seller_id,id)
      ) clock_sources;
    END IF;
    IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NULL THEN NEW.mask_due_at:=expected; END IF;
  END IF;
  IF NEW.mask_due_at IS DISTINCT FROM expected AND (TG_OP='INSERT' OR OLD.masked_at IS NULL OR NEW.masked_at IS NULL) THEN
    RAISE EXCEPTION '가림 기한은 원 이행/클레임 사건에서 계산' USING ERRCODE='23514'; END IF;
  IF NEW.masked_at IS NOT NULL AND (NEW.mask_due_at IS NULL OR clock_timestamp()<NEW.mask_due_at OR NEW.masked_at<NEW.mask_due_at) THEN
    RAISE EXCEPTION '미도래 가림 완료 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NOT NULL AND
    (NEW.masked_at IS DISTINCT FROM OLD.masked_at OR NEW.mask_due_at IS DISTINCT FROM OLD.mask_due_at) THEN
    RAISE EXCEPTION '완료된 PII 세대의 가림 증거 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb; again timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    -- 확인 필요로 남은 교환이 5년의 근거였으면 기록의 기한만 다시 센다. 가린 때의 기준과 가린 시각은 그대로다.
    IF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
      again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
      UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
    END IF;
    RETURN;
  END IF;
  -- 이행중단으로 끝난 뒤 새로 읽힌 취소(TRN-CAN-43·44)는 열려 있어도 닫혀도 기한을 바꾸지 않는다.
  -- 승인 뒤 다른 결과로 끝났다는 값이 있는 교환은 재발송대기로 남아도 그 결과의 시각부터 센다. 그 교환에만 쓰고 다른 열린 클레임은 그대로 기다린다.
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND exchange_outcome IS NULL) THEN
    t:=NULL; basis:=NULL;
  ELSE
    SELECT max(at),jsonb_agg(jsonb_build_object('kind',kind,'id',id,'at',at,'events',events) ORDER BY kind,id)
    INTO t,basis FROM (
      SELECT 'fulfillment' kind,f.id,coalesce(f.dispatched_confirmed_at,f.stopped_at) at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id
          AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(f.dispatched_confirmed_at,f.stopped_at)) events FROM fulfillment_runs f
      WHERE f.seller_id=i.seller_id AND f.order_item_id=i.id AND coalesce(f.dispatched_confirmed_at,f.stopped_at) IS NOT NULL
      UNION ALL SELECT 'claim',c.id,c.closed_at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
          AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL AND NOT public.so_cancel_after_stop(c.seller_id,c.id)
      UNION ALL SELECT 'exchange_outcome',c.id,c.exchange_outcome_at,
        (SELECT jsonb_build_array(jsonb_build_object('outcome_id',h.id)) FROM claim_exchange_outcomes h WHERE h.seller_id=c.seller_id AND h.claim_id=c.id ORDER BY h.recorded_at DESC,h.id LIMIT 1)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.exchange_outcome IS NOT NULL
    ) x;
    -- 클레임 종결만으로 아직 끝나지 않은 주문의 새 가림 시계를 만들지 않는다.
    IF NOT EXISTS(SELECT 1 FROM fulfillment_runs WHERE seller_id=i.seller_id AND order_item_id=i.id
      AND coalesce(dispatched_confirmed_at,stopped_at) IS NOT NULL) THEN t:=NULL; basis:=NULL; END IF;
    t:=public.so_retention_hours(t,720);
  END IF;
  IF r.masked_at IS NOT NULL AND r.mask_due_at IS DISTINCT FROM t THEN
    RAISE EXCEPTION '보관 이관 차단: 가림 원 기한과 이행/클레임 사건 모순' USING ERRCODE='55000'; END IF;
  IF i.retention_fixed_at IS NULL THEN
    UPDATE order_items SET retention_base_at=t,record_purge_due_at=public.so_retention_five_years(t),retention_basis=basis,retention_fixed_at=r.masked_at WHERE id=i.id;
  ELSIF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
    -- 받는 사람 정보가 없는 주문도 가리기를 마치면 기준이 고정된다. 위와 같게 기록의 기한만 다시 센다.
    again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
    UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity(p_seller uuid, p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR (EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료')
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND f.ended_at IS NULL AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $$;

DROP TRIGGER replacement_cancel_end ON public.state_events;
DROP FUNCTION public.so_replacement_cancel_end_guard();
DROP FUNCTION public.so_cancel_manual_stop_reply(uuid,uuid,uuid,bigint,bigint);
DROP TRIGGER stop_delivery_reply ON public.state_events;
DROP FUNCTION public.so_stop_delivery_reply_guard();
ALTER TABLE public.state_events DROP COLUMN stop_delivery_event_id;
DROP FUNCTION public.so_cancel_used_connected_delivery(uuid,uuid);
DROP FUNCTION public.so_replacement_cancel_retention_fixed(uuid,uuid);
DROP FUNCTION public.so_replacement_cancel_stock_exit(uuid,uuid,uuid);
DROP TRIGGER ac_bind_replacement_cancel ON public.claims;
DROP FUNCTION public.so_bind_replacement_cancel();
ALTER TABLE public.claims DROP COLUMN replacement_cancel_confirmed_at,DROP COLUMN cancel_replacement_run_id;
