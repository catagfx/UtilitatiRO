# UtilitățiRO — Platformă Real-Time de Monitorizare a Prețurilor la Utilități din România

Platformă full-stack de ingestie și monitorizare real-time pentru piața angro de electricitate (**OPCOM PZU**, **ENTSO-E BZN RO**, **Transelectrica SEN**), oferte comerciale de electricitate & gaze naturale (**ANRE/POSF** + scraper HTML conform `robots.txt`) și tarife regionale **ANRSC** de apă-canal (**42/42 județe acoperite integral**).

## Arhitectură (Producție — Podman / Docker)

```mermaid
flowchart TD
    S1["OPCOM PZU (CSV PT15M)"] --> C["Worker Services (ASP.NET Core 9 C#)"]
    S2["ENTSO-E BZN RO (API A44 / Energy-Charts)"] --> C
    S3["Transelectrica SEN (/sen-filter 20s)"] --> C
    S4["Scraper HTML Furnizori (PPC — robots.txt permis)"] --> C
    S5["Catalog Curatariat (42/42 județe ANRSC + oferte)"] --> C
    C --> N["Normalizare + Validare (RON/kWh, RON/m³, TVA 21% / 11%, OUG 12/2026)"]
    N --> DB["PostgreSQL 16 + TimescaleDB (hypertables)"]
    DB <--> R["Redis 7 Cache (hit/miss metrics)"]
    DB --> API["ASP.NET Core 9 Web API — REST + SSE (/api/stream) + OpenAPI 3.1"]
    API --> UI["React 19 + Vite + Tailwind v4 + ECharts + MapLibre GL JS"]
```

## Surse de date & Frecvențe

| Utilitate | Sursă | Frecvență | Mod de ingestie |
| :--- | :--- | :--- | :--- |
| **Electricitate, preț angro (PZU)** | OPCOM (`rapoarte-pzu-raportPIP-export-csv`) | Zilnic / PT15M (96 intervale + agregare orară) | Worker C# `OpcomPzuCollector` + backfill 7 zile + SHA-256 |
| **Electricitate, cross-check UE** | ENTSO-E (`A44`, `10YRO-TEL------P` cu `ENTSOE_API_TOKEN`) / Energy-Charts BZN RO | La 1 oră | Worker C# `EntsoeCollector` |
| **Electricitate, mix & balanță SEN** | Transelectrica (`/sen-filter`) | Real-time (la 20s) | Worker C# `TranselectricaCollector` + broadcast SSE |
| **Oferte electricitate & gaze** | Scraper HTML live PPC Energie (`ppc-fix`, `ppc-relaxat`, `ppc-fix-verde`) + catalog ANRE/POSF | La 6 ore / versionat | Worker C# `SupplierScraperCollector` (conform `robots.txt`) + normalizator TVA 21% + OUG 12/2026 |
| **Curs de referință EUR/RON** | Frankfurter / BCE | La 6 ore | Worker C# `FxRateCollector` |
| **Apă potabilă & canalizare** | Decizii ANRSC (**39 operatori regionali, 42/42 județe**) | Curatariat (1–2 ori/an) | `data/water-tariffs.json` versionat + `validate-datasets.mjs` + TVA 11% |

## Pornire rapidă

### 1. Stack complet de producție în Podman (ASP.NET Core 9 + TimescaleDB + Redis + React)
```bash
# Opțional: setează tokenul oficial ENTSO-E pentru interogare XML A44 directă
# export ENTSOE_API_TOKEN="cheia-ta-entsoe"
./podman-up.sh
# Dashboard & API live: http://127.0.0.1:8787
# Health monitor:       http://127.0.0.1:8787/health
# OpenAPI 3.1:          http://127.0.0.1:8787/api/openapi.json
```

### 2. Docker Compose (echivalent VPS / Fly.io)
```bash
docker compose up -d --build
```

### 3. Prototip local ușor (fără containere — Node.js + SQLite)
```bash
./start.sh
```

## Validare și teste
- `node data/validate-datasets.mjs` — validează toți cei 39 operatori apă (42/42 județe GeoJSON) și 19 oferte energie/gaze.
- `dotnet test backend-dotnet/UtilitatiRo.Tests/UtilitatiRo.Tests.csproj` — suita xUnit C# (rulată automat și în build-ul `Dockerfile`) pe snapshot-uri reale OPCOM CSV, Transelectrica JSON, ENTSO-E A44 XML, PPC HTML și normalizator TVA/OUG 12/2026.
- `cd backend && npm test` — suita de teste Node.js.

## Disclaimer
Datele provin exclusiv din surse publice, cu respectarea `robots.txt` și a frecvențelor rezonabile de interogare. Valorile au caracter informativ; pentru contractare consultați platforma oficială ANRE ([posf.ro](https://posf.ro)).
