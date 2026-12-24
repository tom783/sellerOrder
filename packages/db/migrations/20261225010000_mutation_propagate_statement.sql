-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 표를 앱이 쓰는 순서로 먼저 모두 잠근다(상품주문, 차수, 줄, 배정). 아래에서 하나씩 잠그면 순서가 거꾸로라 저장과 교착이 날 수 있다.
LOCK TABLE public.order_items,public.purchase_orders,public.po_lines,public.po_assignments IN ACCESS EXCLUSIVE MODE;

-- T277-226: 발주 줄과 배정이 바뀔 때 상품주문과 차수의 판을 줄마다가 아니라 문장마다 한 번 올린다. 의미는 DB.md §12.1.
-- root를 찾는 규칙은 네 곳 모두 so_mutation_targets 하나다.
-- 1. 잠금은 지금처럼 줄마다 잡는다. 이 뒤에 도는 행 trigger(z_self_dispatch, zz_po_line_end_time)가 상품주문과 차수가 잠긴 것을 전제로 읽는다.
--    문장 trigger는 행 trigger가 모두 돈 뒤에 돌아서, 잠금을 거기에 두면 그 검사들이 잠그기 전의 값을 본다.
CREATE FUNCTION public.so_mutation_lock_rows() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    SET jit TO off
    AS $$
DECLARE a jsonb; b jsonb; s uuid; BEGIN
 IF TG_OP='UPDATE' THEN
  a:=to_jsonb(OLD); b:=to_jsonb(NEW);
  IF NOT EXISTS(SELECT 1 FROM unnest(string_to_array(TG_ARGV[0],',')) c WHERE a->c IS DISTINCT FROM b->c) THEN RETURN NULL; END IF;
 END IF;
 s:=coalesce(NEW.seller_id,OLD.seller_id);
 PERFORM 1 FROM public.order_items WHERE seller_id=s AND id IN (OLD.order_item_id,NEW.order_item_id) ORDER BY id FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders WHERE seller_id=s AND id=ANY(ARRAY(
   SELECT x.root_id FROM (SELECT OLD.order_item_id i,OLD.batch_id b UNION SELECT NEW.order_item_id,NEW.batch_id) r
    CROSS JOIN LATERAL public.so_mutation_targets(TG_TABLE_NAME,jsonb_build_object('seller_id',s,'order_item_id',r.i,'batch_id',r.b),'{}') x
   WHERE r.i IS NOT NULL AND x.root_table='purchase_orders')) ORDER BY id FOR UPDATE;
 RETURN NULL;
END $$;
-- 2. 문장에서 고정한 열이 바뀐 줄의 옛 대상과 새 대상을 모두 모아 root마다 한 번 올린다. root는 1에서 이미 잠겼다.
CREATE FUNCTION public.so_mutation_propagate_rows() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    SET jit TO off
    AS $$
