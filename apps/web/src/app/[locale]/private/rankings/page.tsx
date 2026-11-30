'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { RankingsView } from './RankingsView';

/**
 * /[locale]/private/rankings?category=&sport=&period= — monthly rankings
 * (docs/features/FEATURE_RANKINGS.md, "Web").
 */
export default function RankingsPage() {
  return (
    <Suspense fallback={<ListSkeleton count={4} />}>
      <RankingsView />
    </Suspense>
  );
}
