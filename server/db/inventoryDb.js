import { pool } from "../configs/db.js";
import { createHttpError } from "../utils/http.js";

export const listInventory = async () => {
  const { rows } = await pool.query(`
    SELECT p.id, p.name, p.category, p.offer_price AS price, p.in_stock AS "salesEnabled",
           i.stock_quantity AS quantity, i.low_stock_threshold AS threshold, i.updated_at AS "updatedAt",
           img.image_url AS image,
           CASE WHEN i.stock_quantity IS NULL THEN 'uncounted'
                WHEN i.stock_quantity = 0 THEN 'out'
                WHEN i.stock_quantity <= i.low_stock_threshold THEN 'low' ELSE 'in' END AS status
    FROM products p LEFT JOIN product_inventory i ON i.product_id = p.id
    LEFT JOIN LATERAL (
      SELECT image_url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1
    ) img ON TRUE ORDER BY p.name, p.id`);
  return rows;
};

export const listMovements = async (productId, type) => {
  const { rows } = await pool.query(`
    SELECT m.id, m.product_id AS "productId", p.name, m.movement_type AS type,
           m.previous_quantity AS before, m.new_quantity AS after, m.quantity_change AS change,
           m.reason, m.note, m.changed_by AS actor, m.created_at AS "createdAt"
    FROM inventory_movements m JOIN products p ON p.id = m.product_id
    WHERE ($1::text IS NULL OR m.product_id = $1) AND ($2::text IS NULL OR m.movement_type = $2)
    ORDER BY m.created_at DESC, m.id LIMIT 50`, [productId, type]);
  return rows;
};

export async function adjustInventory(productId, { requestId, type, quantity, reason, note, expectedQuantity, salesEnabled }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const product = await client.query("SELECT id FROM products WHERE id = $1 FOR NO KEY UPDATE", [productId]);
    if (!product.rowCount) throw createHttpError(404, "Product not found.");
    const { rows: [previous] } = await client.query(`SELECT product_id, movement_type, requested_quantity, reason, note, previous_quantity
      FROM inventory_movements WHERE id = $1`, [requestId]);
    if (previous) {
      if (previous.product_id !== productId || previous.movement_type !== type || previous.requested_quantity !== quantity
          || previous.reason !== reason || previous.note !== note || (type === "correction" && previous.previous_quantity !== expectedQuantity)) {
        throw createHttpError(409, "This adjustment request ID was already used.");
      }
      await client.query("COMMIT");
      return { replayed: true };
    }
    const { rows: [current] } = await client.query("SELECT stock_quantity FROM product_inventory WHERE product_id = $1 FOR UPDATE", [productId]);
    if (Boolean(current) === (type === "opening")) throw createHttpError(409, current ? "Stock has already been counted." : "Record an opening count first.");
    const before = current?.stock_quantity ?? null;
    if (type === "correction" && before !== expectedQuantity) throw createHttpError(409, "Stock changed. Reload before correcting the count.");
    const after = type === "restock" ? before + quantity : type === "remove" ? before - quantity : quantity;
    if (after < 0 || after > 2147483647) throw createHttpError(409, "Adjustment would put stock outside the allowed range.");
    await client.query(`INSERT INTO product_inventory(product_id, stock_quantity) VALUES ($1, $2)
      ON CONFLICT (product_id) DO UPDATE SET stock_quantity = EXCLUDED.stock_quantity, updated_at = NOW()`, [productId, after]);
    await client.query(`INSERT INTO inventory_movements(id, product_id, movement_type, previous_quantity, new_quantity,
      quantity_change, requested_quantity, reason, note, changed_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [requestId, productId, type, before, after, before === null ? null : after - before, quantity, reason, note, process.env.SELLER_EMAIL]);
    const appliedAvailability = salesEnabled === undefined ? undefined : salesEnabled && after > 0;
    if (appliedAvailability !== undefined) {
      await client.query("UPDATE products SET in_stock = $2, updated_at = NOW() WHERE id = $1 AND in_stock IS DISTINCT FROM $2",
        [productId, appliedAvailability]);
    }
    await client.query("COMMIT");
    return { replayed: false, salesEnabled: appliedAvailability };
  } catch (error) {
    await client.query("ROLLBACK");
    if (error.code === "23505") throw createHttpError(409, "This adjustment request ID was already used.");
    throw error;
  } finally {
    client.release();
  }
}

export async function updateThreshold(productId, threshold) {
  const result = await pool.query(`UPDATE product_inventory SET low_stock_threshold = $2, updated_at = NOW()
    WHERE product_id = $1`, [productId, threshold]);
  if (!result.rowCount) throw createHttpError(404, "Record an opening count first.");
}
