import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { locales } from '@/i18n';
import { PublicGroupView } from './PublicGroupView';

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await props.params;
  const t = await getTranslations({ locale, namespace: 'groups.public' });
  return {
    title: t('detailMetaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: `/${locale}/groups/${slug}`,
      languages: Object.fromEntries(locales.map((l) => [l, `/${l}/groups/${slug}`])),
    },
  };
}

/** /[locale]/groups/[slug] — a public group (publicApi only; docs/features/FEATURE_GROUPS.md, "Web"). */
export default async function PublicGroupPage(props: { params: Params }) {
  const { locale, slug } = await props.params;
  setRequestLocale(locale);
  return (
    <PublicGroupsFrame locale={locale}>
      <PublicGroupView key={slug} slug={decodeURIComponent(slug)} />
    </PublicGroupsFrame>
  );
}
