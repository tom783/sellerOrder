-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 앱이 쓰는 차례(접수, 주문, 상품주문, 차수, 줄, 제외)로 한 번에 잠근다. 옛 주문을 세고 채우는 사이에 새 주문이 끼지 못한다.
LOCK TABLE public.intakes,public.orders IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.purchase_orders IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.po_lines IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.po_exclusions IN SHARE ROW EXCLUSIVE MODE;

-- T277-321(R466·R474): 연결의 수량 배수를 발주 수량에 곱하고, 발주할 때의 배수를 발주 줄에 남긴다. 의미는 DB.md §16.5.
-- 1. 주문 수량이 판매처가 센 것(listing)인지 내 판매 옵션을 센 것(sale_option)인지. 곱할지는 이 열로만 가른다.
-- 엑셀 주문은 어느 쪽인지 남은 값으로 알 수 없다. 채우지 않고 전체를 멈춘다.
DO $$ DECLARE n bigint; BEGIN
 SELECT count(*) INTO n FROM public.orders o JOIN public.intakes i ON i.seller_id=o.seller_id AND i.id=o.intake_id
 WHERE i.intake_method='excel' AND EXISTS(SELECT 1 FROM public.order_items x WHERE x.seller_id=o.seller_id AND x.order_id=o.id);
 IF n>0 THEN RAISE EXCEPTION '엑셀로 등록한 주문 %건의 수량 단위를 알 수 없어 멈춤',n USING ERRCODE='55000',HINT='주문마다 단위를 정한 뒤 채우는 migration이 먼저 필요하다(DB.md §16.5).'; END IF;
END $$;
-- 수집과 주문서 링크는 listing이라 행을 다시 쓰지 않고 열만 더한다. 기본값은 옛 주문을 채우는 데만 쓰고 바로 없앤다.
-- 연결의 FK(fk_277)는 세 열이 모두 차야 본다. 하나라도 비면 다른 옵션의 배수를 곱할 수 있어, 연결이 차 있으면 나머지도 차게 한다. 어긋난 옛 행이 있으면 여기서 멈춘다.
ALTER TABLE public.order_items ADD COLUMN quantity_unit text NOT NULL DEFAULT 'listing',
 ADD CONSTRAINT order_items_quantity_unit CHECK (quantity_unit IN ('listing','sale_option')),
 ADD CONSTRAINT order_items_mapping_complete CHECK (mapping_rule_id IS NULL OR (listing_id IS NOT NULL AND sale_option_id IS NOT NULL));
ALTER TABLE public.order_items ALTER COLUMN quantity_unit DROP DEFAULT;
-- 이미 있는 사실에 이름을 붙일 뿐이다. 주문의 판, 고친 시각, 이미 만든 양식을 바꾸지 않게 행 trigger 없이 채운다.
ALTER TABLE public.order_items DISABLE TRIGGER USER;
UPDATE public.order_items x SET quantity_unit='sale_option' FROM public.orders o JOIN public.intakes i ON i.seller_id=o.seller_id AND i.id=o.intake_id
 WHERE o.seller_id=x.seller_id AND o.id=x.order_id AND i.intake_method IN ('direct','paste');
ALTER TABLE public.order_items ENABLE TRIGGER USER;
COMMENT ON COLUMN public.order_items.quantity_unit IS '주문 수량이 센 것. listing은 판매처가 센 수라 연결 배수를 곱하고, sale_option은 내 판매 옵션을 센 수라 곱하지 않는다. DB.md §16.5';

-- 2. 발주할 때의 배수. 확정하는 transaction에서 DB만 적는다. 이미 확정한 줄은 채우지 않는다. NULL은 확정 전, 제외됨, 또는 이 판보다 먼저 확정해 모름이다.
ALTER TABLE public.po_lines ADD COLUMN mapping_multiplier integer,
 ADD CONSTRAINT po_lines_mapping_multiplier CHECK (mapping_multiplier>0);
COMMENT ON COLUMN public.po_lines.mapping_multiplier IS '발주를 확정할 때 주문 수량에 곱한 연결 배수. 단위가 sale_option이면 1. NULL은 확정 전, 제외됨, 이 열이 생기기 전에 확정함. DB.md §16.5';

