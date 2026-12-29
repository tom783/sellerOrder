-- T277-242 판매처에서 이미 발송된 주문을 끝내는 저장(DB.md §36). TRN-ORD-49~62, 판매처에서 읽은 송장, TRN-PO-33~36의 넓어진 조건.
-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.order_items,public.fulfillment_runs,public.shipments IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.claims,public.tracking_reservations,public.order_recipients,public.state_events IN SHARE ROW EXCLUSIVE MODE;
-- 이행: 판매처가 준 발송 시각과 끝낸 근거. 끝날 때 한 번 적는다. 발송 시각을 모르면 비운다.
ALTER TABLE public.fulfillment_runs
 ADD COLUMN marketplace_dispatched_at timestamptz,
 ADD COLUMN marketplace_close_basis text,
 ADD CONSTRAINT fulfillment_runs_marketplace_dispatched_at CHECK(isfinite(marketplace_dispatched_at)),
 ADD CONSTRAINT fulfillment_runs_marketplace_close_basis CHECK(marketplace_close_basis IN ('dispatch_status','dispatched_at','claim')),
 ADD CONSTRAINT fulfillment_runs_marketplace_facts CHECK(
  (num_nonnulls(marketplace_dispatched_at,marketplace_close_basis)=0 OR dispatched_confirmed_at IS NOT NULL)
  AND (marketplace_close_basis='dispatched_at' AND marketplace_dispatched_at IS NULL) IS NOT TRUE
  AND (marketplace_close_basis='claim' AND marketplace_dispatched_at IS NOT NULL) IS NOT TRUE);
-- 상품주문: 마지막으로 발송 전이라고 확인한 시각(재고를 뺄지의 근거), 발송되지 않은 것으로 읽은 시각(받은 파일의 물음이 사라졌는지의 근거), 받는 사람을 처음부터 가져오지 않았다는 표시.
ALTER TABLE public.order_items
 ADD COLUMN last_unshipped_at timestamptz,
 ADD COLUMN undispatched_read_at timestamptz,
 ADD COLUMN recipient_not_collected boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT order_items_last_unshipped CHECK(isfinite(last_unshipped_at)),
 ADD CONSTRAINT order_items_undispatched_read CHECK(isfinite(undispatched_read_at));
-- 판매처에서 읽은 송장에는 넣은 사람이 없고 택배사를 모를 수 있다. 다른 출처는 지금처럼 둘 다 필수다.
ALTER TABLE public.shipments
 ALTER COLUMN submitted_by DROP NOT NULL,
 ALTER COLUMN carrier_code DROP NOT NULL,
 ADD CONSTRAINT shipments_marketplace_submitter CHECK((source='marketplace')=(submitted_by IS NULL)),
 ADD CONSTRAINT shipments_marketplace_carrier CHECK(source='marketplace' OR carrier_code IS NOT NULL);
-- TRN-ORD-60과 62는 합쳐 한 이행에 한 번이다. 이 두 전이로 끝나는 이행은 상품주문에 하나뿐이라 한 주문에 한 번이다.
CREATE UNIQUE INDEX state_events_not_shipped_once ON public.state_events(seller_id,fulfillment_id) WHERE transition_id IN ('TRN-ORD-60','TRN-ORD-62');

CREATE FUNCTION public.so_handoff_removed_by_dispatch(p_seller uuid,p_batch uuid,p_item uuid,p_after timestamptz,p_transaction xid8) RETURNS boolean
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $$
 -- 받은 파일 뒤에 판매처의 발송으로 끝내며(TRN-ORD-51) 뺀 줄이다. so_handoff_removed_by_cancel과 같은 모양이다.
 SELECT EXISTS(SELECT 1 FROM public.po_lines l
  JOIN public.state_events o ON o.seller_id=l.seller_id AND o.fulfillment_id=l.fulfillment_id AND o.transition_id='TRN-ORD-51' AND o.occurred_at=l.ended_at
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND o.occurred_at>p_after AND (p_transaction IS NULL OR o.transaction_id=p_transaction))
$$;
REVOKE ALL ON FUNCTION public.so_handoff_removed_by_dispatch(uuid,uuid,uuid,timestamptz,xid8) FROM PUBLIC;

CREATE FUNCTION public.so_handoff_dispatch_asked(p_seller uuid,p_item uuid,p_after timestamptz) RETURNS boolean
LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public','pg_temp' AS $$
 -- 받은 파일(p_after에 생김)을 전했는지 판매처의 발송 때문에 묻는 중인가. TRN-PO-08·33·34와 서버가 세는 수가 모두 이것을 쓴다.
 SELECT EXISTS(SELECT 1 FROM public.fulfillment_runs f JOIN public.state_events q ON q.seller_id=f.seller_id AND q.fulfillment_id=f.id AND q.transition_id='TRN-ORD-61' AND q.recorded_at>=p_after
  WHERE f.seller_id=p_seller AND f.order_item_id=p_item
   -- 같은 transaction에서 끝내거나 보류해도 앞의 상태로 본다.
   AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND e.to_state<>'발주대기' AND e.transaction_id=pg_current_xact_id()))
   -- 물은 뒤에 판매처에 다시 물어 발송되지 않은 것으로 읽었고, 그것이 마지막 읽기일 때만 물음이 사라진다. 반품이나 교환이 들어온 주문은 그것만으로 발송된 것이라 남는다.
   AND NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=p_seller AND i.id=p_item AND i.undispatched_read_at>q.recorded_at AND i.undispatched_read_at=i.external_observed_at
    AND (i.external_order_type='EXCHANGE_REPLACEMENT' OR NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.kind IN ('return','exchange')))))
$$;
REVOKE ALL ON FUNCTION public.so_handoff_dispatch_asked(uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_handoff_dispatch_asked(uuid,uuid,timestamptz) TO sellerorder_app;
-- 물음의 까닭(DB.md §33.1)에 이미 발송된 주문을 취소와 멈춰야 할 재발송 사이에 더한다.
CREATE OR REPLACE VIEW public.batch_handoff_question_reasons WITH (security_invoker=true) AS
 WITH file_items AS (
  SELECT h.seller_id,h.batch_id,h.id AS file_id,l.order_item_id,l.fulfillment_id
  FROM public.batch_handoff_files h
  JOIN public.purchase_orders b ON b.seller_id=h.seller_id AND b.id=h.batch_id
  JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id
  JOIN public.po_lines l ON l.seller_id=h.seller_id AND l.batch_id=h.batch_id AND l.order_item_id=m.order_item_id
  WHERE h.superseded_at IS NULL AND b.delivered_at IS NULL AND b.state='전달실패' AND l.ended_at IS NULL
 )
 SELECT DISTINCT ON (i.seller_id,i.batch_id,i.file_id,i.order_item_id)
  i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.reason
 FROM file_items i
 JOIN public.fulfillment_runs r ON r.seller_id=i.seller_id AND r.id=i.fulfillment_id AND r.state='발주대기'
 CROSS JOIN LATERAL (
  SELECT 'cancelled'::text AS reason,1 AS priority WHERE EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.order_item_id
    AND c.kind='cancel' AND c.cancel_state='감지됨'
  )
  UNION ALL
  SELECT 'marketplace_shipped'::text,2 WHERE public.so_handoff_dispatch_asked(i.seller_id,i.order_item_id,(SELECT h.created_at FROM public.batch_handoff_files h WHERE h.seller_id=i.seller_id AND h.id=i.file_id))
  UNION ALL
  SELECT 'held_replacement'::text,3 WHERE r.kind='replacement' AND EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=r.seller_id AND c.id=r.replacement_claim_id
    AND c.return_state='재발송대기' AND public.so_handoff_exchange_question(c.exchange_outcome)
  )
 ) why
 ORDER BY i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.priority;

CREATE OR REPLACE FUNCTION public.so_transition_rules()
 RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
 LANGUAGE sql
 IMMUTABLE
