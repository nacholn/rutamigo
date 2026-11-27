'use client';

import { use } from 'react';
import { UserProfileView } from './UserProfileView';

/** /[locale]/private/users/[userId] — another person's profile (docs/features/FEATURE_SOCIAL.md). */
export default function UserProfilePage(props: { params: Promise<{ locale: string; userId: string }> }) {
  const { userId } = use(props.params);
  // A new person means a fresh view (no state carried over between profiles).
  return <UserProfileView key={userId} userId={userId} />;
}
