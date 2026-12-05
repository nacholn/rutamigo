import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MapPin, UsersRound } from 'lucide-react';
import { isMunicipalitySlug, publicAlternates, publicPath } from '@rutamigo/config';
import { GroupCard } from '@/components/groups/GroupCard';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { LandingMeetupCard } from '@/components/home/UpcomingMeetups';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { cityPath, nearbyCities } from '@/lib/cities';
import { publicGroupPath } from '@/lib/groups';
import { getCitiesWithGroups, getCityBySlug, getCityListings } from '@/lib/seo-api';
import { APP_URL } from '@/lib/seo';
import { breadcrumbLd, itemListLd, jsonLdHtml } from '@/lib/structured-data';

export const revalidate = 900;

export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ locale: string; city: string }> };

async function loadCity(slug: string) {
  return isMunicipalitySlug(slug) ? getCityBySlug(slug) : ({ kind: 'missing' } as const);
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, city: raw } = await props.params;
  const slug = decodeURIComponent(raw);
  const found = await loadCity(slug);
  if (found.kind !== 'found') return {};
  const city = found.data;
  const t = await getTranslations({ locale, namespace: 'groups.cities' });
  const { groups } = await getCityListings(city.id);
  const languages = publicAlternates('cities', city.slug);
  return {
    title: t('cityMetaTitle', { city: city.name }),
    description: t('cityMetaDescription', { city: city.name, province: city.provinceName }),
    alternates: {
      canonical: `${APP_URL}${cityPath(locale, city.slug)}`,
      languages: { es: `${APP_URL}${languages.es}`, en: `${APP_URL}${languages.en}`, 'x-default': `${APP_URL}${languages.es}` },
    },
    // A town without public groups is a thin page: reachable, but not indexed.
    ...(groups !== null && groups.length === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

/**
 * /[locale]/groups/cities/[city] (/es/grupos/ciudades/vigo) — public groups of one town, its next
 * meetups and nearby towns with groups (docs/features/FEATURE_CITY_DIRECTORY.md).
 */
export default async function CityPage(props: Props) {
  const { locale, city: raw } = await props.params;
  setRequestLocale(locale);
  const slug = decodeURIComponent(raw);
  const found = await loadCity(slug);
  if (found.kind === 'missing') notFound();
  if (found.kind === 'unavailable') throw new Error('City lookup unavailable');
  const city = found.data;

  const t = await getTranslations({ locale });
  const [{ groups, meetups }, cities] = await Promise.all([getCityListings(city.id), getCitiesWithGroups()]);
  const nearby = cities ? nearbyCities(city, cities) : [];
  const path = cityPath(locale, city.slug);

  const jsonLd = jsonLdHtml([
    breadcrumbLd([
      { name: t('articles.breadcrumbHome'), path: `/${locale}` },
      { name: t('groups.public.breadcrumb'), path: publicPath(locale, 'groups') },
      { name: t('groups.cities.breadcrumb'), path: publicPath(locale, 'cities') },
      { name: city.name, path },
    ]),
    ...(groups && groups.length > 0
      ? [itemListLd(groups.map((g) => ({ name: g.name, path: publicGroupPath(locale, g.slug) })))]
      : []),
  ]);

  return (
    <PublicGroupsFrame
      locale={locale}
      section="groups"
      alternates={publicAlternates('cities', city.slug)}
      jsonLd={jsonLd}
    >
      <header className="max-w-2xl space-y-2">
        <Link href={publicPath(locale, 'cities')} className="text-sm font-semibold text-muted-foreground hover:text-foreground">
          {t('groups.cities.allCities')}
        </Link>
        <h1 className="font-heading text-3xl font-black sm:text-4xl">{t('groups.cities.cityTitle', { city: city.name })}</h1>
        <p className="text-lg text-muted-foreground">
          {t('groups.cities.citySubtitle', { city: city.name, province: city.provinceName })}
        </p>
      </header>

      <section className="mt-10" aria-label={t('groups.cities.cityTitle', { city: city.name })}>
        {groups && groups.length > 0 ? (
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3" data-testid="city-groups">
            {groups.map((group) => (
              <li key={group.id} className="min-w-0">
                <GroupCard group={group} href={publicGroupPath(locale, group.slug)} />
              </li>
            ))}
          </ul>
        ) : (
          <ListEmptyState icon={<UsersRound />} title={t('groups.cities.cityEmpty', { city: city.name })} />
        )}
      </section>

      {meetups && meetups.length > 0 && (
        <section className="mt-14" aria-labelledby="city-meetups">
          <h2 id="city-meetups" className="text-2xl font-black sm:text-3xl">
            {t('groups.cities.meetupsTitle', { city: city.name })}
          </h2>
          <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {meetups.map((meetup) => (
              <li key={meetup.id} className="min-w-0">
                <LandingMeetupCard meetup={meetup} locale={locale} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {nearby.length > 0 && (
        <section className="mt-14" aria-labelledby="city-nearby">
          <h2 id="city-nearby" className="text-2xl font-black sm:text-3xl">
            {t('groups.cities.nearby')}
          </h2>
          <ul className="mt-6 flex flex-wrap gap-2" data-testid="city-nearby">
            {nearby.map((c) => (
              <li key={c.id}>
                <Link
                  href={cityPath(locale, c.slug)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-semibold transition-colors hover:border-primary"
                >
                  <MapPin className="size-4 text-primary" aria-hidden="true" />
                  {c.name}
                  <span className="text-muted-foreground tabular">
                    {t('groups.cities.groupCount', { count: c.groupCount })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PublicGroupsFrame>
  );
}
