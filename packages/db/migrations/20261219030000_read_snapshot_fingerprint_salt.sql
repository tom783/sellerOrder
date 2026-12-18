-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- PR101의 12개 SQL은 불변이다. 기존 요청 원문을 추정하거나 지문을 재작성하지 않는다.
ALTER TABLE public.read_snapshots ADD COLUMN request_fingerprint_salt bytea,
 ADD COLUMN request_fingerprint_version integer NOT NULL DEFAULT 1,
 ADD COLUMN forget_at timestamptz,
 ADD COLUMN payload_purged_at timestamptz;
ALTER TABLE public.read_snapshot_tokens ADD COLUMN request_fingerprint_version integer NOT NULL DEFAULT 1;
ALTER TABLE public.read_snapshots DISABLE TRIGGER read_snapshot_guard;
UPDATE public.read_snapshots SET forget_at=expires_at+interval '86400 seconds';
ALTER TABLE public.read_snapshots ENABLE TRIGGER read_snapshot_guard;
ALTER TABLE public.read_snapshots ALTER COLUMN forget_at SET NOT NULL,
 ALTER COLUMN request_fingerprint_version SET DEFAULT 2;

-- 만료에는 원문 식별/표시 자료를 제거하고 salt가 있는 최소 root만 forget_at까지 남긴다.
ALTER TABLE public.read_snapshots ALTER COLUMN actor_user_id DROP NOT NULL,
 ALTER COLUMN visibility_digest DROP NOT NULL, ALTER COLUMN work_from DROP NOT NULL,
 ALTER COLUMN work_to DROP NOT NULL, ALTER COLUMN build_xid DROP NOT NULL, ALTER COLUMN mvcc_snapshot DROP NOT NULL;
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.read_snapshots'::regclass AND contype='c'
  AND (pg_get_constraintdef(oid) LIKE '%display_from%' OR pg_get_constraintdef(oid) LIKE '%connection_token_id%') LOOP
  EXECUTE format('ALTER TABLE public.read_snapshots DROP CONSTRAINT %I',c.conname);
 END LOOP;
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.read_snapshot_tokens'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%after_position%' LOOP
  EXECUTE format('ALTER TABLE public.read_snapshot_tokens DROP CONSTRAINT %I',c.conname);
 END LOOP;
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='public.read_snapshot_tokens'::regclass AND contype='f' AND confrelid='public.read_snapshots'::regclass LOOP
  EXECUTE format('ALTER TABLE public.read_snapshot_tokens DROP CONSTRAINT %I',c.conname);
 END LOOP;
END $$;
ALTER TABLE public.read_snapshots ADD CONSTRAINT read_snapshots_fingerprint CHECK(
 (request_fingerprint_version=1 AND request_fingerprint_salt IS NULL) OR
 (request_fingerprint_version=2 AND request_fingerprint_salt IS NOT NULL AND octet_length(request_fingerprint_salt)=32)),
 ADD CONSTRAINT read_snapshots_forget CHECK(forget_at=expires_at+interval '86400 seconds'),
 ADD CONSTRAINT read_snapshots_payload_boundary CHECK(
 (payload_purged_at IS NULL AND num_nonnulls(actor_user_id,visibility_digest,work_from,work_to,build_xid,mvcc_snapshot)=6
  AND ((kind IN ('home','connection_rows') AND num_nonnulls(display_from,display_to)=0) OR
   (kind='sales' AND num_nonnulls(display_from,display_to)=2 AND display_from<display_to AND isfinite(display_from) AND isfinite(display_to)))
  AND ((kind='home' AND connection_token_id IS NOT NULL) OR (kind<>'home' AND num_nonnulls(connection_token_id,connection_row_count)=0))) OR
 (payload_purged_at IS NOT NULL AND isfinite(payload_purged_at) AND payload_purged_at>=expires_at
  AND num_nonnulls(actor_user_id,visibility_digest,work_from,work_to,display_from,display_to,connection_token_id,connection_row_count,build_xid,mvcc_snapshot)=0));
