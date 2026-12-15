#!/usr/bin/env bash
set -euo pipefail

# Generează cheia de semnare (upload keystore) necesară pentru încărcarea .aab pe Google Play Console.
# NU încărca niciodată fișierul .jks în Git! Păstrează-l în siguranță (ex. în managerul tău de parole).

OUT_FILE="${1:-$HOME/utilitati-ro-upload-keystore.jks}"
ALIAS="${2:-utilitati-upload}"

if [[ -f "$OUT_FILE" ]]; then
  echo "Fișierul $OUT_FILE există deja. Nu îl suprascriu."
  exit 1
fi

echo "==> Generez upload keystore pentru Google Play la: $OUT_FILE"
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$OUT_FILE" \
  -alias "$ALIAS" \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000

echo ""
echo "Gata! Pentru semnare automată în GitHub Actions, adaugă următoarele 4 secrete în:"
echo "  GitHub -> Settings -> Secrets and variables -> Actions -> New repository secret"
echo ""
echo "  1. ANDROID_KEYSTORE_BASE64   = $(base64 -w 0 "$OUT_FILE" | head -c 40)... (rulează: base64 -w 0 \"$OUT_FILE\")"
echo "  2. ANDROID_KEYSTORE_PASSWORD = <parola aleasă mai sus>"
echo "  3. ANDROID_KEY_ALIAS         = $ALIAS"
echo "  4. ANDROID_KEY_PASSWORD      = <parola cheii>"
echo ""
echo "Sau pentru a semna local fișierul .aab descărcat:"
echo "  jarsigner -verbose -sigalg SHA256withRSA -digestalg SHA-256 -keystore \"$OUT_FILE\" android-builds/UtilitatiRO-playstore-release.aab \"$ALIAS\""
