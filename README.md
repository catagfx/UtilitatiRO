# UtilitățiRO — Platformă Real-Time de Monitorizare a Prețurilor la Utilități din România

Platformă full-stack pentru monitorizarea în timp real a prețurilor la utilități din România: piața angro de electricitate (**OPCOM PZU**, **ENTSO-E BZN RO**, **Transelectrica SEN**), piața angro de gaze naturale (**BRM România Spot** + reperul european **Dutch TTF**), verificare rapidă a facturii, buget lunar/anual al casei (**Costul casei**), oferte comerciale (**ANRE/POSF** + scraper HTML conform `robots.txt`) și tarife regionale **ANRSC** de apă-canal (**42/42 județe acoperite integral**).

## Funcționalități principale

- **Azi (Piața Live — Mod Simplu & Mod Avansat):** Recomandare imediată pe ore pentru pornirea electrocasnicelor, grafic orar OPCOM PZU, **grafic live angro pentru gaze (BRM Spot România + TTF Europa vs. plafonul legal de 0,31 lei/kWh)**, tablou pe județul utilizatorului și mix energetic Transelectrica SEN actualizat la 20s prin SSE.
- **Verifică factura mea:** Calculează în 10 secunde dacă plătești prea mult (după suma plătită și furnizorul actual, sau prin citire locală 100% privată în browser a facturii PDF/TXT), afișează economia anuală estimată în județul tău și include ghidul gratuit de schimbare furnizor în 4 pași (POSF).
- **Costul casei:** Calculator complet Curent + Gaze + Apă pe județ, în funcție de sezon (Iarnă / Vară), tipul locuinței, numărul de persoane și modul de încălzire, cu estimare lunară, anuală realistă (5 luni iarnă + 7 luni calde) și economie posibilă.
- **Harta apei (42/42 județe):** Hartă interactivă MapLibre GL JS + clasament căutabil pentru toți cei 39 operatori regionali ANRSC (TVA 11% inclus).
- **Partajare pe WhatsApp:** Butoane de trimitere rapidă pe WhatsApp cu rezumat curat în limba română și link direct către județul selectat (`?judet=...&tab=...`).
- **Alerte automate:** Reguli 1-click sau personalizate pentru praguri de preț, dialog accesibil de confirmare la ștergere și istoric pe 7 zile.

## Arhitectură (Producție — Podman / Docker)

```mermaid
flowchart TD
    S1["OPCOM PZU (CSV PT15M)"] --> C["Worker Services (ASP.NET Core 9 C#)"]
    S2["ENTSO-E BZN RO (API A44 / Energy-Charts)"] --> C
    S3["BRM România Spot Gaze + Dutch TTF"] --> C
    S4["Transelectrica SEN (/sen-filter 20s)"] --> C
    S5["Scraper HTML Furnizori (PPC — robots.txt permis)"] --> C
    S6["Catalog Curatariat (42/42 județe ANRSC + oferte)"] --> C
    C --> N["Normalizare + Validare (RON/kWh, RON/m³, TVA 21% / 11%, OUG 12/2026)"]
    N --> DB["PostgreSQL 16 + TimescaleDB (hypertables)"]
    DB <--> R["Redis 7 Cache (hit/miss metrics)"]
    DB --> API["ASP.NET Core 9 Web API — REST + SSE (/api/stream) + OpenAPI 3.1"]
    API --> PROXY["Caddy 2 (HTTPS automat Let's Encrypt + HTTP/3)"]
    PROXY --> UI["React 19 + Vite + Tailwind v4 + ECharts + MapLibre GL JS"]
```

## Surse de date & Frecvențe

| Utilitate | Sursă | Frecvență | Mod de ingestie |
| :--- | :--- | :--- | :--- |
| **Electricitate, preț angro (PZU)** | OPCOM (`rapoarte-pzu-raportPIP-export-csv`) | Zilnic / PT15M (96 intervale + agregare orară) | Worker C# `OpcomPzuCollector` + backfill 7 zile + SHA-256 |
| **Electricitate, cross-check UE** | ENTSO-E (`A44`, `10YRO-TEL------P` cu `ENTSOE_API_TOKEN`) / Energy-Charts BZN RO | La 1 oră | Worker C# `EntsoeCollector` |
| **Gaze naturale, preț angro** | **BRM România** (Day-Ahead & Within-Day Spot JSON) + **ICE Dutch TTF** | La 1 oră | Worker C# `BrmGasCollector` + `/api/market/gas` + SHA-256 |
| **Electricitate, mix & balanță SEN** | Transelectrica (`/sen-filter`) | Real-time (la 20s) | Worker C# `TranselectricaCollector` + broadcast SSE |
| **Oferte electricitate & gaze** | Scraper HTML live PPC Energie (`ppc-fix`, `ppc-relaxat`, `ppc-fix-verde`) + catalog ANRE/POSF | La 6 ore / versionat | Worker C# `SupplierScraperCollector` (conform `robots.txt`) + normalizator TVA 21% + OUG 12/2026 |
| **Curs de referință EUR/RON** | Frankfurter / BCE | La 6 ore | Worker C# `FxRateCollector` |
| **Apă potabilă & canalizare** | Decizii ANRSC (**39 operatori regionali, 42/42 județe**) | Curatariat (1–2 ori/an) | `data/water-tariffs.json` versionat + `validate-datasets.mjs` + TVA 11% |

## Pornire locală & pe telefon (rețea Wi-Fi)

