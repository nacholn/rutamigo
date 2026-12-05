'use client';

import { useParams } from 'next/navigation';
import { SeriesView } from './SeriesView';

/** /[locale]/private/meetup-series/[id] — a recurring meetup (docs/features/FEATURE_MEETUP_SERIES.md, "Web"). */
export default function SeriesPage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return <SeriesView key={id} id={decodeURIComponent(id)} />;
}
