import { sql, type RawBuilder } from "kysely";
import type { TenantContext } from "./transaction.ts";

// DB.md §22의 식을 글자까지 그대로 옮긴 것이다. 시험이 문서와 같은지 견준다. 고치려면 문서부터 고친다.
/** §22.5 판매 중 판정. option_id가 NULL인 줄이 상품의 판정이다. */
export const onSaleSql = `WITH line AS MATERIALIZED (
  -- 판매처 줄이 있는 옵션마다 한 줄. 한 곳이라도 팔면 true
  SELECT r.sale_option_id AS option_id,
         bool_or(l.missing_since IS NULL
           AND coalesce(l.sale_status_raw <> ALL (:stopped::text[]), true)) AS selling
  FROM mapping_rules r
  JOIN sales_listings l ON l.seller_id = r.seller_id AND l.id = r.listing_id AND l.retired_at IS NULL
  JOIN sales_sources s ON s.seller_id = l.seller_id AND s.id = l.sales_source_id
   AND s.retired_at IS NULL AND s.kind <> 'manual'
  WHERE r.seller_id = :seller AND r.retired_at IS NULL
  GROUP BY r.sale_option_id
), direct AS MATERIALIZED (
  -- 직접·SNS 주문이 연결된 적이 있는 옵션
  SELECT DISTINCT i.sale_option_id AS option_id
  FROM order_items i
  JOIN sales_sources s ON s.seller_id = i.seller_id AND s.id = i.sales_source_id AND s.kind = 'manual'
  WHERE i.seller_id = :seller AND i.sale_option_id IS NOT NULL
), judged AS (
  -- 활성 상품의 활성 옵션. 판매처 줄이 있으면 그 판정을, 없으면 직접 주문이 있었는지를 쓴다
  SELECT o.product_id, o.id AS option_id, coalesce(l.selling, d.option_id IS NOT NULL) AS on_sale
  FROM sale_options o
  JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id AND p.retired_at IS NULL
  LEFT JOIN line l ON l.option_id = o.id
  LEFT JOIN direct d ON d.option_id = o.id
  WHERE o.seller_id = :seller AND o.retired_at IS NULL
), by_product AS (
  SELECT j.product_id, bool_or(j.on_sale) AS on_sale
  FROM judged j
  GROUP BY j.product_id
)
SELECT p.id AS product_id, NULL::uuid AS option_id, coalesce(b.on_sale, false) AS on_sale
FROM products p
LEFT JOIN by_product b ON b.product_id = p.id
WHERE p.seller_id = :seller
UNION ALL
SELECT j.product_id, j.option_id, j.on_sale
FROM judged j`;
/** §22.6 발주 준비 네 칸. */
export const preparationSql = `WITH target AS (
  SELECT o.id AS option_id, o.product_id,
         coalesce(o.supplier_override_id, p.default_supplier_id) AS supplier_id,
         coalesce(o.schedule_override_id, p.default_schedule_id) AS schedule_id
  FROM sale_options o
  JOIN products p ON p.seller_id = o.seller_id AND p.id = o.product_id
  WHERE o.seller_id = :seller AND o.id = ANY (:on_sale_options::uuid[])
), counted_elsewhere AS (
  -- 열린 매칭 필요가 가리키는 옵션. 판매 줄이 있으면 활성 규칙만 본다
  SELECT CASE WHEN i.listing_id IS NULL THEN i.sale_option_id ELSE r.sale_option_id END AS option_id
  FROM fulfillment_runs f
  JOIN order_items i ON i.seller_id = f.seller_id AND i.id = f.order_item_id
  LEFT JOIN mapping_rules r ON r.seller_id = i.seller_id AND r.listing_id = i.listing_id AND r.retired_at IS NULL
  WHERE f.seller_id = :seller AND f.state = '매칭필요' AND f.ended_at IS NULL
  UNION
  -- 지금 공급처의 품목명이 빠진 양식 필수 칸 비어 있음이 열린 옵션
  SELECT i.sale_option_id
  FROM exceptions e
  JOIN po_exclusion_template_columns c ON c.seller_id = e.seller_id AND c.exception_id = e.id
  JOIN supplier_template_versions v ON v.seller_id = c.seller_id AND v.id = c.template_version_id
  JOIN order_items i ON i.seller_id = e.seller_id AND i.id = e.cause_id
  -- 대체 공급처나 옛 공급처에서 빠진 이름은 이 옵션의 준비와 다른 일이다
  JOIN target t ON t.option_id = i.sale_option_id AND t.supplier_id = c.supplier_id
  CROSS JOIN LATERAL jsonb_array_elements(v.column_specs) x
  WHERE e.seller_id = :seller AND e.kind = 'template_required_missing' AND e.cause_domain = 'order_item'
    AND e.state NOT IN ('해결됨', '자동해소됨')
    AND (x ->> 'position')::int = c.column_position AND x ->> 'binding' = 'supplier_item_name'
), waiting AS (
  -- 지금 기다리는 주문의 공급처와 상품, 그 옵션이 "공급처와 같게"인지. 조건은 서버가 이미 골랐다
  SELECT r.supplier_id, u.product_id, coalesce(u.schedule_override_id, y.default_schedule_id) IS NULL AS follows
  FROM unnest(:waiting_items::uuid[]) AS i(id)
  JOIN order_items n ON n.seller_id = :seller AND n.id = i.id
  JOIN fulfillment_runs r ON r.seller_id = n.seller_id AND r.order_item_id = n.id AND r.ended_at IS NULL
  JOIN sale_options u ON u.seller_id = n.seller_id AND u.id = n.sale_option_id
  JOIN products y ON y.seller_id = u.seller_id AND y.id = u.product_id
)
SELECT t.option_id, t.product_id,
       NOT EXISTS (SELECT 1 FROM option_components c
                   WHERE c.seller_id = :seller AND c.sale_option_id = t.option_id) AS sku_missing,
       t.supplier_id IS NULL OR (
         SELECT count(DISTINCT k.supplier_id) FROM option_components c JOIN skus k ON k.seller_id = c.seller_id AND k.id = c.sku_id
         WHERE c.seller_id = :seller AND c.sale_option_id = t.option_id) > 1 AS supplier_missing,
       NOT EXISTS (SELECT 1 FROM product_schedules s
                   JOIN schedule_slots q ON q.seller_id = s.seller_id AND q.schedule_id = s.id
                   WHERE s.seller_id = :seller AND s.id = coalesce(t.schedule_id, d.schedule_id)
                     AND s.enabled AND q.enabled AND q.retired_at IS NULL)
       OR (d.schedule_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM schedule_slots q
                           WHERE q.seller_id = :seller AND q.schedule_id = d.schedule_id
                             AND q.enabled AND q.retired_at IS NULL)) AS schedule_missing,
       -- "발주 시각이 없어 기다리는 주문"에서 세는지. 시각 하나로 함께 풀리는 것만 참이다
       coalesce(CASE
         -- 공급처의 시각을 모두 끔: 그 공급처에 할 일이 열려 있으면 공급처의 옵션 모두
         WHEN d.schedule_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM schedule_slots z
                              WHERE z.seller_id = :seller AND z.schedule_id = d.schedule_id
                                AND z.enabled AND z.retired_at IS NULL)
           THEN EXISTS (SELECT 1 FROM exceptions w
               WHERE w.seller_id = :seller AND w.kind = 'dispatch_time_missing' AND w.cause_domain = 'supplier'
                 AND w.cause_id = t.supplier_id AND w.state NOT IN ('해결됨', '자동해소됨'))
         -- 따로 정한 시각을 씀: 그 상품에 기다리는 주문이 있을 때만. 어느 공급처의 주문인지는 묻지 않는다
         WHEN t.schedule_id IS NOT NULL THEN t.product_id IN (SELECT product_id FROM waiting)
         -- 공급처와 같게: 지금 공급처에 이 상품의 주문이나 "공급처와 같게"인 옵션의 주문이 기다릴 때
         ELSE (t.supplier_id, t.product_id) IN (SELECT supplier_id, product_id FROM waiting)
              OR t.supplier_id IN (SELECT supplier_id FROM waiting WHERE follows)
       END, false) AS schedule_counted_elsewhere,
       EXISTS (SELECT 1 FROM suppliers s
               JOIN supplier_template_versions v ON v.seller_id = s.seller_id AND v.id = s.current_template_version_id
               CROSS JOIN LATERAL jsonb_array_elements(v.column_specs) x
               WHERE s.seller_id = :seller AND s.id = t.supplier_id
                 AND x ->> 'binding' = 'supplier_item_name' AND (x ->> 'required')::boolean)
         AND NOT EXISTS (SELECT 1 FROM sale_option_supplier_items n
                         WHERE n.seller_id = :seller AND n.sale_option_id = t.option_id
                           AND n.supplier_id = t.supplier_id) AS supplier_item_name_missing,
       EXISTS (SELECT 1 FROM counted_elsewhere c WHERE c.option_id = t.option_id) AS excluded
FROM target t
LEFT JOIN supplier_dispatch_sources d ON d.seller_id = :seller AND d.supplier_id = t.supplier_id`;
/** §22.6 상품마다 발주 준비가 됐는지. :preparation 자리에 위의 식이 들어간다. */
export const readyProductsSql = `SELECT n.product_id,
       bool_and(NOT (n.sku_missing OR n.supplier_missing OR n.schedule_missing OR n.supplier_item_name_missing)) AS dispatch_ready
FROM (
:preparation
) n
GROUP BY n.product_id`;
/** §22.7 판매 중이고 발주 준비가 된 상품 가운데 할 일이 없는 상품 수. 하나라도 확인하지 못했으면 NULL이다. */
export const remainingSql = `SELECT CASE WHEN
    (SELECT count(DISTINCT c.dataset) = 3 AND bool_and(c.state = 'complete')
     FROM read_snapshot_coverage c
     WHERE c.seller_id = :seller AND c.snapshot_id = :snapshot AND c.dataset IN ('products', 'tasks', 'dispatches'))
    AND NOT EXISTS (SELECT 1 FROM read_snapshot_products p
                    WHERE p.seller_id = :seller AND p.snapshot_id = :snapshot
                      AND (p.on_sale IS NULL OR p.on_sale AND p.dispatch_ready IS NULL))
    AND NOT EXISTS (SELECT 1 FROM read_snapshot_dispatches d
                    WHERE d.seller_id = :seller AND d.snapshot_id = :snapshot AND (NOT d.sent OR d.batch_state = '전달실패') AND d.batch_state <> '취소됨'
                      AND d.scheduled_at < (SELECT s.work_to FROM read_snapshots s WHERE s.seller_id = :seller AND s.id = :snapshot)
                      AND coalesce(d.channel_snapshot, '') NOT IN ('trade_link', 'manual', 'self')
                      AND EXISTS (SELECT 1 FROM read_snapshot_dispatch_items i
                                  WHERE i.seller_id = :seller AND i.snapshot_id = :snapshot AND i.batch_id = d.batch_id))
  THEN (SELECT count(*) FROM (
          SELECT p.product_id FROM read_snapshot_products p
          WHERE p.seller_id = :seller AND p.snapshot_id = :snapshot AND p.on_sale AND p.dispatch_ready
          EXCEPT
          SELECT b.product_id FROM read_snapshot_tasks t
          CROSS JOIN LATERAL unnest(t.product_ids) AS b(product_id)
          WHERE t.seller_id = :seller AND t.snapshot_id = :snapshot) free)
  END AS remaining`;

