import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ro.utilitati.app',
  appName: 'UtilitățiRO',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: true,
  },
  android: {
    backgroundColor: '#FFFFFF',
    allowMixedContent: true,
  },
};

export default config;
