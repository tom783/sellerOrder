-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 읽기가 스냅숏을 넣을 때 업무 행을 잠그지 않게 한다. 외래 키가 부모를 FOR KEY SHARE로 잡아 저장과 교착하거나(40P01) 읽기가 실패했다(40001). DB.md §39.
-- 스냅숏은 15분 동안만 쓰는 사본이다. 같은 판매자의 있는 행을 가리키는지는 넣을 때 한 번 보고, 기록 파기는 아래 목록을 보고 함께 지운다.
-- autovacuum을 먼저 비키게 한다. 이 잠금은 요청의 읽기·쓰기와 부딪치지 않아 요청이 멈추지 않는다. 기다리면 PostgreSQL이 autovacuum을 끊고, 잡은 뒤에는 새 autovacuum이 이 표에 들어오지 못한다. 아래의 NOWAIT는 기다리지 않아 이것 없이는 autovacuum이 비키지 않는다.
-- 표 하나에 5초(55P03), 모두 합쳐 30초(57014)까지 기다린다.
SET LOCAL statement_timeout='30s';
LOCK TABLE public.read_snapshot_products,public.read_snapshot_product_list_items,public.read_snapshot_tasks,public.read_snapshot_dispatches,public.read_snapshot_dispatch_items,public.read_snapshot_excluded_orders,public.read_snapshot_connection_rows,public.read_snapshot_coverage,public.claims,public.collection_checkpoints,public.delivery_attempts,public.execution_scopes,public.order_items,public.products,public.purchase_orders,public.sale_options,public.sales_listings,public.sales_sources,public.shipments,public.state_events,public.suppliers IN SHARE UPDATE EXCLUSIVE MODE;
SET LOCAL statement_timeout='60s';
-- 외래 키를 떼려면 두 표를 모두 읽기까지 막아야 한다. 요청마다 잠그는 순서가 달라 기다리면 교착하므로, 한 번에 얻을 때까지 놓고 다시 해 본다. 5초 안에 틈이 없으면 55P03으로 끝난다.
DO $$ DECLARE until timestamptz:=clock_timestamp()+interval '5 seconds'; BEGIN
 LOOP
  BEGIN
   LOCK TABLE public.read_snapshot_products,public.read_snapshot_product_list_items,public.read_snapshot_tasks,public.read_snapshot_dispatches,public.read_snapshot_dispatch_items,public.read_snapshot_excluded_orders,public.read_snapshot_connection_rows,public.read_snapshot_coverage IN ACCESS EXCLUSIVE MODE NOWAIT;
   LOCK TABLE public.claims,public.collection_checkpoints,public.delivery_attempts,public.execution_scopes,public.order_items,public.products,public.purchase_orders,public.sale_options,public.sales_listings,public.sales_sources,public.shipments,public.state_events,public.suppliers IN ACCESS EXCLUSIVE MODE NOWAIT;
   EXIT;
  EXCEPTION WHEN lock_not_available THEN
   IF clock_timestamp()>=until THEN RAISE; END IF;
  END;
  PERFORM pg_sleep(0.02);
 END LOOP;
END $$;
ALTER TABLE public.read_snapshot_products DROP CONSTRAINT read_snapshot_products_seller_id_product_id_fkey;
ALTER TABLE public.read_snapshot_product_list_items DROP CONSTRAINT read_snapshot_product_list_items_seller_id_product_id_fkey;
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_task_claim_fk,DROP CONSTRAINT read_snapshot_task_detail_supplier,DROP CONSTRAINT read_snapshot_task_prior_supplier,DROP CONSTRAINT read_snapshot_task_shipment_fk;
ALTER TABLE public.read_snapshot_dispatches DROP CONSTRAINT read_snapshot_dispatches_seller_id_batch_id_fkey,DROP CONSTRAINT read_snapshot_dispatches_seller_id_delivery_attempt_id_fkey,DROP CONSTRAINT read_snapshot_dispatches_seller_id_delivery_event_id_fkey;
ALTER TABLE public.read_snapshot_dispatch_items DROP CONSTRAINT read_snapshot_dispatch_items_seller_id_order_item_id_fkey,DROP CONSTRAINT read_snapshot_dispatch_items_seller_id_product_id_fkey,DROP CONSTRAINT read_snapshot_dispatch_items_seller_id_sale_option_id_fkey;
ALTER TABLE public.read_snapshot_excluded_orders DROP CONSTRAINT read_snapshot_excluded_batch_fk,DROP CONSTRAINT read_snapshot_excluded_order_fk;
ALTER TABLE public.read_snapshot_connection_rows DROP CONSTRAINT read_snapshot_connection_rows_seller_id_representative_lis_fkey,DROP CONSTRAINT read_snapshot_connection_rows_seller_id_sales_source_id_fkey;
ALTER TABLE public.read_snapshot_coverage DROP CONSTRAINT read_snapshot_coverage_seller_id_checkpoint_id_fkey,DROP CONSTRAINT read_snapshot_coverage_seller_id_scope_id_fkey;

