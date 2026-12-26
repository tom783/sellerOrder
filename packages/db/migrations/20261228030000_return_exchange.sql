-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 앱이 쓰는 차례(상품주문, 이행, 클레임, 사건)로 한 번에 잠근다. 반쯤 잠근 채 서로 기다리지 않는다.
LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.claims IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.exceptions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.exception_targets IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.state_events IN SHARE ROW EXCLUSIVE MODE;

-- T277-253: 회수와 교환이 끝나는 전이, 교환과 재발송 이행의 짝. 의미는 DB.md §32.
-- 1. 교환을 승인한 뒤(재발송대기) 판매처가 끝냈다고 알린 다른 결과와 그 시각. 비어 있으면 승인 그대로다.
ALTER TABLE public.claims ADD COLUMN exchange_outcome text,ADD COLUMN exchange_outcome_at timestamptz,
 ADD CONSTRAINT claims_exchange_outcome CHECK ((exchange_outcome IS NULL)=(exchange_outcome_at IS NULL) AND (exchange_outcome IS NULL
  OR exchange_outcome IN ('rejected','returned','withdrawn','done') AND isfinite(exchange_outcome_at) AND kind='exchange' AND return_state='재발송대기'));
COMMENT ON COLUMN public.claims.exchange_outcome IS '교환 승인 뒤 판매처가 알린 다른 결과(거부, 반품으로 바뀜, 철회, 교환 완료). 클레임은 재발송대기로 남는다. DB.md §32.3';
COMMENT ON COLUMN public.claims.exchange_outcome_at IS '그 결과의 판매처 시각. 없으면 처음 확인한 시각이고, 같은 결과를 다시 읽어도 바뀌지 않는다. DB.md §32.3';

-- 값이 바뀔 때마다 DB가 한 줄을 남긴다. 승인으로 돌아와 비운 것은 outcome이 빈 줄이다. 앱은 읽기만 한다.
CREATE TABLE public.claim_exchange_outcomes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 seller_id uuid NOT NULL,
 claim_id uuid NOT NULL,
 outcome text,
 outcome_at timestamptz,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 transaction_id xid8 NOT NULL DEFAULT pg_current_xact_id(),
 CONSTRAINT claim_exchange_outcome_value CHECK ((outcome IS NULL)=(outcome_at IS NULL) AND (outcome IS NULL OR outcome IN ('rejected','returned','withdrawn','done') AND isfinite(outcome_at) AND outcome_at<=recorded_at)),
 CONSTRAINT claim_exchange_outcomes_seller FOREIGN KEY(seller_id) REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT claim_exchange_outcomes_claim FOREIGN KEY(seller_id,claim_id) REFERENCES public.claims(seller_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX claim_exchange_outcomes_by_claim ON public.claim_exchange_outcomes(seller_id,claim_id,recorded_at);
ALTER TABLE public.claim_exchange_outcomes ENABLE ROW LEVEL SECURITY; ALTER TABLE public.claim_exchange_outcomes FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_owner ON public.claim_exchange_outcomes TO sellerorder_owner USING(true) WITH CHECK(true);
CREATE POLICY tenant_scope ON public.claim_exchange_outcomes TO sellerorder_app USING(seller_id=public.so_seller_id()) WITH CHECK(seller_id=public.so_seller_id());
REVOKE ALL ON public.claim_exchange_outcomes FROM PUBLIC; GRANT SELECT ON public.claim_exchange_outcomes TO sellerorder_app;
CREATE TRIGGER claim_exchange_outcomes_immutable BEFORE UPDATE OR DELETE ON public.claim_exchange_outcomes FOR EACH ROW EXECUTE FUNCTION public.so_immutable_guard();

-- 가린 뒤에도 "클레임 확인 필요"가 5년의 근거였던 주문은 교환이 실제로 끝난 때부터 다시 센다. 가린 때의 기준(retention_base_at)은 그대로 두고 기록의 기한만 비우거나 옮긴다.
ALTER TABLE public.order_items DROP CONSTRAINT retention_order_clock;
ALTER TABLE public.order_items ADD CONSTRAINT retention_order_clock CHECK (retention_policy_revision=public.so_retention_policy()
 AND (num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=0 OR num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=3 AND record_purge_due_at=public.so_retention_five_years(retention_base_at)
  OR retention_fixed_at IS NOT NULL AND num_nonnulls(retention_base_at,retention_basis)=2 AND retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb AND (record_purge_due_at IS NULL OR isfinite(record_purge_due_at)))
 AND (retention_fixed_at IS NULL OR retention_base_at IS NOT NULL AND retention_fixed_at>=retention_base_at));

-- 2. 짝과 판정에 쓰는 함수.
-- 이 transaction에서 그 클레임이나 이행이 정한 전이를 했는가. 시각을 주면 시각도 같아야 한다.
CREATE FUNCTION public.so_event_beside(p_seller uuid,p_claim uuid,p_run uuid,p_transitions text[],p_at timestamptz DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE WHEN p_claim IS NOT NULL THEN EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.claim_id=p_claim AND e.transaction_id=pg_current_xact_id() AND e.transition_id=ANY(p_transitions) AND (p_at IS NULL OR e.occurred_at=p_at))
  ELSE EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transaction_id=pg_current_xact_id() AND e.transition_id=ANY(p_transitions) AND (p_at IS NULL OR e.occurred_at=p_at)) END
$$;
REVOKE ALL ON FUNCTION public.so_event_beside(uuid,uuid,uuid,text[],timestamptz) FROM PUBLIC;

-- 교환이 끝나거나 멈출 때 재발송 건과 함께 저장하는 짝. 새 짝은 여기에 줄을 더한다.
-- claim_only는 클레임 쪽만 왔을 때의 글이다. 비어 있으면 클레임 혼자 갈 수 있다: 재발송 건이 없거나 이미 끝난 교환이고, 끝나지 않은 재발송 건은 마지막 상태의 검사가 막는다.
CREATE FUNCTION public.so_exchange_run_pairs() RETURNS TABLE(claim_transitions text[],run_transitions text[],same_time boolean,claim_only text,run_only text)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ VALUES
 (ARRAY['TRN-RET-07'],ARRAY['TRN-ORD-45'],true,'교환의 정상 종료는 같은 시각의 TRN-ORD-45와 함께 저장','재발송 건의 정상 종료는 같은 시각의 TRN-RET-07과 함께 저장'),
 (ARRAY['TRN-RET-05','TRN-RET-09','TRN-RET-25'],ARRAY['TRN-ORD-42'],true,NULL,'재발송하지 않는 이행중단은 같은 시각에 끝난 교환과 함께 저장'),
 (ARRAY['TRN-RET-08'],ARRAY['TRN-ORD-16','TRN-ORD-17'],false,'교환 불가는 재발송 건의 품절과 함께 저장','재발송 건의 품절은 TRN-RET-08과 함께 저장'),
 (ARRAY['TRN-RET-21'],ARRAY['TRN-ORD-18'],false,'다시 재발송을 기다리는 교환은 TRN-ORD-18과 함께 저장','재발송 건의 대체 공급처는 TRN-RET-21과 함께 저장') $$;
REVOKE ALL ON FUNCTION public.so_exchange_run_pairs() FROM PUBLIC;

-- 확인 필요로 남은 교환의 재발송 건이 발주대기로 남았는가. 보내는 중이거나 받은 파일에 든 것은 결과나 답이 나온 뒤에 멈춘다.
CREATE FUNCTION public.so_exchange_unheld(p_seller uuid,p_claim uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.claims c JOIN public.fulfillment_runs r ON r.seller_id=c.seller_id AND r.replacement_claim_id=c.id AND r.state='발주대기' WHERE c.seller_id=p_seller AND c.id=p_claim AND c.exchange_outcome IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=r.seller_id AND l.fulfillment_id=r.id AND l.ended_at IS NULL AND (public.so_send_result_open(l.seller_id,l.id)
   OR EXISTS(SELECT 1 FROM public.batch_handoff_files h JOIN public.purchase_orders p ON p.seller_id=h.seller_id AND p.id=h.batch_id AND p.delivered_at IS NULL
     JOIN public.asset_order_items m ON m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=l.order_item_id WHERE h.seller_id=l.seller_id AND h.batch_id=l.batch_id AND h.superseded_at IS NULL))));
END $$;
REVOKE ALL ON FUNCTION public.so_exchange_unheld(uuid,uuid) FROM PUBLIC;

-- 가린 주문의 5년을 다시 셀 때의 마지막 종결. 근거였던 교환이 아직 끝나지 않았으면 NULL이다. 가린 뒤에 온 다른 클레임은 지금처럼 세지 않는다.
CREATE FUNCTION public.so_exchange_retention_end(p_seller uuid,p_basis jsonb) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT CASE WHEN bool_or(x.kind='exchange_outcome' AND x.at IS NULL) THEN NULL ELSE max(x.at) END FROM (
  SELECT b->>'kind' kind,CASE WHEN b->>'kind'='exchange_outcome' THEN greatest(coalesce(c.closed_at,c.exchange_outcome_at),CASE WHEN c.closed_at IS NOT NULL THEN (SELECT max(coalesce(r.dispatched_confirmed_at,r.stopped_at)) FROM public.fulfillment_runs r WHERE r.seller_id=c.seller_id AND r.replacement_claim_id=c.id) END) ELSE (b->>'at')::timestamptz END at
  FROM jsonb_array_elements(p_basis) b LEFT JOIN public.claims c ON b->>'kind'='exchange_outcome' AND c.seller_id=p_seller AND c.id=(b->>'id')::uuid) x
$$;
REVOKE ALL ON FUNCTION public.so_exchange_retention_end(uuid,jsonb) FROM PUBLIC;

