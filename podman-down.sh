#!/usr/bin/env bash
set -euo pipefail
echo "Oprire containere UtilitățiRO (volumul PostgreSQL utilitati-pg-data rămâne păstrat)..."
podman stop utilitati-ro-api utilitati-ro-redis utilitati-ro-timescaledb 2>/dev/null || true
echo "✅ Oprit. Pentru repornire: ./podman-up.sh"
