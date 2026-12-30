-- migrate:up
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

-- T277-385: 홈과 상품 목록이 오늘 보낸 발주, 오늘 취소된 주문, 직접 판매한 옵션, 보낼 발주서, 열린 클레임을 찾을 때 지난 이력을 훑지 않게 한다. 답은 그대로다.
-- 저장이 표를 고치는 순서(클레임 → 주문 → 발주서 → 사건)대로 먼저 모두 잠근다. 색인마다 따로 잠그면 저장과 서로 기다리다 한쪽이 끊긴다.
LOCK TABLE public.claims,public.order_items,public.purchase_orders,public.po_lines,public.state_events IN SHARE MODE;

-- 오늘 전달된 차수를 찾는 길. 전달됨이 된 차수의 사건만 담는다.
CREATE INDEX state_events_batch_delivered ON public.state_events(seller_id,occurred_at,batch_id)
 WHERE domain='batch' AND to_state='전달됨';

-- 오늘 취소가 확정된 주문을 찾는 길. 미래와 무한대의 시각도 담는다. 서버가 그 행을 보고 모름으로 판정한다.
CREATE INDEX order_items_cancel_confirmed ON public.order_items(seller_id,cancel_confirmed_at) INCLUDE (id)
 WHERE cancel_confirmed_at IS NOT NULL;

-- 옵션을 직접 판매한 적이 있는지 보는 길. 직접 주문이 드물면 옵션의 주문을 끝까지 훑게 되므로 판매처까지 담는다.
CREATE INDEX order_items_option_source ON public.order_items(seller_id,sale_option_id,sales_source_id);

-- 보낼 발주서를 찾는 길. 조건은 서버의 문장과 같다. 취소된 발주서도 전달된 시각이 없어, 상태까지 좁히지 않으면 취소 이력이 쌓인다.
CREATE INDEX purchase_orders_undelivered ON public.purchase_orders(seller_id,id)
 WHERE channel_snapshot IS DISTINCT FROM 'self' AND state<>'취소됨' AND (delivered_at IS NULL OR state='전달실패');

-- 위의 발주서에서 끝나지 않은 줄로 가는 길. 취소 이력이 많으면 PostgreSQL이 보낼 발주서를 실제보다 많게 어림해 줄 전체를 훑는다.
CREATE INDEX po_lines_open ON public.po_lines(seller_id,batch_id,order_item_id)
 WHERE ended_at IS NULL;

-- 열린 클레임을 찾는 길. 있는 q05_claims는 닫힌 클레임도 담아 판매자의 클레임을 모두 지난다.
CREATE INDEX claims_open ON public.claims(seller_id,order_item_id)
 WHERE closed_at IS NULL;

-- migrate:down
SET LOCAL ROLE sellerorder_owner;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
-- DROP INDEX의 잠금으로 처음부터 모두 잠근다. up의 SHARE는 저장과만 부딪히지만 이 잠금은 읽기와도 부딪히고, 홈 읽기는 주문을 클레임보다 먼저 읽으므로 up과 달리 주문이 먼저다.
LOCK TABLE public.order_items,public.purchase_orders,public.po_lines,public.claims,public.state_events IN ACCESS EXCLUSIVE MODE;
DROP INDEX public.claims_open;
DROP INDEX public.po_lines_open;
DROP INDEX public.purchase_orders_undelivered;
DROP INDEX public.order_items_option_source;
DROP INDEX public.order_items_cancel_confirmed;
DROP INDEX public.state_events_batch_delivered;
