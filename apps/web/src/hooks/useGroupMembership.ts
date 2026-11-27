'use client';

import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GroupInvitationStatus, GroupMembership, ShowJoinConfirmation } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { privateApi, type ApiResult } from '@/lib/api';
import { JOIN_CONFIRM_SKIP_KEY, groupErrorKey, shouldConfirmJoin } from '@/lib/groups';
import { readStorage, writeStorage } from '@/lib/storage';

export type GroupMembershipActionName = 'join' | 'leave' | 'cancel' | 'accept' | 'decline';

export type JoinResult = { groupId: string; membership: GroupMembership };
export type LeaveResult = { groupId: string; left: boolean };
export type InvitationResponse = { id: string; status: GroupInvitationStatus; respondedAt: string | null };

const membersPath = (groupId: string) => `/api/private/groups/${encodeURIComponent(groupId)}/members` as const;

/**
 * The request behind each action: the one place with these endpoints (Bicicita copied its
 * join logic in five components). Cancelling a pending request is leaving (same DELETE).
 */
export const groupMembershipRequests = {
  join: (groupId: string) => privateApi<JoinResult>(membersPath(groupId), { method: 'POST' }),
  leave: (groupId: string) => privateApi<LeaveResult>(membersPath(groupId), { method: 'DELETE' }),
  respond: (invitationId: string, action: 'accept' | 'decline') =>
    privateApi<InvitationResponse>(`/api/private/group-invitations/${encodeURIComponent(invitationId)}`, {
      method: 'PATCH',
      json: { action },
    }),
};

export interface GroupMembershipActions {
  /** The action in flight (one at a time). */
  busy: GroupMembershipActionName | null;
  join: () => Promise<ApiResult<JoinResult>>;
  leave: () => Promise<ApiResult<LeaveResult>>;
  cancelRequest: () => Promise<ApiResult<LeaveResult>>;
  acceptInvitation: (invitationId: string) => Promise<ApiResult<InvitationResponse>>;
  declineInvitation: (invitationId: string) => Promise<ApiResult<InvitationResponse>>;
}

const BUSY: ApiResult<never> = { ok: false, error: 'busy', status: 0 };

/**
 * Joining, leaving, cancelling a join request and answering an invitation for one group, with
 * success toasts and errors translated from the backend reason (never silent). Callers update
 * their own state from the returned result.
 */
export function useGroupMembership(groupId: string): GroupMembershipActions {
  const t = useTranslations('groups');
  const [busy, setBusy] = useState<GroupMembershipActionName | null>(null);
  const busyRef = useRef(false);

  const run = useCallback(
    async <T,>(
      name: GroupMembershipActionName,
      request: () => Promise<ApiResult<T>>,
      success: (data: T) => string | null
    ): Promise<ApiResult<T>> => {
      if (busyRef.current) return BUSY;
      busyRef.current = true;
      setBusy(name);
      try {
        const result = await request();
        if (result.ok) {
          const message = success(result.data);
          if (message) toast.success(message);
        } else {
          toast.error(t(`errors.${groupErrorKey(result)}`));
        }
        return result;
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [t]
  );

  return {
    busy,
    join: useCallback(
      () =>
        run('join', () => groupMembershipRequests.join(groupId), (data) =>
          data.membership.status === 'pending' ? t('toast.requested') : t('toast.joined')
        ),
      [run, groupId, t]
    ),
    leave: useCallback(() => run('leave', () => groupMembershipRequests.leave(groupId), () => t('toast.left')), [run, groupId, t]),
    cancelRequest: useCallback(
      () => run('cancel', () => groupMembershipRequests.leave(groupId), () => t('toast.requestCancelled')),
      [run, groupId, t]
    ),
    acceptInvitation: useCallback(
      (invitationId: string) =>
        run('accept', () => groupMembershipRequests.respond(invitationId, 'accept'), () => t('toast.invitationAccepted')),
      [run, t]
    ),
    declineInvitation: useCallback(
      (invitationId: string) =>
        run('decline', () => groupMembershipRequests.respond(invitationId, 'decline'), () => t('toast.invitationDeclined')),
      [run, t]
    ),
  };
}

export interface JoinConfirmation {
  /** Join, asking first when the group's setting (and "don't ask again") says so. */
  start: () => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Only `ask` groups offer "don't ask again". */
  canSkip: boolean;
  dontAskAgain: boolean;
  setDontAskAgain: (value: boolean) => void;
  /** The dialog's confirm: stores "don't ask again" (if ticked) and joins. */
  confirm: () => void;
}

/**
 * The group's `showJoinConfirmation`: `always` → ConfirmDialog every time, `ask` → dialog with
 * "don't ask again" (kept in localStorage), `none` → join straight away.
 */
export function useJoinConfirmation(
  setting: ShowJoinConfirmation,
  join: () => unknown,
  /** lib/storage key of "don't ask again" (meetups keep their own). */
  skipKey: string = JOIN_CONFIRM_SKIP_KEY
): JoinConfirmation {
  const [open, setOpen] = useState(false);
  const [dontAskAgain, setDontAskAgain] = useState(false);

  const start = useCallback(() => {
    if (shouldConfirmJoin(setting, readStorage(skipKey) === '1')) {
      setDontAskAgain(false);
      setOpen(true);
    } else {
      void join();
    }
  }, [setting, join, skipKey]);

  const confirm = useCallback(() => {
    if (setting === 'ask' && dontAskAgain) writeStorage(skipKey, '1');
    void join();
  }, [setting, dontAskAgain, join, skipKey]);

  return { start, open, setOpen, canSkip: setting === 'ask', dontAskAgain, setDontAskAgain, confirm };
}
