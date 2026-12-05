'use client';

import { useParams } from 'next/navigation';
import { MeetupAttendanceView } from './MeetupAttendanceView';

/** /[locale]/private/meetups/[id]/attendance — roll call (organiser and group admins). */
export default function MeetupAttendancePage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return <MeetupAttendanceView key={id} id={decodeURIComponent(id)} />;
}
