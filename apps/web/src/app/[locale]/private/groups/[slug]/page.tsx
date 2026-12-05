'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { GroupPageSkeleton } from '@/components/groups/GroupStates';
import { GroupView } from './GroupView';

/** /[locale]/private/groups/[slug] — a group (docs/features/FEATURE_GROUPS.md, "Web"). */
export default function GroupPage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return (
    <Suspense fallback={<GroupPageSkeleton />}>
      <GroupView key={slug} slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}
