BEGIN;

CREATE TABLE product_inventory (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE RESTRICT,
  stock_quantity INTEGER NOT NULL CHECK (stock_quantity >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES product_inventory(product_id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL,
  previous_quantity INTEGER CHECK (previous_quantity >= 0),
  new_quantity INTEGER NOT NULL CHECK (new_quantity >= 0),
  quantity_change INTEGER,
  requested_quantity INTEGER NOT NULL CHECK (requested_quantity >= 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 100),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  changed_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (movement_type = 'opening' AND previous_quantity IS NULL AND quantity_change IS NULL AND requested_quantity = new_quantity)
    OR (previous_quantity IS NOT NULL AND quantity_change IS NOT NULL AND quantity_change = new_quantity - previous_quantity AND (
      (movement_type = 'restock' AND requested_quantity > 0 AND quantity_change = requested_quantity)
      OR (movement_type = 'remove' AND requested_quantity > 0 AND quantity_change = -requested_quantity)
      OR (movement_type = 'correction' AND requested_quantity = new_quantity)
    ))
  )
);

CREATE INDEX idx_inventory_movements_product_time ON inventory_movements(product_id, created_at DESC, id);
CREATE INDEX idx_inventory_movements_time ON inventory_movements(created_at DESC, id);

COMMIT;
