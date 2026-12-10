# Free-of-Cost Production Deployment Guide (Supabase + Cloudinary + Render + Cloudflare Pages)

This stack runs at **$0/month** on free tiers with multi-shop isolation, `httpOnly` cookie auth, and cloud image storage.

## Architecture
- **Database**: Supabase Free PostgreSQL (500 MB database, Transaction Pooler)
- **Image Storage**: Cloudinary Free Tier (25 GB storage/bandwidth, WebP `< 200 KB` uploads)
- **Backend API**: Render Free Web Service (`backend/Dockerfile`, FastAPI + Alembic + SQLAlchemy)
- **Frontend + Same-Site Proxy**: Cloudflare Pages (`frontend/`) + Pages Function (`frontend/functions/api/[[path]].ts`)

---

## Step 1: Supabase PostgreSQL Project (Already Provisioned!)
A free-tier Supabase project has been created for you:
- **Project Name**: `VyaparBill` (`ap-south-1`, free tier)
- **Project Ref**: `kaymngnobcbpraqjloha`
- **API URL**: `https://kaymngnobcbpraqjloha.supabase.co`
- **Schema & RLS**: Already applied (`initial_multi_shop_schema` + `enable_rls_and_revoke_public_api_access`), with `alembic_version` stamped at `bc2d7926dfa5`.

To connect FastAPI to your live Supabase database:
1. Open [Supabase Dashboard -> Project Settings -> Database](https://supabase.com/dashboard/project/kaymngnobcbpraqjloha/settings/database).
2. Under **Connection string -> URI**, choose **Transaction pooler (port 6543)** and copy your URI with your database password:
   `postgresql://postgres.kaymngnobcbpraqjloha:<YOUR_DB_PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres`
3. Paste it as `DATABASE_URL` in `backend/.env` (locally) or Render environment variables (production).
   *(Note: `backend/app/core/config.py` and `session.py` automatically convert to `postgresql+psycopg://`, enforce `sslmode=require`, and set `prepare_threshold=None` for PgBouncer compatibility.)*

## Step 2: Connect Free Image Storage on Cloudinary
1. Create or open your free account at [cloudinary.com](https://cloudinary.com).
2. From the **Programmable Media Dashboard**, copy your 1-line **API Environment variable**:
   `CLOUDINARY_URL=cloudinary://<API_KEY>:<API_SECRET>@<CLOUD_NAME>`
3. Paste `CLOUDINARY_URL` into `backend/.env` (locally) or Render environment variables (production).
   *(Alternatively, set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` individually.)*

## Step 3: Deploy FastAPI Backend (Render Free Tier)
1. Push this repo to GitHub.
2. On [render.com](https://render.com), click **New -> Blueprint** (uses `render.yaml`).
3. Set the environment variables:
   - `DATABASE_URL`: your Supabase Transaction Pooler URI
   - `CORS_ORIGINS`: your Cloudflare Pages URL (e.g., `https://vyaparbill.pages.dev`)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
4. Render builds `backend/Dockerfile`, runs `alembic upgrade head` against Supabase Postgres, seeds initial demo users if empty, and starts `uvicorn`.

## Step 4: Deploy Frontend (Cloudflare Pages Free Tier)
1. On [dash.cloudflare.com](https://dash.cloudflare.com), go to **Workers & Pages -> Create -> Pages -> Connect to Git**.
2. Build settings:
   - **Root directory**: `frontend`
   - **Build command**: `npm run build`
   - **Build output directory**: `dist`
3. Environment variables:
   - `VITE_USE_MOCKS` = `false`
   - `BACKEND_ORIGIN` = your Render URL (e.g., `https://vyaparbill-api.onrender.com`)
4. Deploy! Verify in **Settings -> Cloud Integrations** that both **Supabase PostgreSQL** and **Cloudinary Connected** show green badges.
