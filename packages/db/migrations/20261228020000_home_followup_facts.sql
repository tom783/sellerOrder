-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 홈을 저장하는 transaction과 같은 차례로 먼저 잡는다. 거꾸로 잡으면 서로 기다린다(40P01, DB.md §30.8).
LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;
-- T277-286(R401, R410, R421): 클레임이 끝난 뒤의 할 일 두 종류와 그 상세의 값을 홈 snapshot에 고정한다. 열마다의 뜻과 NULL의 뜻은 DB.md §30.11.
-- 모두 NULL을 허용하고 NULL은 확인하지 못함이다. 이 열을 모르는 서버의 INSERT는 전과 같이 저장된다.
ALTER TABLE public.read_snapshot_tasks
 ADD COLUMN recipient_masked boolean,
 ADD COLUMN sent_outside_connection boolean,
 -- 보일 줄이 없음(none)과 확인하지 못함(NULL)은 계약에서 다른 값이다.
 ADD COLUMN prior_return_type text CONSTRAINT read_snapshot_tasks_prior_return_type_check CHECK(prior_return_type IN ('none','return','exchange')),
 ADD COLUMN prior_return_supplier_id uuid,
 ADD COLUMN prior_return_self_ship boolean,
 -- 돌려보낼 물건을 판매자가 갖고 있음(직접 출고). 공급처를 모르는 것(NULL)과 가른다.
 ADD COLUMN send_back_self_ship boolean;
