// 옮긴 기록 판을 적용하기 전에 세는 조회(DB.md §27.6.1). 문서와 같은지는 verify-supplier-switch-upgrade.ts가 본다.
export const preflight = `SELECT l.seller_id, l.batch_id, p.state AS batch_state, l.order_item_id, f.state AS run_state, l.supplier_id AS line_supplier_id, f.supplier_id AS run_supplier_id
FROM po_lines l
JOIN fulfillment_runs f ON f.seller_id = l.seller_id AND f.id = l.fulfillment_id
JOIN purchase_orders p ON p.seller_id = l.seller_id AND p.id = l.batch_id
WHERE l.ended_at IS NULL AND f.supplier_id IS DISTINCT FROM l.supplier_id
ORDER BY 1, 2, 4
`;
