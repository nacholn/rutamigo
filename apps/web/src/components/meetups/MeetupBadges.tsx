'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Ban, CheckCircle2, CircleDot, Clock3, Flag, Hourglass, Repeat, Star, Timer } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { MeetupCounts, MeetupStatus, ParticipantStatus } from '@rutamigo/config';
import { MEETUP_FEW_SEATS_THRESHOLD } from '@rutamigo/config';
import { cn } from '@rutamigo/ui';
import { countdownOf } from '@/lib/meetups';

const pill = 'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold [&_svg]:size-3.5';

/** Scheduled meetups show nothing; the rest say where they stand. */
export function MeetupStatusBadge({ status, always = false }: { status: MeetupStatus; always?: boolean }) {
  const t = useTranslations('meetups.status');
  if (status === 'scheduled' && !always) return null;
  const styles: Record<MeetupStatus, { className: string; icon: ReactNode }> = {
    scheduled: { className: 'bg-secondary-soft text-secondary', icon: <CircleDot aria-hidden="true" /> },
    in_progress: { className: 'bg-success-soft text-success', icon: <Timer aria-hidden="true" /> },
    finished: { className: 'bg-muted text-muted-foreground', icon: <Flag aria-hidden="true" /> },
    cancelled: { className: 'bg-destructive-soft text-destructive', icon: <Ban aria-hidden="true" /> },
  };
  return (
    <span className={cn(pill, styles[status].className)}>
      {styles[status].icon}
      {t(status)}
    </span>
  );
}

/** "You're going" / "On the waitlist" / "You organise". */
export function MyStatusChip({ status, organiser = false }: { status: ParticipantStatus | null; organiser?: boolean }) {
  const t = useTranslations('meetups.myStatus');
  if (organiser) {
    return (
      <span className={cn(pill, 'bg-sun text-ink')}>
        <Star aria-hidden="true" />
        {t('organiser')}
      </span>
    );
  }
  if (status === 'signed_up') {
    return (
      <span className={cn(pill, 'bg-success-soft text-success')}>
        <CheckCircle2 aria-hidden="true" />
        {t('signed_up')}
      </span>
    );
  }
  if (status === 'waitlisted') {
    return (
      <span className={cn(pill, 'bg-warning-soft text-foreground')}>
        <Hourglass aria-hidden="true" />
        {t('waitlisted')}
      </span>
    );
  }
  return null;
}

/** "In 3 h" while the start is ahead (up to 30 days). */
export function CountdownChip({ startsAt, now }: { startsAt: string; now?: Date }) {
  const t = useTranslations('meetups.countdown');
  const countdown = countdownOf(startsAt, now);
  if (!countdown) return null;
  return (
    <span className={cn(pill, 'bg-sun text-ink tabular')}>
      <Clock3 aria-hidden="true" />
      {t(countdown.unit, { count: countdown.value })}
    </span>
  );
}

/**
 * Seats as a bar + "12/20". Occupied = signed up + guests (the waitlist does not count).
 * `size="sm"` for cards.
 */
export function CapacityMeter({ counts, size = 'md' }: { counts: MeetupCounts; size?: 'sm' | 'md' }) {
  const t = useTranslations('meetups.capacity');
  const occupied = counts.signedUp + counts.guests;
  const capacity = counts.capacity;
  const ratio = capacity ? Math.min(1, occupied / capacity) : 0;
  const full = counts.seatsLeft === 0;
  const few = counts.seatsLeft !== null && counts.seatsLeft > 0 && counts.seatsLeft <= MEETUP_FEW_SEATS_THRESHOLD;
  const label = capacity === null ? t('unlimited', { occupied }) : t('summary', { occupied, capacity });

  if (size === 'sm') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold tabular" title={label}>
        {capacity !== null && (
          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span
              className={cn('block h-full rounded-full', full ? 'bg-destructive' : few ? 'bg-warning' : 'bg-success')}
              style={{ width: `${Math.round(ratio * 100)}%` }}
            />
          </span>
        )}
        <span aria-hidden="true">{capacity === null ? occupied : `${occupied}/${capacity}`}</span>
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-2xl font-black tabular">{label}</p>
        <p className={cn('text-sm font-bold', full ? 'text-destructive' : few ? 'text-foreground' : 'text-success')}>
          {full ? t('full') : counts.seatsLeft !== null ? t('seatsLeft', { count: counts.seatsLeft }) : null}
        </p>
      </div>
      {capacity !== null && (
        <div
          role="meter"
          aria-label={t('meterLabel')}
          aria-valuemin={0}
          aria-valuemax={capacity}
          aria-valuenow={occupied}
          aria-valuetext={label}
          className="h-3 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn('h-full rounded-full', full ? 'bg-destructive' : few ? 'bg-warning' : 'bg-success')}
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </div>
      )}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground tabular">
        <li>{t('signedUp', { count: counts.signedUp })}</li>
        {counts.guests > 0 && <li>{t('guests', { count: counts.guests })}</li>}
        {counts.waitlisted > 0 && <li>{t('waitlist', { count: counts.waitlisted })}</li>}
      </ul>
    </div>
  );
}

/** "Recurring" when the meetup is an occurrence of a series; a link to the series with `href`. */
export function RecurringChip({ series, href }: { series?: { id: string } | null; href?: string }) {
  const t = useTranslations('meetups.card');
  if (!series) return null;
  const content = (
    <>
      <Repeat aria-hidden="true" />
      {t('recurring')}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={cn(pill, 'min-h-8 bg-secondary-soft text-secondary underline-offset-2 hover:underline')}>
        {content}
      </Link>
    );
  }
  return <span className={cn(pill, 'bg-secondary-soft text-secondary')}>{content}</span>;
}
