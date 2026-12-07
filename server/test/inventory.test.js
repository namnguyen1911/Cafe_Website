import "dotenv/config";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import pg from "pg";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";

test("inventory migration and seller API preserve balances and history", { skip: !process.env.INVENTORY_TEST_DATABASE }, async () => {
  const url = new URL(process.env.DATABASE_URL_LOCAL || process.env.DATABASE_URL);
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  const target = process.env.INVENTORY_TEST_DATABASE;
  assert.match(target, /^cafe_inventory_test_[0-9]+$/);
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try { await admin.query('CREATE DATABASE ' + target + ' TEMPLATE template0'); }
  finally { await admin.end(); }
  url.pathname = "/" + target;
  process.env.DATABASE_URL = url.href;
  process.env.JWT_SECRET = "disposable-inventory-test-secret";
  process.env.SELLER_EMAIL = "inventory@example.test";
  const { pool } = await import("../configs/db.js");
  const { default: sellerRouter } = await import("../routes/sellerRoute.js");
  const app = express();
  app.use(express.json(), cookieParser(), sellerRouter);
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  try {
    for (const migration of ["001_init", "002_normalize_schema", "003_drop_legacy_cart_and_product_columns", "004_add_product_inventory", "005_disable_sales_at_zero_stock"]) {
      await pool.query(await readFile(new URL("../sql/" + migration + ".sql", import.meta.url), "utf8"));
    }
    await pool.query(`INSERT INTO products (id,name,price,offer_price,category,in_stock)
      VALUES ('p','Coffee',12,10,'Coffee',false), ('q','Tea',8,7,'Tea',true);
      INSERT INTO product_images(id,product_id,image_url,sort_order)
      VALUES ('i1','p','https://example.test/first',0), ('i2','p','https://example.test/second',1)`);
    const base = "http://127.0.0.1:" + server.address().port + "/inventory";
    const token = jwt.sign({ email: process.env.SELLER_EMAIL }, process.env.JWT_SECRET);
    const auth = { cookie: "sellerToken=" + token + "; sellerCsrfToken=test" };
    const write = { ...auth, "x-csrf-token": "test", "content-type": "application/json" };
    const adjust = (type, quantity, extras = {}, headers = write) => fetch(base + "/p/adjust", {
      method: "POST", headers, body: JSON.stringify({ requestId: crypto.randomUUID(), type, quantity, reason: "Test count", ...extras }),
    });
    const list = async () => (await fetch(base, { headers: auth })).json();
    assert.equal((await fetch(base)).status, 401);
    assert.equal((await adjust("opening", 10, {}, auth)).status, 403);
    assert.equal((await list()).summary.uncounted, 2);
    assert.equal((await adjust("restock", 2)).status, 409);
    assert.equal((await adjust("opening", 10)).status, 200);
    assert.equal((await adjust("remove", -1)).status, 400);
    const results = await Promise.all([adjust("remove", 7), adjust("remove", 7)]);
    assert.deepEqual(results.map((res) => res.status).sort(), [200, 409]);
    assert.equal((await list()).summary.low, 1);
    assert.equal((await adjust("correction", 5, { expectedQuantity: 10 })).status, 409);
    const requestId = crypto.randomUUID();
    assert.equal((await adjust("restock", 2, { requestId })).status, 200);
    assert.equal((await (await adjust("restock", 2, { requestId })).json()).replayed, true);
    assert.equal((await adjust("restock", 3, { requestId })).status, 409);
    await pool.query("ALTER TABLE inventory_movements ADD CHECK (reason <> 'forced failure')");
    assert.equal((await adjust("restock", 4, { reason: "forced failure" })).status, 500);
    assert.equal((await list()).summary.units, 5);
    assert.equal((await fetch(base + "/p/threshold", { method: "PATCH", headers: write, body: '{"threshold":2}' })).status, 200);
    const final = await list();
    assert.equal(final.summary.low, 0);
    assert.equal(final.products[0].status, "in");
    assert.equal(final.products[0].salesEnabled, false);
    assert.equal(final.products[0].image, "https://example.test/first");
    const history = await (await fetch(base + "/movements?productId=p", { headers: auth })).json();
    assert.equal(history.movements.length, 3);
    assert.equal(history.movements.find(({ type }) => type === "opening").before, null);
    await pool.query("UPDATE products SET in_stock = TRUE WHERE id = 'p'");
    assert.equal((await adjust("correction", 0, { expectedQuantity: 5 })).status, 200);
    const depleted = await list();
    assert.equal(depleted.summary.out, 1);
    assert.equal(depleted.products[0].salesEnabled, false);
    await assert.rejects(pool.query("UPDATE products SET in_stock = TRUE WHERE id = 'p'"), {
      constraint: "products_sales_require_positive_stock",
    });
    assert.equal((await adjust("restock", 3)).status, 200);
    assert.equal((await list()).products[0].salesEnabled, false);
    await pool.query("UPDATE products SET in_stock = TRUE WHERE id = 'p'");
    assert.equal((await list()).products[0].salesEnabled, true);
    assert.equal((await adjust("correction", 50, { expectedQuantity: 3, salesEnabled: false })).status, 200);
    assert.equal((await list()).products[0].salesEnabled, false);
    assert.equal((await adjust("correction", 0, { expectedQuantity: 50, salesEnabled: true })).status, 200);
    assert.equal((await list()).products[0].salesEnabled, false);
    assert.equal((await adjust("restock", 50, { salesEnabled: true })).status, 200);
    assert.equal((await list()).products[0].salesEnabled, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});
