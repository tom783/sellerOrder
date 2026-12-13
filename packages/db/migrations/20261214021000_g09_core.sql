-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-17 R42~53 / main f45d5d6. 기존 정책 시각/연락처/Job 입력을 추측해 이관하지 않는다.
CREATE TABLE schedule_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL UNIQUE REFERENCES sellers(id),
  timezone text NOT NULL CHECK(timezone='Asia/Seoul'), start_local time NOT NULL, end_local time NOT NULL,
  ends_next_day boolean NOT NULL, mutation_revision bigint NOT NULL DEFAULT 0,
  UNIQUE(seller_id,id), CHECK(start_local<>end_local), CHECK(ends_next_day=(end_local<start_local)),
  CHECK(extract(second FROM start_local)=0 AND extract(second FROM end_local)=0),
  CHECK(mutation_revision BETWEEN 0 AND 9007199254740991)
);
CREATE TABLE schedule_default_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, settings_id uuid NOT NULL,
  position integer NOT NULL CHECK(position BETWEEN 1 AND 24), local_time time NOT NULL CHECK(extract(second FROM local_time)=0),
  UNIQUE(seller_id,id), UNIQUE(seller_id,settings_id,position) DEFERRABLE INITIALLY DEFERRED,
  UNIQUE(seller_id,settings_id,local_time) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,settings_id) REFERENCES schedule_settings(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE connection_collection_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, connection_id uuid NOT NULL,
  optional_collection_enabled boolean NOT NULL DEFAULT false, optional_collection_minutes bigint,
  UNIQUE(seller_id,id), UNIQUE(seller_id,connection_id),
  FOREIGN KEY(seller_id,connection_id) REFERENCES channel_connections(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK(optional_collection_minutes BETWEEN 15 AND 9007199254740991),
  CHECK(NOT optional_collection_enabled OR optional_collection_minutes IS NOT NULL)
);
-- 키는 worker의 비밀 경계에만 있다. web 역할에는 암호문 SELECT도 주지 않는다.
CREATE TABLE supplier_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, supplier_id uuid NOT NULL,
  encrypted_name bytea NOT NULL CHECK(octet_length(encrypted_name)>0),
  encrypted_phone bytea NOT NULL CHECK(octet_length(encrypted_phone)>0), encrypted_email bytea,
  key_reference text NOT NULL CHECK(length(key_reference)>0),
  UNIQUE(seller_id,id), UNIQUE(seller_id,supplier_id),
  FOREIGN KEY(seller_id,supplier_id) REFERENCES suppliers(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK(encrypted_email IS NULL OR octet_length(encrypted_email)>0)
);
ALTER TABLE suppliers ADD COLUMN confirmation_due_minutes integer CHECK(confirmation_due_minutes BETWEEN 30 AND 1440);
ALTER TABLE supplier_connections ALTER COLUMN external_account_id DROP NOT NULL;
ALTER TABLE supplier_connections ADD COLUMN method text CHECK(method IN ('browser','manual'));
ALTER TABLE supplier_connections ADD COLUMN retired_at timestamptz;
-- 기존 방식은 추정하지 않는다. 현재 중복이 있으면 index 생성이 실패해 적용 전체가 rollback된다.
CREATE UNIQUE INDEX supplier_connection_current ON supplier_connections(seller_id,supplier_id) WHERE retired_at IS NULL;
CREATE SEQUENCE session_check_sequence AS bigint MINVALUE 1 MAXVALUE 9007199254740991 NO CYCLE;
ALTER TABLE runner_commands ADD COLUMN check_sequence bigint
  CHECK(check_sequence BETWEEN 1 AND 9007199254740991);
ALTER TABLE runner_commands ADD COLUMN session_check_state text CHECK(session_check_state IN ('로그인됨','로그인필요','확인못함'));
ALTER TABLE runner_commands ADD CONSTRAINT session_check_sequence_unique UNIQUE(check_sequence);
CREATE TABLE runner_scope_login_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, scope_id uuid NOT NULL,
  device_id uuid NOT NULL, key_generation bigint NOT NULL, recovery_epoch bigint NOT NULL CHECK(recovery_epoch>0),
  command_id uuid NOT NULL, check_sequence bigint NOT NULL CHECK(check_sequence BETWEEN 1 AND 9007199254740991),
  state text NOT NULL CHECK(state IN ('로그인됨','로그인필요','확인못함')), accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(seller_id,id), UNIQUE(seller_id,scope_id,device_id,key_generation,recovery_epoch),
  FOREIGN KEY(seller_id,scope_id) REFERENCES execution_scopes(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,device_id) REFERENCES runner_devices(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,command_id) REFERENCES runner_commands(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);

-- 8종 입력만의 닫힌 discriminator다. 핵심 대상/필터는 child FK로 보존한다.
ALTER TABLE jobs ADD COLUMN enqueue_transaction_id xid8;
ALTER TABLE jobs ADD COLUMN input_revision bigint CHECK(input_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE jobs ADD CONSTRAINT job_kind_identity UNIQUE(seller_id,id,kind);
CREATE TABLE job_input_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, job_id uuid NOT NULL,
  input_revision bigint NOT NULL CHECK(input_revision BETWEEN 0 AND 9007199254740991),
  kind text NOT NULL CHECK(kind IN ('order.collect','order.ack','shipment.write','shipment.update','claim.read','product.list','supplier.upload','supplier.tracking')),
  policy_revision text NOT NULL, initial_scheduled_at timestamptz NOT NULL, read_deadline_at timestamptz,
  enqueue_cause text NOT NULL CHECK(enqueue_cause IN ('scheduled','accountWindow','selectedItems')),
  query_start timestamptz, query_end timestamptz, status_policy_revision text,
  query_scope text CHECK(query_scope IN ('accountWindow','selectedItems')), full_scan boolean,
  batch_id uuid, batch_revision bigint CHECK(batch_revision BETWEEN 0 AND 9007199254740991),
  template_file_id uuid, template_revision bigint CHECK(template_revision BETWEEN 0 AND 9007199254740991), frozen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), enqueue_transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
  UNIQUE(seller_id,id), UNIQUE(seller_id,job_id), UNIQUE(seller_id,job_id,input_revision),
  FOREIGN KEY(seller_id,job_id,kind) REFERENCES jobs(seller_id,id,kind) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,batch_id) REFERENCES purchase_orders(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,template_file_id) REFERENCES file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK((query_start IS NULL)=(query_end IS NULL)), CHECK(query_start<query_end),
  CHECK(read_deadline_at IS NULL OR read_deadline_at>initial_scheduled_at),
  CHECK((kind IN ('order.collect','claim.read'))=(query_start IS NOT NULL)),
  CHECK((kind='order.collect')=(status_policy_revision IS NOT NULL)),
  CHECK((kind='claim.read')=(query_scope IS NOT NULL)),
  CHECK((kind='product.list')=(full_scan IS NOT NULL)),
  CHECK((kind IN ('supplier.upload','supplier.tracking'))=(batch_id IS NOT NULL AND batch_revision IS NOT NULL)),
  CHECK((kind='supplier.upload')=(template_file_id IS NOT NULL AND template_revision IS NOT NULL AND frozen_at IS NOT NULL)),
  CHECK(kind IN ('supplier.upload','supplier.tracking') OR num_nonnulls(batch_id,batch_revision)=0),
  CHECK(kind='supplier.upload' OR num_nonnulls(template_file_id,template_revision,frozen_at)=0)
);
ALTER TABLE jobs ADD CONSTRAINT job_current_input FOREIGN KEY(seller_id,id,input_revision)
  REFERENCES job_input_snapshots(seller_id,job_id,input_revision) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE job_attempts ADD COLUMN input_revision bigint;
ALTER TABLE job_attempts ADD CONSTRAINT attempt_input FOREIGN KEY(seller_id,job_id,input_revision)
  REFERENCES job_input_snapshots(seller_id,job_id,input_revision) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE job_input_statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, job_id uuid NOT NULL, input_revision bigint NOT NULL,
  position integer NOT NULL CHECK(position BETWEEN 1 AND 100), status text NOT NULL CHECK(length(status) BETWEEN 1 AND 100), UNIQUE(seller_id,id), UNIQUE(seller_id,job_id,position),
  FOREIGN KEY(seller_id,job_id,input_revision) REFERENCES job_input_snapshots(seller_id,job_id,input_revision) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE job_input_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, job_id uuid NOT NULL, input_revision bigint NOT NULL,
  order_item_id uuid NOT NULL, item_revision bigint NOT NULL CHECK(item_revision BETWEEN 0 AND 9007199254740991),
  fulfillment_id uuid, shipment_id uuid, batch_id uuid,
  UNIQUE(seller_id,id), UNIQUE(seller_id,job_id,order_item_id), UNIQUE(seller_id,job_id,input_revision,id),
  FOREIGN KEY(seller_id,job_id,input_revision) REFERENCES job_input_snapshots(seller_id,job_id,input_revision) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,order_item_id) REFERENCES order_items(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,order_item_id,fulfillment_id) REFERENCES fulfillment_runs(seller_id,order_item_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,fulfillment_id,shipment_id) REFERENCES shipments(seller_id,fulfillment_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,batch_id) REFERENCES purchase_orders(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK(shipment_id IS NULL OR fulfillment_id IS NOT NULL)
);
CREATE TABLE job_target_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, job_id uuid NOT NULL, input_revision bigint NOT NULL,
  attempt_id uuid NOT NULL, target_id uuid NOT NULL, stage text NOT NULL CHECK(stage IN ('preflight','result','reconcile')),
  replay_key uuid NOT NULL, request_digest text NOT NULL, observed_at timestamptz NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  external_state text, carrier_code text, tracking_number text, result text NOT NULL CHECK(result IN ('applied','not_applied','unknown')),
  evidence_asset_id uuid, UNIQUE(seller_id,id), UNIQUE(seller_id,attempt_id,replay_key),
  FOREIGN KEY(seller_id,job_id,input_revision,target_id) REFERENCES job_input_targets(seller_id,job_id,input_revision,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,attempt_id) REFERENCES job_attempts(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,evidence_asset_id) REFERENCES file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  CHECK((carrier_code IS NULL)=(tracking_number IS NULL))
);
ALTER TABLE job_attempt_events ADD COLUMN stage text;
ALTER TABLE job_attempt_events ADD COLUMN completed_items integer CHECK(completed_items>=0);
ALTER TABLE job_attempt_events ADD COLUMN total_items integer CHECK(total_items>=0);
CREATE TABLE batch_preview_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, batch_id uuid NOT NULL,
  batch_revision bigint NOT NULL CHECK(batch_revision BETWEEN 0 AND 9007199254740991), asset_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(seller_id,id), UNIQUE(seller_id,batch_id,batch_revision,asset_id),
  FOREIGN KEY(seller_id,batch_id) REFERENCES purchase_orders(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,asset_id) REFERENCES file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE purchase_orders ADD COLUMN delivered_at timestamptz;
