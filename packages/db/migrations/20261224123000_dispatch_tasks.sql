-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-184 6/6: "기다리기"와 두 할 일의 저장 조건. 의미는 DB.md §27.8·§27.9·§27.14. 할 일을 만들고 닫는 것은 T277-199다.
-- 1. "기다리기"로 고른 때는 있는 상품주문에 한 번 남기고 바꾸거나 지우지 않는다. 누른 사람은 예외의 사건에 있다.
CREATE FUNCTION public.so_dispatch_wait_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN RAISE EXCEPTION '기다리기로 고른 때는 한 번만 남김' USING ERRCODE='23514'; END $$;
REVOKE ALL ON FUNCTION public.so_dispatch_wait_guard() FROM PUBLIC;
CREATE TRIGGER dispatch_wait_insert BEFORE INSERT ON public.order_items FOR EACH ROW WHEN (NEW.dispatch_wait_chosen_at IS NOT NULL) EXECUTE FUNCTION public.so_dispatch_wait_guard();
CREATE TRIGGER dispatch_wait_update BEFORE UPDATE ON public.order_items FOR EACH ROW WHEN (OLD.dispatch_wait_chosen_at IS NOT NULL AND NEW.dispatch_wait_chosen_at IS DISTINCT FROM OLD.dispatch_wait_chosen_at) EXECUTE FUNCTION public.so_dispatch_wait_guard();
-- 2. 공급처가 원인인 예외를 받는다. 나머지는 직전 본문 그대로다.
CREATE OR REPLACE FUNCTION public.so_relational_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE p record; c record; s record; value uuid; row_data jsonb; target text; instant timestamptz;
BEGIN
  row_data:=to_jsonb(NEW); instant:=clock_timestamp();
  IF TG_TABLE_NAME='account_leases' THEN
    IF NOT EXISTS(SELECT 1 FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id AND connection_id IS NOT DISTINCT FROM NEW.connection_id AND supplier_connection_id IS NOT DISTINCT FROM NEW.supplier_connection_id) THEN
      RAISE EXCEPTION '계정 임대/Job 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='channel_connections' THEN
    IF NOT EXISTS(SELECT 1 FROM sales_sources WHERE seller_id=NEW.seller_id AND id=NEW.sales_source_id AND kind='toss') THEN
      RAISE EXCEPTION '연결은 토스 판매 경로만 허용' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='tracking_reservations' THEN
    IF NOT EXISTS(SELECT 1 FROM shipments sh JOIN fulfillment_runs f ON f.seller_id=sh.seller_id AND f.id=sh.fulfillment_id WHERE sh.seller_id=NEW.seller_id AND sh.id=NEW.shipment_id AND f.order_item_id=NEW.order_item_id) THEN
      RAISE EXCEPTION '송장/상품주문 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='exceptions' THEN
    target:=CASE NEW.cause_domain WHEN 'connection' THEN 'channel_connections' WHEN 'job' THEN 'jobs' WHEN 'fulfillment' THEN 'fulfillment_runs' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'intake' THEN 'intakes' WHEN 'listing' THEN 'sales_listings' WHEN 'ai_task' THEN 'ai_tasks' WHEN 'device' THEN 'runner_devices' WHEN 'order_item' THEN 'order_items' WHEN 'supplier' THEN 'suppliers' END;
    IF target IS NULL THEN RAISE EXCEPTION '알 수 없는 예외 도메인' USING ERRCODE='23514'; END IF;
    EXECUTE format('SELECT id FROM %I WHERE seller_id=$1 AND id=$2',target) INTO value USING NEW.seller_id,NEW.cause_id;
    IF value IS NULL THEN RAISE EXCEPTION '예외 원인 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='supplier_replies' THEN
    IF NEW.grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.order_item_id IS NOT NULL AND p.order_item_id<>NEW.order_item_id)
        OR p.verified_at IS NULL OR p.locked_at IS NOT NULL OR p.revoked_at IS NOT NULL OR (p.expires_at IS NOT NULL AND clock_timestamp()>=p.expires_at) THEN
        RAISE EXCEPTION '회신/grant 대상 불일치' USING ERRCODE='23514'; END IF;
      IF NEW.line_id IS NOT NULL AND EXISTS(SELECT 1 FROM po_lines line JOIN fulfillment_runs f ON f.seller_id=line.seller_id AND f.id=line.fulfillment_id WHERE line.seller_id=NEW.seller_id AND line.id=NEW.line_id AND f.portal_locked_at IS NOT NULL) THEN
        RAISE EXCEPTION '잠긴 상품주문 포털 회신 금지' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT * INTO c FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.receipt_id;
    IF c.id IS NULL OR c.idempotency_key<>NEW.client_request_uuid OR c.request_digest<>NEW.request_digest OR (NEW.grant_id IS NOT NULL AND (c.actor_type<>'portal_grant' OR c.actor_id<>NEW.grant_id)) THEN
      RAISE EXCEPTION '회신/receipt 귀속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='share_attempts' THEN
    IF NEW.portal_grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.portal_grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.expires_at IS NOT NULL AND NEW.expires_at>p.expires_at) THEN
        RAISE EXCEPTION '공유/grant 소속·기한 불일치' USING ERRCODE='23514'; END IF;
    END IF;
    IF NEW.file_asset_id IS NOT NULL AND EXISTS(SELECT 1 FROM file_assets WHERE id=NEW.file_asset_id AND delete_due_at IS NOT NULL AND NEW.expires_at>delete_due_at) THEN
      RAISE EXCEPTION '파일 기한을 넘는 공유' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='order_form_lines' THEN
    IF NOT EXISTS(SELECT 1 FROM mapping_rules WHERE seller_id=NEW.seller_id AND listing_id=NEW.listing_id AND sale_option_id=NEW.sale_option_id AND retired_at IS NULL) THEN
      RAISE EXCEPTION '선택 목록/옵션 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='notification_deliveries' THEN
    IF NEW.subscription_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM notifications n JOIN desktop_push_subscriptions d ON d.seller_id=n.seller_id AND d.user_id=n.recipient_user_id WHERE n.seller_id=NEW.seller_id AND n.id=NEW.notification_id AND d.id=NEW.subscription_id) THEN
      RAISE EXCEPTION '알림/구독 대표 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='intakes' THEN
    IF NEW.submission_receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.submission_receipt_id AND actor_type='public_form' AND actor_id=NEW.order_form_id) THEN
      RAISE EXCEPTION '공개 접수/form receipt 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  -- 참조되는 파일은 검사 통과·미삭제 객체만 허용한다. 가림 후 감사 참조는 그대로 보존한다.
  FOR target,value IN SELECT e.key,(e.value#>>'{}')::uuid FROM jsonb_each(row_data) e WHERE e.key IN ('file_asset_id','original_asset_id','photo_asset_id','template_asset_id','evidence_asset_id','masked_evidence_asset_id') AND e.value<>'null'::jsonb LOOP
    IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=NEW.seller_id AND id=value AND inspection_state='사용가능' AND deleted_at IS NULL AND verified_media_type IS NOT NULL AND verified_byte_size IS NOT NULL AND checked_at IS NOT NULL) THEN
      RAISE EXCEPTION '검사하지 않은/삭제된 파일 참조' USING ERRCODE='23514'; END IF;
  END LOOP;
  RETURN NULL;
