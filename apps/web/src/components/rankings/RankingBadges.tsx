'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { RANKING_ALL_SPORTS, type RankingBadge } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { privateApi } from '@/lib/api';
import { periodDate, rankingBadgesPath } from '@/lib/rankings';
import { RankMedal, medalPlace } from './RankMedal';

/**
 * Podium medals of finalized months (GET /api/private/rankings/badges, mine without `userId`).
 * Renders nothing while loading, without medals, on a 404 (`user_not_available`) or any error:
 * medals are a bonus and must never break a profile.
 */
export function RankingBadges({ userId, className }: { userId?: string; className?: string }) {
  const t = useTranslations('rankings');
  const sportsT = useTranslations('sports');
  const format = useFormatter();
  const [badges, setBadges] = useState<RankingBadge[]>([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await privateApi<RankingBadge[]>(rankingBadgesPath(userId));
      if (alive) setBadges(res.ok && Array.isArray(res.data) ? res.data : []);
    };
    load().catch(() => {
      if (alive) setBadges([]);
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  const items = badges.filter((badge) => medalPlace(badge.rank) !== null);
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="ranking-badges-title"
      data-testid="ranking-badges"
      className={cn('rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6', className)}
    >
      <h2 id="ranking-badges-title" className="text-lg font-extrabold">
        {t('badges.title')}
      </h2>
      <ul className="mt-4 flex flex-wrap gap-2">
        {items.map((badge) => {
          const place = medalPlace(badge.rank) ?? 'bronze';
          const values = {
            place: t(`badges.places.${place}`),
            category: t(`categories.${badge.category}`),
            sport: badge.sport === RANKING_ALL_SPORTS ? '' : sportsT(`${badge.sport}.name`),
            month: format.dateTime(periodDate(badge.period), { month: 'short', year: 'numeric', timeZone: 'UTC' }),
          };
          return (
            <li
              key={`${badge.period}-${badge.category}-${badge.sport}`}
              data-badge={place}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-muted py-1 pl-1 pr-3 text-sm font-bold"
            >
              <RankMedal rank={badge.rank} size="sm" />
              <span>{t(badge.sport === RANKING_ALL_SPORTS ? 'badges.labelAll' : 'badges.label', values)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
