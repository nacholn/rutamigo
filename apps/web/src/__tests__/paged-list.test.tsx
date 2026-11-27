import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CursorPage } from '@rutamigo/config';
import type { ApiResult } from '@/lib/api';
import { privateApi, publicApi } from '@/lib/api';
import { usePagedList, type ListQueryParams } from '@/hooks/usePagedList';

vi.mock('@/lib/api', () => ({ privateApi: vi.fn(), publicApi: vi.fn() }));

type Item = { id: number };
type Result = ApiResult<CursorPage<Item>>;

const api = vi.mocked(privateApi);
const page = (ids: number[], nextCursor: string | null): Result => ({
  ok: true,
  status: 200,
  data: { items: ids.map((id) => ({ id })), nextCursor },
});

function deferred() {
  let resolve!: (value: Result) => void;
  const promise = new Promise<Result>((r) => (resolve = r));
  return { promise, resolve };
}

const calledUrl = (n: number) => String(api.mock.calls[n]?.[0]);

beforeEach(() => {
  api.mockReset();
  vi.mocked(publicApi).mockReset();
});

describe('usePagedList', () => {
  it('loads the first page, then the next one with ?cursor=', async () => {
    api.mockResolvedValueOnce(page([1, 2], 'c1')).mockResolvedValueOnce(page([3], null));
    const { result } = renderHook(() => usePagedList<Item>('/api/private/meetups', { sport: 'trail' }, { pageSize: 2 }));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(calledUrl(0)).toBe('/api/private/meetups?sport=trail&limit=2');
    expect(result.current.items.map((i) => i.id)).toEqual([1, 2]);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    expect(result.current.loadingMore).toBe(true);
    await waitFor(() => expect(result.current.loadingMore).toBe(false));
    expect(calledUrl(1)).toBe('/api/private/meetups?sport=trail&limit=2&cursor=c1');
    expect(result.current.items.map((i) => i.id)).toEqual([1, 2, 3]);
    expect(result.current.hasMore).toBe(false);

    // Nothing left: loadMore is a no-op.
    act(() => result.current.loadMore());
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('uses the public tier for /api/public paths', async () => {
    vi.mocked(publicApi).mockResolvedValueOnce(page([1], null));
    const { result } = renderHook(() => usePagedList<Item>('/api/public/groups', {}));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(publicApi).toHaveBeenCalledWith('/api/public/groups?limit=20');
    expect(api).not.toHaveBeenCalled();
  });

  it('keeps the first-page error and retries', async () => {
    api.mockResolvedValueOnce({ ok: false, error: 'network', status: 0 }).mockResolvedValueOnce(page([7], null));
    const { result } = renderHook(() => usePagedList<Item>('/api/private/groups', {}));

    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBe('network');
    expect(result.current.items).toEqual([]);

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.error).toBeNull();
    expect(result.current.items).toEqual([{ id: 7 }]);
  });

  it('keeps loaded items when "load more" fails, and retries that page', async () => {
    api
      .mockResolvedValueOnce(page([1], 'c1'))
      .mockResolvedValueOnce({ ok: false, error: 'Internal server error', status: 500 })
      .mockResolvedValueOnce(page([2], null));
    const { result } = renderHook(() => usePagedList<Item>('/api/private/groups', {}));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loadMoreError).toBe('Internal server error'));
    expect(result.current.items).toEqual([{ id: 1 }]);
    expect(result.current.status).toBe('ready');

    act(() => result.current.retry());
    await waitFor(() => expect(result.current.items).toEqual([{ id: 1 }, { id: 2 }]));
    expect(calledUrl(2)).toContain('cursor=c1');
    expect(result.current.loadMoreError).toBeNull();
  });

  it('drops a stale response when the params change meanwhile', async () => {
    const slow = deferred();
    const fast = deferred();
    api.mockReturnValueOnce(slow.promise).mockReturnValueOnce(fast.promise);

    const { result, rerender } = renderHook(({ params }: { params: ListQueryParams }) => usePagedList<Item>('/api/private/meetups', params), {
      initialProps: { params: { sport: 'trail' } },
    });
    rerender({ params: { sport: 'running' } });

    await act(async () => fast.resolve(page([20], null)));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => slow.resolve(page([10], 'old')));

    expect(result.current.items).toEqual([{ id: 20 }]);
    expect(result.current.hasMore).toBe(false);
  });

  it('waits while params are null', () => {
    const { result } = renderHook(() => usePagedList<Item>('/api/private/meetups', null));
    expect(result.current.status).toBe('idle');
    expect(api).not.toHaveBeenCalled();
  });

  it('treats a body without items as an error', async () => {
    api.mockResolvedValueOnce({ ok: true, status: 200, data: {} as CursorPage<Item> });
    const { result } = renderHook(() => usePagedList<Item>('/api/private/meetups', {}));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBe('invalid_response');
  });
});
