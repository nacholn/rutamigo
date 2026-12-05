'use client';

import { useParams } from 'next/navigation';
import { RouteView } from './RouteView';

/** /[locale]/private/routes/[slug] — a route: map, stats, estimates, photos, groups and actions. */
export default function RoutePage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return <RouteView key={slug} slug={decodeURIComponent(slug)} />;
}