-- 스냅숏 표가 외래 키 없이 가리키는 업무 행. 업무 행을 가리키는 열을 더하면 여기에 적는다. rule은 거부할 때 알리는 이름이고 전의 외래 키 이름과 같다.
CREATE FUNCTION public.so_snapshot_source_refs() RETURNS TABLE(child_table name,child_column name,parent_table name,rule name)
 LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $$ VALUES
 ('read_snapshot_products','product_id','products','read_snapshot_products_seller_id_product_id_fkey'),
 ('read_snapshot_product_list_items','product_id','products','read_snapshot_product_list_items_seller_id_product_id_fkey'),
 ('read_snapshot_tasks','claim_id','claims','read_snapshot_task_claim_fk'),
 ('read_snapshot_tasks','detail_supplier_id','suppliers','read_snapshot_task_detail_supplier'),
 ('read_snapshot_tasks','prior_return_supplier_id','suppliers','read_snapshot_task_prior_supplier'),
 ('read_snapshot_tasks','shipment_id','shipments','read_snapshot_task_shipment_fk'),
 ('read_snapshot_dispatches','batch_id','purchase_orders','read_snapshot_dispatches_seller_id_batch_id_fkey'),
 ('read_snapshot_dispatches','delivery_attempt_id','delivery_attempts','read_snapshot_dispatches_seller_id_delivery_attempt_id_fkey'),
 ('read_snapshot_dispatches','delivery_event_id','state_events','read_snapshot_dispatches_seller_id_delivery_event_id_fkey'),
 ('read_snapshot_dispatch_items','order_item_id','order_items','read_snapshot_dispatch_items_seller_id_order_item_id_fkey'),
 ('read_snapshot_dispatch_items','product_id','products','read_snapshot_dispatch_items_seller_id_product_id_fkey'),
 ('read_snapshot_dispatch_items','sale_option_id','sale_options','read_snapshot_dispatch_items_seller_id_sale_option_id_fkey'),
 ('read_snapshot_excluded_orders','batch_id','purchase_orders','read_snapshot_excluded_batch_fk'),
 ('read_snapshot_excluded_orders','order_item_id','order_items','read_snapshot_excluded_order_fk'),
 ('read_snapshot_connection_rows','representative_listing_id','sales_listings','read_snapshot_connection_rows_seller_id_representative_lis_fkey'),
 ('read_snapshot_connection_rows','sales_source_id','sales_sources','read_snapshot_connection_rows_seller_id_sales_source_id_fkey'),
 ('read_snapshot_coverage','checkpoint_id','collection_checkpoints','read_snapshot_coverage_seller_id_checkpoint_id_fkey'),
 ('read_snapshot_coverage','scope_id','execution_scopes','read_snapshot_coverage_seller_id_scope_id_fkey') $$;
REVOKE ALL ON FUNCTION public.so_snapshot_source_refs() FROM PUBLIC;

-- 문장마다 한 번, 넣은 행 전체를 부모와 견준다. 잠그지 않으므로 이 transaction의 스냅숏에서 보이는지만 본다.
CREATE FUNCTION public.so_read_snapshot_sources() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE f record; lost boolean; BEGIN
 FOR f IN SELECT * FROM so_snapshot_source_refs() x WHERE x.child_table=TG_TABLE_NAME LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM added a WHERE a.%1$I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.%2$I p WHERE p.seller_id=a.seller_id AND p.id=a.%1$I))',f.child_column,f.parent_table) INTO lost;
  IF lost THEN RAISE EXCEPTION '스냅숏이 가리키는 같은 판매자의 원천 없음: %',f.rule USING ERRCODE='23503',CONSTRAINT=f.rule,TABLE=TG_TABLE_NAME,SCHEMA='public'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_read_snapshot_sources() FROM PUBLIC;
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_products REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_product_list_items REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_tasks REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_dispatches REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_dispatch_items REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_excluded_orders REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_connection_rows REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();
CREATE TRIGGER read_snapshot_sources AFTER INSERT ON public.read_snapshot_coverage REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_sources();

