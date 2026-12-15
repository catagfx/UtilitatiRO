#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

NET_NAME="utilitati-net"
PG_NAME="utilitati-ro-timescaledb"
REDIS_NAME="utilitati-ro-redis"
API_NAME="utilitati-ro-api"
PG_PASS="${POSTGRES_PASSWORD:-utilitati_dev_pass}"
ENTSOE_TOKEN="${ENTSOE_API_TOKEN:-}"

echo "=== 1. Validare seturi de date (42 județe apă + 19 oferte energie/gaze) ==="
node "$ROOT_DIR/data/validate-datasets.mjs"

echo "=== 2. Build frontend React + Vite (dacă lipsește dist/) ==="
if [ ! -d "$ROOT_DIR/frontend/dist" ]; then
  (cd "$ROOT_DIR/frontend" && npm install && npm run build)
fi

echo "=== 3. Creare rețea Podman ($NET_NAME) și volum persistent ==="
podman network exists "$NET_NAME" || podman network create "$NET_NAME"
podman volume exists utilitati-pg-data || podman volume create utilitati-pg-data

echo "=== 4. Pornire PostgreSQL 16 + TimescaleDB ==="
if ! podman container exists "$PG_NAME"; then
  podman run -d --name "$PG_NAME" --network "$NET_NAME" \
    -e POSTGRES_DB=utilitati_ro \
    -e POSTGRES_USER=utilitati \
    -e POSTGRES_PASSWORD="$PG_PASS" \
    -p 127.0.0.1:5432:5432 \
    -v utilitati-pg-data:/var/lib/postgresql/data:Z \
    -v "$ROOT_DIR/db/init-timescale.sql:/docker-entrypoint-initdb.d/01-init.sql:ro,Z" \
    docker.io/timescale/timescaledb:latest-pg16
else
  podman start "$PG_NAME" >/dev/null
fi

echo "=== 5. Pornire Redis 7 Cache ==="
if ! podman container exists "$REDIS_NAME"; then
  podman run -d --name "$REDIS_NAME" --network "$NET_NAME" \
    -p 127.0.0.1:6379:6379 \
    docker.io/library/redis:7-alpine
else
  podman start "$REDIS_NAME" >/dev/null
fi

echo "=== 6. Așteptare PostgreSQL/TimescaleDB ready ==="
for i in $(seq 1 25); do
  if podman exec "$PG_NAME" pg_isready -U utilitati -d utilitati_ro >/dev/null 2>&1; then
    echo "  ✓ TimescaleDB este gata!"
    break
  fi
  sleep 1
done

echo "=== 7. Build imagine ASP.NET Core 9 + rulare teste xUnit ==="
podman build -f "$ROOT_DIR/backend-dotnet/Dockerfile" -t utilitati-ro-api:latest "$ROOT_DIR"

echo "=== 8. Pornire container ASP.NET Core 9 API + Collectors + Dashboard (PC + Telefon LAN) ==="
podman rm -f "$API_NAME" >/dev/null 2>&1 || true
podman run -d --name "$API_NAME" --network "$NET_NAME" \
  -e ASPNETCORE_URLS="http://0.0.0.0:8787" \
  -e DATABASE_URL="postgres://utilitati:${PG_PASS}@${PG_NAME}:5432/utilitati_ro" \
  -e REDIS_URL="redis://${REDIS_NAME}:6379" \
  -e ENTSOE_API_TOKEN="$ENTSOE_TOKEN" \
  -p 0.0.0.0:8787:8787 \
  utilitati-ro-api:latest

LAN_IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}' | head -n 1 || true)"
echo "✅ Stack complet pornit în Podman: TimescaleDB + Redis + ASP.NET Core 9 + React"
echo "   PC (local):      http://127.0.0.1:8787"
if [ -n "$LAN_IP" ]; then
  echo "   Telefon (Wi-Fi): http://${LAN_IP}:8787"
fi
