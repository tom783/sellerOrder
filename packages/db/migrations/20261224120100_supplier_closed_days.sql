-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-184 2/6: 쉬는 날, 공급처마다 쓰는 값을 고르는 view 둘, 주인과 정한 사람의 guard, 내 사업장의 변경 번호. 의미는 DB.md §27.2, 보존과 되돌리기는 §27.10.

-- 1. 쉬는 날. 한 행이 규칙 하나다. 고칠 때는 옛 행을 끝내고 새 행을 넣는다. week_ordinal의 -1은 마지막, weekday는 월=1~일=7이다.
CREATE TABLE public.supplier_closed_days (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 name text, scope text NOT NULL, set_by text NOT NULL DEFAULT 'seller', day_rule text NOT NULL,
 month_day smallint, week_ordinal smallint, weekday smallint, starts_on date, ends_on date,
 retired_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,id,scope),
 CONSTRAINT supplier_closed_days_scope CHECK (scope IN ('workplace','all_suppliers','suppliers')),
 CONSTRAINT supplier_closed_days_set_by CHECK (set_by='seller' OR (set_by='counterparty' AND scope='suppliers' AND name IS NULL)),
 CONSTRAINT supplier_closed_days_name CHECK (name=btrim(name) AND length(name) BETWEEN 1 AND 40),
 CONSTRAINT supplier_closed_days_retired CHECK (isfinite(retired_at)),
 CONSTRAINT supplier_closed_days_rule CHECK (CASE day_rule
  WHEN 'month_day' THEN month_day IS NOT NULL AND month_day BETWEEN 1 AND 31 AND num_nonnulls(week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_last_day' THEN num_nonnulls(month_day,week_ordinal,weekday,starts_on,ends_on)=0
  WHEN 'month_weekday' THEN num_nonnulls(week_ordinal,weekday)=2 AND week_ordinal IN (1,2,3,4,-1) AND weekday BETWEEN 1 AND 7 AND num_nonnulls(month_day,starts_on,ends_on)=0
  WHEN 'dates' THEN num_nonnulls(starts_on,ends_on)=2 AND isfinite(starts_on) AND isfinite(ends_on) AND ends_on>=starts_on AND num_nonnulls(month_day,week_ordinal,weekday)=0
  ELSE false END));
CREATE INDEX supplier_closed_days_active ON public.supplier_closed_days(seller_id) WHERE retired_at IS NULL;
-- "고른 공급처"만 대상 행을 가진다. 상수 열을 FK에 넣어 다른 범위의 대상 행을 막는다. 한 공급처만 뺄 때는 대상 행을 끝낸다.
CREATE TABLE public.supplier_closed_day_targets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 closed_day_id uuid NOT NULL, supplier_id uuid NOT NULL, scope text NOT NULL DEFAULT 'suppliers',
 retired_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,id),
 CONSTRAINT supplier_closed_day_targets_scope CHECK (scope='suppliers'),
 CONSTRAINT supplier_closed_day_targets_retired CHECK (isfinite(retired_at)),
 CONSTRAINT supplier_closed_day_targets_day FOREIGN KEY(seller_id,closed_day_id,scope) REFERENCES public.supplier_closed_days(seller_id,id,scope) ON DELETE RESTRICT,
 CONSTRAINT supplier_closed_day_targets_supplier FOREIGN KEY(seller_id,supplier_id) REFERENCES public.suppliers(seller_id,id) ON DELETE RESTRICT);
