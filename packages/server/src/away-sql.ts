// DB.md §28의 승인된 네 문장. 원문과의 일치는 계약 시험에서 검증한다.
export const awaySql = {
  'home-open': `INSERT INTO seller_home_visits AS v (seller_id, last_opened_at)
VALUES (:seller, clock_timestamp())
ON CONFLICT (seller_id) DO UPDATE SET
  last_opened_at = greatest(v.last_opened_at, excluded.last_opened_at),
  (period_start_at, period_end_at, sent_day_counts, shipped_day_counts, confirmed_at) = (
    SELECT CASE WHEN n.away THEN v.last_opened_at ELSE v.period_start_at END,
           CASE WHEN n.away THEN excluded.last_opened_at ELSE v.period_end_at END,
           CASE WHEN n.away THEN NULL ELSE v.sent_day_counts END,
           CASE WHEN n.away THEN NULL ELSE v.shipped_day_counts END,
           CASE WHEN n.away THEN NULL ELSE v.confirmed_at END
    FROM (SELECT (excluded.last_opened_at AT TIME ZONE 'Asia/Seoul')::date
               - (v.last_opened_at AT TIME ZONE 'Asia/Seoul')::date >= 2 AS away) n)`,
  'home-count': `WITH p AS MATERIALIZED (
  SELECT v.seller_id, v.period_start_at AS since, v.period_end_at AS until,
         (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date AS last_day
  FROM seller_home_visits v
  WHERE v.seller_id = :seller AND v.sent_day_counts IS NULL
    AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date
), sent AS (
  SELECT e.occurred_at
  FROM p
  JOIN state_events e ON e.seller_id = p.seller_id AND e.transition_id = 'TRN-ORD-08'
   AND e.occurred_at >= p.since AND e.occurred_at < p.until
  JOIN fulfillment_runs r ON r.seller_id = e.seller_id AND r.id = e.fulfillment_id
  WHERE NOT EXISTS (  -- 이 상품주문을 처음 보낸 것
      SELECT 1 FROM fulfillment_runs r0
      JOIN state_events e0 ON e0.seller_id = r0.seller_id AND e0.fulfillment_id = r0.id AND e0.transition_id = 'TRN-ORD-08'
      WHERE r0.seller_id = r.seller_id AND r0.order_item_id = r.order_item_id
        AND (e0.occurred_at, e0.id) < (e.occurred_at, e.id))
    AND EXISTS (  -- 자동 차수가 연결된 공급처로 저절로 나감
      SELECT 1 FROM po_lines l
      JOIN purchase_orders b ON b.seller_id = l.seller_id AND b.id = l.batch_id
       AND b.mode_snapshot = 'automatic' AND b.channel_snapshot = 'trade_link'
      JOIN state_events d ON d.seller_id = b.seller_id AND d.batch_id = b.id
       AND d.transition_id = 'TRN-PO-06' AND d.transaction_id = e.transaction_id
      WHERE l.seller_id = r.seller_id AND l.fulfillment_id = r.id
        AND NOT EXISTS (  -- 전달될 때까지 판매자가 눌러 옮긴 적이 없음
          SELECT 1 FROM state_events o
          WHERE o.seller_id = b.seller_id AND o.batch_id = b.id AND o.actor_type = 'owner'
            AND o.from_state <> o.to_state AND o.aggregate_version <= d.aggregate_version))
), shipped AS (
  SELECT e.occurred_at
  FROM p
  JOIN state_events e ON e.seller_id = p.seller_id AND e.transition_id IN ('TRN-ORD-24', 'TRN-ORD-27')
   AND e.occurred_at >= p.since AND e.occurred_at < p.until AND e.actor_type <> 'owner'
  JOIN fulfillment_runs r ON r.seller_id = e.seller_id AND r.id = e.fulfillment_id
  JOIN order_items i ON i.seller_id = r.seller_id AND i.id = r.order_item_id
  JOIN sales_sources c ON c.seller_id = i.seller_id AND c.id = i.sales_source_id AND c.kind <> 'manual'
  WHERE NOT EXISTS (  -- 이 상품주문의 발송처리를 처음 확인한 것
      SELECT 1 FROM fulfillment_runs r0
      JOIN state_events e0 ON e0.seller_id = r0.seller_id AND e0.fulfillment_id = r0.id AND e0.to_state = '발송처리완료'
      WHERE r0.seller_id = r.seller_id AND r0.order_item_id = r.order_item_id
        AND (e0.occurred_at, e0.id) < (e.occurred_at, e.id))
    AND EXISTS (  -- 마지막 올리기가 저절로 시작됐고, 그때의 송장을 판매자가 넣지 않음
      SELECT 1
      FROM (SELECT u.transition_id, u.actor_type, u.recorded_at FROM state_events u
            WHERE u.seller_id = e.seller_id AND u.fulfillment_id = e.fulfillment_id
              AND u.to_state = '송장반영중' AND u.aggregate_version < e.aggregate_version
            ORDER BY u.aggregate_version DESC LIMIT 1) up
      CROSS JOIN LATERAL (SELECT s.source FROM shipments s
            WHERE s.seller_id = e.seller_id AND s.fulfillment_id = e.fulfillment_id AND s.created_at <= up.recorded_at
            ORDER BY s.revision DESC LIMIT 1) s
      WHERE up.transition_id = 'TRN-ORD-20' AND up.actor_type <> 'owner'
        AND s.source IN ('trade_link', 'portal', 'platform'))
), days AS (
  SELECT f.kind, greatest(1, 8 - (p.last_day - (f.occurred_at AT TIME ZONE 'Asia/Seoul')::date)) AS slot, count(*)::integer AS n
  FROM p CROSS JOIN (SELECT 'sent' AS kind, occurred_at FROM sent UNION ALL SELECT 'shipped', occurred_at FROM shipped) f
  GROUP BY 1, 2
), counted AS (
  SELECT array_agg(coalesce(a.n, 0) ORDER BY s) AS sent, array_agg(coalesce(b.n, 0) ORDER BY s) AS shipped
  FROM generate_series(1, 8) s
  LEFT JOIN days a ON a.kind = 'sent' AND a.slot = s
  LEFT JOIN days b ON b.kind = 'shipped' AND b.slot = s
)
UPDATE seller_home_visits v SET sent_day_counts = c.sent, shipped_day_counts = c.shipped
FROM p CROSS JOIN counted c
WHERE v.seller_id = p.seller_id AND v.period_end_at = p.until AND v.sent_day_counts IS NULL`,
  'home-read': `SELECT v.last_opened_at, v.period_start_at, v.period_end_at, v.sent_day_counts, v.shipped_day_counts, v.confirmed_at,
       to_char(v.period_end_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') AS notice_day,
       CASE WHEN v.period_end_at IS NULL OR v.confirmed_at IS NOT NULL
              OR (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date <> (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date THEN '안내없음'
            WHEN v.sent_day_counts IS NULL THEN '세지못함'
            WHEN 0 = ALL (v.sent_day_counts || v.shipped_day_counts) THEN '안내없음'
            ELSE '안내중' END AS notice_state
FROM seller_home_visits v
WHERE v.seller_id = :seller`,
  'home-confirm': `UPDATE seller_home_visits v SET confirmed_at = coalesce(v.confirmed_at, clock_timestamp())
WHERE v.seller_id = :seller AND v.sent_day_counts IS NOT NULL
  AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = CAST(:notice_day AS date)
  AND (v.period_end_at AT TIME ZONE 'Asia/Seoul')::date = (clock_timestamp() AT TIME ZONE 'Asia/Seoul')::date`,
} as const;
