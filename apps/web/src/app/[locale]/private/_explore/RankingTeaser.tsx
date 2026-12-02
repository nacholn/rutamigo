'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MyRanking, RankingList } from '@rutamigo/config';
import { ExploreError, ExploreSection } from '@/components/explore/ExploreSection';
import { RankMedal } from '@/components/rankings/RankMedal';
import { ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { privateApi } from '@/lib/api';
import { RANKING_QUERY_DEFAULTS, rankingListPath, rankingsHref } from '@/lib/rankings';

type TeaserState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; me: MyRanking };

/** Explore: my place in this month's interaction ranking (all sports), or a CTA to the rankings. */
export function RankingTeaser() {
  const t = useTranslations('rankings');
  const locale = useLocale();
  const [state, setState] = useState<TeaserState>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await privateApi<RankingList>(rankingListPath(RANKING_QUERY_DEFAULTS, 3));
    if (id !== requestId.current) return;
    setState(res.ok && res.data?.me ? { status: 'ready', me: res.data.me } : { status: 'error' });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const href = rankingsHref(locale);

  return (
    <ExploreSection id="rankings" icon={<Trophy />} title={t('teaser.title')}>
      {state.status === 'loading' ? (
        <ListSkeleton count={1} />
      ) : state.status === 'error' ? (
        <ExploreError onRetry={() => void load()} />
      ) : state.me.rank !== null && !state.me.excluded ? (
        <Link href={href} className="flex min-h-14 items-center gap-3 rounded-md px-1 py-1.5 hover:bg-muted" data-testid="ranking-teaser">
          <RankMedal rank={state.me.rank} />
          <span className="min-w-0">
            <span className="block font-heading text-lg font-black">{t('teaser.ranked', { rank: state.me.rank })}</span>
            <span className="block text-sm text-muted-foreground">
              {t('teaser.rankedBody', { points: t('points', { count: state.me.score }) })}
            </span>
          </span>
        </Link>
      ) : (
        <div className="flex flex-col items-start gap-3" data-testid="ranking-teaser">
          <p className="text-muted-foreground">{t('teaser.unranked')}</p>
          <Link href={href} className={buttonClass('sun')}>
            <Trophy aria-hidden="true" />
            {t('teaser.cta')}
          </Link>
        </div>
      )}
    </ExploreSection>
  );
}
