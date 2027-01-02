# UtilitățiRO pe iOS

Aplicația iOS este același cod React + Capacitor ca Android, cu platforma
nativă iOS în `frontend/ios` (bundle ID `ro.utilitati.app`, iOS 16+).
API-ul folosit implicit este cel de producție de pe Render
(`https://utilitati-ro-api.onrender.com`), la fel ca în APK.

## Ce îți trebuie

- Un Mac cu **Xcode** instalat (build-ul iOS nu se poate face pe Windows/Linux).
- Node.js 24 (ca în workflow-urile existente).
- Python 3 + Pillow, o singură dată, pentru iconiță și splash:
  `python3 -m pip install Pillow`

## Rulare pe iPhone-ul tău (gratuit, cu Apple ID-ul tău)

```bash
git clone https://github.com/catagfx/UtilitatiRO.git
cd UtilitatiRO/frontend
npm ci
npm run ios:sync     # build web + cap sync ios
npm run ios:assets   # generează AppIcon + Splash PNG (nu sunt în git)
npm run ios:open     # deschide proiectul în Xcode
```

În Xcode:

1. Selectează targetul **App** → **Signing & Capabilities**.
2. Bifează **Automatically manage signing** și alege **Team**-ul personal
   (Apple ID-ul tău; îl adaugi din Xcode → Settings → Accounts).
3. Dacă Xcode se plânge că bundle ID-ul `ro.utilitati.app` e luat, schimbă-l
   temporar în ceva unic, ex. `ro.utilitati.app.catalin`.
4. Conectează iPhone-ul, selectează-l ca destinație și apasă **Run** (▶).
5. La prima rulare, pe iPhone: **Settings → General → VPN & Device
   Management** → ai încredere în certificatul de dezvoltator.

Limitări ale contului gratuit: aplicația expiră după **7 zile** (o reinstalezi
din Xcode), maximum 3 aplicații sideloaded simultan și fără TestFlight.

## TestFlight / App Store (cont Apple Developer, 99 USD/an)

1. Înscrie-te în Apple Developer Program și creează App ID-ul
   `ro.utilitati.app` + aplicația în App Store Connect.
2. În Xcode: **Product → Archive**, apoi **Distribute App → TestFlight**.
3. Crește `CURRENT_PROJECT_VERSION` la fiecare upload (sau folosește
   inputul `build_number` din workflow-ul de mai jos ca referință).

## Build automat în GitHub Actions

Workflow-ul `.github/workflows/build-ios.yml` rulează pe macOS la fiecare push
pe `main` care atinge `frontend/**` și poate fi pornit manual din tab-ul
**Actions**. El:

- face build web cu `VITE_API_BASE_URL` (implicit Render),
- rulează `cap sync ios` și generează iconița/splash-ul,
- compilează aplicația pentru **Simulator**, fără semnare,
- urcă artefactul `UtilitatiRO-ios-simulator.zip` (`.app` pentru Simulator).

Artefactul din CI **nu** se poate instala pe un iPhone real — pentru asta e
nevoie de semnare, ca mai sus. Rolul lui e să prindă erorile de build iOS
înainte să ajungi în Xcode.

## Note

- Iconița și splash-ul sunt generate din marca din `frontend/public/icon.svg`
  de `frontend/scripts/generate-ios-assets.py`; PNG-urile nu sunt comise în git.
- După orice modificare în frontend: `npm run ios:sync` înainte de Run în Xcode.
- API-ul trebuie să fie HTTPS pe iOS (ATS blochează HTTP simplu); URL-ul Render
  implicit e HTTPS, deci e în regulă. Un backend local pe LAN prin HTTP nu va
  funcționa în aplicația iOS fără excepții ATS adăugate manual în `Info.plist`.
