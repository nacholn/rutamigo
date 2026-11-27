'use client';

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CursorPage } from '@rutamigo/config';
import { privateApi, publicApi, type ApiResult } from '@/lib/api';

export type ListQueryParams = Record<string, string | number | boolean | null | undefined>;

/** A list endpoint: the tier comes from the path (public pages pass /api/public/…). */
export type ListPath = `/api/public/${string}` | `/api/private/${string}`;

export const DEFAULT_PAGE_SIZE = 20;

/** `path?a=1&b=2`, skipping empty values. Keeps the path's tier type. */
export function buildListUrl<P extends string>(path: P, params: ListQueryParams): P {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return (query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path) as P;
}

/** One page: `?limit=` plus `?cursor=` (the previous page's opaque nextCursor) after the first. */
export async function fetchCursorPage<T>(
  path: ListPath,
  params: ListQueryParams,
  cursor: string | null,
  pageSize: number
): Promise<ApiResult<CursorPage<T>>> {
  const url = buildListUrl(path, { ...params, limit: pageSize, cursor });
  const res = url.startsWith('/api/public/')
    ? await publicApi<CursorPage<T>>(url as `/api/public/${string}`)
    : await privateApi<CursorPage<T>>(url as `/api/private/${string}`);
  if (res.ok && !Array.isArray(res.data?.items)) {
    return { ok: false, error: 'invalid_response', status: res.status };
  }
  return res;
}

export type PagedListStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PagedList<T> {
  items: T[];
  /** For optimistic edits (remove a cancelled meetup, mark one as joined…). */
  setItems: Dispatch<SetStateAction<T[]>>;
  /** idle = params are null (nothing to fetch yet). */
  status: PagedListStatus;
  /** First page in flight. */
  loading: boolean;
  /** Error of the first page (API error string or 'network'); show ListErrorState. */
  error: string | null;
  loadingMore: boolean;
  /** Error of the last "load more"; the items loaded so far stay. */
  loadMoreError: string | null;
  hasMore: boolean;
  loadMore: () => void;
  /** Repeats whatever failed: the first page or the last "load more". */
  retry: () => void;
  /** Fetches the first page again. */
  reload: () => void;
}

/**
 * Keyset-paginated list (`{ items, nextCursor }`, see CursorPage). Changing `params`
 * refetches from the first page; `null` holds off fetching. Responses for params that have
 * changed since (or after a reload) are dropped, and errors stay in state for a Retry UI.
 */
export function usePagedList<T>(
  path: ListPath,
  params: ListQueryParams | null,
  { pageSize = DEFAULT_PAGE_SIZE }: { pageSize?: number } = {}
): PagedList<T> {
  const paramsKey = params ? JSON.stringify(params) : null;
  const [items, setItems] = useState<T[]>([]);
  const [status, setStatus] = useState<PagedListStatus>(paramsKey === null ? 'idle' : 'loading');
  const [error, setError] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  /** Bumped on every first-page fetch: older responses compare unequal and are ignored. */
  const requestId = useRef(0);
  const loadingMoreRef = useRef(false);

  const load = useCallback(
    (cursor: string | null) =>
      fetchCursorPage<T>(path, paramsKey ? (JSON.parse(paramsKey) as ListQueryParams) : {}, cursor, pageSize).catch(
        (): ApiResult<CursorPage<T>> => ({ ok: false, error: 'network', status: 0 })
      ),
    [path, paramsKey, pageSize]
  );

  const reload = useCallback(() => {
    const id = ++requestId.current;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoadMoreError(null);
    setError(null);
    if (paramsKey === null) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    void load(null).then((res) => {
      if (id !== requestId.current) return;
      if (!res.ok) {
        setError(res.error);
        setStatus('error');
        return;
      }
      setItems(res.data.items);
      setNextCursor(res.data.nextCursor);
      setStatus('ready');
    });
  }, [load, paramsKey]);

  useEffect(() => {
    reload();
  }, [reload]);

  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || nextCursor === null || status !== 'ready') return;
    const id = requestId.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    void load(nextCursor).then((res) => {
      if (id !== requestId.current) return;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      if (!res.ok) {
        setLoadMoreError(res.error);
        return;
      }
      setItems((current) => [...current, ...res.data.items]);
      setNextCursor(res.data.nextCursor);
    });
  }, [load, nextCursor, status]);

  const retry = useCallback(() => {
    if (status === 'error') reload();
    else if (loadMoreError) loadMore();
  }, [status, loadMoreError, reload, loadMore]);

  return {
    items,
    setItems,
    status,
    loading: status === 'loading',
    error,
    loadingMore,
    loadMoreError,
    hasMore: status === 'ready' && nextCursor !== null,
    loadMore,
    retry,
    reload,
  };
}
