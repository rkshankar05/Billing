# FastAPI Backend Contract (`VITE_USE_MOCKS=false`)

All requests go through `src/lib/api/client.ts` with `credentials: 'include'` (for `httpOnly` refresh cookie) and `Authorization: Bearer <in-memory-jwt>`. All data is isolated per `shop_id`.

## Auth
- `POST /api/auth/signup`
  - Request: `{ ownerName, shopName, identifier (mobile or Gmail/email), password, shopCategory }`
  - Response: `{ accessToken, user }` + `Set-Cookie: vyapar_refresh_token=...; HttpOnly; SameSite=Lax`
- `POST /api/auth/login`
  - Request: `{ identifier (mobile, Gmail/email, or username), password }`
  - Response: `{ accessToken, user }` + `Set-Cookie: vyapar_refresh_token=...`
- `POST /api/auth/refresh` -> `{ accessToken, user }`
- `POST /api/auth/logout` -> `{ ok: true }`

## Settings, Staff & Integrations
- `GET /api/settings` -> `ShopSettings`
- `PUT /api/settings` (Admin only) -> `ShopSettings`
- `GET /api/users` (Admin only) -> `AuthUser[]` (scoped to `shop_id`)
- `POST /api/users` (Admin only) -> `AuthUser` (`{ name, identifier, password, canEditPrice }`)
- `PATCH /api/users/:id` (Admin only) -> `AuthUser`
- `GET /api/system/integrations` (Admin only) -> `{ databaseEngine, supabaseDbConfigured, cloudinaryConfigured }`
- `POST /api/system/clear-data` (Admin only) -> Request: `{ confirmText: "CLEAR", includeStaff?: boolean }` -> `{ clearedProducts, clearedBills, clearedCustomers, clearedPurchases, clearedHeldBills, clearedCategories, clearedStaff }`

## Media Storage (Cloudinary + Local Fallback)
- `POST /api/media/upload` (`multipart/form-data`, `file` field)
  - Compresses on client to WebP `< 200 KB`; backend signs & uploads to Cloudinary when `CLOUDINARY_*` env vars are set, or returns inline WebP data URL locally.
  - Response: `{ url, publicId, storage, bytes }`

## Products / Inventory
- `GET /api/products/categories` -> `string[]` (active shop's own created categories only)
- `POST /api/products/categories` -> Request: `{ name }` -> `{ category, categories }`
- `PUT /api/products/categories` (Admin only) -> Request: `{ oldName, newName, productType? }` -> `{ oldName, newName, updatedProducts, categories }` (renames category and cascades `category` + optional `productType` to matching products)
- `DELETE /api/products/categories?name=...` (Admin only) -> `{ deleted, clearedProducts, categories }`
- `GET /api/products?q=&category=&stockFilter=&page=&pageSize=` -> `PaginatedResponse<Product>` (`costPrice` stripped for `cashier`)
- `POST /api/products` -> `Product`
- `PUT /api/products/:id` -> `Product`
- `DELETE /api/products/:id` (Admin only) -> `{ ok: true }`
- `POST /api/products/import` -> Request: `{ products: ProductIn[], mode?: "create" | "upsert" }` -> `{ imported, updated, skipped, errors }`

## Billing & Held Bills
- `POST /api/bills` (`Idempotency-Key: <uuid-v4>`) -> `Bill` (`grossProfit` stripped for `cashier`)
- `GET /api/bills?q=&status=&page=&pageSize=` -> `PaginatedResponse<Bill>`
- `POST /api/bills/:id/cancel` -> `Bill`
- `POST /api/bills/:id/return` -> `Bill`
- `GET /api/held-bills`, `POST /api/held-bills`, `DELETE /api/held-bills/:id`

## Customers, Stock & Dashboard
- `GET /api/customers?q=&page=&pageSize=` -> `PaginatedResponse<Customer>`
- `GET /api/customers/:id/ledger` -> `{ entries, bills }`
- `POST /api/customers/:id/payments` -> `{ customer, entry }`
- `GET /api/purchases`, `POST /api/purchases` -> `StockPurchase`
- `GET /api/dashboard` -> `DashboardSummary`