CREATE UNIQUE INDEX supplier_closed_day_targets_once ON public.supplier_closed_day_targets(seller_id,closed_day_id,supplier_id) WHERE retired_at IS NULL;
CREATE INDEX supplier_closed_day_targets_by_day ON public.supplier_closed_day_targets(seller_id,closed_day_id);
CREATE INDEX supplier_closed_day_targets_by_supplier ON public.supplier_closed_day_targets(seller_id,supplier_id);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['supplier_closed_days','supplier_closed_day_targets'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY migration_owner ON public.%I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('CREATE POLICY tenant_scope ON public.%I TO sellerorder_app USING(seller_id=public.so_seller_id()) WITH CHECK(seller_id=public.so_seller_id())',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t);
END LOOP; END $$;
GRANT SELECT,INSERT,UPDATE ON public.supplier_closed_days TO sellerorder_app;
GRANT SELECT,INSERT,UPDATE(retired_at) ON public.supplier_closed_day_targets TO sellerorder_app;

-- 2. 어느 값을 쓰는지는 이 view 한 곳이다. 시각과 쉬는 날이 같은 source를 따르므로 섞이지 않는다. 부르는 사람의 권한으로 읽는다.
CREATE VIEW public.supplier_dispatch_sources WITH (security_invoker=true) AS
 SELECT s.seller_id,s.id AS supplier_id,CASE WHEN s.kind='self' THEN 'workplace' ELSE coalesce(h.set_by,'seller') END AS source,CASE WHEN s.kind='self' THEN w.id ELSE h.id END AS schedule_id
 FROM public.suppliers s LEFT JOIN public.product_schedules h ON h.seller_id=s.seller_id AND h.supplier_id=s.id LEFT JOIN public.product_schedules w ON w.seller_id=s.seller_id AND w.workplace;
CREATE VIEW public.supplier_dispatch_closed_days WITH (security_invoker=true) AS
 SELECT d.seller_id,d.supplier_id,c.id AS closed_day_id FROM public.supplier_dispatch_sources d JOIN public.supplier_closed_days c ON c.seller_id=d.seller_id AND c.retired_at IS NULL AND CASE c.scope
  WHEN 'workplace' THEN d.source='workplace' WHEN 'all_suppliers' THEN d.source='seller'
  ELSE d.source=c.set_by AND EXISTS(SELECT 1 FROM public.supplier_closed_day_targets t WHERE t.seller_id=c.seller_id AND t.closed_day_id=c.id AND t.supplier_id=d.supplier_id AND t.retired_at IS NULL) END;
REVOKE ALL ON public.supplier_dispatch_sources,public.supplier_dispatch_closed_days FROM PUBLIC;
GRANT SELECT ON public.supplier_dispatch_sources,public.supplier_dispatch_closed_days TO sellerorder_app;

-- 3. 주인과 정한 사람. 받아 둔 값(counterparty)은 소유자의 함수만 쓴다. 주인과 끝난 행은 바꾸지 않는다.
-- SECURITY DEFINER가 아니다. 부른 역할이 소유자인지 봐야 한다.
CREATE FUNCTION public.so_dispatch_owner_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END; n jsonb:=to_jsonb(NEW); k text; c public.supplier_closed_days; copied boolean; src text; BEGIN
 IF TG_OP='UPDATE' THEN
  FOREACH k IN ARRAY ARRAY['product_id','supplier_id','workplace','schedule_id','closed_day_id','scope'] LOOP
   IF o->k IS DISTINCT FROM n->k THEN RAISE EXCEPTION '일정과 쉬는 날의 주인 변경 금지' USING ERRCODE='23514'; END IF; END LOOP;
  IF o->>'retired_at' IS NOT NULL AND o IS DISTINCT FROM n THEN RAISE EXCEPTION '끝난 발주 시각과 쉬는 날은 고치지 않음' USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_TABLE_NAME='product_schedules' THEN
  copied:=NEW.set_by='counterparty' OR coalesce(o->>'set_by'='counterparty',false);
  IF TG_OP='INSERT' AND NEW.supplier_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id AND kind='self') THEN RAISE EXCEPTION '자체 출고는 내 발주 시각을 씀' USING ERRCODE='23514'; END IF;
  IF NEW.workplace THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
 ELSIF TG_TABLE_NAME='schedule_slots' THEN
  -- 달력을 먼저 잡고 일정 행을 잡는다. 거꾸로면 번호를 올리는 쪽과 교착이 난다. 주인은 바뀌지 않으므로 먼저 읽어도 된다.
  IF EXISTS(SELECT 1 FROM public.product_schedules WHERE seller_id=NEW.seller_id AND id=NEW.schedule_id AND workplace) THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
  SELECT h.set_by='counterparty' INTO copied FROM public.product_schedules h WHERE h.seller_id=NEW.seller_id AND h.id=NEW.schedule_id FOR SHARE;
 ELSIF TG_TABLE_NAME='supplier_closed_days' THEN
  copied:=NEW.set_by='counterparty' OR coalesce(o->>'set_by'='counterparty',false);
  IF NEW.scope<>'suppliers' THEN PERFORM public.so_lock_dispatch_calendar(true); END IF;
 ELSE
  -- 쉬는 날을 끝내는 쪽이 먼저면 기다렸다가 거부한다. 더하는 쪽이 먼저면 끝내는 쪽이 기다린다.
  SELECT * INTO c FROM public.supplier_closed_days WHERE seller_id=NEW.seller_id AND id=NEW.closed_day_id FOR SHARE; copied:=c.set_by='counterparty';
  IF TG_OP='INSERT' AND c.id IS NOT NULL THEN
   IF c.retired_at IS NOT NULL THEN RAISE EXCEPTION '끝난 쉬는 날에 공급처를 더하지 않음' USING ERRCODE='23514'; END IF;
   SELECT d.source INTO src FROM public.supplier_dispatch_sources d WHERE d.seller_id=NEW.seller_id AND d.supplier_id=NEW.supplier_id;
   IF src<>c.set_by THEN RAISE EXCEPTION '그 공급처가 쓰는 값이 아닌 쉬는 날' USING ERRCODE='23514'; END IF;
   IF copied AND EXISTS(SELECT 1 FROM public.supplier_closed_day_targets WHERE seller_id=c.seller_id AND closed_day_id=c.id) THEN RAISE EXCEPTION '받아 둔 쉬는 날의 공급처는 하나' USING ERRCODE='23514'; END IF;
  END IF;
 END IF;
 IF copied AND current_user<>'sellerorder_owner' THEN RAISE EXCEPTION '공급처가 등록한 발주 시각과 쉬는 날은 고칠 수 없음' USING ERRCODE='42501'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_dispatch_owner_guard() FROM PUBLIC;

