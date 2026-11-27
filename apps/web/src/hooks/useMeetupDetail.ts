'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MeetupDetail } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type MeetupDetailState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; meetup: MeetupDetail };

/**
 * GET /api/private/meetups/:idOrSlug. 404 (missing, private, blocked) and 400 read as "not
 * available". `reload({ silent: true })` refreshes without the skeleton. Stale responses dropped.
 */
export function useMeetupDetail(idOrSlug: string) {
  const [state, setState] = useState<MeetupDetailState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const id = ++requestId.current;
      if (!silent) setState({ status: 'loading' });
      const res = await privateApi<MeetupDetail>(`/api/private/meetups/${encodeURIComponent(idOrSlug)}`);
      if (id !== requestId.current) return;
      if (res.ok) setState({ status: 'ready', meetup: res.data });
      else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
      else if (!silent) setState({ status: 'error' });
    },
    [idOrSlug]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const update = useCallback((patch: (meetup: MeetupDetail) => MeetupDetail) => {
    setState((current) => (current.status === 'ready' ? { status: 'ready', meetup: patch(current.meetup) } : current));
  }, []);

  return { state, reload, update };
}
