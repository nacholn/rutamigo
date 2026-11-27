'use client';

import { useCallback, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { FriendRequestItem, FriendRequestStatus } from '@rutamigo/config';
import { toast } from '@rutamigo/ui';
import { privateApi, type ApiResult } from '@/lib/api';
import { cooldownRetryAfter, socialErrorKey } from '@/lib/social';
import { useRefreshFriendRequestBadge } from './useFriendRequestBadge';

export type RelationshipActionName = 'send' | 'cancel' | 'accept' | 'reject' | 'remove' | 'block' | 'unblock';

type RespondResult = { id: string; status: FriendRequestStatus; respondedAt: string | null };

/**
 * The request each action makes. One place for every endpoint and method (Bicicita had them
 * copied in five pages, and unblocked through a URL the API did not have).
 */
export const relationshipRequests = {
  send: (userId: string) =>
    privateApi<FriendRequestItem>('/api/private/friend-requests', { method: 'POST', json: { userId } }),
  cancel: (requestId: string) =>
    privateApi<{ id: string; cancelled: boolean }>(`/api/private/friend-requests/${requestId}`, { method: 'DELETE' }),
  accept: (requestId: string) =>
    privateApi<RespondResult>(`/api/private/friend-requests/${requestId}`, { method: 'PATCH', json: { action: 'accept' } }),
  reject: (requestId: string) =>
    privateApi<RespondResult>(`/api/private/friend-requests/${requestId}`, { method: 'PATCH', json: { action: 'reject' } }),
  remove: (userId: string) =>
    privateApi<{ userId: string; removed: boolean }>(`/api/private/friends/${userId}`, { method: 'DELETE' }),
  block: (userId: string) =>
    privateApi<{ userId: string; blocked: true }>('/api/private/blocks', { method: 'POST', json: { userId } }),
  unblock: (userId: string) =>
    privateApi<{ userId: string; blocked: false; wasBlocked: boolean }>(`/api/private/blocks/${userId}`, {
      method: 'DELETE',
    }),
};

export interface RelationshipActions {
  /** The action in flight (one at a time), for `Button loading`. */
  busy: RelationshipActionName | null;
  send: () => Promise<ApiResult<FriendRequestItem>>;
  cancel: (requestId: string) => Promise<ApiResult<{ id: string; cancelled: boolean }>>;
  accept: (requestId: string) => Promise<ApiResult<RespondResult>>;
  reject: (requestId: string) => Promise<ApiResult<RespondResult>>;
  remove: () => Promise<ApiResult<{ userId: string; removed: boolean }>>;
  block: () => Promise<ApiResult<{ userId: string; blocked: true }>>;
  unblock: () => Promise<ApiResult<{ userId: string; blocked: false; wasBlocked: boolean }>>;
}

const BUSY: ApiResult<never> = { ok: false, error: 'busy', status: 0 };

/**
 * Friend requests, friendship and blocking with another person, with their toasts: success
 * messages, and errors translated from the backend reason (cooldown, already friends…).
 * Accepting or rejecting refreshes the friend-request badge. Callers update their own state
 * from the returned result.
 */
export function useRelationshipActions(userId: string): RelationshipActions {
  const t = useTranslations('social');
  const format = useFormatter();
  const refreshBadge = useRefreshFriendRequestBadge();
  const [busy, setBusy] = useState<RelationshipActionName | null>(null);
  const busyRef = useRef(false);

  const showError = useCallback(
    (result: ApiResult<unknown>) => {
      const key = socialErrorKey(result);
      const retryAfter = key === 'cooldown' ? cooldownRetryAfter(result) : null;
      toast.error(
        retryAfter
          ? t('errors.cooldownUntil', { date: format.dateTime(new Date(retryAfter), { dateStyle: 'long' }) })
          : t(`errors.${key}`)
      );
    },
    [t, format]
  );

  const run = useCallback(
    async <T,>(
      name: RelationshipActionName,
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
          showError(result);
        }
        if (name === 'accept' || name === 'reject') void refreshBadge();
        return result;
      } finally {
        busyRef.current = false;
        setBusy(null);
      }
    },
    [showError, refreshBadge]
  );

  return {
    busy,
    send: useCallback(
      () =>
        run('send', () => relationshipRequests.send(userId), (data) =>
          data.status === 'accepted' ? t('toast.autoAccepted') : t('toast.sent')
        ),
      [run, userId, t]
    ),
    cancel: useCallback(
      (requestId: string) => run('cancel', () => relationshipRequests.cancel(requestId), () => t('toast.cancelled')),
      [run, t]
    ),
    accept: useCallback(
      (requestId: string) => run('accept', () => relationshipRequests.accept(requestId), () => t('toast.accepted')),
      [run, t]
    ),
    reject: useCallback(
      (requestId: string) => run('reject', () => relationshipRequests.reject(requestId), () => t('toast.rejected')),
      [run, t]
    ),
    remove: useCallback(() => run('remove', () => relationshipRequests.remove(userId), () => t('toast.removed')), [run, userId, t]),
    block: useCallback(() => run('block', () => relationshipRequests.block(userId), () => t('toast.blocked')), [run, userId, t]),
    unblock: useCallback(
      () => run('unblock', () => relationshipRequests.unblock(userId), () => t('toast.unblocked')),
      [run, userId, t]
    ),
  };
}
