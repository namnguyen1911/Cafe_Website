# Sau Luc Coffee Roastery

A full-stack e-commerce website for a family-owned coffee roastery. Customers can browse products, manage a cart, save shipping addresses, and place orders using cash on delivery (COD) or Stripe Checkout.

**Live site:** [Sau Luc Coffee Roastery](https://sauluc-coffee-roastery.vercel.app/)

**Author:** Nam Nguyen

**Demo seller account:** test@gmail.com - saulucocffeeroastery123

## Features

- **Storefront:** Product browsing, customer accounts, saved carts for signed-in users, checkout, and order history.
- **Seller Analytics:** Date ranges and previous-period comparisons, order-value charts, product rankings by units and merchandise value, and PNG/CSV chart exports. Order value is not collected revenue; eligible COD orders can be unpaid.
- **Order Management:** Search, combined filters, sorting, pagination, filtered CSV, and a details drawer with shipping information and purchase-time prices.
- **Inventory:** Opening counts, restocks, removals, corrections, low-stock alerts, movement history, and filtered CSV. An uncounted item is distinct from zero stock. Zero stock disables sales; a positive stock adjustment enables sales only if the seller selects Item Availability.
- **Product Management:** Sellers can add or edit products and manage product images and sales availability.

## Architecture

React, Vite, and Tailwind CSS power the frontend. The Express API uses `pg` to connect to PostgreSQL, hosted on Neon in deployment. Cloudinary serves product images, and Stripe handles online payments. Customer and seller sessions use separate JWT cookies and CSRF tokens.

The project migrated from MongoDB to a normalized PostgreSQL schema. Carts, product descriptions, product images, and order lines are stored in related tables. Order lines preserve purchase-time product names and prices. Inventory balances and movement history are saved in one transaction per stock adjustment.

## Local setup

1. Install Node.js, npm, and PostgreSQL 16 or newer. The analytics query uses timezone-aware PostgreSQL time buckets.
2. Create an empty development database. From `server`, apply the migration files in numeric order. For an existing database, back it up and apply **only** migrations it has not already received.

```powershell
psql -h localhost -U postgres -d cafe_website -v ON_ERROR_STOP=1 -f .\sql\001_init.sql
psql -h localhost -U postgres -d cafe_website -v ON_ERROR_STOP=1 -f .\sql\002_normalize_schema.sql
psql -h localhost -U postgres -d cafe_website -v ON_ERROR_STOP=1 -f .\sql\003_drop_legacy_cart_and_product_columns.sql
psql -h localhost -U postgres -d cafe_website -v ON_ERROR_STOP=1 -f .\sql\004_add_product_inventory.sql
psql -h localhost -U postgres -d cafe_website -v ON_ERROR_STOP=1 -f .\sql\005_disable_sales_at_zero_stock.sql
```

3. Configure `server/.env` locally. Never commit credentials.

| Variables | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection used by the API. Use a pooled URL for the deployed Neon backend. |
| `JWT_SECRET`, `SELLER_EMAIL`, `SELLER_PASSWORD` | Session signing and seller login. Seller credentials are configured on the backend, not stored in the customer table. |
| `CLIENT_URL`, `CLIENT_URL_ALT` | Allowed frontend origins, including Stripe checkout return URLs. The alternate origin is optional if unused. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Required for product image uploads. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe payment and webhook credentials. Use test-mode credentials for development. |

4. Set `VITE_BACKEND_URL=http://localhost:4000` in `client/.env` for local development. Set `VITE_CURRENCY` to the display symbol you want. Frontend variables must not contain secrets.
5. Run the backend and frontend in separate PowerShell terminals:

```powershell
# From server
npm.cmd ci
npm.cmd start

# From client, in a second terminal
npm.cmd ci
npm.cmd run dev
```

Open the URL Vite prints, usually `http://localhost:5173`. Open `/seller` to sign in with your configured seller credentials.

## Deploy on Vercel

Use separate Vercel projects rooted at `client` and `server`. Set backend secrets in the backend project's Production environment, configure the frontend origin, and redeploy after changing variables. The client can use `VITE_BACKEND_URL=/` to send same-origin requests through the API rewrite in `client/vercel.json`. Adjust the rewrite if your backend hostname is different.

For Neon, use the direct connection for migrations and the pooled connection as the backend's `DATABASE_URL`. The frontend does not connect to the database. Configure Stripe's hosted webhook at `https://<backend-host>/stripe` and use that endpoint's signing secret.

## Testing

- From `client`: `node --test test/*.test.mjs` and `npm.cmd run build`.
- From `server`: `node --test test/dashboard.test.js test/inventory.test.js`. Database integration cases require an explicitly selected local test database. See `dashboard_demo_handoff.txt` and `inventory_handoff.txt` for test environment details.

## Current limitations

Inventory changes are manual: checkout does not deduct or reserve stock. Fulfillment tracking and a complete payment/refund ledger are not implemented. Guest carts do not persist through refresh; signed-in carts are stored in PostgreSQL.
