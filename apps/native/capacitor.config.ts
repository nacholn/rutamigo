import type { CapacitorConfig } from '@capacitor/cli';

// Native resources cannot read packages/ui/src/theme.css: these mirror its brand tokens
// (docs/guides/BRAND.md). Ink = --brand-ink, Paper = --brand-paper.
const INK = '#1B1035';
const PAPER = '#FFF9F4';

const config: CapacitorConfig = {
  appId: 'com.rutamigo.app',
  appName: 'Rutamigo',
  // Filled by `cnnk build` (capacitor-next-native-kit) with the static export of apps/web.
  // NO server.url — the bundle ships inside the app (store compliance).
  webDir: 'www',
  zoomEnabled: true,
  server: {
    // Android WebView origin becomes https://localhost (iOS: capacitor://localhost); both are
    // allowed by the backend and realtime CORS (apps/backend/src/lib/native-origins.ts).
    androidScheme: 'https',
  },
  plugins: {
    // Hidden by NativeBridge once the session is resolved (apps/web/src/lib/native/native-splash.ts).
    SplashScreen: { launchAutoHide: false, launchFadeOutDuration: 300, backgroundColor: INK, showSpinner: false },
    // iOS: 'none' because the WebView container itself ends above the keyboard (SceneDelegate.swift).
    Keyboard: { resize: 'none', style: 'dark' },
    SystemBars: { style: 'LIGHT' },
    SocialLogin: { providers: { google: true, facebook: false, apple: true, twitter: false }, logLevel: 1 },
  },
  android: { allowMixedContent: false, backgroundColor: PAPER },
  ios: { contentInset: 'never', backgroundColor: PAPER },
};

export default config;
