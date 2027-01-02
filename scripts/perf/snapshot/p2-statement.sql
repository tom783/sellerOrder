-- migrate:up
-- T277-410 시제품 P2. 실행기 안의 합성 DB에만 적용한다. 제품 migration이 아니다.
-- 행 트리거는 NEW를 채우는 일만 하고, 원천·판매자·root 확인은 INSERT 문장이 끝날 때 한 번 한다.
-- UPDATE 거부와 root·토큰·차수·coverage의 가드는 지금 함수 그대로다.
SET LOCAL ROLE sellerorder_owner;

CREATE FUNCTION public.so_read_snapshot_root(p_seller uuid,p_snapshot uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE k text; actor uuid; until_at timestamptz; made xid8; BEGIN
 IF p_seller IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 SELECT r.kind,r.actor_user_id,r.expires_at,r.build_xid INTO k,actor,until_at,made FROM public.read_snapshots r WHERE r.seller_id=p_seller AND r.id=p_snapshot FOR KEY SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION '같은 seller snapshot 필요' USING ERRCODE='23503'; END IF;
 IF actor IS DISTINCT FROM public.so_user_id() THEN RAISE EXCEPTION '현재 읽기 행위자 필요' USING ERRCODE='42501'; END IF;
 IF until_at<=clock_timestamp() THEN RAISE EXCEPTION '읽기 snapshot 만료' USING ERRCODE='P0002'; END IF;
 IF made<>pg_current_xact_id() THEN RAISE EXCEPTION 'snapshot 자식의 늦은 추가 금지' USING ERRCODE='23514'; END IF;
 RETURN k;
END $$;

-- 행마다: 읽은 값으로 채워야 하는 칸만 채운다. 상품주문·클레임 할 일은 조회가 없다.
CREATE FUNCTION public.so_read_snapshot_task_fill() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $_$
DECLARE src uuid; ext text; nm text; opt text; causes uuid[]; BEGIN
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF NEW.target_kind<>'mapping_group' THEN
  NEW.target_key:=sha256(convert_to(jsonb_build_array(NEW.target_kind,NEW.target_id,NEW.operation_kind)::text,'UTF8'));
  IF NEW.target_kind='sale_option' THEN
   SELECT o.name INTO opt FROM public.sale_options o WHERE o.seller_id=NEW.seller_id AND o.id=NEW.target_id;
   IF NOT FOUND THEN RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
   NEW.option_name:=opt;
   IF NEW.action_key='supplier_item_name_missing' AND NEW.supplier_id IS NULL THEN
    SELECT array_agg(DISTINCT x.supplier_id) INTO causes FROM unnest(NEW.exception_ids) u(id) JOIN public.exceptions x ON x.seller_id=NEW.seller_id AND x.id=u.id;
    IF cardinality(causes)=1 THEN NEW.supplier_id:=causes[1]; END IF;
   END IF;
  END IF;
 ELSE
  -- 아래에서 판매처 원문을 채우므로 CHECK/NOT NULL 실패 상세에 원문이 남지 않게 먼저 거부한다(DB.md §18.7과 같은 경계).
  IF (NEW.id IS NOT NULL AND NEW.action_key ~ '^[a-z][a-z0-9_.:-]{0,99}$' AND NEW.category IN ('발주·상품','송장','연결·실행기','클레임') AND NEW.relation IN ('product','unlinked_sale','unrelated')
    AND (NEW.relation='product')=(cardinality(NEW.product_ids)>0) AND NEW.urgent IS NOT NULL AND NEW.position>0 AND NEW.operation_kind IS NULL AND NOT NEW.derived_on_read) IS NOT TRUE THEN
   RAISE EXCEPTION '연결 처리 줄 저장 입력 불일치' USING ERRCODE='23514'; END IF;
  IF cardinality(NEW.listing_ids)=0 THEN RAISE EXCEPTION '연결 처리 줄의 정확키 원천 필요' USING ERRCODE='23514'; END IF;
  SELECT l.sales_source_id,l.external_product_id,l.product_name_raw,l.option_text_raw INTO src,ext,nm,opt FROM public.sales_listings l
   WHERE l.seller_id=NEW.seller_id AND l.id=(SELECT x FROM unnest(NEW.listing_ids) x ORDER BY x LIMIT 1);
  IF NOT FOUND THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
  NEW.target_key:=sha256(convert_to(jsonb_build_array(src,CASE WHEN ext IS NULL THEN 'raw_name' ELSE 'external_id' END,coalesce(ext,nm),opt)::text,'UTF8'));
  NEW.listing_source_id:=src; NEW.listing_external_product_id:=ext; NEW.listing_product_name:=nm; NEW.option_name:=opt;
 END IF;
 RETURN NEW;
END $_$;

-- 문장마다: 모든 줄의 원천을 확인한다. 원천은 고유 키로만 찾게 스칼라 부질의로 적는다(통계가 없거나 캐시된 계획이어도 전체를 훑지 않는다).
CREATE FUNCTION public.so_read_snapshot_task_verify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $_$
DECLARE r record; t record; b public.purchase_orders; v int; BEGIN
 FOR r IN SELECT DISTINCT a.seller_id,a.snapshot_id FROM added a LOOP
  IF public.so_read_snapshot_root(r.seller_id,r.snapshot_id)<>'home' THEN RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
 END LOOP;
 -- 배열마다 한 차원이고 겹치지 않으며, 원소가 모두 같은 판매자의 원천이다.
 IF EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL (VALUES(a.product_ids),(a.exception_ids),(a.listing_ids),(a.job_ids)) x(ids)
   WHERE cardinality(x.ids)>0 AND (array_ndims(x.ids)<>1 OR cardinality(x.ids)>1 AND cardinality(x.ids)<>(SELECT count(DISTINCT i) FROM unnest(x.ids) i)))
  OR EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.product_ids) u(id) WHERE (SELECT p.id FROM public.products p WHERE p.seller_id=a.seller_id AND p.id=u.id) IS NULL)
  OR EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.exception_ids) u(id) WHERE (SELECT p.id FROM public.exceptions p WHERE p.seller_id=a.seller_id AND p.id=u.id) IS NULL)
  OR EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.listing_ids) u(id) WHERE (SELECT p.id FROM public.sales_listings p WHERE p.seller_id=a.seller_id AND p.id=u.id) IS NULL)
  OR EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.job_ids) u(id) WHERE (SELECT p.id FROM public.jobs p WHERE p.seller_id=a.seller_id AND p.id=u.id) IS NULL) THEN
  RAISE EXCEPTION '처리 줄 전체 근거/상품 tenant 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.target_kind<>'mapping_group' AND CASE a.target_kind
    WHEN 'order_item' THEN (SELECT x.id FROM public.order_items x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'claim' THEN (SELECT x.id FROM public.claims x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'batch' THEN (SELECT x.id FROM public.purchase_orders x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'device' THEN (SELECT x.id FROM public.runner_devices x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'product' THEN (SELECT x.id FROM public.products x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'sale_option' THEN (SELECT x.id FROM public.sale_options x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    WHEN 'supplier' THEN (SELECT x.id FROM public.suppliers x WHERE x.seller_id=a.seller_id AND x.id=a.target_id)
    ELSE (SELECT x.id FROM public.channel_connections x WHERE x.seller_id=a.seller_id AND x.id=a.target_id) END IS NULL) THEN
  RAISE EXCEPTION '처리 대상 tenant 불일치' USING ERRCODE='23503'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.target_kind='product' AND a.product_ids IS DISTINCT FROM ARRAY[a.target_id]) THEN RAISE EXCEPTION '상품 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
 -- 보낼 발주는 한 홈에 몇 줄뿐이라 지금 검사를 줄마다 그대로 한다.
 FOR t IN SELECT a.seller_id,a.target_id,a.product_ids FROM added a WHERE a.target_kind='batch' AND a.derived_on_read LOOP
  SELECT * INTO STRICT b FROM public.purchase_orders WHERE seller_id=t.seller_id AND id=t.target_id;
  IF b.channel_snapshot='self' THEN RAISE EXCEPTION '자체 출고 차수의 발주 할 일 금지' USING ERRCODE='23514'; END IF;
  IF b.channel_snapshot NOT IN ('trade_link','manual') THEN RAISE EXCEPTION '전달 경로를 확인한 차수만 보낼 발주로 저장' USING ERRCODE='23514'; END IF;
  IF (b.delivered_at IS NOT NULL AND b.state<>'전달실패') OR b.state='취소됨' THEN RAISE EXCEPTION '이미 보냈거나 취소한 차수의 보낼 발주 금지' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines x JOIN public.order_items i ON i.seller_id=x.seller_id AND i.id=x.order_item_id JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
    WHERE x.seller_id=t.seller_id AND x.batch_id=t.target_id AND x.ended_at IS NULL AND NOT o.product_id=ANY(t.product_ids)
     AND CASE WHEN b.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots s WHERE s.seller_id=x.seller_id AND s.snapshot_id=b.template_snapshot_id AND s.line_id=x.id)
      ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=x.seller_id AND e.batch_id=x.batch_id AND e.order_item_id=x.order_item_id AND e.line_id=x.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) END) THEN RAISE EXCEPTION '보낼 발주에 든 상품 누락' USING ERRCODE='23514'; END IF;
 END LOOP;
 IF EXISTS(SELECT 1 FROM added a WHERE a.target_kind='sale_option' AND a.product_ids IS DISTINCT FROM ARRAY[(SELECT o.product_id FROM public.sale_options o WHERE o.seller_id=a.seller_id AND o.id=a.target_id)]) THEN
  RAISE EXCEPTION '판매 옵션 대상과 걸린 상품 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.listing_ids) u(id) WHERE a.target_kind='sale_option'
   AND ((SELECT m.mapping_state FROM public.sales_listings m WHERE m.seller_id=a.seller_id AND m.id=u.id) IS DISTINCT FROM '연결됨'
     OR (SELECT 1 FROM public.mapping_rules q WHERE q.seller_id=a.seller_id AND q.listing_id=u.id AND q.sale_option_id=a.target_id AND q.retired_at IS NULL LIMIT 1) IS NULL)) THEN
  RAISE EXCEPTION '판매 옵션에 연결된 판매 줄 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.product_ids) u(id) WHERE a.derived_on_read AND a.target_kind<>'batch'
   AND (SELECT p.retired_at FROM public.products p WHERE p.seller_id=a.seller_id AND p.id=u.id) IS NOT NULL) THEN
  RAISE EXCEPTION '보관한 상품의 읽기 판정 할 일 금지' USING ERRCODE='23514'; END IF;
 -- 행 트리거가 대표 판매 줄에서 채운 네 값과 나머지 판매 줄이 모두 같다.
 IF EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL unnest(a.listing_ids) u(id) WHERE a.target_kind='mapping_group'
   AND (SELECT m.sales_source_id IS DISTINCT FROM a.listing_source_id OR m.option_text_raw IS DISTINCT FROM a.option_name OR m.external_product_id IS DISTINCT FROM a.listing_external_product_id
      OR a.listing_external_product_id IS NULL AND m.product_name_raw IS DISTINCT FROM a.listing_product_name FROM public.sales_listings m WHERE m.seller_id=a.seller_id AND m.id=u.id) IS NOT FALSE) THEN
  RAISE EXCEPTION '연결 처리 줄 정확키 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.target_kind IN ('collection_scope','operation_scope') AND cardinality(a.exception_ids)=0) THEN RAISE EXCEPTION '연결 종류의 예외 원천 필요' USING ERRCODE='23514'; END IF;
 SELECT min(CASE
   WHEN ex.kind='dispatch_after_due' AND ROW(a.target_kind,a.target_id,a.category,a.urgent) IS DISTINCT FROM ROW('batch'::text,ex.cause_id,'발주·상품'::text,true) THEN 1
   WHEN ex.kind='dispatch_time_missing' AND ROW(a.target_kind,a.target_id,a.category) IS DISTINCT FROM ROW('supplier'::text,ex.cause_id,'발주·상품'::text) THEN 2
   WHEN ex.kind='collection_delayed' AND (a.target_kind<>'collection_scope' OR a.target_id IS DISTINCT FROM ex.cause_id OR a.operation_kind IS DISTINCT FROM ex.read_operation_kind OR a.relation<>'unrelated' OR a.category<>'연결·실행기') THEN 3
   WHEN a.target_kind='collection_scope' AND ex.kind<>'collection_delayed' THEN 4
   WHEN a.target_kind='operation_scope' AND (ex.cause_domain<>'job' OR NOT ex.cause_id=ANY(a.job_ids)) THEN 5 END) INTO v
  FROM added a CROSS JOIN LATERAL unnest(a.exception_ids) u(id)
   CROSS JOIN LATERAL (SELECT e.kind,e.cause_id,e.cause_domain,e.read_operation_kind FROM public.exceptions e WHERE e.seller_id=a.seller_id AND e.id=u.id OFFSET 0) ex;
 IF v=1 THEN RAISE EXCEPTION '발송 기한 할 일의 발주서 대상 불일치' USING ERRCODE='23514';
 ELSIF v=2 THEN RAISE EXCEPTION '발주 시각이 없는 할 일의 공급처 대상 불일치' USING ERRCODE='23514';
 ELSIF v=3 THEN RAISE EXCEPTION '예외 원본의 읽기 범위 불일치' USING ERRCODE='23514';
 ELSIF v=4 THEN RAISE EXCEPTION '수집 지연의 읽기 원천 필요' USING ERRCODE='23514';
 ELSIF v=5 THEN RAISE EXCEPTION '예외에 결박된 작업 원천 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.action_key='supplier_item_name_missing' AND a.target_kind='sale_option' AND a.supplier_id IS NOT NULL
   AND (SELECT array_agg(DISTINCT x.supplier_id) FROM unnest(a.exception_ids) u(id) CROSS JOIN LATERAL (SELECT e.supplier_id FROM public.exceptions e WHERE e.seller_id=a.seller_id AND e.id=u.id OFFSET 0) x) IS DISTINCT FROM ARRAY[a.supplier_id]) THEN
  RAISE EXCEPTION '품목명 할 일의 공급처와 예외 근거 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.target_kind='operation_scope' AND (cardinality(a.job_ids)=0 OR EXISTS(SELECT 1 FROM unnest(a.job_ids) u(id)
   WHERE (SELECT j.connection_id IS DISTINCT FROM a.target_id OR j.kind IS DISTINCT FROM a.operation_kind FROM public.jobs j WHERE j.seller_id=a.seller_id AND j.id=u.id)))) THEN
  RAISE EXCEPTION '현재 작업 종류/연결 원천 필요' USING ERRCODE='23514'; END IF;
 -- 클레임·송장 값. 연결되지 않은 클레임은 이름을 채워야 해서 행 트리거 so_read_snapshot_task_facts가 그대로 본다.
 SELECT min(CASE WHEN c.id IS NULL THEN 1 WHEN a.target_kind='order_item' AND c.order_item_id<>a.target_id THEN 2
   WHEN a.claim_type<>c.kind OR a.claim_state<>coalesce(c.cancel_state,c.return_state) THEN 3 END) INTO v
  FROM added a LEFT JOIN LATERAL (SELECT q.id,q.order_item_id,q.kind,q.cancel_state,q.return_state FROM public.claims q WHERE q.seller_id=a.seller_id AND q.id=CASE a.target_kind WHEN 'claim' THEN a.target_id ELSE a.claim_id END OFFSET 0) c ON true
  WHERE a.facts_version IS NOT NULL AND (a.target_kind='claim' OR a.claim_id IS NOT NULL);
 IF v=1 THEN RAISE EXCEPTION '할 일의 클레임 없음' USING ERRCODE='23503';
 ELSIF v=2 THEN RAISE EXCEPTION '할 일의 클레임과 상품주문 불일치' USING ERRCODE='23514';
 ELSIF v=3 THEN RAISE EXCEPTION '할 일의 클레임 값과 원천 불일치' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE a.facts_version IS NOT NULL AND a.shipment_id IS NOT NULL
   AND (SELECT i.mutation_revision FROM public.order_items i WHERE i.seller_id=a.seller_id AND i.id=(SELECT f.order_item_id FROM public.fulfillment_runs f WHERE f.seller_id=a.seller_id
      AND f.id=(SELECT h.fulfillment_id FROM public.shipments h WHERE h.seller_id=a.seller_id AND h.id=a.shipment_id AND h.superseded_at IS NULL))
     AND i.id=CASE WHEN a.target_kind='claim' OR a.claim_id IS NOT NULL THEN (SELECT c.order_item_id FROM public.claims c WHERE c.seller_id=a.seller_id AND c.id=CASE a.target_kind WHEN 'claim' THEN a.target_id ELSE a.claim_id END) ELSE a.target_id END)
    IS DISTINCT FROM a.order_revision) THEN
  RAISE EXCEPTION '할 일의 송장과 상품주문의 판 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $_$;

