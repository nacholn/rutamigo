'use client';

import { useParams } from 'next/navigation';
import { GroupSeriesView } from './GroupSeriesView';

/** /[locale]/private/groups/[slug]/series — the group's recurring meetups. */
export default function GroupSeriesPage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return <GroupSeriesView key={slug} slug={decodeURIComponent(slug)} />;
}
