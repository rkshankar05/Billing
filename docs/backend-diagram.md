# Backend Architecture & Request Flow Diagram (`backend/`)

## 1. FastAPI Service & Storage Architecture

```mermaid
flowchart TD
    Client["Frontend / Vercel Same-Site Proxy (/api/*)"] --> FastAPI["FastAPI App (app/main.py)"]
    FastAPI --> CORS["CORSMiddleware (COOKIE_SECURE + CORS_ORIGINS)"]
    FastAPI --> Deps["Auth & Role Dependencies (deps.py: get_current_user, require_admin)"]

    Deps --> RAuth["routes/auth.py (/login, /signup, /otp/*, /refresh, /switch-shop)"]
    Deps --> RProd["routes/products.py (/products, /categories CRUD, /import)"]
    Deps --> RPur["routes/purchases.py (/purchases)"]
    Deps --> RBill["routes/bills.py (/bills, Idempotency-Key, Stock Safety)"]
    Deps --> RCust["routes/customers.py (/customers, /ledger)"]
    Deps --> RRep["routes/reports.py & routes/dashboard.py"]
    Deps --> RSet["routes/settings.py (/settings, /system/clear-data)"]
    Deps --> RMed["routes/media.py (/media/upload)"]

    RAuth --> OTP["otp_service.py"]
    OTP -->|"SMTP_PORT 587 (STARTTLS) / 465 (SSL)"| SMTP["smtplib.SMTP / SMTP_SSL (IPv4-preferred)"]

    RMed --> Cloud["cloudinary_service.py (Cloudinary CDN)"]
    RSet --> Cloud

    RAuth --> DB[("PostgreSQL (Supabase Pooler) / SQLite (Local)")]
    RProd --> DB
    RPur --> DB
    RBill --> DB
    RCust --> DB
    RRep --> DB
    RSet --> DB
```

## 2. Category Cascade, CSV Import & Stock Purchase Data Flow

```mermaid
sequenceDiagram
    participant UI as Frontend (Admin)
    participant Prod as routes/products.py
    participant Pur as routes/purchases.py
    participant DB as SQLAlchemy Session

    Note over UI,DB: 1. Category Rename & Type Cascade
    UI->>Prod: PUT /api/products/categories {oldName, newName, productType?}
    Prod->>DB: Update ShopSettings.custom_categories_json
    Prod->>DB: Bulk-update Product.category (+ product_type if set) for shop_id
    Prod-->>UI: {oldName, newName, updatedProducts, categories}

    Note over UI,DB: 2. CSV / Excel Import (Create or Upsert)
    UI->>Prod: POST /api/products/import {products[], mode}
    Prod->>Prod: _safe_decimal() & per-row validation (no 500 on bad row)
    alt mode == "upsert" and barcode/name matches
        Prod->>DB: Increment stock_qty & update prices/hsn_code
    else new product
        Prod->>DB: Insert Product + _ensure_custom_category()
    end
    Prod-->>UI: {imported, updated, skipped, errors[]}

    Note over UI,DB: 3. Stock Purchase
    UI->>Pur: POST /api/purchases {supplierName, invoiceRef, items[]}
    Pur->>Pur: Validate qty >= 1 & Decimal(costPrice/sellingPrice)
    Pur->>DB: Increment Product.stock_qty, update cost/selling, insert StockPurchase
    Pur-->>UI: StockPurchaseOut (totalCost hidden for Cashier)
```
