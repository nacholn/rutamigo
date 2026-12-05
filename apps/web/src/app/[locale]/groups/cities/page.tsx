import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MapPin } from 'lucide-react';
import { publicAlternates, publicPath } from '@rutamigo/config';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { ListEmptyState } from '@/components/ui/ListGrid';
import { cityPath, citiesByProvince } from '@/lib/cities';
import { getCitiesWithGroups } from '@/lib/seo-api';
import { APP_URL } from '@/lib/seo';
import { breadcrumbLd, itemListLd, jsonLdHtml } from '@/lib/structured-data';

/**
 * Per request (a build-time render would cache the "unavailable" state, as the API is not up
 * during the image build); the API read itself is cached 15 minutes (getCitiesWithGroups).
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'groups.cities' });
  const languages = publicAlternates('cities');
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: `${APP_URL}${publicPath(locale, 'cities')}`,
      languages: { es: `${APP_URL}${languages.es}`, en: `${APP_URL}${languages.en}`, 'x-default': `${APP_URL}${languages.es}` },
    },
  };
}

/**
 * /[locale]/groups/cities (/es/grupos/ciudades) — every town with public groups, by province
 * (docs/features/FEATURE_CITY_DIRECTORY.md). Server-rendered for search engines.
 */
export default async function CitiesPage(props: Props) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale });
  const cities = await getCitiesWithGroups();
  const provinces = cities ? citiesByProvince(cities) : [];

  const jsonLd = jsonLdHtml([
    breadcrumbLd([
      { name: t('articles.breadcrumbHome'), path: `/${locale}` },
      { name: t('groups.public.breadcrumb'), path: publicPath(locale, 'groups') },
      { name: t('groups.cities.breadcrumb'), path: publicPath(locale, 'cities') },
    ]),
    ...(cities && cities.length > 0
      ? [itemListLd(cities.map((c) => ({ name: c.name, path: cityPath(locale, c.slug) })))]
      : []),
  ]);

  return (
    <PublicGroupsFrame locale={locale} section="groups" alternates={publicAlternates('cities')} jsonLd={jsonLd}>
      <header className="max-w-2xl space-y-2">
        <Link href={publicPath(locale, 'groups')} className="text-sm font-semibold text-muted-foreground hover:text-foreground">
          {t('groups.public.breadcrumb')}
        </Link>
        <h1 className="font-heading text-3xl font-black sm:text-4xl">{t('groups.cities.title')}</h1>
        <p className="text-lg text-muted-foreground">{t('groups.cities.subtitle')}</p>
      </header>

      {cities === null ? (
        <div className="mt-10">
          <ListEmptyState icon={<MapPin />} title={t('groups.cities.unavailable')} />
        </div>
      ) : provinces.length === 0 ? (
        <div className="mt-10">
          <ListEmptyState icon={<MapPin />} title={t('groups.cities.empty')} />
        </div>
      ) : (
        <div className="mt-10 columns-1 gap-8 sm:columns-2 lg:columns-3" data-testid="city-directory">
          {provinces.map(({ province, cities: list }) => (
            <section key={province} className="mb-8 break-inside-avoid">
              <h2 className="mb-2 text-sm font-bold uppercase tracking-widest text-muted-foreground">{province}</h2>
              <ul className="space-y-1">
                {list.map((city) => (
                  <li key={city.id}>
                    <Link
                      href={cityPath(locale, city.slug)}
                      className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 font-semibold transition-colors hover:bg-muted"
                    >
                      <span className="truncate">{city.name}</span>
                      <span className="shrink-0 text-sm font-medium text-muted-foreground tabular">
                        {t('groups.cities.groupCount', { count: city.groupCount })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </PublicGroupsFrame>
  );
}
