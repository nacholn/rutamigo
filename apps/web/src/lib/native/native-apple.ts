/**
 * Native Sign in with Apple for the iOS app: the system Apple ID sheet (Face ID)
 * returns an identity token that Supabase accepts through signInWithIdToken.
 *
 * Only offered in the iOS app (App Store guideline 4.8: an app with Google sign-in must
 * offer Sign in with Apple too). Setup (App ID capability, Supabase provider with the
 * bundle id) is in docs/deployment/FEATURE_NATIVE_APPS.md.
 */

import { createNoncePair } from '@/lib/native/native-google';

/** Thrown when the user closes the Apple sheet: not an error worth showing. */
export class NativeAppleCancelled extends Error {}

// ASAuthorizationError.canceled is code 1001; its localized message rarely says "cancel".
const isCancellation = (err: unknown) => /cancel|1001/i.test(err instanceof Error ? err.message : String(err));

export interface NativeAppleResult {
  idToken: string;
  /** Raw nonce for Supabase (Apple received its SHA-256 digest). */
  nonce: string;
  /** Apple only sends the name on the first authorization for this app. */
  fullName: string | null;
}

/** True inside the iOS app (Capacitor), where the native Apple sheet is available. */
export async function isNativeIos(): Promise<boolean> {
  const { Capacitor } = await import('@capacitor/core');
  return Capacitor.getPlatform() === 'ios';
}

let initialized: Promise<void> | null = null;

export async function nativeAppleSignIn(): Promise<NativeAppleResult> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  // Empty redirectUrl: iOS returns the token straight to the app, no backend hop.
  initialized ??= SocialLogin.initialize({ apple: { redirectUrl: '' } }).catch((err: unknown) => {
    initialized = null;
    throw err;
  });
  await initialized;

  const nonce = await createNoncePair();
  try {
    const res = await SocialLogin.login({
      provider: 'apple',
      options: { scopes: ['email', 'name'], nonce: nonce.hashed },
    });
    if (res.provider !== 'apple' || !('idToken' in res.result) || !res.result.idToken) {
      throw new Error('Apple sign-in returned no ID token');
    }
    const { givenName, familyName } = res.result.profile ?? { givenName: null, familyName: null };
    const fullName = [givenName, familyName].filter(Boolean).join(' ').trim() || null;
    return { idToken: res.result.idToken, nonce: nonce.raw, fullName };
  } catch (err) {
    if (isCancellation(err)) throw new NativeAppleCancelled();
    throw err;
  }
}