-- 3. 이미 있는 함수. main의 본문에서 이 작업의 조각만 바꾼다.
CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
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

CREATE OR REPLACE FUNCTION public.so_stop_collection_basis(p_seller uuid, p_item uuid, p_transition text, p_at timestamp with time zone, p_transaction xid8) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; BEGIN
 IF p_transition IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-31','TRN-ORD-34','TRN-ORD-43','TRN-ORD-44') THEN
  SELECT * INTO i FROM order_items WHERE seller_id=p_seller AND id=p_item;
  -- 확인한 시각이 마지막 수집보다 늦으면 수집한 시각이 아니다(회신 시각이나 서버의 지금 시각).
  -- 확인한 시각을 적지 않았으면 근거가 없다. 견줄 값이 NULL이면 거짓이다.
  RETURN (p_at=i.cancel_confirmed_at AND i.cancel_confirmed_at<=i.external_observed_at) IS TRUE;
 END IF;
 -- 교환이 끝나 재발송하지 않는 이행중단은 그 교환을 끝낸 수집이 근거다. 같은 transaction에서 같은 시각에 끝났고, 그 시각이 클레임을 읽은 시각이어야 한다.
 IF p_transition='TRN-ORD-42' THEN
  RETURN EXISTS(SELECT 1 FROM fulfillment_runs r JOIN state_events o ON o.seller_id=r.seller_id AND o.fulfillment_id=r.id AND o.transition_id='TRN-ORD-42' AND o.transaction_id=p_transaction AND o.occurred_at=p_at
   JOIN claims c ON c.seller_id=r.seller_id AND c.id=r.replacement_claim_id AND c.closed_at=p_at AND c.observed_at=p_at
   JOIN state_events k ON k.seller_id=c.seller_id AND k.claim_id=c.id AND k.transition_id IN ('TRN-RET-05','TRN-RET-09','TRN-RET-25') AND k.transaction_id=p_transaction AND k.occurred_at=p_at
   WHERE r.seller_id=p_seller AND r.order_item_id=p_item);
 END IF;
 RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb; again timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    -- 확인 필요로 남은 교환이 5년의 근거였으면 기록의 기한만 다시 센다. 가린 때의 기준과 가린 시각은 그대로다.
    IF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
      again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
      UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
    END IF;
    RETURN;
  END IF;
  -- 이행중단으로 끝난 뒤 새로 읽힌 취소(TRN-CAN-43·44)는 열려 있어도 닫혀도 기한을 바꾸지 않는다.
  -- 승인 뒤 다른 결과로 끝났다는 값이 있는 교환은 재발송대기로 남아도 그 결과의 시각부터 센다. 그 교환에만 쓰고 다른 열린 클레임은 그대로 기다린다.
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND exchange_outcome IS NULL) THEN
    t:=NULL; basis:=NULL;
  ELSE
    SELECT max(at),jsonb_agg(jsonb_build_object('kind',kind,'id',id,'at',at,'events',events) ORDER BY kind,id)
    INTO t,basis FROM (
      SELECT 'fulfillment' kind,f.id,coalesce(f.dispatched_confirmed_at,f.stopped_at) at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id
          AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(f.dispatched_confirmed_at,f.stopped_at)) events FROM fulfillment_runs f
      WHERE f.seller_id=i.seller_id AND f.order_item_id=i.id AND coalesce(f.dispatched_confirmed_at,f.stopped_at) IS NOT NULL
      UNION ALL SELECT 'claim',c.id,c.closed_at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
          AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL AND NOT public.so_cancel_after_stop(c.seller_id,c.id)
      UNION ALL SELECT 'exchange_outcome',c.id,c.exchange_outcome_at,
        (SELECT jsonb_build_array(jsonb_build_object('outcome_id',h.id)) FROM claim_exchange_outcomes h WHERE h.seller_id=c.seller_id AND h.claim_id=c.id ORDER BY h.recorded_at DESC,h.id LIMIT 1)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.exchange_outcome IS NOT NULL
    ) x;
    -- 클레임 종결만으로 아직 끝나지 않은 주문의 새 가림 시계를 만들지 않는다.
    IF NOT EXISTS(SELECT 1 FROM fulfillment_runs WHERE seller_id=i.seller_id AND order_item_id=i.id
      AND coalesce(dispatched_confirmed_at,stopped_at) IS NOT NULL) THEN t:=NULL; basis:=NULL; END IF;
    t:=public.so_retention_hours(t,720);
  END IF;
  IF r.masked_at IS NOT NULL AND r.mask_due_at IS DISTINCT FROM t THEN
    RAISE EXCEPTION '보관 이관 차단: 가림 원 기한과 이행/클레임 사건 모순' USING ERRCODE='55000'; END IF;
  IF i.retention_fixed_at IS NULL THEN
    UPDATE order_items SET retention_base_at=t,record_purge_due_at=public.so_retention_five_years(t),retention_basis=basis,retention_fixed_at=r.masked_at WHERE id=i.id;
  ELSIF i.retention_basis@>'[{"kind":"exchange_outcome"}]'::jsonb THEN
    -- 받는 사람 정보가 없는 주문도 가리기를 마치면 기준이 고정된다. 위와 같게 기록의 기한만 다시 센다.
    again:=public.so_retention_five_years(public.so_retention_hours(public.so_exchange_retention_end(i.seller_id,i.retention_basis),720));
    UPDATE order_items SET record_purge_due_at=again WHERE id=i.id AND record_purge_due_at IS DISTINCT FROM again;
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;

CREATE OR REPLACE FUNCTION public.so_recipient_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id) AND exchange_outcome IS NULL) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT coalesce(closed_at,exchange_outcome_at) FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND NOT public.so_cancel_after_stop(seller_id,id)
      ) clock_sources;
    END IF;
    IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NULL THEN NEW.mask_due_at:=expected; END IF;
  END IF;
  IF NEW.mask_due_at IS DISTINCT FROM expected AND (TG_OP='INSERT' OR OLD.masked_at IS NULL OR NEW.masked_at IS NULL) THEN
    RAISE EXCEPTION '가림 기한은 원 이행/클레임 사건에서 계산' USING ERRCODE='23514'; END IF;
  IF NEW.masked_at IS NOT NULL AND (NEW.mask_due_at IS NULL OR clock_timestamp()<NEW.mask_due_at OR NEW.masked_at<NEW.mask_due_at) THEN
    RAISE EXCEPTION '미도래 가림 완료 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NOT NULL AND
    (NEW.masked_at IS DISTINCT FROM OLD.masked_at OR NEW.mask_due_at IS DISTINCT FROM OLD.mask_due_at) THEN
    RAISE EXCEPTION '완료된 PII 세대의 가림 증거 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_purge_pii(p_kind text, p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; i intakes; f fulfillment_runs; ev uuid; asset uuid; basis_key text;
