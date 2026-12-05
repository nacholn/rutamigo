'use client';

import { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { setHapticsDriver } from '@/lib/haptics';
import { apiUrl, nativeUploadUrl } from '@/lib/native/api-url';
import { createNativeHapticsDriver } from '@/lib/native/native-haptics';
import { registerNativeKeyboard } from '@/lib/native/native-keyboard';
import { isNativeBuild } from '@/lib/native/native-path';
import { hideNativeSplash, SPLASH_SAFETY_TIMEOUT_MS } from '@/lib/native/native-splash';

/**
 * The static export has no Next.js rewrites, so relative backend calls such as
 * fetch('/api/private/...') would hit the app's own https://localhost origin. Inside the
 * native app they go to the website instead (apiUrl). Installed at module load so it is in
 * place before any provider effect fetches.
 */
export function installNativeFetch(target: { fetch: typeof fetch }): void {
  const original = target.fetch.bind(target);
  const patched: typeof fetch = (input, init) =>
    original(typeof input === 'string' ? apiUrl(input, true) : input, init);
  target.fetch = patched;
}

if (isNativeBuild && typeof window !== 'undefined') {
  installNativeFetch(window);
}

/**
 * Where a tapped link should open outside the WebView, or null to let it be: uploaded files
 * (GPX downloads) and links to other sites go to the system browser.
 */
export function externalTarget(href: string | null | undefined, appOrigin: string): string | null {
  const upload = nativeUploadUrl(href);
  if (upload) return upload;
  if (!href || !/^https?:\/\//i.test(href)) return null;
  try {
    return new URL(href).origin === appOrigin ? null : href;
  } catch {
    return null;
  }
}

/**
 * Glue between the web app and the Capacitor shell (apps/native,
 * docs/deployment/FEATURE_NATIVE_APPS.md). Rendered by the locale layout only in the native
 * build; renders nothing.
 */
export function NativeBridge() {
  const { status } = useAuth();

  // Launch splash: hidden once the session (and the profile) is known, or after a safety
  // timeout so a slow or offline start never keeps it up.
  const sessionResolved = status !== 'loading';
  useEffect(() => {
    if (!isNativeBuild) return;
    if (sessionResolved) {
      void hideNativeSplash();
      return;
    }
    const timer = setTimeout(() => void hideNativeSplash(), SPLASH_SAFETY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [sessionResolved]);

  // Uploaded files and other sites: the WebView can neither save downloads nor should it
  // leave the app, so they open in the system browser.
  useEffect(() => {
    if (!isNativeBuild) return;
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.('a');
      const url = externalTarget(anchor?.getAttribute('href'), window.location.origin);
      if (!url) return;
      event.preventDefault();
      import('@capacitor/browser')
        .then(({ Browser }) => Browser.open({ url }))
        .catch((err: unknown) => console.error('[NativeBridge] Could not open the link:', err));
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  // Keyboard open/closed as html.ra-keyboard-open, so CSS hides the tab bar while typing.
  useEffect(() => {
    if (!isNativeBuild) return;
    let removed = false;
    let remove: (() => void) | undefined;
    registerNativeKeyboard()
      .then((cleanup) => {
        if (removed) cleanup();
        else remove = cleanup;
      })
      .catch((err: unknown) => console.error('[NativeBridge] Keyboard listener failed:', err));
    return () => {
      removed = true;
      remove?.();
    };
  }, []);

  // haptic() through @capacitor/haptics.
  useEffect(() => {
    if (!isNativeBuild) return;
    let active = true;
    createNativeHapticsDriver()
      .then((driver) => {
        if (active) setHapticsDriver(driver);
      })
      .catch((err: unknown) => console.error('[NativeBridge] Haptics unavailable:', err));
    return () => {
      active = false;
      setHapticsDriver(null);
    };
  }, []);

  return null;
}