-- commit 때 본다. 등록한 값(내 사업장, 받아 둔 것)에는 켜진 줄이 하나는 있고, 공급처의 일정과 남은 쉬는 날을 정한 사람이 같다.
-- 줄과 일정, 대상 행은 앞서 도는 trigger가 달력이나 공급처를 잠그므로 두 세션이 서로의 변경을 못 보고 함께 통과하지 않는다.
CREATE FUNCTION public.so_dispatch_registered_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE j jsonb:=to_jsonb(NEW); h public.product_schedules; sups uuid[]:='{}'; BEGIN
 IF TG_TABLE_NAME='supplier_closed_day_targets' THEN sups:=ARRAY[NEW.supplier_id];
 ELSIF TG_TABLE_NAME='supplier_closed_days' AND j->>'scope'='suppliers' THEN
  SELECT coalesce(array_agg(t.supplier_id),'{}') INTO sups FROM public.supplier_closed_day_targets t WHERE t.seller_id=NEW.seller_id AND t.closed_day_id=NEW.id AND t.retired_at IS NULL;
 ELSE
  SELECT * INTO h FROM public.product_schedules x WHERE x.seller_id=NEW.seller_id AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN x.id=(j->>'schedule_id')::uuid WHEN 'supplier_closed_days' THEN x.workplace ELSE x.id=NEW.id END;
  IF (h.id IS NULL OR h.workplace OR h.set_by='counterparty') AND NOT EXISTS(SELECT 1 FROM public.schedule_slots q WHERE q.seller_id=h.seller_id AND q.schedule_id=h.id AND q.enabled AND q.retired_at IS NULL) THEN
   RAISE EXCEPTION '등록한 발주 시각은 하나는 켜져 있어야 함' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='product_schedules' AND h.supplier_id IS NOT NULL THEN sups:=ARRAY[h.supplier_id]; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.supplier_closed_day_targets t JOIN public.supplier_closed_days c ON c.seller_id=t.seller_id AND c.id=t.closed_day_id AND c.retired_at IS NULL
   LEFT JOIN public.product_schedules p ON p.seller_id=t.seller_id AND p.supplier_id=t.supplier_id
   WHERE t.seller_id=NEW.seller_id AND t.supplier_id=ANY(sups) AND t.retired_at IS NULL AND c.set_by<>coalesce(p.set_by,'seller')) THEN RAISE EXCEPTION '발주 시각과 쉬는 날을 정한 사람이 다름' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_dispatch_registered_guard() FROM PUBLIC;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['product_schedules','schedule_slots','supplier_closed_days','supplier_closed_day_targets'] LOOP
 EXECUTE format('CREATE TRIGGER a_dispatch_owner BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_owner_guard()',t); END LOOP; END $$;
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE ON public.product_schedules DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT OR UPDATE ON public.schedule_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT ON public.supplier_closed_days DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.scope='workplace') EXECUTE FUNCTION public.so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered_set_by AFTER UPDATE ON public.supplier_closed_days DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.set_by<>OLD.set_by) EXECUTE FUNCTION public.so_dispatch_registered_guard();
CREATE CONSTRAINT TRIGGER dispatch_registered AFTER INSERT ON public.supplier_closed_day_targets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_dispatch_registered_guard();

