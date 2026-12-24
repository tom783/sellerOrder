-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-205: 양식 저장은 이행의 공급처로 견주고 끝난 줄을 싣지 않는다. 제외는 줄마다, 품목명과 그 할 일은 공급처와 판매 옵션의 짝마다 하나다.
-- 의미는 DB.md §16.1·§16.2·§22.4. 이미 저장된 양식 snapshot은 고치지 않는다.
LOCK TABLE public.po_lines,public.po_exclusions,public.exceptions,public.read_snapshot_tasks IN SHARE ROW EXCLUSIVE MODE;

-- 1. 제외한 줄. 지금까지는 상품주문만 적어, 떠났다가 돌아온 줄까지 뺐다.
ALTER TABLE public.po_exclusions ADD COLUMN line_id uuid;
ALTER TABLE public.po_exclusions DISABLE TRIGGER USER;
-- 옛 행은 마지막으로 제외를 적은 때 있던 마지막 줄을 가리킨다. 앞 판은 다시 빼면 같은 행의 checked_at만 새로 적었다. updated_at은 되살리기만 해도 바뀌어 쓰지 않는다. 그런 줄이 없으면 가장 먼저 생긴 줄, 줄이 아예 없으면 NULL(아무 줄도 빼지 않음)이다.
UPDATE public.po_exclusions x SET line_id=coalesce(
 (SELECT l.id FROM public.po_lines l WHERE l.seller_id=x.seller_id AND l.batch_id=x.batch_id AND l.order_item_id=x.order_item_id AND l.created_at<=greatest(x.created_at,x.checked_at) ORDER BY l.created_at DESC,l.id DESC LIMIT 1),
 (SELECT l.id FROM public.po_lines l WHERE l.seller_id=x.seller_id AND l.batch_id=x.batch_id AND l.order_item_id=x.order_item_id ORDER BY l.created_at,l.id LIMIT 1));
ALTER TABLE public.po_exclusions ENABLE TRIGGER USER;
ALTER TABLE public.po_exclusions DROP CONSTRAINT po_exclusions_seller_id_batch_id_order_item_id_key,
 ADD CONSTRAINT po_exclusions_line_once UNIQUE NULLS NOT DISTINCT(seller_id,batch_id,order_item_id,line_id),
 ADD CONSTRAINT po_exclusions_line FOREIGN KEY(seller_id,batch_id,order_item_id,line_id) REFERENCES public.po_lines(seller_id,batch_id,order_item_id,id) DEFERRABLE INITIALLY DEFERRED;

-- 2. 양식 누락 예외의 공급처. 같은 주문이 두 공급처에서 차례로 빠지면 두 건이다. 다른 종류의 유일 조건은 그대로다.
ALTER TABLE public.exceptions ADD COLUMN supplier_id uuid;
ALTER TABLE public.exceptions DISABLE TRIGGER USER;
-- 칸 근거의 공급처, 없으면 그 주문의 진행 중인 이행의 공급처. 둘 다 없으면 NULL(모름)로 둔다.
UPDATE public.exceptions x SET supplier_id=coalesce(
 (SELECT c.supplier_id FROM public.po_exclusion_template_columns c JOIN public.po_exclusions p ON p.seller_id=c.seller_id AND p.id=c.exclusion_id
  WHERE c.seller_id=x.seller_id AND c.exception_id=x.id ORDER BY p.created_at DESC,p.id DESC LIMIT 1),
 (SELECT f.supplier_id FROM public.fulfillment_runs f WHERE f.seller_id=x.seller_id AND x.cause_domain='order_item' AND f.order_item_id=x.cause_id AND f.ended_at IS NULL))