-- 3. 단위는 접수 방법이 정하고 등록한 뒤에 바뀌지 않는다. 주문서 링크는 산 줄이 고른 연결로만 등록한다.
CREATE FUNCTION public.so_quantity_unit_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE method text; intake uuid; BEGIN
 IF TG_TABLE_NAME='intakes' THEN
  IF EXISTS(SELECT 1 FROM public.orders o WHERE o.seller_id=NEW.seller_id AND o.intake_id=NEW.id) THEN
   RAISE EXCEPTION '주문을 등록한 접수의 방법 변경 금지' USING ERRCODE='23514',CONSTRAINT='order_items_quantity_unit_intake'; END IF;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='orders' THEN
  IF EXISTS(SELECT 1 FROM public.order_items x WHERE x.seller_id=NEW.seller_id AND x.order_id=NEW.id) THEN
   RAISE EXCEPTION '상품주문이 있는 주문의 접수 변경 금지' USING ERRCODE='23514',CONSTRAINT='order_items_quantity_unit_intake'; END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.quantity_unit,NEW.order_id) IS DISTINCT FROM (OLD.quantity_unit,OLD.order_id) THEN
   RAISE EXCEPTION '등록한 주문의 수량 단위 변경 금지' USING ERRCODE='23514',CONSTRAINT='order_items_quantity_unit_fixed'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.quantity_unit IS NULL THEN RETURN NEW; END IF; -- NOT NULL이 거부한다.
 SELECT i.intake_method,o.intake_id INTO method,intake FROM public.orders o LEFT JOIN public.intakes i ON i.seller_id=o.seller_id AND i.id=o.intake_id
  WHERE o.seller_id=NEW.seller_id AND o.id=NEW.order_id FOR KEY SHARE OF o;
 IF NOT FOUND THEN RAISE EXCEPTION '주문이 먼저 있어야 수량 단위를 정할 수 있음' USING ERRCODE='23503',CONSTRAINT='order_items_quantity_unit_intake'; END IF;
 IF NOT coalesce(CASE WHEN intake IS NULL THEN NEW.quantity_unit='listing' WHEN method='form' THEN NEW.quantity_unit='listing'
   WHEN method IN ('direct','paste') THEN NEW.quantity_unit='sale_option' WHEN method='excel' THEN true END,false) THEN
  RAISE EXCEPTION '접수 방법과 맞지 않는 수량 단위' USING ERRCODE='23514',CONSTRAINT='order_items_quantity_unit_intake'; END IF;
 -- 견주는 것은 살 때 고른 연결이다. 그 뒤에 퇴역했거나 다른 상품으로 연결했어도 등록을 막지 않는다.
 IF method='form' AND NOT EXISTS(SELECT 1 FROM public.intake_lines l JOIN public.order_form_lines f ON f.seller_id=l.seller_id AND f.id=l.source_form_line_id
   WHERE l.seller_id=NEW.seller_id AND l.intake_id=intake AND f.selected_mapping_rule_id=NEW.mapping_rule_id) THEN
  RAISE EXCEPTION '주문서에서 산 연결이 아님' USING ERRCODE='23514',CONSTRAINT='order_items_form_mapping'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER quantity_unit_insert BEFORE INSERT ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_quantity_unit_guard();
CREATE TRIGGER quantity_unit_update BEFORE UPDATE ON public.order_items FOR EACH ROW WHEN (old.quantity_unit IS DISTINCT FROM new.quantity_unit OR old.order_id IS DISTINCT FROM new.order_id) EXECUTE FUNCTION public.so_quantity_unit_guard();
CREATE TRIGGER quantity_unit_intake BEFORE UPDATE ON public.orders FOR EACH ROW WHEN (old.intake_id IS DISTINCT FROM new.intake_id) EXECUTE FUNCTION public.so_quantity_unit_guard();
CREATE TRIGGER quantity_unit_method BEFORE UPDATE ON public.intakes FOR EACH ROW WHEN (old.intake_method IS DISTINCT FROM new.intake_method) EXECUTE FUNCTION public.so_quantity_unit_guard();

-- 4. 주문에 곱할 배수. 주문이 따르는 연결을 퇴역했어도 그대로 읽는다. 양식과 확정이 같이 쓴다.
CREATE FUNCTION public.so_order_item_multiplier(p_seller uuid, p_item uuid) RETURNS integer
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i record; BEGIN
 SELECT x.quantity,CASE x.quantity_unit WHEN 'sale_option' THEN 1 WHEN 'listing' THEN m.quantity_multiplier END multiplier INTO i
 FROM public.order_items x LEFT JOIN public.mapping_rules m ON m.seller_id=x.seller_id AND m.id=x.mapping_rule_id WHERE x.seller_id=p_seller AND x.id=p_item;
 IF i.multiplier IS NULL THEN RAISE EXCEPTION '연결이 없어 발주 수량을 정할 수 없는 주문' USING ERRCODE='23514',CONSTRAINT='order_item_multiplier_known',DETAIL='order_item_id='||p_item; END IF;
 IF i.quantity::bigint*i.multiplier>2147483647 THEN RAISE EXCEPTION '연결 배수를 곱한 수량이 범위를 넘음' USING ERRCODE='22003',CONSTRAINT='order_item_multiplier_range',DETAIL='order_item_id='||p_item; END IF;
 RETURN i.multiplier;
