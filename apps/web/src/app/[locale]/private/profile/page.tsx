'use client';

import { Suspense } from 'react';
import { useTranslations } from 'next-intl';
import { ProfileSkeleton, ProfileView } from '@/components/profile/ProfileView';
import { ListErrorState } from '@/components/ui/ListGrid';
import { useAuth } from '@/contexts/AuthContext';
import { useUserOverview } from '@/hooks/useUserOverview';

/**
 * /[locale]/private/profile?tab=summary|activity|groups|routes — the You tab: your own profile,
 * Strava style (docs/features/FEATURE_PROFILE.md, "Web"). The header bar carries (+) and
 * Settings; editing lives in Settings → Edit profile.
 */
export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <MyProfile />
    </Suspense>
  );
}

function MyProfile() {
  const { profile } = useAuth();
  const t = useTranslations('profile.page');
  // PrivateShell only renders pages once the profile is loaded.
  const { state, reload, setOverview } = useUserOverview(profile?.userId ?? null);

  if (!profile) return null;
  if (state.status === 'loading') return <ProfileSkeleton />;
  if (state.status !== 'ready') {
    return (
      <div className="mx-auto max-w-2xl">
        <ListErrorState title={t('errorTitle')} onRetry={() => void reload()} />
      </div>
    );
  }
  return <ProfileView overview={state.overview} onChange={setOverview} onReload={() => void reload()} onGone={() => void reload()} />;
}
