-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 표를 앱이 쓰는 순서로 먼저 모두 잠근다. 아래에서 하나씩 잠그면 순서가 거꾸로라 저장과 교착이 날 수 있다.
LOCK TABLE public.purchase_orders,public.po_lines,public.po_assignments,public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.state_events IN ACCESS EXCLUSIVE MODE;

-- T277-206: 상품의 공급처나 연결을 바꿔 보내지 않은 주문을 옮길 때의 저장. 의미는 DB.md §27.6·§23.6·§23.7.
-- 함수 본문은 직전 판(20261225010000)에서 시작해 필요한 곳만 고쳤다.
-- 1. 전이. 46·47은 상태가 그대로이고 판만 하나 오른다. 42는 41처럼 예정 시각을 비운다.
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

-- 2. 옮긴 기록. 옛·새 공급처와 상품·옵션을 ID와 그때의 이름으로 사건에 남긴다. 이름은 나중에 바뀌거나 보관될 수 있어 사건에 함께 굳힌다.
CREATE FUNCTION public.so_switch_snapshot_valid(p_reason text, j jsonb) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT coalesce(p_reason IN ('supplier_changed','mapping_changed') AND jsonb_typeof(j)='object' AND j ?& ARRAY['from','to'] AND j-'from'-'to'='{}'::jsonb
  -- 두 쪽의 열이 같고 정한 열뿐이다. 이름 없는 ID나 ID 없는 이름은 두지 않는다.
  AND (SELECT bool_and(jsonb_typeof(x)='object' AND x ?& k AND x-k='{}'::jsonb
     AND (SELECT bool_and(CASE WHEN x->i='null'::jsonb THEN i='supplier_id' AND x->n='null'::jsonb
        ELSE jsonb_typeof(x->i)='string' AND x->>i ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' AND jsonb_typeof(x->n)='string' AND x->>n<>'' END)
       FROM (VALUES ('supplier_id','supplier_name'),('product_id','product_name'),('option_id','option_name')) c(i,n) WHERE i=ANY(k)))
    FROM (VALUES (j->'from'),(j->'to')) v(x),
     (SELECT CASE p_reason WHEN 'supplier_changed' THEN ARRAY['supplier_id','supplier_name'] ELSE ARRAY['supplier_id','supplier_name','product_id','product_name','option_id','option_name'] END) w(k))
  AND CASE p_reason WHEN 'supplier_changed' THEN j->'to'->>'supplier_id' IS NOT NULL AND j->'from'->'supplier_id'<>j->'to'->'supplier_id' ELSE j->'from'->'option_id'<>j->'to'->'option_id' END,false)
$$;
REVOKE ALL ON FUNCTION public.so_switch_snapshot_valid(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_switch_snapshot_valid(text,jsonb) TO sellerorder_app,sellerorder_auth,sellerorder_cleanup,sellerorder_connector,sellerorder_delivery;
ALTER TABLE public.state_events ADD COLUMN switch_snapshot jsonb,
 ADD CONSTRAINT state_events_switch_snapshot CHECK (CASE WHEN transition_id IN ('TRN-ORD-46','TRN-ORD-47') THEN actor_type='owner' AND public.so_switch_snapshot_valid(reason_code,switch_snapshot) ELSE switch_snapshot IS NULL END) NOT VALID,
 ADD CONSTRAINT state_events_switch_closed CHECK (transition_id<>'TRN-PO-42' OR (actor_type='owner' AND reason_code IS NOT NULL AND reason_code IN ('supplier_changed','mapping_changed','mapping_required'))) NOT VALID;

-- 3. 이행의 공급처. 새 이행을 만들지 않고 덮어쓴다. trigger마다 자기 행의 앞뒤 값을 보므로 한 transaction에서 두 번 바꾸면 사건도 둘이다.
CREATE FUNCTION public.so_run_supplier_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE changed boolean:=NEW.supplier_id IS DISTINCT FROM OLD.supplier_id; e public.state_events; BEGIN
 -- 신규와 매칭필요에서 공급처가 정해지는 것은 지금 사건 그대로다. 그 상태에서 이미 나갔을 수 있는 줄이 있으면 정하지 않는다.
 IF OLD.state IN ('신규','매칭필요') THEN
  IF changed AND public.so_run_left_sent(NEW.seller_id,NEW.id) THEN RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 SELECT * INTO e FROM public.state_events x WHERE x.seller_id=NEW.seller_id AND x.fulfillment_id=NEW.id AND x.aggregate_version=NEW.version AND x.transaction_id=pg_current_xact_id()
  AND NEW.version>OLD.version AND x.transition_id IN ('TRN-ORD-46','TRN-ORD-47');
 IF FOUND THEN
  IF (e.switch_snapshot#>>'{from,supplier_id}',e.switch_snapshot#>>'{to,supplier_id}') IS DISTINCT FROM (OLD.supplier_id::text,NEW.supplier_id::text) THEN
   RAISE EXCEPTION '옮긴 기록의 공급처가 이행의 변경과 다름' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF NOT changed THEN RETURN NULL; END IF;
 -- 대체 공급처(TRN-ORD-18)는 같은 transaction의 그 사건이면 된다. 품절로 돌아온 뒤 옛 공급처로 다시 나갔을 수 있는 줄이 있으면 안 된다.
 IF EXISTS(SELECT 1 FROM public.state_events x WHERE x.seller_id=NEW.seller_id AND x.fulfillment_id=NEW.id AND x.transaction_id=pg_current_xact_id()
   AND (x.transition_id='TRN-ORD-18' AND (x.aggregate_version=NEW.version OR OLD.state='공급사불가' AND x.aggregate_version>NEW.version)
    -- 상품 연결을 풀면 어느 공급처인지 모르게 된다.
    OR x.transition_id IN ('TRN-ORD-35','TRN-ORD-36') AND NEW.supplier_id IS NULL AND x.aggregate_version=NEW.version)) THEN
  IF OLD.state='공급사불가' AND public.so_run_left_sent(NEW.seller_id,NEW.id) THEN RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL; END IF;
 IF OLD.state IN ('발주대기','발주보류') THEN RAISE EXCEPTION '보내지 않은 주문의 공급처는 옮긴 기록(TRN-ORD-46·47)과 함께만 바꿈' USING ERRCODE='23514'; END IF;
 RAISE EXCEPTION '이미 보낸 이행의 공급처는 바꿀 수 없음' USING ERRCODE='23514';
END $$;
REVOKE ALL ON FUNCTION public.so_run_supplier_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER run_supplier AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.supplier_id IS DISTINCT FROM OLD.supplier_id OR (NEW.version<>OLD.version AND NEW.state=OLD.state)) EXECUTE FUNCTION public.so_run_supplier_guard();

-- 끝나지 않은 줄은 이행의 공급처로 간다. 보내는 목록은 배정이 아니라 끝나지 않은 줄로 정하므로 배정이 없는 줄도 센다.
-- 줄과 이행 어느 쪽을 나중에 써도 보도록 세 표에 모두 건다. 세 표의 쓰기가 상품주문을 잠가 서로 기다린다.
CREATE FUNCTION public.so_switch_lines_stray(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 -- 남은 줄은 지금 배정된 줄 하나뿐이고, 아직 보내기를 시작하지 않은 차수에 있어야 한다.
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.fulfillment_id=p_run AND l.ended_at IS NULL
   AND (p.frozen_at IS NOT NULL OR p.state NOT IN ('차수열림','검토대기') OR NOT EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=l.seller_id AND a.line_id=l.id)));
END $$;
REVOKE ALL ON FUNCTION public.so_switch_lines_stray(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION public.so_line_supplier_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE run uuid; BEGIN
 IF TG_TABLE_NAME='fulfillment_runs' THEN run:=NEW.id; ELSE run:=NEW.fulfillment_id; END IF;
 IF EXISTS(SELECT 1 FROM public.po_lines l JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run AND l.ended_at IS NULL AND l.supplier_id IS DISTINCT FROM f.supplier_id) THEN
  RAISE EXCEPTION '끝나지 않은 발주 줄과 이행의 공급처가 다름' USING ERRCODE='23514'; END IF;
 -- 옮긴 기록을 먼저 검사한 뒤 줄을 더하는 길도 막는다.
 IF EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.fulfillment_id=run AND e.transaction_id=pg_current_xact_id() AND e.transition_id IN ('TRN-ORD-46','TRN-ORD-47')) AND public.so_switch_lines_stray(NEW.seller_id,run) THEN
  RAISE EXCEPTION '옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_line_supplier_guard() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER line_supplier AFTER UPDATE ON public.fulfillment_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.supplier_id IS DISTINCT FROM OLD.supplier_id) EXECUTE FUNCTION public.so_line_supplier_guard();
CREATE CONSTRAINT TRIGGER line_supplier AFTER INSERT ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.ended_at IS NULL) EXECUTE FUNCTION public.so_line_supplier_guard();
CREATE CONSTRAINT TRIGGER line_supplier_update AFTER UPDATE ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.ended_at IS NULL AND (NEW.supplier_id IS DISTINCT FROM OLD.supplier_id OR NEW.fulfillment_id IS DISTINCT FROM OLD.fulfillment_id)) EXECUTE FUNCTION public.so_line_supplier_guard();
CREATE CONSTRAINT TRIGGER line_supplier AFTER INSERT OR UPDATE ON public.po_assignments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.so_line_supplier_guard();

