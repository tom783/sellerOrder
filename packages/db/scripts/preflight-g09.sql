-- 같은 SHA의 승인 실행 자산. 전역 조회가 가려지면 오류로 닫고, 위반이 있으면 적용을 중단한다.
-- row_security=off는 BYPASSRLS를 부여하지 않는다. psql ON_ERROR_STOP과 실행기 실패 전달이 필수다.
BEGIN READ ONLY;
SET LOCAL search_path=pg_catalog,public,pg_temp;
SET LOCAL row_security=off;
DO $preflight$
DECLARE result record; invalid text;
BEGIN
 FOR result IN
SELECT 'current_supplier_connection_duplicates' check_name,count(*) violations FROM (
 SELECT seller_id,supplier_id FROM supplier_connections c WHERE to_jsonb(c)->>'retired_at' IS NULL GROUP BY seller_id,supplier_id HAVING count(*)>1
) x
UNION ALL
SELECT 'terminal_clock_or_event_missing' check_name,count(*) violations FROM fulfillment_runs f WHERE
 ((f.state IN ('발송처리완료','이행중단','수취인가림') OR f.ended_at IS NOT NULL) AND num_nonnulls(f.dispatched_confirmed_at,f.stopped_at)<>1)
 OR (f.dispatched_confirmed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='발송처리완료' AND e.occurred_at=f.dispatched_confirmed_at))
 OR (f.stopped_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND e.to_state='이행중단' AND e.occurred_at=f.stopped_at))
 OR EXISTS(SELECT 1 FROM state_events e WHERE e.seller_id=f.seller_id AND e.fulfillment_id=f.id AND
  ((e.to_state='발송처리완료' AND e.occurred_at IS DISTINCT FROM f.dispatched_confirmed_at) OR (e.to_state='이행중단' AND e.occurred_at IS DISTINCT FROM f.stopped_at)))
UNION ALL
SELECT 'cancel_complete_active_fulfillment_missing' check_name,count(*) violations FROM claims c WHERE c.cancel_state='취소완료' AND NOT EXISTS(
 SELECT 1 FROM fulfillment_runs f WHERE f.seller_id=c.seller_id AND f.order_item_id=c.order_item_id AND f.ended_at IS NULL AND f.state IN ('이행중단','수취인가림') AND f.stopped_at IS NOT NULL
)
UNION ALL
SELECT 'cleanup_app_membership' check_name,pg_has_role('sellerorder_cleanup','sellerorder_app','MEMBER')::integer violations
 LOOP
  RAISE NOTICE '%=%',result.check_name,result.violations;
  IF result.violations>0 THEN
   invalid:=concat_ws(', ',invalid,result.check_name||'='||result.violations::text);
  END IF;
 END LOOP;
 IF invalid IS NOT NULL THEN
  RAISE EXCEPTION 'G09 사전점검 위반: %',invalid USING ERRCODE='55000';
 END IF;
END $preflight$;
ROLLBACK;
