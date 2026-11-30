'use client';

import { Suspense } from 'react';
import { MeetupPageSkeleton } from '@/components/meetups/MeetupStates';
import { NewMeetupWizard } from './NewMeetupWizard';

/** /[locale]/private/meetups/new?group=<slug|id>&route=<id|slug> — create a meetup. */
export default function NewMeetupPage() {
  return (
    <Suspense fallback={<MeetupPageSkeleton />}>
      <NewMeetupWizard />
    </Suspense>
  );
}