-- 4. 옮긴 기록과 연결 해제(35·36·46·47)가 있는 주문은 이미 나갔을 수 있는 차수에서 빠진 것이 아니어야 한다.
-- 까닭 없는 빼기, 재확인에서 빠지는 주문, 취소, TRN-ORD-18은 이 네 사건이 없어 여기서 보지 않는다.
-- 그때 차수가 이미 나갔을 수 있는가: 전달된 적 있음, 유효한 파일 판, 보내는 중이거나 보낸 상태(출고할 목록이 된 자체 출고 포함), 까닭을 모르는 전달실패.
CREATE FUNCTION public.so_batch_maybe_sent(p_seller uuid, p_batch uuid, p_item uuid, p_at timestamptz) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN coalesce((SELECT p.delivered_at<=p_at FROM public.purchase_orders p WHERE p.seller_id=p_seller AND p.id=p_batch),false)
  OR EXISTS(SELECT 1 FROM public.batch_handoff_files h WHERE h.seller_id=p_seller AND h.batch_id=p_batch AND (h.superseded_at IS NULL OR h.superseded_at>p_at)
   -- 이 주문을 뺀 새 판은 이 주문과 무관하다. 든 주문을 모르는 판은 든 것으로 본다. 끝난 시각은 앱이 적는 값이라 판을 받은 때와 견주지 않는다.
   AND (EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id AND m.order_item_id=p_item)
    OR NOT EXISTS(SELECT 1 FROM public.asset_order_items m WHERE m.seller_id=h.seller_id AND m.asset_id=h.asset_id)))
  OR coalesce((SELECT e.to_state NOT IN ('차수열림','전송전확인','검토대기','전달실패','취소됨') OR e.to_state IN ('전달실패','취소됨') AND (SELECT (k.transition_id='TRN-PO-07' AND k.reason_code IN ('manual_handoff','post_failed','link_inactive')) IS NOT TRUE FROM public.state_events k
     WHERE k.seller_id=p_seller AND k.batch_id=p_batch AND k.to_state='전달실패' AND k.from_state<>'전달실패' AND k.recorded_at<=p_at ORDER BY k.aggregate_version DESC LIMIT 1)
    FROM public.state_events e WHERE e.seller_id=p_seller AND e.batch_id=p_batch AND e.recorded_at<=p_at ORDER BY e.aggregate_version DESC LIMIT 1),false);
END $$;
REVOKE ALL ON FUNCTION public.so_batch_maybe_sent(uuid,uuid,uuid,timestamptz) FROM PUBLIC;
-- 이 이행의 끝난 줄 가운데 이미 나갔을 수 있는 차수에서 빠진 것이 있는가.
CREATE FUNCTION public.so_run_left_sent(p_seller uuid, p_run uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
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
      AND public.so_handoff_removed_by_cancel(p_seller,l.batch_id,l.order_item_id,l.created_at,o.transaction_id) AND NOT public.so_batch_maybe_sent(p_seller,l.batch_id,l.order_item_id,o.recorded_at))
    AND NOT public.so_line_left_out(p_seller,l.id));
