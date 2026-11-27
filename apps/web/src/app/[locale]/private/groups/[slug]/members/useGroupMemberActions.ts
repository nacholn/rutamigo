'use client';

import { useCallback, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GroupInvitation, GroupMemberAction, GroupMemberStatus, GroupRole } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { privateApi, type ApiResult } from '@/lib/api';
import { groupErrorKey } from '@/lib/groups';

export type ManageResult = {
  groupId: string;
  member: { userId: string; role: GroupRole; status: GroupMemberStatus } | null;
  changed: boolean;
};

const groupPath = (groupId: string) => `/api/private/groups/${encodeURIComponent(groupId)}` as const;

/** Every owner / admin request of the members page. */
export const groupMemberRequests = {
  manage: (groupId: string, userId: string, action: GroupMemberAction) =>
    privateApi<ManageResult>(`${groupPath(groupId)}/members/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      json: { action },
    }),
  remove: (groupId: string, userId: string) =>
    privateApi<{ groupId: string; userId: string; removed: boolean }>(
      `${groupPath(groupId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' }
    ),
  invite: (groupId: string, userId: string) =>
    privateApi<GroupInvitation>(`${groupPath(groupId)}/invitations`, { method: 'POST', json: { userId } }),
  cancelInvitation: (invitationId: string) =>
    privateApi<{ id: string; cancelled: boolean }>(`/api/private/group-invitations/${encodeURIComponent(invitationId)}`, {
      method: 'DELETE',
    }),
};

export type MemberActionName = GroupMemberAction | 'remove' | 'invite' | 'cancel_invitation';

const BUSY: ApiResult<never> = { ok: false, error: 'busy', status: 0 };

/**
 * Managing a group's people with toasts (success and translated errors). `busy` is the
 * action and the person (or invitation) it applies to, so only that row shows a spinner.
 */
export function useGroupMemberActions(groupId: string) {
  const t = useTranslations('groups');
  const [busy, setBusy] = useState<{ action: MemberActionName; key: string } | null>(null);
  const busyRef = useRef(false);

  const run = useCallback(
    async <T,>(action: MemberActionName, key: string, request: () => Promise<ApiResult<T>>, success: string) => {
      if (busyRef.current) return BUSY as ApiResult<T>;
      busyRef.current = true;
      setBusy({ action, key });
      try {
        const result = await request();
        if (result.ok) toast.success(success);
        else toast.error(t(`errors.${groupErrorKey(result)}`));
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
    manage: useCallback(
      (userId: string, action: GroupMemberAction, name: string) =>
        run(action, userId, () => groupMemberRequests.manage(groupId, userId, action), t(`members.toast.${action}`, { name })),
      [run, groupId, t]
    ),
    remove: useCallback(
      (userId: string, name: string) =>
        run('remove', userId, () => groupMemberRequests.remove(groupId, userId), t('members.toast.remove', { name })),
      [run, groupId, t]
    ),
    invite: useCallback(
      (userId: string, name: string) =>
        run('invite', userId, () => groupMemberRequests.invite(groupId, userId), t('members.toast.invite', { name })),
      [run, groupId, t]
    ),
    cancelInvitation: useCallback(
      (invitationId: string, name: string) =>
        run('cancel_invitation', invitationId, () => groupMemberRequests.cancelInvitation(invitationId), t('members.toast.cancelInvitation', { name })),
      [run, t]
    ),
  };
}
