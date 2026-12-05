import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NATIVE_LOCALES,
  isNativeBuild,
  isNativeRoute,
  restoreNativeParams,
  toNativePath,
  toNativeTarget,
  withLocalePrefix,
} from '@/lib/native/native-path';
import { locales } from '@/i18n';
import { apiSrcSet, apiUrl, nativeUploadUrl } from '@/lib/native/api-url';
import { externalTarget, installNativeFetch } from '@/components/native/NativeBridge';
import { authCallbackUrl } from '@/lib/auth';

// What capacitor-next-native-kit injects as NEXT_PUBLIC_NATIVE_ROUTES (subset of the real list).
const ROUTES = [
  '/[locale]',
  '/[locale]/login',
  '/[locale]/onboarding',
  '/[locale]/private',
  '/[locale]/private/meetups',
  '/[locale]/private/meetups/new',
  '/[locale]/private/meetups/[id]',
  '/[locale]/private/meetups/[id]/participants',
  '/[locale]/private/groups/suggestions',
  '/[locale]/private/groups/[slug]',
  '/[locale]/private/chat/[conversationId]',
].map((t) => t.split('/').filter(Boolean));

describe('native build flag', () => {
  it('is off in the web app and the tests', () => {
    expect(isNativeBuild).toBe(false);
  });
});

describe('toNativePath', () => {
  it('points a dynamic page at its pre-rendered placeholder', () => {
    expect(toNativePath('/es/private/meetups/123', ROUTES)).toBe('/es/private/meetups/_/?id=123');
    expect(toNativePath('/es/private/chat/c-9', ROUTES)).toBe('/es/private/chat/_/?conversationId=c-9');
  });

  it('keeps nested segments, existing query and hash', () => {
    expect(toNativePath('/en/private/meetups/m1/participants?tab=waitlisted#top', ROUTES)).toBe(
      '/en/private/meetups/_/participants/?tab=waitlisted&id=m1#top'
    );
  });

  it('prefers static routes over dynamic ones', () => {
    expect(toNativePath('/es/private/meetups/new', ROUTES)).toBe('/es/private/meetups/new');
    expect(toNativePath('/es/private/groups/suggestions', ROUTES)).toBe('/es/private/groups/suggestions');
  });

  it('leaves unknown, external, anchors and already rewritten hrefs untouched', () => {
    expect(toNativePath('/es/login', ROUTES)).toBe('/es/login');
    expect(toNativePath('https://rutamigo.com/es/private/meetups/1', ROUTES)).toBe(
      'https://rutamigo.com/es/private/meetups/1'
    );
    expect(toNativePath('#section', ROUTES)).toBe('#section');
    expect(toNativePath('/es/private/meetups/_/?id=1', ROUTES)).toBe('/es/private/meetups/_/?id=1');
  });
});

describe('paths written without locale (no middleware in the app)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('knows the same locales as the web app', () => {
    expect([...NATIVE_LOCALES]).toEqual([...locales]);
  });

  it('withLocalePrefix adds the locale only when missing', () => {
    expect(withLocalePrefix('/private/meetups', 'en')).toBe('/en/private/meetups');
    expect(withLocalePrefix('/', 'en')).toBe('/en/');
    expect(withLocalePrefix('/es/private', 'en')).toBe('/es/private');
  });

  it('sends the public SEO pages (groups, meetups, news) to the website', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com/');
    expect(isNativeRoute('/es/grupos/club-trail', ROUTES)).toBe(false);
    expect(toNativeTarget('/es/grupos/club-trail', ROUTES)).toBe('https://rutamigo.com/es/grupos/club-trail');
    expect(toNativeTarget('/en/news', ROUTES)).toBe('https://rutamigo.com/en/news');
    expect(toNativeTarget('/private/meetups/5', ROUTES)).toBe('/es/private/meetups/_/?id=5');
  });
});

