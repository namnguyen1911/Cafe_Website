import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import express from "express";
import cookieParser from "cookie-parser";
import sellerRouter from "../routes/sellerRoute.js";
import { dashboardSql } from "../db/dashboardDb.js";
import { dashboardPeriods, dashboardTimezone } from "../utils/dashboardPeriods.js";

test("calendar presets, business-local dates and invalid input", () => {
  const now = new Date("2026-12-01T03:00:00Z"); // Still November 30 in Los Angeles.
  const month = dashboardPeriods({ preset: "thisMonth" }, now);
  assert.equal(month.start, "2026-11-01");
  assert.equal(month.endExclusive, "2026-12-01");
  assert.equal(month.previousStart, "2026-10-01");
  assert.equal(dashboardPeriods({ preset: "all" }, now).previousStart, null);
  assert.equal(dashboardPeriods({ compare: "false" }, now).previousStart, null);
  for (const [startDate, endDate] of [["2026-02-30", "2026-03-01"], ["2026-11-02", "2026-11-01"], ["2026-11-01", "2026-12-01"]]) {
    assert.equal(dashboardPeriods({ preset: "custom", startDate, endDate }, now), null);
  }
});

test("dashboard route rejects unauthenticated requests", async () => {
  const app = express();
  app.use(cookieParser(), sellerRouter);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/dashboard`);
    assert.equal(response.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("PostgreSQL dashboard reconciles controlled fixtures", { skip: !process.env.DASHBOARD_TEST_DATABASE }, async () => {
  const url = new URL(process.env.DATABASE_URL_LOCAL || process.env.DATABASE_URL);
  const name = process.env.DASHBOARD_TEST_DATABASE;
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && /_test(?:_\d+)?$/.test(name));
  url.pathname = "/" + name;
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query("BEGIN");
    for (const table of ["orders", "order_items", "users", "products", "product_images"]) {
      await db.query(`CREATE TEMP TABLE ${table} ON COMMIT DROP AS TABLE public.${table} WITH NO DATA`);
    }
    await db.query(`
      INSERT INTO users (id,name) VALUES ('a','Customer A'), ('b','Customer B');
      INSERT INTO products (id,name,category,in_stock,offer_price) VALUES ('p','New name','Coffee',true,99), ('z','Zero','Coffee',false,5);
      INSERT INTO product_images (product_id,image_url,sort_order) VALUES ('p','second',1), ('p','first',0);
      INSERT INTO orders (id,user_id,amount,status,payment_type,is_paid,created_at) VALUES
        ('prior','a',8,'Order placed','COD',false,'2026-10-31T07:00:00Z'),
        ('cod','a',22,'Order placed','COD',false,'2026-11-01T07:00:00Z'),
        ('paid','b',11,'Order placed','Online',true,'2026-11-02T07:59:59Z'),
        ('unpaid','b',99,'Order placed','Online',false,'2026-11-01T08:00:00Z'),
        ('failed','b',99,'Payment failed','Online',false,'2026-11-01T09:00:00Z'),
        ('canceled','b',99,'Cancelled','COD',false,'2026-11-01T10:00:00Z'),
        ('next','b',99,'Order placed','COD',false,'2026-11-02T08:00:00Z');
      INSERT INTO order_items (id,order_id,product_id,product_name,quantity,unit_offer_price) VALUES
        ('i1','cod','p','Old name',1,3), ('i2','cod','p','Old name',2,3), ('i3','paid','z','Premium snapshot',1,10);
    `);
    async function report(day) {
      const p = dashboardPeriods({ preset: "custom", startDate: day, endDate: day }, new Date("2026-11-05T12:00:00Z"));
      const { rows } = await db.query(dashboardSql, [p.start, p.endExclusive, p.previousStart, p.previousEnd, p.now, p.grain, dashboardTimezone, p.partial]);
      return rows[0].dashboard;
    }
    const d = await report("2026-11-01");
    assert.deepEqual(d.summary.current, { totalOrders: 5, totalOrderValue: "33.00", averageOrderValue: "16.50", totalBuyers: 2, totalUnitsOrdered: 4, pendingFulfillment: null });
    assert.equal(d.summary.previous.totalOrderValue, "8.00");
    assert.equal(d.ordersByStatus.reduce((n, x) => n + x.count, 0), 5);
    assert.equal(d.paymentMethods.reduce((n, x) => n + x.count, 0), 5);
    assert.deepEqual(d.customerDistribution, [{ label: "new", count: 1 }, { label: "returning", count: 1 }]);
    assert.equal(d.salesByCategory[0].value, "19.00");
    assert.equal(d.bestSellingProducts[0].name, "Old name");
    assert.equal(d.bestSellingProducts[0].image, "first");
    assert.deepEqual(d.topProductsByValue.map(({ id, value }) => [id, value]), [["z", "10.00"], ["p", "9.00"]]);
    assert.equal(d.topCustomers[0].orderValue, "22.00");
    assert.equal(d.salesPerformance.filter((x) => x.period === "current").length, 25);
    assert.ok(d.salesPerformance.some((x) => Number(x.value) === 0));
    const empty = await report("2026-11-03");
    assert.equal(empty.summary.current.totalOrders, 0);
    assert.equal(empty.summary.current.averageOrderValue, "0");
    assert.deepEqual(empty.bestSellingProducts, []);
    assert.deepEqual(empty.topProductsByValue, []);
  } finally {
    await db.query("ROLLBACK");
    await db.end();
  }
});
