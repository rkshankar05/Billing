#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting FastAPI backend on http://127.0.0.1:8002 ..."
(
  cd "$ROOT_DIR/backend"
  ./.venv/bin/alembic upgrade head
  exec ./.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
) &
BACKEND_PID=$!

cleanup() {
  echo "Stopping backend ($BACKEND_PID)..."
  kill "$BACKEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Starting Vite frontend on http://localhost:5173 ..."
cd "$ROOT_DIR/frontend"
npm run dev -- --port 5173