-- 이 열을 모르는 서버가 비워 둔 값만 행마다 채운다. 값을 보내는 서버의 행에서는 조회가 없다.
CREATE FUNCTION public.so_read_snapshot_item_fill() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE kept boolean:=false; line uuid; BEGIN
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 FOR line IN SELECT l.id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.order_item_id=NEW.order_item_id AND l.ended_at IS NULL LOOP
  kept:=public.so_self_line_kept(NEW.seller_id,line); EXIT WHEN kept;
 END LOOP;
 NEW.remaining:=kept; RETURN NEW;
END $$;
CREATE FUNCTION public.so_read_snapshot_item_verify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE r record; BEGIN
 FOR r IN SELECT DISTINCT a.seller_id,a.snapshot_id FROM added a LOOP PERFORM public.so_read_snapshot_root(r.seller_id,r.snapshot_id); END LOOP;
 IF EXISTS(SELECT 1 FROM added a WHERE (SELECT i.id FROM public.order_items i WHERE i.seller_id=a.seller_id AND i.id=a.order_item_id) IS NULL) THEN RAISE EXCEPTION '포함 상품주문 tenant 불일치' USING ERRCODE='23503'; END IF;
 IF EXISTS(SELECT 1 FROM added a WHERE (SELECT pl.id FROM public.po_lines pl WHERE pl.seller_id=a.seller_id AND pl.batch_id=a.batch_id AND pl.order_item_id=a.order_item_id LIMIT 1) IS NULL
   OR (SELECT i.sale_option_id FROM public.order_items i WHERE i.seller_id=a.seller_id AND i.id=a.order_item_id) IS DISTINCT FROM a.sale_option_id
   OR (SELECT o.product_id FROM public.sale_options o WHERE o.seller_id=a.seller_id AND o.id=a.sale_option_id) IS DISTINCT FROM a.product_id) THEN RAISE EXCEPTION '차수 포함/상품옵션 원천 불일치' USING ERRCODE='23514'; END IF;
 -- 남은 줄의 뜻은 so_handoff_open_items 한 곳에 있다. 차수마다 한 번 읽어 집합으로 견준다.
 IF EXISTS(SELECT 1 FROM added a WHERE a.remaining IS NULL)
  OR EXISTS(SELECT a.seller_id,a.batch_id,a.order_item_id FROM added a WHERE a.remaining EXCEPT
   SELECT b.seller_id,b.batch_id,u.id FROM (SELECT DISTINCT a.seller_id,a.batch_id FROM added a) b CROSS JOIN LATERAL unnest(public.so_handoff_open_items(b.seller_id,b.batch_id)) u(id))
  OR EXISTS(SELECT a.seller_id,a.batch_id,a.order_item_id FROM added a WHERE NOT a.remaining INTERSECT
   SELECT b.seller_id,b.batch_id,u.id FROM (SELECT DISTINCT a.seller_id,a.batch_id FROM added a WHERE NOT a.remaining) b CROSS JOIN LATERAL unnest(public.so_handoff_open_items(b.seller_id,b.batch_id)) u(id)) THEN
  RAISE EXCEPTION '남은 주문 표시와 발주 줄 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE FUNCTION public.so_read_snapshot_product_fill() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 SELECT p.retired_at IS NOT NULL INTO NEW.archived FROM public.products p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.product_id;
 RETURN NEW;
