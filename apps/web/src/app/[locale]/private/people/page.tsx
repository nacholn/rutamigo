'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { PeopleView } from './PeopleView';

/** /[locale]/private/people?q=&sport=&municipality= — people search (docs/features/FEATURE_SOCIAL.md). */
export default function PeoplePage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <PeopleView />
    </Suspense>
  );
}
