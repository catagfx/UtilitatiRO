import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ro.utilitati.app',
  appName: 'UtilitățiRO',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // iOS WKWebView serves the bundled app from capacitor://localhost.
    // The API base URL is resolved in src/utils/api.ts (Render by default).
    iosScheme: 'capacitor',
    cleartext: true,
  },
  android: {
    backgroundColor: '#FFFFFF',
    allowMixedContent: true,
  },
  ios: {
    backgroundColor: '#FFFFFF',
    contentInset: 'automatic',
    scrollEnabled: true,
    allowsLinkPreview: false,
  },
};

export default config;
