-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- supplier-template/v1: SQL 전에 고정한 T277-46-template-codec-v1.md의 닫힌 표현.
CREATE FUNCTION public.so_template_nonblank(p text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT coalesce(p ~ '[^[:space:]]',false) $$;
CREATE FUNCTION public.so_template_keys(p jsonb, names text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_typeof(p)='object' AND (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(CASE WHEN jsonb_typeof(p)='object' THEN p ELSE '{}'::jsonb END) k)
  =(SELECT array_agg(n ORDER BY n) FROM unnest(names) n)
$$;
CREATE FUNCTION public.so_template_number(p jsonb, low numeric, high numeric DEFAULT NULL, whole boolean DEFAULT false) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$ DECLARE n numeric; BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
 n:=(p#>>'{}')::numeric;
 RETURN n>=low AND (high IS NULL OR n<=high) AND (NOT whole OR trunc(n)=n);
END $$;
CREATE FUNCTION public.so_template_color(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT p='null'::jsonb OR (jsonb_typeof(p)='string' AND (p#>>'{}') ~ '^[0-9A-F]{8}$')
$$;
CREATE FUNCTION public.so_template_style_valid(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE f jsonb; v jsonb; b jsonb; a jsonb; side jsonb; k text; BEGIN
 IF NOT coalesce(public.so_template_keys(p,ARRAY['font','fill','border','alignment']),false) THEN RETURN false; END IF;
 f:=p->'font'; v:=p->'fill'; b:=p->'border'; a:=p->'alignment';
 IF NOT coalesce(public.so_template_keys(f,ARRAY['name','size_pt','bold','italic','strike','underline','color_argb']),false)
 OR jsonb_typeof(f->'name') IS DISTINCT FROM 'string' OR NOT public.so_template_nonblank(f->>'name')
 OR (f->>'name') ~ '[[:cntrl:]<>/\\:]' OR NOT public.so_template_number(f->'size_pt',0) OR (f->>'size_pt')::numeric=0
 OR jsonb_typeof(f->'underline') IS DISTINCT FROM 'string' OR (f->>'underline') NOT IN ('none','single','double','singleAccounting','doubleAccounting')
 OR NOT coalesce(public.so_template_color(f->'color_argb'),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['bold','italic','strike'] LOOP IF jsonb_typeof(f->k) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF; END LOOP;
 IF NOT coalesce(public.so_template_keys(v,ARRAY['pattern','foreground_argb','background_argb']),false)
 OR jsonb_typeof(v->'pattern') IS DISTINCT FROM 'string'
 OR (v->>'pattern') NOT IN ('none','solid','mediumGray','darkGray','lightGray','darkHorizontal','darkVertical','darkDown','darkUp','darkGrid','darkTrellis','lightHorizontal','lightVertical','lightDown','lightUp','lightGrid','lightTrellis','gray125','gray0625')
 OR NOT coalesce(public.so_template_color(v->'foreground_argb') AND public.so_template_color(v->'background_argb'),false) THEN RETURN false; END IF;
 IF (v->>'pattern'='none' AND (v->'foreground_argb'<>'null'::jsonb OR v->'background_argb'<>'null'::jsonb))
 OR (v->>'pattern'='solid' AND (v->'foreground_argb'='null'::jsonb OR v->'background_argb'<>'null'::jsonb))
 OR (v->>'pattern' NOT IN ('none','solid') AND (v->'foreground_argb'='null'::jsonb OR v->'background_argb'='null'::jsonb)) THEN RETURN false; END IF;
 IF NOT coalesce(public.so_template_keys(b,ARRAY['left','right','top','bottom']),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['left','right','top','bottom'] LOOP
  side:=b->k;
  IF NOT coalesce(public.so_template_keys(side,ARRAY['line','color_argb']),false)
  OR jsonb_typeof(side->'line') IS DISTINCT FROM 'string'
  OR (side->>'line') NOT IN ('none','thin','medium','dashed','dotted','thick','double','hair','mediumDashed','dashDot','mediumDashDot','dashDotDot','mediumDashDotDot','slantDashDot')
  OR NOT coalesce(public.so_template_color(side->'color_argb'),false)
  OR (side->>'line'='none' AND side->'color_argb'<>'null'::jsonb) THEN RETURN false; END IF;
 END LOOP;
 IF NOT coalesce(public.so_template_keys(a,ARRAY['horizontal','vertical','wrap_text','shrink_to_fit','justify_last_line','indent','text_rotation','reading_order']),false)
 OR jsonb_typeof(a->'horizontal') IS DISTINCT FROM 'string' OR jsonb_typeof(a->'vertical') IS DISTINCT FROM 'string'
 OR (a->>'horizontal') NOT IN ('general','left','center','right','fill','justify','centerContinuous','distributed')
 OR (a->>'vertical') NOT IN ('top','center','bottom','justify','distributed')
 OR NOT public.so_template_number(a->'indent',0,4294967295,true)
 OR NOT public.so_template_number(a->'text_rotation',0,180,true) OR NOT public.so_template_number(a->'reading_order',0,2,true) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['wrap_text','shrink_to_fit','justify_last_line'] LOOP IF jsonb_typeof(a->k) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF; END LOOP;
 IF (a->>'indent')::numeric>0 AND (a->>'horizontal') NOT IN ('left','right','distributed') THEN RETURN false; END IF;
 RETURN true;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE FUNCTION public.so_template_codec_valid(v integer, layout jsonb, cols jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE c jsonb; pos bigint:=0; header_found boolean:=false; k text; binding text; BEGIN
 IF v IS DISTINCT FROM 1 OR NOT coalesce(public.so_template_keys(layout,ARRAY['header_height_pt','body_height_pt']),false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['header_height_pt','body_height_pt'] LOOP
  IF NOT public.so_template_number(layout->k,0) OR (layout->>k)::numeric=0 THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(cols) IS DISTINCT FROM 'array' OR jsonb_array_length(cols)=0 THEN RETURN false; END IF;
 FOR c IN SELECT value FROM jsonb_array_elements(cols) LOOP
  pos:=pos+1;
  IF NOT coalesce(public.so_template_keys(c,ARRAY['position','header','hidden','width_chars','style','binding','required','constant_value','date_display']),false)
  OR NOT public.so_template_number(c->'position',pos,pos,true) OR jsonb_typeof(c->'header') IS DISTINCT FROM 'string'
  OR jsonb_typeof(c->'hidden') IS DISTINCT FROM 'boolean' OR jsonb_typeof(c->'required') IS DISTINCT FROM 'boolean'
  OR NOT public.so_template_number(c->'width_chars',0) OR jsonb_typeof(c->'binding') IS DISTINCT FROM 'string'
  OR NOT coalesce(public.so_template_keys(c->'style',ARRAY['header','body']),false) THEN RETURN false; END IF;
  IF NOT public.so_template_style_valid(c->'style'->'header') OR NOT public.so_template_style_valid(c->'style'->'body') THEN RETURN false; END IF;
  header_found:=header_found OR public.so_template_nonblank(c->>'header'); binding:=c->>'binding';
  IF binding NOT IN ('recipient_name','recipient_phone','recipient_postal_code','recipient_address','delivery_memo','supplier_item_name','order_quantity','unit_quantity','order_item_number','purchase_order_date','constant','blank') THEN RETURN false; END IF;
  IF binding='blank' AND (c->>'required')::boolean THEN RETURN false; END IF;
  IF binding='constant' THEN
   IF jsonb_typeof(c->'constant_value') IS DISTINCT FROM 'string' OR NOT public.so_template_nonblank(c->>'constant_value') THEN RETURN false; END IF;
  ELSIF c->'constant_value'<>'null'::jsonb THEN RETURN false; END IF;
  IF binding='purchase_order_date' THEN
   IF jsonb_typeof(c->'date_display') IS DISTINCT FROM 'string' OR (c->>'date_display') NOT IN ('yyyy-MM-dd','yyyy.MM.dd','yyyyMMdd','yyyy/MM/dd') THEN RETURN false; END IF;
  ELSIF c->'date_display'<>'null'::jsonb THEN RETURN false; END IF;
 END LOOP;
 RETURN header_found;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE FUNCTION public.so_template_date_text(d date, f text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$ BEGIN
 IF d IS NULL OR NOT isfinite(d) THEN RAISE EXCEPTION '양식 날짜 원본 필요' USING ERRCODE='23514'; END IF;
 CASE f WHEN 'yyyy-MM-dd' THEN RETURN to_char(d,'YYYY-MM-DD'); WHEN 'yyyy.MM.dd' THEN RETURN to_char(d,'YYYY.MM.DD');
 WHEN 'yyyyMMdd' THEN RETURN to_char(d,'YYYYMMDD'); WHEN 'yyyy/MM/dd' THEN RETURN to_char(d,'YYYY/MM/DD');
 ELSE RAISE EXCEPTION '양식 날짜 형식판1 허용값 아님' USING ERRCODE='23514'; END CASE;
END $$;

CREATE TABLE public.supplier_template_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, supplier_id uuid NOT NULL,
 revision bigint NOT NULL CHECK(revision BETWEEN 1 AND 9007199254740991), previous_version_id uuid,
 rule_format_version integer NOT NULL, layout_spec jsonb NOT NULL, column_specs jsonb NOT NULL,
 created_by_user_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), publish_transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,supplier_id,id), UNIQUE(seller_id,supplier_id,revision), UNIQUE(seller_id,supplier_id,id,revision,rule_format_version),
 FOREIGN KEY(seller_id,supplier_id) REFERENCES public.suppliers(seller_id,id),
 FOREIGN KEY(seller_id,supplier_id,previous_version_id) REFERENCES public.supplier_template_versions(seller_id,supplier_id,id),
 FOREIGN KEY(created_by_user_id,seller_id) REFERENCES public.sellers(owner_user_id,id),
 CONSTRAINT supplier_template_codec_v1 CHECK(public.so_template_codec_valid(rule_format_version,layout_spec,column_specs))
);
ALTER TABLE public.suppliers ADD COLUMN current_template_version_id uuid;
ALTER TABLE public.suppliers ADD CONSTRAINT supplier_current_template FOREIGN KEY(seller_id,id,current_template_version_id)
 REFERENCES public.supplier_template_versions(seller_id,supplier_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX supplier_template_previous ON public.supplier_template_versions(seller_id,supplier_id,previous_version_id);
CREATE INDEX supplier_template_creator ON public.supplier_template_versions(created_by_user_id,seller_id);
CREATE INDEX supplier_current_template_fk ON public.suppliers(seller_id,id,current_template_version_id);

CREATE TABLE public.sale_option_supplier_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, sale_option_id uuid NOT NULL, supplier_id uuid NOT NULL,
 item_name text NOT NULL CHECK(public.so_template_nonblank(item_name)), confirmed_by_user_id uuid NOT NULL, confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,sale_option_id,supplier_id),
 FOREIGN KEY(seller_id,sale_option_id) REFERENCES public.sale_options(seller_id,id),
 FOREIGN KEY(seller_id,supplier_id) REFERENCES public.suppliers(seller_id,id),
 FOREIGN KEY(confirmed_by_user_id,seller_id) REFERENCES public.sellers(owner_user_id,id)
);
CREATE INDEX supplier_item_supplier ON public.sale_option_supplier_items(seller_id,supplier_id);
CREATE INDEX supplier_item_user ON public.sale_option_supplier_items(confirmed_by_user_id,seller_id);

CREATE TABLE public.batch_template_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, batch_id uuid NOT NULL, supplier_id uuid NOT NULL,
 batch_revision bigint NOT NULL CHECK(batch_revision BETWEEN 0 AND 9007199254740991), template_version_id uuid,
 template_revision bigint, rule_format_version integer, batch_date date NOT NULL CHECK(isfinite(batch_date)),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), generation_transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
 UNIQUE(seller_id,id), UNIQUE(seller_id,batch_id,id), UNIQUE(seller_id,batch_id,batch_revision,id),
 CHECK(num_nonnulls(template_version_id,template_revision,rule_format_version) IN (0,3)),
 FOREIGN KEY(seller_id,batch_id,supplier_id) REFERENCES public.purchase_orders(seller_id,id,supplier_id),
 FOREIGN KEY(seller_id,supplier_id,template_version_id,template_revision,rule_format_version) REFERENCES public.supplier_template_versions(seller_id,supplier_id,id,revision,rule_format_version)
);
CREATE INDEX batch_template_version ON public.batch_template_snapshots(seller_id,supplier_id,template_version_id);
CREATE TABLE public.batch_template_line_snapshots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, batch_id uuid NOT NULL, snapshot_id uuid NOT NULL,
 line_id uuid NOT NULL, order_item_id uuid NOT NULL, sale_option_id uuid, option_revision bigint,
 supplier_item_name_text text, order_quantity_text text NOT NULL CHECK(order_quantity_text ~ '^[1-9][0-9]*$'),
 unit_quantity_text text CHECK(unit_quantity_text ~ '^[1-9][0-9]*$'),
 UNIQUE(seller_id,id), UNIQUE(seller_id,snapshot_id,line_id),
 FOREIGN KEY(seller_id,batch_id,snapshot_id) REFERENCES public.batch_template_snapshots(seller_id,batch_id,id),
 FOREIGN KEY(seller_id,batch_id,line_id,order_item_id) REFERENCES public.po_lines(seller_id,batch_id,id,order_item_id),
 FOREIGN KEY(seller_id,sale_option_id) REFERENCES public.sale_options(seller_id,id)
);
CREATE INDEX batch_template_line_source ON public.batch_template_line_snapshots(seller_id,batch_id,line_id,order_item_id);
CREATE INDEX batch_template_line_option ON public.batch_template_line_snapshots(seller_id,sale_option_id);
ALTER TABLE public.purchase_orders ADD COLUMN template_snapshot_id uuid;
ALTER TABLE public.purchase_orders ADD CONSTRAINT batch_template_freeze FOREIGN KEY(seller_id,id,template_snapshot_id)
 REFERENCES public.batch_template_snapshots(seller_id,batch_id,id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX batch_template_freeze_fk ON public.purchase_orders(seller_id,id,template_snapshot_id);
ALTER TABLE public.batch_preview_assets ADD COLUMN template_snapshot_id uuid;
ALTER TABLE public.batch_preview_assets ADD CONSTRAINT preview_template_snapshot FOREIGN KEY(seller_id,batch_id,batch_revision,template_snapshot_id)
 REFERENCES public.batch_template_snapshots(seller_id,batch_id,batch_revision,id);
CREATE UNIQUE INDEX preview_template_one_file ON public.batch_preview_assets(seller_id,template_snapshot_id) WHERE template_snapshot_id IS NOT NULL;
ALTER TABLE public.job_input_snapshots ADD COLUMN template_snapshot_id uuid;
ALTER TABLE public.job_input_snapshots ADD CONSTRAINT upload_template_snapshot FOREIGN KEY(seller_id,batch_id,template_snapshot_id)
 REFERENCES public.batch_template_snapshots(seller_id,batch_id,id);
ALTER TABLE public.job_input_snapshots ADD CONSTRAINT upload_template_kind CHECK(template_snapshot_id IS NULL OR kind='supplier.upload');
CREATE INDEX upload_template_snapshot_fk ON public.job_input_snapshots(seller_id,batch_id,template_snapshot_id);

ALTER TABLE public.po_exclusions ADD COLUMN template_transaction_id xid8;
CREATE TABLE public.po_exclusion_template_columns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, exclusion_id uuid NOT NULL,
 batch_id uuid NOT NULL, supplier_id uuid NOT NULL, template_version_id uuid NOT NULL, exception_id uuid NOT NULL, column_position integer NOT NULL CHECK(column_position>0),
 UNIQUE(seller_id,id), UNIQUE(seller_id,exclusion_id,template_version_id,column_position),
 FOREIGN KEY(seller_id,exclusion_id) REFERENCES public.po_exclusions(seller_id,id), FOREIGN KEY(seller_id,exception_id) REFERENCES public.exceptions(seller_id,id),
 FOREIGN KEY(seller_id,batch_id,supplier_id) REFERENCES public.purchase_orders(seller_id,id,supplier_id),
 FOREIGN KEY(seller_id,supplier_id,template_version_id) REFERENCES public.supplier_template_versions(seller_id,supplier_id,id)
);
CREATE INDEX exclusion_template_version ON public.po_exclusion_template_columns(seller_id,supplier_id,template_version_id);
CREATE INDEX exclusion_template_exception ON public.po_exclusion_template_columns(seller_id,exception_id);

CREATE FUNCTION public.so_template_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 RAISE EXCEPTION '양식판/생성 snapshot/제외 원본 변경 금지; 파기는 별도 제한 경로 필요' USING ERRCODE='23514';
END $$;
CREATE FUNCTION public.so_template_owner() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE u uuid:=public.so_user_id(); BEGIN
 PERFORM public.so_auth_current_connection(u);
 IF NOT EXISTS(SELECT 1 FROM public.sellers s JOIN public.users x ON x.id=s.owner_user_id WHERE s.id=public.so_seller_id() AND s.owner_user_id=u
  AND x.withdrawn_at IS NULL AND x.disabled_at IS NULL AND x.kakao_disconnected_at IS NULL AND x.first_effective_closure_request_id IS NULL) THEN
  RAISE EXCEPTION '양식 저장의 현재 대표 문맥 필요' USING ERRCODE='42501'; END IF;
 RETURN u;
END $$;
CREATE FUNCTION public.so_template_version_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s public.suppliers; rev bigint; BEGIN
 SELECT * INTO s FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id FOR UPDATE;
 SELECT revision INTO rev FROM public.supplier_template_versions WHERE seller_id=s.seller_id AND id=s.current_template_version_id;
 IF NEW.seller_id IS DISTINCT FROM public.so_seller_id() OR NEW.created_by_user_id IS DISTINCT FROM public.so_template_owner()
 OR NEW.previous_version_id IS DISTINCT FROM s.current_template_version_id OR NEW.revision IS DISTINCT FROM coalesce(rev,0)+1 THEN
  RAISE EXCEPTION '양식판의 대표/직전 현재판/연속 판 불일치' USING ERRCODE='23514'; END IF;
 NEW.created_at:=clock_timestamp(); NEW.publish_transaction_id:=pg_current_xact_id(); RETURN NEW;
END $$;
CREATE TRIGGER template_version_insert BEFORE INSERT ON public.supplier_template_versions FOR EACH ROW EXECUTE FUNCTION public.so_template_version_guard();
CREATE FUNCTION public.so_template_pointer_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' THEN IF NEW.current_template_version_id IS NULL THEN RETURN NEW; END IF;
 ELSIF NEW.current_template_version_id IS NOT DISTINCT FROM OLD.current_template_version_id THEN RETURN NEW; END IF;
 PERFORM public.so_template_owner();
 IF TG_OP='INSERT' OR NEW.current_template_version_id IS NULL OR NOT EXISTS(
  SELECT 1 FROM public.supplier_template_versions v WHERE v.seller_id=NEW.seller_id AND v.supplier_id=NEW.id AND v.id=NEW.current_template_version_id
  AND v.previous_version_id IS NOT DISTINCT FROM OLD.current_template_version_id AND v.publish_transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '같은 저장 transaction의 새 양식판만 현재 참조 가능' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER template_current BEFORE INSERT OR UPDATE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_template_pointer_guard();
CREATE FUNCTION public.so_template_publish_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NOT EXISTS(WITH RECURSIVE chain AS (
  SELECT v.id,v.previous_version_id FROM public.suppliers s JOIN public.supplier_template_versions v ON v.seller_id=s.seller_id AND v.id=s.current_template_version_id WHERE s.seller_id=NEW.seller_id AND s.id=NEW.supplier_id
  UNION ALL SELECT v.id,v.previous_version_id FROM public.supplier_template_versions v JOIN chain c ON v.id=c.previous_version_id AND v.seller_id=NEW.seller_id AND v.supplier_id=NEW.supplier_id)
 SELECT 1 FROM chain WHERE id=NEW.id) THEN RAISE EXCEPTION '현재 참조 없이 양식판 단독 저장 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER template_publish_complete AFTER INSERT ON public.supplier_template_versions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_publish_complete();

CREATE FUNCTION public.so_template_snapshot_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER template_snapshot_insert BEFORE INSERT ON public.batch_template_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_guard();
CREATE TRIGGER template_line_insert BEFORE INSERT ON public.batch_template_line_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_guard();
CREATE FUNCTION public.so_template_snapshot_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.batch_id
 AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND (e.override_by IS NULL OR e.reason='양식 필수 칸 비어 있음')) AND NOT EXISTS(
  SELECT 1 FROM public.batch_template_line_snapshots s WHERE s.seller_id=l.seller_id AND s.snapshot_id=NEW.id AND s.line_id=l.id))
 OR EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id
  AND b.mutation_revision<>NEW.batch_revision AND b.template_snapshot_id IS DISTINCT FROM NEW.id) THEN
  RAISE EXCEPTION '생성 snapshot의 행 누락/동일 transaction 차수 변경' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER template_snapshot_complete AFTER INSERT ON public.batch_template_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_snapshot_complete();
CREATE FUNCTION public.so_publish_supplier_template(p_supplier uuid,p_expected bigint,p_layout jsonb,p_columns jsonb,p_format integer DEFAULT 1) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s public.suppliers; result uuid; rev bigint; actor uuid; BEGIN
 actor:=public.so_template_owner();
 SELECT * INTO s FROM public.suppliers WHERE seller_id=public.so_seller_id() AND id=p_supplier FOR UPDATE;
 IF s.id IS NULL THEN RAISE EXCEPTION '공급처 범위 밖' USING ERRCODE='42501'; END IF;
 IF p_expected IS DISTINCT FROM s.mutation_revision THEN RAISE EXCEPTION '공급처 양식 저장 전제 판 충돌' USING ERRCODE='40001'; END IF;
 SELECT revision INTO rev FROM public.supplier_template_versions WHERE seller_id=s.seller_id AND id=s.current_template_version_id;
 INSERT INTO public.supplier_template_versions(seller_id,supplier_id,revision,previous_version_id,rule_format_version,layout_spec,column_specs,created_by_user_id)
 VALUES(s.seller_id,s.id,coalesce(rev,0)+1,s.current_template_version_id,p_format,p_layout,p_columns,actor) RETURNING id INTO result;
 UPDATE public.suppliers SET current_template_version_id=result WHERE seller_id=s.seller_id AND id=s.id;
 RETURN result;
END $$;
CREATE FUNCTION public.so_set_supplier_item_name(p_option uuid,p_supplier uuid,p_expected bigint,p_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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

-- 기존 전파 함수의 다른 경로/잠금 순서는 보존하고 이 두 source만 등록한다.
DO $$ DECLARE body text; BEGIN
 SELECT pg_get_functiondef('public.so_mutation_targets(text,jsonb,text[])'::regprocedure) INTO body;
 IF position('WHEN ''option_components'',''option_cost_versions'' THEN' IN body)=0 THEN RAISE EXCEPTION 'revision source 원본 불일치' USING ERRCODE='55000'; END IF;
 body:=replace(body,'WHEN ''option_components'',''option_cost_versions'' THEN','WHEN ''option_components'',''option_cost_versions'',''sale_option_supplier_items'' THEN'); EXECUTE body;
END $$;
DROP TRIGGER z_mutation_propagate ON public.suppliers;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON public.suppliers FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('name,kind,contact_ref,delivery_channel,send_mode,mode_enabled_at,confirmed_batch_count,confirmation_due_rule,confirmation_due_minutes,template_asset_id,last_room_fingerprint,current_template_version_id');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON public.sale_option_supplier_items FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('sale_option_id,supplier_id,item_name');

CREATE FUNCTION public.so_create_batch_template_snapshot(p_batch uuid,p_expected bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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

CREATE FUNCTION public.so_template_binding_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE x public.batch_template_snapshots; v uuid; BEGIN
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL AND NEW.template_snapshot_id IS DISTINCT FROM OLD.template_snapshot_id THEN RAISE EXCEPTION '동결 양식 snapshot 불변' USING ERRCODE='23514'; END IF;
  IF NEW.frozen_at IS NULL THEN RETURN NEW; END IF;
  SELECT current_template_version_id INTO v FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id FOR SHARE;
  IF NEW.template_snapshot_id IS NULL AND v IS NULL THEN RETURN NEW; END IF; -- legacy/default 경로를 추정 이관하지 않는다.
  SELECT * INTO x FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.id AND id=NEW.template_snapshot_id;
  IF x.id IS NULL OR x.supplier_id IS DISTINCT FROM NEW.supplier_id OR coalesce(x.template_revision,0) IS DISTINCT FROM NEW.template_revision
  OR x.batch_date IS DISTINCT FROM (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '동결 차수/양식판/날짜 snapshot 불일치' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots WHERE seller_id=x.seller_id AND snapshot_id=x.id) THEN RAISE EXCEPTION '전부 제외된 빈 차수 동결 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NULL AND x.batch_revision IS DISTINCT FROM OLD.mutation_revision THEN RAISE EXCEPTION '오래된 생성 snapshot 동결 금지' USING ERRCODE='40001'; END IF;
 ELSIF TG_TABLE_NAME='batch_preview_assets' THEN
  SELECT current_template_version_id INTO v FROM public.suppliers s JOIN public.purchase_orders b ON b.seller_id=s.seller_id AND b.supplier_id=s.id WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id;
  IF NEW.template_snapshot_id IS NULL AND v IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO x FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.template_snapshot_id;
  IF x.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots WHERE seller_id=x.seller_id AND snapshot_id=x.id) THEN RAISE EXCEPTION '전부 제외된 빈 발주 파일 금지' USING ERRCODE='23514'; END IF;
  IF x.id IS NULL OR x.batch_revision IS DISTINCT FROM NEW.batch_revision OR NOT EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=x.seller_id AND b.id=x.batch_id AND
   ((b.frozen_at IS NOT NULL AND b.template_snapshot_id=x.id) OR (b.frozen_at IS NULL AND b.mutation_revision=x.batch_revision AND NOT EXISTS(
    SELECT 1 FROM public.batch_template_line_snapshots l JOIN public.sale_options o ON o.seller_id=l.seller_id AND o.id=l.sale_option_id WHERE l.seller_id=x.seller_id AND l.snapshot_id=x.id AND o.mutation_revision IS DISTINCT FROM l.option_revision))))
  THEN RAISE EXCEPTION '파일 생성 snapshot 전제 불일치' USING ERRCODE='40001'; END IF;
 ELSE
  IF NEW.kind<>'supplier.upload' THEN RETURN NEW; END IF;
  SELECT template_snapshot_id INTO v FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF NEW.template_snapshot_id IS DISTINCT FROM v THEN RAISE EXCEPTION 'Job의 동결 양식 snapshot 불일치' USING ERRCODE='23514'; END IF;
  IF v IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.batch_preview_assets p WHERE p.seller_id=NEW.seller_id AND p.batch_id=NEW.batch_id AND p.template_snapshot_id=v AND p.asset_id=NEW.template_file_id)
  THEN RAISE EXCEPTION 'Job 파일 자산과 양식 snapshot 연결 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER template_batch_binding BEFORE INSERT OR UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();
CREATE TRIGGER template_preview_binding BEFORE INSERT ON public.batch_preview_assets FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();
CREATE TRIGGER template_job_binding BEFORE INSERT ON public.job_input_snapshots FOR EACH ROW EXECUTE FUNCTION public.so_template_binding_guard();

CREATE FUNCTION public.so_template_exclusion_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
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
CREATE TRIGGER template_exclusion_insert BEFORE INSERT ON public.po_exclusion_template_columns FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_guard();
CREATE FUNCTION public.so_template_exclusion_complete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.id=NEW.id AND e.reason='양식 필수 칸 비어 있음'
 AND (NOT EXISTS(SELECT 1 FROM public.po_exclusion_template_columns c WHERE c.seller_id=e.seller_id AND c.exclusion_id=e.id)
 OR EXISTS(SELECT 1 FROM public.po_exclusion_template_columns c WHERE c.seller_id=e.seller_id AND c.exclusion_id=e.id AND NOT EXISTS(
 SELECT 1 FROM public.exceptions x JOIN public.exception_targets t ON t.seller_id=x.seller_id AND t.exception_id=x.id
 WHERE x.seller_id=e.seller_id AND x.id=c.exception_id AND x.kind='template_required_missing' AND x.cause_domain='order_item' AND x.cause_id=e.order_item_id AND t.order_item_id=e.order_item_id)))) THEN
  RAISE EXCEPTION '양식 필수 누락의 칸 근거가 없는 제외 저장 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER template_exclusion_complete AFTER INSERT OR UPDATE ON public.po_exclusions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_complete();
CREATE FUNCTION public.so_template_exclusion_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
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
CREATE TRIGGER template_exclusion_identity BEFORE INSERT OR UPDATE OR DELETE ON public.po_exclusions FOR EACH ROW EXECUTE FUNCTION public.so_template_exclusion_identity();

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['supplier_template_versions','sale_option_supplier_items','batch_template_snapshots','batch_template_line_snapshots','po_exclusion_template_columns'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY migration_owner ON public.%I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
 EXECUTE format('CREATE POLICY tenant_scope ON public.%I TO sellerorder_app USING(seller_id=public.so_seller_id()) WITH CHECK(seller_id=public.so_seller_id())',t);
 EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery',t);
 EXECUTE format('GRANT SELECT ON public.%I TO sellerorder_app',t);
 IF t<>'sale_option_supplier_items' THEN EXECUTE format('CREATE TRIGGER template_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.so_template_immutable()',t); END IF;
END LOOP; END $$;
GRANT INSERT ON public.po_exclusion_template_columns TO sellerorder_app;
-- 검증/생성 helper의 PUBLIC 실행을 열지 않고 런타임 진입점만 app에 준다.
DO $$ DECLARE r record; BEGIN FOR r IN SELECT oid::regprocedure sig FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('so_template_nonblank','so_template_keys','so_template_number','so_template_color','so_template_style_valid','so_template_codec_valid','so_template_date_text','so_template_immutable','so_template_owner','so_template_version_guard','so_template_pointer_guard','so_template_publish_complete','so_template_snapshot_guard','so_template_snapshot_complete','so_publish_supplier_template','so_set_supplier_item_name','so_create_batch_template_snapshot','so_template_binding_guard','so_template_exclusion_guard','so_template_exclusion_complete','so_template_exclusion_identity') LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,sellerorder_auth,sellerorder_app,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery',r.sig);
END LOOP; END $$;
GRANT EXECUTE ON FUNCTION public.so_publish_supplier_template(uuid,bigint,jsonb,jsonb,integer),public.so_set_supplier_item_name(uuid,uuid,bigint,text),public.so_create_batch_template_snapshot(uuid,bigint),public.so_template_date_text(date,text) TO sellerorder_app;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '공급처 양식 판은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
