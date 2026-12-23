-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-163: 취소된 주문이 출고된 뒤의 종결과 가림 기한. 의미는 DB.md §26.
LOCK TABLE public.order_items,public.state_events,public.claims,public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;

-- 1. 클레임의 종결 상태는 여기 한곳에만 적는다. 기획의 BEH-CANCEL·BEH-RETURN 종료 상태와 같아야 한다.
CREATE FUNCTION public.so_claim_terminal_states() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog'
    AS $$ SELECT ARRAY['취소완료','취소거부됨','고객철회됨','출고후취소확인','처리완료','거부완료'] $$;
REVOKE ALL ON FUNCTION public.so_claim_terminal_states() FROM PUBLIC;

-- 직전 판에서 종결 목록을 읽는 자리만 바꾼다.
CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL) THEN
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
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL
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
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;

CREATE OR REPLACE FUNCTION public.so_retention_source_evidence() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF TG_TABLE_NAME='fulfillment_runs' THEN
    IF (NEW.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='발송처리완료' AND occurred_at=NEW.dispatched_confirmed_at))
      OR (NEW.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='이행중단' AND occurred_at=NEW.stopped_at))
      OR (NEW.dispatched_confirmed_at IS NOT NULL AND NEW.stopped_at IS NOT NULL) THEN
      RAISE EXCEPTION '이행 가림 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  ELSIF NEW.closed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND claim_id=NEW.id AND occurred_at=NEW.closed_at
    AND to_state = ANY(public.so_claim_terminal_states())) THEN
    RAISE EXCEPTION '클레임 종결 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  -- 종결했는데 닫지 않으면 가림 기한이 생기지 않는다. 상태와 closed_at을 두 문장으로 적어도 되게 commit 때의 행을 본다.
  IF TG_TABLE_NAME='claims' AND EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND id=NEW.id AND closed_at IS NULL AND coalesce(cancel_state,return_state) = ANY(public.so_claim_terminal_states())) THEN
    RAISE EXCEPTION '종결한 클레임의 closed_at 누락' USING ERRCODE='23514'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id);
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
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at));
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

-- 2. 수집 시각으로 이행중단을 적을 때의 근거. 전이마다 무엇을 근거로 하는지 여기 한곳에만 적고, 목록에 없는 전이는 거부한다.
CREATE FUNCTION public.so_stop_collection_basis(p_seller uuid,p_item uuid,p_transition text,p_at timestamptz,p_transaction xid8) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; BEGIN
 IF p_transition IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-31','TRN-ORD-34') THEN
  SELECT * INTO i FROM order_items WHERE seller_id=p_seller AND id=p_item;
  -- 확인한 시각이 마지막 수집보다 늦으면 수집한 시각이 아니다(회신 시각이나 서버의 지금 시각).
  IF i.cancel_confirmed_at IS NOT NULL THEN
   RETURN p_at=i.cancel_confirmed_at AND i.cancel_confirmed_at<=i.external_observed_at; END IF;
  RETURN EXISTS(SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
    WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND ce.transition_id='TRN-CAN-01' AND ce.transaction_id=p_transaction AND c.observed_at=p_at);
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.so_stop_collection_basis(uuid,uuid,text,timestamptz,xid8) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE item uuid; f fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  IF NEW.domain<>'fulfillment' OR NEW.to_state NOT IN ('발송처리완료','이행중단') THEN
   IF NEW.terminal_time_source IS NOT NULL THEN RAISE EXCEPTION '종결 외 typed 시각 출처 금지' USING ERRCODE='23514'; END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
  item:=f.order_item_id;
  IF f.ended_at IS NOT NULL OR NEW.terminal_time_source IS NULL OR
   (NEW.to_state='발송처리완료' AND NEW.terminal_time_source<>'shipment_confirmation') OR
   (NEW.to_state='이행중단' AND NEW.terminal_time_source NOT IN ('channel','collection_confirmation')) THEN
   RAISE EXCEPTION '유효 이행/종결 시각 typed 출처 위반' USING ERRCODE='23514'; END IF;
  IF NEW.terminal_time_source='collection_confirmation' AND NOT public.so_stop_collection_basis(NEW.seller_id,item,NEW.transition_id,NEW.occurred_at,NEW.transaction_id) THEN
   RAISE EXCEPTION '취소 완료를 확인한 수집 시각 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $$;

-- 3. 취소 완료를 처음 확인한 시각은 다른 시각으로 덮지 않는다. 처음 적기, 같은 값, NULL로 되돌리기는 된다.
COMMENT ON COLUMN public.order_items.cancel_confirmed_at IS '상품주문 전체의 취소 완료를 처음 확인한 수집의 시각. 판매처가 준 완료 시각이 아니다. DB.md §26';
CREATE FUNCTION public.so_cancel_confirmed_once() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RAISE EXCEPTION '처음 확인한 취소 완료 시각 변경 금지' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION public.so_cancel_confirmed_once() FROM PUBLIC;
CREATE TRIGGER cancel_confirmed_once BEFORE UPDATE ON public.order_items FOR EACH ROW
 WHEN (OLD.cancel_confirmed_at IS NOT NULL AND NEW.cancel_confirmed_at IS NOT NULL AND NEW.cancel_confirmed_at IS DISTINCT FROM OLD.cancel_confirmed_at)
 EXECUTE FUNCTION public.so_cancel_confirmed_once();