BEGIN
  IF p_kind='intake' THEN
    SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 접수 없음' USING ERRCODE='42501'; END IF;
    IF i.state='등록됨' THEN
      -- 등록 사본은 연결 주문 중 가장 이른 가림 기한을 따른다.
      SELECT coalesce(i.pii_purge_due_at,min(retention_base_at)) INTO t FROM order_items WHERE seller_id=s AND order_id=i.registered_order_id;
    ELSE t:=i.pii_purge_due_at; END IF;
    basis_key:=coalesce(i.discard_event_id,i.id)::text;
  ELSIF p_kind='order_item' THEN
    PERFORM 1 FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 상품주문 없음' USING ERRCODE='42501'; END IF;
    PERFORM public.so_refresh_order_retention(p_id);
    SELECT mask_due_at INTO t FROM order_recipients WHERE seller_id=s AND order_item_id=p_id;
    IF NOT FOUND THEN SELECT retention_base_at INTO t FROM order_items WHERE seller_id=s AND id=p_id; END IF;
    -- 동일 기한의 서로 다른 종결 사건을 같은 PII 세대로 합치지 않는다.
    -- 확인 필요로 남은 교환의 결과는 종결 사건이 없어 그 결과의 이력 줄이 근거다.
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM (SELECT e.id FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at AND NOT public.so_cancel_after_stop(s,x.id)))
      UNION ALL SELECT h.id FROM claims x CROSS JOIN LATERAL (SELECT o.id FROM claim_exchange_outcomes o WHERE o.seller_id=x.seller_id AND o.claim_id=x.id ORDER BY o.recorded_at DESC,o.id LIMIT 1) h
        WHERE x.seller_id=s AND x.order_item_id=p_id AND x.exchange_outcome IS NOT NULL) e;
  ELSE RAISE EXCEPTION 'PII 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION 'PII 파기 기한/원 사건 미도래' USING ERRCODE='23514'; END IF;
  IF basis_key IS NULL THEN RAISE EXCEPTION 'PII 파기 원 사건 identity 누락' USING ERRCODE='55000'; END IF;
  IF p_kind='intake' AND i.state='등록됨' THEN
    UPDATE intakes SET pii_purge_due_at=coalesce(pii_purge_due_at,t) WHERE seller_id=s AND id=p_id;
  END IF;
  -- 최초 파기 세대의 파일 기한을 외부 처리 전에 고정해 재취득으로 연장하지 않는다.
  FOR asset IN SELECT asset_id FROM asset_intakes WHERE p_kind='intake' AND seller_id=s AND intake_id=p_id
    UNION SELECT asset_id FROM asset_order_items WHERE p_kind='order_item' AND seller_id=s AND order_item_id=p_id
    UNION SELECT a.asset_id FROM asset_intakes a JOIN intakes x ON x.seller_id=a.seller_id AND x.id=a.intake_id
      JOIN order_items oi ON oi.seller_id=x.seller_id AND oi.order_id=x.registered_order_id WHERE p_kind='order_item' AND oi.seller_id=s AND oi.id=p_id
  LOOP
    IF EXISTS(SELECT 1 FROM file_assets fa WHERE fa.id=asset AND fa.retention_fixed_at IS NULL AND
      p_kind='order_item' AND EXISTS(SELECT 1 FROM order_recipients r WHERE r.seller_id=s AND r.order_item_id=p_id AND r.masked_at IS NOT NULL AND fa.created_at>r.masked_at)
      AND NOT EXISTS(SELECT 1 FROM asset_intakes ai JOIN intakes x ON x.seller_id=ai.seller_id AND x.id=ai.intake_id WHERE ai.seller_id=s AND ai.asset_id=fa.id AND x.pii_purged_at IS NOT NULL)) THEN
      RAISE EXCEPTION '완료 뒤 추가된 PII 자산의 기준 세대 귀속 미확정' USING ERRCODE='55000'; END IF;
    PERFORM public.so_prepare_asset_purge_primitive(asset);
    UPDATE file_assets SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=asset;
  END LOOP;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,p_kind,p_id,'pii_db',t,t,basis_key,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind=p_kind AND target_id=p_id AND stage='pii_db' AND basis_at=t AND basis_event_key=basis_key FOR UPDATE;
  IF p_kind='intake' THEN
    UPDATE intake_lines SET encrypted_recipient=NULL WHERE seller_id=s AND intake_id=p_id;
    UPDATE intakes SET encrypted_original_text=NULL,pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
  ELSE
    UPDATE order_recipients SET encrypted_name=NULL,encrypted_phone=NULL,encrypted_address=NULL,encrypted_postcode=NULL,encrypted_memo=NULL,
      phone_kind=NULL,privacy_state='가림',masked_at=coalesce(masked_at,clock_timestamp()) WHERE seller_id=s AND order_item_id=p_id;
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
    FOR f IN SELECT * FROM fulfillment_runs WHERE seller_id=s AND order_item_id=p_id AND state IN ('발송처리완료','이행중단') ORDER BY id FOR UPDATE LOOP
      ev:=gen_random_uuid();
      UPDATE fulfillment_runs SET state='수취인가림',version=version+1 WHERE id=f.id;
      INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version)
        VALUES(ev,s,'fulfillment',f.id,CASE f.state WHEN '발송처리완료' THEN 'TRN-ORD-32' ELSE 'TRN-ORD-33' END,f.state,'수취인가림','system',t,public.so_retention_policy(),ev,f.version+1);
    END LOOP;
    -- 등록 주문의 접수 사본도 같은 transaction에서 제거한다.
    UPDATE intake_lines l SET encrypted_recipient=NULL FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND l.intake_id=o.intake_id AND l.seller_id=s;
    UPDATE intakes x SET encrypted_original_text=NULL,pii_purge_due_at=coalesce(pii_purge_due_at,t),pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND x.id=o.intake_id AND x.seller_id=s;
  END IF;
  UPDATE retention_steps SET state='completed',completed_at=coalesce(completed_at,clock_timestamp()),attempts=attempts+CASE WHEN state='completed' THEN 0 ELSE 1 END WHERE id=result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL AND NOT public.so_cancel_after_stop(s,c.id) AND c.exchange_outcome IS NULL)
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
END $_$;

CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; done boolean:=false; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  done:=NEW.to_state='취소완료'; ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=one;
  ELSE SELECT r.order_item_id INTO item FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id; END IF;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id; one:=NEW.id;
 ELSE item:=NEW.id; END IF;
 -- 품절이나 송장이 들어온 사건은 같은 transaction에서 공급처에 묻기 시작한 취소가 있을 때만 다시 본다. 묻는 쪽의 검사를 먼저 당겨 지났을 수 있다.
 IF answers AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') WHERE c.seller_id=s AND c.order_item_id=item) THEN RETURN NULL; END IF;
 IF ending THEN
  -- 이 시각에서 가림 기한을 센다. 앞날의 시각은 state_events의 CHECK가 막는다. 주문하기 전에 끝날 수 없고, 이른 시각은 받는 사람 정보를 곧바로 지우게 한다. 판매처의 시각은 초나 날짜까지만 오기도 하므로 하루까지는 받는다.
  IF NEW.occurred_at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN RAISE EXCEPTION '이행과 취소의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
  IF NEW.to_state='발송처리완료' THEN RETURN NULL; END IF;
 END IF;
 -- 판매처의 취소는 원 이행과 견준다. 교환 재발송이 도는 중이어도 같다.
 SELECT * INTO f FROM public.so_original_run(s,item);
 -- 이 transaction에서 원 이행이 이행중단이 됐으면 그 사건.
 SELECT * INTO stop FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id();

 -- 원 이행은 발송으로 끝났고 재발송은 앞에서 이미 이행중단으로 끝난 주문이다. 끝난 재발송은 이 취소의 근거가 아니고 그 출고 중지를 물을 것도 없다. 감지됨을 떠나는 길은 TRN-CAN-42와 고객 철회(17), 거부(32)뿐이다. 이 transaction에서 재발송을 함께 끝내는 취소는 지난다.
 IF (leaves AND t NOT IN ('TRN-CAN-17','TRN-CAN-32','TRN-CAN-42') OR done) AND f.dispatched_confirmed_at IS NOT NULL THEN
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  IF shipping.kind='replacement' AND shipping.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id()) THEN
   RAISE EXCEPTION '이미 이행중단으로 끝난 재발송을 근거로 취소를 처리할 수 없음' USING ERRCODE='23514'; END IF;
 END IF;

 IF answers OR t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') THEN
  -- 공급처에 묻는 것은 지금 보내는 이행이다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  -- 품절이거나 송장을 받은 뒤면 묻지 않는다. 이 transaction에 들어올 때(began)와 끝날 때(reached)를 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다.
  -- 들어올 때는 아니었고 출고 중지를 요청한 답으로 바뀐 것(asked)은 묻기와 답을 한 번에 저장한 것이라 받는다.
  SELECT (array_agg(e.from_state ORDER BY e.aggregate_version))[1],max(e.from_state) FILTER (WHERE e.to_state='이행중단'),bool_or(e.from_state='출고중지요청') INTO began,reached,asked
   FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.transaction_id=pg_current_xact_id();
  reached:=coalesce(reached,CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END); began:=coalesce(began,reached);
  IF began=ANY(late) OR reached=ANY(late) AND asked IS NOT TRUE THEN
   IF '공급사불가' IN (began,reached) THEN RAISE EXCEPTION '품절로 답한 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '송장을 받은 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
  IF answers THEN RETURN NULL; END IF;
  -- 보내는 중이어도 같다. 보낸 것이 확인되면 이행이 발주전송됨이 된 뒤에 묻는다(TRN-CAN-46). 보내기의 결과를 기다리는 동안은 so_send_result_guard가 먼저 막는다.
  IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN
   IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '발주를 보내기 전에는 출고 중지를 확인하지 않음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-01','TRN-CAN-02') THEN
  -- 발주를 보내기 전의 길이다. 이력이 아니라 이행의 지금 상태를 본다. 대체 공급처를 정해 발주대기로 돌아온 주문은 지난다.
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 위에서 막았다.
  -- 원 이행을 이 transaction에서 끝냈으면 그 직전 상태가 지금 상태다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  reached:=CASE WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;
  IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN RAISE EXCEPTION '발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF (f.state='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF (stop.transition_id='TRN-ORD-19' AND stop.occurred_at=NEW.occurred_at) IS NOT TRUE THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-42' THEN
  -- 발송으로 끝난 뒤 가린 주문도 같다. 수취인가림의 앞 상태는 두 종결 시각이 말한다. 둘 가운데 하나만 있고 그 사건과 같아야 한다(so_terminal_integrity).
  IF (f.state IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료') OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL OR stop.transition_id IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44')) IS NOT TRUE THEN RAISE EXCEPTION '송장을 받은 주문만 바로 출고됨으로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN
  IF (f.stopped_at IS NULL) IS NOT TRUE THEN RAISE EXCEPTION '취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-22' THEN
  IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0 THEN RAISE EXCEPTION '이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음' USING ERRCODE='23514'; END IF;
  -- 가림 기한은 이 표시부터 센다. 출고됨이 되기 전의 시각이면 기한이 짧아진다.
  IF NEW.occurred_at<(SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.to_state='출고됨') THEN RAISE EXCEPTION '반송 처리 표시는 출고됨보다 이를 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-43','TRN-CAN-44') THEN
  IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44') THEN
  -- 반송 처리까지 한 transaction에 표시했으면 출고후취소확인이다.
  IF NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id='TRN-CAN-22' WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고후취소확인')
   AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-18' THEN
  PERFORM public.so_replacement_supplier_check(s,NEW.fulfillment_id);
 END IF;
 -- 이행중단으로 끝난 주문에서 감지됨을 떠나는 길은 TRN-CAN-43뿐이다. 그 이행중단과 함께 저장하는 취소는 여기서 빼고 아래가 본다.
 IF leaves AND f.stopped_at IS NOT NULL AND stop.id IS NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리' USING ERRCODE='23514'; END IF;

 IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN RETURN NULL; END IF;
 -- 끝난 주문에 앞의 취소가 열려 있으면(반송 처리 전, 확인 필요) 새로 열지 않고 그 기록에 잇는다.
 IF f.stopped_at IS NOT NULL AND (TG_TABLE_NAME='claims' OR t IN ('TRN-CAN-43','TRN-CAN-44')) AND (SELECT count(*) FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR c.id=one))>1 THEN
  RAISE EXCEPTION '앞의 취소가 열려 있으면 그 기록에 이어야 함' USING ERRCODE='23514'; END IF;
 -- 이행중단과 함께 남을 수 있는 열린 취소는 반송 처리를 기다리는 출고됨뿐이다. 감지됨이 남으면 끝난 뒤에 읽힌 취소와 가를 수 없다.
 -- 재발송 건을 취소 때문에 끝내는 TRN-ORD-07·19·28도 같다. 먼저 끝내면 판매처가 이미 완료한 취소를 닫을 길이 없고 받는 사람 정보의 기한도 서지 않는다. 교환이 끝난 TRN-ORD-42는 취소가 열려 있어도 받는다.
 IF (stop.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND r.kind='replacement' AND e.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28') AND e.transaction_id=pg_current_xact_id()))
  AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '이행중단과 함께 처리하지 않은 취소가 남음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND e.transition_id='TRN-ORD-18' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '열린 취소 요청이 있으면 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 -- 송장반영중은 결과를 확인한 뒤에, 발송처리완료는 그대로 둔다. 결과를 저장하는 쪽은 막지 않는다.
 IF f.state IN ('송장수령','송장오류','반영확인필요') AND NOT run_event THEN
  SELECT i.cancel_confirmed_at INTO confirmed FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
  IF confirmed IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '취소 완료를 확인한 주문은 이행중단과 함께 저장' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_send_start_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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
END $$;

-- 4. 교환 클레임과 우리가 만든 재발송 이행(kind='replacement')의 짝. 원 이행의 상태는 보지 않는다.
CREATE FUNCTION public.so_exchange_run_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; dom text:=''; reached text; at timestamptz; item uuid; claim uuid; c public.claims; r public.fulfillment_runs; p record; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN item:=NEW.order_item_id; claim:=NEW.replacement_claim_id;
 ELSE t:=NEW.transition_id; dom:=NEW.domain; reached:=NEW.to_state; at:=NEW.occurred_at;
  IF dom='return' THEN claim:=NEW.claim_id; SELECT x.order_item_id INTO item FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
  ELSE SELECT x.order_item_id,x.replacement_claim_id INTO item,claim FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id; END IF;
 END IF;
 IF claim IS NULL THEN
  IF t IN ('TRN-ORD-42','TRN-ORD-45') THEN RAISE EXCEPTION '우리가 만든 교환 재발송 건만 가능한 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 -- 교환과 재발송을 고치는 두 세션이 모두 지나는 상품주문 행을 직접 잠근 뒤에 읽는다. 다른 trigger가 먼저 잠갔는지에 기대지 않는다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 SELECT * INTO c FROM public.claims x WHERE x.seller_id=s AND x.id=claim;
 -- 이 교환의 재발송 건. 사건이 재발송 건의 것이면 그 건이고, 클레임의 것이면 살아 있는 것, 마지막에 만든 것 차례다. 앞 교환의 재발송은 다른 클레임이라 섞이지 않는다.
 IF dom='fulfillment' THEN SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.id=NEW.fulfillment_id;
 ELSE SELECT * INTO r FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=claim ORDER BY (x.stopped_at IS NULL) DESC,x.created_at DESC,x.id LIMIT 1; END IF;

 IF t IN ('TRN-RET-06','TRN-RET-07','TRN-RET-08','TRN-RET-21') AND c.kind<>'exchange' THEN RAISE EXCEPTION '교환만 재발송을 기다릴 수 있음' USING ERRCODE='23514'; END IF;
 -- 종결 시각에서 가림 기한을 센다. 취소와 같은 까닭으로 주문한 때보다 하루 넘게 이른 시각은 받지 않는다(§29.5).
 IF dom='return' AND reached=ANY(public.so_claim_terminal_states()) AND at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN
  RAISE EXCEPTION '반품과 교환의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
 -- 거부, 반품 전환, 철회로 끝났다는 값이 있던 교환은 정상 종료로 닫지 않는다. 이 transaction에서 비웠어도 들어올 때의 값으로 본다.
 IF t='TRN-RET-07' AND EXISTS(SELECT 1 FROM public.claim_exchange_outcomes h WHERE h.seller_id=s AND h.claim_id=claim AND h.outcome IN ('rejected','returned','withdrawn')
   AND (h.transaction_id=pg_current_xact_id() OR NOT EXISTS(SELECT 1 FROM public.claim_exchange_outcomes n WHERE n.seller_id=s AND n.claim_id=claim AND n.transaction_id<>pg_current_xact_id() AND n.recorded_at>h.recorded_at))) THEN
  RAISE EXCEPTION '판매처가 교환 완료가 아닌 결과를 알린 교환은 정상 종료로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 -- 재발송 건이 없는 교환의 정상 종료는 짝 없이 받는다. 판매처가 재발송을 새 주문으로 만든 교환이다(§32.11). 품절로 돌아옴(08)과 대체 공급처(21)는 재발송 건이 없으면 짝이 없어 거부된다.
 IF r.id IS NULL AND t='TRN-RET-07' THEN RETURN NULL; END IF;
 SELECT * INTO p FROM public.so_exchange_run_pairs() x WHERE t=ANY(x.claim_transitions||x.run_transitions);
 IF p.run_only IS NOT NULL THEN
  IF dom='return' THEN
   IF p.claim_only IS NOT NULL AND NOT public.so_event_beside(s,NULL,r.id,p.run_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.claim_only USING ERRCODE='23514'; END IF;
  ELSIF NOT public.so_event_beside(s,c.id,NULL,p.claim_transitions,CASE WHEN p.same_time THEN at END) THEN RAISE EXCEPTION '%',p.run_only USING ERRCODE='23514'; END IF;
 END IF;
 -- 아래는 재발송 건이 있는 교환만 본다. 승인을 읽은 적 없이 끝난 교환은 여기까지다.
 IF r.id IS NULL THEN RETURN NULL; END IF;

 IF t IN ('TRN-ORD-20','TRN-ORD-21') THEN RAISE EXCEPTION '교환 재발송 건의 송장은 판매처에 반영하지 않음' USING ERRCODE='23514';
 ELSIF dom='fulfillment' AND reached='발송처리완료' AND t<>'TRN-ORD-45' THEN RAISE EXCEPTION '교환 재발송 건은 교환과 함께 TRN-ORD-45로만 끝남' USING ERRCODE='23514'; END IF;
 IF t='TRN-ORD-45' AND NOT EXISTS(SELECT 1 FROM public.shipments h WHERE h.seller_id=s AND h.fulfillment_id=r.id AND h.superseded_at IS NULL) THEN RAISE EXCEPTION '재발송 건의 정상 종료에는 지금 송장이 필요' USING ERRCODE='23514'; END IF;
 -- 아래 둘은 마지막 상태다. 짝의 사건을 앞의 것과 맞춘 뒤 한 transaction에서 더 옮긴 묶음도 여기서 본다.
 IF c.return_state=ANY(public.so_claim_terminal_states()) AND EXISTS(SELECT 1 FROM public.fulfillment_runs x WHERE x.seller_id=s AND x.replacement_claim_id=c.id AND num_nonnulls(x.dispatched_confirmed_at,x.stopped_at)=0) THEN
  RAISE EXCEPTION '끝나지 않은 재발송 건이 있는 교환은 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 IF c.return_state='재발송대기' AND r.state='공급사불가' THEN RAISE EXCEPTION '품절인 재발송 건의 교환은 대체 공급처를 정해야 재발송을 기다림' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_exchange_run_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER exchange_run_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.domain='return' OR NEW.domain='fulfillment' AND (NEW.to_state='발송처리완료' OR NEW.transition_id IN ('TRN-ORD-16','TRN-ORD-17','TRN-ORD-18','TRN-ORD-20','TRN-ORD-21','TRN-ORD-42'))) EXECUTE FUNCTION public.so_exchange_run_guard();
CREATE CONSTRAINT TRIGGER exchange_run_made AFTER INSERT ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind='replacement') EXECUTE FUNCTION public.so_exchange_run_guard();

-- 5. 승인 뒤 다른 결과를 적을 때. 곧바로 이력을 남기고(기한을 세는 zz_claim_retention보다 이름이 앞선다), 시각과 멈춤은 commit 때 본다.
CREATE FUNCTION public.so_exchange_outcome_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN
 IF NEW.exchange_outcome=OLD.exchange_outcome THEN RAISE EXCEPTION '같은 결과를 다시 읽어도 교환 결과의 시각은 바뀌지 않음' USING ERRCODE='23514'; END IF;
 IF NEW.exchange_outcome_at>clock_timestamp() THEN RAISE EXCEPTION '교환 결과의 시각은 앞날일 수 없음' USING ERRCODE='23514'; END IF;
 INSERT INTO public.claim_exchange_outcomes(seller_id,claim_id,outcome,outcome_at) VALUES(NEW.seller_id,NEW.id,NEW.exchange_outcome,NEW.exchange_outcome_at);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_exchange_outcome_record() FROM PUBLIC;
CREATE TRIGGER exchange_outcome_record AFTER UPDATE ON public.claims FOR EACH ROW WHEN (NEW.exchange_outcome IS DISTINCT FROM OLD.exchange_outcome OR NEW.exchange_outcome_at IS DISTINCT FROM OLD.exchange_outcome_at) EXECUTE FUNCTION public.so_exchange_outcome_record();

CREATE FUNCTION public.so_exchange_outcome_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; item uuid; earliest timestamptz; before_value public.claim_exchange_outcomes; BEGIN
 IF NEW.outcome IS NULL THEN RETURN NULL; END IF;
 SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=NEW.claim_id;
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 -- 이 시각에서 30일과 5년을 센다. 이른 시각은 받는 사람 정보를 곧바로 지우게 하므로 승인과 주문보다 하루 넘게 이르면 받지 않는다. 판매처의 시각은 날짜까지만 오기도 한다.
 SELECT greatest(max(e.occurred_at),(SELECT o.ordered_at FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item)) INTO earliest
  FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.transition_id='TRN-RET-06' HAVING count(*)>0;
 IF (NEW.outcome_at>=earliest-interval '1 day') IS NOT TRUE THEN RAISE EXCEPTION '교환 결과의 시각은 교환 승인보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
 -- 비웠다가 같은 값을 다시 적어 시각을 미는 묶음도 같은 결과를 다시 읽은 것이다.
 SELECT * INTO before_value FROM public.claim_exchange_outcomes h WHERE h.seller_id=s AND h.claim_id=NEW.claim_id AND h.transaction_id<>NEW.transaction_id ORDER BY h.recorded_at DESC,h.id LIMIT 1;
 IF before_value.outcome=NEW.outcome AND before_value.outcome_at<>NEW.outcome_at THEN RAISE EXCEPTION '같은 결과를 다시 읽어도 교환 결과의 시각은 바뀌지 않음' USING ERRCODE='23514'; END IF;
 IF public.so_exchange_unheld(s,NEW.claim_id) THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_exchange_outcome_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER exchange_outcome_valid AFTER INSERT ON public.claim_exchange_outcomes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_exchange_outcome_guard();

-- 6. 재발송 건의 멈춤과 재개. 이행이 발주대기로 오는 사건과, 보내기의 결과나 답이 나온 차수의 사건에서 본다. 발주대기인 채 보내기를 시작하는 것은 so_send_start_guard가 막는다.
CREATE FUNCTION public.so_exchange_hold_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; item uuid; claim uuid; held boolean; others integer; r record; BEGIN
 IF NEW.domain='batch' THEN
  FOR r IN SELECT DISTINCT f.order_item_id,f.replacement_claim_id FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id AND f.kind='replacement' AND f.state='발주대기' WHERE l.seller_id=s AND l.batch_id=NEW.batch_id ORDER BY 1,2 LOOP
   PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=r.order_item_id FOR UPDATE;
   IF public.so_exchange_unheld(s,r.replacement_claim_id) THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514',DETAIL='order_item_id='||r.order_item_id; END IF;
  END LOOP;
  RETURN NULL; END IF;
 SELECT f.order_item_id,f.replacement_claim_id INTO item,claim FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id;
 IF claim IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 SELECT c.exchange_outcome IS NOT NULL INTO held FROM public.claims c WHERE c.seller_id=s AND c.id=claim;
 IF t='TRN-ORD-05' THEN
  -- 재발송 건은 자기 교환이 열려 있는 것만으로 멈추지 않는다. 이 transaction에서 처리해 끝낸 클레임은 그때까지 열려 있던 것이다.
  SELECT count(*) INTO others FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.id<>claim AND (c.closed_at IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id()));
  IF NOT held AND others=0 THEN RAISE EXCEPTION '재발송 건은 교환 확인이 필요하거나 다른 클레임이 열려 있을 때만 보류' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-06' THEN
  SELECT count(*) INTO others FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.id<>claim AND c.closed_at IS NULL;
  IF held OR others>0 THEN RAISE EXCEPTION '멈출 까닭이 남은 재발송 건은 다시 발주대기로 갈 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-37' THEN
  -- 자체 출고는 보내는 중이 없어 발송 확정이 곧 보낸 것이다. 확정한 뒤에 읽은 결과는 이미 보낸 재발송이라 받는다. 앞뒤는 recorded_at으로 가른다.
  IF held AND (SELECT h.outcome IS NOT NULL FROM public.claim_exchange_outcomes h WHERE h.seller_id=s AND h.claim_id=claim AND h.recorded_at<NEW.recorded_at ORDER BY h.recorded_at DESC,h.id LIMIT 1) THEN
   RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514'; END IF;
 END IF;
 IF public.so_exchange_unheld(s,claim) THEN RAISE EXCEPTION '확인이 필요한 교환의 재발송 건은 발주보류로 멈춰야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_exchange_hold_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER exchange_run_hold AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.domain='fulfillment' AND (NEW.to_state='발주대기' OR NEW.transition_id IN ('TRN-ORD-05','TRN-ORD-37')) OR NEW.domain='batch' AND NEW.to_state IN ('전달실패','취소됨')) EXECUTE FUNCTION public.so_exchange_hold_guard();

