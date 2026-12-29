-- T277-174 상품 연결을 바꾸거나 해제할 때의 남은 전이(DB.md §34)
-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.sales_listings,public.mapping_rules,public.order_items,public.fulfillment_runs,public.claims,public.state_events IN SHARE ROW EXCLUSIVE MODE;

CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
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
$$;

CREATE OR REPLACE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF f.kind='replacement' THEN
  -- 이 경우 원 상품은 이미 출고됐다. 재발송 직전 상태와 세 전이는 별도 검사한다.
  IF NEW.actor_type<>'system' THEN
   RAISE EXCEPTION '매칭 전 재발송의 취소 완료는 시스템 전이' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.actor_type<>'system' OR f.id IS NULL OR f.ended_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id IN ('TRN-CAN-01','TRN-CAN-09') AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01·CAN09 필요' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id IN ('TRN-CAN-01','TRN-CAN-09') AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id AND ce.occurred_at=NEW.occurred_at
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: CAN01·CAN09/ORD34 원 시각 불일치' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.to_state IN ('발주전송됨','발송처리완료')
 ) OR EXISTS(
  -- 자체 출고는 발주전송됨과 전달 시각이 없다. 출고할 목록에 오른 사건이 전송 이력을 대신한다.
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'
   -- 목록이 될 때 이미 끝났거나 제외한 줄은 나간 적이 없다. 목록이 된 뒤에 끝난 줄은 나간 것으로 본다.
   AND public.so_self_line_kept(l.seller_id,l.id)
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND p.delivered_at IS NOT NULL
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_replacement_cancel_end_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
 s uuid:=NEW.seller_id;
 t text:=NEW.transition_id;
 x xid8:=NEW.transaction_id;
 closing text[]:=ARRAY['TRN-CAN-01','TRN-CAN-09','TRN-CAN-21','TRN-CAN-29','TRN-CAN-40','TRN-CAN-45','TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 return_to_sender text[]:=ARRAY['TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 stops text[]:=ARRAY['TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-34'];
 r public.fulfillment_runs;
 c public.claims;
 e public.state_events;
 o public.state_events;
 k public.state_events;
 stock_exit xid8;
 prior text;
 connected_delivery boolean;
 had_arrival boolean;
BEGIN
 IF NEW.domain='cancel' THEN
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=NEW.claim_id;
  IF c.cancel_replacement_run_id IS NULL THEN
   IF t=ANY(return_to_sender) THEN
    RAISE EXCEPTION '취소 완료 원천이 되는 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
   END IF;
   IF t='TRN-CAN-45' THEN
    SELECT * INTO r FROM public.so_original_run(s,c.order_item_id);
    SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
     AND v.transaction_id=x AND v.transition_id='TRN-ORD-28' AND v.occurred_at=NEW.occurred_at;
    IF NEW.actor_type<>'owner' OR c.origin<>'channel' OR public.so_cancel_used_connected_delivery(s,r.id)
     OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,NEW.aggregate_version,o.aggregate_version) THEN
     RAISE EXCEPTION '직접 전한 일반 발주의 취소 완료에는 해당 이행의 출고 중지 회신과 종결 필요'
      USING ERRCODE='23514',CONSTRAINT='cancel_manual_stop_basis';
    END IF;
   END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=c.cancel_replacement_run_id;
 ELSIF NEW.domain='fulfillment' THEN
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id;
  IF r.kind IS DISTINCT FROM 'replacement' THEN RETURN NULL; END IF;
 ELSE
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.replacement_claim_id=NEW.claim_id
   ORDER BY f.created_at DESC,f.id DESC LIMIT 1;
  IF r.id IS NULL THEN
   RAISE EXCEPTION '취소로 닫을 교환의 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
 END IF;

 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=r.order_item_id FOR UPDATE;
 IF t='TRN-ORD-42' THEN
  IF EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
    AND q.cancel_replacement_run_id=r.id AND q.closed_at IS NULL
    AND q.replacement_cancel_confirmed_at<=NEW.recorded_at) THEN
   RAISE EXCEPTION '취소 완료를 먼저 읽은 품절 재발송은 취소와 교환을 함께 닫아야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  RETURN NULL;
 END IF;
 IF t='TRN-CAN-42' THEN
  IF r.stopped_at IS NULL AND r.state NOT IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료','수취인가림') THEN
   RAISE EXCEPTION '송장을 받기 전의 취소는 교환 재발송의 이행으로 판단' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.domain='cancel' AND NOT (t=ANY(closing)) THEN
  -- 연결하지 않은 재발송은 매칭필요를 유지하고 클레임 보류만 함께 표시한다.
  IF t='TRN-CAN-02' AND r.state NOT IN ('발주보류','매칭필요')
   AND NOT public.so_event_beside(s,NULL,r.id,ARRAY['TRN-ORD-07','TRN-ORD-34']) THEN
   RAISE EXCEPTION '보내기 전 재발송의 취소에는 발주보류 필요(연결 전이면 매칭필요)'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF NEW.to_state IN ('고객철회됨','취소거부됨') AND r.state='발주보류'
   AND EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.id=r.replacement_claim_id
       AND q.return_state='재발송대기' AND q.exchange_outcome IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
       AND q.id NOT IN (c.id,r.replacement_claim_id) AND q.closed_at IS NULL) THEN
   RAISE EXCEPTION '취소가 철회·거부된 재발송의 발주보류를 함께 해제해야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_resume';
  END IF;
  RETURN NULL;
 END IF;

 IF NEW.domain='cancel' THEN
  e:=NEW;
 ELSE
  SELECT ce.* INTO e FROM public.claims q JOIN public.state_events ce ON ce.seller_id=q.seller_id AND ce.claim_id=q.id
  WHERE q.seller_id=s AND q.order_item_id=r.order_item_id AND q.cancel_replacement_run_id=r.id
   AND ce.transaction_id=x AND ce.occurred_at=NEW.occurred_at AND ce.transition_id=ANY(closing);
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=e.claim_id;
 END IF;
 IF e.id IS NULL OR c.replacement_cancel_confirmed_at IS NULL OR c.origin<>'channel'
   OR c.replacement_cancel_confirmed_at>e.recorded_at THEN
  RAISE EXCEPTION '같은 취소 회차가 판매처에서 완료된 관측 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_confirmation';
 END IF;

 stock_exit:=public.so_replacement_cancel_stock_exit(s,c.id,r.id);
 SELECT v.transition_id INTO prior FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=c.id
  AND v.aggregate_version<e.aggregate_version ORDER BY v.aggregate_version DESC LIMIT 1;

 IF stock_exit IS NOT NULL AND stock_exit<>x AND prior='TRN-CAN-39' AND e.transition_id IN ('TRN-CAN-09','TRN-CAN-49') THEN
  -- 교환 결과에 따른 종결과 그 뒤 취소 완료를 가른다. 이미 끝난 두 축은 다시 쓰지 않는다.
  NULL;
 ELSE
  SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=ANY(stops);
  SELECT * INTO k FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=CASE o.transition_id WHEN 'TRN-ORD-19' THEN 'TRN-RET-05' ELSE 'TRN-RET-28' END;
  IF o.id IS NULL OR k.id IS NULL OR r.stopped_at IS DISTINCT FROM o.occurred_at THEN
   RAISE EXCEPTION '취소·교환·재발송 종결을 같은 시각의 한 transaction에 저장'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  IF (CASE e.transition_id
    WHEN 'TRN-CAN-01' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-34')
    WHEN 'TRN-CAN-40' THEN o.transition_id='TRN-ORD-19'
    WHEN 'TRN-CAN-48' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-34')
    WHEN 'TRN-CAN-21' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-45' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-29' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-50' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-51' THEN o.transition_id='TRN-ORD-28'
    ELSE CASE prior WHEN 'TRN-CAN-39' THEN o.transition_id='TRN-ORD-19'
     WHEN 'TRN-CAN-02' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-34')
     ELSE prior IN ('TRN-CAN-04','TRN-CAN-07','TRN-CAN-25') AND o.transition_id='TRN-ORD-28' END
   END) IS NOT TRUE THEN
   RAISE EXCEPTION '재발송이 멈춘 근거와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF e.transition_id IN ('TRN-CAN-21','TRN-CAN-45','TRN-CAN-50') THEN
   connected_delivery:=public.so_cancel_used_connected_delivery(s,r.id);
  END IF;
  IF (e.transition_id='TRN-CAN-45' AND (e.actor_type<>'owner' OR connected_delivery
         OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version)))
    OR (e.transition_id='TRN-CAN-21' AND (prior IS NULL OR prior NOT IN ('TRN-CAN-03','TRN-CAN-20') OR NOT connected_delivery))
    OR (e.transition_id='TRN-CAN-50' AND (CASE WHEN connected_delivery THEN prior IN ('TRN-CAN-03','TRN-CAN-20')
        ELSE e.actor_type='owner' AND public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version) END) IS NOT TRUE) THEN
   RAISE EXCEPTION '재발송 출고 중지 확인 경로와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF o.transition_id='TRN-ORD-19' AND NOT EXISTS(
   SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
    AND v.transition_id='TRN-RET-08' AND v.aggregate_version<k.aggregate_version
  ) THEN
   RAISE EXCEPTION '품절 취소는 교환이 품절로 판매처처리대기에 돌아온 뒤 가능'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
    AND v.aggregate_version<o.aggregate_version AND v.to_state='송장수령') THEN
   RAISE EXCEPTION '송장을 이미 받은 재발송은 취소와 함께 미전송으로 끝낼 수 없음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.so_original_run(s,r.order_item_id) f WHERE f.dispatched_confirmed_at IS NOT NULL) THEN
  RAISE EXCEPTION '재발송 취소 완료의 원 상품 출고 기록 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
 END IF;
 SELECT EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
   AND v.transition_id IN ('TRN-RET-02','TRN-RET-03','TRN-RET-19','TRN-RET-20')
   AND v.recorded_at<=c.replacement_cancel_confirmed_at) INTO had_arrival;
 IF had_arrival=(e.transition_id=ANY(return_to_sender)) THEN
  RAISE EXCEPTION '같은 교환 회차의 원 상품 도착·검수 여부와 취소 완료 전이가 맞지 않음'
   USING ERRCODE='23514',CONSTRAINT='replacement_cancel_recovery_evidence';
 END IF;
 RETURN NULL;
