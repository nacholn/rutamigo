import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { locales } from '@/i18n';
import { PublicRouteView } from './PublicRouteView';

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await props.params;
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
  return (
    <PublicGroupsFrame locale={locale}>
      <PublicRouteView key={slug} slug={decodeURIComponent(slug)} />
    </PublicGroupsFrame>
  );
}
