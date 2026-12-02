/**
 * Shared constants. Never hardcode these values in the apps: import them from here.
 */

export const SUPPORTED_LOCALES = ['es', 'en', 'fr'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = 'es';

export function isSupportedLocale(value: unknown): value is SupportedLocale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Locales the public web serves and offers in its language switch (a subset of
 * SUPPORTED_LOCALES). French is paused: its messages stay, /fr/* redirects to /en/*.
 * Profiles, push texts and the backend still accept every SUPPORTED_LOCALE.
 */
export const WEB_LOCALES = ['es', 'en'] as const satisfies readonly SupportedLocale[];
export type WebLocale = (typeof WEB_LOCALES)[number];

export function isWebLocale(value: unknown): value is WebLocale {
  return typeof value === 'string' && (WEB_LOCALES as readonly string[]).includes(value);
}

/** Text translated per locale (JSONB columns such as sports.name). `es` is always present. */
export type LocalizedText = { es: string } & Partial<Record<SupportedLocale, string>>;

/** The text in `locale`, falling back to Spanish. */
export function localize(text: LocalizedText, locale: string): string {
  return (text as Record<string, string | undefined>)[locale] || text.es;
}

export const SEXES = ['male', 'female', 'other'] as const;
export type Sex = (typeof SEXES)[number];

export const GROUP_TYPES = ['club', 'local', 'general'] as const;
export type GroupType = (typeof GROUP_TYPES)[number];

export const GROUP_ROLES = ['owner', 'admin', 'member'] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];

export const VISIBILITIES = ['public', 'private'] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const JOIN_POLICIES = ['open', 'approval'] as const;
export type JoinPolicy = (typeof JOIN_POLICIES)[number];

export const ROUTE_TYPES = ['circular', 'point_to_point', 'out_and_back'] as const;
export type RouteType = (typeof ROUTE_TYPES)[number];
