// Konfigurasi Capacitor untuk membungkus [EXAM'S] menjadi aplikasi Android (.apk / .aab)
// Jalankan: npx cap init "[EXAM'S]" id.exams.app && npx cap add android
const config = {
  appId: 'id.exams.app',
  appName: "[EXAM'S]",
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#1d4ed8',
      showSpinner: false,
    },
  },
};

export default config;
