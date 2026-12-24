-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-157: 직접 전달 발주 파일의 판과 취소 응답, 확인완료의 셈, 확인 기한. 의미는 DB.md §23·§19.29.1·§27.7.
-- 행이 쌓인 표를 훑는 일(색인과 CHECK)을 먼저 한다. 새 표의 FK가 판매자·차수·사건·파일의 쓰기를 막는 동안 훑지 않게 한다(DB.md §23.12).
-- "전달함" 기록의 두 열. 옛 행은 NULL이고 그대로 통과한다. FK는 가리킬 표가 생긴 뒤 4에서 건다.
ALTER TABLE public.delivery_attempts
 ADD COLUMN mark_event_id uuid,
 ADD COLUMN handoff_file_id uuid,
 ADD CONSTRAINT delivery_mark_event_once UNIQUE(seller_id,mark_event_id),
 ADD CONSTRAINT delivery_mark_shape CHECK(CASE WHEN mark_event_id IS NULL THEN handoff_file_id IS NULL
  ELSE confirmation_kind='seller_mark' AND channel='manual' AND num_nonnulls(confirmed_by,confirmed_at)=2 AND num_nonnulls(share_attempt_id,provider_event_id,failure_code)=0
   AND (handoff_file_id IS NOT NULL)=(batch_id IS NOT NULL) END);
CREATE INDEX delivery_by_handoff_file ON public.delivery_attempts(seller_id,batch_id,handoff_file_id) WHERE handoff_file_id IS NOT NULL;
-- 확인 기한(15)에 쓰는 "다음 발주 시각".
ALTER TABLE public.fulfillment_runs ADD COLUMN confirmation_wait_until timestamptz,
 ADD CONSTRAINT fulfillment_runs_wait_until CHECK(confirmation_wait_until IS NULL OR (state='발주전송됨' AND isfinite(confirmation_wait_until)));
LOCK TABLE public.claims,public.purchase_orders,public.state_events,public.asset_order_items IN SHARE ROW EXCLUSIVE MODE;

-- 1. 전이 열넷을 더한다. 같은 상태 쌍은 so_handoff_event_guard가 사건 이름으로 가른다.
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