END $$;

-- 주문이 상품에 연결됐는지. 내 상품을 바로 고른 주문(sale_option)은 판매 옵션만 있으면 되고, 판매처 줄을 따르는 주문(listing)은 그 옵션의 연결까지 있어야 한다.
-- 주문서 링크 주문은 산 뒤에 퇴역한 연결의 배수로 나가므로 살아 있는 연결인지는 보지 않는다(§16.5).
CREATE FUNCTION public.so_order_linked(p_seller uuid,p_item uuid) RETURNS boolean
 LANGUAGE sql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=p_seller AND i.id=p_item AND i.sale_option_id IS NOT NULL
  AND (i.quantity_unit='sale_option' OR EXISTS(SELECT 1 FROM public.mapping_rules r WHERE r.seller_id=i.seller_id AND r.id=i.mapping_rule_id AND r.sale_option_id=i.sale_option_id)))
$$;
REVOKE ALL ON FUNCTION public.so_order_linked(uuid,uuid) FROM PUBLIC;

-- 반품이나 교환이 한 번이라도 들어온 원 주문은 구매자가 이미 받은 것이다. 클레임이 끝나거나 철회돼도 같다.
-- 판매처가 새로 만든 교환 재발송 주문은 새로 보낼 것이라 여기에 들지 않고 "발송 확인"으로 따로 묻는다.
CREATE FUNCTION public.so_order_came_back(p_seller uuid,p_item uuid) RETURNS boolean
 LANGUAGE sql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT EXISTS(SELECT 1 FROM public.order_items i JOIN public.claims c ON c.seller_id=i.seller_id AND c.order_item_id=i.id
  WHERE i.seller_id=p_seller AND i.id=p_item AND i.external_order_type<>'EXCHANGE_REPLACEMENT' AND c.kind IN ('return','exchange'))
