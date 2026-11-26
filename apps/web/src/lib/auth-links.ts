import { DEFAULT_LOCALE, isSupportedLocale } from '@rutamigo/config';

/**
 * Supabase email links. Two kinds reach /[locale]/auth/callback:
 * - `?code=…` (PKCE, default templates and Google): only works in the browser that started it;
 * - `?token_hash=…&type=…` (custom templates through /auth/confirm): works on any device,
 *   because verifyOtp needs no code verifier. See docs/features/FEATURE_ACCOUNTS.md.
 */

/** Still on the callback after this long: the round trip failed (expired link, blocked storage…). */
export const CALLBACK_TIMEOUT_MS = 8000;

export const EMAIL_OTP_TYPES = ['signup', 'email', 'recovery', 'email_change'] as const;
export type EmailOtpType = (typeof EMAIL_OTP_TYPES)[number];

export function isEmailOtpType(value: unknown): value is EmailOtpType {
  return typeof value === 'string' && (EMAIL_OTP_TYPES as readonly string[]).includes(value);
}

/**
 * Where /auth/confirm sends a custom-template link. The locale comes from the link
 * (`{{ .Data.locale }}`), else the NEXT_LOCALE cookie, else the default.
 */
export function confirmRedirectPath({
  tokenHash,
  type,
  locale,
  cookieLocale,
}: {
  tokenHash: string | null;
  type: string | null;
  locale?: string | null;
  cookieLocale?: string | null;
}): string {
  const lang = isSupportedLocale(locale) ? locale : isSupportedLocale(cookieLocale) ? cookieLocale : DEFAULT_LOCALE;
  const params = new URLSearchParams();
  if (tokenHash && isEmailOtpType(type)) {
    params.set('token_hash', tokenHash);
    params.set('type', type);
  } else {
    params.set('error', 'invalid_link');
  }
  return `/${lang}/auth/callback?${params.toString()}`;
}

/** Supabase reports a failed, expired or cancelled round trip as `error` in the query or the hash. */
export function hasAuthError(search: string, hash: string): boolean {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  return query.has('error') || query.has('error_description') || fragment.has('error') || fragment.has('error_description');
}