END $$;
REVOKE ALL ON FUNCTION public.so_run_left_sent(uuid,uuid) FROM PUBLIC;
-- 서버가 옮길 주문을 가를 때 같은 검사로 묻는다. 참이면 그 주문은 옮기지 않고 둔다. 자기 판매자의 이행만 답한다.
CREATE FUNCTION public.so_order_left_sent(p_run uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ SELECT public.so_run_left_sent(public.so_seller_id(),p_run) $$;
REVOKE ALL ON FUNCTION public.so_order_left_sent(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.so_order_left_sent(uuid) TO sellerorder_app;
CREATE FUNCTION public.so_switch_leave_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid:=NEW.seller_id; run uuid:=NEW.fulfillment_id; x xid8:=pg_current_xact_id(); f public.fulfillment_runs; side jsonb; BEGIN
 IF TG_TABLE_NAME='po_lines' THEN
  -- 줄을 끝낸 쪽. 종료 시각은 앱이 적는 값이라 쓰지 않고, 이 transaction 앞의 차수와 지금의 차수를 함께 본다.
  IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.transaction_id=x AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')) THEN RETURN NULL; END IF;
  IF public.so_line_left_out(s,NEW.id) THEN RETURN NULL; END IF;
  IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id AND (p.state='전송전확인' OR public.so_batch_maybe_sent(s,p.id,NEW.order_item_id,'infinity')
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.batch_id=p.id AND e.transaction_id=x AND e.from_state IN ('전송전확인','전송중')))) THEN
   RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 SELECT * INTO f FROM public.fulfillment_runs WHERE seller_id=s AND id=run;
 IF (f.version>=NEW.aggregate_version) IS NOT TRUE THEN RAISE EXCEPTION '사건은 상태를 바꾼 뒤에 기록' USING ERRCODE='23514'; END IF;
 -- 앞선 transaction에서 이미 뺀 줄. 그때 나갔을 수 있는 차수였으면 공급처를 바꾸는 순간 두 곳에서 나간다.
 IF public.so_run_left_sent(s,run) THEN
  RAISE EXCEPTION '보내는 중이거나 파일을 받은 차수의 주문은 옮길 수 없음' USING ERRCODE='23514'; END IF;
 IF NEW.transition_id IN ('TRN-ORD-35','TRN-ORD-36') THEN
  IF f.version=NEW.aggregate_version AND (EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=s AND l.fulfillment_id=run AND l.ended_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.po_assignments a WHERE a.seller_id=s AND a.fulfillment_id=run)) THEN
   RAISE EXCEPTION '연결을 푼 주문은 차수에서 빼야 함' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF public.so_switch_lines_stray(s,run) THEN
  RAISE EXCEPTION '옮긴 주문은 아직 보내지 않은 차수 하나에만 남아야 함' USING ERRCODE='23514'; END IF;
 -- 적힌 ID가 이 판매자의 것이고 이름이 지금 이름인지 본다.
 FOR side IN SELECT v FROM (VALUES (NEW.switch_snapshot->'from'),(NEW.switch_snapshot->'to')) t(v) LOOP
  IF side->>'supplier_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers u WHERE u.seller_id=s AND u.id=(side->>'supplier_id')::uuid AND u.name=side->>'supplier_name')
   OR side ? 'option_id' AND NOT EXISTS(SELECT 1 FROM public.sale_options o JOIN public.products q ON q.seller_id=o.seller_id AND q.id=o.product_id
     WHERE o.seller_id=s AND o.id=(side->>'option_id')::uuid AND o.name=side->>'option_name' AND q.id=(side->>'product_id')::uuid AND q.name=side->>'product_name') THEN
   RAISE EXCEPTION '옮긴 기록의 공급처나 상품이 이 판매자의 지금 값과 다름' USING ERRCODE='23514'; END IF;
 END LOOP;
 -- 새 옵션은 상품주문이 가리키는 옵션이다. 한 transaction에서 다시 바꾸면 마지막 것만 견준다.
 IF NEW.reason_code='mapping_changed' AND NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=s AND e.fulfillment_id=run AND e.aggregate_version>NEW.aggregate_version AND e.transaction_id=x)
  AND NOT EXISTS(SELECT 1 FROM public.order_items i WHERE i.seller_id=s AND i.id=f.order_item_id AND i.sale_option_id=(NEW.switch_snapshot#>>'{to,option_id}')::uuid) THEN
  RAISE EXCEPTION '옮긴 기록의 새 옵션이 상품주문의 옵션과 다름' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.so_switch_leave_guard() FROM PUBLIC;
-- 확정하기 전에 제외되어 보내는 목록에 들지 않은 줄인가. 목록을 고정한 차수는 그 목록으로 본다.
CREATE FUNCTION public.so_line_left_out(p_seller uuid, p_line uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 RETURN EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=p_seller AND l.id=p_line
  AND CASE WHEN p.template_snapshot_id IS NOT NULL THEN NOT EXISTS(SELECT 1 FROM public.batch_template_line_snapshots t WHERE t.seller_id=l.seller_id AND t.snapshot_id=p.template_snapshot_id AND t.line_id=l.id)
   ELSE EXISTS(SELECT 1 FROM public.po_exclusions x WHERE x.seller_id=l.seller_id AND x.line_id=l.id AND (x.override_by IS NULL OR x.reason='양식 필수 칸 비어 있음')
    -- 보내기를 시작한 뒤나 옮기면서 적은 제외는 근거가 되지 않는다.
    AND x.created_at<coalesce((SELECT min(e.recorded_at) FROM public.state_events e WHERE e.seller_id=p.seller_id AND e.batch_id=p.id AND e.to_state IN ('전송중','확인완료')),transaction_timestamp())) END);
END $$;
REVOKE ALL ON FUNCTION public.so_line_left_out(uuid,uuid) FROM PUBLIC;
CREATE CONSTRAINT TRIGGER switch_leave AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (NEW.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47')) EXECUTE FUNCTION public.so_switch_leave_guard();
CREATE CONSTRAINT TRIGGER switch_leave AFTER UPDATE ON public.po_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
 WHEN (OLD.ended_at IS NULL AND NEW.ended_at IS NOT NULL) EXECUTE FUNCTION public.so_switch_leave_guard();

CREATE OR REPLACE FUNCTION public.so_line_end_time() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.ended_at>clock_timestamp() THEN RAISE EXCEPTION '발주 줄의 종료 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id AND p.delivered_at>=NEW.ended_at) THEN
  RAISE EXCEPTION '전달된 차수의 발주 줄은 전달보다 늦은 시각으로만 끝낼 수 있음' USING ERRCODE='23514'; END IF;
 -- 차수가 움직인 뒤에 끝내면서 움직이기 전에 끝났다고 적지 못한다. so_run_left_sent가 이것을 근거로 쓴다.
 IF NEW.ended_at<(SELECT min(e.occurred_at) FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.batch_id) THEN
  RAISE EXCEPTION '보내기를 시작한 차수의 발주 줄은 그보다 이른 시각으로 끝낼 수 없음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

-- 5. 차수를 닫는 전이. 42는 시각이 지나도 되고, 사유와 행위자는 위 CHECK가 본다.
CREATE OR REPLACE FUNCTION public.so_dispatch_slot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE at timestamptz:=clock_timestamp(); today date:=(at AT TIME ZONE 'Asia/Seoul')::date; b public.purchase_orders; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  -- 비운 뒤에 사건을 쓴다. 비움은 되돌릴 수 없으므로 여기서 본 것이 commit 때도 그대로다.
  IF b.slot_released IS NOT TRUE THEN RAISE EXCEPTION '일정이나 공급처를 바꿔 닫은 취소는 예정 시각을 비운 뒤에 기록' USING ERRCODE='23514'; END IF;
  -- 시각 조건은 일정 변경(41)에만 있다. 공급처나 상품 연결을 바꿔 빈 차수(42)는 시각이 지났어도 닫는다.
  IF NEW.transition_id='TRN-PO-41' AND b.scheduled_at<=at THEN RAISE EXCEPTION '발주 시각이 지난 차수는 일정 변경으로 취소하지 않음' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.slot_released OR NEW.advanced_from_at IS NOT NULL THEN RAISE EXCEPTION '새 차수의 예정 시각 표시 금지' USING ERRCODE='23514'; END IF;
  IF NOT isfinite(NEW.scheduled_at) THEN RAISE EXCEPTION '예정 시각은 유한한 시각' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.slot_released IS DISTINCT FROM OLD.slot_released AND NOT (NEW.slot_released AND OLD.state='차수열림' AND NEW.state='취소됨' AND OLD.frozen_at IS NULL AND NEW.scheduled_at=OLD.scheduled_at) THEN
  RAISE EXCEPTION '열린 차수를 취소할 때만 예정 시각을 비움' USING ERRCODE='23514'; END IF;
 IF NEW.advanced_from_at IS DISTINCT FROM OLD.advanced_from_at OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
  IF NOT (OLD.advanced_from_at IS NULL AND NEW.advanced_from_at IS NOT DISTINCT FROM OLD.scheduled_at AND OLD.state='차수열림' AND NEW.state='전송전확인' AND OLD.frozen_at IS NULL
   AND (OLD.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today AND NEW.scheduled_at<=at AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date=today) THEN
   RAISE EXCEPTION '예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 지금으로 바꿈' USING ERRCODE='23514'; END IF;
 END IF;
 IF OLD.state='차수열림' AND NEW.state='전송전확인' AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today THEN
  RAISE EXCEPTION '뒤 날짜의 발주는 지금 시각의 발주로 바꿔 보냄' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.so_slot_release_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.transition_id IN ('TRN-PO-41','TRN-PO-42')) THEN
  RAISE EXCEPTION '예정 시각을 비운 차수에 닫은 사건(TRN-PO-41·42) 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
DROP TRIGGER dispatch_slot ON public.state_events;
CREATE TRIGGER dispatch_slot AFTER INSERT ON public.state_events FOR EACH ROW WHEN (NEW.transition_id IN ('TRN-PO-41','TRN-PO-42')) EXECUTE FUNCTION public.so_dispatch_slot_guard();
-- 닫은 차수에 남은 줄과 배정이 없어야 한다. 34·35·36·42를 더한다. 15는 보류된 주문이 남을 수 있어 그대로 둔다.
DROP TRIGGER handoff_left_empty ON public.state_events;
CREATE CONSTRAINT TRIGGER handoff_left_empty AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.transition_id IN ('TRN-PO-05','TRN-PO-34','TRN-PO-35','TRN-PO-36','TRN-PO-38','TRN-PO-39','TRN-PO-41','TRN-PO-42')) EXECUTE FUNCTION public.so_closed_batch_guard();

-- 6. 지연 검사를 앞당기고 사건을 먼저 쓰는 길을 막는다. 고친 곳은 첫머리뿐이다.
CREATE OR REPLACE FUNCTION public.so_handoff_event_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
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

-- 7. "아직 안 전했어요" 뒤에 상품 연결을 바꾸거나 푼 주문은 새 파일에서 빠져도 된다.
CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)
     -- 상품 연결을 바꾸거나 풀어 뺀 주문이다. 공급처가 같고 아직 다른 차수에 들지 않았어도 근거가 된다.
     OR EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=l.seller_id AND e.fulfillment_id=l.fulfillment_id AND e.recorded_at>p_after AND e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47'))))
$$;

-- 8. 옛 trigger 이름이 적힌 주석. 동작은 그대로다.
CREATE OR REPLACE FUNCTION public.so_self_list_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; frozen timestamptz; into_state text; BEGIN
 -- 확정한 자체 출고 차수에서 무엇이 나갔는지는 제외 기록과 줄 종료 시각으로 읽는다. 뒤에 고치면 그 기록이 바뀐다.
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
  s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id];
 ELSIF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id];
 ELSE s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; END IF;
 -- 줄과 제외 기록이 차수보다 먼저 들어오면 어느 차수의 것인지 모르는 채 전이와 확정 검사를 지난다. FK는 commit 때에야 본다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '줄과 제외 기록을 넣을 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 END IF;
 -- 자체 출고만이 아니라 모든 차수에서 본다. 줄은 z_mutation_lock이 두 차수를 이미 잠가 확정·닫기와 서로 기다린다(DB.md §23.7).
 IF TG_TABLE_NAME='po_lines' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
  IF into_state='취소됨' THEN RAISE EXCEPTION '취소된 차수에 발주 줄을 넣을 수 없음' USING ERRCODE='23514'; END IF;
  -- 옮겨 갈 차수의 확정은 so_freeze_guard가 막는다. 여기서는 떠나는 차수를 본다.
  IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.frozen_at IS NOT NULL) THEN
   RAISE EXCEPTION '전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- 줄에서는 종료 시각만 본다. 확정한 차수에 줄을 넣는 것은 so_freeze_guard가 막는다.
 IF TG_TABLE_NAME='po_lines' THEN
  IF TG_OP='INSERT' THEN RETURN NULL; END IF;
  IF NEW.ended_at IS NOT DISTINCT FROM OLD.ended_at THEN RETURN NULL; END IF;
 END IF;
 -- 제외와 줄 종료도 앞서 도는 trigger(제외는 z_mutation_propagate, 줄은 z_mutation_lock)가 차수를 잠근 뒤에 본다. 발송 확정과 서로 기다린다.
 SELECT max(p.frozen_at) INTO frozen FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self';
 IF frozen IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='po_exclusions' THEN RAISE EXCEPTION '확정한 자체 출고 차수의 제외 기록 변경 금지' USING ERRCODE='23514'; END IF;
 IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION '확정한 자체 출고 차수의 끝난 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.ended_at<=frozen THEN RAISE EXCEPTION '확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_assignment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; runs uuid[]; into_state text; BEGIN
 IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id]; runs:=ARRAY[NEW.fulfillment_id];
 ELSIF TG_OP='DELETE' THEN s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id]; runs:=ARRAY[OLD.fulfillment_id];
 ELSE
  IF ROW(NEW.seller_id,NEW.order_item_id,NEW.batch_id,NEW.fulfillment_id,NEW.line_id) IS NOT DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id,OLD.batch_id,OLD.fulfillment_id,OLD.line_id) THEN RETURN NULL; END IF;
  s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; runs:=ARRAY[OLD.fulfillment_id,NEW.fulfillment_id];
 END IF;
 -- FK는 commit 때 본다. 아직 없는 차수로 먼저 옮기면 자체 출고인지 모르는 채 지나가고, 그 뒤 같은 id로 자체 출고 차수가 생긴다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '배정할 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  -- 자체 출고만이 아니라 모든 차수에서 본다. 취소된 차수에 배정이 남으면 그 주문은 다른 차수에 넣지 못한다(DB.md §23.7).
  IF into_state='취소됨' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
   RAISE EXCEPTION '취소된 차수에 배정을 넣을 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- z_mutation_lock이 상품주문을 잠근 뒤에 돈다. 같은 주문의 이행 전이와 서로 기다린다.
 IF NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self') THEN RETURN NULL; END IF;
 -- 출고가 진행 중이 아닌 상태의 목록이다. 상태가 새로 생기면 여기에 넣기 전까지 거부한다.
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=ANY(runs)
   AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')) THEN
  RAISE EXCEPTION '출고가 진행 중인 주문의 자체 출고 배정 변경 금지' USING ERRCODE='23514'; END IF;
 -- 공급사에 출고 중지를 묻는 중이면 답이 오기 전에 자체 출고로 옮기지 않는다. 옮긴 뒤에는 그 물음이 갈 곳이 없다.
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.claims c ON c.seller_id=p.seller_id AND c.order_item_id=NEW.order_item_id AND c.cancel_state IN ('출고확인중','판매자전달대기')
   WHERE p.seller_id=s AND p.id=NEW.batch_id AND p.channel_snapshot='self') THEN
  RAISE EXCEPTION '공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지' USING ERRCODE='23514'; END IF;
 -- 차수가 출고할 목록이 됐는데 주문은 아직 오르지 않은 틈이다. 여기서 옮기면 한 주문이 두 곳에서 나갈 수 있다.
 -- 목록에 오른 적이 있으면(공급사불가를 거쳐 발주대기로 돌아온 대체 공급처) 옮긴다. 앞뒤는 앱이 적는 사건 시각이 아니라 저장된 차례로 본다.
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.fulfillment_runs f ON f.seller_id=p.seller_id AND f.id=OLD.fulfillment_id JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.id=OLD.line_id
   WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.channel_snapshot='self' AND p.state='확인완료' AND f.state IN ('발주대기','발주보류') AND l.ended_at IS NULL AND public.so_self_line_kept(s,OLD.line_id)
    AND NOT EXISTS(SELECT 1 FROM public.state_events b JOIN public.state_events e ON e.seller_id=b.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-37'
     WHERE b.seller_id=s AND b.batch_id=p.id AND b.transition_id='TRN-PO-30' AND (e.transaction_id=b.transaction_id OR e.recorded_at>=b.recorded_at))) THEN
  RAISE EXCEPTION '출고할 목록이 된 주문의 배정 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_dispatch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE pair text; self_batch boolean; listed boolean; item uuid; run uuid; run_state text; line_ended timestamptz; BEGIN
 -- 앞서 도는 판 trigger(이름이 z_mutation_으로 시작)가 상품주문, 차수 순서로 이미 잠갔다. 여기서는 새 잠금을 잡지 않는다.
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF NEW.channel_snapshot='self' AND NEW.frozen_at IS DISTINCT FROM OLD.frozen_at
   AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at>NEW.frozen_at) THEN
   -- 확정보다 늦게 끝난 줄은 목록에 오른 것으로 읽힌다. 먼저 끝낸 줄이 그렇게 읽히지 않게 한다. 같은 시각은 먼저 끝난 것이다.
   RAISE EXCEPTION '자체 출고 차수의 확정 시각은 이미 끝난 줄보다 이르지 않아야 함' USING ERRCODE='23514'; END IF;
  IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
  pair:=OLD.state||'→'||NEW.state;
  IF pair='전송전확인→확인완료' AND NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL) THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수만 바로 확인완료' USING ERRCODE='23514'; END IF;
  -- 허용 목록이다. 전이 표에 새 전이가 생겨도 여기에 넣기 전까지 자체 출고 차수에서는 거부한다.
  IF NEW.channel_snapshot='self' AND pair NOT IN ('차수열림→전송전확인','전송전확인→확인완료','전송전확인→취소됨') AND NOT (pair='차수열림→취소됨' AND NEW.slot_released) THEN RAISE EXCEPTION '자체 출고 차수에 없는 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 item:=NEW.order_item_id;
 IF TG_TABLE_NAME='claims' THEN
  pair:=OLD.cancel_state||'→'||NEW.cancel_state;
  IF pair NOT IN ('감지됨→판매자확인필요','감지됨→출고확인중','감지됨→판매자전달대기') THEN RETURN NULL; END IF;
  -- 지금 이행. 살아 있는 이행이 없는 상품주문도 저장될 수 있어 그때는 마지막에 끝난 이행을 본다.
  SELECT f.id,CASE WHEN f.ended_at IS NULL THEN f.state ELSE '끝남' END INTO run,run_state FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item
   ORDER BY f.ended_at DESC NULLS FIRST,f.created_at DESC,f.id LIMIT 1;
 ELSE
  pair:=OLD.state||'→'||NEW.state; run:=NEW.id;
  -- 전이 이름이 아니라 도착 상태로 가른다. 나중에 생기는 전이도 여기를 지난다.
  IF NEW.state NOT IN ('발주전송됨','공급사확인') THEN RETURN NULL; END IF;
 END IF;
 -- 지금 이행이 배정된 차수로 가른다. 공급처의 지금 종류와 지난 차수는 보지 않는다. FK는 commit 때 보므로 줄이 아직 없는 배정도 있다.
 SELECT p.channel_snapshot='self',l.ended_at,CASE WHEN p.channel_snapshot='self' AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN public.so_self_line_kept(a.seller_id,a.line_id) ELSE false END INTO self_batch,line_ended,listed
  FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id LEFT JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id
  WHERE a.seller_id=NEW.seller_id AND a.order_item_id=item AND a.fulfillment_id=run;
 -- 배정이 없으면 이 이행이 들었던 차수를 본다. 자체 출고가 있으면 목록에 오르지 않은 자체 출고 주문이다.
 IF self_batch IS NULL THEN SELECT bool_or(p.channel_snapshot='self') INTO self_batch FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run; END IF;
 IF TG_TABLE_NAME='claims' THEN
  IF pair='감지됨→판매자확인필요' THEN
   IF listed IS NOT TRUE OR run_state NOT IN ('공급사확인','출고중지요청') THEN RAISE EXCEPTION '출고할 목록에 오른 자체 출고 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  ELSIF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 공급사 출고 중지 확인 금지' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state='발주전송됨' THEN
  IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF (self_batch OR pair IN ('발주대기→공급사확인','출고중지요청→공급사확인','출고중지됨→공급사확인')) AND listed IS NOT TRUE THEN RAISE EXCEPTION '출고할 목록이 된 자체 출고 차수의 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  -- 처음 목록에 오를 때는 줄이 지금도 살아 있어야 한다. 이미 오른 주문의 되돌림에는 요구하지 않는다.
  IF pair='발주대기→공급사확인' AND line_ended IS NOT NULL THEN RAISE EXCEPTION '끝난 줄의 주문은 출고할 목록에 올릴 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
