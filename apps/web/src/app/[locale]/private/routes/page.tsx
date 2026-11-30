'use client';

import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { RoutesView } from './RoutesView';

/** /[locale]/private/routes?tab=explore|mine — route search and my routes (docs/features/FEATURE_ROUTES.md, "Web"). */
export default function RoutesPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <RoutesView />
    </Suspense>
  );
}
