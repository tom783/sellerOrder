-- 서버(T277-183·196·197·199)가 할 계산의 시험 대역이다. migration에 넣지 않으며 제품 코드가 아니다. 격리 PG17 전용. dispatch-calendar-fixture.ts가 소유자 역할로 한 번 올린다.
-- 다음 발주 시각의 원본은 packages/server/src/dispatch-calendar.ts다. 여기서는 옮기기와 다시 싣기를 DB 안에서 시험하려고 같은 규칙(DB.md §27.3)을 SQL로 적는다.
CREATE FUNCTION so_closed_on(p_closed jsonb, d date) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
 SELECT EXISTS(SELECT 1 FROM jsonb_array_elements(p_closed) c WHERE CASE c->>'day_rule'
  WHEN 'month_day' THEN extract(day FROM d)=(c->>'month_day')::int
  WHEN 'month_last_day' THEN extract(day FROM d+1)=1
  WHEN 'month_weekday' THEN extract(isodow FROM d)=(c->>'weekday')::int AND CASE WHEN (c->>'week_ordinal')::int=-1 THEN extract(month FROM d+7)<>extract(month FROM d) ELSE (extract(day FROM d)::int+6)/7=(c->>'week_ordinal')::int END
  WHEN 'dates' THEN d BETWEEN (c->>'starts_on')::date AND (c->>'ends_on')::date END) $$;
CREATE FUNCTION so_slot_times(p_slots jsonb, d date) RETURNS time[] LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
 SELECT coalesce(array_agg(DISTINCT (s->>'time')::time ORDER BY (s->>'time')::time),'{}') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_slots)='array' THEN p_slots ELSE '[]' END) s
 WHERE (s->>'weekdays')::int & (1<<(extract(isodow FROM d)::int-1))<>0 $$;
CREATE FUNCTION so_dispatch_times_on(p_rules jsonb, d date) RETURNS time[] LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','public' AS $$
DECLARE base time[]; own time[]; prior date:=d-1; BEGIN
 IF so_closed_on(p_rules->'closed',d) THEN RETURN '{}'; END IF;
 IF jsonb_typeof(p_rules->'supplier')='null' THEN RETURN so_slot_times(p_rules->'own',d); END IF;
 base:=so_slot_times(p_rules->'supplier',d);
 IF cardinality(base)=0 OR jsonb_typeof(p_rules->'own')='null' THEN RETURN base; END IF;
 own:=so_slot_times(p_rules->'own',d);
 IF cardinality(own)>0 THEN RETURN ARRAY(SELECT DISTINCT least(t,base[cardinality(base)]) x FROM unnest(own) t ORDER BY x); END IF;
 -- 바로 앞의 발주하지 않는 날들에 따로 정한 시각이 있었으면 이날 공급처의 첫 시각으로 온다.
 WHILE prior>d-367 AND (so_closed_on(p_rules->'closed',prior) OR cardinality(so_slot_times(p_rules->'supplier',prior))=0) LOOP
  IF cardinality(so_slot_times(p_rules->'own',prior))>0 THEN RETURN base[1:1]; END IF;
  prior:=prior-1;
 END LOOP;
 RETURN '{}';