-- 2. 내려준 파일의 판. 든 상품주문의 원본은 asset_order_items다.
CREATE TABLE public.batch_handoff_files (
 id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 batch_id uuid NOT NULL,
 file_no integer NOT NULL CHECK(file_no>=1),
 prior_file_id uuid,
 asset_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 superseded_at timestamptz,
 superseded_event_id uuid,
 CONSTRAINT handoff_file_first CHECK((file_no=1)=(prior_file_id IS NULL)),
 CONSTRAINT handoff_file_superseded_pair CHECK(num_nonnulls(superseded_at,superseded_event_id) IN (0,2)),
 CONSTRAINT handoff_file_identity UNIQUE(seller_id,id),
 CONSTRAINT handoff_file_batch_identity UNIQUE(seller_id,batch_id,id),
 CONSTRAINT handoff_file_number UNIQUE(seller_id,batch_id,file_no),
 CONSTRAINT handoff_file_asset_once UNIQUE(seller_id,asset_id),
 CONSTRAINT handoff_file_prior_once UNIQUE(seller_id,batch_id,prior_file_id),
 CONSTRAINT handoff_file_batch FOREIGN KEY(seller_id,batch_id) REFERENCES public.purchase_orders(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT handoff_file_prior FOREIGN KEY(seller_id,batch_id,prior_file_id) REFERENCES public.batch_handoff_files(seller_id,batch_id,id) DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT handoff_file_asset FOREIGN KEY(seller_id,asset_id) REFERENCES public.file_assets(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT handoff_file_event FOREIGN KEY(seller_id,superseded_event_id) REFERENCES public.state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX handoff_file_one_current ON public.batch_handoff_files(seller_id,batch_id) WHERE superseded_at IS NULL;
CREATE UNIQUE INDEX handoff_file_event_once ON public.batch_handoff_files(seller_id,superseded_event_id);

-- 3. 받은 기록. 차수로 바로 거는 FK는 두지 않는다. 다시 받기가 차수를 잡으면 대체와 서로 기다릴 수 있다.
CREATE TABLE public.batch_handoff_downloads (
 id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
 seller_id uuid NOT NULL REFERENCES public.sellers(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 batch_id uuid NOT NULL,
 file_id uuid NOT NULL,
 downloaded_by uuid NOT NULL,
 downloaded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CONSTRAINT handoff_download_identity UNIQUE(seller_id,id),
 CONSTRAINT handoff_download_file FOREIGN KEY(seller_id,batch_id,file_id) REFERENCES public.batch_handoff_files(seller_id,batch_id,id) DEFERRABLE INITIALLY DEFERRED,
 CONSTRAINT handoff_download_owner FOREIGN KEY(downloaded_by,seller_id) REFERENCES public.sellers(owner_user_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX handoff_download_by_file ON public.batch_handoff_downloads(seller_id,batch_id,file_id,downloaded_at);
CREATE INDEX handoff_download_by_owner ON public.batch_handoff_downloads(downloaded_by,seller_id);

-- 4. "전달함" 기록이 가리키는 사건과 판.
ALTER TABLE public.delivery_attempts
 ADD CONSTRAINT delivery_mark_event FOREIGN KEY(seller_id,mark_event_id) REFERENCES public.state_events(seller_id,id) DEFERRABLE INITIALLY DEFERRED,
 ADD CONSTRAINT delivery_handoff_file FOREIGN KEY(seller_id,batch_id,handoff_file_id) REFERENCES public.batch_handoff_files(seller_id,batch_id,id) DEFERRABLE INITIALLY DEFERRED;

-- 5. 남은 발주 줄(DB.md §23.1)의 상품주문. 확정할 때 제외했는지는 so_create_batch_template_snapshot과 같은 조건이다.
CREATE FUNCTION public.so_handoff_open_items(p_seller uuid, p_batch uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(DISTINCT l.order_item_id ORDER BY l.order_item_id),'{}') FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
   AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
    ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;
-- 파일로 직접 전할 수 있는 차수인가. 판 만들기와 "빼기"(TRN-PO-39)가 함께 쓴다. 거래 연결 표가 아직 없어 연결된 공급처의 post_failed는 앱이 가른다.
CREATE FUNCTION public.so_handoff_direct_batch(p_seller uuid, p_batch uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch AND p.frozen_at IS NOT NULL AND p.channel_snapshot<>'self')
$$;
CREATE FUNCTION public.so_handoff_file_items(p_seller uuid, p_asset uuid) RETURNS uuid[]
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(array_agg(order_item_id ORDER BY order_item_id),'{}') FROM public.asset_order_items WHERE seller_id=p_seller AND asset_id=p_asset
$$;
-- 빠진 주문이 그 발주 줄을 끝낸 취소와 이어지는가(DB.md §23.6). p_transaction이 있으면 그 transaction의 취소만 본다. TRN-PO-33·34는 이것만 본다.
CREATE FUNCTION public.so_handoff_removed_by_cancel(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamptz, p_transaction xid8) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT EXISTS(SELECT 1 FROM public.po_lines l
  JOIN public.state_events o ON o.seller_id=l.seller_id AND o.fulfillment_id=l.fulfillment_id AND o.transition_id='TRN-ORD-05' AND o.occurred_at=l.ended_at
  JOIN public.claims c ON c.seller_id=l.seller_id AND c.order_item_id=l.order_item_id AND c.kind='cancel'
  JOIN public.state_events k ON k.seller_id=c.seller_id AND k.claim_id=c.id AND k.transition_id IN ('TRN-CAN-01','TRN-CAN-02') AND k.transaction_id=o.transaction_id
  WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND o.occurred_at>p_after AND (p_transaction IS NULL OR o.transaction_id=p_transaction))
$$;
-- 새 판에서 주문을 뺄 수 있는 까닭의 목록(DB.md §23.6의 6). 까닭을 더할 때는 여기만 고친다.
-- 공급처를 옮긴 주문은 이행의 공급처가 달라졌거나, 돌아왔어도 그 뒤 다른 발주서에 새 줄이 생겼다. 공급처가 빈 이행은 옮긴 것이 아니다.
CREATE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamptz) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)))
$$;

-- 6. 줄의 답을 지금 상태로 센다. 이 셈이 확인완료의 원본이다(DB.md §19.29.1). 끝난 줄과 확정할 때 제외한 줄은 세지 않는다.
CREATE FUNCTION public.so_batch_answer_counts(p_seller uuid, p_batch uuid, OUT waiting integer, OUT answered integer, OUT unproven integer)
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT count(*) FILTER (WHERE f.state='발주전송됨')::integer,
  count(*) FILTER (WHERE f.state IN ('공급사확인','송장수령','송장오류','송장반영중','반영확인필요','발송처리완료')
   OR (f.state IN ('이행중단','수취인가림') AND EXISTS(SELECT 1 FROM public.shipments s WHERE s.seller_id=f.seller_id AND s.fulfillment_id=f.id)))::integer,
  count(*) FILTER (WHERE f.state='공급사확인' AND NOT EXISTS(SELECT 1 FROM public.supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed'))::integer
 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
 WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.ended_at IS NULL
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE NOT EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.batch_id=l.batch_id AND x.order_item_id=l.order_item_id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')) END
$$;
CREATE OR REPLACE FUNCTION public.so_batch_facts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE b purchase_orders; n record; BEGIN
 SELECT * INTO b FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF b.delivered_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.id=b.delivery_evidence_event_id AND e.batch_id=b.id AND e.to_state='전달됨' AND e.occurred_at=b.delivered_at AND EXISTS(SELECT 1 FROM delivery_attempts d JOIN sellers s ON s.id=d.seller_id WHERE d.seller_id=b.seller_id AND d.id=b.delivery_attempt_id AND d.batch_id=b.id AND d.confirmed_at=b.delivered_at AND d.failure_code IS NULL AND (d.provider_event_id IS NOT NULL OR d.confirmed_by=s.owner_user_id))) THEN
  RAISE EXCEPTION '유효 전달 사건/시각 불일치' USING ERRCODE='23514'; END IF;
 IF b.confirmed_at IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.occurred_at=b.confirmed_at)
  OR b.frozen_at IS NULL OR NOT EXISTS(SELECT 1 FROM po_lines WHERE seller_id=b.seller_id AND batch_id=b.id)) THEN
  RAISE EXCEPTION '전체 명시 발주 확인 근거 누락' USING ERRCODE='23514'; END IF;
 -- 줄의 지금 상태는 확인완료 뒤에도 바뀐다. 셈은 확인완료가 된 transaction에서만 본다(DB.md §19.29.1).
 IF b.confirmed_at IS NOT NULL AND EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=b.seller_id AND e.batch_id=b.id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.transaction_id=pg_current_xact_id()) THEN
  SELECT * INTO n FROM so_batch_answer_counts(b.seller_id,b.id);
  IF n.waiting>0 OR n.answered=0 OR n.unproven>0 THEN RAISE EXCEPTION '전체 명시 발주 확인 근거 누락: 기다리는 줄 %건, 확인·송장 %건, 회신 없는 확인 %건',n.waiting,n.answered,n.unproven USING ERRCODE='23514'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at THEN RAISE EXCEPTION '최초 전체 확인 시각 불변' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_read_deadline_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE po purchase_orders; n record; BEGIN
 IF NEW.domain='batch' AND NEW.to_state='전달됨' AND NEW.transition_id NOT IN ('TRN-PO-37','TRN-PO-40') AND NOT EXISTS(SELECT 1 FROM purchase_orders b WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id AND b.delivered_at=NEW.occurred_at AND b.delivery_evidence_event_id=NEW.id AND b.delivery_attempt_id IS NOT NULL) THEN RAISE EXCEPTION '전달 종결 사건의 원 시각/시도 기록 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-PO-11','TRN-PO-13','TRN-PO-37','TRN-PO-40') THEN
  SELECT * INTO po FROM purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  IF NEW.transition_id IN ('TRN-PO-37','TRN-PO-40') THEN
   -- 되돌아온 전달은 새 전달이 아니다. 처음 시각은 그대로 두고 실제 시각을 적는다.
   IF NEW.actor_type<>'system' OR po.delivered_at IS NULL OR NEW.occurred_at<=po.delivered_at THEN RAISE EXCEPTION '되돌아온 전달 사건의 system/실제 시각 필요' USING ERRCODE='23514'; END IF;
   SELECT * INTO n FROM so_batch_answer_counts(po.seller_id,po.id);
   IF (NEW.transition_id='TRN-PO-37' AND (n.waiting>0 OR n.answered>0)) OR (NEW.transition_id='TRN-PO-40' AND n.waiting=0) THEN
    RAISE EXCEPTION '되돌아온 전달의 조건 위반: 기다리는 줄 %건, 확인·송장 %건',n.waiting,n.answered USING ERRCODE='23514'; END IF;
  ELSIF EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.batch_id AND e.transition_id IN ('TRN-PO-11','TRN-PO-13') AND e.aggregate_version<NEW.aggregate_version) THEN
   IF po.confirmed_at IS NULL OR NEW.occurred_at<=po.confirmed_at THEN RAISE EXCEPTION '다시 확인한 사건의 실제 시각 필요' USING ERRCODE='23514'; END IF;
  ELSIF po.confirmed_at IS DISTINCT FROM NEW.occurred_at THEN RAISE EXCEPTION '전체 확인 사건의 최초 시각 기록 필요' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.transition_id='TRN-EXC-12' AND (NEW.actor_type<>'system' OR NEW.reason_code IS NULL OR length(NEW.reason_code)=0 OR NOT EXISTS(SELECT 1 FROM exceptions WHERE seller_id=NEW.seller_id AND id=NEW.exception_id AND resolved_at=NEW.occurred_at)) THEN RAISE EXCEPTION '일반 자동 해소의 system/이유/시각 근거 필요' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-JOB-20','TRN-JOB-21') AND NOT EXISTS(
  SELECT 1 FROM jobs j JOIN job_input_snapshots x ON x.seller_id=j.seller_id AND x.job_id=j.id AND x.input_revision=j.input_revision
  WHERE j.seller_id=NEW.seller_id AND j.id=NEW.job_id AND j.read_write='read' AND j.method='api' AND j.execution_location='server'
   AND j.kind IN ('order.collect','claim.read','product.list') AND x.read_deadline_at IS NOT NULL AND clock_timestamp()>=x.read_deadline_at
   AND NEW.occurred_at>=x.read_deadline_at AND NEW.policy_revision=x.policy_revision AND NEW.reason_code='read_deadline_passed' AND NEW.actor_type='system') THEN
  RAISE EXCEPTION '읽기 만료 종결의 입력/기한/행위자/사유 위반' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