$$;
REVOKE ALL ON FUNCTION public.so_order_came_back(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.so_order_link_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE s uuid:=NEW.seller_id; x xid8:=pg_current_xact_id(); item uuid; f public.fulfillment_runs; r record; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  SELECT * INTO f FROM public.fulfillment_runs q WHERE q.seller_id=s AND q.id=NEW.fulfillment_id;
  IF (f.version>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
  IF NEW.transition_id IN ('TRN-ORD-35','TRN-ORD-36') THEN
   -- 판매자가 연결을 풀어 확정 전 차수에서 뺀 줄. 먼저 다른 까닭으로 뺀 기록은 그대로 둔다. 남은 줄이 없는 것은 so_switch_leave_guard가 본다.
   IF NEW.actor_type='owner' AND EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
     WHERE l.seller_id=s AND l.fulfillment_id=f.id AND l.ended_at>=transaction_timestamp() AND p.frozen_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM public.po_exclusions e WHERE e.seller_id=s AND e.batch_id=l.batch_id AND e.order_item_id=l.order_item_id AND e.line_id=l.id AND e.override_by IS NULL AND (e.reason='매칭 필요' OR e.created_at<transaction_timestamp()))) THEN
    RAISE EXCEPTION '연결을 풀어 발주서에서 뺀 주문의 제외 사유는 매칭 필요' USING ERRCODE='23514'; END IF;
   RETURN NULL; END IF;
  item:=f.order_item_id;
 ELSIF TG_TABLE_NAME='claims' THEN item:=NEW.order_item_id;
 ELSE item:=NEW.id; END IF;
 -- 클레임을 저장하는 쪽도 이 행을 먼저 잠근다. 잠근 뒤에 읽어야 동시에 들어온 클레임을 놓치지 않는다.
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=item FOR UPDATE;
 -- 검사를 먼저 당긴 뒤 클레임을 넣거나 연결을 비우는 길도 막으려고 이 transaction의 사건을 모두 다시 본다.
 FOR r IN SELECT e.transition_id t,e.actor_type actor,q.kind,q.state,q.supplier_id,q.replacement_claim_id claim FROM public.fulfillment_runs q JOIN public.state_events e ON e.seller_id=q.seller_id AND e.fulfillment_id=q.id
   WHERE q.seller_id=s AND q.order_item_id=item AND e.transaction_id=x AND e.transition_id IN ('TRN-ORD-03','TRN-ORD-04','TRN-ORD-06','TRN-ORD-48') LOOP
  IF r.t='TRN-ORD-48' THEN
   IF r.actor<>'owner' THEN RAISE EXCEPTION '취소가 열린 주문의 연결은 판매자만 가능' USING ERRCODE='23514'; END IF;
   IF NOT EXISTS(SELECT 1 FROM public.claims c WHERE c.seller_id=s AND c.order_item_id=item AND c.kind='cancel'
     AND (c.cancel_state<>ALL(public.so_claim_terminal_states()) OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.claim_id=c.id AND e.transaction_id=x))) THEN
    RAISE EXCEPTION '열린 취소가 없는 주문은 TRN-ORD-03으로 발주대기' USING ERRCODE='23514'; END IF;
  END IF;
  -- 같은 transaction에서 다시 풀었으면 마지막은 연결되지 않은 주문이다.
  IF r.state='매칭필요' THEN CONTINUE; END IF;
  IF r.t<>'TRN-ORD-06' AND NOT public.so_order_linked(s,item) THEN RAISE EXCEPTION '상품을 연결하지 않은 주문은 매칭필요로 남아야 함' USING ERRCODE='23514'; END IF;
  IF r.t IN ('TRN-ORD-03','TRN-ORD-48') AND r.supplier_id IS NULL THEN RAISE EXCEPTION '연결한 주문의 공급처 필요' USING ERRCODE='23514'; END IF;
  IF r.t NOT IN ('TRN-ORD-03','TRN-ORD-06') OR r.state='발주보류' THEN CONTINUE; END IF;
  IF r.kind='primary' AND public.so_order_came_back(s,item) THEN RAISE EXCEPTION '반품이나 교환이 들어온 원 주문은 발주대기로 갈 수 없음' USING ERRCODE='23514'; END IF;
  -- 재발송의 자기 교환은 열려 있는 것이 정상이다. 판매처가 새로 만든 교환 재발송 주문의 반품과 교환은 발송 확인이 맡는다.
  IF r.t='TRN-ORD-03' AND EXISTS(SELECT 1 FROM public.claims c JOIN public.order_items i ON i.seller_id=c.seller_id AND i.id=c.order_item_id WHERE c.seller_id=s AND c.order_item_id=item
    AND c.id IS DISTINCT FROM r.claim AND coalesce(c.cancel_state,c.return_state)<>ALL(public.so_claim_terminal_states()) AND (c.kind='cancel' OR i.external_order_type<>'EXCHANGE_REPLACEMENT')) THEN
   RAISE EXCEPTION '클레임이 열린 주문은 연결해도 발주대기로 갈 수 없음' USING ERRCODE='23514'; END IF;
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_order_link_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER order_link_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-ORD-03','TRN-ORD-04','TRN-ORD-06','TRN-ORD-35','TRN-ORD-36','TRN-ORD-48')) EXECUTE FUNCTION public.so_order_link_guard();
CREATE CONSTRAINT TRIGGER order_link_claim AFTER INSERT ON public.claims DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_order_link_guard();
CREATE CONSTRAINT TRIGGER order_link_item AFTER UPDATE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.sale_option_id IS DISTINCT FROM NEW.sale_option_id OR OLD.mapping_rule_id IS DISTINCT FROM NEW.mapping_rule_id) EXECUTE FUNCTION public.so_order_link_guard();

-- 같은 연결 줄(판매처·상품 ID·옵션 정확값)의 저장 행. 상품 ID가 없는 행은 저 혼자다.
CREATE FUNCTION public.so_listing_line(p_seller uuid,p_listing uuid) RETURNS SETOF public.sales_listings
 LANGUAGE sql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT x.* FROM public.sales_listings l JOIN public.sales_listings x ON x.seller_id=l.seller_id
  AND (x.id=l.id OR x.sales_source_id=l.sales_source_id AND x.external_product_id=l.external_product_id AND x.option_text_raw=l.option_text_raw)
  WHERE l.seller_id=p_seller AND l.id=p_listing