WHERE x.kind='template_required_missing';
ALTER TABLE public.exceptions ENABLE TRIGGER USER;
ALTER TABLE public.exceptions ADD CONSTRAINT exceptions_supplier_scope CHECK(supplier_id IS NULL OR kind='template_required_missing'),
 ADD CONSTRAINT exceptions_supplier FOREIGN KEY(seller_id,supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX exceptions_by_supplier ON public.exceptions(seller_id,supplier_id) WHERE supplier_id IS NOT NULL;
DROP INDEX public.exception_open_cause;
CREATE UNIQUE INDEX exception_open_cause ON public.exceptions(seller_id,kind,cause_domain,cause_id) WHERE state IN ('열림','긴급','담당중','미룸') AND kind<>'collection_delayed' AND kind<>'template_required_missing';
CREATE UNIQUE INDEX exception_open_template ON public.exceptions(seller_id,cause_domain,cause_id,supplier_id) NULLS NOT DISTINCT WHERE state IN ('열림','긴급','담당중','미룸') AND kind='template_required_missing';
CREATE FUNCTION public.so_exception_supplier() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF NEW.supplier_id IS DISTINCT FROM OLD.supplier_id THEN RAISE EXCEPTION '예외의 공급처 변경 금지' USING ERRCODE='23514'; END IF;
  -- 다른 종류로 만든 예외에는 그때의 공급처를 알 근거가 없다. 채워 넣지 않고 막는다.
  IF NEW.kind IS DISTINCT FROM OLD.kind AND 'template_required_missing' IN (OLD.kind,NEW.kind) THEN RAISE EXCEPTION '양식 누락 예외의 종류 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 -- 이 열을 모르는 서버가 비워 두면 그 주문의 진행 중인 이행에서 읽는다.
 IF NEW.kind='template_required_missing' AND NEW.supplier_id IS NULL AND NEW.cause_domain='order_item' THEN
  SELECT f.supplier_id INTO NEW.supplier_id FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=NEW.cause_id AND f.ended_at IS NULL;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_exception_supplier() FROM PUBLIC;
CREATE TRIGGER exception_supplier BEFORE INSERT OR UPDATE OF kind,supplier_id ON public.exceptions FOR EACH ROW EXECUTE FUNCTION public.so_exception_supplier();

-- 3. 홈 할 일의 짝. 옛 snapshot은 고치지 않고 NULL(모름)로 둔다.
ALTER TABLE public.read_snapshot_tasks ADD COLUMN supplier_id uuid,
 ADD CONSTRAINT read_snapshot_tasks_supplier CHECK(supplier_id IS NULL OR (action_key='supplier_item_name_missing' AND target_kind='sale_option')),
 DROP CONSTRAINT read_snapshot_tasks_seller_id_snapshot_id_action_key_target_key,
 ADD CONSTRAINT read_snapshot_tasks_target_once UNIQUE NULLS NOT DISTINCT(seller_id,snapshot_id,action_key,target_kind,target_key,supplier_id);

-- 4. 함수 본문. 제외 조건을 함께 쓰는 여섯 함수를 한 번에 바꿔 남은 발주 줄의 뜻이 갈라지지 않게 한다.
CREATE OR REPLACE FUNCTION public.so_batch_answer_counts(p_seller uuid, p_batch uuid, OUT waiting integer, OUT answered integer, OUT unproven integer) RETURNS record
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT count(*) FILTER (WHERE f.state='발주전송됨')::integer,
  count(*) FILTER (WHERE f.state IN ('공급사확인','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료')
   OR (f.state IN ('이행중단','수취인가림') AND EXISTS(SELECT 1 FROM public.shipments s WHERE s.seller_id=f.seller_id AND s.fulfillment_id=f.id)))::integer,
  count(*) FILTER (WHERE f.state='공급사확인' AND NOT EXISTS(SELECT 1 FROM public.supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed'))::integer
 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
 WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;

CREATE OR REPLACE FUNCTION public.so_handoff_open_items(p_seller uuid, p_batch uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(DISTINCT l.order_item_id ORDER BY l.order_item_id),'{}') FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;

CREATE OR REPLACE FUNCTION public.so_self_line_kept(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.id=p_line AND (l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END)
$$;

CREATE OR REPLACE FUNCTION public.so_template_snapshot_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) AND NOT EXISTS(
  SELECT 1 FROM public.batch_template_line_snapshots s WHERE s.seller_id=l.seller_id AND s.snapshot_id=NEW.id AND s.line_id=l.id))
 OR EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id
  AND b.mutation_revision<>NEW.batch_revision AND b.template_snapshot_id IS DISTINCT FROM NEW.id) THEN
  RAISE EXCEPTION '생성 snapshot의 행 누락/동일 transaction 차수 변경' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_create_batch_template_snapshot(p_batch uuid, p_expected bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; sid uuid:=public.so_seller_id(); result uuid;
 root_tables text[]; root_ids uuid[]; check_tables text[]; check_ids uuid[]; line_fact record; need_units boolean:=false; need_units_required boolean:=false; need_name boolean:=false; units numeric; component_count integer; sku_suppliers integer;
BEGIN
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.id IS NULL THEN RAISE EXCEPTION '차수 범위 밖' USING ERRCODE='42501'; END IF;
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO root_tables,root_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id AND ended_at IS NULL
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL) q) r;
 PERFORM public.so_lock_mutation_roots(root_tables,root_ids);
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.mutation_revision IS DISTINCT FROM p_expected OR b.frozen_at IS NOT NULL THEN RAISE EXCEPTION '차수 생성 전제 판 충돌/동결됨' USING ERRCODE='40001'; END IF;
 -- 잠금 뒤 변경된 상품/옵션 소속을 옛 root 집합으로 받아들이지 않는다.
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO check_tables,check_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id AND ended_at IS NULL
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id AND l.ended_at IS NULL) q) r;
 IF (root_tables,root_ids) IS DISTINCT FROM (check_tables,check_ids) THEN RAISE EXCEPTION '생성 root 집합 변경' USING ERRCODE='40001'; END IF;
 SELECT v.* INTO t FROM public.suppliers s JOIN public.supplier_template_versions v ON v.seller_id=s.seller_id AND v.id=s.current_template_version_id WHERE s.seller_id=sid AND s.id=b.supplier_id;
 IF t.id IS NOT NULL THEN
  SELECT coalesce(bool_or(value->>'binding'='unit_quantity'),false),coalesce(bool_or(value->>'binding'='unit_quantity' AND (value->>'required')::boolean),false),coalesce(bool_or(value->>'binding'='supplier_item_name' AND (value->>'required')::boolean),false) INTO need_units,need_units_required,need_name FROM jsonb_array_elements(t.column_specs);
 END IF;
 INSERT INTO public.batch_template_snapshots(seller_id,batch_id,supplier_id,batch_revision,template_version_id,template_revision,rule_format_version,batch_date)
 VALUES(sid,b.id,b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version,(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date) RETURNING id INTO result;
 FOR line_fact IN SELECT x.id line_id,x.order_item_id,i.sale_option_id,i.quantity,o.mutation_revision,n.item_name,x.supplier_id line_supplier,f.supplier_id run_supplier
 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id
 JOIN public.fulfillment_runs f ON f.seller_id=x.seller_id AND f.id=x.fulfillment_id
 LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
 LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=o.seller_id AND n.sale_option_id=o.id AND n.supplier_id=b.supplier_id
 WHERE x.seller_id=sid AND x.batch_id=b.id AND x.ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND e.line_id=x.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) ORDER BY x.id LOOP
  SELECT count(*)::integer,max(c.units)::numeric,count(DISTINCT k.supplier_id)::integer INTO component_count,units,sku_suppliers FROM public.option_components c LEFT JOIN public.skus k ON k.seller_id=c.seller_id AND k.id=c.sku_id WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
  IF component_count=0 THEN RAISE EXCEPTION '구성 없는 주문은 MAPPING_INCOMPLETE로 먼저 제외 필요' USING ERRCODE='23514'; END IF;
  -- 어느 공급처에 보낼지는 이행이 정한다. 상품·옵션의 공급처는 다음 주문의 기본값이라 여기서 견주지 않는다(DB.md §16.2).
  IF line_fact.line_supplier IS DISTINCT FROM b.supplier_id OR line_fact.run_supplier IS DISTINCT FROM b.supplier_id THEN RAISE EXCEPTION '생성 행의 이행 공급처 불일치' USING ERRCODE='23514'; END IF;
  -- SKU의 공급처가 차수와 달라도 서로 같으면 한 곳에 함께 보낼 수 있다. 비어 있는 SKU는 견주지 않는다. 구성끼리 갈렸을 때만 막는다.
  IF sku_suppliers>1 THEN
   RAISE EXCEPTION '구성 SKU의 다른 공급처로 분할 발주 불가' USING ERRCODE='23514'; END IF;
  IF need_name AND line_fact.item_name IS NULL THEN RAISE EXCEPTION '양식 필수 공급처 품목명 누락: 먼저 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  units:=NULL;
  IF need_units THEN
   IF component_count=1 THEN
    SELECT c.units::numeric*line_fact.quantity INTO units FROM public.option_components c WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
   ELSE units:=NULL; END IF;
   IF need_units_required AND units IS NULL THEN RAISE EXCEPTION '필수 낱개 수량 미정: 해당 주문 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO public.batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,sale_option_id,option_revision,supplier_item_name_text,order_quantity_text,unit_quantity_text)
  VALUES(sid,b.id,result,line_fact.line_id,line_fact.order_item_id,line_fact.sale_option_id,line_fact.mutation_revision,line_fact.item_name,line_fact.quantity::text,units::text);
 END LOOP;
 RETURN result;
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

