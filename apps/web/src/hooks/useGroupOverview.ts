'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GroupOverview } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type GroupOverviewState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; overview: GroupOverview };

/**
 * GET /api/private/groups/:idOrSlug/overview. 404 (missing, inactive or private and not
 * mine) and 400 read as "not found". `reload({ silent: true })` refreshes without the
 * skeleton (after joining, leaving…). Stale responses are dropped.
 */
export function useGroupOverview(idOrSlug: string) {
  const [state, setState] = useState<GroupOverviewState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const id = ++requestId.current;
      if (!silent) setState({ status: 'loading' });
      const res = await privateApi<GroupOverview>(`/api/private/groups/${encodeURIComponent(idOrSlug)}/overview`);
      if (id !== requestId.current) return;
      if (res.ok) setState({ status: 'ready', overview: res.data });
      else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
      else if (!silent) setState({ status: 'error' });
    },
    [idOrSlug]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const update = useCallback((patch: (overview: GroupOverview) => GroupOverview) => {
    setState((current) => (current.status === 'ready' ? { status: 'ready', overview: patch(current.overview) } : current));
  }, []);

  return { state, reload, update };
}
