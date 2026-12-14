-- migrate:up
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SET LOCAL ROLE sellerorder_owner;

-- Existing facts are never repaired by a migration. Legacy recording/effective times may differ.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.option_cost_versions WHERE NOT isfinite(recorded_at) OR (effective_from IS NOT NULL AND NOT isfinite(effective_from)))
 OR EXISTS(SELECT 1 FROM public.option_cost_versions GROUP BY seller_id,sale_option_id HAVING count(*) FILTER(WHERE initial_backfill)<>1)
 OR EXISTS(SELECT 1 FROM public.option_cost_versions c JOIN public.option_cost_versions i
   ON (i.seller_id,i.sale_option_id)=(c.seller_id,c.sale_option_id) AND i.initial_backfill
   WHERE NOT c.initial_backfill AND c.effective_from<=i.recorded_at) THEN
  RAISE EXCEPTION '공급가 사전점검: 최초판/유효경계 근거 불일치, 보정 금지' USING ERRCODE='55000';
 END IF;
END $$;

ALTER TABLE public.option_cost_versions ADD COLUMN value_state text NOT NULL DEFAULT 'value';
ALTER TABLE public.option_cost_versions ADD COLUMN cost_contract_revision text;
ALTER TABLE public.option_cost_versions ALTER COLUMN amount_krw DROP NOT NULL;
ALTER TABLE public.option_cost_versions ADD CONSTRAINT cost_value_state CHECK(
 (value_state='value' AND amount_krw IS NOT NULL AND amount_krw>=0)
 OR (value_state='cleared' AND amount_krw IS NULL AND NOT initial_backfill AND effective_from IS NOT NULL));
ALTER TABLE public.option_cost_versions ADD CONSTRAINT cost_contract_shape CHECK(
 (cost_contract_revision IS NULL AND value_state='value') OR
 (cost_contract_revision IS NOT NULL AND cost_contract_revision='SUPPLY-COST-1'
  AND isfinite(recorded_at) AND (effective_from IS NULL OR isfinite(effective_from))
  AND (amount_krw IS NULL OR amount_krw BETWEEN 0 AND 9007199254740991)
  AND (initial_backfill OR (effective_from IS NOT NULL AND effective_from=recorded_at))));