END $$;
CREATE FUNCTION public.so_read_snapshot_product_verify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE r record; k text; BEGIN
 FOR r IN SELECT DISTINCT a.seller_id,a.snapshot_id FROM added a LOOP
  k:=public.so_read_snapshot_root(r.seller_id,r.snapshot_id);
  IF k='products' THEN RAISE EXCEPTION '일반 목록은 count가 있는 전용 payload 필요' USING ERRCODE='23514'; END IF;
  IF k='home' AND EXISTS(SELECT 1 FROM added a WHERE a.seller_id=r.seller_id AND a.snapshot_id=r.snapshot_id AND a.display_revenue IS NOT NULL) THEN RAISE EXCEPTION 'home에는 요청시점 표시 매출을 보존하지 않음' USING ERRCODE='23514'; END IF;
 END LOOP;
 -- 없는 상품은 뒤이어 도는 read_snapshot_sources가 지금과 같은 글로 거부한다.
 IF EXISTS(SELECT 1 FROM added a WHERE (SELECT (p.retired_at IS NOT NULL) IS DISTINCT FROM a.archived FROM public.products p WHERE p.seller_id=a.seller_id AND p.id=a.product_id)) THEN RAISE EXCEPTION '보관 표시와 상품 원천 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION public.so_read_snapshot_list_verify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE r record; BEGIN
 FOR r IN SELECT DISTINCT a.seller_id,a.snapshot_id FROM added a LOOP
  IF public.so_read_snapshot_root(r.seller_id,r.snapshot_id)<>'products' THEN RAISE EXCEPTION '일반 목록 전용 root 필요' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END $$;

