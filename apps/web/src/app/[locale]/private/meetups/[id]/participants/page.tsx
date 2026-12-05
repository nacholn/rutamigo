'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { MeetupParticipantsView } from './MeetupParticipantsView';

/** /[locale]/private/meetups/[id]/participants?tab=signed_up|waitlisted */
export default function MeetupParticipantsPage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense fallback={<ListSkeleton />}>
      <MeetupParticipantsView key={id} id={decodeURIComponent(id)} />
    </Suspense>
  );
}
