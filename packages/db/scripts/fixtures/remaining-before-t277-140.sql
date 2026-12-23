-- T277-125의 나머지 N 식(DB.md §22.7, 3481d91). 새 식과 결과를 비교하는 데만 쓴다.
SELECT CASE WHEN
    (SELECT count(DISTINCT c.dataset) = 2 AND bool_and(c.state = 'complete')
     FROM read_snapshot_coverage c
     WHERE c.seller_id = $1 AND c.snapshot_id = $2 AND c.dataset IN ('products', 'tasks'))
    AND NOT EXISTS (SELECT 1 FROM read_snapshot_products p
                    WHERE p.seller_id = $1 AND p.snapshot_id = $2 AND p.on_sale IS NULL)
  THEN (SELECT count(*) FROM (
          SELECT p.product_id FROM read_snapshot_products p
          WHERE p.seller_id = $1 AND p.snapshot_id = $2 AND p.on_sale
          EXCEPT
          SELECT b.product_id FROM read_snapshot_tasks t
          CROSS JOIN LATERAL unnest(t.product_ids) AS b(product_id)
          WHERE t.seller_id = $1 AND t.snapshot_id = $2) free)
  END AS remaining