-- 4. 내 사업장의 변경 번호. 연결된 상대에게 보내는 값(시각, 쉬는 날)이 바뀔 때마다 오른다. 이름은 보내지 않으므로 오르지 않는다.
CREATE FUNCTION public.so_workplace_revision() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE o jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD)-'name'-'updated_at' END; n jsonb:=to_jsonb(NEW)-'name'-'updated_at'; BEGIN
 IF o IS DISTINCT FROM n THEN UPDATE public.product_schedules SET revision=revision+1 WHERE seller_id=NEW.seller_id AND workplace AND CASE TG_TABLE_NAME WHEN 'schedule_slots' THEN id=(n->>'schedule_id')::uuid ELSE n->>'scope'='workplace' END; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_workplace_revision() FROM PUBLIC;
CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON public.schedule_slots FOR EACH ROW EXECUTE FUNCTION public.so_workplace_revision();
CREATE TRIGGER workplace_revision AFTER INSERT OR UPDATE ON public.supplier_closed_days FOR EACH ROW EXECUTE FUNCTION public.so_workplace_revision();

-- 5. 일정, 줄, 쉬는 날을 바꾸면 그 값을 쓰는 공급처의 판이 오른다. 직전 본문에 공급처를 더한 것이다.
CREATE OR REPLACE FUNCTION public.so_mutation_targets(t text, j jsonb, cols text[]) RETURNS TABLE(root_table text, root_id uuid)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=(j->>'seller_id')::uuid; rid uuid:=(j->>'id')::uuid;
 opts uuid[]:='{}'; prods uuid[]:='{}'; listings uuid[]:='{}'; items uuid[]:='{}'; batches uuid[]:='{}'; sup uuid[]:='{}'; conn uuid[]:='{}'; sconn uuid[]:='{}'; settings uuid[]:='{}';
