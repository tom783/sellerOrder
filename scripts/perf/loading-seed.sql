-- 측정용 합성 자료. session_replication_role=replica로 업무 트리거와 FK를 건너뛴다(CHECK·UNIQUE는 그대로 돈다).
CREATE SCHEMA IF NOT EXISTS perf;
CREATE TABLE IF NOT EXISTS perf.opts(seller uuid,n int,opt uuid,product uuid,supplier uuid,sup_n int,listing uuid,rule uuid,src uuid,PRIMARY KEY(seller,n));
CREATE TABLE IF NOT EXISTS perf.sellers(seller uuid PRIMARY KEY,usr uuid,src uuid,manual uuid,conn uuid,nopt int,nsup int);

-- 상품·옵션·공급처·일정·판매 줄·연결. p_tail: 연결 안 된 판매 줄 수(연결 할 일)
CREATE OR REPLACE FUNCTION perf.catalog(s uuid,u uuid,np int,nsup int,p_tail int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_src uuid; man uuid:=gen_random_uuid(); conn uuid; sc uuid:=gen_random_uuid(); BEGIN
 SELECT id,sales_source_id INTO conn,v_src FROM channel_connections WHERE seller_id=s;
 UPDATE channel_connections SET state='연결됨',last_success_at=now()-interval '5 min' WHERE id=conn;
 INSERT INTO sales_sources(id,seller_id,kind,label) VALUES(man,s,'manual','직접 판매');
 INSERT INTO execution_scopes(id,seller_id,connection_id) VALUES(sc,s,conn);
 INSERT INTO collection_checkpoints(seller_id,scope_id,operation_kind,last_complete_until,window_from,window_to,last_success_at,last_observed_at)
  SELECT s,sc,k,now()-interval '6 min',now()-interval '1 day',now()-interval '6 min',now()-interval '5 min',now()-interval '5 min' FROM unnest(ARRAY['order.collect','claim.read','product.list']) k;
 CREATE TEMP TABLE sup ON COMMIT DROP AS SELECT n,gen_random_uuid() id,gen_random_uuid() sch FROM generate_series(0,nsup-1) n;
 INSERT INTO suppliers(id,seller_id,name,kind,contact_ref,delivery_channel,send_mode,confirmation_due_rule,confirmation_due_minutes) SELECT id,s,'공급처 '||n,'supplier','합성','manual','manual','규칙',120 FROM sup;
 INSERT INTO product_schedules(id,seller_id,supplier_id,timezone,enabled,revision) SELECT sch,s,id,'Asia/Seoul',true,1 FROM sup;
 INSERT INTO schedule_slots(seller_id,schedule_id,local_time,weekdays) SELECT s,sch,t::time,127 FROM sup,unnest(ARRAY['00:01','23:30']) t;
 CREATE TEMP TABLE pr ON COMMIT DROP AS SELECT n,gen_random_uuid() id FROM generate_series(0,np-1) n;
 INSERT INTO products(id,seller_id,name,default_supplier_id,created_at,updated_at) SELECT p.id,s,'합성 상품 '||lpad(p.n::text,5,'0'),x.id,now()-interval '400 days',now() FROM pr p JOIN sup x ON x.n=p.n%nsup;
 INSERT INTO perf.opts SELECT s,row_number() OVER(ORDER BY p.n,k)-1,gen_random_uuid(),p.id,x.id,x.n,gen_random_uuid(),gen_random_uuid(),v_src FROM pr p JOIN sup x ON x.n=p.n%nsup CROSS JOIN generate_series(1,2) k;
 INSERT INTO sale_options(id,seller_id,product_id,name,created_at) SELECT opt,s,product,'옵션 '||n,now()-interval '400 days' FROM perf.opts WHERE seller=s;
 INSERT INTO skus(id,seller_id,code,name,supplier_id) SELECT opt,s,'SKU'||n,'품목 '||n,supplier FROM perf.opts WHERE seller=s;
 INSERT INTO option_components(seller_id,sale_option_id,sku_id,units) SELECT s,opt,opt,1 FROM perf.opts WHERE seller=s;
 INSERT INTO option_cost_versions(seller_id,sale_option_id,amount_krw,recorded_at,effective_from,initial_backfill,approved_by,cost_contract_revision)
  SELECT s,opt,4000,now()-interval '399 days',NULL,true,u,'SUPPLY-COST-1' FROM perf.opts WHERE seller=s
  UNION ALL SELECT s,opt,4500,now()-interval '20 days',now()-interval '20 days',false,u,'SUPPLY-COST-1' FROM perf.opts WHERE seller=s;
 INSERT INTO sales_listings(id,seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,price_krw,observed_at,mapping_state)
  SELECT listing,s,src,'L'||n,'P'||(n/2),'판매 상품 '||(n/2),'옵션 '||n,10000,now()-interval '5 min','연결됨' FROM perf.opts WHERE seller=s;
 INSERT INTO mapping_rules(id,seller_id,listing_id,sales_source_id,external_product_id,option_text_exact,sale_option_id,quantity_multiplier,revision,approved_by,approved_at)
  SELECT rule,s,listing,src,'P'||(n/2),'옵션 '||n,opt,1,1,u,now()-interval '300 days' FROM perf.opts WHERE seller=s;
 INSERT INTO sales_listings(seller_id,sales_source_id,source_listing_key,external_product_id,product_name_raw,option_text_raw,price_krw,observed_at,mapping_state)
  SELECT s,v_src,'N'||n,'NEW'||n,'새 판매 '||n,'기본',10000,now()-interval '5 min','발견됨' FROM generate_series(1,p_tail) n;
 INSERT INTO perf.sellers VALUES(s,u,v_src,man,conn,np*2,nsup);
END $$;

-- 하루 per건, 오늘에서 d_from일 전부터 d_to일 전까지의 끝난/진행 주문
CREATE OR REPLACE FUNCTION perf.history(s uuid,per int,d_from int,d_to int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE z perf.sellers; today timestamptz:=date_trunc('day',now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'; BEGIN
 SELECT * INTO z FROM perf.sellers WHERE seller=s;
 CREATE TEMP TABLE b ON COMMIT DROP AS SELECT d,x.sup_n,x.supplier,slot,gen_random_uuid() id,gen_random_uuid() att,gen_random_uuid() ev,
   today-d*interval '1 day'+CASE slot WHEN 0 THEN interval '1 min' ELSE interval '23 hours 30 min' END AS at, NOT(d=0 AND slot=1) AS sent
  FROM generate_series(d_from,d_to) d CROSS JOIN (SELECT DISTINCT sup_n,supplier FROM perf.opts WHERE seller=s) x CROSS JOIN generate_series(0,1) slot;
 INSERT INTO purchase_orders(id,seller_id,supplier_id,scheduled_at,channel_snapshot,mode_snapshot,template_revision,send_idempotency_key,state,frozen_at,delivered_at,delivery_attempt_id,delivery_evidence_event_id,confirmed_at,completed_at,created_at,version)
  SELECT id,s,supplier,at,CASE WHEN sup_n%3=0 THEN 'trade_link' ELSE 'manual' END,CASE WHEN sup_n%3=0 THEN 'automatic' ELSE 'manual' END,0,id::text,
   CASE WHEN NOT sent THEN '차수열림' WHEN d<=1 THEN '전달됨' ELSE '확인완료' END,CASE WHEN sent THEN at END,CASE WHEN sent THEN at+interval '5 s' END,CASE WHEN sent THEN att END,CASE WHEN sent THEN ev END,
   CASE WHEN sent AND d>1 THEN at+interval '1 hour' END,CASE WHEN sent AND d>1 THEN at+interval '1 day' END,at-interval '12 hours',3 FROM b;
 INSERT INTO delivery_attempts(id,seller_id,batch_id,channel,confirmation_kind,confirmed_at,created_at) SELECT att,s,id,'trade_link','provider',at+interval '5 s',at FROM b WHERE sent;
 INSERT INTO state_events(id,seller_id,domain,batch_id,transition_id,from_state,to_state,actor_type,occurred_at,recorded_at,policy_revision,correlation_id,aggregate_version)
  SELECT CASE WHEN v=2 THEN ev ELSE gen_random_uuid() END,s,'batch',id,t,f,g,'system',at+v*interval '2 s',at+v*interval '2 s'+interval '1 s','합성',id,v
  FROM b CROSS JOIN (VALUES(1,'TRN-PO-04','차수열림','전송중'),(2,'TRN-PO-06','전송중','전달됨'),(3,'TRN-PO-12','전달됨','확인완료')) q(v,t,f,g) WHERE sent AND (v<3 OR d>1);
 CREATE TEMP TABLE g ON COMMIT DROP AS SELECT row_number() OVER()::int rn,d,k,gen_random_uuid() ord,gen_random_uuid() item,gen_random_uuid() run,gen_random_uuid() line,gen_random_uuid() ship,
   ((k::bigint*7919+d*104729)%z.nopt)::int o,k%2 slot,k%10=0 AS man,(k*31+d*17)%100 r,today-d*interval '1 day'-interval '10 hours'+(k*86400/per)%36000*interval '1 s' AS at
  FROM generate_series(d_from,d_to) d CROSS JOIN generate_series(0,per-1) k;
 ANALYZE g; ANALYZE b;
 CREATE TEMP TABLE h ON COMMIT DROP AS SELECT g.*,p.opt,p.product,p.supplier,p.listing,p.rule,b.id batch,b.sent,b.at bat FROM g JOIN perf.opts p ON p.seller=s AND p.n=g.o JOIN b ON b.d=g.d AND b.slot=g.slot AND b.sup_n=p.sup_n;
 INSERT INTO orders(id,seller_id,sales_source_id,connection_id,external_order_id,origin,ordered_at,paid_at,created_at,updated_at)
  SELECT ord,s,CASE WHEN man THEN z.manual ELSE z.src END,CASE WHEN man THEN NULL ELSE z.conn END,'O'||d||'-'||k,CASE WHEN man THEN 'manual' ELSE 'api' END,at,at,at,at FROM h;
 INSERT INTO order_items(id,seller_id,order_id,sales_source_id,external_order_item_id,listing_id,sale_option_id,mapping_rule_id,quantity,quantity_unit,name_snapshot,option_snapshot,external_status_raw,external_order_type,external_observed_at,dispatch_due_at,gross_line_krw,discount_line_krw,cancel_confirmed_at,return_confirmed_at,created_at,updated_at,mutation_revision)
  SELECT item,s,ord,CASE WHEN man THEN z.manual ELSE z.src END,'I'||d||'-'||k,CASE WHEN man THEN NULL ELSE listing END,opt,CASE WHEN man THEN NULL ELSE rule END,1+k%2,CASE WHEN man THEN 'sale_option' ELSE 'listing' END,'판매 상품 '||(o/2),'옵션 '||o,'합성','SALE',at,
   date_trunc('second',at+interval '2 days'),10000,0,CASE WHEN r<3 AND d>2 THEN at+interval '1 day' END,CASE WHEN r IN (3,4) AND d>7 THEN at+interval '7 days' END,at,at,3 FROM h;
 INSERT INTO order_recipients(seller_id,order_item_id,encrypted_name,encrypted_phone,encrypted_address,privacy_state,mask_due_at,masked_at,created_at)
  SELECT s,item,m.v,m.v,m.w,CASE WHEN m.v IS NULL THEN '가려짐' ELSE '보관중' END,CASE WHEN d>1 THEN at+interval '92 days' END,CASE WHEN d>92 THEN at+interval '92 days' END,at
  FROM h CROSS JOIN LATERAL(SELECT CASE WHEN d<=92 THEN decode(repeat('ab',40),'hex') END v,CASE WHEN d<=92 THEN decode(repeat('cd',120),'hex') END w) m;
 INSERT INTO fulfillment_runs(id,seller_id,order_item_id,kind,supplier_id,option_snapshot,components_snapshot,mapping_revision,state,dispatched_confirmed_at,stopped_at,ended_at,current_shipment_id,created_at,updated_at,version)
  SELECT run,s,item,'primary',supplier,jsonb_build_object('name','옵션 '||o),jsonb_build_array(jsonb_build_object('sku','SKU'||o,'units',1)),1,
   CASE WHEN d>2 AND r<3 THEN '이행중단' WHEN d>1 THEN '발송처리완료' WHEN sent THEN '발주전송됨' ELSE '발주대기' END,
   CASE WHEN d>1 AND NOT(d>2 AND r<3) THEN at+interval '1 day' END,CASE WHEN d>2 AND r<3 THEN at+interval '1 day' END,CASE WHEN d>1 THEN at+interval '1 day' END,CASE WHEN d>1 AND NOT(d>2 AND r<3) THEN ship END,at,at,5 FROM h;
 INSERT INTO shipments(id,seller_id,fulfillment_id,revision,carrier_code,tracking_number_raw,tracking_number_key,validation_result,submitted_by,source,observed_at,created_at)
  SELECT ship,s,run,1,'CJ','T'||d||k,'T'||d||k,'{}',z.usr,'trade_link',at+interval '20 hours',at+interval '20 hours' FROM h WHERE d>1 AND NOT(d>2 AND r<3);
 INSERT INTO po_lines(id,seller_id,batch_id,fulfillment_id,order_item_id,product_snapshot,option_snapshot,sku_snapshot,quantity,supplier_id,ended_at,created_at,mapping_multiplier)
  SELECT line,s,batch,run,item,'상품 '||(o/2),'옵션 '||o,jsonb_build_array(jsonb_build_object('sku','SKU'||o,'units',1)),1+k%2,supplier,CASE WHEN d>1 THEN at+interval '1 day' END,at,1 FROM h;
 INSERT INTO po_assignments(seller_id,order_item_id,fulfillment_id,batch_id,line_id,created_at) SELECT s,item,run,batch,line,at FROM h;
 INSERT INTO state_events(seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,recorded_at,policy_revision,correlation_id,aggregate_version)
  SELECT s,'fulfillment',run,t,f,e,'system',at+v*interval '4 hours',at+v*interval '4 hours'+interval '1 s','합성',item,v
  FROM h CROSS JOIN (VALUES(1,'TRN-ORD-02','신규','발주대기'),(2,'TRN-ORD-08','발주대기','발주전송됨'),(3,'TRN-ORD-10','발주전송됨','공급사확인'),(4,'TRN-ORD-18','공급사확인','송장수령'),(5,'TRN-ORD-20','송장수령','송장반영중')) q(v,t,f,e)
  WHERE v=1 OR (v=2 AND sent) OR (d>1 AND (v<4 OR NOT(d>2 AND r<3)));
 INSERT INTO claims(seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state,return_state,closed_at,created_at,version)
  SELECT s,item,CASE WHEN man THEN z.manual ELSE z.src END,'C'||d||'-'||k,'api',CASE WHEN r<3 THEN 'cancel' ELSE 'return' END,'합성',at+interval '12 hours',CASE WHEN r<3 THEN '취소완료' END,CASE WHEN r>=3 THEN '처리완료' END,at+interval '7 days',at+interval '12 hours',3 FROM h WHERE r<5 AND d>7;
 -- 끝난 예외: 주문의 약 10%
 CREATE TEMP TABLE x ON COMMIT DROP AS SELECT gen_random_uuid() id,item,at,d FROM h WHERE r BETWEEN 10 AND 19 AND d>2;
 INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at,resolved_at,created_at,version) SELECT id,s,'template_required_missing','order_item',item,'발주',false,'해결됨',at+interval '1 day',at+interval '1 day',at,2 FROM x;
 INSERT INTO exception_targets(seller_id,exception_id,order_item_id,created_at) SELECT s,id,item,at FROM x;
 -- 작업 기록: 클레임 15분(96)+주문 수집(20)+상품 목록(4)+송장 쓰기(30) = 하루 150건
 CREATE TEMP TABLE j ON COMMIT DROP AS SELECT gen_random_uuid() id,d,n,CASE WHEN n<96 THEN 'claim.read' WHEN n<116 THEN 'order.collect' WHEN n<120 THEN 'product.list' ELSE 'shipment.write' END kind,today-d*interval '1 day'-n*interval '9 min' AS at FROM generate_series(d_from,d_to) d,generate_series(0,149) n;
 INSERT INTO jobs(id,seller_id,kind,read_write,method,execution_location,connection_id,scheduled_at,available_at,idempotency_key,policy_revision,finished_at,state,created_at) SELECT id,s,kind,CASE WHEN kind='shipment.write' THEN 'write' ELSE 'read' END,'api','server',z.conn,at,at,'K'||d||'-'||n,'합성',at+interval '10 s','성공',at FROM j;
 INSERT INTO job_input_snapshots(seller_id,job_id,input_revision,kind,policy_revision,initial_scheduled_at,enqueue_cause,query_start,query_end,status_policy_revision,query_scope,full_scan,created_at)
  SELECT s,id,1,kind,'합성',at,'scheduled',CASE WHEN kind IN('order.collect','claim.read') THEN at-interval '1 day' END,CASE WHEN kind IN('order.collect','claim.read') THEN at END,CASE WHEN kind='order.collect' THEN '합성' END,CASE WHEN kind='claim.read' THEN 'accountWindow' END,CASE WHEN kind='product.list' THEN true END,at FROM j;
 DROP TABLE b,g,h,x,j;
END $$;

-- 열린 할 일. 연결 10%, 클레임 20%, 양식 20%, 품절·송장 오류·송장 반영 확인이 나머지. 이미 끝난 주문을 골라 열린 상태로 되돌린다.
CREATE OR REPLACE FUNCTION perf.todo(s uuid,n int,p_tail int) RETURNS void LANGUAGE plpgsql AS $$
DECLARE z perf.sellers; BEGIN
 SELECT * INTO z FROM perf.sellers WHERE seller=s;
 CREATE TEMP TABLE t ON COMMIT DROP AS SELECT row_number() OVER(ORDER BY i.created_at DESC,i.id)-1 rn,i.id item,f.id run,i.sales_source_id src,i.created_at AS at,gen_random_uuid() exc,gen_random_uuid() claim
  FROM order_items i JOIN fulfillment_runs f ON f.seller_id=s AND f.order_item_id=i.id AND f.state='발송처리완료' WHERE i.seller_id=s AND i.return_confirmed_at IS NULL AND NOT EXISTS(SELECT 1 FROM claims c WHERE c.order_item_id=i.id)
  ORDER BY i.created_at DESC,i.id LIMIT n;
 -- 연결 안 된 판매 줄마다 기다리는 주문 하나
 WITH l AS (SELECT id,row_number() OVER(ORDER BY id)-1 rn FROM sales_listings WHERE seller_id=s AND mapping_state='발견됨')
 UPDATE order_items i SET listing_id=l.id,sale_option_id=NULL,mapping_rule_id=NULL,sales_source_id=z.src FROM t JOIN l ON l.rn=t.rn WHERE i.id=t.item;
 UPDATE fulfillment_runs f SET ended_at=NULL,dispatched_confirmed_at=NULL,current_shipment_id=CASE WHEN rn%5 IN (3,4) THEN current_shipment_id END,
   state=CASE WHEN rn<p_tail THEN '매칭필요' WHEN rn%5=0 THEN '발송처리완료' WHEN rn%5=1 THEN '발주대기' WHEN rn%5=2 THEN '공급사불가' WHEN rn%5=3 THEN '송장오류' ELSE '반영확인필요' END,
   supplier_id=CASE WHEN rn<p_tail THEN NULL ELSE supplier_id END FROM t WHERE f.id=t.run;
 UPDATE po_lines l SET ended_at=CASE WHEN rn<p_tail OR rn%5=1 THEN l.ended_at END FROM t WHERE l.fulfillment_id=t.run;
 INSERT INTO claims(id,seller_id,order_item_id,sales_source_id,external_claim_key,origin,kind,external_status_raw,observed_at,cancel_state,return_state,deadline_at,deadline_date_only,created_at)
  SELECT claim,s,item,src,'OPEN'||rn,'api',CASE WHEN rn%2=0 THEN 'cancel' ELSE 'return' END,'합성',at+interval '1 hour',CASE WHEN rn%2=0 THEN '감지됨' END,CASE WHEN rn%2=1 THEN '접수감지' END,date_trunc('second',now()+interval '1 day'),false,at+interval '1 hour' FROM t WHERE rn>=p_tail AND rn%5=0;
 INSERT INTO exceptions(id,seller_id,kind,cause_domain,cause_id,category,immediate_action,state,due_at,created_at)
  SELECT exc,s,CASE rn%5 WHEN 0 THEN 'claim_detected' WHEN 1 THEN 'template_required_missing' WHEN 2 THEN 'supplier_unavailable' WHEN 3 THEN 'tracking_error' ELSE 'tracking_confirmation' END,
   CASE WHEN rn%5=0 THEN 'claim' ELSE 'order_item' END,CASE WHEN rn%5=0 THEN claim ELSE item END,CASE rn%5 WHEN 0 THEN '클레임' WHEN 1 THEN '발주' WHEN 2 THEN '발주' ELSE '송장' END,
   false,CASE WHEN rn%7=0 THEN '긴급' ELSE '열림' END,date_trunc('second',now())+rn*interval '10 min',now()-interval '1 hour' FROM t WHERE rn>=p_tail;
 INSERT INTO exception_targets(seller_id,exception_id,order_item_id) SELECT s,exc,item FROM t WHERE rn>=p_tail;
 DROP TABLE t;
END $$;