-- 5년 기록 파기는 외래 키를 따라 함께 지울 행을 모은다. 두 곳에서 위 목록을 더해 본다. 나머지는 그대로다.
CREATE OR REPLACE FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; r record; asset_info record; relation_info record; outside boolean; n integer; added integer; total integer:=0;
BEGIN
  -- 같은 transaction에서 먼저 수행한 PII/사건 쓰기를 검증한 뒤 해당 행을 제거한다.
  -- 미완성인 다른 업무 쓰기를 섞지 않으며 삭제 집합의 순환 FK는 다시 지연 검사한다.
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF p_kind='intake' THEN
    SELECT record_purge_due_at INTO t FROM intakes WHERE seller_id=s AND id=p_id AND state='폐기됨' FOR UPDATE;
  ELSIF p_kind='order_item' THEN
    SELECT record_purge_due_at INTO t FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
  ELSE RAISE EXCEPTION '기록 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF NOT FOUND THEN
    IF (p_kind='intake' AND EXISTS(SELECT 1 FROM intakes WHERE id=p_id)) OR (p_kind='order_item' AND EXISTS(SELECT 1 FROM order_items WHERE id=p_id)) THEN
      RAISE EXCEPTION '판매자 기록 대상 없음' USING ERRCODE='42501'; END IF;
    RETURN 0; -- 이미 제거된 대상의 재실행은 성공 이력을 새로 만들지 않는 no-op이다.
  END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION '기록 파기 기한 미도래' USING ERRCODE='23514'; END IF;
  -- 동일 이름의 공격자 temp가 있으면 CREATE가 실패한다. 재사용/승격하지 않는다.
  CREATE TEMP TABLE so_retention_delete_scope(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP;
  INSERT INTO pg_temp.so_retention_delete_scope VALUES(CASE p_kind WHEN 'intake' THEN 'intakes' ELSE 'order_items' END,p_id);
  LOOP
    added:=0;

  PERFORM so_assert_retention_account_boundary(s);

    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column,parent.relname parent_table
      FROM pg_constraint k JOIN pg_class child ON child.oid=k.conrelid JOIN pg_class parent ON parent.oid=k.confrelid
      JOIN pg_namespace ns ON ns.oid=child.relnamespace
      JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=parent.oid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND ns.nspname='public' AND pa.attname='id' AND ca.attname<>'seller_id'
        AND EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=parent.relname)
      -- 외래 키 없이 업무 행을 가리키는 스냅숏 행도 함께 지운다(DB.md §39).
      UNION SELECT f.child_table,f.child_column,f.parent_table FROM so_snapshot_source_refs() f WHERE EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=f.parent_table)
      ORDER BY 1,2
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.id FROM public.%I c JOIN pg_temp.so_retention_delete_scope p ON p.table_name=%L AND p.id=c.%I WHERE c.seller_id=$1 ON CONFLICT DO NOTHING',r.child_table,r.child_table,r.parent_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'orders',o.id FROM orders o WHERE o.seller_id=s
      AND EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id WHERE i.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='order_items' AND x.id=i.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'intake_batches',b.id FROM intake_batches b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM intake_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intake_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM intake_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='intake_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'purchase_orders',b.id FROM purchase_orders b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='po_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'jobs',j.id FROM jobs j WHERE j.seller_id=s
      AND EXISTS(SELECT 1 FROM job_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='job_targets' AND x.id=l.id WHERE l.job_id=j.id)
      AND NOT EXISTS(SELECT 1 FROM job_targets l WHERE l.job_id=j.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'exceptions',e.id FROM exceptions e WHERE e.seller_id=s
      AND EXISTS(SELECT 1 FROM exception_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='exception_targets' AND x.id=l.id WHERE l.exception_id=e.id)
      AND NOT EXISTS(SELECT 1 FROM exception_targets l WHERE l.exception_id=e.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='exception_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    -- 단일 결과 receipt는 함께 제거한다. 다른 대상도 참조하면 아래 검사에서 차단한다.
    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
      JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.%I FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL ON CONFLICT DO NOTHING','command_receipts',r.child_column,r.child_table,r.child_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    EXIT WHEN added=0;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);
  -- 삭제 확인된 자산의 모든 FK 소비자가 이번 집합일 때만 빈 metadata까지 제거한다.
  FOR asset_info IN SELECT f.id FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NOT NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=m.id WHERE m.asset_id=f.id)
    OR EXISTS(SELECT 1 FROM asset_intakes m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=m.id WHERE m.asset_id=f.id)) ORDER BY f.id
  LOOP
    outside:=false;
    FOR relation_info IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint fk
      JOIN pg_class child ON child.oid=fk.conrelid JOIN LATERAL unnest(fk.conkey,fk.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE fk.contype='f' AND fk.confrelid='public.file_assets'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c WHERE c.seller_id=$1 AND c.%I=$2 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name=%L AND x.id=c.id))',relation_info.child_table,relation_info.child_column,relation_info.child_table) INTO outside USING s,asset_info.id;
      EXIT WHEN outside;
    END LOOP;
    IF NOT outside THEN INSERT INTO pg_temp.so_retention_delete_scope VALUES('file_assets',asset_info.id) ON CONFLICT DO NOTHING; END IF;
  END LOOP;
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name ORDER BY table_name LOOP
    EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=ANY($2) ORDER BY id FOR UPDATE',r.table_name) USING s,r.ids;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);

  -- 집합 확장을 마친 뒤 receipt의 모든 typed 소비자가 실제 소유 집합인지 재검사한다.
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.%I WHERE c.seller_id=$1 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.id))',r.child_table,'command_receipts',r.child_column,r.child_table) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION 'receipt의 집합 밖 typed 소비자: 공유 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  -- 폐쇄 집합이 미도래/타 주문을 흡수하면 삭제 전에 원자적으로 차단한다.
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id
    WHERE i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())
    OR EXISTS(SELECT 1 FROM intakes i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intakes' AND x.id=i.id
      WHERE i.state<>'등록됨' AND (i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())) THEN
    RAISE EXCEPTION '공유 참조에 미도래 대상 포함: 관계 분리 후 재시도' USING ERRCODE='55000'; END IF;
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.order_items'::regclass AND pa.attname='id'
    UNION SELECT f.child_table,f.child_column FROM so_snapshot_source_refs() f WHERE f.parent_table='order_items'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.%I))',r.child_table,r.child_table,r.child_column,'order_items',r.child_column) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION '공유 자식의 미도래 주문 참조: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jobs j JOIN pg_temp.so_retention_delete_scope x ON x.table_name='jobs' AND x.id=j.id WHERE j.state NOT IN ('성공','부분성공','실패','건너뜀'))
    OR EXISTS(SELECT 1 FROM job_targets jt JOIN jobs j ON j.seller_id=jt.seller_id AND j.id=jt.job_id WHERE jt.seller_id=s
      AND (EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=jt.id)
        OR EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=jt.batch_id))
      AND (j.state NOT IN ('성공','부분성공','실패','건너뜀') OR EXISTS(SELECT 1 FROM account_leases al WHERE al.seller_id=s AND al.job_id=j.id AND al.external_write_uncertain)))
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL AND NOT public.so_cancel_after_stop(s,c.id) AND c.exchange_outcome IS NULL)
    OR EXISTS(SELECT 1 FROM account_leases l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='account_leases' AND x.id=l.id WHERE l.external_write_uncertain)
    OR EXISTS(SELECT 1 FROM runner_commands c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='runner_commands' AND x.id=c.id WHERE c.effect_uncertain OR c.state NOT IN ('completed','failed')) THEN
    RAISE EXCEPTION '미완료/불명 외부 효과 정리 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=f.id)
     OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=f.id))) THEN
    RAISE EXCEPTION '객체 삭제 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM retention_steps st WHERE st.seller_id=s AND st.target_kind='asset' AND st.stage='object' AND st.state<>'completed'
    AND (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=st.target_id)
      OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=st.target_id))) THEN
    RAISE EXCEPTION '객체 미완료 단계 존재: 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.contains_pii AND f.deleted_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM asset_order_items m WHERE m.seller_id=s AND m.asset_id=f.id)
    AND NOT EXISTS(SELECT 1 FROM asset_intakes m WHERE m.seller_id=s AND m.asset_id=f.id)) THEN
    RAISE EXCEPTION 'PII 자산 대상 귀속 누락: 원본 소속 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id JOIN orders o ON o.id=i.order_id
    WHERE o.intake_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope z WHERE z.table_name='orders' AND z.id=o.id)) THEN
    RAISE EXCEPTION '등록 접수 행의 주문별 귀속 미확정: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- JSON 내부를 추정하지 않는다. 이번 FK 집합 밖의 본문이 있으면 귀속을 입증할 수 없다.
  -- 이 보수적 차단은 다른 업무 JSON도 포함할 수 있으며 정상 파기 성공으로 세지 않는다(R35).
  IF EXISTS(SELECT 1 FROM command_receipts c WHERE c.seller_id=s AND c.response_ref IS NOT NULL AND c.response_ref<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='command_receipts' AND x.id=c.id))
    OR EXISTS(SELECT 1 FROM outbox_events o WHERE o.seller_id=s AND o.payload_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='outbox_events' AND x.id=o.id))
    OR EXISTS(SELECT 1 FROM share_attempts a WHERE a.seller_id=s AND a.message_args_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='share_attempts' AND x.id=a.id)) THEN
    RAISE EXCEPTION '공유/응답 JSON 대상 귀속 미확정: BE/API 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- 자식 먼저 처리하며 순환 FK는 transaction 끝에서 확인한다. 모든 DELETE는 tenant를 재검사한다.
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name
    ORDER BY CASE table_name WHEN 'outbox_events' THEN 0 WHEN 'notification_deliveries' THEN 1 WHEN 'notifications' THEN 2
      WHEN 'state_events' THEN 3 WHEN 'supplier_replies' THEN 4 WHEN 'po_assignments' THEN 5 WHEN 'po_lines' THEN 6
      WHEN 'order_items' THEN 98 WHEN 'intakes' THEN 99 WHEN 'orders' THEN 100 ELSE 10 END,table_name
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE seller_id=$1 AND id=ANY($2)',r.table_name) USING s,r.ids;
    GET DIAGNOSTICS n=ROW_COUNT; total:=total+n;
  END LOOP;
  DELETE FROM retention_steps WHERE seller_id=s AND ((target_kind=p_kind AND target_id=p_id)
    OR EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.id=target_id AND x.table_name=CASE target_kind WHEN 'intake' THEN 'intakes' WHEN 'order_item' THEN 'order_items' ELSE 'file_assets' END));
  DROP TABLE pg_temp.so_retention_delete_scope;
  RETURN total;
