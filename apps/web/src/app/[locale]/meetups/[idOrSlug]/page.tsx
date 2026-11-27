import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { locales } from '@/i18n';
import { PublicMeetupView } from './PublicMeetupView';

type Params = Promise<{ locale: string; idOrSlug: string }>;

export async function generateMetadata(props: { params: Params }): Promise<Metadata> {
  const { locale, idOrSlug } = await props.params;
  const t = await getTranslations({ locale, namespace: 'meetups.public' });
  return {
    title: t('detailMetaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: `/${locale}/meetups/${idOrSlug}`,
      languages: Object.fromEntries(locales.map((l) => [l, `/${l}/meetups/${idOrSlug}`])),
    },
  };
}

/** /[locale]/meetups/[idOrSlug] — a public meetup (publicApi only) with a sign-in CTA. */
export default async function PublicMeetupPage(props: { params: Params }) {
  const { locale, idOrSlug } = await props.params;
  setRequestLocale(locale);
  return (
    <PublicGroupsFrame locale={locale}>
      <PublicMeetupView key={idOrSlug} idOrSlug={decodeURIComponent(idOrSlug)} />
    </PublicGroupsFrame>
  );
}
