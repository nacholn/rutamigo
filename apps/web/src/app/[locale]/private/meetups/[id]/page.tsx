'use client';

import { useParams } from 'next/navigation';
import { MeetupView } from './MeetupView';

/** /[locale]/private/meetups/[id] — a meetup (docs/features/FEATURE_MEETUPS.md, "Web"). */
export default function MeetupPage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return <MeetupView key={id} idOrSlug={decodeURIComponent(id)} />;
}
