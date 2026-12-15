---
version: 2.0
name: UtilitățiRO — Clar, Prietenos și Accesibil (cu Mod Avansat)
description: Sistem de design centrat pe oameni obișnuiți din România (zero jargon în modul implicit, ținte mari de apăsare, unități familiare lei/kWh și lei/lună, cu Mod Avansat opțional pentru date tehnice).
colors:
  canvas: "#F6F8FB"
  surface: "#FFFFFF"
  surface-subtle: "#EEF2F7"
  border: "#DCE4EE"
  border-strong: "#B8C5D6"
  ink: "#102033"
  ink-muted: "#44576D"
  ink-subtle: "#66798F"
  primary: "#1459E6"
  primary-soft: "#EBF2FF"
  gas: "#C25E0A"
  gas-soft: "#FFF4E8"
  water: "#0A7B75"
  water-soft: "#E7F7F6"
  positive: "#127A48"
  positive-soft: "#E7F7EE"
  warning: "#B45309"
  warning-soft: "#FEF5E7"
  negative: "#C81E1E"
  negative-soft: "#FDECEC"
  neutral: "#F6F8FB"
  on-surface: "#102033"
  error: "#C81E1E"
typography:
  headline-display:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 21px
    fontWeight: 700
    lineHeight: 1.3
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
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
    fontSize: 34px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: -0.02em
  metric-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.2
  metric-mono:
    fontFamily: IBM Plex Mono
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.35
rounded:
  sm: 6px
  md: 10px
  lg: 14px
  xl: 18px
  full: 9999px
spacing:
  xs: 6px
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
  pill-county:
    backgroundColor: "{colors.primary-soft}"
    textColor: "{colors.primary}"
    rounded: "{rounded.full}"
    padding: 8px
---

# UtilitățiRO — Interfață pe Înțelesul Tuturor

## Overview
UtilitățiRO este gândit în primul rând pentru oameni obișnuiți din România (inclusiv părinți și bunici care folosesc internetul doar pentru Facebook sau WhatsApp) și răspunde în 3 secunde la 4 întrebări simple:
1. **E scump sau ieftin curentul azi și la ce oră e cel mai bine să pornesc electrocasnicele?**
2. **La cine plătesc cea mai mică factură la curent și gaze în județul meu și cât economisesc pe an?**
3. **Cât costă apa și canalizarea în județul meu?**
4. **Cum primesc un anunț când scade prețul?**

Pentru utilizatorii tehnici (ingineri, analiști), un comutator discret **„Mod avansat”** dezvăluie datele complete de bursă (`lei/MWh`, `EUR`, rezoluție `15 min`, `ENTSO-E`, mixul detaliat `Transelectrica`, hash-uri `SHA-256`, `Redis`, `TimescaleDB` și `/health`).

## Colors
- **Fond calm de zi (`#F6F8FB`) și panouri albe aerisite (`#FFFFFF`):** Contrast ridicat (WCAG AAA pe textul principal `#102033`), ușor de citit chiar și pe ecrane de telefon în lumină puternică.
- **Semafor intuitiv:** Verde (`#127A48`) pentru ore ieftine / cea mai mică factură / economii; Portocaliu (`#B45309`) pentru normal / atenționări; Roșu (`#C81E1E`) pentru ore de vârf / oferte scumpe.
- **Identitate pe utilități:** Albastru cobalt (`#1459E6`) pentru curent electric, ambră caldă (`#C25E0A`) pentru gaze naturale, teal (`#0A7B75`) pentru apă și canalizare.

## Typography
- **Plus Jakarta Sans** la dimensiuni confortabile (`15px–16px` text curent, `28px–34px` sume importante în lei) cu diacritice românești impecabile.
- Fără acronime tehnice (`PZU`, `PT15M`, `ROPEX_DAM`, `DEER`, `SHA-256`, `SSE`) în **Modul simplu**.
- Cifre afișate întotdeauna cu `tabular-nums` și unități familiare (`lei/lună`, `lei/kWh`, `lei/m³`).

## Layout
- Container centrat confortabil (`max-width: 1180px` în Mod simplu pentru scanare ușoară cu privirea; `1400px` în Mod avansat).
- **Selector global de județ** vizibil mereu în antet: utilizatorul alege o singură dată județul său (ex. *Brașov*) și aplicația configurează automat operatorul de distribuție la curent/gaze și operatorul regional de apă.
- Navigație clară cu doar **4 butoane mari** în Modul simplu (`Acasă`, `Curent & Gaze`, `Apă`, `Alerte`), cu înălțime generoasă de apăsare (`>= 44px`).

## Elevation & Depth
- Carduri curate cu bordură clară (`1px solid #DCE4EE`) și umbră extrem de discretă (`0 1px 3px rgba(16,32,51,0.04)`), fără efecte agresive sau culori țipătoare.

## Shapes
- Colțuri prietenoase (`12px–14px` pe carduri, `10px` pe butoane și input-uri, `9999px` pe badge-uri de status).

## Do's and Don'ts
- **Do:** Folosește propoziții scurte, calde și concrete în limba română („Apartament 2 camere”, „Economisești 1.500 lei pe an”, „Cea mai ieftină oră azi: 03:00”).
- **Do:** Afișează prețurile cu TVA inclus implicit în Modul simplu, ca pe factura reală.
- **Don't:** Nu cere utilizatorului să știe câți kWh consumă sau ce operator de distribuție are — oferă preseturi intuitive (Garsonieră / 2 camere / 3 camere / Casă) și derivă rețeaua automat din județ.
- **Don't:** Nu înghesui tabele cu 7 coloane tehnice în modul implicit; folosește carduri ușor de citit atât pe calculator, cât și pe telefon.