-- 7. 확정한 차수는 공급처의 지금 양식판을 읽지 않는다(DB.md §23.9).
CREATE OR REPLACE FUNCTION public.so_template_binding_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE x public.batch_template_snapshots; v uuid; BEGIN
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL AND NEW.template_snapshot_id IS DISTINCT FROM OLD.template_snapshot_id THEN RAISE EXCEPTION '동결 양식 snapshot 불변' USING ERRCODE='23514'; END IF;
  -- 이미 확정한 차수는 뒤에 등록하거나 고친 양식의 영향을 받지 않는다. 나머지 고정 값은 so_snapshot_immutable이 본다.
  IF NEW.frozen_at IS NULL OR (TG_OP='UPDATE' AND OLD.frozen_at IS NOT NULL) THEN RETURN NEW; END IF;
  SELECT current_template_version_id INTO v FROM public.suppliers WHERE seller_id=NEW.seller_id AND id=NEW.supplier_id FOR SHARE;
  IF NEW.template_snapshot_id IS NULL AND v IS NULL THEN RETURN NEW; END IF; -- legacy/default 경로를 추정 이관하지 않는다.
  SELECT * INTO x FROM public.batch_template_snapshots WHERE seller_id=NEW.seller_id AND batch_id=NEW.id AND id=NEW.template_snapshot_id;
  IF x.id IS NULL OR x.supplier_id IS DISTINCT FROM NEW.supplier_id OR coalesce(x.template_revision,0) IS DISTINCT FROM NEW.template_revision
  OR x.batch_date IS DISTINCT FROM (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '동결 차수/양식판/날짜 snapshot 불일치' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots WHERE seller_id=x.seller_id AND snapshot_id=x.id) THEN RAISE EXCEPTION '전부 제외된 빈 차수 동결 금지' USING ERRCODE='23514'; END IF;
  IF TG_OP='UPDATE' AND OLD.frozen_at IS NULL AND x.batch_revision IS DISTINCT FROM OLD.mutation_revision THEN RAISE EXCEPTION '오래된 생성 snapshot 동결 금지' USING ERRCODE='40001'; END IF;
 ELSIF TG_TABLE_NAME='batch_preview_assets' THEN
  SELECT CASE WHEN b.frozen_at IS NOT NULL THEN b.template_snapshot_id ELSE s.current_template_version_id END INTO v FROM public.suppliers s JOIN public.purchase_orders b ON b.seller_id=s.seller_id AND b.supplier_id=s.id WHERE b.seller_id=NEW.seller_id AND b.id=NEW.batch_id;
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

