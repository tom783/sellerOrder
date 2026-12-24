// 저장한 스냅샷 행만으로 남은 주문과 오늘 보낸 주문을 내는 조회(DB.md §24.12). 문서와 같은지는 verify-snapshot-remaining.ts가 본다.
export const documented = `WITH base AS (
  SELECT s.work_to - interval '24 hours' AS day_from, s.work_to AS day_to,
    (SELECT count(*) > 0 AND bool_and(c.state = 'complete') FROM read_snapshot_coverage c
     WHERE c.seller_id = s.seller_id AND c.snapshot_id = s.id AND c.dataset = 'dispatches') AS known
  FROM read_snapshots s WHERE s.seller_id = :seller AND s.id = :snapshot
), stored AS (
  SELECT d.batch_id, i.order_item_id, i.remaining, d.scheduled_at < b.day_to AS due,
    (NOT d.sent OR d.batch_state = '전달실패') AND d.batch_state <> '취소됨' AS to_send,
    d.sent AND d.delivered_at >= b.day_from AND d.delivered_at < b.day_to AS sent_today
  FROM base b
  JOIN read_snapshot_dispatches d ON d.seller_id = :seller AND d.snapshot_id = :snapshot
  LEFT JOIN read_snapshot_dispatch_items i ON i.seller_id = d.seller_id AND i.snapshot_id = d.snapshot_id AND i.batch_id = d.batch_id
  WHERE d.channel_snapshot IS DISTINCT FROM 'self'
)
SELECT x.batch_id,
  CASE WHEN b.known AND count(*) FILTER (WHERE x.to_send AND x.order_item_id IS NOT NULL AND x.remaining IS NULL) = 0
    THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.to_send AND x.remaining) END AS remaining_orders,
  CASE WHEN b.known THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.sent_today) END AS sent_today_orders
FROM base b JOIN stored x ON x.to_send OR x.sent_today
GROUP BY x.batch_id, b.known
UNION ALL
SELECT NULL,
  CASE WHEN b.known AND count(*) FILTER (WHERE x.to_send AND x.due AND x.order_item_id IS NOT NULL AND x.remaining IS NULL) = 0
    THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.to_send AND x.due AND x.remaining) END,
  CASE WHEN b.known THEN count(DISTINCT x.order_item_id) FILTER (WHERE x.sent_today) END
FROM base b LEFT JOIN stored x ON true
GROUP BY b.known
ORDER BY 1 NULLS LAST
`;

/** 적용하기 전에 세는 조회(DB.md §24.12). owner로 실행한다. 앱 역할은 0건으로 보인다. 둘 다 0이어야 한다. */
export const futureTimes = `SELECT
  (SELECT count(*) FROM purchase_orders WHERE delivered_at > clock_timestamp()) AS future_deliveries,
  (SELECT count(*) FROM po_lines WHERE ended_at > clock_timestamp()) AS future_line_ends
`;