-- 이미 있는 줄은 다음 파일이 읽기와 쓰기를 막지 않고 확인한다. 새 줄에는 지금부터 적용된다.
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_claim_task_check,DROP CONSTRAINT read_snapshot_task_facts_known,
 ADD CONSTRAINT read_snapshot_tasks_claim_task_check CHECK(claim_task IN ('cancel_before_shipping','cancel_while_sending','already_shipped','canceled_shipment','claim_check','collection_notice','collection_delayed','marketplace_processing','shipment_resume_notice','send_back_to_customer')) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_facts_known CHECK(facts_version IS NOT NULL OR num_nonnulls(badge_kind,deadline_kind,due_date_only,missing_fields,ordered_at,claim_type,claim_state,claim_shipped,
  supplier_answer_state,supplier_answer_result,supplier_answered_at,detail_supplier_id,waiting_order_count,earliest_shipping_due_at,last_collected_at,
  claim_task,claim_id,marketplace_dispatched,replacement_state,connection_check_reason,shipment_id,order_revision,stock_causes,
  recipient_masked,sent_outside_connection,prior_return_type,prior_return_supplier_id,prior_return_self_ship,send_back_self_ship)=0) NOT VALID,
 -- 클레임이 끝난 뒤의 할 일은 주문의 할 일이고 어느 클레임 때문인지 늘 안다. 끝난 클레임만 가리킨다. 다시 보내 달라고 알리기에는 공급처의 답이 없다.
 ADD CONSTRAINT read_snapshot_task_followup CHECK((claim_task IS NULL OR claim_task NOT IN ('shipment_resume_notice','send_back_to_customer') OR (target_kind='order_item' AND claim_id IS NOT NULL
  AND CASE claim_task WHEN 'shipment_resume_notice' THEN claim_type='cancel' AND (claim_state IS NULL OR claim_state IN ('고객철회됨','취소거부됨')) AND claim_shipped IS DISTINCT FROM true AND supplier_answer_state IS NULL
   ELSE claim_type IN ('return','exchange') AND (claim_state IS NULL OR claim_state IN ('고객철회됨','거부완료')) AND claim_shipped IS DISTINCT FROM false END)) IS TRUE) NOT VALID,
 -- 가린 시각과 받는 사람 정보는 두지 않는다.
 ADD CONSTRAINT read_snapshot_task_recipient_masked CHECK(recipient_masked IS NULL OR claim_task IS NOT DISTINCT FROM 'send_back_to_customer') NOT VALID,
 -- 공급처를 모르거나 아직 보내지 않았거나 직접 출고면 앱으로 알릴 수 없다는 까닭이 없다.
 ADD CONSTRAINT read_snapshot_task_sent_outside CHECK((sent_outside_connection IS NULL OR (claim_task IN ('cancel_before_shipping','collection_notice','shipment_resume_notice')
  AND (NOT sent_outside_connection OR (detail_supplier_id IS NOT NULL AND coalesce(supplier_answer_state,'') NOT IN ('before_order','self_ship'))))) IS TRUE) NOT VALID,
 -- 앞 물건을 받은 쪽은 공급처이거나 직접 출고다. 둘 다 없으면 받은 쪽을 모르는 것이라 앞 물건의 종류도 적지 못한다.
 ADD CONSTRAINT read_snapshot_task_prior_return CHECK(((prior_return_type IS NULL OR claim_task IN ('collection_notice','collection_delayed')) AND prior_return_self_ship IS DISTINCT FROM false
  AND num_nonnulls(prior_return_supplier_id,prior_return_self_ship)=CASE WHEN prior_return_type IN ('return','exchange') THEN 1 ELSE 0 END) IS TRUE) NOT VALID,
 -- 물건이 있는 곳과 공급처의 답은 다른 것을 가리키므로 답의 상태와 묶지 않는다. 거짓은 모름과 같은 응답이 되어 받지 않는다.
 ADD CONSTRAINT read_snapshot_task_send_back_self_ship CHECK((send_back_self_ship IS NULL OR (send_back_self_ship AND claim_task='send_back_to_customer' AND detail_supplier_id IS NULL)) IS TRUE) NOT VALID,
 -- 공급처의 이름은 두지 않는다. read_snapshot_task_detail_supplier와 같은 방식이다.
 ADD CONSTRAINT read_snapshot_task_prior_supplier FOREIGN KEY(seller_id,prior_return_supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE NOT VALID;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 홈을 저장하는 transaction과 같은 차례로 먼저 잡는다. 거꾸로 잡으면 서로 기다린다(40P01, DB.md §30.8).
LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;
-- 새 두 종류는 앞 판이 담지 못한다. 그 줄만 지우면 할 일이 모자란 홈이 되므로 그 홈 snapshot을 통째로 지운다. 다시 읽으면 새로 만들어진다.
-- 나머지 홈 snapshot은 새 열만 잃는다(DB.md §30.8과 같다).
DELETE FROM public.read_snapshots s WHERE EXISTS(SELECT 1 FROM public.read_snapshot_tasks t WHERE t.seller_id=s.seller_id AND t.snapshot_id=s.id AND t.claim_task IN ('shipment_resume_notice','send_back_to_customer'));
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_task_prior_supplier,DROP CONSTRAINT read_snapshot_task_send_back_self_ship,DROP CONSTRAINT read_snapshot_task_prior_return,DROP CONSTRAINT read_snapshot_task_sent_outside,
 DROP CONSTRAINT read_snapshot_task_recipient_masked,DROP CONSTRAINT read_snapshot_task_followup,DROP CONSTRAINT read_snapshot_task_facts_known,DROP CONSTRAINT read_snapshot_tasks_claim_task_check,
 DROP COLUMN recipient_masked,DROP COLUMN sent_outside_connection,DROP COLUMN prior_return_type,DROP COLUMN prior_return_supplier_id,DROP COLUMN prior_return_self_ship,DROP COLUMN send_back_self_ship,
 ADD CONSTRAINT read_snapshot_tasks_claim_task_check CHECK(claim_task IN ('cancel_before_shipping','cancel_while_sending','already_shipped','canceled_shipment','claim_check','collection_notice','collection_delayed','marketplace_processing')),
 ADD CONSTRAINT read_snapshot_task_facts_known CHECK(facts_version IS NOT NULL OR num_nonnulls(badge_kind,deadline_kind,due_date_only,missing_fields,ordered_at,claim_type,claim_state,claim_shipped,
  supplier_answer_state,supplier_answer_result,supplier_answered_at,detail_supplier_id,waiting_order_count,earliest_shipping_due_at,last_collected_at,
  claim_task,claim_id,marketplace_dispatched,replacement_state,connection_check_reason,shipment_id,order_revision,stock_causes)=0);
