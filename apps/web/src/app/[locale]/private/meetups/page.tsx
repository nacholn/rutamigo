'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { MeetupsView } from './MeetupsView';

/** /[locale]/private/meetups — meetup lists (docs/features/FEATURE_MEETUPS.md, "Web"). */
export default function MeetupsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <MeetupsView />
    </Suspense>
  );
}