-- 7. "회수한 물건을 고객에게 돌려보내기". 여닫는 것은 서버의 일이고, 열면 안 되는 것을 DB가 막는다.
CREATE FUNCTION public.so_send_back_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE s uuid:=NEW.seller_id; x public.exceptions; c public.claims; kept timestamptz; gone timestamptz; BEGIN
 SELECT * INTO x FROM public.exceptions e WHERE e.seller_id=s AND e.id=CASE WHEN TG_TABLE_NAME='exceptions' THEN NEW.id ELSE (to_jsonb(NEW)->>'exception_id')::uuid END;
 IF x.kind IS DISTINCT FROM 'send_back_to_customer' THEN RETURN NULL; END IF;
 IF x.cause_domain='claim' THEN SELECT * INTO c FROM public.claims k WHERE k.seller_id=s AND k.id=x.cause_id; END IF;
 IF (c.return_state IN ('거부완료','고객철회됨')) IS NOT TRUE THEN RAISE EXCEPTION '돌려보내기는 철회되거나 거부된 반품과 교환으로만 열림' USING ERRCODE='23514'; END IF;
 -- 두 세션이 모두 지나는 상품주문 행을 직접 잠근 뒤에 센다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=c.order_item_id FOR UPDATE;
 IF (SELECT array_agg(t.order_item_id) FROM public.exception_targets t WHERE t.seller_id=s AND t.exception_id=x.id) IS DISTINCT FROM ARRAY[c.order_item_id] THEN RAISE EXCEPTION '돌려보내기의 대상은 그 클레임의 상품주문 하나' USING ERRCODE='23514'; END IF;
 IF (SELECT count(*) FROM public.exception_targets t JOIN public.exceptions e ON e.seller_id=t.seller_id AND e.id=t.exception_id AND e.kind='send_back_to_customer' AND e.state NOT IN ('해결됨','자동해소됨') WHERE t.seller_id=s AND t.order_item_id=c.order_item_id)>1 THEN
  RAISE EXCEPTION '돌려보내기는 상품주문에 하나만 열림' USING ERRCODE='23514'; END IF;
 -- 아직 돌려보내지 않은 물건(API.md §23). 앞 클레임의 도착과 검수도 본다. 처리완료로 끝난 물건은 공급처가 갖는다. 저절로 닫힌 돌려보내기는 돌려보낸 것이 아니다.
 SELECT max(e.recorded_at) FILTER (WHERE e.transition_id IN ('TRN-RET-02','TRN-RET-03','TRN-RET-19','TRN-RET-20')),max(e.recorded_at) FILTER (WHERE e.to_state='처리완료') INTO kept,gone
  FROM public.claims k JOIN public.state_events e ON e.seller_id=k.seller_id AND e.claim_id=k.id AND e.domain='return' WHERE k.seller_id=s AND k.order_item_id=c.order_item_id;
 gone:=greatest(gone,(SELECT max(e.recorded_at) FROM public.exception_targets t JOIN public.exceptions b ON b.seller_id=t.seller_id AND b.id=t.exception_id AND b.kind='send_back_to_customer' JOIN public.state_events e ON e.seller_id=b.seller_id AND e.exception_id=b.id AND e.to_state='해결됨' WHERE t.seller_id=s AND t.order_item_id=c.order_item_id));
 IF kept IS NULL OR kept<=gone THEN RAISE EXCEPTION '돌려보낼 물건의 도착이나 검수 기록이 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_send_back_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER send_back_open AFTER INSERT ON public.exceptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.kind='send_back_to_customer') EXECUTE FUNCTION public.so_send_back_guard();
CREATE CONSTRAINT TRIGGER send_back_target AFTER INSERT ON public.exception_targets DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.order_item_id IS NOT NULL) EXECUTE FUNCTION public.so_send_back_guard();

-- 화면이 읽는 주문의 판에 새 두 열도 넣는다.
DROP TRIGGER z_mutation_propagate ON public.claims;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at,exchange_outcome,exchange_outcome_at');

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.order_items IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.claims IN ACCESS EXCLUSIVE MODE;
LOCK TABLE public.exceptions IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.exception_targets IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.state_events IN SHARE ROW EXCLUSIVE MODE;

-- 새 전이로 저장된 자료가 있으면 되돌리지 않는다. 직전 판의 전이 표로는 그 사건을 읽을 수 없다.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM state_events WHERE transition_id IN ('TRN-RET-21','TRN-RET-23','TRN-RET-24','TRN-RET-25','TRN-ORD-42','TRN-ORD-45')) THEN
  RAISE EXCEPTION '새 회수·교환 전이로 저장한 사건이 있어 되돌릴 수 없음' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM claim_exchange_outcomes) THEN RAISE EXCEPTION '교환 승인 뒤의 결과를 저장한 기록이 있어 되돌릴 수 없음' USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER z_mutation_propagate ON public.claims;
CREATE TRIGGER z_mutation_propagate AFTER INSERT OR DELETE OR UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.so_mutation_propagate('order_item_id,external_status_raw,cancel_state,return_state,closed_at,deadline_at,deadline_date_only,replacement_run_id,supplier_reply_due_at');
DROP TRIGGER send_back_open ON public.exceptions;
DROP TRIGGER send_back_target ON public.exception_targets;
DROP FUNCTION public.so_send_back_guard();
DROP TRIGGER exchange_run_hold ON public.state_events;
DROP FUNCTION public.so_exchange_hold_guard();
DROP TRIGGER exchange_outcome_record ON public.claims;
DROP FUNCTION public.so_exchange_outcome_record();
DROP TRIGGER exchange_run_event ON public.state_events;
DROP TRIGGER exchange_run_made ON public.fulfillment_runs;
DROP FUNCTION public.so_exchange_run_guard();