```bash
./podman-up.sh
# Calculator:   http://127.0.0.1:8787
# Telefon WiFi: http://<IP-LOCAL-LAN>:8787
# Health:       http://127.0.0.1:8787/health
# OpenAPI 3.1:  http://127.0.0.1:8787/api/openapi.json
```

## Hosting GRATUIT (fără domeniu personal): GitHub Pages + Render

1. **Backend gratuit pe Render (ASP.NET Core 9 + PostgreSQL 16):**
   - Deschide link-ul de Blueprint (folosește automat [render.yaml](render.yaml)):
     `https://dashboard.render.com/blueprint/new?repo=https://github.com/catagfx/UtilitatiRO`
   - Apasă **Apply** — Render creează automat baza de date `utilitati-ro-db` și API-ul `https://utilitati-ro-api.onrender.com` (schema PostgreSQL se creează automat la pornire).
2. **Frontend gratuit pe GitHub Pages (`https://catagfx.github.io/UtilitatiRO/`):**
   - Repo-ul trebuie să fie **Public** (pe planul gratuit GitHub) și în *Settings → Pages → Source* alegi **GitHub Actions**.
   - Workflow-ul `.github/workflows/deploy-pages.yml` publică automat frontend-ul la fiecare push pe `main`.
   - Dacă API-ul tău Render are alt URL, setează variabila `VITE_API_BASE_URL` în *Settings → Secrets and variables → Actions → Variables* (sau testează rapid cu `?api=https://url-ul-tau.onrender.com`).

## Aplicație Android (`.apk` testare + `.aab` Google Play Store)

Proiectul include configurația nativă **Capacitor Android** (`ro.utilitati.app`) și workflow-ul automat `.github/workflows/build-android.yml` care produce ambele fișiere:
- `UtilitatiRO-test-debug.apk` — instalabil direct pe telefon pentru testare.
- `UtilitatiRO-playstore-release.aab` — Android App Bundle pentru Google Play Console.

Pentru semnarea `.aab` cu cheia ta de Google Play:
```bash
./scripts/generate-android-keystore.sh
```

## Aplicație iOS (iPhone / iPad)

Același cod Capacitor rulează și pe iOS: platforma nativă e în `frontend/ios`
(bundle ID `ro.utilitati.app`, iOS 16+), iar workflow-ul
`.github/workflows/build-ios.yml` verifică build-ul pe macOS la fiecare push
(artefact `.app` pentru Simulator, fără semnare).

Spre deosebire de APK, instalarea pe un iPhone real cere semnare cu Apple
ID-ul tău în Xcode (gratuit, valabil 7 zile) sau cont Apple Developer +
TestFlight. Pașii compleți sunt în [IOS.md](IOS.md):

```bash
cd frontend
npm ci
npm run ios:sync     # build web + cap sync ios
npm run ios:assets   # iconiță + splash (o singură dată după clonare)
npm run ios:open     # deschide Xcode
```

## Deploy public cu domeniu propriu și HTTPS automat (VPS — Hetzner / DigitalOcean / Contabo)

Proiectul include un kit complet de producție în directorul `deploy/` cu **Caddy 2** (emitere și reînnoire automată de certificate SSL Let's Encrypt, HTTP/3, suport SSE fără buffering) și rețea internă izolată pentru TimescaleDB și Redis.

1. **Configurează DNS-ul domeniului tău** (la registrarul tău — ex. RoTLD, Cloudflare, Namecheap):
   - Adaugă o înregistrare **A**: `utilitati.domeniultau.ro` → `IP-ul public al VPS-ului`.
   - Deschide porturile **80/tcp** și **443/tcp** (opțional `443/udp`) pe firewall-ul VPS-ului.
2. **Pe serverul VPS** (Ubuntu / Debian / Fedora cu Docker instalat):
   ```bash
   git clone https://github.com/catagfx/UtilitatiRO.git utilitati-ro-live
   cd utilitati-ro-live
   cp deploy/.env.example deploy/.env
   nano deploy/.env   # setează DOMAIN, ACME_EMAIL și o parolă puternică POSTGRES_PASSWORD
   chmod +x deploy/vps-deploy.sh
   ./deploy/vps-deploy.sh
   ```
3. În ~1–2 minute aplicația rulează live cu HTTPS valid pe `https://utilitati.domeniultau.ro`.

### Alternativă: Fly.io (`fly.toml`)
```bash
fly launch --no-deploy --copy-config
fly secrets set DATABASE_URL="postgres://..." REDIS_URL="redis://..."
fly deploy
fly certs create utilitati.domeniultau.ro
```

## Validare și teste

- `node data/validate-datasets.mjs` — validează toți cei 39 operatori apă (42/42 județe GeoJSON) și 19 oferte energie/gaze.
- `dotnet test backend-dotnet/UtilitatiRo.Tests/UtilitatiRo.Tests.csproj` — suita xUnit C# (6 teste rulate automat și în build-ul Docker/Podman) pe snapshot-uri reale OPCOM CSV, Transelectrica JSON, ENTSO-E A44 XML, **BRM Spot + TTF Gaze JSON**, PPC HTML și normalizator TVA/OUG 12/2026.
- `cd backend && npm test` — suita de teste Node.js.

## Disclaimer
Datele provin exclusiv din surse publice, cu respectarea `robots.txt` și a frecvențelor rezonabile de interogare. Valorile au caracter informativ; pentru contractare consultați platforma oficială ANRE ([posf.ro](https://posf.ro)).
