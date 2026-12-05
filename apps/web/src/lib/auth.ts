import type { EmailOtpType } from './auth-links';
import type { NativeProvider } from './native/native-auth';
import { isNativeBuild } from './native/native-path';
import { getSupabase } from './supabase';

/**
 * Supabase Auth actions for the auth pages. Every function resolves to `{ error }` with a
 * translation key (`auth.errors.<key>`) instead of throwing, so pages only render it.
 */

export const MIN_PASSWORD_LENGTH = 8;

export const AUTH_ERROR_KEYS = [
  'invalidCredentials',
  'emailNotConfirmed',
  'weakPassword',
  'samePassword',
  'rateLimited',
  'linkExpired',
  'network',
  'generic',
] as const;
export type AuthErrorKey = (typeof AUTH_ERROR_KEYS)[number];

const CODE_TO_KEY: Record<string, AuthErrorKey> = {
  invalid_credentials: 'invalidCredentials',
  email_not_confirmed: 'emailNotConfirmed',
  weak_password: 'weakPassword',
  same_password: 'samePassword',
  over_email_send_rate_limit: 'rateLimited',
  over_request_rate_limit: 'rateLimited',
  otp_expired: 'linkExpired',
  flow_state_expired: 'linkExpired',
  flow_state_not_found: 'linkExpired',
  bad_code_verifier: 'linkExpired',
};

/** Supabase AuthError (or anything thrown) → translation key. */
export function authErrorKey(error: unknown): AuthErrorKey {
  if (!error || typeof error !== 'object') return 'generic';
  const { code, status, name } = error as { code?: string; status?: number; name?: string };
  if (code && CODE_TO_KEY[code]) return CODE_TO_KEY[code];
  if (status === 429) return 'rateLimited';
  if (name === 'AuthRetryableFetchError' || status === 0 || error instanceof TypeError) {
    return 'network';
  }
  return 'generic';
}

type AuthResult = { error: AuthErrorKey | null };

const result = (error: unknown): AuthResult => ({ error: error ? authErrorKey(error) : null });

/**
 * Where Supabase sends the user back (PKCE code), optionally continuing to `next`. In the native
 * app the page origin is https://localhost / capacitor://localhost, which an email link cannot
 * open: confirmation and reset links go to the website instead (FEATURE_NATIVE_APPS.md).
 */
export function authCallbackUrl(
  locale: string,
  next?: string,
  native: boolean = isNativeBuild
): string {
  const origin = (native && process.env.NEXT_PUBLIC_APP_URL) || window.location.origin;
  const url = new URL(`/${locale}/auth/callback`, origin);
  if (next) url.searchParams.set('next', next);
  return url.toString();
}

export async function signInWithEmail(email: string, password: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/**
 * Creates the account. `needsConfirmation` is true when Supabase sends a confirmation email
 * first (the default); with confirmations off, the session starts right away. For privacy,
 * Supabase answers the same for an email that already has an account.
 */
export async function signUpWithEmail(
  email: string,
  password: string,
  locale: string
): Promise<AuthResult & { needsConfirmation: boolean }> {
  try {
    const { data, error } = await getSupabase().auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: authCallbackUrl(locale), data: { locale } },
    });
    return { ...result(error), needsConfirmation: !data.session };
  } catch (error) {
    return { ...result(error), needsConfirmation: false };
  }
}

export async function resendConfirmation(email: string, locale: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.resend({
      type: 'signup',
      email: email.trim(),
      options: { emailRedirectTo: authCallbackUrl(locale) },
    });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/** Leaves the page for Google; it comes back to the callback. */
export async function signInWithGoogle(locale: string, next?: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: authCallbackUrl(locale, next) },
    });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/**
 * Native app only (docs/deployment/FEATURE_NATIVE_APPS.md): Google account picker or Apple ID
 * sheet → ID token → Supabase session, without leaving the app. Closing the picker is not an
 * error. Loaded lazily so the Capacitor plugins never reach the website bundle.
 */
export async function signInWithProviderNative(provider: NativeProvider): Promise<AuthResult> {
  try {
    const { nativeSignIn } = await import('./native/native-auth');
    const res = await nativeSignIn(getSupabase(), provider);
    if (res.ok || res.cancelled) return { error: null };
    console.error(`[Auth] Native ${provider} sign-in failed:`, res.message);
    return { error: 'generic' };
  } catch (error) {
    return result(error);
  }
}

export async function sendPasswordReset(email: string, locale: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: authCallbackUrl(locale, `/${locale}/reset-password`),
    });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/** Sets a new password for the signed-in user (after the reset link). */
export async function updatePassword(password: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.updateUser({ password });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/** Exchanges the PKCE code of a confirmation, reset or OAuth link for a session. */
export async function exchangeAuthCode(code: string): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.exchangeCodeForSession(code);
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/**
 * Verifies a `token_hash` from a custom email template (sign-up confirmation, recovery…) and
 * starts the session. Unlike a PKCE code it works on any device.
 */
export async function verifyEmailToken(tokenHash: string, type: EmailOtpType): Promise<AuthResult> {
  try {
    const { error } = await getSupabase().auth.verifyOtp({ token_hash: tokenHash, type });
    return result(error);
  } catch (error) {
    return result(error);
  }
}

/** Ends the session on this device (local scope: other devices stay signed in). */
export async function signOut(): Promise<void> {
  try {
    await getSupabase().auth.signOut({ scope: 'local' });
  } catch (error) {
    console.error('[Auth] Sign-out failed:', error);
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}
