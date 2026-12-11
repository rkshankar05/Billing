# Frontend Architecture & Wireframe Diagram (`frontend/`)

## 1. Component & Data Flow Architecture

```mermaid
flowchart TD
    User(["Shopkeeper / Cashier"]) --> App["App.tsx (BrowserRouter + QueryClientProvider)"]
    App --> Auth["AuthContext (In-Memory JWT + Shop Settings)"]
    App --> Shell["AppShell (Sidebar, Shop Switcher, Role Guard)"]

    Shell --> Login["LoginPage (Password / 6-Digit OTP / Signup)"]
    Shell --> Dash["DashboardPage (Admin Metrics & Low Stock)"]
    Shell --> Bill["NewBillPage (Keyboard-First POS + IndexedDB Drafts)"]
    Shell --> Inv["InventoryPage (Products, Categories, CSV/Excel)"]
    Shell --> Stock["AddStockPage (Searchable Purchase & Restock)"]
    Shell --> Hist["BillHistoryPage (Print / PDF / Return)"]
    Shell --> Cust["CustomersPage (Udhar / Credit Ledger)"]
    Shell --> Rep["ReportsPage (Sales, GST & Profit CSV)"]
    Shell --> Set["SettingsPage (Shop Profile, GST, Staff, Clear DB)"]

    Inv --> CatModal["Edit Category Modal (Rename + Item Type Cascade)"]
    Inv --> ImpModal["ImportInventoryModal (Template, Mode, Preview)"]
    Inv --> ProdModal["ProductFormModal (Add / Edit + Cloudinary)"]
    Inv --> Viewer3D["LazyProduct3DModal (three.js)"]

    Bill --> Print["InvoicePrintView / pdfGenerator (jspdf)"]

    Auth --> ApiClient["src/lib/api/client.ts (Cold-Start >2.5s + Idempotency)"]
    Inv --> ApiClient
    Stock --> ApiClient
    Bill --> ApiClient
    ApiClient -->|"VITE_USE_MOCKS=true"| Mock["mockRouter.ts + IndexedDB"]
    ApiClient -->|"VITE_USE_MOCKS=false"| Proxy["/api/* (Vite Dev Proxy / Vercel api/[...path].ts)"]
```

## 2. Inventory & Stock Wireframe Flow

```mermaid
flowchart LR
    subgraph InventoryPage
        Toolbar["Toolbar: + Add Product | Pricing Calc | Import CSV/Excel | Export CSV/Excel"]
        CatBar["Your Categories Bar: All | [Category Pill + Edit Pencil + Delete X] | + Create"]
        Table["Product Table / Grid: Name | Category | Price | Cost(Admin) | Margin(Admin) | Tax | Stock"]
    end

    subgraph ImportInventoryModal
        T1["1. Download Sample CSV/Excel Template"]
        T2["2. Select .csv / .xlsx / .xls"]
        T3["3. Mode: Add New vs Update Matching Barcode/Name"]
        T4["4. Preview Valid Rows & Row Errors -> Import"]
        T1 --> T2 --> T3 --> T4
    end

    subgraph EditCategoryModal
        E1["Category Name Input"]
        E2["Optional Item Type Dropdown (cascades to items)"]
        E1 --> E2
    end

    subgraph AddStockPage
        S1["Supplier Name & Invoice Ref"]
        S2["Debounced Product/Barcode Search (>100 items)"]
        S3["Line Items: Qty | Cost(Admin) | Selling(Admin) | Batch | Expiry"]
        S4["Live Total Purchase Cost -> Save Stock Entry"]
        S1 --> S2 --> S3 --> S4
    end

    Toolbar --> ImportInventoryModal
    CatBar --> EditCategoryModal
```
