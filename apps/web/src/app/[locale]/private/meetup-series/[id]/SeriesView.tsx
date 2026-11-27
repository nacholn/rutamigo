'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarOff, Compass, MapPin, Pause, Pencil, Play, Repeat, UsersRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { localDateInZone, parseSeriesEndsOn, type MeetupSeriesDetail } from '@rutamigo/config';
import { ConfirmDialog, SportBadge, toast } from '@rutamigo/ui';
import { PageSubfooter } from '@/components/layout/ShellSlots';
import { MeetupDayGroups } from '@/components/meetups/MeetupDayGroups';
import { PausedChip } from '@/components/meetups/PausedChip';
import { MeetupNotFound, MeetupPageSkeleton, MeetupSection } from '@/components/meetups/MeetupStates';
import { UserAvatar } from '@/components/people/UserAvatar';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState } from '@/components/ui/ListGrid';
import { Alert, Button, TextInput, buttonClass } from '@/components/ui/form';
import { useSeriesDetail } from '@/hooks/useSeriesDetail';
import { privateApi } from '@/lib/api';
import { privateGroupPath } from '@/lib/groups';
import { occurrenceCard, ruleSummary, seriesErrorKey, seriesPath } from '@/lib/meetup-series';
import { browserTimeZone, privateMeetupPath } from '@/lib/meetups';

/** /private/meetup-series/[id]: the rule, next occurrences and the managers' actions. */
export function SeriesView({ id }: { id: string }) {
  const t = useTranslations('series');
  const locale = useLocale();
  const { state, reload } = useSeriesDetail(id);
  const back = `/${locale}/private/meetups`;

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound' || state.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('title')} backFallbackHref={back} />
        {state.status === 'notFound' ? (
          <MeetupNotFound
            action={
              <Link href={back} className={buttonClass('sun')}>
                <Compass aria-hidden="true" />
                {t('backToMeetups')}
              </Link>
            }
          />
        ) : (
          <ListErrorState title={t('loadError')} onRetry={() => void reload()} />
        )}
      </div>
    );
  }
  return <ReadySeries series={state.series} onChanged={() => void reload({ silent: true })} />;
}

type Dialog = 'pause' | 'resume' | 'end' | null;

