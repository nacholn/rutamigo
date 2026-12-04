/**
 * Theme preference (docs/features/FEATURE_THEME.md): `light | dark | system`, default `system`.
 * Stored in the `ra_theme` cookie (1 year) and mirrored in localStorage (`ra_theme`, through
 * lib/storage.ts). The `.dark` class on <html> switches the tokens in packages/ui/src/theme.css.
 */
import { THEME_COLOR_DARK, THEME_COLOR_LIGHT } from '@/lib/seo';

export const THEME_MODES = ['light', 'dark', 'system'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];
export type ResolvedTheme = 'light' | 'dark';

export const DEFAULT_THEME_MODE: ThemeMode = 'system';
export const THEME_COOKIE = 'ra_theme';
/** lib/storage.ts adds the `ra_` prefix: localStorage key `ra_theme`. */
export const THEME_STORAGE_KEY = 'theme';
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export function isThemeMode(value: unknown): value is ThemeMode {
  return typeof value === 'string' && (THEME_MODES as readonly string[]).includes(value);
}

/** Anything unknown or missing is `system`. */
export function parseThemeMode(value: string | null | undefined): ThemeMode {
  return isThemeMode(value) ? value : DEFAULT_THEME_MODE;
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

/** The `ra_theme` value from a `document.cookie`-style string (null when missing). */
export function readThemeCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === THEME_COOKIE) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** `document.cookie` assignment for a mode: 1 year, whole site, SameSite=Lax. */
export function themeCookieString(mode: ThemeMode): string {
  return `${THEME_COOKIE}=${mode}; Max-Age=${THEME_COOKIE_MAX_AGE}; Path=/; SameSite=Lax`;
}

export function prefersDarkScheme(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
  } catch {
    return false;
  }
}

/**
 * Applies a resolved theme to <html>: the `.dark` class, `color-scheme`, and the browser UI
 * colour. In `system` mode the media-query theme-color tags keep their own values.
 */
export function applyTheme(resolved: ResolvedTheme, mode: ThemeMode, root: HTMLElement = document.documentElement): void {
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  const metas = root.ownerDocument.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((meta) => {
    if (meta.dataset.raDefault === undefined) meta.dataset.raDefault = meta.content;
    meta.content =
      mode === 'system' ? meta.dataset.raDefault : resolved === 'dark' ? THEME_COLOR_DARK : THEME_COLOR_LIGHT;
  });
}

/**
 * Runs in <head> before the first paint (layout.tsx), so a dark device never flashes the light
 * theme: cookie first, then the localStorage mirror, then the system preference. Kept tiny and
 * dependency-free; it must never throw.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var m=null,c=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE}=([^;]+)/);if(c)m=c[1];if(!m){try{m=localStorage.getItem('ra_${THEME_STORAGE_KEY}')}catch(e){}}if(m!=='light'&&m!=='dark')m='system';var d=m==='dark'||(m==='system'&&window.matchMedia&&window.matchMedia('${DARK_QUERY}').matches);var r=document.documentElement;if(d)r.classList.add('dark');r.style.colorScheme=d?'dark':'light'}catch(e){}})();`;
