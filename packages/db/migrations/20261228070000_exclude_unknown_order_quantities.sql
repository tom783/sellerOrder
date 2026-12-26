-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE FUNCTION public.so_exclude_unknown_order_quantities(
 p_batch uuid, p_expected bigint, p_policy_revision text, p_correlation_id uuid
) RETURNS TABLE(excluded_order_item_ids uuid[], remaining_count integer, mutation_revision bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
 sid uuid:=public.so_seller_id();
 batch public.purchase_orders;
 root_tables text[];
 root_ids uuid[];
 candidate record;
 safe_line_ids uuid[];
 open_line_ids uuid[];
 included_line_ids uuid[];
 checked timestamptz;
 run_version bigint;
BEGIN
 IF nullif(btrim(p_policy_revision),'') IS NULL OR p_correlation_id IS NULL THEN
  RAISE EXCEPTION '제외 사건의 정책판과 요청 ID 필요' USING ERRCODE='23514';
 END IF;
 SELECT b.* INTO batch FROM public.purchase_orders b WHERE b.seller_id=sid AND b.id=p_batch;
 IF NOT FOUND THEN RAISE EXCEPTION '차수 범위 밖' USING ERRCODE='42501'; END IF;

 -- 주문에 딸린 다른 차수까지 잠근다. 줄 추가·이동도 같은 주문과 차수의 판을 올린다.
 -- 바로 이어지는 양식 고정에 필요한 상품과 옵션도 차수보다 먼저 잠근다.
 SELECT array_agg(root_table ORDER BY public.so_mutation_rank(root_table),root_id),
        array_agg(root_id ORDER BY public.so_mutation_rank(root_table),root_id)
 INTO root_tables,root_ids FROM (
  SELECT * FROM public.so_mutation_targets('purchase_orders',to_jsonb(batch),ARRAY[]::text[])
  UNION SELECT 'suppliers',batch.supplier_id
  UNION
  SELECT r.root_table,r.root_id
   FROM public.po_lines l JOIN public.order_items i ON (i.seller_id,i.id)=(l.seller_id,l.order_item_id)
   JOIN public.sale_options o ON (o.seller_id,o.id)=(i.seller_id,i.sale_option_id)
   CROSS JOIN LATERAL (VALUES ('sale_options',o.id),('products',o.product_id)) r(root_table,root_id)
   WHERE l.seller_id=sid AND l.batch_id=p_batch AND l.ended_at IS NULL
 ) roots;
 PERFORM public.so_lock_mutation_roots(root_tables,root_ids);

 SELECT b.* INTO batch FROM public.purchase_orders b WHERE b.seller_id=sid AND b.id=p_batch;
 IF batch.mutation_revision IS DISTINCT FROM p_expected OR batch.state IS DISTINCT FROM '차수열림'
   OR num_nonnulls(batch.frozen_at,batch.delivered_at,batch.template_snapshot_id)>0 THEN
  RAISE EXCEPTION '열린 차수의 수량 확인 전제 판이 바뀜'
   USING ERRCODE='40001', CONSTRAINT='batch_quantity_check_revision';
 END IF;

 excluded_order_item_ids:='{}';
 FOR candidate IN
  SELECT DISTINCT i.id AS item_id,f.id AS run_id,f.version
  FROM public.po_lines l
  JOIN public.order_items i ON (i.seller_id,i.id)=(l.seller_id,l.order_item_id)
  JOIN public.fulfillment_runs f ON (f.seller_id,f.id)=(l.seller_id,l.fulfillment_id)
  WHERE l.seller_id=sid AND l.batch_id=p_batch AND l.ended_at IS NULL
   AND f.ended_at IS NULL AND f.state='발주대기'
   AND i.quantity_unit='listing' AND i.sale_option_id IS NOT NULL AND i.mapping_rule_id IS NULL
   AND public.so_self_line_kept(sid,l.id)
   AND NOT public.so_batch_maybe_sent(sid,p_batch,i.id,'infinity')
   AND NOT public.so_run_left_sent(sid,f.id)
  ORDER BY i.id
 LOOP
  -- 활성 배정은 하나지만, 한 이행의 끝나지 않은 줄은 여러 차수에 있을 수 있다.
  -- 배수는 이행이 따르는 주문의 값이므로 아직 열린 차수의 해당 이행 줄을 함께 끝낸다.
  SELECT array_agg(l.id),
         array_agg(l.id) FILTER (WHERE l.ended_at IS NULL),
         array_agg(l.id) FILTER (WHERE l.ended_at IS NULL AND public.so_self_line_kept(sid,l.id))
  INTO safe_line_ids,open_line_ids,included_line_ids
  FROM public.po_lines l
  JOIN public.purchase_orders b ON (b.seller_id,b.id)=(l.seller_id,l.batch_id)
  WHERE l.seller_id=sid AND l.fulfillment_id=candidate.run_id
   AND b.state='차수열림' AND num_nonnulls(b.frozen_at,b.delivered_at,b.template_snapshot_id)=0
   AND NOT public.so_batch_maybe_sent(sid,b.id,l.order_item_id,'infinity');

  checked:=clock_timestamp();
  UPDATE public.po_lines SET ended_at=checked,updated_at=checked
   WHERE seller_id=sid AND id=ANY(open_line_ids);
  DELETE FROM public.po_assignments a
   WHERE a.seller_id=sid AND a.fulfillment_id=candidate.run_id AND a.line_id=ANY(safe_line_ids);
  INSERT INTO public.po_exclusions(seller_id,batch_id,order_item_id,line_id,reason,checked_at)
   SELECT sid,l.batch_id,l.order_item_id,l.id,'quantity_unknown',checked
   FROM public.po_lines l WHERE l.seller_id=sid AND l.id=ANY(included_line_ids)
   ON CONFLICT ON CONSTRAINT po_exclusions_line_once DO UPDATE
   SET reason=excluded.reason,checked_at=excluded.checked_at,override_by=NULL,override_at=NULL,updated_at=checked;

  excluded_order_item_ids:=array_append(excluded_order_item_ids,candidate.item_id);
  -- 준비를 시작했거나 확정한 다른 차수의 줄과 배정은 그 차수에서 처리한다.
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=sid AND l.fulfillment_id=candidate.run_id AND l.ended_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=sid AND a.fulfillment_id=candidate.run_id) THEN
   CONTINUE;
  END IF;

  UPDATE public.fulfillment_runs f SET state='매칭필요',supplier_id=NULL,version=f.version+1,updated_at=checked
   WHERE f.seller_id=sid AND f.id=candidate.run_id AND f.version=candidate.version AND f.state='발주대기'
   RETURNING f.version INTO run_version;
  IF NOT FOUND THEN RAISE EXCEPTION '발주 수량 확인 중 이행이 바뀜' USING ERRCODE='40001'; END IF;
  INSERT INTO public.state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,
   reason_code,occurred_at,policy_revision,correlation_id,aggregate_version)
   VALUES(sid,'fulfillment',candidate.run_id,'TRN-ORD-35','발주대기','매칭필요','system',
    'quantity_unknown',checked,p_policy_revision,p_correlation_id,run_version);
 END LOOP;

 remaining_count:=cardinality(public.so_handoff_open_items(sid,p_batch));
 SELECT b.mutation_revision INTO mutation_revision FROM public.purchase_orders b WHERE b.seller_id=sid AND b.id=p_batch;
 RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION public.so_exclude_unknown_order_quantities(uuid,bigint,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_exclude_unknown_order_quantities(uuid,bigint,text,uuid) TO sellerorder_app;

CREATE OR REPLACE FUNCTION public.so_line_left_out(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.id=p_line
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')
    -- 보내기를 시작한 뒤나 옮기면서 적은 제외는 근거가 되지 않는다.
    AND (x.created_at<coalesce((SELECT min(e.recorded_at) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state IN ('전송중','확인완료')),transaction_timestamp())
    -- 같은 transaction의 전송전확인보다 먼저 배수 미상으로 끝낸 줄은 발주에서 빠진 근거다.
    OR (greatest(l.ended_at,x.created_at)<(SELECT min(e.recorded_at) FROM public.state_events e
      WHERE e.seller_id=p_seller AND e.batch_id=l.batch_id AND e.transition_id='TRN-PO-01')
     AND EXISTS(SELECT 1 FROM public.state_events e
      WHERE e.seller_id=p_seller AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-35'
       AND e.actor_type='system' AND e.reason_code='quantity_unknown' AND e.occurred_at=l.ended_at)))) END);
END $$;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

DROP FUNCTION public.so_exclude_unknown_order_quantities(uuid,bigint,text,uuid);

CREATE OR REPLACE FUNCTION public.so_line_left_out(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.id=p_line
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')
    -- 보내기를 시작한 뒤나 옮기면서 적은 제외는 근거가 되지 않는다.
    AND x.created_at<coalesce((SELECT min(e.recorded_at) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state IN ('전송중','확인완료')),transaction_timestamp())) END);
END $$;
