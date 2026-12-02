import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { locales } from '@/i18n';
import { detailMetadata, detailPath, largeImageUrl, routeMeta } from '@/lib/seo-detail';
import { getPublicRouteForSeo } from '@/lib/seo-api';
import { breadcrumbLd, jsonLdHtml } from '@/lib/structured-data';
import { PublicRouteView } from './PublicRouteView';

type Params = Promise<{ locale: string; slug: string }>;

/** Own title (distance and town) and description, canonical, Open Graph and breadcrumbs. */
export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await props.params;
  const found = await getPublicRouteForSeo(decodeURIComponent(slug));
  if (found.kind === 'found') {
    const route = found.data;
    const t = await getTranslations({ locale });
    return detailMetadata({
      locale,
      section: 'routes',
      slug: route.slug,
      ...routeMeta(route, locale, t),
      image: largeImageUrl(route.mainImagePathBase),
    });
  }
  const t = await getTranslations({ locale, namespace: 'routes.public' });
  return {
    title: t('detailMetaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: `/${locale}/routes/${slug}`,
      languages: Object.fromEntries(locales.map((l) => [l, `/${l}/routes/${slug}`])),
    },
  };
}

/** /[locale]/routes/[slug] — a published route (publicApi only) with the login call to action. */
export default async function PublicRoutePage(props: { params: Params }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  const key = decodeURIComponent(slug);
  const found = await getPublicRouteForSeo(key);
  // A real 404 for search engines; when the backend could not be asked, the client view decides.
  if (found.kind === 'missing') notFound();

  let jsonLd: string | undefined;
  if (found.kind === 'found') {
    const route = found.data;
    const t = await getTranslations({ locale });
    const path = detailPath(locale, 'routes', route.slug);
    jsonLd = jsonLdHtml(
      breadcrumbLd([
        { name: t('articles.breadcrumbHome'), path: `/${locale}` },
        { name: t('routes.public.breadcrumb'), path: `/${locale}/routes` },
        { name: route.title, path },
      ])
    );
  }

  return (
    <PublicGroupsFrame locale={locale} jsonLd={jsonLd}>
      <PublicRouteView key={slug} slug={key} />
    </PublicGroupsFrame>
  );
}
