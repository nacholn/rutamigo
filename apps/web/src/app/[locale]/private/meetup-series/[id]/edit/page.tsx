'use client';

import { useParams } from 'next/navigation';
import { EditSeriesView } from './EditSeriesForm';

/** /[locale]/private/meetup-series/[id]/edit — edit "this and following" (group owner / admins). */
export default function EditSeriesPage() {
  // useParams, not the params prop: in the native app the real id comes back from ?id=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { id } = useParams<{ id: string }>();
  return <EditSeriesView key={id} id={decodeURIComponent(id)} />;
}
