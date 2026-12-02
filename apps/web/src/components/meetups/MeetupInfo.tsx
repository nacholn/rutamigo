'use client';

import type { ReactNode } from 'react';
import { CalendarDays, Check, Clock3, Gauge, Lock, MapPin, Mountain, Navigation, Route, Signal } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  SERIES_CANCEL_REASONS,
  getSportAttributes,
  type MeetupStatus,
  type SportAttributes,
  type SportSlug,
  type Level,
  type DisciplineSlug,
} from '@rutamigo/config';
import { SportBadge, cn } from '@rutamigo/ui';
import { MEETUP_PROGRESS, dayKeyOf, formatDayKey, formatDuration, formatMeetupTime, meetupPaceRange } from '@/lib/meetups';
import { ResponsiveImage } from '@/components/images/ResponsiveImage';
import { CountdownChip, MeetupStatusBadge, RecurringChip } from './MeetupBadges';

/** `cancellation_reason` written by a series (series_changed | series_ended): translated. */
const isSeriesCancelReason = (reason: string): reason is (typeof SERIES_CANCEL_REASONS)[number] =>
  (SERIES_CANCEL_REASONS as readonly string[]).includes(reason);

interface HeroData {
  sport: SportSlug;
  discipline: DisciplineSlug | null;
  title: string;
  status: MeetupStatus;
  startsAt: string;
  timezone: string;
  visibility: 'public' | 'private';
  startedAt?: string | null;
  finishedAt?: string | null;
  cancellationReason: string | null;
  series?: { id: string } | null;
  mainImagePathBase?: string | null;
}

/** Title, sport, status, countdown, date in the viewer's zone (and the meetup's own if different). */
export function MeetupHero({
  meetup,
  viewerTimeZone,
  seriesHref,
  children,
}: {
  meetup: HeroData;
  viewerTimeZone: string;
  /** The "Recurring" chip links to the series page (private pages). */
  seriesHref?: string;
  children?: ReactNode;
}) {
  const t = useTranslations('meetups.detail');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const day = formatDayKey(dayKeyOf(meetup.startsAt, viewerTimeZone), locale, { withYear: true });
  const time = formatMeetupTime(meetup.startsAt, locale, viewerTimeZone);
  const otherZone = meetup.timezone !== viewerTimeZone;

  return (
    <header className="overflow-hidden -mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x">
      {meetup.mainImagePathBase && (
        <ResponsiveImage
          pathBase={meetup.mainImagePathBase}
          alt=""
          size="large"
          sizes="(min-width: 768px) 768px, 100vw"
          loading="eager"
          className="aspect-[2/1] w-full sm:aspect-[5/2]"
        />
      )}
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <SportBadge sport={meetup.sport}>{sportsT(`${meetup.sport}.name`)}</SportBadge>
          {meetup.discipline && (
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-bold">
              {sportsT(`disciplines.${meetup.sport}.${meetup.discipline}`)}
            </span>
          )}
          <MeetupStatusBadge status={meetup.status} />
          <RecurringChip series={meetup.series} href={seriesHref} />
          {meetup.status === 'scheduled' && <CountdownChip startsAt={meetup.startsAt} />}
          {meetup.visibility === 'private' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-secondary-soft px-2.5 py-0.5 text-xs font-bold text-secondary">
              <Lock className="size-3.5" aria-hidden="true" />
              {t('private')}
            </span>
          )}
        </div>
        <h1 className={cn('mt-3 text-3xl font-black sm:text-4xl', meetup.status === 'cancelled' && 'line-through decoration-2')}>
          {meetup.title}
        </h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-lg font-bold">
          <CalendarDays className="size-5 text-primary" aria-hidden="true" />
          <span className="first-letter:uppercase">{day}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular">{time}</span>
        </p>
        {otherZone && (
          <p className="mt-1 text-sm text-muted-foreground">
            {t('zoneNote', { time: formatMeetupTime(meetup.startsAt, locale, meetup.timezone), zone: meetup.timezone })}
          </p>
        )}
        <MeetupProgressLine meetup={meetup} viewerTimeZone={viewerTimeZone} />
        {children && <div className="mt-4 space-y-3">{children}</div>}
      </div>
    </header>
  );
}

