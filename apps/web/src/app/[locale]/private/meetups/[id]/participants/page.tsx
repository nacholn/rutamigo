'use client';

import { Suspense, use } from 'react';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { MeetupParticipantsView } from './MeetupParticipantsView';

/** /[locale]/private/meetups/[id]/participants?tab=signed_up|waitlisted */
export default function MeetupParticipantsPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return (
    <Suspense fallback={<ListSkeleton />}>
      <MeetupParticipantsView key={id} id={decodeURIComponent(id)} />
    </Suspense>
  );
}
