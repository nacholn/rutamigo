'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { GroupPageSkeleton } from '@/components/groups/GroupStates';
import { GroupMembersView } from './GroupMembersView';

/** /[locale]/private/groups/[slug]/members?tab=active|requests|invitations (docs/features/FEATURE_GROUPS.md, "Web"). */
export default function GroupMembersPage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return (
    <Suspense fallback={<GroupPageSkeleton />}>
      <GroupMembersView key={slug} slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}
