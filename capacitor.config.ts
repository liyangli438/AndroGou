import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.echomusic.android',
  appName: 'AndroGou',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'http',
    cleartext: true,
  },
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DEFAULT',
      backgroundColor: '#00000000',
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#FAF6F2',
      showSpinner: false,
    },
  },
};

export default config;
