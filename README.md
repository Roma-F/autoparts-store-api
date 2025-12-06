# Autoparts Store API (Diploma Prototype)

Express + TypeScript backend with SQLite to demonstrate core flows for an auto parts store: search, fitment, cart validation, orders, mock payments, and manual imports.

## Getting started

1. Install dependencies: `npm install`
2. Reset and seed database (creates `data/app.db`): `npm run db:reset`
3. Start in dev mode: `npm run dev` (port 3000 by default)

Create a `.env` from `.env.example` to override defaults (PORT, JWT_SECRET, DB_PATH, IMPORT_CRON, IMPORT_DIR).

Demo users: `customer@example.com` / `password`, `manager@example.com` / `password`.

## Key endpoints

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/profile`
- `GET /api/catalog/tree`
- `GET /api/search?q=123-ABC`
- `GET /api/products/:sku`, `GET /api/vin/:vin`
- `POST /api/cart/validate` body `{items:[{sku,qty,modificationId?}]}` 
- `POST /api/orders` (auth) → `POST /api/payments/authorize`
- Admin (manager role): `GET /api/admin/orders`, `PATCH /api/admin/orders/:id`, `POST /api/admin/import` (body `{xml}`), `POST /api/admin/products`

Cron placeholder: `IMPORT_CRON` env controls scheduled import log hook.

## Imports and cron

- Import XML shape: `<import><products><item sku="..." brand="..." category="..."><name>...</name><price currency="RUB">900</price><stock qty="5"/></item></products></import>`.
- Cron uses `IMPORT_CRON` (default `0 2 * * *`) and scans `IMPORT_DIR` (default `data/imports`). Place files into `data/imports/pending/*.xml`; processed files move to `data/imports/processed`, failures to `data/imports/failed`.
- Manual import: `POST /api/admin/import` with body `{ "xml": "<import>..." }` (manager token required). You can also drop files into the pending folder to be picked up by cron.

## Notes

- SQLite schema and seed live in `src/db.ts`. Data directory is created automatically.
- Import expects XML shape `<import><products><item sku="..." brand="..." category="..."><name>...</name><price currency="RUB">900</price><stock qty="5"/></item></products></import>`.