CREATE OR REPLACE FUNCTION public.so_set_supplier_item_name(p_option uuid, p_supplier uuid, p_expected bigint, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o public.sale_options; pid uuid; actor uuid; BEGIN
 actor:=public.so_template_owner();
 SELECT product_id INTO pid FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF pid IS NULL OR NOT EXISTS(SELECT 1 FROM public.suppliers WHERE seller_id=public.so_seller_id() AND id=p_supplier) THEN RAISE EXCEPTION '옵션/공급처 범위 밖' USING ERRCODE='42501'; END IF;
 PERFORM public.so_lock_mutation_roots(ARRAY['suppliers','products','sale_options'],ARRAY[p_supplier,pid,p_option]);
 SELECT * INTO o FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF o.product_id IS DISTINCT FROM pid OR o.mutation_revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION '품목명 저장 전제 판 충돌' USING ERRCODE='40001'; END IF;
 -- 품목명은 공급처와 판매 옵션의 짝이다. 지금 상품의 공급처가 아니어도 적는다(대체 공급처, 바꾸기 전 공급처. DB.md §16.1).
 IF p_name IS NULL THEN DELETE FROM public.sale_option_supplier_items WHERE seller_id=o.seller_id AND sale_option_id=o.id AND supplier_id=p_supplier;
 ELSE INSERT INTO public.sale_option_supplier_items(seller_id,sale_option_id,supplier_id,item_name,confirmed_by_user_id) VALUES(o.seller_id,o.id,p_supplier,p_name,actor)
 ON CONFLICT(seller_id,sale_option_id,supplier_id) DO UPDATE SET item_name=excluded.item_name,confirmed_by_user_id=excluded.confirmed_by_user_id,confirmed_at=clock_timestamp()
 WHERE sale_option_supplier_items.item_name IS DISTINCT FROM excluded.item_name; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
  NEW.template_transaction_id:=CASE WHEN NEW.reason='양식 필수 칸 비어 있음' THEN pg_current_xact_id() ELSE NULL END;
  -- 제외는 주문이 아니라 그 차수의 줄 하나를 뺀다. 끝난 뒤 돌아온 줄은 새 줄이다(DB.md §16.2).
  -- 줄을 고르는 동안 다른 transaction이 줄을 끝내지 못하게 상품주문을 먼저 잠근다. 뒤의 z_mutation_propagate가 처음 잡는 잠금과 같다.
  IF NEW.line_id IS NULL THEN
   PERFORM 1 FROM public.order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
   SELECT l.id INTO NEW.line_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id
    ORDER BY l.ended_at DESC NULLS FIRST,l.created_at DESC,l.id DESC LIMIT 1;
   IF NEW.line_id IS NULL THEN RAISE EXCEPTION '제외할 발주 줄이 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.template_transaction_id IS DISTINCT FROM OLD.template_transaction_id OR (NEW.reason='양식 필수 칸 비어 있음' AND OLD.reason<>NEW.reason)) THEN
  RAISE EXCEPTION '양식 제외 최초 transaction/종류 변경 금지' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND NEW.line_id IS DISTINCT FROM OLD.line_id THEN RAISE EXCEPTION '제외한 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_exclusion_template_columns WHERE seller_id=OLD.seller_id AND exclusion_id=OLD.id) AND
 (TG_OP='DELETE' OR (to_jsonb(NEW)-'override_by'-'override_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'override_by'-'override_at'-'updated_at')) THEN
  RAISE EXCEPTION '양식 제외 근거의 원 제외 사실 불변' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_template_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c jsonb; BEGIN
 SELECT v.column_specs->(NEW.column_position-1) INTO c FROM public.po_exclusions e JOIN public.purchase_orders b ON b.seller_id=e.seller_id AND b.id=e.batch_id
 JOIN public.suppliers p ON p.seller_id=b.seller_id AND p.id=b.supplier_id
 JOIN public.supplier_template_versions v ON v.seller_id=b.seller_id AND v.supplier_id=b.supplier_id AND v.id=NEW.template_version_id
 WHERE e.seller_id=NEW.seller_id AND e.id=NEW.exclusion_id AND e.batch_id=NEW.batch_id AND NEW.supplier_id=b.supplier_id AND v.id=p.current_template_version_id
 AND b.frozen_at IS NULL AND e.reason='양식 필수 칸 비어 있음' AND e.template_transaction_id=pg_current_xact_id();
 IF c IS NULL OR (c->>'required')::boolean IS DISTINCT FROM true OR c->>'binding' IN ('blank','delivery_memo') THEN
  RAISE EXCEPTION '양식 누락 사유의 같은 차수/판/필수 칸 근거 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.exceptions x WHERE x.seller_id=NEW.seller_id AND x.id=NEW.exception_id AND x.kind='template_required_missing' AND x.supplier_id IS DISTINCT FROM NEW.supplier_id) THEN
  RAISE EXCEPTION '양식 누락 예외의 공급처 불일치' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.po_lines,public.po_exclusions,public.exceptions,public.read_snapshot_tasks IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 -- 앞 판의 유일 조건에 걸리거나, 앞 판의 함수로는 지금 보낼 줄이나 확정 뒤에 끝난 줄이 빠진 것으로 읽히는 행이 있으면 되돌리지 않는다.
 -- 확정하지 않은 차수의 끝난 줄은 막지 않는다. so_self_line_kept의 답은 달라지지만 그 함수는 확정한 자체 출고 차수에서만 불린다.
 IF EXISTS(SELECT 1 FROM public.exceptions WHERE kind='template_required_missing' AND state IN ('열림','긴급','담당중','미룸') GROUP BY seller_id,cause_domain,cause_id HAVING count(*)>1)
  OR EXISTS(SELECT 1 FROM public.po_exclusions GROUP BY seller_id,batch_id,order_item_id HAVING count(*)>1)
  OR EXISTS(SELECT 1 FROM public.po_exclusions x JOIN public.po_lines l ON l.seller_id=x.seller_id AND l.batch_id=x.batch_id AND l.order_item_id=x.order_item_id
    JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   WHERE l.id IS DISTINCT FROM x.line_id AND (l.ended_at IS NULL OR l.ended_at>p.frozen_at) AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음'))
  OR EXISTS(SELECT 1 FROM public.read_snapshot_tasks GROUP BY seller_id,snapshot_id,action_key,target_kind,target_key HAVING count(*)>1) THEN
  RAISE EXCEPTION '새 판의 기록이 있어 되돌릴 수 없음. 앞으로 고치는 migration 사용. DB.md §16.4' USING ERRCODE='55000'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.so_batch_answer_counts(p_seller uuid, p_batch uuid, OUT waiting integer, OUT answered integer, OUT unproven integer) RETURNS record
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT count(*) FILTER (WHERE f.state='발주전송됨')::integer,
  count(*) FILTER (WHERE f.state IN ('공급사확인','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료')
   OR (f.state IN ('이행중단','수취인가림') AND EXISTS(SELECT 1 FROM public.shipments s WHERE s.seller_id=f.seller_id AND s.fulfillment_id=f.id)))::integer,
  count(*) FILTER (WHERE f.state='공급사확인' AND NOT EXISTS(SELECT 1 FROM public.supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed'))::integer
 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
 WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;

CREATE OR REPLACE FUNCTION public.so_handoff_open_items(p_seller uuid, p_batch uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(DISTINCT l.order_item_id ORDER BY l.order_item_id),'{}') FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;

CREATE OR REPLACE FUNCTION public.so_self_line_kept(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.id=p_line AND (l.ended_at IS NULL OR p.frozen_at IS NULL OR l.ended_at>p.frozen_at)
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END)
$$;

CREATE OR REPLACE FUNCTION public.so_template_snapshot_complete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id
 AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) AND NOT EXISTS(
  SELECT 1 FROM public.batch_template_line_snapshots s WHERE s.seller_id=l.seller_id AND s.snapshot_id=NEW.id AND s.line_id=l.id))
 OR EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id
  AND b.mutation_revision<>NEW.batch_revision AND b.template_snapshot_id IS DISTINCT FROM NEW.id) THEN
  RAISE EXCEPTION '생성 snapshot의 행 누락/동일 transaction 차수 변경' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_create_batch_template_snapshot(p_batch uuid, p_expected bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; sid uuid:=public.so_seller_id(); result uuid;
 root_tables text[]; root_ids uuid[]; check_tables text[]; check_ids uuid[]; line_fact record; need_units boolean:=false; need_units_required boolean:=false; need_name boolean:=false; units numeric; component_count integer;
BEGIN
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.id IS NULL THEN RAISE EXCEPTION '차수 범위 밖' USING ERRCODE='42501'; END IF;
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO root_tables,root_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id) q) r;
 PERFORM public.so_lock_mutation_roots(root_tables,root_ids);
 SELECT * INTO b FROM public.purchase_orders WHERE seller_id=sid AND id=p_batch;
 IF b.mutation_revision IS DISTINCT FROM p_expected OR b.frozen_at IS NOT NULL THEN RAISE EXCEPTION '차수 생성 전제 판 충돌/동결됨' USING ERRCODE='40001'; END IF;
 -- 잠금 뒤 변경된 상품/옵션 소속을 옛 root 집합으로 받아들이지 않는다.
 SELECT array_agg(tbl ORDER BY rank,id),array_agg(id ORDER BY rank,id) INTO check_tables,check_ids FROM (
  SELECT DISTINCT tbl,id,public.so_mutation_rank(tbl) rank FROM (
   SELECT 'suppliers'::text tbl,b.supplier_id id UNION SELECT 'purchase_orders',b.id
   UNION SELECT 'order_items',order_item_id FROM public.po_lines WHERE seller_id=sid AND batch_id=b.id
   UNION SELECT 'sale_options',i.sale_option_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id WHERE l.seller_id=sid AND l.batch_id=b.id AND i.sale_option_id IS NOT NULL
   UNION SELECT 'products',o.product_id FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE l.seller_id=sid AND l.batch_id=b.id) q) r;
 IF (root_tables,root_ids) IS DISTINCT FROM (check_tables,check_ids) THEN RAISE EXCEPTION '생성 root 집합 변경' USING ERRCODE='40001'; END IF;
 SELECT v.* INTO t FROM public.suppliers s JOIN public.supplier_template_versions v ON v.seller_id=s.seller_id AND v.id=s.current_template_version_id WHERE s.seller_id=sid AND s.id=b.supplier_id;
 IF t.id IS NOT NULL THEN
  SELECT coalesce(bool_or(value->>'binding'='unit_quantity'),false),coalesce(bool_or(value->>'binding'='unit_quantity' AND (value->>'required')::boolean),false),coalesce(bool_or(value->>'binding'='supplier_item_name' AND (value->>'required')::boolean),false) INTO need_units,need_units_required,need_name FROM jsonb_array_elements(t.column_specs);
 END IF;
 INSERT INTO public.batch_template_snapshots(seller_id,batch_id,supplier_id,batch_revision,template_version_id,template_revision,rule_format_version,batch_date)
 VALUES(sid,b.id,b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version,(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date) RETURNING id INTO result;
 FOR line_fact IN SELECT x.id line_id,x.order_item_id,i.sale_option_id,i.quantity,o.mutation_revision,n.item_name,coalesce(o.supplier_override_id,p.default_supplier_id) effective_supplier
 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id
 LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id LEFT JOIN public.products p ON p.seller_id=o.seller_id AND p.id=o.product_id
 LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=o.seller_id AND n.sale_option_id=o.id AND n.supplier_id=b.supplier_id
 WHERE x.seller_id=sid AND x.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) ORDER BY x.id LOOP
  SELECT count(*)::integer,max(c.units)::numeric INTO component_count,units FROM public.option_components c WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
  IF component_count=0 THEN RAISE EXCEPTION '구성 없는 주문은 MAPPING_INCOMPLETE로 먼저 제외 필요' USING ERRCODE='23514'; END IF;
  IF line_fact.effective_supplier IS DISTINCT FROM b.supplier_id THEN RAISE EXCEPTION '생성 행의 유효 공급처 불일치' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.option_components c JOIN public.skus k ON k.seller_id=c.seller_id AND k.id=c.sku_id
   WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id AND k.supplier_id IS NOT NULL AND k.supplier_id<>b.supplier_id) THEN
   RAISE EXCEPTION '구성 SKU의 다른 공급처로 분할 발주 불가' USING ERRCODE='23514'; END IF;
  IF need_name AND line_fact.item_name IS NULL THEN RAISE EXCEPTION '양식 필수 공급처 품목명 누락: 먼저 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  units:=NULL;
  IF need_units THEN
   IF component_count=1 THEN
    SELECT c.units::numeric*line_fact.quantity INTO units FROM public.option_components c WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
   ELSE units:=NULL; END IF;
   IF need_units_required AND units IS NULL THEN RAISE EXCEPTION '필수 낱개 수량 미정: 해당 주문 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO public.batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,sale_option_id,option_revision,supplier_item_name_text,order_quantity_text,unit_quantity_text)
  VALUES(sid,b.id,result,line_fact.line_id,line_fact.order_item_id,line_fact.sale_option_id,line_fact.mutation_revision,line_fact.item_name,line_fact.quantity::text,units::text);
 END LOOP;
 RETURN result;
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

CREATE OR REPLACE FUNCTION public.so_set_supplier_item_name(p_option uuid, p_supplier uuid, p_expected bigint, p_name text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o public.sale_options; pid uuid; actor uuid; BEGIN
 actor:=public.so_template_owner();
 SELECT product_id INTO pid FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF pid IS NULL OR NOT EXISTS(SELECT 1 FROM public.suppliers WHERE seller_id=public.so_seller_id() AND id=p_supplier) THEN RAISE EXCEPTION '옵션/공급처 범위 밖' USING ERRCODE='42501'; END IF;
 PERFORM public.so_lock_mutation_roots(ARRAY['suppliers','products','sale_options'],ARRAY[p_supplier,pid,p_option]);
 SELECT * INTO o FROM public.sale_options WHERE seller_id=public.so_seller_id() AND id=p_option;
 IF o.product_id IS DISTINCT FROM pid OR o.mutation_revision IS DISTINCT FROM p_expected THEN RAISE EXCEPTION '품목명 저장 전제 판 충돌' USING ERRCODE='40001'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.products p WHERE p.seller_id=o.seller_id AND p.id=o.product_id AND coalesce(o.supplier_override_id,p.default_supplier_id)=p_supplier)
 THEN RAISE EXCEPTION '판매 옵션의 현재 유효 공급처 아님' USING ERRCODE='23514'; END IF;
 IF p_name IS NULL THEN DELETE FROM public.sale_option_supplier_items WHERE seller_id=o.seller_id AND sale_option_id=o.id AND supplier_id=p_supplier;
 ELSE INSERT INTO public.sale_option_supplier_items(seller_id,sale_option_id,supplier_id,item_name,confirmed_by_user_id) VALUES(o.seller_id,o.id,p_supplier,p_name,actor)
 ON CONFLICT(seller_id,sale_option_id,supplier_id) DO UPDATE SET item_name=excluded.item_name,confirmed_by_user_id=excluded.confirmed_by_user_id,confirmed_at=clock_timestamp()
 WHERE sale_option_supplier_items.item_name IS DISTINCT FROM excluded.item_name; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
  NEW.template_transaction_id:=CASE WHEN NEW.reason='양식 필수 칸 비어 있음' THEN pg_current_xact_id() ELSE NULL END; RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.reason='양식 필수 칸 비어 있음' AND NEW.override_by IS NOT NULL THEN RAISE EXCEPTION '필수 칸 누락을 강제 포함할 수 없음' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.template_transaction_id IS DISTINCT FROM OLD.template_transaction_id OR (NEW.reason='양식 필수 칸 비어 있음' AND OLD.reason<>NEW.reason)) THEN
  RAISE EXCEPTION '양식 제외 최초 transaction/종류 변경 금지' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_exclusion_template_columns WHERE seller_id=OLD.seller_id AND exclusion_id=OLD.id) AND
 (TG_OP='DELETE' OR (to_jsonb(NEW)-'override_by'-'override_at'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'override_by'-'override_at'-'updated_at')) THEN
  RAISE EXCEPTION '양식 제외 근거의 원 제외 사실 불변' USING ERRCODE='23514'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_template_exclusion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE c jsonb; BEGIN
 SELECT v.column_specs->(NEW.column_position-1) INTO c FROM public.po_exclusions e JOIN public.purchase_orders b ON b.seller_id=e.seller_id AND b.id=e.batch_id
 JOIN public.suppliers p ON p.seller_id=b.seller_id AND p.id=b.supplier_id
 JOIN public.supplier_template_versions v ON v.seller_id=b.seller_id AND v.supplier_id=b.supplier_id AND v.id=NEW.template_version_id
 WHERE e.seller_id=NEW.seller_id AND e.id=NEW.exclusion_id AND e.batch_id=NEW.batch_id AND NEW.supplier_id=b.supplier_id AND v.id=p.current_template_version_id
 AND b.frozen_at IS NULL AND e.reason='양식 필수 칸 비어 있음' AND e.template_transaction_id=pg_current_xact_id();
 IF c IS NULL OR (c->>'required')::boolean IS DISTINCT FROM true OR c->>'binding' IN ('blank','delivery_memo') THEN
  RAISE EXCEPTION '양식 누락 사유의 같은 차수/판/필수 칸 근거 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_target_once,DROP CONSTRAINT read_snapshot_tasks_supplier,DROP COLUMN supplier_id,
 ADD CONSTRAINT read_snapshot_tasks_seller_id_snapshot_id_action_key_target_key UNIQUE(seller_id,snapshot_id,action_key,target_kind,target_key);
DROP TRIGGER exception_supplier ON public.exceptions;
DROP FUNCTION public.so_exception_supplier();
DROP INDEX public.exception_open_template;
DROP INDEX public.exception_open_cause;
DROP INDEX public.exceptions_by_supplier;
ALTER TABLE public.exceptions DROP CONSTRAINT exceptions_supplier,DROP CONSTRAINT exceptions_supplier_scope,DROP COLUMN supplier_id;
CREATE UNIQUE INDEX exception_open_cause ON public.exceptions(seller_id,kind,cause_domain,cause_id) WHERE state IN ('열림','긴급','담당중','미룸') AND kind<>'collection_delayed';
ALTER TABLE public.po_exclusions DROP CONSTRAINT po_exclusions_line,DROP CONSTRAINT po_exclusions_line_once,DROP COLUMN line_id,
 ADD CONSTRAINT po_exclusions_seller_id_batch_id_order_item_id_key UNIQUE(seller_id,batch_id,order_item_id);
