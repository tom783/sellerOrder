-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- R146 B안: 원 거래 사본 없이 고정 집합/순서와 요청한 sales 집계만 저장한다.
CREATE FUNCTION public.so_read_revenue_valid(v jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$ DECLARE k text; n numeric; BEGIN
 IF v IS NULL THEN RETURN true; END IF;
 IF jsonb_typeof(v)<>'object' OR (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(v) x) IS DISTINCT FROM
  ARRAY['cancel_count','missing_cost_sale_count','return_count','sales_amount','sales_less_supply_cost','stale','supply_cost_amount','unknown_amount_count'] THEN RETURN false; END IF;
 FOR k IN SELECT jsonb_object_keys(v) LOOP
  IF k='stale' THEN IF jsonb_typeof(v->k)<>'boolean' THEN RETURN false; END IF;
  ELSIF v->k='null'::jsonb THEN IF k NOT IN ('sales_amount','supply_cost_amount','sales_less_supply_cost') THEN RETURN false; END IF;
  ELSE
   IF jsonb_typeof(v->k)<>'number' THEN RETURN false; END IF;
   n:=(v->>k)::numeric;
   IF trunc(n)<>n OR abs(n)>9007199254740991 OR (k<>'sales_less_supply_cost' AND n<0) THEN RETURN false; END IF;
  END IF;
 END LOOP;
 RETURN (v->'supply_cost_amount'='null'::jsonb)=(v->'sales_less_supply_cost'='null'::jsonb);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;

-- R152: 만료 payload를 지운 뒤에도 범위를 먼저 검증한다. 원문/actor ID는 복제하지 않는다.
CREATE FUNCTION public.so_read_scope_digest(actor uuid,visibility bytea,request bytea) RETURNS bytea
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN actor IS NULL OR octet_length(visibility) IS DISTINCT FROM 32 OR (request IS NOT NULL AND octet_length(request)<>32) THEN NULL
 ELSE sha256(convert_to(jsonb_build_array(actor,encode(visibility,'hex'),CASE WHEN request IS NULL THEN NULL ELSE encode(request,'hex') END)::text,'UTF8')) END
$$;

CREATE TABLE public.read_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, actor_user_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('home','sales','connection_rows')), visibility_digest bytea NOT NULL CHECK(octet_length(visibility_digest)=32),
 as_of timestamptz NOT NULL, expires_at timestamptz NOT NULL, work_from timestamptz NOT NULL, work_to timestamptz NOT NULL,
 display_from timestamptz, display_to timestamptz, connection_token_id uuid, connection_row_count bigint CHECK(connection_row_count>=0), build_xid xid8 NOT NULL, mvcc_snapshot text NOT NULL,
 UNIQUE(seller_id,id), FOREIGN KEY(actor_user_id,seller_id) REFERENCES public.sellers(owner_user_id,id),
 CHECK(isfinite(as_of) AND expires_at=as_of+interval '900 seconds'), CHECK(work_from<work_to),
 CHECK((kind IN ('home','connection_rows') AND num_nonnulls(display_from,display_to)=0) OR (kind='sales' AND num_nonnulls(display_from,display_to)=2 AND display_from<display_to AND isfinite(display_from) AND isfinite(display_to))),
 CHECK((kind='home' AND connection_token_id IS NOT NULL) OR (kind<>'home' AND num_nonnulls(connection_token_id,connection_row_count)=0))
);
CREATE INDEX read_snapshots_expiry ON public.read_snapshots(seller_id,expires_at,id);
CREATE INDEX read_snapshots_actor ON public.read_snapshots(actor_user_id,seller_id);