$$;
REVOKE ALL ON FUNCTION public.so_listing_line(uuid,uuid) FROM PUBLIC;

-- 이 transaction이 바꾸기 전에 줄이 연결됐던 상품. 이름이 바뀐 행이 섞인 줄은 둘 이상일 수 있다. 앱이 적은 퇴역 시각이 이르면, 새로 연결한 저장에서는 가장 나중에 퇴역한 것을 본다.
CREATE FUNCTION public.so_line_was(p_seller uuid,p_rows uuid[]) RETURNS uuid[]
 LANGUAGE sql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
 SELECT coalesce((SELECT array_agg(DISTINCT m.sale_option_id) FROM public.mapping_rules m WHERE m.seller_id=p_seller AND m.listing_id=ANY(p_rows) AND m.retired_at>=transaction_timestamp()),
  (SELECT ARRAY[m.sale_option_id] FROM public.mapping_rules m WHERE m.seller_id=p_seller AND m.listing_id=ANY(p_rows) AND m.retired_at IS NOT NULL
    AND EXISTS(SELECT 1 FROM public.mapping_rules n WHERE n.seller_id=p_seller AND n.listing_id=ANY(p_rows) AND n.retired_at IS NULL AND n.created_at>=transaction_timestamp())
   ORDER BY m.retired_at DESC,m.revision DESC,m.created_at DESC LIMIT 1))
$$;
REVOKE ALL ON FUNCTION public.so_line_was(uuid,uuid[]) FROM PUBLIC;

-- 이 transaction이 줄을 해제했거나 다른 상품에 연결했는지. 같은 상품으로 확인하거나 배수만 고친 것은 들지 않는다(R475).
CREATE FUNCTION public.so_line_turned(p_seller uuid,p_rows uuid[]) RETURNS boolean
 LANGUAGE plpgsql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE names text[]; BEGIN
 SELECT array_agg(e.transition_id) INTO names FROM public.state_events e WHERE e.seller_id=p_seller AND e.listing_id=ANY(p_rows) AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-MAP-06','TRN-MAP-07','TRN-MAP-08','TRN-MAP-09');
 IF names IS NULL THEN RETURN false; END IF;
 IF names && ARRAY['TRN-MAP-07','TRN-MAP-09'] THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM unnest(public.so_line_was(p_seller,p_rows)) w
  WHERE NOT EXISTS(SELECT 1 FROM public.mapping_rules m WHERE m.seller_id=p_seller AND m.listing_id=ANY(p_rows) AND m.retired_at IS NULL AND m.sale_option_id=w));
END $$;
REVOKE ALL ON FUNCTION public.so_line_turned(uuid,uuid[]) FROM PUBLIC;

-- 지금 연결의 상품이 아닌 것으로 나갈 보내지 않은 주문이 줄에 남았는지. p_item이 있으면 그 주문 하나만 본다. 어느 주문이 남은 것인지는 여기서만 정한다(§27.6.1).
-- 내 상품을 바로 고른 주문, 교환 재발송, 이미 나갔을 수 있는 주문, 출고할 목록이 된 자체 출고, 아직 품절인 주문은 두는 것이 맞다.
-- 줄과 상태로 후보를 먼저 고른 뒤 후보마다 나갔는지를 본다. 한 질의에 담으면 planner가 판매자의 기다리는 이행 모두에 비싼 함수를 먼저 부를 수 있다.
CREATE FUNCTION public.so_line_left_order(p_seller uuid,p_rows uuid[],p_item uuid) RETURNS boolean
 LANGUAGE plpgsql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE live uuid[]; o record; BEGIN
 SELECT coalesce(array_agg(m.sale_option_id),'{}') INTO live FROM public.mapping_rules m WHERE m.seller_id=p_seller AND m.listing_id=ANY(p_rows) AND m.retired_at IS NULL;
 -- 평범한 JOIN으로 되돌리지 않는다. 통계가 없는 표(복원 직후 등)에서 planner가 줄의 주문마다 판매자의 끝나지 않은 이행을 모두 다시 읽는다(§34.9). OFFSET 0이 이행을 주문 하나로 찾게 묶는다.
 FOR o IN SELECT i.id,f.id run FROM public.order_items i CROSS JOIN LATERAL (SELECT q.id FROM public.fulfillment_runs q WHERE q.seller_id=i.seller_id AND q.order_item_id=i.id AND q.kind='primary' AND q.ended_at IS NULL AND q.state IN ('발주대기','발주보류') OFFSET 0) f
   WHERE i.seller_id=p_seller AND i.listing_id=ANY(p_rows) AND (p_item IS NULL OR i.id=p_item) AND i.quantity_unit='listing' AND i.sale_option_id<>ALL(live) LOOP
  -- 연결이 바뀐 뒤 대체 공급처를 정해 돌아온 옛 상품의 주문(TRN-ORD-18)도 남은 것으로 본다(R507).
  -- 보내는 중인 주문은 두고 갈 수 없다.
  IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.order_item_id=o.id AND l.fulfillment_id=o.run AND l.ended_at IS NULL AND p.state IN ('전송전확인','전송중','사람확인대기','판매자발송대기','방확인대기')) THEN RETURN true; END IF;
  IF public.so_run_left_sent(p_seller,o.run) THEN CONTINUE; END IF;
  IF EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=p_seller AND l.order_item_id=o.id AND l.fulfillment_id=o.run AND l.ended_at IS NULL AND public.so_batch_maybe_sent(p_seller,l.batch_id,o.id,'infinity') AND NOT public.so_line_left_out(p_seller,l.id)) THEN CONTINUE; END IF;
  RETURN true;
 END LOOP;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.so_line_left_order(uuid,uuid[],uuid) FROM PUBLIC;

