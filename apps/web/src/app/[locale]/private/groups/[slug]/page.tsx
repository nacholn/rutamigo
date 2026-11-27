'use client';

import { Suspense, use } from 'react';
import { GroupPageSkeleton } from '@/components/groups/GroupStates';
import { GroupView } from './GroupView';

/** /[locale]/private/groups/[slug] — a group (docs/features/FEATURE_GROUPS.md, "Web"). */
export default function GroupPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return (
    <Suspense fallback={<GroupPageSkeleton />}>
      <GroupView key={slug} slug={decodeURIComponent(slug)} />
    </Suspense>
  );
}
