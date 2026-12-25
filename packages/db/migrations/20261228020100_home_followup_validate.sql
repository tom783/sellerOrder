-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-286: 앞 파일의 검사를 이미 있는 할 일에 확인한다. 읽기와 쓰기를 막지 않는다. 종류의 목록은 넓혔고 새 열은 모두 NULL이라 어긋난 줄은 없다.
ALTER TABLE public.read_snapshot_tasks VALIDATE CONSTRAINT read_snapshot_tasks_claim_task_check,
 VALIDATE CONSTRAINT read_snapshot_task_facts_known,
 VALIDATE CONSTRAINT read_snapshot_task_followup,
 VALIDATE CONSTRAINT read_snapshot_task_recipient_masked,
 VALIDATE CONSTRAINT read_snapshot_task_sent_outside,
 VALIDATE CONSTRAINT read_snapshot_task_prior_return,
 VALIDATE CONSTRAINT read_snapshot_task_send_back_self_ship,
 VALIDATE CONSTRAINT read_snapshot_task_prior_supplier;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- 홈을 저장하는 transaction과 같은 차례로 먼저 잡는다. 거꾸로 잡으면 서로 기다린다(40P01, DB.md §30.8).
LOCK TABLE public.read_snapshots, public.read_snapshot_tasks IN ACCESS EXCLUSIVE MODE;
-- 검증 표시만 되돌리는 문장이 없어 같은 식을 다시 더한다.
ALTER TABLE public.read_snapshot_tasks DROP CONSTRAINT read_snapshot_tasks_claim_task_check,DROP CONSTRAINT read_snapshot_task_facts_known,DROP CONSTRAINT read_snapshot_task_followup,DROP CONSTRAINT read_snapshot_task_recipient_masked,DROP CONSTRAINT read_snapshot_task_sent_outside,DROP CONSTRAINT read_snapshot_task_prior_return,DROP CONSTRAINT read_snapshot_task_send_back_self_ship,DROP CONSTRAINT read_snapshot_task_prior_supplier,
 ADD CONSTRAINT read_snapshot_tasks_claim_task_check CHECK(claim_task IN ('cancel_before_shipping','cancel_while_sending','already_shipped','canceled_shipment','claim_check','collection_notice','collection_delayed','marketplace_processing','shipment_resume_notice','send_back_to_customer')) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_facts_known CHECK(facts_version IS NOT NULL OR num_nonnulls(badge_kind,deadline_kind,due_date_only,missing_fields,ordered_at,claim_type,claim_state,claim_shipped,
  supplier_answer_state,supplier_answer_result,supplier_answered_at,detail_supplier_id,waiting_order_count,earliest_shipping_due_at,last_collected_at,
  claim_task,claim_id,marketplace_dispatched,replacement_state,connection_check_reason,shipment_id,order_revision,stock_causes,
  recipient_masked,sent_outside_connection,prior_return_type,prior_return_supplier_id,prior_return_self_ship,send_back_self_ship)=0) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_followup CHECK((claim_task IS NULL OR claim_task NOT IN ('shipment_resume_notice','send_back_to_customer') OR (target_kind='order_item' AND claim_id IS NOT NULL
  AND CASE claim_task WHEN 'shipment_resume_notice' THEN claim_type='cancel' AND (claim_state IS NULL OR claim_state IN ('고객철회됨','취소거부됨')) AND claim_shipped IS DISTINCT FROM true AND supplier_answer_state IS NULL
   ELSE claim_type IN ('return','exchange') AND (claim_state IS NULL OR claim_state IN ('고객철회됨','거부완료')) AND claim_shipped IS DISTINCT FROM false END)) IS TRUE) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_recipient_masked CHECK(recipient_masked IS NULL OR claim_task IS NOT DISTINCT FROM 'send_back_to_customer') NOT VALID,
 ADD CONSTRAINT read_snapshot_task_sent_outside CHECK((sent_outside_connection IS NULL OR (claim_task IN ('cancel_before_shipping','collection_notice','shipment_resume_notice')
  AND (NOT sent_outside_connection OR (detail_supplier_id IS NOT NULL AND coalesce(supplier_answer_state,'') NOT IN ('before_order','self_ship'))))) IS TRUE) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_prior_return CHECK(((prior_return_type IS NULL OR claim_task IN ('collection_notice','collection_delayed')) AND prior_return_self_ship IS DISTINCT FROM false
  AND num_nonnulls(prior_return_supplier_id,prior_return_self_ship)=CASE WHEN prior_return_type IN ('return','exchange') THEN 1 ELSE 0 END) IS TRUE) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_send_back_self_ship CHECK((send_back_self_ship IS NULL OR (send_back_self_ship AND claim_task='send_back_to_customer' AND detail_supplier_id IS NULL)) IS TRUE) NOT VALID,
 ADD CONSTRAINT read_snapshot_task_prior_supplier FOREIGN KEY(seller_id,prior_return_supplier_id) REFERENCES public.suppliers(seller_id,id) DEFERRABLE NOT VALID;
