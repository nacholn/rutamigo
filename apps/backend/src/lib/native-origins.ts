/**
 * Origins of the native apps (docs/deployment/FEATURE_NATIVE_APPS.md): the Capacitor WebView
 * serves the bundled web from https://localhost on Android and capacitor://localhost on iOS.
 * Always allowed by CORS: the app calls the API through the website host, and every private
 * endpoint still needs a valid token. Mirrored in apps/realtime/src/cors.ts.
 */
export const NATIVE_APP_ORIGINS: readonly string[] = ['https://localhost', 'capacitor://localhost'];

export function isNativeAppOrigin(origin: string | null | undefined): boolean {
  return !!origin && NATIVE_APP_ORIGINS.includes(origin);
}