-- 직전 본문 그대로다.
CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
LANGUAGE sql IMMUTABLE AS $$ VALUES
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
('TRN-ORD-43','fulfillment','반영확인필요','이행중단','fulfillment_runs','state','fulfillment_id'),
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

CREATE OR REPLACE FUNCTION public.so_stop_collection_basis(p_seller uuid, p_item uuid, p_transition text, p_at timestamp with time zone, p_transaction xid8) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; BEGIN
 IF p_transition IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-31','TRN-ORD-34','TRN-ORD-43','TRN-ORD-44') THEN
  SELECT * INTO i FROM order_items WHERE seller_id=p_seller AND id=p_item;
  -- 확인한 시각이 마지막 수집보다 늦으면 수집한 시각이 아니다(회신 시각이나 서버의 지금 시각).
  -- 확인한 시각을 적지 않았으면 근거가 없다. 견줄 값이 NULL이면 거짓이다.
  RETURN (p_at=i.cancel_confirmed_at AND i.cancel_confirmed_at<=i.external_observed_at) IS TRUE;
 END IF;
 RETURN false;
END $$;

CREATE OR REPLACE FUNCTION public.so_refresh_order_retention(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; r order_recipients; t timestamptz; basis jsonb;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=public.so_seller_id() AND id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '주문 보관 판매자 대상 없음' USING ERRCODE='42501'; END IF;
  SELECT * INTO r FROM order_recipients WHERE seller_id=i.seller_id AND order_item_id=i.id FOR UPDATE;
  IF r.masked_at IS NOT NULL AND i.retention_base_at IS NOT NULL THEN
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,r.masked_at) WHERE id=i.id;
    RETURN;
  END IF;
  -- 이행중단으로 끝난 뒤 새로 읽힌 취소(TRN-CAN-43·44)는 열려 있어도 닫혀도 기한을 바꾸지 않는다.
  IF EXISTS(SELECT 1 FROM claims WHERE seller_id=i.seller_id AND order_item_id=i.id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id)) THEN
    t:=NULL; basis:=NULL;
  ELSE
    SELECT max(at),jsonb_agg(jsonb_build_object('kind',kind,'id',id,'at',at,'events',events) ORDER BY kind,id)
    INTO t,basis FROM (
      SELECT 'fulfillment' kind,f.id,coalesce(f.dispatched_confirmed_at,f.stopped_at) at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id
          AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(f.dispatched_confirmed_at,f.stopped_at)) events FROM fulfillment_runs f
      WHERE f.seller_id=i.seller_id AND f.order_item_id=i.id AND coalesce(f.dispatched_confirmed_at,f.stopped_at) IS NOT NULL
      UNION ALL SELECT 'claim',c.id,c.closed_at,
        (SELECT jsonb_agg(jsonb_build_object('event_id',e.id,'policy_revision',e.policy_revision)) FROM state_events e WHERE e.seller_id=c.seller_id AND e.claim_id=c.id
          AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=c.closed_at)
        FROM claims c WHERE c.seller_id=i.seller_id AND c.order_item_id=i.id AND c.closed_at IS NOT NULL AND NOT public.so_cancel_after_stop(c.seller_id,c.id)
    ) x;
    -- 클레임 종결만으로 아직 끝나지 않은 주문의 새 가림 시계를 만들지 않는다.
    IF NOT EXISTS(SELECT 1 FROM fulfillment_runs WHERE seller_id=i.seller_id AND order_item_id=i.id
      AND coalesce(dispatched_confirmed_at,stopped_at) IS NOT NULL) THEN t:=NULL; basis:=NULL; END IF;
    t:=public.so_retention_hours(t,720);
  END IF;
  IF r.masked_at IS NOT NULL AND r.mask_due_at IS DISTINCT FROM t THEN
    RAISE EXCEPTION '보관 이관 차단: 가림 원 기한과 이행/클레임 사건 모순' USING ERRCODE='55000'; END IF;
  IF i.retention_fixed_at IS NULL THEN
    UPDATE order_items SET retention_base_at=t,record_purge_due_at=public.so_retention_five_years(t),retention_basis=basis,retention_fixed_at=r.masked_at WHERE id=i.id;
  END IF;
  UPDATE order_recipients SET mask_due_at=t WHERE order_item_id=i.id;
END $$;