-- 8. 파일 판의 쓰기. 판은 만들고 한 번 대체할 수 있을 뿐이다.
CREATE FUNCTION public.so_handoff_file_write() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '발주 파일 판 삭제 금지' USING ERRCODE='23514'; END IF;
 IF TG_OP='UPDATE' THEN
  IF OLD.superseded_at IS NOT NULL OR NEW.superseded_event_id IS NULL OR (to_jsonb(NEW)-'superseded_at'-'superseded_event_id') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at'-'superseded_event_id') THEN
   RAISE EXCEPTION '발주 파일 판은 대체 표시 한 번만 허용' USING ERRCODE='23514'; END IF;
  NEW.superseded_at:=clock_timestamp(); RETURN NEW; END IF;
 IF num_nonnulls(NEW.superseded_at,NEW.superseded_event_id)>0 THEN RAISE EXCEPTION '대체된 발주 파일 판으로 시작 금지' USING ERRCODE='23514'; END IF;
 -- 차수 행을 잠그지만 말고 쓴다. 잠그기만 하면 REPEATABLE READ에서 뒤에 온 "빼기"가 이 판을 보지 못한 채 지나간다.
 UPDATE public.purchase_orders SET updated_at=clock_timestamp() WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
 IF NOT FOUND THEN RAISE EXCEPTION '발주 파일 판의 차수 없음' USING ERRCODE='42501'; END IF;
 -- 파일에 상품주문을 더하는 쪽(자산 FOR KEY SHARE)과 서로 기다린다.
 PERFORM 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id FOR UPDATE;
 NEW.created_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER handoff_file_write BEFORE INSERT OR UPDATE OR DELETE ON public.batch_handoff_files FOR EACH ROW EXECUTE FUNCTION public.so_handoff_file_write();