ALTER TABLE purchase_orders ADD COLUMN delivery_evidence_event_id uuid;
ALTER TABLE purchase_orders ADD COLUMN delivery_attempt_id uuid;
ALTER TABLE delivery_attempts ADD CONSTRAINT delivery_attempt_batch_identity UNIQUE(seller_id,batch_id,id);
ALTER TABLE purchase_orders ADD CONSTRAINT batch_delivery_attempt FOREIGN KEY(seller_id,id,delivery_attempt_id) REFERENCES delivery_attempts(seller_id,batch_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_orders ADD COLUMN confirmed_at timestamptz;
ALTER TABLE purchase_orders ADD CONSTRAINT batch_delivery_evidence FOREIGN KEY(seller_id,delivery_evidence_event_id)
  REFERENCES state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE purchase_orders ADD CONSTRAINT batch_delivery_pair CHECK(num_nonnulls(delivered_at,delivery_evidence_event_id,delivery_attempt_id) IN (0,3));

ALTER TABLE exceptions ADD COLUMN read_operation_kind text;
ALTER TABLE exceptions ADD CONSTRAINT collection_delayed_scope CHECK (
  (kind='collection_delayed' AND read_operation_kind IS NOT NULL AND read_operation_kind IN ('order.collect','claim.read','product.list')
    AND cause_domain='connection' AND category='연결/실행기') OR (kind<>'collection_delayed' AND read_operation_kind IS NULL));
DROP INDEX exception_open_cause;
CREATE UNIQUE INDEX exception_open_cause ON exceptions(seller_id,kind,cause_domain,cause_id)
  WHERE state IN ('열림','긴급','담당중','미룸') AND kind<>'collection_delayed';
CREATE UNIQUE INDEX exception_collection_open ON exceptions(seller_id,cause_id,read_operation_kind)
  WHERE state IN ('열림','긴급','담당중','미룸') AND kind='collection_delayed';
CREATE TABLE exception_job_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, exception_id uuid NOT NULL,
  job_id uuid NOT NULL, state_event_id uuid NOT NULL, role text NOT NULL CHECK(role IN ('opening_skip','resolving_success')),
  UNIQUE(seller_id,id), UNIQUE(seller_id,exception_id,job_id,role), UNIQUE(seller_id,exception_id,state_event_id),
  FOREIGN KEY(seller_id,exception_id) REFERENCES exceptions(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,job_id) REFERENCES jobs(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(seller_id,state_event_id) REFERENCES state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);

-- 신규 관계의 tenant FK 자식 조회/정리 인덱스와 제한 권한.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['schedule_settings','schedule_default_slots','connection_collection_settings','supplier_contacts',
    'runner_scope_login_reports','job_input_snapshots','job_input_statuses','job_input_targets','job_target_observations','batch_preview_assets','exception_job_evidence'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY migration_owner ON %I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
    EXECUTE format('CREATE INDEX ON %I(seller_id)',t);
    IF t='supplier_contacts' THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I TO sellerorder_connector USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id())',t);
      EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO sellerorder_connector',t);
    ELSE
      EXECUTE format('CREATE POLICY tenant_scope ON %I TO sellerorder_app USING(seller_id=so_seller_id()) WITH CHECK(seller_id=so_seller_id())',t);
      EXECUTE format('GRANT SELECT,INSERT,UPDATE ON %I TO sellerorder_app',t);
    END IF;
  END LOOP;
END $$;
GRANT DELETE ON schedule_default_slots TO sellerorder_app;


-- A: 업무 source→의존 집합→정렬된 root 증분. revision UPDATE는 재전파하지 않는다.
ALTER TABLE channel_connections ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE supplier_connections ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE suppliers ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE products ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE sale_options ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE sales_listings ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE order_items ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);
ALTER TABLE purchase_orders ADD COLUMN mutation_revision bigint NOT NULL DEFAULT 0 CHECK(mutation_revision BETWEEN 0 AND 9007199254740991);

CREATE FUNCTION so_mutation_next(v bigint) RETURNS bigint LANGUAGE plpgsql IMMUTABLE STRICT SET search_path=pg_catalog AS $$ BEGIN
 IF v NOT BETWEEN 0 AND 9007199254740990 THEN RAISE EXCEPTION '안전 정수 revision 범위 초과' USING ERRCODE='22003'; END IF; RETURN v+1; END $$;
