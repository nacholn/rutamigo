'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Compass } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { publicPath, type PublicGroupDetail } from '@rutamigo/config';
import { GroupAbout, GroupGallery, GroupHero } from '@/components/groups/GroupHero';
import { GroupNotFound, GroupPageSkeleton } from '@/components/groups/GroupStates';
import { PublicJoinCta } from '@/components/groups/PublicJoinCta';
import { ListErrorState } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { publicApi } from '@/lib/api';

type State =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; group: PublicGroupDetail };

/** A public group (GET /api/public/groups/:slug) with the "Join on Rutamigo" call to action. */
export function PublicGroupView({ slug }: { slug: string }) {
  const t = useTranslations('groups');
  const locale = useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await publicApi<PublicGroupDetail>(`/api/public/groups/${encodeURIComponent(slug)}`);
    if (id !== requestId.current) return;
    if (res.ok) setState({ status: 'ready', group: res.data });
    else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
    else setState({ status: 'error' });
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const listHref = publicPath(locale, 'groups');

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href={listHref}
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-bold text-primary hover:bg-primary-soft"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('public.allGroups')}
      </Link>
      {state.status === 'loading' ? (
        <GroupPageSkeleton />
      ) : state.status === 'notFound' ? (
        <GroupNotFound
          action={
            <Link href={listHref} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      ) : state.status === 'error' ? (
        <ListErrorState title={t('loadError')} onRetry={() => void load()} />
      ) : (
        <>
          <GroupHero group={{ ...state.group, memberCount: state.group.counts.members }} />
          <GroupAbout group={state.group} />
          <GroupGallery images={state.group.images} />
          <PublicJoinCta slug={state.group.slug} groupName={state.group.name} />
        </>
      )}
    </div>
  );
}
