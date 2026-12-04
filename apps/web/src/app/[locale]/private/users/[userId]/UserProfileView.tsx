'use client';

import Link from 'next/link';
import { Search, UserX } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { ProfileSkeleton, ProfileView } from '@/components/profile/ProfileView';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListEmptyState, ListErrorState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { useDisplayName } from '@/hooks/useDisplayName';
import { useUserOverview } from '@/hooks/useUserOverview';

/**
 * Another person's profile (GET /api/private/users/:userId/overview) inside a DetailSubheader:
 * the shared ProfileView (header with the relationship action and the "⋯" menu, then the tabs).
 * Missing, inactive and "blocked me" all read as "not available" (the API answers 404).
 */
export function UserProfileView({ userId }: { userId: string }) {
  const t = useTranslations('social');
  const nav = useTranslations('private.nav');
  const locale = useLocale();
  const nameOf = useDisplayName();
  const { state, reload, setOverview, markGone } = useUserOverview(userId);
  const peopleHref = `/${locale}/private/people`;

  if (state.status === 'loading') return <ProfileSkeleton />;

  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={nav('profile')} backFallbackHref={peopleHref} />
        <ListEmptyState
          icon={<UserX />}
          title={t('profile.notAvailableTitle')}
          body={t('profile.notAvailableBody')}
          action={
            <Link href={peopleHref} className={buttonClass('sun')}>
              <Search aria-hidden="true" />
              {t('profile.findPeople')}
            </Link>
          }
        />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto max-w-2xl">
        <DetailSubheader title={nav('profile')} backFallbackHref={peopleHref} />
        <ListErrorState title={t('profile.errorTitle')} onRetry={() => void reload()} />
      </div>
    );
  }

  return (
    <>
      <DetailSubheader title={nameOf(state.overview.name)} backFallbackHref={peopleHref} />
      <ProfileView overview={state.overview} onChange={setOverview} onReload={() => void reload()} onGone={markGone} />
    </>
  );
}
