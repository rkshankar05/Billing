# VyaparBill — GitHub & $0 Free-Tier Deployment Guide

Complete guide for **local setup**, **pushing safely to GitHub**, and **deploying at $0/month** on **Supabase + Cloudinary + Render + Vercel**.

---

## 1. Local Development (Fixing `ECONNREFUSED 127.0.0.1:8002`)

If you see:
> `Error: connect ECONNREFUSED 127.0.0.1:8002 at TCPConnectWrap.afterConnect` or `HTTP 500` / `503`

it means the **Vite frontend** (`frontend/.env` -> `VITE_API_PROXY_TARGET=http://127.0.0.1:8002`) tried to proxy `/api/*` requests, but the **FastAPI backend is not running on port `8002`**.

### One-Command Startup (Recommended)
```bash
./start.sh
```
This runs `alembic upgrade head`, starts FastAPI on `127.0.0.1:8002`, and starts Vite on `http://localhost:5173` together.

### Terminal 1 — Start FastAPI Backend (Port `8002`)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # Fill in Cloudinary / SMTP / Supabase if needed
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
```
Verify backend health:
```bash
curl http://127.0.0.1:8002/api/health
```

### Terminal 2 — Start React + Vite Frontend (Port `5173`)
```bash
cd frontend
npm install
cp .env.example .env          # Uses VITE_USE_MOCKS=false & VITE_API_PROXY_TARGET=http://127.0.0.1:8002
npm run dev -- --port 5173
```
> **Frontend-only offline/mock mode:** Set `VITE_USE_MOCKS=true` in `frontend/.env` and restart `npm run dev` to run without a backend.

---

## 2. Environment Variables Checklist

Never commit `.env` files or real secrets. Only `.env.example` templates are tracked in git.

### `backend/.env`
| Variable | Purpose | Example / Value |
|---|---|---|
| `DATABASE_URL` | SQLite (local) or Supabase Pooler URI (prod) | `sqlite:///./vyaparbill.db` |
| `JWT_SECRET` | 32+ char random signing secret | `openssl rand -hex 32` |
| `JWT_ALGORITHM` | JWT algorithm | `HS256` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | Access token TTL | `30` |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `httpOnly` refresh cookie TTL | `7` |
| `COOKIE_SECURE` | `false` locally (HTTP), `true` in prod (HTTPS) | `false` |
| `CORS_ORIGINS` | Allowed frontend origins (comma-separated) | `http://localhost:5173` |
| `SUPABASE_URL` | Supabase project URL | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | Supabase publishable key | `sb_publishable_...` |
| `CLOUDINARY_URL` | **API URI** (not console URL!) | `cloudinary://<key>:<secret>@<cloud_name>` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name | `<cloud_name>` |
| `CLOUDINARY_API_KEY` | Cloudinary API key | `<api_key>` |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | `<api_secret>` |
| `CLOUDINARY_UPLOAD_FOLDER` | Upload folder | `vyaparbill/products` |
| `SMTP_HOST` | SMTP hostname (NOT `http://localhost:...`) | `smtp.gmail.com` |
| `SMTP_PORT` | SMTP port (`587` STARTTLS or `465` SSL) | `587` |
| `SMTP_USER` | Gmail address | `you@gmail.com` |
| `SMTP_PASS` | 16-char Google App Password | `xxxx xxxx xxxx xxxx` |
| `SMTP_FROM` | Sender header | `"VyaparBill <you@gmail.com>"` |
| `OTP_EXPIRE_MINUTES` | OTP validity window | `10` |

### `frontend/.env`
| Variable | Purpose | Value |
|---|---|---|
| `VITE_USE_MOCKS` | `false` for live backend, `true` for mocks | `false` |
| `VITE_API_PROXY_TARGET` | Local Vite dev proxy target | `http://127.0.0.1:8002` |

---

## 3. Pushing Safely to GitHub (No Secrets & No AI Files)

`.gitignore` is configured to exclude `.env` files, local SQLite databases, and AI/assistant files (`AGENTS.md`, `context.md`, `.gemini/`, `.claude/`, `.cursor/`).