-- 4. 직전 판에서 닫지 못한 종결 클레임은 건수만 알린다. 찾고 고치는 SQL은 DB.md §26.5에 있다.
DO $$ DECLARE n bigint; BEGIN
 SELECT count(*) INTO n FROM public.claims WHERE closed_at IS NULL AND coalesce(cancel_state,return_state) = ANY(public.so_claim_terminal_states());
 IF n>0 THEN RAISE WARNING 'T277-163: 종결했지만 closed_at이 없는 클레임 %건. DB.md §26.5', n; END IF;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.order_items,public.state_events,public.claims,public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.claims WHERE cancel_state='출고후취소확인' AND closed_at IS NOT NULL) THEN
  RAISE EXCEPTION '취소 중단 down 금지: 닫힌 출고후취소확인 클레임이 남아 있음' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM public.state_events e JOIN public.fulfillment_runs f ON f.seller_id=e.seller_id AND f.id=e.fulfillment_id
   WHERE e.to_state='이행중단' AND e.terminal_time_source='collection_confirmation' AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
    WHERE c.seller_id=e.seller_id AND c.order_item_id=f.order_item_id AND ce.transition_id='TRN-CAN-01' AND ce.transaction_id=e.transaction_id AND c.observed_at=e.occurred_at)) THEN
  RAISE EXCEPTION '취소 중단 down 금지: TRN-CAN-01 없이 저장한 수집 시각이 남아 있음' USING ERRCODE='55000'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    RETURN;
  END IF;
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL) THEN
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
          AND e.to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료') AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL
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
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;

CREATE OR REPLACE FUNCTION public.so_retention_source_evidence() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
  IF TG_TABLE_NAME='fulfillment_runs' THEN
    IF (NEW.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='발송처리완료' AND occurred_at=NEW.dispatched_confirmed_at))
      OR (NEW.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND fulfillment_id=NEW.id AND to_state='이행중단' AND occurred_at=NEW.stopped_at))
      OR (NEW.dispatched_confirmed_at IS NOT NULL AND NEW.stopped_at IS NOT NULL) THEN
      RAISE EXCEPTION '이행 가림 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  ELSIF NEW.closed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=NEW.seller_id AND claim_id=NEW.id AND occurred_at=NEW.closed_at
    AND to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료')) THEN
    RAISE EXCEPTION '클레임 종결 시계의 원 사건 누락/모순' USING ERRCODE='23514'; END IF;
  PERFORM public.so_refresh_order_retention(NEW.order_item_id);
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
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state IN ('취소완료','취소거부됨','고객철회됨','처리완료','거부완료') AND e.occurred_at=x.closed_at));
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

CREATE OR REPLACE FUNCTION public.so_terminal_integrity_trigger() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE item uuid; f fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  IF NEW.domain<>'fulfillment' OR NEW.to_state NOT IN ('발송처리완료','이행중단') THEN
   IF NEW.terminal_time_source IS NOT NULL THEN RAISE EXCEPTION '종결 외 typed 시각 출처 금지' USING ERRCODE='23514'; END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
  item:=f.order_item_id;
  IF f.ended_at IS NOT NULL OR NEW.terminal_time_source IS NULL OR
   (NEW.to_state='발송처리완료' AND NEW.terminal_time_source<>'shipment_confirmation') OR
   (NEW.to_state='이행중단' AND NEW.terminal_time_source NOT IN ('channel','collection_confirmation')) THEN
   RAISE EXCEPTION '유효 이행/종결 시각 typed 출처 위반' USING ERRCODE='23514'; END IF;
  IF NEW.terminal_time_source='collection_confirmation' AND NOT EXISTS(SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
    WHERE c.seller_id=NEW.seller_id AND c.order_item_id=item AND ce.transition_id='TRN-CAN-01' AND ce.transaction_id=NEW.transaction_id AND c.observed_at=NEW.occurred_at) THEN
   RAISE EXCEPTION '최초 취소 확인 수집 시각/사건 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $$;
DROP TRIGGER cancel_confirmed_once ON public.order_items;
DROP FUNCTION public.so_cancel_confirmed_once();
COMMENT ON COLUMN public.order_items.cancel_confirmed_at IS NULL;
DROP FUNCTION public.so_stop_collection_basis(uuid,uuid,text,timestamptz,xid8);
DROP FUNCTION public.so_claim_terminal_states();