-- 줄의 사건이나 연결 규칙이 바뀐 때. 줄 전체를 본다.
CREATE FUNCTION public.so_listing_link_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE s uuid:=NEW.seller_id; x xid8:=pg_current_xact_id(); rows uuid[]; r record; live public.mapping_rules; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  IF NOT EXISTS(SELECT 1 FROM public.sales_listings l WHERE l.seller_id=s AND l.id=NEW.listing_id AND l.version>=NEW.aggregate_version) THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
  IF NEW.transition_id<>'TRN-MAP-06' AND NEW.actor_type<>'owner' THEN RAISE EXCEPTION '상품 연결을 바꾸거나 해제하는 것은 판매자만 가능' USING ERRCODE='23514'; END IF;
 END IF;
 -- 검사를 먼저 당긴 뒤 적용을 되돌리는 길도 막으려고, 줄에 걸린 이 transaction의 사건을 모두 다시 본다. 주문을 되돌리는 길은 so_left_order_guard가 막는다.
 SELECT array_agg(l.id) INTO rows FROM public.so_listing_line(s,NEW.listing_id) l;
 SELECT * INTO live FROM public.mapping_rules m WHERE m.seller_id=s AND m.listing_id=ANY(rows) AND m.retired_at IS NULL ORDER BY m.created_at DESC LIMIT 1;
 FOR r IN SELECT DISTINCT l.id,l.mapping_state,e.transition_id t FROM public.state_events e JOIN public.sales_listings l ON l.seller_id=e.seller_id AND l.id=e.listing_id
   WHERE e.seller_id=s AND e.listing_id=ANY(rows) AND e.transaction_id=x AND e.transition_id IN ('TRN-MAP-07','TRN-MAP-08','TRN-MAP-09') LOOP
  IF r.t='TRN-MAP-09' AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.listing_id=ANY(rows) AND e.transaction_id=x AND e.transition_id='TRN-MAP-07') THEN
   RAISE EXCEPTION '재확인필요만 있는 줄은 해제할 수 없음' USING ERRCODE='23514'; END IF;
  IF r.mapping_state='발견됨' THEN
   IF live.id IS NOT NULL OR EXISTS(SELECT 1 FROM public.sales_listings l WHERE l.seller_id=s AND l.id=ANY(rows) AND l.retired_at IS NULL AND l.mapping_state IN ('연결됨','재확인필요')) THEN
    RAISE EXCEPTION '해제는 줄 전체의 연결을 함께 풀어야 함' USING ERRCODE='23514'; END IF;
  ELSIF r.t='TRN-MAP-08' THEN
   IF (live.created_at>=transaction_timestamp()) IS NOT TRUE THEN RAISE EXCEPTION '연결을 바꾸려면 새 연결이 함께 필요' USING ERRCODE='23514'; END IF;
   -- 판매처의 옵션 글이 바뀌어 두 줄이 하나로 모이면 옵션 글이 다른 산 연결이 둘일 수 있다. 바꿀 때 하나로 맞춘다.
   IF EXISTS(SELECT 1 FROM public.mapping_rules m WHERE m.seller_id=s AND m.listing_id=ANY(rows) AND m.retired_at IS NULL AND m.id<>live.id) THEN RAISE EXCEPTION '연결을 바꾼 줄의 연결은 하나여야 함' USING ERRCODE='23514'; END IF;
   -- 재확인필요가 섞인 줄은 확인(TRN-MAP-06)을 겸하므로 배수만 고칠 수 있다.
   IF live.sale_option_id=ALL(public.so_line_was(s,rows)) AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.listing_id=ANY(rows) AND e.transaction_id=x AND e.transition_id='TRN-MAP-06') THEN
    RAISE EXCEPTION '수량 배수만 바꾸려면 해제하고 다시 연결' USING ERRCODE='23514'; END IF;
  END IF;
 END LOOP;
 IF public.so_line_turned(s,rows) AND public.so_line_left_order(s,rows,NULL) THEN RAISE EXCEPTION '연결을 바꾸거나 해제한 줄에 옛 연결을 따르는 보내지 않은 주문이 남음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_listing_link_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER listing_link_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-MAP-06','TRN-MAP-07','TRN-MAP-08','TRN-MAP-09')) EXECUTE FUNCTION public.so_listing_link_guard();
CREATE CONSTRAINT TRIGGER listing_link_rule AFTER INSERT OR UPDATE ON public.mapping_rules DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_listing_link_guard();

-- 주문의 연결이 바뀌거나 주문이 발주대기·발주보류로 온 때. 그 주문 하나만 본다. 줄 전체를 다시 보면 옮긴 주문 수의 곱으로 느려진다.
CREATE FUNCTION public.so_left_order_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE s uuid:=NEW.seller_id; item uuid; o public.order_items; rows uuid[]; BEGIN
 IF TG_TABLE_NAME='order_items' THEN item:=NEW.id; ELSE SELECT f.order_item_id INTO item FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id; END IF;
 SELECT * INTO o FROM public.order_items i WHERE i.seller_id=s AND i.id=item;
 -- 연결을 비웠거나 지금 연결을 따르는 주문은 줄을 찾을 것도 없다. 옮기거나 푸는 주문은 모두 여기서 끝난다.
 IF o.listing_id IS NULL OR o.sale_option_id IS NULL OR EXISTS(SELECT 1 FROM public.mapping_rules m WHERE m.seller_id=s AND m.listing_id=o.listing_id AND m.sale_option_id=o.sale_option_id AND m.retired_at IS NULL) THEN RETURN NULL; END IF;
 SELECT array_agg(l.id) INTO rows FROM public.so_listing_line(s,o.listing_id) l;
 IF public.so_line_turned(s,rows) AND public.so_line_left_order(s,rows,item) THEN RAISE EXCEPTION '연결을 바꾸거나 해제한 줄에 옛 연결을 따르는 보내지 않은 주문이 남음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_left_order_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER listing_link_item AFTER UPDATE ON public.order_items DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.sale_option_id IS DISTINCT FROM NEW.sale_option_id OR OLD.listing_id IS DISTINCT FROM NEW.listing_id) EXECUTE FUNCTION public.so_left_order_guard();
CREATE CONSTRAINT TRIGGER listing_link_order AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-ORD-01','TRN-ORD-03','TRN-ORD-04','TRN-ORD-18','TRN-ORD-48')) EXECUTE FUNCTION public.so_left_order_guard();