CREATE UNIQUE INDEX read_snapshots_fingerprint_salt ON public.read_snapshots(request_fingerprint_salt) WHERE request_fingerprint_salt IS NOT NULL;
DROP INDEX public.read_snapshots_expiry;
CREATE INDEX read_snapshots_expiry ON public.read_snapshots(seller_id,expires_at,id) WHERE payload_purged_at IS NULL;
CREATE INDEX read_snapshots_forget ON public.read_snapshots(seller_id,forget_at,id) WHERE payload_purged_at IS NOT NULL;
ALTER TABLE public.read_snapshot_tokens ADD CONSTRAINT read_snapshot_tokens_fingerprint CHECK(request_fingerprint_version IN (1,2)),
 ADD CONSTRAINT read_snapshot_tokens_root FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 ADD CONSTRAINT read_snapshot_tokens_binding CHECK(
 (kind IN ('home','listing_connection_rows') AND num_nonnulls(scope_token_id,request_digest,period_from,period_to,sort,after_position)=0)
 OR (kind='product_sales' AND num_nonnulls(scope_token_id,after_position)=0 AND request_digest IS NOT NULL AND octet_length(request_digest)=32 AND num_nonnulls(period_from,period_to,sort)=3 AND period_from<period_to AND isfinite(period_from) AND isfinite(period_to))
 OR (kind NOT IN ('home','listing_connection_rows','product_sales') AND scope_token_id IS NOT NULL AND request_digest IS NOT NULL AND octet_length(request_digest)=32
  AND ((snapshot_id IS NULL AND after_position IS NULL) OR (snapshot_id IS NOT NULL AND (after_position IS NULL OR after_position>=0)))
  AND ((kind IN ('listProducts','listHomeProductSales') AND num_nonnulls(period_from,period_to,sort)=3 AND period_from<period_to AND isfinite(period_from) AND isfinite(period_to)) OR (kind NOT IN ('listProducts','listHomeProductSales') AND num_nonnulls(period_from,period_to,sort)=0))));

CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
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
  IF NEW.kind='sales' AND NEW.display_from IS NULL AND NEW.display_to IS NULL THEN NEW.display_from:=NEW.work_from; NEW.display_to:=NEW.work_to; END IF;
  NEW.build_xid:=pg_current_xact_id(); NEW.mvcc_snapshot:=pg_current_snapshot()::text;
  IF NEW.expires_at<=clock_timestamp() THEN RAISE EXCEPTION '생성 중 읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  IF NEW.actor_user_id IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
  IF NEW.kind='home' THEN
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
  IF NEW.kind NOT IN ('home','listing_connection_rows','product_sales') AND NEW.after_position IS NULL THEN RAISE EXCEPTION '신규 cursor 순번 필요' USING ERRCODE='23514'; END IF;
  NEW.request_fingerprint_version:=s.request_fingerprint_version;
  NEW.expires_at:=s.expires_at; NEW.forget_at:=s.expires_at+interval '86400 seconds';
  IF NEW.kind='product_sales' THEN NEW.period_from:=s.display_from; NEW.period_to:=s.display_to; END IF;
  NEW.scope_digest:=public.so_read_scope_digest(s.actor_user_id,s.visibility_digest,NEW.request_digest);
  IF NEW.kind IN ('home','listing_connection_rows','product_sales') THEN
   IF s.build_xid<>pg_current_xact_id() OR NEW.kind IS DISTINCT FROM (CASE s.kind WHEN 'home' THEN 'home' WHEN 'sales' THEN 'product_sales' ELSE 'listing_connection_rows' END) THEN RAISE EXCEPTION 'snapshot 이름공간/생성판 불일치' USING ERRCODE='23514'; END IF;
  ELSE
   SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND id=NEW.scope_token_id;
   IF NOT FOUND OR tok.snapshot_id IS DISTINCT FROM NEW.snapshot_id OR tok.kind IS DISTINCT FROM (CASE NEW.kind WHEN 'listListingConnectionRows' THEN 'listing_connection_rows' WHEN 'listHomeProductSales' THEN 'product_sales' ELSE 'home' END) THEN RAISE EXCEPTION 'cursor 원 snapshot/operation 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.kind='listHomeProductSales' AND ROW(NEW.period_from,NEW.period_to,NEW.sort) IS DISTINCT FROM ROW(s.display_from,s.display_to,tok.sort) THEN RAISE EXCEPTION 'sales cursor 최초 표시기간/정렬 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF s.build_xid<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='read_snapshot_products' THEN
  IF s.kind='home' AND NEW.display_revenue IS NOT NULL THEN RAISE EXCEPTION 'home에는 요청시점 표시 매출을 보존하지 않음' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_tasks' THEN
  IF s.kind<>'home' OR NOT public.so_read_ids_valid(NEW.seller_id,'products',NEW.product_ids) OR NOT public.so_read_ids_valid(NEW.seller_id,'exceptions',NEW.exception_ids)
   OR NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',NEW.listing_ids) OR NOT public.so_read_ids_valid(NEW.seller_id,'jobs',NEW.job_ids)
   OR EXISTS(SELECT 1 FROM unnest(NEW.product_ids) p WHERE NOT EXISTS(SELECT 1 FROM public.read_snapshot_products sp WHERE sp.seller_id=NEW.seller_id AND sp.snapshot_id=NEW.snapshot_id AND sp.product_id=p)) THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.target_kind<>'mapping_group' THEN
   tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' ELSE 'channel_connections' END;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2',tbl) INTO target USING NEW.seller_id,NEW.target_id;
   IF target IS NULL THEN RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(NEW.target_kind,NEW.target_id,NEW.operation_kind)::text,'UTF8'));
  ELSE
   IF cardinality(NEW.listing_ids)=0 THEN RAISE EXCEPTION '연결 처리 줄의 정확키 원천 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=NEW.listing_ids[1];
   IF EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=ANY(NEW.listing_ids)
     AND (m.sales_source_id IS DISTINCT FROM l.sales_source_id OR m.option_text_raw IS DISTINCT FROM l.option_text_raw
       OR (l.external_product_id IS NOT NULL AND m.external_product_id IS DISTINCT FROM l.external_product_id)
       OR (l.external_product_id IS NULL AND (m.external_product_id IS NOT NULL OR m.product_name_raw IS DISTINCT FROM l.product_name_raw)))) THEN RAISE EXCEPTION '연결 처리 줄 정확키 불일치' USING ERRCODE='23514'; END IF;
   NEW.target_key:=sha256(convert_to(jsonb_build_array(l.sales_source_id,CASE WHEN l.external_product_id IS NULL THEN 'raw_name' ELSE 'external_id' END,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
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
 ELSIF TG_TABLE_NAME='read_snapshot_dispatch_items' THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.po_lines pl JOIN public.order_items i ON i.seller_id=pl.seller_id AND i.id=pl.order_item_id LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE pl.seller_id=NEW.seller_id AND pl.batch_id=NEW.batch_id AND pl.order_item_id=NEW.order_item_id AND i.sale_option_id IS NOT DISTINCT FROM NEW.sale_option_id AND o.product_id IS NOT DISTINCT FROM NEW.product_id) THEN RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_connection_rows' THEN
  SELECT * INTO STRICT l FROM public.sales_listings WHERE seller_id=NEW.seller_id AND id=NEW.representative_listing_id;
  IF s.kind<>'connection_rows' OR l.sales_source_id IS DISTINCT FROM NEW.sales_source_id OR (l.external_product_id IS NULL)<>(NEW.key_domain='raw_name') OR NEW.display_product_name IS DISTINCT FROM l.product_name_raw OR NEW.option_text IS DISTINCT FROM l.option_text_raw
   OR jsonb_typeof(NEW.members)<>'array' OR jsonb_array_length(NEW.members)=0 THEN RAISE EXCEPTION 'SCR-05 원천/구성 필요' USING ERRCODE='23514'; END IF;
  ids:='{}';
  FOR member IN SELECT value FROM jsonb_array_elements(NEW.members) LOOP
   IF jsonb_typeof(member)<>'object' OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(member) k) IS DISTINCT FROM ARRAY['listing_id','mapping_state']
    OR NOT EXISTS(SELECT 1 FROM public.sales_listings m WHERE m.seller_id=NEW.seller_id AND m.id=(member->>'listing_id')::uuid AND m.sales_source_id=l.sales_source_id AND m.mapping_state=member->>'mapping_state' AND m.option_text_raw=l.option_text_raw
     AND ((l.external_product_id IS NOT NULL AND m.external_product_id=l.external_product_id) OR (l.external_product_id IS NULL AND m.external_product_id IS NULL AND m.product_name_raw=l.product_name_raw))) THEN RAISE EXCEPTION 'SCR-05 정확키/구성 상태 불일치' USING ERRCODE='23514'; END IF;
   ids:=array_append(ids,(member->>'listing_id')::uuid);
  END LOOP;
  IF NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',ids) OR NOT NEW.representative_listing_id=ANY(ids) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.members) m WHERE m->>'mapping_state' IN ('발견됨','제안있음')) THEN RAISE EXCEPTION 'SCR-05 전체 구성/연결 필요 근거 필요' USING ERRCODE='23514'; END IF;
  IF NEW.representative_listing_id::text IS DISTINCT FROM (SELECT min(x::text) FROM unnest(ids) x) THEN RAISE EXCEPTION 'SCR-05 대표 최종ID 불일치' USING ERRCODE='23514'; END IF;
  NEW.key_digest:=sha256(convert_to(jsonb_build_array(l.sales_source_id,NEW.key_domain,coalesce(l.external_product_id,l.product_name_raw),l.option_text_raw)::text,'UTF8'));
 ELSIF TG_TABLE_NAME='read_snapshot_coverage' THEN
 IF NOT ((s.kind='home' AND NEW.dataset IN ('products','tasks','dispatches')) OR (s.kind='sales' AND NEW.dataset IN ('products','sales')) OR (s.kind='connection_rows' AND NEW.dataset='connection_rows')) THEN RAISE EXCEPTION '독립 snapshot의 coverage 범위 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.checkpoint_id IS NOT NULL THEN
  SELECT * INTO STRICT cp FROM public.collection_checkpoints WHERE seller_id=NEW.seller_id AND id=NEW.checkpoint_id;
  IF ROW(NEW.scope_id,NEW.operation_kind,NEW.last_complete_until,NEW.last_success_at) IS DISTINCT FROM ROW(cp.scope_id,cp.operation_kind,cp.last_complete_until,cp.last_success_at) THEN RAISE EXCEPTION '수집 coverage 근거 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 END IF;
 RETURN NEW;
END $$;


-- 반환 모양만 확장한다. 저장 request_digest/scope_digest는 반환하지 않는다.
DROP FUNCTION public.so_read_cursor_binding(uuid,text,bytea);
CREATE FUNCTION public.so_read_cursor_binding(p_token_id uuid,p_kind text,p_visibility_digest bytea)
RETURNS TABLE(scope_token_id uuid,period_from timestamptz,period_to timestamptz,sort text,request_fingerprint_salt bytea,request_fingerprint_version integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE tok public.read_snapshot_tokens; s public.read_snapshots; BEGIN
 SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
 IF NOT FOUND OR tok.kind IS DISTINCT FROM p_kind
  OR tok.scope_digest IS DISTINCT FROM public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,tok.request_digest)
  OR clock_timestamp()>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF tok.snapshot_id IS NOT NULL THEN
  SELECT * INTO s FROM public.read_snapshots WHERE seller_id=tok.seller_id AND id=tok.snapshot_id;
 END IF;
 IF tok.request_fingerprint_version=2 AND (s.id IS NULL OR s.request_fingerprint_version<>2 OR octet_length(s.request_fingerprint_salt) IS DISTINCT FROM 32) THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF clock_timestamp()>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT coalesce(tok.scope_token_id,tok.id),tok.period_from,tok.period_to,tok.sort,s.request_fingerprint_salt,tok.request_fingerprint_version;
END $$;
REVOKE ALL ON FUNCTION public.so_read_cursor_binding(uuid,text,bytea) FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery;
GRANT EXECUTE ON FUNCTION public.so_read_cursor_binding(uuid,text,bytea) TO sellerorder_app;

CREATE OR REPLACE FUNCTION public.so_lock_read_snapshot(p_token_id uuid,p_kind text,p_visibility_digest bytea,p_request_digest bytea DEFAULT NULL)
RETURNS TABLE(snapshot_id uuid,as_of timestamptz,expires_at timestamptz,after_position bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ DECLARE tok public.read_snapshot_tokens; s public.read_snapshots; t timestamptz; BEGIN
 SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
 t:=clock_timestamp();
 IF NOT FOUND OR tok.kind IS DISTINCT FROM p_kind OR tok.scope_digest IS DISTINCT FROM public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,p_request_digest) OR t>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF t>=tok.expires_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 SELECT * INTO s FROM public.read_snapshots WHERE seller_id=tok.seller_id AND id=tok.snapshot_id FOR SHARE;
 IF NOT FOUND THEN
  -- token 확인과 parent 잠금 사이 정리가 선행한 READ COMMITTED 경합. RR은40001로 전체 재시도한다.
  SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
  t:=clock_timestamp();
  IF FOUND AND tok.kind=p_kind AND tok.scope_digest=public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,p_request_digest) AND t>=tok.expires_at AND t<tok.forget_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
  RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023';
 END IF;
 t:=clock_timestamp();
 IF t>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF t>=s.expires_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() OR s.visibility_digest IS DISTINCT FROM p_visibility_digest OR tok.request_digest IS DISTINCT FROM p_request_digest THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT s.id,s.as_of,s.expires_at,tok.after_position;
