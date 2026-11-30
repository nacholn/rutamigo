'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RouteDetail } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type RouteDetailState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; route: RouteDetail };

/** GET /api/private/routes/:idOrSlug with loading / 404 / error states, reload and local updates. */
export function useRouteDetail(idOrSlug: string) {
  const [state, setState] = useState<RouteDetailState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const id = ++requestId.current;
      if (!silent) setState({ status: 'loading' });
      const res = await privateApi<RouteDetail>(`/api/private/routes/${encodeURIComponent(idOrSlug)}`);
      if (id !== requestId.current) return;
      if (res.ok) setState({ status: 'ready', route: res.data });
      else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
      else if (!silent) setState({ status: 'error' });
    },
    [idOrSlug]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const update = useCallback((patch: (route: RouteDetail) => RouteDetail) => {
    setState((current) => (current.status === 'ready' ? { status: 'ready', route: patch(current.route) } : current));
  }, []);

  return { state, reload, update };
}
