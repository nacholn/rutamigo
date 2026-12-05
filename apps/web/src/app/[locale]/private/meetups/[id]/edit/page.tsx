'use client';

import { useParams } from 'next/navigation';
import { EditMeetupView } from './EditMeetupForm';

/** /[locale]/private/meetups/[id]/edit — edit a meetup (organiser and group admins). */
export default function EditMeetupPage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return <EditMeetupView key={id} id={decodeURIComponent(id)} />;
}
