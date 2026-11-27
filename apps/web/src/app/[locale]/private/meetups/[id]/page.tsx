'use client';

import { use } from 'react';
import { MeetupView } from './MeetupView';

/** /[locale]/private/meetups/[id] — a meetup (docs/features/FEATURE_MEETUPS.md, "Web"). */
export default function MeetupPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return <MeetupView key={id} idOrSlug={decodeURIComponent(id)} />;
}