END $_$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 올릴 때처럼 autovacuum을 먼저 비키게 한다.
SET LOCAL statement_timeout='30s';
LOCK TABLE public.read_snapshot_products,public.read_snapshot_product_list_items,public.read_snapshot_tasks,public.read_snapshot_dispatches,public.read_snapshot_dispatch_items,public.read_snapshot_excluded_orders,public.read_snapshot_connection_rows,public.read_snapshot_coverage,public.claims,public.collection_checkpoints,public.delivery_attempts,public.execution_scopes,public.order_items,public.products,public.purchase_orders,public.sale_options,public.sales_listings,public.sales_sources,public.shipments,public.state_events,public.suppliers IN SHARE UPDATE EXCLUSIVE MODE;
SET LOCAL statement_timeout='60s';
-- 외래 키를 다시 건다. 그 사이 파기한 주문을 가리키는 스냅숏 행이 남아 있으면 23503으로 끝난다. 만료된 스냅숏을 정리한 뒤(길어야 15분) 다시 한다.
DO $$ DECLARE until timestamptz:=clock_timestamp()+interval '5 seconds'; BEGIN
 LOOP
  BEGIN
   LOCK TABLE public.read_snapshot_products,public.read_snapshot_product_list_items,public.read_snapshot_tasks,public.read_snapshot_dispatches,public.read_snapshot_dispatch_items,public.read_snapshot_excluded_orders,public.read_snapshot_connection_rows,public.read_snapshot_coverage IN ACCESS EXCLUSIVE MODE NOWAIT;
   LOCK TABLE public.claims,public.collection_checkpoints,public.delivery_attempts,public.execution_scopes,public.order_items,public.products,public.purchase_orders,public.sale_options,public.sales_listings,public.sales_sources,public.shipments,public.state_events,public.suppliers IN SHARE ROW EXCLUSIVE MODE NOWAIT;
   EXIT;
  EXCEPTION WHEN lock_not_available THEN
   IF clock_timestamp()>=until THEN RAISE; END IF;
  END;
  PERFORM pg_sleep(0.02);
 END LOOP;