END $$;

-- 5. 확정(frozen_at)은 양식이 있든 없든, 직접 전달과 자체 출고도 모두 거친다. 여기서 보낼 줄마다 배수를 남긴다. 제외된 줄은 보내지 않아 비운다.
CREATE FUNCTION public.so_freeze_multiplier() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE wrong uuid; BEGIN
 UPDATE public.po_lines l SET mapping_multiplier=public.so_order_item_multiplier(l.seller_id,l.order_item_id)
 WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e
  WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음'));
 -- 보낸 수는 뒤에 줄의 수량 × 배수로 읽는다. 양식과 배수는 주문의 수량으로 정하므로 줄이 다르면 확정하지 않는다. 배수를 적은 줄이 보낼 줄이다.
 SELECT l.order_item_id INTO wrong FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.mapping_multiplier IS NOT NULL AND l.quantity<>i.quantity ORDER BY l.order_item_id LIMIT 1;
 IF FOUND THEN RAISE EXCEPTION '발주 줄의 수량이 주문과 다름: 줄의 수량을 고치고 양식을 다시 만들어야 함' USING ERRCODE='40001',CONSTRAINT='po_lines_order_quantity',DETAIL='order_item_id='||wrong; END IF;
 -- 양식에 적힌 수와 줄에 남기는 배수가 어긋나면 확정하지 않는다. 앞 판이 배수를 곱하지 않고 만들어 둔 양식이 그렇다. 다시 만들면 된다.
 IF NEW.template_snapshot_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.batch_template_line_snapshots s JOIN public.po_lines l ON l.seller_id=s.seller_id AND l.id=s.line_id
   JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id
   WHERE s.seller_id=NEW.seller_id AND s.snapshot_id=NEW.template_snapshot_id AND s.order_quantity_text IS DISTINCT FROM (i.quantity::bigint*l.mapping_multiplier)::text) THEN
  RAISE EXCEPTION '양식의 수량이 연결 배수와 다름: 양식을 다시 만들어야 함' USING ERRCODE='40001',CONSTRAINT='order_item_multiplier_form'; END IF;
 RETURN NEW;
END $$;
-- 이름 차례로 template_batch_binding(판 검사) 다음에 돈다. 확정한 뒤에는 po_line_freeze가 줄을 막으므로 BEFORE여야 한다.
CREATE TRIGGER template_batch_multiplier BEFORE UPDATE ON public.purchase_orders FOR EACH ROW WHEN (old.frozen_at IS NULL AND new.frozen_at IS NOT NULL) EXECUTE FUNCTION public.so_freeze_multiplier();

-- 앱은 배수를 적지 못한다. SECURITY DEFINER가 아니어야 부른 쪽의 역할이 보인다.
CREATE FUNCTION public.so_line_multiplier_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' AND current_user='sellerorder_owner' AND pg_trigger_depth()>1 THEN RETURN NEW; END IF;
 RAISE EXCEPTION '발주 줄의 연결 배수는 확정할 때 DB가 적음' USING ERRCODE='23514',CONSTRAINT='po_lines_mapping_multiplier_owner';
END $$;
CREATE TRIGGER po_line_multiplier_insert BEFORE INSERT ON public.po_lines FOR EACH ROW WHEN (new.mapping_multiplier IS NOT NULL) EXECUTE FUNCTION public.so_line_multiplier_guard();
CREATE TRIGGER po_line_multiplier_update BEFORE UPDATE ON public.po_lines FOR EACH ROW WHEN (old.mapping_multiplier IS DISTINCT FROM new.mapping_multiplier) EXECUTE FUNCTION public.so_line_multiplier_guard();

