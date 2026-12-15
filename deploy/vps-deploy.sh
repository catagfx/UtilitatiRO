#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/deploy/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Eroare: lipsește $ENV_FILE"
  echo "Copiază șablonul și completează domeniul + parola:"
  echo "  cp deploy/.env.example deploy/.env"
  echo "  nano deploy/.env"
  exit 1
fi

set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
set +a

if [[ -z "${DOMAIN:-}" || "$DOMAIN" == "utilitati.exemplu.ro" ]]; then
  echo "Eroare: configurează un domeniu real în deploy/.env (DOMAIN=...)"
  exit 1
fi

if [[ -z "${POSTGRES_PASSWORD:-}" || "$POSTGRES_PASSWORD" == "SCHIMBA_CU_O_PAROLA_LUNGA_SI_SIGURA" ]]; then
  echo "Eroare: setează o parolă puternică POSTGRES_PASSWORD în deploy/.env"
  exit 1
fi

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v podman-compose >/dev/null 2>&1; then
  COMPOSE=(podman-compose)
else
  echo "Eroare: instalează Docker (cu pluginul docker compose) sau podman-compose pe VPS."
  exit 1
fi

echo "==> Construiesc și pornesc UtilitățiRO pentru https://${DOMAIN}..."
"${COMPOSE[@]}" --env-file "$ENV_FILE" -f "$ROOT_DIR/deploy/docker-compose.prod.yml" up -d --build

echo "==> Aștept ca aplicația și certificatul HTTPS să fie active..."
for i in $(seq 1 30); do
  if curl -fsS "https://${DOMAIN}/health" >/dev/null 2>&1; then
    echo "GATA! UtilitățiRO rulează public cu HTTPS automat la:"
    echo "  https://${DOMAIN}"
    echo "  https://${DOMAIN}/health"
    echo "  https://${DOMAIN}/api/openapi.json"
    exit 0
  fi
  sleep 3
done

echo "Containerele au pornit, dar https://${DOMAIN}/health nu răspunde încă."
echo "Verifică dacă înregistrarea DNS A pentru ${DOMAIN} indică spre IP-ul acestui VPS și porturile 80/443 sunt deschise:"
echo "  ${COMPOSE[*]} --env-file deploy/.env -f deploy/docker-compose.prod.yml logs -f caddy api"