export function ReadySeries({ series, onChanged, now }: { series: MeetupSeriesDetail; onChanged: () => void; now?: Date }) {
  const t = useTranslations('series');
  const sportsT = useTranslations('sports');
  const fieldT = useTranslations('meetups.fieldErrors');
  const locale = useLocale();
  const timeZone = useMemo(browserTimeZone, []);
  const endId = useId();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState<Dialog>(null);
  const today = localDateInZone(now ?? new Date(), series.rule.timezone);
  const [endsOn, setEndsOn] = useState(series.rule.endsOn ?? today);
  const base = `/api/private/meetup-series/${encodeURIComponent(series.id)}` as const;
  const href = seriesPath(locale, series.id);
  const perms = series.permissions;
  const summary = ruleSummary(series.rule, locale, (k, v) => t(k, v), now);
  const endCheck = parseSeriesEndsOn(endsOn, { now, timezone: series.rule.timezone, startsOn: series.rule.startsOn });

  const run = async (action: Exclude<Dialog, null>) => {
    setBusy(action);
    const res =
      action === 'end'
        ? await privateApi<{ deleted: number; cancelled: number }>(`${base}/end`, { method: 'POST', json: { endsOn } })
        : await privateApi<{ created?: number }>(`${base}/${action}`, { method: 'POST' });
    setBusy(null);
    if (!res.ok) return void toast.error(t(`errors.${seriesErrorKey(res)}`));
    if (action === 'pause') toast.success(t('toast.paused'));
    else if (action === 'resume') toast.success(t('toast.resumed', { count: (res.data as { created?: number }).created ?? 0 }));
    else {
      const d = res.data as { deleted: number; cancelled: number };
      toast.success(t('toast.ended', { deleted: d.deleted, cancelled: d.cancelled }));
    }
    onChanged();
  };

  const cards = series.occurrences.map((o) => occurrenceCard(series, o));

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader title={series.title} backFallbackHref={privateGroupPath(locale, series.group.slug)} />

      <header className="rounded-2xl border border-border bg-card p-5 shadow-card sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <SportBadge sport={series.sport}>
            {series.discipline ? sportsT(`disciplines.${series.sport}.${series.discipline}`) : sportsT(`${series.sport}.name`)}
          </SportBadge>
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary-soft px-2.5 py-0.5 text-xs font-bold text-secondary">
            <Repeat className="size-3.5" aria-hidden="true" />
            {t('chip')}
          </span>
          {!series.isActive && <PausedChip />}
        </div>
        <h1 className="mt-3 text-3xl font-black sm:text-4xl">{series.title}</h1>
        <p className="mt-3 text-lg font-bold first-letter:uppercase">{summary}</p>
        {series.rule.timezone !== timeZone && (
          <p className="mt-1 text-sm text-muted-foreground">{t('zone', { zone: series.rule.timezone })}</p>
        )}
        <ul className="mt-4 space-y-2 text-sm">
          <li className="flex items-center gap-2">
            <MapPin className="size-4 text-primary" aria-hidden="true" />
            {series.municipality.name} · {series.municipality.provinceName}
          </li>
          <li>
            <Link href={privateGroupPath(locale, series.group.slug)} className="inline-flex min-h-11 items-center gap-2 font-bold text-primary hover:underline">
              <UsersRound className="size-4" aria-hidden="true" />
              {series.group.name}
            </Link>
          </li>
          {series.organizer && (
            <li className="flex items-center gap-2">
              <UserAvatar name={series.organizer.name} sport={series.organizer.primarySport} pathBase={series.organizer.avatarPathBase} className="size-8 text-xs" />
              {t('organiser', { name: series.organizer.name })}
            </li>
          )}
        </ul>
        {!series.isActive && (
          <div className="mt-4">
            <Alert tone="info">{t('pausedNote')}</Alert>
          </div>
        )}
      </header>

      <MeetupSection title={t('next')}>
        {cards.length === 0 ? (
          <p className="text-muted-foreground">{t('noOccurrences')}</p>
        ) : (
          <MeetupDayGroups items={cards} hrefOf={(m) => privateMeetupPath(locale, m.id)} timeZone={timeZone} label={t('next')} now={now} />
        )}
      </MeetupSection>

      {(perms.canEdit || perms.canPause || perms.canResume || perms.canEnd) && (
        <PageSubfooter>
          {perms.canEnd && (
            <Button variant="ghost" className="mr-auto px-3 text-sm text-destructive" onClick={() => setDialog('end')} loading={busy === 'end'}>
              <CalendarOff aria-hidden="true" />
              {t('actions.end')}
            </Button>
          )}
          {perms.canPause && series.isActive && (
            <Button variant="outline" className="px-4 text-sm" onClick={() => setDialog('pause')} loading={busy === 'pause'}>
              <Pause aria-hidden="true" />
              {t('actions.pause')}
            </Button>
          )}
          {perms.canResume && !series.isActive && (
            <Button variant="outline" className="px-4 text-sm" onClick={() => setDialog('resume')} loading={busy === 'resume'}>
              <Play aria-hidden="true" />
              {t('actions.resume')}
            </Button>
          )}
          {perms.canEdit && (
            <Link href={`${href}/edit`} className={buttonClass('sun', 'px-4 text-sm sm:px-6')}>
              <Pencil aria-hidden="true" />
              {t('actions.edit')}
            </Link>
          )}
        </PageSubfooter>
      )}

      <ConfirmDialog
        open={dialog === 'pause'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('pauseDialog.title')}
        description={t('pauseDialog.description')}
        confirmText={t('actions.pause')}
        cancelText={t('cancel')}
        onConfirm={() => void run('pause')}
      />
      <ConfirmDialog
        open={dialog === 'resume'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('resumeDialog.title')}
        description={t('resumeDialog.description')}
        confirmText={t('actions.resume')}
        cancelText={t('cancel')}
        onConfirm={() => void run('resume')}
      />
      <ConfirmDialog
        open={dialog === 'end'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('endDialog.title')}
        description={t('endDialog.description')}
        confirmText={t('actions.end')}
        cancelText={t('cancel')}
        variant="destructive"
        confirmDisabled={!endCheck.ok}
        onConfirm={() => void run('end')}
      >
        <div className="space-y-1.5">
          <label htmlFor={endId} className="block text-sm font-bold">
            {t('endDialog.date')}
          </label>
          <TextInput
            id={endId}
            type="date"
            min={today > series.rule.startsOn ? today : series.rule.startsOn}
            value={endsOn}
            aria-invalid={!endCheck.ok || undefined}
            aria-describedby={!endCheck.ok ? `${endId}-error` : undefined}
            onChange={(e) => setEndsOn(e.target.value)}
          />
          {!endCheck.ok && (
            <p id={`${endId}-error`} role="alert" className="text-sm font-semibold text-destructive">
              {fieldT(endCheck.code, { max: 0, occupied: 0 })}
            </p>
          )}
        </div>
      </ConfirmDialog>
    </div>
  );
}