END $$;

CREATE OR REPLACE FUNCTION public.so_cleanup_read_snapshots(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE n integer:=0; m integer:=0; t timestamptz:=clock_timestamp(); r record; BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR public.so_seller_id() IS NULL THEN RAISE EXCEPTION '읽기 snapshot 정리 seller/제한 필요' USING ERRCODE='22023'; END IF;
 FOR r IN SELECT id FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND expires_at<=t AND payload_purged_at IS NULL ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit LOOP
  DELETE FROM public.read_snapshot_dispatches WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_tasks WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_products WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_connection_rows WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  DELETE FROM public.read_snapshot_coverage WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshot_tokens SET after_position=NULL WHERE seller_id=public.so_seller_id() AND snapshot_id=r.id;
  UPDATE public.read_snapshots SET payload_purged_at=t,actor_user_id=NULL,visibility_digest=NULL,work_from=NULL,work_to=NULL,
   display_from=NULL,display_to=NULL,connection_token_id=NULL,connection_row_count=NULL,build_xid=NULL,mvcc_snapshot=NULL
   WHERE seller_id=public.so_seller_id() AND id=r.id;
  n:=n+1;
 END LOOP;
 -- 이관 전 이미 parent를 잃은 판1 token도 같은 끝단에서 지운다. 후보 전체 중 최대 p_limit건.
 FOR r IN WITH roots AS MATERIALIZED(
   SELECT id,forget_at,false AS legacy FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND forget_at<=t AND payload_purged_at IS NOT NULL ORDER BY forget_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit),
  orphans AS MATERIALIZED(
   SELECT id,forget_at,true AS legacy FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND snapshot_id IS NULL AND forget_at<=t ORDER BY forget_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit)
  SELECT * FROM (SELECT * FROM roots UNION ALL SELECT * FROM orphans) candidates ORDER BY forget_at,id LIMIT p_limit LOOP
  IF r.legacy THEN DELETE FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=r.id;
  ELSE DELETE FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND id=r.id; END IF;
  m:=m+1;
 END LOOP;
 RETURN n+m;
END $$;

-- 현재 요청 재계산은 BE 의무다. 내부 SELECT로 저장 hash를 가져오는 경로도 회수한다.
REVOKE SELECT ON public.read_snapshot_tokens FROM sellerorder_app;
GRANT SELECT(id,seller_id,snapshot_id,kind,expires_at,forget_at,scope_token_id,period_from,period_to,sort,after_position,request_fingerprint_version) ON public.read_snapshot_tokens TO sellerorder_app;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '읽기 snapshot은 roll-forward만 허용: 솔트/범위 보존 판' USING ERRCODE='55000'; END $$;
