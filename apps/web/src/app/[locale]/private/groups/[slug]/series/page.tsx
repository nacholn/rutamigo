'use client';

import { use } from 'react';
import { GroupSeriesView } from './GroupSeriesView';

/** /[locale]/private/groups/[slug]/series — the group's recurring meetups. */
export default function GroupSeriesPage(props: { params: Promise<{ locale: string; slug: string }> }) {
  const { slug } = use(props.params);
  return <GroupSeriesView key={slug} slug={decodeURIComponent(slug)} />;
}
