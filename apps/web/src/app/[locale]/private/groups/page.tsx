'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { GroupsView } from './GroupsView';

/** /[locale]/private/groups?tab=mine|discover — my groups and group search (docs/features/FEATURE_GROUPS.md, "Web"). */
export default function GroupsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <GroupsView />
    </Suspense>
  );
}
