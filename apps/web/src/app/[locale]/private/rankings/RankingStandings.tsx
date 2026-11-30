'use client';

import Link from 'next/link';
import { MapPin } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { RankingRow } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { UserAvatar } from '@/components/people/UserAvatar';
import { userProfilePath } from '@/components/people/UserListCard';
import { MEDAL_TONES, RankMedal, medalPlace } from '@/components/rankings/RankMedal';

/** Visual order on the podium: 2nd left, 1st centre, 3rd right (the DOM keeps rank order). */
const PODIUM_ORDER = ['order-2', 'order-1', 'order-3'] as const;
const STEP_HEIGHT: Record<'gold' | 'silver' | 'bronze', string> = {
  gold: 'h-20',
  silver: 'h-14',
  bronze: 'h-10',
};

/** "Position 2: Ana García, 120 points" (or "you"): what a screen reader hears for a row. */
function useRowLabel() {
  const t = useTranslations('rankings');
  return (row: RankingRow, isMe: boolean) => {
    const points = t('points', { count: row.score });
    return isMe ? t('rowLabelMe', { rank: row.rank, points }) : t('rowLabel', { rank: row.rank, name: row.user.name, points });
  };
}

/**
 * Top three as a podium. An ordered list in rank order (screen readers read 1, 2, 3); CSS order
 * puts the winner in the middle. Ranks are shown as given (ties share them, blocked people are
 * gone so a list may read 1, 3).
 */
export function Podium({ rows, meId }: { rows: RankingRow[]; meId: string | null }) {
  const t = useTranslations('rankings');
  const locale = useLocale();
  const label = useRowLabel();

  return (
    <section aria-labelledby="ranking-podium-title">
      <h2 id="ranking-podium-title" className="sr-only">
        {t('podium')}
      </h2>
      <ol className="flex items-end justify-center gap-2 sm:gap-4" data-testid="ranking-podium">
        {rows.map((row, index) => {
          const place = medalPlace(row.rank) ?? 'bronze';
          const isMe = row.user.userId === meId;
          return (
            <li key={row.user.userId} data-rank={row.rank} className={cn('min-w-0 basis-1/3 sm:max-w-48', PODIUM_ORDER[index])}>
              <Link
                href={userProfilePath(locale, row.user.userId)}
                aria-label={label(row, isMe)}
                className={cn(
                  'group flex flex-col items-center rounded-2xl pt-2 text-center transition-colors hover:bg-muted',
                  isMe && 'bg-primary-soft'
                )}
              >
                <RankMedal rank={row.rank} size={place === 'gold' ? 'lg' : 'md'} />
                <UserAvatar
                  name={row.user.name}
                  sport={row.user.primarySport}
                  pathBase={row.user.avatarPathBase}
                  size={place === 'gold' ? 'lg' : 'sm'}
                  className={cn('mt-2', place === 'gold' && 'size-20 sm:size-24')}
                />
                <span className="mt-2 line-clamp-2 w-full break-words px-1 text-sm font-extrabold sm:text-base">
                  {isMe ? t('you') : row.user.name}
                </span>
                <span className="text-sm text-muted-foreground tabular">{t('points', { count: row.score })}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-2 flex w-full items-start justify-center rounded-t-xl pt-1 font-heading text-2xl font-black tabular',
                    MEDAL_TONES[place],
                    STEP_HEIGHT[place]
                  )}
                >
                  {row.rank}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Positions after the podium: rank, avatar, name and town, points; each row links to the profile. */
export function RankingRows({ rows, meId }: { rows: RankingRow[]; meId: string | null }) {
  const t = useTranslations('rankings');
  const locale = useLocale();
  const label = useRowLabel();

  return (
    <section aria-labelledby="ranking-list-title">
      <h2 id="ranking-list-title" className="sr-only">
        {t('list')}
      </h2>
      <ol className="space-y-2" data-testid="ranking-rows">
        {rows.map((row) => {
          const isMe = row.user.userId === meId;
          return (
            <li key={row.user.userId} data-rank={row.rank}>
              <Link
                href={userProfilePath(locale, row.user.userId)}
                aria-label={label(row, isMe)}
                className={cn(
                  'flex min-h-16 items-center gap-3 rounded-2xl border px-3 py-2 transition-shadow hover:shadow-card',
                  isMe ? 'border-primary bg-primary-soft' : 'border-border bg-card'
                )}
              >
                <span aria-hidden="true" className="w-8 shrink-0 text-center font-heading text-lg font-black tabular">
                  {row.rank}
                </span>
                <UserAvatar name={row.user.name} sport={row.user.primarySport} pathBase={row.user.avatarPathBase} />
                <span aria-hidden="true" className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold">{isMe ? t('you') : row.user.name}</span>
                  {row.user.municipality && (
                    <span className="flex items-center gap-1 truncate text-sm text-muted-foreground">
                      <MapPin className="size-3.5 shrink-0" />
                      {row.user.municipality.name}
                    </span>
                  )}
                </span>
                <span aria-hidden="true" className="shrink-0 text-sm font-bold tabular">
                  {t('points', { count: row.score })}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