AS $function$ VALUES
('TRN-RET-28','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-CAN-45','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-48','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-49','cancel','판매처처리가능','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-50','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-51','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-PO-33','batch','전달실패','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-34','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-35','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-36','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-37','batch','무응답','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-38','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-39','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-40','batch','확인완료','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-41','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-42','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-ORD-35','fulfillment','발주대기','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-36','fulfillment','발주보류','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-45','fulfillment','송장수령','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-44','fulfillment','송장오류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-38','cancel','출고됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-39','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-40','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-42','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-43','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-44','cancel','감지됨','감지됨','claims','cancel_state','claim_id'),
('TRN-CAN-47','cancel','판매자확인필요','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-ORD-46','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-47','fulfillment','발주보류','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-32','cancel','감지됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-33','cancel','판매처처리가능','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-34','cancel','출고확인중','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-35','cancel','판매자전달대기','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-36','cancel','판매자확인필요','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-37','cancel','판매자전달대기','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-38','fulfillment','출고중지요청','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-39','fulfillment','출고중지됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-30','batch','전송전확인','확인완료','purchase_orders','state','batch_id'),
('TRN-CAN-28','cancel','감지됨','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-29','cancel','판매자확인필요','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-30','cancel','판매자확인필요','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-34','fulfillment','매칭필요','이행중단','fulfillment_runs','state','fulfillment_id'),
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
('TRN-RET-21','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-23','return','판매자회수안내대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-24','return','검수대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-25','return','판매처처리대기','고객철회됨','claims','return_state','claim_id'),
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
('TRN-MAP-08','listing','연결됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-09','listing','재확인필요','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-ORD-48','fulfillment','매칭필요','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-49','fulfillment','신규','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-50','fulfillment','매칭필요','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-51','fulfillment','발주대기','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-52','fulfillment','발주보류','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-53','fulfillment','발주전송됨','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-54','fulfillment','공급사확인','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-55','fulfillment','공급사불가','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-56','fulfillment','출고중지요청','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-57','fulfillment','출고중지됨','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-58','fulfillment','송장수령','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-59','fulfillment','송장오류','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-60','fulfillment','발송처리완료','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-61','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-62','fulfillment','수취인가림','수취인가림','fulfillment_runs','state','fulfillment_id'),
('TRN-RET-27','return','접수감지','판매처처리대기','claims','return_state','claim_id'),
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
$function$;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity(p_seller uuid, p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND NOT (e.transition_id='TRN-ORD-60' AND e.from_state='발송처리완료' AND e.to_state='발송처리완료') AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND NOT (e.transition_id='TRN-ORD-60' AND e.from_state='발송처리완료' AND e.to_state='발송처리완료') AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료'
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id
    AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL
    AND CASE WHEN c.cancel_replacement_run_id IS NULL THEN f.ended_at IS NULL ELSE f.id=c.cancel_replacement_run_id END)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE item uuid; f fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  -- 이미 끝난 주문에 판매자가 "공급처가 보낸 것이 아니에요"를 누른 표시(TRN-ORD-60)는 종결이 아니다. 전이와 앞뒤 상태가 모두 맞을 때만 뺀다.
  IF NEW.domain<>'fulfillment' OR NEW.to_state NOT IN ('발송처리완료','이행중단') OR (NEW.transition_id='TRN-ORD-60' AND NEW.from_state='발송처리완료' AND NEW.to_state='발송처리완료') THEN
   IF NEW.terminal_time_source IS NOT NULL THEN RAISE EXCEPTION '종결 외 typed 시각 출처 금지' USING ERRCODE='23514'; END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
  item:=f.order_item_id;
  IF f.ended_at IS NOT NULL OR NEW.terminal_time_source IS NULL OR
   (NEW.to_state='발송처리완료' AND NEW.terminal_time_source<>'shipment_confirmation') OR
   (NEW.to_state='이행중단' AND NEW.terminal_time_source NOT IN ('channel','collection_confirmation')) THEN
   RAISE EXCEPTION '유효 이행/종결 시각 typed 출처 위반' USING ERRCODE='23514'; END IF;
  IF NEW.terminal_time_source='collection_confirmation' AND NOT public.so_stop_collection_basis(NEW.seller_id,item,NEW.transition_id,NEW.occurred_at,NEW.transaction_id) THEN
   RAISE EXCEPTION '취소 완료를 확인한 수집 시각 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_send_start_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE going uuid[]; fixed boolean; bad record; unsure boolean:=false; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다. 목록은 한 번만 읽는다.
 going:=public.so_handoff_open_items(NEW.seller_id,NEW.id);
 -- 제외가 이미 늦었을 수 있는 차수인가: 보내기를 시작한 적이 있거나, 양식 고정본으로 확정해 보낼 주문이 정해졌다. 그 밖의 첫 보내기의 제외는 보내기와 한 transaction에 적어도 된다.
 fixed:=NEW.template_snapshot_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.to_state='전송중');
 IF OLD.state='전달실패' THEN unsure:=coalesce((SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
   WHERE k.seller_id=NEW.seller_id AND k.batch_id=NEW.id AND k.to_state='전달실패' AND k.from_state<>'전달실패' ORDER BY k.aggregate_version DESC LIMIT 1),true); END IF;
 -- 이 줄이 생긴 뒤에 발주전송됨이 된 주문은 이미 이 발주서로 나갔다. 다른 발주서로 나갔던 것은 줄이 생기기 전이다.
 SELECT x.item,x.why INTO bad FROM (SELECT l.order_item_id item,CASE
   WHEN fixed AND EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) AND NOT public.so_line_left_out(l.seller_id,l.id) AND NOT sent.yes THEN '제외'
   WHEN l.order_item_id<>ALL(going) THEN NULL
   WHEN f.state IN ('신규','매칭필요','발주보류') THEN '보류'
   -- 확인이 필요한 교환의 재발송 건은 멈춘 뒤에 보낸다. 까닭을 모르는 실패에서 다시 보내는 것은 막지 않는다: 이미 갔을 수 있어 줄을 뺄 수 없고, 막으면 발주서 전체가 갇힌다.
   WHEN f.kind='replacement' AND f.state='발주대기' AND NOT sent.yes AND NOT unsure AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=f.seller_id AND c.id=f.replacement_claim_id AND c.exchange_outcome IS NOT NULL) THEN '교환'
   WHEN (f.state='이행중단' OR f.state='수취인가림' AND f.stopped_at IS NOT NULL) AND NOT sent.yes THEN '중단'
   -- 보내기 전에 판매처에서 발송된 주문이다(TRN-ORD-49~52). 줄을 끝내야 보낸다. 보낸 뒤 끝난 주문은 다시 보내는 것을 막지 않는다.
   WHEN (f.state='발송처리완료' OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL) AND NOT sent.yes THEN '발송' END why
  FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at) yes) sent
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL) x WHERE x.why IS NOT NULL ORDER BY x.item LIMIT 1;
 IF bad.why='제외' THEN RAISE EXCEPTION '제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='중단' THEN RAISE EXCEPTION '보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='발송' THEN RAISE EXCEPTION '보내기 전에 판매처에서 발송된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='교환' THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 보류하고 뺀 뒤에 보낼 수 있음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='보류' THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_send_result_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; item uuid:=NEW.order_item_id; line uuid; was text; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN line:=NEW.id; ELSIF TG_TABLE_NAME='po_assignments' THEN line:=OLD.line_id; ELSIF TG_TABLE_NAME='fulfillment_runs' THEN was:=OLD.state; END IF;
 -- 상품주문, 차수(UUID 순) 차례로 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다. 보내기를 시작하거나 결과를 적는 쪽은 차수 행을 고치므로 여기서 기다린다.
 -- 차수는 이 주문의 판 trigger(z_mutation_)가 잠그는 것과 같은 것을 같은 차례로 잠근다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(ARRAY(SELECT l.batch_id FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item UNION SELECT x.batch_id FROM public.po_exclusions x WHERE x.seller_id=s AND x.order_item_id=item)) ORDER BY p.id FOR UPDATE;
 IF line IS NOT NULL THEN
  -- 끝난 줄의 배정은 옮겨도 된다. 줄을 끝낼 때 이미 봤다.
  IF TG_TABLE_NAME='po_assignments' AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.id=line AND l.ended_at IS NOT NULL) THEN RETURN NULL; END IF;
  IF public.so_send_result_open(s,line) THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 취소는 상품주문의 모든 이행을 본다. 교환 재발송을 보내는 중에 온 취소도 결과를 기다린다. 보류는 그 이행만 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item AND l.ended_at IS NULL AND (TG_TABLE_NAME='claims' OR l.fulfillment_id=NEW.id) AND public.so_send_result_open(s,l.id,was)) THEN
  -- 판매처의 발송으로 끝내는 것(TRN-ORD-51)도 결과를 기다린다. 보냈으면 발주전송됨이 된 뒤 TRN-ORD-53·54다.
  IF TG_TABLE_NAME='fulfillment_runs' THEN
   IF NEW.state='발송처리완료' THEN
    IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 발송처리완료로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
    RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발송처리완료로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
  END IF;
  -- 받은 파일을 전했는지도 답하지 않았으면 그 물음이 먼저다(§23.5). 거부는 같고 글만 다르다.
  IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='claims' THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주를 보류할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR public.so_handoff_removed_by_exchange(p_seller,p_batch,p_item,p_after,NULL)
  OR public.so_handoff_removed_by_dispatch(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$function$;

CREATE OR REPLACE FUNCTION public.so_handoff_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; reached bigint; BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다. 상태를 이미 옮긴 뒤에만 센다.
 SELECT CASE WHEN NEW.batch_id IS NOT NULL THEN (SELECT p.version FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id)
  WHEN NEW.claim_id IS NOT NULL THEN (SELECT c.version FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id)
  ELSE (SELECT f.version FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id) END INTO reached;
 IF (reached>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 판매처의 거부나 철회를 조회로 확인한 결과다. 커넥터와 시스템은 모두 system으로 적는다.
 IF t IN ('TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37') THEN
  IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처의 취소 거부와 철회는 조회한 시스템만 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NEW.batch_id IS NOT NULL THEN SELECT * INTO b FROM public.purchase_orders WHERE seller_id=s AND id=NEW.batch_id; END IF;
 IF t IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18') THEN
  SELECT * INTO d FROM public.delivery_attempts WHERE seller_id=s AND mark_event_id=NEW.id;
  IF d.id IS NULL OR NEW.actor_type<>'owner' OR (d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id) THEN
   RAISE EXCEPTION '전달함 사건과 판매자 표시 기록 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-PO-17' THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND id=d.handoff_file_id;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  -- 다시 보내다 실패한 차수에는 전달된 뒤 끝난 줄(대체 공급처)이 있을 수 있다. 그 줄은 남은 줄이 아니지만 파일에는 들어 있다.
  IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version) THEN
   SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO items FROM unnest(items) x WHERE x=ANY(remaining) OR NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
     JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=x AND l.ended_at IS NOT NULL AND e.occurred_at<=l.ended_at);
  END IF;
  IF h.id IS NULL OR h.superseded_at IS NOT NULL OR items IS DISTINCT FROM remaining THEN RAISE EXCEPTION '전달함은 지금 받은 발주 파일로만 가능' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items)
    AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨')) THEN
   RAISE EXCEPTION '전달함에는 파일에 든 모든 주문의 발주전송됨 필요' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-08' AND e.transaction_id=pg_current_xact_id()
    JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL) THEN
   RAISE EXCEPTION '전달함과 함께 취소의 출고 중지 요청 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-25' THEN
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN RAISE EXCEPTION '발주 파일을 받은 차수의 전달함은 TRN-PO-17만 허용' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-08' THEN
  -- 이 사건이 나온 전달실패가 묻는 중이었는가. 같은 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id JOIN public.claims c ON c.seller_id=m.seller_id AND c.order_item_id=m.order_item_id AND c.kind='cancel'
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))
     AND (c.cancel_state='감지됨' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.from_state='감지됨' AND e.transition_id NOT IN ('TRN-CAN-17','TRN-CAN-32') AND e.transaction_id=pg_current_xact_id()))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files file
   JOIN public.asset_order_items m ON m.seller_id=file.seller_id AND m.asset_id=file.asset_id
   JOIN public.po_lines l ON l.seller_id=file.seller_id AND l.batch_id=file.batch_id AND l.order_item_id=m.order_item_id
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE file.seller_id=s AND file.batch_id=NEW.batch_id AND file.created_at<=NEW.recorded_at
    AND (file.superseded_at IS NULL OR file.superseded_at>NEW.recorded_at)
    AND (b.delivered_at IS NULL OR b.delivered_at>NEW.recorded_at)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
  -- 판매처에서 이미 발송된 것을 확인하고 전했는지 묻는 주문(TRN-ORD-61)도 같다. 같은 transaction에서 끝내도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND public.so_handoff_dispatch_asked(s,m.order_item_id,x.created_at)) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())
    AND NOT public.so_handoff_removed_by_exchange(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())
    AND NOT public.so_handoff_removed_by_dispatch(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c
   WHERE c.seller_id=s AND c.kind='cancel' AND c.cancel_state='감지됨'
    AND (c.order_item_id=ANY(items) AND c.order_item_id<>ALL(remaining)
     OR c.order_item_id=ANY(remaining) AND EXISTS(SELECT 1 FROM public.fulfillment_runs f
     WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기'))) THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item=ANY(remaining) AND public.so_handoff_dispatch_asked(s,x.item,h.created_at)) THEN
   RAISE EXCEPTION '판매처에서 이미 발송된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  -- 뺀 줄은 위에서 취소를 먼저 확인했다. 여기서는 멈출 재발송이 남았는지만 본다.
  IF EXISTS(SELECT 1 FROM public.po_lines l
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=ANY(items) AND l.order_item_id=ANY(remaining)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일의 멈춰야 할 재발송을 모두 보류하고 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_assignments a JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id WHERE a.seller_id=s AND a.batch_id=NEW.batch_id AND l.ended_at IS NOT NULL) THEN
   RAISE EXCEPTION '끝난 줄의 배정이 남아 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-35','TRN-PO-36') THEN
  IF NEW.actor_type<>'system' OR cardinality(public.so_handoff_open_items(s,NEW.batch_id))>0 THEN RAISE EXCEPTION '보낼 상품주문이 하나도 없는 차수만 시스템이 취소' USING ERRCODE='23514'; END IF;
  -- 받은 파일이 살아 있으면 이미 전했을 수 있다. 전달된 적이 있으면 물을 것이 없다.
  IF b.delivered_at IS NULL AND EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id AND x.superseded_at IS NULL) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 판매자가 답해야 끝나는 차수' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-38' THEN
  IF NEW.actor_type<>'owner' OR b.channel_snapshot='self' OR b.mode_snapshot='automatic' THEN RAISE EXCEPTION '자동 발주와 자체 출고가 아닌 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-39' THEN
  -- 전달실패가 된 자동 발주는 저절로 나가지 않으므로 뺄 수 있다.
  IF NEW.actor_type<>'owner' OR NOT public.so_handoff_direct_batch(s,NEW.batch_id) THEN RAISE EXCEPTION '파일로 전할 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
  -- 대체된 판을 받은 기록도 센다. 이미 전한 파일의 주문이 다음 발주로 또 나가지 않게 한다.
  IF b.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN
   RAISE EXCEPTION '발주 파일을 받은 차수는 뺄 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-05' OR NEW.domain='cancel' AND NEW.from_state='감지됨' THEN
  -- 답을 기다리는 취소(DB.md §23.5). 전송중에도 같다. 차수가 전달됐거나 판이 대체됐으면 답한 것이다.
  IF NEW.claim_id IS NOT NULL THEN SELECT order_item_id INTO item FROM public.claims WHERE seller_id=s AND id=NEW.claim_id;
  ELSE SELECT order_item_id INTO item FROM public.fulfillment_runs WHERE seller_id=s AND id=NEW.fulfillment_id; END IF;
  IF EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files x ON x.seller_id=m.seller_id AND x.asset_id=m.asset_id AND x.superseded_at IS NULL
    JOIN public.purchase_orders p ON p.seller_id=x.seller_id AND p.id=x.batch_id AND p.delivered_at IS NULL JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id
    WHERE m.seller_id=s AND m.order_item_id=item
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_handoff_file_valid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; p public.batch_handoff_files; items uuid[]; before uuid[]; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=NEW.superseded_event_id AND e.batch_id=NEW.batch_id AND e.transition_id IN ('TRN-PO-33','TRN-PO-34') AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '발주 파일 대체에 같은 transaction의 답 사건 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NOT public.so_handoff_direct_batch(s,NEW.batch_id) OR NOT EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=s AND b.id=NEW.batch_id AND b.state='전달실패') THEN
  RAISE EXCEPTION '직접 전달을 기다리는 확정 차수만 발주 파일을 받을 수 있음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_assets f WHERE f.seller_id=s AND f.id=NEW.asset_id AND f.purpose='batch_export' AND f.contains_pii AND f.inspection_state='사용가능' AND f.deleted_at IS NULL) THEN
  RAISE EXCEPTION '검사를 마친 발주 파일만 허용' USING ERRCODE='23514'; END IF;
 items:=public.so_handoff_file_items(s,NEW.asset_id);
 IF cardinality(items)=0 OR items IS DISTINCT FROM public.so_handoff_open_items(s,NEW.batch_id) THEN
  RAISE EXCEPTION '발주 파일의 상품주문이 남은 발주 줄과 다름' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items) AND (f.state IN ('발주보류','이행중단')
    -- 보내기 전에 판매처에서 발송된 주문이다(so_send_start_guard와 같은 조건).
    OR ((f.state='발송처리완료' OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at))
    OR (f.state='발주대기' AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨')))) THEN
  RAISE EXCEPTION '취소가 감지됐거나 멈추거나 이미 발송된 주문은 발주 파일에 넣지 않음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.batch_handoff_downloads d WHERE d.seller_id=s AND d.batch_id=NEW.batch_id AND d.file_id=NEW.id) THEN
  RAISE EXCEPTION '받은 기록이 없는 발주 파일 판 금지' USING ERRCODE='23514'; END IF;
 IF NEW.prior_file_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.batch_handoff_files WHERE seller_id=s AND id=NEW.prior_file_id;
 before:=public.so_handoff_file_items(s,p.asset_id);
 IF p.file_no IS DISTINCT FROM NEW.file_no-1 OR p.superseded_at IS NULL OR NOT items<@before OR cardinality(items)>=cardinality(before) THEN
  RAISE EXCEPTION '새 발주 파일은 대체된 바로 앞 판에서 주문을 뺀 것만 허용' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(before) x(item) WHERE x.item<>ALL(items) AND NOT public.so_handoff_item_removed(s,NEW.batch_id,x.item,p.created_at)) THEN
  RAISE EXCEPTION '앞 판 뒤에 취소되거나 다른 공급처로 옮긴 주문만 뺄 수 있음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   -- 끝난 시각(ended_at)은 앱이 적는 값이라 믿지 않는다. 앞선 transaction에서 옮기거나 연결을 푼 사건이 저장됐다면 그때는 이미 빠진 줄이다. 그런 사건이 없으면 지금까지의 일을 모두 본다.
   -- 그 transaction에서 이 이행의 마지막 사건만 근거다. commit 때 남은 줄은 이행의 공급처와 같아야 하므로, 떠난 채로 끝났을 때만 옛 줄이 빠졌다고 할 수 있다.
   -- 공급처가 같은 연결 변경은 그 줄이 남았을 수도 있어, 뒤이어 만든 새 줄이 있을 때만 근거로 본다.
   -- 사건이 없어도 차수가 움직이기 전(첫 사건 앞)에 끝난 줄은 그때 빠진 것이다. 이 시각은 so_line_end_time이 지킨다.
   CROSS JOIN LATERAL (SELECT coalesce(min(greatest(e.recorded_at,n.t)),(SELECT CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id),'infinity') t FROM public.state_events e
     LEFT JOIN LATERAL (SELECT min(m.created_at) t FROM public.po_lines m WHERE m.seller_id=p_seller AND m.fulfillment_id=p_run AND m.created_at>l.created_at AND m.created_at<transaction_timestamp()) n
      ON e.transition_id IN ('TRN-ORD-46','TRN-ORD-47') AND (e.switch_snapshot#>>'{to,supplier_id}')::uuid=l.supplier_id
     WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id<>pg_current_xact_id() AND e.recorded_at>l.created_at AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')
      AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e.switch_snapshot#>>'{to,supplier_id}')::uuid<>l.supplier_id OR n.t IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)) gone
   WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NOT NULL
    AND (p.state='전송전확인' AND gone.t='infinity' OR public.so_batch_maybe_sent(p_seller,p.id,l.order_item_id,gone.t))
    -- 품절로 돌아온 주문(TRN-ORD-18)은 옛 차수에서 나가지 않는 것이 정해졌다. 대체 공급처의 줄에는 쓰지 않는다: 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄이다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
      WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at)
    -- 취소로 뺀 주문은 뺄 때 아직 나갔을 수 없던 차수일 때만 봐준다. 보내는 중에 뺀 주문은 위의 검사를 그대로 받는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events o WHERE o.seller_id=p_seller AND o.fulfillment_id=p_run AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
      AND (public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id)
        OR public.so_handoff_removed_by_exchange(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id))
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    -- 발주하기 전에 판매처의 발송으로 끝난 주문(TRN-ORD-49~52)은 끝날 때까지 나갔을 수 없던 차수를 봐준다. 끝난 이행은 그 뒤의 보내기에 실리지 않는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events d WHERE d.seller_id=p_seller AND d.fulfillment_id=p_run AND d.transition_id IN ('TRN-ORD-49','TRN-ORD-50','TRN-ORD-51','TRN-ORD-52')
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,d.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $function$;

CREATE OR REPLACE TRIGGER zz_send_result AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (OLD.state='발주대기' AND NEW.state IN ('발주보류','발송처리완료')) EXECUTE FUNCTION public.so_send_result_guard();

CREATE FUNCTION public.so_marketplace_fact_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN RAISE EXCEPTION '판매처 발송 시각과 끝낸 근거는 끝날 때 한 번만 기록' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.recipient_not_collected AND NOT NEW.recipient_not_collected THEN RAISE EXCEPTION '받는 사람을 가져오지 않았다는 표시는 되돌릴 수 없음' USING ERRCODE='23514'; END IF;
  IF OLD.last_unshipped_at IS NOT NULL AND (NEW.last_unshipped_at>=OLD.last_unshipped_at) IS NOT TRUE THEN RAISE EXCEPTION '발송 전이라고 확인한 시각은 뒤로 갈 수 없음' USING ERRCODE='23514'; END IF;
  IF OLD.undispatched_read_at IS NOT NULL AND NEW.external_observed_at<OLD.external_observed_at THEN
   RAISE EXCEPTION '앞선 읽기보다 이른 관측 시각' USING ERRCODE='23514'; END IF;
  -- 늦게 끝난 읽기가 그 사이의 읽기를 덮지 못하게 한다. 관측 시각과 한 UPDATE로 적어야 마지막 읽기인지 안다.
  IF NEW.undispatched_read_at IS DISTINCT FROM OLD.undispatched_read_at AND (NEW.undispatched_read_at=NEW.external_observed_at AND NEW.undispatched_read_at>OLD.external_observed_at) IS NOT TRUE THEN
   RAISE EXCEPTION '발송되지 않은 것으로 읽은 시각은 앞선 읽기보다 늦은 관측 시각과 함께 기록' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.last_unshipped_at>clock_timestamp() THEN RAISE EXCEPTION '발송 전이라고 확인한 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 IF NEW.undispatched_read_at>clock_timestamp() THEN RAISE EXCEPTION '발송되지 않은 것으로 읽은 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.so_marketplace_fact_guard() FROM PUBLIC;
CREATE TRIGGER marketplace_facts_once BEFORE UPDATE ON public.fulfillment_runs FOR EACH ROW
 WHEN (OLD.dispatched_confirmed_at IS NOT NULL AND (OLD.marketplace_dispatched_at IS DISTINCT FROM NEW.marketplace_dispatched_at OR OLD.marketplace_close_basis IS DISTINCT FROM NEW.marketplace_close_basis)) EXECUTE FUNCTION public.so_marketplace_fact_guard();
CREATE TRIGGER marketplace_facts_insert BEFORE INSERT ON public.order_items FOR EACH ROW WHEN (NEW.last_unshipped_at IS NOT NULL OR NEW.undispatched_read_at IS NOT NULL) EXECUTE FUNCTION public.so_marketplace_fact_guard();
CREATE TRIGGER marketplace_facts_update BEFORE UPDATE ON public.order_items FOR EACH ROW
 WHEN (OLD.last_unshipped_at IS DISTINCT FROM NEW.last_unshipped_at OR OLD.undispatched_read_at IS DISTINCT FROM NEW.undispatched_read_at OR OLD.recipient_not_collected IS DISTINCT FROM NEW.recipient_not_collected OR NEW.external_observed_at<OLD.external_observed_at) EXECUTE FUNCTION public.so_marketplace_fact_guard();

CREATE FUNCTION public.so_recipient_not_collected_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 -- 받는 사람을 넣는 쪽은 상품주문 행을 먼저 잠근다(zz_recipient_retention). 표시하는 쪽은 그 행을 고치므로 서로 기다린다.
 IF TG_TABLE_NAME='order_recipients' THEN
  IF EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id=NEW.order_item_id AND i.recipient_not_collected) THEN
   RAISE EXCEPTION '받는 사람을 가져오지 않은 주문에는 받는 사람 정보를 저장하지 않음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.order_recipients r WHERE r.seller_id=NEW.seller_id AND r.order_item_id=NEW.id) THEN
  RAISE EXCEPTION '받는 사람을 가져오지 않은 주문에는 받는 사람 정보를 저장하지 않음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fulfillment_runs f JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-49' AND e.transaction_id=pg_current_xact_id()
   WHERE f.seller_id=NEW.seller_id AND f.order_item_id=NEW.id) THEN
  RAISE EXCEPTION '받는 사람을 가져오지 않았다는 표시는 처음 읽을 때 끝난 주문(TRN-ORD-49)과 함께 저장' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_recipient_not_collected_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER recipient_not_collected_insert AFTER INSERT ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.recipient_not_collected) EXECUTE FUNCTION public.so_recipient_not_collected_guard();