-- 9. 판의 내용(DB.md §23.6). commit 때 본다.
CREATE FUNCTION public.so_handoff_file_valid() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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
END $$;
CREATE CONSTRAINT TRIGGER handoff_file_valid AFTER INSERT OR UPDATE ON public.batch_handoff_files DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_handoff_file_valid();

-- 10. 받기. 거부 까닭은 CONSTRAINT 이름으로 가른다.
CREATE FUNCTION public.so_handoff_download_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f public.batch_handoff_files; BEGIN
 IF TG_OP<>'INSERT' THEN
  IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN OLD; END IF;
  RAISE EXCEPTION '발주 파일을 받은 기록 수정·삭제 금지' USING ERRCODE='23514'; END IF;
 -- 판 행만 잠근다. 대체와는 서로 기다리고 차수는 잡지 않는다.
 SELECT * INTO f FROM public.batch_handoff_files WHERE seller_id=NEW.seller_id AND batch_id=NEW.batch_id AND id=NEW.file_id FOR SHARE;
 IF f.id IS NULL THEN RAISE EXCEPTION '이 차수의 발주 파일 판 없음' USING ERRCODE='42501'; END IF;
 IF f.superseded_at IS NOT NULL THEN RAISE EXCEPTION '새 파일로 바뀐 발주 파일은 받을 수 없음' USING ERRCODE='23514',CONSTRAINT='handoff_file_superseded'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.file_assets a WHERE a.seller_id=f.seller_id AND a.id=f.asset_id AND a.deleted_at IS NULL AND num_nonnulls(a.object_key,a.local_temp_ref)>0) THEN
  RAISE EXCEPTION '보관 기간이 지난 발주 파일은 받을 수 없음' USING ERRCODE='23514',CONSTRAINT='handoff_file_expired'; END IF;
 NEW.downloaded_at:=clock_timestamp(); RETURN NEW;
END $$;
CREATE TRIGGER handoff_download_guard BEFORE INSERT OR UPDATE OR DELETE ON public.batch_handoff_downloads FOR EACH ROW EXECUTE FUNCTION public.so_handoff_download_guard();

-- 11. 내려준 파일에 든 상품주문은 늘지 않는다. 소속 변경은 so_asset_membership_immutable, 내용 변경은 so_file_inspection_guard가 이미 막는다.
CREATE FUNCTION public.so_handoff_membership_seal() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 PERFORM 1 FROM public.file_assets WHERE seller_id=NEW.seller_id AND id=NEW.asset_id FOR KEY SHARE;
 IF EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=NEW.seller_id AND h.asset_id=NEW.asset_id) THEN
  RAISE EXCEPTION '내려준 발주 파일의 상품주문 추가 금지' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER handoff_membership_seal BEFORE INSERT ON public.asset_order_items FOR EACH ROW EXECUTE FUNCTION public.so_handoff_membership_seal();

