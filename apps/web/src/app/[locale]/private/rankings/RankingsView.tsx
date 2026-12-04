'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Search, Trophy } from 'lucide-react';
import { useFormatter, useLocale, useNow, useTranslations } from 'next-intl';
import {
  RANKING_ALL_SPORTS,
  RANKING_CATEGORIES,
  RANKING_SPORTS,
  rankingPeriodOf,
  type RankingList,
  type RankingPeriod,
  type RankingSport,
} from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { PageSubheader } from '@/components/layout/ShellSlots';
import { ListEmptyState, ListErrorState, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass, inputClass } from '@/components/ui/form';
import { useAuth } from '@/contexts/AuthContext';
import { useGuardedRouter } from '@/hooks/useGuardedRouter';
import { privateApi } from '@/lib/api';
import { periodDate, rankingListPath, rankingsHref, readRankingQuery, splitPodium } from '@/lib/rankings';
import { MyMonthCard } from './MyMonthCard';
import { Podium, RankingRows } from './RankingStandings';

export const RANKINGS_PAGE_LIMIT = 50;

type ListState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; list: RankingList };

/** Literal classes so Tailwind finds them. */
const SPORT_DOT: Record<RankingSport, string> = {
  all: 'bg-gradient-route',
  running: 'bg-sport-running',
  trail: 'bg-sport-trail',
  trekking: 'bg-sport-trekking',
  cycling: 'bg-sport-cycling',
};

const capitalize = (text: string, locale: string) => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

/**
 * Monthly rankings: Interaction / Organisers tabs (subheader), sport chips, month selector
 * (GET /rankings/periods, current month first), my month card, podium and the rest of the
 * standings. Everything lives in the URL (?category=&sport=&period=), so back restores it.
 */
export function RankingsView() {
  const t = useTranslations('rankings');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useGuardedRouter();
  const searchParams = useSearchParams();
  const { profile } = useAuth();
  // Keyed on the string: the query (and the fetch) only changes when the URL does.
  const search = searchParams.toString();
  const query = useMemo(() => readRankingQuery(new URLSearchParams(search)), [search]);

  const [periods, setPeriods] = useState<RankingPeriod[]>([]);
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const requestId = useRef(0);

  useEffect(() => {
    let alive = true;
    void privateApi<RankingPeriod[]>('/api/private/rankings/periods').then((res) => {
      if (alive && res.ok && Array.isArray(res.data)) setPeriods(res.data);
    });
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await privateApi<RankingList>(rankingListPath(query, RANKINGS_PAGE_LIMIT));
    if (id !== requestId.current) return;
    setState(res.ok && Array.isArray(res.data?.items) ? { status: 'ready', list: res.data } : { status: 'error' });
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthLabel = useCallback(
    (period: string) =>
      capitalize(format.dateTime(periodDate(period), { month: 'long', year: 'numeric', timeZone: 'UTC' }), locale),
    [format, locale]
  );

  // "This month" first, then the past months the API knows (closed ones marked).
  const currentPeriod = rankingPeriodOf(now);
  const periodOptions = useMemo(() => {
    const past = periods.filter((p) => p.period < currentPeriod);
    if (query.period !== 'current' && !past.some((p) => p.period === query.period) && query.period < currentPeriod) {
      past.unshift({ period: query.period, isFinal: false, refreshedAt: null, finalizedAt: null });
    }
    return [
      { value: 'current', label: t('period.current') },
      ...past.map((p) => ({
        value: p.period,
        label: p.isFinal ? t('period.closed', { month: monthLabel(p.period) }) : monthLabel(p.period),
      })),
    ];
  }, [periods, currentPeriod, query.period, t, monthLabel]);

  const selectPeriod = (event: ChangeEvent<HTMLSelectElement>) => {
    router.replace(rankingsHref(locale, { ...query, period: event.target.value }), { scroll: false });
  };

  const list = state.status === 'ready' ? state.list : null;
  const status = list
    ? list.isFinal
      ? t('status.final')
      : list.refreshedAt
        ? t('status.updated', { when: format.relativeTime(new Date(list.refreshedAt), now) })
        : t('status.pending')
    : null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageSubheader>
        <nav aria-label={t('categories.label')} className="mr-auto">
          <ul className="flex gap-1 rounded-full bg-muted p-1">
            {RANKING_CATEGORIES.map((category) => {
              const active = category === query.category;
              return (
                <li key={category}>
                  <Link
                    href={rankingsHref(locale, { ...query, category })}
                    replace
                    scroll={false}
                    aria-current={active ? 'page' : undefined}
                    data-category={category}
                    className={cn(
                      'flex min-h-11 items-center rounded-full px-4 text-sm font-bold transition-colors',
                      active ? 'bg-foreground text-background shadow-card' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(`categories.${category}`)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </PageSubheader>

      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
          <p className="mt-2 text-muted-foreground">{t('subtitle')}</p>
        </div>
        <div className="w-full space-y-1.5 sm:w-60">
          <label htmlFor="ranking-period" className="block text-sm font-bold">
            {t('period.label')}
          </label>
          <select id="ranking-period" value={query.period} onChange={selectPeriod} className={inputClass}>
            {periodOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </header>

      <nav aria-label={t('sportFilter')} className="-mx-4 mt-4 overflow-x-auto px-4 pb-1">
        <ul className="flex w-max gap-2">
          {RANKING_SPORTS.map((sport) => {
            const active = sport === query.sport;
            return (
              <li key={sport}>
                <Link
                  href={rankingsHref(locale, { ...query, sport })}
                  replace
                  scroll={false}
                  aria-current={active ? 'page' : undefined}
                  data-sport={sport}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors',
                    active ? 'bg-foreground text-background shadow-card' : 'border border-input bg-card text-foreground hover:bg-muted'
                  )}
                >
                  <span className={cn('size-2.5 rounded-full', SPORT_DOT[sport])} aria-hidden="true" />
                  {sport === RANKING_ALL_SPORTS ? t('allSports') : sportsT(`${sport}.name`)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <p className="mt-3 min-h-6 text-sm font-semibold text-muted-foreground" aria-live="polite" data-testid="ranking-status">
        {status}
      </p>

      <div className="mt-3">
        {state.status === 'loading' ? (
          <div className="space-y-4">
            <div className="h-36 animate-pulse rounded-lg border border-border bg-card" aria-hidden="true" />
            <ListSkeleton count={3} />
          </div>
        ) : state.status === 'error' ? (
          <ListErrorState title={t('errorTitle')} onRetry={() => void load()} />
        ) : (
          <Standings list={state.list} meId={profile?.userId ?? null} locale={locale} />
        )}
      </div>
    </div>
  );
}

function Standings({ list, meId, locale }: { list: RankingList; meId: string | null; locale: string }) {
  const t = useTranslations('rankings');
  const { podium, rest } = splitPodium(list.items);

  return (
    <div className="space-y-6">
      <MyMonthCard me={list.me} category={list.category} sport={list.sport} isFinal={list.isFinal} eligibility={list.eligibility} />

      {list.items.length === 0 ? (
        <ListEmptyState
          icon={<Trophy />}
          title={t('empty.title')}
          body={list.isFinal ? t('empty.bodyFinal') : t('empty.body')}
          action={
            list.isFinal ? undefined : (
              <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
                <Search aria-hidden="true" />
                {t('empty.cta')}
              </Link>
            )
          }
        />
      ) : (
        <>
          {podium.length > 0 && <Podium rows={podium} meId={meId} />}
          {rest.length > 0 && <RankingRows rows={rest} meId={meId} />}
        </>
      )}
    </div>
  );
}