CREATE CONSTRAINT TRIGGER recipient_not_collected_update AFTER UPDATE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.recipient_not_collected AND NOT OLD.recipient_not_collected) EXECUTE FUNCTION public.so_recipient_not_collected_guard();
CREATE TRIGGER recipient_not_collected AFTER INSERT OR UPDATE OF order_item_id ON public.order_recipients FOR EACH ROW EXECUTE FUNCTION public.so_recipient_not_collected_guard();

CREATE FUNCTION public.so_marketplace_dispatch_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE s uuid:=NEW.seller_id; t text; f public.fulfillment_runs; basis text;
 before_order constant text[]:=ARRAY['TRN-ORD-49','TRN-ORD-50','TRN-ORD-51','TRN-ORD-52'];
 closes constant text[]:=before_order||ARRAY['TRN-ORD-53','TRN-ORD-54','TRN-ORD-55','TRN-ORD-56','TRN-ORD-57','TRN-ORD-58','TRN-ORD-59']; BEGIN
 IF TG_TABLE_NAME='claims' THEN
  -- 끝내는 사건의 검사를 먼저 당겨 지난 뒤 같은 transaction에서 취소를 연 길이다. 뒤의 transaction에 온 취소는 발송된 뒤의 취소라 받는다.
  IF EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.id AND c.cancel_state<>ALL(public.so_claim_terminal_states()))
   AND EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id=ANY(closes||ARRAY['TRN-ORD-61'])
    WHERE r.seller_id=s AND r.order_item_id=NEW.order_item_id) THEN
   RAISE EXCEPTION '열린 취소가 있는 주문은 판매처의 발송으로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 t:=NEW.transition_id; SELECT * INTO f FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id;
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다.
 IF (f.version>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;

 IF t IN ('TRN-ORD-60','TRN-ORD-62') THEN
  IF NEW.actor_type<>'owner' THEN RAISE EXCEPTION '공급처가 보낸 것이 아니라는 표시는 대표만 기록' USING ERRCODE='23514'; END IF;
  -- 60이 끝낸 사건과 같은 시각이면 보관 근거가 두 사건을 가리킨다.
  IF (NEW.occurred_at>f.dispatched_confirmed_at) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.transition_id IN ('TRN-ORD-53','TRN-ORD-54','TRN-ORD-56') AND e.occurred_at=f.dispatched_confirmed_at) THEN
   RAISE EXCEPTION '발주한 뒤 판매처의 발송으로 끝난 주문만 공급처가 보낸 것이 아니라고 표시' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.shipments h WHERE h.seller_id=s AND h.fulfillment_id=f.id AND h.source<>'marketplace') THEN
   RAISE EXCEPTION '공급처의 송장이 있는 주문은 공급처가 보낸 것이 아니라고 표시할 수 없음' USING ERRCODE='23514'; END IF;
  -- 마지막으로 든 차수가 이 주문을 내보낸 곳이다.
  IF (SELECT p.channel_snapshot FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=s AND l.fulfillment_id=f.id ORDER BY l.created_at DESC,l.id LIMIT 1)='self' THEN
   RAISE EXCEPTION '자체 출고 주문은 공급처가 보낸 것이 아니라고 표시할 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;

 IF t<>ALL(closes) AND t<>'TRN-ORD-61' THEN
  IF f.marketplace_close_basis IS NOT NULL THEN RAISE EXCEPTION '판매처의 발송을 근거로 끝낸 주문(TRN-ORD-49~59)에만 끝낸 근거를 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;

 IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처에서 읽은 발송은 시스템만 기록' USING ERRCODE='23514'; END IF;
 IF f.kind='replacement' THEN RAISE EXCEPTION '우리가 만든 교환 재발송 건은 판매처의 발송으로 끝내지 않음' USING ERRCODE='23514'; END IF;
 -- 취소를 여는 쪽과 이 이행을 고친 쪽은 모두 상품주문 행을 먼저 잠근다.
 IF EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '열린 취소가 있는 주문은 판매처의 발송으로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 -- 61은 끝난 것이 아니므로 근거를 사건의 까닭에 적는다.
 basis:=CASE WHEN t='TRN-ORD-61' THEN NEW.reason_code ELSE f.marketplace_close_basis END;
 IF (basis IN ('dispatch_status','dispatched_at','claim')) IS NOT TRUE THEN RAISE EXCEPTION '판매처에서 발송을 확인한 근거 필요' USING ERRCODE='23514'; END IF;
 IF basis='claim' THEN
  IF t<>ALL(before_order||ARRAY['TRN-ORD-61']) THEN RAISE EXCEPTION '발주한 뒤에는 판매처의 발송 상태나 발송 시각으로만 끝낼 수 있음' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=f.order_item_id AND c.kind IN ('return','exchange')) THEN
   RAISE EXCEPTION '반품이나 교환이 들어온 주문만 그것을 근거로 끝낼 수 있음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=f.order_item_id AND i.external_order_type='EXCHANGE_REPLACEMENT') THEN
   RAISE EXCEPTION '판매처가 만든 교환 재발송 주문은 반품이나 교환만으로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-ORD-51' AND public.so_handoff_unanswered(s,f.order_item_id) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 발송처리완료로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 IF t='TRN-ORD-61' AND NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id AND p.delivered_at IS NULL
   JOIN public.batch_handoff_files h ON h.seller_id=l.seller_id AND h.batch_id=l.batch_id AND h.superseded_at IS NULL JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=l.order_item_id
   WHERE l.seller_id=s AND l.fulfillment_id=f.id AND l.ended_at IS NULL) THEN
  RAISE EXCEPTION '전했는지 답하지 않은 발주 파일에 든 주문만 이미 발송됨을 물음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_marketplace_dispatch_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER marketplace_dispatch_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.domain='fulfillment' AND (NEW.to_state='발송처리완료' OR NEW.transition_id IN ('TRN-ORD-61','TRN-ORD-62'))) EXECUTE FUNCTION public.so_marketplace_dispatch_guard();
