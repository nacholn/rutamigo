'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type {
  AttendanceStatus,
  MeetupCounts,
  MeetupGuest,
  MeetupLeaveResult,
  MeetupRsvpResult,
  MeetupStatus,
} from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { privateApi, type ApiResult } from '@/lib/api';
import { meetupErrorKey } from '@/lib/meetups';
import { requestPushPrompt } from '@/lib/push';

export type MeetupActionName =
  | 'join'
  | 'leave'
  | 'addGuest'
  | 'removeGuest'
  | 'cancel'
  | 'reactivate'
  | 'start'
  | 'finish'
  | 'attendance';

export type MeetupStateResult = { meetupId: string; status: MeetupStatus; changed: boolean };
export type MeetupRunResult = MeetupStateResult & { startedAt: string | null; finishedAt: string | null };
export type GuestAdded = { guest: MeetupGuest; counts: MeetupCounts };
export type GuestRemoved = { guestId: string; removed: boolean; counts: MeetupCounts };
export type AttendanceResult = { userId: string | null; guestId: string | null; attendanceStatus: AttendanceStatus };
export type AttendanceTarget = { userId: string } | { guestId: string };

const base = (id: string) => `/api/private/meetups/${encodeURIComponent(id)}` as const;

/** The one place with the meetup endpoints (RSVP is PUT / DELETE: idempotent, never a toggle). */
export const meetupRequests = {
  join: (id: string) => privateApi<MeetupRsvpResult>(`${base(id)}/rsvp`, { method: 'PUT' }),
  leave: (id: string) => privateApi<MeetupLeaveResult>(`${base(id)}/rsvp`, { method: 'DELETE' }),
  addGuest: (id: string, name: string) => privateApi<GuestAdded>(`${base(id)}/guests`, { method: 'POST', json: { name } }),
  removeGuest: (id: string, guestId: string) =>
    privateApi<GuestRemoved>(`${base(id)}/guests/${encodeURIComponent(guestId)}`, { method: 'DELETE' }),
  cancel: (id: string, reason: string) => privateApi<MeetupStateResult>(`${base(id)}/cancel`, { method: 'POST', json: { reason } }),
  reactivate: (id: string) => privateApi<MeetupStateResult>(`${base(id)}/reactivate`, { method: 'POST' }),
  start: (id: string) => privateApi<MeetupRunResult>(`${base(id)}/start`, { method: 'POST' }),
  finish: (id: string) => privateApi<MeetupRunResult>(`${base(id)}/finish`, { method: 'POST' }),
  attendance: (id: string, target: AttendanceTarget, status: AttendanceStatus) =>
    privateApi<AttendanceResult>(`${base(id)}/attendance`, { method: 'PATCH', json: { ...target, status } }),
};

const BUSY: ApiResult<never> = { ok: false, error: 'busy', status: 0 };

export interface MeetupActions {
  /** The action in flight (one at a time). */
  busy: MeetupActionName | null;
  join: () => Promise<ApiResult<MeetupRsvpResult>>;
  leave: (waitlisted?: boolean) => Promise<ApiResult<MeetupLeaveResult>>;
  addGuest: (name: string) => Promise<ApiResult<GuestAdded>>;
  removeGuest: (guestId: string) => Promise<ApiResult<GuestRemoved>>;
  cancel: (reason: string) => Promise<ApiResult<MeetupStateResult>>;
  reactivate: () => Promise<ApiResult<MeetupStateResult>>;
  start: () => Promise<ApiResult<MeetupRunResult>>;
  finish: () => Promise<ApiResult<MeetupRunResult>>;
  attendance: (target: AttendanceTarget, status: AttendanceStatus) => Promise<ApiResult<AttendanceResult>>;
}

/**
 * RSVP, guests, cancel / reactivate, start / finish and attendance for one meetup: success
 * toasts and errors translated from `details.reason` (organizer_cannot_leave, meetup_full,
 * guest_limit, too_early…). Never silent. Callers update their state from the result.
 */
export function useMeetupActions(meetupId: string): MeetupActions {
  const t = useTranslations('meetups');
  const [busy, setBusy] = useState<MeetupActionName | null>(null);
  const busyRef = useRef(false);

  const run = useCallback(
    async <T,>(name: MeetupActionName, request: () => Promise<ApiResult<T>>, success: (data: T) => string | null) => {
      if (busyRef.current) return BUSY as ApiResult<T>;
      busyRef.current = true;
      setBusy(name);
      try {
        const result = await request();
        if (result.ok) {
          const message = success(result.data);
          if (message) toast.success(message);
        } else {
          toast.error(t(`errors.${meetupErrorKey(result)}`));
        }
        return result;
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [t]
  );

  return useMemo(
    () => ({
      busy,
      join: () =>
        run('join', () => meetupRequests.join(meetupId), (d) => {
          // Contextual Web Push offer (never on load): the shell decides whether to show it.
          requestPushPrompt('meetup_join');
          return d.status === 'waitlisted' ? t('toast.waitlisted', { position: d.waitlistPosition ?? 1 }) : t('toast.joined');
        }),
      leave: (waitlisted = false) =>
        run('leave', () => meetupRequests.leave(meetupId), () => (waitlisted ? t('toast.leftWaitlist') : t('toast.left'))),
      addGuest: (name: string) => run('addGuest', () => meetupRequests.addGuest(meetupId, name), () => t('toast.guestAdded')),
      removeGuest: (guestId: string) =>
        run('removeGuest', () => meetupRequests.removeGuest(meetupId, guestId), () => t('toast.guestRemoved')),
      cancel: (reason: string) => run('cancel', () => meetupRequests.cancel(meetupId, reason), () => t('toast.cancelled')),
      reactivate: () => run('reactivate', () => meetupRequests.reactivate(meetupId), () => t('toast.reactivated')),
      start: () => run('start', () => meetupRequests.start(meetupId), () => t('toast.started')),
      finish: () => run('finish', () => meetupRequests.finish(meetupId), () => t('toast.finished')),
      attendance: (target: AttendanceTarget, status: AttendanceStatus) =>
        run('attendance', () => meetupRequests.attendance(meetupId, target, status), () => null),
    }),
    [busy, run, meetupId, t]
  );
}
