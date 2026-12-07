import { adjustInventory, listInventory, listMovements, updateThreshold } from "../db/inventoryDb.js";
import { createHttpError } from "../utils/http.js";

const types = ["opening", "restock", "remove", "correction"];
const integer = (value) => Number.isInteger(value) && value >= 0 && value <= 2147483647;
const handler = (fn) => async (req, res) => {
  try {
    return res.json({ success: true, ...await fn(req) });
  } catch (error) {
    if (!error.status) console.error("Inventory operation failed:", error.code || error.name);
    return res.status(error.status || 500).json({ success: false, message: error.status ? error.message : "Inventory operation failed." });
  }
};

export const getInventory = handler(async () => {
  const products = await listInventory();
  const summary = { total: products.length, units: 0, low: 0, out: 0, uncounted: 0 };
  for (const product of products) {
    summary.units += product.quantity ?? 0;
    if (product.status !== "in") summary[product.status]++;
  }
  return { products, summary };
});

export const getMovements = handler(async ({ query }) => {
  const { productId, type } = query;
  if ((productId !== undefined && (typeof productId !== "string" || !productId || productId.length > 200))
      || (type !== undefined && !types.includes(type))) throw createHttpError(400, "Invalid movement filter.");
  const movements = await listMovements(productId ?? null, type ?? null);
  return { movements };
});

export const postAdjustment = handler(async ({ params, body }) => {
  const { requestId, type, quantity, reason, note = "", expectedQuantity, salesEnabled } = body ?? {};
  if (typeof requestId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId)
      || !types.includes(type) || !integer(quantity) || (["restock", "remove"].includes(type) && quantity === 0)
      || typeof reason !== "string" || !reason.trim() || reason.trim().length > 100
      || typeof note !== "string" || note.trim().length > 500 || (type === "correction" && !integer(expectedQuantity))
      || (salesEnabled !== undefined && typeof salesEnabled !== "boolean")) {
    throw createHttpError(400, "Enter a valid quantity and reason.");
  }
  return adjustInventory(params.productId, { requestId, type, quantity, reason: reason.trim(), note: note.trim(), expectedQuantity, salesEnabled });
});

export const patchThreshold = handler(async ({ params, body }) => {
  if (!integer(body?.threshold)) throw createHttpError(400, "Threshold must be a nonnegative whole number.");
  await updateThreshold(params.productId, body.threshold);
});
