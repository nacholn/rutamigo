'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { USER_STATS_WEEKS, type SportSlug, type UserStats } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type UserStatsState =
  | { status: 'idle' | 'loading' | 'error'; stats: null }
  | { status: 'ready'; stats: UserStats };

/** GET /api/private/users/:userId/stats path (`userId` may be `me`). */
export function userStatsPath(userKey: string, sport: SportSlug | null, weeks: number = USER_STATS_WEEKS.default) {
  const params = new URLSearchParams();
  if (sport) params.set('sport', sport);
  params.set('weeks', String(weeks));
  return `/api/private/users/${encodeURIComponent(userKey)}/stats?${params.toString()}` as const;
}

/**
 * Weekly activity stats of a person (docs/features/FEATURE_PROFILE.md). `userKey` null holds off
 * (blocked profile); changing the sport refetches and drops answers for an older choice.
 */
export function useUserStats(userKey: string | null, sport: SportSlug | null) {
  const [state, setState] = useState<UserStatsState>({ status: userKey ? 'loading' : 'idle', stats: null });
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    if (!userKey) {
      setState({ status: 'idle', stats: null });
      return;
    }
    setState({ status: 'loading', stats: null });
    const res = await privateApi<UserStats>(userStatsPath(userKey, sport));
    if (id !== requestId.current) return;
    if (res.ok && res.data && typeof res.data.restricted === 'boolean') setState({ status: 'ready', stats: res.data });
    else setState({ status: 'error', stats: null });
  }, [userKey, sport]);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, retry: load };
}