-- 12. 사건 검사. 아래 WHEN의 전이에서만 돈다. 주문 수집이 남기는 사건에는 비용을 더하지 않는다.
CREATE FUNCTION public.so_handoff_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; t text:=NEW.transition_id; b public.purchase_orders; d public.delivery_attempts; h public.batch_handoff_files; items uuid[]; remaining uuid[]; item uuid; BEGIN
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
 ELSIF t IN ('TRN-PO-33','TRN-PO-34') THEN
  SELECT * INTO h FROM public.batch_handoff_files WHERE seller_id=s AND batch_id=NEW.batch_id AND superseded_event_id=NEW.id;
  IF NEW.actor_type<>'owner' OR h.id IS NULL OR b.delivered_at IS NOT NULL THEN RAISE EXCEPTION '아직 전하지 않았다는 답은 대표가 받은 파일 하나에만 가능' USING ERRCODE='23514'; END IF;
  items:=public.so_handoff_file_items(s,h.asset_id); remaining:=public.so_handoff_open_items(s,NEW.batch_id);
  IF items<@remaining OR (t='TRN-PO-33')<>(cardinality(remaining)>0) THEN RAISE EXCEPTION '답 뒤에 남은 주문과 전이가 맞지 않음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM unnest(items) x(item) WHERE x.item<>ALL(remaining) AND NOT public.so_handoff_removed_by_cancel(s,NEW.batch_id,x.item,h.created_at,pg_current_xact_id())) THEN
   RAISE EXCEPTION '받은 파일 뒤에 줄을 끝낸 취소가 없는 주문은 뺄 수 없음' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM public.claims c JOIN public.fulfillment_runs f ON f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.state='발주대기' WHERE c.seller_id=s AND c.order_item_id=ANY(remaining) AND c.kind='cancel' AND c.cancel_state='감지됨') THEN
   RAISE EXCEPTION '취소가 감지된 주문을 모두 빼야 함' USING ERRCODE='23514'; END IF;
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
END $$;
CREATE CONSTRAINT TRIGGER handoff_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-PO-08','TRN-PO-17','TRN-PO-25','TRN-PO-33','TRN-PO-34','TRN-PO-35','TRN-PO-36','TRN-PO-38','TRN-PO-39','TRN-CAN-24','TRN-RET-18','TRN-ORD-05','TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37')
  OR (NEW.domain='cancel' AND NEW.from_state='감지됨' AND NEW.transition_id<>'TRN-CAN-17')) EXECUTE FUNCTION public.so_handoff_event_guard();

-- 13. 전달함 기록은 같은 transaction의 사건과 1:1이고 뒤에 고치지 않는다.
CREATE FUNCTION public.so_handoff_mark_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'updated_at') THEN RAISE EXCEPTION '전달함 기록 수정 금지' USING ERRCODE='23514'; END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.id=NEW.mark_event_id AND e.transition_id IN ('TRN-PO-17','TRN-CAN-24','TRN-RET-18')
   AND (e.batch_id,e.claim_id) IS NOT DISTINCT FROM (NEW.batch_id,NEW.claim_id) AND e.transaction_id=pg_current_xact_id()) THEN
  RAISE EXCEPTION '전달함 기록에 같은 transaction의 전달함 사건 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER handoff_mark AFTER INSERT ON public.delivery_attempts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.mark_event_id IS NOT NULL) EXECUTE FUNCTION public.so_handoff_mark_guard();
CREATE TRIGGER handoff_mark_immutable AFTER UPDATE ON public.delivery_attempts FOR EACH ROW WHEN (num_nonnulls(OLD.mark_event_id,NEW.mark_event_id)>0) EXECUTE FUNCTION public.so_handoff_mark_guard();

