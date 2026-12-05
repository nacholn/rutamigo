/**
 * Launch splash of the Capacitor app (apps/native). It is not hidden automatically
 * (capacitor.config.ts: launchAutoHide false): it stays up, with its fade-out, until the
 * session is resolved, so the app opens on its first real screen instead of flashing
 * the loading screen. NativeBridge calls hideNativeSplash(); SPLASH_SAFETY_TIMEOUT_MS
 * guarantees it never stays up for good. No-op on the website.
 */
import { isNativeBuild } from './native-path';

export const SPLASH_SAFETY_TIMEOUT_MS = 6000;

let hidden = false;

/** Hides the launch splash once. Never throws. */
export async function hideNativeSplash(): Promise<void> {
  if (!isNativeBuild || hidden) return;
  hidden = true;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch (error) {
    console.error('[NativeSplash] Could not hide the splash screen:', error);
  }
}
