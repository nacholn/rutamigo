/** Public URL of the web (canonical links, sitemap, Open Graph). */
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');

/** Browser UI colour in light mode: Paper, the brand light (same as --background). */
export const THEME_COLOR_LIGHT = '#FFF9F4';
/** Browser UI colour in dark mode: Ink, the brand dark (same as .dark --background). */
export const THEME_COLOR_DARK = '#1B1035';
/** Default (manifest, splash): Ink. */
export const THEME_COLOR = THEME_COLOR_DARK;

/** Viewport `themeColor`: follows the device colour scheme (ThemeContext overrides it at runtime). */
export const THEME_COLORS = [
  { media: '(prefers-color-scheme: light)', color: THEME_COLOR_LIGHT },
  { media: '(prefers-color-scheme: dark)', color: THEME_COLOR_DARK },
];