/** scheduled → in progress → finished; a cancelled meetup shows its reason instead. */
export function MeetupProgressLine({ meetup, viewerTimeZone }: { meetup: HeroData; viewerTimeZone: string }) {
  const t = useTranslations('meetups');
  const seriesT = useTranslations('series');
  const locale = useLocale();
  if (meetup.status === 'cancelled') {
    return (
      <div role="status" className="mt-4 rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
        <p className="font-extrabold">{t('detail.cancelledTitle')}</p>
        {meetup.cancellationReason && (
          <p className="mt-1 text-foreground">
            {t('detail.cancelledReason', {
              reason: isSeriesCancelReason(meetup.cancellationReason)
                ? seriesT(`cancelReason.${meetup.cancellationReason}`)
                : meetup.cancellationReason,
            })}
          </p>
        )}
      </div>
    );
  }
  const current = MEETUP_PROGRESS.indexOf(meetup.status);
  const clock = (iso: string | null | undefined) => (iso ? formatMeetupTime(iso, locale, viewerTimeZone) : null);
  const times: Record<string, string | null> = {
    scheduled: null,
    in_progress: clock(meetup.startedAt),
    finished: clock(meetup.finishedAt),
  };
  return (
    <ol className="mt-4 flex items-center gap-2 text-xs font-bold" aria-label={t('detail.progressLabel')}>
      {MEETUP_PROGRESS.map((step, i) => (
        <li key={step} className="flex min-w-0 flex-1 items-center gap-2" aria-current={i === current ? 'step' : undefined}>
          <span
            className={cn(
              'flex size-6 shrink-0 items-center justify-center rounded-full',
              i < current
                ? 'bg-success text-success-foreground'
                : i === current
                  ? 'bg-sun text-ink'
                  : 'bg-muted text-muted-foreground'
            )}
            aria-hidden="true"
          >
            {i < current ? <Check className="size-3.5" /> : i + 1}
          </span>
          <span className={cn('truncate', i === current ? 'text-foreground' : 'text-muted-foreground')}>
            {t(`status.${step}`)}
            {times[step] && <span className="tabular"> · {times[step]}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

interface StatsData {
  sport: SportSlug;
  level: Level | null;
  distanceKm: number | null;
  elevationGainM: number | null;
  estimatedMinutes: number | null;
  paceMinSecPerKm: number | null;
  paceMaxSecPerKm: number | null;
  attributes: SportAttributes;
}

/** Distance, elevation, duration, level, pace / speed tiles and the sport's attribute chips. */
export function MeetupStatGrid({ meetup }: { meetup: StatsData }) {
  const t = useTranslations('meetups.detail.stats');
  const levelsT = useTranslations('levels');
  const sportsT = useTranslations('sports');
  const locale = useLocale();
  const number = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);
  const pace = meetupPaceRange(meetup.sport, meetup.paceMinSecPerKm, meetup.paceMaxSecPerKm, locale);
  const duration = meetup.estimatedMinutes !== null ? formatDuration(meetup.estimatedMinutes) : null;

  type Tile = { icon: ReactNode; label: string; value: string };
  const tiles = (
    [
      meetup.distanceKm !== null && {
        icon: <Route />,
        label: t('distance'),
        value: t('distanceValue', { km: number(meetup.distanceKm) }),
      },
      meetup.elevationGainM !== null && {
        icon: <Mountain />,
        label: t('elevation'),
        value: t('elevationValue', { m: number(meetup.elevationGainM) }),
      },
      duration && { icon: <Clock3 />, label: t('duration'), value: t('durationValue', duration) },
      pace && { icon: <Gauge />, label: t(pace.kind), value: t(`${pace.kind}Value`, { value: pace.value }) },
      { icon: <Signal />, label: t('level'), value: meetup.level ? levelsT(meetup.level) : t('anyLevel') },
    ] as (Tile | false | null)[]
  ).filter((tile): tile is Tile => Boolean(tile));

  const attributes = getSportAttributes(meetup.sport, 'meetup').filter((a) => meetup.attributes[a.key] === true);

  return (
    <div className="-mx-4 border-y border-border bg-card sm:mx-0 sm:rounded-lg sm:border-x space-y-3 px-4 py-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        {tiles.map((tile) => (
          <div key={tile.label} className="min-w-0">
            <dt className="flex items-center gap-1 text-xs text-muted-foreground [&_svg]:size-3.5">
              <span aria-hidden="true">{tile.icon}</span>
              {tile.label}
            </dt>
            <dd className="text-xl font-bold leading-tight tabular">{tile.value}</dd>
          </div>
        ))}
      </dl>
      {attributes.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('attributes')}>
          {attributes.map((a) => (
            <li
              key={a.key}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-success-soft px-3 text-sm font-bold text-success"
            >
              <Check className="size-4" aria-hidden="true" />
              {sportsT(`attributes.${meetup.sport}.${a.key}`)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Meeting point (or the town centre), the town and a maps link when there are coordinates. */
export function MeetupMeetingPoint({
  meetingPointName,
  latitude,
  longitude,
  municipality,
}: {
  meetingPointName: string | null;
  latitude: number | null;
  longitude: number | null;
  municipality: { name: string; provinceName: string };
}) {
  const t = useTranslations('meetups.detail');
  const mapsUrl =
    latitude !== null && longitude !== null
      ? `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`
      : null;
  return (
    <div className="flex items-start gap-3">
      <span
        className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"
        aria-hidden="true"
      >
        <MapPin className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{meetingPointName ?? t('townCentre', { town: municipality.name })}</p>
        <p className="text-sm text-muted-foreground">
          {municipality.name} · {municipality.provinceName}
        </p>
        {mapsUrl && (
          <a
            href={mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-primary hover:underline"
          >
            <Navigation className="size-4" aria-hidden="true" />
            {t('openMap')}
          </a>
        )}
      </div>
    </div>
  );
}
