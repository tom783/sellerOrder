-- migrate:up
-- T277-410 시제품 P1. 실행기 안의 합성 DB에만 적용한다. 제품 migration이 아니다.
-- 표와 트리거는 그대로 두고 가드 함수 안의 되풀이 조회와 행마다 새로 세우는 계획만 줄인다.
SET LOCAL ROLE sellerorder_owner;
CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; causes uuid[]; member jsonb; ids uuid[]; tbl text; target uuid; exceptions_cursor refcursor; single_evidence boolean; product_found uuid; BEGIN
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
   AND num_nonnulls(NEW.actor_user_id,NEW.visibility_digest,NEW.work_from,NEW.work_to,NEW.display_from,NEW.display_to,NEW.connection_token_id,NEW.connection_row_count,NEW.build_xid,NEW.mvcc_snapshot,
      NEW.next_dispatch_state,NEW.next_dispatch_at,NEW.next_dispatch_reason)=0 THEN RETURN NEW; END IF;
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
 IF TG_TABLE_NAME='read_snapshot_tasks' THEN
  single_evidence:=cardinality(NEW.product_ids)=1 AND array_ndims(NEW.product_ids)=1 AND array_lower(NEW.product_ids,1)=1
   AND cardinality(NEW.exception_ids)=1 AND array_ndims(NEW.exception_ids)=1 AND array_lower(NEW.exception_ids,1)=1
   AND NEW.target_kind IN ('order_item','claim');
 END IF;
 IF single_evidence THEN
  SELECT r.id,r.kind,r.actor_user_id,r.expires_at,r.build_xid,
   (SELECT p.id FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_ids[1]),
   CASE NEW.target_kind
    WHEN 'order_item' THEN (SELECT i.id FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.target_id)
    WHEN 'claim' THEN (SELECT c.id FROM public.claims c WHERE c.seller_id=NEW.seller_id AND c.id=NEW.target_id)
   END
  INTO s.id,s.kind,s.actor_user_id,s.expires_at,s.build_xid,product_found,target FROM public.read_snapshots r WHERE r.seller_id=NEW.seller_id AND r.id=NEW.snapshot_id FOR KEY SHARE OF r;
 ELSIF TG_TABLE_NAME<>'read_snapshot_tokens' THEN
  SELECT r.id,r.kind,r.actor_user_id,r.expires_at,r.build_xid INTO s.id,s.kind,s.actor_user_id,s.expires_at,s.build_xid FROM public.read_snapshots r WHERE r.seller_id=NEW.seller_id AND r.id=NEW.snapshot_id FOR KEY SHARE;
 ELSE
  SELECT * INTO s FROM public.read_snapshots WHERE seller_id=NEW.seller_id AND id=NEW.snapshot_id FOR KEY SHARE;
 END IF;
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
  IF s.kind<>'home' THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF single_evidence THEN
   SELECT e.id,e.kind,e.cause_id,e.cause_domain,e.read_operation_kind INTO ex.id,ex.kind,ex.cause_id,ex.cause_domain,ex.read_operation_kind FROM public.exceptions e WHERE e.seller_id=NEW.seller_id AND e.id=NEW.exception_ids[1];
   IF product_found IS NULL OR ex.id IS NULL THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  ELSE
   IF (cardinality(NEW.product_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'products',NEW.product_ids))
    OR (cardinality(NEW.exception_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'exceptions',NEW.exception_ids)) THEN
    RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  IF (cardinality(NEW.listing_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'sales_listings',NEW.listing_ids))
   OR (cardinality(NEW.job_ids) IS DISTINCT FROM 0 AND NOT public.so_read_ids_valid(NEW.seller_id,'jobs',NEW.job_ids)) THEN
   RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.target_kind<>'mapping_group' THEN
   IF single_evidence IS NOT TRUE THEN
    tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' WHEN 'product' THEN 'products' WHEN 'sale_option' THEN 'sale_options' WHEN 'supplier' THEN 'suppliers' ELSE 'channel_connections' END;
    EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2',tbl) INTO target USING NEW.seller_id,NEW.target_id;
   END IF;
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
         ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND e.line_id=x.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) END) THEN RAISE EXCEPTION '보낼 발주에 든 상품 누락' USING ERRCODE='23514'; END IF;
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
  -- 단일 근거는 이미 읽었다. 여러 근거는 기존 조회의 행을 차례로 검사한다.
  IF single_evidence IS NOT TRUE THEN
   OPEN exceptions_cursor FOR SELECT e.* FROM unnest(NEW.exception_ids) u(id) CROSS JOIN LATERAL (SELECT q.* FROM public.exceptions q WHERE q.seller_id=NEW.seller_id AND q.id=u.id OFFSET 0) e;
  END IF;
  LOOP
   IF single_evidence IS NOT TRUE THEN
    FETCH exceptions_cursor INTO ex;
    EXIT WHEN NOT FOUND;
   END IF;
   IF ex.kind='dispatch_after_due' AND ROW(NEW.target_kind,NEW.target_id,NEW.category,NEW.urgent) IS DISTINCT FROM ROW('batch'::text,ex.cause_id,'발주·상품'::text,true) THEN RAISE EXCEPTION '발송 기한 할 일의 발주서 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='dispatch_time_missing' AND ROW(NEW.target_kind,NEW.target_id,NEW.category) IS DISTINCT FROM ROW('supplier'::text,ex.cause_id,'발주·상품'::text) THEN RAISE EXCEPTION '발주 시각이 없는 할 일의 공급처 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
   EXIT WHEN single_evidence;
  END LOOP;
  IF single_evidence IS NOT TRUE THEN CLOSE exceptions_cursor; END IF;
  -- 품목명 할 일은 공급처와 판매 옵션의 짝마다 한 줄이다. 공급처는 근거 예외에서 읽는다(DB.md §22.4).
  -- 이 열을 모르는 서버가 비워 두면 근거의 공급처가 하나일 때만 채운다. 여럿을 한 줄에 합친 옛 모양은 비워 둔 채 받는다.
  IF NEW.action_key='supplier_item_name_missing' AND NEW.target_kind='sale_option' THEN
   SELECT array_agg(DISTINCT x.supplier_id) INTO causes FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=ANY(NEW.exception_ids);
   IF NEW.supplier_id IS NULL THEN IF cardinality(causes)=1 THEN NEW.supplier_id:=causes[1]; END IF;
   ELSIF causes IS DISTINCT FROM ARRAY[NEW.supplier_id] THEN RAISE EXCEPTION '품목명 할 일의 공급처와 예외 근거 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  IF NEW.target_kind='operation_scope' THEN
   IF cardinality(NEW.job_ids)=0 OR EXISTS(SELECT 1 FROM public.jobs j WHERE j.seller_id=NEW.seller_id AND j.id=ANY(NEW.job_ids) AND (j.connection_id IS DISTINCT FROM NEW.target_id OR j.kind IS DISTINCT FROM NEW.operation_kind)) THEN RAISE EXCEPTION '현재 작업 종류/연결 원천 필요' USING ERRCODE='23514'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatches' THEN
  SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF s.kind<>'home' OR ROW(NEW.scheduled_at,NEW.batch_state) IS DISTINCT FROM ROW(b.scheduled_at,b.state) OR NEW.sent IS DISTINCT FROM (b.delivered_at IS NOT NULL)
   OR (NEW.sent AND ROW(NEW.delivery_attempt_id,NEW.delivery_event_id,NEW.delivered_at) IS DISTINCT FROM ROW(b.delivery_attempt_id,b.delivery_evidence_event_id,b.delivered_at)) THEN RAISE EXCEPTION '현재 차수 전달 근거 불일치' USING ERRCODE='23514'; END IF;
  -- 이 열을 모르는 서버가 비워 두면 원본 값을 채운다. NULL로 남는 것은 이 판 전의 행뿐이다.
  NEW.channel_snapshot:=coalesce(NEW.channel_snapshot,b.channel_snapshot);
  IF NEW.channel_snapshot IS DISTINCT FROM b.channel_snapshot THEN RAISE EXCEPTION '현재 차수 전달 경로 불일치' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='read_snapshot_dispatch_items' THEN
  IF NOT EXISTS(SELECT 1 FROM public.po_lines pl JOIN public.order_items i ON i.seller_id=pl.seller_id AND i.id=pl.order_item_id LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE pl.seller_id=NEW.seller_id AND pl.batch_id=NEW.batch_id AND pl.order_item_id=NEW.order_item_id AND i.sale_option_id IS NOT DISTINCT FROM NEW.sale_option_id AND o.product_id IS NOT DISTINCT FROM NEW.product_id) THEN
   IF NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
   RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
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