CREATE CONSTRAINT TRIGGER marketplace_dispatch_claim AFTER INSERT ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind='cancel') EXECUTE FUNCTION public.so_marketplace_dispatch_guard();

CREATE FUNCTION public.so_release_replaced_tracking() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ BEGIN
 -- 판매처의 다른 번호가 지금 송장이 되면 이력이 된 우리 번호가 다른 주문을 계속 막지 않게 그 예약만 지운다. 같은 번호면 둔다.
 DELETE FROM public.tracking_reservations r USING public.shipments n,public.shipments was
  WHERE n.seller_id=NEW.seller_id AND n.id=NEW.current_shipment_id AND n.fulfillment_id=NEW.id AND n.source='marketplace'
   AND r.seller_id=NEW.seller_id AND r.order_item_id=NEW.order_item_id AND r.tracking_number_key<>n.tracking_number_key
   AND was.seller_id=r.seller_id AND was.id=r.shipment_id AND was.fulfillment_id=NEW.id;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_release_replaced_tracking() FROM PUBLIC;
CREATE TRIGGER replaced_tracking AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (NEW.current_shipment_id IS NOT NULL AND NEW.current_shipment_id IS DISTINCT FROM OLD.current_shipment_id) EXECUTE FUNCTION public.so_release_replaced_tracking();