CREATE FUNCTION public.so_cost_boundary(p_previous timestamptz,p_at timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF p_at IS NULL OR NOT isfinite(p_at) OR (p_previous IS NOT NULL AND (NOT isfinite(p_previous) OR p_at<=p_previous)) THEN
  RAISE EXCEPTION '공급가 서버 시각 경계 재시도' USING ERRCODE='40001';
 END IF;
END $$;

CREATE FUNCTION public.so_option_cost_insert_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE c record; BEGIN
 IF to_regclass('pg_temp.so_cost_write_context') IS NULL OR NOT EXISTS(
  SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_cost_write_context') AND relowner='sellerorder_owner'::regrole) THEN
  RAISE EXCEPTION 'so_option_cost_insert_guard: 제한 쓰기 문맥 필요' USING ERRCODE='23514';
 END IF;
 SELECT * INTO c FROM pg_temp.so_cost_write_context WHERE cost_id=NEW.id AND transaction_id=pg_current_xact_id();
 IF NOT FOUND OR (NEW.seller_id,NEW.sale_option_id,NEW.approved_by,NEW.amount_krw,NEW.recorded_at,NEW.effective_from,NEW.initial_backfill,NEW.value_state)
  IS DISTINCT FROM (c.seller_id,c.option_id,c.approved_by,c.amount_krw,c.event_at,CASE WHEN c.initial_backfill THEN NULL::timestamptz ELSE c.event_at END,c.initial_backfill,CASE WHEN c.amount_krw IS NULL THEN 'cleared' ELSE 'value' END) THEN
  RAISE EXCEPTION 'so_option_cost_insert_guard: 서버 사건/승인 대표/값 불일치' USING ERRCODE='23514';
 END IF;
 NEW.cost_contract_revision:='SUPPLY-COST-1';
 RETURN NEW;
END $$;
CREATE TRIGGER cost_insert_guard BEFORE INSERT ON public.option_cost_versions FOR EACH ROW EXECUTE FUNCTION public.so_option_cost_insert_guard();

CREATE FUNCTION public.so_write_option_cost(p_option uuid,p_expected bigint,p_amount bigint)
RETURNS TABLE(cost_version_id uuid,mutation_revision bigint,changed boolean,amount_krw bigint,value_state text,recorded_at text,effective_from text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE sid uuid:=public.so_seller_id(); approver uuid; o public.sale_options; v public.option_cost_versions;
 tables_before text[]; ids_before uuid[]; tables_after text[]; ids_after uuid[];
 j jsonb; stamp timestamptz; previous_at timestamptz; first_value boolean; new_id uuid; did_change boolean:=false;
BEGIN
 -- R67: seller scope and its representative only; request authentication belongs to AUTH-1.
 SELECT s.owner_user_id INTO approver FROM public.sellers s WHERE s.id=sid;
 IF sid IS NULL OR approver IS NULL OR NOT EXISTS(SELECT 1 FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option) THEN
  RAISE EXCEPTION 'so_write_option_cost: 판매자/옵션 문맥 불일치' USING ERRCODE='42501';
 END IF;
 IF p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 9007199254740991 THEN
  RAISE EXCEPTION 'so_write_option_cost: CAS 판 형식 필요' USING ERRCODE='23514'; END IF;
 IF p_amount IS NOT NULL AND p_amount NOT BETWEEN 0 AND 9007199254740991 THEN
  RAISE EXCEPTION 'so_write_option_cost: 공급가 안전 정수 범위' USING ERRCODE='23514'; END IF;
 j:=jsonb_build_object('seller_id',sid,'sale_option_id',p_option);
 SELECT array_agg(root_table ORDER BY public.so_mutation_rank(root_table),root_id),array_agg(root_id ORDER BY public.so_mutation_rank(root_table),root_id)
 INTO tables_before,ids_before FROM public.so_mutation_targets('option_cost_versions',j,ARRAY['sale_option_id','amount_krw','effective_from','initial_backfill']);
 PERFORM public.so_lock_mutation_roots(tables_before,ids_before);
 SELECT array_agg(root_table ORDER BY public.so_mutation_rank(root_table),root_id),array_agg(root_id ORDER BY public.so_mutation_rank(root_table),root_id)
 INTO tables_after,ids_after FROM public.so_mutation_targets('option_cost_versions',j,ARRAY['sale_option_id','amount_krw','effective_from','initial_backfill']);
 IF (tables_before,ids_before) IS DISTINCT FROM (tables_after,ids_after) THEN
  RAISE EXCEPTION 'so_write_option_cost: 영향 root 집합 재시도' USING ERRCODE='40001'; END IF;
 SELECT * INTO o FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option FOR UPDATE;
 IF o.id IS NULL THEN RAISE EXCEPTION 'so_write_option_cost: 옵션 없음' USING ERRCODE='42501'; END IF;
 IF o.mutation_revision<>p_expected THEN
  RAISE EXCEPTION 'so_write_option_cost: 옵션 CAS 충돌' USING ERRCODE='40001',DETAIL=o.mutation_revision::text; END IF;
 SELECT * INTO v FROM public.option_cost_versions c WHERE c.seller_id=sid AND c.sale_option_id=p_option ORDER BY c.effective_from DESC NULLS LAST LIMIT 1;
 first_value:=v.id IS NULL;
 IF v.amount_krw IS DISTINCT FROM p_amount THEN
  SELECT max(greatest(c.recorded_at,c.effective_from)) INTO previous_at FROM public.option_cost_versions c WHERE c.seller_id=sid AND c.sale_option_id=p_option;
  stamp:=clock_timestamp();
  PERFORM public.so_cost_boundary(previous_at,stamp);
  IF to_regclass('pg_temp.so_cost_write_context') IS NULL THEN
   CREATE TEMP TABLE so_cost_write_context(cost_id uuid PRIMARY KEY,seller_id uuid,option_id uuid,approved_by uuid,amount_krw bigint,event_at timestamptz,initial_backfill boolean,transaction_id xid8) ON COMMIT DROP;
  ELSIF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass('pg_temp.so_cost_write_context') AND relowner='sellerorder_owner'::regrole) THEN
   RAISE EXCEPTION 'so_write_option_cost: owner 쓰기 문맥 필요' USING ERRCODE='42501';
  END IF;
  new_id:=gen_random_uuid();
  INSERT INTO pg_temp.so_cost_write_context VALUES(new_id,sid,p_option,approver,p_amount,stamp,first_value,pg_current_xact_id());
  INSERT INTO public.option_cost_versions(id,seller_id,sale_option_id,approved_by,amount_krw,recorded_at,effective_from,initial_backfill,value_state,created_at,updated_at)
   VALUES(new_id,sid,p_option,approver,p_amount,stamp,CASE WHEN first_value THEN NULL ELSE stamp END,first_value,CASE WHEN p_amount IS NULL THEN 'cleared' ELSE 'value' END,stamp,stamp) RETURNING * INTO v;
  DELETE FROM pg_temp.so_cost_write_context WHERE cost_id=new_id;
  did_change:=true;
 END IF;
 RETURN QUERY SELECT v.id,x.mutation_revision,did_change,v.amount_krw,v.value_state,
  to_char(v.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(v.effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
 FROM public.sale_options x WHERE x.seller_id=sid AND x.id=p_option;
END $$;

CREATE FUNCTION public.so_option_cost_at(p_option uuid,p_paid_at timestamptz)
RETURNS TABLE(cost_version_id uuid,amount_krw bigint,value_state text,recorded_at text,effective_from text)
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT c.id,c.amount_krw,c.value_state,
  to_char(c.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  to_char(c.effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
 FROM public.option_cost_versions c WHERE c.seller_id=public.so_seller_id() AND c.sale_option_id=p_option
  AND p_paid_at IS NOT NULL AND (c.initial_backfill OR c.effective_from<=p_paid_at)
 ORDER BY c.effective_from DESC NULLS LAST LIMIT 1
$$;

REVOKE INSERT ON public.option_cost_versions FROM sellerorder_app;
REVOKE ALL ON FUNCTION public.so_cost_boundary(timestamptz,timestamptz),public.so_option_cost_insert_guard(),public.so_write_option_cost(uuid,bigint,bigint),public.so_option_cost_at(uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_write_option_cost(uuid,bigint,bigint),public.so_option_cost_at(uuid,timestamptz) TO sellerorder_app;

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '공급가 이력 계약은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