CREATE OR REPLACE FUNCTION public.so_read_snapshot_remaining() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE kept boolean; BEGIN
 -- 줄 찾기와 제외 확인을 한 조회로 한다. 조건은 so_handoff_open_items와 같다(시제품이라 두 곳에 적었다).
 kept:=EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id AND l.ended_at IS NULL
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END);
 -- 이 열을 모르는 서버가 비워 두면 채운다.
 NEW.remaining:=coalesce(NEW.remaining,kept);
 IF NEW.remaining<>kept THEN RAISE EXCEPTION '남은 주문 표시와 발주 줄 불일치' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_read_snapshot_task_facts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c record; o record; item uuid:=NEW.target_id; BEGIN
 IF NEW.target_kind='claim' OR NEW.claim_id IS NOT NULL THEN
  SELECT q.order_item_id,q.kind,q.cancel_state,q.return_state INTO c FROM public.claims q WHERE q.seller_id=NEW.seller_id AND q.id=CASE NEW.target_kind WHEN 'claim' THEN NEW.target_id ELSE NEW.claim_id END;
  IF NOT FOUND THEN RAISE EXCEPTION '할 일의 클레임 없음' USING ERRCODE='23503'; END IF;
  IF NEW.target_kind='order_item' AND c.order_item_id<>NEW.target_id THEN RAISE EXCEPTION '할 일의 클레임과 상품주문 불일치' USING ERRCODE='23514'; END IF;
  IF NEW.claim_type<>c.kind OR NEW.claim_state<>coalesce(c.cancel_state,c.return_state) THEN RAISE EXCEPTION '할 일의 클레임 값과 원천 불일치' USING ERRCODE='23514'; END IF;
  item:=c.order_item_id;
 END IF;
 -- 고쳐진 옛 송장은 지금의 판과 짝이 아니다. 서버가 읽은 뒤에 고쳐진 송장은 이 snapshot에서 아직 고쳐지지 않았으므로 저장된다.
 IF NEW.shipment_id IS NOT NULL THEN
  IF (SELECT i.mutation_revision FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=item AND i.id=(SELECT q.order_item_id FROM public.fulfillment_runs q WHERE q.seller_id=NEW.seller_id
    AND q.id=(SELECT h.fulfillment_id FROM public.shipments h WHERE h.seller_id=NEW.seller_id AND h.id=NEW.shipment_id AND h.superseded_at IS NULL))) IS DISTINCT FROM NEW.order_revision THEN
   RAISE EXCEPTION '할 일의 송장과 상품주문의 판 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.relation='unlinked_claim' THEN
  SELECT * INTO STRICT o FROM public.so_read_order_listing(NEW.seller_id,item);
  -- 서버는 주문의 옵션이 없으면 연결되지 않은 클레임으로 본다. 그 뒤에 판매 줄을 연결해도 끝난 주문의 옵션은 채워지지 않는다.
  IF cardinality(o.product_ids)>0 AND o.own_product_id IS NOT NULL THEN RAISE EXCEPTION '상품에 연결된 주문의 클레임은 상품의 할 일' USING ERRCODE='23514'; END IF;
  NEW.listing_source_id:=o.source_id; NEW.listing_external_product_id:=o.external_product_id; NEW.listing_product_name:=o.product_name; NEW.option_name:=o.option_name;
 END IF;
 RETURN NEW;
END $$;
RESET ROLE;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '측정용 시제품은 되돌리지 않고 DB를 버린다'; END $$;
