'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MeetupSeriesDetail } from '@rutamigo/config';
import { privateApi } from '@/lib/api';

export type SeriesDetailState =
  | { status: 'loading' }
  | { status: 'notFound' }
  | { status: 'error' }
  | { status: 'ready'; series: MeetupSeriesDetail };

/** GET /api/private/meetup-series/:id (404 / 400 → not found). Stale responses dropped. */
export function useSeriesDetail(id: string) {
  const [state, setState] = useState<SeriesDetailState>({ status: 'loading' });
  const requestId = useRef(0);

  const reload = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      const current = ++requestId.current;
      if (!silent) setState({ status: 'loading' });
      const res = await privateApi<MeetupSeriesDetail>(`/api/private/meetup-series/${encodeURIComponent(id)}`);
      if (current !== requestId.current) return;
      if (res.ok) setState({ status: 'ready', series: res.data });
      else if (res.status === 404 || res.status === 400) setState({ status: 'notFound' });
      else if (!silent) setState({ status: 'error' });
    },
    [id]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, reload };
}