END $$;
-- p_base는 주문이 온 때, p_now는 지금이다. 결과는 언제나 둘보다 뒤다.
CREATE FUNCTION so_next_dispatch(p_rules jsonb, p_base timestamptz, p_now timestamptz, p_blocked timestamptz[] DEFAULT '{}') RETURNS timestamptz LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','public' AS $$
DECLARE after timestamptz:=greatest(p_base,p_now); d date:=(after AT TIME ZONE 'Asia/Seoul')::date; last date:=((p_now AT TIME ZONE 'Asia/Seoul')::date+interval '1 year')::date; sup time[]; own time[]; days time[]; found timestamptz; carry boolean:=false; prior date;
 same boolean:=jsonb_typeof(p_rules->'own')='null'; never boolean:=jsonb_typeof(p_rules->'supplier')='null'; BEGIN
 -- 켜진 시각이 없으면 1년을 돌지 않는다.
 IF NOT never AND jsonb_array_length(p_rules->'supplier')=0 OR NOT same AND jsonb_array_length(p_rules->'own')=0 OR never AND same THEN RETURN NULL; END IF;
 IF NOT never AND NOT same THEN -- 따로 정한 상품만 주문이 온 날부터 본다.
  d:=(p_base AT TIME ZONE 'Asia/Seoul')::date; prior:=d-1;
  WHILE NOT carry AND prior>d-367 AND (so_closed_on(p_rules->'closed',prior) OR cardinality(so_slot_times(p_rules->'supplier',prior))=0) LOOP carry:=cardinality(so_slot_times(p_rules->'own',prior))>0; prior:=prior-1; END LOOP;
 END IF;
 WHILE d<=last LOOP
  sup:=CASE WHEN so_closed_on(p_rules->'closed',d) THEN '{}' ELSE so_slot_times(p_rules->CASE WHEN never THEN 'own' ELSE 'supplier' END,d) END; days:='{}';
  IF never OR same THEN days:=sup;
  ELSE
   own:=so_slot_times(p_rules->'own',d);
   IF cardinality(sup)=0 THEN carry:=carry OR cardinality(own)>0; -- 이날을 다음 발주하는 날이 대신한다.
   ELSIF cardinality(own)>0 THEN days:=ARRAY(SELECT DISTINCT least(t,sup[cardinality(sup)]) x FROM unnest(own) t ORDER BY x); carry:=false;
   ELSIF carry THEN days:=ARRAY(SELECT t FROM unnest(sup) t WHERE (d+t) AT TIME ZONE 'Asia/Seoul'>p_base ORDER BY t); carry:=cardinality(days)>0; END IF; -- 모두 썼으면 다음 발주하는 날이 이어서 대신한다.
  END IF;
  SELECT min(x) INTO found FROM (SELECT (d+t) AT TIME ZONE 'Asia/Seoul' x FROM unnest(days) t) q WHERE x>after AND NOT x=ANY(p_blocked);
  IF found IS NOT NULL THEN RETURN found; END IF;
  d:=d+1;
 END LOOP;
 RETURN NULL;
END $$;
CREATE FUNCTION so_schedule_lines(p_seller uuid, p_schedule uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('time',to_char(q.local_time,'HH24:MI'),'weekdays',q.weekdays) ORDER BY q.local_time,q.weekdays) FROM schedule_slots q
   WHERE q.seller_id=s.seller_id AND q.schedule_id=s.id AND s.enabled AND q.enabled AND q.retired_at IS NULL),'[]')
 FROM product_schedules s WHERE s.seller_id=p_seller AND s.id=p_schedule $$;
CREATE FUNCTION so_dispatch_rules(p_seller uuid, p_supplier uuid, p_own_schedule uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT jsonb_build_object(
  'supplier',(SELECT so_schedule_lines(p_seller,d.schedule_id) FROM supplier_dispatch_sources d WHERE d.seller_id=p_seller AND d.supplier_id=p_supplier),
  'own',CASE WHEN p_own_schedule IS NOT NULL THEN so_schedule_lines(p_seller,p_own_schedule) END,
  'closed',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('day_rule',c.day_rule,'month_day',c.month_day,'week_ordinal',c.week_ordinal,'weekday',c.weekday,'starts_on',c.starts_on,'ends_on',c.ends_on)) ORDER BY c.id)
   FROM supplier_dispatch_closed_days d JOIN supplier_closed_days c ON c.seller_id=d.seller_id AND c.id=d.closed_day_id WHERE d.seller_id=p_seller AND d.supplier_id=p_supplier),'[]')) $$;
CREATE FUNCTION so_used_times(p_seller uuid, p_supplier uuid) RETURNS timestamptz[] LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT coalesce(array_agg(b.scheduled_at),'{}') FROM purchase_orders b WHERE b.seller_id=p_seller AND b.supplier_id=p_supplier AND NOT b.slot_released AND b.state<>'차수열림' $$;
CREATE FUNCTION so_next_open_dispatch(p_seller uuid, p_supplier uuid, p_own_schedule uuid, p_base timestamptz, p_now timestamptz) RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT so_next_dispatch(so_dispatch_rules(p_seller,p_supplier,p_own_schedule),p_base,p_now,so_used_times(p_seller,p_supplier)) $$;
-- 배정이 없는 주문이 들 시각. 종류를 바꾸기 전에 만든 열린 발주서가 있으면 가장 이른 그 발주서에 든다(R279).
CREATE FUNCTION so_order_dispatch_at(p_seller uuid, p_supplier uuid, p_own_schedule uuid, p_base timestamptz, p_now timestamptz) RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT coalesce((SELECT min(b.scheduled_at) FROM purchase_orders b JOIN suppliers s ON s.seller_id=b.seller_id AND s.id=b.supplier_id WHERE b.seller_id=p_seller AND b.supplier_id=p_supplier AND b.state='차수열림' AND b.frozen_at IS NULL AND b.scheduled_at>p_now AND (b.channel_snapshot='self')<>(s.kind='self')),
  so_next_open_dispatch(p_seller,p_supplier,p_own_schedule,p_base,p_now)) $$;