describe('restoreNativeParams', () => {
  it('replaces placeholder params with the query value', () => {
    expect(restoreNativeParams({ locale: 'es', slug: '_' }, new URLSearchParams('slug=club-trail'))).toEqual({
      locale: 'es',
      slug: 'club-trail',
    });
  });

  it('returns the same object when nothing is a placeholder', () => {
    const params = { locale: 'es', id: '42' };
    expect(restoreNativeParams(params, new URLSearchParams('id=1'))).toBe(params);
    expect(restoreNativeParams(params, null)).toBe(params);
  });
});

describe('apiUrl / apiSrcSet / nativeUploadUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('returns paths unchanged on the web', () => {
    expect(apiUrl('/api/private/me')).toBe('/api/private/me');
    expect(apiSrcSet('/uploads/images/a_200.webp 200w, /uploads/images/a_480.webp 480w')).toBe(
      '/uploads/images/a_200.webp 200w, /uploads/images/a_480.webp 480w'
    );
  });

  it('routes /api and /uploads through the website origin in the native app', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com/');
    expect(apiUrl('/api/private/me?x=1', true)).toBe('https://rutamigo.com/api/private/me?x=1');
    expect(apiUrl('/uploads/images/p/a_480.webp', true)).toBe('https://rutamigo.com/uploads/images/p/a_480.webp');
    expect(apiSrcSet('/uploads/images/a_200.webp 200w, /uploads/images/a_480.webp 480w', true)).toBe(
      'https://rutamigo.com/uploads/images/a_200.webp 200w, https://rutamigo.com/uploads/images/a_480.webp 480w'
    );
  });

  it('keeps bundled static assets local and lets NEXT_PUBLIC_NATIVE_API_BASE override the base', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com');
    expect(apiUrl('/icons/google.svg', true)).toBe('/icons/google.svg');
    vi.stubEnv('NEXT_PUBLIC_NATIVE_API_BASE', 'https://edge.rutamigo.com');
    expect(apiUrl('/api/public/sports', true)).toBe('https://edge.rutamigo.com/api/public/sports');
  });

  it('opens uploaded files (GPX) on the website and ignores other links', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com');
    expect(nativeUploadUrl('/uploads/files/routes/r.gpx')).toBe('https://rutamigo.com/uploads/files/routes/r.gpx');
    expect(nativeUploadUrl('/es/private')).toBeNull();
    expect(nativeUploadUrl(null)).toBeNull();
  });
});

describe('NativeBridge helpers', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('installNativeFetch routes relative backend calls to the website and leaves the rest alone', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com');
    const calls: unknown[] = [];
    const target = {
      fetch: (async (input: RequestInfo | URL) => {
        calls.push(input);
        return new Response('{}');
      }) as typeof fetch,
    };
    installNativeFetch(target);
    await target.fetch('/api/private/me');
    await target.fetch('https://tile.openstreetmap.org/1/1/1.png');
    const url = new URL('https://x.test/a');
    await target.fetch(url);
    expect(calls).toEqual(['https://rutamigo.com/api/private/me', 'https://tile.openstreetmap.org/1/1/1.png', url]);
  });

  it('externalTarget sends uploads and other sites to the system browser, keeps app links', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com');
    const app = 'https://localhost';
    expect(externalTarget('/uploads/files/routes/r.gpx', app)).toBe('https://rutamigo.com/uploads/files/routes/r.gpx');
    expect(externalTarget('https://www.strava.com/routes/1', app)).toBe('https://www.strava.com/routes/1');
    expect(externalTarget('https://localhost/es/private', app)).toBeNull();
    expect(externalTarget('/es/private/meetups/_/?id=1', app)).toBeNull();
    expect(externalTarget('mailto:hola@rutamigo.com', app)).toBeNull();
    expect(externalTarget(null, app)).toBeNull();
  });
});

describe('authCallbackUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('uses the page origin on the web and the website inside the native app', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://rutamigo.com');
    expect(authCallbackUrl('es', undefined, false)).toBe(`${window.location.origin}/es/auth/callback`);
    expect(authCallbackUrl('en', '/en/reset-password', true)).toBe(
      'https://rutamigo.com/en/auth/callback?next=%2Fen%2Freset-password'
    );
  });
});