-- 확정할 때 빠져 배수가 없는 줄은 뒤에 되살려도 보낼 수를 모른다. 확정한 뒤에 적은 제외는 줄에 배수가 있어 풀 수 있고, 양식 고정본이 있으면 남은 줄을 고정본이 정하므로 보지 않는다.
CREATE FUNCTION public.so_exclusion_revive_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 빠졌는지는 so_handoff_open_items와 같은 조건으로 본다.
 IF EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.batch_id=p.id
   WHERE p.seller_id=OLD.seller_id AND p.id=OLD.batch_id AND p.frozen_at IS NOT NULL AND p.template_snapshot_id IS NULL
    AND l.id=OLD.line_id AND l.order_item_id=OLD.order_item_id AND l.mapping_multiplier IS NULL
    AND NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음'))) THEN
  RAISE EXCEPTION '확정할 때 빠진 발주 줄은 되살릴 수 없음' USING ERRCODE='23514',CONSTRAINT='po_exclusions_revive_frozen',DETAIL='order_item_id='||OLD.order_item_id; END IF;
 RETURN NULL;
END $$;
-- 이름 차례로 z_mutation_propagate가 차수를 잠근 다음에 돈다. 확정과 서로 기다린 뒤에 본다.
CREATE TRIGGER zz_exclusion_revive AFTER UPDATE ON public.po_exclusions FOR EACH ROW WHEN (old.override_by IS NULL OR old.reason='양식 필수 칸 비어 있음') EXECUTE FUNCTION public.so_exclusion_revive_guard();

-- 6. 양식의 두 수량에 배수를 곱한다. 나머지는 앞 판의 본문과 같다.
CREATE OR REPLACE FUNCTION public.so_create_batch_template_snapshot(p_batch uuid, p_expected bigint) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; sid uuid:=public.so_seller_id(); result uuid;
 root_tables text[]; root_ids uuid[]; check_tables text[]; check_ids uuid[]; line_fact record; need_units boolean:=false; need_units_required boolean:=false; need_name boolean:=false; units numeric; ordered bigint; component_count integer; sku_suppliers integer;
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
  -- 내 판매 옵션 수량 = 주문 수량 × 연결 배수. 배수는 주문이 따르는 연결에서 읽고, 확정할 때 줄에 남기는 값과 같은 함수를 쓴다(DB.md §16.5).
  ordered:=line_fact.quantity::bigint*public.so_order_item_multiplier(sid,line_fact.order_item_id);
  units:=NULL;
  IF need_units THEN
   IF component_count=1 THEN
    SELECT c.units::numeric*ordered INTO units FROM public.option_components c WHERE c.seller_id=sid AND c.sale_option_id=line_fact.sale_option_id;
   ELSE units:=NULL; END IF;
   IF need_units_required AND units IS NULL THEN RAISE EXCEPTION '필수 낱개 수량 미정: 해당 주문 제외/예외 원자 저장 필요' USING ERRCODE='23514'; END IF;
  END IF;
  INSERT INTO public.batch_template_line_snapshots(seller_id,batch_id,snapshot_id,line_id,order_item_id,sale_option_id,option_revision,supplier_item_name_text,order_quantity_text,unit_quantity_text)
  VALUES(sid,b.id,result,line_fact.line_id,line_fact.order_item_id,line_fact.sale_option_id,line_fact.mutation_revision,line_fact.item_name,ordered::text,units::text);
 END LOOP;
 RETURN result;
END $$;
-- 양식 줄을 넣을 때의 재검사도 같은 식이다.
CREATE OR REPLACE FUNCTION public.so_template_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; s public.batch_template_snapshots; BEGIN
 IF TG_TABLE_NAME='batch_template_snapshots' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  PERFORM id FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=b.supplier_id FOR SHARE;
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id FOR SHARE;
  SELECT v.* INTO t FROM public.suppliers p JOIN public.supplier_template_versions v ON v.seller_id=p.seller_id AND v.id=p.current_template_version_id WHERE p.seller_id=b.seller_id AND p.id=b.supplier_id;
  IF b.id IS NULL OR b.seller_id IS DISTINCT FROM public.so_seller_id() OR b.frozen_at IS NOT NULL
   OR (NEW.supplier_id,NEW.batch_revision,NEW.template_version_id,NEW.template_revision,NEW.rule_format_version)
   IS DISTINCT FROM (b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version) THEN
   RAISE EXCEPTION '생성 snapshot의 현재 차수/공급처/양식판 불일치' USING ERRCODE='23514'; END IF;
  NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date; NEW.created_at:=clock_timestamp(); NEW.generation_transaction_id:=pg_current_xact_id();
 ELSE
  SELECT * INTO s FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.snapshot_id;
  IF s.generation_transaction_id IS DISTINCT FROM pg_current_xact_id() OR NOT EXISTS(
   SELECT 1 FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id
   LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
   LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=i.seller_id AND n.sale_option_id=i.sale_option_id AND n.supplier_id=s.supplier_id
   WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.id=NEW.line_id AND l.order_item_id=NEW.order_item_id
   AND (NEW.sale_option_id,NEW.option_revision,NEW.supplier_item_name_text,NEW.order_quantity_text)
   IS NOT DISTINCT FROM (i.sale_option_id,o.mutation_revision,n.item_name,(i.quantity::bigint*public.so_order_item_multiplier(i.seller_id,i.id))::text)) THEN
   RAISE EXCEPTION '같은 생성 transaction의 원 행/옵션/품목명/수량 snapshot 필요' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 앱이 쓰는 차례(접수, 주문, 상품주문, 차수, 줄, 제외)로 한 번에 잠근다. 옛 주문을 세고 채우는 사이에 새 주문이 끼지 못한다.
