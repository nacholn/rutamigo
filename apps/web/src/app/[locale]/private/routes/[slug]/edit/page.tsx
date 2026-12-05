'use client';

import { useParams } from 'next/navigation';
import { EditRouteView } from './EditRouteView';

/** /[locale]/private/routes/[slug]/edit — edit a route (owner or managers of a group that lists it). */
export default function EditRoutePage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return <EditRouteView key={slug} slug={decodeURIComponent(slug)} />;
}
