'use client';

import { use } from 'react';
import { GroupRoutesView } from './GroupRoutesView';

/** /[locale]/private/groups/[slug]/routes — every route the group lists (managers add / remove). */
export default function GroupRoutesPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return <GroupRoutesView key={slug} slug={decodeURIComponent(slug)} />;
}
