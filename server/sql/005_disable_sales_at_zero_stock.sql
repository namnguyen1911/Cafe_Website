BEGIN;

CREATE FUNCTION disable_sales_at_zero_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE products SET in_stock = FALSE, updated_at = NOW()
  WHERE id = NEW.product_id AND in_stock;
  RETURN NEW;
END;
$$;

CREATE TRIGGER inventory_disable_sales_at_zero
AFTER INSERT OR UPDATE OF stock_quantity ON product_inventory
FOR EACH ROW WHEN (NEW.stock_quantity = 0)
EXECUTE FUNCTION disable_sales_at_zero_stock();

CREATE FUNCTION prevent_sales_at_zero_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM product_inventory WHERE product_id = NEW.id AND stock_quantity = 0) THEN
    RAISE EXCEPTION 'Restock the product before enabling sales.'
      USING ERRCODE = '23514', CONSTRAINT = 'products_sales_require_positive_stock';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER products_prevent_sales_at_zero
BEFORE UPDATE OF in_stock ON products
FOR EACH ROW WHEN (NEW.in_stock)
EXECUTE FUNCTION prevent_sales_at_zero_stock();

UPDATE products p SET in_stock = FALSE, updated_at = NOW()
FROM product_inventory i
WHERE i.product_id = p.id AND i.stock_quantity = 0 AND p.in_stock;

COMMIT;