CREATE FUNCTION public.so_marketplace_shipment_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
DECLARE s uuid:=NEW.seller_id; run uuid; h public.shipments; f public.fulfillment_runs; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN run:=NEW.id;
 ELSIF TG_TABLE_NAME='shipments' THEN run:=NEW.fulfillment_id;
 ELSE
  SELECT * INTO h FROM public.shipments x WHERE x.seller_id=s AND x.id=NEW.shipment_id; run:=h.fulfillment_id;
  IF h.source='marketplace' THEN RAISE EXCEPTION '판매처에서 읽은 송장으로는 송장 번호를 예약하지 않음' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT * INTO f FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=run;
 IF TG_TABLE_NAME='shipments' THEN
  IF NEW.source='marketplace' AND f.dispatched_confirmed_at IS NULL THEN RAISE EXCEPTION '판매처에서 읽은 송장은 발송처리완료로 끝난 이행에만 기록' USING ERRCODE='23514'; END IF;
 END IF;
 SELECT * INTO h FROM public.shipments x WHERE x.seller_id=s AND x.fulfillment_id=run AND x.source='marketplace' AND x.superseded_at IS NULL ORDER BY x.revision DESC LIMIT 1;
 IF h.id IS NULL THEN RETURN NULL; END IF;
 IF f.current_shipment_id IS DISTINCT FROM h.id THEN RAISE EXCEPTION '판매처에서 읽은 송장이 지금 송장이어야 함' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.shipments x WHERE x.seller_id=s AND x.fulfillment_id=run AND x.id<>h.id AND x.superseded_at IS NULL) THEN
  RAISE EXCEPTION '판매처의 송장이 지금 송장이면 앞 송장은 이력이어야 함' USING ERRCODE='23514'; END IF;
 -- 송장을 넣기 전에 지금 송장으로 가리켰거나, 뒤에 다시 예약한 길이다.
 IF EXISTS(SELECT 1 FROM public.tracking_reservations r JOIN public.shipments x ON x.seller_id=r.seller_id AND x.id=r.shipment_id WHERE r.seller_id=s AND r.order_item_id=f.order_item_id AND x.fulfillment_id=run AND r.tracking_number_key<>h.tracking_number_key) THEN
  RAISE EXCEPTION '이력이 된 송장의 번호 예약이 남음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_marketplace_shipment_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER marketplace_shipment AFTER INSERT ON public.shipments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_marketplace_shipment_guard();
CREATE CONSTRAINT TRIGGER marketplace_shipment_update AFTER UPDATE ON public.shipments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.superseded_at IS DISTINCT FROM OLD.superseded_at) EXECUTE FUNCTION public.so_marketplace_shipment_guard();
CREATE CONSTRAINT TRIGGER marketplace_shipment_current AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.current_shipment_id IS DISTINCT FROM OLD.current_shipment_id) EXECUTE FUNCTION public.so_marketplace_shipment_guard();
CREATE CONSTRAINT TRIGGER marketplace_shipment_reserved AFTER INSERT OR UPDATE ON public.tracking_reservations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_marketplace_shipment_guard();

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.order_items,public.fulfillment_runs,public.shipments IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.claims,public.tracking_reservations,public.order_recipients,public.state_events IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.state_events WHERE domain='fulfillment' AND transition_id=ANY(ARRAY(SELECT 'TRN-ORD-'||n FROM generate_series(49,62) n)))
  OR EXISTS(SELECT 1 FROM public.shipments WHERE source='marketplace')
  OR EXISTS(SELECT 1 FROM public.fulfillment_runs WHERE marketplace_dispatched_at IS NOT NULL)
  OR EXISTS(SELECT 1 FROM public.order_items WHERE last_unshipped_at IS NOT NULL OR undispatched_read_at IS NOT NULL) THEN
  RAISE EXCEPTION '판매처에서 읽은 발송이나 송장, 발송 전이라고 확인한 시각이 저장되어 되돌릴 수 없음' USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER marketplace_shipment_reserved ON public.tracking_reservations;
DROP TRIGGER marketplace_shipment_current ON public.fulfillment_runs;
DROP TRIGGER marketplace_shipment_update ON public.shipments;
DROP TRIGGER marketplace_shipment ON public.shipments;
DROP FUNCTION public.so_marketplace_shipment_guard();
DROP TRIGGER replaced_tracking ON public.fulfillment_runs;
DROP FUNCTION public.so_release_replaced_tracking();
DROP TRIGGER marketplace_dispatch_claim ON public.claims;
DROP TRIGGER marketplace_dispatch_event ON public.state_events;
DROP FUNCTION public.so_marketplace_dispatch_guard();
DROP TRIGGER recipient_not_collected ON public.order_recipients;
DROP TRIGGER recipient_not_collected_update ON public.order_items;
DROP TRIGGER recipient_not_collected_insert ON public.order_items;
DROP FUNCTION public.so_recipient_not_collected_guard();
DROP TRIGGER marketplace_facts_update ON public.order_items;
DROP TRIGGER marketplace_facts_insert ON public.order_items;
DROP TRIGGER marketplace_facts_once ON public.fulfillment_runs;
DROP FUNCTION public.so_marketplace_fact_guard();