COMMENT ON FUNCTION public.so_self_dispatch_guard() IS 'T277-140: 자체 출고 전용·금지 전이. 이름 순서로 판 trigger(z_mutation_*) 뒤에 돌아 상품주문→차수 잠금을 이어받음';

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- 표를 앱이 쓰는 순서로 먼저 모두 잠근다. 아래에서 하나씩 잠그면 순서가 거꾸로라 저장과 교착이 날 수 있다.
LOCK TABLE public.purchase_orders,public.po_lines,public.po_assignments,public.fulfillment_runs IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE public.state_events IN ACCESS EXCLUSIVE MODE;
DO $$ DECLARE r text; BEGIN
 SELECT string_agg(DISTINCT e.transition_id,', ' ORDER BY e.transition_id) INTO r FROM public.state_events e WHERE e.transition_id IN ('TRN-ORD-35','TRN-ORD-36','TRN-ORD-46','TRN-ORD-47','TRN-PO-42');
 IF r IS NOT NULL THEN RAISE EXCEPTION '되돌릴 수 없는 자료: %',r USING ERRCODE='55000'; END IF;
END $$;
DROP TRIGGER switch_leave ON public.po_lines;
DROP TRIGGER switch_leave ON public.state_events;
DROP TRIGGER line_supplier ON public.po_assignments;
DROP TRIGGER line_supplier_update ON public.po_lines;
DROP TRIGGER line_supplier ON public.po_lines;
DROP TRIGGER line_supplier ON public.fulfillment_runs;
DROP TRIGGER run_supplier ON public.fulfillment_runs;
DROP FUNCTION public.so_switch_leave_guard();
DROP FUNCTION public.so_order_left_sent(uuid);
DROP FUNCTION public.so_run_left_sent(uuid,uuid);
DROP FUNCTION public.so_batch_maybe_sent(uuid,uuid,uuid,timestamptz);
DROP FUNCTION public.so_line_left_out(uuid,uuid);
DROP FUNCTION public.so_line_supplier_guard();
DROP FUNCTION public.so_switch_lines_stray(uuid,uuid);
DROP FUNCTION public.so_run_supplier_guard();
ALTER TABLE public.state_events DROP CONSTRAINT state_events_switch_closed, DROP CONSTRAINT state_events_switch_snapshot, DROP COLUMN switch_snapshot;
DROP FUNCTION public.so_switch_snapshot_valid(text,jsonb);
DROP TRIGGER dispatch_slot ON public.state_events;
CREATE TRIGGER dispatch_slot AFTER INSERT ON public.state_events FOR EACH ROW WHEN (NEW.transition_id='TRN-PO-41') EXECUTE FUNCTION public.so_dispatch_slot_guard();
DROP TRIGGER handoff_left_empty ON public.state_events;
CREATE CONSTRAINT TRIGGER handoff_left_empty AFTER INSERT ON public.state_events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.transition_id IN ('TRN-PO-05','TRN-PO-38','TRN-PO-39','TRN-PO-41')) EXECUTE FUNCTION public.so_closed_batch_guard();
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
CREATE OR REPLACE FUNCTION public.so_dispatch_slot_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE at timestamptz:=clock_timestamp(); today date:=(at AT TIME ZONE 'Asia/Seoul')::date; b public.purchase_orders; BEGIN
 IF TG_TABLE_NAME='state_events' THEN
  SELECT * INTO b FROM public.purchase_orders WHERE seller_id=NEW.seller_id AND id=NEW.batch_id;
  -- 비운 뒤에 사건을 쓴다. 비움은 되돌릴 수 없으므로 여기서 본 것이 commit 때도 그대로다.
  IF b.slot_released IS NOT TRUE THEN RAISE EXCEPTION '일정 변경 취소는 예정 시각을 비운 뒤에 기록' USING ERRCODE='23514'; END IF;
  IF b.scheduled_at<=at THEN RAISE EXCEPTION '발주 시각이 지난 차수는 일정 변경으로 취소하지 않음' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF TG_OP='INSERT' THEN
  IF NEW.slot_released OR NEW.advanced_from_at IS NOT NULL THEN RAISE EXCEPTION '새 차수의 예정 시각 표시 금지' USING ERRCODE='23514'; END IF;
  IF NOT isfinite(NEW.scheduled_at) THEN RAISE EXCEPTION '예정 시각은 유한한 시각' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.slot_released IS DISTINCT FROM OLD.slot_released AND NOT (NEW.slot_released AND OLD.state='차수열림' AND NEW.state='취소됨' AND OLD.frozen_at IS NULL AND NEW.scheduled_at=OLD.scheduled_at) THEN
  RAISE EXCEPTION '열린 차수를 취소할 때만 예정 시각을 비움' USING ERRCODE='23514'; END IF;
 IF NEW.advanced_from_at IS DISTINCT FROM OLD.advanced_from_at OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at THEN
  IF NOT (OLD.advanced_from_at IS NULL AND NEW.advanced_from_at IS NOT DISTINCT FROM OLD.scheduled_at AND OLD.state='차수열림' AND NEW.state='전송전확인' AND OLD.frozen_at IS NULL
   AND (OLD.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today AND NEW.scheduled_at<=at AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date=today) THEN
   RAISE EXCEPTION '예정 시각은 뒤 날짜의 발주를 미리 보낼 때만 지금으로 바꿈' USING ERRCODE='23514'; END IF;
 END IF;
 IF OLD.state='차수열림' AND NEW.state='전송전확인' AND (NEW.scheduled_at AT TIME ZONE 'Asia/Seoul')::date>today THEN
  RAISE EXCEPTION '뒤 날짜의 발주는 지금 시각의 발주로 바꿔 보냄' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.so_slot_release_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.state_events e WHERE e.seller_id=NEW.seller_id AND e.batch_id=NEW.id AND e.transition_id IN ('TRN-PO-41')) THEN
  RAISE EXCEPTION '예정 시각을 비운 차수에 일정 변경 취소의 사건 필요' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_handoff_event_guard() RETURNS trigger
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
CREATE OR REPLACE FUNCTION public.so_handoff_item_removed(p_seller uuid, p_batch uuid, p_item uuid, p_after timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
 SELECT public.so_handoff_removed_by_cancel(p_seller,p_batch,p_item,p_after,NULL)
  OR EXISTS(SELECT 1 FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id JOIN public.fulfillment_runs f ON f.seller_id=l.seller_id AND f.id=l.fulfillment_id
   WHERE l.seller_id=p_seller AND l.batch_id=p_batch AND l.order_item_id=p_item AND l.ended_at>p_after
    AND (f.supplier_id<>p.supplier_id OR EXISTS(SELECT 1 FROM public.po_lines n WHERE n.seller_id=l.seller_id AND n.fulfillment_id=l.fulfillment_id AND n.batch_id<>l.batch_id AND n.created_at>l.ended_at)))
$$;
CREATE OR REPLACE FUNCTION public.so_line_end_time() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$ BEGIN
 IF NEW.ended_at>clock_timestamp() THEN RAISE EXCEPTION '발주 줄의 종료 시각은 지금보다 뒤일 수 없음' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=NEW.seller_id AND p.id=NEW.batch_id AND p.delivered_at>=NEW.ended_at) THEN
  RAISE EXCEPTION '전달된 차수의 발주 줄은 전달보다 늦은 시각으로만 끝낼 수 있음' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.so_self_list_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; frozen timestamptz; into_state text; BEGIN
 -- 확정한 자체 출고 차수에서 무엇이 나갔는지는 제외 기록과 줄 종료 시각으로 읽는다. 뒤에 고치면 그 기록이 바뀐다.
 IF TG_OP='DELETE' THEN
  IF public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
  s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id];
 ELSIF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id];
 ELSE s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; END IF;
 -- 줄과 제외 기록이 차수보다 먼저 들어오면 어느 차수의 것인지 모르는 채 전이와 확정 검사를 지난다. FK는 commit 때에야 본다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '줄과 제외 기록을 넣을 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
 END IF;
 -- 자체 출고만이 아니라 모든 차수에서 본다. z_mutation_propagate가 두 차수를 이미 잠가 확정·닫기와 서로 기다린다(DB.md §23.7).
 IF TG_TABLE_NAME='po_lines' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
  IF into_state='취소됨' THEN RAISE EXCEPTION '취소된 차수에 발주 줄을 넣을 수 없음' USING ERRCODE='23514'; END IF;
  -- 옮겨 갈 차수의 확정은 so_freeze_guard가 막는다. 여기서는 떠나는 차수를 본다.
  IF TG_OP='UPDATE' AND EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.frozen_at IS NOT NULL) THEN
   RAISE EXCEPTION '전송 확정 차수의 발주 줄을 다른 차수로 옮길 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- 줄에서는 종료 시각만 본다. 확정한 차수에 줄을 넣는 것은 so_freeze_guard가 막는다.
 IF TG_TABLE_NAME='po_lines' THEN
  IF TG_OP='INSERT' THEN RETURN NULL; END IF;
  IF NEW.ended_at IS NOT DISTINCT FROM OLD.ended_at THEN RETURN NULL; END IF;
 END IF;
 -- 제외와 줄 종료도 z_mutation_propagate가 차수를 잠근 뒤에 본다. 발송 확정과 서로 기다린다.
 SELECT max(p.frozen_at) INTO frozen FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self';
 IF frozen IS NULL THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='po_exclusions' THEN RAISE EXCEPTION '확정한 자체 출고 차수의 제외 기록 변경 금지' USING ERRCODE='23514'; END IF;
 IF OLD.ended_at IS NOT NULL THEN RAISE EXCEPTION '확정한 자체 출고 차수의 끝난 줄 변경 금지' USING ERRCODE='23514'; END IF;
 IF NEW.ended_at<=frozen THEN RAISE EXCEPTION '확정한 자체 출고 줄의 종료 시각은 확정 뒤여야 함' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_assignment_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE s uuid; batches uuid[]; runs uuid[]; into_state text; BEGIN
 IF TG_OP='DELETE' AND public.so_retention_delete_allowed(TG_TABLE_NAME,OLD.id) THEN RETURN NULL; END IF;
 IF TG_OP='INSERT' THEN s:=NEW.seller_id; batches:=ARRAY[NEW.batch_id]; runs:=ARRAY[NEW.fulfillment_id];
 ELSIF TG_OP='DELETE' THEN s:=OLD.seller_id; batches:=ARRAY[OLD.batch_id]; runs:=ARRAY[OLD.fulfillment_id];
 ELSE
  IF ROW(NEW.seller_id,NEW.order_item_id,NEW.batch_id,NEW.fulfillment_id,NEW.line_id) IS NOT DISTINCT FROM ROW(OLD.seller_id,OLD.order_item_id,OLD.batch_id,OLD.fulfillment_id,OLD.line_id) THEN RETURN NULL; END IF;
  s:=NEW.seller_id; batches:=ARRAY[OLD.batch_id,NEW.batch_id]; runs:=ARRAY[OLD.fulfillment_id,NEW.fulfillment_id];
 END IF;
 -- FK는 commit 때 본다. 아직 없는 차수로 먼저 옮기면 자체 출고인지 모르는 채 지나가고, 그 뒤 같은 id로 자체 출고 차수가 생긴다.
 IF TG_OP<>'DELETE' THEN
  SELECT p.state INTO into_state FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION '배정할 차수가 먼저 있어야 함' USING ERRCODE='23514'; END IF;
  -- 자체 출고만이 아니라 모든 차수에서 본다. 취소된 차수에 배정이 남으면 그 주문은 다른 차수에 넣지 못한다(DB.md §23.7).
  IF into_state='취소됨' AND (TG_OP='INSERT' OR NEW.batch_id IS DISTINCT FROM OLD.batch_id) THEN
   RAISE EXCEPTION '취소된 차수에 배정을 넣을 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 -- z_mutation_propagate가 상품주문을 잠근 뒤에 돈다. 같은 주문의 이행 전이와 서로 기다린다.
 IF NOT EXISTS(SELECT 1 FROM public.purchase_orders p WHERE p.seller_id=s AND p.id=ANY(batches) AND p.channel_snapshot='self') THEN RETURN NULL; END IF;
 -- 출고가 진행 중이 아닌 상태의 목록이다. 상태가 새로 생기면 여기에 넣기 전까지 거부한다.
 IF EXISTS(SELECT 1 FROM public.fulfillment_runs f WHERE f.seller_id=s AND f.id=ANY(runs)
   AND f.state NOT IN ('신규','매칭필요','발주대기','발주보류','공급사불가','발송처리완료','이행중단','수취인가림')) THEN
  RAISE EXCEPTION '출고가 진행 중인 주문의 자체 출고 배정 변경 금지' USING ERRCODE='23514'; END IF;
 -- 공급사에 출고 중지를 묻는 중이면 답이 오기 전에 자체 출고로 옮기지 않는다. 옮긴 뒤에는 그 물음이 갈 곳이 없다.
 IF TG_OP<>'DELETE' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.claims c ON c.seller_id=p.seller_id AND c.order_item_id=NEW.order_item_id AND c.cancel_state IN ('출고확인중','판매자전달대기')
   WHERE p.seller_id=s AND p.id=NEW.batch_id AND p.channel_snapshot='self') THEN
  RAISE EXCEPTION '공급사에 출고 중지를 묻는 중인 주문의 자체 출고 배정 금지' USING ERRCODE='23514'; END IF;
 -- 차수가 출고할 목록이 됐는데 주문은 아직 오르지 않은 틈이다. 여기서 옮기면 한 주문이 두 곳에서 나갈 수 있다.
 -- 목록에 오른 적이 있으면(공급사불가를 거쳐 발주대기로 돌아온 대체 공급처) 옮긴다. 앞뒤는 앱이 적는 사건 시각이 아니라 저장된 차례로 본다.
 IF TG_OP<>'INSERT' AND EXISTS(SELECT 1 FROM public.purchase_orders p JOIN public.fulfillment_runs f ON f.seller_id=p.seller_id AND f.id=OLD.fulfillment_id JOIN public.po_lines l ON l.seller_id=p.seller_id AND l.id=OLD.line_id
   WHERE p.seller_id=s AND p.id=OLD.batch_id AND p.channel_snapshot='self' AND p.state='확인완료' AND f.state IN ('발주대기','발주보류') AND l.ended_at IS NULL AND public.so_self_line_kept(s,OLD.line_id)
    AND NOT EXISTS(SELECT 1 FROM public.state_events b JOIN public.state_events e ON e.seller_id=b.seller_id AND e.fulfillment_id=f.id AND e.transition_id='TRN-ORD-37'
     WHERE b.seller_id=s AND b.batch_id=p.id AND b.transition_id='TRN-PO-30' AND (e.transaction_id=b.transaction_id OR e.recorded_at>=b.recorded_at))) THEN
  RAISE EXCEPTION '출고할 목록이 된 주문의 배정 변경 금지' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.so_self_dispatch_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public', 'pg_temp'
    AS $$