-- 재확인에서 빠진 주문이 돌아갈 시각. 원래 시각을 지금도 쓸 수 있으면 그 시각이다.
CREATE FUNCTION so_return_dispatch_at(p_batch uuid, p_own_schedule uuid, p_base timestamptz, p_now timestamptz) RETURNS timestamptz LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT CASE WHEN x.t>p_now AND NOT x.t=ANY(so_used_times(x.seller_id,x.supplier_id)) AND (x.t AT TIME ZONE 'Asia/Seoul')::time=ANY(so_dispatch_times_on(x.r,x.d)||CASE WHEN p_own_schedule IS NOT NULL THEN so_dispatch_times_on(x.r||'{"own":null}',x.d) END)
  THEN x.t ELSE so_order_dispatch_at(x.seller_id,x.supplier_id,p_own_schedule,p_base,p_now) END
 FROM (SELECT b.seller_id,b.supplier_id,b.advanced_from_at t,(b.advanced_from_at AT TIME ZONE 'Asia/Seoul')::date d,so_dispatch_rules(b.seller_id,b.supplier_id,p_own_schedule) r FROM purchase_orders b WHERE b.id=p_batch) x $$;
-- 거래처 품절, 거래처 상품 재확인, 상품 연결 끊김으로 멈춘 주문인지. 그 판매 옵션의 열린 예외로 본다. 거래 연결이 끊겨 끝난 상품에는 열린 예외가 없다.
CREATE FUNCTION so_supply_stopped(p_item uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT EXISTS(SELECT 1 FROM order_items i JOIN exceptions e ON e.seller_id=i.seller_id AND e.cause_domain='sale_option' AND e.cause_id=i.sale_option_id WHERE i.seller_id=so_seller_id() AND i.id=p_item
  AND e.kind IN ('supply_unlinked','supply_reconfirm','supply_out_of_stock') AND e.state NOT IN ('해결됨','자동해소됨')) $$;
-- 발주서에 넣을 수 있는데 배정이 없는 주문. 새 주문을 넣을 때와 같은 조건이다.
CREATE FUNCTION so_unplaced_orders(p_suppliers uuid[]) RETURNS TABLE(item uuid, run uuid, supplier_id uuid) LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT f.order_item_id,f.id,f.supplier_id FROM fulfillment_runs f WHERE f.seller_id=so_seller_id() AND f.supplier_id=ANY(p_suppliers) AND f.state='발주대기' AND f.ended_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM po_assignments a WHERE a.seller_id=f.seller_id AND a.order_item_id=f.order_item_id)
  AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=f.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.cancel_state NOT IN ('취소거부됨','고객철회됨'))
  AND NOT EXISTS(SELECT 1 FROM po_exclusions e WHERE e.seller_id=f.seller_id AND e.order_item_id=f.order_item_id AND e.reason='양식 필수 칸 비어 있음' AND e.override_by IS NULL)
  AND NOT so_supply_stopped(f.order_item_id) ORDER BY 1 $$;
-- 상품의 일정이나 공급처를 바꿀 때 잠글 공급처: 지금 공급처와, 그 상품의 주문이 든 열린 발주서와 배정 없는 이행의 공급처.
CREATE FUNCTION so_product_suppliers(p_product uuid) RETURNS uuid[] LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT coalesce(array_agg(DISTINCT x),'{}') FROM (SELECT coalesce(o.supplier_override_id,p.default_supplier_id) x FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id WHERE p.id=p_product
  UNION SELECT f.supplier_id FROM fulfillment_runs f JOIN order_items i ON i.seller_id=f.seller_id AND i.id=f.order_item_id JOIN sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id WHERE o.product_id=p_product AND f.state='발주대기') q WHERE x IS NOT NULL $$;