END $_$;
-- 3. 홈 할 일의 대상에 공급처를 더하고 두 예외의 대상을 확인한다. 나머지는 직전 본문 그대로다.
CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; causes uuid[]; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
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
   tbl:=CASE NEW.target_kind WHEN 'order_item' THEN 'order_items' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'device' THEN 'runner_devices' WHEN 'product' THEN 'products' WHEN 'sale_option' THEN 'sale_options' WHEN 'supplier' THEN 'suppliers' ELSE 'channel_connections' END;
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
  FOR ex IN SELECT * FROM public.exceptions WHERE seller_id=NEW.seller_id AND id=ANY(NEW.exception_ids) LOOP
   IF ex.kind='dispatch_after_due' AND ROW(NEW.target_kind,NEW.target_id,NEW.category,NEW.urgent) IS DISTINCT FROM ROW('batch'::text,ex.cause_id,'발주·상품'::text,true) THEN RAISE EXCEPTION '발송 기한 할 일의 발주서 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='dispatch_time_missing' AND ROW(NEW.target_kind,NEW.target_id,NEW.category) IS DISTINCT FROM ROW('supplier'::text,ex.cause_id,'발주·상품'::text) THEN RAISE EXCEPTION '발주 시각이 없는 할 일의 공급처 대상 불일치' USING ERRCODE='23514'; END IF;
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
  END LOOP;
  -- 품목명 할 일은 공급처와 판매 옵션의 짝마다 한 줄이다. 공급처는 근거 예외에서 읽는다(DB.md §22.4).
  -- 이 열을 모르는 서버가 비워 두면 근거의 공급처가 하나일 때만 채운다. 여럿을 한 줄에 합친 옛 모양은 비워 둔 채 받는다.
  IF NEW.action_key='supplier_item_name_missing' AND NEW.target_kind='sale_option' THEN
   SELECT array_agg(DISTINCT x.supplier_id) INTO causes FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=ANY(NEW.exception_ids);
   IF NEW.supplier_id IS NULL THEN IF cardinality(causes)=1 THEN NEW.supplier_id:=causes[1]; END IF;
   ELSIF causes IS DISTINCT FROM ARRAY[NEW.supplier_id] THEN RAISE EXCEPTION '품목명 할 일의 공급처와 예외 근거 불일치' USING ERRCODE='23514'; END IF;
  END IF;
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

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 여섯 파일을 차례로 되돌린다. 뒤의 파일에서 막힐 자료도 첫 down인 여기서 함께 보고, 있으면 아무것도 되돌리지 않는다.
LOCK TABLE public.product_schedules,public.schedule_slots,public.schedule_occurrences,public.supplier_closed_days,public.purchase_orders,public.order_items,public.exceptions,public.read_snapshot_tasks IN SHARE ROW EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(x.why,', ') INTO r FROM (VALUES
  ('내 발주 시각',EXISTS(SELECT 1 FROM public.product_schedules WHERE workplace)),
  ('공급처 발주 시각',EXISTS(SELECT 1 FROM public.product_schedules WHERE supplier_id IS NOT NULL)),
  ('쉬는 날',EXISTS(SELECT 1 FROM public.supplier_closed_days)),
  ('요일을 고른 줄',EXISTS(SELECT 1 FROM public.schedule_slots WHERE weekdays<>127)),
  ('끄거나 지운 줄',EXISTS(SELECT 1 FROM public.schedule_slots WHERE NOT enabled OR retired_at IS NOT NULL)),
  ('하루 수집',EXISTS(SELECT 1 FROM public.schedule_occurrences WHERE kind<>'dispatch')),
  ('일정 변경으로 비운 발주서',EXISTS(SELECT 1 FROM public.purchase_orders WHERE slot_released)),
  ('미리 보낸 발주서',EXISTS(SELECT 1 FROM public.purchase_orders WHERE advanced_from_at IS NOT NULL)),
  ('기다리기로 고른 주문',EXISTS(SELECT 1 FROM public.order_items WHERE dispatch_wait_chosen_at IS NOT NULL)),
  ('열린 발송 기한 할 일',EXISTS(SELECT 1 FROM public.exceptions WHERE kind='dispatch_after_due' AND state NOT IN ('해결됨','자동해소됨'))),
  ('열린 발주 시각 없음 할 일',EXISTS(SELECT 1 FROM public.exceptions WHERE kind='dispatch_time_missing' AND state NOT IN ('해결됨','자동해소됨'))),
  ('공급처를 가리키는 홈 할 일',EXISTS(SELECT 1 FROM public.read_snapshot_tasks WHERE target_kind='supplier'))) x(why,found) WHERE x.found;
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.so_read_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $_$
DECLARE s public.read_snapshots; sc public.read_snapshots; tok public.read_snapshot_tokens; ex public.exceptions; b public.purchase_orders; cp public.collection_checkpoints; l public.sales_listings; opt public.sale_options; causes uuid[]; member jsonb; ids uuid[]; tbl text; target uuid; BEGIN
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
  FOR ex IN SELECT * FROM public.exceptions WHERE seller_id=NEW.seller_id AND id=ANY(NEW.exception_ids) LOOP
   IF ex.kind='collection_delayed' AND (NEW.target_kind<>'collection_scope' OR NEW.target_id IS DISTINCT FROM ex.cause_id OR NEW.operation_kind IS DISTINCT FROM ex.read_operation_kind OR NEW.relation<>'unrelated' OR NEW.category<>'연결·실행기') THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514'; END IF;
   IF NEW.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(NEW.job_ids)) THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
  END LOOP;
  -- 품목명 할 일은 공급처와 판매 옵션의 짝마다 한 줄이다. 공급처는 근거 예외에서 읽는다(DB.md §22.4).
  -- 이 열을 모르는 서버가 비워 두면 근거의 공급처가 하나일 때만 채운다. 여럿을 한 줄에 합친 옛 모양은 비워 둔 채 받는다.
  IF NEW.action_key='supplier_item_name_missing' AND NEW.target_kind='sale_option' THEN
   SELECT array_agg(DISTINCT x.supplier_id) INTO causes FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=ANY(NEW.exception_ids);
   IF NEW.supplier_id IS NULL THEN IF cardinality(causes)=1 THEN NEW.supplier_id:=causes[1]; END IF;
   ELSIF causes IS DISTINCT FROM ARRAY[NEW.supplier_id] THEN RAISE EXCEPTION '품목명 할 일의 공급처와 예외 근거 불일치' USING ERRCODE='23514'; END IF;
  END IF;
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
CREATE OR REPLACE FUNCTION public.so_relational_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE p record; c record; s record; value uuid; row_data jsonb; target text; instant timestamptz;
BEGIN
  row_data:=to_jsonb(NEW); instant:=clock_timestamp();
  IF TG_TABLE_NAME='account_leases' THEN
    IF NOT EXISTS(SELECT 1 FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id AND connection_id IS NOT DISTINCT FROM NEW.connection_id AND supplier_connection_id IS NOT DISTINCT FROM NEW.supplier_connection_id) THEN
      RAISE EXCEPTION '계정 임대/Job 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='channel_connections' THEN
    IF NOT EXISTS(SELECT 1 FROM sales_sources WHERE seller_id=NEW.seller_id AND id=NEW.sales_source_id AND kind='toss') THEN
      RAISE EXCEPTION '연결은 토스 판매 경로만 허용' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='tracking_reservations' THEN
    IF NOT EXISTS(SELECT 1 FROM shipments sh JOIN fulfillment_runs f ON f.seller_id=sh.seller_id AND f.id=sh.fulfillment_id WHERE sh.seller_id=NEW.seller_id AND sh.id=NEW.shipment_id AND f.order_item_id=NEW.order_item_id) THEN
      RAISE EXCEPTION '송장/상품주문 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='exceptions' THEN
    target:=CASE NEW.cause_domain WHEN 'connection' THEN 'channel_connections' WHEN 'job' THEN 'jobs' WHEN 'fulfillment' THEN 'fulfillment_runs' WHEN 'batch' THEN 'purchase_orders' WHEN 'claim' THEN 'claims' WHEN 'intake' THEN 'intakes' WHEN 'listing' THEN 'sales_listings' WHEN 'ai_task' THEN 'ai_tasks' WHEN 'device' THEN 'runner_devices' WHEN 'order_item' THEN 'order_items' END;
    IF target IS NULL THEN RAISE EXCEPTION '알 수 없는 예외 도메인' USING ERRCODE='23514'; END IF;
    EXECUTE format('SELECT id FROM %I WHERE seller_id=$1 AND id=$2',target) INTO value USING NEW.seller_id,NEW.cause_id;
    IF value IS NULL THEN RAISE EXCEPTION '예외 원인 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='supplier_replies' THEN
    IF NEW.grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.order_item_id IS NOT NULL AND p.order_item_id<>NEW.order_item_id)
        OR p.verified_at IS NULL OR p.locked_at IS NOT NULL OR p.revoked_at IS NOT NULL OR (p.expires_at IS NOT NULL AND clock_timestamp()>=p.expires_at) THEN
        RAISE EXCEPTION '회신/grant 대상 불일치' USING ERRCODE='23514'; END IF;
      IF NEW.line_id IS NOT NULL AND EXISTS(SELECT 1 FROM po_lines line JOIN fulfillment_runs f ON f.seller_id=line.seller_id AND f.id=line.fulfillment_id WHERE line.seller_id=NEW.seller_id AND line.id=NEW.line_id AND f.portal_locked_at IS NOT NULL) THEN
        RAISE EXCEPTION '잠긴 상품주문 포털 회신 금지' USING ERRCODE='23514'; END IF;
    END IF;
    SELECT * INTO c FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.receipt_id;
    IF c.id IS NULL OR c.idempotency_key<>NEW.client_request_uuid OR c.request_digest<>NEW.request_digest OR (NEW.grant_id IS NOT NULL AND (c.actor_type<>'portal_grant' OR c.actor_id<>NEW.grant_id)) THEN
      RAISE EXCEPTION '회신/receipt 귀속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='share_attempts' THEN
    IF NEW.portal_grant_id IS NOT NULL THEN
      SELECT * INTO p FROM portal_grants WHERE seller_id=NEW.seller_id AND id=NEW.portal_grant_id;
      IF p.id IS NULL OR p.batch_id IS DISTINCT FROM NEW.batch_id OR p.claim_id IS DISTINCT FROM NEW.claim_id OR (p.expires_at IS NOT NULL AND NEW.expires_at>p.expires_at) THEN
        RAISE EXCEPTION '공유/grant 소속·기한 불일치' USING ERRCODE='23514'; END IF;
    END IF;
    IF NEW.file_asset_id IS NOT NULL AND EXISTS(SELECT 1 FROM file_assets WHERE id=NEW.file_asset_id AND delete_due_at IS NOT NULL AND NEW.expires_at>delete_due_at) THEN
      RAISE EXCEPTION '파일 기한을 넘는 공유' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='order_form_lines' THEN
    IF NOT EXISTS(SELECT 1 FROM mapping_rules WHERE seller_id=NEW.seller_id AND listing_id=NEW.listing_id AND sale_option_id=NEW.sale_option_id AND retired_at IS NULL) THEN
      RAISE EXCEPTION '선택 목록/옵션 소속 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='notification_deliveries' THEN
    IF NEW.subscription_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM notifications n JOIN desktop_push_subscriptions d ON d.seller_id=n.seller_id AND d.user_id=n.recipient_user_id WHERE n.seller_id=NEW.seller_id AND n.id=NEW.notification_id AND d.id=NEW.subscription_id) THEN
      RAISE EXCEPTION '알림/구독 대표 불일치' USING ERRCODE='23514'; END IF;
  ELSIF TG_TABLE_NAME='intakes' THEN
    IF NEW.submission_receipt_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM command_receipts WHERE seller_id=NEW.seller_id AND id=NEW.submission_receipt_id AND actor_type='public_form' AND actor_id=NEW.order_form_id) THEN
      RAISE EXCEPTION '공개 접수/form receipt 불일치' USING ERRCODE='23514'; END IF;
  END IF;
  -- 참조되는 파일은 검사 통과·미삭제 객체만 허용한다. 가림 후 감사 참조는 그대로 보존한다.
  FOR target,value IN SELECT e.key,(e.value#>>'{}')::uuid FROM jsonb_each(row_data) e WHERE e.key IN ('file_asset_id','original_asset_id','photo_asset_id','template_asset_id','evidence_asset_id','masked_evidence_asset_id') AND e.value<>'null'::jsonb LOOP
    IF NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=NEW.seller_id AND id=value AND inspection_state='사용가능' AND deleted_at IS NULL AND verified_media_type IS NOT NULL AND verified_byte_size IS NOT NULL AND checked_at IS NOT NULL) THEN
      RAISE EXCEPTION '검사하지 않은/삭제된 파일 참조' USING ERRCODE='23514'; END IF;
  END LOOP;
  RETURN NULL;
END $_$;
DROP TRIGGER dispatch_wait_update ON public.order_items;
DROP TRIGGER dispatch_wait_insert ON public.order_items;
DROP FUNCTION public.so_dispatch_wait_guard();