CREATE OR REPLACE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
   -- 끝난 시각(ended_at)은 앱이 적는 값이라 믿지 않는다. 앞선 transaction에서 옮기거나 연결을 푼 사건이 저장됐다면 그때는 이미 빠진 줄이다. 그런 사건이 없으면 지금까지의 일을 모두 본다.
   -- 그 transaction에서 이 이행의 마지막 사건만 근거다. commit 때 남은 줄은 이행의 공급처와 같아야 하므로, 떠난 채로 끝났을 때만 옛 줄이 빠졌다고 할 수 있다.
   -- 공급처가 같은 연결 변경은 그 줄이 남았을 수도 있어, 뒤이어 만든 새 줄이 있을 때만 근거로 본다.
   -- 사건이 없어도 차수가 움직이기 전(첫 사건 앞)에 끝난 줄은 그때 빠진 것이다. 이 시각은 so_line_end_time이 지킨다.
   CROSS JOIN LATERAL (SELECT coalesce(min(greatest(e.recorded_at,n.t)),(SELECT CASE WHEN l.ended_at<min(b.occurred_at) THEN l.ended_at END FROM public.state_events b WHERE b.seller_id=p_seller AND b.batch_id=l.batch_id),'infinity') t FROM public.state_events e
     LEFT JOIN LATERAL (SELECT min(m.created_at) t FROM public.po_lines m WHERE m.seller_id=p_seller AND m.fulfillment_id=p_run AND m.created_at>l.created_at AND m.created_at<transaction_timestamp()) n
      ON e.transition_id IN ('TRN-ORD-46','TRN-ORD-47') AND (e.switch_snapshot#>>'{to,supplier_id}')::uuid=l.supplier_id
     WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id<>pg_current_xact_id() AND e.recorded_at>l.created_at AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')
      AND (e.transition_id IN ('TRN-ORD-35','TRN-ORD-36') OR (e.switch_snapshot#>>'{to,supplier_id}')::uuid<>l.supplier_id OR n.t IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM public.state_events z WHERE z.seller_id=p_seller AND z.fulfillment_id=p_run AND z.transaction_id=e.transaction_id AND z.aggregate_version>e.aggregate_version)) gone
   WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NOT NULL
    AND (p.state='전송전확인' AND gone.t='infinity' OR public.so_batch_maybe_sent(p_seller,p.id,l.order_item_id,gone.t))
    -- 품절로 돌아온 주문(TRN-ORD-18)은 옛 차수에서 나가지 않는 것이 정해졌다. 대체 공급처의 줄에는 쓰지 않는다: 18보다 앞선 transaction의 사건보다 먼저 만든 줄만 옛 줄이다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events e JOIN public.state_events b ON b.seller_id=e.seller_id AND b.fulfillment_id=e.fulfillment_id AND b.aggregate_version<e.aggregate_version AND b.transaction_id<>e.transaction_id
      WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND b.recorded_at>l.created_at)
    -- 취소로 뺀 주문은 뺄 때 아직 나갔을 수 없던 차수일 때만 봐준다. 보내는 중에 뺀 주문은 위의 검사를 그대로 받는다.
    AND NOT EXISTS(SELECT 1 FROM public.state_events o WHERE o.seller_id=p_seller AND o.fulfillment_id=p_run AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
      AND (public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id)
        OR public.so_handoff_removed_by_exchange(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id))
      AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $function$;

CREATE OR REPLACE FUNCTION public.so_handoff_file_valid()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; p public.batch_handoff_files; items uuid[]; before uuid[]; BEGIN
 IF TG_OP='UPDATE' THEN
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=NEW.superseded_event_id AND e.batch_id=NEW.batch_id AND e.transition_id IN ('TRN-PO-33','TRN-PO-34') AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '발주 파일 대체에 같은 transaction의 답 사건 필요' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NOT public.so_handoff_direct_batch(s,NEW.batch_id) OR NOT EXISTS(SELECT 1 FROM public.purchase_orders b WHERE b.seller_id=s AND b.id=NEW.batch_id AND b.state='전달실패') THEN
  RAISE EXCEPTION '직접 전달을 기다리는 확정 차수만 발주 파일을 받을 수 있음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_assets f WHERE f.seller_id=s AND f.id=NEW.asset_id AND f.purpose='batch_export' AND f.contains_pii AND f.inspection_state='사용가능' AND f.deleted_at IS NULL) THEN
  RAISE EXCEPTION '검사를 마친 발주 파일만 허용' USING ERRCODE='23514'; END IF;
 items:=public.so_handoff_file_items(s,NEW.asset_id);
 IF cardinality(items)=0 OR items IS DISTINCT FROM public.so_handoff_open_items(s,NEW.batch_id) THEN
  RAISE EXCEPTION '발주 파일의 상품주문이 남은 발주 줄과 다름' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items) AND (f.state IN ('발주보류','이행중단')
    OR (f.state='발주대기' AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨')))) THEN
  RAISE EXCEPTION '취소가 감지됐거나 멈춘 주문은 발주 파일에 넣지 않음' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.batch_handoff_downloads d WHERE d.seller_id=s AND d.batch_id=NEW.batch_id AND d.file_id=NEW.id) THEN
  RAISE EXCEPTION '받은 기록이 없는 발주 파일 판 금지' USING ERRCODE='23514'; END IF;
 IF NEW.prior_file_id IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.batch_handoff_files WHERE seller_id=s AND id=NEW.prior_file_id;
 before:=public.so_handoff_file_items(s,p.asset_id);
 IF p.file_no IS DISTINCT FROM NEW.file_no-1 OR p.superseded_at IS NULL OR NOT items<@before OR cardinality(items)>=cardinality(before) THEN
  RAISE EXCEPTION '새 발주 파일은 대체된 바로 앞 판에서 주문을 뺀 것만 허용' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(before) x(item) WHERE x.item<>ALL(items) AND NOT public.so_handoff_item_removed(s,NEW.batch_id,x.item,p.created_at)) THEN
  RAISE EXCEPTION '앞 판 뒤에 취소되거나 다른 공급처로 옮긴 주문만 뺄 수 있음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_handoff_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; reached bigint; BEGIN
 -- 검사를 IMMEDIATE로 당기고 사건을 상태보다 먼저 쓰면 아래 조건을 본 뒤에 나머지를 바꿀 수 있다. 상태를 이미 옮긴 뒤에만 센다.
 SELECT CASE WHEN NEW.batch_id IS NOT NULL THEN (SELECT p.version FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id)
  WHEN NEW.claim_id IS NOT NULL THEN (SELECT c.version FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id)
  ELSE (SELECT f.version FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id) END INTO reached;
 IF (reached>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 판매처의 거부나 철회를 조회로 확인한 결과다. 커넥터와 시스템은 모두 system으로 적는다.
 IF t IN ('TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37') THEN
  IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '판매처의 취소 거부와 철회는 조회한 시스템만 기록' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NEW.batch_id IS NOT NULL THEN SELECT * INTO b FROM public.purchase_orders WHERE seller_id=s AND id=NEW.batch_id; END IF;
 IF t IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18') THEN
  SELECT * INTO d FROM public.delivery_attempts WHERE seller_id=s AND mark_event_id=NEW.id;
  IF d.id IS NULL OR NEW.actor_type<>'owner' OR (d.confirmed_by,d.confirmed_at,d.batch_id,d.claim_id) IS DISTINCT FROM (NEW.actor_id,NEW.occurred_at,NEW.batch_id,NEW.claim_id) THEN
   RAISE EXCEPTION '전달함 사건과 판매자 표시 기록 불일치' USING ERRCODE='23514'; END IF;
 END IF;
 IF t='TRN-PO-17' THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND id=d.handoff_file_id;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  -- 다시 보내다 실패한 차수에는 전달된 뒤 끝난 줄(대체 공급처)이 있을 수 있다. 그 줄은 남은 줄이 아니지만 파일에는 들어 있다.
  IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version) THEN
   SELECT coalesce(array_agg(x ORDER BY x),'{}') INTO items FROM unnest(items) x WHERE x=ANY(remaining) OR NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
     JOIN public.state_events e ON e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발주전송됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=x AND l.ended_at IS NOT NULL AND e.occurred_at<=l.ended_at);
  END IF;
  IF h.id IS NULL OR h.superseded_at IS NOT NULL OR items IS DISTINCT FROM remaining THEN RAISE EXCEPTION '전달함은 지금 받은 발주 파일로만 가능' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL AND l.order_item_id=ANY(items)
    AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨')) THEN
   RAISE EXCEPTION '전달함에는 파일에 든 모든 주문의 발주전송됨 필요' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.transition_id='TRN-ORD-08' AND e.transaction_id=pg_current_xact_id()
    JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel' AND c.cancel_state='감지됨' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.ended_at IS NULL) THEN
   RAISE EXCEPTION '전달함과 함께 취소의 출고 중지 요청 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-25' THEN
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN RAISE EXCEPTION '발주 파일을 받은 차수의 전달함은 TRN-PO-17만 허용' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-08' THEN
  -- 이 사건이 나온 전달실패가 묻는 중이었는가. 같은 transaction의 뒤 단계가 조건을 지워도 앞의 상태로 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=NEW.batch_id AND e.to_state='전달됨' AND e.aggregate_version<NEW.aggregate_version)
   AND EXISTS(SELECT 1 FROM public.batch_handoff_files x JOIN public.asset_order_items m ON m.seller_id=x.seller_id AND m.asset_id=x.asset_id
    JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id JOIN public.claims c ON c.seller_id=m.seller_id AND c.order_item_id=m.order_item_id AND c.kind='cancel'
    WHERE x.seller_id=s AND x.batch_id=NEW.batch_id
     AND (x.superseded_event_id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.id=x.superseded_event_id AND e.aggregate_version>NEW.aggregate_version))
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))
     AND (c.cancel_state='감지됨' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.from_state='감지됨' AND e.transition_id NOT IN ('TRN-CAN-17','TRN-CAN-32') AND e.transaction_id=pg_current_xact_id()))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.batch_handoff_files file
   JOIN public.asset_order_items m ON m.seller_id=file.seller_id AND m.asset_id=file.asset_id
   JOIN public.po_lines l ON l.seller_id=file.seller_id AND l.batch_id=file.batch_id AND l.order_item_id=m.order_item_id
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE file.seller_id=s AND file.batch_id=NEW.batch_id AND file.created_at<=NEW.recorded_at
    AND (file.superseded_at IS NULL OR file.superseded_at>NEW.recorded_at)
    AND (b.delivered_at IS NULL OR b.delivered_at>NEW.recorded_at)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 다시 보낼 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())
    AND NOT public.so_handoff_removed_by_exchange(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c
   WHERE c.seller_id=s AND c.kind='cancel' AND c.cancel_state='감지됨'
    AND (c.order_item_id=ANY(items) AND c.order_item_id<>ALL(remaining)
     OR c.order_item_id=ANY(remaining) AND EXISTS(SELECT 1 FROM public.fulfillment_runs f
     WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기'))) THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
  -- 뺀 줄은 위에서 취소를 먼저 확인했다. 여기서는 멈출 재발송이 남았는지만 본다.
  IF EXISTS(SELECT 1 FROM public.po_lines l
   JOIN public.fulfillment_runs r ON r.seller_id=l.seller_id AND r.id=l.fulfillment_id AND r.kind='replacement'
   WHERE l.seller_id=s AND l.batch_id=NEW.batch_id AND l.order_item_id=ANY(items) AND l.order_item_id=ANY(remaining)
    AND public.so_handoff_exchange_outcome_before(s,r.replacement_claim_id,NEW.recorded_at)) THEN
   RAISE EXCEPTION '받은 파일의 멈춰야 할 재발송을 모두 보류하고 빼야 함' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.po_assignments a JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id WHERE a.seller_id=s AND a.batch_id=NEW.batch_id AND l.ended_at IS NOT NULL) THEN
   RAISE EXCEPTION '끝난 줄의 배정이 남아 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-PO-35','TRN-PO-36') THEN
  IF NEW.actor_type<>'system' OR cardinality(public.so_handoff_open_items(s,NEW.batch_id))>0 THEN RAISE EXCEPTION '보낼 상품주문이 하나도 없는 차수만 시스템이 취소' USING ERRCODE='23514'; END IF;
  -- 받은 파일이 살아 있으면 이미 전했을 수 있다. 전달된 적이 있으면 물을 것이 없다.
  IF b.delivered_at IS NULL AND EXISTS(SELECT 1 FROM public.batch_handoff_files x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id AND x.superseded_at IS NULL) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 판매자가 답해야 끝나는 차수' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-38' THEN
  IF NEW.actor_type<>'owner' OR b.channel_snapshot='self' OR b.mode_snapshot='automatic' THEN RAISE EXCEPTION '자동 발주와 자체 출고가 아닌 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-PO-39' THEN
  -- 전달실패가 된 자동 발주는 저절로 나가지 않으므로 뺄 수 있다.
  IF NEW.actor_type<>'owner' OR NOT public.so_handoff_direct_batch(s,NEW.batch_id) THEN RAISE EXCEPTION '파일로 전할 차수만 대표가 뺄 수 있음' USING ERRCODE='23514'; END IF;
  -- 대체된 판을 받은 기록도 센다. 이미 전한 파일의 주문이 다음 발주로 또 나가지 않게 한다.
  IF b.delivered_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads x WHERE x.seller_id=s AND x.batch_id=NEW.batch_id) THEN
   RAISE EXCEPTION '발주 파일을 받은 차수는 뺄 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-05' OR NEW.domain='cancel' AND NEW.from_state='감지됨' THEN
  -- 답을 기다리는 취소(DB.md §23.5). 전송중에도 같다. 차수가 전달됐거나 판이 대체됐으면 답한 것이다.
  IF NEW.claim_id IS NOT NULL THEN SELECT order_item_id INTO item FROM public.claims WHERE seller_id=s AND id=NEW.claim_id;
  ELSE SELECT order_item_id INTO item FROM public.fulfillment_runs WHERE seller_id=s AND id=NEW.fulfillment_id; END IF;
  IF EXISTS(SELECT 1 FROM public.asset_order_items m JOIN public.batch_handoff_files x ON x.seller_id=m.seller_id AND x.asset_id=m.asset_id AND x.superseded_at IS NULL
    JOIN public.purchase_orders p ON p.seller_id=x.seller_id AND p.id=x.batch_id AND p.delivered_at IS NULL JOIN public.fulfillment_runs f ON f.seller_id=m.seller_id AND f.order_item_id=m.order_item_id
    WHERE m.seller_id=s AND m.order_item_id=item
     AND (f.state='발주대기' OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.from_state='발주대기' AND (e.transaction_id=pg_current_xact_id() OR e.recorded_at>=x.created_at)))) THEN
   RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR public.so_handoff_removed_by_exchange(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$function$;

CREATE OR REPLACE FUNCTION public.so_send_result_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE s uuid:=NEW.seller_id; item uuid:=NEW.order_item_id; line uuid; was text; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN line:=NEW.id; ELSIF TG_TABLE_NAME='po_assignments' THEN line:=OLD.line_id; ELSIF TG_TABLE_NAME='fulfillment_runs' THEN was:=OLD.state; END IF;
 -- 상품주문, 차수(UUID 순) 차례로 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다. 보내기를 시작하거나 결과를 적는 쪽은 차수 행을 고치므로 여기서 기다린다.
 -- 차수는 이 주문의 판 trigger(z_mutation_)가 잠그는 것과 같은 것을 같은 차례로 잠근다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 PERFORM 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(ARRAY(SELECT l.batch_id FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item UNION SELECT x.batch_id FROM public.po_exclusions x WHERE x.seller_id=s AND x.order_item_id=item)) ORDER BY p.id FOR UPDATE;
 IF line IS NOT NULL THEN
  -- 끝난 줄의 배정은 옮겨도 된다. 줄을 끝낼 때 이미 봤다.
  IF TG_TABLE_NAME='po_assignments' AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.id=line AND l.ended_at IS NOT NULL) THEN RETURN NULL; END IF;
  IF public.so_send_result_open(s,line) THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주서에서 뺄 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 취소는 상품주문의 모든 이행을 본다. 교환 재발송을 보내는 중에 온 취소도 결과를 기다린다. 보류는 그 이행만 본다.
 IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.order_item_id=item AND l.ended_at IS NULL AND (TG_TABLE_NAME='claims' OR l.fulfillment_id=NEW.id) AND public.so_send_result_open(s,l.id,was)) THEN
  -- 받은 파일을 전했는지도 답하지 않았으면 그 물음이 먼저다(§23.5). 거부는 같고 글만 다르다.
  IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME='claims' THEN RAISE EXCEPTION '보내기의 결과가 나오기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
  RAISE EXCEPTION '보내기의 결과가 나오기 전에는 발주를 보류할 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_send_start_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE going uuid[]; fixed boolean; bad record; unsure boolean:=false; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다. 목록은 한 번만 읽는다.
 going:=public.so_handoff_open_items(NEW.seller_id,NEW.id);
 -- 제외가 이미 늦었을 수 있는 차수인가: 보내기를 시작한 적이 있거나, 양식 고정본으로 확정해 보낼 주문이 정해졌다. 그 밖의 첫 보내기의 제외는 보내기와 한 transaction에 적어도 된다.
 fixed:=NEW.template_snapshot_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.to_state='전송중');
 IF OLD.state='전달실패' THEN unsure:=coalesce((SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
   WHERE k.seller_id=NEW.seller_id AND k.batch_id=NEW.id AND k.to_state='전달실패' AND k.from_state<>'전달실패' ORDER BY k.aggregate_version DESC LIMIT 1),true); END IF;
 -- 이 줄이 생긴 뒤에 발주전송됨이 된 주문은 이미 이 발주서로 나갔다. 다른 발주서로 나갔던 것은 줄이 생기기 전이다.
 SELECT x.item,x.why INTO bad FROM (SELECT l.order_item_id item,CASE
   WHEN fixed AND EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) AND NOT public.so_line_left_out(l.seller_id,l.id) AND NOT sent.yes THEN '제외'
   WHEN l.order_item_id<>ALL(going) THEN NULL
   WHEN f.state IN ('신규','매칭필요','발주보류') THEN '보류'
   -- 확인이 필요한 교환의 재발송 건은 멈춘 뒤에 보낸다. 까닭을 모르는 실패에서 다시 보내는 것은 막지 않는다: 이미 갔을 수 있어 줄을 뺄 수 없고, 막으면 발주서 전체가 갇힌다.
   WHEN f.kind='replacement' AND f.state='발주대기' AND NOT sent.yes AND NOT unsure AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=f.seller_id AND c.id=f.replacement_claim_id AND c.exchange_outcome IS NOT NULL) THEN '교환'
   WHEN (f.state='이행중단' OR f.state='수취인가림' AND f.stopped_at IS NOT NULL) AND NOT sent.yes THEN '중단' END why
  FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at) yes) sent
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL) x WHERE x.why IS NOT NULL ORDER BY x.item LIMIT 1;
 IF bad.why='제외' THEN RAISE EXCEPTION '제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='중단' THEN RAISE EXCEPTION '보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='교환' THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 보류하고 뺀 뒤에 보낼 수 있음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='보류' THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item; END IF;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
  IF NEW.terminal_time_source='collection_confirmation' AND NOT public.so_stop_collection_basis(NEW.seller_id,item,NEW.transition_id,NEW.occurred_at,NEW.transaction_id) THEN
   RAISE EXCEPTION '취소 완료를 확인한 수집 시각 근거 필요' USING ERRCODE='23514'; END IF;
 ELSE item:=NEW.order_item_id;
 END IF;
 PERFORM so_terminal_integrity(NEW.seller_id,item);
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.so_terminal_integrity(p_seller uuid, p_item uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$ BEGIN
 IF EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=p_seller AND f.order_item_id=p_item AND (
   ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
   OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
   OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
   OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=f.id AND ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
 )) OR EXISTS(SELECT 1 FROM claims c WHERE c.seller_id=p_seller AND c.order_item_id=p_item AND c.cancel_state='취소완료'
   AND NOT EXISTS(SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id
    AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL
    AND CASE WHEN c.cancel_replacement_run_id IS NULL THEN f.ended_at IS NULL ELSE f.id=c.cancel_replacement_run_id END)) THEN
  RAISE EXCEPTION 'R51 유효 이행 종결/취소완료 원 사건·시각 불완전' USING ERRCODE='23514'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.so_transition_rules()
 RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
 LANGUAGE sql
 IMMUTABLE
