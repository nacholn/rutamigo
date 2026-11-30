'use client';

import Link from 'next/link';
import { Compass } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { GroupNotFound, GroupPageSkeleton } from '@/components/groups/GroupStates';
import { GroupRoutesSection } from '@/components/routes/GroupRoutesSection';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useGroupOverview } from '@/hooks/useGroupOverview';
import { privateGroupPath } from '@/lib/groups';

/** /private/groups/[slug]/routes: the group's routes in full. */
export function GroupRoutesView({ slug }: { slug: string }) {
  const t = useTranslations('routes.group');
  const groupsT = useTranslations('groups');
  const locale = useLocale();
  const { state, reload } = useGroupOverview(slug);
  const back = privateGroupPath(locale, slug);

  if (state.status === 'loading') return <GroupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('pageTitle')} backFallbackHref={`/${locale}/private/groups`} />
        <GroupNotFound
          action={
            <Link href={`/${locale}/private/groups?tab=discover`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {groupsT('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('pageTitle')} backFallbackHref={back} />
        <ListErrorState onRetry={() => void reload()} />
      </div>
    );
  }
  const overview = state.overview;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader title={t('pageTitle')} backFallbackHref={privateGroupPath(locale, overview.slug)} />
      <div>
        <h1 className="text-3xl font-black sm:text-4xl">{t('pageTitle')}</h1>
        <p className="mt-1 text-muted-foreground">{overview.name}</p>
      </div>
      <GroupRoutesSection groupId={overview.id} groupSlug={overview.slug} />
    </div>
  );
}
