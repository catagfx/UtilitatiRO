#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "1) Validare seturi de date curatoriate..."
node "$ROOT_DIR/data/validate-datasets.mjs"

if [ ! -d "$ROOT_DIR/frontend/dist" ]; then
  echo "2) Construire frontend React + Vite..."
  (cd "$ROOT_DIR/frontend" && npm install && npm run build)
fi

echo "3) Pornire API live + SSE + Dashboard pe http://127.0.0.1:8787 ..."
cd "$ROOT_DIR/backend"
exec node src/server.mjs
