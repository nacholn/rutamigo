'use client';

import { use } from 'react';
import { EditSeriesView } from './EditSeriesForm';

/** /[locale]/private/meetup-series/[id]/edit — edit "this and following" (group owner / admins). */
export default function EditSeriesPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { id } = use(props.params);
  return <EditSeriesView key={id} id={decodeURIComponent(id)} />;
}