/**
 * "나머지 N개"를 숫자로 내는 조건은 여기 하나다. 새 할 일을 전부 세기 전에는 N이 실제보다 커서 확인하지 못함으로 낸다(§22.4·§22.7).
 * inventory는 재고 네 종류(T277-126), orderPreparation은 "발주 준비 안 됨"(T277-291)을 서버가 만들 때 연다. 둘 다 열려야 한다.
 * 닫힌 동안에는 판매 중도, 발주 준비가 됐는지도 구하지 않는다. 통계가 없는 표에서 몇 초가 걸리는데(§22.10) 읽는 곳이 없다. 저장하는 on_sale과 dispatch_ready는 NULL(모름)이다.
 */
export interface TaskSources { inventory: boolean; orderPreparation: boolean }
export const currentSources: TaskSources = { inventory: false, orderPreparation: false };
export const countsRemaining = (sources: TaskSources) => sources.inventory && sources.orderPreparation;

/** 확인된 판매중지 원문값. 뜻을 확인한 값이 아직 없다(§22.5). */
export const stoppedStatuses: string[] = [];

/** 문서의 :이름을 값으로 묶는다. 값은 늘 bind parameter로 가고, 이미 묶은 식(:preparation)은 식으로 들어간다. */
export function documented<T>(text: string, values: Record<string, unknown>): RawBuilder<T> {
  const parts = text.split(/(?<!:):([a-z_]+)/).map((part, index) => {
    if (index % 2 === 0) return sql.raw(part);
    if (!(part in values)) throw new Error(`묶지 않은 이름: ${part}`);
    return sql`${values[part]}`;
  });
  return sql<T>`${sql.join(parts, sql.raw(""))}`;
}

/** 홈 스냅샷과 대시보드가 함께 쓰는 판매·준비 판정. 판매 중인 상품에만 ready 값이 있다(DB.md §22.5·§22.6). */
export async function readProductReadiness({ tx, sellerId }: TenantContext) {
  const judged = (await documented<{ product_id: string; option_id: string | null; on_sale: boolean }>(onSaleSql, { seller: sellerId, stopped: stoppedStatuses }).execute(tx)).rows;
  const onSaleOptions = judged.flatMap(row => row.option_id !== null && row.on_sale ? [row.option_id] : []);
  // M은 빠진 칸만 보므로 기다리는 주문 집합에 좌우되지 않는다.
  const preparation = documented(preparationSql, { seller: sellerId, on_sale_options: onSaleOptions, waiting_items: [] });
  const ready = (await documented<{ product_id: string; dispatch_ready: boolean }>(readyProductsSql, { preparation }).execute(tx)).rows;
  return { onSale: new Map(judged.flatMap(row => row.option_id === null ? [[row.product_id, row.on_sale]] : [])),
    ready: new Map(ready.map(row => [row.product_id, row.dispatch_ready])) };
}
