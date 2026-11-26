import { NextRequest, NextResponse } from 'next/server';
import { confirmRedirectPath } from '@/lib/auth-links';

/**
 * Target of the custom Supabase email templates:
 * /auth/confirm?token_hash=…&type=signup|recovery&locale=es
 * Hands the token to /[locale]/auth/callback, which verifies it in the browser (the session
 * has to be created there). Works on any device, unlike PKCE `?code=` links.
 */
export function GET(request: NextRequest) {
  const url = new URL(request.url);
  const path = confirmRedirectPath({
    tokenHash: url.searchParams.get('token_hash'),
    type: url.searchParams.get('type'),
    locale: url.searchParams.get('locale'),
    cookieLocale: request.cookies.get('NEXT_LOCALE')?.value,
  });
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  return NextResponse.redirect(new URL(path, appUrl));
}
