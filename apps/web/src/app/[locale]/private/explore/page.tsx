'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { ExploreView } from './ExploreView';

/** /[locale]/private/explore?tab=meetups|routes|groups|people — discovery (docs/features/FEATURE_APP_SHELL.md). */
export default function ExplorePage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <ExploreView />
    </Suspense>
  );
}