-- 연결 행: 열쇠는 행에 든 값으로 계산하고, 그 값이 원본과 같은지는 문장이 끝날 때 본다. 오류 상세에 원문을 남기지 않는 경계는 그대로다.
CREATE FUNCTION public.so_read_snapshot_connection_fill() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() THEN RAISE EXCEPTION '현재 seller snapshot 필요' USING ERRCODE='42501'; END IF;
 IF NEW.id IS NULL OR NEW.key_domain IS NULL OR NEW.key_domain NOT IN ('external_id','raw_name') OR NEW.position IS NULL OR NEW.position<=0 OR NEW.waiting_order_count IS NULL OR NEW.waiting_order_count<0
  OR jsonb_typeof(NEW.members) IS DISTINCT FROM 'array' OR num_nulls(NEW.snapshot_id,NEW.sales_source_id,NEW.representative_listing_id,NEW.display_product_name,NEW.option_text)>0 THEN
  RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE='23514'; END IF;
 NEW.key_digest:=sha256(convert_to(jsonb_build_array(NEW.sales_source_id,NEW.key_domain,coalesce(NEW.external_product_id,NEW.display_product_name),NEW.option_text)::text,'UTF8'));
 RETURN NEW;
END $$;
CREATE FUNCTION public.so_read_snapshot_connection_verify() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE r record; k text; BEGIN
 FOR r IN SELECT DISTINCT a.seller_id,a.snapshot_id FROM added a LOOP
  k:=public.so_read_snapshot_root(r.seller_id,r.snapshot_id);
  IF k<>'connection_rows' THEN RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE='23514'; END IF;
 END LOOP;
 BEGIN
  IF EXISTS(SELECT 1 FROM added a WHERE jsonb_array_length(a.members)=0 OR (SELECT l.sales_source_id=a.sales_source_id AND (l.external_product_id IS NULL)=(a.key_domain='raw_name') AND a.external_product_id COLLATE "C" IS NOT DISTINCT FROM l.external_product_id COLLATE "C"
     AND a.display_product_name COLLATE "C"=l.product_name_raw COLLATE "C" AND a.option_text COLLATE "C"=l.option_text_raw COLLATE "C" FROM public.sales_listings l WHERE l.seller_id=a.seller_id AND l.id=a.representative_listing_id) IS NOT TRUE)
   OR EXISTS(SELECT 1 FROM added a CROSS JOIN LATERAL jsonb_array_elements(a.members) m(v) WHERE m.v IS DISTINCT FROM jsonb_build_object('listing_id',m.v->'listing_id','mapping_state',m.v->'mapping_state')
     OR (SELECT l.sales_source_id=a.sales_source_id AND l.mapping_state=m.v->>'mapping_state' AND l.option_text_raw COLLATE "C"=a.option_text COLLATE "C"
       AND CASE WHEN a.external_product_id IS NULL THEN l.external_product_id IS NULL AND l.product_name_raw COLLATE "C"=a.display_product_name COLLATE "C" ELSE l.external_product_id COLLATE "C"=a.external_product_id COLLATE "C" END
       FROM public.sales_listings l WHERE l.seller_id=a.seller_id AND l.id=(m.v->>'listing_id')::uuid) IS NOT TRUE)
   OR EXISTS(SELECT 1 FROM added a WHERE (SELECT count(DISTINCT (m.v->>'listing_id')::uuid)=count(*) AND bool_or(m.v->>'mapping_state' IN ('발견됨','제안있음')) AND min((m.v->>'listing_id')::uuid::text)=a.representative_listing_id::text FROM jsonb_array_elements(a.members) m(v)) IS NOT TRUE) THEN
   RAISE EXCEPTION 'SCR-05 원천 불일치' USING ERRCODE='23514'; END IF;
 EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'SCR-05 snapshot 저장 검증 실패' USING ERRCODE=SQLSTATE;
 END;
 RETURN NULL;
