import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { publicAlternates, publicPath } from '@rutamigo/config';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { PublicMeetupsView } from './PublicMeetupsView';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'meetups.public' });
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: publicPath(locale, 'meetups'),
      languages: publicAlternates('meetups'),
    },
  };
}

/** /[locale]/meetups — public meetup search (publicApi only; docs/features/FEATURE_MEETUPS.md, "Web"). */
export default async function PublicMeetupsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return (
    <PublicGroupsFrame locale={locale} section="meetups" alternates={publicAlternates('meetups')}>
      <Suspense fallback={<ListSkeleton />}>
        <PublicMeetupsView />
      </Suspense>
    </PublicGroupsFrame>
  );
}
