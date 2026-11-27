'use client';

import { use } from 'react';
import { SeriesView } from './SeriesView';

/** /[locale]/private/meetup-series/[id] — a recurring meetup (docs/features/FEATURE_MEETUP_SERIES.md, "Web"). */
export default function SeriesPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return <SeriesView key={id} id={decodeURIComponent(id)} />;
}