CREATE OR REPLACE FUNCTION public.so_recipient_retention_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE i order_items; expected timestamptz;
BEGIN
  SELECT * INTO i FROM order_items WHERE seller_id=NEW.seller_id AND id=NEW.order_item_id FOR UPDATE;
  expected:=i.retention_base_at;
  IF i.retention_fixed_at IS NOT NULL THEN
    IF EXISTS(SELECT 1 FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND closed_at IS NULL AND NOT public.so_cancel_after_stop(seller_id,id)) THEN expected:=NULL;
    ELSE
      SELECT public.so_retention_hours(max(at),720) INTO expected FROM (
        SELECT coalesce(dispatched_confirmed_at,stopped_at) at FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id
        UNION ALL SELECT closed_at FROM claims WHERE seller_id=NEW.seller_id AND order_item_id=NEW.order_item_id AND NOT public.so_cancel_after_stop(seller_id,id)
      ) clock_sources;
    END IF;
    IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NULL THEN NEW.mask_due_at:=expected; END IF;
  END IF;
  IF NEW.mask_due_at IS DISTINCT FROM expected AND (TG_OP='INSERT' OR OLD.masked_at IS NULL OR NEW.masked_at IS NULL) THEN
    RAISE EXCEPTION '가림 기한은 원 이행/클레임 사건에서 계산' USING ERRCODE='23514'; END IF;
  IF NEW.masked_at IS NOT NULL AND (NEW.mask_due_at IS NULL OR clock_timestamp()<NEW.mask_due_at OR NEW.masked_at<NEW.mask_due_at) THEN
    RAISE EXCEPTION '미도래 가림 완료 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.masked_at IS NOT NULL AND NEW.masked_at IS NOT NULL AND
    (NEW.masked_at IS DISTINCT FROM OLD.masked_at OR NEW.mask_due_at IS DISTINCT FROM OLD.mask_due_at) THEN
    RAISE EXCEPTION '완료된 PII 세대의 가림 증거 변경 금지' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.so_purge_pii(p_kind text, p_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=public.so_retention_context(); t timestamptz; result uuid; i intakes; f fulfillment_runs; ev uuid; asset uuid; basis_key text;
BEGIN
  IF p_kind='intake' THEN
    SELECT * INTO i FROM intakes WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 접수 없음' USING ERRCODE='42501'; END IF;
    IF i.state='등록됨' THEN
      -- 등록 사본은 연결 주문 중 가장 이른 가림 기한을 따른다.
      SELECT coalesce(i.pii_purge_due_at,min(retention_base_at)) INTO t FROM order_items WHERE seller_id=s AND order_id=i.registered_order_id;
    ELSE t:=i.pii_purge_due_at; END IF;
    basis_key:=coalesce(i.discard_event_id,i.id)::text;
  ELSIF p_kind='order_item' THEN
    PERFORM 1 FROM order_items WHERE seller_id=s AND id=p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '판매자 상품주문 없음' USING ERRCODE='42501'; END IF;
    PERFORM public.so_refresh_order_retention(p_id);
    SELECT mask_due_at INTO t FROM order_recipients WHERE seller_id=s AND order_item_id=p_id;
    IF NOT FOUND THEN SELECT retention_base_at INTO t FROM order_items WHERE seller_id=s AND id=p_id; END IF;
    -- 동일 기한의 서로 다른 종결 사건을 같은 PII 세대로 합치지 않는다.
    SELECT encode(sha256(convert_to(string_agg(e.id::text,',' ORDER BY e.id),'UTF8')),'hex') INTO basis_key
      FROM state_events e WHERE e.seller_id=s AND
      (EXISTS(SELECT 1 FROM fulfillment_runs x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.fulfillment_id
        AND e.to_state IN ('발송처리완료','이행중단') AND e.occurred_at=coalesce(x.dispatched_confirmed_at,x.stopped_at))
      OR EXISTS(SELECT 1 FROM claims x WHERE x.seller_id=s AND x.order_item_id=p_id AND x.id=e.claim_id
        AND e.to_state = ANY(public.so_claim_terminal_states()) AND e.occurred_at=x.closed_at AND NOT public.so_cancel_after_stop(s,x.id)));
  ELSE RAISE EXCEPTION 'PII 대상 종류 위반' USING ERRCODE='23514'; END IF;
  IF t IS NULL OR clock_timestamp()<t THEN RAISE EXCEPTION 'PII 파기 기한/원 사건 미도래' USING ERRCODE='23514'; END IF;
  IF basis_key IS NULL THEN RAISE EXCEPTION 'PII 파기 원 사건 identity 누락' USING ERRCODE='55000'; END IF;
  IF p_kind='intake' AND i.state='등록됨' THEN
    UPDATE intakes SET pii_purge_due_at=coalesce(pii_purge_due_at,t) WHERE seller_id=s AND id=p_id;
  END IF;
  -- 최초 파기 세대의 파일 기한을 외부 처리 전에 고정해 재취득으로 연장하지 않는다.
  FOR asset IN SELECT asset_id FROM asset_intakes WHERE p_kind='intake' AND seller_id=s AND intake_id=p_id
    UNION SELECT asset_id FROM asset_order_items WHERE p_kind='order_item' AND seller_id=s AND order_item_id=p_id
    UNION SELECT a.asset_id FROM asset_intakes a JOIN intakes x ON x.seller_id=a.seller_id AND x.id=a.intake_id
      JOIN order_items oi ON oi.seller_id=x.seller_id AND oi.order_id=x.registered_order_id WHERE p_kind='order_item' AND oi.seller_id=s AND oi.id=p_id
  LOOP
    IF EXISTS(SELECT 1 FROM file_assets fa WHERE fa.id=asset AND fa.retention_fixed_at IS NULL AND
      p_kind='order_item' AND EXISTS(SELECT 1 FROM order_recipients r WHERE r.seller_id=s AND r.order_item_id=p_id AND r.masked_at IS NOT NULL AND fa.created_at>r.masked_at)
      AND NOT EXISTS(SELECT 1 FROM asset_intakes ai JOIN intakes x ON x.seller_id=ai.seller_id AND x.id=ai.intake_id WHERE ai.seller_id=s AND ai.asset_id=fa.id AND x.pii_purged_at IS NOT NULL)) THEN
      RAISE EXCEPTION '완료 뒤 추가된 PII 자산의 기준 세대 귀속 미확정' USING ERRCODE='55000'; END IF;
    PERFORM public.so_prepare_asset_purge_primitive(asset);
    UPDATE file_assets SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=asset;
  END LOOP;
  INSERT INTO retention_steps(seller_id,target_kind,target_id,stage,basis_at,due_at,basis_event_key,state)
    VALUES(s,p_kind,p_id,'pii_db',t,t,basis_key,'pending') ON CONFLICT(seller_id,target_kind,target_id,stage,basis_at,basis_event_key) DO NOTHING;
  SELECT id INTO result FROM retention_steps WHERE seller_id=s AND target_kind=p_kind AND target_id=p_id AND stage='pii_db' AND basis_at=t AND basis_event_key=basis_key FOR UPDATE;
  IF p_kind='intake' THEN
    UPDATE intake_lines SET encrypted_recipient=NULL WHERE seller_id=s AND intake_id=p_id;
    UPDATE intakes SET encrypted_original_text=NULL,pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
  ELSE
    UPDATE order_recipients SET encrypted_name=NULL,encrypted_phone=NULL,encrypted_address=NULL,encrypted_postcode=NULL,encrypted_memo=NULL,
      phone_kind=NULL,privacy_state='가림',masked_at=coalesce(masked_at,clock_timestamp()) WHERE seller_id=s AND order_item_id=p_id;
    UPDATE order_items SET retention_fixed_at=coalesce(retention_fixed_at,clock_timestamp()) WHERE seller_id=s AND id=p_id;
    FOR f IN SELECT * FROM fulfillment_runs WHERE seller_id=s AND order_item_id=p_id AND state IN ('발송처리완료','이행중단') ORDER BY id FOR UPDATE LOOP
      ev:=gen_random_uuid();
      UPDATE fulfillment_runs SET state='수취인가림',version=version+1 WHERE id=f.id;
      INSERT INTO state_events(id,seller_id,domain,fulfillment_id,transition_id,from_state,to_state,actor_type,occurred_at,policy_revision,correlation_id,aggregate_version)
        VALUES(ev,s,'fulfillment',f.id,CASE f.state WHEN '발송처리완료' THEN 'TRN-ORD-32' ELSE 'TRN-ORD-33' END,f.state,'수취인가림','system',t,public.so_retention_policy(),ev,f.version+1);
    END LOOP;
    -- 등록 주문의 접수 사본도 같은 transaction에서 제거한다.
    UPDATE intake_lines l SET encrypted_recipient=NULL FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND l.intake_id=o.intake_id AND l.seller_id=s;
    UPDATE intakes x SET encrypted_original_text=NULL,pii_purge_due_at=coalesce(pii_purge_due_at,t),pii_purged_at=coalesce(pii_purged_at,clock_timestamp()) FROM orders o,order_items oi
      WHERE oi.id=p_id AND o.id=oi.order_id AND x.id=o.intake_id AND x.seller_id=s;
  END IF;
  UPDATE retention_steps SET state='completed',completed_at=coalesce(completed_at,clock_timestamp()),attempts=attempts+CASE WHEN state='completed' THEN 0 ELSE 1 END WHERE id=result;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.so_purge_record_primitive(p_kind text, p_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $_$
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
    OR EXISTS(SELECT 1 FROM claims c JOIN pg_temp.so_retention_delete_scope x ON x.table_name='claims' AND x.id=c.id WHERE c.closed_at IS NULL AND NOT public.so_cancel_after_stop(s,c.id))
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
END $_$;

CREATE OR REPLACE FUNCTION public.so_cancel_fulfillment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=''; leaves boolean:=false; ending boolean:=false; run_event boolean:=false; item uuid; f public.fulfillment_runs; shipping public.fulfillment_runs; stop public.state_events; confirmed timestamptz; one uuid; answers boolean:=false; began text; reached text; asked boolean; late constant text[]:=ARRAY['공급사불가','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료']; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  t:=NEW.transition_id; answers:=NEW.domain='fulfillment' AND NEW.to_state IN ('공급사불가','송장수령');
  leaves:=NEW.domain='cancel' AND NEW.from_state='감지됨' AND t NOT IN ('TRN-CAN-43','TRN-CAN-44'); run_event:=NEW.domain<>'cancel';
  ending:=NEW.to_state IN ('이행중단','발송처리완료','취소완료','취소거부됨','고객철회됨','출고후취소확인');
  IF NEW.domain='cancel' THEN one:=NEW.claim_id; SELECT c.order_item_id INTO item FROM public.claims c WHERE c.seller_id=s AND c.id=one;
  ELSE SELECT r.order_item_id INTO item FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.id=NEW.fulfillment_id; END IF;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id; one:=NEW.id;
 ELSE item:=NEW.id; END IF;
 -- 품절이나 송장이 들어온 사건은 같은 transaction에서 공급처에 묻기 시작한 취소가 있을 때만 다시 본다. 묻는 쪽의 검사를 먼저 당겨 지났을 수 있다.
 IF answers AND NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') WHERE c.seller_id=s AND c.order_item_id=item) THEN RETURN NULL; END IF;
 IF ending THEN
  -- 이 시각에서 가림 기한을 센다. 앞날의 시각은 state_events의 CHECK가 막는다. 주문하기 전에 끝날 수 없고, 이른 시각은 받는 사람 정보를 곧바로 지우게 한다. 판매처의 시각은 초나 날짜까지만 오기도 하므로 하루까지는 받는다.
  IF NEW.occurred_at<(SELECT o.ordered_at-interval '1 day' FROM public.order_items i JOIN public.orders o ON o.seller_id=i.seller_id AND o.id=i.order_id WHERE i.seller_id=s AND i.id=item) THEN RAISE EXCEPTION '이행과 취소의 종결 시각은 주문한 때보다 하루 넘게 이를 수 없음' USING ERRCODE='23514'; END IF;
  IF NEW.to_state='발송처리완료' THEN RETURN NULL; END IF;
 END IF;
 -- 판매처의 취소는 원 이행과 견준다. 교환 재발송이 도는 중이어도 같다.
 SELECT * INTO f FROM public.so_original_run(s,item);
 -- 이 transaction에서 원 이행이 이행중단이 됐으면 그 사건.
 SELECT * INTO stop FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.transaction_id=pg_current_xact_id();

 IF answers OR t IN ('TRN-CAN-03','TRN-CAN-20','TRN-CAN-23') THEN
  -- 공급처에 묻는 것은 지금 보내는 이행이다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  -- 품절이거나 송장을 받은 뒤면 묻지 않는다. 이 transaction에 들어올 때(began)와 끝날 때(reached)를 모두 본다. 함께 이행중단이 됐으면 그 직전 상태가 끝날 때다.
  -- 들어올 때는 아니었고 출고 중지를 요청한 답으로 바뀐 것(asked)은 묻기와 답을 한 번에 저장한 것이라 받는다.
  SELECT (array_agg(e.from_state ORDER BY e.aggregate_version))[1],max(e.from_state) FILTER (WHERE e.to_state='이행중단'),bool_or(e.from_state='출고중지요청') INTO began,reached,asked
   FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=shipping.id AND e.transaction_id=pg_current_xact_id();
  reached:=coalesce(reached,CASE WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END); began:=coalesce(began,reached);
  IF began=ANY(late) OR reached=ANY(late) AND asked IS NOT TRUE THEN
   IF '공급사불가' IN (began,reached) THEN RAISE EXCEPTION '품절로 답한 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '송장을 받은 주문의 취소는 출고 중지를 묻지 않음' USING ERRCODE='23514'; END IF;
  IF answers THEN RETURN NULL; END IF;
  -- 보내는 중이어도 같다. 보낸 것이 확인되면 이행이 발주전송됨이 된 뒤에 묻는다(TRN-CAN-46). 보내기의 결과를 기다리는 동안은 so_send_result_guard가 먼저 막는다.
  IF (shipping.state IN ('신규','매칭필요','발주대기','발주보류')) IS NOT FALSE THEN
   IF public.so_handoff_unanswered(s,item) THEN RAISE EXCEPTION '받은 파일을 전했는지 답하기 전에는 취소를 진행할 수 없음' USING ERRCODE='23514'; END IF;
   RAISE EXCEPTION '발주를 보내기 전에는 출고 중지를 확인하지 않음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-01','TRN-CAN-02') THEN
  -- 발주를 보내기 전의 길이다. 이력이 아니라 이행의 지금 상태를 본다. 대체 공급처를 정해 발주대기로 돌아온 주문은 지난다.
  -- 살아 있는 이행이 없으면 마지막에 끝난 이행을 본다. 발송으로 끝난 주문은 ended_at이 차도 보낸 주문이다. 재발송만 이행중단으로 끝난 주문은 지금처럼 지난다(T277-253이 정한다).
  -- 원 이행을 이 transaction에서 끝냈으면 그 직전 상태가 지금 상태다.
  SELECT * INTO shipping FROM public.fulfillment_runs r WHERE r.seller_id=s AND r.order_item_id=item ORDER BY r.ended_at DESC NULLS FIRST,r.created_at DESC,r.id LIMIT 1;
  reached:=CASE WHEN shipping.id=f.id AND stop.id IS NOT NULL THEN stop.from_state WHEN shipping.state='수취인가림' AND shipping.dispatched_confirmed_at IS NOT NULL THEN '발송처리완료' ELSE shipping.state END;
  IF reached NOT IN ('신규','매칭필요','발주대기','발주보류','이행중단','수취인가림') THEN RAISE EXCEPTION '발주를 보낸 주문의 취소는 발주 전 취소로 처리할 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-39' THEN
  IF (f.state='공급사불가') IS NOT TRUE THEN RAISE EXCEPTION '품절로 답한 주문만 바로 판매처 처리로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-40' THEN
  IF (stop.transition_id='TRN-ORD-19' AND stop.occurred_at=NEW.occurred_at) IS NOT TRUE THEN RAISE EXCEPTION '품절 주문의 취소 완료는 같은 시각의 TRN-ORD-19와 함께 저장' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-42' THEN
  -- 발송으로 끝난 뒤 가린 주문도 같다. 수취인가림의 앞 상태는 두 종결 시각이 말한다. 둘 가운데 하나만 있고 그 사건과 같아야 한다(so_terminal_integrity).
  IF (f.state IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료') OR f.state='수취인가림' AND f.dispatched_confirmed_at IS NOT NULL OR stop.transition_id IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44')) IS NOT TRUE THEN RAISE EXCEPTION '송장을 받은 주문만 바로 출고됨으로 갈 수 있음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-10','TRN-CAN-38') THEN
  IF (f.stopped_at IS NULL) IS NOT TRUE THEN RAISE EXCEPTION '취소 완료로 이행이 끝난 주문의 취소는 거부나 철회로 닫을 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-CAN-22' THEN
  IF num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)=0 THEN RAISE EXCEPTION '이행이 끝나지 않은 주문은 반송 처리로 닫을 수 없음' USING ERRCODE='23514'; END IF;
  -- 가림 기한은 이 표시부터 센다. 출고됨이 되기 전의 시각이면 기한이 짧아진다.
  IF NEW.occurred_at<(SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=NEW.claim_id AND e.to_state='출고됨') THEN RAISE EXCEPTION '반송 처리 표시는 출고됨보다 이를 수 없음' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-CAN-43','TRN-CAN-44') THEN
  IF f.stopped_at IS NULL OR stop.id IS NOT NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소만 가능한 전이' USING ERRCODE='23514'; END IF;
 ELSIF t IN ('TRN-ORD-31','TRN-ORD-43','TRN-ORD-44') THEN
  -- 반송 처리까지 한 transaction에 표시했으면 출고후취소확인이다.
  IF NOT EXISTS(SELECT 1 FROM public.claims c JOIN public.state_events e ON e.seller_id=c.seller_id AND e.claim_id=c.id AND e.transaction_id=pg_current_xact_id() AND e.transition_id='TRN-CAN-22' WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고후취소확인')
   AND NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '송장을 받은 주문의 이행중단에는 출고됨인 취소가 필요' USING ERRCODE='23514'; END IF;
 ELSIF t='TRN-ORD-18' THEN
  PERFORM public.so_replacement_supplier_check(s,NEW.fulfillment_id);
 END IF;
 -- 이행중단으로 끝난 주문에서 감지됨을 떠나는 길은 TRN-CAN-43뿐이다. 그 이행중단과 함께 저장하는 취소는 여기서 빼고 아래가 본다.
 IF leaves AND f.stopped_at IS NOT NULL AND stop.id IS NULL THEN RAISE EXCEPTION '이미 이행중단으로 끝난 주문의 새 취소는 TRN-CAN-43·44로만 처리' USING ERRCODE='23514'; END IF;

 IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN RETURN NULL; END IF;
 -- 끝난 주문에 앞의 취소가 열려 있으면(반송 처리 전, 확인 필요) 새로 열지 않고 그 기록에 잇는다.
 IF f.stopped_at IS NOT NULL AND (TG_TABLE_NAME='claims' OR t IN ('TRN-CAN-43','TRN-CAN-44')) AND (SELECT count(*) FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR c.id=one))>1 THEN
  RAISE EXCEPTION '앞의 취소가 열려 있으면 그 기록에 이어야 함' USING ERRCODE='23514'; END IF;
 -- 이행중단과 함께 남을 수 있는 열린 취소는 반송 처리를 기다리는 출고됨뿐이다. 감지됨이 남으면 끝난 뒤에 읽힌 취소와 가를 수 없다.
 IF stop.id IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel' AND c.cancel_state<>'출고됨' AND c.cancel_state<>ALL(public.so_claim_terminal_states())) THEN
  RAISE EXCEPTION '이행중단과 함께 처리하지 않은 취소가 남음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs r JOIN public.state_events e ON e.seller_id=r.seller_id AND e.fulfillment_id=r.id WHERE r.seller_id=s AND r.order_item_id=item AND e.transition_id='TRN-ORD-18' AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '열린 취소 요청이 있으면 대체 공급처를 정할 수 없음' USING ERRCODE='23514'; END IF;
 -- 송장반영중은 결과를 확인한 뒤에, 발송처리완료는 그대로 둔다. 결과를 저장하는 쪽은 막지 않는다.
 IF f.state IN ('송장수령','송장오류','반영확인필요') AND NOT run_event THEN
  SELECT i.cancel_confirmed_at INTO confirmed FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
  IF confirmed IS NOT NULL AND EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.cancel_state='출고됨') THEN
   RAISE EXCEPTION '취소 완료를 확인한 주문은 이행중단과 함께 저장' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_send_start_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE going uuid[]; fixed boolean; bad record; BEGIN
 -- 이 문장이 차수 행을 이미 잠갔다. 상품주문까지 직접 잠근 뒤에 이행을 읽는다. 보류하는 쪽은 상품주문 행을 잡아야 끝난다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=NEW.seller_id AND i.id IN (SELECT l.order_item_id FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id) ORDER BY i.id FOR UPDATE;
 -- 재확인에서 제외된 줄은 보내는 목록에 없다. 목록은 한 번만 읽는다.
 going:=public.so_handoff_open_items(NEW.seller_id,NEW.id);
 -- 제외가 이미 늦었을 수 있는 차수인가: 보내기를 시작한 적이 있거나, 양식 고정본으로 확정해 보낼 주문이 정해졌다. 그 밖의 첫 보내기의 제외는 보내기와 한 transaction에 적어도 된다.
 fixed:=NEW.template_snapshot_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.to_state='전송중');
 -- 이 줄이 생긴 뒤에 발주전송됨이 된 주문은 이미 이 발주서로 나갔다. 다른 발주서로 나갔던 것은 줄이 생기기 전이다.
 SELECT x.item,x.why INTO bad FROM (SELECT l.order_item_id item,CASE
   WHEN fixed AND EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) AND NOT public.so_line_left_out(l.seller_id,l.id) AND NOT sent.yes THEN '제외'
   WHEN l.order_item_id<>ALL(going) THEN NULL
   WHEN f.state IN ('신규','매칭필요','발주보류') THEN '보류'
   WHEN (f.state='이행중단' OR f.state='수취인가림' AND f.stopped_at IS NOT NULL) AND NOT sent.yes THEN '중단' END why
  FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.to_state='발주전송됨' AND e.recorded_at>l.created_at) yes) sent
  WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at IS NULL) x WHERE x.why IS NOT NULL ORDER BY x.item LIMIT 1;
 IF bad.why='제외' THEN RAISE EXCEPTION '제외한 주문의 줄을 끝내기 전에는 발주서를 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='중단' THEN RAISE EXCEPTION '보내지 않고 이행이 중단된 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item;
 ELSIF bad.why='보류' THEN RAISE EXCEPTION '보류됐거나 연결되지 않은 주문이 남은 발주서는 보낼 수 없음' USING ERRCODE='23514',DETAIL='order_item_id='||bad.item; END IF;
 RETURN NULL;
END $$;
DROP FUNCTION public.so_event_beside(uuid,uuid,uuid,text[],timestamptz);
DROP FUNCTION public.so_exchange_run_pairs();
DROP FUNCTION public.so_exchange_unheld(uuid,uuid);
DROP FUNCTION public.so_exchange_retention_end(uuid,jsonb);
DROP TABLE public.claim_exchange_outcomes;
DROP FUNCTION public.so_exchange_outcome_guard();
ALTER TABLE public.claims DROP CONSTRAINT claims_exchange_outcome,DROP COLUMN exchange_outcome,DROP COLUMN exchange_outcome_at;
ALTER TABLE public.order_items DROP CONSTRAINT retention_order_clock;
ALTER TABLE public.order_items ADD CONSTRAINT retention_order_clock CHECK (retention_policy_revision=public.so_retention_policy() AND (num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=0
 OR num_nonnulls(retention_base_at,record_purge_due_at,retention_basis)=3 AND record_purge_due_at=public.so_retention_five_years(retention_base_at))
 AND (retention_fixed_at IS NULL OR retention_base_at IS NOT NULL AND retention_fixed_at>=retention_base_at));