CREATE FUNCTION so_mutation_rank(t text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE t WHEN 'schedule_settings' THEN 10 WHEN 'channel_connections' THEN 20 WHEN 'supplier_connections' THEN 30
 WHEN 'suppliers' THEN 40 WHEN 'products' THEN 50 WHEN 'sale_options' THEN 60 WHEN 'sales_listings' THEN 70
 WHEN 'order_items' THEN 80 WHEN 'purchase_orders' THEN 90 END
$$;
CREATE FUNCTION so_mutation_revision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.mutation_revision<>0 THEN RAISE EXCEPTION '새 root 판은 0' USING ERRCODE='23514'; END IF;
 ELSE
   IF (NEW.id,NEW.seller_id) IS DISTINCT FROM (OLD.id,OLD.seller_id) THEN RAISE EXCEPTION 'root identity 변경 금지' USING ERRCODE='23514'; END IF;
   IF NEW.mutation_revision IS DISTINCT FROM OLD.mutation_revision THEN
    IF current_user='sellerorder_owner' AND NEW.mutation_revision=OLD.mutation_revision+1 AND (to_jsonb(NEW)-'mutation_revision')=(to_jsonb(OLD)-'mutation_revision') THEN
     IF pg_trigger_depth()>1 THEN RETURN NEW; END IF;
     IF TG_TABLE_NAME='schedule_settings' AND so_schedule_revision_authorized(NEW.id,OLD.mutation_revision,NEW.mutation_revision) THEN RETURN NEW; END IF;
    END IF;
    RAISE EXCEPTION 'mutation_revision 직접 대입/감소/재초기화 금지' USING ERRCODE='23514';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION so_lock_mutation_roots(p_tables text[],p_ids uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE r record; found_id uuid; BEGIN
 IF cardinality(p_tables) IS DISTINCT FROM cardinality(p_ids) OR EXISTS(SELECT 1 FROM unnest(p_tables) t WHERE so_mutation_rank(t) IS NULL) THEN
   RAISE EXCEPTION 'root 잠금 목록 위반' USING ERRCODE='23514'; END IF;
 FOR r IN SELECT DISTINCT t,id,so_mutation_rank(t) rank FROM unnest(p_tables,p_ids) x(t,id) ORDER BY rank,id LOOP
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2 FOR UPDATE',r.t) INTO found_id USING so_seller_id(),r.id;
   IF found_id IS NULL THEN RAISE EXCEPTION '허용 root 없음' USING ERRCODE='42501'; END IF;
 END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION so_lock_mutation_roots(text[],uuid[]) TO sellerorder_app;

CREATE FUNCTION so_mutation_targets(t text,j jsonb,cols text[]) RETURNS TABLE(root_table text,root_id uuid)
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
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
 WHEN 'option_components','option_cost_versions' THEN opts:=ARRAY[(j->>'sale_option_id')::uuid];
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
CREATE FUNCTION so_mutation_propagate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE a jsonb; b jsonb; col text; cols text[]:='{}'; r record; BEGIN
 a:=CASE WHEN TG_OP='INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
 b:=CASE WHEN TG_OP='DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
 FOREACH col IN ARRAY string_to_array(TG_ARGV[0],',') LOOP
   IF a->col IS DISTINCT FROM b->col THEN cols:=array_append(cols,col); END IF;
 END LOOP;
 IF cardinality(cols)=0 THEN RETURN NULL; END IF;
 FOR r IN SELECT DISTINCT root_table,root_id,so_mutation_rank(root_table) rank FROM (
   SELECT * FROM so_mutation_targets(TG_TABLE_NAME,a,cols) WHERE TG_OP<>'INSERT'
   UNION SELECT * FROM so_mutation_targets(TG_TABLE_NAME,b,cols) WHERE TG_OP<>'DELETE') q
   WHERE root_id IS NOT NULL ORDER BY rank,root_id LOOP
   IF TG_OP='INSERT' AND r.root_table=TG_TABLE_NAME AND r.root_id=NEW.id THEN CONTINUE; END IF;
   EXECUTE format('SELECT id FROM public.%I WHERE seller_id=$1 AND id=$2 FOR UPDATE',r.root_table) USING coalesce((b->>'seller_id')::uuid,(a->>'seller_id')::uuid),r.root_id;
   EXECUTE format('UPDATE public.%I SET mutation_revision=so_mutation_next(mutation_revision) WHERE seller_id=$1 AND id=$2',r.root_table) USING coalesce((b->>'seller_id')::uuid,(a->>'seller_id')::uuid),r.root_id;
 END LOOP;
 RETURN NULL;
END $$;
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON schedule_settings FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON channel_connections FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON supplier_connections FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON products FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON sale_options FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON sales_listings FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON order_items FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER a_mutation_guard BEFORE INSERT OR UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_mutation_revision_guard();
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON schedule_settings FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('start_local,end_local,ends_next_day,timezone');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON schedule_default_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('settings_id,position,local_time');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON channel_connections FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('sales_source_id,provider,credential_ref,credential_generation,state,external_account_id,expires_at,revoked_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON connection_operations FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('connection_id,operation_kind,method,execution_location,enabled,auto_ack_enabled,config_version');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON connection_collection_settings FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('connection_id,optional_collection_enabled,optional_collection_minutes');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON supplier_connections FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('supplier_id,platform_name,external_account_id,credential_ref,state,browser_profile_ref,method,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON suppliers FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('name,kind,contact_ref,delivery_channel,send_mode,mode_enabled_at,confirmed_batch_count,confirmation_due_rule,confirmation_due_minutes,template_asset_id,last_room_fingerprint');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON supplier_contacts FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('supplier_id,encrypted_name,encrypted_phone,encrypted_email,key_reference');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON products FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('name,default_supplier_id,default_schedule_id,representative_image_id,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON sale_options FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('product_id,name,supplier_override_id,schedule_override_id,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON option_components FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('sale_option_id,sku_id,units');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON option_cost_versions FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('sale_option_id,amount_krw,effective_from,initial_backfill');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON skus FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('name,supplier_id,supplier_item_code,code');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON sales_listings FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('sales_source_id,source_listing_key,external_product_id,external_option_id,product_name_raw,option_text_raw,price_krw,sale_status_raw,missing_since,retired_at,mapping_state');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON mapping_rules FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('listing_id,sale_option_id,quantity_multiplier,revision,retired_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON product_schedules FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('enabled,timezone,product_id');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON schedule_slots FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('schedule_id,local_time,day_rule');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON orders FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('sales_source_id,connection_id,ordered_at,paid_at,seller_confirmed_at,payment_confirmed_by');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON order_items FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_id,sales_source_id,listing_id,sale_option_id,mapping_rule_id,quantity,name_snapshot,option_snapshot,external_status_raw,external_order_type,dispatch_due_at,gross_line_krw,discount_line_krw,price_basis,cost_version_id,cancel_confirmed_at,return_confirmed_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON order_recipients FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_item_id,encrypted_name,encrypted_phone,phone_kind,encrypted_address,encrypted_postcode,encrypted_memo,privacy_state,masked_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON fulfillment_runs FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_item_id,supplier_id,option_snapshot,components_snapshot,mapping_revision,replacement_claim_id,prior_run_id,dispatched_confirmed_at,stopped_at,ended_at,terminal_outcome,current_shipment_id,portal_locked_at,state');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON claims FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,replacement_run_id,supplier_reply_due_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,frozen_at,completed_at,confirmation_due_at,locked_at,expires_at,state,delivered_at,delivery_evidence_event_id,delivery_attempt_id,confirmed_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON po_lines FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('batch_id,fulfillment_id,order_item_id,quantity,supplier_id,ended_at,product_snapshot,option_snapshot,sku_snapshot');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON po_assignments FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_item_id,fulfillment_id,batch_id,line_id');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON po_exclusions FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('batch_id,order_item_id,reason,override_by,override_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON shipments FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,superseded_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON delivery_attempts FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('batch_id,confirmation_kind,confirmed_by,confirmed_at,provider_event_id,room_fingerprint,failure_code');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON supplier_replies FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('line_id,claim_id,reply_kind,result,reason,shipment_id,photo_asset_id');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON tracking_reservations FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('order_item_id,shipment_id,tracking_number_key');

CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON credential_secrets FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('connection_id,supplier_connection_id,generation,ciphertext,revoked_at');
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR UPDATE OR DELETE ON sales_sources FOR EACH ROW EXECUTE FUNCTION so_mutation_propagate('label,kind');
-- B: 배열의 순서와 분 단위를 보존한다. 동일 배열 재기록은 child DML 자체를 하지 않는다.
CREATE FUNCTION so_schedule_shape() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE sid uuid; s uuid; n integer; mx integer; BEGIN
 sid:=(coalesce(to_jsonb(NEW),to_jsonb(OLD))->>CASE WHEN TG_TABLE_NAME='schedule_settings' THEN 'id' ELSE 'settings_id' END)::uuid;
 s:=coalesce(NEW.seller_id,OLD.seller_id);
 IF NOT EXISTS(SELECT 1 FROM schedule_settings WHERE seller_id=s AND id=sid) THEN RETURN NULL; END IF;
 SELECT count(*),max(position) INTO n,mx FROM schedule_default_slots WHERE seller_id=s AND settings_id=sid;
 IF n NOT BETWEEN 1 AND 24 OR mx<>n THEN RAISE EXCEPTION '기본 시각 1~24개와 연속 position 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER schedule_shape AFTER INSERT OR UPDATE ON schedule_settings DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_schedule_shape();
CREATE CONSTRAINT TRIGGER schedule_slots_shape AFTER INSERT OR UPDATE OR DELETE ON schedule_default_slots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_schedule_shape();
REVOKE INSERT,UPDATE,DELETE ON schedule_default_slots FROM sellerorder_app;
CREATE FUNCTION so_set_schedule_defaults(p_settings uuid,p_expected bigint,p_times text[]) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE r bigint; old_times text[]; BEGIN
 SELECT mutation_revision INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings FOR UPDATE;
 IF r IS NULL THEN RAISE EXCEPTION '일정 root 없음' USING ERRCODE='42501'; END IF;
 IF p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740991 OR p_expected<>r THEN RAISE EXCEPTION '일정 CAS 충돌' USING ERRCODE='40001'; END IF;
 IF p_times IS NULL OR cardinality(p_times) NOT BETWEEN 1 AND 24 OR array_ndims(p_times)<>1
  OR EXISTS(SELECT 1 FROM unnest(p_times) t WHERE t IS NULL OR t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  OR (SELECT count(DISTINCT t) FROM unnest(p_times) t)<>cardinality(p_times) THEN
  RAISE EXCEPTION '기본 시각 배열 형식/중복 위반' USING ERRCODE='23514'; END IF;
 SELECT array_agg(to_char(local_time,'HH24:MI') ORDER BY position) INTO old_times FROM schedule_default_slots WHERE seller_id=so_seller_id() AND settings_id=p_settings;
 IF old_times IS DISTINCT FROM p_times THEN
  DELETE FROM schedule_default_slots WHERE seller_id=so_seller_id() AND settings_id=p_settings;
  INSERT INTO schedule_default_slots(seller_id,settings_id,position,local_time) SELECT so_seller_id(),p_settings,n,t::time FROM unnest(p_times) WITH ORDINALITY x(t,n);
 END IF;
 SELECT mutation_revision INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings;
 RETURN r;
END $$;
GRANT EXECUTE ON FUNCTION so_set_schedule_defaults(uuid,bigint,text[]) TO sellerorder_app;

-- C: 서버 발급 명령의 typed 완료만 관측 원본이다. heartbeat는 이 관계를 쓰지 않는다.
CREATE FUNCTION so_session_check_issue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.kind='session_check' AND NEW.state<>'pending' THEN RAISE EXCEPTION '점검 명령은 pending으로 발급' USING ERRCODE='23514'; END IF;
  IF NEW.check_sequence IS NOT NULL THEN RAISE EXCEPTION '점검 순서는 서버 DB 발급 전용' USING ERRCODE='23514'; END IF;
  NEW.check_sequence:=nextval('session_check_sequence');
 ELSIF (NEW.check_sequence,NEW.scope_id,NEW.kind) IS DISTINCT FROM (OLD.check_sequence,OLD.scope_id,OLD.kind) THEN
  RAISE EXCEPTION '명령 점검 순서/범위 불변' USING ERRCODE='23514';
 END IF;
 IF TG_OP='UPDATE' AND OLD.state IN ('completed','failed') AND NEW.session_check_state IS DISTINCT FROM OLD.session_check_state THEN RAISE EXCEPTION '완료 점검 typed 결과 불변' USING ERRCODE='23514'; END IF;
 IF NEW.kind='session_check' AND NEW.state='completed' AND (NEW.session_check_state IS NULL OR NEW.completed_at IS NULL) THEN RAISE EXCEPTION '완료 점검 typed 결과 필요' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_check_issue BEFORE INSERT OR UPDATE ON runner_commands FOR EACH ROW EXECUTE FUNCTION so_session_check_issue();
CREATE FUNCTION so_login_report_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE c runner_commands; d runner_devices; epoch bigint; ready boolean; BEGIN
 SELECT * INTO c FROM runner_commands WHERE seller_id=NEW.seller_id AND id=NEW.command_id FOR SHARE;
 SELECT * INTO d FROM runner_devices WHERE seller_id=NEW.seller_id AND id=NEW.device_id FOR SHARE;
 SELECT recovery_epoch,recovery_state='ready' INTO epoch,ready FROM platform_control WHERE singleton_key='platform';
 IF c.id IS NULL OR d.id IS NULL OR c.kind<>'session_check' OR c.state<>'completed' OR c.completed_at IS NULL
  OR c.scope_id IS DISTINCT FROM NEW.scope_id OR c.runner_device_id<>NEW.device_id OR c.device_key_generation<>NEW.key_generation
  OR c.recovery_epoch<>NEW.recovery_epoch OR c.check_sequence IS DISTINCT FROM NEW.check_sequence OR c.session_check_state IS DISTINCT FROM NEW.state
  OR d.key_generation<>NEW.key_generation OR d.revoked_at IS NOT NULL OR d.revoke_requested_at IS NOT NULL
  OR ready IS DISTINCT FROM true OR epoch IS DISTINCT FROM NEW.recovery_epoch OR c.retired_at IS NOT NULL THEN
  RAISE EXCEPTION '점검 명령/현재 기기·세대·epoch 불일치' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND ((NEW.seller_id,NEW.scope_id,NEW.device_id,NEW.key_generation,NEW.recovery_epoch) IS DISTINCT FROM
   (OLD.seller_id,OLD.scope_id,OLD.device_id,OLD.key_generation,OLD.recovery_epoch) OR NEW.check_sequence<=OLD.check_sequence) THEN
  RAISE EXCEPTION '점검 순서 역전/identity 변경' USING ERRCODE='23514'; END IF;
 NEW.accepted_at:=c.completed_at;
 RETURN NEW;
END $$;
CREATE TRIGGER login_report_valid BEFORE INSERT OR UPDATE ON runner_scope_login_reports FOR EACH ROW EXECUTE FUNCTION so_login_report_guard();
CREATE FUNCTION so_supplier_lease_method() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NEW.supplier_connection_id IS NOT NULL AND EXISTS(SELECT 1 FROM supplier_connections WHERE seller_id=NEW.seller_id AND id=NEW.supplier_connection_id AND (method IS DISTINCT FROM 'browser' OR retired_at IS NOT NULL)) THEN
  RAISE EXCEPTION '수동/과거 공급처 연결의 자동 임대 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_lease_method BEFORE INSERT OR UPDATE ON account_leases FOR EACH ROW EXECUTE FUNCTION so_supplier_lease_method();

CREATE FUNCTION so_snapshot_enqueue_identity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NEW.enqueue_transaction_id<>pg_current_xact_id() OR NOT EXISTS(SELECT 1 FROM public.jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id AND enqueue_transaction_id=NEW.enqueue_transaction_id) THEN RAISE EXCEPTION '입력 생성 transaction 위반' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
CREATE TRIGGER snapshot_enqueue_identity BEFORE INSERT ON job_input_snapshots FOR EACH ROW EXECUTE FUNCTION so_snapshot_enqueue_identity();
-- H: enqueue 입력과 child는 그 transaction 이후 추가/수정/삭제로 바뀌지 않는다.
CREATE FUNCTION so_input_child_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM job_input_snapshots WHERE seller_id=NEW.seller_id AND job_id=NEW.job_id AND input_revision=NEW.input_revision AND enqueue_transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '입력 child는 enqueue transaction에서만 생성' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER input_status_enqueue BEFORE INSERT ON job_input_statuses FOR EACH ROW EXECUTE FUNCTION so_input_child_insert();
CREATE TRIGGER input_target_enqueue BEFORE INSERT ON job_input_targets FOR EACH ROW EXECUTE FUNCTION so_input_child_insert();
CREATE FUNCTION so_job_input_complete() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE j jobs; x job_input_snapshots; jid uuid; sid uuid; n integer; BEGIN
 jid:=(to_jsonb(NEW)->>CASE WHEN TG_TABLE_NAME='jobs' THEN 'id' ELSE 'job_id' END)::uuid; sid:=NEW.seller_id;
 SELECT * INTO j FROM jobs WHERE seller_id=sid AND id=jid;
 IF j.id IS NULL OR j.kind NOT IN ('order.collect','order.ack','shipment.write','shipment.update','claim.read','product.list','supplier.upload','supplier.tracking') THEN RETURN NULL; END IF;
 SELECT * INTO x FROM job_input_snapshots WHERE seller_id=sid AND job_id=jid;
 IF x.id IS NULL OR j.input_revision IS DISTINCT FROM x.input_revision OR j.policy_revision<>x.policy_revision OR j.scheduled_at<>x.initial_scheduled_at THEN
  RAISE EXCEPTION 'enqueue 입력/최초 예정 시각/정책판 누락·불일치' USING ERRCODE='23514'; END IF;
 IF j.read_write='read' AND j.method='api' AND j.execution_location='server' AND j.kind IN ('order.collect','claim.read','product.list') AND j.deadline_at IS NULL THEN
  IF x.read_deadline_at IS NULL THEN RAISE EXCEPTION '기한 없는 서버 읽기 절대 한계 필요' USING ERRCODE='23514'; END IF;
 ELSIF x.read_deadline_at IS NOT NULL THEN RAISE EXCEPTION '읽기 한계 대상 위반' USING ERRCODE='23514'; END IF;
 IF x.read_deadline_at IS NOT NULL AND j.not_after>x.read_deadline_at THEN RAISE EXCEPTION '현재 인수 한계 확대 금지' USING ERRCODE='23514'; END IF;
 SELECT count(*) INTO n FROM job_input_targets WHERE seller_id=sid AND job_id=jid;
 IF (j.kind IN ('order.ack','shipment.write','shipment.update','supplier.tracking') AND n=0)
 OR (j.kind IN ('shipment.write','shipment.update') AND n<>1) OR (j.kind IN ('order.ack','claim.read') AND n>100) OR (j.kind='supplier.tracking' AND n>5000)
 OR (j.kind='claim.read' AND ((x.query_scope='selectedItems' AND (n=0 OR x.enqueue_cause<>'selectedItems')) OR (x.query_scope='accountWindow' AND (n<>0 OR x.enqueue_cause='selectedItems'))))
 OR (j.kind IN ('order.collect','product.list','supplier.upload') AND n<>0) THEN RAISE EXCEPTION '고정 선택 범위/빈 대상 의미 위반' USING ERRCODE='23514'; END IF;
 IF j.kind<>'order.collect' AND EXISTS(SELECT 1 FROM job_input_statuses WHERE seller_id=sid AND job_id=jid) THEN RAISE EXCEPTION '수집 상태 필터의 kind 위반' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM job_input_targets t JOIN order_items i ON i.seller_id=t.seller_id AND i.id=t.order_item_id JOIN orders o ON o.seller_id=i.seller_id AND o.id=i.order_id
   WHERE t.seller_id=sid AND t.job_id=jid AND ((j.connection_id IS NOT NULL AND o.connection_id IS DISTINCT FROM j.connection_id)
   OR (j.kind IN ('shipment.write','shipment.update') AND (t.fulfillment_id IS NULL OR t.shipment_id IS NULL))
   OR (j.kind='supplier.tracking' AND (t.batch_id IS DISTINCT FROM x.batch_id OR NOT EXISTS(SELECT 1 FROM po_lines l WHERE l.seller_id=sid AND l.batch_id=x.batch_id AND l.order_item_id=t.order_item_id))))) THEN
  RAISE EXCEPTION '입력 target의 연결/이행/차수 소속 위반' USING ERRCODE='23514'; END IF;
 IF j.kind IN ('supplier.upload','supplier.tracking') AND NOT EXISTS(SELECT 1 FROM purchase_orders b JOIN supplier_connections c ON c.seller_id=b.seller_id AND c.supplier_id=b.supplier_id
   WHERE b.seller_id=sid AND b.id=x.batch_id AND c.id=j.supplier_connection_id AND b.mutation_revision=x.batch_revision
   AND (j.kind<>'supplier.upload' OR (b.frozen_at=x.frozen_at AND b.template_revision=x.template_revision))) THEN
  RAISE EXCEPTION '입력 공급처/동결 차수 판 불일치' USING ERRCODE='23514'; END IF;
 IF x.template_file_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=sid AND id=x.template_file_id AND inspection_state='사용가능' AND deleted_at IS NULL) THEN
  RAISE EXCEPTION '양식 파일 사용 불가' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER job_input_complete AFTER INSERT ON jobs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_job_input_complete();
CREATE CONSTRAINT TRIGGER input_complete AFTER INSERT ON job_input_snapshots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_job_input_complete();
CREATE CONSTRAINT TRIGGER input_targets_complete AFTER INSERT ON job_input_targets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_job_input_complete();
CREATE CONSTRAINT TRIGGER input_statuses_complete AFTER INSERT ON job_input_statuses DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_job_input_complete();
CREATE FUNCTION so_job_input_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NEW.kind IN ('order.collect','order.ack','shipment.write','shipment.update','claim.read','product.list','supplier.upload','supplier.tracking') AND NEW.state='실행중' AND OLD.state<>'실행중' AND (NEW.input_revision IS NULL OR NEW.not_after IS NULL OR NEW.recovery_epoch IS NULL OR NEW.not_after<=clock_timestamp()) THEN RAISE EXCEPTION '실제 인수의 유한 snapshot 필요' USING ERRCODE='23514'; END IF;
 IF NEW.enqueue_transaction_id IS DISTINCT FROM OLD.enqueue_transaction_id THEN RAISE EXCEPTION 'Job enqueue transaction 불변' USING ERRCODE='23514'; END IF;
 IF OLD.input_revision IS NOT NULL AND (NEW.input_revision,NEW.scheduled_at,NEW.policy_revision,NEW.kind,NEW.connection_id,NEW.supplier_connection_id,NEW.read_write,NEW.method,NEW.execution_location,NEW.deadline_at) IS DISTINCT FROM (OLD.input_revision,OLD.scheduled_at,OLD.policy_revision,OLD.kind,OLD.connection_id,OLD.supplier_connection_id,OLD.read_write,OLD.method,OLD.execution_location,OLD.deadline_at) THEN
  RAISE EXCEPTION 'Job 입력판/최초 예정 시각 불변' USING ERRCODE='23514'; END IF;
 IF NEW.input_revision IS NOT NULL AND EXISTS(SELECT 1 FROM job_input_snapshots x WHERE x.seller_id=NEW.seller_id AND x.job_id=NEW.id AND x.read_deadline_at IS NOT NULL AND NEW.not_after>x.read_deadline_at) THEN
  RAISE EXCEPTION '읽기 인수 한계 확대 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER job_input_identity BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION so_job_input_identity();
CREATE FUNCTION so_attempt_input() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE j jobs; BEGIN
 SELECT * INTO j FROM jobs WHERE seller_id=NEW.seller_id AND id=NEW.job_id;
 IF NEW.input_revision IS DISTINCT FROM j.input_revision OR EXISTS(SELECT 1 FROM job_input_snapshots x WHERE x.seller_id=NEW.seller_id AND x.job_id=NEW.job_id AND x.read_deadline_at IS NOT NULL AND NEW.not_after>x.read_deadline_at) THEN
  RAISE EXCEPTION 'attempt 입력판/절대 한계 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER attempt_input_valid AFTER INSERT ON job_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_attempt_input();
CREATE FUNCTION so_observation_input() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM job_attempts a WHERE a.seller_id=NEW.seller_id AND a.id=NEW.attempt_id AND a.job_id=NEW.job_id AND a.input_revision=NEW.input_revision) THEN
  RAISE EXCEPTION '결과 attempt/target 입력판 불일치' USING ERRCODE='23514'; END IF;
 IF NEW.evidence_asset_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM file_assets WHERE seller_id=NEW.seller_id AND id=NEW.evidence_asset_id AND inspection_state='사용가능' AND deleted_at IS NULL) THEN
  RAISE EXCEPTION '결과 증거 파일 사용 불가' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER observation_input AFTER INSERT ON job_target_observations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_observation_input();
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['job_input_snapshots','job_input_statuses','job_input_targets','job_target_observations','exception_job_evidence','batch_preview_assets'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_g09 BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION so_immutable_guard()',t);
END LOOP; END $$;
CREATE FUNCTION so_batch_facts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE b purchase_orders; BEGIN
 SELECT * INTO b FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF b.delivered_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.id=b.delivery_evidence_event_id AND e.batch_id=b.id AND e.to_state='전달됨' AND e.occurred_at=b.delivered_at AND EXISTS(SELECT 1 FROM delivery_attempts d JOIN sellers s ON s.id=d.seller_id WHERE d.seller_id=b.seller_id AND d.id=b.delivery_attempt_id AND d.batch_id=b.id AND d.confirmed_at=b.delivered_at AND d.failure_code IS NULL AND (d.provider_event_id IS NOT NULL OR d.confirmed_by=s.owner_user_id))) THEN
  RAISE EXCEPTION '유효 전달 사건/시각 불일치' USING ERRCODE='23514'; END IF;
 IF b.confirmed_at IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.occurred_at=b.confirmed_at)
  OR b.frozen_at IS NULL OR NOT EXISTS(SELECT 1 FROM po_lines WHERE seller_id=b.seller_id AND batch_id=b.id)
  OR EXISTS(SELECT 1 FROM po_lines l WHERE l.seller_id=b.seller_id AND l.batch_id=b.id AND NOT EXISTS(SELECT 1 FROM supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed'))) THEN
  RAISE EXCEPTION '전체 명시 발주 확인 근거 누락' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN RAISE EXCEPTION '최초 전체 확인 시각 불변' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER batch_facts AFTER INSERT OR UPDATE ON purchase_orders DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_batch_facts();
CREATE FUNCTION so_preview_valid() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM file_assets a JOIN purchase_orders b ON b.seller_id=a.seller_id WHERE a.seller_id=NEW.seller_id AND a.id=NEW.asset_id AND b.id=NEW.batch_id
   AND a.purpose='batch_export' AND a.inspection_state='사용가능' AND a.deleted_at IS NULL AND NEW.batch_revision<=b.mutation_revision) THEN
  RAISE EXCEPTION '미리보기 파일/생성판 불일치' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER preview_valid AFTER INSERT ON batch_preview_assets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_preview_valid();

CREATE OR REPLACE FUNCTION so_transition_rules() RETURNS TABLE(transition_id text,domain text,from_state text,to_state text,target_table text,state_column text,event_column text) LANGUAGE sql IMMUTABLE AS $$ VALUES
('TRN-JOB-20','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-21','job','재시도대기','건너뜀','jobs','state','job_id'),
('TRN-EXC-12','exception','담당중','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-10','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-CON-01','connection','미연결','확인중','channel_connections','state','connection_id'),
('TRN-CON-02','connection','확인중','연결됨','channel_connections','state','connection_id'),
('TRN-CON-03','connection','확인중','연결실패','channel_connections','state','connection_id'),
('TRN-CON-04','connection','연결실패','확인중','channel_connections','state','connection_id'),
('TRN-CON-05','connection','연결됨','만료임박','channel_connections','state','connection_id'),
('TRN-CON-06','connection','만료임박','연결됨','channel_connections','state','connection_id'),
('TRN-CON-07','connection','만료임박','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-08','connection','연결됨','재인증필요','channel_connections','state','connection_id'),
('TRN-CON-09','connection','재인증필요','확인중','channel_connections','state','connection_id'),
('TRN-CON-10','connection','연결됨','해제됨','channel_connections','state','connection_id'),
('TRN-CON-11','connection','재인증필요','해제됨','channel_connections','state','connection_id'),
('TRN-JOB-01','job','예약됨','실행중','jobs','state','job_id'),
('TRN-JOB-02','job','예약됨','건너뜀','jobs','state','job_id'),
('TRN-JOB-03','job','예약됨','에이전트대기','jobs','state','job_id'),
('TRN-JOB-04','job','에이전트대기','실행중','jobs','state','job_id'),
('TRN-JOB-05','job','에이전트대기','건너뜀','jobs','state','job_id'),
('TRN-JOB-06','job','에이전트대기','실패','jobs','state','job_id'),
('TRN-JOB-07','job','실행중','성공','jobs','state','job_id'),
('TRN-JOB-08','job','실행중','부분성공','jobs','state','job_id'),
('TRN-JOB-09','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-JOB-10','job','재시도대기','실행중','jobs','state','job_id'),
('TRN-JOB-11','job','재시도대기','실패','jobs','state','job_id'),
('TRN-JOB-12','job','실행중','사람확인대기','jobs','state','job_id'),
('TRN-JOB-13','job','사람확인대기','실행중','jobs','state','job_id'),
('TRN-JOB-14','job','사람확인대기','실패','jobs','state','job_id'),
('TRN-JOB-15','job','실행중','결과확인필요','jobs','state','job_id'),
('TRN-JOB-16','job','결과확인필요','성공','jobs','state','job_id'),
('TRN-JOB-17','job','결과확인필요','실행중','jobs','state','job_id'),
('TRN-JOB-18','job','결과확인필요','실패','jobs','state','job_id'),
('TRN-JOB-19','job','실행중','재시도대기','jobs','state','job_id'),
('TRN-ORD-01','fulfillment','신규','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-02','fulfillment','신규','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-03','fulfillment','매칭필요','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-04','fulfillment','신규','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-05','fulfillment','발주대기','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-06','fulfillment','발주보류','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-07','fulfillment','발주보류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-08','fulfillment','발주대기','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-09','fulfillment','발주전송됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-10','fulfillment','발주전송됨','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-11','fulfillment','공급사확인','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-12','fulfillment','발주전송됨','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-13','fulfillment','공급사확인','출고중지요청','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-14','fulfillment','출고중지요청','출고중지됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-15','fulfillment','출고중지요청','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-16','fulfillment','발주전송됨','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-17','fulfillment','공급사확인','공급사불가','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-18','fulfillment','공급사불가','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-19','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-20','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-21','fulfillment','송장수령','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-22','fulfillment','송장수령','송장오류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-23','fulfillment','송장오류','송장수령','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-24','fulfillment','송장반영중','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-25','fulfillment','송장반영중','반영확인필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-26','fulfillment','반영확인필요','송장반영중','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-27','fulfillment','반영확인필요','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-28','fulfillment','출고중지됨','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-29','fulfillment','출고중지됨','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-30','fulfillment','출고중지요청','발주전송됨','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-31','fulfillment','송장수령','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-32','fulfillment','발송처리완료','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-33','fulfillment','이행중단','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-01','batch','차수열림','전송전확인','purchase_orders','state','batch_id'),
('TRN-PO-02','batch','전송전확인','검토대기','purchase_orders','state','batch_id'),
('TRN-PO-03','batch','전송전확인','전송중','purchase_orders','state','batch_id'),
('TRN-PO-04','batch','검토대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-05','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-06','batch','전송중','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-07','batch','전송중','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-08','batch','전달실패','전송중','purchase_orders','state','batch_id'),
('TRN-PO-09','batch','전송중','사람확인대기','purchase_orders','state','batch_id'),
('TRN-PO-10','batch','사람확인대기','전송중','purchase_orders','state','batch_id'),
('TRN-PO-11','batch','전달됨','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-12','batch','전달됨','무응답','purchase_orders','state','batch_id'),
('TRN-PO-13','batch','무응답','확인완료','purchase_orders','state','batch_id'),
('TRN-PO-14','batch','무응답','전송중','purchase_orders','state','batch_id'),
('TRN-PO-15','batch','전송전확인','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-16','batch','사람확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-17','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-18','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-19','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-20','batch','판매자발송대기','방확인대기','purchase_orders','state','batch_id'),
('TRN-PO-21','batch','방확인대기','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-22','batch','방확인대기','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-23','batch','판매자발송대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-24','batch','방확인대기','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-25','batch','전달실패','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-26','batch','확인완료','링크잠김','purchase_orders','state','batch_id'),
('TRN-PO-27','batch','링크잠김','링크만료','purchase_orders','state','batch_id'),
('TRN-PO-28','batch','전송중','판매자발송대기','purchase_orders','state','batch_id'),
('TRN-PO-29','batch','판매자발송대기','전달됨','purchase_orders','state','batch_id'),
('TRN-CAN-01','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-02','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-03','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-04','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-05','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-06','cancel','출고확인중','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-07','cancel','판매자확인필요','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-08','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-09','cancel','판매처처리가능','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-10','cancel','출고됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-17','cancel','감지됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-18','cancel','판매처처리가능','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-19','cancel','출고확인중','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-20','cancel','감지됨','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-21','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-22','cancel','출고됨','출고후취소확인','claims','cancel_state','claim_id'),
('TRN-CAN-23','cancel','감지됨','판매자전달대기','claims','cancel_state','claim_id'),
('TRN-CAN-24','cancel','판매자전달대기','출고확인중','claims','cancel_state','claim_id'),
('TRN-CAN-25','cancel','출고확인중','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-26','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-27','cancel','판매자전달대기','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-RET-01','return','접수감지','회수진행','claims','return_state','claim_id'),
('TRN-RET-02','return','회수진행','검수대기','claims','return_state','claim_id'),
('TRN-RET-03','return','검수대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-04','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-05','return','판매처처리대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-06','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-07','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-RET-08','return','재발송대기','판매처처리대기','claims','return_state','claim_id'),
('TRN-RET-09','return','판매처처리대기','거부완료','claims','return_state','claim_id'),
('TRN-RET-15','return','접수감지','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-16','return','회수진행','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-17','return','접수감지','판매자회수안내대기','claims','return_state','claim_id'),
('TRN-RET-18','return','판매자회수안내대기','회수진행','claims','return_state','claim_id'),
('TRN-RET-19','return','회수진행','판매처처리대기','claims','return_state','claim_id'),
('TRN-EXC-01','exception','열림','담당중','exceptions','state','exception_id'),
('TRN-EXC-02','exception','담당중','해결됨','exceptions','state','exception_id'),
('TRN-EXC-03','exception','담당중','열림','exceptions','state','exception_id'),
('TRN-EXC-04','exception','열림','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-05','exception','열림','긴급','exceptions','state','exception_id'),
('TRN-EXC-06','exception','긴급','담당중','exceptions','state','exception_id'),
('TRN-EXC-07','exception','긴급','자동해소됨','exceptions','state','exception_id'),
('TRN-EXC-08','exception','열림','미룸','exceptions','state','exception_id'),
('TRN-EXC-09','exception','미룸','열림','exceptions','state','exception_id'),
('TRN-EXC-10','exception','미룸','긴급','exceptions','state','exception_id'),
('TRN-EXC-11','exception','미룸','자동해소됨','exceptions','state','exception_id'),
('TRN-INT-01','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-INT-02','intake','확인필요','결제대기','intakes','state','intake_id'),
('TRN-INT-03','intake','결제대기','등록됨','intakes','state','intake_id'),
('TRN-INT-04','intake','확인필요','등록됨','intakes','state','intake_id'),
('TRN-INT-05','intake','확인필요','폐기됨','intakes','state','intake_id'),
('TRN-INT-06','intake','결제대기','폐기됨','intakes','state','intake_id'),
('TRN-INT-07','intake','접수됨','결제대기','intakes','state','intake_id'),
('TRN-INT-08','intake','접수됨','등록됨','intakes','state','intake_id'),
('TRN-INT-09','intake','접수됨','확인필요','intakes','state','intake_id'),
('TRN-MAP-01','listing','발견됨','제안있음','sales_listings','mapping_state','listing_id'),
('TRN-MAP-02','listing','발견됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-03','listing','제안있음','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-04','listing','제안있음','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-05','listing','연결됨','재확인필요','sales_listings','mapping_state','listing_id'),
('TRN-MAP-06','listing','재확인필요','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-07','listing','연결됨','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-AI-01','ai_task','대기','제안도착','ai_tasks','state','ai_task_id'),
('TRN-AI-02','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-AI-03','ai_task','제안도착','반영됨','ai_tasks','state','ai_task_id'),
('TRN-AI-04','ai_task','제안도착','폐기됨','ai_tasks','state','ai_task_id'),
('TRN-AI-05','ai_task','대기','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-06','ai_task','제안도착','만료','ai_tasks','state','ai_task_id'),
('TRN-AI-07','ai_task','대기','대기','ai_tasks','state','ai_task_id'),
('TRN-PRD-11','sale_option','판매옵션상세','판매옵션상세','sale_options','name','sale_option_id'),
('TRN-DEV-01','device','미등록','등록대기','runner_devices','state','device_id'),
('TRN-DEV-01','registration','미등록','등록대기','runner_registrations','state','registration_id'),
('TRN-DEV-02','device','등록대기','연결됨','runner_devices','state','device_id'),
('TRN-DEV-02','registration','등록대기','연결됨','runner_registrations','state','registration_id'),
('TRN-DEV-03','device','등록대기','미등록','runner_devices','state','device_id'),
('TRN-DEV-03','registration','등록대기','미등록','runner_registrations','state','registration_id'),
('TRN-DEV-04','device','연결됨','꺼짐','runner_devices','state','device_id'),
('TRN-DEV-05','device','꺼짐','연결됨','runner_devices','state','device_id'),
('TRN-DEV-06','device','연결됨','업데이트필요','runner_devices','state','device_id'),
('TRN-DEV-07','device','연결됨','회수됨','runner_devices','state','device_id'),
('TRN-DEV-08','device','업데이트필요','연결됨','runner_devices','state','device_id'),
('TRN-DEV-09','device','꺼짐','회수됨','runner_devices','state','device_id'),
('TRN-DEV-10','device','업데이트필요','회수됨','runner_devices','state','device_id'),
('TRN-DEV-11','device','꺼짐','업데이트필요','runner_devices','state','device_id')
$$;
CREATE FUNCTION so_input_referenced_value_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_TABLE_NAME='shipments' THEN
  IF EXISTS(SELECT 1 FROM job_input_targets WHERE seller_id=OLD.seller_id AND shipment_id=OLD.id)
   AND (NEW.fulfillment_id,NEW.revision,NEW.carrier_code,NEW.tracking_number_raw,NEW.tracking_number_key) IS DISTINCT FROM
       (OLD.fulfillment_id,OLD.revision,OLD.carrier_code,OLD.tracking_number_raw,OLD.tracking_number_key) THEN
   RAISE EXCEPTION '고정 입력이 참조하는 송장 값 불변: 새 송장 판 필요' USING ERRCODE='23514'; END IF;
 ELSE
  IF (EXISTS(SELECT 1 FROM job_input_snapshots WHERE seller_id=OLD.seller_id AND template_file_id=OLD.id) OR EXISTS(SELECT 1 FROM batch_preview_assets WHERE seller_id=OLD.seller_id AND asset_id=OLD.id))
   AND (NEW.object_key,NEW.content_hash,NEW.verified_media_type,NEW.verified_byte_size) IS DISTINCT FROM (OLD.object_key,OLD.content_hash,OLD.verified_media_type,OLD.verified_byte_size) THEN
   RAISE EXCEPTION '고정 입력/미리보기 파일 내용 identity 불변' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER input_shipment_value BEFORE UPDATE ON shipments FOR EACH ROW EXECUTE FUNCTION so_input_referenced_value_guard();
CREATE TRIGGER input_file_value BEFORE UPDATE ON file_assets FOR EACH ROW EXECUTE FUNCTION so_input_referenced_value_guard();

-- H/R47: 허용 전이의 조건은 실제 typed Job/입력과 사건에서 검사한다.
CREATE FUNCTION so_read_deadline_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NEW.domain='batch' AND NEW.to_state='전달됨' AND NOT EXISTS(SELECT 1 FROM purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id AND b.delivered_at=NEW.occurred_at AND b.delivery_evidence_event_id=NEW.id AND b.delivery_attempt_id IS NOT NULL) THEN RAISE EXCEPTION '전달 종결 사건의 원 시각/시도 기록 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-PO-11','TRN-PO-13') AND NOT EXISTS(SELECT 1 FROM purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id AND b.confirmed_at=NEW.occurred_at) THEN RAISE EXCEPTION '전체 확인 사건의 최초 시각 기록 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id='TRN-EXC-12' AND (NEW.actor_type<>'system' OR NEW.reason_code IS NULL OR length(NEW.reason_code)=0 OR NOT EXISTS(SELECT 1 FROM exceptions WHERE seller_id=NEW.seller_id AND id=NEW.exception_id AND resolved_at=NEW.occurred_at)) THEN RAISE EXCEPTION '일반 자동 해소의 system/이유/시각 근거 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-JOB-20','TRN-JOB-21') AND NOT EXISTS(
  SELECT 1 FROM jobs j JOIN job_input_snapshots x ON x.seller_id=j.seller_id AND x.job_id=j.id AND x.input_revision=j.input_revision
  WHERE j.seller_id=NEW.seller_id AND j.id=NEW.job_id AND j.read_write='read' AND j.method='api' AND j.execution_location='server'
   AND j.kind IN ('order.collect','claim.read','product.list') AND x.read_deadline_at IS NOT NULL AND clock_timestamp()>=x.read_deadline_at
   AND NEW.occurred_at>=x.read_deadline_at AND NEW.policy_revision=x.policy_revision AND NEW.reason_code='read_deadline_passed' AND NEW.actor_type='system') THEN
  RAISE EXCEPTION '읽기 만료 종결의 입력/기한/행위자/사유 위반' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER read_deadline_event AFTER INSERT ON state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_read_deadline_event();
