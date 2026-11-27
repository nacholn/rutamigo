'use client';

import { use } from 'react';
import { MeetupAttendanceView } from './MeetupAttendanceView';

/** /[locale]/private/meetups/[id]/attendance — roll call (organiser and group admins). */
export default function MeetupAttendancePage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return <MeetupAttendanceView key={id} id={decodeURIComponent(id)} />;
}