BEGIN
 CASE t
 WHEN 'schedule_settings' THEN settings:=ARRAY[rid];
 WHEN 'schedule_default_slots' THEN settings:=ARRAY[(j->>'settings_id')::uuid];
 WHEN 'channel_connections' THEN conn:=ARRAY[rid];
 WHEN 'connection_operations','connection_collection_settings' THEN conn:=ARRAY[(j->>'connection_id')::uuid];
 WHEN 'supplier_connections' THEN sconn:=ARRAY[rid]; sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'suppliers' THEN sup:=ARRAY[rid];
 WHEN 'supplier_contacts' THEN sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'credential_secrets' THEN conn:=array_remove(ARRAY[(j->>'connection_id')::uuid],NULL); SELECT coalesce(array_agg(id),'{}'),coalesce(array_agg(supplier_id),'{}') INTO sconn,sup FROM supplier_connections WHERE seller_id=s AND id=(j->>'supplier_connection_id')::uuid;
 WHEN 'sales_sources' THEN SELECT coalesce(array_agg(id),'{}') INTO conn FROM channel_connections WHERE seller_id=s AND sales_source_id=rid;
 WHEN 'products' THEN
   prods:=ARRAY[rid];
   SELECT coalesce(array_agg(id),'{}') INTO opts FROM sale_options o WHERE o.seller_id=s AND o.product_id=rid AND o.retired_at IS NULL AND
    (('default_supplier_id'=ANY(cols) AND o.supplier_override_id IS NULL) OR ('default_schedule_id'=ANY(cols) AND o.schedule_override_id IS NULL) OR 'retired_at'=ANY(cols));
 WHEN 'sale_options' THEN opts:=ARRAY[rid]; prods:=ARRAY[(j->>'product_id')::uuid];
 WHEN 'option_components','option_cost_versions','sale_option_supplier_items' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid];
 WHEN 'skus' THEN SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM option_components WHERE seller_id=s AND sku_id=rid;
 WHEN 'sales_listings' THEN listings:=ARRAY[rid]; SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM mapping_rules WHERE seller_id=s AND listing_id=rid AND retired_at IS NULL;
 WHEN 'mapping_rules' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid]; listings:=ARRAY[(j->>'listing_id')::uuid];
 WHEN 'product_schedules','schedule_slots' THEN
   SELECT coalesce(array_agg(o.id),'{}') INTO opts FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id
   WHERE o.seller_id=s AND o.retired_at IS NULL AND coalesce(o.schedule_override_id,p.default_schedule_id)=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
   SELECT coalesce(array_agg(product_id),'{}') INTO prods FROM product_schedules WHERE seller_id=s AND id=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
   SELECT coalesce(array_agg(x.id),'{}') INTO sup FROM product_schedules h JOIN suppliers x ON x.seller_id=h.seller_id AND (x.id=h.supplier_id OR (h.workplace AND x.kind='self')) WHERE h.seller_id=s AND h.id=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
 WHEN 'supplier_closed_days' THEN
   IF j->>'scope'='suppliers' THEN SELECT coalesce(array_agg(supplier_id),'{}') INTO sup FROM supplier_closed_day_targets WHERE seller_id=s AND closed_day_id=rid AND retired_at IS NULL;
   ELSE SELECT coalesce(array_agg(supplier_id),'{}') INTO sup FROM supplier_dispatch_sources WHERE seller_id=s AND source=CASE j->>'scope' WHEN 'workplace' THEN 'workplace' ELSE 'seller' END; END IF;
 WHEN 'supplier_closed_day_targets' THEN sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'order_items' THEN items:=ARRAY[rid];
 WHEN 'orders' THEN SELECT coalesce(array_agg(id),'{}') INTO items FROM order_items WHERE seller_id=s AND order_id=rid;
 WHEN 'order_recipients','fulfillment_runs','claims','tracking_reservations' THEN items:=ARRAY[(j->>'order_item_id')::uuid];
 WHEN 'shipments' THEN SELECT ARRAY[order_item_id] INTO items FROM fulfillment_runs WHERE seller_id=s AND id=(j->>'fulfillment_id')::uuid;
 WHEN 'purchase_orders' THEN
   batches:=ARRAY[rid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM po_lines WHERE seller_id=s AND batch_id=rid;
 WHEN 'po_lines','po_assignments','po_exclusions' THEN items:=ARRAY[(j->>'order_item_id')::uuid]; batches:=ARRAY[(j->>'batch_id')::uuid];
 WHEN 'delivery_attempts' THEN batches:=ARRAY[(j->>'batch_id')::uuid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 WHEN 'supplier_replies' THEN
   SELECT coalesce(array_agg(order_item_id),'{}'),coalesce(array_agg(batch_id),'{}') INTO items,batches FROM po_lines WHERE seller_id=s AND id=(j->>'line_id')::uuid;
   SELECT items||coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 ELSE RAISE EXCEPTION '미등록 revision source %',t USING ERRCODE='23514';
 END CASE;
 RETURN QUERY WITH os AS (SELECT o.id,o.product_id FROM sale_options o WHERE o.seller_id=s AND o.id=ANY(opts)),
 ls AS (SELECT unnest(listings) id UNION SELECT m.listing_id FROM mapping_rules m WHERE m.seller_id=s AND m.sale_option_id=ANY(opts) AND m.retired_at IS NULL),
 bs AS (SELECT unnest(batches) id UNION SELECT l.batch_id FROM po_lines l WHERE l.seller_id=s AND l.order_item_id=ANY(items)
   UNION SELECT e.batch_id FROM po_exclusions e WHERE e.seller_id=s AND e.order_item_id=ANY(items))
 SELECT 'schedule_settings',unnest(settings) UNION SELECT 'channel_connections',unnest(conn)
 UNION SELECT 'supplier_connections',unnest(sconn) UNION SELECT 'suppliers',unnest(sup)
 UNION SELECT 'products',unnest(prods) UNION SELECT 'products',os.product_id FROM os
 UNION SELECT 'sale_options',unnest(opts) UNION SELECT 'sales_listings',ls.id FROM ls
 UNION SELECT 'order_items',unnest(items) UNION SELECT 'purchase_orders',bs.id FROM bs;
END $$;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON public.supplier_closed_days FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,scope,set_by,day_rule,month_day,week_ordinal,weekday,starts_on,ends_on,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE ON public.supplier_closed_day_targets FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('supplier_id,retired_at');

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.supplier_closed_days,public.supplier_closed_day_targets IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM public.supplier_closed_days) THEN RAISE EXCEPTION '되돌릴 수 없는 자료: 쉬는 날' USING ERRCODE='55000'; END IF; END $$;
CREATE OR REPLACE FUNCTION public.so_mutation_targets(t text, j jsonb, cols text[]) RETURNS TABLE(root_table text, root_id uuid)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=(j->>'seller_id')::uuid; rid uuid:=(j->>'id')::uuid;
 opts uuid[]:='{}'; prods uuid[]:='{}'; listings uuid[]:='{}'; items uuid[]:='{}'; batches uuid[]:='{}'; sup uuid[]:='{}'; conn uuid[]:='{}'; sconn uuid[]:='{}'; settings uuid[]:='{}';
BEGIN
 CASE t
 WHEN 'schedule_settings' THEN settings:=ARRAY[rid];
 WHEN 'schedule_default_slots' THEN settings:=ARRAY[(j->>'settings_id')::uuid];
 WHEN 'channel_connections' THEN conn:=ARRAY[rid];
 WHEN 'connection_operations','connection_collection_settings' THEN conn:=ARRAY[(j->>'connection_id')::uuid];
 WHEN 'supplier_connections' THEN sconn:=ARRAY[rid]; sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'suppliers' THEN sup:=ARRAY[rid];
 WHEN 'supplier_contacts' THEN sup:=ARRAY[(j->>'supplier_id')::uuid];
 WHEN 'credential_secrets' THEN conn:=array_remove(ARRAY[(j->>'connection_id')::uuid],NULL); SELECT coalesce(array_agg(id),'{}'),coalesce(array_agg(supplier_id),'{}') INTO sconn,sup FROM supplier_connections WHERE seller_id=s AND id=(j->>'supplier_connection_id')::uuid;
 WHEN 'sales_sources' THEN SELECT coalesce(array_agg(id),'{}') INTO conn FROM channel_connections WHERE seller_id=s AND sales_source_id=rid;
 WHEN 'products' THEN
   prods:=ARRAY[rid];
   SELECT coalesce(array_agg(id),'{}') INTO opts FROM sale_options o WHERE o.seller_id=s AND o.product_id=rid AND o.retired_at IS NULL AND
    (('default_supplier_id'=ANY(cols) AND o.supplier_override_id IS NULL) OR ('default_schedule_id'=ANY(cols) AND o.schedule_override_id IS NULL) OR 'retired_at'=ANY(cols));
 WHEN 'sale_options' THEN opts:=ARRAY[rid]; prods:=ARRAY[(j->>'product_id')::uuid];
 WHEN 'option_components','option_cost_versions','sale_option_supplier_items' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid];
 WHEN 'skus' THEN SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM option_components WHERE seller_id=s AND sku_id=rid;
 WHEN 'sales_listings' THEN listings:=ARRAY[rid]; SELECT coalesce(array_agg(sale_option_id),'{}') INTO opts FROM mapping_rules WHERE seller_id=s AND listing_id=rid AND retired_at IS NULL;
 WHEN 'mapping_rules' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid]; listings:=ARRAY[(j->>'listing_id')::uuid];
 WHEN 'product_schedules','schedule_slots' THEN
   SELECT coalesce(array_agg(o.id),'{}') INTO opts FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id
   WHERE o.seller_id=s AND o.retired_at IS NULL AND coalesce(o.schedule_override_id,p.default_schedule_id)=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
   SELECT coalesce(array_agg(product_id),'{}') INTO prods FROM product_schedules WHERE seller_id=s AND id=CASE WHEN t='product_schedules' THEN rid ELSE (j->>'schedule_id')::uuid END;
 WHEN 'order_items' THEN items:=ARRAY[rid];
 WHEN 'orders' THEN SELECT coalesce(array_agg(id),'{}') INTO items FROM order_items WHERE seller_id=s AND order_id=rid;
 WHEN 'order_recipients','fulfillment_runs','claims','tracking_reservations' THEN items:=ARRAY[(j->>'order_item_id')::uuid];
 WHEN 'shipments' THEN SELECT ARRAY[order_item_id] INTO items FROM fulfillment_runs WHERE seller_id=s AND id=(j->>'fulfillment_id')::uuid;
 WHEN 'purchase_orders' THEN
   batches:=ARRAY[rid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM po_lines WHERE seller_id=s AND batch_id=rid;
 WHEN 'po_lines','po_assignments','po_exclusions' THEN items:=ARRAY[(j->>'order_item_id')::uuid]; batches:=ARRAY[(j->>'batch_id')::uuid];
 WHEN 'delivery_attempts' THEN batches:=ARRAY[(j->>'batch_id')::uuid]; SELECT coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 WHEN 'supplier_replies' THEN
   SELECT coalesce(array_agg(order_item_id),'{}'),coalesce(array_agg(batch_id),'{}') INTO items,batches FROM po_lines WHERE seller_id=s AND id=(j->>'line_id')::uuid;
   SELECT items||coalesce(array_agg(order_item_id),'{}') INTO items FROM claims WHERE seller_id=s AND id=(j->>'claim_id')::uuid;
 ELSE RAISE EXCEPTION '미등록 revision source %',t USING ERRCODE='23514';
 END CASE;
 RETURN QUERY WITH os AS (SELECT o.id,o.product_id FROM sale_options o WHERE o.seller_id=s AND o.id=ANY(opts)),
 ls AS (SELECT unnest(listings) id UNION SELECT m.listing_id FROM mapping_rules m WHERE m.seller_id=s AND m.sale_option_id=ANY(opts) AND m.retired_at IS NULL),
 bs AS (SELECT unnest(batches) id UNION SELECT l.batch_id FROM po_lines l WHERE l.seller_id=s AND l.order_item_id=ANY(items)
   UNION SELECT e.batch_id FROM po_exclusions e WHERE e.seller_id=s AND e.order_item_id=ANY(items))
 SELECT 'schedule_settings',unnest(settings) UNION SELECT 'channel_connections',unnest(conn)
 UNION SELECT 'supplier_connections',unnest(sconn) UNION SELECT 'suppliers',unnest(sup)
 UNION SELECT 'products',unnest(prods) UNION SELECT 'products',os.product_id FROM os
 UNION SELECT 'sale_options',unnest(opts) UNION SELECT 'sales_listings',ls.id FROM ls
 UNION SELECT 'order_items',unnest(items) UNION SELECT 'purchase_orders',bs.id FROM bs;
END $$;
DROP TRIGGER workplace_revision ON public.schedule_slots;
DROP TRIGGER dispatch_registered ON public.product_schedules;
DROP TRIGGER dispatch_registered ON public.schedule_slots;
DROP TRIGGER a_dispatch_owner ON public.product_schedules;
DROP TRIGGER a_dispatch_owner ON public.schedule_slots;
DROP VIEW public.supplier_dispatch_closed_days;
DROP VIEW public.supplier_dispatch_sources;
DROP TABLE public.supplier_closed_day_targets;
DROP TABLE public.supplier_closed_days;
DROP FUNCTION public.so_workplace_revision();
DROP FUNCTION public.so_dispatch_registered_guard();
DROP FUNCTION public.so_dispatch_owner_guard();
