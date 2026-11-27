'use client';

import { use } from 'react';
import { EditMeetupView } from './EditMeetupForm';

/** /[locale]/private/meetups/[id]/edit — edit a meetup (organiser and group admins). */
export default function EditMeetupPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return <EditMeetupView key={id} id={decodeURIComponent(id)} />;
}