DECLARE pair text; self_batch boolean; listed boolean; item uuid; run uuid; run_state text; line_ended timestamptz; BEGIN
 -- 앞서 도는 z_mutation_propagate가 상품주문, 차수 순서로 이미 잠갔다. 여기서는 새 잠금을 잡지 않는다.
 IF TG_TABLE_NAME='purchase_orders' THEN
  IF NEW.channel_snapshot='self' AND NEW.frozen_at IS DISTINCT FROM OLD.frozen_at
   AND EXISTS(SELECT 1 FROM public.po_lines l WHERE l.seller_id=NEW.seller_id AND l.batch_id=NEW.id AND l.ended_at>NEW.frozen_at) THEN
   -- 확정보다 늦게 끝난 줄은 목록에 오른 것으로 읽힌다. 먼저 끝낸 줄이 그렇게 읽히지 않게 한다. 같은 시각은 먼저 끝난 것이다.
   RAISE EXCEPTION '자체 출고 차수의 확정 시각은 이미 끝난 줄보다 이르지 않아야 함' USING ERRCODE='23514'; END IF;
  IF OLD.state IS NOT DISTINCT FROM NEW.state THEN RETURN NULL; END IF;
  pair:=OLD.state||'→'||NEW.state;
  IF pair='전송전확인→확인완료' AND NOT (NEW.channel_snapshot='self' AND NEW.frozen_at IS NOT NULL) THEN RAISE EXCEPTION '발송 확정한 자체 출고 차수만 바로 확인완료' USING ERRCODE='23514'; END IF;
  -- 허용 목록이다. 전이 표에 새 전이가 생겨도 여기에 넣기 전까지 자체 출고 차수에서는 거부한다.
  IF NEW.channel_snapshot='self' AND pair NOT IN ('차수열림→전송전확인','전송전확인→확인완료','전송전확인→취소됨') AND NOT (pair='차수열림→취소됨' AND NEW.slot_released) THEN RAISE EXCEPTION '자체 출고 차수에 없는 전이' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 item:=NEW.order_item_id;
 IF TG_TABLE_NAME='claims' THEN
  pair:=OLD.cancel_state||'→'||NEW.cancel_state;
  IF pair NOT IN ('감지됨→판매자확인필요','감지됨→출고확인중','감지됨→판매자전달대기') THEN RETURN NULL; END IF;
  -- 지금 이행. 살아 있는 이행이 없는 상품주문도 저장될 수 있어 그때는 마지막에 끝난 이행을 본다.
  SELECT f.id,CASE WHEN f.ended_at IS NULL THEN f.state ELSE '끝남' END INTO run,run_state FROM public.fulfillment_runs f WHERE f.seller_id=NEW.seller_id AND f.order_item_id=item
   ORDER BY f.ended_at DESC NULLS FIRST,f.created_at DESC,f.id LIMIT 1;
 ELSE
  pair:=OLD.state||'→'||NEW.state; run:=NEW.id;
  -- 전이 이름이 아니라 도착 상태로 가른다. 나중에 생기는 전이도 여기를 지난다.
  IF NEW.state NOT IN ('발주전송됨','공급사확인') THEN RETURN NULL; END IF;
 END IF;
 -- 지금 이행이 배정된 차수로 가른다. 공급처의 지금 종류와 지난 차수는 보지 않는다. FK는 commit 때 보므로 줄이 아직 없는 배정도 있다.
 SELECT p.channel_snapshot='self',l.ended_at,CASE WHEN p.channel_snapshot='self' AND p.frozen_at IS NOT NULL AND p.state='확인완료' THEN public.so_self_line_kept(a.seller_id,a.line_id) ELSE false END INTO self_batch,line_ended,listed
  FROM public.po_assignments a JOIN public.purchase_orders p ON p.seller_id=a.seller_id AND p.id=a.batch_id LEFT JOIN public.po_lines l ON l.seller_id=a.seller_id AND l.id=a.line_id
  WHERE a.seller_id=NEW.seller_id AND a.order_item_id=item AND a.fulfillment_id=run;
 -- 배정이 없으면 이 이행이 들었던 차수를 본다. 자체 출고가 있으면 목록에 오르지 않은 자체 출고 주문이다.
 IF self_batch IS NULL THEN SELECT bool_or(p.channel_snapshot='self') INTO self_batch FROM public.po_lines l JOIN public.purchase_orders p ON p.seller_id=l.seller_id AND p.id=l.batch_id WHERE l.seller_id=NEW.seller_id AND l.fulfillment_id=run; END IF;
 IF TG_TABLE_NAME='claims' THEN
  IF pair='감지됨→판매자확인필요' THEN
   IF listed IS NOT TRUE OR run_state NOT IN ('공급사확인','출고중지요청') THEN RAISE EXCEPTION '출고할 목록에 오른 자체 출고 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  ELSIF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 공급사 출고 중지 확인 금지' USING ERRCODE='23514'; END IF;
 ELSIF NEW.state='발주전송됨' THEN
  IF self_batch THEN RAISE EXCEPTION '자체 출고 주문의 발주전송됨 금지' USING ERRCODE='23514'; END IF;
 ELSE
  IF (self_batch OR pair IN ('발주대기→공급사확인','출고중지요청→공급사확인','출고중지됨→공급사확인')) AND listed IS NOT TRUE THEN RAISE EXCEPTION '출고할 목록이 된 자체 출고 차수의 주문만 가능한 전이' USING ERRCODE='23514'; END IF;
  -- 처음 목록에 오를 때는 줄이 지금도 살아 있어야 한다. 이미 오른 주문의 되돌림에는 요구하지 않는다.
  IF pair='발주대기→공급사확인' AND line_ended IS NOT NULL THEN RAISE EXCEPTION '끝난 줄의 주문은 출고할 목록에 올릴 수 없음' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END $$;
COMMENT ON FUNCTION public.so_self_dispatch_guard() IS 'T277-140: 자체 출고 전용·금지 전이. 이름 순서로 z_mutation_propagate 뒤에 돌아 상품주문→차수 잠금을 이어받음';
