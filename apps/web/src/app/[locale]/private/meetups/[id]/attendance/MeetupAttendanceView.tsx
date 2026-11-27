'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Compass, UserRound } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import {
  ATTENDANCE_OPENS_HOURS_BEFORE,
  ATTENDANCE_WINDOW_HOURS,
  isAttendanceWindowOpen,
  type AttendanceStatus,
  type MeetupDetail,
  type MeetupParticipant,
} from '@rutamigo/config';
import { cn, toast } from '@rutamigo/ui';
import { MeetupNotFound, MeetupPageSkeleton } from '@/components/meetups/MeetupStates';
import { UserAvatar } from '@/components/people/UserAvatar';
import { DetailSubheader } from '@/components/ui/DetailSubheader';
import { ListErrorState, ListSkeleton, LoadMoreButton } from '@/components/ui/ListGrid';
import { Alert, buttonClass } from '@/components/ui/form';
import { meetupRequests, type AttendanceTarget } from '@/hooks/useMeetupActions';
import { useMeetupDetail } from '@/hooks/useMeetupDetail';
import { usePagedList } from '@/hooks/usePagedList';
import { isMeetupManager, meetupAttendanceEnabled, meetupErrorKey, privateMeetupPath } from '@/lib/meetups';

/** The marks a roll call offers (`signed_up` = not checked yet). */
export const ROLL_CALL_MARKS: readonly AttendanceStatus[] = ['present', 'no_show', 'completed', 'did_not_finish'];

/** Why the roll call cannot be taken now, or null when it can. */
export function attendanceBlocker(
  meetup: Pick<MeetupDetail, 'status' | 'startsAt' | 'startedAt' | 'group' | 'isOrganizer'>,
  now: Date = new Date()
): 'notManager' | 'disabled' | 'cancelled' | 'window' | null {
  if (!isMeetupManager(meetup)) return 'notManager';
  if (!meetupAttendanceEnabled(meetup)) return 'disabled';
  if (meetup.status === 'cancelled') return 'cancelled';
  if (!isAttendanceWindowOpen(meetup.startsAt, meetup.startedAt, now)) return 'window';
  return null;
}

export function MeetupAttendanceView({ id, now }: { id: string; now?: Date }) {
  const t = useTranslations('meetups');
  const locale = useLocale();
  const { state, reload } = useMeetupDetail(id);

  if (state.status === 'loading') return <MeetupPageSkeleton />;
  if (state.status === 'notFound') {
    return (
      <div className="mx-auto max-w-3xl">
        <DetailSubheader title={t('attendance.title')} backFallbackHref={`/${locale}/private/meetups`} />
        <MeetupNotFound
          action={
            <Link href={`/${locale}/private/meetups`} className={buttonClass('sun')}>
              <Compass aria-hidden="true" />
              {t('notFound.action')}
            </Link>
          }
        />
      </div>
    );
  }
  if (state.status === 'error') return <ListErrorState title={t('detail.loadError')} onRetry={() => void reload()} />;
  return <RollCall meetup={state.meetup} now={now} />;
}

type Row = { key: string; target: AttendanceTarget; name: string; sport: MeetupParticipant['primarySport']; guest: boolean; status: AttendanceStatus };

export function RollCall({ meetup, now }: { meetup: MeetupDetail; now?: Date }) {
  const t = useTranslations('meetups.attendance');
  const errorsT = useTranslations('meetups.errors');
  const listT = useTranslations('lists');
  const locale = useLocale();
  const blocker = attendanceBlocker(meetup, now);
  const list = usePagedList<MeetupParticipant>(
    `/api/private/meetups/${encodeURIComponent(meetup.id)}/participants`,
    { status: 'signed_up' },
    { pageSize: 50 }
  );
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const rows: Row[] = [
    ...list.items.map((p) => ({
      key: `user:${p.userId}`,
      target: { userId: p.userId },
      name: p.name,
      sport: p.primarySport,
      guest: false,
      status: p.attendanceStatus,
    })),
    ...meetup.guests.map((g) => ({
      key: `guest:${g.id}`,
      target: { guestId: g.id },
      name: g.name,
      sport: null,
      guest: true,
      status: g.attendanceStatus,
    })),
  ];
  const statusOf = (row: Row) => marks[row.key] ?? row.status;
  const checked = rows.filter((r) => statusOf(r) !== 'signed_up').length;

  const mark = async (row: Row, status: AttendanceStatus) => {
    if (blocker || busy) return;
    const previous = statusOf(row);
    setBusy(row.key);
    setMarks((m) => ({ ...m, [row.key]: status }));
    const res = await meetupRequests.attendance(meetup.id, row.target, status);
    setBusy(null);
    if (!res.ok) {
      setMarks((m) => ({ ...m, [row.key]: previous }));
      toast.error(errorsT(meetupErrorKey(res)));
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <DetailSubheader title={t('title')} backFallbackHref={privateMeetupPath(locale, meetup.id)} />
      <div>
        <h1 className="text-3xl font-black sm:text-4xl">{t('title')}</h1>
        <p className="mt-1 text-muted-foreground">{meetup.title}</p>
      </div>

      {blocker ? (
        <Alert tone="info">
          {t(`blocked.${blocker}`, { before: ATTENDANCE_OPENS_HOURS_BEFORE, after: ATTENDANCE_WINDOW_HOURS })}
        </Alert>
      ) : (
        <p className="text-sm font-bold tabular" aria-live="polite">
          {t('progress', { done: checked, total: rows.length })}
        </p>
      )}

      {list.status === 'loading' || list.status === 'idle' ? (
        <ListSkeleton count={4} />
      ) : list.status === 'error' ? (
        <ListErrorState onRetry={list.retry} />
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="space-y-3" aria-label={t('title')}>
          {rows.map((row) => {
            const current = statusOf(row);
            return (
              <li key={row.key} className="rounded-2xl border border-border bg-card p-3 shadow-card">
                <div className="flex items-center gap-3">
                  {row.guest ? (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted" aria-hidden="true">
                      <UserRound className="size-6" />
                    </span>
                  ) : (
                    <UserAvatar name={row.name} sport={row.sport} />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold">{row.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {row.guest ? `${t('guest')} · ` : ''}
                      {t(`statuses.${current}`)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={t('markLabel', { name: row.name })}>
                  {ROLL_CALL_MARKS.map((status) => (
                    <button
                      key={status}
                      type="button"
                      aria-pressed={current === status}
                      disabled={blocker !== null || busy === row.key}
                      onClick={() => void mark(row, status)}
                      className={cn(
                        'min-h-11 rounded-xl border px-2 text-sm font-bold transition-colors disabled:opacity-50',
                        current === status
                          ? status === 'no_show' || status === 'did_not_finish'
                            ? 'border-destructive bg-destructive text-destructive-foreground'
                            : 'border-success bg-success text-success-foreground'
                          : 'border-input bg-card hover:bg-muted'
                      )}
                    >
                      {t(`statuses.${status}`)}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {list.hasMore && (
        <LoadMoreButton onClick={list.loadMore} loading={list.loadingMore} label={listT('loadMore')} loadingLabel={listT('loadingMore')} />
      )}
    </div>
  );
}