-- 14. 앱은 배정을 지울 권한이 없다. 끝난 줄의 배정만 지우는 좁은 함수다.
CREATE FUNCTION public.so_release_ended_assignment(p_batch uuid, p_item uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 DELETE FROM public.po_assignments a USING public.po_lines l WHERE a.seller_id=public.so_seller_id() AND a.batch_id=p_batch AND a.order_item_id=p_item
  AND l.seller_id=a.seller_id AND l.id=a.line_id AND l.ended_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION '끝난 줄의 배정 없음' USING ERRCODE='23514'; END IF;
END $$;

-- 15. 확인 기한(DB.md §27.7). 저장하는 값은 서버가 계산한 "다음 발주 시각"뿐이고 기다리는 줄에만 있다.
-- 기다리기 시작한 때: 지금 든 차수의 전달 시각과 다시 기다리기 시작한 때 가운데 늦은 것. TRN-PO-37·40은 새 전달이 아니다.
CREATE FUNCTION public.so_confirmation_started_at(p_run uuid) RETURNS timestamptz
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT greatest((SELECT max(p.delivered_at) FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=f.seller_id AND l.order_item_id=f.order_item_id AND l.fulfillment_id=f.id AND l.ended_at IS NULL),
  (SELECT max(e.occurred_at) FROM public.state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.transition_id IN ('TRN-ORD-29','TRN-ORD-30')))
 FROM public.fulfillment_runs f WHERE f.id=p_run
$$;
-- 확인 기한의 식은 여기 한 곳이다. 분은 지금 값을 읽는다. 기다리는 줄이 아니거나 전달 전이면 NULL이다.
-- 이미 무응답인 차수에서 그때 기다리던 줄의 기한은 무응답이 된 때보다 늦지 않다. 분을 늘려도 지난 기한이 미래로 가지 않는다(DB.md §12.3).
CREATE FUNCTION public.so_confirmation_due_at(p_run uuid) RETURNS timestamptz
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT CASE WHEN x.started_at IS NOT NULL THEN least(greatest(f.confirmation_wait_until,x.started_at+make_interval(mins=>coalesce(s.confirmation_due_minutes,120))),
  (SELECT max(e.occurred_at) FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id AND p.state='무응답'
    JOIN public.state_events e ON e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state='무응답' WHERE l.seller_id=f.seller_id AND l.order_item_id=f.order_item_id AND l.fulfillment_id=f.id AND l.ended_at IS NULL HAVING max(e.occurred_at)>=x.started_at)) END
 FROM public.fulfillment_runs f JOIN public.suppliers s ON s.seller_id=f.seller_id AND s.id=f.supplier_id CROSS JOIN LATERAL (SELECT public.so_confirmation_started_at(f.id) started_at) x
 WHERE f.id=p_run AND f.state='발주전송됨'
$$;
-- 기다림이 끝나면 DB가 비운다. 다시 기다릴 때 옛 값이 남지 않는다.
CREATE FUNCTION public.so_confirmation_wait_clear() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN NEW.confirmation_wait_until:=NULL; RETURN NEW; END $$;
CREATE TRIGGER confirmation_wait_clear BEFORE UPDATE ON public.fulfillment_runs FOR EACH ROW WHEN (OLD.state='발주전송됨' AND NEW.state<>'발주전송됨' AND NEW.confirmation_wait_until IS NOT NULL) EXECUTE FUNCTION public.so_confirmation_wait_clear();
CREATE FUNCTION public.so_confirmation_wait_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE r public.fulfillment_runs; started timestamptz; BEGIN
 SELECT * INTO r FROM public.fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.id;
 IF r.state IS DISTINCT FROM '발주전송됨' THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=r.seller_id AND e.fulfillment_id=r.id AND e.transition_id IN ('TRN-ORD-08','TRN-ORD-29','TRN-ORD-30') AND e.transaction_id=pg_current_xact_id())
  AND NOT EXISTS(SELECT 1 FROM public.po_lines l JOIN public.state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id AND e.to_state='전달됨' AND e.transition_id NOT IN ('TRN-PO-37','TRN-PO-40') AND e.transaction_id=pg_current_xact_id()
   WHERE l.seller_id=r.seller_id AND l.order_item_id=r.order_item_id AND l.fulfillment_id=r.id AND l.ended_at IS NULL) THEN
  RAISE EXCEPTION '다음 발주 시각은 답을 기다리기 시작할 때만 정함' USING ERRCODE='23514'; END IF;
 IF r.confirmation_wait_until IS NULL THEN RETURN NULL; END IF;
 started:=public.so_confirmation_started_at(r.id);
 IF started IS NULL OR r.confirmation_wait_until<=started THEN RAISE EXCEPTION '다음 발주 시각은 기다리기 시작한 때보다 뒤여야 함' USING ERRCODE='23514'; END IF;
 IF (r.confirmation_wait_until AT TIME ZONE 'Asia/Seoul')::date>((started AT TIME ZONE 'Asia/Seoul')::date+interval '1 year')::date THEN RAISE EXCEPTION '다음 발주 시각은 KST 날짜로 1년 안이어야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER confirmation_wait_guard AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.confirmation_wait_until IS DISTINCT FROM OLD.confirmation_wait_until) EXECUTE FUNCTION public.so_confirmation_wait_guard();