-- 독립 root별 무작위 UUID. tombstone에는 범위 검증용 비가역 digest도 보존한다.
CREATE TABLE public.read_snapshot_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid,
 kind text NOT NULL CHECK(kind IN ('home','listing_connection_rows','product_sales','listProducts','listListingConnectionRows','listHomeTasks','listHomeDispatches','listHomeProductSales')),
 expires_at timestamptz NOT NULL, forget_at timestamptz NOT NULL, scope_digest bytea NOT NULL CHECK(octet_length(scope_digest)=32), scope_token_id uuid, request_digest bytea, period_from timestamptz, period_to timestamptz, sort text CHECK(sort IN ('urgent_first','registered','work_priority')), after_position bigint,
 UNIQUE(seller_id,id), FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE SET NULL (snapshot_id),
 CHECK(isfinite(expires_at) AND forget_at=expires_at+interval '86400 seconds'),
 CHECK((kind IN ('home','listing_connection_rows') AND num_nonnulls(scope_token_id,request_digest,period_from,period_to,sort,after_position)=0)
  OR (kind='product_sales' AND num_nonnulls(scope_token_id,after_position)=0 AND request_digest IS NOT NULL AND octet_length(request_digest)=32 AND num_nonnulls(period_from,period_to,sort)=3 AND period_from<period_to AND isfinite(period_from) AND isfinite(period_to))
  OR (kind NOT IN ('home','listing_connection_rows','product_sales') AND scope_token_id IS NOT NULL AND request_digest IS NOT NULL AND octet_length(request_digest)=32
    AND ((snapshot_id IS NULL AND after_position IS NULL) OR (snapshot_id IS NOT NULL AND after_position>=0 AND after_position IS NOT NULL))
    AND ((kind IN ('listProducts','listHomeProductSales') AND num_nonnulls(period_from,period_to,sort)=3 AND period_from<period_to AND isfinite(period_from) AND isfinite(period_to)) OR (kind NOT IN ('listProducts','listHomeProductSales') AND num_nonnulls(period_from,period_to,sort)=0))))
);
CREATE UNIQUE INDEX read_snapshot_namespace ON public.read_snapshot_tokens(seller_id,snapshot_id,kind) WHERE kind IN ('home','listing_connection_rows','product_sales');
CREATE INDEX read_snapshot_tokens_parent ON public.read_snapshot_tokens(seller_id,snapshot_id);
CREATE INDEX read_snapshot_tokens_forget ON public.read_snapshot_tokens(seller_id,forget_at,id) WHERE snapshot_id IS NULL;