DECLARE cols text[]:=string_to_array(TG_ARGV[0],','); sellers uuid[]; items uuid[]; batches uuid[]; q record; BEGIN
 IF TG_OP='INSERT' THEN SELECT array_agg(seller_id),array_agg(order_item_id),array_agg(batch_id) INTO sellers,items,batches FROM new_rows;
 ELSIF TG_OP='DELETE' THEN SELECT array_agg(seller_id),array_agg(order_item_id),array_agg(batch_id) INTO sellers,items,batches FROM old_rows;
 ELSE
  -- id를 바꾼 줄은 짝이 없으므로 옛 줄과 새 줄을 저마다 바뀐 것으로 센다.
  SELECT array_agg(v.s),array_agg(v.i),array_agg(v.b) INTO sellers,items,batches FROM old_rows o FULL JOIN new_rows n ON n.id=o.id
   CROSS JOIN LATERAL (VALUES(coalesce(n.seller_id,o.seller_id),o.order_item_id,o.batch_id),(coalesce(n.seller_id,o.seller_id),n.order_item_id,n.batch_id)) v(s,i,b)
  WHERE v.i IS NOT NULL AND EXISTS(SELECT 1 FROM unnest(cols) c WHERE to_jsonb(o)->c IS DISTINCT FROM to_jsonb(n)->c);
 END IF;
 IF items IS NULL THEN RETURN NULL; END IF;
 SELECT array_agg(s) FILTER (WHERE t='order_items') item_sellers,array_agg(i) FILTER (WHERE t='order_items') items,
   array_agg(s) FILTER (WHERE t='purchase_orders') batch_sellers,array_agg(i) FILTER (WHERE t='purchase_orders') batches,
   bool_or(t NOT IN ('order_items','purchase_orders')) other INTO q
  FROM (SELECT DISTINCT r.s,x.root_table t,x.root_id i FROM (SELECT DISTINCT * FROM unnest(sellers,items,batches) u(s,i,b)) r
   CROSS JOIN LATERAL public.so_mutation_targets(TG_TABLE_NAME,jsonb_build_object('seller_id',r.s,'order_item_id',r.i,'batch_id',r.b),cols) x WHERE x.root_id IS NOT NULL) d;
 IF q.other THEN RAISE EXCEPTION '문장마다 올리는 표의 root는 상품주문과 차수뿐' USING ERRCODE='23514'; END IF;
 UPDATE public.order_items p SET mutation_revision=public.so_mutation_next(p.mutation_revision) FROM unnest(q.item_sellers,q.items) u(s,i) WHERE p.seller_id=u.s AND p.id=u.i;
 UPDATE public.purchase_orders p SET mutation_revision=public.so_mutation_next(p.mutation_revision) FROM unnest(q.batch_sellers,q.batches) u(s,i) WHERE p.seller_id=u.s AND p.id=u.i;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_mutation_lock_rows(),public.so_mutation_propagate_rows() FROM PUBLIC;
-- 3. 옮기기에 걸리는 두 표만 문장마다로 바꾼다. 나머지 표는 행마다 도는 so_mutation_propagate 그대로다.
DO $do$ DECLARE t text; k text; BEGIN
 FOREACH t IN ARRAY ARRAY['po_lines','po_assignments'] LOOP
  k:=CASE t WHEN 'po_lines' THEN 'batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot' ELSE 'order_item_id,fulfillment_id,batch_id,line_id' END;
  EXECUTE format('DROP TRIGGER z_mutation_propagate ON public.%I',t);
  EXECUTE format('CREATE TRIGGER z_mutation_lock AFTER INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.so_mutation_lock_rows(%L)',t,k);
  EXECUTE format('CREATE TRIGGER z_mutation_propagate_insert AFTER INSERT ON public.%I REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows(%L)',t,k);
  EXECUTE format('CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.%I REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows(%L)',t,k);
  EXECUTE format('CREATE TRIGGER z_mutation_propagate_delete AFTER DELETE ON public.%I REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.so_mutation_propagate_rows(%L)',t,k);
 END LOOP;
END $do$;
-- 4. 상품주문과 차수는 행마다 돌되, 고정한 열이 바뀌지 않은 UPDATE(판만 올린 것)에서는 함수를 부르지 않는다. 함수가 바로 돌아가던 것을 앞에서 거른다.
--    조건은 열마다 OR로 쓴다. ROW끼리 견주면 pg_dump로 복원한 뒤 괄호가 달라져 schema 대조가 어긋난다.
DROP TRIGGER z_mutation_propagate ON public.order_items;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');
CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.order_items FOR EACH ROW WHEN (OLD.order_id IS DISTINCT FROM NEW.order_id OR OLD.sales_source_id IS DISTINCT FROM NEW.sales_source_id OR OLD.listing_id IS DISTINCT FROM NEW.listing_id OR OLD.sale_option_id IS DISTINCT FROM NEW.sale_option_id OR OLD.mapping_rule_id IS DISTINCT FROM NEW.mapping_rule_id OR OLD.quantity IS DISTINCT FROM NEW.quantity OR OLD.name_snapshot IS DISTINCT FROM NEW.name_snapshot OR OLD.option_snapshot IS DISTINCT FROM NEW.option_snapshot OR OLD.external_status_raw IS DISTINCT FROM NEW.external_status_raw OR OLD.external_order_type IS DISTINCT FROM NEW.external_order_type OR OLD.dispatch_due_at IS DISTINCT FROM NEW.dispatch_due_at OR OLD.gross_line_krw IS DISTINCT FROM NEW.gross_line_krw OR OLD.discount_line_krw IS DISTINCT FROM NEW.discount_line_krw OR OLD.price_basis IS DISTINCT FROM NEW.price_basis OR OLD.cost_version_id IS DISTINCT FROM NEW.cost_version_id OR OLD.cancel_confirmed_at IS DISTINCT FROM NEW.cancel_confirmed_at OR OLD.return_confirmed_at IS DISTINCT FROM NEW.return_confirmed_at)
 EXECUTE FUNCTION public.so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');
