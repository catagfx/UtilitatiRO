# UtilitățiRO — Platformă Real-Time de Monitorizare a Prețurilor la Utilități din România

Dashboard live și pipeline de ingestie pentru piața de energie electrică (**OPCOM PZU**, **Transelectrica SEN**), oferte comerciale de electricitate & gaze naturale (**ANRE/POSF**) și tarife regionale de apă-canal (**ANRSC**).

## Arhitectură

```mermaid
flowchart TD
    S1["OPCOM PZU (CSV PT15M)"] --> C["Collectors (Scheduler + SHA-256)"]
    S2["Transelectrica SEN (/sen-filter 20s)"] --> C
    S3["BCE/BNR FX (EUR/RON)"] --> C
    S4["Catalog Oferte & Tarife Apă (JSON versionat)"] --> C
    C --> N["Normalizare + Validare (RON/kWh, RON/m³, TVA 21% / 11%)"]
    N --> DB["SQLite local / PostgreSQL + TimescaleDB"]
    DB <--> R["Redis Cache (Docker Compose)"]
    DB --> API["REST API + Server-Sent Events (/api/stream) + OpenAPI 3.1"]
    API --> UI["React + Vite + Tailwind v4 + ECharts + MapLibre GL JS"]
```

## Surse de date

| Utilitate | Sursă | Frecvență | Mod de ingestie |
| :--- | :--- | :--- | :--- |
| **Electricitate, preț angro (PZU)** | OPCOM (`rapoarte-pzu-raportPIP-export-csv`) | Real-time zilnic / PT15M (96 intervale) | Collector HTTP automat + SHA-256 `raw_snapshot` |
| **Electricitate, mix & balanță SEN** | Transelectrica (`/sen-filter`) | Real-time (la 20s) | Collector JSON automat + broadcast SSE live |
| **Curs de referință EUR/RON** | Frankfurter / BCE | La 6 ore | Collector JSON automat |
| **Oferte electricitate & gaze** | ANRE / POSF + site-uri furnizori (Hidroelectrica, PPC, Engie, E.ON, Electrica, Premier, Nova) | Periodic / versionat | Normalizator explicit pe componente (energie, distribuție, transport, abonament, TVA 21%, OUG 12/2026) |
| **Apă potabilă & canalizare** | Decizii ANRSC + operatori regionali (18 operatori majori) | Curatariat (1–2 ori/an) | `data/water-tariffs.json` versionat + script validare + TVA 11% |

## Pornire rapidă (local)

### Variantă rapidă (un singur script)
```bash
./start.sh
# Deschide direct dashboard-ul + API-ul live pe http://127.0.0.1:8787
```

### 1. Validare date și teste parsere
```bash
node data/validate-datasets.mjs
cd backend && npm test
```

### 2. Pornire Backend (REST API + SSE + Collectori live OPCOM & Transelectrica)
```bash
cd backend && npm start
# API disponibil pe http://127.0.0.1:8787
# Health monitor: http://127.0.0.1:8787/health
# OpenAPI spec:   http://127.0.0.1:8787/api/openapi.json
```

### 3. Pornire Frontend (React + Vite)
```bash
cd frontend && npm install && npm run dev
# Dashboard disponibil pe http://127.0.0.1:5173
```

### 4. Stack producție (Docker Compose + PostgreSQL/TimescaleDB + Redis)
```bash
docker compose up -d
```
Scheletul echivalent **ASP.NET Core 9 + Worker Service C#** pentru PostgreSQL/TimescaleDB se află în `backend-dotnet/`.

## Model de date nucleu
Definit identic atât în `db/init-timescale.sql` (PostgreSQL + TimescaleDB hypertables), cât și în `backend/src/db.mjs` (SQLite prototip local):
- `provider` — furnizori și operatori regionali (`electricitate`, `gaze`, `apa`)
- `offer` — oferte și tarife cu `source_url`, valabilitate și `content_hash` (detectare schimbări)
- `price_component` — componente normalizate (`energie`, `distributie`, `transport_taxe`, `abonament`, `apa_potabila`, `canalizare_epurare`, `tva`)
- `market_price` — serie de timp OPCOM PZU (hypertable TimescaleDB)
- `raw_snapshot` — capturi brute cu `content_hash` SHA-256 pentru audit și re-parsare

## Disclaimer
Datele colectate provin exclusiv din surse publice și au caracter informativ. Pentru încheierea sau schimbarea contractelor de furnizare consultați platforma oficială ANRE ([posf.ro](https://posf.ro)).
