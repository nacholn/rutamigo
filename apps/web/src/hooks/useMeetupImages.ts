'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MeetupImage, MeetupImageDeleted, MeetupImagePage, MeetupImagesAdded } from '@rutamigo/config';
import { privateApi, type ApiResult } from '@/lib/api';
import { photoForm } from '@/lib/images';

export const MEETUP_IMAGES_PAGE = 12;

export type MeetupImagesStatus = 'loading' | 'ready' | 'error';

/**
 * A meetup's photos: GET /api/private/meetups/:id/images (keyset, oldest first) with "load
 * more", upload (POST `photos`) and delete. `canUpload` / `remaining` come from the API and are
 * refreshed after every change (`?limit=1`), so the uploader never offers more than allowed.
 * `onCover` fires with the meetup's new cover when an upload or delete moved it.
 */
export function useMeetupImages(meetupId: string, { onCover }: { onCover?: (pathBase: string | null) => void } = {}) {
  const base = `/api/private/meetups/${encodeURIComponent(meetupId)}/images` as const;
  const [items, setItems] = useState<MeetupImage[]>([]);
  const [status, setStatus] = useState<MeetupImagesStatus>('loading');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [canUpload, setCanUpload] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const coverRef = useRef(onCover);
  coverRef.current = onCover;

  const applyMeta = (page: MeetupImagePage) => {
    setCanUpload(page.canUpload);
    setRemaining(page.remaining);
  };

  const load = useCallback(async () => {
    setStatus('loading');
    const res = await privateApi<MeetupImagePage>(`${base}?limit=${MEETUP_IMAGES_PAGE}`);
    if (!res.ok || !Array.isArray(res.data?.items)) return setStatus('error');
    setItems(res.data.items);
    setNextCursor(res.data.nextCursor);
    applyMeta(res.data);
    setStatus('ready');
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshMeta = useCallback(async () => {
    const res = await privateApi<MeetupImagePage>(`${base}?limit=1`);
    if (res.ok) applyMeta(res.data);
  }, [base]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    const res = await privateApi<MeetupImagePage>(`${base}?limit=${MEETUP_IMAGES_PAGE}&cursor=${encodeURIComponent(nextCursor)}`);
    setLoadingMore(false);
    if (!res.ok) return;
    setItems((current) => [...current, ...res.data.items.filter((i) => !current.some((c) => c.id === i.id))]);
    setNextCursor(res.data.nextCursor);
    applyMeta(res.data);
  }, [base, nextCursor, loadingMore]);

  const upload = useCallback(
    async (files: File[]): Promise<ApiResult<MeetupImagesAdded>> => {
      const res = await privateApi<MeetupImagesAdded>(base, { method: 'POST', body: photoForm('photos', files) });
      if (res.ok) {
        // Oldest first: new photos go to the end, once every older page is loaded.
        if (!nextCursor) setItems((current) => [...current, ...res.data.items]);
        coverRef.current?.(res.data.mainImagePathBase);
        void refreshMeta();
      } else if (res.status === 409 || res.status === 403) {
        void refreshMeta();
      }
      return res;
    },
    [base, nextCursor, refreshMeta]
  );

  const remove = useCallback(
    async (imageId: string): Promise<ApiResult<MeetupImageDeleted>> => {
      const res = await privateApi<MeetupImageDeleted>(`${base}/${encodeURIComponent(imageId)}`, { method: 'DELETE' });
      if (res.ok || res.status === 404) setItems((current) => current.filter((i) => i.id !== imageId));
      if (res.ok) {
        coverRef.current?.(res.data.mainImagePathBase);
        void refreshMeta();
      }
      return res;
    },
    [base, refreshMeta]
  );

  return { items, status, hasMore: nextCursor !== null, loadingMore, canUpload, remaining, reload: load, loadMore, upload, remove };
}
