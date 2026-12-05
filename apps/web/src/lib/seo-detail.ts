import type { Metadata } from 'next';
import {
  publicPath,
  imageUrl,
  WEB_LOCALES,
  type PublicGroupDetail,
  type PublicMeetupDetail,
  type PublicRouteDetail,
  type SportSlug,
} from '@rutamigo/config';
import { APP_URL } from './seo';

/**
 * Titles, descriptions and <head> metadata of the public detail pages (meetups, groups, routes).
 * Pure: the page passes a translator of the whole message tree (`getTranslations({ locale })`).
 */
export type Translate = (key: string, values?: Record<string, string | number>) => string;
export type DetailSection = 'meetups' | 'groups' | 'routes';
export type DetailMeta = { title: string; description: string };

/** Search results show ~155 characters; longer text is cut at a word, with an ellipsis. */
export const DESCRIPTION_MAX = 155;

export function clip(text: string, max = DESCRIPTION_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:·-]+$/, '')}…`;
}

/** Groups and meetups have translated paths (/es/grupos, /es/citas); routes keep the English one. */
export const detailPath = (locale: string, section: DetailSection, slug: string) =>
  section === 'routes' ? `/${locale}/routes/${slug}` : publicPath(locale, section, slug);

/** «sáb, 14 dic, 9:00» in the meetup's own time zone (where people actually meet). */
export function formatMeetupWhen(startsAt: string, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(startsAt));
}

const km = (value: number, locale: string) =>
  `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} km`;

/** «Running y Trail», with the catalogue names. */
export function sportNames(t: Translate, sports: SportSlug[], locale: string): string {
  const names = sports.map((sport) => t(`sports.${sport}.name`));
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

/** Facts first (sport, date, town, level, distance), then the organiser's own text. */
export function meetupMeta(meetup: PublicMeetupDetail, locale: string, t: Translate): DetailMeta {
  const sport = t(`sports.${meetup.sport}.name`);
  const place = meetup.municipality.name;
  const facts = [
    t('meetups.public.seoWhen', { sport, when: formatMeetupWhen(meetup.startsAt, meetup.timezone, locale), place }),
    meetup.level ? t(`levels.${meetup.level}`) : null,
    meetup.distanceKm ? km(meetup.distanceKm, locale) : null,
  ].filter((part): part is string => Boolean(part));
  const text = meetup.description?.trim();
  return {
    title: t('meetups.public.seoTitle', { title: meetup.title, sport, place }),
    description: clip(text ? `${facts.join(' · ')}. ${text}` : facts.join(' · ')),
  };
}

export function groupMeta(group: PublicGroupDetail, locale: string, t: Translate): DetailMeta {
  const sports = sportNames(t, group.sports.map((s) => s.sport), locale);
  const base = group.municipality
    ? t('groups.public.seoIn', { sports, place: group.municipality.name })
    : t('groups.public.seoAnywhere', { sports });
  const text = group.description?.trim();
  return {
    title: group.name,
    description: clip(
      text ? `${base}. ${text}` : `${base} · ${t('groups.public.seoMembers', { count: group.counts.members })}`
    ),
  };
}

export function routeMeta(route: PublicRouteDetail, locale: string, t: Translate): DetailMeta {
  const place = route.municipality.name;
  const sports = sportNames(t, route.sports.map((s) => s.sport), locale);
  const facts = [
    t('routes.public.seoFrom', { sports, place }),
    route.distanceKm ? km(route.distanceKm, locale) : null,
    route.elevationGainM ? t('routes.public.seoGain', { meters: Math.round(route.elevationGainM) }) : null,
  ].filter((part): part is string => Boolean(part));
  const text = route.description?.trim();
  return {
    title: route.distanceKm
      ? t('routes.public.seoTitle', { title: route.title, distance: km(route.distanceKm, locale), place })
      : t('routes.public.seoTitleNoDistance', { title: route.title, place }),
    description: clip(text ? `${facts.join(' · ')}. ${text}` : facts.join(' · ')),
  };
}

/** Absolute URL of a stored image at its large size (Open Graph, JSON-LD). */
export const largeImageUrl = (pathBase: string | null): string | undefined =>
  pathBase ? `${APP_URL}${imageUrl(pathBase, 'large')}` : undefined;

/**
 * <head> of a detail page: canonical with the real slug (a meetup opened by id points to its
 * slug), the same page in every web locale + x-default, Open Graph and Twitter card.
 */
export function detailMetadata(input: {
  locale: string;
  section: DetailSection;
  slug: string;
  title: string;
  description: string;
  image?: string;
  noindex?: boolean;
}): Metadata {
  const canonical = `${APP_URL}${detailPath(input.locale, input.section, input.slug)}`;
  const languages: Record<string, string> = Object.fromEntries(
    WEB_LOCALES.map((l) => [l, `${APP_URL}${detailPath(l, input.section, input.slug)}`])
  );
  const images = input.image ? [{ url: input.image, alt: input.title }] : undefined;
  return {
    title: input.title,
    description: input.description,
    alternates: { canonical, languages: { ...languages, 'x-default': languages.es ?? canonical } },
    openGraph: {
      type: 'website',
      title: input.title,
      description: input.description,
      url: canonical,
      ...(images ? { images } : {}),
    },
    twitter: {
      card: images ? 'summary_large_image' : 'summary',
      title: input.title,
      description: input.description,
      ...(images ? { images: [images[0].url] } : {}),
    },
    ...(input.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
