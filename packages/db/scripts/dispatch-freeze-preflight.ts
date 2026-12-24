// 발송 확정 빈틈 판을 적용하기 전에 세는 조회(DB.md §24.11). 문서와 같은지는 verify-dispatch-freeze.ts가 본다.
export const preflight = `SELECT 'sending' AS kind, p.seller_id, p.id AS batch_id, NULL::uuid AS order_item_id
FROM purchase_orders p WHERE p.state = '전송중' AND p.frozen_at IS NULL
UNION ALL
SELECT 'open_line', p.seller_id, p.id, i.order_item_id
FROM purchase_orders p CROSS JOIN LATERAL unnest(so_handoff_open_items(p.seller_id, p.id)) AS i(order_item_id)
WHERE p.state = '취소됨'
UNION ALL
SELECT 'assignment', p.seller_id, p.id, a.order_item_id
FROM purchase_orders p JOIN po_assignments a ON a.seller_id = p.seller_id AND a.batch_id = p.id
WHERE p.state = '취소됨'
ORDER BY 1, 2, 3, 4
`;