1. **Untrack AI metadata files if previously committed locally, and verify no secrets are tracked:**
   ```bash
   git rm --cached AGENTS.md context.md 2>/dev/null || true
   git add -A
   git commit --amend --no-edit   # Updates your local unpushed commit cleanly
   git ls-files | grep -E '\.env$|\.db$|AGENTS\.md|context\.md'   # Should print nothing
   ```
2. **Authenticate GitHub CLI (`gh`) and create/push repo:**
   ```bash
   gh auth login
   gh repo create vyaparbill --private --source=. --remote=origin --push
   ```
   Or if you already created an empty GitHub repository:
   ```bash
   git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
   git branch -M main
   git push -u origin main
   ```

---

## 4. $0/Month Production Deployment

### Step A: Supabase PostgreSQL
- **Project**: `VyaparBill` (`ap-south-1`, ref `kaymngnobcbpraqjloha`)
- Open **Project Settings -> Database -> Connection string -> URI -> Transaction pooler (port `6543`)**:
  ```text
  postgresql://postgres.kaymngnobcbpraqjloha:<YOUR_DB_PASSWORD>@aws-0-ap-south-1.pooler.supabase.com:6543/postgres
  ```
  *(If your password contains `@`, `#`, `:`, or `%`, URL-encode those characters.)*

### Step B: Render Free Web Service (FastAPI Backend)
1. On [render.com](https://render.com), click **New -> Blueprint** and select your GitHub repository (`render.yaml` is at the repo root).
2. Set the secret environment variables in Render:
   - `DATABASE_URL` = Supabase Transaction Pooler URI
   - `CORS_ORIGINS` = `https://<your-project>.vercel.app`
   - `SUPABASE_URL` & `SUPABASE_ANON_KEY`
   - `CLOUDINARY_URL` (format: `cloudinary://<key>:<secret>@<cloud_name>`) or the 3 `CLOUDINARY_*` keys
   - Optional OTP Email: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587` (or `465`), `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
3. Render builds `backend/Dockerfile`, runs `alembic upgrade head`, and starts `uvicorn` with health check `/api/health`.

### Step C: Vercel (Frontend + Same-Site `/api/*` Proxy)
1. On [vercel.com/new](https://vercel.com/new), import your GitHub repository.
2. Configure project settings:
   - **Framework Preset**: `Vite`
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
3. Set **Environment Variables** (Production & Preview):
   - `VITE_USE_MOCKS` = `false`
   - `BACKEND_ORIGIN` = `https://<your-render-service>.onrender.com` (used by `frontend/api/[...path].ts` so `httpOnly` refresh cookies remain same-site, with `frontend/vercel.json` handling SPA rewrites)
4. Deploy and check **Settings -> Cloud & System** in the app to confirm green badges for Supabase PostgreSQL & Cloudinary.

---

## 5. Troubleshooting

| Issue | Cause | Fix |
|---|---|---|
| `ECONNREFUSED 127.0.0.1:8002` / `503` / `500` | Backend is not running on port `8002` | Start `uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload` inside `backend/` |
| `Failed to send OTP email: [Errno 101] Network is unreachable` | Cloud free tier blocks outbound SMTP (`25`/`465`/`587`) or IPv6 is unreachable | Verify SMTP host/port (`587` STARTTLS or `465` SSL) and ensure outbound SMTP is allowed by your host (Render Free Tier blocks SMTP ports) |
| OTP falls back to `dev_preview` instead of emailing | `SMTP_HOST` invalid (e.g. `http://localhost:5173/`) or `SMTP_PASS` wrong | Set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, and a valid 16-char Gmail App Password |
| Cloudinary not detected | `CLOUDINARY_URL` is a browser `https://console.cloudinary.com/...` link | Use `cloudinary://<API_KEY>:<API_SECRET>@<CLOUD_NAME>` or set the 3 `CLOUDINARY_*` vars |
| Render cold-start timeout | Render free tier sleeps after 15 min idle | App automatically shows `"Server starting up..."` after `2.5s` and retries |
