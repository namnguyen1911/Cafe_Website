BEGIN;

ALTER TABLE users DROP COLUMN cart_items;

ALTER TABLE products
  DROP COLUMN description,
  DROP COLUMN image;

COMMIT;
