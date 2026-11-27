'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronRight, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary } from '@rutamigo/config';
import { ListGrid, ListSkeleton } from '@/components/ui/ListGrid';
import { buttonClass } from '@/components/ui/form';
import { usePagedList } from '@/hooks/usePagedList';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';
import { MeetupCard } from './MeetupCard';

const GOING = { going: true };

/** Explore: the next three meetups I'm going to (GET /meetups?going=true&limit=3). */
export function MyNextMeetups() {
  const t = useTranslations('meetups.home');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const list = usePagedList<MeetupSummary>('/api/private/meetups', GOING, { pageSize: 3 });

  return (
    <section aria-labelledby="my-next-meetups" className="rounded-2xl border border-border bg-card p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="my-next-meetups" className="flex items-center gap-2 text-xl font-extrabold">
          <CalendarDays className="size-5 text-primary" aria-hidden="true" />
          {t('title')}
        </h2>
        <Link
          href={`/${locale}/private/meetups?tab=going`}
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-bold text-primary hover:bg-primary-soft"
        >
          {t('seeAll')}
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      <div className="mt-4">
        {list.status === 'loading' || list.status === 'idle' ? (
          <ListSkeleton count={1} />
        ) : list.status === 'error' || list.items.length === 0 ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-muted-foreground">{t('empty')}</p>
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Search aria-hidden="true" />
              {t('find')}
            </Link>
          </div>
        ) : (
          <ListGrid label={t('title')}>
            {list.items.map((m) => (
              <MeetupCard key={m.id} meetup={m} href={privateMeetupPath(locale, m.id)} timeZone={timeZone} />
            ))}
          </ListGrid>
        )}
      </div>
    </section>
  );
}
