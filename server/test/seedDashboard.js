import "dotenv/config";
import pg from "pg";

const target = "cafe_website_restore_test_1796500451516";
if (process.env.DASHBOARD_TEST_DATABASE !== target) throw new Error("Explicitly select the restored dashboard test database.");
const url = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("Expected local PostgreSQL.");
url.pathname = "/" + target;
const db = new pg.Client({ connectionString: url.href });
await db.connect();
try {
  const { rows: [connection] } = await db.query("SELECT current_database() AS name");
  if (connection.name !== target) throw new Error("Incorrect seed target.");
  await db.query("BEGIN");
  await db.query(`
    INSERT INTO products (id, name, price, offer_price, category, in_stock)
    SELECT 'dashboard-demo-p-' || n, kinds[1 + (n - 1) % 5] || ' Demo ' || n,
           5 + n % 16, 4 + n % 16, kinds[1 + (n - 1) % 5], n % 7 <> 0
    FROM generate_series(1, 100) n
    CROSS JOIN (VALUES (ARRAY['Coffee','Tea','Pastries','Snacks','Drinks'])) AS c(kinds)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO product_description_lines (id, product_id, line_order, content)
    SELECT 'dashboard-demo-d-' || n, 'dashboard-demo-p-' || n, 0, 'Synthetic analytics demo product'
    FROM generate_series(1, 100) n ON CONFLICT DO NOTHING;

    INSERT INTO users (id, name, first_name, last_name, email, password)
    SELECT 'dashboard-demo-u-' || n, 'Demo Buyer ' || n, 'Demo', 'Buyer ' || n,
           'dashboard-demo-' || n || '@example.test', '!fixture-account-no-login'
    FROM generate_series(1, 20) n ON CONFLICT (id) DO NOTHING;

    INSERT INTO addresses (id, user_id, first_name, last_name, email, street, city, state, zipcode, country, phone)
    SELECT 'dashboard-demo-a-' || n, 'dashboard-demo-u-' || n, 'Demo', 'Buyer ' || n,
           'dashboard-demo-' || n || '@example.test', 'Demo Street', 'Seattle', 'WA', '98101', 'US', '2065550100'
    FROM generate_series(1, 20) n ON CONFLICT (id) DO NOTHING;

    CREATE TEMP TABLE dashboard_seed_orders ON COMMIT DROP AS
    SELECT n, CASE WHEN n <= 80 THEN 1 + (n - 1) % 12 ELSE 1 + (n - 1) % 20 END AS buyer,
           date_trunc('day', now(), 'America/Los_Angeles') - (164 - n) * interval '8 hours' AS created,
           CASE WHEN n % 3 = 0 THEN 'COD' ELSE 'Online' END AS method,
           n % 3 <> 0 AND n % 8 <> 0 AS paid,
           CASE WHEN n % 3 <> 0 AND n % 16 = 0 THEN 'Payment failed'
                WHEN n % 3 <> 0 AND n % 8 = 0 THEN 'Payment pending' ELSE 'Order placed' END AS status
    FROM generate_series(1, 160) n;

    CREATE TEMP TABLE dashboard_seed_lines ON COMMIT DROP AS
    SELECT o.n, i.line, p.id, p.name, p.price, p.offer_price, 1 + (o.n * i.line) % 4 AS quantity
    FROM dashboard_seed_orders o CROSS JOIN generate_series(1, 2) AS i(line)
    JOIN products p ON p.id = 'dashboard-demo-p-' || (1 + (o.n * i.line + i.line) % 75);

    INSERT INTO orders (id, user_id, address_id, amount, status, payment_type, is_paid, created_at, updated_at)
    SELECT 'dashboard-demo-o-' || o.n, 'dashboard-demo-u-' || o.buyer, 'dashboard-demo-a-' || o.buyer,
           round(sum(l.offer_price * l.quantity) * 1.10, 2), o.status, o.method, o.paid, o.created, o.created
    FROM dashboard_seed_orders o JOIN dashboard_seed_lines l USING (n)
    GROUP BY o.n, o.buyer, o.status, o.method, o.paid, o.created ON CONFLICT (id) DO NOTHING;

    INSERT INTO order_items (id, order_id, product_id, product_name, unit_price, unit_offer_price, quantity, created_at)
    SELECT 'dashboard-demo-i-' || l.n || '-' || l.line, o.id,
           l.id, l.name, l.price, l.offer_price, l.quantity, o.created_at
    FROM dashboard_seed_lines l JOIN orders o ON o.id = 'dashboard-demo-o-' || l.n
    ON CONFLICT (id) DO NOTHING;
  `);
  const { rows: [counts] } = await db.query(`
    SELECT (SELECT count(*)::int FROM products WHERE id LIKE 'dashboard-demo-p-%') AS products,
           (SELECT count(*)::int FROM users WHERE id LIKE 'dashboard-demo-u-%') AS buyers,
           (SELECT count(*)::int FROM orders WHERE id LIKE 'dashboard-demo-o-%') AS orders,
           (SELECT count(*)::int FROM order_items WHERE id LIKE 'dashboard-demo-i-%') AS items
  `);
  if (counts.products !== 100 || counts.buyers !== 20 || counts.orders !== 160 || counts.items !== 320) {
    throw new Error("Unexpected demo fixture counts.");
  }
  await db.query("COMMIT");
  console.log(target, counts);
} catch (error) {
  await db.query("ROLLBACK");
  throw error;
} finally {
  await db.end();
}
