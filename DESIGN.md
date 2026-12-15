---
version: 3.0
name: UtilitățiRO — Editorial Utility Observatory (Anti-Slop)
description: Sistem de design editorial, sobru și ușor de citit pentru gospodării din România (zero AI slop, un singur accent primar #0F52BA, zero gradiente, dialog de confirmare pentru ștergeri, Mod Avansat opțional).
colors:
  canvas: "#F5F6F8"
  surface: "#FFFFFF"
  surface-subtle: "#EDF0F4"
  border: "#DDE2E9"
  border-strong: "#B8C2D0"
  ink: "#111827"
  ink-muted: "#4B5563"
  ink-subtle: "#6B7280"
  primary: "#0F52BA"
  primary-hover: "#0B4094"
  primary-soft: "#EBF2FC"
  positive: "#136F42"
  positive-soft: "#EAF6EF"
  warning: "#9A5B06"
  warning-soft: "#FDF4E6"
  negative: "#B91C1C"
  negative-soft: "#FCECEC"
  gas: "#B45309"
  gas-soft: "#FEF4E8"
  water: "#0D6E6E"
  water-soft: "#E8F5F5"
  whatsapp: "#128C7E"
  whatsapp-hover: "#0E7065"
  neutral: "#F5F6F8"
  on-surface: "#111827"
  error: "#B91C1C"
typography:
  headline-display:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.3
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.35
  body-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.6
  body-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.55
  body-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
  metric-hero:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: -0.02em
  metric-mono:
    fontFamily: IBM Plex Mono
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.35
rounded:
  sm: 6px
  md: 8px
  lg: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 12px
  md: 20px
  lg: 28px
  xl: 40px
components:
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.lg}"
    padding: 24px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: 12px
---

# UtilitățiRO — Principii de Design (v3.0, Anti-AI-Slop)

## 1. Disciplină vizuală (inspirat din sisteme editoriale de utilitate publică)
- **O singură culoare principală de acțiune (`#0F52BA`)**: fără butoane multicolore concurente și fără carduri decorative cu iconițe în casete colorate.
- **Zero gradiente, zero glow, zero animații inutile**: suprafețe curate `#FFFFFF` pe fond `#F5F6F8`, delimitate prin hairline borders `#DDE2E9` (1px), tranziții exclusiv de culoare `150ms` (`transition-colors duration-150`, niciodată `transition-all`).
- **Tipografie & cifre tabelare**: `Plus Jakarta Sans` cu `text-wrap: balance` pe titluri, `text-wrap: pretty` pe paragrafe, `tabular-nums` pe toate prețurile și valorile numerice, `IBM Plex Mono` doar în modul tehnic / audit.

## 2. Accesibilitate & Ergonomie (desktop + mobil)
- Navigație clară în 5 secțiuni pe înțelesul tuturor: **Azi**, **Verifică factura**, **Costul casei**, **Apă**, **Alerte** (+ **Date tehnice** în Mod Avansat).
- Ținte de atingere confortabile (`min-h-10` / `min-h-11`), `touch-action: manipulation`, `min-h-dvh`, suport `safe-area-inset` pentru telefoane.
- Link de accesibilitate „Sari direct la conținut”, etichete `<label htmlFor>` explicite pe toate câmpurile, `aria-hidden="true"` pe iconițele decorative și dialog `role="alertdialog"` cu confirmare explicită înainte de ștergerea unei alerte.
- Partajare rapidă pe **WhatsApp** (`https://wa.me/?text=...`) cu link direct către județul și secțiunea utilizatorului (`?judet=...&tab=...`).