AS $function$ VALUES
('TRN-RET-28','return','재발송대기','처리완료','claims','return_state','claim_id'),
('TRN-CAN-45','cancel','출고확인중','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-48','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-49','cancel','판매처처리가능','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-50','cancel','출고확인중','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-51','cancel','판매자확인필요','출고됨','claims','cancel_state','claim_id'),
('TRN-PO-33','batch','전달실패','전달실패','purchase_orders','state','batch_id'),
('TRN-PO-34','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-35','batch','검토대기','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-36','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-37','batch','무응답','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-38','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-39','batch','전달실패','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-40','batch','확인완료','전달됨','purchase_orders','state','batch_id'),
('TRN-PO-41','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-PO-42','batch','차수열림','취소됨','purchase_orders','state','batch_id'),
('TRN-ORD-35','fulfillment','발주대기','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-36','fulfillment','발주보류','매칭필요','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-42','fulfillment','공급사불가','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-45','fulfillment','송장수령','발송처리완료','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-44','fulfillment','송장오류','이행중단','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-38','cancel','출고됨','고객철회됨','claims','cancel_state','claim_id'),
('TRN-CAN-39','cancel','감지됨','판매처처리가능','claims','cancel_state','claim_id'),
('TRN-CAN-40','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-42','cancel','감지됨','출고됨','claims','cancel_state','claim_id'),
('TRN-CAN-43','cancel','감지됨','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-44','cancel','감지됨','감지됨','claims','cancel_state','claim_id'),
('TRN-CAN-47','cancel','판매자확인필요','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-ORD-46','fulfillment','발주대기','발주대기','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-47','fulfillment','발주보류','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-CAN-32','cancel','감지됨','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-33','cancel','판매처처리가능','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-34','cancel','출고확인중','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-35','cancel','판매자전달대기','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-36','cancel','판매자확인필요','취소거부됨','claims','cancel_state','claim_id'),
('TRN-CAN-37','cancel','판매자전달대기','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-37','fulfillment','발주대기','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-38','fulfillment','출고중지요청','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-ORD-39','fulfillment','출고중지됨','공급사확인','fulfillment_runs','state','fulfillment_id'),
('TRN-PO-30','batch','전송전확인','확인완료','purchase_orders','state','batch_id'),
('TRN-CAN-28','cancel','감지됨','판매자확인필요','claims','cancel_state','claim_id'),
('TRN-CAN-29','cancel','판매자확인필요','취소완료','claims','cancel_state','claim_id'),
('TRN-CAN-30','cancel','판매자확인필요','고객철회됨','claims','cancel_state','claim_id'),
('TRN-ORD-34','fulfillment','매칭필요','이행중단','fulfillment_runs','state','fulfillment_id'),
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
('TRN-RET-21','return','판매처처리대기','재발송대기','claims','return_state','claim_id'),
('TRN-RET-23','return','판매자회수안내대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-24','return','검수대기','고객철회됨','claims','return_state','claim_id'),
('TRN-RET-25','return','판매처처리대기','고객철회됨','claims','return_state','claim_id'),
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
('TRN-MAP-08','listing','연결됨','연결됨','sales_listings','mapping_state','listing_id'),
('TRN-MAP-09','listing','재확인필요','발견됨','sales_listings','mapping_state','listing_id'),
('TRN-ORD-48','fulfillment','매칭필요','발주보류','fulfillment_runs','state','fulfillment_id'),
('TRN-RET-27','return','접수감지','판매처처리대기','claims','return_state','claim_id'),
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
$function$;