LOCK TABLE public.intakes,public.orders IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.purchase_orders IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.po_lines IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.po_exclusions IN SHARE ROW EXCLUSIVE MODE;

-- 주문의 단위와 발주할 때의 배수를 잃는다. 양식은 다시 배수를 곱하지 않는다. 이미 만든 양식의 수량은 그대로 남는다.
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
CREATE OR REPLACE FUNCTION public.so_template_snapshot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE b public.purchase_orders; t public.supplier_template_versions; s public.batch_template_snapshots; BEGIN
 IF TG_TABLE_NAME='batch_template_snapshots' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  PERFORM id FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=b.supplier_id FOR SHARE;
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id FOR SHARE;
  SELECT v.* INTO t FROM public.suppliers p JOIN public.supplier_template_versions v ON v.seller_id=p.seller_id AND v.id=p.current_template_version_id WHERE p.seller_id=b.seller_id AND p.id=b.supplier_id;
  IF b.id IS NULL OR b.seller_id IS DISTINCT FROM public.so_seller_id() OR b.frozen_at IS NOT NULL
   OR (NEW.supplier_id,NEW.batch_revision,NEW.template_version_id,NEW.template_revision,NEW.rule_format_version)
   IS DISTINCT FROM (b.supplier_id,b.mutation_revision,t.id,t.revision,t.rule_format_version) THEN
   RAISE EXCEPTION '생성 snapshot의 현재 차수/공급처/양식판 불일치' USING ERRCODE='23514'; END IF;
  NEW.batch_date:=(b.scheduled_at AT TIME ZONE 'Asia/Seoul')::date; NEW.created_at:=clock_timestamp(); NEW.generation_transaction_id:=pg_current_xact_id();
 ELSE
  SELECT * INTO s FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.snapshot_id;
  IF s.generation_transaction_id IS DISTINCT FROM pg_current_xact_id() OR NOT EXISTS(
   SELECT 1 FROM public.po_lines l JOIN public.order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id
   LEFT JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id
   LEFT JOIN public.sale_option_supplier_items n ON n.seller_id=i.seller_id AND n.sale_option_id=i.sale_option_id AND n.supplier_id=s.supplier_id
   WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id AND l.id=NEW.line_id AND l.order_item_id=NEW.order_item_id
   AND (NEW.sale_option_id,NEW.option_revision,NEW.supplier_item_name_text,NEW.order_quantity_text)
   IS NOT DISTINCT FROM (i.sale_option_id,o.mutation_revision,n.item_name,i.quantity::text)) THEN
   RAISE EXCEPTION '같은 생성 transaction의 원 행/옵션/품목명/수량 snapshot 필요' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER zz_exclusion_revive ON public.po_exclusions;
DROP TRIGGER template_batch_multiplier ON public.purchase_orders;
DROP TRIGGER po_line_multiplier_insert ON public.po_lines;
DROP TRIGGER po_line_multiplier_update ON public.po_lines;
DROP TRIGGER quantity_unit_insert ON public.order_items;
DROP TRIGGER quantity_unit_update ON public.order_items;
DROP TRIGGER quantity_unit_intake ON public.orders;
DROP TRIGGER quantity_unit_method ON public.intakes;
DROP FUNCTION public.so_exclusion_revive_guard();
DROP FUNCTION public.so_freeze_multiplier();
DROP FUNCTION public.so_line_multiplier_guard();
DROP FUNCTION public.so_order_item_multiplier(uuid,uuid);
DROP FUNCTION public.so_quantity_unit_guard();
ALTER TABLE public.po_lines DROP CONSTRAINT po_lines_mapping_multiplier,DROP COLUMN mapping_multiplier;
ALTER TABLE public.order_items DROP CONSTRAINT order_items_mapping_complete,DROP CONSTRAINT order_items_quantity_unit,DROP COLUMN quantity_unit;