END $$;

DO $$ DECLARE f text; BEGIN
 FOREACH f IN ARRAY ARRAY['so_read_snapshot_root(uuid,uuid)','so_read_snapshot_task_fill()','so_read_snapshot_task_verify()','so_read_snapshot_item_fill()','so_read_snapshot_item_verify()','so_read_snapshot_product_fill()',
  'so_read_snapshot_product_verify()','so_read_snapshot_list_verify()','so_read_snapshot_connection_fill()','so_read_snapshot_connection_verify()'] LOOP EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC',f); END LOOP; END $$;

DROP TRIGGER read_snapshot_guard ON public.read_snapshot_tasks;
DROP TRIGGER read_snapshot_guard ON public.read_snapshot_dispatch_items;
DROP TRIGGER read_snapshot_guard ON public.read_snapshot_products;
DROP TRIGGER read_snapshot_guard ON public.read_snapshot_product_list_items;
DROP TRIGGER read_snapshot_guard ON public.read_snapshot_connection_rows;
CREATE TRIGGER read_snapshot_guard BEFORE UPDATE ON public.read_snapshot_tasks FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();
CREATE TRIGGER read_snapshot_guard BEFORE UPDATE ON public.read_snapshot_dispatch_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();
CREATE TRIGGER read_snapshot_guard BEFORE UPDATE ON public.read_snapshot_products FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();
CREATE TRIGGER read_snapshot_guard BEFORE UPDATE ON public.read_snapshot_product_list_items FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();
CREATE TRIGGER read_snapshot_guard BEFORE UPDATE ON public.read_snapshot_connection_rows FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_guard();
CREATE TRIGGER read_snapshot_fill BEFORE INSERT ON public.read_snapshot_tasks FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_task_fill();
CREATE TRIGGER read_snapshot_fill BEFORE INSERT ON public.read_snapshot_products FOR EACH ROW WHEN (NEW.archived IS NULL) EXECUTE FUNCTION public.so_read_snapshot_product_fill();
CREATE TRIGGER read_snapshot_fill BEFORE INSERT ON public.read_snapshot_connection_rows FOR EACH ROW EXECUTE FUNCTION public.so_read_snapshot_connection_fill();
DROP TRIGGER read_snapshot_remaining ON public.read_snapshot_dispatch_items;
CREATE TRIGGER read_snapshot_remaining BEFORE INSERT ON public.read_snapshot_dispatch_items FOR EACH ROW WHEN (NEW.remaining IS NULL) EXECUTE FUNCTION public.so_read_snapshot_item_fill();
DROP TRIGGER read_snapshot_task_facts ON public.read_snapshot_tasks;
CREATE TRIGGER read_snapshot_task_facts BEFORE INSERT ON public.read_snapshot_tasks FOR EACH ROW WHEN (NEW.facts_version IS NOT NULL AND NEW.relation='unlinked_claim' AND (NEW.target_kind='claim' OR NEW.claim_id IS NOT NULL OR NEW.shipment_id IS NOT NULL)) EXECUTE FUNCTION public.so_read_snapshot_task_facts();
-- 이름순으로 read_snapshot_sources·read_snapshot_task_products보다 먼저 돈다. 지금도 행 가드가 이 둘보다 먼저 거부한다.
CREATE TRIGGER read_snapshot_check AFTER INSERT ON public.read_snapshot_tasks REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_task_verify();
CREATE TRIGGER read_snapshot_check AFTER INSERT ON public.read_snapshot_dispatch_items REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_item_verify();
CREATE TRIGGER read_snapshot_check AFTER INSERT ON public.read_snapshot_products REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_product_verify();
CREATE TRIGGER read_snapshot_check AFTER INSERT ON public.read_snapshot_product_list_items REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_list_verify();
CREATE TRIGGER read_snapshot_check AFTER INSERT ON public.read_snapshot_connection_rows REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION public.so_read_snapshot_connection_verify();
RESET ROLE;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '측정용 시제품은 되돌리지 않고 DB를 버린다'; END $$;
