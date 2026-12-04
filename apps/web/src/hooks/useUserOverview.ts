'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserOverview } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type UserOverviewState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; overview: UserOverview };

/**
 * A person's profile (GET /api/private/users/:userId/overview), yours included. 404 (missing,
 * inactive, blocked me) and 400 (not a valid id) both read as "not available". `setOverview`
 * applies optimistic relationship changes; `markGone` switches to "not available".
 */
export function useUserOverview(userId: string | null) {
  const [state, setState] = useState<UserOverviewState>({ status: 'loading' });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (!userId) return;
    const id = ++requestId.current;
    setState({ status: 'loading' });
    const res = await privateApi<UserOverview>(`/api/private/users/${encodeURIComponent(userId)}/overview`);
    if (id !== requestId.current) return;
    if (res.ok && res.data && typeof res.data.userId === 'string') setState({ status: 'ready', overview: res.data });
    else if (!res.ok && (res.status === 404 || res.status === 400)) setState({ status: 'notFound' });
    else setState({ status: 'error' });
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const setOverview = useCallback((overview: UserOverview) => setState({ status: 'ready', overview }), []);
  const markGone = useCallback(() => setState({ status: 'notFound' }), []);

  return { state, reload: load, setOverview, markGone };
}
