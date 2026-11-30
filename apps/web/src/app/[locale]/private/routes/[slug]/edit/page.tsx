'use client';

import { use } from 'react';
import { EditRouteView } from './EditRouteView';

/** /[locale]/private/routes/[slug]/edit — edit a route (owner or managers of a group that lists it). */
export default function EditRoutePage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return <EditRouteView key={slug} slug={decodeURIComponent(slug)} />;
}
