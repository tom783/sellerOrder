-- 승인 대상에서 읽기 전용으로 집계한다. NULL/중복/원 사건을 보강하거나 지우지 않는다.
BEGIN READ ONLY;
SELECT 'current_supplier_connection_duplicates' check_name,count(*) violations FROM (
 SELECT seller_id,supplier_id FROM supplier_connections c WHERE to_jsonb(c)->>'retired_at' IS NULL GROUP BY seller_id,supplier_id HAVING count(*)>1
) x;
SELECT 'terminal_clock_or_event_missing' check_name,count(*) violations FROM fulfillment_runs f WHERE
 ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
 OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
 OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
 OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND
  ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)));
SELECT 'cancel_complete_active_fulfillment_missing' check_name,count(*) violations FROM claims c WHERE c.cancel_state='취소완료' AND NOT EXISTS(
 SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.ended_at IS NULL AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL
);
SELECT 'cleanup_app_membership' check_name,pg_has_role('sellerorder_cleanup','sellerorder_app','MEMBER')::integer violations;
ROLLBACK;