CREATE TABLE public.read_snapshot_products (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL, product_id uuid NOT NULL,
 product_name text NOT NULL, normalized_name text NOT NULL, last_checked_at timestamptz,
 registered_position bigint NOT NULL CHECK(registered_position>0), urgent_position bigint NOT NULL CHECK(urgent_position>0), work_position bigint NOT NULL CHECK(work_position>0),
 work_revenue jsonb CHECK(public.so_read_revenue_valid(work_revenue)), display_revenue jsonb CHECK(public.so_read_revenue_valid(display_revenue)),
 UNIQUE(seller_id,snapshot_id,id), UNIQUE(seller_id,snapshot_id,product_id),
 UNIQUE(seller_id,snapshot_id,registered_position), UNIQUE(seller_id,snapshot_id,urgent_position), UNIQUE(seller_id,snapshot_id,work_position),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 FOREIGN KEY(seller_id,product_id) REFERENCES public.products(seller_id,id)
);
CREATE TABLE public.read_snapshot_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL,
 action_key text NOT NULL CHECK(action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$'),
 target_kind text NOT NULL CHECK(target_kind IN ('mapping_group','order_item','batch','claim','connection','device','collection_scope','operation_scope')),
 target_id uuid, target_key bytea NOT NULL CHECK(octet_length(target_key)=32), operation_kind text,
 category text NOT NULL CHECK(category IN ('발주·상품','송장','연결·실행기','클레임')),
 relation text NOT NULL CHECK(relation IN ('product','unlinked_sale','unrelated')), urgent boolean NOT NULL, due_at timestamptz,
 position bigint NOT NULL CHECK(position>0), product_ids uuid[] NOT NULL DEFAULT '{}', exception_ids uuid[] NOT NULL DEFAULT '{}', listing_ids uuid[] NOT NULL DEFAULT '{}', job_ids uuid[] NOT NULL DEFAULT '{}',
 CHECK(cardinality(exception_ids)+cardinality(listing_ids)>0), CHECK((relation='product')=(cardinality(product_ids)>0)),
 CHECK((target_kind IN ('collection_scope','operation_scope') AND operation_kind IS NOT NULL) OR (target_kind NOT IN ('collection_scope','operation_scope') AND operation_kind IS NULL)),
 CHECK(target_kind<>'collection_scope' OR operation_kind IN ('order.collect','claim.read','product.list')),
 UNIQUE(seller_id,snapshot_id,id), UNIQUE(seller_id,snapshot_id,action_key,target_kind,target_key), UNIQUE(seller_id,snapshot_id,position),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE
);
CREATE TABLE public.read_snapshot_dispatches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL, batch_id uuid NOT NULL,
 scheduled_at timestamptz NOT NULL, batch_state text NOT NULL, sent boolean NOT NULL, delivery_attempt_id uuid, delivery_event_id uuid, delivered_at timestamptz,
 CHECK((sent AND num_nonnulls(delivery_attempt_id,delivery_event_id,delivered_at)=3) OR (NOT sent AND num_nonnulls(delivery_attempt_id,delivery_event_id,delivered_at)=0)),
 UNIQUE(seller_id,snapshot_id,id), UNIQUE(seller_id,snapshot_id,batch_id),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 FOREIGN KEY(seller_id,batch_id) REFERENCES public.purchase_orders(seller_id,id),
 FOREIGN KEY(seller_id,delivery_attempt_id) REFERENCES public.delivery_attempts(seller_id,id),
 FOREIGN KEY(seller_id,delivery_event_id) REFERENCES public.state_events(seller_id,id)
);
CREATE TABLE public.read_snapshot_dispatch_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL, batch_id uuid NOT NULL, order_item_id uuid NOT NULL, product_id uuid, sale_option_id uuid,
 UNIQUE(seller_id,snapshot_id,batch_id,order_item_id),
 FOREIGN KEY(seller_id,snapshot_id,batch_id) REFERENCES public.read_snapshot_dispatches(seller_id,snapshot_id,batch_id) ON DELETE CASCADE,
 FOREIGN KEY(seller_id,order_item_id) REFERENCES public.order_items(seller_id,id),
 FOREIGN KEY(seller_id,product_id) REFERENCES public.products(seller_id,id), FOREIGN KEY(seller_id,sale_option_id) REFERENCES public.sale_options(seller_id,id)
);
CREATE TABLE public.read_snapshot_connection_rows (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL, sales_source_id uuid NOT NULL,
 key_domain text NOT NULL CHECK(key_domain IN ('external_id','raw_name')), key_digest bytea NOT NULL CHECK(octet_length(key_digest)=32),
 representative_listing_id uuid NOT NULL, display_product_name text NOT NULL, option_text text NOT NULL,
 position bigint NOT NULL CHECK(position>0), waiting_order_count bigint NOT NULL CHECK(waiting_order_count>=0), members jsonb NOT NULL,
 UNIQUE(seller_id,snapshot_id,id), UNIQUE(seller_id,snapshot_id,sales_source_id,key_domain,key_digest), UNIQUE(seller_id,snapshot_id,position),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 FOREIGN KEY(seller_id,sales_source_id) REFERENCES public.sales_sources(seller_id,id), FOREIGN KEY(seller_id,representative_listing_id) REFERENCES public.sales_listings(seller_id,id)
);
CREATE TABLE public.read_snapshot_coverage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, snapshot_id uuid NOT NULL,
 dataset text NOT NULL CHECK(dataset IN ('products','tasks','dispatches','sales','connection_rows')),
 state text NOT NULL CHECK(state IN ('complete','partial','uncollected')), observed_as_of timestamptz, stale boolean NOT NULL,
 checkpoint_id uuid, scope_id uuid, operation_kind text, last_complete_until timestamptz, last_success_at timestamptz,
 CHECK((checkpoint_id IS NULL AND num_nonnulls(scope_id,operation_kind,last_complete_until,last_success_at)=0) OR (checkpoint_id IS NOT NULL AND scope_id IS NOT NULL AND operation_kind IS NOT NULL)),
 CHECK((state='uncollected' AND observed_as_of IS NULL AND stale) OR (state<>'uncollected' AND observed_as_of IS NOT NULL)),
 FOREIGN KEY(seller_id,snapshot_id) REFERENCES public.read_snapshots(seller_id,id) ON DELETE CASCADE,
 FOREIGN KEY(seller_id,checkpoint_id) REFERENCES public.collection_checkpoints(seller_id,id), FOREIGN KEY(seller_id,scope_id) REFERENCES public.execution_scopes(seller_id,id)
);
CREATE INDEX read_snapshot_coverage_parent ON public.read_snapshot_coverage(seller_id,snapshot_id,dataset);

CREATE FUNCTION public.so_read_ids_valid(sid uuid,t text,ids uuid[]) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$ DECLARE n bigint; BEGIN
 IF t NOT IN ('products','exceptions','sales_listings','jobs') OR ids IS NULL OR array_position(ids,NULL) IS NOT NULL OR cardinality(ids)<>(SELECT count(DISTINCT x) FROM unnest(ids) x) THEN RETURN false; END IF;
 EXECUTE format('SELECT count(*) FROM public.%I WHERE seller_id=$1 AND id=ANY($2)',t) INTO n USING sid,ids;
 RETURN n=cardinality(ids);