END $$;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_products;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_product_list_items;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_tasks;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_dispatches;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_dispatch_items;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_excluded_orders;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_connection_rows;
DROP TRIGGER read_snapshot_sources ON public.read_snapshot_coverage;
CREATE OR REPLACE FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; r record; asset_info record; relation_info record; outside boolean; n integer; added integer; total integer:=0;
BEGIN
  -- 같은 transaction에서 먼저 수행한 PII/사건 쓰기를 검증한 뒤 해당 행을 제거한다.
  -- 미완성인 다른 업무 쓰기를 섞지 않으며 삭제 집합의 순환 FK는 다시 지연 검사한다.
  SET CONSTRAINTS ALL IMMEDIATE;
  SET CONSTRAINTS ALL DEFERRED;
  IF p_kind='intake' THEN
    SELECT record_purge_due_at INTO t FROM intakes WHERE seller_id=s AND id=p_id AND state='폐기됨' FOR UPDATE;
  ELSIF p_kind='order_item' THEN
    SELECT record_purge_due_at INTO t FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
  ELSE RAISE EXCEPTION '기록 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF NOT FOUND THEN
    IF (p_kind='intake' AND EXISTS(SELECT 1 FROM intakes WHERE id=p_id)) OR (p_kind='order_item' AND EXISTS(SELECT 1 FROM order_items WHERE id=p_id)) THEN
      RAISE EXCEPTION '판매자 기록 대상 없음' USING ERRCODE='42501'; END IF;
    RETURN 0; -- 이미 제거된 대상의 재실행은 성공 이력을 새로 만들지 않는 no-op이다.
  END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION '기록 파기 기한 미도래' USING ERRCODE='23514'; END IF;
  -- 동일 이름의 공격자 temp가 있으면 CREATE가 실패한다. 재사용/승격하지 않는다.
  CREATE TEMP TABLE so_retention_delete_scope(table_name text NOT NULL,id uuid NOT NULL,PRIMARY KEY(table_name,id)) ON COMMIT DROP;
  INSERT INTO pg_temp.so_retention_delete_scope VALUES(CASE p_kind WHEN 'intake' THEN 'intakes' ELSE 'order_items' END,p_id);
  LOOP
    added:=0;

  PERFORM so_assert_retention_account_boundary(s);

    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column,parent.relname parent_table
      FROM pg_constraint k JOIN pg_class child ON child.oid=k.conrelid JOIN pg_class parent ON parent.oid=k.confrelid
      JOIN pg_namespace ns ON ns.oid=child.relnamespace
      JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=parent.oid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND ns.nspname='public' AND pa.attname='id' AND ca.attname<>'seller_id'
        AND EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=parent.relname)
      ORDER BY child.relname,ca.attname
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.id FROM public.%I c JOIN pg_temp.so_retention_delete_scope p ON p.table_name=%L AND p.id=c.%I WHERE c.seller_id=$1 ON CONFLICT DO NOTHING',r.child_table,r.child_table,r.parent_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'orders',o.id FROM orders o WHERE o.seller_id=s
      AND EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id WHERE i.order_id=o.id)
      AND NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='order_items' AND x.id=i.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'intake_batches',b.id FROM intake_batches b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM intake_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intake_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM intake_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='intake_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'purchase_orders',b.id FROM purchase_orders b WHERE b.seller_id=s
      AND EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=b.id)
      AND NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='po_lines' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'jobs',j.id FROM jobs j WHERE j.seller_id=s
      AND EXISTS(SELECT 1 FROM job_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='job_targets' AND x.id=l.id WHERE l.job_id=j.id)
      AND NOT EXISTS(SELECT 1 FROM job_targets l WHERE l.job_id=j.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    INSERT INTO pg_temp.so_retention_delete_scope
      SELECT 'exceptions',e.id FROM exceptions e WHERE e.seller_id=s
      AND EXISTS(SELECT 1 FROM exception_targets l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='exception_targets' AND x.id=l.id WHERE l.exception_id=e.id)
      AND NOT EXISTS(SELECT 1 FROM exception_targets l WHERE l.exception_id=e.id AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='exception_targets' AND x.id=l.id)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    -- 단일 결과 receipt는 함께 제거한다. 다른 대상도 참조하면 아래 검사에서 차단한다.
    FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
      JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('INSERT INTO pg_temp.so_retention_delete_scope SELECT %L,c.%I FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL ON CONFLICT DO NOTHING','command_receipts',r.child_column,r.child_table,r.child_table,r.child_column) USING s;
      GET DIAGNOSTICS n=ROW_COUNT; added:=added+n;
    END LOOP;
    EXIT WHEN added=0;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);
  -- 삭제 확인된 자산의 모든 FK 소비자가 이번 집합일 때만 빈 metadata까지 제거한다.
  FOR asset_info IN SELECT f.id FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NOT NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=m.id WHERE m.asset_id=f.id)
    OR EXISTS(SELECT 1 FROM asset_intakes m JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=m.id WHERE m.asset_id=f.id)) ORDER BY f.id
  LOOP
    outside:=false;
    FOR relation_info IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint fk
      JOIN pg_class child ON child.oid=fk.conrelid JOIN LATERAL unnest(fk.conkey,fk.confkey) keys(child_key,parent_key) ON true
      JOIN pg_attribute pa ON pa.attrelid=fk.confrelid AND pa.attnum=keys.parent_key
      JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
      WHERE fk.contype='f' AND fk.confrelid='public.file_assets'::regclass AND pa.attname='id'
    LOOP
      EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c WHERE c.seller_id=$1 AND c.%I=$2 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name=%L AND x.id=c.id))',relation_info.child_table,relation_info.child_column,relation_info.child_table) INTO outside USING s,asset_info.id;
      EXIT WHEN outside;
    END LOOP;
    IF NOT outside THEN INSERT INTO pg_temp.so_retention_delete_scope VALUES('file_assets',asset_info.id) ON CONFLICT DO NOTHING; END IF;
  END LOOP;
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name ORDER BY table_name LOOP
    EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=ANY($2) ORDER BY id FOR UPDATE',r.table_name) USING s,r.ids;
  END LOOP;

  PERFORM so_assert_retention_account_boundary(s);

  -- 집합 확장을 마친 뒤 receipt의 모든 typed 소비자가 실제 소유 집합인지 재검사한다.
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.command_receipts'::regclass AND pa.attname='id'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.%I WHERE c.seller_id=$1 AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.id))',r.child_table,'command_receipts',r.child_column,r.child_table) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION 'receipt의 집합 밖 typed 소비자: 공유 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  -- 폐쇄 집합이 미도래/타 주문을 흡수하면 삭제 전에 원자적으로 차단한다.
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id
    WHERE i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())
    OR EXISTS(SELECT 1 FROM intakes i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='intakes' AND x.id=i.id
      WHERE i.state<>'등록됨' AND (i.record_purge_due_at IS NULL OR i.record_purge_due_at>clock_timestamp())) THEN
    RAISE EXCEPTION '공유 참조에 미도래 대상 포함: 관계 분리 후 재시도' USING ERRCODE='55000'; END IF;
  FOR r IN SELECT DISTINCT child.relname child_table,ca.attname child_column FROM pg_constraint k
    JOIN pg_class child ON child.oid=k.conrelid JOIN LATERAL unnest(k.conkey,k.confkey) keys(child_key,parent_key) ON true
    JOIN pg_attribute pa ON pa.attrelid=k.confrelid AND pa.attnum=keys.parent_key
    JOIN pg_attribute ca ON ca.attrelid=child.oid AND ca.attnum=keys.child_key
    WHERE k.contype='f' AND k.confrelid='public.order_items'::regclass AND pa.attname='id'
  LOOP
    EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I c JOIN pg_temp.so_retention_delete_scope x ON x.table_name=%L AND x.id=c.id WHERE c.seller_id=$1 AND c.%I IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope p WHERE p.table_name=%L AND p.id=c.%I))',r.child_table,r.child_table,r.child_column,'order_items',r.child_column) INTO outside USING s;
    IF outside THEN RAISE EXCEPTION '공유 자식의 미도래 주문 참조: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  END LOOP;
  IF EXISTS(SELECT 1 FROM jobs j JOIN pg_temp.so_retention_delete_scope x ON x.table_name='jobs' AND x.id=j.id WHERE j.state NOT IN ('성공','부분성공','실패','건너뜀'))
    OR EXISTS(SELECT 1 FROM job_targets jt JOIN jobs j ON j.seller_id=jt.seller_id AND j.id=jt.job_id WHERE jt.seller_id=s
      AND (EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='job_targets' AND x.id=jt.id)
        OR EXISTS(SELECT 1 FROM po_lines l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='po_lines' AND x.id=l.id WHERE l.batch_id=jt.batch_id))
      AND (j.state NOT IN ('성공','부분성공','실패','건너뜀') OR EXISTS(SELECT 1 FROM account_leases al WHERE al.seller_id=s AND al.job_id=j.id AND al.external_write_uncertain)))
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL AND NOT public.so_cancel_after_stop(s,c.id) AND c.exchange_outcome IS NULL)
    OR EXISTS(SELECT 1 FROM account_leases l JOIN pg_temp.so_retention_delete_scope x ON x.table_name='account_leases' AND x.id=l.id WHERE l.external_write_uncertain)
    OR EXISTS(SELECT 1 FROM runner_commands c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='runner_commands' AND x.id=c.id WHERE c.effect_uncertain OR c.state NOT IN ('completed','failed')) THEN
    RAISE EXCEPTION '미완료/불명 외부 효과 정리 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.deleted_at IS NULL AND
    (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=f.id)
     OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=f.id))) THEN
    RAISE EXCEPTION '객체 삭제 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM retention_steps st WHERE st.seller_id=s AND st.target_kind='asset' AND st.stage='object' AND st.state<>'completed'
    AND (EXISTS(SELECT 1 FROM asset_order_items a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_order_items' AND x.id=a.id WHERE a.asset_id=st.target_id)
      OR EXISTS(SELECT 1 FROM asset_intakes a JOIN pg_temp.so_retention_delete_scope x ON x.table_name='asset_intakes' AND x.id=a.id WHERE a.asset_id=st.target_id))) THEN
    RAISE EXCEPTION '객체 미완료 단계 존재: 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM file_assets f WHERE f.seller_id=s AND f.contains_pii AND f.deleted_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM asset_order_items m WHERE m.seller_id=s AND m.asset_id=f.id)
    AND NOT EXISTS(SELECT 1 FROM asset_intakes m WHERE m.seller_id=s AND m.asset_id=f.id)) THEN
    RAISE EXCEPTION 'PII 자산 대상 귀속 누락: 원본 소속 확인 전 기록 파기 차단' USING ERRCODE='55000'; END IF;
  IF EXISTS(SELECT 1 FROM order_items i JOIN pg_temp.so_retention_delete_scope x ON x.table_name='order_items' AND x.id=i.id JOIN orders o ON o.id=i.order_id
    WHERE o.intake_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope z WHERE z.table_name='orders' AND z.id=o.id)) THEN
    RAISE EXCEPTION '등록 접수 행의 주문별 귀속 미확정: 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- JSON 내부를 추정하지 않는다. 이번 FK 집합 밖의 본문이 있으면 귀속을 입증할 수 없다.
  -- 이 보수적 차단은 다른 업무 JSON도 포함할 수 있으며 정상 파기 성공으로 세지 않는다(R35).
  IF EXISTS(SELECT 1 FROM command_receipts c WHERE c.seller_id=s AND c.response_ref IS NOT NULL AND c.response_ref<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='command_receipts' AND x.id=c.id))
    OR EXISTS(SELECT 1 FROM outbox_events o WHERE o.seller_id=s AND o.payload_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='outbox_events' AND x.id=o.id))
    OR EXISTS(SELECT 1 FROM share_attempts a WHERE a.seller_id=s AND a.message_args_redacted<>'{}'::jsonb
      AND NOT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.table_name='share_attempts' AND x.id=a.id)) THEN
    RAISE EXCEPTION '공유/응답 JSON 대상 귀속 미확정: BE/API 관계 분리 필요' USING ERRCODE='55000'; END IF;
  -- 자식 먼저 처리하며 순환 FK는 transaction 끝에서 확인한다. 모든 DELETE는 tenant를 재검사한다.
  FOR r IN SELECT table_name,array_agg(id ORDER BY id) ids FROM pg_temp.so_retention_delete_scope GROUP BY table_name
    ORDER BY CASE table_name WHEN 'outbox_events' THEN 0 WHEN 'notification_deliveries' THEN 1 WHEN 'notifications' THEN 2
      WHEN 'state_events' THEN 3 WHEN 'supplier_replies' THEN 4 WHEN 'po_assignments' THEN 5 WHEN 'po_lines' THEN 6
      WHEN 'order_items' THEN 98 WHEN 'intakes' THEN 99 WHEN 'orders' THEN 100 ELSE 10 END,table_name
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE seller_id=$1 AND id=ANY($2)',r.table_name) USING s,r.ids;
    GET DIAGNOSTICS n=ROW_COUNT; total:=total+n;
  END LOOP;
  DELETE FROM retention_steps WHERE seller_id=s AND ((target_kind=p_kind AND target_id=p_id)
    OR EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope x WHERE x.id=target_id AND x.table_name=CASE target_kind WHEN 'intake' THEN 'intakes' WHEN 'order_item' THEN 'order_items' ELSE 'file_assets' END));
  DROP TABLE pg_temp.so_retention_delete_scope;
  RETURN total;
