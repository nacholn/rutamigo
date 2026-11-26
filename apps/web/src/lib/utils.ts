export { cn } from '@rutamigo/ui';

/** Replaces the locale prefix of a path: ('/es/private/profile', 'en') → '/en/private/profile'. */
export function switchLocalePath(pathname: string, locale: string): string {
  const match = pathname.match(/^\/(es|en|fr)(?=\/|$)/);
  if (!match) return `/${locale}${pathname === '/' ? '' : pathname}`;
  return `/${locale}${pathname.slice(match[0].length)}`;
}

/** Path without the locale prefix: '/es/private' → '/private'. */
export function stripLocale(pathname: string): string {
  return pathname.replace(/^\/(es|en|fr)(?=\/|$)/, '') || '/';
}

/** First name for greetings: 'Ana García' → 'Ana'. */
export function firstName(name: string | null | undefined): string {
  return (name || '').trim().split(/\s+/)[0] || '';
}

/** Initials for avatars: 'Ana García López' → 'AG'. */
export function initials(name: string | null | undefined): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** Only same-site relative paths are allowed as post-login redirects. */
export function safeReturnUrl(value: string | null | undefined, fallback: string): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return fallback;
  }
  return value;
}