CREATE OR REPLACE TRIGGER zz_send_result AFTER UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (OLD.state='발주대기' AND NEW.state='발주보류') EXECUTE FUNCTION public.so_send_result_guard();

CREATE OR REPLACE VIEW public.batch_handoff_question_reasons WITH (security_invoker=true) AS
 WITH file_items AS (
  SELECT h.seller_id,h.batch_id,h.id AS file_id,l.order_item_id,l.fulfillment_id
  FROM public.batch_handoff_files h
  JOIN public.purchase_orders b ON b.seller_id=h.seller_id AND b.id=h.batch_id
  JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id
  JOIN public.po_lines l ON l.seller_id=h.seller_id AND l.batch_id=h.batch_id AND l.order_item_id=m.order_item_id
  WHERE h.superseded_at IS NULL AND b.delivered_at IS NULL AND b.state='전달실패' AND l.ended_at IS NULL
 )
 SELECT DISTINCT ON (i.seller_id,i.batch_id,i.file_id,i.order_item_id)
  i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.reason
 FROM file_items i
 JOIN public.fulfillment_runs r ON r.seller_id=i.seller_id AND r.id=i.fulfillment_id AND r.state='발주대기'
 CROSS JOIN LATERAL (
  SELECT 'cancelled'::text AS reason,1 AS priority WHERE EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.order_item_id
    AND c.kind='cancel' AND c.cancel_state='감지됨'
  )
  UNION ALL
  SELECT 'held_replacement'::text,3 WHERE r.kind='replacement' AND EXISTS (
   SELECT 1 FROM public.claims c WHERE c.seller_id=r.seller_id AND c.id=r.replacement_claim_id
    AND c.return_state='재발송대기' AND public.so_handoff_exchange_question(c.exchange_outcome)
  )
 ) why
 ORDER BY i.seller_id,i.batch_id,i.file_id,i.order_item_id,why.priority;
DROP FUNCTION public.so_handoff_dispatch_asked(uuid,uuid,timestamptz);
DROP FUNCTION public.so_handoff_removed_by_dispatch(uuid,uuid,uuid,timestamptz,xid8);
DROP INDEX public.state_events_not_shipped_once;
ALTER TABLE public.shipments
 DROP CONSTRAINT shipments_marketplace_carrier,
 DROP CONSTRAINT shipments_marketplace_submitter,
 ALTER COLUMN carrier_code SET NOT NULL,
 ALTER COLUMN submitted_by SET NOT NULL;
ALTER TABLE public.order_items
 DROP CONSTRAINT order_items_last_unshipped,
 DROP CONSTRAINT order_items_undispatched_read,
 DROP COLUMN recipient_not_collected,
 DROP COLUMN undispatched_read_at,
 DROP COLUMN last_unshipped_at;
ALTER TABLE public.fulfillment_runs
 DROP CONSTRAINT fulfillment_runs_marketplace_facts,
 DROP CONSTRAINT fulfillment_runs_marketplace_close_basis,
 DROP CONSTRAINT fulfillment_runs_marketplace_dispatched_at,
 DROP COLUMN marketplace_close_basis,
 DROP COLUMN marketplace_dispatched_at;
