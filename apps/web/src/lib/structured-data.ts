/**
 * schema.org builders (JSON-LD) for the public pages. Pure: the pages pass translated strings,
 * so the same builders serve every locale.
 */
import { APP_URL } from './seo';

export const SITE_NAME = 'Rutamigo';
const ORG_ID = `${APP_URL}/#organization`;
const SITE_ID = `${APP_URL}/#website`;

export function organizationLd(description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID,
    name: SITE_NAME,
    url: APP_URL,
    logo: `${APP_URL}/icons/icon-512x512.png`,
    description,
  };
}

export function websiteLd(locale: string, description: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': SITE_ID,
    name: SITE_NAME,
    url: `${APP_URL}/${locale}`,
    inLanguage: locale,
    description,
    publisher: { '@id': ORG_ID },
  };
}

/** `<script type="application/ld+json">` body: escapes `<` so a string can never close the tag. */
export const jsonLdHtml = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');

/** Breadcrumb trail of a page (`path` relative to the site, e.g. `/es/noticias`). */
export function breadcrumbLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${APP_URL}${item.path}`,
    })),
  };
}

/** An ordered list of pages (article lists), so search engines see every item as one set. */
export function itemListLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      url: `${APP_URL}${item.path}`,
    })),
  };
}

/** A published article: NewsArticle for news (the only type for now), Article otherwise. */
export function articleLd(input: {
  type: string;
  headline: string;
  description: string;
  path: string;
  locale: string;
  publishedAt: string;
  updatedAt: string;
  image?: string;
  /** Sports the article is about (translated names). */
  about?: string[];
}) {
  const url = `${APP_URL}${input.path}`;
  return {
    '@context': 'https://schema.org',
    '@type': input.type === 'news' ? 'NewsArticle' : 'Article',
    ...(input.about?.length ? { about: input.about.map((name) => ({ '@type': 'Thing', name })) } : {}),
    headline: input.headline,
    description: input.description,
    url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    inLanguage: input.locale,
    datePublished: input.publishedAt,
    dateModified: input.updatedAt,
    ...(input.image ? { image: [input.image] } : {}),
    author: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
  };
}

type LdTown = { name: string; provinceName?: string | null };

/** A town as a schema.org PostalAddress (Rutamigo works with Spanish municipalities). */
const townAddress = (town: LdTown) => ({
  '@type': 'PostalAddress',
  addressLocality: town.name,
  ...(town.provinceName ? { addressRegion: town.provinceName } : {}),
  addressCountry: 'ES',
});

/**
 * A public meetup as a SportsEvent (Google's event rich result): start (and end when the
 * duration is known), status, where people meet and who organises it.
 */
export function meetupEventLd(input: {
  name: string;
  description: string;
  path: string;
  startDate: string;
  durationMinutes?: number | null;
  cancelled: boolean;
  sport: string;
  town: LdTown;
  meetingPoint?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  organizer: { name: string; path?: string } | null;
  image?: string;
}) {
  const url = `${APP_URL}${input.path}`;
  const end =
    input.durationMinutes && input.durationMinutes > 0
      ? new Date(Date.parse(input.startDate) + input.durationMinutes * 60_000).toISOString()
      : undefined;
  const hasGeo = typeof input.latitude === 'number' && typeof input.longitude === 'number';
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: input.name,
    description: input.description,
    url,
    startDate: input.startDate,
    ...(end ? { endDate: end } : {}),
    eventStatus: `https://schema.org/${input.cancelled ? 'EventCancelled' : 'EventScheduled'}`,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    sport: input.sport,
    location: {
      '@type': 'Place',
      name: input.meetingPoint || input.town.name,
      address: townAddress(input.town),
      ...(hasGeo ? { geo: { '@type': 'GeoCoordinates', latitude: input.latitude, longitude: input.longitude } } : {}),
    },
    ...(input.organizer
      ? {
          organizer: input.organizer.path
            ? { '@type': 'SportsOrganization', name: input.organizer.name, url: `${APP_URL}${input.organizer.path}` }
            : { '@type': 'Person', name: input.organizer.name },
        }
      : {}),
    ...(input.image ? { image: [input.image] } : {}),
    isAccessibleForFree: true,
  };
}

/** A public group as a SportsOrganization. */
export function groupLd(input: {
  name: string;
  description?: string | null;
  path: string;
  sports: string[];
  town: LdTown | null;
  image?: string;
  sameAs: (string | null | undefined)[];
}) {
  const sameAs = input.sameAs.filter((link): link is string => Boolean(link));
  return {
    '@context': 'https://schema.org',
    '@type': 'SportsOrganization',
    name: input.name,
    url: `${APP_URL}${input.path}`,
    ...(input.description ? { description: input.description } : {}),
    sport: input.sports,
    ...(input.town ? { address: townAddress(input.town) } : {}),
    ...(input.image ? { logo: input.image, image: input.image } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}