-- 이 이행으로 공급처가 물건을 보냈을 수 있는지. 마지막 답이 품절이나 출고 중지면 그 뒤에 다시 나간 것만 본다.
CREATE FUNCTION public.so_supplier_may_have_shipped(p_seller uuid,p_run uuid) RETURNS boolean
 LANGUAGE plpgsql STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE last public.state_events; BEGIN
 -- 판매자가 "공급처가 보낸 것이 아니에요"를 눌렀다(TRN-ORD-60·62). 두 전이는 T277-242가 등록한다.
 IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id IN ('TRN-ORD-60','TRN-ORD-62')) THEN RETURN false; END IF;
 SELECT * INTO last FROM public.state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run
  AND e.to_state IN ('발주전송됨','공급사확인','공급사불가','출고중지요청','출고중지됨','송장수령','송장오류','송장반영중','반영확인필요') ORDER BY e.aggregate_version DESC LIMIT 1;
 IF last.to_state NOT IN ('공급사불가','출고중지됨') THEN RETURN true; END IF;
 IF (last.id IS NULL OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=p_seller AND e.fulfillment_id=p_run AND e.transition_id='TRN-ORD-18' AND e.aggregate_version>last.aggregate_version))
  AND public.so_run_left_sent(p_seller,p_run) THEN RETURN true; END IF;
 RETURN EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NULL AND (last.id IS NULL OR l.created_at>last.recorded_at)
  AND public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,'infinity') AND NOT public.so_line_left_out(p_seller,l.id));
END $$;
REVOKE ALL ON FUNCTION public.so_supplier_may_have_shipped(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION public.so_unsent_return_guard() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
 AS $$
DECLARE s uuid:=NEW.seller_id; c public.claims; r public.fulfillment_runs; own boolean; BEGIN
 SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=NEW.claim_id;
 IF (c.version>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 IF NEW.actor_type<>'system' THEN RAISE EXCEPTION '공급처가 보내지 않은 주문의 반품과 교환은 시스템이 판단' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=c.order_item_id FOR UPDATE;
 SELECT * INTO r FROM public.fulfillment_runs q WHERE q.seller_id=s AND q.order_item_id=c.order_item_id ORDER BY q.ended_at DESC NULLS FIRST,q.created_at DESC,q.id LIMIT 1;
 -- 자체 출고는 발주한 적이 없어도 판매자가 스스로 확인하는 지금의 흐름을 따른다. 나간 차수가 있으면 그 차수의 구분, 없으면 지금 공급처로 가른다.
 own:=coalesce((SELECT p.channel_snapshot='self' FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=s AND l.fulfillment_id=r.id
    AND (l.ended_at IS NULL OR public.so_batch_maybe_sent(s,l.batch_id,l.order_item_id,'infinity')) ORDER BY l.created_at DESC,l.id LIMIT 1),
  (SELECT u.kind='self' FROM public.suppliers u WHERE u.seller_id=s AND u.id=coalesce(r.supplier_id,(SELECT coalesce(o.supplier_override_id,p.default_supplier_id) FROM public.order_items i JOIN public.sale_options o ON o.seller_id=i.seller_id AND o.id=i.sale_option_id JOIN public.products p ON p.seller_id=o.seller_id AND p.id=o.product_id WHERE i.seller_id=s AND i.id=c.order_item_id))),false);
 IF own THEN RAISE EXCEPTION '자체 출고 주문의 반품과 교환은 판매자가 스스로 확인' USING ERRCODE='23514'; END IF;
 -- 재발송하지 않고 끝난 재발송(TRN-ORD-42)이 마지막이면 구매자가 든 물건이 누구의 것인지 이행만으로 알 수 없다. 서버가 가른다.
 IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=r.id AND e.transition_id='TRN-ORD-42') THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs q WHERE q.seller_id=s AND q.order_item_id=c.order_item_id AND public.so_supplier_may_have_shipped(s,q.id)) THEN
  RAISE EXCEPTION '공급처가 보냈을 수 있는 주문의 반품과 교환은 공급처의 확인이 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_unsent_return_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER unsent_return_event AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id='TRN-RET-27') EXECUTE FUNCTION public.so_unsent_return_guard();

-- 이미 있는 자료를 고치지 않으므로 위의 검사는 앞으로 저장하는 사건부터 본다.

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

LOCK TABLE public.sales_listings,public.mapping_rules,public.order_items,public.fulfillment_runs,public.claims,public.state_events IN SHARE ROW EXCLUSIVE MODE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.state_events WHERE transition_id IN ('TRN-MAP-08','TRN-MAP-09','TRN-ORD-48','TRN-RET-27')) THEN
  RAISE EXCEPTION '연결 변경·섞인 줄 해제·취소가 열린 연결·보내지 않은 주문의 반품이 저장되어 되돌릴 수 없음' USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER unsent_return_event ON public.state_events;
DROP TRIGGER listing_link_order ON public.state_events;
DROP TRIGGER listing_link_item ON public.order_items;
DROP TRIGGER listing_link_rule ON public.mapping_rules;
DROP TRIGGER listing_link_event ON public.state_events;
DROP TRIGGER order_link_item ON public.order_items;
DROP TRIGGER order_link_claim ON public.claims;
DROP TRIGGER order_link_event ON public.state_events;
DROP FUNCTION public.so_unsent_return_guard();
DROP FUNCTION public.so_supplier_may_have_shipped(uuid,uuid);
DROP FUNCTION public.so_left_order_guard();
DROP FUNCTION public.so_listing_link_guard();
DROP FUNCTION public.so_line_left_order(uuid,uuid[],uuid);
DROP FUNCTION public.so_line_turned(uuid,uuid[]);
DROP FUNCTION public.so_line_was(uuid,uuid[]);
DROP FUNCTION public.so_listing_line(uuid,uuid);
DROP FUNCTION public.so_order_link_guard();
DROP FUNCTION public.so_order_came_back(uuid,uuid);
DROP FUNCTION public.so_order_linked(uuid,uuid);

