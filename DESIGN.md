---
version: alpha
name: UtilitățiRO — Control-Room Daylight Telemetry
description: Sistem de design pentru platforma real-time de monitorizare a prețurilor la utilități din România (energie electrică PZU/SEN, gaze naturale, apă și canalizare).
colors:
  canvas: "#F5F7FA"
  surface: "#FFFFFF"
  surface-subtle: "#EDF2F7"
  border: "#D8E0EA"
  border-strong: "#B9C6D6"
  ink: "#0F1D2E"
  ink-muted: "#4A5D73"
  ink-subtle: "#6C7E93"
  primary: "#155EEF"
  primary-soft: "#EBF2FF"
  gas: "#C2640A"
  gas-soft: "#FEF3E7"
  water: "#0B7A75"
  water-soft: "#E6F6F5"
  positive: "#157A4B"
  positive-soft: "#E8F6EE"
  negative: "#C81E1E"
  negative-soft: "#FDECEC"
  neutral: "#F5F7FA"
  on-surface: "#0F1D2E"
  error: "#C81E1E"
typography:
  headline-display:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: -0.025em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.55
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
  label-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.3
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.3
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.25
  metric-hero:
    fontFamily: IBM Plex Mono
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.02em
  metric-md:
    fontFamily: IBM Plex Mono
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.2
  metric-sm:
    fontFamily: IBM Plex Mono
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.3
rounded:
  none: 0px
  sm: 2px
  md: 4px
  lg: 6px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
components:
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: 20px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: 10px
  pill-active:
    backgroundColor: "{colors.ink}"
    textColor: "#FFFFFF"
    rounded: "{rounded.full}"
    padding: 6px
---

# UtilitățiRO

## Overview
UtilitățiRO este un observator de telemetrie și comparare a tarifelor la utilități din România (piața angro OPCOM PZU, dispeceratul național Transelectrica SEN, ofertele comerciale de electricitate și gaze naturale, precum și tarifele regionale ANRSC de apă-canal).

Estetica urmează un limbaj **Control-Room Daylight Editorial Telemetry** inspirat de instrumentația de dispecerat energetic european și rapoartele instituționale: fond clar de zi (`#F5F7FA`), panouri albe delimitate prin linii subțiri structurale de 1px (`#D8E0EA`), densitate informațională disciplinată, ierarhie numerică strict tabulară și codare cromatică semantică per utilitate.

## Colors
- **Canvas (`#F5F7FA`) & Surface (`#FFFFFF`):** Suprafață neutră rece, optimizată pentru citirea îndelungată a seriilor de timp și a tabelelor comparative fără oboseală vizuală.
- **Ink (`#0F1D2E`) & Muted (`#4A5D73`):** Contrast ridicat (>12:1 pe alb) pentru citirea imediată a prețurilor, volumelor în MW și a notelor metodologice.
- **Primary — Electricitate (`#155EEF`):** Albastru cobalt de rețea, rezervat curbei PZU, acțiunilor principale și stărilor active din modulul de energie electrică.
- **Gas — Gaze Naturale (`#C2640A`):** Ambră termică cu contrast AA, utilizată pentru oferte și referințe de gaze naturale.
- **Water — Apă și Canalizare (`#0B7A75`):** Teal hidrologic, utilizat ca rampă cromatică pe harta județeană MapLibre și în panourile ANRSC.
- **Positive (`#157A4B`) & Negative (`#C81E1E`):** Exclusiv pentru variații față de media zilei, export vs. import energetic, alerte declanșate și starea de sănătate a collectorilor.

## Typography
- **Plus Jakarta Sans** pentru titluri, etichete de navigație, tabele și explicații — suport nativ impecabil pentru diacriticele românești (`ă, â, î, ș, ț`).
- **IBM Plex Mono** rezervat exclusiv valorilor numerice (`font-variant-numeric: tabular-nums`), seriilor orare, timestamp-urilor live, unităților și hash-urilor SHA-256 ale snapshot-urilor brute. Nu se folosește monospace pentru etichete decorative sau titluri.
- Fără etichete ALL-CAPS decorative deasupra fiecărui titlu; se preferă formulări concise la sentence case în limba română.

## Layout
- Container principal centrat (`max-width: 1440px`), padding orizontal `24px` pe desktop și `16px` pe mobil.
- Bandă superioară compactă (56px) cu brand, beacon SSE live (ultimul puls Transelectrica / OPCOM), curs oficial EUR/RON și comutatoare globale (`RON / EUR` și `Cu TVA / Fără TVA`).
- Navigație orizontală clară pe 5 ecrane dedicate (`Piața Live`, `Comparator Oferte`, `Hartă Apă`, `Alerte & Istoric`, `Surse & Health`).
- Pe ecranul principal (`Piața Live`), benzile de KPI rulează ca o grilă compactă de instrumente lipite prin linii de 1px (nu carduri plutitoare identice), urmate imediat de graficul ECharts PZU pe 24h (8/12 coloane) și panoul de mix energetic & schimburi transfrontaliere Transelectrica (4/12 coloane).

## Elevation & Depth
- Design plat, structural: separarea planurilor se face prin contrast tonal (`#F5F7FA` vs `#FFFFFF`) și borduri de `1px solid #D8E0EA`.
- Umbrele sunt omise pe panourile statice și folosite minim (`0 4px 16px rgba(15,29,46,0.08)`) doar pentru tooltip-uri interactive pe hartă, grafice și sertare de detaliu.

## Shapes
- Raze mici, de precizie tehnică: `4px` pe panouri și grafice, `2px` pe badge-uri de sursă/hash și câmpuri de formular, `9999px` exclusiv pentru indicatorii de puls live și pastilele active de filtrare.

## Components
- **Strip de Telemetrie Live:** Bloc unitar cu 4–5 celule separate de linii verticale de 1px; prima celulă evidențiază prețul PZU curent (interval 15 min) comparat cu media zilei (`acum vs. media zilei`).
- **Grafic PZU (ECharts):** Suportă comutare `15 min (96 intervale)` vs `Orar (24h)`, suprapunere cu curba de ieri, linie verticală pe intervalul curent și bare secundare de volum tranzacționat (MW).
- **Hartă Județeană (MapLibre GL JS):** Poligoane reale pentru toate cele 42 de județe ale României, colorate în trepte hidrologice după tariful RON/m³, cu panou lateral de inspecție pentru decizia ANRSC și sursa oficială.
- **Badge-uri de Auditabilitate:** Fiecare preț afișează sursa, data/ora colectării și — unde este cazul — hash-ul SHA-256 trunchiat (`8 caractere`) care trimite către inspectorul de snapshot-uri brute.

## Do's and Don'ts
- **Do:** Afișează întotdeauna explicit dacă prețul include TVA (21% electricitate/gaze, 11% apă-canal) și tarifele reglementate de distribuție.
- **Do:** Păstrează link-ul direct către sursa oficială și timestamp-ul ultimei colectări pe fiecare set de date.
- **Do:** Folosește unități standardizate românești (`lei/MWh`, `lei/kWh`, `lei/m³`, `MW`) cu separator decimal virgulă în interfață (`1.552,43`).
- **Don't:** Nu folosi carduri cu umbre difuze, gradiente decorative sau animații de tip fade-in pe fiecare secțiune.
- **Don't:** Nu ascunde diferența dintre datele live (PZU/SEN), ofertele colectate periodic (electricitate/gaze) și tarifele curatoriate oficial (apă ANRSC).