END $$;
CREATE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='read_snapshot_tokens' THEN
  IF OLD.expires_at<=clock_timestamp() AND OLD.snapshot_id IS NOT NULL AND NEW.snapshot_id IS NULL
   AND ROW(NEW.id,NEW.seller_id,NEW.kind,NEW.expires_at,NEW.forget_at,NEW.scope_digest,NEW.scope_token_id,NEW.request_digest,NEW.period_from,NEW.period_to,NEW.sort) IS NOT DISTINCT FROM ROW(OLD.id,OLD.seller_id,OLD.kind,OLD.expires_at,OLD.forget_at,OLD.scope_digest,OLD.scope_token_id,OLD.request_digest,OLD.period_from,OLD.period_to,OLD.sort) THEN
   NEW.after_position:=NULL; RETURN NEW;
  END IF;
  END IF;
  RAISE EXCEPTION '읽기 snapshot 변경 금지' USING ERRCODE='23514';
 END IF;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF TG_TABLE_NAME='read_snapshots' THEN
  IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN RAISE EXCEPTION '읽기 snapshot은 고정 MVCC transaction 필요' USING ERRCODE='25001'; END IF;
  NEW.as_of:=transaction_timestamp(); NEW.expires_at:=NEW.as_of+interval '900 seconds';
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

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['read_snapshots','read_snapshot_tokens','read_snapshot_products','read_snapshot_tasks','read_snapshot_dispatches','read_snapshot_dispatch_items','read_snapshot_connection_rows','read_snapshot_coverage'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY migration_owner ON public.%I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
  EXECUTE format('CREATE POLICY tenant_actor ON public.%I TO sellerorder_app USING(seller_id=public.so_seller_id() AND EXISTS(SELECT 1 FROM public.read_snapshots s WHERE s.seller_id=%I.seller_id AND s.id=%s AND s.actor_user_id=public.so_user_id())) WITH CHECK(seller_id=public.so_seller_id())',t,t,CASE WHEN t='read_snapshots' THEN t||'.id' ELSE t||'.snapshot_id' END);
  EXECUTE format('CREATE TRIGGER read_snapshot_guard BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard()',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,sellerorder_auth,sellerorder_connector,sellerorder_delivery,sellerorder_cleanup,sellerorder_app',t);
  EXECUTE format('GRANT SELECT,INSERT ON public.%I TO sellerorder_app',t);
 END LOOP;
END $$;
DROP POLICY tenant_actor ON public.read_snapshots;
CREATE POLICY tenant_actor ON public.read_snapshots TO sellerorder_app USING(seller_id=public.so_seller_id() AND actor_user_id=public.so_user_id()) WITH CHECK(seller_id=public.so_seller_id() AND actor_user_id=public.so_user_id());
CREATE FUNCTION public.so_read_snapshot_complete() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$ DECLARE sid uuid; n bigint; BEGIN
 IF (SELECT count(*) FROM public.read_snapshot_tokens WHERE seller_id=NEW.seller_id AND snapshot_id=NEW.id AND kind IN ('home','listing_connection_rows','product_sales'))<>1
  OR EXISTS(SELECT 1 FROM unnest(CASE NEW.kind WHEN 'home' THEN ARRAY['products','tasks','dispatches'] WHEN 'sales' THEN ARRAY['products','sales'] ELSE ARRAY['connection_rows'] END) d WHERE NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=NEW.id AND c.dataset=d)) THEN RAISE EXCEPTION '읽기 snapshot 이름공간/coverage 완결 필요' USING ERRCODE='23514'; END IF;
 IF NEW.kind='home' THEN
  SELECT c.id INTO sid FROM public.read_snapshot_tokens t JOIN public.read_snapshots c ON c.seller_id=t.seller_id AND c.id=t.snapshot_id
   WHERE t.seller_id=NEW.seller_id AND t.id=NEW.connection_token_id AND t.kind='listing_connection_rows' AND c.kind='connection_rows' AND c.as_of=NEW.as_of AND c.build_xid=NEW.build_xid AND c.actor_user_id=NEW.actor_user_id AND c.visibility_digest=NEW.visibility_digest;
  IF NOT FOUND THEN RAISE EXCEPTION '독립 SCR-05 생성 경계 누락' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sid AND c.dataset='connection_rows')
   AND NOT EXISTS(SELECT 1 FROM public.read_snapshot_coverage c WHERE c.seller_id=NEW.seller_id AND c.snapshot_id=sid AND c.dataset='connection_rows' AND c.state<>'complete') THEN
   SELECT count(*) INTO n FROM public.read_snapshot_connection_rows r WHERE r.seller_id=NEW.seller_id AND r.snapshot_id=sid;
  END IF;
  IF NEW.connection_row_count IS DISTINCT FROM n THEN RAISE EXCEPTION '생성 뒤 SCR-05 요약 집합 변경 금지' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER read_snapshot_complete AFTER INSERT ON public.read_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_complete();

