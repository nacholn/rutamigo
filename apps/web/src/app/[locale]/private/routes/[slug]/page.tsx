'use client';

import { use } from 'react';
import { RouteView } from './RouteView';

/** /[locale]/private/routes/[slug] — a route: map, stats, estimates, photos, groups and actions. */
export default function RoutePage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return <RouteView key={slug} slug={decodeURIComponent(slug)} />;
}
