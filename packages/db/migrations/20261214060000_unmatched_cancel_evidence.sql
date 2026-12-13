-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- R59/R60: 현재 유효 run의 취소 근거와 상품주문 전체 run의 과거 사실을 분리해 검사한다.
-- actor_type=system은 인증 증거가 아니다. 실제 요청/권한·최신 판매처 사실과 선잠금은 BE 책임이다.
CREATE OR REPLACE FUNCTION so_unmatched_cancel_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f fulfillment_runs;
BEGIN
 IF NEW.transition_id<>'TRN-ORD-34' THEN RETURN NULL; END IF;
 SELECT * INTO f FROM fulfillment_runs WHERE seller_id=NEW.seller_id AND id=NEW.fulfillment_id;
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
-- CREATE OR REPLACE는 기존 OID/owner/ACL을 보존한다. 공개 진입점이나 역할 권한을 추가하지 않는다.
COMMENT ON FUNCTION so_unmatched_cancel_event() IS 'R59/R60: CAN01 동일 원 시각·같은 seller/item 전체 run 저장 이력. system 문자열 진위·현재 외부 사실·root/동결 batch 선잠금은 BE 책임';

-- migrate:down
DO $$ BEGIN RAISE EXCEPTION '매칭 전 취소 근거 보강은 roll-forward만 허용' USING ERRCODE='55000'; END $$;