END $_$;
DROP FUNCTION public.so_read_snapshot_sources();
DROP FUNCTION public.so_snapshot_source_refs();
ALTER TABLE public.read_snapshot_products ADD CONSTRAINT read_snapshot_products_seller_id_product_id_fkey FOREIGN KEY (seller_id,product_id) REFERENCES public.products(seller_id,id);
ALTER TABLE public.read_snapshot_product_list_items ADD CONSTRAINT read_snapshot_product_list_items_seller_id_product_id_fkey FOREIGN KEY (seller_id,product_id) REFERENCES public.products(seller_id,id);
ALTER TABLE public.read_snapshot_tasks ADD CONSTRAINT read_snapshot_task_claim_fk FOREIGN KEY (seller_id,claim_id) REFERENCES public.claims(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_task_detail_supplier FOREIGN KEY (seller_id,detail_supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_task_prior_supplier FOREIGN KEY (seller_id,prior_return_supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_task_shipment_fk FOREIGN KEY (seller_id,shipment_id) REFERENCES public.shipments(seller_id,id) DEFERRABLE;
ALTER TABLE public.read_snapshot_dispatches ADD CONSTRAINT read_snapshot_dispatches_seller_id_batch_id_fkey FOREIGN KEY (seller_id,batch_id) REFERENCES public.purchase_orders(seller_id,id),
 ADD CONSTRAINT read_snapshot_dispatches_seller_id_delivery_attempt_id_fkey FOREIGN KEY (seller_id,delivery_attempt_id) REFERENCES public.delivery_attempts(seller_id,id),
 ADD CONSTRAINT read_snapshot_dispatches_seller_id_delivery_event_id_fkey FOREIGN KEY (seller_id,delivery_event_id) REFERENCES public.state_events(seller_id,id);
ALTER TABLE public.read_snapshot_dispatch_items ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_order_item_id_fkey FOREIGN KEY (seller_id,order_item_id) REFERENCES public.order_items(seller_id,id),
 ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_product_id_fkey FOREIGN KEY (seller_id,product_id) REFERENCES public.products(seller_id,id),
 ADD CONSTRAINT read_snapshot_dispatch_items_seller_id_sale_option_id_fkey FOREIGN KEY (seller_id,sale_option_id) REFERENCES public.sale_options(seller_id,id);
ALTER TABLE public.read_snapshot_excluded_orders ADD CONSTRAINT read_snapshot_excluded_batch_fk FOREIGN KEY (seller_id,batch_id) REFERENCES public.purchase_orders(seller_id,id) DEFERRABLE,
 ADD CONSTRAINT read_snapshot_excluded_order_fk FOREIGN KEY (seller_id,order_item_id) REFERENCES public.order_items(seller_id,id) DEFERRABLE;
ALTER TABLE public.read_snapshot_connection_rows ADD CONSTRAINT read_snapshot_connection_rows_seller_id_representative_lis_fkey FOREIGN KEY (seller_id,representative_listing_id) REFERENCES public.sales_listings(seller_id,id),
 ADD CONSTRAINT read_snapshot_connection_rows_seller_id_sales_source_id_fkey FOREIGN KEY (seller_id,sales_source_id) REFERENCES public.sales_sources(seller_id,id);
ALTER TABLE public.read_snapshot_coverage ADD CONSTRAINT read_snapshot_coverage_seller_id_checkpoint_id_fkey FOREIGN KEY (seller_id,checkpoint_id) REFERENCES public.collection_checkpoints(seller_id,id),
 ADD CONSTRAINT read_snapshot_coverage_seller_id_scope_id_fkey FOREIGN KEY (seller_id,scope_id) REFERENCES public.execution_scopes(seller_id,id);