CREATE OR REPLACE FUNCTION public.so_replacement_cancel_end_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE
 s uuid:=NEW.seller_id;
 t text:=NEW.transition_id;
 x xid8:=NEW.transaction_id;
 closing text[]:=ARRAY['TRN-CAN-01','TRN-CAN-09','TRN-CAN-21','TRN-CAN-29','TRN-CAN-40','TRN-CAN-45','TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 return_to_sender text[]:=ARRAY['TRN-CAN-48','TRN-CAN-49','TRN-CAN-50','TRN-CAN-51'];
 stops text[]:=ARRAY['TRN-ORD-07','TRN-ORD-19','TRN-ORD-28','TRN-ORD-34'];
 r public.fulfillment_runs;
 c public.claims;
 e public.state_events;
 o public.state_events;
 k public.state_events;
 stock_exit xid8;
 prior text;
 connected_delivery boolean;
 had_arrival boolean;
BEGIN
 IF NEW.domain='cancel' THEN
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=NEW.claim_id;
  IF c.cancel_replacement_run_id IS NULL THEN
   IF t=ANY(return_to_sender) THEN
    RAISE EXCEPTION '취소 완료 원천이 되는 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_identity';
   END IF;
   IF t='TRN-CAN-45' THEN
    SELECT * INTO r FROM public.so_original_run(s,c.order_item_id);
    SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
     AND v.transaction_id=x AND v.transition_id='TRN-ORD-28' AND v.occurred_at=NEW.occurred_at;
    IF NEW.actor_type<>'owner' OR c.origin<>'channel' OR public.so_cancel_used_connected_delivery(s,r.id)
     OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,NEW.aggregate_version,o.aggregate_version) THEN
     RAISE EXCEPTION '직접 전한 일반 발주의 취소 완료에는 해당 이행의 출고 중지 회신과 종결 필요'
      USING ERRCODE='23514',CONSTRAINT='cancel_manual_stop_basis';
    END IF;
   END IF;
   RETURN NULL;
  END IF;
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=c.cancel_replacement_run_id;
 ELSIF NEW.domain='fulfillment' THEN
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=NEW.fulfillment_id;
  IF r.kind IS DISTINCT FROM 'replacement' THEN RETURN NULL; END IF;
 ELSE
  SELECT * INTO r FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.replacement_claim_id=NEW.claim_id
   ORDER BY f.created_at DESC,f.id DESC LIMIT 1;
  IF r.id IS NULL THEN
   RAISE EXCEPTION '취소로 닫을 교환의 재발송 이행 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
 END IF;

 PERFORM 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=r.order_item_id FOR UPDATE;
 IF t='TRN-ORD-42' THEN
  IF EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
    AND q.cancel_replacement_run_id=r.id AND q.closed_at IS NULL
    AND q.replacement_cancel_confirmed_at<=NEW.recorded_at) THEN
   RAISE EXCEPTION '취소 완료를 먼저 읽은 품절 재발송은 취소와 교환을 함께 닫아야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  RETURN NULL;
 END IF;
 IF t='TRN-CAN-42' THEN
  IF r.stopped_at IS NULL AND r.state NOT IN ('송장수령','송장오류','송장반영중','반영확인필요','발송처리완료','수취인가림') THEN
   RAISE EXCEPTION '송장을 받기 전의 취소는 교환 재발송의 이행으로 판단' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.domain='cancel' AND NOT (t=ANY(closing)) THEN
  IF t='TRN-CAN-02' AND r.state<>'발주보류'
   AND NOT public.so_event_beside(s,NULL,r.id,ARRAY['TRN-ORD-07']) THEN
   RAISE EXCEPTION '보내기 전 재발송의 취소에는 발주보류 필요'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF NEW.to_state IN ('고객철회됨','취소거부됨') AND r.state='발주보류'
   AND EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.id=r.replacement_claim_id
       AND q.return_state='재발송대기' AND q.exchange_outcome IS NULL)
   AND NOT EXISTS(SELECT 1 FROM public.claims q WHERE q.seller_id=s AND q.order_item_id=r.order_item_id
       AND q.id NOT IN (c.id,r.replacement_claim_id) AND q.closed_at IS NULL) THEN
   RAISE EXCEPTION '취소가 철회·거부된 재발송의 발주보류를 함께 해제해야 함'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_resume';
  END IF;
  RETURN NULL;
 END IF;

 IF NEW.domain='cancel' THEN
  e:=NEW;
 ELSE
  SELECT ce.* INTO e FROM public.claims q JOIN public.state_events ce ON ce.seller_id=q.seller_id AND ce.claim_id=q.id
  WHERE q.seller_id=s AND q.order_item_id=r.order_item_id AND q.cancel_replacement_run_id=r.id
   AND ce.transaction_id=x AND ce.occurred_at=NEW.occurred_at AND ce.transition_id=ANY(closing);
  SELECT * INTO c FROM public.claims q WHERE q.seller_id=s AND q.id=e.claim_id;
 END IF;
 IF e.id IS NULL OR c.replacement_cancel_confirmed_at IS NULL OR c.origin<>'channel'
   OR c.replacement_cancel_confirmed_at>e.recorded_at THEN
  RAISE EXCEPTION '같은 취소 회차가 판매처에서 완료된 관측 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_confirmation';
 END IF;

 stock_exit:=public.so_replacement_cancel_stock_exit(s,c.id,r.id);
 SELECT v.transition_id INTO prior FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=c.id
  AND v.aggregate_version<e.aggregate_version ORDER BY v.aggregate_version DESC LIMIT 1;

 IF stock_exit IS NOT NULL AND stock_exit<>x AND prior='TRN-CAN-39' AND e.transition_id IN ('TRN-CAN-09','TRN-CAN-49') THEN
  -- 교환 결과에 따른 종결과 그 뒤 취소 완료를 가른다. 이미 끝난 두 축은 다시 쓰지 않는다.
  NULL;
 ELSE
  SELECT * INTO o FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=ANY(stops);
  SELECT * INTO k FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id AND v.transaction_id=x
   AND v.occurred_at=e.occurred_at AND v.transition_id=CASE o.transition_id WHEN 'TRN-ORD-19' THEN 'TRN-RET-05' ELSE 'TRN-RET-28' END;
  IF o.id IS NULL OR k.id IS NULL OR r.stopped_at IS DISTINCT FROM o.occurred_at THEN
   RAISE EXCEPTION '취소·교환·재발송 종결을 같은 시각의 한 transaction에 저장'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_triplet';
  END IF;
  IF (CASE e.transition_id
    WHEN 'TRN-CAN-01' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-34')
    WHEN 'TRN-CAN-40' THEN o.transition_id='TRN-ORD-19'
    WHEN 'TRN-CAN-48' THEN o.transition_id IN ('TRN-ORD-07','TRN-ORD-19','TRN-ORD-34')
    WHEN 'TRN-CAN-21' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-45' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-29' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-50' THEN o.transition_id='TRN-ORD-28'
    WHEN 'TRN-CAN-51' THEN o.transition_id='TRN-ORD-28'
    ELSE CASE prior WHEN 'TRN-CAN-39' THEN o.transition_id='TRN-ORD-19'
     WHEN 'TRN-CAN-02' THEN o.transition_id='TRN-ORD-07'
     ELSE prior IN ('TRN-CAN-04','TRN-CAN-07','TRN-CAN-25') AND o.transition_id='TRN-ORD-28' END
   END) IS NOT TRUE THEN
   RAISE EXCEPTION '재발송이 멈춘 근거와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF e.transition_id IN ('TRN-CAN-21','TRN-CAN-45','TRN-CAN-50') THEN
   connected_delivery:=public.so_cancel_used_connected_delivery(s,r.id);
  END IF;
  IF (e.transition_id='TRN-CAN-45' AND (e.actor_type<>'owner' OR connected_delivery
         OR NOT public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version)))
    OR (e.transition_id='TRN-CAN-21' AND (prior IS NULL OR prior NOT IN ('TRN-CAN-03','TRN-CAN-20') OR NOT connected_delivery))
    OR (e.transition_id='TRN-CAN-50' AND (CASE WHEN connected_delivery THEN prior IN ('TRN-CAN-03','TRN-CAN-20')
        ELSE e.actor_type='owner' AND public.so_cancel_manual_stop_reply(s,c.id,r.id,e.aggregate_version,o.aggregate_version) END) IS NOT TRUE) THEN
   RAISE EXCEPTION '재발송 출고 중지 확인 경로와 취소 완료 전이가 맞지 않음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF o.transition_id='TRN-ORD-19' AND NOT EXISTS(
   SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
    AND v.transition_id='TRN-RET-08' AND v.aggregate_version<k.aggregate_version
  ) THEN
   RAISE EXCEPTION '품절 취소는 교환이 품절로 판매처처리대기에 돌아온 뒤 가능'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
  END IF;
  IF EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.fulfillment_id=r.id
    AND v.aggregate_version<o.aggregate_version AND v.to_state='송장수령') THEN
   RAISE EXCEPTION '송장을 이미 받은 재발송은 취소와 함께 미전송으로 끝낼 수 없음'
    USING ERRCODE='23514',CONSTRAINT='replacement_cancel_before_tracking';
  END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.so_original_run(s,r.order_item_id) f WHERE f.dispatched_confirmed_at IS NOT NULL) THEN
  RAISE EXCEPTION '재발송 취소 완료의 원 상품 출고 기록 필요' USING ERRCODE='23514',CONSTRAINT='replacement_cancel_stop_basis';
 END IF;
 SELECT EXISTS(SELECT 1 FROM public.state_events v WHERE v.seller_id=s AND v.claim_id=r.replacement_claim_id
   AND v.transition_id IN ('TRN-RET-02','TRN-RET-03','TRN-RET-19','TRN-RET-20')
   AND v.recorded_at<=c.replacement_cancel_confirmed_at) INTO had_arrival;
 IF had_arrival=(e.transition_id=ANY(return_to_sender)) THEN
  RAISE EXCEPTION '같은 교환 회차의 원 상품 도착·검수 여부와 취소 완료 전이가 맞지 않음'
   USING ERRCODE='23514',CONSTRAINT='replacement_cancel_recovery_evidence';
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_unmatched_cancel_event() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
 IF f.kind='replacement' THEN
  -- 이 경우 원 상품은 이미 출고됐다. 재발송 직전 상태와 세 전이는 별도 검사한다.
  IF NEW.actor_type<>'system' THEN
   RAISE EXCEPTION '매칭 전 재발송의 취소 완료는 시스템 전이' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
 END IF;
 IF NEW.actor_type<>'system' OR f.id IS NULL OR f.ended_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: system/현재 유효 run/동일 transaction CAN01 필요' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM claims c JOIN state_events ce ON ce.seller_id=c.seller_id AND ce.claim_id=c.id
  WHERE c.seller_id=NEW.seller_id AND c.order_item_id=f.order_item_id AND c.kind='cancel' AND c.origin='channel'
   AND c.cancel_state='취소완료' AND ce.transition_id='TRN-CAN-01' AND ce.actor_type='system'
   AND ce.transaction_id=NEW.transaction_id AND ce.occurred_at=NEW.occurred_at
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: CAN01/ORD34 원 시각 불일치' USING ERRCODE='23514';
 END IF;
 IF EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.to_state IN ('발주전송됨','발송처리완료')
 ) OR EXISTS(
  -- 자체 출고는 발주전송됨과 전달 시각이 없다. 출고할 목록에 오른 사건이 전송 이력을 대신한다.
  SELECT 1 FROM fulfillment_runs h JOIN state_events e ON e.seller_id=h.seller_id AND e.fulfillment_id=h.id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-ORD-37'
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN state_events e ON e.seller_id=l.seller_id AND e.batch_id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND e.transition_id='TRN-PO-30'
   -- 목록이 될 때 이미 끝났거나 제외한 줄은 나간 적이 없다. 목록이 된 뒤에 끝난 줄은 나간 것으로 본다.
   AND public.so_self_line_kept(l.seller_id,l.id)
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h JOIN po_lines l ON l.seller_id=h.seller_id AND l.fulfillment_id=h.id
   JOIN purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND p.delivered_at IS NOT NULL
 ) OR EXISTS(
  SELECT 1 FROM fulfillment_runs h
  WHERE h.seller_id=NEW.seller_id AND h.order_item_id=f.order_item_id AND h.dispatched_confirmed_at IS NOT NULL
 ) THEN
  RAISE EXCEPTION 'so_unmatched_cancel_event: 동일 상품주문 전체 run 전송/전달/발송 이력 금지' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_transition_rules() RETURNS TABLE(transition_id text, domain text, from_state text, to_state text, target_table text, state_column text, event_column text)
    LANGUAGE sql IMMUTABLE
    AS $$ VALUES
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
