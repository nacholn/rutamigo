import { Suspense } from 'react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { publicAlternates, publicPath } from '@rutamigo/config';
import { PublicGroupsFrame } from '@/components/groups/PublicGroupsFrame';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { PublicGroupsView } from './PublicGroupsView';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'groups.public' });
  return {
    title: t('metaTitle'),
    description: t('metaDescription'),
    alternates: {
      canonical: publicPath(locale, 'groups'),
      languages: publicAlternates('groups'),
    },
  };
}

/** /[locale]/groups — public group search (publicApi only; docs/features/FEATURE_GROUPS.md, "Web"). */
export default async function PublicGroupsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  setRequestLocale(locale);
  return (
    <PublicGroupsFrame locale={locale} section="groups" alternates={publicAlternates('groups')}>
      <Suspense fallback={<ListSkeleton />}>
        <PublicGroupsView />
      </Suspense>
    </PublicGroupsFrame>
  );
}
