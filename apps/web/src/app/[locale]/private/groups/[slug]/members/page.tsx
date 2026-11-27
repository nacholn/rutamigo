'use client';

import { Suspense, use } from 'react';
import { GroupPageSkeleton } from '@/components/groups/GroupStates';
import { GroupMembersView } from './GroupMembersView';

/** /[locale]/private/groups/[slug]/members?tab=active|requests|invitations (docs/features/FEATURE_GROUPS.md, "Web"). */
export default function GroupMembersPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return (
    <Suspense fallback={<GroupPageSkeleton />}>
      <GroupMembersView key={slug} slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}
