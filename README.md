# VyaparBill — Digital Billing & Inventory

A fast, keyboard-first **Digital Billing and Inventory** web application built for traditional shopkeepers (pharmacy, books, stationery, grocery, general retail, or any retail seller) transitioning from paper and calculators.

---

## Tech Stack

- **Frontend (`frontend/`)**: React 19, Vite 6, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), Tailwind CSS v4, Shadcn UI, TanStack Query, React Hook Form + Zod, `decimal.js`, Recharts
- **Lazy-Loaded Modules**: Three.js (`Product3DModal.tsx`), `jspdf` (`pdfGenerator.ts`), `xlsx` (`csvExcel.ts`)
- **Backend (`backend/`)**: FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT (`httpOnly` refresh cookie + in-memory access token)
- **Database & Storage**: Supabase PostgreSQL (local SQLite fallback for dev), Cloudinary WebP image storage (local inline `< 200 KB` WebP fallback)
- **Free-Tier Hosting**: Vercel + Serverless Proxy (`frontend/api/[...path].ts` same-site `/api/*` proxy & `frontend/vercel.json`) + Render Free Web Service (`render.yaml`)

---

## Project Structure

```text
├── AGENTS.md                 # Engineering & security rules
├── context.md                # Living project context (< 1,500 words)
├── README.md
├── render.yaml               # Render Free Web Service blueprint
├── docs/
│   ├── api-contract.md       # FastAPI endpoint specifications
│   └── deployment.md         # $0 free-tier deployment guide (Supabase + Cloudinary + Render + Vercel)
├── backend/
│   ├── alembic/              # Database migrations
│   ├── app/
│   │   ├── api/routes/       # auth, settings, products, bills, held_bills, customers, purchases, dashboard, media
│   │   ├── core/             # config, security (PBKDF2 + JWT)
│   │   ├── db/               # SQLAlchemy models, session, seed
│   │   ├── schemas/          # Pydantic v2 request/response models
│   │   └── services/         # Cloudinary signed upload service
│   └── tests/                # pytest API & integration suite
└── frontend/
    ├── api/[...path].ts      # Vercel Serverless same-site reverse proxy
    ├── vercel.json           # Vercel Vite build & SPA rewrites
    └── src/
        ├── app/              # AppShell, Router, Role Guards
        ├── components/ui/    # Shared UI primitives
        ├── features/         # auth, setup, billing, invoices, inventory, pricing, stock, history, customers, dashboard, reports, settings, viewer3d
        ├── i18n/             # en.json + useTranslation()
        └── lib/              # api client + mockRouter, decimal.js money math, IndexedDB persistence, WebP compressor
```

---

## Key Features

- **Keyboard-First New Bill (`/bill`)**:
  - `F2` search/barcode scan, `ArrowUp`/`ArrowDown` + `Enter` to add & edit quantity, `F4` customer, `F8` hold/resume bill, `F9` save bill, `Esc` close modals.
  - **Select from Inventory**: Direct clickable product grid with category filter pills.
  - **Quick Item**: Bill unregistered items on the fly with an option to save to inventory.
  - **Bill Safety**: Unfinished carts auto-save to IndexedDB; UUID v4 `Idempotency-Key` prevents duplicate bills on retries; cold-start `"Starting up..."` banner after `2.5s`.
- **Multi-Shop Auth**:
  - Public **Create Shop (Sign Up)** via **Mobile Number or Gmail**, isolating each shop's inventory, bills, customers, and staff.
  - **Role Enforcement (`Admin` vs `Cashier`)**: Cashiers cannot view cost prices, gross profit, profit reports, or Settings, and cannot edit item prices unless granted `canEditPrice` by Admin.
- **Inventory & Pricing**:
  - Table & Image Grid views, pharmacy batch/expiry (FEFO) & book ISBN/author fields, CSV/Excel import & export, Margin vs Markup calculator, WebP `< 200 KB` compression, and lazy Three.js 3D preview.
- **Invoices & History**:
  - Print layouts for **A4**, **80mm**, and **58mm** thermal paper + client-side browser PDF download (`jspdf`). Cost and profit are never rendered on customer invoices.
  - Bill cancellation, partial/full item returns, Purchase / Add Stock, Customer Credit Ledger, Dashboard KPIs + 2 Recharts charts, and Reports.

---

## Local Development

### 1. Backend (FastAPI)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # Optional: add Supabase DATABASE_URL, CLOUDINARY_URL, RESEND_API_KEY
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
cp .env.example .env   # Uses VITE_USE_MOCKS=false & VITE_API_PROXY_TARGET=http://127.0.0.1:8002
npm run dev -- --port 5173
```

Open `http://localhost:5173`.
- **Demo Admin**: `admin` / `password`
- **Demo Cashier**: `cashier` / `password`
- Or click **Create Shop** to register a new shop with your Mobile No. or Gmail.

---

## Testing

```bash
# Backend tests
cd backend && ./.venv/bin/pytest -v

# Frontend typecheck, unit/integration tests, and production build
cd frontend && npm run typecheck && npm run test && npm run build
```

---

## Documentation
- [API Contract](docs/api-contract.md)
- [Free-Tier Deployment Guide](docs/deployment.md)
