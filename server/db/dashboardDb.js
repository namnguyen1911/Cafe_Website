import { pool } from "../configs/db.js";
import { dashboardTimezone } from "../utils/dashboardPeriods.js";

export const dashboardSql = `
WITH bounds AS (
  SELECT $1::date::timestamp AT TIME ZONE $7 AS start_at,
         LEAST($2::date::timestamp AT TIME ZONE $7, $5::timestamptz) AS end_at,
         $3::date::timestamp AT TIME ZONE $7 AS previous_start,
         $4::date::timestamp AT TIME ZONE $7 AS previous_end
), periods AS (
  SELECT 'current' AS period, start_at, end_at FROM bounds
  UNION ALL
  SELECT 'previous', previous_start,
         CASE WHEN $8::boolean THEN LEAST(previous_end, previous_start + (end_at - start_at))
              ELSE previous_end END
  FROM bounds WHERE previous_start IS NOT NULL
), classified AS (
  SELECT id, user_id, amount, status, payment_type, created_at,
         (payment_type = 'COD' OR (payment_type = 'Online' AND is_paid))
         AND lower(status) NOT IN ('canceled', 'cancelled', 'payment failed', 'payment init failed') AS eligible
  FROM orders
), scoped AS (
  SELECT p.period, o.id, o.user_id, o.amount, o.status, o.payment_type, o.created_at, o.eligible
  FROM periods p JOIN classified o ON o.created_at < p.end_at
    AND (p.start_at IS NULL OR o.created_at >= p.start_at)
), lines AS (
  SELECT s.period, s.created_at, i.id, i.product_id, i.product_name, i.quantity,
         i.quantity * i.unit_offer_price AS value
  FROM scoped s JOIN order_items i ON i.order_id = s.id WHERE s.eligible
), summary AS (
  SELECT p.period, count(s.id) AS "totalOrders",
         COALESCE(sum(s.amount) FILTER (WHERE s.eligible), 0)::text AS "totalOrderValue",
         COALESCE(round(avg(s.amount) FILTER (WHERE s.eligible), 2), 0)::text AS "averageOrderValue",
         count(DISTINCT s.user_id) FILTER (WHERE s.eligible) AS "totalBuyers",
         COALESCE((SELECT sum(l.quantity) FROM lines l WHERE l.period = p.period), 0) AS "totalUnitsOrdered",
         NULL::integer AS "pendingFulfillment"
  FROM periods p LEFT JOIN scoped s USING (period) GROUP BY p.period
), current_orders AS (
  SELECT user_id, amount, status, payment_type, created_at, eligible FROM scoped WHERE period = 'current'
), buyer_history AS (
  SELECT user_id, min(created_at) AS first_purchase FROM classified WHERE eligible GROUP BY user_id
), buyer_groups AS (
  SELECT CASE WHEN h.first_purchase < b.start_at THEN 'returning' ELSE 'new' END AS label, count(*) AS count
  FROM (SELECT DISTINCT user_id FROM current_orders WHERE eligible) buyers
  JOIN buyer_history h USING (user_id) CROSS JOIN bounds b GROUP BY 1
), product_totals AS (
  SELECT product_id, (array_agg(product_name ORDER BY created_at DESC, id))[1] AS name,
         sum(quantity) AS units, sum(value) AS value
  FROM lines WHERE period = 'current' GROUP BY product_id
), catalog AS (
  SELECT p.id, p.category,
         (SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1) AS image
  FROM products p
), series AS (
  SELECT p.period, bucket AS bucket_at, COALESCE(t.value, 0)::text AS value
  FROM periods p
  CROSS JOIN LATERAL generate_series(
    date_trunc($6, COALESCE(p.start_at, (SELECT min(created_at) FROM current_orders)), $7),
    p.end_at - interval '1 microsecond',
    CASE $6 WHEN 'hour' THEN interval '1 hour' WHEN 'day' THEN interval '1 day'
      WHEN 'week' THEN interval '1 week' WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END,
    $7
  ) bucket
  LEFT JOIN (
    SELECT period, date_trunc($6, created_at, $7) AS bucket_at, sum(amount) AS value
    FROM scoped WHERE eligible GROUP BY 1, 2
  ) t ON t.period = p.period AND t.bucket_at = bucket
)
SELECT jsonb_build_object(
  'periods', (SELECT jsonb_object_agg(period, jsonb_build_object('startAt', start_at, 'endAtExclusive', end_at)) FROM periods),
  'summary', (SELECT jsonb_object_agg(period, to_jsonb(s) - 'period') FROM summary s),
  'salesPerformance', COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY period, bucket_at) FROM series s), '[]'),
  'ordersByStatus', COALESCE((SELECT jsonb_agg(x ORDER BY x.label) FROM (SELECT status AS label, count(*) FROM current_orders GROUP BY status) x), '[]'),
  'paymentMethods', COALESCE((SELECT jsonb_agg(x ORDER BY x.label) FROM (SELECT payment_type AS label, count(*) FROM current_orders GROUP BY payment_type) x), '[]'),
  'customerDistribution', (SELECT jsonb_agg(jsonb_build_object('label', g.label, 'count', COALESCE(b.count, 0)) ORDER BY g.label)
    FROM (VALUES ('new'), ('returning')) g(label) LEFT JOIN buyer_groups b USING (label)),
  'salesByCategory', COALESCE((SELECT jsonb_agg(x ORDER BY x.label) FROM (
    SELECT COALESCE(NULLIF(trim(c.category), ''), 'Uncategorized') AS label, sum(t.value)::text AS value
    FROM product_totals t LEFT JOIN catalog c ON c.id = t.product_id GROUP BY 1
  ) x), '[]'),
  'bestSellingProducts', COALESCE((SELECT jsonb_agg(x ORDER BY x.units DESC, x.id) FROM (
    SELECT t.product_id AS id, t.name, t.units, t.value::text AS value, c.image
    FROM product_totals t LEFT JOIN catalog c ON c.id = t.product_id ORDER BY t.units DESC, t.product_id LIMIT 5
  ) x), '[]'),
  'topProductsByValue', COALESCE((SELECT jsonb_agg(to_jsonb(x) - 'sort_value' ORDER BY x.sort_value DESC, x.id) FROM (
    SELECT t.product_id AS id, t.name, c.image, t.units, t.value::text AS value, t.value AS sort_value
    FROM product_totals t LEFT JOIN catalog c ON c.id = t.product_id ORDER BY t.value DESC, t.product_id LIMIT 5
  ) x), '[]'),
  'topCustomers', COALESCE((SELECT jsonb_agg(to_jsonb(x) - 'sort_value' ORDER BY x.sort_value DESC, x.id) FROM (
    SELECT s.user_id AS id, u.name, count(*) AS "orderCount", sum(s.amount)::text AS "orderValue",
           round(avg(s.amount), 2)::text AS "averageOrderValue", max(s.created_at) AS "lastOrderAt",
           sum(s.amount) AS sort_value
    FROM current_orders s JOIN users u ON u.id = s.user_id WHERE s.eligible
    GROUP BY s.user_id, u.name ORDER BY sort_value DESC, s.user_id LIMIT 5
  ) x), '[]')
) AS dashboard`;

export async function findDashboard(period) {
  const { rows: [{ dashboard }] } = await pool.query(dashboardSql, [
    period.start, period.endExclusive, period.previousStart, period.previousEnd,
    period.now, period.grain, dashboardTimezone, period.partial,
  ]);
  return dashboard;
}