CREATE FUNCTION so_collection_evidence() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE e exceptions; eid uuid; sid uuid; n integer; recovered integer; BEGIN
 eid:=(to_jsonb(NEW)->>CASE WHEN TG_TABLE_NAME='exceptions' THEN 'id' ELSE 'exception_id' END)::uuid; sid:=NEW.seller_id;
 SELECT * INTO e FROM exceptions WHERE seller_id=sid AND id=eid;
 IF e.id IS NULL THEN RETURN NULL; END IF;
 IF e.kind<>'collection_delayed' THEN
  IF EXISTS(SELECT 1 FROM exception_job_evidence WHERE seller_id=sid AND exception_id=eid) THEN RAISE EXCEPTION '수집 지연 외 Job 근거 금지' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 SELECT count(*) FILTER(WHERE role='opening_skip'),count(*) FILTER(WHERE role='resolving_success') INTO n,recovered FROM exception_job_evidence WHERE seller_id=sid AND exception_id=eid;
 IF n<>2 OR recovered<>(CASE WHEN e.state='자동해소됨' THEN 1 ELSE 0 END) THEN RAISE EXCEPTION '수집 지연 발생2/해소1 근거 필요' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM exception_job_evidence v JOIN jobs j ON j.seller_id=v.seller_id AND j.id=v.job_id JOIN state_events se ON se.seller_id=v.seller_id AND se.id=v.state_event_id
  WHERE v.seller_id=sid AND v.exception_id=eid AND (j.connection_id IS DISTINCT FROM e.cause_id OR j.kind<>e.read_operation_kind OR se.job_id IS DISTINCT FROM j.id
   OR (v.role='opening_skip' AND (se.transition_id NOT IN ('TRN-JOB-20','TRN-JOB-21') OR se.reason_code IS DISTINCT FROM 'read_deadline_passed' OR se.actor_type<>'system'))
   OR (v.role='resolving_success' AND se.to_state<>'성공'))) THEN RAISE EXCEPTION '수집 지연 Job/종류/원 사건 소속 위반' USING ERRCODE='23514'; END IF;
 IF TG_OP='INSERT' AND TG_TABLE_NAME='exceptions' AND NOT EXISTS(SELECT 1 FROM exception_job_evidence v JOIN state_events se ON se.seller_id=v.seller_id AND se.id=v.state_event_id
   WHERE v.seller_id=sid AND v.exception_id=eid AND v.role='opening_skip' AND se.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '두 번째 skip과 예외 발생은 같은 transaction' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='exception_job_evidence' AND to_jsonb(NEW)->>'role'='resolving_success' AND NOT EXISTS(SELECT 1 FROM state_events WHERE seller_id=sid AND id=(to_jsonb(NEW)->>'state_event_id')::uuid AND transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '성공과 자동 해소 근거는 같은 transaction' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER collection_evidence AFTER INSERT OR UPDATE ON exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_collection_evidence();
CREATE CONSTRAINT TRIGGER collection_evidence_child AFTER INSERT ON exception_job_evidence DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_collection_evidence();

-- R51/PR27: 종결 시각이 있는 쪽과 사건이 있는 쪽을 모두 검사한다. 과거 위반을 추정 보강하지 않는다.
ALTER TABLE state_events ADD COLUMN terminal_time_source text CHECK(terminal_time_source IN ('channel','collection_confirmation','shipment_confirmation'));
CREATE FUNCTION so_terminal_integrity(p_seller uuid,p_item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR (EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료')
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND f.ended_at IS NULL AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $$;
DO $$ DECLARE i record; BEGIN
 FOR i IN SELECT seller_id,id FROM order_items ORDER BY seller_id,id LOOP
  BEGIN PERFORM so_terminal_integrity(i.seller_id,i.id);
  EXCEPTION WHEN check_violation THEN RAISE EXCEPTION 'R51 적용 중단: 기존 종결/취소 원 사건 위반, 원 기록 조사 필요' USING ERRCODE='55000'; END;
 END LOOP;
END $$;
CREATE FUNCTION so_terminal_integrity_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE item uuid; f fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  IF NEW.domain<>'fulfillment' OR NEW.to_state NOT IN ('발송처리완료','이행중단') THEN
   IF NEW.terminal_time_source IS NOT NULL THEN RAISE EXCEPTION '종결 외 typed 시각 출처 금지' USING ERRCODE='23514'; END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
  item:=f.order_item_id;
  IF f.ended_at IS NOT NULL OR NEW.terminal_time_source IS NULL OR
   (NEW.to_state='발송처리완료' AND NEW.terminal_time_source<>'shipment_confirmation') OR
   (NEW.to_state='이행중단' AND NEW.terminal_time_source NOT IN ('channel','collection_confirmation')) THEN
   RAISE EXCEPTION '유효 이행/종결 시각 typed 출처 위반' USING ERRCODE='23514'; END IF;
  IF NEW.terminal_time_source='collection_confirmation' AND NOT EXISTS(SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
    WHERE c.seller_id=NEW.seller_id AND c.order_item_id=item AND ce.transition_id='TRN-CAN-01' AND ce.transaction_id=NEW.transaction_id AND c.observed_at=NEW.occurred_at) THEN
   RAISE EXCEPTION '최초 취소 확인 수집 시각/사건 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER terminal_integrity_fulfillment AFTER INSERT OR UPDATE ON fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_terminal_integrity_trigger();
CREATE CONSTRAINT TRIGGER terminal_integrity_claim AFTER INSERT OR UPDATE ON claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_terminal_integrity_trigger();
CREATE CONSTRAINT TRIGGER terminal_integrity_event AFTER INSERT ON state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION so_terminal_integrity_trigger();


-- R49-1: 사용자 GUC는 manual capability가 아니다. 별도 app EXECUTE 진입점만 수동을 받는다.
DO $$ BEGIN IF pg_has_role('sellerorder_cleanup','sellerorder_app','MEMBER') THEN
 RAISE EXCEPTION 'cleanup→app membership 제거 후 적용' USING ERRCODE='55000'; END IF; END $$;
ALTER FUNCTION so_discard_intake(uuid,text) RENAME TO so_discard_intake_owner;
REVOKE ALL ON FUNCTION so_discard_intake_owner(uuid,text) FROM PUBLIC,sellerorder_app,sellerorder_cleanup;
CREATE FUNCTION so_discard_intake(p_id uuid,p_mode text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF p_mode IS NULL OR p_mode NOT IN ('auto','payment') THEN RAISE EXCEPTION '자동 정리는 auto/payment만 허용' USING ERRCODE='42501'; END IF;
 RETURN so_discard_intake_owner(p_id,p_mode);
END $$;
CREATE FUNCTION so_discard_intake_manual(p_id uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM sellers WHERE id=so_seller_id() AND owner_user_id=so_user_id()) THEN RAISE EXCEPTION '판매자 owner만 수동 폐기' USING ERRCODE='42501'; END IF;
 RETURN so_discard_intake_owner(p_id,'manual');
END $$;
GRANT EXECUTE ON FUNCTION so_discard_intake(uuid,text) TO sellerorder_cleanup,sellerorder_app;
GRANT EXECUTE ON FUNCTION so_discard_intake_manual(uuid) TO sellerorder_app;
CREATE FUNCTION so_assert_retention_account_boundary(s uuid) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_retention_delete_scope') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION 'owner 삭제 집합 필요' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name IN ('account_closure_requests','account_closure_attempts'))
    OR EXISTS(SELECT 1 FROM account_closure_requests c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='command_receipts' AND x.id=c.owner_receipt_id WHERE c.seller_id=s) THEN
    RAISE EXCEPTION '계정 종료가 공유하는 receipt/부모는 주문 파기 집합에 포함 금지' USING ERRCODE='55000'; END IF;
END $$;
CREATE OR REPLACE FUNCTION so_purge_record_primitive(p_kind text,p_id uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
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
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL)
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
END $$;
COMMENT ON FUNCTION so_purge_record_primitive(text,uuid) IS 'T277-17 R49: 기존 보관 migration의 명시107개 FK는 지연 NO ACTION이며 RESTRICT가 아니다. 같은 transaction의 부모 삭제/동일 키 재삽입은 최종 참조가 유효하면 허용된다. 비대상 RESTRICT는 유지. 계정 종료 receipt는 집합 포함 여부와 무관하게55000. 공개 전체 기록 파기는 T277-27 gate 유지.';

-- draft.5/R54: 공통 일정 PUT의 필드+배열 변경은 정확히 한 번, no-op은 0번이다.
REVOKE INSERT,UPDATE,DELETE ON schedule_settings,schedule_default_slots FROM sellerorder_app;
DROP TRIGGER z_mutation_propagate ON schedule_settings;
DROP TRIGGER z_mutation_propagate ON schedule_default_slots;
CREATE FUNCTION so_schedule_revision_authorized(p_id uuid,p_old bigint,p_new bigint) RETURNS boolean LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF current_user<>'sellerorder_owner' OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_schedule_write_context') AND relowner='sellerorder_owner'::regrole) THEN RETURN false; END IF;
 RETURN EXISTS(SELECT 1 FROM pg_temp.so_schedule_write_context WHERE root_id=p_id AND before_revision=p_old AND after_revision=p_new AND transaction_id=pg_current_xact_id());
END $$;
CREATE FUNCTION so_write_schedule_settings(p_settings uuid,p_expected bigint,p_start time,p_end time,p_next_day boolean,p_times text[]) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE r schedule_settings; old_times text[]; BEGIN
 IF p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740991 THEN RAISE EXCEPTION '공통 일정 CAS 판 필요' USING ERRCODE='40001'; END IF;
 IF p_times IS NULL OR cardinality(p_times) NOT BETWEEN 1 AND 24 OR array_ndims(p_times)<>1
  OR EXISTS(SELECT 1 FROM unnest(p_times) t WHERE t IS NULL OR octet_length(t)<>5 OR t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  OR (SELECT count(DISTINCT t) FROM unnest(p_times) t)<>cardinality(p_times) THEN
  RAISE EXCEPTION '기본 시각 배열 형식/중복 위반' USING ERRCODE='23514'; END IF;
 IF p_settings IS NULL THEN
  IF p_expected<>0 THEN RAISE EXCEPTION '새 공통 일정 CAS 충돌' USING ERRCODE='40001'; END IF;
  BEGIN
   INSERT INTO schedule_settings(seller_id,timezone,start_local,end_local,ends_next_day)
    VALUES(so_seller_id(),'Asia/Seoul',p_start,p_end,p_next_day) RETURNING * INTO r;
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION '최초 공통 일정 CAS 충돌' USING ERRCODE='40001'; END;
 ELSE
  SELECT * INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION '일정 root 없음' USING ERRCODE='42501'; END IF;
  IF r.mutation_revision<>p_expected THEN RAISE EXCEPTION '공통 일정 CAS 충돌' USING ERRCODE='40001'; END IF;
 END IF;
 SELECT array_agg(to_char(local_time,'HH24:MI') ORDER BY position) INTO old_times FROM schedule_default_slots WHERE seller_id=r.seller_id AND settings_id=r.id;
 IF old_times IS NOT DISTINCT FROM p_times AND (r.start_local,r.end_local,r.ends_next_day) IS NOT DISTINCT FROM (p_start,p_end,p_next_day) THEN RETURN r.mutation_revision; END IF;
 IF old_times IS DISTINCT FROM p_times THEN
  DELETE FROM schedule_default_slots WHERE seller_id=r.seller_id AND settings_id=r.id;
  INSERT INTO schedule_default_slots(seller_id,settings_id,position,local_time) SELECT r.seller_id,r.id,n,t::time FROM unnest(p_times) WITH ORDINALITY x(t,n);
 END IF;
 UPDATE schedule_settings SET start_local=p_start,end_local=p_end,ends_next_day=p_next_day WHERE id=r.id;
 IF to_regclass('pg_temp.so_schedule_write_context') IS NULL THEN
  CREATE TEMP TABLE so_schedule_write_context(root_id uuid PRIMARY KEY,before_revision bigint,after_revision bigint,transaction_id xid8) ON COMMIT DROP;
 ELSIF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_schedule_write_context') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION '공통 일정 owner 쓰기 문맥 필요' USING ERRCODE='42501'; END IF;
 INSERT INTO pg_temp.so_schedule_write_context VALUES(r.id,r.mutation_revision,so_mutation_next(r.mutation_revision),pg_current_xact_id());
 UPDATE schedule_settings SET mutation_revision=so_mutation_next(mutation_revision) WHERE id=r.id;
 DELETE FROM pg_temp.so_schedule_write_context WHERE root_id=r.id;
 RETURN so_mutation_next(r.mutation_revision);
END $$;
CREATE OR REPLACE FUNCTION so_set_schedule_defaults(p_settings uuid,p_expected bigint,p_times text[]) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE r schedule_settings; BEGIN
 SELECT * INTO r FROM schedule_settings WHERE seller_id=so_seller_id() AND id=p_settings FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION '일정 root 없음' USING ERRCODE='42501'; END IF;
 RETURN so_write_schedule_settings(r.id,p_expected,r.start_local,r.end_local,r.ends_next_day,p_times);
END $$;
GRANT EXECUTE ON FUNCTION so_write_schedule_settings(uuid,bigint,time,time,boolean,text[]) TO sellerorder_app;
CREATE FUNCTION so_assert_mutation_revisions(p_tables text[],p_ids uuid[],p_expected bigint[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE r record; actual bigint; BEGIN
 IF p_expected IS NULL OR cardinality(p_expected) IS DISTINCT FROM cardinality(p_ids) OR EXISTS(SELECT 1 FROM unnest(p_expected) v WHERE v IS NULL OR v NOT BETWEEN 0 AND 9007199254740991) THEN
  RAISE EXCEPTION 'CAS 판 집합 위반' USING ERRCODE='23514'; END IF;
 PERFORM so_lock_mutation_roots(p_tables,p_ids);
 FOR r IN SELECT * FROM unnest(p_tables,p_ids,p_expected) x(t,id,v) LOOP
  EXECUTE format('SELECT mutation_revision FROM public.%I WHERE seller_id=$1 AND id=$2',r.t) INTO actual USING so_seller_id(),r.id;
  IF actual IS DISTINCT FROM r.v THEN RAISE EXCEPTION 'root CAS 충돌' USING ERRCODE='40001',CONSTRAINT='so_mutation_cas'; END IF;
 END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION so_assert_mutation_revisions(text[],uuid[],bigint[]) TO sellerorder_app;

CREATE FUNCTION so_supplier_scope_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF TG_OP='INSERT' AND NEW.method IS NULL THEN RAISE EXCEPTION '신규 공급처 연결 방식 필요' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' AND (NEW.supplier_id<>OLD.supplier_id OR (OLD.method IS NOT NULL AND NEW.method IS DISTINCT FROM OLD.method)
  OR (OLD.external_account_id IS NOT NULL AND NEW.external_account_id IS DISTINCT FROM OLD.external_account_id)) THEN
  RAISE EXCEPTION '다른 계정/방식은 옛 scope를 보존한 새 연결' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER supplier_scope_identity BEFORE INSERT OR UPDATE ON supplier_connections FOR EACH ROW EXECUTE FUNCTION so_supplier_scope_identity();

CREATE FUNCTION so_job_enqueue_stamp() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 NEW.enqueue_transaction_id:=pg_current_xact_id(); RETURN NEW;
END $$;
CREATE TRIGGER job_enqueue_stamp BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION so_job_enqueue_stamp();
CREATE INDEX g09_target_item ON job_input_targets(seller_id,order_item_id);
CREATE INDEX g09_target_shipment ON job_input_targets(seller_id,fulfillment_id,shipment_id);
CREATE INDEX g09_evidence_job ON exception_job_evidence(seller_id,job_id,state_event_id);
CREATE INDEX g09_report_command ON runner_scope_login_reports(seller_id,command_id);
CREATE INDEX g09_preview_asset ON batch_preview_assets(seller_id,asset_id);

CREATE FUNCTION so_g09_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ DECLARE parent_ok boolean; BEGIN
 IF TG_OP='DELETE' AND current_user='sellerorder_owner' AND so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN
  IF TG_TABLE_NAME IN ('job_input_snapshots','job_input_statuses','job_input_targets','job_target_observations') THEN
   SELECT EXISTS(SELECT 1 FROM pg_temp.so_retention_delete_scope WHERE table_name='jobs' AND id=OLD.job_id) INTO parent_ok;
   IF NOT parent_ok THEN RAISE EXCEPTION '공유 Job의 고정 입력 일부 삭제 금지: T277-27 관계 분리 필요' USING ERRCODE='55000'; END IF;
  END IF;
  RETURN OLD;
 END IF;
 RAISE EXCEPTION '불변 입력/근거 수정·삭제 금지' USING ERRCODE='23514';
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['job_input_snapshots','job_input_statuses','job_input_targets','job_target_observations','exception_job_evidence','batch_preview_assets'] LOOP
 EXECUTE format('DROP TRIGGER immutable_g09 ON %I',t);
 EXECUTE format('CREATE TRIGGER immutable_g09 BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION so_g09_immutable()',t);
END LOOP; END $$;

ALTER TABLE jobs ADD CONSTRAINT g09_kind_access CHECK(
 (kind IN ('order.collect','claim.read','product.list','supplier.tracking') AND read_write='read') OR
 (kind IN ('order.ack','shipment.write','shipment.update','supplier.upload') AND read_write='write') OR
 kind NOT IN ('order.collect','claim.read','product.list','supplier.tracking','order.ack','shipment.write','shipment.update','supplier.upload'));

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION 'G09 migration의 down 금지: 후속 roll-forward 필요' USING ERRCODE='55000'; END $$;
