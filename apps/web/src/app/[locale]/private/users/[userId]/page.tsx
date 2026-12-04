'use client';

import { Suspense, use } from 'react';
import { ProfileSkeleton } from '@/components/profile/ProfileView';
import { UserProfileView } from './UserProfileView';

/** /[locale]/private/users/[userId]?tab=summary|activity — another person's profile (docs/features/FEATURE_SOCIAL.md). */
export default function UserProfilePage(props: { params: Promise<{ locale: string; userId: string }> }) {
  const { userId } = use(props.params);
  // A new person means a fresh view (no state carried over between profiles).
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <UserProfileView key={userId} userId={userId} />
    </Suspense>
  );
}
