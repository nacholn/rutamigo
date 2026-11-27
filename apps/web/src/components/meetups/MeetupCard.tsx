'use client';

import { MapPin, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MeetupSummary, PublicMeetupSummary } from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { ListCardShell } from '@/components/ui/ListCardShell';
import { formatMeetupTime, meetupPaceRange } from '@/lib/meetups';
import { SPORT_AVATAR_TINT } from '@/lib/social';
import { CapacityMeter, MeetupStatusBadge, MyStatusChip, RecurringChip } from './MeetupBadges';

export type MeetupCardData = MeetupSummary | PublicMeetupSummary;

/** Facts line: level · pace or km/h · distance · elevation (only what is set). */
export function useMeetupFacts(meetup: Pick<MeetupCardData, 'sport' | 'level' | 'paceMinSecPerKm' | 'paceMaxSecPerKm' | 'distanceKm' | 'elevationGainM'>): string[] {
  const t = useTranslations('meetups.card');
  const levelsT = useTranslations('levels');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(n);
  const pace = meetupPaceRange(meetup.sport, meetup.paceMinSecPerKm, meetup.paceMaxSecPerKm, locale);
  return [
    meetup.level ? levelsT(meetup.level) : null,
    pace ? t(pace.kind, { value: pace.value }) : null,
    meetup.distanceKm !== null ? t('distance', { km: number(meetup.distanceKm) }) : null,
    meetup.elevationGainM !== null && meetup.elevationGainM > 0 ? t('elevation', { m: number(meetup.elevationGainM) }) : null,
  ].filter((fact): fact is string => Boolean(fact));
}

/**
 * The one meetup card (lists, group page, Explore, public list) on ListCardShell: the start
 * time on the sport's tint, sport + status + my sign-up, title, town · group, facts and a
 * seats mini-meter. Cancelled meetups are muted.
 */
export function MeetupCard({ meetup, href, timeZone }: { meetup: MeetupCardData; href: string; timeZone: string }) {
  const t = useTranslations('meetups.card');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const facts = useMeetupFacts(meetup);
  const mine = 'myStatus' in meetup ? meetup : null;
  const cancelled = meetup.status === 'cancelled';

  return (
    <ListCardShell
      href={href}
      title={meetup.title}
      className={cn(cancelled && 'opacity-75')}
      highlighted={Boolean(mine?.myStatus === 'signed_up' || mine?.isOrganizer) && !cancelled}
      thumbnail={
        meetup.mainImagePathBase ? (
          <>
            <ResponsiveImage pathBase={meetup.mainImagePathBase} alt="" size="thumb" sizes="96px" className="absolute inset-0 size-full" />
            <span
              className={cn(
                'absolute inset-x-0 bottom-0 bg-scrim/70 py-1 text-center font-heading text-base font-black text-scrim-foreground tabular',
                cancelled && 'line-through'
              )}
            >
              {formatMeetupTime(meetup.startsAt, locale, timeZone)}
            </span>
          </>
        ) : (
          <span className={cn('font-heading text-xl font-black tabular', cancelled && 'line-through')}>
            {formatMeetupTime(meetup.startsAt, locale, timeZone)}
          </span>
        )
      }
      thumbnailClassName={SPORT_AVATAR_TINT[meetup.sport]}
      meta={
        <>
          <SportBadge sport={meetup.sport}>
            {meetup.discipline ? sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`) : sportsT(`${meetup.sport}.name`)}
          </SportBadge>
          <MeetupStatusBadge status={meetup.status} />
          <RecurringChip series={meetup.series} />
          {mine && <MyStatusChip status={mine.myStatus} organiser={mine.isOrganizer} />}
          {facts.length > 0 && <span className="w-full truncate text-xs text-muted-foreground tabular">{facts.join(' · ')}</span>}
        </>
      }
      aside={<CapacityMeter counts={meetup.counts} size="sm" />}
      subtitle={
        <span className="flex min-w-0 items-center gap-x-1.5">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{meetup.municipality.name}</span>
          <span aria-hidden="true">·</span>
          {meetup.group ? (
            <span className="inline-flex min-w-0 items-center gap-1">
              <UsersRound className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{meetup.group.name}</span>
            </span>
          ) : (
            <span className="truncate">{t('personal')}</span>
          )}
          {meetup.distanceFromKm !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0 tabular">{t('away', { km: Math.round(meetup.distanceFromKm) })}</span>
            </>
          )}
        </span>
      }
    />
  );
}