DROP TRIGGER z_mutation_propagate ON public.purchase_orders;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');
CREATE TRIGGER z_mutation_propagate_update AFTER UPDATE ON public.purchase_orders FOR EACH ROW WHEN (OLD.supplier_id IS DISTINCT FROM NEW.supplier_id OR OLD.scheduled_at IS DISTINCT FROM NEW.scheduled_at OR OLD.channel_snapshot IS DISTINCT FROM NEW.channel_snapshot OR OLD.mode_snapshot IS DISTINCT FROM NEW.mode_snapshot OR OLD.template_revision IS DISTINCT FROM NEW.template_revision OR OLD.frozen_at IS DISTINCT FROM NEW.frozen_at OR OLD.completed_at IS DISTINCT FROM NEW.completed_at OR OLD.confirmation_due_at IS DISTINCT FROM NEW.confirmation_due_at OR OLD.locked_at IS DISTINCT FROM NEW.locked_at OR OLD.expires_at IS DISTINCT FROM NEW.expires_at OR OLD.state IS DISTINCT FROM NEW.state OR OLD.delivered_at IS DISTINCT FROM NEW.delivered_at OR OLD.delivery_evidence_event_id IS DISTINCT FROM NEW.delivery_evidence_event_id OR OLD.delivery_attempt_id IS DISTINCT FROM NEW.delivery_attempt_id OR OLD.confirmed_at IS DISTINCT FROM NEW.confirmed_at)
 EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 표를 앱이 쓰는 순서로 먼저 모두 잠근다(상품주문, 차수, 줄, 배정). 아래에서 하나씩 잠그면 순서가 거꾸로라 저장과 교착이 날 수 있다.
LOCK TABLE public.order_items,public.purchase_orders,public.po_lines,public.po_assignments IN ACCESS EXCLUSIVE MODE;
-- 저장된 자료가 달라지지 않으므로 언제나 되돌린다. 이미 오른 판은 그대로 둔다.
DO $do$ DECLARE t text; k text; BEGIN
 FOREACH t IN ARRAY ARRAY['po_lines','po_assignments'] LOOP
  k:=CASE t WHEN 'po_lines' THEN 'batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot' ELSE 'order_item_id,fulfillment_id,batch_id,line_id' END;
  EXECUTE format('DROP TRIGGER z_mutation_lock ON public.%I',t);
  EXECUTE format('DROP TRIGGER z_mutation_propagate_insert ON public.%I',t);
  EXECUTE format('DROP TRIGGER z_mutation_propagate_update ON public.%I',t);
  EXECUTE format('DROP TRIGGER z_mutation_propagate_delete ON public.%I',t);
  EXECUTE format('CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate(%L)',t,k);
 END LOOP;
END $do$;
DROP TRIGGER z_mutation_propagate_update ON public.order_items;
DROP TRIGGER z_mutation_propagate ON public.order_items;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.order_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');
DROP TRIGGER z_mutation_propagate_update ON public.purchase_orders;
DROP TRIGGER z_mutation_propagate ON public.purchase_orders;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');
DROP FUNCTION public.so_mutation_propagate_rows();
DROP FUNCTION public.so_mutation_lock_rows();
