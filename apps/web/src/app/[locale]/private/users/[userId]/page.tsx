'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ProfileSkeleton } from '@/components/profile/ProfileView';
import { UserProfileView } from './UserProfileView';

/** /[locale]/private/users/[userId]?tab=summary|activity — another person's profile (docs/features/FEATURE_SOCIAL.md). */
export default function UserProfilePage() {
  // useParams, not the params prop: in the native app the real userId comes back from ?userId=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { userId } = useParams<{ userId: string }>();
  // A new person means a fresh view (no state carried over between profiles).
  return (
    <Suspense fallback={<ProfileSkeleton />}>
      <UserProfileView key={userId} userId={userId} />
    </Suspense>
  );
}