-- 16. 권한. 앱은 판의 대체 표시만 고칠 수 있고, 새 함수는 배정 해제와 확인 기한 읽기만 부른다.
DO $$ DECLARE t text; f regprocedure; BEGIN
 FOREACH t IN ARRAY ARRAY['batch_handoff_files','batch_handoff_downloads'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY migration_owner ON public.%I TO sellerorder_owner USING(true) WITH CHECK(true)',t);
  EXECUTE format('CREATE POLICY tenant_scope ON public.%I TO sellerorder_app USING(seller_id=public.so_seller_id()) WITH CHECK(seller_id=public.so_seller_id())',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC',t); EXECUTE format('GRANT SELECT,INSERT ON public.%I TO sellerorder_app',t);
 END LOOP;
 FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (p.proname LIKE 'so\_handoff\_%' OR p.proname LIKE 'so\_confirmation\_%' OR p.proname IN ('so_batch_answer_counts','so_release_ended_assignment')) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC',f); END LOOP;
END $$;
GRANT UPDATE(superseded_event_id) ON public.batch_handoff_files TO sellerorder_app;
GRANT EXECUTE ON FUNCTION public.so_release_ended_assignment(uuid,uuid),public.so_confirmation_started_at(uuid),public.so_confirmation_due_at(uuid),public.so_batch_answer_counts(uuid,uuid) TO sellerorder_app;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
LOCK TABLE public.claims,public.fulfillment_runs,public.purchase_orders,public.state_events,public.delivery_attempts,public.asset_order_items,public.batch_handoff_files,public.batch_handoff_downloads IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.batch_handoff_files) OR EXISTS(SELECT 1 FROM public.batch_handoff_downloads)
  OR EXISTS(SELECT 1 FROM public.delivery_attempts WHERE num_nonnulls(mark_event_id,handoff_file_id)>0)
  OR EXISTS(SELECT 1 FROM public.state_events WHERE transition_id IN ('TRN-PO-33','TRN-PO-34','TRN-PO-35','TRN-PO-36','TRN-PO-37','TRN-PO-38','TRN-PO-39','TRN-PO-40','TRN-CAN-32','TRN-CAN-33','TRN-CAN-34','TRN-CAN-35','TRN-CAN-36','TRN-CAN-37'))
  OR EXISTS(SELECT 1 FROM public.fulfillment_runs WHERE confirmation_wait_until IS NOT NULL)
  -- 앞 판은 모든 줄에 확인 회신을 요구한다. 그 회신 없이 확인완료가 된 차수는 되돌린 뒤 고칠 수 없게 된다.
  OR EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.batch_id=p.id WHERE p.confirmed_at IS NOT NULL
   AND NOT EXISTS(SELECT 1 FROM public.supplier_replies r WHERE r.seller_id=l.seller_id AND r.batch_id=l.batch_id AND r.line_id=l.id AND r.reply_kind='confirm' AND r.result='confirmed')) THEN
  RAISE EXCEPTION '새 판의 기록이 있어 되돌릴 수 없음. 앞으로 고치는 migration 사용. DB.md §23.12' USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER confirmation_wait_guard ON public.fulfillment_runs;
DROP TRIGGER confirmation_wait_clear ON public.fulfillment_runs;
DROP FUNCTION public.so_confirmation_wait_guard();
DROP FUNCTION public.so_confirmation_wait_clear();
DROP FUNCTION public.so_confirmation_due_at(uuid);
DROP FUNCTION public.so_confirmation_started_at(uuid);
ALTER TABLE public.fulfillment_runs DROP CONSTRAINT fulfillment_runs_wait_until,DROP COLUMN confirmation_wait_until;
DROP FUNCTION public.so_release_ended_assignment(uuid,uuid);
DROP TRIGGER handoff_mark_immutable ON public.delivery_attempts;
DROP TRIGGER handoff_mark ON public.delivery_attempts;
DROP TRIGGER handoff_event ON public.state_events;
DROP TRIGGER handoff_membership_seal ON public.asset_order_items;
ALTER TABLE public.delivery_attempts DROP CONSTRAINT delivery_mark_shape,DROP COLUMN handoff_file_id,DROP COLUMN mark_event_id;
DROP TABLE public.batch_handoff_downloads;
DROP TABLE public.batch_handoff_files;
DROP FUNCTION public.so_handoff_mark_guard();
DROP FUNCTION public.so_handoff_event_guard();
DROP FUNCTION public.so_handoff_membership_seal();
DROP FUNCTION public.so_handoff_download_guard();
DROP FUNCTION public.so_handoff_file_valid();
DROP FUNCTION public.so_handoff_file_write();
CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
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

CREATE OR REPLACE FUNCTION public.so_batch_facts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ DECLARE b purchase_orders; BEGIN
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

CREATE OR REPLACE FUNCTION public.so_read_deadline_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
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

CREATE OR REPLACE FUNCTION public.so_template_binding_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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

DROP FUNCTION public.so_batch_answer_counts(uuid,uuid);
DROP FUNCTION public.so_handoff_item_removed(uuid,uuid,uuid,timestamptz);
DROP FUNCTION public.so_handoff_removed_by_cancel(uuid,uuid,uuid,timestamptz,xid8);
DROP FUNCTION public.so_handoff_file_items(uuid,uuid);
DROP FUNCTION public.so_handoff_direct_batch(uuid,uuid);
DROP FUNCTION public.so_handoff_open_items(uuid,uuid);
