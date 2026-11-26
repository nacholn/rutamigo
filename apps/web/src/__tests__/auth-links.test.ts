import { describe, expect, it } from 'vitest';
import { confirmRedirectPath, hasAuthError, isEmailOtpType } from '@/lib/auth-links';

describe('confirmRedirectPath', () => {
  it('forwards a valid token to the callback in the locale of the link', () => {
    expect(confirmRedirectPath({ tokenHash: 'abc', type: 'signup', locale: 'fr', cookieLocale: 'en' })).toBe(
      '/fr/auth/callback?token_hash=abc&type=signup'
    );
    expect(confirmRedirectPath({ tokenHash: 'abc', type: 'recovery', locale: 'en' })).toBe(
      '/en/auth/callback?token_hash=abc&type=recovery'
    );
  });

  it('falls back to the cookie locale, then the default', () => {
    expect(confirmRedirectPath({ tokenHash: 'abc', type: 'signup', locale: '', cookieLocale: 'en' })).toBe(
      '/en/auth/callback?token_hash=abc&type=signup'
    );
    expect(confirmRedirectPath({ tokenHash: 'abc', type: 'signup', locale: 'de', cookieLocale: 'xx' })).toBe(
      '/es/auth/callback?token_hash=abc&type=signup'
    );
  });

  it('turns a missing token or an unknown type into an invalid-link error', () => {
    expect(confirmRedirectPath({ tokenHash: null, type: 'signup' })).toBe('/es/auth/callback?error=invalid_link');
    expect(confirmRedirectPath({ tokenHash: 'abc', type: 'magiclink' })).toBe('/es/auth/callback?error=invalid_link');
  });
});

describe('hasAuthError', () => {
  it('finds errors in the query or the hash', () => {
    expect(hasAuthError('?error=access_denied', '')).toBe(true);
    expect(hasAuthError('?error_description=expired', '')).toBe(true);
    expect(hasAuthError('', '#error=server_error&error_code=otp_expired')).toBe(true);
    expect(hasAuthError('?code=123', '')).toBe(false);
  });
});

describe('isEmailOtpType', () => {
  it('accepts only the email OTP types we handle', () => {
    expect(isEmailOtpType('signup')).toBe(true);
    expect(isEmailOtpType('recovery')).toBe(true);
    expect(isEmailOtpType('sms')).toBe(false);
    expect(isEmailOtpType(null)).toBe(false);
  });
});