CREATE FUNCTION so_dispatch_occurrences_on(p_seller uuid, d date) RETURNS TABLE(schedule_id uuid, slot_id uuid, scheduled_at timestamptz) LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 WITH uses AS (
  SELECT s.supplier_id,NULL::uuid own_id FROM supplier_dispatch_sources s WHERE s.seller_id=p_seller AND s.schedule_id IS NOT NULL
  UNION SELECT coalesce(o.supplier_override_id,p.default_supplier_id),coalesce(o.schedule_override_id,p.default_schedule_id)
   FROM sale_options o JOIN products p ON p.seller_id=o.seller_id AND p.id=o.product_id WHERE o.seller_id=p_seller AND o.retired_at IS NULL AND p.retired_at IS NULL
 ), times AS (
  SELECT u.own_id,s.schedule_id sup_id,t FROM uses u JOIN supplier_dispatch_sources s ON s.seller_id=p_seller AND s.supplier_id=u.supplier_id
   CROSS JOIN LATERAL unnest(so_dispatch_times_on(so_dispatch_rules(p_seller,u.supplier_id,u.own_id),d)) t
 )
 SELECT DISTINCT ON (q.schedule_id,q.local_time) q.schedule_id,q.id,(d+q.local_time) AT TIME ZONE 'Asia/Seoul'
 FROM times x JOIN schedule_slots q ON q.seller_id=p_seller AND q.local_time=x.t AND q.enabled AND q.retired_at IS NULL AND q.weekdays&(1<<(extract(isodow FROM d)::int-1))<>0
  AND q.schedule_id=CASE WHEN EXISTS(SELECT 1 FROM schedule_slots b WHERE b.seller_id=p_seller AND b.schedule_id=x.sup_id AND b.local_time=x.t AND b.enabled AND b.retired_at IS NULL AND b.weekdays&(1<<(extract(isodow FROM d)::int-1))<>0) THEN x.sup_id ELSE x.own_id END
 ORDER BY q.schedule_id,q.local_time,q.id $$;
CREATE FUNCTION so_has_dispatch_on(p_seller uuid, d date) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT EXISTS(SELECT 1 FROM schedule_occurrences o WHERE o.seller_id=p_seller AND o.kind='dispatch' AND (o.scheduled_at AT TIME ZONE 'Asia/Seoul')::date=d)
 OR EXISTS(SELECT 1 FROM so_dispatch_occurrences_on(p_seller,d)) $$;
-- 다음 발주가 발송 기한보다 늦은 주문(§27.8). 배정이 아니라 남은 발주 줄로 세고, 전달된 적이 있는지는 보지 않는다.
CREATE FUNCTION so_dispatch_late_items(p_batch uuid) RETURNS TABLE(order_item_id uuid, due_at timestamptz, waiting boolean) LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT i.id,i.dispatch_due_at,i.dispatch_wait_chosen_at IS NOT NULL FROM purchase_orders b JOIN po_lines l ON l.seller_id=b.seller_id AND l.batch_id=b.id AND l.ended_at IS NULL
  JOIN order_items i ON i.seller_id=l.seller_id AND i.id=l.order_item_id JOIN fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id AND f.kind='primary'
 WHERE b.seller_id=so_seller_id() AND b.id=p_batch AND b.state IN ('차수열림','전송전확인','검토대기','전달실패') AND b.scheduled_at>i.dispatch_due_at
  AND NOT EXISTS(SELECT 1 FROM po_exclusions e WHERE e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.override_by IS NULL) ORDER BY i.id $$;
-- 배정이 없는 주문 가운데 다음 발주 시각이 없는 것. 조건은 so_unplaced_orders 하나다. told는 이 주문이 든 채로 알림이 나간 적이 있는지다.
CREATE FUNCTION so_missing_dispatch_items(p_supplier uuid, p_now timestamptz) RETURNS TABLE(order_item_id uuid, due_at timestamptz, product_id uuid, told boolean) LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public' AS $$
 SELECT i.id,i.dispatch_due_at,o.product_id,EXISTS(SELECT 1 FROM exception_targets t JOIN exceptions e ON e.seller_id=t.seller_id AND e.id=t.exception_id JOIN notifications n ON n.seller_id=e.seller_id AND n.exception_id=e.id
   WHERE t.seller_id=i.seller_id AND t.order_item_id=i.id AND e.kind='dispatch_time_missing' AND t.created_at<=n.created_at)
 FROM so_unplaced_orders(ARRAY[p_supplier]) x JOIN order_items i ON i.id=x.item JOIN sale_options o ON o.id=i.sale_option_id JOIN products p ON p.id=o.product_id JOIN fulfillment_runs f ON f.id=x.run
 WHERE so_order_dispatch_at(i.seller_id,p_supplier,coalesce(o.schedule_override_id,p.default_schedule_id),f.created_at,p_now) IS NULL ORDER BY i.id $$;
DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname=ANY(ARRAY['so_closed_on','so_slot_times','so_dispatch_times_on','so_next_dispatch','so_schedule_lines','so_dispatch_rules','so_used_times','so_next_open_dispatch','so_order_dispatch_at','so_return_dispatch_at','so_supply_stopped','so_unplaced_orders','so_product_suppliers','so_dispatch_occurrences_on','so_has_dispatch_on','so_dispatch_late_items','so_missing_dispatch_items']) LOOP
 EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO sellerorder_app',f); END LOOP; END $$;
