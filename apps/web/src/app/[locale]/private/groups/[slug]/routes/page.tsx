'use client';

import { useParams } from 'next/navigation';
import { GroupRoutesView } from './GroupRoutesView';

/** /[locale]/private/groups/[slug]/routes — every route the group lists (managers add / remove). */
export default function GroupRoutesPage() {
  // useParams, not the params prop: in the native app the real slug comes back from ?slug=
  // (docs/deployment/FEATURE_NATIVE_APPS.md).
  const { slug } = useParams<{ slug: string }>();
  return <GroupRoutesView key={slug} slug={decodeURIComponent(slug)} />;
}