-- 현재 재인가/visibility 계산과 HTTP 오류 투영은 BE 소유다. parent 선잠금으로 정리와 순서를 맞춘다.
-- period/snapshot query 생략은 최초 binding을 복원한다. 이 helper는 payload/페이지를 반환하지 않는다.
CREATE FUNCTION public.so_read_cursor_binding(p_token_id uuid,p_kind text,p_visibility_digest bytea)
RETURNS TABLE(scope_token_id uuid,period_from timestamptz,period_to timestamptz,sort text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ DECLARE tok public.read_snapshot_tokens; BEGIN
 SELECT * INTO tok FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND id=p_token_id;
 IF NOT FOUND OR tok.kind IS DISTINCT FROM p_kind OR tok.request_digest IS NULL
  OR tok.scope_digest IS DISTINCT FROM public.so_read_scope_digest(public.so_user_id(),p_visibility_digest,tok.request_digest)
  OR clock_timestamp()>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT coalesce(tok.scope_token_id,tok.id),tok.period_from,tok.period_to,tok.sort;
END $$;
CREATE FUNCTION public.so_lock_read_snapshot(p_token_id uuid,p_kind text,p_visibility_digest bytea,p_request_digest bytea DEFAULT NULL)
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
 IF s.actor_user_id IS DISTINCT FROM public.so_user_id() OR s.visibility_digest IS DISTINCT FROM p_visibility_digest OR tok.request_digest IS DISTINCT FROM p_request_digest THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 t:=clock_timestamp();
 IF t>=tok.forget_at THEN RAISE EXCEPTION '읽기 token 범위 불일치' USING ERRCODE='22023'; END IF;
 IF t>=s.expires_at THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 RETURN QUERY SELECT s.id,s.as_of,s.expires_at,tok.after_position;
END $$;
CREATE FUNCTION public.so_cleanup_read_snapshots(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$ DECLARE n integer; m integer; t timestamptz:=clock_timestamp(); BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 OR public.so_seller_id() IS NULL THEN RAISE EXCEPTION '읽기 snapshot 정리 seller/제한 필요' USING ERRCODE='22023'; END IF;
 WITH doomed AS (SELECT id FROM public.read_snapshots WHERE seller_id=public.so_seller_id() AND expires_at<=t ORDER BY expires_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit),
 removed AS (DELETE FROM public.read_snapshots s USING doomed d WHERE s.id=d.id RETURNING s.id) SELECT count(*)::integer INTO n FROM removed;
 WITH forgotten AS (SELECT id FROM public.read_snapshot_tokens WHERE seller_id=public.so_seller_id() AND snapshot_id IS NULL AND forget_at<=t ORDER BY forget_at,id FOR UPDATE SKIP LOCKED LIMIT p_limit),
 removed AS (DELETE FROM public.read_snapshot_tokens s USING forgotten f WHERE s.id=f.id RETURNING s.id) SELECT count(*)::integer INTO m FROM removed;
 RETURN n+m;
END $$;
DO $$ DECLARE r record; BEGIN FOR r IN SELECT oid::regprocedure sig FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('so_read_revenue_valid','so_read_scope_digest','so_read_ids_valid','so_read_snapshot_guard','so_read_snapshot_complete','so_read_cursor_binding','so_lock_read_snapshot','so_cleanup_read_snapshots') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery',r.sig); END LOOP; END $$;
GRANT EXECUTE ON FUNCTION public.so_read_revenue_valid(jsonb),public.so_read_cursor_binding(uuid,text,bytea),public.so_lock_read_snapshot(uuid,text,bytea,bytea) TO sellerorder_app;
GRANT EXECUTE ON FUNCTION public.so_cleanup_read_snapshots(integer) TO sellerorder_cleanup;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '읽기 snapshot은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
